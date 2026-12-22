"""Vans, trucks, buses and other working vehicles: bevelled hulls with knife-cut glass, plus bolted-on hardware."""
from kit import *
from cars import wheel, arches, lamp_set, clip2

CW = M('#eceae4', .42); GREY = M('#9a9da0', .5); YEL = M('#f0b400', .45); ORG = M('#e06a10', .4); REFL_R = M('#c01818', .3); WARM = glow('#ffcf8a', .16); AMB = glow('#ff9a1e', .35); REDG = M('#ff1408', .3, 0, 0, TAIL)

def slice_(p, axis, vals):
    k = 'xyz'.index(axis)
    for v in vals:
        co, no = [0, 0, 0], [0, 0, 0]; co[k] = v; no[k] = 1
        bmesh.ops.bisect_plane(p.bm, geom=p.bm.verts[:] + p.bm.edges[:] + p.bm.faces[:], dist=1e-5, plane_co=co, plane_no=no)
    return p
def hull(outline, w, mat, bev=.07, n=2, cz=(), cy=(), cx=(), warp=None, sharp=46):
    """Side outline (z,y) extruded to width w, rounded, sliced so AO and curvature have vertices to live on, then warped."""
    p = prism(outline, w, mat, 'x', bev, n, sharp)
    if not LOD: slice_(p, 'z', cz); slice_(p, 'y', cy); slice_(p, 'x', cx)
    return p.warp(warp) if warp else p
def nose_round(z0, amt, depth, top=0., y0=0., y1=1.):
    """Warp: plan-view curvature towards the nose at z0 and tumblehome above y0."""
    def f(x, y, z):
        k = max(0, 1 - (z - z0) / depth) ** 2; t = min(max((y - y0) / (y1 - y0), 0), 1) ** 2
        return x * (1 - amt * k - top * t), y, z + (x * x * .10 * k if amt else 0)
    return f
def wheels(m, W, r, w, zs, style='white', dual=()):
    for z in zs: m.add(wheel(r, w * (1.9 if z in dual else 1), style, 12), mirror=True, lock=bool(LOD), spots=[T(W / 2 - w * (1.9 if z in dual else 1) / 2 - .02, r, z)])
def chassis(m, z0, z1, y=.72, W=2.4, flaps=(), r=.5):
    m.add(box(.10, .22, z1 - z0, DSTEEL).at(.42, y, (z0 + z1) / 2), mirror=True)
    if LOD: m.add(box(W * .7, .1, z1 - z0, UNDER).at(0, y - .1, (z0 + z1) / 2)); return
    for i in range(int((z1 - z0) / 1.3)): m.add(box(.8, .14, .10, DSTEEL).at(0, y, z0 + .6 + i * 1.3))
    m.add(tube([(0, y - .16, z0 + .3), (0, y - .18, z1 - .5)], .06, 5, DSTEEL))
    for z in flaps: m.add(box(.52, .52, .02, RUBBER).at(W / 2 - .30, r - .10, z), mirror=True)
def rear(m, W, y, z, bumper=True, plate=True):
    if bumper: m.add(box(W * .92, .13, .10, DSTEEL, .015).at(0, y, z))
    for s in (1, -1):
        m.add(box(.34, .12, .05, REDLENS, .01).at(s * (W / 2 - .24), y + .15, z + .01)); m.add(box(.20, .08, .06, TAILR).at(s * (W / 2 - .20), y + .15, z + .013))
        if not LOD: m.add(box(.08, .08, .06, AMBER).at(s * (W / 2 - .37), y + .15, z + .013))
    if plate and not LOD: m.add(box(.42, .16, .02, PLATE).at(0, y + .16, z + .03))
def mirrors(m, W, y, z, h=.42, arm=.20):
    m.add(box(.16, h, .08, BLACK, .03).at(W / 2 + arm, y, z), mirror=True)
    if LOD: return
    m.add(box(.13, h - .08, .01, GLASS).at(W / 2 + arm, y, z + .042), mirror=True)
    for d in (.14, -.14): m.add(tube([(W / 2 - .06, y + d, z + .08), (W / 2 + arm, y + d, z)], .016, 4, BLACK), mirror=True)
def clearance(m, xs, y, z, mat=AMB):
    if not LOD: m.add(box(.11, .045, .05, mat, .01), spots=[T(x, y, z) for x in xs])
def tank_side(m, x, y, z, r, l, mat=CHROME):
    m.add(cyl(r, l, seg(14, 8), mat, 'z', bev=.05).at(x, y, z), mirror=True)
    if not LOD:
        for d in (-.32, .32): m.add(cyl(r + .012, .05, 14, DSTEEL, 'z').at(x, y, z + d * l), mirror=True)
def both(p, P, ax, sd, mt, **k):
    for q in (1, -1): p.imprint([(x * q, v) for x, v in P], ax, sd, mt, **k)
def pane(p, P, axis, side, inset=.035, rim=BLACK, g=GLASS, **k):
    """Rubber-framed window: outer polygon black, inner glass, slightly recessed."""
    if LOD: p.imprint(P, axis, side, g, **k); return
    p.imprint(P, axis, side, rim, **k); cx, cy = (sum(q[i] for q in P) / len(P) for i in (0, 1)); w = max(abs(q[0] - cx) for q in P); h = max(abs(q[1] - cy) for q in P)
    p.imprint([(cx + (a - cx) * (1 - inset / w), cy + (b - cy) * (1 - inset / h)) for a, b in P], axis, side, g, inset=.01, depth=.012, rim=rim, **k)

def cabover(m, z0, z1, y0, H, W, mat=PAINT, lamps=True, visor=True):
    """Modern flat-nosed truck cab."""
    p = hull([(z1, y0), (z0 + .10, y0), (z0, y0 + .25), (z0 + .02, y0 + .95), (z0 + .30, H - .22), (z0 + .52, H), (z1, H)], W, mat, .075, 2, cz=[z0 + .7, (z0 + z1) / 2 + .2], cy=[y0 + .5, y0 + 1.0], cx=[-W / 4, W / 4], warp=nose_round(z0, .06, .9, .04, y0 + .9, H))
    by = y0 + 1.02; p.normal = None
    pane(p, [(-W * .45, by), (W * .45, by), (W * .425, H - .30), (-W * .425, H - .30)], 'z', -1, .05, facing=.1)
    sw = [(z0 + .22, by - .02), (z1 - .42, by - .02), (z1 - .42, H - .28), (z0 + .48, H - .28)]; pane(p, sw, 'x', 0, .045, facing=-2, where=lambda f: abs(f.normal.x) > .6)
    p.imprint(rect(-W * .36, y0 + .42, W * .36, y0 + .88), 'z', -1, BLACK, inset=.02, depth=.02, rim=BLACK, facing=.3)
    for i in range(0 if LOD else 4): p.imprint(rect(-W * .33, y0 + .48 + i * .10, W * .33, y0 + .52 + i * .10), 'z', -1, ALU, facing=.3)
    p.imprint(rect(-9, 0, 9, y0 + .33), 'z', -1, PLASTIC, facing=.2)
    lamp_set(p, [(W * .33, y0 + .10), (W * .5, y0 + .10), (W * .5, y0 + .30), (W * .33, y0 + .30)], -1, M('#1b1e22', .1), [[(W * .35, y0 + .13), (W * .46, y0 + .13), (W * .46, y0 + .27), (W * .35, y0 + .27)]], LAMP)
    d = [(z0 + .16, y0 + .12), (z0 + .16, by), None, (z1 - .30, H - .15), (z1 - .30, y0 + .12), (z0 + .16, y0 + .12)]
    p.line(d[:2], 'x', 0, .018, facing=-2, where=lambda f: abs(f.normal.x) > .6); p.line(d[3:], 'x', 0, .018, facing=-2, where=lambda f: abs(f.normal.x) > .6)
    m.add(p); mirrors(m, W, H - .75, z0 + .20)
    if not LOD:
        m.add(box(.03, .03, .22, BLACK).at(W / 2 - .01, by - .16, z1 - .52), mirror=True); m.add(box(W * .5, .13, .02, PLATE).scale(.38, 1, 1).at(0, y0 + .18, z0 - .005))
        for q in (-.55, .1): m.add(tube([(q, by + .02, z0 + .01), (q + .62, by + .10, z0 + .03)], .012, 4, BLACK))
        if visor: m.add(box(W * .86, .03, .26, BLACK, .01).rot('X', 18).at(0, H - .20, z0 + .20))
        m.add(box(.34, .05, .34, DSTEEL).at(W / 2 - .2, y0 - .10, z0 + .75), mirror=True)
    clearance(m, (-.75, -.25, .25, .75) if not LOD else (-.7, .7), H + .015, z0 + .60)

