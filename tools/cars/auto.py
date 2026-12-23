"""Passenger cars. One builder, many sets of numbers: side view, plan view and sections of a real body, then everything that is cut into it and bolted onto it."""
from form import *
import mats
from mats import *

SIDE = lambda c, n: np.abs(n[:, 0]) > .42
def top_of(lim): return lambda c, n: n[:, 1] > lim
def front_of(z): return lambda c, n: (c[:, 2] < z)
def behind(z): return lambda c, n: (c[:, 2] > z)

class Body:
    """f(x, y, z) of a car: tub (bonnet, sides, nose, tail) and cabin (screens, roof, sides) melted together."""
    def __init__(b, c):
        b.c = c; b.L, b.W, b.H = c['L'], c['W'], c['H']; h = b.L / 2; b.h = h; hw = b.W / 2
        b.plan = crv([(z, w) for z, w in c['plan']], .05); b.topc = crv(c['top'], c.get('soft', .05)); b.drop = crv(c['drop'], .06); b.crease = crv(c['crease'], .06)
        S = c['sec']; y0 = crv(c['low'], .05); b.y0 = y0; b.S = Section([(y0, S[0])] + [((lambda z, t=t: y0(z) + (b.crease(z) - y0(z)) * t), x) for t, x in S[1:-2]] + [(b.crease, S[-2]), ((lambda z: b.crease(z) + .16), S[-1])], sharp=c.get('sharp', (1, len(S) - 2)))
        b.haunch = c.get('haunch', ())
        b.nose = crv(c['nose'], .02); b.tail = crv(c['tail'], .02); b.pf, b.pr = c['pf'], c['pr']; b.rs = crv(c.get('rs', .05)); b.rf = c.get('rf', .07); b.rn = c.get('rn', .10)
        g = c['cab']; b.g = g; b.wb = crv(g['wb'], .08); b.wt = crv(g['wt'], .08); b.roof = crv(g['roof'], .08); b.ws = crv(g['ws'], .02); b.bl = crv(g['bl'], .02); b.rail = crv(g['rail'], .06); b.crown = g.get('crown', .035); b.bow, b.bowr = g.get('bow', .16), g.get('bowr', .12)
        b.belt = lambda z: b.topc(z) - b.drop(z)
    def side(b, z, y):
        w = b.S(z, y) * b.plan(z)
        for zc, sz, yc, sy, a in b.haunch: w = w + a * bump(z, zc, sz) * bump(y, yc, sy)
        return w
    def lid(b, x, z): return b.topc(z) - b.drop(z) * np.minimum(np.abs(x) / (b.W / 2 * .97), 1.15) ** b.c.get('dropp', 2.6) + (b.c['dome'](x, z) if 'dome' in b.c else 0)
    def front(b, x, y): return -b.h + b.nose(y) + b.pf[0] * np.minimum(np.abs(x) / (b.W / 2), 1.2) ** b.pf[1]
    def rear(b, x, y): return b.h - b.tail(y) - b.pr[0] * np.minimum(np.abs(x) / (b.W / 2), 1.2) ** b.pr[1]
    def cabside(b, z, y):
        yb, yt = b.belt(z) - .02, b.rail(z); t = np.clip((y - yb) / np.maximum(yt - yb, .05), -1, 1.4); return b.wb(z) + (b.wt(z) - b.wb(z)) * t + .035 * t * (1 - t) * 1.2
    def tub(b, x, y, z):
        w, kw = slope(b.side, z, y); t, kt = slope(b.lid, x, z); f, kf = slope(b.front, x, y); r, kr = slope(b.rear, x, y); ax = np.abs(x)
        q = rmax(np.asarray(b.rs(z)), (ax - w) * kw, (y - t) * kt); e = rmax(b.rn, q, (f - z) * kf); e = rmax(b.c.get('rr', .09), e, (z - r) * kr); return rmax(.03, e, b.y0(z) - y)
    def cab(b, x, y, z):
        ax = np.abs(x); w, kw = slope(b.cabside, z, y); rf = b.roof(z) - b.crown * (ax / .6) ** 2; ws = b.ws(y) + b.bow * (ax / .78) ** 2.2; bl = b.bl(y) - b.bowr * (ax / .75) ** 2.2
        kf = 1 / np.sqrt(1 + ((b.ws(y + .01) - b.ws(y - .01)) / .02) ** 2); kr = 1 / np.sqrt(1 + ((b.bl(y + .01) - b.bl(y - .01)) / .02) ** 2)
        q = rmax(b.g.get('rr', .055), (ax - w) * kw, y - rf); q = rmax(b.g.get('ra', .05), q, (ws - z) * kf); return rmax(b.g.get('rc', .05), q, (z - bl) * kr)
    def __call__(b, x, y, z):
        f = smin(b.c.get('melt', .02), b.tub(x, y, z), np.maximum(b.cab(x, y, z), b.belt(np.clip(z, -b.h, b.h)) - .10 - y))
        for c, h, r in b.c.get('holes', ()): f = rmax(.018, f, -sdbox(x, y, z, c, h, r))
        return f
    def xat(b, z, y, lo=.35, hi=1.35):
        """How far out the finished surface is at (z, y)."""
        z, y = np.broadcast_arrays(A(z, float), A(y, float)); a, c = np.full(z.shape, lo), np.full(z.shape, hi)
        for _ in range(26): m = (a + c) / 2; o = b(m, y, z) > 0; c = np.where(o, m, c); a = np.where(o, a, m)
        return (a + c) / 2
    def zat(b, x, y, end):
        x, y = np.broadcast_arrays(A(x, float), A(y, float)); a, c = np.full(x.shape, 0.), np.full(x.shape, end * (b.h + .3))
        for _ in range(26): m = (a + c) / 2; o = b(x, y, m) > 0; c = np.where(o, m, c); a = np.where(o, a, m)
        return (a + c) / 2
    def yat(b, x, z):
        x, z = np.broadcast_arrays(A(x, float), A(z, float)); a, c = np.full(x.shape, .45), np.full(x.shape, 3.)
        for _ in range(26): m = (a + c) / 2; o = b(x, m, z) > 0; c = np.where(o, m, c); a = np.where(o, a, m)
        return (a + c) / 2

