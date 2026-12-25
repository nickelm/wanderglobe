"""The shuttered window and the inn's row of lights (group B): proud frames over a solid wall."""

import math

from ..lib import basket_arch, mix, part, segment_arch, span
from .openings_tools import greens, stick
from .windows import PANE, pane_tone


def lights(b, xs, ys, head, crown, key):
    """Panes set by hand between muntins: columns xs, rows ys, the top row up to head(x)."""
    r = b.rng(key)
    for x0, x1 in zip(xs, xs[1:]):
        for j, (y0, y1) in enumerate(zip(ys, ys[1:])):
            k = r.uniform(0.86, 1.08)
            top = j == len(ys) - 2
            c = lambda x, y: (x, y, PANE + r.uniform(-0.006, 0.006))
            pts = [c(x0, y0), c(x1, y0), c(x1, head(x1) if top else y1), c(x0, head(x0) if top else y1)]
            b.poly(pts, "pane", None, lambda x, y, z, k=k: pane_tone(y, crown, k), ao=0.35)


def shutter(b, s, half, y0, y1, key):
    """A leaf folded back on the wall: three boards on two ledges; the left one has dropped a little."""
    w = 0.42
    x0 = half + 0.12
    drop = 0.035 if s < 0 else 0.0
    turn = math.radians(2.2) if s < 0 else math.radians(-0.8)
    if b.lod == 2:
        a, c = sorted((s * x0, s * (x0 + w + 0.02)))
        b.poly([(a, y0 - drop, 0.13), (c, y0 - drop, 0.13), (c, y1, 0.13), (a, y1, 0.13)], "paint", lambda p: (p[1], p[0]), 0.95)
        return
    r = b.rng(key)
    with b.at((s * x0, (y0 + y1) / 2 - drop, 0.0), rz=turn):
        h = (y1 - y0) / 2
        if b.lod == 1:
            a, c = sorted((0, s * w))
            b.poly([(a, -h, 0.12), (c, -h, 0.12), (c, h, 0.12), (a, h, 0.12)], "paint", lambda p: (p[1], p[0]), 0.95)
            e = [(s * w, -h, 0.12), (s * w, -h, 0.0), (s * w, h, 0.0), (s * w, h, 0.12)]
            b.poly(e if s > 0 else e[::-1], "paint", lambda p: (p[1], p[2]), 0.85)
            return
        xs = [0, 0.15, 0.28, w]
        for k in range(3):
            a, c = sorted((s * xs[k], s * xs[k + 1]))
            z, t = 0.085 + r.uniform(-0.004, 0.006), r.uniform(0.86, 1.12)
            # The boards' tops step down to the outer edge, cut by eye.
            top, foot = h - 0.05 * k * k * 0.5 + 0.02, -h + r.uniform(0, 0.02)
            board = b.plank(f"{key}{k}", 1.0)
            cols = [(a, 0.055 if k else 0.0), (a + 0.01, z), (c - 0.01, z), (c, 0.055 if k < 2 else 0.0)] if s > 0 else [(a, 0.055 if k < 2 else 0.0), (a + 0.01, z), (c - 0.01, z), (c, 0.055 if k else 0.0)]
            b.grid([[(x, y, q) for x, q in cols] for y in (foot, top)], "paint", lambda i, j, p, a=a, c=c, board=board: board(p[1] + h, (p[0] - a) / (c - a)),
                   lambda x, y, q, t=t: t, 40)
        for y in (-h * 0.62, h * 0.55):
            path = [(-0.0 * s, y), (s * (w - 0.02), y + 0.01 * s)]
            b.rib(path if s > 0 else path[::-1], 0.095, 0.075, 0.13, "paint", 0.018, (True, True), 1.12, wobble=0, key=f"{key}l{y > 0}")


