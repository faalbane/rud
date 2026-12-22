"""Run one fluid scene and cache its frames. Usage: sim.py <fireball|dust|plume|puff> [--n 192] [--out dir]
Each cached frame holds soot and temperature (uint8, scaled) plus the coarse screen-space velocity for motion vectors."""
import argparse, os, sys, time
os.environ.setdefault('NUMBA_NUM_THREADS', '2')
import numpy as np
from fluid import Fluid, gauss_noise, curl_noise, T, F, S

FRAMES = 64
SMAX, TMAX = 4.0, 1.6


def lumps(s, seed, count, spread, rmin, rmax, cy, flat=1.0, power=.6):
    """Union of soft balls: the clumpy charge that makes cauliflower lobes."""
    x, y, z = s.grid(); rng = np.random.default_rng(seed)
    out = np.zeros((s.n,) * 3, np.float32); vel = np.zeros((3,) + (s.n,) * 3, np.float32)
    for _ in range(count):
        d = rng.standard_normal(3); d /= np.linalg.norm(d); d[1] *= flat
        c = d * spread * rng.random() ** power; r = rng.uniform(rmin, rmax)
        g = np.clip(1.25 - np.sqrt((x - .5 - c[0]) ** 2 + (y - cy - c[1]) ** 2 + (z - .5 - c[2]) ** 2) / r, 0, 1) ** .7
        w = rng.uniform(.4, 1.0)
        m = g * w > out; out = np.where(m, g * w, out)
        sp = rng.uniform(.4, 1.6)
        for a in range(3): vel[a] = np.where(m, d[a] * sp, vel[a])
    return out, vel


class Fireball:
    """Deflagrating fuel-air cloud: fast expansion, rolling fire, black crust, then drifting smoke."""
    T_END, POW, FLOOR = 3.4, 1.55, False
    def init(self, s):
        n = s.n; fuel, vel = lumps(s, 11, 46, .108, .021, .058, .48)
        tn = gauss_noise(n, 5, 3.6, 3)
        arms, avel = lumps(s, 13, 16, .14, .010, .026, .48, power=.2)
        fuel = np.maximum(fuel, arms * .8); vel += avel * (arms > .01) * 1.3
        s.q[..., F] = fuel * (1 + .45 * gauss_noise(n, 6, 3.6, 3)).clip(.12, 2.2)
        s.q[..., T] = np.clip(.56 + .34 * tn, .16, 1.15) * (fuel > .01)
        s.q[..., S] = fuel * (.5 + .4 * gauss_noise(n, 9, 3.6, 3)).clip(.1, 2)
        cn = curl_noise(n, 7, 5.0, 3) * (fuel > .005)
        s.add_velocity(*(vel[a] * .56 + cn[a] * .5 for a in range(3)))
        self.cn = curl_noise(n, 8, 4.4, 5)
        self.t = 0
    def params(self, t):
        return dict(eps=.55 if t < .5 else .4, gt=1.25, gs=.05, burn=10., heat=1.05, yield_=10., cool4=.34, cool1=.22, kdiv=8.6, tign=.10, dilute=1., soot_decay=.03, drag=.3, kappa=.0006)
    def force(self, s, dt):
        if self.t < 1.0:  # small-scale stirring while it burns, fading out
            m = (np.clip(s.q[..., T], 0, 1) * (1 - self.t) * dt * 2.2)
            s.add_velocity(*(self.cn[a] * m for a in range(3)))
        self.t += dt
        m = s.q[..., S]; vy = .5 * (s.v[:, 1:] + s.v[:, :-1])
        s.frame_v += (float((m * vy).sum() / (m.sum() + 1e-6)) * .92 - s.frame_v) * min(1, dt * 12)


class Dust:
    """Demolition dust: pressurised burst at ground level that collapses into an outward-rolling density current."""
    T_END, POW, FLOOR = 4.2, 1.6, True
    def init(self, s):
        n = s.n; x, y, z = s.grid(); fuel, vel = lumps(s, 21, 60, .13, .02, .055, .035, .35, .5)
        s.q[..., F] = fuel * .9; s.q[..., T] = np.where(fuel > .01, .5, 0) * (1 + .3 * gauss_noise(n, 25, 3.6, 3)).clip(.4, 1.6)
        s.q[..., S] = fuel * .8
        cn = curl_noise(n, 27, 4.8, 3) * (fuel > .005)
        ang = np.arctan2(z - .5, x - .5); jets = (1 + .5 * np.sin(ang * 5 + 1) + .35 * np.sin(ang * 11 + 2.2))
        vel[0] *= jets; vel[2] *= jets
        s.add_velocity(vel[0] * .62 + cn[0] * .4, (np.abs(vel[1]) * 1.5 + .55) * (fuel > .005) * (.55 + .45 * jets) + cn[1] * .4, vel[2] * .62 + cn[2] * .4)
        self.cn = curl_noise(n, 28, 4.4, 5); self.t = 0
    def params(self, t):
        return dict(eps=.5, gt=.75, gs=.05, burn=9., heat=.35, yield_=11., cool4=.1, cool1=.55, kdiv=11., tign=.05, dilute=1., soot_decay=.04, drag=.35)
    def force(self, s, dt):
        if self.t < 1.4:
            m = np.clip(s.q[..., S], 0, 1) * (1.4 - self.t) * dt * .9
            s.add_velocity(*(self.cn[a] * m for a in range(3)))
        self.t += dt


