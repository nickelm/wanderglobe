"""Rail and board fences and a garden gate (group C), seen from both sides; y = 0 is the ground.

The wattle fence is in fences.py."""

import math

from ..lib import BAY, part, solid
from .props_common import plate, spike, stick

HALF = BAY / 2


@part("fence-rail", "prop", (BAY, 1.0, 0.3), (80, 24, 4), tile=True, ground=0.0, pose="ground",
      solids=[solid((0, 0.45, 0), (HALF, 0.45, 0.1))])
def fence_rail(b):
    """Split rails that pass each other at two leaning stakes; at the module's joints they meet."""
    levels = (0.3, 0.58, 0.86)
    if b.lod == 2:
        for y in (0.36, 0.84):
            b.poly([(-HALF, y - 0.08, 0.05), (HALF, y - 0.08, 0.05), (HALF, y + 0.07, 0.0), (-HALF, y + 0.07, 0.0)], "board", lambda p: (p[0] + 1.23, 0.02 + p[1] - y + 0.08), 1.0)
            b.poly([(HALF, y - 0.08, -0.05), (-HALF, y - 0.08, -0.05), (-HALF, y + 0.07, 0.0), (HALF, y + 0.07, 0.0)], "board", lambda p: (p[0] + 1.23, 0.02 + p[1] - y + 0.08), 1.0)
        return
    r = b.rng("rails")
    for k, y in enumerate(levels if b.lod == 0 else levels[::2]):
        d = r.uniform(-0.05, 0.05)
        t = r.uniform(0.88, 1.12)
        if b.lod == 1:
            stick(b, [(-HALF, y, 0), (HALF, y, 0)], 0.07, 0.13, "board", caps=(False, False), tone=t, key=f"r{k}")
            continue
        for s, a in ((-1, 0.62), (1, 0.55)):
            # Each half runs on past the stake it is tied to.
            end = -s * a * 0.45
            path = [(s * HALF, y, 0.0), (end, y + d * s + 0.03, s * 0.06)]
            if s > 0:
                path = path[::-1]
            stick(b, path, 0.075, 0.13 + 0.015 * ((k + s) % 2), "board", caps=(True, True), tone=t * (1 + 0.06 * s), key=f"r{k}{s}", crease=30)
    for k, (x, lean) in enumerate(((-0.62, 0.1), (0.5, -0.07))):
        h = (1.06, 0.98)[k]
        z = 0.0
        foot, head = (x, -0.15, z), (x + lean * h, h - 0.1, z + 0.03)
        if b.lod == 0:
            spike(b, [foot, head], 0.13, 0.1, "post", 5, 0.85, key=f"stake{k}", tone=1.0)
        else:
            stick(b, [foot, (x + lean * h, h, z)], 0.13, slot="post", n=3, caps=(False, True), key=f"stake{k}")
    if b.lod == 0:
        # A short stake wedges the line where the rails pass each other.
        spike(b, [(0.12, -0.1, 0.13), (-0.08, 0.72, 0.03)], 0.09, 0.08, "post", 4, 0.9, key="prop", tone=0.92)


@part("fence-board", "prop", (BAY, 1.7, 0.2), (100, 20, 4), tile=True, ground=0.0, pose="ground",
      solids=[solid((0, 0.85, 0), (HALF, 0.85, 0.09))])
def fence_board(b):
    """Upright boards of all widths nailed to two rails; no two are cut to one height."""
    r = b.rng("boards")
    n = b.pick(9, 3, 1)
    w = [r.uniform(0.7, 1.3) for _ in range(9)]
    xs = [-HALF]
    for q in w:
        xs.append(xs[-1] + q * BAY / sum(w))
    tops = [1.52 + r.uniform(-0.12, 0.12) for _ in range(9)]
    slope = [r.uniform(-0.09, 0.09) for _ in range(9)]
    lean = [r.uniform(-0.03, 0.03) for _ in range(9)]
    tones = [r.uniform(0.82, 1.14) for _ in range(9)]
    if b.lod:
        step = 9 // n
        for k in range(n):
            a, c = xs[k * step], xs[(k + 1) * step]
            uv = b.plank(f"b{k}", 1.7)
            y = max(tops) + 0.03
            for z, f in ((0.03, False), (-0.03, True)):
                b.grid([[(a, -0.12, z), (c, -0.12, z)], [(a, y, z), (c, y, z)]], "board", lambda i, j, p: uv(min(1.65, p[1] + 0.12), j), tones[k * 4], flip=f)
        if b.lod == 1:
            b.poly([(-HALF, max(tops) + 0.03, 0.03), (HALF, max(tops), 0.03), (HALF, max(tops), -0.03), (-HALF, max(tops) + 0.03, -0.03)], "board", None, 1.1)
        if b.lod == 1:
            stick(b, [(-HALF, -0.05, 0), (-HALF, 1.7, 0)], 0.17, slot="post", caps=(False, True), key="post")
        return
    for k in range(9):
        a, c = xs[k] + 0.012, xs[k + 1] - 0.012
        y0, y1 = tops[k] - slope[k], tops[k] + slope[k]
        board = b.plank(f"b{k}", 1.7)
        front = [(a, -0.05), (c, -0.05), (c + lean[k], y1), (a + lean[k], y0)]
        if k == 0:
            front[3] = (a, y0)
        if k == 8:
            front[2] = (min(HALF, c + lean[k]), y1)
        zf, zb = 0.028 + r.uniform(0, 0.02), -0.028
        uv = lambda p, a=a, c=c, board=board: board(p[1] + 0.05, (p[0] - a) / (c - a))
        damp = lambda x, y, z, t=tones[k]: t * (0.8 if y < 0.1 else 1.0)
        b.poly([(x, y, zf) for x, y in front], "board", uv, damp)
        b.poly([(x, y, zb) for x, y in front[::-1]], "board", uv, damp)
        ring = front[1:] + front[:1]
        rows = [[(x, y, zf) for x, y in ring], [(x, y, zb) for x, y in ring]]
        b.grid(rows, "board", lambda i, j, p: board(p[1] + 0.05, 0.1 * i), lambda x, y, z, t=tones[k]: t * (0.8 if y < 0.1 else 0.95), 30, flip=True)
    for y, tilt in ((0.42, 0.03), (1.18, -0.02)):
        stick(b, [(-HALF, y, -0.07), (HALF, y + tilt * 0, -0.07)], 0.07, 0.12, "board", caps=(True, True), tone=0.8, key=f"rail{y}")
    b.beam((-HALF, -0.15, -0.02), (-HALF, 1.6, -0.02), 0.17, 0.17, "post", (0, 0, 1), 0.035, 1, caps=(False, False), key="post")
    q = 0.1
    b.poly([(-HALF - q, 1.6, q - 0.02), (-HALF + q, 1.6, q - 0.02), (-HALF + q, 1.6, -q - 0.02), (-HALF - q, 1.6, -q - 0.02)], "post", lambda p: (p[0] + 1.4, p[2] + 0.3), 1.15, 20, center=(-HALF, 1.7, -0.02))


