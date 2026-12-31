# ASSETS_CATALOG.md — Car Design Studio Deep Asset Discovery (Phase 0)

**Date:** 2026-12-31
**Source:** Google Drive connector (working) — `Car Design Studio — Project Archives` (ID `1eUMU-6Cha8-KhalM_wyTPZ2mrmoVPri6`), `— Games`, `— Reels`
**Status:** Metadata + Collection Guide fully extracted. **Per-car geometry/spec extraction from ZIPs is PENDING** — sandbox cannot download Google-hosted ZIPs (network block + 498 MB total). This file records everything verifiable now, infers archetypes from the Collection Guide, and defines the exact extraction + Blender pipeline to run on your PC. Nothing is faked: every "inferred" field is labeled as such.

---

## 1. What was found (verified)

### 1.1 Top-level structure
```
Car Design Studio — Project Archives/          (20 items)
├── 00 - Collection Guide.pdf                  (5,838 bytes — read in full)
├── Aeris-R09-Archive.zip / Aeris-R09-II-Archive.zip
├── Forma-P16-Archive.zip / Forma-P16-II-Archive.zip
├── Lumen-C05-Archive.zip / Lumen-C05-II-Archive.zip
├── Noctis-G12-II-Archive.zip / Noctis-G12-III-Archive.zip
├── Regalia-L08-Archive.zip
├── Sola-S06-Archive.zip / Sola-S06-II-Archive.zip
├── Strata-X03-Archive.zip / Strata-X03-II-Archive.zip
├── Tamarack-62-Archive.zip
├── Tidewater-63-Archive.zip
├── Vane-02-II-Archive.zip
├── Vesper-K04-II-Archive.zip
├── Car Design Studio — Games/                 (2 items)
│   ├── nine-districts.html                    (15.8 MB, self-contained WebGL)
│   └── regalia_grand_tour.html                (30.5 MB, self-contained WebGL)
└── Car Design Studio — Reels/                 (10 items: 9 car reels + Regalia Reels folder)
    └── 01 Vesper … 09 Regalia .mp4            (~62–77 MB each, ~700 MB total)
```

### 1.2 Collection Guide (verbatim, `00 - Collection Guide.pdf`)
> CAR DESIGN STUDIO / COLLECTION 01–11 — Project archives — Eleven cars / select an archive to open it in Google Drive
> 01 VESPER K-04 — RIFT livery — ORIGINAL UPDATED
> 02 VANE 02 — KAIRO livery — ORIGINAL UPDATED
> 03 AERIS R-09 — Track hypercar — ORIGINAL UPDATED
> 04 NOCTIS G-12 — Front-engine GT — ORIGINAL UPDATED
> 05 SOLA S-06 — Open speedster — ORIGINAL UPDATED
> 06 LUMEN C-05 — Pop-up headlights — ORIGINAL UPDATED
> 07 STRATA X-03 — Rally raid — ORIGINAL UPDATED
> 08 FORMA P-16 — Serviceable track car — ORIGINAL UPDATED
> 09 REGALIA L-08 — Four-door Gran Turismo — ARCHIVE
> 10 TIDEWATER 63 — Oval-track GT racer — ARCHIVE
> 11 TAMARACK 62 — Fendered oval racer — ARCHIVE
> OFFLINE VIEWING: Download and extract a ZIP, then open its Studio HTML in a WebGL browser.
> Vesper and Vane share an original archive. Noctis original is Series II. FORMA II includes Scarlatto, Polaris and Kintsugi in Studio.

