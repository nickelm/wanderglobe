"""What stands on a square: the well, a stall, a cart, a notice board, a bench, a trough (group C)."""

import math

import numpy as np

from ..lib import mix, part, solid, span
from .props_common import carton, circle, lump, plate, sack, saddle, stick, staves, wheel


@part("well-roofed", "prop", (2.6, 3.0, 2.3), (380, 90, 20), ground=0.0, pose="ground", anchors={"lamp": (1.02, 1.75, 0.2)},
      solids=[solid((0, 0.45, 0), (1.0, 0.45, 0.8)), solid((0, 0.45, 0), (0.75, 0.45, 1.0)), solid((-1.0, 1.1, 0), (0.13, 1.1, 0.13)), solid((1.0, 1.1, 0), (0.13, 1.1, 0.13))])
def well_roofed(b):
    """A round curb of two courses under a small, heavy thatch on two bent posts."""
    n = b.pick(9, 6, 4)
    r = b.rng("curb")
    if b.lod == 2:
        b.grid([circle(1.0, -0.1, 4, math.pi / 4), circle(1.0, 0.9, 4, math.pi / 4)], "stone", None, 1.0, 40, True)
        b.poly(circle(1.0, 0.9, 4, math.pi / 4), "stone", None, 0.6)
    elif b.lod == 1:
        b.grid([circle(1.0, -0.1, n), circle(0.97, 0.9, n)], "stone", lambda i, j, p: (j * 0.8, i * 0.9), 1.0, 60, True)
        b.grid([circle(0.97, 0.9, n), circle(0.66, 0.88, n)], "stone", lambda i, j, p: (j * 0.8, i * 0.3), 1.1, 60, True)
        b.poly(circle(0.66, 0.88, n), "iron", None, 0.5)
    else:
        y = 0.0
        for k, h in enumerate((0.38, 0.34)):
            t = r.uniform(0.9, 1.05)
            fat = [r.uniform(-0.03, 0.035) for _ in range(n)]
            ring = lambda rad, yy, f=1.0: [(p[0] * (1 + f * w), p[1], p[2] * (1 + f * w)) for p, w in zip(circle(rad, yy, n), fat)]
            rows = [ring(0.93, y - (0.12 if k == 0 else 0), 0), ring(1.0, y + 0.05), ring(0.98, y + h - 0.05), ring(0.93, y + h, 0)]
            b.grid(rows, "stone", lambda i, j, p, k=k: (j * 0.62 + 0.3 * k, 0.3 * k + (0.02, 0.05, 0.24, 0.28)[i]), lambda x, yy, z, t=t, y=y, h=h: t * (0.74 if yy > y + h - 0.02 or yy < y + 0.02 else 1.0), 50, True)
            y += h
        # The rim: broad slabs, polished by rope and elbows.
        lip = [r.uniform(-0.025, 0.03) for _ in range(n)]
        ring = lambda rad, yy: [(p[0] * (1 + w), yy + w * 0.4, p[2] * (1 + w)) for p, w in zip(circle(rad, yy, n), lip)]
        b.grid([circle(0.92, y, n), ring(1.06, y + 0.03), ring(1.05, y + 0.14), ring(0.98, y + 0.19), ring(0.67, y + 0.17)], "stone",
               lambda i, j, p: (j * 0.62, 0.62 + (0.02, 0.05, 0.12, 0.15, 0.28)[i]), lambda x, yy, z: 1.12 if yy > y + 0.12 else 0.92, 50, True)
        b.grid([ring(0.67, y + 0.17), ring(0.64, y - 0.2)], "stone", lambda i, j, p: (j * 0.4, 1.2 - 0.3 * i), 0.55, 50, True)
        b.poly(circle(0.66, y - 0.18, n), "iron", None, 0.55)
    # Posts, each with its own bend, and the plates they carry.
    top = 2.12
    for s in (-1, 1):
        x = s * 1.02
        bend = 0.05 * s if s > 0 else 0.03
        path = [(x + 0.03 * s, 0.0, 0.02), (x + bend, 1.15, -0.02 * s), (x - 0.03 * s, top, 0)]
        if b.lod == 0:
            stick(b, path, 0.2, 0.2, "post", 6, 0.88, (False, False), 1.0, 40, f"post{s}", turn=math.pi / 6)
            for q in (-1, 1):
                stick(b, [(x, 1.62, q * 0.06), (x - 0.02 * s, top + 0.02, q * 0.52)], 0.09, 0.12, "post", caps=(False, False), key=f"knee{s}{q}")
            stick(b, [(x - 0.03 * s, top + 0.06, 0.86), (x - 0.03 * s, top + 0.06, -0.86)], 0.15, 0.16, "post", key=f"plate{s}", tone=0.95)
        elif b.lod == 1:
            stick(b, [path[0], path[2]], 0.2, slot="post", n=4, caps=(False, False), key=f"post{s}")
        else:
            b.poly([(x - 0.1, 0.8, 0.0), (x + 0.1, 0.8, 0.0), (x + 0.1, top, 0.0), (x - 0.1, top, 0.0)], "post", None, 0.9)
    old = lambda x, y, z: 0.92 + 0.16 * min(1, max(0, (y - 2.0) / 0.9))
    if b.lod == 2:
        zs = [(1.1, 2.02), (0.0, 2.94), (-1.1, 2.02)]
        b.grid([[(x, y, z) for x in (-1.3, 1.3)] for z, y in zs], "thatch", lambda i, j, p: (p[0] + 1.3, 1.4 * (i % 2)), 1.0, 40)
        for s in (-1, 1):
            pts = [(s * 1.3, y, z) for z, y in zs]
            b.poly(pts if s < 0 else pts[::-1], "thatch", lambda p: (p[2] + 1.2, 0.2), 0.7)
        return
    saddle(b, -1.3, 1.3, 1.1, 0.74, 0.26, "thatch", 2.02, b.pick(4, 2, 1), 0.07, 0.3, old, True, b.lod == 0, 0.05, key="roof")
    if b.lod:
        stick(b, [(-1.0, 1.5, 0), (1.0, 1.5, 0)], 0.16, slot="post", n=4, caps=(False, False), key="drum")
        b.grid([circle(0.13, 1.0, 4), circle(0.16, 1.25, 4)], "board", None, 0.9, 40, True)
        return
    # The windlass, its crank and the bucket.
    stick(b, [(-1.0, 1.5, 0), (1.22, 1.5, 0)], 0.13, slot="post", n=6, caps=(False, True), key="axle", tone=1.05)
    stick(b, [(-0.36, 1.5, 0), (0.3, 1.5, 0)], 0.21, slot="canvas", n=6, caps=(True, True), key="rope", tone=0.85)
    stick(b, [(1.2, 1.53, 0), (1.2, 1.2, 0.02)], 0.06, slot="iron", caps=(False, False), key="crank", tone=1.0)
    stick(b, [(1.17, 1.21, 0.02), (1.38, 1.21, 0.02)], 0.065, slot="board", key="grip", tone=1.1)
    stick(b, [(0.12, 1.42, 0.08), (0.12, 1.2, 0.08)], 0.045, slot="canvas", n=3, caps=(False, False), key="line", tone=0.85)
    with b.at((0.12, 0.9, 0.08), rz=0.08):
        staves(b, [circle(0.13, 0, 7), circle(0.17, 0.26, 7)], "board", "bucket", 0.12)
        b.grid([circle(0.176, 0.17, 7), circle(0.186, 0.23, 7)], "iron", None, 1.0, 70, True)
        b.poly(circle(0.16, 0.22, 7), "iron", None, 0.6)
        b.grid([circle(0.17, 0.26, 7), circle(0.158, 0.21, 7)], "board", None, 0.7, 70, True)
        stick(b, [(-0.16, 0.24, 0), (0.0, 0.36, 0), (0.16, 0.24, 0)], 0.045, slot="iron", n=3, caps=(False, False), key="bail", up=(0, 0, 1))


