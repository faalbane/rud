"""Street furniture, one function per model, built twice (near, far). Origin = ground contact, front = -Z; the lamp arm points +X with its head 2 m from the foot, the signal arm -X with its heads facing +Z.
`cut` is the height at which a thing snaps when something large comes by: what is below stays as a stump, what is above flies."""
import math, random
import numpy as np
from geo import *
from geo import _ears
from surf import RECT
from leaves import CELL
from trees import foliage, thin_out, set_lod, bushy

GALV = M('#a7adb0', .46, .7, 'metal'); STEEL = M('#8d9396', .40, .8, 'metal'); ALU = M('#c3c7c9', .36, .8, 'metal'); CHROME = M('#dadcde', .18, 1.); RUBBER = M('#1a1b1c', .88); BLACK = M('#141517', .5); WHITE = M('#e2e1da', .48); DARK = M('#23282b', .5, .1, 'worn', wear=.35)
CONC = M('#9d9991', .88, 0, 'conc'); WOOD = M('#a98a66', .66, 0, 'wood'); WOODD = M('#80654a', .70, 0, 'wood'); POLE = M('#6f655a', .88, 0, 'wood'); SOIL = M('#3a2c20', .96, 0, 'conc'); GLASS = M('#8fa7a6', .06, 0, 'leaf', GLASS_); LAMPW = M('#f3ecdc', .3, 0, kind=LAMP); PT = lambda c, r=.42, w=.4, k=PLAIN: M(c, r, 0, 'worn', k, w); PL = lambda c, r=.5: M(c, r)
def page(name, rough=.42): r = RECT[name]; return M('#ffffff', rough, 0, 'pageA' if r[0] == 0 else 'pageB'), r[1:]
def pic(w, h, name, x=0, y=0, z=0, ry=0, rx=0, rough=.42, two=False):
    m, r = page(name, rough); p = decal(w, h, m, r, two); return [q.rot('x', rx).rot('y', ry).at(x, y, z) for q in (p if two else [p])]
def plate(poly, name, t=.004, back=None, rough=.4):
    """A cut metal sign, front -Z."""
    m, (u0, v0, u1, v1) = page(name, rough); Q = np.array(poly, float); lo, hi = Q.min(0), Q.max(0); T_ = _ears(poly); uv = lambda q: (u0 + (hi[0] - q[0]) / (hi[0] - lo[0]) * (u1 - u0), v0 + (hi[1] - q[1]) / (hi[1] - lo[1]) * (v1 - v0))
    F = Part([[(*Q[i], -t) for i in f[::-1]] for f in T_], m, None, [[uv(Q[i]) for i in f[::-1]] for f in T_]); b = GALV if back is None else back; B = Part([[(*Q[i], t) for i in f] for f in T_], b); n = len(Q); S = Part([x for i in range(n) for a, c in ((Q[i], Q[(i + 1) % n]),) for x in ([(*a, -t), (*c, -t), (*c, t)], [(*a, -t), (*c, t), (*a, t)])], b); mid = Q.mean(0)
    k = (S.N.mean(1) * (S.P.mean(1) - [*mid, 0])).sum(1) < 0; S.P[k] = S.P[k][:, ::-1]; S.N[k] = -S.N[k]; return [F, B] + ([] if LOD else [S])
OCT = lambda r: ring_pts(0, 0, r / math.cos(math.pi / 8), 8, 22.5, 382.5); BOX4 = lambda w, h: rect(-w / 2, -h / 2, w / 2, h / 2)
def bolts(m, r, y, n=4, a0=45, mat=None, s=.020):
    if not LOD: [m.add(cyl(s, .05, 6, mat if mat is not None else STEEL).at(r * math.cos(math.radians(a0 + 360 * i / n)), y, r * math.sin(math.radians(a0 + 360 * i / n)))) for i in range(n)]
def cards(m, C, F, size, cells, seed, up=None, shade=1.):
    rnd = np.random.default_rng(seed); C, F = np.array(C, float), np.array(F, float); n = len(C); F = F + rnd.normal(size=(n, 3)) * .3; F /= np.linalg.norm(F, axis=1, keepdims=True); U = rnd.normal(size=(n, 3)) * .5 + [0, 1, 0] if up is None else np.array(up, float); s = size * rnd.uniform(.8, 1.2, n); names = list(CELL); c = foliage(C, F, U, s, s, [names.index(cells[i]) for i in rnd.integers(0, len(cells), n)], rnd, .5, .4); c['ao'] = c['ao'] * shade; m.cards = c if not LOD else thin_out(c, .34, 1.6, rnd); return m

# ── lamps ────────────────────────────────────────────────────────────────────────────────────
def lampA():
    """Los Angeles, San Diego, Nevada: tapered steel, a curved arm, a cobra head."""
    m = Model('lampA', cut=.55); H = 8.55; m.add(box(.40, .035, .40, GALV, .008).at(0, .017, 0)); bolts(m, .20, .05); m.add(lathe([(.145, .03), (.105, 2.6), (.066, H - .3), (0, H - .28)], seg(10, 5), GALV, sharp=50)); m.add(lathe([(.17, .03), (.17, .07), (.148, .16)], seg(10, 5), GALV)) if not LOD else None
    arm = [(0, H - .85, 0), (.10, H - .42, 0), (.42, H - .16, 0), (.95, H - .03, 0), (1.62, H + .02, 0)]; m.add(tube(arm if not LOD else arm[::2], [.048, .046, .042, .038, .034][::seg(1, 2)], seg(8, 4), GALV))
    hd = lathe([(0, -.42), (.075, -.40), (.10, -.24), (.145, 0), (.155, .16), (.12, .32), (0, .38)], seg(14, 6), PL('#a9adae', .42), 'x', sharp=70).scale(1, .62, 1).warp(lambda V: np.stack([V[:, 0], np.where(V[:, 1] < -.035, -.035, V[:, 1]), V[:, 2]], 1), 50); m.add(hd.at(2.0, H + .045, 0))
    m.add(lathe([(0, -.055), (.07, -.045), (.115, 0)], seg(12, 6), LAMPW, sharp=80).scale(1.45, 1, 1).at(2.05, H + .012, 0))
    if not LOD: m.add(cyl(.04, .07, 8, PL('#3a4146')).at(1.88, H + .16, 0)); m.add(box(.13, .26, .02, GALV, .006).at(0, .62, -.135)); m.add(pic(.10, .055, 'plate', 0, 1.62, -.128)); m.add(lathe([(.072, H - .31), (.075, H - .29), (.05, H - .24), (0, H - .22)], 10, GALV))
    return m
def lampB():
    """New York, Paris: cast iron, fluted foot, a scroll for an arm and a glass drop."""
    m = Model('lampB', cut=1.05); H = 7.9; I = PT('#1f2b27', .48, .22); n = seg(16, 6)
    m.add(lathe([(.27, 0), (.27, .12), (.235, .16), (.235, .30), (.205, .36), (.185, .80), (.215, .88), (.215, .94), (.13, 1.04), (.11, 1.12), (.125, 1.16), (.095, 1.24), (.085, 3.3), (.105, 3.34), (.105, 3.42), (.078, 3.50), (.058, H - .4), (.085, H - .36), (.085, H - .26), (.05, H - .18), (0, H - .16)] if not LOD else [(.27, 0), (.21, .4), (.21, .94), (.09, 1.2), (.058, H - .3), (0, H - .28)], n, I))
    if not LOD: [m.add(tube([(.197 * math.cos(a), .37, .197 * math.sin(a)), (.180 * math.cos(a), .80, .180 * math.sin(a))], .017, 5, I, up=(1, 0, 0))) for a in np.arange(12) * math.pi / 6]
    arc = [(0, H - .4, 0), (.02, H + .25, 0)] + [(1.02 - 1.0 * math.cos(t), H + .30 + .72 * math.sin(t), 0) for t in np.linspace(.25, 2.72, seg(9, 4))] + [(2.0, H + .46, 0), (2.0, H + .34, 0)]; m.add(tube(arc, [.055] * 2 + [.045] * seg(9, 4) + [.034, .034], seg(8, 4), I))
    if not LOD: m.add(tube([(.06, H - .1, 0), (.42, H + .12, 0), (.62, H + .45, 0), (.52, H + .72, 0), (.30, H + .66, 0), (.28, H + .48, 0), (.40, H + .42, 0)], .022, 6, I)); m.add(tube([(1.02 + .30 * math.cos(t) * (1 - t * .09), H + .62 + .26 * math.sin(t) * (1 - t * .09), 0) for t in np.linspace(.4, 6.8, 16)], .018, 5, I))
    m.add(lathe([(.03, .32), (.10, .26), (.20, .10), (.235, .04), (.235, 0)][::-1], n, I).at(2.0, H + .04, 0)); m.add(lathe([(0, -.40), (.09, -.37), (.165, -.24), (.20, -.08), (.21, .04)], seg(14, 6), LAMPW, sharp=80).at(2.0, H + .02, 0)); m.add(ico(.035, 1, I).at(2.0, H - .41, 0)) if not LOD else None; return m
