"""Thatch at 50 degrees (group A). The roof recipe is in ../../README.md.

Strips lie flat: s runs up the slope (toward -z) and y stands out of it. y = 0 is the roof's
reference plane, on which the wall's top outer edge lies; the straw is T thick over it. Each strip
hangs a lip over the top of the strip below, so their joints need no exact match.
"""

import math

from ..lib import BAY, part, smooth, span

HALF = BAY / 2
T = 0.35
STRIP = 1.2
LAP = 0.045
# A strip's top runs on this far under the next one's lip, whose edge wanders up the slope.
TAIL = 0.09
PITCH = math.radians(50)
# The bell-cast: over the lowest CAST meters of slope the pitch eases by 20 degrees.
CAST = 1.08
# Along the slope from the drip up to the wall line.
DROP = 0.94
# v of the painted courses: four to a strip, the lip above the painted shade.
V = lambda s: 0.09 + s * 1.28 / STRIP


def lift(s):
    """How far the bell-cast raises the roof over its reference plane, s meters up from the drip."""
    return math.tan(math.radians(20)) * CAST / 2 * max(0.0, 1 - s / CAST) ** 2


def lip(b, x, cell=0.33):
    """The ragged edge of a course: 0 at the joints."""
    return b.noise("lip", x, cell=cell) * b.joint(x, 0.25) if b.lod == 0 else 0.0


def straw(b, x, s, base=1.0):
    """Streaks down the slope and slow weathering across it."""
    if b.lod:
        return base
    return base * (1 + (0.09 * b.noise("streak", x, s, cell=0.31) + 0.05 * b.noise("old", x, s, cell=1.0)) * b.joint(x))


def sheet(b, prof, slot, nx, tone, wobble=None, uvv=None, crease=70):
    """Loft a profile [(s, y, tone, v or None)] along x."""
    xs = span(-HALF, HALF, nx)
    rows, tones = [], {}
    for i, (s, y, t, v) in enumerate(prof):
        row = []
        for x in xs:
            ds, dy = wobble(i, x) if wobble else (0, 0)
            p = (x, y + dy, -(s + ds))
            tones[tuple(round(q, 6) for q in p)] = straw(b, x, s, t) * tone
            row.append(p)
        rows.append(row)
    arc, a = [0.0], 0.0
    for p, q in zip(prof, prof[1:]):
        a += math.hypot(q[0] - p[0], q[1] - p[1])
        arc.append(a)
    uv = lambda i, j, p: (p[0] + HALF, prof[i][3] if prof[i][3] is not None else arc[i])
    b.grid(rows, slot, uv, lambda x, y, z: tones[(round(x, 6), round(y, 6), round(z, 6))], crease)


@part("thatch-eave", "shell", (BAY, T + 0.2, STRIP), (110, 22, 4), tile=True, pose="roof:50",
      anchors={"wall": (0, 0, -DROP)})
def thatch_eave(b):
    r = T / 2
    under = [(STRIP, 0.0, 0.7, -1.2), (0.62, lift(0.62), 0.78, -0.6)]
    if b.lod == 0:
        nose = [(r + 0.02 + (r + 0.02) * math.cos(a), lift(0.1) + r + r * math.sin(a), t, None)
                for a, t in ((math.radians(q), t) for q, t in ((268, 0.8), (222, 0.88), (180, 1.02), (135, 1.1), (92, 1.06)))]
        nose = [(s, y, t, -0.18 + 0.07 * k) for k, (s, y, t, _) in enumerate(nose)]
        top = [(s, T + lift(s), t, V(s)) for s, t in ((0.52, 1.0), (0.86, 1.0), (STRIP + TAIL, 0.92))]
        prof = under + nose + top
        # The nose droops and swells as straw does where it was cut by eye.
        w = [0, 0.3, 1, 1, 1, 0.9, 0.7, 0.4, 0.2, 0]

        def wobble(i, x):
            k = lip(b, x) * w[i]
            return (0.028 * k if 2 <= i <= 5 else 0.0, 0.03 * k + 0.02 * b.noise("lump", x, prof[i][0], cell=0.6) * b.joint(x) * w[i])

        sheet(b, prof, "thatch", 7, 1.0, wobble)
    elif b.lod == 1:
        prof = [(STRIP, 0.0, 0.8, -1.2), (0.12, lift(0.1), 0.85, -0.18), (0.0, 0.22 + r * 0.6, 1.0, 0.0),
                (0.16, T + lift(0.1), 1.05, V(0.16)), (0.62, T + lift(0.62), 1.0, V(0.62)), (STRIP + TAIL, T - 0.015, 1.0, V(STRIP + TAIL))]
        sheet(b, prof, "thatch", 2, 1.0)
    else:
        prof = [(0.1, lift(0.1), 0.85, -0.18), (0.0, T + lift(0), 1.0, 0.0), (STRIP + TAIL, T - 0.015, 1.0, V(STRIP + TAIL))]
        sheet(b, prof, "thatch", 1, 1.0)


