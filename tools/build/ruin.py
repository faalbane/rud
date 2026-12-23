"""What is left of a building that has come down: single slabs, blocks and beams (8 quads each, stretched by the instance), and the larger things that make a heap of rubble a ruin: floors that lie on each other,
the stump of a wall or of a column, a staircase that leads nowhere, bent steel, office furniture. src/render/build/ruin.ts lays them out. Written to public/assets/build/ruin.bin in the format of quads.bin.   python ruin.py"""
import gzip, json, math, os, random, struct
import numpy as np
import kit
from kit import ACC, FRAME, TINT, TRIM, WALL, Model
KIT = len(kit.MODELS); RAW = ('broken', 'rubble')

def turn(yaw=0.0, pitch=0.0, roll=0.0):
    """Rotation about y, then x, then z, as a matrix whose columns are the new axes."""
    a, b, c, s, u, v = math.cos(yaw), math.sin(yaw), math.cos(pitch), math.sin(pitch), math.cos(roll), math.sin(roll)
    return np.array([[a, 0, b], [0, 1, 0], [-b, 0, a]]) @ np.array([[1, 0, 0], [0, c, -s], [0, s, c]]) @ np.array([[u, -v, 0], [v, u, 0], [0, 0, 1]])
class Place:
    """Where a piece lies: origin and axes."""
    def __init__(s, o=(0, 0, 0), yaw=0.0, pitch=0.0, roll=0.0): s.o, s.R = np.array(o, float), turn(yaw, pitch, roll)
    def __call__(s, *p): return s.o + s.R @ np.array(p, float)
    def n(s, *p): return s.R @ np.array(p, float)
HERE = Place()
def outline(r, a, b, n=8, cut=.22, square=.5):
    """A broken plate seen from above: a rectangle a x b whose corners and edges have suffered. Points in the order of a floor (kit.box 'Y')."""
    P = []
    for k in range(n):
        t = -math.pi * .75 + math.tau * k / n + r.uniform(-.16, .16) * (8 / n); c, s = math.cos(t), math.sin(t); m = max(abs(c), abs(s)); k_ = (1 / m) * square + 1.12 * (1 - square); k_ *= 1 - cut * r.random() ** 1.5; P.append((c * k_ * a / 2, -s * k_ * b / 2))
    return P
def slab(m, P, t, at=HERE, top=RAW, side=RAW, under=RAW, edges=None, inner=1.0):
    """Plate with outline P and thickness t, its underside at y = 0. inner: the floor covering on top ends short of the edge."""
    n = len(P); f = lambda i, y, k=1.0: at(P[i][0] * k, y, P[i][1] * k)
    for i in range(1, n - 1, 2): m.quad([f(0, t), f(i, t), f(i + 1, t), f(min(i + 2, n - 1), t)], *top, n=at.n(0, 1, 0))
    if under:
        for i in range(1, n - 1, 2): m.quad([f(0, 0), f(min(i + 2, n - 1), 0), f(i + 1, 0), f(i, 0)], *under, n=at.n(0, -1, 0))
    for i in (range(n) if edges is None else edges):
        j = (i + 1) % n; a, b = P[i], P[j]; m.quad([f(i, 0), f(j, 0), f(j, t), f(i, t)], *side, n=at.n(-(b[1] - a[1]), 0, b[0] - a[0]))
def box(m, x0, y0, z0, x1, y1, z1, mat, col, faces='xXyYzZ', at=HERE):
    k = Model('tmp', 32); kit.MODELS.pop(); k.box(x0, y0, z0, x1, y1, z1, mat, col, faces)
    for p, nn, mt, c, uv, lum in k.q: m.q.append(((at.o + p @ at.R.T).astype(np.float32), (nn @ at.R.T).astype(np.float32), mt, c, uv, lum))
def bars(m, r, P, at, y, n, L=.9, t=.045, down=.35):
    """Reinforcement out of the broken edge of a plate: two joints each, no two the same way."""
    for _ in range(n):
        i = r.randrange(len(P)); j = (i + 1) % len(P); k = r.uniform(.15, .85); a, b = P[i], P[j]; x, z = a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k; o = np.array((-(b[1] - a[1]), 0, b[0] - a[0])); o /= np.linalg.norm(o) + 1e-9; l = L * r.uniform(.35, 1)
        p = np.array((x, y, z)); q = p + o * l * .55 + (0, r.uniform(-.1, .1), 0); e = q + o * l * .45 * r.uniform(.1, 1) + (r.uniform(-.25, .25) * l, r.uniform(-down, .5) * l, r.uniform(-.25, .25) * l); m.beam(at(*(p - o * .12)), at(*q), t, 'steel', 'rebar', faces=2); m.beam(at(*q), at(*e), t, 'steel', 'rebar', faces=2)
def joist(m, a, b, h, w, col='lead', roll=0.0, mat='steel', quads=6):
    """H beam from a to b: two flanges seen from outside, their undersides, the web. 6 quads."""
    a, b = np.array(a, float), np.array(b, float); d = b - a; L = np.linalg.norm(d); d /= L; s = np.cross(d, (0, 1, 0) if abs(d[1]) < .95 else (1, 0, 0)); s /= np.linalg.norm(s); u = np.cross(s, d); s, u = s * math.cos(roll) + u * math.sin(roll), u * math.cos(roll) - s * math.sin(roll); e = lambda k, i, j: (a if k < 0 else b) + s * i * w / 2 + u * j * h / 2
    for j in (1, -1): m.quad([e(-1, j, j), e(-1, -j, j), e(1, -j, j), e(1, j, j)], mat, col, n=u * j)
    for i in (1, -1): m.quad([e(-1, 0, -1), e(1, 0, -1), e(1, 0, 1), e(-1, 0, 1)][::-i], mat, col, n=s * i)
    if quads > 4:
        for j in (1, -1): m.quad([e(-1, j, -j * .9), e(1, j, -j * .9), e(1, -j, -j * .9), e(-1, -j, -j * .9)], mat, col, n=u * j)

