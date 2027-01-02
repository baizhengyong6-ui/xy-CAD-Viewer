export interface PdfMeshInput {
  positions: ArrayLike<number>
  indices: ArrayLike<number>
  cadEdges?: ArrayLike<number>
}

export interface WorldSegment {
  ax: number
  ay: number
  az: number
  bx: number
  by: number
  bz: number
}

export interface ProjectedSegment {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface PdfCamera {
  x: number
  y: number
  z: number
}

export interface PdfProjection {
  camera: PdfCamera
  /** Column-major 4x4 view-projection matrix, Three.js order. */
  viewProjection: ArrayLike<number>
  width: number
  height: number
}

interface ClipVertex {
  x: number
  y: number
  z: number
  w: number
}

interface FaceRef {
  nx: number
  ny: number
  nz: number
  cx: number
  cy: number
  cz: number
}

const WELD = 1e5
const FEATURE_ANGLE_DEG = 28

function weldKey(x: number, y: number, z: number): string {
  return `${Math.round(x * WELD)},${Math.round(y * WELD)},${Math.round(z * WELD)}`
}

function edgeKey(a: number, b: number): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

function readPoint(positions: ArrayLike<number>, index: number): { x: number; y: number; z: number } {
  return { x: positions[index * 3], y: positions[index * 3 + 1], z: positions[index * 3 + 2] }
}

function triangleNormal(
  positions: ArrayLike<number>,
  ia: number,
  ib: number,
  ic: number,
): { nx: number; ny: number; nz: number; cx: number; cy: number; cz: number } | null {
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
  const length = Math.hypot(nx, ny, nz)
  if (length < 1e-12) return null
  return {
    nx: nx / length,
    ny: ny / length,
    nz: nz / length,
    cx: (a.x + b.x + c.x) / 3,
    cy: (a.y + b.y + c.y) / 3,
    cz: (a.z + b.z + c.z) / 3,
  }
}

function faceFront(face: FaceRef, camera: PdfCamera): boolean {
  return face.nx * (camera.x - face.cx) + face.ny * (camera.y - face.cy) + face.nz * (camera.z - face.cz) >= 0
}

function isSharp(faces: FaceRef[], cosine: number): boolean {
  for (let i = 0; i < faces.length; i += 1) {
    for (let j = i + 1; j < faces.length; j += 1) {
      const dot = faces[i].nx * faces[j].nx + faces[i].ny * faces[j].ny + faces[i].nz * faces[j].nz
      if (dot < cosine) return true
    }
  }
  return false
}

function isSilhouette(faces: FaceRef[], camera: PdfCamera): boolean {
  if (faces.length === 0) return false
  let front = false
  let back = false
  for (const face of faces) {
    if (faceFront(face, camera)) front = true
    else back = true
    if (front && back) return true
  }
  return faces.length === 1
}

/**
 * Feature edges plus current-view silhouettes.
 * Stored CAD edges replace triangle feature edges so tessellation diagonals stay out.
 */
export function collectDrawingEdges(
  mesh: PdfMeshInput,
  camera: PdfCamera,
  angleDeg = FEATURE_ANGLE_DEG,
): WorldSegment[] {
  const vertexCount = Math.floor(mesh.positions.length / 3)
  if (vertexCount === 0 || mesh.indices.length < 3) return []

  const remap = new Int32Array(vertexCount)
  const welded: Array<{ x: number; y: number; z: number }> = []
  const weldMap = new Map<string, number>()
  for (let i = 0; i < vertexCount; i += 1) {
    const point = readPoint(mesh.positions, i)
    const key = weldKey(point.x, point.y, point.z)
    const existing = weldMap.get(key)
    if (existing !== undefined) {
      remap[i] = existing
      continue
    }
    remap[i] = welded.length
    weldMap.set(key, welded.length)
    welded.push(point)
  }

  const weldedPositions = new Float32Array(welded.length * 3)
  welded.forEach((point, index) => {
    weldedPositions[index * 3] = point.x
    weldedPositions[index * 3 + 1] = point.y
    weldedPositions[index * 3 + 2] = point.z
  })

  const faces = new Map<string, FaceRef[]>()
  const pairs = new Map<string, [number, number]>()
  const addFace = (ia: number, ib: number, face: FaceRef) => {
    const a = remap[ia] ?? 0
    const b = remap[ib] ?? 0
    if (a === b) return
    const key = edgeKey(a, b)
    const list = faces.get(key)
    if (list) list.push(face)
    else faces.set(key, [face])
    pairs.set(key, a < b ? [a, b] : [b, a])
  }

  for (let i = 0; i + 2 < mesh.indices.length; i += 3) {
    const ia = mesh.indices[i]
    const ib = mesh.indices[i + 1]
    const ic = mesh.indices[i + 2]
    const face = triangleNormal(mesh.positions, ia, ib, ic)
    if (!face) continue
    addFace(ia, ib, face)
    addFace(ib, ic, face)
    addFace(ic, ia, face)
  }

  const cosine = Math.cos((angleDeg * Math.PI) / 180)
  const chosen = new Map<string, WorldSegment>()
  const remember = (segment: WorldSegment, key: string) => {
    if (!chosen.has(key)) chosen.set(key, segment)
  }

  const cadEdges = mesh.cadEdges
  const hasCadEdges = Boolean(cadEdges && cadEdges.length >= 6)
  if (hasCadEdges && cadEdges) {
    for (let i = 0; i + 5 < cadEdges.length; i += 6) {
      const ax = cadEdges[i]
      const ay = cadEdges[i + 1]
      const az = cadEdges[i + 2]
      const bx = cadEdges[i + 3]
      const by = cadEdges[i + 4]
      const bz = cadEdges[i + 5]
      const ia = weldMap.get(weldKey(ax, ay, az))
      const ib = weldMap.get(weldKey(bx, by, bz))
      const key =
        ia !== undefined && ib !== undefined && ia !== ib
          ? edgeKey(ia, ib)
          : `${weldKey(ax, ay, az)}>${weldKey(bx, by, bz)}`
      remember({ ax, ay, az, bx, by, bz }, key)
    }
  }

  for (const [key, adjacent] of faces) {
    const pair = pairs.get(key)
    if (!pair) continue
    const silhouette = isSilhouette(adjacent, camera)
    const feature = !hasCadEdges && (adjacent.length === 1 || isSharp(adjacent, cosine))
    if (!silhouette && !feature) continue
    const a = welded[pair[0]]
    const b = welded[pair[1]]
    remember({ ax: a.x, ay: a.y, az: a.z, bx: b.x, by: b.y, bz: b.z }, key)
  }

  return [...chosen.values()]
}

function transformPoint(matrix: ArrayLike<number>, x: number, y: number, z: number): ClipVertex {
  return {
    x: matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12],
    y: matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13],
    z: matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14],
    w: matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15],
  }
}

