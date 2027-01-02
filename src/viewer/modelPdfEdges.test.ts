import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import {
  clipSegmentToFrustum,
  collectDrawingEdges,
  projectVisibleDrawingEdges,
  type PdfMeshInput,
} from './modelPdfEdges'

const cubePositions = new Float32Array([
  0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0,
  0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1,
])
const cubeIndices = new Uint32Array([
  0, 1, 2, 0, 2, 3,
  4, 6, 5, 4, 7, 6,
  0, 4, 5, 0, 5, 1,
  3, 2, 6, 3, 6, 7,
  0, 3, 7, 0, 7, 4,
  1, 5, 6, 1, 6, 2,
])

const quadPositions = new Float32Array([
  0, 0, 0,
  1, 0, 0,
  1, 1, 0,
  0, 1, 0,
])
const quadIndices = new Uint32Array([0, 1, 2, 0, 2, 3])

function isoCamera(target = new THREE.Vector3(0.5, 0.5, 0.5)): {
  camera: THREE.PerspectiveCamera
  viewProjection: number[]
} {
  const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 100)
  camera.position.set(2.4, 2.1, 2.6)
  camera.lookAt(target)
  camera.updateMatrixWorld()
  camera.updateProjectionMatrix()
  const viewProjection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  return { camera, viewProjection: [...viewProjection.elements] }
}

function segmentLength(segment: { ax: number; ay: number; az: number; bx: number; by: number; bz: number }): number {
  return Math.hypot(segment.bx - segment.ax, segment.by - segment.ay, segment.bz - segment.az)
}

describe('3D PDF drawing edges', () => {
  it('keeps cube feature edges and drops face diagonals', () => {
    const edges = collectDrawingEdges(
      { positions: cubePositions, indices: cubeIndices },
      { x: 2.4, y: 2.1, z: 2.6 },
    )
    expect(edges.length).toBeGreaterThanOrEqual(9)
    expect(edges.length).toBeLessThanOrEqual(12)
    expect(edges.every((edge) => Math.abs(segmentLength(edge) - 1) < 1e-6)).toBe(true)
  })

  it('does not export the internal diagonal of a planar quad', () => {
    const edges = collectDrawingEdges(
      { positions: quadPositions, indices: quadIndices },
      { x: 0.5, y: 0.5, z: 2 },
    )
    expect(edges).toHaveLength(4)
    expect(edges.every((edge) => Math.abs(segmentLength(edge) - 1) < 1e-6)).toBe(true)
  })

  it('prefers stored CAD edges over tessellation edges', () => {
    const edges = collectDrawingEdges(
      {
        positions: quadPositions,
        indices: quadIndices,
        cadEdges: [0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0],
      },
      { x: 0.5, y: 0.5, z: 2 },
    )
    const keys = edges.map((edge) => `${edge.ax},${edge.ay},${edge.bx},${edge.by}`).sort()
    expect(keys).toContain('0,0,1,0')
    expect(keys).toContain('1,0,1,1')
    expect(edges.some((edge) => Math.abs(segmentLength(edge) - Math.SQRT2) < 1e-6)).toBe(false)
  })

  it('clips a segment that crosses the camera plane', () => {
    const clipped = clipSegmentToFrustum(
      { x: 0, y: 0, z: 0.2, w: 1 },
      { x: 0, y: 0, z: -4, w: -2 },
    )
    expect(clipped).not.toBeNull()
    expect(clipped![0].w).toBeGreaterThan(0)
    expect(clipped![1].w).toBeGreaterThan(0)
    const ndc = clipped!.map((point) => ({ x: point.x / point.w, y: point.y / point.w }))
    expect(ndc.every((point) => Math.abs(point.x) <= 1.001 && Math.abs(point.y) <= 1.001)).toBe(true)
  })

  it('projects only visible cube edges inside the view', () => {
    const { camera, viewProjection } = isoCamera()
    const mesh: PdfMeshInput = { positions: cubePositions, indices: cubeIndices }
    const segments = projectVisibleDrawingEdges([mesh], {
      camera: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
      viewProjection,
      width: 640,
      height: 640,
    })
    expect(segments.length).toBeGreaterThanOrEqual(6)
    expect(segments.length).toBeLessThan(12)
    expect(
      segments.every((segment) =>
        [segment.x1, segment.y1, segment.x2, segment.y2].every(
          (value) => Number.isFinite(value) && value >= -1.001 && value <= 1.001,
        ),
      ),
    ).toBe(true)
  })

  it('hides a cube edge covered by a nearer cube', () => {
    const front = cubePositions
    const back = new Float32Array(cubePositions.length)
    for (let i = 0; i < cubePositions.length; i += 3) {
      back[i] = cubePositions[i]
      back[i + 1] = cubePositions[i + 1]
      back[i + 2] = cubePositions[i + 2] - 2
    }
    const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100)
    camera.position.set(0.5, 0.5, 4)
    camera.lookAt(0.5, 0.5, 0)
    camera.updateMatrixWorld()
    camera.updateProjectionMatrix()
    const viewProjection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    const projection = {
      camera: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
      viewProjection: [...viewProjection.elements],
      width: 640,
      height: 640,
    }
    const both = projectVisibleDrawingEdges(
      [
        { positions: front, indices: cubeIndices },
        { positions: back, indices: cubeIndices },
      ],
      projection,
    )
    const onlyFront = projectVisibleDrawingEdges([{ positions: front, indices: cubeIndices }], projection)
    expect(both.length).toBe(onlyFront.length)
  })
})
