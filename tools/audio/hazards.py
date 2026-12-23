"""What things are made of and what sets them off: materials, cars into cars, falling glass, fuel, TNT, the power station, and flying faster than your own noise."""
from dsp import *
from sfx import SFX, sfx, shard, bell


def whole(f):
    """Stretch a pitch curve by a hair so that a loop closes on a whole number of cycles."""
    c = np.sum(f) / SR; return f * max(1, round(c)) / c


def flutter(n, seed, a, b, depth, lo=0.05): return np.clip(1 + depth * noise(n, seed, curve((a * 0.5, -20), (a, 0), (b, 0), (b * 2, -24))), lo, 3)
def takes(name, fn, seeds, **k):
    for i, s in enumerate(seeds): SFX[f'{name}{i + 1}'] = dict(fn=(lambda s=s: fn(s)), loop=False, stereo=False, **{'db': 0, 'pack': None, **k})


# ───────────────────────────── faster than sound ─────────────────────────────
@sfx('scream', loop=True, pack='fx')
def scream():
    """The engine past Mach 2: the bass has been left behind, what remains is torn air and tones that cannot agree."""
    n = secs(2.3); air = noise(n, 1201, curve((250, -34), (800, -7), (1500, 0), (3200, -4), (8000, -11), (14000, -22))) * flutter(n, 1202, 45, 140, 0.75)
    tone = sum(g * np.sin(TAU * np.cumsum(whole(f * (1 + 0.011 * noise(n, 1203 + i, curve((1, 0), (8, 0), (30, -9), (90, -30)))))) / SR) for i, (f, g) in enumerate([(871, 1), (1187, 0.8), (1742, 0.5), (2391, 0.3), (3610, 0.12)]))
    def pop(r): k = secs(r.uniform(0.003, 0.008)); return np.exp(-tline(k) / r.uniform(0.0005, 0.0015)) * r.standard_normal(k), r.lognormal(-0.3, 0.8)
    p = circ(grains(n, 1208, 260, pop), curve((400, -24), (1200, 0), (5000, -3), (12000, -14))); return np.tanh((air * 0.62 + 0.3 * tone * flutter(n, 1209, 2, 7, 0.4, 0.3) + 0.45 * p / p.std()) * 0.5)


@sfx('tear', loop=True)
def tear():
    """Air that does not get out of the way in time. Ripping canvas, a kilometre of it."""
    n = secs(2.1); body = noise(n, 1211, curve((90, -20), (260, -2), (700, 0), (1900, -5), (5000, -14), (11000, -30)))
    rip = np.exp(np.clip(1.05 * noise(n, 1212, curve((13, -24), (27, 0), (66, 0), (130, -24))), -3, 2.1)); return np.tanh(body * rip * flutter(n, 1213, 1, 4, 0.45, 0.25) * 0.36)


def shock(n, seed, width, drive=8):
    """The two edges of an N-wave: ba-BOOM. The length of the vehicle is the length of the gap."""
    x = np.zeros(n); add(x, crack(n, seed, 0.008, drive), 0, 0.9); add(x, crack(n, seed + 1, 0.011, drive), width, 1.0); k = secs(width); x[:k] += 0.5 * np.linspace(1, -1, k); return x


@sfx('mach', stereo=True, db=1)
def mach():
    n = secs(2.3); at = 0.05; k = secs(at); core = np.zeros(n); add(core, shock(n, 1221, 0.085) + 1.05 * boom(n, 1223, 8000, 150, 0.2, 0.34, 5, 0.4) + 0.75 * sub(n, 120, 33, 0.2, 0.42, 2.6), at); add(core, boom(secs(1.2), 1224, 5200, 120, 0.2, 0.3, 4, 0.4), at + 0.085, 0.8); out = []
    for c in range(2):
        w = noise(n, 1225 + c, curve((60, -8), (300, 0), (2500, -3), (9000, -12))) * flutter(n, 1227 + c, 24, 70, 0.7); w = svf(w, expseg(n, [(0, 900), (0.12, 9500), (0.7, 3200), (2.3, 380)]), 0.8) * expseg(n, [(0, 0.03), (0.12, 1), (0.6, 0.4), (2.3, 0.004)])
        x = np.tanh(core * 0.95 + 0.55 * np.roll(w, c * 40)); add(x, noise(k, 1229 + c) * np.linspace(0, 1, k) ** 3, 0, 0.5); out.append(x)
    return fade(np.array(out), 0, 0.3)


