"""The earthen temple (P-077, WP-2.239): a round hall with walls a meter thick under one low dome
that is open to the sky, a ring of small windows under the dome, and a court with shade and a basin
before the door. It follows no place of worship on Earth: no tower, no niche, no finial, no pegs in
the walls, no script; the one ornament is a band of color that runs round the walls by hand.

As each temple it is two parts in one frame, the house and its room (see `temples.py`)."""

import math

from ..lib import basket_arch, mix, part, roof, smooth, solid, span
from .greens import fitted
from .props_common import circle, hewn, stick
from .temples import DEEP, SIGN, TAU, bed, dark, floor_ring, pairs, sheet, turned_to

BASE = 0.4  # the floor, of the hall and of the court
OUT, IN = 6.9, 5.75  # the wall's two faces, from the middle
SHOULDER = 3.75  # where the wall ends and the ring of windows begins
SPRING, RIM = (6.0, 4.75), (2.0, 7.15)  # the dome's foot and its open top: how far out, how high
DOOR = (1.3, 3.4)  # half its width, and the height of its head
COURT, FRONT, SIDE = 5.9, 13.6, 2.05  # the court: half its width, where it ends, its wall's height
SHADE = (3.55, 2.95, 7.3, 13.1)  # the arcades: the arches' line, their roof, and where they run
WAY = 1.45  # half the gap in the court's wall
LIGHTS = 14
GAP = math.asin((DOOR[0] + 0.5) / OUT)
SICK = [math.radians(a) for a in (62, 90, 118, 146, 214, 242, 270, 298)]
PIERS = [math.radians(a) for a in (64, 97, 130, 163, 197, 230, 263, 296)]


def dome(t, h=0.0):
    """The dome from its foot (t 0) to the rim (1), h over its line: how far out, and how high."""
    a = t * 0.98
    r = mix(SPRING[0], RIM[0], 1 - math.cos(a * math.pi / 2) ** 0.92) if t < 1 else RIM[0]
    y = SPRING[1] + (RIM[1] - SPRING[1]) * math.sin(a * math.pi / 2)
    return r + h * math.cos(a * math.pi / 2), y + h * math.sin(a * math.pi / 2)


def wash(b, key, cell=1.1):
    """Plaster laid on by hand: darker at its foot, in broad patches."""
    def tone(x, y, z):
        t = 0.9 + 0.12 * smooth(0, 1.6, y)
        return t * (1 + 0.07 * b.noise(key, x + 0.7 * z, y, cell=cell)) if b.lod < 2 else t
    return tone


def rough(b, key, amp=0.035, cell=0.9):
    return (lambda a, y, r: amp * b.noise(key, a * r, y, cell=cell)) if b.lod == 0 else (lambda a, y, r: 0.0)


def drum(b, prof, angles, key, slot="plaster", tone=None, flip=False, closed=False, amp=0.035):
    """A round wall by its section of (how far out, how high)."""
    w = rough(b, key, amp)
    rows = [[((r + w(a, y, r)) * math.sin(a), y, (r + w(a, y, r)) * math.cos(a)) for a in angles] for r, y in prof]
    up = [0.0]
    for p, q in zip(prof, prof[1:]):
        up.append(up[-1] + math.dist(p, q))
    b.grid(rows, slot, lambda i, j, p: ((angles[j] if j < len(angles) else TAU) * 6.3, up[i]), tone or wash(b, key), 50, closed, flip=flip)


