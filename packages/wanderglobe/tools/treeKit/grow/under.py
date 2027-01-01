"""The forest floor's saplings and bushes (WP-2.159) and the open land's bushes (WP-2.160a): small plants
of their own proportions, a thin stem, few branches and leaves that are seen singly, in sprays. Lengths
in meters at scale 1, y up, the foot at 0. The ferns are in ferns.py.

A plant is tubes of wood and sprays. A spray is a card with one painted twig on it (sprayKit.ts), which
hangs at its foot: the engine turns it round that point, so it never leaves its branch. All shapes of a
kind have the same triangles in the same order, so the engine draws them in one call and picks a shape
for each plant. What a shape has less of is folded into a point.

Nothing here needs Blender.
"""

from dataclasses import dataclass, field

import numpy as np

from .curves import rng, smooth, unit

#: The sprays' tiles in the engine's atlas (sprayKit.ts SPRAY_SHEET), and how many a side.
TILES = {"broad": (0, 1), "birch": (2,), "hazel": (3,), "fir": (4, 5), "far": (6,), "farfir": (7,),
         # The ferns' and the open land's bushes' own atlas (openKit.ts OPEN_SHEET).
         "small": (3,), "cushion": (4,), "dry": (5, 6), "drycushion": (7,)}
GRID = 3
#: The longest arm from a spray's foot to a corner that a byte can hold (m); `reach` in the file.
REACH = 0.8
#: As in export.py: the radius a byte of 255 stands for (m).
GIRTH = 2.55
#: What a plant may cost, triangles: near, far, and farthest where it has such a form.
BUDGET = (250, 60, 32)
#: How far the stems reach under the ground (m).
BELOW = 0.14
UP = np.array([0, 1.0, 0])
CORNER = (-0.4, 0.4, 1.0, -1.0)


@dataclass
class Spray:
    foot: np.ndarray
    #: Where it points, and the way its leaves face.
    along: np.ndarray
    face: np.ndarray
    length: float
    width: float
    tile: int
    hue: float
    value: float
    phase: float
    #: The phase of the branch that carries it.
    limb: float


@dataclass
class Plant:
    bark: str
    leaf: str
    #: The far form's tile, and how many sprays it has.
    far: str
    far_sprays: int
    #: (points, radii, sides, phase); a tube ends in a point.
    tubes: list = field(default_factory=list)
    sprays: list = field(default_factory=list)
    #: The far form's tubes: which of the near ones, with how many sides and pieces.
    far_tubes: list = field(default_factory=list)
    #: The far form's sprays and the farthest one's, which has no wood, where the plant lays them itself.
    coarse: list = field(default_factory=list)
    #: The longest arm of its sprays (m).
    reach: float = REACH


def turn(a):
    return np.array([np.cos(a), 0.0, np.sin(a)])


def line(root, out, reach, rise, sink, n):
    """A branch: from `root` outward, rising and sinking on its way; its points and a function along it."""

    def at(s):
        s = np.asarray(s, float)
        p = root + np.multiply.outer(s, out * reach) + np.multiply.outer(rise * s - sink * s * s, UP)
        d = unit(out * reach + np.multiply.outer(rise - 2 * sink * s, UP))
        return p, d

    return at(np.linspace(0, 1, n + 1))[0], at


def spray(r, plant, foot, along, face, length, width, tile, limb, value=None):
    plant.sprays.append(Spray(
        np.asarray(foot, float), unit(along), unit(face), length, width, int(tile),
        float(r.uniform(-1, 1)), float(r.uniform(-1, 1) if value is None else value), float(r.random()), limb,
    ))


def aside(way, side, angle):
    """`way` turned by `angle` toward `side` (+1, -1) in the level plane of the branch."""
    across = unit(np.cross(way, UP) + 1e-6)
    return unit(way * np.cos(angle) + across * side * np.sin(angle))


# --- Young fir -------------------------------------------------------------------------------------


