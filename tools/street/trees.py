"""Trees. A crown is a cloud of points that wants light; branches grow towards it (space colonisation, Runions et al. 2007), their thickness follows from
what they carry. Leaf clusters sit on the thin ends as cards. Three steps: near (3,000 to 4,000 triangles), far (about 600), and a picture from 8 x 4 sides."""
import math, random
import numpy as np
from numba import njit
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter, map_coordinates
from geo import *
from leaves import place, CELL
from raster import draw, bleed

BARK = dict(plane=M((.5, .5, .5), .85, 0, 'barkA'), rough=M((.46, .45, .44), .92, 0, 'barkB'), smooth=M((.40, .36, .35), .7, 0, 'barkB'), pine=M((.52, .42, .34), .95, 0, 'barkB'), palm=M((.5, .5, .5), .9, 0, 'palm'))
SPECIES = ['plane', 'maple', 'lime', 'young', 'conifer', 'fanpalm', 'datepalm', 'cherry']                  # order = row of the impostor atlas
FRAME, AZ, EL = 64, 8, (0., 24., 50., 80.)

def grow(rnd, trunk, attract, step=.24, reach=1.7, kill=.46, lift=.12, rounds=130):
    """trunk: points of the stem. Returns points and parents."""
    P = [np.array(p, float) for p in trunk]; par = [-1] + list(range(len(trunk) - 1)); A = attract.copy(); seen = {}
    for _ in range(rounds):
        if not len(A): break
        N = np.array(P); d, i = cKDTree(N).query(A); near = d < (reach if _ > 14 else 99); pull = {}
        for a, j in zip(A[near], i[near]): v = a - N[j]; pull.setdefault(j, []).append(v / max(np.linalg.norm(v), 1e-6))
        new = 0
        for j, v in pull.items():
            q = np.mean(v, 0) + [0, lift, 0] + rnd.normal(size=3) * .10; q /= max(np.linalg.norm(q), 1e-6)
            if par[j] >= 0: b = N[j] - N[par[j]]; q = q + .45 * b / max(np.linalg.norm(b), 1e-6); q /= np.linalg.norm(q)
            p = N[j] + q * step; key = tuple(np.round(p / (step * .55)).astype(int))
            if key in seen: continue
            seen[key] = 1; P.append(p); par.append(j); new += 1
        if not new: break
        A = A[cKDTree(np.array(P)).query(A)[0] > kill]
    return np.array(P), np.array(par)
def radii(P, par, base, tip=.0055, e=2.35):
    n = len(P); s = np.zeros(n); kids = np.zeros(n, int)
    for i in range(n - 1, 0, -1): s[i] = s[i] if kids[i] else tip ** e; s[par[i]] += s[i]; kids[par[i]] += 1
    r = s ** (1 / e); k = math.log(base / tip) / math.log(r[1] / tip); return tip * (r / tip) ** k
def chains(P, par, r):
    """Every branch from where it leaves its parent to its tip."""
    kids = [[] for _ in P]
    for i in range(1, len(P)): kids[par[i]].append(i)
    out, todo = [], [(0, None)]
    while todo:
        i, frm = todo.pop(); c = ([frm] if frm is not None else []) + [i]
        while kids[i]:
            k = sorted(kids[i], key=lambda q: -r[q]); todo += [(q, i) for q in k[1:]]; i = k[0]; c.append(i)
        out.append(c)
    return out
def slim(Q, R, tol):
    """Douglas-Peucker on a branch."""
    keep = {0, len(Q) - 1}; st = [(0, len(Q) - 1)]
    while st:
        a, b = st.pop()
        if b - a < 2: continue
        d = Q[b] - Q[a]; l = max(np.linalg.norm(d), 1e-6); t = np.clip(((Q[a + 1:b] - Q[a]) @ d) / l / l, 0, 1); e = np.linalg.norm(Q[a + 1:b] - Q[a] - t[:, None] * d, axis=1) + np.abs(R[a + 1:b] - R[a] - t * (R[b] - R[a])); i = int(e.argmax())
        if e[i] > tol: keep.add(a + 1 + i); st += [(a, a + 1 + i), (a + 1 + i, b)]
    k = sorted(keep); return Q[k], R[k]
def wood(m, P, par, r, mat, thin, tol, sides, H):
    n = 0
    for c in chains(P, par, r):
        Q, R_ = P[c].copy(), r[c].copy()
        if c[0] != 0: R_[0] = min(R_[0], R_[1] * 1.25)
        k = R_ >= thin
        if not k[1:].any(): continue
        last = len(R_) if k[-1] else int(np.argmin(k[1:])) + 1 + (1 if thin > .012 else 0); Q, R_ = Q[:max(last, 2)], R_[:max(last, 2)]; root = c[0] == 0
        if root and not LOD: R_[-1] = max(R_[-1], thin)
        Q, R_ = slim(Q, R_, tol * max(.5, R_.max() * 9)); big = R_.max(); s = sides(big); p = tube(Q, R_, s, mat, cap=False, tile=.5 if big < .12 else 1.); n += 1
        if root and not LOD:                                             # the foot: roots spread out into the soil
            def foot(V):
                a = np.arctan2(V[:, 2], V[:, 0]); f = np.exp(-np.maximum(V[:, 1], 0) / .16); g = 1 + f * (.55 + .30 * np.cos(a * 5 + 1.3) + .18 * np.cos(a * 3 + .4)); return np.stack([V[:, 0] * g, V[:, 1], V[:, 2] * g], 1)
            p.P = foot(p.P.reshape(-1, 3)).reshape(-1, 3, 3); p.N = normals(p.P, 80)
        m.add(p.sway(lambda V: np.clip(V[:, 1] / H, 0, 1) ** 1.6 * .5))
    return n

