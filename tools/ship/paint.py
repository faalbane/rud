"""python tools/ship/paint.py   Paints the hull: metal, lacquer, weld seams, rivets, frost, soot, heat tint, lettering. Everything is drawn here with numbers and a free font (Inter, SIL OFL), nothing is photographed.
Writes public/assets/ship/skin.webp (colour), form.webp (normal x, y; lossless) and mask.webp (roughness, metalness, openness; half size). u = along the ship (nose left), v = around it, belly at the edge."""
import os, sys, math, time
sys.dont_write_bytecode = True; HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, '..', '..'); OUT = os.environ.get('OUT', os.path.join(ROOT, 'shots', '.ship')); sys.path.insert(0, HERE)
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter, map_coordinates
from kit import openness, tree, V, M
import ship
t0 = time.time(); W, H = 2048, 1024; UH = int(W * ship.USED); R = ship.R; rng = np.random.default_rng(5); quick = '--quick' in sys.argv; lin = lambda c: np.array(__import__('kit').lin(c)); sst = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
Z = (np.arange(W) + .5) / UH * (ship.HULLZ[1] - ship.HULLZ[0]) + ship.HULLZ[0]; A = ((np.arange(H) + .5) / H * 360 - 90)   # degrees, 90 = top; row 0 = belly
z, a = np.meshgrid(Z, A); arc = lambda c: (np.mod(a - c + 180, 360) - 180) * math.pi / 180 * R                                                 # metres around the hull from bearing c
PX = UH / (ship.HULLZ[1] - ship.HULLZ[0]); PY = H / (2 * math.pi * R)

def noise(sx, sy, seed, oct=4, gain=.55):
    """Smooth periodic noise about 0, blobs of sx by sy metres."""
    r = np.random.default_rng(seed); o = np.zeros((H, W)); k = 1.
    for i in range(oct): n = gaussian_filter(r.standard_normal((H, W)), (sy * PY * .5 ** i / 2, sx * PX * .5 ** i / 2), mode='wrap'); o += k * n / max(n.std(), 1e-9); k *= gain
    return o / 1.4
col = np.zeros((H, W, 3)); rough = np.full((H, W), .4); metal = np.zeros((H, W)); hgt = np.zeros((H, W))                  # height in metres, for the normals
def lay(m, c=None, r=None, k=None):
    """Put a layer on: mask, colour, roughness, metalness."""
    global col, rough, metal
    if c is not None: col = col * (1 - m[..., None]) + np.asarray(c) * m[..., None]
    if r is not None: rough = rough * (1 - m) + r * m
    if k is not None: metal = metal * (1 - m) + k * m
box = lambda c, w, z0, z1, e=.012: np.clip((w / 2 - np.abs(arc(c))) / e, 0, 1) * np.clip((z - z0) / e, 0, 1) * np.clip((z1 - z) / e, 0, 1)
def ring(z0, z1, e=.012): return np.clip((z - z0) / e, 0, 1) * np.clip((z1 - z) / e, 0, 1)

# ── metal: one sheet after the other, every one rolled a little differently ──
BAR = 1.2; n0, n1, n2, n3 = noise(.9, .9, 1), noise(.05, .5, 2, 3), noise(3.5, .12, 3), noise(.9, .045, 4); bar = np.floor((z + 3.2) / BAR); sheet = np.floor((a + 90 + 23 * bar) / 60); tone = np.modf(np.abs(np.sin(bar * 7.31 + sheet * 3.17) * 4375.85))[0]
steel = lin('#b9bcbe') * (1 + .16 * (tone - .5) + .035 * n0 + .02 * n1)[..., None]; col[:] = steel; rough[:] = np.clip(.27 + .10 * (tone - .5) + .035 * n0 + .02 * n1, .14, .6); metal[:] = 1
def seam(d, w=.022, h=.004): global hgt; hgt = np.maximum(hgt, h * np.exp(-(d / (w * .55)) ** 2)); return np.exp(-(d / w) ** 2), np.exp(-(d / (w * 3)) ** 2)
for m, halo in [seam(((z + 3.2 + BAR / 2) % BAR) - BAR / 2)]: g = m * (z > -.4); h = halo * (z > -.4); lay(h * .30, lin('#8d8478')); lay(g * .55, lin('#85878a'), .42)
lon = (np.mod(a + 90 + 23 * bar, 60) - 0); lon = np.minimum(lon, 60 - lon) * math.pi / 180 * R; m, halo = seam(lon + (z < -.4) * 9, .016, .003); lay(halo * .22, lin('#8d8478')); lay(m * .5, lin('#85878a'), .42)
hgt += .0022 * n0 * (z > -.4) * (z < 6.9)                                                                                 # oil-canning: thin sheet is never flat

