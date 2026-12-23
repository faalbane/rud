"""Sounds that have to be taken for what they are. Nobody who made this game could listen to it, so a classifier did (YAMNet, 521 kinds of sound, hear.py): the engine
   was a motorboat, the wind a waterfall, steel groaned like a trombone, every splash was a broken window and braking tyres were sheep. The numbers here are what it took to convince it."""
import numpy as np
from dsp import SR, TAU, add, addc, crack, curve, echoes, expseg, fade, grains, hp, lap, lp, noise, osc, rng, secs, seg, sub, svf, tline
from crash import takes, warm
from real import air, body, pile, rec, shape
from sfx import cone, sfx


def st(x): return x / (np.std(x) + 1e-9)
def ring(name, n, rate=1.0, a=0.0, d=None, k=0.35):
    """n samples of a recording that join themselves: the end is blended into what came before the beginning, at equal power."""
    k = secs(k); x = rec(name, rate, a, d)
    if len(x) < n + k: x = np.tile(np.concatenate([x, x[::-1]]), int(np.ceil((n + k) / len(x) / 2)))
    y = x[k:n + k].copy(); u = np.linspace(0, np.pi / 2, k); y[-k:] = y[-k:] * np.cos(u) + x[:k] * np.sin(u); return st(y)
def blow(n, seed, a, rate, *pts): return np.clip(1 + a * noise(n, seed, curve((0.5, 0), (rate, 0), (rate * 3, -18))), 0.15, 3) * st(noise(n, seed + 1, curve(*pts)))


# ───────────────────────────── the ship ─────────────────────────────
@sfx('engine', loop=True)
def engine():
    """A machine hall played slower, a rocket on its test stand, and the part that is felt."""
    n = secs(3.0); low = st(noise(n, 1, curve((18, -22), (45, -3), (85, 0), (180, -4), (500, -16), (2000, -34)))); return np.tanh(st(ring('ambient_02', n, 0.6) + 0.6 * ring('rocket_engine_001', n, 0.8, 0.2) + 0.6 * ring('generator_loop', n, 0.9, 1.0, 5) + 0.7 * low) * 0.4)
def storm(n, seed=31):
    """Wind is a low push, and two resonances that wander because something is in the way."""
    x = blow(n, seed + 7, 0.38, 2.5, (30, -11), (70, -7), (160, 0), (400, -10), (1000, -19), (3000, -34), (9000, -50)); h = noise(n, seed + 1)
    for i, (f, g) in enumerate(((531, 0.22), (640, 0.13))):
        c = f * 2 ** (0.5 * noise(n, seed + 20 + i, curve((0.3, 0), (1.4, 0), (4, -24)))); y = lap(h, lambda z: svf(z, np.concatenate([c, c]), 10, 'bp')); x = x + st(y) * g * np.clip(0.5 + 0.8 * noise(n, seed + 30 + i, curve((0.3, 0), (2, 0), (5, -20))), 0, 2)
    return st(x)
@sfx('wind', loop=True)
def wind(): return np.tanh(storm(secs(3.6)) * 0.4)
@sfx('entry', loop=True)
def entry():
    """Air, objecting."""
    n = secs(3.4); return np.tanh(st(ring('generator_loop', n, 0.9, 1.0, 5) + 0.5 * st(noise(n, 11, curve((20, -10), (48, 0), (110, -2), (300, -9), (900, -20), (4000, -40)))) + 0.7 * storm(n)) * 0.42)
@sfx('tear', loop=True)
def tear():
    """Past the speed of sound: the same machine hall, now from the inside."""
    n = secs(2.1); return np.tanh(st(ring('ambient_02', n, 1.2) + 0.7 * ring('space_ship_0', n, 1.0, 0.5, 5)) * 0.4)
@sfx('scream', loop=True, pack='fx')
def scream():
    """Past Mach 2 the bass has been left behind; what remains is thin, and cannot agree on a note."""
    n = secs(2.3); tone = sum(g * np.sin(TAU * np.cumsum(f * (1 + 0.01 * noise(n, 1203 + i, curve((1, 0), (8, 0), (30, -14))))) / SR) for i, (f, g) in enumerate([(1187, 1), (1742, 0.6), (2391, 0.35)]))
    return np.tanh((1.25 * ring('ambient_02', n, 1.6) + blow(n, 1209, 0.1, 6, (490, -24), (1450, 0), (3030, -2), (7600, -20)) + 0.28 * lap(tone, lambda y: hp(y, 200, 1))) * 0.38)
@sfx('fall', loop=True, db=-1)
def fall():
    """Something the size of a bus on fire, on its way down. The game bends the pitch."""
    n = secs(1.9); return np.tanh(st(ring('space_ship_0', n, 0.6, 0.5, 5) + 0.6 * ring('ambient_02', n, 0.9) + 0.25 * ring('torchburning', n, 0.8, 40, 4)) * 0.45)
