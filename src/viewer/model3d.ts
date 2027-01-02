import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { TriangleMesh } from '../formats/mesh'
import type { Point3 } from '../measure/mesh'
import {
  buildSnapIndex,
  snapHit,
  worldRadiusFromPixels,
  type Snap3Hit,
  type Snap3Index,
} from '../measure/snap3d'
import { DESKTOP_SNAP_PX, TOUCH_SNAP_PX } from '../measure/snap'
import { prepareModelScene } from './modelDisplay'
import { meshVisible, type ModelGroup } from './modelGroups'
import { projectVisibleDrawingEdges, type PdfMeshInput } from './modelPdfEdges'
import { standardViewPose, viewCubeTransform, type StandardViewId, type UpAxis } from './standardViews'

export type ModelPickHandler = (point: Point3) => void
export type ModelSelectHandler = (entityIndex: number) => void

export interface ModelSnapOptions {
  enabled: boolean
  vertices: boolean
  edges: boolean
}

export class Model3dViewer {
  readonly canvas: HTMLCanvasElement
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera: THREE.PerspectiveCamera
  private readonly controls: OrbitControls
  private readonly raycaster = new THREE.Raycaster()
  private readonly pointer = new THREE.Vector2()
  private root: THREE.Object3D | null = null
  private readonly marks = new THREE.Scene()
  private frame = 0
  private disposed = false
  private pickHandler: ModelPickHandler | null = null
  private selectHandler: ModelSelectHandler | null = null
  private pointerDown: { x: number; y: number } | null = null
  private readonly resizeObserver: ResizeObserver
  private snapIndex: Snap3Index | null = null
  private snapOptions: ModelSnapOptions = { enabled: true, vertices: true, edges: true }
  private lastSnap: Snap3Hit | null = null
  private upAxis: UpAxis = 'y'
  private wireframe = false
  private clipEnabled = false
  private clipAxis: 'x' | 'y' | 'z' = 'x'
  private clipT = 0.5
  private readonly clipPlane = new THREE.Plane()
  private clipHelper: THREE.Mesh | null = null
  private groups: ModelGroup[] = []
  private hiddenGroups = new Set<string>()
  private isolatedGroup: string | null = null
  private measurePoints: Point3[] = []
  private measureClose = false

  private readonly host: HTMLElement

