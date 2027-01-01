"""What stands under the open roof of a temple (P-077, D-1533): one middle for each aspect of a
faith, a hearth for the faiths of the land, and three settings that say how the people meet it.
A middle keeps within 1.6 m of the floor's center and a setting between 1.9 and 2.8 m, so that
each of them goes with each. No image, no letters, no sign of a living faith."""

import math

from ..lib import mix, painted_block, part, solid, span
from .greens import fitted
from .guardians import tuft
from .props_common import circle, hewn, stick

TAU = 2 * math.pi


def bowl(b, r, y, deep, slot="stone", tone=1.0, thick=0.16, n=(20, 10, 6), rough=0.0, key="bowl"):
    """A round bowl, open above; its floor lies `deep` under the rim. What it holds is drawn over it."""
    m = b.pick(*n)
    prof = [(r * 0.45, y - deep - 0.22), (r * 0.8, y - deep * 0.75 - 0.1), (r, y - 0.16), (r + 0.03, y - 0.03), (r - 0.04, y), (r - thick, y - 0.02), (r - thick - 0.06, y - deep)]
    rows = [[(p[0] * (1 + rough * b.noise(key, p[0], yy, p[2], cell=0.3)), yy, p[2]) for p in circle(q, yy, m)] for q, yy in prof]
    b.grid(rows, slot, lambda i, j, p: (TAU * r * j / m, 0.25 * i), tone, 40, True)
    b.poly(circle(r * 0.45, y - deep - 0.22, m)[::-1], slot, None, 0.6)


def ring(b, r, n, size, key, slot="stone", y=0.0, tone=1.0, gap=(), **how):
    for k in range(n):
        if k in gap:
            continue
        a = TAU * (k + 0.5) / n
        with b.at((r * math.sin(a), y, r * math.cos(a)), ry=a + b.rng(f"{key}{k}").uniform(-0.05, 0.05)):
            hewn(b, (0, 0, 0), size, slot, key=f"{key}{k}", tone=tone * b.rng(f"{key}t{k}").uniform(0.92, 1.08), **how)


