"""Leaf clusters for the cut-out atlas: every leaf is a little folded shape on a twig, drawn from the front. Albedo only; what is baked in is the shade leaves give each other.
Atlas 2048 x 1024: the left half is 4 x 4 cells of 256 (CELL), the right half the impostors, 512 x 256 per species (see trees.py)."""
import math
import numpy as np
from raster import draw, bleed
from geo import lin

S = 256
CELL = dict(planeA=(0, 0), planeB=(1, 0), limeA=(2, 0), limeB=(3, 0), blossom=(0, 1), small=(1, 1), firA=(2, 1), firB=(3, 1), fan=(0, 2), dead=(1, 2), date=(2, 2), bits=(0, 3), mesh=(1, 3), water=(2, 3), fur=(3, 3))   # date is two cells wide
def place(name): x, y = CELL[name]; return x * S, y * S, (2 if name == 'date' else 1) * S, S

def outline(kind, n=44):
    """Leaf outlines as (angle -> radius) around a centre, stem down, length about 1."""
    a = np.linspace(0, 2 * np.pi, n, endpoint=False)              # 0 = tip (up)
    d = lambda c, w: np.exp(-((np.angle(np.exp(1j * (a - c)))) / w) ** 2)
    if kind == 'plane': r = .20 + .34 * d(0, .30) + .30 * (d(1.0, .27) + d(-1.0, .27)) + .20 * (d(2.05, .26) + d(-2.05, .26)) + .025 * np.sin(a * 22)
    elif kind == 'maple': r = .15 + .38 * d(0, .22) + .33 * (d(.95, .20) + d(-.95, .20)) + .20 * (d(1.95, .20) + d(-1.95, .20)) + .03 * np.sin(a * 22)
    elif kind == 'lime': r = .40 + .13 * d(0, .28) - .10 * d(np.pi, .30) + .03 * np.cos(2 * a) + .012 * np.sin(a * 22)
    else: r = .17 / np.sqrt((np.cos(a) * .34) ** 2 + np.sin(a) ** 2 + 1e-3); r = np.minimum(r, .5)
    return a, r
def leaf(kind, at, size, turn, tilt, roll, col, z, rnd, fold=.25, curl=.35):
    """One leaf as a fan of triangles: x right, y down (pixels), z to the eye."""
    a, r = outline(kind); n = len(a); x = r * np.sin(a); y = -r * np.cos(a) - .10; h = -fold * np.abs(x) - curl * (y * y) * .5
    ct, st = math.cos(tilt), math.sin(tilt); cr, sr = math.cos(roll), math.sin(roll); y2, z2 = y * ct - h * st, y * st + h * ct; x3, z3 = x * cr + z2 * sr, -x * sr + z2 * cr; c, s = math.cos(turn), math.sin(turn); X, Y = x3 * c - y2 * s, x3 * s + y2 * c
    P = np.stack([X, Y, z3], 1) * size + [at[0], at[1], z]; O = np.array([at[0], at[1], z + .03 * size]); F = np.stack([np.repeat(O[None], n, 0), P, np.roll(P, -1, 0)], 1); lit = np.clip(.78 + .34 * (cr * ct) - .22 * st + .12 * sr, .55, 1.25)
    vein = .86 + .30 * np.clip(np.cos(a * (1 if kind in ('lime', 'oval') else 5)), 0, 1); base = np.array(col) * lit; C = np.stack([np.repeat((base * 1.18)[None], n, 0), base * vein[:, None], base * np.roll(vein, -1)[:, None]], 1); return F, C
def stick(a, b, ra, rb, col, z):
    a, b = np.array(a, float), np.array(b, float); d = (b - a) / max(np.linalg.norm(b - a), 1e-6); s = np.array([-d[1], d[0]]); q = [np.array([*(a + s * ra), z]), np.array([*(b + s * rb), z]), np.array([*(b - s * rb), z]), np.array([*(a - s * ra), z])]
    return np.array([[q[0], q[1], q[2]], [q[0], q[2], q[3]]]), np.tile(np.array(col, float), (2, 3, 1))
def finish(tris, size=(S, S), ss=4): P = np.concatenate([t[0] for t in tris]); C = np.concatenate([t[1] for t in tris]); return bleed(draw(P, C, size, ss).astype(np.float32))