@sfx('cutoff', db=-3)
def cutoff():
    n = secs(0.7); a = rec('space_ship_0', 0.7, 0.2, d=0.7)[:n]; a = np.pad(a, (0, n - len(a))); return fade(np.tanh((0.6 * st(a) + 0.58 * st(rec('generator_loop', 0.8, 1, d=0.8)[:n])) * 0.5 * np.exp(-tline(n) / 0.146)), 0.002, 0.2)
@sfx('rattle', loop=True, db=-3)
def rattle():
    """Loose panels, in quick flams, not evenly."""
    n = secs(2.7); names = ['metal_spring_01', 'bfh1_metal_falling_01', 'metal_falling_01', 'metal_open_01', 'metal_11', 'metal_12', 'sfx100v2_metal_05']
    def hit(r): return rec(names[r.integers(7)], r.uniform(0.8, 1.4), r.uniform(0, 0.15), tau=0.021, hold=0.01, hp=800)[:secs(0.25)], r.lognormal(-0.5, 0.7)
    def flam(r):
        out = np.zeros(secs(0.5)); t = 0.0
        for _ in range(r.integers(3, 9)): g, k = hit(r); add(out, g[:max(0, len(out) - secs(t))], t, k); t += r.uniform(0.02, 0.05)
        return out, r.uniform(0.4, 1)
    return np.tanh(st(grains(n, 21, 3.5, flam) + 0.6 * grains(n, 22, 45, hit)) * 0.45)
@sfx('dry')
def dry():
    """The last of the fuel goes through a pump that was built for liquids. Then a valve gives up, and what is left is pressure."""
    n = secs(2.7); r = rng(3020); e = np.zeros(n); t = 0.0
    for i in range(6): d = 0.17 - 0.02 * i; k = secs(d + 0.08); add(e, seg(k, [(0, 0), (0.008, 1), (d, 0.6), (d + 0.08, 0)]), t, 0.85 ** i); t += d + 0.069 * (1 + 0.35 * i) + r.uniform(0, 0.03)
    out = np.tanh((ring('ambient_02', n, 1.2) + 0.8 * ring('rocket_engine_001', n, 0.8, 0.2)) * e * 0.5); a = rec('sfx100v2_air_01', 1.0, tau=0.5, hold=0.2)[:secs(1.4)]; add(out, a / np.abs(a).max(), 1.05, 0.96); c = rec('metal_10', 0.6, tau=0.08); add(out, c / np.abs(c).max(), 1.05, 0.71); return fade(out, 0.002, 0.4)
@sfx('clamps', stereo=True, db=0)
def clamps():
    """Twelve latches and one very large one."""
    n = secs(1.6); return fade(warm(pile(n, (body(110, 50, 0.04, 0.06, 0.3, 2.2), 0, 0, 0), (rec('metal_slam_01', 0.6, tau=0.2, hold=0.05), 0, 2, -0.2), (rec('metal_sheet_01', 0.62, tau=0.25, hold=0.05), 0.002, -3, 0.3), (rec('machine_01', 0.64, 0, d=0.8), 0.3, -8, 0), (rec('metal_slam_01', 0.7, tau=0.15), 0.95, -1, 0.2), (rec('metal_05', 0.55, tau=0.3), 0.952, -4, -0.3)), 1.2), 0, 0.3)


# ───────────────────────────── fire and earth ─────────────────────────────
@sfx('fire', loop=True, db=-4)
def fire(): return np.tanh(ring('torchburning', secs(3.6), 1.0, 20, 5) * 0.12)
def whoomph(q, a):
    """Vapour finding a spark: the air leaves, then comes back as fire."""
    n = secs(1.9); e = expseg(n, [(0, 0.01), (0.044, 1), (0.47, 0.55), (1.11, 0.15), (1.9, 0.004)]); low = np.tanh(1.8 * np.sin(TAU * np.cumsum(q * expseg(n, [(0, 30), (0.044, 82), (0.5, 46), (1.9, 34)])) / SR))
    x = ring('generator_loop', n, q, a, 4) * 1.06 + 0.3 * ring('torchburning', n, 0.9, 30, 4) * seg(n, [(0, 0), (0.05, 0.6), (0.6, 1), (1.9, 1)]) + 1.5 * low; s = rec('sfx100v2_air_01', 0.8 * q)[:n]; x[:len(s)] += 1.2 * st(s); return fade(np.tanh(lp(x, 3400) * e * 0.6), 0, 0.2)
takes('whoomph', [lambda: whoomph(1.0, 2), lambda: whoomph(0.86, 9)])
def charge(shot, q, blast, bq):
    """High explosive has no body and no manners: one hard edge, over before you blink."""
    n = secs(0.6); return fade(np.tanh(echoes(warm(pile(n, (crack(secs(0.03), 3, 0.003, 8), 0, -6), (rec(shot, q, tau=0.1, hold=0.03), 0, 3), (rec(blast, bq, tau=0.14, hold=0.05), 0.003, 0), (body(170, 66, 0.02, 0.04, 0.2, 2.6), 0, -5)), 1.5), [(0.09, 0.08, 3000), (0.17, 0.06, 1900)])), 0, 0.1)
