"""Cycles scenes for the previews: kit meshes in, PNG out. Drawing only; nothing here reaches the kit."""

import math
import os

import numpy as np

from .lib import NEUTRAL

# Tints per slot for previews (sRGB hex, style brief); the engine draws its own per house.
TINT = {
    "post": "#5A3E28", "board": "#8A7048", "plaster": "#DCCBAA", "stone": "#9A9184", "thatch": "#9C8656",
    "ridge": "#8C7340", "shingle": "#7A6A58", "turf": "#6E7A3E", "paint": "#58704E", "iron": "#3A3633",
    "pane": "#CDB07C", "cloth": "#A85A42", "canvas": "#C8B48A", "leaf": "#6E7A3E", "earth": "#7A6248",
    "gray": "#8E8E8E",
}
# Which of the engine's material textures a slot reads, and its side in meters.
LAYER = {
    "post": ("timber", 2.4), "board": ("timber", 2.4), "paint": ("timber", 2.4), "plaster": ("plaster", 2.4),
    "stone": ("stone", 2.4), "thatch": ("thatch", 1.6), "ridge": ("thatch", 1.6), "shingle": ("shingle", 1.6), "turf": ("turf", 1.6),
}


def linear(hex_):
    c = np.array([int(hex_[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def matrix(pos=(0, 0, 0), ry=0.0, rx=0.0, scale=(1, 1, 1)):
    """Scale, turn about x, then y, then move; the order the grammar places roof strips in."""
    cx, sx, cy, sy = math.cos(rx), math.sin(rx), math.cos(ry), math.sin(ry)
    m = np.eye(4)
    m[:3, :3] = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]) @ np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]]) @ np.diag(scale)
    m[:3, 3] = pos
    return m


def place(mesh, m):
    """A copy of a kit mesh under a 4 x 4 matrix."""
    a = m[:3, :3]
    pos = mesh["pos"] @ a.T + m[:3, 3]
    nrm = mesh["nrm"] @ np.linalg.inv(a)
    nrm = nrm / np.linalg.norm(nrm, axis=2)[:, :, None]
    return {"pos": pos, "nrm": nrm, "uv": mesh["uv"], "col": mesh["col"], "slot": mesh["slot"]}


def join(meshes):
    out = {k: np.concatenate([m[k] for m in meshes]) for k in ("pos", "nrm", "uv", "col")}
    out["slot"] = [s for m in meshes for s in m["slot"]]
    return out


def figure(height=1.8):
    """A plain gray person, for size."""
    from .lib import Builder, bake

    b = Builder("figure", 0, (1, 1, 1))
    k = height / 1.8
    b.lathe([(0.0, 0.0), (0.17, 0.02), (0.15, 0.5), (0.19, 0.95), (0.23, 1.32), (0.15, 1.5), (0.06, 1.53)], 12, "stone")
    b.lathe([(0.06, 1.5), (0.12, 1.58), (0.13, 1.68), (0.09, 1.77), (0.0, 1.8)], 12, "stone")
    m = bake(b)
    m["pos"] = m["pos"] * np.array([k, k, k * 0.75])
    m["slot"] = ["gray"] * len(m["slot"])
    m["col"] = np.full_like(m["col"], NEUTRAL)
    return m


