"""Chimneys (group B). y = 0 is where the roof's reference planes meet; the shaft goes 1.5 m down."""

import math

import numpy as np

from ..lib import mix, painted_block, part, smooth, solid


@part("chimney-rubble", "detail", (1.1, 2.7, 0.9), (220, 60, 14), pose="ridge", anchors={"smoke": (0.13, 2.5, 0.0)},
      solids=[solid((0.05, 0.45, 0), (0.55, 1.95, 0.46))])
def chimney_rubble(b):
    """Slabs of fieldstone, each laid a little askew, that lean one way and then think better of it.

    A lid on two stones keeps the rain out.
    """
    r = b.rng("courses")
    # (height, half width, half depth) of each course from the roof up; a step in at the shoulder.
    courses = [(0.36, 0.56, 0.47), (0.27, 0.545, 0.455), (0.3, 0.55, 0.46), (0.21, 0.5, 0.41), (0.33, 0.435, 0.355),
               (0.25, 0.425, 0.345), (0.3, 0.42, 0.34), (0.2, 0.485, 0.405)]
    center = lambda y: (0.15 * smooth(-0.2, 1.25, y) - 0.05 * smooth(1.2, 2.2, y), 0.05 * smooth(0.5, 2.0, y))

    def ring(y, hw, hd, turn, dx=0.0, dz=0.0, tilt=0.0):
        cx, cz = center(y)
        c, s = math.cos(turn), math.sin(turn)
        # Counterclockwise from above, starting at the front left, so that faces look outward.
        return [(cx + dx + x * c + z * s, y + tilt * x, cz + dz - x * s + z * c) for x, z in ((-hw, hd), (hw, hd), (hw, -hd), (-hw, -hd))]

    y = -0.08
    if b.lod == 0:
        # One skin from the hidden shaft to the cap: the joints are drawn in, never open.
        rows, tones, vs = [ring(-1.5, 0.52, 0.43, 0)], [0.8], [0.0]
        for k, (h, hw, hd) in enumerate(courses):
            turn, dx, dz, tilt = (r.uniform(-q, q) for q in (0.06, 0.025, 0.02, 0.02))
            t = r.uniform(0.84, 1.14)
            e = 0.045
            # The joint under a course is as wide as the narrower of the two that meet there.
            jw, jd = (min(p, q) - e for p, q in zip((hw, hd), courses[k - 1][1:] if k else (hw, hd)))
            v = 1.5 + 0.3 * k
            rows += [ring(y, jw, jd, turn / 2), ring(y + 0.045, hw, hd, turn, dx, dz, tilt), ring(y + h - 0.05, hw - 0.01, hd - 0.01, turn, dx, dz, tilt)]
            tones += [0.72, t, t * 1.06]
            vs += [v, v + 0.045, v + 0.25]
            y += h
        rows.append(ring(y, 0.44, 0.36, 0))
        tones.append(0.9)
        vs.append(vs[-1] + 0.05)
        u = [0, 1.05, 1.9, 2.95, 3.8]
        flat = {tuple(np.round(p, 5)): t for row, t in zip(rows, tones) for p in row}
        b.grid(rows, "stone", lambda i, j, p: (u[j], vs[i]), lambda *p: flat[tuple(np.round(p, 5))], 40, True)
        # Single stones that stand out of their course.
        for k, (n, side, along, w) in enumerate(((0, 0, -0.22, 0.5), (1, 2, 0.2, 0.46), (2, 0, 0.17, 0.52), (3, 1, 0.02, 0.4), (4, 0, -0.14, 0.42),
                                                 (6, 1, -0.05, 0.36), (6, 0, 0.12, 0.4))):
            h, hw, hd = courses[n]
            yy = -0.08 + sum(c[0] for c in courses[:n])
            cx, cz = center(yy)
            off = hd if side in (0, 2) else hw
            q = lambda: r.uniform(-0.02, 0.02)
            with b.at((cx, yy, cz), ry=(0, math.pi / 2, math.pi, -math.pi / 2)[side]):
                cell = [(along - w / 2 + q(), 0.01), (along + w / 2 + q(), 0.01), (along + w / 2 + q(), h - 0.01), (along - w / 2 + q(), h - 0.01)]
                b.stones([cell], lambda a, c, z, off=off: (a, c, off + z), height=0.045, inset=0.05, joint=-0.04, key=f"proud{k}", whole=True)
        # The throat, sooty, and the lid on its two feet.
        b.poly(ring(y, 0.44, 0.36, 0), "stone", None, 0.35)
        cx, cz = center(y)
        for s in (-1, 1):
            b.box((cx + s * 0.27, y + 0.09, cz), (0.16, 0.22, 0.5), "stone", 0.75, drop=("-y", "+y"))
        with b.at((cx + 0.02, y + 0.225, cz), rz=-0.09, ry=0.12):
            lid = [ring_(0, 0.45, 0.36), ring_(0.035, 0.5, 0.41), ring_(0.11, 0.46, 0.37)]
            u0, u1, v0 = painted_block(r, 0.7)
            b.grid(lid, "stone", lambda i, j, p: (mix(u0, u1, j % 2), v0 + 0.05 + 0.07 * i), 0.95, 60, True)
            b.poly(lid[-1], "stone", lambda p: (mix(u0, u1, p[0] + 0.5), v0 + 0.15 + 0.28 * p[2]), 1.1)
            b.poly(lid[0][::-1], "stone", None, 0.4)
        return
    top = 2.14
    sec = lambda yy, hw, hd: ring(yy, hw, hd, 0)
    if b.lod == 1:
        rows = [sec(-1.5, 0.57, 0.48), sec(0.55, 0.58, 0.49), sec(1.06, 0.5, 0.41), sec(1.1, 0.43, 0.35), sec(top - 0.2, 0.42, 0.34),
                sec(top - 0.17, 0.485, 0.4), sec(top, 0.46, 0.38)]
    else:
        rows = [sec(-1.5, 0.565, 0.49), sec(top, 0.48, 0.41)]
    b.grid(rows, "stone", None, 1.0, 40, True)
    if b.lod == 1:
        b.poly(rows[-1], "stone", None, 0.4)
        cx, cz = center(top)
        b.box((cx + 0.02, top + 0.29, cz), (0.96, 0.1, 0.76), "stone")
        b.box((cx, top + 0.12, cz), (0.62, 0.24, 0.5), "stone", 0.5, drop=("-y", "+y"))
    else:
        cx, cz = center(top)
        b.poly(sec(top + 0.38, 0.53, 0.42), "stone")
        b.grid([sec(top, 0.49, 0.41), sec(top + 0.38, 0.53, 0.42)], "stone", None, 0.85, 40, True)


def ring_(y, hw, hd):
    """A slab's outline, its corners knocked off by eye."""
    return [(-hw, y, hd * 0.9), (hw * 0.92, y, hd), (hw, y, -hd * 0.94), (-hw * 0.95, y, -hd)]
