"""The sound effects, synthesised from scratch. SFX[name] = dict(fn, loop, stereo, db, pack); hazards.py and space.py add theirs, bake.py packs them all."""
from dsp import *

SFX = {}


def sfx(name, db=0.0, loop=False, stereo=False, pack=None):
    def reg(fn): SFX[name] = dict(fn=fn, loop=loop, stereo=stereo, db=db, pack=pack); return fn
    return reg


# ───────────────────────────── loops ─────────────────────────────
@sfx('engine', loop=True)
def engine():
    n = secs(3.0)
    x = noise(n, 1, curve((18, -22), (50, -4), (95, 0), (220, -3), (600, -10), (2000, -19), (9000, -34)))
    # Rocket crackle: pressure waves steepen on the way to you, so the waveform leans: sudden rise, slow fall.
    lean = np.exp(np.clip(x * 0.75, -3, 2.2)); lean -= lean.mean()
    def shock(r):
        k = secs(r.uniform(0.004, 0.011)); t = tline(k); p = np.exp(-t / r.uniform(0.0007, 0.0022)) - 0.35 * np.exp(-t / 0.005)
        return p, r.lognormal(-0.2, 0.75)
    pops = circ(grains(n, 2, 210, shock), curve((120, -30), (350, -4), (1200, 0), (6000, -3), (14000, -14)))
    flutter = 1 + 0.2 * noise(n, 3, curve((1, 0), (9, 0), (14, -30))) + 0.13 * noise(n, 4, curve((15, -20), (24, 0), (44, 0), (70, -24)))
    burst = 1 + 0.5 * np.clip(noise(n, 5, curve((1, -10), (5, 0), (16, 0), (30, -20))), -1, 2)
    return np.tanh((lean / lean.std() * flutter + 0.8 * pops / pops.std() * burst) * 0.36)


@sfx('entry', loop=True)
def entry():
    n = secs(3.4)
    low = noise(n, 11, curve((20, -10), (48, 0), (110, -2), (300, -9), (900, -20), (4000, -40)))
    mid = noise(n, 12, curve((200, -24), (500, -3), (900, 0), (2000, -5), (6000, -18)))
    hiss = noise(n, 13, curve((1200, -30), (3200, -2), (5200, 0), (9000, -7), (15000, -20)))
    flap = lambda s, a, b: np.clip(1 + 0.75 * noise(n, s, curve((a * 0.5, -20), (a, 0), (b, 0), (b * 2, -24))), 0.05, 3)
    return np.tanh((low * flap(14, 5, 13) + 0.42 * mid * flap(15, 11, 27) ** 1.4 + 0.2 * hiss * flap(16, 18, 40) ** 1.6) * 0.42)


@sfx('rattle', loop=True, db=-3)
def rattle():
    n = secs(2.7); P = [([420, 963, 1571, 2210, 3480], 0.03), ([1240, 2810, 4377, 6120], 0.018), ([212, 508, 877, 1433, 2204], 0.045), ([2600, 4120, 7300], 0.012)]
    def hit(r):
        f, t = P[r.integers(4)]; k = secs(t * 6); e = r.standard_normal(k) * exp_env(k, 0.0011); return modes(e, np.array(f) * r.uniform(0.97, 1.03), t, 1 / (1 + np.arange(len(f)) * 0.5)), r.lognormal(-0.5, 0.7)
    # loose panels hit in quick flams, not evenly
    def flam(r):
        out = np.zeros(secs(0.42)); t = 0.0
        for _ in range(r.integers(3, 9)): g, a = hit(r); add(out, g, t, a); t += r.uniform(0.018, 0.045)
        return out, r.uniform(0.4, 1)
    x = grains(n, 21, 6.5, flam) + 0.6 * grains(n, 22, 26, hit); return np.tanh(x / x.std() * 0.45)


@sfx('wind', loop=True)
def wind():
    n = secs(3.6); t = tline(n); T = n / SR
    slow = lambda k, ph: 0.5 + 0.5 * np.sin(TAU * k * t / T + ph)
    x = noise(n, 31, curve((40, -14), (160, -2), (420, 0), (1100, -6), (3000, -15), (12000, -30))) * (0.75 + 0.5 * slow(3, 1) * slow(5, 2))
    hiss = noise(n, 32)
    for f0, f1, k, ph, g in [(520, 760, 2, 0, 0.5), (980, 1350, 3, 2, 0.28), (1900, 2700, 4, 4, 0.12)]:
        c = f0 + (f1 - f0) * slow(k, ph); y = lap(hiss, lambda h: svf(h, np.concatenate([c, c]), 9, 'bp')); x += y / y.std() * g * (0.3 + 0.9 * slow(k + 1, ph + 1) ** 2)
    return np.tanh(x * 0.5)


@sfx('rumble', loop=True, db=1)
def rumble():
    n = secs(3.2)
    low = noise(n, 41, curve((18, -14), (38, 0), (90, 0), (190, -7), (500, -20), (2000, -44)))
    lump = np.clip(1 + 0.9 * noise(n, 42, curve((1, -6), (4, 0), (11, 0), (22, -20))), 0.1, 3)
    def rock(r):
        k = secs(r.uniform(0.05, 0.16)); f = r.uniform(110, 620); return lp(r.standard_normal(k) * exp_env(k, r.uniform(0.012, 0.035)), f * 3) * np.sin(TAU * f * tline(k) + r.uniform(0, 6)), r.lognormal(-0.6, 0.7)
    rocks = grains(n, 43, 75, rock); return np.tanh((low * lump + 0.75 * rocks / rocks.std()) * 0.45)


@sfx('debris', loop=True, db=-1)
def debris():
    n = secs(2.9)
    def bit(r):
        if r.random() < 0.72: f = np.exp(r.uniform(np.log(380), np.log(3400))); return grit(f, r.uniform(0.005, 0.017), r), r.lognormal(-0.7, 0.8)
        k = secs(0.14); f = r.uniform(700, 2600); return modes(r.standard_normal(k) * exp_env(k, 0.001), [f, f * 1.51, f * 2.37, f * 3.1], 0.03, [1, 0.7, 0.5, 0.3]), r.lognormal(-1.4, 0.6)
    x = grains(n, 51, 85, bit); bed = noise(n, 52, curve((150, -20), (500, 0), (1600, -4), (5000, -16)))
    return np.tanh(x / x.std() * 0.42 + bed * 0.1)


