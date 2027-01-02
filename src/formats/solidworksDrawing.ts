import container from '../../vendor/solidworks-converters/src/container/modern.js'
import inflate from '../../vendor/solidworks-converters/src/inflate.js'

export interface DrawingPolyline {
  points: Array<[number, number, number]>
}

export interface SheetLine {
  x1: number
  y1: number
  x2: number
  y2: number
  hidden?: boolean
}

export interface SheetText {
  text: string
  x: number
  y: number
}

export interface SheetView {
  name: string
  label: string
  bounds: { minX: number; minY: number; maxX: number; maxY: number }
  lines: SheetLine[]
}

export interface SolidWorksDrawing {
  polylines: DrawingPolyline[]
  notes: string[]
  viewNames: string[]
  sheet: {
    width: number
    height: number
    views: SheetView[]
    dimensions: SheetText[]
    labels: SheetText[]
    border: SheetLine[]
    arrows: Array<{ x: number; y: number; dx: number; dy: number }>
  } | null
}

const NOTE_KEEP =
  /^(TOP VIEW|BOTTOM VIEW|ISOMETRIC VIEW|SIDE VIEW|SECTION|DO NOT SCALE DRAWING|FRONT|TOP|RIGHT|LEFT|BOTTOM|BACK|SHEET\b)/i

function streamsOf(data: Uint8Array): Record<string, Uint8Array> | null {
  try {
    return container.decompressOpenSX(data, inflate.inflateRaw, inflate.inflate) as Record<string, Uint8Array>
  } catch {
    return null
  }
}

function u16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8)
}

function u32(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0
}

const views = new WeakMap<Uint8Array, DataView>()

function f64(bytes: Uint8Array, offset: number): number {
  let view = views.get(bytes)
  if (!view) {
    view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    views.set(bytes, view)
  }
  return view.getFloat64(offset, true)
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

interface Bucket {
  name: string
  direction: [number, number, number]
  scale: number
  lines: Array<{ a: [number, number, number]; b: [number, number, number]; hidden: boolean }>
}

function readBuckets(vb: Uint8Array): Bucket[] {
  let marker = -1
  for (let i = 0; i + 6 < Math.min(vb.length, 128); i += 1) {
    if (vb[i] === 0xff && vb[i + 1] === 0xff && vb[i + 2] === 0x01 && vb[i + 3] === 0x00) {
      marker = i
      break
    }
  }
  if (marker < 0) return []
  const classLen = u16(vb, marker + 4)
  const first = marker + 6 + classLen
  const starts = [first]
  for (let offset = first; offset + 44 <= vb.length; offset += 1) {
    if (vb[offset] !== 0x01 || vb[offset + 1] !== 0x80) continue
    const start = offset + 2
    const x = f64(vb, start)
    const y = f64(vb, start + 8)
    const z = f64(vb, start + 16)
    const scale = f64(vb, start + 32)
    const norm = x * x + y * y + z * z
    if (Math.abs(norm - 1) < 1e-6 && scale > 0 && scale < 1e6) {
      starts.push(start)
      offset += 1
    }
  }
  const tessAt = new TextDecoder('latin1').decode(vb).indexOf('uoTempFaceTessData_c')
  const buckets: Bucket[] = []
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index]
    const end = index + 1 < starts.length ? starts[index + 1] - 2 : tessAt > start ? tessAt : vb.length
    if (end <= start + 42) continue
    const direction: [number, number, number] = [f64(vb, start), f64(vb, start + 8), f64(vb, start + 16)]
    const scale = f64(vb, start + 32)
    let name = ''
    for (let offset = start; offset + 4 < Math.min(end, start + 8000); offset += 1) {
      if (vb[offset] !== 0xff || vb[offset + 1] !== 0xfe || vb[offset + 2] !== 0xff) continue
      const units = vb[offset + 3]
      if (units < 3 || units > 120 || offset + 4 + units * 2 > vb.length) continue
      let value = ''
      for (let i = 0; i < units; i += 1) value += String.fromCharCode(u16(vb, offset + 4 + i * 2))
      if (value.includes('@')) {
        name = value.split('@').pop() ?? ''
        break
      }
    }
    const lines: Bucket['lines'] = []
    for (let offset = start + 42; offset + 8 <= end; offset += 1) {
      const count = u32(vb, offset)
      if (count < 2 || count > 256 || offset + 4 + count * 24 > end) continue
      const points: Array<[number, number, number]> = []
      let ok = true
      for (let i = 0; i < count; i += 1) {
        const point: [number, number, number] = [
          f64(vb, offset + 4 + i * 24),
          f64(vb, offset + 12 + i * 24),
          f64(vb, offset + 20 + i * 24),
        ]
        if (!point.every((value) => Number.isFinite(value) && Math.abs(value) < 0.2)) {
          ok = false
          break
        }
        points.push(point)
      }
      if (!ok) continue
      let longest = 0
      for (let i = 1; i < points.length; i += 1) {
        longest = Math.max(
          longest,
          Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1], points[i][2] - points[i - 1][2]),
        )
      }
      if (longest > 0.08) continue
      for (let i = 1; i < points.length; i += 1) lines.push({ a: points[i - 1], b: points[i], hidden: false })
      offset += 4 + count * 24 - 1
    }
    if (lines.length > 0) buckets.push({ name, direction, scale, lines })
  }
  return buckets
}

