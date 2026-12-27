"""What leans on an earthen house or lies about it: ladders, a buttress, brushwood, washing, and
the earth its walls fall back to."""

import math

from ...lib import BAY, part, smooth, solid, span
from .court import lean_mat
from .mud import HALF, pierced, round_head, splash, tone_of

# A ladder's lean: its run over its rise, as the grammar's LADDER has it.
LEAN = 0.12 / 0.28


@part("ladder-poles", "prop", (0.56, 4.0, 1.72), (290, 50, 4))
def ladder_poles(b):
    """Two crooked poles with rungs lashed across. Its origin is where the rungs' line meets the
    head, 3 m over its foot; the poles go on a meter for the hands."""
    at = lambda x, y: (x, y, -y * LEAN)
    if b.lod == 2:
        b.poly([at(-0.25, -3.0), at(0.25, -3.0), at(0.25, 0.95), at(-0.25, 0.95)], "post", None, 0.7)
        return
    for s in (-1, 1):
        b.beam(at(s * 0.25, -3.05), at(s * 0.22, 0.95 - 0.1 * (s > 0)), 0.075, 0.075, "post", (0, 0, 1), b.pick(0.02, 0, 0),
               b.pick(4, 1, 1), 0.02, key=f"pole{s}")
    r = b.rng("rungs")
    n = 11
    for k in range(n):
        y = -0.28 * k + r.uniform(-0.015, 0.015) - 0.03
        o = r.uniform(0.02, 0.07)
        p, q = at(-0.27 - o, y + r.uniform(-0.02, 0.02)), at(0.27 + r.uniform(0.02, 0.07), y)
        if b.lod:
            b.poly([(p[0], p[1] - 0.025, p[2] + 0.05), (q[0], q[1] - 0.025, q[2] + 0.05), (q[0], q[1] + 0.025, q[2] + 0.03), (p[0], p[1] + 0.025, p[2] + 0.03)], "post", None, 0.95)
            continue
        b.beam((p[0], p[1], p[2] + 0.03), (q[0], q[1], q[2] + 0.03), 0.045, 0.045, "post", (0, 1, 0), 0.0, 1, key=f"rung{k}")


@part("ladder-sill", "prop", (0.9, 0.12, 0.42), (70, 50, 2))
def ladder_sill(b):
    """The worn boards at a ladder's head, on two of the roof's poles."""
    if b.lod == 2:
        b.poly([(-0.42, 0, 0.27), (0.42, 0, 0.27), (0.42, 0, -0.1), (-0.42, 0, -0.1)], "board", None, 0.9)
        return
    for s in (-1, 1):
        b.beam((s * 0.36, -0.085, -0.1), (s * 0.37, -0.09, 0.32), 0.09, 0.09, "post", (0, 1, 0), 0.0, 1, key=f"pole{s}")
    for k in range(b.pick(3, 2, 0)):
        w = 0.37 / b.pick(3, 2, 1)
        z = -0.1 + w * (k + 0.5)
        b.box((0.01 * (k % 2), -0.02, z), (0.88, 0.04, w - 0.012), "board", 0.95 + 0.06 * (k % 2))


@part("gate-arch-mud", "shell", (BAY, 2.9, 0.6), (560, 180, 50), opening=(1.5, 2.25), anchors={"door": (0, 0, 0)},
      solids=[solid((-0.975, 1.45, -0.18), (0.225, 1.45, 0.22)), solid((0.975, 1.45, -0.18), (0.225, 1.45, 0.22)),
              solid((0, 2.6, -0.18), (0.75, 0.3, 0.22))])
