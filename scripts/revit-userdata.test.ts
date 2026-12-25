import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { parseRevitGeometry } from '../src/formats/revitMesh'
import { prepareModelScene } from '../src/viewer/modelDisplay'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

describe('Revit glTF identity', () => {
  it('keeps entity and category extras on loaded meshes', async () => {
    const wasm = new Uint8Array(readFileSync(resolve(root, 'vendor/rvt-rs/pkg/rvt_bg.wasm')))
    const result = await parseRevitGeometry(
      new Uint8Array(readFileSync(resolve(root, 'public/samples/native/office_layout_2024.rvt'))),
      wasm,
    )
    expect(result.glb).not.toBeNull()
    const loader = new GLTFLoader()
    const gltf = await loader.parseAsync(result.glb!.slice().buffer, '')
    prepareModelScene(gltf.scene)
    let meshes = 0
    let withIndex = 0
    let walls = 0
    gltf.scene.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh) return
      meshes += 1
      if (typeof mesh.userData.entityIndex === 'number') withIndex += 1
      if (mesh.userData.ifcType === 'IFCWALL') walls += 1
    })
    expect(meshes).toBeGreaterThan(10)
    expect(withIndex).toBe(meshes)
    expect(walls).toBeGreaterThan(0)
    const wallGroup = result.groups.find((group) => group.id === 'category:IFCWALL')
    expect(wallGroup?.entityIndexes.length).toBeGreaterThan(0)
    const meshIndexes = new Set<number>()
    gltf.scene.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (mesh.isMesh && typeof mesh.userData.entityIndex === 'number') meshIndexes.add(mesh.userData.entityIndex)
    })
    expect(wallGroup!.entityIndexes.every((index) => meshIndexes.has(index))).toBe(true)
  }, 20000)
})