@njit(cache=True)
def _sky(D, lo, h, C, dirs, k):
    """Share of the sky each point sees through the leaves."""
    out = np.zeros(len(C)); X, Y, Z = D.shape
    for i in range(len(C)):
        t = 0.; w = 0.
        for d in dirs:
            s = 0.; q = .5 * h
            while q < 7:
                x = int((C[i, 0] + d[0] * q - lo[0]) / h); y = int((C[i, 1] + d[1] * q - lo[1]) / h); z = int((C[i, 2] + d[2] * q - lo[2]) / h)
                if x < 0 or y < 0 or z < 0 or x >= X or y >= Y or z >= Z: break
                s += D[x, y, z]; q += h
            a = .25 + max(d[1], 0.); t += a * math.exp(-s * h * k); w += a
        out[i] = t / w
    return out
def foliage(C, F, U, W, H, cells, rnd, k=.55, soft=.8, spill=.35):
    """C: centres, F: facing, U: up, W/H: half sizes. Adds shade and soft normals from the density of the crown itself."""
    h = .3; lo = C.min(0) - 1.6; n = np.ceil((C.max(0) + 1.6 - lo) / h).astype(int); D = np.zeros(n); i = ((C - lo) / h).astype(int); np.add.at(D, (i[:, 0], i[:, 1], i[:, 2]), 4 * W * H * .5 / h ** 3); D = gaussian_filter(D, 1.1)
    q = np.arange(48) + .5; y = 1 - 2 * q / 48; ph = q * 2.399963; dirs = np.stack([np.sqrt(1 - y * y) * np.cos(ph), y, np.sqrt(1 - y * y) * np.sin(ph)], 1); ao = _sky(D, lo, h, C, dirs, k); ao = np.clip(.16 + .84 * (ao / np.percentile(ao, 97)), 0, 1)
    B = gaussian_filter(D, soft / h); g = np.stack(np.gradient(B), -1); co = ((C - lo) / h - .5).T; N = -np.stack([map_coordinates(g[..., a], co, order=1) for a in range(3)], 1); N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9); mid = C.mean(0) - [0, .5, 0]; O = C - mid; O /= np.linalg.norm(O, axis=1, keepdims=True); N = N * .6 + O * .5 + [0, spill * .5, 0]; N /= np.linalg.norm(N, axis=1, keepdims=True)
    U = U - F * (U * F).sum(1, keepdims=True); U /= np.maximum(np.linalg.norm(U, axis=1, keepdims=True), 1e-9); X = np.cross(U, F); top = np.percentile(_sky(D, lo, h, C, dirs, k), 97); return dict(C=C, X=X, U=U, W=W, H=H, cell=np.asarray(cells, int), ao=ao, N=N, sky=lambda Q: np.clip(.12 + .88 * _sky(D, lo, h, Q, dirs, k) / max(top, .3), 0, 1))
def corners(c):
    """The four corners, their places in the atlas (texels) and normals of every card: foot left, foot right, tip right, tip left."""
    s = [(-1, -1), (1, -1), (1, 1), (-1, 1)]; P = np.stack([c['C'] + a * c['W'][:, None] * c['X'] + b * c['H'][:, None] * c['U'] for a, b in s], 1); names = list(CELL); R_ = np.array([place(n) for n in names], float)[c['cell']]; U = np.stack([np.stack([R_[:, 0] + (a * .5 + .5) * R_[:, 2], R_[:, 1] + (.5 - b * .5) * R_[:, 3]], 1) for a, b in s], 1); return P, U
def thin_out(c, share, grow_, rnd):
    """Fewer, larger cards for the far version: evenly spread, the lit outside first."""
    n = len(c['C']); want = max(8, int(n * share)); o = [int(np.argmax(np.linalg.norm(c['C'] - c['C'].mean(0), axis=1)))]; d = np.full(n, 1e9)
    for _ in range(want - 1): d = np.minimum(d, np.linalg.norm(c['C'] - c['C'][o[-1]], axis=1)); o.append(int(np.argmax(d * (.55 + .45 * c['ao']))))
    o = np.array(o); mid = c['C'].mean(0); r = {k: (v[o].copy() if isinstance(v, np.ndarray) else v) for k, v in c.items()}; r['W'] *= grow_; r['H'] *= grow_; r['C'] = mid + (r['C'] - mid) * .90; r['ao'] = np.clip(r['ao'] * .96 + .03, 0, 1); return r

