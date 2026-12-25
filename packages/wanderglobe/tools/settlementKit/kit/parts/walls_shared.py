"""What the wall modules of group A share: level timbers and rubble laid on the painted courses."""

import numpy as np

from ..lib import BAY, mix, painted_block, painted_blocks, smooth, span

HALF = BAY / 2


def level(b, y, high, z1, key, half=HALF, lower=True, upper=True, tone=0.92, wobble=0.02, slot="post"):
    """A timber from joint to joint of a wall, its middle at height y."""
    if b.lod == 0:
        b.rib([(x, y) for x in span(-half, half, b.segs(2 * half))], high, -0.02, z1, slot, lower=lower, upper=upper,
              key=key, tone=tone, wobble=wobble)
        return
    uv = b.plank(key, 2 * half)
    xs = span(-half, half, b.segs(2 * half))
    b.grid([[(x, q, z1 - 0.005) for x in xs] for q in (y - high / 2, y + high / 2)], slot,
           lambda i, j, p: uv(p[0] + half, i), tone * 0.95)


def block_at(row, k):
    """The k-th painted stone of a course that no bay's joint cuts: (x0, x1, y0, y1) in a 2.4 m bay."""
    xs = painted_blocks(row)
    return xs[k] - HALF, xs[k + 1] - HALF, row * 0.3, row * 0.3 + 0.3


def rubble(b, blocks, key, z=0.0, height=0.06, inset=0.07, tone=1.0):
    """Stones that stand out of a face, each a worn cushion in a dark joint. `blocks` are
    (x0, x1, y0, y1): one painted stone, or a boulder over several, which then wears a painted
    stone of its own."""
    r = b.rng(key)
    for x0, x1, y0, y1 in blocks:
        big = y1 - y0 > 0.32
        w, h = x1 - x0, y1 - y0
        # A fieldstone has lost a shoulder or two.
        cut = [r.uniform(0.2, 0.42) * min(w, h) if k == r.randrange(4) or (big and r.random() < 0.4) else 0.0 for k in range(4)]
        if not any(cut) and big:
            cut[r.randrange(4)] = 0.3 * min(w, h)
        q = lambda: r.uniform(0.0, 0.035 if big else 0.015)
        a, c, d, e = x0 + q(), x1 - q(), y0 + q() * 0.5, y1 - q()
        outer = []
        for k, (x, y, dx, dy) in enumerate(((a, d, 1, 1), (c, d, -1, 1), (c, e, -1, -1), (a, e, 1, -1))):
            m = cut[k]
            if not m:
                outer.append((x, y))
            elif k % 2 == 0:
                outer += [(x, y + dy * m), (x + dx * m * 1.2, y)]
            else:
                outer += [(x + dx * m * 1.2, y), (x, y + dy * m)]
        n = len(outer)
        mx, my = sum(p[0] for p in outer) / n, sum(p[1] for p in outer) / n
        s = inset * (1.35 if big else 1.0)
        kx, ky = 1 - 2 * s / w, 1 - 2 * s / h
        lift = height * (1.2 if big else 1.0) * r.uniform(0.85, 1.15)
        tilt = r.uniform(-0.25, 0.25), r.uniform(-0.35, 0.1)
        inner = [(mx + (x - mx) * kx, my + (y - my) * ky) for x, y in outer]
        verts = [(x, y, z + lift * (1 + tilt[0] * (x - mx) / w + tilt[1] * (y - my) / h)) for x, y in inner]
        verts += [(x, y, z - 0.012) for x, y in outer]
        t, warm = tone * r.uniform(0.92, 1.14), r.uniform(-0.035, 0.035)
        uvs = [(v[0] + HALF, v[1]) for v in verts]
        if big:
            u0, u1, v0 = painted_block(r)
            uvs = [(mix(u0, u1, (v[0] - x0) / w), v0 + 0.03 + 0.24 * (v[1] - y0) / h) for v in verts]
        tris, groups = [(0, i, i + 1) for i in range(1, n - 1)], [0] * (n - 2)
        for i in range(n):
            j = (i + 1) % n
            tris += [(n + i, n + j, j), (n + i, j, i)]
            groups += [i + 1, i + 1]
        base = len(b.islands)
        b.add(verts, tris, uvs, "stone", 1.0, 70, groups=groups)
        tones = b.islands[base].tones
        col = np.array([t * (1 + warm), t, t * (1 - warm)])
        tones[:n] = col * 1.05
        tones[n:] = col * 0.5


def rough_face(b, rows, xs, z, key, amount, tone=1.0, quiet=None):
    """The wall between the proud stones: a painted sheet that swells a little. `quiet(x, y)` is 0
    where a window will lie on it."""
    quiet = quiet or (lambda x, y: 1.0)
    pts = []
    for y in rows:
        pts.append([(x, y, z + amount * (0.5 + 0.5 * b.noise(key, x, y, cell=0.7)) * b.joint(x, 0.5) * quiet(x, y)) for x in xs])
    b.grid(pts, "stone", lambda i, j, p: (p[0] + HALF, p[1]), tone)


def window_quiet(x, y, y0=0.8, y1=2.05):
    """0 in the middle of a bay, where a window's panes stand 4.5 cm out; 1 round it."""
    side = smooth(0.5, 0.95, abs(x))
    return max(side, smooth(y0, y0 - 0.4, y) if y < y0 else 0.0, smooth(y1, y1 + 0.3, y))
