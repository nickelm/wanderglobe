"""The inn's round end (group A): a half drum of lime and big windows on a stone foot.

The origin is the round's center on the wall line; angles run from -90 to 90 degrees, 0 outward.
The grammar lays the stone below the floor; the straw over it is roofs_cone.py.
"""

import math

from ..lib import basket_arch, mix, painted_block, part, smooth, solid, span

R, HIGH = 3.6, 3.7
STEP = math.radians(36)
WINDOWS = [-2, -1, 0, 1, 2]


def ring(b, prof, n, slot, tone=1.0, crease=50, uv=None, wobble=0.0, key="ring"):
    """Sweep a profile [(radius, y)] round the drum in n flats."""
    ang = span(-math.pi / 2, math.pi / 2, n)
    rows = []
    for r, y in prof:
        row = []
        for a in ang:
            q = r + (wobble * b.noise(key, a * R, y, cell=0.9) if b.lod == 0 else 0)
            row.append((q * math.sin(a), y, q * math.cos(a)))
        rows.append(row)
    b.grid(rows, slot, uv or (lambda i, j, p: (R * ang[j] + 6, prof[i][1])), tone, crease)


def foot(x, y, z):
    return 0.82 + 0.18 * smooth(0, 0.5, y)


def lime(b):
    return lambda x, y, z: (0.9 + 0.1 * smooth(0.95, 1.5, y)) * (1 - 0.16 * smooth(2.9, 3.6, y)) * (1 + 0.05 * b.noise("lime", x, y, z, cell=0.8))


def light(p, y0, y1):
    """The panes' own glow, dusky at the sill and bright at the head (README, Panes)."""
    return mix(0.36, 1.2, smooth(y0, y1, p))


SILL, SPRING, CROWN, HALFW = 1.02, 2.04, 2.56, 0.5


def window(b, k):
    """A tall round-headed window, wide as a man's arms, in one bent frame."""
    z = R + 0.03
    glow = lambda x, y, q: light(y, SILL, CROWN)
    if b.lod == 2:
        b.poly([(-0.5, SILL, z + 0.05), (0.5, SILL, z + 0.05), (0.5, SPRING, z + 0.05), (0, CROWN, z + 0.05), (-0.5, SPRING, z + 0.05)], "pane", None, glow, ao=0.1)
        return
    if b.lod == 1:
        w = 0.1
        b.poly([(-HALFW - w, SILL, z + 0.05), (HALFW + w, SILL, z + 0.05), (HALFW + w, SPRING + 0.1, z + 0.05), (0, CROWN + 0.22, z + 0.05), (-HALFW - w, SPRING + 0.1, z + 0.05)], "post",
               lambda p: (p[1], 0.1 + 0.05 * p[0]), 0.95)
        b.poly([(-HALFW, SILL, z + 0.07), (HALFW, SILL, z + 0.07), (HALFW, SPRING, z + 0.07), (0, CROWN, z + 0.07), (-HALFW, SPRING, z + 0.07)], "pane", None, glow, ao=0.1)
        return
    r = b.rng(f"window{k}")
    arch = basket_arch(HALFW, SPRING, CROWN, 5)
    b.poly([(-HALFW, SILL, z), (HALFW, SILL, z)] + [(x, y, z) for x, y in arch[::-1]], "pane", lambda p: (p[0], p[1]), glow, ao=0.12)
    path = [(-HALFW, SILL - 0.03, 0)] + [(x, y, 0) for x, y in arch] + [(HALFW, SILL - 0.03, 0)]
    front = z + 0.13
    # Stout at the foot, stouter over the head.
    fat = lambda t: 0.135 + 0.07 * smooth(0.25, 0.5, t) * smooth(0.75, 0.5, t) + 0.02 * abs(2 * t - 1)
    b.sweep(path, lambda t, i: [(fat(t), z - 0.16), (fat(t) - 0.015, front), (0.0, front), (0.0, z)], "post", (0, 0, 1), False, (False, False), r.uniform(0.95, 1.08), 42, key=f"frame{k}")
    # Muntins: one upright, two that cross it.
    m, d = 0.032, z + 0.05
    g = b.plank(f"m{k}", 1.8)
    b.grid([[(-m, y, z), (-m, y, d), (m, y, d), (m, y, z)] for y in (SILL, CROWN - 0.01)], "post", lambda i, j, p: g(p[1] - SILL, j / 3), 1.0, 30)
    for y in (mix(SILL, SPRING, 0.42), SPRING - 0.06):
        b.poly([(-HALFW, y - m, d - 0.006), (HALFW, y - m, d - 0.006), (HALFW, y + m, d - 0.006), (-HALFW, y + m, d - 0.006)], "post", lambda p: g(p[0] + HALFW, 0.5), 1.0)


@part("bay-drum", "shell", (2 * R, HIGH, R), (420, 110, 28), anchors={"lamp": (0, 2.9, R + 0.25)},
      solids=[solid((0, HIGH / 2, 0.65), (3.5, HIGH / 2, 0.65)), solid((0, HIGH / 2, 1.9), (2.75, HIGH / 2, 0.6)), solid((0, HIGH / 2, 3.0), (1.75, HIGH / 2, 0.55))])
