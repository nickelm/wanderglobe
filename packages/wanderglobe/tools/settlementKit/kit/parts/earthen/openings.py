"""Openings: whole bays of wall with a small, deep hole in them, since a mud wall is thick.

The anchor `far` is the foot of what the far shell draws for the opening.
"""

import math

from ...lib import BAY, part, smooth, solid, span
from .mud import HALF, UPPER, WALL, flat_head, flare, lintel, pierced, round_head
from .walls import THICK, block

DEEP = 0.4


def back(b, half, sill, top, z, slot="pane", tone=1.0):
    """What closes a hole at its bottom."""
    flat(b, half, [(sill, z), (top, z)], slot, tone, 0.35)


def flat(b, half, prof, slot, tone=1.0, ao=1.0):
    """A sheet through (y, z) points, cut often enough across to bend with its house."""
    xs = span(-half, half, b.segs(2 * half))
    b.grid([[(x, y, z) for x in xs] for y, z in prof], slot, lambda i, j, p: (p[0], p[1] - p[2]), tone, ao=ao)


def bars(b, half, sill, top, z, nx, ny, w=0.045):
    """A wooden lattice: uprights before rails."""
    if b.lod == 2:
        return
    for k in range(1, nx):
        x = -half + 2 * half * k / nx
        if b.lod == 0:
            b.box((x, (sill + top) / 2, z + 0.02), (w, top - sill, 0.05), "board", 0.95, drop=("-z", "+y", "-y"))
        else:
            b.poly([(x - w / 2, sill, z + 0.03), (x + w / 2, sill, z + 0.03), (x + w / 2, top, z + 0.03), (x - w / 2, top, z + 0.03)], "board")
    if b.lod:
        return
    for k in range(1, ny):
        y = sill + (top - sill) * k / ny
        b.box((0, y, z), (2 * half, w, 0.04), "board", 0.85, drop=("-z", "+x", "-x"))


def window(b, h, half, sill, top, foot, nx, ny):
    pierced(b, h, half, sill, flat_head(half, top), DEEP, foot)
    back(b, half + 0.03, sill - 0.02, top + 0.02, -DEEP + 0.02)
    bars(b, half, sill, top, -DEEP + 0.1, nx, ny)
    if b.lod < 2:
        lintel(b, half, top - 0.015)


@part("wall-mud-window-bay", "shell", (BAY, WALL, THICK), (350, 90, 18), tile=True, opening=(0.62, 0.78),
      anchors={"far": (0, 1.2, 0)}, solids=block(BAY, WALL))
def wall_mud_window_bay(b):
    """One small window at the back of a deep hole, a pole over it."""
    window(b, WALL, 0.31, 1.2, 1.98, True, 3, 3)


@part("wall-mud-upper-window-bay", "shell", (BAY, UPPER, THICK), (370, 90, 18), tile=True, opening=(0.72, 1.05),
      anchors={"far": (0, 0.85, 0)}, solids=block(BAY, UPPER))
def wall_mud_upper_window_bay(b):
    """An upper room's window, taller, its lattice closer."""
    window(b, UPPER, 0.36, 0.85, 1.9, False, 4, 5)


@part("wall-mud-vent-bay", "shell", (BAY, WALL, THICK), (250, 70, 18), tile=True, opening=(0.3, 0.42),
      anchors={"far": (0, 2.05, 0)}, solids=block(BAY, WALL))
def wall_mud_vent_bay(b):
    """A store's one small hole, high under the roof."""
    pierced(b, WALL, 0.15, 2.05, flat_head(0.15, 2.47, 0.01, 0.06), DEEP)
    back(b, 0.17, 2.03, 2.5, -DEEP + 0.02, "pane", 0.55)
    if b.lod == 0:
        b.box((0, 2.26, -0.2), (0.05, 0.46, 0.05), "board", 0.9, drop=("+y", "-y"))


