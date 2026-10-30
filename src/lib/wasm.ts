// src/lib/wasm.ts
// Client-side WebAssembly loader and typed wrappers for cube_core

export interface MoveStep {
  notation: string;
  name: string;
  face: 'U' | 'D' | 'L' | 'R' | 'F' | 'B';
  turns: number;
  axis: 'x' | 'y' | 'z';
  layer: number;
  angle_deg: number;
}

export interface SolveResult {
  success: boolean;
  error?: string;
  moves: MoveStep[];
  notation_sequence: string;
  move_count: number;
  solve_time_ms: number;
}

export interface ParityCheckResult {
  is_valid: boolean;
  error_code?: string;
  error_message?: string;
  conflicting_piece?: string;
  counts: [number, number, number, number, number, number];
}

export interface ColorSample {
  r: number;
  g: number;
  b: number;
  l: number;
  a: number;
  b_lab: number;
  hex: string;
}

export interface ClusteringResult {
  facelet_string: string;
  raw_samples: ColorSample[];
  assignments: number[];
}

export interface ScrambleResult {
  scramble_string: string;
  facelet_string: string;
  moves: string[];
}

interface WasmExports {
  init_solver: () => void;
  solve_cube: (facelet_string: string) => SolveResult;
  verify_cube: (facelet_string: string) => ParityCheckResult;
  sample_face_stickers: (rgba: Uint8Array, width: number, height: number) => ColorSample[];
  cluster_cube_faces: (raw_54_rgb: Float32Array | number[]) => ClusteringResult;
  generate_scramble: (num_moves?: number, seed?: number) => ScrambleResult;
}

let wasmModule: WasmExports | null = null;
let initPromise: Promise<WasmExports> | null = null;

export async function getWasmCore(): Promise<WasmExports> {
  if (typeof window === 'undefined') {
    throw new Error('WASM core is client-side only');
  }

  if (wasmModule) {
    return wasmModule;
  }

  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    try {
      // Dynamic import of the JS glue code produced by wasm-pack
      const wasmGlue = await import('../wasm_pkg/cube_core.js');
      // Initialize with path to static wasm asset in public/
      await wasmGlue.default('/wasm/cube_core_bg.wasm');

      // Pre-warm solver tables in WebAssembly in background
      wasmGlue.init_solver();

      wasmModule = {
        init_solver: wasmGlue.init_solver,
        solve_cube: wasmGlue.solve_cube,
        verify_cube: wasmGlue.verify_cube,
        sample_face_stickers: wasmGlue.sample_face_stickers,
        cluster_cube_faces: wasmGlue.cluster_cube_faces,
        generate_scramble: wasmGlue.generate_scramble,
      };

      return wasmModule;
    } catch (err) {
      console.error('Failed to load Cube Core WASM module:', err);
      initPromise = null;
      throw err;
    }
  })();

  return initPromise;
}

