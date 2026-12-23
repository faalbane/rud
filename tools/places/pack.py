"""The other half of unpack() in src/sim/places/land.ts: an adaptive binary range coder (the published LZMA one), written from its description."""
import base64
import numpy as np


class Coder:
    def __init__(self):
        self.low, self.range, self.cache, self.held, self.out, self.p = 0, 0xFFFFFFFF, 0, 1, bytearray(), [1024] * 640

    def _shift(self):
        if self.low < 0xFF000000 or self.low > 0xFFFFFFFF:
            carry = self.low >> 32
            for k in range(self.held):
                self.out.append(((self.cache if k == 0 else 0xFF) + carry) & 0xFF)
            self.held, self.cache = 0, (self.low >> 24) & 0xFF
        self.held += 1
        self.low = (self.low & 0x00FFFFFF) << 8

    def bit(self, c, b):
        bound = (self.range >> 11) * self.p[c]
        if not b:
            self.range = bound
            self.p[c] += (2048 - self.p[c]) >> 5
        else:
            self.low += bound
            self.range -= bound
            self.p[c] -= self.p[c] >> 5
        while self.range < 0x1000000:
            self.range = (self.range << 8) & 0xFFFFFFFF
            self._shift()

    def delta(self, base, c, d):
        o = base + c * 40
        self.bit(o, d != 0)
        if d == 0:
            return
        self.bit(o + 1, d < 0)
        m = 1
        while m < 200:
            more = abs(d) > m
            self.bit(o + 2 + min(m, 36), more)
            if not more:
                break
            m += 1

    def done(self):
        for _ in range(5):
            self._shift()
        return bytes(self.out)


def smooth(c, a, base):
    n = a.shape[0]
    a = a.astype(int)
    for j in range(n):
        for i in range(n):
            w = a[j, i - 1] if i else a[j - 1, i] if j else 0
            u = a[j - 1, i] if j else w
            q = a[j - 1, i - 1] if i and j else w
            hi, lo = max(w, u), min(w, u)
            guess = lo if q >= hi else hi if q <= lo else w + u - q
            busy = abs(w - q) + abs(u - q)
            c.delta(base, 0 if busy == 0 else 1 if busy < 12 else 2, int(a[j, i] - guess))


def pack(shore, height, cover):
    """Three 128 x 128 arrays, [row, column]: shore in units of 2 m (-127..127), height in units of 2 m (0..255), cover 0..6. Returns text."""
    c = Coder()
    smooth(c, shore, 0)
    smooth(c, height, 120)
    n = cover.shape[0]
    v = cover.astype(int)
    for j in range(n):
        for i in range(n):
            w, u, k = (v[j, i - 1] if i else 0), (v[j - 1, i] if j else 0), v[j, i]
            same = 1 if w == u else 0
            c.bit(240 + w * 2 + same, k != w)
            if k == w:
                continue
            if not same:
                c.bit(260 + u, k != u)
                if k == u:
                    continue
            t = 1
            for b in (2, 1, 0):
                x = (k >> b) & 1
                c.bit(280 + w * 8 + t, x)
                t = t * 2 + x
    return base64.b64encode(c.done()).decode()
