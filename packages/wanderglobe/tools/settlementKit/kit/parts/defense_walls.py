"""The stone wall of a town, its towers and its gate (group C).

The wall's middle line is z = 0, as the layout draws it; the field lies toward +z and the town
toward -z. The walk is 5.8 m up on the town's side. Everything goes a meter into the ground."""

import math

import numpy as np

from ..lib import basket_arch, lerp_table, mix, part, solid, span
from .props_common import carton, cushion, cut_corners, facets, hewn, plate, proud_stones, shingled, stick, stone_faces

DEEP = -1.0
WALK = 5.8
BAY7 = 7.2
H7 = BAY7 / 2


def foot_shade(x, y, z):
    """Damp and lichen darken the lowest meter."""
    return lerp_table([(0.0, 0.74), (0.9, 0.92), (2.2, 1.0), (5.0, 1.03)], y)


@part("town-wall-bay", "prop", (BAY7, 7.5, 2.2), (420, 110, 20), tile=True, ground=0.0, pose="ground",
      solids=[solid((0, 2.4, 0.03), (H7, 3.4, 1.07)), solid((0, 6.65, 0.77), (H7, 0.85, 0.27))])
def town_wall_bay(b):
    """Seven meters of wall: a battered foot of great stones, three broad merlons with sloping
    caps, and a plank walk that overhangs the town on struts."""
    n = b.pick(3, 1, 1)
    xs = span(-H7, H7, n)
    skin = lambda i, j, p: (p[0] + H7, p[1])
    bulge = lambda x, y: 0.05 * b.noise("bulge", x, y, cell=1.7) * b.joint(x, 1.2) if b.lod == 0 else 0.0
    face = [(0.62, 1.08), (3.1, 1.02), (5.35, 0.98)] if b.lod == 0 else [(DEEP, 1.2), (0.7, 1.12), (5.6, 0.99)] if b.lod == 1 else [(DEEP, 1.18), (6.55, 1.0)]
    b.grid([[(x, y, z + bulge(x, y)) for x in xs] for y, z in face], "stone", skin, foot_shade)
    if b.lod == 0:
        # Great stones at the foot, then single ones wherever the masons had them.
        b.grid([[(x, y, 1.18) for x in (-H7, H7)] for y in (DEEP, 0.05)], "stone", skin, 0.7)
        stone_faces(b, BAY7, [(0.0, 0.66, [-2.75, -1.6, -0.2, 1.05, 2.3])], lambda x, y, h: (x, y, 1.13 - 0.05 * y + h), "foot", 0.1, 0.09, 0.95, 0.1, 0.02, 0.05)
        spots = [(-2.5, 1.05), (-1.9, 1.35), (0.9, 1.65), (1.5, 1.35), (-0.9, 2.55), (2.3, 2.85), (2.7, 2.55), (-2.2, 3.75), (-1.6, 3.45), (0.7, 4.05), (2.3, 4.65), (-0.6, 4.95)]
        proud_stones(b, spots, lambda x, y, h: (x, y, mix(1.08, 0.98, (y - 0.6) / 4.8) + h), lambda x, y: (x + H7, y, 1), "front", 0.05, 0.98)
        # A ledge throws the rain clear of the wall.
        b.grid([[(x, y, z) for x in xs] for y, z in ((5.33, 0.98), (5.42, 1.12), (5.58, 1.13), (5.66, 0.99))], "stone", lambda i, j, p: (p[0] + H7, 0.02 + 0.08 * i), lambda x, y, z: 1.1 if y > 5.5 else 0.86, 40)
    # The parapet, its top between the merlons worn smooth.
    if b.lod < 2:
        b.grid([[(x, y, 0.99) for x in (-H7, H7)] for y in ((5.62, 6.62) if b.lod == 0 else (5.6, 6.62))], "stone", skin, 1.0)
    b.grid([[(-H7, 6.62, 1.0), (H7, 6.62, 1.0)], [(-H7, 6.62, 0.52), (H7, 6.62, 0.52)]], "stone", lambda i, j, p: (p[0] + H7, 0.03 + 0.24 * i), 1.1)
    b.grid([[(H7, y, 0.52), (-H7, y, 0.52)] for y in (WALK, 6.62)], "stone", skin, 0.85)
    for k, x in enumerate((-2.4, 0.0, 2.4)):
        r = b.rng(f"merlon{k}")
        w, h = 1.5 + r.uniform(-0.12, 0.12), 7.3 + r.uniform(-0.05, 0.06)
        if b.lod == 0:
            hewn(b, (x, 6.5, 0.75), (w, h - 6.5, 0.46), "stone", f"m{k}", 0.0, 0.02, 1.0)
            with b.at((x, h - 0.02, 0.76), rx=0.16, rz=r.uniform(-0.03, 0.03)):
                hewn(b, (0, 0, 0), (w + 0.16, 0.2, 0.66), "stone", f"cap{k}", 0.06, 0.02, 1.04)
            # A dark slit to look out by.
            b.poly([(x - 0.07, 6.62, 1.0), (x + 0.07, 6.62, 1.0), (x + 0.07, 7.08, 0.995), (x - 0.07, 7.08, 0.995)], "iron", None, 0.35)
        elif b.lod == 1:
            carton_stone(b, (x, 7.05, 0.76), (1.56, 0.94, 0.54), ("-y",))
        else:
            for f in (1, -1):
                b.poly([(x - 0.8 * f, 6.6, 0.76 + 0.25 * f), (x + 0.8 * f, 6.6, 0.76 + 0.25 * f), (x + 0.8 * f, 7.5, 0.76), (x - 0.8 * f, 7.5, 0.76)], "stone", None, 1.0)
    # The town's side: a plain wall, and the walk on its struts.
    back = [(5.5, -0.8), (3.0, -0.86), (DEEP, -0.95)] if b.lod == 0 else [(5.6, -0.8), (DEEP, -0.95)]
    b.grid([[(x, y, z - bulge(x + 2.4, y)) for x in xs[::-1]] for y, z in back[::-1]], "stone", skin, foot_shade)
    walk = b.plank("walk", BAY7)
    b.grid([[(-H7, WALK, 0.52), (H7, WALK, 0.52)], [(-H7, WALK, -1.1), (H7, WALK, -1.1)]] if b.lod else
           [[(x, WALK - 0.012 * (i % 2), z) for x in (-H7, H7)] for i, z in enumerate((0.52, 0.12, -0.28, -0.68, -1.1))], "board", lambda i, j, p: (p[0] + H7, 0.7 - p[2]), 0.95, 30)
    b.grid([[(H7, y, -1.1), (-H7, y, -1.1)] for y in (5.52, WALK)], "post", lambda i, j, p: walk(p[0] + H7, i), 0.95)
    b.grid([[(-H7, 5.54, -1.1), (H7, 5.54, -1.1)], [(-H7, 5.54, -0.7), (H7, 5.54, -0.7)]], "board", None, 0.5, flip=True)
    if b.lod == 2:
        return
    posts = (-2.4, 0.0, 2.4)
    for k, x in enumerate(posts):
        r = b.rng(f"strut{k}")
        if b.lod == 0:
            stick(b, [(x, 4.55, -0.76), (x + r.uniform(-0.04, 0.04), 5.5, -1.18)], 0.2, 0.22, "post", caps=(True, False), key=f"strut{k}", tone=0.95)
            hewn(b, (x, 4.36, -0.88), (0.42, 0.24, 0.3), "stone", f"corbel{k}", 0.05, 0.015, 1.05, bottom=True)
            stick(b, [(x, 5.42, -1.02), (x + r.uniform(-0.05, 0.05), 6.82 + r.uniform(-0.03, 0.08), -1.06)], 0.16, slot="post", key=f"post{k}")
        else:
            stick(b, [(x, 4.4, -0.8), (x, 5.5, -1.1)], 0.2, slot="post", n=3, caps=(False, False), key=f"strut{k}")
            stick(b, [(x, 5.5, -1.04), (x, 6.85, -1.04)], 0.15, slot="post", n=3, caps=(False, True), key=f"post{k}")
    path = [(-H7, 6.68, -1.05), (0.0, 6.62, -1.05), (H7, 6.68, -1.05)]
    stick(b, path if b.lod == 0 else path[::2], 0.12, 0.13, "board", n=b.pick(4, 3, 3), caps=(False, False), key="rail", tone=1.05)
    if b.lod == 0:
        stick(b, [(-H7, 6.26, -1.05), (H7, 6.26, -1.05)], 0.09, 0.11, "board", caps=(False, False), key="rail2", tone=0.9)
        proud_stones(b, [(-2.3, 1.05), (0.5, 2.25), (2.4, 1.35), (-1.2, 3.45), (1.9, 3.75)],
                     lambda x, y, h: (-x, y, -mix(0.93, 0.82, y / 5.5) - h), lambda x, y: (H7 - x, y, -1), "back", 0.05, 0.98)


