"""The ferns of the forest's floor and of the wood's edge (WP-2.160a). A fern is a ring of fronds from one
root, and a frond is one smooth strip along its midrib, which wears a painted frond (openKit.ts): the
leaflets are paint, the arch is the strip. Lengths in meters at scale 1, y up, the foot at 0.

A strip's corners lie across its midrib, left and right by turns, and `_OFFSET` runs from the midrib to
them: the engine turns a strip round its own midrib toward the eye, as it does a spray round its foot, so
a frond stays one strip. All shapes have the same triangles in the same order.
"""

from dataclasses import dataclass

import numpy as np

from .curves import rng, smooth, unit
from .under import GRID, UP, pack, turn

#: A strip's place in the engine's atlas (openKit.ts OPEN_SHEET).
TILES = {"shuttle": 0, "loose": 1, "tall": 2}
#: The longest arm from a midrib to a corner that a byte can hold (m); `reach` in the file.
REACH = 0.4
#: How a corner says that it is a strip's: 0.2 to the right of the midrib, -0.2 to its left.
EDGE = 0.2
#: Each form: the outer fronds and their pieces, the inner ones and theirs, the width over the near one's.
FORMS = ((12, 6, 5, 4, 1.0), (10, 3, 0, 0, 1.12), (6, 2, 0, 0, 1.5))


@dataclass
class Frond:
    root: np.ndarray
    #: Its way out (rad), how steeply it leaves the root and how far it bends over (rad), how late.
    yaw: float
    rise: float
    bend: float
    late: float
    #: How far it turns aside on its way (rad), and how it rolls.
    veer: float
    roll: float
    length: float
    width: float
    tile: int
    hue: float
    value: float
    phase: float

    def rib(self, n):
        """Its midrib in `n` pieces: points, directions and the way across it."""
        fine = 48
        s = (np.arange(fine) + 0.5) / fine
        lift = self.rise - self.bend * s**self.late
        yaw = self.yaw + self.veer * s * s
        way = np.stack([np.cos(lift) * np.cos(yaw), np.sin(lift), np.cos(lift) * np.sin(yaw)], 1)
        p = np.concatenate([self.root[None], self.root + np.cumsum(way * self.length / fine, 0)])
        at = np.linspace(0, fine, n + 1)
        # A frond bends most in its outer half: its rows stand closer there.
        at = fine * (at / fine) ** 0.9
        points = np.stack([np.interp(at, np.arange(fine + 1), p[:, k]) for k in range(3)], 1)
        mid = np.clip(at, 0.5, fine - 0.5) - 0.5
        d = unit(np.stack([np.interp(mid, np.arange(fine), way[:, k]) for k in range(3)], 1))
        y = self.yaw + self.veer * (at / fine) ** 2
        level = np.stack([-np.sin(y), np.zeros(n + 1), np.cos(y)], 1)
        face = unit(np.cross(level, d))
        face *= np.sign(face[:, 1:2].sum(0) + 1e-9)
        tilt = self.roll * np.linspace(0.3, 1, n + 1)[:, None]
        across = level * np.cos(tilt) + face * np.sin(tilt)
        return points, d, across, at / fine


def fern(key, tile, rise, bend, late=1.35, length=0.95, width=0.27, spread=0.2, root=0.035, inner=(1.25, 0.9, 0.62), uneven=0.12, veer=0.35):
    """A ring of fronds by even turns, every second one a little lower, and a few young ones inside."""
    r = rng(key)
    a = r.uniform(0, 6.28)
    out = []
    outer, _, young, _, _ = FORMS[0]
    for i in range(outer + young):
        new = i >= outer
        k, n = (i - outer, young) if new else (i, outer)
        # By the golden step, so that fewer fronds of a far form are still all round.
        yaw = a + 2 * np.pi * ((k * 5 % n if n == 12 else k) + r.uniform(-0.28, 0.28)) / n + (0.5 if new else 0)
        size = length * r.uniform(1 - uneven, 1 + uneven)
        up, over = rise + r.uniform(-spread, spread) * 0.5 - (0.16 if i % 2 else 0), bend * r.uniform(0.88, 1.12)
        if new:
            up, over, size = inner[0] + r.uniform(-0.12, 0.12), inner[1] * r.uniform(0.8, 1.2), size * inner[2]
        out.append(Frond(
            turn(yaw) * root * (0.4 if new else 1) - UP * 0.03, yaw, up, over, late, veer * r.uniform(-1, 1), r.uniform(-0.3, 0.3),
            size, width * (0.72 if new else 1) * size / length, TILES[tile], float(r.uniform(-1, 1)), float(r.uniform(-1, 1)) + (0.5 if new else 0), float(r.random()),
        ))
    return out


