"""Write the kit: one GLB with every part and LOD, and the manifest that kitManifest.ts describes.

The GLB is written here and not by Blender's exporter, so that the same parts give the same bytes:
no timestamps, no exporter version, parts sorted by id, vertices welded in the order they come.
UVs are written as the parts have them, in meters with v UP the face. Blender's exporter would
turn v over; a loader of this file must not turn it back.
"""

import hashlib
import json
import os
import struct

import numpy as np

from .lib import BAY, NEUTRAL, PARTS, match_means, slot_means


def weld(mesh):
    """Per slot: indexed vertices (pos f32, normal f32, color u8, uv f32), equal corners merged."""
    out = {}
    for slot in sorted(set(mesh["slot"])):
        sel = [f for f, s in enumerate(mesh["slot"]) if s == slot]
        pos = np.round(mesh["pos"][sel].reshape(-1, 3), 4) + 0.0
        nrm = mesh["nrm"][sel].reshape(-1, 3)
        nrm = np.round(nrm, 3)
        nrm = nrm / np.linalg.norm(nrm, axis=1)[:, None] + 0.0
        col = np.clip(np.round(mesh["col"][sel].reshape(-1, 3) * 255), 0, 255).astype(np.uint8)
        uv = np.round(mesh["uv"][sel].reshape(-1, 2), 3) + 0.0
        seen, order, index = {}, [], []
        for i in range(len(pos)):
            key = (*pos[i], *nrm[i], *col[i], *uv[i])
            if key not in seen:
                seen[key] = len(order)
                order.append(i)
            index.append(seen[key])
        out[slot] = (pos[order].astype("<f4"), nrm[order].astype("<f4"), col[order], uv[order].astype("<f4"), np.array(index, "<u2"))
    return out


