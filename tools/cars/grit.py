"""grit.webp: a tileable square metre of trouble. Red: dirt and clouds. Green: chips, scratches and cracks, as a threshold. Blue: creases of beaten sheet metal, as a height. Own work."""
import sys, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
N = 512; R = np.random.default_rng(7); wrap = dict(mode='wrap')
def norm(a): a = a - np.percentile(a, 1); return np.clip(a / np.percentile(a, 99), 0, 1)
def cloud(s, oct_=5): return sum(gaussian_filter(R.standard_normal((N, N)), s / 2 ** o, **wrap) * (s / 2 ** o) * .62 ** o for o in range(oct_))
def cells(n, k=2): # distance to the border between cells
    p = R.random((n, 2)) * N; y, x = np.mgrid[0:N, 0:N]; d = np.full((3, N, N), 1e9)
    for a, b in p: dx = np.abs(x - a); dy = np.abs(y - b); q = np.hypot(np.minimum(dx, N - dx), np.minimum(dy, N - dy)); m = np.stack([*d, q]); m.sort(0); d = m[:3]
    return d
dirt = norm(cloud(48) + .35 * cloud(6, 3))
s = np.zeros((N, N))
for _ in range(420): # scratches run mostly one way
    a = R.normal(0, .5) + (np.pi / 2 if R.random() < .15 else 0); l = R.exponential(60) + 8; x, y = R.random(2) * N; t = np.arange(0, l, .5); w = R.random() ** 2; yy = (y + np.sin(a) * t + np.cumsum(R.normal(0, .06, len(t)))) % N; xx = (x + np.cos(a) * t) % N; np.maximum.at(s, (yy.astype(int), xx.astype(int)), w * np.sin(np.pi * np.minimum(1, t / l * 1.05)))
d = cells(260); web = np.exp(-(d[1] - d[0]) / 1.6); chips = norm(gaussian_filter(R.standard_normal((N, N)), 2.2, **wrap)) ** 3; scratch = np.clip(.42 * norm(cloud(26, 4)) + .55 * gaussian_filter(s, .6, **wrap) + .30 * chips + .28 * web, 0, 1)
c1 = cells(46); c2 = cells(150); h = norm(np.minimum(c1[1] - c1[0], 26) + .4 * np.minimum(c2[1] - c2[0], 12) + 18 * norm(cloud(40, 3))); h = gaussian_filter(h, 1.1, **wrap)
Image.fromarray((np.stack([dirt, scratch, h], -1) * 255).astype(np.uint8)).save(sys.argv[1], quality=82, method=6)
