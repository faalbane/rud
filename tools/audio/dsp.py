"""Small synthesis toolbox shared by the sound-effect and music bakes. Everything is mono float64 at SR unless noted."""
import numpy as np
import numba as nb
from scipy.signal import butter, sosfilt, fftconvolve

SR = 44100
TAU = 2 * np.pi


def secs(t): return int(round(t * SR))
def rng(seed): return np.random.default_rng(seed)
def tline(n): return np.arange(n) / SR
def db(x): return 10 ** (x / 20)
def exp_env(n, tau): return np.exp(-tline(n) / tau)
def norm(x, peak=0.89): return x * (peak / (np.max(np.abs(x)) + 1e-12))
def sat(x, drive=1.0): return np.tanh(x * drive) / np.tanh(drive) if drive > 0 else x


def seg(n, pts):
    """Piecewise-linear curve through (time, value) points."""
    t, v = zip(*pts)
    return np.interp(tline(n), t, v)


def expseg(n, pts):
    """Piecewise-exponential curve through (time, value>0) points."""
    t, v = zip(*pts)
    return np.exp(np.interp(tline(n), t, np.log(v)))


def fade(x, a=0.002, b=0.01):
    x = np.array(x, dtype=float)
    na, nb_ = min(secs(a), x.shape[-1]), min(secs(b), x.shape[-1])
    if na: x[..., :na] *= 0.5 - 0.5 * np.cos(np.pi * np.arange(na) / na)
    if nb_: x[..., -nb_:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(nb_) / nb_)
    return x


def lp(x, f, o=4): return sosfilt(butter(o, min(f, SR * 0.49), 'low', fs=SR, output='sos'), x)
def hp(x, f, o=4): return sosfilt(butter(o, f, 'high', fs=SR, output='sos'), x)
def bp(x, a, b, o=2): return sosfilt(butter(o, [a, min(b, SR * 0.49)], 'band', fs=SR, output='sos'), x)


def noise(n, seed, gain=None):
    """Gaussian noise with a spectral magnitude curve gain(f). Exactly periodic over n samples, so it loops."""
    s = np.fft.rfft(rng(seed).standard_normal(n))
    if gain is not None:
        f = np.fft.rfftfreq(n, 1 / SR); s *= gain(np.maximum(f, 1.0))
    s[0] = 0
    x = np.fft.irfft(s, n)
    return x / (np.std(x) + 1e-12)


def curve(*pts):
    """Log-log magnitude curve through (hz, dB) points; the outer slopes carry on past the ends."""
    f, g = np.log2([p[0] for p in pts]), np.array([p[1] for p in pts], float)
    a, b = (g[1] - g[0]) / (f[1] - f[0]), (g[-1] - g[-2]) / (f[-1] - f[-2])
    return lambda x: db(np.interp(np.log2(x), f, g) + a * np.minimum(np.log2(x) - f[0], 0) + b * np.maximum(np.log2(x) - f[-1], 0))


def circ(x, gain):
    """Zero-phase filter by a magnitude curve, circular (keeps loops seamless)."""
    n = len(x); f = np.fft.rfftfreq(n, 1 / SR)
    return np.fft.irfft(np.fft.rfft(x) * gain(np.maximum(f, 1.0)), n)


@nb.njit(cache=True)
def _svf(x, fc, q, mode):
    y = np.empty_like(x); a = b = 0.0
    for i in range(len(x)):
        g = np.tan(np.pi * min(fc[i], 20000.0) / 44100.0); k = 1.0 / q[i]
        d = 1.0 / (1.0 + g * (g + k)); v3 = x[i] - b; v1 = d * (a + g * v3); v2 = b + g * v1
        a = 2 * v1 - a; b = 2 * v2 - b
        y[i] = v2 if mode == 0 else (v1 * k if mode == 1 else x[i] - k * v1 - v2)
    return y


def svf(x, fc, q=0.8, mode='lp'):
    """State-variable filter with per-sample cutoff."""
    n = len(x); f = np.broadcast_to(np.asarray(fc, float), (n,)).copy(); r = np.broadcast_to(np.asarray(q, float), (n,)).copy()
    return _svf(np.asarray(x, float), f, r, {'lp': 0, 'bp': 1, 'hp': 2}[mode])


@nb.njit(cache=True)
def _modes(x, f, tau, g, bend):
    y = np.zeros(len(x))
    for m in range(len(f)):
        r = np.exp(-1.0 / (tau[m] * 44100.0)); s1 = s2 = 0.0; a2 = -r * r
        for i in range(len(x)):
            if i % 32 == 0: a1 = 2 * r * np.cos(2 * np.pi * min(f[m] * bend[i], 20000.0) / 44100.0)
            s = x[i] + a1 * s1 + a2 * s2; s2 = s1; s1 = s
            y[i] += s * g[m]
    return y


def modes(x, freqs, taus, gains=None, bend=None):
    """Bank of ringing modes excited by x: the sound of a struck/scraped object."""
    f = np.asarray(freqs, float); t = np.broadcast_to(np.asarray(taus, float), f.shape).copy()
    g = np.ones_like(f) if gains is None else np.asarray(gains, float)
    g = g * np.sin(TAU * np.minimum(f, 20000) / SR)  # equal ring level across frequency
    b = np.ones(len(x)) if bend is None else np.asarray(bend, float)
    return _modes(np.asarray(x, float), f, t, g, b)