takes('tnt', [lambda: charge('bang_06', 1.07, 'cannon_05', 1.08), lambda: charge('bang_02', 0.96, 'cannon_03', 1.0), lambda: charge('shot_03', 0.9, 'cannon_05', 0.94), lambda: charge('bang_10', 1.0, 'mechanical_explosion', 1.0)], db=1, pack='fx')
def firework(a, b, q, bq):
    """High up, for nobody."""
    n = secs(1.3); return fade(np.tanh(echoes(pile(n, (rec(a, q, tau=0.3, hold=0.1), 0, 2), (rec(b, bq, tau=0.35, hold=0.1), 0.004, 0)), [(0.17, 0.14, 2200), (0.36, 0.1, 1300)]) * 1.3), 0, 0.3)
takes('bang', [lambda: firework('bang_10', 'fw_03', 0.92, 0.66), lambda: firework('fw_06', 'bang_06', 0.85, 0.7)], db=-2)
@sfx('quake', db=1)
def quake():
    """The ground, moving."""
    n = secs(2.9); e = expseg(n, [(0, 0.02), (0.4, 1), (1.3, 0.8), (2.9, 0.008)]); x = blow(n, 1861, 0.4, 6.7, (16, -8), (30, 0), (70, 0), (150, -1.7), (400, -21), (1200, -37)); c = np.pad(rec('cave_in___starninjas_0', 0.45, 0.2, d=2.9), (0, n))[:n]; return fade(np.tanh((x + 0.89 * st(lp(c, 900)) + 0.35 * st(lp(rec('generator_loop', 0.6, 2, d=2.9)[:n], 500))) * 0.72 * e), 0.01, 0.4)
@sfx('debris', loop=True, db=-1)
def debris():
    """What is still coming down, long after the rest."""
    n = secs(2.9); rocks = ['bfh1_rock_falling_01', 'bfh1_rock_falling_02', 'bfh1_rock_falling_03', 'bfh1_rock_falling_05', 'bfh1_rock_falling_08', 'bfh1_rock_hit_01']; bits = ['bfh1_metal_falling_03', 'metal_falling_01', 'bfh1_glass_falling_03', 'metal_11']
    return np.tanh((st(grains(n, 51, 12, lambda r: (rec(rocks[r.integers(6)], r.uniform(0.7, 1.3), tau=0.085, hp=520)[:secs(0.3)], r.lognormal(-0.7, 0.7)))) + 0.37 * st(grains(n, 52, 10, lambda r: (rec(bits[r.integers(4)], r.uniform(0.8, 1.3), r.uniform(0, 0.2), tau=0.12, hp=500)[:secs(0.3)], r.lognormal(-1.0, 0.7))))) * 0.4)


@sfx('crackle', db=-5)
def crackle():
    """The small change of a large rocket."""
    n = secs(1.5); names = ['fw_01', 'fw_03', 'fw_06', 'bang_06', 'shot_03']; x = grains(n, 1001, 120, lambda r: (rec(names[r.integers(5)], r.uniform(1.6, 2.8), tau=0.012, hold=0.004, hp=900)[:secs(0.15)], r.lognormal(-0.6, 0.7)), False, lambda s: min(1, s / 0.1) * np.exp(-max(0, s - 0.35) / 0.4))
    return fade(np.tanh(st(x) * 0.5 + 0.1 * st(noise(n, 1002, curve((1500, -30), (3000, 0), (9000, 0), (13000, -20)))) * 0.3 * seg(n, [(0, 0), (0.15, 0.5), (1.5, 0)])), 0, 0.2)


# ───────────────────────────── steel, stone, tyres ─────────────────────────────
def groan(low, *pulls):
    """Steel that has carried forty floors for forty years, and is telling somebody. (Two planks, a long way down.)"""
    n = secs(2.2); return fade(np.tanh(echoes(pile(n, (rec('iron_door_0', 0.2, 0, d=2.0), 0, low), *((rec(a, q, 0, lp=3600), at, g) for a, q, at, g in pulls)), [(0.13, 0.25, 1200), (0.27, 0.15, 700)]) * 1.6), 0.01, 0.5)
OAK, ASH = 'wood_squeak_01', 'wood_squeak_02'
takes('moan', [lambda: groan(-7, (ASH, 0.5, 0, 0), (OAK, 0.62, 0.55, -3), (ASH, 0.42, 1.1, -2)), lambda: groan(-7, (ASH, 0.52, 0.05, 0), (OAK, 0.6, 0.4, 0), (ASH, 0.47, 1.0, -3)), lambda: groan(-16, (ASH, 0.56, 0, 0), (OAK, 0.66, 0.7, -3), (ASH, 0.5, 1.0, -2))], db=-2)
DULL = 'dull_metal_collision_14_44k_32bit_stereo'
def panel(a, b, m, qa, qb, qm, mass, gb, gm, t, top):
    """The second and third time: no glass left, only sheet. What rings is glass to the ear; what is heavy and stops is a car."""
    return fade(lp(warm(pile(secs(0.5), (body(190, 85, 0.02, 0.03, 0.15, 2), 0, mass), (rec(a, qa, tau=t, hold=0.04), 0, 2), (rec(b, qb, tau=t * 0.8, hold=0.03), 0.03, gb), (rec(m, qm, tau=0.07, hold=0.03), 0, gm)), 1.4), top, 1), 0, 0.13)
