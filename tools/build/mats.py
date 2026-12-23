"""Tileable building materials, 2.5 x 2.5 m, all made here from noise and arithmetic (own work, CC0).
Each material: bump (mm), lum (1 = the tint as it is), rough (0..1). Two codes hide in rough: 0.96 and up = 'takes no tint' (mortar, white stripes), and on metals 0.80 to 0.95 = rust.
Everything repeats every 2.5 m, and joints fall on multiples of 2.5 m / 2^k, so that facades (bays.py) can be cut from the same stuff."""
import numpy as np
from numba import njit, prange
N, T = 512, 2.5
P = T / N  # metres per pixel
yy, xx = np.mgrid[0:N, 0:N].astype(np.float32) + 0.5
X, Y = xx * P, yy * P  # metres; row 0 = bottom

def noise(seed, lo, hi, beta=1.0, ax=1.0, n=N):
    """Tiling noise with wavelengths between hi and lo cycles per tile, mean 0, deviation 1; ax > 1 stretches it vertically."""
    r = np.random.default_rng(seed); f = np.fft.rfft2(r.standard_normal((n, n))); ky = np.fft.fftfreq(n)[:, None] * n * ax; kx = np.fft.rfftfreq(n)[None] * n
    k = np.sqrt(kx * kx + ky * ky) + 1e-6; f *= k ** -beta * (1 / (1 + (lo / k) ** 6)) * (1 / (1 + (k / hi) ** 6)); f[0, 0] = 0
    o = np.fft.irfft2(f, s=(n, n)); return (o / (o.std() + 1e-9)).astype(np.float32)

@njit(parallel=True, cache=True)
def worley(n, c, px, py):
    """Distance to the nearest and second nearest of c x c jittered points (in cells), and the number of the nearest."""
    d1 = np.empty((n, n), np.float32); d2 = np.empty((n, n), np.float32); idx = np.empty((n, n), np.int32)
    for j in prange(n):
        for i in range(n):
            u = (i + 0.5) / n * c; v = (j + 0.5) / n * c; cu = int(u); cv = int(v); a = 9.0; b = 9.0; k = 0
            for dj in range(-2, 3):
                for di in range(-2, 3):
                    gx = cu + di; gy = cv + dj; q = (gx % c) + c * (gy % c); dx = gx + px[q] - u; dy = gy + py[q] - v; d = (dx * dx + dy * dy) ** 0.5
                    if d < a: b = a; a = d; k = q
                    elif d < b: b = d
            d1[j, i] = a; d2[j, i] = b; idx[j, i] = k
    return d1, d2, idx
def cells(c, seed):
    r = np.random.default_rng(seed); return worley(N, c, r.random(c * c).astype(np.float32), r.random(c * c).astype(np.float32))

