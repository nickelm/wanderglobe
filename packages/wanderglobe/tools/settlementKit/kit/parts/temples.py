"""The temples (P-077): houses for the sick, with a roof open to the sky over the middle of the
floor. Nothing in them is taken from a place of worship on Earth: no tower, no cross, no dragon
heads, no pointed arch, no image. What stands under the opening is a part of its own, by faith.

Each temple is two parts in one frame: the house as it is seen from outside, and its room, which is
drawn only near the door and inside. From afar the doorway and the opening are dark."""

import math

from ..lib import basket_arch, mix, part, roof, solid, span
from .greens import fitted, turned
from .props_common import circle, hewn, staves, stick

TAU = 2 * math.pi
EIGHTH = TAU / 8
SIGN = 1.9  # the floor let down under the opening: half its width
DEEP = -2.6  # how far the stone foot goes on, for a slope


def dark(b, pts):
    """What a doorway or the opening shows from afar: no more than dusk."""
    if b.lod:
        b.poly(pts, "board", None, 0.22)


def sheet(b, rows, slot, tone=1.0, crease=40, both=None, flip=False, along=None):
    """A sheet with its texture in meters: u along the rows, v up. `both` also draws its back, in that tone."""
    run = [0.0]
    for p, q in zip(rows[0], rows[0][1:]):
        run.append(run[-1] + math.dist(p, q))
    up = [0.0]
    for p, q in zip(rows, rows[1:]):
        up.append(up[-1] + max(math.dist(p[0], q[0]), math.dist(p[-1], q[-1])))
    uv = along or (lambda i, j, p: (run[j], up[i]))
    b.grid(rows, slot, uv, tone, crease, flip=flip)
    if both is not None:
        tone, off = both
        b.grid([[tuple(c + o for c, o in zip(p, off)) for p in r] for r in rows], slot, uv, tone, crease, flip=not flip)


def courses(line, n, thick, lip):
    """Points up a roof's line in n courses, each with a lip over the one below: (point, tone)."""
    out = [(line(0.0, 0.0), 0.6), (line(0.0, thick), 1.08)]
    for k in range(n):
        if k:
            out.append((line(k / n, thick + lip), 1.1))
        out.append((line((k + 1) / n, thick), 0.86))
    return out


def bed(b, at, turn, key):
    """A bed for the sick: a low frame, straw under a blanket, a bolster."""
    with b.at(at, ry=turn):
        if b.lod == 2:
            b.box((0, 0.3, 0), (0.95, 0.6, 2.0), "cloth")
            return
        for x in (-0.47, 0.47):
            stick(b, [(x, 0.34, -1.02), (x, 0.34, 1.02)], 0.1, 0.16, key=f"{key}s{x}")
            for z in (-1.0, 1.0):
                b.box((x, 0.28 if z > 0 else 0.42, z), (0.11, 0.56 if z > 0 else 0.84, 0.11), "post", 0.95)
        b.box((0, 0.62, -1.0), (0.9, 0.3, 0.06), "board", 1.0)
        b.box((0, 0.42, 0.0), (0.84, 0.18, 1.94), "canvas", 1.05, chamfer=0.05)
        b.box((0, 0.5, 0.28), (0.92, 0.12, 1.4), "cloth", b.rng(key).uniform(0.85, 1.15), chamfer=0.04)
        b.box((0, 0.56, -0.74), (0.7, 0.14, 0.34), "canvas", 1.15, chamfer=0.05)


# ---- The Norse temple: a long hall open along its ridge ------------------------------------------

HALF, WIDE = 10.0, 5.6  # half the hall's length, and half its width at the middle
BEDS = (-7.9, -5.8, -3.7, 3.7, 5.8)  # where along it a bed stands at each wall
OPEN = 3.9  # half the length of the opening
FLOOR = 0.55
DOOR = (1.25, 3.35)  # half its width, and the height of its head
STOOP = 2.35  # how deep the stone before the door is
LIGHTS = (-8.2, -6.9, -5.6, 5.6, 6.9, 8.2)  # where along it the upper walls have a small opening


def bow(z):
    """Half the width of the hall at z: its long walls bend out."""
    return WIDE * (1 - 0.26 * (z / HALF) ** 2)