def broadleaf(name, seed, H, crown, trunk_r, bark, cells, cards, size, stem, lean=.10, dens=560, lift=.10, extra=None):
    """crown(n, rnd) -> points of light in the crown."""
    rnd = np.random.default_rng(seed); A = crown(dens, rnd); n = max(4, int(stem / .24)); wob = rnd.normal(size=2) * lean; tr = [(wob[0] * (t / n) ** 1.6 + .03 * math.sin(t * .9 + seed), stem * t / n, wob[1] * (t / n) ** 1.6 + .03 * math.cos(t * .8)) for t in range(n + 1)]; tr[0] = (0, -.06, 0); P, par = grow(rnd, tr, A, lift=lift); r = radii(P, par, trunk_r)
    ends = np.where((r < trunk_r * .16) & (np.arange(len(P)) > n + 2))[0]; pick = rnd.choice(ends, cards, replace=len(ends) < cards, p=(lambda w: w / w.sum())(.35 + (np.linalg.norm(P[ends] - P[ends].mean(0), axis=1)) ** 1.2)); d = P[pick] - P[par[pick]]; d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-6)
    out = P[pick] - P[ends].mean(0); out /= np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-6); U = d * .8 + out * .45 + rnd.normal(size=(cards, 3)) * .42; U[:, 1] += .10; U /= np.linalg.norm(U, axis=1, keepdims=True); F = out * .65 + rnd.normal(size=(cards, 3)) * .62 + [0, .45, 0]; F -= U * (F * U).sum(1, keepdims=True); F /= np.linalg.norm(F, axis=1, keepdims=True)
    s = size * rnd.uniform(.40, .60, cards); C = P[pick] + U * s[:, None] * .62; names = list(CELL); c = foliage(C, F, U, s, s, [names.index(cells[i]) for i in rnd.integers(0, len(cells), cards)], rnd); res = []
    for l in (0, 1):
        set_lod(l); m = Model(f'{name}@{l}'); wood(m, P, par, r, BARK[bark], *((.0105, .020, lambda b: 10 if b > .09 else 7 if b > .05 else 5 if b > .026 else 3) if not l else (.036, .11, lambda b: 6 if b > .09 else 3)), H)
        if extra: extra(m)
        m.cards = c if not l else thin_out(c, .165, 2.15, rnd); res.append(m)
    set_lod(0); return res
def set_lod(v): LOD.v = v
def blob(lumps, shell=.62):
    """Crown as a heap of ellipsoids (x, y, z, rx, ry, rz); most points near the surface."""
    L = np.array(lumps, float)
    def f(n, rnd):
        w = L[:, 3] * L[:, 4] * L[:, 5]; k = rnd.choice(len(L), n, p=w / w.sum()); d = rnd.normal(size=(n, 3)); d /= np.linalg.norm(d, axis=1, keepdims=True); return L[k, :3] + d * L[k, 3:] * (rnd.uniform(shell ** 3, 1, (n, 1)) ** (1 / 3))
    return f

STAKE = M('#a97f52', .8, 0, 'wood'); STRAP = M('#1c1c1d', .8)
def plane(v):
    L = [[(0, 6.4, 0, 2.3, 2.2, 2.3), (1.3, 5.1, .4, 1.5, 1.3, 1.5), (-1.2, 5.3, -.6, 1.5, 1.35, 1.5), (.1, 4.7, -1.4, 1.35, 1.1, 1.3), (-.4, 5.0, 1.4, 1.3, 1.1, 1.3)], [(-.2, 6.1, .1, 2.0, 2.5, 2.1), (1.2, 6.2, -.7, 1.4, 1.5, 1.4), (-1.3, 4.9, .7, 1.4, 1.1, 1.4), (.8, 4.7, 1.1, 1.4, 1.1, 1.3)]][v]
    return broadleaf(f'plane{v}', 21 + v, 8.8, blob(L), .165, 'plane', ['planeA', 'planeB'], 1240, .92, 2.75)
def maple(v): return broadleaf(f'maple{v}', 41 + v, 7.6, blob([(0, 5.0, 0, 2.35, 2.35, 2.35), (.9, 4.2, .8, 1.5, 1.2, 1.5), (-1.0, 4.3, -.6, 1.5, 1.3, 1.5)] if not v else [(0, 5.1, 0, 2.1, 2.5, 2.2), (1.0, 5.4, -.4, 1.4, 1.4, 1.3), (-.8, 4.0, .8, 1.5, 1.1, 1.4)]), .145, 'rough', ['limeB', 'limeB', 'planeB'], 1200, .90, 2.25)
def lime(): return broadleaf('lime0', 61, 9.4, blob([(0, 5.6, 0, 1.85, 2.9, 1.85), (0, 4.0, 0, 1.95, 1.4, 1.95), (.2, 7.6, 0, 1.0, 1.4, 1.0)]), .15, 'rough', ['limeA'], 1280, .84, 2.2, lift=.2)
def young():
    def stakes(m):
        for x in (-.42, .42): m.add(tube([(x, -.05, 0), (x * .96, 1.75, 0)], .032, seg(7, 4), STAKE))
        if not LOD: m.add(plank(.86, .07, .028, STAKE).at(0, 1.62, .035)); [m.add(tube([(x * .40, 1.50, .02), (0, 1.52, .055), (-x * .02, 1.50, -.05), (x * .40, 1.50, -.02)], .011, 4, STRAP)) for x in (-1, 1)]
    return broadleaf('young0', 81, 4.7, blob([(0, 3.35, 0, .90, 1.20, .90), (.1, 2.85, 0, 1.0, .62, .95), (-.05, 3.1, 0, .55, .95, .55)]), .042, 'smooth', ['limeB', 'small'], 470, .66, 1.75, lean=.04, dens=170, lift=.25, extra=stakes)