@part("market-stall", "prop", (3.0, 2.8, 2.2), (320, 80, 14), ground=0.0, pose="ground", anchors={"lamp": (-1.2, 1.95, 0.75)},
      solids=[solid((0, 0.45, 0.45), (1.4, 0.45, 0.42)), solid((-1.32, 1.2, -0.8), (0.09, 1.2, 0.09)), solid((1.32, 1.2, -0.8), (0.09, 1.2, 0.09))])
def market_stall(b):
    """A striped cloth sags between four poles over a counter of planks. Customers stand at +z."""
    # The cloth's line from the back rail over the front one to its loose edge: (z, y).
    line = [(-1.02, 2.72), (0.0, 2.38), (0.92, 2.2), (1.1, 1.9)]
    stripes = 6
    if b.lod < 2:
        for k in range(stripes):
            xa, xc = mix(-1.5, 1.5, k / stripes), mix(-1.5, 1.5, (k + 1) / stripes)
            r = b.rng(f"s{k}")
            nc = b.pick(2, 1, 1)
            pts = line if b.lod == 0 else [line[0], line[2], line[3]]
            rows = []
            for i, (z, y) in list(enumerate(pts))[::-1]:
                row = []
                for j in range(nc + 1):
                    x = mix(xa, xc, j / nc)
                    e = x / 1.5
                    # Heavy between the poles, and its loose edge is cut in tongues.
                    dy = -0.13 * (1 - e * e) * (1 if i in (1,) else 0.35) if b.lod == 0 else -0.05
                    if b.lod == 0 and i == 3:
                        dy += -0.1 if j == 1 else 0.05
                    row.append((x, y + dy, z + (0.02 if i == 3 and j == 1 else 0)))
                rows.append(row)
            slot = "canvas" if k % 2 else "cloth"
            t = r.uniform(0.94, 1.06)
            # Both sides, 5 cm apart; the hems close them along the front and the flanks.
            P = np.asarray(rows)
            under = P[[0, 1, -1]] if b.lod == 0 else P
            under = under + np.array([[[0, -0.03, -0.045]], [[0, -0.05, -0.02]], [[0, -0.01, 0.0]]])
            b.grid(P, slot, None, t, 60)
            b.grid(under, "canvas", None, 0.75 if k % 2 else 0.68, 60, flip=True)
            b.grid([under[0], P[0]], slot, None, t * 0.9)
            for f, j, on in ((True, 0, k == 0), (False, -1, k == stripes - 1)):
                if on:
                    q = P[[0, 1, -1], j]
                    b.grid([under[:, j], q], slot, None, t * 0.9, flip=f)
    else:
        for f in (False, True):
            q = -0.05 if f else 0
            b.grid([[(x, y + q, z) for x in (-1.5, 1.5)] for z, y in ((1.12, 1.86), (-1.02, 2.72))], "canvas", None, 1.0, flip=f)
    poles = [(-1.36, 0.82, 2.16), (1.36, 0.8, 2.16), (-1.34, -0.86, 2.62), (1.34, -0.86, 2.62)]
    for k, (x, z, h) in enumerate(poles):
        r = b.rng(f"pole{k}")
        if b.lod == 2:
            plate(b, [(x - 0.06, 0, z), (x + 0.06, 0, z), (x + 0.06, h - 0.1, z), (x - 0.06, h - 0.1, z)], "post")
            continue
        stick(b, [(x + r.uniform(-0.04, 0.04), -0.05, z + r.uniform(-0.05, 0.05)), (x, h, z)], 0.1, slot="post", n=b.pick(4, 3, 3), caps=(False, False), key=f"pole{k}")
    if b.lod == 0:
        stick(b, [(-1.5, 2.12, 0.86), (0.0, 2.06, 0.86), (1.52, 2.13, 0.86)], 0.08, slot="post", n=4, key="rail0")
        stick(b, [(-1.46, 2.62, -0.9), (1.46, 2.6, -0.9)], 0.08, slot="post", n=4, key="rail1")
    # The counter.
    if b.lod == 2:
        for z, f in ((0.87, 1), (0.03, -1)):
            plate(b, [(-1.4 * f, -0.05, z), (1.4 * f, -0.05, z), (1.4 * f, 0.9, z), (-1.4 * f, 0.9, z)], "board", f"c{f}", 0.9)
        plate(b, [(-1.4, 0.9, 0.87), (1.4, 0.9, 0.87), (1.4, 0.9, 0.03), (-1.4, 0.9, 0.03)], "board", "ctop", 1.05)
        return
    if b.lod == 1:
        carton(b, (0, 0.45, 0.45), (2.8, 0.9, 0.84), "board", 0.95, ("-y",))
        for x, slot in ((-0.95, "leaf"), (-0.05, "thatch"), (0.8, "cloth")):
            lump(b, (x, 0.88, 0.45), (0.66, 0.26, 0.5), slot, slot, 5, 1)
        return
    for k, z in enumerate((0.72, 0.44, 0.16)):
        r = b.rng(f"plank{k}")
        stick(b, [(-1.45 + r.uniform(-0.05, 0.06), 0.87, z), (1.45 + r.uniform(-0.05, 0.06), 0.87 + r.uniform(-0.01, 0.01), z)], 0.27, 0.07, "board", tone=(1.08, 0.95, 1.02)[k], key=f"plank{k}")
    for k, y in enumerate((0.18, 0.44, 0.69)):
        t = b.rng(f"front{k}").uniform(-0.02, 0.02)
        stick(b, [(-1.36, y + t, 0.74), (1.36, y - t, 0.74)], 0.05, 0.235, "board", caps=(False, False), tone=(0.82, 0.95, 0.88)[k], key=f"front{k}")
    for s in (-1, 1):
        stick(b, [(s * 1.3, 0, 0.14), (s * 1.3, 0.85, 0.14)], 0.12, slot="post", caps=(False, False), key=f"leg{s}")
    # Goods: greens, bread and fruit, each in what it came in.
    y = 0.905
    with b.at((-0.92, y, 0.44), ry=0.12):
        crate(b, 0.78, 0.2, 0.52, "crate")
        for k, (x, z) in enumerate(((-0.21, 0.12), (0.18, 0.12), (-0.16, -0.13), (0.2, -0.12))):
            lump(b, (x, 0.07, z), (0.36, 0.27, 0.3), "leaf", f"green{k}", 5, 2, 1.0 + 0.1 * (k % 2))
    for k, (x, z, q) in enumerate(((-0.18, 0.58, 0.2), (0.12, 0.36, -0.2))):
        with b.at((x, y, z), ry=q):
            lump(b, (0, 0, 0), (0.38, 0.17, 0.25), "thatch", f"loaf{k}", 6, 2, 1.0, 0.45, 0.03)
    with b.at((0.78, y, 0.45)):
        staves(b, [circle(0.24, 0, 8), circle(0.33, 0.2, 8)], "ridge", "basket", 0.05)
        b.grid([circle(0.33, 0.2, 8), circle(0.29, 0.17, 8)], "ridge", None, 1.1, 60, True)
        for k in range(6):
            a = k * 2 * math.pi / 5
            c = (0.17 * math.cos(a), 0.08, 0.17 * math.sin(a)) if k < 5 else (0.0, 0.13, 0.0)
            lump(b, c, (0.24, 0.21, 0.24), "cloth", f"fruit{k}", 5, 1, 1.1)


