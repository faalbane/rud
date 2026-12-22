"""Ray-march cached fluid frames into relightable layers. Usage: render.py <scene> [--n 192] [--size 256] [--sheet out.png]
Writes <cache>/<scene>_<n>/layers.npz: light[F,H,W,6] (right,left,top,bottom,front,back; un-premultiplied), alpha, fire, mv."""
import argparse, os, time
os.environ.setdefault('NUMBA_NUM_THREADS', '2')
import numpy as np
from numba import njit, prange
from scipy.ndimage import gaussian_filter, zoom
from fluid import _cell, tri, gauss_noise
from sim import SMAX, TMAX, FRAMES, SCENES

JIT = dict(parallel=True, fastmath=True, cache=True)
# k: extinction per domain width, lo/hi: soot density ramp, t0/t1/tp: temperature -> source function,
# glow: fire light scattered inside the smoke, erode: late thinning, detail: sub-grid breakup in voxels, alb: scattering albedo of the baked medium
LOOK = dict(
    fireball=dict(k=95, lo=.03, hi=.55, t0=.24, t1=1.0, tp=2.4, glow=.9, erode=.30, detail=1.7, ms=.5),
    dust=dict(k=60, lo=.02, hi=.6, t0=9, t1=10, tp=1, glow=0, erode=.22, detail=1.8, ms=.72),
    plume=dict(k=70, lo=.03, hi=.6, t0=.22, t1=1.0, tp=2.2, glow=.8, erode=0, detail=1.0, ms=.5),
    puff=dict(k=42, lo=.05, hi=.9, t0=9, t1=10, tp=1, glow=0, erode=.30, detail=1.3, ms=.62),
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
def march(sig, src, glow, lit, noise, detail, size, steps, ms, light, alpha, fire):
    n = sig.shape[0]; ds = 1. / steps
    for py in prange(size):
        for px in range(size):
            x = (px + .5) / size * n - .5; y = (1 - (py + .5) / size) * n - .5
            tr = 1.; e = 0.; L = np.zeros(6)
            for q in range(steps):
                z = (1 - (q + .5) / steps) * n - .5
                u, v, r = (x + 8) * .7, (y + 8) * .7, (z + 8) * .7  # stay inside the noise volume
                xx, yy, zz = x + tri(noise[0], u, v, r) * detail, y + tri(noise[1], u, v, r) * detail, z + tri(noise[2], u, v, r) * detail
                s = tri(sig, xx, yy, zz)
                if s < .02: continue
                w = tr * (1 - np.exp(-s * ds)); tr -= w
                e += w * (tri(src, xx, yy, zz) + tri(glow, x, y, z))
                i0, f = _cell(xx, n); j0, g = _cell(yy, n); k0, h = _cell(zz, n)
                for d in range(6):
                    t = ((lit[i0, j0, k0, d] * (1 - h) + lit[i0, j0, k0 + 1, d] * h) * (1 - g) + (lit[i0, j0 + 1, k0, d] * (1 - h) + lit[i0, j0 + 1, k0 + 1, d] * h) * g) * (1 - f) + \
                        ((lit[i0 + 1, j0, k0, d] * (1 - h) + lit[i0 + 1, j0, k0 + 1, d] * h) * (1 - g) + (lit[i0 + 1, j0 + 1, k0, d] * (1 - h) + lit[i0 + 1, j0 + 1, k0 + 1, d] * h) * g) * f
                    L[d] += w * ((1 - ms) * np.exp(-t) + ms * .62 * np.exp(-t * .32) + ms * .38 * np.exp(-t * .09))
                if tr < .004: break
            alpha[py, px] = 1 - tr; fire[py, px] = e
            for d in range(6): light[py, px, d] = L[d] / max(1 - tr, 1e-4)


def fill(img, a, sig=5):
    """Extend values into transparent pixels so filtering and compression see no dark fringe."""
    w = np.clip(a, 0, 1) ** 1.5 + 1e-6
    out = img * 1.0
    for ch in range(img.shape[-1]):
        c, acc, ws = img[..., ch], 0, 0
        for r, g in ((sig, 1.0), (sig * 4, 1e-3), (sig * 14, 1e-6)):
            acc = acc + g * gaussian_filter(c * w, r); ws = ws + g * gaussian_filter(w, r)
        k = np.clip(a / .12, 0, 1); out[..., ch] = c * k + acc / (ws + 1e-12) * (1 - k)
    return out


def motion(z):
    sw, vx, vy, dt = z['sw'], z['vx'], z['vy'], float(z['dt'])
    sg = np.clip(sw / .5, 0, 1) * 60 / sw.shape[2]
    tv = np.exp(-(np.cumsum(sg[:, :, ::-1], 2)[:, :, ::-1] - sg)); w = tv * (1 - np.exp(-sg)); ws = w.sum(2)
    f = np.stack([(vx * w).sum(2), (vy * w).sum(2)], -1) * dt
    num = den = 0
    for r, g in ((.8, 1), (3, 1e-2), (9, 1e-4)): num = num + g * gaussian_filter(f, (r, r, 0)); den = den + g * gaussian_filter(ws, r)
    return (num / (den[..., None] + 1e-9)).transpose(1, 0, 2)[::-1].astype(np.float32)  # rows top-down; +y is still up


def main():
    p = argparse.ArgumentParser(); p.add_argument('scene'); p.add_argument('--n', type=int, default=192); p.add_argument('--size', type=int, default=256)
    p.add_argument('--out', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../.cache/fx')); p.add_argument('--sheet'); p.add_argument('--every', type=int, default=1)
    p.add_argument('--set', nargs='*', default=[]); a = p.parse_args(); d = f'{a.out}/{a.scene}_{a.n}'; n = a.n
    k = dict(LOOK[a.scene]); k.update({q.split('=')[0]: float(q.split('=')[1]) for q in a.set})
    total = FRAMES + getattr(SCENES[a.scene], 'EXTRA', 0); idx = list(range(0, total, a.every))
    z3 = lambda *s: np.zeros(s, np.float32)
    sig, src, lit = z3(n, n, n), z3(n, n, n), z3(n, n, n, 6)
    noise = np.stack([gauss_noise(160, 900 + i, 3.6, 9) for i in range(3)])
    g = (np.arange(n) + .5) / n; e = np.clip(np.minimum(g, 1 - g) / .075, 0, 1); e = e * e * (3 - 2 * e)
    ey = e if not SCENES[a.scene].FLOOR else np.clip((1 - g) / (.3 if a.scene == 'plume' else .1), 0, 1) ** 1.2
    edge = (e[:, None, None] * ey[None, :, None] * e[None, None, :]).astype(np.float32)
    L, A, E, M, t0 = [], [], [], [], time.time()
    for fi in idx:
        z = np.load(f'{d}/{fi:03d}.npz'); s = (z['s'] / 255.) ** 2 * SMAX; t = z['t'] / 255. * TMAX
        u = fi / (FRAMES - 1); late = np.clip((u - .45) / .55, 0, 1) if k['erode'] else 0
        s = (s - k['erode'] * late ** 1.5) * edge * (1 - .35 * late if k['erode'] else 1)
        shape(s.astype(np.float32), t.astype(np.float32), k['lo'], k['hi'], k['k'], k['t0'], k['t1'], k['tp'], sig, src)
        if k['glow']:
            c = n // 48; em = (sig * src)[:c * 48, :c * 48, :c * 48].reshape(48, c, 48, c, 48, c).mean((1, 3, 5)) / k['k']
            gl = sum(w * gaussian_filter(em, r) for r, w in ((1.5, .30), (4, .55), (8, .9)))
            gl = zoom(gl, n / 48, order=1).astype(np.float32) * k['glow'] if n != 48 else gl
        else: gl = np.zeros((n, n, n), np.float32)
        taus(sig, lit)
        l, al, fr = z3(a.size, a.size, 6), z3(a.size, a.size), z3(a.size, a.size)
        march(sig, src, gl, lit, noise, k['detail'], a.size, int(n * 1.25), k['ms'], l, al, fr)
        L.append(fill(l, al).astype(np.float32)); A.append(al); E.append(fr); M.append(motion(z))
        print(f'[{a.scene}] render {fi} a={al.mean():.3f} fire={fr.max():.2f} {time.time() - t0:.0f}s', flush=True)
    L, A, E, M = map(np.stack, (L, A, E, M))
    if a.scene == 'plume' and a.every == 1:  # loop: cross-fade the overrun into the start
        x = total - FRAMES
        for i in range(x):
            w = (i + .5) / x; w = w * w * (3 - 2 * w)
            for q in (L, A, E, M): q[i] = q[i] * w + q[FRAMES + i] * (1 - w)
        L, A, E, M = L[:FRAMES], A[:FRAMES], E[:FRAMES], M[:FRAMES]
    if a.every == 1: np.savez(f'{d}/layers.npz', light=L.astype(np.float16), alpha=A.astype(np.float16), fire=E.astype(np.float16), mv=M)
    if a.sheet: preview(L, A, E, a.sheet)


def ramp(f):
    f = np.clip(f, 0, 1.3)[..., None]
    return np.concatenate([5.5 * f ** .9 * (.25 + .75 * f), 5.0 * f ** 1.9, 4.2 * f ** 3.6], -1) * 3


def aces(x): return np.clip((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0, 1) ** (1 / 2.2)


def preview(L, A, E, path, cols=8, albedo=(.10, .09, .085), exposure=.8):
    """Dusk-lit contact sheet: low sun from the left/back, blue sky fill."""
    from PIL import Image
    sun, sky = np.array([3.6, 2.0, 1.1]), np.array([.32, .42, .7]) * .9
    a, f = A[..., None], E[..., None]
    smoke = np.array(albedo) * 3 * (sun * (.55 * L[..., 1:2] + .45 * L[..., 5:6]) + sky * (.6 * L[..., 2:3] + .25 * L[..., 4:5] + .15 * L[..., 3:4]))
    col = smoke * a + ramp(E)
    bg = np.linspace(.10, .22, A.shape[1])[None, :, None, None] * np.array([.8, .9, 1.4]); col = col + bg * (1 - a)
    im = aces(col * exposure); r = -(-len(im) // cols); h, w = im.shape[1:3]
    sheet = np.zeros((r * h, cols * w, 3))
    for i, x in enumerate(im): sheet[i // cols * h:i // cols * h + h, i % cols * w:i % cols * w + w] = x
    os.makedirs(os.path.dirname(path) or '.', exist_ok=True); Image.fromarray((sheet * 255).astype(np.uint8)).save(path)


if __name__ == '__main__': main()