# ── lacquer ──
WHITE, ORANGE, BLACK = np.array([.74, .73, .70]), np.array([.72, .115, .018]), np.array([.022, .022, .024])
paint = sst(-.52, -.56, z + .03 * n2); lay(paint, WHITE * (1 + .025 * n0 + .02 * n2)[..., None], np.clip(.36 + .05 * n0, .2, .6), 0); hgt = np.where(paint > .5, 0, hgt)
panels = [-10.4, -8.9, -7.75, -6.75, -5.6, -4.25, -3.2, -1.95]                                                          # gaps between panels on the white part, with rows of rivets either side
gapz = np.min([np.abs(z - p) for p in panels], 0); stag = np.searchsorted(panels, Z) % 2; gapa = np.abs(np.mod(a + stag[None] * 22.5 + 11.25, 45) - 22.5); gapa = np.abs(22.5 - gapa) * math.pi / 180 * np.maximum([ship.prof(q) for q in Z], .3)[None]; gapd = np.minimum(gapz, np.where(z < -10.4, 9, gapa)); inw = (z < -.6) & (z > -11.4)
cut = np.exp(-(gapd / .009) ** 2) * inw; lay(cut * .85, BLACK * 1.5, .8); hgt -= .006 * cut; lay(np.exp(-(gapd / .06) ** 2) * inw * .16, WHITE * .45)
def rivets(d, s, on):
    """A row of heads at distance d from a line, one every 7 cm along s."""
    global hgt, col
    q = np.hypot(d, (np.mod(s, .07) - .035)); k = np.clip(1 - (q / .012) ** 2, 0, 1) * on; hgt += .0035 * np.sqrt(k); col *= (1 - .10 * (k > 0) * (k < .5))[..., None]
rivets(gapz - .045, a * math.pi / 180 * R, inw); rivets(np.where(z < -10.4, 9, gapa) - .045, z, inw)
for p in (6.95, 7.6, 8.4, 9.1): rivets(np.abs(z - p), a * math.pi / 180 * R, True)

# ── the engine bay, bands, the cap ──
bay = sst(6.9, 6.93, z); lay(bay, np.array([.17, .167, .16]) * (1 + .10 * n0)[..., None], np.clip(.55 + .06 * n0, .3, .9), .3)
lay(ring(-.56, -.30), ORANGE, .34, 0); lay(ring(-6.72, -6.42), ORANGE, .34, 0); lay(ring(-.27, -.22), BLACK, .4, 0); lay(ring(6.55, 6.86), ORANGE * .9, .4, 0)
cap = sst(-11.30, -11.33, z); lay(cap, np.array([.030, .029, .029]) * (1 + .2 * n0)[..., None], .62, 0); lay(ring(-11.33, -11.27), np.array([.30, .29, .28]), .35, 1)
for i in range(16): lay(box(i * 22.5 + 11.25, R * math.pi / 8 * (1 if i % 2 else 0), -3.18, -2.35, .008) * (np.abs((i * 22.5 + 11.25 - 90 + 180) % 360 - 180) > 30), BLACK, .42, 0)      # roll pattern, so that cameras far away can count the turns

# ── legs, tunnels, covers: they lie on the hull and take their paint from here ──
lz0, lz1 = ship.LEG_Z; t = np.clip((z - lz0) / (lz1 - lz0), 0, 1); lw = np.vectorize(ship.leg_w)(np.clip((Z - lz0) / (lz1 - lz0), 0, 1))[None]
for c in ship.LEGS:
    m = np.clip((lw / 2 + .03 - np.abs(arc(c))) / .012, 0, 1) * ring(lz0 - .02, lz1 + .02); lay(m, WHITE * (1 + .03 * n2)[..., None], np.clip(.36 + .05 * n0, .2, .8), 0); hgt = np.where(m > .5, 0, hgt); e = np.clip((np.abs(arc(c)) - lw / 2 * .80) / .010, 0, 1) * m; lay(e, BLACK * 1.3, .45); lay(m * ring(8.22, 8.66), ORANGE, .36); lay(m * ring(8.12, 8.17), BLACK, .4); lay(m * ring(3.72, 3.80), BLACK, .4)
    rivets(np.abs(lw / 2 * .93 - np.abs(arc(c))), z, m > .5); hgt -= .004 * np.exp(-((z - 5.6) / .008) ** 2) * m; hgt -= .004 * np.exp(-((z - 7.4) / .008) ** 2) * m
