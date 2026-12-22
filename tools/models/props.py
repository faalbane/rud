"""Street furniture, trees and palms. Origin = ground contact; furniture faces -Z, the lamp arm points +X, the signal arm -X with its heads facing +Z."""
from kit import *

CONC = M('#8f8b83', .85); IRON = M('#1c2124', .5, .4); WOOD = M('#8a5a30', .65); WOODD = M('#6d4424', .7); SOIL = M('#2a1d14', .95); BARK = M('#4a3a2c', .9)
SM = lambda c, r=.45: M(c, r)

def foliage(m, blobs, n, size, pal, core=True, droop=0., tris=2, flat=0.):
    """Leaf clumps scattered over ellipsoid blobs [(x,y,z,rx,ry,rz)], normals bent outwards; dark cores stop you seeing through."""
    rnd = np.random.default_rng(int(abs(sum(b[0] * 7 + b[1] * 13 for b in blobs)) * 100) + n)
    B = np.array(blobs); w = B[:, 3] * B[:, 4] + B[:, 3] * B[:, 5]; k = rnd.choice(len(B), n, p=w / w.sum()); d = rnd.normal(size=(n, 3)); d[:, 1] = d[:, 1] * .9 + .25; d /= np.linalg.norm(d, axis=1, keepdims=True)
    c = B[k, :3] + d * B[k, 3:] * rnd.uniform(.86, 1.10, (n, 1)); mid = B[:, :3].mean(0); mid[1] -= .6; out = c - mid; out /= np.linalg.norm(out, axis=1, keepdims=True)
    N = d * .65 + out * .6; N /= np.linalg.norm(N, axis=1, keepdims=True); F = N + rnd.normal(size=(n, 3)) * (.42 - flat); F /= np.linalg.norm(F, axis=1, keepdims=True)     # facing jitters more than shading normal
    t = np.cross(F, rnd.normal(size=(n, 3))); t /= np.linalg.norm(t, axis=1, keepdims=True); b = np.cross(F, t); s = size * rnd.uniform(.65, 1.35, (n, 1)); b[:, 1] -= droop
    q = [c - t * s, c - b * s * .62 + F * s * .10, c + t * s, c + b * s * .62 + F * s * .10]
    P = np.concatenate([np.stack([q[0], q[1], q[2]], 1), np.stack([q[0], q[2], q[3]], 1)]); inside = [np.linalg.norm((P.mean(1) - o[:3]) / o[3:], axis=1) < .72 for o in B]; ok = ~np.any(inside, 0)
    pl = np.array([lin(x) for x in pal]); u = rnd.random((n, 1)); h = np.clip((c[:, 1:2] - c[:, 1].min()) / max(np.ptp(c[:, 1]), .1), 0, 1); i = np.clip((u * .7 + h * .45) * len(pl), 0, len(pl) - 1.001); j = i[:, 0].astype(int)
    col = pl[j] + (pl[j + 1] - pl[j]) * (i - j[:, None]) if len(pl) > 1 else np.repeat(pl, n, 0); col = col * rnd.uniform(.8, 1.25, (n, 1))
    C = np.repeat(np.concatenate([col, col])[:, None], 3, 1); NN = np.repeat(np.concatenate([N, N])[:, None], 3, 1); C[:, 1] *= 1.12
    m.raw(P[ok], NN[ok], C[ok], (0, .72, 0, 0))
    if core:
        for o in blobs:
            p = ico(1, 1 if LOD else 2, M(pal[0], .9)); p.warp(lambda x, y, z: tuple(np.array((x, y, z)) * (.74 + .20 * noise.noise(V((x * 1.7 + o[0], y * 1.7, z * 1.7 + o[2])))) * o[3:] + o[:3])); m.add(p, tint=lambda P, N: (.62 + .40 * np.clip(N[..., 1:2], -.7, 1)) * (1 + .5 * fbm(P * 3.5, 1., 3)[..., None]))

