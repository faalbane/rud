"""Passenger cars: a Catmull-Clark body shell and greenhouse whose windows, lamps, grilles and panel gaps are knife-cut into the surface."""
from kit import *

def wheel(r, w, style='alloy', n=16):
    """Wheel centred on its hub, outer face towards +X."""
    h = w / 2; k = seg(n, 7)
    rim = {'alloy': ALU, 'dark': M('#5a5d62', .3, .9), 'steel': M('#b9bcc0', .4, .8), 'white': M('#c9c8c2', .5), 'black': DSTEEL}[style]
    dish = M('#101113', .6, .5)
    if LOD:
        return lathe([(r, -h), (r, h), (r * .68, h), (0, h)], k, [RUBBER, RUBBER, rim if style != 'dark' else dish], 'x')
    p = lathe([(0, -h + .03), (r * .66, -h), (r * .96, -h), (r, -h + .035), (r, h - .035), (r * .95, h), (r * .70, h + .004)], k, [UNDER] + [RUBBER] * 5, 'x', sharp=50)
    if style in ('steel', 'white', 'black'):       # truck wheel: deep steel dish, hub, bolt circle
        p.join(lathe([(r * .70, h + .004), (r * .66, h + .012), (r * .62, h - .02), (r * .55, h - .10), (r * .34, h - .085), (r * .30, h - .02), (r * .17, h + .01), (0, h + .015)], k, [rim] * 5 + [ALU, ALU], 'x', sharp=35))
        p.join(lathe([(r * .47, h - .096), (r * .43, h - .092)], 8, dish, 'x'))
        return p
    p.join(lathe([(r * .70, h + .004), (r * .665, h + .008), (r * .645, h - .015), (r * .60, h - .075), (0, h - .06)], k, [rim, rim, rim, dish], 'x', sharp=35))
    ns = 5 if style == 'alloy' else 10; wo, wi = (.105, .16) if ns == 5 else (.045, .075)
    s = Part(sharp=30)
    for i in range(ns):
        a = 2 * math.pi * i / ns; d, t = V((0, math.cos(a), math.sin(a))), V((0, -math.sin(a), math.cos(a)))
        q = lambda rr, ww, x: V((x, 0, 0)) + d * rr * r + t * ww * r
        A, B, C, D = q(.10, -wi * .7, h - .012), q(.10, wi * .7, h - .012), q(.655, wo, h - .004), q(.655, -wo, h - .004)
        E_, F_, G, H_ = q(.10, -wi, h - .06), q(.10, wi, h - .06), q(.655, wo * 1.2, h - .05), q(.655, -wo * 1.2, h - .05)
        for f in ((A, D, C, B), (A, E_, H_, D), (B, C, G, F_)): s.poly(f, rim)
    p.join(s); p.join(lathe([(r * .15, h - .03), (r * .13, h - .004), (0, h + .002)], 8, [rim, dish], 'x'))
    return p

def shell(st, top, belt, half, yb, setb_f, setb_r, sweep, boxy=0., mid=.52, crease=.55, sub=1):
    """Lower body cage. st: station z's. top/belt/half/yb: curves of z. setb_*: z setback per section level at nose/tail."""
    p = Part(); bm = p.bm; R = []
    for k, z in enumerate(st):
        w, b, t, y0 = float(half(z)), float(belt(z)), float(top(z)), float(yb(z)); m = y0 + (b - y0) * mid
        q = boxy; s = [(0, y0), ((.80 + .07 * q) * w, y0), ((.965 + .02 * q) * w, y0 + .11), (w, m), ((.985 + .012 * q) * w, b - .085 + .03 * q), ((.90 + .055 * q) * w, b), ((.60 + .12 * q) * w, b + (t - b) * .8), (0, t)]
        e = setb_f if k == 0 else [-q for q in setb_r] if k == len(st) - 1 else None
        dz = [0] * 8 if e is None else e; sg = 1 if k == 0 else -1
        cz = lambda j, x, z=z, dz=dz, sg=sg, w=w, e=e: z + dz[j] + (sg * sweep * (abs(x) / w) ** 2 if e is not None else 0)
        L_ = [bm.verts.new((-x, y, cz(j, x))) for j, (x, y) in enumerate(s) if 0 < j < 7]; Rr = [bm.verts.new((x, y, cz(j, x))) for j, (x, y) in enumerate(s) if 0 < j < 7]
        c0, c7 = bm.verts.new((0, s[0][1], cz(0, 0))), bm.verts.new((0, s[7][1], cz(7, 0)))
        R.append((c0, Rr, c7, L_, s, cz))
    loop = lambda q: [q[0], *q[1], q[2], *q[3][::-1]]
    for a, b in zip(R, R[1:]):
        A, B = loop(a), loop(b)
        for i in range(14): bm.faces.new((A[i], A[(i + 1) % 14], B[(i + 1) % 14], B[i]))
    for q, front in ((R[0], 1), (R[-1], 0)):
        c0, Rr, c7, L_, s, cz = q; col = [c0] + [bm.verts.new((0, s[j][1], cz(j, 0))) for j in range(2, 6)] + [c7]
        for j in range(5):
            for f in ((L_[j], L_[j + 1], col[j + 1], col[j]), (col[j], col[j + 1], Rr[j + 1], Rr[j])): bm.faces.new(f if front else f[::-1])
    p.fixn()
    cl = {frozenset((a[s][3], b[s][3])): crease for a, b in zip(R, R[1:]) for s in (1, 3)}
    if boxy:
        cl.update({frozenset((a[s][4], b[s][4])): .45 * boxy for a, b in zip(R, R[1:]) for s in (1, 3)})
        for q in (R[0], R[-1]):
            for s in (1, 3): cl.update({frozenset((q[s][j], q[s][j + 1])): .5 * boxy for j in range(5)})
    p.subsurf(sub, lambda e: cl.get(frozenset(e.verts), 0))
    return p.mat(PAINT)

