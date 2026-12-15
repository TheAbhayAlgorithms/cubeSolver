// src/lib/cube-core.ts
// Pure TypeScript Rubik's Cube Engine:
// - CIE-Lab Color Sampling & K-Means (K=6) Clustering
// - Full Cubie-level Parity & Integrity Verification
// - Kociemba Two-Phase Optimal/Near-Optimal Solver (<= 24 moves)
// - Deterministic/Seeded Scramble Generator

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

// ============================================================================
// 1. CIE-Lab Color Conversion, Sticker Sampling & K-Means Clustering
// ============================================================================

export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const toLinear = (c: number): number => {
    const v = Math.max(0, Math.min(1, c / 255.0));
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };

  const rl = toLinear(r);
  const gl = toLinear(g);
  const bl = toLinear(b);

  // Standard D65 illuminant
  const x = (0.4124564 * rl + 0.3575761 * gl + 0.1804375 * bl) / 0.95047;
  const y = (0.2126729 * rl + 0.7151522 * gl + 0.0721750 * bl) / 1.0;
  const z = (0.0193339 * rl + 0.1191920 * gl + 0.9503041 * bl) / 1.08883;

  const delta = 6.0 / 29.0;
  const delta3 = delta * delta * delta;
  const f = (t: number): number =>
    t > delta3 ? Math.cbrt(t) : t / (3.0 * delta * delta) + 4.0 / 29.0;

  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  const l = 116.0 * fy - 16.0;
  const a = 500.0 * (fx - fy);
  const bLab = 200.0 * (fy - fz);

  return [l, a, bLab];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const toHex = (v: number) => clampByte(v).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Sample the central 40% of each 3x3 sticker from RGBA pixel data.
 */
export function sampleFaceStickers(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number
): ColorSample[] {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) {
    throw new Error('Invalid image buffer dimensions');
  }

  const samples: ColorSample[] = [];
  const wCell = width / 3.0;
  const hCell = height / 3.0;

  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const xStart = Math.round(col * wCell + 0.3 * wCell);
      const xEnd = Math.round(col * wCell + 0.7 * wCell);
      const yStart = Math.round(row * hCell + 0.3 * hCell);
      const yEnd = Math.round(row * hCell + 0.7 * hCell);

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let count = 0;

      for (let y = yStart; y < yEnd; y++) {
        for (let x = xStart; x < xEnd; x++) {
          const idx = (y * width + x) * 4;
          if (idx + 2 < rgba.length) {
            sumR += rgba[idx];
            sumG += rgba[idx + 1];
            sumB += rgba[idx + 2];
            count++;
          }
        }
      }

      const r = count > 0 ? sumR / count : 128.0;
      const g = count > 0 ? sumG / count : 128.0;
      const b = count > 0 ? sumB / count : 128.0;

      const [l, a, bLab] = rgbToLab(r, g, b);
      samples.push({
        r,
        g,
        b,
        l,
        a,
        b_lab: bLab,
        hex: rgbToHex(r, g, b),
      });
    }
  }

  return samples;
}

/**
 * Run K-Means (K=6) across 54 sticker samples seeded by the 6 face centers.
 * Face ordering: U (0..8), L (9..17), F (18..26), R (27..35), B (36..44), D (45..53)
 */
export function clusterCubeFaces(raw54Rgb: Float32Array | number[]): ClusteringResult {
  if (raw54Rgb.length !== 54 * 3) {
    throw new Error('Expected exactly 162 floats (54 stickers * 3 RGB components)');
  }

  const samples: ColorSample[] = [];
  for (let i = 0; i < 54; i++) {
    const r = raw54Rgb[i * 3];
    const g = raw54Rgb[i * 3 + 1];
    const b = raw54Rgb[i * 3 + 2];
    const [l, a, bLab] = rgbToLab(r, g, b);
    samples.push({ r, g, b, l, a, b_lab: bLab, hex: rgbToHex(r, g, b) });
  }

  const centerIndices = [4, 13, 22, 31, 40, 49];
  const centerSet = new Set(centerIndices);
  const centroids: [number, number, number][] = centerIndices.map((idx) => [
    samples[idx].l,
    samples[idx].a,
    samples[idx].b_lab,
  ]);

  const assignments = new Array<number>(54).fill(0);
  centerIndices.forEach((cIdx, clusterId) => {
    assignments[cIdx] = clusterId;
  });

  const distLab = (s: ColorSample, c: [number, number, number]): number => {
    const dl = s.l - c[0];
    const da = s.a - c[1];
    const db = s.b_lab - c[2];
    return 0.4 * dl * dl + da * da + db * db;
  };

  for (let iter = 0; iter < 20; iter++) {
    let changed = false;

    for (let i = 0; i < 54; i++) {
      if (centerSet.has(i)) continue;
      let minD = Number.MAX_VALUE;
      let bestK = 0;
      for (let k = 0; k < 6; k++) {
        const d = distLab(samples[i], centroids[k]);
        if (d < minD) {
          minD = d;
          bestK = k;
        }
      }
      if (assignments[i] !== bestK) {
        assignments[i] = bestK;
        changed = true;
      }
    }

    if (!changed) break;

    for (let k = 0; k < 6; k++) {
      let sumL = 0;
      let sumA = 0;
      let sumB = 0;
      let count = 0;
      for (let i = 0; i < 54; i++) {
        if (assignments[i] === k) {
          sumL += samples[i].l;
          sumA += samples[i].a;
          sumB += samples[i].b_lab;
          count++;
        }
      }
      if (count > 0) {
        centroids[k] = [sumL / count, sumA / count, sumB / count];
      }
    }
  }

  const clusterChars = ['U', 'L', 'F', 'R', 'B', 'D'];
  const capturedChars = assignments.map((k) => clusterChars[k]);

  // Map to Kociemba standard 54-char string: U, R, F, D, L, B
  const kociembaChars = new Array<string>(54);
  for (let i = 0; i < 9; i++) {
    kociembaChars[i] = capturedChars[i]; // U: 0..8
    kociembaChars[9 + i] = capturedChars[27 + i]; // R: Face 3 (27..35)
    kociembaChars[18 + i] = capturedChars[18 + i]; // F: Face 2 (18..26)
    kociembaChars[27 + i] = capturedChars[45 + i]; // D: Face 5 (45..53)
    kociembaChars[36 + i] = capturedChars[9 + i]; // L: Face 1 (9..17)
    kociembaChars[45 + i] = capturedChars[36 + i]; // B: Face 4 (36..44)
  }

  return {
    facelet_string: kociembaChars.join(''),
    raw_samples: samples,
    assignments,
  };
}

