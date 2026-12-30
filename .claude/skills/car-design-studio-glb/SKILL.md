---
name: car-design-studio-glb
description: Mine the user's Google Drive "Car Design Studio" car archives — download ZIPs, read studio READMEs/blueprint metrics, audit GLB node/material tables, and rig measured wheel pivots, steer-only calipers and pop-up headlights for three.js games.
---

# Car Design Studio GLB (Google Drive archives)

## Where things live

Drive folder **Car Design Studio — Project Archives** (`1eUMU-6Cha8-KhalM_wyTPZ2mrmoVPri6`) holds 11 cars (Vesper, Vane, Aeris, Noctis, Sola, Lumen, Strata, Forma, Regalia, Tidewater-63, Tamarack-62). Each `<Car>-Archive.zip` contains: native `.blend`, animated `.glb`, a self-contained Studio HTML (GLB embedded base64+gzip — extract by byte-offset if needed), blueprint sheets/PDF, `README.txt`, and Blender/Python sources. Standalone game-ready GLBs also sit in Drive root (e.g. `tidewater-63-universal.glb` 7 MB, `Tamarack_62.glb` 24 MB).

Working method: `download_file` stages binaries into the workspace `google_drive/` folder **without** passing bytes through context — then move them to `/tmp`, `unzip`, and read everything locally.

## Audit before rigging (python, GLB JSON chunk)

Parse header+chunk 0 and print: node/mesh/material counts, attribute sets per primitive, material names + clearcoat factors, and world transforms of wheel-ish nodes (walk the scene graph composing T·R·S). This gives you measured pivots instead of guesses.

Known rigs:

- **Tidewater-63** (oval GT, nose +Z): corners at (±0.812, 0.325, ±1.395); spin parts = `Wheel_*` + `Rim_*` + `Tyre_*` + `WheelNuts_*` siblings; `Caliper_*` steer-only (front). Materials already PBR clearcoat (`Paint_Tidewater_Clearcoat`, copper wheels). Wheelbase 2.790 m, tyre r 0.325 m. Blueprint `metrics.json` confirms tracks/lonIdx/frontSign.
- **Lumen C–05** (pop-up coupé, nose −X, Z up in Blender → glTF): `Wheel_FL` etc. are groups of ~38 meshes pivoting at (±1.302, 0.335/0.348, ±0.8); `Monobloc caliper *` steer-only; `Popup_L/R` hinge groups (children counter-translated) — animate by slerping node quaternion identity↔exported pose. 1024 meshes → merge static by material.
- **Tamarack-62** (nose +X): per-corner separate nodes (`Tire_FL`, `Rim_Centre_FL`, disc, caliper…) at (±1.397, 0.353, ±0.78/0.79). Beware `Arch_Liner_*` identity-transform nodes — never spin those (bug found in the earlier open-world build).

## Forward-axis normalization (three.js convention: car forward = +Z)

- nose +Z → orient Y = 0 · nose −X → orient Y = +90° · nose +X → orient Y = −90°
- Wheel spin axis: forward +Z → rotate about X (+); forward −X → rotate about Z (+). Steering (front pivot rotation.y): positive = left turn for both conventions above.

## Livery handling

Tidewater paint carries the works livery in its base-color map → recolour by **multiplying** material color. Lumen paint (`01 | ice silver`) is a flat factor → **replace** material color. Brake lens materials (`Light_Red`, `23 | vermilion`, …) should be cloned per car and driven via `emissiveIntensity`.

## V2 learnings (full 11-car collection)

- Latest generations: Tidewater-63, Tamarack-62, Lumen-C05-II, Vesper-K04-II,
  Vane-02-II, Aeris-R09-II, Noctis-G12-III, Sola-S06-II, Strata-X03-II,
  Forma-P16-II, Regalia-L08. Nose: Tidewater +Z, Tamarack +X, all II/III -X.
- Optimize with gltf-transform: prune → weld → simplify (ratio per car,
  error 0.0025–0.01) → resize big textures → meshopt. 190 MB → 34 MB.
- Rig generically: Wheel_* groups + suffixed orphans (Tidewater tyres live
  outside their group). Measure pivots from tyre-named meshes only; group
  bbox includes uprights/ducts. Calipers steer but don't spin; uprights static.
- Paint mats: `01 | …` on II-cars, `Fire | Rosso rame` (Forma),
  `Paint_Livery` (Tamarack), `Paint_Tidewater_Clearcoat`. Textured liveries
  tint (multiply); plain paints replace colour.
- Float quantized attributes before applyMatrix4/mergeGeometries; merge each
  wheel pivot internally too (Vane has 162 caliper-pin meshes).
- Headlight anchors: frontmost light-material cluster only (DRL wraps and
  roof bars drag centroids backwards). Exhausts: rear third only.
