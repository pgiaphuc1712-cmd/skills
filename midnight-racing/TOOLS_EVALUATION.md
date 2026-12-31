# TOOLS_EVALUATION.md — Skills, Tools & GitHub Ecosystem Evaluation (Phase 0)

**Date:** 2026-12-31
**Method:** Each candidate's repo README + GitHub API (license, stars, updated) read 2026-12-31. Hardware check against `SYSTEM_AUDIT.md` (sandbox: no GPU, 3.8 GB RAM; your PC: pending local audit). **Rule applied:** no tool is installed/run locally unless its license + VRAM/OS requirements pass. Heavy AI models that cannot run on your hardware are **not** installed — the working alternative is stated instead.

> **Sandbox vs. your PC:** "Cannot run here" means the sandbox (no GPU). "Cannot run on your PC" can only be decided after your local audit (§B of `SYSTEM_AUDIT.md`). Verdicts below assume a typical gaming PC (8–16 GB VRAM) and flag the exact threshold where the verdict flips.

---

## 1. Verdict summary

| # | Tool | License | VRAM / HW | Verdict |
|---|---|---|---|---|
| 1 | augmentclaude.com (skills marketplace) | Per-skill (varies) | None (web) | **USE (browse)** — source of Claude skills, not a 3D engine |
| 2 | armory3d/armory | NOASSERTION (verify `license.md`) | CPU (editor) | **REFERENCE ONLY** — not our runtime; Armory Engine is a separate repo |
| 3 | wgsxm/PartCrafter | MIT | CUDA GPU (H20-class tested) | **OPTIONAL (props)** — cloud/HF Spaces; not hero cars |
| 4 | VAST-AI-Research/TripoSG | MIT (code+weights) | ≥8 GB VRAM CUDA | **OPTIONAL (props)** — local if your GPU ≥8 GB, else HF Spaces |
| 5 | microsoft/TRELLIS.2 | MIT | ≥24 GB VRAM (A100/H100) | **CLOUD ONLY** — HF Spaces; do not install locally unless ≥24 GB |
| 6 | princeton-vl/infinigen | BSD-3-Clause | CPU+GPU, hours of bake | **REFERENCE ONLY** — procedural-world patterns, not a dependency |
| 7 | ahujasid/mcp-for-blender | GPL-3.0 | CPU, no VRAM | **INSTALL (tool-only)** — Blender automation; do not embed in game |
| 8 | vvoovv/blosm | None on GitHub (README: GPL) | CPU (Blender addon) | **INSTALL (city blockout)** — verify license + OSM ODbL before shipping |
| 9 | ai-forever/Kandinsky3D | Apache-2.0 | ~37 GB peak (H100) | **CLOUD ONLY** — HF Spaces; do not install locally |
| 10 | Prithvi-Web/cinematic-city-blender | MIT | CPU (MacBook Air render) | **ADOPT (city foundation)** — code patterns + guide; not the 1.2 GB scene verbatim |
| — | Three.js (our runtime) | MIT | WebGPU (desktop Chrome) | **ADOPT** — `0.188.0` verified; default target per mission |

---

## 2. Per-tool detail

### 2.1 https://augmentclaude.com/ — Claude Skills marketplace
- **What it is:** Curated marketplace of 2,900+ Claude skills in 23 bundles (Marketing, Engineering, Web Design, CAD & Generative Design [116 skills], Game Development [157 skills], etc.). Install via Claude Code extension or per-skill install. Not a 3D engine, shader library, or audio DSP tool.
- **License:** Per-skill (MIT / proprietary / Anthropic terms vary — each skill page states it). No single license to verify.
- **Hardware:** None (web + Claude Code).
- **Verdict: USE (browse).** Mine the **Game Development** + **CAD & Generative Design** categories for skills relevant to Three.js/WebGPU, Blender pipeline, and audio. Do not treat it as a substitute for the engine, physics, or DSP work in `PROGRESS.md`. No install in sandbox (network-blocked anyway).

### 2.2 https://github.com/armory3d/armory — Armory (3D editor + paint)
- **What it is:** "3D Graphics Creation Tools" — `/editor` (3D editor) + `/paint` (texture painting). 5,663 stars, active (updated 2026-12-31). **Not** the Armory game engine — the engine lives in the separate `armory3d/armoryblend` repo (Blender addon). The mission's link points at the tools repo.
- **License:** GitHub API reports `NOASSERTION` (no SPDX detected); repo contains `license.md` (could not fetch raw from sandbox — `raw.githubusercontent.com` blocked). **Must verify `license.md` before any use.**
- **Hardware:** CPU editor; no VRAM floor stated.
- **Verdict: REFERENCE ONLY.** Our runtime is Three.js WebGPU (browser), our DCC is Blender. Armory's editor/paint do not fit either. Do not install. If engine comparison is ever needed, evaluate `armoryblend` separately — but switching engines requires your approval (mission gate).

