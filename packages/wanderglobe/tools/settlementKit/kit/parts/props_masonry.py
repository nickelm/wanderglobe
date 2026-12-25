"""Garden and terrace walls, their coping, and stone steps (group C)."""

from ..lib import BAY, mix, painted_block, part, solid, span
from .props_common import hewn, stone_faces

HALF = BAY / 2
SKIRT = -0.45


def ends(b, prof, tone, back=None):
    """Closes the ends of a wall that no other bay hides: `prof` lists (height, half depth)."""
    for s in (-1, 1):
        pts = [(s * HALF, y, w) for y, w in prof] + [(s * HALF, y, -w if back is None else back) for y, w in prof[::-1]]
        b.poly(pts[::-1] if s > 0 else pts, "stone", lambda p: (p[2] + 0.6, p[1] + 0.45), tone * 0.9)


@part("yard-wall", "prop", (BAY, 1.2, 0.5), (100, 18, 6), tile=True, ground=0.0, pose="ground",
      solids=[solid((0, 0.6, 0), (HALF, 0.6, 0.27))])
def yard_wall(b):
    """A field wall, thick at the foot, seen from both sides. Its top is laid with flat stones."""
    foot, head = 0.27, 0.2
    z = lambda y: mix(foot, head, max(0.0, y) / 1.2)
    skin = lambda i, j, p: (p[0] + HALF, p[1])
    if b.lod:
        n = b.pick(None, 2, 1)
        xs = span(-HALF, HALF, n)
        for f in (1, -1):
            line = xs[::f]
            b.grid([[(x, y, f * (z(y) + 0.03)) for x in line] for y in (SKIRT, 1.2)], "stone", skin, 0.95)
        if b.lod == 1:
            ends(b, [(SKIRT, z(SKIRT) + 0.03), (1.2, 0.23)], 1.0)
        b.grid([[(x, 1.2, 0.23) for x in xs], [(x, 1.2, -0.23) for x in xs]], "stone", lambda i, j, p: (p[0] + HALF, 0.03 + 0.24 * i), 1.05)
        return
    courses = {
        1: [(0.36, 0.8, [-0.95, -0.15, 0.6])],
        -1: [(0.34, 0.78, [-0.7, 0.05, 0.8])],
    }
    for f in (1, -1):
        turn = lambda x, y, h, f=f: (f * x, y, f * (z(y) + h))
        stone_faces(b, BAY, courses[f], turn, f"face{f}", 0.05, 0.04, 1.0)
        b.grid([[(x * f, y, f * (z(y) + q)) for x in (-HALF, HALF)] for y, q in ((SKIRT, 0.045), (0.4, 0.045))], "stone", skin, 0.86)
        b.grid([[(x * f, y, f * (z(y) + 0.005)) for x in (-HALF, HALF)] for y in (0.76, 1.0)], "stone", skin, 0.8)
    ends(b, [(SKIRT, 0.31), (0.97, 0.24)], 1.0)
    # The top course goes through the wall and holds both faces together.
    r = b.rng("top")
    cuts = [-HALF, -0.42, 0.36, HALF]
    for k, (a, c) in enumerate(zip(cuts, cuts[1:])):
        w = c - a - (0.02 if k == 1 else 0.0)
        h = (0.24, 0.27, 0.24)[k]
        hewn(b, ((a + c) / 2, 0.95, 0), (w, h, 0.52 if k % 2 else 0.47), "stone", f"top{k}", 0.04, 0.012 if k == 1 else 0.0, 1.05)


@part("retaining-wall", "prop", (BAY, 1.2, 0.6), (80, 16, 4), tile=True, pose="wall",
      solids=[solid((0, 0.6, -0.28), (HALF, 0.6, 0.3))])
