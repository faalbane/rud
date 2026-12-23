"""What version 3 says out loud: a place in reach, the way down, a dry tank, traffic that is late, medals, the last five seconds, and a town with nobody in it."""
from dsp import *
from sfx import sfx, bell


@sfx('lock', db=-4)
def lock():
    """A latch in felt, and two notes that agree with each other."""
    n = secs(0.62); r = rng(3001); x = np.zeros(n); k = secs(0.09)
    add(x, 0.55 * norm(modes(r.standard_normal(k) * exp_env(k, 0.0012), [520, 1240, 2310], [0.02, 0.012, 0.007])) + 0.5 * sub(k, 190, 95, 0.012, 0.022), 0)
    for at, f, g in [(0.014, 293.7, 1), (0.1, 440.0, 0.9)]: m = secs(0.5); t = tline(m); add(x, np.sin(TAU * f * t + 0.9 * np.exp(-t / 0.05) * np.sin(TAU * f * 2 * t)) * exp_env(m, 0.13) * (1 - np.exp(-t / 0.002)), at, 0.5 * g)
    return x


@sfx('arrive', stereo=True, db=-2)
def arrive():
    """The ship tips over and the air gets hold of it: 1.2 seconds of being pulled, up to the clouds (sfx punch)."""
    n = secs(1.32); u = np.linspace(0, 1, n); low = 0.9 * sub(n, 92, 37, 0.1, 0.34, 2.0); out = []
    for c in range(2):
        air = svf(noise(n, 3010 + c), 170 * 2 ** (u * 4.8), 1.1, 'bp'); tone = svf(osc(55 * 2 ** (u ** 1.5) * (1 + (c - 0.5) * 0.007), 'saw') + 0.5 * osc(82.4 * 2 ** (u ** 1.5), 'saw', 0.3), 130 * 2 ** (u * 3.4), 1.2)
        out.append(np.tanh(low + 1.25 * air * (0.12 + 0.88 * u ** 1.7) + 0.42 * tone * (0.2 + 0.8 * u)))
    return np.array(out) * seg(n, [(0, 0), (0.008, 1), (1.2, 1), (1.32, 0)])


@sfx('dry')
def dry():
    """The last of the fuel goes through a pump that was built for liquids. Then pressure leaves, a valve gives up, and a turbine has nothing left to do."""
    n = secs(2.7); x = np.zeros(n); r = rng(3020)
    for i, (at, g, d) in enumerate([(0, 1, 0.16), (0.23, 0.8, 0.13), (0.41, 0.9, 0.1), (0.62, 0.55, 0.12), (0.92, 0.34, 0.09)]):
        k = secs(d + 0.12); add(x, (boom(k, 3021 + i, 1500, 140, 0.05, 0.2, 3) + 0.5 * sub(k, 120, 48, 0.03, 0.06)) * seg(k, [(0, 0), (0.006, 1), (d, 0.5), (d + 0.12, 0)]), at, g)
    k = secs(1.55); u = np.linspace(0, 1, k); add(x, norm(svf(noise(k, 3030), 3000 * 2 ** (-u * 2.6), 1.5, 'bp')) * (1 - u) ** 1.6 * np.minimum(1, u * 30), 1.02, 0.5)
    k = secs(0.45); add(x, norm(modes(r.standard_normal(k) * exp_env(k, 0.0015), [310, 742, 1190, 1933], [0.09, 0.06, 0.04, 0.02])), 1.05, 0.6)
    k = secs(2.1); u = np.linspace(0, 1, k); f = 330 * 2 ** (-u ** 0.7 * 2.4); add(x, svf(osc(f, 'saw') + 0.5 * osc(f * 1.5, 'tri'), f * 3 + 80, 1.4) * (1 - u) ** 1.3, 0.08, 0.3); return np.tanh(x * 1.1)


