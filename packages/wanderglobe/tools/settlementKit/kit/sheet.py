"""Contact sheets: parts in rows beside a 1.8 m figure, lit by a low sun from the front left."""

import math
import os

import numpy as np

from .lib import PARTS
from .scene import Scene, figure, matrix, place

YAW = math.radians(-32)
PITCH = math.radians(11)


def posed(p, mesh, yaw=YAW):
    """A part as it stands on a house: roof strips at their pitch, turned to show an end."""
    kind, _, deg = p.pose.partition(":")
    m = matrix(rx=math.radians(float(deg))) if kind == "roof" else np.eye(4)
    out = place(place(mesh, m), matrix(ry=yaw))
    pos = out["pos"].reshape(-1, 3)
    foot = min(0.0, pos[:, 1].min()) if p.ground is None else 0.0
    out = place(out, matrix((0, -foot, 0)))
    return out


def rows_of(items, room):
    """Pack (label, mesh) into rows of at most `room` meters; big parts take rows of their own scale."""
    rows, row, x = [], [], 0.0
    for label, m in items:
        q = m["pos"].reshape(-1, 3)
        w = q[:, 0].max() - q[:, 0].min()
        if row and x + w > room:
            rows.append(row)
            row, x = [], 0.0
        row.append((label, m, w))
        x += w + 0.45
    return rows + [row] if row else rows


def contact(folder, meshes, width=1600, samples=20, lods=False, tones="", silhouette=False, room=9.0):
    """Write sheet.png (and silhouettes.png) to `folder`, one strip per row."""
    from PIL import Image, ImageDraw, ImageFont

    items = []
    for pid, ms in meshes.items():
        for k in range(3) if lods else (0,):
            label = f"{pid}  {len(ms[k]['slot'])}" + (f"  lod{k}" if lods else "")
            items.append((label, posed(PARTS[pid], ms[k])))
    rows = rows_of(items, room - 1.0)
    font = ImageFont.load_default(max(13, width // 95))
    for name, flat in (("sheet", False), ("silhouettes", True)):
        if flat and not silhouette:
            continue
        strips = []
        for n, row in enumerate(rows):
            total = 1.0 + sum(w + 0.45 for _, _, w in row)
            span = max(room if len(rows) > 1 or total > 5 else 5.0, total)
            tall = max(m["pos"].reshape(-1, 3)[:, 1].max() for _, m, _ in row)
            high = (max(tall, 1.8) + 0.75) * math.cos(PITCH) + 0.35
            px = width / span
            h = int(high * px / 2) * 2
            s = Scene(width, h, samples, tones, flat)
            x, marks = -span / 2 + 0.55, []
            f = figure()
            s.add(place(f, matrix((x, 0, 0))), "figure")
            x += 0.55
            for label, m, w in row:
                q = m["pos"].reshape(-1, 3)
                s.add(place(m, matrix((x - q[:, 0].min(), 0, 0))))
                marks.append((label, x))
                x += w + 0.45
            if not flat:
                s.ground()
            s.light(back=(0.75, 0.8, 0.85) if flat else (0.2, 0.21, 0.21))
            cy = high / 2 - 0.42
            d = 40
            s.camera((0, cy + d * math.sin(PITCH), d * math.cos(PITCH)), (0, cy, 0), ortho=span)
            path = os.path.join(folder, f".{name}{n}.png")
            s.render(path)
            img = Image.open(path).convert("RGB")
            os.remove(path)
            draw = ImageDraw.Draw(img)
            for label, at in marks:
                draw.text(((at + span / 2) * px, h - font.size * 1.5), label, fill=(20, 20, 20) if flat else (240, 236, 226), font=font)
            strips.append(img)
        sheet = Image.new("RGB", (width, sum(i.height for i in strips) + 4 * (len(strips) - 1)), (12, 12, 12))
        y = 0
        for i in strips:
            sheet.paste(i, (0, y))
            y += i.height + 4
        path = os.path.join(folder, f"{name}.png")
        sheet.save(path)
        print(path)
