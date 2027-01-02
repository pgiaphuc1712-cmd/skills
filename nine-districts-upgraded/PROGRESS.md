# Progress — Nine Districts: Dawn Run
Date: 2027-01-02. Branch: arena/fb201ddb-skills.

## Round 0 — Recon & design
- Machine: Debian 12, 2 CPU, 3.8 GB RAM, no GPU/Blender/Godot; Node 22. Chose Three.js+procedural (see DESIGN.md).
- Drive: found `nine-districts.html` (15.8 MB) in Car Design Studio — Games; Collection Guide lists 11 studio cars. Original tail code not chunk-readable via connector (embedded base64 assets dominate the head) -> clean-room rebuild of the same concept, originals untouched.
- DESIGN.md written: 6 ideas scored, Dawn Run chosen (33/40). ACCEPTANCE.md written.

## Rounds log
### Round 1 — first visuals (headless Chromium screenshots, SwiftShader)
- Found & fixed: road ribbon back-facing (invisible road), sampleAt index-vs-arclength bug (autopilot), building yaw NaN (nearestCoarse missing tangent), bundler String.replace $ corruption.
- Visual defects seen: car hidden behind title cards, giant palm umbrellas, dice-like windows, white fogged pyramid mountains, overpowering beacon, chase cam occluded by buildings (tour-8).
- Fixes: ribbon winding+DoubleSide, title layout (car showcase centre), front 3/4 oscillating title cam, smaller palms/trees, calmer bigger facade windows + stronger district tint, closer unfogged mountains, basic-material clouds, subtle beacon, denser/closer buildings (540), camera building-avoidance shrink.
- Node sim: all 3 cars finish ~120-124 s perfect-run, gates 10/10, collisions 1-4.
