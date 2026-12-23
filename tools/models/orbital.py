"""The ring ship, as a kit of parts the renderer assembles (twelve modules of three kinds, four spokes, a hub, docking latches), and the truss station.
Module axes: x = along the rim, +y = outwards, +z = aft, towards whoever is docking. Origin = where the module sits on the rim circle (R 36)."""
from kit import *
from trucks import hull
from space import GOLD, SILV, MLI, WHT, GRID, foil, panel, dishp, nozzle, crinkle, fitr

CER, CER2, WARM = M('#d6d3ca', .46), M('#b9b8b2', .5), M('#c9bfa9', .52); TILE = M('#1c1d20', .72); GUN = M('#4b4f55', .42, .8); SOOT = M('#2a2c30', .6, .5); ORG = M('#d9601a', .42); YEL = M('#e3b21c', .45); COPPER = M('#b86a3a', .3, 1); RAD = M('#14161c', .34, .3)
WIN = [glow('#ffd08a', .11), glow('#ffc070', .07), glow('#bfe0ff', .08), glow('#ffe6bd', .15)]; FLOOD = M('#ffffff', .2, 0, 0, HEAD); THROAT = M('#ff9a50', .2, 0, 0, HEAD); RED = M('#ff2a1a', .3, 0, 0, BEACON); GRN = M('#2aff7a', .3, 0, 0, BEACON)
RIM = 36.; key = lambda x, y, z: (x * (RIM + y) / RIM, y, z)

def cells(x0, y0, x1, y1, R, mn, out, lv=0):
    w, h = x1 - x0, y1 - y0
    if max(w, h) < mn * 1.7 or (lv > 3 and R.random() < .15): out.append((x0, y0, x1, y1)); return out
    c = R.uniform(.32, .68)
    if w > h: cells(x0, y0, x0 + w * c, y1, R, mn, out, lv + 1); return cells(x0 + w * c, y0, x1, y1, R, mn, out, lv + 1)
    cells(x0, y0, x1, y0 + h * c, R, mn, out, lv + 1); return cells(x0, y0 + h * c, x1, y1, R, mn, out, lv + 1)
def greeb(m, mtx, w, h, R, mn=.7, hi=.45, fill=.8, mats=(CER2, GUN, SOOT, CER, GUN, WARM), lock=False):
    """Machinery on a w x h plate in the local XY plane, growing towards +Z: guillotine cells, each with a block, a stack, a bottle or slats."""
    if LOD: mn, fill = mn * 2.2, fill * .8
    p = Part(sharp=30)
    def blk(x0, y0, x1, y1, z0, z1, mt, t=.12):
        a = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)]; q = min(x1 - x0, y1 - y0) * t; b = [(x0 + q, y0 + q, z1), (x1 - q, y0 + q, z1), (x1 - q, y1 - q, z1), (x0 + q, y1 - q, z1)]
        p.poly(b, mt); [p.poly([a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]], mt) for i in range(4)]
    for x0, y0, x1, y1 in cells(-w / 2, -h / 2, w / 2, h / 2, R, mn, []):
        if R.random() > fill: continue
        g = .05; x0, y0, x1, y1 = x0 + g, y0 + g, x1 - g, y1 - g; H = hi * R.uniform(.25, 1) ** 1.4; mt = R.choice(mats); k = R.random(); lx, ly = x1 - x0, y1 - y0
        if k < .2 and not LOD and min(lx, ly) > .3: r = min(lx, ly) * .42; c = cyl(r, max(lx, ly) * .92, 8, R.choice((SILV, GOLD, CER, ORG)), 'x' if lx > ly else 'y', bev=r * .35).at((x0 + x1) / 2, (y0 + y1) / 2, r * .8); m.add(c, spots=[mtx]); continue
        if k < .36 and not LOD and lx > .5 and ly > .5: blk(x0, y0, x1, y1, 0, H * .3, SOOT); n = 4; [blk(x0 + lx * .08, y0 + ly * (i + .15) / n, x1 - lx * .08, y0 + ly * (i + .75) / n, H * .3, H * .75, mt) for i in range(n)]; continue
        blk(x0, y0, x1, y1, 0, H, mt)
        if k > .62 and not LOD: a, b = R.uniform(.12, .3), R.uniform(.12, .3); blk(x0 + lx * a, y0 + ly * b, x1 - lx * .2, y1 - ly * .2, H, H * R.uniform(1.25, 1.8), R.choice(mats))
    m.add(p, spots=[mtx], lock=lock)