def tractor(m, z0, W=2.55, H=3.75):
    """Long-nose conventional: hood, cab, sleeper, stacks, tanks. Length 6.4 m. z0 = front bumper."""
    hood = hull([(z0 + 2.7, .62), (z0 + .22, .62), (z0 + .14, .80), (z0 + .16, 1.62), (z0 + .36, 1.80), (z0 + 2.7, 2.02)], 1.62, PAINT, .10, 2, cz=[z0 + .9, z0 + 1.8], cx=[0], warp=lambda x, y, z: (x * (1 + .10 * (z - z0) / 2.7 - .05 * max(y - 1.3, 0)), y + (.06 - .08 * x * x if y > 1.5 else 0), z))
    hood.imprint(rect(-.58, .74, .58, 1.66), 'z', -1, CHROME, inset=.03, depth=.03, rim=CHROME, facing=.3)
    for i in range(0 if LOD else 9): hood.imprint(rect(-.50 + i * .115, .80, -.425 + i * .115, 1.60), 'z', -1, BLACK, facing=.3)
    hood.line([(z0 + .45, 1.5), (z0 + 2.6, 1.62)], 'x', 0, .02, CHROME, facing=-2, where=lambda f: abs(f.normal.x) > .6)
    for i in range(0 if LOD else 5): hood.line([(z0 + 1.9 + i * .1, 1.15), (z0 + 1.9 + i * .1, 1.48)], 'x', 0, .035, BLACK, facing=-2, where=lambda f: abs(f.normal.x) > .6)
    m.add(hood)
    # fenders arc over the steer axle
    fz = z0 + 1.28; R = .68; a = [math.radians(q) for q in np.linspace(-8, 172, seg(9, 5))]
    for s in (1,):
        f = Part(sharp=50); rows = [[f.bm.verts.new((x, .52 + rr * math.sin(t) * (1.0 if t < 1.6 else 1), fz + rr * math.cos(t) * -1 * -1)) for t in a] for x, rr in ((.78, R - .02), (.82, R + .02), (1.20, R), (1.255, R - .06), (1.255, R - .14))]
        for A, B in zip(rows, rows[1:]):
            for i in range(len(a) - 1): f.bm.faces.new((A[i], B[i], B[i + 1], A[i + 1]))
        f.mat(PAINT).fixn(); f.bm.normal_update()
        if sum(q.normal.y for q in f.bm.faces) < 0: bmesh.ops.reverse_faces(f.bm, faces=f.bm.faces)
        m.add(f, mirror=True)
    m.add(box(.44, .30, .34, PAINT, .06, 2).at(.99, 1.02, z0 + .48), mirror=True); m.add(box(.30, .17, .04, LAMP, .02).at(1.0, 1.04, z0 + .305), mirror=True); m.add(box(.35, .21, .03, CHROME, .02).at(1.0, 1.04, z0 + .31), mirror=True)
    m.add(hull([(z0 + .50, .34), (z0 + .06, .34), (z0, .44), (z0, .70), (z0 + .10, .76), (z0 + .50, .76)], W - .05, CHROME, .03, 1, cx=(-.9, 0, .9), warp=lambda x, y, z: (x, y, z + .05 * x * x)))
    # cab + sleeper with roof fairing
    c0, c1, c2 = z0 + 2.55, z0 + 4.15, z0 + 5.55
    cab = hull([(c2, .95), (c0 + .02, .95), (c0, 2.02), (c0 + .36, 2.86), (c0 + .62, 3.02), (c0 + 1.35, H - .18), (c0 + 1.9, H), (c2, H)], 2.16, PAINT, .09, 2, cz=[c0 + .7, c1 - .1, c1 + .6], cy=[1.5, 2.0, 2.9], cx=[-.5, .5], warp=nose_round(c0, .07, 1.0, .03, 2, H))
    pane(cab, [(-.96, 2.06), (.96, 2.06), (.86, 2.80), (-.86, 2.80)], 'z', -1, .04, facing=.1)
    if not LOD: cab.imprint(rect(-.022, 2.0, .022, 2.9), 'z', -1, BLACK, facing=.1)
    sd = lambda f: abs(f.normal.x) > .6
    pane(cab, [(c0 + .24, 2.04), (c1 - .35, 1.98), (c1 - .35, 2.76), (c0 + .52, 2.76)], 'x', 0, .04, facing=-2, where=sd); pane(cab, rect(c1 + .45, 2.25, c1 + 1.0, 2.62), 'x', 0, .04, facing=-2, where=sd)
    cab.line([(c0 + .18, 2.0), (c0 + .18, 1.1), (c1 - .25, 1.1), (c1 - .25, 2.86)], 'x', 0, .018, facing=-2, where=sd); cab.line([(c1, 1.0), (c1, H - .2)], 'x', 0, .03, facing=-2, where=sd)
    cab.imprint([(c0 + .2, 1.36), (c2, 1.30), (c2, 1.44), (c0 + .2, 1.44)], 'x', 0, CW, facing=-2, where=sd)
    m.add(cab); mirrors(m, 2.3, 2.35, c0 + .32, .55, .22)
    if not LOD:
        m.add(box(1.9, .035, .30, PAINT, .01).rot('X', 22).at(0, 2.93, c0 + .24)); m.add(box(.03, .035, .25, CHROME).at(1.10, 1.86, c1 - .45), mirror=True)
        m.add(cyl(.07, .5, 8, CHROME, 'z', r2=.10).rot('Y', 180).at(.45, 3.35, c0 + .85), mirror=True)
        for i in range(3): m.add(box(.40, .04, .62, ALU).at(1.05, .42 + i * .24, c0 + .75), mirror=True)
    clearance(m, (-.7, -.35, 0, .35, .7) if not LOD else (0,), 3.10, c0 + .60)
    tank_side(m, 1.02, .72, c1 + .35, .31, 1.35)
    m.add(tube([(1.14, .9, c1 + .02), (1.14, H - .35, c1 + .02), (1.16, H + .10, c1 + .10)], .085, seg(9, 5), CHROME), mirror=True)
    if not LOD: m.add(cyl(.115, 1.1, 10, ALU).at(1.14, 2.2, c1 + .02), mirror=True)
    chassis(m, z0 + .4, z0 + 7.2, .78)
    wheels(m, W, .52, .28, (fz, z0 + 5.0, z0 + 6.25), 'steel', (z0 + 5.0, z0 + 6.25))
    m.add(cyl(.45, .08, 10, DSTEEL).at(0, .98, z0 + 5.6))

