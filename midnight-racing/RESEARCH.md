# RESEARCH.md — Midnight Racing Implementation Bible (Phase 1)

**Date:** 2026-12-31
**Status:** Phase 1 research complete (sandbox-authored). Runtime verification pending local GPU (see `PROGRESS.md` Phase 8).
**Rule:** Design principles reverse-engineered from public sources. **No copyrighted code, assets, names, or logos are copied.** Game name, cars (Car Design Studio originals), music, and all code are original.

> **How to read this file:** Each section gives the exact algorithm/equation/curve + tuning ranges + acceptance test. Numbers marked **(tune)** are starting points to be validated in Playwright + human playtest; numbers marked **(spec)** come from `ASSETS_CATALOG.md` spec extraction and are not guessed.

---

## 1. Camera & Sense of Speed

### 1.1 Dynamic FOV-vs-speed curve
Carbon-era racers widen FOV with speed so the world appears to rush past. Community FOV mods for Carbon confirm the design: FOV is a function of speed, acceleration, gear shifts, Nitrous, engine braking, and Speedbreaker zoom, with per-effect toggles [1](https://github.com/giovannosaur/CarbonDynamicFOV) [2](https://nfsmods.xyz/mod/7046). Our implementation (original code, same principle):

```
fov(v) = fov0 + (fovMax - fov0) * s(v)        # s(v) in [0,1]
s(v)   = smoothstep(0, vMax, v)               # or cubic-in/out per car class
fov0   = 62° (tune)   fovMax = 78–84° (tune)  vMax = top speed * 0.85 (tune)
```

- **Acceleration kick:** `+2–4°` while throttle > 0.8 and `dv/dt > 3 m/s²`, decaying in 0.4 s.
- **Nitrous kick:** `+3–5°` while Nitrous active, plus radial blur (§1.4).
- **Gear-shift pulse:** `+1.5°` for 0.25 s on shift (clutch torque cut).
- **Engine-braking dip:** `−2°` while coasting at high speed (shake softens too).
- **Speedbreaker zoom:** `−8–12°` (narrower, tunnel-vision) with smooth enter/exit 0.3 s — opposite of speed FOV, framing the turn.
- **Smoothing:** first-order lag `fov += (target − fov) * (1 − exp(−dt/τ))`, `τ = 0.12 s` (tune). Never write FOV from two systems in the same frame (the Carbon mod's "disable game's own FOV writer" lesson).

**Acceptance:** FOV at 0 km/h = `fov0 ±0.5°`; at top speed = `fovMax ±1°`; Speedbreaker narrows by ≥8°; no flicker over 60 s drive (Playwright frame log).

### 1.2 Spring-damper chase camera lag
Chase cam follows behind/above the car with lag so the car swings in turns. Model as critically-damped spring per axis (position + look-at):

```
# per axis (x, y, z of camera target offset)
accel = k * (target − pos) − c * vel
k = ω²,  c = 2ζω,  ζ = 0.7–0.9 (tune),  ω = 6–10 rad/s (tune)
pos += vel*dt;  vel += accel*dt   # semi-implicit Euler at render dt
```

- **Base offset:** `+Z 7.5 m behind, +Y 2.8 m above` (tune per car class; GT cars sit lower/wider).
- **Lateral drift swing:** while drifting, target shifts outward by `driftAngle * 1.2 m` (tune) so the car rotates in frame.
- **Look-at:** car position + forward * 4 m + up * 1.2 m, smoothed with same spring at `ω*0.7`.
- **Speed pull-back:** distance scales `1.0 → 1.15` with `s(v)` (§1.1) — camera retreats as FOV widens.

**Acceptance:** At 200 km/h in a 90° turn, camera never clips walls (collision probe); lag settles <0.5 s; no jitter at 30/60/120 FPS.

### 1.3 Micro-shake
Speed-scaled noise added **after** the game's own camera calc (Carbon mod pattern):

```
shakeAmp  = 0.15° * s(v)²          # yaw/pitch degrees (tune)
shakeFreq = 8 + 14 * s(v)  Hz      # faster the quicker you go
noise = perlin1D(t * shakeFreq) * shakeAmp   # softened ×0.4 while engine-braking
```

**Acceptance:** Shake at standstill = 0; at top speed ≤0.3° RMS; disabled in Photo Mode.

### 1.4 Radial blur / speed lines / vignette
- **Radial blur mask:** screen-space radial blur (8–16 taps) with mask `m = smoothstep(0.35, 0.9, distFromCenter) * s(v) * (1 + nitrous*0.8)`. Stronger at edges, zero at center (keeps car readable).
- **Speed lines:** 24–48 short streak sprites at screen edges, opacity `∝ s(v)³`, only above 180 km/h (tune).
- **Speedbreaker vignette:** dark vignette + slight camera shift toward turn apex + FOV narrow (§1.1). Time dilation `0.35×` (tune) with grip boost (§2.6).
- **Nitrous chromatic aberration:** per-channel radial offset `≤2 px` at edges while Nitrous active.

**Acceptance:** Each effect toggles independently in Graphics settings; screenshots show mask/strength scaling.

### 1.5 Camera modes
Chase (default), Hood, Cockpit (if interior present), Top (debug/AI view), Photo (free orbit). Each mode has its own `fov0/fovMax/offset/spring` set. Top view is used for AI spline debugging (telemetry overlay).

---

## 2. Sim-Cade Vehicle Physics

**Architecture:** Planar 3-DOF bicycle-derived model with **four Pacejka-inspired tires** (not full Magic Formula — a budget model with the same shape). Runs at **120 Hz fixed-step** in a Web Worker (see `ARCHITECTURE.md`). Visuals interpolate between steps.

### 2.1 Tire model (Pacejka-inspired)
Reference shape: `Fy = D·sin(C·atan(B·α − E·(B·α − atan(B·α))))` where `α` = slip angle, `D` = peak force (∝ load), `B/C/E` shape the curve [1](https://www.mysimulator.uk/physics/car-physics/) [2](http://www.racer.nl/reference/pacejka.htm). Our budget version per wheel:

```
# longitudinal (traction/braking)
slipRatio  = (ω·r − v_long) / max(|v_long|, 1.0)   # floored denominator (low-speed stability)
Fx_raw     = μx(slipRatio) * Fz                     # μx peaks at slipRatio ≈ 0.15–0.25 (tune)
# lateral (cornering)
slipAngle  = atan2(v_lat, max(|v_long|, 1.0))       # wheel heading vs velocity
Fy_raw     = μy(slipAngle) * Fz                     # μy peaks at 4–8° road / 10–15° drift (tune)
# friction ellipse (shared grip budget)
if (Fx/Fx_max)² + (Fy/Fy_max)² > 1: scale both down to ellipse boundary
```

- **Peak slip angle:** road tires `6°`, drift tires `12°` (tune). Past peak, force falls to sliding value `~0.7×` peak — progressive, not a cliff.
- **Load sensitivity:** grip rises **less than proportionally** with load (`μ ∝ Fz^0.8`), so load transfer reduces total axle grip (realistic; see [3](https://stellarica.io/blog/car_crash_tyres)).
- **Low-speed stability:** below 1 m/s, tires act as static friction with hard cap; semi-implicit integration at 120 Hz prevents standstill buzz (the classic Pacejka-at-zero instability [4](https://github.com/Siorki/js13kgames/wiki/2.--Car-Physics)).
- **Relaxation length:** tire force builds over `~0.3 m` of travel (first-order lag) so steering feels progressive, not instant.

**Acceptance:** Unit tests: `Fy(0)=0`, peak at 4–8°, `Fy(30°) < Fy(peak)`; friction ellipse holds under combined braking+turning; no jitter at standstill over 10 s.

### 2.2 Load transfer + anti-roll bars
```
ΔF_long = m·a_long·h / L        # forward↔rear (braking pitches forward)
ΔF_lat  = m·a_lat·h / W         # left↔right (cornering loads outer wheels)
Fz_i    = Fz_static_i ± ΔF_long ± ΔF_lat ± rollBar_i
rollBar_i = k_roll * rollAngle  # per-axle stiffness (spec/tune per car)
```

- `h` = CoG height **(spec)**, `L` = wheelbase **(spec)**, `W` = track **(spec)**, `m` = mass **(spec)**.
- Higher `h` → more transfer → less usable grip (tall GT vs low hypercar feel).
- Anti-roll bars trade roll vs. independent grip: stiff front = understeer, stiff rear = oversteer. Tuned per car class in `spec.json`.

**Acceptance:** Braking from 200 km/h shifts ≥15% load forward (telemetry); raising `h` 0.45→0.9 m measurably increases transfer (test).

### 2.3 Steering + stability
- **Speed-sensitive steering clamp:** max road-wheel angle `5.5°` at town → `0.8°` above 160 km/h (tune; prevents high-speed crabbing [5](https://andersonmancini.dev/blog/vehicle-physics)).
- **Turn assist (arcade layer):** target yaw rate `ω_target = steer · min(v·tanδmax/L, a_lat_max·g/v)` with `a_lat_max ≈ 2.3 g` (tune); yaw torque chases it. Sideways push removes lateral velocity so the car goes where it points.
- **Counter-steer stability:** when rear slip exceeds front by threshold, steering assist adds counter-torque (catches slides, enables drift holding).

### 2.4 Drift assist & counter-steer
- **Initiation:** handbrake or throttle lift + steering above 43 km/h (tune) breaks rear loose (rear `μ` scaled to 20%).
- **Hold:** heading controller holds drift angle; full throttle maintains speed, lifting sheds `~20 km/h/s`.
- **Scoring:** drift points `∝ driftAngle · speed · time`, banked on straighten; crash voids bank.
- **Surfaces:** drift grip multiplier per surface (§2.7) — gravel/snow drift longer, wet drift twitchier.

**Acceptance:** Drift holds >3 s at 80 km/h with counter-steer; scoring accrues; exiting drift returns grip without snap.

### 2.5 Nitrous thrust curves
```
F_nitro = P_nitro * (1 − v/vTop) * tankLevelFactor   # fades near top speed
tank: drains in ~4.5 s full use; refills at high speed + drifting + drafting
```

- **Feel:** push along heading (not per-wheel), so it adds speed without adding yaw (arcade layer at CoM [5](https://andersonmancini.dev/blog/vehicle-physics)).
- **Balance:** Nitrous gives speed but **does not** trigger rubber-banding as much as raw speed (Carbon/Most Wanted community finding [4](https://www.reddit.com/r/needforspeed/comments/brl998/most_wanted_pink_slip_rubber_banding_catch_up/)) — our catch-up (§3.3) keys on position, not Nitrous use.

### 2.6 Speedbreaker (time dilation + grip)
- **Effect:** world time `0.35×` (tune), player grip `+25%` (tune), steering authority `+40%`, FOV narrow + vignette (§1.4).
- **Cost:** drains meter; refills by driving. Inertia unchanged (you still carry speed — "won't change your inertia" [5](https://www.ign.com/wikis/need-for-speed-carbon/Basics)).
- **Use:** save missed turns, dodge traffic/roadblocks. Overuse costs time (slow-mo is slower).

**Acceptance:** Time dilation factor logged; grip boost verified by turning radius test; meter drains/refills.

### 2.7 Surface friction multipliers
| Surface | μ scale (tune) | Drift | Notes |
|---|---|---|---|
| Dry asphalt | 1.00 | baseline | Reference |
| Wet asphalt | 0.55–0.70 | twitchier, longer | + puddle aquaplane patches |
| Snow | 0.35–0.50 | long, low speed | + accumulation visuals |
| Gravel | 0.45–0.60 | loose, rally feel | Strata X-03 home surface |
| Ice (puddle freeze) | 0.15–0.25 | very slidey | Rare; storm aftermath |

Weather (§4) lerps μ smoothly; audio (§7) switches tire timbre per surface.

### 2.8 Powertrain (from spec)
- Torque curve + gear ratios **(spec)** → per-gear thrust; automatic with clutch torque cut on shift (0.15 s) + rev-match blip.
- Turbo cars: boost builds with lag `τ = 0.4–0.8 s` (tune); supercharged: linear with RPM; EV/hybrid: instant fill + regen braking.
- Drag: `F_drag = ½·ρ·Cd·A·v²` (`Cd` **(spec)**) + rolling resistance. Top speed emerges, not scripted.

---

## 3. AI & Wingman Systems

### 3.1 Spline + lookahead + avoidance
- **Track as spline:** Catmull-Rom through control points, resampled every 0.5 m. Every query ("where am I?") returns lap distance + lateral offset — one answer drives laps, positions, kerbs, surface, steering (proven pattern [1](https://www.meshy.ai/tutorials/make-a-racing-game-with-ai)).
- **Steering:** aim point ahead on spline; lookahead distance `∝ speed` (shorter in tight bends — looking far in bends aims across the road).
- **Racing line:** aim shifts to inside of coming curve; per-rival weave offset so no two take the same line.
- **Avoidance:** short-range obstacle check (traffic, rivals, walls) within braking distance; overtake mode seeks a safe window across track width when speed advantage exists [2](https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter38_An_Architecture_Overview_for_AI_in_Racing_Games.pdf).
- **Grip discipline:** AI brakes in time, corners near the limit but never past it (past-limit AI slides and loses time, breaking balance [2](https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter38_An_Architecture_Overview_for_AI_in_Racing_Games.pdf)).

**Acceptance:** AI completes laps without wall contact >95%; overtake success rate logged; no pileups at first corner (grid spread + single-file entry).

### 3.2 Canyon duel proximity scoring
- **Metric:** proximity = time gap + lateral distance + closing speed to rival ahead.
- **Score:** `proximityScore = w1·(1/gap) + w2·(1/lateral) + w3·closingSpeed` (weights tune). High score = close duel = bonus points + Nitrous refill.
- **Catch-up balance:** rival pace adjusts to keep duels close but fair (§3.3).

### 3.3 Rubber-banding vs fair pace (hybrid — Carbon lesson)
Pure rubber-banding (speed multiplier 0.9–1.05 by distance [1](https://www.meshy.ai/tutorials/make-a-racing-game-with-ai)) keeps fields together but feels unfair when visible (GTA 6 complaints [5](https://www.gtabase.com/gta-6/articles/how-to-win-races-more-often-in-gta-6)). GameAIPro's system: dead zone near player (no effect), linear effect beyond, capped far effect; combine **skill adjustment** (brake earlier, corner slower) + **power adjustment** (only when skill maxed/minned) [3](https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter42_A_Rubber-Banding_System_for_Gameplay_and_Race_Management.pdf).

**Our hybrid:**
- **Dead zone:** ±40 m (tune) — no effect (no visible cheating in close fights).
- **Skill band:** beyond dead zone, rival skill `0.85–1.15` by gap (braking points, corner speed, throttle ramp).
- **Power band:** only if skill saturates, add `±5%` power.
- **First-place rule:** leader gets max negative banding but never slower than 90% pace (no lapping weirdness); banding disables on lapped cars.
- **Race start:** banding disabled until first corner cleared (prevents bunching).

**Acceptance:** Player wins ~40–60% vs mid AI over 20 races; no visible speed jumps within dead zone (telemetry).

### 3.4 Traffic spawning
- **Density:** per-biome (Urban high, Highway medium, Canyon low).
- **Spawn:** ahead of player outside view, despawn behind; simple lane-follow + brake for player/rivals.
- **Interaction:** traffic counts for near-miss bonuses; collisions slow player (no damage model in arcade).

### 3.5 Wingman roles (state machines + cooldowns)
From Carbon's crew design (Blocker/Drafter/Scout + garage skills [5](https://www.ign.com/wikis/need-for-speed-carbon/Basics)) — original implementation:

| Role | State machine | Effect | Cooldown |
|---|---|---|---|
| **Scout** | `IDLE → SCAN (find shortcut) → MARK (route hint) → IDLE` | Reveals shortcut route (minimap + light-walls adjust) | 30 s (tune) |
| **Drafter** | `IDLE → POSITION (ahead of player) → SLIPSTREAM (player in wake) → RELEASE` | Slipstream drag −15% (tune) + Nitrous refill | 20 s (tune) |
| **Blocker** | `IDLE → POSITION (behind player) → INTERCEPT (rival behind) → RECOVER` | Sacrifices position to block/slow rival behind | 45 s (tune) |

- **HUD:** cooldown radial + prompt ("Scout ready — press X").
- **Garage skills** (passive, hired crew): Fixer (heat), Fabricator (kits), Mechanic (prices) — progression only, no in-race effect.

**Acceptance:** Each role triggers, shows cooldown, and produces measurable effect (slipstream speed delta, shortcut time delta, rival slowdown).

---

## 4. Progression, World & Modes

### 4.1 World structure (three interconnected biomes)
- **Urban District:** dense grid, neon storefronts, alleys, parking decks, elevated rail. Base: Blosm OSM blockout + procedural dressing (§6). Drivable at street level; decks/rail are visual + collision boundaries.
- **Highway:** multi-lane expressways, stacked interchanges, acoustic tunnels (reverb §7), gantries. Connects Urban ↔ Canyon via on-ramps.
- **Mountain Canyon:** narrow switchbacks, cliff drop-offs, breakable guardrails, overlooks. Erosion-noise cliffs (§6). Canyon Duel home.
- **Interconnection:** one continuous map (no loading between biomes); streaming chunks (§6). Fast-travel via Map screen.

### 4.2 Modes
| Mode | Rules | Win condition |
|---|---|---|
| **Free Roam** | Open world, traffic, no timer | Explore / photo |
| **Sprint** | Point-to-point, traffic | First to finish |
| **Circuit** | Laps, traffic | First after N laps |
| **Drift** | Score zones, no finish order | Highest drift score |
| **Canyon Duel** | 1v1, proximity scoring (§3.2), no traffic | Win duel (gap + proximity) |
| **Highway Battle** | High-speed, traffic, Nitrous focus | First to finish |
| **Photo Mode** | Paused world, free camera, path tracing (§6) | N/A (stills) |

### 4.3 Progression
Territory flow (Carbon-style districts unlock by winning events) → currency → car purchases/upgrades (engine, tires, Nitrous, aero) → crew hiring (Wingmen). All progression is local (localStorage + save file); no server.

---

## 5. UI, HUD & Showroom Flow

### 5.1 Midnight HUD hierarchy
- **Primary (always):** speed (large), RPM tach (arc), gear, Nitrous bar, Speedbreaker bar.
- **Secondary (contextual):** minimap with route/rivals, position, lap/time, drift score, canyon gap, Wingman cooldown.
- **Tertiary (events):** near-miss, drift bank, duel proximity, traffic warnings.
- **Style:** high-contrast white/cyan on dark navy; amber for warnings; magenta for Nitrous. Readable at 120 km/h glance (≥24 px numerals).

### 5.2 Screens & transitions
Intro → Title → Main Menu → Mode Select → Map → Showroom → Garage → Wingman → Settings → Loading → Pause → HUD → Results → Credits. Transitions: 3D camera dolly + fade (Carbon-style atmospheric), not hard cuts. Loading shows progress + tips.

### 5.3 Showroom (11 cars)
Cinematic 3D showroom: turntable, orbit camera, livery/paint/clearcoat preview, stats (power, weight, top speed, handling bars from `spec.json`), audio preview (rev button plays that car's profile). Live 3D preview architecture: same renderer/scene as game, separate camera + lighting rig.

### 5.4 Settings live preview
Graphics settings embed a small live 3D viewport (same scene, orbit camera) so every toggle visibly updates immediately (mission requirement). Audio sliders map to buses (§7). Controls screen supports full rebinding (keyboard + gamepad).

---

## 6. Graphics & WebGPU Path Tracing

### 6.1 Driving pipeline (hybrid raster + compute)
- **Renderer:** Three.js `WebGPURenderer` (r188) + TSL nodes. Forward+ with clustered lights (neon/streetlamps as instanced emissives + point lights, capped per cluster).
- **Meshlets + GPU culling:** three.js r185+ ships `MeshletDrawingPipeline` (PR 35191): CPU builds meshlets (≤192 verts, 64 tris, 6 LOD levels), GPU compute culls per-object (frustum + LOD by projected error) then per-cluster (cone + frustum + Hi-Z), indirect draw [4](https://ai.thesatyajit.com/articles/threejs-meshlets). Our pipeline: Blender exports meshlets → Three.js culls → telemetry counts survivors/culled. **Approximation note:** WebGPU has no hardware mesh shaders, so three.js uses compute + indirect draw (documented in `ARCHITECTURE.md`).
- **CSM:** 4 cascades, 2048² depth atlas, PCF 5×5 + PCSS for near cascades, texel snapping (zero swimming) [2](https://github.com/Maximilian-Winter/Shoonyakasha/pull/8) [3](https://www.carlospohlod.com/blog/building-a-powerful-3d-game-engine-with-ruby).
- **GTAO:** horizon-based, half-res + bilateral blur, applied to IBL with multi-bounce fit [2](https://github.com/Maximilian-Winter/Shoonyakasha/pull/8).
- **IBL:** prefiltered cubemap from sky + neon; updated on time/weather change.
- **Volumetrics:** headlight cones (spot + fog scattering), god rays (half-res raymarch vs shadow map), city haze (light-shaft map [1](https://www.adriancourreges.com/blog/2015/11/02/gta-v-graphics-study/)).
- **Atmosphere:** raymarched sky (stars/moon at midnight), scattering by time-of-day, volumetric clouds (2D noise + depth fade).
- **Post:** bloom (Karis-averaged, half-res 6-mip), ACES tonemapping, auto-exposure (log-luminance histogram), TAA/FXAA, radial blur + chromatic aberration (§1.4).

### 6.2 Photo/Garage path tracing (progressive + denoiser)
- **Tracer:** WebGPU path tracer over the **same meshlet hierarchy** the rasterizer draws (no CPU BVH rebuild per frame — static hierarchy per mesh, TLAS over instances rebuilt per frame) [1](https://github.com/miguelmyers8/Nanite-Path-Tracing).
- **Accumulation:** progressive samples/pixel, 3 bounces (tune), reset on camera/light/material change.
- **Denoiser:** Open Image Denoise (OIDN) via WebGPU (`three-gpu-pathtracer` + `oidn-webgpu`) with albedo/normal aux buffers [2](https://github.com/gkjohnson/three-gpu-pathtracer/blob/main/src/webgpu/API.md), or TSL Denoiser nodes [3](https://pmndrs.github.io/denoiser/docs/guides/three-and-tsl).
- **Use:** Photo Mode stills + Garage renders. Driving mode never path-traces (perf).

### 6.3 Simulation & effects
- **Ripple PDE:** puddle ripples (rain + tire) via height-field wave equation on GPU.
- **Wave shader:** water in puddles/tunnels (vertex displacement + normal perturb).
- **Erosion noise:** canyon cliffs via fBm + thermal erosion approximation baked in Blender, refined in shader.
- **Heat haze:** exhaust/Nitrous/asphalt distortion (screen-space refraction by noise).
- **POM:** parallax occlusion mapping for road markings/curb detail.
- **Foliage translucency:** canyon vegetation backlit (wrapped diffuse).

### 6.4 Budgets (Ultra, 1440p, discrete GPU — tune after local audit)
| Budget | Target |
|---|---|
| Frame time | ≤16.6 ms (60 FPS) driving; ≥30 FPS minimum |
| Draw calls | ≤400 (meshlet indirect batches) |
| Triangles | ≤3M visible (meshlet-culled) |
| VRAM | ≤6 GB (textures + meshlets + RTs) |
| Physics | ≤2 ms (120 Hz worker) |
| Audio | ≤5 ms (AudioWorklet) |

---

## 7. Procedural/Hybrid Car Audio DSP

**Engine:** Web Audio API + `AudioWorkletProcessor` at 48 kHz (off main thread). All voices synthesized — **no sample packs** (zero-bloat, telemetry-driven [1](https://github.com/armanLatvija/Dinamika)). Per-car `audio-profile.json` from `spec.json` (cylinders, aspiration, gears, redline).

### 7.1 Engine synthesis (harmonic + granular)
- **Crank-angle pulses:** each cylinder fires at its phase offset in the 720° four-stroke cycle (cross-plane V8 burble vs flat-plane scream emerges from firing order [2](https://dev.to/penny_kevin/how-i-built-a-real-time-48khz-web-audio-engine-sound-synthesizer-3d-cutaway-in-the-browser-43i4)).
- **Fundamental:** `f_fire = (RPM/60) × (cylinders/2)` for 4-stroke. Harmonic stack (8–16 partials) with per-part gains (intake/exhaust/mechanical).
- **Layers:** intake (filtered noise + resonance), exhaust (harmonic drone + rasp), mechanical (valvetrain tick + gear whine ∝ wheel speed).
- **Load:** throttle crossfades intake↔exhaust mix; off-throttle overrun adds deceleration rasp.
- **Limiter:** ignition cut + bounce at redline **(spec)**; **shift:** torque cut + bang; **backfire:** pops on lift-off (exhaust temp model).
- **Granular alternative:** one recorded sweep cut into cycle grains, played by RPM (follows fast changes without loop phasing [5](https://github.com/aether-lang-dev/ae3d/issues/1262)). Our hybrid: harmonic base + granular texture for mechanical detail.

### 7.2 Forced induction & EV
- **Turbo:** spool whine (compressor pitch ∝ boost) with lag `τ` (§2.8); **BOV flutter** on lift-off (rapid AM bursts).
- **Supercharger:** gear whine (linear with RPM) + straight-pipe rasp.
- **EV/hybrid:** inverter whine (high-frequency harmonics, pitch ∝ motor RPM) + granular friction; no exhaust layer. Hybrid blends both by power split.

### 7.3 Nitrous / tires / world
- **Nitrous:** activation punch (noise burst + pitch drop), sustained hiss/roar, release tail.
- **Tires:** filtered noise + tonal squeal per wheel by slip angle/ratio/load/surface (asphalt vs gravel rumble [1](https://github.com/armanLatvija/Dinamika)); drift howl (sustained high slip).
- **Wind:** speed-scaled filtered noise + cabin resonance.
- **Impacts/scraping/guardrail breaks:** transient bursts + metal resonance; break = crunch + debris ticks.
- **Tunnel reverb:** convolution (measured IR) or FDN (feedback delay network) when in tunnel; **Doppler** pitch-shift on traffic/rivals (`f' = f·c/(c∓v)`).
- **Rain/thunder:** rain patter (filtered noise ∝ intensity); thunder (low rumble + delay by distance, directional pan).

### 7.4 Buses & sliders
Master / Engine / Tires-FX / Environment / Music / UI — independent gains, all wired. Music: original procedural adaptive (menu = sparse, race = driving, duel = intense) or properly licensed tracks; UI SFX: crisp clicks/hover/confirm.

**Acceptance:** 11 distinct voices (blind A/B test); per-layer sliders audible; DSP unit tests (firing freq, limiter, BOV timing) pass; no clicks/pops at any RPM sweep.

---

## Bibliography (public sources consulted)
- Carbon Dynamic FOV mod (FOV-vs-speed design) [1](https://github.com/giovannosaur/CarbonDynamicFOV) [2](https://nfsmods.xyz/mod/7046)
- Pacejka Magic Formula references [1](https://www.mysimulator.uk/physics/car-physics/) [2](http://www.racer.nl/reference/pacejka.htm) [3](https://stellarica.io/blog/car_crash_tyres) [4](https://github.com/Siorki/js13kgames/wiki/2.--Car-Physics) [5](https://andersonmancini.dev/blog/vehicle-physics)
- Carbon basics (Nitrous/Speedbreaker/Wingmen) [5](https://www.ign.com/wikis/need-for-speed-carbon/Basics)
- Racing AI architecture (spline/lookahead/balance) [2](https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter38_An_Architecture_Overview_for_AI_in_Racing_Games.pdf)
- Rubber-banding system [3](https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter42_A_Rubber-Banding_System_for_Gameplay_and_Race_Management.pdf) [1](https://www.meshy.ai/tutorials/make-a-racing-game-with-ai) [5](https://www.gtabase.com/gta-6/articles/how-to-win-races-more-often-in-gta-6)
- Meshlets in three.js [4](https://ai.thesatyajit.com/articles/threejs-meshlets)
- Nanite path tracing on WebGPU [1](https://github.com/miguelmyers8/Nanite-Path-Tracing)
- Path tracer API + OIDN [2](https://github.com/gkjohnson/three-gpu-pathtracer/blob/main/src/webgpu/API.md)
- TSL denoisers [3](https://pmndrs.github.io/denoiser/docs/guides/three-and-tsl)
- GTA V graphics study (CSM/light shafts) [1](https://www.adriancourreges.com/blog/2015/11/02/gta-v-graphics-study/)
- CSM/GTAO/bloom pipeline [2](https://github.com/Maximilian-Winter/Shoonyakasha/pull/8) [3](https://www.carlospohlod.com/blog/building-a-powerful-3d-game-engine-with-ruby)
- Web Audio engine synthesis [1](https://github.com/armanLatvija/Dinamika) [2](https://dev.to/penny_kevin/how-i-built-a-real-time-48khz-web-audio-engine-sound-synthesizer-3d-cutaway-in-the-browser-43i4) [5](https://github.com/aether-lang-dev/ae3d/issues/1262)

*Next: `ARCHITECTURE.md` (module boundaries, workers, compute passes, budgets). Phase 1 gate: present this file + architecture and await approval before heavy buildout.*

---

## §8. Post-Processing Pipeline (Detailed)

**Architecture:** Chain of full-screen passes in screen-space. Each pass reads from previous render target, writes to new target. Final output to canvas.

### 8.1 Bloom (HDR Glow)

**Algorithm:** Karis average for bright-pass, then 6-mip downsample/upsample blur.

```typescript
// Bright-pass: extract pixels > threshold
brightPass = texture * max(0, luminance - threshold) / (luminance + 0.0001)
threshold = 1.0 (tune, HDR values > 1.0 bloom)

// Downsample chain (6 mips)
for i in 1..6:
  mip[i] = downsample(mip[i-1], filter=box, radius=2)

// Upsample chain with additive blend
for i in 5..0:
  mip[i] += upsample(mip[i+1], filter=bilinear, radius=1) * intensity

// Final composite
output = baseColor + mip[0]
intensity = 0.5 (tune, bloom strength)
```

**Implementation:** `src/render/postprocessing.ts` — `applyBloom()`

**Tuning:**
- `threshold`: 0.8-1.2 (lower = more bloom)
- `intensity`: 0.3-0.8 (strength)
- Mip count: 4-8 (quality vs performance)

**Acceptance:** Neon signs glow at night; headlights bloom; toggleable in settings; <2ms GPU time at 1080p.

### 8.2 ACES Tonemapping

**Algorithm:** Academy Color Encoding System filmic curve for HDR→LDR conversion.

```typescript
// ACES filmic curve (approximation)
function aces(x: vec3): vec3 {
  const a = 2.51;
  const b = 0.03;
  const c = 2.43;
  const d = 0.59;
  const e = 0.14;
  return clamp((x*(a*x+b))/(x*(c*x+d)+e), 0.0, 1.0);
}

output = aces(hdrColor * exposure)
exposure = 1.0 (tune, auto-exposure adjusts this)
```

**Implementation:** `src/render/postprocessing.ts` — `applyTonemapping()`

**Acceptance:** No clipping in bright areas (sun, neon); shadows retain detail; matches reference renders.

### 8.3 Auto-Exposure (Eye Adaptation)

**Algorithm:** Log-luminance histogram → average → smooth transition to target exposure.

```typescript
// Compute log luminance
luminance = dot(color, vec3(0.2126, 0.7152, 0.0722))
logLum = log2(max(luminance, 0.0001))

// Histogram (256 bins)
histogram[bin(logLum)]++

// Average (weighted)
avgLogLum = sum(histogram[i] * i) / sum(histogram)
targetExposure = middleGray / exp2(avgLogLum)
middleGray = 0.18 (tune, standard middle gray)

// Smooth transition (eye adaptation)
exposure += (targetExposure - exposure) * (1 - exp(-dt / adaptationTime))
adaptationTime = 1.5 (tune, seconds to adapt)
```

**Implementation:** `src/render/postprocessing.ts` — `updateAutoExposure()`

**Acceptance:** Driving from tunnel to bright: exposure adjusts over ~1.5s; no sudden jumps; toggleable.

### 8.4 Temporal Anti-Aliasing (TAA)

**Algorithm:** Jitter sample positions over time, blend with history buffer.

```typescript
// Jitter projection matrix (Halton sequence)
jitter = halton(frameCount % 8) * texelSize
projMatrix = applyJitter(projMatrix, jitter)

// Sample current frame
currentColor = sample(scene, jitteredUV)

// Reproject to previous frame
prevUV = reproject(currentUV, prevViewProj, currViewProj)
prevColor = sample(historyBuffer, prevUV)

// Blend (neighborhood clamping to reject ghosts)
blendWeight = 0.1 (tune, higher = more stable, more blurry)
output = mix(currentColor, prevColor, blendWeight)
```

**Implementation:** `src/render/postprocessing.ts` — `applyTAA()`

**Acceptance:** No shimmering on edges; sub-pixel detail preserved; <3ms GPU time; toggleable (TAA/FXAA/off).

### 8.5 FXAA (Fallback)

**Algorithm:** Fast approximate AA — edge detection + blur along edges.

```typescript
// Luminance edge detection
lum[5] = dot(color[5], vec3(0.299, 0.587, 0.114))
edgeH = abs(lum[7] - lum[3])
edgeV = abs(lum[1] - lum[5])

// Blur along edge direction
if (edgeH > edgeV):
  blurDir = vec2(1, 0)
else:
  blurDir = vec2(0, 1)

output = sample along blurDir * 0.5
```

**Implementation:** `src/render/postprocessing.ts` — `applyFXAA()`

**Acceptance:** Cheaper than TAA (<1ms); visible on thin edges; toggleable.

---

## §9. Weather System (Detailed Algorithms)

### 9.1 Weather State Machine

**States:** Clear → Overcast → Rain → Storm → Snow → Fog (transitions lerp over time).

```typescript
interface WeatherState {
  current: WeatherType;
  target: WeatherType;
  transition: number; // 0-1 (progress toward target)
  intensity: number;  // 0-1 (rain amount, fog density)
}

// Transition durations (seconds)
const TRANSITIONS = {
  "clear->overcast": 60,
  "overcast->rain": 30,
  "rain->storm": 20,
  "storm->rain": 40,
  "rain->clear": 50,
  "clear->snow": 45,
  "snow->clear": 60,
  "clear->fog": 30,
  "fog->clear": 40,
};
```

**Implementation:** `src/world/weather.ts` — `stepWeather()`

### 9.2 Rain System

**Particles:** 2000 rain drops (instanced billboards), velocity = 15 m/s downward + wind offset.

```typescript
// Per particle
position += velocity * dt
if (position.y < 0):
  position.y = 100 + random() * 50  // respawn at top
  position.xz = camera.xz + randomOffset()  // around camera

// Splash on ground
if (hitGround):
  spawn splash particle (ring, 0.2s lifetime)
```

**Visuals:**
- Streak length = velocity * 0.1 (motion blur)
- Opacity = intensity * 0.8
- Wind offset = windVector * 0.5

**Audio:** Rain volume = intensity * 0.6 (filtered noise, high-pass 2kHz).

**Physics:** Surface μ lerps to wet (0.55-0.70).

### 9.3 Snow System

**Particles:** 1500 snowflakes (instanced quads), velocity = 2 m/s downward + turbulence.

```typescript
// Per particle (flake drift)
position += velocity * dt
velocity.x += perlinNoise(time, position.y) * 0.5  // horizontal drift
velocity.z += perlinNoise(position.y, time) * 0.5

if (position.y < 0):
  position.y = 80 + random() * 20
  position.xz = camera.xz + randomOffset()
```

**Visuals:**
- Size = 0.05-0.15 m (random)
- Rotation = random (tumbling)
- Opacity = intensity * 0.7

**Accumulation:** Snow builds up on surfaces (shader blend: baseTexture → snowTexture by height/normals).

**Audio:** Muffled wind (low-pass filtered noise).

**Physics:** Surface μ = 0.35-0.50 (snow grip).

### 9.4 Fog System

**Volumetric fog:** Exponential height fog + distance fog.

```typescript
// Height fog (denser near ground)
heightDensity = exp(-position.y * 0.1) * fogDensity

// Distance fog (exponential)
distanceFactor = 1 - exp(-distance * fogDensity * 0.01)

// Combined
fogFactor = heightDensity * distanceFactor
outputColor = mix(sceneColor, fogColor, fogFactor)
```

**Visuals:**
- Fog color = sky color (matches atmosphere)
- Density = intensity * 0.02 (tune)
- Scatters light (headlights visible in fog)

**Audio:** Muffled ambience (low-pass filter on environment bus).

**Physics:** No grip change (fog = condensation, not slippery).

---

## §10. Collision Detection (Detailed)

### 10.1 Broad Phase (Spatial Hashing)

**Grid:** 10m × 10m cells (tune per world scale).

```typescript
interface SpatialHash {
  cellSize: number;
  cells: Map<string, Collider[]>;
}

function hashKey(x: number, z: number): string {
  const cx = Math.floor(x / cellSize);
  const cz = Math.floor(z / cellSize);
  return `${cx},${cz}`;
}

// Insert collider
function insert(collider: Collider): void {
  const [minX, minZ] = collider.bounds.min;
  const [maxX, maxZ] = collider.bounds.max;
  
  for (let x = minX; x <= maxX; x += cellSize):
    for (let z = minZ; z <= maxZ; z += cellSize):
      const key = hashKey(x, z);
      cells.get(key).push(collider);
}

// Query overlapping colliders
function query(bounds: Bounds): Collider[] {
  const result = [];
  // Check all cells overlapping bounds
  for (let x = bounds.min.x; x <= bounds.max.x; x += cellSize):
    for (let z = bounds.min.z; z <= bounds.max.z; z += cellSize):
      const key = hashKey(x, z);
      result.push(...cells.get(key));
  return result;
}
```

**Acceptance:** Query returns all colliders overlapping bounds in <0.1ms.

### 10.2 Narrow Phase (AABB vs Sphere)

**Vehicle:** Bounding sphere (radius = 2.5m, tune per car).
**World:** AABB (axis-aligned bounding box) per object.

```typescript
function sphereVsAABB(sphere: Sphere, aabb: AABB): Collision | null {
  // Find closest point on AABB to sphere center
  const closest = clamp(sphere.center, aabb.min, aabb.max);
  
  // Check distance
  const dist = length(closest - sphere.center);
  if (dist < sphere.radius):
    const normal = normalize(sphere.center - closest);
    const penetration = sphere.radius - dist;
    return { normal, penetration };
  
  return null;
}
```

**Acceptance:** Collision detected when sphere intersects AABB; normal points away from surface; penetration depth accurate.

### 10.3 Collision Response

**Vehicle vs World:** Slide along surface (no bounce in arcade mode).

```typescript
function resolveCollision(vehicle: Vehicle, collision: Collision): void {
  // Push vehicle out of collision
  vehicle.position += collision.normal * collision.penetration;
  
  // Remove velocity into surface
  const velIntoSurface = dot(vehicle.velocity, collision.normal);
  if (velIntoSurface < 0):
    vehicle.velocity -= collision.normal * velIntoSurface;
  
  // Apply friction (reduce lateral velocity)
  const lateralVel = vehicle.velocity - dot(vehicle.velocity, collision.normal) * collision.normal;
  vehicle.velocity -= lateralVel * 0.3;  // 30% friction
}
```

**Acceptance:** Vehicle slides along walls; no sticking; no tunneling at 200 km/h (continuous collision detection).

---

## §11. Performance Optimization (Detailed)

### 11.1 Draw Call Batching

**Instancing:** Same mesh + different transforms = 1 draw call.

```typescript
// Example: 100 streetlamps
const lampGeometry = loadGLB("streetlamp.glb");
const lampMaterial = new MeshStandardMaterial({...});
const lampMesh = new InstancedMesh(lampGeometry, lampMaterial, 100);

for (let i = 0; i < 100; i++):
  const matrix = computeTransform(positions[i]);
  lampMesh.setMatrixAt(i, matrix);

// Result: 1 draw call for 100 lamps
```

**Acceptance:** 100 lamps = 1 draw call (telemetry confirms).

### 11.2 Texture Atlasing

**Atlas:** Multiple small textures packed into one 2048×2048 texture.

```typescript
// Example: 16 building facades (512×512 each)
const atlas = new TextureAtlas(2048, 2048);
for (let i = 0; i < 16; i++):
  atlas.addTexture(facade[i], x: (i%4)*512, y: Math.floor(i/4)*512);

// UV remap
building.material.map = atlas.texture;
building.material.map.offset = atlas.getOffset(i);
building.material.map.repeat = atlas.getRepeat(i);
```

**Acceptance:** 16 buildings = 1 texture bind (reduces state changes).

### 11.3 LOD (Level of Detail)

**3 LOD levels:** LOD0 (full), LOD1 (50% tris), LOD2 (20% tris).

```typescript
function selectLOD(distance: number): LODLevel {
  if (distance < 50): return LOD0;
  if (distance < 150): return LOD1;
  return LOD2;
}

// Per mesh, per frame
const distance = length(mesh.position - camera.position);
mesh.geometry = lodLevels[selectLOD(distance)];
```

**Acceptance:** Distant objects use low-poly LOD; no popping (smooth transition at boundaries); 50% triangle reduction at >150m.

---

## §12. Testing Strategy (Detailed)

### 12.1 Unit Tests (Node.js, Vitest)

**Coverage:** Physics, AI, audio, state machine, scoring systems.

```typescript
// Example: Pacejka tire model
test("Fy(0) = 0", () => {
  const Fy = lateralTireForce(0, testTire, 3000, 1.0);
  expect(Fy).toBeCloseTo(0, 1);
});

test("Fy peaks at slip angle", () => {
  const Fy1 = lateralTireForce(0.05, testTire, 3000, 1.0);
  const Fy2 = lateralTireForce(0.15, testTire, 3000, 1.0);
  expect(Fy2).toBeGreaterThan(Fy1);
});
```

**Target:** 80%+ line coverage for `physics/`, `ai/`, `audio/`.

### 12.2 Integration Tests (Playwright + WebGPU)

**Scenario:** Full race simulation (spawn car, drive 1 lap, check telemetry).

```typescript
test("Race completes without errors", async () => {
  await page.goto("http://localhost:5173");
  await page.click("#start-race");
  
  // Wait for lap completion
  await page.waitForSelector("[data-lap='1/3']");
  
  // Check no console errors
  const errors = await page.evaluate(() => window.consoleErrors);
  expect(errors).toHaveLength(0);
  
  // Check telemetry
  const fps = await page.evaluate(() => window.telemetry.fps);
  expect(fps).toBeGreaterThan(30);
});
```

**Target:** All 7 race modes complete without errors; FPS > 30 at 1080p.

### 12.3 Visual Regression Tests (Playwright Screenshots)

**Baseline:** Reference screenshots for each screen/biome/weather.

```typescript
test("Urban district matches reference", async () => {
  await page.goto("http://localhost:5173/urban");
  const screenshot = await page.screenshot();
  expect(screenshot).toMatchImageSnapshot({
    customSnapshotsDir: "./test/snapshots",
    failureThreshold: 0.01,  // 1% difference allowed
  });
});
```

**Target:** All biomes × weathers × times-of-day match baselines within 1% threshold.

---

## §13. Deployment & Build Pipeline

### 13.1 Build Optimization

**Vite config:**
```typescript
export default defineConfig({
  build: {
    target: "es2022",
    minify: "terser",
    terserOptions: {
      compress: {
        drop_console: true,
        drop_debugger: true,
      },
    },
    rollupOptions: {
      output: {
        manualChunks: {
          three: ["three"],
          vendor: ["@webgpu/types"],
        },
      },
    },
  },
});
```

**Result:** Production bundle ~860KB (three.js: 190KB, app: 670KB).

### 13.2 Asset Optimization

**Textures:** Compress to WebP (lossy, quality 85%) → 50% size reduction.
**Models:** glTF Draco compression → 70% size reduction.
**Audio:** OGG Vorbis (quality 0.6) → 80% size reduction.

### 13.3 CDN Deployment

**Static hosting:** Vercel / Netlify / GitHub Pages.
**Cache headers:** Immutable assets (hashed filenames) → `Cache-Control: max-age=31536000`.
**Compression:** Brotli for HTML/JS/CSS → 30% smaller than gzip.

**Target:** Initial load < 3s on 10 Mbps connection.

