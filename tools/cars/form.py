"""Sheet metal from formulas. A body is the zero set of a function f(x, y, z) (inside < 0), put together from height fields with exact fillets,
meshed with surface nets, pulled onto the exact surface, and then cut along the zero lines of further functions: windows, lamps, shut lines.
Normals come from the gradient of f, so highlights stay clean however coarse the triangles are.
Axes of the game: +X right, +Y up, nose = -Z, metres. Bodies are built as a right half (x >= 0)."""
import math, numpy as np
from numba import njit, prange
from scipy.interpolate import PchipInterpolator, CubicSpline
from scipy.ndimage import gaussian_filter1d

A = np.asarray
# ───────────── curves ─────────────
class Crv:
    """Smooth function of one variable through [(t, v), ...]; soft = radius (m) of the rounding on top."""
    def __init__(s, keys, soft=0., cubic=False):
        k = sorted(keys); t = A([a for a, _ in k], float); v = A([b for _, b in k], float); s.a, s.b = t[0] - .6, t[-1] + .6
        q = np.linspace(s.a, s.b, 3001); f = (CubicSpline if cubic else PchipInterpolator)(t, v) if len(k) > 1 else None
        y = np.full_like(q, v[0]) if f is None else f(np.clip(q, t[0], t[-1]))
        if f is not None: d = f.derivative(); y = y + np.where(q < t[0], (q - t[0]) * d(t[0]), 0) + np.where(q > t[-1], (q - t[-1]) * d(t[-1]), 0)
        if soft: y = gaussian_filter1d(y, soft / (q[1] - q[0]), mode='nearest')
        s.q, s.y, s.k = q, y, 3000 / (s.b - s.a)
    def __call__(s, t):
        i = np.clip((A(t, float) - s.a) * s.k, 0, 2999.999); j = i.astype(np.int64); r = i - j; return s.y[j] * (1 - r) + s.y[j + 1] * r
def crv(keys, soft=0., cubic=False): return keys if callable(keys) else Crv(keys if isinstance(keys, (list, tuple)) else [(0, keys)], soft, cubic)
def step(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def bump(x, c, w): return np.exp(-((x - c) / w) ** 2)
def lerp(a, b, t): return a + (b - a) * t
class Section:
    """Side of a body: x = W(z, y), a curve through points (y_k(z), x_k(z)). sharp = indices of points where the metal has a crease."""
    def __init__(s, keys, sharp=()): s.y = [crv(a) for a, _ in keys]; s.x = [crv(b) for _, b in keys]; s.sharp = set(sharp)
    def __call__(s, z, y):
        Y = [f(z) for f in s.y]; X = [f(z) for f in s.x]; n = len(Y); d = [(X[i + 1] - X[i]) / np.maximum(Y[i + 1] - Y[i], 1e-4) for i in range(n - 1)]
        def tan(i, right):
            if i == 0: return d[0]
            if i == n - 1: return d[-1]
            if i in s.sharp: return d[i] if right else d[i - 1]
            h0, h1 = Y[i] - Y[i - 1], Y[i + 1] - Y[i]; return (d[i - 1] * h1 + d[i] * h0) / (h0 + h1)
        r = X[0] + (y - Y[0]) * d[0]
        for i in range(n - 1):
            h = np.maximum(Y[i + 1] - Y[i], 1e-4); t = (y - Y[i]) / h; m0, m1 = tan(i, True) * h, tan(i + 1, False) * h; t2 = t * t; t3 = t2 * t
            v = (2 * t3 - 3 * t2 + 1) * X[i] + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * X[i + 1] + (t3 - t2) * m1; r = np.where(y >= Y[i], v, r)
        return np.where(y > Y[-1], X[-1] + (y - Y[-1]) * d[-1], r)

# ───────────── implicit combinations ─────────────
def rmax(r, *d):
    """Intersection with fillet radius r."""
    u = [np.maximum(q + r, 0) for q in d]; m = d[0]
    for q in d[1:]: m = np.maximum(m, q)
    return np.minimum(m, -r) + np.sqrt(sum(q * q for q in u))
def rmin(r, *d): return -rmax(r, *[-q for q in d])
def smin(k, a, b): h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h)
def slope(fn, a, b, e=.004):
    """1 / length of the gradient of (value - fn(a, b)): turns a height field into a distance."""
    v = fn(a, b); return v, 1 / np.sqrt(1 + ((fn(a + e, b) - v) / e) ** 2 + ((fn(a, b + e) - v) / e) ** 2)