def lampC():
    """CERN, Tokyo: a square mast with a flat LED head and a second, lower one for the pavement."""
    m = Model('lampC', cut=.5); H = 8.5; G = M('#3b4145', .38, .5, 'metal'); m.add(box(.34, .03, .34, G, .008).at(0, .015, 0)); m.add(box(.15, H, .11, G, .012).at(0, H / 2, 0)); m.add(box(2.2, .06, .09, G, .012).rot('z', 2.5).at(1.10, H - .06, 0)); m.add(box(.72, .055, .30, G, .02).rot('z', 2.5).at(2.0, H - .05, 0)); m.add(box(.62, .012, .24, LAMPW).rot('z', 2.5).at(2.0, H - .086, 0))
    m.add(box(.62, .05, .09, G, .01).at(-.36, 4.55, 0)); m.add(box(.40, .045, .20, G, .014).at(-.52, 4.55, 0)); m.add(box(.34, .012, .15, LAMPW).at(-.52, 4.524, 0)); bolts(m, .19, .04)
    if not LOD: m.add(box(.10, .34, .015, G, .004).at(0, .75, -.06)); m.add(pic(.09, .05, 'plate', 0, 1.6, -.0585))
    return m

def head(m, x, y, z, ry, red, amb, grn, back=True):
    """Signal head facing -Z before turning."""
    K = PL('#17191a', .45); Y = PT('#c79a1c', .45, .15); f = lambda p: m.add([q.rot('y', ry).at(x, y, z) for q in (p if isinstance(p, list) else [p])]); n = seg(16, 6); f(box(.33, 1.02, .20, K if back else Y, .035)); f(box(.60, 1.30, .012, K).at(0, 0, .02)) if back else None
    for i, k in enumerate((red, amb, grn)):
        yy = .335 - .335 * i; f(lathe([(0, -.030), (.06, -.024), (.115, 0)], n, M(('#7a1410', '#7a4a0c', '#0f5a3c')[i], .18, 0, kind=k), 'z', sharp=80).rot('y', 180).at(0, yy, -.103))
        if not LOD: f(lathe([(.150, 0), (.146, .20)], 10, K, 'z', arc=(28, 332)).rot('y', 180).at(0, yy, -.10)); f(lathe([(.138, .20), (.142, 0)], 10, K, 'z', arc=(28, 332)).rot('y', 180).at(0, yy, -.10))
def signal():
    """Eight metres of arm over the road. Mast heads face +Z (streets running along Z), the one on the pole faces -X (the others)."""
    m = Model('signal', cut=.7); H = 6.5; L = 8.2; n = seg(12, 6); m.add(box(.52, .04, .52, GALV, .01).at(0, .02, 0)); bolts(m, .30, .06, 4, 45, None, .026); m.add(lathe([(.17, .04), (.125, H), (.10, H + .02), (0, H + .05)], n, GALV)); arm = [(0, H - .55, 0), (-1.0, H - .30, 0), (-3.2, H - .08, 0), (-L, H + .10, 0)]; m.add(tube(arm, [.105, .095, .078, .045], seg(10, 5), GALV, up=(0, 0, 1)))
    if not LOD: m.add(cyl(.15, .10, 10, GALV, 'x').at(-.13, H - .53, 0)); m.add(cyl(.045, .02, 8, GALV, 'x').at(-L, H + .10, 0))
    for x, y in ((-3.5, H - .07), (-7.0, H + .05)): head(m, x, y, .16, 180, RED, AMBER, GREEN); m.add(box(.10, .20, .16, GALV).at(x, y, .02))
    head(m, -.30, 3.55, 0, 90, RED2, AMBER2, GREEN2, False)
    if not LOD:
        for y in (3.95, 3.15): m.add(tube([(-.10, y, 0), (-.24, y, 0)], .022, 6, GALV))
        K = PL('#17191a', .45); m.add(box(.42, .42, .20, K, .03).at(0, 2.62, .28)); m.add(box(.34, .34, .012, M('#3a1a0c', .2, 0, kind=SCREEN)).at(0, 2.62, .384)); m.add(box(.10, .20, .07, PT('#c79a1c'), .015).at(0, 1.10, .16)); m.add(cyl(.028, .03, 10, STEEL, 'z').at(0, 1.09, .20)); m.add(cyl(.05, .10, 10, WHITE, bev=.015).at(-5.2, H + .34, 0)); m.add(tube([(-5.2, H, 0), (-5.2, H + .3, 0)], .02, 5, GALV)); m.add(box(.10, .30, .015, GALV, .004).at(0, .62, -.158))
    m.add(plate(BOX4(1.9, .32), 'street2') and [q.rot('y', 180).at(-1.75, H - .62, .06) for q in plate(BOX4(1.9, .32), 'street2')]); m.add([q.at(-1.75, H - .62, .045) for q in plate(BOX4(1.9, .32), 'street2')]) if not LOD else None; [m.add(tube([(x, H - .45, .05), (x, H - .15, .02)], .012, 4, GALV)) for x in (-1.05, -2.45)] if not LOD else None
    m.add(tube([(0, H, 0), (0, H + 1.6, 0), (-.18, H + 1.85, 0), (-.9, H + 1.95, 0), (-1.5, H + 1.96, 0)], [.075, .055, .05, .04, .034], seg(8, 4), GALV, up=(0, 0, 1))); m.add(lathe([(0, -.40), (.09, -.30), (.145, 0), (.15, .14), (0, .36)], seg(12, 5), PL('#a9adae', .42), 'x', sharp=70).scale(1, .5, 1).at(-1.75, H + 1.98, 0)); m.add(lathe([(0, -.05), (.11, 0)], seg(10, 5), LAMPW, sharp=80).scale(1.4, 1, 1).at(-1.78, H + 1.945, 0)); return m

# ── small things on the pavement ─────────────────────────────────────────────────────────────
def hydrant():
    m = Model('hydrant', cut=.09); R_ = PT('#a81c14', .38, .8); C = PT('#cfcabb', .4, .6); n = seg(18, 7); m.add(lathe([(.165, 0), (.165, .035), (.105, .045), (.10, .10), (.155, .105), (.155, .14), (.105, .15), (.100, .50), (.135, .515), (.135, .56), (.125, .575), (.112, .66), (.070, .735), (.035, .755), (.032, .81), (0, .815)] if not LOD else [(.16, 0), (.105, .1), (.10, .5), (.13, .54), (.07, .735), (0, .81)], n, ([R_] * 9 + [C] * 6) if not LOD else [R_] * 3 + [C] * 2))
    m.add(cyl(.062, .34, seg(12, 5), R_, 'x').at(0, .41, 0)); m.add(cyl(.074, .055, seg(12, 5), C, 'x', bev=.01).at(.185, .41, 0), mirror=True); m.add(cyl(.080, .15, seg(14, 6), R_, 'z').at(0, .37, -.11)); m.add(cyl(.096, .06, seg(14, 6), C, 'z', bev=.012).at(0, .37, -.205))
    if not LOD:
        bolts(m, .137, .125, 8, 22, C, .012); bolts(m, .122, .565, 8, 0, C, .010); [m.add(cyl(.020, .035, 5, C, a).at(*p)) for a, p in (('x', (.225, .41, 0)), ('x', (-.225, .41, 0)), ('z', (0, .37, -.25)))]
        for s in (1, -1): m.add(tube([(s * .19, .35, 0), (s * .175, .26, -.03), (s * .13, .24, -.05), (s * .10, .30, -.04)], .007, 4, STEEL))
    return m
