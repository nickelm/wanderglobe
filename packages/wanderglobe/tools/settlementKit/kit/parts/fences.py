"""Fences and garden gates (group C), seen from both sides; y = 0 is the ground."""

import math

from ..lib import BAY, part, solid, span

HALF = BAY / 2


@part("fence-wattle", "prop", (BAY, 1.05, 0.2), (130, 24, 4), tile=True, ground=0.0, pose="ground",
      solids=[solid((0, 0.5, 0), (HALF, 0.5, 0.08))])
def fence_wattle(b):
    """Hazel rods woven round four stakes. The weave crosses the line at each end, so bays chain."""
    r = b.rng("stakes")
    gap = BAY / 4
    if b.lod == 2:
        for f in (1, -1):
            b.grid([[(-HALF * f, -0.1, 0.09 * f), (HALF * f, -0.1, 0.09 * f)], [(-HALF * f, 1.1, 0.0), (HALF * f, 1.1, 0.0)]], "board",
                   lambda i, j, p: (p[0], p[1]), 0.9, 30)
        return
    stakes = [(-HALF + gap * (k + 0.5), 1 if k % 2 else -1) for k in range(4)]
    for k, (x, _) in enumerate(stakes):
        h = 1.0 + r.uniform(-0.05, 0.1)
        dx, dz = r.uniform(-0.04, 0.04), r.uniform(-0.02, 0.02)
        w = 0.052 if b.lod == 0 else 0.06
        a = r.uniform(0, 0.8)
        ring = lambda y, s: [(x + dx * y + s * math.cos(a + q * math.pi / 2), y, dz * y - s * math.sin(a + q * math.pi / 2)) for q in range(4)]
        if b.lod == 0:
            b.grid([ring(-0.15, w), ring(h, w * 0.85)], "post", lambda i, j, p: (p[1], 0.02 + 0.04 * j), 0.95, 60, True)
            b.poly(ring(h, w * 0.85), "post", lambda p: (p[1], p[0]), 1.2, 30, center=(x + dx * h + 0.02, h + 0.075, dz * h))
        else:
            q = [(x - w, -0.1, 0.07), (x + w, -0.1, 0.07), (x + w, 1.12, 0.02), (x - w, 1.12, 0.02)]
            if k % 2 == 0:
                b.poly(q, "post", lambda p: (p[1], 0.1), 0.95)
    # Each course is a bundle of rods: broad below, its top edge tucked behind the course above.
    n = b.pick(6, 2, 1)
    xs = [-HALF] + [s[0] for s in stakes] + [HALF] if b.lod == 0 else [-HALF, 0, HALF]
    lo, hi = 0.06, 0.93
    ch = (hi - lo) / n
    for k in range(n):
        phase = 1 if k % 2 else -1
        t = r.uniform(0.82, 1.12)
        rod = b.plank(f"rod{k}", BAY)
        pts = []
        for i, x in enumerate(xs):
            inner = 0 < i < len(xs) - 1
            z = phase * stakes[i - 1][1] * 0.062 if inner and b.lod == 0 else 0.0
            sag = r.uniform(-0.02, 0.02) if inner and b.lod == 0 else 0
            pts.append((x, lo + k * ch + sag, z))
        fat, up = (0.045, ch * 1.28) if b.lod == 0 else (0.095, ch * 1.02)
        for f in (1, -1):
            line = pts if f > 0 else pts[::-1]
            rows = [[(x, y, z + f * fat) for x, y, z in line], [(x, y + up, z) for x, y, z in line]]
            shade = lambda x, y, z, t=t, y0=lo + k * ch: t * (1.12 if y > y0 + ch * 0.6 else 0.8)
            b.grid(rows, "board", lambda i, j, p: rod(p[0] + HALF, i), shade, 60)
