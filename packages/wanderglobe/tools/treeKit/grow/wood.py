"""The skin of the wood. Blender joins the bole, the leader and the limbs into one smooth body, so
that a limb grows out of the trunk instead of standing in it, and thins that body to a budget. The
thin branches are plain tubes beside it."""

import numpy as np

from .curves import Curve, smooth, unit
from .skeleton import bole_radius

#: The body reaches this far under the foot, so that a slope never shows its end.
BELOW = 0.9
#: How much more an error on the bole counts than one on the limbs when the body is thinned: near, middle.
EYE_KEEPS = (0.5, 0.45)
#: The least of the bark's paint where two limbs' barks meet.
SEAM = 0.15
#: How much nearer a limb's bark must be to take a face from the bole, as a share of the limb's girth:
#: the bole's bark runs up into the crotch, and the limb's begins where it is a limb.
COLLAR = 0.35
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
    dome = min(0.55, tree.habit.bole[-1][1] * 0.7)
    for s in (0.35, 0.65, 0.85):
        rows.append(np.array([c[0], top + s * dome, c[2]]) + ring * bole_radius(tree.habit, th, top)[:, None] * np.sqrt(1 - s * s))
    n = len(rows)
    f = [(i * 48 + j, (i + 1) * 48 + j, (i + 1) * 48 + (j + 1) % 48, i * 48 + (j + 1) % 48) for i in range(n - 1) for j in range(48)]
    f += [tuple(range(48)), tuple((n - 1) * 48 + j for j in range(48))[::-1]]
    add(np.concatenate(rows), f)
    for bone in tree.bones:
        if bone.kind not in ("leader", "limb"):
            continue
        p, d, r = bone.curve.sample(26)
        # A collar where the limb leaves the trunk, wide enough to round the fork off.
        s = np.linspace(0, bone.curve.length, 26)
        r = r * (1 + 0.42 * np.exp(-s / (2.2 * r[0] + 0.05))) if bone.kind == "limb" else r
        # Under the grain the join would lose it.
        add(*tube(p, d, np.maximum(r, tree.habit.voxel * 0.72), 16))

    mesh = bpy.data.meshes.new("body")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    ob = bpy.data.objects.new("body", mesh)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    m = ob.modifiers.new("join", "REMESH")
    m.mode, m.voxel_size, m.adaptivity = "VOXEL", tree.habit.voxel, 0
    m = ob.modifiers.new("smooth", "SMOOTH")
    m.factor, m.iterations = 0.5, 10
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


def gaps(lines, points):
    """How far each point lies from the bark of each curve (points x curves), below 0 inside it."""
    d = []
    for c in lines.values():
        p, _, r = c.sample(60)
        d.append((np.linalg.norm(points[:, None] - p[None], axis=2) - r).min(1))
    return np.array(d).T


def between(lines, points, away, soft):
    """How far points are from where two limbs' barks meet: 0 there, 1 from `soft` meters on."""
    if len(lines) < 2:
        return np.ones(len(points))
    d = np.sort(gaps(lines, points) + away, 1)
    return smooth(0, soft, d[:, 1] - d[:, 0])


