import { describe, expect, it } from 'vitest'
import { buildSnapIndex, closestOnSegment, featureEdgesFromTriangles, snapHit, worldRadiusFromPixels } from './snap3d'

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

describe('3D snap', () => {
  it('snaps to a nearby vertex before an edge or the surface', () => {
    const index = buildSnapIndex({ positions: cubePositions, indices: cubeIndices })
    const hit = snapHit(index, { x: 0.02, y: 0.01, z: 0.01 }, 0.08)
    expect(hit.kind).toBe('vertex')
    expect(hit.point).toEqual({ x: 0, y: 0, z: 0 })
  })

  it('snaps to a sharp edge when no vertex is inside the aperture', () => {
    const index = buildSnapIndex({ positions: cubePositions, indices: cubeIndices })
    const hit = snapHit(index, { x: 0.5, y: 0.02, z: 0.01 }, 0.08)
    expect(hit.kind).toBe('edge')
    expect(hit.point.x).toBeCloseTo(0.5)
    expect(hit.point.y).toBeCloseTo(0)
    expect(hit.point.z).toBeCloseTo(0)
  })

  it('keeps the surface point when nothing is inside the aperture', () => {
    const index = buildSnapIndex({ positions: cubePositions, indices: cubeIndices })
    const surface = { x: 0.5, y: 0.5, z: 0 }
    expect(snapHit(index, surface, 0.05)).toEqual({ point: surface, kind: 'surface' })
  })

  it('uses stored CAD edges when they are provided', () => {
    const index = buildSnapIndex({
      positions: cubePositions,
      indices: cubeIndices,
      edges: [0, 0, 0, 1, 0, 0],
    })
    expect(index.edges).toHaveLength(1)
    const hit = snapHit(index, { x: 0.4, y: 0.03, z: 0 }, 0.08)
    expect(hit.kind).toBe('edge')
  })

  it('finds cube feature edges and the closest point on a segment', () => {
    expect(featureEdgesFromTriangles(cubePositions, cubeIndices).length).toBeGreaterThanOrEqual(12)
    expect(closestOnSegment({ x: 2, y: 1, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 4, y: 0, z: 0 })).toEqual({
      x: 2,
      y: 0,
      z: 0,
    })
  })

  it('keeps the snap aperture in pixels', () => {
    const near = worldRadiusFromPixels(10, 2, 45, 800)
    const far = worldRadiusFromPixels(10, 8, 45, 800)
    expect(far).toBeGreaterThan(near)
  })
})
