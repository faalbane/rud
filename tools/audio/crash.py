"""The crash. Recordings (real.py) carry the grain of steel, glass, stone and wood, synthesis the weight under it. Two rules: the loudest moment is the first one, and a third of a second later there is room for the next."""
import numpy as np
from dsp import SR, bp, crack, curve, db, echoes, exp_env, fade, hp, lp, noise, norm, rng, secs, seg, sub, tline
from real import air, body, pile, rec, shape
from sfx import SFX, sfx


def takes(name, fns, db=0.0, pack=None):
    for k, fn in enumerate(fns): SFX[f'{name}{k + 1}'] = dict(fn=fn, loop=False, stereo=False, db=db, pack=pack)


def warm(x, drive=1.5): return np.tanh(x * drive) / np.tanh(drive)
def two(n, f): return np.array([f(0)[:n], f(1)[:n]])


def street(n, seed, tau=0.8, lo=2200):
    """What the houses send back: two different walls, left and right."""
    return two(n, lambda c: lp(noise(n, seed + c, curve((40, -6), (120, 0), (500, -3), (2500, -14))), lo) * seg(n, [(0, 0), (0.09, 0), (0.2 + 0.05 * c, 1), (n / SR, 1)]) * exp_env(n, tau) * np.clip(1 + 0.7 * noise(n, seed + 5 + c, curve((1, 0), (7, 0), (16, -20))), 0.15, 3))


# ───────────────────────────── the second everybody came for ─────────────────────────────
@sfx('impact', stereo=True, db=5)
def impact():
    """Dry and enormous. Steel, glass and stone are separate and laid over it by what was hit."""
    n = secs(3.0)
    front = pile(n, (crack(secs(0.05), 3001, 0.009, 6), 0, -2, -0.2), (crack(secs(0.05), 3002, 0.012, 6), 0.0006, -2, 0.2), (rec('shot_02', 0.8, tau=0.07, hold=0.02), 0, 5, -0.4), (rec('bfh1_hit_01', 0.7, tau=0.09, hold=0.02), 0, 5, 0.4), (rec('qubodup_crash', 0.55, tau=0.12, hold=0.04, hp=300), 0, 3, -0.2), (rec('bfh1_breaking_02', 0.6, tau=0.12, hold=0.03, hp=500), 0.004, 3, 0.3), (rec('bfh1_metal_hit_06', 0.62, tau=0.09, hold=0.03), 0.002, 3, 0))
    mass = pile(n, (body(190, 47, 0.05, 0.1, 0.5, 3.2), 0, 2, 0), (air(1.2, 0.22, 3010, 62, 240), 0.002, 1, -0.3), (air(1.2, 0.26, 3011, 48, 200), 0.004, 1, 0.3), (rec('cannon_01', 0.62, tau=0.13, hold=0.05), 0, 4, -0.15), (rec('bfh1_metal_hit_02', 0.4, tau=0.12, hold=0.06), 0.003, 2, 0.2), (rec('slam_06', 0.5, tau=0.16, hold=0.04), 0.004, 1, 0))
    rest = pile(n, (rec('cannon_04', 0.5, tau=0.5, lp=2600), 0.05, -4, -0.6), (rec('explosion1_0', 0.62, tau=0.5, lp=3000), 0.06, -6, 0.6), (rec('metal_12', 0.45, tau=0.9), 0.02, -10, 0.3), (air(2.6, 0.7, 3012, 42, 120, 0.1), 0.1, -9, 0))
    x = warm(front * 0.8 + mass, 1.7) * 0.95 + rest * 0.7
    x = shape(x, (0, 0), (0.085, 0), (0.16, -4), (0.3, -8), (0.6, -12), (1.2, -16), (3.0, -30)) + street(n, 3020, 0.75) * 0.05
    return fade(np.tanh(x * 1.1), 0, 0.5)


