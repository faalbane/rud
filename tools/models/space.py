"""Satellites (bounding radius = catalogue r, so what you see is what you hit) and things that fly over the city. Origin = centre."""
from kit import *
import cars
from trucks import hull

GOLD = M('#e0a53c', .30, 1); FOIL2 = M('#c98a2a', .36, 1); SILV = M('#d5d8dc', .26, 1); MLI = M('#1a1a1d', .42, .6); WHT = M('#e8e8e4', .5); GRID = M('#a9adb2', .4, .8)
CELL = [M(c, .13, .35) for c in ('#0b1b4a', '#0d2158', '#0a1740', '#102a66')]
crinkle = lambda a=.22, k=2.2: (lambda P, N: 1 + a * fbm(P * k + N * .8, 1., 3)[..., None])
def foil(p, amp=.035, k=1.1):
    """Subdivide and wrinkle so the blanket glitters."""
    if len(p.bm.faces) < 400: bmesh.ops.subdivide_edges(p.bm, edges=p.bm.edges, cuts=3, use_grid_fill=True)
    p.bm.normal_update()
    for v in p.bm.verts: v.co += v.normal * amp * noise.noise(v.co * k * 2.3) * 2
    p.sharp = 34; return p
def panel(m, w, h, nx, ny, mtx, back=WHT, t=.07, sub=True):
    """Solar panel in the local XY plane, cells face +Z: every cell is its own quad so the pattern survives without textures."""
    b = box(w, h, t, GRID); b.bm.normal_update(); b.mat(back, lambda f: f.normal.z < -.5); m.add(b, spots=[mtx]); c = Part(sharp=10); gx, gy = w / nx, h / ny; g = .035 * min(gx, gy) + .012; R = random.Random(int(w * 100 + ny))
    for i in range(nx):
        for j in range(ny):
            x0, y0, x1, y1 = -w / 2 + i * gx + g, -h / 2 + j * gy + g, -w / 2 + (i + 1) * gx - g, -h / 2 + (j + 1) * gy - g; ch = .18 * min(gx, gy)
            c.poly([(x0 + ch, y0, t / 2 + .012), (x1 - ch, y0, t / 2 + .012), (x1, y0 + ch, t / 2 + .012), (x1, y1 - ch, t / 2 + .012), (x1 - ch, y1, t / 2 + .012), (x0 + ch, y1, t / 2 + .012), (x0, y1 - ch, t / 2 + .012), (x0, y0 + ch, t / 2 + .012)] if sub else [(x0, y0, t / 2 + .012), (x1, y0, t / 2 + .012), (x1, y1, t / 2 + .012), (x0, y1, t / 2 + .012)], R.choice(CELL))
    m.add(c, spots=[mtx]); rib = Part()
    for i in (-.3, .3): rib.join(box(.10, h * .96, .10, GRID).at(w * i, 0, -t / 2 - .05))
    m.add(rib, spots=[mtx])
def dishp(R, depth, n, front, back, rim=GRID, axis='z'):
    pf = [(R * t, depth * t * t) for t in np.linspace(0, 1, 6)]; a = lathe(pf, n, front, sharp=80); bmesh.ops.reverse_faces(a.bm, faces=a.bm.faces)
    b = lathe([(r, h - .05) for r, h in pf], n, back, sharp=80); c = lathe([(R, depth - .05), (R + .05, depth - .02), (R + .05, depth + .03), (R, depth + .03)], n, rim); a.bm.normal_update(); b.bm.normal_update()
    a.join(b).join(c); return a.rot('X', 90) if axis == 'z' else a
def nozzle(r, l, n=14): a = lathe([(r * .28, 0), (r * .36, l * .2), (r * .7, l * .6), (r, l), (r * .96, l), (r * .66, l * .6), (r * .2, l * .1)], n, DSTEEL, 'z'); return a

def about(m): m.P = [p * np.array([-1, 1, -1], np.float32) for p in m.P]; m.N = [n * np.array([-1, 1, -1], np.float32) for n in m.N]; return m
def fitr(m, r):
    """Scale the soup so its bounding radius about the origin is r (after centring on the bbox)."""
    P = np.concatenate(m.P).reshape(-1, 3); c = (P.max(0) + P.min(0)) / 2; k = r / np.linalg.norm(P - c, axis=1).max(); m.P = [((p - c) * k).astype(np.float32) for p in m.P]; return m

def comsat():
    m = Model('comsat'); m.add(foil(box(3.4, 3.4, 5.2, GOLD, .10), .05), tint=crinkle()); m.add(box(3.6, 3.6, .30, SILV, .05).at(0, 0, 2.6)); m.add(box(3.6, 3.6, .30, SILV, .05).at(0, 0, -2.6))
    m.add(box(.12, 2.6, 3.8, WHT, .02).at(1.80, 0, 0), mirror=True)
    for s in (1, -1):
        m.add(tube([(s * 1.7, 0, 0), (s * 3.1, 0, 0)], .11, 7, SILV)); m.add(tube([(s * 1.8, .9, 0), (s * 3.2, 0, 0), (s * 1.8, -.9, 0)], .05, 5, SILV))
        for i in range(3): panel(m, 3.35, 5.0, 6, 9, T(s * (4.85 + i * 3.6), 0, 0, 0, 14 * s, 0)); m.add(box(.25, 3.0, .08, SILV).at(s * (3.02 + i * 3.6), 0, 0))
    for y, s in ((2.9, 1), (-2.9, -1)): m.add(tube([(0, s * 1.7, 0), (0, s * 2.3, -.7), (0, s * 3.4, -1.0)], .09, 6, SILV)); m.add(dishp(1.75, .55, 26, WHT, GOLD).rot('X', 180).rot('X', 18 * s).at(0, y + s * .7, -1.2)); m.add(tube([(0, y + s * .7, -1.2), (0, y + s * .35, -2.7)], .05, 5, SILV)); m.add(cyl(.22, .35, 10, GOLD, 'z').at(0, y + s * .32, -2.75))
    m.add(dishp(1.15, .36, 22, WHT, SILV).rot('X', 180).at(.2, .3, -3.0)); m.add(tube([(.2, .3, -3), (.2, .3, -4.0)], .05, 5, SILV)); m.add(cyl(.14, .3, 8, GOLD, 'z').at(.2, .3, -4.05))
    for x, y in ((-1.2, 1.2), (1.2, -1.2), (-1.2, -1.2)): m.add(lathe([(.12, 0), (.32, .7), (.30, .7), (.10, .02)], 12, SILV, 'z').rot('X', 180).at(x, y, -2.7))
    m.add(nozzle(.62, .95).at(0, 0, 2.75)); [m.add(nozzle(.14, .22, 8).at(x, y, 2.75)) for x in (1.4, -1.4) for y in (1.4, -1.4)]; m.add(cyl(.10, .10, 8, M('#ff2a1a', .3, 0, 0, BEACON)).at(0, 1.78, 2.2))
    m.add(tube([(1.5, 1.6, 1.5), (2.2, 3.4, 2.2)], .025, 4, SILV)); m.add(tube([(-1.5, -1.6, 1.5), (-2.2, -3.4, 2.2)], .025, 4, SILV)); return fitr(m, 15)

