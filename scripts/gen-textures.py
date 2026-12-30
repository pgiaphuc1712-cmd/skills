"""Procedurally generates the PBR / POM / volumetric-noise textures used by the game.
Run:  /tmp/texvenv/bin/python scripts/gen-textures.py   (needs numpy + pillow)
Outputs go to game/public/textures (ignored by git only for the raw car models; textures are committed)."""
import numpy as np, os
from PIL import Image
OUT = os.path.join(os.path.dirname(__file__), '..', 'game', 'public', 'textures')
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(1712)

def value_noise2(h, w, cells, rng):
    g = rng.random((cells + 1, cells + 1)).astype(np.float32)
    ys = np.linspace(0, cells, h, endpoint=False); xs = np.linspace(0, cells, w, endpoint=False)
    y0 = ys.astype(int); x0 = xs.astype(int); fy = ys - y0; fx = xs - x0
    fy = fy * fy * (3 - 2 * fy); fx = fx * fx * (3 - 2 * fx)
    a = g[np.ix_(y0, x0)]; b = g[np.ix_(y0, x0 + 1)]; c = g[np.ix_(y0 + 1, x0)]; d = g[np.ix_(y0 + 1, x0 + 1)]
    top = a + (b - a) * fx[None, :]; bot = c + (d - c) * fx[None, :]
    return top + (bot - top) * fy[:, None]

def fbm2(h, w, octaves=6, base=4, rng=rng):
    out = np.zeros((h, w), np.float32); amp = 1.0; tot = 0; cells = base
    for _ in range(octaves):
        out += amp * value_noise2(h, w, cells, rng); tot += amp; amp *= 0.5; cells *= 2
    return out / tot