def rend(seed, parts, d=1.5):
    """Something large made of steel is taken apart: single tears, each one duller."""
    n = secs(d); r = rng(seed); L = [(rec(f, q, tau=t, hold=h), a, g, p) for f, q, t, h, a, g, p in parts]; x = pile(n, *L); return fade(warm(x, 1.3), 0, 0.25)


@sfx('rend1', stereo=True, db=0)
def rend1(): return rend(1, [('metal_falling_01', 0.55, 0.5, 0.3, 0, 0, -0.3), ('bfh1_metal_falling_01', 0.42, 0.6, 0.5, 0.05, 2, 0.5), ('metal_sheet_03', 0.5, 0.4, 0.3, 0.28, 0, -0.6), ('qubodup_crash', 0.6, 0.3, 0.05, 0.12, 0, 0.2), ('metal_open_01', 0.42, 0.5, 0.3, 0.5, -3, 0.6)])
@sfx('rend2', stereo=True, db=0)
def rend2(): return rend(2, [('bfh1_metal_falling_02', 0.5, 0.5, 0.3, 0, 1, 0.3), ('metal_sheet_06', 0.42, 0.5, 0.35, 0.06, 0, -0.6), ('impactcrunch05', 0.62, 0.5, 0.6, 0, 0, 0.1), ('metal_slam_01', 0.6, 0.3, 0.1, 0.42, 0, 0.6), ('metal_falling_01', 0.4, 0.6, 0.5, 0.3, -4, -0.4)])


@sfx('shatter', stereo=True, db=-1)
def shatter():
    """Forty windows, then the long rain of what they were made of."""
    n = secs(2.4); r = rng(77); names = [f'bfh1_glass_breaking_0{k}' for k in (1, 2, 3, 4, 5)] + [f'bfh1_glass_falling_0{k}' for k in (1, 2, 3, 4)] + ['glass_breaking', 'ledasluzta33', 'ledasluzta5']; L = []
    for i in range(46): t = 0.0 if i < 5 else r.exponential(0.38); L.append((rec(names[r.integers(len(names))], r.uniform(0.62, 1.15), tau=r.uniform(0.12, 0.4), hp=500), min(t, 1.9), -2 - 9 * t + r.uniform(-5, 1) if i >= 5 else 2, r.uniform(-0.95, 0.95)))
    return fade(warm(pile(n, *L) * 0.7, 1.3), 0, 0.4)


@sfx('rubble', stereo=True, db=0)
def rubble():
    """A storey and a half lands in the street."""
    n = secs(2.6); r = rng(91); L = [(rec('boulder_drop_0', 0.7, tau=0.4), 0, 3, 0), (rec('cave_in___starninjas_0', 0.8, 0.3, tau=0.9, hold=0.3), 0.04, -2, -0.4), (rec('cave_in___starninjas_0', 0.62, 1.4, tau=0.9, hold=0.3), 0.1, -3, 0.5), (rec('bfh1_falling_04', 0.55, tau=0.7, hold=0.4), 0.03, 0, 0.2)]
    for i in range(16): t = 0.08 + r.exponential(0.5); L.append((rec(['bfh1_rock_falling_01', 'bfh1_rock_falling_02', 'bfh1_rock_falling_03', 'bfh1_rock_breaking_01', 'rock_break_0'][i % 5], r.uniform(0.42, 0.8), tau=0.3), min(t, 2.0), -3 - 4 * t + r.uniform(-4, 2), r.uniform(-0.9, 0.9)))
    return fade(warm(pile(n, *L), 1.2), 0, 0.5)