def crate(b, w, h, d, key, tone=1.0, lid=False):
    """An open box of thick boards, on the origin."""
    t = 0.05
    for s in (1, -1):
        stick(b, [(-w / 2, h / 2, s * (d / 2 - t / 2)), (w / 2, h / 2, s * (d / 2 - t / 2))], t, h, "board", tone=tone * (1.0 + 0.05 * s), key=f"{key}l{s}")
        stick(b, [(s * (w / 2 - t / 2), h / 2, d / 2 - t), (s * (w / 2 - t / 2), h / 2, -d / 2 + t)], t, h * 0.96, "board", caps=(False, False), tone=tone * (0.92 + 0.05 * s), key=f"{key}s{s}")


@part("handcart", "prop", (2.6, 1.3, 1.3), (360, 90, 16), ground=0.0, pose="ground",
      solids=[solid((-0.3, 0.6, 0), (0.95, 0.6, 0.55)), solid((0.95, 0.6, 0), (0.35, 0.25, 0.36))])
def handcart(b):
    """Two big wheels, flared sides and two shafts that rest on a prop; it carries sacks to market.

    The shafts point toward +x.
    """
    R = 0.5
    for s in (-1, 1):
        with b.at((-0.38, R, s * 0.58), rx=-0.05 * s, rz=0.3 * s):
            wheel(b, R, b.pick(0.09, 0.09, 0.1), b.pick(9, 6, 5), b.pick(5, 2, 0), f"wheel{s}")
    if b.lod == 2:
        carton(b, (-0.33, 0.95, 0), (1.86, 0.62, 1.0), "board", 0.95, ("-y",))
        plate(b, [(0.5, 0.72, 0.36), (1.32, 0.8, 0.34), (1.32, 0.8, -0.34), (0.5, 0.72, -0.36)], "post")
        return
    if b.lod == 0:
        stick(b, [(-0.38, R, 0.6), (-0.38, R, -0.6)], 0.1, slot="post", caps=(False, False), key="axle", tone=0.8)
    # Shafts under the tray, out to the grips.
    for s in (-1, 1):
        path = [(-1.2, 0.6, s * 0.36), (0.5, 0.64, s * 0.34), (1.32, 0.74, s * 0.33)]
        stick(b, path if b.lod == 0 else [path[0], path[2]], 0.08, 0.09, "post", taper=0.85, n=b.pick(4, 3, 3), caps=(b.lod == 0, True), key=f"shaft{s}")
    if b.lod == 0:
        stick(b, [(0.93, 0.7, 0.3), (0.93, 0.7, -0.3)], 0.07, slot="post", caps=(False, False), key="bar")
        for s in (-1, 1):
            stick(b, [(0.72, 0.0, s * 0.3), (0.62, 0.66, s * 0.33)], 0.075, slot="post", caps=(False, False), key=f"leg{s}", tone=0.92)
    # The tray: a floor and four flared sides, each of one wide board and a rail.
    y0, y1 = 0.69, 1.06
    lo, hi = (-1.14, 0.46, 0.38), (-1.26, 0.6, 0.52)
    uvf = b.plank("floor", 1.7)
    b.poly([(lo[0], y0, lo[2]), (lo[1], y0, lo[2]), (lo[1], y0, -lo[2]), (lo[0], y0, -lo[2])], "board", lambda p: (p[0] + 1.3, p[2] + 0.4), 0.7)
    b.poly([(lo[0], y0 - 0.02, -lo[2]), (lo[1], y0 - 0.02, -lo[2]), (lo[1], y0 - 0.02, lo[2]), (lo[0], y0 - 0.02, lo[2])], "board", lambda p: (p[0] + 1.3, p[2] + 0.4), 0.6)
    t = 0.05

    def side(a0, a1, c0, c1, key, tone):
        """A board from the foot a0-a1 to the head c0-c1, given from outside left to right."""
        a0, a1, c0, c1 = (np.array(p, float) for p in (a0, a1, c0, c1))
        n = np.cross(a1 - a0, c0 - a0)
        n = n / np.linalg.norm(n) * t
        uv = b.plank(key, 1.8)
        q = lambda i, j, p: uv(j * float(np.linalg.norm(a1 - a0)), i)
        tilt = np.array([0, b.rng(key).uniform(-0.02, 0.03), 0])
        c0, c1 = c0 - tilt, c1 + tilt
        b.grid([[a0, a1], [c0, c1]], "board", q, tone, 30)
        b.grid([[a0 - n, a1 - n], [c0 - n, c1 - n]], "board", q, tone * 0.85, 30, flip=True)
        if b.lod:
            return
        b.grid([[c0, c1], [c0 - n, c1 - n]], "board", q, tone * 1.15, 30)
        b.grid([[a1, a1 - n], [c1, c1 - n]], "board", q, tone, 30)
        b.grid([[a0 - n, a0], [c0 - n, c0]], "board", q, tone, 30)

    side((lo[0], y0 - 0.05, lo[2]), (lo[1], y0 - 0.05, lo[2]), (hi[0], y1, hi[2]), (hi[1], y1, hi[2]), "f", 1.02)
    side((lo[1], y0 - 0.05, -lo[2]), (lo[0], y0 - 0.05, -lo[2]), (hi[1], y1, -hi[2]), (hi[0], y1, -hi[2]), "k", 0.94)
    side((lo[1], y0 - 0.05, lo[2]), (lo[1], y0 - 0.05, -lo[2]), (hi[1], y1 + 0.03, hi[2]), (hi[1], y1 + 0.03, -hi[2]), "h", 1.08)
    side((lo[0], y0 - 0.05, -lo[2]), (lo[0], y0 - 0.05, lo[2]), (hi[0], y1 - 0.02, -hi[2]), (hi[0], y1 - 0.02, hi[2]), "t", 0.98)
    if b.lod == 0:
        for s in (-1, 1):
            stick(b, [(-0.02, 0.6, s * 0.4), (0.03, 1.13, s * 0.575)], 0.08, 0.055, "post", caps=(False, True), key=f"stave{s}")
        sack(b, (-0.85, 0.7, 0.1), (0.56, 0.6, 0.5), "s0", lean=(0.06, 0.02), n=6)
        with b.at((-0.2, 0.86, -0.08), rz=-1.25, ry=0.3):
            sack(b, (0, 0, 0), (0.5, 0.62, 0.44), "s1", n=6, tone=0.92)
    else:
        lump(b, (-0.45, 0.8, 0), (1.2, 0.5, 0.7), "canvas", "load", 5, 1)