function projectPoint(
  point: [number, number, number],
  direction: [number, number, number],
  isometric = false,
): { x: number; y: number } {
  const up: [number, number, number] = isometric ? [1, 0, 0] : Math.abs(direction[2]) > 0.95 ? [0, 1, 0] : [0, 0, 1]
  let hx = up[1] * direction[2] - up[2] * direction[1]
  let hy = up[2] * direction[0] - up[0] * direction[2]
  let hz = up[0] * direction[1] - up[1] * direction[0]
  const hLen = Math.hypot(hx, hy, hz) || 1
  hx /= hLen
  hy /= hLen
  hz /= hLen
  const vx = direction[1] * hz - direction[2] * hy
  const vy = direction[2] * hx - direction[0] * hz
  const vz = direction[0] * hy - direction[1] * hx
  return {
    x: point[0] * hx + point[1] * hy + point[2] * hz,
    y: point[0] * vx + point[1] * vy + point[2] * vz,
  }
}

interface Placement {
  minX: number
  minY: number
  maxX: number
  maxY: number
  cx: number
  cy: number
  scale: number
}

function readPlacements(definition: Uint8Array): Placement[] {
  const placements: Placement[] = []
  for (let offset = 317; offset + 88 <= definition.length; offset += 1) {
    const values = Array.from({ length: 11 }, (_, index) => f64(definition, offset + index * 8))
    if (!values.slice(0, 10).every(Number.isFinite) || Math.abs(values[10]) > 1e-12) continue
    if (values[0] >= values[2] || values[1] >= values[3] || values[4] >= values[6] || values[5] >= values[7]) continue
    const insets = [values[4] - values[0], values[5] - values[1], values[2] - values[6], values[3] - values[7]]
    if (!insets.every((value) => value >= 0.0001 && value <= 0.02)) continue
    if (values[0] < -0.01 || values[1] < -0.01 || values[2] > 1.3 || values[3] > 1.0) continue
    const scale = f64(definition, offset - 317 + 96)
    if (!(scale >= 0 && scale < 100)) continue
    placements.push({
      minX: values[0],
      minY: values[1],
      maxX: values[2],
      maxY: values[3],
      cx: values[8],
      cy: values[9],
      scale,
    })
    offset += 87
  }
  return placements
}

function readDisplayTexts(display: Uint8Array | undefined): SheetText[] {
  if (!display || display.length < 52) return []
  const texts: SheetText[] = []
  const seen = new Set<string>()
  for (let offset = 0; offset + 52 <= display.length; offset += 1) {
    const opcode = u32(display, offset)
    if (opcode < 156 || opcode > 1156 || opcode % 10 !== 6 || u32(display, offset + 4) !== 18) continue
    const x = f64(display, offset + 8)
    const y = f64(display, offset + 16)
    const marker = offset + 48
    if (display[marker] !== 0xff || display[marker + 1] !== 0xfe || display[marker + 2] !== 0xff) continue
    const units = display[marker + 3]
    if (units < 1 || units > 80 || marker + 4 + units * 2 > display.length) continue
    let text = ''
    for (let i = 0; i < units; i += 1) text += String.fromCharCode(u16(display, marker + 4 + i * 2))
    text = text.trim()
    if (!text || !Number.isFinite(x) || !Number.isFinite(y)) continue
    if (x < -0.01 || x > 0.32 || y < -0.01 || y > 0.24) continue
    const key = `${text}@${x.toFixed(4)},${y.toFixed(4)}`
    if (seen.has(key)) continue
    seen.add(key)
    texts.push({ text, x, y })
    offset += 51
  }
  return texts
}

