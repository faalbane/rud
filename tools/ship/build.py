"""python tools/ship/build.py   Models the ship and its three pieces, bakes how open every corner lies, writes welded arrays into $OUT (then paint.py and pack.mjs)."""
import os, sys, json, time
sys.dont_write_bytecode = True; HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.environ.get('OUT', os.path.join(HERE, '..', '..', 'shots', '.ship')); os.makedirs(OUT, exist_ok=True); sys.path.insert(0, HERE)
from kit import *
import ship
t0 = time.time(); say = lambda *a: print(f'{time.time() - t0:5.1f}s', *a, flush=True); quick = '--quick' in sys.argv

def finish(name, a, mode_open):
    P, N, C, S, U, I = a; ok = np.linalg.norm(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]), axis=1) > 1e-8; P, N, C, S, U, I = (x[ok] for x in (P, N, C, S, U, I)); n = len(P) * 3
    # openness: one sample per distinct corner, pulled a little into its triangle so that touching parts do not blot
    c = P.mean(1, keepdims=True); d = c - P; Q = (P + d * np.minimum(.18, .05 / np.maximum(np.linalg.norm(d, axis=2, keepdims=True), 1e-6))).reshape(n, 3); key = np.concatenate([np.round(P.reshape(n, 3) * 500), np.round(N.reshape(n, 3) * 16)], 1).astype(np.int64); _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1)
    skip = (S.reshape(n, 4)[first, 2] > .9) & mode_open; o = np.ones(len(first)); w = np.nonzero(~skip)[0]; o[w] = 1 if quick else openness(tree(P), Q[first[w]], N.reshape(n, 3)[first[w]], .9, 20); O = o[inv]
    q = lambda x: np.clip(np.round(x * 255), 0, 255).astype(np.uint8); V_ = np.concatenate([P.reshape(n, 3), N.reshape(n, 3), U.reshape(n, 2)], 1).astype('<f4'); B = np.concatenate([q(np.sqrt(np.clip(C.reshape(n, 3), 0, 1))), q(O[:, None]), q(S.reshape(n, 4)), np.round(I.reshape(n, 1)).astype(np.uint8)], 1)
    key = np.concatenate([np.round(P.reshape(n, 3) * 2000), np.round(N.reshape(n, 3) * 100), np.round(U.reshape(n, 2) * 8000), B], 1).astype(np.int64); _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    with open(f'{OUT}/{name}.bin', 'wb') as f: f.write(V_[first].tobytes()); f.write(B[first].tobytes()); f.write(inv.reshape(-1).astype('<u4').tobytes())
    json.dump(dict(key=name, v=len(first), i=n), open(f'{OUT}/{name}.json', 'w')); say(name, n // 3, 'triangles', len(first), 'vertices')

b = ship.body(); np.savez(f'{OUT}/body.npz', P=b[0], N=b[1], S=b[3]); say('modelled'); finish('body', b, True)
d = ship.body(dense=True); say('dense')
for k, n in enumerate(('nose', 'tank', 'engine')): finish(n, ship.piece(k, d), False)