def mailbox():
    m = Model('mailbox'); B = PT('#1d4a94', .36, .45); D = PT('#15366d', .4, .45); W, r = .52, .26; out = [(-r, .20), (r, .20), (r, .86)] + [(r * math.cos(a), .86 + r * math.sin(a)) for a in np.linspace(0, math.pi, seg(13, 5))[1:]]; m.add(prism(out, W, B, 'x', .016, sharp=38)); m.add([q.rot('y', 90 * s).at(-s * (W / 2 + .003), .66, 0) for s in (1, -1) for q in pic(.34, .22, 'mail')])
    for x in (.21, -.21):
        for z in (.20, -.20): m.add(prism([(-.045, 0), (.045, 0), (.032, .23), (-.032, .23)], .045, B, 'x').at(x, 0, z))
    if not LOD:
        t = math.radians(38); m.add(box(.44, .20, .016, D, .005).rot('x', 38).at(0, .86 + .262 * math.sin(math.radians(142)) + .02, -.262 * math.cos(t) - .006)); m.add(box(.36, .018, .035, STEEL, .006).rot('x', 38).at(0, 1.05, -.255)); m.add(box(.42, .40, .010, D, .004).at(0, .47, -.262)); m.add(cyl(.016, .02, 8, CHROME, 'z').at(0, .60, -.27)); m.add(pic(.13, .155, 'pickup', .12, .80, -.263)); m.add(box(.54, .022, .54, D, .006).at(0, .205, 0))
        for x in (.21, -.21): [m.add(cyl(.011, .02, 6, STEEL).at(x, .012, z)) for z in (.20, -.20)]
    return m
def bench():
    m = Model('bench'); W = 1.9; I = PT('#22282a', .5, .3); n = seg(5, 2)
    for i in range(n): m.add(plank(W, .034, .085 if not LOD else .20, WOOD if i % 3 else WOODD, .007).at(0, .452, -.19 + i * (.099 if not LOD else .22)))
    for i in range(seg(4, 1)): m.add(plank(W, .085 if not LOD else .34, .028, WOODD if i % 3 == 1 else WOOD, .007).rot('x', -11).at(0, (.565 + i * .105) if not LOD else .72, .232 + i * .020))
    side = [(-.25, 0), (-.20, 0), (-.175, .39), (.16, .39), (.21, 0), (.265, 0), (.235, .45), (.335, .93), (.295, .94), (.18, .455), (-.245, .43)]; [m.add(prism(side, .045, I, 'x', .006).at(x, 0, 0)) for x in ((-.86, 0, .86) if not LOD else (-.86, .86))]
    if not LOD:
        for x in (-.86, -.30, .30, .86): m.add(tube([(x, .46, -.21), (x, .62, -.215), (x, .665, -.16), (x, .665, .10), (x, .63, .235)], .017, 6, I))          # nobody lies down here
        for x in (-.86, .86): [m.add(cyl(.013, .012, 6, STEEL).at(x, .474, -.19 + i * .099)) for i in range(5)]
    return m
def meter():
    m = Model('meter', cut=.10); G = M('#565e63', .42, .55, 'metal'); n = seg(10, 5); m.add(cyl(.030, 1.06, n, GALV).at(0, .53, 0)); m.add(cyl(.075, .025, n, GALV).at(0, .012, 0)); m.add(box(.17, .23, .105, G, .028).at(0, 1.17, 0)); m.add(lathe([(.085, 0), (.082, .045), (.060, .09), (.025, .112), (0, .115)], seg(16, 6), G, sharp=70).scale(1, 1, .62).at(0, 1.275, 0)); m.add(pic(.105, .062, 'meter', 0, 1.30, -.0535, rx=-10))
    if not LOD: m.add(box(.125, .075, .012, BLACK, .004).rot('x', -10).at(0, 1.30, -.046)); m.add(box(.012, .032, .012, BLACK).at(.045, 1.15, -.054)); m.add(cyl(.018, .024, 9, CHROME, 'z').at(-.035, 1.15, -.06)); m.add(box(.13, .05, .006, PL('#d9a21c')).at(0, 1.02, -.034)); m.add(box(.10, .06, .006, ALU).at(0, 1.085, -.054)); m.add(cyl(.040, .05, 10, GALV).at(0, 1.035, 0))
    return m
def trash():
    m = Model('trash'); G = PT('#24402f', .46, .4); K = PL('#15181a', .7); n = seg(20, 8); m.add(lathe([(.21, .06), (.235, .80), (0, .70)], n, [K, K])); m.add(torus(.285, .016, n, seg(6, 3), G).at(0, .86, 0)); m.add(torus(.245, .014, n, seg(6, 3), G).at(0, .10, 0)); m.add(lathe([(.30, .86), (.30, .90), (.17, .985), (.155, .985), (.155, .93)], n, G)); m.add(cyl(.10, .06, seg(10, 5), K).at(0, .03, 0))
    k = seg(24, 8)
    for i in range(k): a = 360 * i / k; m.add(prism([(-.017, .09), (.017, .09), (.019, .86), (-.019, .86)] if not LOD else [(-.05, .09), (.05, .09), (.055, .86), (-.055, .86)], .007, G, 'z').warp(lambda V: V + np.stack([V[:, 0] * 0, V[:, 0] * 0, .245 + (V[:, 1] - .09) * .055], 1), 40).rot('y', a))
    if not LOD: rnd = random.Random(2); [m.add(ico(s, 1, PL(c, .8)).warp(lambda V: V * (1 + .25 * np.sin(V[:, [1, 2, 0]] * 60))).at(x, .90, z)) for x, z, c, s in ((.05, .04, '#d8d2c4', .065), (-.07, -.03, '#a8472e', .055), (.02, -.09, '#e6e2d8', .05))]; m.add(lathe([(.034, 0), (.044, .13), (.047, .135), (0, .135)], 10, WHITE).rot('z', 34).at(-.02, .92, .06))
    return m
def planter():
    m = Model('planter'); m.add(box(1.5, .50, .62, CONC, .035).warp(lambda V: np.stack([V[:, 0] * (1.0 + .12 * V[:, 1]), V[:, 1], V[:, 2] * (1.0 + .22 * V[:, 1])], 1), 45).at(0, .27, 0)); m.add(box(1.40, .03, .54, SOIL).at(0, .505, 0)); m.add(box(1.30, .05, .46, PL('#4b4a46', .9)).at(0, .02, 0)); rnd = np.random.default_rng(3); C, F = [], []
    for i in range(52): a, e = rnd.random() * 6.28, rnd.uniform(.2, 1.4); d = np.array([math.cos(a) * math.cos(e), math.sin(e), math.sin(a) * math.cos(e)]); c = np.array([(-.46, 0, .46)[i % 3], .55, 0]); C.append(c + d * [.27, .27, .22]); F.append(d + [0, .3, 0])
    cards(m, C, F, .185, ['small'], 5)
    if not LOD: [m.add(ico(.024, 0, PL(('#c9405c', '#e2b93c', '#ece6de')[i % 3], .6)).scale(1, .7, 1).at(rnd.uniform(-.68, .68), .74 + rnd.uniform(-.05, .12), rnd.uniform(-.22, .22))) for i in range(26)]
    return m
