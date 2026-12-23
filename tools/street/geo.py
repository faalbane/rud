"""Modelling kit for everything that stands around: plain numpy, no Blender. Game axes: +X right, +Y up, front = -Z, metres.
A Part is a triangle soup with finished normals, texture coordinates in metres (or places in an atlas), one material per triangle, an edge value
(1 = sharp edge, where paint goes first) and a sway value. A Model collects parts, bakes occlusion and is cut into clusters of 64 triangles by build.py."""
import math, random
import numpy as np
from numba import njit

class _Lod:
    v = 0
    def __bool__(s): return s.v > 0
LOD = _Lod()                                  # truthy while the far version is built: fewer segments, no small parts
def seg(hi, lo): return lo if LOD else hi if hi <= 10 else max(10, round(hi * .8))

# ── materials ────────────────────────────────────────────────────────────────────────────────
LAYERS = ['paint', 'worn', 'metal', 'conc', 'wood', 'barkA', 'barkB', 'palm', 'pageA', 'pageB']      # layers of surfaces.webp
LEAF = 99                                     # not a layer: drawn by the cut-out program from leaves.webp
PLAIN, TINT, LAMP, RED, AMBER, GREEN, RED2, AMBER2, GREEN2, BEACON, SCREEN, GLASS_ = range(12)       # what is special about it, see shader.ts
PAL = []; _ids = {}
def lin(c):
    if isinstance(c, str):
        c = [int(c.lstrip('#')[i:i + 2], 16) / 255 for i in (0, 2, 4)]
        return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c)
    return tuple(c)
def M(c, rough=.5, metal=0., layer='paint', kind=PLAIN, wear=0.):
    """wear: how much of the texture's own brown (rust, primer) and of bare edges comes through."""
    k = (*[round(x, 5) for x in lin(c)], rough, metal, LEAF if layer == 'leaf' else LAYERS.index(layer), kind, wear)
    if k not in _ids: _ids[k] = len(PAL); PAL.append(k)
    if len(PAL) > 255: raise Exception('palette is full')
    return _ids[k]

# ── parts ────────────────────────────────────────────────────────────────────────────────────
@njit(cache=True)
def _smooth(ids, n, fn, area, c, out):
    """Normal of every corner: neighbours that share the point and turn away by less than the limit, weighted by area."""
    F = len(fn); start = np.zeros(n + 1, np.int64)
    for f in range(F):
        for k in range(3): start[ids[f, k] + 1] += 1
    for i in range(n): start[i + 1] += start[i]
    at = start.copy(); lst = np.empty(F * 3, np.int64)
    for f in range(F):
        for k in range(3): i = ids[f, k]; lst[at[i]] = f; at[i] += 1
    for f in range(F):
        for k in range(3):
            i = ids[f, k]; x = y = z = 0.
            for j in range(start[i], start[i + 1]):
                g = lst[j]
                if fn[f, 0] * fn[g, 0] + fn[f, 1] * fn[g, 1] + fn[f, 2] * fn[g, 2] > c: x += fn[g, 0] * area[g]; y += fn[g, 1] * area[g]; z += fn[g, 2] * area[g]
            l = math.sqrt(x * x + y * y + z * z)
            if l < 1e-12: out[f, k, 0] = fn[f, 0]; out[f, k, 1] = fn[f, 1]; out[f, k, 2] = fn[f, 2]
            else: out[f, k, 0] = x / l; out[f, k, 1] = y / l; out[f, k, 2] = z / l
def normals(P, sharp):
    fn = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]).astype(np.float64); a = np.linalg.norm(fn, axis=1); fn = fn / np.maximum(a, 1e-14)[:, None]
    _, ids = np.unique(np.round(P.reshape(-1, 3) * 1e4).astype(np.int64), axis=0, return_inverse=True); ids = ids.reshape(-1, 3); out = np.empty(P.shape); _smooth(ids, int(ids.max()) + 1, fn, a, math.cos(math.radians(sharp)), out); return out

