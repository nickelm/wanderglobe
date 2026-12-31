"""A habit grown into curves (bole, leader, limbs, branches) and leaf masses.

The masses are laid out first, as a painter would: each limb gets one at its tip and more beside
its outer half, they push each other apart until they only touch, and the branches then grow to
them. So no branch ends in the air and no mass floats. A conifer's boughs stand in storeys instead,
and a mass is the space a storey fills.
"""

from dataclasses import dataclass, field

import numpy as np

from .curves import Curve, rng, smooth, unit


@dataclass
class Bone:
    curve: Curve
    #: bole, leader, limb or branch; a snag is a limb that has died.
    kind: str
    #: Index of the bone it grows from and the share along it; -1 for the bole.
    parent: int
    at: float
    #: The wind's phase, shared by a limb and all it carries (0..1).
    phase: float
    #: The mass it feeds, or -1.
    mass: int = -1


@dataclass
class Mass:
    center: np.ndarray
    radius: float
    #: The limb that carries it (bone index).
    limb: int
    phase: float
    #: Its half height.
    tall: float = 0.0


@dataclass
class Bough:
    """A conifer's: from the bole `out`ward, sinking on its way."""

    root: np.ndarray
    out: np.ndarray
    reach: float
    rise: float
    sink: float
    mass: int
    phase: float
    drape: bool

    def at(self, s):
        """The point and the direction at share `s` of its reach."""
        p = self.root + self.reach * (self.out * s + np.array([0, self.rise * s - self.sink * s * s, 0]))
        return p, unit(self.out + np.array([0, self.rise - 2 * self.sink * s, 0]))


@dataclass
class Tree:
    habit: object
    bones: list
    masses: list
    boughs: list = field(default_factory=list)

    @property
    def top(self):
        """The height of its leaves, or of its wood if it has none."""
        if self.masses:
            return max(m.center[1] + m.tall for m in self.masses)
        return max(b.curve.p[:, 1].max() for b in self.bones)


def grow(habit, key):
    bones, masses = [], []
    ys = np.array([y for y, _ in habit.bole], float)
    s = ys / ys[-1]
    draw = rng(key, habit.seed, "bole")
    # The bole bows a little on its way up, and leans to where the leader takes it on.
    lean, bow = draw.uniform(0, 2 * np.pi), 0.045 * ys[-1]
    x = habit.leader[0][0] * s**1.5 + bow * np.sin(np.pi * s) * np.cos(lean)
    z = habit.leader[0][2] * s**1.5 + bow * np.sin(np.pi * s) * np.sin(lean)
    bones.append(Bone(Curve(np.stack([x, ys, z], 1), [r for _, r in habit.bole]), "bole", -1, 0, 0))
    for joints, mass in ((habit.leader, habit.leader_mass), *habit.stems):
        curve = Curve([j[:3] for j in joints], [j[3] for j in joints])
        bones.append(Bone(curve, "leader", 0, 1, 0.5, len(masses) if mass else -1))
        if mass:
            masses.append(Mass(np.array(joints[-1][:3]) + (0, mass * habit.cushion * 0.5, 0), mass, len(bones) - 1, 0.5))
    if habit.whorls:
        return Tree(habit, bones, *whorls(habit, key, bones))

    for k, tier in enumerate(habit.tiers):
        for i in range(tier.limbs):
            limb(bones, masses, habit, key, k, tier, i)
    for i, snag in enumerate(habit.snags):
        dead(bones, habit, key, i, snag)
    part(bones, masses, habit)
    for m, mass in enumerate(masses):
        if not any(b.mass == m for b in bones):
            bones.append(branch(bones, mass, m, key, habit))
    return Tree(habit, bones, masses)


def stem_at(bones, habit, y, i):
    """Where at height `y` a limb leaves: the bole, or above it the leader or, by turns, another stem."""
    top = habit.bole[-1][0]
    if y <= top:
        return 0, y / top
    up = [b for b, bone in enumerate(bones) if bone.kind == "leader" and bone.curve.p[-1, 1] > y + 0.2]
    b = up[i % len(up)] if up else 1
    p = bones[b].curve.sample(60)[0]
    return b, float(np.argmin(np.abs(p[:, 1] - y)) / 59)