def portal(b):
    """The door's frame: one thick piece of wall before the round one, soft at its edges, with a low
    arch through it and a painted band round the arch."""
    half, high = DOOR
    w, top = 2.35, 4.35
    z1, z0 = OUT + 0.55, 4.9
    n = b.pick(10, 6, 2)
    arch = [(-half, BASE)] + basket_arch(half, high - 1.1, high, n) + [(half, BASE)]
    m = len(arch) - 1

    def rim(k, d=0.0):
        """A point of the frame's outer edge that faces a point of the arch."""
        x, y = arch[k]
        if k in (0, m):
            return math.copysign(w - d, x), BASE - (0.0 if d else 0.0)
        t = (k - 1) / (m - 2)
        q = -1 + 2 * t
        # Up one side, over the top, down the other.
        if abs(q) > 0.55:
            return math.copysign(w - d, q), mix(top - 0.5 - d, high - 1.1, (abs(q) - 0.55) / 0.45)
        return q / 0.55 * (w - d - 0.25 * (1 - abs(q) / 0.55)), top - d - 0.35 * smooth(0.35, 0.55, abs(q))

    face = [[(*arch[k], z1 - 0.06) for k in range(m + 1)],
            [(*(mix(p, q, 0.1) for p, q in zip(arch[k], rim(k, 0.16))), z1) for k in range(m + 1)],
            [(*(mix(p, q, 0.34) for p, q in zip(arch[k], rim(k, 0.16))), z1) for k in range(m + 1)],
            [(*rim(k, 0.16), z1) for k in range(m + 1)],
            [(*rim(k), z1 - 0.16) for k in range(m + 1)],
            [(*rim(k), z0 + 0.6) for k in range(m + 1)]]
    uv = lambda i, j, p: (p[0] + (z1 - p[2]), p[1])
    skin = wash(b, "portal")
    b.grid(face[1:3], "paint", lambda i, j, p: (0.22 * j, 0.1 + 0.02 * i), 1.0, 40) if b.lod < 2 else None
    b.grid(face[:2], "plaster", uv, skin, 55)
    b.grid(face[2:] if b.lod < 2 else [face[0], face[3], face[5]], "plaster", uv, skin, 55)
    # Its foot, down into the slope.
    for s in (-1, 1):
        for z in (z1,):
            b.poly([(s * half, DEEP, z - 0.02), (s * w, DEEP, z - 0.02), (s * w, BASE + 0.01, z - 0.02), (s * half, BASE + 0.01, z - 0.02)][:: s], "plaster", None, 0.9)
    # The way through the wall, painted a little paler.
    b.grid([[(x, y, z1 - 0.06) for x, y in arch], [(x, y, IN - 0.55) for x, y in arch]], "plaster", lambda i, j, p: (p[2], j * 0.4), 0.92, 40, flip=True)
    b.poly([(half, BASE, IN - 0.8), (-half, BASE, IN - 0.8), (-half, BASE, z1), (half, BASE, z1)], "stone", lambda p: (p[0] + 9, p[2] + 9), 0.95)


