# CubeSolver

Client-side Rubik's Cube solver powered by Next.js, TypeScript, and Three.js.

## Key Features

- **Interactive 3D Cube Visualization**: Renders and animates cube moves in the browser with Three.js.
- **Camera Capture & 2D Net Editor**: Scan or manually edit cube face colors with parity validation.
- **Two-Phase Optimal Solver**: Computes cube solutions directly in the browser.

## Tech Stack

- **Framework**: Next.js 16.5 (App Router), React 19, TypeScript 5
- **3D & UI**: Three.js (`three`), Lucide React, Tailwind CSS v4

## Prerequisites

- Node.js 20+ and npm

## Installation & Running

```bash
git clone https://github.com/TheAbhayAlgorithms/cubeSolver.git
cd cubeSolver
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Available scripts in `package.json`:

- `npm run dev` — Start development server
- `npm run build` — Build for production
- `npm run start` — Start production server
- `npm run lint` — Run ESLint

## Folder Structure

```text
.
├── src/            # Next.js App Router pages, 3D Three.js viewer, solver logic
├── public/         # Static assets
├── next.config.ts  # Next.js configuration
└── package.json    # Scripts and dependencies
```

## Design Decisions & Known Limitations

- **No automated test suite**: `package.json` includes `npm run lint` and `npm run build`, but no unit or E2E tests.

## Contributing

1. Fork the repository and create a feature branch.
2. Run `npm run lint` and `npm run build` before opening a pull request.
