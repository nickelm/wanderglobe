"""Hanging signs (group B): one bracket, a hewn board seen from both sides, and a raised picture of
the trade. The pictures are our own; no letters, no arms, no emblem.

The board hangs across the wall in the plane x = 0. A picture is drawn once in (a, c), a to the
right and c up from the board's middle, and set on both faces, so that it reads the same from
either side.
"""

import math

from ..lib import mix, part, solid, span
from .openings_tools import plate, stick

# The middle of the board, and half its thickness.
ZC, YC, T = 0.61, 0.335, 0.032
SHAPES = {
    # A roundel cut by eye, and a plank whose foot is one long wave.
    "round": [(0.335 * math.cos(a) * (1 + 0.03 * math.sin(3 * a + 1)), 0.3 * math.sin(a) * (1 + 0.02 * math.cos(2 * a))) for a in (math.radians(22.5 + 36 * k) for k in range(10))],
    "plank": [(-0.345, -0.2), (-0.12, -0.285), (0.13, -0.265), (0.34, -0.2), (0.33, 0.25), (0.05, 0.285), (-0.335, 0.265)],
}


class Face:
    """Draws on one face of the board; s = 1 is the +x side."""

    def __init__(self, b, s):
        self.b, self.s = b, s

    def at(self, a, c, h):
        return (self.s * h, YC + c, ZC - self.s * a)

    def shape(self, pts, slot="paint", h=0.045, low=0.0, tone=1.0, bevel=0.016, center=None):
        """A raised piece h m proud of the board; counterclockwise. At LOD 1 only its outline."""
        T0 = T + low
        if self.b.lod:
            self.b.poly([self.at(a, c, T + low + 0.02) for a, c in pts], slot, lambda p: (p[2], p[1]), tone,
                        center=None if center is None else self.at(*center, T + low + 0.02))
            return
        plate(self.b, pts, T0 - 0.012, T0 + h, slot, bevel, tone, self.at, center=center)

    def small(self, *a, **k):
        """A detail for LOD 0 only."""
        if self.b.lod == 0:
            self.shape(*a, **k)


def oval(x, y, rx, ry, n=8, turn=0.0):
    return [(x + rx * math.cos(turn + 2 * math.pi * k / n), y + ry * math.sin(turn + 2 * math.pi * k / n)) for k in range(n)]


def bar(x0, y0, x1, y1, w, w1=None):
    """A straight stroke from one point to another."""
    d = math.hypot(x1 - x0, y1 - y0)
    nx, ny = -(y1 - y0) / d / 2, (x1 - x0) / d / 2
    q = w if w1 is None else w1
    return [(x0 - nx * w, y0 - ny * w), (x1 - nx * q, y1 - ny * q), (x1 + nx * q, y1 + ny * q), (x0 + nx * w, y0 + ny * w)]


def drop(x, y, w, h):
    """A flame's outline over (x, y)."""
    return [(x - w * 0.55, y + h * 0.1), (x + w * 0.35, y), (x + w * 0.6, y + h * 0.35), (x + w * 0.12, y + h), (x - w * 0.6, y + h * 0.42)]


FIRE = (1.25, 0.72, 0.3)


def ale(f):
    """A jar with a wave of foam."""
    f.shape([(-0.15, -0.2), (0.1, -0.2), (0.14, 0.09), (-0.19, 0.09)], h=0.055)
    f.small([(-0.21, 0.08), (0.16, 0.08), (0.15, 0.17), (0.06, 0.2), (-0.05, 0.17), (-0.15, 0.21), (-0.22, 0.16)], "canvas", 0.07, tone=1.2)
    f.shape(bar(0.13, 0.04, 0.24, -0.02, 0.05), h=0.05)
    f.small(bar(0.235, 0.0, 0.215, -0.11, 0.05), h=0.05)
    f.small(bar(0.225, -0.1, 0.12, -0.13, 0.05), h=0.05)
    if f.b.lod:
        f.shape([(-0.21, 0.08), (0.16, 0.08), (0.14, 0.19), (-0.2, 0.19)], "canvas", tone=1.2)