def scooter():
    m = Model('scooter'); G, K, q = PL('#6fae2e', .35), M('#22262a', .42, .3), []; q += [box(.155, .045, .60, K, .014).at(0, .135, .05), box(.135, .010, .48, PL('#3b3e41', .92)).at(0, .162, .05)]
    for z in (-.46, .46): q += [torus(.092, .024, seg(20, 8), seg(7, 4), RUBBER, 'x').at(0, .116, z), cyl(.074, .030, seg(12, 6), G, 'x').at(0, .116, z)]
    q += [tube([(0, .14, -.24), (0, .20, -.34), (0, .33, -.405)], .030, seg(8, 4), K), tube([(0, .12, -.46), (0, .30, -.42), (0, 1.10, -.30)], [.02, .030, .024], seg(9, 4), G), tube([(-.24, 1.075, -.27), (0, 1.11, -.30), (.24, 1.075, -.27)], .014, seg(7, 4), K)]
    if not LOD: q += [tube([(s * .14, 1.09, -.285), (s * .245, 1.075, -.268)], .019, 7, RUBBER) for s in (1, -1)] + [box(.09, .02, .055, BLACK, .005).at(0, 1.13, -.29), box(.05, .035, .02, M('#e8e8e0', .2)).at(0, 1.03, -.345), box(.05, .02, .015, M('#8a1410', .3)).at(0, .20, .575), tube([(0, .245, .40), (0, .262, .47), (0, .22, .57)], .012, 4, K, sx=5.), tube([(.03, .12, .16), (.10, .01, .22)], .008, 5, STEEL), box(.09, .22, .05, K, .012).at(0, .70, -.35)] + pic(.075, .038, 'scooter', 0, 1.142, -.29, rx=78)
    [m.add(p.rot('z', -5)) for p in q]; return m

# ── the larger ones ──────────────────────────────────────────────────────────────────────────
def parasol(m, y, Rr, rise, cols, n, val, pole):
    """Fabric stretched over ribs: sags between them."""
    k = seg(4, 2); L = seg(3, 2); P = lambda r, a: (r * math.sin(a), y + rise * (1 - r / Rr) ** .82 - .05 * Rr * math.sin(math.pi * min(r / Rr, 1)) * abs(math.sin(a * n / 2)), r * math.cos(a))
    for i in range(n):
        a, b = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n; c = cols[i % len(cols)]; m.add(grid(lambda u, v: P(max(Rr * u, .02), a + (b - a) * v), k, L, c, two=True, sharp=30)); m.add(grid(lambda u, v: (lambda p: (p[0] * 1.002, p[1] - val * u * (1 - .25 * math.sin(math.pi * v)), p[2] * 1.002))(P(Rr, a + (b - a) * v)), 1, L, c, two=True, sharp=30)) if not LOD else None
        if not LOD: m.add(tube([(0, y + rise * .50, 0), tuple(np.array(P(Rr * .62, a)) - [0, .03, 0])], .007, 4, STEEL)); m.add(tube([tuple(np.array(P(Rr * t, a)) - [0, .012, 0]) for t in (.05, .5, 1.)], .006, 3, STEEL))
    m.add(lathe([(.03, -.02), (.035, .03), (.012, .07), (0, .075)], seg(8, 4), pole).at(0, y + rise, 0))
def hotdog():
    m = Model('hotdog'); R_, Y, K = PT('#b3241b', .36, .3), PL('#e0a92a', .4), BLACK; IN = M('#c9cdcf', .28, .9, 'metal'); m.add(box(.80, .60, 1.46, IN, .03).at(0, .72, 0)); m.add(box(.86, .035, 1.62, IN, .010).at(0, 1.035, 0)); m.add([q.rot('y', 90 * s).at(-s * .4035, .76, 0) for s in (1, -1) for q in pic(1.30, .44, 'dogs')])
    for x in (.45, -.45):
        m.add(torus(.235, .024, seg(24, 10), seg(5, 4), RUBBER, 'x').at(x, .26, .30)); m.add(cyl(.045, .07, seg(10, 5), CHROME, 'x').at(x, .26, .30)); m.add(torus(.212, .010, seg(24, 10), seg(4, 3), CHROME, 'x').at(x, .26, .30))
        if not LOD: [m.add(tube([(x, .26, .30), (x, .26 + .21 * math.sin(a), .30 + .21 * math.cos(a))], .006, 3, CHROME)) for a in np.arange(10) * .6283]
    m.add(torus(.075, .025, seg(14, 6), seg(6, 3), RUBBER, 'x').at(0, .10, -.58)); m.add(tube([(0, .12, -.58), (0, .45, -.55)], .022, 6, STEEL)); m.add(tube([(.25, 1.0, 0), (.25, 2.30, 0)], .020, seg(8, 4), STEEL)); K0 = len(m.parts); parasol(m, 2.02, 1.02, .36, (R_, Y), 8, .11, STEEL); [p.at(.25, 0, 0) for p in m.parts[K0:]]
    m.add(box(.62, .17, .56, IN, .02).at(0, 1.135, -.36)); m.add(box(.54, .012, .48, M('#4a2c18', .35)).at(0, 1.224, -.36)); bun, dog = PL('#c08443', .6), PL('#8c3520', .32); [m.add(tube([(-.19, 1.25, z), (.19, 1.25, z)], .024, seg(7, 4), dog)) for z in (-.52, -.44, -.36, -.28)] if not LOD else None
    m.add([q.at(0, 1.62, .55) for q in (tube([(-.40, .05, .075), (-.30, 0, .09), (.30, 0, .09), (.40, .05, .075)], [.05, .09, .09, .05], seg(10, 5), bun), tube([(-.40, .05, -.075), (-.30, 0, -.09), (.30, 0, -.09), (.40, .05, -.075)], [.05, .09, .09, .05], seg(10, 5), bun), tube([(-.50, .13, 0), (-.40, .075, 0), (0, .05, 0), (.40, .075, 0), (.50, .13, 0)], [.045, .07, .072, .07, .045], seg(10, 5), dog))]); m.add(tube([(0, 1.05, .55), (0, 1.56, .55)], .020, 6, STEEL))
    if not LOD:
        m.add(tube([(-.36 + i * .045, 1.745 + abs(i - 8) * .0035, .55 + .028 * (1 if i % 2 else -1)) for i in range(17)], .010, 5, Y)); [m.add(lathe([(.032, 0), (.034, .12), (.012, .155), (.005, .20), (0, .20)], 9, c).at(.28, 1.053, .10 + i * .10)) for i, c in enumerate((R_, Y, PL('#4d7a3a')))]; m.add(tube([(-.32, .95, .73), (-.32, 1.0, .98), (.32, 1.0, .98), (.32, .95, .73)], .016, 7, CHROME)); m.add(box(.34, .02, .60, IN, .006).at(-.58, .98, .20)); m.add(pic(.30, .29, 'dogmenu', 0, .74, -.735)); m.add(cyl(.10, .20, 12, IN).at(-.20, 1.15, .30)); m.add(box(.18, .14, .24, WHITE, .01).at(.02, 1.12, .45)); m.add(cyl(.13, .34, 12, M('#8f9a9c', .4, .5)).at(0, .30, .02))
    return m