def carton_stone(b, at, size, drop):
    x, y, z = (s / 2 for s in size)
    for f, pts in (("+z", [(-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]), ("-z", [(x, -y, -z), (-x, -y, -z), (-x, y, -z), (x, y, -z)]),
                   ("+x", [(x, -y, z), (x, -y, -z), (x, y, -z), (x, y, z)]), ("-x", [(-x, -y, -z), (-x, -y, z), (-x, y, z), (-x, y, -z)]),
                   ("+y", [(-x, y, z), (x, y, z), (x, y, -z), (-x, y, -z)])):
        if f not in drop:
            b.poly([(at[0] + p, at[1] + q, at[2] + s) for p, q, s in pts], "stone", None, 1.06 if f == "+y" else 1.0)


# ---- The tower ------------------------------------------------------------------------------------

GALLERY = 7.65
SIDES = ((0.0, 1), (math.pi / 2, 0), (math.pi, 1), (-math.pi / 2, 0))


@part("town-wall-tower", "prop", (7.0, 11.0, 7.0), (1150, 180, 40), ground=0.0, pose="ground", anchors={"door": (2.62, WALK, 0)},
      solids=[solid((0, 5.0, 0), (2.75, 6.0, 2.75))])
def town_wall_tower(b):
    """A stout stone foot with a timber lookout as broad as a house on it, under one low roof.

    The walls meet it in the middle of its -x and +x sides, where a door opens on the walk."""
    ring = lambda h, c, y: cut_corners(h, h, c, y)
    prof = b.pick([(DEEP, 3.0, 1.0), (0.0, 2.98, 1.0), (1.5, 2.68, 0.85), (4.4, 2.58, 0.8), (GALLERY, 2.55, 0.8)],
                  [(DEEP, 3.0, 1.0), (1.5, 2.68, 0.85), (GALLERY, 2.55, 0.8)], [(DEEP, 2.95, 0.9), (GALLERY, 2.6, 0.8)])
    if b.lod == 2:
        sq = lambda h, y: [(-h, y, h), (h, y, h), (h, y, -h), (-h, y, -h)]
        facets(b, [sq(2.95, DEEP), sq(2.55, GALLERY)], "stone", v0=0)
        facets(b, [sq(2.95, GALLERY), sq(2.95, 9.1)], "board", 0.9)
        b.poly(sq(2.95, GALLERY)[::-1], "board", None, 0.5)
        peak = [(-0.8, 11.2, 0), (0.8, 11.2, 0), (0.8, 11.2, 0), (-0.8, 11.2, 0)]
        facets(b, [sq(3.45, 8.85), peak], "shingle")
        b.poly(sq(3.45, 8.85)[::-1], "board", None, 0.5)
        return
    facets(b, [ring(h, c, y) for y, h, c in prof], "stone", foot_shade, 50, DEEP)
    half = lambda y: lerp_table([(q[0], q[1]) for q in prof], y)
    if b.lod == 0:
        # Quoins up the cut corners, big ones that stand out of the wall by turns.
        for q in range(4):
            with b.at(ry=q * math.pi / 2):
                for k, y in enumerate((0.05, 1.35, 2.7, 4.2, 5.7)):
                    r = b.rng(f"quoin{q}{k}")
                    h = half(y + 0.3)
                    c = lerp_table([(p[0], p[2]) for p in prof], y)
                    yy = y + 0.5 * (q % 2) + r.uniform(-0.1, 0.1)
                    with b.at((h - c / 2, yy, h - c / 2), ry=math.pi / 4 + r.uniform(-0.05, 0.05), rx=0.0):
                        hewn(b, (0, 0, -0.18), (c * 1.42 * r.uniform(0.75, 1.0), 0.62, 0.58), "stone", f"quoin{q}{k}b", 0.07, 0.025, 1.0, bottom=False)
        for q, (turn, door) in enumerate(SIDES):
            spots = [[(-0.9, 1.7), (-0.4, 1.4), (0.8, 2.9), (0.9, 2.3), (-0.8, 4.7), (0.9, 5.9)],
                     [(0.6, 1.5), (-0.9, 3.0), (-0.5, 2.7), (0.5, 4.4)]][0 if door else 1]
            with b.at(ry=turn):
                proud_stones(b, spots, lambda x, y, h: (x, y, half(y) + h), lambda x, y: (x + 1.2, y, 1), f"s{q}", 0.05, 0.98)
    for q, (turn, front) in enumerate(SIDES):
        with b.at(ry=turn):
            z = 2.57
            if front:
                # Two slits, one over the other.
                for y in (3.3, 6.0) if b.lod == 0 else (6.0,):
                    if b.lod == 0:
                        stick(b, [(-0.42, y + 1.02, z + 0.02), (0.42, y + 1.0, z + 0.02)], 0.16, 0.22, "stone", key=f"head{q}{y}", tone=1.1)
                    b.poly([(-0.11, y, z + 0.045), (0.11, y, z + 0.045), (0.11, y + 0.92, z + 0.035), (-0.11, y + 0.92, z + 0.035)], "iron", None, 0.4)
            else:
                arch = basket_arch(0.48, WALK + 1.35, WALK + 1.75, b.pick(6, 2, 2))
                pts = [(-0.48, WALK), (0.48, WALK)] + arch[::-1]
                b.poly([(x, y, z + 0.03) for x, y in pts], "board", lambda p: (p[1] - 5.7, p[0] + 0.5), 0.85)
                if b.lod == 0:
                    path = [(-0.48, WALK, z)] + [(x, y, z) for x, y in arch] + [(0.48, WALK, z)]
                    b.sweep(path, [(0.2, -0.05), (0.18, 0.12), (0.02, 0.12), (0.0, 0.0)], "post", (0, 0, 1), False, (False, False), 1.0, 45, key=f"door{q}")
    # The lookout: a ring of beams on struts, upright boards, and shutters propped on the view.
    J = 2.98
    if b.lod == 0:
        for turn, _ in SIDES:
            with b.at(ry=turn):
                s = f"{turn:.1f}"
                stick(b, [(-J, GALLERY + 0.13, J - 0.12), (J, GALLERY + 0.13, J - 0.12)], 0.3, 0.3, "post", key="ring" + s, tone=0.95)
                stick(b, [(-J - 0.1, 9.0, J - 0.08), (J + 0.1, 9.0, J - 0.08)], 0.26, 0.24, "post", key="top" + s, tone=0.85)
                for x in (-1.75, 0.0, 1.75):
                    stick(b, [(x, GALLERY - 0.85, 2.5), (x, GALLERY + 0.02, J - 0.1)], 0.22, 0.24, "post", caps=(False, False), key=f"strut{s}{x}")
                r = b.rng("boards" + s)
                w = [r.uniform(0.8, 1.25) for _ in range(9)]
                at = [-J + 0.1]
                for q in w:
                    at.append(at[-1] + q * (2 * J - 0.2) / sum(w))
                for k in range(9):
                    a, c = at[k], at[k + 1]
                    zz = J - 0.07 + (0.045 if k % 2 else 0.0)
                    uv = b.plank(f"b{s}{k}", 1.4)
                    t = r.uniform(0.84, 1.14)
                    e = 0.03 if k % 2 else -0.03
                    b.grid([[(a - e, y, zz - 0.05), (a - e + 0.02, y, zz), (c + e - 0.02, y, zz), (c + e, y, zz - 0.05)] if k % 2 else [(a - 0.03, y, zz), (c + 0.03, y, zz)] for y in (GALLERY + 0.2, 8.95)],
                           "board", lambda i, j, p, a=a, c=c: uv(p[1] - 7.7, (p[0] - a + 0.03) / (c - a + 0.06)), t, 40)
                for x in (-1.35, 1.35):
                    opening(b, x, 8.12, 0.78, 0.62, J, f"w{s}{x}")
    else:
        facets(b, [cut_corners(J, J, 0.02, y)[::1] for y in (GALLERY, 9.0)], "board", 0.95, skip=[(0, k) for k in (1, 3, 5, 7)])
        for turn, _ in SIDES:
            with b.at(ry=turn):
                plate(b, [(-J, GALLERY, J + 0.03), (J, GALLERY, J + 0.03), (J, GALLERY + 0.3, J + 0.03), (-J, GALLERY + 0.3, J + 0.03)], "post", f"r{turn:.1f}")
                for x in (-1.35, 1.35):
                    b.poly([(x - 0.4, 8.12, J + 0.05), (x + 0.4, 8.12, J + 0.05), (x + 0.4, 8.75, J + 0.05), (x - 0.4, 8.75, J + 0.05)], "pane", None, lambda px, y, z: 0.5 + 0.7 * (y - 8.12) / 0.63)
    b.poly(cut_corners(J - 0.02, J - 0.02, 0.3, GALLERY)[::-1], "board", lambda p: (p[0] * 0.38 + 1.2, p[2] + 3), 0.5)
    # The roof: hipped to a short ridge, its long shakes easing out over the eaves.
    E, y0, y1 = 3.52, 8.78, 11.1
    ease = lambda s: y0 + (y1 - y0) * (0.72 * s + 0.28 * s * s)

    def roof(s):
        out = cut_corners(E, E, 0.55, ease(s))
        k = 1 - s
        top = 0.75 * s
        ring = [(p[0] * k + math.copysign(top, p[0]), p[1], p[2] * k) for p in out]
        if b.lod == 0 and 0 < s < 1:
            ring = [(x + 0.04 * b.noise("rx", x, y, z), y + 0.05 * b.noise("ry", x, y, z, 1.3), z + 0.04 * b.noise("rz", x, y, z)) for x, y, z in ring]
        return ring

    if b.lod == 0:
        shingled(b, roof, 5, 0.12)
    else:
        facets(b, [roof(0.0), [(x, y + 0.12, z) for x, y, z in roof(0.0)], roof(0.5), roof(1.0)], "shingle", 1.0, 30)
    b.poly(roof(0.0)[::-1], "board", lambda p: (p[0] * 0.33 + 1.2, p[2] + 3.6), 0.45)
    if b.lod == 0:
        stick(b, [(-1.0, 11.16, 0), (0.0, 11.1, 0), (1.0, 11.17, 0)], 0.26, 0.2, "post", key="ridge", tone=0.95)
        for x in (-0.62, 0.62):
            stick(b, [(x, 11.05, 0.22), (x + 0.03, 11.42, -0.04)], 0.09, slot="post", key=f"peg{x}", tone=1.1)


def opening(b, x, y, w, h, z, key, lintel=0.14):
    """A small shuttered light: a pane in a stout frame, proud of the boards at depth z."""
    b.poly([(x - w / 2, y, z + 0.03), (x + w / 2, y, z + 0.03), (x + w / 2, y + h, z + 0.03), (x - w / 2, y + h, z + 0.03)], "pane", None, lambda px, py, pz: 0.45 + 0.7 * (py - y) / h, ao=0.3)
    b.rib([(x - w / 2 - 0.16, y - 0.06), (x + w / 2 + 0.16, y - 0.05)], lintel, z - 0.02, z + 0.13, "post", 0.03, (True, True), 1.05, key=key + "s", wobble=0)
    b.rib([(x - w / 2 - 0.14, y + h + 0.05), (x + w / 2 + 0.14, y + h + 0.07)], lintel + 0.03, z - 0.02, z + 0.15, "post", 0.03, (True, True), 1.0, key=key + "h", wobble=0)
    for s in (-1, 1):
        q = [(x + s * w / 2, y), (x + s * w / 2, y + h)]
        b.rib(q, 0.11, z - 0.02, z + 0.1, "post", 0.03, (False, False), 0.95, key=f"{key}j{s}", wobble=0)
    b.rib([(x, y), (x, y + h)], 0.07, z, z + 0.075, "post", 0.02, (False, False), 0.95, key=key + "m", wobble=0)


# ---- The gate -------------------------------------------------------------------------------------

@part("town-gate", "prop", (9.0, 10.0, 6.0), (1400, 280, 64), ground=0.0, pose="ground", opening=(3.6, 4.2),
      anchors={"lamp": (-2.62, 3.0, 3.42), "lamp2": (2.62, 3.0, 3.42), "door": (0, 0, 0)},
      solids=[solid((-3.15, 4.5, 0), (1.35, 5.5, 2.75)), solid((3.15, 4.5, 0), (1.35, 5.5, 2.75)), solid((0, 7.2, 0), (1.8, 2.9, 2.75)),
              solid((-3.4, 2.0, 2.95), (0.85, 3.0, 0.4)), solid((3.4, 2.0, 2.95), (0.85, 3.0, 0.4))])
def town_gate(b):
    """A broad gatehouse: a basket-arched passage between two buttresses, and over it the warden's
    room, a timbered house of its own whose windows light the road. The field lies toward +z."""
    half, spring, crown = 1.8, 2.75, 4.2
    W, D, T = 4.5, 2.7, 5.35
    n = b.pick(8, 4, 2)
    arch = basket_arch(half, spring, crown, n)
    zf = lambda y: D + 0.16 * max(0.0, 1 - max(y, 0) / 2.4)
    skin = lambda i, j, p: (p[0] + 4.8, p[1])
    ys = b.pick((DEEP, 1.2, spring, T), (DEEP, spring, T), (DEEP, spring, T))
    for f in (1, -1):
        for s in (-1, 1):
            xs = sorted((s * half, s * W))[:: f]
            b.grid([[(x, y, f * zf(y)) for x in xs] for y in ys], "stone", skin, foot_shade)
        line = [(x, y) for x, y in arch][:: f]
        b.grid([[(x, y, f * D) for x, y in line], [(x, T, f * D) for x, _ in line]], "stone", skin, 1.0)
    for s in (-1, 1):
        q = [(s * W, zf(y), y) for y in ys]
        b.grid([[(x, y, z * (1 if s > 0 else -1)), (x, y, -z * (1 if s > 0 else -1))] for x, z, y in q], "stone", lambda i, j, p: (p[2] + 3, p[1]), foot_shade)
    passage(b, arch, half, D)
    if b.lod < 2:
        leaves(b, arch)
    if b.lod == 0:
        voussoirs(b, arch, D)
        for f, count in ((1, 0), (-1, 1)):
            spots = [(-3.0, 3.75), (2.35, 4.35), (-2.45, 4.65), (-1.2, 4.95), (1.35, 4.95)] if f > 0 else \
                    [(-3.4, 1.35), (3.2, 0.75), (3.6, 2.85), (-2.9, 3.45), (2.8, 4.35), (-0.9, 4.95)]
            proud_stones(b, spots, lambda x, y, h, f=f: (f * x, y, f * (zf(y) + h)), lambda x, y, f=f: (f * x + 4.8, y, f), f"wall{f}", 0.05)
        for s in (-1, 1):
            with b.at(ry=s * math.pi / 2):
                proud_stones(b, [(1.9, 0.75), (1.4, 0.45), (-1.8, 1.95), (1.7, 3.75), (0.2, 2.85)], lambda x, y, h: (x, y, W + h), lambda x, y, s=s: (3 - s * x, y, -s), f"side{s}", 0.05)
    # Buttresses hold the arch from the field's side; their caps shed the rain.
    for s in (-1, 1):
        x = s * 3.4
        prof = [(DEEP, 0.85, 3.5), (0.0, 0.84, 3.48), (2.4, 0.72, 3.22), (4.35, 0.68, 3.12)] if b.lod == 0 else [(DEEP, 0.85, 3.5), (4.35, 0.68, 3.12)]
        rows = [[(x - w, y, D - 0.1), (x - w, y, z), (x + w, y, z), (x + w, y, D - 0.1)] for y, w, z in prof]
        us = lambda j, w: (0.0, 0.7, 0.7 + 2 * w, 1.4 + 2 * w)[j]
        b.grid(rows, "stone", lambda i, j, p: (us(j, prof[i][1]), p[1]), lambda px, y, z: foot_shade(px, y, z) * 1.02, 45)
        top = rows[-1]
        if b.lod == 2:
            b.poly([top[1], top[2], (x + 0.68, 5.0, D), (x - 0.68, 5.0, D)], "stone", None, 1.08)
            continue
        # The cap: one slab laid on the slope.
        a, c = np.array([0, 4.32, 3.24]), np.array([0, 5.05, D - 0.08])
        w = 0.8
        cap = [[(x - w, *a[1:]), (x + w, *a[1:])], [(x - w, a[1] + 0.15, a[2] + 0.07), (x + w, a[1] + 0.15, a[2] + 0.07)], [(x - w, c[1] + 0.16, c[2]), (x + w, c[1] + 0.16, c[2])]]
        b.grid(cap, "stone", lambda i, j, p: (0.1 + 1.5 * j, (0.03, 0.08, 0.28)[i]), lambda px, y, z: 1.1, 30)
        for q in (-1, 1):
            e = [(x + q * w, *a[1:]), (x + q * w, a[1] + 0.15, a[2] + 0.07), (x + q * w, c[1] + 0.16, c[2]), (x + q * w, *c[1:])]
            b.poly(e if q < 0 else e[::-1], "stone", lambda p: (p[2], p[1]), 0.9)
        if b.lod == 0:
            proud_stones(b, [(x - 0.2, 0.45), (x + 0.2, 0.75), (x, 1.95), (x + 0.1, 2.85), (x - 0.1, 3.75)],
                         lambda px, y, h: (px, y, lerp_table([(q[0], q[2]) for q in prof], y) + h), lambda px, y, x=x, prof=prof: (0.7 + lerp_table([(q[0], q[1]) for q in prof], y) + px - x, y, 1), f"butt{s}", 0.045)
    wardens_room(b, W, T)
    if b.lod == 0:
        for s in (-1, 1):
            lantern(b, s)
    if b.lod < 2:
        for s in (-1, 1):
            side_door(b, s, W)


# Behind its outer arch the passage is a broader room with a flat ceiling, where the leaves turn.
TURN = (1.45, -1.65)  # from and to (z)
ROOM = (2.2, 4.5)  # half its width, and its height


def passage(b, arch, half, D):
    """The way through: an arch to the field and one to the town, and between them the leaves' room."""
    pts = [(-half, DEEP), *arch, (half, DEEP)]
    run = [0.0]
    for p, q in zip(pts, pts[1:]):
        run.append(run[-1] + math.dist(p, q))

    def sweep(z0, z1):
        # The jambs bulge with the batter of the wall's foot.
        out = lambda y, z: z if y <= 1.2 or abs(z) < D else math.copysign(D, z)
        b.grid([[(x, y, out(y, z)) for x, y in pts] for z in (z0, z1)], "stone", lambda i, j, p: (p[2] + 3, run[j]), 0.82, 60)

    if b.lod == 2:
        sweep(-D, D)
        return
    (front, back), (w, h) = TURN, ROOM
    sweep(-D - 0.16, back)
    sweep(front, D + 0.16)
    # Round each arch the wall ends in the room's own square shape.
    top = len(arch) - 1
    def square(k, x, y):
        if k in (0, top):
            return (math.copysign(w, x), y)
        return (math.copysign(w, x), h) if k in (1, top - 1) else (x, h)
    outer = [(-w, DEEP), *(square(k, x, y) for k, (x, y) in enumerate(arch)), (w, DEEP)]
    for z, f in ((front, -1), (back, 1)):
        b.grid([[(x, y, z) for x, y in pts][::f], [(x, y, z) for x, y in outer][::f]], "stone", lambda i, j, p: (p[0] + 4.8, p[1]), 0.72)
    for s in (-1, 1):
        zs = (back, front)[:: -s]
        b.grid([[(s * w, y, z) for z in zs] for y in (DEEP, h)], "stone", lambda i, j, p: (p[2] + 3, p[1]), foot_shade)
    b.grid([[(x, h, z) for x in (-w, w)] for z in (back, front)], "board", lambda i, j, p: (p[2], p[0]), 0.7)
    if b.lod == 0:
        for k in range(3):
            b.box((0, h - 0.07, back + (k + 0.5) * (front - back) / 3), (2 * w, 0.14, 0.2), "post", 0.85, drop=("+y", "-x", "+x"))


def leaves(b, arch):
    """The gate's two leaves, their heads cut to the outer arch that they close against. They stand
    turned back along the walls of the passage's room, clear of the arches."""
    X, L, z0 = 2.02, 1.98, TURN[0] - 0.03
    xs, ys = zip(*arch)
    head = lambda u: min(ROOM[1] - 0.2, float(np.interp(X - u, xs, ys)) + 0.1)
    for s in (-1, 1):
        face = lambda out, pts, key, tone: plate(b, pts if (s < 0) != out else pts[::-1], "board", key, tone)
        near, far = s * (ROOM[0] - 0.14), s * (ROOM[0] - 0.05)
        m = 5 if b.lod == 0 else 2
        for k in range(m):
            tone = b.rng(f"leaf{s}{k}").uniform(0.86, 1.1)
            u, v = k * L / m, (k + 1) * L / m - (0.012 if b.lod == 0 else 0)
            a, c = z0 - u, z0 - v
            for x, out in ((near, False), (far, True)):
                face(out, [(x, 0.06, a), (x, 0.06, c), (x, head(v), c), (x, head(u), a)], f"leaf{s}{k}", tone)
            if b.lod == 0:
                face(False, [(near, head(u), a), (near, head(v), c), (far, head(v), c), (far, head(u), a)], f"top{s}{k}", tone)
        face(False, [(near, 0.06, z0 - L), (far, 0.06, z0 - L), (far, head(L), z0 - L), (near, head(L), z0 - L)], f"edge{s}", 0.9)
        if b.lod == 0:
            for y in (0.6, 1.6, 2.5):
                q = near - s * 0.012
                pts = [(q, y - 0.07, z0), (q, y - 0.04, z0 - 1.6), (q, y + 0.04, z0 - 1.6), (q, y + 0.07, z0)]
                b.poly(pts if s < 0 else pts[::-1], "iron", None, 1.0)


def voussoirs(b, arch, D):
    """The arch's ring of wedge stones, on the field's side larger and prouder."""
    for f, thick, lift, m in ((1, 0.62, 0.15, 9), (-1, 0.46, 0.08, 7)):
        fine = basket_arch(1.8, 2.75, 4.2, m)
        outer = basket_arch(1.8 + thick, 2.6, 4.2 + thick, m)
        cells = []
        for k in range(m):
            grow = 0.12 if k == m // 2 and f > 0 else 0.0
            a, c, d, e = fine[k], fine[k + 1], outer[k + 1], outer[k]
            cells.append([a, c, (d[0], d[1] + grow), (e[0], e[1] + grow)][::1])
        cells = [[p for p in cell][::-1] for cell in cells]
        b.stones(cells, lambda x, y, h, f=f: (f * x, y, f * (D + h)), height=lift, inset=0.045, joint=-0.03, key=f"arch{f}", whole=True, tone=1.06)


def side_door(b, s, W):
    """A door in the gatehouse's flank onto the wall's walk."""
    with b.at(ry=s * math.pi / 2):
        z = W + 0.02
        arch = basket_arch(0.46, WALK + 1.1, WALK + 1.42, b.pick(4, 2, 2))
        b.poly([(-0.46, WALK, z + 0.03), (0.46, WALK, z + 0.03)] + [(x, y, z + 0.03) for x, y in arch[::-1]], "board", lambda p: (p[1] - 5.7, p[0] + 0.5), 0.8)
        if b.lod == 0:
            path = [(-0.46, WALK, z)] + [(x, y, z) for x, y in arch] + [(0.46, WALK, z)]
            b.sweep(path, [(0.2, -0.05), (0.18, 0.13), (0.02, 0.13), (0.0, 0.0)], "post", (0, 0, 1), False, (False, False), 1.0, 45, key=f"door{s}")


def wardens_room(b, W, T):
    """The upper story, jettied over both faces, and its long roof."""
    J, top = 3.02, 7.35
    lime = lambda x, y, z: (0.86 + 0.14 * min(1, max(0, (y - T) / 0.7))) * (1 - 0.14 * min(1, max(0, (y - 6.8) / 0.5)))
    if b.lod == 2:
        ring = [(-W, J), (W, J), (W, -J), (-W, -J)]
        facets(b, [[(x, y, z) for x, z in ring] for y in (T, top)], "plaster", 0.95)
        b.poly([(x, T, z) for x, z in ring[::-1]], "post", None, 0.5)
        for f in (1, -1):
            for x in (-1.9, 0.0, 1.9):
                plate_pane(b, x * f, 6.0, 0.95, 0.85, f * (J + 0.03), f)
    else:
        for f in (1, -1):
            with b.at(ry=0 if f > 0 else math.pi):
                front_wall(b, W, T, top, J, lime, f)
        for s in (-1, 1):
            with b.at(ry=s * math.pi / 2):
                b.grid([[(-J, T, W), (J, T, W)], [(-J, top, W), (J, top, W)]], "plaster", lambda i, j, p: (p[0] + 3.1, p[1] - T), lime)
                if b.lod == 0:
                    b.rib([(-J, T + 0.14), (J, T + 0.14)], 0.28, W - 0.02, W + 0.07, "post", key=f"ssill{s}", wobble=0, lower=True)
                    b.rib([(-J, top - 0.12), (J, top - 0.12)], 0.24, W - 0.02, W + 0.07, "post", key=f"splate{s}", wobble=0)
                    for x in (-J + 0.14, -1.0, 1.0, J - 0.14):
                        b.rib([(x, T + 0.25), (x, top - 0.2)], 0.26, W - 0.02, W + 0.055, "post", key=f"spost{s}{x}", wobble=0)
        b.poly([(-W, T, -J), (W, T, -J), (W, T, J), (-W, T, J)], "board", lambda p: (p[0] * 0.26 + 1.2, p[2] + 3), 0.5)
    # The roof: long shakes over a ridge that has settled between its gables.
    X, E, y0, ridge = 4.98, 3.72, 6.98, 10.05
    nx = b.pick(4, 2, 1)
    sag = lambda x: -0.26 * (1 - (x / X) ** 2) if b.lod < 2 else 0.0
    ease = lambda s: 0.76 * s + 0.24 * s * s
    for f in (1, -1):
        def row(s, h):
            out = []
            for k in range(nx + 1):
                x = f * mix(-X, X, k / nx)
                wob = 0.04 * b.noise(f"roof{f}", x, s * 3, cell=1.1) if b.lod == 0 and 0 < s < 1 else 0.0
                out.append((x, mix(y0, ridge, ease(s)) + sag(x) * (0.25 + 0.75 * s) + h + wob, f * E * (1 - s)))
            return out

        m = b.pick(6, 1, 1)
        rows, vs = [row(0, 0.0)], [0.0]
        for k in range(m):
            rows += [row(k / m, 0.13), row((k + 1) / m, 0.03 if k < m - 1 else 0.1)]
            vs += [0.05 + 0.8 * k, 0.05 + 0.8 * (k + 1)]
        if b.lod == 1:
            rows, vs = [row(0, 0.0), row(0, 0.13), row(0.45, 0.06), row(1, 0.1)], [0, 0.05, 2.2, 4.8]
        b.grid(rows, "shingle", lambda i, j, p: (p[0] + 5, vs[i]), 1.0, 35)
        # Its underside, dark, from the eave to the wall.
        b.grid([row(0, 0.0), row(0.3, -0.02)], "board", lambda i, j, p: (p[0] * 0.23 + 1.2, 0.02 + 0.9 * i), 0.5, 35, flip=True)
        for s in (-1, 1):
            if b.lod == 2:
                break
            end = [(s * (X - 0.02), mix(y0, ridge, ease(q)) + 0.02 + 0.03 * math.sin(3 * math.pi * q), f * E * (1 - q)) for q in ((0, 0.33, 0.66, 1) if b.lod == 0 else (0, 1))]
            if b.lod == 0:
                stick(b, end, 0.12, 0.34, "board", caps=(True, True), key=f"barge{f}{s}", tone=1.05)
            else:
                q = [[(p[0], p[1] - 0.15, p[2]) for p in end], [(p[0], p[1] + 0.16, p[2]) for p in end]]
                b.grid(q, "board", None, 1.05, flip=(f * s > 0))
    for s in (-1, 1):
        x = s * (W - 0.02 if b.lod else W)
        tri = [(x, top - 0.05, J), (x, top - 0.05, -J), (x, 9.85, 0.0)]
        yy = lambda p: (p[1] - 7.3, p[2] + 3.1)
        b.poly(tri if s > 0 else [tri[1], tri[0], tri[2]], "board", yy, 0.9)
        if b.lod == 0:
            with b.at(ry=s * math.pi / 2):
                opening(b, 0.0, 7.75, 0.7, 0.75, W, f"loft{s}")
                for x in (-1.75, -1.15, 1.15, 1.75):
                    h = 9.85 - 2.55 * abs(x) / J - 0.12
                    b.rib([(x, top), (x, h)], 0.2, W - 0.02, W + 0.05, "board", 0.02, (False, False), 1.12, key=f"batten{s}{x}", wobble=0)
    if b.lod == 0:
        stick(b, [(x, ridge + sag(x) + 0.12, 0) for x in span(-X - 0.08, X + 0.08, 4)], 0.3, 0.2, "post", key="ridge", tone=0.95)
    elif b.lod == 1:
        stick(b, [(x, ridge + sag(x) + 0.12, 0) for x in (-X, 0, X)], 0.3, 0.2, "post", n=3, caps=(False, False), key="ridge")


def plate_pane(b, x, y, w, h, z, f):
    pts = [(x - f * w / 2, y, z), (x + f * w / 2, y, z), (x + f * w / 2, y + h, z), (x - f * w / 2, y + h, z)]
    b.poly(pts, "pane", None, lambda px, py, pz: 0.45 + 0.7 * (py - y) / h)


def front_wall(b, W, T, top, J, lime, f):
    """A long wall of the warden's room, in its own frame with +z out of the house."""
    b.grid([[(x, y, J) for x in (-W, W)] for y in (T, top)], "plaster", lambda i, j, p: (p[0] + 4.8, p[1] - T), lime)
    if b.lod == 1:
        for y0, y1 in ((T, T + 0.3), (top - 0.25, top)):
            plate(b, [(-W, y0, J + 0.06), (W, y0, J + 0.06), (W, y1, J + 0.06), (-W, y1, J + 0.06)], "post", f"t{f}{y0}", 0.9)
        for x in (-W + 0.14, -1.0, 1.0, W - 0.14):
            plate(b, [(x - 0.13, T, J + 0.05), (x + 0.13, T, J + 0.05), (x + 0.13, top, J + 0.05), (x - 0.13, top, J + 0.05)], "post", f"p{f}{x}", 0.95)
        for x in (-2.0, 0.0, 2.0):
            plate_pane(b, x, 6.02, 0.95, 0.85, J + 0.07, 1)
        return
    # The jetty: joist ends under a deep sill beam.
    stick(b, [(-W - 0.05, T + 0.12, J - 0.04), (0.0, T + 0.07, J - 0.02), (W + 0.05, T + 0.13, J - 0.04)], 0.3, 0.34, "post", key=f"sill{f}", tone=0.95)
    for k, x in enumerate((-2.35, -1.2, 0.0, 1.2, 2.35)):
        stick(b, [(x, T - 0.16, 2.55), (x, T - 0.14, 2.98)], 0.25, 0.25, "post", caps=(False, True), key=f"joist{f}{k}", tone=1.0)
    b.rib([(-W, top - 0.13), (0.0, top - 0.17), (W, top - 0.13)], 0.26, J - 0.02, J + 0.07, "post", upper=False, key=f"plate{f}", tone=0.88, wobble=0)
    for x in (-W + 0.15, -1.02, 1.02, W - 0.15):
        lean = 0.03 if x == 1.02 else -0.02 if x == -1.02 else 0
        b.rib([(x, T + 0.2), (x + lean, top - 0.2)], 0.28, J - 0.02, J + 0.065, "post", key=f"post{f}{x}", wobble=0)
    for s in (-1, 1):
        # The kit's own figure, a pair of long bent blades, frames the outer panels.
        pts = [(s * (3.05 + 1.12 * t ** 2.1), T + 0.24 + 1.62 * t) for t in (0, 0.35, 0.7, 1.0)]
        b.rib(pts if s < 0 else pts[::-1], lambda t: 0.19, J - 0.02, J + 0.05, "post", key=f"blade{f}{s}", fix=lambda x, y: 1.0, wobble=0.01)
    for k, x in enumerate((-2.05, 0.0, 2.05)):
        opening(b, x, 6.02, 0.98, 0.86, J, f"win{f}{k}", 0.16)


def lantern(b, s):
    """A lantern on an iron arm beside the arch."""
    x, y, z = s * 2.62, 3.0, 3.42
    stick(b, [(x + 0.1 * s, y + 0.42, 2.6), (x, y + 0.42, z + 0.06)], 0.06, 0.08, "iron", key=f"arm{s}", caps=(False, True))
    stick(b, [(x + 0.08 * s, y + 0.05, 2.62), (x, y + 0.38, z - 0.24)], 0.05, 0.06, "iron", key=f"brace{s}", caps=(False, False))
    with b.at((x, y, z), ry=0.2 * s):
        q = lambda w, h: [(-w, h, w), (w, h, w), (w, h, -w), (-w, h, -w)]
        b.grid([q(0.1, -0.2), q(0.13, 0.14)], "pane", None, lambda px, py, pz: 1.2, 30, True, ao=0.1)
        b.grid([q(0.13, -0.26), q(0.13, -0.18)], "post", None, 0.9, 30, True)
        b.poly(q(0.13, -0.18), "post")
        b.grid([q(0.19, 0.12), q(0.19, 0.17)], "iron", None, 1.0, 30, True)
        b.poly(q(0.19, 0.17), "iron", None, 1.1, 30, center=(0, 0.36, 0))


@part("town-wall-ruin", "prop", (3.6, 6.4, 3.4), (420, 110, 24), ground=0.0, pose="ground",
      solids=[solid((1.2, 1.9, 0), (0.6, 2.9, 1.05)), solid((0.1, 0.9, 0), (0.5, 1.9, 1.05)), solid((-1.0, -0.1, 0), (0.6, 0.9, 1.1))])
def town_wall_ruin(b):
    """Where a wall was breached: its broken end steps down from the curtain at +x, course by
    course, to a spill of stones. Front and back are alike, so it serves either side of a gap."""
    # Columns of masonry, each the height the shot left it: x, width, height.
    cols = [(1.4, 0.82, 6.0), (0.72, 0.62, 4.5), (0.12, 0.66, 3.4), (-0.5, 0.66, 1.9), (-1.12, 0.66, 0.85)]
    if b.lod == 2:
        cols = [(1.1, 1.4, 5.2), (-0.5, 1.9, 1.7)]
    for k, (x, w, h) in enumerate(cols):
        r = b.rng(f"col{k}")
        if b.lod:
            carton_stone(b, (x, (h + DEEP) / 2, 0.0), (w + 0.06, h - DEEP, 2.1 - 0.05 * k), ("-y", "+x"))
            continue
        d = 1.05 + r.uniform(-0.05, 0.03)
        top = [h + r.uniform(-0.22, 0.22) for _ in range(4)]
        a, c = x - w / 2 - 0.02, x + w / 2 + 0.02
        P = [(a, d), (c, d), (c, -d), (a, -d)]
        uv = lambda i, j, p: (p[0] - p[2] + 4, p[1] + 1)
        for i in (0, 1, 2, 3) if k == 0 else (0, 2, 3):
            (x0, z0), (x1, z1) = P[i], P[(i + 1) % 4]
            b.grid([[(x0, DEEP, z0 * 1.1), (x1, DEEP, z1 * 1.1)], [(x0, top[i], z0 * 0.94), (x1, top[(i + 1) % 4], z1 * 0.94)]], "stone", uv, foot_shade, 25)
        # The core laid bare: paler, rough on top.
        mid = (x + r.uniform(-0.1, 0.1), h + r.uniform(0.1, 0.3), r.uniform(-0.3, 0.3))
        q = [(P[i][0], top[i], P[i][1] * 0.94) for i in range(4)]
        for i in range(4):
            b.poly([q[i], q[(i + 1) % 4], mid], "stone", None, r.uniform(1.05, 1.2), 10)
    for k in range(b.pick(15, 6, 2)):
        r = b.rng(f"spill{k}")
        s = r.uniform(0.32, 0.72) * b.pick(1, 1.3, 1.8)
        x = r.uniform(-1.75, 0.7) if k % 5 else r.uniform(0.6, 1.7)
        z = r.uniform(-1.0, 1.0) if k % 3 == 0 else r.choice((-1, 1)) * r.uniform(1.05, 1.6)
        with b.at((x, s * 0.12, z), rx=r.uniform(-0.35, 0.35), ry=r.uniform(0, 3), rz=r.uniform(-0.35, 0.35)):
            if b.lod:
                carton_stone(b, (0, 0.2 * s, 0), (s * 1.2, s * 0.7, s), ("-y",))
            else:
                hewn(b, (0, 0, 0), (s * 1.25, s * 0.75, s), "stone", f"sp{k}", 0.08, 0.05, r.uniform(0.92, 1.12))
