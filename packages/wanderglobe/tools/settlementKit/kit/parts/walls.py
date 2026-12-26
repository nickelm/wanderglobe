"""Wall bays, posts and gables (group A).

z = 0 is the wall line, the edge of the house's footprint. Boards and plaster lie on it, timbers
stand up to 6 cm proud, and the plinth's stones up to 14 cm. Every bay keeps |x| < 0.55 clear of
timbers between y = 0.8 and 2.05, so that a window or a door can sit on it.
"""

import math

from ..lib import BAY, lerp_table, part, smooth, solid, span

HALF = BAY / 2
WALL = 2.5


def splash(x, y, z):
    """Weather on a wall: dark and damp at its foot, shaded under the eave."""
    return (0.8 + 0.2 * smooth(0.0, 0.55, y)) * (1 - 0.14 * smooth(2.05, 2.5, y))


def sill_and_plate(b, top=WALL):
    """The two level timbers of a wall bay: the sill on the plinth and the plate under the eave."""
    n = b.segs(BAY)
    xs = span(-HALF, HALF, n)
    b.rib([(x, 0.115) for x in xs], 0.23, -0.02, 0.06, lower=False, key="sill", tone=0.94, wobble=0.02)
    b.rib([(x, top - 0.1) for x in xs], 0.2, -0.02, 0.05, upper=False, key="plate", tone=0.9, wobble=0.022)


@part("wall-board-bay", "shell", (BAY, WALL, 0.22), (70, 12, 2), tile=True,
      solids=[solid((0, WALL / 2, -0.11), (HALF, WALL / 2, 0.11))])
def wall_board_bay(b):
    if b.lod == 2:
        b.grid([[(-HALF, 0, 0.02), (HALF, 0, 0.02)], [(-HALF, WALL, 0.02), (HALF, WALL, 0.02)]], "board",
               lambda i, j, p: (p[1], p[0]), 1.0)
        return
    if b.lod == 1:
        for k in range(2):
            uv = b.plank(f"b{k}", WALL)
            b.grid([[(-HALF + k * HALF, y, 0.015), (k * HALF, y, 0.015)] for y in (0, WALL)], "board",
                   lambda i, j, p, uv=uv: uv(p[1], j), 0.95 + 0.1 * k)
        for y0, y1 in ((0, 0.23), (2.3, WALL)):
            uv = b.plank(f"t{y0}", BAY)
            b.grid([[(-HALF, y, 0.055), (0, y, 0.055), (HALF, y, 0.055)] for y in (y0, y1)], "post", lambda i, j, p, uv=uv: uv(p[0] + HALF, i), 0.86)
        return
    r = b.rng("boards")
    # Upright boards, wide ones set back and narrower ones nailed over their joints. Their edges
    # follow the tree, not a ruler.
    count = 8
    w = [(1.35 if k % 2 == 0 else 0.85) * r.uniform(0.78, 1.22) for k in range(count)]
    edges = [-HALF]
    for k in w:
        edges.append(edges[-1] + k * BAY / sum(w))
    ys = (0.0, r.uniform(1.0, 1.5), WALL)
    for k in range(count):
        proud = k % 2 == 1
        z = 0.034 + r.uniform(-0.008, 0.012) if proud else r.uniform(-0.008, 0.006)
        a, c = edges[k], edges[k + 1]
        t = r.uniform(0.8, 1.12)
        warm = r.uniform(-0.03, 0.05)
        lean, wane, bow = r.uniform(-0.022, 0.022), r.uniform(-0.014, 0.018), r.uniform(-0.01, 0.014)
        col = lambda x, y, zz, t=t, m=warm: [t * splash(x, y, zz) * q for q in (1 + m, 1, 1 - m)]
        rows = []
        for i, y in enumerate(ys):
            s = lean * (y / WALL - 0.5) * 2
            m = 1 if i == 1 else 0
            if proud:
                l, q = a + s - wane * m, c + s + wane * m
                rows.append([(l, y, -0.012), (l + 0.022, y, z + bow * m), (q - 0.022, y, z + bow * m), (q, y, -0.012)])
            else:
                # Runs on under its neighbors; flush at the module joints.
                rows.append([(max(-HALF, a - 0.035), y, z if k else 0), (min(HALF, c + 0.035), y, z)])
        board = b.plank(f"b{k}", WALL)
        uv = lambda i, j, p, a=a, c=c, board=board: board(p[1], (p[0] - a + 0.035) / (c - a + 0.07))
        b.grid(rows, "board", uv, col, 40)
    sill_and_plate(b)


