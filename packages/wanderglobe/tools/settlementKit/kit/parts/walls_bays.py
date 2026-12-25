"""More wall bays and their timbers (group A): logs, stone, the half bay, the upper story, the
inn's open bay, the jetty and its brackets, and the carved board under a gable's verge.

The conventions are those of walls.py: z = 0 is the wall line, and |x| < 0.55 stays clear.
"""

import math

from ..lib import BAY, basket_arch, part, smooth, solid, span
from .walls import WALL, splash
from .walls_shared import HALF, level, rough_face, rubble, window_quiet

BLOCK = [solid((0, WALL / 2, -0.11), (HALF, WALL / 2, 0.11))]


@part("wall-log-bay", "shell", (BAY, WALL, 0.3), (110, 14, 2), tile=True, solids=BLOCK)
def wall_log_bay(b):
    """Seven fat round logs, thick and thin by turns; the corner posts close their ends."""
    r = b.rng("logs")
    h = [r.uniform(0.92, 1.08) * (1.1 if k % 2 == 0 else 0.92) for k in range(7)]
    ys = [0.0]
    for k in h:
        ys.append(ys[-1] + k * WALL / sum(h))
    ys[-1] = WALL
    if b.lod:
        # Each log keeps one painted board, so its joints show without geometry.
        n = b.segs(BAY)
        rows = [[(x, y, 0.018) for x in span(-HALF, HALF, n)] for y in (0, WALL)]
        b.grid(rows, "board", lambda i, j, p: (p[0] + HALF, p[1] / WALL * 1.4), lambda x, y, z: splash(x, y, z))
        return
    xs = span(-HALF, HALF, b.segs(BAY))
    for k in range(7):
        y0, y1 = ys[k], ys[k + 1]
        hi = y1 - y0
        t = r.uniform(0.84, 1.12)
        warm = r.uniform(-0.03, 0.04)
        rows = []
        # The groove below, the belly, the groove above; the top log's crown hides in the eave.
        prof = [(0.0, -0.045, 0.7), (0.24, 0.035, 0.98), (0.74, 0.04, 1.05), (1.0, -0.045, 0.72)]
        if k == 6:
            prof = prof[:2] + [(1.0, 0.04, 1.0)]
        shade = {}
        for f, z, q in prof:
            row = []
            for x in xs:
                m = b.joint(x, 0.6)
                belly = 1.0 if z > 0 else 0.0
                # A log is a tree: it bellies, bends and is never the same height twice.
                p = (x, y0 + f * hi + 0.012 * m * b.noise(f"y{k if f < 1 else k + 1}", x, cell=0.7) * (1 if 0 < f < 1 else (0 if k in (0,) and f == 0 else 1)),
                     z + m * (0.02 * b.noise(f"z{k}", x, cell=0.8) + 0.006) * belly)
                shade[tuple(round(c, 6) for c in p)] = q
                row.append(p)
            rows.append(row)
        uv = b.plank(f"log{k}", BAY)
        col = lambda x, y, z, t=t, w=warm, s=shade: [t * s[(round(x, 6), round(y, 6), round(z, 6))] * splash(x, y, z) * c for c in (1 + w, 1, 1 - w)]
        b.grid(rows, "board", lambda i, j, p, uv=uv, prof=prof: uv(p[0] + HALF, prof[i][0]), col, 76)


@part("wall-stone-bay", "shell", (BAY, WALL, 0.4), (110, 18, 4), tile=True,
      solids=[solid((0, WALL / 2, -0.2), (HALF, WALL / 2, 0.2))])
