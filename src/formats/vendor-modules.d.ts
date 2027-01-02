declare module '*/display.js' {
  const display: {
    parseSLDPRT(
      bytes: Uint8Array,
      inflateRaw: (bytes: Uint8Array) => Uint8Array,
      inflate: (bytes: Uint8Array) => Uint8Array,
    ): {
      faces: Array<{
        vertices: ArrayLike<number>
        normals?: ArrayLike<number>
        triangleIndices: ArrayLike<number>
        edgeAnnotations?: Array<{ vertices: number[]; id: number }>
        metadata?: { rawId?: number } | null
        bounds?: { center: number[]; min: number[]; max: number[] } | null
      }>
      stats?: { faces: number; triangles: number }
      errors?: string[]
    }
  }
  export default display
}

declare module '*/modern.js' {
  const container: {
    decompressOpenSX(
      bytes: Uint8Array,
      inflateRaw: (bytes: Uint8Array) => Uint8Array,
      inflate: (bytes: Uint8Array) => Uint8Array,
    ): Record<string, Uint8Array>
  }
  export default container
}

declare module '*/inflate.js' {
  const inflate: {
    inflateRaw(bytes: Uint8Array): Uint8Array
    inflate(bytes: Uint8Array): Uint8Array
  }
  export default inflate
}

declare module '*/rvt.js' {
  export default function init(module?: unknown): Promise<unknown>
  export function openRvtBytesWithDiagnosticsMode(
    bytes: Uint8Array,
    mode: string,
  ): { model: unknown; diagnostics: unknown }
  export function modelToGlb(model: unknown): Uint8Array
  export function buildSceneGraph(model: unknown): {
    name?: string
    ifc_type?: string
    entity_index?: number
    storey_index?: number
    children?: unknown[]
  }
  export function fileMetadata(bytes: Uint8Array): {
    release?: string
    build?: string
    title?: string
  }
  export function elementInfoPanel(model: unknown, entityIndex: number): unknown
  export function savedParameters(bytes: Uint8Array, ids: Float64Array, limits: unknown): string
  export function buildSchedule(model: unknown): unknown
  export function scheduleCsv(model: unknown, kind: string, metric: boolean, excel: boolean): string
  export function renderPlanSvg(model: unknown, options: unknown): string
}

declare module '*/rvt_family.js' {
  export default function init(module?: unknown): Promise<unknown>
  export function familyMesh(bytes: Uint8Array): {
    positions: Float32Array
    indices: Uint32Array
    colors: Float32Array
    triangleCount: number
  } | undefined
}