def blade(side, t):
    """The bent braces of a framed bay, from the sill out to the post's head."""
    return (side * (0.58 + 0.53 * t ** 2.1), 0.18 + 2.16 * t)


@part("wall-plaster-bay", "shell", (BAY, WALL, 0.22), (90, 18, 2), tile=True,
      solids=[solid((0, WALL / 2, -0.11), (HALF, WALL / 2, 0.11))])
def wall_plaster_bay(b):
    nx, ny = b.segs(BAY), b.pick(2, 1, 1)
    # The panel swells a little between its timbers: hand-thrown lime over wattle.
    rows = []
    for y in span(0.0, WALL, ny):
        row = []
        for x in span(-HALF, HALF, nx):
            f = b.joint(x, 0.6) * smooth(0, 0.6, y) * smooth(0, 0.6, WALL - y)
            row.append((x, y, (0.012 + 0.014 * b.noise("panel", x, y, cell=0.8)) * f if b.lod == 0 else 0.02 * (b.lod == 2)))
        rows.append(row)
    lime = lambda x, y, z: splash(x, y, z) * (1 + 0.05 * b.noise("lime", x, y, cell=0.7) * b.joint(x))
    b.grid(rows, "plaster", lambda i, j, p: (p[0] + HALF, p[1]), lime)
    if b.lod == 2:
        return
    if b.lod == 0:
        sill_and_plate(b)
        # The post stands on the bay's left joint; a corner post or the next bay ends the right.
        free = lambda x, y: smooth(0, 0.4, y) * smooth(0, 0.4, WALL - y)
        b.rib([(-HALF, y) for y in span(0.0, WALL, 2)], 0.24, -0.02, 0.055, key="post", fix=free)
        # Two long bent blades, as ship's knees, hold the frame square: the kit's own figure.
        for side in (-1, 1):
            pts = [blade(side, i / 4) for i in range(5)]
            thick = lambda t: 0.2 - 0.06 * abs(2 * t - 0.9)
            b.rib(pts if side < 0 else pts[::-1], thick, -0.02, 0.042, key=f"blade{side}", fix=lambda x, y: 1.0, wobble=0.018)
    else:
        for y0, y1 in ((0, 0.23), (2.3, WALL)):
            uv = b.plank(f"t{y0}", BAY)
            b.grid([[(-HALF, y, 0.05), (0, y, 0.05), (HALF, y, 0.05)] for y in (y0, y1)], "post", lambda i, j, p, uv=uv: uv(p[0] + HALF, i), 0.86)
        up = b.plank("up", WALL)
        for side in (-1, 1):
            rows = [[(x - 0.09, y, 0.04), (x + 0.09, y, 0.04)] for x, y in (blade(side, t) for t in (0, 0.55, 1))]
            b.grid(rows, "post", lambda i, j, p: up(p[1], j), 0.95)
        b.grid([[(-HALF - 0.12, y, 0.055), (-HALF + 0.12, y, 0.055)] for y in (0, WALL)], "post", lambda i, j, p: up(p[1], j), 0.95)


@part("corner-post", "shell", (0.32, WALL, 0.32), (40, 12, 4))
def corner_post(b):
    """Stands in an outer corner of the footprint: the corner is x = z = 0, the walls run to -x and -z."""
    ys = b.pick([0, 0.3, 0.9, 1.7, 2.22, WALL], [0, 1.25, WALL], [0, WALL])
    rows = []
    for y in ys:
        # Thick at the foot, waisted by the adze, thick again where it takes the plate.
        w = lerp_table([(0, 0.075), (0.3, 0.06), (1.3, 0.045), (2.22, 0.055), (2.5, 0.075)], y)
        f = smooth(0, 0.3, y) * smooth(0, 0.3, WALL - y) if b.lod == 0 else 0
        dx, dz = (0.016 * f * b.noise(k, 0, y, cell=0.7) for k in "xz")
        q, c, i = w, b.pick(0.06, 0.05, 0.0), -0.27
        if b.lod == 2:
            rows.append([(i, y, q), (q, y, q), (q, y, i)])
        elif b.lod == 1:
            rows.append([(i, y, q), (q - c, y, q), (q, y, q - c), (q, y, i)])
        else:
            rows.append([(i - 0.03, y, -0.02), (i, y, q + dz), (q - c + dx, y, q + dz), (q + dx, y, q - c + dz),
                         (q + dx, y, i), (-0.02, y, i - 0.03)])
    uv = b.plank("post", WALL)
    n = len(rows[0]) - 1
    b.grid(rows, "post", lambda i, j, p: uv(p[1], j / n), lambda x, y, z: splash(x, y, z), 40)


