"""Ray-march cached fluid frames into relightable flip-book frames. Usage: render.py <book> [--n 192] [--part i/k] [--scale 1] [--sheet out.png]
What makes few texels go far: every frame is cropped to what is in it (the crop is stored, the game undoes it), and opacity is baked for a much
thinner medium than the light, so that it is a wide ramp the shader can cut a sharp edge from at any magnification.
Writes <out>/<book>/<part>.npz: light[F,H,W,6] (right,left,top,bottom,front,back; un-premultiplied), dens, fire, mv, crop[F,4], time[F]."""
import argparse, os, time
os.environ.setdefault('NUMBA_NUM_THREADS', '1')
import numpy as np
from numba import njit, prange
from scipy.ndimage import gaussian_filter, gaussian_filter1d, maximum_filter1d, zoom
from fluid import _cell, tri, gauss_noise
from sim import SMAX, TMAX, FRAMES, SCENES

JIT = dict(parallel=True, fastmath=True, cache=True); HERE = os.path.dirname(os.path.abspath(__file__))
every = lambda a, b, k=1: list(range(a, b, k))
# scene: which simulation. cell: frame size in texels. pick: which of its frames. k: extinction per domain width for the light, thin: the same for the stored
# opacity, lo/hi: soot density ramp, t0/t1/tp: temperature -> source function, glow: fire light scattered inside the smoke, detail: sub-grid breakup in voxels,
# ms: share of light scattered many times, soot: threshold rises by this much towards the last frame.
BOOK = dict(
    blast=dict(scene='fireball', n=192, cell=(192, 192), pick=every(0, 20) + every(20, 62, 3), k=110, thin=15, lo=.03, hi=.5, t0=.24, t1=1.0, tp=2.3, glow=.9, detail=1.7, ms=.42, soot=.05),
    mushroom=dict(scene='mushroom', n=144, cell=(160, 192), pick=every(1, 13) + every(13, 61, 3), k=105, thin=15, lo=.03, hi=.5, t0=.22, t1=1.0, tp=2.2, glow=.9, detail=1.4, ms=.42, soot=.03),
    fire=dict(scene='plume', n=144, cell=(96, 128), pick=every(0, 32, 2), loop=32, k=80, thin=13, lo=.03, hi=.5, t0=.2, t1=1.0, tp=2.1, glow=.8, detail=1.1, ms=.42, soot=0),
    dust=dict(scene='dust', n=144, cell=(208, 128), pick=every(1, 61, 3), k=85, thin=13, lo=.02, hi=.5, t0=9, t1=10, tp=1, glow=0, detail=1.6, ms=.55, soot=.04),
    water=dict(scene='water', n=144, cell=(128, 160), pick=every(2, 62, 6), k=40, thin=10, lo=.004, hi=.45, t0=9, t1=10, tp=1, glow=0, detail=.4, ms=.62, soot=0),
)


@njit(**JIT)
def shape(s, t, lo, hi, k, t0, t1, tp, sig, src):
    n = s.shape[0]
    for i in prange(n):
        for j in range(n):
            for m in range(n):
                a = (s[i, j, m] - lo) / (hi - lo); a = min(max(a, 0.), 1.)
                sig[i, j, m] = a * a * (3 - 2 * a) * .75 * k + a * .25 * k
                b = (t[i, j, m] - t0) / (t1 - t0); b = min(max(b, 0.), 1.2)
                src[i, j, m] = b ** tp


@njit(**JIT)
def taus(sig, out):
    """Optical depth towards +x,-x,+y,-y,+z,-z."""
    n = sig.shape[0]; h = 1. / n
    for a in prange(n):
        for b in range(n):
            c0 = c1 = c2 = 0.; d0 = d1 = d2 = 0.
            for i in range(n):
                r = n - 1 - i
                c0 += sig[r, a, b] * h; out[r, a, b, 0] = c0 - .5 * sig[r, a, b] * h
                d0 += sig[i, a, b] * h; out[i, a, b, 1] = d0 - .5 * sig[i, a, b] * h
                c1 += sig[a, r, b] * h; out[a, r, b, 2] = c1 - .5 * sig[a, r, b] * h
                d1 += sig[a, i, b] * h; out[a, i, b, 3] = d1 - .5 * sig[a, i, b] * h
                c2 += sig[a, b, r] * h; out[a, b, r, 4] = c2 - .5 * sig[a, b, r] * h
                d2 += sig[a, b, i] * h; out[a, b, i, 5] = d2 - .5 * sig[a, b, i] * h


