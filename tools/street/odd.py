"""The oddities: airships, visitors, one large private person, one donut, and the fence round nothing at all. Also the clouds of small quads (leaves, papers, water, wires) whose motion is in the vertex shader."""
import math, random
import numpy as np
from geo import *
from props import *
from props import page, pic, plate, BOX4, PL, PT
from leaves import CELL, place
import trees

def sheet(fn, nu, nv, name, rough=.45): m, (u0, v0, u1, v1) = page(name, rough); return grid(fn, nu, nv, m, lambda u, v: (u0 + (u1 - u0) * u, v1 - (v1 - v0) * v))
MESH = M('#8f9698', .5, .4, 'leaf', 12)                                     # chain-link, texture coordinates in metres

# ── airborne ─────────────────────────────────────────────────────────────────────────────────
def blimp():
    m = Model('blimp'); L, R_ = 45., 6.3; n = seg(32, 14); prof = lambda t: R_ * (max(0, 1 - abs((t - .40) / (.40 if t < .4 else .60)) ** (2.1 if t < .4 else 1.75)) ** (.62 if t < .4 else .80)); W, N_, O = M('#d9d8d0', .42, 0, 'paint'), M('#1b3566', .38), M('#cf5f22', .4); ts = [0, .004, .014, .035, .065] + list(np.linspace(.11, .70, seg(12, 4))) + [.76] + list(np.linspace(.80, .93, seg(4, 2))) + [.965, .988, 1]
    m.add(lathe([(prof(t), -L / 2 + L * t) for t in ts], n, [O if .70 <= t < .755 or t < .034 else N_ if t >= .755 else W for t in ts[:-1]], 'z', sharp=80))
    if not LOD: [m.add(tube([(prof(t) * 1.008 * math.cos(a), prof(t) * 1.008 * math.sin(a), -L / 2 + L * t - .03) for t in (.002, .012, .035, .065, .10)], .06, 5, M('#9aa1a6', .4, .5))) for a in np.arange(12) * math.pi / 6]; [m.add(tube([(prof(t) * 1.001 * math.cos(a), prof(t) * 1.001 * math.sin(a), -L / 2 + L * t) for t in np.linspace(.10, .70, 9)], .018, 3, M('#b9b8b0', .5))) for a in (np.arange(8) + .5) * math.pi / 4]
    def side(s, z0, z1, e0, e1, nm, nu):
        def f(u, v): z = z0 + (z1 - z0) * (u if s < 0 else 1 - u); el = math.radians(e0 + (e1 - e0) * v); rr = prof((z + L / 2) / L) * 1.004 + .02; return (s * rr * math.cos(el), rr * math.sin(el), z)
        m.add(sheet(f, nu, seg(6, 3), nm))
    for s in (1, -1): side(s, -13.5, 5.5, -14, 24, 'blimp', seg(20, 8)); side(s, 6.0, 9.2, -8, 14, 'briefly', seg(4, 2))
    for a in (45, 135, 225, 315): f = prism([(12.2, 0), (15.8, 5.4), (20.2, 5.4), (20.6, 0)], .36, N_, 'x', .08).warp(lambda V: np.stack([V[:, 0] * (1 - .06 * V[:, 1]), V[:, 1], V[:, 2]], 1), 40); m.add(f.at(0, 1.35, 0).rot('z', a)); m.add(prism([(18.2, .4), (18.7, 5.35), (20.25, 5.35), (20.65, .4)], .30, O, 'x', .04).at(0, 1.35, 0).rot('z', a))
    y = -R_ - .55; m.add(prism([(-9.6, y + 1.3), (-9.95, y + .3), (-9.3, y - .95), (-1.4, y - .95), (-.2, y + .2), (-.2, y + 1.3)], 2.5, W, 'x', .22)); G = M('#1a2226', .08, 0); m.add([box(.03, .78, .98, G).at(s * 1.255, y + .30, -8.6 + i * 1.25) for s in (1, -1) for i in range(6)]); m.add(box(2.0, .92, .04, G, .01).rot('x', -16).at(0, y + .55, -9.80)); m.add(box(2.54, .18, 8.6, O, .02).at(0, y - .55, -5.2))
    for s in (1, -1): m.add(tube([(s * 1.2, y + .2, -2.4), (s * 3.3, y + .5, -2.4)], .15, seg(8, 4), M('#9aa1a6', .4, .5))); m.add(lathe([(.94, -.55), (1.10, -.60), (1.15, -.45), (1.10, .5), (1.0, .55), (.94, .1), (.94, -.55)], seg(24, 10), O, 'z').at(s * 3.9, y + .6, -2.4)); m.add(cyl(.22, 1.3, seg(12, 6), M('#6c7378', .4, .6), 'z', bev=.08).at(s * 3.9, y + .6, -2.3)); [m.add(box(.14, 1.84, .05, BLACK).rot('z', q).at(s * 3.9, y + .6, -2.75)) for q in (20, 110)]
    for p in ((0, R_ + .12, -5), (0, y - 1.05, -3)): m.add(ico(.20, 1, M('#b0261c', .2, 0, kind=BEACON)).at(*p))
    return m