def wall_stone_bay(b):
    """Fieldstone in lime: a painted face out of which its biggest stones stand."""
    top = 2.31
    if b.lod:
        n = b.segs(BAY)
        b.grid([[(x, y, 0.05) for x in span(-HALF, HALF, n)] for y in b.pick(None, (0, 0.9, top), (0, WALL))], "stone",
               lambda i, j, p: (p[0] + HALF, p[1]), lambda x, y, z: splash(x, y, z))
        if b.lod == 1:
            level(b, 2.4, 0.2, 0.07, "plate", upper=False, tone=0.9)
        return
    rough_face(b, (0.0, 0.75, 1.5, top), span(-HALF, HALF, 4), 0.004, "face", 0.03, quiet=window_quiet)
    rubble(b, [
        (-1.15, -0.58, 0.0, 0.58), (-1.14, -0.72, 0.62, 0.98), (0.62, 1.1, 1.14, 1.5), (0.57, 1.1, 0.0, 0.5), (0.62, 1.16, 0.55, 1.1),
        (-1.15, -0.62, 1.02, 1.62), (0.66, 1.14, 1.55, 2.12), (-0.95, -0.42, 1.86, 2.3),
    ], "stones", height=0.075)
    level(b, 2.4, 0.2, 0.055, "plate", upper=False, tone=0.9)


@part("wall-half-bay", "shell", (BAY / 2, WALL, 0.22), (44, 8, 2), tile=True,
      solids=[solid((0, WALL / 2, -0.11), (HALF / 2, WALL / 2, 0.11))])
def wall_half_bay(b):
    """Four boards of the board bay, for the odd end of a wall."""
    w = HALF / 2
    if b.lod:
        uv = b.plank("b", WALL)
        b.grid([[(-w, y, 0.015), (w, y, 0.015)] for y in (0, WALL)], "board", lambda i, j, p: uv(p[1], j), 1.0)
        if b.lod == 1:
            level(b, 0.115, 0.23, 0.06, "sill", w)
            level(b, 2.4, 0.2, 0.055, "plate", w, tone=0.88)
        return
    r = b.rng("boards")
    edges = [-w, -0.33, 0.04, 0.29, w]
    for k in range(4):
        a, c = edges[k], edges[k + 1]
        t, warm = r.uniform(0.84, 1.1), r.uniform(-0.03, 0.05)
        col = lambda x, y, z, t=t, m=warm: [t * splash(x, y, z) * q for q in (1 + m, 1, 1 - m)]
        board = b.plank(f"b{k}", WALL)
        uv = lambda i, j, p, a=a, c=c, board=board: board(p[1], (p[0] - a + 0.035) / (c - a + 0.07))
        s = 0.018 * (1 if k == 1 else -1)
        if k % 2:
            rows = [[(a + q, y, -0.012), (a + q + 0.022, y, 0.036), (c + q - 0.022, y, 0.036), (c + q, y, -0.012)] for y, q in ((0, -s), (WALL, s))]
        else:
            rows = [[(max(-w, a - 0.04), y, 0), (min(w, c + 0.04), y, 0.002 * k)] for y in (0, WALL)]
        b.grid(rows, "board", uv, col, 40)
    level(b, 0.115, 0.23, 0.06, "sill", w, lower=False, tone=0.94)
    level(b, 2.4, 0.2, 0.05, "plate", w, upper=False, tone=0.9)


@part("wall-upper-bay", "shell", (BAY, 2.2, 0.22), (90, 16, 2), tile=True,
      solids=[solid((0, 1.1, -0.11), (HALF, 1.1, 0.11))])