# ── one piece per instance ────────────────────────────────────────────────────────────────────────────────
def plates():
    """Unit plates: 1 x 1 m, thickness 1, around their middle; the top in the colour of the instance."""
    for i, (mat, n) in enumerate((('concrete', 5), ('tiles', 5), ('plaster', 4), ('broken', 5), ('concrete', 4), ('plaster', 5))):
        r = random.Random(100 + i); m = kit.model(f'rs_{i}', 8, ground=False, ao=False); at = Place((0, -.5, 0)); P = outline(r, 1, 1, n, .42, .75) if n == 5 else [(-.5, .5 * r.uniform(.6, 1)), (.5 * r.uniform(.5, 1), .5), (.5, -.5 * r.uniform(.3, 1)), (-.5 * r.uniform(.6, 1), -.5)]
        f = lambda k, y: at(P[k][0], y, P[k][1]); m.quad([f(0, 1), f(1, 1), f(2, 1), f(3, 1)], mat, TINT, n=(0, 1, 0)); m.quad([f(0, 0), f(3, 0), f(2, 0), f(1, 0)], 'concrete', 'rubble', n=(0, -1, 0))
        if n == 5: m.quad([f(0, 1), f(3, 1), f(4, 1), f(4, 1)], mat, TINT, n=(0, 1, 0))
        for k in range(n): a, b = P[k], P[(k + 1) % n]; m.quad([f(k, 0), f((k + 1) % n, 0), f((k + 1) % n, 1), f(k, 1)], *RAW, n=(-(b[1] - a[1]), 0, b[0] - a[0]))
        if n == 4:
            for x, z, u, w in ((.35, .5, .55, .85), (-.25, -.48, -.05, -.9)): m.beam((x, 0, z * .9), (u, r.uniform(-1, 2), w), .05, 'steel', 'rebar', faces=1)
def blocks():
    for i in range(3):   # lumps: a cube that has lost its corners
        r = random.Random(200 + i); m = kit.model(f'rb_{i}', 8, ground=False, ao=False); j = lambda: r.uniform(.55, 1) * .5; c = {(x, y, z): np.array((x * j(), y * j(), z * j())) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)}
        for q in (((-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)), ((1, -1, -1), (-1, -1, -1), (-1, 1, -1), (1, 1, -1)), ((1, -1, 1), (1, -1, -1), (1, 1, -1), (1, 1, 1)), ((-1, -1, -1), (-1, -1, 1), (-1, 1, 1), (-1, 1, -1)), ((-1, 1, 1), (1, 1, 1), (1, 1, -1), (-1, 1, -1)), ((-1, -1, -1), (1, -1, -1), (1, -1, 1), (-1, -1, 1))): m.quad([c[k] for k in q], 'broken', TINT)
    m = kit.model('rb_brick', 8, ground=False, ao=False); T = lambda *p: m.quad(p, 'brick', WALL)   # a lump of masonry with a step in it
    T((-.5, -.5, .5), (.5, -.5, .5), (.5, 0, .5), (-.5, 0, .5)); T((-.5, 0, .5), (.12, 0, .5), (.12, .5, .5), (-.5, .5, .5)); T((.5, -.5, -.5), (-.5, -.5, -.5), (-.5, .5, -.5), (.12, .5, -.5)); T((-.5, -.5, -.5), (-.5, -.5, .5), (-.5, .5, .5), (-.5, .5, -.5)); T((.5, -.5, .5), (.5, -.5, -.5), (.5, 0, -.5), (.5, 0, .5)); T((.12, 0, .5), (.5, 0, .5), (.5, 0, -.5), (.12, 0, -.5)); T((.12, 0, .5), (.12, 0, -.5), (.12, .5, -.5), (.12, .5, .5)); T((-.5, .5, .5), (.12, .5, .5), (.12, .5, -.5), (-.5, .5, -.5))
    m = kit.model('rb_steel', 8, ground=False, ao=False); joist(m, (0, 0, -.5), (0, 0, .5), 1, .8, TINT); m.quad([(-.4, -.5, .5), (.4, -.5, .5), (.4, .5, .5), (-.4, .5, .5)], 'plate', TINT); m.quad([(.4, -.5, -.5), (-.4, -.5, -.5), (-.4, .5, -.5), (.4, .5, -.5)], 'plate', TINT)
    m = kit.model('rb_plank', 8, ground=False, ao=False); m.box(-.5, -.5, -.5, .5, .5, .36, 'timber', TINT, 'xXyYz'); m.quad([(-.5, -.5, .36), (.5, -.5, .36), (.2, 0, .5), (-.5, .5, .36)], 'timber', 'plywood'); m.quad([(.5, -.5, .36), (.5, .5, .36), (-.5, .5, .36), (.2, 0, .5)], 'timber', 'plywood')
    m = kit.model('rb_bars', 8, ground=False, ao=False); r = random.Random(77)   # a tuft of reinforcement, 1 m high
    for k in range(4): a = k * 1.7; m.beam((.16 * math.cos(a), -.1, .16 * math.sin(a)), (.62 * math.cos(a + .4) * r.uniform(.4, 1), r.uniform(.6, 1), .62 * math.sin(a + .4) * r.uniform(.4, 1)), .045, 'steel', 'rebar', faces=2)
    m = kit.model('rb_sheet', 8, ground=False, ao=False, cut=True); r = random.Random(78); g = {(i, j): (r.uniform(-.06, .06) + i / 4 - .5, (.26 if i in (1, 3) else -.18) * r.uniform(.2, 1), j / 2 - .5 + r.uniform(-.06, .06)) for i in range(5) for j in range(3)}   # a bent sheet, seen from both sides
    for i in range(4):
        for j in range(2): m.quad([g[i, j + 1], g[i + 1, j + 1], g[i + 1, j], g[i, j]], 'corrugated', TINT)