def gate_arch_mud(b):
    """An arch in a court's wall, with no leaf to it: whoever comes, comes in."""
    h, z0, z1 = 2.72, 0.04, -0.4
    head = round_head(0.75, 1.55, 0.7)
    with b.at((0, 0, z0)):
        pierced(b, h, 0.75, 0, head, 0.22, w=BAY)
    with b.at((0, 0, z1), ry=math.pi):
        pierced(b, h, 0.75, 0, head, 0.22, w=BAY)
    # Its crown, worn round, over the two faces, and the ends over the lower wall.
    xs = span(-HALF, HALF, b.pick(8, 4, 1))
    prof = b.pick([(h, z0), (h + 0.12, z0 - 0.09), (h + 0.17, (z0 + z1) / 2), (h + 0.12, z1 + 0.09), (h, z1)],
                  [(h, z0), (h + 0.16, (z0 + z1) / 2), (h, z1)], [(h, z0), (h, z1)])
    rise = lambda x, y: y + (0.05 * b.noise("crown", x, cell=0.7) * b.joint(x) if b.lod == 0 and y > h else 0)
    b.grid([[(x, rise(x, y), z) for x in xs] for y, z in prof], "plaster", lambda i, j, p: (p[0] + HALF, p[2]), 1.03, 70)
    for s in (-1, 1):
        end = [(s * HALF, 0, z0 + 0.1), (s * HALF, 1.1, z0)] + [(s * HALF, y, z) for y, z in prof] + [(s * HALF, 1.1, z1), (s * HALF, 0, z1 - 0.1)]
        b.poly(end if s > 0 else end[::-1], "plaster", lambda p: (p[2], p[1]), 0.95, 30)


@part("heap-mud", "shell", (1.7, 0.5, 1.7), (110, 40, 8), pose="ground")
def heap_mud(b):
    """Fallen wall gone back to earth, a few bricks of it still whole."""
    n = b.pick(11, 7, 4)
    rings = b.pick((1.0, 0.72, 0.42, 0.18), (1.0, 0.5), (1.0,))
    lift = lambda k: 0.46 * (1 - k * k) ** 1.4
    rag = lambda i, k: 1 + 0.17 * b.noise("rag", math.cos(2 * math.pi * i / n) * 2, math.sin(2 * math.pi * i / n) * 2, k, cell=0.8)
    rows = [[(0.85 * k * rag(i, k) * math.cos(2 * math.pi * i / n), lift(k) * (1 + 0.25 * (rag(i, k) - 1) * 6), -0.85 * k * rag(i, k) * math.sin(2 * math.pi * i / n))
             for i in range(n)] for k in rings]
    if len(rows) > 1:
        b.grid(rows, "plaster", lambda i, j, p: (p[0], p[2]), lambda x, y, z: 0.86 + 0.3 * y, 75, closed=True)
    b.poly(rows[-1], "plaster", lambda p: (p[0], p[2]), 0.98, 75, center=(0.03, 0.47, 0.02))
    if b.lod:
        return
    r = b.rng("bricks")
    for k in range(3):
        a = 0.7 + 2.1 * k
        with b.at((0.42 * math.cos(a), 0.3 - 0.05 * k, 0.42 * math.sin(a)), ry=r.uniform(0, 3), rz=r.uniform(-0.5, 0.5)):
            b.box((0, 0, 0), (0.36, 0.12, 0.17), "plaster", r.uniform(0.9, 1.1), drop=("-y",))


@part("buttress-mud", "shell", (0.8, 2.4, 0.62), (44, 16, 6), solids=[solid((0, 0.5, 0.22), (0.36, 0.5, 0.26)), solid((0, 1.4, 0.1), (0.3, 0.4, 0.14))])
def buttress_mud(b):
    """Mud heaped against a wall that had begun to lean, and smoothed by hand."""
    ys = b.pick((0, 0.5, 1.2, 1.9, 2.4), (0, 1.1, 2.4), (0, 2.4))
    out = lambda y: 0.05 + 0.55 * (1 - y / 2.4) ** 0.85
    half = lambda y: 0.4 - 0.12 * y / 2.4
    prof = lambda y: [(-half(y), 0.0), (-half(y) * 0.72, out(y) * 0.8), (0.0, out(y)), (half(y) * 0.72, out(y) * 0.8), (half(y), 0.0)] if b.lod == 0 else [(-half(y), 0.0), (0.0, out(y)), (half(y), 0.0)]
    b.grid([[(x, y, z - 0.02) for x, z in prof(y)] for y in ys], "plaster", lambda i, j, p: (p[0], p[1]), lambda x, y, z: splash(y), 80)
    top = [(x, 2.4, z - 0.02) for x, z in prof(2.4)]
    b.poly(top, "plaster", None, 1.05, 80)


