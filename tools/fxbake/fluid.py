"""3-D combustion/smoke solver (MAC grid, MacCormack advection, exact DCT/DST pressure solve, vorticity confinement).

Units: the cubic domain is 1 wide; arrays are [x, y, z], y up, z towards the viewer. Scalars are stored together as
q[..., C] with C = (temperature, fuel, soot). Velocities are in domain widths per second.
"""
import numpy as np, scipy.fft as sfft
from numba import njit, prange
from scipy.ndimage import gaussian_filter

T, F, S = 0, 1, 2
JIT = dict(parallel=True, fastmath=True, cache=True)


def gauss_noise(n, seed, beta=3.4, kmin=2.0, comps=1):
    """Band-limited fractal noise, zero mean, unit std."""
    rng = np.random.default_rng(seed)
    kx, ky, kz = np.fft.fftfreq(n) * n, np.fft.fftfreq(n) * n, np.fft.rfftfreq(n) * n
    k = np.sqrt(kx[:, None, None] ** 2 + ky[None, :, None] ** 2 + kz[None, None, :] ** 2)
    amp = np.where(k >= kmin, np.maximum(k, 1e-3) ** (-beta / 2), 0) * np.exp(-(k / (n * .4)) ** 4)
    out = []
    for _ in range(comps):
        f = sfft.rfftn(rng.standard_normal((n, n, n)).astype(np.float32), workers=2) * amp
        a = sfft.irfftn(f, s=(n, n, n), workers=2)
        out.append((a / a.std()).astype(np.float32))
    return out[0] if comps == 1 else out


def curl_noise(n, seed, beta=5.2, kmin=2.0):
    a = gauss_noise(n, seed, beta, kmin, 3)
    d = lambda f, ax: (np.roll(f, -1, ax) - np.roll(f, 1, ax))
    v = np.stack([d(a[2], 1) - d(a[1], 2), d(a[0], 2) - d(a[2], 0), d(a[1], 0) - d(a[0], 1)])
    return (v / np.sqrt((v ** 2).mean() * 3)).astype(np.float32)


@njit(inline='always', fastmath=True)
def _cell(x, n):
    x = min(max(x, 0.0), n - 1.001)
    i = int(x)
    return i, np.float32(x - i)


@njit(inline='always', fastmath=True)
def tri(a, x, y, z):
    i, f = _cell(x, a.shape[0]); j, g = _cell(y, a.shape[1]); k, h = _cell(z, a.shape[2])
    c00 = a[i, j, k] * (1 - h) + a[i, j, k + 1] * h
    c01 = a[i, j + 1, k] * (1 - h) + a[i, j + 1, k + 1] * h
    c10 = a[i + 1, j, k] * (1 - h) + a[i + 1, j, k + 1] * h
    c11 = a[i + 1, j + 1, k] * (1 - h) + a[i + 1, j + 1, k + 1] * h
    return (c00 * (1 - g) + c01 * g) * (1 - f) + (c10 * (1 - g) + c11 * g) * f


@njit(inline='always', fastmath=True)
def trace(uc, x, y, z, dt):
    """RK2 back-trace of a point given in cell-centre index space; velocity uc[..., 3] in cells/s."""
    i, f = _cell(x, uc.shape[0]); j, g = _cell(y, uc.shape[1]); k, h = _cell(z, uc.shape[2])
    def at(c): 
        return ((uc[i, j, k, c] * (1 - h) + uc[i, j, k + 1, c] * h) * (1 - g) + (uc[i, j + 1, k, c] * (1 - h) + uc[i, j + 1, k + 1, c] * h) * g) * (1 - f) + \
               ((uc[i + 1, j, k, c] * (1 - h) + uc[i + 1, j, k + 1, c] * h) * (1 - g) + (uc[i + 1, j + 1, k, c] * (1 - h) + uc[i + 1, j + 1, k + 1, c] * h) * g) * f
    mx, my, mz = x - .5 * dt * at(0), y - .5 * dt * at(1), z - .5 * dt * at(2)
    i, f = _cell(mx, uc.shape[0]); j, g = _cell(my, uc.shape[1]); k, h = _cell(mz, uc.shape[2])
    return x - dt * at(0), y - dt * at(1), z - dt * at(2)


@njit(**JIT)
def centre(u, v, w, uc, n, frame_v):
    for i in prange(n):
        for j in range(n):
            for k in range(n):
                uc[i, j, k, 0] = .5 * (u[i, j, k] + u[i + 1, j, k]) * n
                uc[i, j, k, 1] = (.5 * (v[i, j, k] + v[i, j + 1, k]) - frame_v) * n
                uc[i, j, k, 2] = .5 * (w[i, j, k] + w[i, j, k + 1]) * n


