"""Small modelling kit on top of Blender's bmesh, only what the ship needs. Game axes: +X right, +Y up, nose = -Z, metres. Own work.
A Part is one bmesh with a material index per face; a Model collects finished parts as triangle soup with position, normal, colour, surface, texture coordinate and part number."""
import math, numpy as np, bpy, bmesh
from mathutils import Vector as V, Matrix, noise
from mathutils.bvhtree import BVHTree

PAL = []; _ids = {}
def lin(c):
    if not isinstance(c, str): return tuple(c)
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in (int(c.lstrip('#')[i:i + 2], 16) / 255 for i in (0, 2, 4)))
def M(c, rough=.5, metal=0., mode=0.):
    """Colour (hex or linear), roughness, metalness. mode 0 = the vertex carries the colour, .5 = bell texture, 1 = hull texture."""
    k = (*lin(c), rough, metal, mode)
    if k not in _ids: _ids[k] = len(PAL); PAL.append(k)
    return _ids[k]

class Part:
    def __init__(s, bm=None, sharp=42): s.bm = bm or bmesh.new(); s.sharp = sharp; s.m = s.bm.faces.layers.int.get('m') or s.bm.faces.layers.int.new('m')
    def mat(s, m):
        for f in s.bm.faces: f[s.m] = m
        return s
    def tf(s, mtx): bmesh.ops.transform(s.bm, matrix=mtx, verts=s.bm.verts); return s
    def at(s, x, y, z): return s.tf(Matrix.Translation((x, y, z)))
    def rot(s, axis, deg): return s.tf(Matrix.Rotation(math.radians(deg), 4, axis))
    def scale(s, x, y, z):
        s.tf(Matrix.Diagonal((x, y, z, 1)))
        if x * y * z < 0: s.flip()
        return s
    def flip(s): bmesh.ops.reverse_faces(s.bm, faces=s.bm.faces); return s
    def join(s, o):
        me = bpy.data.meshes.new('t'); o.bm.to_mesh(me); s.bm.from_mesh(me); bpy.data.meshes.remove(me); s.__init__(s.bm, s.sharp); return s
    def copy(s): return Part(s.bm.copy(), s.sharp)
    def fixn(s): bmesh.ops.recalc_face_normals(s.bm, faces=s.bm.faces); return s
    def bevel(s, w, n=1):
        s.bm.normal_update(); e = [e for e in s.bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > .52]
        if w > 0: bmesh.ops.bevel(s.bm, geom=e, offset=w, offset_type='OFFSET', segments=n, profile=.5, affect='EDGES', clamp_overlap=True, material=-1)
        return s

def soup(p):
    """Triangles with area-weighted corner normals, split where faces meet at more than p.sharp degrees."""
    bm = p.bm; bm.normal_update(); lim = math.cos(math.radians(p.sharp)); bm.faces.index_update(); bm.faces.ensure_lookup_table(); area = [f.calc_area() for f in bm.faces]; P, N, m = [], [], []
    def cn(l):
        n = V((0, 0, 0)); fn = l.face.normal
        for g in l.vert.link_faces:
            if g.normal.dot(fn) > lim: n += g.normal * area[g.index]
        return n.normalized() if n.length > 1e-12 else fn
    for t in bm.calc_loop_triangles(): P.append([l.vert.co[:] for l in t]); N.append([cn(l)[:] for l in t]); m.append(t[0].face[p.m])
    return np.array(P, float).reshape(-1, 3, 3), np.array(N, float).reshape(-1, 3, 3), np.array(m, int)

class Model:
    """P, N (n,3,3); C colour (n,3,3); S rough, metal, mode, tear (n,3,4); U (n,3,2); I part number (n,3,1)."""
    def __init__(s): s.a = [[] for _ in range(6)]
    def raw(s, *a):
        for l, x in zip(s.a, a): l.append(np.asarray(x, float))
        return s
    def add(s, p, part=0, uv=None, tint=None, tear=0.):
        P, N, m = soup(p); p.bm.free()
        if not len(P): return s
        pal = np.array(PAL, float)[m]; C = np.repeat(pal[:, None, :3], 3, 1); S = np.concatenate([np.repeat(pal[:, None, 3:], 3, 1), np.full((len(P), 3, 1), tear)], 2)
        if tint is not None: C = C * tint(P, N)
        return s.raw(P, N, C, S, np.zeros((len(P), 3, 2)) if uv is None else uv(P, N), np.full((len(P), 3, 1), part))
    def soup(s): return [np.concatenate(l) for l in s.a]