def twigs(rnd, spread=.62, sides=6):
    """A main twig from the foot of the cell to its top with side twigs: [(points)]."""
    c = S / 2; main = [(c + rnd.normal() * 5 * (1 - t) * 0 + math.sin(t * 3 + rnd.random()) * 9 * t, S * (.99 - .80 * t)) for t in np.linspace(0, 1, 7)]; out = [main]
    for i in range(sides):
        t = .14 + .68 * i / max(sides - 1, 1); k = t * 6; j = min(int(k), 5); f = k - j; b = np.array(main[j]) * (1 - f) + np.array(main[j + 1]) * f; s = 1 if i % 2 else -1; an = s * rnd.uniform(.75, 1.25); L = S * spread * (.66 - .30 * abs(t - .4)) * rnd.uniform(.8, 1.05); out.append([tuple(b + np.array([math.sin(an * (1 + .15 * q)), -math.cos(an * (1 + .15 * q))]) * L * q) for q in np.linspace(0, 1, 5)])
    return out
def broad(kind, seed, size, count, greens, dead=0., sides=6):
    rnd = np.random.default_rng(seed); T = twigs(rnd, sides=sides); tris = []; bark = np.array(lin('#4d4334')) * .8
    for i, t in enumerate(T):
        for a, b in zip(t, t[1:]): w = 2.0 if i == 0 else 1.2; tris.append(stick(a, b, w, w * .8, bark, -60))
    G = np.array([lin(g) for g in greens])
    for i in range(count):
        t = T[rnd.integers(len(T))] if rnd.random() > .25 else T[0]; q = rnd.uniform(.12, 1.) * (len(t) - 1); j = min(int(q), len(t) - 2); p = np.array(t[j]) * (1 - (q - j)) + np.array(t[j + 1]) * (q - j); d = np.array(t[j + 1]) - np.array(t[j]); an = math.atan2(d[0], -d[1]) + rnd.choice([-1, 1]) * rnd.uniform(.3, 1.35); sz = size * rnd.uniform(.72, 1.18); p = p + np.array([math.sin(an), -math.cos(an)]) * sz * .45
        if not (sz * .42 < p[0] < S - sz * .42 and sz * .42 < p[1] < S - sz * .30): continue
        z = rnd.uniform(-40, 40); k = rnd.random() * (len(G) - 1); m = min(int(k), len(G) - 2); col = (G[m] * (1 - k + m) + G[m + 1] * (k - m)) * rnd.uniform(.80, 1.22) * (.62 + .38 * (z + 40) / 80)
        if rnd.random() < dead: col = np.array(lin('#8a6a24')) * rnd.uniform(.7, 1.1)
        tris.append(leaf(kind, p, sz, an + rnd.normal() * .25, rnd.normal() * .55 + .15, rnd.normal() * .5, col, z, rnd))
    return finish(tris)
def blossom(seed):
    """Cherry in full bloom: balls of five-petalled flowers along the twigs, a few red-brown young leaves."""
    rnd = np.random.default_rng(seed); T = twigs(rnd, sides=7); tris = []; bark = np.array(lin('#3b2a26'))
    for i, t in enumerate(T):
        for a, b in zip(t, t[1:]): tris.append(stick(a, b, 2.0 if i == 0 else 1.2, 1.1, bark, -60))
    pale, pink, deep = [np.array(lin(c)) * .92 for c in ('#f6dfe2', '#eebfca', '#d987a0')]
    for i in range(330):
        t = T[rnd.integers(len(T))]; q = rnd.uniform(.05, 1.) * (len(t) - 1); j = min(int(q), len(t) - 2); p = np.array(t[j]) * (1 - (q - j)) + np.array(t[j + 1]) * (q - j) + rnd.normal(size=2) * 13; R = rnd.uniform(6.5, 9.5); z = rnd.uniform(-40, 40); f = (.66 + .34 * (z + 40) / 80) * rnd.uniform(.88, 1.06); c = (pale if rnd.random() < .6 else pink) * f; tu = rnd.random() * 6.3; sq = rnd.uniform(.55, 1)
        if not (R < p[0] < S - R and R < p[1] < S - R): continue
        for k in range(5):
            a = tu + k * 1.2566; ring = [(0, 0)] + [(R * math.cos(a + d) * m, R * math.sin(a + d) * m * sq) for d, m in ((-.55, .62), (-.32, .98), (0, .88), (.32, .98), (.55, .62))]; Q = [np.array([p[0] + x, p[1] + y, z]) for x, y in ring]; F = np.array([[Q[0], Q[m], Q[m + 1]] for m in range(1, 5)]); tris.append((F, np.stack([np.tile(deep * f, (4, 1)), np.tile(c, (4, 1)), np.tile(c, (4, 1))], 1)))
    for i in range(16):
        t = T[rnd.integers(len(T))]; p = np.array(t[-1]) + rnd.normal(size=2) * 10
        if 12 < p[0] < S - 12 and 12 < p[1] < S - 12: tris.append(leaf('oval', p, 20, rnd.uniform(-1.5, 1.5), 0, 0, np.array(lin('#7a5a2c')), 45, rnd))
    return finish(tris)
