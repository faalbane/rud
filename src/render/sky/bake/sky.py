"""Clouds, made from nothing: writes ../sky.webp, one grey picture with three things in it.
  rows 0-511     cumulus: 32 floors of 128 x 128, eight in a row. A tile of 6144 m that repeats; not density but distance: 0.5 = skin of the cloud, 1.0 = 160 m inside.
  rows 512-1023  left 512 x 512: cirrus, a tile that repeats; right: 32 floors of 32 x 32 of fine billows, eight in a row, repeating.
Run: python3 sky.py (numpy, scipy, Pillow). Own work, CC0."""
import sys, os, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
rng = np.random.default_rng(11)
N, F, SIZE, TALL = 128, 32, 6144.0, 600.0

# Cumulus: heaps of balls on a flat floor, big ones in the middle, small ones around and on top. The floor is where the rising air reaches its dew point, the same height for all.
g = (np.arange(N) + 0.5) / N * SIZE; y = (np.arange(F) + 0.5) / F * TALL
sd = np.full((F, N, N), 1e4, np.float32); centres = []
def gap(x, z, r): return min([np.hypot((x - a + SIZE / 2) % SIZE - SIZE / 2, (z - b + SIZE / 2) % SIZE - SIZE / 2) / (r + c) for a, b, c in centres] or [9])
def noise(n, power, stretch=(1, 1), low=1.5):
    f = np.fft.fftfreq(n)[:, None] * n * stretch[1], np.fft.fftfreq(n)[None, :] * n * stretch[0]; a = np.sqrt(f[0] ** 2 + f[1] ** 2); a[0, 0] = 1; s = np.fft.ifft2(np.exp(2j * np.pi * rng.uniform(0, 1, (n, n))) * a ** -power * (a > low)).real; return (s - s.mean()) / s.std()
# They come in flocks with clear air in between; within a flock they grow into each other.
flock = noise(64, 2.6, low=1.2)
sizes = np.concatenate([rng.uniform(430, 600, 5), rng.uniform(260, 420, 17), rng.uniform(90, 230, 60)])
for R in sizes:
    for _ in range(4000):
        x, z = rng.uniform(0, SIZE, 2); q = gap(x, z, R)
        if flock[int(z / SIZE * 64), int(x / SIZE * 64)] > (0.35 if R > 240 else 0.0) + rng.uniform(-0.3, 0.3) and (q > 0.9 or 0.5 < q < 0.68): break
    else: continue
    centres.append((x, z, R)); tall = min(R * rng.uniform(0.75, 1.15), 470.0); stretch, turn = rng.uniform(0.6, 0.95), rng.uniform(0, np.pi); ca, sa = np.cos(turn), np.sin(turn)
    balls = []
    for k in range(int(26 + R / 5)):
        a, q = rng.uniform(0, 2 * np.pi), np.sqrt(rng.uniform(0, 1)) * 0.86; u, v = np.cos(a) * q, np.sin(a) * q * stretch; dome = (1 - q ** 1.7); r = R * rng.uniform(0.13, 0.3) * (0.55 + 0.6 * dome)
        h = rng.uniform(0.0, 1.0) ** 0.8 * dome * tall * (1 + 0.25 * np.sin(3 * a + x)); balls.append((x + (u * ca - v * sa) * R, z + (u * sa + v * ca) * R, 45 + h * 0.86, r))
    for bx, bz, by, r in balls:
        dx = (g - bx + SIZE / 2) % SIZE - SIZE / 2; dz = (g - bz + SIZE / 2) % SIZE - SIZE / 2; ix, iz = np.where(np.abs(dx) < r + 200)[0], np.where(np.abs(dz) < r + 200)[0]
        d = np.sqrt(dx[ix][None, None, :] ** 2 + dz[iz][None, :, None] ** 2 + ((y - by)[:, None, None] * 1.05) ** 2) - r; s = sd[np.ix_(range(F), iz, ix)]; k = 38.0; m = np.clip(0.5 + 0.5 * (s - d) / k, 0, 1); sd[np.ix_(range(F), iz, ix)] = s * (1 - m) + d * m - k * m * (1 - m)
floor = (26 - y)[:, None, None] * 1.0; sd = np.maximum(sd, floor)
print('clouds', len(centres), 'cover', float((sd.min(0) < 0).mean()), 'deepest', float(-sd.min()))
shape = np.clip(0.5 - sd / 320.0, 0, 1)

# Fine billows: distance to the nearest of some random points, turned over, three sizes.
def worley(n, cells):
    p = rng.uniform(0, 1, (cells, cells, cells, 3)); c = (np.arange(n) + 0.5) / n * cells; Z, Y, X = np.meshgrid(c, c, c, indexing='ij'); i = np.stack([Z, Y, X], -1); b = np.floor(i).astype(int); best = np.full((n, n, n), 9.0)
    for o in np.ndindex(3, 3, 3): q = b + np.array(o) - 1; f = p[q[..., 0] % cells, q[..., 1] % cells, q[..., 2] % cells] + q; best = np.minimum(best, np.linalg.norm(f - i, axis=-1))
    return np.clip(1 - best, 0, 1)
fine = worley(32, 4) * 0.58 + worley(32, 8) * 0.28 + worley(32, 13) * 0.14; fine = (fine - fine.min()) / (fine.max() - fine.min())

# Cirrus: noise drawn out into hooks and threads by a wind that is itself noise.
n = 512; J, I = np.meshgrid(np.arange(n), np.arange(n), indexing='ij'); big, wx, wz = noise(n, 2.2), noise(n, 2.6), noise(n, 2.6); thread = noise(n, 1.35, (0.16, 1.0)); q = [(J + wz * 26) % n, (I + wx * 40) % n]
c = map_coordinates(thread, q, order=1, mode='wrap') * 0.5 + map_coordinates(noise(n, 1.7, (0.4, 1.0)), q, order=1, mode='wrap') * 0.45; c = np.clip((c + big * 0.95 - 0.35) / 2.6, 0, 1) ** 1.25

out = np.zeros((1024, 1024), np.uint8)
for k in range(F): out[(k // 8) * N:(k // 8 + 1) * N, (k % 8) * N:(k % 8 + 1) * N] = np.round(shape[k] * 255)
out[512:, :512] = np.round(gaussian_filter(c, 0.6, mode='wrap') * 255)
for k in range(32): out[512 + (k // 8) * 32:512 + (k // 8 + 1) * 32, 512 + (k % 8) * 32:512 + (k % 8 + 1) * 32] = np.round(fine[k] * 255)
path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'sky.webp'); Image.fromarray(out).convert('RGB').save(path, quality=84, method=6); print(os.path.getsize(path) // 1024, 'KB')
if len(sys.argv) > 1: Image.fromarray(out).save(sys.argv[1])
