# P-021: The close-range look: materials, trees and the forest floor

Status: open
Date: 2026-11-30
Origin: Niklas (2026-11-30)
Phase: 2

## Question

The world reads well from a few hundred meters up and from orbit. At a character's eye, 1.7 m above the ground, it reads less well: every surface has the same hard facets, trees look like boulders on sticks, and a forest has no floor. How should Wanderglobe look at close range while keeping its cartoony, low-poly, flat-shaded style?

Niklas's brief, 2026-11-30:

1. Tune shading per material: sharp facets for rock and cliffs, with the crisp cuts between rock and snow kept; softer shading for meadows, snow and sand. Evaluate how materials should meet.
2. Make trees hold up close while keeping solid low-poly canopies: chunky trunks, visible roots, clustered faceted canopy shapes, variation per species and biome.
3. Avoid heavy alpha transparency because of overdraw in the browser; evaluate limited alpha cards only where they clearly pay off.
4. Treat the forest floor as part of the tree's look: undergrowth, ferns, roots, fallen logs.

This proposal covers the world view of Part I of `docs/visual-style.md` from 0 to about 300 m. It builds on P-017 (terrain level of detail), whose packages already plan 3 m facets (WP-2.14), micro-relief (WP-2.15), trees in place of the near canopy shell (WP-2.16, D-081), local variation and the grass carpet (WP-2.17) and impostors (WP-2.18). It changes none of those decisions; it says what the surfaces and trees they deliver should look like.

## What the code has today

An audit of the terrain shader, the forest layer, the ground cover and the model kit on 2026-11-30. Triangle counts were measured with the model builder; the model sheets come from `tools/models.preview.ts`.

### Terrain shading

- **One facet switch for everything.** `facetNormal` (`src/render/world/terrain/facets.ts`) blends the screen-space face normal over the smooth vertex normal by `LandShading.facets`, a single uniform set to 1. Every material is equally faceted: a meadow, a sand beach and a granite cliff all show the same hard plates.
- **Albedo held per face.** `FaceSampler` (`faceShading.ts`) evaluates the land's inputs at each triangle's centroid, with a per-face hash, and geomorphs from the parent's faces. Its `strength` argument already allows evaluating at the fragment instead (0) or at the face's center (1), but it is fed the same global uniform.
- **Shade steps.** `faceShade` (`landShading.ts`) picks one of four shades per face (albedo × 0.84–1.14) from low-frequency noise, slope, elevation, moisture and the face's jitter. The ±15% spread is the same on every material.
- **Rock and snow per face.** `rockCover` switches a face to rock above a slope of about 0.52 (27°), with jitter; three rock shades per face; layered red strata in dry sedimentary rock. `snowCover` switches a face to snow below 0 °C, never on faces steeper than about 30–45°, with a patchy band near the snow line. Both are hard steps along facet edges. This is the look of the `range` and `alpine` renders and it works: the gray rock between snowfields reads as carved.
- **Lighting.** `shadeDiffuse` (`src/render/world/lighting/planetLighting.ts`) is Lambert (`max(N·L, 0)`) plus sky light weighted by how much sky the normal sees and by `skyLean` (0.5). No material takes light differently from another, apart from snow's sparkle and the wet sheen.
- **Micro-facets** (`microFacets.ts`): three octaves of virtual facets (4 m, 1.2 m, 0.45 m) by land cover, within 600 m. Off by default (`strength` 0) because of their cost; P-017 retunes them in WP-2.15.
- **Forest on the ground.** Under forest density above the canopy threshold, the land shader paints the ground in the canopy's color (`landShading.ts`, the `canopy` mix). From afar that is right: the ground is the forest's mass. Up close, once D-081's near trees replace the shell, that green-painted ground will be the forest floor, and it is the wrong color.

### Trees

Measured with the builder (triangles; height and crown width in meters):

| Model                                       | Triangles | Height |  Width | Construction                                        |
| ------------------------------------------- | --------: | -----: | -----: | --------------------------------------------------- |
| `tree-oak`                                  |        70 |   14.8 |   14.6 | 5-sided tapered trunk, three 20-triangle icospheres |
| `tree-fir`                                  |        50 |   19.0 |    9.8 | 5-sided trunk, four 6-sided cones                   |
| `tree-pine`                                 |        58 |   17.0 |   11.3 | trunk, one fork, two icospheres                     |
| `tree-broadleaf`, `tree-birch`              |        50 |     15 |  10, 7 | trunk, two icospheres                               |
| `tree-poplar`                               |        30 |   18.7 |    5.5 | trunk, one stretched icosphere                      |
| `tree-acacia`                               |        44 |    8.6 |   12.5 | forked trunk, one flat icosphere                    |
| `tree-shrub`                                |        20 |    2.1 |    4.1 | one icosphere                                       |
| `tree-dead`, `tree-bare`, `tree-birch-bare` |     26–50 |   9–15 | 5.5–10 | trunk and angular limbs                             |
| far models (`*-lod`)                        |     18–28 |        |        | one cone or one icosphere on a trunk                |

