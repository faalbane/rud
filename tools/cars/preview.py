"""A quick look at a model without the game: z-buffer, sun with shadow, sky, clear coat. preview(soup, 'x.png', views=[...])."""
import math, numpy as np
from numba import njit, prange
from PIL import Image
import mats
from form import unit, A

@njit(cache=True)
def _raster(S, W, H, zb, idx, bc):
    for t in range(len(S)):
        x0, y0, w0 = S[t, 0]; x1, y1, w1 = S[t, 1]; x2, y2, w2 = S[t, 2]
        if w0 < 1e-3 or w1 < 1e-3 or w2 < 1e-3: continue
        a = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if abs(a) < 1e-9: continue
        for y in range(max(0, int(min(y0, y1, y2))), min(H - 1, int(max(y0, y1, y2)) + 1) + 1):
            for x in range(max(0, int(min(x0, x1, x2))), min(W - 1, int(max(x0, x1, x2)) + 1) + 1):
                px, py = x + .5, y + .5; b1 = ((px - x0) * (y2 - y0) - (x2 - x0) * (py - y0)) / a; b2 = ((x1 - x0) * (py - y0) - (px - x0) * (y1 - y0)) / a; b0 = 1 - b1 - b2
                if b0 < -1e-6 or b1 < -1e-6 or b2 < -1e-6: continue
                iw = b0 / w0 + b1 / w1 + b2 / w2; w = 1 / iw
                if w < zb[y, x]: zb[y, x] = w; idx[y, x] = t; bc[y, x, 0] = b0 / w0 * w; bc[y, x, 1] = b1 / w1 * w; bc[y, x, 2] = b2 / w2 * w
def raster(P, M, W, H):
    q = np.concatenate([P.reshape(-1, 3), np.ones((len(P) * 3, 1))], 1) @ M.T; w = q[:, 3]; iw = 1 / np.where(np.abs(w) < 1e-9, 1e-9, w); S = np.stack([(q[:, 0] * iw * .5 + .5) * W, (.5 - q[:, 1] * iw * .5) * H, w], 1).reshape(-1, 3, 3)
    zb = np.full((H, W), 1e9); idx = np.full((H, W), -1, np.int32); bc = np.zeros((H, W, 3)); _raster(S, W, H, zb, idx, bc); return zb, idx, bc
def look(eye, at, fov, asp):
    f = unit(A(at, float) - A(eye, float)); s = unit(np.cross(f, [0, 1, 0])); u = np.cross(s, f); R = np.eye(4); R[0, :3], R[1, :3], R[2, :3] = s, u, -f; R[:3, 3] = -R[:3, :3] @ A(eye, float); k = 1 / math.tan(math.radians(fov) / 2); n, r = .1, 200.
    return A([[k / asp, 0, 0, 0], [0, k, 0, 0], [0, 0, (r + n) / (n - r), 2 * r * n / (n - r)], [0, 0, -1, 0]]) @ R
EL, AZ = math.radians(34), math.radians(118); SUN = A([math.sin(AZ) * math.cos(EL), math.sin(EL), -math.cos(AZ) * math.cos(EL)]); SUNC = A([5.0, 4.1, 3.0])
def sky(d):
    h = np.clip(d[..., 1], 0, 1)[..., None]; s = np.clip(d @ SUN, 0, 1)[..., None]; c = A([.60, .66, .74]) + (A([.11, .22, .47]) - A([.60, .66, .74])) * (1 - np.exp(-h * 5)) + A([1., .75, .45]) * (s ** 8 * .12 + s ** 64 * .5)
    a = np.arctan2(d[..., 0], d[..., 2]); el = .10 + .12 * (np.sin(a * 5) > .2) + .10 * (np.sin(a * 11 + 1) > .4) + .05 * np.sin(a * 3); b = 1 / (1 + np.exp(-(el - d[..., 1]) * 60)) # a row of houses along the horizon
    c = c * (1 - b[..., None]) + b[..., None] * (A([.20, .18, .16]) * (1 + .5 * np.sin(a * 5))[..., None]); g = 1 / (1 + np.exp(d[..., 1] * 60)); return c * (1 - g[..., None]) + g[..., None] * A([.17, .155, .14])