def court(b):
    """Its walls, its paving, an arcade down each side with a flat roof, and the basin."""
    z0, z1 = 4.0, FRONT
    thick = 0.45
    soft = b.pick([(0.1, DEEP), (0.1, 0.0), (0.0, 1.0), (0.0, SIDE - 0.14), (-0.07, SIDE - 0.02), (-0.22, SIDE + 0.03), (-thick + 0.05, SIDE - 0.03), (-thick, SIDE - 0.16), (-thick, BASE)],
                  [(0.1, DEEP), (0.0, 1.0), (-0.05, SIDE), (-thick + 0.05, SIDE), (-thick, BASE)], [(0.05, DEEP), (0.0, SIDE), (-thick, SIDE), (-thick, BASE)])
    wob = lambda u, y: 0.05 * b.noise("crest", u, cell=0.9) * smooth(1.3, SIDE, y) if b.lod == 0 else 0
    tone = wash(b, "court")
    for s in (-1, 1):
        # Down the side, round the corner and along the front to the gap, as one line.
        r = 0.7
        line = [(COURT, z) for z in span(z0, z1 - r, b.pick(10, 4, 1))] + ([(COURT - r + r * math.cos(a), z1 - r + r * math.sin(a)) for a in span(0, math.pi / 2, b.pick(5, 3, 2))[1:]]) + [(x, z1) for x in span(COURT - r, WAY, b.pick(5, 2, 1))[1:]]
        nrm = []
        for k in range(len(line)):
            (xa, za), (xb, zb) = line[max(0, k - 1)], line[min(len(line) - 1, k + 1)]
            d = math.hypot(xb - xa, zb - za)
            nrm.append(((zb - za) / d, -(xb - xa) / d))
        run = [0.0]
        for p, q in zip(line, line[1:]):
            run.append(run[-1] + math.dist(p, q))
        rows = [[(s * (x + nx * o), y + wob(run[k], y), z + nz * o) for k, ((x, z), (nx, nz)) in enumerate(zip(line, nrm))] for o, y in soft]
        b.grid(rows, "plaster", lambda i, j, p: (run[j], 0.3 * i + p[1] * 0.4), tone, 55, flip=s > 0)
        # The gap's two piers, thicker and a little higher than the wall.
        with b.at((s * (WAY + 0.3), 0, z1 - thick / 2)):
            e = 0.42
            sq = lambda g, y: [(x * (e + g), y, z * (e + g)) for x, z in ((1, 0.55), (0.55, 1), (-0.55, 1), (-1, 0.55), (-1, -0.55), (-0.55, -1), (0.55, -1), (1, -0.55))][:: 1]
            prof = b.pick([(0.1, DEEP), (0.08, 0.2), (0.0, 1.1), (-0.02, 2.35), (-0.1, 2.55), (-0.25, 2.64)], [(0.08, DEEP), (0.0, 1.1), (-0.05, 2.5), (-0.25, 2.64)], [(0.05, DEEP), (-0.05, 2.6)])
            b.grid([sq(g, y)[::-1] for g, y in prof], "plaster", lambda i, j, p: (0.3 * j, p[1]), tone, 60, True)
            b.poly(sq(*prof[-1])[::-1], "plaster", None, 1.05)
            if b.lod < 2:
                b.grid([sq(0.012, y)[::-1] for y in (1.75, 1.98)], "paint", lambda i, j, p: (0.3 * j, 0.1 + 0.02 * i), 1.0, 60, True)
        arcade(b, s)
    # The paving: flags of the basin's stone in the middle, trodden earth under the shade.
    y = BASE
    x0 = SHADE[0] + 0.1
    b.poly([(-x0, y, z0 + 1), (-x0, y, z1 - 0.1), (x0, y, z1 - 0.1), (x0, y, z0 + 1)], "stone", lambda p: (p[0] + 9, p[2] + 9), 1.0)
    for s in (-1, 1):
        q = [(s * x0, y, z0), (s * x0, y, z1 - 0.1), (s * (COURT - 0.1), y, z1 - 0.1), (s * (COURT - 0.1), y, z0)]
        b.poly(q if s > 0 else q[::-1], "earth", lambda p: (p[0] + 9, p[2] + 9), 1.05)
    # The sill of the way in, and the basin.
    b.box((0, (BASE + DEEP) / 2, z1 + 0.25), (2 * WAY + 0.5, BASE - DEEP, 1.1), "stone", 0.98, chamfer=b.pick(0.05, 0, 0), drop=("-y", "-z"))
    basin(b, (0, BASE, 10.25))
    sails(b)


def sails(b):
    """Two cloths stretched between the arcades' roofs, for shade at noon; they hang in the middle."""
    n, k = b.pick(8, 4, 2), b.pick(4, 2, 1)
    for i, (za, zb, ya, yb) in enumerate(((7.75, 9.35, 3.34, 3.2), (11.3, 12.75, 3.2, 3.36))):
        def at(u, v):
            x = mix(-3.3, 3.3, u)
            pull = 0.22 * math.sin(math.pi * u)
            return x, mix(ya, yb, v) - 0.42 * math.sin(math.pi * u) - 0.1 * math.sin(math.pi * v), mix(za + pull, zb - pull, v)
        rows = [[at(j / n, q / k) for j in range(n + 1)] for q in range(k + 1)]
        uv = lambda q, j, p: (p[0] + 4, p[2])
        slot = "cloth" if i == 0 else "canvas"
        b.grid(rows, slot, uv, 1.05, 60, flip=True)
        b.grid([[(x, y - 0.02, z) for x, y, z in row] for row in rows], slot, uv, 0.72, 60)
        for u in (0, 1) if b.lod < 2 else ():
            for v in (0, 1):
                x, y, z = at(u, v)
                s = 1 if u else -1
                stick(b, [(x - 0.03 * s, y, z), (s * (SHADE[0] + 0.35), SHADE[1] + 0.3, z + (0.25 if v else -0.25))], 0.03, slot="canvas", n=3, key=f"rope{i}{u}{v}", tone=0.7)


