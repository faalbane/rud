"""Everything around the crash that has to sound like a thing instead of like a computer: the launch, the crashbreaker, the heart, the counting and the paperwork."""
import numpy as np
from dsp import SR, TAU, circ, crack, curve, db, echoes, exp_env, expseg, fade, grains, hp, lp, noise, norm, osc, rng, sat, secs, seg, sub, svf, tline
from crash import street, takes, two, warm
from real import air, body, pile, rec, shape
from sfx import SFX, sfx


def crackle(n, seed, rate, fall):
    """Rocket crackle: single pressure fronts, close together at first."""
    def shock(r): k = secs(r.uniform(0.004, 0.012)); t = tline(k); return np.exp(-t / r.uniform(0.0007, 0.0024)) - 0.35 * np.exp(-t / 0.005), r.lognormal(-0.2, 0.8)
    return circ(grains(n, seed, rate, shock, False, lambda t: np.exp(-t / fall)), curve((90, -24), (300, -3), (1200, 0), (6000, -3), (14000, -12)))


# ───────────────────────────── leaving ─────────────────────────────
@sfx('launch', stereo=True, db=4)
def launch():
    """Valves, a spark, and then nine engines agree with each other."""
    n = secs(3.4); t = tline(n); on = 0.16
    pre = pile(n, (rec('sfx100v2_air_02', 0.9, tau=0.1, hold=0.12), 0, -9, -0.2), (rec('switch_on', 0.8, tau=0.08), 0, -6, 0.2), (rec('ignition', 0.9, 0.1, 0.4), 0.02, -5, 0))
    front = pile(n, (crack(secs(0.05), 6001, 0.011, 6), on, 1, -0.2), (rec('shot_02', 0.7, tau=0.09, hold=0.03), on, 4, 0.4), (rec('cannon_fire_0', 0.9, tau=0.3, hold=0.1), on, 5, 0), (body(140, 44, 0.08, 0.16, 0.8, 3), on, 3, 0), (rec('bang_05', 0.6, tau=0.25, hold=0.05), on, 1, -0.4))
    e = np.interp(t, [0, on, on + 0.05, 0.5, 1.1, 3.4], [0, 0, 0.85, 1, 0.62, 0.0]) ** 1.2
    def side(c):
        low = noise(n, 6010 + c, curve((20, -14), (42, 0), (120, 0), (300, -4), (900, -10), (3000, -18), (9000, -30))); flut = np.clip(1 + 0.45 * noise(n, 6020 + c, curve((3, -6), (11, 0), (30, 0), (60, -20))), 0.2, 2.4)
        pops = crackle(n, 6030 + c, 260, 2.2); hiss = noise(n, 6040 + c, curve((900, -20), (3000, 0), (8000, -6), (14000, -20)))
        return np.tanh((low * flut * 0.42 + 0.3 * pops / (pops.std() + 1e-9) * 0.8 + 0.09 * hiss * flut) * e * 1.5)
    flame = pile(n, (rec('flame_0', 0.7, tau=0.8, hold=0.4), on, -2, -0.5), (rec('flame_0', 0.55, tau=0.8, hold=0.5), on + 0.12, -3, 0.5), (rec('ignition', 0.62, 0.2, tau=0.9, hold=0.7), on, -5, 0))
    return fade(warm(pre + front * 0.6 + two(n, side) * 0.62 + flame * 0.6, 1.4) + street(n, 6050, 1.0) * 0.03, 0, 1.2)


@sfx('ignite', db=1)
def ignite():
    """The same, already warm."""
    n = secs(1.1); return fade(warm(pile(n, (crack(secs(0.03), 6101, 0.006, 5), 0, -3), (rec('shot_03', 0.7, tau=0.06, hold=0.02), 0, 0), (body(150, 52, 0.05, 0.09, 0.4, 2.6), 0, 0), (air(0.8, 0.16, 6102, 60, 260), 0, -1), (rec('flame_0', 0.8, tau=0.35, hold=0.25), 0.01, 2), (rec('ignition', 0.75, 0.25, tau=0.35, hold=0.15), 0.01, -2)), 1.5), 0, 0.3)


