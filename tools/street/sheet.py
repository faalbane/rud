"""Contact sheet of models for the eye: python sheet.py out.png name ... (all when none). Not part of the build."""
import sys, time
import numpy as np
from PIL import Image
import surf; L = surf.layers()
import props, odd, trees, yard
from geo import *
from leaves import atlas
from raster import draw, srgb
from trees import corners
def shot(m, A, view=(-.55, .35, -1.), px=300, lit=True, fit=None):
    s = m.soup() if m.parts else None; pal = np.array([p[:3] for p in PAL]); lay = np.array([p[5] for p in PAL]); V = np.array(view, float); V /= np.linalg.norm(V); X = np.cross([0, 1, 0], V); X /= np.linalg.norm(X); Up = np.cross(V, X); sun = V * .6 + X * -.55 + Up * .75; sun /= np.linalg.norm(sun); Lf = lambda N: .30 + .85 * np.clip(N @ sun, 0, 1)[..., None]; P, C, U, tx = [], [], [], []
    big = np.concatenate([np.concatenate(L, 0), np.ones((5120, 512, 1), np.float32)], 2).astype(np.float32); res = np.zeros((px, px, 4)); res[..., 3] = 0
    if s:
        k = lay[s['m']] < 90; l = lay[s['m']].astype(int); Q = s['P']; uv = s['U'].copy(); f = np.floor; c = np.where(s['code'] == 1, np.abs(np.cross(Q[:, 1] - Q[:, 0], Q[:, 2] - Q[:, 0])).argmax(1) + 1, 0)
        for a, (i, j, sg) in enumerate(((2, 1, -1), (2, 0, 1), (0, 1, -1))): w = c == a + 1; uv[w] = np.stack([Q[w][..., i], Q[w][..., j] * sg], -1)
        e = (c == 0) & (l < 8); uv[e] = uv[e][..., ::-1]
        # tile by triangle: good enough for a look
        uv = uv - np.where((l < 8)[:, None, None], f(uv.min(1, keepdims=True)), 0); uv = np.minimum(uv, 1.); uv = np.stack([uv[..., 0] * 511, uv[..., 1] * 511 + l[:, None] * 512], -1); g = np.where((l < 8)[:, None, None], 2., 1.); P.append(Q[k]); C.append((pal[s['m']][:, None] * g * Lf(s['N']))[k]); U.append(uv[k]); tx.append(np.ones(k.sum()))
    P, C, U, tx = [np.concatenate(x) for x in (P, C, U, tx)]; a, b = P @ X, P @ Up; r = max(np.ptp(a), np.ptp(b)) / 2 * 1.06; mid = ((a.max() + a.min()) / 2, (b.max() + b.min()) / 2); pr = lambda P: np.stack([px / 2 + (P @ X - mid[0]) / r * px / 2, px / 2 - (P @ Up - mid[1]) / r * px / 2, P @ V], -1); im = draw(pr(P), C, (px, px), 3, U, tx, big)
    if m.cards is not None: q, u = corners(m.cards); c = (m.cards['ao'][:, None] * Lf(m.cards['N']))[:, None]; im2 = draw(np.concatenate([pr(q[:, t]) for t in ([0, 1, 2], [0, 2, 3])]), np.concatenate([np.broadcast_to(c, (len(q), 3, 3))] * 2) * 1., (px, px), 3, np.concatenate([u[:, t] for t in ([0, 1, 2], [0, 2, 3])]), np.ones(2 * len(q)), A); im = im * (1 - im2[..., 3:]) + im2 * im2[..., 3:]
    return im
if __name__ == '__main__':
    A = atlas(); names = sys.argv[2:]; fs = [f for f in props.PROPS + props.EXTRAS + odd.ALL + yard.ALL if not names or any(f.__name__.startswith(n) or n in getattr(f, 'tag', '') for n in names)]; tiles = []; total = 0
    for f in fs:
        for m in props.both(f):
            n = (len(m.soup()['P']) if m.parts else 0) + (2 * len(m.cards['C']) if m.cards is not None else 0); total += n; print(m.name, n, end='  ')
            tiles.append(shot(m, A))
    print('\n', len(PAL), 'materials', total, 'triangles'); w = 8
    while len(tiles) % w: tiles.append(np.zeros_like(tiles[0]))
    S = np.concatenate([np.concatenate(tiles[i:i + w], 1) for i in range(0, len(tiles), w)]); bg = np.array([.30, .36, .42]); Image.fromarray((srgb(S[..., :3] * 1.1 * S[..., 3:] + bg * (1 - S[..., 3:])) * 255).astype(np.uint8)).save(sys.argv[1])
