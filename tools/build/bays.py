"""Facade modules. One bay = the piece of wall around one window, one storey high (2.5 or 1.5 m x 3.75 m; the city stretches it a little). A bay is described ONCE, as boxes and paint on a wall,
and comes out twice: as pictures (tint zones, normal, occlusion, height) for the flat walls of the distance, and as a list of quads for the relief close up. Height 0 = the glass.
Zones: wall, trim, frame, accent (trim and frame at once), glass. Glass + trim = opaque panel behind glass; glass + frame = an opening without glass."""
import numpy as np
from numba import njit, prange
from scipy.ndimage import gaussian_filter, uniform_filter
import mats
from mats import M, ss, noise
NX, NY = 512, 1024           # drawn at twice the size that is kept
WALL, TRIM, FRAME, ACC, GLASS, PANEL, OPEN = range(7)
ZONE = {WALL: (0, 0, 0), TRIM: (1, 0, 0), FRAME: (0, 1, 0), ACC: (1, 1, 0), GLASS: (0, 0, 1), PANEL: (1, 0, 1), OPEN: (0, 1, 1)}
MAT = {n: i for i, n in enumerate(mats.NAMES)}
BAYS = []

class Bay:
    def __init__(s, name, w=2.5, h=3.75, back=GLASS, room=0, span=1, blind=(0, 0), relief=1):
        s.name, s.w, s.h, s.room, s.span, s.blind = name, w, h, room, span, blind; s.H = np.zeros((NY, NX), np.float32); s.Z = np.zeros((NY, NX, 3), np.float32); s.Z[:] = ZONE[back]; s.L = np.ones((NY, NX), np.float32); s.B = np.zeros((NY, NX), np.float32)
        s.x = (np.arange(NX) + .5) / NX * w; s.y = (np.arange(NY) + .5) / NY * h; s.X, s.Y = np.meshgrid(s.x, s.y); s.q = []; BAYS.append(s)
    def mask(s, x0, y0, x1, y1): return (s.X >= x0) & (s.X < x1) & (s.Y >= y0) & (s.Y < y1)
    def fill(s, m, z, zone, mat, lum=1.0, turn=False):
        """Paint the pixels m: height z (a number or a picture), what it is and what it is made of."""
        b, l, r = M[mat]; u, v = (s.Y, s.X) if turn else (s.X, s.Y); j = (v / mats.P).astype(int) % mats.N; i = (u / mats.P).astype(int) % mats.N
        s.H[m] = z if np.isscalar(z) else z[m]; s.Z[m] = ZONE[zone]; s.L[m] = (l[j, i] * lum)[m]; s.B[m] = b[j, i][m]
        if mat == 'brick': s.Z[m & (r[j, i] > .955)] = (.62, 0, 0)   # mortar goes with the trim
    def quad(s, p, n, mat, zone, lum=1.0): s.q.append((np.array(p, np.float32), np.array(n, np.float32), MAT[mat], zone, lum))
    def box(s, x0, y0, x1, y1, z1, zone, mat, z0=0.0, sides='LRTB', front=True, lum=1.0, geo=True, paint=True, turn=False):
        if paint: m = s.mask(x0, y0, x1, y1) & (s.H <= z1 + 1e-6); s.fill(m, z1, zone, mat, lum, turn)
        if not geo: return
        if front: s.quad([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], (0, 0, 1), mat, zone, lum)
        if 'L' in sides: s.quad([(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)], (-1, 0, 0), mat, zone, lum)
        if 'R' in sides: s.quad([(x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)], (1, 0, 0), mat, zone, lum)
        if 'T' in sides: s.quad([(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)], (0, 1, 0), mat, zone, lum)
        if 'B' in sides: s.quad([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], (0, -1, 0), mat, zone, lum)
    def wall(s, z, mat, zone=WALL, holes=(), lum=1.0, reveal=None, region=None, z0=0.0):
        """The wall itself at height z, with rectangular holes whose sides reach down to z0."""
        rx0, ry0, rx1, ry1 = region or (0, 0, s.w, s.h); m = s.mask(rx0, ry0, rx1, ry1)
        for h in holes: m &= ~s.mask(*h)
        s.fill(m, z, zone, mat, lum); ys = sorted({ry0, ry1, *[h[1] for h in holes], *[h[3] for h in holes]}); ys = [y for y in ys if ry0 <= y <= ry1]
        rows = []
        for a, b in zip(ys, ys[1:]):
            cut = sorted((h[0], h[2]) for h in holes if h[1] <= a + 1e-6 and h[3] >= b - 1e-6); x, seg = rx0, []
            for c, d in cut:
                if c > x + 1e-6: seg.append((x, c))
                x = d
            if x < rx1 - 1e-6: seg.append((x, rx1))
            rows.append((a, b, seg))
        for a, b, seg in rows:
            for x0, x1 in seg: s.quad([(x0, a, z), (x1, a, z), (x1, b, z), (x0, b, z)], (0, 0, 1), mat, zone, lum)
        rm, rz = reveal or (mat, zone)
        for x0, y0, x1, y1 in holes:
            if x0 > rx0 + 1e-6: s.quad([(x0, y0, z), (x0, y0, z0), (x0, y1, z0), (x0, y1, z)], (1, 0, 0), rm, rz, lum)
            if x1 < rx1 - 1e-6: s.quad([(x1, y0, z0), (x1, y0, z), (x1, y1, z), (x1, y1, z0)], (-1, 0, 0), rm, rz, lum)
            if y1 < ry1 - 1e-6: s.quad([(x0, y1, z0), (x1, y1, z0), (x1, y1, z), (x0, y1, z)], (0, -1, 0), rm, rz, lum * .9)
            if y0 > ry0 + 1e-6: s.quad([(x0, y0, z), (x1, y0, z), (x1, y0, z0), (x0, y0, z0)], (0, 1, 0), rm, rz, lum)
    def sash(s, x0, y0, x1, y1, t=.06, z=.07, cols=1, rows=1, zone=FRAME, mat='metal', bar=.035, zb=None, lum=1.0, split=None):
        """Window frame with glazing bars; split = heights of extra transoms."""
        zb = z * .75 if zb is None else zb
        s.box(x0, y0, x0 + t, y1, z, zone, mat, sides='R', lum=lum); s.box(x1 - t, y0, x1, y1, z, zone, mat, sides='L', lum=lum); s.box(x0 + t, y0, x1 - t, y0 + t, z, zone, mat, sides='T', lum=lum); s.box(x0 + t, y1 - t, x1 - t, y1, z, zone, mat, sides='B', lum=lum)
        for c in range(1, cols): x = x0 + (x1 - x0) * c / cols; s.box(x - bar / 2, y0 + t, x + bar / 2, y1 - t, zb, zone, mat, sides='LR', lum=lum)
        for r in (split or [y0 + (y1 - y0) * k / rows for k in range(1, rows)]): s.box(x0 + t, r - bar / 2, x1 - t, r + bar / 2, zb * .98, zone, mat, sides='TB', lum=lum)
    def shade(s, m, k): s.L[m] *= k if np.isscalar(k) else k[m]
    def streaks(s, x0, x1, y, length, k=.16, seed=1):
        """Dirt washed down from a ledge at height y."""
        r = np.random.default_rng(seed); prof = np.interp(s.X, np.linspace(x0, x1, 40), np.clip(r.random(40) ** 1.5 * 1.5, 0, 1), left=0, right=0); L = length * np.interp(s.X, np.linspace(x0, x1, 30), .35 + .65 * r.random(30)); d = (y - s.Y) / L
        m = (d > 0) & (d < 1) & (s.Z[..., 2] < .5); s.L[m] *= (1 - k * prof * (1 - d) ** 1.3)[m]

