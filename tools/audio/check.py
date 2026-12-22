"""Look at sound: spectrogram contact sheets and numbers. python check.py out.png a.wav [b.wav ...] [--wide]"""
import sys
import numpy as np
from PIL import Image, ImageDraw
from scipy.io import wavfile
from scipy.signal import stft, resample_poly

LUT = np.array([[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]], float)


def load(p):
    sr, x = wavfile.read(p); x = x.astype(float) if x.dtype.kind == 'f' else x / 32768.0; return sr, (x[None] if x.ndim == 1 else x.T)


def spec(x, sr, w, h, lo=25, hi=18000, floor=-78):
    x = np.pad(x, (0, max(0, 4096 - len(x)))); f, _, Z = stft(x, sr, nperseg=2048, noverlap=2048 - max(1, min(512, len(x) // w)), boundary='zeros'); S = 20 * np.log10(np.abs(Z) + 1e-9)
    fy = np.geomspace(hi, lo, h); fi = np.clip(np.searchsorted(f, fy), 0, len(f) - 1); xi = np.linspace(0, S.shape[1] - 1, w).astype(int); T = S[fi][:, xi] + 4.5 * np.log2(fy / 1000)[:, None] * 0.6
    v = np.clip((T - floor) / (-12 - floor), 0, 1) * 7; i = np.minimum(v.astype(int), 6); a = (v - i)[..., None]; return (LUT[i] * (1 - a) + LUT[i + 1] * a).astype(np.uint8)


def stats(x, sr):
    m = x.mean(0); P = np.abs(np.fft.rfft(m)) ** 2; f = np.fft.rfftfreq(len(m), 1 / sr); tp = max(np.max(np.abs(resample_poly(c, 4, 1))) for c in x)
    return dict(sec=len(m) / sr, peak=20 * np.log10(np.abs(x).max() + 1e-9), tp=20 * np.log10(tp + 1e-9), rms=10 * np.log10((x ** 2).mean() + 1e-12), cent=(P * f).sum() / P.sum(), dc=abs(m.mean()), low=10 * np.log10(P[f < 120].sum() / P.sum() + 1e-9), nan=bool(np.isnan(x).any()))


def tile(p, w=300, h=130):
    sr, x = load(p); s = stats(x, sr); im = Image.new('RGB', (w, h + 54), (12, 12, 14)); im.paste(Image.fromarray(spec(x.mean(0), sr, w, h)), (0, 0)); d = ImageDraw.Draw(im); m = x.mean(0); k = max(1, len(m) // w)
    for i in range(w): c = m[i * len(m) // w: i * len(m) // w + k]; d.line([(i, h + 20 - c.max() * 18), (i, h + 20 - c.min() * 18)], fill=(120, 190, 255))
    d.text((3, h + 41), f"{p.split('/')[-1][:-4]} {s['sec']:.2f}s pk{s['peak']:.1f} rms{s['rms']:.0f} c{s['cent']:.0f} lo{s['low']:.0f}", fill=(235, 235, 235)); return im


if __name__ == '__main__':
    out, files = sys.argv[1], [a for a in sys.argv[2:] if not a.startswith('--')]; wide = '--wide' in sys.argv; T = [tile(p, 1500 if wide else 300, 300 if wide else 130) for p in files]; cols = 1 if wide else 5; w, h = T[0].size; im = Image.new('RGB', (cols * (w + 4), -(-len(T) // cols) * (h + 4)))
    for i, t in enumerate(T): im.paste(t, (i % cols * (w + 4), i // cols * (h + 4)))
    im.save(out)
