"""The ship: a 24 m booster, 1.4 m in radius, nose = -Z, origin in the middle; and the three pieces it breaks into (cut at CUTS, like src/sim/wreck.ts). Own design, own work.
Everything that lies on the hull takes its paint from the hull texture (paint.py) by angle and height; engines, pipes and torn insides carry their colour in the vertices."""
from kit import *
import random

R, TIP, NOSE, SKIRT, END = 1.4, -12., -6.4, 9.3, 12.; CUTS = (-2.9, 4.9); HULLZ = (-12., 9.6); USED = .9     # the hull fills this share of the texture's width, the bells the rest
FIN_Z, FIN_R, FINS = -4.9, 1.50, (45, 135, 225, 315); LEGS = (0, 90, 180, 270); RING, PIVOT = .90, 9.75; ENG = [(0., 0.)] + [(RING * math.cos(math.radians(30 + 60 * i)), RING * math.sin(math.radians(30 + 60 * i))) for i in range(6)]
HULL = M((1, 1, 1), .5, 0, 1); BELL = M((1, 1, 1), .4, 1, .5); STEEL = M('#a3a6a8', .38, 1); DSTEEL = M('#6a6c6f', .5, .8); TI = M('#a09b93', .46, .55); BLK = M('#17181a', .55); CU = M('#b06a42', .34, 1); PIPE = M('#c2c5c7', .26, 1); WHT = M((.70, .69, .66), .42); BOOT = M('#2a2826', .85); INNER = M('#5f4d40', .55, .8)
FOIL = M('#c79a4e', .3, 1); PRIMER = M('#7d8a58', .6); SKIN = M('#8d9093', .42, 1); FOAM = M('#b98d4a', .95); COPV = M('#141416', .35); YEL = M('#c79a16', .5); RED = M('#9c1c12', .5); SOOT = M('#15130f', .9)

def prof(z):
    """Hull radius: blunted ogive, straight tanks, a slight flare around the engines."""
    if z < NOSE: t = (z - TIP) / (NOSE - TIP); return R * max(0, 1 - (1 - t) ** 2.05) ** .62
    return R + .05 * min(1, max(0, (z - 6.9) / .35))
def at(z, a, h=0.): r = prof(z) + h; return (r * math.cos(a), r * math.sin(a), z)
def leg_w(t): return .50 + .72 * t ** 1.25 - .30 * max(0, t - .93) / .07
def leg_h(t): return .04 + .27 * min(1, t / .10) * (1 - .3 * max(0, t - .9) / .1)
LEG_Z = (3.5, 9.15)

def hull_uv(P, N=None):
    """Along the ship and around it, seam under the belly."""
    v = np.mod((np.arctan2(P[..., 1], P[..., 0]) + math.pi / 2) / (2 * math.pi), 1.); axis = np.hypot(P[..., 0], P[..., 1]) < 1e-4; w = v.max(1, keepdims=True) - np.where(axis, 9, v).min(1, keepdims=True) > .5; v = np.where(w & (v < .5) & ~axis, v + 1, v)
    v = np.where(axis, (v * ~axis).sum(1, keepdims=True) / np.maximum((~axis).sum(1, keepdims=True), 1), v); return np.stack([(P[..., 2] - HULLZ[0]) / (HULLZ[1] - HULLZ[0]) * USED, v], -1)

def patch(z0, z1, a0, width, height, mat=HULL, nv=14, sharp=40):
    """A fairing wrapped on the hull; width and height are functions of the way along it."""
    ab = (-1, -.97, -.80, -.42, 0, .42, .80, .97, 1.); hh = (-.02, .30, .88, 1, 1, 1, .88, .30, -.02); p = Part(sharp=sharp); rows = []
    for t in np.linspace(0, 1, nv + 1): z = z0 + (z1 - z0) * t; w, h = width(t), height(t); rows.append([p.bm.verts.new(at(z, a0 + u * w / 2 / R, h * q if q > 0 else -.02)) for u, q in zip(ab, hh)])
    for A, B in zip(rows, rows[1:]):
        for i in range(8): p.bm.faces.new((A[i], A[i + 1], B[i + 1], B[i]))
    p.bm.faces.new(rows[0][::-1]); p.bm.faces.new(rows[-1]); return p.mat(mat).fixn()