def osc(freq, shape='sine', phase=0.0):
    """Band-limited-enough oscillator from a per-sample frequency curve (polyBLEP for saw/square)."""
    f = np.asarray(freq, float); p = (np.cumsum(f) / SR + phase) % 1.0
    if shape == 'sine': return np.sin(TAU * p)
    if shape == 'tri': return 4 * np.abs(p - 0.5) - 1
    dt = f / SR

    def blep(p):
        r = np.zeros_like(p); a = p < dt; t = p[a] / dt[a]; r[a] = t + t - t * t - 1
        c = p > 1 - dt; t = (p[c] - 1) / dt[c]; r[c] = t * t + t + t + 1
        return r
    if shape == 'saw': return 2 * p - 1 - blep(p)
    if shape == 'square': return np.where(p < 0.5, 1.0, -1.0) + blep(p) - blep((p + 0.5) % 1.0)
    raise ValueError(shape)


def add(buf, x, at, g=1.0):
    """Mix x into buf at time `at` seconds, clipped to the buffer."""
    i = secs(at); j = max(0, -i); i = max(i, 0); k = min(len(x) - j, len(buf) - i)
    if k > 0: buf[i:i + k] += x[j:j + k] * g


def addc(buf, x, i, g=1.0):
    """Mix x into buf at sample i, wrapping around: seamless loops."""
    n = len(buf); i = int(i) % n
    for s in range(0, len(x), n):
        c = x[s:s + n]; k = min(len(c), n - i); buf[i:i + k] += c[:k] * g; buf[:len(c) - k] += c[k:] * g


def grains(n, seed, rate, make, circular=True, density=None):
    """Poisson scatter of make(rng) -> (grain, gain). density(t) thins the events over time."""
    r = rng(seed); out = np.zeros(n); t = 0.0; T = n / SR
    while True:
        t += r.exponential(1 / rate)
        if t >= T: return out
        if density is not None and r.random() > density(t): continue
        g, a = make(r)
        (addc(out, g, t * SR, a) if circular else add(out, g, t, a))


def grit(f, tau, r):
    """A single hard little hit: noise tick through one mode."""
    n = secs(min(tau * 7, 0.5)); x = np.zeros(n); k = max(3, int(SR / f * 0.6)); x[:k] = r.standard_normal(k)
    return modes(x, [f, f * r.uniform(1.4, 1.9), f * r.uniform(2.1, 3.1)], [tau, tau * 0.7, tau * 0.45], [1, 0.6, 0.35])


def boom(n, seed, f0=2400, f1=110, sweep=0.35, tau=0.5, drive=3.0, rough=0.35):
    """The body of a blast: dense saturated noise whose cutoff collapses. Saturate first, then decay, so it still moves air."""
    x = noise(n, seed, curve((20, -10), (50, 0), (400, 0), (2000, -5), (9000, -16))); x = svf(x, f1 + (f0 - f1) * np.exp(-tline(n) / sweep), 0.75)
    k = np.arange(0, n / SR + 0.1, 0.045); wob = np.clip(1 + rough * np.interp(tline(n), k, rng(seed + 1).standard_normal(len(k))), 0.25, 2)
    rms = np.sqrt(np.convolve(x * x, np.ones(1323) / 1323, 'same')) + 1e-6  # keep the grind constant while the filter closes
    return np.tanh(x / rms * drive * 0.5 * exp_env(n, tau * 2)) * exp_env(n, tau) * wob * (1 - np.exp(-tline(n) / 0.0015))


def sub(n, f0, f1, sweep, tau, drive=1.6):
    """Falling sine with enough harmonics to be felt on a phone speaker."""
    f = f1 + (f0 - f1) * np.exp(-tline(n) / sweep); x = np.sin(TAU * np.cumsum(f) / SR)
    return (np.tanh(x * drive) + 0.3 * np.tanh(3 * x * x * np.sign(x))) * exp_env(n, tau) * (1 - np.exp(-tline(n) / 0.003))


def crack(n, seed, tau=0.006, drive=5.0):
    """Shock front: hard-edged N-wave plus a splash of clipped noise."""
    x = rng(seed).standard_normal(n) * exp_env(n, tau); k = secs(0.0012); x[:k] += np.linspace(3.5, -3.0, k); return np.tanh(x * drive)


def echoes(x, taps, tail=0.0):
    """City slap-back: (delay s, gain, lowpass Hz) copies."""
    out = np.concatenate([x, np.zeros(secs(tail))]); src = out.copy()
    for d, g, f in taps: add(out, lp(src, f, 2), d, g)
    return out


def ir(seconds, seed, damp=2500, pre=0.0, bright=9000):
    """Stereo reverb tail (2,n): noise whose highs die first."""
    n = secs(seconds); t = tline(n); out = []
    for k in range(2):
        w = rng(seed + k).standard_normal(n); y = svf(w, damp + (bright - damp) * np.exp(-t / (seconds * 0.12)), 0.7) * np.exp(-t * 6.9 / seconds)
        out.append(np.concatenate([np.zeros(secs(pre)), y]))
    h = np.array(out); return h / np.sqrt(np.sum(h * h) / 2)


def reverb(x, h, wet):
    """x mono or (2,n) -> (2, n + tail)."""
    s = np.atleast_2d(x); s = np.vstack([s, s]) if s.shape[0] == 1 else s
    return np.array([np.concatenate([s[k], np.zeros(h.shape[1] - 1)]) + wet * fftconvolve(s[k], h[k]) for k in range(2)])


def lap(x, fn):
    """Run a filter twice round a loop and keep the second lap, so its state is already periodic."""
    n = len(x); return fn(np.concatenate([x, x]))[n:]


def gate(x, floor_db=-62, tail=0.02):
    """Trim silence off the end and fade out."""
    a = np.max(np.abs(np.atleast_2d(x)), axis=0); k = np.nonzero(a > db(floor_db) * a.max())[0]; e = min(a.size, int(k[-1]) + secs(tail)); return fade(x[..., :e], 0, min(tail * 2, 0.08))
