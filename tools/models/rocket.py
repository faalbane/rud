"""The hero: a 46 x 4.6 m stainless booster, nose = -Z, and the three torn pieces it turns into (cut where the sim cuts it)."""
from kit import *

R0, L2 = 2.3, 23.; NOSE = -15.2; SKIRT = 19.9; CUTS = (-5., 9.5); OFFS = (-14., 2., 16.5)
SS = M('#c6c9cc', .26, 1); SS2 = M('#b9bcc0', .32, 1); WELD = M('#8f9296', .42, 1); WHT = M('#e6e5e0', .36); ORG = M('#ef4a12', .34); BLK = M('#141518', .42); FELT = M('#0c0c0d', .9); TI = M('#5d5b58', .42, .9); CARB = M('#1b1c1f', .38, .2); CU = M('#a8623a', .34, 1); PIPE = M('#a9adb1', .3, 1); SOOTY = M('#26231f', .7, .5); INNER = M('#6f7274', .5, .8); PRIMER = M('#6f7a3a', .7); COPV = M('#0f1012', .25)

def prof(z):
    """Hull radius: blunted ogive, cylinder, slight flare at the engine skirt."""
    if z < NOSE:
        t = (z + L2) / (NOSE + L2); return R0 * (max(0, 1 - (1 - t) ** 2.05)) ** .62
    return R0 + .10 * max(0, min(1, (z - 18.6) / 1.2)) ** 2
N = 96
def cyl_pt(z, a, h=0.): r = prof(z) + h; return (r * math.cos(a), r * math.sin(a), z)
def shield(z, a):
    """Is this point on the heat-shield side (belly = -Y)? a in radians."""
    d = abs((math.degrees(a) + 90 + 180) % 360 - 180); return d < (74 if z > NOSE else 74 + 14 * (NOSE - z) / 8) and z < 18.3
