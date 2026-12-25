import container from '../../vendor/solidworks-converters/src/container/modern.js'
import inflate from '../../vendor/solidworks-converters/src/inflate.js'

export interface AssemblyInstance {
  id: string
  name: string
  modelId: string
  hidden: boolean
  transform: number[]
  localMin: [number, number, number]
  localMax: [number, number, number]
}

export interface AssemblyTree {
  instances: AssemblyInstance[]
}

function attrs(source: string): Record<string, string> {
  return Object.fromEntries([...source.matchAll(/(\w+)="([^"]*)"/g)].map((match) => [match[1], match[2]]))
}

function numbers(value: string | undefined, count: number): number[] | null {
  if (!value) return null
  const parsed = value.trim().split(/\s+/).map(Number)
  if (parsed.length < count || parsed.some((item) => !Number.isFinite(item))) return null
  return parsed
}

export function parseAssemblyTreeXml(xml: string): AssemblyTree {
  const models = new Map<string, { min: [number, number, number]; max: [number, number, number] }>()
  for (const match of xml.matchAll(/<swModel\b([^>]*)>/g)) {
    const row = attrs(match[1])
    const box = numbers(row.swBoundingBox, 6)
    if (!row.id || !box) continue
    models.set(row.id, {
      min: [box[0], box[1], box[2]],
      max: [box[3], box[4], box[5]],
    })
  }
  const instances: AssemblyInstance[] = []
  for (const match of xml.matchAll(/<swReference\b([^>]*)\/?>/g)) {
    const row = attrs(match[1])
    const transform = numbers(row.swTransform, 16)
    const model = row.swModelRef ? models.get(row.swModelRef) : undefined
    if (!row.swID || !transform || !model) continue
    instances.push({
      id: row.swID,
      name: row.swName || `零件 ${row.swID}`,
      modelId: row.swModelRef,
      hidden: /^yes$/i.test(row.swHidden ?? ''),
      transform,
      localMin: model.min,
      localMax: model.max,
    })
  }
  return { instances }
}

export function readAssemblyTree(data: Uint8Array): AssemblyTree | null {
  try {
    const streams = container.decompressOpenSX(data, inflate.inflateRaw, inflate.inflate) as Record<string, Uint8Array>
    const xmlBytes = streams['swXmlContents/COMPINSTANCETREE']
    if (!xmlBytes) return null
    const tree = parseAssemblyTreeXml(new TextDecoder().decode(xmlBytes))
    return tree.instances.length > 0 ? tree : null
  } catch {
    return null
  }
}

function applyInverse(transform: number[], point: [number, number, number]): [number, number, number] {
  const x = point[0] - transform[12]
  const y = point[1] - transform[13]
  const z = point[2] - transform[14]
  return [
    transform[0] * x + transform[1] * y + transform[2] * z,
    transform[4] * x + transform[5] * y + transform[6] * z,
    transform[8] * x + transform[9] * y + transform[10] * z,
  ]
}

function inside(
  point: [number, number, number],
  min: [number, number, number],
  max: [number, number, number],
  pad: number,
): boolean {
  return (
    point[0] >= min[0] - pad &&
    point[0] <= max[0] + pad &&
    point[1] >= min[1] - pad &&
    point[1] <= max[1] + pad &&
    point[2] >= min[2] - pad &&
    point[2] <= max[2] + pad
  )
}

function volume(instance: AssemblyInstance): number {
  return Math.max(
    1e-12,
    (instance.localMax[0] - instance.localMin[0]) *
      (instance.localMax[1] - instance.localMin[1]) *
      (instance.localMax[2] - instance.localMin[2]),
  )
}

export function assignFaceToInstance(
  center: [number, number, number],
  instances: readonly AssemblyInstance[],
  pad = 0.002,
): AssemblyInstance | null {
  const hits: AssemblyInstance[] = []
  for (const instance of instances) {
    if (inside(applyInverse(instance.transform, center), instance.localMin, instance.localMax, pad)) {
      hits.push(instance)
    }
  }
  if (hits.length === 0) return null
  hits.sort((a, b) => volume(a) - volume(b))
  return hits[0]
}

export function faceCenter(face: {
  vertices: ArrayLike<number>
  bounds?: { center: number[] } | null
}): [number, number, number] {
  if (face.bounds?.center && face.bounds.center.length >= 3) {
    return [face.bounds.center[0], face.bounds.center[1], face.bounds.center[2]]
  }
  const count = Math.max(1, Math.floor(face.vertices.length / 3))
  let x = 0
  let y = 0
  let z = 0
  for (let i = 0; i < count; i += 1) {
    x += face.vertices[i * 3]
    y += face.vertices[i * 3 + 1]
    z += face.vertices[i * 3 + 2]
  }
  return [x / count, y / count, z / count]
}