- **Crowns.** A crown is one to three detail-0 icospheres (20 triangles each) with a radial jitter of 0.24. On an oak, each crown triangle is about 5 m across. At 500 m that is a pixel or two and reads as foliage; at 10 m one triangle fills a large part of the screen and the crown reads as a boulder.
- **Trunks.** A 5-sided tapered prism without caps, sunk 1 m into the ground. It meets the ground as a straight post: no flare, no roots. The fir's trunk is 1.5 m across at the base on a 19 m tree (8% of its height, under Part I's tenth).
- **Between trunk and crown.** No limbs, except the pine's single fork and the acacia's. The crown sits on the trunk like a cap.
- **Variation.** One model per kind. Each instance varies scale (0.8–1.25 in open land), yaw and a shade multiplier. At a forest edge seen from 20 m, the repetition of one oak shape is visible; Part I's _What to Avoid_ lists uniform scatter of identical trees.
- **Shading.** `MeshBasicNodeMaterial` with the builder's face normals, baked per-vertex occlusion multiplied into the color, `shadeDiffuse`, aerial perspective per vertex, autumn colors and snow on upward faces. Double-sided. No wind: grass and reeds sway, the trees beside them do not. No shadows cast.
- **Ranges.** Crowns only (no trunk) inside stands within 600 m, where the shell sinks to 60% of the canopy height and fills the gaps; whole trees on edges, fringes and in the open within 1.2 km; far models beyond 350 m. P-017's walk path records that under closed forest "the walk's view goes dark": from 2 m the shell closes over the camera. D-081 answers that with whole trees to about 1.5 km and the shell only beyond them.

### Ground cover and the forest floor

- Fifteen cover kinds of 20–40 triangles (`src/data/models/cover-*.json`): tufts, tussocks, flowers, reeds, bushes, boulders, a slab and pebbles. Grass tufts are 0.5 m tall; boulders up to 1.6 m.
- `coverMix` (`src/world/groundCover.ts`) returns nothing where forest density is over the canopy threshold: closed forest has no cover at all, by design, because the shell covers its ground.
- So the forest floor today consists of nothing: no litter color, no undergrowth, no logs, no roots. When D-081 lifts the shell near the camera, the player will walk on green-painted facets between bare posts.

### Renders

Seed 1983 on lavapipe, 2026-11-30, under the live weather (overcast with light rain):

- `range` (12 km over the highest summit): rock and snow cut per face read as carved, the look to keep.
- `treeline` (25 m over a river in conifer forest): the firs read as stacked cones and are distinct from each other, but under the overcast they are near black, since every crown face takes only the gray sky light. To the right, the canopy shell shows as a flat, angular dark slab among the crowns, the near-shell problem D-081 addresses.
- `hover` (5 m over the preview's meadow target): the frame is filled by dark green facets, the camera inside or under foliage. Not diagnosed here; worth a look when WP-2.29 adds its `meadow-close` view.

### What works and should survive

- Rock and snow decided per face, with the hard cut along facet edges, and the patchy snow line.
- Per-face albedo from face-center evaluation, with geomorphing that keeps a parent's shades through a split.
- The stand mosaic, edges, hedgerows, avenues, galleries and landmark trees (Part I, _Vegetation_): placement already gives forests structure.
- Solid, vertex-colored geometry with baked occlusion and no textures; seasons and snow on crowns.
- Ground cover that takes its color from the ground beneath it.

### What fails at close range

1. Soft ground (meadows, snow fields, sand) shows the same hard plates as rock, so nothing distinguishes a rock face from a hillside except color. With WP-2.14's 3 m facets and WP-2.15's hillocks, the plates get smaller and more numerous; on grass that reads as crumpled paper rather than rolling ground.
2. Every transition between materials is either a facet-locked step (rock, snow, farmland) or a wide smooth mix (moisture, the forest edge). There is no rule for which to use where.
3. Trees have no anatomy at the scale a walker sees: no flare, no roots, no limbs, crowns of a few large triangles.
4. Trees do not move and cast no shadows; next to swaying grass they look pasted on.
5. The forest floor does not exist.

## References: World of Warcraft and Valheim

Niklas named both games. Neither is flat-shaded: World of Warcraft paints its lighting into textures, and Valheim combines low-polygon models with low-resolution textures and modern lighting. What carries over is their decisions about shape, contrast and clustering, not their texturing.

|                   | World of Warcraft                                                                                                           | Valheim                                                                                               | In Wanderglobe's style                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Ground**        | Hand-painted ground textures, blended softly between layers per terrain chunk; the painting carries light and color patches | Soft, painted-looking blends of grass, dirt and stone over a heightmap that undulates at a few meters | Soft materials soften their shading (smooth normals, wrapped light); color patches stay per face; no wide blends (below) |
| **Rock**          | Chunky, exaggerated rock forms with strong planes                                                                           | Angular, crisp rocks against soft ground; the contrast is much of the look                            | Rock keeps full facets; the soft ground around it makes it read harder than today                                        |
| **Trunks**        | Thick, exaggerated trunks with flared bases and roots that grip the ground; the trunk is a character                        | Mid-poly trunks with roots on the large trees of the dark forests                                     | Flared trunks and three to six root buttresses on every near tree                                                        |
| **Crowns**        | A few large leaf masses with painted light and dark sides, built from alpha-tested leaf cards                               | Alpha-tested leaf cards in clusters                                                                   | Clusters of solid faceted masses with baked light-to-dark gradients; no leaf cards                                       |
| **Grass**         | Short-range ground clutter that fades out near the camera                                                                   | A dense carpet of alpha-tested grass that shows the ground's shape                                    | Solid instanced tufts (P-017's grass carpet, WP-2.17), the terrain's color matching their mean beyond                    |
| **Forest floor**  | Dark forests are set dressing: roots, logs, mushrooms, fog                                                                  | Dark forest floors with roots, boulders, mushrooms, fallen trunks; trees fall and leave logs          | A floor kit with litter colors, ferns, logs, stumps and roots, placed by rules a player can learn                        |
| **Light**         | Mostly baked; mood from palette per zone                                                                                    | Shadows, volumetric fog, light shafts, ambient occlusion, depth of field                              | Volumetric fog and aerial perspective exist; add sun flecks on the floor and leaf translucency; no depth of field        |
| **Zone identity** | Each zone has a palette and a tree species set (bright meadow oaks, then dark twisted woods a short walk away)              | Biomes are recognizable by tree species alone                                                         | Species sets and proportions by biome and stand; zones already shift palettes (D-044)                                    |