def spy():
    m = Model('spy'); n = 26; m.add(foil(cyl(1.75, 5.0, 24, MLI, 'z', bev=.08), .035), tint=crinkle(.35)); m.add(lathe([(1.86, -.12), (1.95, -.08), (1.95, .08), (1.86, .12)], n, GOLD, 'z').at(0, 0, 2.2)); m.add(lathe([(1.86, -.12), (1.95, -.08), (1.95, .08), (1.86, .12)], n, GOLD, 'z').at(0, 0, -2.2))
    m.add(lathe([(1.75, 0), (1.85, -.1), (2.0, -3.3), (2.08, -3.35), (2.08, -3.45), (1.92, -3.45), (1.80, -.4), (1.5, -.3)][::-1], n, [MLI, SILV, SILV, SILV, SILV, MLI, MLI], 'z').at(0, 0, -2.4))
    m.add(lathe([(0, .55), (.55, .5), (1.05, .34), (1.45, .10), (1.62, -.12)], n, M('#0a1a34', .04), 'z', sharp=80).rot('Y', 180).at(0, 0, -4.4)); m.add(lathe([(.50, .53), (.95, .40)][::-1], n, glow('#1fa0ff', .05), 'z', sharp=80).rot('Y', 180).at(0, 0, -4.43)); m.add(torus(1.66, .10, n, 6, GOLD, 'z').at(0, 0, -4.35))
    m.add(lathe([(2.05, 0), (2.10, .06), (1.0, .20), (0, .22)], n, SILV, 'z').rot('X', 112).at(0, 3.55, -6.5)); m.add(tube([(0, 2.0, -5.6), (0, 2.25, -5.85)], .14, 6, SILV))    # aperture door
    m.add(hull([(2.5, -1.35), (2.5, 1.35), (4.3, 1.0), (4.3, -1.0)], 2.6, GOLD, .08, 1), tint=crinkle(.2)); m.add(nozzle(.7, 1.1).at(0, 0, 4.3))
    for s in (1, -1):
        m.add(tube([(s * 1.7, 0, 1.6), (s * 3.0, 0, 1.6)], .12, 6, SILV)); [panel(m, 3.1, 4.6, 5, 8, T(s * (4.7 + i * 3.3), 0, 1.6, -38, 0, 0), MLI) for i in range(2)]
    for a in (50, 130): c, q = math.cos(math.radians(a)), math.sin(math.radians(a)); m.add(tube([(1.7 * c, -1.7 * q, 1.2), (2.4 * c, -3.4 * q, 1.6)], .06, 5, SILV)); m.add(dishp(.95, .3, 20, WHT, MLI).rot('X', 90).at(2.45 * c, -3.5 * q, 1.6))
    for i in range(5): m.add(box(.5, .18, .7, (SILV, MLI, GOLD)[i % 3], .03).rot('Z', i * 40 - 80).at(1.80 * math.sin(math.radians(i * 40 - 80)) * -1, 1.80 * math.cos(math.radians(i * 40 - 80)), -.9 + i * .5))
    m.add(tube([(0, 1.7, 1.8), (0, 5.2, 2.6)], .035, 4, SILV)); m.add(cyl(.10, .1, 8, M('#ff2a1a', .3, 0, 0, BEACON)).at(0, 1.98, -2.0)); return about(fitr(m, 14))

def telescope():
    m = Model('telescope'); gold = M('#ffbe45', .12, 1); R = 1.32; cells = [(q, r) for q in range(-2, 3) for r in range(-2, 3) if abs(q + r) <= 2 and (q, r) != (0, 0)]
    for q, r in cells:                                     # 18 hexagons on a shallow bowl
        x, y = R * 1.5 * q * 1.02, R * math.sqrt(3) * (r + q / 2) * 1.02; z = .020 * (x * x + y * y)
        p = prism(ring_pts(0, 0, R, 6), .16, gold, 'z', .04, 1).rot('X', math.degrees(math.atan(.04 * y))).rot('Y', math.degrees(math.atan(-.04 * x)) * -1 * -1); m.add(p.at(x, y, -z))
        m.add(prism(ring_pts(x, y, R * .82, 6), .10, MLI, 'z').at(0, 0, .16 - z))
    m.add(prism(ring_pts(0, 0, R * .95, 6), .5, MLI, 'z', .05).at(0, 0, .15)); m.add(box(7.5, 7.0, .5, MLI, .1).at(0, -.2, .75)); m.add(lathe([(.5, 0), (.36, 1.4), (.30, 1.4), (.4, 0)], 14, MLI, 'z').rot('Y', 180).at(0, 0, .1))
    s2 = (0, .3, -8.2)
    for a, b in (((0, 5.9, -.6), s2), ((-4.6, -3.4, -.6), s2), ((4.6, -3.4, -.6), s2)): m.add(tube([a, b], .13, 6, MLI))
    m.add(cyl(.62, .22, 18, MLI, 'z').at(0, .3, -8.25)); m.add(cyl(.55, .06, 18, gold, 'z').at(0, .3, -8.1))
    lay = [M('#e8d9e4', .12, 1), M('#cfd3dc', .16, 1), M('#d8c4d2', .16, 1), M('#bfc3cc', .2, 1), M('#e4e6ea', .14, 1)]; kite = [(-9.6, -1.5), (-5.6, -7.0), (0, -8.8), (5.6, -7.0), (9.6, -1.5), (6.2, 6.2), (0, 9.0), (-6.2, 6.2)]
    for i in range(5):                                      # five-layer sunshield
        k = 1 - i * .035; n = 9; P = [V((x * k, 0, z * k)) for x, z in kite]; q = Part(sharp=80); c = V((0, 0, 0)); rings = []
        for t in np.linspace(.0, 1, 7):
            if t == 0: continue
            rings.append([q.bm.verts.new((lambda w: (w.x, .16 * math.cos(3.1 * w.x * .35 + i) * math.sin(w.z * .5) * t + .55 * t * t * (-1 + .5 * i) * .6, w.z))((P[j] * (1 - f) + P[(j + 1) % 8] * f) * t * (1 - .10 * math.sin(math.pi * f) * t))) for j in range(8) for f in (0, .34, .67)])
        ce = q.bm.verts.new((0, 0, 0)); L = 24
        for j in range(L): q.bm.faces.new((rings[0][j], rings[0][(j + 1) % L], ce))
        for A, B in zip(rings, rings[1:]):
            for j in range(L): q.bm.faces.new((A[j], B[j], B[(j + 1) % L], A[(j + 1) % L]))
        q.mat(lay[i]); w = q.copy(); bmesh.ops.reverse_faces(w.bm, faces=w.bm.faces); m.add(q.join(w).at(0, -5.6 - i * .42, 1.8), tint=crinkle(.12, .8))
    for x, z in kite[::2]: m.add(tube([(0, -6.4, 1.8), (x * .98, -6.4, z * .98 + 1.8)], .09, 5, SILV))
    m.add(tube([(0, -1.5, 1.2), (0, -5.4, 1.8)], .45, 10, MLI)); m.add(foil(box(3.0, 1.7, 3.0, SILV, .08), .03).at(0, -8.5, 1.8), tint=crinkle()); panel(m, 2.2, 5.0, 4, 8, T(0, -9.0, 6.2, 70, 0, 0)); m.add(dishp(.7, .22, 16, WHT, GOLD).rot('X', 90).at(.6, -9.8, 1.8)); m.add(nozzle(.3, .5).rot('Y', 90).at(-1.5, -8.6, 1.8)); return about(fitr(m, 17))

