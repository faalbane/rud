"""Hold music for the claims department. 16 bars of bossa in D major, played with total sincerity through a telephone."""
from dsp import *

E8 = 9728; BAR = 8 * E8; BARS = 16; L = BARS * BAR
mid = lambda m: 440.0 * 2 ** ((m - 69) / 12)
# bar -> [(eighth, bass, voicing)]
CH = [[(0, 38, (54, 57, 61, 64))], [(0, 38, (54, 57, 61, 64))], [(0, 35, (51, 57, 60, 66))], [(0, 35, (51, 57, 60, 63))], [(0, 40, (55, 59, 62, 66))], [(0, 33, (55, 59, 61, 66))], [(0, 38, (54, 57, 61, 64))], [(0, 33, (55, 60, 64, 67)), (4, 38, (54, 60, 63, 66))],
      [(0, 43, (54, 59, 62, 66))], [(0, 43, (55, 58, 62, 64))], [(0, 42, (52, 57, 61, 64))], [(0, 35, (51, 57, 60, 66))], [(0, 40, (55, 59, 62, 66))], [(0, 33, (55, 59, 62, 66)), (4, 33, (55, 58, 61, 64))], [(0, 38, (54, 59, 61, 64))], [(0, 33, (55, 59, 61, 66))]]
TUNE = [[(0, 78, 3), (3, 76, 1), (4, 78, 2), (6, 81, 2)], [(1, 78, 5), (7, 74, 1)], [(0, 75, 3), (3, 72, 1), (4, 75, 2), (6, 78, 2)], [(1, 81, 4), (6, 79, 1), (7, 78, 1)], [(0, 79, 3), (3, 78, 1), (4, 79, 2), (6, 83, 2)], [(1, 85, 3), (4, 83, 1), (5, 81, 1), (6, 79, 1), (7, 76, 1)],
        [(0, 78, 6)], [(3, 72, 1), (4, 75, 1), (5, 78, 1), (6, 81, 1), (7, 84, 1)], [(0, 83, 3), (3, 81, 1), (4, 83, 2), (6, 86, 2)], [(0, 82, 3), (3, 81, 1), (4, 82, 2), (6, 86, 2)], [(0, 85, 3), (3, 81, 1), (4, 78, 3), (7, 76, 1)], [(0, 75, 3), (3, 78, 1), (4, 81, 2), (6, 84, 2)],
        [(0, 83, 3), (3, 79, 1), (4, 76, 2), (6, 79, 2)], [(0, 78, 2), (2, 76, 2), (4, 73, 2), (6, 76, 1), (7, 79, 1)], [(0, 78, 1), (1, 81, 1), (3, 86, 4)], []]
THIRD = {78: 74, 76: 73, 81: 78, 74: 69, 75: 72, 72: 69, 79: 76, 83: 79, 85: 81, 84: 81, 86: 83, 82: 79, 73: 69}  # cheap harmony, second time round


@nb.njit(cache=True)
def _string(n, period, damp, pluck, decay):
    """Karplus-Strong. The loop filter itself delays by damp/(1-damp) samples, which counts towards the pitch."""
    d = period - damp / (1 - damp); m = int(np.ceil(d)); fr = m - d; y = np.zeros(n); b = pluck[:m].copy(); i = 0; q = 0.0
    for t in range(n):
        j = (i + 1) % m; v = b[i] * (1 - fr) + b[j] * fr; q = v * (1 - damp) + q * damp; y[t] = v; b[i] = q * decay; i = j
    return y


def nylon(m, seconds, g, r):
    f = mid(m); n = secs(seconds); x = _string(n, SR / f, 0.35, lp(r.uniform(-1, 1, int(SR / f) + 8), 1500 + 1100 * g, 1), 0.996); return fade(x / np.std(x[:4000]) * 0.35 * np.exp(-tline(n) / 0.45) * g, 0.002, 0.05)


def flute(m, length, prev):
    n = int(length * E8 * 0.97); t = tline(n); f = mid(m) * 2 ** ((prev - m) / 12 * np.exp(-t / 0.018) * 0.5); v = np.clip((t - 0.22) / 0.25, 0, 1); f = f * (1 + 0.0085 * v * np.sin(TAU * 5.4 * t)); p = TAU * np.cumsum(f) / SR
    e = np.interp(t, [0, 0.045, 0.12, n / SR - 0.05, n / SR], [0, 1, 0.86, 0.8, 0]) * (1 + 0.12 * v * np.sin(TAU * 5.4 * t)); br = svf(rng(m).standard_normal(n), mid(m) * 2, 3, 'bp') * (0.06 + 0.25 * np.exp(-t / 0.03))
    return (np.sin(p) + 0.32 * np.sin(2 * p) + 0.12 * np.sin(3 * p) + br) * e