// ============================================================================
// 2. CubieCube Representation & Facelet <-> Cubie Conversion
// ============================================================================

// Corner indices: 0:URF, 1:UFL, 2:ULB, 3:UBR, 4:DFR, 5:DLF, 6:DBL, 7:DRB
const CORNER_FACELETS: [number, number, number][] = [
  [8, 9, 20],   // URF
  [6, 18, 38],  // UFL
  [0, 36, 47],  // ULB
  [2, 45, 11],  // UBR
  [29, 26, 15], // DFR
  [27, 44, 24], // DLF
  [33, 53, 42], // DBL
  [35, 17, 51], // DRB
];

const CORNER_COLORS: [string, string, string][] = [
  ['U', 'R', 'F'],
  ['U', 'F', 'L'],
  ['U', 'L', 'B'],
  ['U', 'B', 'R'],
  ['D', 'F', 'R'],
  ['D', 'L', 'F'],
  ['D', 'B', 'L'],
  ['D', 'R', 'B'],
];

// Edge indices: 0:UR, 1:UF, 2:UL, 3:UB, 4:DR, 5:DF, 6:DL, 7:DB, 8:FR, 9:FL, 10:BL, 11:BR
const EDGE_FACELETS: [number, number][] = [
  [5, 10],  // UR
  [7, 19],  // UF
  [3, 37],  // UL
  [1, 46],  // UB
  [32, 16], // DR
  [28, 25], // DF
  [30, 43], // DL
  [34, 52], // DB
  [23, 12], // FR
  [21, 41], // FL
  [50, 39], // BL
  [48, 14], // BR
];

const EDGE_COLORS: [string, string][] = [
  ['U', 'R'],
  ['U', 'F'],
  ['U', 'L'],
  ['U', 'B'],
  ['D', 'R'],
  ['D', 'F'],
  ['D', 'L'],
  ['D', 'B'],
  ['F', 'R'],
  ['F', 'L'],
  ['B', 'L'],
  ['B', 'R'],
];

interface CubieCube {
  cp: number[]; // length 8
  co: number[]; // length 8
  ep: number[]; // length 12
  eo: number[]; // length 12
}