def retaining_wall(b):
    """One face of big stones that holds a bank: the front is z = 0, the top is at y = 1.2, and
    copies stand on one another."""
    if b.lod:
        if b.lod == 1:
            ends(b, [(0, 0.045), (1.2, 0.045)], 1.0, -0.4)
        n = b.pick(None, 3, 1)
        xs = span(-HALF, HALF, n)
        b.grid([[(x, y, 0.045) for x in xs] for y in ((0, 0.6, 1.2) if b.lod == 1 else (0, 1.2))], "stone", lambda i, j, p: (p[0] + HALF, p[1]), 1.0)
        if b.lod == 2:
            b.grid([[(-HALF, 1.2, 0.045), (HALF, 1.2, 0.045)], [(-HALF, 1.2, -0.4), (HALF, 1.2, -0.4)]], "stone", lambda i, j, p: (p[0] + HALF, 0.2 * i), 1.0)
            return
        b.grid([[(-HALF, 1.2, 0.045), (HALF, 1.2, 0.045)], [(-HALF, 1.2, -0.4), (HALF, 1.2, -0.4)]], "stone", lambda i, j, p: (p[0] + HALF, 0.2 * i), 1.0)
        return
    courses = [(0.0, 0.43, [-0.8, 0.05, 0.8]), (0.43, 0.8, [-0.45, 0.45]), (0.8, 1.2, [-0.95, -0.2, 0.62])]
    stone_faces(b, BAY, courses, lambda x, y, h: (x, y, h - 0.01), "face", 0.06, 0.05)
    ends(b, [(0, 0.03), (1.2, 0.03)], 1.0, -0.45)
    b.grid([[(-HALF, 1.2, -0.01), (HALF, 1.2, -0.01)], [(-HALF, 1.2, -0.45), (HALF, 1.2, -0.45)]], "stone", lambda i, j, p: (p[0] + HALF, 0.03 + 0.24 * i), 0.9)


@part("wall-coping", "prop", (BAY, 0.25, 0.7), (60, 16, 4), tile=True, pose="top",
      solids=[solid((0, 0.1, 0), (HALF, 0.12, 0.33))])
def wall_coping(b):
    """Slabs that crown a wall, centered on z = 0: on a yard wall at y = 1.2, on a retaining wall
    0.25 m behind its face."""
    if b.lod:
        ring = b.pick(None, [(-0.02, 0.33), (0.17, 0.34), (0.22, 0.0), (0.17, -0.34), (-0.02, -0.33)], [(0.0, 0.33), (0.21, 0.31), (0.21, -0.31), (0.0, -0.33)])
        n = b.pick(None, 2, 1)
        xs = span(-HALF, HALF, n)
        if b.lod == 2:
            b.grid([[(x, y, z) for x in xs] for y, z in ring], "stone", lambda i, j, p: (p[0] + HALF, 0.1 * i), 1.0, 40)
            return
        b.grid([[(x, y, z) for x in xs] for y, z in ring], "stone", lambda i, j, p: (p[0] + HALF, 0.03 + 0.06 * i), 1.0, 40)
        for f in (0, -1):
            pts = [(xs[f], y, z) for y, z in ring]
            b.poly(pts[::-1] if f else pts, "stone", None, 0.9)
        return
    cuts = [-HALF, -0.42, 0.3, HALF]
    for k, (a, c) in enumerate(zip(cuts, cuts[1:])):
        r = b.rng(f"slab{k}")
        t, tilt = r.uniform(0.92, 1.1), (0.0, 0.03, -0.015)[k]
        u0, u1, v0 = painted_block(r)
        e0, e1 = (0.0 if k == 0 else 0.012), (0.0 if k == 2 else 0.012)
        w = 0.33 + r.uniform(0, 0.03)
        ends = [a + e0, a + e0 + 0.04, c - e1 - 0.04, c - e1]
        # Over the middle and down both sides, thicker where the mason left it so.
        prof = [(-0.02, w - 0.02), (0.03, w), (0.14, w), (0.19, w - 0.06), (0.2 + 0.02 * (k == 1), -w + 0.07), (0.14, -w), (0.03, -w), (-0.02, -w + 0.02)]
        rows = []
        for y, z in prof:
            row = []
            for q, x in enumerate((ends[0], ends[-1])):
                dy = tilt * (1 if q else -1) * (y > 0.1)
                row.append((x, y + (dy if abs(x) < HALF - 0.01 else 0), z))
            rows.append(row)
        b.grid(rows, "stone", lambda i, j, p: (mix(u0, u1, j), v0 + 0.03 + 0.24 * i / 7), lambda x, y, z, t=t: t * (1.06 if y > 0.13 else 0.88), 55)
        # The joint faces between slabs.
        for q in (0, 1):
            if True:
                pts = [rows[i][q] for i in (1, 2, 3, 4, 5, 6)]
                b.poly(pts if q == 0 else pts[::-1], "stone", lambda p: (u0 + 0.1 + p[2], v0 + 0.05 + p[1]), 0.6 if abs(rows[1][q][0]) < HALF - 0.01 else 0.95)


