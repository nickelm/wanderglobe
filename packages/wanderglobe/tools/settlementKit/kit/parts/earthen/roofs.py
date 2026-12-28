"""What stands over an earthen roof: parapets with soft crests, raised corners, spouts, domes."""

import math

from ...lib import BAY, part, smooth, solid, span
from .mud import CORNER, HALF

PARAPET, THICK = 0.8, 0.3


def crest(b, h):
    """The parapet's section from its outer foot over the crest to its inner foot: (y, z)."""
    return b.pick(
        [(0, 0), (h * 0.55, 0.0), (h * 0.86, -0.035), (h, -0.11), (h, -0.19), (h * 0.86, -0.265), (0, -THICK)],
        [(0, 0), (h * 0.8, 0.0), (h, -0.15), (h * 0.8, -THICK), (0, -THICK)],
        [(0, 0), (h, 0), (h, -THICK), (0, -THICK)],
    )


wash = lambda x, y, z: 1.02 + 0.06 * smooth(0.3, 0.75, y)


@part("parapet-mud-bay", "shell", (BAY, PARAPET, THICK), (60, 30, 6), tile=True,
      solids=[solid((0, PARAPET / 2, -THICK / 2), (HALF, PARAPET / 2, THICK / 2))])
def parapet_mud_bay(b):
    """A wall round the roof, worn round along its top."""
    xs = span(-HALF, HALF, b.segs(BAY))
    # The crest is never level but at its joints.
    dip = lambda x: 0.05 * b.noise("dip", x, cell=0.7) * b.joint(x, 0.4) if b.lod == 0 else 0
    rows = [[(x, y + dip(x) * smooth(0.3, 0.8, y), z) for x in xs] for y, z in crest(b, PARAPET)]
    b.grid(rows, "plaster", lambda i, j, p: (p[0] + HALF, 0.2 * i + p[1] * 0.5), wash, 70)
    if b.lod < 2:
        for s in (-1, 1):
            end = [(s * HALF, y, z) for y, z in crest(b, PARAPET)]
            b.poly(end if s < 0 else end[::-1], "plaster", lambda p: (p[2], p[1]), 0.95, 30, ao=0)


def corner(b, rise):
    n = b.pick(6, 4, 2)
    ang = span(0, math.pi / 2, n)
    rows = []
    for y, z in crest(b, PARAPET):
        row = []
        for a in ang:
            r = CORNER + z
            up = y * (1 + rise * math.sin(2 * a) ** 1.2) if y > 0 else 0
            row.append((-CORNER + r * math.sin(a), up, -CORNER + r * math.cos(a)))
        rows.append(row)
    b.grid(rows, "plaster", lambda i, j, p: (CORNER * ang[j], 0.2 * i + p[1] * 0.5), wash, 75)


@part("parapet-corner", "shell", (CORNER, PARAPET, CORNER), (80, 40, 12), pose="ground")
def parapet_corner(b):
    """The parapet's soft corner, raised a little as a hand leaves it."""
    corner(b, 0.12)


@part("parapet-horn", "shell", (CORNER, PARAPET * 1.5, CORNER), (80, 40, 12), pose="ground")
def parapet_horn(b):
    """A corner drawn up to a blunt horn, on a house of standing."""
    corner(b, 0.5)


@part("spout-wood", "detail", (0.2, 0.18, 0.85), (50, 30, 10))
def spout_wood(b):
    """Half a hollow log that throws the roof's water clear of the wall."""
    if b.lod == 2:
        b.box((0, 0.09, 0.38), (0.16, 0.12, 0.94), "post", drop=("-z",))
        return
    n = b.pick(5, 3, 0)
    arc = [(0.085 * math.cos(a), 0.085 * math.sin(a)) for a in span(math.pi, 2 * math.pi, n)]
    inner = [(x * 0.68, y * 0.68) for x, y in arc]
    b.sweep([(0, 0.13, -0.1), (0, 0.06, 0.85)], arc + inner[::-1], "post", (0, 1, 0), True, (True, True), 0.95, 60)


R, UP = 2.0, 1.75


@part("dome-mud", "shell", (2 * R, UP, 2 * R), (520, 180, 40), pose="ground")
def dome_mud(b):
    """A shell of brick under plaster on a low ring, a small vent at its top. A plain store's or
    room's roof: no finial and no sign on it."""
    n = b.pick(20, 12, 6)
    ring = [(R, 0), (R, 0.2), (R * 0.965, 0.26)]
    t = b.pick(span(0, 1, 7), span(0, 1, 3), (0, 0.6, 1))
    # A little steeper than a half sphere: earth has to stand on itself.
    shell = [(R * 0.94 * math.cos(q * math.pi / 2) ** 0.9 if q < 1 else 0.17, 0.26 + (UP - 0.36) * math.sin(q * math.pi / 2) ** 1.08) for q in t]
    prof = (ring if b.lod == 0 else [(R, 0), (R * 0.965, 0.24)] if b.lod == 1 else [(R, 0)]) + shell
    top = shell[-1][1]
    if b.lod < 2:
        prof += [(0.2, top + 0.02), (0.2, top + 0.1), (0.0, top + 0.1)]
    ang = [2 * math.pi * j / n for j in range(n)]
    lump = lambda a, y: 0.02 * b.noise("lump", math.cos(a) * 2, y, math.sin(a) * 2, cell=0.8) if b.lod == 0 and y > 0.3 else 0
    rows = [[((r + lump(a, y)) * math.sin(a), y, (r + lump(a, y)) * math.cos(a)) for a in ang] for r, y in prof]
    b.grid(rows, "plaster", None, lambda x, y, z: 0.9 + 0.14 * smooth(0.1, 1.3, y), 60, True)


@part("roof-vent", "detail", (0.6, 0.85, 0.6), (160, 40, 8), anchors={"smoke": (0, 0.95, 0)}, pose="ground",
      solids=[solid((0, 0.4, 0), (0.28, 0.4, 0.28))])
def roof_vent(b):
    """The kitchen's smoke hole: a jar without its bottom, set in mud."""
    b.lathe(b.pick([(0.3, 0), (0.27, 0.2), (0.2, 0.42), (0.17, 0.5)], [(0.3, 0), (0.17, 0.5)], [(0.3, 0), (0.15, 0.85)]), b.pick(9, 6, 4), "plaster", tone=0.95)
    if b.lod == 2:
        return
    b.lathe(b.pick([(0.15, 0.48), (0.2, 0.62), (0.17, 0.78), (0.14, 0.85), (0.09, 0.85), (0.08, 0.7), (0.0, 0.7)], [(0.15, 0.48), (0.2, 0.62), (0.13, 0.85)], []), b.pick(9, 6, 0), "earth", tone=1.1)
