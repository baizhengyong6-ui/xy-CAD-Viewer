import { AcDbArc, AcDbLine, AcDbSpline, AcGePoint3d } from '@mlightcad/data-model'
import { describe, expect, it } from 'vitest'
import {
  intersectSnapCurves,
  preferSplineSnap,
  snapCurveFromPrimitive,
  splineSnapCandidates,
  type SnapCurve,
} from './splineSnap'

const KNOTS = [0, 0, 0, 0, 1, 1, 1, 1]

function curveOf(entity: { subGetIntersectCurves: () => Parameters<typeof snapCurveFromPrimitive>[0][] }): SnapCurve {
  const curve = snapCurveFromPrimitive(entity.subGetIntersectCurves()[0]!)
  if (!curve) throw new Error('missing snap curve')
  return curve
}

function splineA(): SnapCurve {
  return curveOf(
    new AcDbSpline(
      [
        new AcGePoint3d(0, 0, 0),
        new AcGePoint3d(30, 40, 0),
        new AcGePoint3d(70, -40, 0),
        new AcGePoint3d(100, 0, 0),
      ],
      KNOTS,
      undefined,
      3,
      false,
    ),
  )
}

function splineB(): SnapCurve {
  return curveOf(
    new AcDbSpline(
      [
        new AcGePoint3d(0, 20, 0),
        new AcGePoint3d(30, -30, 0),
        new AcGePoint3d(70, 30, 0),
        new AcGePoint3d(100, -20, 0),
      ],
      KNOTS,
      undefined,
      3,
      false,
    ),
  )
}

function near(point: { x: number; y: number }, x: number, y: number, tol = 0.05): void {
  expect(point.x).toBeGreaterThan(x - tol)
  expect(point.x).toBeLessThan(x + tol)
  expect(point.y).toBeGreaterThan(y - tol)
  expect(point.y).toBeLessThan(y + tol)
}

describe('spline object snap', () => {
  it('finds a spline-line intersection that lies on both finite curves', () => {
    const line = curveOf(new AcDbLine(new AcGePoint3d(20, -20, 0), new AcGePoint3d(20, 20, 0)))
    const hits = intersectSnapCurves(splineA(), line)
    expect(hits).toHaveLength(1)
    near(hits[0]!, 20, 11.546)
  })

  it('ignores a line that stops before the spline', () => {
    const line = curveOf(new AcDbLine(new AcGePoint3d(20, -20, 0), new AcGePoint3d(20, 5, 0)))
    expect(intersectSnapCurves(splineA(), line)).toEqual([])
  })

  it('finds spline-arc intersections that stay on the arc sweep', () => {
    const arc = curveOf(new AcDbArc(new AcGePoint3d(20, 0, 0), 15, 0, Math.PI))
    const hits = intersectSnapCurves(splineA(), arc)
    expect(hits.length).toBeGreaterThanOrEqual(2)
    near(hits[0]!, 6.685, 6.906, 0.08)
    near(hits[1]!, 31.879, 9.16, 0.08)
  })

  it('drops a circle hit that falls outside the arc', () => {
    const arc = curveOf(new AcDbArc(new AcGePoint3d(20, 0, 0), 15, Math.PI, Math.PI * 2))
    const hits = intersectSnapCurves(splineA(), arc)
    expect(hits.every((hit) => hit.y <= 0.05)).toBe(true)
  })

  it('finds spline-spline intersections', () => {
    const hits = intersectSnapCurves(splineA(), splineB())
    expect(hits.length).toBeGreaterThanOrEqual(3)
    near(hits[0]!, 8.919, 8.427, 0.08)
    near(hits[1]!, 50, 0, 0.05)
    near(hits[2]!, 91.081, -8.427, 0.08)
  })

  it('does not invent intersections between a line and an arc', () => {
    const line = curveOf(new AcDbLine(new AcGePoint3d(0, 0, 0), new AcGePoint3d(10, 0, 0)))
    const arc = curveOf(new AcDbArc(new AcGePoint3d(5, 0, 0), 5, 0, Math.PI))
    expect(intersectSnapCurves(line, arc)).toEqual([])
  })

  it('offers spline endpoints and intersections only inside the aperture', () => {
    const curves = [
      splineA(),
      curveOf(new AcDbLine(new AcGePoint3d(20, -20, 0), new AcGePoint3d(20, 20, 0))),
    ]
    const nearHit = splineSnapCandidates(curves, { x: 20.1, y: 11.55 }, 0.4, {
      endpoint: true,
      intersection: true,
    })
    expect(nearHit.some((item) => item.kind === 'intersection')).toBe(true)
    const far = splineSnapCandidates(curves, { x: 24, y: 16 }, 0.4, {
      endpoint: true,
      intersection: true,
    })
    expect(far).toEqual([])
    const ends = splineSnapCandidates(curves, { x: 0.05, y: 0.02 }, 0.2, {
      endpoint: true,
      intersection: false,
    })
    expect(ends).toEqual([{ kind: 'endpoint', point: { x: 0, y: 0 } }])
  })

  it('keeps an existing endpoint and replaces a nearest-point with a spline intersection', () => {
    const extras = [{ kind: 'intersection' as const, point: { x: 20, y: 11.55 } }]
    expect(preferSplineSnap({ x: 0, y: 0, type: 1 }, extras, { x: 0, y: 0 })).toEqual({ x: 0, y: 0, type: 1 })
    expect(preferSplineSnap({ x: 20, y: 11.7, type: 10 }, extras, { x: 20, y: 11.6 })).toEqual({
      x: 20,
      y: 11.55,
      type: 6,
    })
    expect(preferSplineSnap(undefined, extras, { x: 20, y: 11.6 })?.type).toBe(6)
    expect(
      preferSplineSnap(
        { x: 8.2, y: 9.1, type: 10 },
        [
          { kind: 'intersection', point: { x: 8.15, y: 9.2 } },
          { kind: 'intersection', point: { x: 8.92, y: 8.43 } },
        ],
        { x: 8.92, y: 8.43 },
      ),
    ).toEqual({ x: 8.92, y: 8.43, type: 6 })
  })
})