OUT = lambda x, y, z=0: Matrix.Translation((x, y, z)) @ Matrix.Rotation(-math.pi / 2, 4, 'X')      # plate facing +y
INN = lambda x, y, z=0: Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.pi / 2, 4, 'X')       # plate facing -y
AFT = lambda x, y, z: Matrix.Translation((x, y, z)); FWD = lambda x, y, z: Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.pi, 4, 'Y')

def collars(m, x0=7.7):
    """Half of the flexible joint to each neighbour, plus its four struts."""
    e = RIM * math.tan(math.pi / 12) + .05
    for s in (1, -1):
        n = seg(5, 1); pf = [(2.75 if i % 2 else 3.15, x0 + (e - x0) * i / (2 * n)) for i in range(2 * n + 1)]; p = lathe(pf, seg(20, 10), SOOT, 'x', sharp=20); m.add(p if s > 0 else p.rot('Y', 180))
        m.add(lathe([(3.1, x0 - .3), (3.55, x0 - .1), (3.55, x0 + .25), (3.1, x0 + .3)], seg(20, 10), CER2, 'x').rot('Y', 0 if s > 0 else 180))
        if LOD: continue
        for y in (3.2, -3.0):
            for z in (3.1, -3.1): m.add(tube([(s * (x0 - .5) * (RIM + y) / RIM, y, z), (s * e * (RIM + y) / RIM, y, z)], .14, 6, YEL if y > 0 else GUN)); m.add(box(.5, .6, .6, GUN, .06).at(s * (x0 - .3) * (RIM + y) / RIM, y, z))
def lights(m, x0, x1, ys, z, face, R, w=.62, h=.36, step=.98, lit=.74):
    n = int((x1 - x0) / step); p = Part(sharp=10)
    for y in ys:
        for i in range(n):
            if LOD and i % 2: continue
            x = x0 + (i + .5) * (x1 - x0) / n; a, b = w / 2 * (2.2 if LOD else 1), h / 2; mt = R.choice(WIN) if R.random() < lit else GLASS; q = [(x - a, y - b, z), (x + a, y - b, z), (x + a, y + b, z), (x - a, y + b, z)]; f = p.poly(q if face > 0 else q[::-1], mt)
    m.add(p, lock=True)
def rail(m, pts, r=.045):
    if LOD: return
    m.add(tube(pts, r, 4, YEL)); [m.add(box(.07, .07, .3, GUN).at(x, y, z - .12 * (1 if z > 0 else -1))) for x, y, z in pts]
def octo(z, y0, y1, c): return [(-z, y0 + c), (-z + c, y0), (z - c, y0), (z, y0 + c), (z, y1 - c), (z - c, y1), (-z + c, y1), (-z, y1 - c)]
def shell_(L, z, y0, y1, c, mat):
    return hull(octo(z, y0, y1, c), L, mat, .14, seg(2, 1), cx=(-5.4, -2.7, 0, 2.7, 5.4), cz=(-1.4, 1.4), cy=(-1.4, 1.6), warp=key)

