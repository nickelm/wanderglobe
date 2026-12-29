"""Palm thatch, laid in courses of folded leaves over poles: thinner and shaggier than straw.

The strips lie as the northern thatch does (../../../README.md, "The roof recipe"): s runs up the
slope toward -z, y stands out of it, and y = 0 is the plane on the wall's head. The same strips lay
a steep roof, its hips and the low skirt over a veranda.
"""

import math

from ...lib import BAY, mix, part, smooth, span
from .poles import HALF, pole, ring

T = 0.24
STRIP = 1.2
TAIL = 0.08
# Along the slope from the drip up to the wall line.
DROP = 0.75
# The pitch the ridge's cap is made for.
PITCH = math.radians(52)


def ragged(b, x, s, k=1.0, cell=0.17):
    return k * b.noise("rag", x, s, cell=cell) * b.joint(x, 0.12) if b.lod == 0 else 0.0


def streak(b, x, s):
    if b.lod:
        return 1.0
    return 1 + (0.1 * b.noise("streak", x, s * 0.3, cell=0.2) + 0.07 * b.noise("old", x, s, cell=0.8)) * b.joint(x)


def courses(b, s0, s1, n, nx, top=None):
    """Leaves in n steps from s0 up to s1, each step's edge ragged and in its own shadow."""
    xs = span(-HALF, HALF, nx)
    rows, tones = [], []
    step = (s1 - s0) / n
    for k in range(n):
        a = s0 + k * step
        for s, y, t in ((a - 0.05, T - 0.055, 0.62), (a - 0.045, T + 0.035, 1.12)):
            rows.append([(x, y + (0.02 * b.noise("lump", x, a, cell=0.5) * b.joint(x) if b.lod == 0 else 0), -(s + ragged(b, x, a, 0.07))) for x in xs])
            tones.append(t)
    rows.append([(x, T - 0.02, -(s1 + TAIL)) for x in xs])
    tones.append(0.9)
    shade = {}
    for row, t in zip(rows, tones):
        for p in row:
            shade[tuple(round(q, 5) for q in p)] = t * streak(b, p[0], p[2])
    b.grid(rows, "thatch", lambda i, j, p: (p[0] + HALF, -p[2]), lambda x, y, z: shade[(round(x, 5), round(y, 5), round(z, 5))], 55)


def underside(b, s0, s1, nx, y=0.0):
    xs = span(-HALF, HALF, nx)
    b.grid([[(x, y, -s1) for x in xs], [(x, y, -s0) for x in xs]], "thatch", lambda i, j, p: (p[0] + HALF, -p[2]), 0.55)


@part("palm-field", "shell", (BAY, T + 0.05, STRIP), (110, 18, 2), tile=True, pose="roof:50")
def palm_field(b):
    if b.lod == 2:
        b.grid([[(x, T + 0.02, 0.05) for x in (-HALF, HALF)], [(x, T, -STRIP - TAIL) for x in (-HALF, HALF)]], "thatch", lambda i, j, p: (p[0] + HALF, -p[2]))
        return
    n = b.segs(BAY)
    courses(b, 0.0, STRIP, b.pick(3, 1, 1), b.pick(4, 2, 1))
    underside(b, 0.0, STRIP, b.pick(2, 1, 1))
    if b.lod == 0:
        pole(b, (-HALF, -0.035, -0.6), (HALF, -0.035, -0.6), 0.035, "post", 4, 1, 0.8, caps=(False, False), key="purlin")