@sfx('sonic', db=1)
def sonic():
    """The same thing heard from the street: the bang arrives after the rocket has gone, then every window in the canyon."""
    n = secs(1.9); x = 0.9 * lp(shock(n, 1231, 0.1), 5200, 2) + 0.95 * boom(n, 1233, 3800, 130, 0.14, 0.24, 4) + 0.6 * sub(n, 95, 36, 0.14, 0.3, 2.4)
    w = grains(n, 1234, 60, lambda r: (grit(np.exp(r.uniform(np.log(420), np.log(1900))), r.uniform(0.01, 0.03), r), r.lognormal(-0.8, 0.7)), False, lambda s: min(1, s / 0.1) * np.exp(-s / 0.4)); return fade(np.tanh(echoes(x + 0.4 * norm(w), [(0.13, 0.32, 2000), (0.27, 0.24, 1200), (0.46, 0.15, 700)])), 0, 0.2)


@sfx('fall', loop=True, db=-1)
def fall():
    """Something the size of a bus on fire, on its way down. The game bends the pitch."""
    n = secs(1.9); burn = noise(n, 1241, curve((60, -14), (180, 0), (700, -3), (2400, -10), (9000, -26))) * flutter(n, 1242, 9, 26, 0.7) ** 1.3
    howl = noise(n, 1243); howl = circ(howl, lambda f: sum(g * np.exp(-(np.log2(f / c) ** 2) / 0.0016) for c, g in [(612, 1), (918, 0.75), (1405, 0.5), (2140, 0.3)])); howl /= howl.std()
    snap = grains(n, 1244, 34, lambda r: (grit(np.exp(r.uniform(np.log(900), np.log(5000))), r.uniform(0.0015, 0.006), r), r.lognormal(-0.9, 0.9))); return np.tanh((burn * 0.5 + howl * 0.42 * flutter(n, 1245, 3, 9, 0.35, 0.3) + 0.22 * snap / snap.std()) * 0.85)


# ───────────────────────────── materials ─────────────────────────────
def crumbs(n, seed, rate, lo, hi, tau, fall_, lift=0.0): return norm(grains(n, seed, rate, lambda q: (grit(np.exp(q.uniform(np.log(lo), np.log(hi))), q.uniform(*tau), q), q.lognormal(-0.6, 0.8)), False, lambda s: (min(1, s / lift) if lift else 1) * np.exp(-s / fall_)))


def slosh(seed):
    """A tank that is not empty: hollow drum, then the contents changing their mind."""
    n = secs(1.0); r = rng(seed); e = r.standard_normal(n) * exp_env(n, 0.004); f = r.uniform(88, 118) * np.array([1, 1.51, 2.2, 3.1, 4.4, 6.3]); drum = norm(modes(e, f, [0.13, 0.1, 0.08, 0.055, 0.035, 0.02], [1, 0.9, 0.7, 0.55, 0.4, 0.25], bend=1 + 0.05 * np.sin(TAU * 5.5 * tline(n)) * np.clip(tline(n) * 6, 0, 1)))
    liquid = svf(noise(n, seed + 1), 340 + 260 * np.sin(TAU * r.uniform(3.2, 4.4) * tline(n) - 1.2), 4, 'bp') * seg(n, [(0, 0), (0.09, 1), (0.4, 0.5), (1, 0)]); return np.tanh(drum * 1.1 + 0.55 * norm(liquid) + 0.4 * sub(n, 120, 55, 0.03, 0.08, 2))


def drop(q): k = secs(q.uniform(0.03, 0.08)); f = q.uniform(210, 950); return np.sin(TAU * np.cumsum(f * np.linspace(1, q.uniform(1.3, 2.4), k)) / SR) * exp_env(k, 0.016), q.lognormal(-0.7, 0.7)


@sfx('gush', db=-3)
def gush():
    """Forty thousand litres looking for a spark."""
    n = secs(1.5); return np.tanh(0.8 * norm(grains(n, 1301, 150, drop, False, lambda s: min(1, s / 0.1) * np.exp(-max(0, s - 0.5) / 0.4))) + 0.4 * svf(noise(n, 1302), expseg(n, [(0, 300), (0.2, 1500), (1.5, 500)]), 0.8) * seg(n, [(0, 0), (0.12, 1), (0.6, 0.6), (1.5, 0)]))