def sdbox(x, y, z, c, h, r=0.): 
    q = [np.abs(x - c[0]) - h[0] + r, np.abs(y - c[1]) - h[1] + r, np.abs(z - c[2]) - h[2] + r]
    return np.sqrt(sum(np.maximum(k, 0) ** 2 for k in q)) + np.minimum(np.maximum(np.maximum(q[0], q[1]), q[2]), 0) - r

# ───────────── flat outlines ─────────────
def outline(pts, n=7):
    """Closed polygon with rounded corners from (u, v) or (u, v, radius). Dense points, counter-clockwise."""
    P = [(p[0], p[1], p[2] if len(p) > 2 else 0.) for p in pts]; m = len(P); out = []
    if sum(P[i][0] * P[(i + 1) % m][1] - P[(i + 1) % m][0] * P[i][1] for i in range(m)) < 0: P.reverse()
    for i in range(m):
        a, b, c = A(P[i - 1][:2]), A(P[i][:2]), A(P[(i + 1) % m][:2]); r = P[i][2]; u, w = a - b, c - b; lu, lw = np.linalg.norm(u), np.linalg.norm(w)
        if r <= 0 or lu < 1e-9 or lw < 1e-9: out.append(b); continue
        u, w = u / lu, w / lw; ang = math.acos(max(-1., min(1., float(u @ w))))
        if ang > 3.10: out.append(b); continue
        t = min(r / math.tan(ang / 2), lu * .49, lw * .49); p0, p1 = b + u * t, b + w * t
        for k in range(n + 1): q = k / n; out.append((1 - q) ** 2 * p0 + 2 * q * (1 - q) * b + q * q * p1)
    return A(out)
def smooth_loop(pts, n=160):
    """Closed smooth curve through points."""
    P = A(list(pts) + [pts[0]], float); t = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]); f = CubicSpline(t, P, bc_type='periodic'); return f(np.linspace(0, t[-1], n, endpoint=False))
@njit(cache=True, parallel=True)
def _inside(P, u, v, closed):
    n = len(P); m = len(u); out = np.empty(m); last = n if closed else n - 1
    for i in prange(m):
        best = 1e18; odd = False; x = u[i]; y = v[i]; sg = 1.
        for k in range(last):
            ax, ay = P[k, 0], P[k, 1]; j = (k + 1) % n; bx, by = P[j, 0], P[j, 1]; dx, dy = bx - ax, by - ay; L = dx * dx + dy * dy
            t = 0. if L < 1e-18 else min(1., max(0., ((x - ax) * dx + (y - ay) * dy) / L)); qx, qy = ax + dx * t - x, ay + dy * t - y; d = qx * qx + qy * qy
            if d < best: best = d; sg = 1. if dx * (y - ay) - dy * (x - ax) >= 0 else -1.
            if closed and (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax: odd = not odd
        r = math.sqrt(best); out[i] = (-r if odd else r) if closed else r * -sg
    return out
def inside(P, u, v):
    """Signed distance to a closed outline, negative inside."""
    u, v = np.broadcast_arrays(u, v); return _inside(A(P, float), u.ravel().astype(float), v.ravel().astype(float), True).reshape(u.shape)
def beside(P, u, v):
    """Signed distance to an open line: negative on its left (seen along the line, u right, v up)."""
    u, v = np.broadcast_arrays(u, v); return _inside(A(P, float), u.ravel().astype(float), v.ravel().astype(float), False).reshape(u.shape)

# ───────────── surface nets ─────────────
@njit(cache=True)
def _nets(G, h, ox, oy, oz):
    nx, ny, nz = G.shape; ids = np.full((nx - 1, ny - 1, nz - 1), -1, np.int32); V = []; F = []
    for i in range(nx - 1):
        for j in range(ny - 1):
            for k in range(nz - 1):
                s = 0
                for a in range(8): s += G[i + (a & 1), j + ((a >> 1) & 1), k + (a >> 2)] < 0
                if s == 0 or s == 8: continue
                x = y = z = 0.; c = 0
                for a in range(8):
                    for ax in range(3):
                        if (a >> ax) & 1: continue
                        b = a | (1 << ax); ga = G[i + (a & 1), j + ((a >> 1) & 1), k + (a >> 2)]; gb = G[i + (b & 1), j + ((b >> 1) & 1), k + (b >> 2)]
                        if (ga < 0) == (gb < 0): continue
                        t = ga / (ga - gb); x += (a & 1) + (t if ax == 0 else 0.); y += ((a >> 1) & 1) + (t if ax == 1 else 0.); z += (a >> 2) + (t if ax == 2 else 0.); c += 1
                ids[i, j, k] = len(V); V.append((ox + (i + x / c) * h, oy + (j + y / c) * h, oz + (k + z / c) * h))
    for i in range(1, nx - 1):
        for j in range(1, ny - 1):
            for k in range(1, nz - 1):
                g = G[i, j, k] < 0
                if i < nx - 1 and (G[i + 1, j, k] < 0) != g and i < nx - 1:
                    q = (ids[i, j - 1, k - 1], ids[i, j, k - 1], ids[i, j, k], ids[i, j - 1, k]); F.append(q if g else q[::-1])
                if (G[i, j + 1, k] < 0) != g and j < ny - 1:
                    q = (ids[i - 1, j, k - 1], ids[i - 1, j, k], ids[i, j, k], ids[i, j, k - 1]); F.append(q if g else q[::-1])
                if (G[i, j, k + 1] < 0) != g and k < nz - 1:
                    q = (ids[i - 1, j - 1, k], ids[i, j - 1, k], ids[i, j, k], ids[i - 1, j, k]); F.append(q if g else q[::-1])
    return V, F
def grad(f, V, e=.003):
    x, y, z = V.T; g = np.stack([f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)], 1) / (2 * e); return g
