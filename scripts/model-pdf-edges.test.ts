import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { parseSolidWorksMesh } from '../src/formats/solidworksMesh'
import { projectVisibleDrawingEdges } from '../src/viewer/modelPdfEdges'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

describe('NIST part PDF edges', () => {
  it('exports visible CAD edges without triangle diagonals or stray NDC lines', () => {
    const parsed = parseSolidWorksMesh(
      'nist_ftc_06.sldprt',
      new Uint8Array(readFileSync(resolve(root, 'public/samples/native/nist_ftc_06.sldprt'))),
    )
    const mesh = parsed.mesh
    expect(mesh).not.toBeNull()
    const unique = new Set<string>()
    for (let i = 0; i < mesh!.indices.length; i += 3) {
      const ids = [mesh!.indices[i], mesh!.indices[i + 1], mesh!.indices[i + 2]]
      for (let edge = 0; edge < 3; edge += 1) {
        const a = ids[edge]
        const b = ids[(edge + 1) % 3]
        unique.add(a < b ? `${a}:${b}` : `${b}:${a}`)
      }
    }
    let minX = Infinity
    let minY = Infinity
    let minZ = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    let maxZ = -Infinity
    for (let i = 0; i < mesh!.positions.length; i += 3) {
      minX = Math.min(minX, mesh!.positions[i])
      minY = Math.min(minY, mesh!.positions[i + 1])
      minZ = Math.min(minZ, mesh!.positions[i + 2])
      maxX = Math.max(maxX, mesh!.positions[i])
      maxY = Math.max(maxY, mesh!.positions[i + 1])
      maxZ = Math.max(maxZ, mesh!.positions[i + 2])
    }
    const center = new THREE.Vector3((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2)
    const size = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ)
    const camera = new THREE.PerspectiveCamera(45, 900 / 700, Math.max(size / 200, 0.0001), size * 40)
    camera.position.copy(center).add(new THREE.Vector3(size, size * 0.8, size))
    camera.lookAt(center)
    camera.updateMatrixWorld()
    camera.updateProjectionMatrix()
    const viewProjection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    const segments = projectVisibleDrawingEdges(
      [{ positions: mesh!.positions, indices: mesh!.indices, cadEdges: mesh!.edges }],
      {
        camera: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
        viewProjection: [...viewProjection.elements],
        width: 900,
        height: 700,
      },
    )
    expect(segments.length).toBeGreaterThan(80)
    expect(segments.length).toBeLessThan(unique.size * 0.7)
    expect(
      segments.every((segment) =>
        [segment.x1, segment.y1, segment.x2, segment.y2].every(
          (value) => Number.isFinite(value) && value >= -1.001 && value <= 1.001,
        ),
      ),
    ).toBe(true)
    const spans = segments.map((segment) => Math.hypot(segment.x2 - segment.x1, segment.y2 - segment.y1))
    expect(Math.max(...spans)).toBeLessThan(1.6)
  })
})