def shard(r):
    f = np.exp(r.uniform(np.log(2300), np.log(9500))); t = r.uniform(0.008, 0.055) * (4000 / f) ** 0.5; k = secs(min(0.3, t * 6)); e = np.zeros(k); e[:14] = r.standard_normal(14)
    return modes(e, [f, f * r.uniform(1.18, 1.4), f * r.uniform(1.6, 2.1)], [t, t * 0.8, t * 0.5], [1, 0.7, 0.4]), r.lognormal(-0.9, 0.8)


@sfx('glass', loop=True, db=-2)
def glass_loop():
    n = secs(2.6); x = grains(n, 61, 130, shard); return np.tanh(x / x.std() * 0.4)


@sfx('fire', loop=True, db=-4)
def fire():
    n = secs(3.6); bed = noise(n, 71, curve((40, -8), (110, 0), (300, -6), (900, -16), (4000, -32))) * np.clip(1 + 0.5 * noise(n, 72, curve((1, 0), (7, 0), (14, -20))), 0.2, 2)
    def snap(r): f = np.exp(r.uniform(np.log(900), np.log(5200))); return grit(f, r.uniform(0.0015, 0.006), r), r.lognormal(-1.2, 1.1)
    s = grains(n, 73, 16, snap); return np.tanh(bed * 0.2 + 0.9 * s / np.max(np.abs(s)))


@sfx('donut', loop=True, db=-1)
def donut():
    """Four tonnes of fibreglass pastry: hollow, once round per loop, with a squeak where the axle would be."""
    n = secs(1.9); t = tline(n); T = n / SR
    lump = 0.35 + 0.65 * (0.5 + 0.5 * np.cos(TAU * 2 * t / T)) ** 3
    x = noise(n, 81, curve((40, -10), (85, 0), (150, -3), (260, -14), (700, -26))) * lump
    hollow = circ(noise(n, 82), lambda f: sum(np.exp(-((np.log2(f / c)) ** 2) / 0.004) * g for c, g in [(118, 1), (243, .7), (391, .5), (577, .35)])); hollow /= hollow.std()
    sq = 640 + 210 * np.sin(TAU * 2 * t / T + 1.1) + 40 * np.sin(TAU * 11 * t / T); sq *= round(sq.mean() * T) / (sq.mean() * T)
    squeak = np.tanh(2.5 * np.sin(TAU * np.cumsum(sq) / SR)) * np.clip(np.sin(TAU * 2 * t / T + 0.4), 0, 1) ** 4
    return np.tanh(x * 0.6 + hollow * 0.4 * lump + 0.12 * squeak)


# ───────────────────────────── flight ─────────────────────────────
@sfx('ignite')
def ignite():
    n = secs(1.15); x = 1.1 * sub(n, 150, 42, 0.05, 0.16) + 0.5 * crack(n, 101, 0.004) + 0.9 * boom(n, 102, 3200, 260, 0.1, 0.22, 1.6)
    k = secs(0.2); add(x, modes(rng(103).standard_normal(k) * exp_env(k, 0.002), [310, 733, 1190, 1874, 2950], 0.05), 0.012, 0.5)
    w = noise(n, 104) * seg(n, [(0, 0), (0.09, 1), (0.35, 0.35), (1.1, 0)]); return x + 0.32 * svf(w, expseg(n, [(0, 300), (0.12, 3600), (1.1, 500)]), 1.1, 'bp')


@sfx('cutoff', db=-3)
def cutoff():
    n = secs(0.95); x = noise(n, 111, curve((40, -4), (120, 0), (700, -10), (6000, -26))); y = svf(x, expseg(n, [(0, 4500), (0.3, 420), (0.95, 90)]), 1.0) * exp_env(n, 0.2)
    r = rng(112)
    for t in [0.1, 0.17, 0.27, 0.41]: k = secs(0.08); add(y, lp(r.standard_normal(k) * exp_env(k, 0.009), 1500), t, 1.4 * np.exp(-t * 3))
    return np.tanh(y * 1.1) + 0.5 * sub(n, 80, 34, 0.12, 0.1)


@sfx('punch', stereo=True)
def punch():
    """Bursting through the cloud deck."""
    n = secs(1.9); out = []
    e = expseg(n, [(0, 0.02), (0.2, 1), (0.42, 0.42), (1.9, 0.004)]); c = expseg(n, [(0, 260), (0.2, 5200), (0.55, 1300), (1.9, 420)])
    low = np.zeros(n); add(low, sub(n, 125, 44, 0.09, 0.2), 0.17, 0.7)
    for k in range(2): out.append(svf(noise(n, 121 + k), c, 0.85) * e * 0.8 + 0.4 * svf(noise(n, 123 + k), c * 1.6, 1.4, 'bp') * e + low)
    return np.tanh(np.array(out) * 0.9)


@sfx('riser', stereo=True, db=-3)
def riser():
    """Three seconds of dread; the last sample is the impact."""
    n = secs(3.2); t = tline(n); u = t / t[-1]; out = []
    trem = 0.5 + 0.5 * np.sign(np.sin(TAU * np.cumsum(4 * 2 ** (u * 3.1)) / SR)) ; trem = lp(trem, 160, 1)
    for k in range(2):
        det = 1 + (k - 0.5) * 0.008; f = 73.4 * 2 ** (u ** 1.7 * 1.0) * det
        tone = sum(osc(f * m, 'saw', 0.13 * i + 0.3 * k) * g for i, (m, g) in enumerate([(1, 1), (1.5, 0.6), (2.02, 0.7), (2.996, 0.45), (4.01, 0.35)]))
        tone = svf(tone, 180 * 2 ** (u * 5.2), 1.3); nz = svf(noise(n, 131 + k), 500 * 2 ** (u * 4), 1.6, 'bp')
        whine = np.sin(TAU * np.cumsum(420 * 2 ** (u ** 2 * 2.3)) / SR) * u ** 3
        out.append((0.3 * tone * (0.45 + 0.55 * trem) + 0.75 * nz * u * (0.5 + 0.5 * trem) + 0.12 * whine) * (0.03 + 0.97 * u ** 1.9))
    return fade(np.tanh(np.array(out) * 1.5), 0.05, 0.004)


def bell(n, f, tau, idx=2.2, ratio=3.5): t = tline(n); return np.sin(TAU * f * t + idx * np.exp(-t / (tau * 0.3)) * np.sin(TAU * f * ratio * t)) * np.exp(-t / tau) * (1 - np.exp(-t / 0.0015))


