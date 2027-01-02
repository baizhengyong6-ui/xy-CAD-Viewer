import { describe, expect, it } from 'vitest'
import { drawingSegments, snapDrawingPoint } from './drawingSnap'
import type { SolidWorksDrawing } from '../formats/solidworksDrawing'

const drawing: SolidWorksDrawing = {
  polylines: [],
  notes: [],
  viewNames: [],
  sheet: {
    width: 10,
    height: 10,
    views: [
      {
        name: 'top',
        label: 'TOP',
        bounds: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
        lines: [
          { x1: 0, y1: 0, x2: 4, y2: 0 },
          { x1: 2, y1: -1, x2: 2, y2: 1 },
        ],
      },
    ],
    dimensions: [],
    labels: [],
    border: [],
    arrows: [],
  },
}

describe('drawing snap', () => {
  it('snaps endpoints and line intersections', () => {
    const segments = drawingSegments(drawing)
    expect(snapDrawingPoint(segments, { x: 0.02, y: 0.01 }, 0.1, true)).toEqual({
      point: { x: 0, y: 0 },
      kind: 'endpoint',
    })
    const hit = snapDrawingPoint(segments, { x: 2.01, y: 0.01 }, 0.1, true, [{ x: 2, y: 0 }])
    expect(hit?.kind).toBe('intersection')
    expect(hit?.point.x).toBeCloseTo(2)
    expect(hit?.point.y).toBeCloseTo(0)
  })
})