def iron(f):
    """A smith's horned block, and the flame over it."""
    f.shape([(-0.27, 0.0), (-0.14, -0.06), (0.2, -0.06), (0.22, 0.03), (-0.13, 0.045)], "iron", 0.06, tone=1.2)
    f.shape([(-0.07, -0.18), (0.13, -0.18), (0.09, -0.06), (-0.04, -0.06)], "iron", 0.05, tone=1.1)
    f.small([(-0.14, -0.23), (0.2, -0.23), (0.16, -0.17), (-0.1, -0.17)], "iron", 0.06, tone=1.2)
    f.shape(drop(0.05, 0.06, 0.13, 0.2), "pane", 0.05, tone=FIRE)


def flour(f):
    """A bound sheaf."""
    for k, a in enumerate((-0.17, 0.0, 0.17) if f.b.lod == 0 else (0.0,)):
        w = 0.1 if f.b.lod == 0 else 0.34
        t = 0.24 - 0.35 * abs(a)
        f.shape([(a * 0.3 + 0.035, 0.0), (a + w / 2, t - 0.07), (a + 0.0, t), (a - w / 2, t - 0.07), (a * 0.3 - 0.035, 0.0)], "thatch", 0.05 + 0.012 * (k == 1), tone=1.15 + 0.08 * (k == 1))
    f.shape([(-0.15, -0.23), (0.15, -0.23), (0.05, 0.0), (-0.05, 0.0)], "thatch", 0.045, tone=1.0)
    f.small(bar(-0.085, -0.02, 0.085, -0.01, 0.065), "cloth", 0.075, tone=1.1)


def bread(f):
    """A loaf with three cuts."""
    f.shape([(-0.26, -0.13), (-0.17, -0.165), (0.17, -0.165), (0.26, -0.13), (0.25, 0.0), (0.15, 0.1), (0.0, 0.135), (-0.15, 0.1), (-0.25, 0.0)], "paint", 0.06, bevel=0.03)
    for x in (-0.12, 0.01, 0.14):
        f.small(bar(x - 0.035, -0.06, x + 0.035, 0.07, 0.045, 0.03), "canvas", 0.075, tone=1.2, bevel=0.008)
    if f.b.lod:
        f.shape(bar(-0.02, -0.06, 0.04, 0.07, 0.05), "canvas", tone=1.2)


def meat(f):
    """A ham on its bone."""
    f.shape([(-0.24, -0.05), (-0.16, -0.18), (-0.02, -0.19), (0.11, -0.08), (0.17, 0.05), (0.12, 0.1), (-0.05, 0.11), (-0.19, 0.08)], "cloth", 0.06, bevel=0.03, tone=1.05)
    f.shape(bar(0.13, 0.06, 0.23, 0.15, 0.055), "canvas", 0.045, tone=1.2)
    f.small(oval(0.245, 0.165, 0.05, 0.04, 5, 0.5), "canvas", 0.055, tone=1.25)
    f.small(oval(-0.1, -0.05, 0.055, 0.05, 6), "canvas", 0.075, tone=1.1)


def cloth(f):
    """Folded cloth, its last fold hanging."""
    f.shape([(-0.24, 0.05), (0.2, 0.05), (0.24, 0.1), (0.2, 0.165), (-0.21, 0.165), (-0.25, 0.11)], "cloth", 0.07, tone=1.1)
    f.shape([(-0.21, -0.06), (0.22, -0.06), (0.25, 0.0), (0.21, 0.05), (-0.22, 0.05), (-0.25, -0.01)], "canvas", 0.06, tone=1.15)
    f.shape([(-0.2, -0.22), (-0.09, -0.19), (0.03, -0.225), (0.05, -0.06), (-0.2, -0.06)], "cloth", 0.05, tone=0.95)


