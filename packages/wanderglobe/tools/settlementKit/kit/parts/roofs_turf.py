"""Turf at 36 degrees (group A): sods on birch bark, held by a log along the eave and by logs up
the gables. The roof recipe is in ../../README.md. s runs up the slope, y out of it."""

import math

from ..lib import BAY, part, span
from .walls_shared import HALF

T = 0.3
STRIP = 1.2
PITCH = math.radians(36)
LAP = 0.045
TAIL = 0.09
DROP = 0.66
APEX = T / math.cos(PITCH)
# How deep in the sod a clump on the ridge is rooted (m).
ROOT = 0.02


def uv(i, j, p):
    return p[0] + HALF, -p[2]


def blades(b, x, y, z, r, n=3, long=0.2, up=0.05, way=1.0):
    """A clump of long grass that lies downhill (`way` +1 is toward +z): broad blades that take
    the sod's own light, so that they show at an edge and against the sky, not as thorns."""
    w = r.uniform(0.075, 0.1)
    for k in range(n):
        o = (k - (n - 1) / 2) * w * 0.95
        reach = long * r.uniform(0.7, 1.15)
        a = (x + o - w * 0.62, y, z)
        c = (x + o + w * 0.62, y, z)
        dx, h = o * 1.5 + r.uniform(-0.05, 0.05), y + up * r.uniform(0.7, 1.2)
        # A blunt tip, cut aslant.
        t0, t1 = (x + dx - w * 0.3, h, z + way * reach * r.uniform(0.82, 0.95)), (x + dx + w * 0.2, h, z + way * reach)
        m = len(b.islands)
        b.poly([t0, t1, c, a][::1 if way > 0 else -1], "turf", lambda p: (p[0] + HALF, -p[2]), 1.0, 80)
        isl = b.islands[m]
        for i, v in enumerate(isl.verts):
            isl.tones[i] = 0.98 if way * (v[2] - z) < 0.01 else r.uniform(1.12, 1.25)


def sods(b, prof, nx, key="sod"):
    """The green: a lumpy sheet through a profile [(s, y, tone, lump)]."""
    xs = span(-HALF, HALF, nx)
    rows, tones = [], {}
    for s, y, t, m in prof:
        row = []
        for x in xs:
            f = b.joint(x, 0.4) * m if b.lod == 0 else 0.0
            p = (x, y + 0.045 * f * b.noise(key, x, s, cell=0.5), -(s + 0.04 * f * b.noise(key + "s", x, s, cell=0.4)))
            tones[tuple(round(q, 6) for q in p)] = t * (1 + 0.2 * b.noise(key + "t", x, s, cell=0.45) * (b.joint(x) if b.lod == 0 else 0))
            row.append(p)
        rows.append(row)
    b.grid(rows, "turf", uv, lambda x, y, z: tones[(round(x, 6), round(y, 6), round(z, 6))], 75)


def under(b, s0, tone=0.7):
    xs = span(-HALF, HALF, b.segs(BAY))
    b.grid([[(x, 0.0, -s) for x in xs] for s in (STRIP, s0)], "board", lambda i, j, p: (p[0] + HALF, 0.03 - p[2]), tone)


def log(b, stations, sides, start, sweep, key, uvw):
    """A round log through stations (point, radius, tone); `sweep` leaves out the hidden side."""
    ang = [start + sweep * j / sides for j in range(sides + 1)]
    rows = [[(p[0] + r * u, p[1] + r * v, p[2] + r * w) for u, v, w in (uvw(a) for a in ang)] for p, r, _ in stations]
    g = b.plank(key, 2.4)
    run = [0.0]
    for (p, _, _), (q, _, _) in zip(stations, stations[1:]):
        run.append(run[-1] + math.dist(p, q))
    tone = {tuple(round(c, 5) for c in q): stations[i][2] for i, row in enumerate(rows) for q in row}
    b.grid(rows, "post", lambda i, j, p: g(run[i], j / sides), lambda *p: tone[tuple(round(c, 5) for c in p)], 78)
    return rows