for c in (45, 225): m = box(c, .34, -2.8, 9.05); lay(m, np.where((z < -.4)[..., None], WHITE * .93, lin('#9b9ea0')), .38, (z > -.4) * 1.); hgt = np.where(m > .5, 0, hgt)
for c, p, w, l in ((112, 1.1, .42, .54), (70, 6.3, .42, .54), (110, 2.9, .42, .54), (250, .4, .42, .54), (292, 5.6, .42, .54)):
    m = box(c, w, p - l / 2, p + l / 2); lay(m, lin('#a9acae') * (1 + .03 * n1)[..., None], .36, 1); hgt = np.where(m > .5, 0, hgt); x, y = arc(c), z - p; d = np.minimum(w / 2 - np.abs(x), l / 2 - np.abs(y)); rivets(np.abs(d - .035), np.where(w / 2 - np.abs(x) < l / 2 - np.abs(y), y, x), m > .5)
hx, hy = arc(150), z + 1.62; hd = np.maximum(np.abs(hx) - .39 + .16, 0) ** 2 + np.maximum(np.abs(hy) - .50 + .16, 0) ** 2; hd = .16 - np.sqrt(hd); hatch = np.clip(hd / .01, 0, 1); lay(hatch, WHITE * .97, .38, 0); lay(np.exp(-(hd / .010) ** 2) * .9, BLACK, .8); lay(np.exp(-((hd - .075) / .010) ** 2) * (hd > 0), ORANGE, .4); hgt -= .006 * np.exp(-(hd / .010) ** 2)
for c, p, w, l in ((97, 5.05, .55, .42), (160, .55, .62, .5), (20, 2.6, .5, .5)):                                         # repairs: a plate, a lot of rivets, no further questions
    m = box(c, w, p - l / 2, p + l / 2); lay(m, lin('#c4c1b8'), .33, 1); hgt = np.where(m > .5, .004, hgt); x, y = arc(c), z - p; d = np.minimum(w / 2 - np.abs(x), l / 2 - np.abs(y)); rivets(np.abs(d - .035), np.where(w / 2 - np.abs(x) < l / 2 - np.abs(y), y, x), m > .5)

# ── lettering ──
FONT = '/usr/share/fonts/opentype/inter/'
def text(s, size, face='InterDisplay-Black.otf', gap=0):
    f = ImageFont.truetype(FONT + face, 400); l, t_, r, b = f.getbbox(s); im = Image.new('L', (r - l + 20, b - t_ + 20)); ImageDraw.Draw(im).text((10 - l, 10 - t_), s, 255, font=f); return im
def print_(s, c, p, high, wide=None, along=False, colour=BLACK, face='InterDisplay-Black.otf', wear=.0, flip=False):
    """Letters `high` metres tall centred on bearing c, height p. Upright = readable with the nose up; along = running along the hull, read from the side."""
    im = np.asarray(text(s, high, face), float) / 255; h, w = im.shape; wide = wide or high * w / h; x, y = arc(c), z - p; x, y = (-x, y) if not along else ((y, x) if not flip else (-y, -x)); q = map_coordinates(im, [np.clip((y / high + .5) * h, -5, h + 5), np.clip((x / wide + .5) * w, -5, w + 5)], order=1, mode='constant'); m = np.clip((q - .5) * 3 + .5, 0, 1)
    lay(m * (1 - wear * np.clip(n3 * 1.1 - .55, 0, 1)), colour, .40, 0)
for i, s in enumerate('RUD'): print_(s, 90, -5.62 + i * 1.62, 1.30, 1.02, wear=.7); lay(np.clip((.085 - np.maximum(np.abs(arc(90) + .62 * 1), np.abs(z + 5.62 - i * 1.62 - .565))) / .012, 0, 1), BLACK, .4)
SM = 'Inter-Bold.otf'
for s, c, p, hi, al, fl, co in (('THIS END FIRST', 90, -7.35, .13, 0, 0, ORANGE), ('KNOCK BEFORE ENTERING', 150, -.95, .055, 0, 0, BLACK), ('MAINTENANCE', 150, -1.94, .075, 0, 0, BLACK), ('NO STEP', 90, 4.1, .12, 0, 0, WHITE * .8), ('NO STEP', 0, 4.1, .12, 0, 0, WHITE * .8), ('NO STEP', 180, 4.1, .12, 0, 0, WHITE * .8), ('LIQUID OXYGEN', 118, .1, .10, 0, 0, BLACK), ('METHANE', 66, 4.75, .10, 0, 0, BLACK), ('VENT', 72, 4.42, .07, 0, 0, BLACK), ('VENT', 108, 4.42, .07, 0, 0, BLACK), ('IF FOUND, PLEASE CALL', 112, 1.48, .045, 0, 0, BLACK), ('S/N 0013', 112, .72, .07, 0, 0, BLACK),
                       ('HOT AFTER USE', 60, 8.8, .10, 0, 0, WHITE * .8), ('HOT AFTER USE', 120, 8.8, .10, 0, 0, WHITE * .8), ('DEDUCTIBLE APPLIES', 122, -4.6, .09, 1, 0, BLACK), ('DEDUCTIBLE APPLIES', 58, -4.6, .09, 1, 1, BLACK), ('INSPECTED', 97, 5.05, .07, 0, 0, np.array([.05, .16, .04]))): print_(s, c, p, hi, along=bool(al), flip=bool(fl), colour=co, face=SM)
