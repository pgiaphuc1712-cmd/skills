# Midnight Racing — AAA Open-World Sim-Cade Driving Game

**TypeScript + Three.js WebGPU** · Blender pipeline · 11 original cars · Perpetual Midnight aesthetic

---

## 🎯 Project Overview

Midnight Racing is an AAA-grade open-world driving game inspired by NFS Carbon-era design principles. Built entirely in TypeScript with Three.js WebGPU, featuring:

- **11 original cars** (Car Design Studio originals) with unique physics specs + procedural audio
- **3 interconnected biomes**: Urban District, Highway, Mountain Canyon
- **7 race modes**: Free Roam, Sprint, Circuit, Drift, Canyon Duel, Highway Battle, Photo Mode
- **Sim-cade physics**: Pacejka-inspired tire model, drift mechanics, Nitrous, Speedbreaker
- **WebGPU rendering**: Meshlets + GPU culling, CSM, GTAO, volumetrics, path tracing (Photo/Garage)
- **Procedural audio**: 11 distinct car voices synthesized via AudioWorklet (zero sample packs)
- **Dynamic systems**: Weather (rain/snow/fog), time-of-day (24h slider), wingman crew (Scout/Drafter/Blocker)

---

## 📁 Project Structure

```
midnight-racing/
├── src/
│   ├── core/              # State machine, input, telemetry, save/load
│   ├── physics/           # Vehicle dynamics, tires, collision, drift scoring
│   ├── ai/                # Spline racing line, AI drivers, rubber-banding, wingmen
│   ├── world/             # Chunk streaming, weather, time-of-day, routes
│   ├── render/            # WebGPU renderer, meshlets, lighting, atmosphere, effects
│   ├── audio/             # Procedural engine synthesis, tires, world, music
│   ├── ui/                # Screen router, HUD, showroom
│   ├── data/              # 11 car definitions, 7 mode definitions
│   └── main.ts            # Boot sequence + render loop
├── tests/                 # 97 unit tests (7 suites)
├── public/data/
│   ├── cars/<slug>/       # 11 car spec.json + audio-profile.json files
│   └── routes.json        # Route definitions (5 routes)
├── scripts/
│   ├── blender/           # 4 Blender pipeline scripts (normalize, split_rig, lod_meshlets, bake)
│   └── local-audit.sh     # Local PC hardware audit script
├── RESEARCH.md            # Technical bible (§1-13, 600+ lines)
├── ARCHITECTURE.md        # System architecture + engine gate decision
├── ASSETS_CATALOG.md      # Drive inventory + 11-car breakdown
├── SYSTEM_AUDIT.md        # Sandbox audit + local audit gate
├── TOOLS_EVALUATION.md    # 10 tool evaluation matrix
└── PROGRESS.md            # Build checklist (Phases 0-8)
```

---

## 🚀 Quick Start

```bash
cd midnight-racing
npm install
npm run dev          # Start dev server at http://localhost:5173
npm run build        # Production build
npm run typecheck    # TypeScript validation
npm test             # Run 97 unit tests
```

---

## 🧪 Test Coverage

**97 tests passing** across 7 suites:

| Suite | Tests | Coverage |
|---|---|---|
| `physics.test.ts` | 15 | Tire model, vehicle dynamics, torque curve |
| `ai.test.ts` | 14 | Spline queries, rubber-banding, wingman state machines |
| `audio.test.ts` | 9 | Firing frequency, BOV timing, Doppler shift |
| `state.test.ts` | 19 | Screen transitions, race start/end, settings |
| `drift.test.ts` | 16 | Drift scoring, combo multiplier, canyon proximity |
| `camera.test.ts` | 12 | Dynamic FOV, chase cam, shake, modes |
| `collision.test.ts` | 12 | Spatial hash, sphere-vs-AABB, collision response |

---

## 🎨 Key Systems

### Camera System (`src/render/camera.ts`)
- **Dynamic FOV**: 62° → 82° based on speed (per-car presets)
- **Chase camera**: Spring-damper with drift swing + collision avoidance
- **Micro-shake**: Speed-scaled Perlin noise (disabled in Photo Mode)
- **5 modes**: Chase, Hood, Cockpit, Top, Photo

### Physics Engine (`src/physics/`)
- **3-DOF vehicle**: Planar dynamics with 4 Pacejka-inspired tires
- **Friction ellipse**: Combined slip modeling (lateral + longitudinal)
- **Load transfer**: Anti-roll bars, CoG height effects
- **Drift scoring**: Angle × speed × time with combo multiplier
- **Collision**: Spatial hash + sphere-vs-AABB + slide response

### AI System (`src/ai/`)
- **Spline racing line**: Catmull-Rom resampled every 0.5m
- **Lookahead steering**: Speed-dependent aim point
- **Rubber-banding**: Dead zone (±40m) + skill/power bands
- **Wingmen**: Scout (shortcut reveal), Drafter (slipstream), Blocker (rival slowdown)