@part("thatch-field", "shell", (BAY, T, STRIP), (70, 10, 2), tile=True, pose="roof:50")
def thatch_field(b):
    if b.lod == 2:
        sheet(b, [(-LAP, T + 0.06, 1.0, V(0)), (STRIP + TAIL, T - 0.015, 1.0, V(STRIP + TAIL))], "thatch", 1, 1.0)
        return
    # The underside closes the gable's overhang and a porch seen from below.
    n = b.segs(BAY)
    xs = span(-HALF, HALF, n)
    b.grid([[(x, 0, -STRIP) for x in xs], [(x, 0, 0) for x in xs]], "thatch",
           lambda i, j, p: (p[0] + HALF, -p[2]), 0.72)
    if b.lod == 1:
        sheet(b, [(-LAP, T - 0.05, 0.85, 0.0), (-LAP, T + 0.07, 1.02, V(0)), (STRIP + TAIL, T - 0.015, 1.0, V(STRIP + TAIL))], "thatch", 2, 1.0)
        return
    prof = [(-0.02, T - 0.06, 0.8, -0.04), (-LAP, T + 0.012, 0.95, 0.03), (0.015, T + 0.066, 1.1, V(0)),
            (0.3, T + 0.062, 1.03, V(0.3)), (0.78, T + 0.032, 0.99, V(0.78)), (STRIP + TAIL, T - 0.015, 0.9, V(STRIP + TAIL))]
    w = [1, 1, 1, 0.7, 0.4, 0]
    # The course's edge wanders up the slope more than down it, so it never bares the strip below.
    sheet(b, prof, "thatch", 8, 1.0, lambda i, x: ((0.03 + 0.075 * lip(b, x)) * b.joint(x) * w[i], (0.012 * lip(b, x) + 0.022 * b.noise(
        "lump", x, prof[i][0], cell=0.55) * b.joint(x)) * w[i]))


def bolster(top, half=0.2):
    """The verge's section (x, y), counterclockwise seen from the foot of the slope: a fat roll."""
    return [(0.6 * half, -0.03), (0.98 * half, 0.07), (1.06 * half, 0.21), (0.82 * half, top - 0.05), (0.32 * half, top + 0.005),
            (-0.32 * half, top + 0.005), (-0.82 * half, top - 0.05), (-1.06 * half, 0.21), (-0.98 * half, 0.07), (-0.6 * half, -0.03)]


