"""The town wall of earth: a battered bank of mud with a parapet, its towers and its gate.

As in the north the wall's middle line is z = 0, the field lies toward +z and the town toward -z,
and everything goes a meter into the ground. The forms are the kit's own: a crown worn into waves
and, over a tower and a gate, blunt horns as the houses have them at their corners."""

import math

from ...lib import part, smooth, solid, span
from .mud import pierced, round_head
from .openings import leaf

BAY_LONG = 7.2
FOOT, WALK, CROWN = -1.0, 5.6, 7.1


def weathered(b, key, amp=0.1):
    """Plaster of a wall nobody smooths every year: darker below, streaked under its crown."""
    if b.lod == 2:
        return lambda x, y, z: 0.86 + 0.16 * smooth(-0.6, 1.6, y)

    def tone(x, y, z):
        k = 1 + amp * b.noise(key, x, y, z, cell=1.5)
        streak = 0.07 * smooth(3.2, 6.6, y) * max(0.0, b.noise(key + "run", x, 0, z, cell=0.5))
        s = (0.84 + 0.18 * smooth(-0.5, 1.7, y) - streak) * k
        w = 0.03 * b.noise(key + "warm", x, y, z, cell=2.2)
        return (s * (1 + w), s, s * (1 - w))

    return tone


@part("town-wall-bay", "shell", (BAY_LONG, 8.1, 2.4), (560, 130, 30), tile=True,
      solids=[solid((0, 2.3, -0.02), (BAY_LONG / 2, 3.3, 1.1)), solid((0, 6.3, 0.72), (BAY_LONG / 2, 0.75, 0.3))])
def town_wall_bay(b):
    """A curtain of rammed earth: its face leans back, two low ribs stiffen it, its crown is worn."""
    half = BAY_LONG / 2
    xs = span(-half, half, b.pick(14, 6, 1))
    # From the foot on the field's side over the parapet and the walk to the town's foot: (y, z).
    prof = b.pick(
        [(FOOT, 1.2), (0.0, 1.2), (0.7, 1.12), (2.0, 1.06), (3.8, 1.0), (WALK, 0.95), (6.7, 0.92), (7.02, 0.84), (CROWN, 0.68),
         (7.02, 0.52), (WALK + 0.05, 0.44), (WALK, -0.86), (5.42, -0.98), (3.0, -1.05), (0.7, -1.12), (0.0, -1.2), (FOOT, -1.2)],
        [(FOOT, 1.2), (0.0, 1.2), (2.0, 1.06), (6.7, 0.92), (CROWN, 0.68), (WALK, 0.44), (WALK, -0.95), (0.0, -1.2), (FOOT, -1.2)],
        [(FOOT, 1.2), (CROWN, 0.92), (CROWN, 0.5), (WALK, 0.44), (WALK, -0.95), (FOOT, -1.2)],
    )
    # A wave of the crown is 2.4 m, so that it goes on from bay to bay.
    wave = lambda x: 0.17 * abs(math.sin(math.pi * x / 2.4)) ** 0.7 if b.lod < 2 else 0.1
    rib = lambda x: math.exp(-(((abs(x) - 1.8) / 0.42) ** 2)) if b.lod < 2 else 0.0

    def at(x, y, z):
        if y > 6.4:
            y += wave(x) - (0.09 * max(0.0, b.noise("worn", x, cell=1.3)) * b.joint(x, 0.8) if b.lod == 0 else 0)
        if z > 0.8:
            z += 0.24 * rib(x) * smooth(6.2, 2.2, y) if y < 6.2 else 0
        if b.lod == 0 and 0 < y < 6.4:
            z += (1 if z > 0 else -1) * 0.05 * b.noise("skin", x, y, z, cell=1.0) * b.joint(x, 0.6)
        return (x, y, z)

    dist = [0.0]
    for p, q in zip(prof, prof[1:]):
        dist.append(dist[-1] + math.dist(p, q))
    b.grid([[at(x, y, z) for x in xs] for y, z in prof], "plaster", lambda i, j, p: (p[0] + half, dist[i]), weathered(b, "wall"), 60)
    # Its ends are closed: beside a lower, mended stretch one would look into it.
    for x in (-half, half):
        end = [at(x, y, z) for y, z in prof]
        b.poly(end if x > 0 else end[::-1], "plaster", lambda p: (p[2], p[1]), 0.86, 40)
    # Poles left from its building stand out of it, not all of them.
    if b.lod == 0:
        r = b.rng("poles")
        for k in range(6):
            if r.random() < 0.25:
                continue
            x = -3.0 + 1.2 * k + r.uniform(-0.12, 0.12)
            y = 4.35 + r.uniform(-0.05, 0.05)
            b.beam((x, y, 0.8), (x, y + r.uniform(-0.03, 0.03), 1.2 + r.uniform(0.02, 0.12)), 0.1, 0.1, "post", (0, 1, 0), 0.0, 1, key=f"p{k}")


