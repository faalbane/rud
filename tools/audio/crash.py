"""The crash. Recordings (real.py) carry the grain of steel, glass, stone and wood, synthesis the weight under it. Two rules: the loudest moment is the first one, and a third of a second later there is room for the next."""
import numpy as np
from dsp import SR, crack, curve, db, echoes, exp_env, fade, hp, lp, noise, rng, secs, seg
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


def rend(blow, first, second, third, creak, scrape, top):
    """Something large made of steel is taken apart: one fold after the other, and what holds them together complains. No low end of its own: two of those in one blow eat each other, and the one of 'impact' is the better."""
    n = secs(1.5); (a, qa), (b, qb, tb), (c, qc, tc), (d, qd, td) = blow, first, second, third
    return fade(lp(hp(warm(pile(n, (rec(a, qa, tau=0.16, hold=0.06), 0, 3, 0), (rec(b, qb, tau=0.18, hold=0.08), tb, 1, -0.5), (rec(c, qc, tau=0.2, hold=0.08), tc, 0, 0.5), (rec(d, qd, tau=0.25, hold=0.1), td, -2, -0.2), (rec('wood_squeak_01', creak[0], tau=0.7, hold=0.5), 0.04, creak[1], 0.3), (rec('scrape_5', scrape[0], tau=0.6, hold=0.5), 0.06, scrape[1], -0.3)), 1.4), 170, 2), top, 1), 0, 0.25)


@sfx('rend1', stereo=True, db=0)
def rend1(): return rend(('metal_sheet_05', 0.535), ('metal_close_01', 0.518, 0.158), ('impactcrunch05', 0.568, 0.448), ('impactcrunch05', 0.687, 0.556), (0.36, -18.7), (0.488, -6.7), 10200)
@sfx('rend2', stereo=True, db=0)
def rend2(): return rend(('metal_sheet_01', 0.607), ('metal_sheet_01', 0.764, 0.17), ('qubodup_crash', 0.436, 0.27), ('metal_slam_01', 0.616, 0.56), (0.592, -16.7), (0.8, -10), 10600)


@sfx('shatter', stereo=True, db=-1)
def shatter():
    """Forty windows, then the long rain of what they were made of."""
    n = secs(2.4); r = rng(77); names = [f'bfh1_glass_breaking_0{k}' for k in (1, 2, 3, 4, 5)] + [f'bfh1_glass_falling_0{k}' for k in (1, 2, 3, 4)] + ['glass_breaking', 'ledasluzta33', 'ledasluzta5']; L = []
    for i in range(46): t = 0.0 if i < 5 else r.exponential(0.38); L.append((rec(names[r.integers(len(names))], r.uniform(0.62, 1.15), tau=r.uniform(0.12, 0.4), hp=500), min(t, 1.9), -2 - 9 * t + r.uniform(-5, 1) if i >= 5 else 2, r.uniform(-0.95, 0.95)))
    return fade(warm(pile(n, *L) * 0.7, 1.3), 0, 0.4)


@sfx('rubble', stereo=True, db=0)
def rubble():
    """A storey and a half lands in the street, one wall after the other."""
    n = secs(2.6); r = rng(79); L = [(rec('cave_in___starninjas_0', 0.8, 0.3, tau=0.9, hold=0.3), 0.04, -12, -0.4), (rec('cave_in___starninjas_0', 0.62, 1.4, tau=0.9, hold=0.3), 0.1, -13, 0.5)]; t = 0.0
    B = ['boulder_drop_0', 'rock_break_0', 'bfh1_falling_06', 'bfh1_falling_04', 'bfh1_rock_falling_03', 'bfh1_rock_falling_08', 'bfh1_rock_falling_01', 'bfh1_breaking_01']
    for i in range(12):
        if t >= 2.0: break
        q = 0.541 * r.uniform(0.684, 1.316) * (1 + 0.12 * t); L += [(rec(B[r.integers(8)], q, tau=0.12, hold=0.04), t, 2 - 2.63 * t + r.uniform(-3, 1), r.uniform(-0.8, 0.8) * (i > 0)), (rec(B[r.integers(8)], q * 1.2, tau=0.2), t + 0.012, -1 - 2.63 * t + r.uniform(-3, 1), r.uniform(-0.8, 0.8) * (i > 0))]; t += r.exponential(0.167) + 0.05
    return fade(lp(hp(warm(pile(n, *L), 1.3), 90, 2), 7300, 1), 0, 0.5)


