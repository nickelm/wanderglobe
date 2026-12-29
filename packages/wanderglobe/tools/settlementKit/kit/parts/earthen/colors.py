"""What gives a town of mud its color: the guild's masts and portal, banners, cloths across a
lane, rugs over a parapet, painted door surrounds and wall bands, glazed pots.

The guild's sign is the same in every town: a long red banner (the slot `leaf`, which no other
earthen part is made of) with three pale steps on it, one over the other. Everything else is
`cloth` and `paint`, which take a town's own dyes.
"""

import math

from ...lib import BAY, part, solid, span
from .mud import HALF, splash
from .openings import jar


def sheet(b, rows, slot, tone, uv=None, gap=0.012, back=0.72):
    """A cloth seen from both sides; `rows` are (x, y, z) from its foot up, facing +z."""
    b.grid(rows, slot, uv, tone, 60)
    b.grid([[(x, y, z - gap) for x, y, z in r] for r in rows], slot, uv, back, 60, flip=True)


def steps(b, w, top, z, n, slot="canvas", size=1.0):
    """The guild's sign: three stepped blocks, each narrower than the one under it, `n` times."""
    for k in range(n):
        y0 = top - k * 1.15 * size
        for j, half in enumerate((0.17, 0.27, 0.37)):
            h = 0.16 * size
            y = y0 - j * 0.21 * size
            for s in (1, -1):
                q = [(-half * w, y - h, s * z), (half * w, y - h, s * z), (half * w, y, s * z), (-half * w, y, s * z)]
                b.poly(q if s > 0 else q[::-1], slot, None, 1.12, ao=0)


def long_banner(b, w, top, long, n):
    """A swallow-tailed banner hung from a yard, its foot swung a little out."""
    # An instance is tinted by the slot with the most vertices of its kind: the banner's, not its sign's.
    m = b.pick(13, 4 * n, 2)
    swing = lambda y: 0.0 if b.lod == 2 else 0.05 * math.sin(3.2 * (top - y) / long)
    xs = b.pick((-w / 2, -w / 4, 0.0, w / 4, w / 2), (-w / 2, 0.0, w / 2), (-w / 2, w / 2))
    rows = []
    for y in span(top - long, top, m):
        tail = 0.45 if y < top - long + 0.01 and b.lod < 2 else 0
        rows.append([(x, y + tail * (1 - 2 * abs(x) / w), swing(y)) for x in xs])
    sheet(b, rows, "leaf", 1.0, lambda i, j, p: (p[0], p[1]))
    if b.lod < 2:
        steps(b, w, top - 0.45, 0.085, n)
    else:
        for s in (1, -1):
            q = [(-0.3 * w, top - 0.62 * long, s * 0.03), (0.3 * w, top - 0.62 * long, s * 0.03), (0.3 * w, top - 0.2 * long, s * 0.03), (-0.3 * w, top - 0.2 * long, s * 0.03)]
            b.poly(q if s > 0 else q[::-1], "canvas", None, 0.95, ao=0)


@part("guild-mast", "prop", (1.7, 10.0, 0.4), (420, 190, 40), pose="ground", solids=[solid((0, 1.2, 0), (0.12, 1.2, 0.12))])
def guild_mast(b):
    """The guild's mast: a pole of ten meters with a yard, and the long banner on it."""
    if b.lod < 2:
        b.beam((0, 0, 0), (0.05, 9.8, 0), 0.15, 0.15, "post", (0, 0, 1), 0.0, b.pick(5, 2, 1), 0.02, key="mast")
        b.beam((-0.25, 9.05, 0.0), (1.4, 9.12, 0.0), 0.07, 0.07, "post", (0, 1, 0), 0.0, 1, key="yard")
        b.lathe([(0.0, 9.72), (0.13, 9.8), (0.13, 9.92), (0.0, 10.0)], b.pick(6, 4, 4), "post", tone=1.1)
    else:
        b.box((0, 4.9, 0), (0.16, 9.8, 0.16), "post", drop=("-y",))
    with b.at((0.75, 0, 0)):
        long_banner(b, 1.15, 9.0, 5.2, 3)


@part("guild-banner", "shell", (1.1, 3.9, 0.3), (330, 120, 14))
def guild_banner(b):
    """The same banner hung flat on a wall, its head at 3.9 m."""
    if b.lod < 2:
        b.beam((-0.6, 3.8, 0.16), (0.6, 3.8, 0.16), 0.07, 0.07, "post", (0, 1, 0), 0.0, 1, key="yard")
    with b.at((0, 0, 0.16)):
        long_banner(b, 0.95, 3.78, 3.5, 2)


