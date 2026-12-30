"""A habit grown into curves (bole, leader, limbs, branches) and leaf masses.

The masses are laid out first, as a painter would: each limb gets one at its tip and more beside
its outer half, they push each other apart until they only touch, and the branches then grow to
them. So no branch ends in the air and no mass floats.
"""

from dataclasses import dataclass

import numpy as np

from .curves import Curve, rng, smooth, unit


@dataclass
class Bone:
    curve: Curve
    #: bole, leader, limb or branch.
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
class Tree:
    habit: object
    bones: list
    masses: list


def grow(habit, key):
    bones, masses = [], []
    bole = np.array([(0.0, y, 0.0) for y, _ in habit.bole])
    draw = rng(key, habit.seed, "bole")
    # The bole leans and turns a little on its way up.
    lean = draw.uniform(0, 2 * np.pi)
    for i, (y, _) in enumerate(habit.bole):
        s = y / habit.bole[-1][0]
        bole[i, 0] += 0.16 * np.sin(np.pi * s) * np.cos(lean)
        bole[i, 2] += 0.16 * np.sin(np.pi * s) * np.sin(lean)
    bole[-1, 0], bole[-1, 2] = habit.leader[0][0], habit.leader[0][2]
    bones.append(Bone(Curve(bole, [r for _, r in habit.bole]), "bole", -1, 0, 0))
    lead = Curve([j[:3] for j in habit.leader], [j[3] for j in habit.leader])
    bones.append(Bone(lead, "leader", 0, 1, 0.5, 0))
    masses.append(Mass(np.array(habit.leader[-1][:3]) + (0, habit.leader_mass * 0.35, 0), habit.leader_mass, 1, 0.5))

    trunk_top = habit.bole[-1][0]
    lead_top = habit.leader[-1][1]
    for k, tier in enumerate(habit.tiers):
        for i in range(tier.limbs):
            r = rng(key, habit.seed, "limb", k, i)
            turn = np.radians(tier.turn + 360 / tier.limbs * (i + r.uniform(-0.14, 0.14)))
            out = np.array([np.cos(turn), 0, np.sin(turn)])
            side = np.array([-out[2], 0, out[0]])
            y0, reach, y1 = r.uniform(*tier.leave), r.uniform(*tier.reach), r.uniform(*tier.tip)
            girth, arch = r.uniform(*tier.girth), r.uniform(*tier.arch) * reach
            if y0 <= trunk_top:
                parent, share = 0, y0 / trunk_top
            else:
                parent, share = 1, (y0 - trunk_top) / (lead_top - trunk_top)
            root = bones[parent].curve.at(share)[0]
            tip = out * reach + np.array([0, y1, 0])
            joints, radii = [root], [girth * 1.08]
            hand = 1 if r.random() < 0.5 else -1
            shares = (0.22, 0.48, 0.75, 1.0)
            chord = np.linalg.norm(tip - root)
            for j, s in enumerate(shares):
                p = root + (tip - root) * s
                # A heavy limb leaves steeply, bows under its load and turns up at the tip.
                p[1] += arch * np.sin(np.pi * s) * 2 + chord * 0.05 * np.sin(2 * np.pi * s)
                if s < 1:
                    kink = habit.crook * chord * (0.6 + 0.8 * r.random()) * (0.55 if j == 0 else 1)
                    p = p + side * hand * kink
                    p[1] += r.uniform(-0.5, 0.5) * habit.crook * chord
                    hand = -hand
                joints.append(p)
                radii.append(girth * (1 - s) ** 0.62 * (1 - 0.12) + 0.035)
            bone = len(bones)
            phase = r.random()
            bones.append(Bone(Curve(joints, radii), "limb", parent, share, phase, len(masses)))
            rad = r.uniform(*tier.mass)
            masses.append(Mass(tip + np.array([0, rad * 0.16, 0]) + out * rad * 0.05, rad, bone, phase))
            for m in range(tier.side):
                q = rng(key, habit.seed, "mass", k, i, m)
                rad = q.uniform(*tier.side_mass)
                s = (0.80, 0.62, 0.42)[m % 3] + q.uniform(-0.05, 0.05)
                p = bones[bone].curve.at(s)[0]
                sign = (1, -1, 1 if q.random() < 0.5 else -1)[m % 3]
                c = p + side * sign * q.uniform(*tier.aside) * (1 if m < 2 else 0.45)
                c = c + np.array([0, q.uniform(0.7, 1.5) * (1 if m < 2 else 1.9), 0])
                masses.append(Mass(c, rad, bone, phase))
    part(bones, masses, habit)
    for m, mass in enumerate(masses):
        if not any(b.mass == m for b in bones):
            bones.append(branch(bones, mass, m, key, habit))
    return Tree(habit, bones, masses)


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
    squash = np.array([1, 1 / 0.8, 1])
    for _ in range(80):
        for i in range(len(masses)):
            for j in range(i):
                a, b = masses[i], masses[j]
                d = (a.center - b.center) * squash
                dist = np.linalg.norm(d)
                want = (a.radius + b.radius) * 0.74
                if dist >= want:
                    continue
                push = unit(d) / squash * (want - dist) * 0.25
                wa, wb = (0.15 if i in tips else 1), (0.15 if j in tips else 1)
                a.center = a.center + push * wa
                b.center = b.center - push * wb
        for i, m in enumerate(masses):
            low = habit.clear + m.tall * 1.1
            if i not in tips:
                line = lines[m.limb]
                near = np.argmin(np.hypot(line[:, 0] - m.center[0], line[:, 2] - m.center[2]))
                low = max(low, line[near, 1] + m.tall * 0.75)
            if m.center[1] < low:
                m.center[1] += (low - m.center[1]) * 0.5


def branch(bones, mass, m, key, habit):
    """A branch from the mass's own limb to the mass: off the limb forward, then up into it."""
    r = rng(key, habit.seed, "branch", m)
    limb = bones[mass.limb]
    foot = mass.center - np.array([0, mass.tall * 0.12, 0])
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
    girth = min(rad * 0.7, 0.07 + 0.045 * dist)
    side = unit(np.cross(way, [0, 1, 0]) + 1e-6)
    joints = [
        p,
        p + unit(unit(way) * 0.8 + d * 0.35) * dist * 0.36 + side * r.uniform(-0.05, 0.05) * dist,
        p + way * 0.72 + side * r.uniform(-0.05, 0.05) * dist + np.array([0, -0.05 * dist, 0]),
        foot,
    ]
    return Bone(Curve(joints, [girth, girth * 0.85, girth * 0.6, 0.015]), "branch", mass.limb, s, mass.phase, m)


def bole_radius(habit, theta, y):
    """The bole's radius toward `theta` at height `y`: its taper, its roots, a slow bulge."""
    ys, rs = [h for h, _ in habit.bole], [r for _, r in habit.bole]
    base = np.interp(y, ys, rs)
    out = np.zeros_like(theta)
    for angle, far in habit.roots:
        d = np.abs((theta - np.radians(angle) + np.pi) % (2 * np.pi) - np.pi)
        # A buttress: a ridge up the bole that widens downward and runs out into the ground.
        width = 0.27 + 0.13 * smooth(0.0, 2.2, y)
        rise = np.exp(-np.maximum(y, -0.9) / 0.62)
        out = out + far * 0.8 * np.exp(-((d / width) ** 2)) * np.minimum(rise, 2.2)
    knots = 0.03 * np.sin(3 * theta + 1.7 * y) + 0.02 * np.sin(5 * theta - 2.3 * y)
    return base + out + knots