def basin(b, at):
    """Eight sides of worn stone round still water, with a low seat of stone outside it."""
    with b.at(at):
        n = b.pick(16, 8, 8)
        prof = [(1.4, 0.0), (1.37, 0.26), (1.17, 0.28), (1.15, 0.52), (1.1, 0.6), (0.92, 0.6), (0.86, 0.53), (0.83, 0.3)] if b.lod < 2 else [(1.37, 0.0), (1.15, 0.58), (0.86, 0.58), (0.83, 0.3)]
        b.grid([circle(r, y, n) for r, y in prof], "stone", lambda i, j, p: (TAU * 1.2 * j / n, 0.3 * i), 1.02, 30, True)
        b.poly(circle(0.86, 0.46, n), "stone", None, 0.72)


def arcade(b, s):
    """Three low arches of earth on one side of the court, and the flat roof from them to the wall."""
    x, top, z0, z1 = SHADE
    bays = 3
    w = (z1 - z0) / bays
    half, spring, crown = w / 2 - 0.28, 1.75, 2.45
    n = b.pick(8, 5, 2)
    for face, flip in ((x - 0.17, s > 0), (x + 0.17, s < 0)):
        for k in range(bays):
            mid = z0 + w * (k + 0.5)
            arch = basket_arch(half, spring, crown, n)
            low = [(s * face, y, mid + u) for u, y in arch]
            high = [(s * face, top, mid + mix(-w / 2, w / 2, i / n)) for i in range(n + 1)]
            b.grid([low, high], "plaster", lambda i, j, p: (p[2], p[1]), lambda X, Y, Z: 0.96, 40, flip=not flip)
            for e in (-1, 1):
                q = [(s * face, BASE, mid + e * half), (s * face, BASE, mid + e * w / 2), (s * face, top, mid + e * w / 2), (s * face, spring, mid + e * half)]
                b.poly(q if (e > 0) == flip else q[::-1], "plaster", lambda p: (p[2], p[1]), lambda X, Y, Z: 0.88 + 0.08 * smooth(BASE, 1.6, Y))
    for k in range(bays):
        mid = z0 + w * (k + 0.5)
        line = [(-half, BASE)] + basket_arch(half, spring, crown, n) + [(half, BASE)]
        b.grid([[(s * (x + o), y, mid + u) for u, y in line] for o in (-0.17, 0.17)], "plaster", lambda i, j, p: (0.34 * i, 0.3 * j), 0.86, 40, flip=s < 0)
    # The arches' two ends, the roof of earth on poles, its soft edge.
    for z, e in ((z0, -1), (z1, 1)):
        q = [(s * (x - 0.17), BASE, z), (s * (x + 0.17), BASE, z), (s * (x + 0.17), top, z), (s * (x - 0.17), top, z)]
        b.poly(q if (s > 0) == (e > 0) else q[::-1], "plaster", None, 0.92)
    a, c = x - 0.3, COURT - 0.02
    edge = b.pick([(a + 0.06, top - 0.02), (a, top + 0.1), (a + 0.05, top + 0.24), (a + 0.16, top + 0.27), (a + 0.3, top + 0.2), (c, top + 0.16), (c, SIDE - 0.1)], [(a, top), (a + 0.08, top + 0.26), (c, top + 0.16), (c, SIDE - 0.1)], [(a, top), (a, top + 0.26), (c, top + 0.16), (c, SIDE - 0.1)])
    zs = span(z0 - 0.12, z1 + 0.12, b.pick(8, 3, 1))
    wav = lambda q, y: 0.03 * b.noise("lip", q, s, cell=0.8) if b.lod == 0 and y > top else 0
    b.grid([[(s * u, y + wav(q, y), q) for q in zs] for u, y in edge], "plaster", lambda i, j, p: (p[2], 0.3 * i), 1.02, 55, flip=s > 0)
    for q, e in ((zs[0], -1), (zs[-1], 1)):
        pts = [(s * u, y, q) for u, y in edge[:-1]] + [(s * c, top - 0.02, q)]
        b.poly(pts if (s > 0) == (e > 0) else pts[::-1], "plaster", lambda p: (p[0], p[1]), 0.95, 30)
        # Its end is a wall, from the court's own up to the roof.
        for o in (0.0, -0.24 * e):
            w_ = [(s * (x + 0.1), BASE, q - 0.1 * e + o), (s * c, BASE, q - 0.1 * e + o), (s * c, top + 0.02, q - 0.1 * e + o), (s * (x + 0.1), top + 0.02, q - 0.1 * e + o)]
            b.poly(w_ if ((s > 0) == (e > 0)) == (o == 0) else w_[::-1], "plaster", lambda p: (p[0], p[1]), 0.96, 30)
    under = [(s * a, top, zs[0]), (s * c, top, zs[0]), (s * c, top, zs[-1]), (s * a, top, zs[-1])]
    b.poly(under if s > 0 else under[::-1], "board", None, 0.5)
    for k in range(b.pick(13, 7, 0)):
        z = mix(z0 + 0.15, z1 - 0.15, k / b.pick(12, 6, 1))
        stick(b, [(s * (a - 0.34 - 0.08 * b.rng(f"pole{k}{s}").random()), top - 0.08, z), (s * c, top - 0.08, z)], 0.13, n=b.pick(6, 4, 3), key=f"pole{k}{s}", tone=0.95)
    # A bench of earth along the wall, and mats on it.
    b.box((s * (COURT - 0.45 - 0.28), BASE + 0.21, (z0 + z1) / 2), (0.56, 0.42, z1 - z0 - 0.5), "plaster", 0.95, chamfer=b.pick(0.06, 0, 0), drop=("-y",))
    for k in range(3) if b.lod < 2 else ():
        b.box((s * (COURT - 0.74), BASE + 0.44, mix(z0, z1, (k + 0.5) / 3)), (0.5, 0.05, 1.3), "canvas" if k != 1 else "cloth", 1.0)


