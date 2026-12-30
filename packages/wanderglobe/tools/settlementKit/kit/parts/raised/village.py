"""What a raised-timber village has in common: the pounding shed, the market's stalls, the well, the
board, fences, a town's bamboo wall with its plain gate, and what lies at the water (WP-2.229)."""

import math

from ...lib import BAY, part, solid, span
from .goods import basket, jar
from .poles import HALF, plate, pole, ring, strip, tie


def leaf_roof(b, half_x, eave_z, y0, y1, steps=4, nx=6, thick=0.16):
    """Palm leaves over a ridge along x: from the eaves at y0 up to y1, in courses, both ways."""
    n, m = b.pick(nx, 2, 1), b.pick(steps, 2, 1)
    xs = span(-half_x, half_x, n)
    for f in (1, -1):
        rows, tones = [], []
        for k in range(m):
            for e, t in ((0.0, 0.66), (0.06, 1.1)) if b.lod == 0 else ((0.0, 0.95),):
                u = (k + e) / m
                lift = thick * (1.0 if e else 0.55) if b.lod == 0 else thick
                rag = lambda x: 0.07 * b.noise("rag", x, k + 9 * f, cell=0.18) if b.lod == 0 else 0.0
                rows.append([(x, y0 + (y1 - y0) * u + lift + rag(x), f * (eave_z * (1 - u) + (0.06 if e == 0.0 and k else 0))) for x in xs])
                tones.append(t)
        rows.append([(x, y1 + thick, 0.0) for x in xs])
        tones.append(1.0)
        # Tones go by row: the shadow under each course.
        shade = {round(r[0][1], 3): t for r, t in zip(rows, tones)}
        tone = lambda x, y, z, shade=shade: shade[min(shade, key=lambda q: abs(q - y))]
        b.grid(rows, "thatch", lambda i, j, p: (f * p[0], 1.25 * (y1 - y0) * i / m), tone if b.lod == 0 else 1.0, 60, flip=f < 0)
        low = [[(x, y0, f * (eave_z - 0.02)) for x in (-half_x, half_x)], [(x, y1, 0.0) for x in (-half_x, half_x)]]
        b.grid(low, "thatch", None, 0.55, 60, flip=f > 0)
        fringe = [[(x, y0 - (0.14 + 0.08 * b.noise("fringe", x, f, cell=0.15) if b.lod == 0 else 0.1), f * (eave_z + 0.03)) for x in xs], [(x, y0 + thick, f * eave_z) for x in xs]]
        b.grid(fringe, "thatch", None, 0.82, 60, flip=f < 0)
    for s in (-1, 1):
        for f in (1, -1):
            q = [(s * half_x, y0 - 0.08, f * eave_z), (s * half_x, y0 + thick, f * eave_z), (s * half_x, y1 + thick, 0), (s * half_x, y1, 0)]
            b.poly(q if s * f < 0 else q[::-1], "thatch", lambda p: (p[2], p[1]), 0.72)
    r = b.pick(6, 4, 3)
    cap = [(0.2 * math.sin(a), 0.13 * math.cos(a)) for a in span(-1.9, 1.9, r)]
    b.grid([[(x, y1 + thick - 0.02 + c, a) for x in span(-half_x - 0.06, half_x + 0.06, b.pick(4, 1, 1))] for a, c in cap], "ridge", None, 1.0, 70, flip=True)


@part("pounding-shed", "prop", (6.4, 4.6, 5.0), (1620, 460, 100), pose="ground",
      solids=[solid((x, 1.3, z), (0.12, 1.3, 0.12)) for x in (-2.6, 2.6) for z in (-1.7, 1.7)] + [solid((x, 0.3, 0.1), (0.3, 0.3, 1.5)) for x in (-1.2, 1.2)])
