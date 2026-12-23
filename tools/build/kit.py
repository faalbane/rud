"""Everything that is bolted onto the walls and roofs, stands on them, or is left when they fall: lists of quads, 8 or 32 to a "meshlet". Metres, y up, +z = outwards / front.
Colours: the first five slots belong to the building (wall, trim, frame, accent, instance tint), the others are PALETTE entries. Occlusion per vertex is traced here. Own work, CC0."""
import math, random
import numpy as np
from numba import njit, prange
import mats
MAT = {n: i for i, n in enumerate(mats.NAMES)}; MAT.update(sign=24, glass=25, lamp=26, beacon=27, ad=28, hazard=29, net=30, void=31)
WALL, TRIM, FRAME, ACC, TINT = range(5)
PALETTE = dict(galv=(.46, .47, .48), dark=(.055, .055, .06), white=(.74, .74, .71), concrete=(.38, .37, .345), steel=(.30, .31, .33), rust=(.20, .085, .04), wood=(.24, .14, .08), red=(.42, .035, .02), yellow=(.60, .38, .03), blue=(.04, .10, .24), green=(.05, .13, .08), copper=(.22, .40, .33), clay=(.34, .13, .07), slate=(.10, .11, .125), zinc=(.33, .36, .39), tar=(.075, .073, .072), gravel=(.40, .38, .35), brick=(.30, .125, .085), rubble=(.335, .335, .33), rebar=(.16, .075, .04), insul=(.58, .47, .20), plywood=(.33, .24, .145), char=(.018, .017, .016), cloth=(.45, .42, .37), glassy=(.03, .045, .05), lampw=(1, .92, .8), beacr=(1, .06, .03), orange=(.55, .17, .025), lead=(.22, .23, .25), leaf=(.045, .10, .03), sand=(.52, .43, .30), black=(.012, .012, .013), dust=(.285, .262, .225))
PAL = {n: 8 + i for i, n in enumerate(PALETTE)}
MODELS = []

class Model:
    """cls: quads per instance (8 or 32); ground: something solid lies under y = 0; ao: trace occlusion; cut: thin, seen from both sides."""
    def __init__(s, name, cls=32, ground=True, ao=True, cut=False): s.name, s.cls, s.ground, s.ao, s.cut, s.q, s.near = name, cls, ground, ao, cut, [], []; MODELS.append(s)   # near: other models that stand in its light
    def quad(s, p, mat, col, n=None, uv=None, ns=None, lum=1.0):
        p = np.array(p, np.float32)
        if n is None: n = np.cross(p[1] - p[0], p[3] - p[0]); n = n if np.linalg.norm(n) > 1e-9 else np.cross(p[2] - p[1], p[3] - p[1])
        n = np.array(n, np.float32); n /= np.linalg.norm(n) + 1e-9; s.q.append((p, np.array(ns, np.float32) if ns is not None else np.repeat(n[None], 4, 0), MAT[mat], col if isinstance(col, int) else PAL[col], uv, lum)); return s
    def box(s, x0, y0, z0, x1, y1, z1, mat, col, faces='xXyYzZ', turn=0.0, tilt=0.0, about=None):
        """faces: small letter = low side. turn about y, tilt about x, around the middle (or `about`)."""
        P = lambda x, y, z: (x, y, z); F = dict(z=[P(x1, y0, z0), P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0)], Z=[P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], x=[P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0)], X=[P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1)], y=[P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)], Y=[P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0)])
        c = np.array(about or ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), np.float32); ct, st, cp, sp = math.cos(turn), math.sin(turn), math.cos(tilt), math.sin(tilt); R = np.array([[ct, 0, st], [0, 1, 0], [-st, 0, ct]]) @ np.array([[1, 0, 0], [0, cp, -sp], [0, sp, cp]])
        for f in faces: s.quad((np.array(F[f], np.float32) - c) @ R.T.astype(np.float32) + c, mat, col)
        return s
    def beam(s, a, b, t, mat, col, t2=None, faces=4):
        """Square bar from a to b, no ends."""
        a, b = np.array(a, np.float32), np.array(b, np.float32); d = b - a; L = np.linalg.norm(d); d /= L; u = np.cross(d, (0, 1, 0) if abs(d[1]) < .95 else (1, 0, 0)); u /= np.linalg.norm(u); v = np.cross(d, u); h, k = t / 2, (t2 or t) / 2; c = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        for i in range(faces): (p, q), (r, w) = c[i], c[(i + 1) % 4]; s.quad([a + u * p * h + v * q * h, a + u * r * h + v * w * h, b + u * r * k + v * w * k, b + u * p * k + v * q * k], mat, col, n=(u * (p + r) + v * (q + w)))
        return s
    def tube(s, c, r, h, n, mat, col, r2=None, a0=0.0, a1=math.tau, cap=None, axis='y', inside=False, smooth=True):
        """Upright (or lying) cylinder or cone; cap closes the top with pairs of triangles."""
        r2 = r if r2 is None else r2; A = [a0 + (a1 - a0) * i / n for i in range(n + 1)]; k = -1 if inside else 1; sl = (r - r2) / max(h, 1e-6)
        T = (lambda x, y, z: (c[0] + x, c[1] + y, c[2] + z)) if axis == 'y' else (lambda x, y, z: (c[0] + y, c[1] + x, c[2] - z)) if axis == 'x' else (lambda x, y, z: (c[0] + x, c[1] - z, c[2] + y)); D = lambda x, y, z: np.array(T(x, y, z), np.float32) - np.array(c, np.float32)
        for p, q in zip(A, A[1:]):
            sp, cp, sq, cq = math.sin(p), math.cos(p), math.sin(q), math.cos(q); m = (p + q) / 2; nn = [D(k * sp, k * sl, k * cp), D(k * sq, k * sl, k * cq), D(k * sq, k * sl, k * cq), D(k * sp, k * sl, k * cp)] if smooth else [D(k * math.sin(m), k * sl, k * math.cos(m))] * 4; nn = np.array(nn, np.float32); nn /= np.linalg.norm(nn, axis=1, keepdims=True)
            v = [T(r * sp, 0, r * cp), T(r * sq, 0, r * cq), T(r2 * sq, h, r2 * cq), T(r2 * sp, h, r2 * cp)]; uv = [(p * r, 0), (q * r, 0), (q * r, h), (p * r, h)]
            if inside: v = v[::-1]; nn = nn[::-1]; uv = uv[::-1]
            s.quad(v, mat, col, ns=nn, uv=uv)
        if cap:
            for i in range(0, n, 2): p, m, q = A[i], A[i + 1], A[min(i + 2, n)]; s.quad([T(0, h, 0), T(r2 * math.sin(p), h, r2 * math.cos(p)), T(r2 * math.sin(m), h, r2 * math.cos(m)), T(r2 * math.sin(q), h, r2 * math.cos(q))], cap[0], cap[1], n=D(0, 1, 0))
        return s
    def grid(s, f, nu, nv, mat, col, uv=None, facets=False):
        """Curved surface f(u, v) -> point, u and v from 0 to 1, with smooth normals."""
        P = np.array([[f(i / nu, j / nv) for i in range(nu + 1)] for j in range(nv + 1)], np.float32); du = np.gradient(P, axis=1); dv = np.gradient(P, axis=0); N = np.cross(du, dv); N /= np.linalg.norm(N, axis=2, keepdims=True) + 1e-9
        for j, near in ((0, 1), (nv, nv - 1)):   # where a whole row meets in one point: its axis. A normal of no length is a black hole in the picture
            if np.abs(P[j] - P[j, :1]).max() < 1e-6: a = N[near, :nu].mean(0); N[j] = a / (np.linalg.norm(a) + 1e-9)
        if uv is None: L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=1), axis=2).mean(0))]); H = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=2).mean(1))]); uv = lambda u, v: (L[round(u * nu)], H[round(v * nv)])   # metres along the surface: a texture frame per corner would swirl
        for j in range(nv):
            for i in range(nu): k = [(j, i), (j, i + 1), (j + 1, i + 1), (j + 1, i)]; s.quad([P[a] for a in k], mat, col, ns=[N[a] for a in k] if not facets else [np.cross(P[k[1]] - P[k[0]], P[k[2]] - P[k[0]]) + np.cross(P[k[2]] - P[k[0]], P[k[3]] - P[k[0]])] * 4, uv=[uv(a[1] / nu, a[0] / nv) for a in k] if uv else None)
        return s

