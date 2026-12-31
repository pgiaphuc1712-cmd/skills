#!/usr/bin/env bash
# Midnight Racing — Local Machine Audit (Phase 0 §B)
# Run on YOUR PC (macOS/Linux):  bash midnight-racing/scripts/local-audit.sh
# Output: midnight-racing/local-audit-output.txt  (paste back or share)
set -u
OUT="midnight-racing/local-audit-output.txt"
mkdir -p "$(dirname "$OUT")"
{
echo "=== Midnight Racing Local Audit ==="
echo "Date: $(date -u +%FT%TZ 2>/dev/null || date)"
echo "--- OS ---"
uname -a 2>/dev/null || true
sw_vers 2>/dev/null || true
cat /etc/os-release 2>/dev/null | head -5 || true
echo "--- CPU ---"
sysctl -n machdep.cpu.brand_string 2>/dev/null || lscpu 2>/dev/null | head -15 || true
echo "--- RAM ---"
sysctl hw.memsize 2>/dev/null || free -h 2>/dev/null || true
echo "--- GPU ---"
system_profiler SPDisplaysDataType 2>/dev/null | head -40 || true
lspci 2>/dev/null | grep -i -E "vga|3d|display" || true
nvidia-smi 2>/dev/null | head -25 || echo "(nvidia-smi not found — AMD/Intel/Apple GPU likely)"
echo "--- Disk ---"
df -h . 2>/dev/null | head -5 || true
echo "--- Toolchain ---"
node --version 2>/dev/null || echo "node: NOT FOUND"
npm --version 2>/dev/null || true
python3 --version 2>/dev/null || echo "python3: NOT FOUND"
blender --version 2>/dev/null | head -2 || echo "blender: NOT FOUND"
git --version 2>/dev/null || true
echo "--- Browser / WebGPU ---"
google-chrome --version 2>/dev/null || google-chrome-stable --version 2>/dev/null || echo "chrome: NOT FOUND (install desktop Chrome for WebGPU)"
echo "Open chrome://gpu and confirm WebGPU status = Hardware accelerated."
echo "--- Playwright ---"
npx playwright --version 2>/dev/null || echo "playwright: NOT FOUND (npm i -D playwright + npx playwright install chromium)"
echo "=== End ==="
} | tee "$OUT"
echo "Saved to $OUT — please share this file's contents."