# ── the larger things ─────────────────────────────────────────────────────────────────────────────────────
def floors():
    for i, (top, col) in enumerate((('tiles', 'slate'), ('concrete', 'concrete'), ('plaster', 'cloth'))):   # one floor of a building, 6 x 5 m, on its way down: two joists under it, a scrap of partition on it
        r = random.Random(300 + i); m = kit.model(f'ruin_floor_{i}', 32, ground=False); P = outline(r, 6.4, 5.2, 8, .30, .7); slab(m, P, .30, top=(top, col)); [box(m, x - .16, -.42, -2.1, x + .16, 0, 2.0 + r.uniform(-.6, .2), 'concrete', 'rubble', 'xXyZ') for x in (-1.5, 1.4)]; bars(m, r, P, HERE, .15, 1 if i < 2 else 2, 1.1)
        if i < 2: box(m, -2.2, .3, -.9, -.6 + i, .3 + (.55 if i else .9), -.75, 'plaster', 'white', 'XYzZ')
        else: m.quad([(-1.6, .31, 1.2), (.4, .31, 1.4), (.6, .31, -.2), (-1.4, .31, -.4)], 'plaster', 'red', n=(0, 1, 0))
    for i in range(2):   # floors that lie on each other, 6 m along the open edge: what was between them is as thick as a book
        r = random.Random(320 + i); m = kit.model(f'ruin_stack_{i}', 32); y = 0
        for k in range(4 if i else 3):
            P = [(-3.1 + r.uniform(-.5, .5), 1.4 + r.uniform(-.5, .4)), (r.uniform(-1.2, .8), 1.7 + r.uniform(-.3, .5)), (3.0 + r.uniform(-.6, .4), 1.3 + r.uniform(-.6, .4)), (3.0, -1.6), (-3.0, -1.6)]; t = .27; at = Place((r.uniform(-.2, .2), y, r.uniform(-.3, .3) - k * .28), r.uniform(-.12, .12), r.uniform(-.02, .09), r.uniform(-.09, .09)); last = k == (3 if i else 2)
            slab(m, P, t, at, top=(('tiles', 'slate') if i else ('concrete', 'concrete')) if last else RAW, under=None, edges=(0, 1, 2, 4)); y += t + r.uniform(.28, .62)
            if not last: box(m, -2.6 + k * 1.7, 0, .1, -1.1 + k * 1.7, .34, 1.35, ('louvre', 'brick', 'timber')[k], ('galv', 'brick', 'wood')[k], 'YZ' if i else 'xYZ', Place((0, y - .40, 0), r.uniform(-.2, .2)))
        while len(m.q) + 4 <= 32: bars(m, r, [(-2.8, 1.5), (2.8, 1.5), (2.8, 1.45), (-2.8, 1.45)], HERE, r.choice((.15, .75, 1.3)), 1, .9)
def stumps():
    for i in range(2):   # a column, gone at the height of a man
        r = random.Random(340 + i); m = kit.model(f'ruin_stump_{i}', 32); h = 2.1; w = .42; ring = lambda y, k, j: [np.array((sx * w * k + r.uniform(-j, j), y + r.uniform(-j, j) * 1.6, sz * w * k + r.uniform(-j, j))) for sx, sz in ((-1, 1), (1, 1), (1, -1), (-1, -1))]; A, B, C = ring(-.6, 1, 0), ring(h - .55, 1, .10), ring(h, .55, .16)
        for q in range(4): e = (q + 1) % 4; m.quad([A[q], A[e], B[e], B[q]], 'concrete', 'concrete'); m.quad([B[q], B[e], C[e], C[q]], *RAW)
        m.quad(C, *RAW, n=(0, 1, 0))
        for k in range(5): a = k * 1.3 + i; p = np.array((.30 * math.cos(a), h - .5, .30 * math.sin(a))); q = p + (.12 * math.cos(a), r.uniform(.5, .9), .12 * math.sin(a)); m.beam(p, q, .055, 'steel', 'rebar', faces=2); m.beam(q, q + (r.uniform(-.5, .5), r.uniform(-.15, .5), r.uniform(-.5, .5)), .055, 'steel', 'rebar', faces=2)
        if i: box(m, -1.1, h - 1.0, -.95, .9, h - .72, .8, 'broken', 'rubble', 'YyZ')   # with a collar of the first floor
