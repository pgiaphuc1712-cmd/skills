# Nine Districts — Dawn Run (Upgraded)
A 3-5 minute 3D arcade drive through nine districts of a coastal city at dawn.
Clean-room upgrade of the original `nine-districts.html` from the Car Design
Studio archive (original file untouched in Drive). Pick one of three studio
cars (Aeris R-09, Noctis G-12, Sola S-06 — names from the Collection Guide),
drift corners to charge nitro, hit each district gate for more time, grab
light shards, near-miss traffic for combo, and reach the Studio arch.

## Run it
- **Easiest:** open `nine-districts-upgraded.html` in any modern browser
  (double-click — it is a single self-contained file, works offline).
- **Dev server:** `npm install && npm run dev` then visit the printed/preview
  URL (serves `index.html`+`src/` with hot reload by refresh).
- **Rebuild the single file:** `npm run build`
  (esbuild-bundles three.js + src into `nine-districts-upgraded.html`, 0.6 MB).
- **Tests:** `npm run test:node` (pure-sim autopilot completion for all cars),
  `node test/play.mjs` / `node test/flow.mjs` / `node test/soak.mjs`
  (headless-Chromium screenshot + real-keyboard + full-run soak tests;
  uses @sparticuz/chromium from npm + bundled linux libs in test/.libs).

## Controls
WASD / arrows drive · SPACE handbrake (drift to charge nitro) · SHIFT nitro
boost · C camera (chase far/close/hood) · R reset to road · ESC/P pause ·
M mute · ENTER start/retry. Touch buttons appear on coarse-pointer devices.

## Quality
Settings (⚙): High (bloom + 2048 shadows), Medium, Low (no bloom, 1024
shadows, capped pixel ratio) for weak GPUs. Music/SFX sliders, camera-shake
toggle. Settings persist in localStorage.

## Layout
- `src/sim.js` — pure simulation (route, districts, cars, physics, gates,
  traffic, collisions, autopilot). No DOM/three dependency; Node-testable.
- `src/game.js` — renderer, city, gates, HUD/minimap, input, state machine.
- `src/vehicles.js` — procedural cars (extruded GT bodies) + particle pools.
- `src/audio.js` — procedural WebAudio engine/skid/wind/music/SFX (no files).
- `index.html` — dev entry + full UI/CSS; `tools/build.mjs` inlines the bundle.

See DESIGN.md (brainstorm + scoring), ACCEPTANCE.md (criteria + evidence),
PROGRESS.md (5 improvement rounds), CREDITS.md.
