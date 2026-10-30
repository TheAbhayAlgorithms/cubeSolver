'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { getWasmCore, ParityCheckResult } from '@/lib/wasm';
import {
  FaceCode,
  COLOR_MAP,
  COLOR_NAMES,
  FACES_GUIDE,
  SOLVED_KOCIEMBA,
  DEMO_PRESETS,
  capturedFacesToKociemba,
  kociembaToCapturedFaces,
} from '@/lib/cube';
import { AlertTriangle, CheckCircle2, RotateCcw, Shuffle, Sparkles, Play } from 'lucide-react';

interface CubeNetViewProps {
  currentFaceletString: string;
  onStateChange: (newFaceletString: string) => void;
  onSolveRequest: () => void;
}

export default function CubeNetView({
  currentFaceletString,
  onStateChange,
  onSolveRequest,
}: CubeNetViewProps) {
  // 6 faces: 0: U, 1: L, 2: F, 3: R, 4: B, 5: D
  const [faces, setFaces] = useState<FaceCode[][]>(() => kociembaToCapturedFaces(currentFaceletString));
  const [selectedColor, setSelectedColor] = useState<FaceCode>('U');
  const [parityResult, setParityResult] = useState<ParityCheckResult | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);

  // Sync state if external prop changes
  useEffect(() => {
    setFaces(kociembaToCapturedFaces(currentFaceletString));
  }, [currentFaceletString]);

  // Run Rust Parity Checker
  const checkParity = useCallback(async (kociemba: string) => {
    setIsVerifying(true);
    try {
      const wasm = await getWasmCore();
      const res = wasm.verify_cube(kociemba);
      setParityResult(res);
    } catch (err) {
      console.error('Parity check failed:', err);
    } finally {
      setIsVerifying(false);
    }
  }, []);

  // Run parity check whenever faces change
  useEffect(() => {
    const kociemba = capturedFacesToKociemba(faces);
    checkParity(kociemba);
  }, [faces, checkParity]);

  // Paint a sticker
  const handleStickerClick = (faceIdx: number, stickerIdx: number) => {
    // If it's a center sticker (index 4), it determines the face orientation, but let user change if desired
    const newFaces = faces.map((f, fi) =>
      fi === faceIdx
        ? f.map((c, si) => (si === stickerIdx ? selectedColor : c))
        : [...f]
    );

    setFaces(newFaces);
    const newKociemba = capturedFacesToKociemba(newFaces);
    onStateChange(newKociemba);
  };

  // Reset to Solved state
  const handleReset = () => {
    const solvedFaces = kociembaToCapturedFaces(SOLVED_KOCIEMBA);
    setFaces(solvedFaces);
    onStateChange(SOLVED_KOCIEMBA);
  };

  // Generate Scramble via WASM
  const handleScramble = async () => {
    try {
      const wasm = await getWasmCore();
      const scrambleRes = wasm.generate_scramble(20, Date.now());
      if (scrambleRes && scrambleRes.facelet_string) {
        const newFaces = kociembaToCapturedFaces(scrambleRes.facelet_string);
        setFaces(newFaces);
        onStateChange(scrambleRes.facelet_string);
      }
    } catch (e) {
      console.error('Scramble error:', e);
    }
  };

  // Load a demo preset
  const handleLoadPreset = (presetKociemba: string) => {
    const newFaces = kociembaToCapturedFaces(presetKociemba);
    setFaces(newFaces);
    onStateChange(presetKociemba);
  };

  const colorPalette: FaceCode[] = ['U', 'L', 'F', 'R', 'B', 'D'];

  // Helper to render one 3x3 face
  const renderFace = (faceIdx: number, label: string) => {
    const stickers = faces[faceIdx] || Array(9).fill('U');

    return (
      <div className="flex flex-col items-center">
        <span className="text-[10px] font-mono text-neutral-400 mb-1 tracking-wider uppercase">
          {label}
        </span>
        <div className="grid grid-cols-3 gap-0.5 p-1 bg-neutral-900 border border-neutral-800 rounded">
          {stickers.map((colorCode, idx) => {
            const isCenter = idx === 4;
            const hex = COLOR_MAP[colorCode] || '#444';

            return (
              <button
                key={idx}
                type="button"
                onClick={() => handleStickerClick(faceIdx, idx)}
                title={`Face ${label}, Sticker #${idx + 1}: ${COLOR_NAMES[colorCode]} (Click to paint)`}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-sm transition-transform active:scale-95 flex items-center justify-center relative border border-black/40 hover:brightness-110 shadow-sm"
                style={{ backgroundColor: hex }}
              >
                {isCenter && (
                  <span className="w-1.5 h-1.5 rounded-full bg-black/60 pointer-events-none" />
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="w-full flex flex-col items-center gap-6 p-4 sm:p-6 bg-black text-neutral-100">
      {/* Top Banner: Verification Status */}
      <div className="w-full max-w-2xl">
        {parityResult ? (
          parityResult.is_valid ? (
            <div className="flex items-center justify-between p-3 rounded border border-neutral-700 bg-neutral-950">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="font-mono text-xs font-medium text-neutral-200">
                  State integrity verified (0 parity errors)
                </span>
              </div>
              <button
                onClick={onSolveRequest}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-neutral-100 text-neutral-950 hover:bg-white font-mono text-xs font-bold transition shadow-sm"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>SOLVE CUBE</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5 p-3 rounded border border-neutral-700 bg-neutral-950">
              <div className="flex items-start gap-2 text-rose-400">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="flex flex-col gap-0.5">
                  <span className="font-mono text-xs font-semibold">
                    {parityResult.error_code || 'INVALID STATE'}
                  </span>
                  <span className="text-xs text-neutral-300 font-sans">
                    {parityResult.error_message || 'The current sticker configuration does not represent a physically solvable cube.'}
                  </span>
                </div>
              </div>
              {parityResult.conflicting_piece && (
                <div className="text-[11px] font-mono text-neutral-400 pl-6">
                  Conflicting target: <span className="text-neutral-200 font-semibold">{parityResult.conflicting_piece}</span>
                </div>
              )}
            </div>
          )
        ) : (
          <div className="p-3 rounded border border-neutral-800 bg-neutral-950 text-xs font-mono text-neutral-400">
            Validating state in WASM...
          </div>
        )}
      </div>

      {/* Color Counts Bar */}
      {parityResult && parityResult.counts && (
        <div className="w-full max-w-2xl flex items-center justify-center gap-2 flex-wrap">
          {(['U', 'R', 'F', 'D', 'L', 'B'] as FaceCode[]).map((code, idx) => {
            const count = parityResult.counts[idx];
            const isInvalid = count !== 9;

            return (
              <div
                key={code}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded border font-mono text-xs ${
                  isInvalid
                    ? 'border-rose-500/80 bg-rose-950/30 text-rose-300'
                    : 'border-neutral-800 bg-neutral-950 text-neutral-400'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full border border-black/40"
                  style={{ backgroundColor: COLOR_MAP[code] }}
                />
                <span>{COLOR_NAMES[code]}:</span>
                <strong className={isInvalid ? 'text-rose-200' : 'text-neutral-200'}>
                  {count}
                </strong>
                <span className="text-[10px] opacity-60">/9</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Active Color Brush Selector */}
      <div className="flex flex-col items-center gap-2">
        <span className="text-[11px] font-mono text-neutral-400">
          SELECT BRUSH COLOR TO OVERRIDE FACELETS:
        </span>
        <div className="flex items-center gap-2 bg-neutral-950 border border-neutral-800 p-1.5 rounded-md">
          {colorPalette.map((code) => {
            const isSelected = selectedColor === code;
            return (
              <button
                key={code}
                type="button"
                onClick={() => setSelectedColor(code)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded transition ${
                  isSelected
                    ? 'bg-neutral-800 ring-1 ring-neutral-400 text-neutral-100 font-semibold'
                    : 'hover:bg-neutral-900 text-neutral-400 hover:text-neutral-200'
                }`}
              >
                <span
                  className="w-3 h-3 rounded-full border border-black/40 shadow-xs"
                  style={{ backgroundColor: COLOR_MAP[code] }}
                />
                <span className="text-xs font-mono">{COLOR_NAMES[code]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2D Cube Net Layout */}
      <div className="flex flex-col items-center">
        {/* Row 1: Up Face */}
        <div className="mb-2">
          {renderFace(0, 'U (White)')}
        </div>

        {/* Row 2: Left, Front, Right, Back Faces */}
        <div className="grid grid-cols-4 gap-2 mb-2">
          {renderFace(1, 'L (Orange)')}
          {renderFace(2, 'F (Green)')}
          {renderFace(3, 'R (Red)')}
          {renderFace(4, 'B (Blue)')}
        </div>

        {/* Row 3: Down Face */}
        <div>
          {renderFace(5, 'D (Yellow)')}
        </div>
      </div>

      {/* Actions and Demo Presets */}
      <div className="w-full max-w-2xl border-t border-neutral-800/80 pt-4 flex flex-col gap-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <button
              onClick={handleReset}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-neutral-800 hover:border-neutral-700 bg-neutral-950 text-neutral-300 hover:text-neutral-100 text-xs font-mono transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Solved</span>
            </button>

            <button
              onClick={handleScramble}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-neutral-800 hover:border-neutral-700 bg-neutral-950 text-neutral-300 hover:text-neutral-100 text-xs font-mono transition"
            >
              <Shuffle className="w-3.5 h-3.5" />
              <span>WASM Scramble</span>
            </button>
          </div>

          {/* Quick Preset Selector */}
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-mono text-neutral-400">Presets:</span>
            {DEMO_PRESETS.map((p) => (
              <button
                key={p.id}
                onClick={() => handleLoadPreset(p.faceletString)}
                title={p.description}
                className="px-2 py-1 rounded border border-neutral-800 hover:border-neutral-700 bg-neutral-950 text-neutral-400 hover:text-neutral-200 text-[11px] font-mono transition"
              >
                {p.name.split(' ')[0]}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

