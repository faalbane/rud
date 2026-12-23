"""Close-ups of the places (1024, 205 and 41 km) into the game's asset folder, and src/render/space3/windows.json with their bounds relative to the place.
Run: python windows.py <earth folder> <out folder> <windows.json> n:key:lat:lon ...   (key = name of the region files). Files that exist are copied as they are: no second round of compression."""
import json, os, shutil, sys
E, O, J = sys.argv[1].rstrip('/') + '/', sys.argv[2].rstrip('/') + '/', sys.argv[3]; os.makedirs(O + 'w', exist_ok=True)
P = json.load(open(E + 'places.json')); P = P if isinstance(P, list) else P['places']; box = {}
for p in P:
    for w in p.get('windows', []): box[os.path.basename(w['day']).replace('_day.webp', '')] = w['bounds']
if os.path.exists(E + 'extra_bounds.json'): box.update(json.load(open(E + 'extra_bounds.json')))
out, copied = {}, {}
for a in sys.argv[4:]:
    n, keys, lat, lon = a.split(':'); lat, lon = float(lat), float(lon); rows = []
    for km, key in zip((1024, 205, 41), keys.split(',') if ',' in keys else [keys] * 3):
        k = f'{key}_{km}'
        if key == '-' or k not in box: continue
        for t in ('day', 'coast'):
            s, d = f'{E}assets/regions/{k}_{t}.webp', f'{O}w/{k.replace("_", "-")}-{t}.webp'; shutil.copyfile(s, d); copied[d] = os.path.getsize(d)
        w, s, e, nn = box[k]; rows.append({'km': km, 'file': f'w/{k.replace("_", "-")}', 'box': [round(w - lon, 6), round(s - lat, 6), round(e - lon, 6), round(nn - lat, 6)]})
    out[n] = rows; print(n, keys, [r['km'] for r in rows], sum(copied[f'{O}{r["file"]}-{t}.webp'] for r in rows for t in ('day', 'coast')))
json.dump(out, open(J, 'w'), separators=(',', ':')); print(len(copied), 'files', f'{sum(copied.values()):,}', 'bytes')