@sfx('dough', db=-3)
def dough(): n = secs(0.42); return np.tanh(0.9 * sub(n, 140, 62, 0.03, 0.07, 1.6) + 0.6 * svf(noise(n, 1311), expseg(n, [(0, 900), (0.05, 260), (0.16, 620), (0.42, 180)]), 2.5) * seg(n, [(0, 1), (0.08, 0.35), (0.15, 0.7), (0.42, 0)]))


takes('slosh', slosh, (1411, 1423), db=-2)


# ───────────────────────────── things that go off ─────────────────────────────
def whoomph(seed):
    """Vapour finding a spark. No crack at all: the air leaves, then comes back as fire."""
    n = secs(1.9); r = rng(seed); a = r.uniform(0.11, 0.15); e = expseg(n, [(0, 0.008), (a, 1), (0.34, 0.6), (0.9, 0.22), (1.9, 0.004)]); z = r.uniform(0.85, 1.15)
    x = svf(noise(n, seed, curve((25, -6), (70, 0), (500, -3), (3000, -12))), z * expseg(n, [(0, 90), (a, 2100), (0.45, 620), (1.9, 170)]), 0.95) * e * flutter(n, seed + 1, 8, 17, 0.55, 0.1)
    low = np.tanh(1.8 * np.sin(TAU * np.cumsum(z * expseg(n, [(0, 28), (a, 74), (0.5, 46), (1.9, 36)])) / SR)) * expseg(n, [(0, 0.006), (a, 1), (0.45, 0.3), (1.9, 0.002)]); return fade(np.tanh(1.25 * x + 0.8 * low + 0.22 * crumbs(n, seed + 2, 45, 900, 4600, (0.0015, 0.006), 0.7, 0.3)), 0, 0.2)


def tnt(seed):
    """High explosive has no body and no manners: one hard edge, over before you blink."""
    n = secs(0.6); r = rng(seed); z = r.uniform(0.85, 1.2); x = 1.1 * crack(n, seed, 0.0024, 10) + 0.85 * boom(n, seed + 1, 9500 * z, 420 * z, 0.035, 0.055, 6, 0.2) + 0.6 * sub(n, 230 * z, 66 * z, 0.018, 0.045, 3); add(x, crack(secs(0.2), seed + 2, 0.003, 7), r.uniform(0.026, 0.044), 0.55)
    return fade(np.tanh(echoes(x, [(r.uniform(0.08, 0.11), 0.3, 3200), (r.uniform(0.15, 0.2), 0.2, 1900), (r.uniform(0.27, 0.34), 0.12, 1100)])), 0, 0.1)


takes('whoomph', whoomph, (1701, 1717)); takes('tnt', tnt, (1731, 1742, 1753, 1764), db=1, pack='fx')


@sfx('siren', loop=True, db=-1)
def siren():
    """The horn on the roof of the power station. Winds up, hangs there, lets go. Two of them, slightly out of agreement."""
    n = secs(3.2); u = (tline(n) % 1.6) / 1.6; f = whole(214 + 186 * np.clip(u / 0.6, 0, 1) ** 0.65 - 186 * np.clip((u - 0.84) / 0.16, 0, 1) ** 2)
    x = np.tanh(2.4 * (osc(f, 'saw') + 0.8 * osc(whole(f * 1.0065), 'saw', 0.3) + 0.45 * osc(whole(f * 1.4983), 'square', 0.6))); x = lap(x, lambda y: bp(y, 300, 2900, 1) + 0.8 * bp(y, 620, 1250, 2)); out = x.copy()
    for d, g, c in [(0.21, 0.4, 1500), (0.43, 0.26, 900), (0.71, 0.16, 600)]: out += np.roll(lap(x, lambda y: lp(y, c, 1)), secs(d)) * g
    return np.tanh(out / out.std() * 0.5)


@sfx('chime', db=-1, pack='fx')
def chime():
    """Attention please. Three notes from a ceiling speaker that has never had to raise its voice."""
    n = secs(2.1); x = np.zeros(n)
    for i, (f, g) in enumerate([(880, 0.9), (740, 0.85), (587.3, 1)]): k = secs(1.6); t = tline(k); add(x, (np.sin(TAU * f * t) + 0.16 * np.sin(TAU * 2.003 * f * t) * np.exp(-t / 0.3) + 0.07 * np.sin(TAU * 3.01 * f * t) * np.exp(-t / 0.12)) * np.exp(-t / 0.5) * (1 - np.exp(-t / 0.006)), 0.06 + i * 0.38, g)
    x += 0.012 * bp(rng(1801).standard_normal(n), 900, 3800) * seg(n, [(0, 0), (0.02, 1), (1.5, 0.8), (2.1, 0)]); return fade(bp(echoes(x, [(0.11, 0.24, 2600), (0.19, 0.16, 1900), (0.33, 0.12, 1400)]), 300, 5200, 1), 0, 0.3)


