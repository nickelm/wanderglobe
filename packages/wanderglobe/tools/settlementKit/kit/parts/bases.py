"""Stone bases under the walls (group A). The floor is their top; z = 0 is the wall line.

They stand on real ground, so the house's bend never moves them (it is zero below the floor), and
each carries a skirt that goes 0.45 m into the ground.
"""

from ..lib import BAY, mix, painted_block, painted_blocks, part, solid, span

HALF = BAY / 2
SKIRT = -0.45


def course_cells(row, y0, y1, r, step=0.03):
    """One course of stones between y0 and y1 whose joints are the painted ones of course `row`.

    Joints lean a little; the stone over the bay's end is cut there and carries on in the next bay.
    """
    xs = [u - HALF for u in painted_blocks(row)]
    xs = [x for x in xs if 0.12 < x + HALF < BAY - 0.12]
    tilt = [r.uniform(-step, step) for _ in xs]
    lo = [(x - t, y0) for x, t in zip(xs, tilt)]
    hi = [(x + t, y1) for x, t in zip(xs, tilt)]
    cells = []
    for k in range(len(xs) - 1):
        cells.append([lo[k], lo[k + 1], hi[k + 1], hi[k]])
    left = [(-HALF, y0, "open"), lo[0], hi[0], (-HALF, y1, "open")]
    right = [lo[-1], (HALF, y0, "open"), (HALF, y1, "open"), hi[-1]]
    return [left] + cells + [right]


@part("plinth-bay", "shell", (BAY, 0.6, 0.45), (60, 12, 4), tile=True, ground=0.0,
      solids=[solid((0, 0.3, -0.12), (HALF, 0.3, 0.24))])
def plinth_bay(b):
    z = 0.05
    if b.lod == 0:
        r = b.rng("courses")
        cells = course_cells(2, 0.0, 0.31, r) + course_cells(7, 0.31, 0.6, r)
        damp = 0.94
        b.stones(cells, lambda a, y, h: (a, y, z + h), height=0.062, inset=0.05, uv0=(HALF, 0), tone=damp)
        b.grid([[(x, 0.6, z) for x in span(-HALF, HALF, 2)], [(x, 0.6, -0.12) for x in span(-HALF, HALF, 2)]], "stone",
               lambda i, j, p: (p[0] + HALF, 0.05 - p[2]), 0.9)
        b.grid([[(-HALF, SKIRT, z + 0.03), (HALF, SKIRT, z + 0.03)], [(-HALF, 0, z), (HALF, 0, z)]], "stone",
               lambda i, j, p: (p[0] + HALF, p[1]), 0.7)
        return
    n = b.segs(BAY)
    xs = span(-HALF, HALF, n)
    f = z + 0.055
    prof = b.pick(None, [(SKIRT, f), (0.55, f), (0.6, z), (0.6, -0.12)], [(SKIRT, f), (0.6, f), (0.6, -0.12)])
    b.grid([[(x, y, q) for x in xs] for y, q in prof], "stone", lambda i, j, p: (p[0] + HALF, min(p[1], 0.6)), 0.95)


@part("plinth-corner", "shell", (0.6, 0.6, 0.6), (48, 14, 6), ground=0.0,
      solids=[solid((-0.2, 0.3, -0.2), (0.36, 0.3, 0.36))])
def plinth_corner(b):
    """Two big quoins in an outer corner of the footprint, laid long and short as corner_post stands."""
    r = b.rng("quoins")

    def ring(y, x0, x1, c):
        # The far ends run into the plinth bays; the outer arris is worn round.
        return [(-0.62 if x0 else -0.44, y, x1), (x1 - c, y, x1), (x1, y, x1 - c), (x1, y, -0.44 if x0 else -0.62), (-0.4, y, -0.4)]

    if b.lod == 0:
        rows = [
            ring(SKIRT, 0, 0.13, 0.05), ring(0.03, 0, 0.135, 0.05), ring(0.29, 0, 0.13, 0.05), ring(0.325, 0, 0.085, 0.05),
            ring(0.36, 1, 0.15, 0.06), ring(0.58, 1, 0.14, 0.06), ring(0.625, 1, 0.09, 0.06),
        ]
        for i, row in enumerate(rows):
            rows[i] = [(x + r.uniform(-0.008, 0.008), y, z + r.uniform(-0.008, 0.008)) for x, y, z in row]
        tones = {0: 0.75, 1: 0.9, 2: 1.02, 3: 0.82, 4: 1.0, 5: 1.08, 6: 0.98}
        for part_ in (rows[:4], rows[3:]):
            base = 0 if part_[0] is rows[0] else 3
            ys = [row[0][1] for row in part_]
            t = lambda x, y, z, ys=ys, base=base: tones[base + min(range(len(ys)), key=lambda k: abs(ys[k] - y))]
            u0, u1, v0 = painted_block(r)
            y0, y1 = (SKIRT, 0.33) if base == 0 else (0.32, 0.63)
            b.grid([q[:4] for q in part_], "stone", lambda i, j, p, u0=u0, u1=u1, v0=v0, y0=y0, y1=y1: (
                mix(u0, u1, (p[0] - p[2] + 0.75) / 1.5), v0 + 0.03 + 0.24 * (p[1] - y0) / (y1 - y0)), t, 55)
        u0, u1, v0 = painted_block(r)
        b.poly(rows[-1], "stone", lambda p: (mix(u0, u1, (p[0] + 0.65) / 0.8), v0 + 0.03 + 0.3 * (0.1 - p[2])), 1.0)
        return
    top = ring(0.62, 1, 0.13, 0.05)
    foot = ring(SKIRT, 1, 0.13, 0.05)
    for q in (top, foot):
        q[3] = (0.13, q[3][1], -0.62)
    if b.lod == 2:
        top, foot = ([q[0], (0.13, q[0][1], 0.13), q[3], q[4]] for q in (top, foot))
    b.grid([foot[:-1], top[:-1]], "stone", lambda i, j, p: (p[0] - p[2] + 1.2, p[1]), 0.95, 40)
    b.poly(top, "stone", None, 1.0)