# ───────────────────────────── cars ─────────────────────────────
def car(seed, thump, sheet, trim, low=1.0):
    """Mass, folding sheet, something small that comes off: one sound, half a second."""
    n = secs(0.62); r = rng(seed); a = r.uniform(0.02, 0.045)
    x = pile(n, (body(170 * low, 62 * low, 0.022, 0.035, 0.2, 2.6), 0, -4), (air(0.4, 0.07, seed, 90 * low, 320), 0, -5), (crack(secs(0.03), seed, 0.004, 5), 0, -9), (rec(thump, r.uniform(0.62, 0.78), tau=0.07, hold=0.03), 0, 0), (rec(sheet[0], r.uniform(0.66, 0.85), tau=0.09, hold=0.05), 0.001, 2), (rec(sheet[1], r.uniform(0.6, 0.8), tau=0.09, hold=0.04), a, 0), (rec(sheet[2], r.uniform(0.7, 0.95), tau=0.12, hold=0.04), a + r.uniform(0.05, 0.1), -4), (rec(trim, r.uniform(0.85, 1.1), tau=0.16), 0.03, -7))
    return fade(shape(warm(x, 1.5), (0, 0), (0.12, 0), (0.3, -8), (0.62, -22)), 0, 0.12)


takes('crunch', [lambda: car(4001, 'car_hood_close', ('metal_sheet_01', 'qubodup_crash', 'metal_sheet_04'), 'bfh1_glass_breaking_03'), lambda: car(4002, 'slam_01', ('bfh1_metal_hit_03', 'metal_sheet_05', 'metal_close_01'), 'bfh1_glass_falling_01'),
                 lambda: car(4003, 'door_close_01', ('metal_hit_03', 'bfh1_metal_hit_06', 'metal_sheet_02'), 'bfh1_glass_breaking_02'), lambda: car(4004, 'slam_07', ('qubodup_crash', 'metal_sheet_06', 'metal_06'), 'bfh1_glass_falling_04'), lambda: car(4005, 'car_door_close', ('metal_slam_01', 'bfh1_metal_hit_03', 'metal_hit_01'), 'bfh1_glass_breaking_05')], db=0)


def panel(seed, a, b):
    """The second and third time: no glass left, no mass behind it, only sheet."""
    n = secs(0.42); r = rng(seed); x = pile(n, (rec(a, r.uniform(0.72, 0.9), tau=0.07, hold=0.03), 0, 2), (rec(b, r.uniform(0.65, 0.85), tau=0.06, hold=0.02), r.uniform(0.02, 0.05), 0), (body(210, 95, 0.02, 0.03, 0.15, 2), 0, -7)); return fade(warm(x, 1.4), 0, 0.12)


takes('fold', [lambda: panel(4101, 'metal_sheet_02', 'metal_hit_01'), lambda: panel(4102, 'metal_sheet_05', 'bfh1_metal_falling_03'), lambda: panel(4103, 'bfh1_metal_hit_03', 'metal_sheet_04'), lambda: panel(4104, 'metal_hit_03', 'misc_13')], db=-1)


def truck(seed, a, b, c):
    """Buses, tankers, anything with an axle too many: an octave lower, and hollow."""
    n = secs(1.05); r = rng(seed); x = pile(n, (body(120, 44, 0.04, 0.06, 0.3, 2.6), 0, -3), (air(0.8, 0.14, seed, 66, 260), 0, -2), (rec(a, r.uniform(0.42, 0.52), tau=0.16, hold=0.06), 0, 3), (rec(b, r.uniform(0.44, 0.55), tau=0.2, hold=0.08), 0.004, 2), (rec(c, r.uniform(0.5, 0.62), tau=0.2, hold=0.1), 0.07, 0), (rec('metal_sheet_01', 0.7, tau=0.07), 0, 0), (crack(secs(0.03), seed, 0.005, 5), 0, -9))
    return fade(shape(warm(x, 1.5), (0, 0), (0.16, 0), (0.45, -8), (1.05, -22)), 0, 0.2)


takes('truck', [lambda: truck(4201, 'metal_08', 'metal_sheet_06', 'bfh1_metal_falling_02'), lambda: truck(4202, 'metal_09', 'metal_slam_01', 'metal_falling_01'), lambda: truck(4203, 'slam_03', 'metal_sheet_03', 'bfh1_metal_falling_01')], db=1)


def thud(seed, a, f):
    n = secs(0.45); x = pile(n, (body(f, f * 0.42, 0.03, 0.04, 0.2, 2.4), 0, -2), (air(0.4, 0.07, seed, 80, 300), 0, 0), (rec(a, 0.6, tau=0.07, hold=0.02), 0, 3), (rec('bfh1_hit_03', 0.6, tau=0.05), 0, 0)); return fade(warm(x, 1.4), 0, 0.12)