def tree():
    m = Model('tree'); R = random.Random(4); H = 7.6
    m.add(tube([(0, 0, 0), (.04, .5, 0), (.02, 1.6, .05), (-.05, 2.7, .02), (.02, 4.6, .1)], [.27, .17, .14, .12, .06], seg(7, 4), BARK, cap=False), tint=lambda P, N: 1 + .5 * fbm(P * [6, 1.2, 6], 1.)[..., None])
    blobs = [(0, 5.5, 0, 1.75, 1.5, 1.7), (1.35, 4.5, .35, 1.25, 1.0, 1.2), (-1.25, 4.4, .55, 1.3, 1.05, 1.2), (.25, 4.35, -1.35, 1.25, 1.0, 1.15), (-.35, 4.3, 1.4, 1.15, .95, 1.1), (.55, 6.55, -.25, 1.05, .9, 1.0), (-.75, 6.3, .3, 1.0, .9, 1.0)]
    if LOD: blobs = [(0, 5.6, 0, 1.9, 1.8, 1.8), (1.2, 4.5, .3, 1.35, 1.05, 1.3), (-1.2, 4.45, .5, 1.4, 1.05, 1.3), (0, 4.4, -1.2, 1.4, 1.05, 1.2)]
    else:
        for x, y, z in ((1.2, 4.2, .3), (-1.15, 4.2, .5), (.2, 4.1, -1.2), (-.3, 4.2, 1.2)): m.add(tube([(0, 2.3, .03), (x * .4, 3.2, z * .4), (x, y, z)], [.09, .06, .03], 5, BARK, cap=False))
    foliage(m, blobs, seg(1250, 120), .27 if not LOD else .60, ('#1d3312', '#2f4d1a', '#4b6b23', '#74862d')); return m

def palm():
    m = Model('palm'); R = random.Random(9); H = 8.4; path = [(.55 * (t ** 1.8), H * t, .12 * math.sin(t * 3)) for t in np.linspace(0, 1, seg(11, 5))]; rad = [.24 * (1 - t) ** 2.5 + .135 + (.03 if t > .92 else 0) for t in np.linspace(0, 1, seg(11, 5))]
    m.add(tube(path, rad, seg(8, 5), M('#7a6650', .9), cap=False), tint=lambda P, N: (.72 + .38 * (np.sin(P[..., 1:2] * 17) > -.2)) if not LOD else .92)
    top = V(path[-1]); n = seg(17, 11); g = [M(c, .55) for c in ('#2c4a1c', '#3d6124', '#55752c', '#6b7f34')]; dead = M('#8a7142', .85)
    if not LOD:
        m.add(ico(.30, 2, M('#5a4a2c', .9)).scale(1, 1.2, 1).at(*top))
        for i in range(5): a = i * 1.26; m.add(ico(.115, 1, M('#6a4a22', .6)).at(top.x + .27 * math.cos(a), top.y - .16, top.z + .27 * math.sin(a)))
    for i in range(n):
        a = i * 2.39996 + R.uniform(-.1, .1); el = math.radians(68 - 92 * (i / n) + R.uniform(-6, 6)); L = R.uniform(2.5, 3.1); old = i >= n - 2 and not LOD; mt = dead if old else g[min(3, int(R.random() * 2 + (1 - i / n) * 2.2))]
        dr = V((math.cos(a), 0, math.sin(a))); side = V((-dr.z, 0, dr.x)); k = seg(9, 4); pts = []; p, e = V(top) + V((0, .12, 0)), el
        for j in range(k + 1): pts.append((p.copy(), e)); p = p + (dr * math.cos(e) + V((0, 1, 0)) * math.sin(e)) * (L / k); e -= math.radians(13 if not LOD else 28) * (9 / k if not LOD else 1) * (.75 + .5 * j / k)
        f = Part(sharp=75)
        for j in range(k):
            (A, ea), (B, eb) = pts[j], pts[j + 1]; t = (j + .5) / k; w = .62 * math.sin(math.pi * min(1, .12 + t * .92)) ** .7 + .04; up = V((0, 1, 0)) * math.cos(ea) - dr * math.sin(ea)
            for s in (1, -1):
                if LOD: q = [A, B, B + side * s * w * .9 - up * w * .35, A + side * s * (w if j else .05) * .9 - up * w * .3]; fs = (q, q[::-1])
                else:
                    ax = (B - A); tip = A + ax * 1.75 + side * s * w - up * w * (.38 + .25 * R.random()); q = [A, A + ax * .62, tip]; tip2 = A + ax * 2.2 + side * s * w * .93 - up * w * (.45 + .2 * R.random()); q2 = [A + ax * .5, B + ax * .1, tip2]; fs = (q, q[::-1], q2, q2[::-1])
                for h in fs: f.poly(h if s > 0 else h[::-1], mt)
        for fc in f.bm.faces: fc[f.fx] = 1
        for v in f.bm.verts: v[f.n] = (V((0, 1, 0)) * .8 + dr * .5 + (v.co - V(top)).normalized() * .5).normalized()
        m.add(f, tint=lambda P, N: .75 + .35 * np.random.default_rng(i).random((len(P), 1, 1)))
    return m

