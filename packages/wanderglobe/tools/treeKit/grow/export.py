"""A tree's forms as arrays the engine reads (treeKit.ts), and the GLB that holds them.

The file is written here and not by Blender's exporter, so that the same habit gives the same bytes.
Every vertex has, beside its place and its shading normal:

- `COLOR_0`: the ramp from the kind's dark to its light color; the sky it sees; on a card a shift of
  hue (0.5 none), on wood how much of the bark's paint it shows (less where two limbs' barks meet);
  on a card how thin the leaves are, on wood the limb's radius over `GIRTH`.
- `TEXCOORD_0`: on wood the turns round the limb and the meters along it, on a card the leaf atlas.
- `_CARD`: a card's own plane, xyz; w tells the corner (`CORNER`); zero on wood.
- `_OFFSET`: from the card's middle to the corner, over `REACH` meters; w is 1 on a card, 0 on wood.
- `_WIND`: how far the crown's sway, the limb's swing and the leaves' flutter move it, and the phase.
"""

import hashlib
import json
import os
import struct

import numpy as np

from . import crown, wood
from .curves import smooth
from .skeleton import grow

#: The largest corner offset a byte can hold (m); treeKit.ts CARD_REACH.
REACH = 2.54
#: The radius a byte of 255 stands for (m); treeKit.ts WOOD_GIRTH.
GIRTH = 2.55
#: How much of its bark's paint a kind shows: plates have dark joints, which are cobbles at full strength.
PAINT = {"plated": 0.62, "furrowed": 0.9, "birch": 1.0}
#: The atlas holds its tiles three by three (leafKit.ts LEAF_GRID).
GRID = 3
#: What a form may cost, triangles: near, middle.
BUDGET = (1500, 420)
#: `_CARD` w at the corners (0, 0), (1, 0), (1, 1), (0, 1): its sign is u's, its size v's.
CORNER = (-0.4, 0.4, 1.0, -1.0)