def semi():
    m = Model('semi'); tractor(m, -8.5); W, z0, z1, y0, H = 2.6, -2.72, 8.44, 1.12, 4.0
    t = hull([(z0, y0), (z1, y0), (z1, H), (z0, H)], W, CW, .035, 1, cz=np.linspace(z0 + 1.2, z1 - 1.2, 6), cy=[2.0, 3.0])
    sd = lambda f: abs(f.normal.x) > .6
    t.imprint(rect(z0, y0, z1, y0 + .14), 'x', 0, ALU, facing=-2, where=sd); t.imprint(rect(z0, H - .12, z1, H), 'x', 0, ALU, facing=-2, where=sd)
    for i in range(0 if LOD else 8): t.imprint(rect(z0 + .4 + i * 1.38, y0 + .04, z0 + .4 + i * 1.38 + .5, y0 + .10), 'x', 0, REFL_R, facing=-2, where=sd)
    for i in range(1, 9): t.line([(z0 + i * (z1 - z0) / 9, y0 + .14), (z0 + i * (z1 - z0) / 9, H - .12)], 'x', 0, .02, GREY, facing=-2, where=sd)
    t.imprint([(z0 + 1.0, 1.9), (z0 + 6.6, 1.9), (z0 + 5.6, 3.3), (z0 + 2.0, 3.3)], 'x', 0, PAINT, facing=-2, where=sd); t.imprint([(z0 + 7.1, 1.9), (z0 + 8.0, 1.9), (z0 + 7.0, 3.3), (z0 + 6.1, 3.3)], 'x', 0, M('#e2a51c', .4), facing=-2, where=sd)
    t.line([(0, y0 + .1), (0, H - .1)], 'z', 1, .03); t.line([(-W / 2 + .08, y0 + .12), (W / 2 - .08, y0 + .12), (W / 2 - .08, H - .08), (-W / 2 + .08, H - .08), (-W / 2 + .08, y0 + .12)], 'z', 1, .02); m.add(t)
    if not LOD:
        for x in (-.75, -.25, .25, .75): m.add(tube([(x, y0 + .15, z1 + .03), (x, H - .15, z1 + .03)], .018, 4, STEEL)); m.add(box(.06, .05, .22, STEEL).rot('Y', 90).at(x + .08, 2.0, z1 + .04))
        m.add(box(1.5, 1.0, .40, CW, .06, 2).at(0, 3.2, z0 - .18)); m.add(box(1.3, .5, .02, BLACK).at(0, 3.2, z0 - .385))
        m.add(box(.10, .95, .10, STEEL).at(.55, .62, z0 + 2.2), mirror=True); m.add(box(.26, .05, .26, STEEL).at(.55, .16, z0 + 2.2), mirror=True)
    m.add(prism([(z0 + 2.9, .42), (4.6, .42), (4.6, y0), (z0 + 2.7, y0)], .03, CW, 'x', 0).at(1.22, 0, 0), mirror=True)
    chassis(m, 4.6, z1, .92, W, (z1 - .32,), .52); wheels(m, W, .52, .28, (5.95, 7.25), 'steel', (5.95, 7.25)); rear(m, W, .62, z1 - .02); clearance(m, (-1.1, -.15, 0, .15, 1.1) if not LOD else (-1.1, 1.1), H - .06, z1 + .01, REDG)
    return m

def tanker():
    m = Model('tanker'); tractor(m, -8.0, H=3.3); z0, z1, R, yc = -2.1, 7.9, 1.16, 2.24; n = seg(22, 10); L = z1 - z0
    pol = M('#c4c8cc', .20, 1)
    pf = [(0, 0), (R * .55, .06), (R * .86, .20), (R, .42)] + [(R, z) for z in np.linspace(1.6, L - 1.6, seg(6, 2))] + [(R, L - .42), (R * .86, L - .20), (R * .55, L - .06), (0, L)]
    if LOD: pf = [(0, .02), (R * .86, .20), (R, .42), (R, L - .42), (R * .86, L - .20), (0, L - .02)]
    b = lathe(pf, n, pol, 'z', sharp=50).at(0, yc, z0); b.warp(lambda x, y, z: (x * 1.08, y, z)); b.imprint(rect(z0, yc - .16, z1, yc + .16), 'x', 0, PAINT, facing=-2, where=lambda f: abs(f.normal.x) > .5); m.add(b)
    for z in np.linspace(z0 + .5, z1 - .5, 7) if not LOD else (): m.add(lathe([(R, -.05), (R + .035, -.035), (R + .035, .035), (R, .05)], n, ALU, 'z').warp(lambda x, y, z: (x * 1.08, y, z)).at(0, yc, z))
    m.add(box(.62, .05, L - 1.2, DSTEEL).at(0, yc + R + .045, (z0 + z1) / 2))
    for z in (-.4, 2.6, 5.6): m.add(lathe([(.34, 0), (.34, .14), (.28, .20), (0, .22)], seg(12, 6), ALU).at(0, yc + R + .06, z))
    if not LOD:
        m.add(tube([(.42, yc + R + .02, z0 + .7), (.42, yc + R + .30, z0 + .8), (.42, yc + R + .30, z1 - .8), (.42, yc + R + .02, z1 - .7)], .02, 4, STEEL), mirror=True)
        for x in (-.22, .22): m.add(tube([(x, .9, z1 + .16), (x, yc + .6, z1 + .14), (x, yc + R + .3, z1 - .35)], .022, 4, STEEL))
        for i in range(8): m.add(tube([(-.22, 1.05 + i * .28, z1 + .15), (.22, 1.05 + i * .28, z1 + .15)], .016, 4, STEEL))
        m.add(cyl(.10, L - 1.6, 8, STEEL, 'z').at(1.05, 1.18, (z0 + z1) / 2), mirror=True)
        for z in (2.0, 2.5, 3.0): m.add(cyl(.09, .20, 8, M('#b03020', .4), 'x').at(1.18, .92, z))
    for x, z, r in ((R * 1.08 + .012, 4.6, 90), (R * 1.08 + .012, -.6, 90)):  # blank hazard diamonds
        m.add(box(.40, .40, .012, M('#e2570e', .4)).rot('Z', 45).rot('Y', r).at(x - .02, yc, z), mirror=True)
    m.add(box(.36, .36, .012, M('#e2570e', .4)).rot('Z', 45).at(0, yc, z1 + .01))
    m.add(box(1.7, .16, 5.2, DSTEEL).at(0, 1.16, 4.9)); m.add(box(.5, .55, 1.3, ALU, .03).at(1.0, .82, 1.2), mirror=True)
    chassis(m, 2.6, z1, .90, 2.5, (z1 - .5,), .5); wheels(m, 2.55, .52, .28, (5.2, 6.5), 'steel', (5.2, 6.5)); rear(m, 2.5, .60, z1 + .05)
    m.add(prism(ring_pts(0, 0, 1, seg(9, 5), 0, 180, False), .5, DSTEEL, 'x').scale(1, .62, 1.35).at(.98, .62, 5.85), mirror=True)
    return m

def boxtruck():
    m = Model('boxtruck'); W, H = 2.45, 3.4; cabover(m, -4.1, -2.3, .48, 2.5, 2.1); z0, z1, y0 = -2.12, 4.04, .98
    t = hull([(z0, y0), (z1, y0), (z1, H), (z0, H)], W, CW, .04, 1, cz=np.linspace(z0 + 1, z1 - 1, 4), cy=[1.8, 2.6]); sd = lambda f: abs(f.normal.x) > .6
    t.imprint(rect(z0, y0, z1, y0 + .12), 'x', 0, ALU, facing=-2, where=sd); t.imprint(rect(z0, H - .1, z1, H), 'x', 0, ALU, facing=-2, where=sd)
    for i in range(1, 6): t.line([(z0 + i * (z1 - z0) / 6, y0 + .12), (z0 + i * (z1 - z0) / 6, H - .1)], 'x', 0, .016, GREY, facing=-2, where=sd)
    t.imprint([(z0 + .9, 1.6), (z0 + 5.2, 1.6), (z0 + 5.5, 2.05), (z0 + 1.2, 2.05)], 'x', 0, PAINT, facing=-2, where=sd); t.imprint([(z0 + 1.35, 2.25), (z0 + 3.6, 2.25), (z0 + 3.8, 2.6), (z0 + 1.55, 2.6)], 'x', 0, PAINT, facing=-2, where=sd)
    for i in range(1, 7): t.line([(-1.08, y0 + i * .33), (1.08, y0 + i * .33)], 'z', 1, .02, GREY)
    t.line([(-1.08, y0 + .1), (-1.08, H - .12), (1.08, H - .12), (1.08, y0 + .1)], 'z', 1, .03, ALU); m.add(t)
    if not LOD: m.add(box(1.5, .5, .5, CW, .08, 2).at(0, 2.85, z0 - .24)); m.add(box(1.3, .3, .02, BLACK).at(0, 2.85, z0 - .50)); m.add(box(.4, .05, .10, STEEL, .01).at(0, y0 + .25, z1 + .03))
    chassis(m, -3.6, z1, .74, W, (3.35,), .43); wheels(m, 2.3, .43, .24, (-3.0, 2.45), 'white', (2.45,)); rear(m, W, .60, z1 + .0); tank_side(m, .92, .62, -.9, .24, .9, DSTEEL)
    clearance(m, (-.9, 0, .9), H - .05, z1 + .01, REDG); m.add(box(.03, .34, 2.6, CW, .01).at(1.12, .70, .8), mirror=True)
    return m

