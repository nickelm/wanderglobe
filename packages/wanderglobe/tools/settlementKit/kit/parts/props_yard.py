"""What lies about yards and landings: wood, washing, casks, hay, hives, a boat, a pier (group C)."""

import math

from ..lib import BAY, lerp_table, mix, part, solid, span
from .props_common import barrel, carton, circle, cushion, lump, plate, sack, spike, stick

HALF = BAY / 2


@part("woodpile", "prop", (2.0, 1.2, 0.7), (200, 40, 8), ground=0.0, pose="ground",
      solids=[solid((0, 0.55, 0.32), (1.0, 0.55, 0.32))])
def woodpile(b):
    """Split logs stacked against a wall (the wall is z = 0, the cut ends face +z)."""
    if b.lod == 2:
        carton(b, (0, 0.53, 0.34), (2.0, 1.22, 0.66), "board", 0.85, ("-y", "-z"))
        return
    if b.lod == 1:
        carton(b, (0, 0.52, 0.31), (2.0, 1.2, 0.62), "post", 0.7, ("-y", "-z"))
        for k in range(15):
            r = b.rng(f"end{k}")
            x, y, a = -0.78 + 0.39 * (k % 5) + 0.06 * (k // 5 % 2), 0.17 + 0.35 * (k // 5), r.uniform(0, 6)
            pts = [(x + 0.2 * math.cos(a + 1.2566 * q), y + 0.175 * math.sin(a + 1.2566 * q), 0.65) for q in range(5)]
            b.poly(pts, "board", lambda p: (p[0] * 0.6 + 1, p[1] * 0.4), r.uniform(0.95, 1.2))
        return
    # Rows of logs that bed into each other; every end is a different split.
    b.poly([(-0.94, 0, 0.3), (0.94, 0, 0.3), (0.94, 0.95, 0.3), (-0.94, 0.95, 0.3)], "post", None, 0.35)
    rows = [(0.14, 6, 0.0), (0.4, 5, 0.03), (0.65, 5, -0.04), (0.9, 5, 0.02)]
    for k, (y, n, off) in enumerate(rows):
        for i in range(n):
            r = b.rng(f"log{k}.{i}")
            w = 1.86 / n
            x = off + (i - (n - 1) / 2) * w + r.uniform(-0.01, 0.01)
            m = 5
            turn = r.uniform(0, 6)
            yy = y + r.uniform(-0.015, 0.03)
            z1 = r.uniform(0.54, 0.7)
            ring = [(x + w * 0.56 * r.uniform(0.93, 1.08) * math.cos(turn + 2 * math.pi * q / m), yy + 0.16 * r.uniform(0.9, 1.06) * math.sin(turn + 2 * math.pi * q / m)) for q in range(m)]
            grain = b.plank(f"g{k}{i}", 0.7)
            t = r.uniform(0.88, 1.15)
            b.poly([(px, py, z1) for px, py in ring], "board", lambda p: (p[0] * 0.6 + 1, p[1] * 0.6 + 0.1), t * 1.12, 20)
            # Only the sides that show: the front hand's breadth, or the whole log on top.
            back = 0.02 if k == 3 else 0.32
            b.grid([[(px, py, back) for px, py in ring], [(px, py, z1) for px, py in ring]], "post", lambda i_, j, p: grain(p[2], j / m), t * 0.9, 35, True)
    for s in (-1, 1):
        spike(b, [(s * 0.96, -0.1, 0.42), (s * 1.0, 1.1, 0.44)], 0.09, 0.07, "post", 4, 0.9, key=f"stake{s}")


@part("laundry-line", "prop", (4.0, 1.9, 0.5), (150, 40, 6), ground=0.0, pose="ground",
      solids=[solid((-1.92, 0.95, 0), (0.08, 0.95, 0.08)), solid((1.92, 0.95, 0), (0.08, 0.95, 0.08))])
def laundry_line(b):
    """A rope between two leaning poles, with a sheet, a cloth and a tunic drying in the wind."""
    rope = lambda x: 1.78 - 0.2 * (1 - (x / 1.9) ** 2)
    if b.lod < 2:
        for s in (-1, 1):
            if b.lod == 0:
                spike(b, [(s * 1.78, -0.15, 0.03), (s * 1.93, 1.8, 0)], 0.11, 0.1, "post", 5, 0.8, key=f"pole{s}")
                # A forked prop under each pole's lean.
                stick(b, [(s * 1.42, -0.05, 0.05), (s * 1.86, 1.1, 0.0)], 0.07, slot="post", caps=(False, False), key=f"prop{s}")
            else:
                stick(b, [(s * 1.78, -0.15, 0.03), (s * 1.93, 1.9, 0)], 0.1, slot="post", n=3, caps=(False, True), key=f"pole{s}")
        n = b.pick(4, 2, 1)
        stick(b, [(x, rope(x), 0) for x in span(-1.9, 1.9, n)], 0.045, slot="canvas", n=3, caps=(False, False), key="rope", tone=0.8)
    else:
        for s in (-1, 1):
            plate(b, [(s * 1.8 - 0.07, -0.15, 0.0), (s * 1.8 + 0.07, -0.15, 0.0), (s * 1.93 + 0.05, 1.9, 0), (s * 1.93 - 0.05, 1.9, 0)], "post")
    cloths = [(-1.38, -0.42, 1.12, "canvas", 1.18, 1.0), (-0.22, 0.42, 0.7, "cloth", 1.0, -0.8), (0.72, 1.44, 0.92, "canvas", 0.95, 0.9)]
    for k, (a, c, drop, slot, t, wind) in enumerate(cloths):
        if b.lod == 2:
            if k == 0:
                q = [(-1.35, 0.6, 0.24), (1.4, 0.8, -0.1), (1.4, 1.66, 0.0), (-1.35, 1.66, 0.0)]
                b.poly(q, slot, None, t)
                b.poly(q[::-1], slot, None, t)
            continue
        nx, ny = b.pick(4, 2, 1), b.pick(2, 1, 1)
        rows = []
        r = b.rng(f"cloth{k}")
        ph = r.uniform(0, 6)
        for i in range(ny + 1):
            v = i / ny
            row = []
            for j in range(nx + 1):
                x = mix(a, c, j / nx)
                hang = 1 - v
                # The free edge swings out and folds; the pegged one follows the rope.
                z = hang * (0.16 * wind + 0.07 * math.sin(ph + 2.6 * j)) if b.lod == 0 else hang * 0.16 * wind
                y = rope(x) + 0.03 - drop * hang + 0.04 * hang * math.sin(ph + 1.7 * j) * (b.lod == 0)
                row.append((mix(x, (a + c) / 2, 0.06 * hang), y, z))
            rows.append(row)
        cushion(b, rows, slot, 0.05, lambda i, j, p: (p[0] + 2, p[1]), t, 80, t * 0.92)
        if k == 2 and b.lod == 0:
            # Sleeves make the third one a tunic.
            for s, x in ((-1, a), (1, c)):
                y = rope(x) - 0.04
                q = [[(x - 0.02 * s, y - 0.28, 0.02), (x + s * 0.2, y - 0.46, 0.09)], [(x - 0.02 * s, y, 0.0), (x + s * 0.33, y - 0.3, 0.07)]]
                if s < 0:
                    q = [row[::-1] for row in q]
                cushion(b, q, slot, 0.25, None, t * 0.97, 40)


@part("barrels", "prop", (1.6, 1.0, 1.2), (260, 60, 10), ground=0.0, pose="ground",
      solids=[solid((-0.42, 0.46, -0.2), (0.36, 0.46, 0.36)), solid((0.4, 0.3, 0.05), (0.4, 0.3, 0.42))])
def barrels(b):
    """Two casks, one standing and one tipped over a chock, a crate and a full sack."""
    if b.lod == 2:
        with b.at((-0.42, 0, -0.2)):
            b.grid([circle(0.4, 0, 3, 0.1), circle(0.4, 0.95, 3, 0.1)], "board", None, 0.9, 60, True)
            b.poly(circle(0.4, 0.95, 3, 0.1), "board", None, 1.0)
        carton(b, (0.37, 0.3, 0.1), (0.86, 0.6, 1.14), "board", 0.9, ("-y", "-x"))
        return
    with b.at((-0.42, 0, -0.2), ry=0.3, rz=0.02):
        barrel(b, b.pick(8, 5, 4), 0.37, 0.95, "tall", True, True, b.pick(3, 2, 1))
    # The small cask has sunk at one side.
    with b.at((-0.5, 0.0, 0.43), ry=0.9, rz=-0.05):
        barrel(b, b.pick(7, 5, 4), 0.24, 0.52, "small", b.lod == 0, True, b.pick(2, 1, 1), False)
    with b.at((0.42, 0, -0.22), ry=-0.12):
        w, h, d = 0.62, 0.52, 0.56
        if b.lod:
            carton(b, (0, h / 2, 0), (w + 0.05, h, d + 0.05), "board", 1.0, ("-y",))
        else:
            for y, t in ((0.13, 0.9), (0.385, 1.05)):
                for s in (1, -1):
                    stick(b, [(-w / 2 - 0.025, y, s * d / 2), (w / 2 + 0.025, y, s * d / 2)], 0.05, 0.245, "board", tone=t + 0.04 * s, key=f"c{y}{s}")
                    stick(b, [(s * w / 2, y, d / 2), (s * w / 2, y, -d / 2)], 0.05, 0.245, "board", caps=(False, False), tone=t * 0.95, key=f"e{y}{s}")
            b.poly([(-w / 2, h - 0.05, d / 2), (w / 2, h - 0.05, d / 2), (w / 2, h - 0.05, -d / 2), (-w / 2, h - 0.05, -d / 2)], "canvas", None, 0.8)
    sack(b, (0.36, 0.0, 0.35), (0.52, 0.64, 0.44), "s0", lean=(-0.05, -0.08), n=b.pick(7, 4, 4))


@part("haystack", "prop", (2.8, 2.6, 2.8), (140, 36, 8), ground=0.0, pose="ground",
      solids=[solid((0, 0.8, 0), (1.15, 0.8, 0.8)), solid((0, 0.8, 0), (0.8, 0.8, 1.15))])
def haystack(b):
    """Hay built round a pole, belted by its own weight and combed down against the rain."""
    n = b.pick(10, 7, 4)
    prof = b.pick([(1.18, 0.0), (1.36, 0.42), (1.3, 0.95), (1.14, 1.08), (0.86, 1.62), (0.4, 2.12), (0.1, 2.4)],
                  [(1.22, 0.0), (1.39, 0.6), (0.98, 1.4), (0.07, 2.4)], [(1.36, 0.0), (0.25, 2.6)])
    r = b.rng("belly")
    wob = [r.uniform(-0.05, 0.05) for _ in range(n)]
    rows = []
    for i, (q, y) in enumerate(prof):
        ring = circle(q, y, n, 0.0)
        if b.lod == 0:
            ring = [(p[0] * (1 + w) + 0.05 * y * y / 5, p[1] + (r.uniform(-0.05, 0.05) if i in (2, 3) else 0), p[2] * (1 + w)) for p, w in zip(ring, wob)]
        rows.append(ring)
    lens = [0.0]
    for (q0, y0), (q1, y1) in zip(prof, prof[1:]):
        lens.append(lens[-1] + math.hypot(q1 - q0, y1 - y0))
    shade = lambda x, y, z: lerp_table([(0, 0.78), (0.4, 0.98), (0.95, 0.8), (1.1, 1.08), (2.4, 1.12)], y)
    b.grid(rows, "thatch", lambda i, j, p: (j * 0.8 * 10 / n, lens[i]), shade if b.lod == 0 else 1.0, 60, True)
    if b.lod != 1:
        b.poly(rows[-1], "thatch", None, 1.0)
    if b.lod < 2:
        stick(b, [(0.08, 2.2, 0), (0.17, 2.62, 0.03)], 0.1, slot="post", n=b.pick(5, 3, 3), caps=(False, True), key="pole")


@part("beehives", "prop", (1.8, 1.0, 0.6), (160, 40, 8), ground=0.0, pose="ground",
      solids=[solid((0, 0.5, 0), (0.9, 0.5, 0.27))])
def beehives(b):
    """Three skeps of coiled straw on a plank, each its own size and lean. Their doors face +z."""
    if b.lod == 2:
        for f in (1, -1):
            plate(b, [(-0.9 * f, -0.05, 0.24 * f), (0.9 * f, -0.05, 0.24 * f), (0.9 * f, 0.39, 0.25 * f), (-0.9 * f, 0.39, 0.25 * f)], "board", f"p{f}", 0.6)
            for x, w, h in ((-0.58, 0.26, 0.5), (0.0, 0.28, 0.6), (0.59, 0.25, 0.45)):
                b.poly([(x - w * f, 0.39, 0.1 * f), (x + w * f, 0.39, 0.1 * f), (x, 0.4 + h, 0.0)], "ridge")
        plate(b, [(-0.9, 0.39, 0.25), (0.9, 0.39, 0.25), (0.9, 0.39, -0.25), (-0.9, 0.39, -0.25)], "board", "top")
        return
    stick(b, [(-0.9, 0.36, 0), (0.0, 0.345, 0), (0.9, 0.36, 0)] if b.lod == 0 else [(-0.9, 0.355, 0), (0.9, 0.355, 0)], 0.5, 0.075, "board", key="plank", tone=0.95)
    for s in (-1, 1):
        for z in (-0.17, 0.17) if b.lod == 0 else (0,):
            stick(b, [(s * 0.72, -0.05, z * 1.15), (s * 0.66, 0.33, z)], 0.09, slot="post", n=b.pick(4, 3, 3), caps=(False, False), key=f"leg{s}{z}")
    n = b.pick(8, 4, 4)
    for k, (x, w, h, q) in enumerate(((-0.58, 0.25, 0.5, 0.05), (0.0, 0.27, 0.6, -0.04), (0.59, 0.24, 0.45, -0.07))):
        with b.at((x, 0.39, 0.0), rz=q):
            prof = b.pick([(0.95, 0.0), (1.02, 0.3), (0.86, 0.66), (0.42, 0.95)], [(1.0, 0.0), (0.92, 0.6)], [(1.0, 0.0)])
            rings = [circle(w * a, h * y, n, math.pi / n) for a, y in prof]
            verts = [p for ring in rings for p in ring] + [(0, h, 0)]
            m = len(rings)
            tris, uvs = [], []
            for i in range(m - 1):
                for j in range(n):
                    a, c = i * n + j, i * n + (j + 1) % n
                    tris += [(a, c, c + n), (a, c + n, a + n)]
            tris += [((m - 1) * n + j, (m - 1) * n + (j + 1) % n, m * n) for j in range(n)]
            uvs = [(0.2 * (i % n), h * 2.2 * prof[i // n][1]) for i in range(m * n)] + [(0.1, h * 2.2)]
            tone = b.rng(f"skep{k}").uniform(0.94, 1.1)
            b.add(verts, tris, uvs, "ridge", lambda px, py, pz, t=tone: t * (1.0 + 0.12 * (py - 0.4)), 110)
            if b.lod == 0:
                d = w * 1.03
                b.poly([(-0.055, 0.0, d), (0.055, 0.0, d), (0.045, 0.1, d + 0.004), (-0.045, 0.1, d + 0.004)], "iron", None, 0.5)


@part("rowboat", "prop", (1.4, 0.75, 4.2), (260, 64, 12), ground=0.0, pose="ground",
      solids=[solid((0, 0.3, 0), (0.6, 0.3, 1.7))])
def rowboat(b):
    """A clinker boat of three broad strakes, bow toward +z. Its floor boards lie at 0.2 m, so it
    floats with the water at most that far up its keel."""
    # Stations from stern to bow: z, half breadth at the gunwale, height of gunwale and of keel.
    st = {0: [(-1.95, 0.42, 0.62, 0.12), (-1.2, 0.62, 0.55, 0.02), (-0.2, 0.7, 0.52, 0.0), (0.85, 0.58, 0.56, 0.02), (1.6, 0.28, 0.65, 0.12), (2.05, 0.03, 0.75, 0.34)],
          1: [(-1.95, 0.42, 0.62, 0.12), (-0.2, 0.7, 0.52, 0.0), (1.2, 0.48, 0.6, 0.05), (2.05, 0.03, 0.75, 0.34)],
          2: [(-1.95, 0.45, 0.6, 0.08), (0.2, 0.68, 0.54, 0.0), (2.05, 0.03, 0.75, 0.34)]}[b.lod]
    turns = [(0.0, 0.0), (0.62, 0.22), (0.9, 0.62), (1.0, 1.0)] if b.lod == 0 else [(0.0, 0.0), (0.8, 0.4), (1.0, 1.0)] if b.lod == 1 else [(0.0, 0.0), (1.0, 1.0)]
    n = len(turns) - 1
    point = lambda s, side, k, out=0.0, up=0.0: (side * (s[1] * turns[k][0] + out), mix(s[3], s[2], turns[k][1]) + up, s[0])
    lens = 4.2
    for side in (-1, 1):
        line = st if side > 0 else st[::-1]
        line = line[::-1]
        for k in range(n):
            # Each strake laps over the one below it.
            lap = 0.022 if b.lod == 0 and k else 0.0
            shift = lambda s: lap if s[1] > 0.1 and s is not st[0] else 0
            rows = [[point(s, side, k, shift(s), -0.03 if shift(s) else 0) for s in line], [point(s, side, k + 1) for s in line]]
            uv = b.plank(f"s{side}{k}", 4.2)
            b.grid(rows, "board", lambda i, j, p, uv=uv: uv(p[2] + 2.1, i), (0.8, 0.95, 1.06)[k] if n == 3 else 0.95, 40)
        # Inside, from the gunwale down to the floor.
        if b.lod < 2:
            inn = lambda s, q, y: (side * max(0.0, s[1] * q - 0.05), y, s[0] + (0.05 if s is st[0] else -0.12 if s is st[-1] else 0))
            flo = 0.2
            rows = [[inn(s, 0.7, max(flo, s[3] + 0.08)) for s in line], [inn(s, 1.0, s[2]) for s in line]]
            uv = b.plank(f"i{side}", 4.2)
            b.grid(rows, "board", lambda i, j, p: uv(p[2] + 2.1, i), 0.75, 40, flip=True)
    if b.lod == 2:
        pts = [(s[1], s[2] - 0.06, s[0]) for s in st] + [(-s[1], s[2] - 0.06, s[0]) for s in st[::-1]]
        b.poly(pts, "board", None, 0.6)
        s = st[0]
        b.poly([(s[1], s[2] - 0.06, s[0]), (-s[1], s[2] - 0.06, s[0]), (0, s[3], s[0])][::-1], "board", None, 0.9)
        return
    # Gunwales, transom, floor, thwarts.
    s = st[0]
    outline = [point(s, 1, k) for k in range(n, 0, -1)] + [point(s, -1, k) for k in range(0, n + 1)]
    b.poly(outline, "board", lambda p: (p[0] + 0.6, p[1]), 1.0)
    b.poly([(x * 0.93, max(y, 0.16), z + 0.055) for x, y, z in outline[::-1]], "board", lambda p: (p[0] + 0.6, p[1]), 0.8)
    for side in (-1, 1):
        path = [(side * (p[1] - 0.012), p[2] + 0.01, p[0]) for p in st]
        stick(b, path, 0.09, 0.065, "post", caps=(True, True), key=f"wale{side}") if b.lod == 0 else None
    if b.lod == 1:
        for side in (-1, 1):
            line = st if side < 0 else st[::-1]
            b.grid([[(side * (p[1] + 0.02), p[2], p[0]) for p in line], [(side * max(0, p[1] - 0.07), p[2], p[0]) for p in line]], "post", None, 1.0)
    fl = [(max(0.0, p[1] * 0.7 - 0.05), max(0.2, p[3] + 0.08), p[0] + (0.05 if p is st[0] else -0.12 if p is st[-1] else 0)) for p in st]
    uv = b.plank("floor", 4.2)
    b.grid([[(x, y, z) for x, y, z in fl][::-1], [(-x, y, z) for x, y, z in fl][::-1]], "board", lambda i, j, p: uv(p[2] + 2.1, i), 0.7, 40)
    for k, (z, w) in enumerate(((-1.05, 0.54), (0.15, 0.6), (1.15, 0.4)) if b.lod == 0 else ((-1.05, 0.5), (0.4, 0.54))):
        if b.lod == 0:
            stick(b, [(-w, 0.45, z), (w, 0.45, z)], 0.24, 0.055, "board", caps=(False, False), tone=1.1, key=f"thwart{k}", up=(0, 1, 0))
        else:
            b.poly([(-w, 0.46, z + 0.12), (w, 0.46, z + 0.12), (w, 0.46, z - 0.12), (-w, 0.46, z - 0.12)], "board", None, 1.1)
    if b.lod == 0:
        # Oars shipped along the thwarts.
        for s, x in ((-1, -0.16), (1, 0.2)):
            stick(b, [(x, 0.52, 1.5), (x + 0.05 * s, 0.54, -0.9)], 0.055, slot="post", n=3, caps=(True, False), key=f"oar{s}", tone=1.15)
            stick(b, [(x + 0.05 * s, 0.54, -0.86), (x + 0.07 * s, 0.56, -1.6)], 0.16, 0.05, "post", key=f"blade{s}", tone=1.15)


@part("pier-bay", "prop", (BAY, 1.0, BAY), (180, 44, 8), pose="top",
      solids=[solid((0, -0.15, 0), (HALF, 0.15, 1.2), "floor")])
def pier_bay(b):
    """A landing stage of planks laid across two beams: the deck is y = 0 and bays chain in x.

    A pair of piles stands at the left joint; the last bay needs a pair from a copy or a bank.
    """
    piles = [(-HALF + 0.14, 1.06), (-HALF + 0.14, -1.06)]
    if b.lod == 2:
        b.poly([(-HALF, 0, 1.24), (HALF, 0, 1.24), (HALF, 0, -1.24), (-HALF, 0, -1.24)], "board", lambda p: (p[2] + 1.2, p[0] + 1.2), 1.0)
        for f in (1, -1):
            plate(b, [(-HALF * f, -0.3, 1.18 * f), (HALF * f, -0.3, 1.18 * f), (HALF * f, 0, 1.18 * f), (-HALF * f, 0, 1.24 * f)], "post", f"b{f}", 0.8)
            q = 0.13 * f
            plate(b, [(piles[0][0] - q, -2.5, 1.2 * f), (piles[0][0] + q, -2.5, 1.2 * f), (piles[0][0] + q, 0.72, 1.2 * f), (piles[0][0] - q, 0.72, 1.2 * f)], "post", f"pile{f}")
        return
    count = b.pick(9, 3, 1)
    w = [b.rng(f"w{k}").uniform(0.85, 1.15) for k in range(count)]
    xs = [-HALF]
    for q in w:
        xs.append(xs[-1] + q * BAY / sum(w))
    for k in range(count):
        r = b.rng(f"plank{k}")
        a, c = xs[k] + (0.012 if k and b.lod == 0 else 0), xs[k + 1] - (0.012 if k < count - 1 and b.lod == 0 else 0)
        e0, e1 = (1.2 + r.uniform(-0.05, 0.06) for _ in range(2)) if b.lod == 0 else (1.2, 1.2)
        y = r.uniform(-0.012, 0.0) if b.lod == 0 and 0 < k < count - 1 else 0
        if b.lod:
            b.poly([(a, 0, e0), (c, 0, e0), (c, 0, -e1), (a, 0, -e1)], "board", lambda p, a=a: (p[2] + 1.2, p[0] - a), r.uniform(0.92, 1.08))
        else:
            stick(b, [((a + c) / 2, y - 0.035, e0), ((a + c) / 2, y - 0.035, -e1)], c - a, 0.07, "board", tone=r.uniform(0.85, 1.12), key=f"p{k}")
    for z in (-0.8, 0.8):
        if b.lod == 0:
            stick(b, [(-HALF, -0.19, z), (HALF, -0.19, z)], 0.18, 0.24, "post", key=f"beam{z}", tone=0.85)
        else:
            f = 1 if z > 0 else -1
            b.poly([(-HALF * f, -0.31, 1.15 * f), (HALF * f, -0.31, 1.15 * f), (HALF * f, 0, 1.2 * f), (-HALF * f, 0, 1.2 * f)], "post", lambda p: (p[0] + 1.2, 0.02 + 0.5 * (p[1] + 0.31)), 0.8)
    for k, (x, z) in enumerate(piles):
        r = b.rng(f"pile{k}")
        top = 0.72 if k == 0 else 0.6
        dx, dz = r.uniform(-0.04, 0.04), r.uniform(0.0, 0.06) * (1 if z > 0 else -1)
        n = b.pick(6, 4, 3)
        path = [(x + dx, -2.5, z + dz * 2), (x, -0.2, z), (x, top, z)] if b.lod == 0 else [(x + dx, -2.5, z + dz * 2), (x, top, z)]
        stick(b, path, 0.26, slot="post", n=n, taper=0.92, caps=(False, True), key=f"pile{k}", tone=lambda px, y, pz: 0.7 if y < -0.4 else 1.0, crease=70)
        if b.lod == 0:
            # A turn of rope for the next boat.
            b.grid([circle(0.15, 0.18, 6, 0.3, (x, z)), circle(0.175, 0.25, 6, 0.3, (x, z)), circle(0.15, 0.33, 6, 0.3, (x, z))], "canvas", None, 0.9, 70, True)
    if b.lod == 0:
        stick(b, [(piles[0][0], -0.42, 1.14), (piles[1][0], -0.42, -1.14)], 0.16, 0.18, "post", key="cross", tone=0.85)
