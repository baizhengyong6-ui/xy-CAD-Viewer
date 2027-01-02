import init, {
  buildSceneGraph,
  fileMetadata,
  modelToGlb,
  openRvtBytesWithDiagnosticsMode,
} from '../../vendor/rvt-rs/pkg/rvt.js'
import wasmUrl from '../../vendor/rvt-rs/pkg/rvt_bg.wasm?url'
import { groupsFromRevit, parseGlbJson, type ModelGroup, type RevitSceneNode } from '../viewer/modelGroups'
import { rebuildFamilyGlb } from './familyMesh'

export interface RevitGeometryResult {
  glb: Uint8Array | null
  metadata: Array<{ key: string; value: string }>
  reason: string | null
  groups: ModelGroup[]
  storeys: Array<{ name: string; elevation: number }>
  model: unknown
  bytes: Uint8Array | null
}

let ready: Promise<unknown> | null = null

export async function loadRevitRuntime(wasmBytes?: BufferSource): Promise<void> {
  if (!ready) ready = init({ module_or_path: wasmBytes ?? wasmUrl })
  await ready
}

export async function parseRevitGeometry(
  data: ArrayBuffer | Uint8Array,
  wasmBytes?: BufferSource,
  familyWasmBytes?: BufferSource,
): Promise<RevitGeometryResult> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  try {
    await loadRevitRuntime(wasmBytes)
    const metadata: Array<{ key: string; value: string }> = []
    try {
      const info = fileMetadata(bytes)
      if (info.release) metadata.push({ key: 'product', value: info.release })
      if (info.build) metadata.push({ key: 'build', value: info.build })
      if (info.title) metadata.push({ key: 'docTitle', value: info.title })
    } catch {
      // Metadata is optional; geometry decides whether the 3D view can open.
    }
    const opened = openRvtBytesWithDiagnosticsMode(bytes, 'scaffold')
    const glb = modelToGlb(opened.model)
    if (!glb || glb.byteLength < 20) {
      const familyGlb = await rebuildFamilyGlb(bytes, familyWasmBytes)
      if (familyGlb && glbTriangleCount(familyGlb) > 0) {
        return { glb: familyGlb, metadata, reason: null, groups: [], storeys: [], model: null, bytes: null }
      }
      return { glb: null, metadata, reason: 'empty-glb', groups: [], storeys: [], model: opened.model, bytes }
    }
    let scene: RevitSceneNode | null = null
    try {
      scene = buildSceneGraph(opened.model) as RevitSceneNode
    } catch {
      scene = null
    }
    const groups = groupsFromRevit(scene, parseGlbJson(glb)?.nodes ?? [])
    const storeys = Array.isArray(opened.model?.building_storeys)
      ? opened.model.building_storeys
          .map((storey: { name?: string; elevation_feet?: number }) => ({
            name: String(storey.name ?? ''),
            elevation: Number(storey.elevation_feet ?? 0),
          }))
          .filter((storey: { name: string }) => storey.name)
      : []
    if (glbTriangleCount(glb) === 0 && storeys.length === 0) {
      const familyGlb = await rebuildFamilyGlb(bytes, familyWasmBytes)
      if (familyGlb && glbTriangleCount(familyGlb) > 0) {
        return { glb: familyGlb, metadata, reason: null, groups: [], storeys: [], model: opened.model, bytes }
      }
    }
    return { glb, metadata, reason: null, groups, storeys, model: opened.model, bytes }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { glb: null, metadata: [], reason: message, groups: [], storeys: [], model: null, bytes: null }
  }
}

export function glbTriangleCount(bytes: Uint8Array): number {
  if (bytes.byteLength < 20) return 0
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const jsonLength = view.getUint32(12, true)
  if (20 + jsonLength > bytes.byteLength) return 0
  const json = new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength))
  const parsed = JSON.parse(json) as {
    meshes?: Array<{ primitives?: Array<{ indices?: number; attributes?: { POSITION?: number } }> }>
    accessors?: Array<{ count: number }>
  }
  let triangles = 0
  for (const mesh of parsed.meshes ?? []) {
    for (const primitive of mesh.primitives ?? []) {
      if (primitive.indices !== undefined) triangles += (parsed.accessors?.[primitive.indices]?.count ?? 0) / 3
      else if (primitive.attributes?.POSITION !== undefined) {
        triangles += (parsed.accessors?.[primitive.attributes.POSITION]?.count ?? 0) / 3
      }
    }
  }
  return Math.floor(triangles)
}
