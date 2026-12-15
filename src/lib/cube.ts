// src/lib/cube.ts
// Constants, facelet mappings, color palettes, and cube transformations

export type FaceCode = 'U' | 'L' | 'F' | 'R' | 'B' | 'D';

export interface FaceInfo {
  code: FaceCode;
  name: string;
  colorName: string;
  hex: string;
  instruction: string;
  opposite: FaceCode;
  orderIndex: number;
}

export const FACES_GUIDE: FaceInfo[] = [
  {
    code: 'U',
    name: 'Up',
    colorName: 'White',
    hex: '#FFFFFF',
    instruction: 'Point White face to camera (Green on bottom)',
    opposite: 'D',
    orderIndex: 0,
  },
  {
    code: 'L',
    name: 'Left',
    colorName: 'Orange',
    hex: '#FF5800',
    instruction: 'Rotate cube right to show Orange face (White on top)',
    opposite: 'R',
    orderIndex: 1,
  },
  {
    code: 'F',
    name: 'Front',
    colorName: 'Green',
    hex: '#009B48',
    instruction: 'Rotate cube right to show Green face (White on top)',
    opposite: 'B',
    orderIndex: 2,
  },
  {
    code: 'R',
    name: 'Right',
    colorName: 'Red',
    hex: '#B71234',
    instruction: 'Rotate cube right to show Red face (White on top)',
    opposite: 'L',
    orderIndex: 3,
  },
  {
    code: 'B',
    name: 'Back',
    colorName: 'Blue',
    hex: '#0046AD',
    instruction: 'Rotate cube right to show Blue face (White on top)',
    opposite: 'F',
    orderIndex: 4,
  },
  {
    code: 'D',
    name: 'Down',
    colorName: 'Yellow',
    hex: '#FFD500',
    instruction: 'Tilt cube up to show Yellow face (Green on top)',
    opposite: 'U',
    orderIndex: 5,
  },
];

export const COLOR_MAP: Record<FaceCode, string> = {
  U: '#F8F9FA', // Crisp matte White
  L: '#EA580C', // Orange
  F: '#16A34A', // Green
  R: '#DC2626', // Red
  B: '#2563EB', // Blue
  D: '#FACC15', // Yellow
};

export const COLOR_NAMES: Record<FaceCode, string> = {
  U: 'White',
  L: 'Orange',
  F: 'Green',
  R: 'Red',
  B: 'Blue',
  D: 'Yellow',
};

export const SOLVED_KOCIEMBA = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';

// Preset test states for immediate 1-click verification
export interface DemoPreset {
  id: string;
  name: string;
  description: string;
  faceletString: string;
}

export const DEMO_PRESETS: DemoPreset[] = [
  {
    id: 'checkerboard',
    name: 'Checkerboard Pattern',
    description: 'Classic 6-move pattern (R2 L2 U2 D2 F2 B2)',
    faceletString: 'UDUDUDUDURLRLRLRLRFBFBFBFBFDUDUDUDUDLRLRLRLRLBFBFBFBFB',
  },
  {
    id: 't-perm',
    name: 'T-Perm Scramble',
    description: '14 moves standard PLL scramble (R U R\' U\' R\' F R2 U\' R\' U\' R U R\' F\')',
    faceletString: 'UUUUUUUUUBLFRRRRRRFFRFFFFFFDDDDDDDDDLRLLLLLLLRBBBBBBBB',
  },
  {
    id: 'superflip',
    name: 'Superflip (20 moves)',
    description: 'Deepest distance-20 position: all 12 edges flipped',
    faceletString: 'UBULURUFURURFRBRDRFUFLFRFDFDFDLDRDBDLULBLFLDLBUBRBLBDB',
  },
  {
    id: 'cube-in-cube',
    name: 'Cube in a Cube',
    description: 'Aesthetic 2x2 nested pattern inside 3x3',
    faceletString: 'FFFFUUFUURRURRUUUURFFRFFRRRBBBDDBDDBDDDLLDLLDLLLLBBLBB',
  },
];

/**
 * Convert 6 captured faces (ordered U, L, F, R, B, D, 9 stickers each)
 * to standard 54-char Kociemba notation (U, R, F, D, L, B)
 */
export function capturedFacesToKociemba(faces: FaceCode[][]): string {
  // faces:
  // 0: U
  // 1: L
  // 2: F
  // 3: R
  // 4: B
  // 5: D
  const u = faces[0].join('');
  const l = faces[1].join('');
  const f = faces[2].join('');
  const r = faces[3].join('');
  const b = faces[4].join('');
  const d = faces[5].join('');

  // Kociemba sequence: U, R, F, D, L, B
  return `${u}${r}${f}${d}${l}${b}`;
}

