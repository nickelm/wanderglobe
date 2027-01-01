"""The Celtic temple (P-077, WP-2.280): a round house under thatch whose posts are six living trees.
They lean in as they rise, go out by the open roof and leaf in a ring round the sky. It follows no
place of worship on Earth: no altar, no image, no letter, no knot; the one ornament is the band that
winds up a post, as on everything these villages build.

As each temple it is two parts in one frame, the house and its room (see `temples.py`)."""

import math

from ..lib import Builder, basket_arch, mix, part, roof, solid, span
from .greens import fitted, ivy_wall, turned, winding
from .guardians import limb, tuft
from .props_common import circle, hewn, stick
from .temples import DEEP, SIGN, TAU, bed, courses, dark, floor_ring, pairs, sheet, turned_to

OUT, IN = 8.0, 7.6  # the wall's two faces, from the middle
BASE = 0.4  # the floor
EAVE, RIM = (9.15, 3.5), (3.05, 9.5)  # how far out and how high the roof begins and ends
DOOR = (1.3, 3.3)  # half its width, and the height of its head
STOOP = 2.6  # how deep the stone before the door is
HOOD = (2.55, 3.2, 5.85)  # the brow over the door: half its width, where it bends, its top
TREES = [TAU * (k + 0.5) / 6 for k in range(6)]
STAND = 3.5  # how far from the middle a tree stands
SICK = [s * math.radians(a) for s in (-1, 1) for a in (49, 71, 109, 131)]  # where a bed stands
LIGHTS = [s * math.radians(a) for s in (-1, 1) for a in (37, 60, 90, 120, 149)]  # where a window is
GAP = math.asin((DOOR[0] + 0.12) / OUT)


def slope(t, h=0.0):
    """The roof from its eave (t 0) to the rim (1), h over its line: how far out, and how high."""
    return mix(EAVE[0], RIM[0], t) + 0.55 * h * (t < 1), EAVE[1] + (RIM[1] - EAVE[1]) * t ** 1.24 + 0.85 * h


def reach(y):
    """How far out the roof's line is at a height."""
    return slope(min(1, max(0, (y - EAVE[1]) / (RIM[1] - EAVE[1]))) ** (1 / 1.24))[0]


def round_(r, y, angles):
    return [(r * math.sin(a), y, r * math.cos(a)) for a in angles]


def trunk(k):
    """A tree's line from its foot to where it parts, over the roof."""
    a = TREES[k]
    sway = 0.16 * (1 if k % 2 else -1)
    spots = ((STAND + 0.1, BASE - 0.25, 0), (STAND, BASE + 1.0, 0.3 * sway), (STAND - 0.1, 3.2, -0.6 * sway), (STAND - 0.3, 5.6, 0.9 * sway), (2.72, 7.9, 0.5 * sway), (2.5, 9.5, 0), (2.75, 10.7, -0.4 * sway))
    return [(r * math.sin(a + q), y, r * math.cos(a + q)) for r, y, q in spots]


THICK = (0.46, 0.33, 0.28, 0.27, 0.25, 0.25, 0.24)


