"""Dormers and the lean-to (group A). They stand upright, whatever pitch they stand on.

A dormer's origin lies on the roof's reference plane; the covering is up to 0.54 m thick over it,
measured straight up, so the dormer's face stands FACE meters out toward +z, where the straw's
top is level with its sill. What the roof swallows is left out or runs plainly on.
"""

import math

from ..lib import BAY, mix, part, segment_arch, smooth, solid, span
from .windows import pane_tone, window_small

FACE = 0.42
HALF = BAY / 2


def shaken(b, at, courses, key, tone=1.0):
    """Shingle courses over any sheet: `at(u, s, h)` puts the point u in 0..1 across, s in 0..1
    up and h over it into the part's frame. `courses` counts them; `b.segs` cuts are the caller's."""
    n, cuts, meters = courses
    for k in range(n):
        s0, s1 = k / n, (k + 1) / n
        rows, tones = [], {}
        for s, h, t, w in ((s0, -0.02, 0.62, 1), (s0, 0.055, 1.1, 1), (min(1.0, s1 + 0.03), 0.0, 0.92, 0)):
            row = []
            for i in range(cuts + 1):
                u = i / cuts
                f = w * (0 < i < cuts) * (b.lod == 0)
                p = at(u, s + f * 0.035 * b.noise(f"{key}{k}", u * meters, cell=0.37), h)
                g = 1 + 0.12 * b.noise(f"{key}t{k}", u * meters, cell=0.3) * (0 < i < cuts)
                tones[tuple(round(c, 6) for c in p)] = t * g * tone
                row.append(p)
            rows.append(row)
        b.grid(rows, "shingle", lambda i, j, p, s0=s0, s1=s1: (meters * j / cuts, (s1 if i == 2 else s0) * at.long), lambda *p, q=tones: q[tuple(round(c, 6) for c in p)], 40)


