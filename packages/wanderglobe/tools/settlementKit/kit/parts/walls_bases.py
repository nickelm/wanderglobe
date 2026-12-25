"""The exposed lower story (group A): tall stone bays for a house on a slope, and its low door.

Like the plinth they stand below the floor, where the house's bend is zero, and tile upward: a
stone never crosses y = 2.4. The middle of the tall bay stays flat for a small window.
"""

import math

from ..lib import BAY, basket_arch, mix, painted_block, part, smooth, solid, span
from .walls_shared import HALF, block_at, rough_face, rubble, window_quiet

TALL = 2.4


def damp(x, y, z):
    return 0.82 + 0.18 * smooth(0.0, 0.9, y)


@part("plinth-tall-bay", "shell", (BAY, TALL, 0.5), (110, 20, 4), tile=True, ground=0.0,
      solids=[solid((0, TALL / 2, -0.12), (HALF, TALL / 2, 0.24))])
def plinth_tall_bay(b):
    if b.lod:
        n = b.segs(BAY)
        rows = b.pick(None, [(0.0, 0.08), (1.2, 0.07), (TALL, 0.06), (TALL, -0.1)], [(0.0, 0.08), (TALL, 0.08), (TALL, -0.1)])
        b.grid([[(x, y, z) for x in span(-HALF, HALF, n)] for y, z in rows], "stone", lambda i, j, p: (p[0] + HALF, p[1]), damp)
        return
    quiet = lambda x, y: window_quiet(x, y, 1.05, 2.1)
    rough_face(b, (0.0, 0.8, 1.6, TALL), span(-HALF, HALF, 4), 0.008, "face", 0.045, damp, quiet)
    # The heaviest stones lie lowest.
    rubble(b, [
        (-1.17, -0.62, 0.0, 0.6), (-0.6, 0.0, 0.0, 0.6), (0.52, 1.1, 0.0, 0.6), (0.02, 0.5, 0.0, 0.52),
        (-1.13, -0.6, 0.9, 1.5), block_at(7, 0)[:1] + (-0.35, 2.1, 2.4), (0.68, 1.15, 1.2, 1.8), block_at(2, 0),
    ], "stones", 0.02, height=0.075, inset=0.075)
    b.grid([[(x, TALL, 0.03) for x in span(-HALF, HALF, 4)], [(x, TALL, -0.12) for x in span(-HALF, HALF, 4)]], "stone", lambda i, j, p: (p[0] + HALF, 0.05 - p[2]), 0.9)


D_HALF, D_SPRING, D_CROWN = 0.55, 1.38, 1.9


@part("undercroft-door-bay", "shell", (BAY, TALL, 0.6), (190, 50, 8), tile=True, ground=0.0, opening=(1.1, 1.9),
      anchors={"door": (0, 0, 0.1)}, solids=[solid((0, TALL / 2, -0.15), (HALF, TALL / 2, 0.25))])