@njit(parallel=True)
def trace(P, N, A, E1, E2, ground, rays):
    """Share of cosine-weighted rays from each point that leave without hitting one of the triangles (corner, two edges) within 3 m."""
    out = np.empty(len(P), np.float32)
    for i in prange(len(P)):
        nx, ny, nz = N[i, 0], N[i, 1], N[i, 2]
        if abs(ny) < .9: ux, uy, uz = nz, 0.0, -nx
        else: ux, uy, uz = 0.0, -nz, ny
        l = math.sqrt(ux * ux + uy * uy + uz * uz); ux /= l; uy /= l; uz /= l; vx, vy, vz = ny * uz - nz * uy, nz * ux - nx * uz, nx * uy - ny * ux; ox, oy, oz = P[i, 0] + nx * .012, P[i, 1] + ny * .012, P[i, 2] + nz * .012; free = 0
        for k in range(rays):
            e = (k + .5) / rays; r = math.sqrt(e); c, s, h = r * math.cos(k * 2.399963), r * math.sin(k * 2.399963), math.sqrt(1 - e); dx, dy, dz = ux * c + vx * s + nx * h, uy * c + vy * s + ny * h, uz * c + vz * s + nz * h; hit = ground and dy < 0 and oy > -.02 and -oy / dy < 3.0
            if not hit:
                for t in range(len(A)):
                    ax, ay, az, bx, by, bz = E1[t, 0], E1[t, 1], E1[t, 2], E2[t, 0], E2[t, 1], E2[t, 2]; px, py, pz = dy * bz - dz * by, dz * bx - dx * bz, dx * by - dy * bx; det = ax * px + ay * py + az * pz
                    if abs(det) < 1e-9: continue
                    f = 1 / det; qx, qy, qz = ox - A[t, 0], oy - A[t, 1], oz - A[t, 2]; w = (qx * px + qy * py + qz * pz) * f
                    if w < 0 or w > 1: continue
                    gx, gy, gz = qy * az - qz * ay, qz * ax - qx * az, qx * ay - qy * ax; g = (dx * gx + dy * gy + dz * gz) * f
                    if g < 0 or w + g > 1: continue
                    if 1e-4 < (bx * gx + by * gy + bz * gz) * f < 3.0: hit = True; break
            free += not hit
        out[i] = free / rays
    return out
def occlude(m):
    P = np.concatenate([q[0] for q in m.q]); N = np.concatenate([q[1] for q in m.q]); C = np.repeat(np.array([q[0].mean(0) for q in m.q]), 4, 0)
    if not m.ao: return np.ones(len(P), np.float32)
    T = np.concatenate([[q[0][[0, 1, 2]], q[0][[0, 2, 3]]] for q in m.q + [q for o in m.near for q in o.q]]).astype(np.float64); return trace((P * .92 + C * .08).astype(np.float64), N.astype(np.float64), T[:, 0], T[:, 1] - T[:, 0], T[:, 2] - T[:, 0], m.ground, 48)

R = random.Random(5); S, V = [(0, 0), (1, 0), (1, 1), (0, 1)], [(1, 0), (1, 1), (0, 1), (0, 0)]   # V = writing that runs downwards
def model(name, cls=32, **k): return Model(name, cls, **k)
# ── plain shapes, 1 m across, stretched by the instance ─────────────────────────────────────────────
model('unit', 1, ao=False).quad([(-.5, 0, 0), (.5, 0, 0), (.5, 1, 0), (-.5, 1, 0)], 'plaster', WALL)
mats_of = lambda n, mat, c=TINT: model(f'{n}_{mat}', 8, ground=False, ao=False)
for t in ('steel', 'concrete', 'plaster', 'metal', 'plate', 'timber', 'corrugated', 'louvre', 'stone', 'ashlar', 'brick', 'glass', 'lamp', 'beacon', 'seam', 'hazard', 'asphalt', 'net'): mats_of('box', t).box(-.5, -.5, -.5, .5, .5, .5, t, TINT)
for t in ('steel', 'plate', 'concrete', 'plaster', 'brick'): mats_of('pipe', t).tube((0, -.5, 0), .5, 1, 8, t, TINT)
for t in ('plate', 'concrete', 'metal'): m = mats_of('drum', t); m.cls = 32; m.tube((0, -.5, 0), .5, 1, 20, t, TINT, cap=(t, TINT))
for t in ('shingle', 'claytile', 'seam', 'plaster', 'corrugated', 'brick', 'siding'): m = mats_of('gable', t); m.quad([(-.5, 0, .5), (.5, 0, .5), (.5, 1, 0), (-.5, 1, 0)], t, TINT); m.quad([(.5, 0, -.5), (-.5, 0, -.5), (-.5, 1, 0), (.5, 1, 0)], t, TINT); m.quad([(-.5, 0, -.5), (-.5, 0, .5), (-.5, 1, 0), (-.5, 1, 0)], 'plaster', WALL); m.quad([(.5, 0, .5), (.5, 0, -.5), (.5, 1, 0), (.5, 1, 0)], 'plaster', WALL)
for t in ('shingle', 'claytile', 'seam'): m = mats_of('hip', t); m.quad([(-.5, 0, .5), (.5, 0, .5), (.25, 1, 0), (-.25, 1, 0)], t, TINT); m.quad([(.5, 0, -.5), (-.5, 0, -.5), (-.25, 1, 0), (.25, 1, 0)], t, TINT); m.quad([(-.5, 0, -.5), (-.5, 0, .5), (-.25, 1, 0), (-.25, 1, 0)], t, TINT); m.quad([(.5, 0, .5), (.5, 0, -.5), (.25, 1, 0), (.25, 1, 0)], t, TINT)
for t in ('seam', 'corrugated', 'glass'): m = mats_of('saw', t); m.quad([(-.5, 1, .5), (.5, 1, .5), (.5, 0, -.5), (-.5, 0, -.5)][::1], t, TINT, n=(0, 1, -1)); m.quad([(-.5, 0, .5), (.5, 0, .5), (.5, 1, .5), (-.5, 1, .5)], 'glass', 'glassy'); m.quad([(-.5, 0, -.5), (-.5, 0, .5), (-.5, 1, .5), (-.5, 0, -.5)], 'corrugated', WALL); m.quad([(.5, 0, .5), (.5, 0, -.5), (.5, 0, -.5), (.5, 1, .5)], 'corrugated', WALL)
for t in ('seam', 'shingle', 'claytile'): m = model('slope_' + t, 8, ground=False, ao=False); w_ = ('seam', TINT) if t == 'seam' else ('plaster', WALL); m.quad([(-.5, 0, 0), (.5, 0, 0), (.5, 1, -1), (-.5, 1, -1)], t, TINT); m.quad([(-.5, 0, -1), (-.5, 0, 0), (-.5, 1, -1), (-.5, 1, -1)], *w_); m.quad([(.5, 0, 0), (.5, 0, -1), (.5, 1, -1), (.5, 1, -1)], *w_)
m = model('gutter', 8, ground=False, ao=False); m.box(-.5, 0, -.5, .5, .14, .5, 'timber', 'white', 'xXzZy')
m = model('letters', 8, ground=False, ao=False); m.quad([(-.5, -.5, .5), (.5, -.5, .5), (.5, .5, .5), (-.5, .5, .5)], 'sign', 'white', uv=S)
model('cone', 32, ground=False, ao=False).tube((0, 0, 0), .5, 1, 20, 'plate', TINT, r2=.01)
model('ball', 32, ground=False, ao=False).grid(lambda u, v: (.5 * math.sin(u * math.tau) * math.sin(v * math.pi), -.5 * math.cos(v * math.pi), .5 * math.cos(u * math.tau) * math.sin(v * math.pi)), 8, 4, 'plate', TINT)