# ───────────────────────────── cars ─────────────────────────────
def car(seed, thump, sheet, trim, low=1.0):
    """Mass, folding sheet, something small that comes off: one sound, half a second."""
    n = secs(0.62); r = rng(seed); a = r.uniform(0.02, 0.045)
    x = pile(n, (body(170 * low, 62 * low, 0.022, 0.035, 0.2, 2.6), 0, -4), (air(0.4, 0.07, seed, 90 * low, 320), 0, -5), (crack(secs(0.03), seed, 0.004, 5), 0, -9), (rec(thump, r.uniform(0.62, 0.78), tau=0.07, hold=0.03), 0, 0), (rec(sheet[0], r.uniform(0.66, 0.85), tau=0.09, hold=0.05), 0.001, 2), (rec(sheet[1], r.uniform(0.6, 0.8), tau=0.09, hold=0.04), a, 0), (rec(sheet[2], r.uniform(0.7, 0.95), tau=0.12, hold=0.04), a + r.uniform(0.05, 0.1), -4), (rec(trim, r.uniform(0.85, 1.1), tau=0.16), 0.03, -7))
    return fade(shape(warm(x, 1.5), (0, 0), (0.12, 0), (0.3, -8), (0.62, -22)), 0, 0.12)


takes('crunch', [lambda: car(4001, 'car_hood_close', ('metal_sheet_01', 'qubodup_crash', 'metal_sheet_04'), 'bfh1_glass_breaking_03'), lambda: car(4002, 'slam_01', ('bfh1_metal_hit_03', 'metal_sheet_05', 'metal_close_01'), 'bfh1_glass_falling_01'),
                 lambda: car(4003, 'door_close_01', ('metal_hit_03', 'bfh1_metal_hit_06', 'metal_sheet_02'), 'bfh1_glass_breaking_02'), lambda: car(4004, 'slam_07', ('qubodup_crash', 'metal_sheet_06', 'metal_06'), 'bfh1_glass_falling_04'), lambda: car(4005, 'car_door_close', ('metal_slam_01', 'bfh1_metal_hit_03', 'metal_hit_01'), 'bfh1_glass_breaking_05')], db=0)


def truck(seed, a, b, c):
    """Buses, tankers, anything with an axle too many: an octave lower, and hollow."""
    n = secs(1.05); r = rng(seed); x = pile(n, (body(120, 44, 0.04, 0.06, 0.3, 2.6), 0, -3), (air(0.8, 0.14, seed, 66, 260), 0, -2), (rec(a, r.uniform(0.42, 0.52), tau=0.16, hold=0.06), 0, 3), (rec(b, r.uniform(0.44, 0.55), tau=0.2, hold=0.08), 0.004, 2), (rec(c, r.uniform(0.5, 0.62), tau=0.2, hold=0.1), 0.07, 0), (rec('metal_sheet_01', 0.7, tau=0.07), 0, 0), (crack(secs(0.03), seed, 0.005, 5), 0, -9))
    return fade(shape(warm(x, 1.5), (0, 0), (0.16, 0), (0.45, -8), (1.05, -22)), 0, 0.2)


def thud(seed, a, f):
    n = secs(0.45); x = pile(n, (body(f, f * 0.42, 0.03, 0.04, 0.2, 2.4), 0, -2), (air(0.4, 0.07, seed, 80, 300), 0, 0), (rec(a, 0.6, tau=0.07, hold=0.02), 0, 3), (rec('bfh1_hit_03', 0.6, tau=0.05), 0, 0)); return fade(warm(x, 1.4), 0, 0.12)


# ───────────────────────────── steel, stone, wood, glass ─────────────────────────────


def beam(seed, a, b, q):
    """A girder: struck once, rings on, does not care."""
    n = secs(1.15); x = pile(n, (body(130, 58, 0.03, 0.04, 0.2, 2.2), 0, -5), (air(0.4, 0.07, seed, 85, 300), 0, -6), (rec(a, q, tau=0.3, hold=0.05), 0, 3), (rec(b, q * 1.2, tau=0.18, hold=0.03), 0.002, 0), (rec('bfh1_metal_hit_04', 0.7, tau=0.05), 0, -1)); return fade(warm(x, 1.3), 0, 0.3)


