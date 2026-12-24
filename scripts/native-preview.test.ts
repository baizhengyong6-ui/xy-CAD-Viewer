import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { inspectNativeFile } from '../src/formats/preview'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function sample(path: string): Uint8Array {
  return new Uint8Array(readFileSync(resolve(root, path)))
}

describe('redistributable SolidWorks and Revit samples', () => {
  it('reads the embedded PNG from the NIST SolidWorks 2018 part', () => {
    const result = inspectNativeFile(
      'nist_ftc_06.sldprt',
      sample('public/samples/native/nist_ftc_06.sldprt'),
    )
    expect(result.kind).toBe('solidworks')
    expect(result.container).toBe('solidworks-modern')
    expect(result.preview?.mime).toBe('image/png')
    expect(result.preview?.bytes.byteLength).toBeGreaterThan(1000)
    expect(Array.from(result.preview!.bytes.subarray(0, 8))).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ])
  })

  it('reads Revit family metadata and the preview stream', () => {
    const result = inspectNativeFile('empty.rfa', sample('public/samples/native/empty.rfa'))
    expect(result.kind).toBe('revit')
    expect(result.container).toBe('ole')
    expect(result.preview?.mime).toBe('image/png')
    expect(result.metadata.some((row) => row.key === 'product' && /Revit/i.test(row.value))).toBe(true)
  })
})