# ── runs along the edge of a roof: x from -0.5 to 0.5 is stretched over the whole wall, y = 0 is the roof, z = 0 the plane of the glass ──
def run(name, prof, mat, col, cls=8, over=None):
    """prof: outline as (z, y) points from the outside bottom over the top to the inside; over = {segment: (mat, colour)}."""
    m = model(name, cls, ground=False, ao=False)
    for i, ((z0, y0), (z1, y1)) in enumerate(zip(prof, prof[1:])): a = (over or {}).get(i, (mat, col)); m.quad([(-.5, y0, z0), (.5, y0, z0), (.5, y1, z1), (-.5, y1, z1)], *a)
    for x, k in ((-.5, 1), (.5, -1)):
        zs = [p[0] for p in prof]; ys = [p[1] for p in prof]; q = [(x, min(ys), min(zs)), (x, min(ys), max(zs) * .5 + min(zs) * .5), (x, max(ys), max(zs) * .5 + min(zs) * .5), (x, max(ys), min(zs))]; m.quad(q[::k], mat, col, n=(-k, 0, 0))
    return m
cop = lambda z, y, zi=-.12: [(z, -.04), (z, y), (z + .06, y), (z + .06, y + .10), (zi - .04, y + .10), (zi, y), (zi, 0)]
for n, mt, z in (('brick', 'brick', .215), ('plaster', 'plaster', .275), ('concrete', 'concrete', .40), ('stone', 'ashlar', .29), ('tiles', 'tiles', .195)): run(f'parapet_{n}', cop(z, .95), mt, WALL, over={1: ('stone', TRIM), 2: ('stone', TRIM), 3: ('stone', TRIM), 4: ('stone', TRIM)})
run('parapet_metal', [(.10, -.10), (.10, 1.25), (.13, 1.25), (.13, 1.33), (-.22, 1.33), (-.18, 0)], 'metal', FRAME); run('parapet_low', [(.16, -.30), (.16, .28), (-.12, .28), (-.10, 0)], 'metal', TRIM)
run('cornice_stone', [(.21, -.95), (.34, -.86), (.34, -.62), (.52, -.40), (.52, -.26), (.80, -.10), (.84, .06), (.20, .16)], 'stone', TRIM, cls=32); run('cornice_wood', [(.21, -1.0), (.30, -.95), (.30, -.45), (.62, -.30), (.70, -.02), (.70, .08), (.20, .20)], 'timber', ACC, cls=32); run('cornice_deco', [(.56, -.5), (.68, -.45), (.68, .30), (.60, .34), (.60, .85), (.48, .9), (.48, 1.5), (-.10, 1.5), (-.10, 0)], 'stone', TRIM, cls=32); run('eaves', [(.13, -.30), (.62, -.12), (.66, .02), (.1, .30)], 'timber', TRIM)
m = model('dentils', 32, ground=False); [m.box(-3.4 + k * .97, -.66, .24, -3.4 + k * .97 + .42, -.36, .47, 'stone', TRIM, 'xXyZ') for k in range(8)]
m = model('brackets', 32, ground=False); [m.box(-3.2 + k * 1.28, -.90, .24, -3.2 + k * 1.28 + .24, -.10, .60, 'timber', ACC, 'xXyZ') for k in range(6)]
# corners: outside edge of two walls that meet, x = z = 0 on the edge of the cell; stretched to the height of the cell
for n, mt, col, d in (('brick', 'brick', WALL, .215), ('plaster', 'plaster', WALL, .27), ('concrete', 'concrete', WALL, .39), ('stone', 'ashlar', WALL, .57), ('rustic', 'rustic', TRIM, .47), ('siding', 'timber', TRIM, .15), ('metal', 'metal', FRAME, .17), ('sheet', 'metal', TRIM, .17), ('tiles', 'tiles', WALL, .195), ('coffer', 'concrete', WALL, .86), ('stone_s', 'ashlar', WALL, .28), ('rustic_s', 'stone', WALL, .25)): m = model(f'corner_{n}', 8, ground=False, ao=False); i = .34 if n not in ('metal', 'siding', 'sheet') else .14; m.box(-d, 0, -i, i, 1, d, mt, col, 'xXZz')

