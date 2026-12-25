"""The palisade of a small town and its gate (group C). The line of the logs is z = 0, the field
lies toward +z."""

import math

from ..lib import BAY, part, solid
from .props_common import plate, spike, stick

HALF = BAY / 2


@part("palisade-bay", "prop", (BAY, 3.2, 0.5), (160, 36, 6), tile=True, ground=0.0, pose="ground",
      solids=[solid((0, 1.5, 0), (HALF, 1.6, 0.2))])
def palisade_bay(b):
    """Seven pointed logs, none of a height with its neighbor, pegged to a rail on the town's side."""
    if b.lod == 2:
        for f in (1, -1):
            plate(b, [(-HALF * f, -0.5, 0.19 * f), (HALF * f, -0.5, 0.19 * f), (HALF * f, 2.75, 0.16 * f), (-HALF * f, 2.75, 0.16 * f)], "post", f"f{f}")
            b.poly([(-HALF * f, 2.75, 0.16 * f), (HALF * f, 2.75, 0.16 * f), (0, 3.24, 0)], "post", None, 1.2)
        return
    n = b.pick(7, 3, 1)
    r = b.rng("logs")
    w = [r.uniform(0.86, 1.14) for _ in range(n)]
    x = -HALF
    for k in range(n):
        d = w[k] * BAY / sum(w)
        x += d / 2
        h = (2.6, 2.78, 2.5, 2.72, 2.84, 2.58, 2.7)[k] if b.lod == 0 else (2.62, 2.8, 2.68)[k]
        lean = r.uniform(-0.03, 0.03) if 0 < k < n - 1 else 0
        z = r.uniform(-0.03, 0.03) if b.lod == 0 else 0
        spike(b, [(x, -0.5, z), (x + lean, h, z * 0.5)], d * (1.12 if b.lod == 0 else 1.42), 0.42, "post", b.pick(6, 4, 3), 0.94, r.uniform(0.86, 1.14), f"log{k}", 1.35, None if b.lod == 0 else 0.52)
        x += d / 2
    if b.lod == 0:
        for y in (0.9, 2.05):
            stick(b, [(-HALF, y, -0.2), (HALF, y, -0.2)], 0.12, 0.17, "board", key=f"rail{y}", tone=0.95)
    else:
        stick(b, [(-HALF, 1.6, -0.22), (HALF, 1.6, -0.22)], 0.12, 0.17, "board", n=3, caps=(False, False), key="rail")


@part("palisade-gate", "prop", (4.8, 4.2, 1.9), (300, 70, 14), ground=0.0, pose="ground", opening=(3.2, 3.4), anchors={"lamp": (1.35, 2.75, 0.32), "door": (0, 0, 0)},
      solids=[solid((-2.0, 1.7, 0), (0.4, 1.7, 0.25)), solid((2.0, 1.7, 0), (0.4, 1.7, 0.25)), solid((-1.62, 1.55, -0.95), (0.1, 1.55, 0.8)),
              solid((1.62, 1.55, -0.95), (0.1, 1.55, 0.8))])
