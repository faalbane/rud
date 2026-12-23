"""Renders every sound, packs them into MP3 sprites and writes src/audio/manifest.json.
   python tools/audio/bake.py [sfx] [music] [hold] [rush] [--only=name,name]"""
import json, os, subprocess, sys, time
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from scipy.io import wavfile
from dsp import SR, bp, db, fade, gate, secs

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..')); OUT = f'{ROOT}/public/assets/audio'; MAN = f'{ROOT}/src/audio/manifest.json'
WAV = os.environ.get('RUD_WAV', '/tmp/rud-audio')
GAP, MARK, WRAP = 0.075, 0.02, 0.12  # silence between sprites, position of the sync click, loop overlap on each side
BLOCK = 576                          # samples an MP3 coder looks at in one go
LEAD = 0.25                         # first sound starts here
# One file per moment, so that nothing is fetched or unpacked before it can be needed: the way there, the crash, and what most runs never meet.
GO = set('engine entry wind rattle tear scream city cabin ignite cutoff dud fuel gasp lock pickup dry valve1 valve2 valve3 smash1 smash2 click hover radio1 radio2 radio3'.split())
LIFT = set('launch arrive mach punch riser'.split())
RARE = set('donut roll icecream siren chime quake huff bong hatch moonhit alien1 alien2 tone ding womp jet hum dough offline whistle1 whistle2 bang1 bang2 whoosh1 whoosh2 whoosh3 gull1 gull2 foghorn church cowbells crossing train surf'.split())
PADS = set('reactor clamps docked core worldhit worldend'.split())
FX = set('glass glass1 glass2 glass3 crackle zap1 zap2 clang1 clang2 clang3 rain1 rain2 cash printer stamp'.split())
# Dark sounds do not need treble: less sample rate, fewer bytes, less memory. The second number is the rate they are unpacked at.
PACKS = {'go': (['-q:a', '8', '-ar', '32000'], 32000), 'lift': (['-q:a', '8', '-ar', '32000'], 32000), 'low': (['-q:a', '8', '-ar', '24000'], 24000), 'fx': (['-q:a', '8', '-ar', '32000'], 32000), 'big': (['-q:a', '8', '-ar', '32000'], 32000), 'rare': (['-q:a', '8', '-ar', '24000'], 24000), 'pads': (['-q:a', '8', '-ar', '24000'], 24000)}
STEREO = ('lift', 'big', 'pads')
home = lambda k, d: next((p for p, names in (('go', GO), ('lift', LIFT), ('rare', RARE), ('pads', PADS), ('fx', FX)) if k in names), None) or d.get('pack') or ('big' if d['stereo'] else 'low')


def table():
    import sfx, hazards, space, cues, crash, trip, town, nature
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


def pack(rendered, stereo, rate=0, phase=None):
    """phase: where in a block of the coder (576 samples) every one-shot begins, see settle()."""
    SFX = table(); ch = 2 if stereo else 1; parts = [click(secs(LEAD), ch)]; at = LEAD; meta = {}
    for name, x in rendered:
        x = np.atleast_2d(x); d = SFX[name]; dur = x.shape[1] / SR
        if phase and name in phase: k = round(((phase[name] - at * rate) % BLOCK) / rate * SR); parts.append(np.zeros((ch, k))); at += k / SR
        if d['loop']: w = secs(WRAP); x = np.concatenate([fade(x[:, -w:], 0.01, 0), x, fade(x[:, :w], 0, 0.01)], axis=1); start = at + WRAP
        else: start = at
        meta[name] = [round(start, 5), round(dur, 5), round(db(d['db']), 3), *([1] if d['loop'] else [])]
        parts += [x, np.zeros((ch, secs(GAP)))]; at += (x.shape[1] + secs(GAP)) / SR
    return np.concatenate(parts, axis=1), meta


def samples(file, rate=SR, ch=2):
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', file, '-f', 'f32le', '-ac', str(ch), '-ar', str(rate), '-'], capture_output=True, check=True).stdout; return np.frombuffer(raw, np.float32).reshape(-1, ch).T