def cubesat():
    m = Model('cubesat'); b = box(2.2, 2.2, 6.6, ALU, .04); m.add(b)
    for x in (1.08, -1.08):
        for y in (1.08, -1.08): m.add(box(.20, .20, 6.8, SILV, .03).at(x, y, 0))
    for i in (-2.2, 0, 2.2): m.add(box(2.24, 2.24, .10, SILV).at(0, 0, i + 1.1 if i < 2 else 3.3)); m.add(box(1.5, .06, 1.7, M('#1d6b3a', .45)).at(0, 1.12, i)); m.add(box(1.5, .06, 1.7, M('#1d6b3a', .45)).at(0, -1.12, i)); [m.add(box(w, .12, d, M(c, .4, .4)).at(x, 1.17, i + z)) for x, z, w, d, c in ((-.4, -.4, .5, .5, '#111215'), (.35, .35, .3, .55, '#111215'), (.4, -.5, .22, .3, '#c9a53a'), (-.45, .5, .4, .2, '#d8dadc'))]
    for s in (1, -1):
        panel(m, 1.9, 6.2, 3, 8, Matrix(((0, 0, s, s * 1.13), (s, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))), ALU)
        panel(m, 2.0, 6.2, 3, 8, Matrix.Translation((s * 2.3, 1.55, 0)) @ Matrix.Rotation(math.radians(18 * s), 4, 'Z') @ Matrix.Rotation(math.radians(-90), 4, 'X'), WHT); m.add(tube([(s * 1.15, 1.12, -2.6), (s * 1.35, 1.24, -2.6)], .05, 5, SILV)); m.add(tube([(s * 1.15, 1.12, 2.6), (s * 1.35, 1.24, 2.6)], .05, 5, SILV))
    tape = M('#e8c21a', .35, .2)
    for a in (35, 145, 215, 325): c, q = math.cos(math.radians(a)), math.sin(math.radians(a)); m.add(tube([(c * .9, q * .9, 3.35), (c * 1.6, q * 1.6, 3.6), (c * 4.6, q * 4.6, 4.6)], .11, 4, tape, sx=.25)); [m.add(box(.02, .26, .07, BLACK).tf(Matrix.Translation((c * k, q * k, 3.6 + (k - 1.6) * .333)) @ Matrix.Rotation(math.radians(a), 4, 'Z'))) for k in (2.2, 2.8, 3.4, 4.0)]
    m.add(lathe([(.62, 0), (.62, -.45), (.54, -.45), (.50, -.1), (0, .0)][::-1], 18, [GLASS, BLACK, BLACK, BLACK], 'z').at(0, 0, -3.3)); m.add(box(.5, .3, .03, M('#e8432e', .5)).at(-.65, -.7, -3.36)); m.add(box(1.0, .02, .7, M('#f2df5a', .8)).rot('Y', 8).at(.0, -1.2, .8)); m.add(cyl(.07, .1, 8, M('#30ff70', .3, 0, 0, BEACON), 'z').at(.8, .8, -3.4)); return fitr(m, 8)

