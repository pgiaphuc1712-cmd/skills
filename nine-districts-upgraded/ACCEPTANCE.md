# Acceptance criteria — Nine Districts: Dawn Run (testable)

## Loop & completion
- [ ] Title screen -> car select -> countdown -> playable run -> win screen -> restart, all reachable by keyboard/mouse/touch.
- [ ] A full run is completable: 9 gates in order, then finale gate to the Studio arch triggers the win screen.
- [ ] Typical first-time completion time 3-5 min (autopilot completes <=5 min; timer never soft-locks: gates add time, timeout shows retry).
- [ ] Timeout (>0 and <=5 min runs end), pause (Esc/P) freezes simulation and shows pause menu with resume/restart/settings.

## Driving feel
- [ ] Accelerate/brake/reverse/steer responsive <50 ms perceived; playable with WASD or arrows; handbrake (Space) initiates drift with visible counter-steer angle and tyre smoke.
- [ ] Drifting charges nitro; Shift spends it with FOV/speed surge and exhaust flame particles.
- [ ] Off-road (>road edge) slows car with rumble; building/traffic collisions push out, cut speed, shake camera, never tunnel/clip through.
- [ ] Camera: smooth chase with lag/look-ahead, no jitter at 60fps; C cycles chase-near/chase-far/hood... (hood optional if time).
- [ ] Car body rolls/pitches under acceleration and steering; wheels spin and front wheels steer visually.

## Visuals
- [ ] First 10 seconds: title showcase orbit of selected car at Studio arch, dawn sky, readable UI, "click Start" affordance.
- [ ] 9 districts visually distinct (palette, building heights, signage, trees/lamps density) and named on entry.
- [ ] ACES tonemapping, fog, soft shadows (PCFSoft), emissive windows/headlights, sky gradient + sun; bloom on High, off on Low.
- [ ] Minimap shows road loop, next gate, car heading; HUD shows speed, nitro bar, timer, district pips 1-9, combo, next-gate arrow.
- [ ] No placeholder/debug textures in final build; all meshes textured/materials consistent.

## Audio
- [ ] Engine pitch follows RPM/speed; skid noise while drifting; gate chime, shard pickup, collision thud, countdown beeps, win fanfare.
- [ ] Layered music (pad + bass pulse + arp) starts on Start (user gesture), settings volume/mute works.

## Robustness & perf
- [ ] Runs from file:// as a single HTML (no network, no module CORS errors) and embedded in the Arena preview iframe.
- [ ] Settings persist in-memory (quality, volumes, camera shake); quality Low reaches stable interactive FPS on software rendering.
- [ ] No console errors during a full autopilot run; window.__game exposes status for tests.
- [ ] Resize/mobile portrait does not break HUD; touch buttons drive, drift and boost.

## Process
- [ ] DESIGN.md (5+ scored ideas), ACCEPTANCE.md, PROGRESS.md, CREDITS.md present and current.
- [ ] >=5 improvement rounds logged in PROGRESS.md with screenshots/logs and fixes; final scores >=8/10 per category or honest reason documented.
- [ ] Upgraded HTML uploaded to Drive root as a NEW file; originals untouched (verify modifiedTime/size unchanged).