@part("notice-board", "prop", (1.6, 2.1, 0.5), (120, 30, 6), ground=0.0, pose="ground",
      solids=[solid((0, 1.0, 0), (0.72, 1.0, 0.1))])
def notice_board(b):
    """A board of three planks under a little roof. The sheets on it are blank."""
    if b.lod == 2:
        for f in (1, -1):
            plate(b, [(-0.7 * f, -0.15, 0.05 * f), (0.7 * f, -0.15, 0.05 * f), (0.7 * f, 1.85, 0.05 * f), (-0.7 * f, 1.85, 0.05 * f)], "board", f"p{f}", 0.85)
        b.grid([[(x, 1.76, 0.25) for x in (-0.8, 0.8)], [(x, 2.1, 0) for x in (-0.8, 0.8)], [(x, 1.76, -0.25) for x in (-0.8, 0.8)]], "shingle", None, 1.0, 40)
        return
    for s in (-1, 1):
        x, l = s * 0.62, (0.02, -0.035)[s > 0]
        stick(b, [(x - l, -0.15, 0), (x + l, 1.9, 0)], 0.15, 0.15, "post", b.pick(4, 3, 3), 0.92, (False, False), key=f"p{s}")
    for k, (y, h) in enumerate(((0.86, 0.3), (1.17, 0.32), (1.5, 0.3)) if b.lod == 0 else ((1.17, 0.94),)):
        r = b.rng(f"b{k}")
        a, c = (-0.72 + r.uniform(-0.03, 0.03), 0.72 + r.uniform(-0.03, 0.03))
        stick(b, [(a, y + r.uniform(-0.015, 0.015), 0.07), (c, y + r.uniform(-0.015, 0.015), 0.07)], 0.055, h + 0.02, "board", caps=(b.lod == 0,) * 2, tone=(0.9, 1.05, 0.97)[k], key=f"b{k}")
    sheets = [(-0.36, 1.33, 0.34, 0.42, 0.05), (0.08, 1.42, 0.3, 0.26, -0.07), (0.1, 1.0, 0.36, 0.3, 0.04), (0.47, 1.25, 0.24, 0.36, 0.1)]
    for k, (x, y, w, h, q) in enumerate(sheets if b.lod == 0 else sheets[:2]):
        c, s = math.cos(q), math.sin(q)
        f = lambda u, v, z: (x + u * w * c - v * h * s, y + u * w * s + v * h * c, z)
        # The loose lower edge curls off the wood.
        b.grid([[f(-0.5, -0.5, 0.135), f(0.5, -0.5, 0.125)], [f(-0.5, -0.1, 0.108), f(0.5, -0.1, 0.106)], [f(-0.5, 0.5, 0.104), f(0.5, 0.5, 0.104)]] if b.lod == 0
               else [[f(-0.5, -0.5, 0.11), f(0.5, -0.5, 0.11)], [f(-0.5, 0.5, 0.11), f(0.5, 0.5, 0.11)]], "canvas", None, (1.2, 1.08, 1.15, 1.05)[k], 60)
    saddle(b, -0.8, 0.8, 0.27, 0.2, 0.1, "shingle", 1.8, b.pick(2, 1, 1), 0.02, 0.1, 1.0, b.lod == 0, b.lod == 0, eave_round=False, key="roof")


