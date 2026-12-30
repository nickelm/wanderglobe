"""The crown: leaf cards on the masses, their light, and how much sky each point of the tree sees.

A card is a square of painted leaves (leafKit.ts). Its shading normal is not its own: it points out
of its mass, bent toward out of the crown, so that light falls on a rounded cushion of leaves and
the cards vanish into it. The engine turns a card seen edge-on toward the eye, so cards lie where
the leaves lie and are never seen as lines.
"""

import numpy as np

from .curves import rng, smooth, unit

#: Leaf tiles in the engine's atlas (leafKit.ts LEAF_TILES).
TILES = 4


def ellipse(mass, habit, p):
    """A point's place in its mass: 1 on the surface; the underside is flatter than the top."""
    d = p - mass.center
    tall = np.where(d[..., 1] < 0, mass.tall * habit.under, mass.tall)
    return np.stack([d[..., 0] / mass.radius, d[..., 1] / tall, d[..., 2] / mass.radius], -1), tall


def bounds(tree):
    """The crown's center and half extents over its masses."""
    lo = np.min([m.center - (m.radius, m.tall * 0.5, m.radius) for m in tree.masses], 0)
    hi = np.max([m.center + (m.radius, m.tall, m.radius) for m in tree.masses], 0)
    return (lo + hi) / 2, (hi - lo) / 2


def directions(n, start=0.0):
    """n directions spread evenly over the ball."""
    i = np.arange(n) + 0.5
    y = 1 - 2 * i / n
    th = np.pi * (1 + 5**0.5) * i + start
    s = np.sqrt(np.maximum(1 - y * y, 0))
    return np.stack([np.cos(th) * s, y, np.sin(th) * s], 1)


def through(tree, points, dirs, reach=9.0):
    """Meters of leaves along each ray from each point (points x dirs), masses taken at 0.85."""
    total = np.zeros((len(points), len(dirs)))
    for m in tree.masses:
        r = np.array([m.radius, (m.tall * (1 + tree.habit.under)) / 2, m.radius]) * 0.85
        c = m.center + np.array([0, m.tall * (1 - tree.habit.under) / 2, 0])
        o = (points - c) / r
        d = dirs / r
        a = (d * d).sum(1)[None]
        b = o @ d.T
        k = (o * o).sum(1)[:, None] - 1
        disc = b * b - a * k
        root = np.sqrt(np.maximum(disc, 0))
        t0, t1 = np.maximum((-b - root) / a, 0), np.minimum((-b + root) / a, reach)
        total += np.where(disc > 0, np.maximum(t1 - t0, 0), 0)
    return total


def sky(tree, points, normals, density=0.42, bvh=None):
    """The share of the sky each point sees past the leaves (and the wood): 0 dark, 1 open."""
    dirs = directions(96)
    face = np.maximum(normals @ dirs.T + 0.25, 0)
    # The ground gives a little light back; the sky most.
    glow = np.where(dirs[:, 1] > 0, 0.55 + 0.45 * dirs[:, 1], 0.28 * (1 + dirs[:, 1]))[None]
    clear = np.exp(-density * through(tree, points, dirs))
    if bvh is not None:
        hit = np.ones_like(clear)
        for i, (p, n) in enumerate(zip(points, normals)):
            for j in np.nonzero(face[i] > 0)[0]:
                if bvh.ray_cast(tuple(p + n * 0.06), tuple(dirs[j]), 2.5)[0] is not None:
                    hit[i, j] = 0
        clear = clear * hit
    w = face * glow
    return (w * clear).sum(1) / np.maximum(w.sum(1), 1e-6)


def cards(tree, key, form):
    """The cards of a form (0 near, 1 middle): corners in order, their centers and their tiles."""
    habit = tree.habit
    out = []
    for m, mass in enumerate(tree.masses):
        r = rng(key, habit.seed, "cards", m)
        # As many as the mass's skin asks for, on evenly spread directions, the bottom thinner.
        want = max(4, int(round(habit.cards * mass.radius**2)))
        for i, d in enumerate(directions(int(np.ceil(want * 1.3)), r.uniform(0, 2 * np.pi))):
            if d[1] < -0.5 and r.random() < 0.4:
                continue
            d = unit(d + r.normal(0, 0.16, 3))
            size = habit.card * r.uniform(0.84, 1.12) * (mass.radius / 2.0) ** 0.5
            # The card's middle lies inside the skin, so that its leaves break the outline; one in
            # five stands out of it, smaller: no mass is a ball.
            deep = r.uniform(0.60, 0.80)
            if i % 5 == 2 and d[1] > -0.2:
                deep, size = r.uniform(0.92, 1.04), size * 0.74
            c = mass.center + d * np.array([mass.radius, mass.tall * (habit.under if d[1] < 0 else 1), mass.radius]) * deep
            if not buried(tree, c, m, 0.6):
                out.append(card(r, c, unit(d / np.array([mass.radius, mass.tall, mass.radius])), size, m))
    # Sprays round the ends of the limbs and branches, so that none shows as a bare point.
    for i, bone in enumerate(tree.bones):
        if bone.mass < 0:
            continue
        r = rng(key, habit.seed, "tuft", i)
        for s, on in ((1.0, 0.25), (0.86, 0.0)):
            # Under the wood and past its end, where a walker looks from.
            end, way, _ = bone.curve.at(s)
            c = end + way * on + r.normal(0, 0.1, 3) - np.array([0, 0.24, 0])
            out.append(card(r, c, unit(r.normal(0, 1, 3) - np.array([0, 0.9, 0])), habit.card * r.uniform(0.7, 0.9), bone.mass))
    if form == 1:
        out = gather(tree, out, key)
    # From the crown's outside in, so that what is drawn first hides the most.
    mid, half = bounds(tree)
    out.sort(key=lambda c: (-round(float(np.linalg.norm((c["center"] - mid) / half)), 6), tuple(np.round(c["center"], 6))))
    return out