@part("palm-eave", "shell", (BAY, T + 0.34, STRIP), (190, 26, 4), tile=True, pose="roof:50", anchors={"wall": (0, 0, -DROP)})
def palm_eave(b):
    """The lowest strip: its leaves hang over the edge in a fringe nobody has cut straight."""
    if b.lod == 2:
        xs = (-HALF, HALF)
        b.grid([[(x, -0.12, -0.02) for x in xs], [(x, T, 0.0) for x in xs], [(x, T, -STRIP - TAIL) for x in xs]], "thatch", lambda i, j, p: (p[0] + HALF, -p[2]))
        return
    n = b.segs(BAY)
    courses(b, 0.05, STRIP, b.pick(3, 1, 1), b.pick(4, 2, 1))
    underside(b, 0.06, STRIP, b.pick(2, 1, 1))
    # The fringe, seen from both sides: long and short ends.
    m = b.pick(14, 2, 1)
    r = b.rng("fringe")
    xs = span(-HALF, HALF, m)
    hang = [0.0 if b.lod else (r.uniform(0.02, 0.17) if 0 < i < m else 0.08) * (1 if i % 2 else 0.45) for i in range(m + 1)]
    low = [(x, -0.1 - h + (0 if b.lod == 0 else -0.05), 0.045 - 0.25 * h) for x, h in zip(xs, hang)]
    high = [(x, T + 0.02, 0.0) for x in xs]
    uv = lambda i, j, p: (p[0] + HALF, 0.3 * i)
    dark = lambda x, y, z: 0.78 if y < 0 else 1.05
    b.grid([low, high], "thatch", uv, dark, 60)
    b.grid([low, [(x, 0.0, -0.07) for x in xs]], "thatch", uv, 0.55, 60, flip=True)
    if b.lod == 0:
        pole(b, (-HALF, -0.04, -0.14), (HALF, -0.04, -0.14), 0.04, "post", 4, 1, 0.85, caps=(False, False), key="plate")
        for k, x in enumerate((-0.8, 0.0, 0.8)):
            pole(b, (x, -0.055, 0.0), (x, -0.055, -STRIP), 0.045, "post", 4, 1, 0.8, caps=(True, False), key=f"rafter{k}")


def verge(b, s0, foot):
    """The gable's edge: the leaves' ends over a board, with a pole tied along it."""
    ss = [s0, STRIP * 0.5, STRIP + 0.02] if b.lod == 0 else [s0, STRIP + 0.02]
    prof = b.pick([(-0.2, T + 0.03), (0.0, T + 0.09), (0.12, T + 0.02), (0.1, -0.02), (0.04, -0.07)],
                  [(-0.2, T + 0.03), (0.08, T + 0.07), (0.08, -0.06)], [(-0.2, T + 0.03), (0.08, T + 0.07), (0.08, -0.06)])
    rows = [[(x + (0.02 * b.noise("v", x * 5, y * 5, s, cell=0.6) if b.lod == 0 else 0), y, -s) for x, y in prof] for s in ss]
    b.grid(rows, "thatch", lambda i, j, p: (0.12 * j, -p[2]), lambda x, y, z: 1.05 if y > T else 0.82, 75)
    b.grid([[r[-1], (-0.2, -0.0, r[0][2])] for r in rows], "thatch", lambda i, j, p: (p[0], -p[2]), 0.55, 40)
    if b.lod < 2:
        # The barge board under the leaves, with a plain stepped foot.
        w = 0.2
        q = [(0.055, -0.05 - w, -s0), (0.055, -0.05 - w, -STRIP), (0.055, 0.0, -STRIP), (0.055, 0.0, -s0)]
        uv = b.plank("barge", STRIP)
        at = lambda p: uv(-p[2], (p[1] + 0.25) / 0.25)
        b.poly([q[0], q[1], q[2], q[3]], "paint", at, 1.0)
        b.poly([(x - 0.05, y, z) for x, y, z in q][::-1], "paint", at, 0.7)
        b.poly([(0.055, -0.25, -s0), (0.005, -0.25, -s0), (0.005, -0.25, -STRIP), (0.055, -0.25, -STRIP)], "paint", at, 0.7)
        if foot:
            b.poly([(0.005, -0.25, -s0), (0.055, -0.25, -s0), (0.055, 0.0, -s0), (0.005, 0.0, -s0)], "paint", None, 1.0)
            b.poly([rows[0][k] for k in range(len(prof))][::-1] + [(-0.2, 0.0, -s0)], "thatch", lambda p: (p[0], p[1]), 0.9)


