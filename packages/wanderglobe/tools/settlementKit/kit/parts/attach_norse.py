"""What makes a longhouse of a house (group B): the gabled entry that breaks its low eaves, the
smoke hood on its ridge, the crossed boards of its gables, the raking posts along its walls.

The carving is a pattern of our own, wheat ears and notches: no beasts, no interlace, no runes, no
sign with a meaning. An entry stands before the wall line and runs back into the roof; y = 0 is its
floor, and the door is set on its face, at the anchor `door`.
"""

import math

from ..lib import lerp_table, mix, part, solid, span
from .attach_porches import Gablet, gablet
from .openings_tools import cage, plate, stick

STRIP = 1.2
# A gable board: its thickness, and how far it reaches under and over the covering's plane.
THICK, LOW, HIGH = 0.075, 0.13, 0.27


def ear(b, place, long, wide, n, tone=1.2, up=0.028):
    """A wheat ear cut in relief on a board: pairs of slanting grains along a stem.

    `place(a, c, h)` puts a point `a` m along the board, `c` m off its middle line and `h` m out
    of its face into the part's frame.
    """
    step = long / n
    for i in range(n):
        for s in (-1, 1):
            a0, k = i * step + 0.02, step * 0.78
            pts = [(a0, 0.015 * s), (a0 + k * 0.55, wide * 0.42 * s), (a0 + k * 1.1, wide * 0.36 * s), (a0 + k * 0.62, 0.015 * s)]
            plate(b, pts if s > 0 else pts[::-1], 0.0, up, "post", 0.012, tone, place=place)


# ---- The crossed boards of a gable --------------------------------------------------------------


@part("barge-board", "shell", (THICK, LOW + HIGH, STRIP), (24, 12, 8), pose="roof:46")
def barge_board(b):
    """A deep plank on edge along a gable's verge, a groove cut along it."""
    g = b.plank("barge", 1.3)
    t = THICK / 2
    st = b.pick((-0.02, 0.6, STRIP), (-0.02, STRIP), (-0.02, STRIP))
    low = lambda s: -LOW + (0.012 * b.noise("low", s, cell=0.4) if b.lod == 0 and 0 < s < STRIP else 0)
    rows = [[(-t, HIGH, -s), (-t, low(s), -s), (t, low(s), -s), (t, HIGH, -s)] for s in st]
    b.grid(rows, "post", lambda i, j, p: g(-p[2] + 0.05, (0, 0.45, 0.55, 1)[j]), 1.0, 40, flip=True)
    b.grid([[(t, HIGH, -s), (-t, HIGH, -s)] for s in st], "post", lambda i, j, p: g(-p[2] + 0.05, j), 1.12, 40, flip=True)
    if b.lod == 0:
        for e in (0, -1):
            ring = rows[e]
            b.poly(ring if e == 0 else ring[::-1], "post", None, 0.9)


HORN = 1.1


@part("barge-horn", "shell", (THICK, LOW + HIGH, HORN), (40, 16, 12), pose="roof:46")
def barge_horn(b):
    """The end of a gable's board past the ridge, where it crosses the other: drawn in to a slim end, cut plumb."""
    t = THICK / 2
    # Its lower and upper edge by the way out from the ridge.
    lo = [(-0.02, -LOW), (0.3, -LOW + 0.05), (0.75, 0.0), (HORN, 0.07)]
    hi = [(-0.02, HIGH), (0.3, HIGH - 0.02), (0.75, HIGH - 0.06), (HORN, HIGH - 0.02)]
    st = b.pick((-0.02, 0.3, 0.55, 0.75, 0.95, HORN), (-0.02, 0.4, HORN), (-0.02, HORN))
    g = b.plank("horn", 1.3)
    f = [(s, lerp_table(lo, s), lerp_table(hi, s)) for s in st]
    rows = [[(-t, h, -s), (-t, l, -s), (t, l, -s), (t, h, -s)] for s, l, h in f]
    b.grid(rows, "post", lambda i, j, p: g(-p[2] + 0.05, (0, 0.45, 0.55, 1)[j]), 1.0, 40, flip=True)
    b.grid([[(t, h, -s), (-t, h, -s)] for s, l, h in f], "post", lambda i, j, p: g(-p[2] + 0.05, j), 1.12, 40, flip=True)
    if b.lod == 0:
        b.poly(rows[-1][::-1], "post", None, 0.95)
        b.poly(rows[0], "post", None, 0.9)


