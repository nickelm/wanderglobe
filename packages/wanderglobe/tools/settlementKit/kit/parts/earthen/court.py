"""The court: its wall, its gate, its shade, and what stands in it."""

import math

from ...lib import BAY, part, smooth, solid, span
from .mud import HALF, flare, heights, splash, tone_of
from .openings import jar, leaf

WALL_H, THICK = 2.1, 0.36
GATE_H = 2.9


def section(b):
    """The court wall's section from its outer foot over the crest to its inner foot: (y, z)."""
    h = WALL_H
    f = flare
    back = lambda y: -THICK - f(y)
    return b.pick(
        [(0, f(0)), (0.35, f(0.35)), (0.8, f(0.8)), (1.75, 0), (h - 0.08, -0.05), (h, -THICK / 2), (h - 0.08, 0.05 - THICK),
         (1.75, -THICK), (0.8, back(0.8)), (0.35, back(0.35)), (0, back(0))],
        [(0, f(0)), (0.8, f(0.8)), (h, -0.1), (h, 0.1 - THICK), (0.8, back(0.8)), (0, back(0))],
        [(0, 0), (h, 0), (h, -THICK), (0, -THICK)],
    )


@part("court-wall-bay", "shell", (BAY, WALL_H, THICK), (80, 20, 6), tile=True,
      solids=[solid((0, WALL_H / 2, -THICK / 2), (HALF, WALL_H / 2, THICK / 2))])
