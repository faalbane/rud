"""skins.webp: number plates, lettering and liveries. Everything invented. Type: Barlow (OFL), the game's own face. python skins.py out.webp
Every cell is drawn in real proportions (metres) and then squeezed into its place, so letters look right on the car. Transparent = paint shows through."""
import sys, math, glob, os, random
from PIL import Image, ImageDraw, ImageFont, ImageFilter
N = 2048; ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../node_modules/@fontsource'); A = Image.new('RGBA', (N, N), (128, 128, 128, 0)); random.seed(4)
def font(px, w=700, face='barlow-condensed', it=False): return ImageFont.truetype(f'{ROOT}/{face}/files/{face}-latin-{w}-{"italic" if it else "normal"}.woff2', max(4, int(px)))
class Sheet:
    """A drawing surface W x H metres, y down from the top."""
    def __init__(s, W, H, ppm=420, bg=(0, 0, 0, 0)): s.k = ppm; s.W, s.H = W, H; s.im = Image.new('RGBA', (int(W * ppm), int(H * ppm)), bg); s.d = ImageDraw.Draw(s.im)
    def box(s, x0, y0, x1, y1, c, r=0): s.d.rounded_rectangle([x0 * s.k, y0 * s.k, x1 * s.k, y1 * s.k], r * s.k, fill=c)
    def poly(s, P, c): s.d.polygon([(x * s.k, y * s.k) for x, y in P], fill=c)
    def oval(s, x, y, r, c, ry=None): ry = ry or r; s.d.ellipse([(x - r) * s.k, (y - ry) * s.k, (x + r) * s.k, (y + ry) * s.k], fill=c)
    def line(s, P, w, c): s.d.line([(x * s.k, y * s.k) for x, y in P], fill=c, width=max(1, int(w * s.k)), joint='curve')
    def text(s, x, y, t, h, c, w=700, anchor='mm', it=False, face='barlow-condensed', track=0., fit=None):
        """Letters whose capitals are h metres high, centred on (x, y)."""
        px = h * s.k / .70; f = font(px, w, face, it)
        if fit: l = f.getlength(t) + track * s.k * (len(t) - 1); f = font(px * min(1, fit * s.k / l), w, face, it)
        if not track: s.d.text((x * s.k, y * s.k), t, font=f, fill=c, anchor=anchor); return
        l = f.getlength(t) + track * s.k * (len(t) - 1); q = x * s.k - (l / 2 if anchor[0] == 'm' else 0)
        for ch in t: s.d.text((q, y * s.k), ch, font=f, fill=c, anchor='l' + anchor[1]); q += f.getlength(ch) + track * s.k
    def into(s, cell):
        x0, y0, x1, y1 = [int(round(v * N)) for v in cell]; im = s.im; a = im.getchannel('A'); rgb = Image.new('RGB', im.size); rgb.paste(im.convert('RGB')); q = im.resize((x1 - x0, y1 - y0), Image.LANCZOS); A.paste(q, (x0, y0))