def lamp():
    m = Model('lamp'); H = 8.6; n = seg(9, 5); arm = [(0, H * .86, 0), (.10, H * .95, 0), (.42, H * .99, 0), (1.05, H, 0), (1.9, H + .02, 0)]
    m.add(lathe([(.20, 0), (.20, .10), (.13, .16), (.125, .95), (.095, 1.0), (.062, H * .87), (0, H * .87)], n, IRON)); m.add(tube(arm, [.055, .052, .05, .046, .042], seg(7, 4), IRON, up=(0, 0, 1)))
    m.add(prism([(1.62, -.17), (2.55, -.15), (2.68, 0), (2.55, .15), (1.62, .17), (1.52, 0)], .10, IRON, 'y', .025).at(0, H + .02, 0))
    m.add(prism([(1.76, -.135), (2.50, -.12), (2.58, 0), (2.50, .12), (1.76, .135)], .075, glow('#ffd9a0', 1.0), 'y').at(0, H - .06, 0))
    if not LOD:
        m.add(box(.13, .30, .10, IRON).at(0, .55, .10)); m.add(cyl(.05, .09, 6, M('#30383c', .4)).at(1.95, H + .10, 0))
        for i in range(4): a = math.pi / 4 + i * math.pi / 2; m.add(cyl(.018, .06, 5, STEEL).at(.165 * math.cos(a), .12, .165 * math.sin(a)))
        m.add(tube([(.06, 4.6, 0), (.75, 4.6, 0)], .016, 4, IRON)); b = box(.62, 1.35, .02, SM('#1d5a78', .6)); m.add(b.at(.42, 3.88, 0)); m.add(prism([(-.31, -.4), (.31, -.1), (.31, .25), (-.31, -.05)], .024, SM('#e89a2c', .6), 'z').at(.42, 3.9, 0))
    return m

def signal():
    m = Model('signal'); H = 6.6; n = seg(9, 5); Y = SM('#d9a512', .5); K = SM('#121314', .5); L = 8.2
    m.add(lathe([(.26, 0), (.26, .12), (.16, .20), (.10, H), (0, H + .05)], n, STEEL)); m.add(tube([(0, H - .5, 0), (-1.2, H - .22, 0), (-L, H + .05, 0)], [.10, .085, .055], seg(8, 4), STEEL, up=(0, 0, 1)))
    red, amb, grn = glow('#ff1a0a', .62), glow('#ffa412', .55), glow('#12ff7a', .48); off = lambda c: M(c, .2)
    def head(x, y, z, ry, lit):
        f = lambda p: p.rot('Y', ry).at(x, y, z)
        m.add(f(box(.36, 1.08, .24, Y, .03))); m.add(f(box(.56, 1.28, .02, K).at(0, 0, .03)))
        for i, (on, dim) in enumerate(((red, '#4a0c08'), (amb, '#4a3006'), (grn, '#063a20'))):
            yy = .34 - i * .34; m.add(f(cyl(.125, .03, seg(12, 6), on if i == lit else off(dim), 'z').rot('Y', 180).at(0, yy, -.13)))
            if not LOD: m.add(f(lathe([(.15, 0), (.145, .24)], 9, K, 'z', arc=(-120, 120)).rot('Y', 180).at(0, yy, -.12))); m.add(f(lathe([(.135, .24), (.14, 0)], 9, K, 'z', arc=(-120, 120)).rot('Y', 180).at(0, yy, -.12)))
    head(-3.5, H - .15, .18, 180, 2); head(-7.0, H - .02, .18, 180, 2); head(-.30, 3.5, 0, 90, 0)
    m.add(tube([(-L * .52, H + .03, 0), (-L * .52, H + .7, 0)], .03, 4, STEEL)); 
    if not LOD:
        m.add(box(.34, .34, .22, K, .02).at(.05, 2.55, .24)); m.add(box(.26, .26, .02, glow('#ff7a22', .30)).at(.05, 2.55, .36)); m.add(box(.12, .22, .09, Y, .02).at(0, 1.1, .17)); m.add(cyl(.03, .03, 7, STEEL, 'z').at(0, 1.1, .225)); m.add(cyl(.06, .16, 8, WHITE, bev=.02).at(-L * .52, H + .75, 0)); m.add(box(.42, .62, .62, STEEL, .03).at(.75, .31, .1))
    m.add(tube([(.0, H, 0), (.0, H + 1.7, 0)], .045, 5, STEEL)); m.add(box(.62, .09, .24, STEEL, .02).at(-.3, H + 1.72, 0)); m.add(box(.44, .05, .18, glow('#ffd9a0', .9)).at(-.34, H + 1.67, 0)); return m

def hydrant():
    m = Model('hydrant'); R_ = SM('#b3160f', .35); C = SM('#d7d3c6', .4); n = seg(12, 7)
    m.add(lathe([(.17, 0), (.17, .05), (.115, .07), (.11, .50), (.145, .52), (.145, .565), (.125, .58), (.10, .70), (.035, .755), (.035, .80), (0, .805)], n, [R_] * 5 + [R_, C, C, C, C]))
    m.add(cyl(.065, .34, seg(8, 5), R_, 'x').at(0, .43, 0)); m.add(cyl(.075, .05, seg(8, 5), C, 'x').at(.185, .43, 0), mirror=True); m.add(cyl(.085, .12, seg(9, 5), R_, 'z').at(0, .40, -.13)); m.add(cyl(.095, .05, seg(9, 5), C, 'z').at(0, .40, -.20))
    if not LOD:
        for i in range(6): a = i * math.pi / 3; m.add(box(.025, .03, .025, STEEL).at(.145 * math.cos(a), .06, .145 * math.sin(a)))
        m.add(tube([(.20, .40, .03), (.17, .30, .07), (.10, .33, .10)], .008, 4, STEEL), mirror=True)
    return m

