"""What makes a kind itself, as data. Lengths in meters, angles in degrees, y up, the foot at 0.

A tree is a bole, a leader that carries it on, and tiers of limbs. Each limb runs out to a leaf
mass and carries more masses beside it. The masses are the crown: soft, flattened cushions of
leaves with sky between them. Another kind, or another age of a kind, is another entry here.
"""

from dataclasses import dataclass, field


@dataclass(frozen=True)
class Tier:
    """Limbs of one storey. Pairs are ranges a limb draws from."""

    limbs: int
    #: Where round the trunk the first limb stands; the others follow at even turns.
    turn: float
    #: Height at which a limb leaves the trunk, how far out its tip lies and how high.
    leave: tuple
    reach: tuple
    tip: tuple
    #: Radius at the trunk.
    girth: tuple
    #: How far the limb arches over its chord (+) or hangs under it (-), as a share of its reach.
    arch: tuple
    #: Leaf masses: radius of the tip's, how many more, their radius, and how far aside they stand.
    mass: tuple
    side: int
    side_mass: tuple
    aside: tuple


@dataclass(frozen=True)
class Habit:
    #: The kind's bark layer in the engine (forestKit.ts BARK) and leaf (leafKit.ts).
    bark: str
    leaf: str
    #: (height, radius) of the bole from the ground to its fork.
    bole: tuple
    #: The leader's joints over the fork: (x, y, z, radius); the last carries a mass.
    leader: tuple
    leader_mass: float
    tiers: tuple
    #: Buttresses: (angle, how far it reaches at the ground).
    roots: tuple
    #: Sideways kinks of a limb, as a share of its length: an oak's elbows.
    crook: float
    #: A mass's height as a share of its radius, and how flat its underside is (1 a full ball).
    cushion: float = 0.7
    under: float = 0.45
    #: How the wood may be drawn: triangles of the skin near and middle.
    skin: tuple = (640, 142)
    #: Cards per square meter of a mass's radius squared and their side (m), and how many of them
    #: one card of the middle form stands for.
    cards: float = 2.0
    card: float = 1.92
    gather: float = 2.45
    #: Free of leaves: the walker's headroom under the crown.
    clear: float = 2.9
    seed: int = 1


@dataclass(frozen=True)
class Kind:
    id: str
    forms: dict = field(default_factory=dict)


#: A grown oak: a short thick bole on roots that grip, limbs wide and crooked, the lowest running
#: out nearly level, a crown wider than tall.
OAK_GROWN = Habit(
    bark="furrowed",
    leaf="oak",
    bole=((0.0, 1.12), (0.6, 0.99), (1.3, 0.86), (2.0, 0.80), (2.8, 0.88), (3.5, 0.81)),
    leader=((0.12, 3.5, -0.05, 0.66), (-0.40, 5.6, 0.35, 0.48), (0.30, 8.0, 0.15, 0.33), (0.05, 10.9, -0.30, 0.15)),
    leader_mass=2.3,
    tiers=(
        Tier(4, 15, (2.5, 3.2), (6.0, 7.4), (5.2, 6.6), (0.42, 0.50), (0.05, 0.11), (1.9, 2.4), 2, (1.3, 2.1), (1.9, 2.7)),
        Tier(3, 62, (3.5, 4.5), (4.6, 5.8), (8.0, 9.4), (0.34, 0.42), (-0.02, 0.06), (2.1, 2.6), 3, (1.3, 2.2), (1.9, 2.6)),
        Tier(3, 20, (5.4, 7.0), (2.4, 3.3), (10.6, 11.9), (0.21, 0.26), (-0.04, 0.03), (1.8, 2.4), 0, (1.6, 1.9), (1.8, 2.2)),
    ),
    roots=((8, 1.15), (84, 0.8), (150, 1.25), (226, 0.95), (296, 1.1)),
    crook=0.036,
    seed=7,
)

KINDS = {
    "oak": Kind("oak", {"grown": OAK_GROWN}),
}