def weatherballoon():
    """Officially."""
    m = Model('weatherballoon'); lat = M('#d8d2c4', .34); R_ = 5.; n = seg(32, 12); m.add(lathe([(.38, -1.42 * R_), (.30, -1.36 * R_), (.42, -1.27 * R_)] + [(R_ * math.sin(a) * (1 - .10 * max(0, -math.cos(a))), R_ * math.cos(a) * (1.06 if math.cos(a) > 0 else 1.22)) for a in np.linspace(2.85, .2, seg(15, 7))] + [(0, R_ * 1.06)], n, lat, sharp=80)); y = -R_ * 1.42; m.add(tube([(0, y, 0), (0, y - 5.2, 0)], .03, 4, BLACK))
    for i in range(10): a, b = i * math.pi / 5, (i + 1) * math.pi / 5; q = [(.05, .1), (.55, -.05), (.95, -.55), (1.05, -1.25), (.98, -1.7)]; P = lambda u, v: (lambda k, f, t: ((q[k][0] * (1 - f) + q[k + 1][0] * f) * math.sin(t), y - 1 + q[k][1] * (1 - f) + q[k + 1][1] * f, (q[k][0] * (1 - f) + q[k + 1][0] * f) * math.cos(t)))(min(int(u * 4), 3), u * 4 - min(int(u * 4), 3), a + (b - a) * v); m.add(grid(P, 4, 1, M('#d8551c', .6) if i % 2 else WHITE, two=True)); m.add(tube([(.98 * math.sin(a), y - 2.7, .98 * math.cos(a)), (0, y - 4.6, 0)], .012, 3, BLACK)) if not LOD else None
    m.add(box(1.5, 1.2, 1.3, WHITE, .08, seg(2, 1)).at(0, y - 5.8, 0)); m.add([q.rot('y', a).at(0, y - 5.8, 0) for a, d in ((0, .654), (180, .654)) for q in [r.at(0, 0, -d) for r in pic(1.2, .56, 'balloon')]]); m.add(lathe([(0, -.24), (.6, -.18), (1.15, 0), (1.25, .06), (.6, .24), (.35, .42), (0, .46)], seg(24, 10), M('#aeb4b8', .2, .9)).at(0, y - 6.8, 0)); m.add([ico(.075, seg(1, 0), M('#7dffcf', .3, 0, kind=LAMP)).at(.85 * math.cos(a), y - 6.98, .85 * math.sin(a)) for a in np.arange(8) * math.pi / 4])
    for p in m.parts: p.at(0, 5.1, 0)
    return m