# ── on the roof ─────────────────────────────────────────────────────────────────────────────────────
def fan(m, x, z, y, r, n=8): m.tube((x, y, z), r, .22, n, 'metal', 'galv'); m.quad([(x - r * .7, y + .2, z + r * .7), (x + r * .7, y + .2, z + r * .7), (x + r * .7, y + .2, z - r * .7), (x - r * .7, y + .2, z - r * .7)], 'louvre', 'dark')
m = model('chiller', 32); m.box(-1.7, .35, -.95, 1.7, 1.95, .95, 'louvre', 'galv', 'xXzZ'); m.quad([(-1.75, 1.95, 1), (1.75, 1.95, 1), (1.75, 1.95, -1), (-1.75, 1.95, -1)], 'metal', 'galv'); fan(m, -.85, 0, 1.95, .62); fan(m, .85, 0, 1.95, .62); [m.box(x, 0, -.95, x + .14, .35, .95, 'steel', 'dark', 'xXZ') for x in (-1.5, 1.36)]; m.box(-1.75, 1.0, .94, 1.75, 1.08, .99, 'metal', 'galv', 'Z')
m = model('split', 8); m.box(-.45, .12, -.2, .45, .82, .2, 'louvre', 'white', 'xXYzZ'); m.box(-.4, 0, -.18, .4, .12, .18, 'steel', 'dark', 'xXZ')
m = model('vents', 32); [(m.tube((x, 0, z), .16, h, 6, 'metal', 'galv'), m.tube((x, h, z), .26, .12, 5, 'metal', 'galv', r2=.05)) for x, z, h in ((-.5, .3, .8), (.55, -.2, 1.2))]; m.box(-.1, 0, .55, .5, .5, 1.0, 'metal', 'galv', 'xXYzZ'); m.box(-.16, .5, .49, .56, .58, 1.06, 'metal', 'galv', 'xXYzZ')
m = model('duct', 32); m.box(-3, .45, -.4, 2.2, 1.15, .4, 'metal', 'galv', 'xYyzZ'); m.box(2.2, 0, -.4, 3.0, 1.15, .4, 'metal', 'galv', 'xXYzZ'); [m.box(x, .42, -.45, x + .06, 1.19, .45, 'metal', 'galv', 'xXYZz') for x in (-1.7, -.3, 1.1)]; [m.box(x, 0, -.3, x + .1, .45, .3, 'steel', 'dark', 'xXZ') for x in (-2.6, -.6)]
m = model('stairhouse', 32); m.box(-1.6, 0, -2.1, 1.6, 2.75, 2.1, 'plaster', WALL, 'xXzZ'); m.box(-1.8, 2.75, -2.3, 1.8, 2.95, 2.3, 'metal', 'dark'); m.box(-.5, .12, 2.1, .5, 2.15, 2.16, 'steel', 'rust', 'xXYZ'); m.box(-.62, 0, 2.1, .62, .12, 2.7, 'concrete', 'concrete', 'xXYZ'); m.box(-.14, 2.32, 2.1, .14, 2.5, 2.3, 'lamp', 'lampw', 'xXyYZ'); m.box(1.6, 1.2, -1.0, 1.7, 2.0, .4, 'louvre', 'galv', 'yYzXZ')
m = model('plantroom', 32); m.box(-.5, 0, -.5, .5, .82, .5, 'louvre', TRIM, 'xXzZ'); m.box(-.52, .82, -.52, .52, 1, .52, 'metal', TRIM); [m.box(sx * .5 - .015, 0, sz * .5 - .015, sx * .5 + .015, .82, sz * .5 + .015, 'metal', FRAME, 'xXzZ') for sx in (-1, 1) for sz in (-1, 1)]; m.ao = False
m = model('watertank', 32); m.tube((0, 3.0, 0), 1.75, 3.5, 12, 'timber', 'wood'); m.tube((0, 6.5, 0), 1.95, 1.25, 12, 'seam', 'lead', r2=.05); [m.quad([(-1.8, 3.0, 1.8), (1.8, 3.0, 1.8), (1.8, 3.0, -1.8), (-1.8, 3.0, -1.8)][::k], 'timber', 'wood') for k in (1, -1)]
m = model('tanklegs', 32); [m.beam((x * 1.35, 0, z * 1.35), (x * 1.2, 3, z * 1.2), .16, 'steel', 'rust') for x in (-1, 1) for z in (-1, 1)]; m.beam((-1.3, .3, 1.3), (1.2, 2.8, 1.2), .08, 'steel', 'rust'); m.beam((1.3, .3, -1.3), (-1.2, 2.8, -1.2), .08, 'steel', 'rust'); m.box(-1.9, 2.85, -.1, 1.9, 3.0, .1, 'steel', 'rust'); m.beam((0, 0, 1.75), (0, 6.6, 1.85), .06, 'steel', 'rust', faces=2)
m = model('skylight', 32); [m.box(-1.6 + 1.2 * k, 0, -.8, -.6 + 1.2 * k, .3, .8, 'metal', 'galv', 'xXzZ') for k in range(3)]; [(m.quad([(-1.6 + 1.2 * k, .3, .8), (-.6 + 1.2 * k, .3, .8), (-.6 + 1.2 * k, .62, 0), (-1.6 + 1.2 * k, .62, 0)], 'glass', 'glassy'), m.quad([(-.6 + 1.2 * k, .3, -.8), (-1.6 + 1.2 * k, .3, -.8), (-1.6 + 1.2 * k, .62, 0), (-.6 + 1.2 * k, .62, 0)], 'glass', 'glassy'), m.quad([(-1.6 + 1.2 * k, .3, -.8), (-1.6 + 1.2 * k, .3, .8), (-1.6 + 1.2 * k, .62, 0), (-1.6 + 1.2 * k, .62, 0)], 'metal', 'galv')) for k in range(3)]
m = model('solar', 32); [(m.box(-2.6, .28, -1.9 + 1.9 * k - .55, 2.6, .34, -1.9 + 1.9 * k + .55, 'glass', 'blue', 'yYzZ', tilt=.38), m.box(-2.4, 0, -2.3 + 1.9 * k, -2.3, .55, -2.2 + 1.9 * k, 'steel', 'galv', 'xXZ'), m.box(2.3, 0, -2.3 + 1.9 * k, 2.4, .55, -2.2 + 1.9 * k, 'steel', 'galv', 'xXZ')) for k in range(3)]
m = model('mast', 32, ground=False); L = [(.55 * math.sin(a), .55 * math.cos(a)) for a in (0, 2.094, 4.189)]; [m.beam((x, 0, z), (x * .25, 10, z * .25), .11, 'steel', 'red', .06) for x, z in L]; [m.beam((L[i][0] * k, y, L[i][1] * k), (L[(i + 1) % 3][0] * k2, y + 2.2, L[(i + 1) % 3][1] * k2), .05, 'steel', 'white', faces=2) for y, k, k2 in ((0, 1, .83), (2.5, .81, .65), (5, .62, .46)) for i in range(3)]
m = model('panels', 32, ground=False); [(m.box(.6 * math.sin(a) - .16, y, .6 * math.cos(a) - .08, .6 * math.sin(a) + .16, y + 1.7, .6 * math.cos(a) + .08, 'metal', 'white', 'xXzZ', turn=a)) for a in (0.2, 2.3, 4.4) for y in (0, 2.4)]
m = model('dishes', 32); [(m.tube((x, 0, 0), .07, h, 4, 'steel', 'galv'), m.grid(lambda u, v, x=x, h=h, r=r: (x + r * v * math.sin(u * math.tau), h + r * v * math.cos(u * math.tau) * .8 + .22 * v * v, .15 + r * v * math.cos(u * math.tau) * .55 - .3 * v * v + .25), 8, 1, 'metal', 'white')) for x, h, r in ((-.9, 1.1, .65), (.9, 1.5, .95))]
m = model('helipad', 32); m.tube((0, .5, 0), 8.2, .35, 16, 'concrete', 'steel', r2=8.4, cap=('concrete', 'steel'), a0=.196, a1=.196 + math.tau); [m.box(*q, 'plaster', 'white', 'Y') for q in ((-1.9, .8, -2.2, -1.2, .875, 2.2), (1.2, .8, -2.2, 1.9, .875, 2.2), (-1.2, .8, -.35, 1.2, .875, .35))]; m.box(-5, 0, -5, 5, .5, 5, 'steel', 'dark', 'xXzZ')
m = model('helipad_ring', 32, ground=False, ao=False); [m.quad([(r0 * math.sin(a), .87, r0 * math.cos(a)), (r1 * math.sin(a), .87, r1 * math.cos(a)), (r1 * math.sin(b), .87, r1 * math.cos(b)), (r0 * math.sin(b), .87, r0 * math.cos(b))], 'plaster', c, n=(0, 1, 0)) for r0, r1, c in ((4.4, 4.9, 'yellow'), (7.7, 8.0, 'white')) for a, b in ((k * math.tau / 16, (k + 1) * math.tau / 16) for k in range(16))]
m = model('coolers', 32); m.box(-2.3, .4, -1.2, 2.3, 2.6, 1.2, 'louvre', 'zinc', 'xXzZ'); m.quad([(-2.3, 2.6, 1.2), (2.3, 2.6, 1.2), (2.3, 2.6, -1.2), (-2.3, 2.6, -1.2)], 'metal', 'zinc'); [m.tube((x, 2.6, 0), .95, .55, 10, 'metal', 'zinc', r2=.8) for x in (-1.15, 1.15)]; [m.quad([(x - .6, 3.0, .6), (x + .6, 3.0, .6), (x + .6, 3.0, -.6), (x - .6, 3.0, -.6)], 'louvre', 'dark') for x in (-1.15, 1.15)]; m.box(-2.3, 0, -1.1, 2.3, .4, -.9, 'steel', 'dark', 'zZ')
m = model('chimney', 8); m.box(-.45, 0, -.35, .45, 1.5, .35, 'brick', 'brick', 'xXzZ'); m.box(-.55, 1.5, -.45, .55, 1.65, .45, 'stone', 'concrete', 'xYzZ')
m = model('pots', 32); m.box(-1.5, 0, -.35, 1.5, 1.9, .35, 'plaster', WALL, 'xXzZ'); m.box(-1.6, 1.9, -.45, 1.6, 2.05, .45, 'stone', TRIM, 'xXYzZ'); [m.tube((-1.2 + .48 * k, 2.05, 0), .12, .55, 4, 'plaster', 'clay', r2=.09) for k in range(5)]
m = model('dormer', 8, ground=False); [m.quad([(x0, y0, .32), (x1, y0, .32), (x1, y1, .32), (x0, y1, .32)], 'stone', TRIM) for x0, x1, y0, y1 in ((-.75, -.45, 0, 1.75), (.45, .75, 0, 1.75), (-.45, .45, 1.5, 1.75))]; m.quad([(-.45, 0, .2), (.45, 0, .2), (.45, 1.5, .2), (-.45, 1.5, .2)], 'glass', 'glassy'); m.quad([(-.05, 0, .24), (.05, 0, .24), (.05, 1.5, .24), (-.05, 1.5, .24)], 'metal', 'white')
m.quad([(-.75, 0, -1.6), (-.75, 0, .32), (-.75, 1.75, .32), (-.75, 1.75, -1.6)], 'seam', 'zinc'); m.quad([(.75, 0, .32), (.75, 0, -1.6), (.75, 1.75, -1.6), (.75, 1.75, .32)], 'seam', 'zinc'); m.quad([(-.88, 1.75, .45), (.88, 1.75, .45), (.88, 1.95, -1.7), (-.88, 1.95, -1.7)], 'seam', 'zinc')