### 1.3 Archive inventory (17 ZIPs, 498.5 MB total — verified sizes)
| ZIP | Size (MB) | Likely car(s) |
|---|---|---|
| Vesper-K04-II-Archive.zip | 31.9 | 01 Vesper K-04 (Series II) |
| Vane-02-II-Archive.zip | 31.9 | 02 Vane 02 (Series II) |
| Aeris-R09-Archive.zip | 22.9 | 03 Aeris R-09 (Series I) |
| Aeris-R09-II-Archive.zip | 26.2 | 03 Aeris R-09 (Series II) |
| Noctis-G12-II-Archive.zip | 28.3 | 04 Noctis G-12 (Series II = "original" per guide) |
| Noctis-G12-III-Archive.zip | 35.1 | 04 Noctis G-12 (Series III) |
| Sola-S06-Archive.zip | 24.7 | 05 Sola S-06 (Series I) |
| Sola-S06-II-Archive.zip | 30.4 | 05 Sola S-06 (Series II) |
| Lumen-C05-Archive.zip | 25.6 | 06 Lumen C-05 (Series I) |
| Lumen-C05-II-Archive.zip | 23.6 | 06 Lumen C-05 (Series II) |
| Strata-X03-Archive.zip | 28.6 | 07 Strata X-03 (Series I) |
| Strata-X03-II-Archive.zip | 29.3 | 07 Strata X-03 (Series II) |
| Forma-P16-Archive.zip | 29.5 | 08 Forma P-16 (Series I) |
| Forma-P16-II-Archive.zip | 30.7 | 08 Forma P-16 (Series II; + Scarlatto/Polaris/Kintsugi liveries in Studio) |
| Regalia-L08-Archive.zip | 42.1 | 09 Regalia L-08 (largest — 4-door GT, most geometry) |
| Tidewater-63-Archive.zip | 18.3 | 10 Tidewater 63 (smallest — oval GT) |
| Tamarack-62-Archive.zip | 39.6 | 11 Tamarack 62 (fendered oval racer) |

**Format (verified from guide):** Each ZIP extracts to a **Studio HTML** (self-contained WebGL viewer, same pattern as `nine-districts.html` / `regalia_grand_tour.html` in `— Games`). These are **not** `.blend`/`.fbx`/`.glb` files — they are interactive WebGL car viewers with embedded geometry/textures. **Implication:** the Blender pipeline must *extract* geometry from the Studio HTML/embedded assets (or re-model from reference) rather than directly opening a `.blend`. The exact embedded format (glTF? custom binary? base64 mesh?) can only be confirmed by extracting one ZIP on your PC — see §4 Step 1.

**Audio (verified from mission + guide):** Files contain complete car details **except car audio**. All 11 audio profiles will be procedurally synthesized from extracted mechanical specs (see §3).

---

## 2. Vehicle-by-vehicle breakdown (11 cars)

> **How to read this table:** `Guide archetype` = verbatim from Collection Guide (verified). `Inferred physics/audio profile` = **inferred** from archetype + name, pending ZIP spec extraction — each row lists exactly which fields must be confirmed from the ZIP before the profile is locked. Do not treat inferred numbers as measured specs.

| # | Car | Guide archetype | Inferred handling class | Inferred audio character (to confirm) | ZIP to extract first |
|---|---|---|---|---|---|
| 01 | **Vesper K-04** (RIFT livery) | RIFT livery, ORIGINAL UPDATED | Balanced sports coupe; mid-engine bias | Twin-turbo V8? — confirm cylinders/aspiration/redline from spec doc | Vesper-K04-II-Archive.zip |
| 02 | **Vane 02** (KAIRO livery) | KAIRO livery, ORIGINAL UPDATED | Lightweight agile coupe; shares original archive with Vesper (likely shared platform/chassis) | High-rev NA V8 or turbo flat-4? — confirm; expect lighter mass than Vesper | Vane-02-II-Archive.zip |
| 03 | **Aeris R-09** | Track hypercar | Extreme downforce, low mass, high grip, short gearing | Twin-turbo V8 / hybrid? — confirm hybrid architecture; expect highest redline + turbo spool | Aeris-R09-II-Archive.zip (newer) |
| 04 | **Noctis G-12** | Front-engine GT | Long-wheelbase GT, stable, high-speed cruising, softer roll | NA V12? — confirm; expect low-frequency exhaust + mechanical valvetrain | Noctis-G12-II-Archive.zip (original) |
| 05 | **Sola S-06** | Open speedster | Very light, open-top, twitchy, low inertia | NA V8 / flat-6? — confirm; expect raw intake + wind | Sola-S06-II-Archive.zip |
| 06 | **Lumen C-05** | Pop-up headlights | Retro GT; pop-up headlight rig (movable part) | NA V8? — confirm; expect classic exhaust + headlight motor whir (FX layer) | Lumen-C05-II-Archive.zip |
| 07 | **Strata X-03** | Rally raid | High ground clearance, long travel, gravel/snow grip, AWD? | Turbo flat-4 / I4? — confirm drivetrain; expect turbo + gravel tire noise | Strata-X03-II-Archive.zip |
| 08 | **Forma P-16** | Serviceable track car | Track-focused, serviceable (easy aero/brake swaps), +3 liveries (Scarlatto, Polaris, Kintsugi) | Turbo I4 / V8? — confirm; expect strong turbo + BOV | Forma-P16-II-Archive.zip |
| 09 | **Regalia L-08** | Four-door Gran Turismo | Heavy 4-door GT, comfort + pace, largest mesh (42 MB ZIP) | Turbo V8 / V12? — confirm; expect refined exhaust + cabin insulation | Regalia-L08-Archive.zip |
| 10 | **Tidewater 63** | Oval-track GT racer | Oval setup: left-turn bias, high banking grip, small mesh (18 MB) | Pushrod V8? — confirm; expect loud oval exhaust + gear whine | Tidewater-63-Archive.zip |
| 11 | **Tamarack 62** | Fendered oval racer | Fendered oval racer, wide fenders, high drag | Pushrod V8? — confirm; expect loudest exhaust + supercharger whine if blown | Tamarack-62-Archive.zip |

