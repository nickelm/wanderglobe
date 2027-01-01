"""The guardians of the villages (P-090), at rest beside the way in.

The one of the Celtic realm passes for an old tree: three roots close into one furrowed bole, two
boughs go up into the crown, one longer than the other, and a pale light stands in a hollow of the
trunk. It has no face. The one that wakes and walks is the game's, with a skeleton of its own."""

import math

import numpy as np

from ..lib import mix, part, solid
from .greens import fitted
from .props_common import stick

TAU = 2 * math.pi


def eased(pts, k):
    """A smooth line through points, k pieces between two."""
    p = [np.array(q, float) for q in pts]
    out = []
    for i in range(len(p) - 1):
        a, b, c, d = p[max(i - 1, 0)], p[i], p[i + 1], p[min(i + 2, len(p) - 1)]
        for s in range(k):
            t = s / k
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out + [p[-1]]


def limb(b, pts, radii, key, flutes=0, n=6, k=3, ridge=0.16, twist=0.5, cap=True):
    """Living wood along a line: round, or with `flutes` cords that wind up it and deep furrows
    between them. The ends that lie in other wood stay open."""
    path = eased(pts, k)
    radii = np.interp(np.linspace(0, len(pts) - 1, len(path)), range(len(pts)), radii)
    sides = flutes * b.pick(3, 2, 1) if flutes else n
    sides = max(sides, 3)
    run = [0.0]
    for p, q in zip(path, path[1:]):
        run.append(run[-1] + float(np.linalg.norm(q - p)))
    r = b.rng(key)
    turn = [r.uniform(0, TAU) for _ in range(2)]
    # Per corner of a cord: how far out it stands, and its tone.
    cord = b.pick([(0.0, 0.55), (1.05, 1.0), (1.05, 1.05)], [(0.25, 0.72), (1.08, 1.04)], [(0.8, 0.95)])
    rows, tones = [], {}
    for i, p in enumerate(path):
        t = path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]
        t /= np.linalg.norm(t)
        side = np.array([1.0, 0, 0]) - t * t[0]
        side /= np.linalg.norm(side)
        fore = np.cross(side, t)
        row = []
        for j in range(sides):
            a = TAU * j / sides + twist * run[i] * 0.35
            if flutes:
                out, tone = cord[j % len(cord)]
                size = 1 - 1.6 * ridge * (1 - out) + 0.7 * ridge * math.sin(2.3 * (j // len(cord)) + turn[0] + 0.8 * run[i])
            else:
                size, tone = 1 + ridge * (0.6 * math.sin(3 * a + turn[0] + 0.5 * run[i]) + 0.4 * math.sin(2 * a + turn[1])), 1.0
            q = tuple(p + (side * math.sin(a) + fore * math.cos(a)) * radii[i] * size)
            tones[tuple(round(c, 4) for c in q)] = tone
            row.append(q)
        rows.append(row)
    wood = b.plank(key, run[-1])
    b.grid(rows, "post", lambda i, j, p: wood(run[i], abs(2 * j / sides - 1)),
           lambda x, y, z: tones.get((round(x, 4), round(y, 4), round(z, 4)), 1.0) * (0.95 + 0.12 * b.noise(key, x, y, z, cell=0.4)), b.pick(28, 40, 80), True)
    if cap and b.lod < 2:
        b.poly(rows[-1], "post", None, 0.8, 30, center=tuple(np.mean(rows[-1], axis=0)))


def tuft(b, at, r, key, tone=1.0, flat=0.72):
    """A clump of leaves, darker below."""
    q = b.rng(key)
    turn = [q.uniform(0, TAU) for _ in range(2)]
    lit = tone * q.uniform(0.9, 1.1)
    n, m = b.pick(8, 6, 4), b.pick(4, 3, 2)
    rows = []
    for i in range(m + 1):
        v = math.pi * (i + (0.35 if m == 2 and i == 1 else 0)) / m
        row = []
        for j in range(n):
            a = TAU * (j + 0.5 * (i % 2)) / n
            k = 1 + 0.13 * math.sin(3 * a + turn[0] + 2 * v) + 0.1 * math.sin(5 * v + turn[1] + a)
            y = -math.cos(v) * flat * (0.75 if v < math.pi / 2 else 1)
            s = max(math.sin(v), 1e-3)
            row.append((at[0] + r * k * s * math.sin(a), at[1] + r * k * y, at[2] + r * k * s * math.cos(a)))
        rows.append(row)
    b.grid(rows, "leaf", lambda i, j, p: (0.8 * p[0] + 6, 0.8 * p[1] + 0.3 * p[2] + 2),
           lambda x, y, z: lit * mix(0.62, 1.12, min(1, max(0, (y - at[1]) / (r * flat) * 0.5 + 0.5))), b.pick(75, 70, 60), True)


CROWN = ((-0.05, 8.55, -0.45), (3.5, 2.1, 3.2))


@part("guardian-tree", "prop", (8.2, 11.9, 7.7), (5200, 1100, 220), ground=0.0, pose="ground", anchors={"lamp": (0.07, 4.75, 1.35)},
      solids=[solid((0, 2.6, 0), (1.05, 3.5, 1.0)), solid((-0.8, 0.3, 0.7), (0.65, 0.9, 0.65)), solid((0.95, 0.3, 0.5), (0.65, 0.9, 0.6)), solid((-0.05, 0.3, -1.0), (0.6, 0.9, 0.6))])
@fitted
def guardian_tree(b):
    """About 10 m, over the roofs and under the slender towers. +z is the hollow's side."""
    legs = [((-0.42, 2.4, 0.3), (-0.62, 1.3, 0.45), (-0.85, 0.35, 0.7)), ((0.45, 2.4, 0.25), (0.66, 1.3, 0.35), (0.95, 0.35, 0.5)),
            ((0.0, 2.4, -0.4), (-0.05, 1.3, -0.62), (-0.05, 0.35, -0.95))]
    for s, (hip, knee, foot) in enumerate(legs):
        limb(b, [(hip[0] * 0.3, 3.9, hip[2] * 0.3), hip, knee, foot], [0.5, 0.75, 0.72, 0.68], f"leg{s}", 5, k=b.pick(3, 1, 1), cap=False)
        out = math.atan2(foot[0], foot[2])
        for t in b.pick(range(5), (0, 2, 4), ()):
            a = out - 1.5 + 0.75 * t
            long = (0.95, 1.28, 1.5, 1.24, 0.95)[t]
            dx, dz = math.sin(a), math.cos(a)
            sway = lambda q: 0.12 * math.sin(5 * t + 4 * q)
            # It goes on into the ground, so that it holds on a slope.
            toe = [(foot[0], 0.75, foot[2])] + [(foot[0] + q * long * dx + sway(q) * dz, y, foot[2] + q * long * dz - sway(q) * dx) for q, y in ((0.5, 0.36), (1.0, 0.06), (1.45, -0.5))]
            limb(b, toe, [0.42, 0.3, 0.19, 0.08], f"toe{s}{t}", n=b.pick(5, 3, 3), k=b.pick(2, 1, 1), ridge=0.1, cap=False)
    spine = [(0, 2.3, 0), (-0.05, 3.2, 0), (0.05, 4.3, 0), (0.12, 5.3, 0), (0.05, 6.2, 0), (-0.05, 7.2 if b.lod < 2 else 8.6, 0)]
    limb(b, spine, [0.95, 0.92, 0.95, 1.0, 0.85, 0.5 if b.lod < 2 else 0.35], "bole", 8, k=b.pick(3, 1, 1), ridge=0.17, twist=0.45)
    # The hollow, with a lip of wood grown round it.
    c = (0.07, 4.75, 1.15)
    n = b.pick(12, 8, 5)
    ring = [(c[0] + 0.3 * math.sin(a) * (1 + 0.25 * math.cos(a + 0.6)), c[1] + 0.78 * math.cos(a), c[2]) for a in (-TAU * j / n for j in range(n))][::-1]
    face = np.cross(np.subtract(ring[1], ring[0]), np.subtract(ring[2], ring[1]))
    b.poly(ring if face[2] > 0 else ring[::-1], "pane", None, 1.12, 20)
    if b.lod < 2:
        lip = [(c[0] + 1.32 * (x - c[0]), c[1] + 1.32 * (y - c[1]), c[2] - 0.02) for x, y, _ in ring]
        stick(b, lip + lip[:2], 0.3, 0.42, n=b.pick(6, 4, 4), caps=(False, False), key="lip", tone=0.95)
    # The boughs that are its arms, held up into the crown.
    arms = ([(-0.4, 5.2, 0.1), (-1.1, 6.0, 0.2), (-1.6, 7.0, 0.3), (-2.0, 7.9, 0.3)], [(0.45, 5.5, 0.0), (1.1, 6.2, -0.1), (1.7, 7.1, 0.0), (2.0, 8.0, 0.1)])
    for s, arm in enumerate(arms if b.lod < 2 else ()):
        limb(b, arm, np.linspace(0.5, 0.24, len(arm)), f"arm{s}", 4, k=b.pick(3, 1, 1), ridge=0.15, twist=0.8, cap=False)
    top = np.array((-0.05, 7.2, 0))
    for t in b.pick(range(7), range(0, 7, 2), ()):
        a, q = TAU * t / 7 + 0.3, 2.0 + 0.5 * (t % 2)
        limb(b, [top - (0, 1.2, 0), top + (0.6 * math.cos(a), 0, 0.6 * math.sin(a)), top + (q * math.cos(a), 1.0 + 0.5 * (t % 3), q * math.sin(a) - 0.3)],
             [0.36, 0.26, 0.09], f"bough{t}", n=b.pick(5, 3, 3), k=b.pick(2, 1, 1), ridge=0.1, cap=False)
    # The crown, its tufts strewn evenly over a dome.
    at, size = CROWN
    count = b.pick(34, 17, 9)
    r = b.rng("crown")
    for k in range(count):
        y = 1 - 1.42 * (k + 0.5) / count
        a, q = 2.399 * k + r.uniform(-0.25, 0.25), math.sqrt(max(0, 1 - y * y))
        s = r.uniform(0.75, 1.25) * size[0] * b.pick(0.34, 0.43, 0.6)
        w = b.pick(0.82, 0.78, 0.66)
        tuft(b, (at[0] + size[0] * q * math.cos(a) * w, at[1] + size[1] * y * w, at[2] + size[2] * q * math.sin(a) * w), s, f"tuft{k}", mix(0.72, 1.08, (y + 0.42) / 1.42))
    if b.lod < 2:
        # Moss on the knees, and a few small lamps on cords.
        for t, (_, knee, _) in enumerate(legs):
            tuft(b, (knee[0] * 1.25, knee[1] + 0.35, knee[2] * 1.25), 0.38, f"moss{t}", 0.75, 0.6)
        for t in range(6):
            a = TAU * t / 6 + 0.5
            x, z, y = top[0] + 2.6 * math.cos(a), at[2] + 2.3 * math.sin(a), 6.75 + 0.25 * (t % 3)
            if b.lod == 0:
                stick(b, [(x, y + 1.2, z), (x, y, z)], 0.05, n=3, caps=(False, False), key=f"cord{t}")
            b.lathe([(0.0, -0.15), (0.13, -0.02), (0.1, 0.09), (0.0, 0.14)] if b.lod == 0 else [(0.0, -0.15), (0.13, 0), (0.0, 0.14)], b.pick(6, 4, 3), "pane", (x, y - 0.1, z), 1.12, 80)
