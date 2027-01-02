"""The raised-timber temple (P-077, WP-2.239): a wide round floor on posts under one great thatch
whose top is open to the sky. It has no walls: mats hang from the eaves and let down against the
rain, and bowls of water stand in a ring round the middle. It follows no place of worship on Earth:
no gable, no horns, no tiers of roofs, no image, no carving; the one ornament is the crown the roof
poles make where they come out at the top.

As each temple it is two parts in one frame, the house and its room (see `temples.py`). What one sees
between the posts from outside is in the first, and the room has only what stands on its floor."""

import math

from ..lib import mix, part, roof, smooth, solid, span
from .greens import fitted, turned
from .props_common import circle, hewn, stick
from .raised.poles import pole, tie
from .temples import SIGN, TAU, bed, courses, floor_ring, pairs, sheet, turned_to

DEEP = -2.6
BASE = 1.6  # the floor
DECK = 7.5  # the floor's edge, from the middle
EAVE, RIM = (8.9, BASE + 2.95), (2.35, 10.9)  # how far out and how high the roof begins and ends
RING, INNER = 7.0, 3.75  # where the outer and the inner posts stand
OUTER = 14
STAIR = 1.5  # half the stair's width
STEPS = 8
SICK = [s * math.radians(a) for s in (-1, 1) for a in (45, 75, 105, 135)]
GAP = TAU / OUTER / 2


def slope(t, h=0.0):
    """The roof from its eave (t 0) to the rim (1), h over its line: it hangs, as heavy thatch does."""
    return mix(EAVE[0], RIM[0], t) + 0.62 * h * (t < 1), EAVE[1] + (RIM[1] - EAVE[1]) * (0.72 * t + 0.28 * t ** 2.6) + 0.8 * h


def round_(r, y, angles):
    return [(r * math.sin(a), y, r * math.cos(a)) for a in angles]


def under(r, h=-0.16):
    """The height of the roof's underside over a place r out."""
    t = (EAVE[0] - r) / (EAVE[0] - RIM[0])
    return slope(t, h)[1]


def floor(b):
    """The deck: boards that run round, on joists and short posts, with a rim log."""
    n = b.pick(28, 14, 8)
    for k in range(b.pick(6, 3, 1)):
        r0, r1 = mix(SIGN, DECK, k / b.pick(6, 3, 1)), mix(SIGN, DECK, (k + 1) / b.pick(6, 3, 1))
        b.grid([circle(r1 - (0.03 if b.lod == 0 else 0), BASE, n), circle(r0, BASE, n)], "board", lambda i, j, p: (TAU * r1 * j / n, 1.0 * (1 - i) + 0.37 * k), 1.0 + 0.06 * (k % 2), 30, True)
    edge = [(DECK - 0.05, BASE - 0.34), (DECK + 0.1, BASE - 0.28), (DECK + 0.12, BASE - 0.06), (DECK - 0.02, BASE + 0.02)] if b.lod < 2 else [(DECK, BASE - 0.34), (DECK, BASE)]
    b.grid([circle(r, y, n) for r, y in edge], "post", lambda i, j, p: (TAU * DECK * j / n, 0.08 * i), 0.95, 50, True)
    b.grid([circle(1.0, BASE - 0.3, n), circle(DECK - 0.05, BASE - 0.34, n)], "board", None, 0.4, 30, True, flip=False) if b.lod < 2 else None
    for r, m in ((DECK - 0.5, OUTER), (INNER, 8)) if b.lod < 2 else ((DECK - 0.5, 7),):
        for k in range(m):
            a = TAU * (k + 0.5) / m
            x, z = turned_to(a, 0, r)
            pole(b, (x, DEEP, z), (x, BASE - 0.3, z), 0.2, n=b.pick(7, 5, 3), segs=1, key=f"leg{r}{k}", caps=(False, False), tone=0.85, up=(0, 0, 1))
    # The middle stands on earth: a drum of stone rises through the deck for what is under the sky.
    b.grid([circle(SIGN + 0.28, DEEP, n), circle(SIGN + 0.2, BASE - 0.02, n)], "stone", lambda i, j, p: (TAU * SIGN * j / n, p[1]), 0.8, 50, True) if b.lod < 2 else None


