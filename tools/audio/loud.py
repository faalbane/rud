"""How loud is it, really? BS.1770 loudness curves, true peak and click hunting over whole runs, since nobody here can listen.
   python loud.py out.png run.wav [run2.wav ...]     reads run.json (from render.mjs) for what happened when"""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy.io import wavfile
from scipy.signal import lfilter, resample_poly, sosfilt, butter
from check import spec

K1 = ([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585]); K2 = ([1, -2, 1], [1, -1.99004745483398, 0.99007225036621])  # K weighting at 48 kHz


def loudness(x, sr=48000, win=0.4, hop=0.05):
    """Loudness curve in LUFS, one value per hop, window centred on it."""
    p = np.sum(lfilter(*K2, lfilter(*K1, x)) ** 2, axis=0); c = np.concatenate([[0], np.cumsum(p)]); n, h = int(win * sr), int(hop * sr); at = np.arange(0, len(p), h); a, b = np.clip(at - n // 2, 0, len(p)), np.clip(at + n // 2, 0, len(p))
    return -0.691 + 10 * np.log10((c[b] - c[a]) / n + 1e-10)


def integrated(m):
    g = m[m > -70]; return -99 if not len(g) else (lambda r: 10 * np.log10(np.mean(10 ** (g[g > r] / 10))))(10 * np.log10(np.mean(10 ** (g / 10))) - 10)


def clicks(x, sr, k=8):
    """Moments where the treble jumps for a few samples only: a cut waveform is white and lasts no time at all; a real transient rings on."""
    y = np.abs(sosfilt(butter(4, 9000, 'high', fs=sr, output='sos'), x.mean(0))); w = 24; n = len(y) // w; e = y[:n * w].reshape(n, w).max(1); q = np.array([np.median(e[max(0, i - 12):i + 13]) for i in np.nonzero(e > 0.012)[0]]); i = np.nonzero(e > 0.012)[0]
    r = e[i] / (q + 2e-3); o = np.argsort(-r); out = []
    for j in o:
        t = i[j] * w / sr
        if r[j] < 9 or len(out) >= k: break
        if all(abs(t - u[0]) > 0.05 for u in out): out.append((t, r[j], e[i[j]]))
    return out


def sheet(p, W=1800, H=230):
    sr, d = wavfile.read(p); x = d.astype(float).T; x = x if x.ndim == 2 else x[None]; T = x.shape[1] / sr; M, S = loudness(x, sr), loudness(x, sr, 3.0); I = integrated(M); tp = max(20 * np.log10(np.abs(resample_poly(c, 4, 1)).max() + 1e-9) for c in x)
    meta = json.load(open(p[:-4] + '.json')) if os.path.exists(p[:-4] + '.json') else {}; im = Image.new('RGB', (W, H + 330), (12, 12, 14)); im.paste(Image.fromarray(spec(x.mean(0), sr, W, H)), (0, 0)); g = ImageDraw.Draw(im); y = lambda v: H + 10 + (np.clip(-v, 0, 45)) / 45 * 200; X = lambda t: t / T * W
    for v in range(0, 46, 5): g.line([(0, y(-v)), (W, y(-v))], fill=(90, 60, 30) if v == 15 else (38, 38, 44)); g.text((2, y(-v) - 10), str(-v), fill=(110, 110, 120))
    for t in range(int(T) + 1): g.line([(X(t), H), (X(t), H + 6)], fill=(200, 200, 200)); g.text((X(t) + 2, H - 1), str(t), fill=(200, 200, 200))
    for c, col in ((M, (120, 200, 255)), (S, (255, 180, 80))): g.line([(X(i * 0.05), y(v)) for i, v in enumerate(c)], fill=col, width=2)
    rows = [-99.0] * 9
    for t, w in meta.get('marks', []):
        k = next((i for i, r in enumerate(rows) if X(t) > r), None)
        if k is None: continue
        rows[k] = X(t) + 7 * len(w) + 6; g.line([(X(t), H), (X(t), H + 215 + k * 11)], fill=(70, 90, 70)); g.text((X(t) + 2, H + 212 + k * 11), w, fill=(150, 220, 150))
    C = clicks(x, sr); [g.line([(X(t), 0), (X(t), 14)], fill=(255, 0, 255)) for t, _, _ in C]
    top = sorted(((M[i], i * 0.05) for i in range(len(M))), reverse=True)[:1]; txt = f"{os.path.basename(p)}  {T:.1f}s  I {I:.1f} LUFS  max M {top[0][0]:.1f} at {top[0][1]:.2f}s  max S {S.max():.1f}  TP {tp:.2f} dB  voices {meta.get('voices', '?')} at {meta.get('voicesAt', '?')}s"
    g.text((W - 7 * len(txt), H + 316), txt, fill=(255, 255, 255)); print(txt); print('   clicks?', ' '.join(f'{t:.3f}s(x{r:.0f},{a:.2f})' for t, r, a in C) or 'none'); return im, M


if __name__ == '__main__':
    T = [sheet(p)[0] for p in sys.argv[2:]]; w, h = T[0].size; im = Image.new('RGB', (w, len(T) * (h + 4)))
    for i, t in enumerate(T): im.paste(t, (0, i * (h + 4)))
    im.save(sys.argv[1])
