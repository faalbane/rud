"""Builds everything streetside needs: python tools/street/build.py [out dir], then node tools/street/pack.mjs. About a minute, nothing but numpy, numba, scipy and Pillow.
Writes surfaces.webp (10 layers of 512 under each other), leaves.webp (leaf clusters and impostors) and the raw streams pack.mjs squeezes into street.bin.
A cluster is 64 triangles with their own vertices, so that one instanced draw can show any mixture of models (see src/render/street/shader.ts)."""
import json, os, sys, time
import numpy as np
from numba import njit
from PIL import Image
import surf; T0 = time.time(); LAYER = surf.layers()
import leaves, trees, props, odd, yard
from ao import bake_ao
from geo import *
from raster import srgb, bleed
from trees import SPECIES, FRAME, AZ

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(surf.ROOT, 'public', 'assets', 'street'); RAW = os.environ.get('STREET_RAW', os.path.join(OUT, 'raw')); os.makedirs(OUT, exist_ok=True); os.makedirs(RAW, exist_ok=True)
FOL, BLOOM, FUR, FLY, WATER, WIRE = [M('#ffffff', r, 0, 'leaf', kind=k) for r, k in ((.52, 16), (.62, 17), (.8, 18), (.75, 19), (.2, 20), (.5, 21))]
def octa(n):
    n = n / np.maximum(np.abs(n).sum(-1, keepdims=True), 1e-9); a = n[..., :2].copy(); neg = n[..., 2] < 0; f = (1 - np.abs(n[..., 1::-1])) * np.where(n[..., :2] >= 0, 1, -1); a[neg] = f[neg]; return np.clip(np.round(np.round((a * .5 + .5) * 128) * 255 / 128), 0, 255).astype(np.uint8)       # seven bits are enough
q16 = lambda x, s: np.clip(np.round(x * s), -32767, 32767).astype(np.int16); q8 = lambda x: np.clip(np.round(x * 255), 0, 255).astype(np.uint8); q5 = lambda x: np.clip(np.round(x * 31), 0, 31).astype(np.uint8); q4 = lambda x: np.clip(np.round(x * 15.5), 0, 16).astype(np.uint8)
VA, VB, VC, VN, IX, PM = [], [], [], [], [], []; CA, CB, CC, CK = [], [], [], []; QA, QB, QC = [], [], []; MODELS = []; nsol = ncard = nquad = 0

@njit(cache=True)
def _group(T, C, nv, size):
    """Order of triangles so that every run of `size` shares as many points as it can (greedy, after Kapoulkine's meshlets)."""
    n = len(T); head = np.zeros(nv + 1, np.int64)
    for t in range(n):
        for k in range(3): head[T[t, k] + 1] += 1
    for v in range(nv): head[v + 1] += head[v]
    at = head.copy(); lst = np.empty(n * 3, np.int64)
    for t in range(n):
        for k in range(3): v = T[t, k]; lst[at[v]] = t; at[v] += 1
    used = np.zeros(n, np.bool_); mine = np.full(nv, -1, np.int64); asked = np.full(n, -1, np.int64); cand = np.empty(n, np.int64); out = np.empty(n, np.int64); o = 0; c = -1; mx = my = mz = 0.
    while o < n:
        c += 1; cnt = 0; m = 0; sx = sy = sz = 0.
        while cnt < size and o < n:
            best = -1; low = 1e30; k = 0
            for i in range(m):
                t = cand[i]
                if used[t]: continue
                cand[k] = t; k += 1; new = 0
                for q in range(3): new += mine[T[t, q]] != c
                d = (C[t, 0] - sx / cnt) ** 2 + (C[t, 1] - sy / cnt) ** 2 + (C[t, 2] - sz / cnt) ** 2; e = new + d / (1. + d)
                if e < low: low = e; best = t
            m = k
            if best < 0:
                if cnt: mx = sx / cnt; my = sy / cnt; mz = sz / cnt
                for t in range(n):
                    if used[t]: continue
                    d = (C[t, 0] - mx) ** 2 + (C[t, 1] - my) ** 2 + (C[t, 2] - mz) ** 2
                    if d < low: low = d; best = t
            used[best] = True; out[o] = best; o += 1; cnt += 1; sx += C[best, 0]; sy += C[best, 1]; sz += C[best, 2]
            for q in range(3):
                v = T[best, q]; mine[v] = c
                for i in range(head[v], head[v + 1]):
                    t = lst[i]
                    if not used[t] and asked[t] != c: asked[t] = c; cand[m] = t; m += 1
        mx = sx / cnt; my = sy / cnt; mz = sz / cnt
    return out