def wall(b, room):
    """The round wall, whole but for the door; field stones below and daub above, or its back."""
    m = b.pick(30, 16, 8)
    angles = span(GAP, TAU - GAP, m)
    r = IN if room else OUT
    wob = lambda key, a, y: (0.045 * b.noise(key, a * r, y, cell=0.55) if b.lod == 0 and not room else 0) * (0 if a in (angles[0], angles[-1]) else 1)
    lines = lambda rows: [[((q + wob("wall", a, y)) * math.sin(a), y, (q + wob("wall", a, y)) * math.cos(a)) for a in angles] for q, y in rows]
    along = lambda i, j, p: (angles[j] * r, p[1] + 3)
    head = 4.7 if room else EAVE[1] + 0.9  # both go on up into the thatch
    if room:
        foot = [(r, BASE - 0.02), (r, BASE + 0.45), (r, 1.45)] if b.lod < 2 else [(r, BASE - 0.02), (r, 1.45)]
        sheet(b, lines(foot), "stone", 0.9, 40, flip=True, along=along)
        sheet(b, lines([(r + 0.06, 1.45), (r + 0.04, 2.7), (r, head)]), "plaster", lambda x, y, z: 0.86 + 0.05 * b.noise("daub", x, y, z, cell=0.9), 40, flip=True, along=along)
    else:
        sheet(b, lines([(r + 0.34, DEEP), (r + 0.2, -0.2), (r + 0.1, 0.8), (r + 0.04, 1.5)][:: b.pick(1, 1, 3)]), "stone", 0.97, 30, along=along)
        if b.lod < 2:
            sheet(b, lines([(r + 0.04, 1.5), (r - 0.1, 1.58)]), "stone", 1.08, 30)
        sheet(b, lines([(r - 0.1, 1.5), (r - 0.1, 2.7), (r - 0.1, head)][:: b.pick(1, 2, 2)]), "plaster", lambda x, y, z: 1.0 + (0.05 * b.noise("daub", x, y, z, cell=0.9) if b.lod == 0 else 0), 40, along=along)
    # Over the door and beside its bend.
    half, high = DOOR
    q = r if room else r - 0.02
    arch = basket_arch(half, high - 1.15, high, b.pick(10, 6, 2))
    edge = q * math.sin(GAP)
    lie = lambda x, y: (x, y, math.sqrt(q * q - x * x))
    daub = lambda i, j, p: (p[0] + 2, p[1] + 3)
    if not room or b.lod < 2:
        for s in (-1, 1):
            xs = (half, edge)[::s]
            sheet(b, [[lie(s * x, y) for x in xs] for y in (BASE - 0.1, high - 1.15)], "plaster", 0.9, 30, along=daub, flip=room)
        b.grid([[lie(*p) for p in arch], [lie(mix(-edge, edge, i / (len(arch) - 1)), head) for i in range(len(arch))]], "plaster", daub, 0.86 if room else 0.98, 30, flip=room)
        for s, p in ((-1, arch[0]), (1, arch[-1])):
            f = [lie(s * edge, p[1]), lie(*p), lie(s * edge, head)]
            b.poly(f if (s < 0) != room else f[::-1], "plaster", lambda p: (p[0] + 2, p[1] + 3), 0.9)
    # Low wide windows, the same from both sides: lit panes, as in every room since D-1534.
    for k, a in enumerate(LIGHTS):
        w, y0, y1 = 0.62, 1.85, 2.85
        with b.at(ry=a + (math.pi if room else 0)):
            z = -(IN - 0.03) if room else OUT + 0.0
            pts = [(-w, y0), (w, y0)] + basket_arch(w, y1 - 0.42, y1, b.pick(6, 3, 1))[::-1]
            b.poly([(x, y, z) for x, y in pts], "pane", lambda p: (p[0], p[1]), 1.1)
            if b.lod < 2:
                stick(b, [(x, y, z + 0.03) for x, y in [(-w - 0.05, y0 - 0.06)] + basket_arch(w + 0.06, y1 - 0.42, y1 + 0.07, b.pick(6, 3, 1)) + [(w + 0.05, y0 - 0.06)]], 0.17, 0.2, key=f"wf{k}{room}", up=(0, 0, 1))
                b.box((0, y0 - 0.1, z + 0.05), (1.6, 0.15, 0.3), "post", 1.05)


