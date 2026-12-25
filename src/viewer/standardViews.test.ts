import { describe, expect, it } from 'vitest'
import { standardViewPose, viewCubeTransform } from './standardViews'

describe('standard 3D views', () => {
  it('places Y-up front and top cameras on the expected axes', () => {
    expect(standardViewPose('front', 10, 'y').offset).toEqual({ x: 0, y: 0, z: 10 })
    expect(standardViewPose('top', 10, 'y').offset).toEqual({ x: 0, y: 10, z: 0 })
    expect(standardViewPose('top', 10, 'y').up).toEqual({ x: 0, y: 0, z: -1 })
  })

  it('places Z-up front and top cameras on the expected axes', () => {
    expect(standardViewPose('front', 8, 'z').offset).toEqual({ x: 0, y: -8, z: 0 })
    expect(standardViewPose('right', 8, 'z').offset.x).toBe(8)
    expect(standardViewPose('iso', 8, 'z').up.z).toBe(1)
  })

  it('turns a camera offset into a cube transform', () => {
    expect(viewCubeTransform({ x: 0, y: 0, z: 4 }, 'y')).toContain('rotateY')
    expect(viewCubeTransform({ x: 0, y: -4, z: 0 }, 'z')).toContain('rotateX')
  })
})
