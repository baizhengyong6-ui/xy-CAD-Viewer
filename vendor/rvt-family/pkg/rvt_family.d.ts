/* tslint:disable */
/* eslint-disable */

export class FamilyMesh {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    readonly colors: Float32Array;
    readonly indices: Uint32Array;
    readonly positions: Float32Array;
    readonly triangleCount: number;
}

/**
 * Read family bytes and return a triangle mesh, or nothing when the file
 * holds no solid this reader can rebuild.
 */
export function familyMesh(bytes: Uint8Array): FamilyMesh | undefined;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_familymesh_free: (a: number, b: number) => void;
    readonly familymesh_positions: (a: number) => [number, number];
    readonly familymesh_indices: (a: number) => [number, number];
    readonly familymesh_triangleCount: (a: number) => number;
    readonly familymesh_colors: (a: number) => [number, number];
    readonly familyMesh: (a: number, b: number) => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