INK, CREAM_, RED, BLUE, GREEN, GOLD = (18, 20, 24, 255), (240, 232, 214, 255), (178, 32, 34, 255), (22, 60, 128, 255), (24, 92, 62, 255), (204, 158, 52, 255)
# ── 32 number plates, 256 x 64 each ──
STATES = [('WIDOWMAKER STATE', (246, 245, 240), (24, 44, 110)), ('LAND OF DEDUCTIBLES', (250, 247, 232), (130, 26, 30)), ('THE PENDING STATE', (232, 240, 246), (16, 64, 56)), ('ACT OF GOD COUNTY', (248, 236, 196), (26, 26, 30))]; AB = 'ABCDEFGHJKLMNPRSTUVWXYZ'; FUN = {5: 'NO FAULT', 11: 'TOTALD', 19: 'WR1TEOFF', 26: 'LEASED'}
for i in range(32):
    n, bg, ink = STATES[i % 4]; s = Sheet(.52, .11, 1400, (*bg, 255)); s.text(.26, .013, n, .011, (*ink, 255), 600, track=.003); s.text(.26, .062, FUN.get(i) or f'{"".join(random.choice(AB) for _ in range(3))} {random.randint(1000, 9999)}', .055, (*ink, 255), 700, track=.006, fit=.44); s.d.rounded_rectangle([5, 5, s.im.width - 6, s.im.height - 6], 16, outline=(*ink, 255), width=5)
    for x in (.05, .47): s.oval(x, .013, .005, (90, 90, 90, 255))
    s.into(((i % 8) / 8, (i // 8) / 32, (i % 8 + 1) / 8, (i // 8 + 1) / 32))
# ── vans: three firms ──
s = Sheet(3.2, .74); s.text(.05, .24, 'KETTLE & DAUGHTERS', .24, BLUE, 800, 'lm', fit=2.38); s.text(.05, .50, 'PLUMBING, MOSTLY', .12, INK, 600, 'lm'); s.text(.05, .67, 'We come back. Usually twice.', .07, INK, 500, 'lm', True); s.poly([(2.72, .10), (2.88, .34), (2.92, .44), (2.86, .56), (2.72, .60), (2.58, .56), (2.52, .44), (2.56, .34)], BLUE); s.into((0, .125, .5, .25))
s = Sheet(3.2, .74); s.box(0, .06, 3.2, .68, (232, 92, 28, 255), .06); s.text(1.6, .27, 'SAME-DAY-ISH PARCEL', .21, (255, 255, 255, 255), 900, it=True, fit=3.0); s.text(1.6, .54, 'HANDLED WITH ORDINARY CARE', .09, (255, 240, 225, 255), 600, track=.012); s.into((0, .25, .5, .375))
s = Sheet(3.2, .74); s.oval(.42, .37, .30, GREEN); s.poly([(.42, .14), (.60, .44), (.24, .44)], CREAM_); s.box(.37, .44, .47, .58, CREAM_); s.text(.85, .26, 'EVERGREEN-ISH', .22, GREEN, 800, 'lm'); s.text(.85, .52, 'LANDSCAPING · CONCRETE PAINTED GREEN', .085, INK, 600, 'lm', fit=2.25); s.into((0, .375, .5, .5))
# ── articulated lorries: three firms, 13.5 x 2.63 m ──
s = Sheet(13.5, 2.63, 150, (238, 237, 232, 255)); s.poly([(0, 2.63), (0, 1.75), (13.5, .9), (13.5, 2.63)], BLUE); s.poly([(0, 1.75), (13.5, .9), (13.5, .72), (0, 1.57)], RED); s.text(.7, .72, 'GRAVITAS FREIGHT', .95, INK, 900, 'lm', True, fit=9.4); s.text(12.8, 2.1, 'We know what things weigh.', .34, (255, 255, 255, 255), 500, 'rm', True); s.into((.5, .125, 1, .25))
s = Sheet(13.5, 2.63, 150, (226, 176, 44, 255)); s.box(0, 2.15, 13.5, 2.63, INK); s.text(6.75, 1.0, 'LAST MILE, FIRST DENT', 1.15, INK, 900, fit=12.4); s.text(6.75, 2.39, 'NATIONWIDE LOGISTICS · CLAIMS DEPARTMENT OPEN ALL NIGHT', .22, (240, 200, 90, 255), 600, track=.03, fit=12.6); s.into((.5, .25, 1, .375))
s = Sheet(13.5, 2.63, 150, (242, 242, 240, 255)); s.oval(2.0, 1.32, 1.02, GREEN); s.oval(2.0, 1.32, .84, (242, 242, 240, 255)); s.text(2.0, 1.32, '7°', .95, GREEN, 800); s.text(3.6, 1.05, 'COLD STORAGE & SONS', .78, GREEN, 800, 'lm', fit=9.3); s.text(3.6, 1.95, 'Frozen peas since the last recession', .33, INK, 500, 'lm', True); s.into((.5, .375, 1, .5))
# ── taxi: chequers and a name ──
s = Sheet(1.88, .12, 900); q = .03
for i in range(int(1.88 / q) + 1):
    for j in range(4):
        if (i + j) % 2 == 0 and not .62 < i * q < 1.24: s.box(i * q, j * q, (i + 1) * q, (j + 1) * q, INK)
s.box(.63, 0, 1.25, .12, INK); s.text(.94, .062, 'METER RUNNING', .068, (244, 190, 40, 255), 700, track=.008); s.into((0, .5, .5, .5625))
# ── police: big letters, small print ──
s = Sheet(1.8, .32, 900); s.text(.90, .13, 'POLICE', .20, (14, 36, 92, 255), 800, track=.05); s.box(0, .262, 1.8, .275, GOLD); s.text(.90, .300, 'TO PROTECT AND TO FILE PAPERWORK', .026, INK, 600, track=.006); s.into((.5, .5, 1, .625))
s = Sheet(.62, .125, 1400, (250, 226, 150, 255)); s.box(.0, 0, .62, .02, INK); s.box(0, .105, .62, .125, INK); s.text(.31, .064, 'TAXI', .062, INK, 800, track=.03); s.into((.75, .625, 1, .6875))
# ── city bus: an advertisement, and where it goes ──
s = Sheet(4.95, .56, 400, (24, 92, 62, 255)); s.box(0, 0, 4.95, .03, CREAM_); s.box(0, .53, 4.95, .56, CREAM_); s.text(.25, .21, 'ARE YOU COVERED?', .22, (255, 255, 255, 255), 800, 'lm'); s.text(.25, .43, 'Probably not. Mutual Mutual Insurance.', .085, CREAM_, 500, 'lm', True); s.oval(4.35, .28, .19, CREAM_); s.text(4.35, .28, '%', .20, GREEN, 900); s.into((0, .5625, .5, .625))
s = Sheet(1.56, .22, 1000, (10, 10, 11, 255)); s.text(.78, .115, '14  DOWNTOWN, EVENTUALLY', .105, (255, 150, 20, 255), 600, track=.008, fit=1.40); d = ImageDraw.Draw(s.im); [d.line([(x, 0), (x, s.im.height)], fill=(10, 10, 11, 255), width=2) for x in range(0, s.im.width, 9)]; [d.line([(0, y), (s.im.width, y)], fill=(10, 10, 11, 255), width=2) for y in range(0, s.im.height, 9)]; s.into((0, .6875, .5, .71875))
s = Sheet(1.7, .225, 1000); s.box(0, 0, 1.7, .225, (240, 163, 28, 255)); s.text(.85, .117, 'SCHOOL BUS', .155, INK, 800, track=.035); s.into((0, .625, .5, .6875))
# ── box truck 6.06 x 2.19 ──
s = Sheet(6.06, 2.19, 300, (236, 235, 230, 255)); s.poly([(0, 2.19), (6.06, 1.62), (6.06, 2.19)], RED); s.text(3.03, .62, 'FRAGILE & SONS', .62, RED, 900, fit=5.5); s.box(.5, 1.06, 5.56, 1.09, INK); s.text(3.03, 1.32, 'REMOVALS · STORAGE · APOLOGIES', .20, INK, 600, track=.03, fit=5.0); s.text(.35, 1.72, 'Est. last spring', .16, INK, 500, 'lm', True); s.into((0, .71875, .5, .9375))
s = Sheet(6.06, 1.6, 300, (236, 235, 230, 255)); s.into((.5, .6875, 1, .8125))
# ── motor home: bands of brown and gold ──
s = Sheet(8.65, .94, 220)
for o, w, c in ((0, .20, (110, 62, 34, 255)), (.24, .09, (196, 118, 48, 255)), (.37, .05, (220, 176, 96, 255))):
    P = [(x / 40 * 8.65, .62 + o * .9 - .42 / (1 + math.exp((x / 40 * 8.65 - 6.1) * 1.9)) - .10) for x in range(41)]; s.poly(P + [(x, y + w * .9) for x, y in reversed(P)], c)
s.text(2.35, .74, 'THE COMPROMISE 32', .15, (110, 62, 34, 255), 600, 'lm', True); s.into((0, .9375, .5, 1.0))
s = Sheet(1.82, 1.0, 400); s.oval(.91, .42, .36, (240, 240, 236, 255)); s.oval(.91, .42, .32, GREEN); s.poly([(.72, .30), (1.10, .30), (1.05, .60), (.77, .60)], (240, 240, 236, 255)); s.box(.69, .24, 1.13, .285, (240, 240, 236, 255), .01); s.text(.91, .90, 'DEPT. OF AFTERTHOUGHTS', .10, (240, 240, 236, 255), 700, fit=1.75); s.into((.5, .625, .625, .6875))
s = Sheet(.44, .44, 600); s.poly([(.22, .005), (.435, .22), (.22, .435), (.005, .22)], (200, 28, 28, 255)); s.poly([(.22, .03), (.41, .22), (.22, .41), (.03, .22)], (255, 255, 255, 255)); s.poly([(.22, .042), (.398, .22), (.22, .398), (.042, .22)], (200, 28, 28, 255)); s.poly([(.22, .08), (.27, .17), (.255, .21), (.185, .21), (.17, .15), (.20, .15)], (255, 255, 255, 255)); s.text(.22, .27, '1203', .055, (255, 255, 255, 255), 700); s.text(.22, .345, '3', .035, (255, 255, 255, 255), 700); s.into((.625, .625, .6875, .6875))
# ── food truck 4.87 x 2.18: the menu and the name; the serving hatch cuts through it ──
s = Sheet(4.87, 2.18, 260); s.box(0, 1.62, 4.87, 2.18, (242, 178, 44, 255)); s.box(0, 1.585, 4.87, 1.62, CREAM_); s.text(2.435, 1.905, 'ARTISANAL GRILLED CHEESE', .30, (120, 32, 24, 255), 900, fit=4.6); s.box(.06, .10, .96, 1.50, (28, 34, 32, 255), .03); s.text(.51, .22, 'MENU', .10, CREAM_, 800, track=.02)
for i, (a, b) in enumerate((('Cheese', '14'), ('More cheese', '17'), ('Regret', '19'), ('Tap water', '6'), ('Napkin', '3'))): s.text(.12, .44 + i * .20, a, .072, CREAM_, 500, 'lm'); s.text(.90, .44 + i * .20, b, .072, (242, 178, 44, 255), 700, 'rm')
s.poly([(1.62, .18), (2.02, .18), (1.62, .46)], (242, 178, 44, 255)); s.text(3.2, .20, 'Hand-melted by someone with a degree', .10, CREAM_, 500, it=True); s.into((.5, .8125, .8125, 1.0))
s = Sheet(1.5, 1.25, 300); s.oval(.75, .62, .60, (127, 195, 216, 255), .52); s.oval(.75, .62, .56, (250, 246, 236, 255), .48); s.text(.75, .42, 'MISTER', .16, (190, 52, 84, 255), 800); s.text(.75, .68, 'MELTDOWN', .20, (190, 52, 84, 255), 900, it=True, fit=.95); s.text(.75, .90, 'stops for children', .075, INK, 600); s.into((.8125, .8125, 1.0, 1.0))
# colour under transparent pixels follows the nearest ink, so that mips do not grow grey rims
b = A.filter(ImageFilter.GaussianBlur(6)); P, Q = A.load(), b.load(); import numpy as np; a, q = np.asarray(A).astype(float), np.asarray(b).astype(float); w = np.clip(q[..., 3:] / 255, .001, 1); pre = np.asarray(Image.fromarray((a[..., :3] * a[..., 3:] / 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(6))).astype(float) / w; a[..., :3] = np.where(a[..., 3:] > 200, a[..., :3], np.clip(pre, 0, 255)); Image.fromarray(a.astype(np.uint8)).save(sys.argv[1], quality=70, method=6, exact=True, alpha_quality=60)