def court_roofs():
    """Its roofs as slabs: the dome in twelve sides, and the flat ones over the arcades."""
    out = []
    for k in range(12):
        def side(s, t, k=k):
            q, y = dome(t, 0.3)
            x, z = turned_to(TAU * k / 12, s * q * math.tan(TAU / 24), q)
            return x, y, z
        out += [roof(side, (-1, 1), t) for t in pairs(0, 0.94, 5)]
    x, top, z0, z1 = SHADE
    for s in (-1, 1):
        out.append(roof(lambda z, t: (s * mix(COURT, x - 0.3, t), top + 0.16 + 0.08 * t, z), (z0, z1), (0, 1)))
    return out


def court_outside():
    """What a body meets in the court: its floor and walls, the arcades' piers, benches, the basin."""
    mid, half = (4.0 + FRONT) / 2, (FRONT - 4.0) / 2
    out = [solid((0, (BASE - 1.2) / 2, mid + 0.4), (COURT - 0.05, (BASE + 1.2) / 2, half + 0.4), "step")]
    x, top, z0, z1 = SHADE
    w = (z1 - z0) / 3
    for s in (-1, 1):
        out.append(solid((s * (COURT - 0.22), 0.9, mid), (0.24, 1.2, half)))
        out.append(solid((s * (COURT + WAY) / 2, 0.9, FRONT - 0.22), ((COURT - WAY) / 2, 1.2, 0.26)))
        out += [solid((s * x, 1.6, z0 + w * k), (0.19, 1.3, 0.3)) for k in range(4)]
        out.append(solid((s * (COURT - 0.73), BASE + 0.22, (z0 + z1) / 2), (0.29, 0.22, (z1 - z0) / 2 - 0.25)))
    for r, top in ((1.38, 0.27), (1.16, 0.6)):
        # Eight sides: four bars through the middle.
        out += [solid((0, BASE + top / 2, 10.25), (r * math.cos(TAU / 16), top / 2, r * math.sin(TAU / 16)), turn=TAU * k / 8) for k in range(4)]
    return out