takes('thud', [lambda: thud(4301, 'slam_02', 150), lambda: thud(4302, 'slam_04', 135), lambda: thud(4303, 'door_close_04', 165)], db=0)


# ───────────────────────────── steel, stone, wood, glass ─────────────────────────────
takes('clang', [lambda: fade(pile(secs(0.6), (rec('metal_05', 1.0, tau=0.16), 0, 2), (rec('bfh1_metal_hit_05', 0.9, tau=0.05), 0, 0)), 0, 0.15), lambda: fade(pile(secs(0.55), (rec('metal_06', 0.9, tau=0.14), 0, 2), (rec('metal_hit_04', 0.8, tau=0.1), 0, 0)), 0, 0.15), lambda: fade(pile(secs(0.6), (rec('metal_04', 1.1, tau=0.16), 0, 2), (rec('bfh1_metal_hit_01', 0.7, tau=0.06), 0, 0)), 0, 0.15)], db=-3)


def beam(seed, a, b, q):
    """A girder: struck once, rings on, does not care."""
    n = secs(1.15); x = pile(n, (body(130, 58, 0.03, 0.04, 0.2, 2.2), 0, -5), (air(0.4, 0.07, seed, 85, 300), 0, -6), (rec(a, q, tau=0.3, hold=0.05), 0, 3), (rec(b, q * 1.2, tau=0.18, hold=0.03), 0.002, 0), (rec('bfh1_metal_hit_04', 0.7, tau=0.05), 0, -1)); return fade(warm(x, 1.3), 0, 0.3)


takes('beam', [lambda: beam(4401, 'metal_05', 'metal_07', 0.5), lambda: beam(4402, 'metal_04', 'metal_03', 0.46), lambda: beam(4403, 'metal_10', 'metal_09', 0.55)], db=-1)
takes('knock', [lambda: fade(pile(secs(0.3), (rec('bfh1_rock_falling_02', 0.85, tau=0.06), 0, 0)), 0, 0.08), lambda: fade(pile(secs(0.3), (rec('bfh1_rock_falling_08', 0.75, tau=0.06), 0, 0)), 0, 0.08), lambda: fade(pile(secs(0.3), (rec('bfh1_rock_hit_01', 0.7, tau=0.06), 0, 0), (rec('bfh1_hit_05', 0.8, tau=0.03), 0, -3)), 0, 0.08)], db=-3)


def block(seed, a, b, f):
    """A piece of wall the size of a wardrobe."""
    n = secs(0.62); r = rng(seed); x = pile(n, (body(f, f * 0.42, 0.025, 0.035, 0.2, 2.2), 0, -4), (air(0.4, 0.07, seed, 85, 320), 0, -3), (rec(a, r.uniform(0.55, 0.7), tau=0.09, hold=0.02), 0, 3), (rec(b, r.uniform(0.5, 0.66), tau=0.14), 0.012, 0), (rec('bfh1_rock_falling_05', 0.8, tau=0.12), 0.1, -8)); return fade(warm(x, 1.4), 0, 0.15)


takes('block', [lambda: block(4501, 'rock_break_0', 'bfh1_rock_breaking_01', 140), lambda: block(4502, 'bfh1_rock_breaking_01', 'bfh1_breaking_02', 155), lambda: block(4503, 'boulder_drop_0', 'bfh1_rock_falling_02', 125), lambda: block(4504, 'bfh1_hit_12', 'rock_break_0', 148)], db=-1)