@njit(**JIT)
def advect_vel(a, uc, ox, oy, oz, dt, out, tmp):
    """MacCormack advection of one face component; (ox,oy,oz) = offset of a's index space from cell centres."""
    nx, ny, nz = a.shape
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                x, y, z = trace(uc, i + ox, j + oy, k + oz, dt)
                tmp[i, j, k] = tri(a, x - ox, y - oy, z - oz)
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                x, y, z = trace(uc, i + ox, j + oy, k + oz, dt)
                bx, by, bz = trace(uc, i + ox, j + oy, k + oz, -dt)
                val = tmp[i, j, k] + .5 * (a[i, j, k] - tri(tmp, bx - ox, by - oy, bz - oz))
                p, _ = _cell(x - ox, nx); q, _ = _cell(y - oy, ny); r, _ = _cell(z - oz, nz)
                lo = 1e9; hi = -1e9
                for d in range(8):
                    e = a[p + (d & 1), q + ((d >> 1) & 1), r + (d >> 2)]
                    lo = min(lo, e); hi = max(hi, e)
                out[i, j, k] = min(max(val, lo), hi)


@njit(**JIT)
def advect_q(a, uc, dt, out, tmp):
    n = a.shape[0]; C = a.shape[3]
    for i in prange(n):
        for j in range(n):
            for k in range(n):
                x, y, z = trace(uc, i, j, k, dt)
                p, f = _cell(x, n); q, g = _cell(y, n); r, h = _cell(z, n)
                for c in range(C):
                    tmp[i, j, k, c] = ((a[p, q, r, c] * (1 - h) + a[p, q, r + 1, c] * h) * (1 - g) + (a[p, q + 1, r, c] * (1 - h) + a[p, q + 1, r + 1, c] * h) * g) * (1 - f) + \
                        ((a[p + 1, q, r, c] * (1 - h) + a[p + 1, q, r + 1, c] * h) * (1 - g) + (a[p + 1, q + 1, r, c] * (1 - h) + a[p + 1, q + 1, r + 1, c] * h) * g) * f
    for i in prange(n):
        for j in range(n):
            for k in range(n):
                x, y, z = trace(uc, i, j, k, dt)
                p, _ = _cell(x, n); q, _ = _cell(y, n); r, _ = _cell(z, n)
                x, y, z = trace(uc, i, j, k, -dt)
                P, f = _cell(x, n); Q, g = _cell(y, n); R, h = _cell(z, n)
                for c in range(C):
                    b = ((tmp[P, Q, R, c] * (1 - h) + tmp[P, Q, R + 1, c] * h) * (1 - g) + (tmp[P, Q + 1, R, c] * (1 - h) + tmp[P, Q + 1, R + 1, c] * h) * g) * (1 - f) + \
                        ((tmp[P + 1, Q, R, c] * (1 - h) + tmp[P + 1, Q, R + 1, c] * h) * (1 - g) + (tmp[P + 1, Q + 1, R, c] * (1 - h) + tmp[P + 1, Q + 1, R + 1, c] * h) * g) * f
                    val = tmp[i, j, k, c] + .5 * (a[i, j, k, c] - b)
                    lo = 1e9; hi = -1e9
                    for d in range(8):
                        e = a[p + (d & 1), q + ((d >> 1) & 1), r + (d >> 2), c]
                        lo = min(lo, e); hi = max(hi, e)
                    out[i, j, k, c] = min(max(val, lo), hi)


