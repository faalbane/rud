"""Tiny modelling kit on top of Blender's bmesh. Game axes throughout: +X right, +Y up, nose = -Z, metres.
Part = one bmesh with a material index per face. Model = triangle soup of finished parts + baked AO -> welded arrays."""
import math, random, json, os
import bpy, bmesh
import numpy as np
from mathutils import Vector as V, Matrix, noise
from mathutils.bvhtree import BVHTree
from ao import bake_ao

class _Lod:
    v = 0
    def __bool__(s): return s.v > 0
LOD = _Lod()       # truthy while building the far version: builders then skip small parts and use fewer segments
def set_lod(v): LOD.v = v
def seg(hi, lo): return lo if LOD else hi

# ── materials ────────────────────────────────────────────────────────────────────────────────
PAL = []; _ids = {}
def lin(c):
    if isinstance(c, str):
        c = [int(c.lstrip('#')[i:i + 2], 16) / 255 for i in (0, 2, 4)]
        return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c)
    return tuple(c)
def M(c, rough=.5, metal=0., paint=0., em=0.):
    k = (*lin(c), paint, rough, metal, em)
    if k not in _ids: _ids[k] = len(PAL); PAL.append(k)
    return _ids[k]
HEAD, TAIL, GLOW, BEACON = .25, .5, .75, 1.
PAINT = M((1, 1, 1), .28, 0, 1)            # tinted by instance colour
PAINT_MATT = M((.9, .9, .9), .5, 0, 1)
GLASS = M((.010, .013, .017), .04)         # roughness <= .06 and no paint/metal == glass for the shader
BLACK = M('#17181a', .55); PLASTIC = M('#26282b', .7); RUBBER = M('#141414', .85); GAP = M('#050506', .9)
CHROME = M('#c9ccd0', .16, 1); ALU = M('#b4b8bd', .34, 1); STEEL = M('#8a8e93', .45, 1); DSTEEL = M('#3a3d41', .55, .7)
WHITE = M('#e8e9e6', .45); LAMP = M('#ffffff', .2, 0, 0, HEAD); TAILR = M('#ff1408', .2, 0, 0, TAIL)
REDLENS = M('#7a0a0a', .18); AMBER = M('#d8790c', .25); PLATE = M('#e9e6d8', .5); UNDER = M('#0b0b0c', .9)
def glow(c, strength=.35): return M(c, strength, 0, 0, GLOW)   # radiance = colour * (12 * strength), see material