# ── on the walls ────────────────────────────────────────────────────────────────────────────────────
m = model('awning', 8, ground=False, ao=False); m.quad([(-.5, 2.62, 1.75), (.5, 2.62, 1.75), (.5, 3.42, .3), (-.5, 3.42, .3)], 'awning', ACC); m.quad([(.5, 2.62, 1.75), (-.5, 2.62, 1.75), (-.5, 3.42, .3), (.5, 3.42, .3)], 'awning', ACC, n=(0, -1, -.5)); m.quad([(-.5, 2.38, 1.76), (.5, 2.38, 1.76), (.5, 2.63, 1.75), (-.5, 2.63, 1.75)], 'awning', ACC); m.quad([(-.5, 2.62, 1.75), (-.5, 3.42, .3), (-.5, 2.62, .3), (-.5, 2.62, 1.75)], 'awning', ACC, n=(-1, 0, 0)); m.quad([(.5, 3.42, .3), (.5, 2.62, 1.75), (.5, 2.62, .3), (.5, 3.42, .3)], 'awning', ACC, n=(1, 0, 0))
m = model('sign', 8, ground=False, ao=False); m.box(-.5, -.5, -.5, .5, .5, .5, 'metal', 'dark', 'xXyYz'); m.quad([(-.5, -.5, .5), (.5, -.5, .5), (.5, .5, .5), (-.5, .5, .5)], 'sign', TINT, uv=S)
m = model('ad', 8, ground=False, ao=False); m.box(-.5, -.5, -.5, .5, .5, .5, 'metal', 'dark', 'xXyYz'); m.quad([(-.5, -.5, .5), (.5, -.5, .5), (.5, .5, .5), (-.5, .5, .5)], 'ad', TINT, uv=S)
m = model('blade', 8, ground=False, ao=False); m.box(-.09, -.5, 0, .09, .5, 1, 'metal', 'dark', 'yYzZ'); m.quad([(-.095, -.5, 0), (-.095, -.5, 1), (-.095, .5, 1), (-.095, .5, 0)], 'sign', TINT, uv=V); m.quad([(.095, -.5, 1), (.095, -.5, 0), (.095, .5, 0), (.095, .5, 1)], 'sign', TINT, uv=V)
m = model('entrance', 32, ground=False); m.box(-3, 3.05, .2, 3, 3.3, 2.6, 'metal', FRAME); m.box(-2.7, 3.0, .5, 2.7, 3.05, 2.3, 'lamp', 'lampw', 'y'); [m.beam((x, 3.3, 2.3), (x, 4.6, .25), .05, 'steel', FRAME) for x in (-2.4, 2.4)]; [m.box(x, 0, 2.2, x + .14, 3.05, 2.34, 'metal', FRAME, 'xXzZ') for x in (-2.8, 2.66)]
def escape(name, down):
    m = model(name, 32, ground=False); I = 'dark'; m.box(-2.3, 0, .3, 2.3, .06, 1.45, 'net', I, 'yYZ'); [m.box(-2.3, y, 1.42, 2.3, y + .04, 1.46, 'steel', I, 'YZ') for y in (.35, .65, .95)]; [m.box(x, 0, .3, x + .05, .99, 1.46, 'net', I, 'xX') for x in (-2.3, 2.25)]
    if down: [m.beam((-1.5, 0 - 0, z), (1.3, 3.72, z), .09, 'steel', I) for z in (.55, 1.05)]; [m.box(-1.5 + 2.8 * k / 7, 3.72 * k / 7 - .02, .55, -1.5 + 2.8 * k / 7 + .24, 3.72 * k / 7 + .02, 1.05, 'steel', I, 'Y') for k in range(1, 7)]
    [m.beam((x, 0, 1.3), (x, -.8, .25), .05, 'steel', I, faces=2) for x in (-2.0, 2.0)]; return m
escape('escape', True)
m = model('window_ac', 8, ground=False); m.box(-.34, 0, 0, .34, .42, .42, 'louvre', 'white', 'xXyYZ')
m = model('gooseneck', 8, ground=False); m.beam((0, 0, 0), (0, .25, .7), .04, 'steel', 'dark', faces=4); m.box(-.17, .02, .6, .17, .22, .95, 'metal', 'dark', 'xXYZ')
m = model('stoop', 32); [m.box(-.85, 0, .3 + .32 * (7 - k), .85, .19 * (k + 1), .3 + .32 * (8 - k), 'stone', WALL, 'YZ') for k in range(8)]; [(m.quad([(x, 0, 2.95), (x, 0, .3), (x, 2.2, .3), (x, .5, 2.95)][::k], 'stone', WALL, n=(-k, 0, 0)), m.quad([(x + k * .3, 0, 2.95), (x + k * .3, 0, .3), (x + k * .3, 2.2, .3), (x + k * .3, .5, 2.95)][::-k], 'stone', WALL, n=(k, 0, 0)), m.quad([(min(x, x + k * .3), .5, 2.95), (max(x, x + k * .3), .5, 2.95), (max(x, x + k * .3), 2.2, .3), (min(x, x + k * .3), 2.2, .3)], 'stone', WALL), m.quad([(min(x, x + k * .3), 0, 2.95), (max(x, x + k * .3), 0, 2.95), (max(x, x + k * .3), .5, 2.95), (min(x, x + k * .3), .5, 2.95)], 'stone', WALL)) for x, k in ((-1.15, 1), (1.15, -1))]

# ── what is left ────────────────────────────────────────────────────────────────────────────────────
def outline(a, b, r):
    """A broken plate seen from above: two old edges, the others fresh. Counter-clockwise in (x, -z)."""
    return [(-a, -b), (a * r.uniform(.55, 1), -b * r.uniform(.8, 1)), (a, b * r.uniform(-.5, .4)), (a * r.uniform(.0, .7), b), (-a * r.uniform(.75, 1), b * r.uniform(.4, .95))]