class Part:
    def __init__(s, P, mat, N=None, U=None, e=None, w=None, sharp=42):
        s.P = np.asarray(P, float).reshape(-1, 3, 3); n = len(s.P); s.m = np.full(n, mat, int) if np.isscalar(mat) else np.asarray(mat, int)
        s.N = normals(s.P, sharp) if N is None else np.asarray(N, float).reshape(-1, 3, 3)
        s.U = None if U is None else np.asarray(U, float).reshape(-1, 3, 2)        # None: planar, from the position in the finished model
        s.e = np.zeros((n, 3)) if e is None else np.asarray(e, float).reshape(-1, 3); s.w = np.zeros((n, 3)) if w is None else np.asarray(w, float).reshape(-1, 3)
    def copy(s): return Part(s.P.copy(), s.m.copy(), s.N.copy(), None if s.U is None else s.U.copy(), s.e.copy(), s.w.copy())
    def tf(s, A, t=(0, 0, 0)):
        A = np.asarray(A, float); s.P = s.P @ A.T + np.asarray(t, float); s.N = s.N @ np.linalg.inv(A); s.N /= np.maximum(np.linalg.norm(s.N, axis=-1, keepdims=True), 1e-12)
        if np.linalg.det(A) < 0: s.P, s.N, s.e, s.w = s.P[:, ::-1], s.N[:, ::-1], s.e[:, ::-1], s.w[:, ::-1]; s.U = None if s.U is None else s.U[:, ::-1]
        return s
    def at(s, x, y, z): s.P = s.P + np.array([x, y, z], float); return s
    def rot(s, axis, deg): return s.tf(R(axis, deg))
    def scale(s, x, y=None, z=None): return s.tf(np.diag([x, x if y is None else y, x if z is None else z]))
    def warp(s, fn, sharp=None):
        """fn takes and gives an (n, 3) array."""
        s.P = fn(s.P.reshape(-1, 3)).reshape(-1, 3, 3); s.N = normals(s.P, sharp or 60); return s
    def mat(s, m, where=None):
        k = np.ones(len(s.P), bool) if where is None else where(s.P.mean(1), s.N.mean(1)); s.m = np.where(k, m, s.m); return s
    def flip(s): s.P, s.N, s.e, s.w = s.P[:, ::-1], -s.N[:, ::-1], s.e[:, ::-1], s.w[:, ::-1]; s.U = None if s.U is None else s.U[:, ::-1]; return s
    def sway(s, f): s.w = f(s.P.reshape(-1, 3)).reshape(-1, 3); return s
    def uv(s, f): s.U = f(s.P.reshape(-1, 3), s.N.reshape(-1, 3)).reshape(-1, 3, 2); return s
def R(axis, deg):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg)); return np.array({'x': [[1, 0, 0], [0, c, -s], [0, s, c]], 'y': [[c, 0, s], [0, 1, 0], [-s, 0, c]], 'z': [[c, -s, 0], [s, c, 0], [0, 0, 1]]}[axis], float)
def join(ps):
    ps = [p for p in ps if p is not None and len(p.P)]; U = None
    if any(p.U is not None for p in ps): raise Exception('join() before texture coordinates')
    return Part(np.concatenate([p.P for p in ps]), np.concatenate([p.m for p in ps]), np.concatenate([p.N for p in ps]), U, np.concatenate([p.e for p in ps]), np.concatenate([p.w for p in ps]))
def quads(q, mat, **k): q = np.asarray(q, float).reshape(-1, 4, 3); return Part(np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]), np.concatenate([mat, mat]) if not np.isscalar(mat) else mat, **k)

class Model:
    """far: how small it may get on the screen (pixels) before it is left out. mode: how the vertex shader moves it, see shader.ts."""
    def __init__(s, name, **meta): s.name, s.meta, s.parts, s.cards = name, meta, [], None
    def add(s, p, mirror=False, spots=None):
        for q in p if isinstance(p, (list, tuple)) else [p]:
            if q is None or not len(q.P): continue
            for mt in spots or [None]:
                c = q.copy()
                if mt is not None: c.tf(*mt)
                s.parts.append(c)
                if mirror: s.parts.append(c.copy().tf(np.diag([-1., 1, 1])))
        return s
    def soup(s):
        lay = np.array([p[5] for p in PAL])
        for p in s.parts:                       # without coordinates of its own (code 1) a part is mapped like a box, in the fragment shader
            if p.U is not None and ((lay[p.m] < 4).all() or (lay[p.m] < 8).all() and np.sort(np.ptp(p.P.reshape(-1, 3), axis=0))[1] < .12): p.U = None      # paint and metal have no direction, on a thin pipe nobody can tell; coordinates cost half as much again
            p.code = np.full(len(p.P), int(p.U is None))
            if p.U is None: p.U = np.zeros((len(p.P), 3, 2))
        c = lambda f: np.concatenate([f(p) for p in s.parts]); return dict(P=c(lambda p: p.P), N=c(lambda p: p.N), U=c(lambda p: p.U), code=c(lambda p: p.code), m=c(lambda p: p.m), e=c(lambda p: p.e), w=c(lambda p: p.w))