def hab():
    m = Model('k_hab'); R = random.Random(11); b = shell_(15.6, 4.3, -4.2, 4.5, 1.5, CER); b.bm.normal_update(); b.mat(TILE, lambda f: f.normal.z < -.55); b.mat(CER2, lambda f: f.normal.y > .85)
    for s in (1, -1): b.imprint(rect(-6.5, -1.35, 6.5, 1.0), 'z', s, SOOT, inset=.05, depth=.24, rim=GUN)
    if not LOD:
        b.imprint(rect(-6.9, 1.75, -2.3, 2.75), 'z', 1, WARM, inset=.04, depth=.05, rim=GAP); b.imprint(rect(2.3, 1.75, 6.9, 2.75), 'z', 1, WARM, inset=.04, depth=.05, rim=GAP)
        for x in (-5.2, -2.6, 2.6, 5.2): b.line([(x, -9), (x, 9)], 'z', 1, .05); b.line([(x, -9), (x, 9)], 'z', -1, .05); b.line([(x, -9), (x, 9)], 'y', 1, .05)
    m.add(b); lights(m, -6.3, 6.3, (-.62, .30), 4.12, 1, R); lights(m, -6.3, 6.3, (-.62, .30), -4.12, -1, R, lit=.5); collars(m)
    for s in (1, -1): greeb(m, OUT(s * 4.6, 4.46), 6.0, 5.0, R, .8, .38); rail(m, [(x, 1.35, s * 4.62) for x in (-6.6, -3.3, 0, 3.3, 6.6)]); rail(m, [(x, -1.7, s * 4.62) for x in (-6.2, -3.1, 0, 3.1, 6.2)])
    m.add(cyl(1.35, .5, seg(20, 10), CER, bev=.12).at(0, 4.6, 0)); m.add(cyl(1.0, .3, seg(20, 10), ORG, bev=.08).at(0, 4.85, 0)); greeb(m, INN(4.4, -4.16), 5.0, 4.6, R, .8, .3); greeb(m, INN(-4.4, -4.16), 5.0, 4.6, R, .8, .3)
    m.add(lathe([(2.5, -5.0), (2.5, -4.6), (2.1, -4.4), (2.1, -4.0)], seg(20, 10), [GUN, CER2, GUN])); m.add(ico(.2, 1, RED).at(6.4, 4.9, 2.2)); m.add(ico(.2, 1, GRN).at(-6.4, 4.9, 2.2))
    if not LOD:
        for x in (-7.2, 7.2):                                  # floodlights that wash the hull, thruster quads
            m.add(box(.5, .4, .5, GUN, .05).at(x, -2.4, 4.5)); m.add(cyl(.17, .08, 10, FLOOD, 'z').at(x, -2.4, 4.78)); m.add(box(.8, .5, .8, CER, .1).at(x * 1.08, 4.3, -2.4)); [m.add(nozzle(.17, .34, 8).rot('Y', a).at(x * 1.08 + .5 * math.sin(math.radians(a)), 4.45, -2.4 + .5 * math.cos(math.radians(a)))) for a in (0, 90, 180, 270)]
        m.add(tube([(-1.8, 4.5, -3.0), (-1.8, 5.6, -3.0)], .04, 4, SILV)); m.add(dishp(.75, .24, 16, WHT, GRID).rot('X', -50).at(1.9, 5.0, -2.6)); [m.add(tube([(x, -3.1, 3.4), (x, -1.6, 4.45)], .07, 5, COPPER)) for x in (-4.9, -4.6, -4.3)]
    return m

def cargo():
    m = Model('k_cargo'); R = random.Random(23); fr = Part(sharp=30)
    for y in (3.9, -3.7):
        for z in (3.7, -3.7): fr.join(box(15.4, .5, .5, CER2, .05).at(0, y, z))
    for x in (-7.5, -2.5, 2.5, 7.5):
        for y in (3.9, -3.7): fr.join(box(.4, .4, 7.2, CER2).at(x, y, 0))
        for z in (3.7, -3.7): fr.join(box(.4, 7.2, .4, CER2).at(x, .1, z))
    if not LOD:
        for z in (3.7, -3.7):
            for i, x in enumerate((-7.5, -2.5, 2.5)): d = (-1) ** i; fr.join(tube([(x, .1 - 3.6 * d, z), (x + 5, .1 + 3.6 * d, z)], .13, 5, GUN))
        for i, x in enumerate((-7.5, -2.5, 2.5)): d = (-1) ** i; fr.join(tube([(x, 3.9, -3.5 * d), (x + 5, 3.9, 3.5 * d)], .13, 5, GUN))
    m.add(fr.warp(key)); m.add(box(15.0, .7, .9, SOOT, .08).at(0, .1, 0)); collars(m)
    for s in (1, -1): m.add(hull(octo(3.4, -3.4, 3.5, 1.3), .55, CER, .10, 1).at(s * 7.45, 0, 0))
    # aft side: freight; inside: bottles
    for i, (x, c) in enumerate(((-5.0, ORG), (0, WARM), (5.0, M('#2f6f86', .45)))):
        for y, h in ((1.95, 3.1), (-1.75, 3.1)):
            cc = c if (i + (y > 0)) % 2 else (CER2, ORG, GOLD)[i]; b = box(4.3, h, 2.5, cc, .09); m.add(b.at(x * (RIM + y) / RIM, y, 2.35))
            if not LOD: [m.add(box(.14, h * .9, .12, cc).at(x * (RIM + y) / RIM + q, y, 3.64)) for q in (-1.7, -1.15, -.6, -.05, .5, 1.05, 1.6)]; m.add(box(.7, .5, .05, M('#eeeade', .5)).at(x * (RIM + y) / RIM + 1.3, y + h * .28, 3.72)); m.add(box(4.0, .12, .16, YEL).at(x * (RIM + y) / RIM, y - h * .42, 3.66))
    for x in (-5, 0, 5):
        t = foil(cyl(1.75, 4.2, seg(18, 9), GOLD if x else SILV, 'x', bev=.5), .02) if not LOD else cyl(1.75, 4.2, 9, GOLD if x else SILV, 'x'); m.add(t.at(x, 1.7, -1.9), tint=crinkle(.2)); m.add(cyl(1.6, 4.2, seg(18, 9), CER if x else ORG, 'x', bev=.5).at(x, -1.8, -1.9))
        for q in (-1.4, 1.4): m.add(lathe([(1.78, -.10), (1.90, -.07), (1.90, .07), (1.78, .10)], seg(18, 9), GUN, 'x').at(x + q, 1.7, -1.9))
    greeb(m, INN(0, -3.9), 13, 3.0, R, .9, .3, .55); m.add(ico(.2, 1, RED).at(0, 4.3, 3.7)); greeb(m, OUT(0, 4.1, -.4), 4.2, 3.2, R, .7, .4, .8)
    if not LOD: [m.add(tube([(-7.2, y, z), (-3, y + .3, z), (2, y - .2, z), (7.2, y, z)], .10, 5, c)) for y, z, c in ((.75, .7, COPPER), (.5, .75, COPPER), (-.55, .75, YEL))]; [(m.add(box(.4, .34, .4, GUN, .04).at(x, 3.4, 4.0)), m.add(cyl(.15, .08, 10, FLOOD, 'z').at(x, 3.4, 4.22))) for x in (-6.6, 6.6)]
    return m

