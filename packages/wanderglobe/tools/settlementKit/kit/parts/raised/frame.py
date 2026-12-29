"""What carries a raised house: posts, beams, floors, verandas and the way up."""

import math

from ...lib import BAY, part, solid, span
from .poles import HALF, plate, pole, strip, tie


@part("stilt-post", "shell", (0.32, 2.4, 0.32), (60, 20, 6), ground=0.0)
def stilt_post(b):
    """A trunk with the bark off, thicker at the foot. y = 0 is its foot in the ground."""
    n = b.pick(8, 5, 3)
    ys = b.pick((0, 0.5, 1.3, 2.4), (0, 2.4), (0, 2.4))
    rad = lambda y: 0.155 - 0.022 * y / 2.4
    if b.lod == 2:
        for a in (0, math.pi / 2):
            c, s = 0.13 * math.cos(a), 0.13 * math.sin(a)
            for f in (False, True):
                b.grid([[(-c, 0, -s), (c, 0, s)], [(-c, 2.4, -s), (c, 2.4, s)]], "post", lambda i, j, p: (p[1], 0.1 * j), 0.95, 30, flip=f)
        return
    uv = b.plank("trunk", 2.4)
    rows = []
    for y in ys:
        row = []
        for j in range(n):
            a = 2 * math.pi * j / n
            r = rad(y) * (1 + (0.09 * b.noise("r", math.sin(a), y, math.cos(a), cell=0.8) if b.lod == 0 else 0))
            row.append((r * math.sin(a) + (0.012 * b.noise("x", y, cell=0.9) if b.lod == 0 else 0), y, r * math.cos(a)))
        rows.append(row)
    b.grid(rows, "post", lambda i, j, p: uv(p[1], j / n), 1.0, 75, closed=True)


@part("foot-stone", "prop", (0.62, 0.3, 0.62), (40, 16, 6), pose="ground")
def foot_stone(b):
    """The flat stone a post stands on, so that it does not rot: y = 0 is the ground."""
    b.lathe(b.pick([(0.31, -0.12), (0.3, 0.05), (0.22, 0.14), (0.0, 0.15)], [(0.31, -0.1), (0.24, 0.13), (0.0, 0.14)], [(0.3, -0.1), (0.0, 0.14)]),
            b.pick(7, 5, 3), "stone", crease=60)


@part("floor-bay", "shell", (BAY, 0.2, BAY), (150, 44, 4), tile=True)
def floor_bay(b):
    """A floor of split bamboo over joists, seen from above and from under the house. y = 0 is its
    top; the joists run along z, the laths along x."""
    n = b.segs(BAY)
    xs = span(-HALF, HALF, n)
    uv = lambda i, j, p: (p[2], p[0])
    b.grid([[(x, 0.0, HALF) for x in xs], [(x, 0.0, -HALF) for x in xs]], "shingle", uv, 1.05, 40)
    b.grid([[(x, -0.045, HALF) for x in xs], [(x, -0.045, -HALF) for x in xs]], "shingle", uv, 0.72, 40, flip=True)
    if b.lod == 2:
        return
    for k, x in enumerate(b.pick((-0.9, -0.3, 0.3, 0.9), (-0.6, 0.6), ())):
        pole(b, (x, -0.1, -HALF), (x, -0.1, HALF), 0.055, "post", b.pick(5, 3, 3), 1, 0.8, caps=(False, False), key=f"joist{k}")


@part("beam-bay", "shell", (BAY, 0.24, 0.2), (40, 14, 6), tile=True)
def beam_bay(b):
    """A squared beam under the floor or under an eave; y = 0 is its top."""
    b.beam((-HALF, -0.12, 0), (HALF, -0.12, 0), 0.18, 0.24, "post", (0, 1, 0), b.pick(0.03, 0, 0), b.pick(2, 1, 1), 0.0, (False, False), 0.95, key="beam")


@part("edge-bay", "shell", (BAY, 0.3, 0.3), (130, 40, 6), tile=True)
def edge_bay(b):
    """The rim of a floor: its edge board, and the joists' ends coming out under it."""
    strip(b, -HALF, HALF, -0.16, 0.03, -0.02, 0.06, "board", 1.0, "edge")
    if b.lod == 2:
        return
    xs = span(-HALF, HALF, b.segs(BAY))
    b.grid([[(x, 0.03, 0.06) for x in xs], [(x, 0.03, -0.16) for x in xs]], "board", lambda i, j, p: (p[0], 0.2 * i), 1.05, 40)
    for k, x in enumerate(b.pick((-0.9, -0.3, 0.3, 0.9), (-0.6, 0.6), ())):
        o = 0.17 + 0.05 * b.noise("end", x, cell=0.4)
        pole(b, (x, -0.21, -0.1), (x, -0.21, o), 0.055, "post", b.pick(6, 4, 3), 1, 1.0, caps=(False, True), key=f"end{k}")


