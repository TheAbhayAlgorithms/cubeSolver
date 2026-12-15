'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { MoveStep } from '@/lib/wasm';
import { COLOR_MAP, FaceCode, applyMoveToFaceletString } from '@/lib/cube';
import { Play, Pause, SkipBack, SkipForward, RotateCcw, Volume2, Eye } from 'lucide-react';

interface CubePlayer3DProps {
  initialFaceletString: string;
  moves: MoveStep[];
  activeStepIndex: number;
  onStepChange: (index: number) => void;
  speed: number;
  onSpeedChange: (speed: number) => void;
}

// 3D coordinates for the 6 cube faces:
// index 0: +X (Right)
// index 1: -X (Left)
// index 2: +Y (Up)
// index 3: -Y (Down)
// index 4: +Z (Front)
// index 5: -Z (Back)

interface CubieData {
  mesh: THREE.Mesh;
  gridPos: THREE.Vector3; // -1, 0, 1 for x, y, z
  materials: THREE.MeshStandardMaterial[];
}

export default function CubePlayer3D({
  initialFaceletString,
  moves,
  activeStepIndex,
  onStepChange,
  speed,
  onSpeedChange,
}: CubePlayer3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const isPlayingRef = useRef(false);
  const currentStepRef = useRef(activeStepIndex);
  const speedRef = useRef(speed);
  const movesRef = useRef(moves);
  const isAnimatingRef = useRef(false);
  const renderedStepRef = useRef<number>(activeStepIndex);
  const initialFaceletRef = useRef<string>(initialFaceletString);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    currentStepRef.current = activeStepIndex;
  }, [activeStepIndex]);

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  useEffect(() => {
    movesRef.current = moves;
  }, [moves]);

  useEffect(() => {
    initialFaceletRef.current = initialFaceletString;
  }, [initialFaceletString]);

  // Three.js instances
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cubeGroupRef = useRef<THREE.Group | null>(null);
  const cubiesRef = useRef<CubieData[]>([]);

  // Orbit camera state
  const orbitRef = useRef({
    isDragging: false,
    prevX: 0,
    prevY: 0,
    theta: Math.PI / 4 + 0.2, // horizontal angle
    phi: Math.PI / 3.2,       // elevation
    radius: 7.2,
    targetTheta: Math.PI / 4 + 0.2,
    targetPhi: Math.PI / 3.2,
    targetRadius: 7.2,
  });

  // Base materials
  const innerBlackMat = useRef(
    new THREE.MeshStandardMaterial({
      color: 0x141414,
      roughness: 0.65,
      metalness: 0.1,
    })
  );

  const createStickerMat = (colorHex: string) => {
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(colorHex),
      roughness: 0.45,
      metalness: 0.05,
    });
  };

  // Color materials
  const colorMats = useRef<Record<FaceCode, THREE.MeshStandardMaterial>>({
    U: createStickerMat(COLOR_MAP.U),
    L: createStickerMat(COLOR_MAP.L),
    F: createStickerMat(COLOR_MAP.F),
    R: createStickerMat(COLOR_MAP.R),
    B: createStickerMat(COLOR_MAP.B),
    D: createStickerMat(COLOR_MAP.D),
  });

  // Re-build 27 cubies and apply facelet colors
  const setupCubeMeshes = useCallback((faceletStr: string) => {
    if (!cubeGroupRef.current) return;
    const group = cubeGroupRef.current;

    // Clear existing cubies
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
    }
    cubiesRef.current = [];

    const geom = new THREE.BoxGeometry(0.94, 0.94, 0.94);

    // Kociemba 54 facelet ordering:
    // U: 0..8, R: 9..17, F: 18..26, D: 27..35, L: 36..44, B: 45..53
    const chars = faceletStr.padEnd(54, 'U').split('') as FaceCode[];

    // Map (x, y, z) in [-1, 0, 1] to facelet sticker indices
    const getFaceletIndex = (face: 'U' | 'D' | 'L' | 'R' | 'F' | 'B', x: number, y: number, z: number): number => {
      switch (face) {
        case 'U': { // y = 1. row: z from -1 to 1 (top to bottom on U face), col: x from -1 to 1
          const row = z + 1; // 0, 1, 2
          const col = x + 1; // 0, 1, 2
          return 0 + (row * 3 + col);
        }
        case 'D': { // y = -1. row: z from 1 to -1, col: x from -1 to 1
          const row = 1 - z;
          const col = x + 1;
          return 27 + (row * 3 + col);
        }
        case 'F': { // z = 1. row: y from 1 to -1, col: x from -1 to 1
          const row = 1 - y;
          const col = x + 1;
          return 18 + (row * 3 + col);
        }
        case 'B': { // z = -1. row: y from 1 to -1, col: x from 1 to -1
          const row = 1 - y;
          const col = 1 - x;
          return 45 + (row * 3 + col);
        }
        case 'R': { // x = 1. row: y from 1 to -1, col: z from 1 to -1
          const row = 1 - y;
          const col = 1 - z;
          return 9 + (row * 3 + col);
        }
        case 'L': { // x = -1. row: y from 1 to -1, col: z from -1 to 1
          const row = 1 - y;
          const col = z + 1;
          return 36 + (row * 3 + col);
        }
      }
    };

    for (let x = -1; x <= 1; x++) {
      for (let y = -1; y <= 1; y++) {
        for (let z = -1; z <= 1; z++) {
          // If strictly inside core (0,0,0), we still create it for consistency
          // Order of BoxGeometry faces: +X, -X, +Y, -Y, +Z, -Z
          const mats: THREE.MeshStandardMaterial[] = [
            x === 1 ? colorMats.current[chars[getFaceletIndex('R', x, y, z)]] || colorMats.current.R : innerBlackMat.current,
            x === -1 ? colorMats.current[chars[getFaceletIndex('L', x, y, z)]] || colorMats.current.L : innerBlackMat.current,
            y === 1 ? colorMats.current[chars[getFaceletIndex('U', x, y, z)]] || colorMats.current.U : innerBlackMat.current,
            y === -1 ? colorMats.current[chars[getFaceletIndex('D', x, y, z)]] || colorMats.current.D : innerBlackMat.current,
            z === 1 ? colorMats.current[chars[getFaceletIndex('F', x, y, z)]] || colorMats.current.F : innerBlackMat.current,
            z === -1 ? colorMats.current[chars[getFaceletIndex('B', x, y, z)]] || colorMats.current.B : innerBlackMat.current,
          ];

          const mesh = new THREE.Mesh(geom, mats);
          mesh.position.set(x, y, z);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          group.add(mesh);

          cubiesRef.current.push({
            mesh,
            gridPos: new THREE.Vector3(x, y, z),
            materials: mats,
          });
        }
      }
    }
  }, []);

  // Initialize Three.js scene
  useEffect(() => {
    if (!containerRef.current) return;
    const container = containerRef.current;
    const width = container.clientWidth || 600;
    const height = container.clientHeight || 500;

    const scene = new THREE.Scene();
    sceneRef.current = scene;
    scene.background = new THREE.Color(0x050505);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    rendererRef.current = renderer;
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Minimal high-contrast studio lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.85);
    scene.add(ambientLight);

    const dirLight1 = new THREE.DirectionalLight(0xffffff, 1.4);
    dirLight1.position.set(5, 10, 7);
    scene.add(dirLight1);

    const dirLight2 = new THREE.DirectionalLight(0xffffff, 0.6);
    dirLight2.position.set(-6, -8, -5);
    scene.add(dirLight2);

    const rimLight = new THREE.DirectionalLight(0xffffff, 0.5);
    rimLight.position.set(-8, 8, -6);
    scene.add(rimLight);

    // Main cube group
    const cubeGroup = new THREE.Group();
    scene.add(cubeGroup);
    cubeGroupRef.current = cubeGroup;

    // Build initial cubies
    setupCubeMeshes(initialFaceletRef.current);
    renderedStepRef.current = 0;

    // Resize handler
    const handleResize = () => {
      if (!container || !renderer || !camera) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    // Pointer events for smooth orbital rotation
    const dom = renderer.domElement;

    const onPointerDown = (e: PointerEvent) => {
      orbitRef.current.isDragging = true;
      orbitRef.current.prevX = e.clientX;
      orbitRef.current.prevY = e.clientY;
      dom.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!orbitRef.current.isDragging) return;
      const dx = e.clientX - orbitRef.current.prevX;
      const dy = e.clientY - orbitRef.current.prevY;
      orbitRef.current.prevX = e.clientX;
      orbitRef.current.prevY = e.clientY;

      orbitRef.current.targetTheta -= dx * 0.008;
      orbitRef.current.targetPhi = Math.max(0.1, Math.min(Math.PI - 0.1, orbitRef.current.targetPhi - dy * 0.008));
    };

    const onPointerUp = (e: PointerEvent) => {
      orbitRef.current.isDragging = false;
      try {
        dom.releasePointerCapture(e.pointerId);
      } catch {}
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      orbitRef.current.targetRadius = Math.max(4.5, Math.min(11.0, orbitRef.current.targetRadius + e.deltaY * 0.005));
    };

    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('wheel', onWheel, { passive: false });

    // Render loop
    let animId: number;
    const renderLoop = () => {
      animId = requestAnimationFrame(renderLoop);

      // Smooth camera interpolation
      const o = orbitRef.current;
      o.theta += (o.targetTheta - o.theta) * 0.12;
      o.phi += (o.targetPhi - o.phi) * 0.12;
      o.radius += (o.targetRadius - o.radius) * 0.12;

      camera.position.x = o.radius * Math.sin(o.phi) * Math.sin(o.theta);
      camera.position.y = o.radius * Math.cos(o.phi);
      camera.position.z = o.radius * Math.sin(o.phi) * Math.cos(o.theta);
      camera.lookAt(0, 0, 0);

      renderer.render(scene, camera);
    };
    renderLoop();

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', handleResize);
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      renderer.dispose();
    };
  }, [setupCubeMeshes]);

  // Execute a smooth 3D layer turn animation
  const animateTurn = useCallback((step: MoveStep, forward: boolean): Promise<void> => {
    return new Promise((resolve) => {
      const scene = sceneRef.current;
      const cubeGroup = cubeGroupRef.current;
      if (!scene || !cubeGroup) {
        resolve();
        return;
      }

      isAnimatingRef.current = true;

      // Identify layer and axis
      // step.axis is 'x', 'y', or 'z'
      // step.layer is 1 or -1 (or 0 for middle)
      const axis = step.axis;
      const layer = step.layer;
      const angleRad = THREE.MathUtils.degToRad(step.angle_deg) * (forward ? 1 : -1);

      // Find all cubies in this layer
      const layerCubies: CubieData[] = [];
      const eps = 0.2;

      for (const cubie of cubiesRef.current) {
        const pos = cubie.mesh.position;
        const val = axis === 'x' ? pos.x : axis === 'y' ? pos.y : pos.z;
        if (Math.abs(val - layer) < eps) {
          layerCubies.push(cubie);
        }
      }

      // Create pivot group
      const pivotGroup = new THREE.Group();
      scene.add(pivotGroup);

      // Attach cubies to pivotGroup maintaining world transforms
      for (const c of layerCubies) {
        pivotGroup.attach(c.mesh);
      }

      const durationMs = Math.max(120, 360 / speedRef.current);
      const startTime = performance.now();

      const rotAxis = axis === 'x' ? new THREE.Vector3(1, 0, 0) : axis === 'y' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);

      const anim = () => {
        const now = performance.now();
        const progress = Math.min(1.0, (now - startTime) / durationMs);

        // Smooth cubic easing
        const ease = progress < 0.5 ? 4 * progress * progress * progress : 1 - Math.pow(-2 * progress + 2, 3) / 2;
        const currentAngle = angleRad * ease;

        if (axis === 'x') {
          pivotGroup.rotation.x = currentAngle;
        } else if (axis === 'y') {
          pivotGroup.rotation.y = currentAngle;
        } else {
          pivotGroup.rotation.z = currentAngle;
        }

        if (progress < 1.0) {
          requestAnimationFrame(anim);
        } else {
          // Finish turn: re-attach cubies back to cubeGroup
          pivotGroup.updateMatrixWorld(true);
          for (const c of layerCubies) {
            cubeGroup.attach(c.mesh);
            // Snap to round grid positions
            c.mesh.position.x = Math.round(c.mesh.position.x);
            c.mesh.position.y = Math.round(c.mesh.position.y);
            c.mesh.position.z = Math.round(c.mesh.position.z);
            c.gridPos.copy(c.mesh.position);
          }
          scene.remove(pivotGroup);
          isAnimatingRef.current = false;
          resolve();
        }
      };

      requestAnimationFrame(anim);
    });
  }, []);

  // Step Forward
  const stepForward = useCallback(async () => {
    if (isAnimatingRef.current) return;
    const current = currentStepRef.current;
    if (current >= movesRef.current.length) {
      setIsPlaying(false);
      return;
    }

    const nextMove = movesRef.current[current];
    renderedStepRef.current = current + 1;
    onStepChange(current + 1);
    await animateTurn(nextMove, true);
  }, [animateTurn, onStepChange]);

  // Step Backward
  const stepBackward = useCallback(async () => {
    if (isAnimatingRef.current) return;
    const current = currentStepRef.current;
    if (current <= 0) return;

    const prevMove = movesRef.current[current - 1];
    renderedStepRef.current = current - 1;
    onStepChange(current - 1);
    await animateTurn(prevMove, false);
  }, [animateTurn, onStepChange]);

  // Jump to specific step by rebuilding cube state
  const jumpToStep = useCallback((targetStep: number) => {
    if (isAnimatingRef.current) return;
    setIsPlaying(false);

    // Compute state at step k by applying moves
    let currentState = initialFaceletString;
    for (let i = 0; i < targetStep; i++) {
      if (movesRef.current[i]) {
        currentState = applyMoveToFaceletString(currentState, movesRef.current[i].notation);
      }
    }

    setupCubeMeshes(currentState);
    renderedStepRef.current = targetStep;
    onStepChange(targetStep);
  }, [initialFaceletString, setupCubeMeshes, onStepChange]);

  // Sync 3D cube when activeStepIndex or initialFaceletString changes externally (e.g. Timeline chip click)
  useEffect(() => {
    if (isAnimatingRef.current) return;
    if (renderedStepRef.current === activeStepIndex && initialFaceletRef.current === initialFaceletString) {
      return;
    }
    let currentState = initialFaceletString;
    for (let i = 0; i < activeStepIndex; i++) {
      if (moves[i]) {
        currentState = applyMoveToFaceletString(currentState, moves[i].notation);
      }
    }
    setupCubeMeshes(currentState);
    renderedStepRef.current = activeStepIndex;
  }, [activeStepIndex, initialFaceletString, moves, setupCubeMeshes]);

  // Autoplay loop
  useEffect(() => {
    let active = true;

    const loop = async () => {
      while (active && isPlayingRef.current) {
        if (currentStepRef.current >= movesRef.current.length) {
          setIsPlaying(false);
          break;
        }
        await stepForward();
        // Pause slightly between moves
        await new Promise((r) => setTimeout(r, Math.max(60, 200 / speedRef.current)));
      }
    };

    if (isPlaying) {
      loop();
    }

    return () => {
      active = false;
    };
  }, [isPlaying, stepForward]);

  // Keyboard controls
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger if user is typing in an input
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((prev) => !prev);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        stepForward();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        stepBackward();
      } else if (e.key === 'r' || e.key === 'R') {
        jumpToStep(0);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [stepForward, stepBackward, jumpToStep]);

  // Reset Camera View
  const resetCamera = () => {
    orbitRef.current.targetTheta = Math.PI / 4 + 0.2;
    orbitRef.current.targetPhi = Math.PI / 3.2;
    orbitRef.current.targetRadius = 7.2;
  };

  const totalMoves = moves.length;
  const currentStep = moves[activeStepIndex - 1];

  return (
    <div className="relative w-full h-full flex flex-col bg-black select-none">
      {/* 3D Canvas Container */}
      <div
        ref={containerRef}
        className="w-full flex-1 cursor-grab active:cursor-grabbing min-h-[360px]"
      />

      {/* Top Overlay: Current Step Information */}
      <div className="absolute top-4 left-4 right-4 flex items-center justify-between pointer-events-none">
        <div className="bg-neutral-950/80 backdrop-blur-md border border-neutral-800/80 px-3.5 py-2 rounded flex items-center gap-3 pointer-events-auto">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs uppercase text-neutral-400">Step</span>
            <span className="font-mono text-sm font-semibold text-neutral-100">
              {activeStepIndex} <span className="text-neutral-500">/</span> {totalMoves}
            </span>
          </div>

          <div className="h-3.5 w-px bg-neutral-800" />

          {currentStep ? (
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-bold px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-950">
                {currentStep.notation}
              </span>
              <span className="text-xs text-neutral-300 font-sans tracking-tight">
                {currentStep.name}
              </span>
            </div>
          ) : (
            <span className="text-xs text-neutral-400 font-mono">
              {activeStepIndex === totalMoves ? 'Cube Solved' : 'Initial Scramble'}
            </span>
          )}
        </div>

        {/* View Reset Button */}
        <button
          onClick={resetCamera}
          title="Reset 3D camera angle"
          className="pointer-events-auto p-2 rounded bg-neutral-950/80 backdrop-blur-md border border-neutral-800/80 text-neutral-400 hover:text-neutral-100 hover:border-neutral-700 transition"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Bottom Control Bar */}
      <div className="w-full bg-neutral-950/90 backdrop-blur-md border-t border-neutral-800/80 px-4 py-3 flex flex-col gap-2.5">
        {/* Scrub Slider */}
        <div className="flex items-center gap-3">
          <span className="text-[10px] font-mono text-neutral-500">0</span>
          <input
            type="range"
            min={0}
            max={totalMoves}
            value={activeStepIndex}
            onChange={(e) => jumpToStep(Number(e.target.value))}
            className="w-full h-1 bg-neutral-800 rounded-none appearance-none cursor-pointer accent-neutral-100"
          />
          <span className="text-[10px] font-mono text-neutral-500">{totalMoves}</span>
        </div>

        {/* Playback Buttons & Speeds */}
        <div className="flex items-center justify-between">
          {/* Main Controls */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => jumpToStep(0)}
              disabled={activeStepIndex === 0}
              title="Reset to beginning (R)"
              className="px-2.5 py-1.5 rounded border border-neutral-800 text-neutral-400 hover:text-neutral-100 hover:border-neutral-700 disabled:opacity-30 disabled:pointer-events-none transition text-xs font-mono"
            >
              Start
            </button>

            <button
              onClick={stepBackward}
              disabled={activeStepIndex === 0}
              title="Step backward (Left Arrow)"
              className="p-1.5 rounded border border-neutral-800 text-neutral-300 hover:text-neutral-100 hover:border-neutral-700 disabled:opacity-30 disabled:pointer-events-none transition"
            >
              <SkipBack className="w-4 h-4" />
            </button>

            <button
              onClick={() => setIsPlaying(!isPlaying)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-neutral-100 text-neutral-950 hover:bg-white font-medium text-xs font-mono transition"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>

            <button
              onClick={stepForward}
              disabled={activeStepIndex >= totalMoves}
              title="Step forward (Right Arrow)"
              className="p-1.5 rounded border border-neutral-800 text-neutral-300 hover:text-neutral-100 hover:border-neutral-700 disabled:opacity-30 disabled:pointer-events-none transition"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>

          {/* Speed Multipliers */}
          <div className="flex items-center gap-1 bg-neutral-900 border border-neutral-800 p-0.5 rounded">
            {[0.5, 1, 2, 4].map((s) => (
              <button
                key={s}
                onClick={() => onSpeedChange(s)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono transition ${
                  speed === s
                    ? 'bg-neutral-100 text-neutral-950 font-semibold'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                {s}x
              </button>
            ))}
          </div>

          {/* Keyboard hint */}
          <div className="hidden md:flex items-center gap-2 text-[11px] font-mono text-neutral-400">
            <span>[Space] Play/Pause</span>
            <span>•</span>
            <span>[← / →] Step</span>
          </div>
        </div>
      </div>
    </div>
  );
}