def hall_side(b, room):
    """One long side: the foot, the low wall, the turf roof, the upper wall and the upper roof; or
    of the room their backs, and the posts."""
    n = b.pick(20, 8, 4)
    zs = span(HALF, -HALF, n)
    line = lambda f: [f(z) for z in zs]
    rough = lambda k, z, y: 0.05 * b.noise(k, z, y, cell=0.5) if b.lod == 0 else 0
    k = b.pick(50, 16, 4)
    zw = span(HALF, -HALF, k)
    wood = [b.plank(f"stave{j}", 2.0) for j in range(k + 1)]
    boards = lambda tall: lambda i, j, p: wood[j % 3](tall * i, (j * 0.37) % 1)
    inner = lambda z: 0.56 * bow(z)
    low = lambda z: lambda t, h: hall_low(z, t, h)
    full = lambda z: lambda t, h: hall_full(z, t, h)
    spans = ((HALF + 0.55, OPEN, 1.0), (OPEN, -OPEN, 0.42), (-OPEN, -HALF - 0.55, 1.0))
    if room:
        sheet(b, [[(bow(z) - 0.37, y, z) for z in zw] for y in (FLOOR - 0.05, 2.5)], "board", 0.8, 40, flip=True, along=boards(2.0))
        sheet(b, [line(lambda z: low(z)(0.18, 0)), line(lambda z: low(z)(1, -0.05))], "board", 0.55, 40, flip=True)
        upper_wall(b, lambda z: inner(z) - 0.12, k)
        for z in LIGHTS:
            x = inner(z) - 0.17
            b.poly([(x, 4.95, z + 0.3), (x, 4.95, z - 0.3), (x, 4.45, z - 0.3), (x, 4.45, z + 0.3)], "pane", lambda p: (p[2], p[1]), 1.1)
            for y in (4.41, 4.99) if b.lod == 0 else ():
                stick(b, [(x, y, z - 0.38), (x, y, z + 0.38)], 0.1, key=f"fr{z}{y}in")
        # Posts, one tree each, from the floor to the plate.
        for z in (-8.4, -OPEN - 0.1, -1.35, 1.35, OPEN + 0.1, 8.4):
            x = inner(z) - 0.02
            turned(b, [(0.3, FLOOR), (0.27, FLOOR + 0.25), (0.19, FLOOR + 0.55), (0.18, 3.2), (0.25, 3.5), (0.19, 3.75), (0.2, 5.3)] if b.lod == 0 else [(0.24, FLOOR), (0.2, 5.3)], b.pick(8, 5, 3), (x, 0, z), key=f"tree{z}")
            for s in (-1, 1) if b.lod == 0 else ():
                stick(b, [(x, 3.9, z), (x, 4.5, z + 0.35 * s), (x, 5.2, z + 1.0 * s)], 0.16, key=f"knee{z}{s}", n=4, taper=0.8)
        for z0, z1, top in spans:
            zz = span(z0, z1, b.pick(6, 3, 1))
            sheet(b, [[full(z)(top * t, -0.02) for z in zz] for t in (0.25, 0.6, 1.0)], "board", 0.6, 40, flip=True)
        return
    # A foot of field stones that leans in, and goes on into a slope.
    feet = (DEEP, -0.3, 0.1, FLOOR - 0.05)
    sheet(b, [line(lambda z: (bow(z) + 0.32 - 0.1 * i + rough("foot", z, i), y, z)) for i, y in enumerate(feet)], "stone", 0.95, 30)
    sheet(b, [line(lambda z: (bow(z) + 0.02, FLOOR - 0.05, z)), line(lambda z: (bow(z) - 0.3, FLOOR, z))], "stone", 1.05)
    # Upright boards, and the posts that stand proud of them.
    sheet(b, [[(bow(z) - 0.25, y, z) for z in zw] for y in (FLOOR - 0.05, 2.5)], "board", 1.0, 40, along=boards(2.0))
    for z in span(HALF - 0.15, -HALF + 0.15, 8) if b.lod < 2 else ():
        with b.at((bow(z) - 0.22, 0, z)):
            stick(b, [(0, FLOOR - 0.1, 0), (0, 2.5, 0)], 0.26, 0.3, key=f"post{z}", tone=0.95)
    # The lower roof, of turf on a log.
    rows, tones = [], []
    for i in range(len(courses(low(0), b.pick(4, 2, 1), 0.3, 0.0))):
        row = []
        for z in zs:
            (x, y, _), tone = courses(low(z), b.pick(4, 2, 1), 0.3, 0.0)[i]
            row.append((x + rough("turf", z, i) * 1.4, y + rough("turfy", z, i), z))
        rows.append(row)
        tones.append(tone)
    sheet(b, rows, "turf", lambda x, y, z: 0.95 + 0.14 * b.noise("sod", x, z, cell=0.9), 55)
    sheet(b, [line(lambda z: low(z)(0, 0)), line(lambda z: low(z)(0.2, 0))], "board", 0.55, 40, flip=True)
    stick(b, [(bow(z) + 0.82, 2.32, z) for z in span(HALF + 0.5, -HALF - 0.5, b.pick(10, 4, 2))], 0.22, n=b.pick(6, 4, 3), key="log", tone=1.05)
    # The upper wall, with a row of small openings that hold panes.
    sheet(b, [[(inner(z), y, z) for z in zw] for y in (4.0, 5.3)], "board", 0.95, 40, along=boards(1.3))
    for z in LIGHTS if b.lod < 2 else ():
        x = inner(z) + 0.05
        b.poly([(x, 4.45, z + 0.3), (x, 4.45, z - 0.3), (x, 4.95, z - 0.3), (x, 4.95, z + 0.3)], "pane", lambda p: (p[2], p[1]), 1.1)
        for y in (4.41, 4.99) if b.lod == 0 else ():
            stick(b, [(x, y, z - 0.38), (x, y, z + 0.38)], 0.1, key=f"fr{z}{y}")
    if b.lod < 2:
        stick(b, [(inner(z) - 0.02, 5.34, z) for z in span(HALF, -HALF, b.pick(10, 4, 2))], 0.3, 0.26, key="plate")
    # The upper roof, of shakes: whole over the two ends, cut off low round the opening.
    for z0, z1, top in spans:
        zz = span(z0, z1, b.pick(6, 3, 1))
        cut = lambda z: (lambda t, h: full(z)(t * top, h))
        m = max(1, round(b.pick(9, 3, 1) * top))
        c = [courses(cut(z), m, 0.14, 0.05 if b.lod == 0 else 0.0) for z in zz]
        rows = [[(c[j][i][0][0] + (0.03 * b.noise("shake", zz[j], i, cell=0.4) if b.lod == 0 else 0), c[j][i][0][1], zz[j]) for j in range(len(zz))] for i in range(len(c[0]))]
        tone = {round(rows[i][j][1], 4): c[j][i][1] for i in range(len(rows)) for j in range(len(zz))}
        sheet(b, rows, "shingle", lambda x, y, z: tone.get(round(y, 4), 1.0) * (1 + (0.1 * b.noise("sh", x, y, z, cell=0.35) if b.lod == 0 else 0)), 40)
        if b.lod < 2:
            sheet(b, [[full(z)(top * t, -0.02) for z in zz] for t in (0.0, 0.27)], "board", 0.6, 40, flip=True)
        # Verges and the raw edge round the opening.
        for z in (z0, z1):
            if b.lod < 2 and (abs(z) > HALF or top == 1.0):
                stick(b, [full(z)(t, 0.12) for t in span(0.0, 1.0, b.pick(6, 2, 1))], 0.18, 0.34, key=f"verge{z}", up=(0, 0, 1), tone=1.0)
        if top < 1 and b.lod < 2:
            stick(b, [full(z)(top, 0.1) for z in zz], 0.28, 0.24, key="brim", tone=1.05)
    # The third roof is only its ribs: they stand on the brim, lean over the middle and cross.
    for z in span(-OPEN + 0.35, OPEN - 0.35, b.pick(6, 3, 2)):
        p = full(z)(0.42, 0.0)
        path = [(p[0] + 0.1, p[1] - 0.2, z), (p[0] * 0.86, p[1] + 1.35, z), (p[0] * 0.5, p[1] + 2.75, z), (0.0, p[1] + 3.85, z), (-0.62, p[1] + 4.5, z)]
        stick(b, path[:: b.pick(1, 1, 2)], 0.2, 0.26, n=b.pick(4, 4, 3), taper=0.72, key=f"rib{z}", up=(0, 0, 1), tone=1.02)


