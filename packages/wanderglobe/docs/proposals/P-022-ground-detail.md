# P-022: Ground detail near the player

Status: in build order (decided 2026-11-30, D-116 to D-122; WP-2.29 to WP-2.34)
Date: 2026-11-30
Origin: Niklas, 2026-11-30 (walking should feel like progress, not like crossing large flat panes)
Phase: 2 (walkable world)

**Merged in part into P-039** (`P-039-micro-terrain.md`, 2026-12-06; D-312 holds): the meso band (WP-2.32), the micro detail (WP-2.34) and the hedge banks of D-121 continue there, with the landform stamps and the human landscape. The near cover layer (WP-2.33) and this proposal's metrics, densities and collision classes stay here. P-039 retires the micro-facets, since the painted kit's relief (WP-2.43) does their work.

## Question

A player on foot sees the ground from 1.6 m up and crosses it at 1.6 m/s walking or 5.5 m/s running (`CHARACTER_TUNING`, `src/game/character/controller.ts`). What should that ground consist of, so that every few steps something passes: a rise, a stone, a fern, a rut? And how is it drawn at 60 fps in the browser without breaking the faceted look of `docs/visual-style.md` or the walker's collision?

The request names three bands of detail and a layer of objects:

- **Macro**, tens of meters: the world generator's terrain, as today.
- **Meso**, 1–3 m: hillocks, mounds, banks and small rises, generated on the GPU near the camera as real geometry, driven by the kind of ground, flat-shaded and solid underfoot.
- **Micro**, centimeters: shading and marks on the ground, such as wheel ruts and packed soil along roads, color variation and pebbles.
- **Near ground cover**: dense, instanced grass tufts, stones, ferns, stumps, fallen logs, mushrooms and boulders, close enough to the walker to give parallax.

The proposal audits the ground as the code draws it, defines the bands, compares ways to build each, sets densities and budgets, and proposes work packages.

## Relation to P-017 and P-016

P-017 (terrain level of detail, D-076 to D-082) decided how the terrain is drawn: CDLOD on GPU-resident pages (WP-2.12, WP-2.13), levels 11 and 12 with a GPU detail kernel and its CPU twin (WP-2.14, D-079), micro-relief by terrain type at 4–80 m wavelengths (WP-2.15), GPU placement of cover and trees (WP-2.16) and local variation with a grass carpet near the camera (WP-2.17). It stopped the mesh at 3 m spacing "for now" (D-078, tentative, to be revisited after the micro-relief renders).

This proposal builds on all of it and changes three things:

1. **It adds the meso band below D-078's 3 m**: two CDLOD levels finer than level 12, near the camera only. It asks Niklas to revise D-078.
2. **It gives the near cover its own package**, with new kinds, densities, distance fades and collision. P-017's grass carpet moves from WP-2.17 into it; WP-2.17 keeps patches, color patches, clustered scatter, boulders and wear masks.
3. **It gives the micro band a plan of its own**: ruts and packed soil on roads, finer micro-facets, color per cell, pebbles, and ground marks.

Names, so the bands do not collide with the code's words: P-017's _micro-relief_ (WP-2.15) is part of the **macro** band here, since its shapes are 4 m and larger and baked into the tile synthesis; the shader's _micro-facets_ (`microFacets.ts`) belong to the **micro** band. P-016's footpaths and trails (WP-2.6) are marks in the terrain shader and reuse the micro band's road profile. Its vignettes (WP-2.7, WP-2.8) stand on meso ground and can use the cover kit and the marks.

## What the code has today

### Resolution

Three grids stack under the walker. Figures at R = 500 km, from `vertexSpacing` (`src/render/common/terrain/quadtree.ts`) and the tile constants (`src/core/tiles.ts`):

| Level | Tile across | Mesh vertex spacing (64 segments) | Data texel (256 per tile) | What the code does at this level                                        |
| ----: | ----------: | --------------------------------: | ------------------------: | ----------------------------------------------------------------------- |
|     6 |     12.3 km |                             192 m |                      48 m | finest baked level (`MAX_BAKED_LEVEL`); baked detail stops at λ = 100 m |
|     7 |      6.1 km |                              96 m |                      24 m | bilinear from level 6, no render detail yet                             |
|     8 |      3.1 km |                              48 m |                      12 m | render detail: one octave, λ = 100 m                                    |
|     9 |      1.5 km |                          **24 m** |                       6 m | finest drawn level (`MAX_TILE_LEVEL`); render detail λ = 100 and 50 m   |
|    12 |       192 m |                               3 m |                    0.75 m | D-078's target (WP-2.14)                                                |
|    14 |        48 m |                            0.75 m |                    0.19 m | this proposal's finest level                                            |

The ground under the walker is the level-9 mesh: one quad every 24 m, split into two triangles of about 290 m² each. P-017's appendix says "about 6 m spacing" for level 9; that is the data texel, not the mesh. The style guide's 24 m is right.

### How flat the near ground is

Below the bake, `surfaceSampler` (`src/render/common/terrain/tileMesh.ts`) adds render detail to the bilinear level-6 height: per octave, `0.12 · (0.5 + relief) · λ/100 · noise`, where `relief` is the height change across two 48 m texels in each axis. Only octaves with λ ≥ 2 vertex spacings count, so level 9 gets λ = 100 and 50 m and nothing finer. On level ground, `relief` is near zero and the two octaves add about 6 and 3 cm. On a 5% slope they add about 0.6 and 0.3 m, spread over 50 to 100 m.

So on a meadow, a 24 m triangle meets its neighbors at angles of a fraction of a degree. With flat shading, the facets merge into panes of several hundred square meters at one shade. Walking, the player crosses one such facet every 15 s; running, every 4.4 s. Nothing in the geometry changes between those moments, which is what Niklas describes.

### Shading

- **Facet normal** from screen-space derivatives of the camera-relative position (`facets.ts`): one normal per triangle, no extra vertices.
- **Albedo per face** (`faceShading.ts`): every fragment evaluates the land shading at its face's centroid; a per-face jitter keyed by the global quad index, level and cube face picks one of three to five shades per biome. Under a morph, the evaluation slides from the parent face's centroid to the child's.
- **Smooth vertex normals** from height differences one sample apart; used only on skirts.
- **Gullies** as darker shade lines along the downslope direction, fading in below 2 km; snow sparkle; glints on wet ground and smooth rock.

### Micro-facets

`microFacets.ts` is a bump map that keeps the facet rule. It comes from the earlier project; its header records that the first version cut a 3D lattice of tetrahedra and aliased into moiré, and that the current one lays a 2D triangle lattice on the world-axis plane nearest the facet's normal, in wrapped coordinates, so the pattern stays fixed to the ground at float32 precision.