def fir(key, stem=1.56, low=0.22, storeys=6, wide=0.6, slim=0.75, rise=(0.3, 1.1), sink=0.34, lean=0.03, boughs=5, width=0.62):
    """A whorl a year round one straight stem, a few twigs between, and the leader over them."""
    r = rng(key)
    plant = Plant("plated", "fir", "farfir", 24)
    way = turn(r.uniform(0, 6.28)) * lean
    ys = np.linspace(-BELOW, stem, 5)
    axis = lambda y: way * (np.asarray(y) / stem)[..., None] ** 2 + np.multiply.outer(np.asarray(y, float), UP)
    plant.tubes.append((axis(np.maximum(ys, 0)) + np.multiply.outer(np.minimum(ys, 0), UP), np.linspace(0.027, 0.004, 5), 4, 0.5))
    plant.far_tubes.append((0, 3, 2))
    start = r.uniform(0, 6.28)
    for i in range(storeys):
        f = i / (storeys - 1)
        # The older years stand closer together.
        y = low + (stem * 0.93 - low) * f**0.92
        reach = wide * (1 - f) ** slim + 0.15
        if i == 0:
            reach *= 0.86
        n = boughs if f < 0.9 else boughs - 1
        for k in range(n):
            out = turn(start + i * 2.4 + 2 * np.pi * (k + r.uniform(-0.16, 0.16)) / n)
            own = reach * r.uniform(0.82, 1.12)
            up = (rise[0] + (rise[1] - rise[0]) * f) * r.uniform(0.8, 1.2)
            foot = axis(y + r.uniform(-0.03, 0.03))
            along = unit(out + UP * (up - sink * (1 - f) * 0.5))
            limb = r.random()
            over = UP + out * r.uniform(-0.15, 0.3) + np.cross(out, UP) * r.uniform(-0.3, 0.3)
            tile = TILES["fir"][int(r.integers(2))]
            value = r.uniform(-1, 1)
            spray(r, plant, foot, along, over, own, own * width, tile, limb, value)
            # A second, rolled and shorter: a bough has needles all round it.
            if f < 0.99:
                side = np.cross(along, unit(over))
                roll = unit(over) * 0.45 + side * (0.9 if (i + k) % 2 else -0.9)
                spray(r, plant, foot + along * own * 0.03, unit(along - UP * 0.16), roll, own * 0.86, own * width * 0.72, tile, limb, value - 0.5)
        # Twigs between this year and the next keep the stem from being a bare pole.
        if i < storeys - 1:
            for k in range(2):
                out = turn(start + i * 2.4 + 1.3 + 3.3 * k)
                own = reach * r.uniform(0.34, 0.5)
                foot = axis(y + (0.045 + 0.06 * k) * (stem / 1.56))
                spray(r, plant, foot, out + UP * (0.7 + 0.5 * f), UP - out * 0.4, own, own * 0.6, TILES["fir"][k], r.random(), -0.4)
    top = axis(stem - 0.12)
    for k in range(2):
        spray(r, plant, top, UP + way, turn(start + 1.57 * k), 0.31, 0.15, TILES["fir"][k], 0.5, 0.8)
    return plant


# --- Young leafy trees -----------------------------------------------------------------------------