def livery(z, a):
    d = (math.degrees(a) + 360) % 360                 # 90 = top
    if z < -22.0: return BLK
    if shield(z, a): return FELT
    if -14.4 < z < -13.8 or 8.0 < z < 8.6: return ORG
    if -13.8 < z < -10.2: return WHT
    if -4.2 < z < -1.2: return BLK if (int(d // 22.5) + (z > -2.7)) % 2 else WHT              # roll pattern for the long-range cameras
    k = abs(d - 90) / 3.75
    if -10.2 < z < -4.2 and k < 2: return ORG
    if -1.2 < z < 8.0 and (k < 2 or 3 <= k < 4): return ORG
    if z > 17.6: return SS2
    return SS if int((z + 40) // 1.8) % 2 else SS2

def build(seams=True):
    m = Model('rocket'); edges = [-22., -14.4, -13.8, -10.2, -4.2, -2.7, -1.2, 8., 8.6, 17.6, 18.3, 18.6, 19.2, SKIRT]
    zs = sorted(set([round(-L2 + 7.8 * t ** 1.7, 3) for t in np.linspace(0, 1, 22)] + [round(z, 3) for z in np.arange(NOSE, 18.6, .62)])); zs = [z for z in zs if min(abs(z - e) for e in edges) > .22] + edges; zs = sorted(zs)
    # hull; normals are radial plus a little pressure-vessel wobble so reflections swim
    p = Part(); bm = p.bm; rings = []
    for z in zs:
        rr = [bm.verts.new((0, 0, z))] * N if prof(z) < 1e-4 else [bm.verts.new(cyl_pt(z, 2 * math.pi * i / N)) for i in range(N)]
        for i, v in enumerate(rr):
            a = 2 * math.pi * i / N; dz = .02; s = (prof(z + dz) - prof(max(z - dz, -L2))) / (2 * dz); w = V((math.cos(a), math.sin(a), 0)); bar = ((z + 40) / 1.8) % 1
            n = noise.noise_vector(V(v.co) * .95) * .016 + noise.noise_vector(V(v.co) * 2.7) * .007; n.z += .02 * (bar - .5) if z > NOSE else 0
            v[p.n] = (V((w.x, w.y, -s)).normalized() + n).normalized() if prof(z) > 1e-4 else V((0, 0, -1))
        rings.append(rr)
    for (za, A), (zb, B) in zip(zip(zs, rings), list(zip(zs, rings))[1:]):
        for i in range(N):
            j = (i + 1) % N; q = [A[i], A[j], B[j], B[i]]; q = [v for k, v in enumerate(q) if v not in q[:k]]
            f = bm.faces.new(q); f[p.m] = livery((za + zb) / 2, 2 * math.pi * (i + .5) / N); f[p.fx] = 1
    m.add(p)
    for z in np.arange(NOSE, 18.5, 1.8):                                              # circumferential welds, steel side only
        q = Part(sharp=80)
        for i in range(N):
            a, b = 2 * math.pi * i / N, 2 * math.pi * (i + 1) / N
            if shield(z, (a + b) / 2) or livery(z + .1, (a + b) / 2) in (WHT, ORG, BLK): continue
            for (d0, h0), (d1, h1) in (((-.045, .002), (0, .016)), ((0, .016), (.045, .002))): q.poly([cyl_pt(z + d0, a, h0), cyl_pt(z + d0, b, h0), cyl_pt(z + d1, b, h1), cyl_pt(z + d1, a, h1)], WELD)
        m.add(q)
    rnd = random.Random(11)
    q = Part(sharp=80)
    for k, z in enumerate(np.arange(NOSE, 18.5, 1.8)):                                 # vertical seams, staggered per barrel
        for a0 in (12, 57, 103, 148) if seams else ():
            a = math.radians(a0 + (k % 2) * 21)
            if shield(z + .9, a) or livery(z + .9, a) not in (SS, SS2): continue
            da = .014; q.poly([cyl_pt(z + .05, a - da, .006), cyl_pt(z + .05, a + da, .006), cyl_pt(min(z + 1.75, 18.4), a + da, .006), cyl_pt(min(z + 1.75, 18.4), a - da, .006)], WELD)
    m.add(q); tiles(m, rnd); fins(m); legs(m); raceways(m); engines(m); details(m)
    P, Nn, C, S, K = m.soup(); C, S = paint(P, C, S); m.P, m.N, m.C, m.S, m.K = [P], [Nn], [C], [S], [K]; return m

def tiles(m, rnd):
    """Hexagonal ceramic tiles as real geometry. Corner normals splay outwards, which reads as a rounded edge under the sun."""
    fl = .46; rc = fl / math.sqrt(3); row = fl * .8660254; P, Nn, C, S = [], [], [], []; z = -21.7; k = 0; ds = 0
    while z < 18.1:
        r = prof(z); sl = math.sqrt(1 + ((prof(z + .05) - prof(z - .05)) / .1) ** 2); step = fl / r; hw = math.radians(74 if z > NOSE else 74 + 14 * (NOSE - z) / 8); n = int(2 * hw / step)
        for i in range(n + 1 + k % 2):
            a = -math.pi / 2 + (i - (n + k % 2) / 2) * step
            if any(abs(((math.degrees(a) - f + 180) % 360) - 180) < 17 and -13.35 < z < -11.0 for f in (225, 315)) or (z > 10.2 and any(abs(((math.degrees(a) - f + 180) % 360) - 180) < 20 for f in (225, 315))): continue
            u = rnd.random(); g = .016 + .020 * rnd.random() ** 2; col = (g, g, g * 1.06) if u > .018 else (.16, .155, .145); rough = .34 + .28 * rnd.random(); lift = .024 + .006 * rnd.random(); tilt = (rnd.gauss(0, .012), rnd.gauss(0, .012)); pts, ns = [], []
            for h in range(6):
                t = math.pi / 6 + h * math.pi / 3; du, dv = (rc - .016) * math.cos(t), (rc - .016) * math.sin(t); aa, zz = a + du / r, z + dv / sl; pts.append(cyl_pt(zz, aa, lift)); s = (prof(zz + .05) - prof(zz - .05)) / .1; e = V((-math.sin(aa), math.cos(aa), 0))
                ns.append((V((math.cos(aa), math.sin(aa), -s)).normalized() + e * (du / rc * .22 + tilt[0]) + V((0, 0, 1)) * (dv / rc * .22 + tilt[1])).normalized()[:])
            for x, y, w in ((0, 1, 2), (0, 2, 3), (0, 3, 5), (3, 4, 5)): P.append([pts[x], pts[y], pts[w]]); Nn.append([ns[x], ns[y], ns[w]]); C.append([col] * 3); S.append([(0, rough, .05, 0)] * 3)
        z += row / sl; k += 1
    P, Nn = np.array(P), np.array(Nn); flip = np.einsum('ij,ij->i', np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]), Nn[:, 0]) < 0; P[flip] = P[flip][:, ::-1]; Nn[flip] = Nn[flip][:, ::-1]; m.raw(P, Nn, np.array(C), np.array(S))

def fins(m):
    w, h, d = 1.9, 1.95, .34; f = Part(sharp=30)                                       # lattice in local XY (x = tangential, y = radial), airflow along z
    out = [(-w / 2, 0), (w / 2, 0), (w / 2, h * .80), (w / 2 - .35, h), (-w / 2 + .35, h), (-w / 2, h * .80)]
    for a, b in zip(out, out[1:] + out[:1]): c = V(((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0)); l = math.hypot(b[0] - a[0], b[1] - a[1]); f.join(box(l + .05, .06, d, TI).rot('Z', math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))).at(*c))
    from cars import clip2
    for sg in (1, -1):
        for i in range(-4, 13):
            o = -w + i * .36; Q = [(o, 0), (o + .028, 0), (o + .028 + sg * 3, 3), (o + sg * 3, 3)]; Q = [(x + (1.9 if sg < 0 else 0), y) for x, y in Q]
            for ax, v, s in ((0, -w / 2, 1), (0, w / 2, -1), (1, .02, 1), (1, h - .02, -1)): Q = clip2(Q, ax, v, s) if len(Q) > 2 else Q
            for s in (1, -1):                                                          # clipped corners
                Q = clipd(Q, s, w, h) if len(Q) > 2 else Q
            if len(Q) > 2: f.join(prism(Q, d * .82, TI, 'z'))
    for a in (45, 135, 225, 315):
        m.add(f.copy().at(0, R0 + .34, 0).rot('Z', a - 90).at(0, 0, -12.2)); m.add(cyl(.17, .62, 12, STEEL, 'x', bev=.03).at(0, R0 + .16, 0).rot('Z', a - 90).at(0, 0, -12.2)); m.add(box(1.15, .30, 1.25, WHT, .09, 2).at(0, R0 + .02, .0).rot('Z', a - 90).at(0, 0, -12.2)); m.add(box(.5, .26, .55, DSTEEL, .05).at(0, R0 + .06, .95).rot('Z', a - 90).at(0, 0, -12.2))
