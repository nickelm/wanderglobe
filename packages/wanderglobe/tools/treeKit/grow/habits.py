"""What a habit is made of. Lengths in meters, angles in degrees, y up, the foot at 0. The kinds
and their shapes, which are nothing but such numbers, are in kinds.py.

A tree is a bole, a leader that carries it on, and either tiers of limbs, each running out to a leaf
mass and carrying more masses beside it, or whorls of boughs from the foot to the top. The masses are
the crown: soft cushions of leaves with sky between them.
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
    side: int = 0
    side_mass: tuple = (1.0, 1.0)
    aside: tuple = (1.0, 1.0)


@dataclass(frozen=True)
class Whorls:
    """A conifer's boughs: storeys of them round one straight bole, each a flat spray of needles."""

    #: The lowest storey and the last, and how far apart they stand below and above.
    low: float
    top: float
    apart: tuple
    #: Boughs a storey, below and above.
    boughs: tuple
    #: The crown's outline: (share of the way up, how far a bough reaches there).
    outline: tuple
    #: The angle at which a bough leaves the bole, below and above, and how far it sinks on its way
    #: out, as a share of its reach, below and above.
    rise: tuple
    sink: tuple
    #: How unlike the boughs of a storey are (0 all alike), and the share of them that is missing.
    ragged: float = 0.15
    gaps: float = 0.0
    #: The share of the long boughs with a curtain of twigs under them.
    drape: float = 0.5


@dataclass(frozen=True)
class Habit:
    #: The kind's bark layer in the engine (forestKit.ts BARK) and leaf (leafKit.ts LEAF_SHEET).
    bark: str
    leaf: str
    #: (height, radius) of the bole from the ground to its fork.
    bole: tuple
    #: The leader's joints over the fork: (x, y, z, radius); the last carries a mass.
    leader: tuple
    leader_mass: float
    tiers: tuple = ()
    whorls: Whorls | None = None
    #: More stems from the bole, each as a leader's joints with the radius of its mass.
    stems: tuple = ()
    #: Dead wood: (height it leaves at, turn, reach, how far its end rises, radius).
    snags: tuple = ()
    #: Buttresses: (angle, how far it reaches at the ground), and how high they climb.
    roots: tuple = ()
    flare: float = 0.62
    #: Burls on the bole (m).
    knots: float = 0.03
    #: Sideways kinks of a limb, as a share of its length: an oak's elbows.
    crook: float = 0.03
    #: The wind that shaped it: the way it blows, and how far it carries the crown (a share of the reach).
    wind: tuple = (0.0, 0.0)
    #: A mass's height as a share of its radius, and how flat its underside is (1 a full ball).
    cushion: float = 0.7
    under: float = 0.45
    #: How far apart masses are pushed, as a share of their radii.
    apart: float = 0.74
    #: How dense the leaves are to light, per meter.
    dense: float = 0.42
    #: Whether the cards hang: a birch's twigs.
    hang: bool = False
    #: How the wood may be drawn: the most triangles of the skin near and middle.
    skin: tuple = (900, 140)
    #: Cards per square meter of a mass's radius squared and their side (m), and how many of them
    #: one card of the middle form stands for.
    cards: float = 2.0
    card: float = 1.92
    gather: float = 2.45
    #: Free of leaves: the walker's headroom under the crown.
    clear: float = 2.9
    #: The body's grain in meters when it is joined, before it is thinned.
    voxel: float = 0.055
    seed: int = 1


@dataclass(frozen=True)
class Kind:
    id: str
    forms: dict = field(default_factory=dict)
