"""What all earthen parts share: the plastered wall's face, its flared foot and its openings.

z = 0 is the wall line. A ground-floor wall swells to FLARE at its foot; every bay has its joint
vertices at the same heights (`heights`), so that any two bays meet without a crack.
"""

import math

from ...lib import BAY, smooth, span

HALF = BAY / 2
# A ground floor's and an upper floor's bay (m).
WALL, UPPER = 3.0, 2.8
# How far the wall's foot stands out, and the radius the grammar leaves for a corner (m).
FLARE, CORNER = 0.1, 0.35


def flare(y):
    return FLARE * (1 - smooth(0, 1.1, y))


def heights(b, h):
    """The rows of a wall `h` m high."""
    return b.pick((0, 0.35, 0.8, 1.7, h), (0, 0.8, h), (0, h))


def splash(y, foot=True):
    """A ground floor is a little darker at its foot, as light reaches it less; the dust and the damp
    are the material's. Upper walls go on where it ends."""
    return 0.94 + 0.08 * smooth(0, 0.9, y) if foot else 1.02


def tone_of(b, foot=True, cell=0.55):
    """Hand-laid plaster: broad patches a little lighter, darker and redder."""
    if b.lod == 2:
        return lambda x, y, z: splash(y, foot)

    def tone(x, y, z):
        k = 1 + 0.07 * b.noise("tone", x, y, cell=cell) * b.joint(x)
        w = 0.025 * b.noise("warm", x, y, cell=0.8) * b.joint(x)
        s = splash(y, foot) * k
        return (s * (1 + w), s, s * (1 - w))

    return tone


def skin(b, x, y, h, foot=True, amp=0.028):
    """The wall's face at (x, y): flared at its foot, uneven between its joints."""
    z = flare(y) if foot else 0.0
    if b.lod == 2:
        return z
    return z + amp * b.noise("skin", x, y, cell=0.75) * b.joint(x, 0.5) * smooth(0, 0.4, y) * smooth(0, 0.4, h - y)


def sheet(b, w, h, foot=True, slot="plaster", amp=0.028):
    """A whole wall face `w` m wide."""
    xs = span(-w / 2, w / 2, b.segs(w))
    rows = [[(x, y, skin(b, x, y, h, foot, amp)) for x in xs] for y in heights(b, h)]
    b.grid(rows, slot, lambda i, j, p: (p[0] + HALF, p[1]), tone_of(b, foot))


def flat_head(half, head, sag=0.03, soft=0.09):
    """An opening's straight head with softened corners: the head's height at x."""
    return lambda x: head - soft * smooth(half - 0.14, half, abs(x)) - sag * (x / half) ** 2


def round_head(half, spring, rise):
    """A low arch."""
    return lambda x: spring + rise * math.sqrt(max(0.0, 1 - (x / half) ** 2))


def pierced(b, h, half, sill, head, deep, foot=True, edge=0.055, splay=0.02, xs=None, w=BAY):
    """A bay with an opening `2 half` m wide from `sill` up to `head(x)`: its face, its rounded
    edge and its reveal `deep` m into the wall. `sill` 0 leaves the bottom open, for a door.
    """
    xs = xs or b.pick((-1.2, -0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9, 1.2), (-1.2, 0, 1.2), (-1.2, 1.2))
    k = w / BAY
    ys = heights(b, h)
    out = [(-w / 2, y) for y in ys] + [(x * k, h) for x in xs[1:-1]] + [(w / 2, y) for y in ys[::-1]]
    door = sill <= 0
    if not door:
        out += [(x * k, 0) for x in xs[1:-1]][::-1]

    def hole(x, y, grow):
        u = x / (w / 2) * half
        y1 = sill + (head(u) - sill) * y / h
        up = 1 if y >= h - 1e-9 else -1 if y <= 1e-9 and not door else 0
        side = 1 if x > w / 2 - 1e-9 else -1 if x < -w / 2 + 1e-9 else 0
        return u + side * grow, y1 + up * grow

    rows = []
    for z, grow in b.pick(((-deep, splay * -1), (-edge * 1.3, 0), (-edge * 0.35, edge * 0.35), (0, edge)),
                          ((-deep, 0), (-0.03, 0), (0, edge)), ((-deep, 0), (0, 0))):
        rows.append([(*hole(x, y, grow), z + (flare(y) if foot and z > -deep else 0)) for x, y in out])
    # The face, from the opening's edge out to the joints.
    near = rows[-1]
    if b.lod < 2:
        mid = []
        for (x, y), p in zip(out, near):
            q = ((x + p[0]) / 2, (y + p[1]) / 2)
            mid.append((*q, skin(b, *q, h, foot)))
        rows.append(mid)
    rows[-1 if b.lod == 2 else -2] = [(p[0], p[1], skin(b, p[0], p[1], h, foot, 0)) for p in near]
    rows.append([(x, y, flare(y) if foot else 0) for x, y in out])
    face = tone_of(b, foot)
    dark = lambda x, y, z: tuple(c * (1 if z > -0.12 else 0.9) for c in _three(face(x, y, 0)))
    uv = lambda i, j, p: (p[0] + HALF - math.copysign(1, p[0]) * (0 if abs(p[0]) < half * 0.98 else min(0, p[2])), p[1] - min(0, p[2]))
    b.grid(rows, "plaster", uv, dark, 62, closed=not door)


def _three(c):
    return c if isinstance(c, tuple) else (c, c, c)


def lintel(b, half, y, h=0.13, over=0.22, z=0.035, key="lintel", slot="post"):
    """A pole or a hewn beam over an opening, a little proud of the plaster."""
    b.beam((-half - over, y + h / 2, z - 0.09), (half + over, y + h / 2, z - 0.09), 0.18 + z, h, slot, (0, 1, 0), 0.03,
           b.pick(4, 1, 1), 0.008, key=key)
