"""What a trade hangs out: the shop's counter, lanterns on a bracket, a post and a ridge (group B)."""

import math

from ..lib import mix, part, solid, span
from .openings_tools import cage, stick


def crock(b, at, prof, slot="stone", n=6, tone=1.0):
    b.lathe(prof, n, slot, at, tone, 70, 0.3)


@part("shop-counter", "detail", (2.4, 2.5, 1.0), (260, 60, 10), ground=0.0, anchors={"goods": (0, 1.0, 0.55)},
      solids=[solid((0, 0.5, 0.52), (1.08, 0.5, 0.44))])
def shop_counter(b):
    """A shop front that folds: the lower shutter lies out as the counter, the upper one is propped
    over it, and between them the shelves show in the dark."""
    X, y0, y1 = 0.98, 1.0, 2.1
    deck, out = 0.98, 0.96
    hinge, tip, reach = 2.4, 2.17, 0.98
    if b.lod == 2:
        b.poly([(-1.2, 0.0, 0.16), (1.2, 0.0, 0.16), (1.2, 2.3, 0.16), (-1.2, 2.3, 0.16)], "post", None, 0.9)
        b.poly([(-X, y0, 0.17), (X, y0, 0.17), (X, y1, 0.17), (-X, y1, 0.17)], "earth", None, 0.4)
        b.grid([[(-1.12, deck - 0.09, out), (1.12, deck - 0.09, out)], [(-1.12, deck, out), (1.12, deck, out)], [(-1.12, deck, 0.1), (1.12, deck, 0.1)]], "board", lambda i, j, p: (p[0], p[2]), 1.0)
        b.grid([[(-1.14, tip, reach), (1.14, tip, reach)], [(-1.14, hinge + 0.06, 0.1), (1.14, hinge + 0.06, 0.1)]], "paint", lambda i, j, p: (p[2], p[0]), 1.0)
        return
    r = b.rng("shop")
    # The dark within, a shelf and its crocks.
    b.poly([(-X, y0 - 0.05, 0.066), (X, y0 - 0.05, 0.066), (X, y1, 0.066), (-X, y1, 0.066)], "earth", None, 0.32)
    if b.lod == 0:
        b.box((0, 1.5, 0.11), (2 * X, 0.06, 0.12), "board", 0.8, drop=("-z", "-x", "+x"))
        for k, (x, h, w) in enumerate(((-0.72, 0.26, 0.09), (-0.46, 0.18, 0.1), (0.12, 0.3, 0.085), (0.42, 0.2, 0.11), (0.73, 0.24, 0.09))):
            # Only their fronts show.
            prof = [(w * 0.75, 0.0), (w, h * 0.45), (w * 0.55, h)]
            b.lathe(prof, 3, ("stone", "cloth", "board")[k % 3], (x, 1.53, 0.1), (0.95, 0.9, 1.1)[k % 3], 70, -math.pi / 2, math.pi)
    # The frame.
    for s in (-1, 1):
        w = 0.19
        if b.lod == 0:
            stick(b, [(s * 1.09, 0.0, 0.06), (s * 1.09, 2.2, 0.06)], w, 0.22, "post", (0, 0, 1), 0.0, (False, False), 1.0 + 0.04 * s)
        else:
            b.grid([[(s * 1.09 - w / 2, y, 0.16), (s * 1.09 + w / 2, y, 0.16)] for y in (0.0, 2.2)], "post", lambda i, j, p: (p[1], p[0]), 1.0)
    pts = [(x, 2.2 + 0.05 * (1 - (x / 1.2) ** 2), 0.07) for x in ((-1.2, -0.3, 0.45, 1.2) if b.lod == 0 else (-1.2, 1.2))]
    stick(b, pts, 0.22, 0.26, "post", (0, 0, 1), 0.0, (True, True), 1.06)
    # Boards below the counter.
    n = b.pick(5, 1, 1)
    xs = span(-1.0, 1.0, n)
    for k, (a, c) in enumerate(zip(xs, xs[1:])):
        g = b.plank(f"low{k}", 0.95)
        z = 0.085 + (r.uniform(-0.012, 0.012) if b.lod == 0 else 0)
        b.poly([(a, 0.03, z), (c, 0.03, z), (c, 0.92, z), (a, 0.92, z)], "board", (lambda p, a=a, c=c, g=g: g(p[1], (p[0] - a) / (c - a))) if b.lod == 0 else (lambda p: (p[1], p[0])), r.uniform(0.82, 1.08))
    # The counter: two broad planks on struts.
    if b.lod == 0:
        stick(b, [(-1.12, deck - 0.045, 0.31), (1.12, deck - 0.03, 0.31)], 0.42, 0.09, "board", (0, 1, 0), 0.0, (True, True), 1.04, key="deck0")
        stick(b, [(-1.1, deck - 0.055, 0.745), (1.14, deck - 0.045, 0.745)], 0.43, 0.095, "board", (0, 1, 0), 0.0, (True, True), 1.12, key="deck1")
        for x in (-0.86, 0.88):
            stick(b, [(x, 0.22, 0.05), (x, 0.92, 0.82)], 0.1, 0.12, "post", (0, 1, -1), 0.0, (False, False), 0.95)
    else:
        b.box((0, deck - 0.045, 0.53), (2.24, 0.1, 0.86), "board", drop=("-z",))
    # The upper shutter, five boards on two ledges, propped at its corners.
    d = (tip - hinge, reach - 0.12)
    k = math.hypot(*d)
    nrm = (d[1] / k, -d[0] / k)  # (y, z) out of its top
    at = lambda x, t, h: (x, hinge + d[0] * t + nrm[0] * h, 0.12 + d[1] * t + nrm[1] * h)
    n = b.pick(5, 1, 1)
    xs = span(-1.14, 1.14, n)
    for i, (a, c) in enumerate(zip(xs, xs[1:])):
        g = b.plank(f"up{i}", 1.0)
        e = 1 + (r.uniform(-0.05, 0.03) if b.lod == 0 else 0)
        t = r.uniform(0.88, 1.1)
        # Edge to edge: a gap would show the dark under the boards as a black slit.
        rows = [[at(a, e, 0.0), at(c, e, 0.0)], [at(a, e, 0.05), at(c, e, 0.05)], [at(a, -0.04, 0.05), at(c, -0.04, 0.05)]]
        b.grid(rows, "paint", (lambda i, j, p, g=g: g((0.0, 0.05, 1.0)[i], j)) if b.lod == 0 else (lambda i, j, p: (p[2], p[0])), t, 30)
    b.poly([at(-1.13, 0, 0.0), at(1.13, 0, 0.0), at(1.13, 0.98, 0.0), at(-1.13, 0.98, 0.0)], "paint", lambda p: (p[2], p[0]), 0.6)
    if b.lod == 0:
        for s in (-1, 1):
            b.poly([at(s * 1.13, 0.98, 0.0), at(s * 1.13, 0, 0.0), at(s * 1.13, 0, 0.05), at(s * 1.13, 0.98, 0.05)][:: -s], "paint", None, 0.9)
        for t in (0.22, 0.8):
            p, q = at(-1.0, t, 0.065), at(1.0, t, 0.065)
            stick(b, [p, q], 0.1, 0.05, "paint", (0, *nrm)[0:1] + (nrm[0], nrm[1]), 0.0, (True, True), 1.12, key=f"ledge{t}")
    for s in (-1, 1):
        if b.lod == 0:
            stick(b, [(s * 1.03, deck, 0.88), (s * 1.06, tip + 0.02, 0.92)], 0.075, 0.075, "post", (0, 0, 1), 0.0, (False, False), 1.05)
        else:
            b.poly([(s * 1.05 - 0.05, deck, 0.9), (s * 1.05 + 0.05, deck, 0.9), (s * 1.05 + 0.05, tip, 0.92), (s * 1.05 - 0.05, tip, 0.92)], "post")
    if b.lod == 0:
        # Goods to handle: a basket of loaves, a crock, folded cloth.
        crock(b, (-0.62, deck, 0.6), [(0.15, 0.0), (0.21, 0.14)], "thatch", 7, 0.85)
        b.poly([(-0.62 + 0.2 * math.sin(a), deck + 0.11, 0.6 + 0.2 * math.cos(a)) for a in (q * 2 * math.pi / 6 for q in range(6))], "canvas", None, 0.95, 80, center=(-0.6, deck + 0.24, 0.6))
        crock(b, (0.08, deck, 0.52), [(0.085, 0.0), (0.14, 0.12), (0.12, 0.22), (0.07, 0.28), (0.09, 0.33)], "stone", 7, 0.9)
        with b.at((0.62, deck, 0.6), ry=0.25):
            b.box((0, 0.05, 0), (0.4, 0.1, 0.28), "cloth", 0.95, drop=("-y",))
            b.box((-0.02, 0.135, 0.01), (0.35, 0.07, 0.25), "canvas", 1.05, drop=("-y",))