def mixer():
    m = Model('mixer'); W, H = 2.5, 3.8; cabover(m, -4.4, -2.55, .55, 2.75, 2.35)
    n = seg(18, 9); D = 5.2; pf = [(0, 0), (.62, .02), (.70, .12), (1.16, 1.35), (1.20, 1.75), (1.14, 2.35), (.62, 4.55), (.56, 4.75), (.52, 4.75), (.50, 4.2), (0, 4.0)]
    pf = [(0, .05), (.70, .12), (1.20, 1.5), (1.14, 2.35), (.56, 4.75), (0, 4.6)] if LOD else pf[:3] + [(.85, .55), (1.02, .95)] + pf[3:6] + [(1.0, 2.95), (.86, 3.55), (.74, 4.05)] + pf[6:]
    d = lathe(pf, n, CW, 'z', sharp=40); k = len(d.bm.faces); d.bm.faces.ensure_lookup_table()
    for f in d.bm.faces:
        c = f.calc_center_median(); a = math.degrees(math.atan2(c.y, c.x)); q = (a / 180 + c.z * .62) % 1.0
        if .12 < c.z < 4.55 and math.hypot(c.x, c.y) > .55: f[d.m] = PAINT if q < .30 else CW
        if c.z > 4.1 and math.hypot(c.x, c.y) < .52: f[d.m] = UNDER
    m.add(d.rot('X', -13).at(0, 2.02, -2.2))
    if not LOD: m.add(lathe([(1.215, -.07), (1.235, -.05), (1.235, .05), (1.215, .07)], n, STEEL, 'z').at(0, 0, 1.75).rot('X', -13).at(0, 2.02, -2.2))
    m.add(box(1.5, 1.0, .35, DSTEEL, .04).at(0, 1.55, -2.32)); m.add(prism([(1.5, 1.0), (2.9, 1.0), (2.75, 2.2), (2.2, 2.35)], .12, DSTEEL, 'x').at(.62, 0, 0), mirror=True)
    hop = lathe([(.30, 0), (.72, .62), (.70, .62), (.26, 0)], 4, PAINT, phase=math.pi / 4, sharp=20).scale(1, 1, .8).at(0, 3.12, 2.72); m.add(hop)
    ch = Part(); a = [-.34, -.24, 0, .24, .34]; b = [.14, 0, -.06, 0, .14]
    rows = [[ch.bm.verts.new((x, y + yy, z)) for x, yy in zip(a, b)] for y, z in ((2.95, 2.75), (2.25, 3.45), (1.35, 4.35))]
    for A, B in zip(rows, rows[1:]):
        for i in range(4): ch.bm.faces.new((A[i], B[i], B[i + 1], A[i + 1]))
    ch.mat(STEEL); q = ch.copy(); bmesh.ops.reverse_faces(q.bm, faces=q.bm.faces); q.mat(PAINT); m.add(ch.join(q))
    if not LOD:
        m.add(tube([(.5, 1.1, 3.2), (.12, 1.75, 3.95)], .035, 5, STEEL), mirror=True); m.add(cyl(.26, 1.5, 10, ALU, 'x', bev=.04).at(0, 2.85, -2.35)); m.add(tube([(.95, 1.1, 3.0), (.95, 3.2, 3.0)], .022, 4, STEEL)); m.add(tube([(.60, 1.1, 3.0), (.60, 3.2, 3.0)], .022, 4, STEEL))
        for i in range(7): m.add(tube([(.60, 1.25 + i * .28, 3.0), (.95, 1.25 + i * .28, 3.0)], .016, 4, STEEL))
        m.add(box(.62, .035, .7, DSTEEL).at(.85, 2.95, 3.05))
    m.add(box(.68, .05, 3.0, BLACK, .015).at(.88, 1.22, 2.0), mirror=True); tank_side(m, .92, .75, -.6, .30, 1.1, ALU)
    chassis(m, -3.9, 3.7, .80, W, (3.3,), .5); wheels(m, W, .50, .28, (-3.25, 1.35, 2.6), 'white', (1.35, 2.6)); rear(m, W, .62, 3.66)
    return m

def garbage():
    m = Model('garbage'); W, H = 2.5, 3.5; cabover(m, -4.5, -2.75, .50, 2.65, 2.35); z0, z1 = -2.5, 2.55
    b = hull([(z0, .98), (z1, .98), (z1, H), (z0 + .25, H), (z0, H - .3)], W, PAINT, .10, 2, cz=[-1, .5, 1.7], cy=[1.7, 2.5]); m.add(b)
    if LOD: m.add(box(.05, 2.2, .3, PAINT).at(W / 2 + .02, 2.3, 0), mirror=True)
    else:
        for i in range(6): m.add(prism([(-.10, 0), (.10, 0), (.07, .05), (-.07, .05)], 2.25, PAINT, 'y').tf(Matrix(((0, 0, 1, 0), (0, 1, 0, 0), (-1, 0, 0, 0), (0, 0, 0, 1)))).at(W / 2 - .005, 2.25, z0 + .5 + i * .85), mirror=True)
        for y in (1.35, 3.1): m.add(box(.045, .10, z1 - z0 - .3, PAINT, .012).at(W / 2 + .01, y, .05), mirror=True)
    tail = [(z1 - .05, H - .05), (z1 + .75, H - .12), (z1 + 1.75, 2.15), (z1 + 1.88, 1.35), (z1 + 1.5, .72), (z1 + .5, .62), (z1 - .05, .95)]
    t = hull(tail, W - .06, PAINT, .06, 1, cy=[1.5, 2.2]); m.add(t)
    m.add(prism([(z1 + 1.15, 2.25), (z1 + 1.80, 2.08), (z1 + 1.92, 1.40), (z1 + 1.72, 1.12), (z1 + 1.15, 1.2)], W - .5, UNDER, 'x').at(0, 0, .02))
    n = 1 if LOD else 8
    for i in range(n): m.add(box((W - .3) / n, .16, .06, YEL if i % 2 == 0 else BLACK).at(-(W - .3) / 2 + (i + .5) * (W - .3) / n, 1.02, z1 + 1.86))
    if not LOD:
        m.add(tube([(W / 2 + .03, 3.1, z1 + .35), (W / 2 + .03, 1.7, z1 + 1.35)], .06, 7, CHROME), mirror=True); m.add(tube([(W / 2 + .03, 3.2, z1 + .28), (W / 2 + .03, 2.4, z1 + .85)], .09, 7, DSTEEL), mirror=True)
        m.add(tube([(1.02, 1.2, z1 + 1.95), (1.02, 1.95, z1 + 1.88)], .022, 5, YEL), mirror=True); m.add(box(.46, .05, .36, DSTEEL).at(.9, .52, z1 + 1.62), mirror=True)
        wh = M('#e9ebea', .5); m.add(box(.012, .9, 1.7, wh).at(W / 2 + .035, 2.3, .05).scale(1, 1, 1), mirror=True); m.add(lathe([(.30, 0), (.30, .01), (0, .01)], 14, M('#3f8f4c', .5), 'x').at(W / 2 + .042, 2.3, .05), mirror=True)
    m.add(box(.18, .10, .12, M('#ff8a10', .3, 0, 0, BEACON), .02).at(.8, H - .03, z1 + .5), mirror=True)
    chassis(m, -4.0, 3.6, .78, W, (3.45,), .5); wheels(m, W, .50, .28, (-3.35, 1.0, 2.25), 'white', (1.0, 2.25)); rear(m, W, .56, z1 + 1.72, False); tank_side(m, .92, .72, -1.4, .28, 1.0, ALU)
    return m

