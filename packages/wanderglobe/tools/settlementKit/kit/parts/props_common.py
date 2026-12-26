"""Shapes that the props and the defenses share (group C). Holds no parts of its own."""

import math

import numpy as np

from ..lib import block_on, mix, painted_block, section

STRAW = 0.32  # one painted course of straw (m)


def ngon(w, h, n, turn=0.0):
    """An n-sided section w wide and h high, counterclockwise."""
    return [(w / 2 * math.cos(turn + 2 * math.pi * k / n), h / 2 * math.sin(turn + 2 * math.pi * k / n)) for k in range(n)]


def stick(b, path, w, h=None, slot="post", n=4, taper=1.0, caps=(True, True), tone=1.0, crease=None, key=None, up=None, turn=0.0):
    """A plain timber along a path of points: n = 4 is square and w by h, more sides are round.

    Cheaper than lib's chamfered `beam`: 8 triangles a stretch for a square one.
    """
    h = h or w
    ring = section(w, h, 0) if n == 4 else ngon(w, h, n, turn)
    d = np.abs(np.subtract(path[-1], path[0]))
    up = up or ((0, 0, 1) if d[1] > max(d[0], d[2]) else (0, 1, 0))
    prof = lambda t, i: [(x * mix(1, taper, t), y * mix(1, taper, t)) for x, y in ring]
    b.sweep(path, prof, slot, up, True, caps, tone, crease or (45 if n == 4 else 70), key=key)


def spike(b, path, w, tip, slot="post", n=5, taper=0.9, tone=1.0, key=None, cut=1.15, deep=None):
    """A stake along `path` (from its foot up) with a hewn point `tip` m long; the cut wood is pale."""
    key = key or f"spike{len(b.islands)}"
    r = b.rng(key)
    turn = math.pi / 4 if deep else r.uniform(0, 1.2)
    stick(b, path, w, deep or w, slot, n, taper, (False, False), tone, 55, key, (0, 0, 1), turn)
    top = b.islands[-1].verts
    ring = top[len(top) - (n + 1):-1]
    e = np.subtract(path[-1], path[-2])
    e = e / np.linalg.norm(e)
    m = np.linalg.inv(b._m)  # the ring is in the part's frame already; the point is added in ours
    local = [(m @ np.append(p, 1))[:3] for p in ring]
    c = np.mean(local, axis=0) + e * tip + np.array([r.uniform(-0.15, 0.15) * w, 0, r.uniform(-0.15, 0.15) * w])
    board = b.plank(key + "t", 0.5)
    b.poly(local, slot, lambda p: board(p[1] - path[-1][1] + 0.1, 0.5 + (p[0] - c[0]) / w * 0.8), tone * cut, 20, center=c)


def hewn(b, at, size, slot="stone", key=None, bevel=0.04, jitter=0.014, tone=1.0, taper=1.0, bottom=False, top=1.08):
    """A block by the middle of its foot: a worn stone, or a sawn timber end. 18 triangles, 10
    without a bevel."""
    key = key or f"hewn{len(b.islands)}"
    r = b.rng(key)
    x0, y0, z0 = at
    w, h, d = size
    if b.lod:
        jitter = 0
    j = [[(r.uniform(-jitter, jitter), r.uniform(-jitter, jitter) * 0.6, r.uniform(-jitter, jitter)) for _ in range(4)] for _ in range(2)]

    def ring(y, k, off, q):
        c = [(-1, 1), (1, 1), (1, -1), (-1, -1)]
        return [(x0 + sx * (w / 2 * k - off) + dx, y0 + y + (dy if y > 0 else 0), z0 + sz * (d / 2 * k - off) + dz) for (sx, sz), (dx, dy, dz) in zip(c, j[q])]

    rows = [ring(0, 1, 0, 0), ring(h - bevel, taper, 0, 1)] + ([ring(h, taper, bevel, 1)] if bevel else [])
    t = tone * r.uniform(0.93, 1.07)
    u0, u1, v0 = painted_block(r)
    if slot == "stone":
        uv = lambda i, k, p: (mix(u0, u1, k % 2), v0 + 0.03 + 0.24 * (p[1] - y0) / h)
        cap = lambda p: (mix(u0, u1, min(1, max(0, (p[0] - x0) / w + 0.5))), v0 + 0.03 + 0.24 * min(1, max(0, (p[2] - z0) / d + 0.5)))
    else:
        board = b.plank(key, max(w, d))
        uv = lambda i, k, p: board((k % 2) * max(w, d), (p[1] - y0) / h)
        cap = lambda p: board(p[0] - x0 + w / 2, (p[2] - z0) / d + 0.5) if w >= d else board(p[2] - z0 + d / 2, (p[0] - x0) / w + 0.5)
    b.grid(rows, slot, uv, t, 48, True)
    b.poly(rows[-1], slot, cap, t * top, 48)
    if bottom:
        b.poly(rows[0][::-1], slot, cap, t * 0.8)