def unit(g): return g / np.maximum(np.linalg.norm(g, axis=-1, keepdims=True), 1e-12)
def pull(f, V, n=3, only=None):
    for _ in range(n): d = f(*V.T); g = grad(f, V); V = V - np.clip(d / np.maximum((g * g).sum(1), 1e-2), -.03, .03)[:, None] * g
    return V

class Shell:
    """Triangles V (positions), N (normals), F (corner indices), m (material), p (part). `f` is what it lies on."""
    def __init__(s, f=None, lo=None, hi=None, h=.025, half=True):
        s.f = f
        if f is None: return
        lo = A(lo, float); hi = A(hi, float); lo = lo - h * 2.31; hi = hi + h * 2.31
        if half: lo[0] = -h * 2.5
        n = np.ceil((hi - lo) / h).astype(int) + 1; X, Y, Z = [lo[k] + np.arange(n[k]) * h for k in range(3)]; G = np.empty(tuple(n))
        for i in range(0, n[0], 8): a, b, c = np.meshgrid(X[i:i + 8], Y, Z, indexing='ij'); G[i:i + 8] = f(a, b, c)
        V, Q = _nets(G, h, *lo); V = A(V); Q = A(Q, np.int64); V = pull(f, V)
        d = lambda a, b: np.linalg.norm(V[Q[:, a]] - V[Q[:, b]], axis=1); alt = d(0, 2) > d(1, 3)
        s.F = np.concatenate([np.where(alt[:, None], Q[:, [0, 1, 3]], Q[:, [0, 1, 2]]), np.where(alt[:, None], Q[:, [1, 2, 3]], Q[:, [0, 2, 3]])]); s.V = V; s.N = unit(grad(f, V))
        s.m = np.zeros(len(s.F), np.int32); s.p = np.zeros(len(s.F), np.int32); s.lock = np.zeros(len(V), bool)
        if half: s.cut(lambda x, y, z: x); s.keep(s.mid[:, 0] > 0); on = np.abs(s.V[:, 0]) < 2e-3; s.V[on, 0] = 0; s.N[on, 0] = 0; s.N = unit(s.N); s.lock |= on
        s.tidy()
    @property
    def mid(s): return s.V[s.F].mean(1)
    @property
    def fn(s): P = s.V[s.F]; return unit(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]))
    def keep(s, w): s.F, s.m, s.p = s.F[w], s.m[w], s.p[w]
    def tidy(s):
        P = s.V[s.F]; s.keep(np.linalg.norm(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]), axis=1) > 1e-9)
        u, inv = np.unique(s.F, return_inverse=True); s.V, s.N, s.lock = s.V[u], s.N[u], s.lock[u]; s.F = inv.reshape(-1, 3); return s
    def edges(s, faces=None):
        F = s.F if faces is None else s.F[faces]; return np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    def cut(s, g, where=None, snap=.14):
        """Splits triangles along g(x, y, z) = 0. where = mask over faces: only lines that run through these."""
        w = np.ones(len(s.F), bool) if where is None else where
        if not w.any(): return s
        use = np.zeros(len(s.V), bool); use[s.F[w]] = True; d = np.full(len(s.V), 1.); iu = np.nonzero(use)[0]; d[iu] = g(*s.V[iu].T); d[np.abs(d) < 1e-6] = 0
        E = np.unique(np.sort(s.edges(w), 1), axis=0)
        for again in (1, 0):
            a, b = E.T; x = d[a] * d[b] < 0; a, b = a[x], b[x]
            if not len(a): return s
            pa, pb = s.V[a], s.V[b]; ta, tb = np.zeros(len(a)), np.ones(len(a)); da, db = d[a], d[b]
            for _ in range(5): # bracketed secant: g may be curved between the ends
                t = ta + (tb - ta) * np.clip(da / (da - db), .05, .95); v = g(*(pa + (pb - pa) * t[:, None]).T); l = v * da > 0; ta, da = np.where(l, t, ta), np.where(l, v, da); tb, db = np.where(l, tb, t), np.where(l, db, v)
            t = ta + (tb - ta) * np.clip(da / np.where(np.abs(da - db) < 1e-12, 1, da - db), 0, 1)
            if not again: break
            for end, near in ((a, t < snap), (b, t > 1 - snap)): # a vertex almost on the line is moved onto it
                q = near & ~s.lock[end]
                if q.any(): i, k = np.unique(end[q], return_index=True); s.V[i] = (pa + (pb - pa) * t[:, None])[q][k]; d[i] = 0; s.lock[i] = True; s.renew(i)
        P = s.V[a] + (s.V[b] - s.V[a]) * t[:, None]; n0 = len(s.V); s.V = np.concatenate([s.V, P]); s.N = np.concatenate([s.N, unit(s.N[a] + (s.N[b] - s.N[a]) * t[:, None])]); s.lock = np.concatenate([s.lock, np.ones(len(P), bool)]); s.lock[d_zero(d, n0)] = True
        if s.f is not None: s.renew(np.arange(n0, len(s.V)))
        key = lambda e: e.min(1).astype(np.int64) * (n0 + 1) + e.max(1); ek = key(np.stack([a, b], 1)); o = np.argsort(ek); ek = ek[o]; F = s.F; nv = np.full((len(F), 3), -1, np.int64)
        for i in range(3): k = key(F[:, [i, (i + 1) % 3]]); j = np.minimum(np.searchsorted(ek, k), len(ek) - 1); nv[:, i] = np.where(ek[j] == k, n0 + o[j], -1)
        c = (nv >= 0).sum(1); out, src = [F[c == 0]], [np.nonzero(c == 0)[0]]
        for i in range(3):
            j, k = (i + 1) % 3, (i + 2) % 3
            q = np.nonzero((c == 1) & (nv[:, i] >= 0))[0]; out += [np.stack([F[q, i], nv[q, i], F[q, k]], 1), np.stack([nv[q, i], F[q, j], F[q, k]], 1)]; src += [q, q]
            q = np.nonzero((c == 2) & (nv[:, k] < 0))[0]; v0, v1, v2, e0, e1 = F[q, i], F[q, j], F[q, k], nv[q, i], nv[q, j] # both cuts meet at v1
            sh = np.linalg.norm(s.V[e0] - s.V[v2], axis=1) < np.linalg.norm(s.V[e1] - s.V[v0], axis=1); T = lambda a, b, c: np.stack([a, b, c], 1)
            out += [T(e0, v1, e1), np.where(sh[:, None], T(v0, e0, v2), T(v0, e0, e1)), np.where(sh[:, None], T(e0, e1, v2), T(v0, e1, v2))]; src += [q, q, q]
        q = np.nonzero(c == 3)[0]
        if len(q): out += [np.stack([F[q, 0], nv[q, 0], nv[q, 2]], 1), np.stack([F[q, 1], nv[q, 1], nv[q, 0]], 1), np.stack([F[q, 2], nv[q, 2], nv[q, 1]], 1), nv[q]]; src += [q] * 4
        k = np.concatenate(src); s.F = np.concatenate(out); s.m = s.m[k]; s.p = s.p[k]; s.mask = None if where is None else where[k]; return s
    def renew(s, i):
        if s.f is not None and len(i): g = grad(s.f, s.V[i]); s.N[i] = unit(g)
    def region(s, g, where=None, m=None, p=None):
        """Cuts along g = 0 and returns the mask of the faces inside (g < 0), given a material and part if named."""
        fn = where if where is not None else (lambda c, n: np.ones(len(c), bool)); s.cut(g, fn(s.mid, s.fn)); c = s.mid; r = fn(c, s.fn); r[r] = g(*c[r].T) < 0
        if m is not None: s.m[r] = m
        if p is not None: s.p[r] = p
        return r
    def gap(s, g, w=.005, where=None, m=None):
        """A line w wide along g = 0."""
        fn = where if where is not None else (lambda c, n: np.ones(len(c), bool))
        for q in (-w / 2, w / 2): s.cut(lambda x, y, z: g(x, y, z) - q, fn(s.mid, s.fn), snap=.05)
        c = s.mid; r = fn(c, s.fn); r[r] = np.abs(g(*c[r].T)) < w / 2; s.m[r] = m; return r
    def border(s, r):
        """Directed boundary edges of a set of faces, region on the left. Edges on the mirror plane do not count."""
        e = s.edges(r); k = e[:, 0] * (len(s.V) + 1) + e[:, 1]; b = e[:, 1] * (len(s.V) + 1) + e[:, 0]; e = e[~np.isin(k, b)]; return e[~((s.V[e] [:, :, 0] < 1e-5).all(1))]
    def sink(s, r, push, rim, part=None):
        """Pushes the faces r in by push(V, N) -> vectors and closes the step with walls of material rim. Returns the walls as a Soup."""
        i, inv = np.unique(s.F[r], return_inverse=True); e = s.border(r); at = np.full(len(s.V), -1, np.int64); n0 = len(s.V); at[i] = n0 + np.arange(len(i)); V2 = s.V[i] + push(s.V[i], s.N[i])
        s.V = np.concatenate([s.V, V2]); s.N = np.concatenate([s.N, s.N[i]]); s.lock = np.concatenate([s.lock, np.ones(len(i), bool)]); s.F[r] = at[s.F[r]]
        a, b = e.T; T = np.concatenate([np.stack([a, b, at[b]], 1), np.stack([a, at[b], at[a]], 1)]); return soup(s.V[T], rim, part=0 if part is None else part, sharp=50)
    def out(s, r=None):
        r = np.ones(len(s.F), bool) if r is None else r; F = s.F[r]; return Soup(s.V[F], s.N[F], s.m[r], s.p[r])
