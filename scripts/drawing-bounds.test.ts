import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { drawingBounds, parseSolidWorksDrawing } from '../src/formats/solidworksDrawing'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

describe('drawing polyline cluster', () => {
  it('keeps LEGO drawing edges inside the brick size', () => {
    const drawing = parseSolidWorksDrawing(
      new Uint8Array(readFileSync(resolve(root, 'public/samples/native/lego_brick.slddrw'))),
    )
    expect(drawing).not.toBeNull()
    const bounds = drawingBounds(drawing!)
    const size = bounds.max.map((value, index) => value - bounds.min[index])
    expect(Math.max(...size)).toBeLessThan(0.08)
    expect(drawing!.polylines.length).toBeGreaterThan(100)
    expect(drawing!.sheet?.views.every((view) => view.lines.length > 10)).toBe(true)
    expect(drawing!.sheet?.views.some((view) => view.label === '侧视' && view.lines.length > 20)).toBe(true)
    expect(drawing!.sheet?.border.length ?? 0).toBeGreaterThan(20)
    expect(drawing!.sheet?.dimensions.some((item) => item.text === '2.00' || item.text === '16.00')).toBe(true)
    const top = drawing!.sheet?.views.find((view) => view.label === '上视')
    const section = drawing!.sheet?.views.find((view) => view.label === '剖视')
    const bottom = drawing!.sheet?.views.find((view) => view.label === '下视')
    const span = (view: { lines: Array<{ x1: number; y1: number; x2: number; y2: number }> } | undefined) => {
      const xs = view?.lines.flatMap((line) => [line.x1, line.x2]) ?? []
      const ys = view?.lines.flatMap((line) => [line.y1, line.y2]) ?? []
      return { x: Math.max(...xs) - Math.min(...xs), y: Math.max(...ys) - Math.min(...ys) }
    }
    expect(span(top).x).toBeGreaterThan(span(top).y)
    expect(span(section).x).toBeGreaterThan(span(section).y)
    expect(span(bottom).x).toBeGreaterThan(span(bottom).y)
    const iso = drawing!.sheet?.views.find((view) => view.label === '轴测')
    const isoLines = iso?.lines ?? []
    const slope = (line: { x1: number; y1: number; x2: number; y2: number }) => {
      const dx = line.x2 - line.x1
      const dy = line.y2 - line.y1
      if (Math.abs(dx) < 0.001) return 0
      return dy / dx
    }
    const rising = isoLines.filter((line) => slope(line) > 0.35)
    const falling = isoLines.filter((line) => slope(line) < -0.35)
    // Sheet Y grows upward. The viewer flips Y, so a brick that rises to the
    // right on screen has more negative slopes in these stored coordinates.
    expect(falling.length).toBeGreaterThan(rising.length)
    const isoYs = isoLines.flatMap((line) => [line.y1, line.y2])
    const isoMid = (Math.min(...isoYs) + Math.max(...isoYs)) / 2
    const studsAbove = isoLines.filter((line) => (line.y1 + line.y2) / 2 > isoMid).length
    const studsBelow = isoLines.filter((line) => (line.y1 + line.y2) / 2 < isoMid).length
    expect(studsAbove).toBeGreaterThan(studsBelow)
  }, 15000)
})