Two lessons stand out. First, both games put their effort into the trunk and its junction with the ground, because at a character's eye height the trunk, not the crown, fills the view; a crown is mostly seen from below and against the sky. Second, both games make rock read hard by keeping the ground around it soft. Wanderglobe today makes everything equally hard, so rock loses its contrast.

## Options

### Softer shading for soft materials

The shading normal and the albedo are two separate levers.

- **A. Facet weight per material.** `facetNormal` already takes a blend weight; feed it a per-material value instead of the global uniform. A meadow at weight 0.35 shades as rolling ground with a hint of its facets; rock at 1.0 keeps its plates. Cost: none beyond computing the weight, which comes from the rock and snow covers the shader already has. Risk: the smooth normal is the mesh's interpolated vertex normal, so it must morph with the geometry or it pops at splits; WP-2.13's CDLOD provides normals from the height pages, morphed with the vertices.
- **B. Wrapped light per material.** `shadeDiffuse` gains a wrap term, `max(N·L + w, 0) / (1 + w)`: the terminator moves past 90° and the dark side of a slope lifts. Rock at w = 0 keeps its hard terminator; grass at w = 0.35 loses the black-and-white look between facets that face the sun and those that do not. Foliage gains from the same term (light through leaves). Cost: one add and one multiply.
- **C. Smaller shade spread on soft materials.** Keep four shades per face, but halve their spread on meadows, snow and sand near the camera. The painted mottle stays; the plate edges stop shouting.
- **D. Albedo at the fragment.** `FaceSampler` with strength 0 on soft materials, so color varies continuously inside a face. This drops the per-face color rule, which is what gives the world its painted look from altitude. Not recommended.

A, B and C combine; each is a few lines. A alone leaves the plates visible through the albedo steps; C alone leaves the normals hard. Together they turn a meadow from plates into a hillside while the color still steps by face.

**Distance.** From 2 to 10 km, facets of 20–40 px are the patchwork the style asks for (Part I, Principle 6), and a fully smooth meadow would read as a blurred heightmap. The facet weight of soft materials should therefore rise with distance, from its near value within about 300 m to 0.8 by 3 km. Whether that ramp is needed is a question for the renders; both versions are cheap to compare.

### How materials meet

Four kinds of edge exist or are possible:

| Edge           | How                                                                                                                | Look                                                               | Where it fits                                                                                        |
| -------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| **Facet step** | A per-face decision (today's rock and snow)                                                                        | Jagged, carved, follows the mesh                                   | Any edge where a hard material is involved: rock, cliff, scree, ice                                  |
| **Contour**    | A per-fragment threshold of the smooth cover plus noise of 2–8 m wavelength, antialiased over one pixel (`fwidth`) | A crisp, organic line, like a brushstroke; independent of the mesh | Edges between two soft materials: snow on a meadow, sand into grass, meadow into forest floor, marsh |
| **Gradient**   | A smooth mix over meters to kilometers                                                                             | Soft, photographic                                                 | Tints only: moisture, season, wetness, zone shifts; never between two materials                      |
| **Dither**     | A screen-space pattern (as the smoke puffs fade)                                                                   | A visible dissolve                                                 | Not on terrain: without temporal filtering, a dither shimmers at walking speed                       |

The forest's edge already uses a contour (density thresholded per fragment), and it is one of the crisper features of the current renders. The proposal is to make that the rule for soft pairs and keep the facet step for every edge that touches rock.

**Rule: the harder material owns the edge.** If either side of an edge is rock, cliff, scree or ice, the edge follows the facets. If both are soft, it is a contour. Snow cannot lie on faces steeper than about 30–45°, so the rock-snow cut on mountains stays exactly as it is. On a gentle meadow, by contrast, the snow line becomes a rounded, drift-like contour instead of a staircase of triangles.

The contour's noise must fade with the pixel's footprint (as `detailNoise` does), so that from altitude it degrades to the face's value and never crawls.

### Trees at close range

- **A. More polygons on today's shapes.** Detail-1 icospheres (80 triangles) and 8-sided trunks. Smoother blobs, same lack of anatomy. Round blobs also read less stylized than faceted ones. Not recommended.
- **B. A near model with anatomy (LOD0).** A third level of detail within about 150 m, 60–300 triangles (shrubs from 60, trees from 120): a flared trunk, roots, two to four limbs, a crown of five to nine faceted clusters; today's 40–80-triangle models rebuilt from the same hull as the middle level, and the far models kept. Variation from seeded shape variants per species. Recommended.
- **C. Leaf cards.** Alpha-tested quads with leaf textures, as both reference games do. Contradicts _Color by face, not by texture_; costs overdraw (below). Not recommended.

### Where alpha cards pay off

An alpha-tested card discards fragments, and on most GPUs a shader that discards loses early depth rejection, so every card layer along a ray is shaded. In closed forest on an 8 m lattice, a ray from 1.7 m crosses three to six crowns within 50 m; ten cards per crown give a depth complexity of 30 to 60 for those pixels. Solid crowns give about one shaded layer, since early depth testing rejects what is behind the nearest. Alpha testing without multisampling also aliases into shimmer, and alpha blending needs sorting. So:

| Use                                        | Verdict              | Why                                                                                                                                 |
| ------------------------------------------ | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Leaf cards on crowns                       | No                   | Overdraw in exactly the dense view that costs most; contradicts color by face                                                       |
| Grass carpet                               | No                   | Solid tufts cost about 70 k triangles within 40 m (6 clumps/m², 12 triangles each), with no overdraw                                |
| Fern fronds, palm fronds                   | No                   | Thin solid blades (the builder's `wing` part) do it                                                                                 |
| Impostors for lines and singles (WP-2.18)  | Yes, already planned | One alpha-tested quad per tree beyond 1.2 km; few pixels, depth complexity near 1                                                   |
| Twigs on bare winter trees                 | Trial                | Fine twigs are what makes a winter broadleaf read as a tree; solid twigs of that size alias. One or two cards per tree within 100 m |
| Hanging moss in cloud forest and mangroves | Trial                | Strands that solid geometry cannot afford; few trees carry them                                                                     |

For the trials: alpha test (never blend), opaque pass, depth write, alpha-to-coverage when multisampling is on, at most two cards per tree, a fade with pixel coverage, and a measured budget (below). They come after WP-2.18, which builds the alpha-tested path for impostors anyway.

### The forest floor

The floor needs three things, and all three can be generated:

1. **A ground material near the camera.** Under closed forest within the whole-tree range, the land shader switches from the canopy color (right from afar) to litter colors keyed to the stand: rust needles under conifers, brown leaf litter under broadleaf (brighter in autumn after leaf fall), dark loam with green under rainforest, moss where it is cold and wet. The switch distance follows the trees' range, so from altitude the shell and the painted canopy are unchanged.
2. **Light under a canopy.** Without tree shadows, a lit floor under a closed canopy is the strongest sign of a fake forest. A cheap analytic stand-in: sunlight on the floor scaled by the canopy's openness, broken by sun flecks (cell noise of 1–3 m, thresholded, drifting slowly with the wind), and sky light reduced by closure. The trunks' lower parts take the same darkening. A shadow cascade for trees near the camera would replace the stand-in later (Decision, question 6).
3. **Undergrowth by rules.** Ferns in moist, shady broadleaf and temperate rainforest; little under dense spruce-like conifer stands (needle litter suppresses it, as in real boreal forest); low shrubs in open pine stands; logs more frequent in tall, old stands and fewer near settlements, where wood is gathered; cut stumps near settlements and along roads; fallen trunks lying mostly downwind of the prevailing wind, as windthrow lies. Each is a reason a player can discover (pillar 1).

## Recommendation

Options A, B and C for soft materials with a distance ramp; the edge rule above; near trees with anatomy (option B); no alpha on trees but the two trials after WP-2.18; the forest floor as material, light and undergrowth.

### Principles for Part I

Additions to `docs/visual-style.md`, Part I, when the packages land:

1. **Hard rock, soft ground.** Rock, cliffs, scree and ice keep full facets and a hard terminator. Meadows, snow on gentle ground, sand and the forest floor shade softly near the camera and grow more faceted with distance.
2. **The harder material owns the edge.** Edges that touch rock follow the facets; edges between soft materials are crisp contours; gradients are for tints only.
3. **The trunk is the tree at eye height.** Near trees have flared trunks, roots that grip the ground and limbs that carry the crown; crowns are clusters of faceted masses, never single blobs.
4. **A forest has a floor.** Under trees near the camera: litter colors by stand, light broken by the canopy, and undergrowth placed by rules.
5. **Solid before alpha.** Alpha-tested cards only for impostors and where a trial shows they pay; never alpha blending on vegetation.

_What to Avoid_ changes "Smooth shading on models or close terrain" to "Smooth shading on models, rock or cliffs"; _Rendering Model_ changes "All models and terrain use per-face normals" to say that soft terrain materials blend toward the smooth normal near the camera.

### Material and shading table

Facet weight 1 is today's look; 0 is fully smooth. "Near" is within about 300 m; "far" from 3 km. Wrap is `w` in `max(N·L + w, 0) / (1 + w)`. Shade spread is the per-face albedo range near the camera (today ±15% for every material). All figures are starting values to be tuned on the renders.

| Material                                          | Gate (rule 13 layer)                  | Facet weight near → far      | Wrap | Shade steps (near)                           | Fine detail                             | Edges                                                        |
| ------------------------------------------------- | ------------------------------------- | ---------------------------- | ---: | -------------------------------------------- | --------------------------------------- | ------------------------------------------------------------ |
| Hard rock (granite, schist, limestone, basalt)    | slope, lithology (landform)           | 1.0 → 1.0                    |    0 | 3 per face, ±12%                             | micro-facets: chiseled planes           | owns them: facet step                                        |
| Layered cliff (strata)                            | layered rock in dry climate           | 1.0 → 1.0                    |    0 | stratum shade per 75 m band, shale foot      | ledges (WP-2.15)                        | facet step                                                   |
| Scree and talus                                   | below rock faces                      | 0.85 → 1.0                   |  0.1 | 3 per face, ±10%                             | boulders (cover), talus micro-relief    | facet step                                                   |
| Glacier ice                                       | glaciation                            | 0.7 → 1.0                    |  0.1 | 2 per face, ±5%                              | glints                                  | facet step against rock; contour against snow                |
| Snow on gentle ground                             | temperature, slope                    | 0.3 → 0.8                    | 0.25 | 2 per face, ±3%                              | sparkle                                 | facet step against rock; contour against soft ground         |
| Meadow, grassland, pasture, alpine meadow, tundra | biome                                 | 0.35 → 0.8                   | 0.35 | 4 per face, ±7%                              | grass carpet, hillocks; no micro-facets | contour                                                      |
| Moor and heath                                    | biome                                 | 0.4 → 0.8                    |  0.3 | heather and peat patches, ±8%                | tussocks                                | contour                                                      |
| Farmland                                          | settled, farmable                     | 0.5 → 0.8                    |  0.3 | field color per cell (today)                 | furrows (micro-facets)                  | field edges as today                                         |
| Sand (beach, sand sea, dunes)                     | cover, biome                          | 0.25 → 0.7                   |  0.2 | 2 per face, ±4%                              | ripples (micro-facets), dunes (WP-2.15) | contour; facet step against rock                             |
| Dry ground, desert pavement                       | aridity                               | 0.6 → 0.9                    | 0.15 | 3 per face, ±10%                             | grit (micro-facets)                     | contour; facet step against rock                             |
| Marsh and mud                                     | cover                                 | 0.4 → 0.8                    |  0.3 | 2 per face, ±6%; pools as water              | reeds; sheen when wet                   | contour                                                      |
| Salt flat                                         | closed basin                          | 0.2 → 0.6                    |  0.1 | 1 shade                                      | crust rings (today)                     | contour                                                      |
| Forest floor (new)                                | closed forest within the trees' range | 0.45 → (canopy color beyond) |  0.4 | litter shades by stand, ±10%                 | floor kit, roots                        | contour against meadow, following the forest density contour |
| Canopy shell                                      | forest beyond the trees' range        | 1.0 → 1.0                    |  0.2 | stand shade per face (today)                 | none                                    | its own edge (today)                                         |
| Tree crowns                                       |                                       | model normals (1.0)          |  0.3 | 2–3 cluster groups, light on top and outside | wind flutter; translucency at low sun   |                                                              |
| Tree bark                                         |                                       | model normals (1.0)          | 0.05 | per-face color; birch rings                  |                                         |                                                              |
| Cover plants (tufts, ferns, bushes)               |                                       | model normals (1.0)          |  0.3 | from the ground's color (today)              | sway (today)                            |                                                              |
| Boulders, logs, stumps                            |                                       | model normals (1.0)          |    0 | per-face; moss or snow on tops               |                                         |                                                              |

Micro-facets become rock, grit, furrows and ripples only. Soft ground takes its fine shape from hillocks and the grass carpet instead, which also removes the micro-facets' most expensive case: the meadow pixels that fill most of a walker's frame.

**Translucency.** At a low sun behind a crown, leaves glow. A crown face that faces away from the sun gains `0.15 × sunlight × leaf color × max(−N·L, 0) × max(V·(−L), 0)²`: a few multiply-adds that make a backlit forest edge at golden hour read as foliage rather than a dark mass (Principle 5, light does the drama).

### Edge pairs

|                  | Rock, cliff   | Scree | Ice     | Snow    | Meadow                         | Sand    | Forest floor |
| ---------------- | ------------- | ----- | ------- | ------- | ------------------------------ | ------- | ------------ |
| **Scree**        | facet         |       |         |         |                                |         |              |
| **Ice**          | facet         | facet |         |         |                                |         |              |
| **Snow**         | facet (today) | facet | contour |         |                                |         |              |
| **Meadow**       | facet         | facet | facet   | contour |                                |         |              |
| **Sand**         | facet         | facet |         | contour | contour + tufts on the seam    |         |              |
| **Forest floor** | facet         | facet |         | contour | contour on the density contour | contour |              |
| **Marsh**        | facet         |       |         | contour | contour                        | contour | contour      |

Cover hides the seams that remain: boulders where meadow meets rock (talus already does this below cliffs), tufts where sand turns to grass, ferns along the forest edge.

### Tree kit at close range

Three levels of detail and the two far layers:

| Level        | Range (laptop tier)         | Triangles | Construction                                                                       |
| ------------ | --------------------------- | --------: | ---------------------------------------------------------------------------------- |
| LOD0, near   | 0–150 m                     |    60–300 | flared trunk, roots, limbs, clustered crown; 3 shape variants per species          |
| LOD1, middle | 150–400 m                   |     40–80 | today's models rebuilt from the LOD0 hull, so the silhouette matches at the switch |
| LOD2, far    | 400 m–1.5 km                |     18–28 | today's far models                                                                 |
| Impostors    | 1.2–4 km, lines and singles |         2 | WP-2.18                                                                            |
| Canopy shell | 1.5–12 km                   | (terrain) | D-081                                                                              |

LOD switches pop when silhouettes differ. LOD1 derived from LOD0's hull, with hysteresis on the switch distance, should make the swap invisible at 150 m (an oak's cluster is then about 25 px); a dissolve comes only if the pop check reports otherwise.

**Anatomy rules** (to replace _Proportions and Variation_'s first point):

- **Trunk.** Width at least a tenth of the height above the flare (the fir rises from 8% to 10%). A flare to 1.6–2.2 times the trunk's radius over its lowest 0.5–1.2 m. Six or seven sides near the camera. A slight bend in some variants; trees on slopes steeper than about 15° take a variant whose base curves out of the slope and up, as trees on creeping soil do. The base stays on the local vertical (Part I keeps "without tilt").
- **Roots.** Three to six buttresses, each a wedge reaching 1.0–1.8 trunk diameters out and sinking 0.3 m into the ground at its tip, so slopes up to 30° never show their undersides. Rainforest emergents get tall plank buttresses; mangroves stand on stilt roots.
- **Limbs.** Two to four thick limbs (at least a quarter of the trunk's width) from the trunk into the crown clusters, visible from below; no thin branches.
- **Crown.** Five to nine clusters for a broadleaf, each 2.5–4.5 m across, overlapping by about a third; notches between clusters break the silhouette, but no holes show sky through the crown. Upper and outer clusters lighter, lower and inner darker, as both references paint them; the builder's baked occlusion adds the rest.
- **Conifer tiers.** Seven- or eight-sided cones whose lower rim alternates in radius, so each tier ends in drooping points; tiers offset a little from the axis; a narrow leader at the top. The silhouette of drooping tiers is what tells a fir from a cone at 20 m.
- **Wind.** The vertex shader bends a tree by the square of its height fraction with the wind field the ground cover already reads (`airVelocity`), and gives each crown cluster its own flutter phase. Amplitude about 1% of the height in a breeze and 4% in a gale.

**Species at LOD0:**

| Kind                    | Biomes, stands                         | LOD0 construction                                                     | Triangles | Status                  |
| ----------------------- | -------------------------------------- | --------------------------------------------------------------------- | --------: | ----------------------- |
| Fir                     | boreal, cold conifer stands, mountains | 5 drooping star-rim tiers, flared trunk, 3 roots                      |   140–180 | rebuild                 |
| Pine                    | warmer conifer stands, Mediterranean   | tall bare trunk with a lean, 2–3 limbs, 3–5 flat clusters (umbrella)  |   150–200 | rebuild                 |
| Oak                     | temperate broadleaf, landmark trees    | short massive trunk, 5 roots, 3–4 limbs, 7–9 clusters                 |   220–300 | rebuild                 |
| Broadleaf               | temperate and warm broadleaf           | straighter trunk, 4 roots, 2–3 limbs, 5–7 clusters                    |   180–240 | rebuild                 |
| Birch                   | edges, clearings, banks, the cold      | pale trunk with dark rings (per-ring color), drooping narrow clusters |   140–180 | rebuild                 |
| Poplar                  | rows along roads                       | column of 3–4 stacked narrow clusters                                 |   120–160 | rebuild                 |
| Acacia                  | savanna                                | forked trunk, 2–3 flat layered discs                                  |   140–180 | rebuild                 |
| Shrub                   | fringe, hedges                         | 3–5 clusters, no trunk                                                |    60–100 | rebuild                 |
| Dead tree, snag         | arid land, tundra, old stands          | broken top, angular limbs, roots                                      |    80–120 | rebuild                 |
| Rainforest emergent     | tropical forest                        | tall trunk, plank buttresses, flat high crown                         |   200–280 | new                     |
| Palm                    | tropical coasts                        | ringed trunk (column rings), 6–8 solid fronds (`wing`)                |   120–180 | new (planned in Part I) |
| Mangrove                | mangrove coasts                        | low crown on a cage of stilt roots                                    |   180–260 | new                     |
| Willow                  | river banks, wetland                   | short leaning trunk, drooping curtain clusters                        |   180–240 | new                     |
| Gnarled olive-like tree | Mediterranean scrub                    | short twisted multi-stem trunk, small gray-green clusters             |   140–200 | new                     |
| Krummholz fir           | at the treeline                        | low, flagged: tiers only on the downwind side                         |    80–120 | new                     |

The krummholz is the clearest case of a reason the player can find: the treeline's last firs point away from the prevailing wind, so a hiker reads the wind's direction from the trees.

**Variation.** Three seeded shape variants per species (cluster positions, limb angles, lean, root count) from one spec with a variant seed, plus today's per-instance scale, yaw and shade. An "old" variant (thicker trunk, a broken limb, a hollow) supplies landmark trees and a small share of tall, old stands. Proportions shift with climate: conifers narrower and denser where it snows, broadleaf crowns flatter in dry land, tropical trunks taller.

**Determinism.** The variant is chosen by a hash of the tree's cell with its own seed constant, separate from the position hash, so trees keep their places and only their shapes change (rule 5). The new species enter through the stand compositions in `src/world/canopy.ts`, which the CPU and the GPU placement share.

### Forest floor kit

New cover kinds, placed in closed forest within the trees' range:

| Kind                   | Where                                                         | Construction                                                                     | Triangles | Range | Density                                                          |
| ---------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------- | --------: | ----: | ---------------------------------------------------------------- |
| Fern clump             | moist broadleaf, temperate rainforest, shady edges            | 5–8 arched solid fronds (`wing`)                                                 |     30–50 |  80 m | clusters of 3–9 per 30 m² where moist; rare under dense conifers |
| Low shrub (berry bush) | open conifer stands, boreal pine                              | 3–4 small clusters                                                               |     20–30 | 100 m | patches                                                          |
| Sapling                | gaps, edges                                                   | a small near tree                                                                |     30–50 | 120 m | in gaps of the lattice                                           |
| Fallen log             | all forests; more in tall, old stands; fewer near settlements | 6-sided trunk, one broken end, mossy top group; some with an upturned root plate |     30–60 | 250 m | about 1 per 600 m²; aligned mostly downwind                      |
| Stump                  | cut near settlements and roads; broken in old stands          | flat pale top, or jagged                                                         |     12–24 | 150 m | rising toward settlements                                        |
| Deadfall               | under broadleaf                                               | 2–3 thick angular branch pieces                                                  |     10–16 |  80 m | scattered                                                        |
| Mushroom cluster       | on logs and stumps, damp ground, autumn                       | 3–6 capped stems                                                                 |     12–24 |  60 m | on logs                                                          |
| Mossy boulder          | wet, cold forest                                              | today's lichen boulder with a moss top                                           |     20–40 | 200 m | today's rock rules                                               |

Litter colors for the floor material, starting values in the palette's style (muted, value over hue):

| Stand               | Shades                                                          |
| ------------------- | --------------------------------------------------------------- |
| Conifer (needles)   | `#6E5238`, `#4A3A2A`, moss `#4E6436`                            |
| Broadleaf (leaves)  | `#6B5A3A`, `#7A6440`, moss `#56703A`; after leaf fall `#8A5A2E` |
| Rainforest (loam)   | `#3E3526`, `#3F5A30`                                            |
| Wet and cold (moss) | `#4E6A3A`, `#5E7A44`                                            |

### Performance budgets

For the G14 at the laptop tier (P-017's reference machine), on the benchmark's walk path, within P-017's frame budget (GPU: trees, impostors, cover and props ≤ 3 ms; terrain and shell ≤ 4 ms). Counts assume a 72° horizontal view and crowns on the 8 m lattice of closed forest, as in P-017:

| Part                         | Range      | Trees or items in view | Triangles | Draws |                                      GPU time |
| ---------------------------- | ---------- | ---------------------: | --------: | ----: | --------------------------------------------: |
| Terrain: shading by material |            |                        |         0 |     0 |           ≤ +0.3 ms over the base it lands on |
| Trees LOD0                   | 0–150 m    |                   ~220 |    ≤ 80 k |  ≤ 16 |                                               |
| Trees LOD1                   | 150–400 m  |                 ~1,350 |   ≤ 110 k |  ≤ 16 |                                               |
| Trees LOD2                   | 0.4–1.5 km |                ~20,500 |   ≤ 500 k |  ≤ 12 |                                               |
| Trees, total                 |            |                        |   ≤ 0.7 M |  ≤ 44 |                                      ≤ 1.5 ms |
| Wind sway                    |            |                        |           |       |                                      ≤ 0.1 ms |
| Forest floor kit             | ≤ 250 m    |                        |   ≤ 120 k |  ≤ 10 |                                      ≤ 0.4 ms |
| Alpha trials (twigs, moss)   | ≤ 100 m    |                        |    ≤ 20 k |   ≤ 2 | ≤ 0.2 ms; tested pixels' depth complexity ≤ 2 |

Today the trees take about 0.46 M triangles in about 100 draws at the laptop tier; P-017 estimated 0.6 M for whole trees to 1.5 km. LOD0 adds little to that, because only about 1% of the trees in view are within 150 m. The real costs are the vertex count of LOD2 (about 1.5 M vertices, since flat-shaded models do not share vertices) and the aerial perspective the tree vertex shader computes per vertex. For LOD1 and LOD2, aerial perspective per instance instead of per vertex removes most of that cost, since a tree at 400 m spans a negligible depth of air.

Trees and floor items with the same model draw as one indirect draw each (WP-2.16), nearest levels first, so early depth testing rejects most of the forest behind the first trunks.

### Work packages

Five packages and one trial, numbered after the current last id. Each hands over model sheets, renders and benchmark runs as the review rules ask.

1. **WP-2.29 Shading by material.** Facet weight, wrap and shade spread per material in `src/render/world/terrain/facets.ts`, `landShading.ts`, `terrainRenderer.ts` and `PlanetLighting.shadeDiffuse` (a wrap argument); the distance ramp; micro-facets limited to rock, grit, furrows and ripples; debug switches per material; a new render view `meadow-close` (1.7 m over a meadow running up to a rock outcrop). Part I's _Rendering Model_, _Terrain_ and _What to Avoid_ updated. _Done when:_ Niklas signs off the look on `meadow-close`, `hover`, `skid`, `beach`, `range` and `alpine`; the walk and gorge paths stay within +0.3 ms of GPU time. After WP-2.14, which brings the 3 m facets and the morphed normals that soft shading needs.
2. **WP-2.30 Material edges.** The edge rule: facet steps wherever rock is involved, contours between soft materials with footprint-aware noise, gradients for tints only. A GPU self-test that rock edges coincide with facet edges. _Done when:_ renders of a snow line on meadow and on rock, a beach into dunes and grass, and scree below a cliff show the rule, with no crawling contours in a 10 s flyover. After WP-2.29.
3. **WP-2.31 Near trees.** Builder parts in `src/render/common/models/` (`roots`; crown clusters; star-rim tiers; per-ring color on `column`, which already makes flared, bent trunks); a class `tree-near` of 60–300 triangles in `spec.ts`; LOD0 specs for the nine current kinds with three variants each; LOD1 rebuilt from the LOD0 hulls; wind sway and translucency; aerial perspective per instance for LOD1 and LOD2; LOD0 drawn by the current forest layer within 150 m. Part I's _Tree Kit_ and _Proportions and Variation_ rewritten. _Done when:_ model sheets pass the silhouette check (acceptance check 6) for every kind and variant; renders `treeline`, `hedgerows`, `gallery` and a new `tree-close` view (1.7 m at a forest edge, 10 m from an oak) are signed off; the walk path holds its frame budget; the pop check reports nothing at 150 m. Before WP-2.16, so that GPU placement inherits the three levels.
4. **WP-2.32 Forest floor.** The floor material under closed forest within the trees' range, cross-fading to the canopy color where the shell begins; canopy light (sun flecks and sky closure); the floor kit (fern, low shrub, sapling, log, stump, deadfall, mushrooms) with its placement rules in `src/world/groundCover.ts`; colliders for logs if Niklas so decides. _Done when:_ the walk path through closed forest shows trunks, roots, litter and logs with no dark sheet overhead; renders of a conifer and a broadleaf floor by day and at golden hour are signed off; budgets hold. Right after WP-2.16, whose whole trees uncover the floor, and before WP-2.17.
5. **WP-2.33 Species by biome.** Rainforest emergent, palm, mangrove, willow, the olive-like tree and krummholz; stand compositions and climate-driven proportions in `src/world/canopy.ts`; variant hashes kept apart from positions. _Done when:_ renders of a jungle river, a mangrove coast, a treeline and a Mediterranean slope are signed off; `tools/diversity.preview.ts` reports the new kinds; positions of existing trees are unchanged (a test). After WP-2.32.
6. **WP-2.34 Alpha-card trial** (optional). Twig cards on bare winter trees and hanging moss in cloud forest and mangroves, under the constraints above. _Done when:_ the winter walk on the G14 shows ≤ 0.2 ms for the cards and Niklas prefers the look; otherwise the trial is recorded as declined and the code removed. After WP-2.18.

In the run order (D-091), this places WP-2.29 after WP-2.14, WP-2.30 after WP-2.24, WP-2.31 before WP-2.16, WP-2.32 and WP-2.33 between WP-2.16 and WP-2.17, and WP-2.34 after WP-2.18. WP-2.29 could also run now on the 24 m mesh; it would need retuning after WP-2.14.

## Decision

Pending. Questions for Niklas:

1. **Hard rock, soft ground.** Accept soft shading for meadows, snow on gentle ground, sand and the forest floor near the camera, with facets returning with distance, and the rule that the harder material owns the edge? Recommendation: yes; judge the distance ramp on the renders.
2. **When.** WP-2.29 after WP-2.14 (recommended), or now on the 24 m mesh with a retune later?
3. **Near trees.** A third level of detail of 60–300 triangles (trees from 120) within 150 m, with the anatomy rules above? Recommendation: yes.
4. **Alpha.** No alpha on trees but impostors, and the twig and moss trial after WP-2.18? Recommendation: yes.
5. **Logs.** Fallen logs as colliders the walker steps over or goes around, or visual only? Recommendation: logs thicker than 0.5 m collide (a CPU record, as P-017 keeps for props with colliders); everything else on the floor is visual.
6. **Near shadows.** Tree shadows are the largest close-range gap this proposal leaves open; the sun flecks are a stand-in. A separate proposal for one shadow cascade within about 150 m for trees, buildings and figures? Recommendation: yes, after WP-2.32, measured against the same budgets.
7. **A fantasy accent.** Faintly glowing mushroom caps at night in some zones, as a zone recipe lever (D-060)? Recommendation: yes, rare, and only where a zone asks for it.

## Appendix: how to reproduce the audit

- Triangle counts and sizes: `buildModel` over the `tree-*` and `cover-*` specs (as `tools/models.preview.ts` prints with the triangle budgets).
- Model sheets: `MODELS=tree-oak,tree-fir,tree-pine,tree-broadleaf,tree-birch INK=0 npx vitest run --config vitest.tools.config.ts tools/models.preview.ts` → `tools/out/model-*.png`.
- World renders: `SEED=1983 VIEWS=treeline,hover,range` with `tools/render.preview.ts`.