def fir(seed):
    """A conifer spray seen from above: fingers of needles with air between them, no two of a length, the growth of this year lighter at the tips."""
    rnd = np.random.default_rng(seed); tris = []; c = S / 2; bark = np.array(lin('#4a3626')); g0, g1, g2 = [np.array(lin(q)) for q in ('#20351d', '#47672f', '#7d9a50')]
    def finger(a, b, L, z, young):
        a, b = np.array(a, float), np.array(b, float); d = b - a; l = max(np.linalg.norm(d), 1e-6); d /= l; s = np.array([-d[1], d[0]]); tris.append(stick(a, b, 1.25, .6, bark, z - 4)); hue = rnd.uniform(.82, 1.18)
        for q in np.arange(1.5, l + 1.2, 1.75):
            t = min(q / l, 1.); lean = .62 + .9 * t ** 3
            for sd in (1, -1):
                p = a + d * q; e = p + (s * sd + d * lean) / math.hypot(1, lean) * L * (1 - .30 * t) * rnd.uniform(.78, 1.12); k = rnd.random() ** 1.4; col = (g0 + (g1 - g0) * k) * hue; col = col + (g2 - col) * young * max(0., (t - .45) / .55) ** 1.5 * rnd.uniform(.6, 1.)
                tris.append(stick(p, e, 1.05, .4, col * (1.06 if sd > 0 else .88), z + rnd.uniform(-2, 2)))
    top = S * .045; foot = S * .985; tris.append(stick((c, foot), (c, top + 40), 2.6, 1.0, bark, 18)); finger((c, foot - 58), (c, top), 8.5, 22, .9); n = 11
    for i in range(n):
        for s in (1, -1):
            t = (i + (.5 if s > 0 else 0.) + rnd.uniform(-.12, .12)) / n; y = foot - 8 - (foot - top - 30) * max(t, 0); L = S * (.45 * (1 - max(t, 0)) ** .72 + .05) * (rnd.uniform(.94, 1.06) if i % 3 != 1 else rnd.uniform(.58, .80)); an = rnd.uniform(.82, 1.0) - .16 * t; z = rnd.uniform(-14, 14)
            way = np.array([s * math.sin(an), -math.cos(an)]); e = np.array([c, y]) + way * L; e[0] = np.clip(e[0], 9, S - 9); finger((c, y), e, 7.6, z, 1.)
            m = int(L / 25)
            for q in range(m):
                u = (q + .62) / (m + .45); b = np.array([c, y]) * (1 - u) + e * u
                for sd in ((1, -1) if q % 2 else (-1, 1))[:1 if u > .8 else 2]:
                    a2 = an + sd * rnd.uniform(.62, .86); w2 = np.array([s * math.sin(a2), -math.cos(a2)]); f = b + w2 * L * (.34 * (1 - u) + .06) * rnd.uniform(.75, 1.1); f = np.clip(f, 8, S - 8); finger(b, f, 6.6, z - 3, .9)
    return finish(tris)
def fan(seed, dead=False):
    """Fan palm: some 40 folded segments from the end of a stalk, tips split and hanging."""
    rnd = np.random.default_rng(seed); tris = []; o = np.array([S / 2, S * (.66 if not dead else .30)]); n = 42; g = [np.array(lin(c)) for c in (('#6d5a3a', '#8f7850', '#54452e') if dead else ('#3f5a24', '#5f7d33', '#2f4720'))]
    if not dead: tris.append(stick((S / 2, S * .995), o, 3.2, 2.4, np.array(lin('#7d8a45')), -5))
    for i in range(n):
        a = math.radians(-152 + 304 * i / (n - 1)) if not dead else math.pi + math.radians(-46 + 92 * i / (n - 1)) + rnd.normal() * .05; L = S * (.475 if not dead else .62) * (1 - .18 * abs(i / (n - 1) - .5) * 2) * rnd.uniform(.93, 1.02); d = np.array([math.sin(a), -math.cos(a)]); s = np.array([-d[1], d[0]]); w = L * .075; col = g[0 if i % 2 else 1] * rnd.uniform(.82, 1.15); m = o + d * L * .62; sag = np.array([0, 1.]) * L * .05 * rnd.uniform(.3, 1.6); e = np.clip(o + d * L + sag, 3, S - 3)
        for sd in (1, -1): c = col * (1.12 if sd > 0 else .74); z = i % 3; A, B, C_, D = [np.array([*q, z]) for q in (o, m + s * w * sd, e + s * w * .10 * sd, m)]; tris.append((np.array([[A, B, D], [D, B, C_]]), np.tile(c, (2, 3, 1))))
    return finish(tris)