def leafy(key, leaf, stem=1.6, low=0.5, branches=9, reach=(0.55, 0.2), rise=(0.34, 0.3), sink=0.12, spray_len=0.36, slim=0.8,
          bow=0.07, per=5, girth=0.02, far=24, bark="furrowed", open_=0.9, crown=4, parts=2):
    """A thin stem that bows toward the light, and branches round it in even turns."""
    r = rng(key)
    plant = Plant(bark, leaf, "far", far)
    a = r.uniform(0, 6.28)
    lean, side = turn(a), turn(a + 1.9)

    def axis(y):
        s = np.clip(np.asarray(y, float) / stem, 0, 1)
        return np.multiply.outer(s**1.7, lean * bow * stem) + np.multiply.outer(np.sin(s * 5.2) * s * (1.15 - s), side * bow) + np.multiply.outer(np.asarray(y, float), UP)

    ys = np.concatenate([[-BELOW], np.linspace(0.02, stem, 5)])
    plant.tubes.append((axis(ys), np.array([1.1, 1.0, 0.82, 0.62, 0.42, 0.2]) * girth, 5, 0.5))
    plant.far_tubes.append((0, 3, 2))
    for i in range(branches):
        f = i / max(branches - 1, 1)
        y = low + (stem * 0.94 - low) * f
        out = turn(a + 0.6 + i * 2.4 + r.uniform(-0.25, 0.25))
        own = (reach[0] + (reach[1] - reach[0]) * f) * r.uniform(0.8, 1.15) * (0.82 if i == 0 else 1)
        up = (rise[0] + (rise[1] - rise[0]) * f) * r.uniform(0.8, 1.2)
        points, at = line(axis(y), out, own, up, sink, parts)
        limb = r.random()
        plant.tubes.append((points, np.linspace(0.5, 0.2, parts + 1) * girth * (1.1 - 0.4 * f), 3, limb))
        value = r.uniform(-1, 1)
        sprays(r, plant, at, leaf, per, spray_len * (1 - 0.18 * f), slim, limb, value, open_)
    # The top: sprays round the last shoot.
    top, way = axis(stem - 0.03), unit(axis(stem) - axis(stem - 0.1))
    for k in range(crown):
        out = turn(a + 2.1 * k + 0.4)
        up = way * (0.55 if k else 1.6)
        size = spray_len * (0.92 if k else 0.8)
        spray(r, plant, top - way * 0.05 * k, out * 0.75 + up, UP + out * (0.35 if k else 0.9), size, size * slim, TILES[leaf][k % len(TILES[leaf])], 0.5, 0.6)
    return plant


def sprays(r, plant, at, leaf, per, size, slim, limb, value, open_, start=0.34, about=False):
    """Sprays along a branch, the last of which carries it on: left and right of it by turns, or, on
    a stem that stands, all round it (`about`)."""
    tiles = TILES[leaf]
    spin = r.uniform(0, 6.28)
    for k in range(per):
        s = 1.0 if k == per - 1 else start + (0.92 - start) * (k + r.uniform(-0.15, 0.15)) / max(per - 1, 1)
        foot, way = at(float(np.clip(s, 0, 0.985)))
        level = unit(way * (1, 0, 1) + 1e-6)
        off = open_ * r.uniform(0.75, 1.15)
        face = UP + level * r.uniform(0.0, 0.45) + np.cross(level, UP) * r.uniform(-0.38, 0.38)
        length = size * r.uniform(0.74, 1.0)
        if k == per - 1:
            along, length = way - UP * 0.14, size
        elif about:
            one = unit(np.cross(way, level) + 1e-6)
            round_ = one * np.cos(spin + 2.4 * k) + np.cross(way, one) * np.sin(spin + 2.4 * k)
            along = way * np.cos(off) + round_ * np.sin(off) + UP * r.uniform(-0.1, 0.1)
            face = UP + round_ * r.uniform(0.2, 0.8)
        else:
            along = aside(way, 1 if k % 2 else -1, off) + UP * r.uniform(-0.05, 0.25)
        spray(r, plant, foot, along, face, length, length * slim, tiles[int(r.integers(len(tiles)))], limb, value * 0.6 + r.uniform(-0.4, 0.4))


# --- Bushes ----------------------------------------------------------------------------------------


def bush(key, leaf, reach=(0.16, 0.6), tall=(1.0, 0.7), droop=0.25, spray_len=0.34, slim=0.84, per=12, girth=0.014,
         start=0.16, stems=7, far=24, open_=0.95, root=0.05):
    """Several stems from one root: the inner ones stand up, the outer ones lean out and bow under
    their leaves, which begin low."""
    r = rng(key)
    plant = Plant("furrowed", leaf, "far", far)
    a = r.uniform(0, 6.28)
    for i in range(stems):
        out = turn(a + 2 * np.pi * (i * 3 % stems + r.uniform(-0.2, 0.2)) / stems)
        f = i / (stems - 1)
        own = (reach[0] + (reach[1] - reach[0]) * f) * r.uniform(0.88, 1.12)
        high = (tall[0] + (tall[1] - tall[0]) * f) * r.uniform(0.92, 1.08) - spray_len * 0.3
        foot = out * root * r.uniform(0.4, 1.1) - UP * BELOW * 0.5
        # It rises, highest at its tip or a little before, and sinks by `droop` of its height.
        bow = high * droop * (0.3 + 0.7 * f)
        points, at = line(foot, out, own, high + 2 * bow + BELOW * 0.5, bow * 1.4, 2)
        limb = r.random()
        plant.tubes.append((points, np.array([1.0, 0.7, 0.3]) * girth, 3, limb))
        sprays(r, plant, at, leaf, per, spray_len * r.uniform(0.9, 1.1), slim, limb, r.uniform(-1, 1), open_, start, True)
    plant.far_tubes = [(i, 3, 1) for i in range(0, stems, 2)]
    return plant


