import { describe, expect, it } from 'vitest'
import { collectPdfPaths, layoutPdfWindow, paperSize, renderVectorPdf } from './pdfVector'

describe('vector PDF layout', () => {
  it('knows A4, A3 and A0 paper sizes', () => {
    expect(paperSize('a4', false)).toEqual({ width: 210, height: 297 })
    expect(paperSize('a3', true)).toEqual({ width: 420, height: 297 })
    expect(paperSize('a0', false).width).toBe(841)
  })

  it('fits a window to the paper and honours a fixed scale', () => {
    const box = { minX: 0, minY: 0, maxX: 100, maxY: 50 }
    const fit = layoutPdfWindow(box, { paper: 'a4', scale: 'fit' }, 4)
    expect(fit.mmPerUnit).toBeGreaterThan(1)
    const fixed = layoutPdfWindow(box, { paper: 'a4', scale: '1:1' }, 4)
    expect(fixed.mmPerUnit).toBe(1)
    const half = layoutPdfWindow(box, { paper: 'a3', scale: '1:50' }, 4)
    expect(half.mmPerUnit).toBeCloseTo(1 / 50)
  })

  it('collects lines and circles inside the plot window', () => {
    const paths = collectPdfPaths(
      [
        { dxfTypeName: 'LINE', startPoint: { x: 0, y: 0 }, endPoint: { x: 100, y: 0 } },
        { dxfTypeName: 'CIRCLE', center: { x: 10, y: 10 }, radius: 4 },
        { dxfTypeName: 'LINE', startPoint: { x: 400, y: 400 }, endPoint: { x: 410, y: 400 } },
      ],
      { minX: 0, minY: 0, maxX: 120, maxY: 40 },
    )
    expect(paths.map((path) => path.kind)).toEqual(['line', 'circle'])
  })

  it('writes vector path operators instead of a page image', async () => {
    const bytes = await renderVectorPdf(
      [{ kind: 'line', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }],
      { minX: 0, minY: 0, maxX: 100, maxY: 20 },
      { paper: 'a4', scale: 'fit' },
      4,
      'fixture',
    )
    const text = new TextDecoder('latin1').decode(bytes)
    expect(text.startsWith('%PDF')).toBe(true)
    expect(text).toMatch(/\sm\n|\sl\n|\sS\n/)
    expect(text.includes('/Subtype /Image')).toBe(false)
  })

  it('falls back to ASCII footer text when the Chinese font is unavailable', async () => {
    const bytes = await renderVectorPdf(
      [{ kind: 'line', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }],
      { minX: 0, minY: 0, maxX: 100, maxY: 20 },
      { paper: 'a4', scale: 'fit' },
      4,
      'nist_ftc_06.sldprt · 览图',
    )
    const text = new TextDecoder('latin1').decode(bytes)
    expect(text).toContain('Lantu')
    expect(text.includes('%EVp')).toBe(false)
  })
})
