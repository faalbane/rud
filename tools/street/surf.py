"""Ten layers of 512 x 512: eight tileable surfaces, one metre each, and two pages of signs and printed matter. Everything is computed here, nothing is a photograph.
Neutral grey (linear 0.5) leaves the colour of the object as it is; what is brown in 'worn' counts as rust or primer and covers the paint (see shader.ts). u (down in the picture: rows) runs along poles and planks and down walls."""
import math, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter, sobel
from scipy.spatial import cKDTree
from raster import srgb, unsrgb
from geo import LAYERS

N = 512; G = .5
def spec(seed, beta=1.8, lo=1, hi=200, su=1., sv=1.):
    """Periodic noise with a 1/f^beta spectrum, stretched along rows (su) or columns (sv); mean 0, deviation 1."""
    r = np.random.default_rng(seed); f = np.fft.fft2(r.normal(size=(N, N))); k = np.fft.fftfreq(N) * N; ku, kv = np.meshgrid(k * su, k * sv, indexing='ij'); q = np.hypot(ku, kv); a = np.where((q >= lo) & (q <= hi), 1 / np.maximum(q, .5) ** beta, 0); x = np.fft.ifft2(f * a).real; return (x - x.mean()) / x.std()
def cells(seed, n, su=1., sv=1.):
    r = np.random.default_rng(seed); p = r.random((n, 2)) * [su, sv]; u, v = np.mgrid[0:N, 0:N] / N; q = np.stack([u * su, v * sv], -1).reshape(-1, 2); d, i = cKDTree(p, boxsize=[su, sv]).query(q, k=2); return d.reshape(N, N, 2), i[:, 0].reshape(N, N), r
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def mix(a, b, k): return a + (b - a) * (k[..., None] if np.ndim(k) == 2 else k)
def grey(v): return np.repeat(v[..., None], 3, 2)

def paint():
    v = G * (1 + .030 * spec(1, 2., 1, 8) + .018 * spec(2, 1., 30, 120) + .030 * spec(3, 1.4, 1, 90, .06, 1.) * .6); s = spec(4, 1.2, 4, 220, .035, 1.); v = v * (1 + .10 * ss(2.4, 3.2, s)); dirt = ss(1.2, 2.6, spec(5, 1.3, 6, 160)); return mix(grey(v), np.array([.36, .34, .31]), dirt * .35)
def worn():
    c = paint(); a = spec(11, 1.7, 3, 150); run = np.max([np.roll(ss(1.75, 2.1, a), k, 0) * (1 - k / 90) for k in range(0, 90, 6)], 0); rust = np.array([.200, .076, .030]); dark = np.array([.085, .040, .022]); g = spec(12, 1.1, 10, 220); c = mix(c, rust * 1.5 + .05, gaussian_filter(run, 2, mode='wrap') * .38); k = ss(1.55, 1.72, a); c = mix(c, mix(np.broadcast_to(rust, c.shape), dark, ss(-.3, 1.4, g)), k); rim = ss(1.42, 1.55, a) * (1 - k); return np.clip(mix(c, np.array([.60, .59, .56]), rim * .55), 0, 1)
def metal():
    d, i, r = cells(21, 420); t = r.random(420)[i]; v = .46 * (1 + .17 * (t - .5) + .05 * spec(22, 1.0, 8, 220, .05, 1.) + .05 * spec(23, 2., 1, 8)); v *= 1 - .10 * ss(.010, .0, d[..., 1] - d[..., 0]); st = ss(1.5, 2.8, spec(24, 1.5, 3, 140)); return mix(np.stack([v * .985, v, v * 1.015], -1), np.array([.30, .27, .235]), st * .45)
