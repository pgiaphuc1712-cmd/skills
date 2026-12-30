# Research log — skills installed & 3D-modeling repos surveyed

## Skills installed into `.claude/skills/` for this build (24 + 2 custom)

**From this repo (`skills/dcc/blender/`, the Blender pipeline set — our cars are Blender-native GLBs):**
`scenario-blender-expert` · `scenario-blender-export` · `scenario-blender-hard-surface` ·
`scenario-blender-geometry-nodes` · `scenario-blender-texturing-shading` · `scenario-blender-rigging` ·
`scenario-blender-blockout` · `scenario-blender-lighting-rendering`

**From AugmentClaude’s gamedev category (source: github.com/gamedev-skills/awesome-gamedev-agent-skills):**
`threejs-gltf-loading` · `threejs-materials-lighting` · `threejs-scene-setup` · `web-game-playtest` ·
`shader-programming` · `procedural-gen` · `physics-tuning` · `game-feel` · `camera-systems` ·
`input-systems` · `game-ui-ux` · `audio-design` · `performance-optimization` · `create-game-assets` ·
`level-design` · `game-ai`

AugmentClaude’s one-click “Racing Game Power Pack” (11 skills: *Racing Game Graphics*, *3D Car Builder*, physics/camera/gamepad/boost/HUD/audio…) is signup-gated on the site, so the equivalent open-source set above was installed straight from its GitHub source repo — same authors (`gamedev-skills`), Apache-2.0/MIT.

**Authored during this build:**
`retro-arcade-threejs` (GLB merge/rig + track pipeline + perf tiers) · `car-design-studio-glb` (how to mine your Drive archives).

The Scenario skills in this repo that need the Scenario MCP server (`scenario-3d`, `scenario-3d-worlds`, …) were **not** installed: no Scenario connector is connected in this session, and the game needs zero external services at runtime.

## GitHub 3D-modeling repos you listed — surveyed

| Repo | ★ / license | What it is | Verdict for this game |
|---|---|---|---|
| armory3d/armory | 5,653 · — | Blender-native 3D engine/editor (Kha) | Concept adopted: Blender-first pipeline (your archives ship native `.blend` + GLB). Runtime is three.js/HTML instead, per “1 HTML” requirement. |
| microsoft/TRELLIS.2 | 14,242 · MIT | 4B image→3D, O-Voxel, full PBR | Needs ≥24 GB GPU — can’t run here. Your GLBs already carry production PBR, so nothing to generate. Great future car-concept tool. |
| VAST-AI-Research/TripoSG | 2,176 · MIT | Rectified-flow high-fidelity shape synthesis | Same GPU constraint; noted for future procedurally-generated cars. |
| wgsxm/PartCrafter | 2,636 · MIT | Part-composed 3D generation (NeurIPS ’25) | Concept applied directly: cars are treated as named rigid parts — wheels spin, calipers steer, pop-ups hinge — exactly the part decomposition PartCrafter argues for. |
| princeton-vl/infinigen | 7,938 · BSD-3 | Infinite procedural photoreal worlds | Concept applied: fully seeded procedural island, roads and props (`src/track.js`), Infinigen-style. |
| ahujasid/mcp-for-blender | 42,609 · GPL-3.0 | MCP bridge to drive Blender with an LLM | Not runnable in this sandbox (no Blender/MCP host). Your Drive archives are already Blender-native exports, so the workflow it enables was already in place. |
| vvoovv/blosm | 2,346 · — | OSM / Google 3D cities + terrain in Blender | Concept adopted in lightweight form: a procedural coastal village instead of an OSM import (keeps the single-file/no-server constraint). |

## Prior art in your Drive

`tamarack62-open-world-report.md` (2026-12-22) validated the same playbook used here: InstancedMesh vegetation, canvas textures, pixel-ratio clamps, 120 Hz fixed-step arcade physics, GLB node-table wheel rigs measured from the real files, and node-first stress tests. This build follows it (and fixes its known bug class: identity-transform fender liners spinning with wheels — here, only measured wheel-centre pivots articulate).

