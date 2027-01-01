"""The guardians of the villages (P-090), at rest beside the way in.

The one of the Celtic realm passes for an old tree: three roots close into one furrowed bole, two
boughs go up into the crown, one longer than the other, and a pale light stands in a hollow of the
trunk. It has no face. The one that wakes and walks is the game's, with a skeleton of its own."""

import math

import numpy as np

from ..lib import mix, painted_block, part, solid
from .greens import fitted
from .props_common import hewn, stick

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


# ---- The mason and the hound --------------------------------------------------------------------


def unhewn(b, key):
    """uv(around, up), both 0..1, on one painted stone, so that no painted joint crosses it."""
    u0, u1, v0 = painted_block(b.rng(f"{key}/paint"))
    return lambda around, up: (mix(u0, u1, abs(2 * around - 1)), v0 + 0.03 + 0.24 * up)


def boulder(b, at, size, key, slot="stone", tone=1.0, cut=(8, 5), rough=0.12, low=0.7, crease=24, top=9.0):
    """An uneven ellipsoid, darker below and level at `top`: a rock, a cushion of turf, a clump of
    moss."""
    q = b.rng(key)
    ph = [q.uniform(0, TAU) for _ in range(3)]
    t = tone * q.uniform(0.93, 1.07)
    n, m = b.pick(cut[0], max(5, cut[0] * 2 // 3), 5), b.pick(cut[1], max(3, cut[1] * 2 // 3), 3)
    rows = []
    for i in range(m + 1):
        v = math.pi * i / m
        row = []
        for j in range(n):
            a = TAU * (j + 0.5 * (i % 2)) / n
            k = 1 + rough * (math.sin(3 * a + ph[0] + 2 * v) + 0.8 * math.sin(4 * v + ph[1] + a) + 0.6 * math.sin(5 * a + ph[2]))
            s = math.sin(v) * k
            row.append((at[0] + size[0] * s * math.sin(a), min(top, at[1] - size[1] * k * math.cos(v)), at[2] + size[2] * s * math.cos(a)))
        rows.append(row)
    face = unhewn(b, key)
    b.grid(rows, slot, (lambda i, j, p: face(j / n, i / m)) if slot == "stone" else (lambda i, j, p: (p[0] + p[2], p[1])),
           lambda x, y, z: t * mix(low, 1.1, min(1, max(0, (y - at[1]) / size[1] * 0.5 + 0.5))), crease, True)


def joint(b, p, q, r0, r1, key, tone=1.0, cut=(7, 3), rough=0.1, crease=26, bulge=0.12):
    """A limb of stone between two joints, round at both ends."""
    p, q = np.array(p, float), np.array(q, float)
    d = q - p
    long = float(np.linalg.norm(d))
    d /= long
    side = np.cross(d, (0, 0, 1) if abs(d[2]) < 0.9 else (1, 0, 0))
    side /= np.linalg.norm(side)
    fore = np.cross(side, d)
    g = b.rng(key)
    ph = [g.uniform(0, TAU) for _ in range(2)]
    n, k = b.pick(cut[0], max(5, cut[0] - 3), 4), b.pick(cut[1], 2, 1)
    ends = b.pick(True, False, False)
    st = ([(-0.62 * r0, 0.45)] if ends else []) + [(-0.25 * r0, 0.88)] + [(long * i / k, 1.0) for i in range(k + 1)] + [(long + 0.25 * r1, 0.88)] + ([(long + 0.62 * r1, 0.45)] if ends else [])
    rows = []
    for i, (h, w) in enumerate(st):
        t = min(1, max(0, h / long))
        r = mix(r0, r1, t) * (1 + bulge * math.sin(math.pi * t)) * w
        at = p + d * h
        row = []
        for j in range(n):
            a = TAU * (j + 0.5 * (i % 2)) / n
            row.append(tuple(at + (side * math.sin(a) + fore * math.cos(a)) * r * (1 + rough * (math.sin(3 * a + ph[0] + 1.7 * i) + 0.6 * math.sin(2 * a + ph[1] - i)))))
        rows.append(row)
    face = unhewn(b, key)
    b.grid(rows, "stone", lambda i, j, _: face(j / n, i / (len(st) - 1)), lambda x, y, z: tone * (0.95 + 0.1 * b.noise(key, x, y, z, cell=0.5)), crease, True)
    for ring, c in ((rows[0][::-1], p - d * 0.72 * r0), (rows[-1], q + d * 0.72 * r1)):
        b.poly(ring, "stone", lambda _: face(0.5, 0.5), tone * 0.92, crease, center=tuple(c))


def pine(b, at, high, key):
    """A small pine that took root there."""
    stick(b, [at, (at[0] + 0.08, at[1] + high, at[2])], 0.16, n=b.pick(5, 3, 3), taper=0.3, caps=(False, False), key=key)
    n, tiers = b.pick(8, 6, 4), b.pick(4, 3, 2)
    for i in range(tiers):
        f = i / max(1, tiers - 1)
        y, r = at[1] + high * mix(0.3, 0.9, f), high * mix(0.3, 0.12, f)
        ring = [(at[0] + 0.05 + r * math.sin(TAU * j / n) * (1 + 0.12 * (j % 2)), y - 0.1 * (j % 2), at[2] + r * math.cos(TAU * j / n) * (1 + 0.12 * (j % 2))) for j in range(n)]
        b.poly(ring, "leaf", None, mix(0.75, 1.1, f), 20, center=(at[0] + 0.06, y + high * mix(0.32, 0.38, 1 - f), at[2]))
        b.poly(ring[::-1], "leaf", None, 0.45, 20, center=(at[0] + 0.05, y + 0.05, at[2]))


@part("guardian-mason", "prop", (7.2, 7.8, 6.6), (3500, 1600, 700), ground=0.0, pose="ground",
      solids=[solid((0, 1.9, -1.3), (2.4, 2.6, 1.4)), solid((0, 1.6, 0.9), (2.5, 1.9, 1.3)), solid((-2.2, 0.45, 2.55), (0.75, 0.8, 1.0))])
@fitted
def guardian_mason(b):
    """The Norse realm's: a mountain's giant who built the wall and stayed. He sits bowed with his
    arms on his knees, and is a heap of boulders with turf and two small pines. +z is his front."""
    z = -1.0
    at = lambda x, y, q: (x, y, q + z)
    # Seat and heels go on into the ground, so that he sits on a slope.
    boulder(b, at(0, 0.6, -0.7), (1.6, 1.65, 1.35), "seat", tone=0.9)
    boulder(b, at(0, 1.9, -0.45), (1.75, 1.25, 1.45), "belly")
    boulder(b, at(0, 3.05, 0.05), (2.25, 1.45, 1.6), "chest", cut=(10, 6))
    for s, k in ((-1, 0), (1, 1)):
        shoulder, elbow, hand = at(s * 1.9, 3.4, 0.35), at(s * 2.45, 1.85, 1.35), at(s * 0.95, 1.35 + 0.05 * k, 2.72)
        hip, knee, foot = at(s * 0.9, 1.0, 0), at(s * 1.3, 2.52, 1.72), at(s * 1.35, 0.4, 2.12)
        boulder(b, shoulder, (1.05, 0.95, 1.0), f"shoulder{k}")
        joint(b, shoulder, elbow, 0.72, 0.62, f"arm{k}")
        joint(b, elbow, hand, 0.7, 0.55, f"fore{k}", 1.03)
        boulder(b, hand, (0.72, 0.62, 0.68), f"hand{k}", cut=(7, 5), rough=0.14)
        joint(b, hip, knee, 0.9, 0.75, f"thigh{k}")
        joint(b, knee, foot, 0.78, 0.72, f"shin{k}", 0.97)
        if b.lod < 2:
            boulder(b, knee, (0.85, 0.78, 0.85), f"knee{k}", cut=(7, 5))
        boulder(b, (foot[0], -0.1, foot[2] + 0.35), (0.95, 1.05, 1.25), f"foot{k}", tone=0.9)
    head = np.array(at(0, 3.1, 2.0))
    joint(b, at(0, 3.95, 0.45), tuple(head), 0.95, 0.8, "neck")
    boulder(b, tuple(head), (0.92, 0.98, 0.92), "head", rough=0.07)
    boulder(b, tuple(head + (0, 0.3, 0.72)), (0.86, 0.24, 0.36), "brow", rough=0.08, low=0.9)
    joint(b, tuple(head + (0, 0.12, 0.92)), tuple(head + (0, -0.3, 1.12)), 0.17, 0.25, "nose", 1.08, cut=(6, 2), rough=0.05)
    if b.lod == 0:
        for s in (-1, 1):
            boulder(b, tuple(head + (s * 0.36, 0.05, 0.8)), (0.2, 0.07, 0.12), f"lid{s}", tone=0.75, cut=(6, 4), rough=0.03)
    moss = ((-0.5, -0.5, 0.55, 0.36), (0.5, -0.5, 0.55, 0.36), (-0.22, -0.85, 0.72, 0.4), (0.25, -0.82, 0.7, 0.4), (0, -1.25, 0.68, 0.36), (0.05, -1.6, 0.6, 0.24))
    for i, (x, y, q, r) in enumerate(moss if b.lod < 2 else moss[2:5]):
        boulder(b, tuple(head + (x, y, q)), (r, r * 1.15, r * 0.8), f"moss{i}", "leaf", 0.8, (7, 4), 0.1, 0.6)
    chest = np.array(at(0, 3.05, 0.05))
    turf = ((0, 1.15, -0.45, 2.05, 0.5, 1.5), (-1.5, 0.85, -0.1, 1.25, 0.42, 1.1), (1.55, 0.85, -0.1, 1.25, 0.42, 1.1),
            (0, -0.2, -1.45, 2.0, 1.35, 0.8), (1.3, -1.1, -1.0, 1.2, 1.0, 0.8), (-1.4, -1.2, -1.0, 1.2, 0.9, 0.8))
    for i, (x, y, q, rx, ry, rz) in enumerate(turf if b.lod < 2 else turf[:4]):
        boulder(b, tuple(chest + (x, y, q)), (rx, ry, rz), f"turf{i}", "turf", 1.0, (9, 4), 0.09, 0.6)
    boulder(b, tuple(head + (0, 0.72, -0.15)), (0.8, 0.32, 0.75), "cap", "turf", 0.95, (9, 4), 0.1, 0.6)
    pine(b, tuple(chest + (-1.55, 1.15, -0.25)), 2.1, "pine0")
    pine(b, tuple(chest + (0.9, 1.25, -0.7)), 1.3, "pine1")
    if b.lod < 2:
        for i, (x, q, r) in enumerate(((2.75, 2.1, 0.62), (3.0, 3.05, 0.34), (-3.0, 0.1, 0.72), (0.35, 3.75, 0.36))):
            boulder(b, at(x, -0.1, q), (r * 1.15, r * 0.5 + 0.55, r), f"loose{i}", cut=(6, 4))
    # His maul, a squared block on an ash pole, half sunk where he laid it down.
    stick(b, [(-2.2, 0.42, 2.55), (0.9, 0.2, 2.95)], 0.26, n=b.pick(7, 4, 3), key="pole")
    hewn(b, (-2.2, -0.95, 2.55), (1.15, 2.0, 1.8), "stone", "maul", 0.12, 0.03, 1.05)


@part("guardian-hound", "prop", (5.0, 5.1, 7.8), (3600, 1500, 550), ground=0.0, pose="ground",
      solids=[solid((0, 0.3, 0.05), (1.75, 0.75, 3.2)), solid((0, 1.7, -0.6), (1.15, 0.85, 2.1)), solid((0, 2.7, 1.9), (0.6, 0.95, 1.2))])
@fitted
def guardian_hound(b):
    """The English realm's: a great hound at rest on a rough slab, a carving worn by rain, with
    a broad head on a thick neck, a short snout, pricked ears and moss on its back: more wolf than
    greyhound, so that nothing of it recalls a jackal. +z is its front."""
    T = 0.86
    limb_ = lambda p, q, r, s, key, **o: joint(b, p, q, r, s, key, T, cut=(8, o.pop("k", 3)), rough=0.03, **o)
    lump = lambda p, size, key, cut=(7, 4), tone=T: boulder(b, p, size, key, tone=tone, cut=cut, rough=0.035, low=0.8)
    # The slab goes on into the ground.
    boulder(b, (0, 0.1, 0.2), (2.0, 1.35, 3.8), "slab", cut=(12, 7), rough=0.05, top=1.04)
    if b.lod < 2:
        boulder(b, (1.75, 0.05, 2.5), (0.6, 0.55, 0.5), "slab1")
        boulder(b, (-1.85, 0.05, -1.9), (0.7, 0.6, 0.6), "slab2")
    rump, loin, chest, neck, head, nose = (0, 1.75, -1.75), (0, 1.8, -0.6), (0, 1.95, 0.75), (0, 2.9, 1.45), (0, 3.25, 1.8), (0, 2.93, 2.8)
    limb_(rump, loin, 0.88, 0.78, "back0")
    limb_(loin, chest, 0.8, 0.98, "back1")
    limb_((0, 2.1, 0.85), neck, 0.98, 0.74, "neck")
    for s in (-1, 1):
        limb_((s * 0.62, 1.8, 0.8), (s * 0.78, 1.32, 0.95), 0.5, 0.36, f"fore{s}")
        limb_((s * 0.78, 1.3, 0.9), (s * 0.62, 1.28, 2.5), 0.34, 0.26, f"arm{s}", bulge=0)
        lump((s * 0.62, 1.25, 2.75), (0.34, 0.25, 0.5), f"paw{s}")
        limb_((s * 0.6, 1.8, -1.7), (s * 1.0, 1.7, -0.75), 0.7, 0.42, f"haunch{s}")
        limb_((s * 1.0, 1.35, -0.8), (s * 0.98, 1.25, -1.9), 0.3, 0.25, f"hock{s}", bulge=0)
        lump((s * 1.0, 1.25, -0.45), (0.3, 0.24, 0.48), f"foot{s}")
    tail = [(0, 1.7, -2.4), (0.5, 1.35, -2.75), (1.15, 1.25, -2.4), (1.3, 1.25, -1.6)]
    for i in range(3 if b.lod < 2 else 0):
        limb_(tail[i], tail[i + 1], (0.3, 0.27, 0.2)[i], (0.27, 0.2, 0.1)[i], f"tail{i}", bulge=0)
    h, n = np.array(head, float), np.array(nose, float)
    d = (n - h) / np.linalg.norm(n - h)
    up = np.cross(d, (1, 0, 0))
    up = up / np.linalg.norm(up) * (1 if up[1] > 0 else -1)
    lump(head, (0.72, 0.58, 0.7), "skull", (10, 6))
    limb_(tuple(h + d * 0.35 - up * 0.08), tuple(n), 0.43, 0.31, "muzzle", bulge=0)
    lump(tuple(n + d * 0.14 + up * 0.14), (0.2, 0.15, 0.14), "nose", tone=T * 0.6)
    if b.lod < 2:
        limb_(tuple(h + d * 0.15 - up * 0.3), tuple(n - d * 0.16 - up * 0.17), 0.4, 0.24, "jaw", bulge=0, k=2)
    for s in (-1, 1):
        if b.lod < 2:
            limb_(tuple(h - up * 0.1 + d * 0.1 + np.array((s * 0.36, 0, 0))), tuple(h - up * 0.55 - d * 0.45 + np.array((s * 0.62, 0, 0))), 0.42, 0.3, f"ruff{s}", bulge=0, k=2)
            lump(tuple(h + d * 0.44 + up * 0.3 + np.array((s * 0.26, 0, 0))), (0.25, 0.13, 0.2), f"brow{s}", (6, 4))
        # A short ear, as thick as it is wide at its root, stands up and a little out; worn blunt.
        root = h + np.array((s * 0.46, 0.26, -0.1))
        tip = root + np.array((s * 0.2, 0.56, 0.04))
        rows = []
        for t, wide_, thick in b.pick(((0, 0.36, 0.26), (0.4, 0.31, 0.21), (0.78, 0.2, 0.14), (1.0, 0.09, 0.07)), ((0, 0.36, 0.26), (0.6, 0.26, 0.17), (1.0, 0.09, 0.07)), ((0, 0.36, 0.26), (1.0, 0.12, 0.08))):
            c = root * (1 - t) + tip * t
            # Turned a little outward; its front is hollow.
            ring = []
            for q in (TAU * j / 6 for j in range(6)):
                x, z = wide_ * math.cos(q), -thick * math.sin(q) * (0.25 if math.sin(q) < 0 else 1)
                a = -s * 0.35
                ring.append(tuple(c + np.array((x * math.cos(a) - z * math.sin(a), 0, x * math.sin(a) + z * math.cos(a)))))
            rows.append(ring)
        face = unhewn(b, f"ear{s}")
        b.grid(rows, "stone", lambda i, j, _: face(j / 6, i / (len(rows) - 1)), lambda x, y, z, c=root[2]: T * (0.68 if z > c + 0.02 else 0.95), 30, True)
        b.poly(rows[-1], "stone", lambda _: face(0.5, 1), T, 30)
        if b.lod == 0:
            lump(tuple(h + d * 0.58 + up * 0.13 + np.array((s * 0.34, 0, 0))), (0.11, 0.06, 0.09), f"eye{s}", (6, 4), T * 0.5)
    # A rough coat, worn down: locks that lie back along neck, back, flanks and haunches.
    spine = [np.array(p, float) for p in (neck, (0, 2.3, 0.95), chest, loin, rump)]
    wide = (0.82, 0.98, 0.98, 0.8, 0.88)
    r = b.rng("coat")
    hair = unhewn(b, "coat")
    for i in range(90):
        t, a, long, w, lit = r.uniform(0, 3.999), r.uniform(-1.9, 1.9), r.uniform(0.45, 0.8), r.uniform(0.13, 0.22), r.uniform(0.85, 1.15)
        if i >= b.pick(90, 30, 0):
            continue
        k = int(t)
        f = t - k
        out = np.array((math.sin(a), math.cos(a), 0))
        c = spine[k] * (1 - f) + spine[k + 1] * f + out * (wide[k] * (1 - f) + wide[k + 1] * f) * 0.88
        v = out * 0.45 + np.array((0, -0.35, -1.0))
        v /= np.linalg.norm(v)
        u = np.cross(v, (0, 1, 0))
        u /= np.linalg.norm(u)
        o = np.cross(u, v)
        ring = [tuple(c + u * w), tuple(c + o * w * 0.7), tuple(c - u * w), tuple(c - o * w * 0.7)]
        if np.dot(np.cross(np.subtract(ring[1], ring[0]), np.subtract(ring[2], ring[0])), v) < 0:
            ring = ring[::-1]
        b.poly(ring, "stone", lambda _: hair(0.3, 0.5), T * lit, 20, center=tuple(c + v * long * (1.15 if t < 1.6 else 0.85)))
    for i, (x, y, z, a) in enumerate(((0.2, 2.62, -0.9, 0.55), (-0.45, 2.5, 0.2, 0.4), (1.05, 1.04, 1.7, 0.35), (-0.85, 1.04, -2.3, 0.42), (0.1, 2.6, -1.9, 0.35))):
        boulder(b, (x, y, z), (a, 0.1, a * 0.8), f"moss{i}", "leaf", 0.8, (7, 3), 0.12)
