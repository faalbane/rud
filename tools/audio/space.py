"""Where there is no air: the docking and its organ, the Moon, what lives on the far side of it, and the end of the world."""
from dsp import *
from sfx import sfx, shard, bell
from hazards import whole, flutter, crumbs, takes
from real import pile, rec

mid = lambda m: 440.0 * 2 ** ((m - 69) / 12)

# ───────────────────────────── aboard ─────────────────────────────
@sfx('cabin', loop=True, db=-3)
def cabin():
    """The radio is off. Fans, pumps, and a hull that is getting colder."""
    n = secs(2.0); T = n / SR; t = tline(n); hum = sum(g * np.sin(TAU * round(f * T) / T * t + p) for f, g, p in ((60, 1, 0), (120, 0.55, 1), (180, 0.2, 2), (240, 0.24, 0.5), (361, 0.09, 2.2)))
    air = noise(n, 2001, curve((60, -18), (190, 0), (420, -4), (1200, -20), (4000, -40))); tick_ = grains(n, 2002, 1.4, lambda r: (grit(r.uniform(500, 1100), 0.012, r), r.uniform(0.3, 1)))
    return np.tanh(0.22 * hum * flutter(n, 2003, 1, 3, 0.2, 0.5) + 0.3 * air + 0.5 * tick_)


@sfx('jet', loop=True, db=-3)
def jet():
    """Cold-gas thrusters, heard through the wall they are bolted to."""
    n = secs(1.3); x = noise(n, 2011, curve((80, -16), (240, 0), (700, -3), (1800, -14), (6000, -34))) * flutter(n, 2012, 28, 60, 0.45, 0.2); f = whole(np.full(n, 146.0)); return np.tanh(0.5 * x + 0.12 * osc(f, 'tri') * flutter(n, 2013, 6, 20, 0.4, 0.2))


def valve(seed):
    r = rng(seed); n = secs(0.12); e = r.standard_normal(n) * exp_env(n, 0.0009); f = r.uniform(620, 900); return np.tanh(norm(modes(e, [f, f * 1.9, f * 3.3], [0.009, 0.006, 0.003])) + 0.55 * sub(n, 190, 105, 0.01, 0.016, 1.6) + 0.12 * lp(r.standard_normal(n), 1400) * exp_env(n, 0.03))


takes('valve', valve, (2021, 2032, 2043), db=-6)


@sfx('clamps', stereo=True, db=0)
def clamps():
    """Contact. Then twelve latches in four groups, all the way round, and the hiss of two pressures becoming one."""
    n = secs(2.3); r = rng(2051); out = np.zeros((2, n)); k = secs(0.55)
    for t, g, p, f0 in ((0.0, 0.55, 0.5, 150), (0.13, 0.8, 0.2, 112), (0.25, 0.85, 0.8, 121), (0.36, 0.9, 0.3, 104), (0.47, 1.0, 0.7, 116), (0.66, 1.15, 0.5, 74)):
        e = np.zeros(k); add(e, r.standard_normal(k) * exp_env(k, 0.002), 0); add(e, r.standard_normal(k) * exp_env(k, 0.0015), 0.022, 0.6)
        x = norm(modes(e, f0 * np.array([1, 1.83, 2.9, 4.4, 6.7, 10.3, 15]), 0.15 / (1 + 0.35 * np.arange(7)), 1 / (1 + 0.2 * np.arange(7)))) + 0.75 * sub(k, f0 * 1.3, f0 * 0.45, 0.03, 0.1, 2.4) + 0.25 * lp(e, 3500); add(out[0], x, t, g * (1.2 - p)); add(out[1], x, t + 0.0004, g * (0.2 + p))
    for c in range(2): add(out[c], svf(noise(secs(1.5), 2052 + c), expseg(secs(1.5), [(0, 5200), (0.5, 2600), (1.5, 700)]), 1.1, 'bp') * expseg(secs(1.5), [(0, 0.05), (0.06, 1), (0.5, 0.35), (1.5, 0.005)]), 0.7, 0.4)
    return fade(np.tanh(reverb(out, ir(0.7, 2055, 1400), 0.22)[:, :n] * 1.1), 0, 0.2)