def wall_upper_bay(b):
    """The lighter frame of an upper story: a rail under the windows, and a bow slung below it."""
    H = 2.2
    nx, ny = b.segs(BAY), b.pick(2, 1, 1)
    rows = []
    for y in span(0.0, H, ny):
        rows.append([(x, y, (0.01 + 0.014 * b.noise("panel", x, y, cell=0.8)) * b.joint(x, 0.6) * smooth(0, 0.6, y) * smooth(0, 0.6, H - y)
                      if b.lod == 0 else 0.02 * (b.lod == 2)) for x in span(-HALF, HALF, nx)])
    lime = lambda x, y, z: (0.92 + 0.08 * smooth(0, 0.5, y)) * (1 - 0.14 * smooth(1.8, H, y)) * (1 + 0.05 * b.noise("lime", x, y, cell=0.7) * b.joint(x))
    b.grid(rows, "plaster", lambda i, j, p: (p[0] + HALF, p[1]), lime)
    if b.lod == 2:
        return
    level(b, 0.085, 0.17, 0.055, "sill", lower=False, tone=0.94)
    level(b, H - 0.085, 0.17, 0.05, "plate", upper=False, tone=0.9)
    level(b, 0.62, 0.13, 0.045, "rail", tone=1.0)
    # Two bent knees under the plate make a soft arch of every bay.
    knee = lambda side, t: (side * (1.13 - 0.53 * t ** 1.9), 1.42 + 0.68 * t ** 0.8)
    if b.lod == 0:
        free = lambda x, y: smooth(0, 0.4, y) * smooth(0, 0.4, H - y)
        b.rib([(-HALF, y) for y in (0.0, 1.1, H)], 0.2, -0.02, 0.055, key="post", fix=free)
        for side in (-1, 1):
            pts = [knee(side, t) for t in (0, 0.35, 0.7, 1)]
            b.rib(pts if side < 0 else pts[::-1], lambda t: 0.13 + 0.05 * math.sin(math.pi * t), -0.02, 0.04, key=f"knee{side}", fix=lambda x, y: 1.0, wobble=0.012)
    else:
        up = b.plank("up", H)
        b.grid([[(-HALF - 0.1, y, 0.052), (-HALF + 0.1, y, 0.052)] for y in (0, H)], "post", lambda i, j, p: up(p[1], j), 0.95)
        for side in (-1, 1):
            b.grid([[(x - 0.08, y, 0.038), (x + 0.08, y, 0.038)] for x, y in (knee(side, t) for t in (0.1, 1))], "post", lambda i, j, p: up(p[1], j), 0.95)


# The inn's way in: a true opening through the wall.
OPEN_HALF, OPEN_SPRING, OPEN_CROWN = 0.95, 2.62, 3.35
OPEN_WALL = 3.7


@part("wall-open-bay", "shell", (BAY, OPEN_WALL, 0.3), (130, 30, 8), tile=True, opening=(1.9, 3.35),
      anchors={"door": (0, 0, 0)},
      solids=[solid((-1.075, OPEN_WALL / 2, -0.15), (0.125, OPEN_WALL / 2, 0.15)), solid((1.075, OPEN_WALL / 2, -0.15), (0.125, OPEN_WALL / 2, 0.15)),
              solid((0, 3.525, -0.15), (0.95, 0.175, 0.15))])