def plate(b, pts, slot, key=None, tone=1.0, crease=40):
    """A flat face of timber on one painted board, whatever its size: for the lower LODs."""
    p = [np.asarray(q, float) for q in pts]
    e0, e1 = p[1] - p[0], p[-1] - p[0]
    e1 = e1 - e0 * float(e1 @ e0) / float(e0 @ e0)
    if np.linalg.norm(e0) < np.linalg.norm(e1):
        e0, e1 = e1, e0
    l0, l1 = np.linalg.norm(e0), np.linalg.norm(e1)
    board = b.plank(key or f"plate{len(b.islands)}", l0)
    b.poly(p, slot, lambda q: board(float((q - p[0]) @ e0) / l0, float((q - p[0]) @ e1) / (l1 * l1)), tone, crease)


def carton(b, at, size, slot, tone=1.0, drop=(), key="carton"):
    """A plain box by its center whose faces are single boards: for the lower LODs."""
    x, y, z = (s / 2 for s in size)
    o = np.asarray(at, float)
    faces = {
        "+z": [(-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)], "-z": [(x, -y, -z), (-x, -y, -z), (-x, y, -z), (x, y, -z)],
        "+x": [(x, -y, z), (x, -y, -z), (x, y, -z), (x, y, z)], "-x": [(-x, -y, -z), (-x, -y, z), (-x, y, z), (-x, y, -z)],
        "+y": [(-x, y, z), (x, y, z), (x, y, -z), (-x, y, -z)], "-y": [(-x, -y, -z), (x, -y, -z), (x, -y, z), (-x, -y, z)],
    }
    for name, f in faces.items():
        if name not in drop:
            plate(b, [o + np.array(p) for p in f], slot, key + name, tone * (1.08 if name == "+y" else 1.0))


