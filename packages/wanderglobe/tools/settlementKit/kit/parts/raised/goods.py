"""What lies under a raised house, on its veranda and beside its door."""

import math

from ...lib import part, solid, span
from .poles import HALF, plate, pole, ring, tie


def basket(b, at, r, h, slot="shingle", tone=1.0, open_=True, n=None, fill=None):
    n = n or b.pick(10, 6, 4)
    x, y, z = at
    prof = b.pick([(r * 0.72, 0), (r * 0.98, h * 0.45), (r, h * 0.8), (r * 0.9, h)], [(r * 0.75, 0), (r, h * 0.6), (r * 0.9, h)], [(r * 0.8, 0), (r * 0.95, h)])
    b.lathe([(q, y + v) for q, v in prof], n, slot, (x, 0, z), tone, uv=lambda i, j, p: (2 * math.pi * r * j / n, p[1]))
    top = y + h * (0.86 if open_ else 1.0)
    if fill:
        b.lathe([(r * 0.9, top), (r * 0.45, top + 0.35 * r), (0, top + 0.45 * r)], n, fill, (x, 0, z), 1.05)
    else:
        b.lathe([(r * 0.88, top), (0, top - 0.02 if open_ else top + 0.12)], n, slot, (x, 0, z), 0.4 if open_ else 1.0)


def jar(b, at, r, h, tone=1.0, slot="earth"):
    x, y, z = at
    prof = b.pick([(0.5, 0), (0.86, 0.22), (1.0, 0.5), (0.82, 0.8), (0.46, 0.92), (0.55, 1.0), (0.4, 0.98), (0, 0.9)],
                  [(0.55, 0), (1.0, 0.5), (0.48, 0.92), (0.5, 1.0), (0, 0.92)], [(0.7, 0), (1.0, 0.5), (0.0, 1.0)])
    b.lathe([(q * r, y + v * h) for q, v in prof], b.pick(11, 7, 4), slot, (x, 0, z), lambda px, py, pz: tone * (0.45 if py > y + 0.88 * h and math.hypot(px - x, pz - z) < 0.45 * r else 1))


@part("basket-stack", "prop", (1.4, 0.9, 0.9), (330, 120, 24), pose="ground", solids=[solid((0, 0.35, 0), (0.6, 0.35, 0.36))])
def basket_stack(b):
    """Carrying baskets, one full of husks, one on its side."""
    basket(b, (-0.38, 0, 0.05), 0.3, 0.5, fill="thatch")
    basket(b, (0.3, 0, -0.1), 0.27, 0.42)
    if b.lod < 2:
        basket(b, (0.31, 0.36, -0.09), 0.25, 0.42, tone=0.9)
        with b.at((0.42, 0.2, 0.42), rx=1.45, rz=0.3):
            basket(b, (0, -0.2, 0), 0.2, 0.36, tone=1.1)


@part("firewood-stack", "prop", (1.9, 1.0, 0.7), (560, 160, 12), pose="ground", solids=[solid((0, 0.45, 0), (0.92, 0.45, 0.3))])
def firewood_stack(b):
    """Split wood between four stakes, dry under the floor."""
    if b.lod == 2:
        b.box((0, 0.42, 0), (1.7, 0.84, 0.55), "post", 0.85, drop=("-y",))
        return
    r = b.rng("wood")
    for s in (-1, 1):
        for z in (-0.18, 0.18):
            pole(b, (s * 0.9, 0, z), (s * 0.93, 1.0, z), 0.035, "post", b.pick(5, 3, 3), 1, up=(0, 0, 1), key=f"stake{s}{z}")
    n, m = b.pick(9, 5, 0), b.pick(5, 3, 0)
    w, h = 1.72 / n, 0.88 / m
    for k in range(m):
        for i in range(n - k % 2):
            x = -0.86 + w * (i + 0.5 + 0.5 * (k % 2)) + r.uniform(-0.01, 0.01)
            y = h * (k + 0.5)
            l = r.uniform(0.25, 0.32)
            size = 0.53 * max(w, h) * r.uniform(0.86, 1.06)
            sec = ring(size, 4 if b.lod == 0 else 3, r.uniform(0, 6.28))
            b.sweep([(x, y, -l), (x, y, l)], sec, "board", (0, 1, 0), True, (True, True), r.uniform(0.7, 1.2), 40, key=f"log{k}/{i}")


