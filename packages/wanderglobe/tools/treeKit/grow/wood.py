"""The skin of the wood. Blender joins the bole, the leader and the limbs into one smooth body, so
that a limb grows out of the trunk instead of standing in it, and thins that body to a budget. The
thin branches are plain tubes beside it."""

import numpy as np

from .curves import Curve, smooth, unit
from .skeleton import bole_radius

#: The body's grain in meters when it is joined, before it is thinned.
VOXEL = 0.055
#: The body reaches this far under the foot, so that a slope never shows its end.
BELOW = 0.9
#: How much more an error on the bole counts than one on the limbs when the body is thinned: near, middle.
EYE_KEEPS = (0.4, 0.45)
#: What a corner of the wood carries; `grain` is how much of the bark's paint it shows.
PARTS = ("pos", "nrm", "uv", "bone", "share", "rad", "grain")


def frame(dirs):
    """Two axes across a curve at each sample, carried along it without a twist."""
    a = np.zeros_like(dirs)
    a0 = np.cross(dirs[0], [0, 0, 1.0])
    if np.linalg.norm(a0) < 1e-3:
        a0 = np.cross(dirs[0], [1.0, 0, 0])
    a[0] = unit(a0)
    for i in range(1, len(dirs)):
        a[i] = unit(a[i - 1] - dirs[i] * float(a[i - 1] @ dirs[i]))
    return a, np.cross(dirs, a)


def tube(points, dirs, radii, sides, cap=True):
    """Vertices and faces of a closed tube; `radii` is one a ring, or one a vertex of a ring."""
    a, b = frame(dirs)
    th = np.arange(sides) / sides * 2 * np.pi
    rad = np.asarray(radii, float)
    rad = np.repeat(rad[:, None], sides, 1) if rad.ndim == 1 else rad
    v = points[:, None] + rad[..., None] * (np.cos(th)[None, :, None] * a[:, None] + np.sin(th)[None, :, None] * b[:, None])
    n = len(points)
    faces = []
    for i in range(n - 1):
        for j in range(sides):
            k = (j + 1) % sides
            p, q = i * sides, (i + 1) * sides
            faces.append((p + j, p + k, q + k, q + j))
    if cap:
        faces.append(tuple(range(sides))[::-1])
        faces.append(tuple((n - 1) * sides + j for j in range(sides)))
    return v.reshape(-1, 3), faces


def body(tree):
    """The joined body before it is thinned: a Blender mesh object."""
    import bpy

    bpy.ops.wm.read_factory_settings(use_empty=True)
    verts, faces = [], []

    def add(v, f):
        o = len(verts)
        verts.extend(map(tuple, v))
        faces.extend(tuple(o + i for i in q) for q in f)

    bole = tree.bones[0]
    top = tree.habit.bole[-1][0]
    ys = np.linspace(-BELOW, top, 46)
    th = np.arange(48) / 48 * 2 * np.pi
    ring = np.stack([np.cos(th), np.zeros(48), np.sin(th)], 1)
    rows = []
    for y in ys:
        c = bole.curve.at(max(y, 0) / top)[0]
        rows.append(np.array([c[0], y, c[2]]) + ring * bole_radius(tree.habit, th, y)[:, None])
    # A rounded crotch over the fork.
    c = bole.curve.at(1)[0]
    for s in (0.35, 0.65, 0.85):
        rows.append(np.array([c[0], top + s * 0.55, c[2]]) + ring * bole_radius(tree.habit, th, top)[:, None] * np.sqrt(1 - s * s))
    n = len(rows)
    f = [(i * 48 + j, (i + 1) * 48 + j, (i + 1) * 48 + (j + 1) % 48, i * 48 + (j + 1) % 48) for i in range(n - 1) for j in range(48)]
    f += [tuple(range(48)), tuple((n - 1) * 48 + j for j in range(48))[::-1]]
    add(np.concatenate(rows), f)
    for bone in tree.bones:
        if bone.kind not in ("leader", "limb"):
            continue
        p, d, r = bone.curve.sample(26)
        # A collar where the limb leaves the trunk.
        s = np.linspace(0, bone.curve.length, 26)
        r = r * (1 + 0.32 * np.exp(-s / 0.75)) if bone.kind == "limb" else r
        add(*tube(p, d, r, 16))

    mesh = bpy.data.meshes.new("body")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    ob = bpy.data.objects.new("body", mesh)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    m = ob.modifiers.new("join", "REMESH")
    m.mode, m.voxel_size, m.adaptivity = "VOXEL", VOXEL, 0
    m = ob.modifiers.new("smooth", "SMOOTH")
    m.factor, m.iterations = 0.5, 7
    settle(ob)
    whole(ob)
    return ob


