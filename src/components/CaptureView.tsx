'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { getWasmCore, ColorSample } from '@/lib/wasm';
import { FACES_GUIDE, COLOR_MAP, COLOR_NAMES, FaceCode, DEMO_PRESETS } from '@/lib/cube';
import {
  Camera,
  Upload,
  RefreshCw,
  Check,
  ChevronRight,
  ChevronLeft,
  Sparkles,
  AlertCircle,
  Eye,
  Sliders,
} from 'lucide-react';

interface CaptureViewProps {
  onCaptureComplete: (faceletString: string, isValid: boolean) => void;
  onManualModeRequest: () => void;
}

export default function CaptureView({
  onCaptureComplete,
  onManualModeRequest,
}: CaptureViewProps) {
  // Capture mode: 'camera' | 'upload'
  const [mode, setMode] = useState<'camera' | 'upload'>('camera');
  const [currentFaceIndex, setCurrentFaceIndex] = useState<number>(0);
  const [autoAdvance, setAutoAdvance] = useState<boolean>(true);
  const [isCapturing, setIsCapturing] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Store captured 9 sticker samples for each of the 6 faces
  // Face 0: U, Face 1: L, Face 2: F, Face 3: R, Face 4: B, Face 5: D
  const [capturedFaceSamples, setCapturedFaceSamples] = useState<(ColorSample[] | null)[]>([
    null, null, null, null, null, null,
  ]);
  const [capturedThumbnails, setCapturedThumbnails] = useState<(string | null)[]>([
    null, null, null, null, null, null,
  ]);

  const [processingStatus, setProcessingStatus] = useState<string | null>(null);

  // Video and Canvas refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const currentFace = FACES_GUIDE[currentFaceIndex];

  // Start Camera
  const startCamera = useCallback(async () => {
    setCameraError(null);
    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'environment',
          width: { ideal: 640 },
          height: { ideal: 640 },
        },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch (err: any) {
      console.warn('Camera stream error:', err);
      setCameraError(
        err.name === 'NotAllowedError'
          ? 'Camera permission denied. Switch to image upload or preset below.'
          : 'Camera unavailable on this device. Switch to image upload or preset below.'
      );
      setMode('upload');
    }
  }, []);

  // Stop Camera
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (mode === 'camera') {
      startCamera();
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [mode, startCamera, stopCamera]);

  // Capture current video frame and sample stickers via WASM
  const captureCurrentFace = async () => {
    if (!videoRef.current) return;
    setIsCapturing(true);

    try {
      const video = videoRef.current;
      const size = Math.min(video.videoWidth || 480, video.videoHeight || 480);
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Crop center square
      const sx = (video.videoWidth - size) / 2;
      const sy = (video.videoHeight - size) / 2;
      ctx.drawImage(video, sx, sy, size, size, 0, 0, size, size);

      const thumbnail = canvas.toDataURL('image/jpeg', 0.85);
      const imageData = ctx.getImageData(0, 0, size, size);

      // Call Rust WASM to sample central 40% of 9 stickers
      const wasm = await getWasmCore();
      const rawRgba = new Uint8Array(imageData.data.buffer);
      const samples = wasm.sample_face_stickers(rawRgba, size, size);

      // Update state
      const nextSamples = [...capturedFaceSamples];
      nextSamples[currentFaceIndex] = samples;
      setCapturedFaceSamples(nextSamples);

      const nextThumbs = [...capturedThumbnails];
      nextThumbs[currentFaceIndex] = thumbnail;
      setCapturedThumbnails(nextThumbs);

      // Check if all 6 faces captured
      const allDone = nextSamples.every((s) => s !== null && s.length === 9);

      if (allDone) {
        processAllFaces(nextSamples as ColorSample[][]);
      } else if (autoAdvance && currentFaceIndex < 5) {
        setTimeout(() => {
          setCurrentFaceIndex((prev) => prev + 1);
        }, 400);
      }
    } catch (err) {
      console.error('Frame capture error:', err);
    } finally {
      setIsCapturing(false);
    }
  };

  // Run K-Means Clustering across all 54 samples via WASM
  const processAllFaces = async (allSamples: ColorSample[][]) => {
    setProcessingStatus('Running CIE-Lab K-Means clustering (K=6) in WASM...');
    try {
      const wasm = await getWasmCore();

      // Flatten 54 samples into [r0, g0, b0, r1, g1, b1, ...]
      const raw54: number[] = [];
      for (let f = 0; f < 6; f++) {
        for (let s = 0; s < 9; s++) {
          const sample = allSamples[f][s];
          raw54.push(sample.r, sample.g, sample.b);
        }
      }

      const clusterResult = wasm.cluster_cube_faces(raw54);
      const faceletString = clusterResult.facelet_string;

      // Validate parity
      const parity = wasm.verify_cube(faceletString);
      setProcessingStatus(null);
      onCaptureComplete(faceletString, parity.is_valid);
    } catch (err: any) {
      console.error('WASM Vision processing error:', err);
      setProcessingStatus('Vision clustering error: ' + err.message);
    }
  };

  // Handle uploaded image for a face slot
  const handleFileUpload = async (faceIdx: number, file: File) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      const img = new Image();
      img.onload = async () => {
        const size = Math.min(img.width, img.height);
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const sx = (img.width - size) / 2;
        const sy = (img.height - size) / 2;
        ctx.drawImage(img, sx, sy, size, size, 0, 0, size, size);

        const thumbnail = canvas.toDataURL('image/jpeg', 0.85);
        const imageData = ctx.getImageData(0, 0, size, size);

        const wasm = await getWasmCore();
        const rawRgba = new Uint8Array(imageData.data.buffer);
        const samples = wasm.sample_face_stickers(rawRgba, size, size);

        const nextSamples = [...capturedFaceSamples];
        nextSamples[faceIdx] = samples;
        setCapturedFaceSamples(nextSamples);

        const nextThumbs = [...capturedThumbnails];
        nextThumbs[faceIdx] = thumbnail;
        setCapturedThumbnails(nextThumbs);

        if (nextSamples.every((s) => s !== null && s.length === 9)) {
          processAllFaces(nextSamples as ColorSample[][]);
        }
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  // Quick Demo Simulator (loads pre-sampled face colors for immediate testing)
  const handleLoadDemoCapture = (presetKociemba: string) => {
    const { kociembaToCapturedFaces } = require('@/lib/cube');
    const faces = kociembaToCapturedFaces(presetKociemba);

    // Generate mock ColorSamples from authentic face colors
    const mockSamples: ColorSample[][] = faces.map((f: FaceCode[]) => {
      return f.map((c: FaceCode) => {
        const hex = COLOR_MAP[c];
        const r = parseInt(hex.slice(1, 3), 16);
        const g = parseInt(hex.slice(3, 5), 16);
        const b = parseInt(hex.slice(5, 7), 16);
        return { r, g, b, l: 50, a: 0, b_lab: 0, hex };
      });
    });

    setCapturedFaceSamples(mockSamples);
    processAllFaces(mockSamples);
  };

  const completedCount = capturedFaceSamples.filter((s) => s !== null).length;

  return (
    <div className="w-full flex flex-col items-center justify-between p-4 sm:p-6 bg-black text-neutral-100 min-h-[520px]">
      {/* Top Header & Sequential Guide */}
      <div className="w-full max-w-xl flex flex-col gap-2">
        <div className="flex items-center justify-between border-b border-neutral-800 pb-2.5">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-neutral-400 uppercase tracking-wider">
              {mode === 'camera' ? 'Camera Vision' : 'Image Upload'}
            </span>
            <span className="text-neutral-600">/</span>
            <span className="font-mono text-xs font-semibold text-neutral-100">
              Face {currentFaceIndex + 1} of 6: {currentFace.name} ({currentFace.colorName})
            </span>
          </div>

          {/* Mode Switcher */}
          <div className="flex items-center gap-1 bg-neutral-950 border border-neutral-800 p-0.5 rounded">
            <button
              onClick={() => setMode('camera')}
              className={`p-1 rounded text-xs font-mono flex items-center gap-1 transition ${
                mode === 'camera'
                  ? 'bg-neutral-800 text-neutral-100'
                  : 'text-neutral-500 hover:text-neutral-300'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Camera</span>
            </button>
            <button
              onClick={() => setMode('upload')}
              className={`p-1 rounded text-xs font-mono flex items-center gap-1 transition ${
                mode === 'upload'
                  ? 'bg-neutral-800 text-neutral-100'
                  : 'text-neutral-500 hover:text-neutral-300'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Upload</span>
            </button>
          </div>
        </div>

        {/* Orientation instruction */}
        <p className="text-xs text-neutral-400 font-sans tracking-tight">
          {currentFace.instruction}
        </p>

        {/* 6 Step Progress Dots */}
        <div className="grid grid-cols-6 gap-1.5 py-1">
          {FACES_GUIDE.map((fg, idx) => {
            const isDone = capturedFaceSamples[idx] !== null;
            const isCurrent = idx === currentFaceIndex;

            return (
              <button
                key={fg.code}
                onClick={() => setCurrentFaceIndex(idx)}
                className={`flex flex-col items-center gap-1 py-1 px-1.5 rounded border transition text-left ${
                  isCurrent
                    ? 'border-neutral-100 bg-neutral-900 text-neutral-100'
                    : isDone
                    ? 'border-neutral-700 bg-neutral-950 text-neutral-300'
                    : 'border-neutral-800/80 bg-neutral-950/60 text-neutral-500'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="font-mono text-[10px] font-bold">{fg.code}</span>
                  {isDone && <Check className="w-2.5 h-2.5 text-emerald-400" />}
                </div>
                <div
                  className="w-full h-1 rounded-full opacity-80"
                  style={{ backgroundColor: fg.hex }}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* Main View Area: Camera or Upload Grid */}
      <div className="w-full max-w-xl my-4 flex flex-col items-center justify-center">
        {mode === 'camera' ? (
          <div className="relative w-72 h-72 sm:w-80 sm:h-80 bg-neutral-950 border border-neutral-800 rounded-md overflow-hidden shadow-2xl flex items-center justify-center">
            {/* Live Video Feed */}
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="absolute inset-0 w-full h-full object-cover"
            />

            {/* Ultra-thin 3x3 Viewfinder Grid Overlay */}
            <div className="absolute inset-0 pointer-events-none p-6">
              <div className="w-full h-full border border-white/50 rounded-sm grid grid-cols-3 grid-rows-3 relative">
                {/* 9 cells with central 40% sampling boxes */}
                {Array(9)
                  .fill(0)
                  .map((_, i) => (
                    <div
                      key={i}
                      className="border border-white/20 flex items-center justify-center relative"
                    >
                      {/* Central 40% sampling indicator box */}
                      <div className="w-[40%] h-[40%] border border-white/40 border-dashed rounded-xs pointer-events-none" />
                      {/* Fixed center badge */}
                      {i === 4 && (
                        <span className="absolute bottom-1 right-1 text-[9px] font-mono px-1 rounded bg-black/70 text-white font-bold">
                          {currentFace.code}
                        </span>
                      )}
                    </div>
                  ))}
              </div>
            </div>

            {/* Shutter flash effect */}
            {isCapturing && (
              <div className="absolute inset-0 bg-white/40 animate-pulse pointer-events-none" />
            )}

            {cameraError && (
              <div className="absolute inset-0 bg-black/90 p-4 flex flex-col items-center justify-center text-center gap-2">
                <AlertCircle className="w-6 h-6 text-rose-400" />
                <span className="text-xs font-mono text-neutral-300">{cameraError}</span>
                <button
                  onClick={() => setMode('upload')}
                  className="mt-2 px-3 py-1.5 rounded border border-neutral-700 bg-neutral-900 text-xs font-mono text-neutral-200 hover:text-white"
                >
                  Use 6-Slot Upload Instead
                </button>
              </div>
            )}
          </div>
        ) : (
          /* 6-Slot Upload Zone */
          <div className="w-full grid grid-cols-3 sm:grid-cols-6 gap-2">
            {FACES_GUIDE.map((fg, idx) => {
              const sample = capturedFaceSamples[idx];
              const thumb = capturedThumbnails[idx];

              return (
                <div
                  key={fg.code}
                  className="flex flex-col items-center gap-1.5 p-2 rounded border border-neutral-800 bg-neutral-950 relative"
                >
                  <span className="font-mono text-xs font-semibold text-neutral-300">
                    {fg.code} ({fg.colorName})
                  </span>

                  {thumb ? (
                    <div className="w-16 h-16 rounded overflow-hidden relative border border-neutral-700">
                      <img src={thumb} alt={`Face ${fg.code}`} className="w-full h-full object-cover" />
                      <div className="absolute top-0.5 right-0.5 bg-black/70 p-0.5 rounded">
                        <Check className="w-3 h-3 text-emerald-400" />
                      </div>
                    </div>
                  ) : (
                    <label className="w-16 h-16 rounded border border-dashed border-neutral-700 hover:border-neutral-500 bg-neutral-900 flex flex-col items-center justify-center cursor-pointer transition">
                      <Upload className="w-4 h-4 text-neutral-400" />
                      <span className="text-[9px] font-mono text-neutral-500 mt-1">Upload</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleFileUpload(idx, file);
                        }}
                      />
                    </label>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Camera Controls & Shutter */}
      {mode === 'camera' && (
        <div className="w-full max-w-xl flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setCurrentFaceIndex((prev) => Math.max(0, prev - 1))}
              disabled={currentFaceIndex === 0}
              className="p-2 rounded border border-neutral-800 hover:border-neutral-700 disabled:opacity-30 disabled:pointer-events-none text-neutral-400 hover:text-neutral-100 transition"
              title="Previous Face"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            {/* Auto Advance Toggle */}
            <label className="flex items-center gap-1.5 cursor-pointer text-xs font-mono text-neutral-400 hover:text-neutral-200 select-none">
              <input
                type="checkbox"
                checked={autoAdvance}
                onChange={(e) => setAutoAdvance(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-neutral-700 bg-neutral-900 text-neutral-100 accent-neutral-100"
              />
              <span>Auto-advance</span>
            </label>
          </div>

          {/* Subtle Minimalist Shutter Button */}
          <button
            onClick={captureCurrentFace}
            disabled={isCapturing}
            className="group flex items-center gap-2 px-6 py-2.5 rounded-full bg-neutral-100 text-neutral-950 hover:bg-white active:scale-95 transition font-mono font-bold text-xs shadow-md"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-neutral-950 group-hover:scale-110 transition-transform" />
            <span>CAPTURE FACE {currentFace.code}</span>
          </button>

          <button
            onClick={() => setCurrentFaceIndex((prev) => Math.min(5, prev + 1))}
            disabled={currentFaceIndex === 5}
            className="p-2 rounded border border-neutral-800 hover:border-neutral-700 disabled:opacity-30 disabled:pointer-events-none text-neutral-400 hover:text-neutral-100 transition"
            title="Next Face"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Processing Status Banner */}
      {processingStatus && (
        <div className="w-full max-w-xl p-2.5 rounded border border-neutral-700 bg-neutral-950 font-mono text-xs text-neutral-300 text-center animate-pulse">
          {processingStatus}
        </div>
      )}

      {/* Bottom Presets & Manual Net Switcher */}
      <div className="w-full max-w-xl border-t border-neutral-800/80 pt-3.5 flex items-center justify-between flex-wrap gap-2 text-xs font-mono">
        <button
          onClick={onManualModeRequest}
          className="flex items-center gap-1.5 text-neutral-400 hover:text-neutral-100 transition"
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>Manual 2D Net Editor</span>
        </button>

        {/* 1-Click Test Presets */}
        <div className="flex items-center gap-1.5 text-neutral-400">
          <span>Test Preset:</span>
          {DEMO_PRESETS.slice(0, 2).map((p) => (
            <button
              key={p.id}
              onClick={() => handleLoadDemoCapture(p.faceletString)}
              className="px-2 py-0.5 rounded border border-neutral-800 hover:border-neutral-700 bg-neutral-950 text-neutral-400 hover:text-neutral-200 transition text-[11px]"
            >
              {p.name.split(' ')[0]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