def tubeman():
    """Bends in the vertex shader; the fan box stays."""
    m = Model('tubeman', mode=2); c1, c2 = PL('#d8551c', .55), PL('#e3b32c', .55); n = seg(16, 7); k = seg(26, 12); top = 6.2; m.add(box(.90, .58, .90, PT('#2b3034', .5, .4), .04).at(0, .29, 0)); m.add(lathe([(.40, 0), (.36, .12), (.32, .12)], n, BLACK).at(0, .58, 0))
    if not LOD: m.add(torus(.30, .012, 16, 4, STEEL, 'z').at(0, .29, -.455)); [m.add(tube([(-.28, .29 + d, -.458), (.28, .29 + d, -.458)], .006, 3, STEEL)) for d in (-.18, -.09, 0, .09, .18)]
    rad = lambda t: .30 - .035 * t + (.045 if .70 < t < .92 else 0) + .006 * math.sin(t * 60); b = lathe([(rad(i / k), .68 + (top - .68) * i / k) for i in range(k + 1)] + [(.17, top + .15), (0, top + .19)], n, [c2 if .30 < i / k < .38 or i >= k else c1 for i in range(k + 2)], sharp=80); m.add(b)
    for x in (.115, -.115): m.add(ico(.075, seg(1, 0), WHITE).scale(1, 1.25, .35).at(x, 5.10, -.325)); m.add(ico(.034, 1, BLACK).scale(1, 1.2, .35).at(x + .01, 5.08, -.352)) if not LOD else None
    m.add(tube([(.17 * math.cos(a), 4.86 + .12 * math.sin(a), -.315 - .02 * abs(math.cos(a))) for a in np.linspace(math.pi * 1.08, math.pi * 1.92, seg(9, 4))], .022, seg(5, 3), BLACK))
    for s in (1, -1): m.add(tube([(s * .20, 3.95, 0), (s * .55, 4.12, 0), (s * .95, 4.42, .02), (s * 1.35, 4.92, .05), (s * 1.55, 5.45, .08)], [.13, .125, .12, .115, .10], seg(10, 5), c1)); [m.add(tube([(s * 1.55, 5.42, .08), (s * 1.60 + a * .16, 5.72, .08 + a * .2), (s * 1.60 + a * .34, 5.92, .08 + a * .3)], [.034, .026, .008], seg(5, 3), c2)) for a in np.linspace(-.7, .7, seg(5, 3))]
    for i in range(seg(11, 5)): a = 2 * math.pi * i / seg(11, 5); m.add(tube([(.12 * math.cos(a), top + .10, .12 * math.sin(a)), (.25 * math.cos(a), top + .46, .25 * math.sin(a)), (.42 * math.cos(a), top + .56, .42 * math.sin(a))], [.034, .028, .010], seg(5, 3), c2))
    return m
def umbrella():
    m = Model('umbrella'); g, w = M('#2c6a50', .72, 0), M('#dcd5c4', .72); parasol(m, 2.12, 1.35, .44, (g, w), 8, .15, WOOD); m.add(tube([(0, .06, 0), (0, 2.60, 0)], .022, seg(8, 4), WOOD)); m.add(cyl(.25, .07, seg(18, 8), CONC, bev=.015).at(0, .035, 0)); m.add(cyl(.40, .022, seg(26, 10), M('#c9cbc7', .32, .4, 'metal'), bev=.006).at(0, .735, 0)); m.add(cyl(.032, .68, seg(8, 4), STEEL).at(0, .38, 0)); m.add(torus(.40, .010, seg(26, 10), 4, STEEL).at(0, .735, 0)) if not LOD else None; I = PT('#2a3033', .45, .2); al = M('#b9bdbf', .34, .8, 'metal')
    for r in (20, 205):
        c = [tube([(s * .19, 0, .42), (s * .19, .44, .44), (s * .19, .45, .80), (s * .17, .88, .87), (0, .90, .885)], .011, seg(5, 3), al) for s in (1, -1)] + [tube([(s * .19, 0, .84), (s * .19, .45, .78)], .011, seg(6, 3), al) for s in (1, -1)] + ([plank(.37, .016, .058, WOOD, 0).at(0, .455, .46 + i * .068) for i in range(6)] + [plank(.35, .055, .014, WOOD, 0).rot('x', -9).at(0, .64 + i * .075, .825 + i * .013) for i in range(4)] if not LOD else [box(.37, .02, .38, WOOD).at(0, .455, .62), box(.35, .28, .02, WOOD).at(0, .75, .84)]); [m.add(p.rot('y', r)) for p in c]
    if not LOD: m.add(lathe([(.022, 0), (.034, .05), (.036, .07), (.032, .07), (.02, .01)], 12, WHITE).at(.17, .748, .10)); m.add(cyl(.066, .008, 14, WHITE, bev=.003).at(.17, .75, .10)); m.add(pic(.17, .22, 'front', -.13, .752, -.06, rx=90, ry=24)); m.add(cyl(.032, .003, 10, PL('#3a2114', .2)).at(.17, .806, .10))
    return m
def portapotty():
    m = Model('portapotty'); B, D, W = PL('#2b7396', .5), PL('#205a76', .5), PL('#d5d6cf', .5); H = 2.1; m.add(box(1.18, .12, 1.18, PL('#3c4144', .8), .01).at(0, .06, 0)); m.add(box(1.08, H - .12, 1.08, B, .03).at(0, (H + .12) / 2, 0)); m.add(box(.84, 1.84, .03, W, .012).at(0, 1.08, -.545)); r = prism([(-.62, 0), (.62, 0), (.60, .06), (.32, .24), (-.32, .24), (-.60, .06)], 1.24, W, 'x', .02).at(0, H, 0); m.add(r); m.add(cyl(.045, .52, seg(10, 5), W).at(.36, H + .36, .36)); m.add(lathe([(.075, 0), (.075, .03), (0, .08)], seg(10, 5), W).at(.36, H + .62, .36))
    for a in (0, 90, 180, 270):
        if a: [m.add([q.rot('y', a) for q in [box(.10 if not LOD else .5, 1.46, .035, D).at(-.38 + i * .19 if not LOD else 0, .98, -.545)]]) for i in range(seg(5, 1))]
        if not LOD: [m.add(box(.80, .022, .02, BLACK).at(0, 1.80 + i * .055, -.545).rot('y', a)) for i in range(4 if a else 0)]
        for s in (1,): m.add(box(.07, H - .14, .07, D, .012).at(.535, H / 2 + .05, .535).rot('y', a))
    if not LOD: m.add(pic(.26, .112, 'vacant', -.18, 1.32, -.562)); m.add(box(.05, .15, .045, STEEL, .01).at(-.34, 1.12, -.575)); [m.add(cyl(.016, .11, 8, STEEL).at(.42, y, -.565)) for y in (.40, 1.08, 1.76)]; m.add(box(.50, .22, .006, D).at(0, 1.66, -.5625)); m.add(cyl(.040, .008, 14, W, 'z').at(0, 1.725, -.567)); m.add(prism([(-.05, 1.56), (.05, 1.56), (.035, 1.675), (-.035, 1.675)], .008, W, 'z').at(0, 0, -.567))
    return m
def billboardpost():
    """City information panel: a paper poster each way behind glass."""
    m = Model('billboardpost'); W, H = 1.34, 3.05; K = M('#2b3033', .34, .6, 'metal'); m.add(box(W, H - .22, .26, K, .03).at(0, .22 + (H - .22) / 2, 0)); m.add(box(W + .12, .22, .42, CONC, .02).at(0, .11, 0)); m.add(box(W + .04, .05, .30, ALU, .01).at(0, H + .01, 0))
    for n, a in (('ad1', 0), ('ad0', 180)): m.add([q.at(0, 1.66, -.137).rot('y', a) for q in pic(1.14, 1.92, n)]); [m.add(box(*s, ALU, .004).at(*t).rot('y', a)) for s, t in (((1.24, .045, .02), (0, 2.645, -.134)), ((1.24, .045, .02), (0, .675, -.134)), ((.045, 2.0, .02), (.60, 1.66, -.134)), ((.045, 2.0, .02), (-.60, 1.66, -.134)))] if not LOD else None
    return m

def signpost(name, poly, sign, h=2.2, extra=None, blades=False):
    def f():
        m = Model(name, cut=.12); U_ = GALV; m.add(prism([(-.030, -.004), (.030, -.004), (.030, .026), (.022, .026), (.022, .006), (-.022, .006), (-.022, .026), (-.030, .026)] if not LOD else rect(-.03, -.004, .03, .02), h + .45, U_, 'y').at(0, (h + .45) / 2, .012))
        if blades: [m.add([q.rot('y', a).at(0, h + y, 0) for q in plate(BOX4(.92, .155), n) + [r.rot('y', 180) for r in plate(BOX4(.92, .155), n)]]) for a, y, n in ((0, .52, 'street0'), (90, .69, 'street1'))]
        else: m.add([q.at(0, h, -.012) for q in plate(poly, sign)])
        if not LOD: [m.add(cyl(.009, .012, 6, STEEL, 'z').at(0, h + y, -.02)) for y in ((-.12, .12) if not blades else ())]
        if extra and not LOD: extra(m)
        return m
    return f