def cherry(): return broadleaf('cherry0', 101, 5.7, blob([(0, 4.0, 0, 2.6, 1.25, 2.5), (1.6, 3.7, .8, 1.5, .95, 1.4), (-1.6, 3.6, -.5, 1.5, .95, 1.5), (.2, 3.7, -1.7, 1.4, .95, 1.3), (-.4, 4.6, .9, 1.5, .9, 1.4)]), .15, 'smooth', ['blossom'], 1240, .88, 1.55, lean=.25)

def conifer(v):
    rnd = np.random.default_rng(121 + v); H = (11.2, 9.4)[v]; W = (2.35, 2.2)[v]; low = (.08, .20)[v]; C, F, U, S_, P, par, rr = [], [], [], [], [(0, -.06, 0)], [-1], [.17]; n = 26
    for i in range(1, n + 1): t = i / n; P.append((.05 * math.sin(t * 5 + v), H * .985 * t, .05 * math.cos(t * 4))); par.append(i - 1); rr.append(.165 * (1 - t) ** .9 + .012)
    turn = 0.
    for k in range(34):
        t = low + (.99 - low) * (k / 33) ** .95; y = H * t; L = W * (1 - t) ** .80 * rnd.uniform(.86, 1.12) + .18; turn += 2.4; m = 8 if t < .6 else 6 if t < .85 else 4
        for j in range(m):
            a = turn + j * 2 * math.pi / m + rnd.normal() * .16; l = L * rnd.uniform(.78, 1.10); down = -.20 - .24 * (1 - t) + .80 * max(0, t - .74); d = np.array([math.cos(a), down, math.sin(a)]); d /= np.linalg.norm(d); base = np.array([0, y + rnd.normal() * .06, 0]); near = min(int(t * n), n); P.append(tuple(base + d * l * .60)); par.append(near); rr.append(.012 + .010 * (1 - t)); sd = np.array([-d[2], 0, d[0]])
            for q, sz, out in ((.72, .56, 0.), (.40, .46, .5), (.40, .46, -.5), (.16, .40, 0.)) if l > 1.3 else ((.66, .56, 0.), (.26, .50, 0.)) if l > .7 else ((.52, .60, 0.),):
                h = max(l * sz * .62, .20); up = d + sd * out + np.array([0, .10, 0]); f = np.array([d[0] * .30, 1., d[2] * .30]) + rnd.normal(size=3) * .26; C.append(base + d * l * q + sd * out * l * .22); U.append(up); F.append(f); S_.append(h)
    C, F, U, S_ = np.array(C), np.array(F), np.array(U), np.array(S_); F /= np.linalg.norm(F, axis=1, keepdims=True); U /= np.linalg.norm(U, axis=1, keepdims=True); names = list(CELL); c = foliage(C, F, U, S_ * .92, S_, [names.index(('firA', 'firB')[i]) for i in rnd.integers(0, 2, len(C))], rnd, .8, .6, .5); c['N'] = c['N'] * .75 + F * .35; c['N'] /= np.linalg.norm(c['N'], axis=1, keepdims=True); res = []; P, par, rr = np.array(P), np.array(par), np.array(rr)
    for l in (0, 1):
        set_lod(l); m = Model(f'conifer{v}@{l}'); wood(m, P, par, rr, BARK['pine'], *((.004, .03, lambda b: 9 if b > .09 else 4) if not l else (.05, .1, lambda b: 5)), H); m.cards = c if not l else thin_out(c, .32, 1.62, rnd); res.append(m)
    set_lod(0); return res

