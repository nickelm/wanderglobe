"""The guild's sign, the inn's and the shops', lamps, and a counter to sell over."""

from ...banner import long_banner
from ...lib import part, solid
from .poles import plate, pole, tie


@part("guild-banner", "prop", (1.1, 3.9, 0.3), (330, 120, 14))
def guild_banner(b):
    """The guild's red banner with its three steps, hung flat on a wall, its head at 3.8 m. The
    sign is the same in every town (D-1391)."""
    if b.lod < 2:
        pole(b, (-0.66, 3.8, 0.16), (0.66, 3.8, 0.16), 0.045, "post", b.pick(6, 4, 3), 1, key="yard")
    with b.at((0, 0, 0.16)):
        long_banner(b, 0.95, 3.78, 3.5, 2)


@part("guild-mast", "prop", (1.7, 10.0, 0.4), (420, 190, 40), pose="ground", solids=[solid((0, 1.2, 0), (0.12, 1.2, 0.12))])
def guild_mast(b):
    """The guild's mast: a long bamboo with a yard, and the long banner on it."""
    if b.lod == 2:
        b.box((0, 4.9, 0), (0.16, 9.8, 0.16), "post", drop=("-y",))
    else:
        pole(b, (0, -0.3, 0), (0.05, 9.95, 0), 0.085, "post", b.pick(7, 4, 3), b.pick(5, 2, 1), taper=0.6, up=(0, 0, 1), key="mast")
        pole(b, (-0.25, 9.05, 0.0), (1.4, 9.12, 0.0), 0.04, "post", b.pick(5, 3, 3), 1, key="yard")
    with b.at((0.75, 0, 0)):
        long_banner(b, 1.15, 9.0, 5.2, 3)


@part("sign-bracket", "detail", (0.12, 0.9, 1.0), (90, 48, 44), anchors={"sign": (0, 0.42, 0.55)})
def sign_bracket(b):
    pole(b, (0, 0.78, -0.05), (0, 0.86, 0.95), 0.04, "post", b.pick(6, 4, 3), 1, key="arm")
    pole(b, (0, 0.3, 0.0), (0, 0.8, 0.5), 0.03, "post", b.pick(5, 3, 3), 1, key="stay")
    # A board with cut corners on two cords.
    if b.lod == 0:
        for z in (0.36, 0.74):
            pole(b, (0, 0.68, z), (0, 0.83, z), 0.012, "post", 3, 1, up=(0, 0, 1), key=f"cord{z}")
    outline = ((-0.31, -0.13), (-0.19, -0.27), (0.19, -0.27), (0.31, -0.13), (0.31, 0.15), (0.2, 0.27), (-0.2, 0.27), (-0.31, 0.15))
    b.sweep([(-0.025, 0.42, 0.55), (0.025, 0.42, 0.55)], outline, "board", (0, 1, 0), True, (True, True), 1.1, 40, key="board")


@part("lantern-basket", "detail", (0.4, 0.7, 0.6), (120, 60, 30), anchors={"lamp": (0, 0.22, 0.42)})
def lantern_basket(b):
    """A lamp in a round basket of split bamboo and oiled leaf, hung from a peg."""
    pole(b, (0, 0.62, -0.05), (0, 0.66, 0.48), 0.028, "post", b.pick(5, 3, 3), 1, key="peg")
    n = b.pick(8, 6, 4)
    b.lathe([(0.05, 0.04), (0.15, 0.14), (0.17, 0.24), (0.13, 0.36), (0.05, 0.43)], n, "pane", (0, 0, 0.42), 1.0, uv=lambda i, j, p: (0.1 * j, p[1]))
    if b.lod == 0:
        for y, r in ((0.15, 0.162), (0.26, 0.178), (0.36, 0.14)):
            tie(b, (0, y, 0.42), r, slot="post", wide=0.02)
        pole(b, (0, 0.42, 0.42), (0, 0.65, 0.42), 0.012, "post", 3, 1, up=(0, 0, 1), key="cord")


@part("shop-counter", "prop", (2.2, 1.0, 0.8), (300, 110, 16), solids=[solid((0, 0.45, 0.4), (1.05, 0.45, 0.32))])
def shop_counter(b):
    """A bench before a shop's front with baskets of fruit, roots and rice on it."""
    if b.lod == 2:
        b.box((0, 0.4, 0.4), (2.1, 0.8, 0.64), "board", 0.9, drop=("-y",))
        return
    for x in (-0.95, 0.95):
        for z in (0.14, 0.66):
            pole(b, (x, 0, z), (x, 0.72, z), 0.04, "post", b.pick(5, 3, 3), 1, up=(0, 0, 1), key=f"leg{x}{z}")
    b.box((0, 0.75, 0.4), (2.15, 0.07, 0.7), "board", 1.0, b.pick(0.015, 0, 0))
    plate(b, (-1.03, 0.12, 0.7), (1, 0, 0), (0, 1, 0), 2.06, 0.56, "plaster", 0.95, 1, 1, True)
    for k, (x, z, r, s) in enumerate(((-0.72, 0.42, 0.26, "earth"), (-0.1, 0.38, 0.3, "canvas"), (0.6, 0.44, 0.28, "cloth"))):
        n = b.pick(9, 5, 4)
        b.lathe([(r * 0.7, 0.79), (r, 0.95), (r * 0.94, 0.96)], n, "shingle", (x, 0, z), 0.95)
        b.lathe([(r * 0.92, 0.93), (r * 0.5, 1.02), (0.0, 1.06)], n, s, (x, 0, z), 1.05)
