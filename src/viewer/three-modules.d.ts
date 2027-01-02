declare module 'three' {
  export class Vector2 {
    x: number
    y: number
    set(x: number, y: number): this
  }
  export class Vector3 {
    x: number
    y: number
    z: number
    constructor(x?: number, y?: number, z?: number)
    set(x: number, y: number, z: number): this
    copy(v: Vector3): this
    clone(): Vector3
    add(v: Vector3): this
    sub(v: Vector3): this
    multiplyScalar(n: number): this
    length(): number
    distanceTo(v: Vector3): number
    project(camera: PerspectiveCamera): this
    applyMatrix4(matrix: unknown): this
    setFromMatrixPosition(matrix: unknown): this
  }
  export class Color {
    r: number
    g: number
    b: number
    constructor(color?: number)
    lerp(color: Color, alpha: number): this
    getHex(): number
  }
  export class Box3 {
    isEmpty(): boolean
    setFromObject(object: Object3D): this
    getSize(target: Vector3): Vector3
    getCenter(target: Vector3): Vector3
    min: Vector3
    max: Vector3
  }
  export class Plane {
    constructor(normal?: Vector3, constant?: number)
    setFromNormalAndCoplanarPoint(normal: Vector3, point: Vector3): this
  }
  export class Object3D {
    name: string
    visible: boolean
    userData: Record<string, unknown>
    children: Object3D[]
    parent: Object3D | null
    matrixWorld: unknown
    traverse(callback: (object: Object3D) => void): void
    updateMatrixWorld(force?: boolean): void
    lookAt(x: number | Vector3, y?: number, z?: number): void
  }
  export class BufferAttribute {
    constructor(array: ArrayLike<number>, itemSize: number)
    count: number
    array: ArrayLike<number>
    getX(index: number): number
    getY(index: number): number
    getZ(index: number): number
  }
  export class Matrix4 {
    elements: number[]
    multiplyMatrices(a: Matrix4, b: Matrix4): this
  }
  export class BufferGeometry {
    setAttribute(name: string, attribute: BufferAttribute): this
    setIndex(index: BufferAttribute): this
    getIndex(): BufferAttribute | null
    getAttribute(name: string): BufferAttribute
    computeVertexNormals(): void
    dispose(): void
    applyMatrix4(matrix: unknown): this
    clone(): BufferGeometry
  }
  export class BoxGeometry extends BufferGeometry {
    constructor(width?: number, height?: number, depth?: number)
  }
  export class PlaneGeometry extends BufferGeometry {
    constructor(width?: number, height?: number)
  }
  export class Material {
    side: number
    clippingPlanes: Plane[] | null
    clipShadows: boolean
    dispose(): void
  }
  export class MeshStandardMaterial extends Material {
    color: Color
    wireframe: boolean
    metalness: number
    roughness: number
    constructor(params?: Record<string, unknown>)
  }
  export class Mesh extends Object3D {
    isMesh: boolean
    geometry: BufferGeometry
    material: Material | Material[]
    constructor(geometry?: BufferGeometry, material?: Material)
    position: Vector3
  }
  export class Scene extends Object3D {
    add(object: Object3D): this
    remove(object: Object3D): this
  }
  export class Group extends Object3D {
    add(object: Object3D): this
  }
  export class SphereGeometry extends BufferGeometry {
    constructor(radius: number, widthSegments?: number, heightSegments?: number)
  }
  export class MeshBasicMaterial extends Material {
    color: Color
    transparent: boolean
    opacity: number
    depthWrite: boolean
    constructor(params?: Record<string, unknown>)
  }
  export class LineBasicMaterial extends Material {
    constructor(params?: Record<string, unknown>)
  }
  export class Line extends Object3D {
    constructor(geometry?: BufferGeometry, material?: Material)
    geometry: BufferGeometry
    material: Material | Material[]
  }
  export class PerspectiveCamera extends Object3D {
    aspect: number
    near: number
    far: number
    fov: number
    position: Vector3
    up: Vector3
    projectionMatrix: Matrix4
    matrixWorldInverse: Matrix4
    constructor(fov?: number, aspect?: number, near?: number, far?: number)
    updateProjectionMatrix(): void
    lookAt(x: number | Vector3, y?: number, z?: number): void
  }
  export class WebGLRenderer {
    localClippingEnabled: boolean
    clippingPlanes: Plane[]
    constructor(params?: Record<string, unknown>)
    setPixelRatio(value: number): void
    setClearColor(color: number, alpha: number): void
    setSize(width: number, height: number, updateStyle?: boolean): void
    render(scene: Scene, camera: PerspectiveCamera): void
    dispose(): void
  }
  export class AmbientLight extends Object3D {
    constructor(color: number, intensity: number)
  }
  export class DirectionalLight extends Object3D {
    position: Vector3
    constructor(color: number, intensity: number)
  }
  export class HemisphereLight extends Object3D {
    constructor(sky: number, ground: number, intensity: number)
  }
  export class Raycaster {
    setFromCamera(coords: Vector2, camera: PerspectiveCamera): void
    intersectObject(object: Object3D, recursive?: boolean): Array<{ point: Vector3; object: Object3D }>
  }
  export const MOUSE: { ROTATE: number; PAN: number; DOLLY: number }
  export const TOUCH: { ROTATE: number; DOLLY_PAN: number }
  export const DoubleSide: number
}

declare module 'three/examples/jsm/controls/OrbitControls.js' {
  import type { PerspectiveCamera, Vector3 } from 'three'
  export class OrbitControls {
    constructor(camera: PerspectiveCamera, canvas: HTMLCanvasElement)
    enableDamping: boolean
    enableRotate: boolean
    mouseButtons: { LEFT: number; MIDDLE: number; RIGHT: number }
    touches: { ONE: number; TWO: number }
    target: Vector3
    update(): void
    dispose(): void
  }
}

declare module 'three/examples/jsm/loaders/GLTFLoader.js' {
  import type { Object3D } from 'three'
  export class GLTFLoader {
    parseAsync(data: ArrayBuffer, path: string): Promise<{ scene: Object3D }>
  }
}
