"""The guild's banner, one and the same in every kit (D-1391): long, in the slot `leaf`,
to which the renderer gives the color of the settlement's realm (D-1431), with three pale steps on it."""

import math

from .lib import span


def sheet(b, rows, slot, tone, uv=None, gap=0.012, back=0.72):
    """A cloth seen from both sides; `rows` are (x, y, z) from its foot up, facing +z."""
    b.grid(rows, slot, uv, tone, 60)
    b.grid([[(x, y, z - gap) for x, y, z in r] for r in rows], slot, uv, back, 60, flip=True)


def steps(b, w, top, z, n, slot="canvas", size=1.0):
    """The guild's sign: three stepped blocks, each narrower than the one under it, `n` times."""
    for k in range(n):
        y0 = top - k * 1.15 * size
        for j, half in enumerate((0.17, 0.27, 0.37)):
            h = 0.16 * size
            y = y0 - j * 0.21 * size
            for s in (1, -1):
                q = [(-half * w, y - h, s * z), (half * w, y - h, s * z), (half * w, y, s * z), (-half * w, y, s * z)]
                b.poly(q if s > 0 else q[::-1], slot, None, 1.12, ao=0)


def long_banner(b, w, top, long, n):
    """A swallow-tailed banner hung from a yard, its foot swung a little out."""
    # An instance is tinted by the slot with the most vertices of its kind: the banner's, not its sign's.
    m = b.pick(13, 4 * n, 2)
    swing = lambda y: 0.0 if b.lod == 2 else 0.05 * math.sin(3.2 * (top - y) / long)
    xs = b.pick((-w / 2, -w / 4, 0.0, w / 4, w / 2), (-w / 2, 0.0, w / 2), (-w / 2, w / 2))
    rows = []
    for y in span(top - long, top, m):
        tail = 0.45 if y < top - long + 0.01 and b.lod < 2 else 0
        rows.append([(x, y + tail * (1 - 2 * abs(x) / w), swing(y)) for x in xs])
    sheet(b, rows, "leaf", 1.0, lambda i, j, p: (p[0], p[1]))
    if b.lod < 2:
        steps(b, w, top - 0.45, 0.085, n)
    else:
        for s in (1, -1):
            q = [(-0.3 * w, top - 0.62 * long, s * 0.03), (0.3 * w, top - 0.62 * long, s * 0.03), (0.3 * w, top - 0.2 * long, s * 0.03), (-0.3 * w, top - 0.2 * long, s * 0.03)]
            b.poly(q if s > 0 else q[::-1], "canvas", None, 0.95, ao=0)