@njit(parallel=True, cache=True)
def occlusion(H, px, py, reach):
    """How open each point of a relief is (0..1): horizon in 12 directions, the picture repeats at its edges."""
    n, m = H.shape; out = np.empty((n, m), np.float32)
    for j in prange(n):
        for i in range(m):
            a = 0.0
            for d in range(12):
                c = np.cos(d * 0.5235988 + 0.2); q = np.sin(d * 0.5235988 + 0.2); top = 0.0; r = 0.012
                while r < reach:
                    x = int(i + c * r / px) % m; y = int(j + q * r / py) % n; t = (H[y, x] - H[j, i]) / r
                    if t > top: top = t
                    r *= 1.45
                a += 1 - top / (1 + top * top) ** 0.5
            out[j, i] = a / 12
    return out

HMIN, HMAX = -0.25, 1.75  # metres that 0 and 1 of the height channel stand for
def bake(s, nx=256, ny=512):
    """Returns two RGBA pictures (row 0 = bottom): A = lum / 2, trim, frame, glass;  B = normal x, normal y, occlusion, height."""
    half = lambda a: a.reshape(ny, NY // ny, nx, NX // nx, *a.shape[2:]).mean((1, 3)); px, py = s.w / nx, s.h / ny; H = half(s.H); Z = half(s.Z); L = half(s.L)
    bump = half(s.B) / 1000; big = np.pad(half(gaussian_filter(s.H, 1.6, mode='wrap')), 1, mode='wrap'); b2 = np.pad(bump, 1, mode='wrap'); dif = lambda a, k: ((a[1:-1, 2:] - a[1:-1, :-2]) / (2 * px) * k, (a[2:, 1:-1] - a[:-2, 1:-1]) / (2 * py) * k)
    gx, gy = dif(big, .55); fx, fy = dif(b2, 1.0); g = Z[..., 2] * (1 - Z[..., 0]) * (1 - Z[..., 1]); nx_, ny_ = -(np.clip(gx, -1.6, 1.6) + fx) * (1 - g), -(np.clip(gy, -1.6, 1.6) + fy) * (1 - g); k = 1 / np.sqrt(1 + nx_ ** 2 + ny_ ** 2); nx_, ny_ = nx_ * k, ny_ * k
    if hasattr(s, 'tilt'): t = half(s.tilt); nx_ += t[..., 0] * g; ny_ += t[..., 1] * g
    ao = occlusion(H.astype(np.float32), px, py, 1.4)
    A = np.stack([L * .5, Z[..., 0], Z[..., 1], Z[..., 2]], -1); B = np.stack([nx_ * .5 + .5, ny_ * .5 + .5, ao, (H - HMIN) / (HMAX - HMIN)], -1); return np.clip(A, 0, 1), np.clip(B, 0, 1)
def panes(s, xs, ys, seed, tilt=.012, wave=.004):
    """Every pane sits in its frame a little differently, and none is flat: that is what breaks up reflections."""
    r = np.random.default_rng(seed); s.tilt = np.zeros((NY, NX, 2), np.float32)
    for a, b in zip(xs, xs[1:]):
        for c, d in zip(ys, ys[1:]):
            m = s.mask(a, c, b, d); u = (s.X - a) / (b - a) - .5; v = (s.Y - c) / (d - c) - .5; t = r.standard_normal(2) * tilt; k = r.uniform(.4, 1.4) * tilt * 1.6
            s.tilt[m, 0] = (t[0] + u * k)[m]; s.tilt[m, 1] = (t[1] + v * k)[m]
    w = np.random.default_rng(seed + 1).standard_normal((2, NY, NX)); 
    for a in (0, 1): n = gaussian_filter(w[a], (70, 50), mode='wrap'); s.tilt[..., a] += n / n.std() * wave

# ── the modules ─────────────────────────────────────────────────────────────────────────────────────────────
W = 2.5
def bay(name, **k): return Bay(name, **k)

# glass towers: 1.5 m panels
b = bay('glass_grid', w=1.5, room=0, span=3, blind=(1.0, 3.6)); panes(b, [0, 1.5], [0, .95, 3.62, 3.75], 3)          # dark mullions in front of clear glass, metal spandrel
b.box(0, 0, 1.5, .92, .02, TRIM, 'metal', sides=''); b.box(.03, .90, 1.47, .97, .06, FRAME, 'metal', sides='TB'); b.box(.03, 3.60, 1.47, 3.75, .06, FRAME, 'metal', sides='B'); b.box(0, 0, 1.5, .05, .05, FRAME, 'metal', sides='T')
for x in (0, 1.465): b.box(x, 0, x + .035, 3.75, .16, FRAME, 'metal', sides='R' if x == 0 else 'L')
b.streaks(0, 1.5, .90, .8, .10, 1)
b = bay('glass_skin', w=1.5, room=0, span=3, blind=(.75, 3.7)); panes(b, [0, 1.5], [0, .72, 3.75], 11, .016, .005)     # nothing but glass, joints of black rubber, dark panels at the floors
b.fill(b.mask(0, 0, 1.5, .72), .0, PANEL, 'metal'); b.box(0, 0, 1.5, .022, .012, FRAME, 'metal', sides='', lum=.5); b.box(0, .71, 1.5, .73, .012, FRAME, 'metal', sides='', lum=.5); b.box(0, 0, .011, 3.75, .014, FRAME, 'metal', sides='', lum=.5); b.box(1.489, 0, 1.5, 3.75, .014, FRAME, 'metal', sides='', lum=.5)
b = bay('glass_fins', w=1.5, room=1, span=3, blind=(1.05, 3.35)); panes(b, [0, 1.5], [0, 1.0, 3.4, 3.75], 17, .010)   # 1960s: steel beams run up the outside
b.box(0, 0, 1.5, 1.0, .05, TRIM, 'metal', sides='T'); b.box(0, 3.38, 1.5, 3.75, .05, TRIM, 'metal', sides='B'); b.box(.06, 1.0, 1.44, 1.05, .08, FRAME, 'metal', sides='TB')
b.box(0, 0, .04, 3.75, .06, FRAME, 'metal', sides='R'); b.box(1.46, 0, 1.5, 3.75, .06, FRAME, 'metal', sides='L'); b.box(.70, 0, .80, 3.75, .10, FRAME, 'metal', sides=''); b.box(.735, 0, .765, 3.75, .24, FRAME, 'metal', sides='LR', front=False); b.box(.685, 0, .815, 3.75, .26, FRAME, 'metal', z0=.24, sides='LR'); b.streaks(0, 1.5, .98, .9, .14, 4)
b = bay('lobby', room=13, span=3); panes(b, [0, 1.25, 2.5], [0, 2.9, 3.75], 21, .008)                                  # tall panes between stone piers
b.wall(.30, 'stone', TRIM, [(.22, 0, 2.28, 3.35)]); b.box(.22, 0, 2.28, .12, .16, FRAME, 'metal', sides='T'); b.box(.22, 2.82, 2.28, 2.92, .12, FRAME, 'metal', sides='TB'); b.box(1.21, .12, 1.29, 2.82, .14, FRAME, 'metal', sides='LR'); b.box(.22, 3.27, 2.28, 3.35, .12, FRAME, 'metal', sides='B'); b.box(0, 3.35, 2.5, 3.52, .42, TRIM, 'stone', z0=.3, sides='TB'); b.box(0, 0, .22, .45, .34, TRIM, 'stone', z0=.3, sides='RT', lum=.8); b.box(2.28, 0, 2.5, .45, .34, TRIM, 'stone', z0=.3, sides='LT', lum=.8)

# concrete frame
b = bay('conc_shop', room=11, span=2); panes(b, [0, 1.25, 2.5], [0, 3.75], 25, .007)
b.wall(.32, 'concrete', WALL, [(.25, .12, 2.25, 3.05)]); b.box(0, 0, 2.5, .12, .35, TRIM, 'stone', sides='T'); b.sash(.25, .12, 2.25, 3.05, .07, .10, 2, split=[2.45]); b.box(.10, 3.10, 2.40, 3.55, .42, ACC, 'metal', z0=.32); b.streaks(0, 2.5, 3.1, 2.2, .18, 5)
b = bay('conc_office', room=1, span=3, blind=(.95, 3.15)); panes(b, [0, .25, 1.25, 2.25, 2.5], [0, .95, 3.15, 3.75], 27, .012)
b.wall(.38, 'concrete', WALL, [(.22, .40, 2.28, 3.18)]); b.box(.22, .40, 2.28, .95, .12, TRIM, 'stone', sides='T'); b.box(.18, .93, 2.32, 1.0, .20, FRAME, 'metal', sides='TB'); b.sash(.22, 1.0, 2.28, 3.18, .055, .08, 2, split=[2.72]); b.streaks(.22, 2.28, .93, .5, .22, 7); b.streaks(0, 2.5, .40, .4, .16, 8)
b = bay('conc_balcony', room=5, span=2, blind=(.2, 2.6)); panes(b, [0, .9, 1.9, 2.5], [0, 2.6, 3.75], 29, .010)        # flats: sliding door behind a balcony
b.wall(.14, 'plaster', WALL, [(.45, .06, 2.05, 2.55)]); b.sash(.45, .06, 2.05, 2.55, .06, .08, 2); b.box(0, -.0, 2.5, .20, 1.45, TRIM, 'concrete', sides='TB'); b.box(0, 3.62, 2.5, 3.75, 1.40, TRIM, 'concrete', sides='B', paint=False, front=False)
for y, t in ((1.16, .06), (.98, .03), (.80, .03), (.62, .03), (.44, .03)): b.box(0, y, 2.5, y + t, 1.42, FRAME, 'metal', z0=1.38, sides='TB')
for x in (.0, 1.25): b.box(x, .2, x + .05, 1.18, 1.40, FRAME, 'metal', z0=1.35, sides='LR')
b.streaks(0, 2.5, .2, .2, .2, 9)
b = bay('conc_flat', room=8, span=1, blind=(1.0, 2.5)); panes(b, [0, 1.25, 2.5], [0, 2.5, 3.75], 31, .012)             # flats: plain window
b.wall(.20, 'plaster', WALL, [(.45, .98, 2.05, 2.50)]); b.sash(.45, .98, 2.05, 2.50, .055, .07, 2); b.box(.38, .90, 2.12, .98, .27, TRIM, 'stone', z0=.2); b.box(0, 0, 2.5, .16, .23, TRIM, 'concrete', z0=.2, sides='TB'); b.streaks(.38, 2.12, .9, .8, .26, 11)
b = bay('conc_blank', room=0); b.wall(.20, 'concrete')

# brick
def lintel(b, x0, x1, y, h=.22, z=.24, key=False): b.box(x0 - .18, y, x1 + .18, y + h, z, TRIM, 'stone', z0=.2); key and b.box((x0 + x1) / 2 - .11, y - .03, (x0 + x1) / 2 + .11, y + h + .05, z + .05, TRIM, 'stone', z0=.2)
def sill(b, x0, x1, y, z=.31): b.box(x0 - .12, y - .11, x1 + .12, y, z, TRIM, 'stone', z0=.2); b.streaks(x0 - .1, x1 + .1, y - .11, .9, .30, int(y * 100))
b = bay('brick_sash', room=6, span=1, blind=(.95, 2.85)); panes(b, [0, 2.5], [0, 1.88, 3.75], 33, .014)
b.wall(.20, 'brick', WALL, [(.70, .92, 1.80, 2.88)]); b.box(.70, .92, 1.80, 1.90, .05, FRAME, 'metal', sides='', front=False, paint=False); b.sash(.70, .92, 1.80, 2.88, .06, .07, 1, 2, bar=.055); lintel(b, .70, 1.80, 2.88, key=True); sill(b, .70, 1.80, .92)
b = bay('brick_loft', room=4, span=2, blind=(.9, 3.3)); panes(b, [0, .85, 1.65, 2.5], [0, 1.6, 2.5, 3.75], 35, .016)    # factory window with many small panes
b.wall(.28, 'brick', WALL, [(.28, .80, 2.22, 3.30)]); b.sash(.28, .80, 2.22, 3.30, .05, .07, 5, 5, bar=.028); lintel(b, .28, 2.22, 3.30, .2, .31); b.box(.16, .69, 2.34, .80, .38, TRIM, 'stone', z0=.28); b.streaks(.2, 2.3, .69, .6, .3, 13)
b = bay('brick_shop', room=12, span=1); panes(b, [0, 2.5], [0, 2.6, 3.75], 37, .006)                                     # old wooden shop front
b.wall(.24, 'timber', ACC, [(.20, .55, 1.62, 2.62), (1.74, .06, 2.38, 2.62)], lum=.9); b.box(.26, .14, 1.56, .48, .28, ACC, 'timber', z0=.24, lum=.75); b.sash(.20, .55, 1.62, 2.62, .05, .1, 1, split=[2.15], zone=ACC, mat='timber'); b.sash(1.74, .06, 2.38, 2.62, .09, .1, 1, split=[.75, 2.15], zone=ACC, mat='timber'); b.box(0, 2.74, 2.5, 3.30, .34, ACC, 'timber', z0=.24, sides='TB', lum=1.1); b.box(0, 3.30, 2.5, 3.44, .46, TRIM, 'stone', z0=.24, sides='TB'); b.wall(.22, 'brick', WALL, region=(0, 3.44, 2.5, 3.75)); b.box(0, 0, .14, 2.74, .32, ACC, 'timber', z0=.24, sides='R', lum=.8)
b = bay('brick_blank'); b.wall(.20, 'brick'); b.streaks(0, 2.5, 3.7, 3.4, .14, 15)

# deco stone, brutalist
b = bay('deco_shaft', room=1, span=1, blind=(1.15, 3.35)); panes(b, [0, 1.25, 2.5], [0, 3.75], 39, .012)
b.wall(.20, 'ashlar', WALL, [(.62, 1.10, 1.88, 3.38)]); b.box(0, 0, .30, 3.75, .55, WALL, 'ashlar', z0=.2, sides='R'); b.box(2.20, 0, 2.5, 3.75, .55, WALL, 'ashlar', z0=.2, sides='L'); b.box(.30, 0, .44, 3.75, .36, WALL, 'stone', z0=.2, sides='R'); b.box(2.06, 0, 2.20, 3.75, .36, WALL, 'stone', z0=.2, sides='L'); b.box(.44, .12, 2.06, 1.02, .15, TRIM, 'metal', sides='', paint=True, z0=.2)
for k in range(5): m = np.abs((b.Y - .57) + np.abs(b.X - 1.25) * .9 - (.42 - k * .18)) < .035; b.fill(m & b.mask(.50, .16, 2.0, .98), .20, TRIM, 'metal', 1.25)                       # chevrons in the spandrel
b.sash(.62, 1.10, 1.88, 3.38, .05, .07, 2, 2); b.box(.56, 1.0, 1.94, 1.10, .28, TRIM, 'stone', z0=.2); b.streaks(0, 2.5, 3.7, 3.5, .10, 16)
b = bay('deco_base', room=13, span=2); panes(b, [0, 1.25, 2.5], [0, 2.7, 3.75], 41, .008)
b.wall(.45, 'rustic', TRIM, [(.55, .35, 1.95, 3.0)], reveal=('stone', TRIM)); b.sash(.55, .35, 1.95, 3.0, .08, .12, 2, split=[2.25]); b.box(.40, 3.0, 2.10, 3.22, .52, TRIM, 'stone', z0=.45); b.box(0, 3.48, 2.5, 3.75, .62, TRIM, 'stone', z0=.45, sides='TB'); b.box(0, 0, 2.5, .35, .52, TRIM, 'stone', z0=.45, sides='T', lum=.85)
b = bay('brut_coffer', room=3, span=2, blind=(.9, 2.9)); panes(b, [0, 2.5], [0, 3.75], 43, .010)                        # deep concrete boxes with splayed sides
b.wall(.85, 'concrete', WALL, [(.16, .30, 2.34, 3.45)], reveal=('concrete', WALL), z0=.55); X, Y = b.X, b.Y
def splay(b, o, i, z0, z1, mat, zone, lum=1.0):
    """Sloping surfaces between an outer rectangle at height z1 and an inner one at z0."""
    (ax, ay, bx, by), (cx, cy, dx, dy) = o, i; P = lambda x, y, z: (x, y, z); m = b.mask(*o) & ~b.mask(*i); t = np.minimum.reduce([(b.X - ax) / max(cx - ax, 1e-6), (bx - b.X) / max(bx - dx, 1e-6), (b.Y - ay) / max(cy - ay, 1e-6), (by - b.Y) / max(by - dy, 1e-6)]); b.fill(m, z1 + (z0 - z1) * np.clip(t, 0, 1), zone, mat, lum); d = z1 - z0
    for p, n in (([P(ax, ay, z1), P(cx, cy, z0), P(cx, dy, z0), P(ax, by, z1)], (d, 0, cx - ax)), ([P(dx, cy, z0), P(bx, ay, z1), P(bx, by, z1), P(dx, dy, z0)], (-d, 0, bx - dx)), ([P(ax, ay, z1), P(bx, ay, z1), P(dx, cy, z0), P(cx, cy, z0)], (0, d, cy - ay)), ([P(cx, dy, z0), P(dx, dy, z0), P(bx, by, z1), P(ax, by, z1)], (0, -d, by - dy))): n = np.array(n, np.float32); b.quad(p, n / np.linalg.norm(n), mat, zone, lum)
splay(b, (.16, .30, 2.34, 3.45), (.50, .85, 2.0, 2.95), .12, .55, 'concrete', WALL, .94); b.sash(.50, .85, 2.0, 2.95, .06, .07, 2); b.streaks(.16, 2.34, .30, .3, .3, 17)

# low commercial buildings
b = bay('retail_front', room=11, span=2); panes(b, [0, 1.25, 2.5], [0, 2.8, 3.75], 45, .006)
b.wall(.26, 'plaster', WALL, [(.10, 0, 2.40, 2.95)]); b.box(.10, 0, 2.40, .22, .14, FRAME, 'metal', sides='T'); b.sash(.10, .22, 2.40, 2.95, .06, .10, 2, split=[2.42]); b.box(0, 3.02, 2.5, 3.66, .36, ACC, 'metal', z0=.26, sides='TB'); b.box(0, 3.66, 2.5, 3.75, .42, FRAME, 'metal', z0=.26, sides='TB'); b.box(0, 0, .10, .5, .30, TRIM, 'stone', z0=.26, sides='RT'); b.box(2.40, 0, 2.5, .5, .30, TRIM, 'stone', z0=.26, sides='LT')
b = bay('retail_shut', room=10, span=1, back=WALL)                                                                      # roller shutter, down
b.wall(.26, 'plaster', WALL, [(.12, 0, 2.38, 2.95)]); b.fill(b.mask(.12, 0, 2.38, 2.95), .06, FRAME, 'louvre'); b.quad([(.12, 0, .06), (2.38, 0, .06), (2.38, 2.95, .06), (.12, 2.95, .06)], (0, 0, 1), 'louvre', FRAME); b.box(.12, 2.62, 2.38, 2.95, .20, FRAME, 'metal', sides='B'); b.box(0, 3.02, 2.5, 3.66, .36, ACC, 'metal', z0=.26, sides='TB'); b.box(0, 3.66, 2.5, 3.75, .42, FRAME, 'metal', z0=.26, sides='TB'); b.box(.12, 0, 2.38, .10, .11, FRAME, 'steel', sides='T', lum=.6)
b = bay('retail_band'); b.wall(.26, 'plaster'); b.box(0, 3.38, 2.5, 3.75, .36, TRIM, 'plaster', z0=.26, sides='B'); b.box(0, 1.25, 2.5, 1.29, .275, WALL, 'plaster', z0=.26, sides='', geo=False, lum=.7); b.streaks(0, 2.5, 3.38, 2.6, .25, 19)
b = bay('shed_window', room=15, span=2); panes(b, [0, .625, 1.25, 1.875, 2.5], [0, 3.75], 47, .012)
b.wall(.12, 'corrugated', WALL, [(0, 2.35, 2.5, 3.35)]); b.box(0, 2.27, 2.5, 2.35, .17, FRAME, 'metal', sides='TB'); b.box(0, 3.35, 2.5, 3.42, .20, FRAME, 'metal', sides='TB')
for x in (0, .625, 1.25, 1.875): b.box(x, 2.35, x + .05, 3.35, .08, FRAME, 'metal', sides='LR')
b.streaks(0, 2.5, 2.27, 2.0, .28, 21)
b = bay('shed_wall'); b.wall(.12, 'corrugated'); b.box(.08, 0, .20, 3.75, .24, TRIM, 'steel', z0=.12, sides='LR'); b.streaks(0, 2.5, 3.7, 3.2, .18, 22)
b = bay('shed_door', back=WALL); b.wall(.12, 'corrugated', WALL, [(.18, 0, 2.32, 3.10)]); b.fill(b.mask(.18, 0, 2.32, 3.10), .03, ACC, 'louvre'); b.quad([(.18, 0, .03), (2.32, 0, .03), (2.32, 3.10, .03), (.18, 3.10, .03)], (0, 0, 1), 'louvre', ACC); b.box(.08, 0, .20, 3.10, .22, FRAME, 'steel', z0=.12, sides='LR'); b.box(2.30, 0, 2.42, 3.10, .22, FRAME, 'steel', z0=.12, sides='LR'); b.box(.08, 3.10, 2.42, 3.42, .34, FRAME, 'metal', z0=.12); b.box(.22, .35, .42, .85, .30, FRAME, 'steel', sides='LRT', lum=.35); b.box(2.08, .35, 2.28, .85, .30, FRAME, 'steel', sides='LRT', lum=.35)
b = bay('park_deck', back=OPEN, room=14, span=1); b.box(0, 0, 2.5, 1.02, .22, WALL, 'concrete', z0=-.0, sides='TB'); b.box(0, 3.45, 2.5, 3.75, .10, WALL, 'concrete', sides='B'); b.box(0, 1.02, 2.5, 1.10, .26, FRAME, 'metal', sides='TB'); b.box(0, 0, .16, 3.75, .30, WALL, 'concrete', sides='R'); b.box(2.34, 0, 2.5, 3.75, .30, WALL, 'concrete', sides='L'); b.streaks(0, 2.5, 1.02, 1.0, .30, 23)

# houses
b = bay('house_window', room=6, span=1, blind=(1.0, 2.45)); panes(b, [0, 2.5], [0, 1.72, 3.75], 51, .012)
b.wall(.12, 'siding', WALL, [(.72, 1.0, 1.78, 2.42)]); b.sash(.72, 1.0, 1.78, 2.42, .05, .07, 2, 2, zone=TRIM, bar=.03); [b.box(*r, .16, TRIM, 'timber', z0=.12, lum=1.05) for r in ((.62, .92, .74, 2.52), (1.76, .92, 1.88, 2.52), (.58, 2.42, 1.92, 2.56), (.56, .88, 1.94, 1.0))]; b.box(.30, .98, .58, 2.44, .15, ACC, 'louvre', z0=.12); b.box(1.92, .98, 2.20, 2.44, .15, ACC, 'louvre', z0=.12)
b = bay('house_wall'); b.wall(.12, 'siding')
b = bay('house_door', room=9, back=WALL); b.wall(.12, 'siding', WALL, [(.78, .06, 1.72, 2.16)]); b.fill(b.mask(.78, .06, 1.72, 2.16), .05, ACC, 'timber', 1.0); b.quad([(.78, .06, .05), (1.72, .06, .05), (1.72, 2.16, .05), (.78, 2.16, .05)], (0, 0, 1), 'timber', ACC); [b.box(x, y, x + .32, y + .75, .07, ACC, 'metal', z0=.05, lum=.85, geo=False) for x in (.88, 1.30) for y in (.22, 1.18)]; [b.box(*r, .17, TRIM, 'timber', z0=.12, lum=1.05) for r in ((.66, .06, .78, 2.16), (1.72, .06, 1.84, 2.16), (.62, 2.16, 1.88, 2.32))]; b.box(1.58, 1.02, 1.64, 1.10, .11, FRAME, 'metal', geo=False)
b = bay('stucco_window', room=6, span=1, blind=(1.0, 2.5)); panes(b, [0, 1.25, 2.5], [0, 3.75], 53, .012)
b.wall(.24, 'plaster', WALL, [(.65, .95, 1.85, 2.50)]); b.sash(.65, .95, 1.85, 2.50, .055, .07, 2, 2, bar=.03); b.box(.55, .84, 1.95, .95, .32, TRIM, 'stone', z0=.24); b.box(.55, 2.50, 1.95, 2.62, .28, TRIM, 'stone', z0=.24); b.streaks(.55, 1.95, .84, .8, .24, 25)
b = bay('stucco_arch', room=12, span=1, back=OPEN)                                                                      # arcade with round arches
r, cx, cy = .92, 1.25, 1.95; m = ~(((np.abs(b.X - cx) < r) & (b.Y < cy)) | (np.hypot(b.X - cx, b.Y - cy) < r)); b.fill(m, .45, WALL, 'plaster'); ring = np.abs(np.hypot(b.X - cx, np.maximum(b.Y - cy, 0)) - r - .07) < .07; b.fill(ring & (b.Y > .0) & m, .50, TRIM, 'stone'); A = np.linspace(0, np.pi, 9); pts = [(cx + r * np.cos(t), cy + r * np.sin(t)) for t in A]
for (x0, y0), (x1, y1) in zip(pts, pts[1:]): b.quad([(x1, y1, .45), (x0, y0, .45), (x0, 3.75, .45), (x1, 3.75, .45)], (0, 0, 1), 'plaster', WALL); n = np.array([cx - (x0 + x1) / 2, cy - (y0 + y1) / 2, 0]); b.quad([(x1, y1, 0), (x0, y0, 0), (x0, y0, .45), (x1, y1, .45)], n / np.linalg.norm(n), 'plaster', WALL, .95)
for x0, x1, xr, nx in ((0, cx - r, cx - r, 1), (cx + r, 2.5, cx + r, -1)): b.quad([(x0, 0, .45), (x1, 0, .45), (x1, 3.75, .45), (x0, 3.75, .45)], (0, 0, 1), 'plaster', WALL); b.quad([(xr, 0, .45), (xr, 0, 0), (xr, cy, 0), (xr, cy, .45)], (nx, 0, 0), 'plaster', WALL)
b.streaks(0, 2.5, 3.7, 2.0, .12, 26)

# Paris, brownstone, Tokyo, mission, halls
b = bay('paris_window', room=5, span=1, blind=(.2, 2.9)); panes(b, [0, 1.25, 2.5], [0, 3.75], 55, .010)
b.wall(.26, 'ashlar', WALL, [(.68, .18, 1.82, 2.95)]); b.sash(.68, .18, 1.82, 2.95, .06, .08, 2, split=[1.0, 1.75, 2.45], zone=TRIM, bar=.04); [b.box(*q, .32, TRIM, 'stone', z0=.26) for q in ((.52, .18, .68, 2.95), (1.82, .18, 1.98, 2.95), (.48, 2.95, 2.02, 3.16))]; b.box(.42, 3.16, 2.08, 3.28, .46, TRIM, 'stone', z0=.26); b.box(0, 0, 2.5, .14, .36, TRIM, 'stone', z0=.26, sides='TB'); b.box(.50, .14, 2.0, .20, .62, TRIM, 'stone', z0=.26)
for y, t in ((1.10, .05), (.92, .02), (.36, .03)): b.box(.50, y, 2.0, y + t, .62, FRAME, 'metal', z0=.58, sides='TB')
for k in range(12): b.box(.52 + k * .134, .2, .535 + k * .134, 1.10, .61, FRAME, 'metal', z0=.60, sides='', geo=k % 2 == 0)
b.streaks(.4, 2.1, .14, .14, .3, 27)
b = bay('paris_shop', room=12, span=1); panes(b, [0, 2.5], [0, 3.75], 57, .006)
b.wall(.30, 'timber', ACC, [(.24, .62, 1.48, 2.66), (1.66, .08, 2.28, 2.66)], lum=.85); b.sash(.24, .62, 1.48, 2.66, .05, .10, 2, zone=ACC, mat='timber'); b.sash(1.66, .08, 2.28, 2.66, .08, .10, 1, split=[.8], zone=ACC, mat='timber'); b.box(.30, .12, 1.42, .52, .33, ACC, 'timber', z0=.30, lum=.7); b.box(0, 2.78, 2.5, 3.32, .38, ACC, 'timber', z0=.30, sides='TB'); b.box(0, 3.32, 2.5, 3.44, .52, TRIM, 'stone', z0=.26, sides='TB'); b.wall(.28, 'ashlar', WALL, region=(0, 3.44, 2.5, 3.75)); b.box(0, 0, .12, 2.78, .36, WALL, 'stone', z0=.3, sides='R')
b = bay('brown_window', room=7, span=1, blind=(.7, 2.95)); panes(b, [0, 2.5], [0, 1.85, 3.75], 59, .013)
b.wall(.22, 'stone', WALL, [(.66, .68, 1.84, 2.98)]); b.sash(.66, .68, 1.84, 2.98, .07, .08, 1, 2, bar=.06); [b.box(*q, .30, WALL, 'stone', z0=.22, lum=1.05) for q in ((.50, .68, .66, 2.98), (1.84, .68, 2.0, 2.98))]; b.box(.44, 2.98, 2.06, 3.18, .34, WALL, 'stone', z0=.22, lum=1.05); b.box(.36, 3.18, 2.14, 3.30, .52, WALL, 'stone', z0=.22, lum=1.05); b.box(.44, .56, 2.06, .68, .36, WALL, 'stone', z0=.22, lum=1.05); [b.box(x, .40, x + .14, .56, .32, WALL, 'stone', z0=.22) for x in (.52, 1.84)]; b.streaks(.36, 2.14, .56, .5, .3, 29)
b = bay('brown_base', room=7, span=1, blind=(.6, 2.7)); panes(b, [0, 2.5], [0, 3.75], 61, .012); b.wall(.34, 'rustic', WALL, [(.66, .72, 1.84, 2.72)], reveal=('stone', WALL)); b.sash(.66, .72, 1.84, 2.72, .07, .08, 1, 2, bar=.06); b.box(.52, .60, 1.98, .72, .42, WALL, 'stone', z0=.34); b.box(.52, 2.72, 1.98, 2.98, .40, WALL, 'stone', z0=.34); b.box(0, 3.50, 2.5, 3.75, .46, WALL, 'stone', z0=.34, sides='TB')
b = bay('tokyo_floor', room=7, span=1, blind=(.9, 2.6)); panes(b, [0, 1.25, 2.5], [0, 3.75], 63, .012)
b.wall(.18, 'tiles', WALL, [(.30, .85, 2.20, 2.60)]); b.sash(.30, .85, 2.20, 2.60, .055, .08, 2); b.box(0, 2.95, 2.5, 3.05, .42, TRIM, 'metal', z0=.18, sides='TB'); b.box(2.30, 0, 2.42, 3.75, .30, TRIM, 'metal', z0=.18, sides='LR'); b.streaks(.3, 2.2, .85, .8, .24, 31)
b = bay('tokyo_shop', room=10, span=1); panes(b, [0, 1.25, 2.5], [0, 3.75], 65, .006); b.wall(.24, 'tiles', TRIM, [(.10, 0, 2.40, 2.70)]); b.box(.10, 0, 2.40, .16, .12, FRAME, 'metal', sides='T'); b.sash(.10, .16, 2.40, 2.70, .05, .09, 3); b.box(.0, 2.76, 2.5, 3.55, .55, ACC, 'metal', z0=.24, sides='TB')
b = bay('hall_glass', room=15, span=3); panes(b, [0, .5, 1.0, 1.5, 2.0, 2.5], [0, 1.25, 2.5, 3.75], 67, .014)           # iron and glass
b.box(0, 0, .11, 3.75, .22, FRAME, 'plate', sides='R'); b.box(2.39, 0, 2.5, 3.75, .22, FRAME, 'plate', sides='L'); b.box(.11, 0, 2.39, .10, .16, FRAME, 'plate', sides='T'); [b.box(.11, y, 2.39, y + .05, .10, FRAME, 'metal', sides='TB') for y in (1.25, 2.5)]; [b.box(x - .02, .10, x + .02, 3.75, .08, FRAME, 'metal', sides='LR') for x in (.5, 1.0, 1.5, 2.0)]
b = bay('panel_glass', room=0, span=2); panes(b, [0, 1.25, 2.5], [0, 2.4, 3.75], 69, .010)                                # terminal: white steel, glass, metal panels
b.box(0, 2.55, 2.5, 3.75, .10, WALL, 'metal', sides='B'); b.box(0, 3.14, 2.5, 3.165, .102, FRAME, 'metal', geo=False, lum=.5); [b.box(x, 0, x + .07, 2.55, .24, TRIM, 'metal', sides='LR') for x in (0, 1.25)]; b.box(0, 0, 2.5, .12, .14, FRAME, 'metal', sides='T'); b.box(0, 1.25, 2.5, 1.30, .08, TRIM, 'metal', sides='TB')

# roofs seen from above: 2.5 x 3.75 m is too small for them, the shader stretches these five over 10 x 15 m
def roof(name, mat, lum=1.0, zone=WALL):
    b = bay(name, back=WALL); u, v = b.X * 4, b.Y * 4; bb, l, r = M[mat]; i, j = (u / mats.P / 2).astype(int) % 512, (v / mats.P / 2).astype(int) % 512; rnd = lambda n, lo, hi, be=1.2: np.kron(noise(n, lo, hi, be), np.ones((2, 1), np.float32)); b.Z[:] = ZONE[zone]; b.L[:] = lum * (1 + .12 * rnd(71, 1, 6) + .05 * rnd(72, 6, 60)); b.B[:] = 0; b.H[:] = .2; b.u, b.v, b.rnd = u, v, rnd; return b
def patch(b, x0, y0, x1, y1, k, zone=None): m = (b.u > x0) & (b.u < x1) & (b.v > y0) & (b.v < y1); b.L[m] *= k; e = m & ~((b.u > x0 + .06) & (b.u < x1 - .06) & (b.v > y0 + .06) & (b.v < y1 - .06)); b.L[e] *= .72; zone is None or b.Z.__setitem__(m, ZONE[zone])
b = roof('roof_tar', 'tar'); b.L *= 1 - .30 * ss(.05, .02, np.abs(b.v % 1.25 - .6)); b.L *= 1 + .06 * (np.floor(b.v / 1.25).astype(int) % 2); [patch(b, *p) for p in ((1.2, 2.0, 3.4, 4.6, 1.35), (6.0, 9.2, 8.8, 10.6, .7), (4.6, 12.0, 5.9, 14.2, 1.22), (7.4, 1.0, 9.0, 2.2, .78))]; pond = ss(.7, 1.5, b.rnd(73, 1, 4)); b.L *= 1 - .28 * pond; b.L *= 1 + .5 * (np.abs(pond - .5) < .06)
b = roof('roof_gravel', 'gravel'); [patch(b, *p) for p in ((0, 6.4, 10, 7.0, 1.3),)]; bare = ss(1.2, 1.8, b.rnd(74, 1, 7)); b.L *= 1 - .45 * bare; d = np.hypot(b.u - 7.6, b.v - 11.5); b.L *= 1 - .5 * ss(.30, .24, d) - .16 * ss(1.6, .3, d)
b = roof('roof_white', 'plaster'); b.L *= 1 - .22 * ss(.035, .015, np.abs(b.v % 1.9 - .9)); b.L *= 1 - .12 * ss(.02, .01, np.abs(b.u % 5 - 2.5)); m = (np.abs(b.u - 2.4) < .38); b.Z[m] = ZONE[TRIM]; b.L[m] = np.where((b.v[m] % .8) < .74, 1, .6); b.L *= 1 - .30 * ss(.4, 1.6, b.rnd(75, 1, 5)); [patch(b, *p) for p in ((5.2, 3.0, 7.4, 4.2, 1.12), (6.8, 10.4, 7.6, 12.6, .82))]
b = roof('roof_metal', 'seam'); b.L *= 1 - .45 * ss(.06, .02, np.abs(b.u % .625 - .3125)) + .12 * ss(.10, .06, np.abs(b.u % .625 - .37)); b.L *= 1 - .18 * ss(.03, .01, np.abs(b.v % 7.5 - 3.7)); m = (np.abs(b.u % 5 - 2.5) < .6) & (np.abs(b.v - 9.4) < 1.5); b.Z[m] = ZONE[TRIM]; b.L[m] = 1.1; b.L *= 1 - .25 * ss(.8, 1.8, b.rnd(76, 1, 9))
b = roof('roof_pave', 'plaster'); g = np.minimum(np.abs(b.u % .625 - .3125), 1); g2 = np.abs(b.v % .625 - .3125); jt = np.maximum(ss(.29, .305, g), ss(.29, .305, g2)); pid = (np.floor(b.u / .625).astype(int) * 17 + np.floor(b.v / .625).astype(int) * 31) % 97; b.L *= (1 + (np.random.default_rng(77).random(97)[pid] - .5) * .22) * (1 - .5 * jt)

if __name__ == '__main__':
    import sys, time
    from PIL import Image, ImageDraw
    t = time.time(); c = 11; w, h = 176, 264; rows = -(-len(BAYS) // c); sheet = Image.new('RGB', (c * w, rows * h * 2)); L = np.array([-.45, .6, .66]); L /= np.linalg.norm(L); tint = np.array([[.50, .24, .17], [.52, .48, .42], [.07, .075, .08], [.05, .16, .13]])
    for k, s in enumerate(BAYS):
        A, B = bake(s); tr, fr, g = A[..., 1:2], A[..., 2:3], A[..., 3:4]; col = tint[0] * (1 - tr) * (1 - fr) + tint[1] * tr * (1 - fr) + tint[2] * fr * (1 - tr) + tint[3] * tr * fr; n = B[..., :2] * 2 - 1; nz = np.sqrt(np.clip(1 - (n ** 2).sum(-1), 0, 1)); lit = np.clip(n[..., 0] * L[0] + n[..., 1] * L[1] + nz * L[2], 0, 1)
        z = B[..., 3] * 2 - .25; sh = np.ones_like(z)
        for st in (.08, .2, .4, .8): dx, dy = int(L[0] / L[2] * st / (s.w / 256)), int(L[1] / L[2] * st / (s.h / 512)); sh = np.minimum(sh, (np.roll(z, (-dy, -dx), (0, 1)) - z < st * .98))
        v = col * A[..., :1] * 2 * (lit[..., None] * sh[..., None] * 1.0 + .32 * B[..., 2:3]); v = v * (1 - g * (1 - tr)) + g * (1 - tr) * np.array([.07, .10, .14]); im = Image.fromarray((np.clip(v[::-1], 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)).resize((w - 4, h - 4), Image.LANCZOS); x, y = (k % c) * w, (k // c) * h * 2; sheet.paste(im, (x, y)); im2 = Image.fromarray((np.clip(B[::-1, :, 2], 0, 1) * 255).astype(np.uint8)).resize((w - 4, h - 4)); sheet.paste(im2, (x, y + h)); ImageDraw.Draw(sheet).text((x + 3, y + 3), f'{k} {s.name} {len(s.q)}', fill=(255, 255, 0))
    sheet.save(sys.argv[1]); print(len(BAYS), 'bays', sum(len(s.q) for s in BAYS), 'quads', max((len(s.q), s.name) for s in BAYS), round(time.time() - t, 1), 's')
