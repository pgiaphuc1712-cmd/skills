# PROGRESS — NINE DISTRICTS: REDLINE

Working log for the upgrade of the studio's *nine district* game. Reread together with
`../ACCEPTANCE.md` and `../DESIGN.md` at the start of every round.

## What this is

A single self-contained HTML file (`dist/nine-districts-redline.html`, ~890 KB, no network
calls, no external fonts, all art procedural) built from `src/` with `node build.mjs`.
It is a 3–5 minute arcade run through nine neon districts: drift to charge the REDLINE
ring, release it as boost, break the seal at the end of every district to buy storm time,
and finish with a ramp jump over the harbour to the Dawn Spire.

## Build / run

```bash
cd nine-districts-redline
npm install          # three + esbuild (dev only)
node build.mjs       # -> dist/nine-districts-redline.html
node tools/serve.mjs # http://localhost:4173 (or just open the dist file)
```

Tests (needs puppeteer-core + @sparticuz/chromium in `NDR_TOOLS`, see README):

```bash
node tools/autoplay.mjs --mode=shots --out=shots
node tools/autoplay.mjs --mode=playthrough --out=shots --quality=low --w=960 --h=540
```

## Round log

### Round 0 — analysis and design
- Read the studio's Collection Guide (11 cars) and the original `nine-districts.html`
  from Drive. Original is a base64-heavy single file; not modified in any way.
- Seven concepts scored in `../DESIGN.md`; winner **A — Redline Courier (34/40)** over
  District Ascender (33) and Skyline Shift (32).

### Round 1 — playable skeleton
- Route (seeded, 2 m steps, 9 districts, ramp/gap/landing finale), car physics
  (grip/slip/charge/boost), hazards per district, seals, HUD, screens, audio, post chain.
- First playable build; everything placeholders but the loop ran end to end.

### Round 2 — critical render bugs found by automated screenshots
- `varying vec3 vFacade` assigned a `vec2` → every facade shader failed to compile.
- Interleaved `[x,y,z,u,v]` vertex arrays fed straight into a `position` attribute →
  giant garbage triangles. Added `geometryFromInterleaved()`.
- Game created its own camera while the renderer used another → black screen.

### Round 3 — the clock bug (why tests lied)
- Headless Chromium only advances frames when the compositor asks for them, so rAF
  timestamps drifted from wall time and every "real time" test ran at ~10–20 % speed.
- Added `__ndr.renderFrames(n)` (drives real rendered frames deterministically) and
  `__sim(seconds)` (steps `game.update` + autopilot with no rendering) so a four minute
  run can be validated in seconds.

### Round 4 — loop completion
- Autopilot rewritten as a gap planner (chooses the clearest lateral offset among the next
  40 m of obstacles) with weave-to-charge and seal awareness.
- Fixed: audio `setTargetAtTime` NaN crash, hazard re-hit spam (0.9 s cooldown),
  beached-car recovery, wall bounce, ramp launch (`launchSlope` kick) and finale respawn
  (retry from 175 m before the ramp with a full ring).
- First fully completable run: 172 s sim time, 7/8 seals, rank B, 0 respawns.

### Round 5 — look pass 1
- Post chain reordered (bloom → tone map → grade) so contrast/saturation are graded in
  display space; grain cut 5×. This removed the "milky grey" look in one change.
- Facade shader rewritten: 1.62 × 2.95 m window cells, ~39 % lit, per-window brightness and
  warm/cool/neon tinting, unlit panes reflecting sky, floor slab shadow lines.
- Road: lane dashes, polished tyre paths, wet roughness map, metalness and env reflections.
- Rain: shorter, thinner, half the opacity.

### Round 6 — geometry and camera bugs
- Buildings were being placed *on* the road on tight corners; added `_clearOfRoad()` with a
  five-point footprint test against the route's nearest-sample query.
- Removed the redundant route verge strip (per-district ground plane already exists).
- Fixed a 3-stride array being fed to `geometryFromInterleaved` for tunnel ceiling lights.
- Chase camera stiffened and pulled closer; intro camera reframed into a low three-quarter
  hero shot for the title screen.

### Round 7 — shell polish and balance
- Title screen re-laid out: type block left, hero car right, directional scrim.
- Rank scoring rebalanced (was mathematically unable to reach S); results eyebrow now
  reports the seal count.
- Storm timer 292 s, +15 s per seal; crash penalty 1.2 s; beached respawn −2 s.

### Round 8 — final verification
- `--mode=playthrough`: finished in 167 s of run time, 7/8 seals, 8 crashes, rank A,
  0 respawns, 0 console errors.
- `--mode=shots`: full screenshot set across all nine districts, seal break, drift, boost,
  pause, results.

## Known weaknesses / not verified

- No GPU in this sandbox: every screenshot is SwiftShader software rendering at ~20 FPS
  (1280×720 high). Real-GPU headroom is unmeasured; quality presets exist but the
  "stable 60 FPS" target is *projected*, not measured on hardware.
- The hero car is procedural (lofted hull) — readable as a hypercar from the chase camera,
  but the rear end and wheel-arch flares are the weakest modelled details.
- Buildings are instanced boxes with a shader facade; up close they are still simple.
- No gamepad support, no rebindable keys, no photo mode.