def wall_open_bay(b):
    h, deep = OPEN_WALL, -0.3
    uv = lambda i, j, p: (p[0] + HALF, p[1])
    if b.lod == 2:
        for s in (-1, 1):
            xs = sorted((s * HALF, s * OPEN_HALF))
            b.grid([[(x, y, 0.05) for x in xs] for y in (0.0, h)], "plaster", uv, splash)
        b.grid([[(x, y, 0.05) for x in (-OPEN_HALF, OPEN_HALF)] for y in (3.2, h)], "plaster", uv, 0.9)
        b.grid([[(-OPEN_HALF, y, z), (-OPEN_HALF, y, z - 0.35)] for y, z in ((0, 0.05), (h, 0.05))], "post", None, 0.9)
        b.grid([[(OPEN_HALF, y, -0.3), (OPEN_HALF, y, 0.05)] for y in (0, h)], "post", None, 0.9)
        return
    arch = basket_arch(OPEN_HALF, OPEN_SPRING, OPEN_CROWN, b.pick(8, 4, 2))
    for z, flip in ((0.0, False), (deep, True))[:b.pick(2, 1, 1)]:
        for s in (-1, 1):
            xs = sorted((s * HALF, s * OPEN_HALF))
            b.grid([[(x, y, z) for x in xs] for y in b.pick((0.0, 1.3, OPEN_SPRING, h), (0.0, OPEN_SPRING, h), ())], "plaster", uv, splash, flip=flip)
        # Over the arch.
        b.grid([[(x, y, z) for x, y in arch], [(x, h, z) for x, _ in arch]], "plaster", uv, lambda x, y, q: splash(x, 1.2, q) * (0.9 if y > 3.5 else 1), flip=flip)
    # The reveal: thick planks bent to the arch, dark where the leaves used to rub.
    mid = b.pick([1.3], [], [])
    path = [(-OPEN_HALF, y) for y in [0.0] + mid] + list(arch) + [(OPEN_HALF, y) for y in mid + [0.0]]
    run = [0.0]
    for p, q in zip(path, path[1:]):
        run.append(run[-1] + math.dist(p, q))
    grain = b.plank("reveal", run[-1])
    b.grid([[(x, y, 0.0) for x, y in path], [(x, y, deep) for x, y in path]], "post", lambda i, j, p: grain(run[j], i), lambda x, y, z: 1.0 if z > -0.1 else 0.86, 40, flip=True)
    b.grid([[(x, 0.012, z) for x in span(-OPEN_HALF, OPEN_HALF, b.pick(4, 2, 1))] for z in (0.0, deep)], "stone", lambda i, j, p: (p[0] + HALF, 0.05 - p[2]), 1.05)
    level(b, h - 0.1, 0.2, 0.05, "plate", upper=False, tone=0.9)
    if b.lod == 0:
        b.rib([(-HALF, y) for y in (0.0, 1.8, h)], 0.24, -0.02, 0.055, key="post", fix=lambda x, y: smooth(0, 0.4, y) * smooth(0, 0.4, h - y))


@part("jetty-beam-bay", "shell", (BAY, 0.35, 0.55), (70, 16, 4), tile=True)
def jetty_beam_bay(b):
    """Round-nosed joists under an upper story, and the carved beam that rides on them."""
    top = 0.35
    if b.lod == 2:
        b.grid([[(x, 0.04, 0.0) for x in (-HALF, HALF)], [(x, 0.04, 0.52) for x in (-HALF, HALF)], [(x, top, 0.52) for x in (-HALF, HALF)]], "post",
               lambda i, j, p: (p[0] + HALF, p[1]), 0.95, 40)
        return
    if b.lod == 0:
        for k, x in enumerate((-0.9, -0.3, 0.3, 0.9)):
            r = b.rng(f"joist{k}")
            w, d = 0.1 + r.uniform(-0.012, 0.012), r.uniform(-0.012, 0.012)
            side = [(0.0, 0.0), (0.34, 0.004), (0.46 + d, 0.09), (0.475 + d, 0.24)]
            uv = b.plank(f"j{k}", 0.8)
            b.grid([[(x - w, y, z), (x + w, y, z)] for z, y in side], "post", lambda i, j, p: uv(p[2] + p[1], j), lambda q, y, z: 1.06 if y > 0.1 else 0.95, 60)
            for s in (-1, 1):
                ring = [(x + s * w, y, z) for z, y in side] + [(x + s * w, 0.24, 0.0)]
                b.poly(ring[::-1] if s > 0 else ring, "post", lambda p: uv(p[2], p[1] / 0.3), 0.95)
    else:
        for x in (-0.6, 0.6):
            b.box((x, 0.1, 0.225), (0.36, 0.2, 0.45), "post", 0.92, drop=("-z", "+y", "-x", "+x"))
    # The beam's lower arris is scooped between the joists.
    xs = span(-HALF, HALF, b.pick(8, 2, 1))
    scoop = lambda x: 0.03 * (0.5 - 0.5 * math.cos(math.pi * x / 0.3)) if b.lod == 0 else 0.0
    uv = b.plank("beam", BAY)
    rows = [[(x, 0.165 + 0.4 * scoop(x), 0.36) for x in xs], [(x, 0.17 + scoop(x), 0.5) for x in xs], [(x, 0.235 + scoop(x), 0.55) for x in xs], [(x, top, 0.548) for x in xs]]
    if b.lod:
        rows = [rows[0], [(x, 0.18, 0.54) for x in xs], rows[3]]
    b.grid(rows, "post", lambda i, j, p: uv(p[0] + HALF, i / (len(rows) - 1)), lambda x, y, z: 0.8 if z < 0.4 else 1.06, 40)


