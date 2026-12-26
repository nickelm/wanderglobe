"""An art check: a cottage and a shop put together from the kit, bent, and rendered.

    /opt/blender-venv/bin/python tools/settlementKit/assemble.py --out /tmp/kit [--what cottage,shop]

The grammar that builds the game's houses is TypeScript (src/world/settlements/grown/); this file
follows the same recipe (README.md) in as few lines as show whether the joints close.
"""

import argparse
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True

import numpy as np

from kit import export, lib, parts
from kit.scene import Scene, figure, join, matrix, place

SIDES = {"front": 0.0, "right": math.pi / 2, "back": math.pi, "left": -math.pi / 2}


class House:
    """Frame: x along the ridge, y up from the floor, z toward the front."""

    def __init__(self, length, width, eaves, pitch, drop, lod=0):
        self.L, self.W, self.H, self.pitch, self.drop, self.lod = length, width, eaves, pitch, drop, lod
        self.top = eaves + width / 2 * math.tan(pitch)
        self.out = []
        self.cache = {}

    def put(self, pid, m, scale=(1, 1, 1), tint=None):
        if pid not in self.cache:
            self.cache[pid] = export.build_part(pid)[self.lod]
        mesh = dict(place(self.cache[pid], m @ np.diag([*scale, 1.0])))
        self.out.append(mesh)

    def wall(self, side, s, y, off=0.0):
        """Where a wall-like part stands: s m from the left end of a side, seen from outside."""
        half = (self.L if side in ("front", "back") else self.W) / 2
        deep = (self.W if side in ("front", "back") else self.L) / 2
        return matrix(ry=SIDES[side]) @ matrix((s - half, y, deep + off))

    def bays(self, side):
        run = self.L if side in ("front", "back") else self.W
        n = max(1, round(run / lib.BAY))
        return [((i + 0.5) * run / n, run / n / lib.BAY) for i in range(n)]

    def story(self, y, h, kinds, jetty=0.0):
        for side in SIDES:
            kind = kinds.get(side, kinds["front"])
            for s, k in self.bays(side):
                self.put(kind, self.wall(side, s, y), (k, h / 2.5, 1))
        for n in range(4):
            x, z = ((1, 1), (1, -1), (-1, -1), (-1, 1))[n]
            self.put("corner-post", matrix((x * self.L / 2, y, z * self.W / 2), ry=n * math.pi / 2), (1, h / 2.5, 1))

    def base(self):
        k = self.drop / 0.6
        for side in SIDES:
            for s, w in self.bays(side):
                self.put("plinth-bay", self.wall(side, s, -self.drop), (w, k, 1))
        for n in range(4):
            x, z = ((1, 1), (1, -1), (-1, -1), (-1, 1))[n]
            self.put("plinth-corner", matrix((x * self.L / 2, -self.drop, z * self.W / 2), ry=n * math.pi / 2), (1, k, 1))

    def roof(self, kind="thatch", gable=0.6):
        info = lib.PARTS
        eave, field = info[f"{kind}-eave"], info[f"{kind}-field"]
        drop = -eave.anchors["wall"][2]
        length = self.W / 2 / math.cos(self.pitch)
        start = eave.size[2] - drop
        n = max(1, round((length - start) / field.size[2]))
        step = (length - start) / n
        reach = self.L / 2 + gable
        cols = max(1, round(2 * reach / lib.BAY))
        k = 2 * reach / cols / lib.BAY
        for ry in (0.0, math.pi):
            slope = lambda x, q: matrix(ry=ry) @ matrix(
                (x, self.H + q * math.sin(self.pitch), self.W / 2 - q * math.cos(self.pitch)), rx=self.pitch)
            for c in range(cols):
                x = -reach + (c + 0.5) * 2 * reach / cols
                self.put(f"{kind}-eave", slope(x, -drop), (k, 1, 1))
                for i in range(n):
                    self.put(f"{kind}-field", slope(x, start + i * step), (k, 1, step / field.size[2]))
            for x in (-reach, reach):
                self.put(f"{kind}-verge-foot", slope(x, -drop))
                for i in range(n):
                    self.put(f"{kind}-verge", slope(x, start + i * step), (1, 1, step / 1.2))
        run = 2 * reach - 0.8
        m = max(1, round(run / lib.BAY))
        for c in range(m):
            self.put(f"{kind}-ridge", matrix((-run / 2 + (c + 0.5) * run / m, self.top, 0)), (run / m / lib.BAY, 1, 1))
        self.put(f"{kind}-ridge-end", matrix((reach, self.top, 0)))
        self.put(f"{kind}-ridge-end", matrix((-reach, self.top, 0), ry=math.pi))
        rise = self.top - self.H
        for side in ("left", "right"):
            self.put("gable-field", self.wall(side, self.W / 2, self.H), (self.W / 6, rise / 3.6, 1))

    def bent(self, seed=3, sag=0.034, lean=(0.018, 0.022), bulge=0.03):
        """The whole house through one continuous map (style brief 3.2)."""
        mesh = join(self.out)
        b = lib.Builder(f"warp{seed}", 0, (1, 1, 1))
        L, H, R = self.L / 2, self.H, self.top
        drop = min(0.45, sag * self.L)
        x0 = 0.12 * L

        def noise(key, x):
            return np.array([b.noise(key, float(v)) for v in x.ravel()]).reshape(x.shape)

        def smooth(a, c, x):
            t = np.clip((x - a) / (c - a), 0, 1)
            return t * t * (3 - 2 * t)

        def f(p):
            x, y, z = p[..., 0], p[..., 1], p[..., 2]
            r = smooth(H * 0.7, R, y)
            up = np.maximum(y, 0)
            q = x.copy()
            q[...] = noise("eave", x / 1.7 * 0.6)
            w = noise("wall", x / 2.4 * 0.6)
            yy = y - drop * r * (1 - ((x - x0) / L) ** 2) + 0.05 * r * q
            zz = z + lean[1] * up + bulge * np.sin(np.pi * np.clip(y / H, 0, 1)) * w * np.clip(z / 1.0, -1, 1)
            return np.stack([x + lean[0] * up, yy, zz], axis=-1)

        pos, e = mesh["pos"], 1e-3
        at = f(pos)
        J = np.stack([(f(pos + np.eye(3)[k] * e) - at) / e for k in range(3)], axis=-1)
        nrm = np.einsum("...ji,...j->...i", np.linalg.inv(J), mesh["nrm"])
        mesh["pos"], mesh["nrm"] = at, nrm / np.linalg.norm(nrm, axis=-1)[..., None]
        return mesh


