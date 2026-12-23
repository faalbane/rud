"""What passes by on the way down, a different thing in every place, and who is talking on the radio meanwhile. Nobody, in fact: the words are missing."""
import numpy as np
from dsp import SR, TAU, addc, bp, circ, crack, curve, db, echoes, exp_env, expseg, fade, hp, lap, lp, modes, noise, osc, rng, secs, seg, sub, svf, tline
from crash import takes, warm
from real import air, body, pile, rec, shape
from sfx import SFX, sfx


# ───────────────────────────── passing ─────────────────────────────
def whoosh(seed, d, dark):
    """A tower, seen from a rocket: it comes, it is there, and the pitch falls as it goes."""
    n = secs(d); t = tline(n); u = (t - d * 0.38) / (d * 0.16); near = 1 / (1 + u * u); bend = 1 - 0.42 * np.tanh(u * 1.2)
    x = svf(noise(n, seed), dark * 900 * bend * (0.5 + near), 0.9) + 0.8 * svf(noise(n, seed + 1), dark * 2300 * bend, 1.6, 'bp'); flap = 1 + 0.5 * np.sin(TAU * np.cumsum(38 * bend) / SR) * near
    return fade(np.tanh(x / x.std() * 0.5 * near ** 1.3 * flap) + 0.5 * np.sin(TAU * np.cumsum(70 * bend) / SR) * near ** 2, 0.03, 0.1)


takes('whoosh', [lambda: whoosh(7001, 0.55, 1.0), lambda: whoosh(7011, 0.7, 0.75), lambda: whoosh(7021, 0.42, 1.35)], db=-1)
takes('gull', [lambda: fade(hp(rec('seagull_ambient_6', 1.0, 0.0, 1.0), 900), 0.02, 0.2), lambda: fade(hp(rec('seagull_ambient_7', 0.94, 0.0, 0.9), 900), 0.02, 0.2)], db=-5)


@sfx('foghorn', db=-2)
def foghorn():
    """Something with forty thousand tonnes and the right of way."""
    n = secs(2.1); x = rec('foghorn_kinda_gross', 0.94, 0, 1.75); x = np.pad(x, (0, max(0, n - len(x))))[:n]; return fade(echoes(np.tanh(x * 1.8) + 0.7 * bp(np.tanh(x * 6), 420, 1800), [(0.21, 0.35, 900), (0.47, 0.22, 600)])[:n], 0.06, 0.5)


@sfx('church', db=-3)
def church():
    """It strikes the hour. Which one, nobody is there to ask."""
    n = secs(2.4); e = np.zeros(n); k = secs(0.004); e[:k] = rng(7101).standard_normal(k); f0 = 233.0
    x = modes(e, f0 * np.array([0.5, 1.0, 1.19, 1.5, 2.0, 2.52, 2.67, 3.01, 4.15, 5.43, 6.79]), [2.2, 1.5, 1.1, 0.8, 0.9, 0.5, 0.45, 0.4, 0.25, 0.16, 0.1], [0.5, 0.8, 0.9, 0.5, 1.0, 0.5, 0.45, 0.5, 0.4, 0.3, 0.22]); clap = rec('bfh1_metal_hit_03', 0.7, tau=0.03)
    y = x / np.abs(x).max(); y[:len(clap)] += clap[:n] * 0.5; return fade(y, 0, 0.7)


@sfx('cowbells', db=-6)
def cowbells():
    """Left on a fence. In August even the cows have somewhere better to be."""
    n = secs(2.2); r = rng(7201); out = np.zeros(n)
    for f0, t0 in ((610, 0.0), (742, 0.13), (505, 0.31)):
        t = t0
        while t < 1.8:
            k = secs(0.35); e = np.zeros(k); e[:40] = r.standard_normal(40); g = r.uniform(0.3, 1); y = modes(e, f0 * np.array([1, 1.51, 2.37, 3.4, 4.6]), [0.09, 0.07, 0.05, 0.03, 0.02], [1, 0.8, 0.6, 0.45, 0.3]); y = np.tanh(y / np.abs(y).max() * 1.6); i = secs(t); m = min(k, n - i); out[i:i + m] += y[:m] * g; t += r.uniform(0.16, 0.5)
    return fade(out, 0.002, 0.3)


@sfx('crossing', db=-5)
def crossing():
    """A level crossing that stays closed: two bells, always the same two."""
    n = secs(2.0); out = np.zeros(n)
    for i in range(5):
        k = secs(0.5); t = tline(k); f = 698.5 if i % 2 == 0 else 659.3; y = sum(np.sin(TAU * f * m * t) * np.exp(-t / q) * g for m, q, g in ((1, 0.16, 1), (1.012, 0.16, 0.5), (2.74, 0.05, 0.5), (5.1, 0.02, 0.35))) * (1 - np.exp(-t / 0.001)); j = secs(i * 0.36); m = min(k, n - j); out[j:j + m] += y[:m]
    return fade(np.tanh(bp(out, 380, 5200, 1) * 1.6), 0, 0.2)