def light(tree, ob, sky):
    """The sky the body sees, at some 1,500 points of it, each with its direction: the thinned forms
    read it as a mean over what lies round a corner, so that no single corner paints a dark patch."""
    from mathutils.bvhtree import BVHTree

    v, t, n = arrays(ob)
    bvh = BVHTree.FromPolygons([tuple(p) for p in v], [tuple(map(int, f)) for f in t], epsilon=0.0)
    some = np.arange(0, len(v), max(1, len(v) // 1500))
    some = some[v[some, 1] > -0.25]
    return v[some], n[some], sky(tree, v[some], n[some], bvh=bvh)


def lit(seen, points, normals, wide=0.32):
    """The mean light round each point, over bark that faces its way."""
    at, way, see = seen
    out = np.empty(len(points))
    for i, (p, n) in enumerate(zip(points, normals)):
        d = np.linalg.norm(at - p, axis=1)
        w = np.exp(-((d / max(wide, np.partition(d, 6)[6])) ** 2)) * np.maximum(way @ n + 0.2, 0.01) ** 2
        out[i] = float((w * see).sum() / max(w.sum(), 1e-9))
    return out


def skin(tree, ob, form, triangles):
    """The thinned body as triangle corners with bark coordinates: a dict of arrays."""
    from mathutils.bvhtree import BVHTree

    v, t, n = arrays(ob)
    bvh = BVHTree.FromPolygons([tuple(p) for p in v], [tuple(map(int, f)) for f in t], epsilon=0.0)
    fn = unit(np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]))
    tv, tt = thin(ob, triangles, min(tree.habit.bole[-1][0], 4.5), EYE_KEEPS[form])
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
    lines.update({i: b.curve for i, b in enumerate(tree.bones) if b.kind == "limb" or (i > 1 and b.kind == "leader")})
    out = {k: [] for k in PARTS}
    curves = {}
    keys = list(lines)
    away = np.array([0.0 if i == 0 else COLLAR * c.r[0] for i, c in lines.items()])
    # The fade is as wide as the fork is stout, so that a coarse triangle holds none of the break.
    clear = SEAM + (1 - SEAM) * between(lines, tv, away, max(0.12, 0.65 * tree.habit.bole[-1][1]))
    of = np.argmin(gaps(lines, tv[tt].mean(1)) + away, 1)
    for i, c in lines.items():
        p, d, _ = c.sample(60)
        curves[i] = (p, d, *frame(d))
    for f, near in zip(tt, of):
        b = keys[near]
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
    return {k: np.array(x) for k, x in out.items()}


def within(bvh, p):
    """Whether a point lies in a closed mesh: how often a ray out of it crosses the skin."""
    from mathutils import Vector

    way, at, hits = Vector((0.8123, 0.0417, 0.5817)).normalized(), Vector(p), 0
    while (hit := bvh.ray_cast(at, way)[0]) is not None:
        hits, at = hits + 1, hit + way * 1e-4
    return hits % 2 == 1


def set_in(bvh, p):
    """The point itself if it lies in the mesh, or one just under the skin nearest to it."""
    if within(bvh, p):
        return p
    on = np.array(bvh.find_nearest(tuple(p))[0])
    n = unit(np.sum([np.array(q[1]) for q in bvh.find_nearest_range(tuple(on), 0.01)], 0) + 1e-9)
    for deep in (0.04, 0.025, 0.015, 0.008, 0.004):
        if within(bvh, on - n * deep):
            return on - n * deep
    return on


def branches(tree, sides=3, body=None):
    """The thin branches as tubes that end in a point, in the skin's form. Each foot is set into the
    thinned `body` (corners, three a triangle), for that has moved a little from the limb's curve."""
    from mathutils.bvhtree import BVHTree

    out = {k: [] for k in PARTS}
    if body is not None:
        bvh = BVHTree.FromPolygons([tuple(p) for p in body], [(i, i + 1, i + 2) for i in range(0, len(body), 3)], epsilon=0.0)
    for i, bone in enumerate(tree.bones):
        if bone.kind != "branch":
            continue
        segs = 3 if bone.curve.length > 1.5 else 2
        p, d, r = bone.curve.sample(segs + 1)
        if body is not None:
            p = np.concatenate([[set_in(bvh, p[0])], p[1:]])
        a, b = frame(d)
        for k in range(segs):
            for j in range(sides):
                quad = []
                for kk, jj in ((k, j), (k + 1, j), (k + 1, j + 1), (k, j + 1)):
                    th = 2 * np.pi * jj / sides
                    n = np.cos(th) * a[kk] + np.sin(th) * b[kk]
                    # Three sides stand a little proud, so that the branch keeps its thickness.
                    quad.append((p[kk] + n * r[kk] * 1.2, n, (jj / sides, kk / segs * bone.curve.length), kk / segs, r[kk]))
                # The last piece runs out to a point.
                if k == segs - 1:
                    quad[1] = quad[2] = (p[-1], *quad[1][1:])
                for tri in ((0, 1, 2),) if k == segs - 1 else ((0, 1, 2), (0, 2, 3)):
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