class Plume:
    """Burning wreckage: steady pool fire feeding a dark column. Runs past its loop length so the ends can be cross-faded."""
    T_END, POW, FLOOR, WARM, EXTRA = 2.7, 1.0, True, 2.6, 16
    def init(self, s):
        n = s.n; self.t = 0; self.noise = [gauss_noise(n, 40 + i, 3.0, 3)[:, :12] for i in range(3)]
        self.cn = curl_noise(n, 48, 4.4, 7)
    def params(self, t):
        return dict(eps=.5, gt=2.3, gs=.12, burn=5.5, heat=1.2, yield_=3.2, cool4=2.0, cool1=.45, kdiv=3.6, tign=.1, dilute=1., soot_decay=.12, drag=.5)
    def force(self, s, dt):
        x, y, z = s.grid(); h = max(2, int(.03 * s.n)); h = min(h, 12)
        r = np.sqrt((x - .5) ** 2 + (z - .5) ** 2)[:, 0]
        k = 2 * np.pi * self.t / 1.35  # period divides the loop
        nz = np.roll(self.noise[0], int(self.t * s.n * .9), 0) * np.cos(k) + np.roll(self.noise[1], -int(self.t * s.n * .7), 2) * np.sin(k)
        src = np.clip(1.15 - r / .15, 0, 1)[:, None] * np.clip(.55 + .6 * nz[:, :h], 0, 1.6)
        a = min(1, dt * 26)
        for c, v in ((F, 1.0), (T, .9), (S, .35)):
            s.q[:, :h, :, c] += (src * v - s.q[:, :h, :, c]) * a * (src > .02)
        m = np.clip(s.q[..., T] + s.q[..., S] * .4, 0, 1) * dt * 1.6
        s.add_velocity(*(self.cn[a] * m for a in range(3)))
        self.t += dt


class Puff:
    """Slow, dense, endlessly folding smoke ball: lingering smoke, columns, dust walls."""
    T_END, POW, FLOOR = 6.0, 1.15, False
    def init(self, s):
        n = s.n; fuel, vel = lumps(s, 61, 70, .21, .05, .1, .5, .9, .5)
        s.q[..., S] = fuel * (1.5 + .5 * gauss_noise(n, 62, 3.2, 3)).clip(.1, 3)
        s.q[..., T] = fuel * np.clip(.5 + .45 * gauss_noise(n, 63, 4.0, 2), 0, 1.4)
        cn = curl_noise(n, 64, 5.0, 2)
        s.add_velocity(*(cn[a] * .30 + vel[a] * .16 for a in range(3)))
        self.cn = curl_noise(n, 65, 4.6, 3); self.t = 0
    def params(self, t):
        return dict(eps=.25, gt=.22, gs=0., burn=0., heat=0., yield_=0., cool4=0., cool1=.12, kdiv=0., soot_decay=.03, drag=.12)
    def force(self, s, dt):
        m = np.clip(s.q[..., S], 0, 1) * dt * .11
        s.add_velocity(*(self.cn[a] * m for a in range(3)))
        self.t += dt
        q = s.q[..., S]; vy = .5 * (s.v[:, 1:] + s.v[:, :-1])
        s.frame_v += (float((q * vy).sum() / (q.sum() + 1e-6)) - s.frame_v) * min(1, dt * 12)


SCENES = dict(fireball=Fireball, dust=Dust, plume=Plume, puff=Puff)


def save(s, d, i, dt_next):
    n, c = s.n, s.n // 48
    q8 = lambda a, m: (np.clip(a / m, 0, 1) * 255 + .5).astype(np.uint8)
    down = lambda a: a[:c * 48, :c * 48, :c * 48].reshape(48, c, 48, c, 48, c).mean((1, 3, 5)).astype(np.float32)
    w = s.q[..., S]
    sw = down(w)
    vx = down(.5 * (s.u[1:] + s.u[:-1]) * w) / (sw + 1e-5); vy = down((.5 * (s.v[:, 1:] + s.v[:, :-1]) - s.frame_v) * w) / (sw + 1e-5)
    np.savez(f'{d}/{i:03d}.npz', s=q8(np.sqrt(w), np.sqrt(SMAX)), t=q8(s.q[..., T], TMAX), sw=sw, vx=vx, vy=vy, dt=dt_next)


def main():
    p = argparse.ArgumentParser(); p.add_argument('scene'); p.add_argument('--n', type=int, default=192); p.add_argument('--out', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../.cache/fx'))
    p.add_argument('--every', type=int, default=1, help='only save every k-th frame (preview)')
    a = p.parse_args(); sc = SCENES[a.scene](); s = Fluid(a.n, sc.FLOOR); d = f'{a.out}/{a.scene}_{a.n}'; os.makedirs(d, exist_ok=True)
    sc.init(s); s.project()
    warm, extra = getattr(sc, 'WARM', 0), getattr(sc, 'EXTRA', 0)
    times = [warm + sc.T_END * ((i + 1) / FRAMES) ** sc.POW for i in range(FRAMES + extra)]
    t, t0, steps = 0., time.time(), 0
    for i, tf in enumerate(times):
        while t < tf - 1e-6:
            dt = min(.03, 4.5 / a.n / max(s.vmax(), .05), tf - t)
            if tf - t < 1.6 * dt and tf - t > dt: dt = (tf - t) / 2
            s.step(dt, force=sc.force, **sc.params(t)); t += dt; steps += 1
        nxt = (times[i + 1] if i + 1 < len(times) else tf + (tf - times[i - 1])) - tf
        if i % a.every == 0: save(s, d, i, nxt)
        print(f'[{a.scene}] frame {i} t={t:.3f} steps={steps} vmax={s.vmax():.2f} S={s.q[..., S].max():.2f}/{s.q[..., S].sum() / a.n ** 3:.4f} T={s.q[..., T].max():.2f} {time.time() - t0:.0f}s', flush=True)


if __name__ == '__main__': main()