def court_wall_bay(b):
    """The wall that closes a court, plastered on both sides, its top worn round."""
    xs = span(-HALF, HALF, b.segs(BAY))
    prof = section(b)

    def at(x, y, z):
        if b.lod:
            return (x, y, z)
        j = b.joint(x, 0.4)
        side = 1 if z > -THICK / 2 else -1
        return (x, y + 0.06 * b.noise("top", x, cell=0.8) * j * smooth(1.6, 2.1, y),
                z + side * 0.02 * b.noise("skin", x, y, side, cell=0.7) * j * smooth(0, 0.4, y) * smooth(0, 0.3, WALL_H - y))

    b.grid([[at(x, y, z) for x in xs] for y, z in prof], "plaster",
           lambda i, j, p: (p[0] + HALF, prof[i][0] if i <= len(prof) // 2 else 2 * WALL_H - prof[i][0]), tone_of(b), 60)


@part("court-wall-post", "shell", (0.52, WALL_H + 0.2, 0.52), (110, 40, 12), pose="ground",
      solids=[solid((0, WALL_H / 2, 0), (0.24, WALL_H / 2, 0.24))])
def court_wall_post(b):
    """The rounded pier at a court wall's corner."""
    h = WALL_H + 0.2
    prof = b.pick([(0.34, 0), (0.3, 0.4), (0.27, 1.0), (0.26, h - 0.28), (0.21, h - 0.09), (0.1, h), (0.0, h)],
                  [(0.34, 0), (0.27, 1.0), (0.22, h - 0.1), (0.0, h)], [(0.3, 0), (0.26, h), (0.0, h)])
    b.lathe(prof, b.pick(10, 7, 4), "plaster", tone=lambda x, y, z: splash(y), start=math.pi / 4)


GATE_HALF = 0.75


@part("gate-mud", "shell", (BAY, GATE_H, 0.6), (420, 170, 50), opening=(1.5, 2.3), anchors={"door": (0, 0, 0)},
      solids=[solid((-0.975, GATE_H / 2, -0.18), (0.225, GATE_H / 2, 0.3)), solid((0.975, GATE_H / 2, -0.18), (0.225, GATE_H / 2, 0.3)),
              solid((0, 2.62, -0.18), (0.75, 0.28, 0.3)),
              solid((-0.8, 1.1, -0.85), (0.05, 1.1, 0.38)), solid((0.8, 1.1, -0.85), (0.05, 1.1, 0.38))])
def gate_mud(b):
    """A gateway of two thick piers under a beam and a soft crown, its two leaves folded inward."""
    z0, z1 = 0.12, -0.48
    n = b.pick(8, 5, 4)
    for s in (-1, 1):
        with b.at((s * 0.975, 0, (z0 + z1) / 2)):
            # A pier with rounded arrises, swollen at its foot.
            def ring(y, grow):
                hx, hz, c = 0.225 + grow, 0.3 + grow, b.pick(0.09, 0.07, 0.0)
                if b.lod == 2:
                    return [(hx, y, hz), (hx, y, -hz), (-hx, y, -hz), (-hx, y, hz)]
                return [(hx - c, y, hz), (hx, y, hz - c), (hx, y, c - hz), (hx - c, y, -hz), (c - hx, y, -hz), (-hx, y, c - hz), (-hx, y, hz - c), (c - hx, y, hz)]
            ys = b.pick(((0, 0.08), (0.35, 0.05), (0.9, 0.01), (2.3, 0)), ((0, 0.08), (0.9, 0.01), (2.3, 0)), ((0, 0.04), (2.3, 0)))
            b.grid([ring(y, g) for y, g in ys], "plaster", None, lambda x, y, z: splash(y), 60, True)
    # The crown over the opening: its underside is the beams.
    xs = span(-1.2, 1.2, b.pick(8, 4, 2))
    top = lambda x: GATE_H - 0.22 * (x / 1.2) ** 2 + (0.1 * smooth(0.95, 1.2, abs(x)) if b.lod < 2 else 0)
    ny = b.pick(3, 2, 1)
    prof = lambda x: b.pick([(2.3, z0), (top(x) - 0.14, z0), (top(x), z0 - 0.14), (top(x), z1 + 0.14), (top(x) - 0.14, z1), (2.3, z1)],
                            [(2.3, z0), (top(x), z0 - 0.08), (top(x), z1 + 0.08), (2.3, z1)], [(2.3, z0), (top(x), z0), (top(x), z1), (2.3, z1)])
    rows = list(zip(*[[(x, y, z) for y, z in prof(x)] for x in xs]))
    b.grid(rows, "plaster", None, lambda x, y, z: 0.98 + 0.05 * smooth(2.4, 2.9, y), 60)
    for s in (-1, 1):
        end = [(s * 1.2, y, z) for y, z in prof(s * 1.2)]
        b.poly(end if s < 0 else end[::-1], "plaster", lambda p: (p[2], p[1]), 0.95, 30)
    m = b.pick(4, 1, 1)
    for k in range(m):
        w = 0.6 / m
        z = z1 + w * (k + 0.5)
        b.box((0, 2.24, z), (1.7, 0.12, w - (0.02 if m > 1 else 0)), "post", 0.85 + 0.06 * (k % 2), drop=("+y", "-x", "+x"))
    # The leaves stand open against the court side of the piers.
    for s in (-1, 1):
        with b.at((s * 0.8, 0, z1), ry=s * math.pi / 2 * 0.98):
            a, c = (-0.72, 0.0) if s < 0 else (0.0, 0.72)
            a, c = (0.0, 0.72) if s > 0 else (-0.72, 0.0)
            leaf(b, a, c, 2.18, 0.03, f"leaf{s}")
            b.poly([(c, 0.03, -0.02), (a, 0.03, -0.02), (a, 2.18, -0.02), (c, 2.18, -0.02)], "paint", None, 0.85)


@part("lean-to-bay", "shell", (BAY, 2.4, 2.4), (400, 80, 4), tile=True,
      solids=[solid((-1.1, 1.1, 2.2), (0.08, 1.1, 0.08)), solid((1.1, 1.1, 2.2), (0.08, 1.1, 0.08))])
def lean_to_bay(b):
    """A shade: two crooked posts, poles, and a mat of reeds that hangs a little between them."""
    if b.lod < 2:
        for s in (-1, 1):
            b.beam((s * 1.1, 0, 2.2), (s * 1.08, 2.12, 2.2), 0.13, 0.13, "post", (0, 0, 1), 0.03, b.pick(3, 1, 1), 0.02, (False, False), key=f"post{s}")
    lean_mat(b)


def lean_mat(b):
    """A shade without its posts: the plate, the poles and the mat."""
    if b.lod < 2:
        b.beam((-HALF, 2.17, 2.2), (HALF, 2.17, 2.2), 0.13, 0.12, "post", (0, 1, 0), 0.03, b.pick(4, 2, 1), 0.012, key="plate")
    if b.lod == 0:
        for k in range(4):
            x = -0.9 + 0.6 * k
            b.beam((x, 2.33, -0.05), (x + 0.03, 2.25, 2.5), 0.08, 0.08, "post", (0, 1, 0), 0.0, 1, key=f"pole{k}")
    # The mat, seen from above and from below.
    nx, nz = b.pick((8, 5), (4, 2), (1, 1))
    sag = lambda x, z: -0.045 * math.sin(math.pi * (x + HALF) / BAY * 4) ** 2 if b.lod == 0 else 0
    ragged = lambda x: 0.06 * b.noise("rag", x, cell=0.2) if b.lod == 0 else 0
    mat = lambda x, t: (x, 2.42 - 0.09 * t + sag(x, t) * (0.3 + 0.7 * t), 2.5 * t + (ragged(x) + 0.12 if t == 1 else 0))
    rows = [[mat(x, t) for x in span(-HALF, HALF, nx)] for t in span(1, 0, nz)]
    uv = lambda i, j, p: (p[0] + HALF, 2.6 - p[2])
    b.grid(rows, "thatch", uv, lambda x, y, z: 0.98 + 0.1 * b.noise("reed", x, z, cell=0.4), 60)
    under = [[(x, y - 0.045, z) for x, y, z in row] for row in rows]
    b.grid(under, "thatch", uv, 0.6, 60, flip=True)
    if b.lod < 2:
        b.grid([under[0], rows[0]], "thatch", None, 0.8)


@part("oven-mud", "prop", (1.2, 1.05, 1.2), (240, 70, 5), pose="ground", solids=[solid((0, 0.45, 0), (0.5, 0.45, 0.5))])
def oven_mud(b):
    """A bread oven: a domed jar of mud with a mouth to the front."""
    n = b.pick(14, 8, 5)
    p = b.pick([(0.6, 0), (0.6, 0.3), (0.55, 0.36), (0.52, 0.6), (0.4, 0.85), (0.2, 1.0), (0.13, 1.03), (0.1, 0.98)],
               [(0.6, 0), (0.57, 0.35), (0.45, 0.8), (0.0, 1.03)], [(0.58, 0), (0.0, 1.03)])
    b.lathe(p, n, "plaster", tone=lambda x, y, z: 0.85 + 0.12 * smooth(0, 0.6, y) - 0.25 * smooth(0.85, 1.03, y))
    if b.lod == 2:
        return
    mouth = [(0.2 * math.cos(a), 0.4 + 0.27 * math.sin(a)) for a in span(0, math.pi, b.pick(7, 4, 1))]
    b.poly([(-0.2, 0.4, 0.56), (0.2, 0.4, 0.56)] + [(x, y, 0.56 - 0.25 * (y - 0.4)) for x, y in mouth[1:-1]], "pane", None, 0.25, ao=0)
    b.sweep([(0.2, 0.36, 0.55)] + [(x, y, 0.55 - 0.25 * (y - 0.4)) for x, y in mouth] + [(-0.2, 0.36, 0.55)],
            [(0.05, 0), (0, 0.06), (-0.05, 0)], "plaster", (0, 0, 1), False, (False, False), 1.02)


@part("jars-mud", "prop", (1.3, 0.85, 0.7), (410, 170, 80), pose="ground", solids=[solid((-0.28, 0.38, 0), (0.3, 0.38, 0.3)), solid((0.35, 0.25, 0.05), (0.24, 0.25, 0.24))])
def jars_mud(b):
    """Water jars in the shade of a wall."""
    jar(b, (-0.3, -0.04, 0), 0.32, 0.86, "earth", b.pick(12, 7, 4), 1.35)
    jar(b, (0.32, -0.03, 0.08), 0.24, 0.6, "earth", b.pick(10, 6, 4), 1.15)
    if b.lod < 2:
        jar(b, (0.08, -0.02, 0.27), 0.13, 0.34, "earth", b.pick(9, 5, 0), 1.5)


@part("bench-mud", "prop", (1.8, 0.46, 0.55), (40, 12, 8), pose="ground", solids=[solid((0, 0.23, 0.27), (0.9, 0.23, 0.27))])
def bench_mud(b):
    """A bench built on to a wall, its top smooth from sitting."""
    prof = b.pick([(0, 0.55), (0.34, 0.53), (0.44, 0.47), (0.46, 0.4), (0.46, -0.03)], [(0, 0.55), (0.42, 0.5), (0.46, -0.03)], [(0, 0.54), (0.46, 0.5), (0.46, 0)])
    xs = span(-0.9, 0.9, b.pick(4, 2, 1))
    b.grid([[(x, y, z) for x in xs] for y, z in prof], "plaster", lambda i, j, p: (p[0] + 0.9, p[1] - p[2]), lambda x, y, z: 0.82 + 0.22 * smooth(0, 0.46, y), 70)
    for s in (-1, 1):
        side = [(s * 0.9, 0, -0.03)] + [(s * 0.9, y, z) for y, z in prof]
        b.poly(side[::-1] if s > 0 else side, "plaster", lambda p: (p[2], p[1]), 0.88, 30)
