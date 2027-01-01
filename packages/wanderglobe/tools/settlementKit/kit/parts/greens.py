"""What the villages of the greens have and no other of the north (P-087, group C): open pavilions
under thatch, slender towers with pointed caps, plain standing stones, pale lamps on living wood,
carved posts, ivy, wattle walls, and the turf bank with its hedge and timber gate.

Every ornament here is one drawn by this file alone: a single band that winds up round a shaft. No
knot, no letter and no figure; the stones are bare."""

import math

import numpy as np

from ..lib import Builder, basket_arch, lerp_table, mix, painted_block, part, smooth, solid, span
from .attach_trade import ridge_lantern
from .props_common import circle, hewn, lump, staves, stick

TAU = 2 * math.pi


def fitted(fn):
    """A round thing of fewer sides is a little smaller: a lower LOD is drawn out to LOD 0's
    bounds, so that nothing shrinks as it goes far."""

    def wrap(b):
        fn(b)
        if b.lod == 0:
            return
        whole = Builder(b.id, 0, b.size)
        fn(whole)
        box = lambda q: (np.min([i.verts.min(axis=0) for i in q.islands], axis=0), np.max([i.verts.max(axis=0) for i in q.islands], axis=0))
        (lo, hi), (a, c) = box(whole), box(b)
        for i in b.islands:
            i.verts = lo + (i.verts - a) * (hi - lo) / np.maximum(c - a, 1e-6)

    wrap.__name__, wrap.__doc__, wrap.__module__ = fn.__name__, fn.__doc__, fn.__module__
    return wrap


# ---- Pointed roofs -------------------------------------------------------------------------------