def parasol(m, y, R, rise, cols, n, val=.16, pole=True):
    p = Part(sharp=25); q = Part(sharp=25)
    for i in range(n):
        a, b = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n; c = cols[i % len(cols)]; P = lambda r, h, t: (r * math.sin(t), h, r * math.cos(t)); mid = (a + b) / 2
        p.poly([P(.03, y + rise, a), P(R * .55, y + rise * .50, a), P(R * .55, y + rise * .50, b)], c); p.poly([P(R * .55, y + rise * .50, a), P(R, y, a), P(R, y, b), P(R * .55, y + rise * .50, b)], c)
        p.poly([P(R, y, a), P(R * 1.01, y - val, a), P(R * 1.01, y - val * .72, mid), P(R * 1.01, y - val, b), P(R, y, b)], c); q.poly([P(.03, y + rise - .03, b), P(R * .97, y - .02, b), P(R * .97, y - .02, a)], cols[-1])
    m.add(p); m.add(q); m.add(ico(.05, 1, ALU).at(0, y + rise + .03, 0)); 
    if not LOD:
        for i in range(n): a = 2 * math.pi * i / n; m.add(tube([(0, y + rise * .55, 0), (R * .6 * math.sin(a), y + rise * .40, R * .6 * math.cos(a))], .009, 3, STEEL))

def hotdog():
    m = Model('hotdog'); red, yel, wht = SM('#c61d16', .4), SM('#f1b51c', .4), SM('#f3ede0', .45); bun, dog, mus = SM('#c88a42', .55), SM('#9c3a1e', .3), SM('#f0b80c', .3)
    m.add(box(.78, .62, 1.5, ALU, .05, 2).at(0, .80, 0)); m.add(box(.80, .30, 1.52, red, .03).at(0, .72, 0)); m.add(box(.92, .04, 1.7, CHROME, .012).at(0, 1.12, 0))
    m.add(box(.60, .20, .62, ALU, .03).at(0, 1.23, -.38)); m.add(box(.50, .015, .52, M('#5a3014', .4)).at(0, 1.335, -.38));
    for z in (-.5, -.3): m.add(tube([(-.2, 1.36, z), (.2, 1.36, z)], .04, seg(6, 4), dog))
    # giant hot dog sign
    K = lambda p: p.at(0, 1.62, .42)
    m.add(tube([(0, 1.1, .42), (0, 1.5, .42)], .03, 5, STEEL))
    for s in (1, -1): m.add(K(tube([(-.44, .04, .09 * s), (-.34, 0, .10 * s), (.34, 0, .10 * s), (.44, .04, .09 * s)], [.05, .10, .10, .05], seg(8, 5), bun)))
    m.add(K(tube([(-.56, .13, 0), (-.46, .08, 0), (0, .055, 0), (.46, .08, 0), (.56, .13, 0)], [.04, .078, .08, .078, .04], seg(8, 5), dog)))
    if not LOD:
        m.add(K(tube([(-.40 + i * .05, .15 + abs(i - 8) * .003, .035 * (1 if i % 2 else -1)) for i in range(17)], .013, 4, mus)))
        for i, c in enumerate((red, yel, SM('#3f7a35', .4))): m.add(lathe([(.035, 0), (.035, .13), (.012, .17), (0, .21)], 7, c).at(.32, 1.14, .05 + i * .11))
        for i in range(5): m.add(box(.012, .20, .09, wht).at(.402, .72, -.6 + i * .3), mirror=True)
        m.add(tube([(-.34, 1.0, .75), (-.34, 1.06, 1.05), (.34, 1.06, 1.05), (.34, 1.0, .75)], .018, 5, CHROME)); m.add(box(.5, .03, .32, ALU).at(-.60, 1.02, .1))
    for x in (.46, -.46): m.add(cyl(.26, .05, seg(14, 8), RUBBER, 'x', bev=.012).at(x, .26, .35)); m.add(cyl(.19, .055, seg(12, 7), CHROME, 'x').at(x, .26, .35))
    m.add(cyl(.09, .05, seg(9, 5), RUBBER, 'x').at(0, .09, -.62)); m.add(tube([(0, .12, -.62), (0, .5, -.6)], .022, 4, STEEL)); m.add(tube([(0, 1.1, .02), (0, 2.45, .02)], .022, 5, STEEL)); parasol(m, 2.12, .98, .34, (red, yel), 8, .13); return m

