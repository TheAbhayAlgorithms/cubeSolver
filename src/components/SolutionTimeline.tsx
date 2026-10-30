'use client';

import React, { useEffect, useRef } from 'react';
import { MoveStep } from '@/lib/wasm';
import { Check, Copy, Zap, Clock } from 'lucide-react';

interface SolutionTimelineProps {
  moves: MoveStep[];
  activeStepIndex: number;
  onSelectStep: (stepIndex: number) => void;
  solveTimeMs: number;
  notationSequence: string;
}

export default function SolutionTimeline({
  moves,
  activeStepIndex,
  onSelectStep,
  solveTimeMs,
  notationSequence,
}: SolutionTimelineProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = React.useState(false);

  // Auto-scroll the active chip into view smoothly
  useEffect(() => {
    if (!scrollContainerRef.current) return;
    const container = scrollContainerRef.current;
    const activeChip = container.querySelector(`[data-step="${activeStepIndex}"]`) as HTMLElement;

    if (activeChip) {
      const containerWidth = container.clientWidth;
      const chipLeft = activeChip.offsetLeft;
      const chipWidth = activeChip.clientWidth;
      container.scrollTo({
        left: chipLeft - containerWidth / 2 + chipWidth / 2,
        behavior: 'smooth',
      });
    }
  }, [activeStepIndex]);

  const handleCopy = () => {
    navigator.clipboard.writeText(notationSequence);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!moves || moves.length === 0) {
    return (
      <div className="w-full bg-neutral-950 border-t border-neutral-800 p-4 text-center">
        <span className="font-mono text-xs text-neutral-500">No active solution</span>
      </div>
    );
  }

  return (
    <div className="w-full bg-neutral-950 border-t border-neutral-800 flex flex-col">
      {/* Metrics & Copy Bar */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-neutral-900 text-xs font-mono">
        <div className="flex items-center gap-4 text-neutral-400">
          <span className="flex items-center gap-1.5 text-neutral-300">
            <Zap className="w-3.5 h-3.5 text-neutral-200" />
            <strong className="text-neutral-100">{moves.length}</strong> moves
          </span>

          <span className="text-neutral-700">|</span>

          <span className="flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-neutral-500" />
            <span>{solveTimeMs.toFixed(2)} ms</span>
            <span className="text-[10px] text-neutral-400 bg-neutral-900 px-1 py-0.5 rounded">WASM</span>
          </span>
        </div>

        <button
          onClick={handleCopy}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded border border-neutral-800 hover:border-neutral-700 text-neutral-400 hover:text-neutral-100 transition text-[11px]"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copied' : 'Copy Formula'}</span>
        </button>
      </div>

      {/* Horizontal Step Timeline */}
      <div
        ref={scrollContainerRef}
        className="w-full overflow-x-auto py-3 px-4 flex items-center gap-2.5 no-scrollbar scroll-smooth"
      >
        {/* Step 0 / Initial */}
        <button
          data-step={0}
          onClick={() => onSelectStep(0)}
          className={`shrink-0 flex flex-col items-center justify-center px-3 py-2 rounded border transition text-left ${
            activeStepIndex === 0
              ? 'bg-neutral-100 text-neutral-950 border-white ring-1 ring-white/50 font-semibold'
              : 'bg-neutral-900/60 border-neutral-800/80 text-neutral-400 hover:text-neutral-200 hover:border-neutral-700'
          }`}
        >
          <span className="text-[10px] font-mono tracking-wider opacity-70">#0</span>
          <span className="text-sm font-mono font-bold">START</span>
          <span className="text-[10px] font-sans opacity-70">Scramble</span>
        </button>

        {/* Moves chips */}
        {moves.map((step, idx) => {
          const stepNumber = idx + 1;
          const isActive = activeStepIndex === stepNumber;
          const isPassed = activeStepIndex > stepNumber;

          return (
            <button
              key={idx}
              data-step={stepNumber}
              onClick={() => onSelectStep(stepNumber)}
              className={`shrink-0 min-w-[90px] flex flex-col items-center justify-center px-3 py-1.5 rounded border transition ${
                isActive
                  ? 'bg-neutral-100 text-neutral-950 border-white ring-1 ring-white/60 shadow-lg'
                  : isPassed
                  ? 'bg-neutral-900/40 border-neutral-800/50 text-neutral-400 hover:border-neutral-700 hover:text-neutral-300'
                  : 'bg-neutral-900/80 border-neutral-800 text-neutral-300 hover:border-neutral-700 hover:text-neutral-100'
              }`}
            >
              <div className="w-full flex items-center justify-between text-[10px] font-mono opacity-60">
                <span>#{stepNumber}</span>
                {isPassed && <Check className="w-2.5 h-2.5 text-neutral-500" />}
              </div>

              <span className={`text-base font-mono font-bold tracking-tight my-0.5 ${isActive ? 'text-neutral-950' : 'text-neutral-100'}`}>
                {step.notation}
              </span>

              <span className={`text-[10px] font-sans truncate max-w-[110px] ${isActive ? 'text-neutral-800 font-medium' : 'text-neutral-400'}`}>
                {step.name}
              </span>
            </button>
          );
        })}

        {/* Final Solved Flag */}
        <div className={`shrink-0 flex flex-col items-center justify-center px-3 py-2 rounded border ${
          activeStepIndex === moves.length
            ? 'bg-emerald-950/40 border-emerald-500/50 text-emerald-300'
            : 'bg-neutral-900/40 border-neutral-800/60 text-neutral-600'
        }`}>
          <span className="text-[10px] font-mono tracking-wider">END</span>
          <span className="text-xs font-mono font-bold flex items-center gap-1">
            <Check className="w-3 h-3" /> SOLVED
          </span>
        </div>
      </div>
    </div>
  );
}