def walls():
    """What stands of a facade, 7.5 m wide: z = 0 is its plane, outside is +z. Two outlines, each in plaster, concrete, stone and brick. Slices with a sill, an opening with its reveals and a rest of the window, and a ragged top."""
    for i, S in enumerate(((((-3.75, -2.7), 4.4, 3.7, 0, 0), ((-2.7, -1.1), 3.6, 3.3, .95, 2.75), ((-1.1, .1), 3.1, 1.8, 0, 0), ((.1, 1.7), 1.0, .9, 0, 0), ((1.7, 2.9), .9, 2.0, 0, 0), ((2.9, 3.75), 2.3, 1.6, 0, 0)), (((-3.75, -3.0), 1.2, 1.9, 0, 0), ((-3.0, -1.4), 1.0, .95, 0, 0), ((-1.4, -.2), 2.2, 3.4, 0, 0), ((-.2, 1.4), 3.5, 4.1, .95, 2.85), ((1.4, 2.7), 4.5, 5.2, 0, 0), ((2.7, 3.75), 4.8, 3.0, 0, 0)))):
        for kind, mat in (('plain', 'plaster'), ('concrete', 'concrete'), ('stone', 'ashlar'), ('brick', 'brick')):
            m = kit.model(f'ruin_wall_{kind}_{i}', 32); t = .38; last = []
            for (x0, x1), h0, h1, sill, head in S:
                for z, k in ((0, 1), (-t, -1)):
                    F = lambda x0, x1, a0, a1, b0, b1: m.quad([(x0, a0, z), (x1, a1, z), (x1, b1, z), (x0, b0, z)][::k], mat if k > 0 else 'plaster', WALL if k > 0 else 'white', n=(0, 0, k)); up = (h0, h1)
                    if head: F(x0, x1, -.6, -.6, sill, sill); F(x0, x1, head, head, *up)
                    else: F(x0, x1, -.6, -.6, *up)
                m.quad([(x0, h0, 0), (x1, h1, 0), (x1, h1, -t), (x0, h0, -t)], *RAW, n=(h0 - h1, x1 - x0, 0))
                if head:   # its inner sides, the mullion that is left and half a transom
                    m.quad([(x0, sill, 0), (x0, sill, -t), (x0, head, -t), (x0, head, 0)], mat, WALL, n=(1, 0, 0)); m.quad([(x1, sill, -t), (x1, sill, 0), (x1, head, 0), (x1, head, -t)], mat, WALL, n=(-1, 0, 0)); m.quad([(x0, sill, 0), (x1, sill, 0), (x1, sill, -t), (x0, sill, -t)], 'stone', TRIM, n=(0, 1, 0)); m.quad([(x0, head, -t), (x1, head, -t), (x1, head, 0), (x0, head, 0)], mat, WALL, n=(0, -1, 0))
                    c, y = x0 + (x1 - x0) * .52, sill + (head - sill) * .66; last = [[(c - .04, sill, -.14), (c + .04, sill, -.14), (c + .07, y + .1, -.12), (c - .01, y + .1, -.12)], [(x0, y, -.14), (c, y - .06, -.13), (c, y + .02, -.13), (x0, y + .08, -.14)]]
            for a, b in zip(S, S[1:]):   # broken ends where the height jumps
                x, y0, y1 = a[0][1], a[2], b[1]
                if abs(y0 - y1) > .25: k = 1 if y0 > y1 else -1; lo, hi = min(y0, y1), max(y0, y1); m.quad([(x, lo, 0), (x, lo, -t), (x, hi, -t), (x, hi, 0)][::k], *RAW, n=(k, 0, 0))
            for e, k in ((S[0], -1), (S[-1], 1)): x = e[0][0] if k < 0 else e[0][1]; h = e[1] if k < 0 else e[2]; m.quad([(x, -.6, 0), (x, -.6, -t), (x, h, -t), (x, h, 0)][::k], *RAW, n=(k, 0, 0))
            for q in last: m.quad(q, 'metal', FRAME, n=(0, 0, 1))
            m.q = m.q[:32]
def crumbs():
    """What has rolled down to the foot of the heap, 3.6 m across: three lumps of five quads, five of three; no undersides, the rims reach under the ground."""
    for i in range(3):
        r = random.Random(460 + i); m = kit.model(f'ruin_crumbs_{i}', 32, ground=False, ao=False)
        def face(p, c, col):
            p = [np.array(q, float) for q in p]; n = np.cross(p[1] - p[0], p[2] - p[0]); n = n if np.linalg.norm(n) > 1e-6 else np.cross(p[2] - p[0], p[3] - p[0]); mid = sum(p) / 4
            if np.dot(n, mid - np.array(c)) < 0: p, n = p[::-1], -n
            m.quad(p, 'broken', col, n=n)
        for k in range(8):
            big = k < 3; a = r.uniform(0, math.tau) if k else 0; d = (.15, 1.0, 1.35)[k] if big else 1.8 * r.random() ** .5; s = (.46, .30, .22)[k] * r.uniform(.8, 1.2) if big else r.uniform(.07, .17); X, Z = d * math.cos(a), d * math.sin(a); H = s * r.uniform(.55, 1.0); col = 'rubble' if k % 3 == 2 else TINT; c = (X, -.1, Z)
            if big:
                turn = r.uniform(0, 1.5); f = lambda j, u, y: (X + s * u * math.cos(turn + j * math.pi / 2 + J[j]), y + (K[j] if y > 0 else 0), Z + s * u * math.sin(turn + j * math.pi / 2 + J[j])); J = [r.uniform(-.35, .35) for _ in range(4)]; K = [r.uniform(-.35, .2) * H for _ in range(4)]; U = [r.uniform(.55, .95) for _ in range(4)]
                face([f(j, U[j], H) for j in range(4)], c, col); [face([f(j, 1.08, -.12), f((j + 1) % 4, 1.08, -.12), f((j + 1) % 4, U[(j + 1) % 4], H), f(j, U[j], H)], c, col) for j in range(4)]
            else:
                rim = [(X + s * r.uniform(.8, 1.15) * math.cos(t), -.06, Z + s * r.uniform(.8, 1.15) * math.sin(t)) for t in [math.tau * j / 6 + r.uniform(-.25, .25) for j in range(6)]]; P = (X + r.uniform(-.4, .4) * s, H, Z + r.uniform(-.4, .4) * s); [face([P, rim[j], rim[j + 1], rim[(j + 2) % 6]], c, col) for j in (0, 2, 4)]
