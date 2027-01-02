import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { providePdfFontBytes, renderVectorPdf } from '../src/viewer/pdfVector'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

describe('PDF footer font', () => {
  it('embeds Noto Sans SC so 览图 stays readable', async () => {
    providePdfFontBytes(new Uint8Array(readFileSync(resolve(root, 'public/cad-data/fonts/NotoSansSC-Regular.ttf'))))
    const bytes = await renderVectorPdf(
      [{ kind: 'line', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }],
      { minX: 0, minY: 0, maxX: 100, maxY: 20 },
      { paper: 'a4', scale: 'fit' },
      4,
      'nist_ftc_06.sldprt · 览图',
    )
    const text = new TextDecoder('latin1').decode(bytes)
    expect(text).toContain('NotoSansSC')
    expect(text).toContain('Identity-H')
    expect(text.includes('%EVp')).toBe(false)
    expect(text.includes('/Subtype /Image')).toBe(false)
  })
})