def mound(key, leaf, far, high=1.26, wide=1.05, lobes=4, spray_len=0.42, slim=0.95, stems=4, count=104, girth=0.016, lift=0.5, out_=0.5,
          lump=0.62, loose=0.2, squat=1.0, full=10):
    """A bush in the open, which has light all round it: leaves from the ground up, in a few soft lumps
    that grow into one another. Each spray stands on a stem's lump and looks out of it, and a few round
    ones (`full` of the `count`) fill the inside, so that one does not look through."""
    r = rng(key)
    plant = Plant("furrowed", leaf, far, 24, reach=1.2)
    a = r.uniform(0, 6.28)
    # The lumps: one in the middle, the tallest, and the others round it, lower.
    balls = [(np.array([0, high * 0.46, 0]), np.array([wide * 0.62, high * 0.54, wide * 0.62]))]
    for i in range(lobes - 1):
        way = turn(a + 2 * np.pi * (i + r.uniform(-0.2, 0.2)) / (lobes - 1))
        size = lump * r.uniform(0.82, 1.15)
        tall = high * r.uniform(0.3, 0.44) * squat
        balls.append((way * (wide - wide * size * 0.92) + UP * tall * 0.72, np.array([wide * size, tall, wide * size])))
    for i in range(stems):
        c = balls[i % len(balls)][0]
        tip = c + UP * 0.1
        level = tip * (1, 0, 1)
        foot = unit(level + 1e-6) * 0.05 - UP * BELOW * 0.6
        p = np.stack([foot, foot + (tip - foot) * (0.5, 0.56, 0.5), tip])
        plant.tubes.append((p, np.array([1.0, 0.7, 0.3]) * girth, 3, r.random()))
    plant.far_tubes = [(0, 3, 1)]
    # Points over each lump by the golden angle; what lies inside another lump or the ground is dropped.
    spots = []
    for k, (c, s) in enumerate(balls):
        n = 260
        phase = r.uniform(0, 6.28)
        for i in range(n):
            y = 1 - 1.72 * (i + 0.5) / n
            w = np.sqrt(max(0.0, 1 - y * y))
            u = np.array([w * np.cos(phase + 2.399963 * i), y, w * np.sin(phase + 2.399963 * i)])
            p = c + u * s
            inside = any(np.linalg.norm((p - d) / t) < 0.93 for q, (d, t) in enumerate(balls) if q != k)
            if p[1] > 0.06 and not inside:
                spots.append((p, unit(u / s), k))
    at = np.array([p for p, _, _ in spots])
    tone = r.uniform(-1, 1, len(balls))

    def even(n):
        """`n` of the points, spread evenly: the one farthest from those taken, time after time."""
        taken = [int(np.argmax(at[:, 1]))]
        gap = np.linalg.norm(at - at[taken[0]], axis=1)
        while len(taken) < n:
            taken.append(int(np.argmax(gap)))
            gap = np.minimum(gap, np.linalg.norm(at - at[taken[-1]], axis=1))
        return taken

    def lay(q, size, wide, tile, sunk, wild):
        p, n, k = spots[q]
        side = unit(np.cross(n, UP) + 1e-3)
        # It climbs the lump and leans out of it, a few more than the rest: the outline is made of leaves.
        climb = unit(UP - n * float(n @ UP) + 1e-3)
        along = unit(climb * lift + n * (out_ + loose * r.uniform(-0.6, 1.4)) * wild + side * r.uniform(-0.75, 0.75))
        face = unit(n + UP * 0.25 + side * r.uniform(-0.35, 0.35))
        foot = p - n * size * sunk - along * size * 0.5
        foot[1] = max(foot[1], -0.04)
        spray(r, plant, foot, along, face, size, size * wide, tile, r.random(), tone[k] * 0.5 + r.uniform(-0.5, 0.5))

    tiles = TILES[leaf]
    for i, q in enumerate(even(count - full)):
        lay(q, spray_len * r.uniform(0.82, 1.12), slim, tiles[i % len(tiles)], 0.3, 1)
    for i in range(full):
        c, s = balls[i % len(balls)]
        out = turn(a + 2.4 * i)
        size = float(s.min()) * 1.25
        foot = c * (1, 0, 1) + out * s * (0.3, 0, 0.3) + UP * max(0.0, c[1] - size * 0.55)
        spray(r, plant, foot, UP + out * 0.25, out, size, size, TILES[far][0], r.random(), -0.6)
    # The coarser forms: fewer rounds of leaves over the same lumps, each as large as its share of them.
    near, plant.sprays = plant.sprays, []
    for n, heart, size in ((21, 3, 0.68), (12, 2, 0.88)):
        for q in even(n):
            lay(q, size * (wide * high / 1.32) ** 0.5 * r.uniform(0.9, 1.1), 1.0, TILES[far][0], 0.22, 0.35)
        # Its heart, upright from the ground, or one would see through under the rounds.
        for i in range(heart):
            out = turn(a + np.pi * (i + 0.3) / heart)
            spray(r, plant, -UP * 0.06, UP, out, high * 0.86, min(wide * 1.5, 1.6), TILES[far][0], 0.5, -0.5)
        plant.coarse.append(plant.sprays)
        plant.sprays = []
    plant.sprays = near
    return plant


