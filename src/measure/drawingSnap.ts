import type { SolidWorksDrawing } from '../formats/solidworksDrawing'
import { distance, interiorAngle, polygonArea, type Point2 } from './math'

export interface DrawingSegment {
  a: Point2
  b: Point2
}

export interface DrawingSnap {
  point: Point2
  kind: 'endpoint' | 'intersection'
}

export function drawingSegments(drawing: SolidWorksDrawing): DrawingSegment[] {
  const sheet = drawing.sheet
  if (!sheet) return []
  const segments: DrawingSegment[] = []
  const add = (x1: number, y1: number, x2: number, y2: number) => {
    if (Math.hypot(x2 - x1, y2 - y1) < 1e-9) return
    segments.push({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 } })
  }
  for (const line of sheet.border) add(line.x1, line.y1, line.x2, line.y2)
  for (const view of sheet.views) {
    for (const line of view.lines) add(line.x1, line.y1, line.x2, line.y2)
  }
  return segments
}

export function drawingIntersections(segments: DrawingSegment[]): Point2[] {
  const hits: Point2[] = []
  const cell = 0.01
  const buckets = new Map<string, number[]>()
  segments.forEach((segment, index) => {
    const minX = Math.min(segment.a.x, segment.b.x)
    const maxX = Math.max(segment.a.x, segment.b.x)
    const minY = Math.min(segment.a.y, segment.b.y)
    const maxY = Math.max(segment.a.y, segment.b.y)
    for (let x = Math.floor(minX / cell); x <= Math.floor(maxX / cell); x += 1) {
      for (let y = Math.floor(minY / cell); y <= Math.floor(maxY / cell); y += 1) {
        const id = `${x}:${y}`
        const bucket = buckets.get(id) ?? []
        bucket.push(index)
        buckets.set(id, bucket)
      }
    }
  })
  const seen = new Set<string>()
  for (const bucket of buckets.values()) {
    for (let i = 0; i < bucket.length; i += 1) {
      for (let j = i + 1; j < bucket.length; j += 1) {
        const left = bucket[i]
        const right = bucket[j]
        const pair = left < right ? `${left}:${right}` : `${right}:${left}`
        if (seen.has(pair)) continue
        seen.add(pair)
        const hit = segmentIntersection(segments[left], segments[right])
        if (hit) hits.push(hit)
      }
    }
  }
  return hits
}

export function snapDrawingPoint(
  segments: DrawingSegment[],
  cursor: Point2,
  radius: number,
  enabled: boolean,
  intersections: Point2[] = [],
): DrawingSnap | null {
  if (!enabled || radius <= 0) return null
  let best: DrawingSnap | null = null
  let bestDist = radius
  const consider = (point: Point2, kind: DrawingSnap['kind']) => {
    const dist = distance(cursor, point)
    if (dist <= bestDist) {
      best = { point, kind }
      bestDist = dist
    }
  }
  for (const segment of segments) {
    if (nearSegment(segment, cursor, radius)) {
      consider(segment.a, 'endpoint')
      consider(segment.b, 'endpoint')
    }
  }
  for (const point of intersections) consider(point, 'intersection')
  return best
}

function nearSegment(segment: DrawingSegment, cursor: Point2, radius: number): boolean {
  return (
    cursor.x >= Math.min(segment.a.x, segment.b.x) - radius &&
    cursor.x <= Math.max(segment.a.x, segment.b.x) + radius &&
    cursor.y >= Math.min(segment.a.y, segment.b.y) - radius &&
    cursor.y <= Math.max(segment.a.y, segment.b.y) + radius
  )
}

export function drawingDistance(a: Point2, b: Point2): number {
  return distance(a, b)
}

export function drawingArea(points: Point2[]): number {
  return polygonArea(points)
}

export function drawingAngle(a: Point2, vertex: Point2, c: Point2): number {
  return interiorAngle(a, vertex, c)
}

function segmentIntersection(left: DrawingSegment, right: DrawingSegment): Point2 | null {
  const dax = left.b.x - left.a.x
  const day = left.b.y - left.a.y
  const dbx = right.b.x - right.a.x
  const dby = right.b.y - right.a.y
  const denom = dax * dby - day * dbx
  if (Math.abs(denom) < 1e-12) return null
  const dx = right.a.x - left.a.x
  const dy = right.a.y - left.a.y
  const t = (dx * dby - dy * dbx) / denom
  const u = (dx * day - dy * dax) / denom
  if (t < -1e-8 || t > 1 + 1e-8 || u < -1e-8 || u > 1 + 1e-8) return null
  return { x: left.a.x + t * dax, y: left.a.y + t * day }
}
