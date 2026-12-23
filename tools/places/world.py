"""What the Earth is like, one letter per degree: sea, plain, desert or ice. For everybody who comes down where nothing in particular is.

  python -I tools/places/world.py <folder with day_2048.png and coast_4096.png> [picture.png]

day_2048.png: Blue Marble Next Generation (NASA Earth Observatory, public domain), coast_4096.png: distance to the shore, land above 128, from Natural Earth (public domain). Longitude -180 on the left, latitude 90 on top.
Written to src/sim/places/fields/world.ts, one character per run of equal degrees: v = code - 35, kind = v % 4, length = v >> 2 if that is below 15 (plus one), else 16, 32, 64, 128, 256.
"""
import os
import sys
import cv2
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def main(data, picture=None):
    day = cv2.imread(f'{data}/day_2048.png')[..., ::-1].astype(np.float32)
    coast = cv2.imread(f'{data}/coast_4096.png', cv2.IMREAD_UNCHANGED)
    coast = (coast if coast.ndim == 2 else coast[..., 0]).astype(np.float32)
    small = lambda a: cv2.resize(a, (360, 180), interpolation=cv2.INTER_AREA)
    rgb, land = small(day), small((coast > 128 * (257 if coast.max() > 255 else 1)).astype(np.float32)) > .5
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    lat = 89.5 - np.arange(180)[:, None] * np.ones((1, 360))
    white = (b > 120) & (b > r * .82)                                  # the brightest sand is as light as snow, but never as blue
    dry = (r > g * 1.12) & (g > b * 1.18) & (r > 70)
    kind = np.where(land, np.where(white, 3, np.where(dry & (np.abs(lat) < 52), 2, 1)), 0)
    kind = np.where((lat < -76) | ((lat > 83) & ~land), 3, kind)
    kind = cv2.medianBlur(kind.astype(np.uint8), 3)
    out, flat, i = [], kind.reshape(-1), 0
    while i < len(flat):
        n = 1
        while i + n < len(flat) and flat[i + n] == flat[i]:
            n += 1
        left = n
        while left:
            k = next((q for q in (19, 18, 17, 16, 15) if 16 << (q - 15) <= left), left - 1)
            out.append(chr(35 + int(flat[i]) + 4 * k))
            left -= 16 << (k - 15) if k >= 15 else k + 1
        i += n
    text = ''.join(out)
    text = text.replace('\\', '\\\\')
    with open(f'{ROOT}/src/sim/places/fields/world.ts', 'w') as f:
        f.write("/** Sea, plain, desert, ice: one of them per degree of the Earth, in runs. Cut by tools/places/world.py out of Blue Marble Next Generation (NASA Earth Observatory) and Natural Earth, both public domain. Read by nowhereAt() in ../nowhere.ts. */\n"
                f"export default '{text.replace(chr(39), chr(92) + chr(39))}';\n")
    print(len(text), 'characters;', [round(100 * float((kind == k).mean()), 1) for k in range(4)], '% sea, plain, desert, ice')
    if picture:
        cv2.imwrite(picture, cv2.resize(np.array([[90, 50, 20], [60, 130, 70], [110, 190, 230], [255, 250, 245]], np.uint8)[kind], None, fx=4, fy=4, interpolation=cv2.INTER_NEAREST))


main(*sys.argv[1:])
