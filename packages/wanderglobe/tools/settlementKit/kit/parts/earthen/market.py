"""What stands on a square and between houses: a stall under a cloth, water, grain, and the low
walls that close a row."""

import math

from ...lib import BAY, part, smooth, solid, span
from .mud import HALF, splash, tone_of
from .openings import jar, leaf


@part("yard-wall", "shell", (BAY, 2.4, 0.5), (110, 30, 12), tile=True, solids=[solid((0, 0.7, 0), (HALF, 1.15, 0.19))])
def yard_wall(b):
    """A mud wall between two houses or round a yard, its foot in the ground."""
    h = 1.85
    xs = span(-HALF, HALF, b.segs(BAY))
    side = b.pick([(-0.45, 0.27), (0, 0.27), (0.35, 0.22), (0.9, 0.18), (h - 0.1, 0.15), (h, 0.07)], [(-0.45, 0.27), (0.35, 0.22), (h, 0.1)], [(-0.45, 0.24), (h, 0.15)])
    prof = side + [(y, -z) for y, z in side[::-1]]

    def at(x, y, z):
        if b.lod:
            return (x, y, z)
        j = b.joint(x, 0.4)
        s = 1 if z > 0 else -1
        return (x, y + 0.07 * b.noise("top", x, cell=0.8) * j * smooth(1.3, 1.85, y), z + s * 0.025 * b.noise("skin", x, y, s, cell=0.7) * j * smooth(0, 0.4, y))

    b.grid([[at(x, y, z) for x in xs] for y, z in prof], "plaster", lambda i, j, p: (p[0] + HALF, p[1] if i < len(side) else 2 * h - p[1]), tone_of(b), 60)
    # Closed at both ends: a wall may end at a gate or short of a house.
    for x in (-HALF, HALF):
        ring = [(x, y, z) for y, z in prof]
        b.poly(ring if x > 0 else ring[::-1], "plaster", lambda p: (p[2], p[1]), 0.9, 40)


@part("garden-gate", "prop", (1.3, 1.85, 1.0), (300, 90, 20), anchors={"door": (0, 0, 0)},
      solids=[solid((-0.575, 0.95, 0), (0.075, 1.0, 0.16)), solid((0.575, 0.95, 0), (0.075, 1.0, 0.16)), solid((-0.5, 0.55, -0.45), (0.03, 0.5, 0.42))])
def garden_gate(b):
    """The way into a yard: two mud piers, and a plank leaf left open."""
    n = b.pick(8, 6, 4)
    prof = b.pick([(0.125, -0.15), (0.122, 0.3), (0.115, 1.45), (0.095, 1.6), (0.05, 1.68), (0.0, 1.69)], [(0.125, -0.15), (0.115, 1.5), (0.0, 1.69)], [(0.12, -0.15), (0.1, 1.67)])
    for s in (-1, 1):
        with b.at((s * 0.56, 0, 0), scale=(0.72, 1, 1.6)):
            b.lathe(prof, n, "plaster", tone=lambda x, y, z: splash(y), start=math.pi / n)
    with b.at((-0.49, 0, -0.03), ry=math.pi / 2 * 0.97):
        leaf(b, 0.0, 0.82, 1.15, 0.0, "leaf", "board", False)
        b.poly([(0.82, 0.03, -0.022), (0, 0.03, -0.022), (0, 1.15, -0.022), (0.82, 1.15, -0.022)], "board", None, 0.8)


@part("market-stall", "prop", (3.0, 2.75, 2.2), (1080, 370, 40), pose="ground", anchors={"lamp": (-1.2, 1.9, 0.75)},
      solids=[solid((0, 0.42, 0.45), (1.2, 0.42, 0.3)), solid((-1.35, 1.1, -0.85), (0.06, 1.1, 0.06)), solid((1.35, 1.1, -0.85), (0.06, 1.1, 0.06)),
              solid((-1.35, 1.1, 0.92), (0.06, 1.1, 0.06)), solid((1.35, 1.1, 0.92), (0.06, 1.1, 0.06))])