def d_zero(d, n): return np.nonzero(d[:n] == 0)[0]

# ───────────── triangles without neighbours ─────────────
class Soup:
    """P, N: (n, 3, 3). m, p: material and part per triangle. uv (n, 3, 2), e (n, 3) = one free number per corner."""
    def __init__(s, P, N, m, p=0, uv=None, e=None):
        n = len(P); s.P = A(P, float).reshape(n, 3, 3); s.N = A(N, float).reshape(n, 3, 3); s.m = np.broadcast_to(A(m, np.int32), n).copy(); s.p = np.broadcast_to(A(p, np.int32), n).copy()
        s.uv = np.zeros((n, 3, 2)) if uv is None else A(uv, float).reshape(n, 3, 2).copy(); s.e = np.zeros((n, 3)) if e is None else np.broadcast_to(A(e, float), (n, 3)).copy()
    def __add__(s, o): return join([s, o])
    def tf(s, M=None, t=(0, 0, 0)):
        M = np.eye(3) if M is None else A(M, float); P = s.P @ M.T + A(t, float); N = unit(s.N @ np.linalg.inv(M)); r = Soup(P, N, s.m, s.p, s.uv, s.e)
        if np.linalg.det(M) < 0: r.P, r.N, r.uv, r.e = r.P[:, ::-1], r.N[:, ::-1], r.uv[:, ::-1], r.e[:, ::-1]
        return r
    def at(s, x, y, z): return s.tf(t=(x, y, z))
    def rot(s, ax, deg): return s.tf(rotm(ax, deg))
    def scale(s, x, y=None, z=None): y = x if y is None else y; z = x if z is None else z; return s.tf(np.diag([x, y, z]))
    def mirror(s): return s.scale(-1, 1, 1)
    def both(s, swap=None): """The part and its mirror image; swap: {part right: part left}."""; o = s.mirror(); o.p = remap(o.p, swap); return s + o
    def part(s, p): s.p[:] = p; return s
    def mat(s, m): s.m[:] = m; return s
    def warp(s, fn): P = s.P.reshape(-1, 3); s.P = np.stack(fn(*P.T), 1).reshape(-1, 3, 3); return s.shade()
    def shade(s, sharp=40): s.N = smooth(s.P, sharp); return s
    def flip(s): return Soup(s.P[:, ::-1], -s.N[:, ::-1], s.m, s.p, s.uv[:, ::-1], s.e[:, ::-1])
    def only(s, w): return Soup(s.P[w], s.N[w], s.m[w], s.p[w], s.uv[w], s.e[w])
    def __len__(s): return len(s.P)
