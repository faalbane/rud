"""Parts of everything that is not a house: tanks, columns, cranes, ships, stands, decks, bridges, towers, domes, silos, aircraft. Read by kit.py, same rules. T = the colour the structure brings along.
Three families are bent in the vertex shader (glsl.ts): 'hull_*' (a cell of a ship), 'vault_*' (a strip of a barrel roof), 'cool_*' (a sector of a cooling tower)."""
T = TINT; sin, cos, tau, pi = math.sin, math.cos, math.tau, math.pi
def ring(m, r0, r1, y, n, mat, col, up=1, a0=0.0, a1=tau, y1=None, c=(0, 0)):
    for i in range(n):
        p, q = a0 + (a1 - a0) * i / n, a0 + (a1 - a0) * (i + 1) / n; z = y if y1 is None else y1; P = [(c[0] + r0 * sin(p), y, c[1] + r0 * cos(p)), (c[0] + r1 * sin(p), z, c[1] + r1 * cos(p)), (c[0] + r1 * sin(q), z, c[1] + r1 * cos(q)), (c[0] + r0 * sin(q), y, c[1] + r0 * cos(q))]; m.quad(P if up > 0 else P[::-1], mat, col)
def lathe(m, prof, n, mat, col, a0=0.0, a1=tau, c=(0, 0)):
    """Surface of revolution, prof = (radius, height) from the bottom up."""
    k = len(prof) - 1
    def f(u, v): i = min(int(v * k + 1e-6), k); r, y = prof[i]; a = a0 + (a1 - a0) * u; return (c[0] + r * sin(a), y, c[1] + r * cos(a))
    m.grid(f, n, k, mat, col, uv=lambda u, v: ((a1 - a0) * u * max(p[0] for p in prof), prof[min(int(v * k + 1e-6), k)][1])); return m
def rail(m, pts, h, col='galv'):
    for a, b in zip(pts, pts[1:]): m.quad([a, b, (b[0], b[1] + h, b[2]), (a[0], a[1] + h, a[2])], 'net', col)
flat = lambda name, cls=32, **k: model(name, cls, ground=False, ao=False, **k)