for c in (72, 108): d = np.hypot(arc(c), z - 4.2); lay(np.exp(-((d - .20) / .012) ** 2), ORANGE, .4, 0)

# ── what use has done to it ──
frost = sst(-.35, .15, z) * sst(1.9, .5, z + .42 * n0 + .30 * noise(.5, .16, 9)) * np.clip(.80 + .22 * noise(.35, .35, 10), 0, 1); frost *= 1 - .8 * np.exp(-(np.minimum(np.abs(((z + 3.2 + BAR / 2) % BAR) - BAR / 2), 9) / .05) ** 2); lay(frost * .78, np.array([.70, .74, .78]), .72, 0); hgt += .0016 * frost * noise(.05, .05, 11, 2)
for c, q, o, f in ((172, 146, 3.05, False), (8, 34, .25, True)): print_('REUSABLE*', c, 1.68, .45, along=True, flip=f, wear=.45); print_('*once', q, o, .13, along=True, flip=f, face=SM)
s1, s2 = noise(2.6, .05, 12, 4, .7), noise(1.1, .5, 13); behind = sum(np.exp(-(arc(c) / .34) ** 2) for c in ship.FINS) * sst(-4.4, -3.4, z) * sst(2.5, -2.8, z)
soot = np.clip(sst(2.2, 9.6, z) ** 1.35 * .92 + (.30 * s1 + .16 * s2) * sst(-1.5, 6, z) - .10, 0, .93); soot = np.maximum(soot, np.clip(behind * (.34 + .22 * s1), 0, .6)); lay(soot, np.array([.020, .018, .016]), None, None); rough += (np.maximum(rough, .74) - rough) * soot; metal *= 1 - .72 * soot
nose = sst(-9.2, -11.3, z) * np.clip(.55 + .33 * s1 + .22 * s2, 0, 1); lay(nose * .55 * (z > -11.33), np.array([.30, .20, .11]), .55); lay(sst(-10.6, -11.3, z) * np.clip(.4 + .4 * s1, 0, 1) * .6 * (z > -11.33), np.array([.045, .036, .03]), .7)       # scorched lacquer behind the cap
tint = np.exp(-((z - 6.45) / .42) ** 2) * (metal > .5); lay(tint * .5, np.array([.52, .36, .17])); lay(np.exp(-((z - 6.0) / .25) ** 2) * (metal > .5) * .35, np.array([.33, .30, .46]))                                                              # straw and blue: steel that has been hot
drip = np.clip(noise(1.4, .035, 14, 3) - .9, 0, 1) * sst(-.4, -4, z); lay(drip * .35 * (z > -11.2), np.array([.22, .19, .15]), .6)
for i in range(46):                                                                                                      # chips and scratches down to the metal
    c, p, l = rng.uniform(0, 360), rng.uniform(-10.8, -.7), rng.uniform(.02, .26); d = np.hypot(arc(c) + .04 * (z - p), np.maximum(np.abs(z - p) - l, 0)); m = np.clip((.010 * rng.uniform(.5, 1.6) - d + .004 * n1) / .004, 0, 1); lay(m, lin('#8f9294'), .4, 1)
for c, p, r in ((104, -3.75, .20), (64, 1.9, .26), (131, -7.9, .17), (20, -5.4, .22), (168, -2.6, .18), (84, 5.85, .15)):               # hits: a dent, bare metal, a burnt rim
    d = np.hypot(arc(c), z - p) / r * (1 + .10 * n0); hgt -= .030 * np.exp(-(d * 1.5) ** 2); lay(np.clip(1.25 - d, 0, 1) * .75 * np.clip(.7 + .4 * n1, 0, 1), np.array([.035, .030, .027]), .8); lay(np.clip((.42 - d) * 6, 0, 1), lin('#94979a'), .38, 1)