## Car archives read

`Car Design Studio — Project Archives` (Drive): Collection Guide (11 cars), `Tidewater-63-Archive.zip` (README, blueprint metrics/paths, studio HTML) and `Lumen-C05-Archive.zip` (README, Blender sources) were downloaded, unzipped and audited node-by-node. GLB audits: Tidewater 175 nodes / 29 materials / 166k tris / 11 textures; Lumen 1030 nodes / 1024 meshes / 22 materials / popup animation clip.

## V2 addendum — full collection + proper circuit

- **All 11 cars** (latest generation each) downloaded from the Drive Project
  Archives folder and audited (tris, bbox, materials, wheel clusters, light
  centroids). Raw: 190 MB, 166k–1.46M tris each.
- **Optimization**: @gltf-transform/cli 4.5.1 `prune → weld → simplify →
  [resize] → meshopt`. 34.3 MB total, ≤305k tris/car. Simplify stalls on split
  vertices — weld first; Noctis/Sola/Strata needed a second, higher-error pass.
- **Generic measured rig** (cars.js): Wheel_FL/FR/RL/RR groups when present;
  suffixed siblings (Tidewater keeps tyres OUTSIDE the group!) adopted by name;
  Tamarack uses pure suffix mode. Centre/radius from tyre-named meshes only —
  group bboxes include uprights/ducts that skew pivots. Calipers steer, never
  spin; suspension uprights stay static. Quantized attributes must be floated
  before applyMatrix4/merge. Per-pivot material merges cut draw calls ~4×.
- **Circuit design** (level-design skill): block out corner types first
  (straight / medium / hairpin / esses / sweeper / crest / bowl), then validate
  with the AI's curvature+braking speed model. V1's slowest corner was 85 km/h
  (no real hairpin); V2's Faro hairpin is 47 km/h. Pinch check: no non-adjacent
  track segments closer than 61 m. Boost pads placed from the speed profile.
- **Heat haze**: gated to nitro only, tight rear ellipse (user correction).
- **Smoothness**: default tier BALANCED (pr 1.25, no SSAO/DOF), player-only
  SpotLights, per-car draw calls 47–153.

## V3 addendum — studio garage, difficulty, redesigned effects