@part("dormer-gabled", "shell", (1.6, 1.8, 1.9), (260, 64, 14), pose="wall")
def dormer_gabled(b):
    """A little house on the roof: board cheeks, one window, a steep shingled cap with a big brow."""
    w, eave, ridge, foot = 0.62, 0.98, 1.68, -0.36
    back, brow, out = -1.85, FACE + 0.26, 0.82
    rise = (ridge - eave) / w
    drop = eave - (out - w) * rise
    # Face and cheeks.
    r = b.rng("boards")
    top = lambda x: eave + (w - abs(x)) * rise
    xs = b.pick([-w, -0.4, 0.0, 0.4, w], [-w, 0, w], [-w, 0, w])
    for a, c in zip(xs, xs[1:]):
        g, t = b.plank(f"f{a}", 2.2), r.uniform(0.85, 1.08)
        b.grid([[(a, y0, FACE + 0.0), (c, y1, FACE + 0.0)] for y0, y1 in ((foot, foot), (top(a), top(c)))], "board",
               lambda i, j, p, a=a, c=c, g=g: g(p[1] - foot, (p[0] - a) / (c - a)), lambda x, y, z, t=t: t * (0.85 if y > eave else 1.0), 40)
    if b.lod < 2:
        for s in (-1, 1):
            g = b.plank(f"c{s}", 2.4)
            b.grid([[(s * w, y, z) for z in (FACE, back * 0.75)] for y in (foot, eave)], "board", lambda i, j, p, g=g: g(FACE - p[2], i), 0.95, flip=s < 0)
    if b.lod == 0:
        # Corner posts, stout as the house's own.
        for s in (-1, 1):
            g = b.plank(f"p{s}", 1.6)
            sec = [(0.1, -0.02), (0.1, 0.05), (-0.05, 0.05), (-0.05, -0.22)]
            b.grid([[(s * (w - q), y, FACE + z) for q, z in sec][::-s] for y in (foot, top(w) + 0.02)], "post", lambda i, j, p, g=g: g(p[1] - foot, j / 3), 1.0, 40)

    # The cap: two slopes that sag a hand's breadth toward the brow.
    for s in (-1, 1):
        def at(u, q, h, s=s):
            z = mix(brow, back, u) if s > 0 else mix(back, brow, u)
            x = out * (1 - q)
            nod = 0.045 * smooth(-0.6, brow, z) * (b.lod == 0)
            y = drop + q * (ridge - drop) + 0.05
            nx, ny = rise / math.hypot(rise, 1), 1 / math.hypot(rise, 1)
            return (s * (x + nx * h), y + ny * h - nod + 0.05 * (1 - q) ** 3, z)

        at.long = math.hypot(out, ridge - drop)
        if b.lod < 2:
            shaken(b, at, (2, b.pick(4, 1, 1), brow - back), f"roof{s}")
        else:
            b.grid([[at(u, q, 0.05) for u in (0, 1)] for q in (0, 1)], "shingle", lambda i, j, p: (2.2 * j, i * at.long), 1.0)
        # The soffit of brow and eave.
        if b.lod < 2:
            b.grid([[at(u, q, -0.05) for u in (0, 1)] for q in (1, 0)], "board", lambda i, j, p: (2.2 * j, 0.03 + 0.14 * i), 0.7)
        # A barge board bent to the slope, its foot kicked out.
        g = b.plank(f"barge{s}", 1.4)
        qs = b.pick((-0.1, 0.12, 0.6, 1.0), (-0.06, 1.0), None)
        if qs:
            face = lambda q, d, z: ((s * out * (1 - q), at(0, max(0.0, q), 0)[1] + d + (0.05 if q < 0 else 0), z))
            lo, hi, z = -0.15, 0.09, brow + 0.045
            sec = [(lo, z - 0.09), (lo, z), (hi, z), (hi, z - 0.09)] if b.lod == 0 else [(lo, z), (hi, z)]
            b.grid([[face(q, d, zz) for q in qs] for d, zz in sec], "post", lambda i, j, p: g(1.1 * qs[j] + 0.12, i / (len(sec) - 1)), 1.05, 42, flip=s > 0)
    g = b.plank("ridge", 2.4)
    if b.lod < 2:
        y = ridge + 0.05
        sec = [(0.15, y - 0.09), (0.0, y + 0.115), (-0.15, y - 0.09)]
        b.grid([[(x, q - 0.04 * (z > 0) * (b.lod == 0), z) for z in (brow + 0.08, 0.0, back)[:: 2 if b.lod else 1]] for x, q in sec], "post", lambda i, j, p: g(brow - p[2], i / 2), 1.0, 40)
        if b.lod == 0:
            b.poly([(0.15, y - 0.13, brow + 0.08), (0.0, y + 0.075, brow + 0.08), (-0.15, y - 0.13, brow + 0.08)], "post", None, 0.95)
    # The kit's small window, a little smaller.
    k = 0.92
    with b.at((0, 0.2, FACE), scale=(k, k, k)):
        window_small(b)


