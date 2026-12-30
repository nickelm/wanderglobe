"""Porches, the stoop and the outside stair (group B).

A porch stands before the wall line on a floor that the house's builder lays: y = 0 is the floor's
top. Its roof is of shakes whatever the house wears, a small swaybacked gable that lifts its nose
to the street. Under it the front timbers bend into the same basket arch as the doors.
"""

import math

import numpy as np

from ..lib import basket_arch, lerp_table, mix, part, solid, span
from .openings_tools import cage, pebble, plate, quad, stick

# The shakes' thickness, a course (two painted rows) and how far its butts stand up.
T, COURSE, BUTT = 0.1, 0.6, 0.065


class Gablet:
    """A little gabled roof, its ridge along z from the wall to `z1`.

    `line` is the underside of the right slope, (x, y) from the eave to the ridge; `perk` is how
    far the ridge lifts at the front.
    """

    def __init__(self, line, z1, perk):
        self.line, self.z1, self.perk = line, z1, perk
        self.s = [0.0]
        for p, q in zip(line, line[1:]):
            self.s.append(self.s[-1] + math.dist(p, q))
        self.long = self.s[-1]

    def up(self, z):
        return self.perk * max(0.0, z / self.z1) ** 2

    def under(self, x, z):
        """The underside's height over (x, z)."""
        return lerp_table([(-px, py) for px, py in self.line], -abs(x)) + self.up(z)

    def at(self, side, s, h, z):
        """`s` m up the slope from the eave and `h` m out of its underside."""
        f = lambda k, q: lerp_table([(a, p[k]) for a, p in zip(self.s, self.line)], q)
        # The slope's direction, taken over a hand's breadth so that courses bend over its kinks.
        c = min(self.long - 0.12, max(0.12, s))
        dx, dy = (f(k, c + 0.12) - f(k, c - 0.12) for k in (0, 1))
        past = min(0.0, s) / math.hypot(dx, dy)
        x, y = f(0, s) + dx * past, f(1, s) + dy * past
        k = math.hypot(dx, dy)
        return (side * (x + h * dy / k), y - h * dx / k + self.up(z), z)