/**
 * Convert standard 54-char Kociemba notation to 6 faces (U, L, F, R, B, D)
 */
export function kociembaToCapturedFaces(kociemba: string): FaceCode[][] {
  const chars = (kociemba.length === 54 ? kociemba : SOLVED_KOCIEMBA).split('') as FaceCode[];
  const u = chars.slice(0, 9);
  const r = chars.slice(9, 18);
  const f = chars.slice(18, 27);
  const d = chars.slice(27, 36);
  const l = chars.slice(36, 45);
  const b = chars.slice(45, 54);

  // Return in capture order: U, L, F, R, B, D
  return [u, l, f, r, b, d];
}

/**
 * Helper to simulate a single move on a 54-char Kociemba state string in TS.
 * Used for instant step preview and jump-to-step state reconstruction.
 */
export function applyMoveToFaceletString(state: string, move: string): string {
  const arr = state.split('');

  // 9 stickers per face indices:
  // U: 0..8, R: 9..17, F: 18..26, D: 27..35, L: 36..44, B: 45..53
  const rotateFaceCW = (base: number) => {
    const tmp = [
      arr[base + 0], arr[base + 1], arr[base + 2],
      arr[base + 3], arr[base + 4], arr[base + 5],
      arr[base + 6], arr[base + 7], arr[base + 8],
    ];
    arr[base + 0] = tmp[6];
    arr[base + 1] = tmp[3];
    arr[base + 2] = tmp[0];
    arr[base + 3] = tmp[7];
    arr[base + 4] = tmp[4];
    arr[base + 5] = tmp[1];
    arr[base + 6] = tmp[8];
    arr[base + 7] = tmp[5];
    arr[base + 8] = tmp[2];
  };

  const rotateFaceCCW = (base: number) => {
    rotateFaceCW(base);
    rotateFaceCW(base);
    rotateFaceCW(base);
  };

  const rotateFace180 = (base: number) => {
    rotateFaceCW(base);
    rotateFaceCW(base);
  };

  const cycle4 = (i1: number, i2: number, i3: number, i4: number) => {
    const tmp = arr[i4];
    arr[i4] = arr[i3];
    arr[i3] = arr[i2];
    arr[i2] = arr[i1];
    arr[i1] = tmp;
  };

  const baseMove = move.replace(/[0-9']/g, '');
  const isPrime = move.includes('\'') || move.endsWith('3');
  const isDouble = move.includes('2');
  const turns = isDouble ? 2 : isPrime ? 3 : 1;

  for (let t = 0; t < turns; t++) {
    switch (baseMove) {
      case 'U': {
        rotateFaceCW(0);
        // Adjacent strip: B[0,1,2] -> R[0,1,2] -> F[0,1,2] -> L[0,1,2]
        cycle4(45, 9, 18, 36);
        cycle4(46, 10, 19, 37);
        cycle4(47, 11, 20, 38);
        break;
      }
      case 'D': {
        rotateFaceCW(27);
        // Adjacent strip: F[6,7,8] -> R[6,7,8] -> B[6,7,8] -> L[6,7,8]
        cycle4(24, 15, 51, 42);
        cycle4(25, 16, 52, 43);
        cycle4(26, 17, 53, 44);
        break;
      }
      case 'R': {
        rotateFaceCW(9);
        // Adjacent strip: U[2,5,8] -> B[6,3,0] -> D[2,5,8] -> F[2,5,8]
        cycle4(2, 51, 29, 20);
        cycle4(5, 48, 32, 23);
        cycle4(8, 45, 35, 26);
        break;
      }
      case 'L': {
        rotateFaceCW(36);
        // Adjacent strip: U[0,3,6] -> F[0,3,6] -> D[0,3,6] -> B[8,5,2]
        cycle4(0, 18, 27, 53);
        cycle4(3, 21, 30, 50);
        cycle4(6, 24, 33, 47);
        break;
      }
      case 'F': {
        rotateFaceCW(18);
        // Adjacent strip: U[6,7,8] -> R[0,3,6] -> D[2,1,0] -> L[8,5,2]
        cycle4(6, 9, 29, 44);
        cycle4(7, 12, 28, 41);
        cycle4(8, 15, 27, 38);
        break;
      }
      case 'B': {
        rotateFaceCW(45);
        // Adjacent strip: U[2,1,0] -> L[0,3,6] -> D[6,7,8] -> R[8,5,2]
        cycle4(2, 36, 33, 17);
        cycle4(1, 39, 34, 14);
        cycle4(0, 42, 35, 11);
        break;
      }
    }
  }

  return arr.join('');
}

