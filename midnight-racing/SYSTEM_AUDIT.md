# SYSTEM_AUDIT.md — Phase 0 Hardware & Environment Audit

**Date:** 2026-12-31
**Auditor:** Arena Agent (Principal Game Engine Architect)
**Scope:** This document audits the machine this session actually runs on (the Arena cloud sandbox), and separately defines what must be audited on **your local machine** before heavy asset generation. The sandbox is **not** your PC — do not treat sandbox limits as your PC's limits.

> **Why this matters:** The mission asks to audit "my machine" (OS, CPU, RAM, GPU/VRAM, disk, Node/Python/Blender, Playwright/WebGPU). This agent session runs in a headless Linux sandbox with no GPU and no direct access to your PC's hardware. Everything below is split into **(A) verified sandbox facts** and **(B) your local machine — still to audit**, with a ready-to-run script so you can produce the local half in under a minute.

---

## (A) Sandbox audit — verified 2026-12-31 (this session's environment)

| Item | Verified value | Method |
|---|---|---|
| OS | Debian GNU/Linux 12 (bookworm), kernel 6.1.158 x86_64 | `uname -a`, `/etc/os-release` |
| CPU | 2 vCPU, Intel Xeon @ 2.60 GHz (KVM, 1 core × 2 threads), AVX2/AVX-512 | `lscpu`, `nproc` → 2 |
| RAM | 3.8 GiB total (4,034,452 kB), 0 swap | `free -h`, `/proc/meminfo` |
| Disk | 21 GB root, ~20 GB free (5% used) | `df -h` |
| GPU / VRAM | **None.** No `/dev/dri`, no `lspci` VGA/3D device, no Vulkan (`vulkaninfo` not found) | `lspci`, `ls /dev/dri` |
| Node | v22.22.3, npm 10.9.8, npx 10.9.8 | `node --version` |
| pnpm | **Not installed** (repo pins `pnpm@11.21.0` via `packageManager`) | `pnpm --version` → not found |
| Python | 3.11.2, pip 23.0.1 (bare: only pip/setuptools/wheel) | `python3 --version`, `pip list` |
| Blender | **Not installed** | `blender --version` → not found |
| Git / GitHub CLI | git 2.39.5, gh 2.23.0 | `git --version`, `gh --version` |
| Browser (Chromium/Firefox) | **None installed** | `which chromium google-chrome firefox` → empty |
| Playwright | **Not installed** (no global packages beyond corepack/npm) | `npm ls -g` |
| Outbound network (sandbox) | Allowed: `github.com`, `api.github.com`, `registry.npmjs.org`, `pypi.org`, `files.pythonhosted.org`. **Blocked:** `google.com`, `drive.google.com`, `download.blender.org`, `raw.githubusercontent.com`, `augmentclaude.com` (TLS fails) | `curl -sI` probes |
| Three.js (npm) | Latest `0.188.0` (MIT) — resolvable from sandbox | `npm view three version` |
| Display / Wayland | None (headless; no `DISPLAY`/`WAYLAND_DISPLAY`) | `env` |

### What the sandbox CAN do
- TypeScript authoring, `tsc` type-checking, unit tests (Node), Python pipeline scripts, docs, shader source authoring, Blender Python scripts (authored, not executed — no Blender binary).
- GitHub API reads (`api.github.com` reachable) for license/star verification.
- Google Drive connector reads (metadata + text extraction) for asset discovery — see `ASSETS_CATALOG.md`.

### What the sandbox CANNOT do (hard limits — no silent workarounds)
- **No WebGPU runtime verification.** No GPU, no browser, no `/dev/dri`. Any claim of "verified in a real browser with zero WGSL errors" **cannot** be made from here. That verification must run on your PC (or a GPU CI runner) via Playwright + Chromium with WebGPU enabled.
- **No Blender execution.** Blender cannot be downloaded here (`download.blender.org` blocked) and there is no GPU for Cycles/Eevee GPU paths. Blender pipeline scripts will be authored and unit-tested for syntax, but mesh optimization/LOD generation must execute on your PC.
- **No AI 3D model inference.** TripoSG (≥8 GB VRAM), TRELLIS.2 (≥24 GB), Kandinsky3D (~37 GB peak), PartCrafter (CUDA H20-class) all require NVIDIA CUDA GPUs that do not exist here. See `TOOLS_EVALUATION.md`.
- **No Drive ZIP download.** Drive ZIPs total ~498 MB; the sandbox cannot reach Google hosts, and the connector returns binary as base64 (would flood context). Full ZIP extraction must happen on your PC (or via a Drive download URL on a network that allows Google).
- **No Gmail / Figma reads right now.** Gmail connector: auth expired ("connection no longer valid — reconnect"). Figma connector: `Invalid scope` on team folders (needs reconnect / scope grant). Drive is the only working connector. See §C.

### Sandbox performance budgets (for CI/dev only — NOT game targets)
| Budget | Sandbox reality | Game target (your PC, see §B) |
|---|---|---|
| Build machine RAM | 3.8 GB — Vite + TS + Blender headless will swap/OOM if run here | 16 GB+ recommended for Blender + Vite + Playwright concurrently |
| CPU | 2 vCPU — physics/AI tests will be slow | 6+ cores recommended for Blender baking + AI traffic sim |
| Disk | 20 GB free — enough for code + docs, **not** for 498 MB ZIPs + Blender + node_modules + Playwright browsers + 1.2 GB city scene | 50 GB+ free recommended |