def bay_drum(b):
    n = b.pick(20, 10, 5)
    if b.lod == 0:
        ring(b, [(R + 0.12, 0.0), (R + 0.1, 0.42), (R + 0.06, 0.9)], n, "stone", foot, 60, wobble=0.02, key="foot")
        ring(b, [(R + 0.14, 0.86), (R + 0.155, 0.985), (R - 0.02, 1.03)], n, "post", lambda x, y, z: 1.1 if y > 0.9 else 0.95, 40, wobble=0.012, key="rail",
             uv=lambda i, j, p, g=b.plank("rail", 2.4): (g(0, i / 2)[0] + 0.565 * (j % 4), g(0, i / 2)[1]))
        ring(b, [(R, 1.0), (R, HIGH - 0.15)], n, "plaster", lime(b), 50)
        ring(b, [(R + 0.055, HIGH - 0.25), (R + 0.055, HIGH)], n, "post", 0.88, 40, wobble=0.012, key="plate",
             uv=lambda i, j, p, g=b.plank("plate", 2.4): (g(0, i)[0] + 0.565 * (j % 4), g(0, i)[1]))
    elif b.lod == 1:
        ring(b, [(R + 0.12, 0.0), (R + 0.12, 0.9)], n, "stone", foot)
        ring(b, [(R + 0.14, 0.86), (R + 0.14, 1.03)], n, "post")
        ring(b, [(R + 0.02, 1.0), (R + 0.02, HIGH - 0.2)], n, "plaster", lime(b))
        ring(b, [(R + 0.06, HIGH - 0.25), (R + 0.06, HIGH)], n, "post", 0.88)
    else:
        ring(b, [(R * 1.02 + 0.14, 0.0), (R * 1.02 + 0.14, 0.95)], n, "stone", foot)
        ring(b, [(R * 1.02 + 0.08, 0.95), (R * 1.02 + 0.08, HIGH)], n, "plaster", 0.95)
    for k in WINDOWS:
        # On five flats a window lies on the middle of one.
        with b.at((0, 0, 0), ry=k * STEP, scale=(1, 1, 1 if b.lod < 2 else 1.012)):
            window(b, k)
    if b.lod == 2:
        return
    # Bent posts between the windows, and one at each end where the round leaves the wall.
    for k in range(-3, 3):
        a = (k + 0.5) * STEP
        end = k in (-3, 2)
        with b.at((0, 0, 0), ry=max(-math.pi / 2 + 0.035, min(math.pi / 2 - 0.035, a))):
            g = b.plank(f"post{k}", 2.6)
            w = lambda t: 0.095 + 0.05 * (2 * t - 1) ** 2
            if b.lod == 0:
                bend = 0.05 * (1 if k % 2 else -1) * (0 if end else 1)
                rows = []
                for t in ((0.0, 1.0) if end else (0.0, 0.5, 1.0)):
                    y, x = mix(1.0, HIGH - 0.2, t), bend * (1 - (2 * t - 1) ** 2)
                    rows.append([(x - w(t), y, R - 0.03), (x - w(t) + 0.03, y, R + 0.075), (x + w(t) - 0.03, y, R + 0.075), (x + w(t), y, R - 0.03)])
                b.grid(rows, "post", lambda i, j, p, g=g: g(p[1] - 1, j / 3), 1.0, 48)
            elif not end:
                b.grid([[(-0.11, y, R + 0.05), (0.11, y, R + 0.05)] for y in (1.0, HIGH - 0.2)], "post", lambda i, j, p, g=g: g(p[1] - 1, j), 0.97)
    if b.lod == 0:
        # Two boulders shoulder out of the foot.
        r = b.rng("boulders")
        for a, wide, y0, y1 in ((-0.72, 0.66, 0.04, 0.6), (0.4, 0.62, 0.24, 0.8)):
            with b.at((0, 0, 0), ry=a):
                h = wide / 2
                out = [(-h, y0), (h * 0.8, y0), (h, mix(y0, y1, 0.55)), (h * 0.45, y1), (-h * 0.75, y1)]
                mx, my = 0.0, (y0 + y1) / 2
                pts = [(mix(mx, x, 0.68), mix(my, y, 0.68), R + 0.17 + r.uniform(-0.01, 0.015)) for x, y in out]
                u0, u1, v0 = painted_block(r)
                uv = lambda p: (mix(u0, u1, p[0] / wide + 0.5), v0 + 0.03 + 0.24 * (p[1] - y0) / (y1 - y0))
                verts = pts + [(x, y, R + 0.06) for x, y in out]
                tris, groups = [(0, 1, 2), (0, 2, 3), (0, 3, 4)], [0, 0, 0]
                for i in range(5):
                    j = (i + 1) % 5
                    tris += [(5 + i, 5 + j, j), (5 + i, j, i)]
                    groups += [i + 1, i + 1]
                m = len(b.islands)
                b.add(verts, tris, [uv(v) for v in verts], "stone", r.uniform(1.0, 1.16), 70, groups=groups)
                b.islands[m].tones[5:] *= 0.55