def write_glb(path, kit, meshes):
    """`meshes` maps a part's id to its three LODs."""
    data = bytearray()
    views, accessors = [], []

    def accessor(arr, component, kind, target, bounds=False):
        while len(data) % 4:
            data.append(0)
        views.append({"buffer": 0, "byteOffset": len(data), "byteLength": arr.nbytes, "target": target})
        data.extend(arr.tobytes())
        a = {"bufferView": len(views) - 1, "componentType": component, "count": len(arr), "type": kind}
        if component == 5121:
            a["normalized"] = True
        if bounds:
            a["min"], a["max"] = ([float(v) for v in f(arr, axis=0)] for f in (np.min, np.max))
        accessors.append(a)
        return len(accessors) - 1

    slots = sorted({s for lods in meshes.values() for m in lods for s in m["slot"]})
    nodes, gmeshes = [], []
    for pid in sorted(meshes):
        for lod, mesh in enumerate(meshes[pid]):
            prims = []
            for slot, (pos, nrm, col, uv, idx) in weld(mesh).items():
                rgba = np.concatenate([col, np.full((len(col), 1), 255, np.uint8)], axis=1)
                prims.append({
                    "attributes": {
                        "POSITION": accessor(pos, 5126, "VEC3", 34962, True),
                        "NORMAL": accessor(nrm, 5126, "VEC3", 34962),
                        "COLOR_0": accessor(rgba, 5121, "VEC4", 34962),
                        "TEXCOORD_0": accessor(uv, 5126, "VEC2", 34962),
                    },
                    "indices": accessor(idx, 5123, "SCALAR", 34963),
                    "material": slots.index(slot),
                })
            gmeshes.append({"name": f"{pid}_lod{lod}", "primitives": prims})
            nodes.append({"name": f"{pid}_lod{lod}", "mesh": len(gmeshes) - 1})
    while len(data) % 4:
        data.append(0)
    doc = {
        "asset": {"version": "2.0", "generator": "wanderglobe settlementKit",
                  "extras": {"kit": kit, "neutral": NEUTRAL, "uv": "meters, v up the face"}},
        "scene": 0,
        "scenes": [{"name": kit, "nodes": list(range(len(nodes)))}],
        "nodes": nodes,
        "meshes": gmeshes,
        "materials": [{"name": f"mn_{s}", "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.9}} for s in slots],
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [{"byteLength": len(data)}],
    }
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    blob = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(text) + 8 + len(data))
    blob += struct.pack("<II", len(text), 0x4E4F534A) + text + struct.pack("<II", len(data), 0x004E4942) + bytes(data)
    replace(path, blob)
    return hashlib.sha256(blob).hexdigest()


def replace(path, blob):
    """Write beside and rename, so a stopped build never leaves half a file."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".tmp", "wb") as f:
        f.write(blob)
    os.replace(path + ".tmp", path)


def tidy(v):
    v = round(float(v), 3) + 0.0
    return int(v) if v == int(v) else v


def info(p, lods):
    pos = lods[0]["pos"].reshape(-1, 3)
    out = {
        "class": p.cls,
        "size": [tidy(v) for v in p.size],
        "min": [tidy(v) for v in pos.min(axis=0)],
        "max": [tidy(v) for v in pos.max(axis=0)],
        "triangles": [len(m["slot"]) for m in lods],
        "slots": sorted({s for m in lods for s in m["slot"]}),
        "anchors": {k: [tidy(v) for v in p.anchors[k]] for k in sorted(p.anchors)},
    }
    if p.opening:
        out["opening"] = [tidy(v) for v in p.opening]
    if p.solids:
        out["solids"] = [{"at": [tidy(v) for v in s["at"]], "half": [tidy(v) for v in s["half"]], "kind": s["kind"], **({"turn": tidy(s["turn"])} if "turn" in s else {})} for s in p.solids]
    if p.roofs:
        out["roofs"] = [{k: [tidy(q) for q in v] if isinstance(v, list) else tidy(v) for k, v in r.items()} for r in p.roofs]
    return out


def dump(v, depth=0):
    """JSON as the repository's formatter leaves it: objects open, flat lists on one line."""
    pad = "  " * (depth + 1)
    if isinstance(v, dict):
        if not v:
            return "{}"
        return "{\n" + ",\n".join(f"{pad}{json.dumps(k)}: {dump(x, depth + 1)}" for k, x in v.items()) + "\n" + pad[2:] + "}"
    if isinstance(v, list) and v and isinstance(v[0], (dict, list)):
        return "[\n" + ",\n".join(pad + dump(x, depth + 1) for x in v) + "\n" + pad[2:] + "]"
    return json.dumps(v)


def write_manifest(path, kit, blender, sha, infos):
    doc = {"kit": kit, "blender": blender, "sha256": sha, "bay": BAY, "parts": {k: infos[k] for k in sorted(infos)}}
    replace(path, (dump(doc) + "\n").encode())


def build_part(pid):
    """A part's three LODs, the lower two in LOD 0's brightness."""
    p = PARTS[pid]
    lods = [p.build(k) for k in range(3)]
    want = slot_means(lods[0])
    for m in lods[1:]:
        match_means(m, want)
    return lods


def check(p, lods):
    """What is wrong with a part, as lines; empty if it keeps the conventions."""
    out = []
    lo = [m["pos"].reshape(-1, 3).min(axis=0) for m in lods]
    hi = [m["pos"].reshape(-1, 3).max(axis=0) for m in lods]
    for k, m in enumerate(lods):
        n, cap = len(m["slot"]), p.budget[k]
        if n > cap * 1.5:
            out.append(f"lod{k} has {n} triangles, budget {cap} (x1.5 = {int(cap * 1.5)})")
        # A lower LOD may leave out what the wall or the roof hides: its back, its underside.
        d = np.abs(lo[k] - lo[0])
        if p.pose == "wall":
            d[2] = 0
        elif p.pose != "ground":
            d[1] = 0
        if p.tile:
            d[0] = 0  # a bay's own post on its left joint
        for name, off in zip(("min x", "min y", "min z", "max x", "max y", "max z"), (*d, *np.abs(hi[k] - hi[0]))):
            if off > 0.0505:
                out.append(f"lod{k} bounds are {off * 100:.0f} cm off LOD 0's at {name}")
        if p.cls == "shell" and k < 2:
            e = m["pos"]
            run = max(np.abs(e[:, a, 0] - e[:, b, 0]).max() for a, b in ((0, 1), (1, 2), (2, 0)))
            if run > (0.62, 1.22)[k] and p.size[0] > run - 0.01 and p.family != "bases":
                out.append(f"lod{k} has an edge {run:.2f} m long in x: too stiff to bend")
    return out
