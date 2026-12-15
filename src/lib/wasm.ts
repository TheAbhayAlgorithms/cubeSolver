// src/lib/wasm.ts
// Pure Next.js / TypeScript cube core wrapper (replaces legacy WASM loader)

import {
  initSolver,
  solveCube,
  verifyCube,
  sampleFaceStickers,
  clusterCubeFaces,
  generateScramble,
  type MoveStep,
  type SolveResult,
  type ParityCheckResult,
  type ColorSample,
  type ClusteringResult,
  type ScrambleResult,
} from './cube-core';

export type {
  MoveStep,
  SolveResult,
  ParityCheckResult,
  ColorSample,
  ClusteringResult,
  ScrambleResult,
};

export interface CubeCoreExports {
  init_solver: () => void;
  solve_cube: (facelet_string: string) => SolveResult;
  verify_cube: (facelet_string: string) => ParityCheckResult;
  sample_face_stickers: (rgba: Uint8Array | Uint8ClampedArray, width: number, height: number) => ColorSample[];
  cluster_cube_faces: (raw_54_rgb: Float32Array | number[]) => ClusteringResult;
  generate_scramble: (num_moves?: number, seed?: number) => ScrambleResult;
}

let coreInstance: CubeCoreExports | null = null;
let initPromise: Promise<CubeCoreExports> | null = null;

export async function getWasmCore(): Promise<CubeCoreExports> {
  if (coreInstance) {
    return coreInstance;
  }

  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    initSolver();

    coreInstance = {
      init_solver: initSolver,
      solve_cube: solveCube,
      verify_cube: verifyCube,
      sample_face_stickers: sampleFaceStickers,
      cluster_cube_faces: clusterCubeFaces,
      generate_scramble: generateScramble,
    };

    return coreInstance;
  })();

  return initPromise;
}
