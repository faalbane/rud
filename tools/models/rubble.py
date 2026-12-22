"""Debris (light albedo, paint mask 1, so the instance colour decides what it is made of), rooftop clutter, crane boom, donut."""
from kit import *
import cars

CON = M((.72, .71, .69), .92, 0, 1); CONB = M((.55, .53, .50), .96, 0, 1); BRK = M((.80, .78, .76), .9, 0, 1); MORT = M((.50, .49, .47), .95, 0, .6); SHEET = M((.80, .80, .80), .42, .45, 1); SHEETB = M((.42, .42, .42), .6, .4, 1); IBM = M((.62, .61, .60), .55, .7, .8)
RUST = M('#6b3a22', .75, .5); GALV = M('#9aa0a4', .45, .7); GALVD = M('#6c7276', .5, .6); FAN = M('#17191b', .6); DUCT = M('#b4b9bc', .38, .8); CEDAR = M('#6e4a30', .8); CEDARD = M('#533522', .85); TAR = M('#26262a', .9); YEL = M('#e0a012', .5); CRANE = M('#d9521a', .42); CRW = M('#e6e4dc', .45)

def shard(seed, sx, sy, sz, cuts=11, sub=2):
    """Broken masonry: an icosphere planed down by random cuts."""
    R = np.random.default_rng(seed); C = R.normal(size=(cuts, 3)); C /= np.linalg.norm(C, axis=1, keepdims=True); D = R.uniform(.50, .82, cuts); C[0], D[0], C[1], D[1] = (0, 1, 0), .62, (0, -1, 0), .60
    p = ico(1, sub, CON); 
    def f(x, y, z): v = np.array((x, y, z)); d = C @ v; k = min(1., np.min(np.where(d > 1e-6, D / np.maximum(d, 1e-6), 9))); return tuple(v * k * (sx, sy, sz))
    p.warp(f); p.sharp = 22; p.mat(CONB, lambda q: abs(q.normal.y) < .55); return p
def rebar(m, pts, r=.022, n=4): m.add(tube(pts, r, n, RUST))
def edge_poly(seed, w, d, n=11, rag=.16):
    R = random.Random(seed); o = []
    for i in range(n): a = 2 * math.pi * i / n; k = 1 / max(abs(math.cos(a)), abs(math.sin(a))); k = min(k, 1.28) * R.uniform(1 - rag, 1); o.append((w * math.cos(a) * k, d * math.sin(a) * k))
    return o
def slab(v):
    m = Model('slab'); R = random.Random(v + 3); t = lambda P, N: 1 + .30 * fbm(P * 1.6, 1., 3)[..., None]
    if v == 0:
        o = edge_poly(5, 1.0, .82, 11, .22); p = Part(sharp=30); hi, lo = [(x, .13, z) for x, z in o], [(x * R.uniform(.90, 1.06), -.13, z * R.uniform(.90, 1.06)) for x, z in o]; md = [(x * .97 + R.uniform(-.05, .05), R.uniform(-.04, .06), z * .97 + R.uniform(-.05, .05)) for x, z in o]; n = len(o)
        p.poly(hi[::-1], CON); p.poly(lo, CON)
        for i in range(n): j = (i + 1) % n; p.poly([hi[i], hi[j], md[j]], CONB); p.poly([hi[i], md[j], md[i]], CONB); p.poly([md[i], md[j], lo[j]], CONB); p.poly([md[i], lo[j], lo[i]], CONB)
        m.add(p.weld().fixn(), tint=t); [rebar(m, [(x * .8, y, z * .8), (x * 1.12, y + .02, z * 1.12), (x * 1.34, y + q, z * 1.26)], .02, 3) for x, y, z, q in ((.9, .02, .3, .12), (.86, .02, -.12, -.10), (-.92, 0, .1, .16), (-.86, 0, -.3, .05), (.1, 0, .84, .14))]
    elif v == 1: m.add(shard(21, 1, .84, .92, 13), tint=t); rebar(m, [(.4, .1, .1), (.95, .3, .22), (1.15, .55, .2)], .03, 3)
    else:
        m.add(prism([(-1.0, -.12), (.95, -.12), (1.05, .06), (-.72, .14), (-.78, .95), (-.98, 1.08), (-1.05, .3)], 1.5, CON, 'x', .02).warp(lambda x, y, z: (x * (1 + .16 * math.sin(z * 4)), y, z + .08 * math.sin(x * 5))), tint=t); [rebar(m, [(x, .02, .9), (x + .03, .05, 1.2), (x + .1, .2 * (i % 2) + .02, 1.42)], .022, 3) for i, x in enumerate((-.5, -.2, .15, .5))]
    return m
