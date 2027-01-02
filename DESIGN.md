# NINE DISTRICTS: REDLINE — design record

A 3–5 minute, single-sitting 3D arcade game built as an **upgrade of the existing
`nine-districts.html` game** found in Google Drive → *Car Design Studio — Project Archives*
→ *Car Design Studio — Games*.

The original stays untouched in Drive. This build is a new file,
`nine-districts-redline.html`, uploaded to the Drive root next to it.

---

## 1. What the source assets are (analysis)

Inspection was done through the Drive connector (metadata + text extraction + PDF text);
the raw mesh archives could not be downloaded in this sandbox, which only has network
access to npm, PyPI and GitHub (no Google endpoints). That limit is recorded in
`PROGRESS.md` and `CREDITS.md`.

| Asset | Type | What it told us |
| --- | --- | --- |
| `Car Design Studio — Games/nine-districts.html` | 15.8 MB single-file WebGL game | The game to upgrade. Single self-contained HTML, embedded `@font-face` **ArchX** (base64 woff2), no external requests, `viewport-fit=cover` mobile-first shell, title "Nine Districts". |
| `Car Design Studio — Project Archives/00 - Collection Guide.pdf` | 5.8 KB PDF | The design bible: **11 cars in 3 families**, each with a role and a livery. |
| 15 project archives (`Vesper-K04`, `Vane-02`, `Aeris-R09`, `Noctis-G12`, `Sola-S06`, `Lumen-C05`, `Strata-X03`, `Forma-P16`, `Regalia-L08`, `Tidewater-63`, `Tamarack-62`) | 18–42 MB ZIPs, "open its Studio HTML in a WebGL browser" | Each archive is a **Car Design Studio** HTML scene, not a raw GLB pack. Series II archives add extra paint schemes (Forma II: Scarlatto, Polaris, Kintsugi). |
| `Car Design Studio — Reels/` | folder | Evidence the studio also ships short-form video; not usable as game input. |

Car roster distilled from the guide (used as in-game garage + traffic silhouettes):

| # | Car | Role | Original livery |
| --- | --- | --- | --- |
| 01 | VESPER K-04 | rift runner | RIFT |
| 02 | VANE 02 | kairo wedge | KAIRO |
| 03 | AERIS R-09 | track hypercar | — |
| 04 | NOCTIS G-12 | front-engine GT | — (Series II original) |
| 05 | SOLA S-06 | open speedster | — |
| 06 | LUMEN C-05 | pop-up headlights | — |
| 07 | STRATA X-03 | rally raid | — |
| 08 | FORMA P-16 | serviceable track car | Scarlatto / Polaris / Kintsugi |
| 09 | REGALIA L-08 | four-door Gran Turismo | — |
| 10 | TIDEWATER 63 | oval-track GT racer | — |
| 11 | TAMARACK 62 | fendered oval racer | — |

Design language taken from the folder: **named, story-backed cars**, a numbered collection,
liveries as identities, dark studio presentation, and a hub file that is a *single HTML*.
The upgrade keeps all four: numbered districts, one named hero car per run, a single-file
build you can double-click, and a night-studio palette.

---

## 2. Idea brainstorm (scored 1–10)

Scores are for *this* machine (headless 2-vCPU sandbox for build/test; the player's browser
renders the game — no ray tracing, no baked GI, mid-range-GPU budget) and *this* single
message's constraints (no questions, no multiplayer, no open world, no lifelike humans).

| # | Idea | First 10 s wow | Core fun | Visual ceiling | Originality | **Total** |
| --- | --- | --- | --- | --- | --- | --- |
| A | **Redline Courier** — drift to charge, cash the charge into the sealed arch at the end of each of nine districts, storm-lit neon city, dawn-jump finale | 9 | 9 | 9 | 7 | **34** |
| B | **District Ascender** — climb nine stacked city tiers on ramps and skylanes | 9 | 7 | 8 | 9 | 33 |
| C | **Skyline Shift** — the road folds and rebuilds itself under you while you drive | 10 | 6 | 6 | 10 | 32 |
| D | **Storm Chaser** — drive into a hurricane, wind physically pushes you off line | 8 | 7 | 8 | 7 | 30 |
| E | **Nine Gates** — precision ramp parkour with a car, nine micro-tracks | 8 | 8 | 7 | 6 | 29 |
| F | **Toll Runner** — beat nine countdown gates through dense traffic | 7 | 8 | 8 | 5 | 28 |
| G | **Drift Photography** — score drift shots for a design catalogue | 7 | 5 | 8 | 8 | 28 |

### Choice: **A — Redline Courier**, shipped as *NINE DISTRICTS: REDLINE*

Why this one and not the most ambitious (C scored higher on wow/originality but stalls at 6
on both fun and visual ceiling — geometry that rebuilds under the car is expensive, jittery
and impossible to test blind, and it removes the one thing the studio's assets are about:
the cars).

Why A wins: one mechanic (drift→charge→spend), one setting (a rain-soaked nine-district
harbour city at night), one finale (the dawn bridge jump). Every asset in the studio folder
serves it: the garage is the collection guide, the hero car is from the roster, the city is
the "districts" the original was already named after. The mechanic is legible in ten seconds
(HUD charge ring + the seal you must break), it makes speed *earned* instead of held, and it
is cheap enough to polish: there is exactly one system to tune, one shader family to
beautiful, and one failure state to make generous.

### Design pillars

1. **Ten-second premise.** You are already at speed, the road is red, and a neon seal is
   closing ahead. Drifting is the only way through it.
2. **Charge is currency.** Drift wide and close to walls to fill the REDLINE ring; the seal
   eats a threshold of it. Miss the threshold and the seal survives, costing you seconds —
   never the run.
3. **Nine districts, nine moods.** Each sector changes palette, fog, grip, hazard and music
   stem: Foundry, Bazaar, Canal, Skybridge, Archive, Quarry, Cathedral, Ring, Dawn Spire.
4. **The finale pays.** District 9 is a ramp jump over the harbour at sunrise. If the jump
   fails you are dropped back on the ramp with a 4 s cost, so finishing is always reachable.

### Core loop (single run, 3–5 min)

`Title → Garage (pick hero car) → D1 Foundry (tutorial) → … → D9 Dawn Spire → Results → Restart`

- **Timer:** 4:30 of storm time, gates add +12 s, seal failures and crashes cost seconds.
- **REDLINE ring:** 0–100 %. Fills with slip angle × speed (+ bonus for grazing walls),
  drains slowly when driving straight, cashes into boost on release.
- **Boost:** +35 % top speed, FOV kick, exhaust flame, screen speed lines; the only way to
  clear the final jump.
- **Seal:** neon arch at each district boundary with a charge threshold; break it while
  charged → slow-mo shard burst, +12 s, district pip lights up. Not charged → hard bounce,
  −6 s, seal stays lit red.
- **Rank:** S/A/B from time left, seals broken, crashes, longest drift.

### Scope guardrails (cut on purpose)

No open world (the route is authored, one direction, invisible walls), no traffic-free
free-roam, no multiplayer, no humans, no dialogue, no car tuning. Every one of those would
cost polish budget on the things the player actually feels: drift, speed, impact, light.
