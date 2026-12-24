import * as CFB from 'cfb'
import { deflateSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { inspectNativeFile, NativePreviewError } from './preview'

/** 1×1 PNG used to build synthetic containers. */
const TINY_PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00,
  0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00,
  0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01,
  0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
])

function oleWithStreams(streams: Record<string, Uint8Array>): Uint8Array {
  const cfb = CFB.utils.cfb_new()
  for (const [name, content] of Object.entries(streams)) {
    CFB.utils.cfb_add(cfb, name, content)
  }
  return Uint8Array.from(CFB.write(cfb, { type: 'buffer' }) as Uint8Array)
}

function modernSolidWorksWithPng(png: Uint8Array): Uint8Array {
  const packed = deflateSync(png, { level: 6 })
  const magic = Uint8Array.from([0x27, 0x56, 0x67, 0x96, 0x56, 0x77])
  const section = Uint8Array.from([0x14, 0x00, 0x06, 0x00, 0x08, 0x00])
  const out = new Uint8Array(16 + magic.length + packed.length)
  out.set(section, 4)
  out.set(magic, 16)
  out.set(packed, 16 + magic.length)
  return out
}

describe('native SolidWorks and Revit preview extraction', () => {
  it('opens a synthetic OLE SolidWorks drawing preview', () => {
    const bytes = oleWithStreams({ PreviewPNG: TINY_PNG })
    const result = inspectNativeFile('sheet.slddrw', bytes)
    expect(result.container).toBe('ole')
    expect(result.preview?.mime).toBe('image/png')
    expect(result.preview?.bytes.byteLength).toBe(TINY_PNG.byteLength)
  })

  it('opens a synthetic modern assembly preview', () => {
    const result = inspectNativeFile('frame.sldasm', modernSolidWorksWithPng(TINY_PNG))
    expect(result.container).toBe('solidworks-modern')
    expect(result.preview?.bytes.byteLength).toBe(TINY_PNG.byteLength)
  })

  it('opens a synthetic Revit template and reports missing geometry honestly', () => {
    const info = utf16le('Autodesk Revit 2024 (Build: 20240101_1515(x64))')
    const preview = new Uint8Array(16 + TINY_PNG.length)
    preview.set(TINY_PNG, 16)
    const bytes = oleWithStreams({
      BasicFileInfo: info,
      'RevitPreview4.0': preview,
    })
    const result = inspectNativeFile('office.rte', bytes)
    expect(result.kind).toBe('revit')
    expect(result.preview?.mime).toBe('image/png')
    expect(result.metadata.find((row) => row.key === 'year')?.value).toBe('2024')
  })

  it('still opens a recognized file that has no preview image', () => {
    const bytes = oleWithStreams({ Contents: new Uint8Array([1, 2, 3, 4]) })
    const result = inspectNativeFile('blank.sldprt', bytes)
    expect(result.kind).toBe('solidworks')
    expect(result.preview).toBeNull()
  })

  it('rejects a truncated or unrelated payload with a typed error', () => {
    expect(() => inspectNativeFile('bad.rvt', new Uint8Array([1, 2, 3]))).toThrow(NativePreviewError)
    expect(() => inspectNativeFile('bad.sldprt', new Uint8Array(32))).toThrow(NativePreviewError)
    expect(() => inspectNativeFile('plan.dwg', TINY_PNG)).toThrow(NativePreviewError)
  })
})

function utf16le(text: string): Uint8Array {
  const out = new Uint8Array(text.length * 2)
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    out[index * 2] = code & 0xff
    out[index * 2 + 1] = code >> 8
  }
  return out
}