def rebar_(v):
    m = Model('rebar'); R = random.Random(v * 5 + 2)
    if v < 2: m.add(shard(40 + v, .34, .26, .42, 9, 1), tint=lambda P, N: 1 + .3 * fbm(P * 3, 1.)[..., None])
    for i in range(5 + v):
        a = i * 2.4; x, y = .16 * math.cos(a), .12 * math.sin(a); q = [V((x, y, -.3 if i % 2 else .3))]; s = -1 if i % 2 else 1
        for k in range(4): q.append(q[-1] + V((R.uniform(-.12, .12) * (1 + k), R.uniform(-.10, .12) * (1 + k), s * R.uniform(.28, .5))))
        rebar(m, q, .024, 4)
    return m
def brick(v):
    m = Model('brick'); R = random.Random(v + 9); b = lambda x, y, z, ry=0, k=1.: box(.44 * k, .15, .21, BRK).rot('Y', ry).rot('X', R.uniform(-3, 3)).at(x, y, z); t = lambda k: (lambda P, N: k)
    if v == 1: m.add(box(1., .42, .52, BRK, .03), tint=lambda P, N: 1 + .2 * fbm(P * 3, 1.)[..., None]); return m
    n = 3 if v == 0 else 4
    m.add(box(.92, .165 * n, .17, MORT).at(-.02, 0, 0) if v == 0 else box(1.2, .165 * n, .36, MORT))
    for j in range(n):
        for i in range(-1, 2):
            if R.random() < .16 and abs(i): continue
            for z in ((0,) if v == 0 else (-.11, .11)): m.add(b(i * .46 + (.23 if j % 2 else 0) - .1, (j - (n - 1) / 2) * .165, z, R.uniform(-2, 2), 1 if R.random() > .25 else .7), tint=t(R.uniform(.72, 1.12)))
    return m
def panel(v):
    m = Model('panel'); f = [lambda u, w: ((u - .5) * 2.0, .10 * math.sin(u * 7 + w * 3) * (.3 + u) + .16 * abs(w - .4) ** 1.5 + .012 * (int(u * 24) % 2), (w - .5) * 1.4 + .06 * math.sin(u * 5)), lambda u, w: ((u - .5) * 1.7 + .1 * w, .5 * max(0, u - .6) ** 1.3 + .10 * math.sin(w * 6) * u, (w - .5) * 1.5), lambda u, w: (.75 * math.sin((u - .5) * 2.1), .42 * math.cos((u - .5) * 2.1) - .25 + .08 * math.sin(w * 9 + u * 4), (w - .5) * 1.5)][v]
    p = grid(f, 9 if v == 0 else 8, 4, SHEET); p.sharp = 34; p.bm.normal_update(); (bmesh.ops.reverse_faces(p.bm, faces=p.bm.faces) if sum(f.normal.y for f in p.bm.faces) < 0 else None); q = p.copy(); bmesh.ops.reverse_faces(q.bm, faces=q.bm.faces); q.mat(SHEETB); q.warp(lambda x, y, z: (x, y - .015, z)); t = lambda P, N: 1 + .35 * fbm(P * 1.5, 1., 3)[..., None]; m.add(p, tint=t); m.add(q, tint=t)
    if v != 2: m.add(tube([f(.3, w) for w in (0, .5, .92)], .035, 4, GALVD).at(0, -.05, 0)); m.add(tube([f(.7, w) for w in (.1, .5, 1.12)], .035, 4, GALVD).at(0, -.05, 0))
    return m