function distanceToSegment(x: number, y: number, line: SheetLine): number {
  const dx = line.x2 - line.x1
  const dy = line.y2 - line.y1
  const length = dx * dx + dy * dy
  const t = length < 1e-12 ? 0 : Math.max(0, Math.min(1, ((x - line.x1) * dx + (y - line.y1) * dy) / length))
  return Math.hypot(x - (line.x1 + dx * t), y - (line.y1 + dy * t))
}

function readDisplayLines(display: Uint8Array | undefined): SheetLine[] {
  if (!display || display.length < 56) return []
  const lines: SheetLine[] = []
  const seen = new Set<string>()
  for (let offset = 0; offset + 56 <= display.length; offset += 1) {
    if (u32(display, offset) !== 80 || u32(display, offset + 4) !== 4) continue
    const x1 = f64(display, offset + 8)
    const y1 = f64(display, offset + 16)
    const x2 = f64(display, offset + 32)
    const y2 = f64(display, offset + 40)
    if (![x1, y1, x2, y2].every(Number.isFinite)) continue
    if ([x1, x2].some((value) => value < -0.01 || value > 0.32) || [y1, y2].some((value) => value < -0.01 || value > 0.24)) continue
    const length = Math.hypot(x2 - x1, y2 - y1)
    const axisAligned = Math.abs(x1 - x2) < 1e-4 || Math.abs(y1 - y2) < 1e-4
    if (!axisAligned || length < 1e-5 || length > 0.4) continue
    const key = [x1, y1, x2, y2].map((value) => value.toFixed(5)).join(',')
    if (seen.has(key)) continue
    seen.add(key)
    lines.push({ x1, y1, x2, y2 })
    offset += 55
  }
  return lines
}

function readFormatLines(definition: Uint8Array): SheetLine[] {
  const markers: number[] = []
  for (let offset = 0; offset + 5 <= definition.length; offset += 1) {
    const current = definition[offset] === 0xff && definition[offset + 1] === 0xff && definition[offset + 2] === 0x1f && definition[offset + 3] === 0x00 && definition[offset + 4] === 0x03
    const legacy = definition[offset] === 0xff && definition[offset + 1] === 0xff && definition[offset + 2] === 0x07 && definition[offset + 3] === 0x00 && definition[offset + 4] === 0x01
    if (current || legacy) {
      markers.push(offset)
      offset += 4
    }
  }
  const points: Array<[number, number]> = []
  const lines: SheetLine[] = []
  for (let index = 0; index < markers.length; index += 1) {
    const offset = markers[index]
    const end = index + 1 < markers.length ? markers[index + 1] : definition.length
    const size = end - offset
    if (size > 4096) {
      points.length = 0
      continue
    }
    if (size === 142 || size === 146) {
      points.push([f64(definition, offset + 66), f64(definition, offset + 74)])
      continue
    }
    if (size !== 92) continue
    const start = u16(definition, offset + 64)
    const finish = u16(definition, offset + 66)
    if (start === finish || start >= points.length || finish >= points.length) continue
    const a = points[start]
    const b = points[finish]
    if (a[0] < 0 || b[0] < 0 || a[1] < 0 || b[1] < 0) continue
    const length = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (length > 1e-5 && length < 0.4) lines.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1] })
  }
  return lines
}