def stand(p, a, z, h=0.):
    """Put a part (local: x tangential, y outwards, z along the ship) on the hull at a degrees."""
    return p.at(0, prof(z) + h, 0).rot('Z', a - 90).at(0, 0, z)

def hull(m, n, rings):
    fl = [(R, -3.16), (R + .04, -3.13), (R + .04, -2.99), (R, -2.96)]                                    # flange where the stage would have separated, had anybody thought of a second one
    z0 = [TIP + 5.6 * t ** 1.8 for t in np.linspace(0, 1, 17)]; zs = [(prof(z), z) for z in z0] + [(R, z) for z in rings if NOSE + .1 < z < -3.2] + fl + [(R, z) for z in rings if -2.9 < z < 6.8] + [(prof(z), z) for z in (6.9, 7.08, 7.25)] + [(prof(z), z) for z in rings if 7.3 < z < SKIRT - .1] + [(prof(SKIRT), SKIRT)]
    m.add(lathe(zs, n, HULL), uv=hull_uv)
    m.add(lathe([(R + .05, SKIRT), (R + .09, SKIRT + .02), (R + .09, SKIRT + .12), (R + .03, SKIRT + .14), (R - .02, SKIRT - .1)], n, DSTEEL)); m.add(lathe([(R, 0), (0, .0)], n, SOOT).at(0, 0, SKIRT - .1))
    for a in np.arange(4.5, 360, 9):                                                                      # stringers around the engine bay
        if min(abs((a - l + 180) % 360 - 180) for l in LEGS) > 25: m.add(stand(prism([(-.045, -.01), (.045, -.01), (.024, .045), (-.024, .045)], 1.85, HULL), a, 8.22, .0), uv=hull_uv)

def fins(m):
    """Four lattice fins. Local: x = across, y = outwards, air flows along z."""
    w, h, d = 1.22, 1.32, .21; f = Part(sharp=30); out = [(-w / 2, 0), (w / 2, 0), (w / 2, h * .80), (w / 2 - .24, h), (-w / 2 + .24, h), (-w / 2, h * .80)]
    for a, b in zip(out, out[1:] + out[:1]): f.join(box(math.hypot(b[0] - a[0], b[1] - a[1]) + .03, .040, d, TI).rot('Z', math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))).at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0))
    inside = lambda x, y: min(w / 2 - abs(x), y, h - y, (h - y) + (w / 2 - .24 - abs(x)) * 1.1)
    for sg in (1, -1):
        for o in np.arange(-w - h, w + h, .235):                                                         # slats at 45 degrees, clipped to the frame
            t = [s for s in np.linspace(-2, 2, 401) if inside(o + sg * s, s + h / 2) > .012]
            if len(t) < 8: continue
            a, b = (o + sg * t[0], t[0] + h / 2), (o + sg * t[-1], t[-1] + h / 2); f.join(box(math.hypot(b[0] - a[0], b[1] - a[1]), .017, d * .82, TI).rot('Z', 45 * sg).at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0))
    for i, a in enumerate(FINS):
        m.add(f.copy().at(0, FIN_R + .20, 0).rot('Z', a - 90).at(0, 0, FIN_Z), part=i + 1); m.add(cyl(.10, .40, 10, STEEL, .015).rot('X', -90).at(0, FIN_R + .08, 0).rot('Z', a - 90).at(0, 0, FIN_Z), part=i + 1)
        m.add(patch(FIN_Z - .62, FIN_Z + .62, math.radians(a), lambda t: .74 - .3 * abs(2 * t - 1) ** 3, lambda t: .17 * min(1, 6 * t, 6 * (1 - t)), WHT, 8)); m.add(stand(cyl(.17, .06, 16, DSTEEL, .012).rot('X', -90), a, FIN_Z, .19))
        for s in (-1, 1): m.add(stand(tube([(s * .22, .10, .30), (s * .16, .19, .10), (s * .09, .26, .02)], .022, 6, PIPE), a, FIN_Z))

