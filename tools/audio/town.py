"""What passes by on the way down, a different thing in every place, and who is talking on the radio meanwhile. Nobody, in fact: the words are missing."""
import numpy as np
from dsp import SR, TAU, bp, curve, db, fade, hp, lp, noise, osc, rng, secs, seg, svf, tline
from crash import takes, warm
from real import pile, rec
from sfx import sfx


# ───────────────────────────── passing ─────────────────────────────
def whoosh(seed, d, dark):
    """A tower, seen from a rocket: it comes, it is there, and the pitch falls as it goes."""
    n = secs(d); t = tline(n); u = (t - d * 0.38) / (d * 0.16); near = 1 / (1 + u * u); bend = 1 - 0.42 * np.tanh(u * 1.2)
    x = svf(noise(n, seed), dark * 900 * bend * (0.5 + near), 0.9) + 0.8 * svf(noise(n, seed + 1), dark * 2300 * bend, 1.6, 'bp'); flap = 1 + 0.5 * np.sin(TAU * np.cumsum(38 * bend) / SR) * near
    return fade(np.tanh(x / x.std() * 0.5 * near ** 1.3 * flap) + 0.5 * np.sin(TAU * np.cumsum(70 * bend) / SR) * near ** 2, 0.03, 0.1)


takes('gull', [lambda: fade(hp(rec('seagull_ambient_7', 0.868), 670), 0.02, 0.2), lambda: fade(hp(rec('seagull_ambient_7', 1.108)[:secs(0.725)], 1175), 0.02, 0.2)], db=-5)


@sfx('crossing', db=-5)
def crossing():
    """A level crossing that stays closed, and the bell that says so."""
    n = secs(2.4); L = []
    for i in range(5): L += [(rec('bell', 0.569, tau=0.374), i * 0.438, 0), (rec('metal_04', 0.558, tau=0.187), i * 0.438, -14.5)]
    return fade(hp(warm(pile(n, *L), 1.2), 232), 0, 0.3)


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
