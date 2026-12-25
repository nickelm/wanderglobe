"""What grows by the houses: a clipped hedge and a kitchen garden's bed (group C)."""

import math

from ..lib import BAY, part, solid, span
from .props_common import lump

HALF = BAY / 2


@part("hedge-bay", "prop", (2.4, 1.2, 0.8), (190, 48, 14), ground=0.0, pose="ground",
      solids=[solid((0, 0.55, 0), (1.2, 0.55, 0.32))])
def hedge_bay(b):
    """A hedge clipped by eye: broad at the foot, domed on top, swelling here and there. Its ends
    meet the next bay's."""
    n = b.pick(8, 4, 1)
    side = b.pick([(0.34, -0.1), (0.4, 0.3), (0.38, 0.72), (0.24, 1.02), (0.0, 1.12)],
                  [(0.38, -0.1), (0.37, 0.72), (0.0, 1.12)], [(0.38, -0.1), (0.3, 1.0)])
    ring = side + [(-z, y) for z, y in (side[-2::-1] if side[-1][0] == 0 else side[::-1])]
    rows = []
    for q, (z, y) in enumerate(ring):
        row = []
        for i, x in enumerate(span(-HALF, HALF, n)):
            # Nothing swells at the joints, so any two bays fit.
            free = 0 if i in (0, n) or b.lod == 2 else 1
            r = b.rng(f"h{i}.{round(z * 50)}.{round(y * 50)}")
            up = max(0.0, y)
            # Bush by bush: bellies and folds take turns along the row and up it.
            belly = 0.17 if (i // b.pick(2, 1, 1) + q) % 2 else -0.12
            swell = 1 + free * (belly + r.uniform(-0.07, 0.07)) * min(1.0, up * 2.5)
            lift = belly * 0.5 + r.uniform(-0.05, 0.05)
            row.append((x + free * r.uniform(-0.07, 0.07), y + free * up * lift, z * swell))
        rows.append(row)

    def tone(x, y, z):
        r = b.rng(f"t{round(x * 40)}.{round(y * 40)}.{round(z * 40)}")
        ends = abs(x) > HALF - 0.01
        return (0.72 + 0.34 * max(0.0, min(1.0, y / 1.1))) * (1 if ends else r.uniform(0.88, 1.12))

    b.grid(rows, "leaf", lambda i, j, p: (p[0] * 0.8 + 2, p[1] * 0.8 + p[2] * 0.4 + 1), tone, b.pick(16, 16, 40))
    # Ends, for a hedge that stops: a run's inner ones never show.
    for s, i in ((-1, 0), (1, -1)):
        end = [row[i] for row in rows]
        b.poly(end if s > 0 else end[::-1], "leaf", None, 0.8)
    if b.lod == 0:
        # Clumps the shears missed.
        for k in range(9):
            r = b.rng(f"shoot{k}")
            x, w = r.uniform(-1.0, 1.0), r.uniform(0.2, 0.34)
            y = r.uniform(0.35, 0.98)
            z = r.choice((-1, 1)) * (0.36 if y < 0.75 else 0.22) * r.uniform(0.8, 1.05)
            lump(b, (x, y - 0.5 * w, z), (w * 1.35, w, w), "leaf", f"clump{k}", 5, 1, r.uniform(0.95, 1.15))


@part("garden-bed", "prop", (2.4, 0.5, 1.3), (420, 100, 14), ground=0.0, pose="ground", solids=[])
def garden_bed(b):
    """A raised bed of dug earth with two rows of cabbages and a row of leeks."""
    n = b.pick(6, 3, 1)
    prof = b.pick([(0.62, -0.12), (0.5, 0.13), (0.17, 0.19), (-0.17, 0.17), (-0.5, 0.13), (-0.62, -0.12)],
                  [(0.62, -0.12), (0.48, 0.15), (-0.48, 0.15), (-0.62, -0.12)],
                  [(0.6, -0.12), (0.45, 0.16), (-0.45, 0.16), (-0.6, -0.12)])
    rows = []
    for z, y in prof:
        row = []
        for i, x in enumerate(span(-1.17, 1.17, n)):
            r = b.rng(f"e{i}.{round(z * 50)}")
            low = -0.12 if i in (0, n) else y
            wob = r.uniform(-0.03, 0.03) if b.lod == 0 else 0
            row.append((x * (1 if low < 0 else 0.96), low + wob * (low > 0), z + wob))
        rows.append(row)
    b.grid(rows, "earth", lambda i, j, p: (p[0] + 2, p[2] + 1), lambda x, y, z: 0.8 + 0.7 * max(0.0, y), 45)
    if b.lod == 2:
        for z in (-0.28, 0.28):
            b.poly([(-1.05, 0.16, z + 0.12), (1.05, 0.16, z + 0.12), (1.05, 0.34, z), (-1.05, 0.34, z)], "leaf", None, 1.0)
            b.poly([(1.05, 0.16, z - 0.12), (-1.05, 0.16, z - 0.12), (-1.05, 0.34, z), (1.05, 0.34, z)], "leaf", None, 0.85)
        return
    # Cabbages: a low round head in a collar of leaves.
    for q, z in enumerate((-0.36, 0.0)):
        for k in range(5):
            r = b.rng(f"cab{q}.{k}")
            x = -0.92 + 0.46 * k + r.uniform(-0.05, 0.05)
            s, a = r.uniform(0.15, 0.2), r.uniform(0, 6)
            m = b.pick(5, 3, 3)
            y = 0.13
            if b.lod:
                lump(b, (x, y, z), (2.3 * s, 1.3 * s, 2.3 * s), "leaf", f"head{q}.{k}", 4, 1, 1.1)
                continue
            lump(b, (x, y, z), (1.7 * s, 1.35 * s, 1.7 * s), "leaf", f"head{q}.{k}", 5, 2, 1.22)
            # The outer leaves lie back on the earth.
            for i in range(m):
                t0, t1 = a + 6.2832 * i / m, a + 6.2832 * (i + 0.9) / m
                mid = 0.5 * (t0 + t1)
                b.poly([(x + 0.7 * s * math.cos(t1), y + 0.04, z + 0.7 * s * math.sin(t1)),
                        (x + 0.7 * s * math.cos(t0), y + 0.04, z + 0.7 * s * math.sin(t0)),
                        (x + 1.55 * s * math.cos(mid), y + 0.1, z + 1.55 * s * math.sin(mid))], "leaf", None, r.uniform(0.85, 1.05))
    # Leeks: upright tufts.
    for k in range(b.pick(8, 5, 0)):
        r = b.rng(f"leek{k}")
        x = -0.98 + (1.96 / (b.pick(8, 5, 1) - 1)) * k
        for s in (1, -1):
            w = 0.055
            tip = (x + r.uniform(-0.06, 0.06), 0.13 + r.uniform(0.26, 0.36), 0.36 + s * r.uniform(0.0, 0.07))
            tri = [(x - w, 0.11, 0.36), (x + w, 0.11, 0.36), tip]
            b.poly(tri if s > 0 else [tri[1], tri[0], tri[2]], "leaf", None, r.uniform(0.9, 1.2))