def clipd(Q, s, w, h):
    o = []; g = lambda p: (w / 2 - .35 * (p[1] - h * .8) / (h * .2)) - s * p[0]
    for a, b in zip(Q, Q[1:] + Q[:1]):
        da, db = g(a), g(b)
        if da >= 0: o.append(a)
        if da * db < 0: t = da / (da - db); o.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    return o

def patch(z0, z1, a0, width, height, mat, nu=10, nv=16, taper=.2, sharp=46):
    """Aero fairing wrapped on the hull: width/height are functions of t along it."""
    ab = np.array([-1, -.98, -.80, -.45, 0, .45, .80, .98, 1.]); hh = np.array([-.03, .25, .86, 1, 1, 1, .86, .25, -.03]); p = Part(sharp=sharp); rows = []
    for t in np.linspace(0, 1, nv + 1): z = z0 + (z1 - z0) * t; w, h = width(t), height(t); rows.append([p.bm.verts.new(cyl_pt(z, a0 + u * w / 2 / R0, h * q if q > 0 else -.03)) for u, q in zip(ab, hh)])
    for j, (A, B) in enumerate(zip(rows, rows[1:])):
        for i in range(8): f = p.bm.faces.new((A[i], A[i + 1], B[i + 1], B[i])); f[p.m] = mat if isinstance(mat, int) else mat(i, (j + .5) / nv)
    for r, o in ((rows[0][::-1], 0), (rows[-1], 1)): f = p.bm.faces.new(r); f[p.m] = mat if isinstance(mat, int) else mat(4, o)
    return p.fixn()