@part("lantern-bracket", "detail", (0.4, 0.65, 0.5), (130, 30, 4), anchors={"lamp": (0, 0.21, 0.32)})
def lantern_bracket(b):
    """A lantern on a crooked arm."""
    if b.lod == 0:
        b.box((0, 0.47, 0.035), (0.13, 0.36, 0.08), "post", 0.95, drop=("-z",))
        stick(b, [(0, 0.5, 0.04), (0, 0.6, 0.2), (0, 0.585, 0.44)], 0.09, 0.085, "post", (0, 1, 0), 0.0, (False, True), 1.08)
    else:
        b.poly([(-0.045, 0.61, 0.0), (-0.045, 0.61, 0.44), (0.045, 0.61, 0.44), (0.045, 0.61, 0.0)], "post")
        if b.lod == 1:
            for s in (-1, 1):
                q = [(s * 0.045, 0.3, 0.02), (s * 0.045, 0.52, 0.44), (s * 0.045, 0.61, 0.44), (s * 0.045, 0.61, 0.0)]
                b.poly(q[::-s], "post")
    if b.lod == 2:
        b.grid([[(-0.13, 0.03, 0.34), (0, 0.03, 0.46), (0.13, 0.03, 0.34)][::1], [(-0.13, 0.3, 0.34), (0, 0.3, 0.46), (0.13, 0.3, 0.34)]], "pane", None, 1.0)
        return
    cage(b, (0, 0.03, 0.32), 0.25, 0.28, 1.0, 0.07)


