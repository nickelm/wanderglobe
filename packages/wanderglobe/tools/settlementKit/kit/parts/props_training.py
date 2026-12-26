"""What a smith works on and what learners hit: the anvil, the armor stand, the practice post, the
straw butt, the rack of wooden weapons, the great chair (group C)."""

import math

from ..lib import mix, part, solid
from .props_common import carton, circle, lump, plate, staves, stick


@part("anvil", "prop", (0.9, 0.9, 0.5), (190, 50, 14), ground=0.0, pose="ground", anchors={"work": (0, 0.88, 0)},
      solids=[solid((0, 0.42, 0), (0.36, 0.42, 0.26))])
def anvil(b):
    """An anvil with one horn, nailed to a stump, its hammer left on the face."""
    n = b.pick(8, 6, 4)
    wide = b.pick(1, 1, 1.35)
    turn = math.pi / 4 if n == 4 else 0
    staves(b, [circle(0.31 * wide, -0.1, n, turn), circle(0.27 * wide, 0.5, n, turn)], "post", "stump", 0.08, tone=0.9)
    b.poly(circle(0.27 * wide, 0.5, n, turn), "board", lambda p: (p[0] + 0.5, p[2] + 0.5), 1.15)
    if b.lod == 2:
        carton(b, (-0.08, 0.7, 0), (0.76, 0.4, 0.3), "iron", 1.0, ("-y", "+y"))
        b.poly([(-0.46, 0.9, 0.15), (0.28, 0.9, 0.15), (0.28, 0.9, -0.15), (-0.46, 0.9, -0.15)], "iron", None, 1.3)
        return
    # Foot, waist and body, as sections along y.
    prof = [(0.24, 0.13, 0.5), (0.22, 0.12, 0.57), (0.12, 0.07, 0.63), (0.13, 0.075, 0.68), (0.27, 0.1, 0.74), (0.28, 0.1, 0.88)]
    if b.lod == 1:
        prof = [prof[0], prof[2], prof[4], (0.28, 0.1, 0.9)]
    ring = lambda hx, hz, y: [(-hx, y, hz), (hx, y, hz), (hx, y, -hz), (-hx, y, -hz)]
    b.grid([ring(*p) for p in prof], "iron", None, 0.95, 30, True)
    b.poly(ring(*prof[-1]), "iron", None, 1.3)
    # The horn, tapering up to its tip.
    m = b.pick(6, 4, 4)
    rows = [[(x, y + r * math.cos(2 * math.pi * k / m + 0.5), r * 0.9 * math.sin(2 * math.pi * k / m + 0.5)) for k in range(m)]
            for x, y, r in (((-0.25, 0.8, 0.085), (-0.36, 0.82, 0.055), (-0.46, 0.85, 0.012)) if b.lod == 0 else ((-0.25, 0.8, 0.085), (-0.46, 0.85, 0.012)))]
    b.grid(rows, "iron", None, 1.0, 70, True, flip=True)
    if b.lod == 0:
        stick(b, [(0.0, 0.9, 0.17), (0.11, 0.905, -0.06)], 0.035, 0.035, "post", key="haft", tone=1.1)
        b.box((0.12, 0.9, -0.09), (0.13, 0.07, 0.07), "iron", 1.05)


@part("armor-stand", "prop", (0.9, 1.8, 0.6), (300, 76, 14), ground=0.0, pose="ground",
      solids=[solid((0, 0.85, 0), (0.26, 0.85, 0.2))])