def legs(m):
    for a in LEGS:
        X = lambda p: p.rot('Z', a); m.add(patch(*LEG_Z, math.radians(a), leg_w, leg_h, nv=18), uv=hull_uv)
        for s in (1, -1): m.add(X(tube([(R + .10, s * .30, 8.7), (R + .16, s * .22, 9.55), (R + .10, s * .10, 9.95)], .042, 7, PIPE)))
        m.add(X(cyl(.13, .75, 12, STEEL, .02, .10).at(R + .10, 0, 9.35))); m.add(X(cyl(.065, .42, 10, PIPE, .01).at(R + .10, 0, 9.85))); m.add(X(box(.20, .56, .11, DSTEEL, .03, 1).at(R + .12, 0, 10.06))); m.add(X(box(.09, .24, .30, STEEL, .02).at(R + .06, 0, LEG_Z[0] - .16)))

def lines(m):
    for a in (45, 225):                                                                                    # cable tunnels
        m.add(patch(-2.75, 9.0, math.radians(a), lambda t: .30, lambda t: .14 * min(1, t / .04, (1 - t) / .03 + .2), nv=16), uv=hull_uv)
        for z in np.arange(-2.2, 8.9, 1.2): m.add(patch(z - .05, z + .05, math.radians(a), lambda t: .37, lambda t: .165, DSTEEL, 1))
    for a, r in ((128, .042), (136, .026), (312, .042)):
        m.add(tube([at(z, math.radians(a), .075) for z in (-2.7, -2.5, 2, 6.8, 7.3, 9.1)], r, 7, PIPE if r > .03 else CU))
    for a, w in ((132, .34), (312, .16)):
        for z in np.arange(-2.1, 8.9, .9): m.add(patch(z - .03, z + .03, math.radians(a), lambda t: w, lambda t: .125, STEEL, 1))

def details(m):
    for a in (18, 162, 198, 342):                                                                          # thruster pods
        m.add(stand(box(.40, .26, .62, WHT, .07, 2), a, -6.05, .06))
        for x, z, rx, ry in ((.0, -.20, 0, 0), (.0, .12, 0, 0), (.17, .18, 0, 62), (-.17, .18, 0, -62)): m.add(stand(lathe([(.025, 0), (.055, .11), (.045, .11), (.012, .01)], 9, DSTEEL).rot('X', -90).rot('Z', -ry).at(x, .17, z), a, -6.05))
    m.add(patch(-2.12, -1.12, math.radians(150), lambda t: .78, lambda t: .035, HULL, 6), uv=hull_uv)                    # the hatch
    for s in (-.30, .30): m.add(stand(box(.05, .06, .26, DSTEEL, .012), 150 + math.degrees(.42 / R), -1.62 + s, .03))
    m.add(stand(cyl(.16, .05, 20, STEEL, .012).rot('X', -90), 150, -1.39, .045)); m.add(stand(cyl(.115, .055, 20, M('#0b0f14', .05)).rot('X', -90), 150, -1.39, .046)); m.add(stand(tube([(-.13, .05, 0), (-.13, .11, .02), (.13, .11, .02), (.13, .05, 0)], .016, 6, YEL), 150, -1.89))
    for a, z in ((112, 1.1), (70, 6.3), (110, 2.9), (250, .4), (292, 5.6)): m.add(patch(z - .27, z + .27, math.radians(a), lambda t: .42, lambda t: .022, HULL, 3), uv=hull_uv)   # covers, screwed on
    for a in (72, 108, 252, 288): m.add(stand(lathe([(.11, 0), (.11, .07), (.075, .085), (.07, .02), (0, .02)], 12, STEEL).rot('X', -90), a, 4.2))                     # vents
    for a in (24, 204): m.add(stand(prism([(-.30, 0), (.18, 0), (.06, .22), (-.10, .22)], .035, BLK, 'x'), a, -7.0))                                                         # blade aerials
    m.add(stand(cyl(.055, .07, 10, RED, .01).rot('X', -90), 100, 6.75, .03)); m.add(stand(box(.16, .12, .24, DSTEEL, .02), 80, 6.6, .05)); m.add(stand(cyl(.045, .02, 12, M('#05070c', .04)).at(0, .06, .13), 80, 6.6, .05))
    for a in np.arange(15, 360, 30): m.add(stand(box(.10, .05, .20, DSTEEL, .012), a, SKIRT + .07, .06))