def van():
    m = Model('van'); W, H, h = 2.05, 2.5, 2.95
    out = [(h - .02, .34), (-h + .22, .34), (-h + .04, .46), (-h, .75), (-h + .06, 1.02), (-h + .26, 1.18), (-h + .85, 1.36), (-h + 1.62, 2.20), (-h + 1.92, 2.41), (-h + 2.4, H), (h - .16, H), (h, 2.30)]
    b = hull(out, W, PAINT, .085, 2, cz=[-1.75, -.9, 0, 1.0, 2.0], cy=[.9, 1.25, 1.8], cx=[-.5, 0, .5], warp=nose_round(-h, .11, 1.3, .075, 1.2, H)); sd = lambda f: abs(f.normal.x) > .55
    b.imprint(rect(-9, 0, 9, .50), 'x', 0, PLASTIC, facing=-2)
    pane(b, [(-.86, 1.40), (.86, 1.40), (.76, 2.16), (-.76, 2.16)], 'z', -1, .05, facing=.2)
    pane(b, [(-h + 1.05, 1.30), (-.52, 1.26), (-.52, 2.02), (-h + 1.72, 2.02)], 'x', 0, .045, facing=-2, where=sd); pane(b, rect(-.62, 1.42, .62, 2.05), 'z', 1, .05); b.line([(0, .5), (0, H - .1)], 'z', 1, .05, PAINT)
    b.imprint([(-.62, .74), (.62, .74), (.66, .98), (-.66, .98)], 'z', -1, BLACK, inset=.02, depth=.02, rim=CHROME, facing=.2); b.imprint(rect(-.72, .48, .72, .62), 'z', -1, BLACK, facing=.2)
    lamp_set(b, [(.68, .76), (1.0, .80), (1.0, 1.12), (.74, 1.02)], -1, M('#1b1e22', .1), [[(.72, .80), (.90, .84), (.90, 1.02), (.75, .97)]], LAMP)
    lamp_set(b, rect(.90, .85, 1.05, 1.55), 1, REDLENS, [rect(.92, 1.2, 1.03, 1.5)], TAILR)
    b.line([(-2.02, .52), (-2.02, 1.28)], 'x', 0, .016, facing=-2, where=sd); b.line([(-.46, .52), (-.46, 2.3)], 'x', 0, .016, facing=-2, where=sd); b.line([(-.42, 1.18), (2.6, 1.18)], 'x', 0, .035, PLASTIC, facing=-2, where=sd)
    b.line([(.95, .52), (.95, 2.3)], 'x', 0, .016, facing=-2, where=sd); b.line([(0, .5), (0, 2.35)], 'z', 1, .018)
    b.imprint([(-.1, 1.45), (1.9, 1.45), (2.25, 1.95), (.25, 1.95)], 'x', 0, M('#d86a1a', .35), facing=-2, where=sd)
    arches(b, (-1.95, 1.75), .36, .36, W / 2 - .32, W); m.add(b); m.add(box(1.6, .06, 5.0, UNDER).at(0, .36, 0)); wheels(m, W, .36, .24, (-1.95, 1.75), 'steel'); mirrors(m, W - .08, 1.45, -1.78, .30, .12)
    m.add(box(1.7, .13, .10, PLASTIC, .03).at(0, .52, h)); m.add(box(.46, .11, .02, PLATE).at(0, .78, h + .005)); m.add(box(.46, .11, .02, PLATE).at(0, .64, -h - .01))
    return m

def windows_row(p, z0, z1, n, y0, y1, gap=.07, **k):
    w = (z1 - z0) / n
    for i in range(n): pane(p, rect(z0 + i * w + gap / 2, y0, z0 + (i + 1) * w - gap / 2, y1), 'x', facing=-2, **k)
def bus():
    m = Model('bus'); W, H, h = 2.55, 3.0, 6.08; sd = lambda f: abs(f.normal.x) > .6; teal = M('#0f7f86', .35)
    b = hull([(h, .34), (-h + .1, .34), (-h, .5), (-h + .02, 1.1), (-h + .16, 2.75), (-h + .32, H), (h - .12, H), (h, 2.8)], W, PAINT, .12, 2, cz=np.linspace(-5, 5, 7), cy=[.9, 1.25, 2.0, 2.62], cx=[-.6, .6], warp=nose_round(-h, .05, .8, .025, 1.5, H))
    b.imprint(rect(-9, 0, 9, .62), 'x', 0, teal, facing=-2, where=sd); b.imprint(rect(-h, .72, h, .80), 'x', 0, teal, facing=-2, where=sd)
    b.imprint(rect(-h + .55, 1.22, h - .35, 2.56), 'x', 0, GLASS if LOD else BLACK, facing=-2, where=sd)
    for s in (1, -1):
        zs = np.linspace(-h + .62, h - .42, 9); w = zs[1] - zs[0]
        for i, z in enumerate(zs[:-1]):
            if s > 0 and i in (0, 4):      # kerb-side doors
                f = lambda f, s=s: f.normal.x * s > .6
                b.imprint(rect(z + .03, .42, z + w - .03, 2.62), 'x', s, GREY, where=f)
                if LOD: b.imprint(rect(z + .12, .50, z + w - .12, 2.52), 'x', s, GLASS, where=f); continue
                for a, c in ((.07, w / 2 - .02), (w / 2 + .02, w - .07)): b.imprint(rect(z + a, .50, z + c, 2.52), 'x', s, GLASS, where=f)
                continue
            if LOD: continue
            b.imprint(rect(z + .03, 1.28, z + w - .03, 2.50), 'x', s, GLASS, inset=.01, depth=.012, rim=BLACK); b.imprint(rect(z + .06, 2.32, z + w - .06, 2.38), 'x', s, WARM)
    pane(b, [(-1.13, 1.0), (1.13, 1.0), (1.10, 2.46), (-1.10, 2.46)], 'z', -1, .05, facing=.2); b.imprint(rect(-1.12, 2.50, 1.12, 2.84), 'z', -1, BLACK, facing=.2)
    for i in range(0 if LOD else 11):                                        # dot-matrix destination sign, legible as "a sign", not as text
        if i not in (4, 8): b.imprint(rect(-.86 + i * .155, 2.57, -.76 + i * .155, 2.77), 'z', -1, AMB, facing=.2)
    if LOD: b.imprint(rect(-.8, 2.58, .8, 2.76), 'z', -1, AMB, facing=.2)
    lamp_set(b, rect(.80, .56, 1.18, .80), -1, M('#1b1e22', .1), [rect(.86, .60, 1.08, .76)], LAMP); b.imprint(rect(-.7, .5, .7, .72), 'z', -1, BLACK, facing=.2)
    pane(b, rect(-.95, 1.75, .95, 2.45), 'z', 1, .05); b.imprint(rect(-.85, .7, .85, 1.45), 'z', 1, DSTEEL)
    for i in range(0 if LOD else 6): b.imprint(rect(-.8, .76 + i * .11, .8, .81 + i * .11), 'z', 1, BLACK)
    lamp_set(b, rect(.98, .85, 1.20, 1.35), 1, REDLENS, [rect(1.0, 1.05, 1.18, 1.3)], TAILR)
    arches(b, (-3.55, 3.05), .50, .50, W / 2 - .42, W); m.add(b); m.add(box(2.1, .08, 11, UNDER).at(0, .40, 0)); wheels(m, W, .49, .28, (-3.55, 3.05), 'steel', (3.05,)); mirrors(m, W - .05, 2.0, -h - .08, .40, .10)
    m.add(box(1.9, .20, 2.6, CW, .06).at(0, H + .06, 2.6)); m.add(box(1.6, .15, 1.5, CW, .05).at(0, H + .04, -2.8))
    if not LOD:
        for x in (-.45, .45): m.add(cyl(.34, .03, 12, BLACK).at(x, H + .165, 2.6))
        for q in (-.8, .1): m.add(tube([(q, 1.02, -h - .01), (q + .7, 1.12, -h + .0)], .014, 4, BLACK))
    m.add(box(2.4, .16, .12, PLASTIC, .04).at(0, .46, h)); clearance(m, (-1.0, 1.0), H - .02, -h + .30); return m