@sfx('train', db=-2)
def train():
    """The elevated line, empty, on time: two axles and two axles, over every joint."""
    n = secs(2.3); r = rng(7301); L = []; bed = noise(n, 7302, curve((40, -8), (90, 0), (240, -3), (700, -8), (2600, -14), (8000, -30))) * seg(n, [(0, 0), (0.4, 0.7), (1.0, 1), (1.7, 0.8), (2.3, 0)])
    for i in range(5):
        for a in (0.0, 0.085, 0.24, 0.325): t = 0.1 + i * 0.44 + a; q = 1.08 - 0.09 * t; g = -2 - 9 * abs(t - 1.05); L += [(rec('metal_hit_03' if a in (0.0, 0.24) else 'metal_hit_01', 0.55 * q, tau=0.05, hold=0.01), t, g), (rec('slam_01', 0.6 * q, tau=0.05, hold=0.01), t, g + 1)]
    sing = svf(noise(n, 7303), 2900 - 500 * tline(n) / 2.3, 18, 'bp'); return fade(warm(pile(n, *L) * 0.9 + bed * 0.22 + sing / sing.std() * 0.03 * seg(n, [(0, 0), (0.9, 1), (2.3, 0)]), 1.4), 0.05, 0.4)


@sfx('surf', loop=True, db=-3)
def surf():
    """Water, as far as anybody can see."""
    n = secs(4.6); T = n / SR; t = tline(n); x = noise(n, 7401, curve((40, -9), (110, 0), (420, -2), (1500, -7), (5000, -15), (12000, -26))) * (0.55 + 0.45 * np.sin(TAU * 2 * t / T) ** 2 * (0.6 + 0.4 * np.sin(TAU * t / T + 1)))
    w = rec('wave_02_cc0_18363__jasinski__alkaibeach', 1.0); k = min(len(w), n); w = fade(w[:k], 0.3, 0.6); addc(x, w / (w.std() + 1e-9), secs(0.4), 0.55); addc(x, w / (w.std() + 1e-9), secs(2.7), 0.4); return np.tanh(x * 0.42)


# ───────────────────────────── somebody else's evening ─────────────────────────────
def chatter(seed, d):
    """Mission control, through four hundred kilometres and a cheap loudspeaker: a voice's melody without a single word in it, between two tones."""
    r = rng(seed); n = secs(d); f0, a, F1, F2 = np.full(n, 105.0), np.zeros(n), np.full(n, 500.0), np.full(n, 1500.0); t = 0.02; base = r.uniform(98, 128)
    while t < d - 0.12:
        k = r.uniform(0.07, 0.17); i, j = secs(t), min(n, secs(t + k)); m = j - i
        if m < 64: break
        u = np.linspace(0, 1, m); f0[i:j] = base * (1.12 - 0.3 * t / d) * (1 + r.uniform(-0.08, 0.12) * (1 - u)); a[i:j] = np.sin(np.pi * np.clip(u * 1.15, 0, 1)) ** 0.6 * r.uniform(0.5, 1); F1[i:j] = r.uniform(290, 760) * (1 + r.uniform(-0.2, 0.2) * u); F2[i:j] = r.uniform(950, 2250) * (1 + r.uniform(-0.25, 0.25) * u); t += k + (r.uniform(0.0, 0.03) if r.random() < 0.8 else r.uniform(0.1, 0.22))
    a = lp(a, 45, 1); g = osc(f0, 'saw') + 0.25 * r.standard_normal(n); F1, F2 = lp(F1, 30, 1), lp(F2, 30, 1); return (svf(g, np.clip(F1, 200, 1200), 5, 'bp') + 0.55 * svf(g, np.clip(F2, 700, 2800), 7, 'bp') + 0.16 * svf(g, 2700, 6, 'bp')) * a


def radio(seed, d):
    n = secs(d + 0.62); talk = chatter(seed, d); out = np.zeros(n); i = secs(0.3); out[i:i + len(talk)] += talk / np.abs(talk).max() * 0.8; hiss = noise(n, seed + 9, curve((300, -9), (900, 0), (2600, 0), (4200, -18))); out += hiss * 0.045 * seg(n, [(0, 0), (0.18, 0), (0.2, 1), (d + 0.33, 1), (d + 0.35, 0), (d + 0.62, 0)])
    for at, f in ((0.0, 2525), (d + 0.4, 2475)): k = secs(0.17); out[secs(at):secs(at) + k] += fade(np.sin(TAU * f * tline(k)), 0.006, 0.01) * 0.22
    return fade(bp(np.tanh(bp(out, 380, 2900, 2) * 2.6), 340, 3200, 2), 0.002, 0.03)


takes('radio', [lambda: radio(7501, 1.1), lambda: radio(7511, 1.55), lambda: radio(7521, 0.7)], db=-6)