@part("shade-bay", "shell", (BAY, 2.4, 2.4), (300, 60, 4), tile=True)
def shade_bay(b):
    """The mat and the poles of a long shade; its posts stand at the joints."""
    lean_mat(b)


@part("shade-post", "shell", (0.18, 2.4, 2.4), (60, 14, 2), solids=[solid((0, 1.1, 2.2), (0.08, 1.1, 0.08))])
def shade_post(b):
    if b.lod == 2:
        b.poly([(-0.06, 0, 2.2), (0.06, 0, 2.2), (0.06, 2.1, 2.2), (-0.06, 2.1, 2.2)], "post", None, 0.8)
        return
    b.beam((0, -0.05, 2.2), (0.02, 2.12, 2.2), 0.14, 0.14, "post", (0, 0, 1), b.pick(0.03, 0, 0), b.pick(3, 1, 1), 0.025, (False, False), key="post")


@part("fuel-stack", "prop", (1.6, 0.8, 0.62), (320, 120, 12), pose="ground", solids=[solid((0, 0.36, 0), (0.76, 0.36, 0.28))])
def fuel_stack(b):
    """Brushwood and split roots, stacked for the oven."""
    if b.lod == 2:
        b.box((0, 0.36, 0), (1.5, 0.72, 0.52), "post", 0.8, drop=("-y",))
        return
    r = b.rng("wood")
    rows = b.pick(5, 3, 0)
    y = 0.0
    for k in range(rows):
        n = b.pick(7 - k // 2, 5 - k, 0)
        rad = b.pick(0.075, 0.13, 0)
        w = 1.44 - 0.09 * k
        for i in range(n):
            x = -w / 2 + w * (i + 0.5) / n + r.uniform(-0.03, 0.03)
            q = rad * r.uniform(0.8, 1.15)
            l = r.uniform(0.24, 0.31)
            ring = [(q * math.cos(2 * math.pi * j / 4 + k), q * math.sin(2 * math.pi * j / 4 + k)) for j in range(4)]
            b.sweep([(x, y + rad, -l), (x + r.uniform(-0.04, 0.04), y + rad, l)], ring, "post", (0, 1, 0), True, (False, True),
                    r.uniform(0.75, 1.15), 60, key=f"log{k}/{i}")
        y += rad * 1.9


@part("drying-line", "prop", (2.8, 1.75, 0.34), (230, 60, 6), pose="ground",
      solids=[solid((-1.3, 0.85, 0), (0.07, 0.85, 0.07)), solid((1.3, 0.85, 0), (0.07, 0.85, 0.07))])
def drying_line(b):
    """Washing on a rope between two poles."""
    if b.lod < 2:
        for s in (-1, 1):
            b.beam((s * 1.3, 0, 0), (s * 1.34, 1.72, 0.03 * s), 0.07, 0.07, "post", (0, 0, 1), 0.0, b.pick(2, 1, 1), 0.015, key=f"pole{s}")
    droop = lambda x: 1.62 - 0.1 * (1 - (x / 1.32) ** 2)
    if b.lod == 0:
        xs = span(-1.32, 1.32, 6)
        b.sweep([(x, droop(x), 0) for x in xs], [(0.009, 0), (-0.005, 0.008), (-0.005, -0.008)], "post", (0, 1, 0), True, (False, False), 0.8, 60)
    r = b.rng("cloth")
    for k, (x, w, h) in enumerate(((-0.78, 0.72, 0.92), (0.06, 0.62, 0.6), (0.8, 0.7, 1.05))):
        nx, ny = b.pick((4, 3), (2, 1), (1, 1))
        t = r.uniform(0.8, 1.2)
        fold = lambda u, v: 0.05 * math.sin(u * 7 + k) * (1 - v) + 0.05 * (1 - v) if b.lod < 2 else 0.0
        rows = [[(x - w / 2 + w * u, droop(x) - h * (1 - v), fold(u, v)) for u in span(0, 1, nx)] for v in span(0, 1, ny)]
        uv = lambda i, j, p: (p[0], p[1])
        b.grid(rows, "cloth", uv, t, 70)
        if b.lod < 2:
            b.grid([[(q[0], q[1], q[2] - 0.012) for q in row] for row in rows], "cloth", uv, t * 0.7, 70, flip=True)