def mailbox():
    m = Model('mailbox'); B = SM('#17408f', .38); W_ = SM('#e6e8ea', .4); out = [(-.26, .22), (.26, .22), (.26, .92)] + [(.26 * math.cos(a), .92 + .26 * math.sin(a)) for a in np.linspace(0, math.pi, seg(9, 5))[1:]]
    m.add(prism(out, .52, B, 'x', .022, 1, 40)); m.add(box(.40, .035, .10, SM('#0d2c66', .4), .01).at(0, 1.02, -.245)); m.add(box(.36, .16, .02, B, .006).rot('X', 26).at(0, .945, -.262)); m.add(box(.20, .02, .03, CHROME, .006).at(0, .90, -.29))
    if not LOD: m.add(box(.012, .15, .34, W_).at(.262, .72, 0), mirror=True); m.add(box(.014, .035, .34, SM('#c8202a', .4)).at(.262, .58, 0), mirror=True); m.add(box(.28, .12, .012, W_).at(0, .70, -.262)); m.add(box(.40, .36, .012, SM('#123677', .4), .004).at(0, .46, -.262)); m.add(cyl(.018, .02, 6, CHROME, 'z').at(0, .55, -.27))
    for x in (.21, -.21):
        for z in (.21, -.21): m.add(prism([(-.045, 0), (.045, 0), (.035, .24), (-.035, .24)], .05, B, 'x').at(x, 0, z))
    return m

def bench():
    m = Model('bench'); W_ = 1.9
    for i in range(4 if not LOD else 2): m.add(box(W_, .035, .10 if not LOD else .2, WOOD if i % 2 else WOODD, .008).at(0, .445, -.18 + i * (.118 if not LOD else .22)))
    for i in range(3 if not LOD else 1): m.add(box(W_, .10 if not LOD else .3, .032, WOODD if i % 2 else WOOD, .008).rot('X', 12).at(0, .60 + i * .128 if not LOD else .72, .235 + i * .028))
    for x in (-.88, .88): m.add(prism([(-.24, 0), (-.18, 0), (-.16, .40), (.14, .40), (.20, 0), (.26, 0), (.23, .46), (.33, .92), (.28, .93), (.17, .46), (-.24, .45)], .05, IRON, 'x').at(x, 0, 0))
    for x in (-.88, -.30, .30, .88): m.add(tube([(x, .45, -.20), (x, .66, -.19), (x, .68, -.12), (x, .67, .12), (x, .62, .22)], .020, seg(5, 3), IRON))   # nobody is lying down here
    if not LOD:
        for i in range(12): m.add(cyl(.018, .05, 5, STEEL, r2=.001).at(-.72 + i * .13, .485, -.13))
    return m

def meter():
    m = Model('meter'); G = M('#4b5257', .4, .6)
    m.add(cyl(.032, 1.08, seg(7, 4), STEEL).at(0, .54, 0)); m.add(cyl(.07, .04, seg(8, 5), STEEL).at(0, .02, 0)); m.add(hbox(.17, .25, .11, G, .03).at(0, 1.18, 0))
    m.add(lathe([(.085, 0), (.080, .05), (.052, .095), (0, .115)], seg(10, 6), G).scale(1, 1, .68).at(0, 1.30, 0)); m.add(box(.11, .07, .008, glow('#ff3a1e', .16)).at(0, 1.30, -.062)); m.add(box(.10, .05, .01, M('#d8e2da', .3)).at(0, 1.20, -.058))
    if not LOD: m.add(box(.012, .035, .01, BLACK).at(.05, 1.13, -.058)); m.add(cyl(.018, .025, 7, CHROME, 'z').at(-.04, 1.13, -.062)); m.add(box(.12, .05, .015, SM('#d8a514')).at(0, .98, -.036))
    return m
def hbox(w, h, d, mat, bev): return box(w, h, d, mat, bev, 2)