def form(tree, key, ob, seen, k):
    """Form `k` (0 near, 1 middle): vertices, welded, and triangles."""
    habit = tree.habit
    cs = crown.cards(tree, key, k)
    thin = [wood.branches(tree)] if k == 0 and any(b.kind == "branch" for b in tree.bones) else []
    # The body gets what the leaves and the branches leave of the budget.
    left = BUDGET[k] - 4 - 2 * len(cs) - sum(len(p["pos"]) // 3 for p in thin)
    skin = wood.skin(tree, ob, k, min(habit.skin[k], left))
    see = wood.lit(seen, skin["pos"], skin["nrm"])
    if thin:
        thin = [wood.branches(tree, body=skin["pos"])]
        see = np.concatenate([see, crown.sky(tree, thin[0]["pos"], thin[0]["nrm"])])
    w = wood.join(skin, *thin)
    height = tree.top
    # The ground takes light from the foot of the bole, and moss-dark hollows from between the roots.
    see = see * (0.62 + 0.38 * smooth(-0.1, 1.1, w["pos"][:, 1]))
    n = len(w["pos"])
    phase = np.array([tree.bones[int(b)].phase for b in w["bone"]])
    kinds = [tree.bones[int(b)].kind for b in w["bone"]]
    swing = np.array([0.0 if q in ("bole", "leader") else (0.55 * s**2 if q == "limb" else 0.35 + 0.35 * s) for q, s in zip(kinds, w["share"])])
    bend = np.clip(w["pos"][:, 1] / height, 0, 1) ** 1.6
    up = np.clip(w["nrm"][:, 1], -1, 1)
    rows = [dict(
        pos=w["pos"], nrm=w["nrm"],
        color=np.stack([0.5 + 0.3 * up, see, w["grain"] * PAINT[habit.bark], w["rad"] / GIRTH], 1),
        uv=w["uv"], card=np.zeros((n, 4)), offset=np.zeros((n, 4)),
        wind=np.stack([bend, swing, np.zeros(n), phase], 1),
    )]
    index = [np.arange(n)]
    if cs:
        nrm, ramp, see = crown.shade(tree, cs)
        q = len(cs) * 4
        at = np.array([c["at"] for c in cs])
        mid = np.array([c["center"] for c in cs])[:, None]
        plane = np.repeat(np.array([c["normal"] for c in cs])[:, None], 4, 1).reshape(-1, 3)
        uv = []
        for c in cs:
            x, y = c["tile"] % GRID, c["tile"] // GRID
            square = [(0, 0), (1, 0), (1, 1), (0, 1)]
            uv.extend(((x + a) / GRID, (y + b) / GRID) for a, b in square)
        hue = np.repeat(0.5 + 0.5 * np.clip(crown.tint(cs), -1, 1), 4)
        limb = np.array([tree.masses[c["mass"]].phase for c in cs])
        own = np.array([c["phase"] for c in cs])
        pos = at.reshape(-1, 3)
        rows.append(dict(
            pos=pos, nrm=nrm.reshape(-1, 3),
            color=np.stack([ramp.ravel(), see.ravel(), hue, np.full(q, 0.3 if habit.leaf in ("fir", "pine") else 0.6)], 1),
            uv=np.array(uv), card=np.concatenate([plane, np.tile(CORNER, len(cs))[:, None]], 1),
            offset=np.concatenate([((at - mid) / REACH).reshape(-1, 3), np.ones((q, 1))], 1),
            wind=np.stack([np.clip(np.repeat(mid[:, 0, 1], 4) / height, 0, 1) ** 1.6, np.full(q, 0.7), 0.6 + 0.4 * np.repeat(own, 4), np.repeat(limb, 4)], 1),
        ))
        base = n + 4 * np.arange(len(cs))[:, None]
        index.append((base + np.array([0, 1, 2, 0, 2, 3])).ravel())
    cols = {name: np.concatenate([r[name] for r in rows]) for name in rows[0]}
    return weld(cols, np.concatenate(index)), {"wood": n // 3, "cards": len(cs)}


def weld(c, index):
    """Bytes a vertex, equal vertices merged in the order they come."""
    s8 = lambda a: np.clip(np.round(a * 127), -127, 127).astype(np.int8)
    u8 = lambda a: np.clip(np.round(a * 255), 0, 255).astype(np.uint8)
    pad = lambda a: np.concatenate([a, np.zeros((len(a), 1))], 1)
    cols = {
        "POSITION": (np.round(c["pos"], 3) + 0.0).astype("<f4"),
        "NORMAL": s8(pad(c["nrm"])),
        "COLOR_0": u8(c["color"]),
        "TEXCOORD_0": (np.round(c["uv"], 3) + 0.0).astype("<f4"),
        "_CARD": s8(c["card"]),
        "_OFFSET": s8(c["offset"]),
        "_WIND": u8(c["wind"]),
    }
    raw = np.concatenate([a.reshape(len(a), -1).view(np.uint8).reshape(len(a), -1) for a in cols.values()], 1)
    seen, order, out = {}, [], []
    for i in index:
        k = raw[i].tobytes()
        if k not in seen:
            seen[k] = len(order)
            order.append(i)
        out.append(seen[k])
    return {k: a[order] for k, a in cols.items()}, np.array(out, "<u2")


TYPES = {"POSITION": (5126, "VEC3"), "NORMAL": (5120, "VEC4"), "COLOR_0": (5121, "VEC4"), "TEXCOORD_0": (5126, "VEC2"),
         "_CARD": (5120, "VEC4"), "_OFFSET": (5120, "VEC4"), "_WIND": (5121, "VEC4")}


def write(path, trees):
    """`trees` maps `<kind>-<form>` to its near and middle meshes. Returns the file's hash."""
    data = bytearray()
    views, accessors, meshes, nodes = [], [], [], []

    def accessor(arr, component, kind, target, bounds=False):
        while len(data) % 4:
            data.append(0)
        views.append({"buffer": 0, "byteOffset": len(data), "byteLength": arr.nbytes, "target": target})
        data.extend(arr.tobytes())
        a = {"bufferView": len(views) - 1, "componentType": component, "count": len(arr), "type": kind}
        if component in (5120, 5121):
            a["normalized"] = True
        if bounds:
            a["min"], a["max"] = ([float(v) for v in f(arr, axis=0)] for f in (np.min, np.max))
        accessors.append(a)
        return len(accessors) - 1

    for tid in sorted(trees):
        for k, (cols, index) in enumerate(trees[tid]["forms"]):
            at = {name: accessor(a, *TYPES[name], 34962, name == "POSITION") for name, a in cols.items()}
            meshes.append({"name": f"{tid}_lod{k}", "primitives": [{"attributes": at, "indices": accessor(index, 5123, "SCALAR", 34963)}]})
            nodes.append({"name": f"{tid}_lod{k}", "mesh": len(meshes) - 1})
    while len(data) % 4:
        data.append(0)
    doc = {
        "asset": {"version": "2.0", "generator": "wanderglobe treeKit", "extras": {"trees": {t: trees[t]["about"] for t in sorted(trees)}}},
        "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}],
        "nodes": nodes, "meshes": meshes, "accessors": accessors, "bufferViews": views,
        "buffers": [{"byteLength": len(data)}],
    }
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    blob = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(text) + 8 + len(data))
    blob += struct.pack("<II", len(text), 0x4E4F534A) + text + struct.pack("<II", len(data), 0x004E4942) + bytes(data)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".tmp", "wb") as f:
        f.write(blob)
    os.replace(path + ".tmp", path)
    return hashlib.sha256(blob).hexdigest()


def build(kind, name):
    """A tree's near and middle form and what the engine must know about it."""
    habit = kind.forms[name]
    key = f"{kind.id}-{name}"
    tree = grow(habit, key)
    ob = wood.body(tree)
    seen = wood.light(tree, ob, crown.sky)
    forms, counts = [], []
    for k in (0, 1):
        f, c = form(tree, key, ob, seen, k)
        forms.append(f)
        counts.append(c)
    # Of the leaves, or of a dead tree's wood.
    at = np.array([m.center for m in tree.masses] or [b.curve.p[-1] for b in tree.bones])
    rad = np.array([m.radius for m in tree.masses] or [0.0] * len(tree.bones))
    leaves = [c["at"][:, 1].min() for c in crown.cards(tree, key, 0)]
    about = {
        "kind": kind.id, "bark": habit.bark, "leaf": habit.leaf,
        "height": round(float(tree.top), 2),
        "spread": round(float(np.max(np.hypot(at[:, 0], at[:, 2]) + rad)), 2),
        "girth": round(float(np.interp(1.3, [y for y, _ in habit.bole], [r for _, r in habit.bole])), 2),
        "clear": round(float(min(leaves, default=tree.top)), 2),
        "wood": [c["wood"] for c in counts],
        "masses": [[round(float(v), 2) for v in (*m.center, m.radius, m.tall)] for m in tree.masses],
    }
    return {"forms": forms, "about": about, "tree": tree, "counts": counts}