def market_stall(b):
    """A cloth on four crooked poles over a bench of mud, baskets and jars on it."""
    w = 1.35
    top = lambda x, z: 2.46 - 0.26 * smooth(-0.9, 1.0, z)
    if b.lod < 2:
        for s in (-1, 1):
            for z in (-0.85, 0.92):
                b.beam((s * w, 0, z), (s * (w - 0.03), top(0, z) + 0.12, z), 0.085, 0.085, "post", (0, 0, 1), 0.0, b.pick(3, 1, 1), 0.02, key=f"p{s}{z}")
    nx, nz = b.pick((10, 6), (5, 3), (1, 1))
    sag = lambda x, z: 0.17 * math.cos(math.pi * x / (2 * w)) * math.cos(math.pi * (z - 0.05) / 2.2) if b.lod < 2 else 0.1
    at = lambda x, z: (x, top(x, z) - sag(x, z), z)
    band = lambda x, y, z: 0.76 if b.lod < 2 and int((x + 1.5) / 0.3 - 1e-6) % 2 else 1.08
    rows = [[at(x, z) for x in span(-1.45, 1.45, nx)] for z in span(1.05, -0.95, nz)]
    uv = lambda i, j, p: (p[0] + 1.5, 1.1 - p[2])
    b.grid(rows, "cloth", uv, band, 70)
    b.grid([[(x, y - 0.014, z) for x, y, z in r] for r in rows], "cloth", uv, 0.6, 70, flip=True)
    if b.lod < 2:
        low = [(x, y - 0.17 - (0.04 if k % 2 else 0), z + 0.015) for k, (x, y, z) in enumerate(rows[0])]
        b.grid([low, rows[0]], "cloth", None, band, 70)
        b.grid([[(x, y, z - 0.014) for x, y, z in low], [(x, y, z - 0.014) for x, y, z in rows[0]]], "cloth", None, 0.65, 70, flip=True)
    # The bench the wares lie on.
    prof = b.pick([(0, 0.8), (0.4, 0.76), (0.74, 0.72), (0.8, 0.62), (0.8, 0.24), (0.7, 0.18), (0, 0.14)], [(0, 0.8), (0.78, 0.72), (0.78, 0.2), (0, 0.14)], [(0, 0.8), (0.78, 0.72), (0.78, 0.2)])
    b.grid([[(x, y, z) for x in span(-1.2, 1.2, b.pick(4, 2, 1))] for y, z in prof], "plaster", None, lambda x, y, z: 0.84 + 0.2 * smooth(0, 0.8, y), 60)
    for s in (-1, 1):
        end = [(s * 1.2, y, z) for y, z in prof]
        b.poly(end[::-1] if s > 0 else end, "plaster", lambda p: (p[2], p[1]), 0.88, 30)
    if b.lod == 2:
        return
    r = b.rng("wares")
    for k in range(b.pick(4, 2, 0)):
        x = -0.92 + 0.5 * k
        n = b.pick(10, 6, 0)
        with b.at((x, 0.79, 0.47 + r.uniform(-0.05, 0.05))):
            b.lathe([(0.14, 0), (0.2, 0.14), (0.185, 0.14), (0.13, 0.08)], n, "thatch", tone=0.9)
            heap = ("earth", "thatch", "turf", "earth")[k]
            b.lathe([(0.18, 0.12), (0.1, 0.2), (0, 0.23)], n, heap, tone=(1.5, 1.35, 0.9, 1.1)[k])
    jar(b, (0.98, 0.79, 0.42), 0.13, 0.34, "earth", b.pick(10, 6, 4), 1.4)
    jar(b, (1.0, 0.0, -0.45), 0.26, 0.66, "earth", b.pick(10, 6, 4), 1.2)


