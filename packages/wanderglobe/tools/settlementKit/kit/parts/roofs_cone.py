"""The straw over the inn's round end (group A): a half cone at thatch's pitch.

Its section is thatch.py's: the same reference plane through the wall's top, the same drip and
bell-cast, so that the main roof and the cone read as one skin. The flat side lies at z = 0 and
runs 0.2 m on into the house.
"""

import math

from ..lib import part, smooth, span
from .thatch import DROP, LAP, PITCH, T, V, lift

R = 3.6
C, S = math.cos(PITCH), math.sin(PITCH)
REACH = math.radians(93)


def point(s, n, a):
    """s meters up from the drip, n out of the reference cone, at angle a."""
    q = s - DROP
    r = R - q * C + n * S
    return (r * math.sin(a), q * S + n * C, r * math.cos(a))


def band(b, prof, n, slot="thatch", tone=1.0, crease=70, phase=0.0):
    """Turn a profile [(s, height, tone, v, wobble)] round the cone in n flats."""
    ang = span(-REACH, REACH, n)
    rows, tones = [], []
    for s, h, t, v, w in prof:
        row = []
        for a in ang:
            u = a * (R + 0.8)
            k = b.noise(f"lip{phase}", u, cell=0.55) if b.lod == 0 else 0.0
            row.append(point(s + 0.07 * w * k, h + 0.03 * w * b.noise(f"lump{phase}", u, s, cell=0.8) * (b.lod == 0), a))
            tones.append(t * tone * (1 + (0.1 * b.noise("streak", u, s, cell=0.35) + 0.05 * b.noise("old", u, s, cell=1.3)) * (b.lod == 0)))
        rows.append(row)
    m = len(b.islands)
    # The reeds keep their width at the drip and close up toward the top.
    b.grid(rows, slot, lambda i, j, p: (ang[j] * max(1.2, math.hypot(rows[i][0][0], rows[i][0][2])) + 8, prof[i][3]), 1.0, crease)
    isl = b.islands[m]
    for i, t in enumerate(tones):
        isl.tones[i] = t


@part("thatch-hip-cone", "shell", (8.8, 4.8, 4.4), (360, 90, 24))
def thatch_hip_cone(b):
    r = T / 2
    top = R / C + DROP  # the apex, from the drip
    if b.lod == 2:
        band(b, [(0.1, lift(0.1), 0.85, -0.18, 0), (0.0, T + lift(0), 1.0, 0.0, 0), (1.3, T, 1.0, V(1.3), 0)], 6)
        band(b, [(1.3, T, 1.0, 0, 0), (top + 0.3, T, 1.0, 4.2, 0)], 4)
        return
    if b.lod == 1:
        band(b, [(0.12, lift(0.1), 0.85, -0.18, 0), (-0.02, 0.2, 1.0, 0.0, 0), (0.18, T + lift(0.1), 1.05, V(0.16), 0), (1.35, T, 1.0, V(1.3), 0)], 12)
        band(b, [(1.3, T + 0.07, 1.0, 0, 0), (3.3, T + 0.04, 1.0, 2.1, 0)], 8)
        band(b, [(3.25, T + 0.08, 1.0, 0, 0), (top - 0.75, T + 0.04, 1.0, 2.2, 0)], 6)
        band(b, [(top - 1.1, T + 0.12, 0.95, 0, 0), (top - 0.35, T + 0.2, 1.05, 0.7, 0), (top + 0.3, T + 0.14, 1.0, 1.2, 0)], 4, "ridge")
        return
    nose = [(r + 0.02 + (r + 0.02) * math.cos(math.radians(q)), lift(0.1) + r + r * math.sin(math.radians(q)), t, -0.18 + 0.1 * k, 0.7)
            for k, (q, t) in enumerate(((262, 0.8), (205, 0.95), (150, 1.1), (92, 1.06)))]
    band(b, [(1.0, lift(1.0), 0.72, -1.0, 0)] + nose + [(0.62, T + lift(0.62), 1.0, V(0.6), 0.5), (1.45, T - 0.015, 0.92, V(1.45), 0)], 22)
    # Three courses, each lip hanging over the one below, in fewer flats as the cone narrows.
    for k, (s0, s1, n) in enumerate(((1.35, 2.8, 20), (2.7, 4.15, 14), (4.05, 5.5, 10))):
        band(b, [(s0 - LAP, T + 0.0, 0.8, 0.0, 1), (s0 - 0.01, T + 0.075, 1.1, 0.06, 1), (s1, T - 0.015, 0.95, 1.5, 0)], n, phase=k + 1)
    # The cap: a skirt of ridge straw, tied twice, and a blunt knot.
    band(b, [(top - 1.18, T + 0.0, 0.8, 0.0, 1.2), (top - 1.13, T + 0.1, 1.05, 0.06, 1.2), (top - 0.56, T + 0.07, 0.86, 0.6, 0), (top - 0.3, T + 0.17, 1.05, 0.85, 0),
             (top + 0.12, T + 0.17, 1.0, 1.2, 0)], 7, "ridge", phase=9)
    g = b.plank("withy", 2.4)
    ang = span(-REACH, REACH, 7)
    b.grid([[point(s, h, a) for a in ang] for s, h in ((top - 0.66, T + 0.075), (top - 0.6, T + 0.125), (top - 0.5, T + 0.135))], "post", lambda i, j, p: g(0.28 * j, i / 2), 1.0, 60)
    # The knot's top.
    a = [point(top + 0.12, T + 0.17, q) for q in span(-REACH, REACH, 7)]
    mid = (0.0, a[0][1] + 0.1, -0.02)
    for p, q in zip(a, a[1:]):
        b.poly([p, q, mid], "ridge", lambda p: (p[0] + 1, p[2] + 1), 1.1, 80)