@part("veranda-post", "shell", (0.2, 2.1, 0.2), (60, 18, 6))
def veranda_post(b):
    pole(b, (0, 0, 0), (0, 2.1, 0), 0.075, "post", b.pick(7, 4, 3), b.pick(3, 1, 1), caps=(False, False), up=(0, 0, 1), key="post")
    tie(b, (0, 1.98, 0), 0.09)


@part("veranda-post-cut", "shell", (0.24, 2.1, 0.24), (120, 40, 6))
def veranda_post_cut(b):
    """A squared post, its arrises cut away in the middle and its head stepped; the steps are painted."""
    if b.lod == 2:
        b.box((0, 1.05, 0), (0.16, 2.1, 0.16), "post", 1.0, drop=("-y", "+y"))
        return
    w = lambda y: 0.09 if y < 0.5 or y > 1.62 else 0.068
    rows = []
    for y in b.pick((0, 0.5, 0.58, 1.54, 1.62, 1.75), (0, 0.55, 1.6, 1.75), ()):
        q = w(y)
        rows.append([(-q, y, q), (q, y, q), (q, y, -q), (-q, y, -q)])
    uv = b.plank("post", 2.1)
    b.grid(rows, "post", lambda i, j, p: uv(p[1], j / 4), 1.0, 30, closed=True)
    for k, (y, q) in enumerate(((1.75, 0.105), (1.86, 0.09), (1.95, 0.115))):
        b.box((0, y + 0.05, 0), (2 * q, 0.11, 2 * q), "paint" if k != 1 else "post", 1.0)


@part("rail-bay", "shell", (BAY, 0.9, 0.12), (170, 56, 8), tile=True)
def rail_bay(b):
    """A veranda's rail: two poles and laths tied crosswise between them."""
    if b.lod == 2:
        for y in (0.45, 0.86):
            for f in (False, True):
                b.grid([[(-HALF, y - 0.045, 0), (HALF, y - 0.045, 0)], [(-HALF, y + 0.045, 0), (HALF, y + 0.045, 0)]], "post", None, 1.0, 40, flip=f)
        return
    k = b.segs(BAY)
    for y, r in ((0.86, 0.045), (0.16, 0.032)):
        pole(b, (-HALF, y, 0), (HALF, y, 0), r, "post", b.pick(6, 3, 3), k, caps=(False, False), key=f"rail{y}")
    m = b.pick(8, 4, 0)
    for i in range(m):
        x0, x1 = -HALF + BAY * i / m, -HALF + BAY * (i + 1) / m
        for s, z in ((1, 0.028), (-1, -0.028)):
            a, c = (x0, x1) if s > 0 else (x1, x0)
            w = 0.034
            q = [(a - w, 0.17, z), (a + w, 0.17, z), (c + w, 0.85, z), (c - w, 0.85, z)]
            b.poly(q, "shingle", lambda p: (p[1], p[0]), 1.05, ao=0.4)
            b.poly(q[::-1], "shingle", lambda p: (p[1], p[0]), 0.85, ao=0.4)


@part("rail-slat-bay", "shell", (BAY, 0.95, 0.14), (224, 60, 8), tile=True)
def rail_slat_bay(b):
    """A rich house's rail: flat balusters, notched, under a broad painted hand rail."""
    if b.lod == 2:
        for y, h in ((0.5, 0.5), (0.9, 0.1)):
            for f in (False, True):
                b.grid([[(-HALF, y - h / 2, 0), (HALF, y - h / 2, 0)], [(-HALF, y + h / 2, 0), (HALF, y + h / 2, 0)]], "paint" if h < 0.2 else "board", None, 0.85, 40, flip=f)
        return
    n = b.segs(BAY)
    b.beam((-HALF, 0.91, 0), (HALF, 0.91, 0), 0.13, 0.08, "paint", (0, 1, 0), 0.015, n, 0, (False, False), key="hand")
    b.beam((-HALF, 0.14, 0), (HALF, 0.14, 0), 0.08, 0.07, "post", (0, 1, 0), 0.0, n, 0, (False, False), key="foot")
    m = b.pick(8, 5, 0)
    for i in range(m):
        x = -HALF + BAY * (i + 0.5) / m
        w = b.pick(0.085, 0.1, 0)
        prof = b.pick([(0.17, w), (0.42, w), (0.52, w * 0.45), (0.62, w), (0.88, w)], [(0.17, w * 0.9), (0.88, w * 0.9)], [])
        for f, z in ((False, 0.018), (True, -0.018)):
            b.grid([[(x - q, y, z), (x + q, y, z)] for y, q in prof], "board", lambda i, j, p: (p[1], p[0]), 1.0 if not f else 0.85, 40, flip=f)


RISE = 1.0
RUN = 0.86