def glassfront():
    m = kit.model('ruin_wall_glass_0', 32); r = random.Random(360)   # the foot of a glass front: posts bent outwards, a pane that has not noticed
    m.box(-3.75, -.5, -.3, 3.75, .28, .1, 'stone', 'concrete', 'xXYzZ')
    for k in range(6): x = -3.6 + k * 1.44; h = r.uniform(.8, 2.6); b = (x + r.uniform(-.1, .1), h, r.uniform(0, .5)); m.beam((x, .2, 0), b, .11, 'metal', FRAME, faces=4 if k % 2 else 3)
    m.beam((-3.6, 1.05, .12), (-.7, .95, .16), .09, 'metal', FRAME, faces=3); m.quad([(-3.5, .3, .02), (-2.25, .3, .02), (-2.3, .98, .1), (-3.5, .95, .1)], 'glass', 'glassy'); m.quad([(-2.1, .3, .02), (-.8, .3, .02), (-1.5, .9, .1), (-2.1, .6, .06)], 'glass', 'glassy')
def core():
    m = kit.model('ruin_core', 32); t = .3   # a staircase: two walls of its shaft, one flight, a landing with a door that is still shut
    N = 7; [m.box(-.95, .42 * k - .1 if k else -.4, 1.9 - .52 * k, .95, .42 * (k + 1) * .92, 1.9 - .52 * (k - 1), 'concrete', 'concrete', 'YZ') for k in range(N)]
    m.box(-1.35, -.5, -2.9, -1.05, 4.6, 1.2, 'plaster', 'white', 'xXzZ'); m.quad([(-1.35, 4.6, 1.2), (-1.05, 4.6, 1.2), (-1.05, 5.5, -2.9), (-1.35, 5.5, -2.9)], *RAW); m.quad([(-1.35, 4.6, 1.2), (-1.35, 5.5, -2.9), (-1.35, 4.6, -2.9), (-1.35, 4.6, 1.2)][::-1], 'plaster', 'white', n=(-1, 0, 0)); m.quad([(-1.05, 4.6, 1.2), (-1.05, 4.6, -2.9), (-1.05, 5.5, -2.9), (-1.05, 4.6, 1.2)], 'plaster', 'white', n=(1, 0, 0))
    m.box(-1.35, -.5, -3.2, 1.3, 5.6, -2.9, 'plaster', 'white', 'XzZ'); m.quad([(-1.35, 5.6, -2.9), (1.3, 5.6, -2.9), (1.3, 5.6, -3.2), (-1.35, 5.6, -3.2)], *RAW); m.quad([(-.1, 2.75, -2.88), (.85, 2.75, -2.88), (.85, 4.85, -2.88), (-.1, 4.85, -2.88)], 'metal', 'red'); m.box(-1.0, 2.5, -2.9, 1.3, 2.74, -1.7, 'concrete', 'concrete', 'yYZ'); m.beam((.95, .9, 1.9), (.95, 3.5, -1.5), .05, 'steel', 'yellow', faces=2)
def steel():
    r = random.Random(380); m = kit.model('ruin_steel_0', 32, ground=False)   # beams of a hall after the fall: they came down side by side, one across the others, and none is straight
    for k in range(4):
        a = (.05, -.12, .16, 1.15)[k] + r.uniform(-.05, .05); c = np.array(((-.4, .5, .1, -.2)[k], (.22, .30, .26, .62)[k], (-1.3, -.2, 1.1, .1)[k])); d = np.array((math.cos(a), 0, math.sin(a))); L = (6.6, 5.2, 5.8, 3.8)[k]; h = .42 if k % 2 else .34; b = c + d * L * r.uniform(-.08, .2) + (0, r.uniform(.05, .35), 0); e0 = c - d * L / 2 + (0, r.uniform(-.3, 0), 0); side = np.cross(d, (0, 1, 0)); e1 = b + (d + side * r.uniform(-.3, .3)) * L * .42 + (0, r.uniform(-.55, .1), 0)
        col = ('lead', 'slate', 'rust', 'lead')[k]; rl = r.uniform(-.7, .7); joist(m, e0, b, h, h * .75, col, rl, quads=4); joist(m, b, e1, h, h * .75, col, rl, quads=4)
    r = random.Random(383); m = kit.model('ruin_steel_1', 32, ground=False)   # a piece of roof truss, 7 m, folded in the middle, half on its side
    A, B = Place((-.1, .15, 0), 0, 1.12, -.05), Place((.15, .55, .1), .30, .78, -.20); f = lambda x, y: A(x, y, 0) if x < 0 else B(x, y, 0)
    for y in (0, 1.25): [m.beam(f(x0, y), f(x1, y), .17, 'metal', 'lead') for x0, x1 in ((-3.5, -.02), (.02, 3.3))]
    for k in range(8): x = -3.4 + .84 * k; m.beam(f(x, 1.2 * (k % 2)), f(min(x + .8, -.01) if x < 0 else x + .8, 1.2 * (1 - k % 2)), .09, 'metal', ('lead', 'rust')[k % 3 == 1], faces=2)
def panel():
    m = kit.model('ruin_panel', 8, ground=False, ao=False); r = random.Random(385); P = [(-.5, .5), (.04, .485), (.5, .5), (.488, -.05), (.5, -.5), (-.1, -.483), (-.5, -.5), (-.49, .1)]   # the body of a torn off piece of facade, 1 x 1 x 1, broken all around; the picture of the facade goes on top
    for k in range(8): (x0, z0), (x1, z1) = P[k], P[(k + 1) % 8]; m.quad([(x0, -.5, z0), (x1, -.5, z1), (x1, .5, z1), (x0, .5, z0)], *RAW, n=(-(z1 - z0), 0, x1 - x0))
