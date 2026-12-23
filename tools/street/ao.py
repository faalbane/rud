"""Ambient occlusion: median-split BVH + cosine-weighted hemisphere rays, numba-compiled."""
import math, numpy as np
from numba import njit, prange

@njit(cache=True)
def _build(P, leaf=4):
    n = len(P); c = np.zeros((n, 3)); lo = np.zeros((n, 3)); hi = np.zeros((n, 3))
    for i in range(n):
        for k in range(3):
            a, b, d = P[i, 0, k], P[i, 1, k], P[i, 2, k]; lo[i, k] = min(a, b, d); hi[i, k] = max(a, b, d); c[i, k] = (lo[i, k] + hi[i, k]) / 2
    order = np.arange(n); m = 2 * n + 1; nlo = np.zeros((m, 3)); nhi = np.zeros((m, 3)); L = np.zeros(m, np.int32); cnt = np.zeros(m, np.int32)
    stack = [(0, 0, n)]; used = 1
    while stack:
        nd, a, b = stack.pop(); ids = order[a:b]
        for k in range(3): nlo[nd, k] = lo[ids, k].min(); nhi[nd, k] = hi[ids, k].max()
        if b - a <= leaf: L[nd] = a; cnt[nd] = b - a; continue
        ax = 0; best = -1.
        for k in range(3):
            e = c[ids, k].max() - c[ids, k].min()
            if e > best: best = e; ax = k
        order[a:b] = ids[np.argsort(c[ids, ax])]; mid = (a + b) // 2; L[nd] = used; cnt[nd] = 0
        stack.append((used, a, mid)); stack.append((used + 1, mid, b)); used += 2
    return order, nlo[:used], nhi[:used], L[:used], cnt[:used]

@njit(cache=True)
def _ray(P, order, nlo, nhi, L, cnt, o, d, tmax):
    inv = np.empty(3)
    for k in range(3): inv[k] = 1. / d[k] if abs(d[k]) > 1e-9 else 1e9
    best = tmax; back = False; st = np.empty(64, np.int32); st[0] = 0; sp = 1
    while sp:
        sp -= 1; nd = st[sp]; t0 = 0.; t1 = best
        for k in range(3):
            a = (nlo[nd, k] - o[k]) * inv[k]; b = (nhi[nd, k] - o[k]) * inv[k]
            if a > b: a, b = b, a
            t0 = max(t0, a); t1 = min(t1, b)
        if t0 > t1: continue
        if cnt[nd] == 0: st[sp] = L[nd]; st[sp + 1] = L[nd] + 1; sp += 2; continue
        for i in range(L[nd], L[nd] + cnt[nd]):
            T = P[order[i]]
            e1x, e1y, e1z = T[1, 0] - T[0, 0], T[1, 1] - T[0, 1], T[1, 2] - T[0, 2]; e2x, e2y, e2z = T[2, 0] - T[0, 0], T[2, 1] - T[0, 1], T[2, 2] - T[0, 2]
            px, py, pz = d[1] * e2z - d[2] * e2y, d[2] * e2x - d[0] * e2z, d[0] * e2y - d[1] * e2x; det = e1x * px + e1y * py + e1z * pz
            if abs(det) < 1e-14: continue
            sx, sy, sz = o[0] - T[0, 0], o[1] - T[0, 1], o[2] - T[0, 2]; u = (sx * px + sy * py + sz * pz) / det
            if u < 0 or u > 1: continue
            qx, qy, qz = sy * e1z - sz * e1y, sz * e1x - sx * e1z, sx * e1y - sy * e1x; v = (d[0] * qx + d[1] * qy + d[2] * qz) / det
            if v < 0 or u + v > 1: continue
            t = (e2x * qx + e2y * qy + e2z * qz) / det
            if 1e-4 < t < best: best = t; back = det < 0
    return best, back

@njit(parallel=True, cache=True)
def _bake(P, S, N, pal, order, nlo, nhi, L, cnt, tmax, ground):
    n = len(S); out = np.zeros(n); w = np.zeros(n); R = len(pal)
    for i in prange(n):
        nx = N[i]; a = np.array([0., 1., 0.]) if abs(nx[1]) < .9 else np.array([1., 0., 0.])
        tx = np.cross(a, nx); tx /= max(math.sqrt((tx * tx).sum()), 1e-9); ty = np.cross(nx, tx); occ = 0.; bk = 0; d = np.empty(3)
        for r in range(R):
            for k in range(3): d[k] = tx[k] * pal[r, 0] + ty[k] * pal[r, 1] + nx[k] * pal[r, 2]
            t, back = _ray(P, order, nlo, nhi, L, cnt, S[i], d, tmax)
            if back and t < tmax * .6: bk += 1
            if ground and d[1] < -1e-3:
                g = -S[i, 1] / d[1]
                if g > 0: t = min(t, g * 1.6)
            if t < tmax: x = 1 - t / tmax; occ += x * (2 - x)
        out[i] = 1 - occ / R; w[i] = .0 if bk > R * .55 else 1.
    return out, w

def bake_ao(P, N, tmax, ground=True, gain=1., extra=None, rays=40):
    """P,N: (n,3,3) soup -> (n,3) AO, averaged over coincident corners. Samples are pulled into each triangle so touching parts don't blot."""
    P = P.astype(np.float64); N = N.astype(np.float64); n = len(P)
    occ = P if extra is None else np.concatenate([P, extra.astype(np.float64)])
    c = P.mean(1, keepdims=True); d = c - P; l = np.linalg.norm(d, axis=2, keepdims=True); S = P + d * np.minimum(.18, .1 * tmax / np.maximum(l, 1e-6))
    fn = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12); S = S + fn[:, None] * .006 * tmax
    i = np.arange(rays) + .5; ph = i * 2.399963; r2 = i / rays; pal = np.stack([np.cos(ph) * np.sqrt(r2), np.sin(ph) * np.sqrt(r2), np.sqrt(1 - r2)], 1)
    out, w = _bake(occ, S.reshape(-1, 3), N.reshape(-1, 3), pal, *_build(occ), tmax, ground)
    key = np.concatenate([np.round(P.reshape(-1, 3) * 2000), np.round(N.reshape(-1, 3) * 20)], 1).astype(np.int64)
    _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.reshape(-1)
    s = np.bincount(inv, out * w); k = np.bincount(inv, w); a = np.where(k > 0, s / np.maximum(k, 1e-9), .25)[inv].reshape(n, 3)
    return np.clip(a, 0, 1) ** gain
