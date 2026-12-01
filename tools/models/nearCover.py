"""
Generates the near cover kit's model specs (WP-2.31, P-022 package 3): two ferns,
two stumps, three fallen logs, three mushroom clusters and three stones, each fern,
stump and log with a simple far model (`<id>-lod`, as the tree and prop kits name
theirs), as JSON specs in src/data/models/. Run `python3 tools/models/nearCover.py`,
then `npx prettier --write "src/data/models/cover-*.json"`, after editing this file.

Frame as every spec's (spec.ts): meters, +x forward, +y up, the origin on the
ground. Blades, fronds, roots and stubs are three-sided cones (cylinders tapering to
a point), as the grass tufts' blades are; a cone whose wide end lies inside another
part or under the ground leaves that end open, one whose wide end shows is capped.
Groups `dark`, `mid` and `light` take the ground's color in the scene (the cover
layer's tinted groups); bark, wood, caps, stems and rock keep their own.
"""
import json, math, os

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'data', 'models')


def r(x):
    return round(x, 3)


def v(p):
    return [r(c) for c in p]


def cone(group, a, b, radius, sides=3, caps=False, radius2=0.0):
    part = {"type": "cylinder", "group": group, "from": v(a), "to": v(b), "radius": r(radius),
            "radius2": r(radius2), "sides": sides}
    if not caps:
        part["caps"] = False
    return part


def write(id, name, groups, parts, scheme=None):
    spec = {"name": name, "class": "cover"}
    if scheme:
        spec["scheme"] = scheme
    spec["groups"] = groups
    spec["parts"] = parts
    with open(os.path.join(OUT, id + '.json'), 'w') as f:
        json.dump(spec, f, indent=2)
        f.write('\n')


def polar(a, d, y):
    return (d * math.cos(a), y, d * math.sin(a))


FERN = {"dark": "fern-dark", "mid": "fern", "light": "fern-light"}
SHADES = ["mid", "light", "dark"]

# ---- Ferns ----

def frond(group, a, elbow_d, elbow_y, tip_d, tip_y, width, bend=0.12):
    """An arching frond, widest at its elbow: a cone in from the elbow to the crown and a
    capped cone out from it to the tip, bent a little sideways (`bend`, rad) at the elbow."""
    elbow = polar(a, elbow_d, elbow_y)
    return [
        cone(group, elbow, polar(a - bend, 0.02, 0.02), width * 0.92),
        cone(group, elbow, polar(a + bend * 0.5, tip_d, tip_y), width, caps=True),
    ]


# Fern: a low rosette. Nine wide fronds spring from a crown 0.2-0.28 m up and droop to
# their tips 0.5-0.64 m out, over a low core that fills the crown's underside.
parts = []
for k in range(9):
    a = 2 * math.pi * (k + 0.2 * ((k * 5) % 3 - 1)) / 9
    length = 0.45 + 0.14 * ((k * 4) % 9) / 8
    tip_y = 0.04 + 0.08 * ((k * 7) % 5) / 4
    parts.append(cone(SHADES[k % 3], polar(a, 0.06, 0.2 + 0.08 * ((k * 2) % 3) / 2),
                      polar(a + 0.06, 0.06 + length, tip_y), 0.11, caps=True))
parts.append(cone("dark", (0, -0.04, 0), (0, 0.27, 0), 0.15))
write('cover-fern', 'Fern', FERN, parts)

# Far: three splayed fronds from the ground.
write('cover-fern-lod', 'Fern (far)', FERN, [
    cone(SHADES[k], (0, -0.04, 0), polar(2 * math.pi * k / 3 + 0.3, 0.52, 0.3), 0.14)
    for k in range(3)
])

# Tall fern: a shuttlecock. Five fronds rise steeply to elbows 0.48-0.58 m up and bend
# outward to their tips 0.74-0.86 m up; a fiddlehead rises in the middle.
parts = []
for k in range(5):
    a = 2 * math.pi * (k + 0.15 * ((k * 3) % 3 - 1)) / 5
    parts += frond(SHADES[k % 3], a, 0.13 + 0.03 * ((k * 2) % 3) / 2, 0.48 + 0.1 * ((k * 3) % 5) / 4,
                   0.42 + 0.08 * ((k * 4) % 5) / 4, 0.74 + 0.12 * ((k * 2) % 5) / 4, 0.115, bend=0.08)
parts.append(cone("light", (0.0, -0.04, 0.0), (0.03, 0.3, -0.02), 0.06))
write('cover-fern-tall', 'Tall fern', FERN, parts)

# Far: three upright fronds.
write('cover-fern-tall-lod', 'Tall fern (far)', FERN, [
    cone(SHADES[k], polar(2 * math.pi * k / 3, 0.05, -0.04), polar(2 * math.pi * k / 3, 0.36, 0.8), 0.14)
    for k in range(3)
])

# ---- Stumps ----

WOOD = {"bark": "patch", "wood": "wood", "root": "bark-dark"}


