---
name: retro-arcade-threejs
description: Build a bright retro-arcade 3D racing game in one self-contained HTML file with three.js — procedural circuit/island, GLB cars merged by material and rigged on measured wheel pivots, instanced world props, sky-shader ray-marched clouds, speed-blur color-grade post chain, and adaptive quality tiers for smooth frame rates.
---

# Retro Arcade Racing with Three.js (single HTML)

## Pipeline

1. **Bundle, don't CDN.** `npm i three esbuild`; write ES modules; `esbuild --bundle --minify --format=iife` and inline everything (plus base64 assets) into one HTML via a small Python build script. Verify with `node --check` on the bundle and `esbuild` itself — import/parse errors surface before embedding.
2. **Cars from GLB (see car-design-studio-glb skill).** Merge static geometry by material (`mergeGeometries`, normalize to non-indexed position/normal/uv[/uv1]) to cut draw calls (1024 meshes → ~22). Keep only measured articulation out of the merge: wheel spin pivots, front calipers (steer-only), pop-up lamps. Clone per car; clone only paint/brake/headlight materials for liveries.
3. **Track-as-data.** Closed `CatmullRomCurve3` → `getSpacedPoints(N)` arc-length samples (pos/tangent/left arrays). Precompute per-sample corner speeds (curvature → √latAcc·r, then backward brake-profile passes). Heightfield (fBm + ridged) → thermal erosion (talus relaxation) → flatten toward road profile within ~30 m via a spatial hash of segments. Roads are ribbons sampled from the same profile, so cars, terrain and tarmac agree to the centimetre. Validate in Node: `heightAt(center)` vs profile, nearest-track lateral error — both should be ~0.
4. **Physics.** Fixed 120 Hz accumulator; velocity decomposed into forward/lateral components; grip = exponential lateral decay; bicycle yawRate = vf/wheelbase·tan(steer) capped by grip and slip; handbrake cuts rear grip and boosts yaw. Track-relative state (nearest sample in a ±110-sample window, unwrapped index for laps/progress) drives barriers, pads, AI and HUD. AI reuses the same step function with curvature braking + rubber-banding + traffic lane changes.
5. **World dressing.** Everything instanced: palms (bent trunk + frond crowns), pines, POM rocks, tire stacks (instanceColor), cones, flags (custom wave shader reading `instanceMatrix`), lamps, houses, umbrellas. Canvas-generated textures only — zero external assets.
6. **Sky & lighting.** Sky dome ShaderMaterial: Rayleigh/Mie-style gradient + sun disc + ray-marched cloud slab (10–16 steps, slope-sampled sun shading). Bake PMREM from the same sky for IBL. Directional shadow frustum follows the player, texel-snapped (cascade-style CSM substitute).
7. **Post chain.** RenderPass → SSAO (high tiers) → Bokeh DOF (focus locked to player; aperture grows with speed/boost) → custom grade pass (heat-haze mask at car rear, radial speed blur, teal-shadow/warm-highlight grade, vignette, grain) → OutputPass (ACES + sRGB).
8. **Adaptive quality.** Tiers PERFORMANCE→ULTRA adjust pixel ratio cap, shadow size, SSAO/DOF/cloud steps. Guess tier from `WEBGL_debug_renderer_info` (SwiftShader/llvmpipe → low), then auto-tune from frame-time EMA (downgrade >21 ms, upgrade <11.5 ms up to the guessed tier). Show tier + FPS in the menu.

## Pitfalls learned

- Patching `MeshStandardMaterial` shaders (`onBeforeCompile`): always set a unique `customProgramCacheKey` per patch variant or three reuses the wrong program.
- Parallel same-file edits race — patch sequentially or with a verified script, then re-run the bundler.
- Skid decals / blob shadows must sit above the road crown (~+0.1 m), not at car origin height.
- Lap counting: progress starts negative behind the start line; only count laps when `floor(progress/L) >= 1`.
- `THREE.Color` from an `[r,g,b]` array needs `setRGB`, not the constructor.
- Test pure track/physics math in Node (no DOM) before touching WebGL.