def upper_wall(b, x, k):
    """The room's upper wall, with a hole at every opening and the wood's thickness in it."""
    y0, y1, a, c, r = 4.0, 5.3, 4.45, 4.95, 0.3
    wood = [b.plank(f"stave{j}", 2.0) for j in range(3)]

    def panel(z0, z1, low, high):
        zs = span(z0, z1, max(1, round(k * (z0 - z1) / (2 * HALF))))
        uv = lambda i, j, p: wood[round(p[2] / 0.4) % 3]((p[1] - y0), (p[2] * 0.37) % 1)
        sheet(b, [[(x(z), y, z) for z in zs] for y in (low, high)], "board", 0.8, 40, flip=True, along=uv)

    at = HALF
    for z in sorted(LIGHTS, reverse=True):
        panel(at, z + r, y0, y1)
        panel(z + r, z - r, y0, a)
        panel(z + r, z - r, c, y1)
        hole = [(a, z + r), (a, z - r), (c, z - r), (c, z + r), (a, z + r)]
        if b.lod < 2:
            b.grid([[(x(q), y, q) for y, q in hole], [(x(q) + 0.14, y, q) for y, q in hole]], "board", lambda i, j, p: (p[2], i * 0.2), 0.7, 30)
        at = z - r
    panel(at, -HALF, y0, y1)


def hall_end(b, front, room):
    """A gable end, seen from outside along +z, or its back from the room; the front has the door."""
    z = HALF - 0.12
    w = bow(HALF) - 0.25
    inner = 0.56 * bow(HALF)
    half, high = DOOR

    def wide(y):  # out to the wall, then up along the underside of each roof
        if y <= 2.45:
            return w
        if y <= 4.15:
            return mix(bow(HALF) + 0.75, inner - 0.05, (max(0, y - 2.25) / 1.95) ** (1 / 1.12))
        return min(inner, mix(inner + 0.85, 0.0, (max(0, y - 4.95) / 4.35) ** (1 / 1.18)))

    ys = [FLOOR - 0.05, 2.45, 2.46, 2.9, high, 3.8, 4.14, 4.16, 5.5, 6.2, 7.0, 7.9, 8.6, 9.28]
    if b.lod == 2:
        ys = [FLOOR - 0.05, 2.46, high, 4.14, 4.16, 5.5, 9.28]
    door = ys.index(high)
    uv = lambda i, j, p: (p[1] % 2.3, p[0] * 0.55 + 7)
    at, tone = (z - 0.12, 0.8) if room else (z, 1.0)
    for s in (-1, 1) if front else ():
        xs = lambda y: [s * mix(half, wide(y), t) for t in ((0, 1) if s > 0 else (1, 0))]
        sheet(b, [[(x, y, at) for x in xs(y)] for y in ys[:door + 1]], "board", tone, 40, along=uv, flip=room)
    sheet(b, [[(wide(y) * t, y, at) for t in (-1, 0, 1)] for y in (ys[door:] if front else ys)], "board", tone, 40, along=uv, flip=room)
    if room:
        return
    sheet(b, [[(x, y, z + 0.44 - 0.1 * i) for x in span(-w - 0.56 + 0.1 * i, w + 0.56 - 0.1 * i, b.pick(6, 3, 1))] for i, y in enumerate((DEEP, -0.3, 0.1, FLOOR - 0.05))], "stone", 0.95, 30)
    if front:
        dark(b, [(-half, FLOOR, z - 0.02), (half, FLOOR, z - 0.02), (half, high, z - 0.02), (-half, high, z - 0.02)])
    if b.lod < 2:
        for x, y in ((-w, 2.55), (-inner, 5.3), (w, 2.55), (inner, 5.3)):
            with b.at((x, 0, z)):
                stick(b, [(0, FLOOR - 0.1, 0), (0, y, 0)], 0.34, key=f"end{x}", tone=0.95)
        for y, h in ((2.6, w), (5.25, inner)):
            for c in ((-h, -half - 0.1), (half + 0.1, h)) if front and y < high else ((-h, h),):
                stick(b, [(c[0], y, z + 0.1), (c[1], y, z + 0.1)], 0.22, 0.3, key=f"tie{y}{c[0]}")
    # One carved board: three shallow waves, as a wake.
    for k in range(3) if b.lod == 0 else ():
        stick(b, [(x, 6.05 + 0.5 * k + 0.13 * math.sin(4.2 * x + k), z + 0.09) for x in span(-1.25 + 0.3 * k, 1.25 - 0.3 * k, 14)], 0.12, 0.1, key=f"wake{k}", tone=1.15, caps=(True, True))
    if not front:
        return
    # The door stands open: two great posts that lean together, a bent lintel, a low roof over it.
    for s in (-1, 1):
        if b.lod < 2:
            stick(b, [(s * (half + 0.12), FLOOR - 0.1, z + 0.12), (s * (half + 0.02), 2.2, z + 0.12), (s * (half - 0.1), high + 0.1, z + 0.12)], 0.36, 0.44, key=f"jamb{s}", tone=1.05)
            stick(b, [(s * 2.2, FLOOR - 0.1, z + 2.0), (s * 2.1, 3.15, z + 2.0)], 0.28, n=b.pick(7, 5, 3), key=f"porch{s}")
        with b.at((0, 0, z + 1.0)):
            rows = [[(s * x, y, t * 1.45) for t in ((1, -1) if s > 0 else (-1, 1))] for x, y in ((2.75, 2.85), (2.75, 3.0), (1.5, 3.75), (0.0, 4.75))]
            sheet(b, rows[:: b.pick(1, 1, 3)], "shingle", 1.0, 30)
            if b.lod < 2:
                sheet(b, [[(x, y - 0.16, zz) for x, y, zz in r] for r in rows[1:]], "board", 0.6, 30, flip=True)
                stick(b, [(s * 2.8, 2.9, 1.5), (0, 4.85, 1.5)], 0.14, 0.3, key=f"pv{s}", up=(0, 0, 1))
    if b.lod < 2:
        stick(b, [(-1.5, high + 0.12, z + 0.12), (0, high + 0.32, z + 0.12), (1.5, high + 0.12, z + 0.12)], 0.44, 0.36, key="lintel", tone=1.05)
        stick(b, [(-2.3, 3.1, z + 2.0), (2.3, 3.1, z + 2.0)], 0.26, 0.24, key="porchbeam")
    # Its stoop is level with the floor; the steps before it are laid to the ground there is.
    b.box((0, (FLOOR + DEEP) / 2, HALF + STOOP / 2), (4.9, FLOOR - DEEP, STOOP), "stone", 1.0, chamfer=b.pick(0.05, 0, 0), drop=("-y", "-z"))