# ── parts ────────────────────────────────────────────────────────────────────────────────────
class Part:
    def __init__(s, bm=None, sharp=42):
        s.bm = bm or bmesh.new(); s.sharp = sharp
        s.m = s.bm.faces.layers.int.get('m') or s.bm.faces.layers.int.new('m')
        s.fx = s.bm.faces.layers.int.get('fx') or s.bm.faces.layers.int.new('fx')        # 1 = use stored normal
        s.n = s.bm.verts.layers.float_vector.get('n') or s.bm.verts.layers.float_vector.new('n')
    def poly(s, pts, mat=0):
        f = s.bm.faces.new([s.bm.verts.new(p) for p in pts]); f[s.m] = mat; return f
    def mat(s, m, where=None):
        for f in s.bm.faces:
            if where is None or where(f): f[s.m] = m
        return s
    def tf(s, mtx): bmesh.ops.transform(s.bm, matrix=mtx, verts=s.bm.verts); return s
    def at(s, x, y, z): return s.tf(Matrix.Translation((x, y, z)))
    def rot(s, axis, deg): return s.tf(Matrix.Rotation(math.radians(deg), 4, axis))
    def scale(s, x, y=None, z=None):
        y, z = (x if y is None else y), (x if z is None else z)
        s.tf(Matrix.Diagonal((x, y, z, 1)))
        if x * y * z < 0: bmesh.ops.reverse_faces(s.bm, faces=s.bm.faces)
        return s
    def warp(s, fn):
        for v in s.bm.verts: v.co = V(fn(*v.co))
        return s
    def fit(s, lo, hi):
        """Scale/translate the bounding box onto [lo,hi] (None keeps that axis)."""
        P = np.array([v.co[:] for v in s.bm.verts]); a, b = P.min(0), P.max(0)
        for i in range(3):
            if lo[i] is None: continue
            k = (hi[i] - lo[i]) / max(b[i] - a[i], 1e-9)
            for v in s.bm.verts: v.co[i] = lo[i] + (v.co[i] - a[i]) * k
        return s
    def join(s, o):
        me = bpy.data.meshes.new('t'); o.bm.to_mesh(me); s.bm.from_mesh(me); bpy.data.meshes.remove(me); s.__init__(s.bm, s.sharp); return s
    def copy(s): return Part(s.bm.copy(), s.sharp)
    def weld(s, d=1e-4): bmesh.ops.remove_doubles(s.bm, verts=s.bm.verts, dist=d); return s
    def fixn(s): bmesh.ops.recalc_face_normals(s.bm, faces=s.bm.faces); return s
    def bevel(s, w, n=1, ang=30, where=None, mat=-1):
        if w <= 0: return s
        s.bm.normal_update()
        e = [e for e in s.bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(ang) and (where is None or where(e))]
        fx = bmesh.ops.bevel(s.bm, geom=e, offset=w, offset_type='OFFSET', segments=n, profile=.5, affect='EDGES', clamp_overlap=True, material=-1)
        if mat >= 0:
            for f in fx['faces']: f[s.m] = mat
        return s
    def subsurf(s, levels=1, crease=None):
        """Catmull-Clark; crease(e)->0..1. Stores limit-ish smooth normals so later cuts keep perfect shading."""
        if crease:
            c = s.bm.edges.layers.float.get('crease_edge') or s.bm.edges.layers.float.new('crease_edge')
            for e in s.bm.edges: e[c] = crease(e)
        if levels:
            me = bpy.data.meshes.new('t'); s.bm.to_mesh(me); o = bpy.data.objects.new('t', me); bpy.context.collection.objects.link(o)
            md = o.modifiers.new('s', 'SUBSURF'); md.levels = md.render_levels = levels; md.use_limit_surface = True
            dg = bpy.context.evaluated_depsgraph_get(); dg.update(); b = bmesh.new(); b.from_mesh(o.evaluated_get(dg).to_mesh())
            bpy.data.objects.remove(o); bpy.data.meshes.remove(me); s.__init__(b, s.sharp)
        return s.smooth()
    def smooth(s):
        s.bm.normal_update()
        for v in s.bm.verts: v[s.n] = v.normal
        for f in s.bm.faces: f[s.fx] = 1
        return s
    # Knife-project a convex polygon along an axis and claim the faces inside it.
    def imprint(s, poly, axis, side, mat=None, inset=0., depth=0., rim=None, facing=.15, where=None):
        """axis 'x': poly in (z,y); 'y': (x,z); 'z': (x,y). side = +1/-1: only faces whose normal points that way (0 = any)."""
        ax = 'xyz'.index(axis); iu, iv = {0: (2, 1), 1: (0, 2), 2: (0, 1)}[ax]
        P = [(float(a), float(b)) for a, b in poly]
        area = sum(P[i][0] * P[(i + 1) % len(P)][1] - P[(i + 1) % len(P)][0] * P[i][1] for i in range(len(P)))
        if area < 0: P.reverse()
        lo = [min(p[k] for p in P) for k in (0, 1)]; hi = [max(p[k] for p in P) for k in (0, 1)]
        bm = s.bm; bm.normal_update()
        def cand(f):
            if side and f.normal[ax] * side < facing: return False
            if where and not where(f): return False
            u = [v.co[iu] for v in f.verts]; w = [v.co[iv] for v in f.verts]
            return min(u) < hi[0] and max(u) > lo[0] and min(w) < hi[1] and max(w) > lo[1]
        F = [f for f in bm.faces if cand(f)]; eps = 1e-5
        for i in range(len(P)):
            a, b = P[i], P[(i + 1) % len(P)]; no = [0., 0., 0.]; co = [0., 0., 0.]
            no[iu], no[iv] = a[1] - b[1], b[0] - a[0]; ln = math.hypot(no[iu], no[iv])     # inward normal for CCW
            if ln < 1e-7: continue
            no = V(no) / ln; co[iu], co[iv] = a; co = V(co); keep, cross = [], []
            for f in F:
                d = [(v.co - co).dot(no) for v in f.verts]
                if min(d) >= -eps: keep.append(f)
                elif max(d) > eps: cross.append(f)
            if cross:
                geo = list({v for f in cross for v in f.verts}) + list({e for f in cross for e in f.edges}) + cross
                r = bmesh.ops.bisect_plane(bm, geom=geo, dist=eps, plane_co=co, plane_no=no)
                for f in r['geom']:
                    if isinstance(f, bmesh.types.BMFace) and max(((v.co - co).dot(no) for v in f.verts), key=abs) > 0: keep.append(f)
            F = keep
        if depth or inset:
            r = bmesh.ops.inset_region(bm, faces=F, thickness=max(inset, 1e-4), depth=-depth, use_even_offset=True, use_boundary=True)
            for f in r['faces']:
                if rim is not None: f[s.m] = rim
                if depth: f[s.fx] = 0
        if mat is not None:
            for f in F: f[s.m] = mat
        return F
    def line(s, pts, axis, side, w=.012, mat=None, **k):
        """Panel gap: thin imprinted strips along a 2D polyline."""
        if LOD: return
        for a, b in zip(pts, pts[1:]):
            d = V((b[0] - a[0], b[1] - a[1])); n = V((-d.y, d.x)).normalized() * w / 2
            s.imprint([(a[0] + n.x, a[1] + n.y), (b[0] + n.x, b[1] + n.y), (b[0] - n.x, b[1] - n.y), (a[0] - n.x, a[1] - n.y)], axis, side, GAP if mat is None else mat, **k)
    def kill(s, faces): bmesh.ops.delete(s.bm, geom=[f for f in faces if f.is_valid], context='FACES'); return s