def court_hall():
    """The round wall in sixteen straight pieces, the first with the door; the floor; the beds."""
    side = TAU / 16
    face = OUT * math.tan(side / 2)
    out = [solid((0, (BASE - 1.2) / 2, 0), (face, (BASE + 1.2) / 2, OUT - 0.1), "floor", turn=side * k) for k in range(8)]
    for k in range(16):
        for e, half in ((0, face),) if k else ((-(face + 0.9 + DOOR[0]) / 2, (face + 0.9 - DOOR[0]) / 2), ((face + 0.9 + DOOR[0]) / 2, (face + 0.9 - DOOR[0]) / 2)):
            x, z = turned_to(side * k, e, (OUT + IN) / 2 + 0.05)
            out.append(solid((x, 2.3, z), (half, 2.6, (OUT - IN) / 2), turn=side * k))
    for a in SICK:
        x, z = turned_to(a, 0, IN - 1.35)
        out.append(solid((x, BASE + 0.3, z), (0.52, 0.3, 1.04), turn=a))
    return out


def window(b, a, r, y, flip=False):
    """A small opening under the dome: a pane in a soft splay."""
    w, h = 0.3, 0.62
    with b.at(ry=a + (math.pi if flip else 0)):
        z = -r if flip else r
        arch = basket_arch(w, h - 0.28, h, b.pick(6, 3, 1))
        pts = [(w, 0.0), *arch[::-1], (-w, 0.0)]
        b.poly([(x, y + v, z + 0.02) for x, v in pts], "pane", lambda p: (p[0], p[1]), 1.1)
        if b.lod < 2:
            hood = [(-w - 0.07, -0.04)] + basket_arch(w + 0.07, h - 0.27, h + 0.08, b.pick(6, 3, 1)) + [(w + 0.07, -0.04)]
            stick(b, [(x, y + v, z + 0.02) for x, v in hood], 0.15, 0.12, slot="plaster", key=f"hood{round(a, 3)}{flip}", up=(0, 0, 1), tone=1.06)


@part("temple-court", "prop", (13.0, 10.0, 21.4), (7600, 3000, 700), ground=0.0, pose="ground",
      anchors={"door": (0, BASE, OUT + 0.5), **{f"lamp-{k}": (s * 1.95, 2.3, OUT + 0.56) for k, s in enumerate((-1, 1))}},
      opening=(2 * DOOR[0], DOOR[1]), solids=court_outside(), roofs=court_roofs())