@part("stair-flight", "shell", (1.5, 1.0, 1.0), (190, 80, 20))
def stair_flight(b):
    """Four treads of a broad stair between two strings. Its origin is the deck's edge or the last
    tread of the flight over it; it goes 1 m down over 0.86 m out."""
    if b.lod == 2:
        b.poly([(-0.62, -RISE, RUN), (0.62, -RISE, RUN), (0.62, 0, 0), (-0.62, 0, 0)], "board", None, 0.85)
        b.poly([(0.62, -RISE, RUN), (-0.62, -RISE, RUN), (-0.62, 0, 0), (0.62, 0, 0)], "board", None, 0.6)
        return
    for s in (-1, 1):
        b.beam((s * 0.66, 0.0, 0.04), (s * 0.66, -RISE, RUN + 0.04), 0.09, 0.24, "post", (0, 0, 1), b.pick(0.02, 0, 0), 1, 0, (True, True), key=f"string{s}")
    for k in range(4):
        y, z = -0.25 * (k + 1), RUN * (k + 0.5) / 4 + 0.1
        t = 1.08 - 0.05 * ((k * 7) % 3)
        b.box((0, y + 0.0, z), (1.26, 0.055, 0.27), "board", t, b.pick(0.012, 0, 0))


@part("ladder-flight", "shell", (0.95, 1.0, 0.7), (150, 50, 16))
def ladder_flight(b):
    """A meter of a steep ladder of poles: four rungs that a foot can stand on."""
    run = 0.5
    if b.lod == 2:
        for f in (False, True):
            for y in (-0.25, -0.5, -0.75, -1.0):
                z = -y * run
                b.grid([[(-0.36, y - 0.03, z), (0.36, y - 0.03, z)], [(-0.36, y + 0.03, z), (0.36, y + 0.03, z)]], "post", None, 0.9, 30, flip=f)
        return
    for s in (-1, 1):
        pole(b, (s * 0.36, 0.0, 0.02), (s * 0.36, -1.0, run + 0.02), 0.05, "post", b.pick(6, 4, 3), 1, caps=(False, False), up=(0, 0, 1), key="side")
    for k in range(4):
        y = -0.25 * (k + 1)
        pole(b, (-0.42, y, -y * run + 0.03), (0.42 + 0.03 * (k % 2), y + 0.012 * (k % 2), -y * run + 0.03), 0.036, "post", b.pick(5, 3, 3), 1, 1.08, key=f"rung{k}")


@part("stair-hand", "shell", (0.12, 2.0, 1.0), (60, 24, 8))
def stair_hand(b):
    """The hand rail of one flight, on one side: a post at its foot and a sloping pole."""
    pole(b, (0, 0.84, 0.05), (0, 0.84 - RISE, RUN + 0.05), 0.04, "post", b.pick(6, 3, 3), 1, caps=(True, True), up=(0, 0, 1), key="hand")
    if b.lod < 2:
        pole(b, (0, -RISE - 0.05, RUN), (0, 0.88 - RISE, RUN), 0.045, "post", b.pick(6, 3, 3), 1, caps=(False, True), up=(0, 0, 1), key="post")


@part("pen-bay", "shell", (BAY, 1.3, 0.12), (170, 50, 4), tile=True)
def pen_bay(b):
    """A fence of split stakes between two posts under the house, for the hens and the goats."""
    if b.lod == 2:
        for f in (False, True):
            b.grid([[(-HALF, 0, 0), (HALF, 0, 0)], [(-HALF, 1.0, 0), (HALF, 1.0, 0)]], "shingle", None, 0.6, 40, flip=f)
        return
    m = b.pick(15, 8, 0)
    r = b.rng("stakes")
    for i in range(m):
        x = -HALF + BAY * (i + 0.5) / m
        h, w, l = r.uniform(0.95, 1.25), b.pick(0.04, 0.05, 0), r.uniform(-0.05, 0.05)
        q = [(x - w, -0.1, 0), (x + w, -0.1, 0), (x + w + l, h - 0.06, 0), (x + l, h, 0), (x - w + l, h - 0.03, 0)]
        t = r.uniform(0.8, 1.1)
        b.poly(q, "shingle", lambda p: (p[0], p[1]), t, ao=0.5)
        b.poly(q[::-1], "shingle", lambda p: (p[0], p[1]), 0.85 * t, ao=0.5)
    for y in (0.3, 0.8):
        pole(b, (-HALF, y, 0.045), (HALF, y, 0.045), 0.028, "post", b.pick(5, 3, 3), b.segs(BAY), caps=(False, False), key=f"rail{y}")


@part("eave-strut", "shell", (0.1, 0.9, 0.9), (30, 14, 2))
def eave_strut(b):
    """A strut from a wall's post out to the eave: y = 0 is the wall's head."""
    if b.lod == 2:
        b.poly([(-0.03, -0.95, 0.05), (0.03, -0.95, 0.05), (0.03, -0.42, 0.72), (-0.03, -0.42, 0.72)], "post")
        return
    pole(b, (0, -0.95, 0.05), (0, -0.42, 0.72), 0.045, "post", b.pick(6, 4, 3), 1, caps=(False, True), up=(0, 1, 0), key="strut")
