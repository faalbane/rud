"""Cuts the land around a place out of real data: coast, hills and cover, 128 x 128 samples 25 m apart, packed into src/sim/places/fields/<id>.ts.

  python -I tools/places/cut.py <folder with the regions> <id> [picture.jpg]

The regions (<id>_41.npz, 41 km at 20 m per pixel) hold a = Sentinel-2 mosaic, c = land cover class, b = west, south, east, north; height8k.npy is the relief of the world at 5 km.
They are not in the repository (30 MB), what is cut from them is: a place never changes once it is released.
Sources: ESA WorldCover 2021 (CC BY 4.0), contains modified Copernicus Sentinel data (2021) processed by the ESA WorldCover consortium; USGS GMTED2010 and NOAA ETOPO1 (public domain).

What the person who draws the block map says wins over the data: a block with a letter is dry up to 14 m beyond the middle of the streets around it, a '~' block is wet,
',' and '.' keep the real coast. So the picture, the map and the simulation never disagree about where the water is.
"""
import json
import os
import subprocess
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cv2
import numpy as np
from pack import pack
from scipy import ndimage as nd
from scipy.interpolate import PchipInterpolator

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
N, CELL, FINE = 128, 25.0, 5.0            # samples, metres apart, metres per pixel while working
# dry, wet: circles (x, z, r) on top of the block map. rivers: width and course, for those that are too narrow for samples 25 m apart once they are squeezed. coast: a shore from west to east where the map has one that reality keeps further south, sea beyond it. salt: a dry lake, everything brighter than this in the picture from space (cover 'ice': white, flat, nothing grows on it). rings: a strip of open earth in a circle (x, z, r, width) with nothing but fields inside and no wood close outside. lift: how much of the real relief is left (1 = as steep as in nature, squeezed like everything else). rugged: hills where the picture is rugged, metres.
SHAPE = {
    'losangeles': dict(lift=1.6, rugged=0, coast=[(-1600, 250), (-1480, 330), (-1390, 520), (-1290, 690), (-1130, 775), (-960, 760), (-850, 650), (-770, 520), (-660, 456), (640, 456), (800, 480), (1000, 560), (1250, 650), (1600, 830)], hills=[(1215, -330, 460, 70), (-1230, -520, 420, 60), (-1130, 470, 330, 74)]),
    'newyork': dict(dry=[(-143, 1020, 40), (356, 520, 32), (124, 536, 32)], lift=1.0),
    'sandiego': dict(lift=1.6),
    'nevada': dict(lift=1.0, rugged=150, salt=3300),
    'cern': dict(lift=1.0, rings=[(92, -458, 467, 58)]),
    'paris': dict(lift=1.0, rivers=[(74, [(-430, 590), (-582, 582), (-700, 473), (-736, 273), (-727, 91), (-655, -182), (-509, -327), (-400, -491), (-309, -582), (-182, -690), (91, -836), (382, -1000), (700, -1600)]), (74, [(770, 260), (818, 330), (982, 491), (1200, 640), (1700, 900)])]),
    'tokyo': dict(lift=0.5),
}
COVER = {10: 2, 20: 3, 30: 3, 40: 4, 50: 1, 60: 5, 70: 6, 80: 0, 90: 3, 95: 2, 100: 3, 0: 0}


def place(name):
    js = f"import('{ROOT}/src/sim/places/{name}.ts').then((m) => {{ const p = Object.values(m).find((v) => v && v.def); console.log(JSON.stringify({{ def: p.def, x0: p.x0, z0: p.z0 }})); }})"
    p = json.loads(subprocess.run(['node', '--import', 'tsx', '-e', js], cwd=ROOT, check=True, capture_output=True, text=True).stdout)
    return p['def'], p['x0'], p['z0']