def drone():
    """2 m of parcel service. The rotors are `rotor`, turning."""
    m = Model('drone'); K, W, O = M('#22252a', .4, .2), PL('#d5d6d6', .36), PL('#cf5f22', .4); b = box(1.5, .72, 3.1, W, .22, seg(3, 1)).warp(lambda V: np.stack([V[:, 0] * (1 - .16 * np.abs(V[:, 2] / 1.6) ** 2), V[:, 1] * (1 - .12 * np.abs(V[:, 2] / 1.6) ** 2), V[:, 2]], 1), 50).at(0, .22, 0); m.add(b); m.add(box(1.46, .10, 2.7, K, .04).at(0, .02, 0)); m.add(box(.80, .24, .10, M('#11161a', .08), .04).at(0, .30, -1.50)); m.add(box(.9, .10, 1.2, O, .03).at(0, .60, .3))
    for sx in (1, -1):
        for sz in (1, -1):
            x, z = sx * 3., sz * 2.6; m.add(tube([(sx * .55, .25, sz * .75), (sx * 1.6, .42, sz * 1.5), (x, .45, z)], [.17, .13, .12], seg(9, 4), K)); m.add(lathe([(.30, .25), (.32, .65), (.24, .80), (.10, .86), (.10, 1.0), (0, 1.02)], seg(16, 7), [K, O, K, K, K]).at(x, 0, z)); m.add(torus(2.08, .05, seg(26, 14), seg(4, 3), O if sz < 0 else W).at(x, .92, z)); m.add(ico(.09, 1, M('#b0261c' if sz > 0 else '#1f8a4a', .2, 0, kind=BEACON)).at(x, .20, z)); [m.add(tube([(x + .28 * math.cos(q), .60, z + .28 * math.sin(q)), (x + 2.06 * math.cos(q), .90, z + 2.06 * math.sin(q))], .032, 4, K)) for q in np.arange(3) * 2.094 + .5] if not LOD else None
    for s in (1, -1): m.add(tube([(s * .95, -1.75, -1.6), (s * .95, -1.75, 1.6)], .06, seg(7, 4), K)); m.add([tube([(s * .5, -.1, z), (s * .95, -1.5, z * 1.1), (s * .95, -1.75, z * 1.1)], .05, seg(7, 4), K) for z in (-.9, .9)])
    m.add(box(1.5, 1.15, 1.6, M('#a87f52', .85, 0, 'conc'), .02).at(0, -.85, 0)); m.add(box(.26, 1.17, 1.62, M('#c9a873', .4)).at(0, -.85, 0)); m.add([q.rot('y', a) for a in (90, -90) for q in pic(1.0, .74, 'parcel', 0, -.82, -.756)]); m.add(lathe([(.17, 0), (.17, .16), (.12, .20), (0, .17)], seg(14, 6), K, 'z').rot('y', 180).at(0, -.05, -1.50)); [p.scale(1.15) for p in m.parts]; return m
def rotor():
    m = Model('rotor', mode=6); K = M('#22252a', .4, .2); m.add([prism([(.08, -.06), (.5, -.15), (1.7, -.10), (1.95, 0), (1.7, .06), (.4, .09), (.08, .06)], .03, K, 'y').warp(lambda V: np.stack([V[:, 0], V[:, 1] + V[:, 2] * .35, V[:, 2]], 1), 40).rot('y', a) for a in (0, 180)]); [p.scale(1.15) for p in m.parts]; return m
def banner():
    """A towing drone, nose -Z. What it tows is `flag`."""
    m = Model('banner'); W, O, K = PL('#d9d8d0', .38), PL('#cf4c1c', .4), M('#22252a', .4, .2); n = seg(16, 7); m.add(lathe([(0, -1.9), (.16, -1.85), (.36, -1.4), (.44, -.6), (.42, .3), (.20, 1.4), (.12, 2.3), (0, 2.34)], n, [O, O, W, W, W, W, W], 'z', sharp=70)); m.add(prism([(-.34, 0), (-.30, .05), (-.05, .085), (.38, .01), (.38, -.01), (-.05, -.03)], 6.6, W, 'x', 0, 50).at(0, .30, -.1)); m.add(box(1.0, .10, .74, O, .02).at(3.0, .325, -.08), mirror=True); m.add(prism([(-.22, 0), (-.05, .04), (.24, 0), (-.05, -.02)], 2.1, W, 'x', 0, 50).at(0, .85, 2.1)); m.add(prism([(1.6, .05), (2.2, .05), (2.42, .92), (2.0, .92)], .06, O, 'x', .012)); m.add(lathe([(0, -.26), (.10, -.18), (.13, 0)], n, K, 'z').at(0, 0, -1.86)); m.add([box(1.5, .11, .03, K, .006).rot('z', a).at(0, 0, -1.97) for a in (28,)])
    m.add(cyl(.18, .28, seg(12, 6), M('#11161a', .08), 'z', bev=.04).at(0, -.34, -.8)); [m.add(ico(.08, 1, M(c, .2, 0, kind=BEACON)).at(x, .33, -.1)) for x, c in ((-3.35, '#b0261c'), (3.35, '#1f8a4a'))]; m.add([tube([(x, -.12, -.3), (x * 2.6, -.72, -.2)], .03, 5, K) for x in (.3, -.3)] + [cyl(.13, .07, seg(12, 6), RUBBER, 'x', bev=.02).at(x, -.74, -.2) for x in (.82, -.82)]); return m