def porch(b):
    """Two stems that grew into an arch round the door, and a brow of thatch on two carved posts."""
    half, high = DOOR
    z = OUT
    for s in (-1, 1) if b.lod < 2 else ():
        limb(b, [(s * (half + 0.42), BASE - 0.5, z + 0.3), (s * (half + 0.2), BASE + 0.7, z + 0.16), (s * (half + 0.16), 2.0, z + 0.12), (s * (half - 0.12), 2.85, z + 0.12), (s * 0.55, high + 0.18, z + 0.12), (-s * 0.25, high + 0.34, z + 0.15)],
             [0.34, 0.25, 0.22, 0.21, 0.18, 0.1], f"jamb{s}", 4, k=b.pick(3, 1, 1), ridge=0.14)
    w, y0, y1 = HOOD
    front, back = z + STOOP + 0.2, reach(y1) - 0.4
    n = b.pick(16, 8, 4)
    arch = lambda d: basket_arch(w + d, y0, y1 + d, n)
    foot = lambda pts, d: [(pts[0][0] - 0.05, pts[0][1] - 0.3 + d)] + pts + [(pts[-1][0] + 0.05, pts[-1][1] - 0.3 + d)]
    top, low = foot(arch(0.0), 0), foot(arch(-0.34), 0.05)
    zs = span(front, back, b.pick(6, 3, 1))
    shag = lambda i, x, y: 0.04 * b.noise("brow", x, y, i, cell=0.5) if b.lod == 0 else 0
    rows = [[(x, y + shag(i, x, y), q - (0.1 * (y1 - y) if i == 0 else 0)) for x, y in top] for i, q in enumerate(zs)]
    straw = lambda i, j, p: (p[2] * 0.9 + 4, 0.34 * j)
    sheet(b, rows, "thatch", lambda x, y, q: mix(0.86, 1.06, (y - 2.6) / 3.1) * (1 + (0.09 * b.noise("bs", q, x, cell=0.3) if b.lod == 0 else 0)), 60, along=straw)
    sheet(b, [[(x, y, rows[0][j][2]) for j, (x, y) in enumerate(low)], rows[0]], "ridge", 0.95, 30)
    if b.lod < 2:
        sheet(b, [[(x, y, q - (0.1 * (y1 - y) if i == 0 else 0)) for x, y in low] for i, q in enumerate((front, z - 0.6))], "thatch", 0.58, 60, flip=True, along=straw)
        # A roll of straw along its top.
        stick(b, [(0, y1 + 0.1, q) for q in span(front - 0.05, back, b.pick(4, 2, 1))], 0.5, 0.3, slot="ridge", n=b.pick(7, 5, 3), key="browroll", tone=1.0)
    for s in (-1, 1):
        x, q = s * 2.05, z + STOOP - 0.35
        rad = lambda y: mix(0.19, 0.15, min(1, max(0, (y - BASE - 0.34) / (2.61 - BASE)))) * math.cos(math.pi / 8)
        turned(b, b.pick([(0.27, BASE - 0.05), (0.25, BASE + 0.2), (0.19, BASE + 0.34), (0.15, 2.95), (0.22, 3.1), (0.15, 3.3), (0.15, 3.8)], [(0.24, BASE - 0.05), (0.16, 3.8)], [(0.22, BASE - 0.05), (0.16, 3.8)]), b.pick(8, 5, 3), (x, 0, q), key=f"pp{s}")
        with b.at((x, 0, q)):
            # It lies on the post's flats, a little sunk.
            winding(b, rad, BASE + 0.45, 2.85, 1.7 * s, 0.13, 0.05, slot="board", key=f"pw{s}")
        if b.lod < 2:
            stick(b, [(x, 3.6, q + 0.1), (x, 3.6, z - 0.3)], 0.2, key=f"pl{s}")
    if b.lod < 2:
        stick(b, [(-2.05, 3.7, z + STOOP - 0.35), (0, 4.0, z + STOOP - 0.35), (2.05, 3.7, z + STOOP - 0.35)], 0.22, 0.24, key="ptie")
    # The stoop, level with the floor: one broad worn stone with a round front.
    k = b.pick(12, 6, 3)
    edge = lambda d, y: [(2.5 * math.sin(a) * (1 + d), y, z + (STOOP - 0.9) + (0.9 + d) * math.cos(a)) for a in span(-math.pi / 2, math.pi / 2, k)]
    plan = lambda d, y: [(-2.5 * (1 + d), y, z - 0.2)] + edge(d, y) + [(2.5 * (1 + d), y, z - 0.2)]
    sheet(b, [plan(0.05, DEEP), plan(0.02, BASE - 0.1), plan(0.0, BASE)], "stone", 0.96, 35)
    b.poly(plan(0.0, BASE), "stone", lambda p: (p[0] + 9, p[2] + 9), 1.05, center=(0, BASE, z + 0.8))


