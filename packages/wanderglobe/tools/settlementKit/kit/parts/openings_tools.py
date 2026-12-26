"""Shapes that the openings and attachments (group B) share. Registers no part."""

import math

import numpy as np

from ..lib import mix, span


def quad(w, h, c=0.0):
    """A timber's section, w to the side and h up; `c` cuts the two arrises on its upper side."""
    x, y = w / 2, h / 2
    if not c:
        return [(x, -y), (x, y), (-x, y), (-x, -y)]
    return [(x, -y), (x, y - c), (x - c, y), (-x + c, y), (-x, y - c), (-x, -y)]


def stick(b, path, w, h, slot="post", up=(0, 0, 1), cut=0.0, caps=(True, True), tone=1.0, key=None, crease=45):
    """A hewn timber along a path. `w` (to the side) and `h` (toward `up`) may be functions of t."""
    at = lambda v, t: v(t) if callable(v) else v
    c = cut if b.lod == 0 else 0.0
    b.sweep(path, lambda t, i: quad(at(w, t), at(h, t), c), slot, up, True, caps, tone, crease, key=key)


def plate(b, pts, h0, h1, slot, bevel=0.02, tone=1.0, place=None, uv=None, back=False, center=None, crease=35, side=0.85):
    """A flat piece cut to an outline (a, c), counterclockwise seen from its front, from h0 to h1.

    `place(a, c, h)` sets a point into the part's frame; by default the piece faces +z. `center`
    fans the front round a point, for outlines that are not convex.
    """
    place = place or (lambda a, c, h: (a, c, h))
    n = len(pts)
    P = [np.array(p, float) for p in pts]
    mid = sum(P) / n if center is None else np.array(center, float)
    inner = []
    for i, p in enumerate(P):
        e0, e1 = P[i - 1] - p, P[(i + 1) % n] - p
        e0, e1 = e0 / np.linalg.norm(e0), e1 / np.linalg.norm(e1)
        m = e0 + e1
        turn = e1[0] * e0[1] - e1[1] * e0[0]
        k = np.linalg.norm(m)
        # Toward the inside along the corner's bisector; straight runs move at right angles.
        d = np.array([-e1[1], e1[0]]) if k < 0.15 else m / k * (1 if turn > 0 else -1)
        inner.append(p + d * bevel if bevel else p.copy())
    uv = uv or (lambda a, c: (a, c))
    verts = [place(*q, h1) for q in inner] + [place(*q, h0) for q in P]
    uvs = [uv(*q) for q in inner] + [uv(*q) for q in P]
    tris, groups = [], []
    if center is not None:
        verts.append(place(*mid, h1))
        uvs.append(uv(*mid))
        tris += [(i, (i + 1) % n, 2 * n) for i in range(n)]
    else:
        tris += [(0, i, i + 1) for i in range(1, n - 1)]
    groups += [0] * len(tris)
    for i in range(n):
        j = (i + 1) % n
        tris += [(n + i, n + j, j), (n + i, j, i)]
        groups += [i + 1, i + 1]
    if back:
        k = len(tris)
        tris += [(n, n + i + 1, n + i) for i in range(1, n - 1)]
        groups += [n + 1] * (len(tris) - k)
    base = len(b.islands)
    b.add(verts, tris, uvs, slot, 1.0, crease, groups=groups)
    isl = b.islands[base]
    t = np.asarray(tone, float) * np.ones(3)
    isl.tones[:] = t
    isl.tones[n : 2 * n] = t * side


def cage(b, at, size=0.26, tall=0.34, glow=1.0, hook=0.1):
    """A lantern: horn panes in an iron cage under a hipped lid. `at` is the middle of its foot."""
    x, y, z = at
    s = size / 2
    q = math.pi / 4
    k = math.sqrt(2)
    with b.at((x, y, z)):
        ring = lambda pts, slot, tone=1.0: b.lathe([(r * k, h) for r, h in pts], 4, slot, tone=tone, crease=30, start=q)
        if b.lod == 2:
            ring([(s, 0.02), (s, tall)], "pane")
            ring([(s * 1.45, tall), (0.0, tall + 0.2)], "iron")
            return
        pane = lambda px, py, pz: glow * mix(1.25, 0.85, min(1.0, max(0.0, (py - y) / tall)))
        ring([(s * 0.86, 0.04), (s * 0.94, tall)], "pane", pane)
        top = (0.04, tall + 0.18 + hook)
        if b.lod == 0:
            ring([(s * 0.8, 0.0), (s * 1.18, 0.0), (s * 1.05, 0.07)], "iron")
            ring([(s * 0.8, tall - 0.01), (s * 1.5, tall - 0.015), (s * 1.36, tall + 0.055), top], "iron", 1.15)
        else:
            ring([(s * 1.5, tall - 0.01), top], "iron", 1.1)
        if b.lod == 0:
            # Four stout corners, each two faces to the eye.
            for i in range(4):
                with b.at(ry=i * math.pi / 2):
                    e, w = s * 1.02, 0.055
                    b.grid([[(e - w, 0.05, e - 0.004), (e, 0.05, e), (e - 0.004, 0.05, e - w)],
                            [(e - w, tall, e + 0.006), (e + 0.01, tall, e + 0.01), (e + 0.006, tall, e - w)]], "iron", None, 1.0, 30)