def flag():
    """24 x 3.4 m of cloth behind it, along +Z from the tow line."""
    m = Model('flag', mode=5); nu = seg(48, 14); m0, (u0, v0, u1, v1) = page('banner', .7); f = lambda u, v: (0, (v - .5) * 3.4, 4.5 + 24 * u); g = grid(f, nu, seg(4, 2), m0, lambda u, v: (u0 + (u1 - u0) * u, v1 - (v1 - v0) * v)); h = grid(f, nu, seg(4, 2), m0, lambda u, v: (u1 - (u1 - u0) * u, v1 - (v1 - v0) * v)).flip(); m.add(g); m.add(h); [p.sway(lambda V: np.clip((V[:, 2] - 2) / 26.5, 0, 1)) for p in m.parts]; K = BLACK
    m.add([tube([(0, 0, 0), (0, 0, 3.)], .014, 3, K), tube([(0, 0, 3.), (0, 1.7, 4.5)], .012, 3, K), tube([(0, 0, 3.), (0, -1.7, 4.5)], .012, 3, K), tube([(0, -1.74, 4.5), (0, 1.74, 4.5)], .035, 5, K)]); return m

# ── visitors ─────────────────────────────────────────────────────────────────────────────────
def spline(p, n):
    p = np.array(p, float); t = np.linspace(0, len(p) - 1, n + 1); out = []
    for x in t: i = min(int(x), len(p) - 2); f = x - i; a, b, c, d = p[max(i - 1, 0)], p[i], p[i + 1], p[min(i + 2, len(p) - 1)]; q = .5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f ** 3); out.append((max(q[0], 0), q[1]))
    return out
def saucer():
    """18 m across, 2.8 m thick. Turned metal in spiral plates; a dark slot all round with the rim running in it."""
    m = Model('saucer', mode=6); H = M('#8f949c', .24, 1., 'metal', 13); K = M('#15161a', .5, .3); E = M('#cdbcff', .1, 0, kind=14); G = M('#e6dcff', .2, 0, kind=15); n = seg(48, 24)
    m.add(lathe(spline([(0, -1.2), (.7, -1.17), (1.3, -1.05), (1.75, -.82)], seg(6, 2)), seg(40, 16), E, sharp=80)); m.add(lathe(spline([(1.72, -.76), (1.9, -1.02), (2.15, -1.2), (2.55, -1.24), (2.86, -1.16)], seg(6, 3)) + [(2.96, -.86)], n, K, sharp=50)); m.add(lathe([(2.96, -.86), (3.66, -.82)], n, G)); m.add(lathe([(3.66, -.82), (3.76, -1.1)], n, K))
    m.add(lathe(spline([(3.76, -1.1), (4.3, -1.05), (5.5, -.8), (6.8, -.48), (7.6, -.27), (7.96, -.14)], seg(8, 3)), n, H, sharp=80)); m.add(lathe([(7.96, -.14), (6.7, -.06)], n, K)); m.add(lathe([(6.7, .07), (7.96, .17)], n, K)); m.add(lathe(spline([(7.96, .17), (7.7, .29), (6.6, .45), (5., .68), (3.6, 1.), (2.5, 1.32), (1.4, 1.53), (.6, 1.6), (0, 1.61)], seg(14, 5)), n, H, sharp=80)); m.add(lathe(spline([(7., -.05), (8.2, -.125), (8.75, -.085), (9, 0), (8.75, .085), (8.2, .125), (7., .05)], seg(10, 4)), n, M('#a9aeb6', .18, 1., 'metal', 13), sharp=80))
    return m
def mint():
    """13 m of nothing in particular."""
    m = Model('mint'); k = seg(28, 12); p = []
    for i in range(k + 1): a = (i / k - .5) * math.pi; y = math.sin(a); p.append((0 if i in (0, k) else 2.75 * math.cos(a) ** .9, 6.5 * math.copysign(abs(y) ** .78, y)))
    m.add(lathe(p, seg(36, 16), M('#d9dcdd', .16, 0, 'paint'), 'z', sharp=80)); return m