#: Each kind's shapes. The kinds are not the trees': GROWN_PLANTS in undergrowth.ts says what they draw with.
PLANTS = {
    "sapling-fir": {
        "slim": lambda k: fir(k),
        "broad": lambda k: fir(k, stem=1.38, low=0.24, wide=0.74, slim=0.62, rise=(0.26, 0.9), sink=0.3, lean=0.1),
    },
    "sapling-broad": {
        "tall": lambda k: leafy(k, "broad"),
        "bowed": lambda k: leafy(k, "broad", stem=1.36, low=0.36, reach=(0.66, 0.26), rise=(0.3, 0.22), bow=0.16, spray_len=0.38),
    },
    "sapling-birch": {
        "tall": lambda k: leafy(k, "birch", stem=1.72, low=0.42, branches=11, reach=(0.42, 0.14), rise=(0.5, 0.3), sink=0.1,
                                spray_len=0.34, slim=0.62, bow=0.06, per=5, parts=1, girth=0.016, bark="birch", open_=0.7),
        "bowed": lambda k: leafy(k, "birch", stem=1.5, low=0.3, branches=11, reach=(0.5, 0.2), rise=(0.46, 0.24), sink=0.16,
                                 spray_len=0.36, slim=0.62, bow=0.15, per=5, parts=1, girth=0.016, bark="birch", open_=0.75),
    },
    "bush": {
        "leafy": lambda k: bush(k, "broad", reach=(0.06, 0.46), tall=(0.86, 0.68), droop=0.2, spray_len=0.38, slim=0.96, open_=1.1, start=0.1),
        "hazel": lambda k: bush(k, "hazel", reach=(0.1, 0.5), tall=(1.16, 0.88), droop=0.05, spray_len=0.32, slim=0.88, start=0.24),
        "arching": lambda k: bush(k, "broad", reach=(0.1, 0.72), tall=(0.7, 0.48), droop=0.75, spray_len=0.35, slim=0.94, open_=1.05, start=0.1),
    },
    # Of open land (WP-2.160a), as large as they are drawn there.
    "shrub": {
        "round": lambda k: mound(k, "small", "cushion"),
        "spreading": lambda k: mound(k, "small", "cushion", high=1.12, wide=1.16, lump=0.62),
        "tall": lambda k: mound(k, "small", "cushion", high=1.46, wide=0.94, lump=0.64, squat=1.2),
    },
    "shrub-dry": {
        "round": lambda k: mound(k, "dry", "drycushion", high=1.14, wide=1.04, count=100, stems=5, spray_len=0.46, slim=0.8, lift=0.75, out_=0.8, loose=0.5, full=5),
        "spreading": lambda k: mound(k, "dry", "drycushion", high=1.0, wide=1.14, count=100, stems=5, spray_len=0.48, slim=0.8, lift=0.6, out_=0.9, loose=0.6, full=5),
    },
}


