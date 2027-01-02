"""The mesh builder: a part is a function that adds islands (beams, sheets, stones) to a Builder.

Everything is authored in the PART FRAME of kitManifest.ts, in meters: +x along the wall, +y up,
+z outward. The same function runs once per LOD; `b.lod` and `b.pick()` say which. Noise and
random numbers are keyed by name, so all three LODs draw the same wobble.
"""

import math
import random
from contextlib import contextmanager

import numpy as np

# The vertex color of an untouched face. The engine divides it out: albedo = tint * color / NEUTRAL.
NEUTRAL = 0.8
# The wall grid (m).
BAY = 2.4
# Slots whose texture is boards: the grain runs along u, one board is 0.2 m of v.
TIMBER = {"post", "board", "paint"}
# The family modules of the kit that is built (`parts.load`).
FAMILIES = set()
SLOTS = (
    "post", "board", "plaster", "stone", "thatch", "ridge", "shingle", "turf",
    "paint", "iron", "pane", "cloth", "canvas", "leaf", "earth",
)


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t


def lerp_table(table, x):
    """Linear interpolation in [(x, y), ...], held at both ends."""
    if x <= table[0][0]:
        return table[0][1]
    for (x0, y0), (x1, y1) in zip(table, table[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return table[-1][1]


def span(a, b, n):
    """n + 1 even stations from a to b."""
    return [a + (b - a) * i / n for i in range(n + 1)]


def _hash(*ints):
    h = 2166136261
    for k in ints:
        h = ((h ^ (k & 0xFFFFFFFF)) * 16777619) & 0xFFFFFFFF
        h ^= h >> 13
        h = (h * 0x5BD1E995) & 0xFFFFFFFF
        h ^= h >> 15
    return h / 4294967296.0


def basket_arch(half, spring, crown, n):
    """A three-centered (basket) arch as n + 1 points (x, y), from the left springing to the right.

    `half` is half the span, `spring` and `crown` the heights of the springing and the crown.
    """
    rise = crown - spring
    r = rise * 0.72  # the two small circles at the haunches
    # The large circle is centered below and touches both small ones.
    a = half - r
    k = rise - r
    big = (a * a + k * k) / (2 * k) + r if k > 1e-6 else half
    theta = math.atan2(a, big - rise)  # half angle of the large arc
    arc_small = r * (math.pi / 2 - theta)
    arc_big = big * theta
    pts = []
    for i in range(n + 1):
        s = (arc_small + arc_big) * (2 * i / n - 1)
        side = -1 if s < 0 else 1
        s = abs(s)
        if s <= arc_big:
            t = s / big
            x, y = big * math.sin(t), crown - big + big * math.cos(t)
        else:
            t = theta + (s - arc_big) / r
            x, y = a + r * math.sin(t), spring + r * math.cos(t)
        pts.append((side * x, y))
    return pts


def segment_arch(half, spring, crown, n):
    """A flat arch of one circle, as basket_arch."""
    rise = crown - spring
    r = (half * half + rise * rise) / (2 * rise)
    t = math.asin(half / r)
    return [(r * math.sin(a), crown - r + r * math.cos(a)) for a in span(-t, t, n)]


# ---- The painted stone texture's own joints (hash2, blockStarts of materialKit.ts) --------------


def _hash2(x, y, salt):
    m = 0xFFFFFFFF
    h = ((x * 0x27D4EB2D) & m) ^ ((y * 0x165667B1) & m) ^ salt
    h = ((h ^ (h >> 15)) * 0x85EBCA6B) & m
    h = ((h ^ (h >> 13)) * 0xC2B2AE35) & m
    return h ^ (h >> 16)


def painted_blocks(row):
    """Joints (u, m, over 2.4 m) of course `row` (0..7, each 0.3 m high) in the engine's stone
    texture. Stones modeled on them fall on the painted ones instead of crossing them."""
    row %= 8
    n = 3 + _hash2(row, 1, 43) % 3
    at = _hash2(row, 2, 43) / 4294967296.0 * BAY
    w = [0.6 + _hash2(row, 10 + k, 43) / 4294967296.0 for k in range(n)]
    out = []
    for k in range(n):
        out.append(at % BAY)
        at += w[k] / sum(w) * BAY
    return sorted(out)


def block_on(u, v):
    """The painted stone under a point of a stone face, whole: (u0, u1, v0, v1) in the texture's
    meters. A raised stone that keeps to it reads as laid in its course and not as stuck on."""
    row = math.floor(v / 0.3)
    xs = painted_blocks(row)
    base = math.floor((u - xs[0]) / BAY) * BAY
    xs = [base + x for x in xs] + [base + xs[0] + BAY]
    for a, c in zip(xs, xs[1:]):
        if a <= u < c:
            return a, c, row * 0.3, row * 0.3 + 0.3
    return xs[-2], xs[-1], row * 0.3, row * 0.3 + 0.3


def painted_block(r, wide=0.6):
    """One whole painted stone at least `wide` m across: (u0, u1, v0), joints left out. Give a big
    modeled stone this patch, so that no painted joint crosses it."""
    out = []
    for row in range(8):
        xs = painted_blocks(row)
        for a, c in zip(xs, xs[1:]):
            if c - a >= wide:
                out.append((a + 0.03, c - 0.03, row * 0.3))
    return r.choice(out)


# Boards of the painted timber that run the whole 2.4 m without a butt joint: (u of the joint, v).
PLANKS = [(_hash2(k, 2, 61) / 4294967296.0 * BAY, k * 0.2) for k in range(12) if _hash2(k, 1, 61) % 2 == 0]
PLANK_RUN = BAY - 0.06


# ---- The builder --------------------------------------------------------------------------------


class Island:
    """A run of faces that share one slot and smooth into each other below the crease angle."""

    __slots__ = ("verts", "tris", "uvs", "slot", "crease", "tones", "ao", "groups")

    def __init__(self, verts, tris, uvs, slot, crease, tones, ao, groups):
        self.verts, self.tris, self.uvs, self.groups = verts, tris, uvs, groups
        self.slot, self.crease, self.tones, self.ao = slot, crease, tones, ao


class Builder:
    def __init__(self, pid, lod, size):
        self.id, self.lod, self.size = pid, lod, size
        self.islands = []
        self._m = np.eye(4)

    # -- choices, randomness -----------------------------------------------------------------

    def pick(self, a, b, c):
        """A value per LOD."""
        return (a, b, c)[self.lod]

    def segs(self, length, at0=0.6, at1=1.2):
        """Cuts along a long axis, so the part bends with its house: every 0.6, 1.2 m, none."""
        if self.lod == 2:
            return 1
        return max(1, math.ceil(length / (at0 if self.lod == 0 else at1) - 1e-6))

    def rng(self, key):
        """A stream of its own per part and key, the same at every LOD."""
        return random.Random(f"{self.id}/{key}")

    def noise(self, key, x, y=0.0, z=0.0, cell=0.6):
        """Smooth value noise in [-1, 1], features of about `cell` m."""
        salt = int(_hash(*map(ord, f"{self.id}/{key}")) * 4294967295)
        qs = [x / cell, y / cell, z / cell]
        base = [math.floor(q) for q in qs]
        f = [(q - i) * (q - i) * (3 - 2 * (q - i)) for q, i in zip(qs, base)]
        out = 0.0
        for c in range(8):
            o = (c & 1, c >> 1 & 1, c >> 2 & 1)
            w = 1.0
            for k in range(3):
                w *= f[k] if o[k] else 1 - f[k]
            if w:
                out += w * _hash(base[0] + o[0], base[1] + o[1], base[2] + o[2], salt)
        return out * 2 - 1

    def joint(self, x, fade=0.3):
        """0 at the module joints x = ±size/2, 1 further in: multiply wobble by it."""
        return smooth(0, fade, self.size[0] / 2 - abs(x))

    @contextmanager
    def at(self, pos=(0, 0, 0), rx=0.0, ry=0.0, rz=0.0, scale=(1, 1, 1)):
        """Place what is built inside: scale, then turn about x, y and z (rad), then move."""
        cx, sx, cy, sy, cz, sz = (f(a) for a in (rx, ry, rz) for f in (math.cos, math.sin))
        r = (
            np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
            @ np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
            @ np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
        )
        m = np.eye(4)
        m[:3, :3] = r @ np.diag(scale)
        m[:3, 3] = pos
        old, self._m = self._m, self._m @ m
        try:
            yield self
        finally:
            self._m = old

    def plank(self, key, length):
        """uv(along, across 0..1) on one painted board without its butt joints, for a timber
        `length` m long: longer ones stretch the grain."""
        r = self.rng(f"plank{key}")
        u, v = r.choice(PLANKS)
        k = min(1.0, PLANK_RUN / max(length, 1e-6))
        u += 0.03 + r.random() * (PLANK_RUN - length * k)
        return lambda along, across: (u + along * k, v + 0.016 + 0.168 * min(1.0, max(0.0, across)))

    # -- islands -----------------------------------------------------------------------------

    def add(self, verts, tris, uvs, slot, tone=1.0, crease=50.0, ao=1.0, groups=None):
        """Raw faces: verts (n, 3), tris of indices (counterclockwise from outside), uvs per vertex.

        `tone` multiplies the neutral color: a number, an (r, g, b), or a function of the vertex
        (x, y, z) in the part's frame. `ao` is how much of the baked occlusion to take (0..1).
        `groups` numbers the face each triangle belongs to, so that a folded quad shades as one.
        """
        assert slot in SLOTS, slot
        verts = np.asarray(verts, float).reshape(-1, 3)
        verts = verts @ self._m[:3, :3].T + self._m[:3, 3]
        uvs = np.asarray(uvs, float).reshape(-1, 2)
        keep, faces = [], []
        for n, t in enumerate(tris):
            a, b, c = verts[t[0]], verts[t[1]], verts[t[2]]
            if np.linalg.norm(np.cross(b - a, c - a)) > 1e-7:
                keep.append(t)
                faces.append(groups[n] if groups else n)
        if np.linalg.det(self._m[:3, :3]) < 0:
            keep = [(a, c, b) for a, b, c in keep]
        tones = np.ones((len(verts), 3))
        for i, p in enumerate(verts):
            tones[i] = np.asarray(tone(*p) if callable(tone) else tone, float) * np.ones(3)
        self.islands.append(Island(verts, np.asarray(keep, int).reshape(-1, 3), uvs, slot, crease, tones, ao, np.asarray(faces, int)))

    def grid(self, rows, slot, uv=None, tone=1.0, crease=50.0, closed=False, flip=False, ao=1.0):
        """A sheet through rows[i][j]: rows go up (v), columns right (u), seen from outside.

        `uv(i, j, p)` overrides the default, which is arc length in meters both ways. `closed`
        joins the last column to the first.
        """
        P = np.asarray(rows, float)
        R, C = P.shape[:2]
        if uv is None:
            du = np.linalg.norm(np.diff(P, axis=1), axis=2).mean(axis=0)
            dv = np.linalg.norm(np.diff(P, axis=0), axis=2).mean(axis=1)
            U = np.concatenate([[0], np.cumsum(du)])
            V = np.concatenate([[0], np.cumsum(dv)])
            wrap = U[-1] + float(np.linalg.norm(P[:, 0] - P[:, -1], axis=1).mean())
            uv = lambda i, j, p: (U[j] if j < C else wrap, V[i])
        cols = C + 1 if closed else C  # the seam's vertices are doubled for their u
        verts, uvs = [], []
        for i in range(R):
            for j in range(cols):
                p = P[i, j % C]
                verts.append(p)
                uvs.append(uv(i, j, p))
        tris = []
        for i in range(R - 1):
            for j in range(cols - 1):
                a, b = i * cols + j, i * cols + j + 1
                d, c = a + cols, b + cols
                # The shorter diagonal keeps a bent quad's fold where the form folds.
                if np.linalg.norm(P[i, j % C] - P[i + 1, (j + 1) % C]) <= np.linalg.norm(
                    P[i, (j + 1) % C] - P[i + 1, j % C]
                ):
                    q = [(a, b, c), (a, c, d)]
                else:
                    q = [(a, b, d), (b, c, d)]
                tris += [(x, z, y) for x, y, z in q] if flip else q
        self.add(verts, tris, uvs, slot, tone, crease, ao, [k // 2 for k in range(len(tris))])

    def poly(self, pts, slot, uv=None, tone=1.0, crease=50.0, center=None, ao=1.0):
        """A convex polygon, counterclockwise from outside; `center` makes a fan round a point."""
        pts = [np.asarray(p, float) for p in pts]
        n = len(pts)
        if uv is None:
            nrm = np.cross(pts[1] - pts[0], pts[2] - pts[0])
            k = int(np.argmax(np.abs(nrm)))
            uv = lambda p: ((p[2], p[1]), (p[0], p[2]), (p[0], p[1]))[k]
        if center is not None:
            tris = [(i, (i + 1) % n, n) for i in range(n)]
            pts = pts + [np.asarray(center, float)]
        else:
            tris = [(0, i, i + 1) for i in range(1, n - 1)]
        self.add(pts, tris, [uv(p) for p in pts], slot, tone, crease, ao, None if center is not None else [0] * len(tris))

    def sweep(self, path, profile, slot, up=(0, 0, 1), closed=True, caps=(True, True), tone=1.0,
              crease=50.0, uv0=None, ao=1.0, cap_slot=None, key=None):
        """Sweep a cross-section along a path of 3D points.

        `profile` is a list of (a, b), counterclockwise with b toward `up` and a to the side
        (up x path), or a function of (t in 0..1, index) that returns one. Sections stand on the
        bisectors of the path's corners, so a bent beam keeps its width. On timber the whole
        section lies on one painted board, so no painted seam runs along a beam.
        """
        path = [np.asarray(p, float) for p in path]
        n = len(path)
        lens = [0.0]
        for p, q in zip(path, path[1:]):
            lens.append(lens[-1] + float(np.linalg.norm(q - p)))
        up = np.asarray(up, float)
        rows, width = [], 0.0
        for i, p in enumerate(path):
            d0 = path[i] - path[i - 1] if i else path[1] - path[0]
            d1 = path[i + 1] - path[i] if i < n - 1 else d0
            d0, d1 = d0 / np.linalg.norm(d0), d1 / np.linalg.norm(d1)
            t = d0 + d1
            t /= np.linalg.norm(t)
            side = np.cross(up, t)
            side /= np.linalg.norm(side)
            top = np.cross(t, side)
            stretch = 1 / max(0.5, float(t @ d1))
            # Only the direction in the bend's own plane widens at a miter.
            bend = d1 - d0
            ka = stretch if abs(float(bend @ side)) > abs(float(bend @ top)) else 1.0
            kb = stretch if ka == 1.0 else 1.0
            prof = profile(lens[i] / lens[-1], i) if callable(profile) else profile
            rows.append([p + side * a * ka + top * b * kb for a, b in prof])
            width = max(width, sum(math.dist(prof[k], prof[k - 1]) for k in range(0 if closed else 1, len(prof))))
        arr = np.asarray(rows)
        around = [0.0]
        m = len(rows[0])
        for j in range(1, m + (1 if closed else 0)):
            around.append(around[-1] + float(np.linalg.norm(arr[:, j % m] - arr[:, j - 1], axis=1).mean()))
        if slot in TIMBER:
            board = self.plank(key or f"sweep{len(self.islands)}", lens[-1])
            uv = lambda i, j, p: board(lens[i], around[j] / around[-1])
            uv0 = board(0, 0)
        else:
            uv0 = uv0 or (0.0, 0.0)
            uv = lambda i, j, p: (uv0[0] + lens[i], uv0[1] + around[j])
        self.grid(rows, slot, uv, tone, crease, closed, ao=ao)
        for end, on in enumerate(caps):
            if on:
                ring = rows[-1] if end else rows[0][::-1]
                o = np.mean(ring, axis=0)
                e0 = ring[1] - ring[0]
                e0 = e0 / max(np.linalg.norm(e0), 1e-9)
                nr = np.cross(e0, ring[2] - ring[0])
                e1 = np.cross(nr / max(np.linalg.norm(nr), 1e-9), e0)
                v0 = uv0[1] + 0.1
                cuv = lambda p: (uv0[0] + float((p - o) @ e0), v0 + float((p - o) @ e1) * 0.4)
                self.poly(ring, cap_slot or slot, cuv, tone, crease, ao=ao)

    def beam(self, a, b, w, h, slot="post", up=(0, 1, 0), chamfer=0.03, segs=None, wobble=0.0,
             caps=(True, True), tone=1.0, bow=0.0, taper=1.0, key=None):
        """A hewn beam from a to b, `w` to the side and `h` along `up`, with chamfered arrises.

        `bow` lifts its middle toward `up`, `taper` scales the section at b, `wobble` is in m.
        """
        a, b = np.asarray(a, float), np.asarray(b, float)
        n = segs or self.segs(float(np.linalg.norm(b - a)))
        u = np.asarray(up, float)
        key = key or f"beam{len(self.islands)}"
        path = []
        for i in range(n + 1):
            t = i / n
            p = a + (b - a) * t + u * bow * 4 * t * (1 - t)
            if 0 < i < n and wobble:
                p = p + np.array([self.noise(key + c, *p) * wobble for c in "xyz"])
            path.append(p)
        c = min(chamfer, w * 0.35, h * 0.35)
        ring = section(w, h, c if self.lod == 0 else 0)
        prof = lambda t, i: [(x * mix(1, taper, t), y * mix(1, taper, t)) for x, y in ring]
        self.sweep(path, prof, slot, u, True, caps, tone, key=key)

    def rib(self, path, width, z0, z1, slot="post", bevel=0.045, caps=(False, False), tone=1.0,
            lower=True, upper=True, wobble=0.012, key=None, fix=None):
        """A timber proud of a wall: a front from z1 with hewn, sloping edges back to z0.

        `path` is (x, y) points on the wall. `upper` is the edge to the left of the path's
        direction (above it, for a path toward +x), `lower` the other; leave out a hidden one.
        `width` may be a function of t. The front and edges wobble by `wobble` m, which fades
        out at the module joints; `fix` replaces that fade.
        """
        key = key or f"rib{len(self.islands)}"
        fade = fix or (lambda x, y: self.joint(x))
        if self.lod == 2:
            wobble = 0

        def prof(t, i):
            x, y = path[i][0], path[i][1]
            w = (width(t) if callable(width) else width) / 2
            f = fade(x, y) * wobble
            up = w + self.noise(key + "u", x, y) * f
            lo = -w + self.noise(key + "l", x, y) * f
            z = z1 + self.noise(key + "z", x, y) * f * 0.7
            pts = [(up, z0)] if upper else []
            pts += [(up - (bevel if upper else 0), z), (lo + (bevel if lower else 0), z)]
            return pts + ([(lo, z0)] if lower else [])

        self.sweep([(x, y, 0) for x, y in path], prof, slot, (0, 0, 1), False, (False, False), tone, 58.0, key=key)
        # An end is closed by a small sloping face.
        for end, on in enumerate(caps):
            if on:
                i = len(path) - 1 if end else 0
                d = np.subtract(path[-1], path[-2]) if end else np.subtract(path[0], path[1])
                d = d / np.linalg.norm(d)
                q = prof(float(end), i)
                s = np.array([-d[1], d[0]]) * (1 if end else -1)
                o = np.asarray(path[i], float)
                pts = [(*(o + s * a), z) for a, z in q]
                self.poly(pts if end else pts[::-1], slot, None, tone)

    def stones(self, cells, place, slot="stone", height=0.05, inset=0.05, joint=0.0, uv0=(0, 0),
               spread=0.12, crease=62.0, key="stone", rough=0.012, tone=1.0, whole=False):
        """Stones laid in a face, each a hewn cushion: a raised front and sloping sides.

        `cells` are polygons (a, b), counterclockwise in the face, that share their corners;
        `place(a, b, h)` puts a face point at height h over the face into the part's frame. A
        corner given as (a, b, 'open') lies on a cut through the stone (a module joint): the side
        between two open corners is left out and the front runs on to it. `whole` paints each stone
        with one painted block; otherwise the texture runs through at (a, b) + uv0.
        """
        for n, cell in enumerate(cells):
            r = self.rng(f"{key}{n}")
            k = len(cell)
            open_ = [len(c) > 2 for c in cell]
            outer = [np.array(c[:2], float) for c in cell]
            mid = sum(outer) / k
            lift = height * (0.8 + 0.5 * r.random())
            inner, hs = [], []
            for i, p in enumerate(outer):
                # Move in along both neighboring sides, but not off a cut.
                e0, e1 = outer[i - 1] - p, outer[(i + 1) % k] - p
                e0, e1 = e0 / np.linalg.norm(e0), e1 / np.linalg.norm(e1)
                q = p.copy()
                j = r.uniform(0.8, 1.2)
                if open_[i]:
                    q += (e0 if open_[i - 1] else e1) * inset
                    hs.append(height)
                else:
                    q += (e0 + e1) * inset * j
                    hs.append(lift + r.uniform(-rough, rough))
                inner.append(q)
            t = tone * (1 + (r.random() - 0.5) * 2 * spread)
            warm = r.uniform(-0.03, 0.03)
            col = np.array([t * (1 + warm), t, t * (1 - warm)])
            f2 = [(*q, h) for q, h in zip(inner, hs)]
            b2 = [(*p, joint) for p in outer]
            verts = [place(*q) for q in f2] + [place(*q) for q in b2]
            uvs = [(uv0[0] + q[0], uv0[1] + q[1]) for q in f2 + b2]
            if whole:
                u0, u1, v0 = painted_block(r)
                lo, hi = np.min(outer, axis=0), np.max(outer, axis=0)
                fit = lambda q: (np.array(q[:2]) - lo) / (hi - lo)
                uvs = [(mix(u0, u1, fit(q)[0]), v0 + 0.03 + 0.24 * fit(q)[1]) for q in f2 + b2]
            tris = [(0, i, i + 1) for i in range(1, k - 1)]
            groups = [0] * len(tris)
            for i in range(k):
                j = (i + 1) % k
                if open_[i] and open_[j]:
                    continue
                tris += [(k + i, k + j, j), (k + i, j, i)]
                groups += [i + 1, i + 1]
            base = len(self.islands)
            self.add(verts, tris, uvs, slot, 1.0, crease, groups=groups)
            isl = self.islands[base]
            isl.tones[:k] = col * 1.04
            isl.tones[k:] = col * 0.86

    def lathe(self, profile, n, slot, center=(0, 0, 0), tone=1.0, crease=75.0, start=0.0, sweep=2 * math.pi, uv=None):
        """Turn (radius, y) points, from the foot up, round the y axis in n sides."""
        full = abs(sweep - 2 * math.pi) < 1e-6
        ang = [start + sweep * j / n for j in range(n if full else n + 1)]
        rows = [[(center[0] + r * math.sin(a), center[1] + y, center[2] + r * math.cos(a)) for a in ang] for r, y in profile]
        self.grid(rows, slot, uv, tone, crease, full)

    def box(self, at, size, slot, tone=1.0, chamfer=0.0, drop=(), key=None):
        """A box by its center and full sizes; `drop` names faces to leave out: -x +x -y +y -z +z."""
        x, y, z = (s / 2 for s in size)
        o = np.asarray(at, float)
        if chamfer and self.lod == 0:
            # Chamfered along its longest axis.
            ax = int(np.argmax(size))
            d = np.eye(3)[ax] * size[ax] / 2
            up = np.eye(3)[1 if ax != 1 else 2]
            side = 3 - ax - (1 if ax != 1 else 2)
            self.beam(o - d, o + d, size[side], size[1 if ax != 1 else 2], slot, up, chamfer, 1, tone=tone,
                      caps=("-xyz"[ax + 1] not in drop, True))
            return
        faces = {
            "+z": [(-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)],
            "-z": [(x, -y, -z), (-x, -y, -z), (-x, y, -z), (x, y, -z)],
            "+x": [(x, -y, z), (x, -y, -z), (x, y, -z), (x, y, z)],
            "-x": [(-x, -y, -z), (-x, -y, z), (-x, y, z), (-x, y, -z)],
            "+y": [(-x, y, z), (x, y, z), (x, y, -z), (-x, y, -z)],
            "-y": [(-x, -y, -z), (x, -y, -z), (x, -y, z), (-x, -y, z)],
        }
        for name, f in faces.items():
            if name not in drop:
                self.poly([o + np.array(p) for p in f], slot, None, tone)


def section(w, h, c):
    """A w x h rectangle, counterclockwise, with its corners cut by c."""
    x, y = w / 2, h / 2
    if c <= 0:
        return [(x, -y), (x, y), (-x, y), (-x, -y)]
    return [(x, -y + c), (x, y - c), (x - c, y), (-x + c, y), (-x, y - c), (-x, -y + c), (-x + c, -y), (x - c, -y)]


# ---- Finishing: normals, occlusion, welding -----------------------------------------------------


def corner_normals(isl):
    """A normal per triangle corner: faces round a vertex blend, by area and angle, below the crease."""
    V, T = isl.verts, isl.tris
    # Weld by position so that a doubled uv seam does not show as a crease.
    ids, weld = {}, np.zeros(len(V), int)
    for i, p in enumerate(np.round(V, 5) + 0.0):
        weld[i] = ids.setdefault(tuple(p), len(ids))
    cr = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
    area = np.linalg.norm(cr, axis=1)
    fn = np.zeros_like(cr)
    for g in np.unique(isl.groups):
        m = isl.groups == g
        total = cr[m].sum(axis=0)
        fn[m] = total / np.linalg.norm(total)
    round_ = {}
    for f, t in enumerate(T):
        for c in range(3):
            p, q, r = V[t[c]], V[t[(c + 1) % 3]], V[t[(c + 2) % 3]]
            e0, e1 = q - p, r - p
            ang = math.acos(max(-1, min(1, float(e0 @ e1) / (np.linalg.norm(e0) * np.linalg.norm(e1)))))
            round_.setdefault(weld[t[c]], []).append((f, ang * area[f]))
    limit = math.cos(math.radians(isl.crease))
    out = np.zeros((len(T), 3, 3))
    for f, t in enumerate(T):
        for c in range(3):
            n = np.zeros(3)
            for g, w in round_[weld[t[c]]]:
                if fn[g] @ fn[f] >= limit:
                    n += fn[g] * w
            out[f, c] = n / np.linalg.norm(n)
    return out


def _directions(n):
    """n cosine-weighted directions round +z, on a sunflower spiral."""
    out = []
    for i in range(n):
        r = math.sqrt((i + 0.5) / n)
        a = i * 2.399963229728653
        out.append((r * math.cos(a), r * math.sin(a), math.sqrt(max(0.0, 1 - r * r))))
    return np.array(out)


RAYS = _directions(56)


def bake(b, tile=False, ground=None, reach=0.7, floor=0.34, extra=None):
    """Finish a builder's islands into per-corner arrays with ambient occlusion in the color.

    `tile` repeats the part on both sides so that the joints carry no dark seam. `ground` puts a
    floor at that height under it. `extra` is occluding geometry that is not drawn: (verts, tris).
    Corners buried in another island take the mean of their face's free corners, so a hidden end
    does not smear darkness along a beam.
    """
    import bpy  # noqa: F401  (gives mathutils when Blender is a Python module)
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree

    vs, fs = [], []

    def occlude(V, T):
        o = len(vs)
        vs.extend(map(tuple, V))
        fs.extend(tuple(int(i) + o for i in t) for t in T)

    for isl in b.islands:
        for dx in (-b.size[0], 0, b.size[0]) if tile else (0,):
            occlude(isl.verts + np.array([dx, 0, 0]), isl.tris)
    if ground is not None:
        g = [(-20, ground, -20), (20, ground, -20), (20, ground, 20), (-20, ground, 20)]
        occlude(np.array(g, float), [(0, 2, 1), (0, 3, 2)])
    if extra:
        occlude(*extra)
    tree = BVHTree.FromPolygons(vs, fs)

    faces = {k: [] for k in ("pos", "nrm", "uv", "col", "slot")}
    for isl in b.islands:
        N = corner_normals(isl)
        cache = {}
        middle = {g: isl.verts[isl.tris[isl.groups == g]].reshape(-1, 3).mean(axis=0) for g in np.unique(isl.groups)}
        ao = np.ones((len(isl.tris), 3))
        for f, t in enumerate(isl.tris):
            for c in range(3):
                p, n = isl.verts[t[c]], N[f, c]
                key = (*np.round(p, 4), *np.round(n, 2))
                if key not in cache:
                    h = np.array([0, 1, 0]) if abs(n[1]) < 0.9 else np.array([1, 0, 0])
                    x = np.cross(h, n)
                    x /= np.linalg.norm(x)
                    y = np.cross(n, x)
                    # A little toward the face's middle, so a corner in a joint is not all dark.
                    m = middle[isl.groups[f]]
                    o = Vector(p + n * 0.012 + (m - p) * 0.06)
                    hit = back = 0.0
                    for d in RAYS @ np.array([x, y, n]):
                        _, nn, _, dist = tree.ray_cast(o, Vector(d), reach)
                        if dist is not None:
                            hit += 1 - 0.5 * dist / reach
                            back += nn.dot(Vector(d)) > 0
                    cache[key] = -1.0 if back > 0.45 * len(RAYS) else 1 - hit / len(RAYS)
                ao[f, c] = cache[key]
        free = ao[ao >= 0]
        mean = float(free.mean()) if len(free) else 0.4
        for f in range(len(ao)):
            ok = ao[f][ao[f] >= 0]
            ao[f][ao[f] < 0] = float(ok.mean()) if len(ok) else mean
        # Lift the bake's middle: 1 is an open plane, `floor` a closed joint.
        k = floor + (1 - floor) * np.clip(ao, 0, 1) ** 0.85
        k = 1 - (1 - k) * isl.ao
        for f, t in enumerate(isl.tris):
            faces["pos"].append(isl.verts[t])
            faces["nrm"].append(N[f])
            faces["uv"].append(isl.uvs[t])
            faces["col"].append(isl.tones[t] * k[f][:, None] * NEUTRAL)
            faces["slot"].append(isl.slot)
    out = {k: np.array(faces[k]) for k in ("pos", "nrm", "uv", "col")}
    out["slot"] = faces["slot"]
    return out


def slot_means(mesh):
    """The mean color per slot, by area and by how open it lies: about what a viewer sees."""
    e = mesh["pos"]
    area = np.linalg.norm(np.cross(e[:, 1] - e[:, 0], e[:, 2] - e[:, 0]), axis=1)
    out = {}
    for s in sorted(set(mesh["slot"])):
        m = np.array([x == s for x in mesh["slot"]])
        c = mesh["col"][m].mean(axis=1)
        w = area[m] * c.mean(axis=1)
        out[s] = (c * w[:, None]).sum(axis=0) / w.sum()
    return out


def match_means(mesh, target):
    """Scale a lower LOD's slots to LOD 0's means, so a switch does not change its brightness."""
    have = slot_means(mesh)
    for f, s in enumerate(mesh["slot"]):
        if s in target:
            mesh["col"][f] *= target[s] / have[s]


# ---- The registry -------------------------------------------------------------------------------

PARTS = {}


class Part:
    def __init__(self, fn, **k):
        self.fn = fn
        self.__dict__.update(k)

    def build(self, lod):
        b = Builder(self.id, lod, self.size)
        self.fn(b)
        return bake(b, self.tile, self.ground)


def part(pid, cls, size, budget, anchors=None, solids=None, opening=None, tile=False, ground=None, pose="wall", roofs=None, masses=None):
    """Register a part. `budget` is triangles per LOD (up to 1.5 times is let through).

    `tile`: its copies stand side by side along x. `ground`: the height of the ground it stands
    on, for the occlusion only. `pose` is for the contact sheet: wall, roof:<degrees>, ridge,
    ground, top. `masses`: the leaves it bears, as (x, y, z, radius, half height) each, which the
    game draws as the forest's.
    """

    def wrap(fn):
        # A family of another kit that one of this kit's only borrows a shape from adds no parts.
        if FAMILIES and fn.__module__.split(".parts.")[-1] not in FAMILIES:
            return fn
        assert pid not in PARTS, f"two parts named {pid}"
        PARTS[pid] = Part(
            fn, id=pid, cls=cls, size=tuple(map(float, size)), budget=budget, anchors=anchors or {},
            solids=solids or [], opening=opening, tile=tile, ground=ground, pose=pose, roofs=roofs or [], masses=masses or [],
            family=fn.__module__.rsplit(".", 1)[-1],
        )
        return fn

    return wrap


def roof(point, s, t, thick=0.35):
    """A slab of roof for what meets it (`roofs.ts`): of the surface `point(s, t)`, t up the slope,
    the patch between the two values of each, its top the plane that lies nearest."""
    sm, tm = sum(s) / 2, sum(t) / 2
    along = [b - a for a, b in zip(point(s[0], tm), point(s[1], tm))]
    up = [b - a for a, b in zip(point(sm, t[0]), point(sm, t[1]))]
    det = along[0] * up[2] - along[2] * up[0]
    gx, gz = (along[1] * up[2] - along[2] * up[1]) / det, (along[0] * up[1] - along[1] * up[0]) / det
    fall = math.hypot(gx, gz)
    dx, dz = -gx / fall, -gz / fall
    c, lo, hi = point(sm, tm), point(sm, t[0]), point(sm, t[1])
    return {"at": [(lo[0] + hi[0]) / 2, (2 * c[1] + lo[1] + hi[1]) / 4, (lo[2] + hi[2]) / 2], "down": [dx, dz],
            "half": [abs(up[0] * dx + up[2] * dz) / 2, abs(along[2] * dx - along[0] * dz) / 2], "fall": fall, "thick": thick}


def solid(at, half, kind="block", turn=0.0):
    """`turn` (rad) about +y, as `ry` turns a shape."""
    return {"at": list(at), "half": list(half), "kind": kind, **({"turn": turn} if turn else {})}