@part("palm-verge", "shell", (0.4, T + 0.36, STRIP), (60, 18, 6), pose="roof:50")
def palm_verge(b):
    verge(b, -0.04, False)


@part("palm-verge-foot", "shell", (0.4, T + 0.36, STRIP), (70, 24, 6), pose="roof:50", anchors={"wall": (0, 0, -DROP)})
def palm_verge_foot(b):
    verge(b, -0.05, True)


APEX = T / math.cos(PITCH)


def cap(b, stations, slot="ridge"):
    """The ridge's cover: leaves folded over it, held down by poles along it."""
    c, s = math.cos(PITCH), math.sin(PITCH)
    def section(d, k):
        at = lambda q, h: (q * c + h * s, APEX - q * s + h * c)
        half = b.pick([at(d, -0.02), at(d - 0.03, 0.1), at(0.3, 0.13), (0.1 * k, APEX + 0.28 * k)], [at(d, 0.05), (0.1, APEX + 0.27)], [at(d, 0.05), (0.02, APEX + 0.28)])
        return half + [(-z, y) for z, y in half[::-1]]
    rows = []
    secs = [(x, section(d, k)) for x, d, k in stations]
    for i in range(len(secs[0][1])):
        rows.append([(x, sec[i][1], sec[i][0]) for x, sec in secs])
    m = len(rows)
    b.grid(rows, slot, lambda i, j, p: (p[0] + HALF, 0.28 * min(i, m - 1 - i)), lambda x, y, z: 0.86 + 0.24 * smooth(APEX - 0.4, APEX + 0.2, y), 60)
    return rows, section


@part("palm-ridge", "shell", (BAY, APEX + 0.4, 1.1), (190, 30, 4), tile=True, pose="ridge")
def palm_ridge(b):
    c, s = math.cos(PITCH), math.sin(PITCH)
    at = lambda q, h: (q * c + h * s, APEX - q * s + h * c)
    r = b.rng("d")
    if b.lod:
        cap(b, [(x, 0.78, 1) for x in span(-HALF, HALF, b.pick(0, 2, 1))])
        return
    cap(b, [(x, 0.78 + (r.uniform(-0.09, 0.09) if 0 < i < 8 else 0), 1) for i, x in enumerate(span(-HALF, HALF, 8))])
    for sign in (-1, 1):
        for q in (0.2, 0.55):
            z, y = at(q, 0.16)
            pole(b, (-HALF, y, sign * z), (HALF, y, sign * z), 0.036, "post", 4, 2, 1.05, caps=(False, False), key=f"hold{q}{sign}")
    # Splints pushed through under it, their ends standing out.
    for k, x in enumerate((-0.8, 0.0, 0.8)):
        z, y = at(0.34, 0.12)
        pole(b, (x, y + 0.02, -z - 0.16), (x + 0.03, y + 0.05, z + 0.16), 0.03, "post", 4, 1, 1.1, key=f"splint{k}")


@part("palm-ridge-end", "shell", (0.9, APEX + 0.6, 1.1), (150, 40, 8), pose="ridge")
def palm_ridge_end(b):
    """The ridge's end over a gable: its cover runs a little past the verge and up. x = 0 is the
    verge's line, +x outward; it reaches 0.4 m inward."""
    c, s = math.cos(PITCH), math.sin(PITCH)
    rows, _ = cap(b, b.pick([(-0.4, 0.78, 1), (0.05, 0.72, 1.05), (0.3, 0.5, 1.18)], [(-0.4, 0.78, 1), (0.3, 0.55, 1.12)], [(-0.4, 0.78, 1), (0.3, 0.55, 1.1)]))
    end = [r[-1] for r in rows]
    b.poly(end[::-1], "ridge", lambda p: (p[2], p[1]), 0.7, 40)
    if b.lod < 2:
        for sign in (-1, 1):
            z, y = 0.2 * c + 0.16 * s, APEX - 0.2 * s + 0.16 * c
            pole(b, (-0.4, y, sign * z), (0.46, y + 0.12, sign * z * 0.6), 0.036, "post", b.pick(5, 3, 3), b.pick(2, 1, 1), 1.05, caps=(False, True), key=f"hold{sign}")