# --- To triangles ----------------------------------------------------------------------------------


def frame(points):
    d = unit(np.gradient(points, axis=0) + 1e-9)
    side = np.cross(d[0], [0, 0, 1.0])
    a = [unit(side if np.linalg.norm(side) > 1e-3 else np.cross(d[0], [1.0, 0, 0]))]
    for q in d[1:]:
        a.append(unit(a[-1] - q * float(a[-1] @ q)))
    a = np.array(a)
    return a, np.cross(d, a)


def tube(points, radii, sides):
    """Rings that end in a point: corners, normals, shares along it, radii and triangles."""
    a, b = frame(points)
    th = 2 * np.pi * np.arange(sides) / sides
    n = np.cos(th)[None, :, None] * a[:, None] + np.sin(th)[None, :, None] * b[:, None]
    m = len(points) - 1
    pos = points[:-1, None] + n[:-1] * np.asarray(radii)[:-1, None, None] * (1.15 if sides == 3 else 1.05)
    share = np.repeat(np.linspace(0, 1, m + 1)[:-1], sides)
    pos = np.concatenate([pos.reshape(-1, 3), points[-1:]])
    nrm = np.concatenate([n[:-1].reshape(-1, 3), n[-1:, 0]])
    rad = np.concatenate([np.repeat(np.asarray(radii)[:-1], sides), radii[-1:]])
    tri = []
    for k in range(m):
        for j in range(sides):
            p, q = k * sides + j, k * sides + (j + 1) % sides
            if k == m - 1:
                tri.append((p, m * sides, q))
            else:
                tri += [(p, p + sides, q + sides), (p, q + sides, q)]
    return pos, nrm, np.append(share, 1.0), rad, np.array(tri)


def resample(points, n):
    """`n` pieces of the same curve."""
    at = np.linspace(0, len(points) - 1, n + 1)
    return np.stack([np.interp(at, np.arange(len(points)), points[:, k]) for k in range(3)], 1)


def gather(plant, n):
    """The far form's `n` sprays: the near ones by neighbors, into fewer and larger, so the outline stays."""
    near = plant.sprays
    most = plant.reach * 0.9
    mid = np.array([s.foot + s.along * s.length / 2 for s in near])
    way = np.array([s.along for s in near])
    size = np.array([np.sqrt(s.length * s.width) for s in near])
    feature = np.concatenate([mid, way * 0.16], 1)
    seeds = [int(np.argmax(np.linalg.norm(feature - feature.mean(0), axis=1)))]
    while len(seeds) < n:
        seeds.append(int(np.argmax(np.min([np.linalg.norm(feature - feature[s], axis=1) for s in seeds], 0))))
    mean = feature[seeds]
    for _ in range(10):
        to = np.argmin(np.linalg.norm(feature[:, None] - mean[None], axis=2), 1)
        mean = np.array([feature[to == k].mean(0) if (to == k).any() else mean[k] for k in range(n)])
    out = []
    for k in range(n):
        q = np.nonzero(to == k)[0]
        if not len(q):
            continue
        w = size[q] ** 2
        c = (mid[q] * w[:, None]).sum(0) / w.sum()
        along = unit((way[q] * w[:, None]).sum(0) + 1e-6)
        face = unit(sum(near[i].face * size[i] for i in q) + 1e-6)
        off = mid[q] - c
        on = off @ along
        half = np.array([near[i].length for i in q]) / 2
        length = float(min(np.max(on + half * 0.92) - np.min(on - half * 0.92), most))
        across = np.linalg.norm(off - np.multiply.outer(on, along), axis=1)
        wide = float(np.sqrt(np.average(across**2, weights=w) * 2.2 + np.average([near[i].width for i in q], weights=w) ** 2))
        pick = near[int(q[np.argmax(w)])]
        # Longer toward its foot, to meet the wood.
        longer = min(length * 1.16, most)
        out.append(Spray(c - along * (longer - length / 2), along, face, longer, min(max(wide, length * 0.5), length * 1.25),
                         TILES[plant.far][0], float(np.mean([near[i].hue for i in q])), float(np.mean([near[i].value for i in q])), pick.phase, pick.limb))
    while len(out) < n:
        out.append(None)
    return out