def slab(seed, a, b, c, f):
    """A floor arrives: one blow, then its own crumbs."""
    n = secs(1.3); r = rng(seed); x = pile(n, (body(f, f * 0.4, 0.05, 0.06, 0.3, 2.6), 0, -3), (air(0.9, 0.16, seed, 64, 260), 0, 0), (rec(a, 0.5, tau=0.16, hold=0.05), 0, 3), (rec(b, r.uniform(0.5, 0.6), tau=0.3, hold=0.1), 0.01, 0), (rec(c, r.uniform(0.6, 0.75), tau=0.35, hold=0.1), 0.12, -7)); return fade(shape(warm(x, 1.4), (0, 0), (0.14, 0), (0.4, -7), (1.3, -20)), 0, 0.3)


takes('slab', [lambda: slab(4601, 'boulder_drop_0', 'bfh1_falling_04', 'bfh1_rock_falling_03', 110), lambda: slab(4602, 'rock_break_0', 'bfh1_breaking_01', 'bfh1_falling_01', 98), lambda: slab(4603, 'slam_03', 'bfh1_falling_05', 'bfh1_rock_falling_01', 120)], db=1)


def pour(seed, a, b, q):
    """Rubble that has not finished yet."""
    n = secs(1.9); x = pile(n, (rec(a, q, tau=0.8, hold=0.4), 0, 0), (rec(b, q * 0.9, tau=0.7, hold=0.3), 0.15, 0), (rec('cave_in___starninjas_0', 0.9 * q, 0.8, tau=0.7, hold=0.3), 0, -4)); return fade(x, 0.02, 0.5)


takes('pour', [lambda: pour(4701, 'bfh1_falling_04', 'bfh1_falling_01', 0.6), lambda: pour(4702, 'bfh1_falling_05', 'bfh1_breaking_01', 0.55)], db=-1)
takes('brick', [lambda: fade(pile(secs(0.75), (rec('bfh1_rock_falling_01', 0.8, tau=0.3), 0, 0), (rec('bfh1_hit_08', 0.7, tau=0.05), 0, 2), (body(170, 80, 0.02, 0.04, 0.2, 2), 0, -4)), 0, 0.2), lambda: fade(pile(secs(0.75), (rec('bfh1_falling_06', 0.75, tau=0.2), 0, 1), (rec('bfh1_rock_falling_09', 0.8, tau=0.25), 0.02, -2), (body(155, 76, 0.02, 0.04, 0.2, 2), 0, -4)), 0, 0.2)], db=-1)


def wood(seed, a, b, q):
    n = secs(0.5); x = pile(n, (body(180, 90, 0.02, 0.035, 0.2, 2), 0, -4), (rec(a, q, tau=0.12, hold=0.03), 0, 2), (rec(b, q * 0.9, tau=0.14, hold=0.03), 0.03, 0)); return fade(warm(x, 1.2), 0, 0.15)


takes('wood', [lambda: wood(4801, 'wood_breaking_01', 'crack02', 0.75), lambda: wood(4802, 'wood_breaking_02', 'bfh1_wood_breaking_03', 0.7), lambda: wood(4803, 'crack08', 'wood_cracking_02', 0.72)], db=-1)


def pane(seed, a, b, c):
    """A window: the crack first, then what falls out of the frame."""
    n = secs(0.95); r = rng(seed); x = pile(n, (rec(a, r.uniform(0.8, 0.95), tau=0.12, hold=0.02), 0, 3), (rec(b, r.uniform(0.75, 0.95), tau=0.2, hold=0.05), 0.01, 0), (rec(c, r.uniform(0.8, 1.05), tau=0.3), 0.16, -6), (crack(secs(0.02), seed, 0.003, 4), 0, -8)); return fade(warm(x, 1.2), 0, 0.25)


takes('glass', [lambda: pane(4901, 'bfh1_glass_breaking_02', 'bfh1_glass_breaking_01', 'bfh1_glass_falling_02'), lambda: pane(4902, 'bfh1_glass_breaking_03', 'glass_breaking', 'bfh1_glass_falling_03'), lambda: pane(4903, 'bfh1_glass_breaking_05', 'ledasluzta33', 'bfh1_glass_falling_04')], db=-1, pack='fx')
takes('rain', [lambda: fade(pile(secs(1.2), (rec('bfh1_glass_falling_02', 0.9), 0, 0), (rec('bfh1_glass_breaking_06', 0.85), 0.2, 0)), 0.002, 0.3), lambda: fade(pile(secs(1.1), (rec('bfh1_glass_breaking_06', 1.0), 0, 0), (rec('bfh1_glass_falling_03', 0.8), 0.3, 0)), 0.002, 0.3)], db=-4, pack='fx')


