"""The small Moon of the orbit view: the visible half of the big one the end of the world uses, so that people recognise it when it comes down.
Three tiles side by side: sqrt albedo, slope x, slope y. Run: python moon.py"""
import os
import numpy as np
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); K = 384
a = Image.open(f'{HERE}/../../doom/assets/moon.webp').convert('L'); S = a.height; m = S * (.5 - .5 * .5 ** .5) - 6
out = Image.new('L', (K * 3, K))
for i in range(3): out.paste(a.crop((round(i * S + m), round(m), round((i + 1) * S - m), round(S - m))).resize((K, K), Image.LANCZOS), (i * K, 0))
p = f'{HERE}/../assets/moondisc.webp'; out.convert('RGB').save(p, quality=48, method=6); print(os.path.getsize(p), 'bytes, margin', 12 / (S * .5 ** .5 + 12))