def things():
    m = kit.model('ruin_office', 32)   # what falls out of an office and lands on its feet
    box(m, -.24, 0, -.3, .24, 1.35, .3, 'metal', 'lead', 'xXYZ', Place((-1.3, -.1, .2), .5, .12)); [m.quad([Place((-1.3, -.1, .2), .5, .12)(x, y, .305) for x, y in ((-.21, a), (.21, a), (.21, a + .38), (-.21, a + .38))], 'metal', 'galv') for a in (.08, .51, .94)]
    D = Place((.6, .15, -.4), -.35, 0, .16); box(m, -.8, .70, -.4, .8, .74, .4, 'timber', 'wood', 'YZx', D); box(m, -.78, 0, -.38, -.72, .70, .38, 'timber', 'wood', 'xXZ', D); box(m, .4, .2, -.36, .78, .70, .36, 'metal', 'white', 'xXZ', D); C = Place((1.7, .1, .7), 1.2); box(m, -.25, .42, -.25, .25, .52, .25, 'plaster', 'blue', 'xXYZz', C); box(m, -.23, .55, -.28, .23, 1.05, -.2, 'plaster', 'blue', 'xXYZz', C); m.beam(C(0, 0, 0), C(0, .42, 0), .07, 'steel', 'dark'); E = Place((-.5, .12, 1.0), .9, -1.42); box(m, -.45, 0, -.03, .45, 2.0, .03, 'timber', 'white', 'xXYzZ', E)
    m.q = m.q[:32]; m = kit.model('ruin_ducts', 32); r = random.Random(391)   # what ran under the ceilings
    A = Place((0, .3, 0), .3, .1, .15); box(m, -2.4, 0, -.35, .5, .5, .35, 'metal', 'galv', 'xYyzZ', A); box(m, .5, -.35, -.35, 2.3, .12, .35, 'metal', 'galv', 'XYzZ', Place((0, .35, .1), .75, .05, -.12)); [m.beam(Place((0, .5, 0), .3)(-1.9 + 1.2 * k, .22, -.37), Place((0, .5, 0), .3)(-1.9 + 1.2 * k, .22, .37), .07, 'metal', 'zinc', faces=2) for k in range(2)]
    for k, (c, w) in enumerate((('red', .11), ('galv', .16), ('lead', .09))): a = np.array((-2.3 + .4 * k, .2 + .25 * k, 1.0 - .8 * k)); b = a + (2.1, r.uniform(.1, .5), r.uniform(-.4, .4)); m.beam(a, b, w, 'plate', c, faces=3); m.beam(b, b + (r.uniform(.6, 1.6), r.uniform(-.6, .2), r.uniform(-1.2, 1.2)), w, 'plate', c, faces=3)
    m.quad([(-.4, .32, 1.5), (.9, .30, 1.7), (1.1, .5, .9), (-.2, .55, .7)], 'plaster', 'insul')
def houses():
    m = kit.model('ruin_roof', 32); r = random.Random(395); F = Place((0, .15, 0), 0, .36, .05)   # half a roof that has come down in one piece, 6 x 4 m, its rafters out of the broken end
    P = outline(r, 6.2, 4.2, 8, .25, .85); slab(m, P, .16, F, top=('shingle', TINT), side=('timber', 'plywood'), under=('timber', 'plywood')); [m.beam(F(x, -.08, 2.0), F(x + r.uniform(-.15, .15), -.08, -2.2 - r.uniform(.1, .8)), .15, 'timber', 'plywood', faces=3) for x in (-2.4, -1.2, 0, 1.2, 2.4)]
    m = kit.model('ruin_chimney', 8); m.box(-.5, -.5, -.4, .5, 3.1, .4, 'brick', 'brick', 'xXzZ'); m.box(-.42, 3.1, -.36, .30, 3.7, .30, 'brick', 'brick', 'xXZY')   # it always outlives the house
    m = kit.model('ruin_timber', 32); r = random.Random(397)   # studs, boards and a window that nobody will clean again
    for k in range(6): a = r.uniform(0, math.pi); c = np.array((r.uniform(-1, 1), .15 + .13 * k, r.uniform(-1, 1))); d = np.array((math.cos(a), r.uniform(-.12, .28), math.sin(a))) * r.uniform(1.2, 2.4); m.beam(c - d, c + d, .11, 'timber', ('plywood', 'wood')[k % 2], faces=3)
    for k in range(2): B = Place((r.uniform(-1, 1), .5 + .2 * k, r.uniform(-1, 1)), r.uniform(0, 3), .3 - .5 * k, r.uniform(-.25, .25)); box(m, -1.5, 0, -.6, 1.4, .07, .6, 'siding', WALL, 'xXYyZz', B)
    m.q = m.q[:32]
