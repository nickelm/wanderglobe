"""The inn's double chimney and the smith's hearth (group B)."""

import math

import numpy as np

from ..lib import mix, painted_block, part, segment_arch, smooth, solid, span
from .chimneys import ring_


def courses_of(b, r, courses, center, y0, u, first=0, foot=None, top_tone=0.9):
    """One skin of stone round a stack: courses of (height, half width, half depth) from y0 up, each
    laid a little askew, with a joint drawn in under it. Returns the height it ends at."""

    def ring(y, hw, hd, turn=0.0, dx=0.0, dz=0.0, tilt=0.0):
        cx, cz = center(y)
        c, s = math.cos(turn), math.sin(turn)
        return [(cx + dx + x * c + z * s, y + tilt * x, cz + dz - x * s + z * c) for x, z in ((-hw, hd), (hw, hd), (hw, -hd), (-hw, -hd))]

    rows, tones, vs, y = [], [], [], y0
    if foot is not None:
        rows, tones, vs = [ring(foot, courses[0][1] - 0.02, courses[0][2] - 0.02)], [0.8], [1.5 + 0.3 * first - (y0 - foot)]
    for k, (h, hw, hd) in enumerate(courses):
        turn, dx, dz, tilt = (r.uniform(-q, q) for q in (0.055, 0.022, 0.02, 0.02))
        t, e = r.uniform(0.84, 1.14), 0.045
        jw, jd = (min(p, q) - e for p, q in zip((hw, hd), courses[k - 1][1:] if k else (hw, hd)))
        v = 1.5 + 0.3 * (first + k)
        rows += [ring(y, jw, jd, turn / 2), ring(y + 0.045, hw, hd, turn, dx, dz, tilt), ring(y + h - 0.05, hw - 0.01, hd - 0.01, turn, dx, dz, tilt)]
        tones += [0.72, t, t * 1.06]
        vs += [v, v + 0.045, v + 0.25]
        y += h
    rows.append(ring(y, courses[-1][1] - 0.05, courses[-1][2] - 0.05))
    tones.append(top_tone)
    vs.append(vs[-1] + 0.05)
    flat = {tuple(np.round(p, 5)): t for row, t in zip(rows, tones) for p in row}
    b.grid(rows, "stone", lambda i, j, p: (u[j], vs[i]), lambda *p: flat[tuple(np.round(p, 5))], 40, True)
    b.poly(rows[-1], "stone", None, 0.35)
    return y


def lid(b, r, at, hw, hd, rz, ry, thick=0.11, lift=0.2):
    """A slab on two stones keeps the rain out of a flue."""
    cx, y, cz = at
    for s in (-1, 1):
        b.box((cx + s * hw * 0.56, y + lift / 2 - 0.02, cz), (0.14, lift + 0.03, hd * 1.35), "stone", 0.75, drop=("-y", "+y"))
    with b.at((cx, y + lift, cz), rz=rz, ry=ry):
        rows = [ring_(0, hw * 0.92, hd * 0.9), ring_(0.035, hw, hd), ring_(thick, hw * 0.93, hd * 0.92)]
        u0, u1, v0 = painted_block(r, 0.7)
        b.grid(rows, "stone", lambda i, j, p: (mix(u0, u1, j % 2), v0 + 0.05 + 0.07 * i), 0.95, 60, True)
        b.poly(rows[-1], "stone", lambda p: (mix(u0, u1, p[0] + 0.5), v0 + 0.15 + 0.28 * p[2]), 1.1)
        b.poly(rows[0][::-1], "stone", None, 0.4)


@part("chimney-twin", "detail", (1.8, 3.5, 1.1), (320, 80, 18), pose="ridge", anchors={"smoke": (-0.56, 3.3, 0.0)},
      solids=[solid((0, 0.0, 0), (0.92, 1.5, 0.56)), solid((0, 2.4, 0), (0.92, 0.9, 0.45))])
