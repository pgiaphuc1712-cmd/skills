# SUNSET COAST GRAND PRIX — Retro Arcade Racing

A bright, colorful, early-90s-style arcade racer with modern WebGL graphics — in **one single HTML file** (`index.html`, ~34 MB, no server, no internet needed). Just open it in any modern browser.

**Your cars, from your Drive:** the **TIDEWATER “63”** oval-track GT racer (teal/ivory works livery, copper wheels, #63) and the **LUMEN C–05** pop-up-headlight coupé from your *Car Design Studio* archives — both GLBs are embedded in the file. Pick your car and paint in the garage, then race 5 AI rivals over 3 laps of a 3.1 km coastal circuit with a mountain hairpin.

## Play

| Input | Action |
|---|---|
| `W A S D` / arrows | drive |
| `SPACE` | handbrake drift (scores points, ×combo) |
| `SHIFT` | boost (refilled by the orange chevron pads) |
| `C` | camera: chase / hood / cinematic |
| `H` | headlights (raises Lumen’s pop-up pods!) |
| `R` | restart race · `P`/`Esc` pause · `M` mute · `Enter` start |

Gamepad and touch controls are supported. Hit the orange pads to refill boost, drift the hairpin for style points, and watch the minimap.

## Run / rebuild

```bash
# just play it:
python3 -m http.server 8000   # then open http://localhost:8000
# or double-click index.html

# rebuild from source (needs the GLBs in assets/, see assets/README.txt):
npm install && python3 build.py
```

`build.py` bundles `src/` with esbuild (three.js r160 baked in, minified) and embeds both GLBs as base64 → one self-contained `index.html`.

## The cars (read deeply from your archives)

From `Tidewater-63-Archive.zip` and `Lumen-C05-Archive.zip` (+ studio READMEs, blueprint metrics, GLB node audits):

- **TIDEWATER “63”** — 4.639 × 2.009 × 1.301 m, wheelbase 2.790 m, tyre Ø650×298 mm, track 1624/1636 mm. Teal/ivory clearcoat livery, copper satin wheels, roll cage, splitter + rear wing. GLB: 166k tris, named wheel pivots (`Wheel_FL`…), steer-only calipers, clearcoat PBR set. Nose = +Z.
- **LUMEN C–05** — 4.445 × 2.210 × 1.183 m, wheelbase 2.604 m, nose toward −X. Ice-silver clearcoat over bordeaux cabin, forged wheels, animated pop-up pods (`Popup_L/R`, hinge pivots) — press `H`. GLB: 1024 meshes merged to ~22 draw calls at load; wheels are 38-part groups, calipers steer-only.

Both are re-rigged at runtime: static bodywork is merged by material, wheels spin on measured pivots and steer from the front, brake-light materials glow under braking, and the Lumen pop-ups swing on their real hinges.

## Graphics feature map (everything requested, as implemented for the real-time web)

| Requested | Implementation |
|---|---|
| Procedural modeling | Seeded island + circuit + all props generated in code (`src/track.js`) |
| Displacement | Vertex-shader noise displacement on the distant mountain ring; sculpted terrain mesh |
| GPU instancing | Palms, pines, rocks, tire stacks, cones, flags, lamps, houses, umbrellas — `InstancedMesh` throughout |
| PBR materials | MeshStandard/Physical everywhere; GLB metalness/roughness/normal/clearcoat maps preserved |
| Cascaded shadow mapping | Cascade-style follow shadow: texel-snapped frustum locked to the player car (real-time equivalent) |
| Image-based lighting | PMREM environment baked from the procedural sky |
| Volumetric lighting | Additive light-shaft cards on the mountain pass + exponential fog + headlight cones |
| Raymarching | Cloud slab ray-marched in the sky shader (up to 16 steps/sun sample) |
| Per-object motion blur | Screen-space velocity-feel blur: radial speed blur + boost streaks in the grade pass |
| Color grading | Custom pass: saturation boost, teal shadows / warm highlights, vignette, grain |
| Ambient occlusion | SSAO pass (HIGH/ULTRA tiers) |
| Clearcoat | `KHR_materials_clearcoat` on both cars’ paint & carbon (from your GLBs) |
| Adaptive tessellation | Mountain ring radial density grows with distance; terrain grid tuned to gameplay |
| Virtualized geometry | Instanced prop chunks + frustum culling + merged car bodies (Nanite-style budget discipline) |
| Diaphragm depth of field | Bokeh DOF; aperture opens with speed/boost |
| Path tracing | Real-time equivalent: PMREM importance-sampled IBL reflections (full PT isn’t 60 fps in a browser) |
| Parallax occlusion mapping | 6-step ray-marched POM on the cliff rocks |
| Leaf translucency | Wrap-translucency emissive term on palm crowns & pines |
| Ripple simulation | Animated ocean: vertex swells + scrolling ripple normals + shore foam |
| Volumetric smoke | GPU-timed smoke sprites (exhaust, tyre smoke, dust) |
| Heat haze distortion | Post pass shimmer masked at the car’s rear, throttle/boost driven |
| Erosion noise | Thermal-erosion (talus) simulation over the heightfield + strata rock coloring |
| Wave shader | Ocean swell shader + instanced flag wave shader |
| Atmospheric scattering | Sky-dome Rayleigh/Mie gradient + warm exponential haze fog |
| Volumetric clouds | Ray-marched cloud layer with sun-facing silver lining |

**Performance:** adaptive quality (PERFORMANCE → ULTRA) watches frame time and scales pixel ratio, shadows, SSAO, DOF and cloud steps automatically. Physics runs at a fixed 120 Hz; AI uses the same vehicle model as the player with curvature-aware braking and traffic avoidance.

## Source layout

```
template.html   HUD/menu DOM + CSS shell
src/main.js     renderer, race logic, physics, AI, cameras, post chain
src/track.js    spline circuit, erosion heightfield, road, instanced world, ocean
src/sky.js      scattering sky + ray-marched clouds, PMREM IBL, sun/hemi lights
src/cars.js     GLB load, material merge, wheel/popup rigs, liveries, lights, flames
src/effects.js  GPU smoke, sparks, skid marks
src/audio.js    synthesized WebAudio engine/wind/screech
src/util.js     seeded RNG, tileable fBm/ridged noise, canvas textures
build.py        esbuild bundle + GLB embedding -> index.html
```