def conc():
    v = .47 * (1 + .10 * spec(31, 2.1, 1, 12) + .055 * spec(32, .8, 20, 220)); d, i, r = cells(33, 2600); s = r.random(2600)[i]; ag = ss(.0068, .0035, d[..., 0]) * (s > .55); c = np.stack([v * 1.03, v, v * .945], -1); c = mix(c, grey(.30 + .42 * r.random(2600)[i]) * [1.02, 1, .95], ag * .55); d2, i2, r2 = cells(34, 300); pore = ss(.0062, .0035, d2[..., 0]) * (r2.random(300)[i2] > .45); c = mix(c, np.array([.10, .095, .09]), pore * .8); crack = ss(.035, .008, np.abs(spec(35, 2.2, 2, 60))) * ss(.6, 1.4, spec(36, 2., 1, 5)); return np.clip(mix(c, np.array([.12, .11, .10]), crack * .7), 0, 1)
def wood():
    a = spec(41, 1.3, 2, 230, .055, 1.); ring = np.sin(np.arange(N)[None] / N * 2 * np.pi * 9 + 2.6 * spec(42, 2.4, 1, 14, .12, 1.)); v = 1 + .13 * a + .12 * ring; c = np.stack([.50 * v, .345 * v ** 1.12, .205 * v ** 1.25], -1) * 1.0; f = ss(1.6, 2.6, spec(43, 1., 12, 230, .03, 1.)); c = mix(c, np.array([.14, .08, .045]), f * .7); g = ss(.4, 2., spec(44, 2., 1, 7)); return np.clip(mix(c, np.array([.36, .315, .265]), g * .45), 0, 1)
def barkA():
    a, b, f = spec(51, 2.3, 2, 40, .75, 1.), spec(52, 2.3, 2, 46, .75, 1.), spec(53, 1.1, 10, 220, .6, 1.); c = np.broadcast_to(np.array([.215, .205, .150]), (N, N, 3)); lay = [(a, -.35, [.330, .305, .215]), (b, .25, [.430, .400, .290]), (a + .5 * b, 1.05, [.560, .525, .400]), (-a + .6 * b, 1.35, [.150, .135, .100])]
    for q, t, col in lay: q = q + .10 * f; e = ss(t - .10, t, q) * (1 - ss(t, t + .07, q)); c = mix(c, np.array(col), ss(t, t + .03, q)); c = c * (1 - .42 * e[..., None])
    return np.clip(c * (1 + .10 * f[..., None]), 0, 1)
def barkB():
    w = spec(61, 2., 2, 26, .35, 1.); r = 1 - np.abs(spec(62, 1.7, 5, 60, .20, 1.)) * .9; r2 = 1 - np.abs(spec(63, 1.5, 12, 120, .28, 1.)) * .8; h = np.clip(.62 * r + .38 * r2 + .10 * w, -.8, 1.2); f = spec(64, .9, 20, 230, .5, 1.); k = ss(-.35, .80, h); c = mix(np.broadcast_to(np.array([.105, .085, .066]), (N, N, 3)), np.array([.36, .315, .26]), k); c = c * (1 + .14 * f[..., None] * k[..., None]); m = ss(.9, 2.2, spec(65, 2., 1, 12)) * k; return np.clip(mix(c, np.array([.25, .29, .14]), m * .45), 0, 1)
def palm():
    u, v = np.mgrid[0:N, 0:N] / N; w = .010 * spec(71, 2., 1, 10); k = 9; q = ((u + w) * k + .5 * (np.floor(v * 4) % 2) * 0) % 1; ring = ss(.0, .16, q) * ss(1., .80, q); f = spec(72, 1.2, 6, 230, .10, 1.); d = np.abs(((u * k + v * 8) % 1) - .5) + np.abs(((u * k - v * 8) % 1) - .5); dm = ss(.10, .42, d); val = .16 + .30 * ring * (.55 + .45 * dm) + .035 * f; c = np.stack([val * 1.06, val * .93, val * .76], -1); return np.clip(mix(c, np.array([.055, .043, .034]), (1 - ring) * .65), 0, 1)

# ── signs ────────────────────────────────────────────────────────────────────────────────────
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..')); FF = ROOT + '/node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-%d-normal.woff2'      # Barlow Condensed, OFL
Z = 4; RECT = {}; _signs = []
def font(px, w=600):
    try: return ImageFont.truetype(FF % w, int(px * Z))
    except OSError: return ImageFont.truetype('/usr/share/fonts/opentype/inter/Inter-Bold.otf', int(px * Z * .84))
