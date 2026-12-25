import container from '../../vendor/solidworks-converters/src/container/modern.js'
import inflate from '../../vendor/solidworks-converters/src/inflate.js'

export interface DrawingPolyline {
  points: Array<[number, number, number]>
}

export interface SolidWorksDrawing {
  polylines: DrawingPolyline[]
  notes: string[]
  viewNames: string[]
}

const NOTE_KEEP =
  /^(TOP VIEW|ISOMETRIC VIEW|SECTION|DO NOT SCALE DRAWING|FRONT|TOP|RIGHT|LEFT|BOTTOM|BACK|SHEET\b)/i

function streamsOf(data: Uint8Array): Record<string, Uint8Array> | null {
  try {
    return container.decompressOpenSX(data, inflate.inflateRaw, inflate.inflate) as Record<string, Uint8Array>
  } catch {
    return null
  }
}

function utf16Strings(bytes: Uint8Array): string[] {
  const text = new TextDecoder('utf-16le').decode(bytes)
  return [...text.matchAll(/[\u4e00-\u9fffA-Za-z0-9][\u4e00-\u9fffA-Za-z0-9 _.\-\/:]{1,60}/g)].map((match) =>
    match[0].trim(),
  )
}

function extractNotes(definition: Uint8Array | undefined): { notes: string[]; viewNames: string[] } {
  if (!definition) return { notes: [], viewNames: [] }
  const notes: string[] = []
  const viewNames: string[] = []
  const seen = new Set<string>()
  for (const value of utf16Strings(definition)) {
    if (seen.has(value)) continue
    seen.add(value)
    if (/^Drawing View\d+$/i.test(value) || /VIEW$/i.test(value)) viewNames.push(value)
    if (NOTE_KEEP.test(value) || value === 'DO NOT SCALE DRAWING') notes.push(value)
  }
  return { notes, viewNames }
}

function extractPolylines(vbLists: Uint8Array): DrawingPolyline[] {
  const view = new DataView(vbLists.buffer, vbLists.byteOffset, vbLists.byteLength)
  const tessAt = new TextDecoder('latin1').decode(vbLists).indexOf('uoTempFaceTessData_c')
  const end = tessAt > 0 ? tessAt : vbLists.byteLength
  const polylines: DrawingPolyline[] = []
  for (let offset = 0; offset + 8 < end; offset += 1) {
    const count = view.getUint32(offset, true)
    if (count < 2 || count > 400) continue
    const start = offset + 4
    if (start + count * 24 > vbLists.byteLength) continue
    const points: Array<[number, number, number]> = []
    let ok = true
    for (let i = 0; i < count; i += 1) {
      const x = view.getFloat64(start + i * 24, true)
      const y = view.getFloat64(start + i * 24 + 8, true)
      const z = view.getFloat64(start + i * 24 + 16, true)
      if (![x, y, z].every((value) => Number.isFinite(value) && Math.abs(value) < 10)) {
        ok = false
        break
      }
      points.push([x, y, z])
    }
    if (!ok) continue
    const span = Math.max(...points.map((point) => Math.hypot(point[0], point[1], point[2])))
    if (span < 1e-5) continue
    let maxSeg = 0
    for (let i = 1; i < points.length; i += 1) {
      maxSeg = Math.max(
        maxSeg,
        Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1], points[i][2] - points[i - 1][2]),
      )
    }
    if (maxSeg > 2) continue
    polylines.push({ points })
    offset = start + count * 24 - 1
  }
  return keepClusteredPolylines(polylines)
}

function keepClusteredPolylines(polylines: DrawingPolyline[]): DrawingPolyline[] {
  if (polylines.length < 8) return polylines
  const coords = polylines.flatMap((line) => line.points)
  const axis = (index: 0 | 1 | 2) => coords.map((point) => point[index]).sort((a, b) => a - b)
  const pick = (values: number[], q: number) => values[Math.min(values.length - 1, Math.max(0, Math.floor((values.length - 1) * q)))]
  const xs = axis(0)
  const ys = axis(1)
  const zs = axis(2)
  const min = [pick(xs, 0.02), pick(ys, 0.02), pick(zs, 0.02)]
  const max = [pick(xs, 0.98), pick(ys, 0.98), pick(zs, 0.98)]
  const pad = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 1e-4) * 0.35
  const clustered = polylines.filter((line) =>
    line.points.every(
      (point) =>
        point[0] >= min[0] - pad &&
        point[0] <= max[0] + pad &&
        point[1] >= min[1] - pad &&
        point[1] <= max[1] + pad &&
        point[2] >= min[2] - pad &&
        point[2] <= max[2] + pad,
    ),
  )
  const spans = clustered
    .map((line) => {
      let longest = 0
      for (let i = 1; i < line.points.length; i += 1) {
        const a = line.points[i - 1]
        const b = line.points[i]
        longest = Math.max(longest, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]))
      }
      return longest
    })
    .sort((a, b) => a - b)
  const median = spans[Math.floor(spans.length / 2)] || 0.01
  const limit = Math.max(median * 12, 0.02)
  return clustered.filter((line) => {
    for (let i = 1; i < line.points.length; i += 1) {
      const a = line.points[i - 1]
      const b = line.points[i]
      if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) > limit) return false
    }
    return true
  })
}

export function parseSolidWorksDrawing(data: ArrayBuffer | Uint8Array): SolidWorksDrawing | null {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  const streams = streamsOf(bytes)
  if (!streams) return null
  const vbLists = streams['Contents/VBLists']
  if (!vbLists) return null
  const polylines = extractPolylines(vbLists)
  if (polylines.length < 8) return null
  const { notes, viewNames } = extractNotes(streams['Contents/Definition'])
  return { polylines, notes, viewNames }
}

export function drawingBounds(drawing: SolidWorksDrawing): {
  min: [number, number, number]
  max: [number, number, number]
} {
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (const line of drawing.polylines) {
    for (const point of line.points) {
      for (let axis = 0; axis < 3; axis += 1) {
        if (point[axis] < min[axis]) min[axis] = point[axis]
        if (point[axis] > max[axis]) max[axis] = point[axis]
      }
    }
  }
  return { min, max }
}