def legs(m):
    for a in (45, 135, 225, 315):
        ra = math.radians(a); W_ = lambda t: .62 + 1.0 * t ** 1.3 - .25 * max(0, t - .93) / .07; H_ = lambda t: .05 + .40 * min(1, t / .12) * (1 - .25 * max(0, t - .9) / .1)
        top = a < 180; m.add(patch(10.4, 19.55, ra, W_, H_, lambda i, t: (ORG if .80 < t < .84 else CARB if i in (0, 7) or t > .84 else WHT) if top else CARB, nv=22))
        X = lambda p: p.rot('Z', a)
        for s in (1, -1): m.add(X(tube([(R0 + .22, s * .34, 11.2), (R0 + .50, s * .60, 18.9)], .055, 6, STEEL)))
        m.add(X(tube([(R0 + .40, 0, 11.6), (R0 + .52, 0, 15.2)], .12, 8, PIPE))); m.add(X(tube([(R0 + .52, 0, 15.2), (R0 + .55, 0, 18.7)], .085, 8, CHROME))); m.add(X(box(.32, .9, .42, DSTEEL, .06, 1).at(R0 + .34, 0, 19.35))); m.add(X(cyl(.30, .10, 14, CARB, 'x', bev=.03).at(R0 + .66, 0, 19.0)))
        m.add(X(box(.12, .34, .36, STEEL, .03).at(R0 + .2, 0, 10.35)))

def raceways(m):
    for s, a in ((1, 0), (-1, math.pi)):
        m.add(patch(-9.6, 18.4, a, lambda t: .50, lambda t: .26 * min(1, t / .035, (1 - t) / .02 + .2), lambda i, t: BLK if i in (0, 7) else SS2, nv=34))
        for z in np.arange(-8.6, 18, 1.8): m.add(patch(z - .09, z + .09, a, lambda t: .58, lambda t: .30, DSTEEL, nv=1))
    a = math.radians(74); m.add(patch(-9.8, 17.4, a, lambda t: .20, lambda t: .13 * min(1, t / .02, (1 - t) / .02 + .2), DSTEEL, nv=20))
    for z in np.arange(-9, 17.3, .9): m.add(patch(z - .03, z + .03, a, lambda t: .26, lambda t: .15, PIPE, nv=1))
    m.add(tube([cyl_pt(z, math.radians(108), .09) for z in np.linspace(-9.5, 17, 16)], .07, 7, PIPE))
    for z in np.arange(-8.4, 17, 1.8): m.add(patch(z - .05, z + .05, math.radians(108), lambda t: .26, lambda t: .17, STEEL, nv=1))

def details(m):
    X = lambda p, a, z: p.at(0, R0, 0).rot('Z', a - 90).at(0, 0, z)
    for a in (24, 156): m.add(X(box(.55, .34, .75, WHT, .10, 2).at(0, .08, 0), a, -14.95 + .55)); [m.add(X(lathe([(.03, 0), (.075, .13), (.065, .13), (.02, .02)], 9, DSTEEL).rot(ax, r).at(x, .16, z), a, -14.4)) for ax, r, x, z in (('Z', -80, .26, .12), ('Z', 80, -.26, .12), ('X', 80, .0, .38), ('X', -80, .0, -.38))]
    for a, z in ((66, -9.3), (118, -5.6), (40, 0.2), (140, 6.2), (60, 9.2)): m.add(X(box(.52, .07, .80, SS2, .03).at(0, 0, 0), a, z)); m.add(X(box(.40, .03, .66, SS, .01).at(0, .045, 0), a, z))
    for a, z in ((82, 9.4), (98, 9.4), (30, 12), (150, 12)): m.add(X(lathe([(.17, 0), (.17, .10), (.11, .12), (.10, .02), (0, .02)], 12, STEEL), a, z))
    for a in (62, 118): m.add(X(prism([(-.32, 0), (.32, 0), (.16, .22), (-.16, .22)], .05, BLK, 'x').at(0, 0, 0), a, -15.0))                                   # blade antennas
    for a in range(0, 360, 30): m.add(X(box(.16, .06, .30, DSTEEL, .02).at(0, .10, 0), a, 19.45))
    m.add(X(cyl(.09, .10, 9, M('#ff2a1a', .3, 0, 0, BEACON)).at(0, .05, 0), 90, -9.9)); m.add(lathe([(prof(-22.95), -22.96), (.30, -23.0), (.12, -23.06), (0, -23.08)][::-1], 24, BLK, 'z', sharp=80))

