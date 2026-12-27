"""Walls, bases and corners of mud and mud brick."""

import math

from ...lib import BAY, mix, part, smooth, solid, span
from .mud import CORNER, FLARE, HALF, UPPER, WALL, flare, heights, sheet, skin, splash, tone_of

THICK = 0.45


def block(w, h):
    return [solid((0, h / 2, -THICK / 2), (w / 2, h / 2, THICK / 2))]


@part("wall-mud-bay", "shell", (BAY, WALL, THICK), (40, 8, 2), tile=True, solids=block(BAY, WALL))
def wall_mud_bay(b):
    """A thick wall under hand-laid plaster, its foot swollen by years of repair."""
    sheet(b, BAY, WALL)


@part("wall-mud-half", "shell", (BAY / 2, WALL, THICK), (16, 4, 2), tile=True, solids=block(BAY / 2, WALL))
def wall_mud_half(b):
    """The same, for the odd end of a wall."""
    sheet(b, BAY / 2, WALL)


@part("wall-mud-upper-bay", "shell", (BAY, UPPER, THICK), (40, 8, 2), tile=True, solids=block(BAY, UPPER))
def wall_mud_upper_bay(b):
    """An upper story's wall: no swollen foot."""
    sheet(b, BAY, UPPER, foot=False)


def bricks(b, cells, z, key, tone=1.0):
    """Bricks laid in a running bond: `cells(x, y)` says whether one stands there. Each is a front
    a little proud of the mud behind it, with the top edge that catches the light."""
    r = b.rng(key)
    bh, bw, j = 0.15, 0.4, 0.014
    for row in range(int(WALL / bh)):
        y0 = row * bh
        x = -HALF
        while x < HALF - 1e-6:
            x1 = min(HALF, x + (bw / 2 if row % 2 and x == -HALF else bw))
            t, w = r.uniform(0.82, 1.08), r.uniform(-0.03, 0.04)
            lift = r.uniform(0.0, 0.012)
            if cells((x + x1) / 2, y0 + bh / 2):
                f = lambda y: z + flare(y) + lift
                a = x + (0 if x == -HALF else j)
                c = x1 - (0 if x1 == HALF else j)
                lo, hi = y0 + j, y0 + bh - j
                s = tone * t * splash(y0)
                b.grid([[(a, lo, f(lo)), (c, lo, f(lo))], [(a, hi, f(hi)), (c, hi, f(hi))],
                        [(a, hi + 0.004, f(hi) - 0.035), (c, hi + 0.004, f(hi) - 0.035)]],
                       "plaster", lambda i, q, p: (p[0] + HALF, p[1]), (s * (1 + w), s, s * (1 - w)), 30, ao=0.5)
            x = x1


@part("wall-mud-worn-bay", "shell", (BAY, WALL, THICK), (170, 16, 2), tile=True, solids=block(BAY, WALL))
def wall_mud_worn_bay(b):
    """The plaster has come off in one patch, and the bricks look out."""
    sheet(b, BAY, WALL)
    if b.lod == 2:
        return
    ring = lambda a: 1 + 0.1 * math.sin(3 * a + 0.7) + 0.06 * math.sin(5 * a + 2)
    cx, cy, rx, ry = -0.15, 1.7, 0.74, 0.56
    n = b.pick(16, 8, 0)
    pts = []
    for k in range(n):
        a = 2 * math.pi * k / n
        x, y = cx + rx * ring(a) * math.cos(a), cy + ry * ring(a) * math.sin(a)
        pts.append((x, y))
    if b.lod == 1:
        b.poly([(x, y, 0.035) for x, y in pts], "plaster", None, 0.8, center=(cx, cy, 0.035))
        return
    # The broken edge of the plaster stands out round the hollow.
    rows = [[(cx + (x - cx) * k, cy + (y - cy) * k, z) for x, y in pts] for k, z in ((0.93, 0.018), (1.0, 0.05), (1.16, 0.0))]
    b.grid(rows, "plaster", lambda i, j, p: (p[0] + HALF, p[1]), 0.95, 40, closed=True, flip=True)
    b.poly([(cx + (x - cx) * 0.95, cy + (y - cy) * 0.95, 0.02) for x, y in pts], "plaster", None, 0.62, center=(cx, cy, 0.02))
    inside = lambda x, y: all(math.hypot((x + dx - cx) / rx, (y + dy - cy) / ry) < 0.97 * ring(math.atan2((y + dy - cy) / ry, (x + dx - cx) / rx))
                              for dx in (-0.13, 0.13) for dy in (-0.05, 0.05))
    bricks(b, inside, 0.03, "bricks", 0.92)