def palm_trunk(m, path, rad, n): m.add(tube(path, rad, n, BARK['palm'], cap=False, tile=1.).sway(lambda V: np.clip(V[:, 1] / path[-1][1], 0, 1) ** 2 * .55))
def fanpalm():
    """Mexican fan palm: a thin mast with a round head and a skirt of dead fronds."""
    rnd = np.random.default_rng(141); H = 12.6; res = []; path = [(.42 * t ** 2, -.06 + (H + .06) * t, .10 * math.sin(t * 3)) for t in np.linspace(0, 1, 16)]; top = np.array(path[-1]); C, F, U, S_, ce = [], [], [], [], []; names = list(CELL)
    for i in range(46):
        a = i * 2.39996; el = math.radians(82 - 112 * (i / 45) ** .85) + rnd.normal() * .06; d = np.array([math.cos(a) * math.cos(el), math.sin(el), math.sin(a) * math.cos(el)]); s = rnd.uniform(.78, .95); side = np.cross(d, [0, 1, 0]); side /= max(np.linalg.norm(side), 1e-6); f = np.cross(side, d) + d * .25 + rnd.normal(size=3) * .16; C.append(top + d * (s * 1.02 + .10) + [0, .05, 0]); F.append(f); U.append(d); S_.append(s); ce.append(names.index('fan'))
    for i in range(38):
        a = i * 2.39996 + .5; k = i / 38; y = -.15 - 2.2 * k; o = np.array([math.cos(a), 0, math.sin(a)]); C.append(top + o * (.38 - .10 * k) + [0, y - .45, 0]); F.append(o + rnd.normal(size=3) * .12); U.append(np.array([-o[0] * .22, 1, -o[2] * .22])); S_.append(rnd.uniform(.62, .78)); ce.append(names.index('dead'))
    C, F, U, S_ = map(np.array, (C, F, U, S_)); F /= np.linalg.norm(F, axis=1, keepdims=True); U /= np.linalg.norm(U, axis=1, keepdims=True); c = foliage(C, F, U, S_, S_, ce, rnd, .35, .5, .4); c['N'] = c['N'] * .6 + F * .5; c['N'] /= np.linalg.norm(c['N'], axis=1, keepdims=True)
    for l in (0, 1):
        set_lod(l); m = Model(f'fanpalm0@{l}'); k = path if not l else path[::5]; palm_trunk(m, k, [(.15 + .16 * math.exp(-p[1] / .5) - .035 * p[1] / H) for p in k], seg(10, 5)); m.cards = c if not l else thin_out(c, .52, 1.30, rnd); res.append(m)
    set_lod(0); return res
def datepalm():
    """Canary date palm: a thick trunk and a fountain of feather fronds."""
    rnd = np.random.default_rng(161); H = 5.6; res = []; lay = M('#ffffff', .55, 0, 'leaf', kind=16); x0, y0, w, h = place('date')
    for l in (0, 1):
        set_lod(l); rnd = np.random.default_rng(161); m = Model(f'datepalm0@{l}'); path = [(.10 * t, -.06 + H * t, 0) for t in np.linspace(0, 1, seg(9, 3))]; palm_trunk(m, path, [.27 + .13 * math.exp(-p[1] / .4) + (.07 if p[1] > H * .9 else 0) for p in path], seg(12, 6)); top = np.array(path[-1])
        if not l: m.add(ico(.46, 1, BARK['palm']).scale(1, 1.0, 1).at(*top + [0, .12, 0]))
        N = seg(58, 26)
        for i in range(N):
            a = i * 2.39996 + rnd.normal() * .08; el = math.radians(80 - 100 * (i / (N - 1)) ** .9) + rnd.normal() * .05; L = rnd.uniform(3.3, 3.9) * (1. if i > 5 else .8); W = .54 * (1 if not l else 1.5); o = np.array([math.cos(a), 0, math.sin(a)]); sd = np.array([-o[2], 0, o[0]]); K = seg(6, 3); p = top + [0, .15, 0]; e = el; pts = []
            for j in range(K + 1): pts.append((p.copy(), e)); p = p + (o * math.cos(e) + np.array([0, 1, 0]) * math.sin(e)) * L / K; e -= math.radians(62 - 14 * (el > .6)) / K * (.6 + .8 * j / K)
            tw = rnd.normal() * .25
            def f(u, v):
                q = u * K; j = min(int(q), K - 1); g = q - j; c_ = pts[j][0] * (1 - g) + pts[j + 1][0] * g; ee = pts[j][1] * (1 - g) + pts[j + 1][1] * g; up = np.array([0, 1, 0]) * math.cos(ee) - o * math.sin(ee); s = v * 2 - 1; t = tw * u; return c_ + (sd * math.cos(t) + up * math.sin(t)) * s * W + up * (abs(s) * W * .42)          # leaflets rise to both sides: a flat V
            q = grid(f, K, 2 if not l else 1, lay, lambda u, v: ((x0 + u * w) / 2048 * 8, (y0 + h - v * h) / 1024 * 8)); mid = q.P - (top - [0, .8, 0]); nn = mid / np.linalg.norm(mid, axis=-1, keepdims=True); q.N = q.N * np.sign(q.N[..., 1:2] + 1e-6) * .45 + nn * .6; q.N /= np.linalg.norm(q.N, axis=-1, keepdims=True); q.sway(lambda V: np.clip(np.linalg.norm(V - top, axis=1) / 4, 0, 1)); m.add(q)
        res.append(m)
    set_lod(0); return res