def trash():
    m = Model('trash'); G = SM('#1f3a2d', .5); n = seg(18, 8)
    m.add(lathe([(.23, .05), (.27, .82), (.285, .84), (.285, .88), (.255, .89), (.25, .80), (.21, .75), (0, .74)], n, [SM('#16241c' if LOD else '#101412', .8), G, G, G, SM('#1a1b1c', .35), SM('#1a1b1c', .35), SM('#26282a', .4)]))
    if not LOD:
        for i in range(n): a = 2 * math.pi * i / n; m.add(prism([(-.02, 0), (.02, 0), (.022, .76), (-.022, .76)], .012, G, 'z').tf(T(0, .06, .243, 0, 0, 0) ).tf(Matrix.Translation((0, 0, 0))).warp(lambda x, y, z: (x, y, z + (y - .06) * .052)).rot('Y', math.degrees(a)))
        for x, z, c, s in ((.08, .05, '#d8d2c2', .09), (-.09, -.06, '#b5482c', .07), (.0, -.12, '#e8e4da', .08), (-.05, .11, '#6a87a0', .06)): m.add(ico(s, 1, SM(c, .7)).at(x, .79, z))
        m.add(lathe([(.04, 0), (.05, .14), (0, .14)], 7, SM('#f0ede4', .5)).rot('Z', 30).at(.05, .80, -.02))
    m.add(cyl(.25, .06, n, G).at(0, .03, 0)); return m

def tubeman():
    m = Model('tubeman'); c1, c2 = SM('#ff5a12', .5), SM('#ffd21c', .5); n = seg(12, 6); k = seg(20, 13); top = 6.2
    m.add(box(.95, .62, .95, SM('#22262b', .5), .05, 1).at(0, .31, 0)); m.add(lathe([(.42, 0), (.38, .14), (.34, .14), (.30, .0)], n, BLACK).at(0, .62, 0))
    rad = lambda t: .30 - .03 * t + (.035 if .70 < t < .90 else 0)
    b = lathe([(rad(i / k), .70 + (top - .70) * i / k) for i in range(k + 1)] + [(.16, top + .16), (0, top + .20)], n, c1, sharp=60); b.smooth()
    for q in b.bm.faces:
        y = q.calc_center_median().y
        if .30 < (y - .7) / 5.5 < .36 or (y - .7) / 5.5 > 1.0: q[b.m] = c2
    f = b.imprint; f(ring_pts(-.115, 5.02, .062, seg(8, 5)), 'z', -1, SM('#ffffff', .4)); f(ring_pts(.115, 5.02, .062, seg(8, 5)), 'z', -1, SM('#ffffff', .4))
    if not LOD: f(ring_pts(-.105, 5.01, .028, 6), 'z', -1, BLACK); f(ring_pts(.125, 5.01, .028, 6), 'z', -1, BLACK)
    for a, d in zip(ring_pts(0, 4.86, .19, seg(6, 3), 200, 340, False), ring_pts(0, 4.86, .19, seg(6, 3), 200, 340, False)[1:]): f([a, d, (d[0] * .72, 4.82 + (d[1] - 4.82) * .55), (a[0] * .72, 4.82 + (a[1] - 4.82) * .55)], 'z', -1, BLACK)
    m.add(b)
    for s in (1, -1): m.add(tube([(s * .22, 3.95, 0), (s * .55, 4.15, 0), (s * .95, 4.45, .02), (s * 1.35, 4.95, .05), (s * 1.55, 5.45, .08)], [.13, .125, .12, .115, .10], seg(8, 5), c1, sharp=80))
    for i in range(seg(9, 5)): a = 2 * math.pi * i / seg(9, 5); m.add(tube([(.12 * math.cos(a), top + .12, .12 * math.sin(a)), (.26 * math.cos(a), top + .50, .26 * math.sin(a)), (.42 * math.cos(a), top + .62, .42 * math.sin(a))], [.035, .03, .012], 4 if not LOD else 3, c2))
    for s in (1, -1):
        for i in range(seg(4, 2)): a = -.6 + i * .4; m.add(tube([(s * 1.55, 5.42, .08), (s * 1.62 + a * .12, 5.85, .08 + a * .25)], [.035, .01], 3, c2))
    return m

def umbrella():
    m = Model('umbrella'); g, w = SM('#1f6b4d', .65), SM('#efe8d8', .65); n = seg(14, 8)
    parasol(m, 2.15, 1.35, .42, (g, w), 8, .17); m.add(cyl(.024, 2.5, seg(7, 4), WOOD).at(0, 1.25, 0)); m.add(cyl(.27, .07, n, CONC, bev=.015).at(0, .035, 0)); m.add(cyl(.42, .03, seg(18, 9), M('#c9cbc9', .3, .3), bev=.008).at(0, .74, 0)); m.add(cyl(.035, .7, seg(7, 4), STEEL).at(0, .38, 0))
    for r in ((20, 205) if not LOD else (20, 205)):
        c = [box(.40, .035, .40, WOOD, .01).at(0, .45, .62), box(.40, .36, .025, WOOD, .01).rot('X', 9).at(0, .72, .84)]
        for x in (.17, -.17): c += [tube([(x, 0, .44), (x, .45, .46)], .012, seg(5, 3), IRON), tube([(x, 0, .84), (x, .45, .80), (x, .90, .87)], .012, seg(5, 3), IRON)]
        for p in c: m.add(p.rot('Y', r))
    if not LOD: m.add(cyl(.035, .09, 8, WHITE).at(.16, .80, .1)); m.add(cyl(.032, .005, 8, SM('#3a1f10', .3)).at(.16, .846, .1)); m.add(cyl(.07, .01, 9, WHITE).at(.16, .76, .1)); m.add(box(.11, .15, .02, BLACK).at(-.14, .83, -.08))
    return m