def drum(b, r0, r1, foot, walk, top, key, horns=4, turn=0.0, soft=0.0):
    """A round tower of earth: wide at its foot, its parapet's crown rising to blunt horns."""
    n = b.pick(24, 12, 7)
    ang = [2 * math.pi * k / n + turn for k in range(n)]
    lean = lambda y: r0 + (r1 - r0) * smooth(foot, walk, y) + 0.12 * (1 - smooth(0, 1.2, y))
    horn = lambda a: smooth(0.1, 0.85, math.cos(horns * (a - turn))) if b.lod < 2 else 0.9
    rows = []
    for y in b.pick((foot, 0, 0.8, 2.2, 4.4, walk, top - 0.35), (foot, 0, 1.2, walk, top - 0.35), (foot, top - 0.1)):
        rows.append([(lean(min(y, walk)) + (0.06 * b.noise(key, a * 3, y, cell=1.1) if b.lod == 0 and y > foot else 0), y) for a in ang])
    if b.lod < 2:
        rows.append([(r1 - 0.08, top + 0.42 * horn(a)) for a in ang])
        rows.append([(r1 - 0.24, top + 0.1 + 0.46 * horn(a)) for a in ang])
        rows.append([(r1 - 0.42, top + 0.4 * horn(a)) for a in ang])
    else:
        rows.append([(r1 - 0.3, top + 0.5) for a in ang])
    rows.append([(r1 - 0.46, walk) for a in ang])
    pts = [[(q * math.cos(a), y, -q * math.sin(a)) for (q, y), a in zip(row, ang)] for row in rows]
    b.grid(pts, "plaster", None, weathered(b, key), 60, True)
    b.poly(pts[-1], "plaster", lambda p: (p[0], p[2]), 0.92, 40)


@part("town-wall-tower", "shell", (7.0, 11.2, 7.0), (700, 230, 48), pose="ground",
      solids=[solid((0, 3.9, 0), (2.25, 4.9, 2.25)), solid((0, 3.9, 0), (2.85, 4.9, 1.3)), solid((0, 3.9, 0), (1.3, 4.9, 2.85))])
def town_wall_tower(b):
    """A round tower that stands out before and behind the wall."""
    drum(b, 3.15, 2.62, FOOT, 8.4, 9.5, "tower", 5, 0.3)
    if b.lod < 2:
        # Slits under the parapet, toward the field.
        for a in (-0.9, 0.0, 0.9):
            with b.at((2.73 * math.sin(a), 6.4, 2.73 * math.cos(a)), ry=a):
                b.box((0, 0, -0.02), (0.16, 0.95, 0.12), "pane", 0.35, drop=("-z",))
    if b.lod == 0:
        r = b.rng("poles")
        for k in range(11):
            a = 2 * math.pi * k / 11 + r.uniform(-0.08, 0.08)
            y = 7.75 + r.uniform(-0.05, 0.05)
            c, s = math.cos(a), math.sin(a)
            b.beam((2.4 * c, y, 2.4 * s), (3.05 * c, y, 3.05 * s), 0.11, 0.11, "post", (0, 1, 0), 0.0, 1, key=f"p{k}")


@part("town-wall-ruin", "shell", (3.6, 6.4, 3.4), (320, 90, 24), solids=[solid((1.0, 1.4, 0), (0.8, 2.4, 1.1)), solid((-0.6, 0.4, 0), (0.9, 1.0, 1.2))])
def town_wall_ruin(b):
    """The end of a curtain that was breached: whole at its +x side, run down to a bank of earth."""
    n = b.pick(9, 5, 2)
    xs = span(-1.8, 1.8, n)
    high = lambda x: 0.25 + 5.6 * smooth(-1.7, 1.8, x) ** 1.35
    wide = lambda x: 1.2 + 0.4 * (1 - smooth(-1.2, 1.4, x))
    ts = b.pick((0, 0.15, 0.35, 0.6, 0.85, 1.0), (0, 0.3, 0.8, 1.0), (0, 1.0))

    def rows(side):
        out = []
        for t in ts:
            row = []
            for x in xs:
                h = high(x) + (0.35 * b.noise("rag", x * 1.4, side, cell=0.6) * smooth(1.8, 1.2, abs(x)) if b.lod < 2 else 0)
                z = wide(x) - (0.25 + 0.5 * (1 - smooth(-1.4, 1.5, x))) * t
                row.append((x, FOOT + (h - FOOT) * t, side * (z + (0.09 * b.noise("skin", x, t * 5, side, cell=0.7) if b.lod == 0 else 0))))
            out.append(row)
        return out

    f, k = rows(1), rows(-1)
    tone = weathered(b, "ruin", 0.16)
    b.grid(f + k[::-1], "plaster", None, tone, 45)
    lo = [r[0] for r in f] + [r[0] for r in k[::-1]]
    hi = [r[-1] for r in f] + [r[-1] for r in k[::-1]]
    b.poly(lo[::-1], "plaster", lambda p: (p[2], p[1]), 0.85, 40)
    b.poly(hi, "plaster", lambda p: (p[2], p[1]), 0.8, 40)