def armor_stand(b):
    """A cross of timber that wears a quilted coat and a round iron cap."""
    if b.lod == 2:
        for f in (1, -1):
            plate(b, [(-0.27 * f, 0.55, 0.13 * f), (0.27 * f, 0.55, 0.13 * f), (0.25 * f, 1.4, 0.13 * f), (-0.25 * f, 1.4, 0.13 * f)], "cloth", f"c{f}", 0.95)
            b.poly([(-0.05 * f, -0.05, 0.02 * f), (0.05 * f, -0.05, 0.02 * f), (0.05 * f, 0.56, 0.02 * f), (-0.05 * f, 0.56, 0.02 * f)], "post", None, 0.9)
            plate(b, [(-0.48 * f, 1.0, 0.0), (0.48 * f, 1.0, 0.0), (0.2 * f, 1.38, 0.1 * f), (-0.2 * f, 1.38, 0.1 * f)], "cloth", f"s{f}", 0.9)
        b.poly([(0.0, 0.2, 0.28), (0.0, 0.0, 0.28), (0.0, 0.0, -0.28), (0.0, 0.2, -0.28)], "post", None, 0.9)
        lump(b, (0, 1.44, 0), (0.3, 0.3, 0.3), "iron", "cap", 4, 1)
        return
    stick(b, [(0, -0.05, 0), (0, 1.5, 0)], 0.09, 0.09, "post", b.pick(4, 3, 3), caps=(False, False), key="pole")
    for k, (x, z) in enumerate(((0.3, 0), (-0.3, 0), (0, 0.24), (0, -0.24))):
        stick(b, [(x, 0.0, z), (0, 0.24, 0)], 0.08, 0.08, "post", b.pick(4, 3, 3), caps=(b.lod == 0, False), key=f"foot{k}")
    n = b.pick(10, 6, 4)
    # Waist, belt, chest and shoulders; wider than deep.
    body = [(0.29, 0.52, 0.2), (0.25, 0.8, 0.17), (0.23, 0.9, 0.155), (0.27, 1.12, 0.18), (0.27, 1.32, 0.17), (0.1, 1.44, 0.08)]
    if b.lod == 1:
        body = [body[0], body[2], body[4], body[5]]
    ring = lambda hx, y, hz: [(hx * math.sin(2 * math.pi * k / n), y, hz * math.cos(2 * math.pi * k / n)) for k in range(n)]
    b.grid([ring(*q) for q in body], "cloth", None, lambda x, y, z: 0.94 + 0.08 * math.cos(24 * math.atan2(x, z)) if b.lod == 0 else 0.95, 75, True)
    if b.lod == 0:
        b.grid([ring(0.262, 0.83, 0.18), ring(0.262, 0.9, 0.18)], "post", None, 0.75, 70, True)
    else:
        for s in (-1, 1):
            stick(b, [(s * 0.18, 1.32, 0), (s * 0.42, 1.02, 0.02)], 0.15, 0.15, "cloth", 3, caps=(False, True), key=f"arm{s}")
    if b.lod == 0:
        for s in (-1, 1):
            b.sweep([(s * 0.2, 1.33, 0), (s * 0.34, 1.24, 0.01), (s * 0.4, 1.02, 0.03)], [(0.085 * math.cos(a), 0.085 * math.sin(a)) for a in (0, 1.05, 2.09, 3.14, 4.19, 5.24)],
                    "cloth", (0, 0, 1), True, (False, True), 0.95, 80, key=f"arm{s}")
    lump(b, (0, 1.48, 0), (0.29, 0.27, 0.33), "iron", "cap", b.pick(9, 6, 4), b.pick(3, 2, 1), 1.1, 0.4, 0.0)
    if b.lod == 0:
        b.grid([circle(0.165, 1.475, 9, 0, (0, 0), 1.12), circle(0.185, 1.5, 9, 0, (0, 0), 1.12), circle(0.155, 1.54, 9, 0, (0, 0), 1.12)], "iron", None, 0.9, 60, True)


@part("practice-post", "prop", (1.3, 1.9, 0.6), (210, 56, 14), ground=0.0, pose="ground",
      solids=[solid((0, 0.9, 0), (0.2, 0.9, 0.2))])