class Scene:
    def __init__(self, width, height, samples, tones="", flat=False):
        import bpy

        self.bpy = bpy
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.scene = s = bpy.context.scene
        s.render.engine = "CYCLES"
        s.cycles.device = "CPU"
        s.cycles.samples = 1 if flat else samples
        s.cycles.seed = 1
        s.cycles.use_denoising = not flat
        s.cycles.max_bounces = 3
        s.render.threads_mode = "FIXED"
        s.render.threads = 2
        s.render.resolution_x, s.render.resolution_y = width, height
        s.view_settings.view_transform = "Standard"
        s.render.image_settings.file_format = "PNG"
        self.tones, self.flat, self.mats, self.tint = tones, flat, {}, dict(TINT)

    def material(self, slot):
        if slot in self.mats:
            return self.mats[slot]
        bpy = self.bpy
        m = bpy.data.materials.new(f"mn_{slot}")
        m.use_nodes = True
        t = m.node_tree
        t.nodes.clear()
        out = t.nodes.new("ShaderNodeOutputMaterial")
        if self.flat:
            e = t.nodes.new("ShaderNodeEmission")
            e.inputs[0].default_value = (0.012, 0.012, 0.015, 1)
            t.links.new(e.outputs[0], out.inputs[0])
            self.mats[slot] = m
            return m
        bsdf = t.nodes.new("ShaderNodeBsdfDiffuse")
        attr = t.nodes.new("ShaderNodeVertexColor")
        attr.layer_name = "Col"

        def times(a, b):
            n = t.nodes.new("ShaderNodeVectorMath")
            n.operation = "MULTIPLY"
            t.links.new(a, n.inputs[0])
            if isinstance(b, (tuple, list, np.ndarray)):
                n.inputs[1].default_value = tuple(float(v) for v in b)
            else:
                t.links.new(b, n.inputs[1])
            return n.outputs[0]

        c = times(attr.outputs[0], linear(self.tint[slot]) / NEUTRAL)
        if self.tones and slot in LAYER:
            kind, side = LAYER[slot]
            raw = np.fromfile(os.path.join(self.tones, f"{kind}.rgba"), np.uint8).reshape(256, 256, 4) / 255.0 * 2
            raw[:, :, 3] = 1
            img = bpy.data.images.new(kind, 256, 256, float_buffer=True)
            img.colorspace_settings.name = "Non-Color"
            img.pixels.foreach_set(raw.astype(np.float32).ravel())
            tex = t.nodes.new("ShaderNodeTexImage")
            tex.image = img
            uv = t.nodes.new("ShaderNodeUVMap")
            uv.uv_map = "UV"
            t.links.new(times(uv.outputs[0], (1 / side, 1 / side, 1)), tex.inputs[0])
            c = times(c, tex.outputs[0])
        t.links.new(c, bsdf.inputs[0])
        if slot == "pane":
            e = t.nodes.new("ShaderNodeEmission")
            e.inputs[1].default_value = 0.35
            t.links.new(c, e.inputs[0])
            add = t.nodes.new("ShaderNodeAddShader")
            t.links.new(bsdf.outputs[0], add.inputs[0])
            t.links.new(e.outputs[0], add.inputs[1])
            t.links.new(add.outputs[0], out.inputs[0])
        else:
            t.links.new(bsdf.outputs[0], out.inputs[0])
        self.mats[slot] = m
        return m

    def add(self, mesh, name="part"):
        bpy = self.bpy
        n = len(mesh["slot"])
        p = mesh["pos"].reshape(-1, 3)
        # Part frame (y up, z out) to Blender's (z up, -y out).
        flip = lambda v: np.stack([v[:, 0], -v[:, 2], v[:, 1]], axis=1)
        me = bpy.data.meshes.new(name)
        me.from_pydata(flip(p).tolist(), [], [(3 * i, 3 * i + 1, 3 * i + 2) for i in range(n)])
        slots = sorted(set(mesh["slot"]))
        for s in slots:
            me.materials.append(self.material(s))
        me.polygons.foreach_set("material_index", [slots.index(s) for s in mesh["slot"]])
        me.polygons.foreach_set("use_smooth", [True] * n)
        uv = me.uv_layers.new(name="UV")
        uv.data.foreach_set("uv", mesh["uv"].reshape(-1).astype(np.float32))
        col = me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
        col.data.foreach_set("color", np.concatenate([mesh["col"].reshape(-1, 3), np.ones((3 * n, 1))], axis=1).reshape(-1).astype(np.float32))
        me.normals_split_custom_set(flip(mesh["nrm"].reshape(-1, 3)).tolist())
        ob = bpy.data.objects.new(name, me)
        self.scene.collection.objects.link(ob)
        return ob

    def ground(self, y=0.0, color=(0.16, 0.155, 0.14), size=200):
        bpy = self.bpy
        me = bpy.data.meshes.new("ground")
        me.from_pydata([(-size, -size, y), (size, -size, y), (size, size, y), (-size, size, y)], [], [(0, 1, 2, 3)])
        m = bpy.data.materials.new("ground")
        m.use_nodes = True
        t = m.node_tree
        t.nodes.clear()
        d, o = t.nodes.new("ShaderNodeBsdfDiffuse"), t.nodes.new("ShaderNodeOutputMaterial")
        d.inputs[0].default_value = (*color, 1)
        t.links.new(d.outputs[0], o.inputs[0])
        me.materials.append(m)
        self.scene.collection.objects.link(bpy.data.objects.new("ground", me))

    def light(self, elevation=25, azimuth=-40, sun=4.2, sky=(0.55, 0.68, 0.9), fill=0.55, back=(0.33, 0.35, 0.36)):
        """A sun `azimuth` degrees to the right of the viewer's back, and a plain sky as fill."""
        bpy = self.bpy
        w = bpy.data.worlds.new("sky")
        self.scene.world = w
        w.use_nodes = True
        t = w.node_tree
        t.nodes.clear()
        o, a, b, x, p = (t.nodes.new(f"ShaderNode{k}") for k in ("OutputWorld", "Background", "Background", "MixShader", "LightPath"))
        a.inputs[0].default_value, a.inputs[1].default_value = (*sky, 1), fill
        b.inputs[0].default_value = (*back, 1)
        t.links.new(p.outputs[0], x.inputs[0])
        t.links.new(a.outputs[0], x.inputs[1])
        t.links.new(b.outputs[0], x.inputs[2])
        t.links.new(x.outputs[0], o.inputs[0])
        if self.flat:
            return
        L = bpy.data.lights.new("sun", "SUN")
        L.energy, L.angle, L.color = sun, 0.03, (1.0, 0.86, 0.68)
        ob = bpy.data.objects.new("sun", L)
        ob.rotation_euler = (math.radians(90 - elevation), 0, math.radians(azimuth))
        self.scene.collection.objects.link(ob)

    def camera(self, eye, target, ortho=None, lens=35):
        import mathutils

        bpy = self.bpy
        c = bpy.data.cameras.new("cam")
        if ortho:
            c.type, c.ortho_scale = "ORTHO", ortho
        else:
            c.lens = lens
        c.clip_end = 1000
        ob = bpy.data.objects.new("cam", c)
        f = lambda v: mathutils.Vector((v[0], -v[2], v[1]))
        ob.location = f(eye)
        ob.rotation_euler = (f(target) - f(eye)).to_track_quat("-Z", "Y").to_euler()
        self.scene.collection.objects.link(ob)
        self.scene.camera = ob

    def render(self, path):
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        self.scene.render.filepath = path
        self.bpy.ops.render.render(write_still=True)
