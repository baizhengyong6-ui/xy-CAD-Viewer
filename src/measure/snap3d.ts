import type { Point3 } from './mesh'

export type Snap3Kind = 'vertex' | 'edge' | 'surface'

export interface Snap3Hit {
  point: Point3
  kind: Snap3Kind
}

export interface Snap3Index {
  vertices: Point3[]
  edges: Array<{ a: number; b: number }>
  cell: number
  vertexGrid: Map<string, number[]>
  edgeGrid: Map<string, number[]>
}

const WELD = 1e5

function weldKey(point: Point3): string {
  return `${Math.round(point.x * WELD)},${Math.round(point.y * WELD)},${Math.round(point.z * WELD)}`
}

function cellKey(ix: number, iy: number, iz: number): string {
  return `${ix},${iy},${iz}`
}

function cellOf(point: Point3, cell: number): [number, number, number] {
  return [Math.floor(point.x / cell), Math.floor(point.y / cell), Math.floor(point.z / cell)]
}

function addToGrid(grid: Map<string, number[]>, point: Point3, cell: number, index: number): void {
  const [ix, iy, iz] = cellOf(point, cell)
  const key = cellKey(ix, iy, iz)
  const list = grid.get(key)
  if (list) list.push(index)
  else grid.set(key, [index])
}

function nearby(grid: Map<string, number[]>, point: Point3, cell: number, radius: number): number[] {
  const span = Math.max(1, Math.ceil(radius / cell))
  const [cx, cy, cz] = cellOf(point, cell)
  const found: number[] = []
  const seen = new Set<number>()
  for (let ix = cx - span; ix <= cx + span; ix += 1) {
    for (let iy = cy - span; iy <= cy + span; iy += 1) {
      for (let iz = cz - span; iz <= cz + span; iz += 1) {
        const list = grid.get(cellKey(ix, iy, iz))
        if (!list) continue
        for (const index of list) {
          if (seen.has(index)) continue
          seen.add(index)
          found.push(index)
        }
      }
    }
  }
  return found
}

export function distance3(a: Point3, b: Point3): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)
}

export function closestOnSegment(point: Point3, a: Point3, b: Point3): Point3 {
  const abx = b.x - a.x
  const aby = b.y - a.y
  const abz = b.z - a.z
  const length2 = abx * abx + aby * aby + abz * abz
  if (length2 === 0) return { x: a.x, y: a.y, z: a.z }
  const t = Math.min(1, Math.max(0, ((point.x - a.x) * abx + (point.y - a.y) * aby + (point.z - a.z) * abz) / length2))
  return { x: a.x + abx * t, y: a.y + aby * t, z: a.z + abz * t }
}

function readPoint(positions: ArrayLike<number>, index: number): Point3 {
  return { x: positions[index * 3], y: positions[index * 3 + 1], z: positions[index * 3 + 2] }
}

function triangleNormal(positions: ArrayLike<number>, ia: number, ib: number, ic: number): Point3 {
  const a = readPoint(positions, ia)
  const b = readPoint(positions, ib)
  const c = readPoint(positions, ic)
  const abx = b.x - a.x
  const aby = b.y - a.y
  const abz = b.z - a.z
  const acx = c.x - a.x
  const acy = c.y - a.y
  const acz = c.z - a.z
  const nx = aby * acz - abz * acy
  const ny = abz * acx - abx * acz
  const nz = abx * acy - aby * acx
  const length = Math.hypot(nx, ny, nz) || 1
  return { x: nx / length, y: ny / length, z: nz / length }
}

/** Sharp triangle edges, used when the file has no stored CAD edges. */
export function featureEdgesFromTriangles(
  positions: ArrayLike<number>,
  indices: ArrayLike<number>,
  angleDeg = 28,
): Array<[number, number]> {
  const cosine = Math.cos((angleDeg * Math.PI) / 180)
  const faces = new Map<string, Point3[]>()
  const pairs = new Map<string, [number, number]>()
  const add = (ia: number, ib: number, normal: Point3) => {
    const a = Math.min(ia, ib)
    const b = Math.max(ia, ib)
    const key = `${a}|${b}`
    const list = faces.get(key)
    if (list) list.push(normal)
    else faces.set(key, [normal])
    pairs.set(key, [a, b])
  }
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const ia = indices[i]
    const ib = indices[i + 1]
    const ic = indices[i + 2]
    const normal = triangleNormal(positions, ia, ib, ic)
    add(ia, ib, normal)
    add(ib, ic, normal)
    add(ic, ia, normal)
  }
  const edges: Array<[number, number]> = []
  for (const [key, normals] of faces) {
    const pair = pairs.get(key)
    if (!pair) continue
    if (normals.length === 1) {
      edges.push(pair)
      continue
    }
    let sharp = false
    for (let i = 0; i < normals.length && !sharp; i += 1) {
      for (let j = i + 1; j < normals.length; j += 1) {
        const dot = normals[i].x * normals[j].x + normals[i].y * normals[j].y + normals[i].z * normals[j].z
        if (dot < cosine) {
          sharp = true
          break
        }
      }
    }
    if (sharp) edges.push(pair)
  }
  return edges
}