def station():
    m = Model('station'); R, r = 19.0, 2.35; n, k = 96, 14; W_ = M('#dfe0dc', .38); G_ = M('#8d939a', .4, .5); rnd = random.Random(5)
    t = torus(R, r, n, k, W_, 'z'); t.sharp = 80; win = [glow(c, s) for c, s in (('#ffc777', .13), ('#ffb055', .09), ('#a8d2ff', .08))]
    for f in t.bm.faces:
        c = f.calc_center_median(); a = math.atan2(c.y, c.x); d = math.hypot(c.x, c.y) - R; i = int(((a + math.pi) / (2 * math.pi)) * n) % n
        if i % 12 == 0: f[t.m] = G_
        elif d > r * .93: f[t.m] = M('#c0562a', .4)
        elif abs(d) < .2 * r: pass
    m.add(t, tint=lambda P, N: 1 - .10 * (np.sin(np.arctan2(P[..., 1:2], P[..., 0:1]) * 48) > .92))
    for z in (1, -1):                                        # lit cabin windows as shallow plates on both flanks
        for row, ang in ((0, 0), (1, 24), (2, -24)):
            for i in range(n):
                if i % 12 in (0,) or rnd.random() < .22: continue
                a = 2 * math.pi * (i + .5) / n; ph = math.radians(90 + ang); rr = R + r * 1.004 * math.cos(ph); zz = z * r * 1.004 * math.sin(ph); w, h = .42, .21
                p = Part(); tan, rad, nn = V((-math.sin(a), math.cos(a), 0)), V((math.cos(a), math.sin(a), 0)), V((math.cos(a) * math.cos(ph), math.sin(a) * math.cos(ph), z * math.sin(ph))); up = tan.cross(nn); c = V((rr * math.cos(a), rr * math.sin(a), zz)) + nn * .03; q = [c - tan * w - up * h, c + tan * w - up * h, c + tan * w + up * h, c - tan * w + up * h]
                f = p.poly(q, win[0] if rnd.random() < .62 else win[1] if rnd.random() < .6 else win[2] if rnd.random() < .5 else GLASS); p.bm.normal_update()
                if f.normal.dot(nn) < 0: bmesh.ops.reverse_faces(p.bm, faces=p.bm.faces)
                m.add(p)
    m.add(torus(R + r + .06, .13, n, 5, glow('#ff3d9a', .22), 'z')); m.add(torus(R - r - .02, .09, n, 5, glow('#39d7ff', .18), 'z'))
    for i in range(4): a = math.pi / 4 + i * math.pi / 2; c, s = math.cos(a), math.sin(a); m.add(tube([(c * 3.2, s * 3.2, 0), (c * (R - r + .2), s * (R - r + .2), 0)], .85, 12, W_)); [m.add(lathe([(.87, -.12), (.97, -.08), (.97, .08), (.87, .12)], 12, G_, 'x').rot('Z', math.degrees(a)).at(c * q, s * q, 0)) for q in (5, 8, 11, 14)]
    m.add(lathe([(0, -6.2), (.9, -6.2), (1.0, -5.0), (1.8, -4.6), (3.4, -3.2), (3.6, -2.4), (3.6, 2.4), (3.3, 3.2), (2.0, 4.4), (1.6, 6.8), (1.75, 7.0), (1.75, 7.6), (1.2, 7.8), (0, 7.8)], 24, [G_, W_, G_, W_, W_, G_, W_, G_, W_, W_, G_, SILV, BLACK], 'z')); [m.add(lathe([(3.62, z - .16), (3.70, z - .12), (3.70, z + .12), (3.62, z + .16)], 24, win[0] if z == 0 else SILV, 'z')) for z in (-1.4, 0, 1.4)]
    for s in (1, -1): m.add(tube([(0, s * 1.2, 5.6), (0, s * 3.2, 5.6)], .2, 6, SILV)); [panel(m, 3.0, 7.6, 5, 13, T(x, s * 7.4, 5.6, 0, 0, 0) @ T(0, 0, 0, 0, 180, 0)) for x in (-1.7, 1.7)]
    m.add(dishp(1.5, .5, 20, WHT, SILV).rot('X', 180).at(0, 0, -6.9)); [m.add(tube([(1.0 * math.cos(a), 1.0 * math.sin(a), -5.2), (2.4 * math.cos(a), 2.4 * math.sin(a), -8.4)], .035, 4, SILV)) for a in (.5, 2.6, 4.4)]
    for i in range(4): a = i * math.pi / 2; m.add(ico(.22, 1, M('#ff2a1a', .3, 0, 0, BEACON)).at((R + r + .25) * math.cos(a), (R + r + .25) * math.sin(a), 0))
    m.add(foil(lathe([(0, 0), (.9, .1), (1.2, .5), (1.2, 2.0), (.5, 3.0), (0, 3.1)], 16, GOLD, 'z'), .02).at(0, 0, 7.8), tint=crinkle()); return fitr(m, 24)

def dish():
    m = Model('dish'); m.add(box(6.6, .42, 3.6, SILV, .06)); m.add(box(6.3, .10, 3.3, M('#c9ccd0', .35, .2), .02).at(0, -.26, 0))
    for i in range(4): m.add(cyl(.70, .10, 20, WHT, bev=.02).at(-2.4 + i * 1.6, -.36, -.75)); m.add(cyl(.56, .11, 20, M('#b9bec4', .4, .3)).at(-2.4 + i * 1.6, -.365, -.75))
    m.add(box(5.8, .08, 1.1, M('#26282c', .5)).at(0, -.33, .95)); [m.add(box(.62, .10, .3, GOLD, .02).at(-2.4 + i * .8, -.35, .95)) for i in range(7)]
    m.add(tube([(0, .1, 1.8), (0, .5, 2.4)], .16, 7, SILV))
    for i in range(7): panel(m, 5.6, 1.62, 11, 3, T(0, 1.4 + i * 1.72, 2.55, 0, 0, 0)); m.add(box(5.4, .08, .16, SILV).at(0, 2.26 + i * 1.72, 2.5)) if i < 6 else None
    for x in (-2.4, 2.4): m.add(tube([(x, -.1, -1.8), (x, -.6, -2.4)], .10, 6, SILV)); m.add(dishp(1.35, .45, 24, WHT, GOLD).rot('X', 128).at(x, -1.1, -3.0)); m.add(tube([(x, -1.1, -3.0), (x, -1.75, -4.0)], .04, 4, SILV)); m.add(cyl(.12, .22, 8, GOLD).at(x, -1.8, -4.05))
    m.add(foil(box(1.6, .5, 1.6, GOLD, .05), .02).at(1.8, .4, .4), tint=crinkle()); m.add(foil(box(1.3, .4, 1.9, MLI, .05), .02).at(-1.7, .36, .3)); m.add(nozzle(.26, .4, 12).rot('Y', 90).at(3.3, 0, .4)); m.add(cyl(.09, .1, 8, M('#ff2a1a', .3, 0, 0, BEACON)).at(-3.0, .26, -1.5)); return fitr(m, 13)