def engines(m):
    n = 64; m.add(lathe([(R0 + .10, SKIRT), (R0 + .13, SKIRT + .06), (R0 + .11, SKIRT + .34), (R0 - .02, SKIRT + .36), (R0 - .06, SKIRT - .15)], n, [SS2, STEEL, STEEL, DSTEEL], 'z')); m.add(lathe([(R0 - .05, 0), (0, .02)], n, SOOTY, 'z').at(0, 0, SKIRT - .10))
    pos = [(0, 0)] + [(1.56 * math.cos(math.radians(22.5 + i * 45)), 1.56 * math.sin(math.radians(22.5 + i * 45))) for i in range(8)]
    for i in range(8):                                                                  # octaweb
        a = math.radians(i * 45); m.add(box(1.60, .07, .60, DSTEEL, .015).at(1.42, 0, 0).rot('Z', math.degrees(a)).at(0, 0, SKIRT + .14)); m.add(tube([(1.0 * math.cos(a - .39), 1.0 * math.sin(a - .39), SKIRT + .2), (.78 * math.cos(a), .78 * math.sin(a), SKIRT + .30), (1.0 * math.cos(a + .39), 1.0 * math.sin(a + .39), SKIRT + .2)], .07, 6, PIPE))
    m.add(torus(.80, .05, 32, 6, DSTEEL, 'z').at(0, 0, SKIRT + .12)); bell = [(.17, 0), (.145, .10), (.19, .24), (.275, .42), (.36, .68), (.435, 1.02), (.49, 1.42), (.525, 1.86), (.54, 2.12)]; BELL = M('#9a938b', .34, 1); IN = M('#5b4a3e', .5, .9); k = 28
    for x, y in pos:
        th = math.degrees(math.atan2(y, x)); X = lambda p: p.rot('Z', th).at(x, y, SKIRT + .88)
        b = lathe(bell, k, BELL, 'z', sharp=80)
        for f in b.bm.faces:
            c = f.calc_center_median(); i = int((math.atan2(c.y, c.x) + math.pi) / (2 * math.pi) * k)
            f[b.m] = (BELL if i % 2 else M('#857e78', .4, 1)) if c.z < 1.42 else M('#6d655f', .38, 1)
        m.add(X(b)); q = lathe([(r - .036, z) for r, z in bell[1:]] , k, IN, 'z', sharp=80); bmesh.ops.reverse_faces(q.bm, faces=q.bm.faces); m.add(X(q)); m.add(X(lathe([(.54, 2.12), (.556, 2.135), (.55, 2.16), (.502, 2.13)], k, [DSTEEL, DSTEEL, DSTEEL], 'z')))
        for z, r in ((.62, .345), (.98, .432), (1.36, .490), (1.74, .521)): m.add(X(lathe([(r, z - .03), (r + .024, z - .012), (r + .024, z + .012), (r + .004, z + .03)], k, STEEL, 'z')))
        m.add(X(torus(.232, .055, 18, 6, CU, 'z').at(0, 0, .30))); m.add(X(lathe([(.36, -.62), (.40, -.55), (.32, -.42), (.35, -.34), (.26, -.22), (.28, -.14), (.17, 0)], 18, M('#8f8a80', .75), 'z', sharp=70)))
        m.add(X(cyl(.115, .52, 11, PIPE, 'z', bev=.03).at(.34, .08, -.16))); m.add(X(cyl(.16, .16, 12, DSTEEL, 'z', bev=.03).at(.34, .08, .10))); m.add(X(tube([(.34, .08, .18), (.36, .06, .34), (.26, .02, .33)], .045, 7, CU))); m.add(X(tube([(.34, -.05, -.05), (.12, -.30, .02), (-.22, -.22, .06), (-.26, .0, .26)], .036, 6, PIPE))); m.add(X(tube([(.30, .18, -.3), (.05, .34, -.1), (-.18, .24, .18), (-.16, .16, .30)], .028, 5, CU)))
        m.add(X(tube([(-.30, -.12, -.5), (-.46, -.16, -.1), (-.33, -.10, .55)], .036, 6, CHROME))); m.add(X(tube([(-.10, .36, -.5), (-.12, .47, -.1), (-.08, .33, .55)], .036, 6, CHROME))); m.add(X(tube([(.42, .12, .1), (.47, .16, .5), (.46, .10, .95)], .03, 5, SOOTY)))

