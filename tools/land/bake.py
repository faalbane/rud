#!/usr/bin/env python3
"""
Bakes what the ground is made of: public/assets/land/{tone,height,noise,glyph}.webp and src/render/land/layers.json. All of it is computed here, own work, CC0.
  python tools/land/bake.py [--only name,name] [--preview dir]
tone    16 materials of 512 px, 4 x 4 in one picture: how light each grain is. The shader turns it into a colour with two colours per material.
height  the same 16: relief, each stretched to the full range; layers.json says how many millimetres that is. Slopes are worked out when the game starts.
noise   four fields of 512 px, 2 x 2: two kinds of clouds, the distance to the next crack, spots.
glyph   signed distances of 64 signs for lettering on the road, 8 x 8 of 64 px.
Every field repeats seamlessly. Work is done at 1024 px and halved.
"""
import json, os, sys
import numpy as np, numba as nb, scipy.ndimage as nd
from scipy.spatial import cKDTree
from PIL import Image
N = 1024; OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/assets/land')

def spec(seed, beta, lo=1, hi=None, ax=1.0, ay=1.0):
    """Periodic noise, power f^-beta from lo to hi waves per tile, mean 0, deviation 1. ax, ay stretch it."""
    w = np.fft.rfft2(np.random.default_rng(seed).standard_normal((N, N))); fy = np.fft.fftfreq(N) * N; fx = np.fft.rfftfreq(N) * N
    f = np.hypot(fy[:, None] * ay, fx[None] * ax); f[0, 0] = 1; a = f ** (-beta / 2); a[f < lo] = 0; a[0, 0] = 0
    if hi: a = a * np.exp(-(f / hi) ** 2)
    x = np.fft.irfft2(w * a, s=(N, N)); return (x / x.std()).astype(np.float32)
