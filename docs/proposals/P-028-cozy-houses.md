# P-028: Cozy houses

Status: open
Date: 2026-12-02
Origin: Niklas, reviewing WP-2.4 (2026-12-02)
Phase: 2 (the look of settlements up close), 6 (interiors and quest givers' homes)

## Question

Niklas, signing off WP-2.4: "We will need more detailed houses at some point. Also maybe the fat and chunky houses" of the reference games. "Make them cozy and warm." How should a house look within a few hundred meters of the player, and how does it get there without breaking the building budget or the plans' look from afar?

## What the code has today

- **Plans.** WP-2.4's plans give every building a footprint, a height, a roof kind (gable, hip, shed, flat), a wall and a roof color from the style and a ruin state (`src/world/settlements/`). Nothing in the plan says where a door, a window, a chimney or a porch goes.
- **Meshes.** `src/render/world/city/cityMesh.ts` draws a building at three detail levels: prisms per block from 5 to 15 km, boxes of 14 to 16 triangles with a roof and 0.6 m eaves from 1 to 5 km, and under 1 km the same box with chimneys, cisterns, temple towers and a plinth band (`docs/visual-style.md`, Buildings). Walls are straight and plumb, roofs are planar, and every corner is a right angle.
- **Kit.** The settlement kit of WP-2.4d (townhouse, tower house, workshop, granary and the rest) and the older `house` and `house-large` are JSON specs within the building class's budget of 12 to 200 triangles (`src/render/common/models/spec.ts`). The plans' ordinary houses do not use them; the kit draws landmarks and the town scatter.
- **Night.** Windows are lit as emissive bands (WP-2.28 recasts them).

## What makes a house read as cozy

The reference games' houses share a few traits, which are proportions and silhouettes rather than polygon count:

1. **Exaggerated proportions.** Roofs take half or more of the height and overhang by a meter or more; walls are short and thick; doors and windows are large for the wall.
2. **Soft, imperfect lines.** Ridges sag, walls lean or bulge a little, roof edges curl, chimneys are crooked and fat. No line is quite straight.
3. **Stacked masses.** A jettied upper floor wider than the ground floor, a dormer, a lean-to, a porch, an outside stair: two to four masses per house rather than one box.
4. **Warm materials and light.** Thatch, timber and plaster in warm, saturated colors; stone plinths; warm light in the windows and smoke from the chimney at dusk.
5. **Clutter.** Barrels, crates, a woodpile, a fence, a flower box, a cart. Most of it belongs to WP-2.7's diorama kit.

## Options

1. **A house grammar under 1 km.** The plan's building record stays as it is; under 1 km a seeded grammar (`cityMesh.ts`, Kit level) turns each record into stacked masses: a ground floor, an optional jettied upper floor, a roof with sag and overhang from the style, one or two dormers, a chimney, a door and window frames as inset quads, within 200 triangles. The far levels keep today's boxes, so the silhouette from afar does not change. Cost: triangles near the camera rise by a factor of five to ten for the nearest few hundred houses; the city layer's chunks are rebuilt per level anyway.
2. **A kit of house models.** Twenty to thirty hand-tuned JSON specs per style (cottage, longhouse, jettied townhouse, farmhouse, cottage with a lean-to), picked by the plan's footprint and scaled to fit. Cost: houses repeat visibly; footprints of odd shapes fit badly.
3. **Both.** The grammar for ordinary houses, kit models for buildings with a role (inn, smithy, the quest giver's house, the temple), placed by the plan's landmarks and places.
4. **Proportions first, then detail.** Change only proportions and lines at every level now (roof share, overhang, sagging ridge, thick chimney, warm palette), which costs few triangles, and leave stacked masses and frames to a later package.

## Recommendation

Option 3, staged as option 4 first. A small package soon after WP-2.39 (walls and gates) changes the proportions and the palette at every level, with renders of a village from the road and from 2 km. Then the house grammar under 1 km, with role buildings from the kit, comes with or after WP-2.7's dioramas, which bring the clutter. Interiors, where the player enters a house, belong with P-025's openings and indoor light (WP-2.35, WP-2.36) and phase 6's settlements.

The budget of 200 triangles per building holds; the grammar spends it near the camera and nowhere else. The style guide's Buildings section changes with each package.

## Decision

Open.

## Note (2026-12-03)

Niklas, signing off WP-2.43: "The houses will need to be more fantasy-like in the future, but that may be a later concern." The houses of WP-2.43's lane view still read as plain boxes with gable roofs in a modern rural palette; the proportions, soft lines and stacked masses above are what would make them fantasy-like.