def stair(b):
    """Broad steps of half logs up to the gap between the two front posts."""
    z0 = DECK + 0.06
    rise, run = BASE / STEPS, 0.34
    for k in range(-7, STEPS) if b.lod < 2 else ():
        y = rise * (k + 1)
        z = z0 + run * (STEPS - 1 - k)
        if b.lod == 1 and k < -2:
            continue
        b.box((0, y - 0.07, z + 0.02), (2 * STAIR, 0.14, run + 0.1), "board", 1.0 + 0.05 * (k % 2), chamfer=b.pick(0.03, 0, 0), key=f"step{k}")
    for s in (-1, 1):
        x = s * (STAIR + 0.08)
        end = (x, DEEP, z0 + run * (STEPS - DEEP / rise))
        stick(b, [(x, BASE - 0.1, z0 - 0.05), end], 0.16, 0.34, key=f"string{s}", tone=0.95)
        if b.lod == 2:
            b.grid([[(-STAIR, BASE, z0), (STAIR, BASE, z0)], [(-STAIR, DEEP, end[2]), (STAIR, DEEP, end[2])]][::-1], "board") if s > 0 else None
            continue
        # A rail of one bent pole, tied to two posts.
        foot = z0 + run * (STEPS - 1)
        pole(b, (x, -0.3, foot), (x, 1.15, foot), 0.085, key=f"sp{s}", segs=1, up=(0, 0, 1))
        pole(b, (x, BASE + 0.98, z0 - 0.3), (x, 1.0, foot + 0.15), 0.055, key=f"sr{s}", bow=-0.1)
        tie(b, (x, 1.02, foot), 0.1)


def posts(b):
    """Two rings of whole trunks, a ring beam on each, and the rail round the floor."""
    for k in range(OUTER):
        a = TAU * (k + 0.5) / OUTER
        x, z = turned_to(a, 0, RING)
        top = under(RING, -0.3)
        turned(b, b.pick([(0.23, BASE), (0.19, BASE + 0.3), (0.165, BASE + 1.6), (0.17, top - 0.2), (0.21, top)], [(0.2, BASE), (0.17, top)], [(0.19, BASE), (0.19, top)]), b.pick(8, 5, 3), (x, 0, z), key=f"out{k}")
        tie(b, (x, top - 0.22, z), 0.2)
        if b.lod == 0:
            for s in (-1, 1):
                p = turned_to(a, 0.0, RING)
                q = turned_to(a, s * 0.75, RING * math.cos(0.1))
                stick(b, [(p[0], top - 0.95, p[1]), (mix(p[0], q[0], 0.35), top - 0.45, mix(p[1], q[1], 0.35)), (q[0], top + 0.03, q[1])], 0.1, n=5, key=f"knee{k}{s}", taper=0.8)
    for k in range(8):
        a = TAU * (k + 0.5) / 8
        x, z = turned_to(a, 0, INNER)
        top = under(INNER, -0.3)
        turned(b, b.pick([(0.3, BASE), (0.25, BASE + 0.35), (0.21, BASE + 2.4), (0.2, top - 0.3), (0.26, top)], [(0.26, BASE), (0.2, top)], [(0.24, BASE), (0.22, top)]), b.pick(9, 6, 3), (x, 0, z), key=f"in{k}")
        # A band of cloth round each, as high as a hand reaches.
        if b.lod < 2:
            b.grid([circle(0.245, y, b.pick(9, 6, 3), center=(x, z)) for y in (BASE + 1.45, BASE + 1.85)], "cloth", lambda i, j, p: (0.17 * j, 0.4 * i), 1.0, 70, True)
            for s in (-1, 1) if b.lod == 0 else ():
                q = turned_to(a + 0.24 * s, 0, INNER - 0.35)
                stick(b, [(x, top - 1.5, z), (mix(x, q[0], 0.4), top - 0.7, mix(z, q[1], 0.4)), (q[0], under(INNER - 0.35, -0.3), q[1])], 0.13, n=5, key=f"brace{k}{s}", taper=0.8)
    if b.lod < 2:
        for r, w in ((RING, 0.24), (INNER, 0.28)):
            m = b.pick(28, 14, 8)
            ring = circle(r, under(r, -0.24), m)
            b.sweep(ring + ring[:2], [(w / 2 * math.cos(TAU * j / b.pick(6, 4, 3)), w / 2 * math.sin(TAU * j / b.pick(6, 4, 3))) for j in range(b.pick(6, 4, 3))], "post", (0, 1, 0), True, (False, False), 0.95, 60, key=f"beam{r}")
        # The rail: a handhold and a low screen of plaited strips, open at the stair.
        for k in range(1, OUTER):
            a0, a1 = TAU * (k - 0.5) / OUTER + 0.03, TAU * (k + 0.5) / OUTER - 0.03
            m = b.pick(3, 2, 1)
            pole(b, (*turned_to(a0, 0, RING)[:1], BASE + 0.92, turned_to(a0, 0, RING)[1]), (*turned_to(a1, 0, RING)[:1], BASE + 0.92, turned_to(a1, 0, RING)[1]), 0.06, key=f"hand{k}", n=b.pick(6, 4, 3), segs=1)
            p, q = turned_to(a0, 0, RING), turned_to(a1, 0, RING)
            quad = [(p[0], BASE + 0.14, p[1]), (q[0], BASE + 0.14, q[1]), (q[0], BASE + 0.8, q[1]), (p[0], BASE + 0.8, p[1])]
            uv = lambda v: (math.hypot(v[0] - p[0], v[2] - p[1]), v[1])
            b.poly(quad, "canvas", uv, 0.86)
            b.poly(quad[::-1], "canvas", uv, 0.7)
            for h in (0.12, 0.8):
                stick(b, [(p[0], BASE + h, p[1]), (q[0], BASE + h, q[1])], 0.06, 0.05, key=f"lath{k}{h}")


