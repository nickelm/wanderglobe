"""Doors and windows of raised houses: frames that stand proud of a wall of mats or planks."""

from ...lib import part, span
from .poles import plate, pole, strip


def frame(b, w, h, y0=0.0, d=0.14, t=0.09, slot="post", sill=True):
    """A frame round an opening w wide, h high over y0."""
    drop = ("-z",)
    for s in (-1, 1):
        b.box((s * (w / 2 + t / 2), y0 + h / 2, d / 2), (t, h, d), slot, 1.0, drop=drop)
    b.box((0, y0 + h + t / 2, d / 2 + 0.01), (w + 2 * t + 0.12, t, d + 0.02), slot, 1.05, drop=drop)
    if sill:
        b.box((0, y0 - t / 2, d / 2 + 0.01), (w + 2 * t + 0.08, t, d + 0.03), slot, 1.05, drop=drop)


def dark(b, w, h, y0=0.0, z=0.02):
    b.poly([(-w / 2, y0, z), (w / 2, y0, z), (w / 2, y0 + h, z), (-w / 2, y0 + h, z)], "pane", lambda p: (p[0], p[1]), lambda x, y, zz: 0.3 + 0.3 * (y - y0) / h, ao=0)


@part("door-mat", "detail", (1.3, 2.3, 0.22), (70, 40, 4), opening=(1.0, 2.15))
def door_mat(b):
    """A frame, the dark of the room, and a plaited leaf slid half across it."""
    if b.lod == 2:
        plate(b, (-0.5, 0, 0.05), (1, 0, 0), (0, 1, 0), 1.0, 2.15, "pane", 0.5)
        return
    frame(b, 1.0, 2.15, 0.0, sill=False)
    dark(b, 1.0, 2.15)
    plate(b, (0.02, 0.03, 0.075), (1, 0, 0), (0, 1, 0), 0.47, 2.1, "plaster", 0.92, 1, 1)
    if b.lod == 0:
        for y in (0.1, 1.05, 2.05):
            strip(b, 0.02, 0.49, y - 0.03, y + 0.03, 0.075, 0.1, "post", 1.0, f"r{y}", segs=1)
        strip(b, 0.02, 0.08, 0.05, 2.1, 0.075, 0.105, "post", 1.0, "stile", "y")


@part("door-plank", "detail", (1.5, 2.45, 0.24), (110, 50, 4), opening=(1.2, 2.25))
def door_plank(b):
    """A rich house's door: two leaves of painted planks, one of them open to the dark within."""
    if b.lod == 2:
        plate(b, (-0.6, 0, 0.05), (1, 0, 0), (0, 1, 0), 1.2, 2.25, "paint", 0.9)
        return
    frame(b, 1.2, 2.25, 0.0, 0.16, 0.12, "post", False)
    dark(b, 1.2, 2.25)
    for s in (-1, 1):
        plate(b, (-0.6 if s < 0 else 0.02, 0.04, 0.07), (1, 0, 0), (0, 1, 0), 0.58 if s < 0 else 0.58, 2.2, "paint", 1.0 if s < 0 else 0.95)
        if b.lod == 0:
            x = s * 0.31
            for y in (0.5, 1.5):
                b.poly([(x - 0.19, y, 0.09), (x, y - 0.27, 0.09), (x + 0.19, y, 0.09), (x, y + 0.27, 0.09)], "post", None, 1.05, ao=0)
                b.poly([(x - 0.12, y, 0.1), (x, y - 0.17, 0.1), (x + 0.12, y, 0.1), (x, y + 0.17, 0.1)], "paint", None, 0.8, ao=0)
    b.box((0, 2.42, 0.1), (1.7, 0.07, 0.24), "paint", 1.0, drop=("-z",))


@part("door-cloth", "detail", (1.3, 2.3, 0.22), (90, 40, 4), opening=(1.0, 2.15))
def door_cloth(b):
    """A doorway with a striped cloth hung in it to keep the flies out and let the air in."""
    if b.lod == 2:
        plate(b, (-0.5, 0, 0.05), (1, 0, 0), (0, 1, 0), 1.0, 2.15, "cloth", 0.8)
        return
    frame(b, 1.0, 2.15, 0.0, sill=False)
    dark(b, 1.0, 2.15)
    m = b.pick(6, 3, 1)
    xs = span(-0.5, 0.36, m)
    fold = lambda x: 0.075 + (0.03 if round((x + 0.5) / 0.86 * m) % 2 else 0)
    rows = [[(x + (0.05 if y < 1 else 0), y, fold(x)) for x in xs] for y in b.pick((0.35, 0.62, 0.72, 1.25, 1.35, 1.9, 2.0, 2.15), (0.35, 1.2, 2.15), ())]
    b.grid(rows, "cloth", lambda i, j, p: (p[0], p[1]), lambda x, y, z: 0.62 if 0.62 < y < 0.73 or 1.24 < y < 1.36 or y > 1.95 else 1.05, 60)


