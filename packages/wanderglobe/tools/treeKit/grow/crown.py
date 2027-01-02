"""The crown: leaf cards on the masses, their light, and how much sky each point of the tree sees.

A card is a square of painted leaves (leafKit.ts). Its shading normal is not its own: it points out
of its mass, bent toward out of the crown, so that light falls on a rounded cushion of leaves and
the cards vanish into it. The engine turns a card seen edge-on toward the eye, so cards lie where
the leaves lie and are never seen as lines.
"""

import numpy as np

from .curves import rng, smooth, unit

#: Each leaf's tiles in the engine's atlas (leafKit.ts LEAF_SHEET).
TILES = {"oak": (0, 1), "broad": (2, 3), "birch": (4, 5), "fir": (6,), "pine": (7,)}
#: The largest side of a card (m): its corner must fit in a byte (export.py REACH).
WIDEST = 3.5
UP = np.array([0, 1.0, 0])
#: A card's leaves fill a disc of this share of its side, and how far two that touch lie over each other (m).
LEAFY, TOUCH = 0.4, 0.16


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


def sky(tree, points, normals, bvh=None):
    """The share of the sky each point sees past the leaves (and the wood): 0 dark, 1 open."""
    dirs = directions(96)
    face = np.maximum(normals @ dirs.T + 0.25, 0)
    # The ground gives a little light back; the sky most.
    glow = np.where(dirs[:, 1] > 0, 0.55 + 0.45 * dirs[:, 1], 0.28 * (1 + dirs[:, 1]))[None]
    clear = np.exp(-tree.habit.dense * through(tree, points, dirs))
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
    if not tree.masses:
        return []
    out = fans(tree, key) if tree.boughs else cushions(tree, key)
    if not tree.boughs:
        out = join(out)
    if form == 1:
        out = gather(tree, out, key)
        if not tree.boughs:
            # The branches are left out: what they carried hangs free. A pine's pads stand apart as they are.
            out = join(out, None if tree.habit.leaf == "pine" else limbs(tree))
    # From the crown's outside in, so that what is drawn first hides the most.
    mid, half = bounds(tree)
    out.sort(key=lambda c: (-round(float(np.linalg.norm((c["center"] - mid) / half)), 6), tuple(np.round(c["center"], 6))))
    return out


def limbs(tree):
    """Points along the wood that the middle form keeps; the thin ends of its limbs are lost there."""
    return np.array([b.curve.at(s)[0] for b in tree.bones if b.kind != "branch" for s in np.linspace(0, 0.75, 24)])


def join(cs, wood=None):
    """Draws in the leaves that hang in the air by themselves until they touch the next ones: up to
    three cards together with no end of wood among them. A mass that stands apart on its limb stays.
    With `wood`, the points of the wood that is drawn, any number together that no wood runs into;
    of more than three the gap is filled instead."""
    for _ in range(6 if wood is None else 12):
        at, r = np.array([c["center"] for c in cs]), LEAFY * np.array([c["side"] for c in cs])
        way = at[None] - at[:, None]
        gap = np.linalg.norm(way, axis=2) - (r[:, None] + r[None])
        group = np.arange(len(cs))
        # Each card takes the least number it can reach through cards that touch.
        while True:
            least = np.where(gap < 0, group[None], len(cs)).min(1)
            if (least == group).all():
                break
            group = least
        sizes = np.bincount(group)
        moved = False
        for g in np.nonzero(sizes)[0]:
            own = group == g
            if g == sizes.argmax():
                continue
            if wood is None:
                stays = sizes[g] > 3 or any(cs[i]["end"] for i in np.nonzero(own)[0])
            else:
                stays = (np.linalg.norm(at[own][:, None] - wood[None], axis=2).min(1) < 0.25 * r[own]).any()
            if stays:
                continue
            i, k = np.unravel_index(np.argmin(np.where(own[:, None] & ~own[None], gap, np.inf)), gap.shape)
            if sizes[g] > 3:
                # Too much of the crown to move: a spray in the gap carries on from one to the other.
                a = cs[i]
                mid = a["center"] + unit(way[i, k]) * (r[i] + gap[i, k] / 2)
                side = (gap[i, k] / 2 + 2 * TOUCH) / LEAFY
                cs.append({**a, "center": mid, "at": mid + (a["at"] - a["center"]) * (side / a["side"]), "side": side})
                moved = True
                break
            step = unit(way[i, k]) * (gap[i, k] + TOUCH)
            for n in np.nonzero(own)[0]:
                cs[n]["center"], cs[n]["at"] = cs[n]["center"] + step, cs[n]["at"] + step
            moved = True
        if not moved:
            break
    return cs