def cabin(zA, zB, zC, zD, wb, wt, belt, H, sub=1, bow=.16, side=(0, .33, .66, 1), yt=None, tail=.05, bulge=.02, cr=0.):
    """Greenhouse cage: windshield A(base)->B(top), roof B->C, backlight C->D(base)."""
    p = Part(); bm = p.bm; lv = []
    for t in (0, .5, 1):
        za, zd = zA + (zB - zA) * t, zD + (zC - zD) * t; w = wb + (wt - wb) * t + (bulge if t == .5 else 0); bw = bow * (1 - t * .55)
        s0, s3 = za + bw + .13, zd - .15 - tail
        pts = [(0, za), (w * .80, za + bw * .62)] + [(w, s0 + (s3 - s0) * q) for q in side] + [(w * .80, zd - tail * .6), (0, zd)]
        Y = lambda z: float(belt(z)) - .05 if t == 0 else None
        ys = []
        for x, z in pts:
            yb_ = float(belt(z)) - .05; yt_ = (H - .055 if yt is None else float(yt(z)) - .055) + (.03 if x == 0 else 0); ys.append(yb_ + (yt_ - yb_) * t)
        half = [bm.verts.new((x, y, z)) for (x, z), y in zip(pts, ys)]
        lv.append(half + [bm.verts.new((-x, y, z)) for (x, z), y in list(zip(pts, ys))[-2:0:-1]])
    n = len(lv[0]); h = len(side) + 4
    for a, b in zip(lv, lv[1:]):
        for i in range(n): bm.faces.new((a[i], b[i], b[(i + 1) % n], a[(i + 1) % n]))
    top = lv[2]; C = []
    for i in range(2, h - 2): v = top[i]; C.append(bm.verts.new((0, H if yt is None else float(yt(v.co.z)), v.co.z)))
    for s in (1, -1):
        q = lambda i: top[i % n] if s > 0 else top[(-i) % n]
        fs = [(top[0], q(1), q(2), C[0])] + [(C[i], q(2 + i), q(3 + i), C[i + 1]) for i in range(len(C) - 1)] + [(C[-1], q(h - 3), q(h - 2), top[h - 1])]
        for f in fs: bm.faces.new(f if s > 0 else f[::-1])
    p.fixn()
    if sum(f.normal.y * f.calc_area() for f in bm.faces) < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    ring = {frozenset((top[i], top[(i + 1) % n])) for i in range(n)} | {frozenset((a[i], b[i])) for a, b in zip(lv, lv[1:]) for i in (h - 2, n - h + 2)}
    return p.subsurf(sub, (lambda e: cr if frozenset(e.verts) in ring else 0) if cr else None).mat(PAINT)

def arches(p, zs, r, y, xin, W, flare=None, grow=.055, n=10):
    """Cut wheel arches through the shell and line them."""
    for z in zs:
        for s in (1, -1):
            circ = lambda R: [(z + R * math.cos(a), y + R * math.sin(a)) for a in [math.radians(-28 + 236 * i / seg(n, 6)) for i in range(seg(n, 6) + 1)]] + [(z - R * .5, y - R), (z + R * .5, y - R)]
            only = lambda f: f.calc_center_median().x * s > xin
            if flare is not None: p.imprint(circ(r + grow + .06), 'x', s, flare, facing=.05, where=only)
            F = p.imprint(circ(r + grow), 'x', 0, UNDER, facing=-2, where=only)
            ed = [e for f in F for e in f.edges]; bd = [e for e in set(ed) if sum(1 for f in e.link_faces if f in set(F)) == 1 and len(e.link_faces) == 2]
            p.kill(F); bd = [e for e in bd if e.is_valid]
            if LOD: continue
            ex = bmesh.ops.extrude_edge_only(p.bm, edges=bd)['geom']
            for g in ex:
                if isinstance(g, bmesh.types.BMFace): g[p.m] = UNDER; g[p.fx] = 0
                elif isinstance(g, bmesh.types.BMVert): g.co.x = s * xin

