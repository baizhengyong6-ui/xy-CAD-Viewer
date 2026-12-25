import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { prepareModelScene } from './modelDisplay'

describe('Revit glTF display prep', () => {
  it('computes missing normals and lifts a near-black material', () => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
    )
    const material = new THREE.MeshStandardMaterial({ color: 0x030303 })
    const mesh = new THREE.Mesh(geometry, material)
    prepareModelScene(mesh)
    expect(geometry.getAttribute('normal')).toBeTruthy()
    expect(material.side).toBe(THREE.DoubleSide)
    const luminance = 0.2126 * material.color.r + 0.7152 * material.color.g + 0.0722 * material.color.b
    expect(luminance).toBeGreaterThan(0.18)
  })

  it('keeps an already readable material color', () => {
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshStandardMaterial({ color: 0xc5d0c8 })
    const before = material.color.getHex()
    prepareModelScene(new THREE.Mesh(geometry, material))
    expect(material.color.getHex()).toBe(before)
  })
})