@sfx('pickup')
def pickup():
    n = secs(0.95); x = np.zeros(n)
    for i, f in enumerate([587.3, 880, 1174.7, 1480]): add(x, bell(secs(0.7), f, 0.16 + 0.05 * i) + 0.35 * bell(secs(0.7), f * 2, 0.07, 1), i * 0.052, 0.55 + 0.12 * i)
    return echoes(x, [(0.13, 0.25, 4000), (0.26, 0.12, 2500)]) + 0.25 * sub(n, 220, 90, 0.05, 0.08)


@sfx('dud')
def dud():
    n = secs(0.95); f = expseg(n, [(0, 392), (0.22, 370), (0.24, 294), (0.9, 196)]); x = svf(osc(f, 'square') + osc(f * 1.012, 'saw'), 1700 * np.exp(-tline(n) / 0.5) + 200, 2)
    return np.tanh(x * 0.8) * seg(n, [(0, 0), (0.008, 1), (0.2, 0.7), (0.225, 0.05), (0.245, 1), (0.6, 0.45), (0.95, 0)])


@sfx('fuel')
def fuel():
    n = secs(0.9); x = np.zeros(n)
    for i in range(5): k = secs(0.12); f = expseg(k, [(0, 180 + 45 * i), (0.09, 420 + 110 * i)]); add(x, np.sin(TAU * np.cumsum(f) / SR) * np.sin(np.pi * np.arange(k) / k) ** 1.5, i * 0.095, 0.8)
    f = expseg(n, [(0, 147), (0.5, 294), (0.9, 294)]); return x + 0.32 * svf(osc(f, 'saw') + osc(f * 1.5, 'saw'), expseg(n, [(0, 250), (0.5, 3500), (0.9, 900)]), 2) * seg(n, [(0, 0), (0.42, 1), (0.9, 0)])


@sfx('smash1')
def smash1(seed=150):
    n = secs(1.7); r = rng(seed); x = 0.9 * crack(n, seed, 0.012, 3) + 0.8 * boom(n, seed + 1, 6500, 400, 0.12, 0.2, 2) + 0.4 * sub(n, 150, 55, 0.05, 0.12)
    e = r.standard_normal(n) * (exp_env(n, 0.018) + 0.25 * exp_env(n, 0.12)); f = np.sort(np.exp(r.uniform(np.log(260), np.log(6800), 26))); x += 0.42 * norm(modes(e, f, 0.32 * (400 / f) ** 0.45, r.uniform(0.3, 1, 26), bend=1 - 0.05 * tline(n)))
    g = grains(n, seed + 3, 170, shard, False, lambda t: np.exp(-t / 0.33)); x += 0.5 * norm(g)
    # avionics giving up
    t = 0.2
    while t < 1.0: k = secs(r.uniform(0.02, 0.06)); add(x, np.sign(np.sin(TAU * r.uniform(500, 2800) * tline(k))) * exp_env(k, 0.03), t, 0.09); t += r.uniform(0.05, 0.16)
    return np.tanh(x * 1.1)


@sfx('smash2')
def smash2(): return smash1(171)


# ───────────────────────────── the crash ─────────────────────────────
@sfx('gasp', db=-3)
def gasp():
    """The quarter second before contact: air rushing the wrong way."""
    n = secs(0.27); u = tline(n) / tline(n)[-1]; return fade(svf(noise(n, 195), 300 + 3800 * u ** 2, 1.2, 'bp') * u ** 2.6 + 0.35 * np.sin(TAU * np.cumsum(70 + 130 * u ** 2) / SR) * u ** 2, 0.01, 0.006)


@sfx('impact', stereo=True, db=2)
def impact():
    n = secs(5.2); t = tline(n); r = rng(200)
    core = np.zeros(n); add(core, crack(n, 201, 0.012, 7), 0, 1.0); add(core, 1.05 * boom(n, 202, 7000, 130, 0.42, 0.62, 5, 0.5) + 0.75 * sub(n, 110, 33, 0.4, 0.8, 2.6), 0.028)  # a hair of air after the crack makes the body bigger
    for d, g in [(0.075, 0.75), (0.14, 0.6), (0.23, 0.45), (0.36, 0.3)]: k = secs(0.6); add(core, crack(k, int(d * 1e4), 0.011, 5) + 0.8 * boom(k, int(d * 1e5), 5200, 260, 0.1, 0.13, 3), d, g)
    f = np.sort(np.exp(r.uniform(np.log(140), np.log(3600), 34))); e = r.standard_normal(n) * (exp_env(n, 0.05) + 0.3 * exp_env(n, 0.45) * (np.abs(noise(n, 203, curve((1, 0), (30, 0), (60, -30)))) + 0.2))
    metal = norm(modes(e, f, 0.75 * (300 / f) ** 0.55, r.uniform(0.3, 1, 34), bend=expseg(n, [(0, 1.0), (1.6, 0.7), (5.2, 0.52)])))
    growl = svf(osc(expseg(n, [(0, 73.4), (2.4, 36.7), (5.2, 34)]), 'saw') + osc(expseg(n, [(0, 74.6), (2.4, 37.1), (5.2, 34.3)]), 'saw'), expseg(n, [(0, 2600), (0.6, 620), (5.2, 90)]), 1.2) * expseg(n, [(0, 0.5), (0.25, 1), (2.2, 0.35), (5.2, 0.004)])
    out = []
    for k in range(2):
        tail = noise(n, 210 + k, curve((25, -6), (60, 0), (200, -5), (700, -14), (3000, -26))) * expseg(n, [(0, 0.001), (0.35, 0.5), (1.4, 0.34), (5.2, 0.002)]) * np.clip(1 + 0.6 * noise(n, 212 + k, curve((1, 0), (9, 0), (18, -20))), 0.1, 3)
        rubble = norm(grains(n, 214 + k, 95, lambda q: (grit(np.exp(q.uniform(np.log(300), np.log(2600))), q.uniform(0.006, 0.02), q), q.lognormal(-0.7, 0.8)), False, lambda s: min(1, s / 0.35) * np.exp(-s / 1.1)))
        gl = norm(grains(n, 216 + k, 200, shard, False, lambda s: min(1, s / 0.15) * np.exp(-s / 0.7)))
        out.append(np.tanh(core * 0.9 + np.roll(metal, k * 13) * 0.6 + growl * 0.26 + tail * 0.4 + rubble * 0.6 + gl * 0.4))
    return fade(np.array(out), 0, 0.4)