def leather(f):
    """The sole of a boot."""
    f.shape([(-0.09, 0.0), (0.05, -0.02), (0.13, 0.08), (0.12, 0.19), (0.03, 0.235), (-0.08, 0.19), (-0.125, 0.09)], "paint", 0.055, bevel=0.022)
    f.shape([(-0.075, -0.09), (0.045, -0.09), (0.055, 0.0), (-0.085, 0.02)], "paint", 0.035, tone=0.9)
    f.shape([(-0.09, -0.18), (-0.02, -0.235), (0.05, -0.19), (0.07, -0.08), (-0.09, -0.08)], "paint", 0.065, bevel=0.02, tone=1.08)
    for a, c in ((-0.06, 0.1), (0.07, 0.1), (0.0, 0.17)):
        f.small(oval(a, c, 0.022, 0.022, 4), "iron", 0.075, tone=1.3, bevel=0.004)


def barrels(f):
    """A cask, one of its hoops sprung."""
    f.shape([(-0.13, -0.22), (0.13, -0.22), (0.185, -0.08), (0.185, 0.08), (0.13, 0.22), (-0.13, 0.22), (-0.185, 0.08), (-0.185, -0.08)], "paint", 0.05, bevel=0.03)
    f.shape(bar(-0.175, -0.115, 0.175, -0.115, 0.055), "iron", 0.07, tone=1.3)
    f.small(bar(-0.175, 0.115, 0.175, 0.115, 0.055), "iron", 0.07, tone=1.3)
    f.small(bar(0.165, 0.115, 0.25, 0.195, 0.05), "iron", 0.06, tone=1.3)


def pots(f):
    """A jug."""
    f.shape([(-0.09, -0.225), (0.08, -0.225), (0.16, -0.12), (0.16, 0.0), (0.06, 0.1), (-0.08, 0.1), (-0.17, 0.0), (-0.17, -0.12)], "paint", 0.06, bevel=0.03)
    f.shape([(-0.06, 0.09), (0.045, 0.09), (0.08, 0.215), (-0.05, 0.2), (-0.14, 0.23)], "paint", 0.05, tone=1.12)
    f.small(bar(0.05, 0.16, 0.2, 0.14, 0.05), "paint", 0.045, tone=0.95)
    f.small(bar(0.195, 0.155, 0.185, 0.0, 0.05), "paint", 0.045, tone=0.95)
    f.small(bar(-0.155, -0.06, 0.145, -0.06, 0.045), "canvas", 0.075, tone=1.15)


def salt(f):
    """A heaped bowl, and a pinch falling into it."""
    f.shape([(-0.09, -0.215), (0.09, -0.215), (0.19, -0.13), (0.24, -0.02), (-0.24, -0.02), (-0.19, -0.13)], "paint", 0.06, bevel=0.024)
    f.shape([(-0.2, -0.02), (0.2, -0.02), (0.09, 0.075), (0.0, 0.11), (-0.1, 0.07)], "canvas", 0.045, tone=1.25)
    for a, c, q in ((-0.02, 0.165, 0.034), (0.07, 0.205, 0.028), (-0.09, 0.225, 0.026)):
        f.small(oval(a, c, q, q, 4, 0.3), "canvas", 0.045, tone=1.25, bevel=0.008)


def candles(f):
    """Three candles, one nearly down."""
    for k, (a, t) in enumerate(((-0.14, 0.0), (0.0, 0.1), (0.14, -0.08))):
        f.shape([(a - 0.045, -0.17), (a + 0.045, -0.17), (a + 0.04, t), (a - 0.045, t - 0.015)], "canvas", 0.05, tone=1.2)
        f.shape(drop(a, t + 0.015, 0.065, 0.115), "pane", 0.045, tone=FIRE)
    f.small(bar(-0.22, -0.195, 0.22, -0.195, 0.06), "iron", 0.065, tone=1.2)


def remedies(f):
    """A leaf in a bowl."""
    f.shape([(-0.08, -0.225), (0.08, -0.225), (0.17, -0.15), (0.2, -0.05), (-0.2, -0.05), (-0.17, -0.15)], "paint", 0.06, bevel=0.024)
    f.shape([(-0.03, -0.05), (0.05, -0.05), (0.14, 0.05), (0.12, 0.15), (0.03, 0.24), (-0.07, 0.14), (-0.08, 0.04)], "leaf", 0.045, tone=1.1)
    f.small(bar(0.01, -0.05, 0.03, 0.19, 0.045, 0.02), "canvas", 0.06, tone=1.1, bevel=0.006)