def date(seed):
    """Feather frond of a date palm, stalk along the cell (512 x 256), base on the left."""
    rnd = np.random.default_rng(seed); tris = []; W = 2 * S; m = S / 2; rib = np.array(lin('#9a9a55')); g0, g1 = np.array(lin('#33502a')), np.array(lin('#5f7f3e')); tris.append(stick((2, m), (W * .985, m), 4.2, .8, rib, 20))
    for i in range(108):
        t = i / 107; x = W * (.035 + .945 * t); L = S * .47 * min(1, .25 + t * 5.5) * (1 - .62 * max(0, t - .45) / .55) * rnd.uniform(.9, 1.04)
        for s in (1, -1):
            an = math.radians(62 - 38 * t) + rnd.normal() * .06; e = np.array([min(x + math.cos(an) * L, W - 3), m + s * math.sin(an) * L]); b = np.array([x, m]); q = (b + e) / 2 + np.array([0, -s * 2.0]); d = (e - b) / max(np.linalg.norm(e - b), 1e-6); w = np.array([-d[1], d[0]]) * 3.1; col = (g0 + (g1 - g0) * rnd.random()) * rnd.uniform(.85, 1.15); z = rnd.uniform(-5, 5)
            for sd in (1, -1): A, B, C_, D = [np.array([*v, z]) for v in (b, q + w * sd, e, q)]; tris.append((np.array([[A, B, D], [D, B, C_]]), np.tile(col * (1.1 if sd * s > 0 else .78), (2, 3, 1))))
    return finish(tris, (W, S))
