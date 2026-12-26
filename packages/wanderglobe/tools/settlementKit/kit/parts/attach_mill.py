"""The mill's wheel and its sack hoist (group B)."""

import math

from ..lib import mix, part, solid
from .openings_tools import stick


@part("mill-wheel", "detail", (4.2, 4.2, 1.0), (460, 110, 24), solids=[solid((0, 0, 0.55), (2.1, 2.1, 0.5))])
def mill_wheel(b):
    """A clasp-armed wheel: two rings held between crossed pairs of beams that grip the axle, and
    sixteen paddles, none of them quite the length of its neighbor. The axle's middle is the
    origin; it leaves the wall along +z."""
    n = b.pick(16, 12, 8)
    zb, zf, t = 0.2, 0.88, 0.1  # back faces of the two rings, and their thickness
    lo, hi = 1.6, 1.92
    pt = lambda rad, k, z: (rad * math.sin(k * 2 * math.pi / n), rad * math.cos(k * 2 * math.pi / n), z)
    r = b.rng("wheel")
    wet = lambda k: 0.92 + 0.12 * ((k * 5) % 7) / 7
    if b.lod == 2:
        ring = lambda rad, z: [pt(rad, k, z) for k in range(n)]
        b.grid([ring(1.5, 0.97), ring(2.08, 0.97)], "board", lambda i, j, p: (j * 0.6, 0.02 + 0.16 * i), 0.95, 30, True, flip=True)
        b.grid([ring(2.08, 0.97), ring(2.08, 0.16)], "board", lambda i, j, p: (j * 0.6, 0.02 + 0.6 * i), 0.8, 30, True, flip=True)
        b.poly([(-1.7, -0.24, 1.05), (1.7, -0.24, 1.05), (1.7, 0.24, 1.05), (-1.7, 0.24, 1.05)], "post")
        b.poly([(-0.24, -1.7, 1.1), (0.24, -1.7, 1.1), (0.24, 1.7, 1.1), (-0.24, 1.7, 1.1)], "post")
        return
    # The rings, sawn from planks: each sector a board of its own.
    for z0 in (zb, zf):
        z1 = z0 + t
        for k in range(n):
            g = b.plank(f"ring{z0}{k}", 0.9)
            a = [pt(lo, k, z1), pt(hi, k, z1), pt(hi, k + 1, z1), pt(lo, k + 1, z1)]
            tone = wet(k) * r.uniform(0.92, 1.08)
            b.poly(a, "post", lambda p, k=k, g=g: g(0.4 + (p[0] * math.cos((k + 0.5) * 2 * math.pi / n) - p[1] * math.sin((k + 0.5) * 2 * math.pi / n)), (math.hypot(p[0], p[1]) - lo) / (hi - lo) * 0.9), tone)
            if b.lod == 0 or z0 == zf:
                b.poly([pt(hi, k, z1), pt(hi, k, z0), pt(hi, k + 1, z0), pt(hi, k + 1, z1)], "post", lambda p, g=g: g(0.4, 0.5), tone * 0.85)
            if b.lod == 0 and z0 == zf:
                b.poly([pt(lo, k, z0), pt(lo, k, z1), pt(lo, k + 1, z1), pt(lo, k + 1, z0)], "post", lambda p, g=g: g(0.4, 0.5), tone * 0.8)
        if b.lod == 0 and z0 == zb:
            # The back of the back ring faces the wall; its inner edge is seen through the wheel.
            b.grid([[pt(lo, k, z0) for k in range(n)], [pt(lo, k, z1) for k in range(n)]], "post", lambda i, j, p: (j * 0.6, 0.05 + 0.1 * i), 0.75, 30, True)
    # Paddles.
    for k in range(n):
        a = (k + 0.5) * 2 * math.pi / n
        s, c = math.sin(a), math.cos(a)
        new = k == 5  # one was replaced last spring
        tone = 1.25 if new else r.uniform(0.82, 1.06)
        out = 2.1 if k in (0, 4, 8, 12) else 2.1 - r.uniform(0.0, 0.05)
        w = 0.03
        g = b.plank(f"pad{k}", 0.95)
        z0, z1 = zb - 0.03, zf + t + 0.03
        P = lambda rad, off, z: (rad * s + off * c, rad * c - off * s, z)
        uv = lambda p, g=g, s=s, c=c: g(p[2], (p[0] * s + p[1] * c - 1.5) / 0.65)
        b.poly([P(1.5, w, z1), P(1.5, w, z0), P(out, w, z0), P(out, w, z1)], "board", uv, tone)
        b.poly([P(1.5, -w, z0), P(1.5, -w, z1), P(out, -w, z1), P(out, -w, z0)], "board", uv, tone * 0.95)
        if b.lod == 0:
            b.poly([P(1.5, -w, z1), P(1.5, w, z1), P(out, w, z1), P(out, -w, z1)], "board", uv, tone * 0.9)
            b.poly([P(out, -w, z0), P(out, -w, z1), P(out, w, z1), P(out, w, z0)], "board", uv, tone * 1.05)
    # The clasp arms: a pair each way, gripping the axle between them.
    e, reach = 0.27, 1.72
    for z0 in ((zb, zf) if b.lod == 0 else (zf,)):
        for q in (-1, 1):
            j = lambda: r.uniform(-0.02, 0.02) if b.lod == 0 else 0
            bars = [([(-reach, q * e + j(), z0 + 0.04), (reach, q * e + j(), z0 + 0.04)], 0.0), ([(q * e + j(), -reach, z0 + 0.12), (q * e + j(), reach, z0 + 0.12)], 0.0)]
            for path, _ in bars:
                if b.lod == 0:
                    stick(b, path, 0.17, 0.12, "post", (0, 0, 1), 0.02 if z0 == zf else 0, (False, False), r.uniform(0.95, 1.12))
                else:
                    (x0, y0, z), (x1, y1, _) = path
                    d = (0, 0.085) if y0 == y1 else (-0.085, 0)
                    b.poly([(x0 - d[0] * -1, y0 - d[1], z + 0.06), (x1 + d[0], y1 - d[1], z + 0.06), (x1 - d[0], y1 + d[1], z + 0.06), (x0 - d[0], y0 + d[1], z + 0.06)] if d[1]
                           else [(x0 + 0.085, y0, z + 0.06), (x1 + 0.085, y1, z + 0.06), (x1 - 0.085, y1, z + 0.06), (x0 - 0.085, y0, z + 0.06)], "post")
    # The axle: a whole trunk with an iron band at its end.
    m = b.pick(8, 6, 4)
    ring = lambda rad, z: [(rad * math.cos(2 * math.pi * i / m + 0.39), rad * math.sin(2 * math.pi * i / m + 0.39), z) for i in range(m)]
    grain = b.plank("axle", 1.2)
    b.grid([ring(0.2, -0.1), ring(0.185, 1.14)], "post", lambda i, j, p: grain(p[2] + 0.1, j / m), 0.95, 60, True, flip=False)
    b.poly(ring(0.185, 1.14), "post", None, 1.2)
    if b.lod == 0:
        b.grid([ring(0.225, 1.02), ring(0.225, 1.1), ring(0.18, 1.1)], "iron", None, 1.0, 40, True)


