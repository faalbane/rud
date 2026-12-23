"""The fifteen seconds. 120 bpm, D minor, so that two beats are one second of the clock: traffic arrives on the bar (2, 6 and 10 s), the last five seconds are struck one by one, and the last note is the end of it.
   Played by the band of music.py at another tempo. After 15 s only the last chord is left, for as long as something is still falling."""
import numpy as np
import music as M
from dsp import SR, fade, hp, ir, lap, lp, noise, osc, seg, secs, svf, tline
END, TAIL = 15.0, 3.6


def _rush():
    L = M.L; dr, out, room, bs = np.zeros((2, L)), np.zeros((2, L)), M.buf(), M.buf(); K, S, H, O, C = M.kick(), M.snare(), M.hat(0.016), M.hat(0.07, 22), fade(lp(M.crash(), 7500, 2), 0, 1.6); T = M.taiko(); r = np.random.default_rng(6)
    put = lambda b, x, t, g=1.0: M.addc(b, x, t * SR, g)
    def both(b, x, t, g=1.0):
        for c in range(2): put(b[c], x if x.ndim == 1 else x[c], t, g)
    # under everything: one chord that opens like a door
    n = secs(END); t = tline(n); cut = np.interp(t, [0, 2, 6, 10, 15], [90, 260, 420, 700, 3200]); both(out, M.saws([26 + 12, 33 + 12, 38 + 12], n, cut) * np.interp(t, [0, 0.7, 2, 14.9, 15], [0, 0.15, 1, 1.25, 0]), 0, 0.2)
    # 0 to 2: the hit has the floor. Something is breathing in.
    for at, d, g in [(0.55, 1.45, 0.5), (4.8, 1.2, 0.32), (8.4, 1.6, 0.42)]:
        k = secs(d); u = np.linspace(0, 1, k); both(out, np.array([svf(noise(k, 70 + c + int(at * 10)), 350 * 2 ** (u * 4), 1.5, 'bp') * u ** 2.6 for c in range(2)]), at, g)
    for at, g in [(2, 1), (6, 1.1), (10, 1.15)]: both(dr, C, at, 0.36 * g); put(room, T, at, 1.0 * g)
    # 2 to 6: half time, one heavy foot after the other
    for b in (2, 4):
        for s, v in ((0, 1), (6, 0.6), (11, 0.85)): both(dr, K, b + s * 0.125, 0.95 * v)
        both(dr, S, b + 1, 0.8); put(room, S, b + 1, 0.6); [both(dr, H, b + s * 0.125, v) for s, v in zip(range(0, 16, 2), (0.26, 0.14, 0.2, 0.14, 0.26, 0.14, 0.2, 0.17))]
        for s, o, k in ((0, 0, 6), (6, 0, 2), (8, 0, 3), (11, 3, 3), (14, 5, 2)) if b == 2 else ((0, 0, 6), (6, 0, 2), (8, 8, 3), (11, 7, 3), (14, 3, 2)): put(bs, M.growl(38 + o, k), b + s * 0.125, 0.6)
    # 6 to 10: everybody
    for b, root in ((6, 38), (7, 38), (8, 34), (9, 36)):
        for s in (0, 4): both(dr, K, b + s * 0.125, 0.95)
        both(dr, S, b + 0.5, 0.72); put(room, S, b + 0.5, 0.45); q = (0, 3, 7) if root == 38 else (0, 4, 7)
        for s in range(8): both(dr, H, b + s * 0.125, (0.3, 0.12, 0.2, 0.12)[s % 4] * r.uniform(0.9, 1.1)); put(bs, M.bass(root + (0, 0, 12, 0, 0, 12, 0, 7)[s], 1, (1, 0.4, 0.8, 0.4, 0.6, 0.8, 0.4, 0.7)[s]), b + s * 0.125, 0.6)
        both(dr, O, b + 0.25, 0.16); both(out, M.brass([root + 24 + i for i in q] + [root + 36], 3 if b % 2 == 0 else 1.5, 0.9), b, 0.4)
        if b % 2: both(out, M.brass([root + 24 + i for i in q], 1.5, 0.8), b + 0.625, 0.3)
    # 10 to 15: the clock. Five strikes, each one higher, and a roll that has made up its mind
    for i, root in enumerate((38, 39, 41, 42, 45)):
        t0 = 10 + i; put(room, T, t0, 0.9 + 0.06 * i); both(dr, K, t0, 0.95); both(out, M.brass([root, root + 12, root + 19, root + 24], 2.4, 0.7 + 0.08 * i), t0, 0.5)
        for s in range(8): u = (i + s / 8) / 5; put(bs, M.bass(root, 1, 0.3 + 0.6 * u), t0 + s * 0.125, 0.34 + 0.24 * u); both(dr, H, t0 + s * 0.125, 0.12 + 0.12 * u)
        if i > 1:
            for s in range(8 * (2 if i > 3 else 1)): u = (i - 2 + s / (16 if i > 3 else 8)) / 3; both(dr, S, t0 + s * (0.0625 if i > 3 else 0.125), 0.08 + 0.42 * u ** 1.6); put(room, S, t0 + s * (0.0625 if i > 3 else 0.125), 0.2 * u)
    k = secs(5); u = np.linspace(0, 1, k); both(out, np.array([svf(noise(k, 90 + c), 300 * 2 ** (u * 4.6), 1.5, 'bp') * u ** 2 * 0.55 + 0.1 * svf(osc(73.4 * 2 ** (u ** 1.5 * 1.2) * (1 + c * 0.006), 'saw'), 300 + 3000 * u, 1.2) * u for c in range(2)]) * seg(k, [(0, 1), (4.95, 1), (5, 0)]), 10)
    pm = np.interp(np.arange(L) / SR % 1.0, [0, 0.02, 0.3, 0.5, 0.52, 0.8, 1], [0.5, 0.5, 0.92, 1, 0.72, 1, 1]); hall, plate = ir(1.7, 95, 2300, 0.012), ir(0.7, 91, 2600, 0.006)
    # 15: done
    f = secs(TAIL); e = np.exp(-tline(f) / 1.15) * seg(f, [(0, 0), (0.01, 1), (TAIL - 0.5, 1), (TAIL, 0)]); both(out, M.saws([26, 38, 45, 50, 57], f, 160 + 3600 * np.exp(-tline(f) / 0.4)) * e, END, 0.62); put(room, T, END, 1.5); both(dr, C, END, 0.5); both(dr, K, END, 1.0)
    mix = np.array([dr[c] * 0.95 + bs * pm * 0.6 + out[c] * 0.82 * pm for c in range(2)]) + M.cconv(room, plate, 0.55) + M.cconv(out, hall, 0.34); return np.array([lap(c, lambda y: hp(y, 32, 2)) for c in np.tanh(M.glue(mix, -10, 2.6, 0.012, 0.11, 1.5) * 0.92)])


def render():
    keep = {k: getattr(M, k) for k in ('STEP', 'BAR', 'BARS', 'L', 'T16')}; M.STEP, M.BAR, M.BARS, M.T16, M.L = SR / 8, SR * 2, 11, 0.125, SR * 22
    try: x = _rush()[:, :secs(END + TAIL)] * seg(secs(END + TAIL), [(0, 0.9), (1.9, 0.9), (2.0, 0.7), (5.9, 0.7), (6.0, 0.82), (9.9, 0.86), (10.0, 0.76), (14.9, 1), (END + TAIL, 1)])  # every part a step louder than the one before
    finally: [setattr(M, k, v) for k, v in keep.items()]
    return fade(x, 0, 0.3) * (0.9 / np.max(np.abs(x))), dict(length=END + TAIL, end=END)


if __name__ == '__main__':
    import sys
    from scipy.io import wavfile
    wavfile.write(sys.argv[1], SR, render()[0].T.astype(np.float32))
