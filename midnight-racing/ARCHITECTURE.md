# ARCHITECTURE.md — Midnight Racing System Architecture (Phase 2)

**Date:** 2026-12-31
**Target:** TypeScript + Three.js WebGPU (0.188.0) in desktop Chrome/Edge, Blender 4.2+ asset pipeline.
**Engine gate verdict:** **Three.js WebGPU retained** (no switch). See §1.

---

## 1. Engine gate — why Three.js WebGPU (and what would change our mind)

| Criterion | Three.js WebGPU | Babylon.js | PlayCanvas | Godot (Web) |
|---|---|---|---|---|
| WebGPU compute + TSL shaders | ✅ Native (`WebGPURenderer`, TSL nodes) | ✅ (WebGPU backend) | ⚠️ Partial | ❌ (WebGL2/GLES3) |
| Meshlets + indirect draw | ✅ (`MeshletDrawingPipeline` r185+) | ⚠️ Manual | ❌ | ❌ |
| Path tracing + denoiser | ✅ (`three-gpu-pathtracer` + OIDN) | ⚠️ Community | ❌ | ❌ |
| GLB + PBR + clearcoat | ✅ Native | ✅ | ✅ | ✅ |
| AudioWorklet integration | ✅ (plain Web Audio) | ✅ | ✅ | ⚠️ (export gaps) |
| Team familiarity / docs | ✅ Largest ecosystem | ✅ | ⚠️ | ✅ (but not WebGPU) |

**Decision:** Three.js WebGPU is the only option satisfying **browser + WebGPU compute + meshlets + path tracing + GLB** without a native install. **Switching away requires your explicit approval** (mission gate) — none is proposed.

---

## 2. Module boundaries

```
midnight-racing/
├── src/
│   ├── main.ts                  # Boot: renderer, scene, loop, state machine (menu→race)
│   ├── core/
│   │   ├── state.ts             # App state (screen, mode, weather, time) — single source
│   │   ├── input.ts             # Keyboard + Gamepad + rebinding (persisted)
│   │   ├── telemetry.ts         # Debug overlay (FPS, draws, meshlets, culling, audio voices)
│   │   └── save.ts              # Progression (currency, cars, crew) — localStorage
│   ├── physics/
│   │   ├── vehicle.ts           # 3-DOF + 4-tire Pacejka-inspired model (120 Hz)
│   │   ├── powertrain.ts        # Torque curves, gears, turbo/supercharger/EV (from spec.json)
│   │   ├── surface.ts           # μ per surface + weather lerp
│   │   └── worker.ts            # Physics Web Worker (fixed-step, interpolation)
│   ├── ai/
│   │   ├── spline.ts            # Track spline (Catmull-Rom, 0.5 m resample)
│   │   ├── driver.ts            # Rival/traffic AI (lookahead, avoidance, overtake)
│   │   ├── rubberband.ts        # Hybrid catch-up (skill + power bands, dead zone)
│   │   └── wingman.ts           # Scout/Drafter/Blocker state machines
│   ├── world/
│   │   ├── streaming.ts         # Chunk streaming (Urban/Highway/Canyon)
│   │   ├── weather.ts           # Weather state machine + transitions
│   │   ├── timeofday.ts         # 24h slider + presets (sky, sun/moon, lamps)
│   │   └── routes.ts            # Event routes + light-walls
│   ├── render/
│   │   ├── renderer.ts          # WebGPURenderer + TSL post chain
│   │   ├── meshlets.ts          # Meshlet load + culling stats
│   │   ├── lighting.ts          # CSM + IBL + volumetrics
│   │   ├── atmosphere.ts        # Sky, clouds, fog, haze
│   │   ├── effects.ts           # Ripple, waves, erosion, heat haze, POM
│   │   └── pathtracer.ts        # Photo/Garage progressive tracer + OIDN
│   ├── audio/
│   │   ├── engine.ts            # AudioWorklet graph (harmonic + granular)
│   │   ├── tires.ts             # Tire/wind/impact layers
│   │   ├── world.ts             # Reverb (conv/FDN), Doppler, rain/thunder
│   │   └── music.ts             # Adaptive music + UI SFX + buses
│   ├── ui/
│   │   ├── screens.ts           # All 13 screens + transitions
│   │   ├── hud.ts               # Speed/RPM/gear/Nitrous/Speedbreaker/minimap
│   │   └── showroom.ts          # 11-car 3D showroom + garage + settings preview
│   └── data/
│       ├── cars.ts              # 11 car defs (from spec.json)
│       └── modes.ts             # 7 modes (rules, routes, scoring)
├── assets/
│   ├── raw/                     # Drive ZIPs (your PC) — gitignored
│   ├── cars/<slug>/             # car.glb + spec.json + rig.json + lods/ + textures/
│   └── world/                   # City/highway/canyon chunks + textures
├── scripts/
│   ├── blender/                 # normalize.py, split_rig.py, lod_meshlets.py, bake.py
│   └── local-audit.sh / .ps1
└── tests/
    ├── physics.test.ts          # Tire curves, grip, shifting
    ├── ai.test.ts               # Spline steering, rubber-band
    └── audio.test.ts            # DSP nodes (firing freq, limiter, BOV)
```