# ── a large, private person ──────────────────────────────────────────────────────────────────
SKIN, NAIL = M('#3a2a22', .7), M('#1d1613', .5); FURB = M('#33251a', .95)
def furry(m, blobs, n, size, seed, down=(0, -1, 0)):
    """Ellipsoids (x, y, z, rx, ry, rz) with tufts hanging off them."""
    rnd = np.random.default_rng(seed); L = np.array(blobs, float); [m.add(ico(1, seg(2, 1), FURB).scale(*b[3:]).at(*b[:3])) for b in L]; k = rnd.choice(len(L), n, p=(lambda w: w / w.sum())(L[:, 3] * L[:, 4] + L[:, 4] * L[:, 5])); d = rnd.normal(size=(n, 3)); d /= np.linalg.norm(d, axis=1, keepdims=True); C = L[k, :3] + d * L[k, 3:] * 1.02; inside = np.array([any(np.linalg.norm((c - b[:3]) / b[3:]) < .93 for j, b in enumerate(L) if j != q) for c, q in zip(C, k)]); C, d = C[~inside], d[~inside]; U = -(np.array(down) + d * .35 + rnd.normal(size=d.shape) * .18); s = size * rnd.uniform(.8, 1.25, len(C)); c = trees.foliage(C - U * s[:, None] * .5, d + rnd.normal(size=d.shape) * .2, U, s * .8, s, np.full(len(C), list(CELL).index('fur')), rnd, .3, .3); c['ao'] = np.clip(c['ao'] * .8 + .2, 0, 1); c['N'] = d * .85 + c['N'] * .25; c['N'] /= np.linalg.norm(c['N'], axis=1, keepdims=True); m.cards = c if not LOD else trees.thin_out(c, .35, 1.55, rnd); return m
def biTorso(): return furry(Model('biTorso'), [(0, .10, .02, .25, .20, .19), (0, .42, 0, .29, .30, .22), (0, .72, -.01, .37, .24, .25), (.27, .82, 0, .15, .14, .15), (-.27, .82, 0, .15, .14, .15)], 150, .165, 1)
def biHead():
    m = Model('biHead'); m.add(ico(1, seg(2, 1), SKIN).scale(.105, .13, .10).at(0, .11, -.10)); m.add(box(.19, .045, .06, SKIN, .02).at(0, .17, -.185)); m.add(box(.055, .06, .05, SKIN, .02).at(0, .10, -.205)); m.add([ico(.014, 1, M('#0b0908', .12)).at(x, .142, -.198) for x in (.043, -.043)]); m.add(tube([(-.045, .045, -.187), (0, .040, -.198), (.045, .042, -.187)], .007, 4, NAIL)); return furry(m, [(0, .16, .015, .145, .185, .16), (0, .02, .02, .13, .10, .13)], 70, .105, 2)
def biUpper(): return furry(Model('biUpper'), [(0, -.16, 0, .095, .22, .10), (0, -.32, 0, .08, .10, .085)], 46, .125, 3)
def biFore():
    m = Model('biFore'); m.add(ico(1, seg(2, 1), SKIN).scale(.045, .09, .075).at(0, -.42, 0)); m.add([tube([(0, -.47, z), (.01, -.57 + abs(z) * .6, z * 1.1), (.025, -.63 + abs(z) * .6, z * 1.05)], [.020, .019, .014], seg(6, 4), SKIN) for z in (-.05, -.018, .016, .048)] + [tube([(.02, -.38, -.06), (.05, -.46, -.10)], [.02, .015], seg(6, 4), SKIN)]); return furry(m, [(0, -.14, 0, .08, .19, .085), (0, -.29, 0, .062, .12, .07)], 46, .125, 4)
def biThigh(): return furry(Model('biThigh'), [(0, -.20, 0, .145, .27, .155), (0, -.55, 0, .105, .23, .12)], 60, .14, 5)
def biShin():
    m = Model('biShin'); m.add(box(.17, .075, .42, SKIN, .035, seg(2, 1)).at(0, -.665, -.09)); m.add([ico(.030, 1, SKIN).at(-.062 + i * .031, -.675, -.30) for i in range(5)]); return furry(m, [(0, -.20, .01, .11, .24, .115), (0, -.50, 0, .085, .18, .095), (0, -.62, -.02, .10, .06, .14)], 60, .14, 6)