def arr(p):
    """Triangle soup (P Nx3x3, N Nx3x3, m N) with area-weighted normals split at p.sharp."""
    bm = p.bm; bm.normal_update(); bm.faces.ensure_lookup_table(); lim = math.cos(math.radians(p.sharp))
    area = [f.calc_area() for f in bm.faces]; bm.faces.index_update(); P, N, m = [], [], []
    def cn(l):
        f = l.face
        if f[p.fx]: n = l.vert[p.n]; return n.normalized() if n.length > .1 else f.normal
        n = V((0, 0, 0)); fn = f.normal
        for g in l.vert.link_faces:
            if g.normal.dot(fn) > lim: n += g.normal * area[g.index]
        return n.normalized() if n.length > 1e-12 else fn
    for t in bm.calc_loop_triangles():
        P.append([l.vert.co[:] for l in t]); N.append([cn(l)[:] for l in t]); m.append(t[0].face[p.m])
    return np.array(P, np.float32).reshape(-1, 3, 3), np.array(N, np.float32).reshape(-1, 3, 3), np.array(m, np.int32)

class Model:
    def __init__(s, name): s.name = name; s.P, s.N, s.C, s.S, s.K = [], [], [], [], []
    def add(s, p, mirror=False, tint=None, spots=None, lock=False):
        """spots: list of matrices to instance the part at. lock: the packer's simplifier must keep it. tint(P,N)->multiplier broadcastable to (n,3,3)."""
        P, N, m = arr(p); p.bm.free()
        if not len(P): return s
        pal = np.array(PAL, np.float32)[m]
        for mt in spots or [None]:
            Q, R = P, N
            if mt is not None:
                a = np.array(mt)[:3, :3]; Q = (P @ a.T + np.array(mt)[:3, 3]).astype(np.float32)
                R = N @ np.linalg.inv(a); R = (R / np.maximum(np.linalg.norm(R, axis=-1, keepdims=True), 1e-9)).astype(np.float32)
                if np.linalg.det(a) < 0: Q, R = Q[:, ::-1], R[:, ::-1]
            for mi in ((0, 1) if mirror else (0,)):
                if mi: Q, R = (Q * [-1, 1, 1])[:, ::-1], (R * [-1, 1, 1])[:, ::-1]
                C = np.repeat(pal[:, None, :3], 3, 1)
                if tint is not None: C = C * tint(Q, R)
                s.P.append(np.asarray(Q, np.float32)); s.N.append(np.asarray(R, np.float32)); s.C.append(C.astype(np.float32)); s.S.append(np.repeat(pal[:, None, 3:], 3, 1)); s.K.append(np.full((len(Q), 3, 1), lock))
        return s
    def raw(s, P, N, C, surf):
        """Append ready-made triangles: P,N,C (n,3,3); surf = (paint, rough, metal, code)."""
        n = len(P); s.P.append(P.astype(np.float32)); s.N.append(N.astype(np.float32)); s.C.append(C.astype(np.float32)); s.S.append(np.broadcast_to(np.array(surf, np.float32), (n, 3, 4)).copy()); s.K.append(np.zeros((n, 3, 1), bool)); return s
    def soup(s): return [np.concatenate(a) for a in (s.P, s.N, s.C, s.S, s.K)]
    def finish(s, ao=1.2, ground=True, grade=None, gain=1., extra=None):
        P, N, C, S, K = s.soup()
        ok = np.linalg.norm(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]), axis=1) > 2e-8; P, N, C, S, K = P[ok], N[ok], C[ok], S[ok], K[ok]
        A = bake_ao(P, N, ao, ground, gain, extra)
        if grade: C, S, A = grade(P, N, C, S, A)
        q = lambda x: np.clip(np.round(x * 255), 0, 255).astype(np.uint8)
        n = len(P) * 3; ext = P.reshape(-1, 3).max(0) - P.reshape(-1, 3).min(0); st = ext.max() / 60000
        key = np.concatenate([np.round(P.reshape(n, 3) / st).astype(np.int32), np.round(N.reshape(n, 3) * 120).astype(np.int32),
                              q(C.reshape(n, 3)).astype(np.int32), q(A.reshape(n, 1)).astype(np.int32), q(S.reshape(n, 4)).astype(np.int32), K.reshape(n, 1).astype(np.int32)], 1)
        _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1).astype(np.uint32)
        return dict(P=P.reshape(n, 3)[first], N=N.reshape(n, 3)[first], C=np.concatenate([q(C.reshape(n, 3)), q(A.reshape(n, 1))], 1)[first],
                    S=q(S.reshape(n, 4))[first], K=K.reshape(n)[first].astype(np.uint8), I=inv)