# ───────────────────────────── the organ ─────────────────────────────
# Four bars of 4/4 at 80 bpm. The bass walks up D E F G and never arrives; the arrival is 'docked', and only the player can play it.
S16 = secs(0.1875); BARO = 16 * S16; LO = 4 * BARO
STOPS = {'flute': (1, 0.16, 0.06, 0.02), 'diapason': (1, 0.55, 0.34, 0.2, 0.13, 0.08, 0.05, 0.03), 'reed': (0.8, 0.9, 1, 0.75, 0.6, 0.5, 0.38, 0.28, 0.2, 0.14)}


def pipe(m, n, ranks, stop, seed, attack=0.05, release=0.12):
    """One key on several ranks. ranks: octave offsets in semitones -> level. Pipes speak with a little chiff and are never quite in tune with each other."""
    r = rng(seed); k = n + secs(release); t = tline(k); x = np.zeros(k)
    for o, g in ranks:
        f = mid(m + o) * (1 + r.uniform(-0.0016, 0.0016)); w = TAU * f * t + r.uniform(0, 6)
        for h, a in enumerate(STOPS[stop]):
            if f * (h + 1) < 7500: x += g * a * np.sin((h + 1) * w)
    chiff = svf(r.standard_normal(k), min(mid(m) * 3, 5000), 5, 'bp') * np.exp(-t / 0.035); env = (1 - np.exp(-t / attack)) * np.where(t < n / SR, 1, np.exp(-(t - n / SR) / (release * 0.35))); return fade((x + 0.05 * chiff) * env, 0.002, 0.01)


HALL = lambda seed, s=3.2: ir(s, seed, 1500, 0.02, 5200)
def nave(x, h, wet):
    s = np.zeros((2, x.shape[1])); s[:, :h.shape[1]] = h; return x + wet * np.array([np.fft.irfft(np.fft.rfft(x[c]) * np.fft.rfft(s[c]), x.shape[1]) for c in range(2)])


CHORDS = [(38, (62, 65, 69)), (40, (60, 64, 67)), (41, (60, 65, 69)), (43, (62, 67, 70))]
def pan(out, x, i, p, g=1.0): addc(out[0], x, i, g * np.cos(p * np.pi / 2) * 1.41); addc(out[1], x, i + 11, g * np.sin(p * np.pi / 2) * 1.41)


@sfx('organ1', loop=True, stereo=True, pack='pads')
def organ1():
    """Pedal and soft flutes: somebody is in the building."""
    out = np.zeros((2, LO))
    for b, (root, ch) in enumerate(CHORDS):
        pan(out, pipe(root, BARO, ((-12, 0.9), (0, 0.8), (12, 0.22)), 'flute', 2100 + b, 0.16, 0.5), b * BARO, 0.5, 0.62)
        for i, m in enumerate(ch): pan(out, pipe(m, BARO, ((-12, 0.5), (0, 0.8)), 'flute', 2110 + b * 5 + i, 0.3, 0.7), b * BARO, 0.2 + 0.3 * i, 0.26)
        for q in range(4):
            for i, m in enumerate(ch): pan(out, pipe(m, int(S16 * 2.6), ((0, 0.7), (12, 0.5)), 'flute', 2140 + b * 16 + q * 4 + i, 0.03, 0.2), b * BARO + q * 4 * S16, 0.25 + 0.25 * i, 0.12 if q else 0.17)
    y = nave(out, HALL(2191), 0.85); return y / np.std(y) * 0.2