@njit(**JIT)
def march(sig, src, glow, lit, noise, detail, W, H, crop, z0, z1, ms, thin, light, dens, fire):
    n = sig.shape[0]; steps = int((z1 - z0) * n * 1.15) + 2; ds = (z1 - z0) / steps
    for py in prange(H):
        for px in range(W):
            x = (crop[0] + ((px + .5) / W * 2 - 1) * crop[2]) * n - .5; y = (crop[1] + (1 - (py + .5) / H * 2) * crop[3]) * n - .5
            tr = 1.; e = 0.; od = 0.; L = np.zeros(6)
            for q in range(steps):
                z = (z1 - (q + .5) * ds) * n - .5
                u, v, r = (x + 8) * .7, (y + 8) * .7, (z + 8) * .7  # stay inside the noise volume
                xx, yy, zz = x + tri(noise[0], u, v, r) * detail, y + tri(noise[1], u, v, r) * detail, z + tri(noise[2], u, v, r) * detail
                if xx < 0 or xx > n - 1 or yy < -1 or yy > n - 1: continue
                s = tri(sig, xx, yy, zz)
                if s < .02: continue
                od += s * ds
                if tr < .004: continue
                w = tr * (1 - np.exp(-s * ds)); tr -= w
                e += w * (tri(src, xx, yy, zz) + tri(glow, x, y, z))
                i0, f = _cell(xx, n); j0, g = _cell(yy, n); k0, h = _cell(zz, n)
                for d in range(6):
                    t = ((lit[i0, j0, k0, d] * (1 - h) + lit[i0, j0, k0 + 1, d] * h) * (1 - g) + (lit[i0, j0 + 1, k0, d] * (1 - h) + lit[i0, j0 + 1, k0 + 1, d] * h) * g) * (1 - f) + \
                        ((lit[i0 + 1, j0, k0, d] * (1 - h) + lit[i0 + 1, j0, k0 + 1, d] * h) * (1 - g) + (lit[i0 + 1, j0 + 1, k0, d] * (1 - h) + lit[i0 + 1, j0 + 1, k0 + 1, d] * h) * g) * f
                    L[d] += w * ((1 - ms) * np.exp(-t) + ms * .62 * np.exp(-t * .32) + ms * .38 * np.exp(-t * .09))
            dens[py, px] = 1 - np.exp(-od * thin); fire[py, px] = e
            for d in range(6): light[py, px, d] = L[d] / max(1 - tr, 1e-4)


def fill(img, a, sig=4):
    """Extend values into transparent pixels so filtering and compression see no dark fringe."""
    w = np.clip(a, 0, 1) ** 1.5 + 1e-6; out = img * 1.0
    for ch in range(img.shape[-1]):
        c, acc, ws = img[..., ch], 0, 0
        for r, g in ((sig, 1.0), (sig * 4, 1e-3), (sig * 14, 1e-6)): acc = acc + g * gaussian_filter(c * w, r); ws = ws + g * gaussian_filter(w, r)
        k = np.clip(a / .12, 0, 1); out[..., ch] = c * k + acc / (ws + 1e-12) * (1 - k)
    return out


def motion(z):
    """Screen-space velocity of what the eye sees, domain widths per second; rows top-down, +y up."""
    sw, vx, vy = z['sw'], z['vx'], z['vy']; sg = np.clip(sw / .5, 0, 1) * 60 / sw.shape[2]
    tv = np.exp(-(np.cumsum(sg[:, :, ::-1], 2)[:, :, ::-1] - sg)); w = tv * (1 - np.exp(-sg)); ws = w.sum(2); f = np.stack([(vx * w).sum(2), (vy * w).sum(2)], -1); num = den = 0
    for r, g in ((.8, 1), (3, 1e-2), (9, 1e-4)): num = num + g * gaussian_filter(f, (r, r, 0)); den = den + g * gaussian_filter(ws, r)
    return (num / (den[..., None] + 1e-9)).transpose(1, 0, 2)[::-1].astype(np.float32)


