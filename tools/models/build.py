"""python tools/models/build.py [name...]   Builds models into shots/.models-build/*.bin (then run pack.mjs)."""
import os, sys, json, time
sys.dont_write_bytecode = True; ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..')); OUT = os.path.join(ROOT, 'shots', '.models-build')
os.makedirs(OUT, exist_ok=True); os.environ.setdefault('NUMBA_CACHE_DIR', os.path.join(OUT, 'numba')); sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, numpy as np
import kit
MODS = [m for m in ('cars', 'trucks', 'props', 'space', 'orbital', 'rocket', 'rubble') if os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)), m + '.py'))]
REG = {}
for m in MODS: REG.update(importlib.import_module(m).MODELS)

def run(name):
    fn, opt = REG[name]; pack, lods, budget, ao = opt['pack'], opt.get('lods', (0,)), opt.get('budget'), opt.get('ao', {})
    for l in lods:
        t = time.time(); kit.set_lod(l); kit.random.seed(hash_(name)); r = fn(); r = r if isinstance(r, dict) else {'': r}
        for sub, model in r.items():
            d = model.finish(**ao); key = name + (':' + sub if sub else '') + (f'@{l}' if len(lods) > 1 else '')
            fnm = key.replace(':', '__'); V, I = d['P'], d['I']
            with open(os.path.join(OUT, fnm + '.bin'), 'wb') as f:
                f.write(V.astype('<f4').tobytes()); f.write(d['N'].astype('<f4').tobytes()); f.write(d['C'].tobytes()); f.write(d['S'].tobytes()); f.write(I.astype('<u4').tobytes()); f.write(d['K'].tobytes())
            json.dump(dict(key=key, pack=pack, v=len(V), i=len(I), budget=budget if l else None, cap=opt.get('caps', {}).get(sub, opt.get('cap')), lockglass=opt.get('lockglass', False), fine=opt.get('fine', False), meta=getattr(model, 'meta', None)), open(os.path.join(OUT, fnm + '.json'), 'w'))
            print(f'{key:24s} {len(I) // 3:6d} tris {len(V):6d} verts  size {np.round(V.max(0) - V.min(0), 2)}  min {np.round(V.min(0), 2)}  {time.time() - t:.1f}s', flush=True)
def hash_(s):
    h = 7
    for ch in s: h = (h * 31 + ord(ch)) & 0xffffff
    return h
if __name__ == '__main__':
    want = sys.argv[1:] or list(REG)
    for w in want:
        for n in [n for n in REG if n == w or (w.endswith('*') and n.startswith(w[:-1]))]: run(n)