def limb(bones, masses, habit, key, k, tier, i):
    r = rng(key, habit.seed, "limb", k, i)
    turn = np.radians(tier.turn + 360 / tier.limbs * (i + r.uniform(-0.14, 0.14)))
    out = np.array([np.cos(turn), 0, np.sin(turn)])
    side = np.array([-out[2], 0, out[0]])
    y0, reach, y1 = r.uniform(*tier.leave), r.uniform(*tier.reach), r.uniform(*tier.tip)
    girth, arch = r.uniform(*tier.girth), r.uniform(*tier.arch) * reach
    parent, share = stem_at(bones, habit, y0, i)
    root = bones[parent].curve.at(share)[0]
    # A limb of a stem beside the foot reaches from there.
    tip = root * (1, 0, 1) + out * reach + np.array([0, y1, 0]) if parent > 1 else out * reach + np.array([0, y1, 0])
    way, push = np.radians(habit.wind[0]), habit.wind[1]
    lee = np.array([np.cos(way), 0, np.sin(way)])
    if push:
        # Against the wind limbs stay short and bend back; with it they stream out.
        tip = root * (1, 0, 1) + out * reach * (1 + 0.5 * push * float(out @ lee)) + lee * push * reach + np.array([0, y1, 0])
    rad = r.uniform(*tier.mass)
    joints, radii = [root], [girth * 1.08]
    hand = 1 if r.random() < 0.5 else -1
    chord = np.linalg.norm(tip - root)
    for s in (0.22, 0.48, 0.75, 1.0):
        p = root + (tip - root) * s
        # A heavy limb leaves steeply, bows under its load and turns up into its leaves at the tip.
        p[1] += arch * np.sin(np.pi * s) * 2.2 * (1 - 0.8 * s**3) + chord * 0.05 * np.sin(2 * np.pi * s)
        if s < 1:
            kink = habit.crook * chord * (0.6 + 0.8 * r.random()) * (0.55 if s < 0.3 else 1)
            p = p + side * hand * kink
            p[1] += r.uniform(-0.5, 0.5) * habit.crook * chord - (0.16 * rad if s > 0.7 else 0)
            hand = -hand
        joints.append(p)
        radii.append(girth * (1 - s) ** 0.72 * 0.88 + 0.016)
    bone = len(bones)
    phase = r.random()
    bones.append(Bone(Curve(joints, radii), "limb", parent, share, phase, len(masses)))
    masses.append(Mass(tip + np.array([0, rad * 0.06, 0]) + out * rad * 0.05, rad, bone, phase))
    for m in range(tier.side):
        q = rng(key, habit.seed, "mass", k, i, m)
        rad = q.uniform(*tier.side_mass)
        s = (0.80, 0.62, 0.42)[m % 3] + q.uniform(-0.05, 0.05)
        p = bones[bone].curve.at(s)[0]
        sign = (1, -1, 1 if q.random() < 0.5 else -1)[m % 3]
        c = p + side * sign * q.uniform(*tier.aside) * (1 if m < 2 else 0.45)
        c = c + np.array([0, q.uniform(0.7, 1.5) * (1 if m < 2 else 1.9), 0]) * min(1, tier.aside[1] / 2)
        masses.append(Mass(c, rad, bone, phase))


