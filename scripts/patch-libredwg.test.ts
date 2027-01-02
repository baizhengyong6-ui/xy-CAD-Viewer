import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

describe('LibreDWG open guards', () => {
  it('skips corrupt proxy payloads instead of allocating from a bogus bit length', () => {
    const worker = readFileSync(
      resolve(root, 'node_modules/@mlightcad/libredwg-converter/dist/libredwg-parser-worker.js'),
      'utf8',
    )
    expect(worker).toContain('xinyao-dwg-guard')
    expect(worker).toContain('bits>8388608*8')
    expect(worker).not.toContain('v=d.dwg_entity_proxy_entity_get_entity_data(t),w=I?$e(I)')
  })
})