@part("wall-brick-bay", "shell", (BAY, WALL, THICK), (560, 30, 2), tile=True, solids=block(BAY, WALL))
def wall_brick_bay(b):
    """Bare mud brick in a running bond, as a barn or a poor house is left."""
    if b.lod == 0:
        n = 2
        b.grid([[(x, y, flare(y) - 0.012) for x in (-HALF, -0.6, 0, 0.6, HALF)] for y in heights(b, WALL)], "plaster",
               lambda i, j, p: (p[0] + HALF, p[1]), lambda x, y, z: 0.6 * splash(y))
        bricks(b, lambda x, y: True, 0.0, "bricks")
        return
    # Broad courses, light and dark by turns, are what is left of it from afar.
    ys = b.pick(None, span(0, WALL, 6), (0, WALL))
    xs = span(-HALF, HALF, b.segs(BAY))
    for k, (y0, y1) in enumerate(zip(ys, ys[1:])):
        b.grid([[(x, y, flare(y)) for x in xs] for y in (y0, y1)], "plaster", lambda i, j, p: (p[0] + HALF, p[1]),
               lambda x, y, z, k=k: splash(y) * (0.9 if k % 2 else 0.97))


def turned(b, h, foot, ys, n):
    """A quarter round of radius CORNER whose walls run to -x and -z, its outer corner at x = z = 0."""
    ang = span(0, math.pi / 2, n)
    rows = []
    for y in ys:
        r = CORNER + foot(y)
        rows.append([(-CORNER + r * math.sin(a), y, -CORNER + r * math.cos(a)) for a in ang])
    b.grid(rows, "plaster", lambda i, j, p: (CORNER * ang[j], p[1]), None or (lambda x, y, z: splash(y, foot(0) > 0)), 80)


@part("corner-post", "shell", (CORNER, WALL, CORNER), (40, 8, 2), pose="ground")
def corner_post(b):
    """The soft outer corner of a ground floor."""
    turned(b, WALL, flare, heights(b, WALL), b.pick(4, 2, 1))


@part("corner-upper", "shell", (CORNER, UPPER, CORNER), (40, 8, 2), pose="ground")
def corner_upper(b):
    """The soft outer corner of an upper story."""
    turned(b, UPPER, lambda y: 0.0, heights(b, UPPER), b.pick(4, 2, 1))


# The base goes on from the wall's flared foot and swells a little more.
SWELL = 0.07


def base(b, w, h):
    xs = span(-w / 2, w / 2, b.segs(w))
    rows = [[(x, y, FLARE + SWELL * (1 - smooth(0, h, y)) + (0.03 * b.noise("base", x, y, cell=0.6) * b.joint(x) * smooth(0, 0.2, h - y) if b.lod == 0 else 0))
             for x in xs] for y in b.pick((0, h * 0.5, h), (0, h), (0, h))]
    b.grid(rows, "plaster", lambda i, j, p: (p[0] + HALF, p[1]), lambda x, y, z: mix(0.68, 0.8, smooth(0, h, y)) * (1 + 0.08 * b.noise("tone", x, y, cell=0.5) * b.joint(x)))


@part("plinth-bay", "shell", (BAY, 0.6, THICK), (16, 4, 2), tile=True)
def plinth_bay(b):
    """The foot of the wall, dark with damp and patched every year."""
    base(b, BAY, 0.6)


@part("plinth-tall-bay", "shell", (BAY, 2.4, THICK), (16, 4, 2), tile=True)
def plinth_tall_bay(b):
    """The same under a house on a slope."""
    base(b, BAY, 2.4)


@part("plinth-corner", "shell", (CORNER, 0.6, CORNER), (8, 4, 2), pose="ground")
def plinth_corner(b):
    n = b.pick(4, 2, 1)
    ang = span(0, math.pi / 2, n)
    rows = [[(-CORNER + r * math.sin(a), y, -CORNER + r * math.cos(a)) for a in ang]
            for y, r in ((0, CORNER + FLARE + SWELL), (0.6, CORNER + FLARE))]
    b.grid(rows, "plaster", lambda i, j, p: (CORNER * ang[j], p[1]), lambda x, y, z: 0.68 + 0.2 * y, 80)


@part("beam-ends-bay", "shell", (BAY, 0.3, 0.42), (70, 30, 2), tile=True)
def beam_ends_bay(b):
    """The ends of the roof poles, left long: they carry a man at the yearly plastering."""
    if b.lod == 2:
        # Their shadow line.
        b.poly([(-HALF, 0.07, 0.02), (HALF, 0.07, 0.02), (HALF, 0.19, 0.02), (-HALF, 0.19, 0.02)], "post", None, 0.8)
        return
    r = b.rng("ends")
    n = b.pick(6, 3, 0)
    for k in range(4):
        x = -0.9 + 0.6 * k + r.uniform(-0.05, 0.05)
        y, out, rad = 0.13 + r.uniform(-0.02, 0.02), 0.34 + r.uniform(-0.06, 0.08), r.uniform(0.055, 0.072)
        ring = [(rad * math.cos(2 * math.pi * i / n), rad * math.sin(2 * math.pi * i / n)) for i in range(n)]
        b.sweep([(x, y, -0.04), (x + r.uniform(-0.02, 0.02), y - 0.012, out)], ring, "post", (0, 1, 0), True, (False, True),
                r.uniform(0.85, 1.1), 65, key=f"end{k}")