def dead(bones, habit, key, i, snag):
    """A dead limb: bare, crooked, with a fork or two, and broken off."""
    r = rng(key, habit.seed, "snag", i)
    y0, turn, reach, rise, girth = snag
    turn = np.radians(turn)
    out = np.array([np.cos(turn), 0, np.sin(turn)])
    side = np.array([-out[2], 0, out[0]])
    parent, share = stem_at(bones, habit, y0, 0)
    root = bones[parent].curve.at(share)[0]
    tip = root + out * reach + np.array([0, rise, 0])
    chord = np.linalg.norm(tip - root)
    joints, radii, hand = [root], [girth * 1.05], 1 if r.random() < 0.5 else -1
    for s in (0.3, 0.58, 0.82, 1.0):
        p = root + (tip - root) * s + side * hand * chord * 0.055 * r.uniform(0.6, 1.3) * (s < 1)
        p[1] += r.uniform(-0.04, 0.07) * chord * (s < 1)
        joints.append(p)
        radii.append(girth * (1 - 0.72 * s))
        hand = -hand
    phase, b = r.random(), len(bones)
    bones.append(Bone(Curve(joints, radii), "limb", parent, share, phase))
    for s, sign in ((0.55, 1), (0.8, -1), (0.96, 1))[: 3 if reach > 2 else 1]:
        p, d, rad = bones[b].curve.at(s)
        far = chord * r.uniform(0.24, 0.4)
        way = unit(d * 0.75 + side * sign * 0.8 + np.array([0, r.uniform(0.2, 0.8), 0]))
        bend = unit(way + np.array([0, 0.5, 0]))
        joints = [p, p + way * far * 0.5, p + way * far * 0.5 + bend * far * 0.5]
        bones.append(Bone(Curve(joints, [rad * 0.62, rad * 0.42, 0.012]), "branch", b, s, phase))


def whorls(habit, key, bones):
    """The boughs of a conifer, storey over storey, and the masses they fill."""
    w = habit.whorls
    boughs, masses = [], []
    lead = bones[1].curve.sample(200)[0]
    base = bones[0].curve.sample(60)[0]
    axis = np.concatenate([base, lead])
    shares, reaches = zip(*w.outline)
    y, k, turn = w.low, 0, 0.0
    while y < w.top:
        up = (y - w.low) / (w.top - w.low)
        apart = w.apart[0] + (w.apart[1] - w.apart[0]) * up
        r = rng(key, habit.seed, "whorl", k)
        n = int(round(w.boughs[0] + (w.boughs[1] - w.boughs[0]) * up))
        full = float(np.interp(up, shares, reaches))
        # Storeys differ: one reaches further than the next, so that the outline steps.
        full *= 1 + w.ragged * 0.55 * (1 if k % 2 else -1) * (1 - up) + w.ragged * r.uniform(-0.4, 0.4)
        m = len(masses)
        reach = []
        for i in range(n):
            a = turn + 2 * np.pi * (i + r.uniform(-0.22, 0.22)) / n
            far = full * (1 + w.ragged * r.uniform(-1, 0.7))
            missing = r.random() < w.gaps * (1 - 0.7 * up)
            q = r.uniform(-1, 1, 3)
            if missing or far < 0.25:
                continue
            foot = y + q[0] * apart * 0.3
            root = axis[int(np.argmin(np.abs(axis[:, 1] - foot)))]
            rise = np.tan(np.radians(w.rise[0] + (w.rise[1] - w.rise[0]) * up + q[1] * 7))
            sink = (w.sink[0] + (w.sink[1] - w.sink[0]) * up) * (1 + 0.3 * q[2])
            out = np.array([np.cos(a), 0, np.sin(a)])
            boughs.append(Bough(root, out, far, float(rise), float(sink), m, r.random(), far > 1.7 and r.random() < w.drape))
            reach.append(boughs[-1])
        if reach:
            tips = np.array([b.at(1)[0] for b in reach])
            c = axis[int(np.argmin(np.abs(axis[:, 1] - y)))]
            low = min(tips[:, 1].min(), y)
            masses.append(Mass(np.array([c[0], (y + low) / 2 + 0.1, c[2]]), max(b.reach for b in reach) * 0.94, 1, 0.5, (y - low) / 2 + apart * 0.42))
        turn += np.pi * (3 - 5**0.5)
        y += apart
        k += 1
    # The leader's own shoot.
    end = lead[-1]
    masses.append(Mass(end - (0, 0.1, 0), 0.45, 1, 0.5, 0.75))
    return masses, boughs