def gather(tree, near, key):
    """The near form's cards gathered by neighbors, mass by mass, into fewer and larger ones, so
    that the middle form has the same outline."""
    out = []
    for m in range(len(tree.masses)):
        own = [c for c in near if c["mass"] == m]
        if not own:
            continue
        r = rng(key, tree.habit.seed, "gather", m)
        at = np.array([c["center"] for c in own])
        side = np.array([c["side"] for c in own])
        n = max(2, int(round(len(own) / tree.habit.gather)))
        # Seeds far from each other, then a few rounds of nearest means.
        seeds = [int(np.argmax(np.linalg.norm(at - at.mean(0), axis=1)))]
        while len(seeds) < min(n, len(own)):
            seeds.append(int(np.argmax(np.min([np.linalg.norm(at - at[s], axis=1) for s in seeds], 0))))
        mean = at[seeds]
        for _ in range(8):
            of = np.argmin(np.linalg.norm(at[:, None] - mean[None], axis=2), 1)
            mean = np.array([at[of == k].mean(0) if (of == k).any() else mean[k] for k in range(len(mean))])
        for k in range(len(mean)):
            q = np.nonzero(of == k)[0]
            if not len(q):
                continue
            # As wide as the group is, on the mean over the ways it can be seen.
            wide = 2 * float(np.sqrt(np.mean(np.sum((at[q] - mean[k]) ** 2, 1)) * 0.9 + np.mean(side[q] / 2) ** 2))
            face = unit(np.sum([own[i]["normal"] for i in q], 0) + 1e-6)
            out.append(card(r, mean[k], face, min(wide * 1.14, 3.5), m))
    return out


def card(r, center, face, side, mass):
    """A square of leaves about `center`, facing about `face`, turned any way in its plane."""
    n = unit(face + r.normal(0, 0.42, 3))
    t = unit(np.cross(n, unit(r.normal(0, 1, 3))))
    b = np.cross(n, t)
    half = side / 2
    corner = [(-half, -half), (half, -half), (half, half), (-half, half)]
    return {
        "center": center, "normal": n, "mass": mass, "side": side, "tile": int(r.integers(TILES)),
        "at": np.array([center + t * x + b * y for x, y in corner]),
        "hue": float(r.uniform(-1, 1)), "value": float(r.uniform(-1, 1)), "phase": float(r.random()),
    }


def buried(tree, p, own, depth):
    for m, mass in enumerate(tree.masses):
        if m != own:
            e, _ = ellipse(mass, tree.habit, p)
            if float(e @ e) < depth**2:
                return True
    return False


def shade(tree, cs):
    """Per corner of the cards: the shading normal, the color ramp's place, the sky it sees."""
    mid, half = bounds(tree)
    mid = mid - np.array([0, half[1] * 0.35, 0])
    pos = np.array([c["at"] for c in cs])
    own = np.array([tree.masses[c["mass"]].center for c in cs])[:, None]
    rad = np.array([tree.masses[c["mass"]].radius for c in cs])[:, None, None]
    tall = np.array([tree.masses[c["mass"]].tall for c in cs])[:, None, None]
    in_mass = (pos - own + np.array([0, 0.25, 0]) * tall) / np.concatenate([rad, tall, rad], -1)
    in_crown = (pos - mid) / (half * np.array([1, 1.35, 1]))
    nrm = unit(unit(in_mass) * 0.62 + unit(in_crown) * 0.38)
    flat = pos.reshape(-1, 3)
    see = sky(tree, flat, nrm.reshape(-1, 3)).reshape(pos.shape[:2])
    # Dark in the crown's heart, light on top of each mass and at the crown's rim.
    deep = np.clip(np.linalg.norm(in_crown, axis=-1), 0, 1.15)
    ramp = 0.30 + 0.34 * np.clip(in_mass[..., 1], -1, 1) + 0.42 * (deep - 0.62)
    ramp = ramp + np.array([c["value"] for c in cs])[:, None] * 0.07
    return nrm, np.clip(ramp, 0, 1), see