def form(plant, key, k):
    """Form `k` (0 near, 1 far, 2 farthest) as export.py writes it, its triangles in an order all shapes share."""
    if k == 0:
        tubes, cards = plant.tubes, plant.sprays
    elif k == 2:
        tubes, cards = [], plant.coarse[1]
    else:
        tubes = [(resample(plant.tubes[i][0], n), np.interp(np.linspace(0, 1, n + 1), np.linspace(0, 1, len(plant.tubes[i][1])), plant.tubes[i][1]) * 1.25, sides, plant.tubes[i][3])
                 for i, sides, n in plant.far_tubes]
        cards = plant.coarse[0] if plant.coarse else gather(plant, plant.far_sprays)
    tips = np.array([s.foot + s.along * s.length for s in plant.sprays] + [s.foot for s in plant.sprays])
    top = float(tips[:, 1].max())
    lo, hi = tips.min(0), tips.max(0)
    mid = np.array([(lo[0] + hi[0]) / 2, lo[1] + (top - lo[1]) * 0.42, (lo[2] + hi[2]) / 2])
    half = np.maximum((hi - lo) / 2, 0.05) * (1, 1.15, 1)
    rows, index, n = [], [], 0
    wood = 0
    for points, radii, sides, phase in tubes:
        pos, nrm, share, rad, tri = tube(points, radii, sides)
        q = len(pos)
        up = np.clip(pos[:, 1] / top, 0, 1)
        see = 0.34 + 0.4 * up
        rows.append(dict(
            pos=pos, nrm=nrm, color=np.stack([(0.26 if plant.leaf == "fir" else 0.5) + 0.3 * nrm[:, 1], see, np.zeros(q), rad / GIRTH], 1),
            uv=np.zeros((q, 2)), card=np.zeros((q, 4)), offset=np.zeros((q, 4)),
            wind=np.stack([0.62 * up**1.6, 0.3 * up * share, np.zeros(q), np.full(q, phase)], 1),
        ))
        index.append(tri + n)
        n += q
        wood += len(tri)
    for s in cards:
        if s is None:
            at = np.repeat(mid[None], 4, 0)
            rows.append(dict(pos=at, nrm=np.repeat(UP[None], 4, 0), color=np.zeros((4, 4)), uv=np.zeros((4, 2)), card=np.concatenate([np.repeat(UP[None], 4, 0), np.array(CORNER)[:, None]], 1),
                             offset=np.concatenate([np.zeros((4, 3)), np.ones((4, 1))], 1), wind=np.zeros((4, 4))))
        else:
            face = unit(s.face - s.along * float(s.face @ s.along))
            across = np.cross(s.along, face)
            arm = np.array([across * x * s.width + s.along * y * s.length for x, y in ((-0.5, 0), (0.5, 0), (0.5, 1), (-0.5, 1))])
            at = s.foot + arm
            rel = (at - mid) / half
            far = np.linalg.norm(rel, axis=1)
            needles = plant.leaf == "fir"
            # Light falls on the plant as on a soft round: out of it, up, and a little as the spray lies.
            nrm = unit(unit(rel + 1e-6) * 0.5 + UP * 0.5 + face * np.sign(face[1] + 1e-6) * 0.34)
            up = np.clip(at[:, 1] / top, 0, 1)
            lead = np.array([0, 0, 1.0, 1.0])
            # A fir's greens are the darkest, and it stands in the deepest shade: lighter, or it is a black shape.
            ramp = (0.34 if needles else 0.16) + 0.26 * np.clip(far, 0, 1.1) + 0.14 * up + (0.3 if needles else 0.2) * lead + 0.1 * s.value
            see = (0.4 if needles else 0.12) + 0.38 * smooth(0.2, 0.95, far) + 0.16 * up + 0.12 * lead
            x, y = s.tile % GRID, s.tile // GRID
            uv = np.array([((x + u) / GRID, (y + v) / GRID) for u, v in ((0, 0), (1, 0), (1, 1), (0, 1))])
            rows.append(dict(
                pos=at, nrm=nrm,
                color=np.stack([np.clip(ramp, 0, 1), np.clip(see, 0, 1), np.full(4, 0.5 + 0.3 * s.hue), np.full(4, 0.3 if needles else 0.7)], 1),
                uv=uv, card=np.concatenate([np.repeat(face[None], 4, 0), np.array(CORNER)[:, None]], 1),
                offset=np.concatenate([arm / plant.reach, np.ones((4, 1))], 1),
                wind=np.stack([np.full(4, 0.62 * np.clip(s.foot[1] / top, 0, 1) ** 1.6), 0.3 * up, (0.1 if needles else 0.2) * lead * (0.6 + 0.4 * s.phase), np.full(4, s.limb)], 1),
            ))
        index.append(np.array([[0, 1, 2], [0, 2, 3]]) + n)
        n += 4
    c = {name: np.concatenate([q[name] for q in rows]) for name in rows[0]}
    return pack(c), np.concatenate(index).ravel().astype("<u2"), {"wood": wood, "cards": len(cards)}