### 2.3 https://github.com/wgsxm/PartCrafter — PartCrafter (NeurIPS 2025)
- **What it is:** Structured image-to-3D mesh generation via compositional latent diffusion transformers — generates **multiple parts** (e.g., robot parts) from one image. 2,655 stars, MIT, active. Tested on Debian 12 + NVIDIA H20, `torch-2.5.1+cu124`, Python 3.11.
- **License:** MIT (code + checkpoints on HF). RMBG-1.4 background removal is non-commercial — swap for commercial use.
- **Hardware:** CUDA GPU required (H20-class in tests). No CPU fallback.
- **Verdict: OPTIONAL (props only).** Hero cars already exist in Car Design Studio — no generation needed. PartCrafter could split prop images into parts (e.g., street furniture) **if** your PC has a CUDA GPU. Sandbox: **cannot run** (no GPU). Alternative: HF Spaces demo (`huggingface.co/spaces/alexnasa/PartCrafter`). Do not install locally until local audit confirms CUDA GPU.

### 2.4 https://github.com/VAST-AI-Research/TripoSG — TripoSG
- **What it is:** High-fidelity image-to-3D via large-scale rectified flow transformers + SDF VAE (1.5B params, 2048 latent tokens). 2,196 stars, MIT (code + weights; Diffusers parts Apache-2.0). Outputs `.glb` with face-count control.
- **License:** MIT.
- **Hardware:** **≥8 GB VRAM CUDA** (stated requirement).
- **Verdict: OPTIONAL (props only).** Same reasoning as PartCrafter: not needed for hero cars. If your GPU is ≥8 GB VRAM, TripoSG is the most practical local generator for props (traffic cars, buildings, canyon rocks). If below 8 GB, use HF Spaces (`huggingface.co/spaces/VAST-AI/TripoSG`). Sandbox: **cannot run**.

### 2.5 https://github.com/microsoft/TRELLIS.2 — TRELLIS.2 (4B)
- **What it is:** State-of-the-art image-to-3D (4B params, O-Voxel sparse structure, full PBR: baseColor/roughness/metallic/opacity). 14,289 stars, MIT. 512³ in ~3s, 1536³ in ~60s **on H100**.
- **License:** MIT (code + `TRELLIS.2-4B` weights on HF).
- **Hardware:** **≥24 GB VRAM, Linux only, CUDA 12.4** (A100/H100 verified). Flash-attn backend.
- **Verdict: CLOUD ONLY.** Do **not** install locally unless your PC has ≥24 GB VRAM (rare for gaming PCs). Use HF Spaces (`huggingface.co/spaces/microsoft/TRELLIS.2`) for any prop generation. Sandbox: **cannot run**. Never silently install broken heavy models — this is the explicit "tell me clearly" case from the mission.

### 2.6 https://github.com/princeton-vl/infinigen — Infinigen
- **What it is:** Infinite photorealistic procedural worlds (CVPR 2023): nature, indoors, articulated assets — all procedural in Blender. 8,008 stars, BSD-3-Clause, active.
- **License:** BSD-3-Clause (permissive, compatible).
- **Hardware:** Blender + CPU/GPU; generation + rendering takes hours per scene. Sandbox (3.8 GB RAM, no GPU) **cannot run** it.
- **Verdict: REFERENCE ONLY.** Valuable as a **pattern library** for procedural biome generation (terrain, vegetation, rock erosion noise — directly relevant to Phase 3 Canyon + Phase 5 erosion). Do not add as a runtime/build dependency. Cherry-pick ideas; write our own Three.js/Blender procedural code.

### 2.7 https://github.com/ahujasid/mcp-for-blender — MCP for Blender
- **What it is:** Community MCP server + Blender addon to control Blender 3D with any LLM (formerly `blender-mcp`, now `mcp-for-blender` on PyPI). 42,855 stars, active. Install via `uvx mcp-for-blender setup` + addon enable in Blender.
- **License:** **GPL-3.0** (copyleft). Safe as a **development tool** (drives Blender); must **not** be embedded/copied into game code or shipped assets' build chain in a way that triggers copyleft on the game. Keep it as a local dev tool only.
- **Hardware:** CPU only, no VRAM. Runs on your PC with Blender.
- **Verdict: INSTALL (tool-only, on your PC).** This is the mission's "Blender asset pipeline (Python scripts / `mcp-for-blender`)" — adopt for automated car normalization, LOD/meshlet prep, and city assembly. Sandbox: cannot run (no Blender), but pipeline scripts will be authored to be MCP-compatible.