def schoolbus():
    m = Model('schoolbus'); W, H, h = 2.45, 3.05, 5.5; sd = lambda f: abs(f.normal.x) > .6; zc = -h + 1.75
    b = hull([(h, .55), (zc, .55), (zc, 1.75), (zc + .22, 2.72), (zc + .5, H), (h - .15, H), (h, 2.85)], W, PAINT, .16, 2, cz=np.linspace(zc + 1.2, h - 1, 5), cy=[1.0, 1.7, 2.4], cx=[-.6, .6], warp=lambda x, y, z: (x * (1 - .03 * max(0, y - 2) ** 2), y, z))
    b.imprint(rect(-1.3, -9, 1.3, 9), 'y', 1, CW, facing=.75)
    for y in (.86, 1.22, 1.56) if not LOD else (.9, 1.4): b.imprint(rect(zc + .3, y, h - .1, y + .055), 'x', 0, BLACK, facing=-2, where=sd)
    b.imprint(rect(zc + 1.18, 1.68, h - .22, 2.52), 'x', 0, GLASS if LOD else BLACK, facing=-2, where=sd); n = seg(10, 0); z = np.linspace(zc + 1.2, h - .25, n + 1)
    for i in range(n):
        b.imprint(rect(z[i] + .04, 1.73, z[i + 1] - .04, 2.47), 'x', 0, GLASS, facing=-2, where=sd)
        if not LOD: b.imprint(rect(z[i] + .04, 2.09, z[i + 1] - .04, 2.12), 'x', 0, ALU, facing=-2, where=sd)
    b.imprint(rect(zc + .28, .62, zc + 1.06, 2.5), 'x', 1, BLACK, where=sd); [b.imprint(rect(zc + a, .72, zc + c, 2.42), 'x', 1, GLASS, where=sd) for a, c in (((.36, .98),) if LOD else ((.33, .65), (.69, 1.01)))]; pane(b, rect(zc + .34, 1.72, zc + 1.06, 2.42), 'x', -1, .04, where=sd)
    pane(b, [(-1.06, 1.72), (1.06, 1.72), (1.02, 2.48), (-1.02, 2.48)], 'z', -1, .05, facing=.2); b.imprint(rect(-.02, 1.7, .02, 2.5), 'z', -1, BLACK, facing=.2)
    b.imprint(rect(-1.02, 2.62, 1.02, 2.86), 'z', -1, BLACK, facing=.2); b.imprint(rect(-1.02, 2.62, 1.02, 2.86), 'z', 1, BLACK)
    for sg in (1, -1):
        for x, c in ((.88, '#ff2a10'), (.62, '#ffa010')) if not LOD else (): [b.imprint(ring_pts(x * s, 2.74, .085, seg(8, 4)), 'z', sg, glow(c, .3), facing=.2) for s in (1, -1)]
    b.line([(-.42, .9), (-.42, 2.5), (.42, 2.5), (.42, .9)], 'z', 1, .025); pane(b, rect(-.32, 1.75, .32, 2.40), 'z', 1, .05); both(b, rect(.56, 1.75, 1.02, 2.35), 'z', 1, GLASS); lamp_set(b, rect(.84, 1.15, 1.08, 1.42), 1, REDLENS, [ring_pts(.96, 1.28, .09, 8)], TAILR)
    arches(b, (3.0,), .48, .50, W / 2 - .45, W); m.add(b)
    hood = hull([(zc + .1, .62), (-h + .22, .62), (-h + .12, .85), (-h + .16, 1.28), (-h + .42, 1.48), (zc + .1, 1.72)], 1.95, PAINT, .12, 2, cz=[-h + .9], cx=[0], warp=lambda x, y, z: (x * (1 - .12 * max(0, 1 - (z + h) / 1.7)), y + (.05 - .06 * x * x if y > 1.2 else 0), z))
    hood.imprint(rect(-.52, .74, .52, 1.24), 'z', -1, BLACK, inset=.02, depth=.03, rim=CHROME, facing=.3); lamp_set(hood, rect(.60, .82, .84, 1.08), -1, M('#1b1e22', .1), [ring_pts(.72, .95, .095, seg(8, 5))], LAMP)
    for i in range(0 if LOD else 4): hood.imprint(rect(-.5, .82 + i * .11, .5, .86 + i * .11), 'z', -1, ALU, facing=.3)
    arches(hood, (-h + 1.05,), .46, .50, .62, 1.9, n=8); m.add(hood); f = prism(ring_pts(0, 0, 1, seg(9, 5), 0, 180, False)[::-1], .36, PAINT, 'x', .05).scale(1, .56, .66).at(.98, .56, -h + 1.05); f.kill([q for q in f.bm.faces if q.normal.y < -.9]); m.add(f, mirror=True)
    m.add(box(2.3, .24, .14, BLACK, .04).at(0, .56, -h + .07)); m.add(box(2.35, .22, .14, BLACK, .04).at(0, .60, h - .03)); m.add(box(1.7, .1, 8.6, UNDER).at(0, .56, .9)); chassis(m, -4.6, 5.2, .62, W, (3.9,), .45)
    m.add(prism(ring_pts(0, 0, .24, 8, 22.5, 382.5), .025, M('#c4121a', .4), 'x').at(-W / 2 - .05, 1.42, zc + 1.0)); m.add(prism(ring_pts(0, 0, .20, 8, 22.5, 382.5), .03, M('#d8242c', .4), 'x').at(-W / 2 - .05, 1.42, zc + 1.0))
    wheels(m, W, .47, .26, (-h + 1.05, 3.0), 'black', (3.0,)); mirrors(m, 2.0, 1.75, -h + .75, .28, .16); m.add(box(.42, .12, .6, CW, .03).at(0, H + .03, 1.8)); m.add(cyl(.09, .12, 8, M('#ffffff', .3, 0, 0, BEACON)).at(0, H + .05, 4.4)); return m

def stepvan(m, W, H, h, stripe=None, y1=None):
    """Boxy walk-in van used by the food and ice-cream trucks."""
    H1 = y1 or H; z0 = -h
    b = hull([(h, .46), (z0 + .12, .46), (z0, .62), (z0 + .02, 1.02), (z0 + .30, 1.24), (z0 + .62, H1 - .28), (z0 + .82, H1), (h, H1)], W, PAINT, .09, 2, cz=np.linspace(z0 + 1.6, h - .8, 4), cy=[.95, 1.35, 1.9], cx=[-.5, .5], warp=nose_round(z0, .05, .8)); sd = lambda f: abs(f.normal.x) > .6
    pane(b, [(-W * .43, 1.30), (W * .43, 1.30), (W * .42, H1 - .32), (-W * .42, H1 - .32)], 'z', -1, .05, facing=.2); pane(b, [(z0 + .45, 1.32), (z0 + 1.35, 1.32), (z0 + 1.35, H1 - .35), (z0 + .72, H1 - .35)], 'x', 0, .04, facing=-2, where=sd)
    b.imprint(rect(-.58, .66, .58, .98), 'z', -1, BLACK, inset=.02, depth=.03, rim=CHROME, facing=.3); b.imprint(rect(-9, 0, 9, .60), 'z', -1, CHROME, facing=.2)
    lamp_set(b, rect(W * .30, .70, W * .47, .96), -1, M('#1b1e22', .1), [ring_pts(W * .385, .83, .10, seg(9, 5))], LAMP); lamp_set(b, rect(W * .38, .8, W * .47, 1.2), 1, REDLENS, [rect(W * .39, .95, W * .46, 1.15)], TAILR)
    b.line([(z0 + 1.45, .6), (z0 + 1.45, H1 - .2)], 'x', 0, .018, facing=-2, where=sd); b.line([(-.6, .55), (-.6, H1 - .2), (.6, H1 - .2), (.6, .55)], 'z', 1, .02); pane(b, rect(-.45, 1.55, .45, 2.05), 'z', 1, .04)
    if stripe is not None: b.imprint(rect(z0, .74, h, 1.08), 'x', 0, stripe, facing=-2, where=sd)
    mirrors(m, W - .04, 1.62, z0 + .42, .30, .14); m.add(box(W * .92, .15, .12, CHROME, .03).at(0, .52, h)); m.add(box(W * .8, .06, h * 1.9, UNDER).at(0, .48, 0)); return b
def awning(m, x, y, z0, z1, depth, drop, cols, n):
    w = (z1 - z0) / n
    for i in range(n):
        a = z0 + i * w; p = Part(sharp=30); q = [(x, y, a), (x + depth, y - drop, a), (x + depth, y - drop, a + w), (x, y, a + w)]; c = cols[i % 2]
        p.poly(q[::-1], c); p.poly([(u, v - .012, t) for u, v, t in q], c); v0 = (x + depth, y - drop, a); p.poly([v0, (x + depth + .004, y - drop - .16, a + .02), (x + depth + .004, y - drop - .16, a + w - .02), (x + depth, y - drop, a + w)][::-1], c); m.add(p)
    if not LOD:
        for zz in (z0 + .04, z1 - .04): m.add(tube([(x + depth, y - drop, zz), (x, y - drop - .42, zz)], .014, 4, STEEL))
