import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { glbTriangleCount, parseRevitGeometry } from '../src/formats/revitMesh'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function sample(path: string): Uint8Array {
  return new Uint8Array(readFileSync(resolve(root, path)))
}

const wasm = sample('vendor/rvt-rs/pkg/rvt_bg.wasm')
const familyWasm = sample('vendor/rvt-family/pkg/rvt_family_bg.wasm')

describe('Revit geometry from real files', () => {
  it('exports a triangle mesh from the Revit 2024 office layout', async () => {
    const result = await parseRevitGeometry(sample('public/samples/native/office_layout_2024.rvt'), wasm)
    expect(result.glb).not.toBeNull()
    expect(glbTriangleCount(result.glb!)).toBeGreaterThan(100)
    expect(result.groups.some((group) => group.kind === 'component')).toBe(true)
    expect(result.groups.some((group) => group.kind === 'category' && group.name === '墙')).toBe(true)
    expect(result.groups.some((group) => group.kind === 'storey' && group.name === 'Level 0')).toBe(true)
  }, 20000)

  it('exports geometry from the Revit 2025 family and template', async () => {
    const family = await parseRevitGeometry(sample('public/samples/native/bimo_evaporator_2025.rfa'), wasm)
    const template = await parseRevitGeometry(sample('public/samples/native/bimo_hvac_2025.rte'), wasm)
    expect(glbTriangleCount(family.glb ?? new Uint8Array())).toBeGreaterThan(0)
    expect(glbTriangleCount(template.glb ?? new Uint8Array())).toBeGreaterThan(100)
  }, 20000)

  it('returns no mesh for the empty Revit 2013 family', async () => {
    const result = await parseRevitGeometry(sample('public/samples/native/empty.rfa'), wasm, familyWasm)
    expect(glbTriangleCount(result.glb ?? new Uint8Array())).toBe(0)
  })

  it('reads storey names from the office layout even when used as level content', async () => {
    const result = await parseRevitGeometry(sample('public/samples/native/office_layout_2024.rvt'), wasm)
    expect(result.storeys.some((storey) => storey.name === 'Level 0')).toBe(true)
  }, 20000)
})
