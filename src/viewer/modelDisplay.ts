import * as THREE from 'three'

const MIN_VISIBLE_LUMINANCE = 0.18
const LIFTED_GRAY = new THREE.Color(0xc5d0c8)

/** Make a loaded Revit glTF readable on the dark 3D stage. */
export function prepareModelScene(root: THREE.Object3D): void {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    if (!mesh.geometry.getAttribute('normal')) mesh.geometry.computeVertexNormals()
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const material of materials) prepareMaterial(material)
  })
}

function prepareMaterial(material: THREE.Material | undefined): void {
  if (!material) return
  material.side = THREE.DoubleSide
  const colored = material as THREE.MeshStandardMaterial
  if (!colored.color) return
  const luminance = 0.2126 * colored.color.r + 0.7152 * colored.color.g + 0.0722 * colored.color.b
  if (luminance >= MIN_VISIBLE_LUMINANCE) return
  colored.color.lerp(LIFTED_GRAY, 0.72)
}