@part("sack-hoist", "detail", (0.8, 1.05, 1.6), (110, 28, 6))
def sack_hoist(b):
    """A beam over the mill's loft door under two boards of roof, its rope and a sack going up."""
    ridge, reach = 1.03, 1.5
    if b.lod == 2:
        for s in (-1, 1):
            q = [(0, ridge, 0), (0, ridge, reach), (s * 0.41, 0.72, reach), (s * 0.41, 0.72, 0)]
            b.poly(q if s < 0 else q[::-1], "board", None, 1.0)
        b.poly([(-0.17, 0.0, 1.2), (0.17, 0.0, 1.2), (0.0, 0.62, 1.2)], "canvas")
        return
    for s in (-1, 1):
        g = b.plank(f"roof{s}", 1.5)
        n = (0.035 * s, 0.05)
        a, c = (0.0, ridge), (s * 0.4, 0.73 - (0.015 if s > 0 else 0))
        rows = [[(-0.05 * (s > 0), ridge + 0.055 + 0.035 * (s > 0), z) for z in (0, reach)], [(c[0] + n[0], c[1] + n[1], z) for z in (0, reach)], [(c[0], c[1], z) for z in (0, reach)], [(a[0], a[1] - 0.04, z) for z in (0, reach)]]
        if b.lod == 1:
            rows = rows[:2]
        b.grid(rows, "board", lambda i, j, p, g=g: g(p[2], (0.0, 0.9, 1.0, 0.0)[i]), lambda x, y, z: 1.05, 30, flip=s < 0)
        if b.lod == 0:
            end = [r[1] for r in rows]
            b.poly(end if s < 0 else end[::-1], "board", None, 0.95)
    stick(b, [(0, 0.86, -0.05), (0, 0.88, 1.42)], 0.15, 0.17, "post", (0, 1, 0), 0.0, (False, True), 1.0, key="beam")
    if b.lod == 0:
        stick(b, [(0, 0.3, -0.02), (0, 0.55, 0.16), (0, 0.8, 0.52)], 0.11, 0.12, "post", (0, 0, 1), 0.0, (False, False), 1.05, key="knee")
        # The sheave, a wooden wheel as thick as a hand.
        ring = lambda rad, x: [(x, 0.7 + rad * math.sin(q), 1.2 + rad * math.cos(q)) for q in (k * math.pi / 3 for k in range(6))]
        b.grid([ring(0.13, 0.045), ring(0.13, -0.045)], "post", None, 1.1, 40, True)
        b.poly(ring(0.13, 0.045)[::-1], "post", None, 1.15)
        b.poly(ring(0.13, -0.045), "post", None, 1.15)
    rope = [(x, y, 1.26 + z) for y in (0.42, 0.74) for x, z in ((-0.028, 0.028), (0.028, 0.028), (0.028, -0.028), (-0.028, -0.028))]
    b.grid([rope[:4], rope[4:]], "canvas", None, 0.7, 40, True)
    prof = [(0.1, 0.0), (0.175, 0.07), (0.17, 0.27), (0.07, 0.4), (0.11, 0.47)] if b.lod == 0 else [(0.12, 0.0), (0.18, 0.15), (0.06, 0.45)]
    b.lathe(prof, b.pick(7, 4, 3), "canvas", (0, 0, 1.26), lambda x, y, z: mix(0.8, 1.1, min(1, y / 0.3)) * (0.8 if y > 0.38 and y < 0.42 else 1), 70, 0.3)
    b.poly([(0.1 * math.sin(k * 2 * math.pi / 4), 0.0, 1.26 - 0.1 * math.cos(k * 2 * math.pi / 4)) for k in range(4)][::1], "canvas", None, 0.6)