def palisade_gate(b):
    """Two whole trunks carry a bent lintel; the leaves stand open toward the town."""
    if b.lod == 2:
        for s in (-1, 1):
            for f in (1, -1):
                a, c = sorted((s * 1.62, s * 2.4))
                plate(b, [(a * f if f > 0 else c, -0.5, 0.2 * f), (c if f > 0 else a, -0.5, 0.2 * f), (c if f > 0 else a, 3.4, 0.2 * f), (a if f > 0 else c, 3.4, 0.2 * f)], "post", f"p{s}{f}")
        for f in (1, -1):
            plate(b, [(-2.4 * f, 3.35, 0.26 * f), (2.4 * f, 3.35, 0.26 * f), (2.4 * f, 3.97, 0.26 * f), (-2.4 * f, 3.97, 0.26 * f)], "post", f"l{f}", 0.9)
        for s in (-1, 1):
            pts = [(s * 1.62, 0.05, -0.15), (s * 1.62, 0.05, -1.7), (s * 1.62, 3.1, -1.7), (s * 1.62, 3.1, -0.15)]
            plate(b, pts if s > 0 else pts[::-1], "board", f"d{s}")
        return
    n = b.pick(7, 5, 3)
    for s in (-1, 1):
        lean = 0.05 * s if s > 0 else 0.02
        path = [(s * 1.86, -0.5, 0), (s * 1.88 + lean, 1.7, 0.02), (s * 1.86, 3.72, 0)]
        stick(b, path if b.lod == 0 else [path[0], path[2]], 0.52, slot="post", n=n, taper=0.86, caps=(False, True), key=f"trunk{s}", crease=60, tone=0.98)
        # A log of the palisade beside each trunk closes the line.
        spike(b, [(s * 2.24, -0.5, 0), (s * 2.24, 2.75, 0)], 0.36, 0.42, "post", b.pick(6, 4, 3), 0.94, 1.05, f"log{s}", 1.35)
    if b.lod == 0:
        # The lintel was chosen for its bow; a second beam lies on its shoulders.
        stick(b, [(-2.42, 3.62, 0.0), (-0.8, 3.72, 0.03), (0.9, 3.74, 0.02), (2.44, 3.58, 0)], 0.42, 0.44, "post", 6, key="lintel", crease=60, tone=0.92, turn=0.3)
        for s in (-1, 1):
            stick(b, [(s * 1.72, 2.72, 0), (s * 1.02, 3.6, 0)], 0.2, 0.17, "post", caps=(False, False), key=f"knee{s}", tone=1.05)
        for k, x in enumerate((-1.86, 1.86)):
            with b.at((x, 3.9, 0), rz=(0.12, -0.1)[k]):
                stick(b, [(0, -0.12, -0.3), (0.02, 0.0, 0.29)], 0.13, 0.15, "board", key=f"peg{k}", tone=1.1)
    else:
        stick(b, [(-2.42, 3.72, 0), (2.44, 3.72, 0)], 0.5, 0.46, "post", 4, key="lintel", tone=0.92)
    for s in (-1, 1):
        # A leaf in its own frame: x from the hinge toward its free edge, its outer face at +z.
        with b.at((s * 1.6, 0, -0.18), ry=math.radians(90 + 4 * s)):
            z = 0.03
            L = 1.5
            if b.lod == 1:
                for f in (1, -1):
                    plate(b, [(0 if f > 0 else L, 0.1, z * f), (L if f > 0 else 0, 0.1, z * f), (L if f > 0 else 0, 3.1, z * f), (0 if f > 0 else L, 3.1, z * f)], "board", f"leaf{s}{f}")
                plate(b, [(0, 3.1, z), (L, 3.1, z), (L, 3.1, -z), (0, 3.1, -z)], "board", f"leaft{s}")
                continue
            m = 5
            for k in range(m):
                r = b.rng(f"leaf{s}{k}")
                w = L / m
                x = (k + 0.5) * w
                stick(b, [(x, 0.1 + r.uniform(-0.03, 0.03), 0), (x, 3.08 + r.uniform(-0.1, 0.07), 0)], w - 0.008, 0.07, "board", caps=(False, True), tone=r.uniform(0.86, 1.12), key=f"leaf{s}{k}")
            for q in (1, -1):
                for y in ((0.55, 2.6) if q * s < 0 else (0.5, 2.55)):
                    if q * s < 0:
                        stick(b, [(-0.02, y, 0.075 * q), (L - 0.04, y, 0.075 * q)], 0.08, 0.2, "post", caps=(False, True), key=f"bar{s}{q}{y}")
                    else:
                        b.poly([(-0.05, y - 0.06, 0.05 * q), (1.2, y - 0.035, 0.05 * q), (1.2, y + 0.035, 0.05 * q), (-0.05, y + 0.06, 0.05 * q)][:: q], "iron")
            q = -s
            stick(b, [(0.08, 0.7, 0.07 * q), (L - 0.12, 2.46, 0.07 * q)], 0.07, 0.17, "post", caps=(False, False), key=f"brace{s}")