export function buildSnapIndex(input: {
  positions: ArrayLike<number>
  indices?: ArrayLike<number>
  edges?: ArrayLike<number>
}): Snap3Index {
  const vertices: Point3[] = []
  const remap = new Map<string, number>()
  const vertexCount = Math.floor(input.positions.length / 3)
  const indexMap = new Int32Array(vertexCount)
  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  for (let i = 0; i < vertexCount; i += 1) {
    const point = readPoint(input.positions, i)
    if (point.x < minX) minX = point.x
    if (point.y < minY) minY = point.y
    if (point.z < minZ) minZ = point.z
    if (point.x > maxX) maxX = point.x
    if (point.y > maxY) maxY = point.y
    if (point.z > maxZ) maxZ = point.z
    const key = weldKey(point)
    const existing = remap.get(key)
    if (existing !== undefined) {
      indexMap[i] = existing
      continue
    }
    indexMap[i] = vertices.length
    remap.set(key, vertices.length)
    vertices.push(point)
  }
  const size = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ)
  const cell = Math.max(size / 48, 1e-4)
  const edgePairs: Array<{ a: number; b: number }> = []
  const seenEdge = new Set<string>()
  if (input.edges && input.edges.length >= 6) {
    for (let i = 0; i + 5 < input.edges.length; i += 6) {
      const a = {
        x: input.edges[i],
        y: input.edges[i + 1],
        z: input.edges[i + 2],
      }
      const b = {
        x: input.edges[i + 3],
        y: input.edges[i + 4],
        z: input.edges[i + 5],
      }
      const ia = remap.get(weldKey(a))
      const ib = remap.get(weldKey(b))
      if (ia === undefined || ib === undefined || ia === ib) continue
      const key = ia < ib ? `${ia}|${ib}` : `${ib}|${ia}`
      if (seenEdge.has(key)) continue
      seenEdge.add(key)
      edgePairs.push({ a: ia, b: ib })
    }
  } else if (input.indices && input.indices.length >= 3) {
    const welded = new Uint32Array(input.indices.length)
    for (let i = 0; i < input.indices.length; i += 1) welded[i] = indexMap[input.indices[i]] ?? 0
    const weldedPositions = new Float32Array(vertices.length * 3)
    vertices.forEach((point, index) => {
      weldedPositions[index * 3] = point.x
      weldedPositions[index * 3 + 1] = point.y
      weldedPositions[index * 3 + 2] = point.z
    })
    for (const [a, b] of featureEdgesFromTriangles(weldedPositions, welded)) pushEdgeByWelded(edgePairs, seenEdge, a, b)
  }
  const vertexGrid = new Map<string, number[]>()
  vertices.forEach((point, index) => addToGrid(vertexGrid, point, cell, index))
  const edgeGrid = new Map<string, number[]>()
  edgePairs.forEach((edge, index) => {
    const a = vertices[edge.a]
    const b = vertices[edge.b]
    addToGrid(edgeGrid, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 }, cell, index)
    addToGrid(edgeGrid, a, cell, index)
    addToGrid(edgeGrid, b, cell, index)
  })
  return { vertices, edges: edgePairs, cell, vertexGrid, edgeGrid }
}

function pushEdgeByWelded(
  edges: Array<{ a: number; b: number }>,
  seen: Set<string>,
  a: number,
  b: number,
): void {
  if (a === b) return
  const key = a < b ? `${a}|${b}` : `${b}|${a}`
  if (seen.has(key)) return
  seen.add(key)
  edges.push({ a, b })
}

export function snapHit(
  index: Snap3Index,
  hit: Point3,
  radius: number,
  options?: { vertices?: boolean; edges?: boolean },
): Snap3Hit {
  const useVertices = options?.vertices !== false
  const useEdges = options?.edges !== false
  if (radius <= 0 || (!useVertices && !useEdges)) return { point: hit, kind: 'surface' }
  if (useVertices) {
    let best: Point3 | null = null
    let bestDist = radius
    for (const vertexIndex of nearby(index.vertexGrid, hit, index.cell, radius)) {
      const vertex = index.vertices[vertexIndex]
      const dist = distance3(hit, vertex)
      if (dist <= bestDist) {
        bestDist = dist
        best = vertex
      }
    }
    if (best) return { point: { x: best.x, y: best.y, z: best.z }, kind: 'vertex' }
  }
  if (useEdges) {
    let best: Point3 | null = null
    let bestDist = radius
    for (const edgeIndex of nearby(index.edgeGrid, hit, index.cell, radius * 2)) {
      const edge = index.edges[edgeIndex]
      const point = closestOnSegment(hit, index.vertices[edge.a], index.vertices[edge.b])
      const dist = distance3(hit, point)
      if (dist <= bestDist) {
        bestDist = dist
        best = point
      }
    }
    if (best) return { point: best, kind: 'edge' }
  }
  return { point: hit, kind: 'surface' }
}

export function worldRadiusFromPixels(
  aperturePx: number,
  cameraDistance: number,
  fovDeg: number,
  canvasHeight: number,
): number {
  const height = Math.max(canvasHeight, 1)
  const worldPerPixel = (2 * Math.max(cameraDistance, 1e-6) * Math.tan((fovDeg * Math.PI) / 360)) / height
  return aperturePx * worldPerPixel
}