def lamp_set(p, poly, side, base, core=None, corem=None, rim=None, f=.12):
    for s in (1, -1):
        P = [(x * s, y) for x, y in poly]; p.imprint(P, 'z', side, base, facing=f, inset=0 if LOD or rim is None else .012, rim=rim)
        for c in core or []: p.imprint([(x * s, y) for x, y in c], 'z', side, corem, facing=f)

CARS = {
 'sedan': dict(L=4.8, W=1.86, H=1.45, ax=(-1.45, 1.40), wr=.335,
    st=[-2.4, -2.24, -1.9, -1.45, -1.02, -.4, .3, .9, 1.40, 1.85, 2.24, 2.4],
    top=[(-2.4, .68), (-2.2, .745), (-1.7, .83), (-1.0, .93), (0, .97), (1.2, 1.0), (1.7, 1.045), (2.3, 1.05), (2.4, 1.0)],
    belt=[(-2.4, .60), (-2.1, .70), (-1.5, .795), (-.9, .87), (.4, .93), (1.5, .97), (2.2, .965), (2.4, .90)],
    half=[(-2.4, .77), (-2.24, .84), (-1.9, .895), (-1.45, .92), (0, .93), (1.4, .925), (1.9, .885), (2.24, .82), (2.4, .74)],
    cab=dict(zA=-1.06, zB=-.18, zC=.92, zD=1.74, wb=.81, wt=.62), pil=(.36, 1.13), nose='slim', tail='bar'),
 'hatch': dict(L=4.1, W=1.78, H=1.5, ax=(-1.26, 1.32), wr=.32,
    st=[-2.05, -1.9, -1.62, -1.26, -.9, -.3, .4, .95, 1.32, 1.68, 1.94, 2.05],
    top=[(-2.05, .72), (-1.9, .79), (-1.5, .88), (-.95, .98), (0, 1.0), (1.6, 1.04), (2.05, 1.02)],
    belt=[(-2.05, .64), (-1.8, .74), (-1.3, .83), (-.8, .90), (.4, .96), (1.5, 1.02), (2.05, .98)],
    half=[(-2.05, .75), (-1.9, .82), (-1.6, .87), (-1.26, .885), (0, .89), (1.4, .885), (1.75, .86), (1.95, .81), (2.05, .74)],
    cab=dict(zA=-1.05, zB=-.30, zC=1.42, zD=1.98, wb=.775, wt=.60, tail=.03), pil=(.28, 1.0), nose='round', tail='tall'),
 'suv': dict(L=4.95, W=2.0, H=1.82, ax=(-1.50, 1.46), wr=.385,
    st=[-2.475, -2.34, -2.0, -1.50, -1.05, -.4, .3, 1.0, 1.46, 1.95, 2.35, 2.475],
    top=[(-2.475, .94), (-2.3, 1.02), (-1.7, 1.08), (-1.1, 1.14), (0, 1.16), (1.8, 1.18), (2.475, 1.14)],
    belt=[(-2.475, .86), (-2.2, .95), (-1.5, 1.02), (-.9, 1.06), (.4, 1.10), (1.6, 1.13), (2.475, 1.08)],
    half=[(-2.475, .88), (-2.33, .94), (-2.0, .98), (-1.5, .995), (0, 1.0), (1.5, .995), (2.0, .97), (2.33, .91), (2.475, .84)],
    cab=dict(zA=-1.14, zB=-.46, zC=2.02, zD=2.40, wb=.90, wt=.755, tail=.02, cr=.35), pil=(.30, 1.12), nose='bold', tail='tall', yb=.24, clad=True, rails=True, boxy=.7, sweep=.13),
 'sports': dict(L=4.55, W=2.0, H=1.18, ax=(-1.32, 1.36), wr=.35,
    st=[-2.275, -2.1, -1.75, -1.32, -.85, -.3, .35, .9, 1.36, 1.8, 2.12, 2.275],
    top=[(-2.275, .42), (-2.0, .52), (-1.4, .68), (-.9, .76), (0, .80), (.9, .88), (1.6, .90), (2.275, .84)],
    belt=[(-2.275, .40), (-2.0, .52), (-1.4, .72), (-.9, .74), (0, .78), (.9, .87), (1.4, .90), (2.0, .85), (2.275, .78)],
    half=[(-2.275, .72), (-2.1, .86), (-1.75, .96), (-1.32, .985), (-.3, .935), (.4, .95), (1.2, 1.0), (1.8, .985), (2.1, .92), (2.275, .84)],
    cab=dict(zA=-1.34, zB=-.28, zC=.34, zD=1.72, wb=.80, wt=.52, bow=.26), pil=(.46,), nose='wedge', tail='blade', yb=.13, wst='dark'),
 'pickup': dict(L=5.6, W=2.02, H=1.9, ax=(-1.78, 1.72), wr=.40,
    st=[-2.8, -2.66, -2.3, -1.78, -1.25, -.6, .1, .75, 1.72, 2.2, 2.68, 2.8],
    top=[(-2.8, 1.0), (-2.6, 1.09), (-1.9, 1.15), (-1.3, 1.19), (0, 1.2), (2.8, 1.2)],
    belt=[(-2.8, .92), (-2.5, 1.03), (-1.8, 1.10), (-1.0, 1.13), (.4, 1.16), (2.8, 1.18)],
    half=[(-2.8, .93), (-2.65, .97), (-2.3, 1.0), (-1.78, 1.005), (0, 1.01), (2.2, 1.005), (2.65, .985), (2.8, .95)],
    cab=dict(zA=-1.34, zB=-.70, zC=.80, zD=1.02, wb=.91, wt=.755, tail=.01, cr=.45), pil=(-.02, .66), nose='bold', tail='truck', yb=.30, clad=True, bed=True, sweep=.08, boxy=1.),
}
CARS['taxi'] = {**CARS['sedan'], 'L': 4.9, 'W': 1.88, 'H': 1.5, 'nose': 'slim', 'wst': 'steel', 'tail': 'split'}
CARS['police'] = {**CARS['sedan'], 'L': 5.0, 'W': 1.92, 'H': 1.47, 'nose': 'bold', 'wst': 'steel', 'tail': 'split'}