| Octave | Cell size | Lattice                    | Slope (grass, dry, rock) | Shade step (grass, dry, rock, snow) |
| -----: | --------: | -------------------------- | ------------------------ | ----------------------------------- |
|      1 |       4 m | axis-aligned               | 0.12, 0.12, 0.5          | 5%, 5%, 10%, 3%                     |
|      2 |     1.2 m | turned 45°                 | 0.35, 0.25, 0.3          | 7%, 5%, 6%, 0                       |
|      3 |    0.45 m | turned and sheared (det 3) | 0.14, 0.6, 0.08          | 4%, 10%, 3%, 0                      |

Each octave fades in between 4 and 9 pixels per cell and out toward `MICRO_RANGE` (600 m). A mask keeps them off water, pavement, towns and canopy. Crop furrows (0.7–1.1 m rows) and sand ripples (0.9 m) exist but are off by default. **The whole layer is off by default**: `strength` is a uniform initialized to 0, set from the debug panel (_Micro-facets_, 0–2) or `MICRO=x` in the render preview. Its GPU cost was never measured on the G14; the shader split of WP-2.11b switched off the land surface, the lights and the shine, not the micro-facets.

### Ground cover

`src/world/groundCover.ts` places cover as a pure function of the cell; `groundCoverLayer.ts` draws it.

- **Kinds**: 15 (tufts green and dry, tussock, three flower tufts, reeds, two bushes, five boulders and slabs, pebbles), 8–40 triangles each. No ferns, stumps, logs or mushrooms.
- **Density**: one cell per level-9 data texel (6 m), five candidate slots per cell. At most 0.14 items per m², clumped by value noise over blocks of five cells. Closed forest has none: "the canopy shell covers the ground".
- **Ranges**: 120 m (pebbles) to 800 m (large boulders); every item shrinks into the ground over the last 30% of its kind's range.
- **Placement**: on the CPU, per 190 m chunk, under a 3 ms budget; the headless benchmark measured 1.7 ms per frame on the walk and 7.2 ms on the gorge (P-017, appendix). Items sit on the plane of the level-9 triangle under them.
- **Drawing**: one instanced draw per kind; sway in the gusts; color from the ground under each item. On the G14 the cover costs 0.4 ms of GPU time on the walk and 2 ms on the gorge.

At 0.14 items per m², a walker passes, within 2 m on either side, at most one item every 1.8 m, most of them tufts of the same kind: a scatter on bare facets.

### Roads

Roads are lines in the terrain shader from per-tile segment lists (`roadShading.ts`), drawn in the soil's colors (D-100): dirt on local roads, packed gravel on main roads, setts near towns. The shader knows the unsigned distance to the segment and the segment's surface code. Nothing varies across or along a road: no ruts, no crown, no worn verge, no puddles.

### Collision

The walker asks `walker.groundAt`, which is `terrain.displaySurfaceAt` (`src/app/main.ts`): the render surface's height function evaluated at the exact point, or the height service (global grid and edits) before the tiles arrive. The controller steps up rises under 0.35 m, refuses climbs steeper than 50° over 0.6 m and follows the ground down 0.3 m per step. Ground cover has no colliders; boulders taller than 0.8 m are marked as landing obstacles (`OBSTACLE_HEIGHT`) for a later flying mount, and nothing reads the mark yet.

Two details matter for the meso band. First, `displaySurfaceAt` evaluates the smooth function, not the drawn triangle: on 24 m facets the difference is centimeters, on 0.75 m facets with 0.4 m mounds it could reach a decimeter. Second, the cover sits on the triangle's plane, so it already follows the drawn surface; anything finer must keep that property.

### Renders

The `hover` (5 m) and `skid` (20 m) views of seed 1983 rendered nearly black on lavapipe on 2026-11-30, with and without micro-facets; `skid` shows facets tens of meters across in deep shade. I did not trace why. The baseline package below adds a standing view on chosen ground instead of relying on these.

### What is missing, in short

| Need                            | Today                                                       |
| ------------------------------- | ----------------------------------------------------------- |
| Shape underfoot at 1–3 m        | none: 24 m facets, centimeters of detail on level ground    |
| Shape at centimeters            | micro-facets exist but are off by default and unmeasured    |
| Objects passing at arm's length | at most one item per 1.8 m of path within 2 m, mostly tufts |
| Forest floor                    | nothing under closed forest                                 |
| Roads read as used              | uniform color strips                                        |
| Collision with small objects    | none                                                        |

## The three bands

| Band  | Wavelength  | Height        | Source                                                 | Drawn as                                      | Where           | Collides                   |
| ----- | ----------- | ------------- | ------------------------------------------------------ | --------------------------------------------- | --------------- | -------------------------- |
| Macro | ≥ 6 m       | meters and up | world generator, tile synthesis, P-017's micro-relief  | CDLOD levels to 12 (3 m)                      | everywhere      | yes, through the CPU twin  |
| Meso  | 1.5–6 m     | 0.1–0.6 m     | meso field in the GPU detail kernel, by kind of ground | CDLOD levels 13 (1.5 m) and 14 (0.75 m)       | within 40–80 m  | yes, on the drawn triangle |
| Micro | under 1.5 m | 0.5–15 cm     | terrain fragment shader                                | normals and shades per cell, marks from lists | within 15–150 m | no                         |

The bands split by wavelength, so each is a low-pass version of the next, which CDLOD needs: the detail kernel adds an octave only where its wavelength is at least two vertex spacings, as `renderDetailOctaves` does today. A level-12 node shows no meso; levels 13 and 14 morph it in.

### Macro

Unchanged from P-017: the baked tiles, render detail and micro-relief by terrain type (WP-2.15), at up to 3 m spacing. One addition: the macro band carries P-017's _patches with character_ (200–600 m, WP-2.17), and the meso band reads their values, so one meadow is hummocky and the next smooth.

### Meso: options

**A. Two more CDLOD levels.** `MAX_TILE_LEVEL` to 14; the GPU detail kernel adds the meso field at levels 13 and 14; the finest level reaches at least 40 m from the camera, beyond the chase camera's farthest 25 m, so the walker always stands on it.

- For: one surface, one height function, one morph; no seams, by construction; the coplanarity, crack and pop checks of WP-1.11 cover it unchanged; pages for levels 13 and 14 are few (a level-14 node is 48 m across; about 16 nodes of each level near the camera).
- Against: needs WP-2.12 to WP-2.14 first; the per-node error (WP-2.13) must count the meso amplitude so that smooth ground (a paved square) does not refine.

**B. A near-field patch.** A separate grid of 0.5 m around the walker, drawn over the terrain, which is cut away under it.

- For: independent of CDLOD; could come earlier.
- Against: two surfaces meet at the patch's rim (a seam or a skirt), and wherever they overlap they fight for depth: the coplanarity problem the canopy shell had (P-017, case 1). Cover, trees and the walker would need to know which surface they stand on.

