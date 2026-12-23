import * as CFB from 'cfb'
import { inflateSync } from 'fflate'
import { fileExtension, fileKind, type FileKind } from './extensions'

const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const SW_STREAM_MAGIC = [0x27, 0x56, 0x67, 0x96, 0x56, 0x77]
const SW_SECTION_MAGIC = [0x14, 0x00, 0x06, 0x00, 0x08, 0x00]

export type PreviewContainer = 'ole' | 'solidworks-modern' | 'unknown'

export interface PreviewImage {
  bytes: Uint8Array
  mime: 'image/png' | 'image/jpeg' | 'image/bmp' | 'image/gif'
}

export interface NativePreviewResult {
  kind: Exclude<FileKind, 'cad' | 'unknown'>
  extension: string
  container: PreviewContainer
  preview: PreviewImage | null
  metadata: Array<{ key: string; value: string }>
}

export class NativePreviewError extends Error {
  readonly code: 'corrupt' | 'unrecognized'

  constructor(code: 'corrupt' | 'unrecognized', message: string) {
    super(message)
    this.code = code
  }
}

export function isOleCompound(data: Uint8Array): boolean {
  return data.length >= 8 && OLE_MAGIC.every((byte, index) => data[index] === byte)
}

export function inspectNativeFile(name: string, data: ArrayBuffer | Uint8Array): NativePreviewResult {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  const kind = fileKind(name)
  if (kind !== 'solidworks' && kind !== 'revit') {
    throw new NativePreviewError('unrecognized', 'not a SolidWorks or Revit file')
  }
  const extension = fileExtension(name)
  if (bytes.byteLength < 8) {
    throw new NativePreviewError('corrupt', 'file is too small')
  }

  if (kind === 'revit') {
    if (!isOleCompound(bytes)) {
      throw new NativePreviewError('unrecognized', 'Revit files must be OLE compound documents')
    }
    return readOlePreview('revit', extension, bytes)
  }

  if (isOleCompound(bytes)) {
    return readOlePreview('solidworks', extension, bytes)
  }
  if (looksLikeModernSolidWorks(bytes)) {
    const preview = extractModernSolidWorksPreview(bytes)
    return {
      kind: 'solidworks',
      extension,
      container: 'solidworks-modern',
      preview,
      metadata: [
        { key: 'format', value: extension.toUpperCase() },
        { key: 'container', value: 'solidworks-modern' },
      ],
    }
  }
  throw new NativePreviewError('unrecognized', 'not a recognized SolidWorks container')
}

function looksLikeModernSolidWorks(data: Uint8Array): boolean {
  return indexOfSeq(data, SW_STREAM_MAGIC) >= 0 || indexOfSeq(data, SW_SECTION_MAGIC) >= 0
}

function readOlePreview(
  kind: 'solidworks' | 'revit',
  extension: string,
  bytes: Uint8Array,
): NativePreviewResult {
  let cfb: CFB.CFB$Container
  try {
    cfb = CFB.read(bytes, { type: 'buffer' })
  } catch {
    throw new NativePreviewError('corrupt', 'OLE compound document could not be read')
  }

  const metadata: Array<{ key: string; value: string }> = [
    { key: 'format', value: extension.toUpperCase() },
    { key: 'container', value: 'ole' },
  ]

  if (kind === 'revit') {
    const info = streamBytes(cfb, 'BasicFileInfo')
    if (info) metadata.push(...parseRevitBasicFileInfo(info))
  }

  const preview =
    kind === 'revit' ? extractRevitPreview(cfb, bytes) : extractOleSolidWorksPreview(cfb, bytes)

  return { kind, extension, container: 'ole', preview, metadata }
}

function extractRevitPreview(cfb: CFB.CFB$Container, fileBytes: Uint8Array): PreviewImage | null {
  const named = streamBytes(cfb, 'RevitPreview4.0') ?? streamBytes(cfb, 'RevitPreview')
  if (named) {
    const image = imageFromBytes(named) ?? findEmbeddedPng(named)
    if (image) return image
  }
  return scanOleImages(cfb) ?? findEmbeddedPng(fileBytes)
}

function extractOleSolidWorksPreview(cfb: CFB.CFB$Container, fileBytes: Uint8Array): PreviewImage | null {
  const png = streamBytes(cfb, 'PreviewPNG')
  if (png) {
    const image = imageFromBytes(png) ?? findEmbeddedPng(png)
    if (image) return image
  }
  const dib = streamBytes(cfb, 'Preview')
  if (dib) {
    const image = imageFromBytes(dib) ?? dibToBmp(dib)
    if (image) return image
  }
  return scanOleImages(cfb) ?? findEmbeddedPng(fileBytes)
}

function extractModernSolidWorksPreview(data: Uint8Array): PreviewImage | null {
  let dibFallback: PreviewImage | null = null
  let from = 0
  for (;;) {
    const marker = indexOfSeq(data, SW_STREAM_MAGIC, from)
    if (marker < 0) break
    from = marker + 1
    const streamStart = marker + SW_STREAM_MAGIC.length
    for (let offset = streamStart; offset < streamStart + 8 && offset < data.length - 4; offset += 1) {
      const inflated = inflateQuiet(data.subarray(offset))
      if (!inflated) continue
      const image = imageFromBytes(inflated)
      if (image) return image
      if (!dibFallback) dibFallback = dibToBmp(inflated)
    }
  }
  return dibFallback
}