def floor_ring(b, r, y):
    """The kerb round what stands under the sky, with the floor let down inside it."""
    n = b.pick(16, 10, 6)
    for k in range(n):
        a = TAU * k / n
        if b.lod < 2:
            with b.at((r * math.sin(a), y - 0.1, r * math.cos(a)), ry=a):
                hewn(b, (0, -0.1, 0), (TAU * r / n * 0.97, 0.26, 0.5), key=f"kerb{k}")


def gables(b, room):
    """The two whole roofs end toward the opening in gables on tie beams."""
    w = 0.56 * bow(OPEN)
    full = lambda t: (mix(w + 0.85, 0, t), 4.95 + 4.35 * t ** 1.18)
    uv = lambda i, j, p: (p[1] % 2.3, p[0] * 0.55 + 7)
    for s in (1, -1):
        with b.at((0, 0, s * OPEN), ry=0 if s < 0 else math.pi):
            at, tone = (-0.12, 0.8) if room else (0, 0.95)
            sheet(b, [[(k * full(t)[0], full(t)[1], at) for k in (-1, 0, 1)] for t in (0.08, 0.4, 0.7, 1.0)], "board", tone, 40, along=uv, flip=room)
            if room:
                stick(b, [(-w - 0.1, 5.3, 0), (w + 0.1, 5.3, 0)], 0.3, 0.34, key=f"tiebeam{s}")


def hall_low(z, t, h=0.0):
    """The lower roof at z, from its log (t 0) up to the wall over it (1), h over its line."""
    return (mix(bow(z) + 0.75, 0.56 * bow(z) - 0.05, t) + 0.35 * h, 2.25 + 1.95 * t ** 1.12 + h, z)


def hall_full(z, t, h=0.0):
    """The upper roof at z, from its eave (t 0) to the ridge (1)."""
    return (mix(0.56 * bow(z) + 0.85, 0.0, t) + 0.5 * h, 4.95 + 4.35 * t ** 1.18 + 0.8 * h, z)


def pairs(a, b, n):
    """A stretch in n parts."""
    v = span(a, b, n)
    return list(zip(v, v[1:]))


def hall_roofs():
    """Its roofs as slabs: the long sides' two, the whole ones over the ends, and the porch's."""
    out = []
    for s in (-1, 1):
        side = lambda f, h: lambda z, t: (s * f(z, t, h)[0], *f(z, t, h)[1:])
        out += [roof(side(hall_low, 0.3), z, t) for z in pairs(-HALF, HALF, 8) for t in pairs(0, 1, 2)]
        for z0, z1, top, n in ((-HALF - 0.55, -OPEN, 1.0, 3), (-OPEN, OPEN, 0.42, 3), (OPEN, HALF + 0.55, 1.0, 3)):
            out += [roof(side(hall_full, 0.15), z, t) for z in pairs(z0, z1, n) for t in pairs(0, top, 4 if top == 1 else 2)]
        for (x0, y0), (x1, y1) in (((2.75, 3.0), (1.5, 3.75)), ((1.5, 3.75), (0.0, 4.75))):
            out.append(roof(lambda z, t: (s * mix(x0, x1, t), mix(y0, y1, t), HALF + 1.0 + z), (-1.45, 1.45), (0, 1)))
    return out


def hall_outside():
    """What a body meets before it: the stoop and the porch's posts."""
    return [solid((0, (FLOOR - 1.2) / 2, HALF + STOOP / 2), (2.45, (FLOOR + 1.2) / 2, STOOP / 2), "step")] + [solid((s * 2.15, 1.8, HALF + 1.88), (0.16, 1.5, 0.16)) for s in (-1, 1)]


