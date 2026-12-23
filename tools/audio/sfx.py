"""The sound effects, synthesised from scratch. SFX[name] = dict(fn, loop, stereo, db, pack); hazards.py and space.py add theirs, bake.py packs them all."""
from dsp import *

SFX = {}


def sfx(name, db=0.0, loop=False, stereo=False, pack=None):
    def reg(fn): SFX[name] = dict(fn=fn, loop=loop, stereo=stereo, db=db, pack=pack); return fn
    return reg


# ───────────────────────────── loops ─────────────────────────────


@sfx('rumble', loop=True, db=1)
def rumble():
    n = secs(3.2)
    low = noise(n, 41, curve((18, -14), (38, 0), (90, 0), (190, -7), (500, -20), (2000, -44)))
    lump = np.clip(1 + 0.9 * noise(n, 42, curve((1, -6), (4, 0), (11, 0), (22, -20))), 0.1, 3)
    def rock(r):
        k = secs(r.uniform(0.05, 0.16)); f = r.uniform(110, 620); return lp(r.standard_normal(k) * exp_env(k, r.uniform(0.012, 0.035)), f * 3) * np.sin(TAU * f * tline(k) + r.uniform(0, 6)), r.lognormal(-0.6, 0.7)
    rocks = grains(n, 43, 75, rock); return np.tanh((low * lump + 0.75 * rocks / rocks.std()) * 0.45)


def shard(r):
    f = np.exp(r.uniform(np.log(2300), np.log(9500))); t = r.uniform(0.008, 0.055) * (4000 / f) ** 0.5; k = secs(min(0.3, t * 6)); e = np.zeros(k); e[:14] = r.standard_normal(14)
    return modes(e, [f, f * r.uniform(1.18, 1.4), f * r.uniform(1.6, 2.1)], [t, t * 0.8, t * 0.5], [1, 0.7, 0.4]), r.lognormal(-0.9, 0.8)


@sfx('glass', loop=True, db=-2)
def glass_loop():
    n = secs(2.6); x = grains(n, 61, 130, shard); return np.tanh(x / x.std() * 0.4)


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


# ───────────────────────────── the crash ─────────────────────────────
@sfx('gasp', db=-3)
def gasp():
    """The quarter second before contact: air rushing the wrong way."""
    n = secs(0.27); u = tline(n) / tline(n)[-1]; return fade(svf(noise(n, 195), 300 + 3800 * u ** 2, 1.2, 'bp') * u ** 2.6 + 0.35 * np.sin(TAU * np.cumsum(70 + 130 * u ** 2) / SR) * u ** 2, 0.01, 0.006)


@sfx('whistle1', db=-6)
def whistle1(s=971, a=1500, b=3900):
    n = secs(1.05); f = expseg(n, [(0, a), (0.55, b), (1.05, b * 0.82)]) * (1 + 0.012 * np.sin(TAU * 31 * tline(n))); return (np.sin(TAU * np.cumsum(f) / SR) + 0.25 * np.sin(TAU * 2 * np.cumsum(f) / SR) + 0.45 * svf(rng(s).standard_normal(n), f, 7, 'bp')) * seg(n, [(0, 0), (0.05, 0.8), (0.6, 1), (1.05, 0)]) * (0.85 + 0.15 * np.sin(TAU * 58 * tline(n)))


@sfx('whistle2', db=-6)
def whistle2(): return whistle1(977, 3400, 1900)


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


@sfx('return', stereo=True, db=-1)
def ret():
    """Time coming back."""
    n = secs(1.05); e = expseg(n, [(0, 0.01), (0.52, 1), (0.62, 0.4), (1.05, 0.004)]); c = expseg(n, [(0, 180), (0.52, 6500), (1.05, 900)]); th = np.zeros(n); add(th, sub(secs(0.4), 120, 44, 0.05, 0.12), 0.5, 0.6)
    return np.tanh(np.array([svf(noise(n, 1061 + k), c * (1 + 0.15 * k), 1.0) * e + th for k in range(2)]) * 1.1)


# ───────────────────────────── the bill ─────────────────────────────
@sfx('womp', db=-2)
def womp():
    """Half multiplier. A trombone has opinions."""
    x = np.zeros(secs(1.75))
    for at, f, d in [(0, 311.1, 0.3), (0.32, 293.7, 0.3), (0.64, 277.2, 0.3), (0.96, 261.6, 0.78)]:
        n = secs(d); t = tline(n); fr = f * (1 - 0.035 * np.exp(-t / 0.03)) * (1 + 0.013 * np.sin(TAU * 5.6 * t) * np.clip(t / 0.25 - 0.5, 0, 1)) * (1 - 0.06 * np.clip((t - 0.35) / 0.43, 0, 1) if d > 0.5 else 1); e = seg(n, [(0, 0), (0.035, 1), (d * 0.7, 0.75), (d, 0)])
        wah = 380 + 1250 * np.sin(np.pi * np.clip(t / d, 0, 1)) ** 0.8; add(x, np.tanh(svf(osc(fr, 'saw') * 1.3, wah, 2.6) * e * 1.3), at)
    return x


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
