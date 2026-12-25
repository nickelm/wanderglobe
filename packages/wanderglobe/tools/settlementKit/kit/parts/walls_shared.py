"""What the wall modules of group A share: level timbers and rubble laid on the painted courses."""

import math

import numpy as np

from ..lib import BAY, block_on, smooth, span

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


def rubble(b, spots, key, z=0.0, height=0.045, inset=0.035, tone=1.0):
    """Stones that stand a little out of a face, each a worn cushion on one painted stone. `spots`
    are points of the bay; the stone under each is raised, unless the bay's joint cuts it. They
    stay under 6 cm, so a door leaf laid over the wall covers them (README, Openings)."""
    done = set()
    for n, (x, y) in enumerate(spots):
        u0, u1, y0, y1 = block_on(x + HALF, y)
        if u0 < 0 or u1 > BAY or (u0, y0) in done:
            continue
        done.add((u0, y0))
        r = b.rng(f"{key}{round(u0, 3)}{round(y0, 1)}")
        x0, x1 = u0 - HALF, u1 - HALF
        lift = height * r.uniform(0.75, 1.2)
        j = lambda: r.uniform(0.0, 0.012)
        outer = [(x0 + j(), y0 + j()), (x1 - j(), y0 + j()), (x1 - j(), y1 - j()), (x0 + j(), y1 - j())]
        # A fieldstone has lost a corner.
        k, m = r.randrange(6), r.uniform(0.05, 0.1)
        if k < 4:
            (cx, cy), p, q = outer[k], outer[k - 1], outer[(k + 1) % 4]
            to = lambda t: (cx + (t[0] - cx) * m / math.dist(t, (cx, cy)), cy + (t[1] - cy) * m / math.dist(t, (cx, cy)))
            outer[k:k + 1] = [to(p), to(q)]
        c = len(outer)
        mx, my = sum(p[0] for p in outer) / c, sum(p[1] for p in outer) / c
        kx, ky = 1 - 2 * inset / (x1 - x0), 1 - 2 * inset / (y1 - y0)
        tilt = r.uniform(-0.2, 0.2), r.uniform(-0.3, 0.05)
        verts = [(mx + (x - mx) * kx, my + (y - my) * ky, z + lift * (1 + tilt[0] * (x - mx) / (x1 - x0) + tilt[1] * (y - my) / 0.3)) for x, y in outer]
        verts += [(x, y, z - 0.012) for x, y in outer]
        t, warm = tone * r.uniform(0.94, 1.12), r.uniform(-0.035, 0.035)
        tris, groups = [(0, i, i + 1) for i in range(1, c - 1)], [0] * (c - 2)
        for i in range(c):
            q = (i + 1) % c
            tris += [(c + i, c + q, q), (c + i, q, i)]
            groups += [i + 1, i + 1]
        base = len(b.islands)
        b.add(verts, tris, [(v[0] + HALF, v[1]) for v in verts], "stone", 1.0, 70, groups=groups)
        col = np.array([t * (1 + warm), t, t * (1 - warm)])
        b.islands[base].tones[:c] = col * 1.05
        b.islands[base].tones[c:] = col * 0.6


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