def hall_room():
    """Its walls in short straight pieces, for they bend; the floor, the posts and the beds."""
    out = []
    n = 8
    for k in range(n):
        z0, z1 = mix(-HALF, HALF, k / n), mix(-HALF, HALF, (k + 1) / n)
        x = min(bow(z0), bow(z1)) - 0.31
        out.append(solid((0, (FLOOR - 1.2) / 2, (z0 + z1) / 2), (x + 0.3, (FLOOR + 1.2) / 2, (z1 - z0) / 2), "floor"))
        out += [solid((s * (x + 0.3), 1.6, (z0 + z1) / 2), (0.36, 4.2, (z1 - z0) / 2)) for s in (-1, 1)]
    w = bow(HALF)
    for s in (-1, 1):
        out.append(solid((s * (w + DOOR[0]) / 2, 1.6, HALF - 0.18), ((w - DOOR[0]) / 2, 4.2, 0.18)))
        out += [solid((s * (0.56 * bow(z) - 0.02), 2.9, z), (0.22, 2.4, 0.22)) for z in (-8.4, -OPEN - 0.1, -1.35, 1.35, OPEN + 0.1, 8.4)]
        out += [solid((s * (bow(z) - 1.5), FLOOR + 0.3, z), (1.04, 0.3, 0.52)) for z in BEDS]
    return out + [solid((0, 1.6, -HALF + 0.18), (w, 4.2, 0.18))]


def panes(at, half, rise):
    """Anchors for the windows one looks out of: of each its middle and one side's, and its half height."""
    out = {"pane-rise": (0, rise, 0)}
    for k, (x, y, z, a) in enumerate(at):
        out[f"pane-{k}"] = (x, y, z)
        out[f"pane-{k}-side"] = (x + half * math.cos(a), y, z - half * math.sin(a))
    return out


@part("temple-long", "prop", (14.0, 11.8, 24.4), (6400, 2400, 420), ground=0.0, pose="ground",
      anchors={"door": (0, FLOOR, HALF), **{f"lamp-{k}": (s * 2.13, 2.15, HALF + 2.13) for k, s in enumerate((-1, 1))}}, opening=(2 * DOOR[0], DOOR[1]), solids=hall_outside(), roofs=hall_roofs())
@fitted
def temple_long(b):
    """The long hall of the Norse realm, open to the sky between its two whole roofs."""
    for s in (1, -1):
        with b.at(scale=(s, 1, 1)):
            hall_side(b, False)
    hall_end(b, True, False)
    with b.at(ry=math.pi):
        hall_end(b, False, False)
    gables(b, False)
    for z0, z1 in ((OPEN - 0.1, HALF + 0.75), (-HALF - 0.75, -OPEN + 0.1)):
        stick(b, [(0, 9.42 + 0.16 * abs(z) / HALF, z) for z in span(z0, z1, b.pick(4, 2, 1))], 0.3, 0.28, key=f"ridge{z0}", tone=1.05)
    y = 4.95 + 4.35 * 0.42 ** 1.18 + 3.85
    stick(b, [(0, y + 0.02 + 0.5 * (abs(z) / (OPEN + 0.9)) ** 3, z) for z in span(-OPEN - 0.9, OPEN + 0.9, b.pick(10, 4, 1))], 0.24, 0.26, key="spine", tone=1.08)
    w = 0.56 * bow(OPEN)
    dark(b, [(-w, 5.4, OPEN), (w, 5.4, OPEN), (w, 5.4, -OPEN), (-w, 5.4, -OPEN)])


@part("temple-long-room", "prop", (11.2, 9.4, 20.0), (5600, 1800, 420), ground=0.0, pose="ground",
      anchors={"sign": (0, FLOOR, 0), "healer-0": (1.5, FLOOR, 4.7), "healer-0-to": (0.6, FLOOR, 6.7), "healer-1": (-1.4, FLOOR, -5.1), "healer-1-to": (-0.9, FLOOR, -3.1),
               **{f"lamp-{k}": (0.56 * bow(z) * s - 0.42 * s, 4.9, z) for k, (s, z) in enumerate(((1, 8.4), (-1, 8.4), (1, -8.4), (-1, -8.4)))},
               **panes([(s * (0.56 * bow(z) - 0.17), 4.7, z, math.pi / 2) for s in (-1, 1) for z in LIGHTS], 0.3, 0.25)},
      solids=hall_room())
@fitted
def temple_long_room(b):
    """Its room: the backs of its walls and roofs, two rows of posts, and a bed between each two."""
    for s in (1, -1):
        with b.at(scale=(s, 1, 1)):
            hall_side(b, True)
    hall_end(b, True, True)
    with b.at(ry=math.pi):
        hall_end(b, False, True)
    gables(b, True)
    # The floor: boards, with a kerb round what stands under the sky.
    zs = span(HALF - 0.15, -HALF + 0.15, b.pick(10, 5, 2))
    b.grid([[(-(bow(z) - 0.25), FLOOR, z) for z in zs], [(bow(z) - 0.25, FLOOR, z) for z in zs]], "board", lambda i, j, p: (p[2] % 97, p[0]), 0.9, 40, flip=True)
    floor_ring(b, SIGN, FLOOR)
    b.poly(circle(SIGN, FLOOR + 0.03, b.pick(16, 10, 6)), "earth", None, 0.85)
    for s in (-1, 1):
        for k, z in enumerate(BEDS):
            bed(b, (s * (bow(z) - 1.5), FLOOR, z), -s * math.pi / 2 if s > 0 else math.pi / 2, f"bed{s}{k}")


# ---- The English temple: eight walls under an open crown -----------------------------------------

RO = 8.2  # to the corners
AP = RO * math.cos(EIGHTH / 2)
FACE = RO * math.sin(EIGHTH / 2)
WALL = 4.3
BASE = 0.45
CROWN = (2.6, 10.3)
PORCH = 2.45  # how deep the stone before the door is
SICK = (1, 2, 3, 5, 6, 7)  # the sides with beds: not the door's, and not the one it looks at