def drive():
    m = Model('k_drive'); R = random.Random(37); b = shell_(15.6, 3.0, -4.0, 4.4, 1.2, CER2); b.bm.normal_update(); b.mat(TILE, lambda f: f.normal.z < -.55); b.mat(CER, lambda f: abs(f.normal.y) > .85)
    if not LOD: b.imprint(rect(-7.0, 1.6, 7.0, 2.6), 'z', 1, ORG, inset=.03, depth=.03, rim=GAP); [b.line([(x, -9), (x, 9)], 'z', -1, .05) for x in (-5.2, -2.6, 0, 2.6, 5.2)]
    m.add(b.at(0, 0, -1.3)); collars(m); lights(m, -6.6, 6.6, (3.05,), 1.74, 1, R, .5, .26, 1.1, .5)
    for s in (1, -1):
        x = s * 3.75; r = 2.05; n = seg(30, 12)
        prof = [(.62, 1.5), (.70, 1.9), (1.15, 2.7), (1.62, 3.8), (1.92, 5.0), (r, 5.9)]; m.add(lathe(prof, n, [GUN, SOOT, SOOT, SOOT, COPPER], 'z', sharp=60).at(x, -.35, 0)); inner = lathe([(a - .06, z) for a, z in prof][::-1], n, [SOOT, SOOT, SOOT, COPPER, THROAT], 'z', sharp=60); m.add(inner.at(x, -.35, 0)); m.add(lathe([(r - .06, 5.9), (r - .06, 5.96), (r + .06, 5.96), (r + .06, 5.9)][::-1], n, SILV, 'z').at(x, -.35, 0)); m.add(cyl(.6, .06, seg(16, 8), THROAT, 'z').at(x, -.35, 1.86))
        if not LOD:
            for q in (3.0, 3.9, 4.8): k = float(np.interp(q, [z for _, z in prof], [a for a, _ in prof])); m.add(torus(k + .04, .07, n, 5, SILV, 'z').at(x, -.35, q))
            for a in range(0, 360, 60): c, q = math.cos(math.radians(a)), math.sin(math.radians(a)); m.add(tube([(x + 1.9 * c, -.35 + 1.9 * q, 1.4), (x + 1.02 * c, -.35 + 1.02 * q, 2.4)], .09, 5, SILV))
            m.add(tube([(x - 1.6, -2.9, 1.5), (x - 1.7, -2.4, 2.3), (x - 1.0, -1.1, 2.5)], .22, 8, COPPER)); m.add(cyl(.55, 1.3, 12, SILV, 'x', bev=.12).at(x + 1.2, -3.0, 2.0))
        m.add(sphere(1.05, seg(18, 9), seg(11, 6), GOLD).at(s * 7.0, -2.4, 1.9)); m.add(sphere(.8, seg(16, 8), seg(9, 5), SILV).at(s * 6.9, .3, 2.0))
    m.add(cyl(.95, 3.4, seg(18, 9), ORG, 'y', bev=.3).at(0, -.8, 2.0)); greeb(m, OUT(0, 4.36, -1.3), 12.6, 3.4, R, .75, .42); greeb(m, INN(0, -3.96, -1.3), 12.6, 3.4, R, .85, .3)
    for i in range(seg(9, 5)): m.add(box(1.0, .9, .10, RAD).at(-6.4 + i * (1.6 if not LOD else 3.2), 4.75, 1.1))                          # radiator fins
    m.add(ico(.2, 1, RED).at(-7.0, 4.9, -2)); m.add(ico(.2, 1, RED).at(7.0, 4.9, -2)); return m