# ── tanks (1 m across and high), stairs and pipes drawn for one of 20 x 15 m ────────────────────────
m = flat('tank_shell')   # five courses of plates, no two of the same shade, the lowest one stained
for j in range(5):
    for i in range(32):
        a, b = tau * i / 32, tau * (i + 1) / 32; k = .5 + (.0012 if j % 2 else 0); shade = (.80 if j == 0 else .97) + .10 * (random.Random(((i + 2 * j) // 4) * 7 + j * 131).random() - .5) + (.0 if j else .05 * sin(i * 2.3)); N_ = [(sin(a), 0, cos(a)), (sin(b), 0, cos(b)), (sin(b), 0, cos(b)), (sin(a), 0, cos(a))]
        m.quad([(k * sin(a), j / 5, k * cos(a)), (k * sin(b), j / 5, k * cos(b)), (k * sin(b), (j + 1) / 5, k * cos(b)), (k * sin(a), (j + 1) / 5, k * cos(a))], 'plate', T, ns=N_, lum=shade)
m = flat('tank_ring'); m.tube((0, .62, 0), .512, .012, 32, 'steel', T)
m = flat('tank_top'); ring(m, .5, 0, 1, 16, 'plate', T, up=-1, y1=1.05); m.tube((0, .975, 0), .508, .03, 16, 'steel', T)
m = flat('tank_stair'); A = [.3 + k * .125 for k in range(11)]; H_ = [15 * k / 10 for k in range(11)]
for k in range(10): a, b, y, z = A[k], A[k + 1], H_[k], H_[k + 1]; i, o = 10.02, 10.95; m.quad([(i * sin(a), y, i * cos(a)), (o * sin(a), y, o * cos(a)), (o * sin(b), z, o * cos(b)), (i * sin(b), z, i * cos(b))], 'net', 'galv'); m.quad([(o * sin(a), y - .25, o * cos(a)), (o * sin(b), z - .25, o * cos(b)), (o * sin(b), z + .02, o * cos(b)), (o * sin(a), y + .02, o * cos(a))], 'steel', 'galv'); m.quad([(o * sin(a), y, o * cos(a)), (o * sin(b), z, o * cos(b)), (o * sin(b), z + 1, o * cos(b)), (o * sin(a), y + 1, o * cos(a))], 'net', 'galv')
m = flat('tank_rail'); rail(m, [(9.9 * sin(k * tau / 32), 15.1, 9.9 * cos(k * tau / 32)) for k in range(33)], 1.05)
m = model('tank_pipes', 32); m.beam((-1.2, .7, 9.9), (-1.2, .7, 13.2), .55, 'steel', T); m.beam((.6, .5, 9.9), (.6, .5, 13.2), .4, 'steel', 'rust'); m.beam((-4, .7, 13.0), (4, .7, 13.0), .5, 'steel', T); m.box(-1.6, .35, 11.2, -.8, 1.35, 11.6, 'steel', 'blue', 'xXYzZ'); m.box(.3, .2, 11.2, .9, 1.0, 11.6, 'steel', 'red', 'xXYzZ'); [m.box(x, 0, 12.8, x + .3, .5, 13.2, 'concrete', 'concrete', 'xXZ') for x in (-3.4, 0, 3.1)]
# spheres on legs
for t in ('plate', 'timber', 'metal'): flat(f'sphere_{t}').grid(lambda u, v: (.5 * sin(u * tau) * sin(v * pi), -.5 * cos(v * pi), .5 * cos(u * tau) * sin(v * pi)), 16, 8, t, T, uv=lambda u, v: (u * pi, v * pi / 2))
m = flat('sphere_legs'); L = [(.49 * sin(k * tau / 8), .49 * cos(k * tau / 8)) for k in range(9)]; [m.beam((x, 0, z), (x, .56, z), .035, 'steel', 'white', faces=3) for x, z in L[:8]]; [m.beam((L[k][0], .05, L[k][1]), (L[k + 1][0], .5, L[k + 1][1]), .01, 'steel', 'steel', faces=1) for k in range(8)]
# columns of a refinery, 6 x 8 x 6 per cell
m = flat('col_seg'); m.tube((0, 0, 0), 1.7, 8, 16, 'plate', T); m.tube((0, 7.55, 0), 1.86, .22, 8, 'steel', 'galv'); m.beam((2.05, 0, .4), (2.05, 8, .4), .36, 'steel', T); m.beam((.5, 0, -2.0), (.5, 8, -2.0), .24, 'steel', 'yellow')
m = flat('col_deck'); ring(m, 1.75, 2.85, 5.6, 8, 'net', 'galv', a0=.2, a1=4.6); rail(m, [(2.85 * sin(.2 + k * .55), 5.6, 2.85 * cos(.2 + k * .55)) for k in range(9)], 1.05, 'yellow'); [m.beam((x, 0, 2.05), (x, 8, 2.05), .06, 'steel', 'yellow', faces=2) for x in (-1.35, -.85)]; m.quad([(-1.35, 0, 2.06), (-.85, 0, 2.06), (-.85, 8, 2.06), (-1.35, 8, 2.06)], 'net', 'yellow'); m.quad([(-1.5, 0, 2.7), (-.7, 0, 2.7), (-.7, 5.4, 2.7), (-1.5, 5.4, 2.7)], 'net', 'yellow')
m = flat('col_top'); lathe(m, [(1.7, 8), (1.45, 8.7), (0.02, 9.2)], 8, 'plate', T); P = [(0, 9.1, 0), (0, 10.4, 0), (1.2, 11.0, .2), (2.1, 10.2, .4), (2.05, 7.9, .4)]; [m.beam(a, b, .42, 'steel', T, faces=4) for a, b in zip(P, P[1:])]

# ── gantry crane, 7 x 56 x 18 m, water towards +z. Paint = T ────────────────────────────────────────
m = flat('gc_leg', cut=True); [m.beam((x, 0, 0), (x, 8, 0), 1.0, 'plate', T) for x in (-2.9, 2.9)]; m.beam((-2.9, .4, 0), (2.9, 7.6, 0), .34, 'steel', T); m.beam((2.9, .4, 0), (-2.9, 7.6, 0), .34, 'steel', T); m.beam((-2.9, 7.7, 0), (2.9, 7.7, 0), .7, 'steel', T); m.box(3.4, 0, -.3, 3.45, 8, .3, 'net', 'yellow', 'xX')
m = model('gc_foot', 32); [m.box(x - 1.5, .55, -.7, x + 1.5, 1.5, .7, 'steel', T, 'xXYzZ') for x in (-2.9, 2.9)]; [m.box(x + d - .42, .05, -.35, x + d + .42, .85, .35, 'steel', 'dark', 'xXzZ') for x in (-2.9, 2.9) for d in (-.9, .9)]
m = flat('gc_portal'); [m.beam((x, 7.2, -9), (x, 7.2, 0), 1.3, 'plate', T) for x in (-2.9, 2.9)]; [m.beam((x, 1.0, -7.5), (x, 6.6, -2.0), .4, 'steel', T) for x in (-2.9, 2.9)]; m.beam((-2.9, 7.2, -.4), (2.9, 7.2, -.4), .7, 'steel', T); m.box(-3.6, 7.9, -8.6, -2.4, 7.95, 0, 'net', 'yellow', 'yY')
m = flat('gc_boom'); [m.beam((x, 0, 0), (x, 0, 40), 1.1, 'plate', T, .7) for x in (-2.0, 2.0)]; [m.beam((-2.0, .3, z), (2.0, .3, z), .3, 'steel', T, faces=3) for z in (1, 9, 17, 25, 33)]; [m.beam((-2 if k % 2 else 2, .35, 1 + 8 * k), (2 if k % 2 else -2, .35, 9 + 8 * k), .2, 'steel', T, faces=2) for k in range(4)]; m.box(-2.4, -.4, 39.6, 2.4, .7, 40.2, 'steel', 'yellow', 'Z')
m = flat('gc_back'); [m.beam((x, 0, -20), (x, 0, 0), 1.1, 'plate', T) for x in (-2.0, 2.0)]; m.box(-3.0, .6, -18, 3.0, 4.4, -7, 'corrugated', 'white'); m.box(-3.1, 4.4, -18.1, 3.1, 4.6, -6.9, 'metal', T); [m.box(3.0, 2.0, z, 3.04, 3.3, z + 1.6, 'louvre', 'galv', 'X') for z in (-16.5, -13, -9.5)]; m.box(-2.4, -1.2, -20.5, 2.4, .8, -18.4, 'concrete', 'concrete')
m = flat('gc_apex'); [m.beam((x, 0, 7.5), (x * .7, 9.5, 1.5), .8, 'steel', T) for x in (-2.9, 2.9)]; [m.beam((x * .7, 9.4, 1.5), (x * .7, -7.4, 21), .22, 'steel', T, faces=2) for x in (-2.9, 2.9)]; [m.beam((x * .7, 9.4, 1.5), (x * .7, -7.4, 36), .22, 'steel', T, faces=2) for x in (-2.9, 2.9)]; [m.beam((x * .7, 9.4, 1.5), (x * .7, -7.4, -17), .26, 'steel', T, faces=2) for x in (-2.9, 2.9)]; [m.beam((x, 0, -7.5), (x * .7, 9.0, 1.2), .5, 'steel', T, faces=4) for x in (-2.9, 2.9)]
m = flat('gc_trolley'); m.box(-2.6, -.6, -2, 2.6, .1, 2, 'steel', 'yellow', 'xXYyzZ'); [m.beam((x, -.6, z), (x * .8, -13, z), .06, 'steel', 'dark', faces=2) for x in (-1.6, 1.6) for z in (-1, 1)]; m.box(-1.3, -13.5, -3.1, 1.3, -13, 3.1, 'steel', 'yellow'); m.box(1.4, -3.2, -4.4, 3.2, -.8, -2.2, 'glass', 'glassy', 'xXzZ'); m.box(1.3, -.8, -4.5, 3.3, -.6, -2.1, 'metal', 'white', 'xXYzZ'); m.box(1.3, -3.4, -4.5, 3.3, -3.2, -2.1, 'metal', 'white', 'xXy')

# ── containers, 2.44 x 2.6 x 12.2: what turns a corrugated box into one ─────────────────────────────
m = flat('cont_detail'); [m.box(x - .08, 0, z - .09, x + .08, 2.6, z + .09, 'metal', T, 'xXzZ'[0 if x < 0 else 1] + ('z' if z < 0 else 'Z')) for x in (-1.16, 1.16) for z in (-6.03, 6.03)]; [m.box(x - .05, y, -6.1, x + .05, y + .16, 6.1, 'metal', T, 'x' if x < 0 else 'X') for x in (-1.2, 1.2) for y in (0, 2.46)]; [m.box(-1.22, y, z - .04, 1.22, y + .16, z + .04, 'metal', T, 'z' if z < 0 else 'Z') for z in (-6.09, 6.09) for y in (0, 2.46)]; [m.box(x - .02, .15, 6.1, x + .02, 2.45, 6.17, 'steel', 'galv', 'xXZ') for x in (-.85, -.35, .35, .85)]; [m.box(x, 1.05, 6.12, x + .4, 1.11, 6.2, 'steel', 'galv', 'Z') for x in (-.8, .4)]; m.box(-.02, .16, 6.09, .02, 2.45, 6.12, 'void', 'black', 'Z'); m.box(.55, 1.7, 6.11, 1.0, 2.2, 6.12, 'plaster', 'white', 'Z')

# ── ships: one cell is 1 x 1 x 1, bent by the shader. Bow towards -x ────────────────────────────────
G4 = [(-.5 + k * .25, -.25 + k * .25) for k in range(4)]
def hull(name, zs, bands, back=False):
    m = flat(name, 8)
    for y0, y1, mat, col in bands:
        for a, b in G4: q = [(a, y0, zs), (b, y0, zs), (b, y1, zs), (a, y1, zs)]; uv = [(a, y0), (b, y0), (b, y1), (a, y1)]; f = (zs > 0) != back; m.quad(q if f else q[::-1], mat, col, uv=uv if f else uv[::-1])
for n, z in (('l', -.5), ('r', .5)): hull(f'hull_low_{n}', z, ((0, .16, 'plate', 'rust'), (.16, 1, 'plate', T))); hull(f'hull_up_{n}', z, ((0, 1, 'plate', T),)); hull(f'hull_in_{n}', z * .97, ((0, 1, 'plate', 'rust'),), back=True)
for n, mt, c in (('steel', 'plate', T), ('wood', 'timber', T), ('road', 'asphalt', T)): m = flat(f'hull_deck_{n}', 8); [m.quad([(a, 1, .5), (b, 1, .5), (b, 1, -.5), (a, 1, -.5)], mt, c, uv=[(a, 0), (b, 0), (b, 1), (a, 1)]) for a, b in G4]; [m.quad([(a, .97, -.5), (b, .97, -.5), (b, .97, .5), (a, .97, .5)], 'plate', 'rust', uv=[(a, 0), (b, 0), (b, 1), (a, 1)]) for a, b in G4]
m = flat('hull_floor', 8); [m.quad([(a, 0, -.5), (b, 0, -.5), (b, 0, .5), (a, 0, .5)], 'plate', T, uv=[(a, 0), (b, 0), (b, 1), (a, 1)]) for a, b in G4]
m = flat('hull_stern', 8); m.quad([(.5, 0, .5), (.5, 0, -.5), (.5, 1, -.5), (.5, 1, .5)], 'plate', T, uv=[(0, 0), (1, 0), (1, 1), (0, 1)]); m.quad([(-.5, 0, -.5), (-.5, 0, .5), (-.5, 1, .5), (-.5, 1, -.5)], 'plate', T, uv=[(0, 0), (1, 0), (1, 1), (0, 1)])
for n, z in (('l', -.5), ('r', .5)):
    m = flat(f'hull_rail_{n}', 8); [m.quad([(a, 0, z * .985), (b, 0, z * .985), (b, 1, z * .985), (a, 1, z * .985)], 'net', T) for a, b in G4]
    m = flat(f'hull_bulwark_{n}', 8); [m.quad(q, 'plate', c) for a, b in G4 for q, c in (([(a, 0, z), (b, 0, z), (b, 1, z), (a, 1, z)][::1 if z > 0 else -1], T), ([(a, 0, z * .97), (b, 0, z * .97), (b, 1, z * .97), (a, 1, z * .97)][::-1 if z > 0 else 1], 'zinc'))]
# deck houses: one outer face of a cell (x across -0.5..0.5, y 0..1, face at z = 0), then what stands on top
m = flat('sup_wall', 32); m.quad([(-.5, 0, 0), (.5, 0, 0), (.5, 1, 0), (-.5, 1, 0)], 'plate', T); [m.box(-.44 + k * .24, y, 0, -.44 + k * .24 + .13, y + .15, .02, 'glass', 'glassy', 'Z') for k in range(4) for y in (.24, .70)]; m.box(-.5, .475, 0, .5, .505, .16, 'steel', T, 'yYZ'); m.box(-.5, .97, 0, .5, 1.0, .16, 'steel', T, 'yYZ'); m.box(-.5, 0, 0, .5, .03, .05, 'steel', T, 'YZ')
m = flat('sup_plain', 8); m.quad([(-.5, 0, 0), (.5, 0, 0), (.5, 1, -.10), (-.5, 1, -.10)], 'plate', T); m.box(-.32, .06, -.01, -.16, .46, .012, 'steel', 'dark', 'Z'); m.box(.12, .50, -.05, .34, .64, -.03, 'louvre', T, 'Z')
m = flat('sup_bridge', 8); m.quad([(-.5, 0, 0), (.5, 0, 0), (.5, .42, 0), (-.5, .42, 0)], 'plate', T); m.quad([(-.5, .42, 0), (.5, .42, 0), (.5, .80, .10), (-.5, .80, .10)], 'glass', 'glassy'); m.quad([(-.5, .80, .10), (.5, .80, .10), (.5, 1, .06), (-.5, 1, .06)], 'plate', T); [m.beam((x, .42, .01), (x, .80, .11), .012, 'metal', T, faces=1) for x in (-.25, 0, .25)]
flat('sup_roof', 8).box(-.5, .96, -.5, .5, 1, .5, 'plate', T, 'yY')
m = flat('funnel', 32); m.grid(lambda u, v: ((2.6 - .3 * v) * sin(u * tau), 7.5 * v, (1.5 - .2 * v) * cos(u * tau)), 12, 1, 'plate', T); ring(m, 0, 2.3, 7.4, 6, 'void', 'black'); m.grid(lambda u, v: (2.62 * sin(u * tau), 4.6 + 1.3 * v, 1.52 * cos(u * tau)), 12, 1, 'plate', 'white')
m = flat('shipmast', 32); [m.beam((x, 0, z), (0, 9, 0), .22, 'steel', T, .12, faces=4) for x, z in ((-1.1, -1.1), (-1.1, 1.1), (1.2, 0))]; m.beam((-.1, 6.4, -1.9), (-.1, 6.4, 1.9), .16, 'steel', T); m.box(-.25, 7.6, -1.6, .05, 8.0, 1.6, 'metal', 'white'); m.box(-.7, 4.2, -.9, .7, 4.35, .9, 'steel', T); m.beam((0, 9, 0), (0, 12.5, 0), .07, 'steel', 'white', faces=2)
m = flat('radome', 32); m.grid(lambda u, v: (1.1 * sin(u * tau) * sin(v * pi), 1.7 - 1.1 * cos(v * pi), 1.1 * cos(u * tau) * sin(v * pi)), 8, 4, 'plaster', 'white')
m = flat('lifeboat', 32); m.grid(lambda u, v: (-3.2 + 6.4 * u, 1.35 - 1.15 * cos(v * pi * 1.0) * (1 - (2 * u - 1) ** 4), 1.15 * sin(v * pi) * (1 - .9 * (2 * u - 1) ** 4)), 6, 3, 'plaster', 'orange'); m.box(-3.4, .1, -.4, -3.1, 3.2, 0, 'steel', 'white', 'xXzZ'); m.box(3.1, .1, -.4, 3.4, 3.2, 0, 'steel', 'white', 'xXzZ'); m.box(-3.4, 2.9, -.3, 3.4, 3.15, .2, 'steel', 'white', 'YyZ')
m = flat('navygun', 32); m.box(-1.3, 0, -1.2, 1.5, 1.9, 1.2, 'plate', T, 'xXYzZ', tilt=.0); m.beam((-1.2, 1.2, 0), (-5.6, 1.9, 0), .26, 'steel', T, .18); m.tube((0, -.1, 0), 2.1, .25, 12, 'plate', T, cap=('plate', T))
m = flat('winch', 32); m.box(-1.6, 0, -.9, 1.6, .25, .9, 'steel', 'dark', 'xXYzZ'); m.tube((-1.0, .85, 0), .55, 2.0, 8, 'steel', 'yellow', axis='x'); m.box(-1.25, .1, -.5, -1.0, 1.5, .5, 'steel', T); m.box(1.0, .1, -.5, 1.25, 1.5, .5, 'steel', T)
m = model('deckcrane', 32, ground=True, ao=False); m.tube((0, 0, 0), .9, 8, 8, 'plate', T); m.box(-1.4, 8, -1.3, 1.4, 10.4, 1.3, 'plate', T); [m.beam((0, 9.6, z), (13, 12.4, z * .4), .45, 'steel', T, .3) for z in (-.8, .8)]; m.beam((13, 12.3, 0), (13, 6, 0), .06, 'steel', 'dark', faces=2); m.box(12.6, 5.2, -.4, 13.4, 6, .4, 'steel', 'yellow', 'xXyzZ')

# ── stands of a stadium: a segment is 17.8 x 21.6 x 16 m, -z = the pitch; wider at the back so that the ring closes ──
W_ = lambda x, z: x * (1.02 + z * .0125)
def stand(name, quads, cls=32, **k):
    m = model(name, cls, ground=False, ao=False, **k)
    for f, mat, col in quads: m.quad([(W_(x, z), y, z) for x, y, z in f], mat, col)
    return m
run_ = lambda y0, z0, y1, z1: [(S0, y0, z0), (S1, y0, z0), (S1, y1, z1), (S0, y1, z1)]
def rows(y0, z0, y1, z1, n):
    out = []
    for k in range(n): a, b = k / n, (k + 1) / n; ya, za, zb = y0 + (y1 - y0) * a, z0 + (z1 - z0) * a, z0 + (z1 - z0) * b; yb = y0 + (y1 - y0) * b; out += [([(S0, ya + .05, za), (S1, ya + .05, za), (S1, ya + .05, zb), (S0, ya + .05, zb)][::-1], 'concrete', 'concrete'), ([(S0 + .55, ya + .42, za + .42), (S1 - .55, ya + .42, za + .42), (S1 - .55, ya + .86, za + .58), (S0 + .55, ya + .86, za + .58)], 'seats', T)]
    return out
P_ = lambda q: q[::-1]
def outer(name, y0, door):
    m = stand(name, [(run_(y0, 7.6, y0 + 7.2, 7.6), 'corrugated' if not door else 'void', T if not door else 'black'), (run_(y0 + 6.5, 8.1, y0 + 7.2, 8.1), 'concrete', 'concrete'), (P_(run_(y0 + 7.2, 7.4, y0 + 7.2, 8.1)), 'concrete', 'concrete')]); [m.box(W_(x, 8) - .45, y0, 7.2, W_(x, 8) + .45, y0 + 7.2, 8.6, 'concrete', 'concrete', 'xXZ') for x in (S0 + .5, S0 + 4.45, S1 - .5)]
    if door: [m.box(W_(x, 8) - 1.4, y0, 7.5, W_(x, 8) + 1.4, y0 + 3.2, 7.7, 'steel', 'zinc', 'Z') for x in (S0 + 2.45, S0 + 6.45)]; [m.box(W_(x, 8) - 1.4, y0 + 3.5, 7.5, W_(x, 8) + 1.4, y0 + 6.2, 7.75, 'glass', 'glassy', 'Z') for x in (S0 + 2.45, S0 + 6.45)]
for h, S0, S1 in (('a', -8.9, 0.0), ('b', 0.0, 8.9)):
    stand(f'st_low_{h}', [(P_(run_(.0, -8, 1.3, -8)), 'concrete', 'white'), (P_(run_(1.3, -8, 6.9, 0)), 'seats', T), (P_(run_(6.9, 0, 9.0, 0)), 'void', 'black'), (run_(.9, 0, 6.8, 0), 'concrete', 'concrete')], 8)
    stand(f'st_low_n_{h}', rows(1.35, -8, 6.95, 0, 12)); stand(f'st_up0_{h}', [(P_(run_(9.8, -.5, 14.4, 3.3)), 'seats', T), (run_(9.0, 0, 14.2, 3.3), 'concrete', 'concrete')], 8); stand(f'st_up1_{h}', [(P_(run_(14.4, 3.3, 19.0, 7.2)), 'seats', T), (P_(run_(19.0, 7.2, 21.2, 7.2)), 'corrugated', 'white'), (run_(14.2, 3.3, 19.0, 7.4), 'concrete', 'concrete')], 8)
    stand(f'st_up0_n_{h}', rows(9.85, -.5, 14.45, 3.3, 8)); stand(f'st_up1_n_{h}', rows(14.45, 3.3, 19.05, 7.2, 8)); stand(f'st_lip_{h}', [(P_(run_(8.5, -.8, 9.8, -.8)), 'ad', 'blue'), (P_(run_(9.8, -.8, 9.8, -.4)), 'concrete', 'concrete'), (run_(8.5, -.8, 8.6, 1.2), 'concrete', 'concrete'), (P_(run_(9.8, -.78, 10.8, -.78)), 'net', 'galv'), (run_(9.8, -.76, 10.8, -.76), 'net', 'galv')], 8)
    outer(f'st_out0_{h}', 0, True); outer(f'st_out1_{h}', 7.2, False); outer(f'st_out2_{h}', 14.4, False)
    stand(f'st_roof_in_{h}', [(P_(run_(21.4, -6.5, 22.3, 0)), 'seam', 'white'), (run_(21.2, -6.5, 21.9, 0), 'corrugated', 'white'), (P_(run_(21.2, -6.5, 21.5, -6.5)), 'metal', 'white')], 8); stand(f'st_roof_out_{h}', [(P_(run_(22.3, 0, 22.9, 8.8)), 'seam', 'white'), (run_(21.9, 0, 22.5, 8.8), 'corrugated', 'white'), (run_(21.4, 8.8, 22.9, 8.8), 'metal', T)], 8)
    m = flat(f'st_truss_{h}'); [m.beam((W_(x, 8), 21.6, 8.2), (W_(x, -6), 21.1, -6.3), .28, 'steel', 'white') for x in (S0 + .15, S0 + 4.45)]; [m.beam((W_(x, 8), 24.6, 7.8), (W_(x, -5), 21.5, -5.0), .2, 'steel', 'white', faces=3) for x in (S0 + .15, S0 + 4.45)]; [m.beam((W_(x, 8), 21, 8.2), (W_(x, 8), 24.7, 7.8), .3, 'steel', 'white', faces=4) for x in (S0 + .15, S0 + 4.45)]
    m = flat(f'st_lights_{h}'); [m.box(W_(S0 + .6 + 1.5 * k, -6) - .5, 21.5, -6.9, W_(S0 + .6 + 1.5 * k, -6) + .5, 22.3, -6.5, 'metal', 'dark', 'xXYy', tilt=-.5) for k in range(6)]; [m.quad([(W_(S0 + .6 + 1.5 * k, -6) + .46, 21.45, -6.85), (W_(S0 + .6 + 1.5 * k, -6) - .46, 21.45, -6.85), (W_(S0 + .6 + 1.5 * k, -6) - .46, 22.15, -7.1), (W_(S0 + .6 + 1.5 * k, -6) + .46, 22.15, -7.1)], 'lamp', 'lampw') for k in range(6)]

# ── road decks: x = 1 cell along, z from 0 (middle) to 1 (edge), y in metres with the road at 3 ─────
m = flat('deck_slab', 8); m.quad([(-.5, 3, 1), (.5, 3, 1), (.5, 3, 0), (-.5, 3, 0)], 'asphalt', T); m.quad([(-.5, 2.55, 0), (.5, 2.55, 0), (.5, 2.35, 1), (-.5, 2.35, 1)], 'concrete', 'concrete'); [m.quad([(x, 2.45, 0), (x, 2.35, 1), (x, 3, 1), (x, 3, 0)][::k], 'broken', 'rubble') for x, k in ((-.5, 1), (.5, -1))]
m = flat('deck_paint', 8); [m.quad([(a, 3.012, b), (c, 3.012, b), (c, 3.012, d), (a, 3.012, d)], 'plaster', k) for a, c, b, d, k in ((-.5, .5, .925, .905, 'white'), (-.44, -.23, .505, .49, 'white'), (.06, .27, .505, .49, 'white'), (-.5, .5, .036, .022, 'yellow'))]; m.quad([(-.5, 3.012, .99), (-.478, 3.012, .99), (-.478, 3.012, 0), (-.5, 3.012, 0)], 'plate', 'steel')
m = flat('deck_barrier', 8); pr = [(-.42, 3.0), (-.36, 3.08), (-.20, 3.34), (-.14, 3.95), (.10, 3.95), (.16, 2.1), (-.1, 2.0)]; [m.quad([(-.5, b, a), (.5, b, a), (.5, d, c), (-.5, d, c)][::-1], 'concrete', 'concrete') for (a, b), (c, d) in zip(pr, pr[1:])]; [m.quad([(x, 2.1, .16), (x, 2.1, -.30), (x, 3.95, -.14), (x, 3.95, .10)][::k], 'concrete', 'concrete') for x, k in ((-.5, -1), (.5, 1))]
m = flat('deck_rail', 8); m.quad([(-.5, 3.95, 0), (.5, 3.95, 0), (.5, 4.75, 0), (-.5, 4.75, 0)], 'net', T); m.box(-.5, 4.72, -.05, .5, 4.82, .05, 'steel', T, 'yYzZ')
m = flat('deck_girder', 8); [m.quad(q, 'plate', T) for a, b in ((.30, .36), (.78, .84)) for q in ([(-.5, 1.0, b), (.5, 1.0, b), (.5, 2.5, b), (-.5, 2.5, b)], [(.5, 1.0, a), (-.5, 1.0, a), (-.5, 2.5, a), (.5, 2.5, a)], [(-.5, 1.0, a), (.5, 1.0, a), (.5, 1.0, b), (-.5, 1.0, b)])]
m = flat('deck_beam', 8); [m.quad(q, 'concrete', 'concrete') for a, b in ((.14, .42), (.62, .90)) for q in ([(-.5, 1.3, b), (.5, 1.3, b), (.5, 2.45, b), (-.5, 2.45, b)], [(.5, 1.3, a), (-.5, 1.3, a), (-.5, 2.45, a), (.5, 2.45, a)], [(-.5, 1.3, a), (.5, 1.3, a), (.5, 1.3, b), (-.5, 1.3, b)])]
m = flat('deck_truss', 32, cut=True); [m.beam((-.5, y, 0), (.5, y, 0), t_, 'steel', T) for y, t_ in ((-3.2, .5), (2.4, .4))]; [(m.quad([(x - .012, -3.2, 0), (x + .012, -3.2, 0), (x + .012, 2.4, 0), (x - .012, 2.4, 0)], 'steel', T), m.quad([(x + (0 if k % 2 else .25) - .014, -3.1, .02), (x + (0 if k % 2 else .25) + .014, -3.1, .02), (x + (.25 if k % 2 else 0) + .014, 2.3, .02), (x + (.25 if k % 2 else 0) - .014, 2.3, .02)], 'steel', T)) for k, x in enumerate((-.5, -.25, 0, .25))]
m = flat('pier_head', 32); pf = [(-1.0, 1.0), (1.0, 1.0), (1.0, .55), (.32, -.9), (-.32, -.9), (-1.0, .55)]
for s_ in (-1, 1): m.quad([(s_ * 1.1, y, z) for z, y in ((pf[5], pf[4], pf[3], pf[2]) if s_ > 0 else (pf[2], pf[3], pf[4], pf[5]))][::-1], 'concrete', 'concrete', n=(s_, 0, 0)); m.quad([(s_ * 1.1, .55, -s_), (s_ * 1.1, .55, s_), (s_ * 1.1, 1, s_), (s_ * 1.1, 1, -s_)][::-1], 'concrete', 'concrete', n=(s_, 0, 0))
[m.quad([(-1.1, a[1], a[0]), (1.1, a[1], a[0]), (1.1, b[1], b[0]), (-1.1, b[1], b[0])][::-1], 'concrete', 'concrete') for a, b in zip(pf[1:], pf[2:] + pf[:1])]
flat('pier_shaft', 32).tube((0, 0, 0), .5, 1, 12, 'concrete', 'concrete'); m = flat('pier_foot', 8); m.box(-1.9, 0, -2.6, 1.9, 1.3, 2.6, 'concrete', 'concrete', 'xXYzZ'); m.box(-1.95, 0, -2.65, 1.95, .5, 2.65, 'concrete', 'green', 'xXz')
# stone towers of bridges, triumphal arches: a slice of an arch in a cell (x -0.5..0.5, y 0..1, z -0.5..0.5)
def arch(name, x0, x1, f, mat='ashlar', col=T, n=5):
    m = flat(name); X = [x0 + (x1 - x0) * k / n for k in range(n + 1)]; u = lambda x: (x - x0) / (x1 - x0) - .5
    for a, b in zip(X, X[1:]): m.quad([(u(a), f(a), .5), (u(b), f(b), .5), (u(b), 1, .5), (u(a), 1, .5)], mat, col); m.quad([(u(b), f(b), -.5), (u(a), f(a), -.5), (u(a), 1, -.5), (u(b), 1, -.5)], mat, col); m.quad([(u(a), f(a), -.5), (u(b), f(b), -.5), (u(b), f(b), .5), (u(a), f(a), .5)], mat, col); m.quad([(u(a), f(a), .5), (u(b), f(b), .5), (u(b), f(b) + .07, .53), (u(a), f(a) + .07, .53)], 'stone', TRIM); m.quad([(u(b), f(b), -.5), (u(a), f(a), -.5), (u(a), f(a) + .07, -.53), (u(b), f(b) + .07, -.53)], 'stone', TRIM)
    m.quad([(-.5, 1, .5), (.5, 1, .5), (.5, 1, -.5), (-.5, 1, -.5)], mat, col)
for k in range(3): arch(f'arch3_{k}', k / 3, (k + 1) / 3, lambda x: .02 + .80 * (1 - (abs(2 * x - 1)) ** 1.6))
for k in range(2): arch(f'arch2_{k}', k / 2, (k + 1) / 2, lambda x: .02 + .86 * math.sqrt(max(1 - (2 * x - 1) ** 2, 0)), n=6)
m = flat('relief_panel', 32); m.box(-.36, .10, 0, .36, .90, .02, 'stone', TRIM, 'Z'); [m.box(x0, y0, 0, x1, y1, .05, 'stone', TRIM, 'xXyYZ') for x0, y0, x1, y1 in ((-.40, .06, .40, .11), (-.40, .89, .40, .94), (-.40, .11, -.35, .89), (.35, .11, .40, .89))]; r_ = random.Random(9); [m.box(x, y, .01, x + w, y + h, .045, 'stone', TRIM, 'Z') for x, y, w, h in ((r_.uniform(-.3, .2), r_.uniform(.15, .65), r_.uniform(.05, .12), r_.uniform(.1, .25)) for _ in range(10))]
# suspension: a length of the main cable (x 0..1, leaning), its hangers
flat('cable_main', 8).tube((0, 0, 0), .5, 1, 8, 'steel', T, axis='x'); flat('hanger', 8).beam((0, 0, 0), (0, 1, 0), 1, 'steel', T); m = flat('cable_band', 8); m.tube((-.3, 0, 0), .34, .6, 8, 'steel', 'steel', axis='x')

# ── iron lattice: a piece of a leg 1 x 1 x 1, y 0..1, open on all sides ─────────────────────────────
def lattice(name, fine):
    m = flat(name, 32, cut=True); w = .055; h = .5
    for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1)): m.quad([(sx * h, 0, sz * h), (sx * (h - 2 * w), 0, sz * h), (sx * (h - 2 * w), 1, sz * h), (sx * h, 1, sz * h)][::-sx * sz], 'steel', T); m.quad([(sx * h, 0, sz * h), (sx * h, 0, sz * (h - 2 * w)), (sx * h, 1, sz * (h - 2 * w)), (sx * h, 1, sz * h)][::sx * sz], 'steel', T)
    for f in range(4):
        R = lambda x, y, z=h: ((x, y, z), (z, y, -x), (-x, y, -z), (-z, y, x))[f]; e = h - w
        for a, b in (((-e, .02), (e, .98)), ((e, .02), (-e, .98))): d = w * .62; m.quad([R(a[0] - d, a[1], h - .02), R(a[0] + d, a[1], h - .02), R(b[0] + d, b[1], h - .02), R(b[0] - d, b[1], h - .02)], 'steel', T)
        m.quad([R(-h, .94), R(h, .94), R(h, 1), R(-h, 1)], 'steel', T)
        if fine:
            for a, b in (((-e, .5), (0, .98)), ((0, .98), (e, .5)), ((-e, .5), (0, .02))): d = w * .3; m.quad([R(a[0] - d, a[1], h - .03), R(a[0] + d, a[1], h - .03), R(b[0] + d, b[1], h - .03), R(b[0] - d, b[1], h - .03)], 'steel', T)
lattice('lattice', True)
m = flat('lat_deck', 32); m.box(-.5, .0, -.5, .5, .06, .5, 'steel', T, 'yY'); [m.box(*(q := (-.5, -.10, .47, .5, .12, .5)), 'steel', T, 'zZ', turn=k * pi / 2, about=(0, 0, 0)) for k in range(4)]
m = flat('lat_arch', 32); K = 8; X = [k / K for k in range(K + 1)]; F_ = lambda x: math.sqrt(max(1 - (2 * x - 1) ** 2, 0)); [m.quad([(a - .5, F_(a) * o, z), (b - .5, F_(b) * o, z), (b - .5, F_(b) * o + .07, z), (a - .5, F_(a) * o + .07, z)][::1 if z > 0 else -1], 'steel', T) for a, b in zip(X, X[1:]) for z in (-.02, .02) for o in (1, .86)]
m = flat('needle', 8); m.tube((0, 0, 0), .5, 1, 8, 'metal', T, r2=.41)

# ── the round things ────────────────────────────────────────────────────────────────────────────────
for k in range(8):
    m = flat(f'cool_{k}', 8); y0, y1 = (k + (.55 if k == 0 else 0)) / 8, (k + 1) / 8
    for i in range(4): p, q = (i - 2) * tau / 32, (i - 1) * tau / 32; m.quad([(.5 * sin(p), y0, .5 * cos(p)), (.5 * sin(q), y0, .5 * cos(q)), (.5 * sin(q), y1, .5 * cos(q)), (.5 * sin(p), y1, .5 * cos(p))], 'concrete', T, ns=[(sin(p), 0, cos(p)), (sin(q), 0, cos(q)), (sin(q), 0, cos(q)), (sin(p), 0, cos(p))], uv=[(p, y0), (q, y0), (q, y1), (p, y1)]); m.quad([(.485 * sin(q), y0, .485 * cos(q)), (.485 * sin(p), y0, .485 * cos(p)), (.485 * sin(p), y1, .485 * cos(p)), (.485 * sin(q), y1, .485 * cos(q))], 'concrete', 'dark' if k < 5 else T, ns=[(-sin(q), 0, -cos(q)), (-sin(p), 0, -cos(p)), (-sin(p), 0, -cos(p)), (-sin(q), 0, -cos(q))], uv=[(q, y0), (p, y0), (p, y1), (q, y1)])
m = flat('cool_rim', 8); ring(m, .47, .512, 1, 4, 'concrete', T, a0=-tau / 16, a1=tau / 16); [m.quad([(.512 * sin(p), .985, .512 * cos(p)), (.512 * sin(q), .985, .512 * cos(q)), (.512 * sin(q), 1, .512 * cos(q)), (.512 * sin(p), 1, .512 * cos(p))], 'concrete', T) for p, q in (((i - 2) * tau / 32, (i - 1) * tau / 32) for i in range(4))]
m = flat('cool_legs', 32); [m.beam((13.4 * sin(a), 0, 13.4 * cos(a)), (12.9 * sin(b), 4.2, 12.9 * cos(b)), .75, 'concrete', T) for a, b in ((-.36, -.2), (-.04, -.2), (.04, .2), (.36, .2))]; ring(m, 12.6, 14.3, .5, 4, 'concrete', 'concrete', a0=-tau / 16, a1=tau / 16); [m.quad([(14.3 * sin(p), 0, 14.3 * cos(p)), (14.3 * sin(q), 0, 14.3 * cos(q)), (14.3 * sin(q), .5, 14.3 * cos(q)), (14.3 * sin(p), .5, 14.3 * cos(p))], 'concrete', 'concrete') for p, q in (((i - 2) * tau / 32, (i - 1) * tau / 32) for i in range(4))]; m.quad([(-5.0, .8, 11.6), (5.0, .8, 11.6), (5.0, 4.4, 11.4), (-5.0, 4.4, 11.4)], 'louvre', 'dark')
m = flat('dome_low'); lathe(m, [(10.5, 0), (10.5, 10)], 10, 'concrete', T, 0, pi / 2); [m.box(-.45, 0, 10.3, .45, 10, 11.1, 'concrete', T, 'xXZ', turn=a, about=(0, 0, 0)) for a in (pi / 8, 3 * pi / 8)]; m.box(-1.5, 0, 10.4, 1.5, 3.2, 10.75, 'steel', 'zinc', 'xXYZ', turn=pi / 4, about=(0, 0, 0)); lathe(m, [(10.72, 9.1), (10.72, 10)], 8, 'concrete', T, 0, pi / 2)
m = flat('dome_top'); lathe(m, [(10.5, 10), (10.35, 12.6), (8.9, 16.2), (5.6, 19.0), (.02, 20.2)], 8, 'plate', T, 0, pi / 2)
m = flat('dome_cap'); m.tube((0, 20, 0), 1.3, .9, 8, 'metal', 'white', cap=('metal', 'white')); rail(m, [(2.6 * sin(k * tau / 8), 19.8, 2.6 * cos(k * tau / 8)) for k in range(9)], 1.1, 'yellow'); m.beam((0, 20.8, 0), (0, 24, 0), .12, 'steel', 'white')
m = flat('silo_seg'); m.tube((0, 0, 0), 6.45, 7, 24, 'corrugated', T); [m.box(-.12, 0, 6.42, .12, 7, 6.58, 'metal', 'galv', 'Z', turn=k * tau / 8, about=(0, 0, 0)) for k in range(8)]
m = flat('silo_top'); m.tube((0, 0, 0), 6.75, 3.3, 24, 'seam', 'galv', r2=.9); ring(m, 0, .95, 3.35, 8, 'metal', 'galv')
m = flat('silo_leg', 32); m.box(6.5, 0, -.6, 7.5, 7, .6, 'corrugated', 'galv', 'xXzZ'); m.box(6.9, 0, .62, 6.95, 7, 1.3, 'net', 'yellow', 'xXzZ'); m.box(6.8, 6.7, -1.2, 8.3, 6.76, 1.4, 'net', 'galv', 'yY'); rail(m, [(8.3, 6.76, -1.2), (8.3, 6.76, 1.4), (6.8, 6.76, 1.4)], 1.0, 'yellow')
m = flat('silo_head'); m.box(6.2, 0, -1.0, 8.0, 3.4, 1.0, 'metal', 'galv'); m.beam((6.4, 2.6, 0), (.6, 3.6, 0), .8, 'metal', 'galv'); m.box(6.0, 3.4, -1.2, 8.2, 3.6, 1.2, 'metal', 'galv')
m = flat('stack_seg'); m.tube((0, 0, 0), .5, 1, 16, 'brick', T, r2=.475); m.tube((0, .93, 0), .515, .05, 16, 'brick', TRIM)

# ── barrel roofs: a cell is x -0.5..0.5 along, z -0.5..0.5 across; y = 1 on the outside ─────────────
Z8 = [(-.5 + k / 4, -.25 + k / 4) for k in range(4)]
for n, mt, c, ins in (('metal', 'corrugated', T, 'metal'), ('earth', 'grass', T, 'concrete'), ('glass', 'glass', 'glassy', 'glass'), ('seam', 'seam', T, 'metal')): m = flat(f'vault_{n}', 8); [(m.quad([(-.5, 1, b), (.5, 1, b), (.5, 1, a), (-.5, 1, a)], mt, c, uv=[(0, b), (1, b), (1, a), (0, a)]), m.quad([(-.5, .975, a), (.5, .975, a), (.5, .975, b), (-.5, .975, b)], ins, 'zinc' if ins != 'concrete' else 'concrete', uv=[(0, a), (1, a), (1, b), (0, b)])) for a, b in Z8]; n in ('metal', 'seam') and [(m.quad([(-.5, .95, a - .012), (.5, .95, a - .012), (.5, .95, a + .012), (-.5, .95, a + .012)], 'steel', 'lead', n=(0, -1, 0), uv=[(0, 0), (1, 0), (1, .02), (0, .02)]), m.quad([(-.5, .95, a + .012), (.5, .95, a + .012), (.5, .978, a + .012), (-.5, .978, a + .012)], 'steel', 'lead', n=(0, 0, 1), uv=[(0, 0), (1, 0), (1, .02), (0, .02)])) for a, b in Z8[1::2]]   # purlins
m = flat('vault_rib', 32)   # an arch of steel: strip outside, web and flange inside, seen when the shell is torn open
for a, b in Z8: m.quad([(-.02, 1.012, b), (.02, 1.012, b), (.02, 1.012, a), (-.02, 1.012, a)], 'steel', T, uv=[(0, b), (1, b), (1, a), (0, a)]); m.quad([(-.024, .925, a), (.024, .925, a), (.024, .925, b), (-.024, .925, b)], 'steel', 'steel', uv=[(0, a), (.1, a), (.1, b), (0, b)]); [m.quad([(k * .008, .925, a), (k * .008, .925, b), (k * .008, .985, b), (k * .008, .985, a)][::-k], 'steel', 'steel', n=(k, 0, 0), uv=[(a, 0), (b, 0), (b, .1), (a, .1)][::-k]) for k in (-1, 1)]
for n, x, k in (('a', -.5, 1), ('b', .5, -1)):
    for t, c in (('corrugated', T), ('concrete', 'concrete'), ('glass', 'glassy')): m = flat(f'vault_end_{n}_{t}', 8); [m.quad([(x - j * k * .004, 0, a), (x - j * k * .004, 0, b), (x - j * k * .004, 1, b), (x - j * k * .004, 1, a)][::k * (1 - 2 * j)], t, 'zinc' if j else c) for j in (0, 1) for a, b in Z8]
m = flat('hangar_door', 32); m.quad([(-.5, 0, 0), (.5, 0, 0), (.5, 1, 0), (-.5, 1, 0)], 'corrugated', T); [m.box(x - .012, 0, 0, x + .012, 1, .16, 'steel', T, 'xXZ') for x in (-.49, 0, .49)]; [m.box(-.5, y, 0, .5, y + .02, .12, 'steel', T, 'yYZ') for y in (0, .5, .98)]; m.box(-.40, .74, 0, .40, .90, .04, 'glass', 'glassy', 'Z'); m.box(.14, 0, .02, .34, .30, .08, 'steel', 'dark', 'xXYZ'); m.quad([(.51, -.01, -.04), (-.51, -.01, -.04), (-.51, 1.01, -.04), (.51, 1.01, -.04)], 'corrugated', 'zinc')   # and from inside
m = flat('blastdoor', 32); m.box(-2.4, 0, 0, 2.4, 4.2, .55, 'plate', T, 'xXYZ'); [m.box(-2.2, y, .55, 2.2, y + .25, .72, 'steel', T, 'yYZ') for y in (.6, 1.9, 3.2)]; m.box(-3.3, 0, -.4, -2.5, 4.9, .8, 'concrete', 'concrete', 'xXZ'); m.box(2.5, 0, -.4, 3.3, 4.9, .8, 'concrete', 'concrete', 'xXZ'); m.box(-3.3, 4.3, -.4, 3.3, 4.9, .8, 'concrete', 'concrete', 'yYZ'); m.box(-2.4, 0, .73, 2.4, .25, .78, 'hazard', 'yellow', 'Z')
m = flat('pyramid'); [m.quad([(-.5 * (1 - a), a, .5 * (1 - a)), (.5 * (1 - a), a, .5 * (1 - a)), (.5 * (1 - b), b, .5 * (1 - b)), (-.5 * (1 - b), b, .5 * (1 - b))], 'glass', 'glassy') for a, b in ((0, .34), (.34, .67), (.67, .995))]
[m.beam((x0, y0, .5 * (1 - y0) + .004), (x1, y1, .5 * (1 - y1) + .004), .006, 'steel', 'white', faces=1) for x0, y0, x1, y1 in [(-.5 + k / 7, 0, (-.5 + k / 7) / 2 - .25 + 0 * k, .5 + (k / 7) * .5) for k in range(1, 7)] + [(.5 - k / 7, 0, (.5 - k / 7) / 2 + .25, .5 + (k / 7) * .5) for k in range(1, 7)]]; [m.beam((-.5 * (1 - y), y, .5 * (1 - y) + .004), (.5 * (1 - y), y, .5 * (1 - y) + .004), .006, 'steel', 'white', faces=1) for y in [k / 14 for k in range(0, 13)]]

# ── small buildings of their own kind ───────────────────────────────────────────────────────────────
m = flat('gas_top', 8); m.box(-.5, .82, -.5, .5, .84, .5, 'metal', 'white', 'y'); m.box(-.5, .95, -.5, .5, .97, .5, 'tar', 'gravel', 'Y'); [m.box(x - .07, .80, z - .07, x + .07, .819, z + .07, 'lamp', 'lampw', 'y') for x in (-.25, .25) for z in (-.25, .25)]
m = flat('gas_edge', 8); m.box(-.5, .80, -.02, .5, .99, .02, 'metal', 'white', 'yYZz'); m.box(-.5, .845, .02, .5, .945, .03, 'metal', T, 'yYZ')
m = model('gas_pump', 32); m.box(-.7, 0, -2.6, .7, .18, 2.6, 'concrete', 'concrete', 'xXYzZ'); m.box(-.22, .18, -.22, .22, 5.0, .22, 'metal', 'white', 'xXzZ'); [(m.box(-.34, .18, z - .45, .34, 1.95, z + .45, 'metal', T, 'xXYzZ'), [m.box(k * .345 - .01, 1.15, z - .33, k * .345 + .01, 1.65, z + .33, 'glass', 'glassy', 'x' if k < 0 else 'X') for k in (-1, 1)], m.box(-.36, .45, z - .1, .36, 1.05, z + .1, 'steel', 'dark', 'xX')) for z in (-1.4, 1.4)]; m.box(-.75, .0, -2.7, .75, .17, -2.62, 'hazard', 'yellow', 'zZ')
m = model('trafo', 32); m.box(-3.1, 0, -2.6, 3.1, .3, 2.6, 'concrete', 'concrete', 'xXYzZ'); m.box(-1.7, .5, -.95, 1.7, 3.1, .95, 'steel', T, 'xXzZ'); m.box(-1.85, 3.1, -1.05, 1.85, 3.3, 1.05, 'steel', T); [m.box(-1.6 + .5 * k, .7, s_ * 1.05 - (.75 if s_ < 0 else 0), -1.6 + .5 * k + .12, 2.9, s_ * 1.05 + (.75 if s_ > 0 else 0), 'metal', T, 'xXY' + ('Z' if s_ > 0 else 'z')) for k in range(6) for s_ in (-1, 1)]; m.tube((-1.2, 4.0, -.2), .38, 2.4, 7, 'steel', T, axis='x'); m.box(1.72, 1.0, -.5, 2.0, 2.4, .5, 'metal', 'galv'); [(m.beam((x, 3.3, .45), (x * 1.25, 5.3, .6), .30, 'plaster', 'clay', .16), m.beam((x * 1.25, 5.3, .6), (x * 1.28, 5.8, .62), .07, 'steel', 'galv', faces=2)) for x in (-1.1, 0, 1.1)]; m.box(-2.4, .8, 2.62, -1.2, 1.7, 2.66, 'plaster', 'yellow', 'zZ')
m = model('poletrafo', 32); m.tube((0, 0, 0), .19, 8.6, 6, 'concrete', 'concrete', r2=.13); [m.tube((x, 5.2, .42), .33, 1.05, 6, 'metal', 'zinc', cap=('metal', 'zinc')) for x in (-.42, .42)]; m.box(-1.2, 7.4, -.08, 1.2, 7.55, .08, 'steel', 'galv', 'xXYzZ'); m.box(-.95, 6.7, -.07, .95, 6.82, .07, 'steel', 'galv', 'yzZ')
m = model('cab', 32); m.box(-4.6, 0, -4.6, 4.6, .35, 4.6, 'concrete', 'concrete'); [m.box(-3.6, .35, 3.4, 3.6, 1.35, 3.6, 'metal', T, 'Z', turn=k * pi / 2, about=(0, 0, 0)) for k in range(4)]
for k in range(4): m.q += [(np.stack([np.array((p[0] * cos(k * pi / 2) + p[2] * sin(k * pi / 2), p[1], -p[0] * sin(k * pi / 2) + p[2] * cos(k * pi / 2)), np.float32) for p in q[0]]), np.repeat(np.array([[sin(k * pi / 2), -.2, cos(k * pi / 2)]], np.float32), 4, 0), q[2], q[3], None, 1.0) for q in Model('_', 8).quad([(-3.6, 1.35, 3.6), (3.6, 1.35, 3.6), (4.2, 3.9, 4.2), (-4.2, 3.9, 4.2)], 'glass', 'glassy').quad([(-.06, 1.35, 3.64), (.06, 1.35, 3.64), (.06, 3.9, 4.24), (-.06, 3.9, 4.24)], 'metal', 'dark').quad([(3.5, 1.35, 3.64), (3.62, 1.35, 3.64), (4.24, 3.9, 4.24), (4.1, 3.9, 4.24)], 'metal', 'dark').q]; MODELS.pop()
m.box(-4.7, 3.9, -4.7, 4.7, 4.3, 4.7, 'metal', 'white'); m.box(-1.5, 4.3, -1.5, 1.5, 5.4, 1.5, 'metal', 'white', 'xXzZ')
m = flat('bb_post', 8); m.beam((0, 0, 0), (0, 1, 0), .5, 'steel', 'steel'); flat('bb_back', 8).box(-.5, -.5, -.5, .5, .5, .42, 'steel', 'dark', 'xXyYz'); m = flat('ad_face', 8); m.quad([(-.5, -.5, 0), (.5, -.5, 0), (.5, .5, 0), (-.5, .5, 0)], 'ad', T, uv=S); m = flat('sign_face', 8); m.quad([(-.5, -.5, 0), (.5, -.5, 0), (.5, .5, 0), (-.5, .5, 0)], 'sign', T, uv=V)
m = flat('bb_walk', 32); m.box(-.5, -.03, 0, .5, .0, 1.0, 'net', 'galv', 'yYZ'); rail(m, [(-.5, 0, 1.0), (.5, 0, 1.0)], 1.0); [m.beam((x, 0, .9), (x, .5, 1.5), .05, 'steel', 'dark', faces=2) for x in (-.4, -.13, .13, .4)]; [m.box(x - .035, .45, 1.35, x + .035, .62, 1.6, 'metal', 'dark', 'xXYZ') for x in (-.4, -.13, .13, .4)]

# ── aircraft, 16 m, nose towards -x, wheels on the ground: a fighter (jet_*) and a small airliner (liner_*). T = the paint of the one, the livery of the other ──
arr = lambda *a: np.array(a, np.float32); power = lambda t, e: math.copysign(abs(t) ** e, t)
def rings(table):
    """A body from a table of rings (x, half width, up, down, height of the middle, 1 = round .. 0.5 = boxy): point at x and the angle w from the underside, d metres outside."""
    X = [r[0] for r in table]
    def at(x, w, d=0.0): a, up, dn, c, e = (float(np.interp(x, X, [r[i] for r in table])) for i in range(1, 6)); k = -cos(w); return (x, c + ((up if k > 0 else dn) + d) * power(k, e), -(a + d) * power(sin(w), e))
    return at
def loft(m, at, xs, n, mat, col, w0=0.0, w1=tau, d=0.0): k = len(xs) - 1; return m.grid(lambda u, v: at(xs[round(v * k)], w0 + (w1 - w0) * u, d), n, k, mat, col)
def cuts(at, xs, n, mat, col, parts, paint=None):
    """One smooth body, dealt out to several models: parts = (name, first ring, last ring)."""
    g = Model('_'); MODELS.pop(); loft(g, at, xs, n, mat, col)
    for name, a, b in parts:
        m = flat(name)
        for k in range(a * n, b * n): q = g.q[k]; c, l = paint(k // n, k % n) if paint else (q[3], 1.0); m.q.append((*q[:3], c if isinstance(c, int) else PAL[c], q[4], l))
def face(m, p, out, mat, col, lum=1.0):
    """Any four corners, turned so that they face `out`."""
    p = [arr(*a) for a in p]; n = np.cross(p[1] - p[0], p[2] - p[0]) + np.cross(p[2] - p[0], p[3] - p[0]); m.quad(p if n @ arr(*out) > 0 else p[::-1], mat, col, lum=lum)
SECTION = [(1, .05), (.62, .42), (.28, .5), (.05, .22), (0, 0), (.05, -.16), (.28, -.34), (.62, -.26), (1, -.05)]
def foil(m, A, B, D, C, up, t0, t1, mat, col, k=2, tip=None, flap=True):
    """A wing or a fin: front and back edge at the root (A, B) and at the tip (D, C), as thick as t0 and t1 towards `up`."""
    A, B, C, D, up = arr(*A), arr(*B), arr(*C), arr(*D), arr(*up); S_ = SECTION if np.cross(A - B, D - A) @ up > 0 else SECTION[::-1]; P = lambda c, v: A + (D - A) * v + (B + (C - B) * v - A - (D - A) * v) * c[0] + up * c[1] * (t0 + (t1 - t0) * v); i = len(m.q); m.grid(lambda u, v: P(S_[round(u * 8)], v), 8, k, mat, col)
    for j in range(i, len(m.q)): q = m.q[j]; u, v = (j - i) % 8, (j - i) // 8; m.q[j] = (*q[:3], q[3] if tip is None or v < k - 1 else PAL[tip] if isinstance(tip, str) else tip, q[4], (.80 if u in (3, 4) else .90 if flap and u in (0, 7) else 1.0) * (.97 + .05 * (v % 2)))
    for a, b, c, d in ((0, 1, 7, 8), (1, 2, 6, 7), (2, 3, 5, 6), (3, 4, 4, 5)): face(m, [P(SECTION[x], 1) for x in (a, b, c, d)], (D - A) + (C - B), mat, col, .9)
def wheel(m, x, z, r, w):
    m.tube((x, r, z - w / 2), r, w, 10, 'steel', 'black', axis='z')
    for s_ in (-1, 1):
        for q, col, d in ((r * .97, 'black', 0), (r * .52, 'galv', .012)):
            for i in range(0, 10, 2): a = [tau * k / 10 for k in (i, i + 1, i + 2)]; face(m, [(x, r, z + s_ * (w / 2 + d))] + [(x + q * sin(t), r + q * cos(t), z + s_ * (w / 2 + d)) for t in a], (0, 0, s_), 'steel', col)
def pod(m, x, y, z, prof, n, mat, col):
    """A body of revolution along x: prof = (metres from its nose, radius)."""
    at = lambda x_, w, d=0.0: (x_, y - (float(np.interp(x_ - x, [p[0] for p in prof], [p[1] for p in prof])) + d) * cos(w), z - (float(np.interp(x_ - x, [p[0] for p in prof], [p[1] for p in prof])) + d) * sin(w)); loft(m, at, [x + p[0] for p in prof], n, mat, col)
def hole(m, x, y, z, r, n, side, mat, col):
    """A disc across x, seen from side * x."""
    for i in range(0, n, 2): face(m, [(x, y, z)] + [(x, y + r * cos(tau * k / n), z + r * sin(tau * k / n)) for k in (i, i + 1, i + 2)], (side, 0, 0), mat, col)
# the fighter
JET = [(-8.2, .03, .03, .03, 1.70, 1), (-7.5, .24, .22, .20, 1.74, 1), (-6.5, .44, .42, .36, 1.80, .95), (-5.4, .58, .58, .48, 1.86, .9), (-4.0, .70, .66, .56, 1.90, .85), (-2.6, .82, .68, .60, 1.92, .8), (-.6, 1.02, .66, .60, 1.92, .7), (1.2, 1.12, .62, .56, 1.92, .65), (2.8, 1.12, .57, .52, 1.93, .65), (4.9, 1.02, .46, .42, 1.97, .7), (6.6, .92, .38, .38, 1.99, .75)]; at = rings(JET)
cuts(at, [r[0] for r in JET], 12, 'metal', T, (('jet_nose', 0, 5), ('jet_mid', 5, 8), ('jet_tail', 8, 10)), lambda j, i: (T, .62 if j == 0 else (.82 if 3 <= i <= 8 else 1.16) * (.97 + .06 * ((i * 5 + j * 3) % 4) / 3)))   # a darker back, a pale belly, no two panels alike
m = flat('jet_cockpit'); G = lambda x: (sin(max(0, min(1, (x + 6.35) / 3.75)) ** .72 * pi)) ** .62; bub = lambda x, u, d=0.0: (x, 2.26 + (.06 if x < -4.5 else 0) + (.70 * G(x) + d) * sin(pi * u), -(.50 * G(x) + d) * cos(pi * u)); XS = [-6.34, -6.1, -5.7, -5.1, -4.4, -3.7, -3.05, -2.62]
m.grid(lambda u, v: bub(XS[round(v * 7)], u), 8, 7, 'glass', 'glassy'); [m.grid(lambda u, v: bub(x + (v - .5) * .10, u, .015), 8, 1, 'metal', T) for x in (-5.45, -3.35)]
m.beam((-2.45, 2.5, 0), (-1.2, 2.62, 0), .5, 'metal', T, .36)   # the hump behind it
m = flat('jet_mid2')
for s_ in (-1, 1):
    a = [(-2.0, 1.28, s_ * .74), (-2.0, 1.28, s_ * 1.50), (-2.3, 2.06, s_ * 1.50), (-2.3, 2.06, s_ * .74)]; b = [(2.6, 1.46, s_ * .74), (2.6, 1.46, s_ * 1.10), (2.6, 1.98, s_ * 1.14), (2.6, 1.98, s_ * .74)]   # intakes
    [face(m, [a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]], o, 'metal', T, l) for i, o, l in ((0, (0, -1, 0), 1.1), (1, (0, 0, s_), .95), (2, (0, 1, 0), .82))]; face(m, a, (-1, 0, 0), 'metal', T, .7); face(m, [(p[0] - .02, 1.67 + (p[1] - 1.67) * .86, s_ * 1.12 + (p[2] - s_ * 1.12) * .84) for p in a], (-1, 0, 0), 'steel', 'black')
    foil(m, (-4.9, 2.10, s_ * .45), (-1.0, 2.10, s_ * .7), (-1.75, 2.10, s_ * 1.62), (-1.0, 2.10, s_ * 1.62), (0, 1, 0), .09, .05, 'metal', T, 1, flap=False)
def wing(name, s_):
    m = flat(name); foil(m, (-1.5, 2.06, s_ * .9), (3.1, 2.06, s_ * .9), (1.35, 1.98, s_ * 5.6), (2.75, 1.98, s_ * 5.6), (0, 1, 0), .24, .10, 'metal', T, 3); m.box(2.14, 2.16, s_ * 1.2, 2.17, 2.175, s_ * 4.0, 'metal', 'dark', 'Y') if s_ > 0 else m.box(2.14, 2.16, -4.0, 2.17, 2.175, -1.2, 'metal', 'dark', 'Y')
    m = flat(name + '2'); pod(m, .55, 2.0, s_ * 5.70, [(0, .01), (.35, .085), (2.5, .085), (2.75, .06)], 6, 'metal', 'white'); [face(m, [(2.35, 2.0, s_ * 5.7), (2.85, 2.0, s_ * 5.7), (2.85, 2.0 + dy, s_ * 5.7 + dz), (2.6, 2.0 + dy, s_ * 5.7 + dz)], (0, dz, -dy), 'metal', 'white') for dy, dz in ((.24, .24), (-.24, .24), (.24, -.24), (-.24, -.24))]
    pod(m, -.9, 1.36, s_ * 3.0, [(0, .02), (.5, .20), (1.1, .29), (2.9, .29), (3.6, .17), (4.0, .05)], 8, 'metal', T); m.box(.2, 1.6, s_ * 3.0 - .05, 1.9, 2.0, s_ * 3.0 + .05, 'metal', T, 'xXzZ')
    wheel(m, 1.35, s_ * 1.55, .42, .28); m.beam((1.35, .42, s_ * 1.38), (1.2, 1.6, s_ * 1.0), .15, 'metal', 'white'); m.beam((1.35, .5, s_ * 1.38), (.5, 1.5, s_ * 1.05), .09, 'metal', 'white'); m.box(.7, .75, s_ * 1.72 - .02, 1.75, 1.42, s_ * 1.72 + .02, 'metal', T, 'xXyzZ')
wing('jet_wing_l', -1); wing('jet_wing_r', 1)
m = flat('jet_fins')
for s_ in (-1, 1): foil(m, (3.2, 2.26, s_ * .72), (6.5, 2.30, s_ * .80), (5.55, 5.0, s_ * 1.66), (7.1, 5.0, s_ * 1.70), (0, -.31, s_ * .95), .17, .07, 'metal', T, 4, 'dark'); foil(m, (5.0, 1.93, s_ * .85), (7.1, 1.93, s_ * .85), (6.95, 1.88, s_ * 3.35), (7.95, 1.88, s_ * 3.35), (0, 1, 0), .13, .05, 'metal', T, 2, flap=False)
m = flat('jet_tail2')
for s_ in (-1, 1): m.tube((6.3, 1.98, s_ * .45), .45, 1.25, 12, 'steel', 'steel', r2=.35, axis='x'); m.tube((6.9, 1.98, s_ * .45), .38, .65, 12, 'steel', 'char', r2=.33, axis='x', inside=True); hole(m, 7.0, 1.98, s_ * .45, .38, 12, 1, 'steel', 'black')
m = flat('jet_nose2'); [wheel(m, -5.1, z, .27, .15) for z in (-.17, .17)]; m.beam((-5.1, .27, 0), (-4.85, 1.45, 0), .12, 'metal', 'white'); m.beam((-5.0, .6, 0), (-5.7, 1.45, 0), .07, 'metal', 'white'); [m.box(-5.6, .85, z - .02, -4.6, 1.42, z + .02, 'metal', T, 'xXyzZ') for z in (-.34, .34)]; m.beam((-8.9, 1.70, 0), (-8.15, 1.70, 0), .035, 'steel', 'dark')
# the small airliner
LINER = [(-8.1, .04, .04, .04, 1.70, 1), (-7.75, .34, .30, .30, 1.72, 1), (-7.1, .62, .56, .54, 1.80, 1), (-6.2, .87, .92, .74, 1.88, 1), (-5.2, 1.0, 1.05, .90, 1.95, 1), (-3.9, 1.05, 1.07, .98, 1.98, 1), (-2.7, 1.05, 1.07, .98, 1.98, 1), (2.7, 1.05, 1.07, .98, 1.98, 1), (4.4, .95, .98, .74, 2.05, 1), (6.0, .66, .74, .44, 2.26, 1), (7.4, .30, .38, .20, 2.52, 1), (8.1, .06, .08, .05, 2.68, 1)]; at = rings(LINER); deg = pi / 180
cuts(at, [r[0] for r in LINER], 16, 'metal', 'white', (('liner_nose', 0, 6), ('liner_mid', 6, 7), ('liner_tail', 7, 11)), lambda j, i: ('zinc' if i < 3 or i > 12 else 'white', 1.0))
def belt(m, xs, a, b, mat, col, n=1, d=.012):
    for w0, w1 in ((a, b), (360 - b, 360 - a)): loft(m, at, xs, n, mat, col, w0 * deg, w1 * deg, d)
def panes(m, X_, mat='glass', col='glassy'):
    for x in X_: belt(m, [x - .15, x + .15], 94, 114, mat, col)
def door(m, x): [belt(m, [x + a, x + b], c, d, 'metal', 'dark') for a, b, c, d in ((-.42, -.39, 62, 132), (.39, .42, 62, 132), (-.42, .42, 131, 133), (-.42, .42, 61, 63))]; belt(m, [x - .1, x + .1], 104, 116, 'glass', 'glassy')
m = flat('liner_nose2'); belt(m, [-7.0, -6.2, -5.2, -3.9, -2.7], 66, 82, 'metal', T); belt(m, [-7.35, -6.8, -6.35], 140, 157, 'glass', 'glassy', 2, .014); belt(m, [-7.42, -6.9, -6.42], 160, 178.5, 'glass', 'glassy', 2, .014); door(m, -5.35); panes(m, [-4.35, -3.75, -3.15])
[wheel(m, -5.9, z, .24, .14) for z in (-.15, .15)]; m.beam((-5.9, .24, 0), (-5.75, 1.3, 0), .11, 'metal', 'white'); m.box(-6.3, .72, -.27, -5.3, 1.2, -.24, 'metal', 'white', 'xXyzZ'); m.box(-6.3, .72, .24, -5.3, 1.2, .27, 'metal', 'white', 'xXyzZ')
m = flat('liner_mid2'); belt(m, [-2.7, 2.7], 66, 82, 'metal', T); panes(m, [-2.4 + .6 * k for k in range(9)]); m.box(-1.9, .86, -.72, 2.1, 1.3, .72, 'metal', 'zinc', 'xXyzZ')
m = flat('liner_tail2'); belt(m, [2.7, 4.4, 5.6], 66, 82, 'metal', T); panes(m, [3.0, 3.6])
for s_ in (-1, 1): pod(m, 2.9, 2.62, s_ * 1.62, [(0, .40), (.10, .47), (.6, .53), (1.7, .52), (2.6, .38)], 12, 'metal', 'white'); m.tube((2.9, 2.62, s_ * 1.62), .40, .35, 12, 'metal', 'galv', r2=.38, axis='x', inside=True); hole(m, 3.2, 2.62, s_ * 1.62, .39, 12, -1, 'steel', 'dark'); pod(m, 2.98, 2.62, s_ * 1.62, [(0, .01), (.24, .13)], 6, 'steel', 'galv'); hole(m, 5.42, 2.62, s_ * 1.62, .37, 12, 1, 'steel', 'black'); foil(m, (3.4, 2.55, s_ * .7), (5.2, 2.55, s_ * .6), (3.5, 2.6, s_ * 1.3), (5.0, 2.6, s_ * 1.3), (0, 1, 0), .16, .14, 'metal', 'white', 1, flap=False)
m = flat('liner_fin'); foil(m, (4.5, 2.95, 0), (7.6, 2.70, 0), (6.6, 5.15, 0), (8.0, 5.15, 0), (0, 0, 1), .28, .18, 'metal', T, 2); [foil(m, (6.5, 5.18, 0), (7.95, 5.18, 0), (7.35, 5.24, s_ * 2.9), (8.1, 5.24, s_ * 2.9), (0, 1, 0), .16, .07, 'metal', 'white', 1) for s_ in (-1, 1)]
def wing2(name, s_):
    m = flat(name); foil(m, (-1.7, 1.25, s_ * .6), (1.8, 1.25, s_ * .6), (1.0, 1.72, s_ * 7.15), (2.15, 1.72, s_ * 7.15), (0, 1, 0), .38, .13, 'metal', 'zinc', 3); foil(m, (1.05, 1.72, s_ * 7.15), (2.15, 1.72, s_ * 7.15), (1.95, 2.62, s_ * 7.42), (2.5, 2.62, s_ * 7.42), (0, -.25, s_), .10, .05, 'metal', T, 1, flap=False)
    m = flat(name + '2'); wheel(m, .95, s_ * 1.45, .34, .20); wheel(m, .95, s_ * 1.78, .34, .20); m.beam((.95, .34, s_ * 1.61), (.85, 1.4, s_ * 1.5), .15, 'metal', 'white'); m.box(.5, .62, s_ * 1.98 - .02, 1.4, 1.3, s_ * 1.98 + .02, 'metal', 'zinc', 'xXyzZ'); [m.box(1.2 + .1 * k, 1.22 + .10 * k, s_ * (2.4 + 1.7 * k) - .07, 2.3 + .1 * k, 1.42 + .10 * k, s_ * (2.4 + 1.7 * k) + .07, 'metal', 'zinc', 'xXyzZ') for k in range(3)]
wing2('liner_wing_l', -1); wing2('liner_wing_r', 1)
# a disc, 18 m, on three legs
prof_ = [(0.6, 1.35), (6.0, 1.5), (8.7, 2.15), (9.0, 2.4), (8.7, 2.62), (6.0, 3.1), (3.2, 3.55)]
for k in range(4): m = flat(f'saucer_{k}'); lathe(m, prof_, 5, 'metal', T, k * pi / 2 - pi / 4, k * pi / 2 + pi / 4)
m = flat('saucer_core'); lathe(m, [(3.25, 3.5), (3.0, 4.3), (1.9, 5.0), (.02, 5.25)], 8, 'glass', 'glassy'); [m.beam((sin(a) * 3.2, 1.5, cos(a) * 3.2), (sin(a) * 4.6, 0, cos(a) * 4.6), .28, 'steel', 'zinc', faces=2) for a in (0, tau / 3, 2 * tau / 3)]
m = flat('saucer_lamps'); [m.box(-.35, 2.28, 8.95, .35, 2.5, 9.06, 'lamp', 'lampw', 'Z', turn=k * tau / 16, about=(0, 0, 0)) for k in range(16)]

# ── the large green woman: robe in six slices, arm, crown ───────────────────────────────────────────
def robe(u, v):
    """v 0..1 = feet to shoulders (36 m)."""
    a = u * tau; r = np.interp(v, [0, .05, .30, .55, .70, .82, .92, 1], [4.7, 4.3, 3.5, 2.9, 2.65, 3.05, 2.6, .95]); hang = 1 - .75 * v; fold = .50 * hang * abs(sin(a * 5 + 1.2 * sin(v * 5))) - .25 * hang + .30 * sin(a * 2 - v * 7.5) * (1 if v > .35 else v / .35) * (1 - .6 * v); return ((r + fold) * sin(a) * (1 + .12 * v), v * 33, (r + fold) * cos(a) * .82)
for k in range(5): flat(f'statue_{k}').grid(lambda u, v, k=k: robe(u, (k + v) / 5), 32, 4, 'plate', T)
m = flat('statue_head'); m.grid(lambda u, v: (1.35 * sin(u * tau) * abs(sin(v * pi)) ** .8, 35.3 - 1.9 * cos(v * pi), 1.45 * cos(u * tau) * abs(sin(v * pi)) ** .8), 8, 4, 'plate', T)
m = flat('statue_crown'); m.tube((0, 36.0, 0), 1.75, .8, 10, 'plate', T); [m.beam((1.6 * sin(a) * 1.0, 36.6, 1.6 * cos(a) * .4), (4.3 * sin(a), 38.6 + 1.2 * cos(a), 1.7 * cos(a)), .34, 'plate', T, .06, faces=3) for a in (-1.35, -.9, -.45, 0, .45, .9, 1.35)]
m = flat('statue_shawl'); [m.beam((3.0 * cos(t0) - .2, 29.6 - 9.5 * t0 / 1.5 + i * .55, 2.35 * sin(t0 * 1.9) + .5), (3.0 * cos(t1) - .2, 29.6 - 9.5 * t1 / 1.5 + i * .55, 2.35 * sin(t1 * 1.9) + .5), .62 - i * .08, 'plate', T, faces=4) for i in range(3) for t0, t1 in ((-.4, .1), (.1, .6), (.6, 1.1), (1.1, 1.6))]
m = flat('statue_arm'); m.beam((-2.4, 31, 0), (-4.2, 37, .8), 2.0, 'plate', T, 1.3); m.beam((-4.2, 36.7, .8), (-4.5, 42.5, 1.0), 1.25, 'plate', T, .9); m.tube((-4.5, 42.3, 1.0), .5, 2.4, 7, 'plate', T, r2=1.3); m.tube((-4.5, 44.7, 1.0), 1.0, 2.6, 7, 'metal', 'yellow', r2=.1); m.beam((2.6, 30.5, 0), (3.6, 24.5, 1.6), 2.1, 'plate', T, 1.5); m.box(2.2, 21.8, 2.3, 4.9, 27.0, 3.0, 'plate', T, turn=.25)

# ── the big wheel, one piece of rim (x along the tangent), cabin, legs ──────────────────────────────
m = flat('wheel_rim', 32, cut=True); [m.beam((-.5, y, z), (.5, y, z), .5, 'steel', T, faces=4) for y in (-1.5, 1.5) for z in (-2, 2)]; [m.quad([(x - .02, -1.5, z), (x + .02, -1.5, z), (x + d + .02, 1.5, z), (x + d - .02, 1.5, z)], 'steel', T) for z in (-2, 2) for x, d in ((-.5, .5), (0, .5))]; [m.beam((x, y, -2), (x, y, 2), .3, 'steel', T, faces=4) for x in (-.5, 0) for y in (1.5,)]
m = model('wheel_cabin', 32, ground=False); m.box(-1.5, -3.6, -1.3, 1.5, -2.7, 1.3, 'metal', T, 'xXyzZ'); m.box(-1.45, -2.7, -1.25, 1.45, -1.3, 1.25, 'glass', 'glassy', 'xXzZ'); m.box(-1.55, -1.3, -1.35, 1.55, -.9, 1.35, 'metal', T); m.beam((0, -.9, 0), (0, .6, 0), .3, 'steel', 'white')
flat('spoke', 8).beam((0, 0, 0), (0, 1, 0), 1, 'steel', T, faces=4)