takes('fold', [lambda: panel('bfh1_metal_hit_01', 'metal_sheet_05', 'cannon_hit_0', 0.513, 0.73, 0.842, -1.6, -3.8, 3.2, 0.097, 12000), lambda: panel('metal_close_01', 'bfh1_metal_falling_01', 'slam_01', 0.565, 0.924, 0.748, -2.4, -3.9, -2.1, 0.132, 9400), lambda: panel('qubodup_crash', 'metal_slam_01', 'slam_01', 0.537, 0.815, 0.707, -4.8, -3.5, 4, 0.057, 7800), lambda: panel('impactcrunch05', 'metal_open_01', 'slam_03', 0.989, 0.986, 0.752, -3.5, 1, -3.3, 0.145, 9200)], db=-1)
def block(a, b, c, qa, qb, qc, mass, air_, gb, gc, top):
    """A piece of wall the size of a wardrobe. It is crushed where it lands, and that is the loud part."""
    return fade(lp(warm(pile(secs(0.7), (body(140, 59, 0.025, 0.035, 0.2, 2.2), 0, mass), (air(0.4, 0.07, 45, 85, 320), 0, air_), (rec(a, qa, tau=0.09, hold=0.03), 0, 3), (rec(b, qb, tau=0.14), 0.012, gb), (rec(c, qc, tau=0.14), 0.1, gc)), 1.4), top, 1), 0, 0.15)
takes('block', [lambda: block('boulder_drop_0', 'bfh1_rock_falling_03', 'bfh1_rock_falling_01', 0.45, 0.808, 0.932, -6.6, -11, 0.2, -10.9, 9600), lambda: block('boulder_drop_0', 'rock_break_0', 'bfh1_falling_01', 0.933, 0.747, 0.979, -3.4, -3.4, 2.6, -3.8, 5000), lambda: block('bfh1_falling_06', 'bfh1_rock_falling_08', 'bfh1_rock_falling_03', 0.862, 0.734, 0.758, -12, -4.7, -0.3, -11.7, 9000), lambda: block('bfh1_falling_04', 'bfh1_falling_04', 'bfh1_falling_01', 0.648, 0.7, 0.802, -9.8, -9.7, -2.6, -5.5, 8200)], db=-1)
def clang(b, q, g, op): return fade(warm(pile(secs(0.6), (body(190, 95, 0.02, 0.03, 0.12, 2), 0, -10), (rec('metal_05', q, tau=0.2, hold=0.05), 0, 3), (rec(b, q * 1.05, tau=0.16, hold=0.03), 0.002, g), (rec('metal_open_01', q, tau=0.12), 0.03, op)), 1.15), 0, 0.15)
takes('clang', [lambda: clang('metal_sheet_01', 0.95, 1, -40), lambda: clang('metal_sheet_02', 0.85, 1, -6), lambda: clang('metal_sheet_04', 1.05, 0, -10)], db=-3)
@sfx('bong', db=1)
def bong():
    """A rocket against a grain silo that is, on closer inspection, not a grain silo."""
    n = secs(2.0); return fade(warm(pile(n, (rec('metal_05', 0.435, tau=0.62, hold=0.1), 0, 3), (rec('bfh1_metal_falling_03', 0.453, tau=0.435, hold=0.05), 0, 2.3), (sub(n, 120, 48, 0.04, 0.12, 2.4), 0, 2), (rec(DULL, 0.39, tau=0.62), 0.003, 0)), 1.3), 0, 0.3)
@sfx('roll', loop=True, db=0)
def roll():
    """Eighty metres of space station, on its rim, downtown."""
    n = secs(2.2); r = rng(1901); L = np.zeros(n); low = noise(n, 1902, curve((20, -6), (45, 0), (120, -3), (500, -14), (2000, -34)))
    for i in range(6): addc(L, rec('metal_10', 0.33, tau=0.09)[:secs(0.5)], secs(i * 2.2 / 6 + r.uniform(0, 0.03)), r.uniform(0.5, 1))
    return np.tanh((0.83 * st(low) * (1 + 0.46 * np.sin(TAU * tline(n) * 3 / 2.2)) + 0.67 * ring('cave_in___starninjas_0', n, 0.363, 0.2) + 0.8 * st(L)) * 0.4)
def glassfall(a, b, qa, qb, g, seed):
    """What windows do afterwards."""
    names = ['bfh1_glass_falling_01', 'bfh1_glass_falling_02', 'bfh1_glass_falling_03', 'bfh1_glass_falling_04', 'bfh1_glass_breaking_01', 'bfh1_glass_breaking_03', 'bfh1_glass_breaking_05', 'bfh1_glass_breaking_06', 'glass_breaking', 'ledasluzta5']; r = rng(seed)
    return fade(pile(secs(1.2), (rec(a, qa), 0, 0), (rec(b, qb), 0.15, g), *[(rec(names[int(10 * r.random())], r.uniform(0.9, 1.4), tau=0.12), min(0.9, 0.1 + r.exponential(0.3)), -6 + r.uniform(-6, 0)) for _ in range(6)]), 0.002, 0.3)
