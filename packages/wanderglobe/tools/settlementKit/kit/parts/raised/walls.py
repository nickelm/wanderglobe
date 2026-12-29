"""Walls between posts: plaited mats, split bamboo, planks; their corners and the gables' fields.

A wall bay is 3 m high and carries its post on its left joint. Its floor is y = 0.
"""

from ...lib import BAY, part, span
from .poles import HALF, plate, pole, strip, tie

H = 3.0


def post(b, h=H, r=0.095):
    pole(b, (-HALF, -0.02, 0.0), (-HALF, h, 0.0), r, "post", b.pick(7, 4, 3), b.pick(3, 2, 1), caps=(False, False), up=(0, 0, 1), key="post")


def rails(b, ys, slot="post", w=0.09, z=0.05):
    for k, y in enumerate(ys):
        strip(b, -HALF, HALF, y - w / 2, y + w / 2, 0.0, z, slot, 0.96 + 0.05 * (k % 2), f"rail{k}")


@part("wall-mat-bay", "shell", (BAY, H, 0.2), (120, 40, 8), tile=True)
def wall_mat_bay(b):
    """Two mats of split bamboo, plaited, held between a sill, a middle rail and the head."""
    n = b.segs(BAY)
    if b.lod == 2:
        plate(b, (-HALF, 0, 0.02), (1, 0, 0), (0, 1, 0), BAY, H, "plaster")
        return
    plate(b, (-HALF, 0, 0.0), (1, 0, 0), (0, 1, 0), BAY, 1.0, "plaster", 0.93, n, 1, uv0=(0, 0))
    plate(b, (-HALF, 1.0, 0.0), (1, 0, 0), (0, 1, 0), BAY, 2.0, "plaster", 1.03, n, b.pick(2, 1, 1), uv0=(0.3, 1.1), bulge=b.pick(0.02, 0, 0))
    rails(b, (0.06, 1.0, 2.93), z=0.055)
    if b.lod == 0:
        for x in (-0.42, 0.38):
            strip(b, x - 0.03, x + 0.03, 0.1, 0.96, 0.0, 0.035, "post", 1.02, f"lath{x}", "y")
        for x in (-0.6, 0.6):
            strip(b, x - 0.025, x + 0.025, 2.1, 2.9, 0.0, 0.035, "post", 1.02, f"upper{x}", "y")
    post(b)


@part("wall-split-bay", "shell", (BAY, H, 0.2), (130, 40, 8), tile=True)
def wall_split_bay(b):
    """Bamboo split and set upright side by side, tied to three rails; its tops are not level."""
    n = b.segs(BAY)
    plate(b, (-HALF, 0, 0.02), (1, 0, 0), (0, 1, 0), BAY, H, "shingle", 1.0, n, b.pick(2, 1, 1))
    if b.lod < 2:
        for k, y in enumerate((0.42, 1.5, 2.6)):
            strip(b, -HALF, HALF, y - 0.03, y + 0.03, 0.0, 0.06, "post", 1.0, f"rail{k}")
            if b.lod == 0:
                for x in (-0.8, 0.0, 0.8):
                    strip(b, x - 0.03, x + 0.03, y - 0.05, y + 0.05, 0.05, 0.075, "canvas", 0.85, f"tie{x}{k}", "y")
        post(b)


@part("wall-plank-bay", "shell", (BAY, H, 0.2), (130, 50, 8), tile=True)
def wall_plank_bay(b):
    """Broad planks, sawn by hand and lapped, gone gray."""
    if b.lod == 2:
        plate(b, (-HALF, 0, 0.02), (1, 0, 0), (0, 1, 0), BAY, H, "board")
        return
    n = b.segs(BAY)
    ys = span(0.0, H, b.pick(9, 5, 1))
    r = b.rng("planks")
    for k, (y0, y1) in enumerate(zip(ys, ys[1:])):
        uv = b.plank(f"p{k}", BAY)
        t = r.uniform(0.86, 1.1)
        xs = span(-HALF, HALF, n)
        sag = lambda x: 0.012 * b.noise(f"s{k}", x, cell=0.7) * b.joint(x) if b.lod == 0 else 0.0
        rows = [[(x, y0 + sag(x) - 0.01, 0.0) for x in xs], [(x, y0 + sag(x) - 0.01, 0.045) for x in xs], [(x, y1 + 0.02, 0.008) for x in xs]]
        b.grid(rows if b.lod == 0 else rows[1:], "board", lambda i, j, p, uv=uv, y0=y0, y1=y1: uv(p[0] + HALF, (p[1] - y0) / (y1 - y0)), t, 40)
    post(b, r=0.1)


