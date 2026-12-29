"""What the raised kit is made of: round poles, split laths, plaited panels, sheets with two sides."""

import math

from ...lib import BAY, span

HALF = BAY / 2


def ring(r, n, turn=0.0):
    """A round section, counterclockwise."""
    return [(r * math.cos(turn + 2 * math.pi * k / n), r * math.sin(turn + 2 * math.pi * k / n)) for k in range(n)]


def pole(b, p, q, r, slot="post", n=None, segs=None, tone=1.0, bow=0.0, taper=1.0, caps=(True, True), up=(0, 1, 0), key="pole"):
    """A round pole from p to q, a little crooked near by."""
    n = n or b.pick(7, 4, 3)
    k = segs or b.pick(3, 1, 1)
    path = []
    for i in range(k + 1):
        t = i / k
        w = [p[c] + (q[c] - p[c]) * t for c in range(3)]
        s = 4 * t * (1 - t)
        w = [w[c] + up[c] * bow * s + (0.35 * r * b.noise(key + "xyz"[c], *w, cell=0.8) * s if b.lod == 0 else 0) for c in range(3)]
        path.append(w)
    prof = lambda t, i: ring(r * (1 + (taper - 1) * t), n, 0.3)
    b.sweep(path, prof, slot, up, True, caps, tone, 70, key=key)


def tie(b, at, r, axis="y", slot="canvas", tone=0.9, wide=0.07):
    """A lashing round a pole."""
    if b.lod:
        return
    n = 6
    pts = ring(r, n)
    place = {"y": lambda a, c, h: (at[0] + a, at[1] + h, at[2] - c), "x": lambda a, c, h: (at[0] + h, at[1] + c, at[2] - a),
             "z": lambda a, c, h: (at[0] + a, at[1] + c, at[2] + h)}[axis]
    b.grid([[place(a, c, h) for a, c in pts] for h in (-wide / 2, wide / 2)], slot, None, tone, 70, closed=True)


def plate(b, at, ax, up, w, h, slot, tone=1.0, nx=1, ny=1, back=False, uv0=(0.0, 0.0), bulge=0.0):
    """A flat panel: `at` its lower left corner, `ax` and `up` unit directions, seen from ax x up."""
    n = (ax[1] * up[2] - ax[2] * up[1], ax[2] * up[0] - ax[0] * up[2], ax[0] * up[1] - ax[1] * up[0])
    def p(u, v):
        o = bulge * 4 * (u / w) * (1 - u / w) * 4 * (v / h) * (1 - v / h) if bulge else 0.0
        return tuple(at[c] + ax[c] * u + up[c] * v + n[c] * o for c in range(3))
    us, vs = span(0, w, nx), span(0, h, ny)
    rows = [[p(u, v) for u in us] for v in vs]
    uv = lambda i, j, _: (uv0[0] + us[j], uv0[1] + vs[i])
    b.grid(rows, slot, uv, tone, 60)
    if back:
        b.grid(rows, slot, uv, tone if not callable(tone) else 0.8, 60, flip=True)


def strip(b, x0, x1, y0, y1, z0, z1, slot="post", tone=1.0, key="strip", along="x", segs=None):
    """A batten on a wall: a front and its two edges, lengthwise along x or y."""
    n = segs or (b.segs(abs(x1 - x0)) if along == "x" else 1)
    uv = b.plank(key, abs(x1 - x0) if along == "x" else abs(y1 - y0)) if slot in ("post", "board", "paint") else (lambda a, c: (a, 0.1 * c))
    if along == "x":
        xs = span(x0, x1, n)
        rows = [[(x, y, z) for x in xs] for y, z in ((y0, z0), (y0, z1), (y1, z1), (y1, z0))]
        b.grid(rows, slot, lambda i, j, p: uv(p[0] - x0, i / 3), tone, 40)
    else:
        rows = [[(x, y, z) for x, z in ((x0, z0), (x0, z1), (x1, z1), (x1, z0))] for y in span(y0, y1, n)]
        b.grid(rows, slot, lambda i, j, p: uv(p[1] - y0, j / 3), tone, 40)