def mats(b):
    """Mats at the eave between the posts: most rolled up, two let down against the weather."""
    if b.lod == 2:
        return
    for k in range(1, OUTER):
        a0, a1 = TAU * (k - 0.5) / OUTER + 0.05, TAU * (k + 0.5) / OUTER - 0.05
        r = RING + 0.3
        top = under(r, -0.2) - 0.1
        p, q = turned_to(a0, 0, r), turned_to(a1, 0, r)
        drop = {3: 1.55, 4: 1.15, 9: 1.7}.get(k, 0.35)
        y = top - drop
        uv = lambda v: (math.hypot(v[0] - p[0], v[2] - p[1]), v[1])
        quad = [(p[0], y, p[1]), (q[0], y, q[1]), (q[0], top, q[1]), (p[0], top, p[1])]
        b.poly(quad, "canvas", uv, 1.0)
        b.poly(quad[::-1], "canvas", uv, 0.75)
        pole(b, (p[0], y, p[1]), (q[0], y, q[1]), 0.05 if drop > 1 else 0.12, "canvas", n=b.pick(7, 4, 3), segs=1, tone=1.05, key=f"roll{k}")


def thatch(b):
    """One roof from the eave to the crown, in courses of leaves, each ragged over the next."""
    n = b.pick(40, 20, 10)
    turns = [TAU * j / n for j in range(n)]
    c = courses(slope, b.pick(11, 4, 2), 0.3, 0.08 if b.lod == 0 else 0.0)
    shag = lambda i, a: 0.11 * b.noise("shag", a * 7, i, cell=0.35) if b.lod == 0 and 0 < i else 0
    rows = [round_(q, y, turns) if b.lod else [((q + shag(i, a)) * math.sin(a), y - 0.9 * abs(shag(i, a)), (q + shag(i, a)) * math.cos(a)) for a in turns] for i, ((q, y), _) in enumerate(c)]
    up = [0.0]
    for (p, _), (q, _) in zip(c, c[1:]):
        up.append(up[-1] + math.dist(p, q))
    tone = [t for _, t in c]
    shade = {}
    for i, row in enumerate(rows):
        for p in row:
            shade[tuple(round(v, 3) for v in p)] = tone[i]
    b.grid(rows, "thatch", lambda i, j, p: (TAU * 6 * j / n, up[i]), lambda x, y, z: shade.get((round(x, 3), round(y, 3), round(z, 3)), 1.0) * (1 + (0.11 * b.noise("streak", x, z, 0.3 * y, cell=0.3) if b.lod == 0 else 0)), 60, True)
    # Its fringe at the eave, and its back with the rafters.
    q, y = slope(0.0, 0.0)
    if b.lod < 2:
        m = b.pick(84, 20, 10)
        r = b.rng("fringe")
        hang = [(r.uniform(0.12, 0.42) if b.lod == 0 else 0.25) * (1 if j % 2 else 0.5) for j in range(m)]
        low = [((q - 0.05) * math.sin(TAU * j / m), y - h, (q - 0.05) * math.cos(TAU * j / m)) for j, h in enumerate(hang)]
        high = [((q + 0.12) * math.sin(TAU * j / m), y + 0.22, (q + 0.12) * math.cos(TAU * j / m)) for j in range(m)]
        b.grid([low, high], "thatch", lambda i, j, p: (0.6 * j, 0.5 * i), 0.92, 60, True)
        b.grid([low, high], "thatch", lambda i, j, p: (0.6 * j, 0.5 * i), 0.6, 60, True, flip=True)
    b.grid([round_(*slope(t, -0.03), turns) for t in b.pick((0.0, 0.3, 0.6, 1.0), (0.0, 0.5, 1.0), (0.0, 1.0))], "thatch", None, lambda x, h, z: mix(0.62, 0.5, (h - 4) / 6), 60, True, flip=True)
    # Rafters, which come out at the rim, bend away and make its crown.
    k_ = b.pick(16, 8, 8)
    for k in range(k_):
        a = TAU * (k + 0.5) / k_
        path = [slope(t, -0.13) for t in b.pick((0.02, 0.35, 0.7, 1.0), (0.02, 0.5, 1.0), (1.0,))]
        horn = [(RIM[0] - 0.02, RIM[1] + 0.55), (RIM[0] + 0.28, RIM[1] + 1.1), (RIM[0] + 0.95, RIM[1] + 1.5), (RIM[0] + 1.5, RIM[1] + 1.55)]
        pts = path + (horn if b.lod == 0 else horn[::3])
        stick(b, [(r * math.sin(a), y, r * math.cos(a)) for r, y in pts], 0.2, n=b.pick(6, 4, 3), key=f"raft{k}", taper=0.6, up=(math.cos(a), 0, -math.sin(a)), tone=0.95)
        if b.lod == 0:
            r, y = horn[1]
            tie(b, ((r - 0.1) * math.sin(a), y - 0.2, (r - 0.1) * math.cos(a)), 0.1, slot="cloth", tone=1.0, wide=0.3)
    # The rim: leaves folded over a hoop and bound.
    r, y = RIM
    roll = [(r + 0.5, y - 0.2), (r + 0.5, y + 0.14), (r + 0.2, y + 0.4), (r - 0.1, y + 0.3), (r - 0.2, y - 0.1)]
    b.grid([round_(q, h, turns) for q, h in roll[:: b.pick(1, 2, 2)]], "ridge", lambda i, j, p: (TAU * r * j / n, 0.3 * i), lambda x, h, z: 1.0 + (0.1 * b.noise("roll", x, h, z, cell=0.3) if b.lod == 0 else 0), 60, True)
    for h, t in ((1.15, 0.2), (1.5, 0.3), (0.0, 0.62)) if b.lod < 2 else ():
        # Two hoops that hold the rafters apart: one in the crown, one under the thatch.
        q, yy = (RIM[0] + 0.06, RIM[1] + 0.8) if h == 1.15 else (RIM[0] + 0.93, RIM[1] + 1.44) if h else slope(t, -0.3)
        m = b.pick(20, 10, 6)
        ring = circle(q, yy, m)
        b.sweep(ring + ring[:2], [(0.07 * math.cos(TAU * j / 5), 0.07 * math.sin(TAU * j / 5)) for j in range(b.pick(5, 3, 3))][:: 1], "post", (0, 1, 0), True, (False, False), 1.0, 60, key=f"hoop{t}")


