"""Shingles at 46 degrees (group A), also laid as slate. The roof recipe is in ../../README.md.

Split shakes in courses of 0.4 m, each course two painted rows; their butts are 5 cm thick and
follow no ruler. s runs up the slope from the strip's lower edge, y out of it, T thick over the
reference plane. Barge boards and a ridge of planks close the edges.
"""

import math

from ..lib import BAY, part, span
from .walls_shared import HALF

T = 0.12
STRIP = 1.2
PITCH = math.radians(46)
LAP = 0.045
TAIL = 0.08
COURSE = 0.4
BUTT = 0.055
# The eave eases by 10 degrees over its lowest CAST meters.
CAST = 0.9
DROP = 0.98


def lift(s):
    return math.tan(math.radians(10)) * CAST / 2 * max(0.0, 1 - s / CAST) ** 2


def uv(i, j, p):
    return p[0] + HALF, -p[2]


def ragged(b, k, x):
    """How far a course's butts stand off their line: 0 at the joints and never far down."""
    return b.joint(x, 0.3) * (0.02 + 0.03 * b.noise(f"butt{k}", x, cell=0.31))


def shakes(b, courses, raise_=lambda s: 0.0, nx=6):
    """Lay courses [(s0, s1)]: a thick butt, then the slope up to the next butt."""
    xs = span(-HALF, HALF, nx)
    for k, (s0, s1) in enumerate(courses):
        rows, tone = [], {}
        last = k == len(courses) - 1
        for s, y, t, w in ((s0, -0.02 if k or s0 < 0 else 0.0, 0.62, 1), (s0, BUTT, 1.12, 1), (s1 + (TAIL if last else 0.05), -0.012 if last else 0.0, 0.92, 0)):
            row = []
            for x in xs:
                d = ragged(b, k, x) * w
                p = (x, T + y + raise_(s) + (0.012 * b.noise(f"cup{k}", x, cell=0.4) * b.joint(x) if y == BUTT else 0), -(s + d))
                # Shakes weather one by one: silver, brown, silver.
                q = b.rng(f"shake{k}/{round(x, 2)}")
                g, m = (q.uniform(0.86, 1.12), q.uniform(-0.03, 0.03)) if b.joint(x) else (1.0, 0.0)
                tone[tuple(round(c, 6) for c in p)] = [t * g * (1 + m), t * g, t * g * (1 - m)]
                row.append(p)
            rows.append(row)
        b.grid(rows, "shingle", uv, lambda x, y, z, tone=tone: tone[(round(x, 6), round(y, 6), round(z, 6))], 40)


def loose(b, x, s, wide, long, turn, up=0.035, raise_=lambda s: 0.0):
    """One shake that has worked loose: a slab lying a little askew."""
    c, q = math.cos(turn), math.sin(turn)
    at = lambda a, h, y: (x + a * c - h * q, T + raise_(s) + y, -(s + a * q + h * c))
    w = wide / 2
    lo, hi = [at(-w, 0, 0.03), at(w, 0, 0.03)], [at(-w, 0, BUTT + up + 0.03), at(w, 0, BUTT + up + 0.03)]
    top = [at(-w, long, 0.03), at(w, long, 0.03)]
    b.grid([lo, hi, top], "shingle", uv, lambda a, y, z: 1.0 if y > T + BUTT else 0.8, 40)
    b.poly([lo[0], hi[0], top[0]][::-1], "shingle", lambda p: uv(0, 0, p), 0.95)
    b.poly([lo[1], hi[1], top[1]], "shingle", lambda p: uv(0, 0, p), 0.95)


def soffit(b, s0, s1, raise_=lambda s: 0.0, tone=0.72):
    """Boards under the overhang."""
    xs = span(-HALF, HALF, b.segs(BAY))
    b.grid([[(x, raise_(s), -s) for x in xs] for s in (s1, s0)], "board", lambda i, j, p: (p[0] + HALF, 0.03 - p[2]), tone)