### Fields to extract per car (checklist — every field feeds physics or audio)
For each ZIP's Studio HTML + any spec docs inside, extract and record in `midnight-racing/assets/cars/<slug>/spec.json`:
- **Identity:** display name, livery, series (I/II/III), slug, year/era if present.
- **Powertrain:** engine layout (front/mid/rear), cylinder count/type (V8/V12/flat-4/I4…), displacement, aspiration (NA / single-turbo / twin-turbo / supercharged / twin-screw), hybrid/EV architecture (motor count, battery, regen), redline, power/torque curves (peak + curve shape), gear count + ratios (if present), final drive, drivetrain (RWD/AWD/FWD), differential type.
- **Chassis:** mass (kg), weight distribution, wheelbase, track width, length/width/height, ground clearance, center-of-gravity height (if present), suspension type/travel, brake size/type, tire size/compound.
- **Aero:** downforce (kg @ km/h), drag coefficient, active aero (movable spoiler/diffuser), ride height sensitivity.
- **Geometry/hierarchy:** wheel pivots (4), brake caliper positions, door pivots, hood/trunk pivots, spoiler pivot, headlight/taillight meshes, glass mesh, mirror positions, exhaust tip positions, interior presence, LODs if present.
- **Materials:** paint (clearcoat?), glass (tint/transmission), chrome, carbon, tire, rim, brake, light emissive, interior — with texture paths.
- **Features:** pop-up headlights (Lumen), open top (Sola), fenders (Tamarack), rally lights/spare (Strata), serviceable aero (Forma), 4-door (Regalia) — each becomes a movable-part rig in the game.
- **Audio inputs:** cylinder count → firing frequency; aspiration → turbo/supercharger layers; hybrid/EV → inverter whine; gear ratios → shift points; redline → limiter bounce; exhaust layout → backfire character.

---

## 3. How specs drive physics + audio (no fake data)

| Spec | Physics use | Audio use |
|---|---|---|
| Mass, weight dist., CoG height | Longitudinal/lateral load transfer, anti-roll bar tuning, drift balance | — |
| Power/torque curve + gear ratios | Thrust curve per gear, top speed, acceleration, Nitrous scaling | RPM-per-gear mapping, shift points, limiter bounce rate |
| Cylinder count/type + redline | — (drives feel via torque curve) | Fundamental firing frequency = (RPM/60) × (cylinders/2) for 4-stroke; harmonic stack |
| Aspiration | Boost curve (turbo lag / supercharger linear) | Turbo spool (compressor whine + BOV flutter) / supercharger gear whine |
| Hybrid/EV | Instant torque fill, regen braking | Inverter whine (high-frequency harmonics), no exhaust layer |
| Tire size/compound + surface | Pacejka-inspired slip curves, surface multipliers (dry/wet/snow/gravel) | Tire noise filtering per surface |
| Aero (downforce, Cd) | High-speed grip + drag | Wind noise scaling |
| Movable parts (lights, spoiler, doors) | — | Actuator whir/clunk FX layers |

---

## 4. Blender pipeline (exact steps — to run on your PC)