function lerpClip(a: ClipVertex, b: ClipVertex, t: number): ClipVertex {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    w: a.w + (b.w - a.w) * t,
  }
}

const CLIP_PLANES: Array<(point: ClipVertex) => number> = [
  (point) => point.x + point.w,
  (point) => point.w - point.x,
  (point) => point.y + point.w,
  (point) => point.w - point.y,
  (point) => point.z + point.w,
  (point) => point.w - point.z,
]

export function clipSegmentToFrustum(a: ClipVertex, b: ClipVertex): [ClipVertex, ClipVertex] | null {
  let start = a
  let end = b
  for (const plane of CLIP_PLANES) {
    const da = plane(start)
    const db = plane(end)
    const aIn = da >= 0
    const bIn = db >= 0
    if (!aIn && !bIn) return null
    if (aIn && bIn) continue
    const t = da / (da - db)
    const hit = lerpClip(start, end, t)
    if (aIn) end = hit
    else start = hit
  }
  if (!(start.w > 1e-8) || !(end.w > 1e-8)) return null
  return [start, end]
}

function toNdc(point: ClipVertex): { x: number; y: number; z: number; w: number } {
  return { x: point.x / point.w, y: point.y / point.w, z: point.z / point.w, w: point.w }
}

function modelBias(meshes: PdfMeshInput[]): number {
  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  for (const mesh of meshes) {
    for (let i = 0; i + 2 < mesh.positions.length; i += 3) {
      const x = mesh.positions[i]
      const y = mesh.positions[i + 1]
      const z = mesh.positions[i + 2]
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (z < minZ) minZ = z
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
      if (z > maxZ) maxZ = z
    }
  }
  const size = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ)
  return Math.max(size * 0.004, 1e-5)
}

interface ScreenTriangle {
  ax: number
  ay: number
  aw: number
  bx: number
  by: number
  bw: number
  cx: number
  cy: number
  cw: number
}