def roots(n, at_y, reach, phase, r0=0.15, start=0.12):
    """Buttress roots: wide cones from inside the trunk, diving into the ground."""
    return [cone("root", polar(phase + 2 * math.pi * k / n, start, at_y),
                 polar(phase + 2 * math.pi * k / n + 0.12, reach, -0.2), r0) for k in range(n)]


# Cut stump: a sawn stump 0.31 m high, under the walker's step (0.35 m): a seven-sided
# trunk, its cut face a low cone of pale wood, four roots flaring into the ground.
write('cover-stump-low', 'Cut stump', WOOD, [
    {"type": "cylinder", "group": "bark", "from": [0, -0.08, 0], "to": [0, 0.27, 0],
     "radius": 0.3, "radius2": 0.26, "sides": 7, "caps": False},
    cone("wood", (0, 0.26, 0), (0, 0.31, 0), 0.268, sides=7),
] + roots(4, 0.08, 0.46, 0.4, r0=0.19, start=0.1), 'bark')

write('cover-stump-low-lod', 'Cut stump (far)', WOOD, [
    {"type": "cylinder", "group": "bark", "from": [0, -0.08, 0], "to": [0, 0.27, 0],
     "radius": 0.3, "radius2": 0.26, "sides": 4, "caps": False},
    cone("wood", (0, 0.26, 0), (0, 0.31, 0), 0.268, sides=4),
], 'bark')

# Broken stump: a trunk snapped 0.62 m up, its weathered top split into three
# splinters to 0.95 m; it blocks the walker.
WOOD_GRAY = {"bark": "patch", "wood": "wood-gray", "root": "bark-dark"}
write('cover-stump', 'Broken stump', WOOD_GRAY, [
    {"type": "cylinder", "group": "bark", "from": [0, -0.1, 0], "to": [0, 0.62, 0],
     "radius": 0.36, "radius2": 0.31, "sides": 7, "caps": False},
    cone("wood", (0, 0.6, 0), (0, 0.68, 0), 0.318, sides=7),
    cone("wood", polar(0.3, 0.17, 0.6), polar(0.4, 0.21, 0.95), 0.13),
    cone("bark", polar(2.4, 0.19, 0.6), polar(2.5, 0.24, 0.84), 0.12),
    cone("wood", polar(4.3, 0.16, 0.6), polar(4.2, 0.19, 0.76), 0.11),
] + roots(3, 0.1, 0.58, 1.1, r0=0.23, start=0.12), 'bark')

write('cover-stump-lod', 'Broken stump (far)', WOOD_GRAY, [
    {"type": "cylinder", "group": "bark", "from": [0, -0.1, 0], "to": [0, 0.62, 0],
     "radius": 0.36, "radius2": 0.31, "sides": 4, "caps": False},
    cone("wood", (0, 0.6, 0), (0.04, 0.95, 0.02), 0.318, sides=4),
], 'bark')

# ---- Fallen logs ----

LOG = {"bark": "patch", "wood": "wood", "root": "earth"}


def log(length, r0, r1, stubs, plate=None):
    """A log along x, its butt (radius r0) at -x, sunk by 15% of its radius."""
    x0 = -length / 2
    x1 = length / 2
    y0 = 0.85 * r0
    y1 = 0.85 * r1
    parts = []
    if plate:
        # A root plate torn up with the butt: a disc of earth and roots, standing.
        pr, pt = plate
        parts.append({"type": "cylinder", "group": "root", "from": [r(x0), r(pr - 0.2), 0],
                      "to": [r(x0 + pt), r(pr - 0.2), 0], "radius": r(pr), "sides": 5})
        x0b = x0 + pt * 0.5
    else:
        x0b = x0 + 0.03
        parts.append(cone("wood", (x0b, y0, 0), (x0, y0, 0), r0 * 1.02, sides=6))
    parts.append({"type": "cylinder", "group": "bark", "from": [r(x0b), r(y0), 0],
                  "to": [r(x1 - 0.03), r(y1), 0], "radius": r0, "radius2": r1, "sides": 6,
                  "caps": False})
    parts.append(cone("wood", (x1 - 0.03, y1, 0), (x1, y1, 0), r1 * 1.02, sides=6))
    for (t, a, reach, rad) in stubs:
        x = x0b + t * (x1 - x0b)
        rr = r0 + t * (r1 - r0)
        y = y0 + t * (y1 - y0)
        base = (x, y + 0.5 * rr * math.sin(a), 0.5 * rr * math.cos(a))
        tip = (x + 0.35 * reach, y + (rr + reach) * math.sin(a), (rr + reach) * math.cos(a))
        parts.append(cone("bark", base, tip, rad))
    return parts


def log_far(length, r0, r1, plate=None):
    x0 = -length / 2
    parts = []
    if plate:
        pr, pt = plate
        parts.append({"type": "cylinder", "group": "root", "from": [r(x0), r(pr - 0.2), 0],
                      "to": [r(x0 + pt), r(pr - 0.2), 0], "radius": r(pr), "sides": 4})
        x0 += pt * 0.5
    # Behind a root plate the butt needs no end; the far end stays open, a dark hole
    # at the distances this model is drawn.
    # Four sides whose faces, not corners, lie at the trunk's radius, as wide as the
    # full model's six-sided trunk.
    parts.append({"type": "cylinder", "group": "bark", "from": [r(x0), r(0.85 * r0), 0],
                  "to": [r(length / 2), r(0.85 * r1), 0], "radius": r(r0 * math.sqrt(2)),
                  "radius2": r(r1 * math.sqrt(2)), "sides": 4}
                 | ({"caps": False} if plate else {}))
    return parts