def gablet(b, g, nz, parts, wave=0.05, deep=0.2, back=0.0):
    """The roof, its soffit, the carved boards over its front and the planks on its ridge; `back` is
    how far it runs on behind the wall line, into a roof."""
    zs = span(-0.02 - back, g.z1 + (0.09 if b.lod == 2 else 0), nz)
    n = max(1, round(g.long / COURSE))
    st = span(0.0, g.long, n if b.lod == 0 else parts)
    step = g.long / n
    for side in (1, -1):
        rows, tone = [], {}

        def row(s, h, t, key=None):
            out = []
            for j, z in enumerate(zs):
                r = b.rng(f"shake{side}{key}/{j}")
                # Shakes weather one by one, and their butts were never set to a line.
                rag = r.uniform(-0.015, 0.03) if key is not None and b.lod == 0 and 0 < j < nz else 0.0
                p = g.at(side, s + rag, h + (r.uniform(-0.01, 0.016) if key is not None and b.lod == 0 else 0.0), z)
                k, m = (r.uniform(0.86, 1.12), r.uniform(-0.03, 0.03)) if b.lod == 0 else (1.0, 0.0)
                tone[tuple(round(c, 5) for c in p)] = [t * k * (1 + m), t * k, t * k * (1 - m)]
                out.append(p)
            rows.append(out)
            vs.append(s)

        vs = []
        if b.lod == 0:
            row(0.0, 0.0, 0.7)
            for k in range(n):
                row(k * step - (0.02 if k else 0), T + BUTT, 1.12, k)
                row((k + 1) * step, T - 0.01, 0.8)
        elif b.lod == 1:
            row(0.0, 0.0, 0.8)
            for s in st:
                row(s, T + BUTT * (1 - s / g.long), 1.0)
        else:
            row(-0.13, T + 0.03, 1.0)
            row(g.long, T + 0.1, 1.0)
        # Rows go up the slope; seen from outside, the front is on the left of the right slope.
        b.grid(rows, "shingle", lambda i, j, p: (p[2] * side, vs[i]), lambda x, y, z: tone[(round(x, 5), round(y, 5), round(z, 5))], 40, flip=side > 0)
        if b.lod == 2:
            continue
        # Boards under the shakes.
        b.grid([[g.at(side, s, 0.0, z) for z in (0.0 - back, g.z1)] for s in st], "board", lambda i, j, p: (p[2], st[i]), 0.72, 30, flip=side < 0)
        # The wave board: one long carved swell that ends in a blunt toe past the eave.
        m = b.pick(max(4, 2 * n - 3), parts, 1)
        ss = [mix(-0.13, g.long, i / m) for i in range(m + 1)]
        grain = b.plank(f"wave{side}", g.long)
        f, k = g.z1 + 0.055, g.z1 - 0.03
        rows = []
        for i, s in enumerate(ss):
            t = i / m
            low = mix(deep * 0.3, deep, min(1, t * 4)) + (wave * math.sin(2 * math.pi * (t * 1.5 - 0.1)) if b.lod == 0 else 0)
            hi = T + 0.085
            if i == m:
                # At the ridge both boards are cut plumb, face to face.
                y = g.line[-1][1] + g.up(g.z1)
                rows.append([(0.0, y - low * 1.25, k), (0.0, y - low * 1.25, f), (0.0, y + hi * 1.25, f)] + ([(0.0, y + hi * 1.25, k)] if b.lod == 0 else []))
                break
            rows.append([g.at(side, s, -low, k), g.at(side, s, -low, f), g.at(side, s, hi, f)] + ([g.at(side, s, hi, k)] if b.lod == 0 else []))
        b.grid(rows, "post", lambda i, j, p: grain(ss[i] + 0.13, (0.0, 0.12, 0.88, 1.0)[j]), lambda x, y, z: 1.08 if z > g.z1 else 0.85, 40, flip=side < 0)
        end = rows[0]
        b.poly(end if side < 0 else end[::-1], "post", None, 0.95)
    if b.lod < 2:
        # Two planks capped over the ridge.
        top = g.line[-1][1] + T / math.cos(math.radians(38))
        w, d = 0.17, 0.12
        sec = [(-w - 0.02, -d - 0.05), (-w, -d + 0.03), (0, 0.065), (w, -d + 0.03), (w + 0.02, -d - 0.05)] if b.lod == 0 else [(-w, -d + 0.02), (0, 0.06), (w, -d + 0.02)]
        zc = span(0.0 - back, g.z1 + 0.1, b.pick(nz - 1, 1, 1))
        grain = b.plank("cap", g.z1)
        rows = [[(x, top + y + g.up(z), z) for x, y in sec] for z in zc]
        b.grid(rows, "post", lambda i, j, p: grain(p[2], j / (len(sec) - 1)), 1.0, 40, flip=True)
        b.poly(rows[-1], "post", None, 0.95)
    if b.lod == 0:
        # A wedge locks the two boards, as over the great door.
        y, k = g.line[-1][1] + g.up(g.z1), deep / 0.24
        f = [(-0.09 * k, y - 0.42 * k), (0.08 * k, y - 0.43 * k), (0.17 * k, y + 0.2 * k), (-0.16 * k, y + 0.21 * k)]
        grain = b.plank("wedge", 0.7)
        plate(b, f, g.z1 + 0.03, g.z1 + 0.12, "post", 0.03, 1.12, uv=lambda a, c: grain(c - y + 0.43 * k, 0.5 + a * 1.4))