def verge(b, stations):
    """Loft bolster sections: stations of (s, y offset, size, top, tone), closed by a round nose."""
    keep = b.pick(range(10), (0, 2, 4, 5, 7, 9), (0, 3, 6, 9))
    rows, s_of, tones = [], [], []
    for k, (s, dy, size, top, t) in enumerate(stations):
        if b.lod == 2:
            top, size = top + 0.04, size * 1.15
        prof = bolster(top)[::-1]  # left to right, so that the sheet faces outward
        mid = top / 2
        row = []
        for j in keep:
            x, y = prof[j]
            f = 0.014 if b.lod == 0 and 0 < k < len(stations) - 1 else 0
            x = x * size + f * b.noise("vx", x * 4, s, y * 3, cell=0.5)
            y = mid + (y - mid) * size + dy + f * b.noise("vy", x * 4, s, y * 3, cell=0.5)
            row.append((x, y, -s))
        rows.append(row)
        s_of.append(s)
        tones.append(t)
    n = len(keep)
    if b.lod < 2:
        tip = [sum(p[k] for p in rows[0]) / n for k in range(3)]
        tip[2] += 0.012
        rows.insert(0, [tuple(tip)] * n)
        s_of.insert(0, s_of[0] - 0.1)
        tones.insert(0, tones[0])
    near = lambda z: tones[min(range(len(s_of)), key=lambda k: abs(s_of[k] + z))]
    b.grid(rows, "thatch", lambda i, j, p: (0.1 + 0.95 * j / (n - 1), V(s_of[i])),
           lambda x, y, z: near(z) * (0.8 + 0.2 * smooth(0, 0.2, y)), 80)
    if b.lod < 2:
        # Its underside, seen from the gable's foot.
        b.grid([[r[-1], r[0]] for r in rows], "thatch", lambda i, j, p: (p[0], -p[2]), 0.7, 40)


@part("thatch-verge", "shell", (0.42, T + 0.12, STRIP), (90, 18, 4), pose="roof:50")
def thatch_verge(b):
    if b.lod == 0:
        st = [(-LAP, 0.0, 0.86, T + 0.09, 0.94), (0.0, 0.0, 1.02, T + 0.125, 1.1), (0.6, 0, 1.01, T + 0.1, 1.0), (STRIP + TAIL, 0, 0.96, T + 0.06, 0.93)]
    elif b.lod == 1:
        st = [(-LAP, 0, 1.0, T + 0.12, 1.0), (STRIP + TAIL, 0, 0.96, T + 0.06, 1.0)]
    else:
        st = [(-LAP, 0, 1.0, T + 0.12, 1.0), (STRIP + TAIL, 0, 0.96, T + 0.06, 1.0)]
    verge(b, st)


@part("thatch-verge-foot", "shell", (0.42, T + 0.3, STRIP), (110, 24, 6), pose="roof:50",
      anchors={"wall": (0, 0, -DROP)})
def thatch_verge_foot(b):
    """The verge of the eave strip: it follows the bell-cast and closes the roof's corner."""
    ss = b.pick([(-0.05, 0.55, 1.0), (-0.01, 0.92, 1.06), (0.14, 1.08, 1.07), (0.6, 1.04, 1.02), (STRIP + TAIL, 0.97, 0.95)],
                [(-0.04, 0.85, 1.0), (0.3, 1.07, 1.0), (STRIP + TAIL, 0.97, 1.0)], [(-0.05, 1.0, 1.0), (STRIP + TAIL, 0.97, 1.0)])
    verge(b, [(s, lift(s), k, T + 0.09, t) for s, k, t in ss])


# The apex of the straw's own surfaces over that of the reference planes.
APEX = T / math.cos(PITCH)


def ridge_section(d, n, r, lod):
    """The ridge cap's section (z, y) from the front skirt over the roll to the back: the skirt's
    length d along the slope and height n over the straw, and the roll's radius."""
    c, s = math.cos(PITCH), math.sin(PITCH)
    at = lambda q, h: (q * c + h * s, APEX - q * s + h * c)
    y0 = APEX + 0.13
    if lod == 0:
        front = [at(d, -0.03), at(d - 0.02, n)]
        arc = [(r * math.cos(a), y0 + r * math.sin(a)) for a in (math.radians(q) for q in (-32, 48, 132, 212))]
    elif lod == 1:
        front = [at(d - 0.01, n * 0.4)]
        arc = [(r * 0.75, y0 + r * 0.85), (-r * 0.75, y0 + r * 0.85)]
    else:
        front = [at(d, n)]
        arc = [(0.0, y0 + r)]
    return front + arc + [(-z, y) for z, y in front[::-1]]