def stretch(c, d, at=.2):
    """Limo: insert d metres of cabin behind the B pillar."""
    s = lambda z: z + (d / 2 if z > at else -d / 2); k = lambda ks: [(s(z), v) for z, v in ks]
    return {**c, 'L': c['L'] + d, 'ax': tuple(map(s, c['ax'])), 'st': sorted([s(z) for z in c['st']] + [-d / 4, d / 4]), 'top': k(c['top']), 'belt': k(c['belt']), 'half': k(c['half']),
            'cab': {**c['cab'], **{q: s(c['cab'][q]) for q in ('zA', 'zB', 'zC', 'zD')}, 'side': (0, .2, .4, .6, .8, 1)}}

def car(name, c=None):
    c = c or CARS[name]; m = Model(name); L, W, H = c['L'], c['W'], c['H']; h = L / 2; l0 = c['st'][-1]; sx = L / 2 / l0
    if LOD: c = {**c, 'st': [z for i, z in enumerate(c['st']) if i not in (1, 4, 6, len(c['st']) - 5, len(c['st']) - 2)]}
    c = {**c, 'st': [z * sx for z in c['st']], 'ax': tuple(z * sx for z in c['ax'])}; K = lambda k: curve([(z * sx, v) for z, v in c[k]])
    cb = {**c['cab'], **{q: c['cab'][q] * sx for q in ('zA', 'zB', 'zC', 'zD')}}; pil = [z * sx for z in c['pil']]
    top, belt, half = K('top'), K('belt'), K('half'); yb0 = c.get('yb', .19); wr = c['wr']; nose, tail = c['nose'], c['tail']
    yb = curve([(-h, yb0 + .05), (-h + .5, yb0), (h - .6, yb0 + .02), (h, yb0 + .10)])
    f0 = {'slim': [.16, .12, .03, 0, .06, .10, .10, .06], 'round': [.12, .08, .02, 0, .05, .10, .12, .08], 'bold': [.12, .08, .01, 0, 0, .02, .03, .02], 'wedge': [.10, .04, 0, .03, .14, .20, .18, .10]}[nose]
    r0 = {'bar': [.16, .10, .02, 0, .02, .06, .07, .05], 'split': [.16, .10, .02, 0, .02, .06, .07, .05], 'tall': [.14, .08, .02, 0, .02, .04, .04, .03], 'blade': [.20, .12, .04, 0, .02, .03, .02, .0], 'truck': [.06, .03, .0, 0, 0, .0, .0, .0]}[tail]
    b = shell(c['st'], top, belt, half, yb, f0, r0, c.get('sweep', .18), c.get('boxy', 0.), sub=0 if LOD else 1)
    yt0 = max(v.co.y for v in b.bm.verts); b.fit((-W / 2, None, -h), (W / 2, None, h))
    B = lambda z: float(belt(z)); f = -1; r = 1; e = lambda t: W / 2 * t
    # ── front fascia
    y = B(-h + .2)
    dark = M('#0c0d0f', .22); lens = M('#1b1e22', .10)
    both = lambda P, ax, sd, mt, **k: [b.imprint([(x * q, v) for x, v in P], ax, sd, mt, **k) for q in (1, -1)]
    clad = PLASTIC if c.get('clad') else M('#1c1d1f', .6)
    skirt = yb0 + (.17 if c.get('clad') else .055)
    b.imprint(rect(-9, 0, 9, skirt), 'x', 0, clad, facing=-2)
    if nose == 'slim':
        b.imprint([(-.46, y - .10), (-.40, y - .20), (.40, y - .20), (.46, y - .10), (.42, y - .055), (-.42, y - .055)], 'z', f, dark, inset=.012, depth=.018, rim=CHROME)
        b.imprint([(-.62, .25), (.62, .25), (.52, .39), (-.52, .39)], 'z', f, BLACK, inset=.02, depth=.03, rim=BLACK)
        lamp_set(b, [(e(.50), y - .115), (e(1.02), y - .085), (e(1.02), y + .0), (e(.52), y - .055)], f, lens, [[(e(.55), y - .098), (e(1.0), y - .062), (e(1.0), y - .028), (e(.55), y - .068)]], LAMP)
    elif nose == 'round':
        b.imprint([(-.40, y - .13), (.40, y - .13), (.44, y - .08), (-.44, y - .08)], 'z', f, dark, inset=.01, depth=.01, rim=CHROME)
        b.imprint([(-.60, .27), (.60, .27), (.46, .44), (-.46, .44)], 'z', f, BLACK, inset=.02, depth=.03, rim=BLACK)
        lamp_set(b, [(e(.54), y - .15), (e(.98), y - .10), (e(1.02), y + .06), (e(.80), y + .05), (e(.56), y - .03)], f, lens, [[(e(.62), y - .11), (e(.84), y - .09), (e(.84), y + .02), (e(.62), y - .02)]], LAMP)
    elif nose == 'bold':
        gy = y - .30
        b.imprint([(-.50, gy), (.50, gy), (.56, gy + .08), (.56, y - .05), (-.56, y - .05), (-.56, gy + .08)], 'z', f, dark, inset=.025, depth=.03, rim=CHROME if name != 'police' else BLACK)
        for q in range(0 if LOD else 3): b.imprint(rect(-.52, gy + .055 + q * .07, .52, gy + .078 + q * .07), 'z', f, DSTEEL)
        b.imprint([(-.66, yb0 + .10), (.66, yb0 + .10), (.58, yb0 + .22), (-.58, yb0 + .22)], 'z', f, BLACK, inset=.02, depth=.03, rim=BLACK)
        lamp_set(b, [(e(.60), y - .21), (e(1.02), y - .20), (e(1.02), y - .035), (e(.60), y - .055)], f, lens, [[(e(.64), y - .185), (e(.90), y - .18), (e(.90), y - .08), (e(.64), y - .09)]], LAMP)
        both([(e(.80), yb0 + .13), (e(.93), yb0 + .13), (e(.93), yb0 + .20), (e(.80), yb0 + .20)], 'z', f, LAMP, facing=.1)
    else:
        both([(.30, .17), (.86, .17), (.88, .36), (.55, .33)], 'z', f, BLACK, inset=.015, depth=.05, rim=BLACK); b.imprint(rect(-.24, .16, .24, .24), 'z', f, BLACK)
        for s in (1, -1):
            b.imprint([(s * .50, -h + .30), (s * .86, -h + .52), (s * .90, -h + .78), (s * .62, -h + .52)], 'y', 1, lens, facing=.05)
            b.imprint([(s * .54, -h + .35), (s * .82, -h + .54), (s * .84, -h + .63), (s * .60, -h + .47)], 'y', 1, LAMP, facing=.05)
    # ── tail
    yr = B(h - .1); tl = TAILR
    if tail == 'bar':
        b.imprint(rect(-9, yr - .145, 9, yr - .045), 'z', r, REDLENS, facing=.12); b.imprint(rect(-9, yr - .118, 9, yr - .082), 'z', r, tl, facing=.12)
    elif tail == 'split':
        lamp_set(b, [(e(.52), yr - .17), (e(1.05), yr - .19), (e(1.05), yr - .02), (e(.52), yr - .04)], r, REDLENS, [[(e(.57), yr - .15), (e(1.02), yr - .16), (e(1.02), yr - .085), (e(.57), yr - .09)]], tl)
    elif tail == 'tall':
        lamp_set(b, [(e(.70), yr - .30), (e(1.04), yr - .32), (e(1.04), yr + .02), (e(.66), yr - .02), (e(.60), yr - .14)], r, REDLENS, [[(e(.74), yr - .20), (e(1.02), yr - .22), (e(1.02), yr - .03), (e(.70), yr - .05)]], tl)
    elif tail == 'truck':
        lamp_set(b, [(e(.86), yr - .42), (e(1.04), yr - .42), (e(1.04), yr - .06), (e(.86), yr - .06)], r, REDLENS, [[(e(.89), yr - .36), (e(1.02), yr - .36), (e(1.02), yr - .16), (e(.89), yr - .16)]], tl)
        b.line([(-e(.84), yr - .05), (-e(.84), yb0 + .36), (e(.84), yb0 + .36), (e(.84), yr - .05)], 'z', r, .014)
    else:
        b.imprint(rect(-e(.86), yr - .16, e(.86), yr - .02), 'z', r, dark, inset=.01, depth=.02, rim=BLACK); lamp_set(b, [(e(.40), yr - .115), (e(1.0), yr - .125), (e(1.0), yr - .075), (e(.40), yr - .085)], r, tl)
        b.imprint([(-.70, .16), (.70, .16), (.80, .38), (-.80, .38)], 'z', r, BLACK, inset=.02, depth=.04, rim=BLACK)
    if tail != 'blade': b.imprint([(-e(.72), yb0 + .06), (e(.72), yb0 + .06), (e(.64), yb0 + .2), (-e(.64), yb0 + .2)], 'z', r, clad)
    # ── gaps: doors, bonnet, boot
    zf, zr_ = c['ax']; zd0 = zf + wr + .17
    if name == 'limo': cuts = [zd0, pil[0], cb['zC'] - .95, cb['zC'] + .12]
    elif len(pil) > 1 and pil[1] - pil[0] > .5: cuts = [zd0, pil[0] + .02, pil[1] + .03]
    else: cuts = [zd0, pil[-1] + .08]
    ylo = skirt + .03
    if name == 'police':
        W1 = M('#e9ebee', .3); b.imprint([(cuts[0], ylo), (cuts[-1], ylo), (cuts[-1], 1.4), (cuts[0], 1.4)], 'x', 0, W1, facing=.0 if LOD else -2, where=lambda q: abs(q.normal.x) > .3)
        b.imprint(rect(-h + .5, .60, h - .4, .665), 'x', 0, M('#1c48c8', .3), facing=-2, where=lambda q: abs(q.normal.x) > .3)
        b.imprint(rect(-h + .5, .675, h - .4, .70), 'x', 0, M('#d9a514', .3), facing=-2, where=lambda q: abs(q.normal.x) > .3)
    if name == 'taxi':
        K0, K1 = M('#101010', .4), M('#f2f0ea', .35); n = 14; y0 = .665; zz = [cuts[0] - .06 + (cuts[-1] - cuts[0] + .12) * i / n for i in range(n + 1)]
        b.imprint(rect(zz[0], y0, zz[-1], y0 + .10), 'x', 0, K1, facing=-2, where=lambda q: abs(q.normal.x) > .3)
        for i in range(0 if LOD else n): b.imprint(rect(zz[i], y0 + .05 * (i % 2), zz[i + 1], y0 + .05 + .05 * (i % 2)), 'x', 0, K0, facing=-2, where=lambda q: abs(q.normal.x) > .3)
    for z in cuts: b.line([(z, ylo), (z, B(z) + .02)], 'x', 0, .014, facing=-2)
    b.line([(cuts[0], ylo), (cuts[-1], ylo)], 'x', 0, .014, facing=-2)
    hz = -h + (.30 if nose != 'wedge' else .95); hx = e(.66)
    for s in (1, -1): b.line([(s * hx * .86, hz), (s * hx, hz + .25), (s * hx * 1.04, cb['zA'] + .1)], 'y', 1, .014)
    b.line([(-hx * .86, hz), (hx * .86, hz)], 'y', 1, .014)
    if tail in ('bar', 'split'): [b.line([(s * e(.74), cb['zD'] - .1), (s * e(.72), h - .17)], 'y', 1, .013) for s in (1, -1)]
    if tail in ('bar', 'split', 'tall'): b.line([(-e(.58), yr - .15), (-e(.56), yb0 + .30), (e(.56), yb0 + .30), (e(.58), yr - .15)], 'z', r, .013)
    # ── remove what nobody sees, cut arches, drop into the model
    inside = lambda f: f.normal.y > .4 and cb['zA'] + .34 < f.calc_center_median().z < cb['zD'] - .22 and abs(f.calc_center_median().x) < cb['wb'] - .10
    if not c.get('bed'): b.bm.normal_update(); b.kill([q for q in b.bm.faces if inside(q)])
    b.kill([q for q in b.bm.faces if q.normal.y < -.93 and q.calc_center_median().y < yb0 + .07])
    arches(b, c['ax'], wr, wr, W / 2 - .30, W, PLASTIC if c.get('clad') else None)
    if c.get('bed'):   # load bed: recess the deck behind the cab
        F = b.imprint(rect(-W / 2 + .17, cb['zD'] + .02, W / 2 - .17, h - .14), 'y', 1, M('#1a1b1d', .8))
        r_ = bmesh.ops.extrude_face_region(b.bm, geom=F); vs = [g for g in r_['geom'] if isinstance(g, bmesh.types.BMVert)]
        b.kill([q for q in F if q.is_valid])
        for v in vs: v.co.y = .74
        for g in r_['geom']:
            if isinstance(g, bmesh.types.BMFace):
                g[b.fx] = 0
                for q in g.edges:
                    for w_ in q.link_faces: w_[b.fx] = 0 if abs(w_.normal.y) < .5 or w_ is g else w_[b.fx]; w_[b.m] = M('#1a1b1d', .8) if w_[b.fx] == 0 else w_[b.m]
    dirt = lambda P, N: 1 - .38 * np.clip((.62 - P[..., 1:2]) / .5, 0, 1) ** 2 * np.array([.85, .95, 1.1])
    m.add(b, tint=dirt)
    # ── greenhouse
    g = cabin(belt=belt, H=H, sub=0 if LOD else 1, **{**cb, **({'side': (0, .5, 1) if name != 'limo' else (0, 1)} if LOD else {})}); g.bm.normal_update()
    zA, zB, zC, zD, wb, wt = (cb[k] for k in ('zA', 'zB', 'zC', 'zD', 'wb', 'wt')); bow = cb.get('bow', .16); ty = H - .115
    side = lambda y0, fr, rr: [(zA + bow + .20 + fr, y0(zA + bow + .20)), (zD - .30 - rr, y0(zD - .3)), (zC - .10 - rr, ty), (zC - .5, ty + .022), (zB + bow * .45 + .30 + fr, ty + .012), (zB + bow * .45 + .13 + fr, ty - .012)]
    lo = lambda z: B(z) + .028
    wind = BLACK
    g.imprint(side(lambda z: B(z) - .06, -.05, -.055), 'x', 0, wind, facing=-2, where=lambda q: abs(q.normal.x) > .35)
    outline = side(lo, 0, 0); edges = [-9.] + pil + [9.]
    for a, d in zip(edges, edges[1:]):
        pw = .035; P = clip2(clip2(outline, 0, a + pw, 1), 0, d - pw, -1)
        if len(P) > 2: g.imprint(P, 'x', 0, GLASS, facing=-2, where=lambda q: abs(q.normal.x) > .35)
    yA, yD = B(zA) + .03, B(zD) + (.06 if tail != 'blade' else .02)
    xw = lambda y_, k=1.: (wb + (wt - wb) * (y_ - B(zA)) / (H - B(zA))) * k
    fz = dict(facing=.06, where=lambda q: q.calc_center_median().z < zB + .3); rz = dict(facing=.06, where=lambda q: q.calc_center_median().z > zC - .3)
    g.imprint([(-xw(yA, .91), B(zA) - .06), (xw(yA, .91), B(zA) - .06), (xw(H, .93), H - .055), (-xw(H, .93), H - .055)], 'z', f, wind, **fz)
    g.imprint([(-xw(yA, .855), yA), (xw(yA, .855), yA), (xw(H, .86), H - .095), (-xw(H, .86), H - .095)], 'z', f, GLASS, **fz)
    ytop = H - (.10 if tail != 'tall' else .17)
    if tail == 'blade':
        g.imprint([(-.62, zC + .28), (.62, zC + .28), (.52, zD - .1), (-.52, zD - .1)], 'y', 1, BLACK, facing=.2)
        for q in range(0 if LOD else 4): g.imprint(rect(-.5, zC + .36 + q * .2, .5, zC + .46 + q * .2), 'y', 1, GLASS, facing=.2)
        g.imprint([(-.46, H - .09), (.46, H - .09), (.5, H - .16), (-.5, H - .16)], 'z', r, GLASS, facing=.1)
    else:
        g.imprint([(-xw(yD, .90), yD - .04), (xw(yD, .90), yD - .04), (xw(H, .90), ytop + .035), (-xw(H, .90), ytop + .035)], 'z', r, wind, **rz)
        g.imprint([(-xw(yD, .85), yD), (xw(yD, .85), yD), (xw(H, .84), ytop), (-xw(H, .84), ytop)], 'z', r, GLASS, **rz)
    g.kill([q for q in g.bm.faces if q.normal.y < -.5]); m.add(g)
    # ── details
    m.add(box(W * .72, .05, L - 1.0, UNDER).at(0, yb0 + .035, 0))
    if not LOD:
        m.add(tube([(.25, yb0, -.6), (.25, yb0, 1.0), (.42, yb0 + .02, h - .12)], .035, 5, DSTEEL)); m.add(box(.7, .10, .34, DSTEEL, .03).at(-.1, yb0 + .02, h - .62))
        mz = zA + bow + .34; my = B(mz) + .10
        m.add(box(.17, .125, .10, PAINT, .032, 2).at(W / 2 + .005, my, mz).warp(lambda x, y, z: (x, y, z + (x - W / 2) * .35)), mirror=True)
        m.add(box(.14, .095, .012, GLASS).at(W / 2 + .005, my, mz + .062), mirror=True); m.add(box(.14, .035, .06, BLACK).at(W / 2 - .09, my - .055, mz), mirror=True)
        for z in cuts[1:]:
            if name != 'sports': m.add(box(.030, .026, .18, CHROME if name in ('limo', 'suv') else PAINT, .010).at(float(half(z)) * W / 2 / max(float(half(0)), .01) - .006, B(z) - .125, z - .16), mirror=True)
        m.add(box(.52, .135, .012, BLACK, .004).at(0, yb0 + (.29 if tail != 'tall' else .36), h - .012)); m.add(box(.46, .095, .012, PLATE).at(0, yb0 + (.29 if tail != 'tall' else .36), h - .003))
        m.add(box(.46, .10, .014, PLATE, .004).at(0, yb0 + (.235 if nose != 'wedge' else .16), -h - .004))
        for q in range(2): m.add(tube([(.12 - q * .55, B(zA) + .012, zA + .06 + q * .02), (.62 - q * .55, B(zA) + .10, zA + .20)], .009, 4, BLACK))
        for s in ((1, -1) if tail not in ('truck', 'blade') else (1,) if tail == 'truck' else (.35, -.35)): m.add(cyl(.042, .10, 8, CHROME, 'z').at(s * e(.60), yb0 + .09, h - .115))
    if c.get('rails'): m.add(tube([(wt - .03, H - .075, zB + .45), (wt - .02, H - .015, zB + .62), (wt - .02, H - .01, zC - .4), (wt - .03, H - .075, zC - .2)], .018, seg(5, 3), BLACK), mirror=True)
    if name in ('sedan', 'suv', 'hatch', 'limo') and not LOD: m.add(box(.05, .06, .16, PAINT, .02).at(0, H + .015, zC - .12))
    wst = c.get('wst', 'alloy')
    wp = wheel(wr, .225 if name != 'sports' else .29, wst); m.add(wp, mirror=True, lock=bool(LOD), spots=[T(W / 2 - .125 - (.03 if name == 'sports' else 0), wr, z) for z in c['ax']])
    extras(name, m, W, H, h, cb, B, yb0)
    return m