def explosion(size, seed):
    """size 0 small (a car), 1 medium (tank), 2 large (half a refinery)."""
    n = secs([0.95, 1.7, 2.6][size]); r = rng(seed); z = r.uniform(0.9, 1.12)
    x = np.zeros(n); add(x, crack(n, seed, [0.004, 0.008, 0.012][size], 6), 0, [0.85, 0.9, 1.0][size]); at = [0.004, 0.012, 0.02][size]
    add(x, boom(n, seed + 1, [5200, 6000, 7000][size] * z, [300, 210, 150][size] * z, [0.1, 0.2, 0.34][size], [0.14, 0.3, 0.52][size], [3, 4, 5][size], 0.45), at, [0.95, 1.0, 1.05][size])
    add(x, sub(n, [140, 115, 98][size] * z, [58, 44, 35][size], [0.06, 0.14, 0.26][size], [0.09, 0.22, 0.42][size], 2.2), at, [0.45, 0.6, 0.7][size])
    if size:  # bigger fireballs breathe: a second lungful of fuel
        d = r.uniform(0.09, 0.2); k = secs(1.0); add(x, boom(k, seed + 2, 2600, 150, 0.14, 0.24, 3), d, 0.6)
    rum = noise(n, seed + 3, curve((25, -4), (60, 0), (240, -6), (900, -18), (3000, -30))) * np.clip(1 + 0.8 * noise(n, seed + 4, curve((1, -4), (6, 0), (15, 0), (30, -24))), 0.05, 3)
    x += [0.12, 0.22, 0.32][size] * rum * expseg(n, [(0, 0.01), (0.12, 1), (n / SR, 0.006)])
    g = grains(n, seed + 5, [40, 60, 80][size], lambda q: (grit(np.exp(q.uniform(np.log(500), np.log(4200))), q.uniform(0.004, 0.014), q), q.lognormal(-0.7, 0.8)), False, lambda s: min(1, s / 0.2) * np.exp(-s / [0.25, 0.5, 0.9][size]))
    x = np.tanh(x * 0.85 + norm(g) * [0.4, 0.42, 0.42][size])
    return fade(echoes(x, [(r.uniform(0.09, 0.13), 0.2, 1400), (r.uniform(0.2, 0.28), 0.15, 800), (r.uniform(0.36, 0.5), 0.1, 500)][: size + 1]), 0, 0.12)


for _s, _n in enumerate(['boomS', 'boomM', 'boomL']):
    for _k in range(3): SFX[f'{_n}{_k + 1}'] = dict(fn=(lambda s=_s, k=_k: explosion(s, 300 + s * 100 + k * 17)), loop=False, stereo=False, db=[-2, 0, 1][_s])


def distant(seed):
    """Thunder from across town: no attack at all, just the air moving."""
    n = secs(2.7); x = noise(n, seed, curve((18, -14), (45, -2), (95, 0), (240, -7), (700, -22), (1500, -44))) * np.clip(1 + 0.9 * noise(n, seed + 1, curve((1, 0), (5, 0), (13, -14))), 0.08, 3)
    return np.tanh((x * expseg(n, [(0, 0.05), (0.09, 1), (0.6, 0.55), (2.7, 0.01)]) * 0.6 + 0.5 * sub(n, 70, 38, 0.2, 0.3)) * 0.9)


@sfx('far1')
def far1(): return distant(601)


@sfx('far2')
def far2(): return distant(613)


def crunch(seed):
    """A car having a very bad day: thump, sheet steel folding in stages, trim and glass."""
    r = rng(seed); n = secs(0.8); f = np.sort(np.exp(r.uniform(np.log(190), np.log(4200), 24))); t = 0.0; e = np.zeros(n); snap = np.zeros(n)
    for i in range(r.integers(6, 11)):
        k = secs(0.12); g = r.uniform(0.6, 1.0) * 0.86 ** i; add(e, r.standard_normal(k) * exp_env(k, r.uniform(0.003, 0.02)), t, g); add(snap, crack(k, int(r.integers(1e6)), r.uniform(0.002, 0.007), 4), t, g); t += r.uniform(0.012, 0.06)
    sheet = norm(modes(e, f, r.uniform(0.012, 0.05, 24) * (500 / f) ** 0.25, r.uniform(0.3, 1, 24), bend=expseg(n, [(0, 1.1), (0.25, 0.88), (0.8, 0.82)])))
    buckle = r.uniform(55, 85) * expseg(n, [(0, 1.5), (0.4, 0.8), (0.8, 0.6)]); tear = np.clip(osc(buckle, 'saw') + 0.2, 0, 2) ** 2 * r.standard_normal(n) * seg(n, [(0, 0), (0.05, 1), (0.22, 0.6), (0.5, 0)])
    tear = norm(sum(svf(tear, c * expseg(n, [(0, 1.2), (0.5, 0.75)]), 5, 'bp') for c in (r.uniform(480, 700), r.uniform(1100, 1600), r.uniform(2300, 3000))))
    x = 0.5 * sub(n, 165, 70, 0.025, 0.05, 2.4) + 0.8 * sheet + 0.45 * hp(snap, 300, 2) + 0.55 * tear + 0.3 * norm(grains(n, seed + 1, 110, shard, False, lambda s: np.exp(-s / 0.2) * (s > 0.03)))
    x += 0.35 * norm(grains(n, seed + 2, 55, lambda q: (grit(np.exp(q.uniform(np.log(500), np.log(2800))), 0.009, q), q.lognormal(-0.6, 0.7)), False, lambda s: np.exp(-s / 0.24)))
    return np.tanh(x * 1.2)


for _k in range(5): SFX[f'crunch{_k + 1}'] = dict(fn=(lambda k=_k: crunch(700 + k * 31)), loop=False, stereo=False, db=-1)


