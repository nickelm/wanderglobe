# P-078: Trees of many shapes

Status: in build order
Date: 2026-12-29
Origin: Niklas, walking at Othlay and Puradach (2026-12-29): "The trees are so simple that I am thinking I need to up our tree game very soon. … we need more beautiful and varied trees."
Phase: 2

## Question

How do single trees become worth looking at, and forests varied, without losing the frame rate that the present trees give?

## What the code has today

- **One shape per kind.** `TREE_KINDS` holds nine: fir, pine, oak, broadleaf, birch, poplar, acacia, shrub and a dead tree; a palm is on its way (WP-2.235). Each has one near model in full leaf, and five of them a far one. A forest turns and scales that model, and shades it a little per tree. Every oak is the same oak.
- **Few triangles.** The class allows 420 per tree (`spec.ts`). A crown is a few soft lumps, or skirts for a conifer. Branches hardly show, and roots not at all.
- **Good paint.** Bark and leaf clusters are baked textures (WP-2.54a), crowns have painted light, a low sun shines through, and the seasons work. Niklas on that package: "I love it. It looks awesome." From afar the forests hold up; the weakness is near the eye.
- **The outline.** A crown's edge is the polygon of its lumps. Leaf cards along the rim were proposed twice (P-034, option 3; P-035, option 3) and never built.
- **The chain.** Mesh trees end near 200 m, impostors carry on to 2.6 km, and the canopy shell to 12 km. New shapes need impostors of their own.

## Options

1. **More specs in the present kit.** Three or four shapes per kind, written by hand as JSON. Quick, and the cost per frame barely rises, but every tree is still made of lumps.
2. **Trees grown offline.** A script grows them in headless Blender, as `tools/settlementKit/` makes houses: a trunk with a root flare, limbs that fork by the kind's habit, and leaf clusters as cards on the twigs. It writes GLB files with a near and a middle form. Each kind gets several shapes and ages. The engine keeps its bark, leaf paint, light, wind and seasons. Rule 11 wants models built in code from specs but for the settlement kit, so this needs an exception like D-1170.
3. **CC0 packs.** Free models, loaded at run time. Quick to try, but only the game may load them (D-698), the styles differ from ours, and other games show the same trees.

## Recommendation

Option 2, in two packages.

**WP-2.248, trees of many shapes.** Begin with oak, birch, fir and pine: four shapes each (young, grown, broad, old), about 1,500 triangles within 40 m, today's budget from there to 200 m, and impostors from the new shapes. A stand mixes ages, and the edge of a wood gets trees with low, wide crowns. First comes one oak, judged beside today's in the same light, before any other is made.

**WP-2.249, near the eye and landmark trees.** Roots that grip the slope, broken limbs, ivy and moss on the wet side, and the remaining kinds. Then rare great trees: a hollow oak at a crossroads, a leaning pine on a crag, a village's linden. They serve the forest floor's set pieces (WP-2.231) and give the player marks to steer by.

**Gates.** No more than 1 ms on the G14 in a dense forest, measured before the second kind is made. Leaf cards cost through overdraw, so they stay within 40 m and are cut out, not blended. The kit's download stays under 5 MB. Trees stand where they stand today, so no world changes.

## Risks

Overdraw in dense stands is the largest risk; if one oak already breaks the gate, cards go to the crown's rim alone. A visible change from the near form to the middle one is the second. Trunks may also grow thicker than the bodies the walker meets, so the collision records take the new radii.

## Decision

Accepted 2026-12-30, option 2 as recommended (D-1450; Niklas: "Yes, blender script. Sounds great!"). WP-2.248 and WP-2.249; the first oak begins at once.