def vibes(m, g=1.0):
    n = secs(1.6); t = tline(n); f = mid(m); return (np.sin(TAU * f * t) + 0.22 * np.sin(TAU * 3.98 * f * t) * np.exp(-t / 0.09)) * np.exp(-t / 0.55) * (1 + 0.28 * np.sin(TAU * 5.1 * t)) * (1 - np.exp(-t / 0.002)) * g


def ebass(m, eighths):
    n = int(eighths * E8 * 0.95); t = tline(n); p = TAU * mid(m) * t; return fade((np.sin(p) + 0.45 * np.sin(2 * p) * np.exp(-t / 0.2) + 0.25 * np.sin(3 * p) * np.exp(-t / 0.09)) * np.exp(-t / 0.6), 0.004, 0.03)


def render():
    out = np.zeros(L); r = rng(7); put = lambda x, bar, e, g: addc(out, x, (bar * 8 + e) * E8 + r.normal(0, 90), g); prev = 78
    for b in range(BARS):
        for ci, (at, root, v) in enumerate(CH[b]):
            end = CH[b][ci + 1][0] if ci + 1 < len(CH[b]) else 8; low = root if root >= 38 else root + 0
            for e, o, n in [(0, 0, 3), (3, 7, 1), (4, 7, 3), (7, 0, 1)]:
                if at <= e < end: put(ebass(low + (o if e != 7 else 0) - (12 if low + o > 47 else 0), n), b, e, 0.62)
            for e in ((0, 3, 6) if b % 2 == 0 else (2, 5)):  # two-bar clave shared between guitar and rim
                if at <= e < end or (e >= at and end == 8):
                    for i, m in enumerate(v): put(nylon(m, 0.9, 0.9 if e == 0 else 0.72, r), b, e + i * 0.018, 0.3)
        for e in range(8): k = secs(0.05); put(fade(hp(r.standard_normal(k), 5200) * np.sin(np.pi * np.arange(k) / k) ** (1.5 if e % 2 else 0.8), 0.002, 0.005), b, e - 0.05, 0.075 if e % 2 == 0 else 0.045)
        for e in ((0, 3, 6) if b % 2 == 0 else (2, 4)): put(modes(r.standard_normal(1200) * exp_env(1200, 0.0008), [1720, 2480], [0.009, 0.006]), b, e, 0.045)
        for e in (0, 3, 4, 7): put(sub(secs(0.14), 90, 58, 0.02, 0.05, 1.2), b, e, 0.17 if e in (0, 4) else 0.1)
        for e, m, n in TUNE[b]:
            put(flute(m, n, prev), b, e, 0.2); put(vibes(m - 12), b, e, 0.12); prev = m
            if b >= 8: put(flute(THIRD[m], n, THIRD[m]), b, e, 0.09)
        if b == 15: [put(vibes(m, 0.8), b, e, 0.2) for e, m in [(1, 90), (2, 86), (3, 83), (4, 79), (5, 78), (6, 73)]]
    h = np.zeros(L); w = ir(0.55, 71, 2400)[0]; h[:len(w)] = w; out += np.fft.irfft(np.fft.rfft(out) * np.fft.rfft(h), L) * 0.16
    n = np.arange(L); src = (n + 26 * np.sin(TAU * 8 * n / L) + 9 * np.sin(TAU * 37 * n / L)) % L; out = np.interp(src, np.arange(L + 1), np.append(out, out[0]))  # the tape has been looping since 1994
    line = circ(out, curve((60, -26), (150, -5), (300, 0), (3600, 1), (5200, -4), (8000, -30))) + 0.0025 * noise(L, 72, curve((300, 0), (4000, 0), (6000, -20)))
    y = np.tanh(line / np.std(line) * 0.3); return y / np.max(np.abs(y)) * 0.86, dict(length=round(L / SR, 6))


if __name__ == '__main__':
    import sys
    from scipy.io import wavfile
    wavfile.write(sys.argv[1], SR, render()[0].astype(np.float32))