def moan(seed, f0, length):
    """Structural steel objecting: stick-slip excitation dragged slowly through a big, low, inharmonic body."""
    n = secs(length); r = rng(seed); t = tline(n)
    slip = f0 * expseg(n, [(0, 1.0), (length * 0.3, r.uniform(1.25, 1.5)), (length * 0.65, r.uniform(0.85, 1.05)), (length, r.uniform(0.55, 0.7))]) * (1 + 0.035 * noise(n, seed + 1, curve((1, 0), (8, 0), (16, -20))))
    saw = osc(slip, 'saw') + 0.25 * osc(slip * 1.503, 'saw') + 0.05 * r.standard_normal(n)
    f = f0 * np.array([1.98, 3.17, 4.6, 5.9, 7.35, 9.4, 11.8, 15.1]); b = expseg(n, [(0, 0.9), (length * 0.35, 1.16), (length * 0.7, 0.93), (length, 0.7)])
    y = modes(saw, f, 0.09 * (3 * f0 / f) ** 0.4, 1 / (1 + 0.2 * np.arange(8)), bend=b); grip = np.clip(0.8 + 0.4 * noise(n, seed + 2, curve((1, 0), (5, 0), (12, -14))), 0.25, 1.6)
    y = norm(y * grip * np.sin(np.pi * np.clip(t / length, 0, 1)) ** 0.7); return np.tanh(echoes(y, [(0.11, 0.3, 900), (0.23, 0.18, 600)]) * 1.6)


@sfx('moan1', db=-2)
def moan1(): return moan(801, 71, 2.4)


@sfx('moan2', db=-2)
def moan2(): return moan(811, 97, 2.1)


@sfx('moan3', db=-3)
def moan3(): return moan(823, 149, 1.7)


def slab(seed):
    """Several floors arriving at once."""
    n = secs(1.6); x = 0.6 * sub(n, 92, 40, 0.09, 0.22, 2.4) + 1.0 * boom(n, seed, 2400, 170, 0.2, 0.32, 3.5, 0.6); r = rng(seed)
    x += 0.75 * norm(grains(n, seed + 2, 140, lambda q: (grit(np.exp(q.uniform(np.log(180), np.log(1600))), q.uniform(0.006, 0.022), q), q.lognormal(-0.6, 0.8)), False, lambda s: np.exp(-s / 0.4)))
    return fade(np.tanh(x * 1.05), 0.001, 0.15)


@sfx('slab1')
def slab1(): return slab(851)


@sfx('slab2')
def slab2(): return slab(867)


def pane(seed):
    n = secs(1.25); r = rng(seed); x = 0.8 * hp(r.standard_normal(n) * exp_env(n, 0.012), 1800) + 0.35 * bp(r.standard_normal(n) * exp_env(n, 0.05), 2500, 9000)
    return np.tanh(x + 1.0 * norm(grains(n, seed + 1, 420, shard, False, lambda s: 0.85 * np.exp(-s / 0.16) + 0.25 * np.exp(-((s - 0.42) / 0.13) ** 2))))


for _k in range(3): SFX[f'glass{_k + 1}'] = dict(fn=(lambda k=_k: pane(880 + k * 7)), loop=False, stereo=False, db=-3)


def knock(seed):
    r = rng(seed); n = secs(0.36); f = r.uniform(150, 260); e = r.standard_normal(n) * exp_env(n, 0.004)
    return np.tanh((norm(modes(e, [f, f * 1.72, f * 2.9, f * 4.3], [0.03, 0.022, 0.014, 0.008])) + 0.3 * sub(n, 150, 75, 0.02, 0.03) + 0.4 * lp(e, 3200)) * 1.2)


def clang(seed):
    r = rng(seed); n = secs(0.8); e = r.standard_normal(n) * exp_env(n, 0.0016); f = r.uniform(280, 520) * np.array([1, 1.58, 2.24, 2.92, 3.6, 5.1, 6.9])
    x = norm(modes(e, f, 0.16 / (1 + 0.4 * np.arange(7)), 1 / (1 + 0.25 * np.arange(7)))); add(x, x.copy(), r.uniform(0.05, 0.09), 0.35); return np.tanh(x * 1.3 + 0.3 * lp(e, 5000))


for _k in range(3): SFX[f'knock{_k + 1}'] = dict(fn=(lambda k=_k: knock(900 + k * 5)), loop=False, stereo=False, db=-3)
for _k in range(2):
    SFX[f'clang{_k + 1}'] = dict(fn=(lambda k=_k: clang(920 + k * 9)), loop=False, stereo=False, db=-4)


@sfx('grind', db=-3)
def grind():
    """The wreck being dragged across something expensive."""
    n = secs(1.3); r = rng(941); e = r.standard_normal(n) * np.clip(0.5 + noise(n, 942, curve((4, -6), (18, 0), (55, 0), (90, -20))), 0, 3); f = np.array([233, 377, 618, 911, 1390, 2043, 2960, 4210])
    x = norm(modes(e, f, 0.035, 1 / (1 + 0.15 * np.arange(8)), bend=expseg(n, [(0, 1.1), (0.4, 0.95), (1.3, 0.8)]))) + 0.35 * bp(e, 1500, 7000); return np.tanh(x * 1.5) * seg(n, [(0, 0), (0.02, 1), (0.7, 0.65), (1.3, 0)])


def screech(seed, f0):
    n = secs(0.95); r = rng(seed); j = 1 + 0.018 * noise(n, seed + 1, curve((2, 0), (40, 0), (90, -20))); c = f0 * expseg(n, [(0, 0.93), (0.12, 1.03), (0.6, 0.97), (0.95, 0.86)]) * j
    x = np.tanh(2 * (osc(c, 'saw') + 0.8 * osc(c * 1.347, 'saw', 0.3) + 0.5 * osc(c * 1.92, 'saw', 0.7))) + 0.5 * r.standard_normal(n)
    y = svf(x, c * 1.02, 6, 'bp') + 0.7 * svf(x, c * 1.35, 7, 'bp') + 0.35 * svf(x, c * 2.6, 4, 'bp'); return np.tanh(norm(y) * 1.5) * np.clip(0.8 + 0.3 * noise(n, seed + 2, curve((6, 0), (30, 0), (60, -20))), 0.2, 1.3) * seg(n, [(0, 0), (0.03, 1), (0.6, 0.8), (0.95, 0)])


@sfx('screech1', db=-6)
def screech1(): return screech(951, 1080)


@sfx('screech2', db=-6)
def screech2(): return screech(963, 830)


