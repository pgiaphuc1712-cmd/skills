# CREDITS — NINE DISTRICTS: REDLINE

## Original work
Upgrade of the studio's **nine district** game from *Car Design Studio → Games*
(`nine-districts.html`, Drive id `1YP0t51d_Ju793verrMxu02_H4nnzSqGr`). The original file is
untouched; this build is a new file written from scratch that keeps the nine-district
premise (nine themed districts, a storm timer, a run to the tower at the end).

Car line-up, names and palettes follow the studio's **Collection Guide** (11-car guide,
Drive id `1w8on-aeerX56YtbxphfPa1xVyj_9zgCi`): VESPER K-04 RIFT, AERIS R-09, NOCTIS G-12
KAIRO, plus the remaining eight cars referenced in the garage copy and the design doc.

## Code and libraries
| Thing | Version | Licence | Use |
| --- | --- | --- | --- |
| [three.js](https://threejs.org) | 0.188.0 | MIT | renderer, shaders, instancing, post-processing addons |
| [esbuild](https://esbuild.github.io) | 0.28.2 | MIT | bundling `src/` into one inline script |
| Node.js | 22 | MIT | build + tooling only |
| [puppeteer-core](https://pptr.dev) | dev only | Apache-2.0 | automated play-tests / screenshots |
| [@sparticuz/chromium](https://github.com/Sparticuz/chromium) | dev only | MIT | headless Chromium build used for those tests |
| Amazon Linux 2023 runtime libs | dev only | LGPL/Apache-2.0 | shared libs for the headless browser |

Nothing at runtime is fetched from the network: the shipped HTML embeds all JavaScript, CSS,
textures, geometry and audio synthesis.

## Art, audio, text
- All 3D geometry is generated procedurally in `src/` (route ribbons, lofted car hull,
  instanced towers, hazards, spire, ramp). No downloaded models or textures.
- All textures are drawn at runtime into canvases (livery, tyre tread, road markings,
  roughness maps, glows, sign atlas).
- All audio is synthesised with the Web Audio API (no samples): engine oscillators,
  drift/friction noise, impact noise, seal chime, storm bed and a per-district music pad.
- All copy (district names, taglines, UI text) written for this project.
- Fonts: system stack only (no webfonts bundled or fetched).

## Tools used
- three.js + esbuild, run locally.
- Headless Chromium (SwiftShader software WebGL) for automated runs and screenshots.
- No Blender, no image generators, no paid services, no sign-ups. The optional skill packs
  (`open-3d-skills`, `blender-skills`, `mcp-for-blender`, TRELLIS/TripoSG/PartCrafter,
  infinigen/blosm) were **not** used: there is no GPU and no Blender in this environment, so
  the production path was procedural geometry in JavaScript.