@part("garden-gate", "prop", (1.2, 2.4, 0.9), (110, 26, 4), ground=0.0, pose="ground", anchors={"door": (0, 0, 0)},
      solids=[solid((-0.55, 0.6, 0), (0.09, 0.6, 0.09)), solid((0.55, 0.6, 0), (0.09, 0.6, 0.09)), solid((0.5, 0.5, -0.48), (0.09, 0.5, 0.42))])
def garden_gate(b):
    """Two posts under a bow of bent hazel, for beans to climb. The low gate stands open to the
    garden, its pickets cut to one curve."""
    n = b.pick(7, 3, 2)
    bow = []
    for i in range(n + 1):
        a = math.pi * (1 - i / n)
        # The bow was one green rod, bent by hand: its crown lies a little to the right.
        bow.append((0.52 * math.cos(a) + 0.05 * math.sin(a) ** 3, 1.0 + 1.36 * math.sin(a) ** 0.72, 0.0))
    if b.lod == 2:
        for q in (-1, 1):
            x = q * 0.55
            plate(b, [(x - 0.08, -0.15, 0.06), (x + 0.08, -0.15, 0.06), (0.05 + q * 0.05, 2.36, 0.03)], "post", f"p{q}")
        b.poly([(0.46, 0.1, -0.06), (0.4, 0.1, -0.92), (0.4, 0.95, -0.92), (0.46, 0.85, -0.06)][::-1], "board", lambda p: (p[1], p[2] + 1), 0.95)
        return
    stick(b, bow, 0.085, slot="board", n=b.pick(4, 3, 3), caps=(False, False), key="bow", tone=0.9, up=(0, 0, 1))
    for q in (-1, 1):
        x, h = q * 0.55, (1.24, 1.14)[q > 0]
        stick(b, [(x + 0.02 * q, -0.15, 0), (x, h, 0)], 0.16, slot="post", n=b.pick(4, 3, 3), caps=(False, True), key=f"p{q}")
        if b.lod == 0:
            # Bast ties the bow to its post.
            b.grid([[(x + 0.1 * c, y, 0.1 * z) for c, z in ((-1, 1), (1, 1), (1, -1), (-1, -1))] for y in (h - 0.2, h - 0.13)], "canvas", None, 0.8, 40, True)
    # The leaf in its own frame: x from the hinge, turned back into the garden.
    with b.at((0.46, 0, -0.06), ry=math.radians(97)):
        L = 0.86
        if b.lod == 1:
            uv = b.plank("leaf", 1.0)
            for f in (False, True):
                z = -0.03 if f else 0.03
                b.grid([[(0.02, 0.12, z), (L, 0.12, z)], [(0.02, 0.85, z), (L, 0.85, z)]], "board", lambda i, j, p: uv(p[1], j), 1.0, flip=f)
            b.poly([(0.02, 0.85, 0.03), (L, 0.85, 0.03), (L, 0.85, -0.03), (0.02, 0.85, -0.03)], "board", None, 1.1)
            return
        for k in range(4):
            x = 0.1 + k * 0.22
            h = 0.76 + 0.2 * math.sin(math.pi * (0.12 + 0.76 * k / 3)) + b.rng(f"k{k}").uniform(-0.02, 0.02)
            stick(b, [(x, 0.1, 0.03), (x + 0.01, h, 0.03)], 0.13, 0.05, "board", caps=(False, True), tone=0.9 + 0.06 * ((k * 2) % 4), key=f"k{k}")
        for y in (0.26, 0.64):
            stick(b, [(0.0, y, -0.02), (L, y - 0.02, -0.02)], 0.05, 0.1, "post", key=f"r{y}")
        stick(b, [(0.06, 0.3, -0.02), (L - 0.08, 0.59, -0.02)], 0.045, 0.08, "post", caps=(False, False), key="brace")