@part("window-shuttered", "detail", (1.7, 1.1, 0.3), (190, 40, 6), opening=(0.78, 0.98))
def window_shuttered(b):
    half, spring, crown = 0.39, 0.86, 0.98
    arch = segment_arch(half, spring, crown, b.pick(4, 2, 2))
    head = lambda x: crown + 0.03 - (crown - spring) * (x / half) ** 2
    if b.lod == 2:
        b.poly([(-0.54, -0.12, 0.17), (0.54, -0.12, 0.17), (0.54, 1.12, 0.17), (-0.54, 1.12, 0.17)], "post", None, 0.95)
        b.poly([(-half, 0.0, 0.19), (half, 0.0, 0.19), (half, crown, 0.19), (-half, crown, 0.19)], "pane", None, lambda x, y, z: pane_tone(y, crown), ao=0)
    elif b.lod == 1:
        b.poly([(-half, 0, PANE), (half, 0, PANE)] + [(x, y, PANE) for x, y in arch[::-1]], "pane", None, lambda x, y, z: pane_tone(y, crown), ao=0.35)
        for q in ([(-0.04, 0, 0.08), (0.04, 0, 0.08), (0.04, crown, 0.08), (-0.04, crown, 0.08)], [(-half, 0.5, 0.08), (half, 0.5, 0.08), (half, 0.58, 0.08), (-half, 0.58, 0.08)]):
            b.poly(q, "post", lambda p: (p[0], 0.17), 0.95)
        path = [(-half, 0, 0)] + [(x, y, 0) for x, y in arch] + [(half, 0, 0)]
        b.sweep(path, [(0.13, 0.0), (0.13, 0.13), (0.0, 0.13)], "post", (0, 0, 1), False, (False, False), 1.0, 40)
        b.box((0, -0.05, 0.095), (1.12, 0.12, 0.23), "post", drop=("-z", "-y"))
    else:
        # Two casements, one bar low and one high.
        lights(b, (-half, 0, half), (0, 0.34, 0.68, crown), head, crown, "panes")
        b.rib([(0.0, 0.0), (0.0, crown)], 0.075, PANE - 0.01, 0.095, bevel=0.018, tone=0.95, wobble=0)
        for y in (0.34, 0.68):
            b.rib([(-half, y), (half, y + 0.004)], 0.06, PANE - 0.01, 0.084, bevel=0.016, tone=0.95, wobble=0)
        for s in (-1, 1):
            path = [(s * (half + 0.06), y, 0.05) for y in ((-0.02, spring + 0.05) if s < 0 else (spring + 0.05, -0.02))]
            stick(b, path, 0.125, 0.16, "post", (0, 0, 1), 0.022, (False, False), 1.0 + 0.04 * s)
        pts = [(x, crown + 0.05 - 0.42 * x * x, 0.065) for x in span(-0.55, 0.55, 4)]
        stick(b, pts, lambda t: 0.16 + 0.045 * math.sin(math.pi * t), 0.2, "post", (0, 0, 1), 0.035, (True, True), 1.06)
        b.beam((-0.56, -0.055, 0.09), (0.56, -0.05, 0.09), 0.25, 0.115, "post", (0, 1, 0), 0.028, 1, tone=1.04)
    for s in (-1, 1):
        shutter(b, s, half, 0.0, 0.98, f"sh{s}")