write('cover-log-3', 'Fallen log (3 m)', LOG, log(3.0, 0.26, 0.22, [(0.35, 1.1, 0.22, 0.11), (0.72, 2.3, 0.18, 0.09)]), 'bark')
write('cover-log-3-lod', 'Fallen log (3 m, far)', LOG, log_far(3.0, 0.26, 0.22), 'bark')
write('cover-log-6', 'Fallen log (6 m)', LOG,
      log(6.0, 0.34, 0.26, [(0.25, 0.9, 0.3, 0.13), (0.55, 2.2, 0.26, 0.11), (0.82, 1.4, 0.22, 0.1)]), 'bark')
write('cover-log-6-lod', 'Fallen log (6 m, far)', LOG, log_far(6.0, 0.34, 0.26), 'bark')
write('cover-log-10', 'Fallen tree (10 m)', LOG,
      log(10.0, 0.44, 0.28, [(0.42, 1.0, 0.36, 0.15), (0.74, 2.1, 0.3, 0.12)], plate=(1.05, 0.4)), 'bark')
write('cover-log-10-lod', 'Fallen tree (10 m, far)', LOG, log_far(10.0, 0.44, 0.28, plate=(1.05, 0.4)), 'bark')

# ---- Mushroom clusters ----


def mushroom(group, x, z, h, cap_r, cap_h, sides, lean=0.0, stem=0.5):
    """A stout stem, a cone from its base (`stem` × the cap's radius) to a point inside
    the cap, and the cap, a capped cone `cap_h` deep whose rim stands `h - cap_h` up."""
    return [
        cone("stem", (x, -0.02, z), (x + lean, h - 0.15 * cap_h, z), cap_r * stem),
        cone(group, (x + lean, h - cap_h, z), (x + lean, h, z), cap_r, sides=sides, caps=True),
    ]


# Brown: a stout pair and a small one, domed caps.
write('cover-mushrooms-brown', 'Mushrooms (brown)', {"cap": "cap-brown", "stem": "stem"},
      mushroom("cap", 0, 0, 0.15, 0.08, 0.06, 5, stem=0.55)
      + mushroom("cap", 0.09, 0.06, 0.1, 0.06, 0.045, 4, lean=0.012, stem=0.55)
      + mushroom("cap", -0.06, 0.07, 0.065, 0.042, 0.032, 4, lean=-0.008, stem=0.55))
# Tan: two tall parasols with flat caps on slender stems, and a button.
write('cover-mushrooms-tan', 'Mushrooms (tan)', {"cap": "cap-tan", "stem": "stem"},
      mushroom("cap", 0, 0, 0.2, 0.095, 0.035, 5, stem=0.3)
      + mushroom("cap", 0.11, -0.05, 0.14, 0.075, 0.03, 5, lean=0.018, stem=0.3)
      + [cone("cap", (-0.06, -0.01, 0.05), (-0.06, 0.055, 0.05), 0.038, sides=4, caps=True)])
# Red: three small ones with pointed caps, in a muted brick red.
write('cover-mushrooms-red', 'Mushrooms (red)', {"cap": "cap-red", "stem": "stem"},
      mushroom("cap", 0, 0, 0.12, 0.065, 0.055, 5, stem=0.4)
      + mushroom("cap", 0.08, 0.035, 0.085, 0.05, 0.045, 4, lean=0.012, stem=0.4)
      + mushroom("cap", -0.02, -0.085, 0.075, 0.046, 0.04, 4, lean=-0.012, stem=0.4))

# ---- Stones ----

ROCK = {"rock": "patch"}
# Small: a lumpy dome 8 cm across. Stone: an angular block 16 cm across, a jittered
# four-sided column leaning a little. Large: a low lumpy stone 27 cm across.
write('cover-stone-small', 'Stone (small)', ROCK,
      [{"type": "blob", "group": "rock", "center": [0, -0.01, 0], "radius": [0.042, 0.045, 0.036],
        "half": True, "jitter": 0.3, "seed": 41}], 'rock')
write('cover-stone', 'Stone', ROCK,
      [{"type": "column", "group": "rock", "sides": 4,
        "rings": [{"y": -0.02, "r": 0.1}, {"y": 0.09, "r": 0.075, "x": 0.012, "z": -0.006}],
        "jitter": 0.22, "seed": 42}], 'rock')
write('cover-stone-large', 'Stone (large)', ROCK,
      [{"type": "blob", "group": "rock", "center": [0, -0.015, 0], "radius": [0.155, 0.11, 0.13],
        "half": True, "jitter": 0.22, "seed": 44}], 'rock')
print('ok')