def greens(b, x0, x1, y, z, key, deep=0.24, high=0.17, slot="leaf", blooms=5):
    """A trough's worth of herbs: one lumpy, overhanging cushion of leaves, and a few blossoms."""
    r = b.rng(key)
    n = b.pick(11, 3, 1)
    xs = [mix(x0, x1, i / n) for i in range(n + 1)]
    puff = [0.45 + 0.6 * abs(math.sin(i * 1.9 + 0.6)) * r.uniform(0.7, 1.25) for i in range(n + 1)]
    puff[0] = puff[-1] = 0.35
    # From the spill over the front board, over the top, to the wall.
    prof = [(0.62, -0.45), (0.72, 0.25), (0.2, 1.0), (-0.45, 0.3)] if b.lod == 0 else [(0.6, -0.3), (0.2, 1.0), (-0.45, 0.2)]
    rows = [[(x + r.uniform(-0.03, 0.03) * (b.lod == 0), y + r.uniform(-0.025, 0.025) * (b.lod == 0) + high * v * (k if v > 0 else 1.9 * k - 0.5), z + deep * w * (0.7 + 0.3 * k)) for x, k in zip(xs, puff)] for w, v in prof]
    shade = lambda x, yy, zz: mix(0.62, 1.2, min(1.0, max(0.0, (yy - y + 0.05) / (high + 0.05))))
    b.grid(rows, slot, None, shade, 80)
    if b.lod == 0:
        for i in range(blooms):
            j = 1 + (i * (n - 1)) // max(1, blooms - 1) if blooms > 1 else n // 2
            j = min(n - 1, j)
            c = np.array(rows[2 if i % 2 else 1][j]) + np.array([0, 0.015, 0.02])
            q = 0.045
            ring = [c + np.array([q * math.cos(t), q * math.sin(t), 0]) for t in (0.3, 1.87, 3.44, 5.01)]
            b.poly(ring, "cloth", None, 1.25, 30, center=c + np.array([0, 0.01, 0.035]))


def pebble(b, outline, y0, y1, key, tone=1.0, soft=0.04, slot="stone"):
    """A worn slab lying flat: `outline` is (x, z), counterclockwise from above, from y0 to y1."""
    P = [np.array(p, float) for p in outline]
    mid = sum(P) / len(P)
    uv = lambda p: (p[0] + 0.7, p[2] + 0.4)
    if b.lod == 0:
        inner = [p + (mid - p) / np.linalg.norm(mid - p) * soft * 1.4 for p in P]
        rows = [[(x, y0, z) for x, z in P], [(x, y1 - soft, z) for x, z in P], [(x, y1, z) for x, z in inner]]
        b.grid(rows, "stone", lambda i, j, p: (j * 0.5 + 0.1, 0.05 + 0.1 * i), lambda x, y, z: tone * (1.08 if y > y1 - 0.01 else 0.95), 55, True)
        b.poly([(x, y1, z) for x, z in inner], slot, uv, tone * 1.08, 55)
    else:
        b.grid([[(x, y, z) for x, z in P] for y in (y0, y1)], slot, lambda i, j, p: (j * 0.5 + 0.1, 0.05 + 0.2 * i), tone * 0.95, 30, True)
        b.poly([(x, y1, z) for x, z in P], slot, uv, tone * 1.05)


def spread(half, n, wander=0.0, r=None):
    """n + 1 edges from -half to half, the inner ones moved by up to `wander` of a step."""
    xs = span(-half, half, n)
    if r:
        for i in range(1, n):
            xs[i] += r.uniform(-wander, wander) * 2 * half / n
    return xs
