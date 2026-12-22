"""Bakes eight cloud impostors with six-way lighting: marches real density volumes along +-x, +-y, +-z.
cloudA.webp rgb = light from right, left, top; cloudB.webp rgb = light from behind, light from the viewer, opacity. 4x2 tiles of 512 px."""
import os, sys, numpy as np
from numba import njit, prange
from PIL import Image
from scipy.ndimage import gaussian_filter
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets'); NX, NY, NZ = (200, 200, 100) if 'fast' in sys.argv else (400, 400, 200)

@njit(cache=True, inline='always')
def h3(x, y, z, s):
    n = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) & 0xFFFFFFFF; n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF; n = ((n ^ (n >> 16)) * 1911520717) & 0xFFFFFFFF; return n ^ (n >> 15)
@njit(cache=True, inline='always')
def vn(x, y, z, s):
    a = int(np.floor(x)); b = int(np.floor(y)); c = int(np.floor(z)); u = x - a; v = y - b; w = z - c; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w); r = 0.0
    for k in range(2):
        for j in range(2):
            for i in range(2): r += (h3(a + i, b + j, c + k, s) & 0xFFFF) / 65535.0 * (u if i else 1 - u) * (v if j else 1 - v) * (w if k else 1 - w)
    return r
@njit(cache=True, inline='always')
def wo(x, y, z, s):
    a = int(np.floor(x)); b = int(np.floor(y)); c = int(np.floor(z)); d = 9.0
    for k in range(-1, 2):
        for j in range(-1, 2):
            for i in range(-1, 2):
                h = h3(a + i, b + j, c + k, s); dx = a + i + (h & 1023) / 1023.0 - x; dy = b + j + ((h >> 10) & 1023) / 1023.0 - y; dz = c + k + ((h >> 20) & 1023) / 1023.0 - z; d = min(d, dx * dx + dy * dy + dz * dz)
    return np.sqrt(d)

@njit(parallel=True, cache=True)
def density(balls, seed, kind):
    """Local box x,y in [-1,1], z in [-.5,.5]."""
    D = np.zeros((NZ, NY, NX), np.float32); nb = balls.shape[0]
    for k in prange(NZ):
        z = (k + .5) / NZ - .5
        for j in range(NY):
            y = 1 - 2 * (j + .5) / NY
            for i in range(NX):
                x = 2 * (i + .5) / NX - 1; f = -9.0
                if kind == 0:
                    for b in range(nb):
                        d = 1 - np.sqrt((x - balls[b, 0]) ** 2 + ((y - balls[b, 1]) * 1.06) ** 2 + (z - balls[b, 2]) ** 2) / balls[b, 3]; f = max(f, d)
                    if f < -.55: continue
                    n = vn(x * 2.6 + 9, y * 3.4, z * 3, seed) * .46 + vn(x * 5.5, y * 6.5 + 5, z * 6, seed + 1) * .30 + vn(x * 12, y * 13, z * 13, seed + 2) * .24 - .5
                    w1 = 1 - wo(x * 4.6 + n * 1.4, y * 5.5, z * 5.5 + n, seed + 3)
                    g = f * .95 + n * 1.15 + (w1 - .45) * .60 - .04
                    if g < -.40: continue
                    w2 = 1 - wo(x * 11, y * 12 + n * 2, z * 12, seed + 4); w3 = 1 - wo(x * 25, y * 25, z * 25 + n * 2, seed + 5); w4 = vn(x * 34, y * 38, z * 34, seed + 6) * .6 + vn(x * 70, y * 75, z * 70, seed + 7) * .4
                    g += (w2 - .45) * .42 + (w3 - .45) * .26 + (w4 - .5) * .30; base = min(1., max(0., (y + .50 + n * .30) / .26)); g = g * base - (1 - base) * .30
                    D[k, j, i] = min(1., max(0., g * 1.25)) ** 1.2
                else: # torn stratus / scud
                    r = np.sqrt((x * 1.0) ** 2 + (y * (1.7 if kind == 1 else 1.25)) ** 2 + (z * 1.8) ** 2); wx = vn(x * 2, y * 2, z * 2, seed) - .5; wy = vn(x * 2 + 7, y * 2, z * 2, seed + 1) - .5; X = x + wx * .7; Y = y + wy * .7
                    n = vn(X * 2.2, Y * 4.5, z * 3, seed + 2) * .5 + vn(X * 5, Y * 10, z * 6, seed + 3) * .28 + vn(X * 11, Y * 20, z * 12, seed + 4) * .14 + vn(X * 26, Y * 40, z * 26, seed + 5) * .08
                    D[k, j, i] = min(1., max(0., (n - .34 - .48 * r * r) * 2.6)) * .34
    return D