- Studied the player's actual Car Design Studio "Ignition Studio" HTML pages
  (in each Drive archive): light gray-blue cyclorama (#c3cbd4→#e4e9ee→#bcc5cf),
  ink #111c2b / blue #065fe5, frosted bottom dock with paint-swatch + camera-
  preset wells, right-side circular tool buttons, paper modal sheets. Replicated
  that language for the in-game garage instead of a card list.
- New src/showroom.js: separate bright studio scene (RoomEnvironment PMREM IBL,
  key+rim+hemi lights, seamless fogged floor, blue stage rings, circular contact
  blob), turntable + orbit/zoom/pinch camera, camera presets, spin/lights/popups
  tools. Rendered via renderer.render (no post chain) while mode==='menu'.
- Menu reduced to ONE car on a turntable: prev/next + dots + ←/→ keys, live spec
  strip, glossy paint chips, camera presets, difficulty presets. Preferences
  (car/paint/difficulty/quality) persisted in localStorage.
- AI difficulty (Cruise/Racer/Pro/Legend) scales pace/skill/boost/steer/mistake/
  rubber-band; AI intelligence upgraded with anticipatory braking over the
  braking distance + racing-line apex targeting + smarter overtaking.
- Motion blur redesigned: periphery-only radial streaks, masked off the car and
  screen centre, ramps near top speed/nitro, 8-tap jitter + chromatic streak.
- Heat haze redesigned: two rising plumes anchored at screen-projected exhaust
  tips, nitro-only. Validated GLSL with @shaderfrog/glsl-parser (both passes OK).

## V4 addendum — reverse-engineering the reference games

Reviewed the player's three Drive ZIPs: `3d-open-world-driving-game`
(src/game/{fx,audio,vehicle,game}.ts), `realistic-open-world-driving-game`
(src/game/render/post.ts), `modern-retro-racing-game` (.claude/skills game-feel
references). Adapted to our arcade feel — nothing copied wholesale:

- **Motion blur (fx.ts `MotionBlur`, mirrored in realistic `post.ts`)**:
  depth reconstruction from `uv + depth` via inverse current VP; velocity =
  `(uv − prevVP-projected uv) × uAmt`; skip pixels inside the player-car OBB
  (`uCarI` inverse car matrix, box half-extents from measured `cfg.wid/len`);
  9 jittered taps, each re-depth-tested and car-masked; `uAmt =
  clamp(0.011/dt, 0.2, 1)` only while driving in chase view. References use the
  npm `postprocessing` library + N8AO; we don't have those, so we added a
  `DepthTexture` to the three.js `EffectComposer` render target and implemented
  the blur inside our existing `GradeShader` `ShaderPass`. Crucial ordering:
  grade must run FIRST after `RenderPass` (reading `composer.readBuffer.depthTexture`
  before any pass swaps buffers) to avoid a depth-texture framebuffer feedback
  loop. `uRep = prevVP · invVP` is computed in JS float64; 10 taps, speed-gated
  with smoothstep(0.30, 0.95) × 0.65 for arcade readability.
- **Engine audio (audio.ts)**: master → DynamicsCompressor(−14 dB) →
  destination; 3 looped synthesized firing-cycle buffers at 1400/3800/7200 rpm
  (10 cycles × cylinders, per-cyl amp .82–1.18, jitter ±.045, exp(−t·150)
  impulse with two sines + filtered noise, normalized .75) → tanh(x·2.4)
  WaveShaper → lowpass(480 + rpm·.33 + throttle·3300) → gain; playbackRate =
  rpm/base, crossfade weights triangular across layers. Wind bandpass 500 Q.6,
  squeal bandpass ~950 Q8, road lowpass 210 Q.4 (offroad boost), impact =
  filtered noise sweep + sine thump. Kept our `RaceAudio` public API intact and
  added `setCharacter(engineStr, seed)` / `shift()` / offroad flag.
- **Camera (game.ts)**: velocity-yaw blend `heading + clamp(wrap(velYaw−heading),
  ±.65)·.48` smoothed with `1−exp(−dt·(4.2+s·.05))`, speed look-ahead, FOV
  scaling; plus game-feel.md trauma² shake (MAX_OFFSET ~.16, MAX_ROLL .018),
  additive FOV punch clamp ~9° decaying `exp(−dt/.2)`, gamepad dual-rumble,
  and `prefers-reduced-motion` scaling.
- **Vehicle (vehicle.ts)**: borrowed only arcade-safe ideas — 6-band gearbox
  with 0.10 s upshift torque cut + audio blip, light lift-off engine braking,
  countersteer assist `clamp(beta·.22, ±.10)·(1−.55·|steer|)` fading out with
  player input. Kept our existing arcade grip/yaw/drift model untouched.
- Validated: `python3 build.py`, `node --check`, `@shaderfrog/glsl-parser` on
  both GradeShader passes, cartest ALL 11 PASS, tracktest unchanged.

### V4 hotfix — black world screen
- Symptom: after the race starts the 3D world rendered solid black (HUD fine).
- Cause: `RenderTarget.clone()` shares the depth texture's `Source`, so the
  composer's two ping-pong buffers wrote the same GL depth texture the grade
  pass was sampling → WebGL "Feedback loop formed between Framebuffer and
  active Texture" → draws skipped.
- Fix: `splitComposerDepth()` gives the second buffer its own DepthTexture after
  the composer is created and after `setPixelRatio` (which clones again).
- Verified in headless Chromium (SwiftShader): zero feedback-loop warnings, world visible.