# ───────────── running gear ─────────────
def wheel(r=.342, w=.225, style='five', n=26, rim=None, disc=True):
    """Hub at the origin, outer face towards +X. Tyre with side walls, rim with real openings, brake behind it."""
    h = w / 2; q = r * (.70 if style not in ('steel', 'truck') else .60); L = []; e = min(.045, w * .2)
    tp = [(q - .004, -h + .02), (q + .012, -h + .004), (r * .84, -h), (r * .945, -h + .006), (r * .985, -h + .020), (r, -h + e), (r, -.020), (r - .008, -.018), (r - .008, -.006), (r, -.004), (r, h - e), (r * .985, h - .020), (r * .945, h - .006), (r * .84, h), (q + .012, h - .004), (q - .002, h - .014)]
    t = lathe(tp, n, TYRE, 'x', sharp=48, uv=True); L.append(t); m = rim if rim is not None else RIM
    if style == 'truck': # deep dished steel wheel
        L.append(lathe([(q, h - .012), (q - .012, h - .008), (q - .022, h - .02), (q * .86, h - .10), (q * .62, h - .125), (q * .56, h - .05), (q * .30, h - .035), (q * .27, h - .002), (q * .18, h + .012), (1e-5, h + .014)], n, m, 'x', sharp=32)); a = np.arange(10) * 2 * np.pi / 10
        L += [cyl(.016, .03, 6, CHROME).at(h - .035, math.sin(k) * q * .45, math.cos(k) * q * .45) for k in a]; L += [cyl(.042, .012, 8, GAP).at(h - .108, math.sin(k + .3) * q * .74, math.cos(k + .3) * q * .74) for k in a[::1]]; L.append(disc_back(q, h, n)); return join(L).part(P_FL)
    if style == 'steel': L.append(lathe([(q, h - .012), (q - .010, h - .008), (q - .020, h - .02), (q * .84, h - .035), (q * .72, h - .020), (q * .55, h - .030), (q * .40, h - .012), (q * .22, h - .006), (1e-5, h - .004)], n, m, 'x', sharp=36)); L.append(disc_back(q, h, n)); return join(L).part(P_FL)
    L.append(lathe([(q - .002, h - .014), (q - .008, h - .006), (q - .020, h - .008), (q - .026, h - .030), (q - .034, h - .075), (q - .036, -h + .02)], n, m, 'x', sharp=45))
    ns, open_ = {'five': (5, lambda a, u: twin(a, u, 5, .36, .10)), 'ten': (10, lambda a, u: twin(a, u, 10, .34, 0)), 'multi': (7, lambda a, u: twin(a, u, 7, .30, .075)), 'blade': (5, lambda a, u: twin(a - (u - .6) * .5, u, 5, .46, 0)), 'six': (6, lambda a, u: twin(a, u, 6, .40, 0))}[style]
    R = q - .016; s = Shell(); per = 2 * math.pi / ns; nr, na = 12, max(8, 40 // ns); rr = np.linspace(.055, R, nr); aa = np.linspace(0, per, na + 1); G = np.stack(np.meshgrid(rr, aa, indexing='ij'), -1).reshape(-1, 2)
    X = lambda u: h - .012 - .030 * np.clip(1 - u / R, 0, 1) ** 1.3 - .012 * np.sin(np.clip(u / R, 0, 1) * np.pi); s.V = np.stack([X(G[:, 0]), G[:, 0] * np.sin(G[:, 1]), G[:, 0] * np.cos(G[:, 1])], 1); i, j = [k.ravel() for k in np.meshgrid(np.arange(nr - 1), np.arange(na), indexing='ij')]; a, b, c, d = i * (na + 1) + j, (i + 1) * (na + 1) + j, (i + 1) * (na + 1) + j + 1, i * (na + 1) + j + 1
    s.F = np.concatenate([np.stack([a, c, b], 1), np.stack([a, d, c], 1)]); s.N = np.tile([1., 0, 0], (len(s.V), 1)); s.lock = np.zeros(len(s.V), bool); s.m = np.full(len(s.F), m); s.p = np.zeros(len(s.F), int); s.lock |= (np.abs(G[:, 1]) < 1e-9) | (np.abs(G[:, 1] - per) < 1e-9)
    if s.fn[:, 0].mean() < 0: s.F = s.F[:, ::-1]
    g = lambda x, y, z: open_(np.arctan2(y, z), np.hypot(y, z) / R); r_ = s.region(g); s.keep(~r_); e_ = s.border(np.ones(len(s.F), bool)); rad = np.hypot(s.V[e_][:, :, 1], s.V[e_][:, :, 2]); ang = np.arctan2(s.V[e_][:, :, 1], s.V[e_][:, :, 2]); seam = ((np.abs(ang) < 1e-6).all(1)) | ((np.abs(ang - per) < 1e-6).all(1)); e_ = e_[~((rad > R - 1e-5).all(1) | (rad < .0551).all(1) | seam)]
    a, b = e_.T; back = s.V * [1, .985, .985] - [.038, 0, 0]; T = np.concatenate([np.stack([s.V[b], s.V[a], back[a]], 1), np.stack([s.V[b], back[a], back[b]], 1)]); P0 = soup(s.V[s.F], m, sharp=30); W = soup(T, m, sharp=35); one = P0 + W; L += [one.rot('x', -math.degrees(per) * k) for k in range(ns)]
    L.append(lathe([(.058, h - .046), (.056, h - .030), (.034, h - .024), (.030, h - .018), (1e-5, h - .017)], 12, m, 'x', sharp=35)); L += [cyl(.009, .02, 5, STEEL).at(h - .034, math.sin(k) * .044, math.cos(k) * .044) for k in np.arange(5) * 2 * np.pi / 5 + .3]
    if disc: L.append(lathe([(.060, h - .070), (r * .47, h - .070), (r * .47, h - .096), (.07, h - .096)], 22, DISC, 'x', sharp=30)); L.append(lathe([(1e-5, h - .055), (.07, h - .060), (.075, h - .10)], 12, IRON, 'x')); L.append(rbox((.075, .085, .15), .015, IRON, at=(h - .085, r * .40, -.0)).rot('x', 62))
    L.append(disc_back(q, h, 16)); return join(L).part(P_FL)
def disc_back(q, h, n): return lathe([(q - .03, -h + .055), (1e-5, -h + .055)], n, UNDER, 'x') + lathe([(1e-5, -h + .03), (q, -h + .03)], n, UNDER, 'x').flip().flip()
def twin(a, u, n, half, slit):
    """Openings of a rim: negative inside. half = share of a sector that is open, slit = width of the slot in the middle of a double spoke."""
    per = 2 * np.pi / n; t = (a / per) % 1; m = np.abs(t - .5); wide = m - half * (.62 + .38 * u); d = np.maximum(wide * per * u, np.maximum(.30 - u, u - .955)); r = rmax(.06, wide * per * u, .30 - u, u - .955)
    if slit: v = np.minimum(t, 1 - t); r = np.minimum(r, rmax(.02, (v - slit * .42) * per * u, .40 - u, u - .90))
    return r

def arch(s, b, zc, yc, R, xin, clad=None, n=26):
    """Wheel housing: a round hole in the side with a folded lip, and the liner behind it."""
    g = lambda x, y, z: np.hypot(z - zc, y - yc) - R; s.cut(g, s.mid[:, 0] > xin - .06); s.cut(lambda x, y, z: x - xin, g(*s.mid.T) < .02); c = s.mid; s.keep(~((g(*c.T) < 0) & (c[:, 0] > xin)))
    lo = [np.interp(0, [-1, 1], [0, 0])]; y0 = [float(b.y0(zc + q * R)) + .012 for q in (.98, -.98)]; t0 = -math.asin(min(.95, (yc - y0[0]) / R)); t1 = math.pi + math.asin(min(.95, (yc - y0[1]) / R)); th = np.linspace(t0, t1, n)
    def row(dr, dn, x=None): z, y = zc + (R + dr) * np.cos(th), yc + (R + dr) * np.sin(th); X = b.xat(zc + (R + max(dr, .001)) * np.cos(th), yc + (R + max(dr, .001)) * np.sin(th)) + dn if x is None else np.full(n, x); return np.stack([X, y, z], 1)
    if clad is not None: k = clad[1]; O = sheet([row(k, .000), row(k - .006, .013), row(.008, .016), row(-.004, .008), row(-.006, -.03)], clad[0], P_BODY, 35)
    else: O = sheet([row(.034, .0004), row(.020, .0045), row(.004, .0060), row(-.003, .0030), row(-.006, -.004), row(-.006, -.03)], PAINT, P_BODY, 60)
    I = sheet([row(-.006, -.03), row(.02, 0, xin + .02), row(-.02, 0, xin)], UNDER, P_BODY, 50); O = O if (O.N.mean((0, 1))[0] > 0) else O.flip(); mid = I.P.mean(1) - [xin, yc, zc]; inward = (I.N.mean(1) * np.stack([0 * mid[:, 0], mid[:, 1], mid[:, 2]], 1)).sum(); I = I.flip() if inward > 0 else I
    W = row(-.02, 0, xin); F = fan(W, UNDER, P_BODY); F = F if F.N.mean((0, 1))[0] > 0 else F.flip(); return O + I + F

# ───────────── inside ─────────────
def seat(m=SEAT, wide=.50, back=.62, head=True, n=.034):
    """Origin at the hip point on the cushion, looking towards -Z."""
    def f(x, y, z):
        c = sdbox(x, y, z, (0, -.02, -.04), (wide / 2, .085, .27), .07); c = c + .025 * np.exp(-(x / (wide * .30)) ** 2) * step(-.05, .08, y); t = math.radians(-20); Y, Z = y * math.cos(t) + (z - .19) * math.sin(t), -y * math.sin(t) + (z - .19) * math.cos(t); w = wide / 2 - .035 * step(.25, back, Y)
        k = sdbox(x, Y, Z, (0, back / 2 - .02, .02), (w, back / 2 + .02, .062), .055); k = k + .024 * np.exp(-(x / (wide * .28)) ** 2) * step(.0, -.05, Z); r = smin(.05, c, k)
        if head: r = np.minimum(r, sdbox(x, Y, Z, (0, back + .12, .02), (.13, .085, .05), .045)); r = np.minimum(r, np.maximum(np.maximum(np.abs(np.abs(x) - .06) - .009, np.abs(Z - .02) - .009), np.abs(Y - back - .02) - .06))
        return r
    return blob(f, (-wide / 2 - .02, -.14, -.36), (wide / 2 + .02, back + .28, .60), n, m, P_IN)
def steering(m=DASH): return join([lathe([(.182 + .016 * math.cos(a), .016 * math.sin(a)) for a in np.linspace(0, 2 * np.pi, 7)], 18, m, 'z', sharp=80), rbox((.15, .11, .045), .02, m, at=(0, -.01, .0)), rbox((.34, .034, .018), .008, m, at=(0, .012, 0)), rbox((.034, .16, .018), .008, m, at=(0, -.09, 0)), cyl(.03, .22, 8, m, 'z').at(0, 0, -.12)])
def cockpit(b, c, zd, yd, floor=.26, hip=(.37, .56, .10), rear=None, seats=SEAT, wheel_x=-.37, dash_w=None, screen=True):
    """Dashboard at zd (its rear edge), top height yd; hip = front seat; rear = (z, y) of a bench."""
    L = []; w = dash_w or float(b.xat(zd - .06, yd - .12)) - .035; X = np.linspace(-w, w, 9); pf = [(-.52, .035), (-.30, .03), (-.10, .012), (-.03, -.01), (0, -.05), (.0, -.13), (-.03, -.20), (-.05, -.30), (-.12, -.42), (-.25, -.46)]
    L.append(sheet([[(x, yd + y - .012 * (abs(x) / w) ** 4, zd + z + .05 * (x / w) ** 2) for x in X] for z, y in pf], DASH, P_IN, 50)); L.append(rbox((.30, .06, .16), .025, DASH, P_IN, (wheel_x, yd + .03, zd - .09)))
    if screen: L += [rbox((.27, .15, .018), .008, GLOSS, P_IN, (0, yd - .005, zd + .012)), plate(outline([(-.12, -.062, .01), (.12, -.062, .01), (.12, .062, .01), (-.12, .062, .01)]), 'z', 0, .0005, SCREEN, P_IN, back=False).at(0, yd - .005, zd + .0222)]
    L.append(plate(outline([(-.11, -.035, .02), (.11, -.035, .02), (.11, .035, .02), (-.11, .035, .02)]), 'z', 0, .0005, SCREEN, P_IN, back=False).at(wheel_x, yd + .018, zd - .006)); L += [rbox((.10, .045, .01), .004, GLOSS, P_IN, (x, yd - .10, zd - .0)) for x in (-w * .88, -.17, .17, w * .88)]
    st = steering().rot('x', -22).at(wheel_x, yd - .075, zd + .14); st.p[:] = P_IN; L.append(st)
    bag = lathe([(1e-4, .0), (.15, .02), (.27, .09), (.27, .15), (.15, .21), (1e-4, .22)], 14, AIRBAG, 'z', sharp=80, part=P_IN); L += [bag.rot('x', -22).at(wheel_x, yd - .06, zd + .17), bag.scale(1.05, .80, 1.15).rot('x', -50).at(-wheel_x, yd + .02, zd - .02)] # only there after a crash, see glsl.ts
    S = seat(seats); L += [S.at(x, hip[1], hip[2]) for x in (-hip[0], hip[0])]; L.append(rbox((.19, .20, .95), .03, DASH, P_IN, (0, floor + .13, hip[2] - .02))); L.append(cyl(.018, .12, 8, GLOSS, 'y', part=P_IN).at(0, floor + .28, hip[2] - .32))
    if rear: W = min(float(b.xat(rear[0], rear[1] + .1)) - .10, .68); L.append(bench(W, seats).at(0, rear[1], rear[0]))
    return join(L)
def bench(W, m=SEAT, back=.60):
    def f(x, y, z):
        c = sdbox(x, y, z, (0, -.02, -.04), (W, .085, .26), .07); t = math.radians(-22); Y, Z = y * math.cos(t) + (z - .18) * math.sin(t), -y * math.sin(t) + (z - .18) * math.cos(t); k = sdbox(x, Y, Z, (0, back / 2 - .02, .02), (W, back / 2 + .02, .062), .055); r = smin(.05, c, k)
        r = r + .012 * np.exp(-((np.abs(x) - W * .36) / .02) ** 2); return np.minimum(r, sdbox(np.abs(x), Y, Z, (W * .60, back + .06, .02), (.12, .075, .05), .045))
    return blob(f, (-W - .02, -.14, -.34), (W + .02, back + .22, .60), .042, m, P_IN)
def motor(b, c, z0, z1, y, w=.62):
    """What is under the bonnet: block with cover, radiator, battery, hoses, strut towers. Everything stays a hand below the sheet metal."""
    q = _motor(b, c, z0, z1, y, w); P = q.P.reshape(-1, 3); lid = b.lid(P[:, 0], P[:, 2]) - .045; P[:, 1] = np.where(P[:, 1] > lid - .10, np.minimum(lid - .10 * np.exp(-np.maximum(0, P[:, 1] - lid + .10) / .10), P[:, 1]), P[:, 1]); q.P = P.reshape(-1, 3, 3); return q
def _motor(b, c, z0, z1, y, w):
    zc, d = (z0 + z1) / 2, z1 - z0; L = [rbox((.56, .13, d * .52), .03, GLOSS, P_IN, (.02, y - .09, zc + .04)), rbox((.50, .26, d * .46), .03, MOTOR, P_IN, (.02, y - .28, zc + .04)), rbox((.24, .17, .18), .015, PLASTIC, P_IN, (-w + .13, y - .10, zc - d * .10)), rbox((.20, .12, .26), .03, PLASTIC, P_IN, (w - .16, y - .09, zc - d * .16)), rbox((1.16, .34, .05), .012, ALU, P_IN, (0, y - .28, z0 + .05)), rbox((1.20, .05, .09), .012, IRON, P_IN, (0, y - .08, z0 + .05)), sheet([[(-w - .1, y - .42, z0), (-w - .1, y - .42, z1)], [(w + .1, y - .42, z0), (w + .1, y - .42, z1)]], UNDER, P_IN), sheet([[(-w - .12, y - .5, z1), (-w - .12, y + .02, z1)], [(w + .12, y - .5, z1), (w + .12, y + .02, z1)]], UNDER, P_IN).flip()]
    for x in (-w + .02, w - .02): L.append(cyl(.07, .08, 10, IRON, 'y', part=P_IN).at(x, y - .06, zc + d * .28))
    L.append(tube([(-.30, y - .12, z0 + .09), (-.34, y - .06, zc - d * .2), (-.20, y - .08, zc)], .024, 6, TYRE, P_IN)); L.append(tube([(.32, y - .16, z0 + .09), (.40, y - .05, zc), (.30, y - .08, zc + d * .2)], .02, 6, TYRE, P_IN)); L.append(tube([(.10, y - .02, zc + d * .25), (.30, y + .0, zc + d * .32), (w - .1, y - .05, zc + d * .1)], .012, 5, REDP, P_IN)); return join(L)
def chassis(b, c, y=.17):
    """Seen when it lies on its roof: floor, sills, exhaust, axles, tank."""
    zf, zr = c['ax']; h, R, W = b.h, c['R'], b.W; L = [rbox((.10, .10, zr - zf - .5), .02, UNDER, P_BODY, (x, y - .005, (zf + zr) / 2)) for x in (-.52, .52)]; L.append(rbox((.74, .06, .34), .03, STEEL, P_BODY, (.16, y - .01, h - .55))); L.append(tube([(.12, y + .02, zf + .45), (.10, y - .005, -.2), (.13, y - .005, zr - .45), (.30, y + .06, zr - .05), (.20, y + .01, h - .72)], .032, 6, STEEL, P_BODY)); L.append(rbox((.26, .07, .5), .03, STEEL, P_BODY, (.11, y - .005, .1))); L.append(rbox((1.0, .10, .42), .04, UNDER, P_BODY, (0, y + .0, zr - .48)))
    for z in (zf, zr): L.append(cyl(.045, W - .55, 8, IRON, 'x', part=P_BODY).at(0, R, z)); L.append(rbox((.86, .08, .22), .02, IRON, P_BODY, (0, R - .10, z + (.05 if z < 0 else 0)))); L += [tube([(x * .45, R - .11, z + .02), (x * (W / 2 - .28), R - .07, z)], .028, 6, IRON, P_BODY) for x in (1, -1)]; L += [tube([(x * (W / 2 - .33), R - .05, z + .05), (x * (W / 2 - .37), R + .30, z + .05)], .045, 7, IRON, P_BODY) for x in (1, -1)]
    L.append(cyl(.12, .20, 10, IRON, 'x', part=P_BODY).at(0, R, zr)); return join(L)

# ───────────── the whole car ─────────────
class Car:
    """half: right side, mirrored in the game. whole: what is not symmetrical. wheels: [(soup, [(x, y, z, steers)])]."""
    def __init__(k, name): k.name = name; k.cells = []; k.far = None; k.half, k.whole, k.wheels, k.info = [], [], [], {}
    def soup(k):
        L = [join(k.half).both(SWAP)] if k.half else []; L += k.whole
        for w, at in k.wheels:
            for x, y, z, *_ in at: q = (w if x > 0 else w.mirror()).at(x, y, z); q.p[:] = (P_FL if z < 0 else P_RL) + (x > 0); L.append(q)
        return join(L)
def loft(rows, mats_, part=P_BODY):
    """Rows of points (stations from nose to tail, each from sill to roof) -> smooth skin; mats_[i][j] = material of the field between. For the look from far away."""
    G = A(rows, float); Q, M = [], []
    for i in range(len(G) - 1):
        for j in range(G.shape[1] - 1): Q.append([G[i, j], G[i, j + 1], G[i + 1, j + 1], G[i + 1, j]]); M.append(mats_[i][j])
    q = quads(Q, np.array(M), part, 60); c = q.P.mean((0, 1)) * [0, 1, 1]; return q if (q.N.mean(1) * (q.P.mean(1) - c)).sum() > 0 else q.flip()
def far_car(b, zA, zC, cowl, ytop, rtop, rlow, zf, zr, R, k, c):
    """About 200 triangles that keep the outline, the glass and the lamps."""
    h = b.h; wsz = lambda y: float(b.ws(y)); blz = lambda y: float(b.bl(y)); Z = [(-h + .015, 0), (-h + .16, 0), ((-h + wsz(cowl)) / 2, 0), (wsz(cowl), 0), (wsz(ytop) + .10, 1), ((wsz(ytop) + blz(rtop)) / 2, 1), (blz(rtop) - .10, 1), (blz(rlow), 0), (h - .16, 0), (h - .02, 0)]; rows = []
    for z, roof in Z:
        lo_ = float(b.y0(z)); cr = float(b.crease(z)); be = float(b.belt(z)); x = lambda y: float(b.xat(z, y)); top = float(b.yat(0, z)); rl = float(b.rail(z)) if roof else top - .01; xr = float(b.wt(z)) if roof else x(be) * .62; end = abs(z) > h - .03
        rows.append([(x(lo_ + .12) if not end else b.W * .36, lo_ + .02, z), (x(cr) if not end else b.W * .37, cr if not end else min(cr, top - .10), z), (x(be) * .985 if not end else b.W * .33, be + .01 if not end else min(be, top - .03), z), (xr if not end else b.W * .2, rl, z), (0, top, z)])
    n = len(Z); M = [[PAINT] * 4 for _ in range(n - 1)]
    for i in (3, 4, 5, 6): M[i][2] = GLASS
    M[3][3] = GLASS; M[6][3] = g if (g := (GLASS if c.get('d', {}).get('backlight', True) else PAINT)) else PAINT; q = loft(rows, M); N_ = [q]
    for i, e in ((0, -1), (-1, 1)): # front and back with a dark mouth, and lamps that lie on the corner instead of sticking out of it
        r = rows[i]; F = [[r[0], r[1], (0, r[1][1], r[1][2]), (0, r[0][1], r[0][2])], [r[1], r[2], (0, r[4][1], r[2][2]), (0, r[1][1], r[1][2])]]; y0, y1 = r[0][1] + .05, r[0][1] + (.24 if e < 0 else .14); F.append([(b.W * .33, y0, r[0][2] + e * .012), (b.W * .31, y1, r[0][2] + e * .012), (0, y1, r[0][2] + e * .012), (0, y0, r[0][2] + e * .012)])
        P = A([p[:2] for p in c['headlamp' if e < 0 else 'taillamp']['pts']]); yl = float(P[:, 1].mean()); s = rows[1 if e < 0 else -2]; d = .035 if e < 0 else .05; yl = min(yl, r[2][1] - d); C = [(b.W * .24, r[0][2] + e * .012), (b.W * .372, r[0][2] + e * .012), (s[1][0] + .008, s[1][2])]
        F += [[(C[j][0], yl - d, C[j][1]), (C[j + 1][0], yl - d * .8, C[j + 1][1]), (C[j + 1][0], yl + d * 1.2, C[j + 1][1]), (C[j][0], yl + d, C[j][1])] for j in (0, 1)]
        for f, m, p in zip(F, (PAINT, PAINT, GLOSS, *((HEAD if e < 0 else BRAKE,) * 2)), (P_BODY, P_BODY, P_BODY, *((P_LFR if e < 0 else P_LRR,) * 2))): f = quads([f], m, p, 20); N_.append(f if (f.N[..., 2].mean() > 0) == (e > 0) else f.flip())
    xo = b.W / 2 - .02; N_ += [lathe([(R, xo - .20), (R, xo), (R * .62, xo + .004)], 12, TYRE, 'x').at(0, R, z) for z in (zf, zr)] + [disc(R * .62, 10, RIM if c.get('rimm') is None else c['rimm'], h=xo + .004).at(0, R, z) for z in (zf, zr)]; return join(N_)
def far_box(w, y0, y1, z0, z1, m, part=P_LOAD):
    """Right half of a plain box, for the far level: side, roof, back, front."""
    return quads([[(w, y0, z1), (w, y0, z0), (w, y1, z0), (w, y1, z1)], [(0, y1, z1), (w, y1, z1), (w, y1, z0), (0, y1, z0)], [(0, y0, z1), (w, y0, z1), (w, y1, z1), (0, y1, z1)], [(w, y0, z0), (0, y0, z0), (0, y1, z0), (w, y1, z0)]], m, part, 20)
def on_side(b, pts, w, m, part, lift=.0006, sign=1):
    """A closed painted line on the flank: pts in (z, y)."""
    P = A(pts); n = unit(np.roll(P, -1, 0) - np.roll(P, 1, 0)); n = np.stack([n[:, 1], -n[:, 0]], 1); R = [P + n * w / 2, P - n * w / 2]; q = sheet([np.stack([b.xat(r[:, 0], r[:, 1]) + lift, r[:, 1], r[:, 0]], 1) for r in R], m, part, 60, (False, True)); q = q if q.N[..., 0].mean() > 0 else q.flip(); return q if sign > 0 else q.mirror()
def decal(s, z0, z1, y0, y1, cell, where=None, axis='x', skin=None):
    """Cuts a rectangle into the right side (axis x: z, y) or the roof (axis y: x, z) that shows the cell (u0, v0, u1, v1) of the atlas over the paint."""
    g = (lambda x, y, z: np.maximum(np.maximum(z0 - z, z - z1), np.maximum(y0 - y, y - y1))) if axis == 'x' else (lambda x, y, z: np.maximum(np.maximum(z0 - x, x - z1), np.maximum(y0 - z, z - y1)))
    w = where or ((lambda q, n: n[:, 0] > .4) if axis == 'x' else (lambda q, n: n[:, 1] > .5))
    for q in (lambda x, y, z: z - z0, lambda x, y, z: z - z1, lambda x, y, z: y - y0, lambda x, y, z: y - y1) if axis == 'x' else (lambda x, y, z: x - z0, lambda x, y, z: x - z1, lambda x, y, z: z - y0, lambda x, y, z: z - y1): c = s.mid; s.cut(q, w(c, s.fn) & (g(*c.T) < .06))
    c = s.mid; r = (g(*c.T) < 0) & w(c, s.fn) & np.isin(s.m, (PAINT, WHITE, BLACKP)); s.decals = getattr(s, 'decals', []) + [(axis, z0, z1, y0, y1, cell)]; k = SKINP; s.m[r] = skin if skin is not None else np.where(s.m[r] == WHITE, SKINW, np.where(s.m[r] == BLACKP, SKINK, SKINP)); return r
def decal_uv(sh, decals):
    """Corner coordinates into the atlas. Seen from the right the nose points right, so u runs against z."""
    for i in np.nonzero(np.isin(sh.m, (SKINP, SKINW, SKINK, SKINO)))[0]:
        P = sh.P[i]; c = P.mean(0)
        for axis, a0, a1, b0, b1, cell in decals:
            u, v = (P[:, 2], P[:, 1]) if axis == 'x' else (P[:, 0], P[:, 2]); cu, cv = (c[2], c[1]) if axis == 'x' else (c[0], c[2])
            if a0 <= cu <= a1 and b0 <= cv <= b1: sh.uv[i] = np.stack([cell[0] + (cell[2] - cell[0]) * (a1 - u) / (a1 - a0), cell[1] + (cell[3] - cell[1]) * (b1 - v) / (b1 - b0)], 1); break
def lamp_axes(b, A_, front):
    ca, sa = math.cos(math.radians(A_)), math.sin(math.radians(A_)); return (lambda x, y, z: x * ca + (z + b.h) * sa) if front else (lambda x, y, z: x * ca + (b.h - z) * sa)
def bowl(r, d, m=LAMPCUP, n=14): return lathe([(r * .22, 0), (r * .5, d * .18), (r * .8, d * .5), (r, d)], n, m, 'z', sharp=60).flip().rot('y', 180)
def projector(r, n=12): return join([lathe([(1e-5, r * .55), (r * .5, r * .47), (r * .85, r * .25), (r, 0)], n, HEAD, 'z', sharp=70).flip().rot('y', 180), lathe([(r, -r * .1), (r * 1.18, -r * .1), (r * 1.22, r * .5)], n, CHROME, 'z', sharp=30).flip().rot('y', 180)])
def face(q): return q if q.N[..., 2].mean() < 0 else q.flip()

def build(c, name='car'):
    b = Body(c); k = Car(name); h, hw = b.h, b.W / 2; zf, zr = c['ax']; R = c['R']; H = []; Wh = []; D = c.get('d', {}); g_ = lambda key, v: D.get(key, v)
    if 'warp' in c: b = c['warp'](b)
    s = Shell(b, (0, .1, -h - .03), (hw + .06, b.H + .04, h + .03), c.get('grid', .026)); s.m[:] = PAINT; s.p[:] = P_BODY
    up = lambda q, n: n[:, 1] > .25; side = lambda q, n: (np.abs(n[:, 0]) > .35)
    # ── glass ──
    zA = lambda y: b.ws(y) + b.bow * .92 + g_('apil', .095); zC = lambda y: b.bl(y) - b.bowr * .9 - g_('cpil', .15); zB = lambda y: g_('zb', .12) + g_('brake', .10) * (y - 1.0); dl, dt = g_('dl', .022), g_('dt', .034)
    lo = lambda y, z: (b.belt(z) + dl) - y; hi = lambda y, z: y - (b.rail(z) - dt); kA = .72; bp = g_('bp', .046)
    dlo = lambda x, y, z: rmax(.045, lo(y, z), hi(y, z), (zA(y) - z) * kA, (z - zC(y)) * g_('kc', .8)); wins = []; e = .013
    splits = [zB] + ([lambda y: g_('quarter', 0) + .12 * (y - 1.)] if 'quarter' in D else []) + ([lambda y, q=q: q + 0 * y for q in D.get('posts', ())]); thin = g_('thin', (2,) if 'quarter' in D else ()); edges = [None] + splits + [None]
    for i in range(len(edges) - 1):
        a, d = edges[i], edges[i + 1]; pa = bp if i else 0; pd = bp if i < len(splits) else 0
        if i and i in thin: pa = .016
        if (i + 1) in thin: pd = .016
        wins.append(lambda x, y, z, a=a, d=d, pa=pa, pd=pd: rmax(.032, lo(y, z) + e, hi(y, z) + e, ((zA(y) - z) * kA + e) if a is None else (a(y) + pa - z), ((z - zC(y)) * g_('kc', .8) + e) if d is None else (z - d(y) + pd)))
    w_side = lambda q, n: (n[:, 0] > .35) & (q[:, 1] > b.belt(q[:, 2]) - .05)
    s.region(lambda x, y, z: dlo(x, y, z) - .016, w_side, m=g_('trim', GLOSS)); s.region(dlo, w_side, m=GLOSS)
    for i, w in enumerate(wins): s.region(w, w_side, m=PRIVACY if i in g_('dark', ()) else GLASS)
    ytop = g_('wstop', float(b.roof(b.ws(1.36) + .2)) - .055); cowl = g_('cowl', float(b.topc(b.ws(.95))) + .035); wsx = lambda y: b.cabside(b.ws(y) + b.bow, y) - g_('ap', .082)
    screen = lambda x, y, z: rmax(.06, (np.abs(x) - wsx(y)), y - ytop + .02 * (x / .6) ** 2, cowl - y); w_front = lambda q, n: (n[:, 2] < -.2) & (n[:, 1] > .15) & (q[:, 1] > cowl - .05) & (q[:, 2] < zB(1.2))
    s.region(lambda x, y, z: screen(x, y, z) - .012, w_front, m=GLOSS); s.region(lambda x, y, z: screen(x, y, z) + .028, w_front, m=GLASS, p=P_SCREEN); wins.append(lambda x, y, z: np.where(z < zB(1.2), screen(x, y, z) + .028, 9))
    rtop = g_('bltop', float(b.roof(b.bl(1.34) - .25)) - .06); rlow = g_('bllow', float(b.topc(b.bl(1.12))) + .04); blx = lambda y: b.cabside(b.bl(y) - b.bowr, y) - g_('cp', .10)
    back = lambda x, y, z: rmax(.06, (np.abs(x) - blx(y)), y - rtop + .02 * (x / .6) ** 2, rlow - y); w_back = lambda q, n: (n[:, 2] > .2) & (q[:, 1] > rlow - .05) & (q[:, 2] > zB(1.2))
    if g_('backlight', True): s.region(lambda x, y, z: back(x, y, z) - .012, w_back, m=GLOSS); s.region(lambda x, y, z: back(x, y, z) + .026, w_back, m=g_('backglass', GLASS), p=g_('backpart', P_BODY)); wins.append(lambda x, y, z: np.where(z > zB(1.2), back(x, y, z) + .026, 9))
    # ── shut lines ──
    hx = crv(g_('hx', [(-2.3, .60), (-1.6, .72), (-.9, .765)])); zh0 = lambda x: b.front(x, g_('hy', .74)) + g_('h0', .085); zh1 = lambda x: b.ws(cowl) + b.bow * (np.abs(x) / .78) ** 2.2 - g_('h1', .085)
    hood = lambda x, y, z: rmax(.05, np.abs(x) - hx(z), zh0(x) - z, z - zh1(x)); w_top = lambda q, n: (n[:, 1] > .18) & (q[:, 2] < zB(1.) - .2) & (q[:, 1] < b.topc(q[:, 2]) + .03)
    s.region(lambda x, y, z: rmax(.02, zh1(x) - .01 - z, np.abs(x) - hx(z) - .02), lambda q, n: (s.m[...] == PAINT) & (n[:, 1] > .3) & (q[:, 1] < cowl + .03) & (q[:, 2] < zB(1.) - .2), m=PLASTIC)
    sill = g_('sill', .115); zd0 = lambda y: g_('d0', -.88) - .10 * step(.95, .35, y) * g_('d0k', 1.) + np.maximum(0, y - .93) * g_('d0a', 1.05); zE = (lambda y: np.minimum(zC(np.maximum(y, .95)) + .045, 9)) if 'dend' not in D else (lambda y: D['dend'] + .12 * (y - 1.))
    top = lambda y, z: y - (b.rail(z) - dt + .020); low = lambda y, z: b.y0(z) + sill - y; ra = R + g_('archgap', .045); wh = lambda y, z: ra + .055 - np.hypot(z - zr, y - R - .01)
    d1 = lambda x, y, z: rmax(.05, zd0(y) - z, z - zB(y), low(y, z), top(y, z), (zA(y) - .045 - z) * kA); doors = [(d1, P_DOORR)]
    if g_('doors', 4) == 4: zR = (lambda y: zB(y)) if 'rdoor0' not in D else (lambda y: D['rdoor0'] + 0 * y); doors.append((lambda x, y, z: rmax(.05, zR(y) - z, z - zE(y), low(y, z), top(y, z), wh(y, z)), P_RDOORR))
    zbl = lambda x: b.bl(rlow) - b.bowr * (np.abs(x) / .75) ** 2.2 + g_('b0', .075); bx = lambda y, z: g_('bx', .70) - g_('bxk', .16) * step(.98, .70, y); yb = g_('by', .70)
    boot = g_('boot', lambda x, y, z: rmax(.05, np.abs(x) - bx(y, z), zbl(x) - z, yb - y)); w_boot = g_('w_boot', lambda q, n: ((n[:, 1] > .3) | (n[:, 2] > .3)) & (q[:, 2] > zr - .3) & (s.m == PAINT))
    yfb = crv(g_('fb', [(-2.4, .80), (-2.25, .72), (-2.1, .665), (-1.9, .63)])); yrb = crv(g_('rb', [(1.7, .60), (2.0, .635), (2.4, .655)])); fb = lambda x, y, z: rmax(.01, y - yfb(z), z - zf); rb = lambda x, y, z: rmax(.01, y - yrb(z), zr - z)
    s.region(fb, front_of(zf), p=P_FBUMP); s.region(rb, behind(zr), p=P_RBUMP); s.region(hood, w_top, p=P_BONNET)
    if boot: s.region(boot, w_boot, p=P_BOOT)
    for fn, p in doors: s.region(fn, side, p=p)
    # ── plastic at the bottom ──
    ys = g_('sillh', .062); s.region(lambda x, y, z: y - (b.y0(z) + ys), lambda q, n: (s.m == PAINT) & (n[:, 1] > -.8), m=g_('sillm', PLASTIC)); s.region(lambda x, y, z: y - b.y0(z) - .012, lambda q, n: n[:, 1] < -.5, m=UNDER)
    if 'diff' in D: s.region(lambda x, y, z: rmax(.03, y - D['diff'][1], np.abs(x) - D['diff'][0]), lambda q, n: (n[:, 2] > .2) & (q[:, 2] > zr) & (q[:, 1] < .6), m=PLASTIC)
    # ── lamps, grille ──
    extra = []; Lens = []
    def recess(fn, w, depth, floor, rim, part=None, ring=None, lens=None):
        """A hole of the outline fn: floor pushed in by depth along -z or +z, walls, a ring around it, a clear cover on top."""
        if ring: s.region(lambda x, y, z: fn(x, y, z) - ring[0], w, m=ring[1])
        r = s.region(fn, w, m=floor)
        if not r.any(): return
        if lens is not None: q = s.out(r); q.m[:] = lens; Lens.append(q)
        extra.append(s.sink(r, depth, rim)); extra[-1].p[:] = part if part is not None else P_BODY
        if part is not None: s.p[r] = part
    hl = c['headlamp']; uf = lamp_axes(b, hl['a'], True); hp = smooth_loop(hl['pts'], 120) if hl.get('smooth', 1) else outline(hl['pts'], 6); w_nose = lambda q, n: (q[:, 2] < zf - .1) & (q[:, 1] > .4) & (n[:, 1] < .97); nd = lambda V, N: -unit(A([math.sin(math.radians(hl['a'])), 0, -math.cos(math.radians(hl['a']))]))[None] * hl.get('deep', .055) + 0 * V
    lampf = lambda x, y, z: inside(hp, uf(x, y, z), y); recess(lampf, w_nose, nd, hl.get('floor', GLOSS), hl.get('rim', GLOSS), P_LFR, (.006, GAP), LENS)
    tl = c['taillamp']; ur = lamp_axes(b, tl['a'], False); tp = smooth_loop(tl['pts'], 120) if tl.get('smooth', 1) else outline(tl['pts'], 6); w_tail = lambda q, n: (q[:, 2] > zr + .1) & (q[:, 1] > .4)
    tailf = lambda x, y, z: inside(tp, ur(x, y, z), y); s.region(lambda x, y, z: tailf(x, y, z) - .006, w_tail, m=GAP); r = s.region(tailf, w_tail, m=tl.get('base', LENSRED), p=P_LRR); tn = -unit(A([math.sin(math.radians(tl['a'])), 0, math.cos(math.radians(tl['a']))]))
    for pts, m, dp in tl.get('in', ()): q = outline(pts, 5); extra.append(None); r = s.region(lambda x, y, z: inside(q, ur(x, y, z), y), lambda qq, n: w_tail(qq, n) & np.isin(s.m, (LENSRED, GLOSS, BRAKE)), m=m); e_ = s.sink(r, lambda V, N: tn[None] * dp + 0 * V, GLOSS if dp > 0 else m); e_.p[:] = P_LRR; extra.append(e_)
    for G in c.get('front', ()): # openings in the nose: outline in (x, y)
        P = outline(G['pts'], 6) if not G.get('smooth') else smooth_loop(G['pts'], 120); fn = lambda x, y, z: inside(P, np.abs(x), y); dp = G.get('deep', .03); recess(fn, lambda q, n: (n[:, 2] < -.15) & (q[:, 2] < zf - .1), lambda V, N: np.stack([0 * V[:, 0], 0 * V[:, 0], np.full(len(V), dp)], 1), G.get('floor', GRILLE), G.get('rim', GLOSS), P_FBUMP if G.get('low', 1) else P_BODY, G.get('ring'))
    for G in c.get('rear', ()): P = outline(G['pts'], 6); fn = lambda x, y, z: inside(P, np.abs(x), y); dp = G.get('deep', .02); recess(fn, lambda q, n: (n[:, 2] > .2) & (q[:, 2] > zr + .1), lambda V, N: np.stack([0 * V[:, 0], 0 * V[:, 0], np.full(len(V), -dp)], 1), G.get('floor', PLASTIC), G.get('rim', PLASTIC), G.get('part', P_RBUMP), G.get('ring'))
    if 'extra_cuts' in c: c['extra_cuts'](b, s, k, dict(zB=zB, zr=zr, zf=zf, R=R, lo=lo, recess=recess, extra=extra, side=side, top=top))
    # ── gaps last, so that nothing paints over them ──
    pnt = lambda extra_w: (lambda q, n: np.isin(s.m, (PAINT, PLASTIC, BLACKP, WHITE)) & extra_w(q, n)); gw = .006
    s.gap(hood, gw, pnt(w_top), GAP)
    if boot: s.gap(boot, gw, pnt(w_boot), GAP)
    for fn, p in doors: s.gap(fn, gw, lambda q, n: side(q, n) & (np.isin(s.m, (PAINT, PLASTIC, BLACKP, WHITE)) | ((s.m == GLOSS) & (q[:, 1] > b.belt(q[:, 2])))), GAP)
    s.gap(lambda x, y, z: y - yfb(z), gw, pnt(lambda q, n: (q[:, 2] < zf - .05) & (n[:, 0] > .3) & (hood(*q.T) > .01)), GAP); s.gap(lambda x, y, z: y - yrb(z), gw, pnt(lambda q, n: (q[:, 2] > zr + .05) & (n[:, 1] < .8)), GAP)
    # ── wheels ──
    ar = [arch(s, b, z, R + .012, ra, hw - g_('well', .33), g_('clad', None)) for z in (zf, zr)]; s.keep(~((np.hypot(s.mid[:, 2] - zf, s.mid[:, 1] - R - .012) < ra * .99) & (s.mid[:, 0] > hw - g_('well', .33) + .005)) & ~((np.hypot(s.mid[:, 2] - zr, s.mid[:, 1] - R - .012) < ra * .99) & (s.mid[:, 0] > hw - g_('well', .33) + .005)))
    if g_('clad', None): s.region(lambda x, y, z: np.minimum(np.hypot(z - zf, y - R - .012), np.hypot(z - zr, y - R - .012)) - ra - D['clad'][1], lambda q, n: (n[:, 0] > .3) & np.isin(s.m, (PAINT,)), m=D['clad'][0])
    wl = wheel(R, c['tw'], c.get('rim', 'five'), rim=c.get('rimm')); xo = lambda z: float(b.xat(z, R + ra * .8)) - g_('inset', .012) - c['tw'] / 2; k.wheels.append((wl, [(sx * xo(z), R, z, z < 0) for z in (zf, zr) for sx in (-1, 1)]))
    # ── what is bolted on ──
    yh = lambda z: float(b.crease(z)) - g_('hdl', .035)
    for z in [float(zB(.85)) - .17] + ([float(min(zE(.95), zr + .2)) - .20 + g_('hdl2', 0)] if len(doors) > 1 else []): y = yh(z); x = float(b.xat(z, y)); a = math.degrees(math.atan2(float(b.crease(z + .1) - b.crease(z - .1)), .2)); H.append((rbox((.020, .030, .20), .009, g_('hdlm', PAINT)) + rbox((.03, .024, .03), .008, GLOSS).at(-.012, 0, .075) + rbox((.03, .024, .03), .008, GLOSS).at(-.012, 0, -.075)).rot('x', -a).at(x + .026, y, z).part(P_DOORR if z < zB(.85) else P_RDOORR)); H.append(blob(lambda X, Y, Z: ((X / .010) ** 2 + (Y / .034) ** 2 + (Z / .075) ** 2 - 1) * .008, (-.012, -.036, -.077), (.012, .036, .077), .009, GAP).at(x - .0065, y, z).part(P_DOORR if z < zB(.85) else P_RDOORR))
    zm = g_('mz', float(zA(b.belt(-.6) + .09)) + .07); ym = float(b.belt(zm)) + g_('my', .105); xm = float(b.xat(zm, ym - .07)) + g_('mx', .155); ms = g_('ms', 1.)
    mf = lambda X, Y, Z: rmax(.045, np.abs(X) - .118 + .15 * np.maximum(0, -Z), np.abs(Y + .012 * (X / .1)) - .073 - .02 * X, -Z - .095 + 1.6 * X * X + 1.2 * Y * Y, Z - .038); q = blob(mf, (-.13, -.1, -.12), (.13, .1, .05), .013, PAINT); q.m[q.P[..., 1].mean(1) < -.028] = g_('mlow', GLOSS); q.m[(q.N.mean(1)[:, 2] > .9)] = GLOSS; glass = plate(outline([(-.098, -.052, .03), (.098, -.056, .03), (.10, .054, .03), (-.10, .050, .03)]), 'z', .0385, .0392, CHROME, back=False); arm = tube([(-.17, -.105, .0), (-.11, -.075, -.01), (-.04, -.045, -.02)], [.026, .022, .02], 7, GLOSS, sx=1.4)
    H.append(join([q, glass, arm]).scale(ms).rot('y', -8).at(xm, ym, zm).part(P_MIRR))
    # headlamp units
    ca, sa = math.cos(math.radians(hl['a'])), math.sin(math.radians(hl['a']))
    for u, y, r, kind in hl['units']:
        xs = np.linspace(.2, hw - .02, 60); zs = b.zat(xs, np.full(60, y), -1); us = uf(xs, y, zs); x = float(np.interp(u, us, xs)); z = float(np.interp(u, us, zs)); q = {'p': lambda: join([projector(r), bowl(r * 1.55, r * .9, GLOSS)]), 'b': lambda: join([bowl(r * 1.35, r * 1.1), projector(r * .42)]), 'x': lambda: rbox((r * 2, r * 1.0, .02), .006, HEAD)}[kind](); H.append(q.at(x - sa * .038 * 1, y, z + ca * .040 + .012).part(P_LFR))
    for pts, r, m in hl.get('strips', ()): P = A(pts); xs = np.linspace(.15, hw - .005, 160); T = []
    if hl.get('strips'):
        for pts, r, m in hl['strips']:
            T = []
            for u, y in pts: X = np.linspace(.15, hw - .02, 70); Z = b.zat(X, np.full(70, y), -1); Z = np.where(X > hw * .97, Z, Z); U = uf(X, y, Z); T.append((float(np.interp(u, U, X)) - sa * .022, y, float(np.interp(u, U, Z)) + ca * .022))
            H.append(tube(T, r, 5, m, P_LFR))
    for bar in c.get('bars', ()): # slats across the grille
        X = np.linspace(0, bar['x'], bar.get('n', 9)); Z = b.zat(X, np.full(len(X), bar['y']), -1) + bar.get('in', .010); q = tube([(x, bar['y'] + bar.get('bend', 0) * (x / bar['x']) ** 2, z) for x, z in zip(X, Z)], bar.get('r', .008), 6, bar.get('m', CHROME), P_FBUMP, cap=False); H.append(q)
    # plates
    for y, end, part in ((g_('py', .40), -1, P_FBUMP), (g_('pyr', .80), 1, g_('prp', P_BOOT))):
        z = float(b.zat(.0, y, end)); sl = float(b.zat(.0, y + .05, end) - b.zat(.0, y - .05, end)) / .1; q = join([rbox((.56, .135, .014), .005, GLOSS), rbox((.53, .118, .006), .002, CHROME).at(0, 0, .008), plate(outline([(-.26, -.055, .012), (.26, -.055, .012), (.26, .055, .012), (-.26, .055, .012)]), 'z', .0112, .0113, TAG, uv=(0, 1, 1, 0), back=False)]); q = q if end > 0 else q.rot('y', 180); a = math.degrees(math.atan(sl)); Wh.append(q.rot('x', a).at(0, y, z + end * (.012 + (.02 if end < 0 else .006))).part(part))
    # wipers, fin, exhaust
    if g_('wipers', True):
        for x0, x1, y0_, y1_ in ((-.58, -.02, .025, .10), (.10, .62, .025, .085)): T = []; X = np.linspace(x0, x1, 7); Y = cowl + np.linspace(y0_, y1_, 7); Z = b.zat(X, Y, -1); Wh.append(tube(np.stack([X, Y + .010, Z - .016], 1), .007, 5, PLASTIC, P_BODY)); Wh.append(tube([(x0 + .02, cowl - .02, float(b.zat(x0, cowl + .01, -1)) - .03), (X[2], Y[2] + .02, Z[2] - .03), (X[3], Y[3] + .014, Z[3] - .024)], .009, 5, PLASTIC, P_BODY))
    if g_('fin', True): z = g_('finz', float(b.bl(rtop)) - .22); y = float(b.roof(z)); Wh.append(blob(lambda X, Y, Z: rmax(.012, np.abs(X) - .022 * np.clip(1 - Y / .075, .15, 1), Y - .062 * np.clip((Z + .10) / .17, 0, 1) ** .8, -Z - .10, Z - .062 + .2 * Y, -Y - .012), (-.03, -.012, -.11), (.03, .08, .07), .010, PAINT).at(0, y - .004, z).part(P_BODY))
    for x in g_('pipes', (.52,)): y = g_('pipey', .285); z = float(b.zat(x, y + .05, 1)); H.append(join([lathe([(.036, -.10), (.040, .02), (.034, .02), (.032, -.09), (1e-5, -.09)], 12, CHROME, 'z', sharp=40).scale(1.35, 1, 1)]).at(x, y, z - .015).part(P_RBUMP))
    if g_('fuel', True): z, y = g_('fuelz', zr + .22), g_('fuely', .84); Wh.append(on_side(b, outline([(z - .085, y - .075, .04), (z + .085, y - .075, .04), (z + .085, y + .075, .04), (z - .085, y + .075, .04)]), .005, GAP, P_BODY))
    # ── inside ──
    zd = float(b.ws(cowl)) + b.bow * .3 + g_('dash', .34); yd = float(b.topc(b.ws(cowl))) + g_('dashy', .02); hip = g_('hip', (.37, .55, .12)); rear = g_('rearseat', (.98, .56)); ck = cockpit(b, c, zd, yd, .22, hip, rear, g_('seat', SEAT)); Wh.append(ck); Wh.append(sheet([[(x, yy, zz) for x in np.linspace(-hw + .13, hw - .13, 3)] for yy, zz in ((float(b.topc(zd - .5)) - .015, zd - .52), (.25, zd - .56))], UNDER, P_IN).flip())
    if g_('shelf', True): zz = (rear[0] if rear else .6) + .42; Wh.append(sheet([[(x, y, z) for x in np.linspace(-.66, .66, 3)] for y, z in ((float(b.belt(zz)) - .03, zz - .10), (float(b.belt(zz)) + .0, float(b.bl(rlow)) - .10))], DASH, P_IN)); 
    Wh.append(motor(b, c, -h + .32, float(b.ws(cowl)) - .12, float(b.topc(-1.5)) - .02, g_('bayw', .58))); Wh.append(chassis(b, c, float(b.y0(0)) - .012)); Wh.append(rbox((.10, .05, .04), .015, GLOSS, P_IN, (0, ytop - .06, float(b.ws(ytop - .06)) + .07)))
    sh = s.tidy().out(); gl = np.isin(sh.m, (GLASS, PRIVACY)); P = sh.P[gl].reshape(-1, 3).T; sh.e[gl] = np.clip(-np.min([w(*P) for w in wins], 0), 0, 1).reshape(-1, 3); sh.N = np.where((sh.m == GAP)[:, None, None], sh.N, sh.N)
    decal_uv(sh, getattr(s, 'decals', [])); k.cells = [[float(x) for x in q[5]] for q in getattr(s, 'decals', [])]; k.half = [sh] + [q for q in extra if q is not None] + Lens + ar + H; k.whole = Wh; k.b = b; k.info = dict(L=c.get('len', b.L), W=c.get('wid', b.W), H=c.get('tall', b.H), ax=[zf, zr], R=R, belt=float(b.belt(0)), hood=[float(b.ws(cowl)) - .10, float(b.topc(b.ws(cowl))) - .01], doorz=[float(zd0(.6)), float(zB(.6))], rdoorz=float(zB(.6)) + .03)
    k.far = far_car(b, zA, zC, cowl, ytop, rtop, rlow, zf, zr, R, k, c)
    if 'more' in c: c['more'](b, s, k, dict(zB=zB, zA=zA, zC=zC, zr=zr, zf=zf, R=R, cowl=cowl, ytop=ytop, rtop=rtop))
    return k