@fitted
def temple_court(b):
    """The round hall under its open dome, and the court before it."""
    m = b.pick(36, 18, 10)
    gap = span(GAP, TAU - GAP, m)
    drum(b, b.pick([(OUT + 0.5, DEEP), (OUT + 0.3, 0.0), (OUT + 0.14, 0.7), (OUT + 0.03, 1.7), (OUT - 0.08, SHOULDER - 0.35), (OUT - 0.14, SHOULDER - 0.1), (OUT - 0.3, SHOULDER + 0.05)],
                   [(OUT + 0.5, DEEP), (OUT + 0.14, 0.7), (OUT - 0.1, SHOULDER - 0.2), (OUT - 0.3, SHOULDER + 0.05)], [(OUT + 0.3, DEEP), (OUT - 0.1, SHOULDER)]), gap, "wall")
    # A painted band under the shoulder, its edges as a hand leaves them.
    if b.lod < 2:
        wave = lambda a, k: 0.05 * math.sin(7 * a + 2 * k) + 0.03 * b.noise("band", a * 6, k, cell=0.5)
        q = OUT - 0.02 + rough(b, "wall")(0, 0, 0)
        b.grid([[((q + 0.045) * math.sin(a), y + wave(a, k), (q + 0.045) * math.cos(a)) for a in span(GAP, TAU - GAP, b.pick(54, 18, 9))] for k, y in enumerate((2.62, 2.98))], "paint", lambda i, j, p: (0.7 * j, 0.1 + 0.02 * i), 1.0, 60)
    full = [TAU * j / m for j in range(m)]
    # The shoulder, the ring of windows, and the dome.
    drum(b, b.pick([(OUT - 0.3, SHOULDER + 0.05), (SPRING[0] + 0.16, SHOULDER + 0.16), (SPRING[0] + 0.08, SHOULDER + 0.3), (SPRING[0] + 0.04, SPRING[1] - 0.06), (SPRING[0] + 0.14, SPRING[1] + 0.02), (SPRING[0] + 0.12, SPRING[1] + 0.14), (SPRING[0] - 0.02, SPRING[1] + 0.2)],
                   [(OUT - 0.3, SHOULDER + 0.05), (SPRING[0] + 0.1, SHOULDER + 0.2), (SPRING[0] + 0.05, SPRING[1]), (SPRING[0] - 0.02, SPRING[1] + 0.2)], [(OUT - 0.1, SHOULDER), (SPRING[0], SPRING[1] + 0.2)]), full, "ring", closed=True, tone=lambda x, y, z: 1.0)
    for k in range(LIGHTS):
        window(b, TAU * (k + 0.5) / LIGHTS, SPRING[0] + 0.05, SHOULDER + 0.34)
    line = [dome(t, 0.06) for t in span(0.05, 1, b.pick(9, 4, 2))]
    r, y = line[-1]
    lip = b.pick([(r + 0.16, y + 0.02), (r + 0.17, y + 0.14), (r + 0.06, y + 0.24), (r - 0.09, y + 0.22), (r - 0.18, y + 0.1), (r - 0.18, y - 0.25)], [(r + 0.2, y + 0.2), (r - 0.05, y + 0.34), (r - 0.18, y - 0.2)], [(r, y + 0.3), (r - 0.18, y - 0.1)])
    drum(b, line[:-1] + lip, full, "dome", closed=True, amp=0.05, tone=lambda x, y, z: (0.95 + 0.09 * smooth(4.8, 6.6, y)) * (1 + (0.06 * b.noise("patch", x, y, z, cell=1.3) if b.lod < 2 else 0)))
    dark(b, circle(r - 0.1, y - 0.1, m))
    # Stones left standing out of the dome in two flights, for whoever mends it after the rains.
    for s in (-1, 1) if b.lod < 2 else ():
        for k in range(b.pick(11, 6, 0)):
            t = mix(0.04, 0.9, k / b.pick(10, 5, 1))
            q, yy = dome(t, 0.1)
            a = s * (0.95 + 0.9 * t) + (0.05 if k % 2 else -0.05)
            with b.at((q * math.sin(a), yy - 0.1, q * math.cos(a)), ry=a):
                hewn(b, (0, 0, 0), (0.5, 0.2, 0.34), "plaster", key=f"foot{s}{k}", bevel=0.05, tone=0.93)
    # Piers that lean on the wall, each worn to its own height.
    for k, a in enumerate(PIERS):
        q = b.rng(f"pier{k}")
        top = SHOULDER - 0.55 + q.uniform(-0.2, 0.15)
        w = q.uniform(0.44, 0.54)
        with b.at(ry=a):
            ys = b.pick((DEEP, 0.2, 1.2, 2.2, top - 0.2, top), (DEEP, 0.6, top - 0.2, top), (DEEP, top))
            rows = []
            for y_ in ys:
                t = max(0.0, y_ / top)
                out = OUT + mix(0.95, 0.24, t ** 0.8) - (0.16 if y_ == top else 0)
                h = mix(w * 1.25, w * 0.8, t) - (0.12 if y_ == top else 0)
                rows.append([(-h - 0.08, y_, OUT - 0.5), (-h, y_, out - 0.2), (-h * 0.6, y_, out), (h * 0.6, y_, out), (h, y_, out - 0.2), (h + 0.08, y_, OUT - 0.5)])
            b.grid(rows, "plaster", lambda i, j, p: (0.35 * j, p[1]), wash(b, f"pier{k}"), 62)
            b.poly(rows[-1], "plaster", lambda p: (p[0], p[2]), 1.04, 62)
    portal(b)
    half, high = DOOR
    dark(b, [(x, v, IN + 0.2) for x, v in [(-half, BASE), (half, BASE)] + basket_arch(half, high - 1.1, high, b.pick(10, 6, 2))[::-1]])
    court(b)


@part("temple-court-room", "prop", (11.6, 7.2, 11.9), (4600, 2400, 400), ground=0.0, pose="ground",
      anchors={"sign": (0, BASE, 0), "healer-0": (0, BASE, -4.2), "healer-0-to": (0, BASE, -2.6), "healer-1": (-1.75, BASE, 4.3), "healer-1-to": (0.3, BASE, 4.3),
               **{f"lamp-{k}": (x, 3.9, z) for k, a in enumerate((60, 120, 240, 300)) for x, z in (turned_to(math.radians(a), 0, 3.9),)}},
      solids=court_hall())