# ── bells: brazed channels, stiffening hoops, straw to blue from throat to lip ──
u = np.clip((np.arange(W) - UH) / (W - UH), 0, 1); u = np.clip((u - .08) / .86, 0, 1)[None].repeat(H, 0); b = np.arange(W)[None].repeat(H, 0) >= UH; ch = np.abs(np.sin((np.arange(H) + .5) / H * math.pi * 64))[:, None].repeat(W, 1); mix = lambda x, k: np.stack([np.interp(x, k[0], [c[i] for c in k[1]]) for i in range(3)], -1)
bc = mix(u, ((0, .18, .36, .55, .75, 1), ((.62, .55, .48), (.68, .56, .42), (.56, .46, .46), (.44, .45, .54), (.60, .54, .44), (.36, .32, .29)))) * (.80 + .28 * ch)[..., None] * (1 + .05 * n0)[..., None]; col = np.where(b[..., None], bc, col); rough = np.where(b, .33 + .14 * u + .08 * (1 - ch), rough); metal = np.where(b, 1, metal); bh = .010 * np.sqrt(np.clip(ch, 0, 1))
for q in (.20, .48, .64, .80, .97): k = np.clip(1 - (np.abs(u - q) / .014) ** 2, 0, 1); bh = bh * (1 - k) + (.016 * np.sqrt(k)) * k; col = np.where((b & (k > .05))[..., None], np.array([.34, .33, .32]), col)
hgt = np.where(b, bh, hgt)

# ── how open every spot lies, shot against the real thing ──
aw, ah = (256, 128) if quick else (512, 256); d = np.load(f'{OUT}/body.npz'); P = d['P']; bv = tree(P); pts, nrm, ok = [], [], []
for j in range(ah):
    for i in range(int(aw * ship.USED)):
        zz = (i + .5) / (aw * ship.USED) * (ship.HULLZ[1] - ship.HULLZ[0]) + ship.HULLZ[0]; an = math.radians((j + .5) / ah * 360 - 90); D = V((math.cos(an), math.sin(an), 0)); r0 = max(ship.prof(min(max(zz, -11.97), 9.3)), .05); h = bv.ray_cast(D * (r0 + .45) + V((0, 0, zz)), -D, 1.); q, n = (h[0], h[1]) if h[0] is not None else (D * r0 + V((0, 0, zz)), D); n = -n if n.dot(D) < 0 else n; pts.append(q[:]); nrm.append(n[:])
o = openness(bv, np.array(pts), np.array(nrm), 1.0, 14 if quick else 30).reshape(ah, -1); o = np.concatenate([o, np.ones((ah, aw - o.shape[1]))], 1); o = np.where(np.arange(aw)[None] >= int(aw * ship.USED), .92, gaussian_filter(o, .6, mode=('wrap', 'nearest'))); ao = np.asarray(Image.fromarray((o * 255).astype(np.uint8)).resize((W // 2, H // 2), Image.BICUBIC), float) / 255

gy = (np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)) * PY / 2; gx = np.gradient(hgt, axis=1) * PX; gy = np.where(b, gy * .55, gy); L = np.sqrt(gx ** 2 + gy ** 2 + 1); enc = lambda g: np.clip(np.round(np.clip(-g / L * 1.4, -1, 1) * 127 + 128), 0, 255).astype(np.uint8); nx, ny = enc(gx), enc(gy)
srgb = lambda x: np.where(x < .0031308, x * 12.92, 1.055 * np.clip(x, 0, 1) ** (1 / 2.4) - .055); D8 = lambda x: np.clip(np.round(x * 255), 0, 255).astype(np.uint8); half = lambda x: x.reshape(H // 2, 2, W // 2, 2).mean((1, 3)); out = os.path.join(ROOT, 'public', 'assets', 'ship'); os.makedirs(out, exist_ok=True)
Image.fromarray(D8(srgb(col))).save(f'{out}/skin.webp', quality=90, method=6); Image.fromarray(np.stack([nx, ny, np.full_like(nx, 255)], -1)).save(f'{out}/form.webp', lossless=True, quality=90, method=6, exact=True); Image.fromarray(D8(np.stack([half(rough), half(metal), ao], -1))).save(f'{out}/mask.webp', quality=88, method=6)
for f, w, q in (('skin', 1024, 70), ('form', 1024, 92), ('mask', 512, 60)): Image.open(f'{out}/{f}.webp').convert('RGB').resize((w, w // 2), Image.LANCZOS).save(f'{out}/{f}-s.webp', quality=q, method=6)  # the first picture of the game; the large ones follow
print(f'{time.time() - t0:.0f}s', {f: f'{os.path.getsize(os.path.join(out, f)) / 1024:.0f} KB' for f in sorted(os.listdir(out))})
