# Nine Districts — Dawn Run (Upgraded) — Design

## Source inspected (Google Drive, Car Design Studio)
- `Car Design Studio — Project Archives` folder: Collection Guide PDF (11 cars:
  Vesper K-04, Vane 02, Aeris R-09, Noctis G-12, Sola S-06, Lumen C-05,
  Strata X-03, Forma P-16, Regalia L-08, Tidewater 63, Tamarack 62) plus
  per-car `*-Archive.zip` Studio HTML viewers.
- `Car Design Studio — Games`: `nine-districts.html` (15.8 MB, single-file,
  title "Nine Districts", embedded woff2 font + assets) and
  `regalia_grand_tour.html` (30.5 MB).
- Limitation (honest): the Drive connector returns file text from the start
  only, and the original's first ~15 MB is embedded base64 fonts/assets, so
  the gameplay JS at the tail could not be chunk-read here. This upgrade is a
  clean-room rebuild preserving the concept (nine districts, studio cars,
  single-file HTML) rather than a patch of the minified original. Originals
  are never modified; the upgraded file is uploaded as a new Drive file.

## Machine check (this sandbox)
Debian 12, 2 CPU, 3.8 GB RAM, 20 GB disk, no GPU, no Blender/Godot/Unity.
Node 22, Python 3.11. => Three.js bundled offline + fully procedural art.
Headless testing uses software WebGL; the player GPU drives final visuals.

## Brainstorm — 5 ideas scored 1-10
Criteria: W=wow first 10s, F=fun core action, V=visual quality achievable
here, O=originality. Max 40.

| # | Idea | W | F | V | O | Total |
|---|------|---|---|---|---|-------|
| 1 | **Dawn Run**: arcade drive through 9 themed districts on one golden-hour loop; drift charges nitro; gates add time; near-miss combos; sunrise finale at the Studio arch | 9 | 9 | 8 | 7 | **33** |
| 2 | Showroom Drift Lab: car-selection + donuts/hot-lap around a studio turntable | 7 | 7 | 9 | 6 | 29 |
| 3 | Marketplace Courier: on-foot parcel delivery through market alleys | 6 | 6 | 6 | 7 | 25 |
| 4 | Mountain Pass Time Attack: twisty rally sprint, day-night cycle | 8 | 8 | 6 | 5 | 27 |
| 5 | Neon Grid Heist: top-down-ish escape through 9 neon blocks, police dodging | 8 | 7 | 7 | 6 | 28 |
| 6 | Design Studio Sandbox: assemble cars from parts, photo mode, free roam | 6 | 5 | 8 | 8 | 27 |

## Choice
**Idea 1 — Nine Districts: Dawn Run.** Best wow/fun/visual balance, one strong
mechanic (drift-to-charge nitro + gate timer pressure), one memorable setting
(a nine-district coastal city loop at dawn), satisfying finale (sprint to the
Studio arch as the sun rises, ranked results). No open world, no multiplayer,
no humans, no dialogue. Length target: 3-5 minutes per run.

## Core loop (3-5 min)
1. Pick 1 of 3 studio cars (Aeris R-09 balanced, Noctis G-12 fast/heavy,
   Sola S-06 light/agile — names from the Collection Guide) and a paint colour.
2. Countdown start on a harbour straight — immediate engine roar + FOV kick.
3. Chase the glowing gate through each district (+time per gate), drifting
   corners to charge nitro, grabbing light shards, near-missing traffic for
   combo score. Off-road and collisions kill speed.
4. After gate 9, a final sprint back to the Studio arch ("Grand Boulevard")
   as dawn breaks; ranked S/A/B/C results, then restart/again.

## Tech
Three.js (npm, bundled by esbuild into ONE self-contained HTML, works from
file:// and offline). Procedural city: spline road ribbon, instanced
buildings/trees/lamps, canvas textures, gradient sky dome, ACES tonemapping,
fog, optional bloom (quality setting), particle pools (smoke/sparks/shards),
WebAudio procedural engine/skid/music (no audio files). Touch controls.
`window.__game` autopilot/test API for automated playtests.