def part(bones, masses, habit):
    """Push masses apart until neighbors only lean on each other; the limbs' tips hold their place,
    the others stay over their limb, for a branch grows up into its leaves."""
    lines = {}
    for mass in masses:
        mass.tall = mass.radius * habit.cushion
        lines.setdefault(mass.limb, bones[mass.limb].curve.sample(30)[0])
    tips = set()
    seen = set()
    for i, m in enumerate(masses):
        if m.limb not in seen:
            tips.add(i)
            seen.add(m.limb)
    hold = [0.0 if bones[m.limb].kind == "leader" else 0.15 if i in tips else 1 for i, m in enumerate(masses)]
    squash = np.array([1, min(1, 0.7 / habit.cushion) / 0.8, 1])
    for _ in range(80):
        for i in range(len(masses)):
            for j in range(i):
                a, b = masses[i], masses[j]
                d = (a.center - b.center) * squash
                dist = np.linalg.norm(d)
                want = (a.radius + b.radius) * habit.apart
                if dist >= want:
                    continue
                push = unit(d) / squash * (want - dist) * 0.25
                wa, wb = hold[i], hold[j]
                a.center = a.center + push * wa
                b.center = b.center - push * wb
        for i, m in enumerate(masses):
            low = habit.clear + m.tall * 1.1
            if i not in tips:
                line = lines[m.limb]
                near = np.argmin(np.hypot(line[:, 0] - m.center[0], line[:, 2] - m.center[2]))
                low = max(low, line[near, 1] + m.tall * 0.6)
            if m.center[1] < low and hold[i]:
                m.center[1] += (low - m.center[1]) * 0.5
    # A limb whose tip was pushed out of its leaves is drawn after them.
    for i in sorted(tips):
        m, c = masses[i], bones[masses[i].limb].curve
        if bones[m.limb].kind != "limb":
            continue
        # The whole outer half follows, so that no elbow is left at the last joint.
        go = (m.center - np.array([0, m.tall * 0.1, 0]) - c.p[-1]) * 0.7
        c.p = c.p + go * (np.linspace(0, 1, len(c.p)) ** 1.6)[:, None]
        bones[m.limb].curve = Curve(c.p, c.r)


def branch(bones, mass, m, key, habit):
    """A branch from the mass's own limb to the mass: off the limb forward, then up into it."""
    r = rng(key, habit.seed, "branch", m)
    limb = bones[mass.limb]
    foot = mass.center - np.array([0, mass.tall * 0.1, 0])
    best = None
    for s in np.linspace(0.25, 0.9, 27):
        p, d, rad = limb.curve.at(s)
        way = foot - p
        dist = np.linalg.norm(way)
        # Near, and leaving forward rather than back along the limb.
        cost = dist * (1.25 - 0.55 * float(d @ way) / max(dist, 1e-6))
        if best is None or cost < best[0]:
            best = (cost, s, p, d, rad)
    _, s, p, d, rad = best
    way = foot - p
    dist = np.linalg.norm(way)
    girth = min(rad * 0.72, 0.05 + 0.04 * dist)
    side = unit(np.cross(way, [0, 1, 0]) + 1e-6)
    bend = side * r.uniform(-0.1, 0.1) * dist
    # It leaves with the limb, sags a little and turns up.
    joints = [
        p,
        p + unit(unit(way) * 0.7 + d * 0.6) * dist * 0.34 + bend * 0.6,
        p + way * 0.7 + bend + np.array([0, -0.08 * dist, 0]),
        foot,
    ]
    return Bone(Curve(joints, [girth, girth * 0.8, girth * 0.5, 0.01]), "branch", mass.limb, s, mass.phase, m)


def bole_radius(habit, theta, y):
    """The bole's radius toward `theta` at height `y`: its taper, its roots, a slow bulge."""
    ys, rs = [h for h, _ in habit.bole], [r for _, r in habit.bole]
    base = np.interp(y, ys, rs)
    out = np.zeros_like(theta)
    for angle, far in habit.roots:
        d = np.abs((theta - np.radians(angle) + np.pi) % (2 * np.pi) - np.pi)
        # A buttress: a ridge up the bole that widens downward and runs out into the ground.
        width = 0.27 + 0.13 * smooth(0.0, 3.5 * habit.flare, y)
        rise = np.exp(-np.maximum(y, -0.9) / habit.flare)
        out = out + far * 0.8 * np.exp(-((d / width) ** 2)) * np.minimum(rise, 2.2)
    k = habit.knots
    return base + out + k * np.sin(3 * theta + 1.7 * y) + k * 0.67 * np.sin(5 * theta - 2.3 * y)