function buildSheet(
  buckets: Bucket[],
  definition: Uint8Array | undefined,
  _keywords: Uint8Array | undefined,
  display: Uint8Array | undefined,
): SolidWorksDrawing['sheet'] {
  if (!definition || buckets.length === 0) return null
  const placements = readPlacements(definition)
  if (placements.length === 0) return null
  const views: SheetView[] = []
  const isoPlace = placements.find((item) => item.cx > 0.15 && item.cy > 0.14) ?? placements[placements.length - 1]
  const otherPlaces = placements.filter((item) => item !== isoPlace)
  let otherIndex = 0
  let index = 0
  for (const bucket of buckets) {
    index += 1
    const isoView = Math.abs(bucket.direction[0]) > 0.4 && Math.abs(bucket.direction[2]) > 0.4
    const place = isoView ? isoPlace : otherPlaces[otherIndex++]
    if (!place) continue
    const sideView = !isoView && bucket.lines.length < 400
    const spans = [0, 1, 2].map((axis) => {
      let min = Infinity
      let max = -Infinity
      for (const line of bucket.lines) {
        min = Math.min(min, line.a[axis], line.b[axis])
        max = Math.max(max, line.a[axis], line.b[axis])
      }
      return max - min
    })
    const ranked = [0, 1, 2].sort((left, right) => spans[right] - spans[left])
    const axes: [number, number] = sideView ? [0, 1] : [ranked[0], ranked[1]]
    const projected = bucket.lines.map((line) => ({
      a: isoView ? projectPoint(line.a, bucket.direction, true) : { x: line.a[axes[0]], y: line.a[axes[1]] },
      b: isoView ? projectPoint(line.b, bucket.direction, true) : { x: line.b[axes[0]], y: line.b[axes[1]] },
      hidden: line.hidden,
    }))
    const lengths = projected
      .map((line) => Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y))
      .sort((left, right) => left - right)
    const median = lengths[Math.floor(lengths.length / 2)] || 0.001
    const kept = projected.filter((line) => {
      const dx = Math.abs(line.b.x - line.a.x)
      const dy = Math.abs(line.b.y - line.a.y)
      const length = Math.hypot(dx, dy)
      if (length > Math.max(median * 8, 0.01) && dx > median && dy > median) return false
      return length > median * 0.15 || projected.length < 40
    })
    const body = kept.filter((line) => Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y) > median)
    const bodyMinY = body.length > 0 ? Math.min(...body.flatMap((line) => [line.a.y, line.b.y])) : -Infinity
    const outlined = kept.filter((line) => Math.max(line.a.y, line.b.y) >= bodyMinY - median * 2)
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const line of outlined) {
      for (const point of [line.a, line.b]) {
        minX = Math.min(minX, point.x)
        minY = Math.min(minY, point.y)
        maxX = Math.max(maxX, point.x)
        maxY = Math.max(maxY, point.y)
      }
    }
    const spanX = Math.max(maxX - minX, 1e-6)
    const spanY = Math.max(maxY - minY, 1e-6)
    const boxW = place.maxX - place.minX
    const boxH = place.maxY - place.minY
    const scale = Math.min(boxW / spanX, boxH / spanY) * 0.68
    const mapped = outlined.map((line) => ({
      x1: place.cx + (line.a.x - (minX + maxX) / 2) * scale,
      y1: place.cy + (line.a.y - (minY + maxY) / 2) * scale,
      x2: place.cx + (line.b.x - (minX + maxX) / 2) * scale,
      y2: place.cy + (line.b.y - (minY + maxY) / 2) * scale,
      hidden: line.hidden,
    }))
    const sideLines = sideView
      ? mapped.filter((line) => {
          const mx = (line.x1 + line.x2) / 2
          return mx < place.cx + (place.maxX - place.minX) * 0.42
        })
      : mapped
    const sectionView = !isoView && !sideView && place.cy > 0.08 && place.cy < 0.14 && place.cx < 0.13
    const centers = sideLines.map((line) => (line.y1 + line.y2) / 2).sort((left, right) => left - right)
    let gapY = -Infinity
    if (sectionView) {
      for (let i = 1; i < centers.length; i += 1) {
        if (centers[i] - centers[i - 1] > 0.004 && centers[i - 1] < centers[Math.floor(centers.length / 2)]) {
          gapY = (centers[i] + centers[i - 1]) / 2
        }
      }
    }
    const lines = sectionView ? sideLines.filter((line) => (line.y1 + line.y2) / 2 > gapY) : sideLines
    views.push({
      name: bucket.name || `视图 ${index + 1}`,
      label:
        place.cx > 0.15 && place.cy > 0.14
          ? '轴测'
          : place.cy > 0.14
            ? '上视'
            : place.cx > 0.13
              ? '侧视'
              : place.cy > 0.08
                ? '剖视'
                : '下视',
      bounds: { minX: place.minX, minY: place.minY, maxX: place.maxX, maxY: place.maxY },
      lines,
    })
  }
  const width = Math.max(...placements.map((item) => item.maxX), 0.2794) + 0.012
  const height = Math.max(...placements.map((item) => item.maxY), 0.2159) + 0.012
  const insideView = (item: SheetText) =>
    views.some(
      (view) =>
        item.x > view.bounds.minX &&
        item.x < view.bounds.maxX &&
        item.y > view.bounds.minY &&
        item.y < view.bounds.maxY &&
        view.lines.some((line) => {
          const minX = Math.min(line.x1, line.x2) - 0.003
          const maxX = Math.max(line.x1, line.x2) + 0.003
          const minY = Math.min(line.y1, line.y2) - 0.003
          const maxY = Math.max(line.y1, line.y2) + 0.003
          return item.x >= minX && item.x <= maxX && item.y >= minY && item.y <= maxY
        }),
    )
  const annotations = readDisplayTexts(display).filter(
    (item) => item.text !== 'MOD' && item.text !== 'DIAM' && !insideView(item),
  )
  const labels = annotations.filter((item) => !/^\d+\.\d+$/.test(item.text))
  const formatLines = readFormatLines(definition).filter((line) => {
    const mx = (line.x1 + line.x2) / 2
    const my = (line.y1 + line.y2) / 2
    return !(mx < 0.02 && my < 0.02)
  })
  const titleLines = readDisplayLines(display).filter((line) => {
    const inside = (x: number, y: number) => x > 0.15 && x < 0.27 && y > 0.01 && y < 0.07
    return inside(line.x1, line.y1) && inside(line.x2, line.y2)
  })
  const noteTexts = annotations.filter((item) => item.x < 0.15 || item.y > 0.07)
  const displayLines = readDisplayLines(display).filter((line) => {
    const length = Math.hypot(line.x2 - line.x1, line.y2 - line.y1)
    if (length < 0.003 || length > 0.08) return false
    const mx = (line.x1 + line.x2) / 2
    const my = (line.y1 + line.y2) / 2
    if (mx > 0.148 && my < 0.07) return false
    const nearNote = noteTexts.some((item) => distanceToSegment(item.x, item.y, line) < 0.01)
    const nearDimension = annotations.some(
      (item) => /^\d+\.\d+$/.test(item.text) && distanceToSegment(item.x, item.y, line) < 0.012,
    )
    const nearView = views.some((view) => {
      const nearX = mx > view.bounds.minX - 0.022 && mx < view.bounds.maxX + 0.022
      const nearY = my > view.bounds.minY - 0.022 && my < view.bounds.maxY + 0.022
      const inside =
        mx > view.bounds.minX + 0.004 &&
        mx < view.bounds.maxX - 0.004 &&
        my > view.bounds.minY + 0.004 &&
        my < view.bounds.maxY - 0.004
      return nearX && nearY && !inside
    })
    return (nearNote || nearDimension) && nearView && (nearDimension || length < 0.03)
  })
  const dimensions = annotations
    .filter((item) => /^\d+\.\d+$/.test(item.text))
    .map((item) => {
      const line = displayLines
        .slice()
        .sort((left, right) => distanceToSegment(item.x, item.y, left) - distanceToSegment(item.x, item.y, right))[0]
      const shifted = item.x < 0.02 ? { ...item, x: 0.02 } : { ...item }
      if (!line || distanceToSegment(shifted.x, shifted.y, line) > 0.006) return shifted
      if (Math.abs(line.x1 - line.x2) < 1e-4) return { ...shifted, x: shifted.x + 0.0032 }
      if (Math.abs(line.y1 - line.y2) < 1e-4) return { ...shifted, y: shifted.y + 0.0024 }
      return shifted
    })
  const arrows = displayLines
    .filter((line) => {
      const length = Math.hypot(line.x2 - line.x1, line.y2 - line.y1)
      const axis = Math.abs(line.x1 - line.x2) < 1e-4 || Math.abs(line.y1 - line.y2) < 1e-4
      if (!axis || length < 0.008 || length > 0.05) return false
      const mx = (line.x1 + line.x2) / 2
      const my = (line.y1 + line.y2) / 2
      return dimensions.some((item) => Math.hypot(item.x - mx, item.y - my) < 0.008)
    })
    .flatMap((line) => {
      const dx = line.x2 - line.x1
      const dy = line.y2 - line.y1
      const length = Math.hypot(dx, dy) || 1
      return [
        { x: line.x1, y: line.y1, dx: dx / length, dy: dy / length },
        { x: line.x2, y: line.y2, dx: -dx / length, dy: -dy / length },
      ]
    })
  return {
    width,
    height,
    views,
    dimensions,
    labels,
    border: [...formatLines, ...titleLines, ...displayLines],
    arrows,
  }
}

export function parseSolidWorksDrawing(data: ArrayBuffer | Uint8Array): SolidWorksDrawing | null {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  const streams = streamsOf(bytes)
  if (!streams) return null
  const vbLists = streams['Contents/VBLists']
  if (!vbLists) return null
  const buckets = readBuckets(vbLists)
  const polylines = buckets.flatMap((bucket) => bucket.lines.map((line) => ({ points: [line.a, line.b] })))
  if (polylines.length < 8) return null
  const { notes, viewNames } = extractNotes(streams['Contents/Definition'])
  const sheet = buildSheet(
    buckets,
    streams['Contents/Definition'],
    streams['swXmlContents/KeyWords'],
    streams['Contents/DisplayLists'],
  )
  return { polylines, notes, viewNames, sheet }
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