def clusters(s, ao, step):
    """Soup -> clusters of 64 triangles, each with points of its own."""
    global nsol
    n = len(s['P']); U = s['U'].copy(); lay = np.array([p[5] for p in PAL])[s['m']]; code = s['code']; tile = (code == 0) & (lay < 8); turned = tile & ~np.isin(lay, [LAYERS.index(q) for q in ('wood', 'barkA', 'barkB')]); U[turned] = U[turned][..., ::-1]; U[tile & (lay == LAYERS.index('barkB'))] *= .5; first = nsol; uv = np.where((code == 0)[:, None, None], U, 0)
    a = np.concatenate([q16(s['P'], 1000 / step).view(np.uint16).reshape(-1, 3), (np.minimum(31, q4(ao) * 2).astype(np.uint16) | q5(s['e']).astype(np.uint16) << 8).reshape(-1, 1)], 1); b = np.concatenate([octa(s['N']).reshape(-1, 2), np.repeat(np.where(tile, 4, code), 3)[:, None].astype(np.uint8), q5(s['w']).reshape(-1, 1)], 1); u16 = np.where(tile[:, None, None], q16(uv, 512), q16(uv, 2048)).view(np.uint16).reshape(-1, 2)
    row = np.concatenate([a, b.astype(np.uint16), u16], 1); _, idx, inv = np.unique(row, axis=0, return_index=True, return_inverse=True); T = inv.reshape(-1, 3).astype(np.int64); order = _group(T, s['P'].mean(1), len(idx), 64); T = T[order]; mt = s['m'][order]
    for c in range(0, n, 64):
        t = T[c:c + 64].reshape(-1); _, f, i = np.unique(t, return_index=True, return_inverse=True); rank = np.empty(len(f), int); rank[np.argsort(f)] = np.arange(len(f)); v = idx[t[np.sort(f)]]; VA.append(a[v]); VB.append(b[v]); VC.append(u16[v]); IX.append(rank[i.reshape(-1)].reshape(-1, 3).astype(np.uint32) + sum(VN)); PM.append(mt[c:c + 64].astype(np.uint8)); VN.append(len(v)); nsol += 1
    return [first, nsol - first, n]
def quat(X, U, F):
    """Rotation whose columns are X, U, F."""
    from scipy.spatial.transform import Rotation; return Rotation.from_matrix(np.stack([X, U, F], -1)).as_quat()
def put_cards(c):
    global ncard
    n = len(c['C']); F = np.cross(c['X'], c['U']); q = quat(c['X'], c['U'], F); q *= np.where(q[:, 3:] < 0, -1, 1); first = ncard; o = np.argsort(c['C'][:, 1]); CA.append(np.concatenate([q16(c['C'], 1000).view(np.uint16), (np.clip(np.round(c['W'] * 100), 1, 255).astype(np.uint16) | np.clip(np.round(c['H'] * 100), 1, 255).astype(np.uint16) << 8)[:, None]], 1)[o]); CB.append((np.clip(np.round(q * 127), -127, 127) * [1, 1, 1, 0]).astype(np.int8).view(np.uint8)[o]); CC.append(np.concatenate([c['cell'][:, None].astype(np.uint8), q8(c['ao'])[:, None], octa(c['N'])], 1)[o]); ncard += n; return [first, n]

def add(m, species=None, tall=None):
    global nquad
    name, lod = m.name.split('@'); s = m.soup() if m.parts else None; e = dict(n=name, l=int(lod), **m.meta); lay = np.array([p[5] for p in PAL]); pts = []
    if s:
        P, N = s['P'].astype(np.float64), s['N'].astype(np.float64); size = np.ptp(P.reshape(-1, 3), axis=0); fly = getattr(m, 'fly', False)
        if m.cards is not None and species is not None:
            ao = m.cards['sky'](P.reshape(-1, 3)).reshape(-1, 3); g = np.clip(P[..., 1] / .5, 0, 1); ao = ao * (.45 + .55 * g)
        else: ao = bake_ao(P, N, float(np.clip(size.max() * .30, .25, 3.0)), ground=not fly, rays=40); ao = np.asarray(ao, float).reshape(-1, 3)
        step = e['p'] = 1 if size.max() < .9 else 2 if size.max() < 2.6 else 4 if size.max() < 9 else 8 if size.max() < 20 else 16; sol = lay[s['m']] != LEAF; paper = (lay[s['m']] >= 8) & sol; s['P'] = s['P'] + s['N'] * (paper[:, None, None] * step * .0007); pick = lambda k: {x: v[k] for x, v in s.items()}; pts.append(P.reshape(-1, 3))
        if sol.any(): e['s'] = clusters(pick(sol), ao[sol], step)
        if (~sol).any(): e['f'] = clusters(pick(~sol), ao[~sol], step)                                 # leaf program, own vertices
        e['t'] = int(len(P))
    if m.cards is not None: e['c'] = put_cards(m.cards); pts.append(trees.corners(m.cards)[0].reshape(-1, 3)); e['cm'] = FUR if name.startswith('bi') else BLOOM if name.startswith('cherry') else FOL
    P = np.concatenate(pts); lo, hi = P.min(0), P.max(0); e['b'] = [round(float(x), 3) for x in (*lo, *hi)]; MODELS.append(e)