@njit(**JIT)
def confine(u, v, w, uc, om, fo, n, eps, dt):
    """Vorticity confinement; uc is only used as a gradient source, so its units (cells/s) are divided out by n."""
    for i in prange(1, n - 1):
        for j in range(1, n - 1):
            for k in range(1, n - 1):
                a = uc[i, j + 1, k, 2] - uc[i, j - 1, k, 2] - uc[i, j, k + 1, 1] + uc[i, j, k - 1, 1]
                b = uc[i, j, k + 1, 0] - uc[i, j, k - 1, 0] - uc[i + 1, j, k, 2] + uc[i - 1, j, k, 2]
                c = uc[i + 1, j, k, 1] - uc[i - 1, j, k, 1] - uc[i, j + 1, k, 0] + uc[i, j - 1, k, 0]
                om[i, j, k, 0] = a; om[i, j, k, 1] = b; om[i, j, k, 2] = c; om[i, j, k, 3] = np.sqrt(a * a + b * b + c * c)
    s = eps * dt * .5 / n
    for i in prange(2, n - 2):
        for j in range(2, n - 2):
            for k in range(2, n - 2):
                x = om[i + 1, j, k, 3] - om[i - 1, j, k, 3]; y = om[i, j + 1, k, 3] - om[i, j - 1, k, 3]; z = om[i, j, k + 1, 3] - om[i, j, k - 1, 3]
                l = s / (np.sqrt(x * x + y * y + z * z) + 1e-4)
                fo[i, j, k, 0] = (y * om[i, j, k, 2] - z * om[i, j, k, 1]) * l
                fo[i, j, k, 1] = (z * om[i, j, k, 0] - x * om[i, j, k, 2]) * l
                fo[i, j, k, 2] = (x * om[i, j, k, 1] - y * om[i, j, k, 0]) * l
    for i in prange(2, n - 2):
        for j in range(2, n - 2):
            for k in range(2, n - 2):
                u[i, j, k] += .5 * (fo[i, j, k, 0] + fo[i - 1, j, k, 0])
                v[i, j, k] += .5 * (fo[i, j, k, 1] + fo[i, j - 1, k, 1])
                w[i, j, k] += .5 * (fo[i, j, k, 2] + fo[i, j, k - 1, 2])


@njit(**JIT)
def react(q, D, dt, burn, heat, yield_, cool4, cool1, kdiv, tign, dilute, soot_decay):
    """Burn fuel where hot, release heat/soot, cool radiatively, output the expansion rate D (1/s)."""
    n = q.shape[0]
    for i in prange(n):
        for j in range(n):
            for k in range(n):
                t, f, s = q[i, j, k, 0], q[i, j, k, 1], q[i, j, k, 2]
                b = 0.
                if f > 1e-4 and t > tign:
                    b = min(f, f * (1 - np.exp(-burn * dt)) + .02 * dt)
                f -= b; t = min(t + heat * b, 1.6); s += yield_ * b
                t -= dt * (cool4 * t * t * t * t + cool1 * t)
                d = kdiv * b / dt
                D[i, j, k] = d
                e = np.exp(-d * dt * dilute)
                s *= e * (1 - soot_decay * dt); f *= e
                q[i, j, k, 0] = max(t, 0.); q[i, j, k, 1] = max(f, 0.); q[i, j, k, 2] = max(s, 0.)


@njit(**JIT)
def buoy(v, q, dt, gt, gs, drag):
    n = q.shape[0]
    for i in prange(n):
        for j in range(1, n):
            for k in range(n):
                v[i, j, k] += dt * .5 * (gt * (q[i, j, k, 0] + q[i, j - 1, k, 0]) - gs * (q[i, j, k, 2] + q[i, j - 1, k, 2]))
    if drag > 0: v *= 1 - drag * dt


@njit(**JIT)
def diverge(u, v, w, D, r, n):
    for i in prange(n):
        for j in range(n):
            for k in range(n):
                r[i, j, k] = (u[i + 1, j, k] - u[i, j, k] + v[i, j + 1, k] - v[i, j, k] + w[i, j, k + 1] - w[i, j, k]) - D[i, j, k] / n


@njit(**JIT)
def grad(u, v, w, p, n, floor):
    for i in prange(n + 1):
        for j in range(n):
            for k in range(n):
                a = p[i, j, k] if i < n else -p[n - 1, j, k]; b = p[i - 1, j, k] if i > 0 else -p[0, j, k]
                u[i, j, k] -= a - b
    for i in prange(n):
        for j in range(n + 1):
            for k in range(n):
                if j == 0 and floor: v[i, 0, k] = 0.; continue
                a = p[i, j, k] if j < n else -p[i, n - 1, k]; b = p[i, j - 1, k] if j > 0 else -p[i, 0, k]
                v[i, j, k] -= a - b
        for j in range(n):
            for k in range(n + 1):
                a = p[i, j, k] if k < n else -p[i, j, n - 1]; b = p[i, j, k - 1] if k > 0 else -p[i, j, 0]
                w[i, j, k] -= a - b