class Heap:
    """What a building leaves, 8.4 m across and a sixth of that high: a mound of dust and crumbs whose rim runs out (cut program: the shader frays it by distance from the middle), and pages of slabs, blocks and beams that LIE on it."""
    R, H = 4.2, 1.4
    def __init__(s, name, seed, col, flat=1.0):
        s.r, s.name, s.flat, s.tops = random.Random(seed), name, flat, []; n = np.random.default_rng(seed).random((9, 9)); s.lump = n; s.dome = m = model(name, 32, cut=True); g = 8
        def f(u, v):
            i, j = round(u * g), round(v * g); x, z = u * 2 - 1, v * 2 - 1; d = max(abs(x), abs(z)); e = math.hypot(x, z) or 1; k = d / e * s.R * (1 if d > .99 else .97 + .1 * (n[i, j] - .5)); X, Z = x * k, z * k; return (X, s.high(X, Z) + (d < .99) * .30 * (n[(i * 5 + 2) % 9, (j * 7 + 3) % 9] - .55) - .03, -Z)
        m.grid(f, g, g, 'gravel', col, uv=lambda u, v: (f(u, v)[0] * .42, f(u, v)[2] * .42)); s.pages = []
    def high(s, x, z): return s.flat * s.H * max(0, 1 - (x * x + z * z) / s.R ** 2) ** 1.8
    def page(s, n, fill):
        """Up to n quads of pieces, the large ones first."""
        s.m = m = model(f'{s.name}_{"bcd"[len(s.pages)]}', 32); m.near = [s.dome]; s.pages.append(m); s.tops = []; s.at = s.r.uniform(0, 6); fill(s)
        while len(m.q) + 4 <= n: s.crumb()
        assert len(m.q) <= n, (m.name, len(m.q))
    def spot(s, lo=.0, hi=.86):
        """Next place on the mound, spread evenly, and the slope there with some disorder: the normal of what lies on it, never more than about 33 degrees."""
        s.at += 2.39996 + s.r.uniform(-.3, .3); d = s.R * math.sqrt(s.r.uniform(lo * lo, hi * hi)); x, z = d * math.cos(s.at), d * math.sin(s.at); e = .1; g = ((s.high(x - e, z) - s.high(x + e, z)) / (2 * e), (s.high(x, z - e) - s.high(x, z + e)) / (2 * e)); a, t = s.r.uniform(0, 6.283), s.r.uniform(.05, .42); n = np.array([g[0] * .7 + t * math.cos(a), 1, g[1] * .7 + t * math.sin(a)]); return x, z, n / np.linalg.norm(n)
    def lay(s, x, z, n, size, t, sink):
        """Height at which a piece comes to rest on what is there already, and its axes."""
        y = max([s.high(x, z)] + [h for X, Z, w, h in s.tops if math.hypot(X - x, Z - z) < (w + size) * .5]) - sink * t; s.tops.append((x, z, size, min(y + t * .8, s.high(x, z) + .75))); a = s.r.uniform(0, 6.283); u = np.array([math.cos(a), 0, math.sin(a)]); u -= n * (u @ n); u /= np.linalg.norm(u); return np.array([x, y, z]), u, np.cross(u, n)
    def prism(s, P, t, c, u, v, n, top, side, hidden=-.5):
        """Plate with outline P (x, w; w = -v) and thickness t around c. What faces the ground is left out."""
        q = lambda p, h: c + u * p[0] - v * p[1] + n * h; k = len(P); s.m.quad([q(P[0], t), q(P[1], t), q(P[2], t), q(P[3], t)], *top, n=n)
        if k > 4: s.m.quad([q(P[0], t), q(P[3], t), q(P[4], t), q(P[4], t)], *top, n=n)
        for i in range(k): a, b = P[i], P[(i + 1) % k]; o = u * (b[1] - a[1]) + v * (b[0] - a[0]); o /= np.linalg.norm(o); (o[1] > hidden) and s.m.quad([q(a, 0), q(b, 0), q(b, t), q(a, t)], *side, n=o)
    def slab(s, a, b, t, top, side=('broken', 'rubble'), hi=.8, bars=0):
        x, z, n = s.spot(0, hi); c, u, v = s.lay(x, z, n, a + b, t, .25); P = outline(a, b, s.r); s.prism(P, t, c, u, v, n, top, side)
        for i in range(bars): e = 2 + i % 2; k = s.r.uniform(.2, .8); p = c + u * (P[e][0] * (1 - k) + P[e + 1][0] * k) - v * (P[e][1] * (1 - k) + P[e + 1][1] * k) + n * t * .5; o = p - c; o /= np.linalg.norm(o); m = p + o * s.r.uniform(.25, .45) + n * .06; s.m.beam(p - o * .1, m, .028, 'steel', 'rebar', faces=2); s.m.beam(m, m + o * s.r.uniform(.1, .3) + u * s.r.uniform(-.3, .3) + np.array([0, s.r.uniform(-.15, .28), 0]), .028, 'steel', 'rebar', faces=2)
    def block(s, w, h, d, mat, hi=.92):
        x, z, n = s.spot(0, hi); c, u, v = s.lay(x, z, n, (w + d) * .6, h, .3); j = lambda k: k * s.r.uniform(.72, 1) / 2; s.prism([(-j(w), -j(d)), (j(w), -j(d)), (j(w), j(d)), (-j(w), j(d))], h, c, u, v, n, mat, mat)
    def crumb(s):
        """A lump with a flat top, three-sided."""
        x, z, n = s.spot(.15, 1.02); w = s.r.uniform(.09, .26) * s.r.uniform(.7, 1.2); c = np.array([x, s.high(x, z) - .05, z]); a = s.r.uniform(0, 6); d = [w * np.array([math.cos(a - k * 2.09), 0, math.sin(a - k * 2.09)]) * s.r.uniform(.7, 1.15) for k in range(3)]; h = n * w * s.r.uniform(.7, 1.25); p, t = [c + e for e in d], [c + e * s.r.uniform(.5, .85) + h for e in d]; mc = ('broken', 'rubble'); s.m.quad([t[0], t[1], t[2], t[2]], *mc); [s.m.quad([p[k], p[(k + 1) % 3], t[(k + 1) % 3], t[k]], *mc) for k in range(3)]
    def lying(s, L, w, h, mat, hi=.6, steel=False):
        """A beam across the mound: both ends rest on it, nothing stands."""
        x, z, _ = s.spot(0, hi); a = s.r.uniform(0, 6.283); d = np.array([math.cos(a), 0, math.sin(a)]); e0, e1 = np.array([x, 0, z]) - d * L / 2, np.array([x, 0, z]) + d * L / 2; e0[1], e1[1] = s.high(e0[0], e0[2]), s.high(e1[0], e1[2]); up = max(s.high(*(e0 + (e1 - e0) * k)[[0, 2]]) - (e0 + (e1 - e0) * k)[1] for k in (.25, .5, .75)); c = (e0 + e1) / 2 + np.array([0, up + .1, 0]); u = (e1 - e0) / np.linalg.norm(e1 - e0); v = np.cross(u, (0, 1, 0)); v /= np.linalg.norm(v); n = np.cross(v, u); q = lambda i, j, k: c + u * i * L / 2 + v * j * w / 2 + n * k * h
        if steel:   # H section: two flanges, the web between them
            for k in (0, 1): s.m.quad([q(-1, 1, k), q(1, 1, k), q(1, -1, k), q(-1, -1, k)], *mat, n=n)
            for j in (-1, 1): s.m.quad([q(-1, j * .12, 0), q(1, j * .12, 0), q(1, j * .12, 1), q(-1, j * .12, 1)][::j], *mat, n=v * j); s.m.quad([q(-1, j, .9), q(1, j, .9), q(1, j, 1), q(-1, j, 1)][::j], *mat, n=v * j)
        else:
            g = [(0, 0), (0, L), (.15, L), (.15, 0)]; s.m.quad([q(-1, 1, 1), q(1, 1, 1), q(1, -1, 1), q(-1, -1, 1)], *mat, n=n, uv=g); [s.m.quad([q(-1, j, 0), q(1, j, 0), q(1, j, 1), q(-1, j, 1)][::j], *mat, n=v * j, uv=g[::j]) for j in (-1, 1)]; [s.m.quad([q(i, i, 0), q(i, -i, 0), q(i * 1.02, -i, 1), q(i * 1.02, i, 1)], 'broken' if mat[0] == 'concrete' else mat[0], mat[1], n=u * i) for i in (-1, 1)]