def horn(fs, blasts, seed):
    """Reeds in a metal throat, heard down a street."""
    n = secs(blasts[-1][0] + blasts[-1][1] + 0.3); out = np.zeros(n); r = rng(seed)
    for at, d in blasts:
        k = secs(d + 0.16); t = tline(k); bend = 1 - 0.06 * np.exp(-t / 0.02) - 0.014 * np.clip((t - d * 0.55) / 0.5, 0, 1); y = np.tanh(0.9 * sum(osc(f * bend * (1 + r.uniform(-0.004, 0.004)), 'saw', r.random()) for f in fs))
        add(out, (svf(y, 2300, 0.9) + 0.6 * svf(y, 1100, 2.4, 'bp')) * seg(k, [(0, 0), (0.025, 1), (d, 0.92), (d + 0.16, 0)]), at, 0.5)
    return echoes(out, [(0.09, 0.25, 2000), (0.21, 0.14, 1300)])[:n]


@sfx('horn1', db=-2)
def horn1(): return horn([233.1, 277.2, 349.2], [(0, 0.2), (0.32, 0.85)], 3040)
@sfx('horn2', db=-3)
def horn2(): return horn([415.3, 523.3], [(0, 0.1), (0.19, 0.42)], 3041)
@sfx('horn3', db=-2)
def horn3(): return horn([185.0, 220.0, 277.2, 370.0], [(0, 1.0)], 3042)


def medal(k):
    """Struck, not awarded. One more voice for every step."""
    d = 0.8 + 0.25 * k; n = secs(d + 0.45); r = rng(3050 + k); lead = [0, 0.1, 0.2][:k]; fs = [[146.8, 293.7, 440, 587.3], [146.8, 293.7, 440, 587.3, 740], [146.8, 293.7, 440, 587.3, 740, 880, 1174.7]][k - 1]; out = np.zeros((2, n)); t0 = lead[-1]; s = secs(1.1)
    strike = 0.55 * norm(modes(r.standard_normal(s) * exp_env(s, 0.0016), np.array([523, 1187, 1893, 2950, 4120]) * [1, 1.122, 1.26][k - 1], [0.42, 0.3, 0.18, 0.1, 0.06])) + 0.5 * sub(s, 150, 73.4, 0.03, 0.12, 2)
    for c in range(2):
        for i, at in enumerate(lead):
            last = i == k - 1; m = secs(d if last else 0.11); t = tline(m); L = m / SR; e = seg(m, [(0, 0), (0.016, 1), (min(0.12, L * 0.6), 0.75), (L * 0.55, 0.55), (L, 0)]); q = fs if last else [f * [0.75, 0.89][i] for f in fs[:4]]
            y = sum(osc(np.full(m, f * (1 + (c - 0.5) * 0.005)), 'saw', 0.21 * j + 0.4 * c) for j, f in enumerate(q)) / len(q) ** 0.5; add(out[c], svf(y, 700 + (2500 + 800 * k) * e, 0.9) * e, at, 0.42)
        add(out[c], strike, t0, 1.0)
    h = ir(0.8, 3055, 2800); return np.tanh(reverb(out, h, 0.22)[:, :n] * 1.1)


@sfx('medal1', stereo=True, db=-3)
def medal1(): return medal(1)
@sfx('medal2', stereo=True, db=-2)
def medal2(): return medal(2)
@sfx('medal3', stereo=True, db=-1)
def medal3(): return medal(3)


@sfx('tock', db=-1)
def tock():
    """One second less. A big clock in a small room."""
    n = secs(0.5); r = rng(3060); return np.tanh(1.15 * norm(modes(r.standard_normal(n) * exp_env(n, 0.0012), [392, 1046, 1870, 3120], [0.09, 0.06, 0.035, 0.018])) + 0.55 * sub(n, 140, 62, 0.03, 0.08, 2.2))


@sfx('city', loop=True, db=-4)
def city():
    """A town that runs by itself: ventilation, and traffic a few streets away. No sirens, nobody is left to call them."""
    n = secs(5.2); base = noise(n, 3070, curve((40, -10), (90, 0), (260, -4), (700, -13), (2500, -30))); wash = noise(n, 3071, curve((150, -14), (420, 0), (900, -4), (2600, -20))); e = np.zeros(n); r = rng(3072); t = tline(n)
    for i in range(9): c, w, g = r.uniform(0, n / SR), r.uniform(0.28, 0.6), r.uniform(0.3, 1); d = (t - c + n / SR / 2) % (n / SR) - n / SR / 2; e += g * np.exp(-0.5 * (d / w) ** 2)
    return np.tanh((0.7 * base + 0.6 * wash * e) * 0.5)