@sfx('whistle1', db=-6)
def whistle1(s=971, a=1500, b=3900):
    n = secs(1.05); f = expseg(n, [(0, a), (0.55, b), (1.05, b * 0.82)]) * (1 + 0.012 * np.sin(TAU * 31 * tline(n))); return (np.sin(TAU * np.cumsum(f) / SR) + 0.25 * np.sin(TAU * 2 * np.cumsum(f) / SR) + 0.45 * svf(rng(s).standard_normal(n), f, 7, 'bp')) * seg(n, [(0, 0), (0.05, 0.8), (0.6, 1), (1.05, 0)]) * (0.85 + 0.15 * np.sin(TAU * 58 * tline(n)))


@sfx('whistle2', db=-6)
def whistle2(): return whistle1(977, 3400, 1900)


def mortar(seed):
    n = secs(1.0); return np.tanh(echoes(0.9 * crack(n, seed, 0.007, 6) + 0.8 * boom(n, seed + 1, 3000, 170, 0.07, 0.15, 3) + 0.6 * sub(n, 120, 48, 0.07, 0.14), [(0.12, 0.3, 1800), (0.27, 0.22, 1000), (0.44, 0.13, 700)]))


@sfx('bang1', db=-2)
def bang1(): return mortar(981)


@sfx('bang2', db=-2)
def bang2(): return mortar(991)


@sfx('crackle', db=-5)
def crackle():
    n = secs(1.5); x = grains(n, 1001, 210, lambda q: (grit(np.exp(q.uniform(np.log(1800), np.log(7000))), q.uniform(0.0008, 0.0035), q), q.lognormal(-0.5, 0.7)), False, lambda s: min(1, s / 0.12) * np.exp(-max(0, s - 0.35) / 0.4))
    sz = bp(rng(1002).standard_normal(n), 3000, 9000) * seg(n, [(0, 0), (0.15, 0.5), (1.5, 0)]); return np.tanh(norm(x) * 1.7 + 0.16 * sz)


@sfx('splash')
def splash():
    n = secs(2.8); x = 0.9 * boom(n, 1011, 3200, 280, 0.16, 0.24, 2.6) + 0.5 * sub(n, 105, 45, 0.1, 0.2)
    spray = noise(n, 1012) * expseg(n, [(0, 0.03), (0.1, 1), (0.5, 0.5), (2.8, 0.004)]); x += 0.6 * svf(spray, expseg(n, [(0, 900), (0.12, 6000), (0.8, 3200), (2.8, 1300)]), 0.8)
    def drop(q): k = secs(0.05); f = q.uniform(500, 2200); return np.sin(TAU * np.cumsum(f * np.linspace(1, q.uniform(1.3, 2.2), k)) / SR) * exp_env(k, 0.011), q.lognormal(-0.9, 0.7)
    return np.tanh(x + 0.32 * norm(grains(n, 1013, 170, drop, False, lambda s: min(1, max(0, s - 0.3) / 0.4) * np.exp(-max(0, s - 0.8) / 0.55))))


def zap(seed):
    n = secs(0.9); r = rng(seed); t = tline(n); hum = np.sign(np.sin(TAU * 120 * t)) + 0.6 * np.sin(TAU * 240 * t); arc = np.zeros(n); q = 0.0
    while q < 0.75: k = secs(r.uniform(0.012, 0.07)); add(arc, r.standard_normal(k) * (np.sin(TAU * 120 * tline(k) + r.uniform(0, 6)) > 0.2) * seg(k, [(0, 1), (k / SR, 0.3)]), q, r.uniform(0.4, 1)); q += r.uniform(0.02, 0.11)
    y = 0.75 * hp(arc, 1100) + 0.4 * lp(hum, 2600) * np.clip(np.abs(lp(arc, 25)) * 14, 0, 1); return np.tanh(y * 1.5 + 0.7 * crack(n, seed + 1, 0.006, 5) + 0.4 * sub(n, 110, 50, 0.05, 0.1)) * seg(n, [(0, 1), (0.5, 0.6), (0.9, 0)])


@sfx('zap1', db=-4)
def zap1(): return zap(1021)


@sfx('zap2', db=-4)
def zap2(): return zap(1033)


@sfx('charge', db=-3)
def charge():
    """Crashbreaker armed: capacitors, then a latch."""
    n = secs(1.15); u = np.clip(tline(n) / 0.85, 0, 1); f = 110 * 2 ** (u ** 1.3 * 3.0)
    x = svf(osc(f, 'saw') + osc(f * 1.007, 'saw') + 0.6 * osc(f * 1.5, 'square'), f * 4 + 200, 2.2) * u ** 1.2 * (tline(n) < 0.85) * (0.75 + 0.25 * np.sin(TAU * np.cumsum(9 + 26 * u) / SR)); x = lp(x, 9000, 2) * 0.5
    k = secs(0.3); r = rng(1041); add(x, norm(modes(r.standard_normal(k) * exp_env(k, 0.0012), [640, 1433, 2290, 3710], 0.028)) + 0.9 * sub(k, 170, 70, 0.02, 0.05), 0.85, 0.9)
    add(x, bell(k, 1174.7, 0.09, 0.8, 2.0), 0.862, 0.4); return np.tanh(x * 1.2)


@sfx('breaker', stereo=True, db=2)
def breaker():
    """Crashbreaker: a suck of air, then all the remaining fuel at once."""
    n = secs(2.9); at = 0.075; k = secs(at); pre = noise(k, 1051) * np.linspace(0, 1, k) ** 2.5
    core = np.zeros(n); add(core, crack(n, 1052, 0.014, 8), 0); add(core, 1.1 * boom(n, 1053, 8000, 150, 0.36, 0.55, 6, 0.5) + 0.8 * sub(n, 130, 34, 0.24, 0.55, 3), 0.018)
    ring = np.sin(TAU * np.cumsum(expseg(n, [(0, 1900), (0.5, 160), (2.9, 60)])) / SR) * exp_env(n, 0.13); out = []
    for c in range(2):
        flame = svf(noise(n, 1055 + c), expseg(n, [(0, 5000), (0.4, 1500), (2.9, 160)]), 0.8) * expseg(n, [(0, 0.3), (0.1, 1), (0.6, 0.45), (2.9, 0.003)]) * np.clip(1 + 0.5 * noise(n, 1057 + c, curve((3, 0), (14, 0), (28, -20))), 0.1, 3)
        x = np.tanh(core + 0.42 * flame + 0.3 * ring); y = np.zeros(n); add(y, svf(pre, 2600, 0.9) * 0.7, 0); add(y, x, at); out.append(y)
    return fade(np.array(out), 0, 0.3)


