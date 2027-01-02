"""The fires of a Norse village (P-098): the great fire's ring of stones with its stack of logs, the
logs people sit on round it, and the iron basket on a post that burns at a way in. Their flames are
the engine's (`openFires.ts`), from the anchor `fire`: these are what stands there by day too."""

import math

from ..lib import mix, part, solid
from .greens import fitted
from .props_common import circle, hewn, stick

TAU = 2 * math.pi
CHAR = 0.42  # the tone of burnt wood


@part("fire-ring", "prop", (3.3, 1.0, 3.3), (420, 130, 30), ground=0.0, pose="ground", anchors={"fire": (0, 0.14, 0)},
      solids=[solid((0, 0.3, 0), (1.2, 0.3, 1.2), turn=math.pi / 4), solid((0, 0.3, 0), (1.2, 0.3, 1.2))])
@fitted
def fire_ring(b):
    """Field stones round a bed of ash, and logs leaned together over it, burnt black at their heads."""
    n = b.pick(13, 9, 5)
    if b.lod == 2:
        b.grid([circle(1.55, -0.1, 7), circle(1.5, 0.3, 7), circle(1.15, 0.12, 7)], "stone", None, 0.9, 50, True)
        stick(b, [(0.8, 0.05, 0.1), (-0.1, 0.9, 0)], 0.18, slot="post", n=3, caps=(False, False), tone=CHAR, key="log")
        stick(b, [(-0.7, 0.05, -0.4), (0.1, 0.9, 0)], 0.18, slot="post", n=3, caps=(False, False), tone=CHAR, key="log2")
        return
    b.grid([circle(1.32, 0.03, b.pick(12, 8, 5)), circle(0.55, 0.1, b.pick(12, 8, 5)), circle(0.01, 0.12, b.pick(12, 8, 5))], "earth", None, lambda x, y, z: mix(0.34, 0.5, min(1, math.hypot(x, z) / 1.3)), 70, True)
    r = b.rng("ring")
    for k in range(n):
        a = TAU * (k + r.uniform(-0.12, 0.12)) / n
        w = TAU * 1.4 / n * r.uniform(0.86, 1.02)
        d, h = r.uniform(0.3, 0.42), r.uniform(0.24, 0.4)
        with b.at((1.42 * math.sin(a), 0, 1.42 * math.cos(a)), ry=a):
            if b.lod == 0:
                hewn(b, (0, -0.12, 0), (w, h + 0.12, d), "stone", f"stone{k}", 0.06, 0.03, r.uniform(0.85, 1.05), 0.86)
            else:
                hewn(b, (0, -0.12, 0), (w, h + 0.12, d), "stone", f"stone{k}", 0.0, 0.0, 0.95, 0.8)
    m = b.pick(8, 6, 3)
    q = b.rng("logs")
    for k in range(m):
        a = TAU * (k + q.uniform(-0.2, 0.2)) / m
        foot, head = q.uniform(0.74, 0.92), q.uniform(-0.12, 0.05)
        tall, w = q.uniform(0.7, 0.98), q.uniform(0.14, 0.2)
        at = lambda d, y: (d * math.sin(a), y, d * math.cos(a))
        stick(b, [at(foot, 0.02), at(mix(foot, head, 0.5), 0.5 * tall), at(head, tall)] if b.lod == 0 else [at(foot, 0.02), at(head, tall)], w, slot="post", n=b.pick(5, 4, 3), taper=0.7,
              caps=(b.lod == 0, True), tone=lambda x, y, z: mix(0.85, CHAR, min(1, max(0, y / 0.45))), key=f"log{k}")


@part("log-seat", "prop", (2.3, 0.5, 0.6), (130, 40, 10), ground=0.0, pose="ground", solids=[solid((0, 0.22, 0), (1.1, 0.22, 0.24))])
@fitted
def log_seat(b):
    """A trunk laid down and hewn flat on top, held by two stones."""
    n = b.pick(9, 6, 4)
    xs = b.pick((-1.1, -0.35, 0.4, 1.1), (-1.1, 1.1), (-1.1, 1.1))
    # A flat seat: the ring of a trunk cut off at 0.45 m.
    def ring(x, k):
        rr = (0.265, 0.25, 0.26, 0.24)[k % 4]
        return [(x, min(0.44, 0.21 + rr * math.sin(TAU * j / n + 0.3)), rr * math.cos(TAU * j / n + 0.3)) for j in range(n)]
    rows = [ring(x, k) for k, x in enumerate(xs)]
    bark = b.plank("bark", 2.2)
    b.grid(rows, "post", lambda i, j, p: bark(p[0] + 1.1, j / n), lambda x, y, z: 1.35 if y > 0.43 else 0.85, 40, True, flip=True)
    for s, row in ((-1, rows[0]), (1, rows[-1])):
        b.poly(row if s < 0 else row[::-1], "board", lambda p: (p[2] * 0.6 + 1, p[1] * 0.6), 1.15, 30)
    if b.lod == 0:
        for k, x in enumerate((-0.7, 0.72)):
            for z in (-0.25, 0.25):
                hewn(b, (x, -0.06, z), (0.24, 0.17, 0.2), "stone", f"chock{k}{z}", 0.05, 0.02, 0.8, 0.8)