def engines(m):
    bell = [(.125, 0), (.12, .07), (.155, .18), (.23, .36), (.30, .62), (.355, .95), (.395, 1.35), (.42, 1.90)]; n = 28; uv = lambda x, y, th: lambda P, N: _bell_uv(P, x, y, th)
    for i in range(6): a = math.radians(60 * i); m.add(box(1.32, .055, .42, DSTEEL, .012).at(.72, 0, 0).rot('Z', math.degrees(a)).at(0, 0, SKIRT + .10)); m.add(tube([(.45 * math.cos(a), .45 * math.sin(a), SKIRT - .05), (.52 * math.cos(a + .1), .52 * math.sin(a + .1), SKIRT + .30), (.80 * math.cos(a + .2), .80 * math.sin(a + .2), SKIRT + .38)], .04, 6, PIPE if i % 2 else CU))
    m.add(torus(.47, .035, 24, 6, STEEL).at(0, 0, SKIRT + .12))
    for i, (x, y) in enumerate(ENG):
        th = math.degrees(math.atan2(y, x)) if i else 0; X = lambda p: p.rot('Z', th).at(x, y, 10.1); k = 5 + i
        m.add(X(lathe(bell, n, BELL)), part=k, uv=uv(x, y, th)); m.add(X(lathe([(r - .022, z) for r, z in bell[1:]], n, INNER).flip()), part=k, tear=1.); m.add(X(lathe([(.42, 1.90), (.434, 1.905), (.43, 1.93), (.398, 1.90)], n, DSTEEL)), part=k); m.add(X(lathe([(.292, .60), (.325, .61), (.330, .65), (.310, .67)], n, STEEL)), part=k)
        m.add(X(torus(.165, .036, 16, 6, CU).at(0, 0, .20)), part=k); m.add(X(lathe([(.30, -.86), (.27, -.62), (.31, -.55), (.24, -.42), (.27, -.36), (.18, -.22)], 16, BOOT, sharp=70)), part=k); m.add(X(lathe([(.17, -.24), (.155, -.10), (.125, 0)], 14, TI)), part=k)
        if i: # the pump side looks outwards
            m.add(X(cyl(.075, .42, 10, PIPE, .02).at(.23, .09, .02)), part=k); m.add(X(cyl(.10, .10, 12, DSTEEL, .02).at(.23, .09, .24)), part=k); m.add(X(tube([(.23, .09, .28), (.25, .05, .42), (.17, .02, .40)], .03, 6, CU)), part=k); m.add(X(tube([(.18, -.12, -.30), (.27, -.14, -.02), (.20, -.09, .22)], .024, 6, PIPE)), part=k)
def _bell_uv(P, x, y, th):
    v = np.mod((np.arctan2(P[..., 1] - y, P[..., 0] - x) - math.radians(th)) / (2 * math.pi), 1.); v = np.where((v.max(1, keepdims=True) - v.min(1, keepdims=True) > .5) & (v < .5), v + 1, v); return np.stack([.908 + .086 * np.clip((P[..., 2] - 10.1) / 1.9, 0, 1), v], -1)

def body(dense=False):
    m = Model(); hull(m, 72, np.arange(-6.1, 9.2, .24) if dense else (-4.8, -1, 1, 3, 5)); fins(m); legs(m); lines(m); details(m); engines(m); return m.soup()

# ── the three pieces ─────────────────────────────────────────────────────────────────
MIDS = (-7.45, 1.0, 8.45)                                                                                      # where each piece's own origin sits on the whole ship
def tear(z0, seed):
    r = np.random.default_rng(seed); k = 19; j = r.uniform(.12, .52, k) * np.where(np.arange(k) % 2, 1, -.8); xs = np.linspace(-math.pi, math.pi, k + 1); j = np.append(j, j[0]); return lambda a: z0 + np.interp(np.mod(a + math.pi, 2 * math.pi) - math.pi, xs, j) + .05 * np.sin(a * 37 + seed)