def remap(p, swap): 
    if not swap: return p.copy()
    q = p.copy()
    for a, b in swap.items(): q[p == a] = b
    return q
def join(L): L = [x for x in L if x is not None and len(x)]; return Soup(*[np.concatenate([getattr(x, k) for x in L]) for k in ('P', 'N', 'm', 'p', 'uv', 'e')]) if L else Soup(np.zeros((0, 3, 3)), np.zeros((0, 3, 3)), np.zeros(0, int))
def rotm(ax, deg): a = math.radians(deg); c, s = math.cos(a), math.sin(a); return A({'x': [[1, 0, 0], [0, c, -s], [0, s, c]], 'y': [[c, 0, s], [0, 1, 0], [-s, 0, c]], 'z': [[c, -s, 0], [s, c, 0], [0, 0, 1]]}[ax])
def smooth(P, sharp=40):
    """Corner normals: area-weighted over the neighbours within `sharp` degrees."""
    n = len(P); cr = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); fu = unit(cr); key = np.round(P.reshape(-1, 3) * 20000).astype(np.int64); _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.reshape(-1)
    return _smooth(cr, fu, inv, np.argsort(inv, kind='stable'), math.cos(math.radians(sharp))).reshape(n, 3, 3)
@njit(cache=True)
def _smooth(cr, fu, inv, order, lim):
    n = len(inv); out = np.empty((n, 3)); i = 0
    while i < n:
        j = i
        while j < n and inv[order[j]] == inv[order[i]]: j += 1
        for a in range(i, j):
            f = order[a] // 3; x = y = z = 0.
            for b in range(i, j):
                g = order[b] // 3
                if fu[f, 0] * fu[g, 0] + fu[f, 1] * fu[g, 1] + fu[f, 2] * fu[g, 2] >= lim: x += cr[g, 0]; y += cr[g, 1]; z += cr[g, 2]
            l = math.sqrt(x * x + y * y + z * z)
            if l < 1e-14: x, y, z, l = fu[f, 0], fu[f, 1], fu[f, 2], 1.
            out[order[a], 0] = x / l; out[order[a], 1] = y / l; out[order[a], 2] = z / l
        i = j
    return out
