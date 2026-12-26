"""Doors (group B): proud frames over a solid wall. The origin is the opening's bottom center on
the wall's face; the leaf stands 7.5 cm out, clear of a wall's timbers, and the frame round it."""

import math

from ..lib import basket_arch, mix, part, solid, span

LEAF = 0.078
FRONT = 0.2


def frame_section(w, front, back, bevel=0.03):
    """A frame's section, from its outer side over the front to the reveal; a = 0 is the opening."""
    return [(w, -0.03), (w, front - bevel), (w - bevel, front), (bevel, front), (0.0, front - bevel), (-0.005, back)]


def strap(b, y, x0, x1, z, key):
    """A forged strap hinge, wide at the pin and split to a blunt leaf at its end."""
    d = 1 if x1 > x0 else -1
    path = [(x0, y), (mix(x0, x1, 0.72), y), (mix(x0, x1, 0.86), y), (x1, y)]
    width = lambda t: 0.085 if t < 0.5 else 0.06 if t < 0.78 else 0.115 if t < 0.95 else 0.03
    b.rib(path if d > 0 else path, width, z - 0.005, z + 0.022, "iron", 0.012, (False, False), 1.0, key=key, wobble=0)


def ring_handle(b, x, y, z, r=0.075, t=0.018):
    """An iron ring on its plate."""
    b.poly([(x + 0.055 * math.cos(a), y + 0.075 * math.sin(a), z + 0.012) for a in span(0, 2 * math.pi, 6)[:-1]], "iron", None, 0.9)
    rows = []
    for i in range(7):
        a = math.pi / 2 + 2 * math.pi * i / 6
        c, s = math.cos(a), math.sin(a)
        sec = [(r + t, 0), (r, t), (r - t, 0)]
        rows.append([(x + q * c, y - r + q * s, z + 0.03 + h) for q, h in sec])
    b.grid(rows, "iron", None, 1.15, 75)


@part("door-basket", "detail", (1.66, 2.4, 0.35), (220, 50, 6), opening=(1.1, 2.1),
      anchors={"door": (0, 0, 0.2), "lamp": (0.98, 1.85, 0.05)})
def door_basket(b):
    half, spring, crown = 0.55, 1.62, 2.1
    n = b.pick(8, 4, 2)
    arch = basket_arch(half, spring, crown, n)
    if b.lod == 2:
        w = 0.3
        out = basket_arch(half + w, spring, crown + w, 2)
        b.poly([(-half - w, -0.07, FRONT + 0.035), (half + w, -0.07, FRONT + 0.035)] + [(x, y, FRONT + 0.035) for x, y in out[::-1]], "post", lambda p: (p[1], 0.1), 0.95)
        b.poly([(-half, 0.05, FRONT + 0.05), (half, 0.05, FRONT + 0.05)] + [(x, y, FRONT + 0.05) for x, y in arch[::-1]], "paint", lambda p: (p[1], p[0]), 0.8)
        return
    # The leaf: upright planks under the arch, their tops behind the frame.
    if b.lod == 0:
        r = b.rng("planks")
        w = [r.uniform(0.85, 1.2) for _ in range(5)]
        xs = [-half - 0.02]
        for k in w:
            xs.append(xs[-1] + k * (2 * half + 0.04) / sum(w))
        ell = lambda x: spring + (crown - spring + 0.05) * (max(0.0, 1 - (abs(x) / (half + 0.06)) ** 2.6)) ** 0.5
        for a, c in zip(xs, xs[1:]):
            z, t, g = LEAF + r.uniform(-0.004, 0.008), r.uniform(0.88, 1.1), 0.013
            cols = [(a, LEAF - 0.018), (a + g, z), (c - g, z), (c, LEAF - 0.018)]
            board = b.plank(f"p{a:.3f}", 2.2)
            uv = lambda i, j, p, a=a, c=c, board=board: board(p[1], (p[0] - a) / (c - a))
            # Paint wears off at the foot, where boots and snow meet it.
            b.grid([[(x, y if y < 1 else ell(x), q) for x, q in cols] for y in (0.06, 0.45, 2.0)], "paint", uv,
                   lambda x, y, q, t=t: t * (0.82 if y < 0.2 else 1.0 if y < 1 else 0.94), 40)
        strap(b, 0.5, -half + 0.01, 0.3, LEAF + 0.008, "s0")
        strap(b, 1.5, -half + 0.01, 0.3, LEAF + 0.008, "s1")
        ring_handle(b, 0.36, 1.08, LEAF + 0.006)
    else:
        b.poly([(-half, 0.05, LEAF), (half, 0.05, LEAF)] + [(x, y, LEAF) for x, y in arch[::-1]], "paint", lambda p: (p[1], p[0]), 0.95)
        for y in (0.5, 1.5):
            b.poly([(-half, y - 0.04, LEAF + 0.02), (0.28, y - 0.04, LEAF + 0.02), (0.28, y + 0.04, LEAF + 0.02), (-half, y + 0.04, LEAF + 0.02)], "iron")
    # The frame: two stout jambs, thick at the foot, and a bent head let in between them.
    if b.lod == 0:
        jw = lambda t: mix(0.3, 0.255, min(1, t * 1.6))
        for s in (-1, 1):
            path = [(s * half, y, 0) for y in (0.0, 0.75, spring + 0.12)]
            if s > 0:
                path = path[::-1]
            sec = lambda t, i, s=s: frame_section(jw(t if s < 0 else 1 - t), FRONT + 0.004 * s, LEAF - 0.03)
            b.sweep(path, sec, "post", (0, 0, 1), False, (False, False), 0.97 if s < 0 else 1.03, 50)
        head = lambda t, i: frame_section(0.25 + 0.05 * math.sin(math.pi * t), FRONT + 0.03, LEAF - 0.03)
        pts = [(x, y + (0.0 if 0 < i < n else -0.03), 0) for i, (x, y) in enumerate(arch)]
        b.sweep(pts, head, "post", (0, 0, 1), False, (True, True), 1.08, 50)
        # A wedge drives the head tight, and the threshold is a worn stone.
        with b.at((0, crown - 0.03, 0)):
            z0, z1 = FRONT + 0.02, FRONT + 0.062
            f = [(-0.06, 0.0), (0.06, 0.0), (0.095, 0.38), (-0.095, 0.38)]
            g = [(-0.04, 0.02), (0.04, 0.02), (0.07, 0.355), (-0.07, 0.355)]
            b.grid([[(x, y, z0) for x, y in f], [(x, y, z1) for x, y in g]], "post", lambda i, j, p: (p[1], 0.05 + p[0]), 0.92, 40, True)
            b.poly([(x, y, z1) for x, y in g], "post", lambda p: (p[1], 0.1 + p[0]), 0.95)
        b.beam((-0.8, 0.0, 0.13), (0.8, 0.0, 0.13), 0.3, 0.16, "stone", (0, 1, 0), 0.035, 2, tone=1.0)
    else:
        path = [(-half, 0, 0)] + [(x, y, 0) for x, y in arch] + [(half, 0, 0)]
        b.sweep(path, [(0.29, 0.0), (0.29, FRONT + 0.03), (0.0, FRONT + 0.03), (0.0, LEAF)], "post", (0, 0, 1), False, (False, False), 1.0, 40)
        b.box((0, 0.0, 0.14), (1.7, 0.15, 0.28), "stone", drop=("-z", "-y"))