def paint(P, C, S):
    """Baked history: barrel-to-barrel variation, heat tint, soot from the last landing, streaks along the airflow."""
    z = P[..., 2]; a = np.arctan2(P[..., 1], P[..., 0]); st = S[..., 2] > .85; r = np.hypot(P[..., 0], P[..., 1]); hull = (r > 2.05) & (z < 20.2)
    Q = np.stack([np.cos(a) * 3.2, np.sin(a) * 3.2, z * .16], -1); streak = fbm(np.round(Q, 2), 1.6, 3, 1.); broad = fbm(np.round(P * [1, 1, .7], 2), .34, 3, 2.)
    zc = (z.min(1, keepdims=True) + z.max(1, keepdims=True)) / 2; ac = np.where(np.ptp(a, 1, keepdims=True) > 3, math.pi, (a.min(1, keepdims=True) + a.max(1, keepdims=True)) / 2);   # both halves of a quad agree on their barrel
    cell = np.floor((zc + 40) / 1.8) * 7.31 + np.floor((ac + np.floor((zc + 40) / 1.8) % 2 * .37) / .785) * 3.17; v = np.modf(np.abs(np.sin(cell) * 4375.85))[0] * np.ones_like(z)
    C = C * np.where((st & hull)[..., None], (1 + .13 * (v - .5) + .06 * streak)[..., None], 1); S = S.copy(); S[..., 1] = np.where(st & hull, np.clip(S[..., 1] * (1 + .35 * (v - .5) + .25 * broad), .12, .9), S[..., 1])
    ht = np.exp(-((z - 18.9) / .8) ** 2) * st * hull; C = C * (1 - ht[..., None] * np.array([.10, .24, .34])); ht = np.exp(-((z - 17.9) / .45) ** 2) * st * hull; C = C * (1 - ht[..., None] * np.array([.42, .22, .05]))
    lead = np.exp(-((z + 21.8) / 1.6) ** 2) * hull * st; C = C * (1 - lead[..., None] * np.array([.35, .48, .6]))
    soot = np.clip(np.clip((z - 3.) / 16, 0, 1) ** 1.3 * 1.05 + .34 * streak * np.clip((z + 4) / 9, 0, 1) - .10, 0, .88) * hull; fz = np.clip((z + 13.2) / 1.2, 0, 1) * np.clip((-6 - z) / 5, 0, 1); near = np.min([np.abs((np.degrees(a) - q + 180) % 360 - 180) for q in (45, 135, 225, 315)], 0); soot = np.maximum(soot, fz * np.clip(1 - near / 26, 0, 1) * (.35 + .3 * streak) * hull)
    sc = np.array([.030, .027, .025]); C = C * (1 - soot[..., None]) + sc * soot[..., None] * np.where(C.max(-1, keepdims=True) < .06, .6, 1); S[..., 1] = S[..., 1] + (np.maximum(.74, S[..., 1]) - S[..., 1]) * soot; S[..., 2] = S[..., 2] * (1 - .75 * soot)
    return C.astype(np.float32), S.astype(np.float32)