def turned_to(a, x, z):
    """A point of a side that faces `a`: x along it, z out."""
    return z * math.sin(a) + x * math.cos(a), z * math.cos(a) - x * math.sin(a)


def crown_line(t, h=0.0):
    """The roof at a corner, from its eave (t 0) to the crown (1): how far out, and how high."""
    (r, y), eave = CROWN, (RO + 1.0, WALL - 0.45)
    return mix(eave[0], r, t), eave[1] + (y - eave[1]) * (0.85 * t + 0.15 * t * t) + h


def crown_roofs():
    """Its roofs as slabs: eight sides, each in steps toward the crown, and the porch's two."""
    out = []
    for k in range(8):
        def side(s, t, k=k):
            q, y = crown_line(t, 0.16)
            x, z = turned_to(EIGHTH * k, s * q * math.sin(EIGHTH / 2), q * math.cos(EIGHTH / 2))
            return x, y, z
        out += [roof(side, (-1, 1), t) for t in pairs(0, 1, 9)]
    for s in (-1, 1):
        for (x0, y0), (x1, y1) in (((2.6, 3.1), (1.35, 4.25)), ((1.35, 4.25), (0.0, 5.6))):
            out.append(roof(lambda z, t: (s * mix(x0, x1, t), mix(y0, y1, t), AP + z), (-0.4, 2.5), (0, 1)))
    return out


def crown_outside():
    """What a body meets before it: the stoop, the porch's posts and the buttresses."""
    out = [solid((0, (BASE - 1.2) / 2, AP + PORCH / 2), (2.3, (BASE + 1.2) / 2, PORCH / 2), "step")]
    out += [solid((s * 1.95, 1.3, AP + 1.95), (0.3, 1.9, 0.3)) for s in (-1, 1)]
    for k in range(8):
        x, z = turned_to(EIGHTH * (k + 0.5), 0, RO + 0.05)
        out.append(solid((x, 0.5, z), (0.5, 3.1, 0.68), turn=EIGHTH * (k + 0.5)))
    return out


def crown_room():
    """Eight walls, each a box turned to its side, the first with the door; the floor as four strips
    from wall to wall; the posts and the beds."""
    out = [solid((0, (BASE - 1.2) / 2, 0), (FACE, (BASE + 1.2) / 2, AP), "floor", turn=EIGHTH * k) for k in range(4)]
    for k in range(8):
        a = EIGHTH * k
        for e, half in ((0, FACE),) if k else ((-(FACE + 1.3) / 2, (FACE - 1.3) / 2), ((FACE + 1.3) / 2, (FACE - 1.3) / 2)):
            x, z = turned_to(a, e, AP - 0.28)
            out.append(solid((x, 1.9, z), (half, 4.0, 0.32), turn=a))
        if k % 2 == 0:
            x, z = turned_to(a + EIGHTH / 2, 0, CROWN[0] + 1.0)
            out.append(solid((x, 2.9, z), (0.25, 2.5, 0.25)))
        for e in (-1.35, 1.35) if k in SICK else ():
            x, z = turned_to(a, e, AP - 1.75)
            out.append(solid((x, BASE + 0.3, z), (0.52, 0.3, 1.04), turn=a))
    return out


@part("temple-crown", "prop", (19.0, 13.6, 20.5), (6400, 2400, 420), ground=0.0, pose="ground",
      anchors={"door": (0, BASE, AP), **{f"lamp-{k}": (s * 1.95, 2.05, AP + 2.09) for k, s in enumerate((-1, 1))}}, opening=(2.6, 3.3), solids=crown_outside(), roofs=crown_roofs())
@fitted
def temple_crown(b):
    """Eight stone walls, a steep roof cut off at the top, and a crown of timber round the sky."""
    for k in range(8):
        with b.at(ry=EIGHTH * k):
            face(b, k, False)
        with b.at(ry=EIGHTH * (k + 0.5)):
            corner(b, k, False)
    r, y = CROWN
    for yy, q, w in ((y + 0.1, r + 0.02, 0.34), (y + 2.05, r + 0.1, 0.3)) if b.lod < 2 else ():
        pts = circle(q, yy, 8, EIGHTH / 2)
        for i in range(8):
            stick(b, [pts[i], pts[(i + 1) % 8]], w, w * 1.1, key=f"ring{yy}{i}")
    dark(b, circle(r + 0.3, y - 0.6, 8, EIGHTH / 2))


@part("temple-crown-room", "prop", (15.2, 10.4, 15.2), (4600, 1600, 420), ground=0.0, pose="ground",
      anchors={"sign": (0, BASE, 0), "healer-0": (0, BASE, -4.9), "healer-0-to": (0, BASE, -2.9), "healer-1": (-1.55, BASE, 5.5), "healer-1-to": (0.5, BASE, 5.5),
               **{f"lamp-{k}": (x, 4.7, z) for k in range(4) for x, z in (turned_to(EIGHTH * (2 * k + 0.5), 0, 4.1),)},
               **panes([(*(lambda p: (p[0], 2.5, p[1]))(turned_to(EIGHTH * k, 0, AP - 0.67)), EIGHTH * k) for k in range(1, 8)], 0.95, 0.62)},
      solids=crown_room())
@fitted
def temple_crown_room(b):
    """Its room: limed walls, four great posts under the crown, and two beds at each wall."""
    for k in range(8):
        with b.at(ry=EIGHTH * k):
            face(b, k, True)
        with b.at(ry=EIGHTH * (k + 0.5)):
            corner(b, k, True)
    # The floor: flags round a kerb.
    b.poly(circle(RO - 0.5, BASE, 8, EIGHTH / 2), "stone", lambda p: (p[0] + 9, p[2] + 9), 1.0, center=(0, BASE, 0))
    floor_ring(b, SIGN, BASE)
    b.poly(circle(SIGN, BASE + 0.03, b.pick(16, 10, 6)), "earth", None, 0.85)
    for j, k in enumerate(SICK):
        a = EIGHTH * k
        for s in (-1, 1):
            x, z = turned_to(a, 1.35 * s, AP - 1.75)
            bed(b, (x, BASE, z), a + math.pi, f"bed{j}{s}")