---

## (B) Your local machine — MUST audit before heavy buildout (Phase 0 gate)

The mission's Phase 0 §1 and Phase 2 engine gate both depend on **your** GPU/VRAM/OS, not the sandbox's. Run the included script on your PC and paste the output back (or share the generated file):

**Script:** `midnight-racing/scripts/local-audit.sh` (also `local-audit.ps1` for Windows)

```bash
# macOS / Linux
bash midnight-racing/scripts/local-audit.sh
# Windows (PowerShell)
powershell -ExecutionPolicy Bypass -File midnight-racing\scripts\local-audit.ps1
```

It collects: OS/version, CPU, RAM, GPU model + VRAM (via `system_profiler` / `wmic` / `lspci` / `nvidia-smi`), disk free, Node/Python/Blender versions, Chrome version + WebGPU support (`chrome://gpu` summary), and Playwright availability. Output is written to `midnight-racing/local-audit-output.txt`.

**Decision thresholds this audit unlocks:**
- **WebGPU path tracing (Photo Mode/Garage):** requires a desktop Chrome/Edge with a discrete GPU (RTX 3060-class or better, 8 GB+ VRAM). Integrated GPUs (Intel Iris, Apple M1 base) can run the raster driving pipeline but path tracing must be capped to low sample counts or deferred.
- **Blender asset pipeline:** Blender 4.2 LTS+ (5.x if available) with Cycles GPU support; 16 GB RAM minimum for 11-car LOD baking.
- **AI 3D generation (optional, not on critical path):** TripoSG needs ≥8 GB VRAM; TRELLIS.2 needs ≥24 GB. If your GPU is below that, the plan uses Hugging Face Spaces / cloud inference instead — **no local install will be attempted** (see `TOOLS_EVALUATION.md`).
- **Playwright WebGPU verification:** Chromium with `--enable-unsafe-webgpu` / SwiftShader fallback for CI; real-GPU run on your PC for shader-error sign-off.

> **Gate rule (from mission):** If your local audit shows hardware that cannot run the default Three.js WebGPU target at Ultra, we do **not** silently downgrade — we document the constraint and implement the closest real approximation (see Phase 5 checklist in `PROGRESS.md`). Switching engines away from Three.js WebGPU requires your explicit approval.

---

## (C) Connected apps status (2026-12-31)

| App | Status | Evidence | Action needed |
|---|---|---|---|
| Google Drive | ✅ Working | Listed `Car Design Studio — Project Archives` (20 items), `— Games` (2 HTML), `— Reels` (10 items); read `00 - Collection Guide.pdf` | None — this is the asset source of truth |
| Gmail | ❌ Auth expired | `list_messages` → `auth_error: connection no longer valid` | **Reconnect Gmail in Arena** if you want email-based spec/asset cross-checks. Not blocking Phase 0 (Drive has the assets). |
| Figma | ❌ Scope denied | `get_team_projects` → `Invalid scope` on team `1713279338376265542` | **Reconnect Figma / grant file-read scope** if UI designs live there. Not blocking Phase 0 (UI will be built from `RESEARCH.md` + code). |
| Google Slides | Not probed | — | Only needed if design decks live there; probe on demand. |

---

## (D) Toolchain versions pinned for the game (to be created in Phase 2)

| Tool | Pinned / target | Why |
|---|---|---|
| Node | ≥22.18 (repo `engines`) | Matches sandbox v22.22.3; Vite 6/7 + TS 5.x |
| TypeScript | 5.x strict | Zero-error gate (Phase 8) |
| Three.js | `0.188.0` (latest verified) with WebGPU renderer (`WebGPURenderer`) | Default target per mission; engine gate in `ARCHITECTURE.md` |
| Vite | 6.x | Dev server + production bundle; preview host allowlist for Arena live preview |
| Blender | 4.2 LTS minimum (5.x preferred) | Asset pipeline; `mcp-for-blender` (GPL-3.0, tool-only) for automation |
| Playwright | Latest, Chromium channel | Headless WebGPU + UI flow verification (Phase 8) |
| Python (pipeline) | 3.11+ | Blender Python + mesh/LOD scripts |

---

## (E) Risks & mitigations (sandbox vs. local)

1. **Risk: Sandbox has no GPU → false "verified" claims.** Mitigation: every Phase 5/8 verification item in `PROGRESS.md` is marked `sandbox: author-only` vs `local: runtime-verified`. Nothing is marked done until the local Playwright run passes.
2. **Risk: 3.8 GB RAM sandbox → OOM on `pnpm install` / Vite build.** Mitigation: game code lives in `midnight-racing/` with its own `package.json`; install/build is expected on your PC. Sandbox runs only `tsc --noEmit` on pure-logic modules where possible.
3. **Risk: Drive ZIPs (~498 MB) + Reels (~700 MB) exceed sandbox disk/context.** Mitigation: catalog from metadata + Collection Guide now; full extraction on your PC (see `ASSETS_CATALOG.md` §Pipeline).
4. **Risk: Gmail/Figma connectors down → missing specs/designs.** Mitigation: proceed on Drive + research; reconnect connectors before Phase 7 (UI) if designs are needed.

---

*Next: `ASSETS_CATALOG.md` (11-car breakdown) → `TOOLS_EVALUATION.md` (10 tools + augmentclaude) → `PROGRESS.md` (full build checklist). Phase 0 gate: present this file + catalog + tools evaluation and await your local audit output + approval before Phase 1 heavy research/buildout.*