def clip(A, d):
    """Keep d >= 0. A = corner arrays (n,3,k), d = signed distance (n,3)."""
    keep = (d >= 0).all(1); new = [[] for _ in A]
    for t in np.nonzero((d >= 0).any(1) & ~keep)[0]:
        poly = []
        for i in range(3):
            j = (i + 1) % 3
            if d[t, i] >= 0: poly.append([a[t, i] for a in A])
            if d[t, i] * d[t, j] < 0: u = d[t, i] / (d[t, i] - d[t, j]); poly.append([a[t, i] * (1 - u) + a[t, j] * u for a in A])
        for i in range(1, len(poly) - 1):
            for l, x in zip(new, zip(poly[0], poly[i], poly[i + 1])): l.append(np.array(x))
    return [np.concatenate([a[keep]] + ([np.array(l)] if l else [])) for a, l in zip(A, new)]
def bend(fn, P, N):
    """Move points by fn and turn their normals with them."""
    e = .01; a = np.where(np.abs(N[..., 1:2]) < .9, np.array([0, 1., 0]), np.array([1., 0, 0])); t = np.cross(a, N); t /= np.maximum(np.linalg.norm(t, axis=-1, keepdims=True), 1e-9); q = fn(P); n = np.cross(fn(P + e * t) - q, fn(P + e * np.cross(N, t)) - q); return q, n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-12)

