"""What stands on squares and in yards: a fountain somebody has switched off, two works of art, a kiosk, a long bed with a bench, a playground, and what lies about where people work: pallets, drums, pipes, a cable drum, shopping carts.
One function per model, built twice as in props.py. Origin = ground contact, front = -Z."""
import math, random
import numpy as np
from geo import *
from odd import MESH
from props import *

STONE = M('#b4ad9f', .82, 0, 'conc'); GRANITE = M('#77787a', .55, 0, 'conc'); POOL = M('#1c3236', .05); RED_ = PT('#a92c1c', .40, .30); YEL = PL('#d8a21f', .42); BLU = PL('#23608f', .42); CARD = M('#a07c52', .85, 0, 'wood'); FILM = M('#b9c3c6', .22)

def fountain():
    """7.8 m across; the water is on and the pump is off."""
    m = Model('fountain'); n = seg(40, 14); m.add(lathe([(3.92, 0), (3.92, .13), (3.70, .15), (3.62, .48), (3.74, .54), (3.74, .62), (3.28, .62), (3.22, .30)], n, STONE, sharp=30)); m.add(lathe([(3.26, .4299), (0, .43)], n, POOL))
    m.add(lathe([(.98, .30), (.96, .56), (.70, .66), (.44, .95), (.36, 1.30), (.60, 1.48), (1.48, 1.74), (1.58, 1.84), (1.50, 1.90), (1.30, 1.84), (.30, 1.76)], seg(24, 9), STONE, sharp=35)); m.add(lathe([(1.42, 1.8399), (.26, 1.84)], seg(24, 9), POOL)); m.add(lathe([(.26, 1.74), (.17, 2.05), (.15, 2.38), (.30, 2.50), (.72, 2.66), (.76, 2.74), (.66, 2.76), (.16, 2.70), (.13, 2.90), (.22, 3.02), (.17, 3.18), (0, 3.26)], seg(18, 7), STONE, sharp=35))
    if not LOD: [m.add(box(.50, .07, .05, STONE, .015).at(0, .33, -3.69).rot('y', a)) for a in range(0, 360, 30)]; [m.add(cyl(.012, .004, 6, M(('#b98a3a', '#a9acae')[i % 2], .3, .8, 'metal')).at(3.05 * math.cos(i * 2.4) * (.55 + .45 * ((i * 7) % 10) / 10), .434, 3.05 * math.sin(i * 2.4) * (.55 + .45 * ((i * 7) % 10) / 10))) for i in range(14)]
    return m
def art0():
    """Untitled (three beams and a hoop). Insured for more than the building behind it."""
    m = Model('art0', cut=1.2); q = seg(5, 4); sq = lambda p, r: tube(p, r, 4, RED_, up=(0, 0, 1))
    m.add(box(4.4, .16, 3.0, GRANITE, .02).at(0, .08, 0)); m.add(sq([(-1.75, .1, -.7), (-.95, 3.1, -.2), (1.05, 5.4, .5)], .34)); m.add(sq([(1.55, .1, -.9), (.65, 2.5, -.1), (-1.5, 4.35, .6)], .30)); m.add(sq([(.35, .1, 1.1), (.15, 3.6, .25)], .27)); m.add(torus(1.22, .17, seg(28, 12), seg(8, 4), RED_, 'z').at(.45, 3.15, .30).rot('y', 14))
    if not LOD: m.add(box(.44, .30, .03, GALV, .006).rot('x', -28).at(-1.5, .46, -1.30)); m.add(tube([(-1.5, .1, -1.26), (-1.5, .46, -1.28)], .02, 5, GALV)); [m.add(cyl(.05, .03, 6, DARK).at(x, .175, z)) for x, z in ((-2.0, -.95), (-1.5, -.95), (-2.0, -.45), (1.3, -1.15), (1.8, -1.15), (1.8, -.65))]
    return m