def shrub(v):
    rnd = np.random.default_rng(181 + v); n = 95; d = rnd.normal(size=(n, 3)); d[:, 1] = np.abs(d[:, 1]) * .9 + .05; d /= np.linalg.norm(d, axis=1, keepdims=True); R_ = [(.62, .72, .58), (.80, .52, .74)][v]; C = d * R_ * rnd.uniform(.55, 1., (n, 1)) + [0, .10, 0]; return bushy(f'shrub{v}', C, d, .30, ['small'], rnd)
def hedge():
    """Two metres of clipped hedge along X, 0.95 m high."""
    rnd = np.random.default_rng(191); C, F = [], []
    for i in range(216):
        s = rnd.random(); x = rnd.uniform(-1, 1)
        if s < .38: C.append((x, .93, rnd.uniform(-.32, .32))); F.append((0, 1, 0))
        else: z = 1 if s < .69 else -1; C.append((x, rnd.uniform(.08, .92), z * .33)); F.append((0, .25, z))
    for i in range(28): x = 1 if i % 2 else -1; C.append((x * 1.0, .10 + .82 * (i // 2 + rnd.random()) / 14, rnd.uniform(-.27, .27))); F.append((x, .25, 0))          # where a path leads through, its end is no black door
    return bushy('hedge0', np.array(C), np.array(F, float), .26, ['small'], rnd, [box(1.96, .84, .56, M('#26381a', .95)).at(0, .44, 0), box(1.92, .10, .52, M('#54402c', 1.0)).at(0, .01, 0)]) # with the earth it stands in: it can be knocked over
def bushy(name, C, F, size, cells, rnd, core=None):
    n = len(C); F = F + rnd.normal(size=(n, 3)) * .38; F /= np.linalg.norm(F, axis=1, keepdims=True); U = rnd.normal(size=(n, 3)) * .5 + [0, 1, 0]; s = size * rnd.uniform(.8, 1.2, n); names = list(CELL); c = foliage(C, F, U, s, s, [names.index(cells[i]) for i in rnd.integers(0, len(cells), n)], rnd, .5, .4); c['ao'] = np.clip(c['ao'] * np.clip(.35 + C[:, 1] / .8, 0, 1), .1, 1); res = []
    for l in (0, 1):
        set_lod(l); m = Model(f'{name}@{l}'); [m.add(q) for q in core] if core is not None else m.add(ico(1, seg(1, 0), M('#1b2712', .95)).scale(.36, .36, .34).at(0, .34, 0)); m.cards = c if not l else thin_out(c, .30, 1.7, rnd); res.append(m)
    set_lod(0); return res

def rays(rnd, n, lo, hi, size, at=(0, 0, 0), wide=.5):
    """Sprays that leave one point in all directions between two elevations (degrees)."""
    a = np.arange(n) * 2.39996 + rnd.normal(size=n) * .25; e = np.radians(rnd.uniform(lo, hi, n)); d = np.stack([np.cos(a) * np.cos(e), np.sin(e), np.sin(a) * np.cos(e)], 1); side = np.stack([-np.sin(a), 0 * a, np.cos(a)], 1); H = size * rnd.uniform(.70, 1.15, n); F = np.cross(side, d); F *= np.where(F[:, 1:2] < 0, -1, 1); return np.asarray(at) + d * H[:, None] * 1.02, F + rnd.normal(size=(n, 3)) * .38, d, H * wide, H
def dry(name, rnd, sprays, cells, wood_=None, share=.34, big=1.5, soft=.4):
    """Plants of the desert: loose, you see the ground through them."""
    C, F, U, W, H = [np.concatenate(x) for x in zip(*sprays)]; n = len(C); names = list(CELL); norm = lambda v: v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9); F, U = norm(F), norm(U); c = foliage(C, F, U, W, H, [names.index(cells[i % len(cells)]) if isinstance(cells, list) else names.index(cells(i)) for i in range(n)], rnd, .45, soft); c['N'] = norm(c['N'] * .65 + F * .3 + [0, .3, 0]); c['ao'] = np.clip(c['ao'] * np.clip(.50 + .7 * C[:, 1] / C[:, 1].max(), 0, 1), .2, 1); res = []
    for l in (0, 1):
        set_lod(l); m = Model(f'{name}@{l}')
        if wood_: wood_(m)
        m.cards = c if not l else thin_out(c, share, big, rnd); res.append(m)
    set_lod(0); return res
def sage(v):
    """Grey, bitter, everywhere. Colour comes from the tint of each object."""
    rnd = np.random.default_rng(201 + v); T = rnd.uniform(0, 6.28, 5)
    def stems(m): [m.add(tube([(0, -.04, 0), (.09 * math.cos(a), .12, .09 * math.sin(a)), (.24 * math.cos(a), .30 - .08 * v, .24 * math.sin(a))], [.017, .012, .006], 3, BARK['smooth'], cap=False)) for a in T] if not LOD else None
    return dry(f'sage{v}', rnd, [rays(rnd, 38, 12, 80, .32), rays(rnd, 20, 35, 88, .24, (.08, .10, .05))] if not v else [rays(rnd, 30, 6, 48, .40), rays(rnd, 16, 30, 85, .25, (-.10, .05, .06))], ['firA', 'firB'], stems)
def tuft(): rnd = np.random.default_rng(211); return dry('tuft0', rnd, [rays(rnd, 14, 48, 88, .18, wide=.42)], ['firB'], share=.5, big=1.4)
def joshua():
    """The tree of the high desert: forks, a ball of spikes at every end, last year's leaves hanging under it."""
    rnd = np.random.default_rng(223); limbs, sprays, kinds = [], [], []
    def limb(p, d, L, r, deep):
        q = [p + d * L * t + np.array([0, .10 * L * t * t, 0]) for t in np.linspace(0, 1, 5)]; limbs.append((q, r)); e = q[-1] - q[-2]; e /= np.linalg.norm(e); side = np.cross(e, [.3, .2, .93]); side /= np.linalg.norm(side); up = np.cross(side, e)
        if deep < 2:                                                                             # the dead ones first
            n = 9; a = np.arange(n) * 2.4; o = np.cos(a)[:, None] * side + np.sin(a)[:, None] * up; t = rnd.uniform(.35, 1., n); h = rnd.uniform(.15, .20, n); sprays.append((np.array([p + (q[-1] - p) * x for x in t]) + o * (r + .05) - e * .12, o, e + o * -.35, h * .8, h)); kinds.extend(['dead'] * n)
        if not deep:
            n = 15; y = 1 - 1.35 * (np.arange(n) + .5) / n; a = np.arange(n) * 2.39996; o = (np.cos(a)[:, None] * side + np.sin(a)[:, None] * up) * np.sqrt(1 - y * y)[:, None] + e * y[:, None]; h = rnd.uniform(.19, .25, n); sprays.append((q[-1] + o * h[:, None] * .95, np.cross(o, np.cross(e + .3, o)) + rnd.normal(size=(n, 3)) * .3, o, h * .85, h)); kinds.extend(['fan', 'firA', 'fan'] * 5); return
        k = 2 + int(rnd.random() < .5); a0 = rnd.random() * 6.28
        for j in range(k): a = a0 + j * 2 * math.pi / k + rnd.normal() * .3; nd = e * .62 + (side * math.cos(a) + up * math.sin(a)) * .72 + np.array([0, .42, 0]); limb(q[-1], nd / np.linalg.norm(nd), L * rnd.uniform(.60, .82), r * .80, deep - 1)
    limb(np.array([0, -.08, 0.]), np.array([.06, .998, .03]), 1.75, .20, 3)
    return dry('joshua0', rnd, sprays, lambda i: kinds[i], lambda m: [m.add(tube([tuple(x) for x in (q if not LOD else q[::4])], [r * (1 - .18 * t) for t in np.linspace(0, 1, 5 if not LOD else 2)], seg(8, 4), BARK['palm'], cap=False)) for q, r in limbs], share=.34, big=1.45, soft=.5)

def extent(m):
    """Half width, half height and middle of the picture of a tree, trunk included."""
    s = m.soup() if m.parts else None; P = [s['P'].reshape(-1, 3)] if s else []
    if m.cards is not None: P.append(corners(m.cards)[0].reshape(-1, 3))
    P = np.concatenate(P); W = np.percentile(np.hypot(P[:, 0], P[:, 2]), 99.6) * 1.03; lo, hi = max(P[:, 1].min(), 0.), P[:, 1].max(); return float(W), float((hi - lo) / 2 * 1.02), float((hi + lo) / 2)
def impostor(m, atlas, barks):
    """8 directions x 4 heights of the near version, colour with the crown's own shade in it."""
    W, H, Y = extent(m); s = m.soup(); pal = np.array([p[:3] for p in PAL]); lay = np.array([p[5] for p in PAL]); P, C, U, tx = [], [], [], []; sol = lay[s['m']] != LEAF
    if sol.any(): q = s['P'][sol]; col = pal[s['m'][sol]] * np.array([barks.get(int(l), (.5, .5, .5)) for l in lay[s['m'][sol]]]) * 2; sh = np.clip(.30 + .5 * (1 - q[..., 1:2] / (2 * H)), 0, 1); P.append(q); C.append(col[:, None] * sh); U.append(np.zeros((len(q), 3, 2))); tx.append(np.zeros(len(q)))
    if (~sol).any(): q = s['P'][~sol]; P.append(q); C.append(np.full(q.shape, .80) * np.clip(.55 + .5 * s['N'][~sol][..., 1:2], .35, 1)); U.append(s['U'][~sol] / 8 * [2048, 1024]); tx.append(np.ones(len(q)))
    if m.cards is not None:
        # a crown seen from afar is light clusters and black gaps between them; averaged down to 64 pixels little of that is left, so it goes in with more contrast and the same mean
        q, u = corners(m.cards); ao, area = m.cards['ao'], np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 3] - q[:, 0]), axis=1); sh = (.10 + ao ** 1.7) * (.62 + .50 * np.clip(m.cards['N'][:, 1], -.4, 1)); seen = area * ao ** 2; sh = (sh * ((.30 + .70 * ao) @ seen) / (sh @ seen))[:, None, None]
        for t in ([0, 1, 2], [0, 2, 3]): P.append(q[:, t]); U.append(u[:, t]); C.append(np.broadcast_to(sh, (len(q), 3, 3))); tx.append(np.ones(len(q)))
    P, C, U, tx = [np.concatenate(x) for x in (P, C, U, tx)]; out = np.zeros((FRAME * 4, FRAME * AZ, 4), np.float32)
    for j, el in enumerate(EL):
        for i in range(AZ):
            a, e = 2 * math.pi * i / AZ, math.radians(el); V = np.array([math.sin(a) * math.cos(e), math.sin(e), math.cos(a) * math.cos(e)]); X = np.array([math.cos(a), 0, -math.sin(a)]); Up = np.cross(V, X); Q = P - [0, Y, 0]; he = H * math.cos(e) + W * math.sin(e); m_ = FRAME / 2 - 2; pix = np.stack([FRAME / 2 + Q @ X / W * m_, FRAME / 2 - Q @ Up / he * m_, Q @ V], -1)
            out[j * FRAME:(j + 1) * FRAME, i * FRAME:(i + 1) * FRAME] = bleed(draw(pix, C, (FRAME, FRAME), 5, U, tx, atlas).astype(np.float32))
    return out, (W, H, Y)