@part("turf-eave", "shell", (BAY, T + 0.1, STRIP), (110, 20, 4), tile=True, pose="roof:36", anchors={"wall": (0, 0, -DROP)})
def turf_eave(b):
    n = b.segs(BAY)
    xs = span(-HALF, HALF, n)
    if b.lod == 2:
        b.grid([[(x, y, -s) for x in xs] for s, y in ((0.0, -0.02), (0.02, T), (STRIP + TAIL, T - 0.02))], "turf", uv, lambda x, y, z: 0.7 if y < 0 else 1.0, 40)
        return
    under(b, 0.1)
    if b.lod == 1:
        sods(b, [(0.17, 0.18, 0.9, 0), (0.22, T + 0.03, 1.05, 0), (STRIP + TAIL, T - 0.02, 1.0, 0)], n)
        g = b.plank("log", BAY)
        b.grid([[(x, y, -s) for x in xs] for s, y in ((0.12, -0.02), (0.0, 0.08), (0.12, 0.21))], "post", lambda i, j, p: g(p[0] + HALF, i / 2), 1.0, 78)
        return
    # Sods swell out over the log that keeps them from sliding.
    sods(b, [(0.12, 0.14, 0.62, 0), (0.09, T - 0.02, 1.0, 1), (0.28, T + 0.055, 1.08, 1), (0.75, T + 0.02, 1.0, 1), (STRIP + TAIL, T - 0.02, 0.95, 0)], 5)
    st = []
    for x in xs:
        f = b.joint(x)
        st.append(((x, 0.085 + 0.015 * f * b.noise("ly", x, cell=0.7), -0.1 + 0.02 * f * b.noise("lz", x, cell=0.8)), 0.115 + 0.012 * f * b.noise("lr", x, cell=0.5), 1.05 + 0.15 * f * b.noise("lt", x, cell=0.4)))
    log(b, st, 4, math.radians(-150), math.radians(215), "log", lambda a: (0.0, math.sin(a + math.pi / 2), math.cos(a + math.pi / 2)))
    r = b.rng("eave")
    # Crooked pegs carry the log.
    for x in (-0.62, 0.58):
        w = 0.045
        pts = [(-0.3, -0.04), (-0.08, -0.09), (0.03, -0.04), (0.055, 0.12), (0.02, 0.26)]
        g = b.plank(f"hook{x}", 0.8)
        for sx, flip in ((-w, True), (w, False)):
            top = [(-0.3, 0.0), (-0.1, 0.0), (-0.01, 0.04), (0.0, 0.12), (0.0, 0.24)]
            b.grid([[(x + sx, y, z) for z, y in pts], [(x + sx, y, z) for z, y in top]], "post", lambda i, j, p: g(0.15 * j, i), 0.9, 50, flip=flip)
        b.grid([[(x - w, y, z), (x + w, y, z)] for z, y in pts], "post", lambda i, j, p: g(0.15 * i, j), 1.1, 60)
    # Grass hangs over the log.
    for x, n in ((-0.98, 3), (-0.52, 2), (-0.2, 3), (0.42, 3), (0.86, 2)):
        blades(b, x + r.uniform(-0.06, 0.06), T + 0.02, -r.uniform(0.12, 0.17), r, n, 0.16, r.uniform(-0.09, -0.05))


@part("turf-field", "shell", (BAY, T, STRIP), (60, 8, 2), tile=True, pose="roof:36")
def turf_field(b):
    if b.lod == 2:
        sods(b, [(-LAP, T + 0.04, 1, 0), (STRIP + TAIL, T - 0.02, 1, 0)], 1)
        return
    under(b, 0.0)
    if b.lod == 1:
        sods(b, [(-LAP, T + 0.045, 1, 0), (STRIP + TAIL, T - 0.02, 1, 0)], 2)
        return
    # No courses here: the strip's edge is only one more lump.
    sods(b, [(-LAP - 0.02, T - 0.02, 0.85, 0.5), (0.03, T + 0.035, 1.05, 1), (0.5, T + 0.03, 1.0, 1), (STRIP + TAIL, T - 0.02, 0.97, 0)], 4)


@part("turf-ridge", "shell", (BAY, APEX + 0.2, 1.0), (60, 12, 4), tile=True, pose="ridge")
def turf_ridge(b):
    """A soft hump of sod over the ridge, closed at its ends."""
    c, s = math.cos(PITCH), math.sin(PITCH)
    at = lambda side, q, h: (side * (q * c + h * s), APEX - q * s + h * c)
    sec = b.pick([(1, 0.56, -0.03), (1, 0.42, 0.055), (1, 0.12, 0.1), (-1, 0.12, 0.1), (-1, 0.42, 0.055), (-1, 0.56, -0.03)],
                 [(1, 0.56, 0.0), (1, 0.1, 0.12), (-1, 0.1, 0.12), (-1, 0.56, 0.0)], [(1, 0.56, 0.0), (1, -0.05, 0.12), (-1, 0.56, 0.0)])
    xs = span(-HALF, HALF, b.segs(BAY))
    rows = []
    for k, (side, q, h) in enumerate(sec):
        row = []
        for x in xs:
            f = b.joint(x, 0.4) if b.lod == 0 else 0
            z, y = at(side, q + 0.06 * f * b.noise(f"q{side}{q}", x, cell=0.5), h)
            row.append((x, y + 0.045 * f * b.noise("hump", x, z, cell=0.5), z))
        rows.append(row)
    b.grid(rows, "turf", lambda i, j, p: (p[0] + HALF, i * 0.2), lambda x, y, z: 0.9 + 0.2 * (y > APEX - 0.05), 80)
    if b.lod < 2:
        for e in (0, -1):
            ring = [r[e] for r in rows]
            mid = (xs[e], APEX - 0.36, 0.0)
            b.poly((ring + [mid]) if e else (ring + [mid])[::-1], "turf", lambda p: (p[2], p[1]), 0.7, 40)
    if b.lod == 0:
        r = b.rng("tufts")
        # The hump's own height at (x, z), so that the grass stands in the sod it grows from.
        def sod(x, z):
            i = max(0, min(len(xs) - 2, int((x - xs[0]) / (xs[1] - xs[0]))))
            f = (x - xs[i]) / (xs[i + 1] - xs[i])
            line = sorted((r[i][2] + (r[i + 1][2] - r[i][2]) * f, r[i][1] + (r[i + 1][1] - r[i][1]) * f) for r in rows)
            for (z0, y0), (z1, y1) in zip(line, line[1:]):
                if z0 <= z <= z1:
                    return y0 + (y1 - y0) * (z - z0) / (z1 - z0)
            raise ValueError("beside the ridge")

        for k in range(7):
            way = 1 if k % 2 else -1
            x, z = -1.0 + 0.32 * k + r.uniform(-0.05, 0.05), way * 0.1
            low = min(sod(x + e, z) for e in (-0.11, 0.0, 0.11))
            blades(b, x, low - ROOT, z, r, 2, 0.12, 0.08, way)