@sfx('pulse')
def pulse():
    n = secs(0.6); a = sub(n, 88, 50, 0.05, 0.075, 2.6); b = np.zeros(n); add(b, a, 0.19, 0.62); return fade(a + b, 0.004, 0.05)


@sfx('return', stereo=True, db=-1)
def ret():
    """Time coming back."""
    n = secs(1.05); e = expseg(n, [(0, 0.01), (0.52, 1), (0.62, 0.4), (1.05, 0.004)]); c = expseg(n, [(0, 180), (0.52, 6500), (1.05, 900)]); th = np.zeros(n); add(th, sub(secs(0.4), 120, 44, 0.05, 0.12), 0.5, 0.6)
    return np.tanh(np.array([svf(noise(n, 1061 + k), c * (1 + 0.15 * k), 1.0) * e + th for k in range(2)]) * 1.1)


# ───────────────────────────── the bill ─────────────────────────────
@sfx('tick', db=-6)
def tick():
    n = secs(0.045); r = rng(1101); return norm(modes(r.standard_normal(n) * exp_env(n, 0.0005), [2350, 3900, 6400], [0.006, 0.004, 0.002])) + 0.35 * np.sin(TAU * 1174.7 * tline(n)) * exp_env(n, 0.008)


@sfx('cash')
def cash():
    n = secs(1.15); r = rng(1111); x = np.zeros(n); k = secs(0.16)
    add(x, norm(modes(r.standard_normal(k) * exp_env(k, 0.002), [420, 980, 1720, 2600], 0.018)), 0, 0.7); add(x, norm(modes(r.standard_normal(k) * exp_env(k, 0.003), [300, 760, 1900, 3100], 0.022)), 0.075, 0.8)
    for f, g, tau in [(2093, 1, 0.3), (2637, 0.7, 0.26), (4212, 0.5, 0.16), (5588, 0.35, 0.1), (7030, 0.2, 0.06)]: k = secs(1.0); add(x, np.sin(TAU * f * tline(k)) * exp_env(k, tau), 0.13, 0.42 * g)
    x += 0.25 * norm(grains(n, 1112, 70, shard, False, lambda s: (s > 0.18) * np.exp(-max(0, s - 0.18) / 0.12))); return np.tanh(x * 1.1)


@sfx('slam', stereo=True, db=1)
def slam():
    """The multiplier landing on the total. D minor, naturally."""
    n = secs(2.3); r = rng(1121); core = 0.9 * crack(n, 1122, 0.01, 6) + 0.65 * sub(n, 150, 36.7, 0.09, 0.42, 2.6) + 0.95 * boom(n, 1123, 6500, 240, 0.16, 0.24, 4); out = []
    for c in range(2):
        chord = sum(osc(np.full(n, f * (1 + (c - 0.5) * 0.006 * s)), 'saw', 0.17 * i) for i, (f, s) in enumerate([(73.4, 1), (110, -1), (146.8, 1), (220, -1), (293.7, 1), (349.2, -1), (440, 1)]))
        out.append(np.tanh(core + 0.34 * svf(chord, expseg(n, [(0, 5200), (0.25, 1900), (2.3, 140)]), 0.9) * expseg(n, [(0, 1), (0.4, 0.6), (2.3, 0.006)])))
    return fade(np.array(out), 0, 0.2)


@sfx('womp', db=-2)
def womp():
    """Half multiplier. A trombone has opinions."""
    x = np.zeros(secs(1.75))
    for at, f, d in [(0, 311.1, 0.3), (0.32, 293.7, 0.3), (0.64, 277.2, 0.3), (0.96, 261.6, 0.78)]:
        n = secs(d); t = tline(n); fr = f * (1 - 0.035 * np.exp(-t / 0.03)) * (1 + 0.013 * np.sin(TAU * 5.6 * t) * np.clip(t / 0.25 - 0.5, 0, 1)) * (1 - 0.06 * np.clip((t - 0.35) / 0.43, 0, 1) if d > 0.5 else 1); e = seg(n, [(0, 0), (0.035, 1), (d * 0.7, 0.75), (d, 0)])
        wah = 380 + 1250 * np.sin(np.pi * np.clip(t / d, 0, 1)) ** 0.8; add(x, np.tanh(svf(osc(fr, 'saw') * 1.3, wah, 2.6) * e * 1.3), at)
    return x


@sfx('stamp')
def stamp():
    n = secs(0.5); r = rng(1131); e = r.standard_normal(n) * exp_env(n, 0.003); return np.tanh(0.6 * sub(n, 150, 78, 0.025, 0.05, 2.4) + 1.1 * norm(modes(e, [190, 330, 540, 910, 1500], [0.03, 0.025, 0.018, 0.012, 0.008])) + 0.6 * bp(e, 1200, 6000) + 0.12 * np.roll(bp(r.standard_normal(n) * exp_env(n, 0.03), 2000, 7000), secs(0.1)))


@sfx('printer', db=-5)
def printer():
    """Thermal receipt printer: stepper chatter per line, then the tear."""
    n = secs(1.95); r = rng(1141); x = np.zeros(n); t = 0.02
    while t < 1.42:
        d = r.uniform(0.045, 0.1); k = secs(d); f = r.choice([1310, 1470, 1610]); s = np.sign(np.sin(TAU * f / 6 * tline(k))) * 0.5 + np.sin(TAU * f * tline(k)); add(x, fade(svf(s + 0.5 * r.standard_normal(k), 2900, 1.6, 'bp'), 0.003, 0.006), t, r.uniform(0.7, 1)); t += d + r.uniform(0.012, 0.03)
    k = secs(0.32); tear = hp(r.standard_normal(k), 1700) * np.clip(noise(k, 1142, curve((20, 0), (150, 0), (300, -20))), 0, 3) * seg(k, [(0, 0.1), (0.2, 1), (0.32, 0)]); add(x, tear, 1.56, 0.55); return x


@sfx('hover', db=-12)
def hover(): n = secs(0.05); return fade(np.sin(TAU * 1760 * tline(n)) * exp_env(n, 0.008), 0.001, 0.01)


@sfx('click', db=-5)
def click():
    n = secs(0.12); r = rng(1161); return norm(modes(r.standard_normal(n) * exp_env(n, 0.0008), [880, 1970, 3650], [0.011, 0.007, 0.004])) + 0.5 * sub(n, 190, 90, 0.012, 0.02)