**Prerequisite:** Download the 17 ZIPs from Drive to `midnight-racing/assets/raw/` on your PC. Sandbox cannot do this step.

1. **Extract & inventory (Python, no Blender):** Unzip each archive; list every file (HTML, JS, GLB/GLTF, textures, JSON specs). Record embedded geometry format. *Acceptance: `assets/raw/manifest.csv` lists every file per car.*
2. **Geometry extraction:** If Studio HTML embeds glTF/GLB, extract directly. If custom binary, write a Python parser (or screenshot-reference + re-model in Blender). *Acceptance: one car (Vesper) yields a `.glb` that opens in Blender with correct scale.*
3. **Normalize (Blender Python, headless `blender -b --python`):** Apply scale, center pivots, ground-align, +Y-forward / +Z-up convention, join/split by material. *Acceptance: all 11 cars share identical pivot/axis/scale conventions.*
4. **Split rig parts:** Separate glass, clearcoat paint, calipers, wheels (4× with spin pivots), headlights, taillights, spoiler, doors, hood, mirrors, exhaust tips into named collections. *Acceptance: `Car_Rig` hierarchy matches §2 checklist.*
5. **Optimize:** Decimate to LOD0 (<80k tris hero) / LOD1 (<25k) / LOD2 (<8k); triangulate; weld; fix normals; UV2 for lightmaps. *Acceptance: tri counts logged per LOD.*
6. **Meshlets + GPU culling prep:** Generate meshlet chunks (≤64 tris) + bounding volumes for compute culling; export as `.glb` + `.meshlets.json`. *Acceptance: meshlet count + bounds validated.*
7. **Materials:** PBR (baseColor/metallic/roughness/normal) + clearcoat for paint; glass transmission; emissive for lights; tire/rim/brake sets. Bake AO. *Acceptance: material list per car, no missing textures.*
8. **Export:** `assets/cars/<slug>/car.glb` + `spec.json` + `rig.json` + `lods/` + `textures/`. *Acceptance: all 11 cars load in Three.js showroom (Phase 7) with zero missing refs.*
9. **Audio profile generation:** From `spec.json`, generate `audio-profile.json` (firing freq, harmonic gains, turbo/supercharger/EV params, gear ratios, redline). *Acceptance: 11 distinct profiles, each with intake/exhaust/mechanical layers.*

**Tooling for this pipeline:** Blender 4.2+ + `mcp-for-blender` (GPL-3.0, tool-only — see `TOOLS_EVALUATION.md`). AI 3D generators (TripoSG/TRELLIS.2/Kandinsky3D/PartCrafter) are **not** on the hero-car path (cars already exist) — optional for props only, cloud inference if needed.

---

## 5. Games + Reels (context, not build inputs)
- `nine-districts.html` (15.8 MB) + `regalia_grand_tour.html` (30.5 MB): self-contained WebGL viewers — useful as **visual reference** for the Urban District look and Regalia presentation. Not imported as code/assets (unknown license, self-contained blobs).
- Reels (9× ~62–77 MB MP4): marketing renders per car — useful for **livery/color reference** and showroom camera inspiration. Not build inputs.

---

## 6. Phase 0 gate decisions (2026-12-31)
1. **Folder confirmed:** User confirmed `Car Design Studio — Project Archives` is correct ("yes that's correct"). No local path provided; Drive remains source of truth.
2. **Local ZIP extraction:** Still pending — user did not specify a download plan. Sandbox cannot fetch Google ZIPs. Next step when you are ready: download the 17 ZIPs to your PC and share one ZIP's file list (Vesper first) to confirm embedded geometry format, then batch the rest per §4.
3. **Series priority — DECIDED:** **Latest series is canonical** for all cars (II for most, III for Noctis). Earlier series are archived, not shipped as separate cars.
4. **Forma — DECIDED (user: "latest series. but use both Forma."):** Interpreted as: ingest **both** Forma Series I and II (Series II canonical), and ship Scarlatto / Polaris / Kintsugi as Forma liveries. If "both Forma" meant something else (e.g., two Forma variants as separate cars), correct this in your review — the pipeline supports either.

*Next: `TOOLS_EVALUATION.md` → `PROGRESS.md`. Phase 0 gate: user chose **HOLD** — no Phase 1 heavy research/buildout until you finish reviewing these docs.*