@part("bracket-carved", "shell", (0.2, 0.7, 0.5), (44, 12, 4))
def bracket_carved(b):
    """A knee under the jetty: a swelling belly, a waist and a lip, cut from one crooked branch."""
    w = 0.1
    front = b.pick([(0.06, 0.0), (0.16, 0.1), (0.115, 0.29), (0.2, 0.47), (0.47, 0.58), (0.5, 0.7)],
                   [(0.1, 0.0), (0.15, 0.36), (0.46, 0.57), (0.5, 0.7)], [(0.12, 0.0), (0.15, 0.36), (0.5, 0.7)])
    uv = b.plank("knee", 1.2)
    c = 0.03 if b.lod == 0 else 0.0
    run = [0.0]
    for p, q in zip(front, front[1:]):
        run.append(run[-1] + math.dist(p, q))
    if b.lod == 0:
        # The arrises are cut off, so the front catches light along its curve.
        rows = [[(-w, y, max(0.0, z - c * 1.2)), (-w + c, y, z), (w - c, y, z), (w, y, max(0.0, z - c * 1.2))] for z, y in front]
    else:
        rows = [[(-w, y, z), (w, y, z)] for z, y in front]
    b.grid(rows, "post", lambda i, j, p: uv(run[i], j / (len(rows[0]) - 1)), lambda x, y, z: 0.92 + 0.2 * y, 42)
    if b.lod == 2:
        for s in (-1, 1):
            tri = [(s * w, 0, 0), (s * w, 0.7, 0.5), (s * w, 0.7, 0)]
            b.poly(tri if s < 0 else tri[::-1], "post", lambda p: uv(p[1], p[2]), 0.95)
        return
    for s in (-1, 1):
        edge = [(s * w, y, max(0.0, z - c * 1.2)) for z, y in front]
        side = [[(s * w, p[1], 0.0), p] for p in edge]
        b.grid(side, "post", lambda i, j, p: uv(p[1], p[2] / 0.5), 0.95, 40, flip=s > 0)


@part("gable-wave-board", "shell", (0.2, 0.3, 1.2), (48, 12, 4), pose="roof:50")
def gable_wave_board(b):
    """Hangs under the verge: one long wave to each strip of 1.2 m, a proud bead running with it."""
    n = b.pick(7, 3, 1)
    ss = span(0.0, 1.2, n)
    low = lambda s: -0.215 - 0.075 * math.cos(2 * math.pi * s / 1.2) - (0.02 * math.sin(4 * math.pi * s / 1.2) if b.lod == 0 else 0)
    if b.lod == 2:
        low = lambda s: -0.25
    uv = b.plank("wave", 1.2)
    top, t = 0.1, 0.045
    ring = lambda s: [(-t, top, -s), (-t, low(s) + 0.06, -s), (-t * 1.5, low(s) + 0.03, -s), (-t * 1.2, low(s), -s), (t * 1.2, low(s), -s), (t * 1.5, low(s) + 0.03, -s), (t, low(s) + 0.06, -s), (t, top, -s)]
    if b.lod:
        ring = lambda s: [(-t * 1.3, top, -s), (-t * 1.3, low(s), -s), (t * 1.3, low(s), -s), (t * 1.3, top, -s)]
    if b.lod == 0:
        # Only the face, the bead and the underside; two of the bead's facets fold into one.
        ring_ = ring
        ring = lambda s: [ring_(s)[k] for k in (0, 1, 3, 4, 6, 7)]
    rows = [ring(s) for s in ss]
    b.grid(rows, "board", lambda i, j, p: uv(-p[2], (top - p[1]) / 0.42), lambda x, y, z: 1.08 if y < low(-z) + 0.02 else 0.98, 40)