# ── primitives ───────────────────────────────────────────────────────────────────────────────
def box(w, h, d, mat, bev=0.):
    """bev > 0: every edge and corner cut once, the normals of the faces run across the cut, so that it catches the light like a rounding: 44 triangles."""
    H = np.array([w, h, d], float) / 2; P, N, E = [], [], []; bev = 0. if LOD or bev <= 0 else min(bev, H.min() * .98); I = np.eye(3)
    def face(pts, nor, e):
        if np.cross(pts[1] - pts[0], pts[2] - pts[0]) @ np.sum(nor, 0) < 0: pts, nor = pts[::-1], nor[::-1]
        for t in ((0, 1, 2), (0, 2, 3))[:len(pts) - 2]: P.append([pts[i] for i in t]); N.append([nor[i] for i in t]); E.append([e] * 3)
    at = lambda sg, a: sg * (H - bev * (1 - I[a]))                                       # the corner with signs sg as it lies on the face of axis a
    for a in range(3):
        u, v = (a + 1) % 3, (a + 2) % 3
        for s in (1., -1.):
            q = [s * I[a] + x * I[u] + y * I[v] for x, y in ((1, 1), (-1, 1), (-1, -1), (1, -1))]; face([at(g, a) for g in q], [s * I[a]] * 4, 0.)
            if bev:
                for x in (1., -1.): g = [s * I[a] + x * I[u] + y * I[v] for y in (1, -1)]; face([at(g[0], a), at(g[1], a), at(g[1], u), at(g[0], u)], [s * I[a], s * I[a], x * I[u], x * I[u]], .95)
    if bev:
        for k in range(8): g = np.array([1. if k >> b & 1 else -1. for b in range(3)]); face([at(g, a) for a in range(3)], [g[a] * I[a] for a in range(3)], 1.)
    return Part(P, mat, N, None, E)
def plank(w, h, d, mat, bev=.004):
    """A box whose wood grain runs along its longest side."""
    p = box(w, h, d, mat, bev); a = int(np.argmax([w, h, d])); o = random.random() * 3
    def f(P, N): n = np.abs(N).argmax(1); r = np.arange(len(P)); other = np.array([[k for k in (0, 1, 2) if k != a and k != x][0] if x != a else (a + 1) % 3 for x in range(3)]); return np.stack([P[:, a] + o, P[r, other[n]] + o * .37 + n * .11], 1)
    return p.uv(f)
def _ears(poly):
    p = [tuple(map(float, q)) for q in poly]; idx = list(range(len(p))); out = []
    if sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p))) < 0: idx.reverse()
    cr = lambda a, b, c: (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); guard = 0
    while len(idx) > 3 and guard < 4000:
        for i in range(len(idx)):
            guard += 1; a, b, c = idx[i - 1], idx[i], idx[(i + 1) % len(idx)]
            if cr(p[a], p[b], p[c]) <= 1e-12: continue
            if any(cr(p[a], p[b], p[k]) >= 0 and cr(p[b], p[c], p[k]) >= 0 and cr(p[c], p[a], p[k]) >= 0 for k in idx if k not in (a, b, c)): continue
            out.append((a, b, c)); idx.pop(i); break
        else: break
    out.append(tuple(idx[:3])) if len(idx) >= 3 else None; return out
def prism(poly, w, mat, axis='x', bev=0., sharp=42):
    """Outline pushed symmetrically along an axis. 'x': outline in (z, y); 'y': (x, z); 'z': (x, y)."""
    f = {'x': lambda a, b, t: (t, b, a), 'y': lambda a, b, t: (a, t, b), 'z': lambda a, b, t: (a, b, t)}[axis]; Q = np.array(poly, float); area = ((Q[:, 0] * np.roll(Q[:, 1], -1)) - (np.roll(Q[:, 0], -1) * Q[:, 1])).sum()
    if area < 0: Q = Q[::-1]
    if LOD: bev = 0.
    d1 = Q - np.roll(Q, 1, 0); d2 = np.roll(Q, -1, 0) - Q; n1 = np.stack([-d1[:, 1], d1[:, 0]], 1); n2 = np.stack([-d2[:, 1], d2[:, 0]], 1); n1 /= np.maximum(np.linalg.norm(n1, axis=1, keepdims=True), 1e-9); n2 /= np.maximum(np.linalg.norm(n2, axis=1, keepdims=True), 1e-9)
    I = Q + bev * (n1 + n2) / np.maximum(1 + (n1 * n2).sum(1, keepdims=True), .3); T = _ears(Q); P, E = [], []; k = len(Q); hand = -1 if axis in 'xy' else 1
    for s in (-1, 1):
        for t in T: t = t if s * hand > 0 else t[::-1]; P.append([f(*I[i], s * w / 2) for i in t]); E.append([0, 0, 0])
    rings = [(I, -w / 2, 1), (Q, -w / 2 + bev, 1), (Q, w / 2 - bev, 1), (I, w / 2, 1)] if bev else [(Q, -w / 2, 0), (Q, w / 2, 0)]
    for (A, a, ea), (B, b, eb) in zip(rings, rings[1:]):
        if abs(a - b) < 1e-9 and A is B: continue
        for i in range(k):
            j = (i + 1) % k; q = [f(*A[i], a), f(*A[j], a), f(*B[j], b), f(*B[i], b)]; q = q if hand > 0 else q[::-1]
            for t in ((0, 1, 2), (0, 2, 3)): P.append([q[x] for x in t]); E.append([ea if A is not B else 0] * 3)
    return Part(P, mat, None, None, E, sharp=sharp)