CON, FLOOR, SKIN, RAW = ('concrete', 'concrete'), ('tiles', 'slate'), ('plaster', TINT), ('broken', 'rubble')
def concrete(h):
    k = len(h.pages); h.lying(3.2, .34, .34, ('concrete', 'rubble')); [h.slab(h.r.uniform(.7, 1.05), h.r.uniform(.45, .75), .17, t, bars=b) for t, b in ((CON, 2), (FLOOR if k == 1 else SKIN, 1), (CON, 0), (RAW, 1), (SKIN, 0))]; [h.slab(h.r.uniform(.32, .55), h.r.uniform(.25, .4), .13, t) for t in (CON, SKIN, RAW)]; h.block(.5, .45, 1.6, ('seam', 'galv')) if k == 1 else h.block(.95, .06, 2.05, ('timber', 'wood')); [h.block(h.r.uniform(.35, .7), h.r.uniform(.25, .5), h.r.uniform(.3, .6), RAW) for _ in range(3)]
def steel(h):
    k = len(h.pages); [h.lying(L, .22, .26, ('steel', c), steel=True) for L, c in ((3.4, 'lead'), (2.4, 'rebar' if k else 'galv'))]; [h.slab(h.r.uniform(.6, 1.0), h.r.uniform(.45, .7), .15, t, bars=b) for t, b in ((CON, 1), (FLOOR, 1), (RAW, 0))]; [h.slab(h.r.uniform(.6, .9), h.r.uniform(.4, .6), .05, t, t) for t in (('metal', FRAME), ('corrugated', 'galv'), ('metal', FRAME))]; h.block(.5, .45, 1.6, ('seam', 'galv')) if k == 1 else h.block(.5, .45, 1.3, ('metal', 'lead')); [h.block(h.r.uniform(.3, .6), h.r.uniform(.2, .45), h.r.uniform(.3, .5), RAW) for _ in range(3)]
def brick(h):
    k = len(h.pages); [h.lying(L, .1, .22, ('timber', 'wood')) for L in (3.0, 2.4)]; [h.slab(h.r.uniform(.5, .85), h.r.uniform(.4, .6), .24, ('brick', WALL), ('brick', WALL)) for _ in range(5)]; h.slab(.9, .16, .2, ('stone', TRIM), ('stone', TRIM)); h.block(.9, .05, 1.9, ('timber', 'plywood')); [h.block(h.r.uniform(.3, .55), h.r.uniform(.22, .4), h.r.uniform(.25, .45), ('brick', WALL)) for _ in range(5)]; [h.block(.22, .075, .11, ('brick', WALL), hi=1.02) for _ in range(5)]
def wood(h):
    k = len(h.pages); [h.lying(L, .06, .2, ('timber', c), hi=.75) for L, c in ((3.6, 'plywood'), (3.0, 'wood'), (2.6, 'plywood'), (2.2, 'plywood'))]; [h.slab(h.r.uniform(.6, 1.1), h.r.uniform(.4, .7), .05, t, ('timber', 'plywood')) for t in (('siding', WALL), ('timber', 'plywood'), ('plaster', 'white'), ('shingle', 'slate'), ('siding', WALL))]; h.block(.9, .05, 1.95, ('timber', 'white')); h.block(.55, .5, .6, ('metal', 'white')); [h.block(h.r.uniform(.25, .5), h.r.uniform(.15, .35), h.r.uniform(.25, .5), ('brick', 'brick')) for _ in range(3)]
for i, (n, f, c, k) in enumerate((('concrete', concrete, 'dust', 1), ('brick', brick, 'dust', .9), ('wood', wood, 'dust', .6), ('steel', steel, 'dust', .9))): h = Heap(f'heap_{n}', 11 + i, c, k); h.page(160, f); h.page(160, f)
def chunk(name, seed, kind):
    """What flies: a slab of floor with the stump of a wall on it, bent bars out of its edges, a frame that still holds a few plates of glass. Unit cube, stretched to the size of the body."""
    r = random.Random(seed); m = model(name, 32, ground=False, ao=False); j = lambda k: r.uniform(-k, k)
    def plate(y, t, mat, col, top=None, cut=.16):
        """A floor slab with a broken outline."""
        P = [(-.5, -.5), (.12 + j(.1), -.5), (.24 + j(.06), -.36), (.5, -.44 + j(.05)), (.5, .1 + j(.15)), (.36, .24 + j(.06)), (.43 + j(.05), .5), (-.12 + j(.12), .46), (-.28 + j(.05), .32), (-.5, .40 + j(.08))]; n = len(P)
        for (x0, z0), (x1, z1) in zip(P, P[1:] + P[:1]): m.quad([(x1, y, z1), (x0, y, z0), (x0, y + t, z0), (x1, y + t, z1)], 'broken', 'rubble', n=(x0 + x1, 0, z0 + z1))
        for k in range(0, n, 2): a, b_, c = P[k], P[(k + 1) % n], P[(k + 2) % n]; m.quad([(0, y + t, 0), (c[0], y + t, c[1]), (b_[0], y + t, b_[1]), (a[0], y + t, a[1])], *(top or (mat, col)), n=(0, 1, 0)); m.quad([(0, y, 0), (a[0], y, a[1]), (b_[0], y, b_[1]), (c[0], y, c[1])], mat, col, n=(0, -1, 0))
        return P
    if kind == 'slab':
        P = plate(-.5 if seed % 2 else -.12, .26, 'concrete', 'rubble', ('tiles', 'slate') if seed % 2 else ('broken', 'rubble'))
        if seed % 2:   # two piers and a parapet of the facade, the bent frame of the window between them
            for x0, x1, h in ((-.44, -.24, .5), (.10, .34, .22 + j(.06))): m.box(x0, -.24, .24, x1, h, .40, 'concrete', WALL, 'xXYzZ')
            m.box(-.24, -.24, .24, .10, -.02, .40, 'concrete', WALL, 'YzZ'); m.beam((-.23, .0, .3), (-.16, .46, .36), .03, 'metal', FRAME, faces=2); m.beam((-.2, .42, .34), (.12, .30, .46), .03, 'metal', FRAME, faces=2)
        for k in range(6 if seed % 2 else 8): x, z = P[r.randrange(10)]; y = -.38 if seed % 2 else .02; m.beam((x * .9, y, z * .9), (x * 1.22 + j(.1), y + j(.22), z * 1.22 + j(.1)), .02, 'steel', 'rebar', faces=2)
    elif kind == 'brick':
        for k in range(3 if seed % 2 else 2): w = r.uniform(.5, .9); m.box(-w / 2 + j(.08), -.5 + k * .34, -.2 + j(.05), w / 2 + j(.08), -.5 + k * .34 + .335, .2 + j(.05), 'brick', WALL)
        m.box(-.5, .02, -.14, .5, .14, .24, 'stone', TRIM, turn=j(.2)); m.beam((-.3, -.4, .1), (.45, .5, -.35), .09, 'timber', 'wood')
    elif kind == 'glass':
        for x in (-.46, 0, .46): m.beam((x, -.5, j(.06)), (x + j(.12), .5, j(.2)), .05, 'metal', FRAME)
        for y in (-.4, .05, .44): m.beam((-.5, y, j(.06)), (.5, y + j(.1), j(.16)), .045, 'metal', FRAME)
        m.quad([(-.44, -.38, .02), (-.03, -.38, .03), (-.10, .0, .05), (-.40, .03, .02)], 'glass', 'glassy'); m.quad([(.04, .08, .06), (.43, .10, .04), (.40, .40, .10), (.22, .30, .1)], 'glass', 'glassy'); m.box(-.5, -.5, -.36, .5, -.41, .2, 'broken', 'rubble', 'xXyYzZ')
    elif kind == 'wood':
        m.box(-.5, -.42, -.06, .42, .46, .04, 'siding', WALL, tilt=.1); [m.beam((x, -.5, -.12), (x + j(.1), .5, -.14 + j(.1)), .07, 'timber', 'plywood') for x in (-.4, -.1, .2, .45)]; m.box(-.3, -.5, -.4, .4, -.44, .3, 'timber', 'plywood', turn=.3)
    else:
        m.beam((-.5, -.3, -.2), (.5, .1, .15), .16, 'steel', 'steel'); m.beam((-.4, .3, .2), (.35, -.4, -.25), .13, 'steel', 'rust'); m.box(-.48, -.1, -.45, .44, -.07, .40, 'corrugated', WALL, turn=.2, tilt=.25); m.box(-.3, .18, -.3, .4, .21, .42, 'corrugated', WALL, turn=-.4, tilt=-.3); m.beam((.1, -.5, .4), (-.2, .5, -.3), .08, 'steel', 'steel')
    return m
