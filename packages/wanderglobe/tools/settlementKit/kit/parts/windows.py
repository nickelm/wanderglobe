"""Windows (group B): proud frames over a solid wall. The origin is the opening's bottom center on
the wall's face. Panes carry their own light in the vertex color: dusky at the foot, warm at the
head (README, "Panes")."""

import math

from ..lib import mix, part, segment_arch, span

PANE = 0.045


def pane_tone(y, height, k=1.0):
    """The day look of an oiled pane from sill to head."""
    t = min(1.0, max(0.0, y / height))
    return k * mix(0.36, 1.2, t ** 1.3)


@part("window-small", "detail", (0.9, 0.9, 0.25), (120, 26, 4), opening=(0.74, 0.86))
def window_small(b):
    half, spring, crown = 0.37, 0.76, 0.86
    head = segment_arch(half, spring, crown, b.pick(4, 2, 2))
    if b.lod == 2:
        b.poly([(-0.54, -0.12, 0.18), (0.54, -0.12, 0.18), (0.54, 1.02, 0.18), (-0.54, 1.02, 0.18)], "post", None, 0.95)
        b.poly([(-half, 0.0, 0.2), (half, 0.0, 0.2), (half, crown, 0.2), (-half, crown, 0.2)], "pane",
               None, lambda x, y, z: pane_tone(y, crown), ao=0)
        return
    r = b.rng("panes")
    if b.lod == 0:
        # Two lights of three panes, each set by hand at its own slant.
        for i in range(2):
            xs = (-half + i * half, i * half)
            for j in range(3):
                y0, y1 = j * 0.285, (0.285, 0.57, 0.92)[j]
                k = r.uniform(0.86, 1.08)
                corner = lambda x, y: (x, y, PANE + r.uniform(-0.006, 0.006))
                b.poly([corner(xs[0], y0), corner(xs[1], y0), corner(xs[1], y1), corner(xs[0], y1)], "pane", None,
                       lambda x, y, z, k=k: pane_tone(y, crown, k), ao=0.35)
        b.rib([(0.0, 0.0), (0.0, 0.88)], 0.07, PANE - 0.01, 0.092, bevel=0.018, tone=0.95, wobble=0)
        for y in (0.285, 0.57):
            b.rib([(-half, y), (half, y + 0.004)], 0.06, PANE - 0.01, 0.084, bevel=0.016, tone=0.95, wobble=0)
    else:
        b.poly([(-half, 0, PANE), (half, 0, PANE)] + [(x, y, PANE) for x, y in head[::-1]], "pane", None,
               lambda x, y, z: pane_tone(y, crown), ao=0.35)
        for q in ([(-0.04, 0, 0.08), (0.04, 0, 0.08), (0.04, crown, 0.08), (-0.04, crown, 0.08)],
                  [(-half, 0.36, 0.08), (half, 0.36, 0.08), (half, 0.44, 0.08), (-half, 0.44, 0.08)]):
            b.poly(q, "post", lambda p: (p[0], 0.17), 0.95)
    if b.lod == 0:
        sec = lambda w, f: [(w, -0.03), (w - 0.012, f - 0.02), (w - 0.03, f), (0.02, f), (-0.002, PANE - 0.01)]
        for s in (-1, 1):
            path = [(s * half, y, 0) for y in ((-0.02, spring + 0.03) if s < 0 else (spring + 0.03, -0.02))]
            b.sweep(path, sec(0.115, 0.125), "post", (0, 0, 1), False, (False, False), 1.0 + 0.04 * s, 50)
        # A lintel cut from a crooked branch, and a sill that throws the rain off the wall.
        path = [(x, crown + 0.055 - 0.42 * x * x, 0) for x in span(-0.53, 0.53, 4)]
        lintel = lambda t, i: [(-0.075, -0.03), (-0.075, 0.125), (-0.045, 0.158), (0.05, 0.158), (0.085, 0.125), (0.085, -0.03)]
        b.sweep(path, lambda t, i: [(q * (1 + 0.3 * math.sin(math.pi * t)), z) for q, z in lintel(t, i)[::-1]], "post", (0, 0, 1), False,
                (True, True), 1.06, 50)
        b.beam((-0.55, -0.055, 0.085), (0.55, -0.055, 0.085), 0.24, 0.11, "post", (0, 1, 0), 0.028, 1, tone=1.04)
    else:
        path = [(-half, 0, 0)] + [(x, y, 0) for x, y in head] + [(half, 0, 0)]
        b.sweep(path, [(0.13, 0.12), (0.0, 0.12)], "post", (0, 0, 1), False, (False, False), 1.0, 40)
        b.box((0, -0.05, 0.09), (1.1, 0.11, 0.22), "post", drop=("-z", "-y"))