def practice_post(b):
    """A thick post to strike at: straw bound round its middle, a stub arm, a little round shield."""
    if b.lod == 2:
        for f in (1, -1):
            b.poly([(-0.14 * f, -0.1, 0.17 * f), (0.14 * f, -0.1, 0.17 * f), (0.13 * f, 1.85, 0.17 * f), (-0.13 * f, 1.85, 0.17 * f)], "thatch", None, 0.95)
            plate(b, [(-0.65 * f if f > 0 else 0.6, 1.22, 0.04 * f), (0.6 if f > 0 else -0.65, 1.22, 0.04 * f), (0.6 if f > 0 else -0.65, 1.36, 0.04 * f), (-0.65 if f > 0 else 0.6, 1.36, 0.04 * f)], "post", f"a{f}", 0.95)
        return
    stick(b, [(0.01, -0.12, 0), (-0.01, 0.95, 0.01), (0.02, 1.86, 0)] if b.lod == 0 else [(0, -0.12, 0), (0.02, 1.86, 0)], 0.2, 0.2, "post", b.pick(7, 4, 4), 0.92, (False, True), key="pole")
    stick(b, [(-0.6, 1.33, 0.02), (0.58, 1.28, 0.02)], 0.1, 0.1, "post", b.pick(4, 3, 3), key="arm", caps=(b.lod == 0,) * 2)
    n = b.pick(9, 5, 4)
    fat = [(0.15, 0.66), (0.2, 0.74), (0.165, 0.9), (0.205, 1.03), (0.15, 1.13)] if b.lod == 0 else [(0.17, 0.66), (0.19, 1.13)]
    b.grid([circle(r, y, n) for r, y in fat], "thatch", lambda i, j, p: (0.14 * j, p[1]), lambda x, y, z: 0.8 if b.lod == 0 and abs(y - 0.9) < 0.02 else 1.05, 80, True)
    if b.lod == 0:
        b.poly(circle(0.15, 1.13, n), "thatch", None, 0.9)
        b.grid([circle(0.178, 0.875, n), circle(0.19, 0.9, n), circle(0.178, 0.925, n)], "canvas", None, 0.8, 70, True)
    # The shield hangs on the arm's left end.
    m = b.pick(10, 6, 4)
    disc = lambda r, z: [(-0.42 + r * math.cos(2 * math.pi * k / m), 1.24 + r * math.sin(2 * math.pi * k / m), z) for k in range(m)]
    if b.lod == 0:
        b.grid([disc(0.23, 0.07), disc(0.235, 0.11), disc(0.19, 0.125)], "board", None, 0.85, 40, True)
        b.poly(disc(0.19, 0.125), "paint", lambda p: (p[0] + 1, p[1]), 1.0, 30)
        with b.at((-0.42, 1.24, 0.12), rx=math.pi / 2):
            lump(b, (0, 0, 0), (0.13, 0.06, 0.13), "iron", "boss", 6, 1)
    else:
        b.poly(disc(0.235, 0.115), "paint", lambda p: (p[0] + 1, p[1]), 1.0)


@part("straw-butt", "prop", (1.4, 1.7, 1.0), (240, 54, 14), ground=0.0, pose="ground", anchors={"mark": (0, 1.05, 0.2)},
      solids=[solid((0, 0.8, -0.05), (0.56, 0.8, 0.22))])
def straw_butt(b):
    """A coil of bound straw on a three-legged easel, with a cloth mark in its middle."""
    n = b.pick(14, 8, 4)
    ring = lambda r, z: [(r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n), z) for k in range(n)]
    with b.at((0, 1.05, 0.04), rx=-0.14):
        if b.lod == 0:
            rows = [ring(0.5, -0.12), ring(0.58, -0.06), ring(0.58, 0.05), ring(0.51, 0.115), ring(0.36, 0.1), ring(0.34, 0.12), ring(0.17, 0.11)]
            b.grid(rows, "thatch", lambda i, j, p: (0.25 * j, 0.12 * i), lambda x, y, z: 0.82 if 0.33 < math.hypot(x, y - 1.05) < 0.37 else 1.05, 60, True)
        else:
            b.grid([ring(0.56, -0.12), ring(0.56, 0.11)], "thatch", lambda i, j, p: (0.4 * j, 0.23 * i), 0.95, 60, True)
            b.poly(ring(0.56, 0.11), "thatch", lambda p: (p[0] + 1, p[1]), 1.05)
        if b.lod < 2:
            b.poly(ring(0.17 if b.lod == 0 else 0.2, 0.113 if b.lod == 0 else 0.13), "canvas", None, 1.15)
            b.poly(ring(0.5, -0.12)[::-1], "thatch", lambda p: (p[0] + 1, p[1]), 0.7)
        if b.lod == 0:
            b.poly([(x * 0.36, y * 0.36, 0.13) for x, y, _ in ring(0.17, 0)], "cloth", None, 1.0)
    legs = [((-0.62, -0.05, 0.16), (-0.2, 1.62, -0.1)), ((0.62, -0.05, 0.16), (0.2, 1.62, -0.1)), ((0, -0.05, -0.62), (0, 1.5, -0.14))]
    for k, (p, q) in enumerate(legs):
        if b.lod == 2:
            w = 0.05 if p[0] <= 0 else -0.05
            b.poly([(p[0] - w, -0.08, p[2]), (p[0] + w, -0.08, p[2]), (q[0], q[1] + 0.05, q[2])], "post", None, 0.9)
            continue
        stick(b, [p, q], 0.085, 0.085, "post", b.pick(4, 3, 3), caps=(False, b.lod == 0), key=f"leg{k}")
    if b.lod == 0:
        stick(b, [(-0.56, 0.42, 0.17), (0.56, 0.44, 0.17)], 0.08, 0.09, "post", key="rest")