takes('rain', [lambda: glassfall('glass_breaking', 'bfh1_glass_falling_01', 1.057, 0.808, 1.5, 540), lambda: glassfall('bfh1_glass_breaking_05', 'bfh1_glass_falling_04', 0.768, 1.061, -2.7, 276)], db=-4, pack='fx')
def zap(seed, hpf, crackle, gap, tau):
    """Four thousand volts, looking for the shortest way."""
    n = secs(0.9); r = rng(seed); arc = np.zeros(n); q = 0.0
    while q < 0.75: k = secs(r.uniform(0.01, 0.06)); add(arc, r.standard_normal(k) * (np.abs(np.sin(TAU * 60 * tline(k) + r.uniform(0, 3))) > 0.55) * seg(k, [(0, 1), (k / SR, 0.3)]), q, r.uniform(0.3, 1)); q += r.uniform(0.02, gap)
    c = rec('torchburning', 1.6, 25, 0.9, hp=1500)[:n]; c = np.pad(c, (0, n - len(c))); return fade(np.tanh((st(hp(arc, hpf)) + crackle * c / np.abs(c).max() * 4) * 0.74 + 0.7 * crack(n, seed + 1, 0.006, 5)) * np.exp(-tline(n) / tau), 0, 0.15)
takes('zap', [lambda: zap(1021, 896, 1.063, 0.096, 0.42), lambda: zap(1021, 2619, 0.782, 0.069, 0.73)], db=-4)
def pour(seed, a, b, q, lo, hi):
    """Rubble that has not finished yet."""
    n = secs(1.9); r = rng(seed); L = [(rec(a, q, tau=0.8, hold=0.4), 0, 0), (rec(b, q * 0.9, tau=0.7, hold=0.3), 0.15, 0), (rec('cave_in___starninjas_0', 0.9 * q, 0.8, tau=0.7, hold=0.3), 0, -14)]
    for i in range(18): t = r.exponential(0.5); L.append((rec(['bfh1_rock_falling_01', 'bfh1_rock_falling_02', 'bfh1_rock_falling_03', 'bfh1_rock_falling_05', 'bfh1_rock_falling_08'][i % 5], r.uniform(lo, hi), tau=0.25), min(t, 1.5), -2 - 4 * t + r.uniform(-4, 2)))
    return fade(warm(pile(n, *L), 1.1), 0.02, 0.5)
takes('pour', [lambda: pour(1, 'bfh1_falling_05', 'bfh1_falling_06', 0.75, 0.6, 1.1), lambda: pour(6, 'bfh1_falling_05', 'bfh1_falling_01', 0.75, 0.6, 1.1)], db=-1)
@sfx('hatch', db=0)
def hatch():
    """Ninety tonnes of lid."""
    n = secs(2.0); L = [(body(120, 48, 0.04, 0.08, 0.3, 2.2), 0, -3), (rec('metal_slam_01', 0.45, tau=0.22, hold=0.05), 0, 2), (rec('metal_sheet_01', 0.5, tau=0.2), 0.16, -2), (body(110, 44, 0.04, 0.09, 0.3, 2.2), 1.62, 0), (rec('metal_slam_01', 0.38, tau=0.3, hold=0.05), 1.62, 4), (rec('metal_05', 0.5, tau=0.4), 1.622, 0)]
    for k, (a, q) in enumerate((('metal_grit_01_44k_32bit_stereo', 0.45), ('machine_01', 0.4))): x = np.tile(rec(a, q), 4)[:secs(1.35)]; L.append((x * seg(len(x), [(0, 0), (0.2, 1), (1.25, 0.8), (1.35, 0)]), 0.3, -2 - 3 * k))
    return fade(warm(pile(n, *L), 1.3), 0, 0.1)
def beam(a, b, q, t, op, mass):
    """A girder: struck once, rings on, does not care."""
    n = secs(1.15); return fade(warm(pile(n, (body(130, 58, 0.03, 0.04, 0.2, 2.2), 0, mass), (rec(a, q, tau=t, hold=0.08), 0, 3), (rec(b, q * 1.05, tau=t * 0.8, hold=0.05), 0.002, 1), (rec('metal_open_01', q, tau=0.2), 0.03, op)), 1.2), 0, 0.3)
