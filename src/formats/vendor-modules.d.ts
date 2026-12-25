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
      }>
      stats?: { faces: number; triangles: number }
      errors?: string[]
    }
  }
  export default display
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
  export function fileMetadata(bytes: Uint8Array): {
    release?: string
    build?: string
    title?: string
  }
}
