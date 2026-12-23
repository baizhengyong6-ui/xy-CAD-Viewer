import { describe, expect, it } from 'vitest'
import {
  buildMeasurementCsv,
  formatCsvScale,
  measurementCsvFilename,
  measurementUnitLabel,
  type MeasurementCsvHeaders,
  type MeasurementCsvRow,
} from './csv'

const zh: MeasurementCsvHeaders = {
  index: '序号',
  kind: '类型',
  result: '结果',
  drawing: '图面值',
  unit: '单位',
  scale: '比例',
}

const en: MeasurementCsvHeaders = {
  index: 'No.',
  kind: 'Type',
  result: 'Result',
  drawing: 'Drawing value',
  unit: 'Unit',
  scale: 'Scale',
}

function records(csv: string): string[] {
  expect(csv.charCodeAt(0)).toBe(0xfeff)
  expect(csv.endsWith('\r\n')).toBe(true)
  const stripped = csv.replace(/\r\n/g, '')
  expect(stripped.includes('\n')).toBe(false)
  expect(stripped.includes('\r')).toBe(false)
  return csv.slice(1).split('\r\n').slice(0, -1)
}

describe('measurement CSV', () => {
  it('writes a BOM, CRLF, and the caller headers for an empty list', () => {
    const csv = buildMeasurementCsv([], zh, 1)
    expect(csv).toBe('\uFEFF序号,类型,结果,图面值,单位,比例\r\n')
    expect(records(csv)).toEqual(['序号,类型,结果,图面值,单位,比例'])
    expect(records(buildMeasurementCsv([], en, 1))).toEqual(['No.,Type,Result,Drawing value,Unit,Scale'])
  })

  it('keeps Chinese text unquoted and writes one row per measurement', () => {
    const rows: MeasurementCsvRow[] = [
      { kind: '距离', result: '100.00 mm', drawing: '100.00 mm', unit: 'mm' },
      { kind: '面积', result: '1.00 m²', drawing: '1.00 m²', unit: 'm²' },
    ]
    const csv = buildMeasurementCsv(rows, zh, 1)
    expect(records(csv)).toEqual([
      '序号,类型,结果,图面值,单位,比例',
      '1,距离,100.00 mm,100.00 mm,mm,1:1',
      '2,面积,1.00 m²,1.00 m²,m²,1:1',
    ])
    expect(csv.includes('"距离"')).toBe(false)
  })

  it('always includes the drawing value, including when the scale is not 1', () => {
    const csv = buildMeasurementCsv(
      [{ kind: '距离', result: '1000.00 mm', drawing: '10.00 mm', unit: 'mm' }],
      zh,
      100,
    )
    expect(records(csv)[1]).toBe('1,距离,1000.00 mm,10.00 mm,mm,1:100')
  })

  it('quotes commas, quotes, and line breaks, and doubles quotes inside a field', () => {
    const csv = buildMeasurementCsv(
      [
        {
          kind: '说"明',
          result: '1.50, 2.00',
          drawing: 'line1\nline2',
          unit: '',
        },
      ],
      zh,
      1,
    )
    expect(csv).toBe('\uFEFF序号,类型,结果,图面值,单位,比例\r\n1,"说""明","1.50, 2.00","line1\nline2",,1:1\r\n')
  })

  it('repeats an angle in the result and the drawing value because angles ignore scale', () => {
    const csv = buildMeasurementCsv(
      [{ kind: '角度', result: '90.00°', drawing: '90.00°', unit: measurementUnitLabel('angle', 'mm') }],
      zh,
      50,
    )
    expect(records(csv)[1]).toBe('1,角度,90.00°,90.00°,°,1:50')
  })

  it('quotes a coordinate pair and leaves the unit cell blank', () => {
    const csv = buildMeasurementCsv(
      [
        {
          kind: '坐标',
          result: '0.00, 0.00 mm',
          drawing: '0.00, 0.00 mm',
          unit: measurementUnitLabel('point', 'mm'),
        },
      ],
      zh,
      100,
    )
    expect(records(csv)[1]).toBe('1,坐标,"0.00, 0.00 mm","0.00, 0.00 mm",,1:100')
  })

  it('names the file from the drawing stem', () => {
    expect(measurementCsvFilename('measure-fixture.dxf')).toBe('measure-fixture-measurements.csv')
    expect(measurementCsvFilename('samples/dxf/plan.DWG')).toBe('plan-measurements.csv')
    expect(measurementCsvFilename('C:\\drawings\\房.dxf')).toBe('房-measurements.csv')
    expect(measurementCsvFilename('')).toBe('drawing-measurements.csv')
  })

  it('labels units for area, angle, point, and a unitless length', () => {
    expect(measurementUnitLabel('distance', 'mm')).toBe('mm')
    expect(measurementUnitLabel('arc', 'm')).toBe('m')
    expect(measurementUnitLabel('area', 'mm')).toBe('mm²')
    expect(measurementUnitLabel('angle', 'mm')).toBe('°')
    expect(measurementUnitLabel('point', 'mm')).toBe('')
    expect(measurementUnitLabel('distance', '')).toBe('')
    expect(formatCsvScale(1)).toBe('1:1')
    expect(formatCsvScale(100)).toBe('1:100')
    expect(formatCsvScale(Number.NaN)).toBe('1:1')
  })
})
