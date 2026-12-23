"""Builds the fleet and writes one raw file per type for pack.mjs: python export.py out_dir [type ...]"""
import sys, os, json, time, numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'models'))
from form import *; from mats import *; import mats
from ao import _bake, _build

def weld(q, ao=None):
    """Triangles -> indexed vertices. Materials, parts and creases keep their own vertices."""
    n = len(q); N = unit(q.N.reshape(-1, 3)); P = q.P.reshape(-1, 3); m = np.repeat(q.m, 3); p = np.repeat(q.p, 3); U = q.uv.reshape(-1, 2); e = q.e.reshape(-1)
    K = np.concatenate([np.round(P * 10000), np.round(N * 300), np.round(U * 4000), np.round(e[:, None] * 500), m[:, None], p[:, None]], 1).astype(np.int32); K = np.ascontiguousarray(K).view([('', np.int32)] * K.shape[1]).ravel(); _, i, inv = np.unique(K, return_index=True, return_inverse=True); return dict(P=P[i], N=N[i], U=U[i], e=e[i], m=m[i], p=p[i], I=inv.reshape(-1).astype(np.uint32))
def occlusion(v, occ, tmax=1.1, rays=48):
    """Share of the sky each vertex sees; the ground counts as half open."""
    i = np.arange(rays) + .5; ph = i * 2.399963; r2 = i / rays; pal = np.stack([np.cos(ph) * np.sqrt(r2), np.sin(ph) * np.sqrt(r2), np.sqrt(1 - r2)], 1); T = v['I'].reshape(-1, 3); c = np.zeros_like(v['P']); k = np.zeros(len(c))
    mid = v['P'][T].mean(1)
    for j in range(3): np.add.at(c, T[:, j], mid); np.add.at(k, T[:, j], 1)
    d = c / np.maximum(k, 1)[:, None] - v['P']; l = np.linalg.norm(d, axis=1, keepdims=True); S = v['P'] + d * np.minimum(.25, .012 / np.maximum(l, 1e-6)) + v['N'] * .008; o, w = _bake(occ, S, v['N'], pal, *_build(occ), tmax, True); return np.where(w > 0, o, .12)
def calm(q):
    """For the middle distance: shut lines and hairline details become what surrounds them, small stuff inside goes."""
    m = q.m.copy(); lac = np.isin(m, (PAINT, WHITE, BLACKP, SCHOOL, CREAM, PINKP)); base = np.bincount(m[lac], minlength=64).argmax() if lac.any() else PAINT; m[m == GAP] = base; r = Soup(q.P, q.N, m, q.p, q.uv, q.e); return r
def export(k, out, budget=None):
    B = dict(near=[2900, 3300, 780], mid=[680, 420, 132], far=[120, 0, 36]); B.update(budget or {}); occ = k.soup(); solid = lambda q: q.only(~np.isin(q.m, (GLASS, PRIVACY, LENS, AIRBAG))); occ = solid(occ).P.astype(np.float64); L = []; blob = []; off = 0
    def put(name, q, at=None, own=None, i=0, l=(0, 1, 2)):
        nonlocal off
        v = weld(q); clear = np.isin(v['m'], (GLASS, PRIVACY, LENS, AIRBAG)); a = np.ones(len(v['P'])); a[~clear] = occlusion(v, occ if own is None else own)[~clear]; v['a'] = a; n = len(v['P']); parts = [v['P'].astype('f4'), v['N'].astype('f4'), v['U'].astype('f4'), v['e'].astype('f4'), v['a'].astype('f4'), v['m'].astype('u1'), v['p'].astype('u1'), v['I'].astype('u4')]; o = {}
        for key, x in zip('PNUeampI', parts): b = x.tobytes(); b += b'\0' * (-len(b) % 4); o[key] = [off, x.size]; off += len(b); blob.append(b)
        L.append(dict(kind=name, n=n, tris=len(v['I']) // 3, at=at, budget=[B[n][i] if j in l else 0 for j, n in enumerate(('near', 'mid', 'far'))], full=name == 'half' and l == (2,), o=o))
    if k.half: put('half', join(k.half), i=0, l=(0,)); put('half', calm(join(k.half)), i=0, l=(1,))
    if k.whole: put('whole', join(k.whole), i=1, l=(0,)); put('whole', calm(join(k.whole)), i=1, l=(1, 2))
    for w, at in k.wheels: put('wheel', w, at=[[round(float(x), 4), round(float(y), 4), round(float(z), 4), int(bool(s))] for x, y, z, s in at], own=solid(w).P.astype(np.float64), i=2, l=(0, 1) if k.far is not None else (0, 1, 2))
    if k.far is not None: put('half', k.far, i=0, l=(2,))
    open(f'{out}/{k.name}.bin', 'wb').write(b''.join(blob)); json.dump(dict(name=k.name, info=dict(k.info, cells=k.cells), chunks=L), open(f'{out}/{k.name}.json', 'w'))
if __name__ == '__main__':
    from fleet import FLEET, make; out = sys.argv[1]; os.makedirs(out, exist_ok=True)
    json.dump([[t[0], [float(x) for x in t[1]], *t[2:]] for t in mats.T], open(f'{out}/../mats.json', 'w')); names = sys.argv[2:] or list(FLEET)
    for n in names: t = time.time(); k = make(n); t1 = time.time(); export(k, out, getattr(k, 'budget', None)); print(n, sum(len(q) for q in k.half), sum(len(q) for q in k.whole), [len(w) for w, _ in k.wheels], f'build {t1 - t:.1f} s, light {time.time() - t1:.1f} s', flush=True)