def chimney_twin(b):
    """Two flues on one broad stack: the kitchen's stands tall, the common room's leans away from it."""
    base = [(0.36, 0.9, 0.54), (0.3, 0.88, 0.525), (0.27, 0.9, 0.535), (0.2, 0.95, 0.575)]
    tall = [(0.33, 0.37, 0.39), (0.27, 0.36, 0.37), (0.36, 0.35, 0.365), (0.28, 0.345, 0.355), (0.32, 0.34, 0.35), (0.19, 0.41, 0.42)]
    short = [(0.3, 0.35, 0.37), (0.34, 0.33, 0.35), (0.27, 0.325, 0.345), (0.18, 0.395, 0.41)]
    c0 = lambda y: (0.0, 0.0)
    c1 = lambda y: (-0.46 - 0.1 * smooth(1.0, 2.2, y) + 0.03 * smooth(2.2, 2.9, y), 0.03 * smooth(1.2, 2.8, y))
    c2 = lambda y: (0.45 + 0.11 * smooth(1.0, 2.1, y), -0.05 * smooth(1.1, 2.1, y))
    y0 = -0.08
    y1 = y0 + sum(c[0] for c in base)
    t1, t2 = (y1 - 0.02 + sum(c[0] for c in f) for f in (tall, short))
    if b.lod == 0:
        r = b.rng("courses")
        courses_of(b, r, base, c0, y0, [0, 1.75, 2.8, 4.55, 5.6], 0, -1.5, 2.4)
        courses_of(b, r, tall, c1, y1 - 0.02, [0.2, 0.92, 1.68, 2.4, 3.16], 4)
        courses_of(b, r, short, c2, y1 - 0.02, [1.1, 1.78, 2.5, 3.18, 3.9], 4)
        lid(b, r, (c1(t1)[0], t1, c1(t1)[1]), 0.46, 0.44, 0.07, -0.1)
        lid(b, r, (c2(t2)[0] + 0.02, t2, c2(t2)[1]), 0.45, 0.43, -0.13, 0.14, 0.1, 0.15)
        # Single stones that stand out of their course.
        for k, (y, x, z, w, h, side) in enumerate(((-0.08, -0.4, 0.54, 0.62, 0.36, 0), (0.28, 0.42, 0.525, 0.58, 0.3, 0), (0.58, -0.2, 0.535, 0.5, 0.27, 0),
                                                   (0.28, 0.0, 0.88, 0.5, 0.3, 1), (1.62, 0.0, 0.0, 0.4, 0.36, 2))):
            q = lambda: r.uniform(-0.02, 0.02)
            ry = (0, math.pi / 2, 0)[side]
            pos = ((0, y, 0), (0, y, 0), (c1(y)[0], y, c1(y)[1]))[side]
            off = z if side != 2 else 0.365
            with b.at(pos, ry=ry):
                cell = [(x - w / 2 + q(), 0.01), (x + w / 2 + q(), 0.01), (x + w / 2 + q(), h - 0.01), (x - w / 2 + q(), h - 0.01)]
                b.stones([cell], lambda a, c, d, off=off: (a, c, off + d), height=0.045, inset=0.05, joint=-0.04, key=f"proud{k}", whole=True)
        return
    ring = lambda c, y, hw, hd: [(c(y)[0] + x, y, c(y)[1] + z) for x, z in ((-hw, hd), (hw, hd), (hw, -hd), (-hw, -hd))]
    if b.lod == 1:
        b.grid([ring(c0, y, w, d) for y, w, d in ((-1.5, 0.89, 0.53), (0.84, 0.89, 0.53), (0.88, 0.955, 0.58), (y1, 0.93, 0.56))], "stone", None, 1.0, 40, True)
        b.poly(ring(c0, y1, 0.93, 0.56), "stone", None, 1.05)
        for c, t, (hw, hd), lh in ((c1, t1, (0.355, 0.37), 0.31), (c2, t2, (0.335, 0.355), 0.25)):
            m = (y1 + t) / 2
            b.grid([ring(c, y1, hw, hd), ring(c, m, hw, hd), ring(c, t, hw + 0.04, hd + 0.04)], "stone", None, 1.0, 40, True)
            b.poly(ring(c, t, hw, hd), "stone", None, 0.4)
            b.box((c(t)[0], t + lh - 0.05, c(t)[1]), (0.92, 0.12, 0.86), "stone")
            b.box((c(t)[0], t + lh / 2 - 0.05, c(t)[1]), (0.6, lh, 0.6), "stone", 0.45, drop=("-y", "+y", "-z", "+z"))
        return
    b.grid([ring(c0, -1.5, 0.92, 0.55), ring(c0, y1, 0.98, 0.575)], "stone", None, 1.0, 40, True)
    for c, t in ((c1, t1 + 0.32), (c2, t2 + 0.26)):
        # The backs of the flues are left to their fronts and lids.
        b.grid([ring(c, y1, 0.36, 0.38), ring(c, t, 0.44, 0.42)], "stone", None, 0.95, 40, True)
        b.poly(ring(c, t, 0.44, 0.42)[:3], "stone")


@part("forge-hood", "shell", (2.4, 3.6, 1.8), (260, 64, 16), ground=0.0, anchors={"smoke": (0.05, 3.7, 0.7), "lamp": (0.0, 1.05, 1.15)},
      solids=[solid((0, 0.9, 0.86), (1.22, 0.9, 0.86)), solid((0, 2.7, 0.62), (0.75, 0.9, 0.6))])