@part("boat-trestle", "prop", (5.2, 1.05, 1.1), (420, 160, 30), pose="ground", solids=[solid((0, 0.55, 0), (2.3, 0.4, 0.42))])
def boat_trestle(b):
    """A slim boat of planks, bottom down on two trestles, its paddles in it."""
    n = b.pick(9, 5, 2)
    base = 0.42
    def rib(t):
        k = 1 - abs(t) ** 2.4
        w = 0.05 + 0.42 * k
        y0 = base + 0.34 * abs(t) ** 3
        y1 = base + 0.45 + 0.2 * abs(t) ** 2.2
        x = 2.5 * t + 0.08 * t * abs(t)
        return x, w, y0, y1
    outer = b.pick(((0, 0), (0.7, 0.22), (1.0, 0.75), (0.98, 1.0)), ((0, 0), (0.85, 0.3), (1.0, 1.0)), ((0, 0), (1.0, 1.0)))
    rows_o, rows_i = [], []
    ts = span(-1, 1, n)
    prof = [(-a, c) for a, c in outer[::-1]] + [(a, c) for a, c in outer[1:]]
    for a, c in prof:
        rows_o.append([(rib(t)[0], rib(t)[2] + (rib(t)[3] - rib(t)[2]) * c, rib(t)[1] * a) for t in ts])
        rows_i.append([(rib(t)[0] * 0.98, rib(t)[2] + 0.04 + (rib(t)[3] - rib(t)[2] - 0.04) * c, rib(t)[1] * a * 0.9) for t in ts])
    uv = lambda i, j, p: (p[0], 0.2 * i)
    b.grid(rows_o, "board", uv, lambda x, y, z: 0.8 + 0.3 * (y - base), 60)
    b.grid(rows_i, "board", uv, 0.72, 60, flip=True)
    if b.lod < 2:
        for r in (0, -1):
            path = rows_o[r]
            b.sweep([(x, y + 0.02, z) for x, y, z in path], ring(0.035, 4, 0.8), "paint", (0, 1, 0), True, (True, True), 1.0, 60, key=f"gunwale{r}")
        for x in (-1.5, 1.4):
            pole(b, (x, 0.36, -0.55), (x, 0.36, 0.55), 0.05, "post", b.pick(6, 3, 3), 1, key=f"bar{x}")
            for s in (-1, 1):
                pole(b, (x, 0, s * 0.5), (x, 0.42, s * 0.38), 0.045, "post", b.pick(5, 3, 3), 1, up=(1, 0, 0), key=f"leg{x}{s}")
    if b.lod == 0:
        for k, (z, l) in enumerate(((-0.12, 1.5), (0.1, 1.7))):
            pole(b, (-0.8, base + 0.35, z), (-0.8 + l, base + 0.44, z * 0.5), 0.022, "post", 4, 1, 1.1, key=f"paddle{k}")
        for x in (-0.9, 0.3):
            b.box((x, base + 0.38, 0), (0.2, 0.035, 0.76), "board", 1.0)