def beam(v):
    m = Model('beam'); L, h, w, t = 3.0, (.34, .5, .3)[v], (.46, .3, .3)[v], .05; out = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, -h / 2 + t), (t / 2, -h / 2 + t), (t / 2, h / 2 - t), (w / 2, h / 2 - t), (w / 2, h / 2), (-w / 2, h / 2), (-w / 2, h / 2 - t), (-t / 2, h / 2 - t), (-t / 2, -h / 2 + t), (-w / 2, -h / 2 + t)]
    p = Part(sharp=28); n = 6; bend = [lambda s: (.10 * math.sin(s * 3), .05 * math.sin(s * 5), 14 * s * s), lambda s: (.35 * s * s, .16 * s, 40 * s), lambda s: (.6 * max(0, s - .3) ** 1.3, .1 * s, 10 * s)][v]; rings = []
    for i in range(n + 1): s = i / n; dx, dy, tw = bend(s); c, q = math.cos(math.radians(tw)), math.sin(math.radians(tw)); rings.append([(x * c - y * q + dx, x * q + y * c + dy, (s - .5) * L + ((.10 * math.sin(x * 31 + y * 17)) if i in (0, n) else 0)) for x, y in out])
    for A, B in zip(rings, rings[1:]):
        for i in range(12): j = (i + 1) % 12; p.poly([A[i], A[j], B[j], B[i]], IBM)
    for r, s in ((rings[0], 1), (rings[-1], -1)):
        for idx in ((0, 1, 2, 3, 10, 11), (3, 4, 9, 10), (4, 5, 6, 7, 8, 9)): q = [r[k] for k in idx]; p.poly(q[::-s], IBM)
    c = [sum(v_[k] for r in rings for v_ in r) / (12 * len(rings)) for k in range(3)]; m.add(p.at(-c[0], -c[1], -c[2]), tint=lambda P, N: 1 + .4 * fbm(P * 1.4, 1., 3)[..., None]); return m
def glass(v):
    m = Model('glass'); g = M('#8fb4b4', .04); e = M('#cfe8e2', .3); o = [[(-.9, -.5), (.2, -.72), (.95, .1), (.1, .35), (-.4, .8)], [(-.5, -.95), (.55, -.4), (.12, 1.05)], [(-.8, -.35), (-.1, -.6), (.75, -.5), (.35, .2), (.6, .65), (-.3, .45)]][v]
    for q in ([o] if v < 2 else [o[:4], [o[0], o[3], o[4], o[5]]]): p = prism(q, .03, g, 'y'); p.bm.normal_update(); p.mat(e, lambda f: abs(f.normal.y) < .5); m.add(p)
    return m
def wheel(v):
    m = Model('wheel'); p = cars.wheel(.42, .26, ('steel', 'alloy', 'steel')[v], (14, 16, 12)[v])
    for q in (p if isinstance(p, (list, tuple)) else [p]):
        if v == 2: q.warp(lambda x, y, z: (x + .16 * z * (1 if y > 0 else .3), y * .93, z))
        m.add(q)
    return m

# ── rooftops ─────────────────────────────────────────────────────────────────────────────────
def fanunit(m, x, y, z, r, n=18):
    m.add(lathe([(r * 1.10, 0), (r * 1.02, .16), (r * .94, .16), (r * .90, .02)], n, GALV).at(x, y, z)); m.add(cyl(r * .92, .02, n, FAN).at(x, y + .02, z)); [m.add(box(r * .86, .015, r * .28, GALVD).rot('X', 22).at(r * .46, 0, 0).rot('Y', a).at(x, y + .07, z)) for a in range(0, 360, 72)]; m.add(cyl(r * .17, .08, 9, GALVD).at(x, y + .09, z)); [m.add(torus(r * q, .010, n, 3, GALVD).at(x, y + .165, z)) for q in (.38, .66)]; [m.add(box(r * 1.9, .014, .02, GALVD).rot('Y', a).at(x, y + .165, z)) for a in (0, 60, 120)]