@sfx('organ2', loop=True, stereo=True, pack='pads')
def organ2():
    """Everything else: running sixteenths, a line on top that climbs for as long as you hold it, and the big pipes."""
    out = np.zeros((2, LO)); run = (0, 2, 1, 3, 2, 4, 3, 5, 4, 3, 5, 4, 2, 3, 1, 2); TOP = [((0, 74, 6), (6, 76, 2), (8, 77, 8)), ((0, 79, 6), (6, 77, 2), (8, 76, 8)), ((0, 77, 6), (6, 79, 2), (8, 81, 8)), ((0, 82, 6), (6, 81, 2), (8, 79, 4), (12, 85, 4))]
    for b, (root, ch) in enumerate(CHORDS):
        tones = [ch[0], ch[1], ch[2], ch[0] + 12, ch[1] + 12, ch[2] + 12]
        pan(out, pipe(root, BARO, ((-12, 1), (0, 1), (7, 0.18), (12, 0.45)), 'reed', 2200 + b, 0.07, 0.3), b * BARO, 0.5, 0.3)
        for k in range(16): pan(out, pipe(tones[run[k]], int(S16 * 0.92), ((0, 1), (12, 0.55), (24, 0.16)), 'diapason', 2210 + b * 16 + k, 0.012, 0.07), b * BARO + k * S16, 0.5 + 0.38 * np.sin(k * 1.9), 0.2 * (1.15 if k % 4 == 0 else 0.9))
        for at, m, d in TOP[b]: pan(out, pipe(m, int(d * S16 * 0.97), ((-12, 0.8), (0, 1), (12, 0.4), (19, 0.14)), 'diapason', 2300 + b * 8 + at, 0.03, 0.2), b * BARO + at * S16, 0.42, 0.27)
        for i, m in enumerate(ch): pan(out, pipe(m, BARO, ((0, 0.8), (12, 0.3)), 'diapason', 2340 + b * 4 + i, 0.09, 0.4), b * BARO, 0.15 + 0.35 * i, 0.15)
    y = nave(out, HALL(2391, 3.6), 0.6); return y / np.std(y) * 0.2


@sfx('docked', stereo=True, db=2)
def docked():
    """D major, at last, with every stop pulled out."""
    n = secs(4.6); hold = secs(2.2); out = np.zeros((2, n + secs(1)))
    for i, m in enumerate((38, 50, 57, 62, 66, 69, 74, 78, 81, 86)):
        x = pipe(m, hold, ((-12, 1.0), (0, 1), (12, 0.4), (19, 0.1)) if m < 60 else ((0, 1), (12, 0.45), (19, 0.12)), 'reed' if m < 60 else 'diapason', 2400 + i, 0.03 + 0.012 * (i % 3), 0.35); p = 0.5 + 0.4 * np.sin(i * 2.3)
        for c, g in ((0, np.cos(p * np.pi / 2)), (1, np.sin(p * np.pi / 2))): add(out[c], x, 0.0, (0.5 if m < 60 else 0.3) * g)
    swell = np.interp(tline(out.shape[1]), [0, 0.25, 1.1, 2.3], [0.8, 0.85, 1.1, 1.15]); y = reverb(out * swell, HALL(2491, 3.4), 0.75)[:, :n]; y = y / np.std(y[:, :hold]) * 0.26; hit = 0.75 * sub(n, 110, 36.7, 0.12, 0.6, 2.4) + 0.5 * boom(n, 2492, 2200, 120, 0.1, 0.3, 3)
    for c in range(2): y[c] += hit * 0.55 + 0.12 * hp(rng(2493 + c).standard_normal(n), 3800) * expseg(n, [(0, 0.5), (0.06, 1), (0.7, 0.3), (4.6, 0.002)])
    return fade(np.tanh(y * 1.3), 0.002, 0.6)


# ───────────────────────────── the Moon ─────────────────────────────
@sfx('moonhit', db=2)
def moonhit():
    """No air, so nothing to hear. This is the ground telling the ship's bones about it."""
    n = secs(2.9); x = 1.0 * sub(n, 96, 27, 0.35, 0.95, 3.6) + 0.9 * lp(boom(n, 2501, 900, 90, 0.2, 0.7, 6, 0.6), 420, 2); add(x, 0.8 * sub(secs(2.2), 70, 24, 0.3, 0.7, 3.2), 0.34); low = noise(n, 2502, curve((18, -6), (36, 0), (90, -1), (200, -9), (520, -34))) * flutter(n, 2503, 3, 9, 0.75, 0.05) * expseg(n, [(0, 0.05), (0.4, 1), (1.2, 0.45), (2.9, 0.008)])
    f = 92 * np.array([1, 1.62, 2.4, 3.3]); hull = norm(modes(rng(2504).standard_normal(n) * (exp_env(n, 0.01) + 0.05 * exp_env(n, 0.9)), f, [0.3, 0.22, 0.15, 0.1], bend=expseg(n, [(0, 1), (2.9, 0.72)])))
    ship = pile(n, (rec('iron_door_0', 0.5, tau=0.5, hold=0.06), 0, 0), (rec('bfh1_metal_hit_02', 0.42, tau=0.4, hold=0.05), 0.004, -2), (rec('metal_slam_01', 0.55, tau=0.4), 0.012, -4), (rec('keys_03', 0.55, tau=0.5), 0.11, -15), (rec('metal_close_01', 0.6, tau=0.3), 0.36, -14))  # what a telephone hears of it: frames, lockers, a spanner somebody forgot
    return fade(np.tanh((lp(x, 950, 2) + 0.45 * low + 0.4 * hull) * 1.1 + 3.4 * lp(ship, 2400, 2)), 0, 0.5)