@part("well-roofed", "prop", (2.7, 3.1, 2.2), (520, 200, 40), pose="ground", anchors={"lamp": (0.98, 1.75, 0.2)},
      solids=[solid((0, 0.45, 0), (0.95, 0.45, 0.62)), solid((0, 0.45, 0), (0.62, 0.45, 0.95)), solid((-1.12, 1.1, 0), (0.17, 1.1, 0.2)), solid((1.12, 1.1, 0), (0.17, 1.1, 0.2))])
def well(b):
    """A well: a worn ring of mud, two piers, and a trunk across them with a rope and a skin."""
    n = b.pick(16, 9, 5)
    ring = b.pick([(1.02, -0.1), (0.98, 0.3), (0.92, 0.72), (0.84, 0.84), (0.72, 0.84), (0.66, 0.74), (0.64, 0.1)],
                  [(1.02, -0.1), (0.92, 0.72), (0.8, 0.84), (0.66, 0.74), (0.64, 0.1)], [(1.0, -0.1), (0.9, 0.84), (0.0, 0.7)])
    b.lathe(ring, n, "plaster", tone=lambda x, y, z: (0.84 + 0.18 * smooth(0, 0.8, y)) * (0.45 if math.hypot(x, z) < 0.7 and y < 0.5 else 1))
    if b.lod < 2:
        b.poly([(0.65 * math.cos(a), 0.12, -0.65 * math.sin(a)) for a in span(0, 2 * math.pi, n)[:-1]], "pane", None, 0.3, ao=0)
    for s in (-1, 1):
        with b.at((s * 1.14, 0, 0), scale=(0.85, 1, 1)):
            b.lathe(b.pick([(0.32, -0.1), (0.26, 0.6), (0.2, 1.8), (0.17, 2.2), (0.0, 2.3)], [(0.32, -0.1), (0.2, 1.8), (0.0, 2.3)], [(0.28, -0.1), (0.18, 2.25)]),
                    b.pick(9, 6, 4), "plaster", tone=lambda x, y, z: splash(y))
    b.beam((-1.32, 2.12, 0), (1.32, 2.06, 0), 0.17, 0.17, "post", (0, 1, 0), 0.02, b.pick(4, 1, 1), 0.02, key="trunk")
    if b.lod == 2:
        return
    b.beam((0.1, 2.1, 0.09), (0.1, 1.06, 0.09), 0.03, 0.03, "canvas", (0, 0, 1), 0.0, 1, key="rope")
    with b.at((0.1, 0.78, 0.09)):
        b.lathe([(0.05, 0), (0.15, 0.08), (0.14, 0.22), (0.04, 0.32)], b.pick(8, 5, 0), "earth", tone=0.75)


@part("cistern-mud", "prop", (4.4, 1.9, 4.4), (360, 120, 30), pose="ground",
      solids=[solid((0, 0.5, 0), (1.95, 0.6, 1.2)), solid((0, 0.5, 0), (1.2, 0.6, 1.95)), solid((0, 1.2, 0), (1.1, 0.5, 1.1))])
def cistern_mud(b):
    """A cistern where rain is led to: a low vault of mud over the pool, and a hatch to draw from."""
    n = b.pick(20, 11, 6)
    p = b.pick([(2.2, -0.15), (2.14, 0.35), (2.0, 0.52), (1.86, 0.55), (1.78, 0.72), (1.5, 1.14), (1.05, 1.5), (0.5, 1.7), (0.0, 1.76)],
               [(2.2, -0.15), (2.0, 0.52), (1.8, 0.62), (1.4, 1.22), (0.0, 1.76)], [(2.15, -0.15), (1.8, 0.62), (0.0, 1.76)])
    b.lathe(p, n, "plaster", tone=lambda x, y, z: (0.85 + 0.17 * smooth(0, 1, y)) * (1 + (0.06 * b.noise("skin", x, y, z, cell=0.9) if b.lod == 0 else 0)))
    if b.lod == 2:
        return
    # The hatch, toward the front, with a step before it.
    b.box((0, 0.78, 1.5), (0.98, 0.92, 0.72), "plaster", 0.98, 0.05, drop=("-y", "-z"))
    b.box((0, 0.8, 1.855), (0.6, 0.66, 0.03), "pane", 0.25, drop=("-z",))
    b.box((0, 0.12, 2.1), (1.2, 0.26, 0.5), "stone", 1.0, 0.03, drop=("-y", "-z"))