@part("shingle-eave", "shell", (BAY, T + 0.12, STRIP), (90, 14, 4), tile=True, pose="roof:46", anchors={"wall": (0, 0, -DROP)})
def shingle_eave(b):
    n = b.segs(BAY)
    if b.lod:
        rows = [(0.0, lift(0), 0.8), (0.0, T + BUTT + lift(0), 1.0)] + b.pick(None, [(0.45, T + 0.03 + lift(0.45), 1.0)], []) + [(STRIP + TAIL, T - 0.012, 1.0)]
        tone = {round(y, 5): t for _, y, t in rows}
        b.grid([[(x, y, -s) for x in span(-HALF, HALF, n)] for s, y, _ in rows], "shingle", uv, lambda x, y, z: tone[round(y, 5)], 40)
        if b.lod == 1:
            soffit(b, 0.0, STRIP, tone=0.7)
        return
    soffit(b, 0.62, STRIP, lift)
    # The eave board under the first course, doubled as it should be.
    xs = span(-HALF, HALF, n)
    edge = b.plank("edge", BAY)
    b.grid([[(x, lift(0.62), -0.62) for x in xs], [(x, lift(0.05) - 0.02, -0.05) for x in xs], [(x, T + lift(0) + 0.0, -0.045) for x in xs]], "board", lambda i, j, p: edge(p[0] + HALF, 0.5 * i), 0.8, 40)
    shakes(b, [(0.0, 0.4), (0.4, 0.8), (0.8, STRIP)], lift)
    loose(b, -0.62, 0.01, 0.34, 0.4, 0.04, 0.005, lift)


@part("shingle-field", "shell", (BAY, T, STRIP), (60, 8, 2), tile=True, pose="roof:46")
def shingle_field(b):
    if b.lod:
        rows = b.pick(None, [(-LAP, T - 0.02, 0.75), (-LAP, T + BUTT, 1.02), (STRIP + TAIL, T - 0.012, 1.0)], [(-LAP, T + BUTT, 1.0), (STRIP + TAIL, T - 0.012, 1.0)])
        tone = {round(y, 5): t for _, y, t in rows}
        b.grid([[(x, y, -s) for x in span(-HALF, HALF, b.segs(BAY))] for s, y, _ in rows], "shingle", uv, lambda x, y, z: tone[round(y, 5)], 40)
        return
    soffit(b, 0.0, STRIP)
    shakes(b, [(-LAP, 0.4), (0.4, 0.8), (0.8, STRIP)])
    loose(b, -0.7, 0.8, 0.3, 0.36, 0.04, 0.01)


# The top of the shakes over the reference ridge, measured straight up.
APEX = (T + 0.03) / math.cos(PITCH)


@part("shingle-ridge", "shell", (BAY, APEX + 0.2, 0.9), (60, 12, 4), tile=True, pose="ridge")
def shingle_ridge(b):
    """Two planks bent over the ridge, the weather side's standing over the other, held down by
    short forked riders. Its ends are closed, so it needs no part of its own over the gable."""
    c, s = math.cos(PITCH), math.sin(PITCH)
    at = lambda side, q, h: (side * (q * c + h * s), APEX - q * s + h * c)
    n = b.segs(BAY)
    xs = span(-HALF, HALF, n)
    for side, wide in ((1, 0.4), (-1, 0.36)):
        uv_ = b.plank(f"p{side}", BAY)
        over = 0.1 if side > 0 else 0.0
        sec = [(wide, -0.05), (wide, 0.06), (-over, b.pick(0.075, 0.12, 0.14))] + ([(-over, 0.0), ] if side > 0 and b.lod == 0 else [])
        if b.lod:
            sec = sec[1:3]
        rows = []
        for q, h in sec:
            row = []
            for x in xs:
                w = b.joint(x) * (0.03 * b.noise(f"low{side}", x, cell=0.5)) if b.lod == 0 and q == wide else 0
                z, y = at(side, q + w, h)
                row.append((x, y, z))
            rows.append(row)
        b.grid(rows, "post", lambda i, j, p: uv_(p[0] + HALF, i / max(1, len(rows) - 1)), 1.05 if side > 0 else 0.95, 40, flip=side < 0)
    if b.lod == 0:
        for x in (-0.8, 0.0, 0.8):
            # A rider: a bent billet over both planks, its horns past the ridge.
            r = b.rng(f"rider{x}")
            pts = [at(1, 0.3 + r.uniform(-0.03, 0.03), 0.07), at(1, 0.22, 0.13), (0.02, APEX + 0.2), at(-1, 0.22, 0.13), at(-1, 0.3 + r.uniform(-0.03, 0.03), 0.07)]
            g = b.plank(f"r{x}", 0.8)
            xx = x + r.uniform(-0.03, 0.03)
            b.grid([[(xx - 0.05, y, z), (xx + 0.05, y, z)] for z, y in pts], "board", lambda i, j, p, g=g: g(0.18 * i, j), 0.95, 60)
            for e in (-1, 1):
                ring = [(xx + e * 0.05, y, z) for z, y in pts]
                b.poly(ring if e > 0 else ring[::-1], "board", lambda p: g(p[2] + 0.4, 0.5), 0.85)
    if b.lod < 2:
        for e in (-1, 1):
            z0, y0 = at(1, 0.38, -0.05)
            z1, y1 = at(-1, 0.34, -0.05)
            ring = [(e * HALF, y0, z0), (e * HALF, APEX - 0.32, 0.0), (e * HALF, y1, z1), (e * HALF, APEX + 0.075, 0.0)]
            ring = [ring[0], ring[3], ring[2], ring[1]]
            b.poly(ring if e < 0 else ring[::-1], "post", None, 0.8)