def soup(P, m, part=0, sharp=40, uv=None, e=None): P = A(P, float).reshape(-1, 3, 3); ok = np.linalg.norm(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]), axis=1) > 1e-10; P = P[ok]; return Soup(P, smooth(P, sharp), m if np.isscalar(m) else A(m)[ok], part, None if uv is None else A(uv).reshape(-1, 3, 2)[ok], None if e is None else A(e).reshape(-1, 3)[ok])
def quads(Q, m, part=0, sharp=40, uv=None):
    Q = A(Q, float).reshape(-1, 4, 3); T = np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]]); mm = m if np.isscalar(m) else np.concatenate([m, m]); U = None if uv is None else np.concatenate([A(uv).reshape(-1, 4, 2)[:, [0, 1, 2]], A(uv).reshape(-1, 4, 2)[:, [0, 2, 3]]]); return soup(T, mm, part, sharp, U)
def sheet(G, m, part=0, sharp=40, closed=(False, False), flip=False, uv=False):
    """Grid of points G[i, j, 3] -> quads; m may be an array per row strip i. uv: 0..1 over the grid."""
    G = A(G, float); n, k = G.shape[:2]; I = np.arange(n if closed[0] else n - 1); J = np.arange(k if closed[1] else k - 1); i, j = [a.ravel() for a in np.meshgrid(I, J, indexing='ij')]; i2, j2 = (i + 1) % n, (j + 1) % k
    Q = np.stack([G[i, j], G[i2, j], G[i2, j2], G[i, j2]], 1); U = np.stack([np.stack([j / (k - 1), i / (n - 1)], 1), np.stack([j / (k - 1), (i + 1) / (n - 1)], 1), np.stack([(j + 1) / (k - 1), (i + 1) / (n - 1)], 1), np.stack([(j + 1) / (k - 1), i / (n - 1)], 1)], 1) if uv else None
    mm = m if np.isscalar(m) else A(m)[i]; r = quads(Q, mm, part, sharp, U); return r.flip() if flip else r