def shade(P, N, V, m, ao, lit, paint):
    M = mats.T; alb = A([t[1] for t in M], float)[m]; rough = A([t[2] for t in M])[m][..., None]; metal = A([t[3] for t in M])[m][..., None]; coat = A([t[4] for t in M])[m][..., None]; kind = A([t[5] for t in M])[m]
    alb = np.where((kind == mats.PAINTED)[..., None], paint, alb); alb = np.where((kind == mats.SKIN)[..., None], .6, alb)
    N = np.where((N * V).sum(-1, keepdims=True) < 0, -N, N); nl = np.clip(N @ SUN, 0, 1)[..., None]; nv = np.clip((N * V).sum(-1, keepdims=True), 1e-3, 1); H = unit(V + SUN); nh = np.clip((N * H).sum(-1, keepdims=True), 0, 1)
    up = N[..., 1:2] * .5 + .5; amb = A([.62, .78, 1.05]) * up + A([.34, .28, .22]) * (1 - up); lit = lit[..., None]; R = 2 * nv * N - V; a2 = np.maximum(rough ** 4, 1e-5); D = a2 / (np.pi * (nh * nh * (a2 - 1) + 1) ** 2)
    f0 = .04 * (1 - metal) + alb * metal; env = sky(R) * (1 - rough * .75) + (amb / np.pi) * rough * .75; fr = f0 + (1 - f0) * (1 - nv) ** 5 * (1 - rough)
    c = alb * (1 - metal) / np.pi * (SUNC * nl * lit + amb * ao) + SUNC * nl * lit * np.minimum(D, 40) * f0 * .25 + env * fr * ao
    F = (.04 + .96 * (1 - nv) ** 5) * coat; cd = .0081 ** 2 / (np.pi * (nh * nh * (.0081 ** 2 - 1) + 1) ** 2); c = c * (1 - F) + sky(R) * F * ao + SUNC * nl * lit * np.minimum(cd, 300) * .05 * coat; return c, np.where(kind[..., None] == mats.GLASSY, sky(R) * (.04 + .96 * (1 - nv) ** 5) + SUNC * nl * lit * np.minimum(cd, 300) * .05, c)
def preview(s, out, views=None, paint=(.045, .09, .20), size=(960, 540), fov=30, ao=None, ss=2, cols=None, only=None):
    """views: (azimuth from the nose in degrees, height angle, distance, look-at height, look-at z)."""
    views = views or [(35, 12, 11, .7, 0)]; W, H = size[0] * ss, size[1] * ss; pics = []; kind = A([t[5] for t in mats.T])[s.m]; glass = (kind == mats.GLASSY) | (kind == mats.LENSY); gx = np.linspace(-30, 30, 41); G = np.concatenate([[[(a, 0, c), (a, 0, c + 1.5), (a + 1.5, 0, c + 1.5)], [(a, 0, c), (a + 1.5, 0, c + 1.5), (a + 1.5, 0, c)]] for a in gx[:-1] for c in gx[:-1]]).astype(float)
    O = s.only(~glass & (kind != mats.BAG)); P = np.concatenate([O.P, G]); N = np.concatenate([O.N, np.tile([0, 1., 0], (len(G), 3, 1))]); m = np.concatenate([O.m, [mats.ID['CONCRETE']] * len(G)]); aov = np.ones(P.shape[:2]) if ao is None else np.concatenate([ao[~glass & (kind != mats.BAG)], np.ones((len(G), 3))]); L = look(SUN * 60, (0, 0, 0), 14, 1.); SZ = 1536; sz = raster(O.P, L, SZ, SZ)[0]; Q = s.only(glass)
    for az, el, dist, ly, lz in views:
        a, e = math.radians(az), math.radians(el); at = A([0, ly, lz]); eye = at + dist * A([math.sin(a) * math.cos(e), math.sin(e), -math.cos(a) * math.cos(e)]); M = look(eye, at, fov, W / H)
        def gb(P, N, zlim=None):
            z, i, b = raster(P, M, W, H); ok = i >= 0; p = np.einsum('hwk,hwkc->hwc', b, P[i]); n = unit(np.einsum('hwk,hwkc->hwc', b, N[i])); return z, i, ok, b, p, n
        z, i, ok, b, p, n = gb(P, N); d = unit(p - eye); far = sky(d)
        q = np.concatenate([p + n * .012, np.ones((*p.shape[:2], 1))], -1) @ L.T; u = ((q[..., 0] / q[..., 3]) * .5 + .5) * SZ; v = (.5 - (q[..., 1] / q[..., 3]) * .5) * SZ; lit = 0
        for ox, oy in ((-.7, -.7), (.7, -.7), (-.7, .7), (.7, .7)): iu, iv = np.clip(u + ox, 0, SZ - 1).astype(int), np.clip(v + oy, 0, SZ - 1).astype(int); lit = lit + (sz[iv, iu] > q[..., 3] - .04) * .25
        amb = np.einsum('hwk,hwk->hw', b, aov[i])[..., None]; ground = i >= len(O.P); c, _ = shade(p, n, -d, m[i], amb, lit, A(paint)); c = np.where(ground[..., None], c * .23, c); c = np.where(ok[..., None], c, far)
        if len(Q):
            zg, ig, okg, bg, pg, ng = gb(Q.P, Q.N); vis = okg & (zg < z); dg = unit(pg - eye); _, g = shade(pg, ng, -dg, Q.m[ig], np.ones((H, W, 1)), np.ones((H, W)), A(paint)); tint = np.where((Q.m[ig] == mats.ID['PRIVACY'])[..., None], .16, np.where((Q.m[ig] == mats.ID['LENS'])[..., None], .9, .62)); c = np.where(vis[..., None], c * tint + g, c)
        x = c * .95; x = (x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14); x = np.clip(x, 0, 1) ** (1 / 2.2); x = x.reshape(size[1], ss, size[0], ss, 3).mean((1, 3)); pics.append((x * 255).astype(np.uint8))
    k = cols or (1 if len(pics) == 1 else 2); rows = [np.concatenate(pics[j:j + k] + [np.zeros_like(pics[0])] * (k - len(pics[j:j + k])), 1) for j in range(0, len(pics), k)]; Image.fromarray(np.concatenate(rows, 0)).save(out)