def whole(ob):
    """Drop what is not joined to the trunk: a limb's thin tip can break into crumbs when joined."""
    import bpy

    v, t, _ = arrays(ob)
    up = np.arange(len(v))
    while True:
        low = np.minimum.reduce([up[t[:, 0]], up[t[:, 1]], up[t[:, 2]]])
        new = up.copy()
        for k in range(3):
            np.minimum.at(new, t[:, k], low)
        new = new[new]
        if np.array_equal(new, up):
            break
        up = new
    keep = up == up[np.argmin(v[:, 1])]
    at = np.cumsum(keep) - 1
    me = bpy.data.meshes.new("body")
    me.from_pydata([tuple(p) for p in v[keep]], [], [tuple(map(int, at[f])) for f in t[keep[t[:, 0]]]])
    me.update()
    ob.data = me


def settle(ob):
    """Apply every modifier of an object to its mesh."""
    import bpy

    dg = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    ob.modifiers.clear()
    ob.data = mesh


def arrays(ob):
    """Vertices, triangles and vertex normals of an object's mesh."""
    me = ob.data
    me.calc_loop_triangles()
    v = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", v)
    t = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get("vertices", t)
    n = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("normal", n)
    return v.reshape(-1, 3).astype(float), t.reshape(-1, 3), n.reshape(-1, 3).astype(float)


def thin(ob, triangles, eye, keeps):
    """A copy of the body with about `triangles` triangles over the ground. Up to the height `eye`,
    where a walker sees it close, it keeps more of them: there it is thinned at a larger girth, so
    that the same error counts for more."""
    import bpy

    def girth(y):
        return 1 + keeps * (1 - smooth(eye - 0.6, eye + 1.0, y))[:, None] * np.array([1.0, 0, 1.0])

    v, t, _ = arrays(ob)
    v = v * girth(v[:, 1])
    goal = triangles
    for _ in range(4):
        me = bpy.data.meshes.new("thin")
        me.from_pydata([tuple(p) for p in v], [], [tuple(map(int, f)) for f in t])
        ob2 = bpy.data.objects.new("thin", me)
        bpy.context.scene.collection.objects.link(ob2)
        m = ob2.modifiers.new("thin", "DECIMATE")
        m.ratio = goal / len(t)
        m.use_collapse_triangulate = True
        bpy.context.view_layer.update()
        settle(ob2)
        tv, tt, _ = arrays(ob2)
        tv = tv / girth(tv[:, 1])
        bpy.data.objects.remove(ob2)
        # The end under the ground is never seen.
        tt = tt[~np.all(tv[tt][..., 1] < -BELOW * 0.72, axis=1)]
        if len(tt) <= triangles:
            return tv, tt
        goal = goal * triangles / len(tt) * 0.985
    return tv, tt


def between(lines, point, soft=0.4):
    """How far a point is from where two limbs' barks meet: 0 there, 1 from `soft` meters on."""
    d = []
    for c in lines.values():
        p, _, r = c.sample(40)
        d.append(float(np.min(np.linalg.norm(p - point, axis=1) - r)))
    a, b = sorted(d)[:2]
    x = min((b - a) / soft, 1)
    return x * x * (3 - 2 * x)


def nearest(lines, point):
    """Which curve a point of the skin belongs to: the one whose surface lies nearest."""
    best = None
    for i, c in lines.items():
        p, _, r = c.sample(40)
        d = float(np.min(np.linalg.norm(p - point, axis=1) - r))
        if best is None or d < best[0]:
            best = (d, i)
    return best[1]