@sfx('record', stereo=True, db=-2)
def record():
    """New personal best: a brass section that is happier about this than the insurer."""
    n = secs(2.7); out = np.zeros((2, n)); r = rng(1171)
    notes = [(0, 0.11, [293.7, 370, 440]), (0.13, 0.11, [293.7, 370, 440]), (0.26, 0.11, [293.7, 370, 440]), (0.39, 0.36, [349.2, 440, 523.3]), (0.78, 0.17, [392, 493.9, 587.3]), (0.97, 1.5, [440, 554.4, 659.3, 880])]
    for at, d, fs in notes:
        k = secs(d + 0.12); t = tline(k); e = seg(k, [(0, 0), (0.018, 1), (0.09, 0.8), (d, 0.62), (d + 0.12, 0)])
        for c in range(2):
            y = sum(osc(f * (1 + 0.004 * np.sin(TAU * 5.3 * t + i) * np.clip(t / 0.4 - 0.4, 0, 1)) * (1 + (c - 0.5) * 0.005) * (1 - 0.02 * np.exp(-t / 0.015)), 'saw', 0.21 * i + 0.4 * c) for i, f in enumerate(fs + [fs[0] / 2])); add(out[c], svf(y, 900 + 3600 * e, 0.9) * e, at, 0.2)
    for c in range(2): add(out[c], 0.5 * hp(r.standard_normal(secs(1.5)) * exp_env(secs(1.5), 0.45), 5000), 0.97, 0.35); add(out[c], sub(secs(0.5), 130, 55, 0.05, 0.12), 0.97, 0.6)
    h = ir(0.9, 1172, 3000); return np.tanh(norm(reverb(out, h, 0.35)[:, :n]) * 1.2) * seg(n, [(0, 1), (2.2, 1), (2.7, 0)])


# ───────────────────────────── the parking ─────────────────────────────
def horn(f, n, buzz=1.0): t = np.full(n, 1.0); return np.tanh(1.6 * (osc(f * t, 'square') * 0.5 + osc(f * 1.26 * t, 'saw', 0.3) * 0.5 * buzz))


def cone(x): return lap(x, lambda y: bp(y, 420, 5200, 2) + 0.6 * bp(y, 1700, 3100, 1))  # a cheap siren speaker


@sfx('alarm1', loop=True, db=-3)
def alarm1():  # the classic two-tone
    n = secs(1.2); f = np.where((tline(n) % 0.6) < 0.3, 1180.0, 890.0); return cone(np.tanh(2 * osc(lap(f, lambda y: lp(y, 400, 1)), 'square')))


@sfx('alarm2', loop=True, db=-3)
def alarm2():  # fast yelp
    n = secs(1.0); f = 750 + 1150 * ((tline(n) * 5) % 1); f *= round(f.mean()) / f.mean(); return cone(np.tanh(2 * osc(f, 'saw')))


@sfx('alarm3', loop=True, db=-2)
def alarm3():  # honk. honk. honk.
    n = secs(1.24); x = np.zeros(n); k = secs(0.34)
    for at in (0, 0.62): add(x, fade(horn(405, k), 0.012, 0.03), at + 0.02)
    return bp(x, 260, 4200)


@sfx('alarm4', loop=True, db=-3)
def alarm4():  # slow wail with a flat battery
    n = secs(2.4); u = tline(n) / 2.4; f = 640 + 620 * np.sin(np.pi * u) ** 1.2; f = f * (round(f.mean() * 2.4) / (f.mean() * 2.4)); return cone(np.tanh(2.2 * osc(f, 'saw')))


@sfx('alarm5', loop=True, db=-4)
def alarm5():  # tiny hatchback, enormous feelings
    n = secs(0.9); x = np.zeros(n); k = secs(0.055)
    for i in range(6): add(x, fade(np.sin(TAU * (2650 if i % 2 else 2210) * tline(k)) * 1.0, 0.003, 0.006), 0.01 + i * 0.075)
    return np.tanh(x * 1.6)


@sfx('alarm6', loop=True, db=-3)
def alarm6():  # chirp siren that changes its mind
    n = secs(1.6); x = np.zeros(n)
    for i in range(4): k = secs(0.17); add(x, fade(osc(expseg(k, [(0, 700), (0.17, 2100)]), 'square'), 0.004, 0.01), i * 0.2)
    k = secs(0.36)
    for i in range(2): add(x, fade(osc(expseg(k, [(0, 1500), (0.36, 520)]), 'square'), 0.004, 0.01), 0.82 + i * 0.38)
    return cone(np.tanh(x * 1.5))


@sfx('haircut', db=-2)
def haircut():
    """Shave and a haircut, for car horn."""
    n = secs(2.75); x = np.zeros(n); b = 0.29
    for beat, f, d in [(0, 523.3, 0.2), (1, 392, 0.12), (1.5, 392, 0.12), (2, 440, 0.2), (3, 392, 0.2), (5, 493.9, 0.2), (6, 523.3, 0.42)]: k = secs(d); add(x, fade(horn(f, k, 0.8), 0.008, 0.02), 0.02 + beat * b)
    return bp(x, 280, 4600)


@sfx('icecream', loop=True, db=-5)
def icecream():
    """An ice cream truck that has been through a lot. Own tune, music box, flat battery."""
    b = 0.21; tune = [(0, 76), (1, 79), (2, 84), (3, 79), (4, 81), (5, 79), (6, 76), (8, 74), (9, 77), (10, 83), (11, 77), (12, 79), (13, 77), (14, 72), (15, 67)]; n = secs(16 * b); x = np.zeros(n); r = rng(1191)
    for s, m in tune:
        k = secs(0.75); f = 440 * 2 ** ((m - 69 + r.uniform(-0.22, 0.12)) / 12); t = tline(k); w = np.cumsum(f * (1 + 0.006 * np.sin(TAU * 4.3 * t + s))) / SR
        addc(x, (np.sin(TAU * w) + 0.5 * np.sin(TAU * 3.01 * w) * np.exp(-t / 0.05) + 0.3 * np.sin(TAU * 5.4 * w) * np.exp(-t / 0.02)) * np.exp(-t / 0.17), secs(s * b + 0.01 * r.uniform(0, 1)), 0.6)
        if s % 4 == 0: addc(x, np.sin(TAU * w / 4) * np.exp(-t / 0.12), secs(s * b), 0.5)
    return np.tanh(circ(x, curve((250, -20), (500, 0), (4500, 0), (9000, -24))) * 1.6)
