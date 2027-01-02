import { describe, expect, it } from 'vitest'
import { drawingPdfPaths, projectedEdgePaths } from './nativePdf'

describe('native pdf paths', () => {
  it('turns drawing sheet lines into vector paths', () => {
    const result = drawingPdfPaths({
      polylines: [],
      notes: [],
      viewNames: [],
      sheet: {
        width: 0.3,
        height: 0.2,
        views: [{ name: 'top', label: 'TOP', bounds: { minX: 0, minY: 0, maxX: 0.1, maxY: 0.1 }, lines: [{ x1: 0.01, y1: 0.01, x2: 0.05, y2: 0.01 }] }],
        dimensions: [],
        labels: [{ text: 'TOP VIEW', x: 0.02, y: 0.08 }],
        border: [{ x1: 0, y1: 0, x2: 0.3, y2: 0 }],
        arrows: [],
      },
    })
    expect(result?.paths.some((path) => path.kind === 'line')).toBe(true)
    expect(result?.paths.some((path) => path.kind === 'text' && path.text === 'TOP VIEW')).toBe(true)
    expect(result?.box.maxX).toBe(0.3)
  })

  it('bounds projected model edges', () => {
    const result = projectedEdgePaths([{ x1: 0, y1: 0, x2: 10, y2: 4 }])
    expect(result?.box).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 4 })
  })
})