def embers(b, r, y, n, key):
    for k in range(b.pick(n, n // 2, 1)):
        q = b.rng(f"{key}{k}")
        a, d = q.uniform(0, TAU), r * math.sqrt(q.uniform(0, 0.8)) if b.lod < 2 else 0
        s = q.uniform(0.1, 0.17) if b.lod < 2 else r
        with b.at((d * math.sin(a), y, d * math.cos(a)), ry=q.uniform(0, 3)):
            hewn(b, (0, 0, 0), (s, s * 0.7, s), "pane" if k % 2 == 0 else "iron", key=f"{key}{k}", bevel=0, jitter=0.02, tone=1.0 if k % 2 == 0 else 0.8)


def logs(b, r, y, key, n=5):
    for k in range(b.pick(n, 3, 2)):
        a = TAU * k / b.pick(n, 3, 2) + 0.3
        stick(b, [(r * math.sin(a), y, r * math.cos(a)), (0.1 * math.sin(a + 1), y + 0.42, 0.1 * math.cos(a + 1))], 0.15, n=b.pick(6, 5, 3), key=f"{key}{k}", tone=0.6)


def blade(b, key, k=0.12):
    """Texture from inside one painted stone, so that a rough rock shows no joints of a wall."""
    u0, u1, v0 = painted_block(b.rng(f"{key}/paint"))
    fold = lambda x: abs((x * k * 4) % 2 - 1)
    return lambda i, j, p: (mix(u0, u1, fold(p[0] + 0.6 * p[2])), v0 + 0.03 + 0.24 * fold(p[1]))


BLOCK = [solid((0, 0.5, 0), (0.95, 0.5, 0.95))]


@part("sign-hearth", "prop", (2.6, 2.5, 2.6), (1300, 420, 90), ground=0.0, pose="ground", anchors={"fire": (0, 0.2, 0)}, solids=BLOCK)
@fitted
def sign_hearth(b):
    """The faiths of the land keep a house's hearth, and a pot over it."""
    ring(b, 0.98, b.pick(11, 7, 4), (0.56 if b.lod == 0 else 0.9 if b.lod == 1 else 1.4, 0.42, 0.42), "h", bevel=0.07, jitter=0.03)
    b.poly(circle(0.9, 0.16, b.pick(12, 8, 4)), "earth", None, 0.6)
    embers(b, 0.5, 0.16, 12, "e")
    logs(b, 0.55, 0.2, "l")
    for s in (-1, 1) if b.lod < 2 else ():
        stick(b, [(s * 1.16, 0, 0), (s * 1.12, 1.2, 0), (s * 1.02, 2.3, 0)], 0.13, n=b.pick(6, 4, 3), key=f"c{s}")
    if b.lod < 2:
        stick(b, [(-1.2, 2.2, 0), (0, 2.14, 0), (1.2, 2.2, 0)], 0.11, n=b.pick(6, 4, 3), key="bar")
        stick(b, [(0, 2.12, 0), (0, 1.55, 0)], 0.035, slot="iron", key="hook")
        b.lathe([(0.0, 1.0), (0.2, 1.03), (0.33, 1.2), (0.33, 1.36), (0.26, 1.48), (0.3, 1.53), (0.25, 1.52), (0.24, 1.44)], b.pick(12, 7, 4), "iron")


@part("sign-fire", "prop", (2.5, 2.1, 2.5), (1300, 420, 95), ground=0.0, pose="ground", anchors={"fire": (0, 1.3, 0)}, solids=[solid((0, 0.8, 0), (1.05, 0.8, 1.05))])
@fitted
def sign_fire(b):
    """A fire that is never out: a wide iron bowl on three leaning stones, filled by whoever passes."""
    for k in range(3):
        a = TAU * k / 3
        with b.at(ry=a):
            stick(b, [(0, 0, 0.98), (0, 0.6, 0.82), (0, 1.35, 1.02)], 0.5, 0.34, slot="stone", key=f"s{k}", taper=0.62, up=(0, 0, 1))
    bowl(b, 1.05, 1.32, 0.34, "iron", 1.1, thick=0.06)
    b.poly(circle(0.94, 1.2, b.pick(20, 10, 6)), "earth", None, 0.5)
    if b.lod < 2:
        embers(b, 0.75, 1.2, 22, "e")
        logs(b, 0.62, 1.24, "l", 6)


@part("sign-ice", "prop", (2.5, 2.9, 2.5), (1000, 360, 80), ground=0.0, pose="ground", anchors={"glow": (0, 1.2, 0)}, solids=[solid((0, 1.0, 0), (0.75, 1.0, 0.75))])
@fitted
def sign_ice(b):
    """Pale blades that stand out of a mound of snow-white grit, as frost stands on a branch."""
    b.lathe([(1.25, 0.0), (1.05, 0.14), (0.6, 0.3), (0.0, 0.36)], b.pick(16, 9, 5), "stone", tone=1.5, uv=blade(b, "mound"))
    for k in range(b.pick(11, 7, 4)):
        q = b.rng(f"b{k}")
        a = k * 2.4
        d = 0.0 if k == 0 else 0.24 + 0.055 * k
        tall = 2.7 if k == 0 else q.uniform(0.75, 1.35) * (2.1 - 0.13 * k)
        lean = 0.05 if k == 0 else 0.16 + 0.05 * k
        w = 0.34 if k == 0 else q.uniform(0.17, 0.27)
        foot, head = (d * math.sin(a), 0.1, d * math.cos(a)), (d * math.sin(a) + lean * tall * math.sin(a), tall, d * math.cos(a) + lean * tall * math.cos(a))
        at = lambda t, r: [tuple(mix(foot[c], head[c], t) + (r * math.sin(a + TAU * j / b.pick(5, 5, 3)) if c == 0 else r * math.cos(a + TAU * j / b.pick(5, 5, 3)) if c == 2 else 0) for c in range(3)) for j in range(b.pick(5, 5, 3))]
        b.grid([at(0, w * 0.8), at(0.3, w), at(0.72, w * 0.8), at(1.0, 0.012)], "stone", blade(b, f"b{k}"), lambda x, y, z: mix(1.35, 1.9, min(1, y / 2.2)) * (1 + 0.08 * math.sin(7 * x + 5 * z)), 20, True)


@part("sign-deep", "prop", (3.1, 1.0, 3.1), (1300, 420, 90), ground=0.0, pose="ground", anchors={"water": (0, 0.72, 0)}, solids=[solid((0, 0.45, 0), (1.35, 0.45, 1.35))])
@fitted
def sign_deep(b):
    """Still water in a bowl so dark that it seems to have no floor."""
    bowl(b, 1.5, 0.84, 0.3, "stone", 0.78, thick=0.24, n=(24, 12, 7), rough=0.05)
    b.lathe([(1.1, 0.0), (1.0, 0.12), (0.85, 0.3)], b.pick(20, 10, 6), "stone", tone=0.8)
    b.poly(circle(1.24, 0.72, b.pick(24, 12, 7)), "iron", None, 0.55)
    # Shells of stone, one in each quarter, to drink from.
    for k in range(4) if b.lod == 0 else ():
        with b.at(ry=TAU * (k + 0.5) / 4):
            b.lathe([(0.0, 0.83), (0.1, 0.84), (0.16, 0.9), (0.13, 0.89), (0.0, 0.86)], 8, "canvas", (0, 0, 1.38), tone=1.1)


@part("sign-storm", "prop", (3.1, 3.6, 1.4), (1300, 420, 90), ground=0.0, pose="ground", anchors={"bell": (0, 2.5, 0)}, solids=[solid((-1.3, 1.4, 0), (0.25, 1.4, 0.4)), solid((1.3, 1.4, 0), (0.25, 1.4, 0.4))])
@fitted
def sign_storm(b):
    """A bell that only the wind rings: it hangs under the opening with a broad vane for its clapper."""
    for s in (-1, 1):
        for z in (-0.5, 0.5):
            stick(b, [(s * 1.45, 0, z), (s * 1.25, 1.9, z * 0.55), (s * 1.05, 3.1, 0.06 * z)][:: b.pick(1, 1, 2)], 0.2, n=b.pick(6, 5, 3), key=f"leg{s}{z}", taper=0.85)
        if b.lod < 2:
            stick(b, [(s * 1.38, 0.9, -0.42), (s * 1.38, 0.9, 0.42)], 0.11, key=f"rung{s}")
    stick(b, [(-1.45, 3.05, 0), (0, 3.3, 0), (1.45, 3.05, 0)], 0.24, 0.26, key="yoke", tone=1.05)
    m = b.pick(18, 9, 5)
    b.lathe([(0.56, 1.5), (0.5, 1.58), (0.4, 1.9), (0.36, 2.25), (0.26, 2.52), (0.0, 2.6)], m, "iron", tone=1.5)
    b.lathe([(0.0, 2.5), (0.3, 2.3), (0.5, 1.5), (0.56, 1.5)][::-1], m, "iron", tone=0.7) if b.lod == 2 else b.grid([circle(0.56, 1.5, m), circle(0.48, 1.5, m), circle(0.32, 2.2, m), circle(0.02, 2.48, m)], "iron", lambda i, j, p: (p[0], p[2]), 0.6, 50, True, flip=False)
    stick(b, [(0, 2.55, 0), (0, 3.2, 0)], 0.08, slot="iron", key="shackle")
    if b.lod < 2:
        stick(b, [(0, 2.4, 0), (0, 0.95, 0)], 0.04, slot="canvas", key="cord")
        with b.at((0, 0.72, 0), ry=0.5):
            stick(b, [(-0.26, 0, 0), (0, 0.05, 0), (0.26, 0, 0)], 0.5, 0.045, slot="board", key="vane", up=(0, 0, 1), tone=1.15)


@part("sign-stone", "prop", (2.2, 3.1, 1.9), (700, 260, 60), ground=0.0, pose="ground", solids=[solid((0, 1.3, 0), (0.75, 1.3, 0.6))])
@fitted
def sign_stone(b):
    """A rough stone as it came out of the ground, worn bright where hands touch it."""
    m = b.pick(14, 9, 5)
    prof = [(0.98, -0.05), (0.92, 0.35), (0.84, 0.95), (0.86, 1.45), (0.74, 2.1), (0.5, 2.65), (0.2, 2.95), (0.01, 3.0)]
    rows = []
    for i, (r, y) in enumerate(prof[:: 1 if b.lod == 0 else 2] + ([prof[-1]] if b.lod else [])):
        row = []
        for j, (x, yy, z) in enumerate(circle(r, y, m)):
            k = 1 + 0.2 * b.noise("rock", 2 * x / max(r, 0.01), y, 2 * z / max(r, 0.01), cell=1.1) + (0.05 * b.noise("chip", x, y, z, cell=0.3) if b.lod == 0 else 0)
            row.append((x * k + 0.14 * max(0, y - 1), yy, 0.76 * z * k))
        rows.append(row)
    touch = lambda x, y, z: 0.86 + 0.5 * math.exp(-((y - 1.15) / 0.32) ** 2) * (1 if z > 0 else 0.5)
    b.grid(rows, "stone", blade(b, "rock", 0.3), touch, 24, True)
    for k in range(b.pick(9, 5, 0)):
        q = b.rng(f"g{k}")
        a = TAU * k / b.pick(9, 5, 1) + q.uniform(-0.2, 0.2)
        s = q.uniform(0.16, 0.34)
        with b.at((1.0 * math.sin(a), 0, 0.86 * math.cos(a)), ry=q.uniform(0, 3)):
            hewn(b, (0, -0.02, 0), (s, s * 0.7, s * 0.9), key=f"g{k}", bevel=0.05, jitter=0.04)


@part("sign-bloom", "prop", (3.4, 4.9, 3.3), (2600, 700, 130), ground=0.0, pose="ground", solids=[solid((0, 1.2, 0), (0.3, 1.2, 0.3)), solid((0, 0.2, 0), (1.3, 0.2, 1.3))])
@fitted
def sign_bloom(b):
    """A living tree that grows toward the opening, in a bed of the earth it came from."""
    ring(b, 1.34, b.pick(13, 8, 5), (0.58 if b.lod == 0 else 0.98 if b.lod == 1 else 1.6, 0.4, 0.26), "k", bevel=0.06, jitter=0.03)
    b.lathe([(1.26, 0.28), (0.7, 0.42), (0.0, 0.5)], b.pick(14, 8, 5), "earth", tone=0.8)
    trunk = [(0.0, 0.3, 0.0), (0.12, 1.0, 0.06), (-0.06, 1.8, 0.1), (0.08, 2.6, -0.04), (0.0, 3.5, 0.0)]
    stick(b, trunk, 0.34, n=b.pick(8, 5, 3), taper=0.35, key="trunk")
    for k in range(5) if b.lod < 2 else ():
        a = TAU * k / 5
        stick(b, [(0.05 * math.sin(a), 0.75, 0.05 * math.cos(a)), (0.28 * math.sin(a), 0.42, 0.28 * math.cos(a)), (0.62 * math.sin(a + 0.3), 0.34, 0.62 * math.cos(a + 0.3))], 0.2, n=b.pick(6, 4, 3), taper=0.35, key=f"root{k}")
    heads = [(0.0, 3.95, 0.0, 0.86)] + [(0.92 * math.sin(a), 3.0 + 0.35 * math.sin(3 * a), 0.92 * math.cos(a), 0.66) for a in (0.4, 1.7, 2.9, 4.1, 5.3)]
    for k, (x, y, z, r) in enumerate(heads[: b.pick(6, 6, 3)]):
        if b.lod < 2 and k:
            stick(b, [(0.03, 1.95 + 0.12 * k, 0.03), (0.5 * x, y - 0.55, 0.5 * z), (x, y - 0.1, z)], 0.13, n=4, taper=0.5, key=f"limb{k}")
        tuft(b, (x, y, z), r, f"t{k}", 1.1)
    if b.lod == 0:
        for k in range(26):
            q = b.rng(f"flower{k}")
            x, y, z, r = heads[k % 6]
            a, e = q.uniform(0, TAU), q.uniform(-0.3, 0.9)
            p = (x + r * 1.03 * math.cos(e) * math.sin(a), y + 0.76 * r * math.sin(e), z + r * 1.03 * math.cos(e) * math.cos(a))
            b.lathe([(0.0, -0.05), (0.07, 0.0), (0.0, 0.05)], 5, "canvas", p, tone=1.5)


@part("sign-sand", "prop", (2.9, 1.1, 2.9), (1300, 420, 90), ground=0.0, pose="ground", solids=[solid((0, 0.4, 0), (1.3, 0.4, 1.3))])
@fitted
def sign_sand(b):
    """A wide low bowl of sand, raked anew each morning, and a stone that never stands where it stood."""
    bowl(b, 1.42, 0.62, 0.22, "plaster", 0.95, thick=0.12, n=(24, 12, 7), rough=0.02)
    b.lathe([(1.0, 0.0), (0.95, 0.16), (0.75, 0.3)][:: b.pick(1, 1, 2)], b.pick(20, 10, 6), "stone", tone=0.9)
    m, k = b.pick(28, 12, 7), b.pick(13, 2, 1)
    rows = [circle(1.27, 0.55, m)]
    for i in range(1, k):
        r = 1.27 * (1 - i / k)
        rows.append([(x, 0.56 + (0.022 * (1 if i % 2 else -1) if b.lod == 0 else 0), z) for x, _, z in circle(r, 0, m, 0.0)])
    b.grid(rows + [circle(0.02, 0.57, m)], "canvas", lambda i, j, p: (p[0], p[2]), lambda x, y, z: 1.2 if y > 0.56 else 0.98, 30, True)
    with b.at((0.42, 0.52, 0.3), ry=0.7):
        hewn(b, (0, 0, 0), (0.42, 0.38, 0.32), key="still", bevel=0.13, jitter=0.03, tone=0.75)


# ---- How the people meet it ----------------------------------------------------------------------


@part("round-worship", "prop", (5.5, 0.6, 5.5), (900, 300, 80), ground=0.0, pose="ground", solids=[])
@fitted
def round_worship(b):
    """Open to all: low curved benches, four ways in, and garlands left on them."""
    for k in range(4):
        mid = TAU * (k + 0.5) / 4
        arc = [(2.45 * math.sin(mid + t), 0.4, 2.45 * math.cos(mid + t)) for t in span(-0.5, 0.5, b.pick(6, 3, 1))]
        stick(b, arc, 0.42, 0.12, slot="board", key=f"bench{k}", tone=1.1)
        for t in (-0.4, 0.4) if b.lod < 2 else ():
            a = mid + t
            with b.at((2.45 * math.sin(a), 0, 2.45 * math.cos(a)), ry=a):
                hewn(b, (0, 0, 0), (0.2, 0.36, 0.36), "post", key=f"foot{k}{t}", bevel=0)
        if b.lod == 0:
            a0 = mid - 0.18
            for i in range(9):
                a = a0 + 0.045 * i
                b.lathe([(0.0, -0.05), (0.06, 0.0), (0.0, 0.05)], 5, "cloth" if i % 3 == 0 else "leaf" if i % 3 == 1 else "canvas", ((2.45 + 0.05 * math.sin(2.1 * i)) * math.sin(a), 0.5, (2.45 + 0.05 * math.sin(2.1 * i)) * math.cos(a)), tone=1.25)


@part("round-ward", "prop", (5.5, 2.4, 5.5), (1400, 460, 110), ground=0.0, pose="ground", anchors={"lamp": (2.45 * math.sin(TAU / 20), 1.98, 2.45 * math.cos(TAU / 20))},
      solids=[solid((2.4 * math.sin(TAU * k / 10), 0.5, 2.4 * math.cos(TAU * k / 10)), (0.5, 0.5, 0.5)) for k in range(1, 10)])
@fitted
def round_ward(b):
    """Watched over: a rail all round but for one gap, and a lamp beside the gap that is never out."""
    n = 10
    at = lambda k, y: (2.45 * math.sin(TAU * (k + 0.5) / n), y, 2.45 * math.cos(TAU * (k + 0.5) / n))
    for k in range(n):
        x, _, z = at(k, 0)
        lamp = k == 0
        if b.lod < 2 or k % 3 == 0:
            stick(b, [(x, 0, z), (x, 1.72 if lamp else 1.02, z)], 0.17 if lamp else 0.14, key=f"p{k}", n=b.pick(6, 4, 3))
        if k < n - 1:
            for y, w in ((0.92, 0.12), (0.45, 0.09))[: b.pick(2, 2, 1)]:
                stick(b, [at(k, y), at(k + 1, y)], w, n=b.pick(4, 4, 3), key=f"r{k}{y}")
    x, _, z = at(0, 0)
    b.lathe([(0.07, 1.7), (0.19, 1.74), (0.19, 1.79)], b.pick(8, 5, 3), "iron", (x, 0, z))
    b.lathe([(0.13, 1.79), (0.15, 1.98), (0.12, 2.16)], b.pick(8, 5, 3), "pane", (x, 0, z), tone=1.15)
    b.lathe([(0.22, 2.14), (0.14, 2.27), (0.0, 2.38)], b.pick(8, 5, 3), "iron", (x, 0, z))


@part("round-shun", "prop", (5.3, 1.1, 5.3), (600, 260, 80), ground=0.0, pose="ground",
      solids=[solid((2.3 * math.sin(TAU * (k + 0.5) / 9), 0.4, 2.3 * math.cos(TAU * (k + 0.5) / 9)), (0.25, 0.45, 0.25)) for k in range(9)])
@fitted
def round_shun(b):
    """Kept away from: a ring of stones with nothing in it, and the place where something stood."""
    for k in range(9):
        q = b.rng(f"s{k}")
        a = TAU * (k + 0.5) / 9
        with b.at((2.3 * math.sin(a), -0.03, 2.3 * math.cos(a)), ry=a, rx=q.uniform(-0.1, 0.1)):
            hewn(b, (0, 0, 0), (q.uniform(0.4, 0.56), q.uniform(0.62, 1.02), 0.32), key=f"s{k}", taper=0.72, bevel=b.pick(0.1, 0.1, 0), jitter=0.03, tone=q.uniform(0.85, 1.05))
    if b.lod < 2:
        b.lathe([(0.72, 0.035), (0.68, 0.05), (0.0, 0.055)], b.pick(14, 8, 5), "earth", tone=0.45)