def cushions(tree, key):
    """Leaves on the masses, and round the ends of the wood."""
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
            # On a mass taller than wide it would be a single great leaf in the air.
            loose = i % 5 == 2 and d[1] > -0.2 and (habit.cushion < 1.3 or habit.hang)
            if loose:
                deep, size = r.uniform(0.92, 1.04), size * 0.74
            c = mass.center + d * np.array([mass.radius, mass.tall * (habit.under if d[1] < 0 else 1), mass.radius]) * deep
            if not buried(tree, c, m, 0.6):
                face = unit(d / np.array([mass.radius, mass.tall, mass.radius]))
                out.append(card(r, habit, c, face, size, m, loose=loose))
    # Sprays round the ends of the limbs and branches, so that none shows as a bare point.
    for i, bone in enumerate(tree.bones):
        if bone.mass < 0:
            continue
        r = rng(key, habit.seed, "tuft", i)
        small = min(1, tree.masses[bone.mass].radius / 1.7)
        for s, on in ((1.0, 0.2), (0.84, 0.0)):
            # Under the wood and past its end, where a walker looks from.
            end, way, _ = bone.curve.at(s)
            c = end + way * on + r.normal(0, 0.1, 3) - UP * 0.24 * small
            face = unit(r.normal(0, 1, 3) - UP * 0.9)
            out.append(card(r, habit, c, face, habit.card * r.uniform(0.7, 0.9) * small, bone.mass))
        # And one that hides the end itself from below.
        end, way, _ = bone.curve.at(0.95)
        q = rng(key, habit.seed, "end", i)
        out.append(card(q, habit, end - UP * 0.1, unit(q.normal(0, 0.6, 3) - UP), habit.card * 0.85 * small, bone.mass, end=True))
    return out


def fans(tree, key):
    """A conifer's boughs: one to three overlapping sprays along each, from the bole to the tip, a
    curtain of twigs under some of the long ones, and the leader's shoot."""
    habit = tree.habit
    out = []
    for i, b in enumerate(tree.boughs):
        r = rng(key, habit.seed, "bough", i)
        n = 1 if b.reach < 1.5 else 2 if b.reach < 3.4 else 3
        side = b.reach * (1.12, 0.70, 0.52)[n - 1]
        hue, value, phase = r.uniform(-1, 1), r.uniform(-1, 1), r.random()
        for k in range(n):
            # The last reaches the tip.
            s = (1.02 * b.reach - side / 2) / b.reach * (k + 1) / n if n > 1 else 0.5
            p, way = b.at(s)
            size = side * (1.0 if k == n - 1 else 0.94)
            across = unit(np.cross(way, UP)) + UP * r.uniform(-0.24, 0.24)
            face = unit(np.cross(across, way))
            out.append(card(r, habit, p + UP * 0.03 * k, face, size, b.mass, along=way, hue=hue, value=value, phase=phase, tip=(k + 1) / n))
        if b.drape:
            p, way = b.at(r.uniform(0.52, 0.7))
            down = unit(way * r.uniform(0.7, 1.1) - UP)
            size = min(1.9, b.reach * 0.5)
            face = unit(np.cross(way, UP) * (1 if r.random() < 0.5 else -1) + b.out * r.uniform(-0.5, 0.5))
            out.append(card(r, habit, p + down * size * 0.36, face, size, b.mass, along=down, hue=hue, value=value - 0.4, phase=phase, tip=0.55))
    end = tree.bones[1].curve.at(1)[0]
    r = rng(key, habit.seed, "shoot")
    for k in range(3):
        a = 2.1 * k + r.uniform(0, 1)
        out.append(card(r, habit, end + UP * 0.12, np.array([np.cos(a), 0, np.sin(a)]), 1.15, len(tree.masses) - 1, along=UP, tip=0.9))
    return out