def art1():
    """Five stones on top of each other. The artist insists that they are balanced."""
    m = Model('art1', cut=.9); m.add(box(2.3, .42, 2.3, STONE, .03).at(0, .21, 0)); y = .42; rnd = random.Random(5)
    for i, (r, h) in enumerate(((1.02, .62), (.80, .46), (.88, .40), (.55, .50), (.36, .34))):
        c = GRANITE if i % 2 else M('#94918a', .7, 0, 'conc'); s = i * 1.3; m.add(sphere(1, seg(16, 8), seg(8, 5), c).warp(lambda V: V * (1 + .05 * np.sin(V[:, [2, 0, 1]] * 3.1 + s)), 70).scale(r, h, r * .86).rot('z', rnd.uniform(-5, 5)).rot('y', rnd.uniform(0, 180)).at(rnd.uniform(-.10, .10), y + h * .97, rnd.uniform(-.10, .10))); y += h * 1.93
    if not LOD: m.add(box(.40, .20, .02, GALV, .005).at(0, .22, -1.16))
    return m
def kiosk():
    """Coffee, newspapers, opinions. Shutters down."""
    m = Model('kiosk'); G = PT('#27493c', .45, .25); K = M('#c9a64a', .35, .6, 'metal'); n = 8; m.add(lathe([(1.52, 0), (1.52, .16), (1.42, .20), (1.42, 2.36), (1.50, 2.42)], n, G, sharp=20)); m.add(lathe([(1.98, 2.36), (2.02, 2.50), (1.50, 2.66), (.95, 3.05), (.42, 3.26), (.34, 3.50), (.12, 3.62), (.05, 3.95), (0, 3.96)], n, G, sharp=24)); m.add(lathe([(1.45, 2.42), (1.98, 2.36)], n, G, sharp=20).flip())
    w = 2 * 1.42 * math.sin(math.pi / 8); d = 1.42 * math.cos(math.pi / 8) + .005
    for i in range(n):
        a = 22.5 + 45 * i; f = lambda p: m.add([q.rot('y', a) for q in (p if isinstance(p, list) else [p])])
        if i in (0, 1, 7): f([box(w * .82, 1.2 if LOD else .138, .035, M('#9ba3a5', .4, .6, 'metal')).at(0, 1.65 if LOD else 1.09 + k * .15, -d) for k in range(1 if LOD else 9)]); f(box(w * .96, .05, .34, K, .008).at(0, .98, -d - .12))
        elif i in (3, 5): f(pic(.78, 1.17, 'ad0' if i == 3 else 'ad2', 0, 1.40, -d - .01)); f(box(.86, 1.25, .02, K).at(0, 1.40, -d + .004))
        elif i == 4: f(box(w * .78, 1.95, .03, PT('#1d3a30', .45, .3), .01).at(0, 1.18, -d)); f(cyl(.03, .10, 7, K).at(.28, 1.12, -d - .04))
        if not LOD: f(box(.07, 2.2, .05, G, .01).at(w / 2, 1.26, -d + .02))
    m.add([q.at(0, 2.86, 0).rot('y', 22.5) for q in [box(1.3, .30, .05, K, .01).at(0, 0, -1.44)]]); return m
def bed():
    """A long raised bed, 4.6 m, with a hedge and somewhere to sit."""
    m = Model('bed'); m.add(box(4.6, .46, 1.10, STONE, .03).at(0, .23, 0)); m.add(box(4.36, .02, .86, SOIL).at(0, .465, 0)); [m.add(plank(3.4, .045, .105, WOOD if i % 2 else WOODD, .006).at(0, .47, -.62 - i * .118)) for i in range(4)] if not LOD else m.add(plank(3.4, .045, .46, WOOD).at(0, .47, -.80)); [m.add(box(.07, .42, .42, DARK, .01).at(x, .235, -.78)) for x in (-1.45, 0, 1.45)]
    rnd = np.random.default_rng(12); C, F = [], []
    for i in range(270): u, v, t = rnd.uniform(-2.1, 2.1), rnd.uniform(-1, 1), rnd.random(); side = i % 5 < 2; C.append([u, .50 + .46 * (t if side else 1) + rnd.normal() * .03, .36 * (math.copysign(1, v) if side else v)]); F.append([rnd.normal() * .3, .2 if side else 1, math.copysign(1, v) if side else 0])
    cards(m, C, F, .20, ['small'], 9); return m