@part("window-prop", "detail", (1.2, 1.2, 0.75), (118, 58, 4), opening=(0.95, 0.85), anchors={"sill": (0, 0, 0)})
def window_prop(b):
    """An opening with its mat shutter propped out from the head. y = 0 is its sill."""
    if b.lod == 2:
        plate(b, (-0.47, 0, 0.05), (1, 0, 0), (0, 1, 0), 0.95, 0.85, "pane", 0.6)
        return
    frame(b, 0.95, 0.85, 0.0, 0.1, 0.07)
    dark(b, 0.95, 0.85)
    y0, z0, y1, z1 = 0.92, 0.12, 0.42, 0.7
    q = [(-0.52, y1, z1), (0.52, y1, z1), (0.52, y0, z0), (-0.52, y0, z0)]
    uv = lambda p: (p[0] + 0.5, 1.2 * (z1 - p[2]))
    b.poly(q, "plaster", uv, 1.05)
    b.poly([(x, y - 0.02, z) for x, y, z in q][::-1], "plaster", uv, 0.7)
    for k, (p, c) in enumerate((((-0.52, y1, z1), (0.52, y1, z1)), ((-0.52, y1, z1), (-0.52, y0, z0)), ((0.52, y1, z1), (0.52, y0, z0)))):
        if b.lod == 0 or k == 0:
            b.beam(p, c, 0.05, 0.04, "post", (0, 0.7, 0.7), 0.0, 1, key=f"rim{k}")
    if b.lod == 0:
        for x in (-0.24, 0.0, 0.24):
            pole(b, (x, 0, 0.05), (x, 0.85, 0.05), 0.022, "post", 4, 1, caps=(False, False), up=(0, 0, 1), key=f"bar{x}")
        pole(b, (0.36, 0.0, 0.1), (0.38, y1, z1 - 0.05), 0.02, "post", 4, 1, up=(0, 0, 1), key="prop")


@part("window-slat", "detail", (1.1, 1.1, 0.16), (100, 44, 4), opening=(0.9, 0.9), anchors={"sill": (0, 0, 0)})
def window_slat(b):
    """A small window with upright slats."""
    if b.lod == 2:
        plate(b, (-0.45, 0, 0.05), (1, 0, 0), (0, 1, 0), 0.9, 0.9, "pane", 0.6)
        return
    frame(b, 0.9, 0.9, 0.0, 0.1, 0.07)
    dark(b, 0.9, 0.9)
    for k in range(b.pick(6, 3, 0)):
        x = -0.45 + 0.9 * (k + 0.5) / b.pick(6, 3, 1)
        w = b.pick(0.035, 0.05, 0)
        b.box((x, 0.45, 0.065), (2 * w, 0.9, 0.03), "post", 1.0, drop=("-z", "+y", "-y"))


@part("window-shutter", "detail", (2.1, 1.3, 0.2), (130, 60, 6), opening=(1.05, 1.15), anchors={"sill": (0, 0, 0)})
def window_shutter(b):
    """A rich house's window: painted leaves folded back beside it, a lattice in the opening."""
    if b.lod == 2:
        plate(b, (-0.5, 0, 0.05), (1, 0, 0), (0, 1, 0), 1.0, 1.15, "pane", 0.6)
        return
    frame(b, 1.05, 1.15, 0.0, 0.12, 0.08)
    dark(b, 1.05, 1.15)
    for s in (-1, 1):
        x = 0.66 if s > 0 else -1.02
        plate(b, (x, 0.0, 0.05), (1, 0, 0), (0, 1, 0), 0.36, 1.15, "paint", 1.0)
        if b.lod == 0:
            for y in (0.12, 1.03):
                strip(b, x, x + 0.36, y - 0.04, y + 0.04, 0.05, 0.075, "paint", 0.8, f"ledge{y}{s}", segs=1)
    if b.lod == 0:
        for k in range(1, 4):
            x = -0.525 + 1.05 * k / 4
            b.box((x, 0.575, 0.06), (0.045, 1.15, 0.03), "post", 1.0, drop=("-z", "+y", "-y"))
        for y in (0.38, 0.77):
            b.box((0, y, 0.066), (1.05, 0.045, 0.03), "post", 1.0, drop=("-z", "+x", "-x"))