@part("ridge-sheaf", "detail", (0.8, 1.0, 0.5), (110, 40, 8), pose="ridge")
def ridge_sheaf(b):
    """A sheaf of leaf stalks bound upright on the ridge's end, fanned as it dries. Our own ending
    for a ridge: three uneven sprays, no horns and no beast. y = 0 is the reference ridge."""
    y0 = APEX + 0.16
    if b.lod == 2:
        for f in (False, True):
            b.grid([[(-0.08, y0, 0), (0.08, y0, 0)], [(-0.24, y0 + 0.75, 0), (0.3, y0 + 0.7, 0)]], "thatch", None, 1.0, 30, flip=f)
        return
    b.lathe([(0.12, y0 - 0.1), (0.085, y0 + 0.14), (0.1, y0 + 0.2)], b.pick(7, 5, 4), "ridge", tone=0.95)
    r = b.rng("fan")
    n = b.pick(9, 5, 3)
    for k in range(n):
        a = -0.62 + 1.24 * k / (n - 1)
        l = 0.62 + 0.2 * math.cos(2.6 * a) + r.uniform(-0.07, 0.07)
        z = r.uniform(-0.07, 0.07)
        p, q = (0.03 * a, y0 + 0.12, 0), (math.sin(a) * l, y0 + 0.12 + math.cos(a) * l, z)
        w = 0.035
        m = tuple(mix(u, v, 0.55) for u, v in zip(p, q))
        d = [(p[0], p[1], p[2]), (m[0] + w * math.cos(a), m[1] - w * math.sin(a), m[2]), q, (m[0] - w * math.cos(a), m[1] + w * math.sin(a), m[2])]
        b.poly(d, "thatch", lambda t: (t[0], t[1]), 1.1, ao=0.3)
        b.poly(d[::-1], "thatch", lambda t: (t[0], t[1]), 0.95, ao=0.3)
    if b.lod == 0:
        b.lathe([(0.105, y0 + 0.08), (0.11, y0 + 0.11), (0.105, y0 + 0.15)], 7, "cloth", tone=1.0)


@part("hip-roll", "shell", (0.6, 0.34, STRIP), (70, 18, 4), pose="roof:40")
def hip_roll(b):
    """The roll over a hip, along z as a strip lies: y = 0 is where the two coverings' tops meet."""
    n = b.pick(5, 2, 1)
    ss = span(-0.04, STRIP + 0.04, b.pick(4, 1, 1))
    rows = []
    for k, s in enumerate(ss):
        w = 0.27 + (0.03 * b.noise("w", s, cell=0.4) if b.lod == 0 else 0)
        h = 0.19 - (0.035 if b.lod == 0 and k % 2 else 0)
        rows.append([(-w * math.cos(math.pi * j / n), -0.14 + (h + 0.05) * math.sin(math.pi * j / n) if n > 1 else 0.1, -s) for j in range(n + 1)])
    b.grid(rows, "ridge", lambda i, j, p: (0.14 * j, -p[2]), lambda x, y, z: 0.82 + 1.1 * max(0, y + 0.1), 70)
    if b.lod == 0:
        for s in (0.3, 0.9):
            pts = [(-0.29 * math.cos(math.pi * j / 4), -0.13 + 0.24 * math.sin(math.pi * j / 4)) for j in range(5)]
            b.grid([[(x, y, -s + o) for x, y in pts] for o in (0.035, -0.035)], "post", lambda i, j, p: (0.1 * j, 0.05 * i), 1.0, 70)