def portapotty():
    m = Model('portapotty'); B, D, W_ = SM('#1f86b0', .5), SM('#176a8d', .5), SM('#e6e6df', .5); H = 2.12
    m.add(box(1.18, .12, 1.18, SM('#3a3f42', .7)).at(0, .06, 0)); b = box(1.12, H - .12, 1.12, B, .03).at(0, (H + .12) / 2, 0); b.imprint(rect(-.43, .16, .43, 2.0), 'z', -1, W_, inset=.02, depth=.015, rim=D, facing=.5); b.imprint(rect(-.33, 1.3, .33, 1.85), 'z', -1, SM('#d4d6d0', .5), facing=.5)
    for a in ('x', 'z'):
        for s in (1, -1):
            if (a, s) == ('z', -1) or LOD: continue
            for i in range(5): b.imprint(rect(-.44 + i * .19, .25, -.34 + i * .19, 1.62), a, s, D, inset=.01, depth=.018, rim=D, facing=.5)
            for i in range(4): b.imprint(rect(-.4, 1.74 + i * .07, .4, 1.77 + i * .07), a, s, BLACK, facing=.5)
    m.add(b); r = prism([(-.62, 0), (.62, 0), (.58, .10), (.30, .24), (-.30, .24), (-.58, .10)], 1.24, W_, 'x', .02).at(0, H, 0); m.add(r); m.add(cyl(.05, .5, seg(8, 5), W_).at(.36, H + .38, .36)); m.add(cyl(.07, .05, seg(8, 5), W_).at(.36, H + .64, .36))
    m.add(box(.05, .16, .05, STEEL, .01).at(.34, 1.1, -.575)); m.add(box(.10, .055, .02, glow('#22e06a', .22)).at(.34, 1.27, -.565))
    if not LOD:
        for y in (.4, 1.1, 1.8): m.add(cyl(.018, .12, 6, STEEL).at(-.45, y, -.575))
        m.add(cyl(.065, .012, 9, SM('#176a8d'), 'z').at(0, 1.70, -.556)); m.add(prism([(-.06, -.16), (.06, -.16), (.05, 0), (-.05, 0)], .012, SM('#176a8d'), 'z').at(0, 1.62, -.556))   # neutral pictogram
    return m

def billboardpost():
    m = Model('billboardpost'); W_, H = 1.35, 3.1
    m.add(box(W_, H - .25, .30, M('#1b1e22', .3, .5), .03, 2).at(0, .25 + (H - .25) / 2, 0)); m.add(box(W_ + .1, .25, .42, CONC, .02).at(0, .125, 0)); m.add(box(W_ + .02, .05, .32, ALU, .01).at(0, H + .02, 0))
    w, h, y0 = 1.16, 2.1, .72; G = lambda c, k=.085: glow(c, k); top_, bot = np.array(lin('#5a1fa8')), np.array(lin('#ff7a3c'))
    for s in (-1, 1):                 # wordless ad: a burger rising over a sunset
        X = lambda p: p.at(0, 0, .152).rot('Y', 0 if s > 0 else 180); z = [0]
        def flat(pts, c, k=.085): z[0] += .002; q = Part(); q.poly([(x, y, z[0]) for x, y in pts], G(c, k)); m.add(X(q))
        bg = grid(lambda u, v: ((u - .5) * w, y0 + v * h, 0), 1, seg(9, 4), G((1., 1., 1.), .085)); bg.bm.normal_update(); fl = next(iter(bg.bm.faces)).normal.z < 0
        if fl: bmesh.ops.reverse_faces(bg.bm, faces=bg.bm.faces)
        m.add(X(bg), tint=lambda P, N: bot + (top_ - bot) * np.clip((P[..., 1:2] - y0) / h, 0, 1)); n = seg(26, 10); cy = y0 + 1.28
        flat(ring_pts(0, cy, .50, n), '#ffb52e', .10)
        flat([(-.40, cy - .26), (.40, cy - .26), (.40, cy - .19), (-.40, cy - .19)], '#d98a34'); flat(ring_pts(0, cy - .24, .10, 4, 180, 360) if LOD else [(-.40, cy - .25), (-.33, cy - .34), (.33, cy - .34), (.40, cy - .25)], '#d98a34'); flat([(-.44, cy - .19), (.44, cy - .19), (.44, cy - .06), (-.44, cy - .06)], '#6a2410')
        flat([(-.47, cy - .06), (.47, cy - .06), (.45, cy + .01), (-.45, cy + .01)], '#66c62e'); flat([(-.44, cy + .01), (.44, cy + .01), (.44, cy + .05), (-.44, cy + .05)], '#e8301c'); flat([(.42 * math.cos(a), cy + .06 + .30 * math.sin(a)) for a in np.linspace(0, math.pi, seg(16, 7))], '#e39a3c')
        if not LOD:
            for x, y in ((-.18, .20), (0, .28), (.17, .19), (-.06, .15), (.27, .11), (-.28, .10)): flat(ring_pts(x, cy + y, .022, 6), '#fff0c8')
        flat([(-.34, y0 + .16), (.34, y0 + .16), (.34, y0 + .34), (-.34, y0 + .34)], '#ffffff', .07); flat([(-.10, y0 + .20), (.12, y0 + .25), (-.10, y0 + .30)], '#e0245a')
    m.add(box(.5, .05, .012, glow('#8fd6ff', .25)).at(0, .52, -.155)); return m