def skin(tree, ob, form):
    """The thinned body as triangle corners with bark coordinates: a dict of arrays."""
    from mathutils.bvhtree import BVHTree

    triangles = tree.habit.skin[form]
    v, t, n = arrays(ob)
    bvh = BVHTree.FromPolygons([tuple(p) for p in v], [tuple(map(int, f)) for f in t], epsilon=0.0)
    fn = unit(np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]))
    tv, tt = thin(ob, triangles, tree.habit.bole[-1][0], EYE_KEEPS[form])
    nrm = np.zeros_like(tv)
    for i, p in enumerate(tv):
        on, _, f, _ = bvh.find_nearest(tuple(p))
        c = v[t[f]]
        w = 1 / np.maximum(np.linalg.norm(c - p, axis=1), 1e-4)
        nrm[i] = unit((n[t[f]] * w[:, None]).sum(0) + fn[f] * 1e-3)
        # Thinning sets the corners outside the body to keep its volume, and fills a waist. Back on
        # the body, few corners show the girth that many do.
        if form == 1:
            tv[i] = np.array(on)
    # The leader carries the bole on, so its bark does too.
    a, b = tree.bones[0].curve, tree.bones[1].curve
    lines = {0: Curve(np.concatenate([a.p, b.p[1:]]), np.concatenate([a.r, b.r[1:]]))}
    lines.update({i: b.curve for i, b in enumerate(tree.bones) if b.kind == "limb"})
    out = {k: [] for k in PARTS}
    curves = {}
    clear = [between(lines, q) for q in tv]
    for i, c in lines.items():
        p, d, _ = c.sample(60)
        curves[i] = (p, d, *frame(d))
    for f in tt:
        mid = tv[f].mean(0)
        b = nearest(lines, mid)
        p, d, a1, a2 = curves[b]
        c = lines[b]
        us, vs, ss = [], [], []
        for q in tv[f]:
            k = int(np.argmin(np.linalg.norm(p - q, axis=1)))
            lean = float((q - p[k]) @ d[k])
            w = q - p[k]
            us.append(np.arctan2(w @ a2[k], w @ a1[k]) / (2 * np.pi))
            vs.append(k / 59 * c.length + lean)
            ss.append(np.clip(vs[-1] / c.length, 0, 1))
        # The bark wraps once round: a triangle over the seam runs on past 1.
        us = [u + round(us[0] - u) for u in us]
        low = np.floor(min(us))
        for q, u, w, s in zip(f, us, vs, ss):
            out["pos"].append(tv[q])
            out["nrm"].append(nrm[q])
            out["uv"].append((u - low, w))
            out["bone"].append(b)
            out["share"].append(s)
            out["rad"].append(c.at(s)[2])
            out["grain"].append(clear[q])
    return {k: np.array(x) for k, x in out.items()}, bvh


def branches(tree, sides=3, segs=2):
    """The thin branches as tubes, in the skin's form."""
    out = {k: [] for k in PARTS}
    for i, bone in enumerate(tree.bones):
        if bone.kind != "branch":
            continue
        p, d, r = bone.curve.sample(segs + 1)
        a, b = frame(d)
        for k in range(segs):
            for j in range(sides):
                quad = []
                for kk, jj in ((k, j), (k + 1, j), (k + 1, j + 1), (k, j + 1)):
                    th = 2 * np.pi * jj / sides
                    n = np.cos(th) * a[kk] + np.sin(th) * b[kk]
                    # Three sides stand a little proud, so that the branch keeps its thickness.
                    quad.append((p[kk] + n * r[kk] * 1.2, n, (jj / sides, kk / segs * bone.curve.length), kk / segs, r[kk]))
                for tri in ((0, 1, 2), (0, 2, 3)):
                    for c in tri:
                        q = quad[c]
                        out["pos"].append(q[0])
                        out["nrm"].append(q[1])
                        out["uv"].append(q[2])
                        out["bone"].append(i)
                        out["share"].append(q[3])
                        out["rad"].append(q[4])
                        out["grain"].append(1.0)
    return {k: np.array(x) for k, x in out.items()}


def join(*parts):
    return {k: np.concatenate([p[k] for p in parts if len(p["pos"])]) for k in parts[0]}
