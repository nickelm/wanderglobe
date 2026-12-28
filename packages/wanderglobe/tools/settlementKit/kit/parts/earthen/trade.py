"""What tells a trade: an awning, a sign, a lantern, the smith's hearth and anvil."""

import math

from ...lib import BAY, part, smooth, solid, span
from .mud import HALF


@part("awning-cloth", "shell", (BAY, 0.6, 1.5), (220, 80, 12))
def awning_cloth(b):
    """A cloth over a shop front, tied to two poles that lean from the wall."""
    w = 1.12
    nx, nt = b.pick((8, 5), (4, 2), (2, 1))
    sag = lambda x, t: 0.1 * math.sin(math.pi * t) * (0.7 + 0.3 * math.cos(math.pi * x / w)) if b.lod < 2 else 0.06 * (0 < t < 1)
    at = lambda x, t: (x, 0.6 - 0.45 * t - sag(x, t), 0.02 + 1.45 * t)
    xs = span(-w, w, nx)
    rows = [[at(x, t) for x in xs] for t in span(1, 0, nt)]
    # Stripes woven into it.
    band = lambda x, y, z: 0.78 if b.lod < 2 and int((x + w) / (2 * w / 8) - 1e-6) % 2 else 1.08
    uv = lambda i, j, p: (p[0] + w, 1.5 - p[2])
    b.grid(rows, "cloth", uv, band, 70)
    b.grid([[(x, y - 0.012, z) for x, y, z in r] for r in rows], "cloth", uv, 0.62, 70, flip=True)
    if b.lod == 2:
        b.grid([[(x, y - 0.17, z) for x, y, z in rows[0]], rows[0]], "cloth", None, 1.0, 70)
        return
    low = [(x, y - 0.16 - (0.03 if k % 2 else 0), z + 0.01) for k, (x, y, z) in enumerate(rows[0])]
    b.grid([low, rows[0]], "cloth", None, band, 70)
    b.grid([[(x, y, z - 0.012) for x, y, z in low], [(x, y, z - 0.012) for x, y, z in rows[0]]], "cloth", None, 0.7, 70, flip=True)
    for s in (-1, 1):
        b.beam((s * (w - 0.02), -0.12, -0.05), (s * (w - 0.02), 0.16, 1.5), 0.05, 0.05, "post", (0, 1, 0), 0.0, 1, key=f"pole{s}")


@part("sign-bracket", "detail", (0.12, 0.9, 1.0), (80, 30, 12), anchors={"sign": (0, 0.42, 0.55)})
def sign_bracket(b):
    """A pole from the wall with a board hung from it."""
    if b.lod < 2:
        b.beam((0, 0.8, -0.08), (0, 0.84, 0.95), 0.07, 0.07, "post", (0, 1, 0), 0.015, 1, key="pole")
        if b.lod == 0:
            for z in (0.3, 0.8):
                b.box((0, 0.74, z), (0.02, 0.14, 0.02), "iron", drop=("+y", "-y"))
    b.box((0, 0.42, 0.55), (0.05, 0.52, 0.66), "board", 1.05, 0.02)


@part("lantern-bracket", "detail", (0.4, 0.6, 0.5), (80, 60, 30), anchors={"lamp": (0, 0.2, 0.34)})
def lantern_bracket(b):
    """A pierced clay lamp hung from a peg."""
    n = b.pick(8, 5, 4)
    if b.lod < 2:
        b.beam((0, 0.5, -0.06), (0, 0.54, 0.38), 0.045, 0.045, "post", (0, 1, 0), 0.0, 1, key="peg")
        b.box((0, 0.46, 0.34), (0.015, 0.14, 0.015), "iron", drop=("+y", "-y"))
    with b.at((0, 0.06, 0.34)):
        b.lathe(b.pick([(0.05, 0), (0.12, 0.06)], [(0.05, 0), (0.12, 0.06)], [(0.05, 0), (0.12, 0.06)]), n, "earth", tone=1.2)
        b.lathe([(0.115, 0.06), (0.115, 0.22)], n, "pane")
        b.lathe([(0.13, 0.22), (0.05, 0.34), (0.0, 0.36)], n, "earth", tone=1.2)


@part("forge-hood", "shell", (2.4, 3.6, 1.6), (90, 90, 40), anchors={"smoke": (0, 3.7, 0.55)},
      solids=[solid((0, 0.4, 0.65), (1.0, 0.4, 0.65)), solid((0, 2.6, 0.5), (0.75, 1.0, 0.5))])
def forge_hood(b):
    """The smith's hearth: a table of mud, the fire on it, and a hood that draws to a stack."""
    def ring(hx, hz, y, c):
        if b.lod == 2:
            return [(-hx, y, 0), (-hx, y, hz), (hx, y, hz), (hx, y, 0)]
        return [(-hx, y, -0.03), (-hx, y, hz - c), (c - hx, y, hz), (hx - c, y, hz), (hx, y, hz - c), (hx, y, -0.03)]

    soot = lambda x, y, z: (0.86 + 0.1 * smooth(0, 0.6, y)) * (1 - 0.3 * smooth(3, 3.6, y))
    b.grid([ring(1.05, 1.32, 0, 0.12), ring(1.0, 1.28, 0.74, 0.12), ring(0.94, 1.22, 0.8, 0.12)], "plaster", None, soot, 60)
    b.poly(ring(0.94, 1.22, 0.8, 0.12), "plaster", None, 0.7, ao=0.5) if b.lod == 2 else b.poly(ring(0.94, 1.22, 0.8, 0.12), "plaster", None, 0.7)
    b.grid([ring(0.85, 1.05, 1.62, 0.12), ring(0.84, 1.03, 1.8, 0.12), ring(0.45, 0.8, 2.55, 0.1), ring(0.4, 0.72, 3.6, 0.08)], "plaster", None, soot, 60)
    b.poly(ring(0.4, 0.72, 3.6, 0.08), "pane", None, 0.2, ao=0)
    b.poly(ring(0.85, 1.05, 1.62, 0.12)[::-1], "plaster", None, 0.35)
    if b.lod < 2:
        for s in (-1, 1):
            b.box((s * 0.74, 1.2, 0.86), (0.2, 0.84, 0.24), "plaster", 0.85, drop=("+y", "-y"))
        n = b.pick(9, 5, 0)
        b.poly([(0.42 * math.cos(a), 0.815, 0.55 - 0.3 * math.sin(a)) for a in span(0, 2 * math.pi, n)[:-1]], "pane", None, 1.2, 80, (0, 0.92, 0.55), ao=0)


@part("anvil", "prop", (0.7, 0.75, 0.4), (70, 50, 40), pose="ground", solids=[solid((0, 0.36, 0), (0.3, 0.36, 0.2))])
def anvil(b):
    """A block of iron on a stump."""
    b.lathe([(0.24, 0), (0.21, 0.5), (0.0, 0.5)], b.pick(9, 6, 4), "post", tone=0.9)
    b.box((0, 0.56, 0), (0.24, 0.14, 0.16), "iron", 1.2, drop=("-y",))
    b.box((0.02, 0.68, 0), (0.5, 0.12, 0.2), "iron", 1.35, 0.02)
    if b.lod < 2:
        b.poly([(0.27, 0.62, 0.1), (0.27, 0.62, -0.1), (0.27, 0.74, -0.1), (0.27, 0.74, 0.1)], "iron", None, 1.3, 60, (0.46, 0.71, 0))