def hub():
    m = Model('k_hub'); R = random.Random(5); n = seg(48, 20)
    body = lathe([(0, -8.2), (.9, -8.2), (1.5, -7.6), (2.9, -7.2), (4.3, -6.4), (4.9, -5.6), (4.9, -3.2), (5.35, -3.0), (5.35, 2.6), (4.9, 2.9), (4.9, 4.3), (4.4, 5.1), (3.5, 6.2), (3.15, 6.5), (3.15, 8.7), (3.35, 8.9), (3.35, 9.9), (3.1, 10.1), (2.72, 10.1), (2.6, 9.9), (2.28, 9.65), (2.22, 9.5), (1.80, 9.2), (1.74, 9.06), (1.24, 8.75), (0, 8.7)], n,
                 [GLASS, GUN, TILE, TILE, TILE, CER, GUN, CER, GUN, CER2, CER, CER, GUN, CER, GUN, YEL, SILV, SILV, YEL, SOOT, ORG, SOOT, CER2, SOOT, TILE], 'z'); m.add(body)
    m.add(lathe([(.95, 8.80), (1.05, 8.80), (1.05, 8.74)], n, [glow('#ff8a3a', .5), GUN], 'z'), lock=True); m.add(box(1.7, .10, .06, glow('#ffd9a0', .4)).at(0, 0, 8.80), lock=True); m.add(box(.10, 1.7, .06, glow('#ffd9a0', .4)).at(0, 0, 8.80), lock=True)
    for j, (z, rr) in enumerate(((-4.9, 4.94), (-4.0, 4.94), (-1.6, 5.39), (.0, 5.39), (1.5, 5.39))):                                                             # lit window bands
        p = Part(sharp=10)
        for i in range(seg(44, 14)):
            if R.random() < .2: continue
            a = 2 * math.pi * (i + .5) / seg(44, 14); aa = (a + math.pi / 4) % (math.pi / 2) - math.pi / 4
            if j > 1 and abs(aa) < .52: continue
            t, d = V((-math.sin(a), math.cos(a), 0)), V((math.cos(a), math.sin(a), 0)); c = d * rr + V((0, 0, z)); w, h = .23 * (1 if not LOD else 2.6), .2; q = [c - t * w + V((0, 0, h)), c - t * w - V((0, 0, h)), c + t * w - V((0, 0, h)), c + t * w + V((0, 0, h))]; p.poly(q, R.choice(WIN) if R.random() < .8 else GLASS); p.bm.normal_update()
        for f in p.bm.faces:
            if f.normal.dot(V((f.calc_center_median().x, f.calc_center_median().y, 0))) < 0: f.normal_flip()
        m.add(p, lock=True)
    for k in range(4):
        a = k * 90; m.add(lathe([(2.3, 4.8), (2.3, 5.9), (1.9, 6.2), (1.9, 6.7)], seg(24, 10), [CER, GUN, SILV], 'x').rot('Z', a)); m.add(box(1.2, 3.3, 4.2, CER2, .2).at(5.5, 0, 0).rot('Z', a)); b = a + 45; mt = Matrix.Rotation(math.radians(b), 4, 'Z')
        m.add(sphere(1.25, seg(18, 9), seg(11, 6), (GOLD, SILV)[k % 2]).at(6.1, 0, -4.2).rot('Z', b)); m.add(sphere(.85, seg(14, 8), seg(8, 5), CER).at(6.3, 1.5, -2.1).rot('Z', b)); m.add(sphere(.85, seg(14, 8), seg(8, 5), CER).at(6.3, -1.5, -2.1).rot('Z', b))
        greeb(m, mt @ Matrix.Translation((5.25, 0, .6)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'), 3.8, 4.4, R, .62, .85); greeb(m, mt @ Matrix.Translation((4.15, 0, 5.2)) @ Matrix.Rotation(math.radians(48), 4, 'Y'), 1.5, 3.2, R, .5, .35)
        arm = hull([(5.9, 3.3), (6.5, 3.3), (5.6, 7.4), (5.0, 7.4)], .62, CER, .06, 1); m.add(arm.rot('Z', b - 90)); m.add(box(.26, 3.9, .06, SOOT).rot('X', -12.4).at(0, 5.35, 6.13).rot('Z', b - 90))                          # guide light arms; the lamps are effects
    if not LOD:
        for i in range(24): a = i * 15; m.add(box(.10, .5, .95, YEL if i % 6 == 0 else GUN).at(0, 3.38, 9.4).rot('Z', a))
        for a in (20, 110, 200, 290): m.add(tube([(3.22, 0, 6.5), (3.5, 0, 7.6), (3.42, 0, 8.8)], .10, 6, COPPER).rot('Z', a)); m.add(tube([(3.22, 0, 6.5), (3.5, 0, 7.6), (3.42, 0, 8.8)], .10, 6, COPPER).rot('Z', a + 9)); m.add(box(.5, .5, .7, GUN, .06).at(3.5, 0, 7.0).rot('Z', a + 32)); m.add(cyl(.16, .08, 10, FLOOD, 'z').at(3.55, 0, 7.4).rot('Z', a + 32))
        m.add(dishp(1.5, .5, 24, WHT, GRID).rot('Y', 180).rot('X', 25).at(0, 3.0, -7.4)); m.add(tube([(0, 2.4, -6.6), (0, 3.0, -7.4)], .12, 6, SILV)); [m.add(tube([(x, y, -7.0), (x * 1.5, y * 1.5, -10.4)], .04, 4, SILV)) for x, y in ((1.6, -1.2), (-1.8, -.6), (.2, -2.2))]
    m.add(lathe([(1.0, -8.45), (1.4, -8.3), (1.4, -8.0), (1.0, -8.0)], seg(24, 10), SILV, 'z')); m.add(ico(.22, 1, RED).at(0, -3.2, -7.3)); return m

def spoke():
    m = Model('k_spoke'); R = random.Random(3); L = 24.6; n = seg(18, 8); xs = [L * (i / seg(8, 4) - .5) for i in range(seg(8, 4) + 1)]; m.add(lathe([(1.02, -L / 2), (1.02, L / 2)], n, CER, 'x'))
    for x in xs: m.add(lathe([(1.02, x - .16), (1.16, x - .12), (1.16, x + .12), (1.02, x + .16)], n, GUN, 'x')); m.add(box(.14, 2.7, .14, GUN).at(x, 0, 1.28)); m.add(box(.14, 2.7, .14, GUN).at(x, 0, -1.28)); m.add(box(.14, .14, 2.7, GUN).at(x, 1.28, 0)); m.add(box(.14, .14, 2.7, GUN).at(x, -1.28, 0))
    for y in (1.28, -1.28):
        for z in (1.28, -1.28): m.add(box(L, .2, .2, CER2).at(0, y, z))
    for i, (a, b) in enumerate(zip(xs, xs[1:])):
        d = (-1) ** i
        for s in (1, -1): m.add(tube([(a, -1.28 * d, s * 1.28), (b, 1.28 * d, s * 1.28)], .06, seg(5, 3), GUN)); m.add(tube([(a, s * 1.28, -1.28 * d), (b, s * 1.28, 1.28 * d)], .06, seg(5, 3), GUN)) if not LOD else None
    p = Part(sharp=10)
    for s in (1, -1):
        for i in range(seg(14, 6)): x = -L / 2 + (i + .5) * L / seg(14, 6); q = [(x - .3, -.16, 1.05), (x + .3, -.16, 1.05), (x + .3, .16, 1.05), (x - .3, .16, 1.05)]; p.poly([(a, b, c * s) for a, b, c in (q if s > 0 else q[::-1])], R.choice(WIN))
    m.add(p, lock=True); m.add(box(2.4, .9, .7, ORG, .12).at(4.6, 1.45, 0)); m.add(tube([(-L / 2, 1.1, .55), (L / 2, 1.1, .55)], .09, seg(6, 4), COPPER)); m.add(tube([(-L / 2, 1.1, .3), (L / 2, 1.1, .3)], .07, seg(6, 4), YEL)); return m

def latch():
    """One of six. Hinge at the origin, arm along +z, pad facing -y (the axis)."""
    m = Model('k_latch'); m.add(cyl(.24, .9, 12, SILV, 'x', bev=.04)); m.add(hull([(0, -.2), (0, .3), (1.5, .42), (2.1, .16), (2.1, -.14), (1.4, -.06)], .52, CER, .05, 1)); m.add(box(.62, .16, .8, ORG, .04).at(0, -.2, 1.75)); m.add(tube([(.16, .34, .1), (.16, .56, .8), (.16, .36, 1.5)], .06, 6, SILV)); m.add(tube([(-.16, .34, .1), (-.16, .56, .8), (-.16, .36, 1.5)], .06, 6, SILV)); m.add(box(.4, .05, .3, YEL).at(0, .44, 1.2)); return m

def truss():
    """The space station: a very long truss, sixteen blankets of solar cells, and a few cans people used to live in."""
    m = Model('truss'); R = random.Random(9); L = 46.; bays = 20
    for y in (1.0, -1.0):
        for z in (1.0, -1.0): m.add(box(L, .16, .16, SILV).at(0, y, z))
    for i in range(bays + 1):
        x = -L / 2 + L * i / bays; m.add(box(.12, 2.1, .12, SILV).at(x, 0, 1)); m.add(box(.12, 2.1, .12, SILV).at(x, 0, -1)); m.add(box(.12, .12, 2.1, SILV).at(x, 1, 0)); m.add(box(.12, .12, 2.1, SILV).at(x, -1, 0))
        if i < bays: d = (-1) ** i; w = L / bays; [m.add(tube([(x, -d, s), (x + w, d, s)], .05, 4, GRID)) for s in (1, -1)]; [m.add(tube([(x, s, -d), (x + w, s, d)], .05, 4, GRID)) for s in (1, -1)]
    for x in (-15.5, -8.5, 8.5, 15.5): greeb(m, OUT(x, 1.05), 3.6, 1.7, R, .55, .6); greeb(m, INN(x, -1.05), 3.6, 1.7, R, .55, .6)
    greeb(m, OUT(0, 1.05), 9, 1.8, R, .6, .7)
    for x in (-20.8, -13.4, 13.4, 20.8):
        m.add(cyl(.85, .9, 18, GOLD, 'x', bev=.1).at(x, 0, 0)); m.add(box(1.0, 3.2, 1.1, SILV, .06).at(x, 0, 0)); a = 24 if x > 0 else -18
        for s in (1, -1):
            mt = Matrix.Rotation(math.radians(a), 4, 'Y'); mt = Matrix.Translation((x, 0, 0)) @ Matrix.Rotation(math.radians(a), 4, 'Y'); m.add(tube([(0, s * 1.4, 0), (0, s * 16.2, 0)], .13, 6, SILV), spots=[mt]); m.add(box(3.6, .34, .3, GRID, .03).at(0, s * 1.9, 0), spots=[mt]); m.add(box(3.6, .24, .2, GRID, .03).at(0, s * 16.1, 0), spots=[mt])
            for q in (-.92, .92): panel(m, 1.62, 13.8, 4, 26, mt @ T(q, s * 9.0, 0), COPPER, .05, False)
    for s, x in ((1, 5.4), (-1, -5.4)):                         # radiators, concertina style
        for i in range(6): m.add(box(3.0, 2.0, .08, WHT).rot('X', 16 * (-1) ** i).at(x, -2.4 - i * 1.95, -1.6)); m.add(tube([(x - 1.2, -1.4 - i * 1.95, -1.6), (x - 1.2, -3.3 - i * 1.95, -1.6)], .06, 5, SILV)); m.add(tube([(x + 1.2, -1.4 - i * 1.95, -1.6), (x + 1.2, -3.3 - i * 1.95, -1.6)], .06, 5, SILV))
    def can(z0, z1, r, y=0., x=0., mat=WHT, ax='z'):
        l = z1 - z0; c = lathe([(r * .55, -l / 2), (r * .62, -l / 2 + .25), (r, -l / 2 + .8), (r, l / 2 - .8), (r * .62, l / 2 - .25), (r * .55, l / 2)], 24, [GUN, mat, mat, mat, GUN], ax); m.add(c.at(x if ax != 'x' else (z0 + z1) / 2, y, (z0 + z1) / 2 if ax != 'x' else x)); k = int(l / 1.9)
        for i in range(k): q = z0 + .9 + (l - 1.8) * i / max(k - 1, 1); g = lathe([(r + .01, -.07), (r + .07, -.05), (r + .07, .05), (r + .01, .07)], 24, GRID, ax); m.add(g.at(x if ax != 'x' else q, y, q if ax != 'x' else x))
        for i in range(4): a = i * math.pi / 2 + .5; h = tube([(math.cos(a) * (r + .2), math.sin(a) * (r + .2), z0 + 1), (math.cos(a) * (r + .2), math.sin(a) * (r + .2), z1 - 1)], .035, 4, YEL); m.add(h.at(x, y, 0)) if ax == 'z' else None
    m.add(box(1.6, 1.6, 2.0, SILV, .1).at(0, -1.5, 0)); y = -3.4; can(-9.2, -1.8, 2.0, y); can(-1.6, 1.9, 2.0, y, mat=CER2); can(2.1, 10.6, 2.0, y); can(1.9, 7.4, 1.8, y, 0.2, CER, 'x'); can(-8.6, -1.9, 1.8, y, .2, WHT, 'x'); can(10.8, 15.2, 1.5, y, mat=CER2); can(-13.0, -9.4, 1.6, y, mat=FOILW)
    m.add(foil(lathe([(0, -4.4), (.7, -4.3), (1.5, -3.2), (1.9, -1.4), (1.7, 0), (0, 0)], 20, CER, 'z'), .01).at(0, y, -13.0)); m.add(cyl(1.95, .3, 24, TILE, 'z').at(0, y, -14.6))                  # a capsule nobody took
    m.add(lathe([(1.5, 0), (1.5, -.6), (1.1, -1.25), (.5, -1.4), (0, -1.4)][::-1], 7, [GLASS, GLASS, GUN, CER], 'y').at(0, y - 1.9, .2)); m.add(lathe([(.9, -1.32), (.45, -1.44)][::-1], 7, glow('#ffd9a0', .12), 'y').at(0, y - 1.9, .2))
    for i in range(26): a = R.uniform(0, 6.28); z = R.choice((R.uniform(-8.2, -2.8), R.uniform(3, 9.6))); p = Part(); d = V((math.cos(a), math.sin(a), 0)); t = V((-d.y, d.x, 0)); c = V((0, y, z)) + d * 2.03; f = p.poly([c - t * .2 - V((0, 0, .2)), c + t * .2 - V((0, 0, .2)), c + t * .2 + V((0, 0, .2)), c - t * .2 + V((0, 0, .2))], R.choice(WIN)); p.bm.normal_update(); (f.normal_flip() if f.normal.dot(d) < 0 else None); m.add(p, lock=True)
    m.add(tube([(1.0, 1.1, 1.0), (2.6, 4.6, 2.2), (6.4, 5.6, 5.0), (8.2, 3.6, 6.6)], .17, 8, WHT)); [m.add(sphere(.34, 12, 8, GUN).at(*p)) for p in ((2.6, 4.6, 2.2), (6.4, 5.6, 5.0), (8.2, 3.6, 6.6))]; m.add(dishp(1.0, .3, 20, WHT, GRID).rot('X', -90).at(-2.4, 2.6, 0)); m.add(tube([(-2.4, 1, 0), (-2.4, 2.6, 0)], .07, 5, SILV)); m.add(tube([(11, 1, 0), (11, 5.6, -1)], .03, 4, SILV))
    for p in ((23.1, 0, 0), (-23.1, 0, 0), (0, y, 15.4)): m.add(ico(.24, 1, RED).at(*p))
    return fitr(m, 26)
FOILW = M('#c9c4b4', .34, .7)

K = lambda f, cap, budget, r=2.6: ('k_' + f.__name__, (f, dict(pack='orbit', lods=(0, 1), cap=cap, budget=budget, ao=dict(ao=r, ground=False))))
MODELS = dict([K(hab, 5200, 1300), K(cargo, 5000, 1200), K(drive, 5200, 1200), K(hub, 8600, 2200), K(spoke, 2400, 420, 1.6), K(latch, 500, 120, 1.0), ('s_truss', (truss, dict(pack='orbit', cap=12500, ao=dict(ao=3.5, ground=False))))])