def lamp_house(b, y, half, tall, roof, post_w=0.085):
    """A small open house for a light: four corners, a glowing core and a steep hat of shakes.
    Returns nothing; its floor is at y."""
    q, k = math.pi / 4, math.sqrt(2)
    ring = lambda pts, slot, tone=1.0, n=4: b.lathe([(r * k, h) for r, h in pts], n, slot, tone=tone, crease=30, start=q)
    core = half * 0.72
    light = lambda px, py, pz: mix(1.25, 0.9, min(1, max(0, (py - y) / tall)))
    ring([(core, y), (core, y + tall)], "pane", light if b.lod < 2 else 1.0)
    e = half + 0.17
    top = y + tall
    if b.lod == 2:
        ring([(e, top - 0.03), (0.0, top + roof)], "shingle")
        return
    if b.lod == 0:
        for i in range(4):
            with b.at(ry=i * math.pi / 2):
                w = post_w
                b.grid([[(half - w, yy, half), (half, yy, half), (half, yy, half - w)] for yy in (y, top)], "post", lambda i, j, p: (p[1], 0.05 + 0.05 * j), 1.0, 30)
        ring([(half * 0.9, top - 0.05), (e, top - 0.04), (e - 0.015, top + 0.045), (e * 0.52, top + roof * 0.44), (e * 0.5, top + roof * 0.5), (0.055, top + roof)], "shingle",
             lambda px, py, pz: 0.7 if py < top else 1.1 if py < top + 0.1 else 1.0)
        b.lathe([(0.055, top + roof - 0.03), (0.085, top + roof + 0.05), (0.0, top + roof + 0.14)], 5, "post")
    else:
        ring([(e, top - 0.03), (e * 0.45, top + roof * 0.5), (0.0, top + roof + 0.1)], "shingle")


