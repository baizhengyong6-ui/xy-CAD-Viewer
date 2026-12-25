export type MeasureToolId = 'distance' | 'area' | 'angle' | 'arc' | 'point'

const MEASURE_TOOLS: ReadonlySet<string> = new Set(['distance', 'area', 'angle', 'arc', 'point'])

export function isMeasureTool(tool: string): tool is MeasureToolId {
  return MEASURE_TOOLS.has(tool)
}

/** Keep the same measure tool after a finished pick; leave it after cancel or a tool switch. */
export function shouldContinueMeasure(input: {
  token: number
  activeToken: number
  tool: MeasureToolId
  activeTool: string
  previousCount: number
  nextCount: number
}): boolean {
  return (
    input.token === input.activeToken &&
    input.activeTool === input.tool &&
    input.nextCount > input.previousCount
  )
}