@part("window-row", "detail", (2.3, 1.2, 0.3), (260, 54, 6), opening=(1.94, 1.1))
def window_row(b):
    """Three round-headed lights under one bowed lintel, with a trough of herbs on the sill."""
    w, spring, crown = 0.29, 0.86, 1.1
    centers = (-0.68, 0.0, 0.68)
    lintel = lambda x: 1.245 - 0.1 * (x / 1.15) ** 2
    if b.lod == 2:
        b.poly([(-1.16, -0.11, 0.27), (1.16, -0.11, 0.27), (1.16, 1.33, 0.27), (-1.16, 1.33, 0.27)], "post", None, 0.95)
        for c in centers:
            b.poly([(c - w, 0, 0.29), (c + w, 0, 0.29), (c + w, crown - 0.04, 0.29), (c - w, crown - 0.04, 0.29)], "pane", None, lambda x, y, z: pane_tone(y, crown), ao=0)
        return
    n = b.pick(6, 2, 2)
    for k, c in enumerate(centers):
        arch = [(c + x, y) for x, y in basket_arch(w, spring, crown, n)]
        if b.lod == 0:
            r = b.rng(f"panes{k}")
            for s in (-1, 1):
                side = arch[: n // 2 + 1] if s < 0 else arch[n // 2 :]
                for y0, y1 in ((0, 0.42), (0.42, None)):
                    t = r.uniform(0.88, 1.08)
                    a, d = sorted((c, c + s * w))
                    q = [(a, y0), (d, y0)] + ([(d, y1), (a, y1)] if y1 else side[::-1])
                    b.poly([(x, y, PANE + r.uniform(-0.005, 0.005)) for x, y in q], "pane", None, lambda x, y, z, t=t: pane_tone(y, crown, t), ao=0.35)
            b.rib([(c, 0.0), (c, crown)], 0.06, PANE - 0.01, 0.085, bevel=0.016, tone=0.95, wobble=0, lower=k > 0, upper=k < 2)
            b.rib([(c - w, 0.42), (c + w, 0.42 + 0.006 * (k - 1))], 0.06, PANE - 0.01, 0.08, bevel=0.016, tone=0.95, wobble=0)
        else:
            b.poly([(c - w, 0, PANE), (c + w, 0, PANE)] + [(x, y, PANE) for x, y in arch[::-1]], "pane", None, lambda x, y, z: pane_tone(y, crown), ao=0.35)
            b.poly([(c - 0.035, 0, 0.08), (c + 0.035, 0, 0.08), (c + 0.035, crown, 0.08), (c - 0.035, crown, 0.08)], "post", lambda p: (p[1], 0.17), 0.95)
        # The panel over the light: from its arch up to the lintel.
        board = b.plank(f"head{k}", 0.8)
        low = [(c - w - 0.12, spring - 0.02)] + arch + [(c + w + 0.12, spring - 0.02)]
        b.grid([[(x, y, 0.1) for x, y in low], [(x, 1.16, 0.1) for x, y in low]], "post", lambda i, j, p, c=c, board=board: board(p[0] - c + 0.4, (p[1] - 0.8) * 2.4), 0.9)
    # Four stout mullions carry the lintel.
    for k, x in enumerate((-1.05, -0.34, 0.34, 1.05)):
        ww = (0.2, 0.13, 0.13, 0.2)[k]
        if b.lod == 0:
            stick(b, [(x, y, 0.055) for y in (-0.02, 1.15)], ww, 0.17, "post", (0, 0, 1), 0.022, (False, False), (0.94, 1.06, 1.0, 1.05)[k])
        else:
            b.grid([[(x - ww / 2, y, 0.13), (x + ww / 2, y, 0.13)] for y in (0, 1.15)], "post", lambda i, j, p: (p[1], p[0]), 1.0)
    xs = span(-1.17, 1.17, b.pick(5, 2, 1))
    thick = lambda t: 0.17 + 0.07 * math.sin(math.pi * t)
    stick(b, [(x, lintel(x) - 0.005 + (0.012 * math.sin(5 * x) if b.lod == 0 else 0), 0.075) for x in xs], thick, 0.24, "post", (0, 0, 1), 0.045, (True, True), 1.08)
    if b.lod == 0:
        b.beam((-1.17, -0.055, 0.1), (1.17, -0.05, 0.1), 0.27, 0.12, "post", (0, 1, 0), 0.03, 1, tone=1.04)
        # The trough stands on the sill's lip, held by its own weight and two pegs.
        b.grid([[(-0.86, 0.005, 0.225), (0.86, 0.005, 0.225)], [(-0.89, 0.15, 0.26), (0.89, 0.15, 0.26)]], "board", lambda i, j, p: (p[0] + 1, 0.21 + 0.16 * i), 1.0)
        for s in (-1, 1):
            q = [(s * 0.86, 0.005, 0.225), (s * 0.86, 0.005, 0.1), (s * 0.89, 0.15, 0.1), (s * 0.89, 0.15, 0.26)]
            b.poly(q if s > 0 else q[::-1], "board", None, 0.85)
        greens(b, -0.87, 0.87, 0.13, 0.19, "herbs", 0.15, 0.17)
    else:
        b.box((0, -0.05, 0.11), (2.34, 0.12, 0.25), "post", drop=("-z", "-y"))
        greens(b, -0.87, 0.87, 0.13, 0.19, "herbs", 0.15, 0.17)