def lathe(prof, n, mats, axis='y', arc=(0, 360), sharp=42, sq=None, u0=0.):
    """prof: [(radius, height)...] turned about the axis; faces outwards when the height rises. mats: one, or one per strip."""
    prof = [(float(r), float(h)) for r, h in prof]; k = n + 1; a = np.radians(arc[0] + (arc[1] - arc[0]) * np.arange(k) / n); P, m, U = [], [], []; L = np.concatenate([[0], np.cumsum([math.hypot(b[0] - q[0], b[1] - q[1]) for q, b in zip(prof, prof[1:])])]); rm = max(r for r, _ in prof)
    ring = lambda r, h: np.stack([r * (np.array([sq(x) for x in a]) if sq else 1) * np.sin(a), np.full(k, h), r * (np.array([sq(x) for x in a]) if sq else 1) * np.cos(a)], 1); G = [ring(r, h) for r, h in prof]
    for j in range(len(prof) - 1):
        mt = mats if isinstance(mats, (int, np.integer)) else mats[j]
        for i in range(n):
            A, B, C, D = G[j][i], G[j][i + 1], G[j + 1][i + 1], G[j + 1][i]; uv = [(L[j] + u0, a[i] * rm), (L[j] + u0, a[i + 1] * rm), (L[j + 1] + u0, a[i + 1] * rm), (L[j + 1] + u0, a[i] * rm)]
            if prof[j][0] > 1e-6: P.append([A, B, C]); m.append(mt); U.append([uv[0], uv[1], uv[2]])
            if prof[j + 1][0] > 1e-6: P.append([A, C, D]); m.append(mt); U.append([uv[0], uv[2], uv[3]])
    p = Part(P, m, None, U, sharp=sharp)
    if axis == 'x': p.tf([[0, 1, 0], [1, 0, 0], [0, 0, -1]])
    if axis == 'z': p.tf([[1, 0, 0], [0, 0, -1], [0, 1, 0]])
    return p
def cyl(r, h, n, mat, axis='y', cap=None, bev=0., r2=None):
    r2 = r if r2 is None else r2; c = mat if cap is None else cap
    if bev and not LOD: return lathe([(0, -h / 2), (r - bev, -h / 2), (r, -h / 2 + bev), (r2, h / 2 - bev), (r2 - bev, h / 2), (0, h / 2)], n, [c, c, mat, c, c], axis)
    return lathe([(0, -h / 2), (r, -h / 2), (r2, h / 2), (0, h / 2)], n, [c, mat, c], axis)