def bowls(b):
    """Bowls of water on low stands, one before each inner post."""
    for k in range(8) if b.lod < 2 else ():
        a = TAU * (k + 0.5) / 8
        x, z = turned_to(a, 0, INNER + 0.62)
        with b.at((x, BASE, z), ry=a):
            for s in (-1, 0, 1) if b.lod == 0 else ():
                c = TAU * s / 3
                stick(b, [(0.26 * math.sin(c), 0, 0.26 * math.cos(c)), (0.16 * math.sin(c), 0.42, 0.16 * math.cos(c))], 0.07, n=4, key=f"stand{k}{s}")
            b.lathe([(0.1, 0.36), (0.26, 0.42), (0.38, 0.56), (0.4, 0.66), (0.35, 0.66), (0.3, 0.58)], b.pick(12, 7, 4), "earth", tone=1.15)
            # Clear water: the clay shows through it, darker and a little gray.
            b.poly(circle(0.345, 0.615, b.pick(12, 7, 4)), "stone", None, 0.95)


def open_roofs():
    """Its roof as slabs: fourteen sides, each in steps toward the rim."""
    out = []
    for k in range(OUTER):
        def side(s, t, k=k):
            q, y = slope(t, 0.3)
            x, z = turned_to(TAU * k / OUTER, s * q * math.tan(TAU / OUTER / 2), q)
            return x, y, z
        out += [roof(side, (-1, 1), t) for t in pairs(0, 1, 6)]
    return out