@part("guild-portal", "shell", (3.4, 4.7, 0.55), (420, 150, 40),
      solids=[solid((-1.33, 1.9, 0.2), (0.3, 1.9, 0.2)), solid((1.33, 1.9, 0.2), (0.3, 1.9, 0.2))])
def guild_portal(b):
    """A painted front to the guild's gate: two broad piers and a high lintel with the sign on it."""
    if b.lod == 2:
        for x, y, w, h in ((-1.33, 1.8, 0.6, 4.2), (1.33, 1.8, 0.6, 4.2), (0, 3.66, 3.3, 1.1)):
            b.box((x, y, 0.13), (w, h, 0.5), "leaf", 0.9, drop=("-z", "-y"))
        return
    c = 0.05
    for s in (-1, 1):
        b.box((s * 1.33, 1.8, 0.13), (0.6, 4.2, 0.5), "plaster", lambda x, y, z: splash(y), c, drop=("-z", "-y"))
        b.box((s * 1.33, 2.35, 0.3), (0.42, 2.7, 0.2), "leaf", 1.0, drop=("-z",))
        for k in range(5):
            y = 1.25 + 0.52 * k
            b.poly([(s * 1.33 - 0.13, y, 0.41), (s * 1.33 + 0.13, y, 0.41), (s * 1.33, y + 0.3, 0.41)], "canvas", None, 1.1, ao=0)
    b.box((0, 3.62, 0.12), (3.3, 1.0, 0.44), "plaster", 1.0, c, drop=("-z",))
    b.box((0, 3.62, 0.26), (2.96, 0.72, 0.2), "leaf", 1.0, drop=("-z",))
    for x in (-0.95, 0.0, 0.95):
        for j, half in enumerate((0.12, 0.22, 0.32)):
            y = 3.8 - 0.19 * j
            b.poly([(x - half, y - 0.02, 0.37), (x + half, y - 0.02, 0.37), (x + half, y + 0.12, 0.37), (x - half, y + 0.12, 0.37)], "canvas", None, 1.12, ao=0)
    # Three blunt horns over it.
    for x, h in ((-1.33, 0.42), (0, 0.58), (1.33, 0.42)):
        with b.at((x, 4.08, 0.12)):
            b.lathe([(0.24, 0), (0.17, 0.5 * h), (0.0, h)], b.pick(8, 5, 0), "plaster", tone=1.02)


@part("lane-cloth", "prop", (4.0, 0.7, 2.4), (350, 120, 14))
def lane_cloth(b):
    """Two cloths laid over ropes across a lane, their edges hanging: x runs from wall to wall and
    y = 0 is the ropes' height at the walls. The ropes are timber's slot: were they canvas, they
    would hold more vertices than the cloth and take its dye (`packPart`)."""
    nx = b.pick(6, 3, 2)
    sag = lambda x: -0.42 * (1 - (x / 2.0) ** 2)
    if b.lod < 2:
        for z in (-0.95, 0.95):
            p = [(x, sag(x), z) for x in span(-2.02, 2.02, nx)]
            for a, c in zip(p, p[1:]):
                b.beam(a, c, 0.028, 0.028, "post", (0, 1, 0), 0.0, 1, 0.0, key=f"r{z}{a[0]:.1f}")
    for x0, x1, slot in ((-1.75, -0.12, "cloth"), (0.1, 1.7, "cloth")):
        xs = span(x0, x1, b.pick(5, 2, 1))
        zs = b.pick((1.12, 0.96, 0.4, -0.4, -0.96, -1.12), (1.1, 0.96, -0.96, -1.1), (0.96, -0.96))
        dip = lambda x, z: sag(x) + 0.02 - (0.24 if abs(z) > 1 else 0.07 * (1 - (z / 0.96) ** 2))
        rows = [[(x, dip(x, z), z * (0.88 if abs(z) > 1 else 1)) for x in xs] for z in zs]
        band = (lambda x, y, z, k=(x0 < 0): (1.08 if (int((z + 2) / 0.32) % 2) else 0.8) if k else 1.0) if b.lod < 2 else 1.0
        b.grid(rows, slot, lambda i, j, p: (p[0], p[2]), band, 60)
        b.grid([[(x, y - 0.012, z) for x, y, z in r] for r in rows], slot, None, 0.7, 60, flip=True)