def leaves(b, k):
    """A tree over the roof: it parts into boughs that lean away from the sky, each with its leaves."""
    a = TREES[k]
    fork = trunk(k)[-1]
    r = b.rng(f"crown{k}")
    spots = [(-0.5, 4.9, 11.3, 1.15), (0.42, 5.1, 11.5, 1.2), (-0.12, 5.9, 12.2, 1.35), (-0.4, 4.2, 12.9, 1.3), (0.3, 4.3, 13.2, 1.35), (0.0, 5.0, 13.8, 1.2), (0.52, 4.1, 12.2, 1.15), (-0.02, 4.3, 11.9, 1.3)]
    for i, (q, far, y, size) in enumerate(spots[: b.pick(8, 6, 3)]):
        c = a + q + r.uniform(-0.06, 0.06)
        at = (far * math.sin(c), y + r.uniform(-0.2, 0.2) + 0.25 * (k % 2), far * math.cos(c))
        if b.lod == 0 and i < 6 or b.lod == 1 and i < 2:
            limb(b, [tuple(0.9 * f + 0.1 * p for f, p in zip(trunk(k)[-2], fork)), fork, tuple(mix(f, p, 0.55) + (0.3 if j == 1 else 0) for j, (f, p) in enumerate(zip(fork, at))), at], [0.2, 0.19, 0.12, 0.05], f"bough{k}{i}", n=3, k=1, ridge=0.08, cap=False)
        tuft(b, at, size * b.pick(1, 1.12, 1.5), f"tuft{k}{i}", mix(0.82, 1.08, (y - 11) / 2.7), 0.8)


def sparks():
    """Where small lights hang in the leaves: two corners of every clump, a hand's breadth off it."""
    b = Builder("temple-grove", 0, (1, 1, 1))
    out = []
    for k in range(6):
        leaves(b, k)
    for i, clump in enumerate(q for q in b.islands if q.slot == "leaf"):
        mid = clump.verts.mean(axis=0)
        low, high = clump.verts[:, 1].min(), clump.verts[:, 1].max()
        side = [v for v in clump.verts if low + 0.1 < v[1] < high - 0.1]
        r = b.rng(f"spark{i}")
        for v in r.sample(side, 2):
            out.append(tuple(round(float(m + 1.1 * (c - m)), 2) for m, c in zip(mid, v)))
    return {f"spark-{k}": p for k, p in enumerate(out)}


def grove_roofs():
    """Its roof as slabs: twelve sides, each in steps toward the rim, and the brow over the door."""
    out = []
    for k in range(12):
        def side(s, t, k=k):
            q, y = slope(t, 0.34)
            x, z = turned_to(TAU * k / 12, s * q * math.tan(TAU / 24), q)
            return x, y, z
        out += [roof(side, (-1, 1), t) for t in pairs(0, 1, 6)]
    w, y0, y1 = HOOD
    for s in (-1, 1):
        for (x0, h0), (x1, h1) in (((w, y0 + 0.35), (1.6, y1 - 0.35)), ((1.6, y1 - 0.35), (0.0, y1 + 0.1))):
            out.append(roof(lambda z, t: (s * mix(x0, x1, t), mix(h0, h1, t), OUT + z), (-0.8, STOOP + 0.2), (0, 1)))
    return out