@sfx('hum', loop=True, db=0)
def hum():
    """The alien power core. It has been on for eleven thousand years and nobody has complained."""
    n = secs(2.9); T = n / SR; t = tline(n); c = lambda k: TAU * k * t / T; f0 = round(58 * T) / T
    car = osc(np.full(n, f0), 'saw') + 0.8 * osc(np.full(n, f0 + 2 / T), 'saw', 0.4) + 0.6 * osc(np.full(n, round(f0 * 1.4142 * T) / T), 'square', 0.2)
    y = lap(car, lambda z: sum(svf(z, np.tile(q * (1 + d * np.sin(c(k) + p)), 2), 7, 'bp') * g for q, d, k, p, g in ((330, 0.5, 1, 0, 1), (760, 0.42, 2, 1.7, 0.75), (1650, 0.3, 3, 4, 0.4)))); fm = np.sin(c(round(407 * T)) + 5.5 * np.sin(c(round(116 * T))) * (0.5 + 0.5 * np.sin(c(1))))
    bug = np.sin(c(round(2210 * T)) + 3 * np.sin(c(round(13 * T)))) * (0.5 + 0.5 * np.sin(c(round(9.7 * T)))) ** 3; return np.tanh(y / y.std() * 0.42 + 0.16 * fm * (0.6 + 0.4 * np.sin(c(3))) + 0.05 * bug + 0.35 * np.sin(c(round(f0 * T))))


@sfx('darkpad', loop=True, stereo=True, pack='pads', db=0)
def darkpad():
    """Past the terminator. Nothing moves, and it is doing it on purpose."""
    n = secs(8.0); T = n / SR; t = tline(n); out = []
    for ch in range(2):
        x = np.zeros(n)
        for i, (m, g) in enumerate([(26, 0.9), (38, 0.7), (39, 0.34), (45, 0.4), (50, 0.3), (56, 0.26), (57, 0.22), (63, 0.13), (68, 0.09), (74.4, 0.06)]):
            f = whole(np.full(n, mid(m)) * (1 + 0.004 * np.sin(TAU * (1 + i % 3) * t / T + i * 1.7 + ch))); a = 0.55 + 0.45 * np.sin(TAU * (1 + (i * 2 + ch) % 4) * t / T + i * 2.4 + ch * 1.3); x += g * a * (np.sin(TAU * np.cumsum(f) / SR + ch * i) + 0.15 * np.sin(TAU * 3 * np.cumsum(f) / SR))
        br = noise(n, 2551 + ch); br = circ(br, lambda q: sum(g * np.exp(-(np.log2(q / mid(m)) ** 2) / 0.00025) for m, g in ((62, 1), (63, 0.7), (69, 0.7), (74, 0.5), (80, 0.35), (81, 0.3)))); br /= br.std(); x += 0.42 * br * (0.5 + 0.5 * np.sin(TAU * 2 * t / T + 2 + ch)) ** 2
        s = np.zeros(n); r = rng(2561 + ch)
        for q in (0.8, 3.1, 5.6): k = secs(1.9); f = r.uniform(190, 420) * np.array([1, 1.47, 2.09, 2.83, 3.7]); addc(s, fade(norm(modes(r.standard_normal(k) * exp_env(k, 0.004), f, 0.34 / (1 + 0.3 * np.arange(5))))[::-1], 0.3, 0.02), secs(q + 0.5 * ch), r.uniform(0.5, 1))  # scrapes, backwards
        out.append(x + 0.3 * s)
    y = nave(np.array(out), HALL(2571, 4.2), 0.5); return np.tanh(y / np.std(y) * 0.3)


