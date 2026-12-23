"""Twins of half the size for small devices: <name>-s.webp next to <name>.webp in public/assets. Whoever shows a picture at half its size (tier low, mostly) loads the twin:
a third of the bytes on the line, a quarter of the pixels to unpack. Run it again after a picture of the list has changed:  python3 tools/webp/half.py [part of a name ...]
A new pixel is the mean of four, as the decoder's own halving makes it (shim.c), channel by channel, alpha not multiplied in. land/height is thinned out instead: unpack.ts takes slopes from every
second point, and a mean would flatten the stones. The errors printed are against that, in steps of 255."""
import glob, os, sys
import numpy as np
from PIL import Image

A = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/assets/')
LIST = [ # files, quality, more for the encoder
    ('build/m_n[xy]', 80, {}), ('build/m_lum', 80, {}), ('build/f_nx', 86, {}), ('build/f_ny', 86, {}), ('build/f_lum', 84, {}), ('build/f_trim', 84, {}), ('build/f_frame', 84, {}), ('build/f_glass', 84, {}), ('build/f_h', 90, {}),
    ('land/tone', 72, {}), ('land/height', 72, {}), ('street/surfaces', 86, {}), ('street/leaves', 82, {'alpha_quality': 86, 'exact': True}), ('cars/skins', 86, {'alpha_quality': 90, 'exact': True}),
    ('space3/w/*[0-9]-day', 82, {}), ('space3/w/*[0-9]-coast', 70, {}),
]
was = now = 0
for pattern, q, more in LIST:
    for f in sorted(glob.glob(A + pattern + '.webp')):
        name = os.path.relpath(f, A)[:-5]
        if (sys.argv[1:] and not any(a in name for a in sys.argv[1:])): continue
        im = Image.open(f); a = np.asarray(im.convert('RGBA' if im.mode == 'RGBA' else 'RGB')).astype(np.uint16)
        h = (a[::2, ::2] if name == 'land/height' else (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2] + 2) >> 2).astype(np.uint8); to = f[:-5] + '-s.webp'
        Image.fromarray(h).save(to, 'WEBP', quality=q, method=6, **more); e = np.asarray(Image.open(to).convert(im.mode)).astype(int) - h
        n, m = os.path.getsize(f), os.path.getsize(to); was += n; now += m; print(f'{name:34s}{im.size[0]:5d} x {im.size[1]:<5d}{n // 1024:5d} kB -> {m // 1024:4d} kB   {np.sqrt((e ** 2).mean()):.2f}', flush=True)
print(f'{was // 1024} kB -> {now // 1024} kB')