#: The shapes. The engine knows them by the order of their names (`FERN` in undergrowth.ts).
FERNS = {
    "fern": {
        # A shuttlecock: fronds that stand up in a vase and arch over at their tips.
        "shuttle": lambda k: fern(k, "shuttle", rise=1.36, bend=2.0, late=1.9, length=1.04, width=0.29),
        # Lower and loose: fewer that stand, wide triangular fronds that lie out to all sides.
        "loose": lambda k: fern(k, "loose", rise=1.0, bend=1.3, late=1.3, length=0.88, width=0.42, spread=0.4, inner=(1.15, 1.2, 0.72), uneven=0.18, veer=0.6),
        # Of the hollows and the wet places: long, narrow and upright, bending late.
        "tall": lambda k: fern(k, "tall", rise=1.42, bend=1.6, late=2.2, length=1.04, width=0.27, spread=0.24, inner=(1.45, 0.7, 0.7)),
    },
}


def form(fronds, k):
    """Form `k` as export.py writes it."""
    outer, pieces, young, small, wide = FORMS[k]
    near = FORMS[0][0]
    # A far form's fronds are the near one's, every so many.
    pick = [(fronds[round(i * near / outer) % near], pieces) for i in range(outer)] + [(f, small) for f in fronds[near:near + young]]
    top = max(float(f.rib(12)[0][:, 1].max()) for f in fronds)
    far = max(float(np.hypot(*f.rib(12)[0][:, (0, 2)].T).max()) for f in fronds)
    rows, index, n = [], [], 0
    for f, m in pick:
        p, d, across, s = f.rib(m)
        q = m + 1
        side = np.array([-1.0, 1.0])
        arm = (across[:, None] * side[None, :, None] * f.width * wide / 2).reshape(-1, 3)
        at = np.repeat(p, 2, 0) + arm
        face = np.repeat(unit(np.cross(across, d) * -1), 2, 0)
        face *= np.sign((face * UP).sum(1, keepdims=True) + 1e-9)
        s2, sides = np.repeat(s, 2), np.tile(side, q)
        rel = at / (far, top, far)
        # Light falls on the fern as on a soft round, and on a frond as on a low roof.
        nrm = unit(unit(rel + 1e-6) * 0.42 + UP * 0.62 + face * 0.3 + np.repeat(across, 2, 0) * sides[:, None] * 0.22)
        up = np.clip(at[:, 1] / top, 0, 1)
        ramp = 0.1 + 0.52 * smooth(0, 0.85, s2) + 0.14 * up + 0.13 * f.value
        see = 0.06 + 0.5 * smooth(0.05, 0.75, s2) + 0.16 * up
        x, y = f.tile % GRID, f.tile // GRID
        uv = np.stack([(x + np.clip(0.5 + sides / 2, 0, 1)) / GRID, (y + s2) / GRID], 1)
        rows.append(dict(
            pos=at, nrm=nrm,
            color=np.stack([np.clip(ramp, 0, 1), np.clip(see, 0, 1), np.full(2 * q, 0.5 + 0.28 * f.hue), np.full(2 * q, 0.8)], 1),
            uv=uv, card=np.concatenate([face, (EDGE * sides)[:, None]], 1),
            offset=np.concatenate([arm / REACH, np.ones((2 * q, 1))], 1),
            wind=np.stack([0.3 * s2**1.5, 0.75 * s2**1.5, 0.14 * s2**2, np.full(2 * q, f.phase)], 1),
        ))
        tri = [t for i in range(m) for t in ((2 * i, 2 * i + 1, 2 * i + 3), (2 * i, 2 * i + 3, 2 * i + 2))]
        index.append(np.array(tri) + n)
        n += 2 * q
    c = {name: np.concatenate([q[name] for q in rows]) for name in rows[0]}
    return pack(c), np.concatenate(index).ravel().astype("<u2"), {"wood": 0, "cards": len(pick)}


def build(kind, shape):
    """A fern's three forms and what the engine must know about it."""
    fronds = FERNS[kind][shape](f"{kind}-{shape}")
    made = [form(fronds, k) for k in range(len(FORMS))]
    ribs = np.concatenate([f.rib(12)[0] for f in fronds])
    about = {
        "kind": kind, "bark": "furrowed", "leaf": "fern", "plant": True, "reach": REACH,
        "height": round(float(ribs[:, 1].max()), 2), "spread": round(float(np.hypot(ribs[:, 0], ribs[:, 2]).max()), 2),
        "girth": 0.0, "clear": round(float(ribs[:, 1].min()), 2), "wood": [0, 0], "masses": [],
    }
    return {"forms": [(cols, index) for cols, index, _ in made], "about": about, "counts": [c for _, _, c in made]}