# ── torn sections ────────────────────────────────────────────────────────────────────────────
def tear(z0, seed):
    rnd = np.random.default_rng(seed); k = 23; j = rnd.uniform(-.75, .75, k) * np.where(np.arange(k) % 2, 1, -.8); xs = np.linspace(-math.pi, math.pi, k + 1); j = np.append(j, j[0]); return lambda a: z0 + np.interp(a, xs, j) + .16 * np.sin(a * 31 + seed)
def clip_soup(A, d):
    """Keep d >= 0. A = list of (n,3,k) corner arrays, d = (n,3) signed distance."""
    keep = (d >= 0).all(1); cr = np.nonzero((d >= 0).any(1) & ~keep)[0]; out = [[a[keep]] for a in A]; new = [[] for _ in A]
    for t in cr:
        poly = []
        for i in range(3):
            j = (i + 1) % 3
            if d[t, i] >= 0: poly.append([a[t, i].astype(float) for a in A])
            if d[t, i] * d[t, j] < 0: u = d[t, i] / (d[t, i] - d[t, j]); poly.append([a[t, i] * (1 - u) + a[t, j] * u for a in A])
        for i in range(1, len(poly) - 1):
            for n_, x in enumerate(zip(poly[0], poly[i], poly[i + 1])): new[n_].append(np.array(x))
    return [np.concatenate(o + ([np.array(n_, dtype=float)] if n_ else [])) for o, n_ in zip(out, new)]