class Sign:
    """A rectangle of a page; units are texels of the page, origin top left. Has its own canvas, so nothing runs over into the neighbour."""
    def __init__(s, page, name, x, y, w, h, bg): s.im = Image.new('RGB', (w * Z, h * Z), bg); s.d = ImageDraw.Draw(s.im); _signs.append((page, x, y, s.im)); s.x = s.y = 0; s.w, s.h = w, h; RECT[name] = (page, (x + .75) / N, (y + .75) / N, (x + w - .75) / N, (y + h - .75) / N); s.box(0, 0, w, h, bg)
    def box(s, x, y, w, h, c, r=0): s.d.rounded_rectangle([(s.x + x) * Z, (s.y + y) * Z, (s.x + x + w) * Z - 1, (s.y + y + h) * Z - 1], r * Z, fill=c); return s
    def poly(s, p, c): s.d.polygon([((s.x + a) * Z, (s.y + b) * Z) for a, b in p], fill=c); return s
    def line(s, p, c, w): s.d.line([((s.x + a) * Z, (s.y + b) * Z) for a, b in p], fill=c, width=int(w * Z), joint='curve'); return s
    def disc(s, x, y, r, c): s.d.ellipse([(s.x + x - r) * Z, (s.y + y - r) * Z, (s.x + x + r) * Z, (s.y + y + r) * Z], fill=c); return s
    def text(s, t, y, px, c, w=600, x=None, fit=None, anchor='mm'):
        f = font(px, w); L = f.getlength(t) / Z; k = (fit or s.w - 6)
        if L > k: f = font(px * k / L, w)
        s.d.text(((s.x + (s.w / 2 if x is None else x)) * Z, (s.y + y) * Z), t, fill=c, font=f, anchor=anchor); return s