@part("fire-basket", "prop", (0.8, 2.6, 0.8), (300, 90, 20), ground=0.0, pose="ground", anchors={"fire": (0, 2.06, 0)},
      solids=[solid((0, 1.1, 0), (0.17, 1.1, 0.17))])
@fitted
def fire_basket(b):
    """A stout post with its foot in stones, and an open iron basket of wood on its head."""
    if b.lod == 2:
        stick(b, [(0, -0.4, 0), (0, 1.72, 0)], 0.22, slot="post", n=3, caps=(False, False), key="post")
        b.grid([circle(0.16, 1.72, 4), circle(0.4, 2.26, 4), circle(0.05, 2.45, 4)], "iron", None, 0.7, 60, True)
        return
    stick(b, [(0, -0.4, 0), (0.015, 0.8, 0.01), (0, 1.72, 0)] if b.lod == 0 else [(0, -0.4, 0), (0, 1.72, 0)], 0.24, slot="post", n=b.pick(7, 5, 3), taper=0.78, caps=(False, True), key="post")
    prof = lambda t: (mix(0.16, 0.4, t ** 0.7), mix(1.72, 2.26, t))
    n = b.pick(8, 6, 4)
    if b.lod < 2:
        for k in range(n):
            a = TAU * k / n
            ts = (0.0, 0.4, 1.0) if b.lod == 0 else (0.0, 1.0)
            path = [(q * math.sin(a), y, q * math.cos(a)) for q, y in map(prof, ts)]
            stick(b, path, 0.035, 0.02, slot="iron", n=3 if b.lod else 4, caps=(False, b.lod == 0), key=f"rib{k}", up=(math.cos(a), 0, -math.sin(a)))
        for t in ((0.3, 1.0) if b.lod == 0 else (1.0,)):
            q, y = prof(t)
            h = 0.03
            b.grid([circle(q + 0.012, y - h, n), circle(q + 0.016, y + h, n)], "iron", None, 1.05, 60, True)
            b.grid([circle(q - 0.012, y - h, n), circle(q - 0.008, y + h, n)], "iron", None, 0.7, 60, True, flip=True)
    else:
        b.grid([circle(*prof(0.0), 4), circle(*prof(1.0), 4)], "iron", None, 0.9, 60, True)
    b.grid([circle(0.17, 1.75, b.pick(7, 5, 3)), circle(0.05, 1.7, b.pick(7, 5, 3))], "iron", None, 0.7, 60, True)
    b.grid([circle(0.3, 2.06, b.pick(7, 5, 3)), circle(0.01, 2.14, b.pick(7, 5, 3))], "post", None, CHAR * 0.7, 60, True)
    if b.lod < 2:
        r = b.rng("wood")
        for k in range(b.pick(6, 3, 0)):
            a = TAU * (k + r.uniform(-0.2, 0.2)) / b.pick(6, 3, 1)
            lo, hi = r.uniform(0.2, 0.3), r.uniform(-0.1, 0.16)
            stick(b, [(lo * math.sin(a), 1.98, lo * math.cos(a)), (hi * math.sin(a + 0.5), r.uniform(2.3, 2.48), hi * math.cos(a + 0.5))], r.uniform(0.08, 0.12), slot="post", n=4, taper=0.75, caps=(False, True),
                  tone=lambda x, y, z: mix(0.8, CHAR, min(1, max(0, (y - 2.0) / 0.3))), key=f"billet{k}")
    if b.lod == 0:
        r = b.rng("foot")
        for k in range(6):
            a = TAU * (k + r.uniform(-0.15, 0.15)) / 6
            with b.at((0.24 * math.sin(a), 0, 0.24 * math.cos(a)), ry=a):
                hewn(b, (0, -0.1, 0), (0.23, r.uniform(0.2, 0.3), 0.18), "stone", f"f{k}", 0.04, 0.02, 0.95, 0.85)
    else:
        b.lathe([(0.34, -0.05), (0.18, 0.18)], b.pick(6, 5, 3), "stone")