**Rules:** Physics/AI/audio never import `three` (pure logic, testable in Node). Render/UI import everything. Workers communicate via typed messages (no shared mutable state).

---

## 3. ECS / scene architecture

- **Scene graph:** Three.js `Scene` + `Group` per chunk/car. No external ECS library — entities are `Object3D` + component data in `Map`s (vehicles, traffic, props). At our scale (<500 entities) this is simpler and faster than a full ECS.
- **Fixed-step sim:** physics/AI at 120 Hz in Worker; render at display rate with interpolation (`prev/curr` lerp). Deterministic replay for tests (seeded RNG).
- **State machine:** `AppState` (menu/showroom/race/photo) drives which systems tick. Pause stops sim, keeps render.

---

## 4. Worker threads

| Worker | Rate | Owns | Messages |
|---|---|---|---|
| Physics | 120 Hz | Vehicle, powertrain, surface, collisions | `input → state` (pos, vel, rpm, gear, slip) |
| AI/Streaming | 30 Hz | Rival/traffic AI, chunk load/unload | `state → spawn/despawn`, `spline queries` |
| AudioWorklet | 48 kHz | Engine/tire/world DSP | `params` (rpm, throttle, gear, surface, camera) |

Main thread never blocks on physics/AI/audio. All workers have unit-testable pure functions.

---

## 5. WebGPU compute passes (driving pipeline)

1. **Meshlet cull (object):** frustum + LOD by projected error → cluster reservation (atomicAdd).
2. **Meshlet cull (cluster):** cone + frustum + Hi-Z → work queue.
3. **Indirect draw:** queue → `drawIndexedIndirect` (zero CPU roundtrips).
4. **CSM depth:** 4 cascades → 2048² atlas.
5. **GTAO:** half-res horizon + bilateral blur.
6. **Volumetrics:** headlight cones + god rays (half-res raymarch).
7. **Ripple PDE:** puddle height-field (GPU).
8. **Post:** bloom (6-mip) → exposure histogram → ACES → TAA → radial blur/CA.

**Photo pipeline:** progressive path trace (3 bounces) → OIDN denoise → save PNG. Separate `PathTracePass`, same meshlet hierarchy.

---

## 6. Asset LOD streaming budgets

| Asset | LOD0 | LOD1 | LOD2 | Texture |
|---|---|---|---|---|
| Hero car | <80k tris | <25k | <8k | 2K PBR + clearcoat |
| Traffic car | <15k | <6k | <2k | 1K |
| Building | <5k | <1.5k | <500 | 1K (atlas) |
| Canyon rock | <3k | <1k | <300 | 1K |
| Prop (lamp/sign) | <1k | <400 | — | 512 |

- **Streaming:** chunks load within 300 m radius; LOD by projected error (meshlet cull). VRAM cap 6 GB (Ultra).
- **Blender pipeline:** `normalize → split_rig → decimate → meshlets → bake → export GLB + spec.json` (see `ASSETS_CATALOG.md` §4).

---

## 7. Performance budgets (see `RESEARCH.md` §6.4)
Driving 60 FPS @1440p Ultra on discrete GPU; physics ≤2 ms; audio ≤5 ms. Low/Medium scale resolution, cascade count, meshlet density, and volumetric steps — **every setting is real and telemetry-verified** (no fake toggles).

---

## 8. Build pipeline
`npm run dev` (Vite) · `npm run build` (production) · `npm run test` (Vitest) · `npm run test:e2e` (Playwright WebGPU) · Blender scripts via `blender -b --python`. CI: `tsc --noEmit` + tests + build on every push; Playwright WebGPU on GPU runner (or your PC).

---

## 9. Risks & approximations (documented, not hidden)
- **Meshlets:** WebGPU lacks hardware mesh shaders → compute + indirect draw (three.js approach). Documented here; telemetry shows culled/survivor counts.
- **Path tracing:** software traversal (no HW RT in WebGPU) → Photo Mode only, progressive + OIDN. Driving stays raster.
- **Volumetrics:** half-res raymarch, not full raymarched volumes. Toggleable; quality scales steps.
- **Audio:** fully synthesized (no samples) → zero asset weight, but needs careful tuning per car (blind A/B gate).

*Next: repo scaffold (Phase 2.3) → Phase 3 world buildout. Phase 1 gate: present `RESEARCH.md` + this file and await approval before heavy buildout.*