# ───────────────────────────── the button ─────────────────────────────
@sfx('breaker', stereo=True, db=4)
def breaker():
    """Everything within reach is sucked in for the twentieth of a second, and then it is not."""
    n = secs(3.2); on = 0.07; back = lambda *a, **k: np.flip(rec(*a, **k))
    s1, s2 = back('explosion_1', 1.2, tau=0.04), back('bfh1_breaking_02', 1.1, tau=0.03); cut = secs(on - 0.004)
    suck = pile(n, (s1[-cut:], 0, -3, -0.5), (s2[-cut:], 0, -4, 0.5))
    front = pile(n, (crack(secs(0.06), 6201, 0.013, 7), on, 3, 0), (rec('shot_02', 0.62, tau=0.1, hold=0.03), on, 5, -0.4), (rec('explosion_1', 0.85, tau=0.35, hold=0.12), on, 5, 0.3), (rec('chunky_explosion', 0.8, tau=0.4, hold=0.15), on + 0.004, 3, -0.3), (rec('bang_03', 0.55, tau=0.3, hold=0.06), on, 2, 0.5), (rec('bfh1_breaking_01', 0.6, tau=0.3, hold=0.05), on + 0.01, 1, -0.6), (rec('bfh1_metal_hit_06', 0.75, tau=0.16, hold=0.04, hp=700), on, 5, 0.2), (rec('shot_01', 0.8, tau=0.12, hold=0.03, hp=900), on + 0.002, 5, -0.2))
    mass = pile(n, (body(230, 36, 0.13, 0.34, 1.6, 3.4), on, 4, 0), (air(2.0, 0.42, 6210, 52, 190), on, 2, -0.4), (air(2.0, 0.5, 6211, 40, 150), on, 2, 0.4))
    rest = pile(n, (rec('explosion1_0', 0.55, tau=0.7, lp=3200), on + 0.05, -3, -0.6), (rec('cannon_04', 0.42, tau=0.8, lp=2200), on + 0.1, -3, 0.6), (rec('bfh1_metal_falling_02', 0.6, tau=0.7, hold=0.3), on + 0.28, -8, 0.5), (rec('bfh1_glass_falling_02', 0.8, tau=0.7, hold=0.3), on + 0.34, -9, -0.5), (rec('bfh1_falling_04', 0.6, tau=0.7, hold=0.4), on + 0.4, -7, 0))
    x = warm(front * 0.85 + mass * 0.7, 1.7) + rest * 0.6; x = shape(x, (0, 0), (on + 0.16, 0), (on + 0.4, -5), (on + 1.0, -11), (3.2, -28)); return fade(np.tanh((x + suck * 0.9) * 1.05) + street(n, 6220, 1.0) * 0.05, 0.002, 0.6)


# ───────────────────────────── slow motion ─────────────────────────────
@sfx('pulse')
def pulse():
    """Yours. Two valves: the low half for headphones, the knock of it for a telephone."""
    n = secs(0.62); x = np.zeros(n)
    for at, f, g in ((0.0, 1.0, 1.0), (0.21, 1.16, 0.72)):
        k = secs(0.3); t = tline(k); low = np.sin(TAU * np.cumsum((46 + 34 * np.exp(-t / 0.03)) * f) / SR) * np.exp(-t / 0.075) * (1 - np.exp(-t / 0.006)); knock = lp(hp(rng(6301 + int(f * 50)).standard_normal(k) * np.exp(-t / 0.013), 230, 2), 620, 2)
        i = secs(at); x[i:i + k] += (np.tanh(low * 1.8) + 1.1 * knock / np.abs(knock).max())[:n - i] * g
    return fade(x, 0, 0.08)


# ───────────────────────────── the paperwork ─────────────────────────────
@sfx('stamp', db=1, pack='fx')
def stamp():
    """Rubber, desk, and the pens on it."""
    n = secs(0.42); return fade(warm(pile(n, (body(170, 74, 0.02, 0.035, 0.2, 2.6), 0, 0), (rec('bfh1_wood_hit_01', 0.8, tau=0.06, hold=0.02), 0, 3), (rec('slam_01', 0.85, tau=0.05, hold=0.02), 0, 1), (rec('paper_02', 1.0, 0.1, tau=0.05), 0.002, -4), (rec('keys_03', 1.1, tau=0.07), 0.035, -14)), 1.5), 0, 0.1)