@sfx('reactor', stereo=True, db=3)
def reactor():
    """The loudest thing in the game. One breath in, then four walls of air, each lower than the last, and the sky coming down for a while."""
    n = secs(5.0); at = 0.09; k = secs(at); core = np.zeros(n); add(core, crack(n, 1811, 0.022, 10), at); add(core, crack(n, 1812, 0.016, 8), at + 0.034, 0.9); add(core, sub(n, 125, 25, 0.6, 1.3, 3.4), at, 0.8)
    for i, (d, g, f0, f1, sw, tau) in enumerate([(0.01, 1.15, 9000, 150, 0.7, 0.85), (0.38, 0.95, 6500, 120, 0.6, 0.7), (0.86, 0.8, 4200, 95, 0.6, 0.8), (1.55, 0.55, 2400, 80, 0.8, 1.0)]): add(core, boom(secs(3.6), 1820 + i * 3, f0, f1, sw, tau, 6, 0.45), at + d, g)
    out = []
    for c in range(2):
        sky = noise(n, 1841 + c, curve((60, -6), (240, 0), (1400, -3), (6000, -12), (12000, -24))) * np.exp(np.clip(0.8 * noise(n, 1843 + c, curve((10, -20), (22, 0), (60, 0), (110, -24))), -2, 1.6)); sky = svf(sky, expseg(n, [(0, 9000), (0.8, 5000), (5.0, 240)]), 0.7) * expseg(n, [(0, 0.001), (at, 0.05), (at + 0.05, 1), (1.2, 0.55), (5.6, 0.004)])
        low = noise(n, 1845 + c, curve((20, -8), (44, 0), (110, -1), (300, -10), (1200, -28))) * flutter(n, 1847 + c, 3, 11, 0.6, 0.15) * expseg(n, [(0, 0.001), (at, 0.01), (0.7, 1), (2.4, 0.6), (5.0, 0.004)])
        x = np.tanh(core * 1.25 + 0.42 * sky + 0.4 * low + 0.5 * crumbs(n, 1849 + c, 120, 160, 1900, (0.006, 0.022), 1.3, 0.8)); add(x, svf(noise(k, 1851 + c), 2400, 0.9) * np.linspace(0, 1, k) ** 3, 0, 0.35); out.append(x)
    return fade(np.array(out), 0, 0.5)


@sfx('quake', db=1)
def quake():
    """The ground, moving."""
    n = secs(2.9); e = expseg(n, [(0, 0.02), (0.4, 1), (1.3, 0.8), (2.9, 0.008)]); low = noise(n, 1861, curve((16, -8), (30, 0), (64, 0), (120, -9), (400, -30))); low = np.tanh(low * 1.8 * flutter(n, 1862, 3, 8, 0.6, 0.15))
    grind = circ(low ** 3, curve((60, -10), (130, 0), (320, -6), (900, -24))); w = crumbs(n, 1863, 46, 260, 1500, (0.008, 0.03), 1.6, 0.5); return fade(np.tanh((0.75 * low + 0.6 * grind / grind.std() * 0.5 + 0.32 * w) * e), 0.01, 0.4)


@sfx('huff', db=-1)
def huff():
    """Something very large in the woods, sniffing once and breathing out through its nose. It had plans."""
    n = secs(1.3); r = rng(1865); t = tline(n); e = expseg(n, [(0, 0.004), (0.09, 0.5), (0.2, 0.006), (0.3, 0.02), (0.4, 1), (0.62, 0.75), (1.3, 0.004)]); f = np.interp(t, [0, 0.25, 0.42, 0.7, 1.3], [96, 90, 88, 72, 50]) * (1 + 0.03 * noise(n, 1866, curve((4, -10), (14, 0), (30, -10))))
    v = osc(f, 'saw') * (0.6 + 0.4 * np.sin(np.pi * np.cumsum(f) / SR)) * np.where(t > 0.24, 1, 0.12); air = r.standard_normal(n); w = np.interp(t, [0, 0.25, 0.45, 1.3], [1.35, 1.2, 1, 0.8])
    return fade(np.tanh(sum(g * (svf(v, q * w, k, 'bp') * 1.5 + svf(air, q * w, k * 0.6, 'bp') * a) for q, k, g, a in ((270, 4, 1, 0.25), (560, 5, 0.75, 0.4), (1250, 5, 0.3, 0.7), (2300, 4, 0.12, 0.9))) * e * 2.4), 0.004, 0.2)