@part("granary-mud", "prop", (2.5, 3.7, 2.5), (420, 140, 32), pose="ground", solids=[solid((0, 1.2, 0), (1.0, 1.2, 0.68)), solid((0, 1.2, 0), (0.68, 1.2, 1.0))])
def granary_mud(b):
    """A granary: a great jar of mud on stones, filled from above under a hat of straw."""
    n = b.pick(16, 9, 5)
    if b.lod < 2:
        for k in range(b.pick(6, 4, 0)):
            a = 2 * math.pi * k / b.pick(6, 4, 1) + 0.3
            b.box((0.72 * math.cos(a), 0.1, 0.72 * math.sin(a)), (0.34, 0.34, 0.34), "stone", 0.95, 0.05, drop=("-y",))
    b.lathe(b.pick([(0.0, 0.26), (0.84, 0.26), (0.98, 0.42), (1.08, 1.0), (1.06, 1.6), (0.94, 2.15), (0.8, 2.4)],
                   [(0.0, 0.26), (0.9, 0.26), (1.08, 1.1), (0.8, 2.4)], [(0.9, 0.0), (1.05, 1.1), (0.8, 2.4)]), n, "plaster",
            tone=lambda x, y, z: (0.88 + 0.14 * smooth(0.3, 1.4, y)) * (1 + (0.06 * b.noise("skin", x, y, z, cell=0.7) if b.lod == 0 else 0)))
    rag = lambda k: 1 + (0.05 * (k % 3 - 1) if b.lod == 0 else 0)
    ang = [2 * math.pi * k / n for k in range(n)]
    hat = b.pick(((1.2, 2.18), (1.0, 2.52), (0.62, 3.02), (0.2, 3.5), (0.04, 3.62)), ((1.2, 2.18), (0.62, 3.02), (0.05, 3.6)), ((1.2, 2.18), (0.05, 3.6)))
    b.grid([[(q * (rag(k) if i == 0 else 1) * math.cos(a), y - (0.04 * (k % 2) if i == 0 and b.lod == 0 else 0), -q * math.sin(a)) for k, a in enumerate(ang)] for i, (q, y) in enumerate(hat)],
           "thatch", None, 0.98, 60, True)
    if b.lod < 2:
        b.grid([[(q * math.cos(a), y, -q * math.sin(a)) for a in ang] for q, y in ((0.7, 2.42), (1.18, 2.17))], "thatch", None, 0.5, 60, True)
        b.box((0, 1.55, 1.02), (0.4, 0.44, 0.1), "board", 0.95, drop=("-z",))


@part("trough", "prop", (2.0, 0.6, 0.7), (110, 40, 14), pose="ground", solids=[solid((0, 0.26, 0), (0.98, 0.27, 0.33))])
def trough(b):
    """A trough of mud, water in it."""
    xs = span(-1, 1, b.pick(4, 2, 1))
    prof = b.pick([(-0.03, 0.34), (0.3, 0.32), (0.52, 0.29), (0.55, 0.24), (0.52, 0.2), (0.4, 0.18)], [(-0.03, 0.34), (0.55, 0.27), (0.4, 0.18)], [(-0.03, 0.34), (0.55, 0.27), (0.4, 0.2)])
    tone = lambda x, y, z: 0.84 + 0.2 * smooth(0, 0.5, y)
    for s in (0, 1):
        with b.at(ry=s * math.pi):
            b.grid([[(x, y, z) for x in xs] for y, z in prof], "plaster", None, tone, 60)
            end = [(1, y, z) for y, z in prof[:-1]] + [(1, y, -z) for y, z in prof[:-1][::-1]]
            b.poly(end[::-1], "plaster", lambda p: (p[2], p[1]), 0.92)
            if b.lod < 2:
                b.grid([[(0.88, 0.4, z) for z in (-0.2, 0.2)], [(0.9, 0.54, z) for z in (-0.24, 0.24)], [(1.0, 0.53, z) for z in (-0.29, 0.29)]], "plaster", None, 0.95)
    b.poly([(-0.9, 0.42, 0.2), (0.9, 0.42, 0.2), (0.9, 0.42, -0.2), (-0.9, 0.42, -0.2)], "pane", None, 0.6, ao=0)


