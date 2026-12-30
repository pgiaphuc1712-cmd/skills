#!/usr/bin/env python3
"""Build the single-file game: bundle src/main.js (+ three.js) with esbuild and
embed the full 11-car Car Design Studio collection (meshopt-optimized GLBs)
as base64 into template.html -> index.html.
Usage:  npm install && python3 build.py
Assets: assets/opt/<id>.glb — produced from the Drive archives with
        gltf-transform (prune -> weld -> simplify -> [resize] -> meshopt).
"""
import base64
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BUNDLE = ROOT / ".bundle-tmp.js"

CAR_IDS = [
    "tidewater", "tamarack", "lumen", "vesper", "vane", "aeris",
    "noctis", "sola", "strata", "forma", "regalia",
]


TEX_FILES = ["asphalt_albedo.png", "asphalt_normal.png", "asphalt_rough.png", "grass_albedo.png"]


def build_textures() -> str:
    tex_dir = ROOT / ".tex"
    if not all((tex_dir / n).exists() for n in TEX_FILES):
        subprocess.run(["node", str(ROOT / "tools" / "bake-textures.mjs")], cwd=ROOT, check=True)
    parts = []
    for n in TEX_FILES:
        b64 = base64.b64encode((tex_dir / n).read_bytes()).decode()
        parts.append(f'"{n[:-4]}":"data:image/png;base64,{b64}"')
    return "window.TEX={" + ",".join(parts) + "};"


def main() -> int:
    esbuild = ROOT / "node_modules" / ".bin" / "esbuild"
    if not esbuild.exists():
        print("esbuild not found — run `npm install` first.", file=sys.stderr)
        return 1
    cmd = [
        str(esbuild), "src/main.js", "--bundle", "--minify", "--format=iife",
        "--target=es2020", f"--outfile={BUNDLE}",
    ]
    print("+", " ".join(cmd))
    subprocess.run(cmd, cwd=ROOT, check=True)
    subprocess.run(["node", "--check", str(BUNDLE)], check=True)
    print(f"bundle OK: {BUNDLE.stat().st_size / 1e6:.2f} MB")

    parts = []
    total = 0
    for cid in CAR_IDS:
        p = ROOT / "assets" / "opt" / f"{cid}.glb"
        if not p.exists():
            print(f"missing {p} — see assets/README.txt", file=sys.stderr)
            return 1
        raw = p.read_bytes()
        total += len(raw)
        parts.append(f'"{cid}":"{base64.b64encode(raw).decode()}"')
        print(f"  {cid:10s} {len(raw)/1e6:6.2f} MB")
    cars_js = "window.CAR_MODELS={" + ",".join(parts) + "};"
    print(f"cars total: {total/1e6:.1f} MB raw")

    html = (ROOT / "template.html").read_text(encoding="utf-8")
    bundle_js = BUNDLE.read_text(encoding="utf-8")
    html = html.replace("%%CARS_B64%%", cars_js + build_textures())
    # avoid accidental </script> breakage from bundle contents
    bundle_js = bundle_js.replace("</script", "<\\/script")
    html = html.replace("/*__BUNDLE__*/", bundle_js)

    out = ROOT / "index.html"
    out.write_text(html, encoding="utf-8")
    print(f"wrote {out} ({out.stat().st_size / 1e6:.1f} MB) — open it in any modern browser, no server needed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
