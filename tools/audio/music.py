"""Flight score. 140.4 bpm, D minor, 36 bars, two synchronised stems:
   pulse = orbit (clockwork, arpeggio, pads, distant drums)   drive = the dive (drums, distorted bass, brass), made to sit on top of pulse.
   Four 8-bar sections each open with a hit, so the game can drop into any of them the instant the rocket leaves the clouds."""
from dsp import *

STEP = 4710; BAR = 16 * STEP; BARS = 36; L = BARS * BAR; T16 = STEP / SR
mid = lambda m: 440.0 * 2 ** ((m - 69) / 12)
D, F, G, A, Bb, C = 38, 41, 43, 45, 34, 36  # bass octave, midi
MIN, MAJ = (0, 3, 7), (0, 4, 7)
CH = [(D, MIN), (D, MIN), (Bb, MAJ), (C, MAJ), (D, MIN), (F, MAJ), (G, MIN), (A, MAJ), (Bb, MAJ), (C, MAJ), (D, MIN), (F, MAJ), (D, MIN), (Bb, MAJ), (G, MIN), (A, MAJ), (A, MAJ), (A, MAJ)]  # two bars each
chord = lambda bar: CH[bar // 2]
def dia(root, o):
    """Bend riff offsets written for a minor chord so they stay inside D minor over the major ones."""
    return {10: 11 if root in (Bb, F) else 10, 3: 3 if root in (D, G) else 4, 5: 7 if root == Bb else 5}.get(o, o)


def buf(): return np.zeros(L)
def put(b, x, bar, step, g=1.0): addc(b, x, bar * BAR + round(step * STEP), g)
def cconv(x, h, wet):
    """Circular convolution reverb/delay return, stereo."""
    s = np.atleast_2d(x); s = s if len(s) == 2 else np.vstack([s, s]); return np.array([np.fft.irfft(np.fft.rfft(s[k]) * np.fft.rfft(h[k], L), L) * wet for k in range(2)])


def pingpong(x, d, fb, wet, f=3200, n=7):
    h = np.zeros((2, L))
    for i in range(1, n + 1): h[i % 2, int(i * d * STEP)] = fb ** (i - 1)
    return np.array([lap(c, lambda y: hp(lp(y, f, 1), 300, 1)) for c in cconv(x, h, wet)])


@nb.njit(cache=True)
def _comp(det, thr, ratio, att, rel):
    g = np.empty_like(det); e = 0.0
    for i in range(len(det)):
        o = max(0.0, det[i] - thr) * (1 - 1 / ratio); e += (o - e) * (att if o > e else rel); g[i] = -e
    return g


def glue(x, thr=-16, ratio=2.5, att=0.008, rel=0.12, makeup=0.0):
    m = np.max(np.abs(x), axis=0); m = np.concatenate([m, m]); g = _comp(20 * np.log10(m + 1e-6), thr, ratio, 1 - np.exp(-1 / (att * SR)), 1 - np.exp(-1 / (rel * SR)))[L:]; return x * db(g + makeup)


def pump(depth, tau=0.11, steps=(0, 4, 8, 12)):
    """Sidechain curve: everything breathes with the kick."""
    g = np.ones(BAR); t = np.arange(BAR) / SR
    for s in steps: u = (np.arange(BAR) - s * STEP) % BAR / SR; g = np.minimum(g, 1 - depth * np.exp(-u / tau))
    del t; return np.tile(lp(np.tile(g, 3), 180, 1)[BAR:2 * BAR], BARS)


# ───────────────────────────── instruments ─────────────────────────────
def kick(): n = secs(0.36); return np.tanh(1.5 * sub(n, 210, 49, 0.028, 0.13, 2.2) + 0.5 * crack(n, 2, 0.0025, 4))
def snare(v=1.0):
    n = secs(0.3); r = rng(11); x = 0.75 * np.sin(TAU * np.cumsum(188 + 130 * np.exp(-tline(n) / 0.012)) / SR) * exp_env(n, 0.055) + 0.4 * np.sin(TAU * 331 * tline(n)) * exp_env(n, 0.035)
    nz = bp(r.standard_normal(n), 900, 9500) * (exp_env(n, 0.075) + 0.7 * exp_env(n, 0.012)); clap = np.zeros(n)
    for d in (0.0, 0.011, 0.021): k = secs(0.12); add(clap, bp(r.standard_normal(k) * exp_env(k, 0.012 if d < 0.02 else 0.045), 900, 5200), d)
    return np.tanh((x + 0.75 * nz + 0.55 * clap) * 1.5 * v)
def hat(tau, seed=21):
    n = secs(tau * 6); t = tline(n); m = sum(np.sign(np.sin(TAU * f * t)) for f in (3150, 4290, 5370, 6740, 8110)) / 5; return hp(m * 0.6 + rng(seed).standard_normal(n), 7200) * exp_env(n, tau)
def crash(): n = secs(2.2); return hp(rng(31).standard_normal(n), 3600) * (exp_env(n, 0.55) + 0.5 * exp_env(n, 0.05)) * 0.6 + 0.12 * modes(rng(32).standard_normal(n) * exp_env(n, 0.004), [3170, 4730, 5810, 7340, 9020], 0.5)
def tom(f): n = secs(0.42); return np.tanh(1.4 * sub(n, f * 2.1, f, 0.03, 0.11, 1.8) + 0.35 * bp(rng(int(f)).standard_normal(n) * exp_env(n, 0.012), 400, 3500))
def taiko(): n = secs(1.3); return np.tanh(1.3 * sub(n, 120, 58, 0.04, 0.26, 2.0) + 0.55 * boom(n, 41, 2200, 170, 0.05, 0.16, 2.5) + 0.3 * bp(rng(42).standard_normal(n) * exp_env(n, 0.01), 300, 2500))
def tick(f): return grit(f, 0.007, rng(int(f)))


def bass(m, steps, acc, grit_=2.6):
    n = int(steps * STEP * 0.96); t = tline(n); f = np.full(n, mid(m)); x = osc(f * 1.004, 'saw') + osc(f * 0.996, 'saw', 0.4) + 0.7 * osc(f * 2.003, 'square', 0.2)
    y = np.tanh(svf(x, 210 + (900 + 2700 * acc) * np.exp(-t / (0.05 + 0.07 * acc)), 1.7) * grit_ * (0.55 + 0.45 * acc)); y = y - 0.35 * lp(y, 90, 2) + 0.8 * np.sin(TAU * np.cumsum(f if m >= 33 else f * 2) / SR)
    return fade(y, 0.002, 0.012)


def growl(m, steps):
    """Half-time section: long note whose mouth opens and closes in triplets."""
    n = int(steps * STEP * 0.98); t = tline(n); f = np.full(n, mid(m)); x = sum(osc(f * d, 'saw', p) for d, p in ((0.993, 0), (1, 0.33), (1.007, 0.71))) + 0.8 * osc(f / 2 + 0.0, 'square')
    w = 0.5 - 0.5 * np.cos(TAU * t / (T16 * 8 / 3)); y = np.tanh(svf(x, 240 + 2300 * w ** 1.6, 2.6) * 1.5 + 0.5 * svf(x, 700 + 1500 * w, 5, 'bp')); return fade(y + 0.7 * np.sin(TAU * np.cumsum(f) / SR), 0.003, 0.02)


def pluck(m, bright):
    n = secs(0.34); t = tline(n); f = np.full(n, mid(m)); x = osc(f * 1.003, 'saw') + 0.6 * osc(f * 0.998, 'square', 0.3); return fade(svf(x, 260 + (1100 + 4200 * bright) * np.exp(-t / 0.055), 2.0) * exp_env(n, 0.1), 0.002, 0.02)


def saws(ms, n, cut, spread=0.007, voices=5):
    """Stereo supersaw chord through a moving low-pass."""
    out = []
    for c in range(2):
        r = rng(77 + c); x = np.zeros(n)
        for m in ms:
            for v in range(voices): x += osc(np.full(n, mid(m) * (1 + spread * (v / (voices - 1) * 2 - 1) * (1 if c else -1) + r.uniform(-0.0008, 0.0008))), 'saw', r.random())
        out.append(svf(x / (len(ms) * voices) ** 0.5, cut, 0.9))
    return np.array(out)


def brass(ms, steps, hit=1.0):
    n = int(steps * STEP) + secs(0.25); t = tline(n); hold = steps * T16; e = np.interp(t, [0, 0.02, 0.12, hold, hold + 0.22], [0, 1, 0.8, 0.6, 0]); x = saws(ms, n, 260 + 4300 * hit * np.interp(t, [0, 0.05, 0.3, hold + 0.2], [0.25, 1, 0.45, 0.12]))
    return np.tanh(x * e * 1.5)


# ───────────────────────────── arrangement ─────────────────────────────
SEC = lambda bar: min(4, bar // 8)
RIFF = {  # step -> (semitones above root, length, accent)
    0: [(0, 0, 1, 1), (2, 0, 1, .5), (3, 0, 1, .7), (5, 0, 1, .5), (6, 0, 1, .8), (8, 0, 1, 1), (10, 0, 1, .5), (11, 0, 1, .7), (13, 12, 1, .9), (14, 10, 1, .8), (15, 7, 1, .7)],
    1: [(i, o, 1, a) for i, (o, a) in enumerate([(0, 1), (0, .35), (12, .8), (0, .35), (0, .6), (12, .8), (0, .35), (0, .5), (10, .9), (0, .35), (0, .5), (12, .8), (0, .35), (0, .5), (7, .8), (10, .8)])],
    3: [(0, 0, 2, 1), (3, 0, 2, .8), (6, 0, 2, .9), (9, 0, 2, .8), (12, 7, 1, .8), (13, 7, 1, .5), (14, 5, 1, .9), (15, 3, 1, .7)],
    4: [(i, 0, 1, .3 + .04 * i) for i in range(16)]}
KICK = {0: (0, 4, 8, 12, 14), 1: (0, 6, 10, 11), 2: (0, 3, 11), 3: (0, 3, 6, 8, 11, 14), 4: (0, 4, 8, 12)}
SNARE = {0: ((4, 1), (12, 1)), 1: ((4, 1), (7, .3), (9, .3), (12, 1), (15, .35)), 2: ((8, 1.1),), 3: ((4, 1), (12, 1), (15, .4)), 4: ()}
HOOK = {0: [(0, 62, 3), (3, 65, 3), (6, 64, 2), (8, 60, 4), (12, 57, 4)], 1: [(0, 62, 3), (3, 65, 3), (6, 69, 2), (8, 67, 3), (11, 65, 3), (14, 64, 2)], 2: [(0, 61, 3), (3, 64, 3), (6, 69, 2), (8, 67, 3), (11, 64, 3), (14, 61, 2)]}


def drive():
    dr, room, bs, out = np.zeros((2, L)), buf(), buf(), np.zeros((2, L)); K, S, Hc, Ho, Cr = kick(), snare(), hat(0.016), hat(0.07, 22), crash(); r = rng(5); kicks = buf()
    for b in range(BARS):
        s = SEC(b); last = b % 8 == 7 or b == BARS - 1; root, q = chord(b)
        if b % 8 == 0 and s < 4:
            for c in range(2): put(dr[c], np.roll(Cr, c * 9), b, 0, 0.42)
            put(room, taiko(), b, 0, 0.9)
        for k in KICK[s]:
            if last and k > 8: continue
            put(dr[0], K, b, k, 0.95); put(dr[1], K, b, k, 0.95); put(kicks, np.ones(8), b, k)
        for k, v in SNARE[s]:
            if last and k > 8: continue
            for c in range(2): put(dr[c], S, b, k, 0.72 * v)
            put(room, S, b, k, 0.5 * v)
        if s == 4 or last:  # snare roll into the next section
            for k in range(8 if s < 4 else 0, 16): u = ((b - 32) * 16 + k) / 64 if s == 4 else (k - 8) / 8; v = 0.12 + 0.5 * u ** 1.5; put(dr[0], S, b, k, v); put(dr[1], S, b, k, v); put(room, S, b, k, v * 0.6)
        for k in range(16):
            v = [.5, .22, .34, .24][k % 4] * r.uniform(0.85, 1.1) * (0 if s == 4 else 1); p = 0.35 if k % 2 else -0.2
            if s != 2 or k % 2 == 0 or k > 11: put(dr[0], Hc, b, k, v * (0.5 - 0.5 * p) * 0.5); put(dr[1], Hc, b, k, v * (0.5 + 0.5 * p) * 0.5)
            if s in (0, 3) and k % 4 == 2:
                for c in range(2): put(dr[c], np.roll(Ho, 7 * c), b, k, 0.2)
        if s in (2, 3) and b % 2:  # toms answer the riff
            for k, f, p in [(10, 165, .3), (12, 130, .5), (13, 130, .5), (14, 98, .7), (15, 82, .75)]: put(dr[0], tom(f), b, k, 0.5 * (1 - p) * 1.4); put(dr[1], tom(f), b, k, 0.5 * p * 1.4); put(room, tom(f), b, k, 0.3)
        if s == 2:
            for k, o, n in [(0, 0, 6), (6, 0, 2), (8, 0, 3), (11, 3, 3), (14, 5, 2)] if b % 2 == 0 else [(0, 0, 6), (6, 0, 2), (8, 12, 3), (11, 10, 3), (14, 7, 2)]: put(bs, growl(root + dia(root, o), n), b, k, 0.62)
        else:
            for k, o, n, a in RIFF[s]:
                o = dia(root, o)
                if s != 4 or b < 35 or k < 12: put(bs, bass(root + o - (12 if root + o > 48 else 0), n, a), b, k, 0.6 if s < 4 else 0.25 + 0.3 * (b - 32) / 4)
        # brass: chord hits, then the hook on the way out of sections 0/1 and all over section 3
        tri = [root + 24 + i for i in q] + [root + 36]
        if s in (0, 1) and b % 2 == 0: x = brass(tri, 3); [put(out[c], x[c], b, 0, 0.42) for c in range(2)]; y = brass(tri, 1.5, 0.8); [put(out[c], y[c], b, 6, 0.32) for c in range(2)]
        if s == 2 and b % 2 == 0: x = brass([root + 12, root + 19, root + 24] + [root + 24 + i for i in q], 12, 0.8); [put(out[c], x[c], b, 0, 0.55) for c in range(2)]
        if s == 3 or (s in (0, 1) and b % 8 >= 4):
            if b % 8 != 7:
                for k, m, n in HOOK[2 if root == A else (b // 2) % 2] if b % 2 == 0 else [(0, root + 24 + q[1], 6), (6, root + 24 + q[2], 6), (12, root + 26, 4)]:
                    x = brass([m, m + 12], n * 0.9, 0.9); [put(out[c], x[c], b, k, 0.26 if s == 3 else 0.2) for c in range(2)]
        if last and b < BARS - 1 or b in (32, 34):  # noise lift
            n = 2 * BAR if b in (32, 34) else BAR; u = np.linspace(0, 1, n)
            for c in range(2): put(out[c], svf(noise(n, 50 + c), 400 * 2 ** (u * 4.3), 1.6, 'bp') * u ** 2 * 0.5, b, 0)
    pmp = pump(0.55, 0.09); bs2 = bs * pmp; H = ir(0.75, 91, 2600, 0.006); Hb = ir(1.6, 95, 2200, 0.012)
    mix = np.array([dr[c] * 0.95 + bs2 * 0.62 + out[c] * 0.8 * pmp for c in range(2)]) + cconv(room, H, 0.5) + cconv(out, Hb, 0.34)
    return np.array([lap(c, lambda y: hp(y, 32, 2)) for c in np.tanh(glue(mix, -10, 2.6, 0.012, 0.11, 1.5) * 0.92)])


def pulse():
    ar, pad, lo, room, cl = np.zeros((2, L)), np.zeros((2, L)), buf(), buf(), np.zeros((2, L)); tk, tk2, tai = tick(1850), tick(2620), taiko(); n2 = 2 * BAR
    for b in range(BARS):
        s = SEC(b); root, q = chord(b); u = (b % 8) / 8 if s < 4 else 0.5 + (b - 32) / 8; tones = [root + 24 + i for i in q] + [root + 36, root + 36 + q[1]]
        if b % 2 == 0:
            t = np.arange(n2) / n2; cut = 420 + 900 * u + 260 * np.sin(np.pi * t); x = saws([root + 12, root + 19, root + 24 + q[1], root + 24 + 7], n2 + secs(0.3), np.concatenate([cut, np.full(secs(0.3), cut[-1])])); x *= np.interp(np.arange(x.shape[1]), [0, secs(0.3), n2, x.shape[1] - 1], [0, 1, 1, 0])
            for c in range(2): put(pad[c], x[c], b, 0, 0.2)
        pat = {0: [0, 2, 3, 1, 4, 3, 2, 1], 1: [0, 3, 1, 4, 2, 3, 1, 2], 2: [4, 3, 2, 1, 3, 2, 1, 0], 3: [0, 1, 2, 3, 4, 3, 1, 2], 4: [0, 1, 2, 3, 4, 3, 2, 1]}[s]
        for k in range(16):
            v = (0.8 if k % 4 == 0 else 0.5) * (0.85 + 0.15 * ((k * 7) % 5) / 4); m = tones[pat[k % 8]] + (12 if s in (1, 3) and k in (6, 11, 14) else 0); x = pluck(m, 0.18 + 0.55 * u + 0.15 * (k % 4 == 0)); p = 0.5 + 0.28 * np.sin(k * 2.4)
            put(ar[0], x, b, k, v * (1 - p) * 0.42); put(ar[1], x, b, k, v * p * 0.42)
            a = 1.0 if k % 8 == 0 else 0.62 if k % 2 == 0 else 0.3 if s in (1, 3) else 0
            if a: y = bass(root - (12 if root > 43 else 0), 1, a * 0.12, 1.6); put(lo, y, b, k, a * 0.5)
            w = [.34, .1, .2, .1, .28, .1, .22, .16][k % 8]; put(cl[k % 2], tk if k % 4 else tk2, b, k, w); put(cl[1 - k % 2], tk if k % 4 else tk2, b, k, w * 0.45)
        if b % 2 == 0: put(room, tai, b, 0, 0.75 if b % 8 == 0 else 0.5)
        if b % 4 == 3: put(room, tai, b, 10, 0.3); put(room, tai, b, 14, 0.4)
        if b % 4 == 0:  # sonar: something is out there
            for d, m, g in [(0, 86, .3), (3, 81, .16)]: n = secs(1.6); t = tline(n); put(ar[b // 4 % 2], np.sin(TAU * mid(m) * t + 1.2 * np.exp(-t / 0.1) * np.sin(TAU * mid(m) * 2 * t)) * np.exp(-t / 0.4) * (1 - np.exp(-t / 0.002)), b, 4 + d, g)
        if b % 8 == 7: n = BAR; e = np.linspace(0, 1, n) ** 2.4; [put(ar[c], svf(noise(n, 60 + c), 900 + 5200 * e, 0.8, 'bp') * e, b, 0, 0.22) for c in range(2)]
    pm = pump(0.4, 0.1); H = ir(2.4, 81, 2600, 0.018)
    dry = np.array([ar[c] + pad[c] * pm + lo * 0.72 * pm + cl[c] * 0.42 + room * 0.62 for c in range(2)]); wet = cconv(ar * 0.6 + pad * 0.4 + cl * 0.3 + room * 0.45, H, 0.42) + pingpong(ar, 3, 0.52, 0.4)
    return np.array([lap(c, lambda y: hp(y, 30, 2)) for c in np.tanh(glue(dry + wet, -14, 2.2, 0.015, 0.15, 2.0) * 0.9)])


def render():
    a, b = pulse(), drive(); peak = lambda x, p: x * (p / np.max(np.abs(x)))
    return {'pulse': peak(a, 0.8), 'drive': peak(b, 0.9)}, dict(length=round(L / SR, 6), bar=round(BAR / SR, 6), drops=[0, 8, 16, 24], q={'pulse': ['-b:a', '37k', '-abr', '1', '-ar', '24000'], 'drive': ['-b:a', '46k', '-abr', '1', '-ar', '32000']})


if __name__ == '__main__':
    import sys
    from scipy.io import wavfile
    s, _ = render(); d = sys.argv[1]
    for k, x in s.items(): wavfile.write(f'{d}/{k}.wav', SR, x.T.astype(np.float32))
    m = s['pulse'] * 0.75 + s['drive'] * 0.85; wavfile.write(f'{d}/score.wav', SR, (m / np.max(np.abs(m)) * 0.95).T.astype(np.float32))