takes('knock', [lambda: fade(pile(secs(0.3), (rec('metal_hit_03', 0.5, tau=0.096), 0, 2), (rec('metal_08', 0.53, tau=0.058), 0.004, 1), (body(260, 130, 0.012, 0.02, 0.1, 2), 0, -10.6)), 0, 0.08), lambda: fade(pile(secs(0.3), (rec('bfh1_rock_falling_08', 0.75, tau=0.06), 0, 0)), 0, 0.08), lambda: fade(pile(secs(0.3), (rec('bfh1_rock_hit_01', 0.7, tau=0.06), 0, 0), (rec('bfh1_hit_05', 0.8, tau=0.03), 0, -3)), 0, 0.08)], db=-3)


def slab(a, b, c, f, mass, air_, gb, gc, top, tau):
    """A floor arrives: one blow, then its own crumbs."""
    n = secs(1.3); x = pile(n, (body(f, f * 0.4, 0.05, 0.06, 0.3, 2.6), 0, mass), (air(0.9, 0.16, 46, 64, 260), 0, air_), (rec(*a, tau=tau, hold=0.05), 0, 3), (rec(*b, tau=0.3, hold=0.1), 0.01, gb), (rec(*c, tau=0.35, hold=0.1), 0.12, gc)); return fade(shape(lp(warm(x, 1.4), top, 1), (0, 0), (0.1, 0), (0.35, -7), (1.3, -22)), 0, 0.35)


takes('slab', [lambda: slab(('bfh1_rock_falling_03', 0.607), ('bfh1_breaking_02', 0.645), ('bfh1_falling_01', 0.851), 115, -9, -10.4, -2.9, -5.3, 10000, 0.155), lambda: slab(('bfh1_falling_05', 0.688), ('bfh1_rock_falling_09', 0.558), ('bfh1_falling_01', 0.574), 126, -6.9, -13.2, -6, -2.6, 9200, 0.221), lambda: slab(('bfh1_hit_01', 0.487), ('bfh1_falling_01', 0.701), ('bfh1_breaking_02', 0.729), 100, -14, -11.2, 3.4, -5.4, 11100, 0.238)], db=1)


takes('brick', [lambda: fade(pile(secs(0.75), (rec('bfh1_rock_falling_01', 0.8, tau=0.3), 0, 0), (rec('bfh1_hit_08', 0.7, tau=0.05), 0, 2), (body(170, 80, 0.02, 0.04, 0.2, 2), 0, -4)), 0, 0.2), lambda: fade(pile(secs(0.75), (rec('bfh1_falling_06', 0.75, tau=0.2), 0, 1), (rec('bfh1_rock_falling_09', 0.8, tau=0.25), 0.02, -2), (body(155, 76, 0.02, 0.04, 0.2, 2), 0, -4)), 0, 0.2)], db=-1)


def wood(seed, a, b, q):
    n = secs(0.5); x = pile(n, (body(180, 90, 0.02, 0.035, 0.2, 2), 0, -4), (rec(a, q, tau=0.12, hold=0.03), 0, 2), (rec(b, q * 0.9, tau=0.14, hold=0.03), 0.03, 0)); return fade(warm(x, 1.2), 0, 0.15)


takes('wood', [lambda: wood(4801, 'wood_breaking_01', 'crack02', 0.75), lambda: wood(4802, 'wood_breaking_02', 'bfh1_wood_breaking_03', 0.7), lambda: wood(4803, 'crack08', 'wood_cracking_02', 0.72)], db=-1)


def pane(seed, a, b, c):
    """A window: the crack first, then what falls out of the frame."""
    n = secs(0.95); r = rng(seed); x = pile(n, (rec(a, r.uniform(0.8, 0.95), tau=0.12, hold=0.02), 0, 3), (rec(b, r.uniform(0.75, 0.95), tau=0.2, hold=0.05), 0.01, 0), (rec(c, r.uniform(0.8, 1.05), tau=0.3), 0.16, -6), (crack(secs(0.02), seed, 0.003, 4), 0, -8)); return fade(warm(x, 1.2), 0, 0.25)


