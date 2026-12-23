"""Renders every sound, packs them into MP3 sprites and writes src/audio/manifest.json.
   python tools/audio/bake.py [sfx] [music] [hold] [rush] [--only=name,name]"""
import json, os, subprocess, sys, time
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from scipy.io import wavfile
from dsp import SR, bp, db, fade, gate, secs

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..')); OUT = f'{ROOT}/public/assets/audio'; MAN = f'{ROOT}/src/audio/manifest.json'
WAV = os.environ.get('RUD_WAV', '/tmp/rud-audio')
GAP, MARK, WRAP = 0.09, 0.02, 0.12  # silence between sprites, position of the sync click, loop overlap on each side
LEAD = 0.25                         # first sound starts here
BRIGHT = set('glass glass1 glass2 glass3 rattle pickup smash1 smash2 whistle1 whistle2 crackle zap1 zap2 tick cash printer hover click clang1 clang2 stamp lock'.split())
# Dark sounds do not need treble: half the sample rate, half the bytes.
PACKS = {'big': ['-q:a', '8', '-ar', '32000'], 'fx': ['-q:a', '8', '-ar', '32000'], 'low': ['-q:a', '8', '-ar', '24000'], 'pads': ['-abr', '1', '-b:a', '36k', '-ar', '24000']}
STEREO = ('big', 'pads')
home = lambda k, d: d.get('pack') or ('big' if d['stereo'] else 'fx' if k in BRIGHT else 'low')


def table():
    import sfx, hazards, space, cues, crash
    return sfx.SFX


def one(name):
    d = table()[name]; x = np.asarray(d['fn'](), float)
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
    SFX = table(); ch = 2 if stereo else 1; parts = [click(secs(LEAD), ch)]; at = LEAD; meta = {}
    for name, x in rendered:
        x = np.atleast_2d(x); d = SFX[name]; dur = x.shape[1] / SR
        if d['loop']: w = secs(WRAP); x = np.concatenate([fade(x[:, -w:], 0.01, 0), x, fade(x[:, :w], 0, 0.01)], axis=1); start = at + WRAP
        else: start = at
        meta[name] = [round(start, 5), round(dur, 5), round(db(d['db']), 3), *([1] if d['loop'] else [])]
        parts += [x, np.zeros((ch, secs(GAP)))]; at += (x.shape[1] + secs(GAP)) / SR
    return np.concatenate(parts, axis=1), meta


def joins(name, meta):
    """MP3 noise differs between the two ends of a loop, so slide every loop to the spot nearby where they happen to agree. The organ stems move together."""
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', f'{OUT}/{name}.mp3', '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True, check=True).stdout; y = np.frombuffer(raw, np.float32).reshape(-1, 2).T; lag = np.argmax(np.abs(y[0, :secs(0.12)])) / SR - MARK - 1 / SR
    def miss(m, sh, w=4):
        a = round((m[0] + sh + lag) * SR); b = round((m[0] + sh + lag + m[1]) * SR); return np.abs(y[:, a - w:a + w] - y[:, b - w:b + w]).max() / (np.std(y[:, a:a + round(m[1] * SR)]) + 1e-6)
    loops = {k: m for k, m in meta.items() if len(m) > 3}; shifts = np.arange(-0.085, 0.1, 0.0001)
    for g in [[k] for k in loops if not k.startswith('organ')] + [[k for k in loops if k.startswith('organ')]]:
        if not g: continue
        early = -0.015 if len(g) > 1 else 0; cost = [max(miss(loops[k], s + early) for k in g) for s in shifts]; i = int(np.argmin(cost)); was = max(miss(loops[k], early) for k in g)
        for k in g: meta[k][0] = round(meta[k][0] + float(shifts[i]), 5)
        print('  join', '+'.join(g), f'{shifts[i] * 1000:+.1f} ms, mismatch {db_(was):.0f} -> {db_(cost[i]):.0f} dB')


db_ = lambda x: 20 * np.log10(x + 1e-9)


def main():
    a = [x for x in sys.argv[1:] if not x.startswith('--')] or ['sfx', 'music', 'hold', 'rush']; t0 = time.time()
    man = json.load(open(MAN)) if os.path.exists(MAN) else {}
    if 'sfx' in a:
        SFX = table(); os.makedirs(f'{WAV}/sfx', exist_ok=True); only = next((x[7:].split(',') for x in sys.argv if x.startswith('--only=')), None); todo = [k for k in SFX if not only or k in only or not os.path.exists(f'{WAV}/sfx/{k}.wav')]  # --only= takes the rest from the last bake
        with ProcessPoolExecutor(3) as ex:
            for k, x in ex.map(one, todo): wavfile.write(f'{WAV}/sfx/{k}.wav', SR, x.T.astype(np.float32))
        done = {k: wavfile.read(f'{WAV}/sfx/{k}.wav')[1].T.astype(float) for k in SFX}
        for file, q in PACKS.items(): x, m = pack([(k, done[k]) for k in SFX if home(k, SFX[k]) == file], file in STEREO); encode(file, x, q); joins(file, m); man[file] = m
    if 'music' in a:
        import music
        stems, meta = music.render(); w = secs(WRAP)
        for k, x in stems.items(): encode(k, np.concatenate([click(secs(LEAD), 2), fade(x[:, -w:], 0.01, 0), x, x[:, :w]], axis=1), meta['q'][k])
        man['music'] = {'start': LEAD + WRAP, 'length': meta['length'], 'bar': meta['bar'], 'drops': meta['drops']}
    if 'hold' in a:
        import hold
        x, meta = hold.render(); w = secs(WRAP); encode('hold', np.concatenate([click(secs(LEAD), 1), fade(x[None, -w:], 0.01, 0), x[None], x[None, :w]], axis=1), ['-b:a', '32k', '-ar', '24000']); man['hold'] = {'start': LEAD + WRAP, 'length': meta['length']}
    if 'rush' in a:
        import rush
        x, meta = rush.render(); encode('rush', np.concatenate([click(secs(LEAD), 2), x], axis=1), ['-b:a', '46k', '-abr', '1', '-ar', '32000']); man['rush'] = {'start': LEAD, 'length': meta['length'], 'end': meta['end']}
    json.dump(man, open(MAN, 'w'), separators=(',', ':')); print(f'{time.time() - t0:.0f}s, total', sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT)) // 1024, 'KB')


if __name__ == '__main__': main()