@part("town-gate", "shell", (10.1, 10.2, 6.4), (2450, 900, 150), opening=(3.6, 4.2),
      anchors={"door": (0, 0, 0), "lamp": (-2.35, 3.0, 2.5), "lamp2": (2.35, 3.0, 2.5)},
      solids=[solid((-3.42, 3.4, 0), (1.62, 4.4, 2.0)), solid((3.42, 3.4, 0), (1.62, 4.4, 2.0)), solid((0, 5.75, 0), (1.85, 1.5, 1.9))])
def town_gate(b):
    """A gate where a road comes in: a deep arch between two drums, its leaves folded inward."""
    h = 7.0
    for s in (-1, 1):
        with b.at((s * 3.42, 0, 0), scale=(0.52, 1, 0.76)):
            drum(b, 3.1, 2.75, FOOT, 7.7, 8.7, "drum", 4, 0.0)
    head = round_head(1.8, 3.6, 1.6)
    for z, turn in ((1.75, 0.0), (-1.75, math.pi)):
        with b.at((0, -1.0, z), ry=turn):
            pierced(b, h + 1.0, 1.8, 0, head, 1.75, foot=False, w=4.6, xs=b.pick(span(-1.2, 1.2, 12), span(-1.2, 1.2, 6), span(-1.2, 1.2, 2)))
    # The parapet over the arch, and the walk behind it.
    xs = span(-2.3, 2.3, b.pick(18, 6, 1))
    up = lambda x: h + 0.75 + (0.32 * smooth(0.15, 0.85, abs(math.cos(math.pi * x / 1.53))) if b.lod < 2 else 0.25)
    for s in (-1, 1):
        rows = [[(s * x, h, s * 1.75) for x in xs], [(s * x, up(x) - 0.1, s * 1.7) for x in xs], [(s * x, up(x), s * 1.55) for x in xs],
                [(s * x, up(x) - 0.1, s * 1.4) for x in xs], [(s * x, h, s * 1.35) for x in xs]]
        b.grid(rows if b.lod < 2 else [rows[0], rows[2], rows[4]], "plaster", None, 0.98, 60)
    b.poly([(-2.3, h, 1.36), (2.3, h, 1.36), (2.3, h, -1.36), (-2.3, h, -1.36)], "plaster", lambda p: (p[0], p[2]), 0.9)
    # Its flanks, back to where the drums take over.
    for s in (-1, 1):
        for t in (-1, 1):
            rows = [[(s * 2.3, y, t * 1.75), (s * 2.3, y, t * 0.7)] for y in (-1.0, h + 0.6)]
            b.grid(rows, "plaster", None, 0.9, 40, flip=s * t < 0)
    if b.lod == 2:
        return
    # Hewn beams over the arch, their ends worn.
    for k in range(b.pick(7, 3, 0)):
        x = -1.98 + 3.96 * k / b.pick(6, 2, 1)
        b.beam((x, 5.35, 1.5), (x, 5.35, 2.02 + 0.05 * (k % 2)), 0.17, 0.17, "post", (0, 1, 0), b.pick(0.02, 0, 0), 1, key=f"end{k}")
    b.beam((-2.1, 5.12, 1.79), (2.1, 5.14, 1.79), 0.12, 0.24, "post", (0, 1, 0), 0.03, b.pick(4, 1, 1), 0.012, key="lintel")
    # The leaves stand open against the passage.
    for s in (-1, 1):
        with b.at((s * 1.74, 0, -1.7), ry=-s * math.pi / 2 * 0.985, scale=(1.6, 1.5, 1.6)):
            a, c = (0.0, 1.0) if s > 0 else (-1.0, 0.0)
            leaf(b, a, c, 2.25, 0.03, f"leaf{s}")
            b.poly([(c, 0.03, -0.02), (a, 0.03, -0.02), (a, 2.25, -0.02), (c, 2.25, -0.02)], "paint", None, 0.85)
    # A clay lamp on a peg to each side.
    for s in (-1, 1):
        n = b.pick(8, 5, 4)
        b.beam((s * 2.35, 3.36, 1.7), (s * 2.35, 3.4, 2.56), 0.06, 0.06, "post", (0, 1, 0), 0.0, 1, key="peg")
        with b.at((s * 2.35, 2.86, 2.5)):
            b.lathe([(0.05, 0), (0.15, 0.08)], n, "earth", tone=1.2)
            b.lathe([(0.145, 0.08), (0.145, 0.28)], n, "pane")
            b.lathe([(0.16, 0.28), (0.06, 0.44), (0.0, 0.47)], n, "earth", tone=1.2)