def bits(seed):
    """4 x 4 small things that fly: single leaves (row 0 green, row 1 autumn), papers (rows 2 and 3)."""
    from PIL import Image, ImageDraw
    rnd = np.random.default_rng(seed); out = np.zeros((S, S, 4), np.float32); q = S // 4
    for i in range(8):
        kind = ('plane', 'lime', 'oval', 'maple')[i % 4]; col = lin(('#55732c', '#6a8a35', '#4c6a2a', '#7a8c30', '#a8742a', '#8f5a24', '#b9963a', '#9c4a22')[i]); c = finish([leaf(kind, (S / 2, S / 2 + 20), S * .82, .5 * (i % 3 - 1), .1, .1, np.array(col), 0, rnd)]); c = c.reshape(q, 4, q, 4, 4).mean((1, 3)); out[(i // 4) * q:(i // 4 + 1) * q, (i % 4) * q:(i % 4 + 1) * q] = c
    for i in range(8):
        im = Image.new('RGBA', (S, S), (225, 222, 212, 0)); d = ImageDraw.Draw(im); w = (.62, .70, .50, .66)[i % 4]; x0, y0, x1, y1 = S * (.5 - w / 2), S * .08, S * (.5 + w / 2), S * .92; paper = ('#efece2', '#dedacb', '#f3eec0', '#e9e9ea', '#e6dfd0', '#d9d4c4', '#c9dce6', '#efe9dc')[i]; d.polygon([(x0 + 6, y0), (x1, y0 + 8), (x1 - 8, y1), (x0, y1 - 6)], fill=paper)
        if i in (1, 4, 5): d.rectangle([x0 + 14, y0 + 18, x1 - 14, y0 + 44], fill='#3c3a36'); d.rectangle([x0 + 14, y0 + 56, S * .5, y0 + 120], fill='#8d8a80')
        for k in range(11 if i not in (1, 4, 5) else 7): y = y1 - 20 - k * 14; d.rectangle([x0 + 18, y, x1 - 18 - rnd.integers(0, 40), y + 5], fill='#8e8b84' if i != 3 else '#6c7a94')
        if i == 7: d.rectangle([x0 + 18, y0 + 20, x0 + 70, y0 + 40], fill='#b3372a')
        from raster import unsrgb
        a = np.asarray(im, np.float32) / 255; a[..., :3] = unsrgb(a[..., :3]); a = a.reshape(q, 4, q, 4, 4).mean((1, 3)); out[(2 + i // 4) * q:(3 + i // 4) * q, (i % 4) * q:(i % 4 + 1) * q] = a
    return bleed(out)
def mesh():
    """Chain-link, half a metre of it, repeats at the edges of the cell."""
    ss = 4; n = S * ss; y, x = np.mgrid[0:n, 0:n] / n; k = 10; d = lambda t: np.abs((t * k) % 1 - .5); w = .052; over = (np.floor((x + y) * k) + np.floor((x - y) * k)) % 2 < 1; a, b = .5 - d(x + y), .5 - d(x - y); m = np.minimum(a, b) < w; shade = np.where(a < b, 1 - (a / w) ** 2 * .6, 1 - (b / w) ** 2 * .6) * np.where(over, 1, .8); f = lambda v: v.reshape(S, ss, S, ss).mean((1, 3)); al = f(m.astype(np.float32)); c = f(np.where(m, shade, 0)) / np.maximum(al, 1e-3)
    out = np.zeros((S, S, 4), np.float32); out[..., :3] = np.clip(c, .3, 1)[..., None] * np.array([.42, .44, .45]); out[..., 3] = np.clip(al * 1.35, 0, 1); return out
def water(seed):
    """Spray of a burst main: dense in the middle, threads and drops outside. Repeats from top to bottom."""
    from scipy.ndimage import gaussian_filter
    rnd = np.random.default_rng(seed); a = gaussian_filter(rnd.random((S * 2, S * 2)), (14, 2.0), mode='wrap'); b = gaussian_filter(rnd.random((S * 2, S * 2)), (3.5, 1.6), mode='wrap'); f = lambda q: (q - q.min()) / np.ptp(q); a, b = f(a), f(b); x = np.abs(np.linspace(-1, 1, S * 2))[None]; v = (a * .55 + b * .55) + .42 * (1 - x ** 1.6) - .40; al = np.clip(v * 5, 0, 1) * np.clip((1 - x) * 5, 0, 1); g = lambda q: q.reshape(S, 2, S, 2).mean((1, 3)); al = g(al); c = .55 + .4 * g(b)
    out = np.zeros((S, S, 4), np.float32); out[..., 0] = c * .93; out[..., 1] = c * .97; out[..., 2] = c; out[..., 3] = al; return out
def fur(seed):
    rnd = np.random.default_rng(seed); tris = []; g = [np.array(lin(c)) for c in ('#2e2118', '#4a3524', '#6b4f34')]
    for i in range(620):
        x = rnd.uniform(.06, .94) * S; y = rnd.uniform(0, .50) * S; L = S * rnd.uniform(.22, .48); b = rnd.normal() * .22; z = y * .1 + rnd.random() * 9; c = g[rnd.integers(3)] * rnd.uniform(.75, 1.25); p = [(x + b * L * t * t + rnd.normal() * .6, min(y + L * t, S - 2)) for t in np.linspace(0, 1, 5)]
        for j, (u, v) in enumerate(zip(p, p[1:])): tris.append(stick(u, v, 2.3 - j * .5, 2.3 - (j + 1) * .5, c * (.72 + .14 * j), z))
    return finish(tris)

GREEN = ('#3d5524', '#56722c', '#6f8a36'); DARK = ('#33491f', '#47632a', '#5f7b32')
def atlas():
    A = np.zeros((1024, 2048, 4), np.float32)
    def put(name, img): x, y, w, h = place(name); A[y:y + h, x:x + w] = img
    put('planeA', broad('plane', 1, 62, 74, GREEN, .02)); put('planeB', broad('plane', 2, 56, 84, GREEN, .03, 7)); put('limeA', broad('lime', 3, 34, 190, DARK, .01, 7)); put('limeB', broad('maple', 4, 46, 120, DARK, .02, 7)); put('blossom', blossom(5)); put('small', broad('oval', 6, 30, 260, ('#2f4a20', '#44622a', '#5d7a35'), 0., 8))
    put('firA', fir(7)); put('firB', fir(8)); put('fan', fan(9)); put('dead', fan(10, True)); put('date', date(11)); put('bits', bits(12)); put('mesh', mesh()); put('water', water(13)); put('fur', fur(14)); return A
if __name__ == '__main__':
    import sys, time; from PIL import Image; from raster import srgb
    t = time.time(); A = atlas(); a = A[:, :1024]; bg = np.array([.35, .45, .6]); c = srgb(a[..., :3] * a[..., 3:] + bg * (1 - a[..., 3:])); Image.fromarray((c * 255).astype(np.uint8)).save(sys.argv[1]); print('%.1fs' % (time.time() - t), {k: round(float(A[place(k)[1]:place(k)[1] + 256, place(k)[0]:place(k)[0] + place(k)[2], 3].mean()), 2) for k in CELL})