def roadster():
    """Somebody's convertible. The driver's seat is empty; the towel is on the passenger side."""
    c = {**cars.CARS['sports'], 'H': 1.12, 'L': 4.2, 'W': 1.88, 'st': [z * 4.2 / 4.55 for z in cars.CARS['sports']['st']]}; k = 4.2 / 4.55
    for q in ('top', 'belt', 'half'): c[q] = [(z * k, v + (.085 if q != 'half' and z < -.8 else 0) if q != 'half' else v * .94) for z, v in c[q]]
    c.update(ax=(-1.20, 1.20), nose='round', tail='split', wst='alloy', wr=.31, yb=.15); m = Model('roadster'); K = lambda q: curve(c[q]); W, h, H = c['W'], 2.1, 1.12; red = M('#c4060c', .18); cream, blk = M('#e9dcc0', .5), M('#17181a', .5); f = -1
    top, belt = K('top'), K('belt'); b = cars.shell(c['st'], top, belt, K('half'), lambda z: .16, [.14, .08, .02, 0, .06, .12, .14, .08], [.18, .10, .03, 0, .02, .05, .05, .03], .22); b.fit((-W / 2, None, -h), (W / 2, None, h)); b.mat(red); y = float(belt(-1.9)); B = lambda z: float(belt(z))
    b.imprint(rect(-9, 0, 9, .22), 'x', 0, blk, facing=-2); b.imprint([(-.36, .24), (.36, .24), (.46, .34), (-.46, .34)], 'z', f, BLACK, inset=.015, depth=.03, rim=CHROME)
    for s in (1, -1): b.imprint([(s * .50, y - .11), (s * .90, y - .10), (s * .92, y + .10), (s * .62, y + .06)], 'z', f, M('#1b1e22', .1), facing=.1); b.imprint(ring_pts(s * .72, y - .02, .062, 9), 'z', f, LAMP, facing=.1); b.imprint(ring_pts(s * .66, .62, .075, 10), 'z', 1, TAILR); b.imprint(ring_pts(s * .46, .62, .055, 10), 'z', 1, TAILR)
    for s in (1, -1): b.line([(-.62, .24), (-.66, .8)], 'x', s, .014); b.line([(.52, .24), (.60, .9)], 'x', s, .014); b.line([(s * .55, -h + .45), (s * .66, -.95)], 'y', 1, .014); b.line([(s * .60, 1.3), (s * .55, 1.95)], 'y', 1, .013)
    b.line([(-.55, -h + .45), (.55, -h + .45)], 'y', 1, .014)
    ck = [(-.64, -.66), (.64, -.66), (.70, -.3), (.70, .80), (.60, 1.0), (-.60, 1.0), (-.70, .80), (-.70, -.3)]; F = b.imprint(ck, 'y', 1, blk); r_ = bmesh.ops.extrude_face_region(b.bm, geom=F); b.kill([q for q in F if q.is_valid]); vs = [g for g in r_['geom'] if isinstance(g, bmesh.types.BMVert)]
    for v in vs: v.co.y = .30
    for v in vs:
        for q in v.link_faces: q[b.fx] = 0; q[b.m] = blk
    b.kill([q for q in b.bm.faces if q.normal.y < -.93 and q.calc_center_median().y < .24]); cars.arches(b, c['ax'], .31, .31, W / 2 - .30, W); m.add(b); m.add(box(1.4, .06, 3.4, DSTEEL, .02).at(0, .20, 0)); m.add(wheel_(.31), mirror=True, spots=[T(W / 2 - .125, .31, z) for z in c['ax']])
    for s in (1, -1):                                        # seats
        m.add(box(.50, .16, .52, cream, .05, 2).rot('X', -6).at(s * .35, .42, .28)); m.add(box(.48, .62, .15, cream, .06, 2).rot('X', 14).at(s * .35, .74, .60)); m.add(box(.26, .16, .10, cream, .045, 2).rot('X', 14).at(s * .35, 1.10, .70)); [m.add(box(.10, .10, .46, blk, .03).at(s * .35 + d, .49, .28)) for d in (.21, -.21)]
    m.add(box(1.34, .20, .34, blk, .07, 2).at(0, .70, -.60)); m.add(box(.34, .19, .02, glow('#7fd0ff', .20), .01).rot('X', -14).at(0, .80, -.43)); m.add(torus(.165, .017, 18, 6, blk).rot('X', 66).at(-.35, .80, -.28)); m.add(tube([(-.35, .74, -.50), (-.35, .80, -.28)], .03, 6, blk)); m.add(box(.30, .03, .03, CHROME).rot('X', 66).at(-.35, .80, -.28))
    m.add(box(.52, .03, .40, M('#e5b52a', .8), .012).rot('X', -6).at(.35, .515, .28)); m.add(box(.52, .40, .03, M('#e5b52a', .8), .012).rot('X', 14).at(.35, .74, .515))                                        # a towel. you know why.
    ws = [(-.70, .72, -.68), (-.60, 1.04, -.42), (.60, 1.04, -.42), (.70, .72, -.68)]; m.add(tube([ws[0], ws[1], (0, 1.09, -.46), ws[2], ws[3]], .024, 6, blk)); g = grid(lambda u, v: ((u * 2 - 1) * (.68 - .09 * v), .74 + .32 * v, -.68 + .24 * v - .05 * (1 - (u * 2 - 1) ** 2)), 6, 2, M('#2a3a44', .04), two=True); m.add(g)
    m.add(box(.16, .11, .09, red, .03, 2).at(.98, .86, -.52), mirror=True); m.add(box(.13, .08, .01, GLASS).at(.98, .86, -.468), mirror=True); m.add(box(.44, .10, .012, PLATE).at(0, .40, h)); [m.add(cyl(.04, .12, 9, CHROME, 'z').at(x, .24, h - .06)) for x in (-.12, .12)]
    return about(fitr(m, 8))
def wheel_(r): return cars.wheel(r, .235, 'alloy', 18)

def toolbag():
    m = Model('toolbag'); cv, st, tan = M('#dcdcd6', .8), M('#2b2d31', .75), M('#b98a4a', .75); yl = M('#f2c21a', .5)
    b = hull([(-1.5, -.85), (1.5, -.85), (1.62, -.2), (1.45, .72), (-1.45, .72), (-1.62, -.2)], 1.7, cv, .16, 2, cz=(-.8, 0, .8), cy=(-.3, .3), cx=(-.4, .4), warp=lambda x, y, z: (x * (1.06 - .16 * max(y, 0)) + .05 * math.sin(3 * z + y), y + .05 * math.cos(2.2 * z) * (1 if y > 0 else 0), z)); b.sharp = 70; m.add(b, tint=lambda P, N: 1 + .12 * fbm(P * 2.5, 1.)[..., None])
    m.add(box(1.25, .10, 2.5, st, .03).at(0, .70, 0)); m.add(box(1.8, .14, 3.2, st, .05).at(0, -.86, 0))
    for z in (-.85, .85): m.add(tube([(.92, -.8, z), (.95, .0, z), (.80, .75, z * .9), (.55, 1.35, z * .5), (0, 1.55, z * .4), (-.55, 1.35, z * .5), (-.80, .75, z * .9), (-.95, .0, z), (-.92, -.8, z)], .075, 6, st, up=(0, 0, 1), sx=1.6))
    m.add(box(.30, .75, 1.5, cv, .07, 2).at(.98, -.28, 0)); m.add(box(.05, .12, 1.4, yl).at(1.14, .02, 0)); m.add(box(.05, .42, .5, M('#d8431f', .6)).at(1.15, -.35, .35)); m.add(box(.05, .30, .30, M('#2b6cb8', .6)).at(1.15, -.35, -.35))
    S = CHROME; wr = Part()                                  # combination wrench
    wr.join(tube([(0, 0, 0), (0, 2.0, 0)], .11, 6, S, sx=.5)); wr.join(prism(ring_pts(0, 2.25, .34, 12, -50, 230, False) + ring_pts(0, 2.27, .17, 8, 230, -50, False), .13, S, 'z', .02)); m.add(wr.rot('Z', -16).rot('X', -14).at(.25, .35, -.95))
    dr = lathe([(.05, 0), (.05, 1.1), (.075, 1.12), (.17, 1.2), (.20, 1.35), (.18, 1.9), (.13, 2.02), (0, 2.04)], 10, [S, S, yl, yl, yl, st, st]); m.add(dr.rot('Z', 14).rot('X', 8).at(-.15, .35, -.2)); dr = lathe([(.05, 0), (.05, .9), (.075, .92), (.17, 1.0), (.20, 1.15), (.18, 1.7), (0, 1.84)], 10, [S, S, M('#d8301c', .4), M('#d8301c', .4), M('#d8301c', .4), st]); m.add(dr.rot('Z', -10).rot('X', 20).at(.1, .4, .35))
    m.add(cyl(.20, 1.7, 12, SILV, bev=.03).rot('Z', 22).rot('X', 30).at(-.35, 1.25, 1.05)); m.add(lathe([(.21, 0), (.06, .28), (.05, .5), (0, .52)], 12, yl).at(0, .85, 0).rot('Z', 22).rot('X', 30).at(-.35, 1.25, 1.05)); hm = Part(); hm.join(tube([(0, 0, 0), (0, 1.7, 0)], .08, 7, tan)); hm.join(box(.30, .30, .95, DSTEEL, .05).at(0, 1.75, 0)); m.add(hm.rot('Z', 26).at(-.35, .3, -.75))
    path = [(-.9, .1, 1.3)] + [(-1.5 - .55 * i, .5 + .55 * math.sin(i * 1.3), 1.5 + .45 * math.cos(i * 1.1) + .16 * i) for i in range(8)]; m.add(tube(path, .045, 5, M('#e8582a', .6))); m.add(torus(.20, .05, 12, 5, S).rot('X', 70).at(*path[-1])); return fitr(m, 6)