def ac():
    m = Model('ac'); b = box(3.4, 1.7, 2.2, DUCT, .04).at(0, 1.10, 0); [b.imprint(rect(-.95 + i * .66, .45, -.38 + i * .66, 1.75), 'x', s, FAN, inset=.02, depth=.03, rim=GALV, facing=.5) for i in range(3) for s in (1, -1)]; [b.imprint(rect(-1.55, .5 + j * .14, .2, .57 + j * .14), 'z', -1, FAN, facing=.5) for j in range(8)]; b.line([(.45, .3), (.45, 1.9)], 'z', -1, .02); b.imprint(rect(.6, .5, 1.5, 1.65), 'z', -1, GALV, inset=.02, depth=.015, rim=GALVD, facing=.5); m.add(b)
    [m.add(box(.14, .26, 2.1, GALVD).at(x, .13, 0)) for x in (-1.4, 1.4)]; [fanunit(m, x, 1.95, 0, .66) for x in (-.85, .85)]; m.add(box(.9, .75, .9, GALV, .03).at(2.05, .75, .3)); m.add(box(.8, .7, .8, GALV, .03).at(2.6, .38, .3)); m.add(tube([(-1.7, .4, .7), (-2.1, .4, .7), (-2.1, .08, .7), (-2.6, .08, .7)], .05, 6, M('#1d1f22', .8))); m.add(box(.06, .34, .24, YEL).at(1.72, 1.45, -.8)); return m
def watertank():
    m = Model('watertank'); n = 24; g = lathe([(1.72, 3.0), (1.80, 3.2), (1.74, 6.4), (1.70, 6.45), (0, 6.45)], n, CEDAR); [f.__setitem__(g.m, CEDARD) for i, f in enumerate(g.bm.faces) if int((math.atan2(f.calc_center_median().z, f.calc_center_median().x) + math.pi) / (2 * math.pi) * n) % 3 == 1]; g.sharp = 8; m.add(g, tint=lambda P, N: 1 + .35 * fbm(P * [2.5, .4, 2.5], 1.)[..., None] - .25 * (P[..., 1:2] < 3.4))
    m.add(lathe([(2.02, 6.38), (2.02, 6.46), (0, 7.75)], 16, [GALVD, TAR])); m.add(lathe([(0, 6.36), (2.02, 6.38)], 16, TAR)); m.add(ico(.14, 1, GALVD).at(0, 7.78, 0)); m.add(cyl(1.74, .12, n, CEDARD).at(0, 2.96, 0)); [m.add(torus(1.775 - .012 * i, .028, n, 4, RUST).at(0, 3.4 + i * .62, 0)) for i in range(5)]
    [m.add(box(.14, .20, 3.8, RUST).at(x, 2.80, 0)) for x in (-1.1, 0, 1.1)]; [m.add(box(3.4, .20, .16, RUST).at(0, 2.60, z)) for z in (-1.25, 1.25)]
    for x in (-1.25, 1.25):
        for z in (-1.25, 1.25): m.add(tube([(x * 1.12, 0, z * 1.12), (x, 2.55, z)], .085, 5, RUST)); m.add(box(.4, .06, .4, GALVD).at(x * 1.12, .03, z * 1.12))
    for s in (1, -1): [m.add(tube([(a * 1.38, .3, s * 1.36), (-a * 1.27, 2.45, s * 1.27)], .03, 4, RUST)) or m.add(tube([(s * 1.36, .3, a * 1.38), (s * 1.27, 2.45, -a * 1.27)], .03, 4, RUST)) for a in (1, -1)]
    m.add(tube([(0, 3.0, 0), (0, 0, 0)], .11, 7, GALVD)); [m.add(tube([(s * .2, .1, -1.98), (s * .2, 6.5, -1.92)], .025, 4, GALVD)) for s in (1, -1)]; [m.add(box(.4, .03, .03, GALVD).at(0, .5 + i * .4, -1.96)) for i in range(15)]; return m