def all_trees(): return [*plane(0), *plane(1), *maple(0), *maple(1), *lime(), *young(), *conifer(0), *conifer(1), *fanpalm(), *datepalm(), *cherry(), *shrub(0), *shrub(1), *hedge(), *sage(0), *sage(1), *tuft(), *joshua()]
if __name__ == '__main__':
    import sys, time; from PIL import Image; from raster import srgb; from leaves import atlas
    t = time.time(); A = atlas(); T_ = all_trees(); print('trees %.1fs' % (time.time() - t)); near = {m.name[:-2]: m for m in T_ if m.name.endswith('@0')}; far = {m.name[:-2]: m for m in T_ if m.name.endswith('@1')}; tiles = []
    for k, m in near.items():
        n = [(len(x.soup()['P']) if x.parts else 0) + (2 * len(x.cards['C']) if x.cards is not None else 0) for x in (m, far[k])]; print(k, 'triangles', n, 'extent', [round(x, 2) for x in extent(m)])
    for k in ('plane0', 'plane1', 'maple0', 'lime0', 'young0', 'conifer0', 'fanpalm0', 'datepalm0', 'cherry0', 'shrub0', 'hedge0', 'sage0', 'sage1', 'tuft0', 'joshua0'):
        row = []
        for m in (near[k], far[k]):
            W, H, Y = extent(near[k]); s = m.soup() if m.parts else None; pal = np.array([p[:3] for p in PAL]); lay = np.array([p[5] for p in PAL]); sol = lay[s['m']] != LEAF if s else np.zeros(0, bool); P, C, U, tx = [], [], [], []; L = np.array([.5, .6, .62]); lit = lambda N: .35 + .75 * np.clip(N @ L, 0, 1)[..., None]
            if sol.any(): P.append(s['P'][sol]); C.append(np.broadcast_to(pal[s['m'][sol]][:, None] * .42, (sol.sum(), 3, 3)) * lit(s['N'][sol])); U.append(np.zeros((sol.sum(), 3, 2))); tx.append(np.zeros(sol.sum()))
            if s and (~sol).any(): P.append(s['P'][~sol]); C.append(np.ones((*s['P'][~sol].shape[:2], 3)) * lit(s['N'][~sol])); U.append(s['U'][~sol] / 8 * [2048, 1024]); tx.append(np.ones((~sol).sum()))
            if m.cards is not None:
                q, u = corners(m.cards); c = (m.cards['ao'][:, None] * lit(m.cards['N']))[:, None]
                for t_ in ([0, 1, 2], [0, 2, 3]): P.append(q[:, t_]); U.append(u[:, t_]); C.append(np.broadcast_to(c, (len(q), 3, 3)) * 1.); tx.append(np.ones(len(q)))
            P, C, U, tx = [np.concatenate(x) for x in (P, C, U, tx)]; px = 180 / max(W, H); im = draw(np.stack([200 + P[..., 0] * px, 200 - (P[..., 1] - Y) * px, P[..., 2]], -1), C, (400, 400), 2, U, tx, A); row.append(im)
        tiles.append(np.concatenate(row, 1))
    while len(tiles) % 3: tiles.append(np.zeros_like(tiles[0]))
    sheet = np.concatenate([np.concatenate(tiles[i:i + 3], 1) for i in range(0, len(tiles), 3)]); bg = np.array([.42, .52, .66]); Image.fromarray((srgb(sheet[..., :3] * 1.9 * sheet[..., 3:] + bg * (1 - sheet[..., 3:])) * 255).astype(np.uint8)).save(sys.argv[1]); print('%.1fs' % (time.time() - t))