def normal_from_height(hgt, strength):
    gy, gx = np.gradient(hgt)
    n = np.stack([-gx * strength, gy * strength, np.ones_like(hgt)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return ((n * 0.5 + 0.5) * 255).astype(np.uint8)

def save(img, name):
    Image.fromarray(img).save(os.path.join(OUT, name), optimize=True)
    print('wrote', name, img.shape)

# 1. Asphalt (dark navy-charcoal, aggregate speckle, wear, cracks)
S = 2048
h = 0.55 * fbm2(S, S, 7, 6) + 0.35 * fbm2(S, S, 4, 24) + 0.25 * (rng.random((S, S)).astype(np.float32))
h = (h - h.min()) / (h.max() - h.min())
agg = (rng.random((S, S)) > 0.985).astype(np.float32)
h = np.clip(h + 0.12 * agg, 0, 1)
base = np.array([34, 38, 48], np.float32)[None, None, :] * (0.75 + 0.5 * h[..., None])
cracks = np.clip(1 - np.abs(fbm2(S, S, 3, 10) - 0.5) * 40, 0, 1)
base *= (1 - 0.25 * cracks[..., None])
save(np.clip(base, 0, 255).astype(np.uint8), 'asphalt_albedo.jpg')
save(normal_from_height(h, 9.0), 'asphalt_normal.png')
save((h * 255).astype(np.uint8), 'asphalt_height.png')
rough = np.clip(0.55 + 0.35 * fbm2(S, S, 5, 16) - 0.2 * h, 0, 1)
save((rough * 255).astype(np.uint8), 'asphalt_roughness.png')

# 2. Rock / canyon wall (displacement + POM height)
S = 2048
rh = 0.6 * fbm2(S, S, 7, 3) + 0.4 * fbm2(S, S, 6, 12)
rh = (rh - rh.min()) / (rh.max() - rh.min())
strata = 0.5 + 0.5 * np.sin((np.arange(S)[:, None] / S) * 36 * np.pi + 2.5 * rh)
col = np.stack([60 + 70 * strata, 52 + 45 * strata, 46 + 30 * strata], -1) * (0.7 + 0.6 * rh[..., None])
save(np.clip(col, 0, 255).astype(np.uint8), 'rock_albedo.jpg')
save(normal_from_height(rh, 14.0), 'rock_normal.png')
save((rh * 255).astype(np.uint8), 'rock_height.png')

# 3. Building facade atlas: 4x4 tiles of 512px, albedo + emissive window mask
T = 512; G = 4; S = T * G
alb = np.zeros((S, S, 3), np.float32) + np.array([44, 48, 58], np.float32)
emi = np.zeros((S, S, 3), np.float32)
for gy in range(G):
    for gx in range(G):
        tile_alb = alb[gy*T:(gy+1)*T, gx*T:(gx+1)*T]
        tile_alb += (fbm2(T, T, 4, 4)[..., None] - 0.5) * np.array([14, 14, 16], np.float32)
        cols = 6 + gx; rows = 8 + gy
        for r in range(rows):
            for c in range(cols):
                x0 = int((c + 0.2) * T / cols); x1 = int((c + 0.8) * T / cols)
                y0 = int((r + 0.2) * T / rows); y1 = int((r + 0.75) * T / rows)
                lit = rng.random() < 0.55
                tone = rng.integers(0, 4)
                tint = [np.array([255, 178, 96]), np.array([120, 240, 255]), np.array([255, 70, 200]), np.array([255, 255, 220])][tone]
                tile_alb[y0:y1, x0:x1] = np.array([18, 22, 32]) + 10 * rng.random()
                if lit:
                    emi[gy*T + y0:gy*T + y1, gx*T + x0:gx*T + x1] = tint * (0.5 + 0.5 * rng.random())
        ledge = np.zeros((T, T), np.float32); ledge[::128] = 1; ledge[:, ::128] = 1
        tile_alb[ledge > 0] *= 0.6
save(np.clip(alb, 0, 255).astype(np.uint8), 'facade_albedo.jpg')
save(np.clip(emi, 0, 255).astype(np.uint8), 'facade_emissive.png')

# 4. Wet ripple / puddle normal (used by water + wet road ripple sim)
S = 512
ph = fbm2(S, S, 5, 8) - 0.5
save(normal_from_height(ph, 3.0), 'puddle_normal.png')

# 5. Leaf (alpha + translucency) for mountain shrubs
S = 512
yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
leaf = np.clip(1 - ((xx - 0.5) / 0.42) ** 2 - ((yy - 0.5) / 0.5) ** 2, 0, 1) ** 0.5
vein = np.clip(1 - np.abs(xx - 0.5) * 40, 0, 1) * 0.3
rgba = np.zeros((S, S, 4), np.uint8)
rgba[..., 0] = np.clip((60 + 40 * fbm2(S, S, 4, 6)) , 0, 255)
rgba[..., 1] = np.clip((120 + 60 * fbm2(S, S, 4, 6) + 60 * vein), 0, 255)
rgba[..., 2] = 40
rgba[..., 3] = (leaf * 255).astype(np.uint8)
Image.fromarray(rgba, 'RGBA').save(os.path.join(OUT, 'leaf.png'), optimize=True); print('wrote leaf.png')

# 6. 3D FBM / Worley noise volume (128^3, R8) for volumetric clouds, smoke and erosion noise
N = 128
def noise3(n, cells):
    g = rng.random((cells + 1,) * 3).astype(np.float32)
    xs = np.linspace(0, cells, n, endpoint=False); i0 = xs.astype(int); f = xs - i0; f = f * f * (3 - 2 * f)
    def lerp_axis(arr, axis):
        a = np.take(arr, i0, axis=axis); b = np.take(arr, i0 + 1, axis=axis)
        shape = [1, 1, 1]; shape[axis] = n
        t = f.reshape(shape)
        return a + (b - a) * t
    v = g[:n, :n, :n] if False else None
    # sample grid of cells
    a = g[np.ix_(i0, i0, i0)]
    out = a
    return out
vol = np.zeros((N, N, N), np.float32)
amp = 1.0; tot = 0.0
for cells in (4, 8, 16, 32):
    g = rng.random((cells, cells, cells)).astype(np.float32)
    # trilinear upsample via scipy-free approach: repeat + smooth
    up = np.repeat(np.repeat(np.repeat(g, N // cells, 0), N // cells, 1), N // cells, 2)
    k = max(1, N // cells // 2)
    sm = up
    for axis in range(3):
        sm = (np.roll(sm, k, axis) + sm + np.roll(sm, -k, axis)) / 3
    vol += amp * sm; tot += amp; amp *= 0.5
vol /= tot
vol = (vol - vol.min()) / (vol.max() - vol.min())
# Worley-style cell feature mixed in for erosion detail
pts = rng.random((48, 3)).astype(np.float32) * N
zz, yy3, xx3 = np.mgrid[0:N, 0:N, 0:N].astype(np.float32)
dmin = np.full((N, N, N), 1e9, np.float32)
for p in pts:
    d = np.sqrt((xx3 - p[0]) ** 2 + (yy3 - p[1]) ** 2 + (zz3 := (zz - p[2])) ** 2) if False else np.sqrt((xx3 - p[0]) ** 2 + (yy3 - p[1]) ** 2 + (zz - p[2]) ** 2)
    dmin = np.minimum(dmin, d)
worley = 1 - dmin / dmin.max()
mix = np.clip(0.7 * vol + 0.3 * worley, 0, 1)
vol8 = (mix * 255).astype(np.uint8)
vol8.tofile(os.path.join(OUT, 'noise3d_128.r8'))
print('wrote noise3d_128.r8', vol8.shape)

# 7. Blue-noise style dither (256) for temporal jitter
bn = (rng.random((256, 256)) * 255).astype(np.uint8)
save(bn, 'dither256.png')