# ── the world's largest, by its own account ──────────────────────────────────────────────────
def donut():
    """Hole along Z. R 5.6 to the middle of the ring, r 3.0."""
    m = Model('donut'); R0, r0 = 5.6, 3.; n, k = seg(48, 24), seg(20, 12); dough = M('#a8682e', .72, 0, 'conc'); pale = M('#d6a765', .8, 0, 'conc'); ice = M('#d86f90', .20, 0, 'paint'); edge = lambda a: .16 * math.sin(a * 7 + 1) + .10 * math.sin(a * 13 + 2.1) + .07 * math.sin(a * 23)
    ring = lambda a, b, r: ((R0 + r * math.cos(b)) * math.cos(a), (R0 + r * math.cos(b)) * math.sin(a), -r * .92 * math.sin(b))
    def body(u, v): a, b = 2 * math.pi * u, 2 * math.pi * v; return ring(a, b, r0 * (.965 + .012 * math.sin(a * 5) * math.sin(b * 3 + a)))
    m.add(grid(body, n, k, lambda i, j: pale if (j + .5) / k < .06 or abs((j + .5) / k - .5) < .06 or (j + .5) / k > .94 else dough).flip())
    lo, hi = -.10, math.pi + .10; q = seg(12, 7)
    def icing(u, v): a = 2 * math.pi * u; w = edge(a); b0, b1 = lo - w * .9 - .10, hi + w * .8 + .12; b = b0 + (b1 - b0) * v; t = min(v, 1 - v); return ring(a, b, r0 * (.955 + .085 * min(1, (t / .07)) ** .5 + .010 * math.sin(a * 9 + b * 4)))
    m.add(grid(icing, n, q, ice, sharp=80).flip()); cs = [PL(c, .35) for c in ('#e8e4da', '#d9b02a', '#3f86b8', '#4c9a5c', '#c23a2a', '#6a3d8a')]; rnd = np.random.default_rng(12)
    for i in range(seg(150, 40)):
        a, b = rnd.random() * 6.283, rnd.uniform(.25, math.pi - .25); p = np.array(ring(a, b, r0 * 1.045)); nn = p - np.array([R0 * math.cos(a), R0 * math.sin(a), 0]); nn /= np.linalg.norm(nn); t = np.cross(nn, rnd.normal(size=3)); t /= np.linalg.norm(t); s = .30 * rnd.uniform(.8, 1.15); m.add(tube([p - t * s, p + t * s], .085, 4, cs[i % 6]) if not LOD else tube([p - t * s * 1.2, p + t * s * 1.2], .12, 3, cs[i % 6], cap=False))
    return m
def cradle():
    """What it stands on, and what turned out to be the weak point."""
    m = Model('cradle'); G = PT('#7d2f24', .5, .8); m.add([tube([(x, 0, z * 2.2), (x * .62, 2.0, z * .7)], .11, seg(8, 4), G) for x in (-3.4, 3.4) for z in (-1, 1)] + [tube([(x, .12, -2.2), (x, .12, 2.2)], .12, seg(8, 4), G) for x in (-3.4, 3.4)] + [tube([(-3.4, .12, z), (3.4, .12, z)], .10, seg(8, 4), G) for z in (-2.2, 2.2)] + [box(.5, .10, 2.6, G, .02).rot('z', a).at(x, 1.98, 0) for x, a in ((-2.1, -32), (2.1, 32))]); m.add([q.at(0, .95, -2.34) for q in pic(3.2, 1.21, 'closed')]); return m

# ── the base that is not there ───────────────────────────────────────────────────────────────
def fence():
    """Six metres along X, posts at the left end; chain-link, three strands leaning out."""
    m = Model('fence'); W, H = 6., 2.4; m.add([tube([(x, -.3, 0), (x, H, 0), (x, H + .42, -.32)], .035 if x == -3 else .028, seg(8, 4), GALV) for x in (-3., 0)]); m.add([tube([(-3, y, 0), (3, y, 0)], .018, seg(6, 3), GALV) for y in (H, .08)]); m.add([tube([(-3, H + .13 + i * .13, -.10 - i * .10), (3, H + .13 + i * .13, -.10 - i * .10)], .006, 3, GALV) for i in range(3)])
    if not LOD: rnd = random.Random(3); m.add([tube([(x - .03, y - .03, z), (x + .03, y + .03, z)], .004, 3, GALV) for i in range(3) for x in np.arange(-2.9, 3, .25) for y, z in ((H + .13 + i * .13, -.10 - i * .10),)])
    m.add(grid(lambda u, v: ((.5 - u) * W, .06 + v * (H - .08), .0), 3, 1, MESH, lambda u, v: (u * W % 16, v * (H - .08)))); return m
def warning():
    m = Model('warning', cut=.2); m.add([tube([(x, -.1, .03), (x, 2.0, .03)], .03, seg(8, 4), GALV) for x in (-.42, .42)]); m.add([q.at(0, 1.38, 0) for q in plate(BOX4(1.10, 1.25), 'base')]); return m