@fitted
def temple_court_room(b):
    """Its room: one round wall that goes over into the dome, beds along it, mats on the floor."""
    m = b.pick(36, 18, 10)
    full = [TAU * j / m for j in range(m)]
    half, high = DOOR
    tone = lambda x, y, z: (0.86 + 0.1 * smooth(BASE, 2.2, y) - 0.12 * smooth(5.2, 7.0, y)) * (1 + (0.05 * b.noise("in", x, y, z, cell=1.0) if b.lod < 2 else 0))
    gap = math.asin((half + 0.02) / IN)
    drum(b, [(IN, BASE - 0.02), (IN, 1.4), (IN, high + 0.02)] if b.lod < 2 else [(IN, BASE - 0.02), (IN, high + 0.02)], span(gap, TAU - gap, m), "room", tone=tone, flip=True, amp=0.02)
    # Over the door, down to the arch.
    arch = basket_arch(half, high - 1.1, high, b.pick(10, 6, 2))
    lie = lambda x, y: (x, y, math.sqrt(IN * IN - x * x))
    b.grid([[lie(*p) for p in arch], [lie(p[0], high + 0.02) for p in arch]], "plaster", lambda i, j, p: (p[0], p[1]), 0.95, 40, flip=True)
    # Up to the windows, a ledge, and the dome's back.
    drum(b, b.pick([(IN, high + 0.02), (IN, SHOULDER + 0.2), (IN + 0.06, SHOULDER + 0.26), (IN + 0.06, SPRING[1] + 0.05), (IN - 0.16, SPRING[1] + 0.12)], [(IN, high + 0.02), (IN, SHOULDER + 0.2), (IN - 0.16, SPRING[1] + 0.12)], [(IN, high + 0.02), (IN - 0.16, SPRING[1] + 0.12)]), full, "ledge", tone=tone, flip=True, closed=True, amp=0.02)
    up = [(p[0], p[1]) for p in (dome(t, -0.3) for t in span(0.1, 1.0, b.pick(8, 4, 2)))]
    drum(b, [(IN - 0.16, SPRING[1] + 0.12)] + up + [(RIM[0] - 0.12, RIM[1] + 0.1)], full, "vault", tone=tone, flip=True, closed=True, amp=0.03)
    for k in range(LIGHTS):
        window(b, TAU * (k + 0.5) / LIGHTS, IN + 0.0, SHOULDER + 0.34, True)
    # Poles across the dome's foot, as the builders left them.
    if b.lod < 2:
        wave = lambda a, k: 0.04 * math.sin(6 * a + 2 * k)
        b.grid([[((IN - 0.03) * math.sin(a), y + wave(a, k), (IN - 0.03) * math.cos(a)) for a in span(gap, TAU - gap, b.pick(54, 18, 9))] for k, y in enumerate((1.55, 1.95))], "paint", lambda i, j, p: (0.7 * j, 0.1 + 0.02 * i), 1.0, 60, flip=True)
    # The floor: packed earth, the kerb round what stands under the sky, a ring of flags about it.
    n = b.pick(36, 18, 8)
    b.grid([circle(IN + 0.3, BASE, n), circle(SIGN + 1.25, BASE + 0.005, n)], "earth", lambda i, j, p: (p[0] + 9, p[2] + 9), 1.1, 30, True)
    b.grid([circle(SIGN + 1.25, BASE + 0.005, n), circle(SIGN - 0.1, BASE + 0.005, n)], "stone", lambda i, j, p: (p[0] + 9, p[2] + 9), 1.0, 30, True)
    floor_ring(b, SIGN, BASE)
    b.poly(circle(SIGN, BASE + 0.03, b.pick(16, 10, 6)), "earth", None, 0.85)
    for j, a in enumerate(SICK):
        x, z = turned_to(a, 0, IN - 1.35)
        bed(b, (x, BASE, z), a + math.pi, f"bed{j}")
