'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Header, { AppTab } from '@/components/Header';
import CaptureView from '@/components/CaptureView';
import CubeNetView from '@/components/CubeNetView';
import CubePlayer3D from '@/components/CubePlayer3D';
import SolutionTimeline from '@/components/SolutionTimeline';
import { getWasmCore, SolveResult, ParityCheckResult } from '@/lib/wasm';
import { SOLVED_KOCIEMBA, DEMO_PRESETS } from '@/lib/cube';
import { Loader2, Play, Sparkles, Shuffle, RotateCcw, AlertTriangle } from 'lucide-react';

export default function Home() {
  const [activeTab, setActiveTab] = useState<AppTab>('capture');
  const [isWasmReady, setIsWasmReady] = useState(false);
  const [faceletString, setFaceletString] = useState<string>(DEMO_PRESETS[1].faceletString); // Default to a clean scramble for immediate testability
  const [parityResult, setParityResult] = useState<ParityCheckResult | null>(null);

  // Solver states
  const [solveResult, setSolveResult] = useState<SolveResult | null>(null);
  const [isSolving, setIsSolving] = useState(false);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [speed, setSpeed] = useState(1);

  // Pre-load WASM Core and initialize solver tables
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const wasm = await getWasmCore();
        if (mounted) {
          setIsWasmReady(true);
          // Initial parity check
          const res = wasm.verify_cube(faceletString);
          setParityResult(res);

          // Pre-solve initial state
          if (res.is_valid) {
            const sol = wasm.solve_cube(faceletString);
            setSolveResult(sol);
          }
        }
      } catch (err) {
        console.error('WASM initialization error:', err);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Solve cube handler
  const executeSolve = useCallback(async (stateToSolve: string) => {
    setIsSolving(true);
    try {
      const wasm = await getWasmCore();
      const parity = wasm.verify_cube(stateToSolve);
      setParityResult(parity);

      if (!parity.is_valid) {
        setActiveTab('net');
        setIsSolving(false);
        return;
      }

      const res = wasm.solve_cube(stateToSolve);
      setSolveResult(res);
      setActiveStepIndex(0);
      setActiveTab('solver');
    } catch (err) {
      console.error('Solve error:', err);
    } finally {
      setIsSolving(false);
    }
  }, []);

  // Handle capture complete from Camera / Upload Vision
  const handleCaptureComplete = (capturedFaceletString: string, isValid: boolean) => {
    setFaceletString(capturedFaceletString);
    if (isValid) {
      // Direct transition to 3D solution
      executeSolve(capturedFaceletString);
    } else {
      // Transition to 2D net review to correct pieces
      setActiveTab('net');
    }
  };

  // State changes from 2D Net editor
  const handleNetStateChange = (newFaceletString: string) => {
    setFaceletString(newFaceletString);
    if (isWasmReady) {
      getWasmCore().then((wasm) => {
        const parity = wasm.verify_cube(newFaceletString);
        setParityResult(parity);
        if (parity.is_valid) {
          const res = wasm.solve_cube(newFaceletString);
          setSolveResult(res);
          setActiveStepIndex(0);
        }
      });
    }
  };

  return (
    <div className="min-h-screen bg-black text-neutral-100 flex flex-col font-sans selection:bg-neutral-800 selection:text-white">
      {/* Top Stark Minimal Header */}
      <Header
        activeTab={activeTab}
        onTabChange={setActiveTab}
        isWasmReady={isWasmReady}
        isValid={parityResult?.is_valid ?? false}
      />

      {/* Main Single-Page View Container with zero layout shift */}
      <main className="flex-1 flex flex-col w-full max-w-7xl mx-auto overflow-hidden">
        {activeTab === 'capture' && (
          <div className="flex-1 flex items-center justify-center p-2 sm:p-4">
            <CaptureView
              onCaptureComplete={handleCaptureComplete}
              onManualModeRequest={() => setActiveTab('net')}
            />
          </div>
        )}

        {activeTab === 'net' && (
          <div className="flex-1 flex flex-col items-center justify-center p-2 sm:p-4 overflow-y-auto">
            <CubeNetView
              currentFaceletString={faceletString}
              onStateChange={handleNetStateChange}
              onSolveRequest={() => executeSolve(faceletString)}
            />
          </div>
        )}

        {activeTab === 'solver' && (
          <div className="flex-1 flex flex-col w-full h-[calc(100vh-56px)]">
            {/* 3D Visualizer Canvas */}
            <div className="flex-1 relative w-full overflow-hidden bg-black">
              {solveResult && solveResult.moves ? (
                <CubePlayer3D
                  initialFaceletString={faceletString}
                  moves={solveResult.moves}
                  activeStepIndex={activeStepIndex}
                  onStepChange={setActiveStepIndex}
                  speed={speed}
                  onSpeedChange={setSpeed}
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-3">
                  <span className="font-mono text-xs text-neutral-500">
                    {isSolving ? 'Solving cube with Kociemba Two-Phase in WASM...' : 'No solution computed yet.'}
                  </span>
                  <button
                    onClick={() => executeSolve(faceletString)}
                    className="flex items-center gap-2 px-4 py-2 rounded bg-neutral-100 text-neutral-950 font-mono text-xs font-bold"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Run Two-Phase Solver</span>
                  </button>
                </div>
              )}
            </div>

            {/* Horizontal Timeline Chips at Bottom */}
            {solveResult && solveResult.moves && (
              <SolutionTimeline
                moves={solveResult.moves}
                activeStepIndex={activeStepIndex}
                onSelectStep={setActiveStepIndex}
                solveTimeMs={solveResult.solve_time_ms}
                notationSequence={solveResult.notation_sequence}
              />
            )}
          </div>
        )}
      </main>
    </div>
  );
}
