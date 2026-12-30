import type { AcGeIntersectPrimitive } from '@mlightcad/geometry-engine'
import {
  angleOnArc,
  chooseSnap,
  distance,
  lineCircleIntersections,
  nearestOnSegment,
  segmentSegmentIntersection,
  type SnapCandidate,
  type SnapKind,
  type Vec2,
} from './snap'

const SAMPLE_COUNT = 192
const REFINE_STEPS = 28
const DEDUPE_TOL = 1e-5
const ON_CURVE_TOL = 1e-3

export interface SnapCurveLine {
  kind: 'line'
  start: Vec2
  end: Vec2
}

export interface SnapCurveArc {
  kind: 'arc'
  center: Vec2
  radius: number
  startAngle: number
  endAngle: number
  full: boolean
}

export interface SnapCurveEllipse {
  kind: 'ellipse'
  center: Vec2
  major: Vec2
  majorRadius: number
  minorRadius: number
  startAngle: number
  endAngle: number
  full: boolean
}

export interface SnapCurveSpline {
  kind: 'spline'
  evaluate: (t: number) => Vec2
  t0: number
  t1: number
  closed: boolean
}

export type SnapCurve = SnapCurveLine | SnapCurveArc | SnapCurveEllipse | SnapCurveSpline

export interface KernelSnapHit {
  x: number
  y: number
  type: number
}

const STRONG_SNAP_TYPES = new Set([1, 2, 3, 6])

function xy(point: { x: number; y: number }): Vec2 {
  return { x: point.x, y: point.y }
}

function splineRange(spline: { knots: number[]; degree: number }): { t0: number; t1: number } {
  const knots = spline.knots
  const degree = spline.degree
  return {
    t0: knots[degree] ?? 0,
    t1: knots[knots.length - degree - 1] ?? 1,
  }
}

function isFullSweep(start: number, end: number): boolean {
  const sweep = Math.abs(end - start)
  return sweep < 1e-9 || Math.abs(sweep - Math.PI * 2) < 1e-6
}

function normalizeSweep(start: number, end: number): number {
  const tau = Math.PI * 2
  let sweep = (end - start) % tau
  if (sweep < 0) sweep += tau
  return sweep
}

/** Convert a kernel intersection primitive into a 2D snap curve. */
export function snapCurveFromPrimitive(primitive: AcGeIntersectPrimitive): SnapCurve | null {
  if (primitive.kind === 'line') {
    if (primitive.extent !== 'bounded') return null
    return { kind: 'line', start: xy(primitive.line.startPoint), end: xy(primitive.line.endPoint) }
  }
  if (primitive.kind === 'circArc') {
    const arc = primitive.arc
    return {
      kind: 'arc',
      center: xy(arc.center),
      radius: arc.radius,
      startAngle: arc.startAngle,
      endAngle: arc.endAngle,
      full: isFullSweep(arc.startAngle, arc.endAngle),
    }
  }
  if (primitive.kind === 'ellipseArc') {
    const arc = primitive.arc
    const major = arc.majorAxis
    return {
      kind: 'ellipse',
      center: xy(arc.center),
      major: { x: major.x, y: major.y },
      majorRadius: arc.majorAxisRadius,
      minorRadius: arc.minorAxisRadius,
      startAngle: arc.startAngle,
      endAngle: arc.endAngle,
      full: isFullSweep(arc.startAngle, arc.endAngle),
    }
  }
  const spline = primitive.spline
  const range = splineRange(spline)
  return {
    kind: 'spline',
    evaluate: (t) => xy(spline.evaluateAt(t)),
    t0: range.t0,
    t1: range.t1,
    closed: spline.closed,
  }
}

export function sampleSpline(curve: SnapCurveSpline, count = SAMPLE_COUNT): Vec2[] {
  const points: Vec2[] = []
  const last = Math.max(count, 2)
  for (let i = 0; i < last; i += 1) {
    const t = i === last - 1 ? curve.t1 : curve.t0 + ((curve.t1 - curve.t0) * i) / (last - 1)
    points.push(curve.evaluate(t))
  }
  return points
}

function sampleParameter(curve: SnapCurveSpline, index: number, count: number): number {
  if (index >= count - 1) return curve.t1
  return curve.t0 + ((curve.t1 - curve.t0) * index) / (count - 1)
}