@njit(parallel=True, cache=True)
def march(D, sig):
    """Six light volumes collapsed along the view axis (camera at +z looking to -z)."""
    out = np.zeros((NY, NX, 6), np.float32); ds = 1.0 / NZ; sx = 2.0 / NX; s2 = sig
    Tr = np.empty((NZ, NY, NX), np.float32); Tl = np.empty_like(Tr); Tt = np.empty_like(Tr)
    for k in prange(NZ):
        for j in range(NY):
            a = 0.0
            for i in range(NX): Tl[k, j, i] = a + D[k, j, i] * .5; a += D[k, j, i]
            for i in range(NX): Tr[k, j, i] = a - Tl[k, j, i]
        for i in range(NX):
            a = 0.0
            for j in range(NY): Tt[k, j, i] = a + D[k, j, i] * .5; a += D[k, j, i]
    for j in prange(NY):
        for i in range(NX):
            tot = 0.0
            for k in range(NZ): tot += D[k, j, i]
            acc = 0.0; T = 1.0
            for k in range(NZ - 1, -1, -1):
                d = D[k, j, i]
                if d > 0:
                    front = acc + d * .5; back = tot - front; aa = 1 - np.exp(-d * ds * s2); w = T * aa
                    for q in range(5):
                        od = (Tr[k, j, i] * sx if q == 0 else Tl[k, j, i] * sx if q == 1 else Tt[k, j, i] * sx if q == 2 else back * ds if q == 3 else front * ds) * s2
                        ms = .72 * np.exp(-od * .60) + .22 * np.exp(-od * .16) + .06 * np.exp(-od * .04); out[j, i, q] += w * ms
                    T *= 1 - aa; acc += d
            out[j, i, 5] = 1 - T
    return out

def heap(rng, n, spread, tall):
    b = []
    for i in range(n):
        x = rng.normal(0, spread); h = max(0, 1 - (x / (spread * 2.1)) ** 2); y = -.42 + rng.random() ** 1.3 * tall * h; r = (.30 - .11 * (y + .42)) * (.62 + .6 * rng.random()) * (.55 + .45 * h)
        x = np.clip(x, -.80 + r, .80 - r); y = min(y, .84 - r); b.append((x, y, rng.normal(0, .11), min(r, .32)))
    for x in np.linspace(-spread * 1.75, spread * 1.75, 7): b.append((np.clip(x + rng.normal(0, .03), -.72, .72), -.36 + .05 * rng.random(), rng.normal(0, .06), .15 + .07 * rng.random())) # a common base
    return np.array(b)

rng = np.random.default_rng(int(os.environ.get('SEED', 21))); A = np.zeros((1024, 2048, 3)); B = np.zeros((1024, 2048, 3))
specs = [(0, 15, .36, .62, 30), (0, 13, .27, .78, 30), (0, 16, .42, .36, 26), (0, 11, .34, .45, 26), (0, 20, .38, .74, 32), (1, 0, 0, 0, 15), (2, 0, 0, 0, 13), (1, 0, 0, 0, 12)]
for v, (kind, n, sp, tall, sig) in enumerate(specs):
    balls = heap(rng, n, sp, tall) if kind == 0 else np.zeros((1, 4)); D = density(balls, 100 + v * 31, kind); D = gaussian_filter(D, .6); o = march(D, float(sig)); al = np.maximum(o[..., 5:6], 1e-3)
    li = np.clip(o[..., :5] / al, 0, 1); li = np.where(al > .012, li, 0); w = gaussian_filter((al > .012).astype(float), (6, 6, 0)) + 1e-4; fill = gaussian_filter(li * (al > .012), (6, 6, 0)) / w; li = np.where(al > .012, li, fill)
    yy, xx = np.mgrid[0:NY, 0:NX]; e = np.minimum(np.minimum(xx, NX - 1 - xx), np.minimum(yy, NY - 1 - yy)) / 14.; al = al[..., 0] * np.clip(e, 0, 1)
    up = lambda a: np.asarray(Image.fromarray(a.astype(np.float32)).resize((512, 512), Image.BICUBIC)); r, c = divmod(v, 4); s = np.s_[r * 512:r * 512 + 512, c * 512:c * 512 + 512]
    for q in range(3): A[s][..., q] = up(li[..., q])
    for q in range(2): B[s][..., q] = up(li[..., 3 + q])
    B[s][..., 2] = up(al); print(v, float(al.max()), flush=True)
for n, a in (('cloudA', A), ('cloudB', B)): Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(f'{OUT}/{n}.webp', quality=88, method=6); print(n, os.path.getsize(f'{OUT}/{n}.webp') // 1024, 'KB')