def front(b, g, z, half, spring, crown, posts, tie, thick=0.18):
    """The front frame: an arch bent between the inner posts and boards from it up to the roof."""
    n = b.pick(8, 4, 2)
    arch = basket_arch(half, spring, crown, n)
    out = basket_arch(half + thick * 0.3, spring, crown + thick * 0.3, n)
    edge = posts[-1]
    xs = [p[0] for p in out]
    k = max(1, math.ceil((edge - xs[-1]) / 0.6 - 0.2)) if b.lod < 2 else 1
    side = [mix(xs[-1], edge, (i + 1) / k) for i in range(k)] if edge - xs[-1] > 0.05 else []
    low = [(-x, tie) for x in side[::-1]] + [(x, max(y, tie if abs(x) > half * 0.98 else 0)) for x, y in out] + [(x, tie) for x in side]
    b.grid([[(x, y, z - 0.02) for x, y in low], [(x, g.under(x, z), z - 0.02) for x, y in low]], "board", lambda i, j, p: (p[1], p[0]), 1.0, 30)
    if b.lod == 0:
        # Its feet run out into the posts, as knees do.
        w = thick / 2
        toe = (edge if edge < half * 1.4 else posts[0], spring - 0.42)
        b.sweep([(x, y, z) for x, y in [(-toe[0], toe[1])] + arch + [toe]], [(w, -0.07), (w, 0.05), (w - 0.03, 0.08), (-w + 0.03, 0.08), (-w, 0.05), (-w, -0.07)], "post", (0, 0, 1), False,
                (False, False), 1.06, 45)
    else:
        b.sweep([(x, y, z + 0.07) for x, y in arch], [(thick * 0.8, 0), (0, 0), (0, -0.14)][: b.pick(3, 3, 2)], "post", (0, 0, 1), False, (False, False), 1.0, 40)


def post(b, x, z, top, w, key, foot=0.0):
    """A hewn post: thick at the foot, a little bowed, on a flat stone."""
    r = b.rng(key)
    if b.lod == 2:
        b.grid([[(x + dx, y, z + dz) for dx, dz in ((-w * 0.55, 0.02), (w * 0.55, 0.02))] for y in (foot, top)], "post", lambda i, j, p: (p[1], p[0]), 1.0)
        return
    ys = [foot + 0.05, mix(foot, top, 0.45), top] if b.lod == 0 else [foot, top]
    bow = r.uniform(-0.025, 0.025)
    path = [(x + (bow if 0 < i < len(ys) - 1 else 0), y, z) for i, y in enumerate(ys)]
    size = lambda t: w * lerp_table([(0, 1.18), (0.45, 0.95), (1, 1.05)], t)
    if b.lod == 0:
        b.sweep(path, lambda t, i: [(p * size(t) / 0.2, q * size(t) / 0.2) for p, q in quad(0.2, 0.2)], "post", (0, 0, 1), True, (False, False), r.uniform(0.95, 1.06), 40, key=key)
        b.box((x, foot + 0.02, z), (w * 1.75, 0.13, w * 1.65), "stone", 1.0, drop=("-y",))
    else:
        b.sweep(path, quad(w, w), "post", (0, 0, 1), True, (False, False), 1.0, 40, key=key)


def beam(b, s, x, y, z0, z1, w, h, key, tone=0.95):
    """A level timber from the wall to the front, on side s. Its far side matters to no one."""
    if b.lod == 0:
        stick(b, [(x, y, z0), (x, y + 0.015, z1)], w, h, "post", (0, 1, 0), 0.0, (False, True), tone, key=key)
        return
    grain = b.plank(key, z1)
    o, d = s * w / 2, h / 2
    rows = [[(x + o, y + d, z) for z in (z0, z1)], [(x + o, y - d, z) for z in (z0, z1)], [(x - o, y - d, z) for z in (z0, z1)]]
    b.grid(rows, "post", lambda i, j, p: grain(p[2], i / 2), tone, 30, flip=s > 0)