def barge(b, stations):
    """Two boards on edge at the verge line: a deep barge board and the cover laid over it.
    `stations` are (s, y offset, depth of the board under the plane)."""
    rows, cap = [], []
    t, w = 0.05, 0.13
    g, h = b.plank("barge", 1.3), b.plank("cover", 1.3)
    up = T + 0.05
    for k, (s, dy, low) in enumerate(stations):
        # The tail tucks into the next strip.
        q = 1.0 if k < len(stations) - 1 else 0.86
        f = 0.012 * b.noise("low", s, cell=0.4) if b.lod == 0 and 0 < k < len(stations) - 1 else 0
        rows.append([(-t * q, dy + up, -s), (-t * q, dy - low + f, -s), (t * q, dy - low + f, -s), (t * q, dy + up, -s)])
        lo, hi = dy + up - 0.01, dy + up + (0.055 if k < len(stations) - 1 else 0.03)
        cap.append([(-w * q, lo, -s), (-w * q, hi, -s), (w * q, hi, -s), (w * q, lo, -s)])
    if b.lod == 2:
        cap = [[r[0], (r[1][0], r[1][1] + 0.0, r[1][2]), r[2], r[3]] for r in cap]
        rows = [[(-w, r[0][1] + 0.05, r[0][2]), (-t, r[1][1], r[1][2]), (t, r[2][1], r[2][2]), (w, r[3][1] + 0.05, r[3][2])] for r in rows]
        b.grid([[r[0], r[1]] for r in rows], "board", lambda i, j, p: g(-p[2], j), 0.95, 40)
        b.grid([[r[2], r[3]] for r in rows], "board", lambda i, j, p: g(-p[2], j), 0.95, 40)
        return
    if b.lod == 1:
        # The cover's underside and the board's foot go unseen from afar.
        cap = [[r[1], r[2]] for r in cap]
        b.grid(cap, "post", lambda i, j, p: h(-p[2] + 0.05, j), 1.0, 40, flip=True)
        for j in (0, 2):
            b.grid([[r[j], r[j + 1]] for r in rows], "board", lambda i, k, p: g(-p[2] + 0.05, k), 0.95, 40)
        return
    b.grid(rows, "board", lambda i, j, p: g(-p[2] + 0.05, j / 3), lambda x, y, z: 1.0 if y > 0 else 0.92, 40)
    b.grid(cap, "post", lambda i, j, p: h(-p[2] + 0.05, j / 3), 1.0, 40, flip=True)
    end = cap[0]
    b.poly([end[0], end[3], end[2], end[1]], "post", None, 0.9)
    e = rows[0]
    b.poly([e[1], e[2], e[3], e[0]], "board", None, 0.9)


@part("shingle-verge", "shell", (0.3, T + 0.3, STRIP), (70, 14, 4), pose="roof:46")
def shingle_verge(b):
    barge(b, [(s, 0.0, 0.2) for s in b.pick((-LAP, 0.35, 0.8, STRIP + 0.18), (-LAP, STRIP + 0.18), (-LAP, STRIP + 0.18))])


@part("shingle-verge-foot", "shell", (0.3, T + 0.3, STRIP), (70, 14, 4), pose="roof:46", anchors={"wall": (0, 0, -DROP)})
def shingle_verge_foot(b):
    """The barge's foot: it follows the eave's easing and ends in a blunt upturned toe."""
    st = b.pick([(-0.16, 0.05, 0.0), (-0.07, 0.03, 0.11), (0.08, 0.0, 0.225), (0.45, 0.0, 0.24), (STRIP + 0.18, 0.0, 0.2)],
                [(-0.16, 0.05, 0.05), (0.08, 0.0, 0.23), (STRIP + 0.18, 0.0, 0.2)], [(-0.16, 0.04, 0.12), (STRIP + 0.18, 0.0, 0.2)])
    barge(b, [(s, lift(max(0.0, s)) + d, low) for s, d, low in st])
