export interface TriangleMesh {
  positions: Float32Array
  normals: Float32Array
  indices: Uint32Array
  triangleCount: number
  /** Model units are metres for both SolidWorks display meshes and Revit glTF. */
  unit: 'm'
  /** Stored CAD edge segments as xyzxyz pairs, when the reader has them. */
  edges?: Float32Array
}

export function meshFromFaces(
  faces: Array<{
    vertices: ArrayLike<number>
    normals?: ArrayLike<number>
    triangleIndices: ArrayLike<number>
    edgeAnnotations?: Array<{ vertices: [number, number] | number[]; id: number }>
  }>,
): TriangleMesh | null {
  let vertexCount = 0
  let indexCount = 0
  let edgeCount = 0
  for (const face of faces) {
    vertexCount += Math.floor(face.vertices.length / 3)
    indexCount += face.triangleIndices.length
    for (const edge of face.edgeAnnotations ?? []) {
      if (edge.id !== 0) edgeCount += 1
    }
  }
  if (vertexCount === 0 || indexCount < 3) return null

  const positions = new Float32Array(vertexCount * 3)
  const normals = new Float32Array(vertexCount * 3)
  const indices = new Uint32Array(indexCount)
  const edges = edgeCount > 0 ? new Float32Array(edgeCount * 6) : undefined
  let vertexBase = 0
  let indexBase = 0
  let edgeBase = 0
  let normalFilled = true

  for (const face of faces) {
    const count = Math.floor(face.vertices.length / 3)
    for (let i = 0; i < face.vertices.length; i += 1) positions[vertexBase * 3 + i] = face.vertices[i]
    if (face.normals && face.normals.length >= face.vertices.length) {
      for (let i = 0; i < face.vertices.length; i += 1) normals[vertexBase * 3 + i] = face.normals[i]
    } else {
      normalFilled = false
    }
    for (let i = 0; i < face.triangleIndices.length; i += 1) {
      indices[indexBase + i] = face.triangleIndices[i] + vertexBase
    }
    if (edges) {
      for (const edge of face.edgeAnnotations ?? []) {
        if (edge.id === 0) continue
        const ia = edge.vertices[0]
        const ib = edge.vertices[1]
        if (ia < 0 || ib < 0 || ia >= count || ib >= count) continue
        const base = edgeBase * 6
        edges[base] = face.vertices[ia * 3]
        edges[base + 1] = face.vertices[ia * 3 + 1]
        edges[base + 2] = face.vertices[ia * 3 + 2]
        edges[base + 3] = face.vertices[ib * 3]
        edges[base + 4] = face.vertices[ib * 3 + 1]
        edges[base + 5] = face.vertices[ib * 3 + 2]
        edgeBase += 1
      }
    }
    vertexBase += count
    indexBase += face.triangleIndices.length
  }

  if (!normalFilled) fillFaceNormals(positions, indices, normals)
  return {
    positions,
    normals,
    indices,
    triangleCount: Math.floor(indices.length / 3),
    unit: 'm',
    ...(edges && edgeBase > 0 ? { edges: edgeBase === edgeCount ? edges : edges.subarray(0, edgeBase * 6) } : {}),
  }
}

function fillFaceNormals(positions: Float32Array, indices: Uint32Array, normals: Float32Array): void {
  normals.fill(0)
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const ia = indices[i] * 3
    const ib = indices[i + 1] * 3
    const ic = indices[i + 2] * 3
    const abx = positions[ib] - positions[ia]
    const aby = positions[ib + 1] - positions[ia + 1]
    const abz = positions[ib + 2] - positions[ia + 2]
    const acx = positions[ic] - positions[ia]
    const acy = positions[ic + 1] - positions[ia + 1]
    const acz = positions[ic + 2] - positions[ia + 2]
    const nx = aby * acz - abz * acy
    const ny = abz * acx - abx * acz
    const nz = abx * acy - aby * acx
    for (const base of [ia, ib, ic]) {
      normals[base] += nx
      normals[base + 1] += ny
      normals[base + 2] += nz
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const length = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1
    normals[i] /= length
    normals[i + 1] /= length
    normals[i + 2] /= length
  }
}

export function meshBounds(mesh: TriangleMesh): {
  min: [number, number, number]
  max: [number, number, number]
} {
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < mesh.positions.length; i += 3) {
    for (let axis = 0; axis < 3; axis += 1) {
      const value = mesh.positions[i + axis]
      if (value < min[axis]) min[axis] = value
      if (value > max[axis]) max[axis] = value
    }
  }
  return { min, max }
}