def staves(b, rings, slot="board", key="stave", spread=0.1, crease=60.0, tone=1.0, flip=False):
    """Rings of points, foot first, as a drum of upright boards: each side is one painted board."""
    P = np.asarray(rings, float)
    R, C = P.shape[:2]
    r = b.rng(key)
    lens = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P[:, 0], axis=0), axis=1))])
    verts, uvs, tris, groups, tones = [], [], [], [], []
    for j in range(C):
        board = b.plank(f"{key}{j}", lens[-1])
        t = tone * (1 + r.uniform(-spread, spread))
        o = len(verts)
        for i in range(R):
            for s in (0, 1):
                verts.append(P[i, (j + s) % C])
                uvs.append(board(lens[i], s))
                tones.append(t(i) if callable(t) else t)
        for i in range(R - 1):
            a = o + 2 * i
            q = [(a, a + 1, a + 3), (a, a + 3, a + 2)]
            tris += [(x, z, y) for x, y, z in q] if flip else q
            groups += [len(groups) // 2] * 2
    b.add(verts, tris, uvs, slot, 1.0, crease, groups=groups)
    b.islands[-1].tones *= np.array(tones)[:, None]


def circle(r, y, n, turn=0.0, center=(0, 0), squash=1.0):
    """n points round the y axis, running counterclockwise from above: faces built up from it look out."""
    return [(center[0] + r * math.sin(turn + 2 * math.pi * k / n), y, center[1] + r * squash * math.cos(turn + 2 * math.pi * k / n)) for k in range(n)]


def barrel(b, n, r=0.33, h=0.9, key="barrel", hoops=True, lid=True, rows=3, rim=True):
    """A standing cask on the origin, with a sunk lid."""
    fat = lambda t: r * (0.8 + 0.2 * math.sin(math.pi * mix(0.06, 0.94, t)))
    ts = [i / rows for i in range(rows + 1)]
    staves(b, [circle(fat(t), t * h, n) for t in ts], "board", key, 0.13)
    if lid:
        if b.lod == 0 and rim:
            board = b.plank(key + "lid", 2 * r)
            rim, deep = fat(1), h - 0.06
            b.grid([circle(rim, h, n), circle(rim - 0.055, h, n)], "board", lambda i, j, p: board(0.1 * j, i), 1.15, 40, True)
            b.grid([circle(rim - 0.055, h, n), circle(rim - 0.055, deep, n)], "board", lambda i, j, p: board(0.1 * j, i), 0.7, 40, True)
            b.poly(circle(rim - 0.055, deep, n), "board", lambda p: (p[0] + 0.5, p[2] + 0.5), 0.95)
        else:
            b.poly(circle(fat(1), h, n), "board", lambda p: (p[0] + 0.5, p[2] + 0.5), 0.95)
    if hoops:
        for t in (0.2, 0.8):
            e = 0.055 / h
            b.grid([circle(fat(t - e) + 0.004, (t - e) * h, n), circle(fat(t) + 0.02, t * h, n), circle(fat(t + e) + 0.004, (t + e) * h, n)]
                   if b.lod == 0 else [circle(fat(t - e) + 0.03, (t - e) * h, n), circle(fat(t + e) - 0.01, (t + e) * h, n)], "iron", None, 1.0, 70, True)


def cushion(b, rows, slot, thick=0.05, uv=None, tone=1.0, crease=70.0, back=None):
    """A sheet seen from both sides: two skins that meet at the hem and stand `thick` apart between.

    `rows` as for grid, seen from the front.
    """
    P = np.asarray(rows, float)
    R, C = P.shape[:2]
    n = np.zeros_like(P)
    for i in range(R):
        for j in range(C):
            du = P[i, min(C - 1, j + 1)] - P[i, max(0, j - 1)]
            dv = P[min(R - 1, i + 1), j] - P[max(0, i - 1), j]
            q = np.cross(du, dv)
            n[i, j] = q / max(np.linalg.norm(q), 1e-9)
    edge = np.ones((R, C))
    edge[[0, -1], :] = 0
    edge[:, [0, -1]] = 0
    off = n * (edge * thick / 2)[:, :, None]
    b.grid(P + off, slot, uv, tone, crease)
    b.grid(P - off, slot, uv, back or tone, crease, flip=True)


def saddle(b, x0, x1, half, rise, thick, slot, y=0.0, nx=4, sag=0.0, cast=0.25, tone=1.0, ends=True, soffit=True, horn=0.0, inner=None, eave_round=True, key="saddle"):
    """A small saddle roof over the line z = 0: `y` is the wall plate, `half` the reach of its eaves.

    The slopes ease outward near the eaves (`cast`), the ridge sags by `sag` and may rise again at
    its ends (`horn`). Drawn as one skin round a thick section, closed at both ends.
    """
    zs = [1.0, 0.62, 0.0] if b.lod < 2 else [1.0, 0.0]
    high = lambda s: rise * (1 - s) ** (1 + cast)  # s: 1 at the eave, 0 at the ridge
    out = [(s * half, high(s) + thick * (0.55 if s == 1 else 1.0)) for s in zs]
    low = [(s * half * 0.985, high(s) * 0.97 - (0.0 if s else thick * 0.3)) for s in zs]
    if b.lod == 0 and eave_round:
        out = [(half * 1.015, high(1) + thick * 0.35), (half * 0.95, high(1) + thick * 0.85)] + out[1:]
        low = [low[0]] + [(half * 0.8, low[0][1] + 0.6 * (low[1][1] - low[0][1]) * 0.5)] + low[1:]
    m = len(out)
    lens = [0.0]
    for p, q in zip(out, out[1:]):
        lens.append(lens[-1] + math.dist(p, q))
    xs = [mix(x0, x1, i / nx) for i in range(nx + 1)]
    L = x1 - x0

    def at(x, z, h, side, k):
        t = 2 * (x - x0) / L - 1
        lift = -sag * (1 - t * t) + horn * abs(t) ** 3
        w = b.noise(f"{key}{side}", x, k * 0.9, cell=0.7) * 0.03 * (b.lod == 0)
        s = 1 - z / half
        return (x + horn * 0.6 * t * max(0.0, s) * abs(t), y + h + lift * (0.35 + 0.65 * s) + w, side * z)

    outer = [[at(x, z, h, 1, k) for x in xs] for k, (z, h) in enumerate(out)] + [[at(x, z, h, -1, k) for x in xs] for k, (z, h) in reversed(list(enumerate(out[:-1])))]
    vs = lens + [lens[k] for k in range(m - 2, -1, -1)]
    b.grid(outer, slot, lambda i, j, p: (p[0] - x0, vs[i]), tone, 55)
    if not soffit:
        # A plain wedge: the gables and the underside are closed flat.
        n = len(outer)
        for j, f in ((0, True), (nx, False)):
            pts = [outer[k][j] for k in range(n)]
            b.poly(pts[::-1] if f else pts, slot, lambda p: (p[2] + 1.2, p[1] - y), 0.75, 30)
        b.poly([outer[0][nx], outer[0][0], outer[-1][0], outer[-1][nx]], slot, lambda p: (p[0] - x0, p[2] + 1.2), 0.55, 30)
        return outer
    inn = [[at(x, z, h, 1, k) for x in xs] for k, (z, h) in enumerate(low)] + [[at(x, z, h, -1, k) for x in xs] for k, (z, h) in reversed(list(enumerate(low[:-1])))]
    lip = lambda i, j, p: (p[0] - x0, 0.05 * i)
    b.grid([inn[0], outer[0]], slot, lip, tone * 0.8 if not callable(tone) else tone, 30)
    b.grid([outer[-1], inn[-1]], slot, lip, tone * 0.8 if not callable(tone) else tone, 30)
    if inn:
        b.grid(inn, inner or slot, lambda i, j, p: (p[0] - x0, vs[i]), 0.6, 55, flip=True)
    if ends:
        for j, f in ((0, True), (nx, False)):
            for a, c in ((0, m), (m - 1, 2 * m - 1)):
                o, i_ = [outer[k][j] for k in range(a, c)], [inn[k][j] for k in range(a, c)]
                b.grid([i_, o], slot, lambda i, k, p: (p[2] + 1.2, 0.1 + 0.25 * i), 1.08 if slot != "shingle" else 0.9, 40, flip=f)
    return outer


def stone_faces(b, width, courses, place, key="ashlar", height=0.055, inset=0.045, tone=1.0, spread=0.12, rough=0.012, uneven=0.025, skip=()):
    """Courses of big hewn stones on a face `width` m long that joins its copies on both sides.

    `courses` lists (y0, y1, joints), the joints rising in x. The stone that crosses the module's
    joint is drawn as two halves that agree, so no seam shows. `place(x, y, h)` puts a point h over
    the face into the frame. Each stone wears one painted block.
    """
    half = width / 2
    for c, (y0, y1, xs) in enumerate(courses):
        k = len(xs)
        r = b.rng(f"{key}{c}")
        tilt = [r.uniform(-uneven, uneven) for _ in xs]
        for s in range(k):
            r = b.rng(f"{key}{c}.{s}")
            a, z = xs[s], xs[(s + 1) % k] + (width if s == k - 1 else 0)
            ta, tz = tilt[s], tilt[(s + 1) % k]
            lift = height * r.uniform(0.8, 1.35)
            hs = [lift + r.uniform(-rough, rough) for _ in range(4)]
            j = [inset * r.uniform(0.75, 1.3) for _ in range(4)]
            t = tone * (1 + r.uniform(-spread, spread))
            warm = r.uniform(-0.03, 0.03)
            u0, u1, v0 = painted_block(r)
            if (c, s) in skip:
                continue
            # Outline and front, counterclockwise from the lower left.
            outer = [(a - ta, y0), (z - tz, y0), (z + tz, y1), (a + ta, y1)]
            inner = [(a - ta + j[0], y0 + j[0], hs[0]), (z - tz - j[1], y0 + j[1], hs[1]), (z + tz - j[2], y1 - j[2], hs[2]), (a + ta + j[3], y1 - j[3], hs[3])]
            pieces = [(outer, inner, 0.0, False, False)]
            if s == k - 1:
                f = (half - a) / (z - a)
                cut = lambda p, q: tuple(mix(u, v, min(0.97, max(0.03, (half - p[0]) / (q[0] - p[0])))) for u, v in zip(p, q))
                fix = lambda p: (half, *p[1:])
                o0, o1, i0, i1 = (fix(cut(*q)) for q in ((outer[0], outer[1]), (outer[3], outer[2]), (inner[0], inner[1]), (inner[3], inner[2])))
                pieces = [([outer[0], o0, o1, outer[3]], [inner[0], i0, i1, inner[3]], 0.0, False, True),
                          ([o0, outer[1], outer[2], o1], [i0, inner[1], inner[2], i1], -width, True, False)]
            for out, inn, dx, open0, open1 in pieces:
                fit = lambda x, y: (mix(u0, u1, min(1, max(0, (x - a) / (z - a)))), v0 + 0.03 + 0.24 * (y - y0) / (y1 - y0))
                verts = [place(x + dx, y, h) for x, y, h in inn] + [place(x + dx, y, 0.0) for x, y in out]
                uvs = [fit(x, y) for x, y, _ in inn] + [fit(x, y) for x, y in out]
                tris, groups = [(0, 1, 2), (0, 2, 3)], [0, 0]
                for q in range(4):
                    if (q == 1 and open1) or (q == 3 and open0):
                        continue
                    n = (q + 1) % 4
                    tris += [(4 + q, 4 + n, n), (4 + q, n, q)]
                    groups += [q + 1, q + 1]
                b.add(verts, tris, uvs, "stone", 1.0, 62, groups=groups)
                col = np.array([t * (1 + warm), t, t * (1 - warm)])
                b.islands[-1].tones[:4] = col * 1.04
                b.islands[-1].tones[4:] = col * 0.84


def leaning(b, key, k=0.02):
    """A small turn (rad) a hand would leave."""
    return b.rng("lean" + key).uniform(-k, k)


def lump(b, at, size, slot, key, n=6, rows=2, tone=1.0, flat=0.35, rough=0.08):
    """A round, heavy thing that sits on `at`: a loaf, an apple, a full sack. n * (2 * rows - 1) + n
    triangles; its foot is open."""
    r = b.rng(key)
    x, y, z = at
    w, h, d = size
    turn = r.uniform(0, 1)
    wob = [r.uniform(1 - rough, 1 + rough) for _ in range(n)]
    ang = [turn + 2 * math.pi * k / n for k in range(n)]
    prof = {1: [(1.0, 0.25)], 2: [(0.86, 0.0), (1.0, flat)], 3: [(0.84, 0.0), (1.0, flat), (0.72, 0.8)]}[rows]
    rings = [[(x + w / 2 * q * k * math.sin(a), y + h * t, z + d / 2 * q * k * math.cos(a)) for a, k in zip(ang, wob)] for q, t in prof]
    t = tone * r.uniform(0.9, 1.1)
    uv = lambda i, j, p: (0.3 + p[0], 0.3 + p[1])
    if rows > 1:
        b.grid(rings, slot, uv, t, 100, True)
    peak = (x + r.uniform(-0.08, 0.08) * w, y + h, z + r.uniform(-0.08, 0.08) * d)
    top = rings[-1]
    # Fan and body are one island, so that they shade as one round thing.
    if rows > 1:
        isl = b.islands.pop()
    verts = [p for ring in rings for p in ring] + [peak]
    m = len(rings)
    tris = []
    for i in range(m - 1):
        for j in range(n):
            a, c = i * n + j, i * n + (j + 1) % n
            tris += [(a, c, c + n), (a, c + n, a + n)]
    tris += [((m - 1) * n + j, (m - 1) * n + (j + 1) % n, m * n) for j in range(n)]
    b.add(verts, tris, [(0.3 + p[0], 0.3 + p[1]) for p in verts], slot, lambda px, py, pz: t * (0.86 + 0.2 * min(1, max(0, (py - y) / h))), 110)


def sack(b, at, size, key, slot="canvas", lean=(0.0, 0.0), n=7, tone=1.0):
    """A tied sack: a fat body, a neck and an ear of cloth."""
    r = b.rng(key)
    w, h, d = size
    prof = [(0.78, 0.0), (1.0, 0.25), (0.93, 0.6), (0.36, 0.84), (0.5, 1.0)] if b.lod == 0 else [(0.9, 0.0), (0.95, 0.5), (0.3, 0.95)]
    wob = [r.uniform(0.9, 1.1) for _ in range(n)]
    rings = []
    for q, t in prof:
        rings.append([(at[0] + lean[0] * t * t + w / 2 * q * k * math.sin(a), at[1] + h * t, at[2] + lean[1] * t * t + d / 2 * q * k * math.cos(a))
                      for a, k in ((2 * math.pi * j / n, wob[j] if t < 0.7 else 1.0) for j in range(n))])
    t = tone * r.uniform(0.92, 1.08)
    b.grid(rings, slot, None, lambda x, y, z: t * (0.7 if abs(y - at[1] - 0.84 * h) < 0.03 else 0.95), 80, True)
    b.poly(rings[-1], slot, None, t * 0.75, 30)


def wheel(b, r, width, n, spokes, key="wheel"):
    """A cart's wheel round the z axis: a thick felloe, square spokes and a hub proud on both sides."""
    if b.lod == 2:
        ring = [(r * math.cos(a), r * math.sin(a)) for a in (2 * math.pi * k / 6 for k in range(n))]
        b.poly([(x, y, width / 2) for x, y in ring], "board", lambda p: (p[0] + 1, p[1] + 1), 0.85)
        b.poly([(x, y, -width / 2) for x, y in ring[::-1]], "board", lambda p: (p[0] + 1, p[1] + 1), 0.85)
        return
    d = 0.1 * r / 0.5
    sec = [(r, -width / 2), (r, width / 2), (r - d, width / 2), (r - d, -width / 2), (r, -width / 2)]
    if b.lod == 1:
        sec = [(r - d, -width / 2), (r, -width / 2), (r, width / 2), (r - d, width / 2)]
    rows = [[(q * math.cos(2 * math.pi * k / n), q * math.sin(2 * math.pi * k / n), z) for k in range(n)] for q, z in sec]
    board = b.plank(key, 1.0)
    b.grid(rows, "board", lambda i, j, p: board((j % 2) * 0.35, i / (len(sec) - 1)), 1.0, 40, True)
    for k in range(spokes):
        a = 2 * math.pi * (k + 0.3) / spokes
        c, s = math.cos(a), math.sin(a)
        path = [(0.05 * c, 0.05 * s, 0), ((r - d * 0.6) * c, (r - d * 0.6) * s, 0)]
        if b.lod == 0:
            stick(b, path, 0.06, 0.06, "post", caps=(False, False), key=f"{key}s{k}", up=(0, 0, 1), tone=1.0)
        else:
            q = 0.035
            for f in (1, -1):
                pts = [(path[0][0] + q * s * f, path[0][1] - q * c * f, 0.0), (path[1][0] + q * s * f, path[1][1] - q * c * f, 0.0),
                       (path[1][0] - q * s * f, path[1][1] + q * c * f, 0.0), (path[0][0] - q * s * f, path[0][1] + q * c * f, 0.0)]
                b.poly(pts, "post", lambda p: (p[0] + 1, 0.1), 0.9)
    if b.lod == 1:
        return
    m = 6
    hub = [(0.075, -width * 1.1), (0.095, 0.0), (0.075, width * 1.1)]
    rings = [[(q * math.cos(2 * math.pi * k / m), q * math.sin(2 * math.pi * k / m), z) for k in range(m)] for q, z in hub]
    b.grid(rings, "post", None, 0.9, 70, True)
    b.poly(rings[-1], "iron", None, 1.0)
    b.poly(rings[0][::-1], "iron", None, 1.0)


def facets(b, rings, slot, tone=1.0, crease=40.0, v0=0.0, flip=False, skip=()):
    """Rings of points, foot first, as flat or tapering sides that each wear their own texture:
    u from the side's middle, v up the side in meters. `skip` leaves out (row, side)."""
    P = np.asarray(rings, float)
    R, C = P.shape[:2]
    verts, uvs, tris, groups = [], [], [], []
    for j in range(C):
        a, c = P[:, j], P[:, (j + 1) % C]
        mid = (a + c) / 2
        vs = v0 + np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(mid, axis=0), axis=1))])
        o = len(verts)
        for i in range(R):
            w = float(np.linalg.norm(c[i] - a[i])) / 2
            verts += [a[i], c[i]]
            uvs += [(1.2 - w, vs[i]), (1.2 + w, vs[i])]
        for i in range(R - 1):
            if (i, j) in skip:
                continue
            q = o + 2 * i
            t = [(q, q + 1, q + 3), (q, q + 3, q + 2)]
            tris += [(x, z, y) for x, y, z in t] if flip else t
            groups += [len(groups) // 2] * 2
    b.add(verts, tris, uvs, slot, tone, crease, groups=groups)


def cut_corners(hx, hz, c, y, center=(0.0, 0.0)):
    """A rectangle with its corners cut, as 8 points: the sides begin with the front one (+z)."""
    x0, z0 = center
    return [(x0 + x, y, z0 + z) for x, z in ((-hx + c, hz), (hx - c, hz), (hx, hz - c), (hx, -hz + c), (hx - c, -hz), (-hx + c, -hz), (-hx, -hz + c), (-hx, hz - c))]


def proud_stones(b, spots, place, skin, key="proud", height=0.05, tone=1.0):
    """Stones that stand out of a painted wall. `spots` are points (x, y) of the face and
    `skin(x, y)` gives the texture's (u, v) there and the way u runs (1 or -1), so that each stone
    lies on the painted one under it."""
    done = set()
    for x, y in spots:
        u, v, way = skin(x, y)
        u0, u1, v0, v1 = block_on(u, v)
        if (u0, v0) in done:
            continue
        done.add((u0, v0))
        a, c = sorted((x + way * (u0 - u), x + way * (u1 - u)))
        lo, hi = y + v0 - v, y + v1 - v
        b.stones([[(a, lo), (c, lo), (c, hi), (a, hi)]], place, height=height, inset=0.04, joint=-0.03, key=f"{key}{x}.{y}", whole=True, tone=tone)


def shingled(b, ring_at, n, thick=0.1, slot="shingle", tone=1.0, skip=()):
    """Courses of long shakes up a roof: `ring_at(s)` gives a ring of points at s = 0 (eave) to 1."""
    lift = lambda ring, h: [(x, y + h, z) for x, y, z in ring]
    rows = [lift(ring_at(0.0), 0.0)]
    for k in range(n):
        rows += [lift(ring_at(k / n), thick * (1.2 if k == 0 else 1.0)), lift(ring_at((k + 1) / n), 0.02)]
    facets(b, rows, slot, tone, 35, skip=skip)