  constructor(host: HTMLElement) {
    this.host = host
    this.canvas = document.createElement('canvas')
    this.canvas.dataset.testid = 'model3d-canvas'
    this.canvas.style.display = 'block'
    this.canvas.style.width = '100%'
    this.canvas.style.height = '100%'
    host.appendChild(this.canvas)

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, preserveDrawingBuffer: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setClearColor(0x0c0f0d, 1)
    this.renderer.localClippingEnabled = true
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.001, 10000)
    this.camera.position.set(2, 1.6, 2.4)
    this.controls = new OrbitControls(this.camera, this.canvas)
    this.controls.enableDamping = true
    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: THREE.MOUSE.PAN,
    }
    this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.7))
    const key = new THREE.DirectionalLight(0xffffff, 0.85)
    key.position.set(4, 8, 6)
    this.scene.add(key)
    this.scene.add(new THREE.HemisphereLight(0xdde8ff, 0x223028, 0.35))
    this.scene.add(this.marks)

    this.canvas.addEventListener('pointerdown', this.onPointerDown)
    this.canvas.addEventListener('pointerup', this.onPointerUp)
    this.canvas.addEventListener('pointermove', this.onPointerMove)
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(host)
    this.resize()
    this.tick()
  }

  setPickHandler(handler: ModelPickHandler | null): void {
    this.pickHandler = handler
    if (!handler) this.clearSnapMark()
  }

  setSelectHandler(handler: ModelSelectHandler | null): void {
    this.selectHandler = handler
  }

  projectedEdges(): Array<{ x1: number; y1: number; x2: number; y2: number }> {
    if (!this.root) return []
    this.camera.updateMatrixWorld()
    this.root.updateMatrixWorld(true)
    const meshes: PdfMeshInput[] = []
    const vertex = new THREE.Vector3()
    this.root.traverse((object: THREE.Object3D) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh || !mesh.visible || !mesh.geometry) return
      const position = mesh.geometry.getAttribute('position')
      if (!position) return
      const world = new Float32Array(position.count * 3)
      for (let i = 0; i < position.count; i += 1) {
        vertex.set(position.getX(i), position.getY(i), position.getZ(i)).applyMatrix4(mesh.matrixWorld)
        world[i * 3] = vertex.x
        world[i * 3 + 1] = vertex.y
        world[i * 3 + 2] = vertex.z
      }
      const index = mesh.geometry.getIndex()
      const indices = index
        ? Uint32Array.from({ length: index.count }, (_, i) => index.getX(i))
        : Uint32Array.from({ length: position.count }, (_, i) => i)
      const localEdges = mesh.userData.cadEdges as Float32Array | undefined
      let cadEdges: Float32Array | undefined
      if (localEdges && localEdges.length >= 6) {
        cadEdges = new Float32Array(localEdges.length)
        for (let i = 0; i + 2 < localEdges.length; i += 3) {
          vertex.set(localEdges[i], localEdges[i + 1], localEdges[i + 2]).applyMatrix4(mesh.matrixWorld)
          cadEdges[i] = vertex.x
          cadEdges[i + 1] = vertex.y
          cadEdges[i + 2] = vertex.z
        }
      }
      meshes.push({ positions: world, indices, cadEdges })
    })
    const viewProjection = new THREE.Matrix4().multiplyMatrices(
      this.camera.projectionMatrix,
      this.camera.matrixWorldInverse,
    )
    return projectVisibleDrawingEdges(meshes, {
      camera: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z },
      viewProjection: viewProjection.elements,
      width: this.canvas.width,
      height: this.canvas.height,
    })
  }

  setSnapOptions(options: ModelSnapOptions): void {
    this.snapOptions = options
  }

  setUpAxis(axis: UpAxis): void {
    this.upAxis = axis
    this.camera.up.set(axis === 'z' ? 0 : 0, axis === 'z' ? 0 : 1, axis === 'z' ? 1 : 0)
  }

  showMesh(mesh: TriangleMesh): void {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3))
    geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1))
    const material = new THREE.MeshStandardMaterial({
      color: 0xc5d0c8,
      metalness: 0.08,
      roughness: 0.55,
      side: THREE.DoubleSide,
    })
    const root = new THREE.Mesh(geometry, material)
    if (mesh.edges && mesh.edges.length >= 6) root.userData.cadEdges = mesh.edges
    this.groups = []
    this.setRoot(root)
    this.snapIndex = buildSnapIndex({
      positions: mesh.positions,
      indices: mesh.indices,
      edges: mesh.edges,
    })
    this.applyDisplayState()
  }

  showMeshParts(
    parts: Array<{ id: string; name: string; mesh: TriangleMesh }>,
    groups: ModelGroup[] = [],
  ): void {
    const root = new THREE.Group()
    const positions: number[] = []
    const indices: number[] = []
    const edges: number[] = []
    parts.forEach((part, index) => {
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.BufferAttribute(part.mesh.positions, 3))
      geometry.setAttribute('normal', new THREE.BufferAttribute(part.mesh.normals, 3))
      geometry.setIndex(new THREE.BufferAttribute(part.mesh.indices, 1))
      const material = new THREE.MeshStandardMaterial({
        color: 0xc5d0c8,
        metalness: 0.08,
        roughness: 0.55,
        side: THREE.DoubleSide,
      })
      const mesh = new THREE.Mesh(geometry, material)
      if (part.mesh.edges && part.mesh.edges.length >= 6) mesh.userData.cadEdges = part.mesh.edges
      mesh.name = part.name
      mesh.userData.entityIndex = index + 1
      mesh.userData.partId = part.id
      root.add(mesh)
      const base = positions.length / 3
      for (let i = 0; i < part.mesh.positions.length; i += 1) positions.push(part.mesh.positions[i])
      for (let i = 0; i < part.mesh.indices.length; i += 1) indices.push(base + part.mesh.indices[i])
      if (part.mesh.edges) for (let i = 0; i < part.mesh.edges.length; i += 1) edges.push(part.mesh.edges[i])
    })
    this.groups = groups
    this.setRoot(root)
    this.snapIndex = buildSnapIndex({
      positions: new Float32Array(positions),
      indices: new Uint32Array(indices),
      edges: edges.length > 0 ? new Float32Array(edges) : undefined,
    })
    this.applyDisplayState()
  }

  async showGlb(bytes: Uint8Array, groups: ModelGroup[] = []): Promise<number> {
    const copy = bytes.slice()
    const loader = new GLTFLoader()
    const gltf = await loader.parseAsync(copy.buffer, '')
    let triangles = 0
    gltf.scene.traverse((object: THREE.Object3D) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh || !mesh.geometry) return
      const geometry = mesh.geometry
      const index = geometry.getIndex()
      const position = geometry.getAttribute('position')
      triangles += index ? index.count / 3 : position ? position.count / 3 : 0
    })
    prepareModelScene(gltf.scene)
    this.groups = groups
    this.setRoot(gltf.scene)
    this.snapIndex = this.buildSceneSnapIndex(gltf.scene)
    this.applyDisplayState()
    return Math.floor(triangles)
  }

  fit(): void {
    if (!this.root) return
    const box = new THREE.Box3().setFromObject(this.root)
    if (box.isEmpty()) return
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    const radius = Math.max(size.length() / 2, 0.01)
    this.controls.target.copy(center)
    this.camera.near = Math.max(radius / 200, 0.0001)
    this.camera.far = radius * 40
    const pose = standardViewPose('iso', radius * 2.4, this.upAxis)
    this.camera.up.set(pose.up.x, pose.up.y, pose.up.z)
    this.camera.position.copy(center).add(new THREE.Vector3(pose.offset.x, pose.offset.y, pose.offset.z))
    this.camera.lookAt(center)
    this.camera.updateProjectionMatrix()
    this.controls.update()
    this.updateClipPlane()
  }

  setStandardView(view: StandardViewId): void {
    if (!this.root) return
    const box = new THREE.Box3().setFromObject(this.root)
    if (box.isEmpty()) return
    const size = box.getSize(new THREE.Vector3())
    const center = this.controls.target
    const distance = Math.max(this.camera.position.distanceTo(center), size.length() * 0.8, 0.05)
    const pose = standardViewPose(view, distance, this.upAxis)
    this.camera.up.set(pose.up.x, pose.up.y, pose.up.z)
    this.camera.position.copy(center).add(new THREE.Vector3(pose.offset.x, pose.offset.y, pose.offset.z))
    this.camera.lookAt(center)
    this.controls.update()
  }

  viewCubeCss(): string {
    const offset = this.camera.position.clone().sub(this.controls.target)
    return viewCubeTransform({ x: offset.x, y: offset.y, z: offset.z }, this.upAxis)
  }

  zoomBy(factor: number): void {
    const offset = this.camera.position.clone().sub(this.controls.target)
    offset.multiplyScalar(1 / factor)
    this.camera.position.copy(this.controls.target).add(offset)
    this.controls.update()
  }

  setWireframe(on: boolean): void {
    this.wireframe = on
    this.applyMaterials()
  }

  setSection(enabled: boolean, axis: 'x' | 'y' | 'z' = this.clipAxis, t: number = this.clipT): void {
    this.clipEnabled = enabled
    this.clipAxis = axis
    this.clipT = Math.min(1, Math.max(0, t))
    this.updateClipPlane()
    this.applyMaterials()
  }

  setGroups(groups: ModelGroup[]): void {
    this.groups = groups
    this.applyVisibility()
  }

  setHiddenGroups(hidden: Iterable<string>, isolated: string | null): void {
    this.hiddenGroups = new Set(hidden)
    this.isolatedGroup = isolated
    this.applyVisibility()
    if (this.root) this.snapIndex = this.buildVisibleSnapIndex()
  }

  setMeasureMarks(points: Point3[], close = false): void {
    this.measurePoints = points
    this.measureClose = close
    this.clearMarks(false)
    if (!this.root || points.length === 0) return
    const box = new THREE.Box3().setFromObject(this.root)
    const size = box.getSize(new THREE.Vector3()).length()
    const radius = Math.max(size / 180, 0.002)
    for (const point of points) {
      const marker = new THREE.Mesh(
        new THREE.SphereGeometry(radius, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0xe2a23a }),
      )
      marker.position.set(point.x, point.y, point.z)
      this.marks.add(marker)
    }
    const linePoints = close && points.length >= 3 ? [...points, points[0]] : points
    if (linePoints.length >= 2) {
      const geometry = new THREE.BufferGeometry()
      const positions = new Float32Array(linePoints.length * 3)
      linePoints.forEach((point, index) => {
        positions[index * 3] = point.x
        positions[index * 3 + 1] = point.y
        positions[index * 3 + 2] = point.z
      })
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      this.marks.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0xe2a23a })))
    }
    this.drawSnapMark()
  }

  clearMeasureMarks(): void {
    this.measurePoints = []
    this.clearMarks(true)
  }

  worldToClient(point: Point3): { x: number; y: number } | null {
    const projected = new THREE.Vector3(point.x, point.y, point.z).project(this.camera)
    if (projected.z < -1 || projected.z > 1) return null
    const rect = this.canvas.getBoundingClientRect()
    return {
      x: rect.left + (projected.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-projected.y * 0.5 + 0.5) * rect.height,
    }
  }

  sampleSnapVertex(): Point3 | null {
    if (!this.snapIndex || this.snapIndex.vertices.length === 0) return null
    const rect = this.canvas.getBoundingClientRect()
    let best: Point3 | null = null
    let bestDist = Infinity
    for (const vertex of this.snapIndex.vertices) {
      const screen = this.worldToClient(vertex)
      if (!screen) continue
      if (screen.x < rect.left + 8 || screen.x > rect.right - 8 || screen.y < rect.top + 8 || screen.y > rect.bottom - 8) {
        continue
      }
      const dist = this.camera.position.distanceTo(new THREE.Vector3(vertex.x, vertex.y, vertex.z))
      if (dist < bestDist) {
        bestDist = dist
        best = vertex
      }
    }
    return best ? { x: best.x, y: best.y, z: best.z } : null
  }

  lastSnapHit(): Snap3Hit | null {
    return this.lastSnap
  }

  capturePng(): string {
    this.renderer.render(this.scene, this.camera)
    return this.canvas.toDataURL('image/png')
  }

  dispose(): void {
    this.disposed = true
    cancelAnimationFrame(this.frame)
    this.resizeObserver.disconnect()
    this.canvas.removeEventListener('pointerdown', this.onPointerDown)
    this.canvas.removeEventListener('pointerup', this.onPointerUp)
    this.canvas.removeEventListener('pointermove', this.onPointerMove)
    this.clearRoot()
    this.controls.dispose()
    this.renderer.dispose()
    this.canvas.remove()
  }

  private setRoot(object: THREE.Object3D): void {
    this.clearRoot()
    this.root = object
    this.scene.add(object)
    this.fit()
  }

  private applyDisplayState(): void {
    this.applyMaterials()
    this.applyVisibility()
    this.updateClipPlane()
  }

  private applyMaterials(): void {
    if (!this.root) return
    const planes = this.clipEnabled ? [this.clipPlane] : []
    this.root.traverse((object: THREE.Object3D) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh || !mesh.material) return
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const material of materials) {
        const shaded = material as THREE.MeshStandardMaterial
        if ('wireframe' in shaded) shaded.wireframe = this.wireframe
        material.clippingPlanes = planes
        material.clipShadows = true
        material.side = THREE.DoubleSide
      }
    })
  }

  private applyVisibility(): void {
    if (!this.root) return
    this.root.traverse((object: THREE.Object3D) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh) return
      const entityIndex = mesh.userData.entityIndex
      const ifcType = mesh.userData.ifcType
      mesh.visible = meshVisible(
        {
          entityIndex: typeof entityIndex === 'number' ? entityIndex : undefined,
          ifcType: typeof ifcType === 'string' ? ifcType : undefined,
        },
        this.hiddenGroups,
        this.isolatedGroup,
        this.groups,
      )
    })
  }

  private updateClipPlane(): void {
    if (!this.root) return
    const box = new THREE.Box3().setFromObject(this.root)
    if (box.isEmpty()) return
    const min = box.min
    const max = box.max
    const axis = this.clipAxis
    const value = min[axis] + (max[axis] - min[axis]) * this.clipT
    const point = box.getCenter(new THREE.Vector3())
    point[axis] = value
    const normal = new THREE.Vector3(axis === 'x' ? -1 : 0, axis === 'y' ? -1 : 0, axis === 'z' ? -1 : 0)
    this.clipPlane.setFromNormalAndCoplanarPoint(normal, point)
    this.renderer.clippingPlanes = this.clipEnabled ? [this.clipPlane] : []
    this.updateClipHelper(box, point, axis)
  }

  private updateClipHelper(box: THREE.Box3, point: THREE.Vector3, axis: 'x' | 'y' | 'z'): void {
    if (this.clipHelper) {
      this.scene.remove(this.clipHelper)
      this.clipHelper.geometry.dispose()
      const material = this.clipHelper.material
      if (Array.isArray(material)) material.forEach((item) => item.dispose())
      else material.dispose()
      this.clipHelper = null
    }
    if (!this.clipEnabled) return
    const size = box.getSize(new THREE.Vector3())
    const width = axis === 'x' ? Math.max(size.y, size.z) * 1.05 : Math.max(size.x, size.z) * 1.05
    const height = axis === 'y' ? Math.max(size.x, size.z) * 1.05 : Math.max(size.x, size.y) * 1.05
    const helper = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({
        color: 0xe2a23a,
        transparent: true,
        opacity: 0.18,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    )
    helper.position.copy(point)
    if (axis === 'x') helper.lookAt(point.x + 1, point.y, point.z)
    else if (axis === 'y') helper.lookAt(point.x, point.y + 1, point.z)
    this.clipHelper = helper
    this.scene.add(helper)
  }

  private buildVisibleSnapIndex(): Snap3Index | null {
    if (!this.root) return this.snapIndex
    return this.buildSceneSnapIndex(this.root)
  }

  private buildSceneSnapIndex(root: THREE.Object3D): Snap3Index {
    root.updateMatrixWorld(true)
    const positions: number[] = []
    const indices: number[] = []
    root.traverse((object: THREE.Object3D) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh || !mesh.geometry || mesh.visible === false) return
      const geometry = mesh.geometry
      const position = geometry.getAttribute('position')
      if (!position) return
      const base = positions.length / 3
      for (let i = 0; i < position.count; i += 1) {
        const vertex = new THREE.Vector3(position.getX(i), position.getY(i), position.getZ(i))
        vertex.applyMatrix4(mesh.matrixWorld)
        positions.push(vertex.x, vertex.y, vertex.z)
      }
      const index = geometry.getIndex()
      if (index) {
        for (let i = 0; i < index.count; i += 1) indices.push(base + Number(index.array[i]))
      } else {
        for (let i = 0; i < position.count; i += 1) indices.push(base + i)
      }
    })
    return buildSnapIndex({
      positions: new Float32Array(positions),
      indices: new Uint32Array(indices),
    })
  }

  private aperturePx(): number {
    return window.matchMedia('(pointer: coarse)').matches ? TOUCH_SNAP_PX : DESKTOP_SNAP_PX
  }

  private snapFromEvent(event: PointerEvent): Snap3Hit | null {
    if (!this.root) return null
    const rect = this.canvas.getBoundingClientRect()
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hits = this.raycaster.intersectObject(this.root, true).filter((hit) => hit.object.visible !== false)
    const hit = hits[0]
    if (!hit) return null
    const surface = { x: hit.point.x, y: hit.point.y, z: hit.point.z }
    if (!this.snapOptions.enabled || !this.snapIndex) {
      this.lastSnap = { point: surface, kind: 'surface' }
      return this.lastSnap
    }
    const distance = this.camera.position.distanceTo(this.controls.target)
    const radius = worldRadiusFromPixels(this.aperturePx(), distance, this.camera.fov, rect.height)
    this.lastSnap = snapHit(this.snapIndex, surface, radius, {
      vertices: this.snapOptions.vertices,
      edges: this.snapOptions.edges,
    })
    return this.lastSnap
  }

  private drawSnapMark(): void {
    this.clearSnapMark()
    if (!this.lastSnap || this.lastSnap.kind === 'surface' || !this.root) return
    const box = new THREE.Box3().setFromObject(this.root)
    const size = box.getSize(new THREE.Vector3()).length()
    const radius = Math.max(size / 140, 0.0025)
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 10, 10),
      new THREE.MeshBasicMaterial({ color: this.lastSnap.kind === 'vertex' ? 0x8fceab : 0x7eb6ff }),
    )
    marker.position.set(this.lastSnap.point.x, this.lastSnap.point.y, this.lastSnap.point.z)
    marker.userData.snapMark = true
    this.marks.add(marker)
  }

  private clearSnapMark(): void {
    for (const child of [...this.marks.children]) {
      if (!child.userData.snapMark) continue
      this.marks.remove(child)
      const mesh = child as THREE.Mesh
      mesh.geometry?.dispose()
      const material = mesh.material
      if (Array.isArray(material)) material.forEach((item) => item.dispose())
      else material?.dispose()
    }
  }

  private clearMarks(includeSnap: boolean): void {
    for (const child of [...this.marks.children]) {
      if (!includeSnap && child.userData.snapMark) continue
      this.marks.remove(child)
      const mesh = child as THREE.Mesh
      mesh.geometry?.dispose()
      const material = mesh.material
      if (Array.isArray(material)) material.forEach((item) => item.dispose())
      else material?.dispose()
    }
  }

  private clearRoot(): void {
    if (this.clipHelper) {
      this.scene.remove(this.clipHelper)
      this.clipHelper.geometry.dispose()
      const material = this.clipHelper.material
      if (Array.isArray(material)) material.forEach((item) => item.dispose())
      else material.dispose()
      this.clipHelper = null
    }
    if (!this.root) return
    this.scene.remove(this.root)
    this.root.traverse((object: THREE.Object3D) => {
      const mesh = object as THREE.Mesh
      if (mesh.geometry) mesh.geometry.dispose()
      const material = mesh.material
      if (Array.isArray(material)) material.forEach((item) => item.dispose())
      else if (material) material.dispose()
    })
    this.root = null
    this.snapIndex = null
  }

  private resize(): void {
    const width = Math.max(this.host.clientWidth, 1)
    const height = Math.max(this.host.clientHeight, 1)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(width, height, false)
  }

  private tick = (): void => {
    if (this.disposed) return
    this.controls.update()
    this.renderer.render(this.scene, this.camera)
    this.frame = requestAnimationFrame(this.tick)
  }

  private onPointerDown = (event: PointerEvent): void => {
    this.pointerDown = { x: event.clientX, y: event.clientY }
  }

  private onPointerMove = (event: PointerEvent): void => {
    if (!this.pickHandler) return
    this.snapFromEvent(event)
    this.setMeasureMarks(this.measurePoints, this.measureClose)
  }

  private onPointerUp = (event: PointerEvent): void => {
    const start = this.pointerDown
    this.pointerDown = null
    if (!start || !this.root) return
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) return
    if (this.pickHandler) {
      const snap = this.snapFromEvent(event)
      if (!snap) return
      this.pickHandler(snap.point)
      return
    }
    if (!this.selectHandler) return
    const rect = this.canvas.getBoundingClientRect()
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hit = this.raycaster.intersectObject(this.root, true).find((item) => item.object.visible !== false)
    const entityIndex = hit?.object.userData.entityIndex
    if (typeof entityIndex === 'number') this.selectHandler(entityIndex)
  }
}