def pounding_shed(b):
    """Where rice is husked: two mortars sunk in blocks, a beam over each that a foot tips and lets
    fall, trays and jars beside them, under a roof of leaves on six posts. In place of a mill."""
    leaf_roof(b, 3.1, 2.35, 2.35, 4.25, 5, 8)
    for x in (-2.6, 0.0, 2.6):
        for z in (-1.7, 1.7):
            if x == 0.0 and (z > 0 or b.lod == 2):
                continue
            pole(b, (x, -0.4, z), (x, 2.88, z), 0.09, "post", b.pick(7, 4, 3), b.pick(2, 1, 1), up=(0, 0, 1), key=f"post{x}{z}")
    if b.lod < 2:
        for z in (-1.7, 1.7):
            pole(b, (-3.0, 2.84, z), (3.0, 2.84, z), 0.07, "post", b.pick(6, 3, 3), b.pick(2, 1, 1), key=f"plate{z}")
        for x in (-2.6, 2.6):
            pole(b, (x, 2.8, -1.9), (x, 2.8, 1.9), 0.06, "post", b.pick(6, 3, 3), 1, key=f"tie{x}")
            pole(b, (x, 2.8, 0), (x, 4.2, 0), 0.05, "post", b.pick(5, 3, 3), 1, up=(0, 0, 1), key=f"king{x}")
    for k, x in enumerate((-1.2, 1.2)):
        n = b.pick(9, 6, 4)
        b.lathe(b.pick([(0.36, 0), (0.32, 0.4), (0.24, 0.42), (0.1, 0.22), (0, 0.2)], [(0.36, 0), (0.32, 0.4), (0, 0.24)], [(0.34, 0), (0.32, 0.4), (0, 0.4)]), n, "post", (x, 0, 1.25), lambda px, y, pz: 0.6 if y < 0.35 and math.hypot(px - x, pz - 1.25) < 0.2 else 1.0)
        tip = (0.34, 0.62)[k]
        pole(b, (x, 0.62 - (tip - 0.62) * 0.6, -1.35), (x, 0.42 + tip, 1.4), 0.085, "post", b.pick(6, 4, 3), b.pick(2, 1, 1), 1.05, key=f"beam{k}")
        if b.lod < 2:
            pole(b, (x, 0.42 + tip, 1.25), (x, tip - 0.12, 1.25), 0.06, "post", b.pick(6, 4, 3), 1, 1.15, up=(0, 0, 1), key=f"pestle{k}")
            for s in (-1, 1):
                pole(b, (x + 0.2 * s, -0.1, -0.35), (x + 0.2 * s, 0.85, -0.35), 0.05, "post", b.pick(5, 3, 3), 1, up=(0, 0, 1), key=f"fork{k}{s}")
            pole(b, (x - 0.3, 0.6, -0.35), (x + 0.3, 0.6, -0.35), 0.035, "post", b.pick(5, 3, 3), 1, key=f"pin{k}")
        if b.lod == 0:
            pole(b, (x - 0.55, 1.05, -1.25), (x + 0.55, 1.05, -1.25), 0.03, "post", 5, 1, key=f"hold{k}")
            for s in (-1, 1):
                pole(b, (x + 0.5 * s, 0, -1.25), (x + 0.5 * s, 1.12, -1.25), 0.035, "post", 5, 1, up=(0, 0, 1), key=f"rest{k}{s}")
    if b.lod < 2:
        basket(b, (0.0, 0, 1.3), 0.34, 0.32, fill="thatch")
        basket(b, (0.12, 0, -1.3), 0.3, 0.5)
        jar(b, (2.1, 0, -1.2), 0.3, 0.75)
        jar(b, (-2.15, 0, 1.15), 0.24, 0.55, 1.15)


@part("market-stall", "prop", (3.0, 2.9, 2.4), (800, 310, 54), pose="ground", anchors={"lamp": (-1.2, 1.95, 0.8)},
      solids=[solid((0, 0.3, 0.3), (1.25, 0.3, 0.6))] + [solid((x, 1.1, z), (0.06, 1.1, 0.06)) for x in (-1.3, 1.3) for z in (-0.85, 0.85)])