def piece(k, whole):
    lo, hi = (None, CUTS[0], CUTS[1])[k], (CUTS[0], CUTS[1], None)[k]; ends = [(z, sg, tear(z, s), s) for z, sg, s in ((lo, 1, 7 + k), (hi, -1, 8 + k)) if z is not None]; ang = lambda P: np.arctan2(P[..., 1], P[..., 0]); A = whole
    for z0, sg, tf, _ in ends: A = clip(A, sg * (A[0][..., 2] - tf(ang(A[0]))))
    gap = lambda P: np.min([sg * (P[..., 2] - tf(ang(P))) for _, sg, tf, _ in ends], 0)                      # metres to the nearest torn edge
    def shape(P):
        """Petals at the torn ends, dents along the body, one flat side where it hit."""
        P = P.copy(); a = ang(P); r = np.hypot(P[..., 0], P[..., 1]); dr = np.zeros(r.shape)
        for z0, sg, tf, s in ends: d = np.clip(1 - sg * (P[..., 2] - z0) / 1.25, 0, 1.4) ** 2; dr = dr + d * (.30 * np.sin(a * 4 + s) + .20 * np.sin(a * 9.3 + s * 2.1) + .05)
        for i, (da, dz, w, q) in enumerate(((.7, .45, .55, .30), (2.6, .2, .8, .22), (-1.2, .7, .7, .34), (-2.4, .35, .5, .20), (1.6, .8, .45, .16))): z = (lo if lo is not None else -9) + dz * ((hi or 9) - (lo if lo is not None else -9)); g = np.exp(-((np.angle(np.exp(1j * (a - da - k)))) / w) ** 2 - ((P[..., 2] - z) / (w * 1.5)) ** 2); dr = dr - q * g * (1 + .5 * np.sin(P[..., 2] * 7 + a * 5))
        f = np.where(r > .35, np.maximum(r + dr * np.clip((r - .35) / .7, 0, 1), .15) / np.maximum(r, 1e-6), 1); P[..., 0] *= f; P[..., 1] = np.maximum(P[..., 1] * f, -1.22 + .16 * np.minimum(P[..., 1] * f + 1.22, 0)); return P
    P, N, C, S, U, I = A; near = np.clip(1 - gap(P) / 1.5, 0, 1); burn = np.clip(near * 1.5 - .45 + .5 * fbm(P, 1.6), 0, .92)[..., None]; C = C * (1 - burn * .9); S = S.copy(); S[..., 3] = near; P, N = bend(shape, P, N); out = Model().raw(P, N, C, S, U, I * 0)
    rnd = random.Random(k + 40); T = lambda P, N: 1 - .6 * np.clip(1 - gap(P)[..., None] / 1.6, 0, 1)
    for z0, sg, tf, seed in ends:                                                                              # inside: the skin's back, ribs, frames, a tank dome, plumbing
        dep, tank = 2.5, k == 1 or sg > 0; q = Model(); n = 60; g = Part(sharp=80); rr = [[g.bm.verts.new(((R - .03) * math.cos(a), (R - .03) * math.sin(a), float(tf(a)) + sg * (dep * t ** 1.3 + .015))) for a in (2 * math.pi * i / n for i in range(n))] for t in np.linspace(0, 1, 7)]
        for X, Y in zip(rr, rr[1:]):
            for i in range(n): f = g.bm.faces.new((X[i], X[(i + 1) % n], Y[(i + 1) % n], Y[i])); f[g.m] = SKIN if tank or (i // 5) % 2 else PRIMER
        g.bm.normal_update(); f = next(iter(g.bm.faces)); c = f.calc_center_median(); q.add(g.flip() if f.normal.x * c.x + f.normal.y * c.y > 0 else g, tint=T)
        for i in range(20): a = 2 * math.pi * (i + .5) / 20; l = rnd.uniform(-.35, .2); L = dep - l; q.add(box(.035, .10, L, PRIMER if not tank else SKIN).at(0, R - .085, sg * (l + L / 2) + float(tf(a))).rot('Z', math.degrees(a) - 90), tint=T)
        for z in (.62, 1.45, 2.3): q.add(lathe([(R - .04, -.03), (R - .21, -.03), (R - .21, .03), (R - .04, .03)], 40, STEEL).at(0, 0, z0 + sg * z), tint=T)
        d = lathe([(R - .05, 0)] + [((R - .05) * math.cos(t), .80 * math.sin(t)) for t in np.linspace(.2, math.pi / 2 - .12, 7)] + [(0, .80)], 40, STEEL if tank else FOIL); d = d if sg < 0 else d.scale(1, 1, -1); q.add(d.at(0, 0, z0 + sg * 2.45), tint=lambda P, N: 1 - .4 * np.clip(fbm(P, 1.3)[..., None] + .3, 0, 1))   # bulges towards the tear
        q.add(tube([(0, 0, z0 + sg * 1.9), (.03, .05, z0 + sg * .9), (.12, .10, z0 + sg * .25), (.30, -.02, z0 - sg * .15)], .13, 12, PIPE), tint=T); q.add(torus(.17, .04, 16, 6, STEEL).at(.02, .03, z0 + sg * 1.2))
        for i in range(3): a = i * 2.09 + .6 + seed; q.add(ball(.27, 14, 8, COPV).scale(1, 1, 1.45).at(.88 * math.cos(a), .88 * math.sin(a), z0 + sg * 1.35))
        for i in range(8):                                                                                        # cables and thin pipes hanging out
            a, r, l = rnd.uniform(0, 6.28), rnd.uniform(.4, 1.25), rnd.uniform(1.4, 2.6); pts = [V((r * math.cos(a), r * math.sin(a), z0 + sg * 1.8))]
            for _ in range(5): pts.append(pts[-1] + V((rnd.uniform(-.17, .17), rnd.uniform(-.20, .12), -sg * l / 5)))
            q.add(tube(pts, rnd.choice((.016, .026, .05)), 5, rnd.choice((BLK, CU, PIPE, YEL, BLK))))
        for i in range(9): a = rnd.uniform(0, 6.28); q.add(box(rnd.uniform(.2, .5), .06, rnd.uniform(.2, .6), FOAM, .02).rot('X', rnd.uniform(-25, 25)).at(0, R - .10, z0 + sg * rnd.uniform(.3, 1.6)).rot('Z', math.degrees(a)), tint=T)
        p = q.soup(); p[3][..., 3] = np.clip(1 - gap(p[0]) / 1.1, 0, 1); p[0], p[1] = bend(shape, p[0], p[1]); out.raw(*p)
    a = out.soup(); a[0] = a[0] - np.array([0, 0, MIDS[k]]); return a
