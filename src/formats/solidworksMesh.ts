import display from '../../vendor/solidworks-converters/src/display.js'
import inflate from '../../vendor/solidworks-converters/src/inflate.js'
import { fileExtension } from './extensions'
import { meshFromFaces, type TriangleMesh } from './mesh'
import { assignFaceToInstance, faceCenter, readAssemblyTree, type AssemblyInstance } from './solidworksAssembly'
import { parseSolidWorksDrawing, type SolidWorksDrawing } from './solidworksDrawing'

export interface SolidWorksPartMesh {
  id: string
  name: string
  mesh: TriangleMesh | null
  missing: boolean
}

export interface SolidWorksMeshResult {
  mesh: TriangleMesh | null
  reason: string | null
  /** True when assembly instances from COMPINSTANCETREE were used to split the display mesh. */
  hasPartIdentity: boolean
  parts: SolidWorksPartMesh[]
  drawing: SolidWorksDrawing | null
}

/**
 * Read the DisplayLists tessellation SolidWorks stored in a part or assembly.
 * Drawings keep cached view edges in Contents/VBLists.
 */
export function parseSolidWorksMesh(name: string, data: ArrayBuffer | Uint8Array): SolidWorksMeshResult {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  const extension = fileExtension(name)
  if (extension === 'slddrw') {
    const drawing = parseSolidWorksDrawing(bytes)
    return {
      mesh: null,
      reason: drawing ? null : 'drawing',
      hasPartIdentity: false,
      parts: [],
      drawing,
    }
  }
  try {
    const parsed = display.parseSLDPRT(bytes, inflate.inflateRaw, inflate.inflate)
    const faces = parsed.faces ?? []
    const mesh = meshFromFaces(faces)
    if (!mesh) {
      const detail = parsed.errors?.filter(Boolean).join('；')
      return { mesh: null, reason: detail || 'empty-mesh', hasPartIdentity: false, parts: [], drawing: null }
    }
    if (extension !== 'sldasm') {
      return { mesh, reason: null, hasPartIdentity: false, parts: [], drawing: null }
    }
    const tree = readAssemblyTree(bytes)
    if (!tree) {
      return { mesh, reason: null, hasPartIdentity: false, parts: [], drawing: null }
    }
    const buckets = new Map<string, typeof faces>()
    for (const instance of tree.instances) buckets.set(instance.id, [])
    const unmatched: typeof faces = []
    for (const face of faces) {
      const hit = assignFaceToInstance(faceCenter(face), tree.instances)
      if (hit) buckets.get(hit.id)?.push(face)
      else unmatched.push(face)
    }
    const parts: SolidWorksPartMesh[] = tree.instances.map((instance: AssemblyInstance) => {
      const partFaces = buckets.get(instance.id) ?? []
      return {
        id: instance.id,
        name: instance.name,
        mesh: partFaces.length > 0 ? meshFromFaces(partFaces) : null,
        missing: partFaces.length === 0,
      }
    })
    if (unmatched.length > 0) {
      parts.push({
        id: 'unmatched',
        name: '未匹配面',
        mesh: meshFromFaces(unmatched),
        missing: false,
      })
    }
    const assigned = parts.filter((part) => part.mesh).length
    return {
      mesh,
      reason: null,
      hasPartIdentity: assigned >= 2,
      parts,
      drawing: null,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { mesh: null, reason: message, hasPartIdentity: false, parts: [], drawing: null }
  }
}