function pointOnLine(point: Vec2, start: Vec2, end: Vec2, tolerance: number): boolean {
  return distance(point, nearestOnSegment(point, start, end)) <= tolerance
}

function pointOnArc(point: Vec2, arc: SnapCurveArc, tolerance: number): boolean {
  if (Math.abs(distance(point, arc.center) - arc.radius) > tolerance) return false
  if (arc.full) return true
  return angleOnArc(Math.atan2(point.y - arc.center.y, point.x - arc.center.x), arc.startAngle, arc.endAngle)
}

function ellipsePoint(curve: SnapCurveEllipse, angle: number): Vec2 {
  const majorLen = Math.hypot(curve.major.x, curve.major.y) || 1
  const ux = curve.major.x / majorLen
  const uy = curve.major.y / majorLen
  return {
    x: curve.center.x + Math.cos(angle) * curve.majorRadius * ux + Math.sin(angle) * curve.minorRadius * -uy,
    y: curve.center.y + Math.cos(angle) * curve.majorRadius * uy + Math.sin(angle) * curve.minorRadius * ux,
  }
}

function ellipseAngle(curve: SnapCurveEllipse, point: Vec2): number {
  const majorLen = Math.hypot(curve.major.x, curve.major.y) || 1
  const ux = curve.major.x / majorLen
  const uy = curve.major.y / majorLen
  const dx = point.x - curve.center.x
  const dy = point.y - curve.center.y
  const localX = (dx * ux + dy * uy) / (curve.majorRadius || 1)
  const localY = (dx * -uy + dy * ux) / (curve.minorRadius || 1)
  return Math.atan2(localY, localX)
}

function pointOnEllipse(point: Vec2, curve: SnapCurveEllipse, tolerance: number): boolean {
  if (distance(point, ellipsePoint(curve, ellipseAngle(curve, point))) > tolerance) return false
  if (curve.full) return true
  return angleOnArc(ellipseAngle(curve, point), curve.startAngle, curve.endAngle)
}

function nearestOnSpline(point: Vec2, curve: SnapCurveSpline): Vec2 {
  const samples = sampleSpline(curve)
  let bestIndex = 0
  let bestDist = Infinity
  for (let i = 0; i < samples.length; i += 1) {
    const candidate = samples[i]
    if (!candidate) continue
    const d = distance(point, candidate)
    if (d < bestDist) {
      bestDist = d
      bestIndex = i
    }
  }
  let t0 = sampleParameter(curve, Math.max(0, bestIndex - 1), samples.length)
  let t1 = sampleParameter(curve, Math.min(samples.length - 1, bestIndex + 1), samples.length)
  for (let i = 0; i < REFINE_STEPS; i += 1) {
    const m1 = t0 + (t1 - t0) / 3
    const m2 = t1 - (t1 - t0) / 3
    if (distance(point, curve.evaluate(m1)) < distance(point, curve.evaluate(m2))) t1 = m2
    else t0 = m1
  }
  return curve.evaluate((t0 + t1) / 2)
}

function nearestOnArc(point: Vec2, arc: SnapCurveArc): Vec2 {
  const angle = Math.atan2(point.y - arc.center.y, point.x - arc.center.x)
  if (arc.full || angleOnArc(angle, arc.startAngle, arc.endAngle)) {
    const len = distance(point, arc.center)
    if (len < 1e-12) return { x: arc.center.x + arc.radius, y: arc.center.y }
    return {
      x: arc.center.x + ((point.x - arc.center.x) / len) * arc.radius,
      y: arc.center.y + ((point.y - arc.center.y) / len) * arc.radius,
    }
  }
  const start = {
    x: arc.center.x + Math.cos(arc.startAngle) * arc.radius,
    y: arc.center.y + Math.sin(arc.startAngle) * arc.radius,
  }
  const end = {
    x: arc.center.x + Math.cos(arc.endAngle) * arc.radius,
    y: arc.center.y + Math.sin(arc.endAngle) * arc.radius,
  }
  return distance(point, start) <= distance(point, end) ? start : end
}

function projectOntoCurve(point: Vec2, curve: SnapCurve): Vec2 | null {
  if (curve.kind === 'line') return nearestOnSegment(point, curve.start, curve.end)
  if (curve.kind === 'arc') return nearestOnArc(point, curve)
  if (curve.kind === 'ellipse') {
    const angle = ellipseAngle(curve, point)
    if (!curve.full && !angleOnArc(angle, curve.startAngle, curve.endAngle)) return null
    return ellipsePoint(curve, angle)
  }
  return nearestOnSpline(point, curve)
}

