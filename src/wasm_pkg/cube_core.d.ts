/* tslint:disable */
/* eslint-disable */

/**
 * Run K-Means (K=6) across 54 sticker samples seeded by the 6 face centers
 * Input: array of 54 RGB values [r0, g0, b0, r1, g1, b1, ...]
 * Face ordering: U (0..8), L (9..17), F (18..26), R (27..35), B (36..44), D (45..53)
 */
export function cluster_cube_faces(raw_54_rgb: Float32Array | number[]): any;

/**
 * Generate a random scramble and return the 54-char Kociemba facelet string and scramble moves
 */
export function generate_scramble(num_moves?: number | null, seed?: number | null): any;

export function init_solver(): void;

/**
 * Sample the central 40% of each 3x3 sticker from RGBA pixel data
 */
export function sample_face_stickers(rgba: Uint8Array | number[], width: number, height: number): any;

/**
 * Instant solver engine executing Kociemba Two-Phase search inside WASM
 */
export function solve_cube(facelet_string: string): any;

/**
 * Parity validation and state integrity checker
 */
export function verify_cube(facelet_string: string): any;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly cluster_cube_faces: (a: number, b: number) => [number, number, number];
    readonly generate_scramble: (a: number, b: number, c: number) => [number, number, number];
    readonly init_solver: () => void;
    readonly sample_face_stickers: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly solve_cube: (a: number, b: number) => [number, number, number];
    readonly verify_cube: (a: number, b: number) => [number, number, number];
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_dealloc: (a: number) => void;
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