def face(b, k, room):
    """One of the eight sides from outside, or its back from the room; the first has the door."""
    door = k == 0
    thick = 0.62
    h = FACE
    half, spring, crown = 1.3, 2.3, 3.3
    at, slot, tone = (AP - thick, "plaster", 0.85) if room else (AP + 0.02, "stone", 1.0)
    edge = h - 0.25 if room else h
    # Inside, the wall goes on up to the underside of the roof.
    top = WALL + 1.01 if room else WALL
    # Rows and columns where the shade of the floor and of a window's frame ends.
    near = b.lod < 2 and room
    foot = {BASE + 0.45} if near else set()

    def sides(half, spring):
        xs = [half, half + 0.2, edge] if near else [half, edge]
        for s in (-1, 1):
            sheet(b, [[(s * x, y, at) for x in xs[::s]] for y in sorted({low, BASE, spring} | foot)], slot, tone, 30, along=suv, flip=room)

    def over(arch):
        """The wall over an arch and beside its crown, from side to side."""
        under = [(x, y, at) for x, y in arch]
        b.grid([under, [(mix(-edge, edge, i / (len(arch) - 1)), top, at) for i in range(len(arch))]], slot, suv, tone, 30, flip=room)
        for s, p in ((-1, under[0]), (1, under[-1])):
            q = [(s * edge, p[1], at), p, (s * edge, top, at)]
            b.poly(q if (s < 0) != room else q[::-1], slot, lambda q: (q[0] + 2.1 * k, q[1] + 3.2), tone)

    low = BASE if room else DEEP
    out = lambda x, y: at if room else at - 0.05 * (y / WALL) + (0.05 * b.noise(f"w{k}", x, y, cell=0.55) if b.lod == 0 and abs(x) < h - 0.2 else 0)
    suv = lambda i, j, p: (p[0] + 2.1 * k, p[1] + 3.2)
    if door:
        arch = [(-half, BASE - 0.1)] + basket_arch(half, spring, crown, b.pick(10, 6, 2)) + [(half, BASE - 0.1)]
        sides(half, spring)
        over(arch[1:-1])
        if room:
            b.grid([[(x, y, AP - thick) for x, y in arch], [(x, y, AP + 0.02) for x, y in arch]], "stone", lambda i, j, p: (i * thick, j * 0.45), 0.9, 30)
            # The sill, from the floor's edge through the wall to the stoop.
            b.poly([(x, BASE, z) for x, z in ((-half, AP + 0.05), (half, AP + 0.05), (half, AP - 0.47), (-half, AP - 0.47))], "stone", lambda p: (p[0] + 9, p[2] + 9), 1.0)
            return
        dark(b, [(x, y, AP - 0.02) for x, y in arch][::-1])
        # Proud stones round the arch.
        m = b.pick(11, 7, 1)
        pts = basket_arch(half + 0.2, spring, crown + 0.2, m)
        for i in range(m) if b.lod < 2 else ():
            (x0, y0), (x1, y1) = pts[i], pts[i + 1]
            with b.at(((x0 + x1) / 2, (y0 + y1) / 2, AP + 0.06), rz=math.atan2(y1 - y0, x1 - x0)):
                b.box((0, 0.02, 0), (math.dist(pts[i], pts[i + 1]) * 0.96, 0.44, 0.24), "stone", b.rng(f"v{i}").uniform(0.95, 1.15), chamfer=0.03)
        porch(b)
        return
    w, y0, y1 = 0.95, 1.9, 3.15
    if room:
        # The wall is open behind the glass, as deep as it is thick.
        arch = basket_arch(w, y1 - 0.5, y1, b.pick(8, 4, 1))
        sides(w, y1 - 0.5)
        over(arch)
        sheet(b, [[(x, y, at) for x in (-w, w)] for y in sorted({BASE, y0} | foot | ({y0 - 0.25} if near else set()))], slot, tone, 30, along=suv, flip=True)
        hole = [(-w, y0)] + arch + [(w, y0), (-w, y0)]
        if b.lod < 2:
            b.grid([[(x, y, at) for x, y in hole], [(x, y, AP - 0.02) for x, y in hole]], "stone", lambda i, j, p: (i * thick, j * 0.45), 0.9, 30)
    else:
        ys = (DEEP, WALL) if b.lod == 2 else (DEEP, 0.3, 1.5, 2.7, 3.5, WALL)
        sheet(b, [[(x, y, out(x, y)) for x in span(-edge, edge, b.pick(5, 3, 1))] for y in ys], slot, tone, 30, along=suv)
    # A wide low window, the same seen from both sides.
    zz, s = (AP - thick - 0.05, -1) if room else (AP + 0.05, 1)
    pane = [(-w, y0), (w, y0)] + basket_arch(w, y1 - 0.5, y1, b.pick(8, 4, 1))[::-1]
    q = [(x, y, zz) for x, y in pane]
    b.poly(q[::s], "pane", lambda p: (p[0], p[1]), 1.12)
    if b.lod == 0:
        stick(b, [(x, y, zz + 0.04 * s) for x, y in basket_arch(w + 0.06, y1 - 0.5, y1 + 0.06, 8)], 0.2, 0.16, key=f"wf{k}{s}", up=(0, 0, 1))
        b.box((0, y0 - 0.1, zz + 0.05 * s), (2.3, 0.2, 0.3), "stone", 1.1, chamfer=0.03)
        for x in (-w - 0.03, 0, w + 0.03):
            stick(b, [(x, y0, zz + 0.04 * s), (x, y1 - (0.02 if x == 0 else 0.48), zz + 0.04 * s)], 0.11 if x == 0 else 0.18, 0.14, key=f"wp{k}{s}{x}", up=(0, 0, 1))


