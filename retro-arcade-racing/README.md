# 🏁 Sunset Coast Grand Prix — Cala del Sol

Retro arcade racing with modern graphics, in **one HTML file** (`index.html`).
Stars the **full 11-car Car Design Studio collection** from the player's Google
Drive — the latest generation of every model — on a purpose-designed circuit.

Open `index.html` in any modern browser. No server, no install, no network.

## The garage — all 11 of your cars

| Car | Character | Top speed |
| --- | --- | --- |
| 🏁 Tidewater “63” | Oval-track GT racer, works teal & ivory | 220 km/h |
| 🛻 Tamarack “62” | Trans-Am muscle, flame livery | 223 km/h |
| 🚗 Lumen C-05 II | Pop-up headlight coupé (press **H**) | 232 km/h |
| 🌙 Vesper K-04 II | RIFT race coupé | 238 km/h |
| 🌀 Vane 02 II | KAIRO sprint roadster, honey lights | 230 km/h |
| 🍊 Aeris R09 II | Papaya satin speedster | 241 km/h |
| 🦇 Noctis G12 III | Oxblood lacquer hyper-GT | 248 km/h |
| 🌊 Sola S06 II | Verde marina roadster | 227 km/h |
| 🏜️ Strata X03 II | Dune ivory raid truck | 209 km/h |
| 🔥 Forma P16 II | Rosso rame prototype | 245 km/h |
| 👑 Regalia L08 | Teal & ivory two-tone luxury GT | 218 km/h |

Every car keeps its studio paint, clearcoat, liveries, light signatures and
pop-up mechanisms. Each has a paint shop (stock + 6 liveries) and its own
measured wheelbase / wheel radius / headlight / exhaust anchors.

### Model pipeline (why it's smooth now)
Raw Drive GLBs totalled ~190 MB and up to **1.46 M triangles per car**.
Each was processed with `@gltf-transform/cli`: `prune → weld → simplify →
meshopt` (Tamarack's 11 MB of textures also resized to 1024²). Result:
**34.3 MB total, ≤ 305 k tris per car**, meshopt-compressed for fast decode.
At load, a generic measured auto-rig finds the four wheel anchors, builds
steer/spin pivots at the true centres (calipers steer but never spin), merges
static bodywork *and each wheel assembly* by material — **47–153 draw calls
per car** instead of 1000+. All 11 rigs are validated headlessly in Node
(pivot placement, grounding, nose direction, wheelbase).

## The circuit — Cala del Sol (2.76 km)

Blocked out from real corner types and validated with the same
curvature/braking model the AI drives (level-design skill):

- **500 m start/finish straight** along the coast (246 km/h)
- **T1** medium left (142 km/h) → north chute climbing into the foothills
- **T2 “Faro” hairpin — 47 km/h**, with 100 m / 50 m brake boards
- **Uphill esses** through the mountain pass (light shafts)
- **T3 sweeper** → infield straight with its own grandstand
- **T4 stadium left over a blind crest** (58 m summit)
- **T5/T6 south bowl** + final kink onto the straight

Red/white curbs only through real corners; boost pads auto-placed on the three
longest full-throttle stretches (never inside a braking zone); tire stacks and
cones at the slow apexes; two grandstands; village, palms, pines, POM rocks,
wave-shader ocean, ray-marched clouds, scattering sky + PMREM IBL.

## The garage — your Ignition Studio, in-game

The menu is a bright product-viewer styled after your own **Car Design Studio
"Ignition Studio"** HTML pages: light gray-blue cyclorama, neutral room IBL,
soft key shadow, blue stage rings. No wall of cards — one car on a turntable:

- **‹ › arrows / ← → keys / dots** flip through all 11 cars; name, tag, spec
  strip (VMAX · 0–100 · length · engine) update live.
- **Finish** well: glossy studio paint chips (stock + 6 liveries) applied live.
- **Camera** presets (¾ Front / Side / ¾ Rear / Low) + drag-orbit, scroll-zoom,
  double-click reset, pinch on touch.
- **Tool buttons**: turntable spin, headlights, pop-up lights (Lumen), reset view.
- **Rivals** difficulty: **Cruise / Racer / Pro / Legend**.
- Car, paint, difficulty and quality are remembered between sessions.

## Rival intelligence + difficulty

Four tiers scale pace, cornering confidence, boost aggression, steering gain and
mistake rate. The AI itself got smarter at every tier: **anticipatory braking**
(scans the braking distance and slows *before* the Faro hairpin instead of
reacting late), **racing-line apex targeting**, cleaner overtaking, and boost
saved for straights. Per-driver personality keeps a grid pecking order;
rubber-banding is strong on Cruise and nearly off on Legend so a fast rival can
build a real gap.

## Effects & feel — reverse-engineered from the reference games

- **True motion blur (V4)**: depth-reprojection camera blur learned from the
  realistic open-world driving reference. The composer's render target carries
  a `DepthTexture`; each pixel's world position is reconstructed via the
  inverse view-projection matrix, reprojected through **last frame's** VP, and
  smeared along its real screen velocity with 10 jittered taps (clamped to 3 %
  of screen). Forward speed naturally streaks radially from the vanishing
  point; cornering smears sideways. The **player car's oriented bounding box is
  masked out** both at the centre pixel and per tap, so the car stays razor
  sharp. Frame-rate compensated (`clamp(0.011/dt, 0.2, 1)`), gated by speed,
  with a faint chromatic streak on nitro.
- **Heat haze**: two **rising plumes anchored at the exhaust tips** (projected to
  screen space), narrowing/widening and scrolling upward like real pipe shimmer.
  **Nitro only** — zero during normal driving, never a smear over the car.
- **Layered engine audio (V4)**: three crossfaded looped **firing-cycle**
  buffers (1400 / 3800 / 7200 rpm) with per-cylinder amplitude and timing
  jitter, a tanh saturation shaper, throttle-open lowpass and master
  compressor. Engine character follows each car's cylinder count (V8 / V6 /
  I6 / V12), with a tonal whine for the Lumen EV; upshifts cut torque with an
  audible intake blip. Plus filtered-noise wind, tyre squeal, road rumble
  (stronger off-road), and speed-scaled impact bursts + sub thump.