@sfx('bong', db=1)
def bong():
    """A rocket against a grain silo that is, on closer inspection, not a grain silo."""
    n = secs(2.0); e = rng(1871).standard_normal(n) * exp_env(n, 0.003); f = 61 * np.array([1, 2.0, 2.41, 3.02, 4.14, 5.43, 6.8, 9.2, 12.1]); x = norm(modes(e, f, [1.1, 0.95, 0.8, 0.62, 0.45, 0.3, 0.2, 0.12, 0.07], [0.8, 1, 0.9, 0.8, 0.65, 0.5, 0.35, 0.25, 0.2]))
    return fade(np.tanh((x * (1 + 0.15 * np.sin(TAU * 3.1 * tline(n))) + 0.5 * sub(n, 120, 48, 0.04, 0.12, 2.4) + 0.35 * lp(e, 5000)) * 1.3), 0, 0.3)


@sfx('hatch', db=0)
def hatch():
    """Ninety tonnes of lid."""
    n = secs(2.0); r = rng(1881); x = np.zeros(n); k = secs(0.6)
    for t, g in ((0.0, 0.8), (0.16, 0.6), (1.62, 1.0)): e = r.standard_normal(k) * exp_env(k, 0.003); add(x, norm(modes(e, 82 * np.array([1, 1.7, 2.6, 4.1, 6.3, 9.7]), [0.12, 0.1, 0.07, 0.05, 0.03, 0.02])) + 0.7 * sub(k, 130, 48, 0.04, 0.1, 2.4), t, g)
    f = expseg(n, [(0, 60), (0.3, 105), (1.5, 168), (2.0, 90)]); whine = svf(osc(f, 'saw') + 0.7 * osc(f * 2.02, 'square'), 1300, 1.2) * seg(n, [(0, 0), (0.22, 0), (0.4, 0.8), (1.5, 1), (1.63, 0), (2, 0)])
    drag = noise(n, 1882, curve((60, -10), (200, 0), (900, -4), (4000, -18))) * flutter(n, 1883, 14, 40, 0.8) * seg(n, [(0, 0), (0.3, 0), (0.5, 1), (1.55, 0.8), (1.64, 0), (2, 0)]); return fade(np.tanh(x * 1.1 + 0.3 * whine + 0.33 * drag), 0, 0.1)


@sfx('offline', db=-3)
def offline():
    """A system reporting that it will not be reporting."""
    n = secs(0.85); x = np.zeros(n); k = secs(0.05); add(x, norm(modes(rng(1891).standard_normal(k) * exp_env(k, 0.0008), [1310, 2470, 3900], 0.006)), 0, 0.5)
    for t, f, d in ((0.03, 466.2, 0.16), (0.23, 311.1, 0.55)): m = secs(d); add(x, svf(osc(np.full(m, f) * (1 - 0.06 * np.clip(tline(m) / d - 0.4, 0, 1)), 'square') + osc(np.full(m, f * 0.501), 'square'), 1250, 1.4) * seg(m, [(0, 0), (0.008, 1), (d * 0.6, 0.6), (d, 0)]), t, 0.42)
    return x


@sfx('roll', loop=True, db=0)
def roll():
    """Eighty metres of space station, on its rim, downtown."""
    n = secs(2.2); e = np.zeros(n); r = rng(1901)
    for i in range(6): k = secs(0.5); addc(e, r.standard_normal(k) * exp_env(k, 0.004), secs(i * 2.2 / 6 + r.uniform(-0.02, 0.02)), r.uniform(0.6, 1))
    f = 66 * np.array([1, 1.9, 2.8, 4.2, 6.1, 8.9]); clunk = lap(e, lambda y: modes(y, f, [0.16, 0.13, 0.1, 0.07, 0.05, 0.03])); low = noise(n, 1902, curve((20, -8), (45, 0), (120, -3), (500, -18), (2000, -40)))
    groan = whole(88 * (1 + 0.14 * np.sin(TAU * tline(n) / 2.2) + 0.03 * noise(n, 1903, curve((2, 0), (9, 0), (20, -20))))); groan = lap(np.tanh(2 * osc(groan, 'saw')), lambda y: bp(y, 180, 900, 1)); return np.tanh((0.55 * clunk / clunk.std() + 0.5 * low + 0.22 * groan) * 0.62)