@part("loom-frame", "prop", (1.5, 1.6, 1.5), (300, 168, 16), pose="ground", solids=[solid((0, 0.6, 0), (0.6, 0.6, 0.65))])
def loom_frame(b):
    """A frame loom with a striped web half woven on it, and the weaver's bench."""
    if b.lod == 2:
        b.box((0, 0.7, 0), (1.1, 0.05, 1.2), "cloth", 1.0)
        return
    for s in (-1, 1):
        for z, h in ((-0.65, 1.55), (0.45, 1.3)):
            pole(b, (s * 0.6, 0, z), (s * 0.6, h, z), 0.045, "post", b.pick(6, 4, 3), 1, up=(0, 0, 1), key=f"p{s}{z}")
        pole(b, (s * 0.6, 0.72, -0.72), (s * 0.6, 0.72, 0.6), 0.04, "post", b.pick(5, 3, 3), 1, key=f"side{s}")
        pole(b, (s * 0.6, 1.45, -0.7), (s * 0.6, 1.22, 0.5), 0.035, "post", b.pick(5, 3, 3), 1, key=f"top{s}")
    for y, z in ((0.76, 0.5), (0.86, -0.68), (1.38, -0.2)):
        pole(b, (-0.68, y, z), (0.68, y, z), 0.05, "post", b.pick(6, 4, 3), 1, key=f"roll{z}")
    m = b.pick(9, 4, 1)
    zs = span(0.5, -0.68, m)
    rows = [[(x, 0.8 + 0.06 * (0.5 - z) / 1.2, z) for x in (-0.42, 0.42)] for z in zs]
    web = lambda x, y, z: (1.1 if int((z + 2) / 0.13) % 2 else 0.6) if z > -0.1 else 1.4
    b.grid(rows, "cloth", lambda i, j, p: (p[0], p[2]), web, 40)
    b.grid([[(x, y - 0.012, z) for x, y, z in r] for r in rows], "cloth", None, 0.7, 40, flip=True)
    b.box((0, 0.46, 0.78), (1.1, 0.05, 0.28), "board", 1.0)
    for x in (-0.45, 0.45):
        b.box((x, 0.22, 0.78), (0.06, 0.44, 0.24), "board", 0.85)


@part("jar-cluster", "prop", (1.3, 0.95, 0.9), (420, 170, 40), pose="ground", solids=[solid((0, 0.4, 0), (0.55, 0.4, 0.34))])
def jar_cluster(b):
    """Water jars that catch the roof's rain, one with a dipper on its lid."""
    jar(b, (-0.32, 0, 0), 0.32, 0.88)
    jar(b, (0.3, 0, 0.12), 0.24, 0.62, 1.2)
    if b.lod < 2:
        jar(b, (0.28, 0, -0.28), 0.19, 0.5, 0.85)


@part("rice-mortar", "prop", (0.9, 1.5, 0.7), (150, 60, 12), pose="ground", solids=[solid((0, 0.3, 0), (0.26, 0.3, 0.26))])
def rice_mortar(b):
    """A mortar cut from a trunk, two pestles leaning in it."""
    n = b.pick(9, 6, 4)
    b.lathe(b.pick([(0.27, 0), (0.2, 0.22), (0.27, 0.6), (0.21, 0.6), (0.08, 0.38)], [(0.27, 0), (0.2, 0.25), (0.27, 0.6), (0.0, 0.5)], [(0.25, 0), (0.25, 0.6), (0, 0.55)]), n, "post", tone=lambda x, y, z: 0.6 if y < 0.4 and math.hypot(x, z) < 0.15 else 1.0)
    if b.lod < 2:
        for s, l in ((-1, 1.45), (1, 1.32)):
            pole(b, (0.02 * s, 0.42, 0.03 * s), (0.34 * s, l, -0.12), 0.035, "post", b.pick(5, 3, 3), b.pick(2, 1, 1), 1.15, up=(0, 0, 1), key=f"pestle{s}")