def decal(m, sf, pts, c, mat, face, rings=3):
    """Star-shaped outline (uv space, seen from c) draped over the surface sf(u, v); face(P) says which way is out."""
    q = Part(sharp=80); n = len(pts); R_ = [[q.bm.verts.new(sf(c[0] + (x - c[0]) * k / rings, c[1] + (y - c[1]) * k / rings)) for x, y in pts] for k in range(1, rings + 1)]; o = q.bm.verts.new(sf(*c))
    for i in range(n):
        j = (i + 1) % n; q.bm.faces.new((o, R_[0][i], R_[0][j])); [q.bm.faces.new((A[i], B[i], B[j], A[j])) for A, B in zip(R_, R_[1:])]
    q.mat(mat); q.bm.normal_update()
    if sum(f.normal.dot(V(face(f.calc_center_median()))) for f in q.bm.faces) < 0: bmesh.ops.reverse_faces(q.bm, faces=q.bm.faces)
    m.add(q)
def dense(pts, k=3): return [(a[0] + (b[0] - a[0]) * i / k, a[1] + (b[1] - a[1]) * i / k) for a, b in zip(pts, pts[1:] + pts[:1]) for i in range(k)]
HEART = [(.95 * math.sin(t) ** 3, .06 + .062 * (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t))) for t in np.linspace(0, 2 * math.pi, 37)[:-1]]
ARROW = [(-.95, -.28), (.05, -.28), (.05, -.78), (.95, 0), (.05, .78), (.05, .28), (-.95, .28)]     # points to +x

# ── airborne ─────────────────────────────────────────────────────────────────────────────────
def blimp():
    m = Model('blimp'); L, R = 45., 6.3; n = 32; prof = lambda t: R * (max(0, 1 - abs((t - .40) / (.40 if t < .4 else .60)) ** (2.1 if t < .4 else 1.75)) ** (.62 if t < .4 else .80)); ts = np.concatenate([[0, .004, .014, .035, .065], np.linspace(.11, .93, 17), [.965, .988, 1]])
    navy, wht, org = M('#16356b', .34), M('#eceae2', .36), M('#f0701c', .36); b = lathe([(prof(t), -L / 2 + L * t) for t in ts], n, wht, 'z', sharp=80); b.smooth()
    for f in b.bm.faces:
        c = f.calc_center_median(); t = (c.z + L / 2) / L; a = math.atan2(c.y, c.x)
        f[b.m] = navy if t > .76 or a < -.75 and a > -2.39 else org if .70 < t < .76 or t < .035 else wht
    m.add(b, tint=lambda P, N: 1 - .07 * (np.cos(np.arctan2(P[..., 1:2], P[..., 0:1]) * n) > .9) + .05 * fbm(P * .3, 1.)[..., None])
    for i in range(12): a = i * math.pi / 6; m.add(tube([(prof(t) * 1.012 * math.cos(a), prof(t) * 1.012 * math.sin(a), -L / 2 + L * t - .03) for t in (.002, .012, .035, .065, .10)], .07, 4, GREYB))
    for s in (1, -1):                                        # LED side screens: a giant arrow pointing at the ground, because marketing
        nu, nv = 24, 13; on, off, hot = glow('#ff8a1a', .11), M('#0d0e12', .4), glow('#ff2f5a', .12)
        px = lambda i, j: hot if j in (0, nv - 1) or i in (0, nu - 1) else off
        def sf(u, v): z = -11.5 + 15.5 * u; el = math.radians(-20 + 44 * v); rr = prof((z + L / 2) / L) + .06; return (s * rr * math.cos(el), rr * math.sin(el), z)
        p = grid(sf, nu, nv, px); p.bm.normal_update()
        if sum(f.normal.x * f.calc_center_median().x for f in p.bm.faces) < 0: bmesh.ops.reverse_faces(p.bm, faces=p.bm.faces)
        m.add(p); up = lambda u, v: V(sf(u, v)) + V((s, .3, 0)).normalized() * .09; [decal(m, up, dense([(cx + y * .115, .50 - x * .34) for x, y in ARROW]), (cx, .50 - .22 * .34), on, lambda P: (s, 0, 0)) for cx in (.25, .5, .75)]
    for a in (45, 135, 225, 315):                            # X tail
        f = prism([(12.2, 0), (15.8, 5.6), (20.2, 5.6), (20.6, 0)], .36, navy, 'x', .10).warp(lambda x, y, z: (x * (1 - .06 * y), y, z)); m.add(f.at(0, 1.35, 0).rot('Z', a)); m.add(prism([(18.1, 0), (18.6, 5.55), (20.25, 5.55), (20.65, 0)], .40, org, 'x', .05).at(0, 1.35, 0).rot('Z', a))
    y = -R - .55; g = hull([(-9.6, y + 1.2), (-9.9, y + .2), (-9.2, y - 1.0), (-1.2, y - 1.0), (-.2, y + 0), (-.2, y + 1.2)], 2.7, wht, .28, 2, cz=(-7, -4, -2)); [g.imprint(rect(-8.9 + i * 1.25, y - .15, -7.9 + i * 1.25, y + .72), 'x', 0, GLASS if i != 3 else WARMG, facing=-2, where=lambda f: abs(f.normal.x) > .6) for i in range(6)]; g.imprint(rect(-1.1, y - .2, 1.1, y + .85), 'z', -1, GLASS, facing=.2); g.imprint(rect(-10, y - .82, 0, y - .55), 'x', 0, org, facing=-2); m.add(g); m.add(box(2.2, 1.0, 8.0, navy, .2).at(0, y + 1.3, -4.8))
    for s in (1, -1): m.add(tube([(s * 1.3, y + .2, -2.4), (s * 3.3, y + .5, -2.4)], .16, 6, GREYB)); m.add(lathe([(1.02, -.6), (1.15, -.5), (1.12, .5), (1.0, .55), (.95, 0)], 18, org, 'z').at(s * 3.9, y + .6, -2.4)); m.add(cyl(.24, 1.3, 9, GREYB, 'z', bev=.08).at(s * 3.9, y + .6, -2.3)); [m.add(box(.16, 1.9, .05, BLACK).rot('Z', q).at(s * 3.9, y + .6, -2.7)) for q in (20, 110)]
    m.add(ico(.22, 1, M('#ff2a1a', .3, 0, 0, BEACON)).at(0, R + .15, -5)); m.add(ico(.22, 1, M('#ff2a1a', .3, 0, 0, BEACON)).at(0, y - 1.15, -3)); m.add(tube([(0, y - 1, -6.5), (0, y - 1.7, -6.5)], .10, 5, GREYB)); m.add(cyl(.28, .2, 9, BLACK).at(0, y - 1.75, -6.5)); return m