class Fluid:
    def __init__(s, n, floor=False):
        s.n, s.floor = n, floor
        z = lambda *sh: np.zeros(sh, np.float32)
        s.u, s.v, s.w = z(n + 1, n, n), z(n, n + 1, n), z(n, n, n + 1)
        s.u1, s.v1, s.w1 = z(n + 1, n, n), z(n, n + 1, n), z(n, n, n + 1)
        s.q, s.q1, s.qt = z(n, n, n, 3), z(n, n, n, 3), z(n, n, n, 3)
        s.uc, s.fo, s.om = z(n, n, n, 3), z(n, n, n, 3), z(n, n, n, 4)
        s.D, s.r = z(n, n, n), z(n, n, n)
        k = np.arange(n)
        d2 = 2 - 2 * np.cos(np.pi * (k + 1) / n); d4 = 2 - 2 * np.cos(np.pi * (k + .5) / n)
        s.lam = -(d2[:, None, None] + (d4 if floor else d2)[None, :, None] + d2[None, None, :]).astype(np.float32)
        s.frame_v = 0.0
        a = (np.arange(n) + .5) / n
        e = np.minimum(np.minimum(a, 1 - a) / .03, 1).astype(np.float32); ey = np.ones(n, np.float32) if floor else e
        s.edge = (e[:, None, None] * ey[None, :, None] * e[None, None, :])[..., None]
        b = np.clip(1 - np.minimum(a, 1 - a) / .06, 0, 1).astype(np.float32) * .25; s.sponge = 1 - b

    def grid(s):
        a = ((np.arange(s.n) + .5) / s.n).astype(np.float32)
        return a[:, None, None], a[None, :, None], a[None, None, :]

    def add_velocity(s, vx, vy, vz):
        for f, a, ax in ((s.u, vx, 0), (s.v, vy, 1), (s.w, vz, 2)):
            sl = [slice(None)] * 3; sl[ax] = slice(1, s.n)
            lo, hi = [slice(None)] * 3, [slice(None)] * 3; lo[ax] = slice(0, s.n - 1); hi[ax] = slice(1, s.n)
            f[tuple(sl)] += .5 * (a[tuple(lo)] + a[tuple(hi)])

    def project(s):
        n = s.n; diverge(s.u, s.v, s.w, s.D, s.r, n)
        o = dict(workers=2, overwrite_x=True)
        p = sfft.dst(s.r, 2, axis=0, **o); p = sfft.dst(p, 2, axis=2, **o)
        p = sfft.dct(p, 4, axis=1, **o) if s.floor else sfft.dst(p, 2, axis=1, **o)
        p /= s.lam
        p = sfft.idct(p, 4, axis=1, **o) if s.floor else sfft.idst(p, 2, axis=1, **o)
        p = sfft.idst(p, 2, axis=2, **o); p = sfft.idst(p, 2, axis=0, **o)
        grad(s.u, s.v, s.w, p.astype(np.float32), n, s.floor)

    def vmax(s):
        return max(float(np.abs(a).max()) for a in (s.u, s.v, s.w))

    def step(s, dt, eps=.3, gt=.6, gs=0., drag=0., burn=8., heat=1., yield_=1., cool4=1., cool1=.2, kdiv=4., tign=.2, dilute=1., soot_decay=0., kappa=0., force=None):
        n = s.n
        centre(s.u, s.v, s.w, s.uc, n, s.frame_v)
        advect_q(s.q, s.uc, dt, s.q1, s.qt); s.q, s.q1 = s.q1, s.q
        advect_vel(s.u, s.uc, -.5, 0., 0., dt, s.u1, s.r_like(s.u)); advect_vel(s.v, s.uc, 0., -.5, 0., dt, s.v1, s.r_like(s.v)); advect_vel(s.w, s.uc, 0., 0., -.5, dt, s.w1, s.r_like(s.w))
        s.u, s.u1 = s.u1, s.u; s.v, s.v1 = s.v1, s.v; s.w, s.w1 = s.w1, s.w
        s.q *= s.edge
        react(s.q, s.D, dt, burn, heat, yield_, cool4, cool1, kdiv, tign, dilute, soot_decay)
        for f in (s.u, s.v, s.w):  # calm the open boundaries, or inflow there feeds itself
            for ax in range(3):
                if f.shape[ax] == n and not (ax == 1 and s.floor): sh = [1, 1, 1]; sh[ax] = n; f *= s.sponge.reshape(sh)
        if kappa: s.q[..., T] = gaussian_filter(s.q[..., T], np.sqrt(2 * kappa * dt) * n, truncate=3)  # crust cools from the outside in
        if force: force(s, dt)
        buoy(s.v, s.q, dt, gt, gs, drag)
        if eps > 0:
            centre(s.u, s.v, s.w, s.uc, n, 0.); confine(s.u, s.v, s.w, s.uc, s.om, s.fo, n, eps, dt)
        s.project()

    def r_like(s, a):
        s._tmp = getattr(s, '_tmp', {})
        return s._tmp.setdefault(a.shape, np.zeros(a.shape, np.float32))