def radar():
    """The lower half; the dish is `dish`."""
    m = Model('radar'); G = PT('#9ca19a', .5, .5); m.add(box(5., .5, 5., CONC, .05).at(0, .25, 0))
    for x in (-1, 1):
        for z in (-1, 1): m.add(tube([(x * 1.7, .4, z * 1.7), (x * 1.05, 8., z * 1.05)], .09, seg(8, 4), G))
    for i in range(seg(4, 2)):
        k = seg(4, 2); y0, y1 = .5 + 7.5 * i / k, .5 + 7.5 * (i + 1) / k; w0, w1 = 1.7 - .65 * i / k, 1.7 - .65 * (i + 1) / k
        for a in range(4): f = R('y', 90 * a); m.add([tube([f @ np.array([-w0, y0, w0]), f @ np.array([w1, y1, w1])], .05, 4, G), tube([f @ np.array([-w1, y1, w1]), f @ np.array([w1, y1, w1])], .055, 4, G)])
    m.add(box(2.6, .14, 2.6, G, .02).at(0, 8.05, 0)); m.add(cyl(.55, .6, seg(16, 8), G).at(0, 8.4, 0)); m.add(box(2.6, 2.2, 1.9, PT('#b9b6a8', .55, .4), .04).at(3.9, 1.6, .4)); m.add([tube([(x, 9.0, z), (x, 8.1, z)], .025, 4, G) for x in (-1.25, 0, 1.25) for z in (-1.25, 1.25)] + [tube([(-1.25, 9.0, z), (1.25, 9.0, z)], .025, 4, G) for z in (-1.25, 1.25)] + [tube([(x, 9.0, -1.25), (x, 9.0, 1.25)], .025, 4, G) for x in (-1.25, 1.25)]) if not LOD else None; return m
def dish():
    m = Model('dish', mode=6); G = PT('#c4c6be', .5, .3); a = lambda u: (u - .5) * 1.9; f = lambda u, v: (3.6 * math.sin(a(u)), 1.35 + (v - .5) * 2.3, -.6 - 2.1 * math.cos(a(u)) + .5 * ((v - .5) * 2) ** 2 * -.4 + 1.6); g = grid(f, seg(14, 6), seg(5, 2), G, two=True); m.add(g); m.add([tube([f(i / 7, 0), f(i / 7, .5), f(i / 7, 1)], .035, 4, GALV) for i in range(8)] + [tube([f(u, v) for u in np.linspace(0, 1, 9)], .04, 4, GALV) for v in (0, .5, 1)]) if not LOD else None; m.add(tube([(0, 0, 0), (0, 1.35, 0)], .20, seg(10, 5), GALV)); m.add([tube([(0, .4, 0), (x, 1.35, -.9)], .05, 4, GALV) for x in (-1.6, 1.6)] + [tube([(0, .5, .0), (0, 1.1, 1.75)], .05, 5, GALV), box(.7, .28, .34, GALV, .04).at(0, 1.25, 1.8)]); return m
def booth():
    """The gate: a hut, a bar that is down, and a chair."""
    m = Model('booth'); W = PT('#b9b6a8', .55, .5); K = PL('#22282b', .5); m.add(box(2.6, .2, 2.2, CONC, .02).at(0, .1, 0)); m.add([box(2.2, 1.0, 1.8, W, .02).at(0, .7, 0), box(2.5, .12, 2.1, W, .02).at(0, 2.55, 0), box(2.1, 1.3, 1.7, M('#1a2226', .08), .01).at(0, 1.85, 0)] + [box(.09, 1.4, .09, W).at(x, 1.9, z) for x in (-1.06, 1.06) for z in (-.86, .86)]); m.add([box(.22, 1.05, .22, K, .02).at(1.8, .52, -.4), box(6.2, .13, .06, WHITE, .01).at(4.6, 1.0, -.4)] + [q.at(4.7, 1.0, -.434) for q in pic(5.9, .125, 'stripes')] + [box(.12, .95, .12, K).at(7.6, .47, -.4)]); m.add([q.at(-.55, .75, -.905) for q in pic(.7, .8, 'base')]); return m
def mast():
    m = Model('mast', cut=.6); m.add(lathe([(.16, 0), (.07, 11.), (0, 11.05)], seg(10, 5), GALV)); m.add(box(2.2, .10, .12, GALV, .01).at(0, 10.9, 0)); m.add([box(.42, .30, .16, PL('#3b4145', .4), .03).rot('x', -28).at(x, 10.7, -.12) for x in (-.85, -.28, .28, .85)] + [box(.36, .24, .012, LAMPW).rot('x', -28).at(x, 10.68, -.205) for x in (-.85, -.28, .28, .85)]); return m