@part("wall-banner", "prop", (1.0, 3.2, 0.3), (190, 60, 10))
def wall_banner(b):
    """A town's own cloth hung by a gate: broad stripes, a fringe at its foot. y = 0 is its foot."""
    if b.lod < 2:
        b.beam((-0.56, 3.12, 0.14), (0.56, 3.12, 0.14), 0.06, 0.06, "post", (0, 1, 0), 0.0, 1, key="yard")
    m = b.pick(9, 5, 1)
    rows = [[(x, y, 0.14 + (0.04 * math.sin(2.6 * y) if b.lod < 2 else 0)) for x in span(-0.48, 0.48, b.pick(3, 1, 1))] for y in span(0.0, 3.1, m)]
    sheet(b, rows, "cloth", (lambda x, y, z: 0.72 if int(y / 0.62) % 2 else 1.1) if b.lod < 2 else 1.0)


@part("rug-parapet", "shell", (1.1, 1.5, 0.45), (110, 44, 6))
def rug_parapet(b):
    """A rug hung out over a parapet: y = 0 is the crest."""
    w = 0.55
    prof = b.pick([(-1.45, 0.05), (-0.95, 0.06), (-0.4, 0.05), (-0.02, 0.04), (0.05, -0.08), (0.05, -0.22), (-0.03, -0.34), (-0.3, -0.35)],
                  [(-1.45, 0.05), (-0.75, 0.06), (-0.02, 0.04), (0.05, -0.15), (-0.3, -0.35)], [(-1.45, 0.05), (0.03, 0.05), (0.03, -0.34)])
    xs = b.pick((-w, -0.38, 0.38, w), (-w, -0.38, 0.38, w), (-w, w))
    field = lambda x, y, z: 0.62 if b.lod < 2 and abs(x) > 0.45 else 1.08
    b.grid([[(x, y, z) for x in xs] for y, z in prof], "cloth", lambda i, j, p: (p[0], p[1] - p[2]), field, 60)
    if b.lod < 2:
        for y in (-0.38, -0.78, -1.18):
            b.poly([(-0.2, y, 0.075), (0, y - 0.15, 0.075), (0.2, y, 0.075), (0, y + 0.15, 0.075)], "canvas", None, 1.05, ao=0)


@part("door-surround", "shell", (1.8, 2.75, 0.2), (90, 40, 14))
def door_surround(b):
    """A painted band round a common door, on the wall's face."""
    z = 0.13
    zs = lambda y: z if y < 0.8 else z - 0.05
    for s in (-1, 1):
        a, c = (0.62, 0.86) if s > 0 else (-0.86, -0.62)
        b.grid([[(x, y, zs(y)) for x in (a, c)] for y in b.pick((0.0, 0.4, 0.9, 1.6, 2.62), (0.0, 0.9, 2.62), (0.0, 2.62))], "paint", lambda i, j, p: (p[1], p[0]), 1.0, 40)
        if b.lod < 2:
            for x, f in ((a, -1), (c, 1)):
                q = [(x, 0, 0), (x, 0, z), (x, 0.8, z), (x, 2.62, z - 0.05), (x, 2.62, 0)]
                b.poly(q[::-1] if f > 0 else q, "paint", None, 0.8, ao=0)
    b.grid([[(x, y, z - 0.05) for x in (-0.62, 0.62)] for y in (2.4, 2.62)], "paint", lambda i, j, p: (p[0], p[1]), 1.0, 40)
    b.poly([(-0.86, 2.62, 0.08), (0.86, 2.62, 0.08), (0.86, 2.62, 0), (-0.86, 2.62, 0)], "paint", None, 1.1, ao=0)


@part("wall-band", "shell", (BAY, 0.42, 0.08), (30, 14, 4), tile=True)
def wall_band(b):
    """A painted band along a wall under its roof."""
    xs = span(-HALF, HALF, b.pick(3, 1, 1))
    b.grid([[(x, y, z) for x in xs] for y, z in b.pick(((0, 0.0), (0.02, 0.05), (0.4, 0.05), (0.42, 0.0)), ((0, 0.05), (0.42, 0.05)), ((0, 0.05), (0.42, 0.05)))], "paint",
           lambda i, j, p: (p[0] + HALF, p[1]), 1.0, 40)


@part("pots-dyed", "prop", (1.3, 0.95, 0.7), (420, 170, 60), pose="ground", solids=[solid((0, 0.35, 0), (0.6, 0.35, 0.28))])
def pots_dyed(b):
    """Three jars, glazed and painted."""
    for k, (x, z, r, h, slot) in enumerate(((-0.36, 0.02, 0.27, 0.88, "paint"), (0.14, 0.06, 0.2, 0.56, "earth"), (0.45, -0.05, 0.18, 0.66, "paint"))):
        if b.lod == 2:
            with b.at((x, 0, z)):
                b.lathe([(r * 0.8, 0), (r, h * 0.5), (r * 0.5, h)], 4, slot)
        else:
            jar(b, (x, 0, z), r, h, slot, b.pick(10, 6, 4), (1.05, 1.35, 1.15)[k])