# ---- The raking posts along a wall --------------------------------------------------------------


@part("post-raking", "shell", (0.2, 1.6, 0.95), (32, 12, 4), ground=0.0, solids=[solid((0, 0.6, 0.55), (0.1, 0.6, 0.4))])
def post_raking(b):
    """A post outside a long wall that leans on its head against the roof's thrust."""
    foot, head = (0, -0.3, 1.02), (0, 1.6, 0.03)
    if b.lod == 2:
        w = 0.1
        b.grid([[(-w, p[1], p[2] + 0.08), (w, p[1], p[2] + 0.08)] for p in (foot, head)], "post", lambda i, j, p: (p[1], p[0]), 1.0)
        return
    ps = [tuple(mix(q, r, t) + (0.02 if k == 2 and 0 < t < 1 else 0) for k, (q, r) in enumerate(zip(foot, head))) for t in b.pick((0, 0.5, 1), (0, 1), ())]
    stick(b, ps, lambda t: mix(0.2, 0.16, t), lambda t: mix(0.2, 0.16, t), "post", (0, 0.5, 1), 0.035, (False, b.lod == 0), 1.02, key="rake")


# ---- The smoke hood -----------------------------------------------------------------------------


@part("smoke-hood", "shell", (1.6, 1.6, 1.3), (190, 70, 30), pose="ridge", anchors={"smoke": (0, 0.78, 0)})
def smoke_hood(b):
    """The opening in the ridge over the hearth: a boarded saddle, open at both sides, and a small
    roof to keep the rain off the fire. y = 0 is the roof's ridge line."""
    x = 0.68
    # The curb, splayed over both slopes.
    g = b.plank("curb", 1.4)
    ring = lambda k, d, y: [(-k, y, d), (k, y, d), (k, y, -d), (-k, y, -d)]
    b.grid([ring(x + 0.03, 0.52, -0.55), ring(x, 0.42, 0.34)], "board", lambda i, j, p: g(p[1] + 0.6, (j % 2) * 0.9), 0.95, 30, True)
    # Black with soot inside.
    b.grid([ring(x - 0.06, 0.3, 0.3), ring(x - 0.06, 0.3, 0.86)], "post", None, 0.16, 30, True, ao=0.3)
    b.poly(ring(x, 0.42, 0.34), "post", None, 0.3, ao=0.3)
    line = [(0.66, 0.7), (0.0, 1.06)]
    for s in (1, -1):
        rows = []
        zs = [q[0] for q in line]
        under = [[(e * 0.8, y, s * z) for e in (-1, 1)] for z, y in line]
        b.grid(under, "board", None, 0.6, 30, flip=s > 0)
        lip = 0.07 if b.lod == 0 else 0.0
        n = b.pick(2, 1, 1)
        for i in range(n):
            for t, up in ((i / n, 0.11 + lip), ((i + 1) / n, 0.08)):
                z, y = mix(line[0][0], line[1][0], t), mix(line[0][1], line[1][1], t)
                rows.append([(e * 0.84, y + up, s * z) for e in b.pick((-1, -0.3, 0.35, 1), (-1, 1), (-1, 1))])
        edge = [[(e * 0.84, line[0][1] - 0.01, s * zs[0]) for e in b.pick((-1, -0.3, 0.35, 1), (-1, 1), (-1, 1))]]
        b.grid(edge + rows, "shingle", lambda i, j, p: (p[0] + 1, 0.2 * i), lambda a, y, z: 1.05 if y > 0.8 else 0.9, 40, flip=s < 0)
    def crossed(e):
        # Its own crossed boards, as on the great gables.
        for s in (-1, 1):
            a, c = (0.64, s * 0.74), (1.36, -s * 0.26)
            o = e * (0.86 + 0.03 * s)
            if b.lod == 0:
                stick(b, [(o, *a), (o, *c)], 0.055, 0.13, "post", (0, 1, 0), 0.0, (True, True), 1.06, key=f"x{e}{s}")
            else:
                b.grid([[(o, y + q, z) for y, z in (a, c)] for q in (-0.07, 0.07)], "post", None, 1.0, 30, flip=e * s < 0)

    for e in (-1, 1):
        crossed(e)
    if b.lod == 2:
        for e in (-1, 1):
            tri = [(e * 0.8, 0.7, e * 0.64), (e * 0.8, 0.7, -e * 0.64), (e * 0.8, 1.12, 0)]
            b.poly(tri, "board", None, 0.9)
        return
    for e in (-1, 1):
        # Its gables, boarded down to the curb, and the four posts.
        w = 0.41
        pts = [(e * 0.72, 0.3, e * w), (e * 0.72, 0.3, -e * w), (e * 0.72, 0.82, -e * w), (e * 0.72, 1.1, 0), (e * 0.72, 0.82, e * w)]
        b.poly(pts, "board", lambda p: (p[1], p[2]), 1.0)
        for s in (-1, 1):
            b.box((e * 0.66, 0.55, s * 0.38), (0.11, 0.5, 0.11), "post", 1.0, drop=("-y", "+y"))
    if b.lod == 0:
        stick(b, [(-0.82, 1.17, 0), (0.82, 1.17, 0)], 0.2, 0.09, "post", (0, 1, 0), 0.03, (True, True), 1.08, key="cap")


