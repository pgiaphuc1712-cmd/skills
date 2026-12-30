# Apex Highway

Endless-motorway driving game (three.js / WebGL2 + React). All geometry and textures are generated in code.

## Controls
W/A/S/D or arrows drive · Shift nitro · Space handbrake · C camera · Y weather · T time · G graphics
V colour grade · L lightning · P path-traced photo · M mute · Esc pause

## Feature map (`src/game`)
| Feature | Where | Notes |
|---|---|---|
| Procedural modelling, clearcoat cars | `lib/car.js`, `world.ts`, `vehicles.ts` | |
| Displacement, erosion noise, adaptive tessellation | `noise.ts`, `world.ts` | Distance-switched grid patches (WebGL has no tessellation shaders) |
| GPU instancing, LOD | `world.ts` `Scatter` | Per-instance LOD: a stand-in for virtualised geometry, not Nanite |
| PBR, IBL, parallax occlusion, leaf translucency | `surfaces.ts`, `sky.ts` | |
| Cascaded shadows | three.js `SunLight` (2 cascades) | |
| Atmospheric scattering, volumetric clouds | `sky.ts` | |
| Volumetric light, smoke, AO, reflections, heat haze, motion blur, DOF, grading | `post.ts` | Raymarched |
| Ripple simulation, weather particles, lightning | `effects.ts` | |
| Gerstner water | `world.ts` | |
| Path tracing | `pathtracer.ts` | Photo mode only |

## Agent skills used
Installed in `.claude/skills/` from augmentclaude.com, stevenke1981/threejs-skills and CK42BB/procedural-clouds-threejs.
`car.js` and `race.js` are MIT code from the AugmentClaude skills.
