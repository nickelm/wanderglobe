"""What a grown tree must keep, as lines; none if it keeps it."""

import numpy as np

BUDGET = (1500, 420)


def notes(t):
    out = []
    for k, (cols, index) in enumerate(t["forms"]):
        if len(index) // 3 > BUDGET[k]:
            out.append(f"lod{k} has {len(index) // 3} triangles, budget {BUDGET[k]}")
    tree = t["tree"]
    for i, b in enumerate(tree.bones):
        if b.parent >= 0:
            root = b.curve.at(0)[0]
            p, _, r = tree.bones[b.parent].curve.at(b.at)
            if np.linalg.norm(root - p) > r:
                out.append(f"{b.kind} {i} leaves its parent {np.linalg.norm(root - p):.2f} m off its axis")
        if b.kind != "bole" and b.mass < 0:
            out.append(f"{b.kind} {i} ends in no mass")
        elif b.mass >= 0:
            m = tree.masses[b.mass]
            d = (b.curve.at(1)[0] - m.center) / (m.radius, m.tall, m.radius)
            if np.linalg.norm(d) > 0.8:
                out.append(f"{b.kind} {i} ends outside its mass ({np.linalg.norm(d):.2f} of its radius)")
    return out
