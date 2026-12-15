'use client';

import React from 'react';
import { Camera, Grid, Box, Cpu, Sparkles, CheckCircle2 } from 'lucide-react';

export type AppTab = 'capture' | 'net' | 'solver';

interface HeaderProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  isWasmReady: boolean;
  isValid: boolean;
}

export default function Header({
  activeTab,
  onTabChange,
  isWasmReady,
  isValid,
}: HeaderProps) {
  const tabs: { id: AppTab; label: string; icon: React.ReactNode }[] = [
    { id: 'capture', label: '1. Vision Capture', icon: <Camera className="w-3.5 h-3.5" /> },
    { id: 'net', label: '2. 2D Net & Parity', icon: <Grid className="w-3.5 h-3.5" /> },
    { id: 'solver', label: '3. 3D Solution', icon: <Box className="w-3.5 h-3.5" /> },
  ];

  return (
    <header className="w-full bg-black border-b border-neutral-800/90 sticky top-0 z-40 select-none">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
        {/* Brand & Engine Badge */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-bold tracking-tight text-neutral-100">
              AGY // CUBE
            </span>
            <span className="text-[10px] font-mono tracking-widest text-neutral-400 border border-neutral-800 px-1.5 py-0.5 rounded">
              NEXT.JS
            </span>
          </div>

          <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-mono text-neutral-400 pl-2 border-l border-neutral-800">
            <Cpu className="w-3 h-3 text-neutral-400" />
            <span>Kociemba Two-Phase Core</span>
          </div>
        </div>

        {/* Minimal Navigation Tabs */}
        <nav className="flex items-center gap-1 bg-neutral-950 p-1 rounded-md border border-neutral-800">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => onTabChange(tab.id)}
                className={`flex items-center gap-1.5 px-3 py-1 rounded text-xs font-mono transition ${
                  isActive
                    ? 'bg-neutral-100 text-neutral-950 font-semibold shadow-xs'
                    : 'text-neutral-400 hover:text-neutral-200 hover:bg-neutral-900/60'
                }`}
              >
                {tab.icon}
                <span className="hidden md:inline">{tab.label}</span>
                <span className="md:hidden">{tab.id.toUpperCase()}</span>
              </button>
            );
          })}
        </nav>

        {/* Engine Ready Indicator */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 font-mono text-[11px]">
            <span
              className={`w-2 h-2 rounded-full ${
                isWasmReady ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
              }`}
            />
            <span className="hidden lg:inline text-neutral-400">
              {isWasmReady ? 'Solver Ready' : 'Initializing...'}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}