# ── primitives ───────────────────────────────────────────────────────────────────────────────
def box(w, h, d, mat, bev=0., n=1, sharp=42):
    p = Part(sharp=sharp); r = bmesh.ops.create_cube(p.bm, size=1); p.mat(mat); p.scale(w, h, d)
    return p.bevel(bev if not LOD else 0, n)
def prism(poly, w, mat, axis='x', bev=0., n=1, sharp=42):
    """Extrude a 2D outline symmetrically along axis. axis 'x': outline in (z,y); 'y': (x,z); 'z': (x,y)."""
    f = {'x': lambda a, b, t: (t, b, a), 'y': lambda a, b, t: (a, t, b), 'z': lambda a, b, t: (a, b, t)}[axis]
    p = Part(sharp=sharp); A = [p.bm.verts.new(f(a, b, -w / 2)) for a, b in poly]; B = [p.bm.verts.new(f(a, b, w / 2)) for a, b in poly]
    p.bm.faces.new(A); p.bm.faces.new(B[::-1])
    for i in range(len(A)): j = (i + 1) % len(A); p.bm.faces.new((A[i], B[i], B[j], A[j]))
    p.mat(mat); p.fixn(); return p.bevel(bev if not LOD else 0, n)
def lathe(prof, n, mats, axis='y', arc=(0, 360), sharp=42, phase=0., sq=None):
    """prof: [(radius, height)...] revolved about axis. mats: one index or one per strip. Normal points outward when height increases."""
    p = Part(sharp=sharp); full = abs(arc[1] - arc[0]) >= 360; rings = []; k = n if full else n + 1
    for r, h in prof:
        if r < 1e-6: rings.append([p.bm.verts.new((0, h, 0))] * k); continue
        ring = []
        for i in range(k):
            a = math.radians(arc[0] + (arc[1] - arc[0]) * i / n) + phase; rr = r * (sq(a) if sq else 1); ring.append(p.bm.verts.new((rr * math.sin(a), h, rr * math.cos(a))))
        rings.append(ring)
    for j in range(len(prof) - 1):
        m = mats if isinstance(mats, int) else mats[j]
        for i in range(n):
            i2 = (i + 1) % k; q = []
            for v in (rings[j][i], rings[j][i2], rings[j + 1][i2], rings[j + 1][i]):
                if v not in q: q.append(v)
            if len(q) > 2: f = p.bm.faces.new(q); f[p.m] = m
    if axis == 'x': p.tf(Matrix(((0, 1, 0, 0), (1, 0, 0, 0), (0, 0, -1, 0), (0, 0, 0, 1))))
    if axis == 'z': p.tf(Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1))))
    return p
def cyl(r, h, n, mat, axis='y', cap=None, bev=0., r2=None):
    r2 = r if r2 is None else r2; c = mat if cap is None else cap; b = bev if not LOD else 0
    if b: return lathe([(0, -h / 2), (r - b, -h / 2), (r, -h / 2 + b), (r2, h / 2 - b), (r2 - b, h / 2), (0, h / 2)], n, [c, c, mat, c, c], axis)
    return lathe([(0, -h / 2), (r, -h / 2), (r2, h / 2), (0, h / 2)], n, [c, mat, c], axis)