# ---- Entries ------------------------------------------------------------------------------------


def horns(b, g, z, long, w, h):
    """The crossed ends of an entry's front boards over its ridge."""
    top = g.line[-1][1] + g.up(z)
    (x0, y0), (x1, y1) = g.line[-2], g.line[-1]
    k = math.hypot(x0 - x1, y1 - y0)
    dx, dy = (x0 - x1) / k, (y1 - y0) / k
    for s in (-1, 1):
        o = z + 0.1 + 0.04 * s
        a, c = -0.25, long
        p = lambda q, o=o, s=s: (-s * dx * q, top + 0.06 + dy * q, o)
        if b.lod == 0:
            stick(b, [p(a), p(c * 0.25), p(c * 0.62), p(c)], w, lambda t: mix(h, h * 0.45, max(0, t - 0.6) / 0.4), "post", (0, 1, 0), 0.0, (True, True), 1.05, key=f"horn{s}")
        else:
            q = [(p(a), h * 0.5), (p(c), h * 0.28)]
            b.grid([[(x, y - k, zz + w / 2) for (x, y, zz), k in q], [(x, y + k, zz + w / 2) for (x, y, zz), k in q]], "post", None, 1.05, 30, flip=s > 0)
            b.grid([[(x, y - k, zz - w / 2) for (x, y, zz), k in q], [(x, y + k, zz - w / 2) for (x, y, zz), k in q]], "post", None, 0.95, 30, flip=s < 0)


def entry(b, line, half, face, back, deep, parts=2):
    """The closed box of an entry: its roof from inside the house to before the door, two board
    walls and the board front the door is set on."""
    g = Gablet(line, face + 0.34, 0.08)
    gablet(b, g, b.pick(5, 2, 1), parts, 0.03, deep, back)
    un = g.under
    zs = [z for z in span(-back, face, b.pick(4, 2, 1))]
    for s in (-1, 1):
        rows = [[(s * half, 0.0, z) for z in zs], [(s * half, un(half, z) + 0.02, z) for z in zs]]
        b.grid(rows, "board", lambda i, j, p: (p[1], p[2]), 0.95, 30, flip=s > 0)
    n = b.pick(2 * math.ceil(half / 0.6), 2 * math.ceil(half / 1.2), 2)
    xs = span(-half, half, n)
    # A little behind the face: the wall leans with the house, and the door's leaf stays flat.
    z = face - (0.06 if b.lod < 2 else 0)
    b.grid([[(x, 0.0, z) for x in xs], [(x, un(x, z) + 0.02, z) for x in xs]], "board", lambda i, j, p: (p[1], p[0]), 1.0, 30)
    return g, un


@part("entry-gabled", "shell", (2.7, 3.9, 3.1), (400, 110, 36), ground=0.0, anchors={"door": (0, 0, 1.2), "lamp": (0, 2.72, 1.46)},
      solids=[solid((0, 1.3, 0.1), (1.1, 1.3, 1.1))])