SIGNS = [signpost('sign_nopark', BOX4(.30, .45), 'nopark'), signpost('sign_speed', BOX4(.60, .78), 'speed', 2.45), signpost('sign_oneway', BOX4(.90, .30), 'oneway', 2.5), signpost('sign_evac', ring_pts(0, 0, .30, 20), 'evac', 2.45), signpost('sign_stop', OCT(.375), 'stop', 2.35), signpost('sign_street', None, None, 2.35, blades=True), signpost('sign_bus', BOX4(.42, .78), 'bus', 2.5), signpost('sign_detour', BOX4(.90, .30), 'detour', 1.9)]

# ── what nobody pays for ─────────────────────────────────────────────────────────────────────
def bollard():
    m = Model('bollard'); I = PT('#2a3135', .45, .35); m.add(lathe([(.10, 0), (.10, .05), (.065, .09), (.060, .80), (.075, .82), (.075, .88), (.045, .93), (0, .945)], seg(16, 6), I)); m.add(lathe([(.0625, .70), (.0618, .77)], seg(16, 6), WHITE)); return m
def rack():
    m = Model('rack'); path = [(-.38, 0, 0), (-.38, .66, 0)] + [(-.38 * math.cos(a), .66 + .20 * math.sin(a), 0) for a in np.linspace(.3, math.pi - .3, seg(7, 3))] + [(.38, .66, 0), (.38, 0, 0)]; m.add(tube(path, .026, seg(9, 4), GALV, up=(0, 0, 1))); [m.add(cyl(.065, .012, 10, GALV).at(x, .006, 0)) for x in (-.38, .38)] if not LOD else None; return m
def bike():
    """Locked to nothing in particular."""
    m = Model('bike'); F = M('#ffffff', .32, .1, 'worn', TINT, .2); K = BLACK; q = []; A, B, S_, H_, T_ = (0, .34, .52), (0, .29, .08), (0, .86, .24), (0, .86, -.30), (0, .74, -.335)
    for z in (.52, -.52): q += [torus(.325, .017, seg(26, 12), seg(5, 3), RUBBER, 'x').at(0, .34, z), torus(.306, .008, seg(26, 12), 3, ALU, 'x').at(0, .34, z), cyl(.022, .09, 8, STEEL, 'x').at(0, .34, z)] + ([tube([(0, .34, z), (0, .34 + .30 * math.sin(a), z + .30 * math.cos(a))], .0022, 3, STEEL) for a in np.arange(14) * .4488] if not LOD else [])
    q += [tube([a, b], r, seg(7, 4), F) for a, b, r in ((B, S_, .016), (S_, H_, .015), (B, T_, .019), (S_, A, .009), (B, A, .010))] + [tube([(0, .92, -.28), T_, (0, .52, -.42), (0, .34, -.52)], .014, seg(6, 4), F), tube([S_, (0, .95, .265)], .013, 6, STEEL), box(.13, .05, .26, K, .02).at(0, .97, .28), tube([(-.29, 1.0, -.20), (-.20, 1.02, -.32), (0, 1.0, -.33), (.20, 1.02, -.32), (.29, 1.0, -.20)], .012, seg(6, 3), K), tube([(0, .92, -.28), (0, 1.0, -.33)], .013, 5, STEEL), cyl(.09, .008, seg(16, 6), STEEL, 'x').at(.05, .29, .08)]
    if not LOD: q += [tube([(.05, .38, .08), (.05, .375, .52)], .004, 3, K), tube([(.05, .20, .08), (.05, .305, .52)], .004, 3, K), tube([(.06, .29, .08), (.07, .14, .02)], .008, 4, STEEL), tube([(-.06, .29, .08), (-.07, .44, .14)], .008, 4, STEEL), box(.09, .02, .06, K).at(.11, .13, .02), box(.09, .02, .06, K).at(-.11, .45, .14)]
    [m.add(p) for p in q]; return m
def newsrow():
    m = Model('newsrow')
    for i, (n, c, x, a) in enumerate((('news0', '#9c1f22', -.52, 2), ('news1', '#1f4a83', 0, -3), ('news3', '#165a43', .53, 4))):
        B = PT(c, .4, .55); f = lambda p: m.add([q.rot('y', a).at(x, 0, 0) for q in (p if isinstance(p, list) else [p])]); f(box(.44, .62, .40, B, .02).at(0, .74, 0)); f(prism([(-.20, 1.05), (.20, 1.05), (.20, 1.24), (-.12, 1.24)], .44, B, 'x', .012)); f(pic(.40, .42, n, 0, .74, -.203)); f(box(.30, .36, .30, PT('#25292c', .6, .4), .01).at(0, .25, 0)); f(box(.40, .03, .36, PT('#25292c', .6, .4)).at(0, .02, 0))
        if not LOD: f(box(.16, .15, .05, STEEL, .008).at(0, 1.16, -.165)); f(box(.012, .04, .012, BLACK).at(.03, 1.17, -.192)); f(tube([(-.12, .99, -.21), (-.12, 1.0, -.235), (.12, 1.0, -.235), (.12, .99, -.21)], .008, 5, STEEL))
    return m
def cabinet():
    """The grey box that runs the crossing."""
    m = Model('cabinet'); G = PT('#9ba39e', .48, .4); m.add(box(.98, .12, .62, CONC, .01).at(0, .06, 0)); m.add(box(.86, 1.32, .50, G, .02).at(0, .78, 0)); m.add(prism([(-.29, 0), (.29, 0), (.27, .05), (-.27, .09)], .94, G, 'x', .01).at(0, 1.44, 0))
    if not LOD: m.add(box(.78, 1.16, .014, G, .006).at(0, .80, -.255)); m.add(box(.03, .16, .03, STEEL, .008).at(-.33, .86, -.275)); [m.add(box(.46, .010, .012, BLACK).at(0, 1.18 + i * .03, -.264)) for i in range(5)]; [m.add(cyl(.012, .09, 7, STEEL).at(.40, y, -.255)) for y in (.40, .80, 1.20)]
    m.add(pic(.20, .18, 'volt', .22, .98, -.264)); m.add(pic(.24, .24, 'cable', -.12, .56, -.264)); return m
def shelter():
    """Bus shelter, 4 m: glass at the back and one end, a bench, and the end panel sells something."""
    m = Model('shelter'); K = M('#33393c', .36, .55, 'metal'); W, D, H = 4.0, 1.45, 2.45
    for x in (-W / 2, 0, W / 2): m.add(box(.08, H, .08, K, .010).at(x, H / 2, D / 2)); 
    for x in (-W / 2, W / 2): m.add(box(.08, H, .08, K, .010).at(x, H / 2, -D / 2 + .25))
    m.add(box(W + .30, .10, D + .35, K, .025).at(0, H + .05, -.06)); m.add(box(W + .1, .02, D + .15, WHITE).at(0, H - .005, -.06)); m.add(box(W, .05, .05, K).at(0, .22, D / 2)); m.add(box(W, .05, .05, K).at(0, 2.02, D / 2)); m.add(box(.05, .05, D - .3, K).at(-W / 2, .22, .1)); m.add(box(1.9, .04, .36, WOOD, .01).at(-.55, .47, .42)); [m.add(box(.05, .46, .30, K).at(x, .23, .42)) for x in (-1.3, .2)]
    g = lambda w, h, x, y, z, a: m.add([q.rot('y', a).at(x, y, z) for q in grid(lambda u, v: ((.5 - u) * w, (v - .5) * h, 0), 2, 1, GLASS, lambda u, v: (u, v), two=False)] if isinstance(grid(lambda u, v: (u, v, 0), 1, 1, GLASS), list) else grid(lambda u, v: ((.5 - u) * w, (v - .5) * h, 0), 2, 1, GLASS, lambda u, v: (u, v)).rot('y', a).at(x, y, z)); g(1.90, 1.74, -1.0, 1.12, D / 2, 0); g(1.90, 1.74, 1.0, 1.12, D / 2, 0); g(1.08, 1.74, -W / 2, 1.12, .12, 90)
    m.add(box(.20, 2.1, 1.24, K, .02).at(W / 2, 1.16, .10)); m.add([q.rot('y', a).at(W / 2 + s * .104, 1.22, .10) for a, s, n in ((-90, 1, 'ad2'), (90, -1, 'ad0')) for q in pic(1.08, 1.80, n)]); m.add(box(1.0, .22, .05, K, .01).at(-1.2, 2.24, -D / 2 + .05))
    if not LOD: m.add(pic(.60, .83, 'order', -1.55, 1.42, D / 2 - .02)); [m.add(cyl(.02, .03, 7, STEEL, 'z').at(x, y, D / 2 - .03)) for x in (-1.88, -.12, .12, 1.88) for y in (.5, 1.75)]
    return m