def sphere(r, nu, nv, mat): return lathe([(r * math.sin(math.pi * i / nv), -r * math.cos(math.pi * i / nv)) for i in range(nv + 1)], nu, mat, sharp=80)
def tube(path, r, n, mat, cap=True, up=(0, 1, 0), sharp=60, sx=1.):
    """Sweep an n-gon along a polyline. r may be a list. sx squashes the section sideways."""
    path = [V(q) for q in path]; r = r if isinstance(r, (list, tuple)) else [r] * len(path); p = Part(sharp=sharp); rings = []; u = V(up)
    for i, c in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized(); s = t.cross(u)
        s = s.normalized() if s.length > 1e-3 else t.orthogonal().normalized(); u = s.cross(t).normalized()
        rings.append([p.bm.verts.new(c + (s * math.cos(a) * sx + u * math.sin(a)) * r[i]) for a in (2 * math.pi * (k + .5) / n for k in range(n))])
    for A, B in zip(rings, rings[1:]):
        for k in range(n): f = p.bm.faces.new((B[k], B[(k + 1) % n], A[(k + 1) % n], A[k])); f[p.m] = mat
    if cap and n > 2:
        for R in (rings[0], rings[-1][::-1]): f = p.bm.faces.new(R); f[p.m] = mat
    return p
def grid(fn, nu, nv, mat, sharp=80, two=False):
    """Surface fn(u,v)->xyz, u,v in 0..1. Normal = dv x du... flip with two or reversed(u). two=True adds the back side."""
    p = Part(sharp=sharp); vs = [[p.bm.verts.new(fn(i / nu, j / nv)) for i in range(nu + 1)] for j in range(nv + 1)]
    for j in range(nv):
        for i in range(nu): f = p.bm.faces.new((vs[j][i], vs[j][i + 1], vs[j + 1][i + 1], vs[j + 1][i])); f[p.m] = mat if isinstance(mat, int) else mat(i, j)
    if two:
        q = p.copy(); bmesh.ops.reverse_faces(q.bm, faces=q.bm.faces); p.join(q)
    return p
def torus(R, r, n, k, mat, axis='y', arc=(0, 360)):
    return lathe([(R + r * math.sin(a), -r * math.cos(a)) for a in (2 * math.pi * i / k for i in range(k + 1))], n, mat, axis, arc, sharp=80).weld()
def ico(r, sub, mat, sharp=80):
    p = Part(sharp=sharp); bmesh.ops.create_icosphere(p.bm, subdivisions=sub, radius=r); return p.mat(mat)
def T(x=0, y=0, z=0, rx=0, ry=0, rz=0, s=1.):
    s = s if isinstance(s, tuple) else (s, s, s); R = lambda a, d: Matrix.Rotation(math.radians(d), 4, a)
    return Matrix.Translation((x, y, z)) @ R('Y', ry) @ R('X', rx) @ R('Z', rz) @ Matrix.Diagonal((*s, 1))
def ring_pts(cx, cy, r, n, a0=0, a1=360, full=True):
    k = n if full else n + 1; return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(k)]
def rect(x0, y0, x1, y1): return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
def curve(keys):
    """Monotone cubic through [(x, value|tuple)...] -> callable."""
    from scipy.interpolate import PchipInterpolator
    x = [k[0] for k in keys]; y = np.array([k[1] for k in keys], float)
    if len(x) == 2: return lambda t: y[0] + (y[1] - y[0]) * min(max((t - x[0]) / (x[1] - x[0]), 0), 1)
    f = PchipInterpolator(x, y); return lambda t: f(min(max(t, x[0]), x[-1]))
def fbm(P, scale, oct=3, seed=0.):
    """Vectorised-ish fractal noise in [-1,1] for (...,3) arrays."""
    Q = P.reshape(-1, 3); u, inv = np.unique(np.round(Q, 3), axis=0, return_inverse=True)
    o = V((seed * 13.1, seed * 7.7, seed * 3.3)); r = np.array([noise.fractal(V(p) * scale + o, .6, 2.1, oct) for p in u.tolist()], np.float32)
    return np.clip(r[inv.reshape(-1)], -1.4, 1.4).reshape(P.shape[:-1])