@part("porch-small", "shell", (2.0, 2.9, 1.4), (280, 70, 16), ground=0.0, anchors={"lamp": (-0.62, 1.72, 1.1)},
      solids=[solid((s * 0.9, 1.05, 1.2), (0.1, 1.05, 0.1)) for s in (-1, 1)] + [solid((s * 0.93, 0.42, 0.55), (0.06, 0.42, 0.55)) for s in (-1, 1)])
def porch_small(b):
    g = Gablet([(1.26, 1.93), (0.9, 2.12), (0.45, 2.42), (0.0, 2.77)], 1.38, 0.08)
    gablet(b, g, b.pick(3, 1, 1), 2, 0.045, 0.17)
    z = 1.2
    front(b, g, z, 0.74, 1.62, 2.2, (0.9,), 2.0, 0.17)
    for s in (-1, 1):
        post(b, s * 0.9, z, g.under(0.9, z), 0.19, f"post{s}")
        if b.lod == 2:
            continue
        beam(b, s, s * 0.9, 2.04, 0.0, 1.32, 0.14, 0.15, f"plate{s}")
        # A rail to lean on, and one crooked stay under it.
        beam(b, s, s * 0.92, 0.86, 0.0, 1.15, 0.12, 0.11, f"rail{s}", 1.1)
        if b.lod == 0:
            stick(b, [(s * 0.92, 0.0, 0.36), (s * 0.92, 0.85, 0.74)], 0.075, 0.075, "post", (1, 0, 0), 0, (False, False), 0.95)
            stick(b, [(s * 0.95, 0.0, 0.82), (s * 0.91, 0.85, 0.4)], 0.075, 0.075, "post", (1, 0, 0), 0, (False, False), 1.02)


@part("porch-wide", "shell", (4.8, 4.2, 2.2), (520, 130, 28), ground=0.0, anchors={"lamp": (-1.77, 2.02, 1.98), "lamp2": (1.77, 2.02, 1.98)},
      solids=[solid((s * x, 1.25, 1.98), (0.13, 1.25, 0.13)) for s in (-1, 1) for x in (1.38, 2.16)]
      + [solid((s * 1.94, 0.24, 0.98), (0.24, 0.24, 0.86)) for s in (-1, 1)] + [solid((s * 2.2, 0.5, 0.98), (0.06, 0.5, 0.98)) for s in (-1, 1)] + [solid((s * 1.77, 0.5, 1.98), (0.3, 0.5, 0.08)) for s in (-1, 1)])