def playground():
    """Swings, a tower with a slide. Nobody is on it; somebody checked."""
    m = Model('playground'); L = [tube([(x, 0, z), (x * 1.0, 2.5, 0)], .045, seg(8, 4), BLU) for x in (-5.0, -1.4) for z in (-.95, .95)]; m.add(L); m.add(tube([(-5.1, 2.5, 0), (-1.3, 2.5, 0)], .05, seg(8, 4), BLU))
    for x, a in ((-4.1, 5), (-2.3, -9)): z = 2.0 * math.sin(math.radians(a)); y = 2.5 - 2.0 * math.cos(math.radians(a)); m.add([tube([(x + s, 2.5, 0), (x + s, y, z)], .008, 3, STEEL) for s in (-.22, .22)]); m.add(box(.50, .035, .20, RUBBER, .01).at(x, y, z))
    P = [(.9, -.75), (2.5, -.75), (2.5, .85), (.9, .85)]; m.add([box(.11, 2.75, .11, WOOD, .01).at(x, 1.375, z) for x, z in P]); m.add(box(1.6, .07, 1.6, WOODD, .01).at(1.7, 1.32, .05)); m.add(prism([(-1.05, 0), (1.05, 0), (0, .85)], 2.1, RED_, 'x').at(1.7, 2.72, .05)); [m.add(box(1.5, .06, .05, YEL, .01).at(1.7, y, .85)) for y in (1.65, 1.95)]; [m.add(box(.05, .06, 1.5, YEL, .01).at(.9, y, .05)) for y in (1.65, 1.95)]
    k = seg(9, 4); S = lambda u, v: (2.55 + 2.75 * u, 1.36 - 1.12 * (u * u * (3 - 2 * u)) * 1.0 + .0, .05); m.add(grid(lambda u, v: (lambda p, w: (p[0], p[1] + .20 * abs(2 * v - 1) ** 3, p[2] + (v - .5) * .62))(S(u, v), v), k, seg(6, 4), M('#d6b24a', .25), two=True)); m.add([tube([(4.1, 0, z), (4.1, .72, z)], .03, 5, BLU) for z in (-.22, .32)])
    m.add([tube([(.9 - .55, 0, z), (.9, 1.36, z)], .03, seg(6, 3), BLU) for z in (-.35, .45)]); m.add([tube([(.9 - .55 * (1 - t), 1.36 * t, -.35), (.9 - .55 * (1 - t), 1.36 * t, .45)], .022, seg(6, 3), BLU) for t in ((.2, .4, .6, .8) if not LOD else (.5,))]); m.add(lathe([(5.9, .012), (0, .012)], seg(36, 12), M('#8d5b3f', .95, 0, 'conc')).scale(1.12, 1, .58)); return m
def pallets():
    """Two stacks of pallets, one with something on it that was going to be delivered."""
    m = Model('pallets'); rnd = random.Random(4)
    def one(x, y, z, a):
        if LOD: m.add(box(1.2, .13, .8, WOOD).rot('y', a).at(x, y + .07, z)); return
        [m.add(box(1.2, .022, .115, WOOD if i % 2 else WOODD).at(0, .133, -.34 + i * .17).rot('y', a).at(x, y, z)) for i in range(5)]; [m.add(box(.10, .09, .8, WOODD).at(dx, .077, 0).rot('y', a).at(x, y, z)) for dx in (-.55, 0, .55)]; [m.add(box(1.2, .022, .10, WOOD).at(0, .02, dz).rot('y', a).at(x, y, z)) for dz in (-.35, .35)]
    for i in range(5): one(rnd.uniform(-.04, .04), i * .146, rnd.uniform(-.04, .04), rnd.uniform(-3, 3))
    one(1.75, 0, .15, 12); m.add(box(1.12, 1.05, .74, CARD, .01).rot('y', 12).at(1.75, .68, .15)); m.add(box(1.16, .55, .78, FILM, .03).rot('y', 12).at(1.75, .50, .15)); one(.9, 0, -1.25, 63); m.add(prism([(-.40, 0), (.40, 0), (.40, .13), (-.40, .13)], 1.2, WOODD, 'x').rot('x', 74).rot('y', -8).at(-.02, .52, -.52)) if not LOD else None; return m