def sign(b, picture, board):
    out = SHAPES[board]
    if b.lod == 2:
        xs, ys = [p[0] for p in out], [p[1] for p in out]
        for s in (-1, 1):
            f = Face(b, s)
            b.poly([f.at(a, c, 0.05) for a, c in ((min(xs), min(ys)), (max(xs), min(ys)), (max(xs), max(ys)), (min(xs), max(ys)))], "board", lambda p: (p[2], p[1]))
            q = [(s * 0.04, 0.78, 0.0), (s * 0.04, 0.78, 1.0), (s * 0.04, 0.9, 1.0), (s * 0.04, 0.9, 0.0)]
            b.poly(q if s < 0 else q[::-1], "post", lambda p: (p[2], p[1]))
        return
    # The arm, bent up a little at its end, on a wall plate with a knee under it.
    if b.lod == 0:
        b.box((0, 0.52, 0.035), (0.15, 0.74, 0.08), "post", 0.95, drop=("-z",))
        stick(b, [(0, 0.8, 0.04), (0, 0.815, 0.55), (0, 0.85, 1.0)], 0.1, 0.11, "post", (0, 1, 0), 0.0, (False, True), 1.05, key="arm")
        stick(b, [(0, 0.36, 0.06), (0, 0.6, 0.12), (0, 0.79, 0.34)], 0.085, 0.09, "post", (0, 0, 1), 0.0, (False, False), 1.0, key="knee")
        for z in (ZC - 0.2, ZC + 0.2):
            b.box((0, 0.7, z), (0.075, 0.24, 0.06), "iron", 1.1, drop=("-y",))
    else:
        for s in (-1, 1):
            q = [(s * 0.05, 0.3, 0.0), (s * 0.05, 0.76, 0.35), (s * 0.05, 0.79, 1.0), (s * 0.05, 0.9, 1.0), (s * 0.05, 0.87, 0.0)]
            b.poly(q if s < 0 else q[::-1], "post", lambda p: (p[2], p[1]))
        b.poly([(-0.05, 0.87, 0.0), (-0.05, 0.9, 1.0), (0.05, 0.9, 1.0), (0.05, 0.87, 0.0)], "post")
    grain = b.plank("board", 0.75)
    uv = lambda a, c: (0.4 + a, 0.31 + c)
    for s in (-1, 1):
        f = Face(b, s)
        if b.lod == 0:
            plate(b, out, 0.0, T, "board", 0.014, 1.12, f.at, uv)
        else:
            b.poly([f.at(a, c, T) for a, c in out], "board", lambda p: uv(p[2], p[1] - YC), 1.1)
        if picture:
            picture(f)
        elif b.lod == 0:
            # A blank sign: only its rim is worked.
            for x in (-0.2, 0.2):
                f.small(oval(x, 0.0, 0.035, 0.035, 5), "iron", 0.03, tone=1.2, bevel=0.01)


SIZE = (0.16, 0.92, 1.0)


@part("sign-bracket", "detail", SIZE, (120, 30, 6), anchors={"sign": (0, YC, ZC)})
def sign_bracket(b):
    sign(b, None, "plank")


def trade(name, picture, board):
    @part(f"sign-{name}", "detail", SIZE, (180, 44, 6), anchors={"sign": (0, YC, ZC)})
    def one(b):
        sign(b, picture, board)

    one.__doc__ = picture.__doc__


for _name, _picture, _board in (("ale", ale, "round"), ("iron", iron, "plank"), ("flour", flour, "round"), ("bread", bread, "round"), ("meat", meat, "plank"),
                                ("cloth", cloth, "plank"), ("leather", leather, "round"), ("barrels", barrels, "plank"), ("pots", pots, "round"),
                                ("salt-and-spice", salt, "round"), ("candles", candles, "plank"), ("remedies", remedies, "round")):
    trade(_name, _picture, _board)