@part("fish-rack", "prop", (2.6, 1.7, 0.8), (420, 150, 16), pose="ground", solids=[solid((-1.2, 0.8, 0), (0.08, 0.8, 0.3)), solid((1.2, 0.8, 0), (0.08, 0.8, 0.3))])
def fish_rack(b):
    """Split fish drying on three poles."""
    if b.lod < 2:
        for s in (-1, 1):
            for z in (-0.3, 0.3):
                pole(b, (s * 1.2, 0, z), (s * 1.2, 1.65, -z * 0.25), 0.04, "post", b.pick(5, 3, 3), 1, up=(1, 0, 0), key=f"leg{s}{z}")
    for k, (y, z) in enumerate(((1.55, 0.0), (1.15, 0.13), (1.15, -0.13))):
        pole(b, (-1.3, y, z), (1.3, y, z), 0.03, "post", b.pick(5, 3, 3), b.pick(2, 1, 1), key=f"bar{k}")
        m = b.pick(9, 5, 0)
        for i in range(m):
            x = -1.05 + 2.1 * (i + 0.5 * (k % 2)) / m
            w, h = 0.055, 0.32
            q = [(x, y, z + 0.035), (x - w, y - 0.1, z + 0.045), (x - w * 0.6, y - h, z + 0.03), (x + w * 0.6, y - h, z + 0.03), (x + w, y - 0.1, z + 0.045)]
            b.poly(q, "canvas", None, 1.0 + 0.1 * (i % 3), ao=0.4)
            b.poly(q[::-1], "canvas", None, 0.75, ao=0.4)


@part("net-line", "prop", (3.0, 1.9, 0.5), (260, 90, 16), pose="ground",
      solids=[solid((-1.4, 0.9, 0), (0.06, 0.9, 0.06)), solid((1.4, 0.9, 0), (0.06, 0.9, 0.06))])
def net_line(b):
    """Fishing nets hung over a pole to dry, with their floats."""
    if b.lod < 2:
        for s in (-1, 1):
            pole(b, (s * 1.4, 0, 0), (s * 1.42, 1.85, 0), 0.045, "post", b.pick(6, 3, 3), b.pick(2, 1, 1), up=(0, 0, 1), key=f"post{s}")
    pole(b, (-1.5, 1.75, 0), (1.5, 1.75, 0), 0.035, "post", b.pick(5, 3, 3), b.pick(3, 1, 1), key="bar")
    nx = b.pick(10, 5, 1)
    for side in (1, -1):
        rows = []
        for v in b.pick((0, 0.5, 1.0), (0, 1.0), (0, 1.0)):
            rows.append([(x, 1.78 - v * (0.95 + 0.3 * math.sin(2.1 * x + side)), side * (0.03 + v * (0.12 + 0.05 * math.sin(6 * x)))) for x in span(-1.2, 1.2, nx)])
        rows = rows[::-1]
        uv = lambda i, j, p: (p[0], p[1])
        b.grid(rows, "canvas", uv, lambda x, y, z: 0.6 if int((x + 5) / 0.24) % 2 else 0.8, 60, flip=side < 0)
        b.grid(rows, "canvas", uv, 0.55, 60, flip=side > 0)


@part("rice-rack", "prop", (2.6, 2.1, 0.9), (420, 150, 18), pose="ground",
      solids=[solid((-1.2, 1.0, 0), (0.07, 1.0, 0.07)), solid((1.2, 1.0, 0), (0.07, 1.0, 0.07))])
def rice_rack(b):
    """Sheaves hung head down over poles to dry."""
    for s in (-1, 1):
        if b.lod < 2:
            pole(b, (s * 1.2, 0, 0), (s * 1.2, 2.05, 0), 0.05, "post", b.pick(6, 4, 3), 1, up=(0, 0, 1), key=f"post{s}")
    for y in (1.95, 1.2):
        pole(b, (-1.3, y, 0), (1.3, y, 0), 0.035, "post", b.pick(5, 3, 3), 1, key=f"bar{y}")
        m = b.pick(7, 4, 1)
        for i in range(m):
            x = -1.0 + 2.0 * (i + 0.5) / m
            k = 2.0 / m * 0.62
            for s in (1, -1):
                q = [(x - k * 0.35, y + 0.05, 0.02 * s), (x - k, y - 0.6, 0.24 * s), (x + k, y - 0.62, 0.24 * s), (x + k * 0.35, y + 0.05, 0.02 * s)]
                b.poly(q if s > 0 else q[::-1], "thatch", lambda p: (p[0], p[1]), 1.0 + 0.12 * (i % 2), ao=0.5)
            if b.lod == 0:
                for e in (-1, 1):
                    q = [(x + e * k, y - 0.6, 0.24), (x + e * k, y - 0.6, -0.24), (x + e * k * 0.35, y + 0.05, 0)]
                    b.poly(q if e > 0 else q[::-1], "thatch", lambda p: (p[2], p[1]), 0.85, ao=0.5)