AIR = ('blimp', 'weatherballoon', 'drone', 'rotor', 'banner', 'flag', 'saucer', 'mint', 'biTorso', 'biHead', 'biUpper', 'biFore', 'biThigh', 'biShin', 'dish', 'donut')
def main():
    global nquad
    A = leaves.atlas(); forest = trees.all_trees(); barks = {i: tuple(LAYER[i].mean((0, 1))) for i in range(8)}; imp = {}; print('leaves and trees %.1fs' % (time.time() - T0), flush=True)
    for m in forest:
        name = m.name[:-3]                                                                      # plane0@0 -> plane
        if m.name.endswith('0@0') and name in SPECIES: i = SPECIES.index(name); pic, ext = trees.impostor(m, A, barks); A[(i // 2) * 256:(i // 2 + 1) * 256, 1024 + (i % 2) * 512:1536 + (i % 2) * 512] = pic; imp[name] = [round(x, 3) for x in ext]
        add(m, name)
    print('impostors %.1fs' % (time.time() - T0), flush=True)
    for f in props.PROPS + props.EXTRAS + odd.ALL + yard.ALL:
        for m in props.both(f): m.fly = f.__name__ in AIR; add(m)
    print('models %.1fs' % (time.time() - T0), flush=True)
    for name, mode, q in odd.clouds():
        MODELS.append(dict(n=name, l=0, mode=mode, q=[nquad, len(q['P'])], cm=dict(jet=WATER, wires=WIRE).get(name, FLY), b=[-1, -1, -1, 1, 1, 1])); nquad += len(q['P']); f = lambda x: x.reshape(-1, x.shape[-1]); QA.append(np.concatenate([q16(f(q['P']), 1000).view(np.uint16), (q8(q['a'].reshape(-1)).astype(np.uint16) | q8(q['e'].reshape(-1)).astype(np.uint16) << 8)[:, None]], 1)); QB.append(np.concatenate([octa(f(q['N'])), q8(q['ph'].reshape(-1))[:, None], q8(q['w'].reshape(-1))[:, None]], 1)); QC.append(q16(f(q['U']), 2048).view(np.uint16))
    raw = dict(va=(np.concatenate(VA), 8), vb=(np.concatenate(VB), 4), vc=(np.concatenate(VC), 4), ix=(np.concatenate(IX).reshape(-1, 1), 4), pm=(np.concatenate([np.concatenate(PM), np.zeros(-sum(map(len, PM)) % 4, np.uint8)]).reshape(-1, 4), 4), ca=(np.concatenate(CA), 8), cb=(np.concatenate(CB), 4), cc=(np.concatenate(CC), 4), qa=(np.concatenate(QA), 8), qb=(np.concatenate(QB), 4), qc=(np.concatenate(QC), 4))
    for k, (a, st) in raw.items(): assert a.itemsize * a.shape[1] == st, k; open(f'{RAW}/{k}.bin', 'wb').write(a.tobytes())
    names = list(leaves.CELL); meta = dict(streams={k: [len(a), st] for k, (a, st) in raw.items()}, vn=VN, pal=[[round(float(x), 4) for x in p] for p in PAL], cells=[list(leaves.place(n)) for n in names], species=SPECIES, imp=[imp[s] for s in SPECIES], models=MODELS); json.dump(meta, open(f'{RAW}/meta.json', 'w'), separators=(',', ':'))
    A = np.concatenate([A[:, :1024], A[:, 1024:]], 1); rgb = srgb(A[..., :3]); im = np.concatenate([rgb, A[..., 3:]], -1); Image.fromarray((np.clip(im, 0, 1) * 255 + .5).astype(np.uint8), 'RGBA').save(f'{OUT}/leaves.webp', quality=74, alpha_quality=80, method=6, exact=True); Image.fromarray((srgb(np.concatenate(LAYER)) * 255 + .5).astype(np.uint8)).save(f'{OUT}/surfaces.webp', quality=70, method=6)
    tris = sum(m.get('t', 0) + 2 * m.get('c', [0, 0])[1] for m in MODELS); print(f'{len(MODELS)} models, {len(PAL)} materials, {tris} triangles, {nsol} clusters, {sum(VN)} vertices, {ncard} cards; leaves {os.path.getsize(OUT + "/leaves.webp") // 1024} KB, surfaces {os.path.getsize(OUT + "/surfaces.webp") // 1024} KB, {time.time() - T0:.1f}s')
main()
