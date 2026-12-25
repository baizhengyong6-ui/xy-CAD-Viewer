import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { TriangleMesh } from '../formats/mesh'
import type { Point3 } from '../measure/mesh'
import { prepareModelScene } from './modelDisplay'

export type ModelPickHandler = (point: Point3) => void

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
  private pointerDown: { x: number; y: number } | null = null
  private readonly resizeObserver: ResizeObserver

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
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(host)
    this.resize()
    this.tick()
  }

  setPickHandler(handler: ModelPickHandler | null): void {
    this.pickHandler = handler
    this.controls.enableRotate = handler === null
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
    this.setRoot(new THREE.Mesh(geometry, material))
  }

  async showGlb(bytes: Uint8Array): Promise<number> {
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
    this.setRoot(gltf.scene)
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
    this.camera.position.copy(center).add(new THREE.Vector3(radius * 1.6, radius * 1.2, radius * 1.8))
    this.camera.updateProjectionMatrix()
    this.controls.update()
  }

  zoomBy(factor: number): void {
    const offset = this.camera.position.clone().sub(this.controls.target)
    offset.multiplyScalar(1 / factor)
    this.camera.position.copy(this.controls.target).add(offset)
    this.controls.update()
  }

  setMeasureMarks(points: Point3[]): void {
    this.clearMarks()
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
    if (points.length >= 2) {
      const geometry = new THREE.BufferGeometry()
      const positions = new Float32Array(points.length * 3)
      points.forEach((point, index) => {
        positions[index * 3] = point.x
        positions[index * 3 + 1] = point.y
        positions[index * 3 + 2] = point.z
      })
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      this.marks.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0xe2a23a })))
    }
  }

  clearMeasureMarks(): void {
    this.clearMarks()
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

  private clearMarks(): void {
    for (const child of [...this.marks.children]) {
      this.marks.remove(child)
      const mesh = child as THREE.Mesh
      mesh.geometry?.dispose()
      const material = mesh.material
      if (Array.isArray(material)) material.forEach((item) => item.dispose())
      else material?.dispose()
    }
  }

  private clearRoot(): void {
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

  private onPointerUp = (event: PointerEvent): void => {
    const start = this.pointerDown
    this.pointerDown = null
    if (!this.pickHandler || !start || !this.root) return
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) return
    const rect = this.canvas.getBoundingClientRect()
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hit = this.raycaster.intersectObject(this.root, true)[0]
    if (!hit) return
    this.pickHandler({ x: hit.point.x, y: hit.point.y, z: hit.point.z })
  }
}