def ridge_rows(b, stations):
    """Loft stations of (x, skirt, height, radius, lift, tone) along the ridge; returns the rows."""
    secs = [(x, [(z, y + dy) for z, y in ridge_section(d, n, r, b.lod)], t) for x, d, n, r, dy, t in stations]
    m = len(secs[0][1])
    rows = [[(x, sec[i][1], sec[i][0]) for x, sec, _ in secs] for i in range(m)]
    tone = {round(x, 5): t for x, _, t in secs}
    shade = lambda x, y, z: tone[round(x, 5)] * (0.9 + 0.14 * smooth(APEX - 0.3, APEX + 0.25, y))
    arc = [0.0]
    for p, q in zip(secs[0][1], secs[0][1][1:]):
        arc.append(arc[-1] + math.dist(p, q))
    b.grid(rows, "ridge", lambda i, j, p: (p[0] + HALF, 0.09 + arc[i]), shade, 72)
    return rows


def withy(b, x, r, dy=0.0):
    """A twisted hazel band round the roll: a flat strap, its middle proud."""
    y0 = APEX + 0.13 + dy
    pts = [((r + 0.022) * math.cos(a), y0 + (r + 0.022) * math.sin(a)) for a in (math.radians(q) for q in (-40, 35, 90, 145, 220))]
    uv = b.plank(f"withy{x:.2f}", 0.6)
    b.grid([[(x - 0.055, y, z), (x + 0.055, y, z)] for z, y in pts], "post", lambda i, j, p: uv(0.12 * i, j), 1.0, 75)


@part("thatch-ridge", "shell", (BAY, APEX + 0.3, 1.0), (90, 18, 4), tile=True, pose="ridge")
def thatch_ridge(b):
    """The bound ridge: a roll of straw tied down every 0.8 m over a cap whose skirt hangs in waves.

    Its origin is where the reference planes meet.
    """
    if b.lod:
        ridge_rows(b, [(x, 0.7, 0.075, 0.165, 0, 0.98) for x in span(-HALF, HALF, b.pick(0, 2, 1))])
        return
    st = []
    for i, x in enumerate(span(-HALF, HALF, 6)):
        bound = i % 2 == 1
        wob = b.noise("ridge", x, cell=0.5) * b.joint(x)
        r = (0.13 if bound else 0.18) + 0.01 * wob
        st.append((x, (0.57 if bound else 0.71) + 0.03 * wob, 0.075, r, 0.015 * wob, 0.84 if bound else 1.05))
        if bound:
            withy(b, x, r, 0.015 * wob)
    ridge_rows(b, st)


@part("thatch-ridge-end", "shell", (0.66, APEX + 0.4, 1.0), (90, 26, 8), pose="ridge")
def thatch_ridge_end(b):
    """The ridge's nose over the gable: x = 0 is the verge's middle line, +x outward. It runs
    0.4 m inward to the first bay; turned half round it serves the other gable."""
    st = b.pick(
        [(-0.4, 0.71, 0.075, 0.18, 0.0, 1.05), (-0.13, 0.6, 0.085, 0.14, 0.012, 0.84), (0.1, 0.72, 0.15, 0.19, 0.045, 1.05),
         (0.21, 0.69, 0.13, 0.18, 0.06, 1.0), (0.265, 0.6, 0.04, 0.11, 0.06, 0.86)],
        [(-0.4, 0.7, 0.075, 0.165, 0, 0.98), (0.26, 0.76, 0.14, 0.18, 0.05, 1.0)],
        [(-0.4, 0.7, 0.075, 0.165, 0, 0.98), (0.26, 0.76, 0.14, 0.18, 0.05, 1.0)],
    )
    rows = ridge_rows(b, st)
    if b.lod == 0:
        withy(b, -0.13, 0.14, 0.012)
    end = [r[-1] for r in rows]
    mid = (end[0][0] + (0.015 if b.lod == 0 else 0), APEX - 0.12, 0.0)
    foot = [(end[0][0], APEX - 0.62, end[-1][2] * 0.9), (end[0][0], APEX - 0.62, end[0][2] * 0.9)]
    b.poly((end + foot)[::-1], "ridge", lambda p: (p[2] + 0.5, p[1]), 0.86, 40, center=mid)