takes('beam', [lambda: beam('metal_05', 'metal_sheet_02', 0.62, 0.4, -6, -7), lambda: beam('metal_05', 'metal_sheet_04', 0.78, 0.35, -10, -8), lambda: beam('dull_metal_collision_14_44k_32bit_stereo', 'metal_05', 0.66, 0.4, -10, -7)], db=-1)
def truck(a, b, c, window, mass, air_, gc, pane, ring_, tau, top):
    """Twelve tonnes: the blow of a car, an octave lower and twice as long, and then the windscreen."""
    x = pile(secs(1.1), (body(105, 42, 0.04, 0.06, 0.3, 2.6), 0, mass), (air(0.8, 0.13, 43, 64, 260), 0, air_), (rec(*a, tau=0.12, hold=0.05), 0, 1), (rec(*b, tau=tau, hold=0.1), 0.002, 3), (rec(*c, tau=tau, hold=0.12), 0.07, gc), (rec(window, 0.8, tau=0.25), 0.05, pane), (rec('metal_05', 0.6, tau=0.2), 0.03, ring_))
    return fade(shape(lp(warm(x, 1.5), top, 1), (0, 0), (0.18, 0), (0.5, -8), (1.1, -22)), 0, 0.25)
takes('truck', [lambda: truck(('door_close_01', 0.79), ('metal_slam_01', 0.442), ('metal_close_01', 0.662), 'glass_breaking', 0, -12, 1.2, -3, -16.4, 0.1, 11500), lambda: truck(('slam_02', 0.82), ('metal_sheet_02', 0.719), ('metal_falling_01', 0.547), 'bfh1_glass_breaking_05', -2.7, -11.4, 2.2, -11.7, -14.7, 0.138, 11400), lambda: truck(('car_door_close', 0.754), ('metal_sheet_05', 0.433), ('bfh1_metal_hit_01', 0.54), 'glass_breaking', 0, -10, 1.8, -3.2, -21, 0.1, 9800)], db=1)
def thud(f, a, q, b):
    n = secs(0.5); return fade(warm(pile(n, (body(f, f * 0.45, 0.05, 0.09, 0.3, 2.4), 0, -8), (air(0.45, 0.13, 7, f * 0.6, 260), 0, -5), (rec(a, q, tau=0.15, hold=0.03), 0, 2), (rec(b, q * 0.8, tau=0.17), 0.004, -3)), 1.5), 0, 0.15)
takes('thud', [lambda: thud(120, 'cannon_hit_0', 0.77, 'cannon_03'), lambda: thud(108, 'boulder_drop_0', 0.66, 'cannon_03'), lambda: thud(134, 'cannon_hit_0', 0.88, 'cannon_05')], db=0)
def skid(f, seed, d):
    """Rubber. Four partials that shiver together, and the hiss of what stays on the road."""
    n = secs(d); w = 2 ** (0.128 * seg(n, [(0, 0), (0.12, 1), (d * 0.7, 0.8), (d, 0.2)])) * (1 + 0.046 * noise(n, seed, curve((3, -3), (12, 0), (60, -6), (200, -20)))); h = noise(n, seed + 1); y = sum(g * st(svf(h, np.clip(f * k * w, 60, 11000), q, 'bp')) for k, g, q in ((1, 1, 42), (2, 0.35, 42), (3, 0.21, 42), (4.02, 0.12, 42), (1.27, 0.5, 60)))
    return fade(np.tanh((st(y) + 0.33 * st(noise(n, seed + 2, curve((500, -16), (1500, -3), (3000, 0), (7000, -8), (12000, -20))))) * 0.5 * seg(n, [(0, 0), (0.04, 1), (d * 0.6, 0.85), (d, 0)]) * np.clip(1 + 0.13 * noise(n, seed + 3, curve((4, -4), (14, 0), (50, -10))), 0.2, 3)), 0.01, 0.15)
takes('screech', [lambda: skid(1024, 3, 1.1), lambda: skid(1130, 13, 0.85)], db=-6)


# ───────────────────────────── water ─────────────────────────────
@sfx('splash', db=0)
def splash():
    """A column of water goes up, and comes down again."""
    n = secs(2.3); r = rng(5700); L = [(body(120, 50, 0.04, 0.06, 0.4, 2.2), 0, -8), (rec('cannon_miss_0', 0.73, tau=0.9, hold=0.7), 0, -4), (rec('splash_04', 0.78, tau=0.6, hold=0.6), 0, -3), (rec('splash_11', 0.59, tau=0.6, hold=0.5), 0.01, 3), (rec('wave_02_cc0_18363__jasinski__alkaibeach', 0.78, 0.3, tau=0.8, hold=0.9), 0.1, -8)]
    for i in range(14): t = 0.4 + r.exponential(0.45); L.append((rec(['splash_11', 'splash_04', 'splash_03', 'splash_05', 'splash_11'][i % 5], r.uniform(0.7, 1.1), tau=0.4, hold=0.1), min(t, 1.8), -8.6 - 3 * t + r.uniform(-3, 2)))
    return fade(warm(pile(n, *L), 1.1), 0, 0.5)
