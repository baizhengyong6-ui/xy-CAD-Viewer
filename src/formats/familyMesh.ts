import init, { familyMesh } from '../../vendor/rvt-family/pkg/rvt_family.js'
import wasmUrl from '../../vendor/rvt-family/pkg/rvt_family_bg.wasm?url'

let ready: Promise<unknown> | null = null

export async function loadFamilyRuntime(wasmBytes?: BufferSource): Promise<void> {
  if (!ready) ready = init({ module_or_path: wasmBytes ?? wasmUrl })
  await ready
}

export async function rebuildFamilyGlb(
  data: Uint8Array,
  wasmBytes?: BufferSource,
): Promise<Uint8Array | null> {
  try {
    await loadFamilyRuntime(wasmBytes)
    const mesh = familyMesh(data)
    if (!mesh || mesh.triangleCount < 1) {
      mesh?.free()
      return null
    }
    const glb = meshToGlb(mesh.positions, mesh.indices, mesh.colors)
    mesh.free()
    return glb
  } catch {
    return null
  }
}

export function meshToGlb(
  positions: Float32Array | number[],
  indices: Uint32Array | number[],
  colors?: Float32Array | number[],
): Uint8Array {
  const position = positions instanceof Float32Array ? positions : Float32Array.from(positions)
  const sourceIndex = indices instanceof Uint32Array ? indices : Uint32Array.from(indices)
  const color = colors && colors.length === position.length
    ? (colors instanceof Float32Array ? colors : Float32Array.from(colors))
    : null
  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  for (let i = 0; i + 2 < position.length; i += 3) {
    minX = Math.min(minX, position[i])
    minY = Math.min(minY, position[i + 1])
    minZ = Math.min(minZ, position[i + 2])
    maxX = Math.max(maxX, position[i])
    maxY = Math.max(maxY, position[i + 1])
    maxZ = Math.max(maxZ, position[i + 2])
  }

  const groups = color ? colorGroups(sourceIndex, color) : [{ indices: sourceIndex, color: null as number[] | null }]
  const packed = new Uint32Array(sourceIndex.length)
  let packedCount = 0
  const primitives: Array<{ indices: number; material?: number }> = []
  const accessors: Array<Record<string, unknown>> = [
    {
      bufferView: 0,
      componentType: 5126,
      count: position.length / 3,
      type: 'VEC3',
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    },
  ]
  const bufferViews: Array<Record<string, unknown>> = [
    { buffer: 0, byteOffset: 0, byteLength: position.byteLength, target: 34962 },
  ]
  const materials: Array<Record<string, unknown>> = []
  for (const group of groups) {
    const byteOffset = position.byteLength + packedCount * 4
    packed.set(group.indices, packedCount)
    const accessor = accessors.length
    bufferViews.push({
      buffer: 0,
      byteOffset,
      byteLength: group.indices.length * 4,
      target: 34963,
    })
    accessors.push({
      bufferView: bufferViews.length - 1,
      componentType: 5125,
      count: group.indices.length,
      type: 'SCALAR',
    })
    const primitive: { attributes: { POSITION: number }; indices: number; material?: number } = {
      attributes: { POSITION: 0 },
      indices: accessor,
    }
    if (group.color) {
      primitive.material = materials.length
      materials.push({
        pbrMetallicRoughness: {
          baseColorFactor: [...group.color, 1],
          metallicFactor: 0.08,
          roughnessFactor: 0.55,
        },
      })
    }
    primitives.push(primitive)
    packedCount += group.indices.length
  }

  const indexBytes = packedCount * 4
  const binLength = position.byteLength + indexBytes
  const json = JSON.stringify({
    asset: { version: '2.0', generator: 'xy-cad-viewer family mesh' },
    buffers: [{ byteLength: binLength }],
    bufferViews,
    accessors,
    materials: materials.length > 0 ? materials : undefined,
    meshes: [{ primitives }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  })
  const jsonBytes = new TextEncoder().encode(json)
  const jsonPadding = (4 - (jsonBytes.length % 4)) % 4
  const binPadding = (4 - (binLength % 4)) % 4
  const total = 12 + 8 + jsonBytes.length + jsonPadding + 8 + binLength + binPadding
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, total, true)
  view.setUint32(12, jsonBytes.length + jsonPadding, true)
  view.setUint32(16, 0x4e4f534a, true)
  out.set(jsonBytes, 20)
  out.fill(0x20, 20 + jsonBytes.length, 20 + jsonBytes.length + jsonPadding)
  const binHeader = 20 + jsonBytes.length + jsonPadding
  view.setUint32(binHeader, binLength + binPadding, true)
  view.setUint32(binHeader + 4, 0x004e4942, true)
  out.set(new Uint8Array(position.buffer, position.byteOffset, position.byteLength), binHeader + 8)
  out.set(new Uint8Array(packed.buffer, packed.byteOffset, indexBytes), binHeader + 8 + position.byteLength)
  return out
}

function colorGroups(indices: Uint32Array, colors: Float32Array): Array<{ indices: Uint32Array; color: number[] }> {
  const groups = new Map<string, number[]>()
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const vertex = indices[i] * 3
    const key = `${colors[vertex].toFixed(4)},${colors[vertex + 1].toFixed(4)},${colors[vertex + 2].toFixed(4)}`
    const bucket = groups.get(key) ?? []
    bucket.push(indices[i], indices[i + 1], indices[i + 2])
    groups.set(key, bucket)
  }
  return [...groups.entries()].map(([key, values]) => ({
    indices: Uint32Array.from(values),
    color: key.split(',').map(Number),
  }))
}