def gather(tree, near, key):
    """The near form's cards gathered by neighbors, mass by mass, into fewer and larger ones, so
    that the middle form has the same outline."""
    habit = tree.habit
    out = []
    near = [c for c in near if not c["end"]]
    # A storey of boughs is thin: a few of them together are gathered as one.
    of = [c["mass"] for c in near]
    if tree.boughs:
        of = [m // 2 for m in of]
    for m in sorted(set(of)):
        own = [c for c, q in zip(near, of) if q == m]
        r = rng(key, habit.seed, "gather", m)
        at = np.array([c["center"] for c in own])
        side = np.array([c["side"] for c in own])
        n = min(max(2, int(round(len(own) / habit.gather))), len(own))
        # Seeds far from each other, then a few rounds of nearest means. A card that stands out of
        # its mass is no seed: alone it would be a tuft in the air.
        calm = [i for i, c in enumerate(own) if not c["loose"]] or list(range(len(own)))
        seeds = [calm[int(np.argmax(np.linalg.norm(at[calm] - at.mean(0), axis=1)))]]
        while len(seeds) < min(n, len(calm)):
            far = np.min([np.linalg.norm(at[calm] - at[s], axis=1) for s in seeds], 0)
            seeds.append(calm[int(np.argmax(far))])
        mean = at[seeds]
        for _ in range(8):
            to = np.argmin(np.linalg.norm(at[:, None] - mean[None], axis=2), 1)
            mean = np.array([at[to == k].mean(0) if (to == k).any() else mean[k] for k in range(len(mean))])
        for k in range(len(mean)):
            q = np.nonzero(to == k)[0]
            if not len(q):
                continue
            # As wide as the group is, on the mean over the ways it can be seen.
            wide = 2 * float(np.sqrt(np.mean(np.sum((at[q] - mean[k]) ** 2, 1)) * 0.9 + np.mean(side[q] / 2) ** 2))
            face = unit(np.sum([own[i]["normal"] for i in q], 0) + 1e-6)
            c = mean[k]
            mass = own[int(q[0])]["mass"]
            if len(q) == 1 and not tree.boughs:
                c = c + (tree.masses[mass].center - c) * 0.18
            more = {}
            if own[int(q[0])]["along"] is not None:
                w = side[q][:, None]
                more = {"along": unit(np.sum([own[i]["along"] for i in q] * w, 0) + 1e-6), "tip": float(np.mean([own[i]["tip"] for i in q]))}
            hue, value = (float(np.mean([own[i][v] for i in q])) for v in ("hue", "value"))
            out.append(card(r, habit, c, face, min(wide * 1.14, WIDEST), mass, hue=hue, value=value, **more))
    return out


def card(r, habit, center, face, side, mass, along=None, hue=None, value=None, phase=None, tip=0.5, loose=False, end=False):
    """A square of leaves about `center`, facing about `face`. Its leaves lie any way in its plane;
    a bough's point `along` it, and hanging twigs down."""
    if along is not None:
        b = unit(along)
        n = unit(face - b * float(face @ b))
        t = np.cross(b, n)
    elif habit.hang:
        n = unit((face + r.normal(0, 0.5, 3)) * (1, 0.25, 1) + 1e-6)
        b = unit(UP + r.normal(0, 0.13, 3))
        b = unit(b - n * float(b @ n))
        t = np.cross(b, n)
    else:
        n = unit(face + r.normal(0, 0.42, 3))
        t = unit(np.cross(n, unit(r.normal(0, 1, 3))))
        b = np.cross(n, t)
    half = side / 2
    corner = [(-half, -half), (half, -half), (half, half), (-half, half)]
    tiles = TILES[habit.leaf]
    own = r.uniform(-1, 1, 2)
    return {
        "center": center, "normal": n, "mass": mass, "side": side, "tile": int(tiles[int(r.integers(len(tiles)))]),
        "at": np.array([center + t * x + b * y for x, y in corner]), "along": along, "tip": tip, "loose": loose, "end": end,
        "hue": float(own[0] if hue is None else hue), "value": float(own[1] if value is None else value),
        "phase": float(r.random() if phase is None else phase),
    }


def buried(tree, p, own, depth):
    for m, mass in enumerate(tree.masses):
        if m != own:
            e, _ = ellipse(mass, tree.habit, p)
            if float(e @ e) < depth**2:
                return True
    return False


def tint(cs):
    """Each card's hue: a slow drift through the crown and a little of its own, so that neighbors
    match and no spray stands off its mass."""
    p = np.array([c["center"] for c in cs])
    drift = np.sin(p @ (0.55, 0.38, -0.31) + 0.6) + np.sin(p @ (-0.29, 0.33, 0.61) + 2.1)
    return 0.27 * drift + 0.2 * np.array([c["hue"] for c in cs])


def shade(tree, cs):
    """Per corner of the cards: the shading normal, the color ramp's place, the sky it sees."""
    mid, half = bounds(tree)
    pos = np.array([c["at"] for c in cs])
    value = np.array([c["value"] for c in cs])[:, None]
    if tree.boughs:
        return needles(tree, cs, pos, mid, value)
    mid = mid - np.array([0, half[1] * 0.35, 0])
    own = np.array([tree.masses[c["mass"]].center for c in cs])[:, None]
    rad = np.array([tree.masses[c["mass"]].radius for c in cs])[:, None, None]
    tall = np.array([tree.masses[c["mass"]].tall for c in cs])[:, None, None]
    in_mass = (pos - own + np.array([0, 0.25, 0]) * tall) / np.concatenate([rad, tall, rad], -1)
    in_crown = (pos - mid) / (half * np.array([1, 1.35, 1]))
    nrm = unit(unit(in_mass) * 0.62 + unit(in_crown) * 0.38)
    see = sky(tree, pos.reshape(-1, 3), nrm.reshape(-1, 3)).reshape(pos.shape[:2])
    # Dark in the crown's heart, light on top of each mass and at the crown's rim.
    deep = np.clip(np.linalg.norm(in_crown, axis=-1), 0, 1.15)
    ramp = 0.30 + 0.34 * np.clip(in_mass[..., 1], -1, 1) + 0.42 * (deep - 0.62) + value * 0.05
    return nrm, np.clip(ramp, 0, 1), see


def needles(tree, cs, pos, mid, value):
    """The same for boughs: they face up and out of the bole, dark at their foot, light at the tip."""
    lead = np.concatenate([tree.bones[0].curve.sample(60)[0], tree.bones[1].curve.sample(60)[0]])
    axis = lead[np.argmin(np.abs(pos[..., 1, None] - lead[:, 1]), -1)]
    out = (pos - axis) * (1, 0, 1)
    far = np.linalg.norm(out, axis=-1)
    reach = np.array([tree.masses[c["mass"]].radius for c in cs])[:, None]
    s = np.clip(far / np.maximum(reach, 0.3), 0, 1.1)
    along = np.array([c["along"] for c in cs])[:, None]
    # A bough's two halves lean apart, as a ridge does.
    center = np.array([c["center"] for c in cs])[:, None]
    ridge = (pos - center) * (1, 0, 1)
    nrm = unit(unit(out + 1e-4) * (0.35 + 0.75 * s[..., None]) + UP * 0.72 + unit(ridge + 1e-4) * 0.22 + along * 0.12)
    see = sky(tree, pos.reshape(-1, 3), nrm.reshape(-1, 3)).reshape(pos.shape[:2])
    see = see * (0.42 + 0.58 * smooth(0.05, 0.75, s))
    ramp = 0.05 + 0.66 * s**1.4 + value * 0.09
    return nrm, np.clip(ramp, 0, 1), see
