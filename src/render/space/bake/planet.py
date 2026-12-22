"""Bakes the planet maps: a 5120 km torus (u = cross-track, v = along-track) + the destination metropolis + street/cloud detail tiles.
Run: python planet.py [land|clouds|lights|metro|tiles ...]"""
import sys, os, heapq, numpy as np
from numba import njit, prange
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
from noise import *
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets'); TMP = os.environ.get('RUD_TMP', '/tmp')
L = 5120.0; DEST = (0.0, 1390.0); MET = 240.0

def save(name, a, q=86, gamma=1.0):
    a = np.clip(a, 0, 1) ** gamma; Image.fromarray((a * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/{name}.webp', quality=q, method=6)
    print(name, a.shape, os.path.getsize(f'{OUT}/{name}.webp') // 1024, 'KB', flush=True)

# ── land: elevation around sea level = 0.5 ──
@njit(cache=True, inline='always')
def bump(x, y, cx, cy, rx, ry, L):
    dx = (x - cx + L * 1.5) % L - L / 2; dy = (y - cy + L * 1.5) % L - L / 2
    return np.exp(-(dx * dx / (rx * rx) + dy * dy / (ry * ry)))

@njit(cache=True, inline='always')
def elev(x, y, L, octv):
    k = 6 / L
    wx = fbm(x * k + 3.1, y * k, 6, 5, 11) * 260; wy = fbm(x * k, y * k + 7.7, 6, 5, 12) * 260
    X = x + wx; Y = y + wy
    h = fbm(X * k, Y * k, 6, octv, 21, 0.53) * 1.15 + 0.03
    # composition: land under the track and to the right, ocean towards the sun, a gulf south of the destination
    h += 0.42 * bump(X, Y, 420, 260, 620, 620, L) + 0.36 * bump(X, Y, 760, 1300, 620, 560, L) + 0.34 * bump(X, Y, 60, 1640, 560, 230, L)
    h -= 0.62 * bump(X, Y, -1100, 1150, 760, 900, L) + 0.30 * bump(X, Y, -260, 1130, 260, 210, L)
    dx = (x + L * 1.5) % L - L / 2; dy = y - 1390.0
    if abs(dx) < 260 and abs(dy) < 260:  # a harbour mouth right south of downtown
        rag = fbm((dx + 300) / 14, (y + 0.0) / 14, 4096, 6, 61, .6); dx += rag * 9; dy += rag * 7
        g = np.exp(-((dx + 6 + 14 * np.sin(dy * 0.05)) / (16 + max(0., -dy) * 0.55)) ** 2) * (1 / (1 + np.exp((dy + 7) / 2.5))) * np.exp(-(dy / 190) ** 2)
        g2 = np.exp(-(dx * dx + dy * dy) / (70. * 70.)); h = h * (1 - g2) + 0.16 * g2 - 0.62 * g
    m = ridged(X * 2 * k, Y * 2 * k, 12, 6, 33) ; m = max(0., m - 0.35) * min(1., max(0., h * 3.2))
    return h + 0.75 * m * m

@njit(parallel=True, cache=True)
def land_grid(n, x0, y0, step, L, octv):
    a = np.empty((n, n), np.float32)
    for i in prange(n):
        for j in range(n): a[i, j] = elev(x0 + (j + .5) * step, y0 + (i + .5) * step, L, octv)
    return a

def land():
    h = land_grid(2048, 0., 0., L / 2048, L, 9); np.save(f'{TMP}/land.npy', h)
    save('land', 0.5 + np.sign(h) * np.sqrt(np.abs(h)) * 0.42, 88)

# ── clouds: a real 2D turbulence run swirls the moisture field, procedural texture adds the cell structure ──
def clouds():
    n = 512; rng = np.random.default_rng(5); k = np.fft.fftfreq(n, 1 / n); kx, ky = np.meshgrid(k, k); k2 = kx ** 2 + ky ** 2; k2i = np.where(k2 > 0, 1 / np.maximum(k2, 1), 0)
    w = np.fft.fft2(rng.normal(size=(n, n))); w *= (np.sqrt(k2) ** 1.0) * np.exp(-((np.sqrt(k2) - 7) / 5) ** 2); w = np.real(np.fft.ifft2(w)); w /= w.std()
    yy, xx = np.mgrid[0:n, 0:n] * (L / n)
    def tor(a, c): return (a - c + L * 1.5) % L - L / 2
    cyc = [(-760, 1230, 210, 11.0), (900, 2050, 170, -7), (-1700, 300, 190, 7.5), (1500, 620, 150, 6.5), (-300, 2900, 220, 8), (1700, -900, 200, 7), (-1500, -1200, 210, -8), (350, -900, 160, 7)]
    for cx, cy, r, s in cyc: w += s * np.exp(-(tor(xx, cx) ** 2 + tor(yy, cy) ** 2) / (r * r))
    w -= w.mean(); X = xx.copy().astype(np.float64); Y = yy.copy().astype(np.float64); DX = np.zeros((n, n)); DY = np.zeros((n, n))
    ii, jj = np.mgrid[0:n, 0:n].astype(np.float64); dt = 0.0085; steps = 300
    q = np.fft.fft2(w); visc = np.exp(-(k2 / (n * .33) ** 2) ** 4 * 0.6)
    for s in range(steps):
        psi = -q * k2i; u = np.real(np.fft.ifft2(-1j * ky * psi)); v = np.real(np.fft.ifft2(1j * kx * psi))
        ci = ii - v * dt * n / 6.2832; cj = jj - u * dt * n / 6.2832
        w = map_coordinates(np.real(np.fft.ifft2(q)), [ci, cj], order=3, mode='grid-wrap'); q = np.fft.fft2(w) * visc
        DX = map_coordinates(DX, [ci, cj], order=1, mode='grid-wrap') - u * dt * L / 6.2832
        DY = map_coordinates(DY, [ci, cj], order=1, mode='grid-wrap') - v * dt * L / 6.2832
        if s % 60 == 0: print('step', s, float(np.abs(u).max() * dt * n / 6.28), flush=True)
    N = 2048; up = lambda a: map_coordinates(a, np.mgrid[0:N, 0:N] * (n / N), order=3, mode='grid-wrap')
    c = cloud_tex(N, L, up(DX), up(DY), up(np.real(np.fft.ifft2(q))), np.load(f'{TMP}/land.npy'))
    np.save(f'{TMP}/clouds.npy', c); save('clouds', c, 88)

@njit(parallel=True, cache=True)
def cloud_tex(N, L, DX, DY, W, land):
    out = np.empty((N, N), np.float32); st = L / N; k = 8 / L
    for i in prange(N):
        for j in range(N):
            x = (j + .5) * st; y = (i + .5) * st; X = x + DX[i, j]; Y = y + DY[i, j]; X2 = x + DX[i, j] * .2; Y2 = y + DY[i, j] * .2
            moist = fbm(X * k, Y * k, 8, 5, 71, 0.55) * 1.1 + 0.30 * min(2.2, max(-1., W[i, j] * 0.33))
            det = fbm(X2 * k * 6, Y2 * k * 6, 48, 6, 81, 0.62); streak = fbm(X * k * 4, Y * k * 4, 32, 6, 91, 0.6)
            d1, d2, _ = worley(X2 * k * 16 + det, Y2 * k * 16, 128, 5); e1, e2, _ = worley(X2 * k * 40 + det * .7, Y2 * k * 40 + det * .5, 320, 6)
            sea = min(1., max(0., 0.5 - land[i, j] * 6))
            cells = (1 - d1) * 0.5 + (1 - e1) * 0.42 - 0.42
            thick = moist + 0.52 * streak + 0.42 * det + 0.02
            deck = min(1., max(0., (thick) / 0.55)); deck = deck * deck * (3 - 2 * deck)
            pop = min(1., max(0., (moist * .8 + cells * 1.25 + det * .5 - 0.14 + 0.12 * sea) / 0.6)) * (0.62 + .2 * sea)
            cir = min(1., max(0., (streak * 1.3 + moist * .5 + 0.02) / 1.3)) * 0.4
            v = 1 - (1 - deck * (0.72 + 0.5 * cells + .25 * det)) * (1 - pop * (1 - deck * .6)) * (1 - cir)
            # thin out over the destination so the lights read
            dx = (x + L / 2) % L - L / 2; dy = y - 1390.
            v *= 1 - 0.62 * np.exp(-(dx * dx + dy * dy) / (190. ** 2)); out[i, j] = min(1., max(0., v))
    return out

# ── lights ──
@njit(cache=True)
def dijkstra(cost, sx, sy, tx, ty, x0, y0, w, h, N):
    """Least-cost path inside a wrapped window. Returns path cells (window coords) from target back to source."""
    INF = 1e18; dist = np.full((h, w), INF); prev = np.full((h, w), -1, np.int32); done = np.zeros((h, w), np.bool_)
    q = [(0.0, sy * w + sx)]; dist[sy, sx] = 0
    while len(q):
        d, c = heapq.heappop(q); cy = c // w; cx = c % w
        if done[cy, cx]: continue
        done[cy, cx] = True
        if cx == tx and cy == ty: break
        for a in range(-1, 2):
            for b in range(-1, 2):
                if a == 0 and b == 0: continue
                ny = cy + a; nx = cx + b
                if ny < 0 or nx < 0 or ny >= h or nx >= w or done[ny, nx]: continue
                e = cost[(y0 + ny) % N, (x0 + nx) % N] * (1.41421 if a and b else 1.0); nd = d + e
                if nd < dist[ny, nx]: dist[ny, nx] = nd; prev[ny, nx] = c; heapq.heappush(q, (nd, ny * w + nx))
    path = []; c = ty * w + tx
    if dist[ty, tx] < INF:
        while c >= 0: path.append(c); c = prev[c // w, c % w]
    return path

@njit(cache=True)
def reach(cost, cx, cy, R, lim, N):
    """Cost distance from a centre in a (2R+1)^2 window."""
    w = 2 * R + 1; dist = np.full((w, w), 1e9); done = np.zeros((w, w), np.bool_); q = [(0.0, R * w + R)]; dist[R, R] = 0
    while len(q):
        d, c = heapq.heappop(q); y = c // w; x = c % w
        if done[y, x]: continue
        done[y, x] = True
        if d > lim: break
        for a in range(-1, 2):
            for b in range(-1, 2):
                ny = y + a; nx = x + b
                if ny < 0 or nx < 0 or ny >= w or nx >= w or done[ny, nx]: continue
                nd = d + cost[(cy - R + ny) % N, (cx - R + nx) % N] * (1.41421 if a and b else 1.0)
                if nd < dist[ny, nx]: dist[ny, nx] = nd; heapq.heappush(q, (nd, ny * w + nx))
    return dist

@njit(cache=True)
def splat(img, pts, inten, width):
    N = img.shape[0]; n = len(pts)
    for s in range(n - 1):
        x0, y0 = pts[s]; x1, y1 = pts[s + 1]; ln = np.hypot(x1 - x0, y1 - y0); m = max(1, int(ln / 0.4))
        for t in range(m):
            f = (t + .5) / m; x = x0 + (x1 - x0) * f; y = y0 + (y1 - y0) * f; I = (inten[s] * (1 - f) + inten[s + 1] * f) * ln / m
            ix = int(np.floor(x)); iy = int(np.floor(y))
            for a in range(-2, 3):
                for b in range(-2, 3):
                    dx = ix + b + .5 - x; dy = iy + a + .5 - y; g = np.exp(-(dx * dx + dy * dy) / (2 * width * width)) / (6.2832 * width * width)
                    img[(iy + a) % N, (ix + b) % N] += I * g

@njit(parallel=True, cache=True)
def warp_field(N, L):
    """Displacement (km) that turns the 8-connected road graph into winding roads."""
    a = np.empty((2, N, N), np.float32); k = 32 / L
    for i in prange(N):
        for j in range(N):
            x = (j + .5) * L / N * k; y = (i + .5) * L / N * k
            a[0, i, j] = 26 * fbm(x, y, 32, 5, 161, .5); a[1, i, j] = 26 * fbm(x + 9.3, y + 4.1, 32, 5, 171, .5)
    return a

def lights():
    rng = np.random.default_rng(12); land_ = np.load(f'{TMP}/land.npy'); N2 = 2048; st2 = L / N2; N = 4096; st = L / N
    # The graph is built in unwarped space p; the picture is read at p = q + w(q), so land must be seen through the inverse warp.
    W = warp_field(N, L); gi, gj = np.mgrid[0:N2, 0:N2].astype(np.float64); wi = np.zeros((N2, N2)); wj = np.zeros((N2, N2)); w2 = W[:, ::2, ::2] / st2
    for _ in range(8): a = map_coordinates(w2[1], [gi - wi, gj - wj], order=1, mode='grid-wrap'); b = map_coordinates(w2[0], [gi - wi, gj - wj], order=1, mode='grid-wrap'); wi, wj = a, b
    h2k = map_coordinates(land_, [gi - wi, gj - wj], order=1, mode='grid-wrap')
    sea = h2k <= 0.0; near = gaussian_filter((~sea).astype(np.float32), 9, mode='wrap'); coast = (~sea) * np.exp(-((near - 0.5) / 0.28) ** 2)
    dens = pop_noise(N2, L); tx = (gj * st2 + L / 2) % L - L / 2; ty = gi * st2; stage = np.exp(-((tx - 120) / 620) ** 2 - ((ty - 700) / 900) ** 2) # denser where the camera looks
    suit = (~sea) * (0.05 + 1.1 * coast + 1.25 * np.clip(dens, 0, 1) ** 2 + .75 * stage) * np.exp(-np.clip(h2k - 0.16, 0, 1) * 9)
    p = suit.ravel() ** 1.5; p /= p.sum(); cand = rng.choice(N2 * N2, 160000, p=p); grid = {}; cities = []
    pops = 1.2e7 * (np.arange(1, 7001) ** -0.88); big = 0
    for c in cand:
        if big >= 6200: break
        y, x = divmod(int(c), N2); R = 9 + 46 * (pops[big] / 1.2e7) ** 0.42; ok = True; g = 24
        for a in range(-3, 4):
            for b in range(-3, 4):
                for (ox, oy, oR) in grid.get(((y // g + a) % (N2 // g + 1), (x // g + b) % (N2 // g + 1)), ()):
                    if (ox - x) ** 2 + (oy - y) ** 2 < (max(R, oR) * .9 / st2 * .42 + 1.0) ** 2: ok = False
        if not ok: continue
        grid.setdefault((y // g, x // g), []).append((x, y, R)); cities.append((x, y, pops[big])); big += 1
    cities.append((int((DEST[0] % L) / st2), int(DEST[1] / st2), 2e7)); C = np.array(cities); C = C[np.argsort(-C[:, 2])]; print('cities', len(C), flush=True)
    cost = np.where(sea, 26.0, 1.0 + 14 * np.clip(h2k - 0.10, 0, 1)) * (.5 + 1.3 * dens_noise2(N2, L)); cost = cost.astype(np.float64)
    img = np.zeros((N, N), np.float64); roads = np.zeros((N2, N2), np.float32); segs = 0
    for i in range(1, len(C)):
        x, y, P = C[i]; dx = (C[:i, 0] - x + N2 * 1.5) % N2 - N2 / 2; dy = (C[:i, 1] - y + N2 * 1.5) % N2 - N2 / 2; d = np.hypot(dx, dy); o = np.argsort(d / (C[:i, 2] ** 0.13))[: (5 if i < 120 else 4 if i < 900 else 2)]
        for j in o:
            if d[j] > 220: continue
            pad = 14 + int(d[j] * .3); x0 = int(min(x, x + dx[j])) - pad; y0 = int(min(y, y + dy[j])) - pad; w = int(abs(dx[j])) + 2 * pad + 1; hh = int(abs(dy[j])) + 2 * pad + 1
            path = dijkstra(cost, int(x) - x0, int(y) - y0, int(x + dx[j]) - x0, int(y + dy[j]) - y0, x0, y0, w, hh, N2)
            if len(path) < 3: continue
            py, px = np.divmod(np.array(path), w); Y = (py + y0) % N2; X = (px + x0) % N2; fresh = roads[Y, X] < 0.5; wet = sea[Y, X]
            roads[Y, X] = 1; cost[Y, X] = np.minimum(cost[Y, X], np.where(wet, 9., 0.28)); segs += 1
            fx = (px + x0).astype(float); fy = (py + y0).astype(float)
            for _ in range(3): fx[1:-1] = (fx[:-2] + 2 * fx[1:-1] + fx[2:]) / 4; fy[1:-1] = (fy[:-2] + 2 * fy[1:-1] + fy[2:]) / 4
            s = min(P, C[j, 2]); I = (0.045 + 0.16 * (s / 1e6) ** 0.35) * np.where(fresh, 1.0, 0.18) * np.where(wet, 0.12, 1) * (0.35 + 1.3 * rng.random(len(px)) ** 2)
            splat(img, np.stack([(fx + .5) * 2, (fy + .5) * 2], 1), I, 0.62)
    print('segments', segs, flush=True)
    rd = np.kron(roads, np.ones((2, 2), np.float32)); cs = np.kron(np.where(sea, 30.0, 1.0 + 12 * np.clip(h2k - .1, 0, 1)), np.ones((2, 2)))
    cs = cs * np.where(rd > 0, 0.42, 1.0) * (0.55 + 1.1 * dens_noise3(N, L))
    for i, (x, y, P) in enumerate(C):
        r = 2.1 + 17.5 * (P / 1.2e7) ** 0.45; rp = r / st; R = int(min(120, rp * 4.5 + 3)); D = reach(cs, int(x * 2 + 1), int(y * 2 + 1), R, rp * 5.5, N)
        I = (0.55 + 1.15 * (P / 1.2e7) ** 0.3); g = I * (np.exp(-(D / rp) ** 1.15 * 1.35) + 0.9 * np.exp(-(D / (rp * .34)) ** 2)); g[D > 1e8] = 0
        yy = (int(y * 2 + 1) - R + np.arange(2 * R + 1)) % N; xx = (int(x * 2 + 1) - R + np.arange(2 * R + 1)) % N; img[np.ix_(yy, xx)] += g
    # hamlets: beads along roads and sprinkles over farmland
    ry, rx = np.nonzero(roads * (~sea)); sel = rng.choice(len(ry), 52000); jit = rng.normal(0, 1.5, (52000, 2))
    q = suit.ravel(); q = q / q.sum(); f = rng.choice(N2 * N2, 42000, p=q)
    X = np.concatenate([rx[sel] + jit[:, 0], f % N2 + rng.random(42000)]); Y = np.concatenate([ry[sel] + jit[:, 1], f // N2 + rng.random(42000)]); I = 0.10 + 0.9 * rng.random(len(X)) ** 5
    for a, b, c in zip(X, Y, I): splat(img, np.array([[a * 2, b * 2], [a * 2 + .3, b * 2]]), np.array([c * 3.2, c * 3.2]), 0.55)
    img *= 1 - np.kron(sea, np.ones((2, 2))) * .9 * (img < .12); ii, jj = np.mgrid[0:N, 0:N].astype(np.float32); img = map_coordinates(img, [ii + W[1] / st, jj + W[0] / st], order=1, mode='grid-wrap'); np.save(f'{TMP}/lights.npy', img.astype(np.float32))
    save('lights', np.sqrt(np.clip(img / 2.2, 0, 1)), 74)

@njit(parallel=True, cache=True)
def pop_noise(N, L):
    a = np.empty((N, N), np.float32); k = 10 / L
    for i in prange(N):
        for j in range(N): a[i, j] = 0.35 + 1.3 * fbm((j + .5) * L / N * k, (i + .5) * L / N * k, 10, 4, 131)
    return a
@njit(parallel=True, cache=True)
def dens_noise2(N, L):
    a = np.empty((N, N), np.float32); k = 64 / L
    for i in prange(N):
        for j in range(N): a[i, j] = min(1.5, max(0., 0.6 + 2.0 * fbm((j + .5) * L / N * k, (i + .5) * L / N * k, 64, 4, 141)))
    return a
@njit(parallel=True, cache=True)
def dens_noise3(N, L):
    a = np.empty((N, N), np.float32); k = 256 / L
    for i in prange(N):
        for j in range(N): a[i, j] = min(2.4, max(0., 0.6 + 2.6 * fbm((j + .5) * L / N * k, (i + .5) * L / N * k, 256, 4, 151, 0.6)))
    return a

# ── streets: districts (Voronoi) with their own grid orientation, arterials between them ──
@njit(cache=True, inline='always')
def line(d, w): return np.exp(-(d / w) ** 2)
@njit(cache=True, inline='always')
def streets(x, y, per, cell, s, px):
    """x,y in km. Returns (minor street glow, arterial glow). px = pixel size (km)."""
    wx = fbm(x / cell * 2, y / cell * 2, per * 2, 3, s) * cell * .22; wy = fbm(x / cell * 2 + 5.2, y / cell * 2, per * 2, 3, s + 5) * cell * .22
    d1, d2, cid = worley((x + wx) / cell, (y + wy) / cell, per, s + 9); a = ((cid >> 3) & 255) / 255.0 * 1.5708; c = np.cos(a); n = np.sin(a)
    u = x * c + y * n; v = -x * n + y * c; g = 0.42 + 0.25 * ((cid >> 11) & 255) / 255.0; g2 = g * (1.0 + ((cid >> 19) & 3) * .5)
    du = abs(u / g - np.floor(u / g + .5)) * g; dv = abs(v / g2 - np.floor(v / g2 + .5)) * g2; bu = int(np.floor(u / g + .5)); bv = int(np.floor(v / g2 + .5))
    w = px * 0.75; m = max(line(du, w) * (1.0 if bu % 4 == 0 else .42), line(dv, w) * (1.0 if bv % 3 == 0 else .42))
    h = h2(int(np.floor(u / g)), int(np.floor(v / g2)), s + 77 + (cid & 1023)); blk = (h & 255) / 255.0
    m *= 0.45 + 0.9 * ((h2(int(np.floor(u * 5)), int(np.floor(v * 5)), s + 3) & 255) / 255.0)
    m = m * (0.35 + 1.0 * ((cid >> 21) & 255) / 255.0) + 0.55 * max(0., blk - .82) / .18 * .5
    return m, line((d2 - d1) * cell, px * 1.4)

@njit(parallel=True, cache=True)
def tile_streets(N, size, cell, per):
    a = np.empty((N, N), np.float32); st = size / N
    for i in prange(N):
        for j in range(N):
            m, r = streets((j + .5) * st, (i + .5) * st, per, cell, 301, st); a[i, j] = m + 1.1 * r
    return a

@njit(parallel=True, cache=True)
def tile_cloud(N, seed):
    a = np.empty((N, N), np.float32)
    for i in prange(N):
        for j in range(N):
            x = (j + .5) / N; y = (i + .5) / N; w = fbm(x * 16, y * 16, 16, 3, seed) * .010; w2 = fbm(x * 16 + 3, y * 16, 16, 3, seed + 3) * .010
            d1, _, _ = worley((x + w) * 14, (y + w2) * 14, 14, seed + 1); e1, _, _ = worley((x + w) * 34, (y + w2) * 34, 34, seed + 2); f1, _, _ = worley((x + w) * 80, (y + w2) * 80, 80, seed + 4)
            a[i, j] = 0.5 + 0.95 * ((1 - d1) * .5 + (1 - e1) * .3 + (1 - f1) * .2 - .55) + 0.42 * fbm(x * 8, y * 8, 8, 7, seed + 5, .6)
    return a

@njit(cache=True, inline='always')
def gn_aniso(x, y):
    a = 1.; r = 0.; n = 0.; px = 3; py = 18
    for o in range(6):
        r += a * gn(x * px + .7 * r, y * py, px, py, 420 + o); n += a; a *= .62; px *= 2; py *= 2
    return r / n

@njit(parallel=True, cache=True)
def tile_cirrus(N):
    """Dusk sky sheet: R-like single channel. Wind-combed cirrus + altocumulus ripples."""
    a = np.empty((N, N), np.float32)
    for i in prange(N):
        for j in range(N):
            x = (j + .5) / N; y = (i + .5) / N; w = fbm(x * 3, y * 3, 3, 2, 401) * .035; w2 = fbm(x * 3 + .5, y * 3, 3, 2, 402) * .035; X = x + w; Y = y + w2
            m = fbm(x * 4, y * 4, 4, 5, 403, .55); comb = gn_aniso(X, Y)
            ph = (Y + .35 * X + .010 * comb) * 46; rip0 = .5 + .5 * np.sin(6.2831853 * ph * 1.0)
            d1, _, _ = worley(X * 40 + .25 * comb, Y * 40, 40, 406); e1, _, _ = worley(X * 90, Y * 90, 90, 407); fine = fbm(X * 32, Y * 32, 32, 4, 408, .6)
            rip = min(1., max(0., (1 - d1) * .62 + (1 - e1) * .34 + rip0 * .16 + fine * .35 - .52 + m * 1.1)); mask = min(1., max(0., (m + .12) / .55)); mask = mask * mask * (3 - 2 * mask)
            cir = min(1., max(0., .18 + comb * .95 + m * 1.1)); mm = min(1., max(0., .5 + 2.2 * fbm(x * 3 + .3, y * 3 + .7, 3, 3, 409)))
            a[i, j] = (.25 + .75 * mask) * cir * (1 - mm) + mask * rip * mm * 1.25
    return a

def tiles():
    s = tile_streets(1024, 160.0, 10.0, 16); s = s / s.mean() * .30; save('streets', np.sqrt(np.clip(s, 0, 1)), 80)
    save('cloudtile', tile_cloud(1024, 501), 84); save('cirrus', tile_cirrus(1024), 84)

@njit(parallel=True, cache=True)
def metro_tex(N, size, L, sub, rot):
    out = np.zeros((N, N, 3), np.float32); st = size / N; k = sub.shape[0]
    for i in prange(N):
        for j in range(N):
            x = (j + .5 - N / 2) * st; y = (i + .5 - N / 2) * st; X = x + 0.0; Y = y + 1390.0
            h = elev(X % L, Y, L, 12); wet = h <= 0.0
            n1 = fbm((x + 300) / 9, (y + 300) / 9, 4096, 5, 601); n2 = fbm((x + 300) / 32, (y + 300) / 32, 4096, 4, 602)
            r = np.sqrt(x * x + (y - 9) ** 2); D = 1.25 * np.exp(-(r / (22 + 18 * n2)) ** 1.35)
            for q in range(k):
                d = np.sqrt((x - sub[q, 0]) ** 2 + (y - sub[q, 1]) ** 2); D += sub[q, 3] * np.exp(-(d / (sub[q, 2] * (1 + .9 * n1))) ** 1.25)
            D *= max(0., 1 + 1.35 * n1); m, a = streets(x + 300, y + 300, 4096, 7.0, 611, st); m2, a2 = streets(x + 300, y + 300, 4096, 2.6, 631, st)
            park = min(1., max(0., (fbm((x + 300) / 5, (y + 300) / 5, 4096, 4, 641) + .12) / .1)) if D < 1.6 else 1.
            # highways: warped radials and rings, elevated bridges across the harbour
            wx = x + 5 * n1 + 3 * n2; wy = (y - 9) + 5 * n2 - 3 * n1; rr = np.sqrt(wx * wx + wy * wy); an = np.arctan2(wy, wx); hw = 0.0
            for q in range(9):
                da = (an - rot[q] - 0.10 * np.sin(rr * .07 + q) + 9.42478) % 6.2831853 - 3.14159265
                if abs(da) < 1.2: hw = max(hw, line(abs(np.sin(da)) * rr, .16) * np.exp(-rr / 62))
            for R0 in (7.5, 17., 34.): hw = max(hw, line(rr - R0, .15) * (1.0 if R0 < 30 else .55))
            hw *= .75 + .5 * ((h2(int(np.floor(x * 3)), int(np.floor(y * 3)), 9) & 255) / 255.)
            if wet: hw *= .55
            e = min(1.6, D); core = np.exp(-(r / 3.2) ** 2); land_ = 0. if wet else 1.
            glow = land_ * e * (0.10 + .95 * m + .55 * a2 + 1.0 * a) * (.25 + .75 * park)
            shore = np.exp(-(h / 0.012) ** 2) * land_ * min(1., D * 1.2) * .7
            hu = .5 + 1.6 * fbm((x + 300) / 12, (y + 300) / 12, 4096, 3, 651); hu = min(1., max(0., hu))
            wr = 1.0; wg = .58 + .22 * hu; wb = .24 + .5 * hu * hu
            hv = hw * min(1., .25 + D * 1.4)
            out[i, j, 0] = glow * wr + hv * 1.25 + shore * .9 + core * land_ * 1.5; out[i, j, 1] = glow * wg + hv * .66 + shore * .75 + core * land_ * 1.35; out[i, j, 2] = glow * wb + hv * .22 + shore * .6 + core * land_ * 1.25
    return out

def metro():
    rng = np.random.default_rng(77); n = 46; a = rng.random(n) * 6.283; r = 14 + 88 * rng.random(n) ** .8
    sub = np.stack([np.cos(a) * r, np.sin(a) * r + 9, 2.2 + 6.5 * rng.random(n) ** 2.2, .35 + .75 * rng.random(n)], 1); rot = np.sort(rng.random(9) * .5 + np.arange(9) * .698)
    m = metro_tex(2048, MET, L, sub, rot); m = m + .10 * np.stack([gaussian_filter(m[..., c], 5) for c in range(3)], -1)
    m = np.sqrt(np.clip(m / 2.4, 0, 1)); Image.fromarray((m * 255 + .5).astype(np.uint8)).save(f'{OUT}/metro.webp', quality=78, method=6); print('metro', os.path.getsize(f'{OUT}/metro.webp') // 1024, 'KB')

if __name__ == '__main__':
    for s in sys.argv[1:] or ['land', 'clouds', 'lights', 'metro', 'tiles']: print('==', s, flush=True); globals()[s]()