def grove_outside():
    """What a body meets before it: the stoop and the brow's posts."""
    return [solid((0, (BASE - 1.2) / 2, OUT + STOOP / 2), (2.35, (BASE + 1.2) / 2, STOOP / 2), "step")] + [solid((s * 2.05, 1.9, OUT + STOOP - 0.35), (0.22, 1.5, 0.22)) for s in (-1, 1)]


def grove_room():
    """Its wall in sixteen straight pieces, the first with the door; the floor as strips from wall
    to wall; the trees and the beds."""
    side = TAU / 16
    face = OUT * math.tan(side / 2)
    out = [solid((0, (BASE - 1.2) / 2, 0), (face, (BASE + 1.2) / 2, OUT - 0.1), "floor", turn=side * k) for k in range(8)]
    for k in range(16):
        for e, half in ((0, face),) if k else ((-(face + DOOR[0]) / 2, (face - DOOR[0]) / 2), ((face + DOOR[0]) / 2, (face - DOOR[0]) / 2)):
            x, z = turned_to(side * k, e, (OUT + IN) / 2 + 0.05)
            out.append(solid((x, 1.9, z), (half, 4.0, 0.25), turn=side * k))
    for a in TREES:
        x, z = turned_to(a, 0, STAND)
        out.append(solid((x, 2.9, z), (0.3, 2.6, 0.3), turn=a))
    for a in SICK:
        x, z = turned_to(a, 0, IN - 1.35)
        out.append(solid((x, BASE + 0.3, z), (0.52, 0.3, 1.04), turn=a))
    return out


@part("temple-grove", "prop", (19.0, 17.5, 20.5), (7200, 2700, 440), ground=0.0, pose="ground",
      anchors={"door": (0, BASE, OUT), **{f"lamp-{k}": (s * 2.05, 2.05, OUT + STOOP - 0.19) for k, s in enumerate((-1, 1))}, **sparks()}, opening=(2 * DOOR[0], DOOR[1]), solids=grove_outside(), roofs=grove_roofs())
@fitted
def temple_grove(b):
    """A round house under deep thatch, and six trees that grow out of its roof round the sky."""
    wall(b, False)
    # Posts proud of the daub, on the stone.
    for k in range(12) if b.lod < 2 else ():
        a = TAU * (k + 0.5) / 12 + (0.0 if 0 < k < 11 else 0.12 if k == 0 else -0.12)
        if min(abs(a - q % TAU) for q in LIGHTS) < 0.11:
            continue
        with b.at(ry=a):
            stick(b, [(0, 1.45, OUT - 0.04), (0, EAVE[1] + 0.35, OUT - 0.04)], 0.22, 0.2, key=f"stud{k}", up=(0, 0, 1))
    # Ivy, where the sun comes late.
    for a in (76, 166, 285) if b.lod < 2 else ():
        with b.at(ry=math.radians(a)):
            with b.at((0, 0.2, OUT + 0.02), scale=(1.1, 1.25, 1)):
                ivy_wall(b)
    n = b.pick(32, 16, 10)
    c = courses(slope, b.pick(7, 3, 2), 0.34, 0.07 if b.lod == 0 else 0.0)
    turns = [TAU * j / n for j in range(n)]
    shag = lambda i, x, z: 0.06 * b.noise("shag", x, z, i, cell=0.7) if b.lod == 0 and 0 < i else 0
    rows = [[((q + shag(i, *p)) * math.sin(a), y + 0.7 * shag(i, *p), (q + shag(i, *p)) * math.cos(a)) for a in turns for p in ((q * math.sin(a), q * math.cos(a)),)] for i, ((q, y), _) in enumerate(c)]
    up = [0.0]
    for (p, _), (q, _) in zip(c, c[1:]):
        up.append(up[-1] + math.dist(p, q))
    tone = {round(p[1], 4): t for row, (_, t) in zip(rows, c) for p in row}
    b.grid(rows, "thatch", lambda i, j, p: (TAU * 6.5 * j / n, up[i]), lambda x, y, z: tone.get(round(y, 4), 1.0) * (1 + (0.1 * b.noise("streak", x, z, 0.3 * y, cell=0.3) if b.lod == 0 else 0)), 60, True)
    b.grid([round_(*slope(t, 0.0), turns) for t in (0.0, 0.24)], "thatch", None, 0.55, 60, True, flip=True)
    # The rim: straw bound in a thick roll over a ring of bent wood.
    r, y = RIM
    roll = [(r + 0.5, y + 0.05), (r + 0.52, y + 0.36), (r + 0.2, y + 0.58), (r - 0.12, y + 0.44), (r - 0.2, y + 0.1)]
    b.grid([round_(q, h, turns) for q, h in roll[:: b.pick(1, 2, 2)]], "ridge", None, lambda x, y, z: 1.0 + (0.1 * b.noise("roll", x, y, z, cell=0.3) if b.lod == 0 else 0), 60, True)
    for k in range(12) if b.lod == 0 else ():
        with b.at(ry=TAU * k / 12):
            stick(b, [(0, h + 0.03, q) for q, h in roll], 0.1, 0.07, slot="post", key=f"bind{k}", up=(1, 0, 0))
    dark(b, circle(r + 0.1, y - 0.3, n))
    porch(b)
    half, high = DOOR
    dark(b, [(x, yy, OUT - 0.1) for x, yy in [(-half, BASE), (half, BASE)] + basket_arch(half, high - 1.15, high, b.pick(10, 6, 2))[::-1]])
    for k in range(6):
        limb(b, trunk(k)[4:], THICK[4:], f"tree{k}", 4 if b.lod < 2 else 0, n=3, k=b.pick(2, 1, 1), ridge=0.15, cap=False)
        leaves(b, k)