# ── shapes ───────────────────────────────────────────────────────────────────────────
def box(w, h, d, mat, bev=0., n=1, sharp=42): p = Part(sharp=sharp); bmesh.ops.create_cube(p.bm, size=1); return p.mat(mat).scale(w, h, d).bevel(bev, n)
def prism(poly, w, mat, axis='z', sharp=42):
    """A 2D outline extruded about the middle. axis 'x': outline in (z,y); 'y': (x,z); 'z': (x,y)."""
    f = {'x': lambda a, b, t: (t, b, a), 'y': lambda a, b, t: (a, t, b), 'z': lambda a, b, t: (a, b, t)}[axis]; p = Part(sharp=sharp); A = [p.bm.verts.new(f(a, b, -w / 2)) for a, b in poly]; B = [p.bm.verts.new(f(a, b, w / 2)) for a, b in poly]; p.bm.faces.new(A); p.bm.faces.new(B[::-1])
    for i in range(len(A)): j = (i + 1) % len(A); p.bm.faces.new((A[i], B[i], B[j], A[j]))
    return p.mat(mat).fixn()
def lathe(prof, n, mats, arc=(0, 360), sharp=42):
    """[(radius, z), ...] turned about the z axis. mats: one index or one per strip. Normals point outwards when z increases."""
    p = Part(sharp=sharp); full = abs(arc[1] - arc[0]) >= 360; k = n if full else n + 1; R = []
    for r, z in prof: R.append([p.bm.verts.new((0, 0, z))] * k if r < 1e-6 else [p.bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for a in (math.radians(arc[0] + (arc[1] - arc[0]) * i / n) for i in range(k))])
    for j in range(len(prof) - 1):
        for i in range(n):
            q = []
            for v in (R[j][i], R[j][(i + 1) % k], R[j + 1][(i + 1) % k], R[j + 1][i]):
                if v not in q: q.append(v)
            if len(q) > 2: f = p.bm.faces.new(q); f[p.m] = mats if isinstance(mats, int) else mats[j]
    return p
def cyl(r, h, n, mat, bev=0., r2=None):
    r2 = r if r2 is None else r2
    return lathe([(0, -h / 2), (r - bev, -h / 2), (r, -h / 2 + bev), (r2, h / 2 - bev), (r2 - bev, h / 2), (0, h / 2)] if bev else [(0, -h / 2), (r, -h / 2), (r2, h / 2), (0, h / 2)], n, mat)
def ball(r, nu, nv, mat): return lathe([(r * math.sin(math.pi * i / nv), -r * math.cos(math.pi * i / nv)) for i in range(nv + 1)], nu, mat, sharp=80)
def torus(R, r, n, k, mat): return lathe([(R + r * math.sin(a), -r * math.cos(a)) for a in (2 * math.pi * i / k for i in range(k + 1))], n, mat, sharp=80)
def tube(path, r, n, mat, sharp=60):
    path = [V(q) for q in path]; r = r if isinstance(r, (list, tuple)) else [r] * len(path); p = Part(sharp=sharp); R = []; u = V((0, 1, .01))
    for i, c in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized(); s = t.cross(u); s = s.normalized() if s.length > 1e-3 else t.orthogonal().normalized(); u = s.cross(t).normalized(); R.append([p.bm.verts.new(c + (s * math.cos(a) + u * math.sin(a)) * r[i]) for a in (2 * math.pi * (k + .5) / n for k in range(n))])
    for A, B in zip(R, R[1:]):
        for k in range(n): p.bm.faces.new((B[k], B[(k + 1) % n], A[(k + 1) % n], A[k]))
    p.bm.faces.new(R[0]); p.bm.faces.new(R[-1][::-1]); return p.mat(mat).fixn()

def fbm(P, scale, oct=3, seed=0.):
    """Fractal noise in about [-1, 1] at (..., 3) points."""
    Q = np.round(np.asarray(P, float).reshape(-1, 3), 3); u, inv = np.unique(Q, axis=0, return_inverse=True); o = V((seed * 13.1, seed * 7.7, seed * 3.3))
    return np.clip(np.array([noise.fractal(V(p) * scale + o, .6, 2.1, oct) for p in u.tolist()]), -1.4, 1.4)[inv.reshape(-1)].reshape(np.shape(P)[:-1])

# ── how much sky a point sees ────────────────────────────────────────────────────────
def tree(P): return BVHTree.FromPolygons(P.reshape(-1, 3).tolist(), np.arange(len(P) * 3).reshape(-1, 3).tolist())
def openness(bvh, pts, nrm, reach, rays=32):
    """Cosine-weighted share of rays that get away further than `reach`; near hits count more."""
    i = np.arange(rays) + .5; ph = i * 2.399963; q = i / rays; D = np.stack([np.cos(ph) * np.sqrt(q), np.sin(ph) * np.sqrt(q), np.sqrt(1 - q)], 1); out = np.ones(len(pts)); cast = bvh.ray_cast
    for j in range(len(pts)):
        n = nrm[j]; a = np.array([0, 1., 0]) if abs(n[1]) < .9 else np.array([1., 0, 0]); t = np.cross(a, n); t /= max(np.linalg.norm(t), 1e-9); W = D[:, :1] * t + D[:, 1:2] * np.cross(n, t) + D[:, 2:] * n; o = V(pts[j] + n * .006); occ = 0.
        for d in W:
            h = cast(o, V(d), reach)[3]
            if h is not None: x = 1 - h / reach; occ += x * (2 - x)
        out[j] = 1 - occ / rays
    return out
