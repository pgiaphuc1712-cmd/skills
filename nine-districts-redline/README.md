# NINE DISTRICTS: REDLINE

A 3–5 minute neon street-racing game. One car, one road, nine districts, one storm.
Drift to fill the REDLINE ring, spend it as boost, and break the seal at the end of every
district to buy more time before the storm closes the city. Finish with the harbour jump
to the Dawn Spire.

Single self-contained HTML file — double-click `nine-districts-redline.html` and play.
No install, no network, no account.

## Controls

| Key | Action |
| --- | --- |
| `W` `A` `S` `D` / arrows | Throttle, steer, brake |
| `Space` | Drift / handbrake (this is how you charge) |
| `Shift` | Boost (spends the ring) |
| `Enter` | Confirm / start |
| `Esc` or `P` | Pause (settings live here) |
| `R` | Restart run |
| `M` | Mute |

## How to play

1. **Drift to charge.** Hold `Space` through a corner (or weave) — the ring on the left
   fills with slip angle. It drains when you drive straight, so keep working.
2. **Break the seal.** Each district ends at a seal gate. Cross it with the ring at or
   above the threshold shown in the top-right panel and you gain +15 s. Miss it and you
   lose 6 s. The run continues either way.
3. **Spend it.** `Shift` converts charge into speed; it is the difference between clearing
   the finale ramp and falling in the harbour.
4. **Beat the storm.** The timer is the whole game. Crashes cost 1.2 s each on top of the
   speed you lose.
5. **Finish.** Nine districts, then the ramp — hit it at speed and land at the Spire.
   Rank is scored from seals broken, time left and crashes.

## Run the source

```bash
npm install         # three + esbuild, dev only
node build.mjs      # -> dist/nine-districts-redline.html
node tools/serve.mjs  # optional: http://localhost:4173
```

## Automated play-tests

Requires `puppeteer-core` and `@sparticuz/chromium` on `NDR_TOOLS` (default
`/tmp/gametools/node_modules`), plus the Amazon Linux shared libs in `LD_LIBRARY_PATH`.

```bash
# deterministic completion test (autopilot, no wall-clock dependency)
node tools/autoplay.mjs --mode=playthrough --quality=low --w=960 --h=540

# screenshot set across all nine districts, drift, boost, seal, jump, pause
node tools/gallery.mjs
```

`window.__ndr` exposes a debug API in the browser console (`startRun`, `teleport`,
`setInput`, `renderFrames`, `state`, …).

## Files

- `src/` — game source (`main.js`, `game.js`, `route.js`, `city.js`, `car.js`, `hazards.js`,
  `fx.js`, `sky.js`, `post.js`, `audio.js`, `hud.js`, `input.js`, `config.js`, `style.css`)
- `dist/nine-districts-redline.html` — the build (also the file uploaded to Drive)
- `tools/` — build-free static server, automated play-tester, screenshot gallery
- `PROGRESS.md`, `CREDITS.md` — round-by-round log and asset/licence list