def clip2(P, ax, v, s):
    """Clip a convex 2D polygon to s*(p[ax]-v) >= 0."""
    o = []
    for a, b in zip(P, P[1:] + P[:1]):
        da, db = s * (a[ax] - v), s * (b[ax] - v)
        if da >= 0: o.append(a)
        if da * db < 0: t = da / (da - db); o.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    return o

def extras(name, m, W, H, h, cb, B, yb0):
    if name == 'taxi':
        zc = (cb['zB'] + cb['zC']) / 2 - .1; roof = H - .01
        m.add(prism([(-.17, 0), (.17, 0), (.13, .13), (-.13, .13)], .74, glow('#ffd98a', .30), 'x', .02).at(0, roof, zc)); m.add(box(.80, .025, .36, BLACK).at(0, roof, zc))
    if name == 'police':
        zc = cb['zB'] + .42; roof = H - .005
        m.add(box(1.16, .035, .20, BLACK, .01).at(0, roof + .012, zc))
        for s, col in ((1, '#ff0a12'), (-1, '#0a34ff')):
            m.add(box(.42, .085, .24, M(col, .2, 0, 0, BEACON), .025).at(s * .33, roof + .075, zc)); m.add(box(.10, .07, .22, M('#dfe8ff', .2, 0, 0, BEACON), .02).at(s * .06, roof + .07, zc))
        if not LOD:
            for s in (1, -1): m.add(tube([(s * .30, .30, -h - .05), (s * .30, .70, -h - .05)], .022, 5, BLACK))
            for y_ in (.40, .56): m.add(tube([(-.42, y_, -h - .05), (.42, y_, -h - .05)], .022, 5, BLACK))
            m.add(tube([(W / 2 - .12, B(cb['zA']) + .14, cb['zA'] + .2), (W / 2 - .02, B(cb['zA']) + .17, cb['zA'] + .17)], .035, 6, CHROME))
    if name == 'sports':
        m.add(box(1.62, .022, .27, BLACK, .008).rot('X', -6).at(0, 1.06, h - .22)); m.add(box(.02, .20, .20, BLACK).at(.55, .95, h - .24), mirror=True); m.add(box(.015, .10, .30, BLACK).at(.81, 1.05, h - .22), mirror=True)
        if not LOD:
            for q in range(5): m.add(box(.012, .09, .34, BLACK).at(-.4 + q * .2, .175, h - .16))
            for s in (1, -1): m.add(prism([(.32, .34), (.92, .40), (.92, .74), (.62, .70)], .03, BLACK, 'x').at(s * (W / 2 - .055), 0, 0))
        m.add(prism([(-.84, -h + .40), (-.66, -h + .13), (0, -h - .03), (.66, -h + .13), (.84, -h + .40)], .02, BLACK, 'y').at(0, .125, 0))

LIMO = stretch(CARS['sedan'], 3.8); LIMO.update(W=1.92, H=1.5, nose='bold', tail='split', pil=[-1.75, -.55, .65, 1.85])
CARS['limo'] = LIMO
MODELS = {n: ((lambda n=n: car(n)), dict(pack='city', lods=(0, 1), budget=400, cap=4000, lockglass='lamps', ao=dict(ao=1.1))) for n in CARS}