def porch(b):
    """Two stout posts and a shingled gable before the door, on a stoop level with the floor."""
    z = AP
    for s in (-1, 1):
        if b.lod < 2:
            hewn(b, (s * 1.95, BASE - 0.1, z + 1.95), (0.62, 0.85, 0.62), key=f"pb{s}", taper=0.9)
            stick(b, [(s * 1.95, BASE + 0.7, z + 1.95), (s * 1.95, 3.2, z + 1.95)], 0.3, key=f"pp{s}")
            stick(b, [(s * 1.95, 2.3, z + 1.95), (s * 1.6, 2.85, z + 1.95), (s * 0.95, 3.2, z + 1.95)], 0.2, key=f"pk{s}", up=(0, 0, 1))
            stick(b, [(s * 1.95, 3.25, z - 0.1), (s * 1.95, 3.25, z + 2.35)], 0.26, key=f"pl{s}")
        rows = [[(s * x, y, zz) for zz in ((z + 2.5, z - 0.4) if s > 0 else (z - 0.4, z + 2.5))] for x, y in ((2.6, 2.95), (2.6, 3.1), (1.35, 4.25), (0.0, 5.6))]
        sheet(b, rows[:: b.pick(1, 1, 3)], "shingle", 1.0, 30)
        if b.lod < 2:
            sheet(b, [[(x, y - 0.16, zz) for x, y, zz in r] for r in rows[1:]], "board", 0.6, 30, flip=True)
            stick(b, [(s * 2.64, 2.96, z + 2.52), (s * 1.35, 4.25, z + 2.52), (0, 5.7, z + 2.52)], 0.14, 0.32, key=f"pv{s}", up=(0, 0, 1))
    if b.lod < 2:
        stick(b, [(-2.1, 3.3, z + 1.95), (2.1, 3.3, z + 1.95)], 0.28, 0.3, key="ptie")
    b.poly([(-1.95, 3.4, z + 1.95), (1.95, 3.4, z + 1.95), (0, 5.35, z + 1.95)], "plaster", None, 1.0)
    b.box((0, (BASE + DEEP) / 2, z + PORCH / 2), (4.6, BASE - DEEP, PORCH), "stone", 1.0, chamfer=b.pick(0.05, 0, 0), drop=("-y", "-z"))


def corner(b, k, room):
    """At each corner: a buttress, a hip of the roof, a horn of the crown, and the roof's side to
    the right of it; or of the room the roof's underside and, at every second one, a great post."""
    r, y = CROWN
    eave = (RO + 1.0, WALL - 0.45)
    line = crown_line
    ring = lambda q, yy: [(s * q * math.sin(EIGHTH / 2), yy, q * math.cos(EIGHTH / 2)) for s in (-1, 1)]
    if room:
        with b.at(ry=EIGHTH / 2):
            sheet(b, [ring(*line(t, -0.03)) for t in (0.22, 0.6, 1)], "board", 0.62, 40, flip=True)
        if k % 2 == 0:
            head = line((eave[0] - r - 1.0) / (eave[0] - r), -0.1)[1]
            turned(b, [(0.36, BASE), (0.32, BASE + 0.3), (0.21, BASE + 0.7), (0.2, 5.4), (0.27, 5.7), (0.2, 6.0), (0.17, head)] if b.lod == 0 else [(0.28, BASE), (0.18, head)], b.pick(8, 5, 3), (0, 0, r + 1.0), key=f"tree{k}")
            stick(b, [(0, 5.0, r + 1.15), (0, 5.6, r + 2.3), (0, 5.9, r + 3.3)], 0.22, key=f"knee{k}", taper=0.8)
        return
    if b.lod < 2:
        hewn(b, (0, DEEP, RO + 0.05), (1.15, 2.0 - DEEP, 1.5), key=f"bt{k}", taper=0.86, bevel=0.1)
        hewn(b, (0, 1.95, RO - 0.05), (0.9, 2.0, 1.1), key=f"bu{k}", taper=0.8, bevel=0.2)
    c = courses(line, b.pick(11, 4, 1), 0.14, 0.05 if b.lod == 0 else 0.0)
    with b.at(ry=EIGHTH / 2):
        rows = []
        for (q, yy), tone in c:
            a, s = q * math.cos(EIGHTH / 2), q * math.sin(EIGHTH / 2)
            m = b.pick(4, 2, 1)
            rows.append([(x, yy + (0.025 * b.noise(f"c{k}", x, yy, cell=0.4) if b.lod == 0 and abs(x) < s - 0.01 else 0), a) for x in span(-s, s, m)])
        sheet(b, rows, "shingle", 1.0 if b.lod == 2 else lambda x, yy, z: 1 + 0.1 * b.noise("sh", x, yy, z, cell=0.35), 35, along=lambda i, j, p: (p[0] + 1.3 * k, 1.24 * (p[1] - 3)))
        sheet(b, [ring(*line(t, -0.03)) for t in (0, 0.25)], "board", 0.62, 40, flip=True)
    if b.lod < 2:
        stick(b, [(0, line(t, 0.2)[1], line(t, 0)[0]) for t in span(-0.02, 1.0, b.pick(5, 2, 1))], 0.3, 0.2, key=f"hip{k}", tone=1.05)
    # The crown: a post that bends out at its head like a bud that opens.
    horn = [(0, y - 0.3, r - 0.05), (0, y + 1.2, r + 0.0), (0, y + 2.2, r + 0.25), (0, y + 3.0, r + 0.85)]
    stick(b, horn[:: b.pick(1, 1, 3)], 0.24, 0.28, n=b.pick(4, 4, 3), key=f"horn{k}", taper=0.6, tone=1.05)