def market_stall(b):
    """A low deck of split bamboo with fruit, roots and pots on it, under a pent roof of leaves and
    a dyed cloth along its front. Customers stand at +z."""
    for x in (-1.3, 1.3):
        for z, h in ((-0.85, 2.1), (0.85, 2.55)):
            pole(b, (x, -0.3, z), (x, h, z), 0.05, "post", b.pick(6, 4, 3), b.pick(2, 1, 1), up=(0, 0, 1), key=f"p{x}{z}")
    n, m = b.pick(6, 2, 1), b.pick(3, 1, 1)
    xs = span(-1.48, 1.48, n)
    line = lambda u: (2.05 + 0.6 * u, -1.15 + 2.25 * u)
    rows = []
    for k in range(m):
        for e, up in ((0.0, 0.05), (0.08, 0.13)) if b.lod == 0 else ((0.0, 0.1),):
            y, z = line((k + e) / m)
            rows.append([(x, y + up + (0.05 * b.noise("rag", x, k, cell=0.2) if b.lod == 0 else 0), z) for x in xs])
    rows.append([(x, line(1)[0] + 0.12, line(1)[1]) for x in xs])
    b.grid(rows, "thatch", None, 1.0, 60, flip=True)
    b.grid([[(x, line(u)[0], line(u)[1]) for x in (-1.48, 1.48)] for u in (0, 1)], "thatch", None, 0.55, 60)
    b.grid([[(x, line(1)[0] - 0.1 - (0.06 * b.noise("fr", x, cell=0.15) if b.lod == 0 else 0), 1.13) for x in xs], [(x, line(1)[0] + 0.13, 1.1) for x in xs]], "thatch", None, 0.9, 60)
    # The cloth along the front: a deep hem over the heads of those who buy.
    drop = [[(x, 2.62 - 0.34 - (0.07 * math.sin(5 * x) ** 2 if b.lod == 0 else 0), 1.0) for x in span(-1.3, 1.3, b.pick(10, 3, 1))], [(x, 2.6, 0.92) for x in span(-1.3, 1.3, b.pick(10, 3, 1))]]
    b.grid(drop, "cloth", None, lambda x, y, z: 0.75 if int((x + 3) / 0.43) % 2 else 1.1, 60)
    b.grid(drop, "cloth", None, 0.7, 60, flip=True)
    if b.lod == 2:
        b.box((0, 0.3, 0.3), (2.5, 0.6, 1.2), "shingle", 0.95, drop=("-y",))
        return
    b.box((0, 0.56, 0.3), (2.5, 0.08, 1.2), "shingle", 1.0)
    for x in (-1.1, 1.1):
        for z in (-0.2, 0.8):
            pole(b, (x, 0, z), (x, 0.54, z), 0.05, "post", b.pick(5, 3, 3), 1, up=(0, 0, 1), key=f"leg{x}{z}")
    for k, (x, z, s, f) in enumerate(((-0.9, 0.5, 0.26, "cloth"), (-0.3, 0.55, 0.24, "canvas"), (0.35, 0.5, 0.28, "earth"), (0.95, 0.52, 0.22, "ridge"))):
        with b.at((x, 0.6, z)):
            basket(b, (0, 0, 0), s, 0.2, fill=f, n=b.pick(8, 5, 4))
    with b.at((0.9, 0.6, 0.0)):
        jar(b, (0, 0, 0), 0.16, 0.4)
    plate(b, (-1.3, 0.6, -0.8), (1, 0, 0), (0, 1, 0), 2.6, 1.2, "plaster", 0.95, 1, 1, True)


@part("well-roofed", "prop", (2.6, 3.0, 2.3), (620, 190, 54), pose="ground", anchors={"lamp": (1.0, 1.8, 0.2)},
      solids=[solid((0, 0.4, 0), (0.85, 0.4, 0.85))] + [solid((x, 1.1, 0), (0.1, 1.1, 0.1)) for x in (-1.05, 1.05)])