@part("notice-board", "prop", (1.6, 2.3, 0.6), (240, 70, 14), solids=[solid((0, 1.0, 0), (0.78, 1.05, 0.12))])
def notice_board(b):
    """Boards between two posts under a mat of reeds, for the news of the place."""
    for s in (-1, 1):
        if b.lod < 2:
            b.beam((s * 0.7, -0.15, 0), (s * 0.68, 2.0, 0), 0.11, 0.11, "post", (0, 0, 1), 0.02, b.pick(3, 1, 1), 0.015, key=f"post{s}")
    m = b.pick(4, 1, 1)
    for k in range(m):
        h = 0.92 / m
        b.box((0, 0.78 + h * (k + 0.5), 0.02), (1.34, h - (0.012 if m > 1 else 0), 0.05), "board", 0.92 + 0.07 * (k % 2))
    rows = [[(x, 2.0 - 0.28 * (abs(z) / 0.3) ** 1.3, z) for x in span(-0.8, 0.8, b.pick(4, 2, 1))] for z in b.pick((0.3, 0.12, -0.12, -0.3), (0.3, 0, -0.3), (0.3, 0, -0.3))]
    b.grid([[(x, y + 0.07, z) for x, y, z in r] for r in rows], "thatch", None, 1.0, 60)
    b.grid([[(x, y + 0.02, z) for x, y, z in r] for r in rows], "thatch", None, 0.6, 60, flip=True)
    if b.lod:
        return
    r = b.rng("sheets")
    for k in range(4):
        x, y, t = -0.48 + 0.31 * k, 1.25 + r.uniform(-0.12, 0.14), r.uniform(-0.08, 0.08)
        with b.at((x, y, 0.052 + 0.002 * k), rz=t):
            b.poly([(-0.11, -0.15, 0), (0.11, -0.15, 0), (0.11, 0.15, 0), (-0.11, 0.15, 0)], "canvas", None, 1.15)


@part("lantern-post", "prop", (0.6, 2.7, 0.6), (170, 90, 24), pose="ground", anchors={"lamp": (0, 2.03, 0.3)}, solids=[solid((0, 1.1, 0), (0.14, 1.1, 0.14))])
def lantern_post(b):
    """A clay lamp hung from a crooked pole set in a foot of mud."""
    b.lathe([(0.24, -0.05), (0.2, 0.3), (0.08, 0.42)], b.pick(8, 5, 4), "plaster", tone=lambda x, y, z: splash(y))
    b.beam((0, 0.2, 0), (0.02, 2.5, 0.0), 0.085, 0.085, "post", (0, 0, 1), 0.0, b.pick(4, 1, 1), 0.02, key="pole")
    if b.lod < 2:
        b.beam((0.02, 2.4, -0.08), (0.0, 2.46, 0.36), 0.05, 0.05, "post", (0, 1, 0), 0.0, 1, key="arm")
    n = b.pick(8, 5, 4)
    with b.at((0, 1.88, 0.3)):
        b.lathe([(0.05, 0), (0.12, 0.06)], n, "earth", tone=1.2)
        b.lathe([(0.115, 0.06), (0.115, 0.24)], n, "pane")
        b.lathe([(0.13, 0.24), (0.05, 0.38), (0.0, 0.41)], n, "earth", tone=1.2)