def sphere(r, nu, nv, mat): return lathe([(r * math.sin(math.pi * i / nv), -r * math.cos(math.pi * i / nv)) for i in range(nv + 1)], nu, mat, sharp=80)
def torus(Ro, r, n, k, mat, axis='y', arc=(0, 360)): return lathe([(Ro + r * math.sin(a), -r * math.cos(a)) for a in (2 * math.pi * i / k for i in range(k + 1))], n, mat, axis, arc, sharp=80)
def tube(path, r, n, mat, cap=True, up=(0, 1, 0), sx=1., u0=0., tile=1.):
    """An n-gon swept along a path, r one number or one per point. Texture: u along it, v around it (whole repeats)."""
    path = np.array(path, float); k = len(path); r = np.full(k, r, float) if np.isscalar(r) else np.array(r, float); t = np.gradient(path, axis=0); t[1:-1] = path[2:] - path[:-2]; t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-9); u = np.array(up, float); rings, nr = [], []; a = 2 * np.pi * (np.arange(n + 1) + .5) / n
    for i in range(k):
        s = np.cross(t[i], u)
        if np.linalg.norm(s) < 1e-3: s = np.cross(t[i], [1, 0, 0] if abs(t[i][0]) < .9 else [0, 0, 1])
        s /= np.linalg.norm(s); u = np.cross(s, t[i]); d = np.cos(a)[:, None] * s * sx + np.sin(a)[:, None] * u; rings.append(path[i] + d * r[i]); nr.append(d / np.linalg.norm(d, axis=1, keepdims=True))
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]) + u0; rep = max(1, round(2 * np.pi * r.max() / tile)) if tile else 1; V = np.arange(n + 1) / n * rep * tile; P, N, U = [], [], []
    for i in range(k - 1):
        for j in range(n):
            q = [(i + 1, j), (i + 1, j + 1), (i, j + 1), (i, j)]
            for x in ((0, 1, 2), (0, 2, 3)):
                if r[q[x[0]][0]] < 1e-6 and r[q[x[1]][0]] < 1e-6 and q[x[0]][0] == q[x[1]][0]: continue
                P.append([rings[q[y][0]][q[y][1]] for y in x]); N.append([nr[q[y][0]][q[y][1]] for y in x]); U.append([(L[q[y][0]], V[q[y][1]]) for y in x])
    if cap and n > 2:
        for i, s in ((0, 1), (k - 1, -1)):
            if r[i] < 1e-4: continue
            for j in range(1, n - 1):
                q = [rings[i][0], rings[i][j], rings[i][j + 1]]; q = q if s > 0 else q[::-1]; P.append(q); N.append([-t[i] * s] * 3); U.append([(p @ [1, 0, 0] + .3, p @ [0, .7, .7]) for p in q])
    return Part(P, mat, N, U)
def grid(fn, nu, nv, mat, uv=None, two=False, sharp=80):
    """Surface fn(u, v) -> xyz with u, v in 0..1; its front is where (d/du x d/dv) points. uv: (u, v) -> texture coordinates. two: the back as well."""
    G = np.array([[fn(i / nu, j / nv) for i in range(nu + 1)] for j in range(nv + 1)], float); P, U, m = [], [], []
    for j in range(nv):
        for i in range(nu):
            q = [(j, i), (j, i + 1), (j + 1, i + 1), (j + 1, i)]; mt = mat if isinstance(mat, (int, np.integer)) else mat(i, j)
            for x in ((0, 1, 2), (0, 2, 3)):
                P.append([G[q[y]] for y in x]); m.append(mt)
                if uv: U.append([uv(q[y][1] / nu, q[y][0] / nv) for y in x])
    p = Part(P, m, None, U if uv else None, sharp=sharp); return [p, p.copy().flip()] if two else p
def ico(r, sub, mat, sharp=80):
    g = (1 + 5 ** .5) / 2; V = [(-1, g, 0), (1, g, 0), (-1, -g, 0), (1, -g, 0), (0, -1, g), (0, 1, g), (0, -1, -g), (0, 1, -g), (g, 0, -1), (g, 0, 1), (-g, 0, -1), (-g, 0, 1)]; F = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    T = np.array([[V[i] for i in f] for f in F], float); T /= np.linalg.norm(T, axis=-1, keepdims=True)
    for _ in range(sub): a, b, c = T[:, 0], T[:, 1], T[:, 2]; ab, bc, ca = a + b, b + c, c + a; ab, bc, ca = [x / np.linalg.norm(x, axis=1, keepdims=True) for x in (ab, bc, ca)]; T = np.concatenate([np.stack(x, 1) for x in ((a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca))])
    return Part(T * r, mat, T.copy(), sharp=sharp)
def decal(w, h, mat, rect, two=False):
    """A flat picture facing -Z, rect = (u0, v0, u1, v1) in its page, v downwards."""
    a, b = w / 2, h / 2; u0, v0, u1, v1 = rect; P = [[(a, -b, 0), (-a, -b, 0), (-a, b, 0)], [(a, -b, 0), (-a, b, 0), (a, b, 0)]]; U = [[(u0, v1), (u1, v1), (u1, v0)], [(u0, v1), (u1, v0), (u0, v0)]]
    p = Part(P, mat, np.tile([0., 0, -1], (2, 3, 1)), U); return [p, p.copy().tf(R('y', 180))] if two else p
def T(x=0, y=0, z=0, rx=0, ry=0, rz=0, s=1.): return (R('y', ry) @ R('x', rx) @ R('z', rz) * s, (x, y, z))
def ring_pts(cx, cy, r, n, a0=0, a1=360, full=True):
    k = n if full else n + 1; return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(k)]
def rect(x0, y0, x1, y1): return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
