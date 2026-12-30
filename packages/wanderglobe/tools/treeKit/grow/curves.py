"""Small helpers: seeded draws and smooth curves."""

import hashlib

import numpy as np


def rng(*key):
    """A stream of its own for every key: adding one never moves another."""
    h = hashlib.sha256("/".join(map(str, key)).encode()).digest()
    return np.random.Generator(np.random.PCG64(int.from_bytes(h[:8], "little")))


def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def smooth(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Curve:
    """A centripetal-ish Catmull-Rom curve through joints, with a radius along it."""

    def __init__(self, joints, radii):
        self.p = np.asarray(joints, float)
        self.r = np.asarray(radii, float)
        d = np.linalg.norm(np.diff(self.p, axis=0), axis=1)
        self.t = np.concatenate([[0], np.cumsum(np.maximum(d, 1e-6))])
        self.length = float(self.t[-1])
        self._rows = {}

    def at(self, s):
        """Point, direction and radius at share `s` (0..1) of the length."""
        x = float(np.clip(s, 0, 1)) * self.length
        i = int(np.clip(np.searchsorted(self.t, x, "right") - 1, 0, len(self.p) - 2))
        h = self.t[i + 1] - self.t[i]
        u = (x - self.t[i]) / h
        m0, m1 = self._slope(i), self._slope(i + 1)
        a, b = self.p[i], self.p[i + 1]
        u2, u3 = u * u, u * u * u
        p = (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * h * m0 + (3 * u2 - 2 * u3) * b + (u3 - u2) * h * m1
        d = (6 * u2 - 6 * u) / h * (a - b) + (3 * u2 - 4 * u + 1) * m0 + (3 * u2 - 2 * u) * m1
        e = u * u * (3 - 2 * u)
        return p, unit(d), float(self.r[i] * (1 - e) + self.r[i + 1] * e)

    def _slope(self, i):
        n = len(self.p)
        if i == 0:
            return (self.p[1] - self.p[0]) / (self.t[1] - self.t[0])
        if i == n - 1:
            return (self.p[-1] - self.p[-2]) / (self.t[-1] - self.t[-2])
        return (self.p[i + 1] - self.p[i - 1]) / (self.t[i + 1] - self.t[i - 1])

    def sample(self, n):
        """n points evenly along it, with directions and radii; kept, for they are asked for often."""
        if n not in self._rows:
            rows = [self.at(s) for s in np.linspace(0, 1, n)]
            self._rows[n] = tuple(np.array([r[k] for r in rows]) for k in range(3))
        return self._rows[n]
