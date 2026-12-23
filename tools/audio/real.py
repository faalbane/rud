"""Recordings of real things breaking, to put under and over what is synthesised. All of them CC0 from opengameart.org; recordings.tsv says who made what and where it is.
   python tools/audio/real.py     fetches the files that are missing and checks them"""
import hashlib, os, sys, urllib.parse, urllib.request
from functools import lru_cache
from math import gcd
import numpy as np
from dsp import SR, curve, db, fade, hp as high, lp as low, noise, secs, tline

HERE = os.path.dirname(os.path.abspath(__file__)); REC = os.environ.get('RUD_REC', '/tmp/rud-recordings')
ROWS = {r[0]: r[1:] for r in (l.rstrip('\n').split('\t') for l in open(f'{HERE}/recordings.tsv')) if len(r) > 3 and r[0] != 'name'}


def path(name): return f'{REC}/{name}{os.path.splitext(ROWS[name][1])[1]}'


def fetch():
    os.makedirs(REC, exist_ok=True); bad = 0
    for name, (repo, file, sha, *_) in ROWS.items():
        p = path(name)
        if not os.path.exists(p): urllib.request.urlretrieve(f'https://raw.githubusercontent.com/zuujis-cc0/opengameart-sound-effect{repo}/HEAD/{urllib.parse.quote(file)}', p)
        if hashlib.sha256(open(p, 'rb').read()).hexdigest() != sha: bad += 1; print('not the file it was:', name)
    print(len(ROWS), 'recordings,', bad, 'wrong'); return bad


@lru_cache(None)
def raw(name):
    """Mono, at SR, from the first sound on, its loudest 50 ms at 0.26."""
    import soundfile
    from scipy.signal import resample_poly
    x, sr = soundfile.read(path(name), always_2d=True); x = x.astype(float).mean(1)
    if sr != SR: g = gcd(sr, SR); x = resample_poly(x, SR // g, sr // g)
    x = high(x, 25, 2); e = np.abs(x); on = np.nonzero(e > 0.06 * e.max())[0][0]; x = x[max(0, on - secs(0.001)):]; k = np.sqrt(np.convolve(x ** 2, np.ones(2205) / 2205, 'same').max()); return x * 0.26 / k


def rec(name, rate=1.0, a=0.0, d=None, hp=0, lp=0, tau=0.0, hold=0.0, g=1.0):
    """A piece of a recording: from a on, d seconds long, played at rate (0.5 = an octave down, twice as long), filtered, and let go with tau after hold."""
    x = raw(name)[secs(a):]; 
    if rate != 1: x = np.interp(np.arange(0, len(x) - 1, rate), np.arange(len(x)), low(x, 0.45 * SR / rate, 6) if rate > 1 else x)
    if d: x = x[:secs(d)]
    if hp: x = high(x, hp, 2)
    if lp: x = low(x, lp, 2)
    if tau: x = x * np.exp(-np.maximum(0, tline(len(x)) - hold) / tau)
    return fade(x, 0.0004 if a else 0, min(0.02, len(x) / SR / 3)) * g


def pile(n, *layers):
    """Lay pieces over each other: (piece, second, gain in dB[, position -1..1]). Stereo as soon as one of them has a position."""
    wide = any(len(l) > 3 for l in layers); out = np.zeros((2 if wide else 1, n))
    for x, at, g, *p in layers:
        i = secs(at); k = min(len(x), n - i)
        if k <= 0: continue
        q = (p[0] if p else 0) * np.pi / 4 + np.pi / 4
        for c, w in enumerate((np.cos(q), np.sin(q)) if wide else (0.7071,)): out[c, i:i + k] += x[:k] * db(g) * w * 1.4142
    return out if wide else out[0]


def shape(x, *pts):
    """Volume by hand: (second, dB) points."""
    t, v = zip(*pts); return x * db(np.interp(tline(x.shape[-1]), t, v))


def body(f0, f1, sweep, tau, d, drive=2.0, up=0.0008, rough=1.6):
    """The blow itself: a falling tone that is there at once, driven until a small loudspeaker can hear it too, and shaken so that it is a blow and not a drum."""
    n = secs(d); t = tline(n); j = noise(n, int(f0 * 7 + f1 * 3), curve((20, -3), (45, 0), (110, 0), (260, -18))) * rough * np.minimum(1, t / 0.03); p = 2 * np.pi * np.cumsum(f1 + (f0 - f1) * np.exp(-t / sweep)) / SR
    e = np.exp(-t / tau) * (1 - np.exp(-t / up)); return np.tanh(np.sin(p + 0.9 + j) * drive * e) * (0.55 + 0.45 * e)


def air(d, tau, seed, f=70, top=260, up=0.004):
    """What a blast does to a chest: no tone at all, only pressure."""
    n = secs(d); t = tline(n); x = noise(n, seed, curve((f * 0.4, -9), (f * 0.7, 0), (f * 1.4, 0), (top, -9), (top * 4, -30))); return np.tanh(x * 1.2 * np.exp(-t / tau) * (1 - np.exp(-t / up)))


if __name__ == '__main__': sys.exit(1 if fetch() else 0)
