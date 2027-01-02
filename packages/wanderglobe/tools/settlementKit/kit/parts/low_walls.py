"""Low walls in place of fences where no wood grows (WP-2.306): dry stone in cold land, and earth in
warm, both of the height of a fence."""

import math

from ..lib import BAY, mix, part, solid
from .props_common import hewn

HALF = BAY / 2
SKIRT = -0.45


@part("dry-wall-bay", "prop", (BAY, 0.9, 0.5), (230, 40, 10), tile=True, ground=0.0, pose="ground",
      solids=[solid((0, 0.42, 0), (HALF, 0.42, 0.2))])
def dry_wall_bay(b):
    """Field stones laid up without mortar, big at the foot, and a row of thin ones on edge on top."""
    depth = lambda y: mix(0.46, 0.3, max(0.0, min(1.0, y / 0.75)))
    if b.lod:
        skin = lambda i, j, p: (p[0] + HALF, p[1])
        xs = (-HALF, 0.0, HALF) if b.lod == 1 else (-HALF, HALF)
        rows = (SKIRT, 0.68, 0.91) if b.lod == 1 else (SKIRT, 0.91)
        for f in (1, -1):
            b.grid([[(x, y, f * (0.5 * depth(y) if y < 0.8 else 0.1)) for x in xs[::f]] for y in rows], "stone", skin, 0.92)
        b.grid([[(x, rows[-1], 0.1) for x in xs], [(x, rows[-1], -0.1) for x in xs]], "stone", skin, 1.05)
        return
    r = b.rng("stones")
    # The courses' joints, shared by both faces: each stone goes through the wall.
    for c, (y0, y1, cuts) in enumerate((
        (-0.45, 0.3, (-HALF, -0.5, 0.25, HALF)),
        (0.27, 0.52, (-HALF, -0.85, -0.05, 0.7, HALF)),
        (0.49, 0.71, (-HALF, -0.45, 0.4, HALF)),
    )):
        for k, (a, d) in enumerate(zip(cuts, cuts[1:])):
            lift = r.uniform(-0.02, 0.03)
            # Uneven faces; the ends of a bay stay in line with the next one's.
            deep = depth(y1) + r.uniform(-0.03, 0.06)
            inner = 0.03 if 0 < k < len(cuts) - 2 else 0.0
            hewn(b, ((a + d) / 2, y0, r.uniform(-0.02, 0.02)), (d - a - inner, y1 - y0 + lift, deep), "stone", f"s{c}{k}", 0.05 if c else 0.0, 0.012, r.uniform(0.8, 1.06), 0.94)
    n = 8
    for k in range(n):
        x = -HALF + BAY * (k + 0.5) / n
        with b.at((x, 0.69, 0), rz=r.uniform(-0.22, 0.22)):
            hewn(b, (0, 0, 0), (r.uniform(0.2, 0.27), r.uniform(0.13, 0.21), r.uniform(0.27, 0.34)), "stone", f"top{k}", 0.0, 0.015, r.uniform(0.9, 1.12), 0.72)


@part("earth-wall-bay", "prop", (BAY, 0.95, 0.5), (150, 40, 10), tile=True, ground=0.0, pose="ground",
      solids=[solid((0, 0.45, 0), (HALF, 0.45, 0.19))])
def earth_wall_bay(b):
    """A garden wall of trodden earth: thick at the foot, rounded on top, slumped here and there."""
    half = [(0.25, SKIRT), (0.235, 0.05), (0.185, 0.3), (0.165, 0.72), (0.12, 0.88), (0.0, 0.93)]
    if b.lod == 1:
        half = [half[0], half[2], half[3], half[5]]
    elif b.lod == 2:
        half = [half[0], (0.14, 0.88)]
    line = half + [(-z, y) for z, y in reversed(half[:-1] if half[-1][0] == 0 else half)]
    n = b.pick(6, 2, 1)
    r = b.rng("slump")
    # Nothing at the bay's ends, so that each goes on in the next.
    low = [0.0] + [r.uniform(-0.1, 0.03) for _ in range(n - 1)] + [0.0]
    out = [0.0] + [r.uniform(-0.025, 0.03) for _ in range(n - 1)] + [0.0]
    rows = []
    for z, y in line:
        up = max(0.0, y) / 0.93
        rows.append([(-HALF + BAY * i / n, y + low[i] * up * up, z + out[i] * math.sin(math.pi * up)) for i in range(n + 1)])
    tone = lambda x, y, z: mix(0.72, 1.0, max(0.0, min(1.0, y / 0.35)))
    b.grid(rows, "plaster", lambda i, j, p: (p[0] + HALF, 0.3 * i), tone, 50, flip=False)