function createSolvedCubie(): CubieCube {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function cloneCubie(c: CubieCube): CubieCube {
  return {
    cp: c.cp.slice(),
    co: c.co.slice(),
    ep: c.ep.slice(),
    eo: c.eo.slice(),
  };
}

function isCubieSolved(c: CubieCube): boolean {
  for (let i = 0; i < 8; i++) {
    if (c.cp[i] !== i || c.co[i] !== 0) return false;
  }
  for (let i = 0; i < 12; i++) {
    if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  }
  return true;
}

function multiplyCubie(a: CubieCube, b: CubieCube): CubieCube {
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  for (let i = 0; i < 8; i++) {
    const p = b.cp[i];
    cp[i] = a.cp[p];
    co[i] = (a.co[p] + b.co[i]) % 3;
  }

  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  for (let i = 0; i < 12; i++) {
    const p = b.ep[i];
    ep[i] = a.ep[p];
    eo[i] = (a.eo[p] + b.eo[i]) & 1;
  }

  return { cp, co, ep, eo };
}

// 6 Basic 90° CW moves: U(0), R(1), F(2), D(3), L(4), B(5)
const BASIC_MOVES: CubieCube[] = [
  // U
  {
    cp: [3, 0, 1, 2, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  // R
  {
    cp: [4, 1, 2, 0, 7, 5, 6, 3],
    co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  // F
  {
    cp: [1, 5, 2, 3, 0, 4, 6, 7],
    co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
    eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  },
  // D
  {
    cp: [0, 1, 2, 3, 5, 6, 7, 4],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  // L
  {
    cp: [0, 2, 6, 3, 4, 1, 5, 7],
    co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  // B
  {
    cp: [0, 1, 3, 7, 4, 5, 2, 6],
    co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
    eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
  },
];

// All 18 moves: axisIdx * 3 + powIdx (powIdx 0=1 turn, 1=2 turns, 2=3 turns)
const ALL_MOVES: CubieCube[] = (() => {
  const moves: CubieCube[] = [];
  for (let axis = 0; axis < 6; axis++) {
    let cur = BASIC_MOVES[axis];
    moves.push(cur);
    cur = multiplyCubie(cur, BASIC_MOVES[axis]);
    moves.push(cur);
    cur = multiplyCubie(cur, BASIC_MOVES[axis]);
    moves.push(cur);
  }
  return moves;
})();

function cubieToFacelets(c: CubieCube): string {
  const f = new Array<string>(54);
  // Centers
  f[4] = 'U';
  f[13] = 'R';
  f[22] = 'F';
  f[31] = 'D';
  f[40] = 'L';
  f[49] = 'B';

  for (let i = 0; i < 8; i++) {
    const corner = c.cp[i];
    const ori = c.co[i];
    for (let n = 0; n < 3; n++) {
      f[CORNER_FACELETS[i][(n + ori) % 3]] = CORNER_COLORS[corner][n];
    }
  }

  for (let i = 0; i < 12; i++) {
    const edge = c.ep[i];
    const ori = c.eo[i];
    for (let n = 0; n < 2; n++) {
      f[EDGE_FACELETS[i][(n + ori) % 2]] = EDGE_COLORS[edge][n];
    }
  }

  return f.join('');
}

function faceletsToCubie(faceletString: string): { cubie: CubieCube | null; errorPiece?: string } {
  const cc = createSolvedCubie();
  cc.cp.fill(-1);
  cc.ep.fill(-1);

  for (let i = 0; i < 8; i++) {
    const [f0, f1, f2] = CORNER_FACELETS[i];
    const c0 = faceletString[f0];
    const c1 = faceletString[f1];
    const c2 = faceletString[f2];

    let ori = -1;
    let col1 = '';
    let col2 = '';
    if (c0 === 'U' || c0 === 'D') {
      ori = 0;
      col1 = c1;
      col2 = c2;
    } else if (c1 === 'U' || c1 === 'D') {
      ori = 1;
      col1 = c2;
      col2 = c0;
    } else if (c2 === 'U' || c2 === 'D') {
      ori = 2;
      col1 = c0;
      col2 = c1;
    }

    if (ori === -1) {
      return { cubie: null, errorPiece: `Corner at position ${i} is missing U/D color` };
    }

    const uOrD = faceletString[CORNER_FACELETS[i][ori]];
    let matched = -1;
    for (let j = 0; j < 8; j++) {
      if (
        CORNER_COLORS[j][0] === uOrD &&
        CORNER_COLORS[j][1] === col1 &&
        CORNER_COLORS[j][2] === col2
      ) {
        matched = j;
        break;
      }
    }

    if (matched === -1) {
      return { cubie: null, errorPiece: `Invalid corner colors (${c0}${c1}${c2})` };
    }

    cc.cp[i] = matched;
    cc.co[i] = ori;
  }

  for (let i = 0; i < 12; i++) {
    const [f0, f1] = EDGE_FACELETS[i];
    const c0 = faceletString[f0];
    const c1 = faceletString[f1];
    let matched = -1;
    let ori = 0;

    for (let j = 0; j < 12; j++) {
      if (c0 === EDGE_COLORS[j][0] && c1 === EDGE_COLORS[j][1]) {
        matched = j;
        ori = 0;
        break;
      }
      if (c0 === EDGE_COLORS[j][1] && c1 === EDGE_COLORS[j][0]) {
        matched = j;
        ori = 1;
        break;
      }
    }

    if (matched === -1) {
      return { cubie: null, errorPiece: `Invalid edge colors (${c0}${c1})` };
    }

    cc.ep[i] = matched;
    cc.eo[i] = ori;
  }

  return { cubie: cc };
}

// ============================================================================
// 3. Parity Validation & Integrity Checker
// ============================================================================

function hasDuplicates(arr: number[]): boolean {
  const seen = new Set<number>();
  for (const v of arr) {
    if (seen.has(v)) return true;
    seen.add(v);
  }
  return false;
}

function permutationParity(perm: number[]): number {
  let swaps = 0;
  for (let i = perm.length - 1; i > 0; i--) {
    for (let j = i - 1; j >= 0; j--) {
      if (perm[j] > perm[i]) swaps++;
    }
  }
  return swaps & 1;
}

function findFirstInvalidPiece(faceletString: string): string {
  const isOpposite = (c1: string, c2: string) =>
    (c1 === 'U' && c2 === 'D') ||
    (c1 === 'D' && c2 === 'U') ||
    (c1 === 'L' && c2 === 'R') ||
    (c1 === 'R' && c2 === 'L') ||
    (c1 === 'F' && c2 === 'B') ||
    (c1 === 'B' && c2 === 'F');

  const edgeNames = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
  for (let i = 0; i < 12; i++) {
    const [idx1, idx2] = EDGE_FACELETS[i];
    const c1 = faceletString[idx1];
    const c2 = faceletString[idx2];
    if (c1 === c2) {
      return `Edge ${edgeNames[i]} has identical colors (${c1})`;
    }
    if (isOpposite(c1, c2)) {
      return `Edge ${edgeNames[i]} has conflicting opposite colors (${c1} & ${c2})`;
    }
  }
  return 'Unmatched piece on cube net';
}

export function verifyCube(faceletString: string): ParityCheckResult {
  const counts: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];

  if (faceletString.length !== 54) {
    return {
      is_valid: false,
      error_code: 'LENGTH_ERROR',
      error_message: `Invalid state: expected 54 facelets, got ${faceletString.length}`,
      counts,
    };
  }

  for (let i = 0; i < 54; i++) {
    const c = faceletString[i];
    switch (c) {
      case 'U': counts[0]++; break;
      case 'R': counts[1]++; break;
      case 'F': counts[2]++; break;
      case 'D': counts[3]++; break;
      case 'L': counts[4]++; break;
      case 'B': counts[5]++; break;
      default:
        return {
          is_valid: false,
          error_code: 'INVALID_CHAR',
          error_message: `Invalid sticker notation '${c}'`,
          counts,
        };
    }
  }

  const colorNames = ['White (U)', 'Red (R)', 'Green (F)', 'Yellow (D)', 'Orange (L)', 'Blue (B)'];
  for (let i = 0; i < 6; i++) {
    if (counts[i] !== 9) {
      return {
        is_valid: false,
        error_code: 'COUNT_MISMATCH',
        error_message: `Count mismatch: ${colorNames[i]} has ${counts[i]} stickers (must be exactly 9)`,
        conflicting_piece: colorNames[i],
        counts,
      };
    }
  }

  // Check fixed centers
  const expectedCenters: [number, string][] = [
    [4, 'U'],
    [13, 'R'],
    [22, 'F'],
    [31, 'D'],
    [40, 'L'],
    [49, 'B'],
  ];
  for (const [idx, expected] of expectedCenters) {
    if (faceletString[idx] !== expected) {
      return {
        is_valid: false,
        error_code: 'CENTER_MISMATCH',
        error_message: `Center sticker mismatch: expected ${expected} at center position`,
        conflicting_piece: `Center ${expected}`,
        counts,
      };
    }
  }

  const { cubie, errorPiece } = faceletsToCubie(faceletString);
  if (!cubie) {
    return {
      is_valid: false,
      error_code: 'PIECE_ERROR',
      error_message: `Invalid piece combination: ${errorPiece || 'unrecognized piece'}`,
      conflicting_piece: findFirstInvalidPiece(faceletString),
      counts,
    };
  }

  if (hasDuplicates(cubie.cp)) {
    return {
      is_valid: false,
      error_code: 'DUPLICATE_CORNER',
      error_message: 'Duplicate corner piece detected on cube net',
      conflicting_piece: 'Corner pieces',
      counts,
    };
  }

  if (hasDuplicates(cubie.ep)) {
    return {
      is_valid: false,
      error_code: 'DUPLICATE_EDGE',
      error_message: 'Duplicate edge piece detected on cube net',
      conflicting_piece: 'Edge pieces',
      counts,
    };
  }

  const cornerTwistSum = cubie.co.reduce((acc, v) => acc + v, 0);
  if (cornerTwistSum % 3 !== 0) {
    return {
      is_valid: false,
      error_code: 'CORNER_TWIST_PARITY',
      error_message: 'Corner twist parity error: sum mod 3 != 0 (a corner is twisted)',
      conflicting_piece: 'Twisted corner',
      counts,
    };
  }

  const edgeFlipSum = cubie.eo.reduce((acc, v) => acc + v, 0);
  if (edgeFlipSum % 2 !== 0) {
    return {
      is_valid: false,
      error_code: 'EDGE_FLIP_PARITY',
      error_message: 'Edge flip parity error: sum mod 2 != 0 (an edge is flipped)',
      conflicting_piece: 'Flipped edge',
      counts,
    };
  }

  if (permutationParity(cubie.cp) !== permutationParity(cubie.ep)) {
    return {
      is_valid: false,
      error_code: 'PERMUTATION_PARITY',
      error_message: 'Permutation parity error: two pieces are swapped',
      conflicting_piece: 'Permutation parity',
      counts,
    };
  }

  return {
    is_valid: true,
    counts,
  };
}

// ============================================================================
// 4. Kociemba Two-Phase Coordinates & Tables
// ============================================================================

const N_TWIST = 2187; // 3^7
const N_FLIP = 2048; // 2^11
const N_SLICE1 = 495; // C(12, 4)
const N_SLICE2 = 24; // 4!
const N_PARITY = 2;
const N_URFtoDLF = 20160; // 8! / 2? No, full 8! = 40320
const N_PERM8 = 40320; // 8!

function cnk(n: number, k: number): number {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) {
    s = (s * i) / j;
  }
  return s;
}

function getTwist(c: CubieCube): number {
  let ret = 0;
  for (let i = 0; i < 7; i++) {
    ret = 3 * ret + c.co[i];
  }
  return ret;
}

function setTwist(c: CubieCube, twist: number): void {
  let parity = 0;
  for (let i = 6; i >= 0; i--) {
    const val = twist % 3;
    c.co[i] = val;
    parity += val;
    twist = Math.floor(twist / 3);
  }
  c.co[7] = (3 - (parity % 3)) % 3;
}

function getFlip(c: CubieCube): number {
  let ret = 0;
  for (let i = 0; i < 11; i++) {
    ret = 2 * ret + c.eo[i];
  }
  return ret;
}

function setFlip(c: CubieCube, flip: number): void {
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    const val = flip & 1;
    c.eo[i] = val;
    parity += val;
    flip >>= 1;
  }
  c.eo[11] = parity & 1;
}

function getUDSlice(c: CubieCube): number {
  let s = 0;
  let k = 0;
  for (let j = 11; j >= 0; j--) {
    if (c.ep[j] >= 8) {
      k++;
    } else if (k > 0) {
      s += cnk(11 - j, k - 1);
    }
  }
  return 494 - s;
}

function setUDSlice(c: CubieCube, slice: number): void {
  let inv = 494 - slice;
  let k = 4;
  let sx = 0;
  let ox = 0;
  const sliceEdges = [8, 9, 10, 11];
  const otherEdges = [0, 1, 2, 3, 4, 5, 6, 7];

  for (let j = 0; j < 12; j++) {
    if (k > 0 && inv >= cnk(11 - j, k - 1)) {
      inv -= cnk(11 - j, k - 1);
      c.ep[j] = otherEdges[ox++];
    } else if (k > 0) {
      c.ep[j] = sliceEdges[sx++];
      k--;
    } else {
      c.ep[j] = otherEdges[ox++];
    }
  }
}

// Lehmer code for 8-element permutation (0..40319)
function perm8ToIndex(perm: number[]): number {
  let idx = 0;
  for (let i = 0; i < 7; i++) {
    let smaller = 0;
    for (let j = i + 1; j < 8; j++) {
      if (perm[j] < perm[i]) smaller++;
    }
    idx = (idx + smaller) * (7 - i);
  }
  return idx;
}

function indexToPerm8(idx: number): number[] {
  const avail = [0, 1, 2, 3, 4, 5, 6, 7];
  const perm = new Array<number>(8);
  const factors = [5040, 720, 120, 24, 6, 2, 1, 1];
  for (let i = 0; i < 8; i++) {
    const f = factors[i];
    const q = Math.floor(idx / f);
    idx %= f;
    perm[i] = avail.splice(q, 1)[0];
  }
  return perm;
}

function getSlicePerm(c: CubieCube): number {
  const perm = [c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8];
  let idx = 0;
  for (let i = 0; i < 3; i++) {
    let smaller = 0;
    for (let j = i + 1; j < 4; j++) {
      if (perm[j] < perm[i]) smaller++;
    }
    idx = (idx + smaller) * (3 - i);
  }
  return idx;
}

function setSlicePerm(c: CubieCube, idx: number): void {
  const avail = [8, 9, 10, 11];
  const factors = [6, 2, 1, 1];
  for (let i = 0; i < 4; i++) {
    const q = Math.floor(idx / factors[i]);
    idx %= factors[i];
    c.ep[8 + i] = avail.splice(q, 1)[0];
  }
}

// Phase 2 allowed move indices in ALL_MOVES (0..17):
// U(0), U2(1), U'(2), R2(4), F2(7), D(9), D2(10), D'(11), L2(13), B2(16)
const PHASE2_MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];

interface SolverTables {
  twistMove: Uint16Array;
  flipMove: Uint16Array;
  udSliceMove: Uint16Array;
  cpMove: Uint16Array;
  edge8Move: Uint16Array;
  slicePermMove: Uint8Array;
  sliceTwistPrun: Uint8Array;
  sliceFlipPrun: Uint8Array;
  sliceCpPrun: Uint8Array;
  sliceEdge8Prun: Uint8Array;
}

let cachedTables: SolverTables | null = null;

function buildPruningTable(
  n1: number,
  n2: number,
  move1: Uint16Array,
  move2: Uint16Array | Uint8Array,
  nMoves: number,
  moveStride: number
): Uint8Array {
  const total = n1 * n2;
  const prun = new Uint8Array(total);
  prun.fill(255);
  prun[0] = 0;

  let done = 1;
  let depth = 0;

  // BFS by depth
  while (done < total) {
    let added = 0;
    for (let i = 0; i < total; i++) {
      if (prun[i] === depth) {
        const c1 = Math.floor(i / n2);
        const c2 = i % n2;
        for (let m = 0; m < nMoves; m++) {
          const nc1 = move1[c1 * moveStride + m];
          const nc2 = move2[c2 * moveStride + m];
          const next = nc1 * n2 + nc2;
          if (prun[next] === 255) {
            prun[next] = depth + 1;
            done++;
            added++;
          }
        }
      }
    }
    if (added === 0) break;
    depth++;
  }

  return prun;
}

function getTables(): SolverTables {
  if (cachedTables) return cachedTables;

  // 1. Phase 1 move tables
  const twistMove = new Uint16Array(N_TWIST * 18);
  const c = createSolvedCubie();
  for (let i = 0; i < N_TWIST; i++) {
    setTwist(c, i);
    for (let m = 0; m < 18; m++) {
      const nc = multiplyCubie(c, ALL_MOVES[m]);
      twistMove[i * 18 + m] = getTwist(nc);
    }
  }

  const flipMove = new Uint16Array(N_FLIP * 18);
  for (let i = 0; i < N_FLIP; i++) {
    setFlip(c, i);
    for (let m = 0; m < 18; m++) {
      const nc = multiplyCubie(c, ALL_MOVES[m]);
      flipMove[i * 18 + m] = getFlip(nc);
    }
  }

  const udSliceMove = new Uint16Array(N_SLICE1 * 18);
  for (let i = 0; i < N_SLICE1; i++) {
    setUDSlice(c, i);
    for (let m = 0; m < 18; m++) {
      const nc = multiplyCubie(c, ALL_MOVES[m]);
      udSliceMove[i * 18 + m] = getUDSlice(nc);
    }
  }

  // 2. Phase 2 move tables (10 moves)
  const cpMove = new Uint16Array(N_PERM8 * 10);
  for (let i = 0; i < N_PERM8; i++) {
    const cc = createSolvedCubie();
    cc.cp = indexToPerm8(i);
    for (let m = 0; m < 10; m++) {
      const nc = multiplyCubie(cc, ALL_MOVES[PHASE2_MOVES[m]]);
      cpMove[i * 10 + m] = perm8ToIndex(nc.cp);
    }
  }

  const edge8Move = new Uint16Array(N_PERM8 * 10);
  for (let i = 0; i < N_PERM8; i++) {
    const cc = createSolvedCubie();
    const p8 = indexToPerm8(i);
    for (let j = 0; j < 8; j++) cc.ep[j] = p8[j];
    for (let m = 0; m < 10; m++) {
      const nc = multiplyCubie(cc, ALL_MOVES[PHASE2_MOVES[m]]);
      edge8Move[i * 10 + m] = perm8ToIndex(nc.ep.slice(0, 8));
    }
  }

  const slicePermMove = new Uint8Array(N_SLICE2 * 10);
  for (let i = 0; i < N_SLICE2; i++) {
    const cc = createSolvedCubie();
    setSlicePerm(cc, i);
    for (let m = 0; m < 10; m++) {
      const nc = multiplyCubie(cc, ALL_MOVES[PHASE2_MOVES[m]]);
      slicePermMove[i * 10 + m] = getSlicePerm(nc);
    }
  }

  // 3. Pruning tables
  const sliceTwistPrun = buildPruningTable(N_SLICE1, N_TWIST, udSliceMove, twistMove, 18, 18);
  const sliceFlipPrun = buildPruningTable(N_SLICE1, N_FLIP, udSliceMove, flipMove, 18, 18);
  const sliceCpPrun = buildPruningTable(N_PERM8, N_SLICE2, cpMove, slicePermMove, 10, 10);
  const sliceEdge8Prun = buildPruningTable(N_PERM8, N_SLICE2, edge8Move, slicePermMove, 10, 10);

  cachedTables = {
    twistMove,
    flipMove,
    udSliceMove,
    cpMove,
    edge8Move,
    slicePermMove,
    sliceTwistPrun,
    sliceFlipPrun,
    sliceCpPrun,
    sliceEdge8Prun,
  };

  return cachedTables;
}

export function initSolver(): void {
  getTables();
}

// ============================================================================
// 5. Move Metadata & Two-Phase IDA* Search
// ============================================================================

const MOVE_STEPS: MoveStep[] = [
  // U (0, 1, 2)
  { notation: 'U', name: 'Up 90° Clockwise', face: 'U', turns: 1, axis: 'y', layer: 1, angle_deg: -90 },
  { notation: 'U2', name: 'Up 180° Half Turn', face: 'U', turns: 2, axis: 'y', layer: 1, angle_deg: -180 },
  { notation: "U'", name: 'Up 90° Counter-Clockwise', face: 'U', turns: -1, axis: 'y', layer: 1, angle_deg: 90 },
  // R (3, 4, 5)
  { notation: 'R', name: 'Right 90° Clockwise', face: 'R', turns: 1, axis: 'x', layer: 1, angle_deg: -90 },
  { notation: 'R2', name: 'Right 180° Half Turn', face: 'R', turns: 2, axis: 'x', layer: 1, angle_deg: -180 },
  { notation: "R'", name: 'Right 90° Counter-Clockwise', face: 'R', turns: -1, axis: 'x', layer: 1, angle_deg: 90 },
  // F (6, 7, 8)
  { notation: 'F', name: 'Front 90° Clockwise', face: 'F', turns: 1, axis: 'z', layer: 1, angle_deg: -90 },
  { notation: 'F2', name: 'Front 180° Half Turn', face: 'F', turns: 2, axis: 'z', layer: 1, angle_deg: -180 },
  { notation: "F'", name: 'Front 90° Counter-Clockwise', face: 'F', turns: -1, axis: 'z', layer: 1, angle_deg: 90 },
  // D (9, 10, 11)
  { notation: 'D', name: 'Down 90° Clockwise', face: 'D', turns: 1, axis: 'y', layer: -1, angle_deg: 90 },
  { notation: 'D2', name: 'Down 180° Half Turn', face: 'D', turns: 2, axis: 'y', layer: -1, angle_deg: 180 },
  { notation: "D'", name: 'Down 90° Counter-Clockwise', face: 'D', turns: -1, axis: 'y', layer: -1, angle_deg: -90 },
  // L (12, 13, 14)
  { notation: 'L', name: 'Left 90° Clockwise', face: 'L', turns: 1, axis: 'x', layer: -1, angle_deg: 90 },
  { notation: 'L2', name: 'Left 180° Half Turn', face: 'L', turns: 2, axis: 'x', layer: -1, angle_deg: 180 },
  { notation: "L'", name: 'Left 90° Counter-Clockwise', face: 'L', turns: -1, axis: 'x', layer: -1, angle_deg: -90 },
  // B (15, 16, 17)
  { notation: 'B', name: 'Back 90° Clockwise', face: 'B', turns: 1, axis: 'z', layer: -1, angle_deg: 90 },
  { notation: 'B2', name: 'Back 180° Half Turn', face: 'B', turns: 2, axis: 'z', layer: -1, angle_deg: 180 },
  { notation: "B'", name: 'Back 90° Counter-Clockwise', face: 'B', turns: -1, axis: 'z', layer: -1, angle_deg: -90 },
];

const PHASE2_FACE_AXIS = [0, 0, 0, 1, 2, 3, 3, 3, 4, 5]; // Face index (0..5) for each of the 10 Phase 2 moves

export function solveCube(faceletString: string): SolveResult {
  const parity = verifyCube(faceletString);
  if (!parity.is_valid) {
    return {
      success: false,
      error: parity.error_message || 'Invalid cube state',
      moves: [],
      notation_sequence: '',
      move_count: 0,
      solve_time_ms: 0,
    };
  }

  const { cubie } = faceletsToCubie(faceletString);
  if (!cubie) {
    return {
      success: false,
      error: 'Failed to parse cube state',
      moves: [],
      notation_sequence: '',
      move_count: 0,
      solve_time_ms: 0,
    };
  }

  if (isCubieSolved(cubie)) {
    return {
      success: true,
      moves: [],
      notation_sequence: '',
      move_count: 0,
      solve_time_ms: 0,
    };
  }

  const tables = getTables();
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const initTwist = getTwist(cubie);
  const initFlip = getFlip(cubie);
  const initSlice = getUDSlice(cubie);

  const p1Path = new Int32Array(30);
  const p2Path = new Int32Array(30);
  let bestMoves: number[] | null = null;
  let maxAllowedTotal = 24;

  const searchPhase2 = (
    cp: number,
    edge8: number,
    slicePerm: number,
    depth: number,
    maxD2: number,
    lastAxis: number
  ): boolean => {
    const h = Math.max(
      tables.sliceCpPrun[cp * N_SLICE2 + slicePerm],
      tables.sliceEdge8Prun[edge8 * N_SLICE2 + slicePerm]
    );
    if (h > maxD2) return false;
    if (maxD2 === 0) return true;

    for (let m = 0; m < 10; m++) {
      const axis = PHASE2_FACE_AXIS[m];
      if (axis === lastAxis) continue;
      if (lastAxis >= 3 && axis === lastAxis - 3) continue; // Commutative opposite faces canonical order (U before D, R before L, F before B)

      const nCp = tables.cpMove[cp * 10 + m];
      const nEdge8 = tables.edge8Move[edge8 * 10 + m];
      const nSlice = tables.slicePermMove[slicePerm * 10 + m];
      p2Path[depth] = PHASE2_MOVES[m];

      if (searchPhase2(nCp, nEdge8, nSlice, depth + 1, maxD2 - 1, axis)) {
        return true;
      }
    }
    return false;
  };

  const runPhase2 = (d1: number): boolean => {
    let cur = cloneCubie(cubie);
    for (let i = 0; i < d1; i++) {
      cur = multiplyCubie(cur, ALL_MOVES[p1Path[i]]);
    }
    const cp = perm8ToIndex(cur.cp);
    const edge8 = perm8ToIndex(cur.ep.slice(0, 8));
    const slicePerm = getSlicePerm(cur);

    const minD2 = Math.max(
      tables.sliceCpPrun[cp * N_SLICE2 + slicePerm],
      tables.sliceEdge8Prun[edge8 * N_SLICE2 + slicePerm]
    );
    const maxD2Limit = Math.min(maxAllowedTotal - d1 - (bestMoves ? 1 : 0), 18);
    if (minD2 > maxD2Limit) return false;

    const lastP1Axis = d1 > 0 ? Math.floor(p1Path[d1 - 1] / 3) : -1;

    for (let d2 = minD2; d2 <= maxD2Limit; d2++) {
      if (searchPhase2(cp, edge8, slicePerm, 0, d2, lastP1Axis)) {
        const sol: number[] = [];
        for (let i = 0; i < d1; i++) sol.push(p1Path[i]);
        for (let i = 0; i < d2; i++) sol.push(p2Path[i]);
        bestMoves = sol;
        return true;
      }
    }
    return false;
  };

  const searchPhase1 = (
    twist: number,
    flip: number,
    slice: number,
    depth: number,
    remDepth: number,
    lastAxis: number
  ): boolean => {
    const h = Math.max(
      tables.sliceTwistPrun[slice * N_TWIST + twist],
      tables.sliceFlipPrun[slice * N_FLIP + flip]
    );
    if (h > remDepth) return false;

    if (remDepth === 0) {
      // Do not end Phase 1 with a Phase 2 move if it's redundant, or allow any G1 state
      return runPhase2(depth);
    }

    for (let axis = 0; axis < 6; axis++) {
      if (axis === lastAxis) continue;
      if (lastAxis >= 3 && axis === lastAxis - 3) continue;

      for (let pow = 0; pow < 3; pow++) {
        const m = axis * 3 + pow;
        const nTwist = tables.twistMove[twist * 18 + m];
        const nFlip = tables.flipMove[flip * 18 + m];
        const nSlice = tables.udSliceMove[slice * 18 + m];
        p1Path[depth] = m;

        if (searchPhase1(nTwist, nFlip, nSlice, depth + 1, remDepth - 1, axis)) {
          return true;
        }
      }
    }
    return false;
  };

  const minD1 = Math.max(
    tables.sliceTwistPrun[initSlice * N_TWIST + initTwist],
    tables.sliceFlipPrun[initSlice * N_FLIP + initFlip]
  );

  for (let d1 = minD1; d1 <= 14; d1++) {
    if (searchPhase1(initTwist, initFlip, initSlice, 0, d1, -1)) {
      break;
    }
  }

  const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;

  if (!bestMoves) {
    return {
      success: false,
      error: 'Solver timed out or no solution found within 24 moves',
      moves: [],
      notation_sequence: '',
      move_count: 0,
      solve_time_ms: elapsed,
    };
  }

  const steps = (bestMoves as number[]).map((m) => MOVE_STEPS[m]);
  const notationSequence = steps.map((s) => s.notation).join(' ');

  return {
    success: true,
    moves: steps,
    notation_sequence: notationSequence,
    move_count: steps.length,
    solve_time_ms: elapsed,
  };
}

// ============================================================================
// 6. Deterministic / Seeded Scramble Generator
// ============================================================================

export function generateScramble(numMoves = 20, seed?: number): ScrambleResult {
  let state = BigInt(seed !== undefined ? Math.floor(seed) : Date.now());
  if (state === 0n) state = 0x853c49e6748fea9bn;
  const mask64 = 0xffffffffffffffffn;

  const nextUsize = (max: number): number => {
    state ^= (state << 13n) & mask64;
    state ^= state >> 7n;
    state ^= (state << 17n) & mask64;
    return Number(state % BigInt(max));
  };

  const chosenMoves: number[] = [];
  let lastFace = -1;

  while (chosenMoves.length < numMoves) {
    const m = nextUsize(18);
    const face = Math.floor(m / 3);
    if (face === lastFace) continue;
    lastFace = face;
    chosenMoves.push(m);
  }

  let cube = createSolvedCubie();
  for (const m of chosenMoves) {
    cube = multiplyCubie(cube, ALL_MOVES[m]);
  }

  const faceletString = cubieToFacelets(cube);
  const moveStrings = chosenMoves.map((m) => MOVE_STEPS[m].notation);

  return {
    scramble_string: moveStrings.join(' '),
    facelet_string: faceletString,
    moves: moveStrings,
  };
}