for i, k in enumerate(('slab', 'brick', 'glass', 'wood', 'steel')): chunk(f'chunk_{k}_0', 40 + i * 2, k); chunk(f'chunk_{k}_1', 41 + i * 2, k)
m = model('terrace', 32)   # somebody's roof garden, 8 x 8 m: deck, beds, a pergola, a table with a parasol
m.box(-3.2, 0, -2.4, 3.2, .14, 2.6, 'timber', 'wood', 'xXYzZ'); [m.box(x0, 0, z0, x1, .55, z1, 'timber', 'plywood', 'xXzZ') for x0, z0, x1, z1 in ((-3.6, -3.4, 3.4, -2.6), (-3.9, -2.4, -3.3, 2.4))]; [m.box(x0 + .05, .4, z0 + .05, x1 - .05, h, z1 - .05, 'grass', 'green', 'xXYzZ') for x0, z0, x1, z1, h in ((-3.6, -3.4, -.4, -2.6, 1.15), (.2, -3.4, 3.4, -2.6, .85), (-3.9, -2.4, -3.3, 2.4, 1.0))]
m.quad([(-1.1 + 2.0, 2.35, 1.9), (1.1 + 1.6, 2.35, 1.9), (1.1 + 1.6, 2.35, .1), (-1.1 + 2.0, 2.35, .1)], 'awning', 'white'); m.beam((1.8, .14, 1), (1.8, 2.3, 1), .07, 'steel', 'galv', faces=2)
m = model('girder', 32, ground=False, ao=False)   # a steel beam torn out of a frame: H section along z, end plates, stumps of what was bolted on
m.box(-.5, -.5, -.5, .5, -.40, .5, 'steel', TINT); m.box(-.5, .40, -.5, .5, .5, .47, 'steel', TINT); m.box(-.06, -.40, -.5, .06, .40, .48, 'steel', TINT, 'xXzZ'); m.box(-.5, -.5, .30, .5, .5, .315, 'plate', TINT, 'zZxX'); m.box(-1.5, -.2, -.22, 1.1, .2, -.19, 'steel', 'lead', 'zZyY'); m.beam((.3, .45, -.1), (2.2, .9, .02), .22, 'steel', 'lead', faces=4)
m = model('column', 32, ground=False, ao=False); r = random.Random(77)   # a broken concrete column: the ends are gone down to the bars
L = [(z, [np.array([x * k + r.uniform(-.09, .09) * (k < .99), y * k + r.uniform(-.09, .09) * (k < .99), z + r.uniform(-.012, .012) * (k < .99)]) for x, y in ((-.5, -.5), (.5, -.5), (.5, .5), (-.5, .5))]) for z, k in ((-.47, .5), (-.42, 1), (.41, 1), (.45, .62))]
for (z0, A), (z1, C) in zip(L, L[1:]): [m.quad([A[i], A[(i + 1) % 4], C[(i + 1) % 4], C[i]], *(('concrete', 'concrete') if z1 - z0 > .2 else ('broken', 'rubble'))) for i in range(4)]
m.quad(L[0][1][::-1], 'broken', 'rubble'); m.quad(L[-1][1], 'broken', 'rubble')
for z, k in ((-.45, -1), (.43, 1)):
    for x, y in ((-.3, -.3), (.3, -.28), (.28, .3), (-.3, .28))[:4 if k > 0 else 5]: m.beam((x, y, z), (x + r.uniform(-.35, .35), y + r.uniform(-.35, .35), z + k * r.uniform(.05, .09)), .07, 'steel', 'rebar', faces=2)

def torn(name, seed, kind):
    """What stands on the open side of a cell (7.5 m wide, 7.4 m high) when its neighbour is gone: ragged slab ends with bent reinforcement, stumps of wall, something hanging. z = 0 is the plane of the tear."""
    r = random.Random(seed); m = model(name, 32, ground=False); n = model(name + '_b', 32, ground=False)
    for j, y in enumerate((0, 3.7)):
        x = -3.75
        while x < 3.7: w = min(r.uniform(.8, 1.7), 3.75 - x); d = r.uniform(-.1, .85); m.box(x, y - .02, -.5, x + w, y + .30, d, 'broken', 'rubble', 'xYyZ' if d < .4 else 'XxYyZ'); x += w if len(m.q) < 27 + 32 * 0 else 99
    m.q = m.q[:32]
    for k in range(6 if kind == 'frame' else 9): x = r.uniform(-3.6, 3.6); y = r.choice((.18, 3.88)); a = (x, y, .2); b = (x + r.uniform(-.25, .25), y + r.uniform(-.7, .25), r.uniform(.8, 1.5)); n.beam(a, b, .032, 'steel', 'rebar', faces=2)
    if kind == 'frame': n.box(-3.8, 0, -.45, -3.3, 7.4, .05, 'broken', 'rubble', 'XZ'); n.box(3.3, 0, -.45, 3.8, 7.4, .05, 'broken', 'rubble', 'xZ'); n.box(-2.6, 2.9, -1.2, 1.2, 3.35, -.5, 'metal', 'galv', 'xXyZ', tilt=.12); [(n.box(x, y, z, x + 1.2, y + .035, z + .6, 'plaster', 'lead', 'yYZ', tilt=t, turn=w), n.quad([(x + .6, y, z + .3), (x + .62, y, z + .3), (x + .62, 7.1, z + .1), (x + .6, 7.1, z + .1)], 'steel', 'dark')) for x, y, z, t, w in ((.5, 6.25, -1.1, -.7, .2), (1.9, 6.6, -.9, -.25, -.1), (-2.7, 2.55, -.8, .8, .5))]
    elif kind == 'masonry': [n.box(-3.8 + (0 if s < 0 else 7.0), y, -.4, -3.2 + (0 if s < 0 else 7.0) + r.uniform(-.25, .25), y + 1.2, .06, 'brick', WALL, 'xXZ') for s in (-1, 1) for y in (0, 2.4)]; n.beam((-1.5, 3.7, .1), (.9, 1.2, .9), .2, 'timber', 'wood')
    else: [n.beam((-3.6 + 1.2 * k, r.choice((0, 3.7)), -.05), (-3.6 + 1.2 * k + r.uniform(-.2, .2), r.uniform(1.5, 3.5) + 0, .05), .1, 'timber', 'plywood', faces=2) for k in range(7)]
    n.q = n.q[:32]; return m
torn('torn_frame', 21, 'frame'); torn('torn_brick', 22, 'masonry'); torn('torn_wood', 23, 'wood')

exec(open(__file__.replace('kit.py', 'special.py')).read()) if __import__('os').path.exists(__file__.replace('kit.py', 'special.py')) else None

if __name__ == '__main__':
    import collections; print(len(MODELS), 'models', sum(len(m.q) for m in MODELS), 'quads'); print({m.name: (len(m.q), m.cls) for m in MODELS if len(m.q) > m.cls or (m.cls == 32 and len(m.q) <= 8)}); print(collections.Counter(m.cls for m in MODELS))