def well_roofed(b):
    """A square curb of planks between four short posts, under a small roof of leaves."""
    leaf_roof(b, 1.3, 1.05, 2.05, 2.75, 3, 4, 0.12)
    for x in (-1.05, 1.05):
        pole(b, (x, -0.3, 0), (x, 2.7, 0), 0.08, "post", b.pick(7, 4, 3), b.pick(2, 1, 1), up=(0, 0, 1), key=f"post{x}")
    if b.lod == 2:
        b.box((0, 0.4, 0), (1.6, 0.8, 1.6), "board", 0.9, drop=("-y",))
        return
    pole(b, (-1.1, 1.95, 0), (1.1, 1.95, 0), 0.06, "post", b.pick(6, 4, 3), 1, key="roll")
    for f, (dx, dz) in enumerate(((0, 1), (1, 0), (0, -1), (-1, 0))):
        for k in range(b.pick(3, 1, 1)):
            h = 0.78 / b.pick(3, 1, 1)
            size = (1.62, h * 0.95, 0.09) if dz else (0.09, h * 0.95, 1.62)
            b.box((0.78 * dx, h * (k + 0.5), 0.78 * dz), size, "board", 0.85 + 0.1 * ((k + f) % 3), key=f"c{f}{k}")
    for x in (-0.8, 0.8):
        for z in (-0.8, 0.8):
            pole(b, (x, -0.1, z), (x, 0.92, z), 0.07, "post", b.pick(6, 4, 3), 1, up=(0, 0, 1), key=f"c{x}{z}")
    b.poly([(-0.74, 0.5, 0.74), (0.74, 0.5, 0.74), (0.74, 0.5, -0.74), (-0.74, 0.5, -0.74)], "iron", None, 0.5)
    if b.lod == 0:
        pole(b, (0.1, 1.95, 0), (0.1, 0.95, 0), 0.015, "canvas", 3, 1, up=(0, 0, 1), key="rope")
        basket(b, (0.1, 0.68, 0), 0.14, 0.26, "board")


@part("notice-board", "prop", (1.7, 2.3, 0.6), (150, 60, 14), pose="ground", solids=[solid((0, 1.0, 0), (0.72, 1.0, 0.1))])
def notice_board(b):
    """A plaited mat between two poles with the settlement's notes on it, under a strip of leaves."""
    for s in (-1, 1):
        if b.lod < 2:
            pole(b, (0.72 * s, -0.3, 0), (0.72 * s, 2.05, 0), 0.05, "post", b.pick(6, 4, 3), b.pick(2, 1, 1), up=(0, 0, 1), key=f"p{s}")
    xs = span(-0.84, 0.84, b.pick(5, 1, 1))
    for f in (1, -1):
        b.grid([[(x, 1.9 - (0.07 * b.noise("rag", x, f, cell=0.15) if b.lod == 0 else 0), 0.26 * f) for x in xs], [(x, 2.2, 0) for x in xs]], "thatch", None, 1.0, 60, flip=f < 0)
        b.grid([[(x, 1.9, 0.25 * f) for x in (-0.84, 0.84)], [(x, 2.16, 0) for x in (-0.84, 0.84)]], "thatch", None, 0.6, 60, flip=f > 0)
    low = 0.75 if b.lod < 2 else 0.0
    plate(b, (-0.7, low, 0.02), (1, 0, 0), (0, 1, 0), 1.4, 1.82 - low, "plaster", 1.0)
    plate(b, (0.7, low, -0.02), (-1, 0, 0), (0, 1, 0), 1.4, 1.82 - low, "plaster", 0.9)
    if b.lod < 2:
        for y in (0.75, 1.82):
            pole(b, (-0.8, y, 0), (0.8, y, 0), 0.035, "post", b.pick(5, 3, 3), 1, key=f"r{y}")
        for k, (x, y, w, h) in enumerate(((-0.5, 1.2, 0.3, 0.42), (-0.08, 1.3, 0.26, 0.34), (0.3, 1.05, 0.28, 0.4), (-0.35, 0.86, 0.34, 0.24))):
            if b.lod == 0 or k < 2:
                plate(b, (x, y, 0.035), (1, 0, 0), (0, 1, 0), w, h, "canvas", 1.05 + 0.05 * (k % 2))