function pointOnCurve(point: Vec2, curve: SnapCurve, tolerance: number): boolean {
  if (curve.kind === 'line') return pointOnLine(point, curve.start, curve.end, tolerance)
  if (curve.kind === 'arc') return pointOnArc(point, curve, tolerance)
  if (curve.kind === 'ellipse') return pointOnEllipse(point, curve, tolerance)
  return distance(point, nearestOnSpline(point, curve)) <= tolerance
}

function signedSide(point: Vec2, start: Vec2, end: Vec2): number {
  return (end.x - start.x) * (point.y - start.y) - (end.y - start.y) * (point.x - start.x)
}

function refineBySign(
  spline: SnapCurveSpline,
  tStart: number,
  tEnd: number,
  sign: (point: Vec2) => number,
): Vec2 {
  let lo = tStart
  let hi = tEnd
  let slo = sign(spline.evaluate(lo))
  for (let i = 0; i < REFINE_STEPS; i += 1) {
    const mid = (lo + hi) / 2
    const smid = sign(spline.evaluate(mid))
    if (slo * smid <= 0) hi = mid
    else {
      lo = mid
      slo = smid
    }
  }
  return spline.evaluate((lo + hi) / 2)
}

function refineByDistance(spline: SnapCurveSpline, tStart: number, tEnd: number, other: SnapCurve): Vec2 {
  let lo = tStart
  let hi = tEnd
  for (let i = 0; i < REFINE_STEPS; i += 1) {
    const m1 = lo + (hi - lo) / 3
    const m2 = hi - (hi - lo) / 3
    const p1 = spline.evaluate(m1)
    const p2 = spline.evaluate(m2)
    const d1 = distance(p1, projectOntoCurve(p1, other) ?? p1)
    const d2 = distance(p2, projectOntoCurve(p2, other) ?? p2)
    if (d1 < d2) hi = m2
    else lo = m1
  }
  return spline.evaluate((lo + hi) / 2)
}

function acceptHit(hits: Vec2[], point: Vec2 | null, spline: SnapCurveSpline, other: SnapCurve): void {
  if (!point) return
  if (!pointOnCurve(point, spline, ON_CURVE_TOL) || !pointOnCurve(point, other, ON_CURVE_TOL)) return
  if (hits.some((hit) => distance(hit, point) <= DEDUPE_TOL)) return
  hits.push(point)
}

function intersectSplineLine(spline: SnapCurveSpline, line: SnapCurveLine): Vec2[] {
  const samples = sampleSpline(spline)
  const hits: Vec2[] = []
  for (let i = 0; i < samples.length - 1; i += 1) {
    const a = samples[i]
    const b = samples[i + 1]
    if (!a || !b) continue
    if (!segmentSegmentIntersection(a, b, line.start, line.end)) continue
    const refined = refineBySign(spline, sampleParameter(spline, i, samples.length), sampleParameter(spline, i + 1, samples.length), (point) =>
      signedSide(point, line.start, line.end),
    )
    const projected = nearestOnSegment(refined, line.start, line.end)
    acceptHit(hits, distance(refined, projected) <= ON_CURVE_TOL ? projected : refined, spline, line)
  }
  return hits
}

function intersectSplineArc(spline: SnapCurveSpline, arc: SnapCurveArc): Vec2[] {
  const samples = sampleSpline(spline)
  const hits: Vec2[] = []
  for (let i = 0; i < samples.length - 1; i += 1) {
    const a = samples[i]
    const b = samples[i + 1]
    if (!a || !b) continue
    const rawHits = lineCircleIntersections(a, b, arc.center, arc.radius).filter((point) => pointOnLine(point, a, b, 1e-6))
    if (rawHits.length === 0) continue
    const refined = refineBySign(
      spline,
      sampleParameter(spline, i, samples.length),
      sampleParameter(spline, i + 1, samples.length),
      (point) => distance(point, arc.center) - arc.radius,
    )
    const projected = nearestOnArc(refined, arc)
    acceptHit(hits, projected, spline, arc)
  }
  return hits
}