def crops(book, d, floor):
    """[cx, cy, half width, half height, z0, z1] per picked frame, never jittering: the largest of the neighbours, smoothed."""
    asp = book['cell'][0] / book['cell'][1]; out = []
    for fi in book['pick']:
        s = np.load(f'{d}/{fi:03d}.npz')['sw']; n = s.shape[0]; m = s > .02; g = lambda ax: np.nonzero(m.any(ax))[0]; x, y, z = g((1, 2)), g((0, 2)), g((0, 1))
        if not len(x): out.append(out[-1]); continue
        out.append([x[0] / n, (x[-1] + 1) / n, 0 if floor else y[0] / n, (y[-1] + 1) / n, z[0] / n, (z[-1] + 1) / n])
    b = np.array(out); lo, hi = b[:, ::2], b[:, 1::2]; pad = .018
    if book['scene'] != 'plume': lo = gaussian_filter1d(-maximum_filter1d(-lo, 3, axis=0, mode='nearest'), .8, axis=0, mode='nearest'); hi = gaussian_filter1d(maximum_filter1d(hi, 3, axis=0, mode='nearest'), .8, axis=0, mode='nearest')
    else: lo = np.repeat(lo.min(0)[None], len(lo), 0); hi = np.repeat(hi.max(0)[None], len(hi), 0)
    x0, x1, y0, y1 = lo[:, 0] - pad, hi[:, 0] + pad, (np.zeros(len(lo)) if floor else lo[:, 1] - pad), hi[:, 1] + pad; hw, hh = (x1 - x0) / 2, (y1 - y0) / 2; cx = (x0 + x1) / 2
    grow = np.maximum(hw, hh * asp); hh2 = grow / asp; cy = y0 + hh2 if floor else (y0 + y1) / 2; return np.stack([cx, cy if not floor else hh2, grow, hh2, np.clip(lo[:, 2] - .01, 0, 1), np.clip(hi[:, 2] + .01, 0, 1)], 1)