def planter():
    m = Model('planter'); b = box(1.5, .50, .62, CONC, .035, 2).at(0, .27, 0).warp(lambda x, y, z: (x * (.93 + .14 * y), y, z * (.88 + .24 * y))); m.add(b); m.add(box(1.36, .02, .50, SOIL).at(0, .525, 0))
    foliage(m, [(-.45, .66, 0, .30, .22, .25), (.02, .72, .03, .34, .28, .26), (.47, .65, -.02, .30, .22, .25)], seg(210, 34), .075 if not LOD else .17, ('#20361a', '#35521f', '#587a2c')); R = random.Random(3)
    if not LOD:
        for i in range(34): c = R.choice(('#e8436a', '#f2c53a', '#f4f0ea', '#d8402a')); p = ico(R.uniform(.026, .042), 1, SM(c, .5)); m.add(p.scale(1, .7, 1).at(R.uniform(-.68, .68), .80 + R.uniform(-.06, .16), R.uniform(-.24, .24)))
    m.add(box(1.52, .04, .64, M('#a39f96', .8), .012).at(0, .50, 0)) if LOD else None; return m

def scooter():
    m = Model('scooter'); G, K = SM('#7ee01a', .35), M('#1a1c1f', .4, .3); q = []
    q += [box(.15, .055, .62, K, .015).at(0, .135, .05), box(.13, .012, .50, SM('#3a3d40', .9)).at(0, .168, .05), box(.155, .02, .62, G).at(0, .12, .05)]
    for z in (-.46, .46): q += [cyl(.115, .05, seg(14, 8), RUBBER, 'x', bev=.012).at(0, .115, z), cyl(.065, .058, seg(9, 5), G, 'x').at(0, .115, z)]
    q += [tube([(0, .15, -.25), (0, .24, -.36), (0, .34, -.40)], .032, seg(6, 4), K), tube([(0, .12, -.46), (0, .30, -.42), (0, 1.10, -.30)], [.02, .032, .026], seg(7, 4), G), tube([(-.24, 1.08, -.27), (0, 1.11, -.30), (.24, 1.08, -.27)], .016, seg(6, 4), K)]
    if not LOD: q += [tube([(s * .15, 1.09, -.28), (s * .25, 1.078, -.268)], .021, 6, RUBBER) for s in (1, -1)] + [box(.09, .02, .06, BLACK, .005).at(0, 1.13, -.29), box(.045, .035, .02, LAMP, .005).at(0, 1.02, -.345), box(.06, .02, .02, TAILR).at(0, .20, .56), prism([(.34, .20), (.58, .24), (.60, .22), (.40, .16)], .07, K, 'x'), box(.09, .20, .05, K, .01).at(0, .72, -.35), box(.10, .10, .004, SM('#f0f0ea')).at(0, .72, -.378), tube([(.03, .12, .15), (.10, .01, .22)], .009, 4, STEEL)]
    for p in q: m.add(p.rot('Z', -4))
    return m

P = lambda f, b, a, cap=1600: ('p_' + f.__name__, (f, dict(pack='city', lods=(0, 1), budget=b, cap=cap, ao=dict(ao=a))))
MODELS = dict([P(tree, 340, 1.7, 3000), P(palm, 260, 1.6, 1500), P(lamp, 90, .6, 520), P(signal, 220, .8, 1600), P(hydrant, 110, .35, 700), P(hotdog, 260, .6, 1900), P(mailbox, 60, .5, 600), P(bench, 130, .5, 900), P(meter, 70, .3, 500), P(trash, 80, .4, 1000),
               P(tubeman, 420, .7, 1500), P(umbrella, 240, .8, 1300), P(portapotty, 120, .8, 900), P(billboardpost, 160, .9, 1500), P(planter, 170, .4, 1300), P(scooter, 160, .4, 1200)])