def tears():
    """The open side of a cell when its neighbour is gone, 7.5 m wide and 7.4 m high, z = 0 is the plane of the tear, outside is +z (kit.py has the plain one, torn_*). tear_edge: the ends of its two floors; tear_n: what hangs, leans and slips there."""
    for i in range(3):
        r = random.Random(410 + i * 3); m = kit.model(f'tear_edge_{i}', 32, ground=False); brick = i == 2
        for y in (0, 3.7):
            X = [-3.75, -2.5 + r.uniform(-.5, .4), -1.0 + r.uniform(-.5, .5), .7 + r.uniform(-.6, .5), 2.3 + r.uniform(-.5, .5), 3.75]; big = r.randrange(1, 5); D = [r.uniform(-.25, .35) + (r.uniform(.7, 1.3) if k == big else 0) for k in range(6)]; S = [-.10 * max(d, 0) - r.uniform(0, .12) for d in D]; t = .16 if brick else .30
            for k in range(5):
                a, b = (X[k], D[k], y + S[k]), (X[k + 1], D[k + 1], y + S[k + 1]); m.quad([(a[0], a[2] + t, a[1]), (b[0], b[2] + t, b[1]), (b[0], y + t, -.6), (a[0], y + t, -.6)], *RAW, n=(0, 1, 0)); m.quad([(a[0], a[2], a[1]), (b[0], b[2], b[1]), (b[0], b[2] + t, b[1]), (a[0], a[2] + t, a[1])], *(RAW if not brick else ('timber', 'plywood')), n=(-(b[1] - a[1]), 0, b[0] - a[0]))
                m.quad([(a[0], y, -.6), (b[0], y, -.6), (b[0], b[2], b[1]), (a[0], a[2], a[1])], *(RAW if not brick else ('timber', 'wood')), n=(0, -1, 0))
    r = random.Random(431); m = kit.model('tear_0', 32, ground=False)   # the outer half of a floor hangs on its bars, what stood on it is about to leave
    H = Place((-.7, 3.75, .05), .10, 1.02, .07); at = Place(H(0, 0, 1.3), .10, 1.02, .07); P = outline(r, 4.3, 2.7, 8, .30, .8); slab(m, P, .26, at, top=('plaster', 'cloth'), edges=(0, 1, 2, 3, 4, 7)); bars(m, r, [(-1.9, -1.2), (1.9, -1.2), (1.9, -1.25), (-1.9, -1.25)], at, .13, 2, .8)
    box(m, -.5, .26, -.35, .45, 1.55, .15, 'metal', 'lead', 'xXYZ', Place(H(1.1, 0, .75), .25, .80)); m.quad([H(-1.7, .29, -.5), H(-.3, .29, -.5), H(-.25, .31, 1.9), H(-1.6, .31, 2.2)][::-1], 'plaster', TINT, n=H.n(0, 1, 0))
    m = kit.model('tear_1', 32, ground=False)   # what ran under the ceiling
    A = Place((-1.0, 3.05, -.45), .06, .0, .20); box(m, -2.6, -.22, -.32, 2.3, .22, .32, 'metal', 'galv', 'xXyYZ', A); m.beam(A(1.2, .2, 0), (.6, 3.7, -.5), .035, 'steel', 'dark', faces=2)
    for x, y, z, p, w in ((2.4, 6.35, .05, .9, .3), (1.0, 6.75, -.25, .35, -.2), (-2.3, 6.1, .15, 1.25, .1)): T = Place((x, y, z), w, p, .15); box(m, -.6, -.02, -.3, .6, .03, .3, 'plaster', 'white', 'yYZ', T); m.beam(T(-.5, .02, -.25), (x - .45, 7.1, z - .35), .03, 'steel', 'dark', faces=1)
    m.beam((3.1, 7.1, -.2), (3.05, 4.4, .05), .10, 'plate', 'rust', faces=3); m.beam((3.05, 4.4, .05), (2.6, 3.0, .75), .10, 'plate', 'rust', faces=3); m.beam((-.4, 7.1, -.1), (-.25, 4.9, .3), .04, 'steel', 'dark', faces=2); m.box(-.55, 4.70, .1, .25, 4.90, .5, 'metal', 'white', 'xyYZ', turn=.5, tilt=.4)
    m = kit.model('tear_2', 32, ground=False)   # somebody lived here: a partition that ends in the air, curtains, a table at the edge
    for (x, y, h, d, c, k) in ((.9, 4.0, 2.7, .95, 'white', 1), (-1.5, .3, 2.4, .7, 'sand', -1)): e = d * .45; m.quad([(x + .07, y, d), (x + .07, y, -.6), (x + .07, y + h, -.6), (x + .07, y + h * .72, e)], 'plaster', c, n=(1, 0, 0)); m.quad([(x - .07, y, -.6), (x - .07, y, d), (x - .07, y + h * .72, e), (x - .07, y + h, -.6)], 'plaster', c, n=(-1, 0, 0)); m.quad([(x - .07, y, d), (x + .07, y, d), (x + .07, y + h * .72, e), (x - .07, y + h * .72, e)], *RAW, n=(0, .4, 1)); m.quad([(x - .07, y + h * .72, e), (x + .07, y + h * .72, e), (x + .07, y + h, -.6), (x - .07, y + h, -.6)], *RAW, n=(0, 1, .4))
    for x0, y, c in ((-3.2, 6.9, TINT), (2.0, 3.35, 'cloth')):
        for k in range(3): z = lambda j: (.12, .42, .10, .34)[j]; a, b = x0 + .34 * k, x0 + .34 * (k + 1); q = [(a + .1, y - 2.4 - .25 * (k % 2), z(k) + .45), (b + .1, y - 2.4 - .25 * ((k + 1) % 2), z(k + 1) + .45), (b, y, z(k + 1) - .2), (a, y, z(k) - .2)]; m.quad(q, 'plaster', c); m.quad(q[::-1], 'plaster', c)
    D = Place((2.35, 4.02, .25), -.5, .10, 0); box(m, -.75, .68, -.4, .75, .73, .4, 'timber', 'wood', 'xYZ', D); box(m, -.7, 0, -.35, -.64, .68, .35, 'timber', 'wood', 'xZ', D); box(m, .64, 0, -.35, .7, .68, .35, 'timber', 'wood', 'xZ', D); m.q = m.q[:32]
    m = kit.model('tear_3', 32, ground=False)   # a beam that has lost its end, and the column it stood on
    joist(m, (-3.5, 3.5, -.5), (1.5, 2.35, 1.9), .46, .30, 'rust', .15); C = Place((2.2, 3.95, .1), .3, .22, -.10); w = .25; box(m, -w, 0, -w, w, 1.9, w, 'concrete', 'concrete', 'xXzZ', C); m.quad([C(-w, 1.9, w), C(w, 1.9, w), C(w * .4, 2.35, -w), C(-w, 2.2, -w)], *RAW, n=C.n(0, 1, 0)); m.quad([C(w, 1.9, w), C(w, 1.9, -w), C(w * .4, 2.35, -w), C(w, 1.9, w)], *RAW, n=C.n(1, .3, 0)); r = random.Random(437)
    for k in range(3): p = C((-.17, .17, .12)[k], 1.9, (.17, .12, -.15)[k]); q = p + (r.uniform(-.15, .2), .55, r.uniform(0, .3)); m.beam(p, q, .045, 'steel', 'rebar', faces=2); m.beam(q, q + (r.uniform(-.2, .5), r.uniform(-.5, .3), r.uniform(.1, .6)), .045, 'steel', 'rebar', faces=2)
    for x, y, z, k in ((-2.4, 4.05, .1, .55), (-1.2, .42, .15, .75)): E = Place((x, y, z), r.uniform(0, 3), r.uniform(-.3, .3), r.uniform(-.3, .3)); box(m, -k, -.25, -k * .7, k, .3, k * .7, *RAW, 'xXYzZ' if k > .6 else 'XYzZ', E)
    m.q = m.q[:32]; r = random.Random(441); m = kit.model('tear_4', 32, ground=False)   # an old house: joists, boards, a chimney breast with a fireplace on every floor
    for k in range(6): x = -3.4 + 1.02 * k + r.uniform(-.1, .1); y = (3.62, 3.62, -.02)[k % 3]; l = r.uniform(.3, 1.7); m.beam((x, y, -.4), (x + r.uniform(-.12, .12), y - .16 * l * l, l), .17, 'timber', ('wood', 'plywood')[k % 2], faces=3)
    for k in range(3): x = -3.0 + 1.05 * k; m.quad([(x, 3.78, -.4), (x + 1.0, 3.78, -.4), (x + 1.0 - .1 * k, 3.45 - .12 * k, 1.0 + .25 * k), (x + .1, 3.55 - .1 * k, .8 + .3 * k)][::-1], 'timber', 'wood', n=(0, 1, .2))
    for y in (.3, 4.0): m.box(1.7, y, -.5, 3.2, y + 3.0, .16, 'brick', 'brick', 'xXZ'); m.quad([(2.05, y, .17), (2.85, y, .17), (2.85, y + .95, .17), (2.05, y + .95, .17)], 'plaster', 'char')
    m.q = m.q[:32]
    r = random.Random(451); m = kit.model('tear_under', 32, ground=False)   # the underside of a floor that has lost what carried it, 7.5 x 7.5 m around its middle, y = 0: lumps on bars
    for x, z, k, h in ((-2.3, 1.6, .55, .9), (1.4, 2.7, .42, 1.5), (.4, -1.9, .62, .6)): E = Place((x, -h, z), r.uniform(0, 3), r.uniform(-.5, .5), r.uniform(-.5, .5)); box(m, -k, -.2, -k * .7, k, .22, k * .7, *RAW, 'xXyzZ', E); [m.beam((x + d, .1, z + d * .5), E(d * .8, .1, -d * .4), .045, 'steel', 'rebar', faces=2) for d in (-.3, .28)]
    for k in range(2): a = np.array((2.6 - 5.4 * k, .1, -1.2 + 2.1 * k)); b = a + (r.uniform(-.3, .3), -.9, r.uniform(-.2, .3)); m.beam(a, b, .05, 'steel', 'rebar', faces=1); m.beam(b, b + (r.uniform(-.5, .5), -.35, r.uniform(-.4, .4)), .05, 'steel', 'rebar', faces=1)
