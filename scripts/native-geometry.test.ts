import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseSolidWorksMesh } from '../src/formats/solidworksMesh'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function sample(path: string): Uint8Array {
  return new Uint8Array(readFileSync(resolve(root, path)))
}

describe('SolidWorks display-mesh geometry', () => {
  it('reads the NIST SolidWorks 2018 part as a triangle mesh', () => {
    const result = parseSolidWorksMesh('nist_ftc_06.sldprt', sample('public/samples/native/nist_ftc_06.sldprt'))
    expect(result.mesh).not.toBeNull()
    expect(result.mesh!.triangleCount).toBeGreaterThan(1000)
    expect(result.mesh!.positions.length).toBeGreaterThan(100)
  })

  it('reads the NIST box assembly display mesh', () => {
    const result = parseSolidWorksMesh('nist_mtc_box.sldasm', sample('public/samples/native/nist_mtc_box.sldasm'))
    expect(result.mesh).not.toBeNull()
    expect(result.mesh!.triangleCount).toBeGreaterThan(1000)
  })

  it('does not treat a drawing DisplayLists stream as a part mesh', () => {
    const result = parseSolidWorksMesh('lego_brick.slddrw', sample('public/samples/native/lego_brick.slddrw'))
    expect(result.mesh).toBeNull()
    expect(result.reason).toBe('drawing')
  })
})