@part("gable-field", "shell", (6.0, 3.6, 0.22), (130, 30, 4))
def gable_field(b):
    """A gable of 6 m by 3.6 m to scale in x and y: its edges are the roof's reference planes.

    The boards run 5 cm past those edges into the roof's thickness, so no light shows.
    """
    W, H, over = 3.0, 3.6, 0.05
    edge = lambda x: H * (1 - abs(x) / W) + over
    if b.lod == 2:
        b.poly([(-W, 0, 0.04), (W, 0, 0.04), (W, over, 0.04), (0, H + over, 0.04), (-W, over, 0.04)], "board",
               lambda p: (p[1], p[0]), 1.0)
        return
    r = b.rng("boards")
    n = b.pick(14, 6, 1)
    w = [(1.12 if k % 2 == 0 else 0.88) * r.uniform(0.92, 1.08) if b.lod == 0 else 1 for k in range(n)]
    xs = [-W]
    for k in w:
        xs.append(xs[-1] + k * 2 * W / sum(w))
    # A joint falls on the ridge, so the top is one board's corner and not a flat.
    m = min(range(1, n), key=lambda k: abs(xs[k]))
    xs[m] = 0.0
    for k in range(n):
        a, c = xs[k], xs[k + 1]
        proud = k % 2 == 1 and b.lod == 0
        z = 0.032 + r.uniform(-0.006, 0.01) if proud else r.uniform(-0.006, 0.006) if b.lod == 0 else 0.015
        tone, warm, board = r.uniform(0.8, 1.12), r.uniform(-0.03, 0.05), b.plank(f"b{k}", 3.6)
        col = lambda x, y, zz, t=tone, m=warm: [t * (1 - 0.18 * smooth(0.5, 0.0, edge(x) - y)) * q for q in (1 + m, 1, 1 - m)]
        uv = lambda i, j, p, a=a, c=c, board=board: board(p[1], (p[0] - a) / (c - a))
        ea, ec = edge(a), edge(c)
        mids = 2 if b.lod == 0 and max(ea, ec) > 2.2 else 1
        rows = []
        for i in range(mids + 1):
            t = i / mids
            # A set-back board runs on under its neighbors.
            l, q = (max(-W, a - 0.035), min(W, c + 0.035)) if b.lod == 0 else (a, c)
            row_ = [(l, edge(l) * t, z), (q, edge(q) * t, z)]
            if proud:
                row_ = [(a, ea * t, -0.012), (a + 0.02, edge(a + 0.02) * t, z), (c - 0.02, edge(c - 0.02) * t, z), (c, ec * t, -0.012)]
            rows.append(row_)
        b.grid(rows, "board", uv, col, 40)
    # The tie beam at the foot and a bent collar above the window's place.
    nx = b.pick(10, 5, 1)
    b.rib([(x, 0.12) for x in span(-W + 0.12, W - 0.12, nx)], 0.24, -0.02, 0.07, lower=b.lod == 0, upper=b.lod == 0,
          key="tie", tone=0.92, wobble=0.02)
    if b.lod == 0:
        y = 1.95
        x = W * (1 - y / H) * 0.97
        b.rib([(q, y + 0.16 * (1 - (q / x) ** 2)) for q in span(-x, x, 5)], 0.2, -0.02, 0.055, key="collar", fix=lambda x, y: 1)
    else:
        b.rib([(q, 2.05) for q in (-1.3, -0.45, 0.45, 1.3)], 0.2, 0.0, 0.05, lower=False, upper=False)