def camera():
    """Somebody has waited here for a long time."""
    m = Model('camera'); K = PL('#1d2022', .45); m.add([tube([(0, 1.32, 0), (.46 * math.sin(a), 0, .46 * math.cos(a))], .017, seg(6, 4), K) for a in (0, 2.09, 4.19)]); m.add([box(.16, .13, .11, K, .02).at(0, 1.45, .03), cyl(.052, .34, seg(12, 6), PL('#c9c8c0'), 'z', bev=.01).at(0, 1.45, -.20), cyl(.056, .03, seg(12, 6), K, 'z').at(0, 1.45, -.37)]); G = M('#5a6b45', .85, 0, 'conc'); m.add([box(.50, .03, .46, G, .01).at(.95, .44, .55), box(.50, .46, .03, G, .01).rot('x', -8).at(.95, .70, .80)] + [tube([(.95 + x, 0, .55 - z), (.95 + x, .45, .55 + z)], .013, 4, ALU) for x in (-.24, .24) for z in (-.22, .22)] + [lathe([(.05, 0), (.055, .18), (.03, .20), (.03, .24), (0, .24)], seg(12, 6), PL('#2c6a50')).at(1.35, 0, .3)]); return m

ALL = [blimp, weatherballoon, drone, rotor, banner, flag, saucer, mint, biTorso, biHead, biUpper, biFore, biThigh, biShin, donut, cradle, fence, warning, radar, dish, booth, mast, camera, rubble]
for f in ALL: f.tag = 'odd'

# ── clouds of 32 quads: the vertex shader does the rest ──────────────────────────────────────
def clouds():
    """[(name, mode, dict(P, N, U, a, e, w, ph))], every array (32, 4, ...). e, w: the corner of the quad."""
    q = np.array([(0, 1), (1, 1), (1, 0), (0, 0)], float); rnd = np.random.default_rng(31); out = []; bx, by, _, _ = place('bits'); wx, wy, ww, wh = place('water')
    def cloud(name, mode, P, N, cells): U = np.array([[((x + 2 + c[0] * 60) / 2048 * 8, (y + 2 + c[1] * 60) / 1024 * 8) for c in q] for x, y in cells]); n = len(P); return (name, mode, dict(P=np.repeat(P[:, None], 4, 1), N=np.repeat(N[:, None], 4, 1), U=U, a=np.ones((n, 4)), e=np.tile(q[:, 0], (n, 1)), w=np.tile(q[:, 1], (n, 1)), ph=np.repeat(rnd.random((n, 1)), 4, 1)))
    d = rnd.normal(size=(32, 3)); d /= np.linalg.norm(d, axis=1, keepdims=True); d *= rnd.random((32, 1)) ** .4; ax = rnd.normal(size=(32, 3)); ax /= np.linalg.norm(ax, axis=1, keepdims=True)
    out.append(cloud('leaves', 3, d, ax, [(bx + (i % 4) * 64, by + (0 if i % 5 else 64)) for i in range(32)])); out.append(cloud('papers', 3, d, ax, [(bx + (i % 4) * 64, by + 128 + (i // 4 % 2) * 64) for i in range(32)]))
    P = np.stack([np.arange(32) / 31, rnd.random(32), rnd.random(32)], 1); U = np.array([[((wx + 2 + c[0] * (ww - 4)) / 2048 * 8, (wy + 2 + c[1] * (wh - 4)) / 1024 * 8) for c in q]] * 32); out.append(('jet', 4, dict(P=np.repeat(P[:, None], 4, 1), N=np.tile([0., 1, 0], (32, 4, 1)), U=U, a=np.ones((32, 4)), e=np.tile(q[:, 0], (32, 1)), w=np.tile(q[:, 1], (32, 1)), ph=np.repeat(rnd.random((32, 1)), 4, 1))))
    lanes = [(.29, -1.08), (.29, -.36), (.29, .36), (.29, 1.08)]; P = np.array([[((i + c) / 8, lanes[k][0], lanes[k][1]) for c in (0, 1, 1, 0)] for k in range(4) for i in range(8)]); out.append(('wires', 7, dict(P=P, N=np.tile([0., 1, 0], (32, 4, 1)), U=np.full((32, 4, 2), .02), a=np.ones((32, 4)), e=np.tile([1., 1, 0, 0], (32, 1)), w=np.zeros((32, 4)), ph=np.zeros((32, 4)))))
    return out