@part("temple-grove-room", "prop", (15.4, 9.6, 15.9), (5600, 2000, 440), ground=0.0, pose="ground",
      anchors={"sign": (0, BASE, 0), "healer-0": (0, BASE, -5.0), "healer-0-to": (0, BASE, -3.0), "healer-1": (-1.75, BASE, 5.6), "healer-1-to": (0.5, BASE, 5.6),
               **{f"lamp-{k}": (x, 4.6, z) for k, a in enumerate((60, 120, 240, 300)) for x, z in (turned_to(math.radians(a), 0, 4.9),)}},
      solids=grove_room())
@fitted
def temple_grove_room(b):
    """Its room: the trees with a bough each under the roof, beds between them along the wall."""
    wall(b, True)
    half, high = DOOR
    arch = [(-half, BASE - 0.02)] + basket_arch(half, high - 1.15, high, b.pick(10, 6, 2)) + [(half, BASE - 0.02)]
    b.grid([[(x, y, math.sqrt(IN * IN - x * x)) for x, y in arch], [(x, y, OUT + 0.05) for x, y in arch]], "plaster", lambda i, j, p: (i * 0.4, j * 0.45), 0.8, 30)
    b.poly([(x, BASE, z) for x, z in ((-half, OUT + 0.05), (half, OUT + 0.05), (half, IN - 0.3), (-half, IN - 0.3))], "stone", lambda p: (p[0] + 9, p[2] + 9), 1.0)
    # Under the thatch: its straw, rafters to the rim, and two rings of bent wood that bind them.
    n = b.pick(24, 14, 8)
    turns = [TAU * j / n for j in range(n)]
    b.grid([round_(*slope(t, -0.02), turns) for t in b.pick((0.17, 0.45, 0.75, 1.0), (0.17, 0.6, 1.0), (0.17, 1.0))], "thatch", None, lambda x, y, z: mix(0.52, 0.72, (y - 4) / 5.5), 60, True, flip=True)
    for k in range(b.pick(18, 9, 0)):
        with b.at(ry=TAU * (k + 0.5) / b.pick(18, 9, 1)):
            stick(b, [(0, slope(t, -0.14)[1], slope(t, -0.14)[0]) for t in b.pick((0.19, 0.6, 1.0), (0.19, 1.0), ())], 0.15, 0.17, key=f"rafter{k}", taper=0.8, tone=0.92)
    for t, w in ((0.5, 0.2), (0.985, 0.3)) if b.lod < 2 else ():
        q, y = slope(t, -0.3)
        m = b.pick(18, 9, 6)
        ring = circle(q, y, m)
        b.sweep(ring + ring[:2], [(-w / 2, -w / 2), (w / 2, -w / 2), (w / 2, w / 2), (-w / 2, w / 2)], "post", (0, 1, 0), True, (False, False), 1.0, 45, key=f"ring{t}")
    # The floor: flags, a kerb round what stands under the sky, and a cushion of moss at each tree.
    b.poly(circle(IN + 0.02, BASE, b.pick(30, 16, 8)), "stone", lambda p: (p[0] + 9, p[2] + 9), 1.0, center=(0, BASE, 0))
    floor_ring(b, SIGN, BASE)
    b.poly(circle(SIGN, BASE + 0.03, b.pick(16, 10, 6)), "earth", None, 0.85)
    for k, a in enumerate(TREES):
        line = trunk(k)
        limb(b, line[:6], THICK[:6], f"tree{k}", 4 if b.lod < 2 else 0, n=4, k=b.pick(2, 1, 1), ridge=0.15, twist=0.5, cap=False)
        if b.lod == 2:
            continue
        x, z = turned_to(a, 0, STAND + 0.08)
        b.lathe([(0.78, BASE + 0.005), (0.62, BASE + 0.1), (0.3, BASE + 0.17)], b.pick(9, 6, 4), "turf", (x, 0, z), lambda px, py, pz: 0.85 + 0.15 * b.noise("moss", px, pz, cell=0.4), 60)
        for j in range(b.pick(4, 0, 0)):
            c = a + TAU * (j + 0.3) / 4
            limb(b, [(x + d * math.sin(c + 0.3 * d), y, z + d * math.cos(c + 0.3 * d)) for d, y in ((0.12, BASE + 0.6), (0.36, BASE + 0.24), (0.68, BASE + 0.07), (0.95, BASE - 0.08))], [0.2, 0.14, 0.09, 0.04], f"root{k}{j}", n=4, k=1, ridge=0.08, cap=False)
        # The bough that bears the roof.
        hold = slope(0.5, -0.36)
        px, py, pz = line[3]
        for s in b.pick((-1, 1), (0,), ()):
            c = a + 0.2 * s
            limb(b, [(px * 0.98, py - 0.5, pz * 0.98), (mix(px, hold[0] * math.sin(c), 0.3), py + 0.1, mix(pz, hold[0] * math.cos(c), 0.3)), (0.9 * hold[0] * math.sin(c), hold[1] - 0.35, 0.9 * hold[0] * math.cos(c)), (hold[0] * math.sin(c), hold[1], hold[0] * math.cos(c))], [0.2, 0.15, 0.12, 0.09], f"hold{k}{s}", n=b.pick(5, 3, 3), k=b.pick(2, 1, 1), ridge=0.05, cap=False)
        # What the healers dry: a bundle of herbs on a cord from the lower ring.
        if b.lod == 0:
            for s in (-0.13, 0.13):
                q, y = slope(0.5, -0.3)
                hx, hz = q * math.sin(a + s * 2.4), q * math.cos(a + s * 2.4)
                stick(b, [(hx, y, hz), (hx, y - 0.95, hz)], 0.03, n=3, caps=(False, False), key=f"cord{k}{s}", tone=0.7)
                b.lathe([(0.02, y - 1.62), (0.19, y - 1.5), (0.13, y - 1.15), (0.03, y - 0.92)], 6, "leaf", (hx, 0, hz), 0.8 + 0.25 * b.rng(f"herb{k}{s}").random(), 70)
    for j, a in enumerate(SICK):
        x, z = turned_to(a, 0, IN - 1.35)
        bed(b, (x, BASE, z), a + math.pi, f"bed{j}")