def open_outside():
    """What a body meets on the way up: the stair in steps, and its rails."""
    z0, run, rise = DECK + 0.06, 0.34, BASE / STEPS
    out = [solid((0, rise * (k + 1) / 2 - 0.6, z0 + run * (STEPS - 1 - k)), (STAIR, rise * (k + 1) / 2 + 0.6, run / 2 + 0.05), "step") for k in range(STEPS)]
    return out + [solid((s * (STAIR + 0.08), 1.0, z0 + run * (STEPS - 1)), (0.1, 1.2, 0.1)) for s in (-1, 1)]


def open_room():
    """The floor as strips, the rail in straight pieces, the posts, the bowls and the beds."""
    side = TAU / OUTER
    face = DECK * math.tan(side / 2)
    out = [solid((0, BASE - 0.2, 0), (face, 0.2, DECK), "floor", turn=side * k) for k in range(OUTER // 2)]
    for k in range(1, OUTER):
        x, z = turned_to(side * k, 0, RING)
        out.append(solid((x, BASE + 0.5, z), (RING * math.tan(side / 2), 0.5, 0.08), turn=side * k))
    for r, m, w in ((RING, OUTER, 0.19), (INNER, 8, 0.25)):
        for k in range(m):
            x, z = turned_to(TAU * (k + 0.5) / m, 0, r)
            out.append(solid((x, BASE + 1.6, z), (w, 1.6, w), turn=TAU * (k + 0.5) / m))
    for k in range(8):
        x, z = turned_to(TAU * (k + 0.5) / 8, 0, INNER + 0.62)
        out.append(solid((x, BASE + 0.33, z), (0.36, 0.33, 0.36)))
    for a in SICK:
        x, z = turned_to(a, 0, RING - 1.3)
        out.append(solid((x, BASE + 0.3, z), (1.04, 0.3, 0.52), turn=a))
    return out


@part("temple-open", "prop", (18.0, 15.2, 22.0), (12600, 3600, 480), ground=0.0, pose="ground",
      anchors={"door": (0, BASE, DECK), **{f"lamp-{k}": (x, BASE + 1.75, z + 0.2) for k, s in enumerate((-1, 1)) for x, z in (turned_to(s * GAP, 0, RING),)}},
      opening=(2 * STAIR, 3.4), solids=open_outside(), roofs=open_roofs())
@fitted
def temple_open(b):
    """A round floor on posts, open on all sides, under a thatch that is open at its top."""
    floor(b)
    stair(b)
    posts(b)
    mats(b)
    bowls(b)
    thatch(b)


@part("temple-open-room", "prop", (13.0, 1.4, 13.0), (1800, 1250, 200), ground=0.0, pose="ground",
      anchors={"sign": (0, BASE, 0), "healer-0": (0, BASE, -5.6), "healer-0-to": (0, BASE, -3.6), "healer-1": (-1.75, BASE, 5.6), "healer-1-to": (0.5, BASE, 5.6),
               **{f"lamp-{k}": (x, BASE + 2.7, z) for k, a in enumerate((45, 90, 135, 225, 270, 315)) for x, z in (turned_to(math.radians(a), 0, 5.3),)}},
      solids=open_room())
@fitted
def temple_open_room(b):
    """What stands on its floor: the kerb round the middle, beds along the rail, mats to sit on."""
    floor_ring(b, SIGN, BASE)
    b.poly(circle(SIGN, BASE + 0.03, b.pick(16, 10, 6)), "earth", None, 0.85)
    for j, a in enumerate(SICK):
        x, z = turned_to(a, 0, RING - 1.3)
        bed(b, (x, BASE, z), a + math.pi / 2, f"bed{j}")
    for k in range(6) if b.lod < 2 else ():
        a = TAU * (k + 0.5) / 6
        x, z = turned_to(a + 0.1, 0, SIGN + 1.25)
        with b.at((x, BASE + 0.02, z), ry=a):
            b.box((0, 0, 0), (1.0, 0.035, 0.66), "canvas", 0.95 + 0.1 * (k % 2), drop=("-y",))