def main():
    p = argparse.ArgumentParser(); p.add_argument('book'); p.add_argument('--n', type=int); p.add_argument('--part', default='0/1'); p.add_argument('--scale', type=float, default=1); p.add_argument('--every', type=int, default=1)
    p.add_argument('--cache', default=os.path.join(HERE, '../../.cache/fx')); p.add_argument('--out', default=os.path.join(HERE, '../../.cache/books')); p.add_argument('--sheet'); a = p.parse_args(); k = BOOK[a.book]; n = a.n or k['n']; d = f"{a.cache}/{k['scene']}_{n}"
    sc = SCENES[k['scene']]; W, H = (int(c * a.scale) for c in k['cell']); crop = crops(k, d, sc.FLOOR); i0, parts = map(int, a.part.split('/')); idx = [i for i in range(len(k['pick'])) if i % parts == i0][::a.every]
    z3 = lambda *s: np.zeros(s, np.float32); sig, src, lit = z3(n, n, n), z3(n, n, n), z3(n, n, n, 6); noise = np.stack([gauss_noise(160, 900 + i, 3.6, 9) for i in range(3)])
    g = (np.arange(n) + .5) / n; e = np.clip(np.minimum(g, 1 - g) / .075, 0, 1); e = e * e * (3 - 2 * e); ey = e if not sc.FLOOR else np.clip((1 - g) / (.34 if k['scene'] == 'plume' else .08), 0, 1) ** 1.2; edge = (e[:, None, None] * ey[None, :, None] * e[None, None, :]).astype(np.float32)
    L, D, E, M, t0 = [], [], [], [], time.time(); times = [sc.T_END * ((i + 1) / FRAMES) ** sc.POW for i in range(FRAMES + 16)]
    def volume(fi):
        z = np.load(f'{d}/{fi:03d}.npz'); return (z['s'] / 255.) ** 2 * SMAX, z['t'] / 255. * TMAX, motion(z)
    for i in idx:
        fi = k['pick'][i]; s, t, m = volume(fi); u = i / max(1, len(k['pick']) - 1)
        if 'loop' in k and fi < 16:  # the overrun melts into the start
            w = (fi + .5) / 16; w = w * w * (3 - 2 * w); s1, t1, m1 = volume(k['loop'] + fi); s, t, m = s * w + s1 * (1 - w), t * w + t1 * (1 - w), m * w + m1 * (1 - w)
        s = np.maximum(s - k['soot'] * u, 0) * edge; shape(s.astype(np.float32), t.astype(np.float32), k['lo'], k['hi'], k['k'], k['t0'], k['t1'], k['tp'], sig, src)
        if k['glow']:
            c = n // 48; em = (sig * src)[:c * 48, :c * 48, :c * 48].reshape(48, c, 48, c, 48, c).mean((1, 3, 5)) / k['k']; gl = sum(w * gaussian_filter(em, r) for r, w in ((1.5, .30), (4, .55), (8, .9))); gl = zoom(gl, n / 48, order=1).astype(np.float32) * k['glow'] if n != 48 else gl.astype(np.float32)
        else: gl = np.zeros((n, n, n), np.float32)
        taus(sig, lit); S = 2 if a.scale >= 1 else 1; l, dn, fr = z3(H * S, W * S, 6), z3(H * S, W * S), z3(H * S, W * S)
        march(sig, src, gl, lit, noise, k['detail'], W * S, H * S, crop[i, :4], crop[i, 4], crop[i, 5], k['ms'], k['thin'] / k['k'], l, dn, fr)
        l = fill(l, np.clip(dn * 4, 0, 1)); box = lambda q: q.reshape(H, S, W, S, *q.shape[2:]).mean((1, 3)); l, dn, fr = box(l), box(dn), box(fr)
        dt = (times[k['pick'][i + 1]] - times[fi]) if i + 1 < len(k['pick']) else times[k['pick'][1]] - times[k['pick'][0]] if 'loop' in k else 0
        # the coarse velocity, looked up through this frame's crop, in domain widths per frame
        q = 8; yy, xx = np.mgrid[0:H // q, 0:W // q]; X = crop[i, 0] + ((xx + .5) / (W // q) * 2 - 1) * crop[i, 2]; Y = crop[i, 1] + (1 - (yy + .5) / (H // q) * 2) * crop[i, 3]; r = m.shape[0]; ix = np.clip((X * r).astype(int), 0, r - 1); iy = np.clip(((1 - Y) * r).astype(int), 0, r - 1)
        L.append(l.astype(np.float16)); D.append(dn.astype(np.float16)); E.append(fr.astype(np.float16)); M.append(m[iy, ix] * dt); print(f'[{a.book}] {i}/{len(k["pick"])} dens={dn.mean():.3f} fire={fr.max():.2f} {time.time() - t0:.0f}s', flush=True)
    os.makedirs(f'{a.out}/{a.book}', exist_ok=True)
    if a.every == 1 and a.scale == 1: np.savez(f'{a.out}/{a.book}/{i0}of{parts}.npz', idx=idx, light=np.stack(L), dens=np.stack(D), fire=np.stack(E), mv=np.stack(M), crop=crop, time=[times[f] - times[k['pick'][0]] * 0 for f in k['pick']])
    if a.sheet: sheet(np.stack(L).astype(np.float32), np.stack(D).astype(np.float32), np.stack(E).astype(np.float32), a.sheet, .04 if a.book in ('blast', 'mushroom', 'fire') else .5)


def aces(x): return np.clip((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0, 1) ** (1 / 2.2)
def ramp(f): f = np.clip(f, 0, 1.3)[..., None]; return np.concatenate([33 * f ** 1.65, 15.5 * f ** 2.4, 7.5 * f ** 4.3], -1)


def sheet(L, D, E, path, albedo, cols=8):
    """What it looks like at noon: sun from the upper left behind the camera, blue sky, the edge cut as the shader cuts it."""
    from PIL import Image
    a = np.clip((D - .10) / .34, 0, 1); a = (a * a * (3 - 2 * a))[..., None]; sun, sky = np.array([5., 4.2, 3.1]) / np.pi, np.array([.28, .42, .75]); c = albedo * np.array([1.05, 1, .95]) * (sun * (.42 * L[..., 1:2] + .38 * L[..., 2:3] + .2 * L[..., 4:5]) * 1.25 + sky * (.55 * L[..., 2:3] + .1 * L[..., 0:1] + .1 * L[..., 1:2] + .15 * L[..., 4:5]) + .12 * L[..., 3:4])
    im = aces((c * a + ramp(E) * np.clip(a * 2, 0, 1) + np.array([.34, .46, .62]) * (1 - a)) * .85); r = -(-len(im) // cols); h, w = im.shape[1:3]; o = np.zeros((r * h, cols * w, 3))
    for i, x in enumerate(im): o[i // cols * h:i // cols * h + h, i % cols * w:i % cols * w + w] = x
    os.makedirs(os.path.dirname(path) or '.', exist_ok=True); Image.fromarray((o * 255).astype(np.uint8)).save(path)


if __name__ == '__main__': main()