### Audio Engine (`src/audio/`)
- **Procedural synthesis**: AudioWorklet at 48kHz (zero sample packs)
- **Harmonic stack**: 8-16 partials per cylinder firing
- **Turbo/supercharger**: Spool whine + BOV flutter
- **11 distinct voices**: Per-car audio profiles (cylinders, firing order, aspiration)

### Rendering Pipeline (`src/render/`)
- **WebGPU renderer**: Three.js WebGPURenderer + TSL nodes
- **Meshlets**: GPU compute culling + indirect draw
- **CSM**: 4 cascades, 2048² depth atlas, PCF/PCSS
- **Post-processing**: Bloom, ACES tonemapping, TAA/FXAA, auto-exposure
- **Path tracing**: Progressive + OIDN denoiser (Photo/Garage only)

---

## 📊 Performance Budgets (Ultra, 1440p, discrete GPU)

| Metric | Target |
|---|---|
| Frame time | ≤16.6ms (60 FPS) driving |
| Draw calls | ≤400 (meshlet indirect batches) |
| Triangles | ≤3M visible (meshlet-culled) |
| VRAM | ≤6 GB |
| Physics | ≤2ms (120 Hz worker) |
| Audio | ≤5ms (AudioWorklet) |

---

## 🛠️ Blender Pipeline (Local PC)

Run on your PC with Blender 4.2+:

```bash
# Normalize car model (scale to meters, center origin)
blender -b --python scripts/blender/normalize.py -- input.glb output.glb

# Split into rig collections (body/wheels/interior/glass/details)
blender -b --python scripts/blender/split_rig.py -- input.glb output.glb

# Generate LOD0/1/2 + UV unwrap
blender -b --python scripts/blender/lod_meshlets.py -- input.glb output_dir/

# Bake PBR textures (diffuse/normal/roughness/metallic/AO/clearcoat)
blender -b --python scripts/blender/bake.py -- input.glb output_dir/ --size 2048
```

---

## 📚 Documentation

- **RESEARCH.md** — Technical bible (§1-13): camera, physics, AI, audio, graphics, weather, collision, post-processing, performance, testing, deployment
- **ARCHITECTURE.md** — System architecture, engine gate decision, module boundaries, worker threads
- **ASSETS_CATALOG.md** — Drive inventory, 11-car breakdown, Blender pipeline guide
- **PROGRESS.md** — Build checklist (Phases 0-8) with acceptance criteria
- **SYSTEM_AUDIT.md** — Sandbox hardware audit + local audit gate
- **TOOLS_EVALUATION.md** — 10 tool evaluation matrix (license/VRAM/verdict)

---

## 🎮 Controls (Default)

| Action | Keyboard | Gamepad |
|---|---|---|
| Throttle | W | Right Trigger |
| Brake | S | Left Trigger |
| Steer | A/D | Left Stick |
| Nitrous | Space | Y |
| Handbrake | Shift | X |
| Speedbreaker | Q | B |
| Camera cycle | C | RB |
| Pause | Esc | Start |

Full rebinding supported in Settings screen.

---

## 🚧 Current Status

**Phases 0-2 complete** (sandbox):
- ✅ Hardware audit + asset discovery (Drive folders inventoried)
- ✅ Deep research (RESEARCH.md §1-13, 600+ lines)
- ✅ Architecture + engine gate (Three.js WebGPU retained)
- ✅ Repo scaffold (38 TypeScript files, 97 tests, clean build)
- ✅ Camera system, collision detection, drift scoring, canyon proximity
- ✅ 11 car spec.json files + 5 route definitions
- ✅ 4 Blender pipeline scripts
- ✅ Dev server running (Vite on port 5173)

**Phases 3-8 require local GPU + Blender**:
- World biomes (Urban/Highway/Canyon) with collision + streaming
- Weather/time runtime verification
- Rendering checklist (meshlets, CSM, path tracing)
- Playwright WebGPU testing

---

## 📜 License

This project is for educational/portfolio purposes. All cars, names, and code are original (no copyrighted assets). Car designs from Car Design Studio (Google Drive, personal use).

**Built with:**
- Three.js 0.188.0 (MIT)
- TypeScript 5.7+ (Apache-2.0)
- Vite 6.4 (MIT)
- Vitest 3.0 (MIT)

---

## 🤝 Contributing

This is a solo project, but feedback welcome! Open issues for:
- Bug reports (with browser/GPU info)
- Physics tuning suggestions
- Audio voice character feedback
- Performance optimization ideas

---

**Last updated:** 2026-12-31  
**Branch:** `arena/8f17add0-skills`  
**Status:** Phase 2 complete, dev server running, 97/97 tests passing
