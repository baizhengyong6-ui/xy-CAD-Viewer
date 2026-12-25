import { describe, expect, it } from 'vitest'
import { meshFromFaces } from './mesh'
import { angle3, distance3, polygonArea3 } from '../measure/mesh'

describe('triangle mesh assembly', () => {
  it('joins face strips into one indexed mesh', () => {
    const mesh = meshFromFaces([
      {
        vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0],
        triangleIndices: [0, 1, 2],
      },
    ])
    expect(mesh?.triangleCount).toBe(1)
    expect(mesh?.positions.length).toBe(9)
  })

  it('keeps stored SolidWorks feature edges for 3D snapping', () => {
    const mesh = meshFromFaces([
      {
        vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0],
        triangleIndices: [0, 1, 2],
        edgeAnnotations: [
          { vertices: [0, 1], id: 7 },
          { vertices: [1, 2], id: 0 },
        ],
      },
    ])
    expect(mesh?.edges).toHaveLength(6)
    expect(Array.from(mesh?.edges ?? [])).toEqual([0, 0, 0, 1, 0, 0])
  })
})

describe('3D measurement math', () => {
  it('measures distance, angle and polygon area in model units', () => {
    expect(distance3({ x: 0, y: 0, z: 0 }, { x: 0, y: 3, z: 4 })).toBe(5)
    expect(angle3({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 })).toBeCloseTo(90)
    expect(
      polygonArea3([
        { x: 0, y: 0, z: 0 },
        { x: 2, y: 0, z: 0 },
        { x: 2, y: 2, z: 0 },
        { x: 0, y: 2, z: 0 },
      ]),
    ).toBeCloseTo(4)
  })
})