@sfx('core', stereo=True, db=3)
def core():
    """Eleven thousand years of power, all at once."""
    n = secs(3.6); r = rng(2601); c0 = 0.9 * crack(n, 2602, 0.012, 9) + 1.0 * boom(n, 2603, 5200, 110, 0.3, 0.55, 6, 0.4) + 0.85 * sub(n, 150, 27, 0.35, 1.0, 3.2); out = []
    beam_ = sum(np.sin(TAU * np.cumsum(expseg(n, [(0, a), (0.35, b), (3.6, 38)])) / SR + 6 * np.exp(-tline(n) / 0.5) * np.sin(TAU * 97 * m * tline(n))) for a, b, m in ((6200, 420, 1), (4100, 260, 1.31), (2700, 170, 0.77))) * expseg(n, [(0, 1), (0.5, 0.45), (3.6, 0.004)]) / 3
    for c in range(2):
        arc = np.zeros(n); q = 0.0
        while q < 2.6: k = secs(r.uniform(0.015, 0.12)); f = r.uniform(70, 150); add(arc, r.standard_normal(k) * (np.sin(TAU * f * tline(k)) > r.uniform(-0.2, 0.5)) * seg(k, [(0, 1), (k / SR, 0.2)]), q, r.uniform(0.3, 1) * np.exp(-q / 1.1)); q += r.uniform(0.02, 0.05 + 0.09 * q)
        out.append(np.tanh(c0 + 0.65 * beam_ + 0.4 * bp(arc, 700, 6500) + 0.28 * noise(n, 2611 + c, curve((26, -5), (60, 0), (200, -6), (900, -20))) * expseg(n, [(0, 0.05), (0.3, 1), (3.6, 0.01)])))
    return fade(np.array(out), 0, 0.4)


def alien(seed):
    """Extraterrestrial real estate, breaking in an unfamiliar key."""
    n = secs(0.95); r = rng(seed); f = r.uniform(700, 1100); w = np.cumsum(expseg(n, [(0, f * 2.4), (0.12, f), (0.95, f * 0.22)]) * (1 + 0.09 * np.sin(TAU * r.uniform(17, 27) * tline(n)))) / SR
    e = r.standard_normal(n) * exp_env(n, 0.0015); g = norm(modes(e, r.uniform(410, 560) * np.array([1, 1.41, 2.24, 3.17, 4.9]), 0.12 / (1 + 0.4 * np.arange(5)))); return np.tanh(0.5 * np.sin(TAU * w + 2.2 * np.sin(TAU * 1.51 * w)) * exp_env(n, 0.24) + 0.6 * g + 0.6 * sub(n, 130, 48, 0.05, 0.12, 2.4) + 0.4 * boom(n, seed + 1, 2400, 220, 0.06, 0.1, 3))


takes('alien', alien, (2631, 2642), db=-2)


# ───────────────────────────── the end ─────────────────────────────
@sfx('tone', loop=True, db=-1)
def tone():
    """The last note. Low D, and enough of its family for a phone to carry it."""
    n = secs(2.18); t = tline(n) / 2.18; k = 80; return np.tanh(1.5 * (0.8 * np.sin(TAU * k * t) + 0.62 * np.sin(TAU * 2 * k * t) + 0.34 * np.sin(TAU * (2 * k + 1) * t) + 0.3 * np.sin(TAU * 3 * k * t + 1) + 0.13 * np.sin(TAU * (4 * k - 1) * t) + 0.06 * np.sin(TAU * 6 * k * t)) * (1 + 0.08 * np.sin(TAU * 2 * t)))