GREYB = M('#7e858c', .4, .6); WARMG = glow('#ffcf8a', .14)

def weatherballoon():
    m = Model('weatherballoon'); lat = M('#e9e4da', .24); n = 28; R = 5.0; pf = [(0, R * 1.06)] + [(R * math.sin(a) * (1 - .10 * max(0, -math.cos(a))), R * math.cos(a) * (1.06 if math.cos(a) > 0 else 1.22)) for a in np.linspace(.25, 2.85, 13)] + [(.42, -R * 1.27), (.30, -R * 1.36), (.38, -R * 1.42), (0, -R * 1.42)]
    m.add(lathe([(r, h) for r, h in pf][::-1], n, lat, sharp=80), tint=lambda P, N: (.86 + .14 * np.clip(P[..., 1:2] / R, -1, 1)) * (1 - .06 * (np.cos(np.arctan2(P[..., 0:1], P[..., 2:3]) * 14) > .93))); y = -R * 1.42
    m.add(tube([(0, y, 0), (0, y - 2.4, 0)], .035, 4, BLACK)); p = Part(sharp=30); q = Part(sharp=30)
    for i in range(10):
        a, b = i * math.pi / 5, (i + 1) * math.pi / 5; c = M('#f0541c', .6) if i % 2 else M('#f4efe6', .6); P_ = lambda r, h, t: (r * math.sin(t), y - 1.0 + h, r * math.cos(t))
        for (r0, h0), (r1, h1) in zip(((.05, .1), (.55, -.05), (.95, -.55), (1.05, -1.25)), ((.55, -.05), (.95, -.55), (1.05, -1.25), (.98, -1.7))): p.poly([P_(r0, h0, a), P_(r1, h1, a), P_(r1, h1, b), P_(r0, h0, b)], c)
        m.add(tube([P_(.98, -1.7, a), (0, y - 4.6, 0)], .014, 3, BLACK))
    q = p.copy(); bmesh.ops.reverse_faces(q.bm, faces=q.bm.faces); m.add(p.join(q)); m.add(tube([(0, y - 2.4, 0), (0, y - 5.2, 0)], .03, 4, BLACK)); b = box(1.5, 1.2, 1.3, M('#f2f1ec', .7), .08, 2).at(0, y - 5.8, 0); b.imprint(rect(-9, y - 5.95, 9, y - 5.7), 'z', 0, M('#e0402a', .5), facing=-2, where=lambda f: abs(f.normal.y) < .5); m.add(b)
    m.add(lathe([(1.15, 0), (1.25, .06), (.6, .24), (.35, .42), (0, .46)], 20, SILV).at(0, y - 6.8, 0)); m.add(lathe([(0, -.24), (.6, -.18), (1.15, 0)], 20, SILV).at(0, y - 6.8, 0)); [m.add(ico(.075, 1, glow('#7dffcf', .5)).at(.85 * math.cos(a), y - 6.92, .85 * math.sin(a))) for a in np.arange(8) * math.pi / 4]  # officially a weather balloon
    m.add(tube([(.6, y - 5.3, .5), (.9, y - 4.2, .7)], .02, 4, STEEL)); m.add(cyl(.09, .12, 7, M('#ff2a1a', .3, 0, 0, BEACON)).at(-.5, y - 5.12, .4)); P = np.concatenate(m.P).reshape(-1, 3); c = (P[:, 1].max() + P[:, 1].min()) / 2; m.P = [p - np.array([0, c, 0], np.float32) for p in m.P]; return m

