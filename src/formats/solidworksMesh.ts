import display from '../../vendor/solidworks-converters/src/display.js'
import inflate from '../../vendor/solidworks-converters/src/inflate.js'
import { fileExtension } from './extensions'
import { meshFromFaces, type TriangleMesh } from './mesh'

export interface SolidWorksMeshResult {
  mesh: TriangleMesh | null
  reason: string | null
}

/**
 * Read the DisplayLists tessellation SolidWorks stored in a part or assembly.
 * Drawings keep a different DisplayLists layout, so they return no mesh.
 */
export function parseSolidWorksMesh(name: string, data: ArrayBuffer | Uint8Array): SolidWorksMeshResult {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  const extension = fileExtension(name)
  if (extension === 'slddrw') {
    return {
      mesh: null,
      reason: 'drawing',
    }
  }
  try {
    const parsed = display.parseSLDPRT(bytes, inflate.inflateRaw, inflate.inflate)
    const mesh = meshFromFaces(parsed.faces ?? [])
    if (!mesh) {
      const detail = parsed.errors?.filter(Boolean).join('；')
      return { mesh: null, reason: detail || 'empty-mesh' }
    }
    return { mesh, reason: null }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { mesh: null, reason: message }
  }
}