def porch_wide(b):
    """The inn's porch: a broad low gable over a great arch, a bench down each side, two lanterns."""
    g = Gablet([(2.64, 2.6), (2.05, 2.84), (1.4, 3.18), (0.7, 3.63), (0.0, 4.12)], 2.22, 0.1)
    gablet(b, g, b.pick(3, 1, 1), 3, 0.075, 0.24)
    z = 1.98
    front(b, g, z, 1.24, 2.3, 3.3, (1.36, 2.18), 2.6, 0.24)
    for s in (-1, 1):
        post(b, s * 2.16, z, 2.64, 0.3, f"outer{s}")
        post(b, s * 1.38, z, 2.68, 0.29, f"inner{s}")
        if b.lod == 2:
            continue
        beam(b, s, s * 2.18, 2.7, 0.0, 2.14, 0.18, 0.2, f"plate{s}")
        # The tie between the posts, from which the lantern hangs.
        a, c = sorted((s * 1.28, s * 2.34))
        xs = (a, (a + c) / 2, c)
        if b.lod == 0:
            stick(b, [(x, 2.58, z) for x in xs], 0.22, 0.22, "post", (0, 0, 1), 0.0, (True, True), 1.08, key=f"tie{s}")
        else:
            b.grid([[(x, 2.47, z - 0.11) for x in xs], [(x, 2.47, z + 0.11) for x in xs], [(x, 2.69, z + 0.11) for x in xs]], "post", None, 1.05, 30)
        cage(b, (s * 1.77, 1.84, z), 0.29, 0.34, 1.0, 0.12)
        # The bench: one thick plank, two cheeks, a rail for the back, and boards before the draft.
        with b.at((s * 1.93, 0, 0)):
            if b.lod == 1:
                b.box((0, 0.245, 0.95), (0.42, 0.49, 1.7), "board", 0.85, drop=("-y", "-z", "+z"))
            else:
                stick(b, [(0, 0.45, 0.1), (0, 0.44, 1.86)], 0.46, 0.09, "board", (0, 1, 0), 0.0, (False, False), 1.08, key=f"seat{s}")
                for zz in (0.4, 1.35):
                    b.box((0, 0.2, zz), (0.36, 0.42, 0.12), "post", 0.9, drop=("-y", "+y"))
        if b.lod == 0:
            stick(b, [(s * 2.2, 0.94, 0.0), (s * 2.2, 0.93, 1.92)], 0.09, 0.18, "post", (0, 1, 0), 0.0, (False, False), 1.04, key=f"back{s}")
            b.box((s * 2.2, 0.45, 0.95), (0.09, 0.86, 0.15), "post", 0.95, drop=("-y", "+y"))
        a, c = sorted((s * 1.5, s * 2.04))
        b.grid([[(a, 0.0, z), (c, 0.0, z)], [(a, 0.84, z), (c, 0.84, z)]], "board", lambda i, j, p: (p[1], p[0]), 1.0)
        if b.lod == 0:
            stick(b, [(a - 0.02, 0.9, z), (c + 0.02, 0.92, z)], 0.13, 0.2, "post", (0, 0, 1), 0.0, (False, False), 1.12, key=f"front{s}")
            b.grid([[(c, 0.0, z - 0.03), (a, 0.0, z - 0.03)], [(c, 0.84, z - 0.03), (a, 0.84, z - 0.03)]], "board", lambda i, j, p: (p[1], p[0]), 0.8)


@part("stoop-steps", "shell", (1.6, 0.4, 0.7), (48, 20, 6), pose="ground",
      solids=[solid((0, 0.2, 0.18), (0.8, 0.2, 0.18), "step"), solid((0, 0.1, 0.53), (0.8, 0.1, 0.17), "step")])
def stoop_steps(b):
    """Two worn slabs, the lower one broader, their corners long since knocked off."""
    for k, (z0, z1, y0, y1, w) in enumerate(((-0.02, 0.37, 0.14, 0.4, 0.74), (-0.02, 0.7, -0.06, 0.2, 0.8))):
        xs = span(-w, w, b.pick(3, 2, 1))
        r = b.rng(f"slab{k}")
        rows = []
        dip = lambda x: 0.022 * (1 - (x / w) ** 2) if b.lod == 0 else 0.0
        bend = lambda x: 0.035 * (1 - (x / w) ** 2) - 0.035 if b.lod == 0 else 0.0
        lip = b.pick(0.045, 0.0, 0.0)
        rows.append([(x * 0.985, y0, z1 - 0.03 * (b.lod == 0) + bend(x)) for x in xs])
        rows.append([(x, y1 - lip, z1 + bend(x)) for x in xs])
        if lip:
            rows.append([(x * 0.97, y1 - dip(x), z1 - lip + bend(x)) for x in xs])
        rows.append([(x * 0.985, y1 - dip(x), z0) for x in xs])
        t = (1.05, 0.95)[k]
        # A whole painted course to the front, another to the tread.
        v = [0.02, 0.27, 0.31, 0.58] if lip else [0.02, 0.29, 0.58]
        b.grid(rows, "stone", lambda i, j, p, v=v: (p[0] + 1.0 + 0.7 * k, v[i]), lambda x, y, z, t=t, y1=y1: t * (0.8 if y < y1 - 0.1 else 1.08), 50)
        if b.lod == 2:
            continue
        for s in (-1, 1):
            j = 0 if s < 0 else -1
            ring = [rows[0][j], rows[1][j]] + ([rows[2][j]] if lip else []) + [rows[-1][j], (rows[-1][j][0], y0, z0)]
            b.poly(ring if s < 0 else ring[::-1], "stone", lambda p: (p[2] + 0.3, p[1] + 0.05), t * 0.9)