function scanOleImages(cfb: CFB.CFB$Container): PreviewImage | null {
  let best: PreviewImage | null = null
  cfb.FullPaths.forEach((path, index) => {
    const entry = cfb.FileIndex[index]
    if (!entry || entry.type !== 2) return
    const raw = toU8(entry.content)
    if (!raw) return
    const image = imageFromBytes(raw) ?? findEmbeddedPng(raw) ?? dibToBmp(raw)
    if (!image) return
    const named = /preview|thumbnail/i.test(path)
    if (!best || named || image.bytes.length > best.bytes.length) best = image
  })
  return best
}

function parseRevitBasicFileInfo(bytes: Uint8Array): Array<{ key: string; value: string }> {
  const rows: Array<{ key: string; value: string }> = []
  const text = decodeUtf16Runs(bytes).join('\n')
  const product = text.match(/Autodesk Revit[^\r\n]{0,80}/i)?.[0]?.trim()
  if (product) rows.push({ key: 'product', value: product })
  const year = text.match(/\b(20\d{2})\b/)?.[1]
  if (year) rows.push({ key: 'year', value: year })
  const build = text.match(/Build:\s*([^\r\n)]+)/i)?.[1]?.trim()
  if (build) rows.push({ key: 'build', value: build })
  const worksharing = text.match(/Worksharing:\s*([^\r\n]+)/i)?.[1]?.trim()
  if (worksharing) rows.push({ key: 'worksharing', value: worksharing })
  return rows
}

function decodeUtf16Runs(bytes: Uint8Array): string[] {
  const runs: string[] = []
  for (const offset of [0, 1]) {
    let current = ''
    for (let index = offset; index + 1 < bytes.length; index += 2) {
      const code = bytes[index] | (bytes[index + 1] << 8)
      if (code === 0) {
        if (current.length >= 4) runs.push(current)
        current = ''
        continue
      }
      if (code >= 32 && code !== 0xfffd) current += String.fromCharCode(code)
      else {
        if (current.length >= 4) runs.push(current)
        current = ''
      }
    }
    if (current.length >= 4) runs.push(current)
  }
  return runs
}

function streamBytes(cfb: CFB.CFB$Container, name: string): Uint8Array | null {
  const entry = CFB.find(cfb, name)
  if (!entry || entry.type !== 2) return null
  return toU8(entry.content)
}

function toU8(content: CFB.CFB$Blob | undefined): Uint8Array | null {
  if (!content) return null
  if (content instanceof Uint8Array) return content
  return Uint8Array.from(content)
}

function imageFromBytes(bytes: Uint8Array): PreviewImage | null {
  if (startsWith(bytes, PNG_MAGIC)) return { bytes: trimPng(bytes), mime: 'image/png' }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { bytes, mime: 'image/jpeg' }
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) return { bytes, mime: 'image/bmp' }
  if (bytes.length >= 3 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return { bytes, mime: 'image/gif' }
  }
  return null
}

function findEmbeddedPng(bytes: Uint8Array): PreviewImage | null {
  const start = indexOfSeq(bytes, PNG_MAGIC)
  if (start < 0) return null
  return { bytes: trimPng(bytes.subarray(start)), mime: 'image/png' }
}

function trimPng(bytes: Uint8Array): Uint8Array {
  const iend = indexOfSeq(bytes, [0x49, 0x45, 0x4e, 0x44])
  if (iend >= 0 && iend + 8 <= bytes.length) return bytes.subarray(0, iend + 8)
  return bytes
}

function dibToBmp(buf: Uint8Array): PreviewImage | null {
  for (const offset of [0, 4]) {
    const bmp = wrapDib(buf, offset)
    if (bmp) return { bytes: bmp, mime: 'image/bmp' }
  }
  return null
}

function wrapDib(buf: Uint8Array, offset: number): Uint8Array | null {
  if (buf.length < offset + 40) return null
  const view = new DataView(buf.buffer, buf.byteOffset + offset, 40)
  const biSize = view.getUint32(0, true)
  if (biSize !== 40 && biSize !== 108 && biSize !== 124) return null
  const width = Math.abs(view.getInt32(4, true))
  const height = Math.abs(view.getInt32(8, true))
  const planes = view.getUint16(12, true)
  const bpp = view.getUint16(14, true)
  if (planes !== 1 || width < 1 || height < 1 || width > 8192 || height > 8192) return null
  if (![1, 4, 8, 16, 24, 32].includes(bpp)) return null
  const dib = buf.subarray(offset)
  const pixelOffset = 14 + dibHeaderSize(dib, biSize, bpp)
  if (pixelOffset > 14 + dib.length) return null
  const out = new Uint8Array(14 + dib.length)
  out[0] = 0x42
  out[1] = 0x4d
  const header = new DataView(out.buffer)
  header.setUint32(2, out.length, true)
  header.setUint32(10, pixelOffset, true)
  out.set(dib, 14)
  return out
}

function dibHeaderSize(dib: Uint8Array, biSize: number, bpp: number): number {
  if (bpp > 8) return biSize
  const view = new DataView(dib.buffer, dib.byteOffset, Math.min(dib.length, 40))
  const clrUsed = view.getUint32(32, true)
  const paletteEntries = clrUsed || 1 << bpp
  return biSize + paletteEntries * 4
}

function inflateQuiet(data: Uint8Array): Uint8Array | null {
  try {
    return inflateSync(data)
  } catch {
    return null
  }
}

function startsWith(bytes: Uint8Array, magic: readonly number[]): boolean {
  return bytes.length >= magic.length && magic.every((byte, index) => bytes[index] === byte)
}

function indexOfSeq(data: Uint8Array, seq: readonly number[], from = 0): number {
  outer: for (let index = from; index <= data.length - seq.length; index += 1) {
    for (let inner = 0; inner < seq.length; inner += 1) {
      if (data[index + inner] !== seq[inner]) continue outer
    }
    return index
  }
  return -1
}