@part("fence-slat", "prop", (BAY, 1.1, 0.2), (120, 40, 6), tile=True, pose="ground", solids=[solid((0, 0.5, 0), (HALF, 0.5, 0.08))])
def fence_slat(b):
    """A garden's fence: split bamboo woven through three rails, no two ends level."""
    if b.lod == 2:
        for f in (1, -1):
            plate(b, (-HALF * f, -0.15, 0.03 * f), (f, 0, 0), (0, 1, 0), BAY, 1.05, "shingle", 0.95)
        return
    n = b.pick(19, 6, 0)
    r = b.rng("slats")
    for k in range(n):
        x = -HALF + BAY * (k + 0.5) / n
        h = 0.88 + r.uniform(-0.1, 0.12)
        z = 0.03 * (-1) ** k
        w = BAY / n * (0.36 if b.lod == 0 else 0.44)
        lean = r.uniform(-0.03, 0.03)
        q = [(x - w, -0.15, z), (x + w, -0.15, z), (x + w + lean, h, z), (x - w + lean, h, z)]
        t = r.uniform(0.82, 1.14)
        b.poly(q, "shingle", lambda p: (p[1], p[0]), t)
        b.poly(q[::-1], "shingle", lambda p: (p[1], p[0]), t * 0.9)
    for y in b.pick((0.2, 0.68), (0.6,), ()):
        pole(b, (-HALF, y, 0), (HALF, y, 0), 0.026, "post", b.pick(4, 3, 3), 1, caps=(False, False), key=f"rail{y}")
    pole(b, (-HALF, -0.2, 0), (-HALF, 1.0, 0), 0.05, "post", b.pick(6, 3, 3), 1, up=(0, 0, 1), key="stake")


@part("palisade-bay", "prop", (BAY, 3.2, 0.5), (340, 90, 6), tile=True, ground=0.0, pose="ground", solids=[solid((0, 1.5, 0), (HALF, 1.6, 0.2))])
def palisade_bay(b):
    """A town's fence: tall bamboo set close, cut aslant above the joints, lashed to two rails."""
    if b.lod == 2:
        for f in (1, -1):
            plate(b, (-HALF * f, -0.5, 0.08 * f), (f, 0, 0), (0, 1, 0), BAY, 3.3, "post", 0.95)
        return
    n = b.pick(16, 6, 1)
    r = b.rng("canes")
    for k in range(n):
        x = -HALF + BAY * (k + 0.5) / n
        h = 2.72 + r.uniform(-0.2, 0.28)
        w = 0.5 * BAY / n * (1.02 if b.lod == 0 else 1.1)
        z = 0.03 * (-1) ** k
        pole(b, (x, -0.5, z), (x + (r.uniform(-0.04, 0.04) if 0 < k < n - 1 else 0), h, z), w, "post", b.pick(5, 4, 3), 1, r.uniform(0.8, 1.16), up=(0, 0, 1), key=f"cane{k}")
    for y in b.pick((0.85, 2.05), (1.6,), ()):
        pole(b, (-HALF, y, -0.15), (HALF, y, -0.15), 0.06, "post", b.pick(6, 3, 3), 1, 0.9, caps=(False, False), key=f"rail{y}")
        for x in (-0.6, 0.6):
            tie(b, (x, y, -0.12), 0.1, "x")


@part("palisade-gate", "prop", (4.9, 4.7, 2.3), (760, 260, 88), ground=0.0, pose="ground", opening=(3.2, 3.2), anchors={"lamp": (1.35, 2.7, 0.35), "door": (0, 0, 0)},
      solids=[solid((-2.0, 1.7, 0), (0.4, 1.7, 0.25)), solid((2.0, 1.7, 0), (0.4, 1.7, 0.25)), solid((-1.62, 1.4, -0.95), (0.1, 1.4, 0.8)), solid((1.62, 1.4, -0.95), (0.1, 1.4, 0.8))])
