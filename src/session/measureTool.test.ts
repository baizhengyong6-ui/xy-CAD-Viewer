import { describe, expect, it } from 'vitest'
import { isMeasureTool, shouldContinueMeasure } from './measureTool'

describe('measure tool session', () => {
  it('treats distance, area, angle, arc, and point as measure tools', () => {
    expect(isMeasureTool('distance')).toBe(true)
    expect(isMeasureTool('area')).toBe(true)
    expect(isMeasureTool('angle')).toBe(true)
    expect(isMeasureTool('arc')).toBe(true)
    expect(isMeasureTool('point')).toBe(true)
    expect(isMeasureTool('select')).toBe(false)
    expect(isMeasureTool('pan')).toBe(false)
    expect(isMeasureTool('unknown')).toBe(false)
  })

  it('continues only when the same tool finished another measurement', () => {
    const finished = {
      token: 3,
      activeToken: 3,
      tool: 'distance' as const,
      activeTool: 'distance' as const,
      previousCount: 1,
      nextCount: 2,
    }
    expect(shouldContinueMeasure(finished)).toBe(true)
    expect(shouldContinueMeasure({ ...finished, tool: 'angle', activeTool: 'angle' })).toBe(true)
    expect(shouldContinueMeasure({ ...finished, nextCount: 1 })).toBe(false)
    expect(shouldContinueMeasure({ ...finished, activeTool: 'select' })).toBe(false)
    expect(shouldContinueMeasure({ ...finished, activeToken: 4 })).toBe(false)
  })
})