@part("weapon-rack", "prop", (2.0, 2.0, 0.5), (330, 84, 16), ground=0.0, pose="ground",
      solids=[solid((0, 0.8, 0), (0.95, 0.8, 0.22))])
def weapon_rack(b):
    """Two rails on feet: blunt staves, wooden swords and a round shield stand in it. Its back is −z."""
    if b.lod == 2:
        for f in (1, -1):
            for y in (0.36, 1.12):
                plate(b, [(-0.95 * f, y - 0.06, 0.05 * f), (0.95 * f, y - 0.06, 0.05 * f), (0.95 * f, y + 0.06, 0.05 * f), (-0.95 * f, y + 0.06, 0.05 * f)], "post", f"r{y}{f}", 0.95)
        for x, z in ((-0.6, 0.09), (0.05, 0.1)):
            top = 2.0 if x < 0 else 1.42
            b.poly([(x - 0.05, 0.02, z), (x + 0.05, 0.02, z), (x + 0.05, top, z - 0.05), (x - 0.05, top, z - 0.05)], "board", None, 1.0)
        plate(b, [(-0.9, 0, 0.24), (-0.9, 0, -0.24), (-0.9, 1.3, 0)], "post", "foot", 0.85)
        plate(b, [(0.9, 0, -0.24), (0.9, 0, 0.24), (0.9, 1.3, 0)], "post", "foot2", 0.85)
        return
    q = b.pick(4, 3, 3)
    for s in (-1, 1):
        stick(b, [(s * 0.9, 0.0, 0), (s * 0.88, 1.3, 0)], 0.11, 0.11, "post", q, caps=(False, b.lod == 0), key=f"post{s}")
        if b.lod < 2:
            stick(b, [(s * 0.9, 0.05, -0.24), (s * 0.9, 0.05, 0.24)], 0.11, 0.1, "post", q, caps=(b.lod == 0,) * 2, key=f"foot{s}")
    for y in (0.36, 1.12):
        stick(b, [(-0.95, y, 0), (0, y - 0.015, 0), (0.95, y, 0)] if b.lod == 0 else [(-0.95, y, 0), (0.95, y, 0)], 0.09, 0.08, "post", q, caps=(b.lod == 0,) * 2, key=f"rail{y}")
    # Staves, two with a blunt leather head.
    for k, (x, top) in enumerate(((-0.72, 1.98), (-0.55, 1.86), (-0.38, 1.95))[: b.pick(3, 2, 0)]):
        z = 0.085
        stick(b, [(x, 0.03, z + 0.05), (x + 0.02, top, z - 0.04)], 0.05, 0.05, "board", b.pick(5, 3, 3), caps=(False, b.lod == 0), key=f"staff{k}", tone=(1.1, 0.95, 1.0)[k])
        if b.lod == 0 and k != 1:
            lump(b, (x + 0.02, top - 0.1, z - 0.04), (0.1, 0.13, 0.1), "canvas", f"head{k}", 6, 2, 0.8)
    # Wooden swords, point down.
    for k, x in enumerate((-0.12, 0.07, 0.26)[: b.pick(3, 2, 0)]):
        z = 0.1
        if b.lod == 0:
            stick(b, [(x, 0.3, z), (x, 1.17, z)], 0.075, 0.05, "board", key=f"blade{k}", tone=(1.15, 1.0, 1.08)[k], taper=1.15)
            stick(b, [(x - 0.11, 1.2, z), (x + 0.11, 1.2, z)], 0.055, 0.06, "post", key=f"guard{k}")
            stick(b, [(x, 1.2, z), (x, 1.42, z)], 0.05, 0.05, "post", 5, key=f"grip{k}", caps=(False, True))
        else:
            b.poly([(x - 0.045, 0.3, z), (x + 0.045, 0.3, z), (x + 0.04, 1.42, z), (x - 0.04, 1.42, z)], "board", None, 1.05)
    # A round shield leans on the rails.
    m = b.pick(12, 7, 4)
    disc = lambda r, z: [(0.62 + r * math.cos(2 * math.pi * k / m), 0.74 + r * math.sin(2 * math.pi * k / m), z) for k in range(m)]
    if b.lod == 0:
        b.grid([disc(0.31, 0.07), disc(0.32, 0.12), disc(0.27, 0.14)], "board", None, 0.85, 40, True)
        b.poly(disc(0.27, 0.14), "paint", lambda p: (p[0] + 1, p[1]), 1.0, 30)
        with b.at((0.62, 0.74, 0.135), rx=math.pi / 2):
            lump(b, (0, 0, 0), (0.17, 0.07, 0.17), "iron", "boss", 7, 1)
    else:
        b.poly(disc(0.32, 0.13), "paint", lambda p: (p[0] + 1, p[1]), 1.0)


