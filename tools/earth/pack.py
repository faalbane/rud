"""Maps of the Earth for src/render/space3: from the raw global maps (NASA Blue Marble and Black Marble, NOAA ETOPO1, USGS GMTED2010, Natural Earth) to what the game downloads.
Run: python pack.py <folder with raw/ and assets/ as made by the scripts of the earth research> <out folder>
Licences: NASA, NOAA and USGS material is free to use with credit; the ground tiles are cut from ESA WorldCover 2021, CC BY 4.0, credit required (see src/render/space3/CREDITS.txt)."""
import os, sys
import numpy as np, cv2
from PIL import Image
Image.MAX_IMAGE_PIXELS = None; cv2.setNumThreads(2)
E, O = sys.argv[1].rstrip('/') + '/', sys.argv[2].rstrip('/') + '/'; only = set(sys.argv[3:]); os.makedirs(O, exist_ok=True)

def save(name, im, q, **k):
    Image.fromarray(im).save(O + name, 'WEBP', quality=q, method=6, **k); print(f'{name:18s}{im.shape[1]:6d} x {im.shape[0]:<6d}{os.path.getsize(O + name):9,d}')
def half(a): return cv2.resize(a, (a.shape[1] // 2, a.shape[0] // 2), interpolation=cv2.INTER_AREA)
def lin(a): a = a.astype(np.float32) / 255; return np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4).astype(np.float32)
def srgb(x): x = np.clip(x, 0, 1); return (np.where(x <= .0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-9), 1 / 2.4) - .055) * 255 + .5).astype(np.uint8)
want = lambda n: not only or n in only

if want('day'):
    # Land colour carried on into the sea (push-pull), so that the shoreline of the distance map never shows a dark or pale rim. The sea has no colour of its own here: the shader makes it from depth.
    day = lin(np.asarray(Image.open(E + 'raw/day_8192.png').convert('RGB'))); coast = np.asarray(Image.open(E + 'raw/coast_8192.png').convert('L')).astype(np.float32); w = np.clip((coast - 134) / 10, 0, 1)
    a, m = day * w[..., None], w
    for name, q in (('day-4k.webp', 78), ('day-2k.webp', 74)):
        a, m = half(a), half(m); pa, pm = [a], [m]
        while pa[-1].shape[0] > 4: pa.append(half(pa[-1])); pm.append(half(pm[-1]))
        c = pa[-1] / np.maximum(pm[-1], 1e-4)[..., None]
        for x, y in zip(pa[-2::-1], pm[-2::-1]):
            up = cv2.resize(c, (x.shape[1], x.shape[0]), interpolation=cv2.INTER_LINEAR); k = np.clip(y * 1.5, 0, 1)[..., None]; c = x / np.maximum(y, 1e-4)[..., None] * k + up * (1 - k)
        save(name, srgb(c), q)
if want('coast'): save('coast-4k.webp', np.asarray(Image.open(E + 'raw/coast_4096.png').convert('L')), 72)
if want('maps'):
    # Four grey maps in one column: normal towards east, towards north, city lights, depth of the sea (sqrt, 0 to 8000 m)
    h = np.load(E + 'raw/height8k.npy', mmap_mode='r'); d = np.sqrt(np.clip(-half(np.ascontiguousarray(h).astype(np.float32)), 0, 8000) / 8000); d4 = np.round(255 * d).astype(np.uint8)
    g = [np.asarray(Image.open(E + f'raw/{n}_4096.png').convert('L')) for n in ('nx', 'ny', 'night')] + [d4]
    save('maps-2k.webp', np.vstack([half(x) for x in g]), 44) # first load, 700 KB for all of it
    for n, x, q in zip(('nx', 'ny', 'night'), g, (70, 70, 72)): save(f'{n}-4k.webp', x, q)
if want('cloud'):
    c = np.asarray(Image.open(E + 'raw/cloud_8192.png').convert('L')).astype(np.float32); print('cloud percentiles', np.percentile(c[::7, ::7], [5, 25, 50, 75, 95]))
    c = np.clip((c - 14) / (250 - 14), 0, 1) * 255; c = half(c); save('cloud-4k.webp', c.round().astype(np.uint8), 60); save('cloud-2k.webp', half(c).round().astype(np.uint8), 34)
if want('home'): # what the home screen looks at (src/render/space3/home.ts): Gibraltar and around, four times as sharp as the map of the world; the shore as a distance, 16 steps per pixel
    W, S, X, N = -13, 28, 11, 45; Y0, Y1, X0, X1 = [int(round(v)) for v in ((.5 - N / 180) * 8192, (.5 - S / 180) * 8192, (W / 360 + .5) * 16384, (X / 360 + .5) * 16384)]; pad = 256
    a = lin(np.asarray(Image.open(E + 'raw/day_16384.png').convert('RGB').crop((X0 - pad, Y0 - pad, X1 + pad, Y1 + pad)))); d = np.asarray(np.load(E + 'raw/sdf16.npy', mmap_mode='r')[Y0 - pad:Y1 + pad, X0 - pad:X1 + pad], np.float32); m = np.clip(d * 1.6 - .6, 0, 1); a = a * m[..., None]
    pa, pm = [a], [m]
    while min(pa[-1].shape[:2]) > 8: pa.append(half(pa[-1])); pm.append(half(pm[-1]))
    c = pa[-1] / np.maximum(pm[-1], 1e-4)[..., None]
    for x, y in zip(pa[-2::-1], pm[-2::-1]): up = cv2.resize(c, (x.shape[1], x.shape[0]), interpolation=cv2.INTER_LINEAR); k = np.clip(y * 1.5, 0, 1)[..., None]; c = x / np.maximum(y, 1e-4)[..., None] * k + up * (1 - k)
    save('w/home-day.webp', srgb(c[pad:-pad, pad:-pad]), 88); save('w/home-coast.webp', np.clip(np.round(128 + d[pad:-pad, pad:-pad] * 36), 0, 255).astype(np.uint8), 72)
if want('moon'): # version 2's own drawing of the disc: brightness, slope to the right, slope up, side by side
    save('moon.webp', cv2.resize(np.asarray(Image.open(O + '../../../src/render/space/assets/moondisc.webp').convert('L')), (768, 256), interpolation=cv2.INTER_AREA), 76)
if want('ground'):
    save('ground.webp', np.vstack([np.asarray(Image.open(E + f'assets/detail_{n}.webp').convert('L')) for n in ('fields', 'forest', 'desert', 'mountains')]), 62)