takes('splish', [lambda: fade(rec('splash_05', 0.85, tau=0.3, hold=0.2)[:secs(0.7)], 0, 0.2), lambda: fade(rec('splash_11', 0.9, tau=0.3, hold=0.2)[:secs(0.8)], 0, 0.2)], db=-3)
@sfx('gush', db=-3)
def gush(): n = secs(1.5); return fade(pile(n, (rec('waterflow', 0.9, 0.6, 1.6), 0, 0), (rec('loop_water_03', 0.9, 0.3, 1.6), 0, -1), (rec('splash_04', 0.8), 0.05, -2)) * seg(n, [(0, 0), (0.08, 1), (0.8, 0.8), (1.5, 0)]), 0, 0.2)
def slosh(a, b, q):
    """A tank that is not empty: hollow drum, then the contents changing their mind."""
    n = secs(1.0); return fade(warm(pile(n, (rec('metal_10', 0.42 * q, tau=0.12), 0, -4), (rec(a, 0.6 * q, tau=0.5, hold=0.3), 0.04, 2), (rec(b, 0.55 * q, tau=0.4, hold=0.2), 0.25, -3)), 1.2), 0, 0.25)
takes('slosh', [lambda: slosh('splash_07', 'splash_11', 1.0), lambda: slosh('splash_11', 'splash_04', 1.15)], db=-2)


# ───────────────────────────── town ─────────────────────────────
@sfx('city', loop=True, db=-4)
def city():
    """Forty thousand ventilators, none of them asked to stop."""
    n = secs(4.0); T = n / SR; t = tline(n); hum = sum(g * np.sin(TAU * round(f * T) / T * t + f) for f, g in ((100, 1), (200, 0.7), (300, 0.3), (400, 0.2))); return np.tanh((ring('airvent_large_loop', n, 0.62) + 0.4 * ring('loop_generator_1', n, 0.8) + 0.25 * st(hum)) * 0.3)
@sfx('surf', loop=True, db=-3)
def surf():
    """Water, as far as anybody can see."""
    n = secs(4.6); w = rec('wave_02_cc0_18363__jasinski__alkaibeach', 1.1); w = fade(w[:min(len(w), n)], 0.35, 0.7); y = np.zeros(n); [addc(y, w, secs(at), g) for at, g in ((0.0, 1), (1.7, 0.7), (3.2, 0.85))]
    return np.tanh((st(y) + 0.06 * st(noise(n, 7401, curve((40, -9), (110, 0), (300, -12), (1500, -9), (5000, -22), (12000, -38))))) * 0.42)
@sfx('cowbells', db=-6)
def cowbells():
    """Left on a fence. In August even the cows have somewhere better to be."""
    n = secs(2.2); r = rng(7201); L = []
    for k, t in ((1, 0.0), (1.22, 0.13), (0.83, 0.31)):
        while t < 1.8: L += [(rec('metal_05', 0.804 * k, tau=0.091), t, r.uniform(-9, 0)), (rec('bfh1_metal_hit_01', 0.804 * k, tau=0.055), t + 0.001, -10.3 + r.uniform(-9, 0))]; t += r.uniform(0.3, 0.617)
    return fade(pile(n, *L), 0.002, 0.3)
@sfx('train', db=-2)
def train():
    """The elevated line, empty, on time."""
    n = secs(2.3); joints = [(rec('metal_10', 0.5, tau=0.03), i * 0.36 + o, -10 - 24 * o) for i in range(6) for o in (0, 0.085)]
    return fade(warm(pile(n, (rec('ambient_03', 1.0, 0.5, 3), 0, 0), (rec('machine_09', 0.9, 0, 2.6), 0, -2), (rec('ambient_03', 0.55, 1, 4), 0, -2), *joints) * seg(n, [(0, 0), (0.6, 0.55), (1.2, 1), (1.9, 0.6), (2.3, 0)]), 1.2), 0.05, 0.4)
def whoosh(a, q):
    """A tower, seen from a rocket."""
    return fade(rec(a, q, d=0.9), 0.005, 0.1)
takes('whoosh', [lambda: whoosh('qubodup_megaswosh1', 0.7), lambda: whoosh('qubodup_megaswosh2', 0.62), lambda: whoosh('qubodup_megaswosh1', 0.9)], db=-1)
def horn(fs, d, seed, drive=0.7, cut=2600, mid=0.6):
    """Reeds in a metal throat, heard down a street. A third apart, or it is an organ."""
    k = secs(d + 0.16); r = rng(seed); t = tline(k); bend = 1 - 0.05 * np.exp(-t / 0.03) - 0.012 * np.clip((t - d * 0.55) / 0.5, 0, 1); y = np.tanh(drive * sum(osc(f * bend * (1 + r.uniform(-0.006, 0.006)), 'saw', r.random()) for f in fs))
    return (svf(y, cut, 0.9) + mid * svf(y, 1100, 2.4, 'bp')) * seg(k, [(0, 0), (0.03, 1), (d, 0.92), (d + 0.16, 0)])
@sfx('horn3', db=-2)
def horn3(): return echoes(np.pad(horn([311, 370, 466], 1.1, 3042), (0, secs(0.15))), [(0.09, 0.25, 2000), (0.21, 0.14, 1300)])[:secs(1.4)]
def complaint(f, r, per, duty, drive, saw, sweep):
    """A parked car with an opinion: two tones that slide, through the cheapest loudspeaker there is."""
    n = secs(per * 2 * max(1, round(0.6 / per))); u = (tline(n) / per) % 2; f = np.where(u < 1, f, f * r) * 2 ** (sweep * (u % 1)); T = n / SR; f = f * round(f.mean() * T) / (f.mean() * T)
    return cone(np.tanh(drive * osc(f, 'saw' if saw else 'square')) * np.clip(lap(np.where((u % 1) < duty, 1.0, 0.0), lambda y: lp(y, 120, 1)), 0, 1))