takes('glass', [lambda: pane(4901, 'bfh1_glass_breaking_02', 'bfh1_glass_breaking_01', 'bfh1_glass_falling_02'), lambda: pane(4902, 'bfh1_glass_breaking_03', 'glass_breaking', 'bfh1_glass_falling_03'), lambda: pane(4903, 'bfh1_glass_breaking_05', 'ledasluzta33', 'bfh1_glass_falling_04')], db=-1, pack='fx')


# ───────────────────────────── bangs ─────────────────────────────
def bang(size, seed, shot, blast, tail):
    """size 0 a car, 1 a tank, 2 half a refinery. A crack, a chest full of air, then only the street."""
    n = secs([0.7, 1.25, 2.1][size]); r = rng(seed); z = r.uniform(0.92, 1.08); f = [140, 112, 92][size] * z
    x = pile(n, (crack(secs(0.05), seed, [0.005, 0.008, 0.011][size], 6), 0, 0), (rec(shot, r.uniform(0.75, 0.95), tau=[0.06, 0.09, 0.12][size], hold=0.03), 0, 4), (rec('bfh1_breaking_01', 0.7, tau=[0.1, 0.18, 0.3][size], hp=900), 0.01, -1), (body(f, f * 0.4, [0.03, 0.05, 0.08][size], [0.04, 0.06, 0.09][size], 0.4, 2.8), 0, -4), (air(n / SR * 0.8, [0.09, 0.17, 0.28][size], seed + 1, [96, 74, 56][size] * z, [480, 380, 300][size]), 0.002, [-3, -1, 0][size]), (rec(blast, [0.8, 0.62, 0.5][size] * z, tau=[0.1, 0.2, 0.32][size], hold=[0.04, 0.08, 0.12][size]), 0, 3))
    y = pile(n, (rec(tail, [0.8, 0.65, 0.5][size] * z, tau=[0.2, 0.35, 0.6][size], lp=2800), [0.03, 0.05, 0.07][size], -5), (rec('bfh1_falling_04', 0.8, tau=0.4, lp=3500), [0.2, 0.3, 0.4][size], -13)); x = warm(x, 1.8) + y * 0.8
    return fade(shape(np.tanh(x), (0, 0), ([0.06, 0.1, 0.14][size], 0), ([0.25, 0.42, 0.6][size], -9), (n / SR, -24)), 0, 0.2)


def blast(size, a, b, c, ga, gb, gc, mass, air_, snap, drive, tb, tc, dip, end):
    """A car, or a tank: a shot, the fire that eats the air, and the same thing coming back from the houses."""
    d = [0.9, 1.4][size]; n = secs(d); f = [140, 112][size]; x = pile(n, (crack(secs(0.05), 51 + size, 0.006, 6), 0, snap), (rec(*a, tau=0.08, hold=0.03), 0, ga), (body(f, f * 0.4, 0.04, 0.05, 0.4, 2.8), 0, mass), (air(d * 0.8, [0.12, 0.2][size], 61, [90, 70][size], [460, 380][size]), 0.002, air_), (rec(*b, tau=tb, hold=0.06), 0, gb), (rec(*c, tau=tc, lp=3200), 0.03, gc))
    return fade(shape(np.tanh(warm(x, drive)), (0, 0), (0.08, 0), ([0.3, 0.45][size], dip), (d, end)), 0, 0.2)