def palisade_gate(b):
    """The plain gate: two posts a side, a beam across, a narrow roof of leaves to keep the beam dry,
    and two leaves of split bamboo standing open toward the town."""
    leaf_roof(b, 2.42, 0.85, 3.5, 4.1, 3, 6, 0.13)
    for s in (-1, 1):
        for z in (-0.16, 0.16):
            if b.lod == 2 and z < 0:
                continue
            pole(b, (s * 1.84, -0.5, z), (s * 1.84, 3.95, z * 0.4), 0.15, "post", b.pick(8, 5, 4), b.pick(2, 1, 1), up=(0, 0, 1), key=f"post{s}{z}")
        for x in b.pick((2.12, 2.3), (2.22,), (2.22,)):
            pole(b, (s * x, -0.5, 0), (s * x, 2.85, 0), 0.1 if b.lod == 0 else 0.17, "post", b.pick(5, 4, 3), 1, 0.95, up=(0, 0, 1), key=f"cane{s}{x}")
    pole(b, (-2.4, 3.45, 0), (2.4, 3.45, 0), 0.14, "post", b.pick(8, 5, 4), b.pick(3, 1, 1), 0.92, key="beam")
    if b.lod < 2:
        for x in (-1.84, 1.84):
            pole(b, (x, 3.5, -0.8), (x, 3.5, 0.8), 0.06, "post", b.pick(6, 4, 3), 1, key=f"arm{x}")
    for s in (-1, 1):
        # A leaf stands open along -z.
        x = s * 1.62
        n = b.pick(8, 3, 1)
        for k in range(n):
            z0 = -0.2 - 1.5 * k / n
            z1 = z0 - 1.5 / n * (0.94 if b.lod == 0 else 1.0)
            t = 0.88 + 0.08 * ((k * 5) % 4)
            q = [(x, 0.12, z0), (x, 0.12, z1), (x, 2.8, z1), (x, 2.8, z0)]
            for f in (1, -1):
                p = [(x + 0.02 * f, y, z) for _, y, z in q]
                b.poly(p if f > 0 else p[::-1], "shingle", lambda p: (p[1], p[2]), t)
        if b.lod < 2:
            for y in (0.4, 1.45, 2.55):
                pole(b, (x, y, -0.12), (x, y, -1.74), 0.045, "post", b.pick(5, 3, 3), 1, key=f"bar{s}{y}")


@part("rowboat", "prop", (1.2, 0.75, 4.3), (420, 196, 20), pose="ground", solids=[solid((0, 0.28, 0), (0.45, 0.28, 1.8))])
def rowboat(b):
    """A slim boat of three planks a side, its two ends lifted, two thwarts and a paddle in it. It
    floats with the water at most 0.2 m up its bottom, bow toward +z."""
    n = b.pick(9, 5, 2)
    ts = span(-1, 1, n)
    half = lambda t: 0.05 + 0.46 * (1 - abs(t) ** 2.6)
    keel = lambda t: 0.3 * abs(t) ** 3.2
    rim = lambda t: 0.44 + 0.28 * abs(t) ** 2.6
    outer = b.pick(((0, 0), (0.62, 0.04), (0.9, 0.45), (1.0, 1.0)), ((0, 0), (0.75, 0.12), (1.0, 1.0)), ((0, 0), (1.0, 1.0)))
    prof = [(-a, c) for a, c in outer[::-1]] + [(a, c) for a, c in outer[1:]]
    out = [[(half(t) * a, keel(t) + (rim(t) - keel(t)) * c, 2.12 * t) for t in ts] for a, c in prof]
    inn = [[(half(t) * a * 0.9, keel(t) + 0.05 + (rim(t) - keel(t) - 0.05) * c, 2.08 * t) for t in ts] for a, c in prof]
    uv = lambda i, j, p: (p[2], 0.2 * i)
    b.grid(out, "board", uv, lambda x, y, z: 0.72 + 0.5 * y, 60, flip=True)
    b.grid(inn, "board", uv, 0.7, 60)
    if b.lod < 2:
        for r in (0, -1):
            b.sweep([(x, y + 0.01, z) for x, y, z in out[r]], ring(0.035, 4, 0.8), "post", (0, 1, 0), True, (True, True), 1.05, 60, key=f"rim{r}")
        for z in (-0.75, 0.7):
            b.box((0, 0.36, z), (0.92, 0.04, 0.22), "board", 1.05)
    if b.lod == 0:
        pole(b, (0.12, 0.4, -1.0), (0.2, 0.44, 0.95), 0.022, "post", 4, 1, 1.15, key="paddle")
        b.box((0.21, 0.45, 1.1), (0.13, 0.03, 0.36), "board", 1.15)


def deck(b, x0, x1, z0, z1, key):
    """Split bamboo across round bearers: its top is y = 0."""
    n = b.pick(max(4, round((x1 - x0) / 0.2)), 3, 1)
    r = b.rng(key)
    for k in range(n):
        a, c = x0 + (x1 - x0) * k / n, x0 + (x1 - x0) * (k + 1) / n - (0.02 if b.lod == 0 else 0)
        e = r.uniform(-0.05, 0.05) if b.lod == 0 else 0
        t = r.uniform(0.84, 1.12)
        b.poly([(a, 0, z1 + e), (c, 0, z1 + e), (c, 0, z0 + e), (a, 0, z0 + e)], "shingle", lambda p: (p[2], p[0]), t)
        if b.lod == 0:
            for f in (1, -1):
                z = (z1 if f > 0 else z0) + e
                q = [(a, -0.05, z), (c, -0.05, z), (c, 0, z), (a, 0, z)]
                b.poly(q if f > 0 else q[::-1], "shingle", None, t * 0.8)
    b.poly([(x0, -0.05, z0), (x1, -0.05, z0), (x1, -0.05, z1), (x0, -0.05, z1)], "shingle", None, 0.5)