@part("dormer-eyebrow", "shell", (2.4, 0.9, 1.4), (240, 60, 12), pose="wall")
def dormer_eyebrow(b):
    """The straw lifts like a sleepy lid over a low, wide window."""
    crown, edge = 0.94, 1.32
    lid = lambda x: crown * (0.5 + 0.5 * math.cos(math.pi * min(1.0, abs(x) / edge))) ** 0.9 - 0.06
    # The straw of a 50 degree roof under the dormer, and where the lid's back sinks into it.
    straw = lambda z: 0.545 - 1.192 * z
    xs = b.pick([-1.32, -1.1, -0.85, -0.58, -0.28, 0.0, 0.28, 0.58, 0.85, 1.1, 1.32], [-1.3, -0.95, -0.5, 0.0, 0.5, 0.95, 1.3], [-1.25, -0.5, 0.5, 1.25])
    r = b.rng("lid")
    rows, tones = [], {}

    def section(x):
        h = lid(x) + (0.02 * b.noise("lid", x, cell=0.5) if b.lod == 0 else 0)
        t = 0.24 + 0.05 * smooth(edge, 0, abs(x))
        z = FACE + 0.1 + 0.05 * smooth(edge, 0, abs(x))
        meet = min(z - 0.12, (0.545 - h - 0.02 - 0.28 * z) / 0.912) - 0.1
        full = [(FACE - 0.2, h - t + 0.02, 0.6), (z - 0.05, h - t - 0.005, 0.72), (z + 0.045, h - t * 0.62, 1.05), (z + 0.03, h - t * 0.2, 1.12), (z - 0.06, h + 0.02, 1.06),
                (mix(z, meet, 0.5), h + 0.02 + 0.28 * (z - mix(z, meet, 0.5)), 1.0), (meet, h + 0.02 + 0.28 * (z - meet) - 0.05, 0.94)]
        return [full[i] for i in b.pick(range(7), (0, 1, 3, 6), (1, 3, 6))]

    secs = [section(x) for x in xs]
    arc = [0.0]
    mid = secs[len(secs) // 2]
    for p, q in zip(mid, mid[1:]):
        arc.append(arc[-1] + math.dist(p[:2], q[:2]))
    for i in range(len(mid)):
        rows.append([(x, sec[i][1], sec[i][0]) for x, sec in zip(xs, secs)])
    streak = lambda x, z: 1 + 0.09 * b.noise("streak", x, z, cell=0.31) if b.lod == 0 else 1.0
    m = len(b.islands)
    b.grid(rows, "thatch", lambda i, j, p: (p[0] + 1.32, arc[i] - 0.22), 1.0, 78)
    for i, v in enumerate(b.islands[m].verts):
        b.islands[m].tones[i] = mid[i // len(xs)][2] * streak(v[0], v[2])
    # The window: a long low light behind the lid, closed at its sides by boards.
    z = FACE - 0.06
    hood = lambda x: lid(x) - 0.2
    if b.lod == 2:
        b.poly([(-0.72, 0.02, z), (0.72, 0.02, z), (0.5, hood(0.5), z), (-0.5, hood(0.5), z)], "pane", None, lambda x, y, q: pane_tone(y, 0.6), ao=0)
        return
    half = 0.68
    g = b.plank("back", 2.2)
    for s in (-1, 1):
        pts = [(s * half, -0.1, z - 0.02), (s * 1.12, -0.1, z - 0.02), (s * 0.95, hood(0.95), z - 0.02), (s * half, hood(half), z - 0.02)]
        b.poly(pts if s > 0 else pts[::-1], "board", lambda p: g(p[1] + 0.3, 0.5 + 0.3 * p[0]), 0.8)
    n = b.pick(6, 2, 0)
    head = [(x, hood(x) + 0.03) for x in span(-half, half, n)]
    glow = lambda x, y, q: pane_tone(y - 0.04, 0.55)
    b.poly([(-half, 0.04, z), (half, 0.04, z)] + [(x, y, z) for x, y in head[::-1]], "pane", None, glow, ao=0.2)
    b.beam((-0.86, 0.0, z + 0.09), (0.86, 0.0, z + 0.09), 0.24, 0.11, "post", (0, 1, 0), 0.028, b.pick(3, 2, 1), tone=1.04)
    # Three stout studs, the middle one leaning, and jambs that carry the lid.
    for k, x in enumerate((-half, -0.24, 0.22, half)):
        w = 0.06 if abs(x) == half else 0.036
        if b.lod and w < 0.05:
            continue
        a, d = 0.03 * (k == 2), z + (0.1 if w > 0.05 else 0.06)
        y1 = hood(x) + 0.05
        g = b.plank(f"stud{k}", 1.0)
        b.grid([[(x - w + a * t, y, z - 0.01), (x - w + a * t, y, d), (x + w + a * t, y, d), (x + w + a * t, y, z - 0.01)] for t, y in ((0, 0.03), (1, y1))], "post",
               lambda i, j, p, g=g: g(p[1], j / 3), 1.0, 30)
    if b.lod == 0:
        b.rib([(-half, 0.3), (0.0, 0.3), (half, 0.3)], 0.06, z - 0.005, z + 0.045, bevel=0.014, tone=0.95, wobble=0)


@part("lean-to-bay", "shell", (BAY, 2.2, 2.4), (220, 54, 12), tile=True, ground=0.0,
      solids=[solid((-0.98, 0.8, 2.12), (0.12, 0.8, 0.12)), solid((0.98, 0.8, 2.12), (0.12, 0.8, 0.12))])
def lean_to_bay(b):
    """An open shelter against the wall: two posts with bent knees, round rafters, a shingle roof."""
    wall, beam, z1, reach = 2.2, 1.66, 2.12, 2.5
    slope = (wall - beam - 0.06) / z1

    def at(u, s, h):
        z = reach * (1 - s)
        return (-HALF + BAY * u, wall - slope * z + 0.03 + h - (0.03 * math.sin(math.pi * u) * (1 - s) if b.lod == 0 else 0), z)

    at.long = reach
    n = b.segs(BAY)
    if b.lod == 2:
        b.grid([[at(u, s, h) for u in (0, 1)] for s, h in ((0, -0.08), (0, 0.055), (1, 0.04))], "shingle", lambda i, j, p: (BAY * j, 2.5 * (i == 2)), 1.0, 40)
        for s in (-1, 1):
            b.poly([(s * 0.98 - 0.12, 0, z1), (s * 0.98 + 0.12, 0, z1), (s * 0.98 + 0.12, beam, z1), (s * 0.98 - 0.12, beam, z1)], "post")
        return
    shaken(b, at, (b.pick(4, 1, 1), b.pick(5, n, 1), BAY), "roof")
    b.grid([[at(u, s, -0.03) for u in span(0, 1, n)] for s in (1, 0)], "board", lambda i, j, p: (p[0] + HALF, 0.03 + 0.14 * i), 0.7)
    if b.lod == 0:
        for k, x in enumerate((-0.98, -0.02, 0.98)):
            # Rafters are poles; their ends show under the eave.
            g = b.plank(f"rafter{k}", 2.6)
            sec = [(-0.075, 0.03), (-0.045, -0.09), (0.045, -0.09), (0.075, 0.03)]
            pts = [(z, wall - slope * z - 0.03) for z in (0.0, reach + 0.05)]
            b.grid([[(x + a, y + q, z) for a, q in sec] for z, y in pts], "post", lambda i, j, p, g=g: g(p[2], j / 3), 1.0, 60)
            z, y = pts[1]
            b.poly([(x + a, y + q, z) for a, q in sec], "post", None, 1.25)
    # The front beam, sagging a little where nobody propped it.
    xs = span(-HALF, HALF, n)
    g = b.plank("beam", BAY)
    dip = lambda x: -0.03 * math.cos(math.pi * x / BAY) if b.lod == 0 else 0.0
    sec = [(beam, z1 - 0.09), (beam - 0.2, z1 - 0.09), (beam - 0.2, z1 + 0.09), (beam, z1 + 0.09)]
    b.grid([[(x, y + dip(x), z) for x in xs] for y, z in sec], "post", lambda i, j, p: g(p[0] + HALF, i / 3), 1.0, 40)
    for s in (-1, 1):
        x = s * 0.98
        if b.lod:
            b.grid([[(x - 0.1, y, z1 + 0.08), (x + 0.1, y, z1 + 0.08)] for y in (0, beam - 0.2)], "post", None, 0.95)
            b.grid([[(x + 0.1, y, z1 - 0.08), (x - 0.1, y, z1 - 0.08)] for y in (0, beam - 0.2)], "post", None, 0.9)
            continue
        b.beam((x + 0.02 * s, 0.1, z1 + 0.02), (x, beam - 0.17, z1), 0.2, 0.2, "post", (0, 0, 1), 0.04, 2, 0.02, (False, False), 1.0, taper=0.88, key=f"post{s}")
        g = b.plank(f"knee{s}", 1.0)
        for d in (-1, 1):
            # Knees to both sides; the outer one dies in the next bay's post.
            if d == s:
                continue
            pts = [(x + d * 0.07, 0.98), (x + d * 0.14, 1.25), (x + d * 0.46, beam - 0.17)]
            off = [(0.0, -0.07), (d * 0.05, -0.05), (d * 0.09, -0.02)]
            b.grid([[(p[0] - o[0], p[1] - o[1] * 1.2, z1 - 0.055), (p[0] + o[0], p[1] + o[1], z1 - 0.055), (p[0] + o[0], p[1] + o[1], z1 + 0.055), (p[0] - o[0], p[1] - o[1] * 1.2, z1 + 0.055)] for p, o in zip(pts, off)], "post",
                   lambda i, j, p, g=g: g(0.35 * i, j / 3), 1.0, 45, flip=d > 0)
        # A stone keeps the post's foot dry.
        b.lathe([(0.2, 0.0), (0.18, 0.1), (0.0, 0.14)], 6, "stone", (x + 0.02 * s, 0, z1 + 0.02), 1.0, 60)
