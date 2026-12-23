"""Packs modules, materials, rooms and parts into public/assets/build/: grey WebP pictures (no alpha: a canvas would premultiply it; no colour: WebP halves its resolution) and one gzipped list of quads.
src/render/build/unpack.worker.ts puts them together again.   python pack.py <folder with the baked rooms>"""
import gzip, io, json, os, struct, sys, time
import numpy as np
from PIL import Image
import bays, kit, mats
OUT = os.path.normpath(os.path.join(os.path.dirname(__file__), '../../public/assets/build')); os.makedirs(OUT, exist_ok=True); t0 = time.time(); total = 0
def sheet(tiles, cols):
    h, w = tiles[0].shape; rows = -(-len(tiles) // cols); s = np.zeros((rows * h, cols * w), np.float32)
    for k, t in enumerate(tiles): s[k // cols * h:(k // cols + 1) * h, k % cols * w:(k % cols + 1) * w] = t
    return s
def grey(name, tiles, cols, **k):
    """Row 0 of a tile is its bottom edge and stays the first row: exactly what the card wants."""
    global total; im = Image.fromarray((np.clip(sheet(tiles, cols), 0, 1) * 255 + .5).astype(np.uint8)).convert('RGB'); p = f'{OUT}/{name}.webp'; im.save(p, 'WEBP', method=6, **k); total += os.path.getsize(p); print(f'{name:8s} {im.size[0]}x{im.size[1]} {os.path.getsize(p) / 1024:.0f} KB')

only = {'quads', 'mats'} & set(sys.argv)   # 'quads' or 'mats' alone: seconds instead of minutes
if not only:
    A, B = zip(*[bays.bake(b) for b in bays.BAYS]); f = lambda S, c: [s[..., c] for s in S]; small = lambda ts: [t.reshape(t.shape[0] // 2, 2, t.shape[1] // 2, 2).mean((1, 3)) for t in ts]
    grey('f_lum', f(A, 0), 8, quality=72); grey('f_nx', f(B, 0), 8, quality=80); grey('f_ny', f(B, 1), 8, quality=80); grey('f_ao', small(f(B, 2)), 8, quality=70); grey('f_h', f(B, 3), 8, quality=90); grey('f_trim', f(A, 1), 8, quality=80); grey('f_frame', f(A, 2), 8, quality=80); grey('f_glass', f(A, 3), 8, quality=80)
if not only or 'mats' in only:
    f = lambda S, c: [s[..., c] for s in S]; small = lambda ts: [t.reshape(t.shape[0] // 2, 2, t.shape[1] // 2, 2).mean((1, 3)) for t in ts]; m = [mats.packed(n) for n in mats.NAMES]; grey('m_nx', f(m, 0), 6, quality=72); grey('m_ny', f(m, 1), 6, quality=72); grey('m_lum', f(m, 2), 6, quality=72); grey('m_rough', small(f(m, 3)), 6, quality=82)
if not only:
    # rooms: day and lamp light in one colour picture each, square root coded, exposure 0.5 so that lamps do not clip at once
    R = [np.load(f'{sys.argv[1]}/r.{i}.npy') for i in range(16)]; fit = lambda a: np.stack([np.asarray(Image.fromarray(a[..., c]).resize((256, 176), Image.LANCZOS)) for c in range(3)], -1)
    for k, n, e in ((0, 'r_day', .55), (1, 'r_lamp', 1.6)):
        im = np.concatenate([np.concatenate([np.sqrt(np.clip(fit(R[j * 4 + i][k]) * e, 0, 1)) for i in range(4)], 1) for j in range(4)], 0); p = f'{OUT}/{n}.webp'; Image.fromarray((im * 255 + .5).astype(np.uint8)).save(p, 'WEBP', method=6, quality=82); total += os.path.getsize(p); print(n, im.shape, os.path.getsize(p) // 1024, 'KB')

# ── quads: every model padded to whole meshlets ──────────────────────────────────────────────────────────
P, N, U, Q, O, index = [], [], [], [], [], {}
def put(name, cls, quads, ao, extra=()):
    n = -(-max(len(quads), 1) // cls) * cls; index[name] = [len(Q), n // cls, cls, *extra]; k = 0
    for q in quads:
        p, nn, mat, tint, uv, lum = q; P.append(p); N.append(nn); auto = uv is None; U.append(np.zeros((4, 2)) if auto else np.array(uv)); Q.append((mat, tint, int(min(lum, 1.98) * 64 + .5), 0 if auto else 1)); O.append(ao[k * 4:k * 4 + 4]); k += 1
    for _ in range(n - len(quads)): P.append(np.zeros((4, 3))); N.append(np.zeros((4, 3))); U.append(np.zeros((4, 2))); Q.append((0, 0, 0, 0)); O.append(np.zeros(4))
for i, b in enumerate(bays.BAYS):
    order = sorted(b.q, key=lambda q: -abs(np.cross(q[0][1] - q[0][0], q[0][3] - q[0][0])).max()); put(b.name, 32, [(p, np.repeat(n[None], 4, 0), m, z, None, l) for p, n, m, z, l in order], np.ones(len(b.q) * 4), (b.w, b.h, b.room, b.span, *b.blind))
for m in kit.MODELS: put('k:' + m.name, m.cls, m.q, kit.occlude(m))
P, N, U, O = (np.concatenate([np.asarray(a, np.float64) for a in x]) for x in (P, N, U, O)); Q = np.array(Q, np.uint8); assert np.abs(P).max() < 54 and np.abs(U).max() < 65, (np.abs(P).max(), np.abs(U).max())
head = json.dumps(dict(n=len(Q), index=index, mats=mats.NAMES, palette={n: [kit.PAL[n], *c] for n, c in kit.PALETTE.items()}, cut=[m.name for m in kit.MODELS if m.cut or m.name == 'letters' or any(q[2] == kit.MAT['net'] for q in m.q)]), separators=(',', ':')).encode(); head += b' ' * (-len(head) % 4)
body = b''.join([struct.pack('<I', len(head)), head, *[(P[:, i] * 600).round().astype('<i2').tobytes() for i in range(3)], *[(U[:, i] * 500).round().astype('<i2').tobytes() for i in range(2)], *[(N[:, i] * 127).round().astype('i1').tobytes() for i in range(3)], (np.clip(O, 0, 1) * 255).round().astype('u1').tobytes(), *[Q[:, i].tobytes() for i in range(4)]])
z = gzip.compress(body, 9, mtime=0); open(f'{OUT}/quads.bin', 'wb').write(z); total += len(z); print('quads', len(Q), len(body) // 1024, 'KB ->', len(z) // 1024, 'KB;', sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT)) // 1024, 'KB in all', round(time.time() - t0), 's')