### 2.8 https://github.com/vvoovv/blosm — Blosm (Blender-OSM)
- **What it is:** Blender addon for one-click import of OpenStreetMap data, Google 3D cities, and real terrain (buildings, roads as curves with width, rivers/forests as polygons, GPX tracks). 2,389 stars, active. Base version free; Pro version paid (Gumroad).
- **License:** GitHub API reports **no license** (`None`); README states "source code is available under GPL license" (branch `release`). **Verify the `release` branch LICENSE before use.** Separately, **OpenStreetMap data is ODbL** — any shipped map derived from OSM must carry OSM attribution/share-alike compliance. Google 3D Tiles have their own terms.
- **Hardware:** CPU (Blender addon), no VRAM floor.
- **Verdict: INSTALL (city blockout, on your PC).** Best practical tool for the **Urban District** base (real street grid → stylized midnight neon district). Use base (free) version; dress with our own procedural neon/road/props. Do not ship raw OSM geometry without ODbL review.

### 2.9 https://github.com/ai-forever/Kandinsky3D — Kandinsky3D
- **What it is:** Image-to-3D with PBR (albedo + packed metallic-roughness → GLB). Two-stage DiT (512³ coarse + 2048³ detail), 8.77B params. 363 stars, Apache-2.0. Benchmarks on H100: 105.6s, **37.4 GiB peak VRAM**; beats TRELLIS.2 on user preference (59.4%).
- **License:** Apache-2.0 (code + HF checkpoints).
- **Hardware:** ~37 GB peak VRAM — **datacenter GPU only**.
- **Verdict: CLOUD ONLY.** Do not install locally. HF Spaces / cloud inference only, if ever needed for props. Sandbox: **cannot run**. Not on the critical path.

### 2.10 https://github.com/Prithvi-Web/cinematic-city-blender — Cinematic City (City Map foundation)
- **What it is:** A 10-second 8K Manhattan film built **entirely with Blender code** (7.5M tris, 1,311 people, 150 vehicles, zero downloaded models/textures). Full scene (1.2 GB, Blender 5.3+), source, 15-chapter guide, and a Claude Code skill to reproduce it. 800 stars, MIT, active. Rendered on a MacBook Air with no fan (CPU-friendly).
- **License:** MIT (compatible with commercial game use; verify media assets if reused).
- **Hardware:** CPU Blender; no VRAM floor. Sandbox cannot run Blender, but the **code patterns** are portable.
- **Verdict: ADOPT (City Map foundation — as patterns, not verbatim scene).** Directly evaluate for Urban District: procedural building detail (per-part random seed for material variation), traffic driving model, sign/billboard generation, haze/light-shaft compositing, pixel-level review workflow. We will **not** import the 1.2 GB Manhattan scene as our map (wrong city, wrong scale for driving, film-oriented) — we adopt its **procedural generation techniques** + guide chapters for our midnight district. This is the mission's "evaluate specifically for our City Map foundation" — answer: **yes, as technique source; no, as direct map import.**

### 2.11 Three.js (our runtime — not in the mission list, evaluated for completeness)
- **What it is:** `three` npm package, WebGPU renderer (`WebGPURenderer` + TSL nodes), MIT, 123k+ stars. Latest `0.188.0` verified 2026-12-31.
- **Hardware:** Desktop Chrome/Edge with WebGPU (discrete GPU recommended for Ultra; integrated GPUs run raster pipeline at reduced settings).
- **Verdict: ADOPT (default target).** Engine gate (Phase 2) will formally compare vs. alternatives (Babylon.js, PlayCanvas, Godot Web) — but Three.js WebGPU is the only option that satisfies **browser + WebGPU compute + TSL shaders + GLB pipeline** without a native install. No switch without your approval.

---

## 3. What will NOT be installed (and why — no silent failures)

| Tool | Why not installed locally | Working alternative |
|---|---|---|
| TRELLIS.2 | Needs ≥24 GB VRAM; most gaming PCs have 8–16 GB | HF Spaces demo for prop generation |
| Kandinsky3D | Needs ~37 GB VRAM (H100) | HF Spaces / cloud |
| PartCrafter / TripoSG (if GPU <8 GB) | Need CUDA GPU | HF Spaces demos |
| Infinigen (as dependency) | Hours of bake, heavy Blender scenes | Adopt patterns; write our own procedural code |
| Armory editor/paint | Wrong tool (not runtime, not Blender) | Blender + Three.js |
| augmentclaude skills (bulk) | Per-skill licenses vary; marketplace, not engine | Browse Game Dev + CAD categories selectively |

**Install plan (your PC, after local audit):** Blender 4.2+ → `mcp-for-blender` (tool-only) → Blosm base (city blockout) → Node 22 + `midnight-racing` npm install → Playwright Chromium (WebGPU). Nothing else is installed until `PROGRESS.md` tickets call for it.

---

*Next: `PROGRESS.md` (full granular checklist). Phase 0 gate: confirm verdicts + share local audit output before Phase 1.*