@part("step-flight", "prop", (BAY, 0.9, 1.6), (96, 36, 8), tile=True, ground=0.0, pose="ground",
      solids=[solid((0, 0.09 + 0.18 * k, -0.16 - 0.32 * k), (HALF, 0.09, 0.16), "step") for k in range(5)])
def step_flight(b):
    """Five risers of 0.18 m with treads of 0.32 m, climbing toward -z from the origin at the
    foot. Each step is two or three slabs, hollowed by feet."""
    rise, run = 0.18, 0.32
    if b.lod == 2:
        rows = [[(x, SKIRT, 0.0) for x in (-HALF, HALF)], [(x, rise, 0.0) for x in (-HALF, HALF)], [(x, 0.9, -1.28) for x in (-HALF, HALF)], [(x, 0.9, -1.6) for x in (-HALF, HALF)]]
        b.grid(rows, "stone", lambda i, j, p: (p[0] + HALF, (0, 0.45, 1.8, 2.1)[i]), 1.0, 30)
        for s in (-1, 1):
            pts = [(s * HALF, SKIRT, 0), (s * HALF, rise, 0), (s * HALF, 0.9, -1.28), (s * HALF, 0.9, -1.6)]
            b.poly(pts[::-1] if s > 0 else pts, "stone", lambda p: (p[2] + 1.6, p[1] + 0.45), 0.8)
        return
    cuts = [[-0.35, 0.55], [0.1], [-0.6, 0.42], [-0.12], [0.5]]
    for k in range(5):
        y0, y1 = rise * k - (0.0 if k else -SKIRT), rise * (k + 1)
        zf, zb = -run * k, -run * (k + 1) - 0.02
        r = b.rng(f"step{k}")
        stand = r.uniform(-0.012, 0.02) if b.lod == 0 else 0.0
        xs = [-HALF] + (cuts[k] if b.lod == 0 else []) + [HALF]
        for n, (a, c) in enumerate(zip(xs, xs[1:])):
            t = r.uniform(0.9, 1.1) if b.lod == 0 else 1.0
            u0, u1, v0 = painted_block(r, 0.7)
            l, q = a, c
            nose = 0.035 if b.lod == 0 else 0.0
            sag = lambda x: -0.018 * (1 - (x / HALF) ** 2) if b.lod == 0 else 0.0
            line = [(y0, zf + stand)] + ([(y1 - nose, zf + stand)] if nose else []) + [(y1, zf + stand - nose), (y1, zb)]
            rows = [[(x, y + (sag(x) if y > y1 - 0.01 else 0), z) for x in (l, q)] for y, z in line]
            vs = [0.03, 0.1, 0.13, 0.27] if nose else [0.03, 0.12, 0.27]
            b.grid(rows, "stone", lambda i, j, p: (mix(u0, u1, j), v0 + vs[i]), lambda x, y, z, t=t, y1=y1, zf=zf: t * (1.12 if y > y1 - 0.03 and z > zf - 0.1 else 0.86 if y < y1 - 0.05 else 0.95), 60)
    # The flanks, for a flight that stands free.
    for s in (-1, 1):
        for k in range(5):
            y1 = rise * (k + 1) - 0.004
            pts = [(s * HALF, SKIRT if k == 0 else 0.0, -run * k), (s * HALF, y1, -run * k), (s * HALF, y1, -1.62), (s * HALF, 0.0 if k else SKIRT, -1.62)]
            if k:
                pts = [(s * HALF, rise * k - 0.004, -run * k), (s * HALF, y1, -run * k), (s * HALF, y1, -1.62), (s * HALF, rise * k - 0.004, -1.62)]
            b.poly(pts[::-1] if s > 0 else pts, "stone", lambda p: (p[2] + 1.8, p[1] + 0.5), 0.85)
