"""Renders every sound, packs them into MP3 sprites and writes src/audio/manifest.json.
   python tools/audio/bake.py [sfx] [music] [hold] [--only name,name] [--wav dir]"""
import json, os, subprocess, sys, time
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from scipy.io import wavfile
from dsp import SR, bp, db, fade, gate, secs

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..')); OUT = f'{ROOT}/public/assets/audio'; MAN = f'{ROOT}/src/audio/manifest.json'
WAV = os.environ.get('RUD_WAV', '/tmp/rud-audio')
GAP, MARK, WRAP = 0.09, 0.02, 0.12  # silence between sprites, position of the sync click, loop overlap on each side
LEAD = 0.25                         # first sound starts here
BRIGHT = set('glass glass1 glass2 glass3 rattle pickup smash1 smash2 whistle1 whistle2 crackle zap1 zap2 tick cash printer hover click clang1 clang2 stamp'.split())
# Dark sounds do not need treble: half the sample rate, half the bytes.
PACKS = [('big', lambda k, d: d['stereo'], ['-q:a', '7', '-ar', '32000']), ('fx', lambda k, d: k in BRIGHT and not d['stereo'], ['-q:a', '7', '-ar', '32000']),
         ('low', lambda k, d: k not in BRIGHT and not d['stereo'], ['-q:a', '7', '-ar', '24000'])]


def one(name):
    from sfx import SFX
    d = SFX[name]; x = np.asarray(d['fn'](), float)
    if not d['loop']: x = gate(x)
    ear = bp(x, 130, 9000, 1); k = np.sqrt(np.max(np.convolve(np.mean(np.atleast_2d(ear) ** 2, axis=0), np.ones(2205) / 2205, 'same')))  # loudest 50 ms, as heard by an ear on a phone
    return name, x * min(0.92 / np.max(np.abs(x)), 0.26 / k)  # equal-ish loudness, never clipping; the per-sound trim lives in the manifest


def click(n, ch):
    """A lone spike near the start of every file: decoders disagree about encoder delay, the loader measures it."""
    x = np.zeros((ch, n)); i = secs(MARK); x[:, i:i + 3] = 0.9; return x


def encode(name, x, q):
    os.makedirs(OUT, exist_ok=True); os.makedirs(WAV, exist_ok=True); w = f'{WAV}/{name}.wav'; wavfile.write(w, SR, np.clip(x.T, -1, 1).astype(np.float32).squeeze())
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', w, '-map_metadata', '-1', '-c:a', 'libmp3lame', *q, f'{OUT}/{name}.mp3'], check=True)
    print(f'{name}.mp3', os.path.getsize(f'{OUT}/{name}.mp3') // 1024, 'KB', f'{x.shape[1] / SR:.1f}s')


def pack(rendered, stereo):
    from sfx import SFX
    ch = 2 if stereo else 1; parts = [click(secs(LEAD), ch)]; at = LEAD; meta = {}
    for name, x in rendered:
        x = np.atleast_2d(x); d = SFX[name]; dur = x.shape[1] / SR
        if d['loop']: w = secs(WRAP); x = np.concatenate([fade(x[:, -w:], 0.01, 0), x, fade(x[:, :w], 0, 0.01)], axis=1); start = at + WRAP
        else: start = at
        meta[name] = [round(start, 5), round(dur, 5), round(db(d['db']), 3), *([1] if d['loop'] else [])]
        parts += [x, np.zeros((ch, secs(GAP)))]; at += (x.shape[1] + secs(GAP)) / SR
    return np.concatenate(parts, axis=1), meta


def main():
    a = [x for x in sys.argv[1:] if not x.startswith('--')] or ['sfx', 'music', 'hold']; t0 = time.time()
    man = json.load(open(MAN)) if os.path.exists(MAN) else {}
    if 'sfx' in a:
        from sfx import SFX
        with ProcessPoolExecutor(3) as ex: done = dict(ex.map(one, SFX))
        os.makedirs(f'{WAV}/sfx', exist_ok=True)
        for k, x in done.items(): wavfile.write(f'{WAV}/sfx/{k}.wav', SR, x.T.astype(np.float32))
        for file, pick, q in PACKS:
            x, m = pack([(k, done[k]) for k in SFX if pick(k, SFX[k])], file == 'big'); encode(file, x, q); man[file] = m
    if 'music' in a:
        import music
        stems, meta = music.render(); w = secs(WRAP)
        for k, x in stems.items(): encode(k, np.concatenate([click(secs(LEAD), 2), fade(x[:, -w:], 0.01, 0), x, x[:, :w]], axis=1), meta['q'][k])
        man['music'] = {'start': LEAD + WRAP, 'length': meta['length'], 'bar': meta['bar'], 'drops': meta['drops']}
    if 'hold' in a:
        import hold
        x, meta = hold.render(); w = secs(WRAP); encode('hold', np.concatenate([click(secs(LEAD), 1), fade(x[None, -w:], 0.01, 0), x[None], x[None, :w]], axis=1), ['-b:a', '32k', '-ar', '24000']); man['hold'] = {'start': LEAD + WRAP, 'length': meta['length']}
    json.dump(man, open(MAN, 'w'), separators=(',', ':')); print(f'{time.time() - t0:.0f}s, total', sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT)) // 1024, 'KB')


if __name__ == '__main__': main()
