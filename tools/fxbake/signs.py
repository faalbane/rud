"""python tools/fxbake/signs.py   The nine signs that float over a place, as distances to the edge (SDF): 4 x 3 cells of 128 pixels, 0.5 = edge, 24 pixels from black to white. Numbers in Inter (SIL OFL), pictures drawn here."""
import math, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import distance_transform_edt as edt
K, C, SPAN = 8, 128, 12; N = C * K; FONT = '/usr/share/fonts/opentype/inter/InterDisplay-Black.otf'
def blank(): im = Image.new('L', (N, N)); return im, ImageDraw.Draw(im)
P = lambda pts: [((.5 + x * .5) * N, (.5 - y * .5) * N) for x, y in pts]
def text(s, high, dx=0., dy=0., im=None):
    im = im or Image.new('L', (N, N)); f = ImageFont.truetype(FONT, int(N * high)); l, t, r, b = f.getbbox(s); ImageDraw.Draw(im).text((N / 2 - (l + r) / 2 + dx * N / 2, N / 2 - (t + b) / 2 - dy * N / 2), s, 255, font=f); return im
def times(d):
    im = text(d, .86, .24); q = ImageDraw.Draw(im); c, r, w = (-.56, -.12), .19, .085  # a cross of our own: heavier than the one in the font
    for a in (45, 135): u = np.array([math.cos(math.radians(a)), math.sin(math.radians(a))]); v = np.array([-u[1], u[0]]); q.polygon(P([(c[0] + u[0] * i * r + v[0] * j * w, c[1] + u[1] * i * r + v[1] * j * w) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]), fill=255)
    return im
def half(): return text('½', .92)
def fuel():
    im, q = blank(); box = lambda x0, y0, x1, y1, r, v=255: q.rounded_rectangle([*P([(x0, y1)])[0], *P([(x1, y0)])[0]], r * N, fill=v)
    box(-.50, -.58, .16, .62, .05); box(-.62, -.70, .28, -.54, .02); box(-.36, .16, .02, .46, .02, 0)
    pts = [(.16, -.06), (.30, -.06), (.36, -.12), (.36, -.38), (.42, -.45), (.52, -.45), (.58, -.38), (.58, .26), (.40, .50)]; q.line(P(pts), fill=255, width=int(.055 * N), joint='curve')
    for p in pts: (x, y), r = P([p])[0], .0272 * N; q.ellipse([x - r, y - r, x + r, y + r], fill=255)
    q.polygon(P([(.40, .16), (.64, .16), (.64, .36), (.52, .36)]), fill=255); return im
def cash(): return text('$', .98)
def heart(split):
    t = np.linspace(0, 2 * math.pi, 400); x = 16 * np.sin(t) ** 3; y = 13 * np.cos(t) - 5 * np.cos(2 * t) - 2 * np.cos(3 * t) - np.cos(4 * t); im, q = blank(); q.polygon(P(list(zip(x / 23, (y + 2.2) / 23))), fill=255); a = np.array(im); out = np.zeros_like(a)
    crack = [(.02, 1.), (-.05, .50), (.13, .22), (-.11, -.02), (.10, -.28), (-.03, -1.)]
    for s in (-1, 1):  # two halves, apart and tilted
        m, d = blank(); d.polygon(P(crack + [(s * 2., -1.), (s * 2., 1.)]), fill=255); part = Image.fromarray(np.minimum(a, np.array(m))).rotate(-s * 7, resample=Image.BICUBIC, center=(N / 2, N * .8), translate=(s * .035 * N, 0)); out = np.maximum(out, np.array(part))
    return Image.fromarray(out)
def burst():
    r = np.random.default_rng(4); n = 11; im, q = blank(); pts = []
    for i in range(n * 2): a = (i + (.32 * r.uniform(-1, 1) if i % 2 == 0 else 0)) / (n * 2) * 2 * math.pi + .1; R = r.uniform(.72, .92) if i % 2 == 0 else r.uniform(.40, .47); pts.append((math.cos(a) * R, math.sin(a) * R))
    q.polygon(P(pts), fill=255); q.polygon(P([(.10, .40), (-.24, -.06), (-.03, -.06), (-.12, -.42), (.24, .08), (.03, .08)]), fill=0); return im
ALL = [times('2'), times('3'), times('5'), half(), fuel(), cash(), times('4'), heart(True), burst()]
sheet = np.zeros((C * 3, C * 4), np.uint8)
for i, im in enumerate(ALL):
    a = np.array(im) > 127; d = (edt(a) - edt(~a)) / K; d = d.reshape(C, K, C, K).mean((1, 3)); sheet[i // 4 * C:i // 4 * C + C, i % 4 * C:i % 4 * C + C] = np.clip(.5 + d / (2 * SPAN), 0, 1) * 255
OUT = os.path.join(os.path.dirname(__file__), '../../public/assets/fx3/signs.webp'); Image.fromarray(sheet).convert('RGB').save(OUT, lossless=True, method=6, quality=100); print(os.path.getsize(OUT) // 1024, 'KB')