function ellipseSamples(curve: SnapCurveEllipse, count = 128): Vec2[] {
  const points: Vec2[] = []
  const sweep = curve.full ? Math.PI * 2 : normalizeSweep(curve.startAngle, curve.endAngle)
  const last = Math.max(count, 2)
  for (let i = 0; i < last; i += 1) {
    const angle = curve.full ? (i / last) * Math.PI * 2 : curve.startAngle + (sweep * i) / (last - 1)
    points.push(ellipsePoint(curve, angle))
  }
  return points
}

function intersectSampled(spline: SnapCurveSpline, samples: readonly Vec2[], other: SnapCurve): Vec2[] {
  const splineSamples = sampleSpline(spline)
  const hits: Vec2[] = []
  for (let i = 0; i < splineSamples.length - 1; i += 1) {
    const a = splineSamples[i]
    const b = splineSamples[i + 1]
    if (!a || !b) continue
    for (let j = 0; j < samples.length - 1; j += 1) {
      const c = samples[j]
      const d = samples[j + 1]
      if (!c || !d) continue
      if (!segmentSegmentIntersection(a, b, c, d)) continue
      const refined = refineByDistance(
        spline,
        sampleParameter(spline, i, splineSamples.length),
        sampleParameter(spline, i + 1, splineSamples.length),
        other,
      )
      acceptHit(hits, projectOntoCurve(refined, other) ?? refined, spline, other)
    }
  }
  return hits
}

/** Intersections that lie on both finite curves. At least one curve must be a spline. */
export function intersectSnapCurves(a: SnapCurve, b: SnapCurve): Vec2[] {
  if (a.kind !== 'spline' && b.kind !== 'spline') return []
  if (a.kind === 'spline' && b.kind === 'spline') return intersectSampled(a, sampleSpline(b), b)
  const spline = a.kind === 'spline' ? a : (b as SnapCurveSpline)
  const other = a.kind === 'spline' ? b : a
  if (other.kind === 'line') return intersectSplineLine(spline, other)
  if (other.kind === 'arc') return intersectSplineArc(spline, other)
  if (other.kind === 'ellipse') return intersectSampled(spline, ellipseSamples(other), other)
  return []
}

export function splineEndpoints(curve: SnapCurveSpline): Vec2[] {
  if (curve.closed) return [curve.evaluate(curve.t0)]
  return [curve.evaluate(curve.t0), curve.evaluate(curve.t1)]
}

export function splineSnapCandidates(
  curves: readonly SnapCurve[],
  cursor: Vec2,
  tolerance: number,
  kinds: { endpoint: boolean; intersection: boolean },
): SnapCandidate[] {
  const candidates: SnapCandidate[] = []
  if (kinds.endpoint) {
    for (const curve of curves) {
      if (curve.kind !== 'spline') continue
      for (const point of splineEndpoints(curve)) {
        if (distance(cursor, point) <= tolerance) candidates.push({ kind: 'endpoint', point })
      }
    }
  }
  if (kinds.intersection) {
    for (let i = 0; i < curves.length; i += 1) {
      for (let j = i + 1; j < curves.length; j += 1) {
        const left = curves[i]
        const right = curves[j]
        if (!left || !right) continue
        if (left.kind !== 'spline' && right.kind !== 'spline') continue
        for (const point of intersectSnapCurves(left, right)) {
          if (distance(cursor, point) <= tolerance) candidates.push({ kind: 'intersection', point })
        }
      }
    }
  }
  return candidates
}

function typeFromKind(kind: SnapKind): number {
  if (kind === 'endpoint') return 1
  if (kind === 'midpoint') return 2
  if (kind === 'center') return 3
  if (kind === 'quadrant') return 5
  if (kind === 'intersection') return 6
  if (kind === 'perpendicular') return 8
  return 10
}

/**
 * Keep an existing endpoint, midpoint, center, or intersection hit.
 * Otherwise prefer a spline endpoint or intersection inside the aperture.
 */
export function preferSplineSnap(
  original: KernelSnapHit | undefined,
  extras: readonly SnapCandidate[],
  cursor: Vec2,
): KernelSnapHit | undefined {
  if (original && STRONG_SNAP_TYPES.has(original.type)) return original
  const best = chooseSnap(cursor, extras, Number.POSITIVE_INFINITY)
  if (!best) return original
  return { x: best.point.x, y: best.point.y, type: typeFromKind(best.kind) }
}