@part("hen-basket", "prop", (0.9, 0.7, 0.9), (110, 50, 14), pose="ground", solids=[solid((0, 0.3, 0), (0.34, 0.3, 0.34))])
def hen_basket(b):
    """A wide domed basket the hens sleep under."""
    n = b.pick(11, 7, 4)
    b.lathe(b.pick([(0.44, 0), (0.42, 0.3), (0.28, 0.54), (0.1, 0.62), (0.12, 0.7), (0, 0.7)], [(0.44, 0), (0.4, 0.34), (0.12, 0.62), (0, 0.68)], [(0.44, 0), (0.3, 0.5), (0, 0.65)]),
            n, "shingle", tone=1.0, uv=lambda i, j, p: (2.7 * j / n, p[1]))


@part("mat-rolls", "prop", (1.5, 0.6, 0.7), (190, 70, 14), pose="ground", solids=[solid((0, 0.2, 0), (0.7, 0.2, 0.25))])
def mat_rolls(b):
    """New mats, rolled and tied."""
    for k, (y, z, t) in enumerate(((0.14, -0.15, 1.0), (0.14, 0.15, 0.9), (0.38, 0.0, 1.1))[: b.pick(3, 3, 1)]):
        n = b.pick(8, 5, 4)
        r = 0.14
        o = 0.05 * (k - 1)
        rows = [[(x, y + r * math.cos(2 * math.pi * j / n), z - r * math.sin(2 * math.pi * j / n)) for x in (-0.68 + o, 0.68 + o)] for j in range(n + 1)]
        b.grid(rows, "plaster", lambda i, j, p: (p[0], 0.88 * i / n), t, 70, flip=True)
        for s in (-1, 1):
            q = [(s * 0.68 + o, y + r * math.cos(2 * math.pi * j / n), z - s * r * math.sin(2 * math.pi * j / n)) for j in range(n)]
            b.poly(q, "plaster", lambda p: (p[2], p[1]), 0.7)


@part("bench-low", "prop", (1.7, 0.45, 0.45), (90, 44, 10), pose="ground", solids=[solid((0, 0.2, 0), (0.8, 0.2, 0.18))])
def bench_low(b):
    b.box((0, 0.4, 0), (1.65, 0.06, 0.4), "board", 1.0, b.pick(0.015, 0, 0))
    if b.lod < 2:
        for x in (-0.6, 0.6):
            pole(b, (x, 0, -0.14), (x, 0.38, -0.12), 0.035, "post", b.pick(5, 3, 3), 1, up=(1, 0, 0), key=f"a{x}")
            pole(b, (x, 0, 0.14), (x, 0.38, 0.12), 0.035, "post", b.pick(5, 3, 3), 1, up=(1, 0, 0), key=f"c{x}")


@part("veranda-cloth", "prop", (2.0, 1.1, 0.2), (130, 50, 8))
def veranda_cloth(b):
    """A dyed cloth over a rail: y = 0 is the rail's top."""
    m = b.pick(7, 3, 1)
    for x0, x1, h, slot in ((-0.8, 0.0, 0.66, "cloth"), (0.12, 0.8, 0.52, "canvas")):
        xs = span(x0, x1, m)
        prof = b.pick(((-h, 0.09), (-h * 0.72, 0.085), (-h * 0.6, 0.085), (-h * 0.2, 0.08), (0.05, 0.02), (-0.28, -0.09)), ((-h, 0.09), (0.05, 0.02), (-0.28, -0.09)), ((-h, 0.09), (0.05, 0.02)))
        rows = [[(x, y, z + (0.02 * math.sin(9 * x) * min(1, -y * 3) if y < 0 and b.lod == 0 else 0)) for x in xs] for y, z in prof]
        band = lambda x, y, z, h=h: 0.65 if -h * 0.73 < y < -h * 0.59 else 1.05
        b.grid(rows, slot, lambda i, j, p: (p[0], p[1]), band if b.lod == 0 else 1.0, 60)