@sfx('slam', stereo=True, db=2)
def slam():
    """The final amount falls out of the sky onto the counter: a drawer, a bell, and all the coins jump."""
    n = secs(2.4); front = pile(n, (crack(secs(0.03), 6401, 0.006, 5), 0, -2, 0), (body(150, 46, 0.05, 0.13, 0.6, 3), 0, 3, 0), (rec('metal_slam_01', 0.6, tau=0.13, hold=0.05), 0, 4, -0.3), (rec('slam_06', 0.6, tau=0.12, hold=0.04), 0, 3, 0.3), (rec('bfh1_metal_hit_02', 0.5, tau=0.12, hold=0.04), 0.002, 1, 0), (air(1.2, 0.2, 6402, 55, 200), 0, 0, 0))
    coins = pile(n, *[(rec(f, q, tau=0.25), a, g, p) for f, q, a, g, p in (('coin_10', 0.42, 0.07, -6, -0.6), ('coin_12', 0.38, 0.13, -7, 0.6), ('coin_5', 0.45, 0.2, -9, 0.2), ('coin_8', 0.5, 0.31, -12, -0.3))], (rec('coin_drop', 0.75, tau=0.4), 0.16, -9, 0.4), (rec('bell_ding2', 0.75, tau=0.7), 0.012, -9, 0))
    x = warm(front, 1.6); return fade(shape(x, (0, 0), (0.12, 0), (0.4, -7), (2.4, -26)) + coins * 0.75 + street(n, 6410, 0.7) * 0.035, 0, 0.4)


def key(seed, a, q, at): return fade(rec(a, q, at, 0.055, hp=500, tau=0.02, hold=0.012), 0, 0.02)


# One digit further: three keys of a real machine, so that forty of them in a row are a counter and not a cricket.
takes('tick', [lambda: key(1, 'typewriter3', 1.25, 0.0), lambda: key(2, 'typewriter6', 1.15, 0.0), lambda: key(3, 'typewriter8', 1.35, 0.0)], db=-6, pack='fx')


@sfx('cash', db=-1, pack='fx')
def cash():
    """The drawer opens, the bell says so."""
    n = secs(1.05); return fade(pile(n, (rec('metal_open_01', 1.25, tau=0.05, hold=0.03), 0, -3), (rec('bell_ding2', 1.12, tau=0.32), 0.045, 1), (rec('bell_ding4', 1.5, tau=0.22), 0.05, -6), (rec('coin_10', 0.5, tau=0.12), 0.09, -7), (rec('coin_drop', 0.9, tau=0.2), 0.14, -9), (rec('coin_12', 0.46, tau=0.12), 0.2, -10)), 0, 0.25)


takes('coin', [lambda: fade(pile(secs(0.45), (rec('coin_drop', 0.95, tau=0.12), 0, 0), (rec('coin_5', 0.5, tau=0.08), 0.02, -4)), 0, 0.1), lambda: fade(pile(secs(0.45), (rec('coin_10', 0.48, tau=0.13), 0, 0), (rec('coin_drop', 1.1, tau=0.1), 0.03, -4)), 0, 0.1), lambda: fade(pile(secs(0.45), (rec('coin_12', 0.44, tau=0.13), 0, 0), (rec('coin_8', 0.55, tau=0.1), 0.04, -2)), 0, 0.1)], db=-4, pack='fx')


@sfx('printer', db=-4, pack='fx')
def printer():
    """A till that has been printing this customer's receipts for years, and the tear at the end."""
    n = secs(1.95); r = rng(6501); L = []; t = 0.0; keys = ['typewriter1', 'typewriter2', 'typewriter3', 'typewriter5', 'typewriter8']
    while t < 1.3:
        for _ in range(r.integers(5, 9)): L.append((fade(rec(keys[r.integers(5)], r.uniform(1.3, 1.6), 0.0, 0.05, hp=600), 0, 0.02), t, r.uniform(-4, 0))); t += 0.034
        L.append((rec('typewriter7', 1.5, 0.0, 0.09, hp=300), t, -3)); t += 0.075
    motor = noise(n, 6502, curve((300, -16), (900, -4), (1500, 0), (3000, -10), (8000, -24))) * (0.6 + 0.4 * np.sign(np.sin(TAU * 58 * tline(n)))) * seg(n, [(0, 0), (0.02, 1), (1.3, 1), (1.34, 0), (1.95, 0)])
    return fade(pile(n, *L) + motor * 0.03 + pile(n, (rec('paper_04', 1.0, tau=0.2, hold=0.2), 1.42, 2), (rec('paper_03', 1.2, tau=0.15, hold=0.15), 1.45, 0)), 0, 0.1)


@sfx('click', db=-4, pack='fx')
def click():
    """A switch in a cockpit that has been pressed before."""
    n = secs(0.12); return fade(pile(n, (rec('sfx100v2_switch_01', 0.9, tau=0.03, hold=0.015), 0, 0), (body(420, 190, 0.008, 0.012, 0.06, 1.6), 0, -4), (rec('switch_01', 0.8, tau=0.02), 0.012, -8)), 0, 0.03)


@sfx('hover', db=-13, pack='fx')
def hover(): return fade(rec('switch_02', 1.4, 0, 0.05, hp=700, tau=0.012, hold=0.006), 0, 0.02)