def ss(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def grid(w, h, shift=0.5):
    """Running bond: distance to the nearest joint (m), number of the block, position inside it (0..1)."""
    row = np.floor(Y / h).astype(int); u = X / w + (row % 2) * shift; col = np.floor(u).astype(int); fu, fv = u - col, Y / h - row; nx, ny = round(T / w), round(T / h)
    d = np.minimum(np.minimum(fu, 1 - fu) * w, np.minimum(fv, 1 - fv) * h); return d, (row % ny) * nx + col % nx, fu, fv
def per(idx, seed, spread): r = np.random.default_rng(seed); return (r.standard_normal(idx.max() + 1) * spread)[idx].astype(np.float32)

M = {}
def mat(name, bump, lum, rough): M[name] = (np.broadcast_to(np.asarray(bump, np.float32), (N, N)), np.clip(np.broadcast_to(np.asarray(lum, np.float32), (N, N)), 0.02, 1.98), np.clip(np.broadcast_to(np.asarray(rough, np.float32), (N, N)), 0, 1))
fine, mid, broad, streak = noise(1, 40, 250, 0.3), noise(2, 8, 60, 1.0), noise(3, 1, 8, 1.3), noise(4, 6, 90, 0.8, 0.10)

mat('plaster', fine * 0.35 + mid * 0.5, 1 + 0.025 * fine + 0.03 * broad + 0.02 * streak, 0.90 + 0.02 * fine)

d, i, fu, fv = grid(2.5, 1.25, 0); holes = np.minimum.reduce([np.hypot(X % 1.25 - 0.3125 - 0.625 * a, Y % 1.25 - 0.3125 - 0.625 * b) for a in (0, 1) for b in (0, 1)]); w1, w2, _ = cells(70, 5); pores = (w1 < 0.16) & (noise(6, 4, 30) > 0.5)
mat('concrete', mid * 0.35 + fine * 0.2 - 4 * ss(0.007, 0.002, d) - 9 * ss(0.016, 0.011, holes) - 2.5 * pores, (1 + per(i, 7, 0.035) + 0.05 * broad + 0.045 * streak + 0.02 * fine + 0.03 * mid) * (1 - 0.28 * ss(0.010, 0.002, d)) * (1 - 0.45 * ss(0.018, 0.012, holes)) * (1 - 0.3 * pores), 0.88 + 0.03 * mid)

d, i, fu, fv = grid(0.25, 0.078125); d2 = d + 0.0016 * noise(8, 20, 90); m = ss(0.0065, 0.0035, d2); dark = (np.random.default_rng(9).random(i.max() + 1) < 0.13)[i]
mat('brick', (1 - m) * (per(i, 10, 0.7) + fine * 0.45 + mid * 0.5) - 6.5 * m + fine * 0.2, (1 - m) * (1 + per(i, 11, 0.13) - 0.30 * dark + 0.06 * fine + 0.05 * mid) + m * (1.18 + 0.06 * fine), np.where(m > 0.5, 0.985, 0.86 + 0.02 * fine))

d, i, fu, fv = grid(1.25, 0.625); m = ss(0.005, 0.002, d); w1, w2, _ = cells(60, 12)
mat('ashlar', (1 - m) * (per(i, 13, 0.6) + fine * 0.3 + mid * 0.45) - 5 * m, (1 + per(i, 14, 0.045) + 0.035 * broad + 0.025 * fine + 0.03 * mid + 0.03 * streak) * (1 - 0.38 * m) * (1 - 0.12 * ss(0.10, 0.04, w1)), 0.84 + 0.03 * fine)
mat('stone', fine * 0.25 + mid * 0.35, (1 + 0.04 * broad + 0.03 * fine + 0.03 * mid + 0.035 * streak) * (1 - 0.10 * ss(0.10, 0.04, w1)), 0.80 + 0.03 * fine)
d, i, fu, fv = grid(1.25, 0.625); edge = ss(0.0, 0.035, d); r3 = noise(15, 5, 40, 1.2)
mat('rustic', 26 * edge + (r3 * 5 + mid * 2 + fine * 0.7) * edge, (1 + per(i, 16, 0.06) + 0.05 * r3 + 0.035 * fine + 0.03 * broad) * (0.62 + 0.38 * ss(0.002, 0.02, d)), 0.9)

mat('metal', 0.05 * fine + 0.25 * noise(17, 1, 6, 1.4), 1 + 0.018 * streak + 0.02 * broad + 0.01 * fine, 0.40 + 0.03 * streak + 0.02 * mid)
u = (X / 0.15625) % 1; prof = ss(0.10, 0.22, u) - ss(0.60, 0.72, u); lap = np.minimum(X % 1.25, 1.25 - X % 1.25); screws = np.hypot((X % 0.3125) - 0.064, (Y % 0.625) - 0.3125) < 0.008; seam = ss(0.012, 0.004, np.abs(Y % 2.5 - 1.25))
mat('corrugated', 28 * prof - 2.5 * ss(0.006, 0.002, lap) + 4 * screws - 3 * seam, (1 + 0.05 * streak + 0.03 * broad + 0.015 * fine) * (0.90 + 0.10 * prof) * (1 - 0.3 * ss(0.006, 0.002, lap)) * (1 - 0.35 * screws) * (1 - 0.25 * seam), np.clip(0.46 + 0.05 * streak + 0.42 * ss(2.1, 2.6, streak + 0.5 * mid), 0, 0.9))

b = Y / 0.15625; row = np.floor(b).astype(int); f = b - row; grain = noise(18, 20, 250, 0.4, 9.0); rs = np.random.default_rng(19).random(16); butt = np.abs((X - rs[row % 16] * 2.5 + 1.25) % 2.5 - 1.25); r16 = np.random.default_rng(20).standard_normal(16) * 0.035
mat('siding', 13 * (1 - f) + 0.35 * grain - 3 * ss(0.004, 0.0015, butt), (1 + r16[row % 16] + 0.04 * grain + 0.03 * broad) * (1 - 0.55 * ss(0.90, 0.985, f)) * (1 - 0.3 * ss(0.004, 0.0015, butt)), 0.66 + 0.04 * grain)
d, i, fu, fv = grid(0.3125, 0.15625); gap = ss(0.006, 0.002, np.minimum(fu, 1 - fu) * 0.3125); gran = noise(21, 90, 256, 0.1)
mat('shingle', 5 * (1 - fv) + 0.8 * gran - 3 * gap, (1 + per(i, 22, 0.15) + 0.10 * gran + 0.04 * broad) * (1 - 0.45 * ss(0.10, 0.0, fv)) * (1 - 0.4 * gap), 0.94)
row = np.floor(Y / 0.3125).astype(int); fv = Y / 0.3125 - row; col = np.floor(X / 0.25).astype(int); fu = X / 0.25 - col; barrel = np.sqrt(np.clip(1 - ((fu - 0.5) / 0.40) ** 2, 0, 1)); pan = 1 - np.sqrt(np.clip(1 - (((fu + 0.5) % 1 - 0.5) / 0.32) ** 2, 0, 1)); i = (row % 8) * 10 + col % 10
mat('claytile', np.maximum(60 * barrel, 18 * pan) + 16 * (1 - fv) + 0.6 * fine, (1 + per(i, 23, 0.17) + 0.06 * mid + 0.04 * fine) * (0.40 + 0.60 * ss(0.05, 0.55, np.maximum(barrel, 0.75 * pan))) * (1 - 0.5 * ss(0.93, 1.0, fv)), 0.82 + 0.03 * fine)
s = np.abs((X + 0.25) % 0.5 - 0.25); cross = np.abs((Y + 0.7 * (np.floor(X / 0.5 + 0.5) % 3)) % 2.5 - 1.25)
mat('seam', 24 * ss(0.012, 0.006, s) + 0.5 * noise(24, 2, 14, 1.2) - 2 * ss(0.006, 0.002, cross), (1 + 0.06 * broad + 0.05 * mid + 0.04 * streak) * (1 - 0.25 * (ss(0.03, 0.012, s) - ss(0.012, 0.006, s))) * (1 - 0.2 * ss(0.006, 0.002, cross)), 0.50 + 0.05 * mid)

w1, w2, i = cells(58, 25); w3, w4, i3 = cells(120, 27); small = (np.random.default_rng(28).random(58 * 58) < 0.45)[i]; gap = np.where(small, ss(0.0, 0.24, w4 - w3), ss(0.0, 0.20, w2 - w1)); lot = np.where(small, per(i3, 29, 1.0), per(i, 26, 1.0))   # crushed stone: flat faces, sharp outlines, two sizes
@njit(cache=False)
def lay_stone(h, L, W, big, ci, cj, R, ks, kc, kr, kw, tx, ty, top, z0, tone, kind):
    """One broken stone: a polygon with bevelled sides and a flat top that lies askew; the higher surface wins."""
    q = int(R * 1.5 / P) + 2; n = h.shape[0]
    for a in range(-q, q + 1):
        for b in range(-q, q + 1):
            x = b * P; y = a * P; side = 1e9
            for i in range(len(ks)): side = min(side, (kr[i] - x * kc[i] - y * ks[i]) * kw[i])
            if side < -0.004: continue
            t = top + x * tx + y * ty; z = z0 + 1000 * min(side, t) + min(side, 0.0) * 400; j = (cj + a) % n; k = (ci + b) % n
            if z > h[j, k]: h[j, k] = z; L[j, k] = tone * (0.88 if side < t else 1.0); W[j, k] = kind; big[j, k] = R
def rubble(seed):
    """What a house leaves: broken concrete, brick, plaster and tar, 1 to 50 cm, lying over each other with dark gaps between, and dust that has run into the hollows. Height (mm), brightness, and in place of the roughness how far a stone is brick or has the colour of the house (0 = grey)."""
    r = np.random.default_rng(seed); h = (9 * noise(seed + 1, 2, 10, 1.3) + 2.2 * noise(seed + 2, 14, 90, 0.7) + 1.2 * fine).astype(np.float64); L = (0.92 + 0.06 * noise(seed + 3, 3, 40, 1.0) + 0.06 * fine).astype(np.float64); W, big = np.zeros((N, N)), np.zeros((N, N))
    for count, lo, hi, sink in ((16, .15, .27, .30), (70, .08, .15, .34), (420, .04, .08, .30), (1900, .018, .04, .22), (5200, .006, .018, .15)):
        for _ in range(count):
            R = lo + (hi - lo) * r.random() ** 1.6
            for _ in range(4): # small ones do not lie on top of the large ones
                ci, cj = r.integers(0, N, 2)
                if big[cj, ci] < 3 * R or r.random() < .10: break
            k = int(r.integers(4, 8)); a = (np.arange(k) + r.uniform(-.34, .34, k)) * (2 * np.pi / k) + r.uniform(0, 6.3); top = R * (r.uniform(.22, .40) if r.random() < .45 else r.uniform(.45, .85)); tx, ty = r.uniform(-.42, .42, 2); u = r.random(); tone, kind = float(np.clip(np.exp(r.normal(-.03, .24)), .55, 1.55)), 0.0
            if u < .30: kind = r.uniform(.75, 1.0)
            elif u < .42: kind = r.uniform(.2, .5)
            elif u < .52: tone = r.uniform(.30, .45)
            elif u < .60: tone = r.uniform(1.45, 1.75)
            under = h[(cj + np.arange(-3, 4)) % N][:, (ci + np.arange(-3, 4)) % N].mean(); lay_stone(h, L, W, big, int(ci), int(cj), R, np.sin(a), np.cos(a), R * r.uniform(.62, 1.05, k), r.uniform(.9, 2.6, k), tx, ty, top, under - 1000 * R * sink * r.uniform(.6, 1.4), tone, kind)
    fill = np.quantile(h, .16) + 7 * noise(seed + 5, 2, 12, 1.4) + 3 * noise(seed + 6, 10, 80, 1.0) + fine; on = fill > h; h = np.where(on, fill, h); L = np.where(on, .86 + .05 * fine + .05 * noise(seed + 7, 4, 40), L * (1 + .05 * fine + .05 * noise(seed + 8, 8, 60))); W = np.where(on, 0, W)
    H = np.fft.rfft2(h); ky = np.fft.fftfreq(N)[:, None] * N; kx = np.fft.rfftfreq(N)[None] * N; occ = sum(w * np.clip((np.fft.irfft2(H * np.exp(-(kx * kx + ky * ky) / (2 * c * c)), s=(N, N)) - h) / m, 0, 1) for c, m, w in ((34, 14, .45), (13, 34, .55)))   # hollows are darker than what sticks out
    return h, L * (1 - .62 * occ), W
hh, LL, WW = rubble(270); mat('gravel', hh, LL / LL.mean(), WW)
s = np.abs((Y + 0.625) % 1.25 - 0.625); bead = ss(0.022, 0.012, s + 0.004 * noise(27, 6, 40)); s2 = np.abs((X + 0.9 * (np.floor(Y / 1.25 + 0.5) % 2)) % 2.5 - 1.25); bead2 = ss(0.022, 0.012, s2 + 0.004 * noise(28, 6, 40)); bd = np.maximum(bead, bead2)
mat('tar', 3.5 * bd + 1.2 * noise(29, 2, 12, 1.2) + 0.5 * gran, (1 + 0.07 * gran + 0.10 * broad + 0.06 * mid) * (1 - 0.42 * bd) * (1 + 0.05 * (np.floor(Y / 1.25 + 0.5) % 2)), 0.88 - 0.38 * bd)

rust = ss(1.35, 2.1, noise(30, 3, 60, 1.1)); mat('steel', -0.6 * rust * (1 + fine * 0.6) + 0.12 * mid, (1 + 0.03 * broad + 0.025 * streak) * (1 - 0.25 * rust) + 0.06 * rust * fine, 0.42 + 0.03 * mid + rust * 0.46)
u = Y / 0.078125; f = u - np.floor(u); mat('louvre', 30 * f, (1 + 0.03 * streak) * (0.10 + 0.90 * ss(0.12, 0.42, f)), 0.5)
def stones(c, seed, lo, hi):
    """Stones of many sizes with uneven outlines: cover (0..1) and number."""
    w1, _, i = cells(c, seed); r = (lo + (hi - lo) * np.random.default_rng(seed + 200).random(c * c) ** 1.4)[i]; return ss(0.05, -0.05, w1 + 0.055 * noise(seed + 300, 30, 200, 0.6) + 0.05 * noise(seed + 400, 14, 60, 0.6) - r), i
(a1, i1), (a2, i2) = stones(17, 62, 0.04, 0.44), stones(47, 63, 0.06, 0.46); paste = 1.06 + 0.13 * noise(64, 2, 16, 1.2) + 0.05 * mid + 0.045 * fine   # fractured concrete: stones of every grey in a paler paste, soft facets, no lines
mat('broken', 13 * noise(67, 2, 40, 1.5) + 2.6 * a1 * (1 + per(i1, 68, 0.6)) + 1.3 * a2 + 0.7 * fine, (paste * (1 - a2) + a2 * (0.98 + np.clip(per(i2, 65, 0.12), -0.16, 0.22))) * (1 - a1) + a1 * (0.97 + np.clip(per(i1, 66, 0.13), -0.15, 0.22) + 0.03 * fine), 0.94)
col = np.floor(X / 0.15625).astype(int); f = X / 0.15625 - col; g2 = noise(37, 12, 250, 0.5, 0.06); r16 = np.random.default_rng(38).standard_normal(16) * 0.12; dj = np.minimum(f, 1 - f) * 0.15625; end = np.abs((Y - np.random.default_rng(39).random(16)[col % 16] * 2.5 + 1.25) % 2.5 - 1.25)
mat('timber', 0.7 * g2 - 7 * ss(0.006, 0.002, dj) - 5 * ss(0.005, 0.002, end), (1 + r16[col % 16] + 0.09 * g2) * (1 - 0.65 * ss(0.006, 0.002, dj)) * (1 - 0.5 * ss(0.005, 0.002, end)), 0.80 + 0.03 * g2)
d, i, fu, fv = grid(2.5 / 24, 2.5 / 48, 0); m = ss(0.0042, 0.002, d); mat('tiles', (1 - m) * (2.5 + per(i, 40, 0.25)) , (1 - m) * (1 + per(i, 41, 0.07) + 0.02 * broad) + m * 0.72, np.where(m > 0.5, 0.92, 0.24))
stripe = (np.floor(X / 0.15625).astype(int) % 2) == 1; mat('awning', 0.3 * fine + 3 * noise(42, 1, 5, 1.3), np.where(stripe, 1.35, 1.0) * (1 + 0.03 * mid + 0.03 * streak), np.where(stripe, 0.99, 0.88))
sx, sy = (X / 0.5) % 1, (Y / 0.8333) % 1; i = np.floor(X / 0.5).astype(int) + 5 * np.floor(Y / 0.8333).astype(int); back = ss(0.06, 0.12, sx) * ss(0.94, 0.88, sx) * ss(0.32, 0.38, sy) * ss(0.97, 0.90, sy); pad = ss(0.06, 0.12, sx) * ss(0.94, 0.88, sx) * ss(0.12, 0.17, sy) * ss(0.36, 0.30, sy)
mat('seats', 60 * back + 90 * pad, np.where(np.maximum(back, pad) > 0.5, (1 + per(i, 43, 0.05)) * (0.72 + 0.45 * sy), 0.62), np.where(np.maximum(back, pad) > 0.5, 0.42, 0.97))
w1, w2, i = cells(120, 44); crack = ss(0.030, 0.008, np.abs(noise(45, 1, 14, 1.5) * 0.35)) * (noise(46, 1, 5) > 0.5); mat('asphalt', 1.8 * (0.5 - w1) + 0.4 * fine - 3 * crack, (1 + per(i, 47, 0.13) + 0.06 * broad + 0.04 * mid) * (1 - 0.5 * crack), 0.90 + 0.03 * fine)
d, i, fu, fv = grid(1.25, 1.25, 0); riv = np.minimum(np.hypot((X % 0.078125) - 0.0390625, np.minimum(Y % 1.25, 1.25 - Y % 1.25) - 0.045), np.hypot((Y % 0.078125) - 0.0390625, np.minimum(X % 1.25, 1.25 - X % 1.25) - 0.045)); r2 = ss(1.35, 2.2, noise(48, 3, 50, 1.1) + 0.45 * ss(0.08, 0.0, d))
mat('plate', per(i, 49, 0.8) + 1.0 * noise(50, 1, 5, 1.3) - 4 * ss(0.006, 0.002, d) + 6 * ss(0.014, 0.004, riv), (1 + per(i, 51, 0.02) + 0.03 * broad + 0.05 * streak) * (1 - 0.3 * ss(0.006, 0.002, d)) * (1 - 0.18 * r2), 0.44 + 0.03 * mid + 0.44 * r2)
mat('grass', 10 * noise(52, 40, 250, 0.5), 1 + 0.18 * noise(53, 30, 250, 0.3) + 0.08 * broad, 0.95)
NAMES = list(M)
"""Metres per repeat other than 2.5 are chosen in the shader table (glsl.ts, MAT_SIZE)."""

def packed(name, strength=1.0):
    """nx, ny, lum / 2, rough as 8 bit."""
    b, l, r = M[name]; k = strength / (2 * P * 1000); nx = -(np.roll(b, -1, 1) - np.roll(b, 1, 1)) * k; ny = -(np.roll(b, -1, 0) - np.roll(b, 1, 0)) * k
    s = 1 / np.sqrt(1 + nx * nx + ny * ny); return np.stack([nx * s * 0.5 + 0.5, ny * s * 0.5 + 0.5, l * 0.5, r], -1)

if __name__ == '__main__':
    import sys
    from PIL import Image, ImageDraw
    print(len(NAMES), NAMES); c = 6; rows = -(-len(NAMES) // c); S = 330; sheet = Image.new('RGB', (c * S, rows * S)); L = np.array([-0.5, 0.55, 0.67]); L /= np.linalg.norm(L)
    for k, n in enumerate(NAMES):
        a = packed(n); nn = a[..., :2] * 2 - 1; nz = np.sqrt(np.clip(1 - (nn ** 2).sum(-1), 0, 1)); lit = np.clip(nn[..., 0] * L[0] + nn[..., 1] * L[1] + nz * L[2], 0, 1) * 0.85 + 0.18
        tint = np.where(a[..., 3:4] > 0.955, 0.42, np.array([0.42, 0.40, 0.37])); v = np.clip(tint * a[..., 2:3] * 2 * lit[..., None], 0, 1) ** (1 / 2.2); im = Image.fromarray((v[::-1] * 255).astype(np.uint8)).crop((0, 0, S - 6, S - 6)); sheet.paste(im, ((k % c) * S, (k // c) * S)); ImageDraw.Draw(sheet).text(((k % c) * S + 5, (k // c) * S + 4), n, fill=(255, 255, 0))
    sheet.save(sys.argv[1])