def drone():
    m = Model('drone'); K, W_, O = M('#1b1d21', .38, .3), M('#e8e9ea', .35), M('#ff6a13', .4); b = hull([(-1.5, -.18), (-1.75, .05), (-1.4, .42), (-.4, .62), (1.0, .55), (1.6, .25), (1.5, -.18)], 1.5, W_, .16, 2, cz=(-.8, .4), warp=lambda x, y, z: (x * (1 - .16 * abs(z / 1.6) ** 2), y, z)); b.imprint(rect(-9, -.3, 9, .06), 'x', 0, K, facing=-2); b.imprint([(-.42, .10), (.42, .10), (.34, .36), (-.34, .36)], 'z', -1, GLASS, facing=.1); m.add(b)
    m.add(box(.9, .10, 1.2, O, .03).at(0, .62, .3))
    for sx in (1, -1):
        for sz in (1, -1):
            x, z = sx * 3.0, sz * 2.6; m.add(tube([(sx * .55, .25, sz * .75), (sx * 1.6, .42, sz * 1.5), (x, .45, z)], [.17, .13, .12], 8, K)); m.add(lathe([(.30, -.25), (.32, .15), (.24, .30), (.10, .36), (.10, .50), (0, .52)], 14, [K, O, K, K, K]).at(x, .50, z))
            a = sx * 25 + sz * 40; bl = Part(sharp=60); [bl.join(prism([(.08, -.06), (.5, -.15), (1.7, -.10), (1.95, 0), (1.7, .06), (.4, .09), (.08, .06)], .03, K, 'y').warp(lambda u, v, w: (u, v + w * .35, w)).rot('Y', r)) for r in (0, 180)]; m.add(bl.rot('Y', a).at(x, 1.03, z))
            m.add(torus(2.08, .055, 30, 5, O if sz < 0 else W_).at(x, .92, z)); [m.add(tube([(x + .28 * math.cos(q), .60, z + .28 * math.sin(q)), (x + 2.06 * math.cos(q), .90, z + 2.06 * math.sin(q))], .035, 4, K)) for q in np.arange(3) * 2.094 + .5]
            m.add(ico(.10, 1, glow('#ff2a1a' if sz > 0 else '#2aff6a', .7)).at(x, .20, z))
    for s in (1, -1): m.add(tube([(s * .5, -.1, -.9), (s * .95, -1.5, -1.0), (s * .95, -1.75, -1.0)], .06, 6, K)); m.add(tube([(s * .5, -.1, .9), (s * .95, -1.5, 1.0), (s * .95, -1.75, 1.0)], .06, 6, K)); m.add(tube([(s * .95, -1.75, -1.6), (s * .95, -1.75, 1.6)], .07, 6, K))
    card = M('#b98452', .85); m.add(box(1.5, 1.15, 1.6, card, .02).at(0, -.85, 0)); m.add(box(.26, 1.17, 1.62, M('#d8b98a', .5)).at(0, -.85, 0)); m.add(box(.012, .5, .7, M('#f2f0ea', .6)).at(.755, -.8, .2)); [m.add(box(.016, .22, w, BLACK).at(.758, -.74, .0 + i * .09)) for i, w in enumerate((.05, .025, .06, .03, .05, .025))]; m.add(box(.012, .18, .18, M('#c8281e', .5)).at(-.755, -.6, .4)); m.add(cyl(.16, .16, 10, K, 'z').at(0, -.05, -1.62)); m.add(cyl(.10, .18, 10, GLASS, 'z').at(0, -.05, -1.64))
    m.P = [p * 1.15 for p in m.P]; return m

def banner():
    """Fixed-wing drone towing an aerial ad. Nose -Z, banner streams behind."""
    m = Model('banner'); W_, O, K = M('#eceae4', .35), M('#ff5a1f', .4), M('#1b1d21', .4); D = -7.6
    m.add(lathe([(0, -1.9), (.16, -1.85), (.36, -1.4), (.44, -.6), (.42, .3), (.20, 1.4), (.12, 2.3), (0, 2.34)], 14, [O, O, W_, W_, W_, W_, W_], 'z', sharp=70).at(0, 0, D)); m.add(prism([(-.62, -.38), (.62, -.38), (.62, .30), (-.62, .38)], .08, W_, 'y', .02).scale(5.4, 1, 1).at(0, .30, D - .1)); m.add(box(1.0, .10, .78, O, .02).at(3.0, .31, D - .1), mirror=True)
    m.add(box(2.1, .06, .5, W_, .02).at(0, .85, D + 2.1)); m.add(prism([(1.6, .05), (2.2, .05), (2.42, .92), (2.0, .92)], .06, O, 'x', .015).at(0, 0, D)); m.add(cyl(.07, .1, 8, K, 'z').at(0, 0, D - 1.92)); m.add(box(1.5, .13, .035, K).rot('Z', 28).at(0, 0, D - 1.95)); m.add(cyl(.20, .3, 10, GLASS, 'z').at(0, -.36, D - .8)); m.add(ico(.09, 1, glow('#ff2a1a', .7)).at(-3.4, .3, D - .1)); m.add(ico(.09, 1, glow('#2aff6a', .7)).at(3.4, .3, D - .1))
    z0, z1, h = D + 4.8, 11.0, 1.75; m.add(tube([(0, 0, D + 2.3), (0, -.2, z0 - 1.0)], .025, 4, K)); [m.add(tube([(0, -.2, z0 - 1.0), (0, s * h - .1, z0)], .02, 3, K)) for s in (1, -1)]; m.add(tube([(0, -h - .15, z0), (0, h - .05, z0)], .05, 5, K)); nu, nv = 60, 12
    pk, wh, bk = M('#ff2f7e', .7), M('#fff6ea', .7), M('#231a3a', .7)
    n = 5; px = lambda i, j: bk if j in (0, nv - 1) or i == 0 else (pk, M('#ffb01f', .7), pk, M('#27b7d8', .7), pk)[min(n - 1, i * n // nu)]
    sf = lambda u, v: ((.10 + .55 * u) * math.sin(u * 11) * 1.0 + .12 * math.sin(v * 5 + u * 17), (v * 2 - 1) * h - .1 - .5 * u * u + .10 * math.sin(u * 9 + v * 2), z0 + (z1 - z0) * u); b = grid(sf, nu, nv, px, two=True); b.sharp = 80; m.add(b); asp = 2 * h / (z1 - z0)
    for k in range(n):
        c = (k + .5) / n
        for s in (1, -1): decal(m, lambda u, v: tuple(V(sf(u, v)) + V((s * .07, 0, 0))), HEART_(c, asp) if k % 2 == 0 else dense([(c - x * .5 * asp * .72, .5 + y * .36) for x, y in ARROW]), (c - (0 if k % 2 == 0 else .22 * .5 * asp * .72), .5), wh, lambda P: (s, 0, 0), 4)
    return m
HEART_ = lambda c, a: [(c + x * .5 * a * .74, .5 + y * .37) for x, y in HEART]

S = lambda f, r, cap=5200: ('s_' + f.__name__, (f, dict(pack='space', cap=cap, ao=dict(ao=r, ground=False))))
A = lambda f, r, cap=5200: ('a_' + f.__name__, (f, dict(pack='space', cap=cap, ao=dict(ao=r, ground=False))))
MODELS = dict([S(comsat, 3.5), S(spy, 3), S(telescope, 4), S(cubesat, 2.2), S(station, 5, 9000), S(dish, 2.8), S(roadster, 2.2, 6500), S(toolbag, 2.2), A(blimp, 5), A(weatherballoon, 3, 4000), A(drone, 1.8), A(banner, 1.5)])
