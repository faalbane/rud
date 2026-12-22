"""Tileable noise primitives shared by the space bakes (numba)."""
import numpy as np
from numba import njit, prange

@njit(cache=True, inline='always')
def h2(ix, iy, s):
    n = (ix * 374761393 + iy * 668265263 + s * 1274126177) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1103515245) & 0xFFFFFFFF
    n = ((n ^ (n >> 16)) * 1911520717) & 0xFFFFFFFF
    return n ^ (n >> 14)

@njit(cache=True, inline='always')
def gn(x, y, px, py, s):
    """Gradient noise, period (px,py) lattice units, ~[-1,1]."""
    fx0 = np.floor(x); fy0 = np.floor(y); ix = int(fx0); iy = int(fy0); fx = x - fx0; fy = y - fy0
    u = fx * fx * fx * (fx * (fx * 6 - 15) + 10); v = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    r = 0.0
    for j in range(2):
        for i in range(2):
            a = (h2((ix + i) % px, (iy + j) % py, s) & 0xFFFF) * (6.283185307 / 65536.0)
            g = np.cos(a) * (fx - i) + np.sin(a) * (fy - j)
            r += g * (u if i else 1 - u) * (v if j else 1 - v)
    return r * 1.5

@njit(cache=True, inline='always')
def fbm(x, y, per, octv, s, gain=0.5):
    a = 1.0; r = 0.0; n = 0.0; p = per
    for o in range(octv):
        r += a * gn(x, y, p, p, s + o * 17); n += a; a *= gain; x *= 2; y *= 2; p *= 2
    return r / n

@njit(cache=True, inline='always')
def ridged(x, y, per, octv, s, gain=0.5):
    a = 1.0; r = 0.0; n = 0.0; p = per
    for o in range(octv):
        r += a * (1 - abs(gn(x, y, p, p, s + o * 13)) * 2); n += a; a *= gain; x *= 2; y *= 2; p *= 2
    return r / n

@njit(cache=True, inline='always')
def worley(x, y, per, s):
    """F1, F2 distances and id of the nearest feature point."""
    ix = int(np.floor(x)); iy = int(np.floor(y)); d1 = 9.0; d2 = 9.0; cid = 0
    for j in range(-1, 2):
        for i in range(-1, 2):
            h = h2((ix + i) % per, (iy + j) % per, s)
            px = ix + i + (h & 0xFFF) / 4096.0; py = iy + j + ((h >> 12) & 0xFFF) / 4096.0
            d = np.sqrt((px - x) ** 2 + (py - y) ** 2)
            if d < d1: d2 = d1; d1 = d; cid = h
            elif d < d2: d2 = d
    return d1, d2, cid

def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