plates(); blocks(); floors(); stumps(); walls(); glassfront(); core(); steel(); panel(); things(); houses(); tears(); crumbs()

if __name__ == '__main__':
    P, N, U, Q, O, index = [], [], [], [], [], {}
    for m in kit.MODELS[KIT:]:
        ao = kit.occlude(m); n = -(-len(m.q) // m.cls) * m.cls; index['k:' + m.name] = [len(Q), n // m.cls, m.cls]; assert len(m.q) <= m.cls, (m.name, len(m.q))
        for i, (p, nn, mat, tint, uv, lum) in enumerate(m.q): P.append(p); N.append(nn); U.append(np.zeros((4, 2)) if uv is None else np.array(uv)); Q.append((mat, tint, int(min(lum, 1.98) * 64 + .5), 0 if uv is None else 1)); O.append(ao[i * 4:i * 4 + 4])
        for _ in range(n - len(m.q)): P.append(np.zeros((4, 3))); N.append(np.zeros((4, 3))); U.append(np.zeros((4, 2))); Q.append((0, 0, 0, 0)); O.append(np.zeros(4))
    P, N, U, O = (np.concatenate([np.asarray(a, np.float64) for a in x]) for x in (P, N, U, O)); Q = np.array(Q, np.uint8); head = json.dumps(dict(n=len(Q), index=index, palette={}, cut=[m.name for m in kit.MODELS[KIT:] if m.cut]), separators=(',', ':')).encode(); head += b' ' * (-len(head) % 4)
    body = b''.join([struct.pack('<I', len(head)), head, *[((P[:, i] * 50).round() * 12).astype('<i2').tobytes() for i in range(3)], *[(U[:, i] * 500).round().astype('<i2').tobytes() for i in range(2)], *[((N[:, i] * 21).round() * 6).astype('i1').tobytes() for i in range(3)], ((np.clip(O, 0, 1) * 17).round() * 15).astype('u1').tobytes(), *[Q[:, i].tobytes() for i in range(4)]])
    out = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/assets/build/ruin.bin')); z = gzip.compress(body, 9, mtime=0); open(out, 'wb').write(z); print(len(index), 'models', len(Q), 'quads', len(z), 'bytes'); print({m.name: len(m.q) for m in kit.MODELS[KIT:]})