def drums():
    """Six drums; what was in the one on its side is now somebody else's problem."""
    m = Model('drums'); C = [PT('#24508a', .42, .7), PT('#8f2a1e', .42, .8), PT('#2f6a48', .42, .7), PT('#c08a1e', .42, .7)]; prof = [(0, .02), (.27, .02), (.292, .0), (.292, .29), (.306, .305), (.292, .32), (.292, .58), (.306, .595), (.292, .61), (.292, .885), (.275, .885), (.27, .865), (0, .865)] if not LOD else [(.29, 0), (.29, .88), (0, .87)]
    for i, (x, z) in enumerate(((0, 0), (.64, .05), (.30, .58), (-.36, .60), (-.62, -.04))): m.add(lathe(prof, seg(13, 7), C[(i * 3 + i // 3) % 4]).rot('y', i * 40).at(x, 0, z)); m.add(cyl(.03, .02, 7, STEEL).at(x + .17, .878, z)) if not LOD else None
    m.add(lathe(prof, seg(13, 7), C[1]).at(0, -.44, 0).rot('z', 90).rot('y', 24).at(1.35, .30, -.55)); return m
def pipes():
    """Six concrete pipes in a heap, 2.5 m, two wedges."""
    m = Model('pipes'); r, q, L = .42, .33, 1.25; P = [(q, -L), (r, -L), (r, L), (q, L), (q, -L)]
    for i, (y, z) in enumerate(((r, -.86), (r, 0), (r, .86), (r + .74, -.43), (r + .74, .43), (r + 1.48, 0))): m.add(lathe(P if not LOD else P[1:], seg(20, 8), CONC, 'x').rot('x', i * 50).at((-1) ** i * .04 * i, y, z))
    for z in (-1.30, 1.30): m.add(prism([(-.22, 0), (.22, 0), (.22 * (1 if z < 0 else -1), .22)], 2.0, WOODD, 'x').at(0, 0, z * 1.0))
    return m
def spool():
    m = Model('spool'); m.add([cyl(.82, .07, seg(20, 9), WOOD, 'x', bev=.01).at(x, .82, 0) for x in (-.46, .46)]); m.add(cyl(.56, .84, seg(18, 8), M('#1b1c1e', .6), 'x').at(0, .82, 0)); m.add([cyl(.09, .09, 8, STEEL, 'x').at(x, .82, 0) for x in (-.47, .47)])
    if not LOD: [m.add(torus(.565, .05, 14, 3, M('#26282b', .5), 'x').at(x, .82, 0)) for x in np.arange(-.36, .39, .144)]; m.add(tube([(.30, .27, .1), (.34, .06, .55), (.2, .03, 1.2), (.5, .03, 1.7)], .034, 5, M('#26282b', .5)))
    return m
def carts():
    """Five shopping carts, pushed into each other, and one that got away."""
    m = Model('carts')
    def cart(x, z, a):
        p = []; W0, W1 = .26, .29; B = [(-W0, .52, -.42), (W0, .52, -.42), (W1, .62, .42), (-W1, .62, .42)]; Tp = [(-W0, .92, -.46), (W0, .92, -.46), (W1, 1.0, .46), (-W1, 1.0, .46)]
        for i in range(4):
            j = (i + 1) % 4; b0, b1, t0, t1 = (np.array(q) for q in (B[i], B[j], Tp[i], Tp[j])); p.append(grid(lambda u, v: tuple((b0 + (b1 - b0) * u) * (1 - v) + (t0 + (t1 - t0) * u) * v), 1, 1, MESH, lambda u, v: (u * .9 * (.6 if i % 2 == 0 else 1), v * .42))); p.append(tube([Tp[i], Tp[j]], .010, seg(4, 3), CHROME))
        if not LOD: p += [grid(lambda u, v: (-W0 + 2 * W0 * u, .53 + .09 * v, -.42 + .84 * v), 1, 1, MESH, lambda u, v: (u * .5, v * .84))]
        p += [tube([(s * .24, .52, -.36), (s * .25, .14, -.40), (s * .27, .14, .40), (s * .27, .62, .42)], .013, seg(4, 3), CHROME) for s in (-1, 1)] + [tube([(-.29, 1.04, .54), (.29, 1.04, .54)], .019, seg(7, 4), RED_)] + [cyl(.055, .03, seg(9, 5), RUBBER, 'x').at(s * .26, .055, q) for s in (-1, 1) for q in (-.38, .38)]; m.add([q.rot('y', a).at(x, 0, z) for q in p])
    for i in range(seg(5, 3)): cart(0, i * (.27 if not LOD else .54), 0)
    cart(1.05, .5, 118); return m
ALL = [fountain, art0, art1, kiosk, bed, playground, pallets, drums, pipes, spool, carts]