@part("lantern-post", "prop", (0.6, 2.75, 0.6), (170, 40, 10), ground=0.0, pose="ground", anchors={"lamp": (0.03, 2.13, 0.0)}, solids=[solid((0, 1.0, 0), (0.12, 1.0, 0.12))])
def lantern_post(b):
    """A crooked post that carries a little house for its light, on a collar of stones."""
    top = 1.95
    if b.lod == 2:
        for a in (0, math.pi / 2):
            with b.at(ry=a):
                b.poly([(-0.09, 0, 0), (0.09, 0, 0), (0.1, top, 0), (-0.08, top, 0)], "post")
        with b.at((0.03, 0, 0)):
            b.lathe([(0.32, 1.95), (0.42, 2.3), (0.0, 2.72)], 3, "shingle", start=0.0)
        return
    ys = [0.0, 0.7, 1.4, top] if b.lod == 0 else [0.0, top]
    path = [(0.03 * smoothish(y / top) + (0.04 * math.sin(y * 3.1) if b.lod == 0 and 0 < y < top else 0), y, 0.015 * math.sin(2 * y) * (b.lod == 0)) for y in ys]
    stick(b, path, lambda t: mix(0.2, 0.14, t), lambda t: mix(0.2, 0.14, t), "post", (0, 0, 1), 0.0, (False, False), 1.0)
    with b.at((0.03, 0, 0), rz=-0.035, ry=0.1):
        if b.lod == 0:
            b.box((0.07, top + 0.0, 0), (0.44, 0.07, 0.44), "board", 1.05, drop=())
            for a in (0, math.pi / 2, math.pi, -math.pi / 2):
                with b.at((0.07, 0, 0), ry=a):
                    b.grid([[(-0.045, top - 0.26, 0.06), (0.045, top - 0.26, 0.06)], [(-0.045, top - 0.03, 0.19), (0.045, top - 0.03, 0.19)]], "post", None, 0.9)
        with b.at((0.07, 0, 0)):
            lamp_house(b, top + 0.03, 0.16, 0.32, 0.27, 0.055)
    if b.lod == 0:
        r = b.rng("collar")
        n = 6
        ring = [(r.uniform(0.2, 0.26), 2 * math.pi * (k + r.uniform(-0.15, 0.15)) / n) for k in range(n)]
        P = lambda k, q, y: (ring[k][0] * q * math.sin(ring[k][1]), y, ring[k][0] * q * math.cos(ring[k][1]))
        hs = [r.uniform(0.09, 0.15) for _ in range(n)]
        b.grid([[P(k, 1.0, 0.0) for k in range(n)], [P(k, 0.94, hs[k]) for k in range(n)], [P(k, 0.45, 0.17) for k in range(n)]], "stone", None, 0.95, 30, True)
    else:
        b.lathe([(0.25, 0.0), (0.1, 0.16)], 4, "stone")


def smoothish(t):
    return t * t * (3 - 2 * t)


@part("ridge-lantern", "detail", (0.8, 1.4, 0.8), (150, 40, 14), pose="ridge", anchors={"lamp": (0, 0.68, 0)})
def ridge_lantern(b):
    """The shrine's light: a saddle over the ridge, and on it a small house that is never dark."""
    if b.lod == 2:
        b.grid([[(x, y, z) for x, z in ((-0.26, 0.26), (0.26, 0.26), (0.26, -0.26), (-0.26, -0.26))] for y in (-0.4, 0.45)], "post", None, 0.95, 30, True)
        b.lathe([(0.27, 0.45), (0.57, 0.9), (0.0, 1.42)], 4, "shingle", start=math.pi / 4)
        return
    # The saddle, splayed over both slopes, and its boarded box.
    out = [(0.3, -0.42), (0.25, 0.36)]
    ring = lambda h, y: [(-h, y, h), (h, y, h), (h, y, -h), (-h, y, -h)]
    g = b.plank("box", 1.0)
    b.grid([ring(h, y) for h, y in out], "board", lambda i, j, p: g(p[1] + 0.45, (j % 2) * 0.9), 0.95, 30, True)
    if b.lod == 0:
        b.box((0, 0.39, 0), (0.66, 0.09, 0.66), "post", 1.08)
        for i in range(4):
            # Knees under the sill.
            with b.at(ry=i * math.pi / 2):
                b.grid([[(-0.05, 0.1, 0.27), (0.05, 0.1, 0.27)], [(-0.05, 0.35, 0.33), (0.05, 0.35, 0.33)]], "post", None, 0.9)
    else:
        b.box((0, 0.39, 0), (0.66, 0.09, 0.66), "post", 1.08, drop=("-y",))
    lamp_house(b, 0.43, 0.24, 0.44, 0.4, 0.085)
