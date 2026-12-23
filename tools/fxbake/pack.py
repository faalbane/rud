"""Pack rendered books into the atlases of the game and write src/render/fx3/books.ts. Usage: pack.py [--books dir]
a.webp = light from right, left, top; b.webp = from bottom, front, back (square roots); o.webp = thin opacity; e.webp = fire (root, half size); m.webp = motion (lossless, 1/8 size).
-s = half size, for phones. A book that is not rendered yet borrows the frames of the blast, so that the game always runs."""
import argparse, glob, os
import numpy as np
from PIL import Image
from render import BOOK, HERE

W, H, GLOW = 2048, 1536, 1.4
OUT, TS = os.path.join(HERE, '../../public/assets/fx3'), os.path.join(HERE, '../../src/render/fx3/books.ts')


def load(d, name):
    parts = [np.load(f) for f in sorted(glob.glob(f'{d}/{name}/*of*.npz'))]
    if not parts or sum(len(p['idx']) for p in parts) < len(BOOK[name]['pick']): return None
    o = np.argsort(np.concatenate([p['idx'] for p in parts])); j = lambda k: np.concatenate([p[k] for p in parts]).astype(np.float32)[o]
    return dict(light=j('light'), dens=j('dens'), fire=j('fire'), mv=j('mv'), crop=parts[0]['crop'], time=np.asarray(parts[0]['time'], np.float64))


def main():
    p = argparse.ArgumentParser(); p.add_argument('--books', default=os.path.join(HERE, '../../.cache/books')); a = p.parse_args(); data = {n: load(a.books, n) for n in BOOK}; data = {n: d for n, d in data.items() if d}
    A, B, O, E, M = np.zeros((H, W, 3), np.float32), np.zeros((H, W, 3), np.float32), np.zeros((H, W), np.float32), np.zeros((H, W), np.float32), np.zeros((H // 8, W // 8, 2), np.float32)
    A[:] = B[:] = .5; shelves, rects, top = [], {}, 0
    for n in sorted(BOOK, key=lambda n: (-BOOK[n]['cell'][1], -BOOK[n]['cell'][0])):  # first fit, tallest first: fills the sheet to the last row
        w, h = BOOK[n]['cell']
        for i in range(len(BOOK[n]['pick'])):
            s = next((s for s in shelves if s[1] >= h and s[2] + w <= W), None)
            if not s: s = [top, h, 0]; shelves.append(s); top += h
            rects.setdefault(n, []).append((s[2], s[0], w, h)); s[2] += w
    assert top <= H, top; rng = max(np.abs(d['mv']).max() for d in data.values())
    for n, d in data.items():
        for (x, y, w, h), l, o, e, m in zip(rects[n], d['light'], d['dens'], d['fire'], d['mv']):
            l = np.sqrt(np.clip(l, 0, 1)); A[y:y + h, x:x + w] = l[..., :3]; B[y:y + h, x:x + w] = l[..., 3:]; O[y:y + h, x:x + w] = o; E[y:y + h, x:x + w] = np.sqrt(np.clip(e / GLOW, 0, 1)); M[y // 8:(y + h) // 8, x // 8:(x + w) // 8] = m
    os.makedirs(OUT, exist_ok=True); im = lambda x: Image.fromarray((np.clip(x, 0, 1) * 255 + .5).astype(np.uint8)); size = 0
    mv = np.zeros((H // 8, W // 8, 3), np.float32); mv[..., :2] = np.sign(M) * np.sqrt(np.abs(M) / rng) * .5 + .5; mv[..., 2] = .5  # signed root: slow smoke needs the fine steps, thrown water the wide range
    for t, k in (('', 1), ('-s', 2)):
        for n, x, q, f in (('a', A, 88, 1), ('b', B, 86, 1), ('o', O, 90, 1), ('e', E, 86, 2)):
            i = im(x); i = i.resize((W // k // f, H // k // f), Image.LANCZOS) if k * f > 1 else i; i.save(f'{OUT}/{n}{t}.webp', quality=q, method=6); s = os.path.getsize(f'{OUT}/{n}{t}.webp'); size += s; print(n + t, i.size, s // 1024, 'KB')
    im(mv).save(f'{OUT}/m.webp', lossless=True, method=6); print('all', (size + os.path.getsize(f'{OUT}/m.webp')) // 1024, 'KB', 'mv range', rng)
    r4 = lambda v: ('%.4f' % v).rstrip('0').rstrip('.').replace('0.', '.', 1) if abs(v) < 1 else ('%.4f' % v).rstrip('0').rstrip('.')
    rows, books, at = [], [], 0
    for n in BOOK:
        d = data.get(n); src = n if d else 'blast'; d = d or data['blast']; R = rects[src]; k = len(R); t = d['time']; t = (t - t[0]) / (t[-1] - t[0]) if 'loop' not in BOOK[n] else np.arange(k) / k; floor = src != 'blast'
        gl = [(e.mean(where=o > .05) if (o > .05).any() else 0) for e, o in zip(d['fire'], d['dens'])]; ext = max(c[2] for c in d['crop'])
        for (x, y, w, h), c, tt, g in zip(R, d['crop'], t, gl): rows.append(','.join(r4(v) for v in (x / W, 1 - (y + h) / H, w / W, h / H, c[0], c[1], c[2], c[3], tt, g)))
        books.append(f"  {n}: {{ at: {at}, n: {k}, loop: {'true' if 'loop' in BOOK[n] else 'false'}, floor: {'true' if floor else 'false'}, ext: {ext:.4f}, tall: {max(c[1] + c[3] for c in d['crop']):.4f} }},"); at += k
    open(TS, 'w').write('''/** Written by tools/fxbake/pack.py: where every frame of the flip-books lies and which part of its simulation it shows. Own simulations, own renderer. */
export interface Book { /** First row in FRAMES. */ at: number; n: number; loop: boolean; /** Stands on the ground: anchored at the bottom middle, never rolled. */ floor: boolean; /** Largest half width and highest point, in widths of the simulated cube. */ ext: number; tall: number }
export const BOOKS = {
''' + '\n'.join(books) + f'''
}} as const satisfies Record<string, Book>;
export type BookName = keyof typeof BOOKS;
/** Fire is stored as sqrt(value / GLOW), motion as the signed root of value / MOTION, halved and centred on 0.5, in widths of the cube per frame. */
export const GLOW = {GLOW}, MOTION = {rng:.5f}, ROW = 10;
/** Per frame: rectangle in the atlas (u, v, w, h; v up), crop in the cube (middle x, y, half width, half height), time 0..1, mean fire. */
export const FRAMES = new Float32Array([
''' + ',\n'.join(rows) + ',\n]);\n')


if __name__ == '__main__': main()