def pole():
    """Wooden utility pole, eleven metres, with a transformer nobody has looked at since it was put up."""
    m = Model('pole', cut=1.3); H = 11.; m.add(lathe([(.17, -.05), (.145, 3.), (.105, H), (0, H + .02)], seg(12, 6), POLE, sharp=80)); 
    for y, w in ((H - .55, 2.4), (H - 1.45, 1.8)): m.add(plank(.10, .12, w, POLE, .008).at(.13, y, 0)); [m.add(lathe([(.012, 0), (.012, .09), (.045, .10), (.05, .15), (.03, .20), (0, .21)], seg(9, 4), M('#5a4438', .25)).at(.13, y + .06, z)) for z in (np.linspace(-w / 2 + .12, w / 2 - .12, 4) if y > H - 1 else (-w / 2 + .12, w / 2 - .12))]
    G = PT('#8e9896', .5, .6); m.add(cyl(.24, .82, seg(16, 7), G, bev=.02).at(-.40, H - 2.6, 0)); m.add(lathe([(.25, 0), (.20, .07), (0, .10)], seg(16, 7), G).at(-.40, H - 2.19, 0)); m.add(box(.18, .08, .10, STEEL).at(-.16, H - 2.4, 0)); m.add(box(.18, .08, .10, STEEL).at(-.16, H - 2.8, 0))
    if not LOD:
        [m.add(lathe([(.018, 0), (.032, .02), (.032, .05), (.018, .07), (.032, .09), (.018, .16), (0, .17)], 8, M('#5a4438', .25)).at(-.40 + x, H - 2.12, 0)) for x in (-.09, .09)]; m.add(tube([(-.31, H - 1.95, 0), (-.25, H - 1.6, .1), (.05, H - 1.35, .35), (.13, H - 1.3, .78)], .009, 4, BLACK)); m.add(tube([(.15, .1, .06), (.13, 2.8, .05), (.12, 5.2, .05)], .022, 6, GALV)); m.add(box(.012, .16, .10, ALU).at(-.16, 1.75, 0)); [m.add(tube([(.13, y + dy, s * w), (.05, y - .45, s * .06)], .014, 4, STEEL)) for y, w, dy in ((H - .55, .62, -.05), (H - 1.45, .5, -.05)) for s in (1, -1)]
    return m
def cone():
    m = Model('cone'); O = PL('#d95318', .55); W = M('#d8d8d2', .35); m.add(box(.36, .03, .36, PL('#1d1e1f', .85), .008).at(0, .015, 0)); m.add(lathe([(.135, .03), (.098, .27), (.076, .41), (.066, .475), (.052, .56), (.030, .71), (.022, .715), (0, .70)], seg(18, 7), [O, W, O, W, O, O, BLACK], sharp=40)); return m
def barrier():
    """Two trestles and a striped board, and a lamp that blinks on."""
    m = Model('barrier'); m.add([q for y in (.92, .56) for q in ([box(1.8, .20, .025, WHITE, .004).at(0, y, 0)] + [r.at(0, y, -.0135) for r in pic(1.79, .195, 'stripes')] + [r.rot('y', 180).at(0, y, .0135) for r in pic(1.79, .195, 'stripes')])])
    for x in (-.72, .72): m.add([tube([(x, 0, -.30), (x, 1.02, -.025)], .020, seg(6, 4), GALV), tube([(x, 0, .30), (x, 1.02, .025)], .020, seg(6, 4), GALV), box(.05, .03, .62, RUBBER).at(x, .015, 0)]); m.add(tube([(x, .20, -.24), (x, .20, .24)], .010, 4, GALV)) if not LOD else None
    m.add(box(.13, .15, .07, PL('#d9a21c'), .015).at(-.72, 1.10, 0)); m.add(cyl(.075, .05, seg(14, 6), M('#d98a1a', .2, 0, kind=BEACON), 'z', bev=.01).at(-.72, 1.24, 0)); return m
def closed():
    m = Model('closed'); W, H = 2.44, .92; m.add([box(W, H, .03, WHITE, .004).at(0, 1.25, 0)] + [q.at(0, 1.25, -.017) for q in pic(W - .02, H - .02, 'closed')] + [q.rot('y', 180).at(0, 1.25, .017) for q in pic(W - .02, H - .02, 'closed')]); m.add([box(W, .20, .025, WHITE, .004).at(0, .55, 0)] + [q.at(0, .55, -.0135) for q in pic(W - .01, .195, 'stripes')] + [q.rot('y', 180).at(0, .55, .0135) for q in pic(W - .01, .195, 'stripes')])
    for x in (-.9, .9): m.add(box(.06, 1.66, .06, GALV).at(x, .85, .05)); m.add(box(.06, .06, 1.3, GALV).at(x, .03, 0)); m.add(tube([(x, .05, .55), (x, .85, .08)], .02, 5, GALV)); m.add(ico(.17, 1, PL('#7b5a34', .95)).scale(1.25, .55, 1.6).at(x, .12, -.42)); m.add(cyl(.075, .05, seg(14, 6), M('#d98a1a', .2, 0, kind=BEACON), 'z', bev=.01).at(x, 1.80, .03))
    return m
def suitcase():
    m = Model('suitcase'); C = M('#ffffff', .4, 0, 'worn', TINT, .12); K = BLACK; m.add(box(.44, .62, .25, C, .05).at(0, .37, 0)); [m.add(box(.012, .52, .258, C, .004).at(x, .37, 0)) for x in ((-.15, -.075, 0, .075, .15) if not LOD else ())]
    for x in (-.17, .17): [m.add(cyl(.030, .024, seg(10, 5), RUBBER, 'x').at(x, .030, z)) for z in (-.09, .09)]; m.add(tube([(x * .55, .66, .09), (x * .55, 1.02, .09)], .008, seg(6, 3), ALU))
    m.add(tube([(-.10, 1.02, .09), (.10, 1.02, .09)], .016, seg(7, 4), K)); m.add(box(.448, .62, .010, K, .002).at(0, .37, 0)) if not LOD else None
    if not LOD: m.add(pic(.125, .060, 'tag', .03, .50, -.1275)); m.add(tube([(-.07, .685, 0), (-.06, .715, 0), (.06, .715, 0), (.07, .685, 0)], .010, 5, K))
    return m
def parcel():
    m = Model('parcel'); m.add([q.rot('y', a).at(x, y, z) for (w, h, d, x, y, z, a) in ((.52, .38, .40, 0, .19, 0, 8), (.36, .28, .30, -.03, .52, .02, -14), (.40, .30, .34, .50, .15, .08, 30)) for q in [box(w, h, d, M('#a87f52', .85, 0, 'conc'), .006), box(.06, h + .002, d + .002, M('#c9a873', .4))] + pic(w * .55, h * .55, 'parcel', 0, 0, -d / 2 - .002)]); return m