**C. Displacement on today's mesh.** Move the existing vertices in the vertex shader.

- Against: at 24 m spacing there are no vertices to move. WebGPU has no tessellation stage, so the vertices must exist in the mesh: option A.

**Recommendation: A.** It is the CDLOD plan carried two levels further, and every rule P-017 set holds.

### Meso: shapes by kind of ground

Rule 13 assigns small-scale ground shape to **surface character** (soil, water, disturbance). The meso field therefore reads moisture, aridity, forest density, the cover code (rock, snow, marsh, gravel, beach), farmland, slope, lithology and distance to water; it never reads the biome label alone and never changes the province, rock or biome maps.

| Ground (gate)                                                   | Shape                                                        | Across    | Height     |
| --------------------------------------------------------------- | ------------------------------------------------------------ | --------- | ---------- |
| Open soft ground, moist to dry (soil; no forest)                | tussock mounds and molehills on a gentle swell               | 0.8–2.5 m | 0.1–0.35 m |
| Wet, cold soft ground (moisture high, mean T low)               | earth hummocks, close-packed, with hollows between           | 1–2 m     | 0.2–0.5 m  |
| Forest floor (forest density over the canopy threshold)         | pit-and-mound from fallen trees; root swells near trunks     | 1.5–4 m   | 0.2–0.6 m  |
| Field boundaries (farmland, from the field Voronoi)             | banks along the boundary, under the hedgerows                | 1.5–2.5 m | 0.4–0.9 m  |
| Inside fields                                                   | none: fields stay level; furrows are micro                   |           |            |
| River and lake margins (distance to water, outside the channel) | low benches and a cut bank on the outer side of bends        | 1–3 m     | 0.3–0.8 m  |
| Dry scrub (aridity high)                                        | coppice mounds of sand round shrubs, scoured hollows         | 1–3 m     | 0.2–0.6 m  |
| Scree, talus, rock cover                                        | blocky steps and sharp rubble; size from the lithology       | 0.5–2 m   | 0.1–0.4 m  |
| Marsh                                                           | hummocks rising out of the water                             | 0.6–1.5 m | 0.1–0.3 m  |
| Snow cover                                                      | the ground's meso damped to 30%, rounded                     |           |            |
| Sand sea, roads, pads, towns, channels                          | none: ripples are micro, dunes macro; edits flatten the rest |           |            |

Two shape primitives make all of these, as cell noise does for the micro-relief: **rounded cells** (a smoothed Worley field: mounds with hollows between) and **stepped cells** (the same field quantized: blocks and ledges). Banks follow a distance field (to a field boundary or water). Sampled at 0.75 m and flat-shaded, a 1.5 m mound becomes six to ten facets: a lump, not a bump map.

Rules for the field:

1. **A pure function** of direction, the seed (a stream `ground-meso`) and the page's data, so neighbors agree and the CPU twin (D-079) reproduces it. It is render-time and not baked, so `GENERATOR_VERSION` stays.
2. **Order**: macro, meso, then the edits (corridors and pads flatten it), then the river channels last. Meso fades to zero within 0.5 m of a water level, so shorelines and lake outlines do not change.
3. **It never blocks the walker**: slope at most 1.0 (45°) everywhere, under the controller's 50° limit; any single rise over 0.6 m is gentler still. Blocking is the job of objects (logs, boulders) and macro cliffs, which the player can read.
4. **Light, not color**: faces of levels 13 and 14 take the albedo of their level-12 face (3 m) and differ only in their normals. Otherwise every 0.75 m triangle would draw its own shade jitter and speckle at the feet. The mounds show by how they catch the sun; the micro band adds color per cell.
5. **Strength by patch**: amplitude times the patch value of the macro band (0.3 to 1.5), so ground varies over a walk.

### Meso: collision and grounding

- **The walker stands on the drawn triangle.** The CPU twin evaluates the level-14 lattice at the three corners of the triangle under the feet, on the mesh's own diagonal, and interpolates, as the cover does on level 9 today. A test bounds twin against GPU at 1 cm at the lattice points (D-079's test, extended). When the free camera is far away and the walker's ground is drawn coarser, the walker still stands on the level-14 surface, which may then float by the meso height; only the free camera shows it.
- **Objects stand on the drawn ground.** Instances read the height page at their base in the vertex shader, with the node's morph, so a tuft rides a mound as the mound morphs in. Rocks sink by a share of their height (boulders 25%), so centimeters never show as a gap. Logs sample the ground at both ends and tilt between them.

## Micro

Everything under 1.5 m that is not an object. All of it is drawn in the terrain's fragment shader, keeps the facet rule (one normal and one shade per cell) and fades by pixel size, as the micro-facets do.

### Roads, ruts and packed soil