# ───────────────────────────── bangs ─────────────────────────────
def bang(size, seed, shot, blast, tail):
    """size 0 a car, 1 a tank, 2 half a refinery. A crack, a chest full of air, then only the street."""
    n = secs([0.7, 1.25, 2.1][size]); r = rng(seed); z = r.uniform(0.92, 1.08); f = [140, 112, 92][size] * z
    x = pile(n, (crack(secs(0.05), seed, [0.005, 0.008, 0.011][size], 6), 0, 0), (rec(shot, r.uniform(0.75, 0.95), tau=[0.06, 0.09, 0.12][size], hold=0.03), 0, 4), (rec('bfh1_breaking_01', 0.7, tau=[0.1, 0.18, 0.3][size], hp=900), 0.01, -1), (body(f, f * 0.4, [0.03, 0.05, 0.08][size], [0.04, 0.06, 0.09][size], 0.4, 2.8), 0, -4), (air(n / SR * 0.8, [0.09, 0.17, 0.28][size], seed + 1, [96, 74, 56][size] * z, [480, 380, 300][size]), 0.002, [-3, -1, 0][size]), (rec(blast, [0.8, 0.62, 0.5][size] * z, tau=[0.1, 0.2, 0.32][size], hold=[0.04, 0.08, 0.12][size]), 0, 3))
    y = pile(n, (rec(tail, [0.8, 0.65, 0.5][size] * z, tau=[0.2, 0.35, 0.6][size], lp=2800), [0.03, 0.05, 0.07][size], -5), (rec('bfh1_falling_04', 0.8, tau=0.4, lp=3500), [0.2, 0.3, 0.4][size], -13)); x = warm(x, 1.8) + y * 0.8
    return fade(shape(np.tanh(x), (0, 0), ([0.06, 0.1, 0.14][size], 0), ([0.25, 0.42, 0.6][size], -9), (n / SR, -24)), 0, 0.2)


BANGS = [('shot_02', 'cannon_03', 'fw_01'), ('shot_03', 'cannon_05', 'fw_03'), ('shot_01', 'explosion_1', 'fw_06'), ('bang_06', 'cannon_01', 'explosion3'), ('bang_02', 'mechanical_explosion', 'cannon_02'), ('shot_03', 'cannon_04', 'explosion1_0'), ('bang_06', 'cannon_01', 'explosion1_0'), ('bang_02', 'explosion2', 'cannon_hit_0'), ('shot_01', 'mechanical_explosion', 'chunky_explosion')]
for _s, _n in enumerate(['boomS', 'boomM', 'boomL']): takes(_n, [(lambda s=_s, k=_k: bang(s, 5000 + s * 100 + k * 17, *BANGS[s * 3 + k])) for _k in range(3)], db=[-1, 1, 3][_s])


def distant(seed, a, q):
    """From across town: the crack got lost on the way, the walls did not."""
    n = secs(2.2); x = pile(n, (rec(a, q, tau=0.5, hold=0.1, lp=900), 0, 2), (rec('explosion1_0', q, tau=0.6, lp=700), 0.05, 0), (air(1.8, 0.35, seed, 74, 320, 0.02), 0, 1)); return fade(np.tanh(echoes(x, [(0.23, 0.35, 700), (0.41, 0.22, 500)])), 0.012, 0.6)


takes('far', [lambda: distant(5401, 'bang_03', 0.7), lambda: distant(5402, 'cannon_02', 0.55), lambda: distant(5403, 'bang_10', 0.62)], db=0)