def cottage(lod=0):
    h = House(7.2, 4.8, 2.5, math.radians(50), 0.45, lod)
    h.base()
    h.story(0, 2.5, {"front": "wall-plaster-bay", "left": "wall-board-bay", "right": "wall-board-bay", "back": "wall-board-bay"})
    h.roof()
    h.put("door-basket", h.wall("front", 3.6, 0))
    for side, s, y in (("front", 1.2, 0.9), ("front", 6.0, 0.9), ("right", 2.4, 0.9), ("right", 2.4, 3.0), ("left", 2.4, 0.9)):
        h.put("window-small", h.wall(side, s, y))
    h.put("chimney-rubble", matrix((-2.3, h.top, 0), ry=math.pi / 2 * 0))
    return h


def shop(lod=0):
    """Gable to the street: its front is the right side here."""
    h = House(8.4, 6.0, 4.8, math.radians(50), 0.5, lod)
    h.base()
    h.story(0, 2.6, {"front": "wall-board-bay", "right": "wall-plaster-bay"})
    h.story(2.6, 2.2, {"front": "wall-plaster-bay"})
    h.roof()
    h.put("door-basket", h.wall("right", 4.5, 0))
    for side, s, y in (("right", 1.5, 0.95), ("right", 1.5, 3.4), ("right", 4.5, 3.4), ("right", 3.0, 5.4), ("front", 1.4, 0.95), ("front", 4.2, 0.95),
                       ("front", 1.4, 3.4), ("front", 4.2, 3.4), ("front", 7.0, 3.4)):
        h.put("window-small", h.wall(side, s, y))
    h.put("chimney-rubble", matrix((-2.6, h.top, 0)))
    return h


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="kit-assembly")
    ap.add_argument("--what", default="cottage,shop")
    ap.add_argument("--tones", default="")
    ap.add_argument("--lod", type=int, default=0)
    ap.add_argument("--views", default="street")
    ap.add_argument("--size", default="1100x760")
    ap.add_argument("--samples", type=int, default=20)
    a = ap.parse_args()
    parts.load(strict=False)
    w, h = map(int, a.size.split("x"))
    for what in a.what.split(","):
        house = {"cottage": cottage, "shop": shop}[what](a.lod)
        mesh = house.bent()
        print(f"{what}: {len(house.out)} parts, {len(mesh['slot'])} triangles")
        k = max(house.L, house.W + 1, house.top) / 7.2
        views = {
            "street": ((5.6 * k, 1.9, 11.0 * k), (0.0, 2.75 * k, 0), 32),
            "eave": ((5.2, 1.4, 5.6), (2.6, 2.6, 1.8), 38),
            "foot": ((4.6, 1.0, 5.2), (3.0, 0.35, 2.4), 45),
            "ridge": ((6.6 * k, 8.4 * k, 4.4 * k), (2.6 * k, 6.3 * k, 0), 60),
            "chimney": ((1.2, 9.0 * k, 5.5 * k), (-2.2 * k, 7.3 * k, 0), 50),
            "above": ((7.0 * k, 8.5 * k, 9.0 * k), (0, 2.4 * k, 0), 35),
            "gable": ((12.5 * k, 1.9, 1.2), (0, 3.0 * k, 0), 32),
        }
        for v in a.views.split(","):
            s = Scene(w, h, a.samples, a.tones)
            s.add(place(mesh, matrix((0, house.drop, 0))))
            s.add(place(figure(), matrix((2.0 if what == "cottage" else 5.4, 0, house.W / 2 + 1.0))))
            s.ground(0, (0.13, 0.14, 0.06))
            s.light(elevation=25, azimuth=-10 if v != "gable" else 40, back=(0.45, 0.55, 0.66))
            s.camera(*views[v][:2], lens=views[v][2])
            path = os.path.join(a.out, f"{what}-{v}{a.lod or ''}.png")
            s.render(path)
            print(path)


if __name__ == "__main__":
    main()
