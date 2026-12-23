"""A small orthographic z-buffer: turns leaves into leaf clusters and whole trees into impostors."""
import numpy as np
from numba import njit

@njit(cache=True)
def raster(P, C, U, tx, tex, W, H):
    """P (n,3,3): x, y in pixels, z towards the eye. C (n,3,3): colour. tx (n): 1 = times texture at U (n,3,2, in texels), cut out where its alpha is below a half. Returns colour, coverage, depth."""
    img = np.zeros((H, W, 3), np.float32); cov = np.zeros((H, W), np.float32); zb = np.full((H, W), -1e30, np.float32); th, tw = tex.shape[0], tex.shape[1]
    for i in range(len(P)):
        x0, y0, x1, y1, x2, y2 = P[i, 0, 0], P[i, 0, 1], P[i, 1, 0], P[i, 1, 1], P[i, 2, 0], P[i, 2, 1]; d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if abs(d) < 1e-9: continue
        xa = max(int(np.floor(min(x0, x1, x2))), 0); xb = min(int(np.ceil(max(x0, x1, x2))), W - 1); ya = max(int(np.floor(min(y0, y1, y2))), 0); yb = min(int(np.ceil(max(y0, y1, y2))), H - 1)
        for y in range(ya, yb + 1):
            for x in range(xa, xb + 1):
                px, py = x + .5, y + .5; b = ((px - x0) * (y2 - y0) - (x2 - x0) * (py - y0)) / d; c = ((x1 - x0) * (py - y0) - (px - x0) * (y1 - y0)) / d; a = 1 - b - c
                if a < 0 or b < 0 or c < 0: continue
                z = a * P[i, 0, 2] + b * P[i, 1, 2] + c * P[i, 2, 2]
                if z <= zb[y, x]: continue
                r = a * C[i, 0, 0] + b * C[i, 1, 0] + c * C[i, 2, 0]; g = a * C[i, 0, 1] + b * C[i, 1, 1] + c * C[i, 2, 1]; bl = a * C[i, 0, 2] + b * C[i, 1, 2] + c * C[i, 2, 2]
                if tx[i]:
                    u = int(a * U[i, 0, 0] + b * U[i, 1, 0] + c * U[i, 2, 0]); v = int(a * U[i, 0, 1] + b * U[i, 1, 1] + c * U[i, 2, 1]); u = min(max(u, 0), tw - 1); v = min(max(v, 0), th - 1)
                    if tex[v, u, 3] < .5: continue
                    r *= tex[v, u, 0]; g *= tex[v, u, 1]; bl *= tex[v, u, 2]
                zb[y, x] = z; img[y, x, 0] = r; img[y, x, 1] = g; img[y, x, 2] = bl; cov[y, x] = 1
    return img, cov, zb
NOTEX = np.zeros((1, 1, 4), np.float32)
def draw(P, C, size, ss=4, U=None, tx=None, tex=NOTEX):
    """Supersampled; returns (size, size, 4) with colour of the covered part only, alpha = share covered. size: (w, h)."""
    W, H = size; n = len(P); img, cov, _ = raster((np.asarray(P, np.float32) * [ss, ss, 1]).astype(np.float32), np.asarray(C, np.float32), np.zeros((n, 3, 2), np.float32) if U is None else np.asarray(U, np.float32), np.zeros(n, np.uint8) if tx is None else np.asarray(tx, np.uint8), tex, W * ss, H * ss)
    c = cov.reshape(H, ss, W, ss).sum((1, 3)); rgb = (img * cov[..., None]).reshape(H, ss, W, ss, 3).sum((1, 3)) / np.maximum(c, 1)[..., None]; return np.concatenate([rgb, (c / ss / ss)[..., None]], -1)
def bleed(a, n=24):
    """Colour runs out under the transparent part, or the edges of leaves go dark in the smaller mip levels."""
    from scipy.ndimage import distance_transform_edt, gaussian_filter
    k = a[..., 3] > .02
    if not k.any(): return a
    i = distance_transform_edt(~k, return_distances=False, return_indices=True); near = a[i[0], i[1], :3]; w = k.astype(np.float32); m = np.stack([gaussian_filter(a[..., c] * w, 6) for c in range(3)], -1) / np.maximum(gaussian_filter(w, 6), 1e-4)[..., None]; soft = gaussian_filter(w, 6) > .003
    out = a.copy(); out[~k, :3] = near[~k]; out[(~k) & soft, :3] = m[(~k) & soft]; return out
def srgb(x): x = np.clip(x, 0, 1); return np.where(x <= .0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - .055)
def unsrgb(x): return np.where(x <= .04045, x / 12.92, ((x + .055) / 1.055) ** 2.4)