The road shader gains the **signed** distance across the road (from the segment's direction and the local up) and the distance along it. A profile across the road then gives:

| Road                     | Across the profile, center outward                                                                                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local dirt road (5 m)    | a grass median 0.5 m wide; two ruts 0.3 m wide at ±0.7 m (a cart's gauge of 1.4 m), darker, with normals tilted into their walls; packed shoulders to ±2.5 m; a ragged worn verge to ±3.5 m |
| Main gravel road (8 m)   | two pairs of ruts, one per direction, at ±1.3 and ±2.7 m; no median; a slight crown; worn verges                                                                                            |
| Setts near towns         | no ruts; a sett pattern of micro-facets (0.15 × 0.25 m) along the road's own coordinates, fading out by 30 m                                                                                |
| Footpath, trail (WP-2.6) | one trodden line 0.5–1 m wide, no ruts; trails faint and broken                                                                                                                             |

Along the road, rut depth, median width and verge raggedness vary with noise of 10–30 m wavelength, and a dirt road has a pothole every 50–150 m. After rain, ruts and potholes hold water: the existing wetness turns them into small mirrors with the water shading's glint. The ground-cover mask lets short tufts grow on a dirt road's median and on worn verges, so a lane is green down its middle. Rule 12 holds: ruts are shading, not geometry; at 15 cm they are under the meso band.

### Micro-facets, retuned and on

- Within the meso range, the 4 m and 1.2 m octaves fade out, since geometry carries those scales; beyond it they stay as today.
- A fourth octave of 0.15 m for dry ground, gravel and scree: grit that shows within about 20 m.
- On by default, at a strength set from the baseline's G14 run, with the governor allowed to step it off.

### Color per cell

Each micro-facet cell takes a small hue and lightness offset (±4% lightness; grass between green and straw, soil between brown and gray), constant over the cell. This is the color variation at the feet that rule 4 above keeps out of the meso faces. P-017's color patches of 5–20 m (WP-2.17) stay on top of it.

### Pebbles

Below 5 cm, pebbles are a cell pattern in the shader: on gravel, scree, stream margins and road shoulders, cells of 4–10 cm become raised, lighter facets, within 15 m. From 5 to 30 cm, stones are instanced objects (next section).

### Marks

A mark is a bounded patch of the ground with a kind: a scorched fire ring, trampled grass, a gravel patch, mud at a well, leaf litter, a ring of darker grass. Producers are vignettes and dioramas (WP-2.7, WP-2.8), settlements (wear at doors and wells), and later the game. Marks live in lists per level-12 tile, at most 16 each, built like the road segment lists, and the terrain shader evaluates them only within 100 m.

Two alternatives were set aside. Mesh decals lie on the ground and fight it for depth, the shell's problem again, which the coplanarity check would flag. Deferred decals need a G-buffer the forward renderer does not have. Litter under trees needs no list: it follows from the tree lattice directly, as the canopy does.

WP-2.11b showed what loops over lists cost per pixel (roads took 16 of the gorge's 32 ms until each mesh looped over its own level's list). Marks therefore get the same treatment from the start: binned at a fine level, capped, and skipped beyond their range by a uniform branch.

## Near ground cover

### Kinds

| Kind                       | New | Where (gate)                                                  | Peak density       | Full model to | Simple model to |   Gone at | Triangles, full / simple | Collision                    |
| -------------------------- | --- | ------------------------------------------------------------- | ------------------ | ------------: | --------------: | --------: | ------------------------ | ---------------------------- |
| Grass tufts, green and dry |     | soft open ground, forest edges, road medians                  | 10 per m²          |          16 m |            60 m |     150 m | 24 / 8                   | none                         |
| Flower tufts               |     | meadows, verges                                               | 0.5 per m²         |          16 m |               – |     140 m | 16–24                    | none                         |
| Ferns, two kinds           | new | moist forest floor, shaded edges, stream margins              | 1.5 per m², patchy |          20 m |            60 m |     120 m | 30–40 / 10               | none                         |
| Mushroom clusters, three   | new | forest floor, on and beside logs and stumps; rings in meadows | 0.03 per m²        |          10 m |               – |      30 m | 12–30                    | none                         |
| Stones 5–30 cm, three      | new | dry ground, scree, stream margins, path edges                 | 0.5 per m²         |          15 m |               – |      40 m | 8–14                     | none (under the step)        |
| Stumps, two                | new | forest, edges, cut woods near settlements                     | 0.005–0.02 per m²  |          40 m |           120 m |     250 m | 30–40 / 12               | step if ≤ 0.35 m, else block |
| Fallen logs, 3, 6 and 10 m | new | forest floor, edges                                           | 0.003 per m²       |          60 m |           200 m |     400 m | 24–40 / 10               | block                        |
| Boulders and slabs, five   |     | as today, in clusters (WP-2.17)                               | as today           |      as today |                 | 300–800 m | 12–40                    | block if > 0.35 m            |
| Tussocks, reeds, bushes    |     | as today                                                      | as today           |      as today |                 | 220–450 m | 8–40                     | none                         |

Every new model stays inside the style guide's cover budget (8–40 triangles) and its look: fat, chunky, flat-shaded, colored from the ground under it, mushrooms in muted caps, no photographic bark. Closed forest gets ferns, stumps, logs, mushrooms and litter, the forest floor P-017 asked for once trees replace the near shell (D-081).

### Placement

Placement moves to the GPU with WP-2.16 and extends it for the near kinds.

- **Lattices per kind.** Each kind has a lattice whose cell holds one candidate at its peak density (0.32 m for grass). A candidate's position, kind, scale, turn and **rank** (0..1) come from integer hashes of the cell and the seed, as today.
- **Thinning by rank.** A candidate draws when its rank is under `keep(d) = min(1, (r₀/d)²)`, with r₀ the full model's range: grass keeps its full 10 per m² to 16 m, 2.5 at 32 m, 0.6 at 64 m. Each item shrinks into the ground as `keep(d)` passes its rank, so density falls smoothly with no visible line, and an item that disappears is always the same item.
- **Nested lattices.** Beyond r₀, a kind evaluates a coarser parent lattice whose cells keep the child of lowest rank. The surviving item is the same one the fine lattice would keep, so nothing changes identity when the camera moves across the boundary. The compute pass touches about two candidates per drawn item instead of every fine cell to 150 m.
- **Stateless near, cached far.** Kinds with ranges under about 60 m are placed afresh every frame within the frustum: a few tens of thousands of candidates, with no streaming and no state. Kinds reaching hundreds of meters (stumps, logs, boulders) use WP-2.16's chunk buffers.
- **Site from the pages.** A candidate reads the height and material pages and the meso field. Masks come from one more derived channel on the page (WP-2.12): the clearance, the distance to the nearest road, path, water, pad or town block, rasterized once per page from the segment lists, so placement never loops over lists per candidate. The road profile's median and verges read the same channel.

### Distance fade and the hand-off to the terrain

- Far fade: rank thinning and shrink, as above.
- Near fade: items within 1.2 m of the camera shrink away, so a fern does not fill the view when the chase camera is pulled in by the ground.
- The ground under the cover changes with distance: near, the soil between tufts is darker than the grass; with distance the terrain's albedo blends toward the carpet's mean color as the carpet thins, so at 150 m the meadow's color is the same with or without the tufts (P-017's carpet rule).
- Cover draws **before** the terrain. Its shader is cheap, and the terrain's expensive fragments behind it then fail the depth test. P-017's layer runs show the effect with trees: switching them off made the walk 5 ms slower on the GPU.

### Collision

Ground cover gains a collision class: none, step (the controller steps onto it), or block (a capsule or box around the model). The CPU evaluates the same placement function for the cells within 10 m of the walker, a few hundred cells, and keeps records only for step and block items. Those items are decided from the quantized material word and integer hashes alone, never from float site values, so the CPU and the GPU agree bit for bit. A test compares the two sets over many cells.

### How much passes

With these densities, a walker on a meadow passes within 2 m on either side about 40 tufts per meter, which reads as wading through grass, and, as the target for the things that make a place distinct (anything but grass and flowers, at least 0.2 m tall), at least one per 3 m of path within 5 m on soft ground and one per 10 m on rock and in deserts. Walking at 1.6 m/s, that is something new every two seconds; running, every half second. The meso mounds add a change of light every 0.75 m.

## Budgets for 60 fps

### The adapter

D-077 names the G14's RTX 5070 Ti as the reference, and the benchmark should refuse results from the integrated GPU. But the G14 baseline in P-017's appendix reports the adapter as `amd rdna-3`, and this G14 carries an AMD processor whose integrated Radeon is an RDNA 3 design. So the measured runs were probably on the integrated GPU (not verified). If so, today's 7.5 ms walk and 9.5 ms gorge are the weaker GPU's figures, and the refusal does not work. The budgets below hold on the adapter the runs used, the conservative case; the baseline package checks which one it is.

### Frame

Inside P-017's frame budget (terrain and shell ≤ 4 ms, trees, cover and props ≤ 3 ms), ground detail gets this share, at the laptop tier, 1080p at 75% (1.2 M pixels):

| Part                                             | GPU      | Main thread | Triangles | Draws |
| ------------------------------------------------ | -------- | ----------- | --------- | ----- |
| Meso: levels 13 and 14, their pages and morph    | ≤ 0.5 ms | ≤ 0.1 ms    | ≤ 0.15 M  | 2     |
| Micro: ruts, micro-facets, color, pebbles, marks | ≤ 1.0 ms | none        | none      | none  |
| Near cover: placement, culling, drawing          | ≤ 2.0 ms | ≤ 0.3 ms    | ≤ 0.5 M   | ≤ 24  |
| Collision records near the walker                | none     | ≤ 0.2 ms    |           |       |
| **Ground detail in all**                         | ≤ 3.5 ms | ≤ 0.6 ms    | ≤ 0.65 M  | ≤ 26  |

Today's walk uses 7.5 ms of GPU time at 0.9 M pixels, so 3.5 ms more stays under 16.7 ms with room for the sky and post; with the depth pre-pass back (D-099) and cover drawn before terrain, part of it pays for itself. The style guide's limits hold: the densest view stays under 2 M triangles and 500 draws.

### Instances

On a meadow in a 72° view, the thinning above draws about 8,800 grass tufts, 1,600 of them as full models: about 0.1 M triangles. A forest edge adds about 1,700 ferns, 200 stones, 100 stumps and 30 logs. The budget allows 40,000 instances and 0.5 M triangles, so the desktop tier can raise density by half and a worst case (a fern-filled ravine beside a meadow) still fits. Instance buffers take about 1.3 MB.

### Tiers

| Tier    | Cover density | Cover ranges | Finest level         | Micro-facets |
| ------- | ------------: | -----------: | -------------------- | ------------ |
| Tablet  |         × 0.4 |        × 0.7 | 13 (1.5 m), to 40 m  | off          |
| Laptop  |           × 1 |          × 1 | 14 (0.75 m), to 40 m | on           |
| Desktop |         × 1.5 |        × 1.3 | 14, to 60 m          | on           |

The quality governor steps, in order: cover density, cover ranges, micro-facets, the finest level's range.

## Measuring progress

Two metrics turn "feels like progress, not panes" into numbers the benchmark can track, both computed headless from the walk path at 1.7 m eye height:

- **Largest flat pane**: the largest connected area of terrain faces within 20 m of the walker whose normals agree within 2°. Target on soft ground: under 4 m². Today it is hundreds of square meters (two 290 m² triangles and their near-coplanar neighbors). Roads, pads and fields are exempt; they are flat by design.
- **Passing rate**: distinct objects (as defined above) passing within 5 m per meter walked. Targets as above.

The existing checks apply unchanged: the pop check measures the meso morph, the coplanarity check proves marks and cover never lie in the ground's plane, the crack check covers the new levels.

## Recommendation

1. **Meso by option A**: CDLOD levels 13 and 14 near the camera, a meso field by kind of ground in the GPU detail kernel, its CPU twin, the walker on the drawn triangle, objects grounded in the vertex shader. Revise D-078: 0.75 m within 40 m of the camera, 3 m stays the spacing the error metric aims for beyond.
2. **Micro in the terrain shader**: the road profile with ruts first (it needs nothing from P-017's packages), then micro-facets retuned and on, color per cell, pebbles and marks.
3. **Near cover as its own package**, on WP-2.16's GPU placement: six new kinds, nested lattices with stable ranks, collision classes, and the grass carpet moved here from WP-2.17.
4. **Measure first**: a baseline with a standing view, the two metrics and the micro-facets' cost on the G14, and settle which adapter the G14 runs use.

### Work packages

Numbered after phase 2's last id. Each needs Niklas's sign-off before the next, ends with the benchmark and its table in this proposal's appendix, and updates `docs/visual-style.md` in the same commit where the look changes.

1. **WP-2.29 Ground detail baseline.** A `stand` view in the render preview (1.7 m eye, chase camera, on a meadow, a forest floor and a local road); the walk path at 1.7 m; the flat-pane and passing-rate metrics in the headless runner; a G14 run with micro-facets on and off; the adapter settled. Changes no behavior. _Done when:_ the numbers are in the appendix and the adapter question is answered.
2. **WP-2.30 Ruts and packed ground.** The signed road profile, ruts, medians, crowns, worn verges, potholes and puddles; the cover mask for medians and verges. _Done when:_ `stand` renders on a dirt road, a gravel road and setts read as used roads, nothing changes beyond 3 km, and the walk's GPU time rises by at most 0.2 ms.
3. **WP-2.31 The near cover kit.** Specs for two ferns, two stumps, three logs, three mushroom clusters and three stones under the cover budget; model previews; height tests. _Done when:_ Niklas signs off the previews.
4. **WP-2.32 Meso relief.** Levels 13 and 14, the meso field by kind of ground with its CPU twin, the walker on the drawn triangle, cover grounded in the vertex shader, the albedo of level-12 faces; D-078 revised. Needs WP-2.13 to WP-2.15. _Done when:_ the largest flat pane on soft ground is under 4 m², the twin test holds at 1 cm, the walker crosses every kind of meso ground without being blocked, the pop check stays at the baseline, and the meso budget holds.
5. **WP-2.33 The near cover layer.** Nested lattices with ranks, the per-frame near pass, LOD and fades, the hand-off of color to the terrain, cover before terrain, collision classes and records, the grass carpet (from WP-2.17), the forest floor. Needs WP-2.16 and WP-2.31. _Done when:_ the passing rates meet their targets, a test shows the CPU and the GPU agree on every step and block item, the walk through forest and meadow holds the cover budget, and Niklas signs off the look.
6. **WP-2.34 Micro detail.** Micro-facets retuned to the meso split, the 0.15 m octave, color per cell, shader pebbles, mark lists with their cap, on by default. _Done when:_ renders at the feet show grit, pebbles and color without speckle at 4 px, the coplanarity check stays at zero, and the micro budget holds.

### Run order

A proposal for D-091's sequence, which Niklas sets:

- WP-2.29 and WP-2.30 right after WP-2.2, while the road shader is fresh; both are small and need nothing from P-017's packages.
- WP-2.31 beside WP-2.3, as a modeling package between renderer packages.
- WP-2.32 after WP-2.15, since the meso field sits on the micro-relief.
- WP-2.33 after WP-2.16 and before WP-2.17, which keeps the rest of local variation.
- WP-2.34 after WP-2.17 and before WP-2.7, so the vignettes can leave marks.

### Decisions needed

1. **D-078**: the finest spacing near the camera to 0.75 m (level 14, within 40 m), 1.5 m on the tablet tier. Recommended.
2. **The grass carpet** moves from WP-2.17 to WP-2.33. Recommended.
3. **Collision with cover**: step and block classes for stumps, logs and boulders. Recommended; the alternative, no collision with cover, lets the walker pass through logs.
4. **The adapter** of the G14 runs, and whether the budgets here are set against the integrated or the discrete GPU. Recommended: keep the budgets on the weaker adapter if that is what the runs used, and fix the refusal.
5. **Banks on field boundaries**: the meso band raises hedge banks under P-016's hedgerows. Recommended, though it changes the look of farmland near the ground.

## Decision

Niklas, 2026-11-30: the proposal is good and its recommendations stand. Recorded in `docs/decision-log.md`:

1. **D-116.** Ground detail in three bands, as in _The three bands_: meso as CDLOD levels 13 and 14 (option A), micro in the terrain shader with marks as lists, the two progress metrics and the budgets.
2. **D-117.** 0.75 m is the finest spacing within 40 m of the camera, 1.5 m on the tablet tier; replaces D-078.
3. **D-118.** The grass carpet moves from WP-2.17 to WP-2.33.
4. **D-119.** Ground cover collides: step and block classes for stumps, logs and boulders.
5. **D-120.** Budgets are held on the weaker adapter; WP-2.29 settles which GPU the G14 runs use and fixes the adapter check. Amends D-077.
6. **D-121.** The meso band raises hedge banks under hedgerows.
7. **D-122.** The six packages, WP-2.29 to WP-2.34, in the run order proposed above.

## References

- F. Strugar, "Continuous Distance-Dependent Level of Detail for Rendering Heightmaps", _Journal of Graphics, GPU, and Game Tools_ 14(4), 2009.
- J. van Muijden, "GPU-Based Run-Time Procedural Placement in _Horizon: Zero Dawn_", Game Developers Conference, 2017.
- E. Wohllaib, "Procedural Grass in _Ghost of Tsushima_", Game Developers Conference, 2021.
- P-017, Terrain level of detail; P-016, Small-scale structure: routes, settlements and dioramas.

## Appendix: measurements

### WP-2.29: the tooling (2026-12-01)

- **Standing views.** `VIEWS=stand` in `tools/render.preview.ts` renders six views of seed 1983 at 11:00 in clear air: on open grassland (`meadow`, the target of `hover`), on the floor of the densely forested cell nearest the main continent (`forest`) and on a local road through moist grassland or woodland 2 km from any settlement, nearest the hedgerow country (`road`, facing along it); each from a 1.7 m eye pitched 8° down (`stand-<target>`) and through the walker's chase camera behind its figure, as the app frames a walk (`stand-<target>-chase`: the rig of `src/app/walker.ts`, its eye 2.7 m above the feet). Off the road they face 100° clockwise of the sun.
- **The `ground` path.** The walk's route (village 150, open ground, a forest edge 350 m out, 610 m at 5.5 m/s) with the eye at 1.7 m instead of 2 m: `tools/bench/paths/ground.json`, laid out by `tools/bench.paths.preview.ts` with the others. It is not in `all`; `PATHS=ground` runs it. The walk keeps its 2 m, so P-017's baseline keeps its meaning.
- **The metrics** (`src/app/bench/groundMetrics.ts`, read as D-135 says) run in the headless runner on every frame whose eye is under 10 m above the ground, outside the measured time: the passing rate on every frame, the largest flat pane on every tenth (`GROUND_EVERY`). Each result's `summary.ground` holds the pane's statistics in all and by the ground under the feet (open, forest, road), the drawn levels under the feet, and the passing rate with its counts by kind; the run prints a second table.
- **Micro-facets on and off.** `TRY=micro` turns them on at strength 1 in both runners (`?benchTry=micro` in the browser), `MICRO=x` at another strength headless; off (strength 0) stays the default, and the app is unchanged.
- **The adapter check** (D-120). Every result names its adapter: `machine.adapterFacts` holds a class (discrete, integrated, software or unknown, `src/app/bench/adapter.ts`), the reason for it and every field the platform gives. The headless runner also lists what Dawn offers for each power preference (`machine.adapters`), and `GPU_POWER=low-power` or `GPU_ADAPTER=<part of a name>` picks the other GPU. The browser run records what the low-power preference offers (`machine.lowPowerAdapter`), and its panel and `npm run bench` print the adapter and its class. Chromium hides the description by default, so an AMD adapter there reads as `unknown` unless `chrome://flags/#enable-webgpu-developer-features` is on; NVIDIA reads as discrete.

### Stand renders, seed 1983 (lavapipe)

Rendered with `VIEWS=stand` (1024 × 576, lavapipe; files `tools/out/wp229/render-1983-stand-*.png` on the machine that ran them, not kept in the repository):

- `stand-meadow`, `stand-meadow-chase`: open grassland in the sun at 11:00. Green tufts stand on one level shade of ground that runs unbroken to the skyline; the chase view shows the figure among them and a bush beside it. The panes this proposal is about, as the player sees them.
- `stand-forest`, `stand-forest-chase`: the floor of closed forest. A flat, dark green floor under the canopy shell, which reads black from below; no trunks, no cover, nothing between the eye and the shell's edges at the horizon. Today's forest floor (P-017: trees replace the shell near the camera only with WP-2.16).
- `stand-road`, `stand-road-chase`: a local road between fields in hedgerow country, 74 km from the hedgerow target. Dirt road and tilled fields share the soil's brown (D-100), so the road hardly shows; a paler strip ahead of the walker ends at a triangle's edge a few meters on. Not traced; WP-2.30's road profile works on this view.

`hover` and `skid` rendered nearly black on 2026-11-30 because of where they stand, not because of a fault: their eye is 150 m (250 m) back from the meadow target, inside a conifer stand and in a mountain's shadow at 16:00. With the trees off the ground shows, in shade; at 40 m up the same spot shows a sunlit valley. The standing views stand on the target itself, at 11:00.

### Lavapipe numbers (not the G14)

The `ground` path on lavapipe, 2026-12-01: 640 × 352, a step of 0.2 s (555 frames over 110.9 s of path), fair weather at 11:00, the pane on every fifth frame (111 samples, one every 5.5 m), generator 6; files `tools/out/wp229/bench-ground-2026-12-01[-try-micro].json` on the machine that ran them. On a software rasterizer the counts and the metrics mean what they mean on a GPU; the times do not.

| Run                 | Frame p50 / p95 (ms) | GPU wait p50 (ms) | Largest flat pane p50 / max (m²) | By ground, p50 (samples)                             | Mean triangle in the disk (m²) | Level under the feet | Passing objects (m per object)                  |
| ------------------- | -------------------: | ----------------: | -------------------------------: | ---------------------------------------------------- | -----------------------------: | -------------------- | ----------------------------------------------- |
| micro-facets off    |        1,136 / 1,373 |             1,119 |                1,256.8 / 1,256.8 | open 1,256.8 (56), forest 1,256.8 (50), road 514 (5) |                           99.4 | 9 on every frame     | 1 in 609 m; 44 crown-only firs passed uncounted |
| micro-facets on (1) |        1,121 / 1,421 |             1,103 |                1,256.8 / 1,256.8 | the same                                             |                           99.4 | 9 on every frame     | the same                                        |

What it says:

- **The pane is the whole disk.** On open ground and on the forest floor the median sample's largest pane is the full 20 m disk, 1,257 m² (π · 20²; means 1,185 open and 1,221 forest): on most samples every triangle within 20 m of the feet lies within 2° of one of them. The target is under 4 m², about 300 times smaller. On the road the exempt strip takes the rest. Only level 9 is ever drawn under the feet: 24 m quads, each triangle covering about 99 m² of the disk on average.
- **Nothing passes.** One object in 609 m, a fir with a trunk at the forest's edge; the target is one per 3 m. The first 350 m lie inside the core of village 150's town, which the cover keeps out of, so not even a tuft passed; in the forest 44 firs passed within 5 m, all crown-only trees over the stand, which stand in the canopy and not on the floor.
- **The micro-facets' cost does not show on lavapipe**: 1,103 against 1,119 ms of GPU wait is noise on a software rasterizer, where the frame is bound elsewhere. Their cost on the G14 is the number this package still owes.
- The pane depends on the eye's height only through the level drawn under the feet, and the passing rate not at all, so the walk at 2 m should read the same (not run).

### The adapter question

The G14's browser runs of P-017 reported `amd rdna-3`. The G14 of D-077 pairs an AMD processor with an NVIDIA RTX 5070 Ti, so its only AMD adapter is the processor's integrated Radeon: those runs, and every laptop-tier figure measured so far, were on the integrated GPU. This follows from the names; no run has yet named both adapters, which is what the run below does. Why Chromium chose it is not verified either: the app asks for `high-performance`, but on Windows the GPU a browser draws with is set per program (Settings → System → Display → Graphics) and by the laptop's GPU mode, and Chromium has been known not to honor the request there.

The question stays open until Niklas's run: _done when_ is not met.

### WP-2.30: ruts and packed ground (2026-12-01)

**Stand renders**, seed 1983, 1024 × 576 on lavapipe, before (0ce782e) and after, files under `tools/out/wp230/` on the machine that ran them (`before/`, `after/`, `after-wet/` with `WET=0.6`, and the sheet `contact-stand.png`), not kept in the repository. `VIEWS=stand` now renders ten views: the meadow, the forest floor and the local dirt road as before, a main gravel road (`gravel`, 742 km from the hedgerow target: none nearer is neither cold nor dry) and setts on a town's cobbles (`setts`, 161 km out, 200 to 600 m short of the cobbles' end).

- `stand-road`, `stand-road-chase`: before, the road hardly showed: it was missing from the walker's whole level-9 mesh (a segment-table fault, fixed here, see WP-2.30 in the build order), and the "pale wedge" was the one triangle of the next mesh that drew it, in the soil's brown beside a tilled field of the same brown. After: a grass median down the middle between two dark ruts, the packed track paler than the field, ragged grass verges between road and field, a pothole at the edge. Wet: the pothole holds a puddle mirroring the sky and the ruts hold pools farther on.
- `stand-gravel`, `stand-gravel-chase`: four ruts, two per direction, in a pale gravel with grit at the feet, a ragged verge into the heath; wet, the gravel darkens (few pools on gravel's shallower ruts at this wetness).
- `stand-setts`, `stand-setts-chase`: setts in courses within 30 m of the eye, the plain cobble color beyond, ragged verges into the town's own ground. The before chase view has the camera inside the figure's head: a pose of that run, not the shading.
- `stand-meadow`, `stand-forest` (and their chase views): bit for bit the same before and after.

**Nothing beyond 3 km.** The profile fades out from 1.5 to 2 km; `city5k` (the eye 5 km up) renders bit for bit the same with the profile on and off (`PROFILE=0`). Against the baseline 8 pixels of it differ by at most 5 of 255: the segment-table fix, which draws segments some tiles had missed, at any distance.

**Lavapipe numbers** (`tools/terrainBench.preview.ts`, 640 × 352, a step of 0.2 s, 555 frames a path, fair weather at 11:00, generator 6; GPU wait per frame in ms, which on a software rasterizer is CPU-bound and noisy by ±15% between runs: the `ground` path ran faster after than before, which the change cannot explain):

| Run                  | Path   | GPU wait p50 / p95 | On the road (24 frames), p50 | Largest flat pane p50 / max (m²) | Passing    |
| -------------------- | ------ | -----------------: | ---------------------------: | -------------------------------: | ---------- |
| before (0ce782e)     | ground |      1,133 / 1,611 |                        1,028 |                1,256.8 / 1,256.8 | 1 in 609 m |
| after                | ground |        967 / 1,180 |                          900 |                1,256.8 / 1,256.8 | 1 in 609 m |
| before (0ce782e)     | walk   |      1,097 / 1,341 |                        1,005 |                1,256.8 / 1,256.8 | 1 in 609 m |
| after                | walk   |      1,104 / 1,369 |                          929 |                1,256.8 / 1,256.8 | 1 in 609 m |
| after, `OFF=profile` | walk   |      1,113 / 1,348 |                        1,055 |                1,256.8 / 1,256.8 | 1 in 609 m |

The profile's cost does not show on lavapipe; the _done when_'s 0.2 ms on the walk is owed to a G14 run: `PATHS=walk` with and without `OFF=profile` (`npm run bench` with `OFF=profile` in the browser), in the same session. The walk's route crosses a road only for 25 m, so the `stand` views are the better place to look at it. The fields exemption (D-135) leaves these paths' panes unchanged: neither route crosses farmland (the village core, open grassland and forest), so no sample stands in a field.

### WP-2.30 on the G14 (browser, 2026-12-01)

Niklas's `npm run bench` of the walk with the profile on and with `OFF=profile`, in Chromium on the G14's NVIDIA GPU (`nvidia blackwell`, class discrete; the low-power preference named the same GPU, so the integrated one was off), full screen as D-134 has it. The window opened on an external display, 5121 × 2160 device pixels at a pixel ratio of 1.5 (11.1 M pixels, 2.5 times the laptop's own screen); fair weather at 11:00, quality pinned.

| Walk          | Frames | GPU p50 / p95 (ms) | Scene pass p50 (ms) | Frame p50 (ms) | CPU p50 / p95 (ms) |
| ------------- | -----: | -----------------: | ------------------: | -------------: | -----------------: |
| profile on    |  3,859 |      27.70 / 30.17 |               26.35 |           33.2 |          4.9 / 7.1 |
| `OFF=profile` |  3,854 |      27.78 / 30.17 |               26.43 |           33.2 |          4.9 / 6.6 |

The profile's cost is below what the runs resolve: 0.08 ms the other way at the median, nothing at the 95th percentile, so the _done when_'s 0.2 ms holds. The frame holds at two refreshes of a 60 Hz display (33.2 ms) because the GPU's 28 ms misses one refresh. Per pixel, the NVIDIA GPU draws the walk about 3.7 times as fast as the integrated Radeon did (2.5 against 9.4 ns per pixel at the median, from the 4.45 M-pixel runs of P-017's appendix). This answers D-120's question for the browser: with the GPU mode on the NVIDIA GPU, Chromium draws on it.

### For the G14 run (Niklas)

In PowerShell, from the repository's folder (`C:\…\wanderglobe`). Environment variables stay set for the rest of the PowerShell window; `Remove-Item Env:NAME` clears one.

**0. Before.** Plug the laptop in. Note the GPU mode in Armoury Crate (or G-Helper): _Eco_ switches the RTX off, _Standard_ keeps both GPUs, _Ultimate_ runs everything on the RTX. Run in _Standard_. Keep Task Manager open on Performance: the GPU 0 and GPU 1 graphs show which one works during a run.

```powershell
git fetch origin
git checkout claude/vigilant-bohr-26kl2c
npm install
```

**1. Headless, on what Dawn picks (high-performance).** Its first lines list both adapters and their classes.

```powershell
$env:PATHS = "ground"
npx vitest run --config vitest.tools.config.ts tools/terrainBench.preview.ts
$env:TRY = "micro"
npx vitest run --config vitest.tools.config.ts tools/terrainBench.preview.ts
Remove-Item Env:TRY
```

**2. Headless, on the low-power GPU** (if step 1 named two adapters):

```powershell
$env:GPU_POWER = "low-power"
npx vitest run --config vitest.tools.config.ts tools/terrainBench.preview.ts
$env:TRY = "micro"
npx vitest run --config vitest.tools.config.ts tools/terrainBench.preview.ts
Remove-Item Env:TRY
Remove-Item Env:GPU_POWER
Remove-Item Env:PATHS
```

**3. In the browser, as before** (this is what P-017's runs did). In a second PowerShell window:

```powershell
npm run build
npm run preview
```

Leave it running; in the first window:

```powershell
$env:PATHS = "walk,ground"
$env:ARGS = "--enable-webgpu-developer-features"
$env:TAG = "default"
npm run bench
$env:TRY = "micro"
$env:TAG = "default-micro"
npm run bench
Remove-Item Env:TRY
```

Watch Task Manager's GPU graphs during the run. `--enable-webgpu-developer-features` should let the browser report the adapter's full name; the result's `adapterFacts` shows whether it did.

**4. In the browser, forced onto the RTX.** First try the switch:

```powershell
$env:ARGS = "--enable-webgpu-developer-features --force_high_performance_gpu"
$env:TAG = "forced"
npm run bench
```

If the log's `adapter class` line still names AMD, set Windows to give the benchmark's Chromium the RTX: find its program with

```powershell
Get-ChildItem "$env:LOCALAPPDATA\ms-playwright" -Recurse -Filter chrome.exe | Select-Object FullName
```

then Settings → System → Display → Graphics → Add desktop app → that `chrome.exe` → Options → High performance (it should name the RTX 5070 Ti), and run `npm run bench` again with the same `ARGS` and `TAG`. Once the log names NVIDIA, the run with micro-facets:

```powershell
$env:TRY = "micro"
$env:TAG = "forced-micro"
npm run bench
Remove-Item Env:TRY
Remove-Item Env:TAG
Remove-Item Env:ARGS
Remove-Item Env:PATHS
```

**What to send back.** The console output of each run (the adapter lines and the tables); the result files in `tools/out/` from today, `bench-ground-<date>*.json` and `bench-walk-<date>-browser*.json` / `bench-ground-<date>-browser*.json`; the GPU mode; which Task Manager graph moved in each browser run; and whether the Windows graphics setting was needed. With those, the appendix gets the G14's table, micro-facets on and off on each GPU, and D-120's answer.

The switch names `--force_high_performance_gpu` and `--enable-webgpu-developer-features` are taken from Chromium and were not tried here (no GPU in the cloud container); the adapter check in each result shows whether they took effect.

### WP-2.31: the near cover kit (2026-12-01)

The kinds of _Near ground cover_ as model specs (`src/data/models/cover-*.json`, from `tools/models/nearCover.py`), on the CPU rasterizer of the model previews; files `tools/out/wp231/` on the machine that ran them (`contact-sheet.png`, `lineup.png`, `models/`), not kept in the repository.

| Kind              | Spec                                                    | Triangles, full / far   | Built size                                                                                      | Collision (D-119) |
| ----------------- | ------------------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------- | ----------------- |
| Fern, low rosette | `cover-fern`                                            | 39 / 9                  | 0.37 m high, 1.1 m across                                                                       | none              |
| Fern, shuttlecock | `cover-fern-tall`                                       | 38 / 9                  | 0.86 m high, 0.85 m across                                                                      | none              |
| Stump, sawn       | `cover-stump-low`                                       | 33 / 12                 | 0.31 m high, 0.6 m across above ground                                                          | step              |
| Stump, broken     | `cover-stump`                                           | 39 / 12                 | 0.95 m high                                                                                     | block             |
| Fallen logs       | `cover-log-3`, `cover-log-6`, `cover-log-10`            | 30, 33, 40 / 12, 12, 20 | 3.0, 6.0, 10.0 m long; trunks 0.44–0.88 m thick; the 10 m tree's root plate 1.85 m high (D-137) | block             |
| Mushroom clusters | `cover-mushrooms-brown`, `-tan`, `-red`                 | 29, 28, 29              | 15, 20 and 12 cm high                                                                           | none              |
| Stones            | `cover-stone-small`, `cover-stone`, `cover-stone-large` | 12 each                 | 6, 16 and 27 cm across; 3–10 cm high                                                            | none              |

Far models are separate specs named `<id>-lod`, as the tree and prop kits name theirs; the spec format has no simple variant. In the scene the cover layer tints plant groups toward the ground's color: the ferns are plant throughout, while wood, mushrooms and stones keep their own colors (D-138). Nothing is placed yet (WP-2.33).