# ───────────── turned, bent, boxed ─────────────
AXES = {'x': ((0, 0, 1), (0, 1, 0), (1, 0, 0)), 'y': ((1, 0, 0), (0, 0, -1), (0, 1, 0)), 'z': ((1, 0, 0), (0, 1, 0), (0, 0, 1))}
def lathe(prof, n, m, axis='x', arc=(0, 360), sharp=40, part=0, phase=0., uv=False):
    """prof: [(radius, height along axis)], outside on the left when walking along it with the axis up... seen from outside it faces out when height grows."""
    full = abs(arc[1] - arc[0]) >= 359.9; k = n if full else n + 1; a = np.radians(arc[0] + (arc[1] - arc[0]) * np.arange(k) / n) + phase; r, h = A(prof, float).T; U, W, X = [A(q, float) for q in AXES[axis]]
    G = (r[:, None] * np.cos(a))[..., None] * U + (r[:, None] * np.sin(a))[..., None] * W + h[:, None, None] * X; hand = np.dot(np.cross(U, W), X) > 0; return sheet(G, m if np.isscalar(m) else A(m), part, sharp, (False, full), flip=hand, uv=uv)
def disc(r, n, m, axis='x', h=0., part=0): return lathe([(1e-5, h), (r, h)], n, m, axis, part=part)
def cyl(r, l, n, m, axis='x', bev=0., r2=None, part=0):
    r2 = r if r2 is None else r2; h = l / 2; p = [(1e-5, -h), (r - bev, -h), (r, -h + bev), (r2, h - bev), (r2 - bev, h), (1e-5, h)] if bev else [(1e-5, -h), (r, -h), (r2, h), (1e-5, h)]; return lathe(p, n, m, axis, part=part)
def tube(path, r, n, m, part=0, cap=True, up=(0, 1, 0), sx=1., close=False):
    """An n-gon swept along a line of points; r may be a list; sx flattens it sideways."""
    P = A(path, float); k = len(P); r = np.broadcast_to(A(r, float), k); u = A(up, float); R = []
    for i in range(k):
        t = unit((P[(i + 1) % k] - P[i - 1]) if close else P[min(i + 1, k - 1)] - P[max(i - 1, 0)]); s = np.cross(t, u); l = np.linalg.norm(s); s = s / l if l > 1e-3 else unit(np.cross(t, [.3, .2, .9])); u = np.cross(s, t); a = 2 * np.pi * (np.arange(n) + .5) / n
        R.append(P[i] + (np.cos(a)[:, None] * s * sx + np.sin(a)[:, None] * u) * r[i])
    S = sheet(R, m, part, 60, (close, True), flip=False)
    if cap and not close: S = join([S, fan(R[0], m, part), fan(R[-1][::-1], m, part)])
    return S
def fan(P, m, part=0): P = A(P, float); n = len(P); return soup([[P[0], P[i], P[i + 1]] for i in range(1, n - 1)], m, part)
def rbox(size, r, m, part=0, at=(0, 0, 0), taper=None):
    """Box with rounded edges that catch the light: chamfers whose normals belong to the faces they join. 44 triangles."""
    h = A(size, float) / 2; r = min(r, h.min() * .98); T, N = [], []
    def corner(sx, sy, sz, ax): v = A([sx, sy, sz]) * (h - r); v[ax] = A([sx, sy, sz])[ax] * h[ax]; n = np.zeros(3); n[ax] = [sx, sy, sz][ax]; return v, n
    def poly(c):
        P = [q[0] for q in c]; M = [q[1] for q in c]; nn = np.cross(P[1] - P[0], P[2] - P[0])
        if nn @ sum(M) < 0: P, M = P[::-1], M[::-1]
        for i in range(1, len(P) - 1): T.append([P[0], P[i], P[i + 1]]); N.append([M[0], M[i], M[i + 1]])
    for ax in range(3):
        u, w = [k for k in range(3) if k != ax]
        for s in (1, -1):
            c = []
            for a, b in ((1, 1), (-1, 1), (-1, -1), (1, -1)): v = [0, 0, 0]; v[ax] = s; v[u] = a; v[w] = b; c.append(corner(*v, ax))
            poly(c)
        for a in (1, -1): # edges along ax
            for b in (1, -1):
                v0 = [0, 0, 0]; v0[u] = a; v0[w] = b; v1 = list(v0); v0[ax] = 1; v1[ax] = -1; poly([corner(*v0, u), corner(*v0, w), corner(*v1, w), corner(*v1, u)])
    for a in (1, -1):
        for b in (1, -1):
            for c in (1, -1): poly([corner(a, b, c, 0), corner(a, b, c, 1), corner(a, b, c, 2)])
    P = A(T); q = Soup(P, unit(A(N)), m, part)
    if taper: q.P = np.stack(taper(*q.P.reshape(-1, 3).T), 1).reshape(-1, 3, 3)
    return q.at(*at)