@sfx('alarm1', loop=True, db=-3)
def alarm1(): return complaint(1469, 1.171, 0.353, 0.993, 1.5, True, 0.8)
@sfx('alarm2', loop=True, db=-3)
def alarm2(): return complaint(1856, 0.904, 0.267, 0.881, 1.7, True, 0.514)
@sfx('alarm5', loop=True, db=-4)
def alarm5(): return complaint(1015, 1.041, 0.35, 0.896, 1.07, True, 0.608)
@sfx('alarm6', loop=True, db=-3)
def alarm6(): return complaint(1587, 1.009, 0.431, 0.946, 0.88, True, -0.6)
@sfx('alarm3', loop=True, db=-2)
def alarm3():
    """Honk. Honk. Honk."""
    n = secs(1.24); x = np.zeros(n); [add(x, horn([415, 523], 0.2, 3043, 1.2, 3400, 0.8), at + 0.02) for at in (0, 0.62)]; return lap(x, lambda y: hp(y, 260, 1))
def bell(f0, d, long):
    """Hum, prime, tierce (a minor third, which is why bells sound serious), quint, nominal, and what is above them. Every partial twice, because no bell is round."""
    n = secs(d); t = tline(n); r = rng(1); x = np.zeros(n)
    for p, a, q in zip((0.5, 1, 1.2, 1.5, 2, 2.5, 2.67, 3, 4, 5.33, 6.67, 8), (0.35, 0.45, 0.7, 0.25, 1, 0.35, 0.3, 0.6, 0.5, 0.4, 0.25, 0.15), (1.6, 0.9, 0.7, 0.45, 0.6, 0.3, 0.3, 0.4, 0.28, 0.18, 0.12, 0.08)):
        for s in (-1, 1): x += 0.5 * a * np.sin(TAU * f0 * p * (1 + s * 0.0011 * r.uniform(0.4, 1.5)) * t + r.uniform(0, 6)) * np.exp(-t / (q * long))
    c = rec('bfh1_metal_hit_05', 0.6, tau=0.05)[:n]; x /= np.abs(x).max(); x[:len(c)] += 0.24 * c / np.abs(c).max(); return x * (1 - np.exp(-t / 0.0008))
@sfx('church', db=-3)
def church():
    """It strikes the hour. Which one, nobody is there to ask."""
    n = secs(2.6); x = np.zeros(n)
    for i, at in enumerate((0, 0.524, 1.048)): add(x, bell(569 * (0.84 if i % 2 else 1), 2.6 - at, 1.77), at)
    return fade(echoes(x, [(0.19, 0.3, 2200), (0.37, 0.2, 1400)])[:n], 0, 0.8)
@sfx('foghorn', db=-2)
def foghorn():
    """Something with forty thousand tonnes and the right of way."""
    n = secs(2.1); q = 1.04; t = tline(n); x = np.pad(rec('foghorn_kinda_gross', q, 0, 1.7), (0, n))[:n]; y = np.tanh(0.5 * sum(np.sin(TAU * 82 * q * k * t + k * k) * k ** -0.55 for k in range(1, 16))) * seg(n, [(0, 0), (0.12, 1), (1.4, 1), (1.65, 0), (2.1, 0)])
    return fade(echoes(lp(np.tanh(st(x) * 0.4 + 0.55 * st(y)), 2700), [(0.23, 0.44, 900), (0.5, 0.28, 600)])[:n], 0.05, 0.4)


# ───────────────────────────── money ─────────────────────────────
@sfx('cash', db=-1, pack='fx')
def cash():
    """The drawer, the bell, the change."""
    n = secs(0.95); return fade(pile(n, (rec('metal_12', 0.88, tau=0.3, hold=0.2), 0, 3.8), (rec('bell', 0.95, tau=0.35, hold=0.05), 0.05, -3.5), (rec('coin_drop', 0.92, 0, d=1.0, tau=0.3, hold=0.2), 0.05, 0), (rec('typewriter1', 1.0), 0, -8), (rec('bfh1_metal_falling_01', 1.2, tau=0.2, hold=0.1), 0.05, -4)), 0, 0.25)
takes('coin', [lambda: fade(pile(secs(0.55), (rec('item_coins_03', 1.0, tau=0.2, hold=0.05), 0, 0), (rec('item_coins_02', 1.1, tau=0.2), 0.03, -13)), 0, 0.12), lambda: fade(rec('coin_drop', 1.05, tau=0.16, hold=0.12)[:secs(0.5)], 0, 0.12), lambda: fade(pile(secs(0.5), (rec('item_coins_03', 0.86, tau=0.2, hold=0.05), 0, 0), (rec('metal_11', 1.2, tau=0.1), 0.05, -8)), 0, 0.12)], db=-4, pack='fx')