@part("bench", "prop", (1.8, 0.5, 0.45), (60, 16, 4), ground=0.0, pose="ground",
      solids=[solid((0, 0.24, 0), (0.9, 0.24, 0.2))])
def bench(b):
    """Half a log on four splayed legs, polished where people sit."""
    n = b.pick(3, 1, 1)
    prof = {0: [(0.2, -0.02), (0.19, 0.03), (-0.19, 0.03), (-0.2, -0.02), (-0.11, -0.11), (0.11, -0.11)],
            1: [(0.2, 0.03), (-0.2, 0.03), (0.0, -0.11)], 2: [(0.2, 0.03), (-0.2, 0.03), (0.0, -0.11)]}[b.lod]
    xs = span(-0.9, 0.9, n)
    ys = [0.46, 0.445, 0.44, 0.465] if n == 3 else [0.46, 0.465]
    path = [(x, y, 0.012 * (i % 2)) for i, (x, y) in enumerate(zip(xs, ys))]
    if b.lod == 2:
        plate(b, [(-0.9, 0.49, 0.2), (0.9, 0.49, 0.2), (0.9, 0.49, -0.2), (-0.9, 0.49, -0.2)], "board", "top", 1.1)
        for f in (1, -1):
            b.poly([(-0.9 * f, 0.36, 0.17 * f), (0.0, -0.04, 0.1 * f), (0.9 * f, 0.36, 0.17 * f)], "board", None, 0.6)
        return
    b.sweep(path, prof, "board", (0, 1, 0), True, (True, True), lambda x, y, z: 1.15 if y > 0.46 else 0.85, 45, key="seat")
    for x in (-0.66, 0.66):
        for z in (0.1, -0.1) if b.lod == 0 else (0.0,):
            s = 1 if x > 0 else -1
            stick(b, [(x + 0.08 * s, -0.04, z * 1.8), (x, 0.4, z)], 0.085, 0.085, "post", b.pick(4, 3, 3), caps=(False, False), key=f"leg{x}{z}")