interface OccluderIndex {
  width: number
  height: number
  cols: number
  rows: number
  triangles: ScreenTriangle[]
  cells: number[][]
}

function clipPolygon(vertices: ClipVertex[]): ClipVertex[] {
  let output = vertices
  for (const plane of CLIP_PLANES) {
    if (output.length === 0) return output
    const input = output
    output = []
    for (let i = 0; i < input.length; i += 1) {
      const current = input[i]
      const previous = input[(i + input.length - 1) % input.length]
      const currentIn = plane(current) >= 0
      const previousIn = plane(previous) >= 0
      if (currentIn) {
        if (!previousIn) {
          const t = plane(previous) / (plane(previous) - plane(current))
          output.push(lerpClip(previous, current, t))
        }
        output.push(current)
      } else if (previousIn) {
        const t = plane(previous) / (plane(previous) - plane(current))
        output.push(lerpClip(previous, current, t))
      }
    }
  }
  return output
}

function screenOf(point: ClipVertex, width: number, height: number): { x: number; y: number; w: number } {
  const ndc = toNdc(point)
  return {
    x: (ndc.x * 0.5 + 0.5) * (width - 1),
    y: (-ndc.y * 0.5 + 0.5) * (height - 1),
    w: point.w,
  }
}

function buildOccluders(
  meshes: PdfMeshInput[],
  viewProjection: ArrayLike<number>,
  width: number,
  height: number,
): OccluderIndex {
  const cols = 64
  const rows = 64
  const triangles: ScreenTriangle[] = []
  const cells: number[][] = Array.from({ length: cols * rows }, () => [])

  const addTriangle = (a: ClipVertex, b: ClipVertex, c: ClipVertex) => {
    if (!(a.w > 1e-8) || !(b.w > 1e-8) || !(c.w > 1e-8)) return
    const pa = screenOf(a, width, height)
    const pb = screenOf(b, width, height)
    const pc = screenOf(c, width, height)
    const triangle: ScreenTriangle = {
      ax: pa.x,
      ay: pa.y,
      aw: pa.w,
      bx: pb.x,
      by: pb.y,
      bw: pb.w,
      cx: pc.x,
      cy: pc.y,
      cw: pc.w,
    }
    const index = triangles.length
    triangles.push(triangle)
    const minCol = Math.max(0, Math.floor((Math.min(pa.x, pb.x, pc.x) / Math.max(width - 1, 1)) * cols))
    const maxCol = Math.min(cols - 1, Math.floor((Math.max(pa.x, pb.x, pc.x) / Math.max(width - 1, 1)) * cols))
    const minRow = Math.max(0, Math.floor((Math.min(pa.y, pb.y, pc.y) / Math.max(height - 1, 1)) * rows))
    const maxRow = Math.min(rows - 1, Math.floor((Math.max(pa.y, pb.y, pc.y) / Math.max(height - 1, 1)) * rows))
    for (let row = minRow; row <= maxRow; row += 1) {
      for (let col = minCol; col <= maxCol; col += 1) cells[row * cols + col].push(index)
    }
  }

  for (const mesh of meshes) {
    for (let i = 0; i + 2 < mesh.indices.length; i += 3) {
      const ia = mesh.indices[i]
      const ib = mesh.indices[i + 1]
      const ic = mesh.indices[i + 2]
      const a = transformPoint(viewProjection, mesh.positions[ia * 3], mesh.positions[ia * 3 + 1], mesh.positions[ia * 3 + 2])
      const b = transformPoint(viewProjection, mesh.positions[ib * 3], mesh.positions[ib * 3 + 1], mesh.positions[ib * 3 + 2])
      const c = transformPoint(viewProjection, mesh.positions[ic * 3], mesh.positions[ic * 3 + 1], mesh.positions[ic * 3 + 2])
      const clipped = clipPolygon([a, b, c])
      for (let t = 1; t + 1 < clipped.length; t += 1) addTriangle(clipped[0], clipped[t], clipped[t + 1])
    }
  }
  return { width, height, cols, rows, triangles, cells }
}