def antenna():
    m = Model('antenna'); H, k = 15., 10; w = lambda y: .55 * (1 - y / H) + .10; P = lambda i, y: (w(y) * math.cos(i * 2.0944), y, w(y) * math.sin(i * 2.0944)); red, wht = M('#c8321a', .5), M('#e4e2da', .5)
    for j in range(k):
        y0, y1 = H * .8 * j / k, H * .8 * (j + 1) / k; c = red if (j // 2) % 2 == 0 else wht
        for i in range(3): m.add(tube([P(i, y0), P(i, y1)], .05, 4, c, cap=False)); m.add(tube([P(i, y0), P(i + 1, y1)], .024, 3, c, cap=False)); m.add(tube([P(i, y1), P(i + 1, y1)], .024, 3, c, cap=False))
    m.add(tube([(0, H * .78, 0), (0, H, 0)], [.07, .035], 6, wht)); m.add(ico(.13, 1, M('#ff2a1a', .3, 0, 0, BEACON)).at(0, H + .06, 0)); m.add(box(1.7, .16, 1.7, TAR).at(0, .08, 0))
    for i in range(3): a = i * 2.0944 + .5; m.add(box(.26, 1.5, .12, wht, .03).at(0, H * .70, .62).rot('Y', math.degrees(a))); m.add(tube([(0, H * .70, .12), (0, H * .70, .58)], .03, 4, GALVD).rot('Y', math.degrees(a)))
    [m.add(lathe([(0, 0), (.30, .06), (.42, .20), (.42, .24), (0, .24)], 14, [wht, wht, GALVD, wht]).rot('Z', -90).at(.36, y, 0).rot('Y', q)) for y, q in ((6.2, 40), (7.6, 160), (4.9, 250))]; return m
def dish():
    m = Model('dish'); m.add(cyl(.62, .18, 16, M('#8b877f', .9)).at(0, .09, 0)); m.add(cyl(.17, 1.4, 10, GALV).at(0, .8, 0)); m.add(box(.5, .5, .7, GALVD, .05).at(0, 1.55, .1)); R, d = 1.7, .52; w = M('#e6e6e2', .4); pf = [(R * t, d * t * t) for t in np.linspace(0, 1, 7)]; a = lathe(pf, 26, w, sharp=80); b = a.copy(); b.warp(lambda x, y, z: (x, y - .05, z)); b.mat(GALV); a.bm.normal_update()
    if sum(f.normal.y for f in a.bm.faces) < 0: bmesh.ops.reverse_faces(a.bm, faces=a.bm.faces)
    b.bm.normal_update(); bmesh.ops.reverse_faces(b.bm, faces=b.bm.faces) if sum(f.normal.y for f in b.bm.faces) > 0 else None
    q = a.join(b).join(lathe([(R, d - .05), (R + .03, d - .02), (R, d)], 26, GALVD)); X = lambda p: p.rot('X', -48).at(0, 1.85, -.25); m.add(X(q)); [m.add(X(tube([(R * .86 * math.cos(t), d * .74, R * .86 * math.sin(t)), (0, 1.5, 0)], .025, 4, GALVD))) for t in (.5, 2.6, 4.7)]; m.add(X(cyl(.13, .34, 10, GALVD).at(0, 1.5, 0))); return m
def vent():
    m = Model('vent'); m.add(box(1.5, .42, 1.5, GALVD, .03).at(0, .21, 0)); m.add(lathe([(.50, .42), (.50, 1.0), (.62, 1.06), (.66, 1.2), (.66, 1.45), (.40, 1.66), (0, 1.74)], 20, [GALV, GALV, FAN, GALV, GALV, GALV])); [m.add(prism([(.60, 0), (.69, .02), (.69, .04), (.60, .03)], .40, GALV, 'y').at(0, 1.26, 0).rot('Y', i * 22.5)) for i in range(16)]
    for x, z, h, r in ((1.35, .35, 1.5, .13), (1.35, -.35, 1.1, .10)): m.add(cyl(r, h, 9, GALV).at(x, h / 2, z)); m.add(lathe([(r * 2., -.14), (0, .10)], 10, GALVD).at(x, h + .2, z)); m.add(lathe([(0, 0), (r * 2., 0)], 10, FAN).at(x, h + .06, z)); m.add(lathe([(r * 2, 0), (r, .16)], 9, TAR).at(x, 0, z)); [m.add(box(.015, .24, .03, GALVD).at(x + s * r * .9, h + .08, z)) for s in (1, -1)]
    return m
def helipad():
    m = Model('helipad'); n = 40; R = 7.5; m.add(lathe([(R, .55), (R, .85), (0, .85)], n, [GALVD, M('#33383c', .85)])); m.add(lathe([(0, .55), (R, .55)], n, TAR)); y = M('#f0c022', .7); w = M('#e9e6de', .7); red = M('#c4301c', .7)
    def ann(r0, r1, c, h): p = lathe([(r1, h), (r0, h)], n, c); m.add(p)
    ann(6.9, 7.45, red, .862); ann(4.9, 5.35, y, .862); [m.add(box(a, .012, b, w).at(x, .862, z)) for a, b, x, z in ((.75, 4.8, -1.45, 0), (.75, 4.8, 1.45, 0), (2.2, .75, 0, 0))]
    for i in range(12): a = i * math.pi / 6; m.add(tube([(R * .72 * math.cos(a), 0, R * .72 * math.sin(a)), (R * .86 * math.cos(a), .55, R * .86 * math.sin(a))], .10, 5, GALVD)); m.add(cyl(.12, .10, 8, glow('#3bff8a', .55)).at(R * .955 * math.cos(a), .91, R * .955 * math.sin(a)))
    k = 24; [m.add(tube([(R * .99 * math.cos(a), .60, R * .99 * math.sin(a)), (R * 1.13 * math.cos(a), .52, R * 1.13 * math.sin(a))], .035, 3, GALVD)) for a in np.arange(k) * 2 * math.pi / k]; m.add(torus(R * 1.13, .04, n, 4, YEL).at(0, .52, 0)); m.add(torus(R * 1.06, .02, n, 3, GALVD).at(0, .56, 0)); m.add(box(1.4, .85, 1.6, GALVD, .02).at(R + .4, .42, 0)); return m
def skylight():
    m = Model('skylight'); m.add(box(4.2, .4, 2.6, GALV, .03).at(0, .2, 0)); g = M('#24404c', .04); b = prism([(-1.2, .40), (1.2, .40), (0, 1.35)], 3.9, g, 'x'); b.mat(GALV, lambda f: abs(f.normal.x) > .9); m.add(b); lit = glow('#ffcf8a', .045)
    for s in (1, -1):
        for i in range(6): x = -1.95 + i * .78; m.add(tube([(x, .41, s * 1.2), (x, 1.37, 0)], .035, 4, GALVD))
        m.add(tube([(-1.95, .42, s * 1.2), (1.95, .42, s * 1.2)], .04, 4, GALVD)); d = V((0, .95, -s * 1.2)).normalized(); nn = V((0, 1.2, s * .95)).normalized(); q = Part()
        for i in (1, 3): x0, x1 = -1.95 + i * .78 + .06, -1.95 + (i + 1) * .78 - .06; A = V((x0, .40, s * 1.2)) + d * .12 + nn * .012; B = V((x1, .40, s * 1.2)) + d * .12 + nn * .012; q.poly([A, B, B + d * 1.24, A + d * 1.24] if s < 0 else [B, A, A + d * 1.24, B + d * 1.24], lit)
        q.bm.normal_update()
        for f in q.bm.faces:
            if f.normal.y < 0: f.normal_flip()
        m.add(q)
    m.add(tube([(-1.95, 1.37, 0), (1.95, 1.37, 0)], .05, 5, GALVD)); return m

def cranetop():
    """Ship-to-shore gantry head: long outreach to +Z (the sea), short backreach, A-frame, stays, cab and a container on the spreader. Origin = top of the legs."""
    m = Model('cranetop'); O, B, c, w = 46., 17., CRANE, CRW; bx = 2.2
    for x in (-bx, bx):
        m.add(box(.62, 1.5, O + B, c, .06).at(x, 1.6, (O - B) / 2)); m.add(box(.95, .10, O + B, w).at(x, 2.40, (O - B) / 2))
        for i in range(21): z = -B + 1.5 + i * 3.0; m.add(tube([(x * 1.21, 2.45, z), (x * 1.21, 3.35, z)], .025, 3, YEL)) if z < O else None
        m.add(tube([(x * 1.21, 3.35, -B), (x * 1.21, 3.35, O)], .03, 4, YEL)); m.add(tube([(x * 1.7, 0, -5.5), (x * .55, 17., .6)], [.42, .30], 6, c)); m.add(tube([(x * 1.7, 0, 5.5), (x * .55, 17., .9)], [.42, .30], 6, c)); m.add(tube([(x * 1.35, 5.2, -3.6), (x * 1.35, 5.2, 3.7)], .18, 5, c))
        for z in (O * .52, O * .94): m.add(tube([(x * .5, 17., .7), (x, 2.4, z)], .11, 5, w))
        m.add(tube([(x * .5, 17., .7), (x, 2.4, -B * .92)], .14, 5, w))
    for z in np.arange(-B + 1, O + 1, 5.2): m.add(box(bx * 2, .30, .30, c).at(0, 1.25, z))
    m.add(box(5.4, .5, .7, c, .05).at(0, 17.1, .7)); m.add(box(7.0, 1.3, 1.4, c, .08).at(0, .0, -6.0)); m.add(box(7.0, 1.3, 1.4, c, .08).at(0, .0, 6.0)); [m.add(ico(.26, 1, M('#ff2a1a', .3, 0, 0, BEACON)).at(*p)) for p in ((0, 17.7, .7), (0, 2.8, O), (0, 2.8, -B))]
    h = box(5.0, 3.4, 7.2, w, .10).at(0, 4.2, -11.2); h.imprint(rect(-20, 2.9, 20, 3.4), 'x', 0, c, facing=-2, where=lambda f: abs(f.normal.y) < .5); [h.imprint(rect(-14 + i * 1.5, 4.0, -13.1 + i * 1.5, 4.9), 'x', s, FAN, facing=.5) for i in range(4) for s in (1, -1)]; m.add(h); m.add(box(1.6, .5, 2.2, GALVD, .04).at(0, 6.1, -11))
    zt = 19.; m.add(box(5.2, .8, 4.6, GALVD, .06).at(0, .55, zt)); [m.add(cyl(.42, .3, 10, STEEL, 'x').at(x, .85, zt + z)) for x in (-1.4, 1.4) for z in (-1.4, 1.4)]; k = hull([(zt + 2.4, -2.3), (zt + 2.7, -.2), (zt + 5.0, -.2), (zt + 5.4, -1.0), (zt + 4.6, -2.3)], 2.0, w, .08, 1); k.imprint([(zt + 2.7, -1.5), (zt + 4.9, -1.5), (zt + 5.0, -.5), (zt + 2.9, -.5)], 'x', 0, GLASS, facing=-2, where=lambda f: abs(f.normal.x) > .5); k.imprint(rect(-.8, -1.9, .8, -.4), 'z', 1, WARM_, facing=.1); m.add(k)
    yb = -15.; [m.add(tube([(x, .2, zt + z), (x * .85, yb + 1.5, zt + z * .9)], .035, 3, BLACK)) for x in (-1.2, 1.2) for z in (-1.4, 1.4)]; m.add(box(2.6, .45, 12.2, YEL, .06).rot('Y', 90).at(0, yb + 1.2, zt)); m.add(box(2.2, .7, 3.2, YEL, .06).at(0, yb + 1.7, zt)); q = box(12.2, 2.6, 2.44, M('#1f7a9c', .5), .05).at(0, yb - .4, zt)
    for i in range(20):
        for s in (1, -1): q.imprint(rect(-5.8 + i * .59, yb - 1.5, -5.52 + i * .59, yb + .7), 'z', s, M('#16607c', .55), facing=.5)
    m.add(q); [m.add(box(.12, 2.7, .12, GALVD).at(6.02 * a, yb - .4, zt + 1.18 * b)) for a in (1, -1) for b in (1, -1)]; return m
from trucks import hull
WARM_ = glow('#ffcf8a', .16)

def donut():
    """World's Largest. Stands on its rim, hole axis = Z, iced on both faces with a band of dough between."""
    m = Model('donut'); R, r = 5.6, 3.; nu, nv = 112, 34
    lump = lambda a: 1 + .012 * math.sin(3 * a + 1) + .008 * math.sin(7 * a); d = Part(sharp=80); base = M('#b8702c', .62)
    ring = [[d.bm.verts.new(((R + r * lump(u) * math.cos(v)) * math.cos(u), (R + r * lump(u) * math.cos(v)) * math.sin(u), r * .93 * math.sin(v))) for v in (2 * math.pi * j / nv for j in range(nv))] for u in (2 * math.pi * i / nu for i in range(nu))]
    for i in range(nu):
        for j in range(nv): d.bm.faces.new((ring[i][j], ring[(i + 1) % nu][j], ring[(i + 1) % nu][(j + 1) % nv], ring[i][(j + 1) % nv]))
    d.mat(base); d.smooth()
    def crumb(P, N):                                       # pale fry line round the outside, browner on the shoulders
        rr = np.hypot(P[..., 0], P[..., 1]); v = np.arctan2(P[..., 2] / .93, rr - R); b = np.exp(-(v / .20) ** 2); return np.stack([1 + .42 * b, 1 + .95 * b, 1 + 1.9 * b], -1) * (1 + .22 * fbm(P * 1.1, 1., 3)[..., None])
    m.add(d, tint=crumb); pink = M('#ff5fa8', .16)
    wave = lambda u, s, q: .16 * math.sin(u * 7 + q) + .13 * math.sin(u * 11 + 2.1 * q + s) + .10 * math.sin(u * 17 + s * 4)
    drip = lambda u, q: sum(h * math.exp(-(((u - c + math.pi) % (2 * math.pi) - math.pi) / w) ** 2) for c, w, h in ((-.9 + q, .055, .30), (.35 + q, .07, .36), (1.5 - q, .05, .26), (2.7 + q, .065, .34), (4.0 - q, .055, .28), (4.9 + q, .06, .32)))
    lim = {}
    for s in (1, -1):
        ic = Part(sharp=80); K = 22; rows = []
        for i in range(nu * 2):
            u = math.pi * i / nu; out = math.radians(66) + wave(u, 0, s) * .8 + drip(u, s * .3); inn = math.radians(74) + wave(u, 2, s) * .7; row = []
            for j in range(K + 1):
                t = j / K; t = .5 - .5 * math.cos(math.pi * t); v = math.pi / 2 - out + (out + inn) * t; e = min(t * (out + inn), (1 - t) * (out + inn)); th = .20 * math.sqrt(max(0, 1 - (1 - min(1, e / .13)) ** 2)) + .055 * math.exp(-((e - .15) / .10) ** 2) - .05 * (1 if j in (0, K) else 0); rr = r * lump(u) + th
                row.append(ic.bm.verts.new(((R + rr * math.cos(v)) * math.cos(u), (R + rr * math.cos(v)) * math.sin(u), s * (rr * math.sin(v) - r * .07 * math.sin(v)))))
            rows.append(row)
        for i in range(nu * 2):
            for j in range(K): q = (rows[i][j], rows[(i + 1) % (nu * 2)][j], rows[(i + 1) % (nu * 2)][j + 1], rows[i][j + 1]); ic.bm.faces.new(q if s > 0 else q[::-1])
        ic.mat(pink); ic.smooth(); m.add(ic, tint=lambda P, N: 1 + .06 * fbm(P * .8, 1.)[..., None])
    rnd = random.Random(12); cs = [M(c, .22) for c in ('#ffffff', '#ffd21a', '#28c4f0', '#7be03a', '#ff3b2e', '#7a4dff')]; put = []
    while len(put) < 210:                                  # sprinkles, spaced so none overlap
        s = rnd.choice((1, -1)); u = rnd.uniform(0, 2 * math.pi); v = math.pi / 2 + rnd.uniform(-.72, .88); rr = r + .23; p = V(((R + rr * math.cos(v)) * math.cos(u), (R + rr * math.cos(v)) * math.sin(u), s * (rr - .21) * math.sin(v)))
        if any((p - o).length < .74 for o in put): continue
        put.append(p); n = V((math.cos(v) * math.cos(u), math.cos(v) * math.sin(u), s * math.sin(v))).normalized(); t = n.cross(V((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1)))).normalized() * .30; m.add(tube([p - t, p - t * .82, p + t * .82, p + t], [.05, .105, .105, .05], 6, cs[len(put) % 6], up=tuple(n)))
    return m

D = lambda k, f, cap: [(f'd_{k}{v}', ((lambda v=v: f(v)), dict(pack='city', cap=cap, ao=dict(ao=.5, ground=False)))) for v in range(3)]
Rf = lambda f, a, cap=1800: ('r_' + f.__name__, (f, dict(pack='city', cap=cap, ao=dict(ao=a))))
MODELS = dict(D('slab', slab, 190) + D('rebar', rebar_, 220) + D('brick', brick, 200) + D('panel', panel, 180) + D('beam', beam, 180) + D('glass', glass, 40) + D('wheel', wheel, 320)
    + [Rf(ac, .8, 1300), Rf(watertank, 1.2, 1100), Rf(antenna, .5, 900), Rf(dish, .8, 900), Rf(vent, .6, 800), Rf(helipad, .8, 1100), Rf(skylight, .6, 400)]
    + [('cranetop', (cranetop, dict(pack='city', cap=2200, ao=dict(ao=2.5, ground=False)))), ('donut', (donut, dict(pack='city', cap=11000, ao=dict(ao=2., ground=False))))])
