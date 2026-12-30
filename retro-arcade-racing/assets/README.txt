Car Design Studio — full 11-car collection (latest generation of each model).

Raw sources live outside the repo (downloaded from Google Drive "Car Design
Studio — Project Archives"): Tidewater-63, Tamarack-62, Lumen-C05-II,
Vesper-K04-II, Vane-02-II, Aeris-R09-II, Noctis-G12-III, Sola-S06-II,
Strata-X03-II, Forma-P16-II, Regalia-L08.

Optimization pipeline (per car, @gltf-transform/cli 4.5.1):
  prune -> weld -> simplify (ratio tuned per car, error 0.0025-0.01)
  -> [resize 1024 for Tamarack's 11 MB liveries] -> meshopt
Result: assets/opt/<id>.glb — 190 MB raw -> 34.3 MB total, every car
<= 305k triangles (was up to 1.46M), EXT_meshopt_compression +
KHR_mesh_quantization, decoded at load by three's MeshoptDecoder.

build.py embeds all eleven as base64 into the single-file index.html.
The GLBs themselves are gitignored; index.html is the deliverable.