function triangleDepth(triangle: ScreenTriangle, x: number, y: number): number | null {
  const denom = (triangle.by - triangle.cy) * (triangle.ax - triangle.cx) + (triangle.cx - triangle.bx) * (triangle.ay - triangle.cy)
  if (Math.abs(denom) < 1e-8) return null
  const wA = ((triangle.by - triangle.cy) * (x - triangle.cx) + (triangle.cx - triangle.bx) * (y - triangle.cy)) / denom
  const wB = ((triangle.cy - triangle.ay) * (x - triangle.cx) + (triangle.ax - triangle.cx) * (y - triangle.cy)) / denom
  const wC = 1 - wA - wB
  if (wA < -1e-4 || wB < -1e-4 || wC < -1e-4) return null
  const invW = wA / triangle.aw + wB / triangle.bw + wC / triangle.cw
  if (!(invW > 1e-8)) return null
  return 1 / invW
}

function nearestDepth(index: OccluderIndex, x: number, y: number): number {
  const col = Math.min(index.cols - 1, Math.max(0, Math.floor((x / Math.max(index.width - 1, 1)) * index.cols)))
  const row = Math.min(index.rows - 1, Math.max(0, Math.floor((y / Math.max(index.height - 1, 1)) * index.rows)))
  let nearest = Number.POSITIVE_INFINITY
  for (const triangleIndex of index.cells[row * index.cols + col]) {
    const depth = triangleDepth(index.triangles[triangleIndex], x, y)
    if (depth !== null && depth < nearest) nearest = depth
  }
  return nearest
}

function visiblePieces(
  start: ClipVertex,
  end: ClipVertex,
  occluders: OccluderIndex,
  bias: number,
): ProjectedSegment[] {
  const a = toNdc(start)
  const b = toNdc(end)
  const startScreen = screenOf(start, occluders.width, occluders.height)
  const endScreen = screenOf(end, occluders.width, occluders.height)
  const pixelLength = Math.hypot(endScreen.x - startScreen.x, endScreen.y - startScreen.y)
  if (pixelLength < 0.35) return []
  const steps = Math.max(2, Math.ceil(pixelLength / 2))
  const visible: boolean[] = []
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps
    const invW = (1 - t) / a.w + t / b.w
    const eye = invW > 1e-8 ? 1 / invW : Number.POSITIVE_INFINITY
    const x = startScreen.x + (endScreen.x - startScreen.x) * t
    const y = startScreen.y + (endScreen.y - startScreen.y) * t
    const nearest = nearestDepth(occluders, x, y)
    visible.push(!Number.isFinite(nearest) || eye <= nearest + bias)
  }

  const pieces: ProjectedSegment[] = []
  let run = -1
  const emit = (from: number, to: number) => {
    if (to <= from) return
    const t0 = from / steps
    const t1 = to / steps
    pieces.push({
      x1: a.x + (b.x - a.x) * t0,
      y1: a.y + (b.y - a.y) * t0,
      x2: a.x + (b.x - a.x) * t1,
      y2: a.y + (b.y - a.y) * t1,
    })
  }
  for (let i = 0; i <= steps; i += 1) {
    if (visible[i]) {
      if (run < 0) run = i
    } else if (run >= 0) {
      emit(run, i - 1)
      run = -1
    }
  }
  if (run >= 0) emit(run, steps)
  return pieces
}

function insideNdc(segment: ProjectedSegment): boolean {
  const coords = [segment.x1, segment.y1, segment.x2, segment.y2]
  return coords.every((value) => Number.isFinite(value) && value >= -1.001 && value <= 1.001)
}

/** Project current-view silhouettes and feature edges, with hidden lines and frustum overflow removed. */
export function projectVisibleDrawingEdges(meshes: PdfMeshInput[], projection: PdfProjection): ProjectedSegment[] {
  const width = Math.max(64, Math.min(1600, Math.round(projection.width) || 800))
  const height = Math.max(64, Math.min(1600, Math.round(projection.height) || 800))
  const occluders = buildOccluders(meshes, projection.viewProjection, width, height)
  const bias = modelBias(meshes)
  const segments: ProjectedSegment[] = []
  for (const mesh of meshes) {
    for (const edge of collectDrawingEdges(mesh, projection.camera)) {
      const clipped = clipSegmentToFrustum(
        transformPoint(projection.viewProjection, edge.ax, edge.ay, edge.az),
        transformPoint(projection.viewProjection, edge.bx, edge.by, edge.bz),
      )
      if (!clipped) continue
      for (const piece of visiblePieces(clipped[0], clipped[1], occluders, bias)) {
        if (insideNdc(piece)) segments.push(piece)
      }
    }
  }
  return segments
}