@part("wall-panel-bay", "shell", (BAY, H, 0.22), (190, 60, 10), tile=True)
def wall_panel_bay(b):
    """A rich house's wall: planks to the sill, framed mats over them, a painted rail between."""
    if b.lod == 2:
        plate(b, (-HALF, 0, 0.02), (1, 0, 0), (0, 1, 0), BAY, 0.95, "board", 0.95)
        plate(b, (-HALF, 0.95, 0.02), (1, 0, 0), (0, 1, 0), BAY, H - 0.95, "plaster", uv0=(0, 0.95))
        return
    n = b.segs(BAY)
    ys = span(0.0, 0.95, b.pick(3, 1, 1))
    for k, (y0, y1) in enumerate(zip(ys, ys[1:])):
        uv = b.plank(f"p{k}", BAY)
        xs = span(-HALF, HALF, n)
        b.grid([[(x, y0, 0.04) for x in xs], [(x, y1, 0.012) for x in xs]], "board", lambda i, j, p, uv=uv: uv(p[0] + HALF, i), 0.93 + 0.07 * (k % 2), 40)
    plate(b, (-HALF, 0.95, 0.0), (1, 0, 0), (0, 1, 0), BAY, H - 0.95, "plaster", 1.03, n, 1, uv0=(0, 0.95))
    strip(b, -HALF, HALF, 0.93, 1.07, 0.0, 0.08, "paint", 1.0, "band")
    strip(b, -HALF, HALF, 2.3, 2.37, 0.0, 0.05, "post", 1.0, "upper")
    strip(b, -HALF, HALF, 2.86, 3.0, 0.0, 0.07, "post", 1.0, "head")
    strip(b, -HALF, HALF, 0.0, 0.1, 0.0, 0.07, "post", 0.95, "sill")
    if b.lod == 0:
        for x in (-0.78, 0.78):
            strip(b, x - 0.035, x + 0.035, 1.07, 2.86, 0.0, 0.05, "post", 1.0, f"stile{x}", "y")
        # A row of plain diamonds cut in the head's panel.
        for k in range(8):
            x = -HALF + 0.3 * (k + 0.5)
            b.poly([(x - 0.1, 2.61, 0.03), (x, 2.49, 0.03), (x + 0.1, 2.61, 0.03), (x, 2.73, 0.03)], "paint", None, 0.92, ao=0)
    post(b, r=0.105)


@part("corner-post", "shell", (0.24, H, 0.24), (44, 14, 6))
def corner_post(b):
    pole(b, (0, -0.02, 0), (0, H, 0), 0.115, "post", b.pick(8, 5, 4), b.pick(3, 2, 1), caps=(False, False), up=(0, 0, 1), key="corner")


@part("gable-mat-bay", "shell", (BAY, BAY, 0.12), (74, 34, 2), tile=True)
def gable_mat_bay(b):
    """The gable's field, cut to the roof: mats in a grid of laths."""
    n = b.segs(BAY)
    plate(b, (-HALF, 0, 0.0), (1, 0, 0), (0, 1, 0), BAY, BAY, "plaster", 1.0, n, 1)
    if b.lod < 2:
        for k, y in enumerate((0.04, 1.24)):
            strip(b, -HALF, HALF, y - 0.04, y + 0.04, 0.0, 0.05, "post", 1.0, f"rail{k}")
        for x in b.pick((-1.165, -0.4, 0.4), (-1.165,), ()):
            strip(b, x - 0.03, x + 0.03, 0.0, BAY, 0.0, 0.04, "post", 1.0, f"lath{x}", "y", 1)


@part("gable-slat-bay", "shell", (BAY, BAY, 0.14), (110, 26, 2), tile=True)
def gable_slat_bay(b):
    """Slanting slats that let the smoke out and keep the rain from coming in."""
    n = b.segs(BAY)
    plate(b, (-HALF, 0, 0.0), (1, 0, 0), (0, 1, 0), BAY, BAY, "board", b.pick(0.42, 0.55, 0.8), 1 if b.lod == 2 else n, 1)
    if b.lod == 2:
        return
    m = b.pick(8, 4, 1)
    xs = span(-HALF, HALF, n)
    for k in range(m):
        y = BAY * k / m
        uv = b.plank(f"s{k}", BAY)
        b.grid([[(x, y, 0.09) for x in xs], [(x, y + 0.75 * BAY / m, 0.015) for x in xs]], "board", lambda i, j, p, uv=uv: uv(p[0] + HALF, i), 0.95 + 0.08 * (k % 3), 40)
    strip(b, -HALF, -HALF + 0.07, 0, BAY, 0.0, 0.1, "post", 1.0, "stile", "y", 1)