@part("water-bowl", "prop", (1.7, 1.15, 1.7), (348, 178, 36), pose="ground", solids=[solid((0, 0.45, 0), (0.6, 0.45, 0.6))])
def water_bowl(b):
    """The shrine's middle, our own: a wide bowl on a drum of split wood, water in it, five small
    lamps on its rim."""
    n = b.pick(14, 8, 5)
    b.lathe([(0.42, 0), (0.36, 0.3), (0.42, 0.55)], n, "board", tone=0.95)
    b.lathe(b.pick([(0.3, 0.52), (0.62, 0.7), (0.78, 0.92), (0.72, 0.92), (0.6, 0.8)], [(0.3, 0.52), (0.78, 0.92), (0.62, 0.8)], [(0.4, 0.5), (0.78, 0.92)]), n, "earth")
    b.lathe([(0.66, 0.84), (0.0, 0.84)], n, "iron", tone=1.3)
    if b.lod < 2:
        for k in range(5):
            a = 2 * math.pi * k / 5
            c = (0.75 * math.sin(a), 0, 0.75 * math.cos(a))
            b.lathe([(0.05, 0.92), (0.085, 0.97), (0.0, 0.98)], b.pick(6, 4, 3), "earth", c, 1.1)
            b.lathe([(0.028, 0.98), (0.03, 1.02), (0.0, 1.1)], b.pick(5, 3, 3), "pane", c, 1.4, uv=lambda i, j, p: (0.0, p[1]))


@part("lamp-stake", "prop", (0.4, 2.0, 0.4), (110, 50, 36), pose="ground", anchors={"lamp": (0, 1.75, 0)}, solids=[solid((0, 0.8, 0), (0.05, 0.8, 0.05))])
def lamp_stake(b):
    """A bamboo stake split at its head to hold a lamp."""
    pole(b, (0, -0.2, 0), (0, 1.55, 0), 0.04, "post", b.pick(6, 4, 3), b.pick(3, 1, 1), up=(0, 0, 1), key="stake")
    n = b.pick(7, 5, 4)
    b.lathe([(0.05, 1.5), (0.14, 1.66)], n, "post")
    b.lathe([(0.1, 1.62), (0.13, 1.78), (0.07, 1.95), (0, 1.97)], n, "pane", uv=lambda i, j, p: (0.1 * j, p[1]))


@part("work-bench", "prop", (2.0, 1.1, 0.8), (268, 134, 44), pose="ground", solids=[solid((0, 0.42, 0), (0.95, 0.42, 0.33))])
def work_bench(b):
    """A maker's bench: a thick plank, a chopping block, half-made bowls and shavings under it."""
    b.box((0, 0.74, 0), (1.95, 0.1, 0.6), "board", 1.0, b.pick(0.02, 0, 0))
    for x in (-0.8, 0.8):
        for z in (-0.2, 0.2):
            pole(b, (x, 0, z * 1.2), (x, 0.72, z), 0.05, "post", b.pick(6, 3, 3), 1, up=(1, 0, 0), key=f"l{x}{z}")
    if b.lod == 2:
        return
    for k, (x, r, h) in enumerate(((-0.6, 0.15, 0.13), (-0.25, 0.12, 0.2), (0.55, 0.17, 0.1))):
        b.lathe([(r * 0.5, 0.79), (r, 0.79 + h), (r * 0.86, 0.79 + h), (0, 0.82)], b.pick(9, 5, 4), "post", (x, 0, 0.02), 1.15)
    b.lathe([(0.26, 0), (0.24, 0.36), (0, 0.37)], b.pick(8, 5, 4), "post", (0.05, 0, 0.1), 0.9)