- **Camera & handling feel (V4)**: chase-cam yaw blends toward the velocity
  vector during drifts, speed-scaled look-ahead, additive FOV punch on impacts
  and boost pads (0.2 s decay), trauma² shake with reduced-motion support, and
  gamepad dual-rumble. Car physics adds an audible upshift torque cut, light
  lift-off engine braking, and a subtle countersteer assist that keeps slides
  controllable without killing the arcade drift.

## Smoothness (performance-optimization skill)

- Default quality **BALANCED**: pixel ratio ≤ 1.25, 1024 shadows, SSAO/DOF off.
  Adaptive governor drops/raises tiers from measured frame time.
- **Click the QUALITY pill** to cycle PERFORMANCE / BALANCED / HIGH / ULTRA.
- Garage renders a lightweight studio scene (no post chain) instead of the world.
- Real headlight SpotLights only on the player car (AI keeps emissive + cones).

## Controls

WASD / arrows drive · SPACE handbrake drift · SHIFT nitro (pads refill) ·
C camera · H lights / pop-ups · R restart · P pause · M mute · gamepad + touch.
In the garage: ← → switch cars, drag to orbit, scroll to zoom.

## Build

```bash
npm install
python3 build.py   # esbuild bundle + base64-embeds assets/opt/*.glb -> index.html
```

`src/` contains the readable source: `main.js` (renderer/post/race/physics/AI),
`track.js` (circuit + island), `cars.js` (collection + auto-rig), `sky.js`,
`effects.js`, `audio.js` (firing-cycle synth), `util.js`. Skills used live in `../.claude/skills/`
(level-design, performance-optimization, procedural-gen, threejs materials,
plus the custom `retro-arcade-threejs` and `car-design-studio-glb`).
