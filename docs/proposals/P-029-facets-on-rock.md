# P-029: Facets only where the ground is craggy

Status: done
Date: 2026-12-02
Origin: Niklas, signing off WP-2.14 (2026-12-02)
Phase: 2

## Question

Niklas, after walking on WP-2.14's 3 m facets: "I am considering smoothing the facets; we may want a nicer appearance for the smooth and friendly and cozy appearance we're going for? Perhaps only craggy and sharp rocks could have facets? Is it possible to distinguish between these?"

The question has two parts. Should soft ground (meadow, farmland, forest floor, dunes, snowfields) be shaded smoothly while rock keeps its facets? And can the renderer tell the two apart?

## What the code has today

- **Everything is faceted.** The style guide's first principle is "hard geometry, soft air" (`docs/visual-style.md`, Principles): the terrain and every model use per-face normals, which `flatShading` derives from screen-space derivatives. Its _Facets by design_ rule targets 20 to 60 m facets near the ground so mountains look carved.
- **Faces take one shade.** `src/render/world/terrain/landShading.ts` shades each face from its centroid: albedo, slope, height, landform and field cell, so field edges and snow lines follow facets.
- **What the shader knows per vertex.** Slope, the landform masks (`landform`, a vec3 from `src/world/gpu/landformMasks.ts`), the lithology's rock color, forest density, the land cover and the settled mask. It can therefore already tell rock from soil: the same terms decide where a face is drawn as bare rock.

## Can the renderer tell crags from soft ground?

Yes, from data it already has, and in keeping with Rule 13 (landform, biome, surface):

- **Slope.** Above about 35° the ground is rock in nearly every biome; the shader already draws rock there.
- **Landform.** The landform masks mark ridges, cliffs, badlands, strata and karst, which are craggy by nature; plains, terraces, fans and dunes are soft.
- **Rock.** The lithology says how hard the rock is: granite and limestone stand as crags, shale and loess round off.
- **Cover.** Snow, grass, crops and forest floor are soft whatever lies under them, up to the slope at which they cannot hold.

A single _cragginess_ value from 0 to 1, made from these four, can blend between a smooth normal and the face normal per pixel.

## Options

1. **Keep facets everywhere.** The look stays as the style guide describes it. Cost: none. The meadow at walking height keeps its large flat planes, which read as hard and angular rather than cozy.
2. **Smooth normals on soft ground, facets on crags.** The vertex shader gets a smooth normal from the height field (central differences on the grid it already samples). The fragment shader blends between it and the face normal by cragginess. Soft hills shade like rolling ground; cliffs, ridges and boulders keep their carved planes. Face colors stay per face on rock and become per pixel on soft ground, so field edges stop following facets. Cost: one normal per vertex (3 floats, which WP-2.40's slimmer vertex can absorb) and a few instructions per pixel; the style guide's principles 1 and the Facets rule change.
3. **Smoothing by distance.** Smooth shading near the camera and facets beyond a few kilometers, where facets give mountains their carved look from afar. Cost: as option 2, but the look changes as the player walks, which can read as popping.
4. **Option 2, with a stepped transition.** As option 2, but the blend is quantized into a few bands (soft, rounded, faceted) so the change from meadow to crag reads as a deliberate style rather than a gradient; the toy-like, painted feel stays.

## Recommendation

Option 4. It answers the cozy look Niklas wants on the ground the player walks on and keeps the carved mountains that make the ranges read from afar (pillar 3). It needs no new data, only a smooth normal and a blend in the shader. Build it as a small package after WP-2.40 (mountain ridges), since WP-2.40 changes the vertex format the smooth normal would share; judge it on renders of a meadow, a forested hill, a farm valley, a granite ridge and a sandstone cliff at walking height and from 2 km, before and after. The style guide's principles and its _Facets by design_ rule change in the same commit.

P-022's micro-facets near the camera (bump detail of 0.5 to 4 m, WP-2.34) would follow the same cragginess: stepped on rock, soft on grass.

## Decision

Niklas, 2026-12-02: as recommended, option 4, as WP-2.42 after WP-2.41 (P-032's hills).

Superseded on 2026-12-03 (D-230): after seeing option 4 built (WP-2.42 and 2.42b), Niklas chose smooth shading everywhere, crags included, with smooth transitions between covers; built in WP-2.42c.