def undercroft_door_bay(b):
    """A cellar's low door, sunk deep in the stone under an arch of seven rough voussoirs."""
    leaf = -0.16
    if b.lod == 2:
        b.grid([[(x, y, 0.09) for x in (-HALF, HALF)] for y in (0, TALL)], "stone", lambda i, j, p: (p[0] + HALF, p[1]), damp)
        b.poly([(-D_HALF, 0, 0.11), (D_HALF, 0, 0.11), (D_HALF, D_SPRING, 0.11), (0, D_CROWN, 0.11), (-D_HALF, D_SPRING, 0.11)], "board", lambda p: (p[1], p[0]), 0.7)
        return
    n = b.pick(7, 4, 2)
    arch = basket_arch(D_HALF, D_SPRING, D_CROWN, n)
    face = 0.03 if b.lod == 0 else 0.06
    uv = lambda i, j, p: (p[0] + HALF, p[1])
    for s in (-1, 1):
        xs = sorted((s * HALF, s * (HALF + D_HALF) / 2, s * D_HALF)) if b.lod == 0 else sorted((s * HALF, s * D_HALF))
        b.grid([[(x, y, face + 0.03 * b.noise("face", x, y) * b.joint(x) * (b.lod == 0)) for x in xs] for y in (0.0, D_SPRING, TALL)], "stone", uv, damp)
    b.grid([[(x, y, face) for x, y in arch], [(x, TALL, face) for x, _ in arch]], "stone", uv, damp)
    # The reveal and the leaf in it.
    path = [(-D_HALF, 0.0)] + list(arch) + [(D_HALF, 0.0)]
    run = [0.0]
    for p, q in zip(path, path[1:]):
        run.append(run[-1] + math.dist(p, q))
    b.grid([[(x, y, face) for x, y in path], [(x, y, leaf) for x, y in path]], "stone", lambda i, j, p: (run[j], 0.05 - p[2]), lambda x, y, z: 0.95 if z > 0 else 0.7, 40, flip=True)
    top = lambda x: D_SPRING + (D_CROWN - D_SPRING + 0.04) * max(0.0, 1 - (abs(x) / (D_HALF + 0.05)) ** 2.6) ** 0.5
    xs = b.pick([-0.55, -0.3, -0.07, 0.2, 0.55], [-0.55, 0, 0.55], None)
    r = b.rng("leaf")
    for a, c in zip(xs, xs[1:]):
        board, t, z = b.plank(f"p{a}", 1.9), r.uniform(0.85, 1.1), leaf + r.uniform(0.0, 0.02)
        b.grid([[(x, y if y < 1 else top(x), z + d) for x, d in b.pick(((a, -0.012), (a + 0.02, 0.012), (c - 0.02, 0.012), (c, -0.012)), ((a, 0), (c, 0)), None)] for y in (0.03, 2)], "board",
               lambda i, j, p, a=a, c=c, board=board: board(p[1], (p[0] - a) / (c - a)), lambda x, y, z, t=t: t * (0.8 if y < 0.1 else 1.0), 40)
    b.grid([[(x, 0.02, z) for x in span(-D_HALF, D_HALF, b.pick(2, 1, 1))] for z in (0.1, leaf)], "stone", lambda i, j, p: (p[0] + HALF, 0.05 - p[2]), 1.05)
    if b.lod == 1:
        # The voussoirs as one proud band.
        outer = basket_arch(D_HALF + 0.27, D_SPRING, D_CROWN + 0.27, n)
        b.grid([[(x, y, face + 0.05) for x, y in arch], [(x, y, face + 0.05) for x, y in outer]], "stone", lambda i, j, p: (run[j + 1], 0.02 + 0.26 * i), 1.1)
        return
    for y in (0.42, 1.34):
        b.rib([(-0.55, y), (0.1, y), (0.3, y), (0.42, y)], lambda t: 0.1 if t < 0.9 else 0.05, leaf, leaf + 0.045, "iron", 0.015, tone=1.0, key=f"s{y}", wobble=0)
    r = b.rng("voussoirs")
    outer = basket_arch(D_HALF + 0.3, D_SPRING, D_CROWN + 0.3, n)
    for k in range(n):
        g, up = 0.05, r.uniform(-0.03, 0.05) + (0.06 if k == n // 2 else 0)
        c0, c1, o1, o0 = (np_(p) for p in (arch[k], arch[k + 1], outer[k + 1], outer[k]))
        mid = [(c0[q] + c1[q] + o0[q] + o1[q]) / 4 for q in (0, 1)]
        ring = [c0, c1, tuple(o1[q] + (o1[q] - c1[q]) * up / 0.3 for q in (0, 1)), tuple(o0[q] + (o0[q] - c0[q]) * up / 0.3 for q in (0, 1))]
        stone(b, ring, mid, face, 0.1 + r.uniform(-0.015, 0.02), g, r)
    # Jamb stones, long and short.
    for s in (-1, 1):
        for y0, y1, w in ((0.0, 0.5, 0.36 if s > 0 else 0.28), (0.5, 0.92, 0.26 if s > 0 else 0.38), (0.92, D_SPRING, 0.34 if s > 0 else 0.27)):
            x0, x1 = sorted((s * D_HALF, s * (D_HALF + w)))
            stone(b, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], ((x0 + x1) / 2, (y0 + y1) / 2), face, 0.09 + r.uniform(-0.015, 0.02), 0.05, r)
    rubble(b, [(-1.18, -0.93, 0.62, 0.9), (0.72, 1.16, 1.8, 2.36), (-1.1, -0.7, 2.1, 2.4)], "stones", 0.02, height=0.07)


def np_(p):
    return float(p[0]), float(p[1])


def stone(b, ring, mid, z, height, inset, r):
    """One dressed stone of an arch: a cushion over `ring` (counterclockwise), dark in its joints."""
    def turn(p):
        d = math.dist(p, mid)
        k = max(0.0, 1 - inset * 1.4 / d)
        return mid[0] + (p[0] - mid[0]) * k, mid[1] + (p[1] - mid[1]) * k

    area = sum(ring[i][0] * ring[(i + 1) % 4][1] - ring[(i + 1) % 4][0] * ring[i][1] for i in range(4))
    if area < 0:
        ring = ring[::-1]
    inner = [turn(p) for p in ring]
    u0, u1, v0 = painted_block(r)
    x0, x1 = min(p[0] for p in ring), max(p[0] for p in ring)
    y0, y1 = min(p[1] for p in ring), max(p[1] for p in ring)
    uv = lambda p: (mix(u0, u1, (p[0] - x0) / (x1 - x0)), v0 + 0.03 + 0.24 * (p[1] - y0) / (y1 - y0))
    verts = [(*p, z + height * r.uniform(0.9, 1.05)) for p in inner] + [(*p, z - 0.01) for p in ring]
    tris, groups = [(0, 1, 2), (0, 2, 3)], [0, 0]
    for i in range(4):
        j = (i + 1) % 4
        tris += [(4 + i, 4 + j, j), (4 + i, j, i)]
        groups += [i + 1, i + 1]
    n = len(b.islands)
    b.add(verts, tris, [uv(v) for v in verts], "stone", r.uniform(0.95, 1.18), 70, groups=groups)
    b.islands[n].tones[4:] *= 0.55