def leaf(b, x0, x1, top, z, key, slot="paint", studs=True, turn=None):
    """A leaf of broad planks on two battens."""
    r = b.rng(key)
    n = b.pick(max(2, round((x1 - x0) / 0.24)), 1, 1)
    for k in range(n):
        a, c = x0 + (x1 - x0) * k / n, x0 + (x1 - x0) * (k + 1) / n
        t = r.uniform(0.84, 1.1)
        u = b.plank(f"{key}{k}", top)
        g = 0.008 if n > 1 else 0
        b.grid([[(a + g, y, z - 0.012 * (g > 0)), (a + g * 2.5, y, z), (c - g * 2.5, y, z), (c - g, y, z - 0.012 * (g > 0))] if g else [(a, y, z), (c, y, z)]
                for y in (0.03, top)], slot, lambda i, j, p, u=u, a=a, c=c: u(p[1], (p[0] - a) / (c - a)), t, 40)
    if b.lod == 0:
        # What shows between the planks.
        flat(b, (x1 - x0) / 2, [(0.03, z - 0.02), (top, z - 0.02)], slot, 0.3, 0.3) if abs(x0 + x1) < 0.01 else b.poly(
            [(x0, 0.03, z - 0.02), (x1, 0.03, z - 0.02), (x1, top, z - 0.02), (x0, top, z - 0.02)], slot, None, 0.3)
    if b.lod == 2:
        return
    for y in (0.42, top * 0.5 + 0.12, top - 0.4):
        b.box(((x0 + x1) / 2, y, z + 0.02), (x1 - x0 - 0.06, 0.13, 0.05), "board", 0.9, drop=("-z",))
        if b.lod == 0 and studs:
            m = max(2, round((x1 - x0) / 0.22))
            for k in range(m):
                x = x0 + 0.06 + (x1 - x0 - 0.12) * (k + 0.5) / m
                b.poly([(x + 0.026 * math.cos(a), y + 0.026 * math.sin(a), z + 0.048) for a in span(0, 2 * math.pi, 6)[:-1]], "iron",
                       None, 1.3, 80, (x, y, z + 0.064))


def step(b, half, deep):
    """The sill a door stands on."""
    flat(b, half + 0.02, [(-0.06, 0.105), (0.025, 0.105), (0.025, -deep)], "earth", 1.1)


@part("door-mud-bay", "shell", (BAY, WALL, THICK), (410, 100, 14), tile=True, opening=(1.0, 2.05),
      anchors={"far": (0, 0, 0)}, solids=block(BAY, WALL))
def door_mud_bay(b):
    """A plank door at the back of the wall's thickness, under two poles."""
    pierced(b, WALL, 0.5, 0, flat_head(0.5, 2.05, 0.02, 0.1), DEEP)
    leaf(b, -0.53, 0.53, 2.08, -DEEP + 0.05, "leaf")
    if b.lod < 2:
        lintel(b, 0.5, 2.05, 0.14)
        step(b, 0.5, DEEP)
    if b.lod == 0:
        b.box((0.36, 1.05, -DEEP + 0.09), (0.05, 0.24, 0.05), "iron", 1.0, drop=("-z",))


@part("door-mud-great-bay", "shell", (BAY, WALL, THICK), (490, 170, 16), tile=True, opening=(1.4, 2.45),
      anchors={"far": (0, 0, 0)}, solids=block(BAY, WALL))
def door_mud_great_bay(b):
    """A house of standing: a round-headed door of two leaves in a raised frame, with a row of
    small hollows over it."""
    half, spring, rise = 0.7, 1.95, 0.5
    pierced(b, WALL, half, 0, round_head(half, spring, rise), DEEP, xs=b.pick(None, (-1.2, -0.6, 0, 0.6, 1.2), None))
    leaf(b, -half - 0.02, -0.006, 2.46, -DEEP + 0.05, "l")
    leaf(b, 0.006, half + 0.02, 2.46, -DEEP + 0.05, "r")
    if b.lod == 2:
        return
    step(b, half, DEEP)
    # The raised frame: a soft band round the door.
    n = b.pick(9, 4, 0)
    arch = [(-half - 0.17, 0.0), (-half - 0.17, 1.0)] + [
        (-(half + 0.17) * math.cos(a), spring + (rise + 0.17) * math.sin(a)) for a in span(0, math.pi, n)] + [(half + 0.17, 1.0), (half + 0.17, 0.0)]
    path = [(x, y, flare(y)) for x, y in arch]
    w, out = 0.1, 0.07
    prof = [(w, -0.03), (w * 0.72, out), (-w * 0.72, out), (-w, -0.03)] if b.lod == 0 else [(w, 0), (0, out), (-w, 0)]
    b.sweep(path, prof, "plaster", (0, 0, 1), False, (False, False), 1.06, 70)
    if b.lod == 0:
        for k in range(7):
            x, y, s = -0.72 + 0.24 * k, 2.78, 0.075
            ring = [(x, y - s, 0.012), (x + s, y, 0.012), (x, y + s, 0.012), (x - s, y, 0.012)]
            b.poly(ring, "plaster", None, 0.62, 80, (x, y, 0.014), ao=0)


@part("shop-front-bay", "shell", (BAY, WALL, 0.9), (1020, 100, 18), tile=True, opening=(1.7, 1.45),
      anchors={"far": (0, 0.95, 0)}, solids=block(BAY, WALL) + [solid((0, 0.46, 0.2), (0.98, 0.46, 0.2))])