@part("great-chair", "prop", (0.95, 1.6, 0.8), (190, 56, 16), ground=0.0, pose="ground", anchors={"seat": (0, 0.55, 0.05)},
      solids=[solid((0, 0.3, 0.02), (0.42, 0.3, 0.36)), solid((0, 1.0, -0.3), (0.42, 0.55, 0.07))])
def great_chair(b):
    """A heavy chair with a high, rounded back and a cushion: where whoever leads the place sits."""
    if b.lod == 2:
        carton(b, (0, 0.27, 0.02), (0.9, 0.54, 0.74), "board", 0.9, ("-y",), "seat")
        for f in (1, -1):
            plate(b, [(-0.42 * f, 0.5, -0.3 + 0.03 * f), (0.42 * f, 0.5, -0.3 + 0.03 * f), (0.3 * f, 1.6, -0.35 + 0.03 * f), (-0.3 * f, 1.6, -0.35 + 0.03 * f)], "board", f"b{f}", 1.0)
        return
    q = b.pick(4, 4, 4)
    for s in (-1, 1):
        stick(b, [(s * 0.4, 0, 0.33), (s * 0.4, 0.84, 0.33)], 0.1, 0.1, "post", q, caps=(False, True), key=f"leg{s}")
        stick(b, [(s * 0.4, 0, -0.3), (s * 0.41, 1.32, -0.34)], 0.1, 0.1, "post", q, caps=(False, True), key=f"stile{s}")
        if b.lod == 0:
            stick(b, [(s * 0.4, 0.86, 0.4), (s * 0.4, 0.86, -0.3)], 0.12, 0.07, "post", key=f"rest{s}", tone=1.12)
            plate(b, [(s * 0.4, 0.1, 0.3), (s * 0.4, 0.1, -0.3), (s * 0.4, 0.46, -0.3), (s * 0.4, 0.46, 0.3)][:: s], "board", f"side{s}", 0.9)
    carton(b, (0, 0.44, 0.01), (0.78, 0.1, 0.68), "board", 1.0, () if b.lod == 0 else ("-x", "+x", "-z"), "seat")
    if b.lod == 0:
        lump(b, (0, 0.49, 0.03), (0.66, 0.1, 0.56), "cloth", "cushion", 8, 2, 1.0, 0.45, 0.03)
        plate(b, [(-0.4, 0.1, 0.32), (0.4, 0.1, 0.32), (0.4, 0.4, 0.32), (-0.4, 0.4, 0.32)], "board", "apron", 0.85)
    # The back: boards under a rounded head.
    n = b.pick(8, 4, 2)
    top = [(0.4 * math.cos(math.pi * k / n), 1.26 + 0.32 * math.sin(math.pi * k / n)) for k in range(n + 1)]
    out = [(-0.4, 0.46), (0.4, 0.46)] + top
    lean = lambda y: -0.29 - 0.04 * (y - 0.46)
    for f in (1, -1):
        pts = [(x, y, lean(y) + f * 0.035) for x, y in out]
        b.poly(pts if f > 0 else pts[::-1], "board", lambda p: (p[1], 0.5 + p[0]), 1.0, 30)
    if b.lod == 0:
        b.sweep([(x, y, lean(y)) for x, y in top], [(0.05, -0.07), (0.05, 0.07), (-0.03, 0.07), (-0.03, -0.07)], "post", (0, 0, 1), True, (True, True), 1.05, 40, key="crest")
    else:
        rows = [[(x, y, lean(y) + z) for x, y in top] for z in (0.035, -0.035)]
        b.grid(rows, "board", None, 1.0, 40)
