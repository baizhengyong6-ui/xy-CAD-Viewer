import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseSolidWorksMesh } from '../src/formats/solidworksMesh'
import { parseSolidWorksDrawing } from '../src/formats/solidworksDrawing'
import { readAssemblyTree } from '../src/formats/solidworksAssembly'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function sample(path: string): Uint8Array {
  return new Uint8Array(readFileSync(resolve(root, path)))
}

describe('SolidWorks assembly and drawing readers', () => {
  it('reads assembly component instances from COMPINSTANCETREE', () => {
    const tree = readAssemblyTree(sample('public/samples/native/nist_mtc_box.sldasm'))
    expect(tree?.instances.length).toBeGreaterThan(10)
    expect(tree?.instances.some((item) => /box/i.test(item.name))).toBe(true)
  })

  it('splits the NIST assembly display mesh across named parts', () => {
    const result = parseSolidWorksMesh('nist_mtc_box.sldasm', sample('public/samples/native/nist_mtc_box.sldasm'))
    expect(result.hasPartIdentity).toBe(true)
    expect(result.parts.filter((part) => part.mesh).length).toBeGreaterThan(3)
    expect(result.parts.some((part) => /box/i.test(part.name) && part.mesh)).toBe(true)
  })

  it('reads cached drawing edges from the LEGO drawing', () => {
    const drawing = parseSolidWorksDrawing(sample('public/samples/native/lego_brick.slddrw'))
    expect(drawing).not.toBeNull()
    expect(drawing!.polylines.length).toBeGreaterThan(100)
    expect(drawing!.sheet?.views.length ?? 0).toBeGreaterThan(2)
    expect(drawing!.notes.some((note) => /TOP VIEW|DO NOT SCALE/i.test(note))).toBe(true)
  }, 15000)
})