def forge_hood(b):
    """The smith's hearth against the wall: two stone cheeks, a low arch, the fire, and a hood that
    shrugs its shoulders into a stubby stack."""
    W, IN, Z, H = 1.2, 0.72, 1.62, 1.72
    r = b.rng("stones")
    uv = lambda p: (p[0] + p[2] + 1.2, p[1])
    wear = lambda x, y, z: 0.78 + 0.22 * smooth(0.0, 0.5, y)
    if b.lod == 2:
        b.grid([[(-W, y, 0), (-W, y, Z), (W, y, Z), (W, y, 0)] for y in (0.0, H)], "stone", None, 0.95, 30)
        b.grid([[(-W - 0.04, H, 0), (-W - 0.04, H, Z + 0.05), (W + 0.04, H, Z + 0.05), (W + 0.04, H, 0)], [(-0.42, 3.57, 0), (-0.42, 3.57, 0.95), (0.62, 3.57, 0.95), (0.62, 3.57, 0)]], "stone", None, 1.0, 30)
        b.poly([(-0.7, 0.85, Z + 0.01), (0.7, 0.85, Z + 0.01), (0.5, 1.5, Z + 0.01), (-0.5, 1.5, Z + 0.01)], "earth", None, 0.4)
        b.poly([(-0.4, 0.85, Z + 0.02), (0.4, 0.85, Z + 0.02), (0.0, 1.15, Z + 0.02)], "pane", None, (1.2, 0.62, 0.24), ao=0)
        return
    ys = b.pick((0.0, 0.6, 1.2, H), (0.0, H), ())
    for s in (-1, 1):
        plan = [(s * W, 0.0), (s * (W + 0.015), Z), (s * IN, Z), (s * (IN + 0.03), 0.4)]
        q = lambda: r.uniform(-0.018, 0.018) if b.lod == 0 else 0.0
        rows = [[(x + (q() if 0 < y < H else 0), y, z) for x, z in plan] for y in ys]
        b.grid(rows, "stone", lambda i, j, p: uv(p), wear, 40, flip=s > 0)
    # The hearth, its worn lip and the sooty back.
    n = b.pick(3, 2, 1)
    xs = span(-IN - 0.02, IN + 0.02, n)
    b.grid([[(x, 0.0, 1.5) for x in xs], [(x, 0.76, 1.53) for x in xs], [(x, 0.82, 1.48) for x in xs], [(x, 0.82, 0.4) for x in xs]], "stone",
           lambda i, j, p: (p[0] + 1.2, p[1] + (1.5 - p[2])), lambda x, y, z: wear(x, y, z) * (0.5 if z < 0.5 else 1.05 if y > 0.8 else 1.0), 40)
    b.grid([[(x, y, 0.42) for x in xs] for y in (0.8, H)], "earth", None, 0.32)
    # The arch: big voussoirs, the middle one dropped a finger's breadth.
    m = b.pick(5, 3, 1)
    lo, hi = segment_arch(IN + 0.02, 1.3, 1.52, m), segment_arch(IN + 0.02, 1.3, 1.52, m)
    top = [(x * 1.02, H + 0.0) for x, _ in hi]
    if b.lod == 0:
        cells = [[lo[k], lo[k + 1], top[k + 1], top[k]] for k in range(m)]
        cells[m // 2] = [(p[0], p[1] - 0.035 if i < 2 else p[1]) for i, p in enumerate(cells[m // 2])]
        b.stones(cells, lambda a, c, h: (a, c, Z - 0.03 + h), height=0.06, inset=0.03, joint=0.0, key="arch", whole=True)
    else:
        b.grid([[(x, y, Z) for x, y in lo], [(x, y, Z) for x, y in top]], "stone", lambda i, j, p: uv(p), 1.0)
    b.grid([[(x, y, 0.42) for x, y in lo], [(x, y, Z - 0.02) for x, y in lo]], "stone", None, 0.35, flip=True)
    # The hood: a string course, two easy slopes, and the stack leaning on the gable.
    cols = b.pick((-1, -0.5, 0, 0.5, 1), (-1, -0.34, 0.34, 1), ())
    prof = [(H - 0.02, W - 0.02, Z - 0.02, 0.0, 0.8), (H + 0.03, W + 0.05, Z + 0.07, 0.0, 1.05), (H + 0.16, W + 0.04, Z + 0.06, 0.0, 1.1), (H + 0.2, W - 0.05, Z - 0.04, 0.0, 0.8),
            (2.3, 0.8, 1.26, 0.05, 1.0), (2.8, 0.52, 0.95, 0.12, 0.95), (3.36, 0.47, 0.9, 0.09, 1.0)]
    if b.lod == 1:
        prof = [prof[1], prof[3], prof[5], prof[6]]
    jog = lambda k, c: b.rng(f"hood{k}/{c}").uniform(-0.022, 0.022) if b.lod == 0 and k > 3 else 0.0
    face, sides, tone, vs = [], {-1: [], 1: []}, {}, [0.0]
    for p, q in zip(prof, prof[1:]):
        vs.append(vs[-1] + math.hypot(q[0] - p[0], q[2] - p[2]))
    for k, (y, hw, d, cx, t) in enumerate(prof):
        face.append([(cx + hw * c, y + (jog(k, c) if abs(c) < 1 else 0.0), d) for c in cols])
        for s in (-1, 1):
            edge = face[-1][0 if s < 0 else -1]
            sides[s].append([(edge[0], edge[1], 0.0), edge][::-s])
        for p in face[-1] + sides[-1][-1] + sides[1][-1]:
            tone[tuple(round(q, 5) for q in p)] = t
    shade = lambda x, y, z: tone[(round(x, 5), round(y, 5), round(z, 5))]
    b.grid(face, "stone", lambda i, j, p: (p[0] + 1.2, vs[i]), shade, 40)
    for s in (-1, 1):
        b.grid(sides[s], "stone", lambda i, j, p, s=s: (0.6 + s * p[2] * -1 + (2.4 if s > 0 else 0), vs[i]), shade, 40)
    # A slab on the stack, and the smoke hole in it.
    xs, z1 = (-0.46, 0.1, 0.66), 0.99
    top = [[(x, 3.49, z) for x in xs] for z in (z1, 0.0)]
    b.grid([[(x, 3.34, z1) for x in xs], [(x + 0.01, 3.46, z1 + 0.01) for x in xs], *top], "stone", lambda i, j, p: (p[0] + 0.9, (0.02, 0.15, 0.3, 0.55)[i]), 1.02, 40)
    for s in (-1, 1):
        x = xs[0] if s < 0 else xs[-1]
        b.grid([[(x, y, z) for z in ((0.0, z1) if s < 0 else (z1, 0.0))] for y in (3.34, 3.48)], "stone", None, 0.95)
    hole = [(-0.14, 0.72), (0.34, 0.74), (0.36, 0.26), (-0.12, 0.24)]
    b.grid([[(x, y, z) for x, z in hole] for y in (3.47, 3.6)], "stone", None, 0.8, 40, True)
    b.poly([(x, 3.6, z) for x, z in hole], "earth", None, 0.3)
    # Coals, banked round a hot heart.
    coal = [(-0.5, 0.05), (-0.16, 0.3), (0.3, 0.33), (0.44, -0.04), (0.16, -0.3), (-0.26, -0.24)]
    b.poly([(x, 0.81, 1.05 + z) for x, z in coal], "earth", None, 0.45, 80, center=(0.02, 0.98, 1.05))
    b.poly([(x * 0.62, 0.89, 1.08 + z * 0.62) for x, z in coal], "pane", None, lambda x, y, z: (1.25, 0.66, 0.24) if y > 0.95 else (1.1, 0.4, 0.14), 80, center=(0.06, 1.02, 1.12), ao=0)
    if b.lod == 0:
        # Quoins and a few boulders that stand out of the cheeks.
        for k, (x, y, w, h, side) in enumerate(((-0.95, 0.02, 0.46, 0.34, 0), (0.97, 0.36, 0.44, 0.3, 0), (-0.98, 0.74, 0.4, 0.28, 0), (0.95, 1.06, 0.46, 0.32, 0), (0.93, 0.02, 0.42, 0.3, 0),
                                                (0.55, 0.05, 0.6, 0.36, 1), (1.1, 0.6, 0.55, 0.34, 1), (0.5, 1.1, 0.5, 0.3, 1), (0.6, 0.35, 0.62, 0.34, -1), (1.05, 0.95, 0.55, 0.36, -1))):
            j = lambda: r.uniform(-0.02, 0.02)
            cell = [(x - w / 2 + j(), y), (x + w / 2 + j(), y + j()), (x + w / 2 + j(), y + h + j()), (x - w / 2 + j(), y + h)]
            if side == 0:
                put = lambda a, c, h: (a, c, Z + h)
            elif side > 0:
                put = lambda a, c, h: (W + 0.01 + h, c, Z - a)
            else:
                put = lambda a, c, h: (-W - 0.01 - h, c, a)
            b.stones([cell], put, height=0.05, inset=0.05, joint=-0.03, key=f"q{k}", whole=True)