def settle(args):
    """
    The coder smears a blow over the block it falls into. How badly depends on where in the block it begins, by up to 10 dB, and every sound has its own best place: so twelve are tried, and the
    first 60 ms decide. Costs nothing in the file, and the limiter in the game no longer trips over peaks that were never there.
    """
    name, rendered, stereo, q, rate = args; tries = {}; loops = {k for k, _ in rendered if table()[k]['loop']}; X = {k: np.atleast_2d(x) for k, x in rendered}
    for ph in range(0, BLOCK, 48):
        x, meta = pack(rendered, stereo, rate, {k: ph for k in X if k not in loops}); f = f'{WAV}/{name}-{ph}'; wavfile.write(f + '.wav', SR, np.clip(x.T, -1, 1).astype(np.float32).squeeze()); subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f + '.wav', '-c:a', 'libmp3lame', *q, f + '.mp3'], check=True)
        r, y = (samples(f + e, rate, 2 if stereo else 1) for e in ('.wav', '.mp3')); os.remove(f + '.wav'); os.remove(f + '.mp3'); head = round(0.12 * rate); lag = int(np.argmax(np.abs(y[0, :head]))) - int(np.argmax(np.abs(r[0, :head]))); n = round(0.06 * rate)
        for k in X.keys() - loops: a = round(meta[k][0] * rate); b = r[:, a:a + n]; tries.setdefault(k, {})[ph] = min(np.mean((y[:, a + lag + i:a + lag + i + n] - b) ** 2) for i in (-1, 0, 1)) / (np.mean(b ** 2) + 1e-12)
    best = {k: min(t, key=t.get) for k, t in tries.items()}; gain = [10 * np.log10(np.median(list(t.values())) / t[best[k]]) for k, t in tries.items()]; print(f'  settled {name}: {len(best)} sounds, attacks {np.mean(gain):.1f} dB cleaner on average, {np.max(gain):.1f} at most'); return best


def joins(name, meta):
    """MP3 noise differs between the two ends of a loop, so slide every loop to the spot nearby where they happen to agree. The organ stems move together."""
    y = samples(f'{OUT}/{name}.mp3'); lag = np.argmax(np.abs(y[0, :secs(0.12)])) / SR - MARK - 1 / SR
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
        jobs = [(file, [(k, done[k]) for k in SFX if home(k, SFX[k]) == file], file in STEREO, q, rate) for file, (q, rate) in PACKS.items()]
        with ProcessPoolExecutor(3) as ex: places = list(ex.map(settle, jobs))
        for (file, rendered, stereo, q, rate), phase in zip(jobs, places): x, m = pack(rendered, stereo, rate, phase); encode(file, x, q); joins(file, m); man[file] = m
    if 'music' in a:
        import music
        stems, meta = music.render(); w, n = secs(WRAP), round(8 * meta['bar'] * SR); o, c = secs(0.06), secs(0.035); up = np.linspace(0, 1, c)  # four pieces of eight bars, each a loop of its own: one of them per run is enough, and a quarter of the memory
        for k, x in stems.items():
            for i, bar in enumerate(meta['drops']):
                at = round(bar * meta['bar'] * SR); y = np.take(x, np.arange(at - w, at + n + w), axis=1, mode='wrap'); lead = y[:, w - o:w].copy(); e = w + n; y[:, e - o:e - o + c] = y[:, e - o:e - o + c] * (1 - up) + lead[:, :c] * up; y[:, e - o + c:e] = lead[:, c:]; y[:, e:] = y[:, w:2 * w]
                encode(f'{k}{i + 1}', np.concatenate([click(secs(LEAD), 2), fade(y, 0.01, 0)], axis=1), meta['q'][k])
        man['music'] = {'start': LEAD + WRAP, 'length': round(n / SR, 6)}
    if 'hold' in a:
        import hold
        x, meta = hold.render(); w = secs(WRAP); encode('hold', np.concatenate([click(secs(LEAD), 1), fade(x[None, -w:], 0.01, 0), x[None], x[None, :w]], axis=1), ['-b:a', '32k', '-ar', '24000']); man['hold'] = {'start': LEAD + WRAP, 'length': meta['length']}
    if 'rush' in a:
        import rush
        x, meta = rush.render(); encode('rush', np.concatenate([click(secs(LEAD), 2), x], axis=1), ['-b:a', '46k', '-abr', '1', '-ar', '32000']); man['rush'] = {'start': LEAD, 'length': meta['length'], 'end': meta['end']}
    man['rate'] = {**{k: r for k, (_, r) in PACKS.items()}, 'pulse': 24000, 'drive': 32000, 'hold': 24000, 'rush': 32000}; man = {k: man[k] for k in (*PACKS, 'music', 'hold', 'rush', 'rate') if k in man}; json.dump(man, open(MAN, 'w'), separators=(',', ':')); print(f'{time.time() - t0:.0f}s, total', sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT)) // 1024, 'KB')


if __name__ == '__main__': main()
