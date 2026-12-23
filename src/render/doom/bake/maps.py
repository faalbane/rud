"""Bakes the two globes that get destroyed. Every map is a Lambert azimuthal equal-area disc centred on the side facing the camera
(q = n.xy / sqrt(2 (1 + n.z)), radius 1 = the antipode), so nearly all texels land on the hemisphere the player sees and there is no seam.
Coastlines are hand-typed outlines roughened by noise. Run: python maps.py [earth|clouds|lights|moon|cracks ...]"""
import sys, os, numpy as np
from numba import njit, prange
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates, zoom
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets'); TMP = os.environ.get('RUD_TMP', '/tmp')
LON0, LAT0 = -27.0, 17.0          # what the camera looks at: the Atlantic, coasts on both sides
SUN = np.array([0.90, 0.22, 0.36]); SUN /= np.linalg.norm(SUN)  # planet frame, must match EARTH_SUN in globe.ts

def save(name, a, q=82):
    a = np.clip(a, 0, 1); Image.fromarray((a * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/{name}.webp', quality=q, method=6); print(name, a.shape, os.path.getsize(f'{OUT}/{name}.webp') // 1024, 'KB', flush=True)
def sm(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

@njit(cache=True, inline='always')
def h3(x, y, z, s):
    n = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) & 0xFFFFFFFF; n = ((n ^ (n >> 13)) * 1103515245) & 0xFFFFFFFF; n = ((n ^ (n >> 16)) * 1911520717) & 0xFFFFFFFF
    return ((n ^ (n >> 14)) & 0xFFFFFF) / 16777215.0
@njit(cache=True, inline='always')
def vn(x, y, z, s):
    fx = np.floor(x); fy = np.floor(y); fz = np.floor(z); i = int(fx); j = int(fy); k = int(fz); x -= fx; y -= fy; z -= fz
    u = x * x * x * (x * (x * 6 - 15) + 10); v = y * y * y * (y * (y * 6 - 15) + 10); w = z * z * z * (z * (z * 6 - 15) + 10); r = 0.0
    for c in range(2):
        for b in range(2):
            for a in range(2): r += h3(i + a, j + b, k + c, s) * (u if a else 1 - u) * (v if b else 1 - v) * (w if c else 1 - w)
    return r * 2 - 1
@njit(parallel=True, cache=True)
def fbm(P, k, octv, s, gain=0.5, ridge=False):
    """Value-noise fbm of points P (..., 3), about -1..1; ridge folds each octave."""
    n = P.shape[0]; out = np.empty(n, np.float32)
    for i in prange(n):
        a = 1.0; r = 0.0; t = 0.0; f = k
        for o in range(octv):
            q = vn(P[i, 0] * f + o * 7.3, P[i, 1] * f + o * 3.1, P[i, 2] * f - o * 5.7, s + o); r += a * ((1 - 2 * abs(q)) if ridge else q); t += a; a *= gain; f *= 2.03
        out[i] = r / t * (1.0 if ridge else 1.8)
    return out

def grid(N):
    """Unit normals of every texel (row 0 = v 0 = south) and the valid mask; outside the disc is clamped to the rim."""
    y, x = np.mgrid[0:N, 0:N]; qx = (x + .5) / N * 2 - 1; qy = (y + .5) / N * 2 - 1; r = np.sqrt(qx * qx + qy * qy); k = np.minimum(1, 0.9999 / np.maximum(r, 1e-6)); qx = qx * k; qy = qy * k; r2 = qx * qx + qy * qy; c = 2 * np.sqrt(1 - r2)
    return np.stack([qx * c, qy * c, 1 - 2 * r2], -1).astype(np.float32).reshape(-1, 3)
def basis():
    a, b = np.radians(LON0), np.radians(LAT0); z = np.array([np.cos(b) * np.cos(a), np.cos(b) * np.sin(a), np.sin(b)]); x = np.array([-np.sin(a), np.cos(a), 0]); return np.stack([x, np.cross(z, x), z])  # rows: right, up, towards camera, in earth axes
def lonlat(n): e = n @ basis(); return np.degrees(np.arctan2(e[:, 1], e[:, 0])), np.degrees(np.arcsin(np.clip(e[:, 2], -1, 1)))

LAND = {
 'na': [(-168,66),(-162,70),(-156,71),(-141,70),(-128,70),(-115,68),(-108,68),(-95,68),(-94,71.5),(-88,69),(-82,69),(-82,67),(-87,64),(-94,61),(-94,58),(-88,56.5),(-82,55),(-82,52.5),(-80,51.3),(-79,54.5),(-77,57.5),(-78,62),(-73,62),(-70,60.5),(-66,58.7),(-64,60),(-61,56),(-57,53.5),(-56,52),(-60,50.2),(-66,50),(-69,48),(-65,49),(-64.5,47),(-61,45.5),(-66,43.8),(-66,45),(-70,43.7),(-70.5,41.7),(-74,40.5),(-75.5,37.5),(-76,35),(-80,32.5),(-81.3,30.5),(-80.2,27),(-80.5,25.2),(-82,27),(-83,29.5),(-86,30.4),(-90,29.3),(-94,29.5),(-97.3,27.8),(-97.7,23),(-96,19),(-94.5,18.2),(-91.5,18.6),(-90.3,21),(-87,21.4),(-88,18),(-88.5,15.9),(-84,15.8),(-83.3,11.5),(-81.5,9),(-79.5,9.5),(-77.3,8.5),(-78.2,7.3),(-80.5,7.4),(-83.5,8.7),(-85.8,10.5),(-87.5,13),(-92,14.5),(-95,16),(-99.5,16.6),(-105,20),(-105.5,22.5),(-109.5,26),(-112.8,30.5),(-114.7,31.5),(-112.6,28.5),(-110,24),(-109.6,23),(-112,25.5),(-115,29),(-117,32.5),(-120.6,34.5),(-122.5,37.5),(-124.3,40.5),(-124.5,46),(-123,49),(-128,52),(-131,55),(-136,58.5),(-144,60),(-151,59.5),(-155,58),(-162,55),(-158,58.5),(-165,61),(-165,64.5),(-161,65)],
 'sa': [(-77.3,8.6),(-75.5,10.7),(-72,12),(-71.5,10.8),(-68,11),(-64,10.6),(-61.8,10.5),(-57,6.2),(-51.5,4.3),(-50,1),(-48,-0.8),(-44,-2.5),(-39,-3),(-35.2,-5.5),(-34.9,-8),(-37.2,-11.5),(-39,-14),(-39.2,-17.8),(-41,-22),(-44.5,-23),(-48.5,-26),(-49,-29),(-53.5,-33.8),(-56.5,-34.8),(-58.4,-34),(-57,-36.3),(-62,-39),(-65,-41),(-65.5,-45),(-67.5,-46.3),(-66,-48.2),(-69,-51),(-68.5,-52.5),(-67,-55),(-71,-54.5),(-74.5,-50.5),(-74.5,-46),(-73.3,-41.5),(-73.5,-37),(-71.5,-32),(-70.3,-25),(-70.2,-19),(-75.5,-15),(-79,-8),(-81.2,-5),(-80,-2.5),(-80,0.8),(-78,2.5),(-77.4,7)],
 'af': [(-17.2,14.8),(-16.2,19),(-17,21),(-13.2,27.5),(-9.8,30),(-9.6,32.5),(-6,35.8),(-2,35.2),(3,36.8),(10,37.3),(11,36.5),(10.2,34.2),(15,32.4),(19,30.3),(21.5,32.8),(25,31.7),(30,31.4),(32.5,31),(34,27.3),(37,21.5),(37.5,18.5),(39.5,15.3),(43.2,12.3),(43.5,11.3),(51,11.9),(49.8,8),(46,3),(41.5,-1.8),(39,-5.5),(40.5,-10.8),(40.7,-15),(35,-19.8),(35.5,-23.8),(32.8,-26),(31,-29.5),(27.5,-33.2),(20,-34.8),(18.3,-33.8),(17.2,-29.5),(14.5,-22.8),(11.8,-17.5),(13.6,-12),(13,-8.5),(12,-5),(9,-1),(9.6,3),(7,4.4),(4.5,6.3),(0,5.6),(-4,5.2),(-7.7,4.4),(-11.5,6.9),(-13.3,9),(-15,11),(-16.8,12.5)],
 'mad': [(49.3,-12),(50.3,-15.5),(47,-25),(44,-25),(43.3,-22),(44.5,-19.5),(44.3,-16.3),(47,-15)],
 'eu': [(-9,37),(-9.4,39),(-8.8,43),(-2,43.4),(-1.3,44.5),(-1.2,46),(-4.5,48.2),(-1.7,48.7),(0,49.5),(1.7,50.9),(4,52),(7,53.5),(8.5,54),(8.2,56.8),(10.5,57.7),(10,55.5),(10.8,54),(14,54),(18.5,54.7),(21,55.2),(21.2,57.3),(24,57.2),(23.5,59.2),(29.5,59.9),(25,60.3),(22.5,60),(21.3,61),(21.5,63),(25,65),(22,65.8),(17.3,62),(18.7,60),(16.5,57),(14.3,55.5),(12.8,55.6),(11,59),(8,58),(5.5,59),(5,62),(12,66),(16,69),(25,71),(31,70),(41,67.5),(40,66.3),(33,66.7),(35,64.3),(40,64.7),(44,66.5),(54,68.5),(60,69),(68,69),(67,72.5),(73,71.5),(80,73.5),(104,77.5),(113,74),(130,71),(140,72.5),(160,70),(170,69.5),(179.9,68.8),(179.9,65),(177.5,64.5),(179,62.5),(170,60),(163,59),(162,55),(156.7,51),(156,57),(163,61),(155,59.3),(143,59.3),(135,54.5),(141,52.5),(140,48),(132,43),(128,40),(129.3,37),(129,35.3),(126.5,34.5),(126.5,37.5),(125,39.6),(121.5,40.5),(118,39),(122.5,37),(119.3,35),(121.8,31.8),(121.8,28.5),(117,23.5),(110.3,21.2),(108,21.5),(106,19),(109,14),(109,11.5),(105,8.7),(105,10.5),(102.5,12),(100.8,13.4),(99.3,9.5),(103.5,4),(104,1.4),(101.3,3),(98.3,8),(98.7,13),(97.5,16.5),(94.5,16),(92,21.5),(89,21.8),(86.8,20.7),(80.2,15),(80,10.3),(77.5,8),(73,17),(72.7,21),(70,21),(69,22.5),(66.7,25),(57,25.7),(56.5,27),(51.5,27.8),(48.5,30.2),(48,29.5),(50.3,26.5),(51.5,24.5),(54,24.2),(56.4,26),(59.8,22.4),(57.7,19),(55,17),(52,15.5),(45,12.8),(43.3,12.8),(42.7,16.5),(39,21.3),(35,28),(34.9,29.5),(32.6,30),(34.3,31.3),(36,35.5),(36,36.8),(30.7,36.7),(27.5,37),(26.5,39.5),(29,41),(31,41.2),(35,42),(41.5,41.5),(37.5,44.7),(39.5,47.2),(35,46.3),(36.5,45.3),(33.5,44.5),(32.8,46.2),(30.8,46.5),(28.5,44),(27.8,42.2),(28.9,41.3),(26.2,40.6),(23.5,40.2),(24,38),(23,36.5),(21.5,37),(19.4,41),(19.5,41.8),(15.5,44),(13.7,45.3),(12.4,45.2),(13.5,43.5),(16,41.9),(18.5,40.1),(16.9,40.4),(17,39),(15.7,38),(15.8,40),(12.2,41.8),(10.3,43.5),(8.8,44.4),(6.2,43),(3.1,43.2),(3.1,42),(-0.3,39.5),(-0.6,37.8),(-2.2,36.8),(-5.6,36)],
 'uk': [(-5.5,50),(1.3,51.2),(1.6,52.8),(0,53.5),(-2,56),(-2,57.7),(-5,58.6),(-6,56.5),(-4.8,54.7),(-3,54),(-4.5,53.2),(-5,51.8),(-3,51.4)], 'ie': [(-10,51.6),(-6.2,52.2),(-5.6,54.6),(-8,55.3),(-10,54)],
 'is': [(-24,65.5),(-22,63.9),(-18.5,63.4),(-13.6,65),(-16,66.5),(-20.5,66),(-22.5,66.4)], 'gl': [(-73,78),(-60,82),(-35,83.5),(-20,81.5),(-18,77),(-22,70.5),(-32,68),(-40,65),(-43,60),(-48,61),(-53.5,66.5),(-54.5,70),(-58,75),(-68,76)],
 'baffin': [(-61.5,66.5),(-65,62.5),(-72,64),(-78,65),(-73,68),(-88,71),(-90,73.5),(-80,73.7),(-70,71)], 'elles': [(-90,77),(-78,76.5),(-62,82.5),(-90,82),(-95,80)], 'vic': [(-117,73),(-105,73),(-102,69),(-115,69)], 'banks': [(-125,74),(-117,75.5),(-118,72),(-125,71.5)],
 'nfl': [(-59.3,47.7),(-53,46.7),(-53.5,49),(-55.7,51.5),(-57.5,50.5)], 'cuba': [(-85,22),(-80,23.3),(-74.3,20.4),(-77.7,19.7),(-82,22.3)], 'hisp': [(-74.4,18.4),(-73,20),(-68.5,18.7),(-71.5,17.6)], 'jam': [(-78.3,18.4),(-76.2,18.1),(-77.2,17.6)], 'pr': [(-67.2,18.5),(-65.6,18.4),(-66,17.8)],
 'sic': [(12.5,38),(15.5,38.2),(15.1,36.7)], 'sar': [(8.3,41),(9.7,41),(9.5,39.1),(8.4,39)], 'cor': [(8.6,42.6),(9.5,42.9),(9.3,41.5)], 'crete': [(23.5,35.5),(26.2,35.2),(24.8,34.9)], 'cyp': [(32.3,35),(34.4,35.6),(33.6,34.6)], 'can': [(-16.9,28.3),(-13.6,29),(-14.3,28),(-16.5,27.9)], 'cv': [(-25,17),(-22.8,16.6),(-23.4,15)],
 'aus': [(114,-22),(122,-18),(130,-12),(136,-12),(139,-17.5),(142,-11),(146,-19),(153,-26),(150,-37.5),(141,-38.5),(131,-31.5),(116,-35)], 'born': [(109,1),(117,7),(119,1),(116,-4),(110,-3)], 'sum': [(95.5,5.5),(106,-3),(105.5,-6),(100,-1)], 'ng': [(131,-1),(141,-2.6),(150,-10),(141,-9),(133,-4)], 'jp': [(130,31.5),(140,35.5),(145,43.5),(140,42),(136,36.5)],
 'falk': [(-61,-51.5),(-58,-51.4),(-59.5,-52.3)], 'ant': [(-180,-90),(-180,-77),(-150,-77),(-130,-74),(-100,-72.5),(-75,-73),(-67,-67),(-58,-63.5),(-61,-68),(-62,-74),(-40,-78),(-25,-75),(-10,-71),(20,-69.5),(50,-67),(80,-68),(110,-66),(140,-67),(165,-71),(180,-77),(180,-90)],
}
HOLES = [[(47,45),(51,47),(53,45.5),(51,44.5),(53.5,40.5),(54,37),(50,37.3),(49.3,40),(47.5,43)], [(-92,46.7),(-85,48),(-84.7,46.6),(-88,46.8)], [(-88,41.7),(-86.3,41.8),(-85,45.6),(-87.5,45)], [(-84,46),(-80,45),(-82,43),(-83.7,44)], [(-83,41.7),(-79,42.8),(-79,42.4),(-82,41.4)], [(31.7,-0.5),(34,0.3),(33.5,-2.5),(32,-2.4)]]
def masks():
    k = 16; im = Image.new('L', (360 * k, 180 * k), 0); d = ImageDraw.Draw(im); T = lambda p: [((a + 180) * k, (90 - b) * k) for a, b in p]
    for p in LAND.values(): d.polygon(T(p), fill=255)
    for p in HOLES: d.polygon(T(p), fill=0)
    return np.asarray(im)
def at(m, lon, lat):
    h, w = m.shape; return m[np.clip(((90 - lat) / 180 * h).astype(int), 0, h - 1), ((lon + 180) / 360 * w).astype(int) % w]
def gauss(lon, lat, items):
    r = np.zeros(lon.shape, np.float32)
    for a, b, ra, rb, w in items: r += w * np.exp(-(((lon - a + 180) % 360 - 180) / ra) ** 2 - ((lat - b) / rb) ** 2)
    return r

def shore(N, n):
    """Signed distance to the coast in planet radii (+ = land), coast roughened down to texel scale."""
    w = np.stack([fbm(n, 7, 7, 40 + i, .55) for i in range(3)], -1); f = np.stack([fbm(n, 60, 5, 50 + i, .6) for i in range(3)], -1); p = n + w * .020 + f * .0035; p /= np.linalg.norm(p, axis=1, keepdims=True)
    lon, lat = lonlat(p); m = at(masks(), lon, lat).reshape(N, N) > 127; return ((distance_transform_edt(m) - distance_transform_edt(~m)) * (2 / N)).ravel(), m
def height(n, lon, lat, d):
    belts = gauss(lon, lat, [(-69,-20,4,14,.9),(-72,-40,2.5,14,.75),(-76,-3,3,8,.75),(-108,40,9,10,.8),(-120,52,9,9,.7),(-101,23,6,8,.6),(10,46.5,7,2.2,1),(-5,32,7,2.5,.75),(38,9,5,6,.55),(35,-3,5,9,.4),(85,32,16,6,1.1),(45,36,12,5,.6),(15,64,5,6,.45),(29,-29,3,4,.5),(-42,-19,6,6,.3),(-80,37,5,5,.3),(24,46,5,3,.4),(-4,41,5,2,.3)])
    r = fbm(n, 14, 7, 71, .55, True); return np.clip(belts, 0, 1.2) * np.maximum(0, r * .75 + .30) * sm(0, .02, d) + .10 * np.maximum(0, fbm(n, 9, 7, 72)) * sm(0, .03, d)

def earth(N=2048):
    n = grid(N); d, m = shore(N, n); lon, lat = lonlat(n); h = height(n, lon, lat, d); H = h.reshape(N, N); a1 = fbm(n, 6, 7, 81); a2 = fbm(n, 34, 6, 82, .6)
    q = lat + a1 * 5
    dry = gauss(lon, q, [(5,23,30,9.5,1.3),(28,23,14,9,1),(47,24,14,8,1.1),(60,33,10,6,.7),(75,38,25,7,.8),(-110,31,10,8,.9),(-102,38,7,8,.45),(20,-24,7,7,.9),(15,-20,4,10,.8),(-70,-25,4,9,.9),(-68,-44,5,8,.7),(-40,-9,5,4,.45),(47,6,5,7,.7),(-4,40,6,3,.35),(134,-25,15,8,1.2),(35,32,8,3,.6)]); dry = sm(.28, .82, dry + a2 * .10 + a1 * .06)
    wet = gauss(lon, q, [(-62,-4,14,9,1.1),(-55,2,10,5,.5),(20,1,12,7,1.1),(-8,6.5,8,3,.7),(105,5,20,12,1),(-85,14,6,4,.5),(-50,-26,6,6,.4)]); wet = sm(.25, .8, wet + a2 * .08); cold = sm(48, 66, np.abs(q)) * (lat > 0) + sm(44, 56, -q)
    C = lambda *c: np.array(c, np.float32); mix = lambda a, b, t: a + (b - a) * t[:, None]
    g = np.broadcast_to(C(.050,.066,.026), n.shape); g = mix(g, C(.013,.034,.012), wet); g = mix(g, C(.034,.040,.022), sm(40, 52, np.abs(q))); g = mix(g, C(.30,.205,.112), dry); g = mix(g, C(.21,.115,.055), dry * sm(-.1, .5, a2 + a1 * .4) * .65)
    g = mix(g, C(.10,.095,.075), cold * .55 * sm(-.2, .4, a2)); g = mix(g, C(.11,.090,.070), sm(.12, .40, h)); snow = np.maximum(sm(.50, .66, h + a2 * .06 + .16 * sm(32, 52, np.abs(lat))), sm(67, 74, np.abs(q) + 9 * h)); snow = np.maximum(snow, gauss(lon, lat, [(-42,72,20,11,1.6)]).clip(0, 1) * sm(.004, .03, d)); snow = np.maximum(snow, sm(-66, -70, lat)); g = mix(g, C(.72,.76,.80), snow); g = g * (1 + a2 * .22)[:, None]
    # relief lit from the fixed sun, baked in
    gy, gx = np.gradient(gaussian_filter(H, .7)); L = SUN; rel = np.clip(-(gx * L[0] + gy * L[1]) * N * .035, -.75, 1.1).ravel(); g = g * (1 + rel * (1 - .4 * snow))[:, None]
    shelf = np.exp(np.minimum(d, 0) / .016) * (.55 + .45 * a1.clip(-1, 1)); s = mix(np.broadcast_to(C(.0040,.0125,.036), n.shape), C(.0075,.042,.066), shelf.clip(0, 1)); s = mix(s, C(.018,.085,.095), (gauss(lon, lat, [(-77,24,5,3,1.2),(-88,22,3,2,.5)]) * sm(.1, .7, a2 + .3)).clip(0, 1)); s = s * (1 + a1 * .18)[:, None]
    ice = sm(-60, -66, lat + a2 * 3) + sm(74, 80, lat + a2 * 3 - 6 * np.exp(-((lon - 5) / 22) ** 2)); s = mix(s, C(.62,.70,.78), ice.clip(0, 1) * .9)
    c = np.where(m.ravel()[:, None], g, s); np.save(f'{TMP}/doom_d.npy', d.astype(np.float32)); save('earth', np.sqrt(np.clip(c, 0, 1)).reshape(N, N, 3), 84)

@njit(parallel=True, cache=True)
def advect(n, C, W, S, R, steps, dt):
    """Backtraces every normal through vortices (axis C, strength S, radius R) and zonal jets around W."""
    o = np.empty_like(n)
    for i in prange(n.shape[0]):
        x = float(n[i, 0]); y = float(n[i, 1]); z = float(n[i, 2])
        for s in range(steps):
            la = x * W[0] + y * W[1] + z * W[2]; j = -0.16 * np.cos(la * 3.3 * 1.5708) * (1 - la * la) + 0.03
            vx = j * (W[1] * z - W[2] * y); vy = j * (W[2] * x - W[0] * z); vz = j * (W[0] * y - W[1] * x)
            for k in range(C.shape[0]):
                c = 1 - (x * C[k, 0] + y * C[k, 1] + z * C[k, 2]); e = c / (R[k] * R[k])
                if e < 9:
                    g = S[k] * np.exp(-e) / (0.10 + e); vx += g * (C[k, 1] * z - C[k, 2] * y); vy += g * (C[k, 2] * x - C[k, 0] * z); vz += g * (C[k, 0] * y - C[k, 1] * x)
            x -= vx * dt; y -= vy * dt; z -= vz * dt; l = 1 / np.sqrt(x * x + y * y + z * z); x *= l; y *= l; z *= l
        o[i, 0] = x; o[i, 1] = y; o[i, 2] = z
    return o
def clouds(N=2048):
    n = grid(N); B = basis(); north = B[:, 2]
    def dirof(lon, lat): a, b = np.radians(lon), np.radians(lat); return B @ np.array([np.cos(b) * np.cos(a), np.cos(b) * np.sin(a), np.sin(b)])
    # north spins anticlockwise (+), south clockwise (-); the big ones are hand-placed so they frame the ocean where the hit lands
    V = [(-60,27,.13,1.5),(-34,50,.24,.85),(-12,58,.20,.7),(-52,57,.20,.6),(8,55,.18,-.35),(-20,-40,.26,-.9),(12,-46,.22,-.7),(-48,-47,.23,-.75),(-75,45,.17,.5),(-24,33,.20,-.30),(-8,-24,.26,.28),(-45,-28,.18,-.35),(-95,38,.2,.4),(40,-42,.2,-.6),(60,-14,.11,-1.2),(-30,8,.10,.3),(-90,-45,.22,-.7),(35,50,.2,.4)]
    rng = np.random.default_rng(4); extra = [(rng.uniform(-180, 180), rng.uniform(-60, 65), rng.uniform(.05, .13), 0) for _ in range(46)]; V += [(a, b, r, np.sign(b) * rng.uniform(.12, .45)) for a, b, r, _ in extra]
    C = np.array([dirof(a, b) for a, b, _, _ in V]); R = np.array([v[2] for v in V]); S = np.array([v[3] for v in V]); p = advect(n, C, north, S * .50, R, 90, .021); p2 = advect(n, C, north, S * .50, R, 22, .021)
    lat = np.degrees(np.arcsin(np.clip(p @ north, -1, 1))); la = np.degrees(np.arcsin(np.clip(n @ north, -1, 1)))
    wet = gauss(np.zeros_like(lat), lat, [(0,6,1,5.5,.50),(0,46,1,14,.50),(0,-46,1,15,.55),(0,72,1,12,.2),(0,-70,1,12,.2)]) - gauss(np.zeros_like(lat), lat, [(0,22,1,8,.34),(0,-20,1,9,.24)])
    big = fbm(p, 3.0, 5, 91, .55); mid = fbm(p, 9, 6, 92, .58); fine = fbm(p2, 42, 6, 93, .62); cell = fbm(n, 110, 5, 94, .66); wisp = fbm(p2, 16, 7, 96, .6, True)
    core = np.zeros(len(n), np.float32)
    for c, r, s in zip(C, R, S):
        if abs(s) > .5: e = (1 - n @ c) / (r * r); core += np.exp(-e * 2.2) * .55 * min(1, abs(s)) - 1.2 * np.exp(-e / .006) * (abs(s) > 1.1)
    f = wet + big * .75 + mid * .50 + core * .9 + wisp * .16 - .16; c = sm(.02, .95, f + fine * .42 + cell * .24); thin = sm(-.1, .8, f + wisp * .45) * .20
    pop = sm(.25, .6, fine + cell * .5) * sm(-.5, .1, big) * .38 * np.exp(-((np.abs(la) - 15) / 16) ** 2)  # fair-weather popcorn over the trades
    c = np.clip(np.maximum(np.maximum(c * (.80 + .20 * fine.clip(-1, 1)), thin), pop), 0, 1); save('clouds', c.reshape(N, N), 74)

def lights(N=2048):
    n = grid(N); lon, lat = lonlat(n); d = np.load(f'{TMP}/doom_d.npy'); lon2, lat2 = lon, lat
    dens = gauss(lon2, lat2, [(-76,40.5,7,3.6,1.6),(-85,41,8,4,.95),(-83,34,7,5,.7),(-96,33,6,6,.65),(-81,27.5,2,3,.9),(-119,35,4,4,1),(-122,45,3,5,.6),(-99,20,5,3,.9),(-105,40,4,4,.3),(-74,46,5,2,.6),(-46.5,-23,5,3,1.4),(-43,-21,4,4,.6),(-38,-9,4,6,.55),(-58,-34,5,3,.9),(-70.5,-33,2,4,.6),(-75,5,3,5,.65),(-67,10,5,1.6,.75),(-79,-3,3,6,.4),(-49,-17,8,6,.28),(-51,-28,4,4,.55),(-77,-11,2,4,.4),(5,50,8,4,1.5),(-2,52.5,3,3,1.2),(10,45,5,2,1),(-4,40,6,4,.6),(13,51,9,5,.75),(20,50,9,5,.6),(37,55,9,5,.6),(31,30.5,2,1.5,1.4),(31,27,1,5,.8),(35,32,2,3,1),(48,29,7,5,.8),(3,7,7,3,.65),(8,8,6,4,.35),(28,-26.5,3,2,.8),(18.5,-33.8,2,1.5,.5),(3,36,8,1.5,.6),(-7,33,2,2.5,.5),(37,-1,3,3,.25),(77,24,11,9,1),(115,32,10,9,1.2),(138,36,4,3,1.4),(107,-6.5,6,2,.8),(148,-35,6,4,.4),(-78,22,4,2,.25),(-70,18.7,2,1,.5),(-14,14,4,3,.2),(17,60,6,4,.35)])
    coast = np.exp(-np.maximum(d, 0) / .028); w = np.where(d > .001, dens * (.35 + 1.1 * coast) * np.clip(.7 + .9 * fbm(n, 22, 5, 61, .6), 0, 2.4) + .004, 0); w[lat < -55] = 0; w[lat > 68] = 0
    rng = np.random.default_rng(7); p = w ** 1.35; p /= p.sum(); img = np.zeros((N, N), np.float64); ids = rng.choice(len(p), 52000, p=p); a = rng.pareto(1.25, len(ids)) + .25; np.add.at(img.reshape(-1), ids, np.minimum(a, 26) * .55)
    big = rng.choice(len(p), 340, p=(p ** 1.25) / (p ** 1.25).sum()); hot = np.zeros((N, N)); np.add.at(hot.reshape(-1), big, rng.uniform(9, 42, len(big)))
    # roads: every town to its three nearest larger neighbours
    from scipy.spatial import cKDTree
    t = np.concatenate([big, rng.choice(len(p), 2600, p=p)]); xy = np.stack([t % N, t // N], -1).astype(float); tr = cKDTree(xy); dist, nb = tr.query(xy, k=5); im = Image.new('L', (N, N), 0); dr = ImageDraw.Draw(im)
    for i in range(len(xy)):
        for k in range(1, 4):
            if dist[i, k] < 46: dr.line([tuple(xy[i]), tuple(xy[nb[i, k]])], fill=int(70 * np.exp(-dist[i, k] / 40)), width=1)
    land = (d > .0005).reshape(N, N); road = gaussian_filter(np.asarray(im).astype(float) / 255, .55) * land
    s = gaussian_filter(img, .62) * 1.5 + gaussian_filter(hot, 1.7) * 1.5 + gaussian_filter(hot, 5) * 2.2 + gaussian_filter(img, 4) * .5 + road * .8
    save('lights', np.sqrt(1 - np.exp(-s * land * .62)) * 1.0, 80)

def moon(N=1024):
    """Three panels side by side: albedo (sqrt), dh/dqx, dh/dqy (tanh packed)."""
    M = N * 2; n = grid(M); rng = np.random.default_rng(12); h = (fbm(n, 4, 8, 31, .5) * .010 + fbm(n, 60, 5, 34, .6) * .0016).astype(np.float64)
    mare = sm(.02, .34, fbm(n, 1.7, 5, 33, .5) + .62 * np.exp(-((n[:, 0] + .35) ** 2 + (n[:, 1] - .32) ** 2) / .16) - .34 * sm(-.05, -.6, n[:, 1])); h *= 1 - .62 * mare; alb = .40 - .235 * mare + fbm(n, 9, 6, 36, .55) * .045
    ray = np.zeros(len(n)); K = 5200; r = .0052 * (1 - rng.random(K)) ** (-1 / 1.75); r = np.minimum(np.sort(r)[::-1], .20); dirs = rng.normal(size=(K, 3)); dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
    fixed = [((.18, -.62, .76), .115, 1.0), ((-.52, .10, .85), .085, .9), ((.42, .30, .86), .125, 0), ((-.10, -.18, .98), .10, 0), ((.62, -.18, .76), .07, 0), ((-.25, .60, .76), .055, .7), ((.05, .45, .89), .045, .8)]
    from scipy.spatial import cKDTree
    tr = cKDTree(n)
    def crater(c, R, fresh, age):
        nonlocal alb
        c = np.array(c) / np.linalg.norm(c); idx = np.array(tr.query_ball_point(c, R * 2.6)); 
        if len(idx) < 4: return
        v = n[idx] - c; x = np.sqrt((v * v).sum(1)) / R; an = np.arctan2(v @ np.cross(c, [0.3, .9, .1]), v @ np.cross(np.cross(c, [0.3, .9, .1]), c)); x = x * (1 + .05 * np.sin(an * 5 + R * 900) + .03 * np.sin(an * 11 + R * 300)); D = R * (.34 if R < .03 else .20 if R < .08 else .14) * age
        floor = -.78 if R > .035 else -1.0; bowl = np.where(x < 1, np.maximum(x * x * (1.0 - floor) + floor, floor if R > .035 else -2), 0); bowl = np.where(x < 1, np.maximum(floor, -1 + 1.32 * x ** (2 if R < .035 else 5)), 0); rim = .32 * np.exp(-((x - 1.0) / np.where(x < 1, .12, .34)) ** 2)
        if R > .055: bowl += .42 * np.exp(-(x / .16) ** 2)   # central peak
        if R > .06: bowl += .10 * np.sin(np.clip(x, .72, .98) * 44) * (x > .72) * (x < .98)
        h[idx] = h[idx] * (1 - .75 * sm(1.05, .8, x) * age) + D * (bowl + rim * (x < 2.5)); alb[idx] += fresh * .10 * sm(1.3, .6, x) + .015 * rim
    for R in r[r > .004]: crater(dirs[rng.integers(K)], R, 0 if rng.random() < .85 else .8, rng.uniform(.35, 1))
    for c, R, f in fixed: crater(c, R, f, 1.0)
    for c, R, f in fixed:
        if f < .6: continue
        c = np.array(c) / np.linalg.norm(c); a = np.cross(c, [0.3, .9, .1]); a /= np.linalg.norm(a); b = np.cross(c, a); an = np.arctan2(n @ b, n @ a); dd = np.arccos(np.clip(n @ c, -1, 1)) / R; q = np.stack([np.cos(an) * 7, np.sin(an) * 7, dd * .16], -1).astype(np.float32)
        ray += sm(.18, .75, fbm(q, 1.0, 5, 44 + int(R * 100), .62)) * np.exp(-dd / 5.5) * sm(.9, 1.3, dd) * f
    alb = np.clip(alb + ray * .30, .05, .8); H = h.reshape(M, M); qx, qy = [v.astype(np.float32) for v in np.meshgrid(np.linspace(-1, 1, M), np.linspace(-1, 1, M))]
    gy, gx = np.gradient(gaussian_filter(H, .55)); gx = gx * M / 2; gy = gy * M / 2; S = lambda g: .5 + .5 * np.tanh(g * 1.35)
    ds = lambda a: gaussian_filter(a, .6)[::2, ::2] if N != M else a
    out = np.stack([np.sqrt(alb.reshape(M, M)), S(gx), S(gy)], -1); im = Image.fromarray((np.clip(out, 0, 1) * 255 + .5).astype(np.uint8)); im.save(f'{TMP}/moon_full.png')
    a, x, y = [np.asarray(im)[..., i] / 255. for i in range(3)]; save('moon', np.concatenate([zoomto(a, 1024), zoomto(x, 1024), zoomto(y, 1024)], 1), 60)
def zoomto(a, k): f = a.shape[0] // k; return a[:a.shape[0] // f * f, :a.shape[1] // f * f].reshape(k, f, k, f).mean((1, 3))

def cracks(N=512):
    """Tile. Fine fracture network: hairlines over plates, as 1 - distance to the nearest edge at two scales."""
    rng = np.random.default_rng(3); y, x = np.mgrid[0:N, 0:N] / N
    from scipy.spatial import cKDTree
    def tile_noise(k, s): f = np.fft.fft2(np.random.default_rng(s).normal(size=(N, N))); q = np.fft.fftfreq(N, 1 / N); r = np.sqrt(q[:, None] ** 2 + q[None] ** 2); o = np.real(np.fft.ifft2(f * np.where(r > 0, 1 / (1 + (r / k) ** 2.2), 0))); return o / o.std()
    def spread(c, K):
        out = [c[0]]; best = np.full(len(c), 9.)
        for _ in range(K - 1): v = np.abs(c - out[-1]); v = np.minimum(v, 1 - v); best = np.minimum(best, (v * v).sum(1)); out.append(c[np.argmax(best * (.35 + .65 * rng.random(len(c))))])
        return np.array(out)
    X = x + tile_noise(5, 1) * .018 + tile_noise(24, 2) * .004; Y = y + tile_noise(5, 3) * .018 + tile_noise(24, 4) * .004; o = np.zeros((N, N))
    for K, w, g in ((22, .0085, 1.0), (130, .0042, .60), (600, .0024, .32)):
        p = rng.random((K * 12, 2)); p = spread(p, K); P = np.concatenate([p + [i, j] for i in (-1, 0, 1) for j in (-1, 0, 1)]); d, _ = cKDTree(P).query(np.stack([X.ravel(), Y.ravel()], -1), k=2); e = (d[:, 1] - d[:, 0]).reshape(N, N); o = np.maximum(o, g * np.exp(-e / w))
    save('cracks', o, 80)

if __name__ == '__main__':
    for a in sys.argv[1:] or ['earth', 'clouds', 'lights', 'moon', 'cracks']: globals()[a]()
