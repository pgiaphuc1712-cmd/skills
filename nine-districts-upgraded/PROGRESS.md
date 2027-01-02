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
### Round 2 — road visible, staging/clutter issues
- Seen: road/sidewalk render, district tints + minimap read well, beacon subtle, arch pass-through cinematic. But: title camera trapped inside start arch (car hidden behind cards), glasshouse+silver roof reads van-like from rear, palm discs, pyramid mountains, UFO-disc clouds, sun rendered as white moon-disc, buildings sparse away from road.
- Fixes: title showcase spot ahead of arch + front 3/4 oscillating cam + compact howto/tagline; slimmer/lower glasshouse, rear haunches, removed z-fighting roof panel; merged radiating palm fronds; low wide hazy hills; sprite clouds; softer sun glow + deeper sky top; lighter asphalt; buildings now placed along the road corridor (540).

### Round 3 — tour cameras & density
- Seen: tour shots missed the car (teleport didn't reset camLook), hood cam buried in glasshouse, dice-contrast windows, single-blob trees, giant chimneys, floating gallery sculptures (knot 4 m above plinth).
- Fixes: teleport resets camLook; calmer facade (lighter unlit windows, dimmer emissive, floor banding); second foliage blob per tree; slimmer/set-back chimneys; sculptures sit on plinths; shard emissive down; paint/glass env reflections calmed.

### Round 4 — real-input flow test (headless Chromium, SwiftShader)
- `test/flow.mjs` with real keyboard events: title→Start→countdown→race ✓, W/accelerate ✓, pause/resume ✓, teleport finale→results (Rank A) ✓, DRIVE AGAIN→countdown ✓, zero console errors.
- Found: finish-burst particles whited out the screen (uncapped point size ×60 additive sprites). Fixed: 170 px point cap, smaller burst sizes/counts.
- Mobile probe: touch buttons present but GAS overflowed off-screen at 390 px → compact touch sizes under 480 px.

### Round 5 — full soak + harsh review
- `test/soak.mjs`: autopilot start→finish in-browser finished (122.2 s game time, Rank S, 15,743 pts, 6 near-misses, 28 shards, top 182 km/h, zero console errors). Node sim matches (all 3 cars ~120 s).
- Found: boost-trail particle blob from chase cam → streamed exhaust particles (velocity inheritance, smaller points); dark glass roof panel replaced the sky-reflecting slab. Re-probed clean (`boost2.png`).
- Harsh-review scores (1-10, evidence in test/shots + logs): Visuals 8 · Driving/gameplay 8 · UI/flows 9 · Robustness 9 · Audio 6 (unverified by ear — headless) · Performance 7 (unverified on GPU — SwiftShader-bound here).
- Known weaknesses (accepted/honest): timer is forgiving (autopilot had ~247 s spare; casual first runs land in the 3-5 min target, experts are scored by rank instead); no skid-mark ribbons (smoke+sparks instead); traffic is simple lane-followers; buildings share one window rhythm per district; car rear is stylised-boxy from dead-behind.
- Two consecutive clean reviews: soak (after fixes) + boost re-probe, no major problems found. Criteria that cannot be verified in this sandbox (audible audio, real-GPU 60 fps) are documented in ACCEPTANCE.md rather than claimed.