def shop_front_bay(b):
    """A shop open to the lane: a broad hole over a mud counter, its shelves behind."""
    half, deep = 0.85, 0.8
    pierced(b, WALL, half, 0.95, flat_head(half, 2.4, 0.03, 0.14), deep)
    back(b, half + 0.02, 0.93, 2.42, -deep + 0.02, "plaster", 0.42)
    if b.lod == 2:
        return
    lintel(b, half, 2.38, 0.17, 0.2)
    # The counter before it, worn round at its edge.
    ys = b.pick([(0.0, 0.42), (0.72, 0.4), (0.9, 0.36), (0.95, 0.28), (0.95, -0.02)], [(0.0, 0.42), (0.95, 0.36), (0.95, -0.02)], [])
    xs = span(-0.98, 0.98, b.pick(4, 2, 1))
    b.grid([[(x, y, z) for x in xs] for y, z in ys], "plaster", lambda i, j, p: (p[0] + HALF, p[1] - p[2]), lambda x, y, z: 0.8 + 0.2 * smooth(0, 0.8, y), 70)
    for s in (-1, 1):
        side = [(s * 0.98, 0, 0), *[(s * 0.98, y, z) for y, z in ys]]
        b.poly(side[::-1] if s > 0 else side, "plaster", lambda p: (p[2], p[1]), 0.85, 30, center=(s * 0.98, 0.45, 0.15))
    if b.lod:
        return
    for y in (1.45, 1.95):
        flat(b, half, [(y - 0.03, -deep + 0.29), (y + 0.025, -deep + 0.29), (y + 0.025, -deep + 0.03)], "board", 0.8)
    r = b.rng("wares")
    for k in range(9):
        y = 1.475 if k < 5 else 1.975
        x = -0.66 + 0.33 * (k if k < 5 else k - 4.6)
        s = r.uniform(0.09, 0.14)
        jar(b, (x, y, -deep + 0.17), s, s * r.uniform(1.6, 2.2), r.choice(["earth", "cloth", "paint"]), 6)
    for x, slot in ((-0.55, "cloth"), (0.05, "paint"), (0.6, "canvas")):
        # Flat baskets heaped with wares on the counter.
        with b.at((x, 0.95, 0.12)):
            b.lathe([(0.17, 0.0), (0.21, 0.09)], 9, "thatch", tone=0.9)
            b.lathe([(0.2, 0.075), (0.12, 0.14), (0.0, 0.17)], 9, slot, tone=1.05)


def jar(b, at, r, h, slot="earth", n=10, tone=1.0):
    """A round-bellied jar with an open neck."""
    with b.at(at):
        p = [(r * 0.55, 0), (r * 0.95, h * 0.3), (r, h * 0.5), (r * 0.8, h * 0.75), (r * 0.42, h * 0.9), (r * 0.52, h), (r * 0.3, h * 0.93), (0, h * 0.9)]
        b.lathe(p if n > 7 else p[:5:2] + p[5:], n, slot, tone=tone)


@part("arcade-mud-bay", "shell", (BAY, WALL, 2.0), (200, 80, 18), tile=True, opening=(1.7, 2.35),
      anchors={"far": (0, 0, 0)}, solids=block(BAY, WALL))
def arcade_mud_bay(b):
    """A room open to the court between thick piers, in deep shade."""
    half, deep = 0.85, 1.5
    pierced(b, WALL, half, 0, round_head(half, 1.65, 0.7), deep, splay=0, xs=b.pick(None, (-1.2, -0.6, 0, 0.6, 1.2), None))
    back(b, half + 0.02, 0, 2.4, -deep + 0.02, "plaster", 0.5)
    flat(b, half, [(-0.06, 0.105), (0.03, 0.105), (0.03, -deep)], "earth", 0.8)
    if b.lod == 0:
        # A bench of mud along the back, a rug on it.
        flat(b, half, [(0.03, -deep + 0.6), (0.4, -deep + 0.58), (0.42, -deep)], "plaster", 0.75)
        with b.at((0.1, 0, 0)):
            flat(b, 0.5, [(0.3, -deep + 0.605), (0.43, -deep + 0.6), (0.44, -deep + 0.04)], "cloth", 0.8)


@part("undercroft-door-bay", "shell", (BAY, 2.4, THICK), (310, 100, 14), tile=True, opening=(1.0, 1.85),
      anchors={"far": (0, 0, 0)}, solids=block(BAY, 2.4))
def undercroft_door_bay(b):
    """A store's door in the tall base under a house on a slope."""
    pierced(b, 2.4, 0.5, 0, flat_head(0.5, 1.85, 0.02, 0.1), DEEP)
    leaf(b, -0.53, 0.53, 1.88, -DEEP + 0.05, "leaf", "board", False)
    if b.lod < 2:
        lintel(b, 0.5, 1.85, 0.14)
        step(b, 0.5, DEEP)