def serving(b, m, x, z0, z1, y0, y1):
    """Lit serving hatch on the kerb side with a steel counter."""
    b.imprint(rect(z0, y0, z1, y1), 'x', 1, glow('#ffc37a', .20), inset=.03, depth=.22, rim=ALU)
    m.add(box(.34, .035, z1 - z0 + .16, ALU, .01).at(x + .15, y0 - .02, (z0 + z1) / 2))
    if not LOD:
        for i, c in enumerate(('#b5452c', '#d9b23a', '#e8e2d2', '#7a3b22')): m.add(cyl(.045, .16, 7, M(c, .4)).at(x + .13, y0 + .08, z0 + .3 + i * .13))
        m.add(box(.10, .5, z1 - z0 - .3, M('#6b4a2e', .7)).at(x - .16, y0 + .35, (z0 + z1) / 2)); m.add(box(.05, .06, .5, M('#2a2a2a', .6)).at(x - .10, y0 + .75, (z0 + z1) / 2))

def foodtruck():
    m = Model('foodtruck'); W, H, h = 2.4, 2.62, 3.5; cream = M('#f3e6c8', .4); b = stepvan(m, W, H, h, cream); serving(b, m, W / 2, -1.0, 1.5, 1.30, 2.12); sd = lambda f: abs(f.normal.x) > .6
    b.imprint(rect(-h + .7, .66, h, .72), 'x', 0, YEL, facing=-2, where=sd); b.imprint(rect(-1.6, 1.4, 1.6, 2.1), 'x', -1, cream, where=sd)
    for i in range(0 if LOD else 5): b.imprint([(-1.2 + i * .55, 1.5), (-.8 + i * .55, 1.5), (-1.0 + i * .55, 1.95)], 'x', -1, M('#e59a1f', .4), where=sd)   # toast triangles
    arches(b, (-2.2, 1.9), .40, .42, W / 2 - .4, W); m.add(b); wheels(m, W, .40, .24, (-2.2, 1.9), 'white', (1.9,))
    awning(m, W / 2, 2.32, -1.2, 1.7, .82, .26, (M('#c8281e', .6), M('#f4efe2', .6)), seg(10, 4))
    m.add(box(.05, .95, .62, M('#15171a', .5), .01).at(W / 2 + .03, 1.62, 2.12))      # menu board
    if not LOD:
        for i in range(6): m.add(box(.012, .035, (.46, .34, .42, .30, .44, .26)[i], glow('#ffe2a0', .22) if i else glow('#ff8a3a', .3)).at(W / 2 + .06, 1.98 - i * .13, 2.12))
        for i in range(13): m.add(ico(.045, 1, glow('#ffd27a', .7)).at(W / 2 + .06, H - .10 - .07 * abs(math.sin(i * math.pi / 3)), -h + 1.3 + i * .42), mirror=True)
        m.add(cyl(.16, .5, 9, ALU).at(-.6, H + .2, 2.3)); m.add(lathe([(.24, 0), (.22, .10), (0, .16)], 9, ALU).at(-.6, H + .46, 2.3)); m.add(cyl(.20, .55, 10, CW, bev=.04).at(.55, .95, h + .24))
    # giant grilled cheese on the roof
    toast, crust, chz = M('#c98a3c', .65), M('#8a4e1c', .7), M('#ffb21a', .3); tri = [(-.95, 0), (.95, 0), (0, 1.05)]
    S = lambda y, mt, t, g=1.: prism([(a * g, (c - .35) * g) for a, c in tri], t, mt, 'y', .035, 2).at(0, y, 0); K = lambda q: q.rot('X', 24).at(0, H + .27, .1)
    m.add(K(S(-.13, crust, .13, 1.02))); m.add(K(S(.13, crust, .13, 1.02))); m.add(K(S(-.045, toast, .05, .96))); m.add(K(S(.205, toast, .03, .93))); ch = S(.0, chz, .13, 1.07); m.add(K(ch))
    if not LOD:
        for x, z, l in ((-.55, -.36, .24), (.1, -.40, .34), (.5, -.38, .18), (.75, -.36, .26)): m.add(K(prism([(-.09, 0), (.09, 0), (.05, -l), (-.05, -l)], .05, chz, 'z', .015).at(x, .02, z)))
        for x in (-.3, 0, .3): m.add(K(box(.05, .012, .9 - abs(x) * 1.6, crust).at(x, .222, .02 + abs(x) * -.1)))
    m.add(tube([(0, H - .05, .5), (0, H + .35, .4)], .05, 5, STEEL)); return m

