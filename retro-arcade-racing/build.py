#!/usr/bin/env python3
"""Build the single-file game: bundle src/main.js (+ three.js) with esbuild and
embed both Car Design Studio GLBs as base64 into template.html -> index.html.
Usage:  npm install && python3 build.py
Assets: assets/tidewater-63.glb, assets/lumen-c05.glb (from your Drive zips).
"""
import base64
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BUNDLE = ROOT / ".bundle-tmp.js"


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
    # syntax-check the bundle before embedding
    subprocess.run(["node", "--check", str(BUNDLE)], check=True)
    print(f"bundle OK: {BUNDLE.stat().st_size / 1e6:.2f} MB")

    tide = ROOT / "assets" / "tidewater-63.glb"
    lumen = ROOT / "assets" / "lumen-c05.glb"
    for p in (tide, lumen):
        if not p.exists():
            print(f"missing {p} — copy it from your Drive archive (see assets/README.txt)", file=sys.stderr)
            return 1

    html = (ROOT / "template.html").read_text(encoding="utf-8")
    bundle_js = BUNDLE.read_text(encoding="utf-8")
    html = html.replace("%%TIDEWATER_B64%%", base64.b64encode(tide.read_bytes()).decode())
    html = html.replace("%%LUMEN_B64%%", base64.b64encode(lumen.read_bytes()).decode())
    # avoid accidental </script> breakage from bundle contents
    bundle_js = bundle_js.replace("</script", "<\\/script")
    html = html.replace("/*__BUNDLE__*/", bundle_js)

    out = ROOT / "index.html"
    out.write_text(html, encoding="utf-8")
    print(f"wrote {out} ({out.stat().st_size / 1e6:.1f} MB) — open it in any modern browser, no server needed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