@sfx('worldhit', stereo=True, db=1)
def worldhit():
    """Something small arriving, from very far away. Then the crust: one crack, ten, all of them. Ends where 'worldend' begins, 1.93 s in."""
    L_ = 1.93; n = secs(L_ + 0.05); t = tline(n); u = np.clip(t / L_, 0, 1); hit = 0.9 * lp(crack(n, 2701, 0.012, 6), 3000, 2) + 1.0 * boom(n, 2702, 1900, 80, 0.2, 0.42, 5, 0.5) + 0.9 * sub(n, 92, 26, 0.3, 0.7, 3); out = []
    for c in range(2):
        cr = np.zeros(n); r = rng(2711 + c); q = 0.25
        while q < L_ - 0.02: k = secs(0.22); add(cr, crack(k, int(r.integers(1e6)), r.uniform(0.002, 0.006), 6) * 0.6 + 0.7 * boom(k, int(r.integers(1e6)), 3400, 160, 0.03, 0.05, 4), q, r.uniform(0.35, 0.8) * (0.25 + 0.75 * (q / L_) ** 1.4)); q += r.uniform(0.6, 1.4) * 0.2 * (1 - 0.9 * q / L_)
        rise = svf(noise(n, 2721 + c, curve((30, -4), (90, 0), (500, -5), (3000, -14))), 90 * 2 ** (u * 5.6), 1.0) * u ** 2.2; groan = svf(osc(41 * 2 ** (u ** 2 * 1.1) * (1 + 0.004 * c), 'saw') + osc(43.6 * 2 ** (u ** 2 * 1.1), 'saw', 0.4), 160 * 2 ** (u * 3.2), 1.6) * u ** 1.6
        out.append(np.tanh(hit + 0.75 * cr + 0.75 * rise + 0.42 * groan))
    return fade(np.array(out), 0, 0.045)


@sfx('worldend', stereo=True, db=3)
def worldend():
    """All of it."""
    n = secs(4.6); core_ = 1.1 * crack(n, 2801, 0.03, 10) + 0.9 * sub(n, 140, 24, 0.7, 1.4, 3.6); out = []
    for i, (d, g, f0, f1, sw, tau) in enumerate([(0.012, 1.2, 9500, 170, 0.8, 0.9), (0.3, 1, 7000, 130, 0.7, 0.8), (0.7, 0.85, 4600, 100, 0.7, 0.9)]): add(core_, boom(secs(3.8), 2810 + i * 3, f0, f1, sw, tau, 6, 0.4), d, g)
    fall_ = expseg(n, [(0, 1.06), (0.12, 1), (1.4, 0.94), (4.6, 0.5)])
    for c in range(2):
        ch = sum(osc(mid(m) * fall_ * (1 + (c - 0.5) * 0.007 * (-1) ** i), 'saw', 0.17 * i + 0.3 * c) * g for i, (m, g) in enumerate([(26, 1), (33, 0.8), (38, 0.9), (45, 0.7), (50, 0.7), (53, 0.6), (57, 0.5), (62, 0.45), (63, 0.3), (69, 0.3)]))
        ch = svf(ch, expseg(n, [(0, 7000), (0.7, 2600), (4.6, 110)]), 0.9) * expseg(n, [(0, 0.7), (0.15, 1), (1.6, 0.4), (4.6, 0.004)]); sky = svf(noise(n, 2831 + c, curve((50, -6), (240, 0), (1600, -3), (9000, -14))), expseg(n, [(0, 9000), (1.2, 3600), (4.6, 200)]), 0.7) * flutter(n, 2833 + c, 14, 44, 0.8) * expseg(n, [(0, 1), (1.0, 0.45), (4.6, 0.003)])
        rock = crumbs(n, 2835 + c, 90, 110, 1300, (0.008, 0.028), 1.1, 0.5); out.append(np.tanh(core_ * 1.15 + 0.2 * ch + 0.45 * sky + 0.45 * rock))
    return fade(np.array(out), 0, 0.6)


@sfx('ding', db=-3, pack='fx')
def ding():
    """Your floor."""
    n = secs(0.95); return bp(bell(n, 1318.5, 0.34, 0.7, 2.76) + 0.5 * bell(n, 1318.5 * 2.003, 0.18, 0.4, 2.0), 350, 7000, 1)