def icecream():
    m = Model('icecream'); W, H, h = 2.3, 2.36, 3.1; pink = M('#f06a9a', .35); mint = M('#7fd6c2', .35); b = stepvan(m, W, H, h, pink); serving(b, m, W / 2, -.7, 1.1, 1.28, 1.95); sd = lambda f: abs(f.normal.x) > .6
    b.imprint(rect(-h + .7, 1.08, h, 1.13), 'x', 0, mint, facing=-2, where=sd)
    z = [-h + 1.6 + i * .3 for i in range(16)]
    for i in range(0 if LOD else 15): b.imprint(ring_pts(z[i] + .15, .74, .135, 6, 180, 360, False), 'x', 0, CW, facing=-2, where=sd)      # scalloped skirt
    if not LOD:
        for k, (z_, c) in enumerate(((-1.1, '#e8432e'), (-.75, '#f2a81d'), (-.4, '#6fb63c'), (-.05, '#8a4fd0'), (.3, '#3fa6e0'))):          # popsicle decals, road side
            b.imprint([(z_, 1.52), (z_ + .20, 1.52), (z_ + .20, 1.86), (z_ + .15, 1.93), (z_ + .05, 1.93), (z_, 1.86)], 'x', -1, M(c, .35), where=sd); b.imprint(rect(z_ + .075, 1.38, z_ + .125, 1.52), 'x', -1, M('#d8b07a', .6), where=sd)
        for i, c in enumerate(('#e8432e', '#f2a81d', '#6fb63c', '#8a4fd0')): b.imprint(ring_pts(1.65 + (i % 2) * .34, 1.42 + (i // 2) * .32, .12, 9), 'x', 1, M(c, .35), where=sd)
    arches(b, (-1.95, 1.75), .38, .40, W / 2 - .38, W); m.add(b); wheels(m, W, .38, .24, (-1.95, 1.75), 'white')
    awning(m, W / 2, 2.14, -.85, 1.25, .66, .22, (pink, M('#fdf6f0', .6)), seg(8, 4))
    waf, waf2, cream, y = M('#c98d45', .7), M('#a86a2a', .7), M('#fff3e2', .45), H - .10; n = seg(16, 8)
    cone = lathe([(0, 0), (.13, .02), (.30, .34), (.33, .37), (.33, .42)], n, waf); 
    for f in cone.bm.faces:
        c = f.calc_center_median()
        if (int((math.degrees(math.atan2(c.x, c.z)) + 180) // (360 / 8)) + int(c.y * 9)) % 2: f[cone.m] = waf2
    if LOD: m.add(lathe([(0, 0), (.14, .02), (.33, .40)], 7, waf).at(0, y, -1.35), lock=True); m.add(lathe([(.34, .40), (.36, .47), (.23, .64), (.25, .70), (.12, .88), (0, 1.0)], 7, cream).at(0, y, -1.35), lock=True)
    else: m.add(cone.at(0, y, -1.35))
    sw = []
    for i in range(seg(34, 14)): t = i / seg(33, 13); a = t * math.pi * 2 * 2.6; r = .20 * (1 - t) ** .8 + .004; sw.append((r * math.cos(a), y + .46 + t * .36, -1.35 + r * math.sin(a)))
    if not LOD: m.add(tube(sw, [.125 * (1 - .75 * i / (len(sw) - 1)) for i in range(len(sw))], seg(7, 4), cream, sharp=80)); m.add(ico(.06, 1, M('#d01525', .25)).at(0, H + .74, -1.35)); m.add(lathe([(.30, .40), (.34, .43), (.26, .52), (0, .55)], n, cream).at(0, y, -1.35))
    for x in (-.55, .55): m.add(lathe([(.05, 0), (.07, .16), (.22, .34), (.19, .34), (0, .18)], seg(10, 6), CHROME, 'z').rot('Y', 180).at(x, H + .16, -1.55))
    clearance(m, (-.8, .8), H + .01, -h + .95); return m

def rv():
    m = Model('rv'); W, H, h = 2.5, 3.12, 4.7; tan, brn, org = M('#b08a5a', .4), M('#5b3a25', .4), M('#d0702a', .4); sd = lambda f: abs(f.normal.x) > .6
    b = hull([(h, .52), (-h + .14, .52), (-h, .70), (-h + .02, 1.30), (-h + .20, 2.55), (-h + .50, H - .06), (-h + .8, H), (h - .1, H), (h, H - .15)], W, PAINT, .12, 2, cz=np.linspace(-3.4, 3.8, 6), cy=[1.0, 1.4, 2.2], cx=[-.6, .6], warp=nose_round(-h, .05, .9, .02, 1.5, H))
    b.imprint(rect(-9, 0, 9, .74), 'x', 0, brn, facing=-2, where=sd)
    for y, c, d in ((.92, brn, .26), (1.10, org, .10), (1.24, tan, .06)):
        b.imprint([(-h, y - .1), (.6, y - .1), (.6, y - .1 + d * .7), (-h, y - .1 + d * .4)], 'x', 0, c, facing=-2, where=sd); b.imprint([(.6, y - .1), (h, y + .62), (h, y + .62 + d), (.6, y - .1 + d * .7)], 'x', 0, c, facing=-2, where=sd)
    pane(b, [(-1.12, 1.36), (1.12, 1.36), (1.08, 2.52), (-1.08, 2.52)], 'z', -1, .05, facing=.2); b.imprint(rect(-.02, 1.3, .02, 2.6), 'z', -1, BLACK, facing=.2); pane(b, [(-h + .30, 1.42), (-h + 1.35, 1.42), (-h + 1.35, 2.35), (-h + .42, 2.35)], 'x', 0, .04, facing=-2, where=sd)
    for z0, z1, s in ((-2.0, -.9, 0), (.1, 1.0, -1), (1.9, 3.1, 0)): pane(b, rect(z0, 1.72, z1, 2.40), 'x', s, .045, facing=-2 if s == 0 else .15, where=sd)
    if not LOD: b.imprint(rect(-1.9, 1.78, -1.0, 2.34), 'x', 1, glow('#ffce8c', .10), where=sd)
    b.line([(.25, .70), (.25, 2.52), (.95, 2.52), (.95, .70)], 'x', 1, .022, where=sd); pane(b, rect(.42, 1.75, .78, 2.3), 'x', 1, .035, where=sd)
    lamp_set(b, rect(.82, .84, 1.18, 1.08), -1, M('#1b1e22', .1), [rect(.88, .88, 1.10, 1.04)], LAMP); b.imprint(rect(-.6, .8, .6, 1.12), 'z', -1, BLACK, inset=.02, depth=.02, rim=CHROME, facing=.3); lamp_set(b, rect(1.0, .95, 1.17, 1.55), 1, REDLENS, [rect(1.02, 1.2, 1.15, 1.5)], TAILR); pane(b, rect(-.6, 1.95, .6, 2.5), 'z', 1, .05)
    arches(b, (-3.0, 2.3), .44, .46, W / 2 - .42, W); m.add(b); wheels(m, W, .44, .26, (-3.0, 2.3), 'steel', (2.3,)); mirrors(m, W, 1.9, -h - .02, .42, .10); m.add(box(2.0, .08, 9, UNDER).at(0, .56, 0))
    m.add(cyl(.075, 4.0, seg(8, 5), CW, 'z').at(W / 2 + .05, 2.72, .2))
    for z in (-1.4, 2.0): m.add(box(.95, .28, 1.05, CW, .08, 2).at(0, H + .13, z)); m.add(box(.6, .02, .5, GREY).at(0, H + .275, z)) if not LOD else None
    m.add(cyl(.33, .20, seg(14, 8), M('#ece6d8', .5), 'z', bev=.04).at(-.35, 1.35, h + .10)); m.add(box(2.4, .16, .12, CHROME, .04).at(0, .60, h - .02))
    if not LOD:
        for x in (.62, .98): m.add(tube([(x, .95, h + .10), (x, H - .1, h + .10), (x, H + .16, h - .2)], .02, 4, ALU))
        for i in range(8): m.add(tube([(.62, 1.1 + i * .27, h + .10), (.98, 1.1 + i * .27, h + .10)], .016, 4, ALU))
        m.add(lathe([(.36, 0), (.36, .10), (.22, .24), (0, .28)], 12, CW).at(.6, H, .3))
    clearance(m, (-.9, -.2, 0, .2, .9) if not LOD else (0,), H + .02, -h + .66); return m

def forklift():
    m = Model('forklift'); W = 1.4; hz = M('#1a1a1a', .5)
    b = hull([(-.25, .34), (1.62, .34), (1.78, .60), (1.74, 1.10), (1.45, 1.24), (.70, 1.20), (.55, .78), (-.05, .70), (-.25, .62)], 1.12, PAINT, .07, 2, cz=(.2, 1.1)); m.add(b)
    m.add(hull([(1.10, .30), (1.66, .30), (1.80, .55), (1.76, 1.02), (1.10, 1.02)], 1.18, hz, .06, 2)); m.add(box(.52, .12, .50, BLACK, .04).at(0, 1.26, .95)); m.add(box(.52, .52, .12, BLACK, .05, 2).rot('X', 10).at(0, 1.52, 1.24))
    for x in (.50, -.50): m.add(tube([(x, .75, -.12), (x, 1.95, .10), (x, 2.16, .25), (x, 2.17, 1.35), (x, 1.20, 1.55)], .038, seg(6, 4), hz))
    for i in range(seg(6, 2)): m.add(box(1.0, .03, .05, hz).at(0, 2.17, .28 + i * 1.05 / max(seg(5, 1), 1)))
    m.add(tube([(0, .74, .02), (0, 1.22, .28)], .03, 5, hz)); m.add(torus(.17, .02, seg(12, 6), seg(5, 3), hz).rot('X', 62).at(0, 1.24, .30)) if not LOD else None
    for x in (.33, -.33): m.add(box(.10, 1.98, .13, DSTEEL, .015).at(x, 1.09, -.42)); m.add(box(.07, 1.85, .09, STEEL, .01).at(x * .72, 1.12, -.44))
    for y in (.35, 1.2, 2.02): m.add(box(.72, .09, .08, DSTEEL).at(0, y, -.42))
    m.add(cyl(.045, 1.5, seg(7, 4), CHROME).at(0, 1.15, -.38)); m.add(box(.95, .10, .07, hz).at(0, .56, -.53)); m.add(box(.95, .10, .07, hz).at(0, .22, -.53))
    for x in (.26, -.26): m.add(prism([(-.55, .06), (-1.72, .035), (-1.72, .05), (-.55, .11)], .12, STEEL, 'x').at(x, 0, 0)); m.add(box(.12, .62, .05, STEEL).at(x, .36, -.565))
    if not LOD:
        for i in range(4): m.add(box(.035, .75, .035, hz).at(-.36 + i * .24, .95, -.55))
        m.add(box(.95, .05, .04, hz).at(0, 1.32, -.55))
    m.add(cyl(.17, .72, seg(12, 7), CW, 'x', bev=.05).at(0, 1.42, 1.58)); m.add(wheel(.34, .24, 'white', 12), mirror=True, lock=bool(LOD), spots=[T(.58, .34, .10)]); m.add(wheel(.27, .20, 'white', 12), mirror=True, lock=bool(LOD), spots=[T(.54, .27, 1.38)])
    m.add(cyl(.06, .13, 8, M('#ff8a10', .3, 0, 0, BEACON)).at(.38, 2.25, 1.2)); m.add(box(.13, .10, .06, LAMP, .02).at(.50, 1.92, -.02), mirror=True); m.add(box(.12, .07, .04, TAILR).at(.42, 1.12, 1.76), mirror=True)
    return m

MODELS = {f.__name__: (f, dict(pack='city', lods=(0, 1), budget=b, cap=4600, lockglass='all', ao=dict(ao=a))) for f, b, a in ((van, 400, 1.3), (bus, 400, 1.6), (schoolbus, 400, 1.6), (boxtruck, 400, 1.5), (semi, 560, 1.7), (tanker, 560, 1.7), (mixer, 460, 1.5), (garbage, 440, 1.5), (foodtruck, 460, 1.3), (icecream, 460, 1.3), (rv, 400, 1.5), (forklift, 400, .9))}