def section(k, soup):
    lo, hi = (None, CUTS[0]) if k == 0 else (CUTS[0], CUTS[1]) if k == 1 else (CUTS[1], None); A = [x for x in soup[:4]]; ang = lambda P: np.arctan2(P[..., 1], P[..., 0]); m = Model('section'); ends = []
    sel = np.ones(len(A[0]), bool); zc = A[0][..., 2].mean(1); sel &= (zc > (lo or -99) - 3) & (zc < (hi or 99) + 3); A = [a[sel] for a in A]
    for z0, sg, seed in ((lo, 1, 3 + k), (hi, -1, 3 + k + 1)):
        if z0 is None: continue
        tf = tear(z0, seed * 5); A = clip_soup(A, sg * (A[0][..., 2] - tf(ang(A[0])))); ends.append((z0, sg, tf, seed))
    def bend(P, amp=1.):
        """Petal the skin in and out near the tear."""
        P = P.astype(np.float64).copy()
        for z0, sg, tf, seed in ends:
            a = ang(P); d = np.clip(1 - sg * (P[..., 2] - z0) / 1.9, 0, 1.4) ** 2.1; w = np.sin(a * 5 + seed) * .5 + np.sin(a * 11.3 + seed * 2.1) * .5; dr = d * (w * .62 + .10) * amp; r = np.hypot(P[..., 0], P[..., 1]); f = np.where(r > .5, (r + dr) / np.maximum(r, .5), 1); P[..., 0] *= f; P[..., 1] *= f; P[..., 2] -= sg * d * np.abs(w) * .25
        return P
    P = bend(A[0]); fn = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-9); near = np.zeros(P.shape[:2])
    for z0, sg, tf, seed in ends: near = np.maximum(near, np.clip(1 - np.abs(P[..., 2] - z0) / 2.0, 0, 1))
    N_ = A[1] * (1 - near[..., None]) + fn[:, None] * near[..., None]; burn = np.clip(near * 1.6 - .5 + .5 * fbm(np.round(P, 2), 1.3), 0, .9)[..., None]; C = A[2] * (1 - burn) + np.array([.022, .02, .019]) * burn; m.raw(P, N_, C, A[3])
    rnd = random.Random(k + 40)
    for z0, sg, tf, seed in ends:                                                      # inner skin, stringers, frames, tank dome, loose plumbing
        n, nz = 72, 9; dep = 4.6; g = Part(sharp=80); rows = [[g.bm.verts.new(((R0 - .05) * math.cos(a), (R0 - .05) * math.sin(a), tf((a + math.pi) % (2 * math.pi) - math.pi) + sg * (dep * t ** 1.4 + .02))) for a in (2 * math.pi * i / n for i in range(n))] for t in np.linspace(0, 1, nz)]
        for X, Y in zip(rows, rows[1:]):
            for i in range(n): f = g.bm.faces.new((X[i], X[(i + 1) % n], Y[(i + 1) % n], Y[i])); f[g.m] = PRIMER if (i // 6) % 2 else INNER
        g.bm.normal_update(); f0 = next(iter(g.bm.faces)); c = f0.calc_center_median()
        if f0.normal.x * c.x + f0.normal.y * c.y > 0: bmesh.ops.reverse_faces(g.bm, faces=g.bm.faces)
        parts = [g]
        for i in range(24):
            a = 2 * math.pi * (i + .5) / 24; e = float(tf((a + math.pi) % (2 * math.pi) - math.pi)); bx = [box(.05, .16, 1.0, INNER).at(0, 0, .5 + q) for q in range(4)]; ln = rnd.uniform(-.55, .25)
            b = bx[0]; [b.join(o) for o in bx[1:]]; b.scale(1, 1, (dep - ln) / 4 * 1.0); b.scale(1, 1, sg).at(0, R0 - .13, e + sg * ln).rot('Z', math.degrees(a) - 90); parts.append(b)
        for q, z in enumerate((.95, 2.35, 3.75)): parts.append(lathe([(R0 - .06, -.05), (R0 - .34, -.05), (R0 - .34, .05), (R0 - .06, .05)], 48, STEEL, 'z').at(0, 0, z0 + sg * z))
        for pt in parts:
            for v in pt.bm.verts: v.co = V(bend(np.array([v.co[:]]))[0])
            m.add(pt, tint=lambda P, N: 1 - .55 * np.clip(1 - np.abs(P[..., 2:3] - z0) / 2.4, 0, 1))
        dm = lathe([(0, 1.35)] + [((R0 - .10) * math.sin(t), 1.35 * math.cos(t)) for t in np.linspace(.2, math.pi / 2, 8)], 48, M('#a9aeb2', .3, 1), 'z', sharp=80); dm.scale(1, 1, -sg); dm.bm.normal_update(); fz = sum(f.normal.z for f in dm.bm.faces)
        if fz * -sg < 0: bmesh.ops.reverse_faces(dm.bm, faces=dm.bm.faces)
        m.add(dm.at(0, 0, z0 + sg * 3.9), tint=lambda P, N: 1 - .35 * np.clip(fbm(P, .9)[..., None] + .3, 0, 1)); m.add(lathe([(.42, 0), (.46, .06), (.40, .16), (0, .18)], 20, STEEL, 'z').scale(1, 1, -sg).at(0, 0, z0 + sg * 2.56))
        for i in range(9):                                                              # dangling lines
            a = rnd.uniform(0, 6.28); r = rnd.uniform(.5, 1.95); q = [V((r * math.cos(a), r * math.sin(a), z0 + sg * 3.0))]; l = rnd.uniform(2.2, 4.0)
            for s in range(5): q.append(q[-1] + V((rnd.uniform(-.30, .30), rnd.uniform(-.34, .24), -sg * l / 5)))
            m.add(tube(q, rnd.choice((.03, .045, .09)), 6, rnd.choice((BLK, CU, PIPE, M('#c8a21a', .5)))))
        for i in range(4): a = i * 1.571 + .6; m.add(sphere(.42, 14, 9, COPV).scale(1, 1, 1.5).at(1.45 * math.cos(a), 1.45 * math.sin(a), z0 + sg * 2.35))
    m.P = [p - np.array([0, 0, OFFS[k]], np.float32) for p in m.P]; m.P = [p.astype(np.float32) for p in m.P]; m.meta = dict(offset=OFFS[k]); return m

def rocket():
    b = build(); s = build(False).soup(); return dict(body=b, nose=section(0, s), tank=section(1, s), engine=section(2, s))
MODELS = {'rocket': (rocket, dict(pack='rocket', fine=True, caps=dict(body=38000, nose=10000, tank=10000, engine=17000), ao=dict(ao=1.6, ground=False)))}
