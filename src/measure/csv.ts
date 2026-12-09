/**
 * Measurement list as CSV. This module does not import the viewer or the DOM.
 *
 * The drawing-value column is always written. A fixed header is easier to
 * open in a spreadsheet than a file whose columns disappear when the scale
 * is 1. At 1:1 the drawing value matches the result for lengths, areas, and
 * arcs. Angles and coordinates ignore scale, so those two cells still match
 * when the scale is not 1. The scale column records the current factor as
 * `1:N` on every row, because the app has one scale at a time.
 *
 * Output is UTF-8 with a leading BOM, uses CRLF, and quotes a field that
 * contains a comma, quote, or line break (RFC 4180). Quotes inside a quoted
 * field are doubled. The caller passes the header text so it follows the
 * current UI language.
 */

export interface MeasurementCsvRow {
  /** Localized kind, such as 距离 or Distance. */
  kind: string
  /** Scaled value, the same text shown in the inspect panel. */
  result: string
  /** Drawing-space value, before the user scale. */
  drawing: string
  /** Unit symbol. Degrees for an angle, squared for an area, blank for a point or a unitless length. */
  unit: string
}

export interface MeasurementCsvHeaders {
  index: string
  kind: string
  result: string
  drawing: string
  unit: string
  scale: string
}

const BOM = '\uFEFF'

/** Unit cell. An angle is degrees even when the drawing length unit is millimetres. */
export function measurementUnitLabel(type: string, symbol: string): string {
  if (type === 'angle') return '°'
  if (type === 'point' || symbol.length === 0) return ''
  if (type === 'area') return `${symbol}²`
  return symbol
}

/** `plan.dxf` and `dir\\plan.DWG` both become `plan-measurements.csv`. */
export function measurementCsvFilename(drawingName: string): string {
  const base = drawingName.split(/[/\\]/).pop() ?? ''
  const stem = base.replace(/\.(dwg|dxf)$/i, '').trim()
  return `${stem || 'drawing'}-measurements.csv`
}

/** Scale cell, matching the 1:N buttons. A missing or non-positive scale is written as 1:1. */
export function formatCsvScale(scale: number): string {
  if (!Number.isFinite(scale) || scale <= 0) return '1:1'
  return `1:${scale}`
}

function csvField(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`
  return value
}

export function buildMeasurementCsv(
  rows: readonly MeasurementCsvRow[],
  headers: MeasurementCsvHeaders,
  scale: number,
): string {
  const scaleText = formatCsvScale(scale)
  const lines = [
    [headers.index, headers.kind, headers.result, headers.drawing, headers.unit, headers.scale],
    ...rows.map((row, index) => [String(index + 1), row.kind, row.result, row.drawing, row.unit, scaleText]),
  ]
  const body = lines.map((line) => line.map(csvField).join(',')).join('\r\n')
  return `${BOM}${body}\r\n`
}