@part("pier-bay", "prop", (BAY, 1.0, BAY), (220, 60, 34), pose="top", solids=[solid((0, -0.15, 0), (HALF, 0.15, 1.1), "floor")])
def pier_bay(b):
    """A landing stage on poles: the deck is y = 0 and bays chain in x, a pair of poles at the left
    joint."""
    deck(b, -HALF, HALF, -1.1, 1.1, "deck")
    for z in (-0.95, 0.95):
        pole(b, (-HALF, -0.13, z), (HALF, -0.13, z), 0.075, "post", b.pick(6, 3, 3), 1, 0.9, caps=(False, False), key=f"b{z}")
        pole(b, (-HALF + 0.12, -2.8, z * 1.08), (-HALF + 0.12, 0.7, z * 1.08), 0.08, "post", b.pick(7, 4, 3), b.pick(2, 1, 1), up=(0, 0, 1), key=f"p{z}")
    if b.lod == 0:
        pole(b, (-HALF + 0.12, -0.24, -1.2), (-HALF + 0.12, -0.24, 1.2), 0.07, "post", 6, 1, key="cross")


STEP = (0.24, 0.34)


@part("landing-steps", "prop", (2.6, 1.0, 5.4), (480, 230, 72), pose="top",
      solids=[solid((0, -0.15, -1.2), (1.2, 0.15, 1.3), "floor")] + [solid((0, -0.24 * (k + 1) - 0.1, 0.1 + 0.34 * (k + 0.5)), (0.75, 0.1, 0.17), "floor") for k in range(7)])
def landing_steps(b):
    """Down a bank into the water: a small deck on poles, y = 0 its top, and seven broad treads
    from it toward +z between two rails, their feet under whatever water there is."""
    with b.at((0, 0, -1.2)):
        deck(b, -1.2, 1.2, -1.3, 1.3, "deck")
        for x in (-1.08, 1.08):
            for z in (-1.1, 1.1):
                pole(b, (x, -2.6, z), (x, 0.85 if z > 0 else 0.1, z), 0.08, "post", b.pick(7, 4, 3), b.pick(2, 1, 1), up=(0, 0, 1), key=f"p{x}{z}")
            if b.lod < 2:
                pole(b, (x, -0.13, -1.3), (x, -0.13, 1.3), 0.07, "post", b.pick(6, 3, 3), 1, 0.9, key=f"b{x}")
    h, d = STEP
    for k in range(b.pick(7, 7, 0)):
        y, z = -h * (k + 1), 0.1 + d * (k + 0.5)
        b.box((0, y - 0.035, z), (1.5, 0.07, d * 0.9), "board", 0.95 - 0.05 * k)
    if b.lod == 2:
        b.grid([[(x, 0, 0.1) for x in (0.75, -0.75)], [(x, -7 * h, 0.1 + 7 * d) for x in (0.75, -0.75)]], "board", None, 0.9, flip=True)
    for x in (-0.8, 0.8):
        pole(b, (x, -0.12, 0.05), (x, -7 * h - 0.3, 0.35 + 7 * d), 0.07, "post", b.pick(6, 4, 3), 1, 0.9, key=f"side{x}")
        pole(b, (x, -4.2, 0.1 + 7 * d), (x, -7 * h + 1.0, 0.1 + 7 * d), 0.07, "post", b.pick(6, 4, 3), 1, up=(0, 0, 1), key=f"end{x}")
        if b.lod < 2:
            pole(b, (x * 1.33, 0.75, -0.1), (x, -7 * h + 0.92, 0.1 + 7 * d), 0.035, "post", b.pick(5, 3, 3), 1, 1.1, key=f"hand{x}")