@part("stair-outside", "shell", (4.0, 3.3, 1.2), (340, 90, 16), ground=0.0,
      solids=[solid((-2.0 + 0.27 * (k + 0.5), 0.1 * (k + 1), 0.56), (0.135, 0.1 * (k + 1), 0.54), "step") for k in range(11)]
      + [solid((1.485, 1.2, 0.56), (0.515, 1.2, 0.56), "step"), solid((1.96, 2.85, 0.56), (0.05, 0.45, 0.56)), solid((1.485, 2.85, 1.1), (0.515, 0.45, 0.05))])
def stair_outside(b):
    """A timber stair against the wall, climbing 2.4 m toward +x to a small landing."""
    n, run, rise, x0 = 11, 0.27, 0.2, -2.0
    land = x0 + n * run
    deep = 1.1
    slope = rise / run
    board = b.plank("tread", deep)
    if b.lod < 2:
        r = b.rng("treads")
        for k in range(n) if b.lod == 0 else range(0, n, 2):
            w = 1 if b.lod == 0 else 2
            x, y = x0 + k * run, (k + w) * rise if b.lod == 0 else (k + 1.5) * rise
            t = r.uniform(0.88, 1.12)
            a, c, h = x - 0.035, min(x + w * run + 0.03, land + 0.1), 0.065
            d = deep + (r.uniform(-0.02, 0.03) if b.lod == 0 else 0)
            tilt = r.uniform(-0.008, 0.008) if b.lod == 0 else 0
            # Top, nose and outer end; the rest nobody sees.
            b.grid([[(a, y - h, z) for z in (0.0, d)], [(a, y + tilt, z) for z in (0.0, d)], [(c, y, z) for z in (0.0, d)]], "board",
                   lambda i, j, p: board(p[2], 0.15 + 0.4 * i), lambda xx, yy, zz, t=t: t * (0.8 if yy < y - 0.03 else 1.08), 30)
            if b.lod == 0:
                b.poly([(a, y - h, d), (c, y - h, d), (c, y, d), (a, y + tilt, d)], "board", None, 0.95 * t)
    # The landing: boards on two posts, level with the upper floor.
    top = n * rise + rise
    uv = b.plank("deck", 1.1)
    e, f = land - 0.03, 2.0
    xs = span(e, f, 2 if b.lod < 2 else 1)
    b.grid([[(x, top - 0.11, 1.13) for x in xs], [(x, top, 1.13) for x in xs], [(x, top, 0.0) for x in xs]], "board", lambda i, j, p: (p[2], p[0] + 0.1 * i), lambda x, y, z: 1.05 if y > top - 0.01 else 0.85, 30)
    b.poly([(e, top - 0.11, 0.0), (e, top - 0.11, 1.13), (e, top, 1.13), (e, top, 0.0)], "board", None, 0.85)
    b.poly([(f, top - 0.11, 1.13), (f, top - 0.11, 0.0), (f, top, 0.0), (f, top, 1.13)], "board", None, 0.85)
    if b.lod < 2:
        b.grid([[(x, top - 0.11, z) for x in xs] for z in (0.0, 1.13)], "board", None, 0.5, 30)
    # The outer stringer, a plank on edge under the nosings, sagging a little.
    m = b.pick(6, 3, 1)
    xs = span(x0, land + 0.04, m)
    grain = b.plank("stringer", 3.6)
    line = lambda x: (x - x0) * slope + rise * 0.55 - (0.03 * math.sin(math.pi * (x - x0) / 3.0) if b.lod == 0 else 0)
    z = deep - 0.03
    rows = [[(x, max(0.0, line(x) - 0.42), z) for x in xs], [(x, line(x), z) for x in xs]]
    if b.lod == 2:
        rows = [[(x0, 0.0, z), (land, 0.0, z)], [(x0, 0.2, z), (land, top - 0.1, z)]]
        b.grid([[(x0, 0.1, zz) for zz in (0.0, deep)], [(land, top, zz) for zz in (0.0, deep)]], "board", None, 0.95, 30)
        b.grid(rows, "post", None, 0.6)
    else:
        b.grid(rows, "post", lambda i, j, p: grain((p[0] - x0) * 1.2, i), 1.0)
        if b.lod == 0:
            b.grid([[(x, max(0.0, line(x) - 0.42), z - 0.09) for x in xs], [(x, max(0.0, line(x) - 0.42), z) for x in xs]], "post", None, 0.7)
    # Posts, rail and a knee brace.
    hand = lambda x: min(line(x) + 0.95, top + 0.9)
    posts = ((-1.93, 0.0), (land + 0.05, 0.0), (1.92, 0.0)) if b.lod < 2 else ((land, 0.0), (1.92, 0.0))
    for k, (x, y) in enumerate(posts):
        up = hand(x) + 0.06 if k == 0 and b.lod < 2 else top + 0.88
        if b.lod == 2:
            b.grid([[(x - 0.08, yy, 1.12), (x + 0.08, yy, 1.12)] for yy in (0, up)], "post", lambda i, j, p: (p[1], p[0]), 0.95)
            continue
        stick(b, [(x, 0.0, 1.1), (x + b.rng(f"p{k}").uniform(-0.02, 0.02), up * 0.55, 1.1), (x, up, 1.1)] if b.lod == 0 else [(x, 0, 1.1), (x, up, 1.1)],
              0.16, 0.16, "post", (0, 0, 1), 0.035, (False, True), 0.95 + 0.05 * k, key=f"post{k}")
    if b.lod == 2:
        b.grid([[(x0, 0.95 + q, 1.12), (land, top + 0.8 + q, 1.12), (2.0, top + 0.8 + q, 1.12)] for q in (0.0, 0.12)], "post", None, 1.0)
        return
    r0 = b.pick((-1.95, -1.4, -0.85, -0.3, 0.25, 0.75, land + 0.05), (-1.95, -0.9, 0.1, land + 0.05), ())
    stick(b, [(x, hand(x), 1.1) for x in r0], 0.1, 0.1, "post", (0, 0, 1), 0.025, (True, False), 1.1, key="hand")
    stick(b, [(land, top + 0.84, 1.1), (1.5, top + 0.86, 1.1), (1.98, top + 0.84, 1.1)], 0.1, 0.1, "post", (0, 0, 1), 0.025, (False, True), 1.1, key="hand2")
    stick(b, [(1.93, top + 0.84, 1.15), (1.93, top + 0.84, 0.0)], 0.1, 0.1, "post", (0, 1, 0), 0.0, (False, False), 1.05, key="hand3")
    if b.lod == 0:
        for x in (-1.2, -0.45, 0.35):
            stick(b, [(x, line(x) - 0.1, 1.1), (x, hand(x), 1.1)], 0.085, 0.07, "post", (0, 0, 1), 0, (False, False), 0.95)
        stick(b, [(1.45, top - 0.05, 1.1), (1.45, top + 0.84, 1.1)], 0.085, 0.07, "post", (0, 0, 1), 0, (False, False), 0.95)
        stick(b, [(1.88, 1.45, 1.1), (1.7, 1.95, 1.1), (1.25, 2.26, 1.1)], 0.12, 0.1, "post", (0, 0, 1), 0, (False, False), 1.05)
