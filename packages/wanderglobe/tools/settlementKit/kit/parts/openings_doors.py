"""The inn's great door, the barn door and the plain door (group B).

All are proud frames over a solid wall, as `doors.py` has it. The one exception is
`door-great-open`, which stands round the true opening of `wall-open-bay`: its leaves are turned
in and hang behind the wall's reveals.
"""

import math

from ..lib import basket_arch, lerp_table, mix, part, segment_arch, smooth, solid
from .doors import LEAF, ring_handle
from .openings_tools import plate, spread, stick
from .windows import pane_tone

# The great door's opening: half its width, the arch's springing and its crown.
HALF, SPRING, CROWN = 0.95, 2.36, 3.35
FRONT = 0.27
# The wall's thickness at its true opening: the open leaves hang behind it.
REVEAL = 0.3


def head(x, lift=0.0):
    """The arch's height over x, by its own points."""
    pts = basket_arch(HALF, SPRING, CROWN, 24)
    x = max(-HALF, min(HALF, x))
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        if x <= x1 + 1e-9:
            return mix(y0, y1, (x - x0) / (x1 - x0) if x1 > x0 else 0) + lift
    return SPRING + lift


def great_frame(b, back):
    """Two crooked trunks lean together over the opening and lock under a wedge."""
    n = b.pick(10, 6, 2)
    arch = basket_arch(HALF, SPRING, CROWN, n)
    if b.lod == 2:
        w = 0.32
        out = basket_arch(HALF + w, SPRING, CROWN + 0.28, 2)
        z = FRONT + 0.05
        b.poly([(-HALF - w, -0.06, z), (HALF + w, -0.06, z)] + [(x, y, z) for x, y in out[::-1]], "post", lambda p: (p[1], 0.1), 0.95)
        return
    width = lambda t: mix(0.36, 0.27, smooth(0, 0.3, t)) + 0.05 * math.sin(math.pi * smooth(0.35, 1.0, t))
    if b.lod == 0:
        def sec(t, s):
            w, f = width(t), FRONT + 0.012 * s
            # An outer order, a hollow, and an inner fillet toward the leaves.
            return [(w, -0.03), (w, f - 0.05), (w - 0.055, f), (0.13, f + 0.01), (0.085, f - 0.055), (0.025, f - 0.06), (0.0, f - 0.09), (-0.004, back)]
    else:
        sec = lambda t, s: [(width(t), 0.0), (width(t), FRONT), (0.0, FRONT), (0.0, back)]
    for s in (-1, 1):
        half = arch[: n // 2 + 1] if s < 0 else arch[n // 2 :][::-1]
        foot = [(s * HALF, y) for y in b.pick((0.0, 0.8, 1.6), (0.0, 1.2), ())]
        r = b.rng(f"trunk{s}")
        path = []
        for x, y in foot + half:
            d = 0.018 if 0.1 < y < CROWN - 0.05 and b.lod == 0 else 0.0
            path.append((x + r.uniform(0, d) * s, y, 0))
        path = path if s < 0 else path[::-1]
        b.sweep(path, lambda t, i, s=s: sec(t if s < 0 else 1 - t, s), "post", (0, 0, 1), False, (False, False), 0.96 if s < 0 else 1.05, 48, key=f"trunk{s}")
    # The wedge, driven from above, with a small boss below it.
    f = [(-0.085, CROWN - 0.12), (0.075, CROWN - 0.13), (0.15, CROWN + 0.315), (-0.14, CROWN + 0.33)]
    grain = b.plank("wedge", 0.6)
    plate(b, f, FRONT - 0.03, FRONT + 0.085, "post", 0.03 if b.lod == 0 else 0, 1.12, uv=lambda x, y: grain(y - CROWN + 0.15, 0.5 + x * 1.6))


def great_leaf(b, s, behind=False):
    """One leaf of the great door, in its closed place: s = -1 hangs left, 1 right."""
    x0, x1 = (-HALF - 0.03, -0.004) if s < 0 else (0.004, HALF + 0.03)
    top = lambda x: head(x, 0.045 if not behind else -0.01)
    r = b.rng(f"leaf{s}")
    n = b.pick(4, 1, 1)
    xs = [mix(x0, x1, k / n) for k in range(n + 1)]
    for i in range(1, n):
        xs[i] += r.uniform(-0.03, 0.03)
    pin = x0 if s < 0 else x1
    free = x1 if s < 0 else x0
    if b.lod == 0:
        for k, (a, c) in enumerate(zip(xs, xs[1:])):
            z, t, g = LEAF + r.uniform(-0.004, 0.008), r.uniform(0.86, 1.1), 0.014
            cols = [(a, LEAF - 0.02), (a + g, z), (c - g, z), (c, LEAF - 0.02)]
            board = b.plank(f"p{s}{k}", 3.3)
            uv = lambda i, j, p, a=a, c=c, board=board: board(p[1], (p[0] - a) / (c - a))
            rows = [[(x, y, q) for x, q in cols] for y in (0.06, 0.5)] + [[(x, top(x), q) for x, q in cols]]
            b.grid(rows, "paint", uv, lambda x, y, q, t=t: t * (0.8 if y < 0.2 else 1.0 if y < 1 else 0.95), 40)
    else:
        mid = (x0 + x1) / 2
        q = [(x0, 0.05), (x1, 0.05), (x1, top(x1)), (mid, top(mid)), (x0, top(x0))]
        b.poly([(x, y, LEAF) for x, y in q], "paint", lambda p: (p[1], p[0]), 0.95)
    if behind:
        # The leaf's back and its edge toward the room.
        q = [(x0, 0.05), (x0, top(x0)), ((x0 + x1) / 2, top((x0 + x1) / 2)), (x1, top(x1)), (x1, 0.05)]
        b.poly([(x, y, LEAF - 0.065) for x, y in q], "paint", lambda p: (p[1], p[0]), 0.8)
        e = [(free, 0.05, LEAF - 0.065), (free, top(free), LEAF - 0.065), (free, top(free), LEAF), (free, 0.05, LEAF)]
        b.poly(e if s > 0 else e[::-1], "paint", lambda p: (p[1], p[2]), 0.9)
    # Long forged straps that fork over the boards.
    for k, y in enumerate((0.55, 2.3)):
        reach = pin - s * 0.78
        if b.lod == 0:
            path = [(pin - s * d, y) for d in (0.03, 0.42, 0.6, 0.78)]
            wide = lambda t, s=s: lerp_table([(0, 0.12), (0.5, 0.075), (0.76, 0.15), (1, 0.04)], t if s < 0 else 1 - t)
            b.rib(path if s < 0 else path[::-1], wide, LEAF, LEAF + 0.04, "iron", 0.016, (False, False), 1.0, key=f"s{s}{k}", wobble=0)
        else:
            a, c = sorted((pin, reach))
            b.poly([(a, y - 0.05, LEAF + 0.03), (c, y - 0.05, LEAF + 0.03), (c, y + 0.05, LEAF + 0.03), (a, y + 0.05, LEAF + 0.03)], "iron")
    if b.lod == 0:
        ring_handle(b, free - s * -0.13, 1.16, LEAF + 0.008, 0.085, 0.022)
    if s < 0:
        return
    # One small pane shows the light within.
    cx, y0, w, h = s * 0.47, 1.5, 0.16, 0.46
    n = b.pick(4, 2, 2)
    arch = [(cx + x, y0 + y) for x, y in basket_arch(w, h - 0.14, h, n)]
    ring = [(cx - w, y0), (cx + w, y0)] + arch[::-1]
    b.poly([(x, y, LEAF + 0.02) for x, y in ring], "pane", None, lambda x, y, z: pane_tone(y - y0, h) if not behind else 0.9, ao=0.3)
    if b.lod == 0:
        b.sweep([(x, y, 0) for x, y in [(cx - w, y0)] + arch + [(cx + w, y0)]], [(0.055, LEAF - 0.01), (0.05, LEAF + 0.05), (0.0, LEAF + 0.05), (0.0, LEAF + 0.018)],
                "post", (0, 0, 1), False, (False, False), 1.0, 45)
        b.box((cx, y0 - 0.02, LEAF + 0.03), (0.44, 0.065, 0.08), "post", 1.05, drop=("-z",))


def great_sill(b):
    if b.lod == 0:
        b.beam((-1.3, -0.005, 0.15), (1.3, 0.0, 0.15), 0.36, 0.16, "stone", (0, 1, 0), 0.04, 3, wobble=0.008)
    elif b.lod == 1:
        b.box((0, 0.0, 0.16), (2.6, 0.16, 0.34), "stone", drop=("-z", "-y"))


GREAT = dict(opening=(2 * HALF, CROWN))


@part("door-great", "detail", (2.5, 3.65, 0.5), (420, 100, 10), anchors={"door": (0, 0, 0.3)}, **GREAT)
def door_great(b):
    great_frame(b, LEAF - 0.03)
    if b.lod == 2:
        arch = basket_arch(HALF, SPRING, CROWN, 2)
        z = FRONT + 0.055
        b.poly([(-HALF, 0.05, z), (HALF, 0.05, z)] + [(x, y, z) for x, y in arch[::-1]], "paint", lambda p: (p[1], p[0]), 0.8)
        b.poly([(0.47 + x, y, z + 0.01) for x, y in ((-0.16, 1.5), (0.16, 1.5), (0.16, 1.92), (-0.16, 1.92))], "pane", None, 0.9, ao=0)
        return
    for s in (-1, 1):
        great_leaf(b, s)
    great_sill(b)


@part("door-great-open", "detail", (2.5, 3.65, 0.5), (420, 100, 10), anchors={"door": (0, 0, 0.3)}, **GREAT,
      solids=[solid((s * 1.03, 1.62, -0.78), (0.09, 1.6, 0.5)) for s in (-1, 1)])
def door_great_open(b):
    if b.lod == 2:
        # Only the ring of timber: the wall behind it has a true opening.
        for s in (-1, 1):
            q = [(s * HALF, -0.05), (s * 1.27, -0.05), (s * 1.27, SPRING), (0, CROWN + 0.28), (0, CROWN), (s * HALF, SPRING)]
            z = FRONT + 0.05
            for k in ((0, 1, 2, 5), (5, 2, 3, 4)):
                pts = [(*q[i], z) for i in k]
                b.poly(pts if s > 0 else pts[::-1], "post", lambda p: (p[1], 0.1), 0.95)
        return
    great_frame(b, -0.02)
    # Boards close the corners between the arch and a square opening.
    n = b.pick(8, 4, 2)
    arch = basket_arch(HALF, SPRING, CROWN, n)
    for s in (-1, 1):
        half = arch[: n // 2 + 1] if s < 0 else arch[n // 2 :]
        b.grid([[(x, y, -0.03) for x, y in half], [(x, CROWN + 0.03, -0.03) for x, y in half]], "post", None, 0.7)
    for s in (-1, 1):
        # Turn the closed leaf inward about its pin behind the reveal, a little past square.
        turn = math.radians(97) * -s
        c, q = math.cos(turn), math.sin(turn)
        px, pz = s * (HALF + 0.03), LEAF - 0.03
        with b.at((px - (px * c + pz * q), 0, -REVEAL - 0.01 - (-px * q + pz * c)), ry=turn):
            great_leaf(b, s, True)
    great_sill(b)


@part("door-barn", "detail", (2.8, 2.6, 0.3), (200, 44, 6), opening=(2.4, 2.4), anchors={"door": (0, 0, 0.2)})
def door_barn(b):
    """Two broad leaves of silvered boards under a lintel cut from one bent trunk."""
    half, spring, crown = 1.2, 2.12, 2.4
    arch = segment_arch(half, spring, crown, b.pick(6, 2, 2))
    rise = lambda x: crown - (crown - spring) * (x / half) ** 2
    if b.lod == 2:
        b.poly([(-1.4, 0, 0.225), (1.4, 0, 0.225), (1.4, 2.28, 0.225), (0, 2.63, 0.225), (-1.4, 2.28, 0.225)], "post", None, 0.95)
        b.poly([(-half, 0.05, 0.24), (half, 0.05, 0.24), (half, spring, 0.24), (0, crown, 0.24), (-half, spring, 0.24)], "board", lambda p: (p[1], p[0]), 0.9)
        return
    r = b.rng("boards")
    for s in (-1, 1):
        x0, x1 = (-half - 0.02, -0.012) if s < 0 else (0.012, half + 0.02)
        if b.lod == 0:
            n = 4
            xs = [mix(x0, x1, k / n) + (r.uniform(-0.035, 0.035) if 0 < k < n else 0) for k in range(n + 1)]
            for k, (a, c) in enumerate(zip(xs, xs[1:])):
                z, t = LEAF + r.uniform(-0.008, 0.008), r.uniform(0.78, 1.12)
                foot = 0.05 + r.uniform(0, 0.05)
                board = b.plank(f"b{s}{k}", 2.4)
                uv = lambda i, j, p, a=a, c=c, board=board: board(p[1], (p[0] - a) / (c - a))
                cols = [(a, 0.055), (a + 0.015, z), (c - 0.015, z), (c, 0.055)]
                b.grid([[(x, foot, q) for x, q in cols], [(x, rise(x) + 0.04, q) for x, q in cols]], "board", uv,
                       lambda x, y, q, t=t: t * (0.78 if y < 0.2 else 1.02), 40)
        else:
            b.poly([(x0, 0.05, LEAF), (x1, 0.05, LEAF), (x1, rise(x1), LEAF), (x0, rise(x0), LEAF)], "board", lambda p: (p[1], p[0]), 0.95)
        # Two ledges and a brace that rises to the latch side, as a brace that hangs should not.
        lo, hi, z1 = 0.42, 1.78, 0.14
        cap = dict(bevel=0.02, wobble=0, tone=0.95)
        if b.lod == 0:
            for k, y in enumerate((lo, hi)):
                tilt = r.uniform(-0.02, 0.02)
                b.rib([(x0 + 0.03, y - tilt), (x1 - 0.02, y + tilt)], 0.17, 0.07, z1, caps=(True, True), key=f"l{s}{k}", **cap)
            a, c = (x0 + 0.1, x1 - 0.12) if s < 0 else (x1 - 0.1, x0 + 0.12)
            path = [(a, lo + 0.06), (c, hi - 0.06)]
            b.rib(path if s < 0 else path[::-1], 0.15, 0.07, z1 - 0.012, key=f"z{s}", **cap)
        else:
            for y in (lo, hi):
                b.poly([(x0, y - 0.08, 0.13), (x1, y - 0.08, 0.13), (x1, y + 0.08, 0.13), (x0, y + 0.08, 0.13)], "post", None, 0.95)
    if b.lod == 0:
        # A drawbar in two staples holds the leaves.
        b.beam((-0.44, 1.12, 0.145), (0.42, 1.15, 0.145), 0.12, 0.1, "post", (0, 0, 1), 0.025, 1, tone=1.1)
        for x in (-0.24, 0.23):
            b.box((x, 1.135, 0.145), (0.07, 0.2, 0.13), "iron", drop=("-z",))
        for s in (-1, 1):
            path = [(s * 1.3, y, 0.065) for y in ((0.0, 0.9, 2.2) if s < 0 else (2.2, 0.9, 0.0))]
            path[1] = (s * 1.285, 0.9, 0.065)
            w = lambda t, s=s: mix(0.24, 0.19, t if s < 0 else 1 - t)
            stick(b, path, w, 0.24, "post", (0, 0, 1), 0.03, (False, False), 1.0 + 0.04 * s)
        pts = [(x, 2.33 + 0.27 * (1 - (x / 1.42) ** 2) - 0.06, 0.09) for x in (-1.42, -0.95, -0.4, 0.2, 0.8, 1.42)]
        thick = lambda t: 0.2 + 0.05 * math.sin(math.pi * t)
        stick(b, pts, thick, 0.33, "post", (0, 0, 1), 0.045, (True, True), 1.08)
    else:
        path = [(-half, 0, 0)] + [(x, y, 0) for x, y in arch] + [(half, 0, 0)]
        b.sweep(path, [(0.21, 0.0), (0.21, 0.24), (0.0, 0.24), (0.0, LEAF)], "post", (0, 0, 1), False, (False, False), 1.0, 40)


@part("door-plain", "detail", (1.1, 2.0, 0.2), (90, 20, 4), opening=(0.9, 1.9), anchors={"door": (0, 0, 0.12)})
def door_plain(b):
    """A shed's door: three boards, two ledges, a wooden latch, and a lintel that never was straight."""
    half, top = 0.45, 1.86
    if b.lod == 2:
        b.poly([(-0.58, 0, 0.15), (0.58, 0, 0.15), (0.58, 2.04, 0.15), (-0.58, 2.04, 0.15)], "post", None, 0.95)
        b.poly([(-half, 0.04, 0.165), (half, 0.04, 0.165), (half, top, 0.165), (-half, top, 0.165)], "board", lambda p: (p[1], p[0]), 0.9)
        return
    r = b.rng("boards")
    if b.lod == 0:
        xs = spread(half + 0.01, 3, 0.18, r)
        for k, (a, c) in enumerate(zip(xs, xs[1:])):
            z, t, foot = LEAF - 0.004 + r.uniform(-0.006, 0.008), r.uniform(0.82, 1.12), 0.03 + r.uniform(0, 0.05)
            board = b.plank(f"b{k}", 1.9)
            uv = lambda i, j, p, a=a, c=c, board=board: board(p[1], (p[0] - a) / (c - a))
            cols = [(a, 0.056), (a + 0.014, z), (c - 0.014, z), (c, 0.056)]
            b.grid([[(x, y, q) for x, q in cols] for y in (foot, top + 0.04)], "board", uv, lambda x, y, q, t=t: t * (0.78 if y < 0.2 else 1.02), 40)
        for k, y in enumerate((0.4, 1.45)):
            t = r.uniform(-0.025, 0.025)
            b.rib([(-half + 0.03, y - t), (half - 0.03, y + t)], 0.14, 0.065, 0.13, bevel=0.02, caps=(True, True), wobble=0, tone=0.95, key=f"l{k}")
        b.box((0.3, 1.0, 0.115), (0.3, 0.075, 0.07), "post", 1.15, drop=("-z",))
        for s in (-1, 1):
            path = [(s * (half + 0.075), y, 0.06) for y in ((-0.02, 1.9) if s < 0 else (1.9, -0.02))]
            stick(b, path, 0.15 if s < 0 else 0.17, 0.2, "post", (0, 0, 1), 0.025, (False, False), 1.0 + 0.05 * s)
        stick(b, [(-0.6, 1.9, 0.07), (-0.1, 1.96, 0.07), (0.59, 1.925, 0.07)], lambda t: 0.17 + 0.03 * math.sin(math.pi * t), 0.2, "post", (0, 0, 1), 0.03, (True, True), 1.08)
    else:
        b.poly([(-half, 0.04, LEAF), (half, 0.04, LEAF), (half, top, LEAF), (-half, top, LEAF)], "board", lambda p: (p[1], p[0]), 0.95)
        path = [(-half, 0, 0), (-half, 1.87, 0), (half, 1.87, 0), (half, 0, 0)]
        b.sweep(path, [(0.15, 0.0), (0.15, 0.17), (0.0, 0.17), (0.0, LEAF)], "post", (0, 0, 1), False, (False, False), 1.0, 40)