blur = lambda x, s: nd.gaussian_filter(x, s, mode='wrap')
def sm(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def grid(): return np.meshgrid(np.arange(N, dtype=np.float32), np.arange(N, dtype=np.float32))
def cells(seed, count, warp=None, even=0.0):
    """Voronoi: distance to the border between the two nearest seeds (pixels), id, and the offset from the seed."""
    r = np.random.default_rng(seed); p = r.random((count, 2)) * N
    if even: # push seeds apart a little, so that no cell is a splinter
        for _ in range(int(even)):
            t = cKDTree(p, boxsize=N); _, i = t.query(p, k=5); d = p[:, None] - p[i[:, 1:]]; d -= np.round(d / N) * N; p = (p + (d / (np.linalg.norm(d, axis=2, keepdims=True) ** 1.5 + 1e-3)).sum(1) * np.sqrt(N * N / count) ** 0.5 * 0.9) % N
    X, Y = grid(); q = np.stack([X, Y], -1).reshape(-1, 2).astype(np.float64)
    if warp is not None: q = q + warp.reshape(-1, 2)
    q %= N; t = cKDTree(p, boxsize=N); d, i = t.query(q, k=2, workers=2); a, b = p[i[:, 0]], p[i[:, 1]]; ab = b - a; ab -= np.round(ab / N) * N; qa = q - a; qa -= np.round(qa / N) * N
    l = np.linalg.norm(ab, axis=1) + 1e-6; e = l / 2 - (qa * ab).sum(1) / l
    return e.reshape(N, N).astype(np.float32), i[:, 0].reshape(N, N), qa.reshape(N, N, 2).astype(np.float32)

@nb.njit(fastmath=True, cache=True)
def _stones(H, ID, D, cx, cy, r, asp, ang, z, th, pw, edge, flat, tx, ty, K):
    n = H.shape[0]
    for i in range(len(cx)):
        R = r[i] * asp[i] * 1.15; c, s = np.cos(ang[i]), np.sin(ang[i])
        for py in range(int(cy[i] - R), int(cy[i] + R) + 2):
            for px in range(int(cx[i] - R), int(cx[i] + R) + 2):
                dx, dy = px - cx[i], py - cy[i]; u, v = (dx * c + dy * s) / (r[i] * asp[i]), (-dx * s + dy * c) / (r[i] / asp[i]); d = 0.0
                for k in range(K):
                    e = (u * edge[i, k, 0] + v * edge[i, k, 1]) / edge[i, k, 2]
                    if e > d: d = e
                rd = np.sqrt(u * u + v * v); d = d * (1 - flat[i]) + rd * flat[i] if d > 0 else rd * flat[i]
                if d >= 1.0: continue
                h = z[i] + th[i] * (1 - d ** pw[i]) + (tx[i] * dx + ty[i] * dy); y, x = py % n, px % n
                if h > H[y, x]: H[y, x] = h; ID[y, x] = i; D[y, x] = d
def stones(seed, count, r0, r1, power=1.0, asp=1.35, z=(0, 1), th=1.0, pw=2.0, roundness=0.35, tilt=0.0, K=6, H=None, where=None):
    """Drops `count` irregular stones on a floor, the highest one shows. Radii in pixels, more small ones for power > 1. th = thickness in radii."""
    g = np.random.default_rng(seed); r = r0 + (r1 - r0) * g.random(count) ** power; a = (np.arange(K) + g.random((count, K)) * 0.8) / K * 2 * np.pi
    e = np.stack([np.cos(a), np.sin(a), 0.72 + 0.28 * g.random((count, K))], -1); P = g.random((count, 2)) * N
    if where is not None: # keep off where the field says no
        k = where[P[:, 1].astype(int) % N, P[:, 0].astype(int) % N] > g.random(count); P, r, e = P[k], r[k], e[k]; count = len(r)
    H = np.full((N, N), -1e3, np.float32) if H is None else H.astype(np.float32).copy(); ID = np.full((N, N), -1, np.int64); D = np.ones((N, N), np.float32)
    _stones(H, ID, D, P[:, 0], P[:, 1], r, 1 + (asp - 1) * g.random(count), g.random(count) * 6.283, z[0] + (z[1] - z[0]) * g.random(count), r * th, np.full(count, pw), e, np.full(count, roundness), (g.random(count) - 0.5) * tilt, (g.random(count) - 0.5) * tilt, K)
    return H, ID, D, r
def per(ID, seed, f):
    """A random number per stone, as a field; f maps uniform numbers to values. Where there is no stone: nan."""
    v = f(np.random.default_rng(seed).random(max(ID.max() + 1, 1))).astype(np.float32); return np.where(ID >= 0, v[np.maximum(ID, 0)], np.nan)

@nb.njit(fastmath=True, cache=True)
def _blades(H, T, x, y, a, l, w, h, bend, t0):
    n = H.shape[0]
    for i in range(len(x)):
        S = max(4, int(l[i] / 1.1))
        for k in range(S + 1):
            t = k / S; an = a[i] + bend[i] * t; px, py = x[i] + np.cos(an) * l[i] * t, y[i] + np.sin(an) * l[i] * t; ww = w[i] * (1 - 0.8 * t * t); z = h[i] * (1.7 * t - 0.8 * t * t); R = int(ww + 1.5)
            nx, ny = -np.sin(an), np.cos(an)
            for dy in range(-R, R + 1):
                for dx in range(-R, R + 1):
                    qx, qy = int(px) + dx, int(py) + dy; d = abs((qx - px) * nx + (qy - py) * ny); al = abs((qx - px) * ny - (qy - py) * nx)
                    if d > ww or al > 1.2: continue
                    hh = z + 1.2 * (1 - (d / ww) ** 2); yy, xx = qy % n, qx % n
                    if hh > H[yy, xx]: H[yy, xx] = hh; T[yy, xx] = t0[i] * (0.72 + 0.5 * t) + 0.10 * (1 - 2 * d / ww)
def blades(seed, count, l, w, h, clump=None, H=None):
    g = np.random.default_rng(seed); P = g.random((count, 2)) * N
    if clump is not None: k = clump[P[:, 1].astype(int) % N, P[:, 0].astype(int) % N] > g.random(count); P = P[k]; count = len(P)
    H = np.zeros((N, N), np.float32) if H is None else H; T = np.full((N, N), 0.05, np.float32); L = l[0] + (l[1] - l[0]) * g.random(count)
    _blades(H, T, P[:, 0], P[:, 1], g.random(count) * 6.283, L, w[0] + (w[1] - w[0]) * g.random(count), h * L * (0.4 + 0.6 * g.random(count)), (g.random(count) - 0.5) * 1.8, 0.35 + 0.65 * g.random(count)); return H, T

# ───────────────────────────── The materials: each returns tone, height in millimetres, size of the tile in metres ─────────────────────────────
def grit(seed, amount, px): return spec(seed, 0.0, 1, N / px) * amount
def asphalt(seed, worn):
    s = 1.5; mm = 1000 * s / N; H, ID, D, r = stones(seed, 62000, 1.5, 6.2, 1.7, 1.45, (-3.0, 0.0), 0.75, 2.6, 0.25); h = H * mm # millimetres
    binder = spec(seed + 1, 1.0, 20, 300) * 0.35 - 0.9 + grit(seed + 2, 0.22, 2.2)
    top = 0.55 if worn else 1.6; h = np.where(h > top, top + (h - top) * (0.12 if worn else 0.6), h); st = h > binder; z = np.maximum(h, binder)
    g = per(ID, seed + 3, lambda u: 0.34 + 0.62 * u ** 1.5) if worn else per(ID, seed + 3, lambda u: 0.36 + 0.16 * u + 0.45 * (u > 0.955))
    t = np.where(st, np.nan_to_num(g) * (0.86 + 0.14 * sm(1.0, 0.4, D)), 0.30 if worn else 0.34) + grit(seed + 4, 0.055, 2.0); t *= 0.45 + 0.55 * sm(-1.7, 0.1, z - blur(z, 5)) # dirt and darkness between the stones
    return t, z, s
def concrete():
    s = 2.0; g = grit(21, 0.05, 1.8); broom = spec(22, 0.3, 30, 420, 7.0, 0.6); t = 0.62 + g + 0.040 * spec(23, 1.6, 6, 200) + 0.022 * broom; z = 0.10 * spec(24, 0.8, 8, 300) + 0.16 * broom + g * 0.9
    H, ID, D, r = stones(25, 2600, 0.8, 3.4, 2.6, 1.3, (0, 0), 1.0, 2.0, 0.9); p = np.where(ID >= 0, sm(1.0, 0.5, D), 0); t = t * (1 - 0.55 * p); z = z - p * 1.3; return t, z, s
def granite():
    s = 1.5; e, i, _ = cells(31, 42000); u = np.random.default_rng(32).random(42000)[i]; t = np.where(u < 0.17, 0.14, np.where(u < 0.5, 0.52, np.where(u < 0.86, 0.72, 0.9))) + grit(33, 0.05, 2)
    z = 0.55 * spec(34, 1.4, 14, 260) + 0.35 * (np.random.default_rng(35).random(42000)[i] - 0.5) + grit(36, 0.12, 2); return blur(t, 0.6) + 0.05 * spec(37, 1.6, 5, 60), z, s
def cobble():
    s = 1.6; R = 12; g = np.random.default_rng(41); X, Y = grid(); wx, wy = spec(42, 2.4, 6, 90) * 2.6, spec(43, 2.4, 6, 90) * 2.6; x, y = (X + wx) % N, (Y + wy) % N; row = np.floor(y / N * R).astype(int) % R; fy = (y / N * R) % 1
    mm = 1000 * s / N; t = np.zeros((N, N), np.float32); z = np.zeros((N, N), np.float32); rh = N / R
    for k in range(R):
        n = int(g.integers(10, 13)); w = 1 + 0.45 * (g.random(n) - 0.5); c = np.concatenate([[0], np.cumsum(w / w.sum())]) * N; o = g.random() * N; m = row == k; xx = (x[m] + o) % N; j = np.clip(np.searchsorted(c, xx, side='right') - 1, 0, n - 1)
        a, b = xx - c[j], c[j + 1] - xx; u = np.minimum(a, b) - 4.2; v = np.minimum(fy[m], 1 - fy[m]) * rh - 4.2; rc = 11.0; e = np.where((u < rc) & (v < rc), rc - np.hypot(rc - np.minimum(u, rc), rc - np.minimum(v, rc)), np.minimum(u, v)); e = e * mm
        tl = (g.random((n, 2)) - 0.5) * 0.045; mx = (c[j] + c[j + 1]) / 2; dome = 11.0 * (1 - np.exp(-np.maximum(e, 0) / 9.0)) + 2.0 * sm(0, 45, e); lift = ((g.random(n) - 0.5) * 4.0)[j]; z[m] = np.where(e > 0, dome + lift + ((xx - mx) * tl[j, 0] + (fy[m] - 0.5) * rh * tl[j, 1]) * mm, -1.5 + 2.0 * np.clip(e, -4, 0) / 4)
        t[m] = np.where(e > 0, (0.42 + 0.42 * g.random(n))[j] * (0.70 + 0.30 * sm(0, 14, e)), 0.16)
    st = z > 1.0; f = spec(44, 1.2, 18, 330); z = z + np.where(st, f * 0.75, grit(45, 0.6, 2.6)); t = t + np.where(st, 0.055 * f + grit(46, 0.06, 2), grit(47, 0.05, 2)); return t, z, s
def pavers():
    s = 1.2; U = N / 12; X, Y = grid(); wx, wy = spec(51, 2.2, 5, 60) * 0.5, spec(52, 2.2, 5, 60) * 0.5; x, y = (X + wx) % N, (Y + wy) % N; i, j = np.floor(x / U).astype(int), np.floor(y / U).astype(int); k = (i - j) % 4; fx, fy = x / U - i, y / U - j
    hz = k < 2; u = np.where(k == 0, fx, np.where(k == 1, fx + 1, np.where(k == 3, fy, fy + 1))); v = np.where(hz, fy, fx); bi = np.where(k == 1, i - 1, i) % 12; bj = np.where(k == 2, j - 1, j) % 12; g = np.random.default_rng(53); idx = bi * 12 + bj + np.where(hz, 0, 144)
    mm = 1000 * s / N; e = (np.minimum(np.minimum(u, 2 - u), np.minimum(v, 1 - v)) * U - 1.6) * mm; z = np.where(e > 0, 5.0 * (1 - np.exp(-e / 2.6)) + ((g.random(288) - 0.5) * 1.6)[idx] + ((u - 1) * ((g.random(288) - 0.5) * 1.6)[idx]), -0.6); f = spec(54, 0.9, 20, 380)
    t = np.where(e > 0, (0.34 + 0.5 * g.random(288))[idx] * (0.82 + 0.18 * sm(0, 6, e)), 0.20) + np.where(e > 0, 0.045 * f + grit(55, 0.05, 1.8), grit(56, 0.06, 2)); return t, z + np.where(e > 0, 0.22 * f, grit(57, 0.3, 2)), s
def gravel():
    s = 1.2; H, ID, D, r = stones(61, 5200, 9, 30, 1.6, 1.5, (0, 26), 0.75, 2.8, 0.30, 0.35); mm = 1000 * s / N; f = spec(62, 1.2, 20, 380); t = per(ID, 63, lambda u: 0.25 + 0.65 * u) ; t = np.nan_to_num(t, nan=0.05) + 0.05 * f + grit(64, 0.04, 2); z = np.maximum(H * mm, -12) + f * 0.5
    t *= 0.30 + 0.70 * sm(-16, 3, z - blur(z, 14)); return t, z, s
def grass():
    s = 1.2; H, T = blades(71, 105000, (22, 58), (1.0, 1.9), 0.62, 0.55 + 0.45 * sm(-1, 1, spec(72, 2.2, 4, 30))); z = H * 1000 * s / N * 0.75; t = T * (0.30 + 0.85 * sm(2, 34, z)); return t, z, s
def sand():
    s = 2.0; X, Y = grid(); w = spec(81, 2.8, 2, 14) * 26; ph = (Y + w + X * 0) / N * 13 * 2 * np.pi; rp = np.sin(ph) * 0.8 + np.sin(ph * 2 + 0.6) * 0.18; amp = 0.55 + 0.45 * sm(-0.8, 1.0, spec(82, 2.5, 2, 9)); z = rp * amp * 5.5 + 1.1 * spec(83, 1.6, 8, 120) + grit(84, 0.45, 2.0)
    H, ID, D, r = stones(85, 700, 1.2, 4.5, 3.0, 1.4, (0, 0), 0.6, 2.2, 0.7); p = ID >= 0; t = 0.55 + 0.045 * rp * amp + grit(86, 0.085, 1.7) + 0.03 * spec(87, 1.4, 6, 120); t = np.where(p, np.nan_to_num(per(ID, 88, lambda u: 0.2 + 0.8 * u)), t); return t, z + np.where(p, H * 1.6, 0), s
def dirt():
    s = 2.0; f = spec(91, 2.0, 5, 200); H, ID, D, r = stones(92, 9000, 2.0, 15, 3.2, 1.4, (-9, 3), 0.8, 2.0, 0.65); mm = 1000 * s / N; base = f * 2.6 + grit(93, 0.8, 2.2); z = np.maximum(base, H * mm * 0.7); st = H * mm * 0.7 > base
    t = np.where(st, np.nan_to_num(per(ID, 94, lambda u: 0.35 + 0.6 * u ** 2)), 0.42 + 0.075 * f) + grit(95, 0.075, 1.9); t *= 0.5 + 0.5 * sm(-6, 1.5, z - blur(z, 8)); return t, z, s
def rock():
    s = 7.0; w = np.stack([spec(101, 2.6, 2, 40) * 22, spec(102, 2.6, 2, 40) * 22], -1); z = np.zeros((N, N), np.float32); t = np.full((N, N), 0.5, np.float32); g = np.random.default_rng(103)
    for n, a in ((26, 300), (120, 130), (620, 52), (3600, 17)): e, i, q = cells(104 + n, n, w * np.sqrt(26 / n)); k = g.random((n, 4)) - 0.5; sz = N / np.sqrt(n); z += a * (k[i, 0] + 1.1 * (k[i, 1] * q[..., 0] + k[i, 2] * q[..., 1]) / sz) - a * 0.25 * np.exp(-np.maximum(e, 0) / (sz * 0.045)); t += 0.14 * k[i, 3]
    f = spec(108, 1.8, 6, 400); z += f * 14 + grit(109, 3.5, 2); t += 0.06 * f + grit(110, 0.05, 2); t *= 0.45 + 0.55 * sm(-90, 20, z - blur(z, 12)); return t, z, s
def rubble():
    """What a house leaves: dust and grit, chunks of every size, a few pieces of slab, most of them half buried."""
    s = 2.4; mm = 1000 * s / N; f = spec(114, 1.4, 12, 380); dust = 7.5 * spec(111, 2.6, 2, 40) + 1.6 * spec(118, 1.8, 20, 200) + grit(112, 0.9, 2) + 3.0; z = dust; t = 0.66 + 0.045 * f + 0.03 * spec(119, 2.2, 2, 20)
    for k, (n, r0, r1, pw, asp, dz, flat, tilt, lo, hi) in enumerate([(26, 46, 96, 1.6, 1.5, (-34, -8), 0.42, 0.22, 0.52, 0.80), (620, 9, 40, 2.8, 1.5, (-15, 1), 0.70, 0.45, 0.34, 0.86), (11000, 1.6, 9, 2.6, 1.4, (-5, 4), 0.85, 0.5, 0.30, 0.95)]):
        H, ID, D, r = stones(113 + 20 * k, n, r0, r1, pw, asp, dz, flat, 8.0, 0.06, tilt, 5 + (k > 1)); h = H * mm * 0.62; on = h > z; z = np.maximum(z, h); t = np.where(on, np.nan_to_num(per(ID, 115 + 20 * k, lambda u: lo + (hi - lo) * u)) * (0.84 + 0.16 * sm(1.0, 0.80, D)) + 0.035 * f, t)
    t = t + grit(116, 0.045, 1.9); t *= 0.34 + 0.66 * sm(-13, 1.5, z - blur(z, 9)); return t, z + f * 0.4, s
def meadow():
    s = 3.0; c = spec(121, 2.4, 4, 26); H, T = blades(122, 52000, (18, 46), (0.9, 1.7), 0.9, 0.35 + 0.65 * sm(-0.9, 0.9, c)); z = H * 3.0 * 0.9; d = 0.18 + 0.05 * spec(123, 1.4, 10, 300) + grit(124, 0.05, 2); k = sm(2, 26, z); t = d * (1 - k) + (T * (0.45 + 0.65 * sm(6, 90, z))) * k; return t, z + spec(125, 2.0, 6, 100) * 3, s
def playa():
    s = 2.5; w = np.stack([spec(131, 2.4, 3, 60) * 5, spec(132, 2.4, 3, 60) * 5], -1); e, i, q = cells(133, 210, w, 5); e2, i2, _ = cells(134, 1500, w * 0.8, 3); mm = 1000 * s / N; e, e2 = e * mm, e2 * mm; f = spec(135, 1.6, 6, 300)
    z = 7.0 * (1 - np.exp(-np.maximum(e - 3.0, 0) / 5.0)) + 2.2 * np.exp(-np.maximum(e - 4, 0) / 16) * (e > 4) - 1.3 * np.exp(-np.maximum(e2, 0) / 2.2) + 0.5 * f + grit(136, 0.25, 2); u = np.random.default_rng(137).random(210)[i]
    t = 0.60 + 0.16 * (u - 0.5) + 0.05 * f + grit(138, 0.045, 1.9) - 0.10 * np.exp(-np.maximum(e2, 0) / 2.0); t *= 0.22 + 0.78 * sm(1.0, 6.0, e); return t, z, s
def plates():
    s = 2.5; w = np.stack([spec(141, 2.2, 4, 120) * 5, spec(142, 2.2, 4, 120) * 5], -1); e, i, q = cells(143, 150, w, 3); e2, i2, _ = cells(145, 700, w * 0.8, 2); mm = 1000 * s / N; e, e2 = e * mm, e2 * mm; g = np.random.default_rng(144); k = g.random((150, 4)) - 0.5; t0, z0, _ = asphalt(17, True); in_ = sm(3.0, 9.0, e) * (1 - 0.8 * (1 - sm(0.5, 3.0, e2)) * (k[i, 3] > 0.1))
    z = in_ * (15 + 22 * k[i, 0] + (k[i, 1] * q[..., 0] + k[i, 2] * q[..., 1]) * mm * 0.17 + z0) + (1 - in_) * (-12 + 4 * spec(146, 1.2, 20, 300)); t = in_ * (t0 + 0.16 * k[i, 3]) + (1 - in_) * (0.13 + grit(148, 0.06, 2)); return t, z, s
def snow():
    s = 3.0; f = spec(151, 3.0, 2, 60, 0.5, 1.4); z = 9 * f + 2.2 * spec(152, 1.6, 10, 160, 0.4, 1.5) + grit(153, 0.5, 2); t = 0.80 + 0.03 * f + grit(154, 0.035, 1.8) + 0.05 * sm(0, 3, z - blur(z, 20)); return t, z, s
LAYERS = [('asphaltNew', lambda: asphalt(1, False)), ('asphaltOld', lambda: asphalt(11, True)), ('concrete', concrete), ('granite', granite), ('cobble', cobble), ('pavers', pavers), ('gravel', gravel), ('grass', grass), ('sand', sand), ('dirt', dirt), ('rock', rock), ('rubble', rubble), ('meadow', meadow), ('playa', playa), ('plates', plates), ('snow', snow)]

# ───────────────────────────── Lettering ─────────────────────────────
def arc(cx, cy, rx, ry, a0, a1, n=14): return [(cx + rx * np.cos(np.radians(a)), cy + ry * np.sin(np.radians(a))) for a in np.linspace(a0, a1, n)]
L, R, T, B, M = 0.16, 0.84, 0.10, 0.90, 0.5
G = {'A': [[(L, B), (0.5, T), (R, B)], [(0.28, 0.64), (0.72, 0.64)]], 'B': [[(L, B), (L, T), (0.55, T)] + arc(0.55, 0.29, 0.25, 0.19, -90, 90) + [(L, 0.48)], [(0.55, 0.48)] + arc(0.57, 0.69, 0.27, 0.21, -90, 90) + [(L, B)]], 'C': [arc(0.5, 0.5, 0.34, 0.40, -50, -310, 24)], 'D': [[(L, B), (L, T), (0.45, T)] + arc(0.45, 0.5, 0.39, 0.40, -90, 90, 18) + [(L, B)]], 'E': [[(R, T), (L, T), (L, B), (R, B)], [(L, M), (0.72, M)]], 'F': [[(R, T), (L, T), (L, B)], [(L, M), (0.72, M)]],
     'G': [arc(0.5, 0.5, 0.34, 0.40, -50, -350, 26) + [(0.84, 0.55), (0.56, 0.55)]], 'H': [[(L, T), (L, B)], [(R, T), (R, B)], [(L, M), (R, M)]], 'I': [[(0.5, T), (0.5, B)]], 'J': [[(0.72, T), (0.72, 0.66)] + arc(0.46, 0.66, 0.26, 0.24, 0, 170)], 'K': [[(L, T), (L, B)], [(R, T), (L, 0.58)], [(0.40, 0.42), (R, B)]], 'L': [[(L, T), (L, B), (R, B)]], 'M': [[(0.12, B), (0.12, T), (0.5, 0.62), (0.88, T), (0.88, B)]], 'N': [[(L, B), (L, T), (R, B), (R, T)]], 'O': [arc(0.5, 0.5, 0.34, 0.40, 0, 360, 28)], 'P': [[(L, B), (L, T), (0.55, T)] + arc(0.55, 0.32, 0.27, 0.22, -90, 90) + [(L, 0.54)]],
     'Q': [arc(0.5, 0.5, 0.34, 0.40, 0, 360, 28), [(0.60, 0.68), (0.88, 0.94)]], 'R': [[(L, B), (L, T), (0.55, T)] + arc(0.55, 0.31, 0.27, 0.21, -90, 90) + [(L, 0.52)], [(0.52, 0.52), (R, B)]], 'S': [arc(0.5, 0.30, 0.32, 0.20, -25, -270, 16) + arc(0.5, 0.70, 0.33, 0.20, -90, 155, 16)], 'T': [[(0.10, T), (0.90, T)], [(0.5, T), (0.5, B)]], 'U': [[(L, T), (L, 0.62)] + arc(0.5, 0.62, 0.34, 0.28, 180, 0, 16) + [(R, T)]], 'V': [[(L, T), (0.5, B), (R, T)]], 'W': [[(0.08, T), (0.29, B), (0.5, 0.34), (0.71, B), (0.92, T)]], 'X': [[(L, T), (R, B)], [(R, T), (L, B)]], 'Y': [[(L, T), (0.5, 0.52), (R, T)], [(0.5, 0.52), (0.5, B)]], 'Z': [[(L, T), (R, T), (L, B), (R, B)]],
     '0': [arc(0.5, 0.5, 0.32, 0.40, 0, 360, 28)], '1': [[(0.30, 0.26), (0.54, T), (0.54, B)]], '2': [arc(0.5, 0.32, 0.32, 0.22, 180, 380, 16) + [(0.18, B), (0.84, B)]], '3': [arc(0.48, 0.30, 0.30, 0.20, 190, 450, 16), arc(0.48, 0.69, 0.34, 0.21, -90, 165, 16)], '4': [[(0.66, B), (0.66, T), (0.12, 0.66), (0.90, 0.66)]], '5': [[(0.80, T), (0.24, T), (0.20, 0.46)] + arc(0.48, 0.65, 0.34, 0.25, -120, 150, 16)], '6': [[(0.72, T)] + arc(0.5, 0.65, 0.33, 0.25, 200, 560, 24)], '7': [[(L, T), (R, T), (0.40, B)]], '8': [arc(0.5, 0.29, 0.28, 0.19, 0, 360, 20), arc(0.5, 0.69, 0.33, 0.21, 0, 360, 22)], '9': [[(0.28, B)] + arc(0.5, 0.35, 0.33, 0.25, 20, 380, 24)],
     '止': [[(0.5, 0.08), (0.5, B)], [(0.5, 0.44), (0.84, 0.44)], [(0.24, 0.42), (0.24, B)], [(0.06, B), (0.94, B)]], 'ま': [[(0.18, 0.20), (0.84, 0.20)], [(0.20, 0.42), (0.82, 0.42)], [(0.54, 0.06), (0.54, 0.74)] + arc(0.38, 0.78, 0.17, 0.12, -10, 300, 16) + [(0.60, 0.74), (0.88, 0.92)]], 'れ': [[(0.28, 0.06), (0.28, 0.95)], [(0.08, 0.28), (0.40, 0.25), (0.08, 0.74)], [(0.14, 0.64), (0.52, 0.28), (0.66, 0.30), (0.64, 0.78), (0.74, 0.90), (0.95, 0.74)]], 'バ': [[(0.32, 0.30), (0.10, 0.88)], [(0.58, 0.30), (0.88, 0.88)], [(0.70, 0.08), (0.77, 0.20)], [(0.87, 0.05), (0.94, 0.17)]], 'ス': [[(0.16, 0.18), (0.76, 0.18), (0.18, 0.90)], [(0.50, 0.54), (0.88, 0.90)]]}
ORDER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789止まれバス' # then, by hand: arrows (straight, left, right, straight and right, straight and left), bicycle-free diamond, blank
def glyphs():
    S = 256; Y, X = np.mgrid[0:S, 0:S] / S + 0.5 / S; out = np.zeros((8 * 64, 8 * 64), np.uint8)
    def sweep(lines, bx, by):
        m = np.zeros((S, S), bool)
        for l in lines:
            for (x0, y0), (x1, y1) in zip(l, l[1:]): ax, ay, dx, dy = X / bx, Y / by, (x1 - x0) / bx, (y1 - y0) / by; t = np.clip(((ax - x0 / bx) * dx + (ay - y0 / by) * dy) / (dx * dx + dy * dy + 1e-9), 0, 1); m |= np.maximum(abs(ax - x0 / bx - t * dx), abs(ay - y0 / by - t * dy)) < 1 if abs(x1 - x0) < 1e-6 or abs(y1 - y0) < 1e-6 else np.hypot(ax - x0 / bx - t * dx, ay - y0 / by - t * dy) < 1
        return m
    def poly(p): im = Image.new('L', (S, S)); from PIL import ImageDraw; ImageDraw.Draw(im).polygon([(x * S, y * S) for x, y in p], fill=255); return np.array(im) > 127
    head = lambda x, y, a, w=0.17, l=0.24: poly([(x + np.cos(a) * l, y + np.sin(a) * l), (x + np.cos(a + 2.2) * w, y + np.sin(a + 2.2) * w), (x + np.cos(a - 2.2) * w, y + np.sin(a - 2.2) * w)]); up, lf, rt = -np.pi / 2, np.pi, 0.0
    masks = [sweep(G[c], 0.100, 0.066) for c in ORDER]
    masks += [sweep([[(0.5, 0.95), (0.5, 0.30)]], 0.045, 0.04) | head(0.5, 0.28, up), sweep([[(0.60, 0.95), (0.60, 0.42)], [(0.60, 0.42), (0.36, 0.30)]], 0.045, 0.045) | head(0.30, 0.28, lf + 0.25), sweep([[(0.40, 0.95), (0.40, 0.42)], [(0.40, 0.42), (0.64, 0.30)]], 0.045, 0.045) | head(0.70, 0.28, rt - 0.25), sweep([[(0.38, 0.95), (0.38, 0.26)], [(0.38, 0.62), (0.66, 0.48)]], 0.045, 0.045) | head(0.38, 0.24, up, 0.15, 0.2) | head(0.72, 0.45, rt - 0.3, 0.14, 0.2), sweep([[(0.62, 0.95), (0.62, 0.26)], [(0.62, 0.62), (0.34, 0.48)]], 0.045, 0.045) | head(0.62, 0.24, up, 0.15, 0.2) | head(0.28, 0.45, lf + 0.3, 0.14, 0.2), poly([(0.5, 0.04), (0.90, 0.5), (0.5, 0.96), (0.10, 0.5)]) & ~poly([(0.5, 0.17), (0.74, 0.5), (0.5, 0.83), (0.26, 0.5)])]
    for i, m in enumerate(masks): d = nd.distance_transform_edt(m) - nd.distance_transform_edt(~m); v = np.clip(0.5 + d / S / 0.22, 0, 1).reshape(64, 4, 64, 4).mean((1, 3)); y, x = divmod(i, 8); out[y * 64:y * 64 + 64, x * 64:x * 64 + 64] = np.round(v * 255)
    return out

def noises():
    """Two clouds, cracks (distance to the nearest one, 0 = in it, 1 = 0.2 m away on a tile of 16 m), and spots of all sizes."""
    eq = lambda x: (np.argsort(np.argsort(x.ravel())) / (N * N - 1)).reshape(N, N) # every value equally often
    a, b = eq(spec(201, 2.5, 1, 260)), eq(spec(202, 2.0, 3, 380)); w = np.stack([spec(203, 2.2, 3, 200) * 9, spec(204, 2.2, 3, 200) * 9], -1); e, i, _ = cells(205, 34, w, 2); e2, i2, _ = cells(206, 420, w * 0.7, 2); keep = blur((spec(207, 2.6, 1, 10) > 0.75).astype(np.float32), 9); gate = sm(0.2, 0.55, blur((np.random.default_rng(208).random(34)[i] < 0.55).astype(np.float32), 6))
    px = 16.0 / N; c = np.minimum(np.maximum(e, 0) * px / 0.2 + (1 - gate) * 0.8, np.maximum(e2, 0) * px / 0.1 + (1 - keep) * 1.2); H, ID, D, r = stones(209, 900, 2, 16, 5.0, 1.2, (0, 1), 0.01, 2.0, 0.8, 0, 7); s = np.where(ID >= 0, sm(1.0, 0.55, D) * np.nan_to_num(per(ID, 210, lambda u: 0.35 + 0.65 * u)), 0)
    return [a, b, np.clip(c, 0, 1), s]

half = lambda x: x.reshape(N // 2, 2, N // 2, 2).mean((1, 3))
def save(name, a, q): im = Image.fromarray(np.round(np.clip(a, 0, 1) * 255).astype(np.uint8), 'L'); f = os.path.join(OUT, name + '.webp'); im.save(f, quality=q, method=6); print(name, im.size, os.path.getsize(f) // 1024, 'KB')
def main():
    only = sys.argv[sys.argv.index('--only') + 1].split(',') if '--only' in sys.argv else None; pv = sys.argv[sys.argv.index('--preview') + 1] if '--preview' in sys.argv else None; os.makedirs(OUT, exist_ok=True); cache = pv and os.path.join(pv, 'cache'); H = 512
    if cache: os.makedirs(cache, exist_ok=True)
    tone, high, info = np.zeros((4 * H, 4 * H), np.float32), np.zeros((4 * H, 4 * H), np.float32), []
    for i, (n, f) in enumerate(LAYERS):
        c = cache and os.path.join(cache, n + '.npz')
        if only and n not in only and c and os.path.exists(c): k = np.load(c); t, z, s, lo, hi = k['t'], k['z'], float(k['s']), float(k['lo']), float(k['hi'])
        else:
            t, z, s = f(); t = t - 0.85 * (blur(t, N / 9) - t.mean()); z = z - 0.7 * (blur(z, N / 7) - z.mean()) # nothing that catches the eye twice
            lo, hi = np.percentile(z, [0.15, 99.85]); z = half((z - lo) / (hi - lo)); t = half(t)
            if c: np.savez(c, t=t, z=z, s=s, lo=lo, hi=hi)
        y, x = divmod(i, 4); tone[y * H:y * H + H, x * H:x * H + H] = t; high[y * H:y * H + H, x * H:x * H + H] = z; info.append({'name': n, 'size': s, 'relief': round((hi - lo) / 1000, 5), 'mean': round(float(np.clip(t, 0, 1).mean()), 3)}); print(info[-1], flush=True)
        if pv: # as a low sun would show it
            gy, gx = [(np.roll(z, -1, a) - np.roll(z, 1, a)) * (hi - lo) / 1000 / (2 * s / H) for a in (0, 1)]; nz = 1 / np.sqrt(1 + gx * gx + gy * gy); l = np.clip((-gx * 0.55 - gy * 0.35 + 0.75) * nz, 0, 1); k = np.clip(t, 0, 1) * (0.25 + 0.95 * l); Image.fromarray(np.uint8(np.clip(np.tile(k, (1, 1)) ** 0.6, 0, 1) * 255)).save(os.path.join(pv, f'{i:02d}_{n}.png'))
    save('tone', tone, 29); save('height', high, 40); a, b, c, s = [half(x) for x in noises()]; save('noise', np.block([[a, b], [c, s]]), 38)
    g = glyphs(); im = Image.fromarray(g, 'L'); f = os.path.join(OUT, 'glyph.webp'); im.save(f, quality=86, method=6); print('glyph', os.path.getsize(f) // 1024, 'KB'); json.dump(info, open(os.path.join(OUT, '../../../src/render/land/layers.json'), 'w'), indent=0)
if __name__ == '__main__': main()