def pack(c):
    """Bytes a vertex as export.py's; no vertex is merged, for the order counts."""
    s8 = lambda a: np.clip(np.round(a * 127), -127, 127).astype(np.int8)
    u8 = lambda a: np.clip(np.round(a * 255), 0, 255).astype(np.uint8)
    return {
        "POSITION": (np.round(c["pos"], 4) + 0.0).astype("<f4"),
        "NORMAL": s8(np.concatenate([c["nrm"], np.zeros((len(c["nrm"]), 1))], 1)),
        "COLOR_0": u8(c["color"]),
        "TEXCOORD_0": (np.round(c["uv"], 4) + 0.0).astype("<f4"),
        "_CARD": s8(c["card"]),
        "_OFFSET": s8(c["offset"]),
        "_WIND": u8(c["wind"]),
    }


def build(kind, shape):
    """A plant's near and far form and what the engine must know about it."""
    key = f"{kind}-{shape}"
    plant = PLANTS[kind][shape](key)
    made = [form(plant, key, k) for k in range(3 if plant.coarse else 2)]
    tips = np.array([s.foot + s.along * s.length for s in plant.sprays])
    feet = np.array([s.foot for s in plant.sprays])
    about = {
        "kind": kind, "bark": plant.bark, "leaf": plant.leaf, "plant": True, "reach": plant.reach,
        "height": round(float(tips[:, 1].max()), 2), "spread": round(float(np.hypot(tips[:, 0], tips[:, 2]).max()), 2),
        "girth": round(float(plant.tubes[0][1][1]), 3), "clear": round(float(min(tips[:, 1].min(), feet[:, 1].min())), 2),
        "wood": [c["wood"] for _, _, c in made][:2], "masses": [],
    }
    return {"forms": [(cols, index) for cols, index, _ in made], "about": about, "counts": [c for _, _, c in made]}


def notes(done):
    """What a kind's shapes must keep, as lines; none if they keep it. `done` maps ids to plants."""
    out, first = [], {}
    for tid, p in done.items():
        for k, (_, index) in enumerate(p["forms"]):
            if len(index) // 3 > BUDGET[k]:
                out.append(f"{tid}_lod{k} has {len(index) // 3} triangles, budget {BUDGET[k]}")
            same = first.setdefault((p["about"]["kind"], k), index)
            if not np.array_equal(same, index):
                out.append(f"{tid}_lod{k} has other triangles than the first shape of its kind")
    return out