def main(data, name, picture=None):
    d, x0, z0 = place(name)
    s = {'dry': [], 'wet': [], 'rivers': [], 'rings': [], 'lift': 1.0, 'rugged': 0, 'salt': 0, 'coast': [], 'hills': [], **SHAPE.get(name, {})}
    z = np.load(f'{data}/{name}_41.npz')
    a, c, (w, so, e, n) = z['a'], z['c'], z['b']
    M = int(2 * 1600 / FINE)
    g = (np.arange(M) + .5) * FINE - 1600
    X, Z = np.meshgrid(g, g)
    t, sq = np.radians(d['turn']), d['squeeze']
    ex, no = X * np.cos(t) - Z * np.sin(t), -X * np.sin(t) - Z * np.cos(t)
    lon, lat = d['lon'] + ex * sq / (111195 * np.cos(np.radians(d['lat']))), d['lat'] + no * sq / 111195
    H, W = c.shape
    px, py = ((lon - w) / (e - w) * W - .5).astype(np.float32), ((n - lat) / (n - so) * H - .5).astype(np.float32)
    take = lambda f, how=cv2.INTER_LINEAR: cv2.remap(f, px, py, how, borderMode=cv2.BORDER_REFLECT)
    rgb = np.stack([take(a[i].astype(np.float32)) for i in range(3)], -1)
    dryish = nd.gaussian_filter(((c != 80) & (c != 0)).astype(np.float32), 1.6)
    land = take(dryish) > .5
    for size, wet in ((900, True), (500, False)):                      # ponds and rocks too small to matter
        lab, k = nd.label(~land if wet else land)
        area = nd.sum_labels(np.ones_like(lab), lab, np.arange(k + 1)) * FINE * FINE
        land = land | (area < size * 4)[lab] & (lab > 0) if wet else land & ~((area < size * 4)[lab] & (lab > 0))
    if s['coast']:
        line = PchipInterpolator(*np.array(s['coast'], float).T)(X)
        out = np.clip((np.abs(X) - 700) / 200, 0, 1)                                     # straight where the quay is, ragged elsewhere
        land = Z < line + out * (14 * np.sin(X / 47 + 1) + 9 * np.sin(X / 19) + 5 * np.sin(X / 8.3 + 2))
    for (width, line) in s['rivers']:
        for (ax, az), (bx, bz) in zip(line, line[1:]):
            q = np.clip(((X - ax) * (bx - ax) + (Z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2), 0, 1)
            land &= np.hypot(X - ax - q * (bx - ax), Z - az - q * (bz - az)) > width / 2
    rows = d['blocks']
    P, letters = 96.0, np.zeros_like(land)
    box = lambda i, j, m: (X > x0 + i * P - m) & (X < x0 + (i + 1) * P + m) & (Z > z0 + j * P - m) & (Z < z0 + (j + 1) * P + m)
    for j, r in enumerate(rows):
        for i, ch in enumerate(r):
            if ch == '~':
                land &= ~box(i, j, 0)
    for j, r in enumerate(rows):
        for i, ch in enumerate(r):
            if ch not in '~,.':
                b = box(i, j, 14)
                land |= b
                letters |= b
    land = nd.gaussian_filter(land.astype(np.float32), 18 / FINE) > .5                 # nobody builds a quay with corners
    for j, r in enumerate(rows):
        for i, ch in enumerate(r):
            if ch not in '~,.':
                land |= box(i, j, 7)
    for (cx, cz, r) in s['wet']:
        land &= (X - cx) ** 2 + (Z - cz) ** 2 > r * r
    for (cx, cz, r) in s['dry']:
        land |= (X - cx) ** 2 + (Z - cz) ** 2 < r * r
    sd = (nd.distance_transform_edt(land) - nd.distance_transform_edt(~land)) * FINE - np.where(land, .5, -.5) * FINE
    # hills
    far = np.load(f'{data}/height8k.npy', mmap_mode='r')
    fx, fy = ((lon + 180) / 360 * far.shape[1] - .5).astype(np.float32), ((90 - lat) / 180 * far.shape[0] - .5).astype(np.float32)
    ox, oy = int(fx.min()) - 4, int(fy.min()) - 4
    part = np.array(far[oy:int(fy.max()) + 6, ox:int(fx.max()) + 6], np.float32)
    big = cv2.remap(np.maximum(part, 0), fx - ox, fy - oy, cv2.INTER_CUBIC)
    base = np.percentile(big[(np.abs(X) < 500) & (np.abs(Z) < 500)], 30)
    high = np.maximum(big - base, 0) / sq * s['lift']
    grey = take(nd.gaussian_filter(a[:3].astype(np.float32).mean(0), 1.0))
    grain = grey - nd.gaussian_filter(grey, 60 / FINE)
    if s['rugged']:
        tex = nd.gaussian_filter(np.abs(grain), 90 / FINE)
        m = np.clip((tex - np.percentile(tex, 45)) / (np.percentile(tex, 93) - np.percentile(tex, 45)), 0, 1)
        m = nd.gaussian_filter(m * m * (3 - 2 * m), 50 / FINE)
        lit = np.gradient(nd.gaussian_filter(grey, 25 / FINE), axis=1)
        ridge = nd.gaussian_filter(-grain, 18 / FINE)
        high = high + s['rugged'] * m * np.clip(.72 + .28 * ridge / (np.std(ridge) * 1.6 + 1e-6), .25, 1.3)
    for (cx, cz, r, h) in s['hills']:
        q = np.clip(1 - np.hypot(X - cx, Z - cz) / r, 0, 1)
        high = np.maximum(high, h * (q * q * (3 - 2 * q)) * np.clip(.8 + .35 * nd.gaussian_filter(grain, 30 / FINE) / (grain.std() + 1e-6), .45, 1.2))
    cols = max(len(r) for r in rows)
    out = np.maximum(np.maximum(x0 - X, X - (x0 + cols * P)), np.maximum(z0 - Z, Z - (z0 + len(rows) * P)))     # metres outside the block map
    ramp = lambda v: np.clip(v, 0, 1) ** 2 * (3 - 2 * np.clip(v, 0, 1))
    high = nd.gaussian_filter(high, 14 / FINE) * ramp((out - 60) / 260) * ramp((sd - 8) / 120)
    # cover: the commonest kind around, town under the letters
    kinds = np.stack([nd.gaussian_filter((take(np.isin(c, [k for k, v in COVER.items() if v == q]).astype(np.float32))), 9 / FINE) for q in range(7)], -1)
    kinds[..., 1] += .15 * (kinds[..., 1] > .2)
    kinds[..., 0] = np.where(land, 0, 9)
    cov = kinds.argmax(-1)
    cov = np.where(land & (cov == 0), 1, cov)
    for (cx, cz, r, h) in s['hills']:          # nobody builds on the steep part: woods in the folds, scrub on the backs
        wild = land & (cov == 1) & (np.hypot(X - cx, Z - cz) < r) & (high > 15)
        cov = np.where(wild, np.where(nd.gaussian_filter(grain, 35 / FINE) < .1 * grain.std(), 2, 3), cov)
    for (cx, cz, r, width) in s['rings']:
        away = np.hypot(X - cx, Z - cz) - r
        cov = np.where(land & (away < 0) & (cov != 1), 4, cov)
        cov = np.where(land & (away < 150) & (cov == 2), 3, cov)
        cov = np.where(land & (np.abs(away) < width / 2), 5, cov)
    if s['salt']:
        cov = np.where(land & (nd.gaussian_filter(grey, 40 / FINE) > s['salt']), 6, cov)
        cov = np.where(land & (cov == 1), 5, cov)          # no lawns out here: what looks built-up from space is gravel
    legend = d['legend']
    for j, r in enumerate(rows):
        for i, ch in enumerate(r):
            if ch in legend and legend[ch]['kind'] not in ('park',) or ch == '#':
                cov = np.where(box(i, j, 0) & land, 1, cov)
    at = (np.arange(N) - (N - 1) / 2) * CELL
    q = ((at + 1600) / FINE - .5).astype(np.float32)
    qx, qy = np.meshgrid(q, q)
    pick = lambda f, how=cv2.INTER_LINEAR: cv2.remap(f.astype(np.float32), qx, qy, how)
    shore = np.clip(np.rint(pick(sd) / 2), -127, 127).astype(np.int8)
    height = np.clip(np.rint(pick(high) / 2), 0, 255).astype(np.uint8)
    cover = pick(cov, cv2.INTER_NEAREST).astype(np.uint8)
    cover = np.where(shore < 0, 0, np.where(cover == 0, 1, cover)).astype(np.uint8)
    text = pack(shore, height, cover)
    with open(f'{ROOT}/src/sim/places/fields/{name}.ts', 'w') as f:
        f.write(f"/** Coast, hills and cover around {d['name'].title()}, cut by tools/places/cut.py, read by unpack() in ../land.ts. Derived from ESA WorldCover 2021 (CC BY 4.0, modified): contains modified Copernicus Sentinel data (2021) processed by the ESA WorldCover consortium. Relief: USGS GMTED2010, NOAA ETOPO1 (public domain). */\nexport default '{text}';\n")
    print(f"{name}: {len(text)} characters, land {100 * land.mean():.0f} %, highest {height.max() * 2} m")
    if picture:
        img = np.clip(rgb / 2600, 0, 1) ** .5 * 255
        L = cv2.resize(height.astype(np.float32), (M, M), interpolation=cv2.INTER_CUBIC) * 2
        shade = np.clip(1 + (np.gradient(L, axis=1) + np.gradient(L, axis=0)) * .25, .5, 1.6)
        img = np.where((cv2.resize(shore.astype(np.float32), (M, M), interpolation=cv2.INTER_LINEAR) > 0)[..., None], img * shade[..., None], [40, 80, 110])
        img = img[..., ::-1].astype(np.uint8).copy()
        p = lambda v: int((v + 1600) / FINE)
        for i in range(cols + 1):
            cv2.line(img, (p(x0 + i * P), p(z0)), (p(x0 + i * P), p(z0 + len(rows) * P)), (60, 160, 255), 1)
        for j in range(len(rows) + 1):
            cv2.line(img, (p(x0), p(z0 + j * P)), (p(x0 + cols * P), p(z0 + j * P)), (60, 160, 255), 1)
        cv2.imwrite(picture, cv2.resize(img, None, fx=1.5, fy=1.5), [cv2.IMWRITE_JPEG_QUALITY, 88])


main(*sys.argv[1:])