def ears(P):
    """Triangulates a simple polygon (n, 2), counter-clockwise."""
    P = A(P, float); I = list(range(len(P))); out = []; cr = lambda a, b, c: (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); guard = 0
    while len(I) > 3 and guard < 4000:
        guard += 1; best = None
        for k in range(len(I)):
            a, b, c = I[k - 1], I[k], I[(k + 1) % len(I)]; q = cr(P[a], P[b], P[c])
            if q <= 1e-12: continue
            if any(cr(P[a], P[b], P[o]) > -1e-12 and cr(P[b], P[c], P[o]) > -1e-12 and cr(P[c], P[a], P[o]) > -1e-12 for o in I if o not in (a, b, c)): continue
            l = max(np.linalg.norm(P[a] - P[c]), 1e-9); s = q / l
            if best is None or s > best[0]: best = (s, k, (a, b, c))
            if len(I) > 60: break
        if best is None: I.pop(int(np.argmin([abs(cr(P[I[k - 1]], P[I[k]], P[I[(k + 1) % len(I)]])) for k in range(len(I))]))); continue
        out.append(best[2]); I.pop(best[1])
    if len(I) == 3: out.append(tuple(I))
    return out
def plate(P, axis, a, b, m, part=0, bev=0., sharp=40, uv=None, back=True):
    """Flat outline P (2D, see outline()) standing between a and b along axis. axis 'x': (z, y); 'y': (x, z); 'z': (x, y). uv = (u0, v0, u1, v1) maps the outline's box onto the atlas."""
    P = A(P, float); n = len(P); area = (P[:, 0] * np.roll(P[:, 1], -1) - np.roll(P[:, 0], -1) * P[:, 1]).sum()
    if area < 0: P = P[::-1]
    f = {'x': lambda p, h: np.stack([np.full(len(p), h), p[:, 1], p[:, 0]], 1), 'y': lambda p, h: np.stack([p[:, 0], np.full(len(p), h), p[:, 1]], 1), 'z': lambda p, h: np.stack([p[:, 0], p[:, 1], np.full(len(p), h)], 1)}[axis]
    T = A(ears(P)); lo, hi = P.min(0), P.max(0); U = (P - lo) / np.maximum(hi - lo, 1e-9)
    def cap(h, up, q): 
        t = f(q, h)[T]; r = soup(t, m, part, sharp); want = {'x': 0, 'y': 1, 'z': 2}[axis]
        if len(r) and (r.N[..., want].mean() > 0) != up: r = r.flip()
        if uv is not None: w = f(q, h); k = [0, 1, 2]; k.remove(want); a2, b2 = (2, 1) if axis == 'x' else k; r.uv = np.stack([uv[0] + (uv[2] - uv[0]) * (r.P[..., a2] - lo[0]) / (hi[0] - lo[0]), uv[1] + (uv[3] - uv[1]) * (r.P[..., b2] - lo[1]) / (hi[1] - lo[1])], -1)
        return r
    if b < a: a, b = b, a
    if bev: d = np.roll(P, -1, 0) - np.roll(P, 1, 0); nn = unit(np.stack([d[:, 1], -d[:, 0]], 1)); I = P - nn * bev; rings = [f(I, a), f(P, a + bev), f(P, b - bev), f(I, b)]
    else: I = P; rings = [f(P, a), f(P, b)]
    S = [cap(b, True, I)] + ([cap(a, False, I)] if back else []); W = sheet(rings, m, part, sharp, (False, True)); c = P.mean(0); mid = W.P.mean(1) - f(c[None], (a + b) / 2)
    if (W.N.mean(1) * mid).sum() < 0: W = W.flip()
    return join(S + [W])
def blob(f, lo, hi, h, m, part=0, half=False): q = Shell(f, lo, hi, h, half); q.m[:] = m; q.p[:] = part; return q.out()