def entry_gabled(b):
    """A longhouse's way in: a small steep gable that breaks the eaves, with room for a tall door."""
    face, half, back = 1.2, 1.05, 1.5
    g, un = entry(b, [(1.36, 2.04), (1.05, 2.32), (0.5, 2.8), (0.0, 3.26)], half, face, back, 0.17)
    horns(b, g, g.z1, 0.62, 0.065, 0.16)
    if b.lod == 2:
        return
    for s in (-1, 1):
        stick(b, [(s * half, 0.0, face - 0.02), (s * (half - 0.015), un(half, face), face - 0.02)], 0.2, 0.2, "post", (0, 0, 1), 0.03, (False, False), 1.02, key=f"post{s}")
    if b.lod == 0:
        # A tie across the gable, that the lantern hangs from.
        y = 2.5
        stick(b, [(x, y + 0.02 * (x == 0), face + 0.05) for x in (-0.86, -0.43, 0, 0.43, 0.86)], 0.12, 0.17, "post", (0, 1, 0), 0.0, (False, False), 1.08, key="tie")
    cage(b, (0, 2.56, face + 0.22), 0.2, 0.26, 1.0, 0.06)


@part("entry-carved", "shell", (4.3, 6.1, 4.3), (1500, 260, 60), ground=0.0, anchors={"door": (0, 0, 1.35), "lamp": (-1.72, 2.5, 1.62), "lamp2": (1.72, 2.5, 1.62)},
      solids=[solid((0, 2.0, 0.1), (1.72, 2.0, 1.25))] + [solid((s * 1.72, 1.6, 1.6), (0.16, 1.6, 0.16)) for s in (-1, 1)])
def entry_carved(b):
    """The way into a chieftain's hall: a tall gable on two carved posts, wheat ears down its boards."""
    face, half, back = 1.35, 1.6, 2.4
    line = [(2.12, 3.1), (1.6, 3.56), (0.8, 4.28), (0.0, 5.0)]
    g, un = entry(b, line, half, face, back, 0.26, 3)
    horns(b, g, g.z1, 1.0, 0.085, 0.24)
    if b.lod == 0:
        # Wheat ears up both boards, from the eaves to the crossing.
        for s in (-1, 1):
            ear(b, lambda a, c, h, s=s: g.at(s, a + 0.12, c * s, g.z1 + 0.055 + h), g.long - 0.5, 0.26, 8)
    for s in (-1, 1):
        x, z = s * 1.72, face + 0.25
        top = un(1.6, z) - 0.06
        if b.lod == 2:
            b.grid([[(x - 0.13, y, z + 0.1), (x + 0.13, y, z + 0.1)] for y in (0, top)], "post", None, 1.0)
            continue
        # A post cut in drums and collars, each drum a little fuller at its middle.
        prof = [(0.2, 0.0), (0.2, 0.16)]
        n = 5
        for i in range(n):
            y0, y1 = mix(0.16, top, i / n), mix(0.16, top, (i + 1) / n)
            prof += [(0.17, mix(y0, y1, 0.45)), (0.115, y1 - 0.1), (0.17, y1 - 0.07), (0.17, y1), (0.115, y1 + 0.02)] if b.lod == 0 else []
        if b.lod == 1:
            prof += [(0.15, 0.17), (0.15, top)]
        b.lathe(prof, b.pick(6, 5, 4), "post", (x, 0, z), lambda px, py, pz: 1.0 + 0.12 * math.sin(py * 9), 40)
        stick(b, [(x, top + 0.06, face - 0.2), (x, top + 0.07, face + 0.5)], 0.22, 0.2, "post", (0, 1, 0), 0.0, (False, True), 1.05, key=f"head{s}")
    if b.lod < 2:
        y = 3.92
        stick(b, [(x, y + 0.03 * (x == 0), face + 0.05) for x in b.pick((-1.15, -0.58, 0, 0.58, 1.15), (-1.15, 0, 1.15), ())], 0.12, 0.24, "post", (0, 1, 0), 0.0, (False, False), 1.1, key="tie")
    if b.lod == 0:
        # An ear on each side of the door, on a proud board.
        for s in (-1, 1):
            b.box((s * 1.42, 1.75, face + 0.03), (0.26, 3.3, 0.06), "post", 0.95, drop=("-z",))
            ear(b, lambda a, c, h, s=s: (s * 1.42 + c, 0.35 + a, face + 0.06 + h), 2.7, 0.24, 8)
        # And a sheaf over it, under the crossing.
        for q in (-0.42, 0.0, 0.42):
            sn, cs = math.sin(q), math.cos(q)
            ear(b, lambda a, c, h, sn=sn, cs=cs: (sn * a + cs * c, 4.08 + cs * a - sn * c, face + 0.02 + h), 0.62, 0.2, 3)
    for s in (-1, 1):
        cage(b, (s * 1.72, 2.36, face + 0.52), 0.26, 0.32, 1.0, 0.1)