# ───────────────────────────── what holds a house up ─────────────────────────────
def moan(seed, a, q, d, top):
    """Steel that has carried forty floors for forty years, and is telling somebody. (Two doors that nobody oiled, a long way down.)"""
    n = secs(d); x = rec(a, q, lp=top, hp=45); x = np.pad(x, (0, max(0, n - len(x))))[:n]; low = rec(a, q * 0.5, lp=top * 0.6); low = np.pad(low, (0, max(0, n - len(low))))[:n]
    return fade(np.tanh(echoes(x + 0.5 * low, [(0.13, 0.3, 1200), (0.27, 0.2, 700)]) * 1.6)[:n], 0.05, 0.5)


for _k, _a in enumerate([('door_01', 0.62, 2.4, 1900), ('door_02', 0.7, 2.1, 2300), ('iron_door_0', 0.5, 1.5, 2600)]): SFX[f'moan{_k + 1}'] = dict(fn=(lambda k=_k, a=_a: moan(5500 + k, *a)), loop=False, stereo=False, db=-2, pack=None)


@sfx('grind', db=-3)
def grind():
    """The wreck being dragged across something expensive."""
    n = secs(1.25); return fade(warm(pile(n, (rec('scrape_1', 0.8), 0, 0), (rec('scrape_5', 0.62), 0, 0), (rec('metal_grit_01_44k_32bit_stereo', 0.7), 0, -2)), 1.3) * seg(n, [(0, 0), (0.03, 1), (0.8, 0.8), (1.25, 0)]), 0, 0.2)


def smash(seed, a, b, c):
    """Aluminium, gold foil and glass at eight kilometres a second."""
    n = secs(1.25); r = rng(seed); x = pile(n, (crack(secs(0.04), seed, 0.007, 6), 0, -3), (body(150, 62, 0.03, 0.05, 0.3, 2.6), 0, -3), (air(0.5, 0.1, seed, 80, 320), 0, -3), (rec('qubodup_crash', r.uniform(0.75, 0.9), tau=0.15, hold=0.05), 0, 2), (rec(a, r.uniform(0.7, 0.85), tau=0.25, hold=0.08), 0.01, 0), (rec(b, r.uniform(0.75, 0.95), tau=0.35, hold=0.1), 0.05, -2), (rec(c, r.uniform(0.8, 1.0), tau=0.4), 0.12, -5))
    return fade(shape(warm(x, 1.5), (0, 0), (0.15, 0), (0.45, -8), (1.25, -20)), 0, 0.3)


takes('smash', [lambda: smash(5601, 'metal_sheet_01', 'bfh1_metal_falling_02', 'bfh1_glass_falling_02'), lambda: smash(5611, 'metal_sheet_04', 'metal_falling_01', 'bfh1_glass_breaking_06')], db=0, pack='fx')


@sfx('splash', db=0)
def splash():
    """A column of water goes up, and comes down again."""
    n = secs(2.3); r = rng(5700); L = [(body(120, 50, 0.04, 0.06, 0.4, 2.2), 0, 0), (air(0.8, 0.15, 5701, 70, 260), 0, 0), (rec('sfx100v2_air_01', 0.6, tau=0.5, hold=0.1), 0, 1), (rec('splash_08', 0.5, tau=0.5, hold=0.3), 0, 2), (rec('splash_13', 0.42, tau=0.6, hold=0.3), 0.02, 2)]
    for i in range(14): t = 0.45 + r.exponential(0.4); L.append((rec(['splash_01', 'splash_07', 'splash_08', 'splash_02', 'splash_14'][i % 5], r.uniform(0.6, 1.0), tau=0.4), min(t, 1.7), -5 - 3 * t + r.uniform(-3, 2)))
    return fade(warm(pile(n, *L), 1.2), 0, 0.5)


def spit(seed, a): n = secs(0.6); return fade(pile(n, (rec(a, 0.85, tau=0.2, hold=0.1), 0, 0), (body(230, 120, 0.02, 0.03, 0.1, 1.6), 0, -8)), 0, 0.2)


takes('splish', [lambda: spit(5801, 'splash_13'), lambda: spit(5802, 'splash_08')], db=-3)