takes('boomS', [lambda: blast(0, ('bang_06', 0.912), ('cannon_03', 0.726), ('chunky_explosion', 0.824), -1.4, -1.2, 3.2, -9.4, -2.2, -15.4, 2.53, 0.284, 0.397, -4.5, -26), lambda: blast(0, ('cannon_fire_0', 0.936), ('chunky_explosion', 0.693), ('explosion3', 0.688), -6.4, -0.8, 0, -2.2, -1.2, -12.6, 2, 0.25, 0.575, -6.7, -24), lambda: blast(0, ('bang_06', 0.607), ('cannon_05', 0.857), ('cannon_01', 0.906), -1.5, 3.8, -2.4, -0.9, 0.6, -20, 2.4, 0.128, 0.492, -7.9, -15.6)], db=-1)
takes('boomM', [lambda: blast(1, ('bang_06', 0.951), ('cannon_02', 0.8), ('mechanical_explosion', 0.802), -3.7, -0.8, 2.1, -8.5, -2.6, -11.8, 2.54, 0.301, 0.358, -5.8, -25.9), lambda: blast(1, ('bang_03', 0.717), ('mechanical_explosion', 0.584), ('fw_06', 0.475), -6.3, -1.5, -9.4, -6.3, -7.6, -18.5, 2.48, 0.154, 0.238, -3.2, -18), lambda: blast(1, ('cannon_fire_0', 0.69), ('cannon_04', 0.827), ('chunky_explosion', 0.811), -9.3, 3.4, 2.8, -0.8, -3.3, -17.9, 1.2, 0.336, 0.539, -7.1, -14.6)], db=1)
BANGS = [('bang_06', 'cannon_01', 'explosion1_0'), ('bang_02', 'explosion2', 'cannon_hit_0'), ('shot_01', 'mechanical_explosion', 'chunky_explosion')]
takes('boomL', [(lambda k=_k: bang(2, 5200 + k * 17, *BANGS[k])) for _k in range(3)], db=3)


def distant(a, b, ta, tb, low, gb, air_, slow, near, far, top):
    """From across town: the crack got lost on the way, the walls did not."""
    n = secs(2.2); x = pile(n, (rec(*a, tau=ta, hold=0.08, lp=low), 0, 2), (rec(*b, tau=tb, lp=low * 0.8), 0.05, gb), (air(1.8, slow, 54, 70, 300, 0.02), 0, air_)); return fade(lp(np.tanh(echoes(x, [(0.23, near, 700), (0.41, far, 500)])), top, 1), 0.004, 0.6)


takes('far', [lambda: distant(('cannon_hit_0', 0.754), ('chunky_explosion', 0.835), 0.692, 0.421, 2065, -3.3, -7.6, 0.291, 0.16, 0.35, 1536), lambda: distant(('bang_05', 0.789), ('cannon_04', 0.496), 0.313, 0.904, 1562, 3.5, -1.5, 0.529, 0.157, 0.188, 2369), lambda: distant(('cannon_hit_0', 0.732), ('cannon_fire_0', 0.771), 0.615, 0.3, 2369, 2, -10.6, 0.588, 0.1, 0.217, 3057)], db=0)


# ───────────────────────────── what holds a house up ─────────────────────────────


@sfx('grind', db=-3)
def grind():
    """The wreck being dragged across something expensive."""
    n = secs(1.25); x = pile(n, (rec('metal_open_01', 0.55), 0, 0), (rec('scrape_5', 0.783), 0, -10), (rec('metal_grit_01_44k_32bit_stereo', 1.1), 0, -14), (rec('wood_squeak_02', 0.6), 0, -7))
    return fade(warm(x * np.clip(0.67 + 0.66 * noise(n, 77, curve((0.5, 0), (12, 0), (37, -18))), 0.15, 3), 1.3) * seg(n, [(0, 0), (0.03, 1), (0.8, 0.8), (1.25, 0)]), 0, 0.2)


def smash(seed, a, b, c):
    """Aluminium, gold foil and glass at eight kilometres a second."""
    n = secs(1.25); r = rng(seed); x = pile(n, (crack(secs(0.04), seed, 0.007, 6), 0, -3), (body(150, 62, 0.03, 0.05, 0.3, 2.6), 0, -3), (air(0.5, 0.1, seed, 80, 320), 0, -3), (rec('qubodup_crash', r.uniform(0.75, 0.9), tau=0.15, hold=0.05), 0, 2), (rec(a, r.uniform(0.7, 0.85), tau=0.25, hold=0.08), 0.01, 0), (rec(b, r.uniform(0.75, 0.95), tau=0.35, hold=0.1), 0.05, -2), (rec(c, r.uniform(0.8, 1.0), tau=0.4), 0.12, -5))
    return fade(shape(warm(x, 1.5), (0, 0), (0.15, 0), (0.45, -8), (1.25, -20)), 0, 0.3)


takes('smash', [lambda: smash(5601, 'metal_sheet_01', 'bfh1_metal_falling_02', 'bfh1_glass_falling_02'), lambda: smash(5611, 'metal_sheet_04', 'metal_falling_01', 'bfh1_glass_breaking_06')], db=0, pack='fx')