def oval(r, y, n, long=0.0):
    """n points (n + 2 for a long one) round a circle, or round two half circles `long` m apart."""
    if not long:
        return circle(r, y, n)
    half = lambda a0, s: [(r * math.sin(a0 + math.pi * k / (n // 2)) + s * long / 2, y, r * math.cos(a0 + math.pi * k / (n // 2))) for k in range(n // 2 + 1)]
    return half(0.0, 1) + half(math.pi, -1)


def bell(eave, foot, top, ease=1.32, tip=0.07):
    """Radius and height of a roof that sweeps up from flat eaves to a steep point, t from 0 to 1."""
    return lambda t: (mix(eave, tip, t), foot + (top - foot) * t ** ease)


def pointed(b, eave, foot, top, slot, n, courses, long=0.0, thick=0.3, lip=0.07, ease=1.32, inside=0.62, stop=1.0):
    """A pointed roof in courses, each lip over the one below, with its edge and its underside."""
    at = bell(eave, foot, top, ease)
    rows, tones, vs = [], [], []

    def row(r, y, tone, v, wob=0.0):
        pts = []
        for x, yy, z in oval(r, y, n, long):
            k = b.noise("edge", x, z, y, cell=0.7) * wob if b.lod == 0 else 0.0
            pts.append((x * (1 + 0.012 * k), yy + 0.035 * k, z * (1 + 0.012 * k)))
        rows.append(pts)
        tones.append(tone)
        vs.append(v)

    r0, y0 = at(0)
    if b.lod < 2:
        row(r0 - thick * 0.7, y0 + 0.02, 0.6, -0.5)
        row(r0 - 0.02, y0 - 0.02, 0.85, -0.12, 1)
        row(r0 + 0.02, y0 + thick * 0.55, 1.08, 0.0, 1)
    else:
        row(r0, y0, 0.9, 0.0)
    v = 0.0
    for k in range(courses):
        (r, y), (q, z) = at(stop * k / courses), at(stop * (k + 1) / courses)
        run = math.hypot(r - q, z - y)
        if b.lod == 0:
            if k:
                row(r + 0.03, y + thick - 0.01, 0.8, v, 1)
            row(r + 0.02, y + thick + lip, 1.1, v + 0.06, 1)
        elif k == 0 or b.lod == 1:
            row(r, y + thick, 1.0, v)
        row(q, z + thick, 0.95, v + run)
        v += run
    shade = {}
    for pts, t in zip(rows, tones):
        for p in pts:
            shade[tuple(round(c, 5) for c in p)] = t
    streak = lambda x, y, z: 1 + (0.09 * b.noise("streak", x, z, y * 0.3, cell=0.3) if b.lod == 0 else 0)
    girth = [0.0]
    for p, q in zip(rows[-1 if long else 0], rows[-1 if long else 0][1:]):
        girth.append(girth[-1] + math.dist(p, q))
    if not long:
        girth = [TAU * eave * j / n for j in range(n)]
    whole = girth[-1] + (TAU * eave / n if not long else 1.0)
    b.grid(rows, slot, lambda i, j, p: ((girth[j] if j < len(girth) else whole), vs[i]),
           lambda x, y, z: shade.get((round(x, 5), round(y, 5), round(z, 5)), 1.0) * streak(x, y, z), 62, True)
    if b.lod == 2:
        b.grid([oval(r0, y0, n, long), oval(0.05, y0 + 0.3 * (top - y0), n, long)], slot, None, 0.5, 60, True, flip=True)
        return
    # From below: the straw's back, dark toward the point.
    m = [at(t) for t in ((0.0, 0.45, 0.97) if b.lod == 0 else (0.0, 0.9))]
    b.grid([oval(max(0.03, r - thick * 0.7), y + 0.02, n, long) for r, y in m], slot, None, lambda x, y, z: inside * mix(1.0, 0.6, (y - foot) / (top - foot)), 60, True, flip=True)


def turned(b, prof, n, center=(0, 0, 0), tone=1.0, crease=60.0, key="turned", slot="post"):
    """A turned post: `lathe` with the grain up its length, on two painted boards."""
    tall = prof[-1][1] - prof[0][1]
    wood = b.plank(key, tall)
    rows = [[(center[0] + p[0], p[1] + center[1], center[2] + p[2]) for p in circle(r, y, n)] for r, y in prof]
    b.grid(rows, slot, lambda i, j, p: wood(p[1] - center[1] - prof[0][1], abs(2 * j / n - 1)), tone, crease, True)


def finial(b, y, tall=0.95, r=0.12):
    if b.lod == 2:
        turned(b, [(r, y - 0.2), (0.0, y + tall)], 3)
        return
    turned(b, [(r * 1.5, y - 0.25), (r * 0.7, y + 0.1 * tall), (r * 1.25, y + 0.32 * tall), (r * 0.5, y + 0.5 * tall), (0.0, y + tall)], b.pick(7, 4, 3))


def globe(b, at, r=0.17):
    """A lamp without a flame: a pale round light in a net of three ribs."""
    x, y, z = at
    n = b.pick(8, 5, 3)
    prof = [(r * 0.35, -r), (r * 0.9, -r * 0.5), (r, 0.05 * r), (r * 0.8, 0.6 * r), (r * 0.3, r)] if b.lod == 0 else [(0.0, -r), (r, 0), (0.0, r)]
    b.lathe(prof, n, "pane", at, 1.12, 80)
    if b.lod == 0:
        for k in range(3):
            a = TAU * k / 3 + 0.3
            b.sweep([(x + (q + 0.012) * math.sin(a), y + h, z + (q + 0.012) * math.cos(a)) for q, h in prof], [(-0.016, 0), (0.016, 0), (0.0, 0.026)], "iron", (math.cos(a), 0, -math.sin(a)), True, (False, False), key=f"net{k}")
        b.lathe([(r * 0.45, r * 0.85), (r * 0.2, r * 1.35), (0.0, r * 1.5)], 6, "iron", at)
        b.lathe([(0.0, -r * 1.5), (r * 0.5, -r * 0.9)], 6, "iron", at)


def hung(b, top, at, r=0.17):
    """The same on a cord from `top`."""
    if b.lod == 0:
        stick(b, [(at[0], at[1] + r * 1.3, at[2]), top], 0.05, slot="post", n=3, caps=(False, False), key="cord", tone=0.7)
    globe(b, at, r)


def winding(b, radius, y0, y1, turns, wide=0.17, deep=0.09, start=0.0, slot="post", key="band"):
    """The one ornament: a band that winds up round a shaft whose radius is `radius(y)`."""
    if b.lod == 2:
        return
    n = max(4, round(abs(turns) * b.pick(13, 12, 0)))
    # Over the flats of the coarser shaft, which would cut it into dashes.
    clear = b.pick(0.0, 0.1, 0)
    path = []
    for k in range(n + 1):
        t = k / n
        a, y = start + TAU * turns * t, mix(y0, y1, t)
        path.append((radius(y) + clear, y, a))
    rows = []
    for u, h in ((-wide / 2, -0.02), (-wide / 2 * 0.7, deep), (wide / 2 * 0.7, deep), (wide / 2, -0.02)):
        rows.append([((r + h) * math.sin(a), y + u, (r + h) * math.cos(a)) for r, y, a in path])
    board = b.plank(key, 4)
    b.grid(rows, slot, lambda i, j, p: board(4 * j / n, i / 3), 1.1, 42, flip=turns < 0)


# ---- The pavilions -------------------------------------------------------------------------------


def pavilion(b, r, high, eave, top, posts, long=0.0):
    n = b.pick(20, 12, 8)
    # A low round floor of flat stones, its edge worn.
    floor = 0.2
    k = b.pick(16, 10, 6)
    rim = lambda q, y: [(x * q, yy, z) if not long else (x, yy, z) for x, yy, z in oval(r + 0.45 - (1 - q), y, k, long)]
    b.grid([rim(1.03, -0.7), rim(1.0, floor - 0.05), rim(0.97, floor)] if b.lod == 0 else [rim(1.03, -0.7), rim(1.0, floor)], "stone", None, 0.95, 40, True)
    ring = rim(0.97 if b.lod == 0 else 1.0, floor)
    b.poly(ring, "stone", lambda p: (p[0] + 9, p[2] + 9), 1.04, 40, center=(0, floor, 0) if not long else None)
    # Turned posts that part into boughs under the plate.
    ang = [TAU * (j + 0.5) / posts for j in range(posts)]
    spots = [(r * math.sin(a) + (math.copysign(long / 2, math.sin(a)) if long else 0), r * math.cos(a)) for a in ang]
    if long:
        spots += [(0.0, r), (0.0, -r)] if long < 5 else [(-long / 6, r), (long / 6, r), (-long / 6, -r), (long / 6, -r)]
    prof = b.pick([(0.2, 0.0), (0.19, 0.22), (0.12, 0.42), (0.1, 1.35), (0.155, 1.6), (0.1, 1.76), (0.13, high)],
                  [(0.19, 0.0), (0.12, 0.45), (0.13, high)], [(0.16, 0.0), (0.14, high)])
    for j, (x, z) in enumerate(spots):
        t = 1 + 0.12 * (b.rng(f"post{j}").random() - 0.5)
        turned(b, [(q, floor + y * (high - floor) / high if y else floor - 0.02) for q, y in prof], b.pick(6, 4, 3), (x, 0, z), t, key=f"p{j}")
        if b.lod < 2:
            d = math.hypot(x, z) or 1
            tx, tz = (z / d, -x / d) if not long or abs(x) > long / 2 else (1.0, 0.0)
            for s in (-1, 1):
                stick(b, [(x, high * 0.68, z), (x + s * tx * 0.32, high * 0.86, z + s * tz * 0.32), (x + s * tx * 0.78, high - 0.02, z + s * tz * 0.78)][:: b.pick(1, 2, 2)],
                      0.12, slot="post", n=b.pick(4, 3, 3), taper=0.75, caps=(False, False), key=f"bough{j}{s}", tone=t)
    # The plate they carry.
    plate_ring = [(r + 0.1, high - 0.02), (r + 0.1, high + 0.2), (r - 0.1, high + 0.2), (r - 0.1, high - 0.02), (r + 0.1, high - 0.02)]
    if b.lod < 2:
        wood = b.plank("plate", 6)
        b.grid([oval(q, y, k, long) for q, y in plate_ring], "post", lambda i, j, p: wood((j % 8) * 0.7, i / 4), 0.95, 40, True)
    pointed(b, eave, high - 0.1, top, "thatch", n, b.pick(5, 3, 2), long)
    at = bell(eave, high - 0.1, top)
    # The cap: straw bound round the point.
    if b.lod < 2:
        t0 = 0.8
        q0, q1 = at(t0), at(1.0)
        b.grid([oval(q + dq, y + dy, b.pick(10, 6, 4), long) for q, dq, y, dy in
                ((q0[0], 0.05, q0[1], 0.26), (q0[0], 0.09, q0[1], 0.4), (mix(q0[0], q1[0], 0.6), 0.03, mix(q0[1], q1[1], 0.55), 0.42), (q1[0], 0.06, q1[1], 0.38), (0.02, 0, q1[1], 0.5))],
               "ridge", None, 1.0, 70, True)
    for s in ((-1, 1) if long else (0,)):
        with b.at((s * long / 2, 0, 0)):
            finial(b, top + 0.4)
            hung(b, (0, top - 0.6, 0), (0, high - 0.35, 0), 0.2)
    if b.lod == 0:
        m = 10
        for j in range(m):
            a = TAU * (j + 0.5) / m
            s = math.copysign(long / 2, math.sin(a)) if long else 0
            p0, p1 = at(0.12), at(0.86)
            stick(b, [(s + (p0[0] - 0.3) * math.sin(a), p0[1] - 0.06, (p0[0] - 0.3) * math.cos(a)), (s + 0.62 * at(0.5)[0] * 1.35 * math.sin(a), at(0.5)[1] - 0.12, 0.62 * at(0.5)[0] * 1.35 * math.cos(a)),
                      (s + p1[0] * 0.5 * math.sin(a), p1[1] - 0.2, p1[0] * 0.5 * math.cos(a))], 0.1, slot="post", n=3, caps=(False, False), key=f"rafter{j}", tone=0.75)
    # A bench round its back, between the posts.
    if b.lod < 2:
        a = [math.pi + q for q in span(-0.75, 0.75, b.pick(6, 3, 1))]
        path = lambda q, y: [(q * math.sin(c), y, q * math.cos(c)) for c in a]
        if long:
            path = lambda q, y: [(x, y, -q) for x in span(-long / 2, long / 2, b.pick(4, 1, 1))][::-1]
        wood = b.plank("bench", 4)
        b.grid([path(r - 0.62, 0.55), path(r - 0.62, 0.64), path(r - 0.18, 0.64)], "board", lambda i, j, p: wood(j * 0.6, i / 2), 1.1, 30, flip=True)
        b.grid([path(r - 0.55, floor), path(r - 0.55, 0.56)], "post", lambda i, j, p: wood(j * 0.6, i), 0.6, 30, flip=True)


def round_floor(r, long=0.0):
    """The floor as boxes a body steps up on."""
    q = r + 0.4
    return [solid((0, -0.2, 0), (long / 2 + q * math.cos(a), 0.4, q * math.sin(a)), "step") for a in (math.radians(22), math.radians(45), math.radians(68))]


def ring_solids(r, posts, long=0.0, extra=()):
    out = [solid((r * math.sin(a) + (math.copysign(long / 2, math.sin(a)) if long else 0), 1.2, r * math.cos(a)), (0.15, 1.2, 0.15)) for a in (TAU * (j + 0.5) / posts for j in range(posts))]
    return out + [solid((x, 1.2, z), (0.15, 1.2, 0.15)) for x, z in extra]


@part("pavilion-round", "prop", (6.8, 6.9, 6.8), (1900, 480, 110), ground=0.0, pose="ground", anchors={"lamp": (0, 2.05, 0)},
      solids=round_floor(2.35) + ring_solids(2.35, 7) + [solid((0, 0.35, -2.0), (1.15, 0.3, 0.28))])
@fitted
def pavilion_round(b):
    """A round roof on seven turned posts, open on every side: where people meet, teach and wait
    out the rain."""
    pavilion(b, 2.35, 2.4, 3.3, 6.0, 7)


@part("pavilion-long", "prop", (12.4, 7.6, 7.4), (2600, 700, 150), ground=0.0, pose="ground", anchors={"lamp": (-2.5, 2.4, 0), "lamp2": (2.5, 2.4, 0)},
      solids=round_floor(2.7, 5.0) + ring_solids(2.7, 8, 5.0, [(-0.833, 2.7), (0.833, 2.7), (-0.833, -2.7), (0.833, -2.7)]) + [solid((0, 0.35, -2.35), (2.4, 0.3, 0.28))])
@fitted
def pavilion_long(b):
    """The meeting hall of a village: the same roof drawn out over two hearths' length, and no
    wall under it."""
    pavilion(b, 2.7, 2.75, 3.7, 6.7, 8, 5.0)


# ---- The slender tower ---------------------------------------------------------------------------


def tower(b, foot, shaft, r0, r1, r2, cap, turns, windows=3, door=True):
    """A tower: stone to `foot`, daub to `shaft`, an open lookout, and a cap `cap` m high.

    r0, r1 and r2 are its radii at the ground, at the top of the stone and under the lookout."""
    n = b.pick(12, 8, 5)
    skin = lambda x, y, z: lerp_table([(0.0, 0.78), (1.2, 0.98), (foot, 1.02)], y)
    b.lathe(b.pick([(r0 + 0.12, -0.9), (r0, 0.0), (mix(r0, r1, 0.75), foot * 0.5), (r1, foot)], [(r0 + 0.1, -0.9), (r0, 0), (r1, foot)], [(r0, -0.9), (r1, foot)]), n, "stone", tone=skin, crease=70)
    radius = lambda y: lerp_table([(foot, r1 - 0.1), (mix(foot, shaft, 0.6), mix(r1 - 0.1, r2, 0.82)), (shaft, r2)], y)
    if b.lod == 0:
        b.lathe([(r1, foot), (r1 + 0.1, foot + 0.06), (r1 + 0.08, foot + 0.2), (r1 - 0.12, foot + 0.3)], n, "stone", tone=1.1, crease=35)
        r = b.rng("boulder")
        for k in range(7):
            a = TAU * (k + r.uniform(-0.25, 0.25)) / 7 + 0.45
            with b.at(ry=a):
                hewn(b, (0, -0.4, r0 - 0.08), (r.uniform(0.6, 0.95), r.uniform(0.75, 1.15), 0.42), "stone", f"b{k}", 0.09, 0.03)
    b.lathe([(radius(y), y) for y in (span(foot, shaft, 4) if b.lod == 0 else (foot, shaft))], n, "plaster", tone=lambda x, y, z: 1.0 + (0.05 * b.noise("daub", x, y, z, cell=0.9) if b.lod == 0 else 0), crease=75)
    winding(b, lambda y: radius(y), foot + 0.35, shaft - 0.15, turns)
    # The lookout: boards that lean out, a rail of the same, posts, and the light among them.
    r3, deck = r2 + 0.42, shaft + 0.75
    staves(b, [circle(r2, shaft - 0.05, n), circle(r3, deck, n)], "board", "lean", 0.08, 35, 0.85)
    staves(b, [circle(r3 + 0.05, deck - 0.05, n), circle(r3 + 0.05, deck + 0.75, n)], "board", "rail", 0.1, 35, 1.02)
    if b.lod < 2:
        b.grid([circle(r3 + 0.09, deck + 0.75, n), circle(r3 - 0.09, deck + 0.8, n)], "post", None, 1.1, 40, True)
        staves(b, [circle(r3 - 0.05, deck + 0.05, n), circle(r3 - 0.05, deck + 0.75, n)], "board", "inner", 0.08, 35, 0.75, flip=True)
    b.poly(circle(r3, deck + 0.05, n), "board", lambda p: (p[0] + 5, 0.1), 0.6)
    eaves = deck + 2.15
    posts = b.pick(6, 6, 3)
    for k in range(posts):
        a = TAU * (k + 0.5) / posts
        p = lambda q, y: (q * math.sin(a), y, q * math.cos(a))
        stick(b, [p(r3 - 0.06, deck + 0.6), p(r3 - 0.02, eaves + 0.15)], 0.17, slot="post", n=b.pick(4, 3, 3), caps=(False, False), key=f"post{k}")
        if b.lod == 0:
            for s in (-1, 1):
                c = a + s * TAU / 12 * 0.82
                stick(b, [p(r3 - 0.04, eaves - 0.72), ((r3 - 0.04) * math.sin(c), eaves + 0.02, (r3 - 0.04) * math.cos(c))], 0.1, slot="post", n=3, caps=(False, False), key=f"arch{k}{s}")
    pointed(b, r3 + 0.62, eaves - 0.15, eaves + cap, "shingle", b.pick(14, 9, 6), b.pick(8, 3, 2), thick=0.12, lip=0.05, ease=1.22, inside=0.5)
    finial(b, eaves + cap + 0.1, 1.5, 0.11)
    globe(b, (0, deck + 1.35, 0), 0.34)
    if b.lod == 2:
        return
    # Slits that follow the band up, and the door.
    for k in range(windows):
        t = (k + 0.5) / windows
        y = mix(foot + 0.7, shaft - 1.3, t)
        with b.at((0, 0, 0), ry=TAU * (0.13 + 0.38 * k)):
            z = radius(y + 0.4) * math.cos(math.pi / n) + 0.02
            arch = basket_arch(0.17, y + 0.62, y + 0.86, 4)
            pts = [(-0.17, y, z), (0.17, y, z)] + [(x, q, z) for x, q in arch[::-1]]
            b.poly(pts, "pane", lambda p: (p[0] + 0.5, p[1] - y), lambda px, py, pz: 0.7)
            if b.lod == 0:
                b.sweep([(-0.2, y - 0.04, z)] + [(x * 1.18, q + 0.03, z) for x, q in arch] + [(0.2, y - 0.04, z)], [(-0.05, -0.04), (0.05, -0.04), (0.05, 0.1), (-0.05, 0.1)], "post", (0, 0, 1), True, (False, False), key=f"frame{k}")
                hewn(b, (0, y - 0.16, z + 0.02), (0.56, 0.13, 0.22), "stone", f"sill{k}", 0.03, 0.01, 1.08)
    if door:
        z = r0 - 0.02
        arch = basket_arch(0.55, 1.65, 2.2, b.pick(8, 3, 2))
        b.poly([(-0.55, 0.0, z), (0.55, 0.0, z)] + [(x, y, z - 0.1 * (y > 1)) for x, y in arch[::-1]], "paint", None, 0.9)
        b.sweep([(-0.64, -0.1, z)] + [(x * 1.16, y + 0.07, z - 0.06) for x, y in arch] + [(0.64, -0.1, z)], [(-0.12, -0.25), (0.12, -0.25), (0.12, 0.16), (-0.12, 0.16)], "stone", (0, 0, 1), True, (False, False), 1.08, 35, key="jamb")


@part("spire-tower", "prop", (5.0, 21.5, 5.0), (1900, 520, 110), ground=0.0, pose="ground", anchors={"lamp": (0, 12.1, 0), "door": (0, 0, 1.95)},
      solids=[solid((0, 5.0, 0), (1.35, 6.0, 1.35)), solid((0, 1.0, 0), (1.75, 2.0, 0.9)), solid((0, 1.0, 0), (0.9, 2.0, 1.75))])
@fitted
def spire_tower(b):
    """One slender tower stands over the roofs and the trees of a village, a pale light in its
    head. Nobody remembers who asked for it."""
    tower(b, 3.4, 10.0, 1.95, 1.62, 1.22, 5.9, 1.9)


@part("bank-tower", "prop", (5.6, 13.0, 5.6), (1700, 460, 110), ground=0.0, pose="ground", anchors={"lamp": (0, 7.2, 0), "door": (0, 0, 2.2)},
      solids=[solid((0, 3.0, 0), (1.6, 4.0, 1.6)), solid((0, 1.0, 0), (2.05, 2.0, 1.1)), solid((0, 1.0, 0), (1.1, 2.0, 2.05))])
@fitted
def bank_tower(b):
    """The watch by the bank: the same tower, short and stout."""
    tower(b, 2.4, 5.1, 2.25, 1.9, 1.6, 3.9, 0.8, windows=1, door=False)


# ---- Stones, posts and lamps ---------------------------------------------------------------------


def menhir(b, w, h, d, lean, key="m"):
    """One rough stone set on end: broad at the shoulder, split by frost, dark with lichen below."""
    n = b.pick(7, 5, 4)
    ys = b.pick([-0.5, 0.0, 0.32 * h, 0.66 * h, 0.9 * h], [-0.5, 0.5 * h, 0.9 * h], [-0.5, 0.88 * h])
    r = b.rng(key)
    phase = r.uniform(0, 1)
    out = []
    for k, y in enumerate(ys):
        t = max(0.0, y / h)
        q = lerp_table([(0, 0.92), (0.35, 1.0), (0.7, 0.9), (0.9, 0.62), (1, 0.4)], t)
        row = []
        for j in range(n):
            a = TAU * (j + phase) / n
            f = q * (1 + 0.13 * b.noise(key, math.sin(a) * 2, y * 0.8, math.cos(a) * 2, cell=0.8))
            row.append((w / 2 * f * math.sin(a) + lean * t * h, y + 0.1 * h * math.sin(a + 1) * (t > 0.6), d / 2 * f * math.cos(a) + 0.3 * lean * t * h))
        out.append(row)
    top = (lean * h + 0.1 * w, h, 0.3 * lean * h)
    # Each lies on one painted stone, so that no painted joint crosses it.
    u0, u1, v0 = painted_block(r)
    uv = lambda i, j, p: (mix(u0, u1, abs(2 * j / n - 1)), v0 + 0.03 + 0.24 * (p[1] + 0.5) / (1.1 * h + 0.5))
    moss = lambda x, y, z: lerp_table([(0.0, 0.7), (0.4 * h, 0.95), (h, 1.08)], y)
    b.grid(out, "stone", uv, moss, 32, True)
    b.poly(out[-1], "stone", lambda p: (mix(u0, u1, min(1, abs(p[0]) / w + 0.2)), v0 + 0.15), 1.08, 32, center=top)


@part("stone-tall", "prop", (1.2, 2.9, 0.8), (70, 30, 14), ground=0.0, pose="ground", solids=[solid((0, 1.3, 0), (0.45, 1.3, 0.3))])
@fitted
def stone_tall(b):
    menhir(b, 1.05, 2.8, 0.62, 0.05)


@part("stone-broad", "prop", (1.6, 2.1, 0.8), (70, 30, 14), ground=0.0, pose="ground", solids=[solid((0, 0.95, 0), (0.6, 0.95, 0.3))])
@fitted
def stone_broad(b):
    menhir(b, 1.45, 2.0, 0.6, -0.06)


@part("stone-low", "prop", (1.3, 1.2, 0.8), (70, 30, 14), ground=0.0, pose="ground", solids=[solid((0, 0.5, 0), (0.5, 0.5, 0.3))])
@fitted
def stone_low(b):
    menhir(b, 1.15, 1.15, 0.66, 0.1)


@part("post-carved", "prop", (0.7, 3.6, 0.7), (330, 110, 14), ground=0.0, pose="ground", solids=[solid((0, 1.6, 0), (0.2, 1.6, 0.2))])
@fitted
def post_carved(b):
    """A trunk with one band cut round it from foot to head, and a bud for a crown."""
    prof = [(0.0, 0.27), (0.3, 0.24), (1.6, 0.19), (2.7, 0.2)]
    rad = lambda y: lerp_table(prof, y)
    turned(b, [(rad(max(0, y)), y) for y in b.pick((-0.5, 0.3, 1.0, 1.8, 2.7), (-0.5, 0.3, 2.7), (-0.4, 2.7))], b.pick(8, 5, 3), crease=70)
    turned(b, b.pick([(0.2, 2.7), (0.13, 2.8), (0.25, 3.0), (0.21, 3.25), (0.07, 3.5), (0.0, 3.6)], [(0.2, 2.7), (0.25, 3.0), (0.0, 3.6)], [(0.24, 2.7), (0.0, 3.6)]), b.pick(8, 4, 3), tone=1.12, key="bud")
    winding(b, rad, 0.35, 2.6, 2.4, 0.13, 0.05, slot="board")


@part("lamp-bough", "prop", (0.6, 3.0, 1.2), (300, 80, 16), ground=0.0, pose="ground", anchors={"lamp": (0, 2.12, 0.66)},
      solids=[solid((0, 1.1, 0), (0.12, 1.1, 0.12))])
@fitted
def lamp_bough(b):
    """A young tree bent while it grew, and a lamp hung from its end over the way."""
    path = [(0, -0.4, 0), (0.05, 0.7, 0.0), (-0.05, 1.5, -0.06), (0.02, 2.25, 0.02), (0.0, 2.72, 0.24), (0.0, 2.78, 0.5), (0.0, 2.58, 0.68)]
    path = b.pick(path, [path[k] for k in (0, 3, 4, 6)], [path[0], path[3], path[6]])
    stick(b, path, 0.2, slot="post", n=b.pick(6, 4, 3), taper=0.42, caps=(False, True), key="trunk", up=(1, 0, 0))
    if b.lod == 0:
        stick(b, [(-0.02, 1.7, -0.04), (0.18, 2.1, -0.2), (0.16, 2.5, -0.34)], 0.09, slot="post", n=4, taper=0.4, caps=(False, True), key="twig")
        for k, (x, y, z) in enumerate(((0.17, 2.5, -0.34), (0.2, 2.15, -0.2), (0.0, 2.78, 0.3))):
            lump(b, (x, y - 0.08, z), (0.3, 0.2, 0.26), "leaf", f"leaf{k}", 5, 1)
        r = b.rng("stones")
        for k in range(4):
            a = TAU * k / 4 + r.uniform(0, 0.8)
            lump(b, (0.2 * math.sin(a), -0.06, 0.2 * math.cos(a)), (0.3, 0.2, 0.24), "stone", f"s{k}", 5, 1)
    hung(b, (0, 2.58, 0.66), (0, 2.12, 0.66), 0.16)


@part("lamp-hung", "prop", (0.4, 1.4, 0.4), (150, 24, 12), anchors={"lamp": (0, -1.1, 0)}, solids=[])
@fitted
def lamp_hung(b):
    """The same lamp on its cord alone, for a bough of the green's tree: it hangs from y = 0."""
    if b.lod:  # The cord in every form: without it `fitted` would draw the lamp out to its length.
        stick(b, [(0, -1.0, 0), (0, 0, 0)], 0.05, slot="post", n=3, caps=(False, False), key="cord", tone=0.7)
    hung(b, (0, 0, 0), (0, -1.1, 0), 0.17)


# ---- On the houses -------------------------------------------------------------------------------


@part("lamp-bracket", "detail", (0.4, 0.75, 0.55), (190, 40, 10), anchors={"lamp": (0, 0.22, 0.34)}, solids=[])
def lamp_bracket(b):
    """The pale light by a door, on a crooked arm."""
    if b.lod < 2:
        b.box((0, 0.5, 0.035), (0.12, 0.36, 0.07), "post", 0.95, drop=("-z",))
        stick(b, [(0, 0.5, 0.04), (0, 0.64, 0.18), (0, 0.6, 0.38)], 0.08, slot="post", n=b.pick(4, 3, 3), taper=0.75, caps=(False, True), key="arm")
    globe(b, (0, 0.22, 0.34), 0.15)


part("lamp-ridge", "detail", (0.8, 1.4, 0.8), (150, 40, 14), pose="ridge", anchors={"lamp": (0, 0.68, 0)})(ridge_lantern)


@part("wall-wattle-bay", "shell", (2.4, 2.5, 0.22), (300, 24, 2), tile=True, solids=[solid((0, 1.25, -0.11), (1.2, 1.25, 0.11))])
def wall_wattle_bay(b):
    """Withies woven round stakes, daubed over from the knee up; the daub has come away along its
    lower edge."""
    half = 1.2
    if b.lod == 2:
        b.grid([[(-half, 0, 0.03), (half, 0, 0.03)], [(-half, 2.5, 0.03), (half, 2.5, 0.03)]], "plaster", None, 1.0)
        return
    xs = span(-half, half, b.pick(8, 2, 1))
    edge = lambda x: 0.74 + (0.13 * b.noise("edge", x, cell=0.5) * b.joint(x) if b.lod == 0 else 0)
    # Flat, since swells of a centimeter or two show as facets where the sun skims the wall; and
    # behind the face of a corner post, which is 4.5 cm out at its waist.
    lies = 0.02
    ys = b.pick((0, 0.12, 0.55, 1), (0, 1), (0, 1))
    b.grid([[(x, mix(edge(x), 2.5, t), lies + (0.012 if t == 0 else 0.022 if t == 0.12 else 0)) for x in xs] for t in ys], "plaster",
           lambda i, j, p: (p[0] + half, p[1]), lambda x, y, z: lerp_table([(0.7, 0.88), (1.1, 1.0), (2.5, 1.03)], y), 60)
    if b.lod == 1:
        b.grid([[(x, y, 0.02) for x in xs] for y in (0, 0.78)], "post", None, 0.95)
    else:
        rods = 6
        for k in range(rods):
            y, h = 0.01 + 0.135 * k, 0.15
            wood = b.plank(f"withy{k}", 2.4)
            # In front of one stake and behind the next.
            weave = lambda j: 0.005 if (j + k) % 2 else 0.06
            # Under the daub a rod lies back, or it would show through.
            under = lambda x, at, z: min(z, 0.0) if at > edge(x) - 0.03 else z
            b.grid([[(x, y + h * q + 0.012 * b.noise(f"rod{k}", x, cell=0.4) * b.joint(x), under(x, y + h * q, weave(j) - (0.0 if e else 0.05))) for j, x in enumerate(xs)] for q, e in ((0.0, 0), (0.5, 1), (1.0, 0))], "post",
                   lambda i, j, p: wood(p[0] + half, 0.2 + 0.3 * i), lambda x, y, z: (0.62 + 9.0 * max(0.0, z)) * mix(0.95, 1.2, b.rng(f"w{k}").random()), 75)
    # The post on its left joint and the beam along its head.
    b.rib([(-half, 0.0), (-half, 1.25), (-half, 2.5)][:: b.pick(1, 2, 2)], 0.2, 0.0, 0.07, "post", lower=True, upper=True)
    b.rib([(x, 2.42) for x in xs], 0.16, 0.0, 0.06, "post", key="head")


def round_end(b, stone):
    """A half round of wall that closes a house where a gable would stand, its foot of stone."""
    r, high, n = 3.6, 2.5, b.pick(18, 9, 5)
    ang = span(-math.pi / 2, math.pi / 2, n)

    def ring(prof, slot, tone=1.0, crease=60, uv=None, key=None, wob=0.0):
        rows = [[((q + (wob * b.noise(key, a * r, y, cell=0.8) if b.lod == 0 and key else 0)) * math.sin(a), y, (q + (wob * b.noise(key, a * r, y, cell=0.8) if b.lod == 0 and key else 0)) * math.cos(a)) for a in ang] for q, y in prof]
        b.grid(rows, slot, uv or (lambda i, j, p: (r * ang[j] + 6, prof[i][1])), tone, crease)

    if stone:
        shade = lambda x, y, z: lerp_table([(0.0, 0.82), (0.8, 1.0), (2.5, 1.03)], y)
        ring([(r + 0.1, 0.0), (r + 0.06, 0.6), (r + 0.03, high)] if b.lod == 0 else [(r + 0.08, 0.0), (r + 0.03, high)], "stone", shade, key="face", wob=0.03)
        if b.lod == 0:
            k = b.rng("blocks")
            for j in range(11):
                a = -1.4 + 2.8 * (j + k.uniform(0.1, 0.9)) / 11
                with b.at(ry=a):
                    hewn(b, (0, k.uniform(0.05, 1.9), r - 0.12), (k.uniform(0.4, 0.75), k.uniform(0.22, 0.36), 0.24), "stone", f"e{j}", 0.05, 0.02)
        return
    if b.lod == 2:
        ring([(r + 0.03, 0.0), (r + 0.03, high)], "plaster")
        return
    edge = lambda a: 0.74 + (0.13 * b.noise("edge", a * r, cell=0.5) if b.lod == 0 else 0)
    lift = lambda t: 0.012 if t == 0 else 0.022 if t == 0.12 else 0
    ys = b.pick((0, 0.12, 0.55, 1), (0, 1), (0, 1))
    # At both ends the daub goes in behind the corner post.
    out = lambda a, t: r + 0.06 + lift(t) - (0.08 if abs(a) > 1.5 else 0)
    b.grid([[(out(a, t) * math.sin(a), mix(edge(a), high, t), out(a, t) * math.cos(a)) for a in ang] for t in ys], "plaster",
           lambda i, j, p: (r * ang[j] + 6, p[1]), lambda x, y, z: lerp_table([(0.7, 0.88), (1.1, 1.0), (2.5, 1.03)], y), 60)
    if b.lod == 1:
        ring([(r + 0.02, 0.0), (r + 0.02, 0.78)], "post", 0.95)
        return
    # The withies want twice the flats, one bend to each stake.
    fine = span(-math.pi / 2, math.pi / 2, 2 * n)
    for k in range(6):
        y, h = 0.01 + 0.135 * k, 0.15
        wood = b.plank(f"withy{k}", 6)
        weave = lambda j: 0.005 if (j + k) % 2 else 0.06
        q = lambda j, e: r + weave(j) - (0.0 if e else 0.05)
        b.grid([[(q(j, e) * math.sin(a), y + h * v + 0.012 * b.noise(f"rod{k}", a * r, cell=0.4), q(j, e) * math.cos(a)) for j, a in enumerate(fine)] for v, e in ((0.0, 0), (0.5, 1), (1.0, 0))], "post",
               lambda i, j, p: wood(0.31 * j, 0.2 + 0.3 * i), mix(0.7, 1.0, b.rng(f"w{k}").random()), 75)
    # Posts that part the daub, and the plate under the straw.
    for k in range(6):
        a = -math.pi / 2 + 0.04 + (math.pi - 0.08) * k / 5
        with b.at(ry=a):
            stick(b, [(0, 0.0, r + 0.02), (0.03 * (-1) ** k, 1.25, r + 0.03), (0, high, r + 0.02)], 0.2, slot="post", n=4, caps=(False, False), key=f"stake{k}")
    ring([(r + 0.09, high - 0.2), (r + 0.1, high)], "post", 0.9, uv=lambda i, j, p, g=b.plank("plate", 6): g(0.62 * j, i))


@part("end-wattle", "shell", (7.6, 2.6, 3.9), (900, 80, 20), solids=[solid((0, 1.25, 0.8), (3.3, 1.25, 0.8)), solid((0, 1.25, 2.3), (2.4, 1.25, 0.7))])
@fitted
def end_wattle(b):
    round_end(b, False)


@part("end-stone", "shell", (7.6, 2.6, 3.9), (500, 60, 20), solids=[solid((0, 1.25, 0.8), (3.3, 1.25, 0.8)), solid((0, 1.25, 2.3), (2.4, 1.25, 0.7))])
@fitted
def end_stone(b):
    round_end(b, True)


@part("ivy-wall", "detail", (2.2, 2.6, 0.3), (230, 60, 10), solids=[])
@fitted
def ivy_wall(b):
    """Ivy up a wall: one stem that parts twice, thick with leaves toward its ends."""
    if b.lod == 2:
        for pts in ([(-0.6, 1.3), (0.0, 0.0), (0.5, 0.9), (1.0, 2.0), (0.4, 1.8), (-0.2, 2.6)], [(-1.0, 1.2), (-0.4, 1.0), (-0.2, 1.6), (-0.9, 1.7)]):
            b.poly([(x, y, 0.12) for x, y in pts], "leaf", center=(0.1, 1.4, 0.2) if len(pts) > 4 else None)
        return
    arms = [[(0.1, 0.0), (0.02, 0.6), (-0.12, 1.15), (-0.3, 1.7), (-0.42, 2.25)], [(-0.05, 0.9), (0.3, 1.3), (0.62, 1.55), (0.85, 2.0)], [(-0.2, 1.4), (-0.6, 1.55), (-0.85, 1.35)]]
    k = 0
    for q, arm in enumerate(arms):
        if b.lod == 0:
            stick(b, [(x, y, 0.05) for x, y in arm], 0.07, slot="post", n=3, taper=0.5, caps=(False, False), key=f"stem{q}", up=(0, 0, 1))
        for x, y in arm[(1 if q == 0 else 0):]:
            for s in range(b.pick(2, 1, 0)):
                r = b.rng(f"tuft{k}")
                k += 1
                w = r.uniform(0.34, 0.6) * (1 if b.lod == 0 else 1.45)
                with b.at((x + r.uniform(-0.16, 0.16), y + r.uniform(-0.15, 0.2), 0.0), rx=math.pi / 2, rz=r.uniform(-0.4, 0.4)):
                    lump(b, (0, -0.02, 0), (w, r.uniform(0.13, 0.2), w * r.uniform(0.7, 1.05)), "leaf", f"tuft{k}", b.pick(6, 5, 4), 1, r.uniform(0.85, 1.12), rough=0.22)


# ---- The bank ------------------------------------------------------------------------------------

B7 = 3.6
# The bank's section, from its foot on the town's side over its top to the field: z, y, slot's tone.
TOWN = [(-2.05, -0.9, 0.7), (-1.85, 0.0, 0.8), (-1.35, 0.95, 0.96), (-0.85, 1.7, 1.03), (-0.35, 1.95, 1.05), (0.45, 1.95, 1.05), (1.0, 1.65, 1.03), (1.42, 1.0, 1.0)]


def bank(b, x0, x1, high=lambda x: 1.0, rough=1.0, ends=(False, False)):
    """Turf over a low foot of field stones, and a hedge along the top."""
    n = b.pick(max(2, round((x1 - x0) / 0.9)), max(1, round((x1 - x0) / 3.6)), 1)
    xs = span(x0, x1, n)
    keep = b.pick(range(8), (0, 2, 4, 5, 7), (0, 3, 5, 7))
    wob = lambda x, k: (0.1 * b.noise("turf", x, k * 0.7, cell=1.3) * smooth(0, 0.9, min(x - x0, x1 - x)) * rough) if b.lod == 0 else 0.0
    row = lambda k: [(x, TOWN[k][1] * (high(x) if TOWN[k][1] > 0 else 1) + wob(x, k) * (TOWN[k][1] > 0.1), TOWN[k][0] + 0.6 * wob(x, k + 9)) for x in xs]
    arc = [0.0]
    for p, q in zip(TOWN, TOWN[1:]):
        arc.append(arc[-1] + math.dist(p[:2], q[:2]))
    b.grid([row(k)[::-1] for k in keep], "turf", lambda i, j, p: (4 - p[0], arc[keep[i]]), lambda x, y, z: lerp_table([(0.0, 0.78), (0.8, 0.96), (1.9, 1.06)], y), 60)
    # The field's foot: stones, leaning back.
    face = [(1.72, -0.9), (1.66, 0.0), (1.5, 0.62), (1.42, 1.0)]
    face = face if b.lod == 0 else [face[0], face[3]]
    b.grid([[(x, y * (high(x) if y > 0 else 1), z) for x in xs] for z, y in face], "stone", lambda i, j, p: (p[0] + 4, p[1]), lambda x, y, z: lerp_table([(0.0, 0.75), (1.0, 1.02)], y), 50)
    if b.lod == 0:
        for k, x in enumerate(span(x0 + 0.45, x1 - 0.45, max(1, round((x1 - x0) / 1.05)))):
            r = b.rng(f"cope{k}")
            if high(x) > 0.6:
                with b.at((x + r.uniform(-0.12, 0.12), 0.86 * high(x), 1.42), rz=r.uniform(-0.08, 0.08)):
                    hewn(b, (0, 0, 0), (r.uniform(0.55, 0.9), 0.26, 0.36), "stone", f"cope{k}s", 0.06, 0.03, 1.06)


def hedge(b, x0, x1, high=lambda x: 1.0):
    """The hedge on it: chest-high over a man on the bank, bellied, and never clipped straight."""
    n = b.pick(max(2, round((x1 - x0) / 0.48)), max(1, round((x1 - x0) / 1.8)), 1)
    side = b.pick([(-0.42, 0.0), (-0.62, 0.5), (-0.55, 1.05), (0.02, 1.5), (0.6, 1.0), (0.62, 0.45), (0.45, 0.0)],
                  [(-0.5, 0.0), (-0.58, 0.9), (0.0, 1.45), (0.6, 0.9), (0.5, 0.0)], [(-0.55, 0.0), (-0.35, 1.3), (0.35, 1.3), (0.55, 0.0)])
    rows = []
    for q, (z, y) in enumerate(side):
        row = []
        for i, x in enumerate(span(x0, x1, n)):
            free = 0 if i in (0, n) or b.lod else 1
            r = b.rng(f"h{i}.{q}")
            belly = 0.2 if (i // 2 + q) % 2 else -0.12
            row.append((x + free * r.uniform(-0.1, 0.1), high(x) * 1.9 + y * (0.35 + 0.65 * high(x)) * (1 + free * (0.6 * belly + r.uniform(-0.06, 0.08))), z * (1 + free * (belly + r.uniform(-0.08, 0.08))) + 0.05))
        rows.append(row[::-1])
    b.grid(rows, "leaf", lambda i, j, p: (p[0] * 0.8 + 4, p[1] * 0.8 + p[2] * 0.4 + 1), lambda x, y, z: b.rng(f"t{round(x * 40)}.{round(y * 40)}").uniform(0.86, 1.12) * lerp_table([(1.9, 0.74), (3.2, 1.1)], y), b.pick(48, 40, 40))
    for i, f in ((0, 1), (-1, -1)):
        b.poly([row[i] for row in rows][::f], "leaf", None, 0.8)
    if b.lod == 0:
        for k in range(round((x1 - x0) * 2.4)):
            r = b.rng(f"clump{k}")
            x, w = r.uniform(x0 + 0.4, x1 - 0.4), r.uniform(0.5, 0.95)
            s = r.choice((-1, 1))
            y = r.uniform(0.3, 1.3)
            lump(b, (x, high(x) * 1.9 + y - 0.4 * w, s * (0.5 if y < 0.9 else 0.26)), (w * 1.2, w * 0.9, w), "leaf", f"c{k}", 6, 2, r.uniform(0.92, 1.16))


@part("bank-bay", "prop", (7.2, 3.5, 3.9), (900, 110, 24), tile=True, ground=0.0, pose="ground",
      solids=[solid((0, 0.5, -0.15), (B7, 1.4, 1.3)), solid((0, 2.4, 0.05), (B7, 1.0, 0.5))])
@fitted
def bank_bay(b):
    """Seven meters of a town's bank. The field lies toward +z, the town toward -z."""
    bank(b, -B7, B7)
    hedge(b, -B7, B7)


@part("bank-end", "prop", (3.6, 3.4, 3.9), (420, 90, 24), ground=0.0, pose="ground", solids=[solid((1.0, 0.4, -0.15), (0.8, 1.3, 1.2)), solid((-0.6, -0.3, -0.1), (0.9, 0.9, 1.1))])
@fitted
def bank_end(b):
    """Where the bank was breached: it slumps from the whole side at +x to the ground, and grass has
    long grown over it."""
    high = lambda x: 0.12 + 0.88 * smooth(-1.8, 1.3, x)
    bank(b, -1.8, 1.8, high)
    if b.lod < 2:
        hedge(b, 0.5, 1.8, high)
    b.poly([(-1.8, y * (0.12 if y > 0 else 1), z) for z, y, _ in TOWN] + [(-1.8, 0.0, 1.66), (-1.8, -0.9, 1.72)], "turf", None, 0.85)


@part("bank-gate", "prop", (10.1, 10.6, 4.6), (2400, 620, 150), ground=0.0, pose="ground", opening=(3.6, 4.2),
      anchors={"lamp": (-1.62, 3.05, 1.72), "lamp2": (1.62, 3.05, 1.72), "door": (0, 0, 0)},
      solids=[solid((s * 3.2, 2.0, 0), (1.3, 3.0, 1.3)) for s in (-1, 1)] + [solid((s * 4.75, 0.9, 0), (0.35, 1.8, 1.4)) for s in (-1, 1)] + [solid((s * 1.86, 1.4, -1.9), (0.08, 1.4, 0.95)) for s in (-1, 1)])
@fitted
def bank_gate(b):
    """Two round towers of timber and daub under pointed caps, a bent beam between them, and the
    gate's leaves turned back against them."""
    n = b.pick(12, 8, 5)
    for s in (-1, 1):
        with b.at((s * 3.2, 0, 0), ry=0.4 * s):
            b.lathe(b.pick([(1.5, -0.9), (1.4, 0), (1.3, 1.0), (1.26, 1.9)], [(1.45, -0.9), (1.26, 1.9)], [(1.42, -0.9), (1.26, 1.9)]), n, "stone", tone=lambda x, y, z: lerp_table([(0, 0.76), (1.0, 1.0)], y))
            b.lathe([(1.2, 1.9), (1.14, 3.6), (1.16, 5.4)] if b.lod == 0 else [(1.2, 1.9), (1.16, 5.4)], n, "plaster", crease=75)
            if b.lod == 0:
                b.lathe([(1.26, 1.9), (1.36, 1.95), (1.34, 2.1), (1.18, 2.2)], n, "stone", tone=1.1, crease=35)
                b.lathe([(1.16, 4.95), (1.27, 5.0), (1.27, 5.2), (1.16, 5.25)], n, "post", tone=1.0, crease=35)
            winding(b, lambda y: lerp_table([(1.9, 1.2), (3.6, 1.14), (5.4, 1.16)], y), 2.35, 4.85, 0.9 * s, start=0.6)
            pointed(b, 1.85, 5.15, 9.2, "shingle", b.pick(12, 8, 5), b.pick(6, 3, 2), thick=0.12, lip=0.05, ease=1.22, inside=0.5)
            finial(b, 9.3, 1.15, 0.1)
        # The bank comes up to it.
        x0, x1 = sorted((s * 4.1, s * 5.06))
        bank(b, x0, x1, rough=0.0)
        if b.lod < 2:
            hedge(b, *sorted((s * 4.35, s * 5.06)))
    # The beam: one trunk with a bend, and a second one that springs to it from the towers.
    top = [(-2.6, 4.55, 0), (-1.2, 4.9, 0), (0, 5.02, 0), (1.2, 4.9, 0), (2.6, 4.55, 0)]
    stick(b, top if b.lod == 0 else top[::2], 0.42, 0.46, "post", n=b.pick(6, 4, 4), caps=(False, False), key="lintel", up=(0, 0, 1))
    arch = basket_arch(1.86, 2.7, 4.35, b.pick(10, 4, 2))
    stick(b, [(-1.95, 1.0, 0)] + [(x, y, 0) for x, y in arch] + [(1.95, 1.0, 0)], 0.26, 0.4, "post", caps=(False, False), key="arch", up=(0, 0, 1))
    if b.lod == 2:
        return
    for s in (-1, 1):
        # A leaf of upright boards, its head cut to the arch.
        leaf = [(0.0, 0.08), (1.75, 0.08), (1.75, 3.9), (0.9, 3.55), (0.0, 2.75)]
        for f in (-1, 1):
            pts = [(s * 1.86 + 0.05 * f, y, -2.7 + u) for u, y in leaf]
            b.poly(pts if f < 0 else pts[::-1], "board", lambda p: (p[1], p[2] + 5), 0.95)
        if b.lod == 0:
            for y in (0.7, 2.2):
                stick(b, [(s * 1.78, y, -2.68), (s * 1.78, y, -0.95)], 0.08, 0.2, "post", key=f"rail{s}{y}", up=(0, 1, 0))
        stick(b, [(s * 1.95, 3.55, 0.5), (s * 1.8, 3.75, 1.2), (s * 1.62, 3.55, 1.72)], 0.13, slot="post", n=4, taper=0.6, caps=(False, True), key=f"arm{s}", up=(1, 0, 0))
        hung(b, (s * 1.62, 3.55, 1.72), (s * 1.62, 3.05, 1.72), 0.19)