def bags():
    m = Model('bags'); K = M('#15171a', .32); rnd = np.random.default_rng(4); [m.add(ico(r, seg(2, 1), K).warp(lambda V: V * (1 + .07 * np.sin(V[:, [1, 2, 0]] * 23 + s) + .05 * np.sin(V[:, [2, 0, 1]] * 47)) * [1, .82 + .25 * (V[:, 1:2] > r * .55)[:, 0:1].mean() * 0, 1], 50).warp(lambda V: np.stack([V[:, 0], np.maximum(V[:, 1], -r * .72), V[:, 2]], 1), 50).at(x, r * .72, z)) for s, (x, z, r) in enumerate(((0, 0, .34), (.52, .10, .30), (.24, -.36, .29)))]; [m.add(lathe([(.03, 0), (.05, .05), (.02, .08), (.07, .16), (0, .13)], 7, K).at(x, y, z)) for x, y, z in ((0, .55, 0), (.52, .47, .10))] if not LOD else None; return m
def grate():
    """Cast iron round the foot of a street tree."""
    m = Model('grate'); I = PT('#3b3a38', .6, .9); W = 1.4; m.add([box(W, .035, .07, I).at(0, .008, s * (W / 2 - .035)) for s in (1, -1)] + [box(.07, .035, W - .14, I).at(s * (W / 2 - .035), .008, 0) for s in (1, -1)]); m.add(box(W - .06, .012, W - .06, SOIL).at(0, -.012, 0)); m.add(torus(.34, .022, seg(28, 10), 4, I).at(0, .012, 0))
    n = seg(9, 4)
    for q in range(4):
        for i in range(n):
            t = -.56 + 1.12 * (i + .5) / n; r = math.sqrt(max(.35 ** 2 - t * t, 0)); a = max(abs(t) + .01, r + .015); m.add(box(.030 if not LOD else .06, .028, W / 2 - .07 - a, I).at(t, .008, (W / 2 - .07 + a) / 2).rot('y', 90 * q))
    return m
def pit():
    m = Model('pit'); m.add([box(1.5, .10, .10, CONC, .012).at(0, .03, s * .70) for s in (1, -1)] + [box(.10, .10, 1.30, CONC, .012).at(s * .70, .03, 0) for s in (1, -1)]); m.add(grid(lambda u, v: ((u - .5) * 1.32, .02 + .05 * math.exp(-((u - .5) ** 2 + (v - .5) ** 2) * 14) + .012 * math.sin(u * 19 + v * 7) * math.sin(v * 23), (.5 - v) * 1.32), seg(8, 2), seg(8, 2), SOIL)); return m
def vending():
    """Tokyo: warm and cold, and still humming."""
    m = Model('vending'); C = M('#ffffff', .32, 0, 'worn', TINT, .1); K = BLACK; W, H = 1.02, 1.83; m.add(box(W, H, .74, C, .025).at(0, H / 2 + .02, 0)); m.add(box(W - .12, .86, .02, PL('#dfe6ea', .25)).at(0, 1.30, -.372)); rnd = random.Random(6); cs = [PL(c, .35) for c in ('#b8321f', '#2d6db0', '#d9c23a', '#3f8a55', '#e7e4dc', '#5a3a28')]
    for r in range(3):
        m.add(box(W - .14, .012, .05, WHITE).at(0, 1.005 + r * .28, -.385)); [m.add(cyl(.030, .15 if r else .12, seg(9, 4), cs[rnd.randrange(6)]).at(-.40 + i * .10 if not LOD else -.36 + i * .18, 1.085 + r * .28, -.392)) for i in range(seg(9, 5))]; m.add(box(W - .16, .018, .012, M('#3a6ea8', .3, 0, kind=SCREEN)).at(0, .985 + r * .28, -.405)) if not LOD else None
    m.add(box(.16, .24, .02, STEEL, .005).at(-.36, .70, -.375)); m.add(box(.62, .17, .02, K, .01).at(.08, .26, -.375)); m.add(box(.10, .035, .025, K).at(-.36, .54, -.38)); m.add(box(W - .04, .05, .70, K).at(0, .02, 0)); return m
def column():
    """Paris: a pillar for posters under a small green dome."""
    m = Model('column'); G = PT('#1f4635', .45, .25); n = seg(24, 10); m.add(lathe([(.78, 0), (.78, .28), (.72, .34), (.70, .62), (.66, .66)], n, G)); m.add(lathe([(.64, .66), (.64, 3.0)], n, M('#cfc8b6', .7))); m.add(lathe([(.66, 3.0), (.80, 3.08), (.84, 3.20), (.80, 3.28), (.72, 3.36), (.66, 3.70), (.44, 4.02), (.18, 4.20), (.10, 4.34), (.13, 4.42), (.05, 4.52), (.02, 4.85), (0, 4.86)], n, G))
    for i, nm in enumerate(('ad0', 'ad1', 'ad2', 'ad1')):
        a0 = i * math.pi / 2 + .12; (mt, (u0, v0, u1, v1)) = page(nm, .6); m.add(grid(lambda u, v: (.648 * math.sin(a0 + 1.33 * u), .90 + 1.72 * v, .648 * math.cos(a0 + 1.33 * u)), seg(8, 4), 1, mt, lambda u, v: (u0 + (u1 - u0) * u, v1 - (v1 - v0) * v)))
    if not LOD: [m.add(ico(.05, 1, G).scale(1, 1.3, 1).at(.80 * math.cos(a), 3.34, .80 * math.sin(a))) for a in np.arange(8) * math.pi / 4]
    return m
def dumpster():
    m = Model('dumpster'); G = PT('#2f5a45', .5, .9); K = PL('#1a1c1e', .7); m.add(prism([(-.62, .16), (.62, .16), (.70, 1.10), (-.70, 1.32)], 1.9, G, 'x', .015)); [m.add(box(.06, .84, .05, G).at(x, .66, -.67)) for x in (-.62, 0, .62)]; m.add(box(1.96, .06, .06, G).at(0, 1.30, -.70)); m.add(box(.94, .03, 1.46, K, .01).rot('x', 9).at(-.48, 1.24, 0)); m.add(box(.94, .03, 1.46, K, .01).rot('x', 9).at(.48, 1.24, 0)); [m.add(cyl(.08, .05, seg(10, 5), RUBBER, 'x').at(x, .08, z)) for x in (-.8, .8) for z in (-.5, .5)]; m.add(box(.10, .16, .7, G, .01).at(1.0, .8, 0), mirror=True); return m

def rubble():
    """A handful of broken concrete and brick for the feet of what fell over."""
    m = Model('rubble'); rnd = np.random.default_rng(8); [m.add(ico(1, 0, M(c, .92, 0, 'conc'), 20).warp(lambda V: V * (1 + .35 * np.sin(V[:, [2, 0, 1]] * 9 + i)), 20).scale(*(rnd.uniform(.05, .14, 3) * [1.2, .7, 1.])).rot('y', rnd.uniform(0, 360)).at(rnd.normal() * .35, .04, rnd.normal() * .35)) for i in range(seg(16, 6)) for c in (('#9d9991', '#8d5a45', '#77746e')[i % 3],)]; return m

def runlight():
    """Edge light of a runway that is on no map."""
    m = Model('runlight'); m.add(cyl(.11, .04, seg(8, 5), CONC).at(0, .015, 0)); m.add(cyl(.022, .22, seg(6, 4), PT('#c9782c')).at(0, .14, 0)); m.add(lathe([(.055, .24), (.078, .27), (.072, .34), (.04, .385), (0, .39)], seg(9, 5), LAMPW)); return m
PROPS = [lampA, lampB, lampC, signal, hydrant, mailbox, bench, meter, trash, planter, scooter, hotdog, tubeman, umbrella, portapotty, billboardpost]; EXTRAS = SIGNS + [bollard, rack, bike, newsrow, cabinet, shelter, pole, cone, barrier, closed, suitcase, parcel, bags, grate, pit, vending, column, dumpster, runlight]
def both(f):
    out = []
    for l in (0, 1): set_lod(l); random.seed(7); m = f(); m.name = f'{m.name}@{l}'; out.append(m)
    set_lod(0); return out