def edge(b, stations, nose):
    """The gable's edge: a log on a deep board. `stations` are (s, y offset, radius, tone)."""
    g = b.plank("barge", 1.4)
    n = len(stations)
    rows = []
    t, high = b.pick((0.05, 0.16), (0.05, 0.16), (0.1, 0.33))
    first = stations[1 if nose else 0:]
    for k, (s, dy, r, _) in enumerate(first):
        q = 1.0 if k < len(first) - 1 else 0.86
        w = 0.015 * b.noise("low", s, cell=0.4) if 0 < k < len(first) - 1 else 0
        rows.append([(-t * q, dy + high, -s), (-t * q, dy - 0.13 + w, -s), (t * q, dy - 0.13 + w, -s), (t * q, dy + high, -s)])
    if b.lod == 0:
        b.grid(rows, "board", lambda i, j, p: g(-p[2] + 0.2, j / 3), 0.92, 40)
        b.poly([rows[0][k] for k in (1, 2, 3, 0)], "board", None, 0.85)
    else:
        for j in (0, 2):
            b.grid([[r[j], r[j + 1]] for r in rows], "board", lambda i, k, p: g(-p[2] + 0.2, k), 0.92, 40)
    if b.lod == 2:
        return
    st = [((0.012 * b.noise("lx", s, cell=0.6) if 0 < k < n - 1 else 0.0, 0.205 + dy, -s), r, tone) for k, (s, dy, r, tone) in enumerate(stations)]
    sides = b.pick(7, 3, 0)
    ring = log(b, st, sides, math.radians(-35), math.radians(250), "log", lambda a: (math.cos(a), math.sin(a), 0.0))
    if b.lod == 0:
        # Sawn end, paler than the bark.
        b.poly(ring[0][:-1], "post", lambda p: g(p[0] + 0.3, p[1]), 1.5 if nose else 1.0, 40)


# The log's top is 0.33 m over the plane; it runs this far on to meet the other slope's.
MEET = 0.22


@part("turf-verge", "shell", (0.36, T + 0.15, STRIP), (80, 16, 4), pose="roof:36")
def turf_verge(b):
    edge(b, b.pick([(-LAP, 0, 0.128, 0.95), (0.35, 0.008, 0.135, 1.05), (0.8, 0, 0.13, 1.0), (STRIP + MEET, 0, 0.115, 0.95)],
                   [(-LAP, 0, 0.14, 1), (STRIP + MEET, 0, 0.12, 1)], [(-LAP, 0, 0.13, 1), (STRIP + MEET, 0, 0.12, 1)]), False)


@part("turf-verge-foot", "shell", (0.36, T + 0.15, STRIP), (80, 16, 4), pose="roof:36", anchors={"wall": (0, 0, -DROP)})
def turf_verge_foot(b):
    """The log's butt end sails past the eave's log and rests on it."""
    edge(b, b.pick([(-0.26, 0.012, 0.142, 1.0), (0.02, 0.0, 0.14, 0.95), (0.5, 0.008, 0.135, 1.05), (STRIP + MEET, 0, 0.115, 0.95)],
                   [(-0.26, 0, 0.145, 1), (0.0, 0, 0.14, 1), (STRIP + MEET, 0, 0.12, 1)], [(-0.26, 0, 0.14, 1), (-0.22, 0, 0.14, 1), (STRIP + MEET, 0, 0.12, 1)]), True)