@part("trough", "prop", (2.0, 0.6, 0.7), (90, 24, 6), ground=0.0, pose="ground",
      solids=[solid((0, 0.3, 0), (1.0, 0.3, 0.32))])
def trough(b):
    """A hollowed log on two chocks, full to a hand under its rim."""
    lo = [(0.3, 0.56), (0.335, 0.4), (0.24, 0.2), (0.0, 0.12)]
    ring = [(z, y) for z, y in lo] + [(-z, y) for z, y in lo[2::-1]]
    if b.lod == 1:
        ring = [(0.33, 0.56), (0.24, -0.03), (-0.24, -0.03), (-0.33, 0.56)]
    elif b.lod == 2:
        ring = [(0.34, 0.56), (0.0, -0.03), (-0.34, 0.56)]
    # Rows run from the foot up on the front, so the front half and the back half are two sheets.
    xs = b.pick([-1.0, -0.2, 0.55, 1.0], [-1.0, 1.0], [-1.0, 1.0])
    fat = lambda x: 1.0 + (0.05 * b.noise("fat", x, cell=0.6) if b.lod == 0 and abs(x) < 0.9 else 0)
    bark = b.plank("bark", 2.0)
    m = len(ring) - 1
    b.grid([[(x, y, z * fat(x)) for x in xs] for z, y in ring[::-1]][::-1], "board", lambda i, j, p: bark(p[0] + 1, i / m), 0.9, 60, flip=True)
    for s in (-1, 1):
        pts = [(s, y, z) for z, y in ring]
        b.poly(pts[::-1] if s < 0 else pts, "board", lambda p: (p[2] + 0.5, p[1]), 1.12, 30)
    if b.lod == 2:
        b.poly([(-1, 0.56, 0.34), (1, 0.56, 0.34), (1, 0.56, -0.34), (-1, 0.56, -0.34)], "iron", None, 0.9)
        return
    # The rim, the inside and the water.
    a = [(x, 0.56, z) for x, z in ((-1.0, 0.3), (1.0, 0.3), (1.0, -0.3), (-1.0, -0.3))]
    c = [(x, 0.55, z) for x, z in ((-0.86, 0.22), (0.86, 0.22), (0.86, -0.22), (-0.86, -0.22))]
    d = [(x, 0.44, z) for x, z in ((-0.82, 0.19), (0.82, 0.19), (0.82, -0.19), (-0.82, -0.19))]
    rim = b.plank("rim", 2.0)
    b.grid([a, c], "board", lambda i, j, p: rim(p[0] + 1, i), 1.15, 30, True)
    b.grid([c, d], "board", lambda i, j, p: rim(p[0] + 1, i), 0.6, 30, True)
    b.poly(d, "iron", None, 0.95)
    if b.lod == 0:
        for x in (-0.6, 0.62):
            stick(b, [(x, 0.07, 0.33), (x, 0.07, -0.33)], 0.2, 0.2, "post", 5, key=f"chock{x}")