def pages():
    im = [Image.new('RGB', (N * Z, N * Z), '#c9c7c0') for _ in (0, 1)]; _signs.clear(); W, K, R, O, GR, BL, YE = '#f1f0ea', '#17181a', '#b3202a', '#e87a1d', '#0f5b41', '#1c4f8f', '#efc02c'; q = 128 * .293
    s = Sign(0, 'stop', 0, 0, 128, 128, R); s.line([(q, 4), (128 - q, 4), (124, q), (124, 128 - q), (128 - q, 124), (q, 124), (4, 128 - q), (4, q), (q, 4), (128 - q, 4)], W, 4); s.text('STOP', 65, 60, W, 700, fit=100)
    s = Sign(0, 'nopark', 130, 0, 60, 90, W); s.box(2, 2, 56, 86, R, 4).box(3.5, 3.5, 53, 83, W, 3); s.text('NO', 15, 20, R).text('PARKING', 33, 17, R, fit=48).text('ANY TIME', 48, 13, R, fit=46).text('OR AFTERWARDS', 60, 8, R, fit=48); s.box(12, 72, 36, 5, R).poly([(6, 74.5), (15, 67), (15, 82)], R).poly([(54, 74.5), (45, 67), (45, 82)], R)
    s = Sign(0, 'speed', 130, 92, 60, 78, W); s.box(2, 2, 56, 74, K, 4).box(3.5, 3.5, 53, 71, W, 3); s.text('SPEED', 14, 16, K).text('LIMIT', 28, 16, K).text('25', 54, 44, K, 700)
    s = Sign(0, 'oneway', 192, 0, 156, 52, K); s.poly([(6, 14), (112, 14), (112, 5), (150, 26), (112, 47), (112, 38), (6, 38)], W); s.text('ONE WAY', 27, 22, K, x=62)
    s = Sign(0, 'detour', 192, 54, 156, 52, O); s.line([(3, 3), (153, 3), (153, 49), (3, 49), (3, 3)], K, 1.6); s.text('DETOUR', 27, 34, K, x=62).box(112, 23, 24, 7, K).poly([(149, 26.5), (133, 15), (133, 38)], K)
    s = Sign(0, 'evac', 350, 0, 104, 104, W); s.disc(52, 52, 51, BL).disc(52, 52, 48, W).disc(52, 52, 45.5, BL); s.text('EVACUATION', 36, 17, W, fit=76).text('ROUTE', 52, 17, W); s.poly([(26, 69), (62, 69), (62, 62), (82, 74), (62, 86), (62, 79), (26, 79)], W)
    s = Sign(0, 'bus', 456, 0, 56, 104, BL); s.box(10, 10, 36, 30, W, 5).box(14, 15, 28, 12, BL, 2).disc(18, 42, 4, W).disc(38, 42, 4, W); s.text('BUS', 60, 24, W, 700).text('Next arrival:', 78, 9, W).text('no', 90, 12, W)
    s = Sign(0, 'closed', 0, 172, 254, 96, W); s.box(0, 0, 254, 96, O).box(5, 5, 244, 86, W); s.text('CLOSED', 28, 40, K, 700, fit=230).text('DUE TO ROCKET', 67, 36, K, 700, fit=230)
    s = Sign(0, 'road', 256, 108, 192, 62, W); s.line([(3, 3), (189, 3), (189, 59), (3, 59), (3, 3)], K, 2); s.text('ROAD CLOSED', 23, 32, K, 700).text('LOCAL DEBRIS ONLY', 48, 15, K)
    s = Sign(0, 'base', 0, 270, 156, 178, W); s.box(0, 0, 156, 178, W).box(4, 4, 148, 36, R); s.text('WARNING', 22, 32, W, 700).text('RESTRICTED AREA', 56, 21, K, 700).text('NOTHING HAPPENS HERE', 78, 13, K).text('AND IT IS NOT ALLOWED', 91, 13, K).text('TO WATCH IT HAPPEN', 104, 13, K); s.box(10, 116, 136, 1.4, K); s.text('Photography of this sign', 129, 11, K).text('is prohibited.', 141, 11, K).text('So is remembering it.', 158, 11, R)
    # street names, three a town (post, post, over the crossing), towns under each other: the shader adds uName to v, see street/index.ts
    for k, (c, names) in enumerate(((GR, ('MAIN ST', '3RD AVE', 'OCEAN BLVD')), ('#16357a', ('RUE BARRÉE', 'QUAI FERMÉ', 'AV. DU SINISTRE')), ('#16357a', ('CH. DES QUARKS', 'RUE BARRÉE', 'ROUTE DU BOSON')), ('#1b5596', ('SAKURA-DORI', 'CHUO-DORI', 'MIRAI-DORI')))):
        for i, t in enumerate(names): s = Sign(0, f'street{i + 3 * k}', 256, 172 + (i + 3 * k) * 27, 150, 25, c); s.line([(1.5, 1.5), (148.5, 1.5), (148.5, 23.5), (1.5, 23.5), (1.5, 1.5)], '#2f7a55' if k == 1 else W, 2.2 if k == 1 else 1); s.text(t, 13, 20, W, fit=138)
    s = Sign(0, 'stripes', 158, 270, 96, 24, W); [s.poly([(i * 24 - 24, 24), (i * 24 - 12, 24), (i * 24 + 12, 0), (i * 24, 0)], O) for i in range(7)]; s = Sign(0, 'hazard', 158, 296, 96, 24, YE); [s.poly([(i * 24 - 24, 24), (i * 24 - 12, 24), (i * 24 + 12, 0), (i * 24, 0)], K) for i in range(7)]
    s = Sign(0, 'volt', 158, 322, 60, 54, YE); s.line([(30, 4), (56, 49), (4, 49), (30, 4), (56, 49)], K, 3); s.poly([(33, 14), (23, 33), (30, 33), (26, 45), (38, 27), (31, 27)], K)
    s = Sign(0, 'order', 408, 172, 84, 116, W); s.box(6, 6, 72, 18, K); s.text('NOTICE', 15.5, 16, W, 700).text('EVACUATION', 38, 15, K, 700, fit=70).text('Leave by noon.', 55, 11, K).text('Water the plants.', 67, 11, K).text('Do not leave notes', 85, 9, K).text('for the rocket.', 95, 9, K); s.box(26, 104, 32, 1.2, K)
    s = Sign(0, 'tape', 158, 378, 96, 16, YE); s.text('DO NOT CROSS', 8.5, 13, K, 700)
    s = Sign(0, 'plate', 158, 396, 96, 52, '#c9ccd0'); s.text('LAMP 4,117', 14, 14, K).text('Report outages to', 30, 10, K).text('whoever is left', 41, 10, K)
    s = Sign(0, 'cable', 408, 290, 84, 84, '#e6e4dc'); s.text('UTILITY', 16, 18, K, 700).text('Everything on this', 36, 10, K).text('street runs through', 47, 10, K).text('this box. Relax.', 58, 10, K); s.box(10, 68, 64, 6, O)
    s = Sign(0, 'tag', 408, 376, 84, 40, W); s.box(3, 3, 78, 34, K, 5).box(5, 5, 74, 30, W, 4); s.text('NOT', 14, 13, K).text('COMING BACK', 27, 14, K, 700)
    # page two: posters and print
    s = Sign(1, 'ad0', 0, 0, 140, 236, '#13294a'); [s.box(0, 120 + i * 4, 140, 4, tuple(int(a + (b - a) * i / 29) for a, b in zip((19, 41, 74), (226, 122, 56)))) for i in range(29)]; s.poly([(98, 60), (112, 84), (104, 96), (84, 88)], W).poly([(84, 88), (104, 96), (62, 150)], YE); s.text('LIVE UNDER', 22, 24, W, 700).text('THE FLIGHT PATH', 42, 22, W, 700).text('from $4,200 a month', 200, 14, W).text('roof not included', 217, 11, W)
    s = Sign(1, 'ad1', 142, 0, 140, 236, '#f0e6d2'); s.box(0, 0, 140, 62, R); s.text('HIT BY A', 20, 26, W, 700).text('ROCKET?', 44, 28, W, 700).text('You may be', 84, 19, K).text('entitled to a', 104, 19, K).text('smaller rocket.', 124, 19, K, 700); s.box(20, 150, 100, 34, K, 6); s.text('CALL US LAST', 167, 19, YE, 700).text('Law Offices of Whoever Is Left', 212, 10, K)
    s = Sign(1, 'ad2', 284, 0, 140, 236, '#111214'); s.disc(70, 118, 50, '#e9e4d8').disc(84, 108, 46, '#111214'); s.text('GRAVITY', 28, 34, W, 700).text('It works.', 206, 20, W)
    s = Sign(1, 'front', 0, 238, 118, 150, '#dcd8ca'); s.text('THE DAILY DEBRIS', 13, 17, K, 700); s.box(6, 23, 106, 1.2, K); s.text('ROCKET', 40, 32, K, 700).text('EXPECTED', 64, 27, K, 700); s.box(6, 78, 62, 42, '#77736a').poly([(20, 118), (36, 88), (44, 100), (54, 84), (66, 118)], '#3f3d39'); [s.box(74, 80 + i * 6, 38 - (i % 3) * 5, 2.4, '#6a675f') for i in range(11)]; [s.box(6, 126 + i * 6, 62 - (i % 2) * 8, 2.4, '#6a675f') for i in range(4)]
    for i, (c, t) in enumerate(((R, 'DEBRIS'), (BL, 'TIMES UP'), (YE, 'FREE'), (GR, 'HOMES'))): s = Sign(1, f'news{i}', 120 + (i % 2) * 74, 238 + (i // 2) * 76, 72, 74, c); s.box(6, 6, 60, 42, '#0c0d0f', 2).box(12, 10, 48, 38, '#dcd8ca'); s.text(('ROCKET', 'IT IS TIME', 'FREE', 'BUY LOW')[i], 19, 13, K, 700, fit=44); [s.box(15, 28 + j * 5, 42 - (j % 2) * 9, 2, '#77736a') for j in range(4)]; s.text(t, 61, 17, K if c == YE else W, 700)
    s = Sign(1, 'dogs', 268, 238, 116, 40, YE); s.text('HOT DOGS', 21, 34, R, 700); s = Sign(1, 'dogmenu', 268, 280, 74, 72, W); s.text('HOT DOG  9', 13, 14, K).text('LARGE  9', 28, 14, K).text('SMOKED', 44, 14, K).text('see street', 58, 12, R)
    s = Sign(1, 'mail', 386, 238, 60, 40, '#17408f'); s.text('MAIL', 21, 30, W, 700); s = Sign(1, 'pickup', 344, 280, 50, 60, W); s.text('PICKUP', 11, 13, K, 700).text('Mon  no', 26, 11, K).text('Tue  no', 38, 11, K).text('Wed  rocket', 50, 11, R)
    s = Sign(1, 'meter', 448, 238, 60, 40, '#20302a'); s.text('EXPIRED', 21, 22, '#e8503a', 700); s = Sign(1, 'vacant', 396, 280, 60, 26, GR); s.text('VACANT', 13.5, 18, W, 700)
    s = Sign(1, 'banner', 0, 392, 512, 72, W); s.box(0, 0, 512, 72, R).box(0, 5, 512, 62, W); s.text('SORRY IN ADVANCE', 37, 60, R, 700, fit=440)
    s = Sign(1, 'blimp', 0, 466, 256, 46, '#16356b'); s.text('YOUR AD HERE', 24, 42, W, 700, fit=236); s = Sign(1, 'briefly', 258, 466, 92, 46, '#16356b'); s.text('(briefly)', 23, 26, YE)
    s = Sign(1, 'parcel', 352, 466, 60, 46, '#b98a55'); s.box(8, 8, 44, 30, W); s.text('FRAGILE', 15, 12, R, 700).text('ish', 27, 11, K); s = Sign(1, 'balloon', 414, 466, 98, 46, W); s.text('WEATHER BALLOON', 14, 13, K, 700).text('it really is', 31, 12, K)
    s = Sign(1, 'scooter', 396, 308, 60, 30, '#111214'); s.text('LAST RIDE 0:00', 15, 14, '#9cf04a', fit=54); s = Sign(1, 'taxi', 458, 280, 50, 56, YE); s.text('P', 28, 46, K, 700)
    s = Sign(1, 'screen', 426, 0, 86, 236, '#0d1420'); s.text('CITY', 26, 26, W, 700).text('INFORMATION', 46, 15, W, 700); s.box(12, 64, 62, 1, W); s.text('Today', 82, 15, '#8fd0ff').text('Clear skies,', 100, 14, W).text('one exception', 116, 14, W); s.disc(43, 156, 17, YE).poly([(36, 196), (43, 176), (50, 196)], O); s.text('Please look up', 216, 13, '#8fd0ff')
    out = []; [im[p].paste(c, (x * Z, y * Z)) for p, x, y, c in _signs]
    for i, m in enumerate(im):
        a = unsrgb(np.asarray(m.resize((N, N), Image.LANCZOS), np.float32) / 255); g = spec(81 + i, 1.6, 2, 160); a = a * (1 + .035 * g[..., None]); out.append(np.clip(a * .92 + .004, 0, 1))
    return out
def layers():
    p = pages(); f = dict(paint=paint, worn=worn, metal=metal, conc=conc, wood=wood, barkA=barkA, barkB=barkB, palm=palm); return [f[n]() for n in LAYERS[:8]] + p
if __name__ == '__main__':
    import sys, time
    t = time.time(); L = layers(); S = np.concatenate([np.concatenate(L[i:i + 5], 1) for i in (0, 5)]); Image.fromarray((srgb(S) * 255).astype(np.uint8)).save(sys.argv[1]); print('%.1fs' % (time.time() - t), [tuple(np.round(x.mean((0, 1)), 2)) for x in L])
