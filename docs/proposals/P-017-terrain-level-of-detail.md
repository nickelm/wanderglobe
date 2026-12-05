# P-017: Terrain level of detail

Status: in build order (decided 2026-11-27, D-076 to D-082; first package WP-1.11)
Date: 2026-11-27
Origin: Niklas, 2026-11-27 (an audit of the terrain renderer and a plan for ground detail near the player)
Phase: 2 (walkable world); the benchmark package WP-1.11 runs inside phase 1 as a measurement

## Question

How should the world view draw its ground so that a player on foot sees about 3 m of terrain detail at their feet, a player on a summit sees 20 km of vista, and a mid-range laptop holds 60 fps in the browser, with no cracks, no T-junction seams, no visible popping, and the flat-shaded, faceted look of `docs/visual-style.md`? Valheim is the reference for local ground detail: lumpy, varied ground underfoot, rocks and grass that make a meadow read as a place.

The proposal first audits the renderer as it is and explains why earlier attempts at ground detail cost frame time, then compares three terrain schemes, covers the layers that sit on the ground, recommends one approach, and lays out work packages and a benchmark scene.

## Relation to P-016

P-016 (routes, settlements and dioramas, decided the same day as this proposal) shapes what stands on the ground at the scale of a zone; this proposal shapes the ground itself and how all of it is drawn. Its vignettes, footpaths and trails sit on the micro-relief and local variation defined here; this proposal adds no scenery of its own beyond ground cover, boulders and trees.

## Targets

The request's targets, with what they imply in this world's numbers. The planet's radius becomes 500 km (D-042, WP-1.6); figures are given for that radius, with today's 1,000 km in parentheses where they differ.

| Target                                      | What it implies                                                                                                                                                                                                           |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 60 fps on a mid-range laptop                | 16.7 ms per frame for everything: terrain, trees, clouds, post, the game. The style guide already sets 1080p at 75% internal resolution (810 lines) as the reference.                                                     |
| About 3 m of terrain detail near the player | Vertex spacing of 3 m: quadtree level 12 at R = 500 km (level 13 at 1,000 km). The tile key stops at level 10 today (`MAX_TILE_LEVEL`, `src/core/tiles.ts`), so this needs two (three) more levels.                       |
| Vistas up to 20 km from high ground         | With about 1,000 px per radian (45° vertical field of view on 810 lines), a 40 px facet at 20 km is about 800 m across: the global grid's resolution (0.77 km per cell at R = 500 km). A 15 m tree at 4 km is under 4 px. |
| No cracks, no T-junctions, no popping       | Every shared edge must have the same vertices on both sides at every moment, and every change of level must be a continuous morph.                                                                                        |
| Keep the faceted look                       | Facets of 20 to 40 px on screen at all distances (style guide, _Terrain_), flat normals per triangle, albedo constant per face.                                                                                           |

A useful corollary: at 20 to 40 px per facet, the terrain needs only tens of thousands of visible triangles to fill a 1440 × 810 frame. Geometry count is not where the frame goes, as the audit shows.

## What the code has today

### One frame of terrain

`TerrainRenderer.update` (`src/render/world/terrain/terrainRenderer.ts`) runs this sequence every frame:

1. **Select** tiles by screen-space error on a quadtree per cube face (`src/render/common/terrain/quadtree.ts`). The error of a level is a fixed 5% of its vertex spacing (`reliefPerSpacing: 0.05`), split at 2 px, so a facet is about 40 px across wherever it is. Tiles beyond the horizon or outside the frustum are dropped. A tile splits only when all four children have meshes; until then it stands in for them, so the view has no holes.
2. **Build** missing meshes on the main thread, best first, within `buildBudgetMs = 8` ms, and at least one per frame (`tileMesh.ts`, `buildTileMesh`). Each mesh is a 65 × 65 grid plus four skirts: 4,485 vertices, 8,704 triangles, 13 typed arrays, 466 KB.
3. **Request** missing tile data from the GPU synthesizer (`src/world/gpu/tileSynth.ts`) in batches of eight, one batch in flight. The synthesizer writes heights, materials and lake levels for 260 × 260 samples, and the batch is read back to the CPU (`gpu.read`), 545 KB per tile.
4. **Place** each drawn mesh camera-relative and set its morph factor, then draw one `Mesh` per tile, and one more per forested tile for the canopy shell.
5. **Evict** least recently used data and meshes over a 600 MiB budget, 45% of it for data.

The GPU bakes tiles only to level 7 (about 24 m between samples at R = 500 km, 48 m today). Levels 8 to 10 read their level-7 ancestor bilinearly and add "render detail", one to three octaves of value noise computed per vertex in TypeScript, then the analytic edits (road corridors, pads) per vertex. Everything finer than the mesh comes from the fragment shader: the micro-facets of `microFacets.ts`, three octaves of hashed triangle lattices about 4 m, 1.2 m and 0.45 m across, within 600 m.

Three other layers build ground detail the same way, on the CPU in the main thread, each under its own budget: the forest (`forestLayer.ts`, placement per quarter of a level-10 tile, 4 ms plus 2 ms of sorting), the ground cover (`groundCoverLayer.ts`, 190 m chunks, 3 ms) and the landform props (`propLayer.ts`, per level-7 tile).

### Measurements

Taken on 2026-11-27 in this cloud container (four cores of an Intel Xeon at 2.3 GHz, Node 22; the GPU is the lavapipe software driver, so GPU times are meaningless and only counts and CPU times are reported). Synthetic tile data stands in where noted; `tools/render.preview.ts` used seed 1983 on a 512-cell global grid.

| Quantity                                                   | Value                                                                                                                                                                       | Source                                        |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Vertices, triangles, bytes per tile mesh                   | 4,485; 8,704; 466 KB in 8 vertex buffers                                                                                                                                    | `tileMesh.ts`, `terrainBudget.ts`             |
| Bytes per data tile on the CPU                             | 545 KB                                                                                                                                                                      | `terrainBudget.ts`                            |
| CPU time to build one mesh, level 7 / 8 / 10               | 9–12 / 9–12 / 13–15 ms, without edits or clearings                                                                                                                          | `buildTileMesh` on synthetic data, mean of 10 |
| Sum of per-frame build budgets                             | terrain 8 + trees 4 + 2 + cover 3 = 17 ms, each with at least one item per frame                                                                                            | the layers' `buildBudgetMs`                   |
| Tiles drawn, flat lowland, eye 2 m up                      | 24 tiles, 0.21 M triangles, finest level 10 near the eye                                                                                                                    | `selectTiles` with all tiles ready            |
| Tiles drawn, view `range` (12 km up, highest range)        | 15 tiles, 23 draws, 0.20 M triangles; three.js 4.5 ms of CPU, terrain 0.5 ms                                                                                                | render preview, `PERF=2`                      |
| View `hover` (5 m over a meadow), steady state             | 19 tiles, 34 terrain draws (tiles and 15 shells), 0.30 M triangles; trees 104 draws, 0.15 M triangles; CPU 11.7 ms per frame, of which three.js 9.1, terrain 0.7, trees 0.4 | render preview, `PERF=2`                      |
| View `treeline` (low over a river in forest), steady state | 22 tiles, 40 terrain draws, 0.35 M triangles; CPU 9.9 ms, of which three.js 6.8                                                                                             | render preview, `PERF=2`                      |

Three readings stand out. A single tile mesh costs more CPU than the whole per-frame budget it is built under. The drawn geometry is small: 0.3 M triangles of terrain is a sixth of the style guide's 2 M. And at steady state, with nothing being built, three.js's submission of about 150 draws already takes 9 ms of this CPU (slower per core than a current laptop, but not by a factor of three).

The `hover` render also shows the visual gap. Five meters over a meadow, the ground under the tufts and stones is two or three flat facets 12 to 24 m across; all the variety comes from the cover models, and the micro-facets that would break up the ground are off by default because of their cost.

### Why ground detail slowed the frame

The earlier slowdowns came from where the detail was computed, not from how much of it was drawn. In order of weight:

1. **Detail finer than 24 m is synthesized in JavaScript on the main thread.** Every vertex of a level 8–10 mesh evaluates a bilinear height, four more bilinear lookups for the local relief, one to three noise octaves, the edits (a corridor search per vertex), a clearing test against roads and towns, a 5 × 5 lake-shore search near lakes, and four to eight more samples for its slope. That is 9 to 15 ms per tile here before edits and clearings; a real tile near a town costs more. The rule "at least one mesh per frame" then guarantees a long frame whenever a tile is built. The quality governor's own comments record the symptom: "a tile build or a collected heap lifts the smoothed frame time off the target for most of a second", and before its grace period, "one such frame a minute kept a machine at its lowest step for good" (`src/render/common/qualityGovernor.ts`).
2. **The layers' budgets add up to more than a frame.** Terrain, trees and cover each get their own slice of the main thread (8, 6 and 3 ms), and none knows of the others. When the camera descends into a new valley, all three have work at once, alongside three.js's own submission (4.5 ms for 23 draws in the `range` view) and the weather feed. A camera that moves fast near the ground, which is exactly when the ground's detail is wanted, makes all of them busy.
3. **Allocation and round trips.** Each mesh allocates about 0.6 MB of typed arrays (thirteen outputs plus float64 scratch) and uploads 466 KB in eight buffers; each data tile crosses from GPU to CPU (545 KB) only so that the CPU can build a mesh to send back. The garbage this produces shows up as collector pauses, which the governor also names.
4. **The only way to add geometric detail is a deeper level.** Each level quadruples the tiles per area and builds whole 4,485-vertex meshes on the CPU. Going from 12 m to 3 m at the player's feet would multiply the near-field build work by about 16, and the tile key cannot hold the levels anyway.
5. **Fragment detail is paid on every pixel of near ground.** The terrain material is one shader that, per pixel, takes the facet normal from screen derivatives, evaluates about a dozen varyings at the face's center, loops over the tile's river, road and light segments, shades land, water, snow sparkle and glints, and, within 600 m, adds three octaves of micro-facets. Near the ground, terrain fills most of the screen, so this is the frame's largest per-pixel cost; the style guide already calls the micro-facets "costly near the ground and off by default". The material is double-sided, and the canopy shell draws the same geometry again with its own shader out to 12 km, so overdraw multiplies the cost.
6. **Per-object overhead.** Every tile is its own `Mesh` with nine per-object uniforms updated through `onObjectUpdate`; shells double the count, and trees add one draw per placed quarter-tile and kind (104 in `hover`). In the measurements, three.js's submission is the largest CPU item at steady state: 9.1 ms for about 150 draws. More ground detail drawn as more meshes makes this worse in proportion.

The current scheme also has two quality gaps the targets name:

- **Cracks are hidden, not prevented.** The morph factor is set per tile from its parent's screen-space error, so two neighbors at the same level can morph by different amounts, and neighbors at different levels meet at T-junctions. Skirts, hanging up to tens of meters, cover both. With flat shading a skirt falls back to the smooth normal, so where a ridge line crosses a tile edge at a grazing angle a sliver can show.
- **The error metric ignores the terrain.** A fixed 5% of the spacing treats a salt flat and an arête alike: the flat gets more triangles than it needs, and a 20 km ridge silhouette gets no more than the plain in front of it.

### Z-fighting on terrain facets

Niklas reported on 2026-11-27 that some facets flicker as if two triangles overlapped exactly. Depth precision is not the cause: the app renders with a reversed floating-point depth buffer (`reversedDepthBuffer: true` in `src/app/main.ts`), which resolves millimeters at kilometers. But two triangles do overlap exactly, in two places in today's code. I found both by reading the code and have not reproduced the flicker in a render.

1. **The canopy shell's fade band (the likely cause).** The shell is the tile's own geometry drawn a second time, each vertex lifted by H × lift × share × far (`src/render/world/forest/canopyShell.ts`). Between `range` − `fade` and `range`, 9 to 12 km by default, `far` falls to zero and the shell "flattens back onto the ground", as its header says. The fragment stage discards the shell only where the forest-edge lift is under 0.04, not where `far` is near zero. So over forest in that band, shell triangles lie within float rounding of the terrain's own triangles, computed by the same formula in a different shader. Which of the two wins varies per pixel, and per frame as the draw order of the two coincident meshes changes. The shell's canopy shade differs from the terrain's canopy shading, so whole facets flicker. The same happens inside a forest wherever a stand's top H is near zero.
2. **Coincident skirts.** Two neighboring tiles hang skirts from the same edge vertices, in the same vertical plane. Where a crack opens between them (neighbors morphing by different amounts), both skirts show through it and fight. These would be thin slivers along tile edges, not whole facets.

**How to confirm it:** in the debug panel, turn off "Forest canopy (shell)". If the flicker stops, it is case 1, and "Canopy range (km)" moves the band where it happens. **The fix:** the shell discards wherever its lift falls under a small fraction of the distance, so it never lies on the ground; package 2 carries it. CDLOD removes case 2 with the skirts.

### What already works and should survive

The audit also shows what to keep. The quadtree on cube-face tile keys, its exact horizon test and its float64 tile origins are sound; geomorphing exists and uses the CDLOD parent-surface construction (`positionParent`); tiles are pure functions of direction, so neighbors agree on shared samples; the facet normal from derivatives (`facets.ts`) and the per-face evaluation (`faceShading.ts`) need nothing from the mesh but a grid coordinate. The proposal reuses all of them.

## Options

### A. The current approach, tuned

Keep unique meshes per tile and move their construction off the main thread: `buildTileMesh` is pure TypeScript and could run in a worker pool on transferred data tiles, as the alignment workers already do. Add a single main-thread scheduler for all layers' building, a per-tile error from the data, single-sided culling, and two more tile levels.

- **For:** small steps; every change is local; it would remove the hitches of cause 1 and most of cause 2.
- **Against:** data still crosses GPU → CPU → worker → GPU; memory per tile stays near 1 MB; detail still costs CPU per vertex, so 3 m at the feet means building 16 times more near-field vertices in workers; draws and per-object uniforms stay per tile; cracks stay hidden by skirts. It treats the symptoms of the architecture.

### B. CDLOD on the cube-sphere quadtree, with GPU-resident tiles

Continuous distance-dependent level of detail (CDLOD, Strugar 2009) draws every quadtree node with one shared grid mesh. The vertex shader reads the height from a texture and morphs each vertex toward the parent's grid as the vertex approaches the outer edge of its level's distance range, so that on a level boundary every vertex already lies where the coarser neighbor's vertex lies. Here it would mean:

- **Pages.** The synthesizer writes each tile's heights, materials and derived fields (slope, coast distance, forest edge density) into a pool of GPU texture pages instead of reading them back. A second kernel synthesizes levels 8 to 12 on the GPU from the level-7 page plus render detail, micro-relief and the edits, so nothing finer than 24 m is computed in JavaScript.
- **Drawing.** One instanced draw for the terrain and one for the shell. Per-instance data (tile key, float64 origin minus the eye written as float32, page index, river, road and light ranges) moves from per-object uniforms into a storage buffer.
- **Seams.** The morph is per vertex and a function of distance, so neighbors agree on their shared edge by construction. The selection keeps neighbors within one level of each other (a restricted quadtree), and the morph is complete at a level's outer range. No skirts are needed; a short one can stay as a debug aid.
- **Precision.** Each node keeps its float64 origin; positions inside a node stay small, as today.

- **For:** keeps the quadtree, the horizon culling and the tile keys; the GPU already synthesizes tiles; the CPU does only selection, a few hundred node visits; it is terrain-adaptive and handles a camera from 1.7 m to orbit; it removes cracks by construction; draws fall from hundreds to a handful.
- **Against:** the one height function needs a CPU twin of the GPU detail kernel for point queries (the walker's feet, tree and prop placement), with a test that bounds their difference; vertex texture fetch costs a little per vertex; the morph moves facets continuously, which on flat shading reads as a facet slowly folding (acceptable at 20 to 40 px, but to be judged in renders).

### C. Geometry clipmaps

Geometry clipmaps (Losasso and Hoppe 2004; the GPU version of Asirvatham and Hoppe 2005) draw nested square rings of a regular grid centered on the viewer, each ring twice the spacing of the one inside it, with heights kept in toroidally updated textures. As the viewer moves, each ring updates only the strip of texels that came into range.

- **For:** constant geometry and almost no CPU work; streaming is incremental and predictable for a walker; seams between rings are handled by a blend region, in the same spirit as CDLOD's morph.
- **Against:** clipmaps are planar. A cube-sphere needs one clipmap per face near face edges, or a projection that distorts near the cube's corners; a player walking across a face seam is the case that breaks first. Detail is view-independent: rings spend the same triangles on a lake as on a gorge, and a viewer high above the ground wastes the finest rings on terrain far below. The ring's footprint follows the eye, not the view, so a 20 km vista from a summit gets no more detail along the line of sight than behind the viewer's back. The tile synthesizer's output, which is a quadtree of tiles, would have to be resampled into rings.

### Comparison

|                             | A. Current, tuned                                              | B. CDLOD on pages                    | C. Geometry clipmaps          |
| --------------------------- | -------------------------------------------------------------- | ------------------------------------ | ----------------------------- |
| CPU per frame               | worker builds; selection                                       | selection only                       | ring updates only             |
| Main-thread hitches         | rare                                                           | none from terrain                    | none from terrain             |
| Draws for terrain and shell | one per tile and shell (34–40 measured, more over high relief) | two to four                          | one per ring                  |
| Memory per tile or ring     | about 1 MB (CPU and GPU)                                       | about 80 KB (GPU)                    | fixed per ring                |
| Cracks and T-junctions      | hidden by skirts                                               | prevented by construction            | blended at ring edges         |
| Popping                     | per-tile morph                                                 | per-vertex morph by distance         | blend region                  |
| Sphere and face seams       | handled (tile keys)                                            | handled (tile keys)                  | needs per-face handling       |
| Terrain-adaptive            | no (fixed error)                                               | yes (error per node)                 | no                            |
| Vistas from high ground     | yes                                                            | yes                                  | weaker (rings follow the eye) |
| Fits the existing code      | fully                                                          | quadtree, keys, synthesizer, shading | synthesizer only              |
| Work                        | small to medium                                                | medium to large                      | large                         |

## The rest of the ground

### GPU micro-relief by terrain type

Between the 24 m of the baked level-7 tile and the 3 m mesh, the ground needs shapes of its own, or it reads as smooth bilinear slopes with noise on them. The GPU detail kernel adds them as functions of direction and the level-7 data, so tiles still agree on shared samples and coarse tiles stay low-pass versions of fine ones. Each kind is gated by the three layers of rule 13 and never changes them:

| Micro-relief         | Gate (layer)                                         | Shape                                                                                | Wavelength, amplitude          |
| -------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------ |
| Hillocks and lumps   | grassland, moor, pasture (biome); damped on farmland | smoothed cellular bumps                                                              | 8–30 m, 0.3–1.5 m              |
| Hummocks and kettles | glaciation mask (landform)                           | rounded mounds with hollows between                                                  | 15–60 m, 1–4 m                 |
| Talus and rubble     | steep slope below rock faces; lithology for size     | sharp cellular blocks, stepped                                                       | 4–12 m, 0.5–2 m                |
| Gorge and cliff rims | high slope next to low slope (landform), hard rock   | a remap that keeps the rim flat and the wall steep, instead of the bilinear roll-off | rim within one or two vertices |
| Ledges and benches   | layered rock (lithology), already stepped at 75 m    | finer steps on cliff faces                                                           | 3–10 m                         |
| Dunes and ripples    | sand sea (biome), wind direction from the climate    | asymmetric ridges                                                                    | 20–80 m, 1–5 m                 |

Rules for all of them: micro-relief is part of the tile synthesis, applied before the edits, so road corridors and pads flatten it; river channels are cut last, so nothing raises the ground in a channel; amplitude fades on floodplains as the existing detail does; each kind has a CPU twin for the one height function. Anything smaller than about two vertex spacings (6 m) cannot be geometry at 3 m spacing: boulders, tussocks and stones stay instanced models, and the micro-facets keep the stepped shading below a meter, retuned without their 4 m octave, which the mesh now carries.

Valheim shows the balance to aim for. Its meadows read as lumpy because the ground itself undulates at the scale of a few meters, and rocks and grass clumps sit in those undulations; the ground's texture does little of the work. The `hover` render above has the clumps and rocks but not the undulation. Following Niklas's feedback, hillocks are the baseline on all soft ground (every biome but rock, ice, sand and water), not a feature of a few biomes; the other kinds add to them where their gates hold.

### What the Valheim references show

Niklas added three Valheim screenshots on 2026-11-27: an oak over a meadow at a forest edge, a longhouse on a grassy rise, and a misty shore with standing stones. What they show, and what carries over to a faceted, flat-shaded world:

| In the references                                                                                         | In Wanderglobe's style                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The ground never lies flat: mounds and hollows of 5–20 m, under a meter high, on every slope              | Hillocks as the baseline micro-relief on soft ground (above)                                                                                                                     |
| A continuous carpet of grass, taller than our tufts, whose tips catch the sun and show the ground's shape | Dense instanced grass near the camera (to about 40 m), GPU-placed; beyond it the terrain's own color matches the carpet's mean, so the carpet fades rather than ending at a line |
| Patches of color 5–20 m across: bare earth, dry orange-brown grass, darker ground under trees             | Color patches per facet from cell noise, gated by moisture, slope, canopy and wear                                                                                               |
| Boulders half buried, mossy on top, clustered at slope breaks and around tree roots, from pebbles to 2 m  | Boulders sunk by size, tops tinted by the biome (moss, snow, lichen), placed in clusters and preferring slope breaks                                                             |
| Set pieces: a ring of standing stones on a knoll, a fallen trunk, rocks in the shallows                   | P-016's vignettes (below)                                                                                                                                                        |
| Worn ground under the house and along paths                                                               | Wear masks from settlements, roads and P-016's footpaths and trails (D-066) darken and bare the ground                                                                           |
| Depth from haze and light shafts, with trees fading into the mist                                         | Exists (volumetric fog and aerial perspective); impostors and the shell must fade into the haze, never end against it                                                            |

What does not carry over: painted textures, leaf cards, depth of field and photographic bark, which the style guide excludes. The references' charm comes from shape, clustering and color patches, all of which a faceted world can have.

### Local variation at the fine scale

Undulation gives the ground shape; Niklas's feedback also asks for variety from place to place, so that two meadows a kilometer apart do not look alike and a walk turns up something new every minute. At running speed a minute is about 330 m. Four mechanisms, all deterministic from the seed and gated by the three layers of rule 13:

1. **Patches with character.** As the forest is a mosaic of stands 100–400 m across, open ground becomes a mosaic of patches 200–600 m across, each with its own values within the biome's range: micro-relief amplitude and wavelength, grass height and density, rock density and size, flower color and share, bare-earth share. One meadow is hummocky and stony, the next smooth and full of flowers.
2. **Color patches** at 5–20 m inside a patch, as in the references, constant per facet as all terrain color is.
3. **Clustered scatter.** Cover, boulders and shrubs are placed as clusters (a parent point with children around it), not uniformly; clusters prefer slope breaks, the feet of rocks and the edges of trees.
4. **Vignettes.** Small compositions such as a ring of standing stones on a knoll, a fallen trunk with fungi, a boulder pile, a spring with reeds or a cairn on a pass. These are the smallest scale of P-016's diorama grammar (D-070), placed by its ambient placer (WP-2.8) as a pure function of the cell (D-069); this proposal defines none of its own. What it owes them: micro-relief under them that their site requirements can read through the one height function, cover and boulder kits their parts can use, and GPU placement that leaves their footprints clear.

These serve pillar 4 (discovery) at the smallest scale; the director's landmarks and quest hubs serve it at the largest.

### Instanced props and ground cover

Today trees, cover and props are placed on the CPU when their chunk comes into reach and copied into instance buffers. With GPU pages, placement moves into compute passes: per chunk, a kernel reads the height and material pages, hashes each candidate cell from the seed (the same hash the CPU uses today), and appends survivors to an instance buffer; a second pass culls instances against the frustum and distance each frame and writes the arguments of an indirect draw. three.js r187 supports indirect draws on the WebGPU backend (`BufferGeometry.setIndirect` with an `IndirectStorageBufferAttribute`). WGSL atomics count the appended instances; they are GPU atomics and need no cross-origin isolation, so rule 8 holds.

Items with gameplay weight keep a CPU record: props with colliders (karst towers, pillars) and, later, anything a quest or a combat rule reads. Purely visual cover (tufts, flowers, pebbles) lives only on the GPU. The forest's canopy height H stays the gameplay representation of a forest, as the style guide already says.

### Trees instead of the shell near the camera

Today the canopy shell is the understory between the instanced crowns within 600 m and the forest's whole mass beyond. Niklas's direction of 2026-11-27 (D-081): near the camera, individual trees replace the shell entirely; the shell stays for long range. Inside a forest the player then sees trunks, the ground between them and light through the gaps, as in the first reference image, instead of a dark sheet under crowns.

What it costs: with a horizontal view of about 72° and crowns on an 8 m lattice, closed forest holds about 3,500 trees in view within 600 m, 22,000 within 1.5 km and 39,000 within 2 km. With full models (40–80 triangles) to 350 m and far models (18–28) beyond, 1.5 km of closed forest is about 0.6 M triangles. Drawn as one indirect draw per species and model, that fits the budget. Drawn as today's one draw per quarter tile and kind, it does not; the change therefore lands with GPU placement (package 7). The shell begins where whole trees end, about 1.5 km at the laptop tier (the benchmark sets the figure), and rises behind the last trees as trees today shrink into it. The forest floor then needs its own cover: litter, ferns, fallen trunks and darker ground.

### Impostors for distant trees

Trees are instanced to 600 m (crowns) and 1.2 km (whole trees), with the canopy shell to 12 km. That serves closed forest, but the hedgerows, tree rows, riverside woods and lone landmark trees, the things a traveller navigates by, vanish at 1.2 km, which a 20 km vista notices. Octahedral impostors fill the gap: at startup, the tree kit's specs are rendered into an atlas of 8 to 16 views per species with flat-shaded albedo and normal per texel, so an impostor lights like its model; everything stays generated in code. Lines, singles and forest-edge trees draw as impostors from 1.2 km to about 4 km, cross-faded from the far model over 100 m. Beyond 4 km a 15 m tree is under 4 px and the terrain's canopy shading takes over. At about 9 species × 16 views × 128² texels × 8 bytes, the atlas takes about 20 MB with mipmaps.

### Culling

- **Quadtree:** keep the frustum and exact horizon tests; add a per-node height range from the page (the bounds are already per tile once a mesh exists).
- **Terrain occlusion:** a valley floor hides most of the land behind its ridges. A horizon map, the maximum elevation angle per azimuth around the eye computed from the coarse pages, culls nodes whose top lies under it. It is cheap and does most of the work in mountains.
- **Instances:** frustum and distance culling in the compute pass; occlusion against the previous frame's depth pyramid as a later step, only if the benchmark shows forest overdraw behind ridges.
- **Shading:** single-sided terrain, and a depth-only pre-pass for terrain and shell to test whether removing overdraw of the expensive terrain shader pays for the extra vertex pass.

### Memory budgets

| Item                                                                                    | Unit         | Count (laptop tier) | Total       |
| --------------------------------------------------------------------------------------- | ------------ | ------------------- | ----------- |
| Terrain pages (height R32F, material RGBA8, derived 2 × RG16F; 69² texels with borders) | about 80 KB  | 1,024               | 80 MB       |
| Instance buffers: trees, cover, props                                                   | 24–48 B each | 0.6 M               | 25 MB       |
| Impostor atlas                                                                          | about 20 MB  | 1                   | 20 MB       |
| Shared grid and index buffers                                                           | under 1 MB   | 1                   | 1 MB        |
| CPU: selection, page table, CPU-twin cache for the player's surroundings                |              |                     | under 50 MB |

That is about 130 MB of GPU memory for terrain and vegetation, against about 330 MB of meshes and 270 MB of CPU data in today's default budget of 600 MiB. Integrated laptop GPUs share system memory with the browser, so the smaller figure matters. The quality governor sizes the page pool by tier.

## Recommendation

**Option B: CDLOD on the existing cube-sphere quadtree, with tiles resident on the GPU**, plus GPU micro-relief, GPU placement of cover and trees, impostors for lines and singles, and horizon-map culling. It keeps what works (keys, horizon test, synthesizer, facet shading), removes the causes of the slowdowns at their source (JavaScript synthesis and per-tile meshes on the main thread), prevents cracks by construction instead of hiding them, and reaches 3 m at the feet by adding levels that cost GPU microseconds instead of CPU milliseconds. Option A is a fallback if B stalls; its scheduler and per-node error carry over. Option C solves a problem this world does not have (a flat, uniform terrain) and creates one it would have (face seams).

### Frame budget at the reference laptop

The reference machine is an Asus ROG Zephyrus G14 with an NVIDIA RTX 5070 Ti Laptop GPU (D-077). Two consequences:

- The machine is toward the upper end of the laptop range, so 60 fps on it is the target of the laptop tier, and the existing tablet tier and the quality governor keep weaker machines playable. A second run of the summit path on the G14's integrated GPU gives a lower-tier check without a second machine.
- The G14 has two GPUs. The app asks for the `high-performance` adapter (`src/render/common/webgpuSupport.ts`), but the browser and the operating system decide which one it gets. The benchmark records the adapter's description from `GPUAdapter.info` with every run and refuses to report a laptop-tier result from the integrated GPU.

| Part                                                                  | Budget     |
| --------------------------------------------------------------------- | ---------- |
| Main thread: selection, streaming, scheduling of every layer together | ≤ 2 ms     |
| Main thread: three.js submission, game, weather                       | ≤ 4 ms     |
| GPU: terrain and shell                                                | ≤ 4 ms     |
| GPU: trees, impostors, cover, props                                   | ≤ 3 ms     |
| GPU: sky, clouds, precipitation                                       | ≤ 4 ms     |
| GPU: post                                                             | ≤ 2 ms     |
| Headroom                                                              | about 2 ms |

### Work packages

The first package is WP-1.11 in phase 1 (D-082). The rest belong to phase 2 beside P-016's WP-2.1 to WP-2.8 and are numbered when Niklas sets the order of the two sets; packages 2 to 5 touch only the renderer and can run alongside P-016's route and settlement work, while package 8 should come before P-016's ambient placement (WP-2.8), which places its vignettes on this ground. Each needs Niklas's sign-off before the next, and each ends with the benchmark run and its table.

Numbered at phase 1's exit (WP-1.10, 2026-11-28): packages 2 to 10 are WP-2.11 to WP-2.19; their run order among phase 2's packages is in `docs/build-order.md`.

1. **WP-1.11 Terrain benchmark and baseline.** The scene below, its tool and a first table of the current renderer, headless and on the G14. It changes no behavior. _Done when:_ the baseline is recorded in this proposal's appendix and in `docs/visual-style.md`'s performance section.
2. **One build scheduler and the cheap fixes.** A single main-thread budget shared by terrain, trees, cover and props (no "at least one each"); single-sided terrain; a per-node error from the data in place of the fixed 5%; the canopy shell's z-fighting fix; the depth pre-pass trial. _Done when:_ the benchmark's hitches over 33 ms fall by half, the coplanarity check reports zero, and the renders show no other visual change.
3. **GPU tile pages.** The synthesizer writes into a page pool; a kernel derives slope, coast distance and forest edge density; data tiles stop going to the CPU except for the CPU twin's patches. _Done when:_ the current meshes read their attributes from pages, readback per tile is gone, and the GPU tests pass.
4. **CDLOD terrain.** One shared grid, instanced; vertex shader height fetch and distance morph; restricted quadtree; per-instance storage for what the per-object uniforms carry; one draw for terrain, one for shell; skirts off. _Done when:_ the crack and T-junction checks of the benchmark report zero, the popping metric is under its threshold, and the faceted look matches the baseline renders.
5. **Levels 11 and 12 and the GPU detail kernel.** `MAX_TILE_LEVEL` to 12 (after WP-1.6); render detail and edits in WGSL with a CPU twin; a test bounding their difference at a centimeter; `GENERATOR_VERSION` unchanged unless baked output changes. _Done when:_ the walker stands on 3 m facets, its feet and the drawn surface agree within the test's bound, and the frame budget holds.
6. **Micro-relief by terrain type.** Hillocks on all soft ground first, then the other kinds of the table one at a time, each with renders (`hover`, `skid`, a gorge rim, a moraine) and the style guide updated in the same commit; micro-facets retuned. _Done when:_ Niklas signs off the look on the renders.
7. **GPU placement and culling of cover and trees; trees replace the near shell.** Compute placement into instance buffers, indirect draws, GPU frustum and distance culling; CPU records only for items with colliders; whole trees to about 1.5 km and the shell beyond them only (D-081). _Done when:_ the same seed places the same items as the CPU did (a comparison test), the layers' main-thread time is under 0.5 ms, and the walk path through closed forest holds the frame budget.
8. **Local variation.** Patches with character, color patches, clustered scatter, the dense grass carpet near the camera, mossy and buried boulders and wear masks, with renders of two meadows a kilometer apart; P-016's vignettes (WP-2.7, WP-2.8) stand on this ground. _Done when:_ Niklas signs off the look, and the walk path holds the frame budget.
9. **Impostors for lines and singles.** The atlas built at startup from the tree specs; impostors 1.2 to 4 km with a cross-fade. _Done when:_ hedgerows and landmark trees read at 4 km in the `range` and summit views with no popping at the cross-fade.
10. **Horizon-map culling and the memory governor.** Occlusion of nodes under the horizon map; page pool and instance budgets by quality tier, stepped by the quality governor after the atmosphere. _Done when:_ the gorge leg of the benchmark draws at least 30% fewer nodes and memory stays inside the table at every tier.

### Benchmark scene

One fixed seed (1983, as the render previews use) at the default grid, and four camera paths as data files, each a list of timed keyframes, so the same path runs in the browser and headless:

1. **Walk** (120 s): the walker's third-person camera at running speed (5.5 m/s) from a village through a meadow, along a forest edge, 200 m into closed forest and out over a stream crossing. Tests near detail, cover, tree edges, the trees that replace the near shell, and the facets at the feet.
2. **Summit** (60 s): climbing to a summit, then a slow 360° turn. Tests the 20 km vista, impostors, ridge silhouettes and horizon culling.
3. **Gorge** (60 s): along a canyon rim and down into it. Tests rim sharpening, talus and terrain occlusion.
4. **Glide** (60 s): a griffin's height of 300 m at 30 m/s across a face seam of the cube. Tests streaming at the highest speed and the seams of tiles and faces.

Measured per path: frame time at the 50th, 95th and 99th percentile, the longest frame and the count over 33 ms; main-thread time by section (`sectionTimer.ts`); GPU time by pass (`gpuTiming.ts`, timestamp queries); draws and triangles; nodes visited and drawn; tiles synthesized per second and the time from a tile being wanted to being drawn; GPU and JavaScript heap memory. Three image checks run headless. A **coplanarity check** renders the depth of the terrain alone and of each layer drawn on it (the shell today) from the same camera and counts pixels where the two depths agree within a relative 10⁻⁶ (target zero): it catches z-fighting even when a single deterministic frame shows no flicker. A **crack check** that draws terrain only over a magenta clear color and counts magenta pixels below the horizon line (target zero), and a **pop check** that compares consecutive frames of a slow path pixel by pixel and reports the largest frame-to-frame change in terrain pixels away from moving objects (target: no change larger than the morph produces in one frame). Results go to `tools/out/bench-<path>-<date>.json`, and each work package adds a row to a table in this proposal.

Headless runs give counts and the image checks on any machine; frame times come from the G14 only. Every result file records the seed, the commit, the browser and the adapter.

## Decision

Niklas, 2026-11-27, recorded in `docs/decision-log.md`:

1. **D-076.** CDLOD on the cube-sphere quadtree with GPU-resident tiles (option B); the tuned current approach (option A) is the fallback.
2. **D-077.** The reference machine for 60 fps is an Asus ROG Zephyrus G14 with an RTX 5070 Ti Laptop GPU.
3. **D-078.** 3 m is the finest vertex spacing for now (level 12 at R = 500 km); the micro-relief kinds and their order stand as in package 6, with hillocks on all soft ground first.
4. **D-079.** The one height function gets a CPU twin of the GPU detail kernel, with a test bounding their difference.
5. **D-080.** Impostors for lines and singles (hedgerows, tree rows, riverside woods, landmark and edge trees) only.
6. **D-081.** Near the camera, individual trees replace the canopy shell; the shell stays for long range. The distance where one gives way to the other is set from the benchmark.
7. **D-082.** The benchmark package starts now as WP-1.11, inside phase 1, as a measurement that changes no behavior.

Later: D-078 was superseded on 2026-11-30 by D-117 (P-022: 0.75 m within 40 m of the camera), and the grass carpet of package 8 moved to P-022's near cover layer (WP-2.33, D-118).

Feedback of the same day, folded in above: the z-fighting report (diagnosis under _What the code has today_), more local variation at the fine scale (_Local variation at the fine scale_, package 8), and the Valheim references (_What the Valheim references show_).

## References

- F. Strugar, "Continuous Distance-Dependent Level of Detail for Rendering Heightmaps", _Journal of Graphics, GPU, and Game Tools_ 14(4), 2009.
- F. Losasso and H. Hoppe, "Geometry Clipmaps: Terrain Rendering Using Nested Regular Grids", _ACM SIGGRAPH_ 2004.
- A. Asirvatham and H. Hoppe, "Terrain Rendering Using GPU-Based Geometry Clipmaps", _GPU Gems 2_, 2005.
- T. Ulrich, "Rendering Massive Terrains using Chunked Level of Detail Control", _SIGGRAPH_ course notes, 2002.
- R. Brucks, "Octahedral Impostors", 2018, as used for distant trees in several open-world games.

## Appendix: benchmark results

The benchmark of WP-1.11 flies the paths of _Benchmark scene_ as built on 2026-11-28 (`tools/bench/paths/`, laid out by `tools/bench.paths.preview.ts` on generator 3 and the 512² grid):

- **walk**: 2 m eye height at 5.5 m/s from a village over open ground into closed forest, 610 m in 111 s; the observer's eye, not yet the walker's third-person camera, and no stream crossing.
- **summit**: 20 s up the last 500 m (143 m of climb) to the highest point of the level-6 tiles near the highest global cell (10,426 m; the cell itself holds 9,081 m), from 30 m above the ground down to 2 m, then a full turn in 40 s.
- **gorge**: 30 s at 2 m along a rim in the canyon spot's arid upland, where the level-6 ground falls 218 m within 300 m, looking across the drop; then 30 s out over it, following the ground down at 30 m above it.
- **glide**: 300 m above the ground at 30 m/s for 60 s across the seam of cube faces 0 and 5.

The first layout of the summit and the gorge took the global grid's highest cell and the canyon spot as they stand; the frames of that run showed the summit path facing a rock face and the gorge path on grassland kilometers from any drop, so both were laid out again on the level-6 tiles (`SHOTS=5` saves frames along each path to check this). `tools/terrainBench.preview.ts` runs them headless with a simulated clock: each frame advances the camera by a fixed step, so every machine flies the same poses, while tiles are synthesized at the machine's own pace between frames. Before each path the view settles at its first pose until nothing is pending, so shader compilation and the first cache fill stay out of the measured frames. Draws, triangles and tile counts mean the same on a software driver as on a GPU; times do not.

### Headless baseline (lavapipe, 2026-11-28)

Commits `ebdf35e` (walk, glide), `707b31d` (summit) and `1689289` (gorge), 1280 × 704 pixels with four samples, fair weather at 11:00 local time, one frame per 0.25 s of path, on Mesa's llvmpipe (lavapipe) in a cloud container. Frame times there run from 1.2 to 4.6 s and are left out; the CPU sections are this container's and lavapipe competes with them for the CPU, so only their order counts.

| Path   | Frames | Settle (frames) | Draws p50 / max | Triangles p50 / max | Tiles drawn max | Nodes visited max | Data tiles max | Tiles made on the path | Frames waiting for data | Trees max | GPU memory | Heaviest CPU sections (mean ms)  |
| ------ | -----: | --------------: | --------------: | ------------------: | --------------: | ----------------: | -------------: | ---------------------: | ----------------------: | --------: | ---------: | -------------------------------- |
| walk   |    444 |             652 |         81 / 91 |       0.59 / 0.63 M |              28 |                48 |             67 |                      0 |                       0 |    10,289 |     98 MiB | draw 11.8, forest 4.0, cover 1.7 |
| summit |    241 |              95 |         42 / 47 |       0.27 / 0.32 M |              34 |                59 |             96 |                      6 |                       2 |         0 |    125 MiB | draw 7.3, terrain 2.2, cover 1.2 |
| gorge  |    241 |             285 |         83 / 93 |       0.57 / 0.61 M |              33 |                62 |             79 |                      0 |                       0 |     1,085 |    109 MiB | draw 9.6, cover 7.2, terrain 1.6 |
| glide  |    241 |             218 |         45 / 49 |       0.31 / 0.34 M |              34 |                67 |             64 |                      0 |                       0 |         0 |    103 MiB | cover 6.0, draw 6.0, terrain 2.3 |

What the counts say about the current renderer:

- **Every path stays inside the data tiles it settled with**, or nearly: a level-6 data tile spans about 12 km and the bubble around the camera holds them all, so even the glide's 1.8 km builds no data tile. The glide tests the seam, not streaming at speed; a longer or faster leg would be needed for the latter, and the browser run of WP-1.11c can add one if the G14's numbers call for it.
- **The walk and the gorge are the heaviest views**, at about 80 draws and 0.6 M triangles: the walk for its trees (10,289 at most, and the forest is its costliest CPU section after the draw), the gorge for its ground cover (7.2 ms on average, nearly as much as the draw).
- **Under closed forest the walk's view goes dark**: from 2 m the canopy shell closes over the camera (frames at 75 s and 105 s), the case D-081 answers with trees in place of the near shell.
- **The summit draws no trees** (10,426 m is above every treeline) and makes the most tiles on its turn: the 360° view asks for tiles the first pose did not see.
- **The finest level drawn is 9 everywhere** (24 m between vertices at R = 500 km; 6 m is its data texel, as P-022 notes); levels 10 to 12 come with P-017's package 5.

The result files, with every frame, are `tools/out/bench-<path>-2026-11-28-lavapipe.json` on the machine that ran them; they are not kept in the repository. The G14's run (WP-1.11c) adds frame times and GPU time by pass.

### Image checks (lavapipe, 2026-11-28)

WP-1.11b adds three checks to the runner (`CHECKS=1`, `tools/bench/imageChecks.ts`). Each draws only the terrain into an image of its own, on a layer of its own with a magenta clear color and no sky, and reads color and depth back:

- **Coplanarity** draws the tiles, then the canopy shells, and counts the pixels where both are drawn and their depths agree to 10⁻⁶ of the depth: where the shell lies on the ground, the two surfaces fight.
- **Cracks** casts each pixel's ray against a sphere at the lowest ground of the drawn tiles; a pixel whose ray must hit the ground between the near and far planes and that no tile covers is a crack.
- **Pops** draws the previous frame's tile selection and the current one from the same pose and counts the pixels whose color changes by more than 16 of 255: what the eye sees change between two frames from the selection alone, with camera motion taken out.

The first checked frame of each path also runs two controls, which the checks must fail: the tiles drawn against themselves must come out coplanar everywhere, and hiding the tile nearest the eye must open a crack.

Same commits, size, weather and step as the baseline; the checks run on every fourth frame (once per second of path), so a pop compares two selections 0.25 s apart. The failure images (`bench-<path>-2026-11-28-checks-<check>.png`, gray tiles, magenta holes, red coplanar pixels, yellow pops) show each check's worst frame.

| Path   | Checked frames | Coplanar: frames / max px | Shell over ground, max px | Cracks: frames / max px | Must hit ground, max px | Pops: frames / max px / p95 | Control: self-coplanar | Control: nearest tile hidden |
| ------ | -------------: | ------------------------: | ------------------------: | ----------------------: | ----------------------: | --------------------------: | ---------------------: | ---------------------------: |
| walk   |            111 |                     0 / 0 |                   576,403 |                   0 / 0 |                 543,566 |        84 / 66,476 / 18,134 |  574,420 of 574,420 px |                   169,376 px |
| summit |             61 |                     0 / 0 |                     4,894 |                   4 / 2 |                 320,438 |                 1 / 165 / 0 |  559,337 of 559,337 px |                         0 px |
| gorge  |             61 |                56 / 2,702 |                   369,868 |                   0 / 0 |                 658,456 |                   2 / 1 / 0 |  595,627 of 595,627 px |                         0 px |
| glide  |             61 |                     0 / 0 |                        52 |                   0 / 0 |                 656,490 |              18 / 274 / 178 |  705,895 of 705,895 px |                   110,000 px |

What the checks say:

- **The gorge reproduces case 1 of the diagnosis at the default canopy range.** On 56 of 61 frames up to 2,702 pixels along the far edge of the plain below the rim are coplanar: the shell's fade band (9 to 12 km) lies in view there and flattens onto the ground. On the walk the shell covers up to 576,403 pixels without a coplanar one, because from 2 m the horizon is about 1.4 km away and the fade band never shows. Shortening the canopy range to 600 m with a 300 m fade (`CANOPY_RANGE=600 CANOPY_FADE=300`) brings the same fight onto the walk (93 and 203 pixels on its first two checked frames), so the check finds it wherever the band is in view.
- **No path shows a crack** beyond 2 pixels on 4 of the summit's frames; the failure image shows none to the eye, and at that size it may as well be the ray test and the rasterizer disagreeing on one silhouette pixel as a hole. The check is sound where it matters: hiding a tile opens 110,000 to 169,376 crack pixels on the walk and the glide.
- **The walk pops, the rest barely.** At walking pace the selection changes on 84 of 111 checked frames, by up to 66,476 pixels (5% of the image) and 18,134 at the 95th percentile; the failure image shows a whole near tile changing at once along its edges, as when today's renderer swaps a tile for its children in one frame; whether the morph should have hidden it is for packages 2 and 3 to find out. The glide's pops, at most 274 pixels, are distant tiles; the summit's one pop (165 pixels) comes from its turn. P-017's target, no change larger than the morph makes in one frame, needs the morph measured first; until then these counts are the baseline packages 2 and 3 must lower.
- **The crack control fails to fail on the summit and the gorge**: hiding the nearest tile opens no crack there, probably because from those poses the nearest tile lies below the view (not verified). The control proves the check on two paths of four; a stronger control would hide the nearest tile in view.

Counts depend on the step: a 10 s step in a trial run showed walk pops up to 437,836 pixels, so pops are only comparable at the same step.

### The browser runner (WP-1.11c)

`npm run bench` (`tools/browser.bench.mjs`) opens the app in Chromium with `?bench=all`; the app (`src/app/bench/browserBench.ts`) flies the same path files through its own world view on the machine's GPU and hands the results back. The same run works by hand: `?bench=all` in Chrome's address bar, then _Save results_ under the table. It differs from the headless runner in three ways:

- **The clock is real.** The camera stands where the path is at the time since the path started, so a slow machine draws fewer frames of the same path, and the frame time is the interval between animation frames: what the player sees, vsync included.
- **The GPU is timed by pass** where the adapter offers timestamp queries (`trackTimestamp`, on only for the benchmark): each render call of a frame is named by what it draws and the target it draws into (the post pipeline's targets carry names such as `post scene`), and compute passes count as one sum. Without timestamps the GPU columns stay empty.
- **The quality is pinned**: render scale 100 % and no quality governor, the app's other defaults as they are, so a run measures the renderer and not the governor's answer to it. The viewport is 1280 × 704 at a pixel ratio of 1, as the headless runs.

Before each path the view settles at its first pose until nothing has loaded for a second, at most two minutes. Counters (draws, triangles, tiles, trees, memory) are read as in the headless runner (`src/app/bench/benchStats.ts`), so the two runs' counts compare directly.

A run in this repository's cloud container did not get past the first frame: on lavapipe the world view's first frame grows Chromium's GPU process to about 12 GB in two minutes, and the container's memory limit stops it. The browser smoke test (`npm run smoke`) fails the same way, so the cause lies in the app on that driver and not in the benchmark. `tests/browserBench.test.ts` runs the benchmark's sequence (settle, fly, record, next path, report) on a stand-in scene instead. The G14 baseline comes from Niklas's run: `npm run build`, `npm run preview`, then `npm run bench` with the window in front, or `?bench=all` by hand.

### G14 baseline (browser, 2026-11-28)

Niklas's run of `npm run bench` on the G14: AMD RDNA 3 (`amd rdna-3`), Chrome 153 on Windows, GPU timestamps available, 1280 × 704 at a pixel ratio of 1, generator 3, fair weather at 11:00, quality pinned (render scale 100 %, no governor). The display runs at 120 Hz, so an unhindered frame takes 8.4 ms. The four paths ran in one app session in the order walk, summit, gorge, glide; GPU memory and data tiles carry over from one path to the next.

| Path   | Frames | Frames per second | Frame p50 / p95 / p99 / max (ms) | Frames over 33 ms | CPU p50 / p95 (ms) | GPU p50 / p95 (ms) | Scene pass, mean (ms) | Draws p50 / max | Triangles p50 / max | Tiles made | Frames waiting for data | GPU memory |
| ------ | -----: | ----------------: | -------------------------------: | ----------------: | -----------------: | -----------------: | --------------------: | --------------: | ------------------: | ---------: | ----------------------: | ---------: |
| walk   |  3,624 |              32.7 |         26.2 / 58.8 / 67.1 / 335 |      1,603 (44 %) |          3.3 / 5.3 |        28.0 / 33.4 |                  27.6 |         74 / 78 |       0.49 / 0.64 M |          0 |                       0 |    107 MiB |
| summit |  6,011 |             100.2 |          8.4 / 17.0 / 25.5 / 268 |        43 (0.7 %) |          2.1 / 3.5 |         4.0 / 18.8 |                   5.4 |         43 / 48 |       0.28 / 0.32 M |          4 |                       2 |    145 MiB |
| gorge  |  1,265 |              21.1 |       49.8 / 100.5 / 110.3 / 134 |        923 (73 %) |          4.4 / 7.6 |        44.1 / 59.0 |                  43.1 |         84 / 93 |       0.58 / 0.62 M |          0 |                       0 |    177 MiB |
| glide  |  6,142 |             102.4 |           8.4 / 16.8 / 16.9 / 26 |                 0 |          2.5 / 3.9 |          8.3 / 9.2 |                   7.4 |         45 / 49 |       0.31 / 0.34 M |          0 |                       0 |    209 MiB |

What the G14 says:

- **At standing height the frame waits for the GPU, and the GPU for one pass.** The frame time follows the GPU time (walk: 26.2 ms against 28.0 ms at the median), while the main thread needs 2 to 5 ms. The scene pass, which draws terrain, trees, cover, settlements and sky into the post pipeline's target, takes 95 % or more of the GPU's time; the post pipeline (volumetrics, bloom, grade) adds about 1 ms.
- **The cost follows the ground near the camera, not trees or triangles.** Along the walk the GPU time falls from 31 to 26 ms while the trees rise from about 1,000 to 11,000 and the triangles from 0.46 to 0.63 M. On the gorge's rim, with about 70 trees, it is 47 to 54 ms; over the drop at 30 m above the ground, 35 ms. The summit's 2 m above every treeline costs 4 ms, and its turn rises to 19 ms where the view swings over lower, covered ground. The work is per pixel near the ground. Ground cover is the first suspect (the gorge's heaviest section after the draw in the headless run, and light on the summit), but the timestamps cannot split the scene pass: a run with cover off would decide it.
- **Against the budgets of `docs/visual-style.md`**: the glide and the summit hold 60 fps and more; the walk (33 fps) and the gorge (21 fps) do not, at 0.9 M pixels where the budget asks for 1080p at 75 % (1.2 M pixels). The walk keeps the forest's 30 fps floor at the median but not at the 95th percentile.
- **Two hitches.** A walk frame of 335 ms (at 42.8 s) whose main-thread and GPU time are ordinary: the time went outside the frame's measured work (garbage collection, a worker's message or the compositor), not yet located. A summit frame of 268 ms (at 33.9 s) with 114 ms on the main thread, in the terrain's update on the turn.
- **Streaming keeps up**: no path waits for data but the summit's turn (2 frames, 4 tiles made), as in the headless run.
- **The counts agree with the headless run's within 10 to 20 %** (walk: 74 against 81 draws, 0.49 against 0.59 M triangles at the median). The browser flies in real time and draws other frames of the same path; the difference has not been traced further.

### The shell's fix (WP-2.11a, lavapipe, 2026-11-28)

The canopy shell now carries the height it was lifted by to its fragment stage and is cut wherever that height is under 0.25 m or 0.005% of the distance (0.6 m at 12 km), so it never lies on the ground (case 1 above). The coplanarity check after the fix, generator 4, the image checks on every checked frame:

| Run                                                 | Checked frames | Coplanar frames / max px, before | Coplanar frames / max px, after | Shell over ground, max px |
| --------------------------------------------------- | -------------: | -------------------------------: | ------------------------------: | ------------------------: |
| gorge, default range, one frame per second          |             61 |                       56 / 2,702 |                           0 / 0 |                   308,225 |
| walk, range 600 m and fade 300 m, one frame per 2 s |             56 |             2 of 2 checked / 203 |                           0 / 0 |                   507,884 |

The shell still covers most of the view in both runs, so the check still compares the two surfaces. The renders `mixed`, `conifer`, `treeline` and `hover` of seed 1983 differ from before in 80, 6, 0 and 0 pixels: a few specks of distant forest in the fade band, where the shell now gives way to the terrain's canopy shading a little earlier.

### Four repeats of the G14 baseline (2026-11-29)

Niklas's first layer runs (`OFF=cover`, `shell`, `trees`, `terrain`) were served by a build from `main`, which does not have the layer switch, so all four measured the whole scene: they are four repeats of the baseline, and they show how much a run varies. GPU time at the median was 28.9 to 29.6 ms on the walk (28.0 ms on 2026-11-28) and 42.4 to 46.1 ms on the gorge (44.1 ms); draws, triangles and trees were the same in every run. The frame time is quantized by the display's 120 Hz: the walk's median frame rose from 26.2 to 33.3 ms (three refreshes to four) on about a millisecond more GPU time, so GPU time, not frame time, is the measure to compare runs by. `tools/browser.bench.mjs` now stops when the app it opens does not switch the layers it was asked to.

### Layer runs on the G14 (WP-2.11a, 2026-11-29)

Niklas ran the walk and the gorge with one layer switched off at a time (`npm run bench` with `OFF`; the build of commit `e3482f8` for `terrain`, the switch's fix, and of `1cb0d43` for the others). GPU time of the frame in ms; the full scene is today's run with nothing switched off (four repeats of it varied by ±2 ms on the gorge, ±0.5 ms on the walk).

| Path  | Switched off | GPU p50 / p95 | GPU by stretch                                 | Draws p50 | Triangles p50 | Frames per second |
| ----- | ------------ | ------------: | ---------------------------------------------- | --------: | ------------: | ----------------: |
| walk  | nothing      |   29.6 / 36.9 | 33.4, 30.8, 26.4 (0–30, 30–75, 75–111 s)       |        75 |        0.49 M |              31.5 |
| walk  | terrain      |   10.5 / 12.9 | 9.9, 10.6, 11.5                                |        47 |        0.25 M |              77.2 |
| walk  | shell        |   27.6 / 34.0 | 31.1, 27.8, 25.2                               |        53 |        0.30 M |              33.1 |
| walk  | cover        |   29.2 / 35.7 | 32.3, 29.4, 27.6                               |        74 |        0.49 M |              31.8 |
| walk  | trees        |   34.8 / 41.9 | 37.7, 35.7, 32.5                               |        59 |        0.41 M |              26.8 |
| gorge | nothing      |   46.1 / 58.5 | 50.7, 38.9 (rim 0–30 s, over the drop 30–60 s) |        84 |        0.58 M |              21.4 |
| gorge | terrain      |   12.1 / 15.1 | 11.9, 12.9                                     |        50 |        0.28 M |              67.5 |
| gorge | shell        |   36.3 / 54.4 | 42.3, 33.0                                     |        61 |        0.38 M |              25.1 |
| gorge | cover        |   44.1 / 56.5 | 49.1, 38.5                                     |        74 |        0.49 M |              21.8 |
| gorge | trees        |   47.5 / 61.9 | 54.0, 40.2                                     |        77 |        0.57 M |              20.5 |

What the runs say:

- **The terrain's own surface is the frame's cost: 19 ms of the walk's 30 and 34 ms of the gorge's 46.** Without it the walk runs at 77 fps and the gorge at 68. It draws about 0.25 M triangles in some 30 draws, so the cost is per pixel: the land shader on every pixel of near ground (diagnosis item 5 above).
- **Trees make the frame cheaper, not dearer.** Without them the walk's GPU time rises by 5 ms: the crowns hide ground that the terrain shader then no longer shades in full, so the depth test already saves terrain work where something stands in front of it. A depth pre-pass would extend that saving to everything the terrain shader shades and then overdraws.
- **The canopy shell costs 2 ms on the walk and 8 to 10 ms on the gorge,** where the plain below the rim holds forest in the shell's range; its shader is the terrain's again.
- **Ground cover and trees cost little on the GPU:** 0.4 ms for the cover on the walk and 2 ms on the gorge, inside the runs' spread.
- **The main thread is not the limit:** 2.6 to 4.3 ms per frame in every run.

For WP-2.11b this moves the weight from the main thread's budgets to the terrain's fragment cost: the depth pre-pass, then the terrain shader taken apart (roads, rivers, lights, water, facets) the same way, layer by layer.

### The terrain shader taken apart on the G14 (WP-2.11b, 2026-11-29)

Niklas's runs of commit `322ce4f`: the canopy shell's fix and single-sided terrain are in the base; each other run switches one part of the terrain shader off (`OFF`) or one draw order on (`TRY`). GPU time of the frame in ms.

| Run                          | Walk GPU p50 / p95 | Gorge GPU p50 / p95 | Gorge draws, triangles |
| ---------------------------- | -----------------: | ------------------: | ---------------------: |
| base                         |        19.8 / 23.0 |         32.5 / 42.5 |             84, 0.61 M |
| roads off                    |        20.3 / 26.5 |         16.1 / 23.2 |             84, 0.61 M |
| rivers off                   |        12.2 / 16.6 |         31.0 / 40.5 |             84, 0.61 M |
| lights off                   |        19.3 / 25.5 |         28.5 / 36.7 |             84, 0.61 M |
| surface off                  |        19.5 / 25.9 |         28.4 / 37.5 |             84, 0.61 M |
| shine off                    |        19.8 / 26.3 |         28.9 / 37.7 |             84, 0.61 M |
| terrain drawn last (`order`) |        29.8 / 39.7 |         35.6 / 48.6 |             84, 0.61 M |
| depth pre-pass (`prepass`)   |        14.7 / 19.8 |         23.5 / 32.8 |            117, 0.92 M |

What the runs say:

- **The base is already a third cheaper than WP-2.11a's runs** (19.8 against 29.6 ms on the walk, 32.5 against 46.1 on the gorge). The shell's fix and single-sided terrain are the two changes between them.
- **The cost sits in the per-pixel loops over segment lists:** roads took 16 of the gorge's 32 ms, rivers 7.6 of the walk's 20. A mesh looped over its level-6 ancestor's list (64 times its own area at level 9), or over one list per level-3 tile at levels 3 to 5. The lists now exist at every level from 3 to 8 and each mesh loops over its own (`riverTables.ts`).
- **The land surface, lights and shine cost 0 to 4 ms each,** inside the runs' spread on the gorge and nothing on the walk: the shader's look is not where the time goes.
- **Drawing the terrain last on its own costs more,** since the trees, cover and the canopy shell are then shaded behind hills with nothing in the depth buffer; **with a depth pre-pass of the terrain first** the frame falls by 26% on the walk and 28% on the gorge, for 27 to 33 more draws of a cheap depth-only material. The pre-pass is now the default (`OFF=prepass` turns it off).

### WP-2.11b on the G14 (2026-11-29)

Niklas's runs of commit `e6ef84d`: segment lists at every level, the pre-pass on by default, the shell's fix and single-sided terrain. GPU time of the frame in ms, and the frames over 33 ms of the whole path.

| Path  | WP-1.11c (2026-11-28) | Base of the shader split |            Now | Now without the pre-pass | Frames over 33 ms, WP-1.11c → now | Frames per second now |
| ----- | --------------------: | -----------------------: | -------------: | -----------------------: | --------------------------------: | --------------------: |
| walk  |                  28.0 |                     19.8 |  7.5 (p95 8.8) |                     10.4 |      1,603 of 3,624 → 4 of 12,241 |                   110 |
| gorge |                  44.1 |                     32.5 | 9.5 (p95 11.6) |                     10.6 |        923 of 1,265 → 19 of 5,195 |                    87 |

The per-level lists took the largest share: on their own (pre-pass off) they bring the walk from 19.8 to 10.4 ms and the gorge from 32.5 to 10.6; the pre-pass takes a further 28% and 10% off. Both paths now hold the display's 120 Hz at the median frame and 60 fps at the 95th percentile on the walk; the gorge's 95th percentile frame is 25 ms. The main thread needs 2.7 to 4.1 ms. Package 2's single main-thread budget and its per-node error were not built: the frame no longer waits on either.

### GPU tile pages (WP-2.12, lavapipe, 2026-11-30)

Headless runs of the summit and the glide (`PATHS=summit,glide STEP=0.25`, 1280 × 704, fair weather at 11:00, generator 4) at the package's base (`51ff75a`) and with WP-2.12a to c (`323d5f0`), on lavapipe in a cloud container. The base's run shared the container's four cores with render jobs and the second did not, so their times do not compare (the summit's median frame 2.6 s against 1.1 s); the counts do.

| Path   | Data tiles on the CPU, max | Pages, max | Tiles read back while settling | Tiles paged only | Tiles made on the path / read back | Draws p50 / max | Triangles p50 / max |
| ------ | -------------------------: | ---------: | -----------------------------: | ---------------: | ---------------------------------: | --------------: | ------------------: |
| summit |                    96 → 50 |         92 |                        96 → 50 |               42 |                      6 / 6 → 6 / 0 |         42 / 47 |       0.29 / 0.33 M |
| glide  |                    64 → 19 |         64 |                        64 → 19 |               45 |                                  0 |         45 / 49 |       0.32 / 0.36 M |

Draws, triangles and tiles drawn are unchanged. About half of the summit's tiles and two thirds of the glide's now stay on the GPU; what still comes back is the level-6 bubble around the camera and the tiles the layers ask for (trees, cover, buildings, mountain shadows), the CPU twin's patches, and the level-6 tiles under the meshes of levels 7 to 9, which are still built on the CPU (WP-2.14 moves them). The six tiles the summit's turn makes on the path all stay on the GPU. The heaviest frame's terrain section fell from 55 to 33 ms on the summit, but with the first run contended that says little; the G14's browser run is the measure for the summit's 268 ms frame, and has not been made.

### Full screen on the G14 (browser, 2026-12-01)

Niklas's runs of the summit and the walk by hand in Chrome (`?bench=summit,walk`), full screen at 2880 × 1546 device pixels and a pixel ratio of 1.875 (4.45 M pixels, 4.9 times the series above), on `amd rdna-3`, the integrated GPU; quality pinned as before.

| Run                | Walk GPU p50 / p95 (ms) | Summit GPU p50 / p95 (ms) |
| ------------------ | ----------------------: | ------------------------: |
| as built           |             41.8 / 55.6 |               14.9 / 96.6 |
| `pages=0`          |             41.9 / 58.3 |              19.1 / 107.0 |
| `benchTry=prepass` |             40.5 / 49.4 |              18.7 / 108.5 |
| `benchOff=tunnels` |             43.1 / 57.9 |              17.6 / 101.5 |

Scaled by the pixel count, the walk costs about what it did after WP-2.11b (7.5 to 10.4 ms at 0.90 M pixels predicts 37 to 51 ms): the cost per pixel has not grown, and the step from the November series is the window's size (D-134). WP-2.12's pages and the tunnels' bore meshes cost nothing measurable. The depth pre-pass saves about 3% where it saved 28%; the tunnel mouths' discard, which turns off the early depth test for the whole terrain shader, is the suspect, and a run with `?holes=0` would decide it (WP-2.13).

### CDLOD terrain (WP-2.13, lavapipe, 2026-12-01)

Headless runs of the four paths at the package's base (`d2d376d`) and with WP-2.13a to d (`402d9d7`; the pops of the selection on the summit and the glide measured again with the check's final form, see below), at the same settings: `STEP=1` (one frame per second of path, so a pop compares two cuts a second apart), 640 × 352 with four samples, every frame checked (`CHECKS=1`, `CHECK_CONTROL=1`, `GROUND=0`), fair weather at 11:00, generator 7, on lavapipe in a cloud container. Draws, triangles and tiles are the whole scene's or the terrain's as before; of the times, only the terrain's own main-thread section is given, and only its order counts.

| Path   | Run     | Draws p50 / max | Triangles p50 / max | Tiles drawn max | Nodes visited max | Meshes or slots max | Terrain section mean (ms) | Frames waiting for data |
| ------ | ------- | --------------: | ------------------: | --------------: | ----------------: | ------------------: | ------------------------: | ----------------------: |
| walk   | base    |         61 / 65 |       0.41 / 0.43 M |              27 |                46 |                  68 |                       1.5 |                       0 |
| walk   | WP-2.13 |         29 / 34 |       0.46 / 0.48 M |              37 |               266 |                 266 |                       3.0 |                       0 |
| summit | base    |         37 / 40 |       0.24 / 0.27 M |              27 |                47 |                  77 |                       1.7 |                       1 |
| summit | WP-2.13 |         12 / 12 |       0.38 / 0.53 M |              65 |               278 |                 278 |                       3.9 |                       0 |
| gorge  | base    |         80 / 89 |       0.57 / 0.61 M |              29 |                56 |                  98 |                       1.6 |                       0 |
| gorge  | WP-2.13 |         29 / 44 |       0.54 / 0.58 M |              35 |               218 |                 218 |                       3.0 |                       0 |
| glide  | base    |         48 / 53 |       0.32 / 0.37 M |              34 |                66 |                 107 |                       3.1 |                       0 |
| glide  | WP-2.13 |         17 / 17 |       0.28 / 0.32 M |              34 |               170 |                 171 |                       3.2 |                       2 |

| Path   | Run     | Checked frames | Cracks: frames / max px | T-junctions: frames / max | Pops: frames / max px / p95 | Pops of the selection: frames / max px | Coplanar: frames / max px |
| ------ | ------- | -------------: | ----------------------: | ------------------------: | --------------------------: | -------------------------------------: | ------------------------: |
| walk   | base    |             93 |                   0 / 0 |              not measured |                  15 / 3 / 2 |                           not measured |                    12 / 2 |
| walk   | WP-2.13 |             93 |                   0 / 0 |                     0 / 0 |                  11 / 3 / 1 |                                  0 / 0 |                     0 / 0 |
| summit | base    |             61 |                   1 / 1 |              not measured |               29 / 542 / 45 |                           not measured |                     0 / 0 |
| summit | WP-2.13 |             61 |                   0 / 0 |                     0 / 0 |            29 / 1,038 / 124 |                                  0 / 0 |                     0 / 0 |
| gorge  | base    |             61 |                   0 / 0 |              not measured |                   0 / 0 / 0 |                           not measured |                     0 / 0 |
| gorge  | WP-2.13 |             61 |                   0 / 0 |                     0 / 0 |                   0 / 0 / 0 |                                  0 / 0 |                     0 / 0 |
| glide  | base    |             61 |                   0 / 0 |              not measured |            60 / 2,586 / 230 |                           not measured |                     0 / 0 |
| glide  | WP-2.13 |             61 |                   0 / 0 |                     0 / 0 |            60 / 2,706 / 229 |                                  0 / 0 |                     0 / 0 |

What the runs say:

- **No crack without skirts.** The base's cracks were hidden by its skirts; the shared grid has none, and the crack check finds no hole on any frame of the four paths. The control still fails as it should: leaving out the leaf nearest the eye opens 111,835 crack pixels on the walk, 25,677 on the gorge and 74,829 on the glide (none on the summit, whose nearest leaf lies below the view, as in the base). The first run of the glide found holes of 2 to 7 pixels on 17 of its 61 frames, on the seam of faces 0 and 5: the render detail of levels 7 to 9 lifted a vertex on a face's edge by up to 0.15 m differently from each face, which the base's skirts had hidden; with the relief on a face's edge taken along it and the vertex's direction from one face (WP-2.13d), the seam's vertices agree to the bit and the holes are gone.
- **No T-junction.** On every frame every drawn leaf's edges and corners keep the cut's rules (`cutJunctionErrors`): levels within one, the shared edges' morphs equal, the fine side flat on its parent's surface where it meets a coarser leaf.
- **The selection moves nothing.** The pops of the selection, this frame's leaves drawn with the previous frame's morphs against the previous frame's leaves as drawn, each with only the leaves the other frame drew too or drew the parent or a child of, are zero on every frame of the four paths (the walk's and the gorge's measured with the check's earlier form, which counted the pixels both pictures drew, also zero; the summit's and the glide's again with the final form, since the earlier one counted the ground a leaf coming into view hid: 27 and 60 frames of up to 230 and 249 pixels). The pops with the morph's step, P-017's first measure, are about as before but for the summit's largest frame (1,038 pixels against 542): what changes from frame to frame is the morph's own step, now a third of a second for a full step, at a one-second step of the path.
- **No coplanar pixel.** The walk's base had 12 frames of up to 2 coplanar pixels where the shell met the ground; the shared grid has none on any path.
- **One draw for the terrain, one for the shell.** The scene's draws fall from 61 to 29 at the walk's median and from 80 to 29 on the gorge, since the terrain's tiles and shells were 30 to 50 draws of their own. Triangles change little (0.41 to 0.46 M on the walk, 0.57 to 0.54 M on the gorge): the cut draws more tiles (37 against 27 at most on the walk) where the balance between neighbors forces splits.
- **The cut keeps more nodes.** It holds the whole globe from frame to frame, a level coarser behind the camera, so it visits and keeps slots for 170 to 280 nodes where the base kept 68 to 107 meshes, and the terrain's main-thread section rises from 1.5 to 1.7 ms to 3.0 to 3.9 ms on the walk, the gorge and the summit in this container (the glide's stays at about 3 ms): the cut's update alone took 1.1 ms for 258 nodes, the rest is building the slots of tiles behind the camera. D-145 and D-146 hold the options.

### CDLOD terrain on the G14 (browser, 2026-12-02)

Niklas's runs of WP-2.13 in Chromium, full screen on the laptop's display (2880 × 1800 at a pixel ratio of 1.5), seed 1983, fair weather at 11:00. Every run reports the AMD integrated adapter (`amd rdna-3`), and the low-power preference names the same one, so the browser offered only that GPU; the NVIDIA adapter was not used. GPU times are the render passes' timestamps.

| Path   | Run                        | GPU p50 / mean (ms) | Frame rate | Frames over 33 ms | Draws p50 | Main thread mean (ms) | Terrain section mean (ms) |
| ------ | -------------------------- | ------------------: | ---------: | ----------------: | --------: | --------------------: | ------------------------: |
| walk   | mesh per tile (`cdlod=0`)  |         23.3 / 26.8 |       32.8 |             1,191 |        66 |                  3.68 |                      0.70 |
| walk   | CDLOD                      |         22.3 / 26.0 |       33.5 |             1,094 |        27 |                  3.16 |                      1.34 |
| walk   | CDLOD, `prepass=1&holes=0` |         24.3 / 24.8 |       34.9 |             1,136 |        28 |                  3.30 |                      1.31 |
| summit | mesh per tile (`cdlod=0`)  |         21.0 / 46.2 |       19.7 |               440 |        72 |                  6.92 |                      3.42 |
| summit | CDLOD                      |         46.3 / 49.4 |       18.5 |               873 |        12 |                  3.48 |                      1.76 |
| summit | CDLOD, `prepass=1&holes=0` |         22.6 / 26.3 |       32.7 |               623 |        13 |                  3.38 |                      1.73 |

The summit's GPU time by tenths of the path (medians in ms; the climb, then the full turn from the seventh tenth on):

| Run                        |    1 |    2 |    3 |    4 |     5 |     6 |     7 |     8 |     9 |   10 |
| -------------------------- | ---: | ---: | ---: | ---: | ----: | ----: | ----: | ----: | ----: | ---: |
| mesh per tile (`cdlod=0`)  | 21.4 | 20.1 | 19.5 | 20.2 | 128.6 | 114.0 | 103.3 | 162.8 | 113.9 | 63.5 |
| CDLOD                      | 50.1 | 50.5 | 46.2 | 43.6 |  38.0 |  37.9 |  43.5 |  72.6 |  70.1 | 52.5 |
| CDLOD, `prepass=1&holes=0` | 22.9 | 25.4 | 25.3 | 20.9 |  21.3 |  20.5 |  21.3 |  53.7 |  47.0 | 21.2 |

Reading. On the walk the three runs cost the GPU the same within 2 ms, and the CDLOD terrain draws 27 calls instead of 66 with less main-thread time in all. On the summit the CDLOD terrain removes the mesh path's spikes of 100 to 160 ms in the second half (and halves the terrain's main-thread time), but costs twice the GPU time on the climb. With the pre-pass and without the tunnel mouths' discard the summit's whole path runs at the mesh path's best, about 21 ms. One draw now carries the discard for every terrain pixel, which turns off the early depth test for the whole terrain (D-099). The tiles with a tunnel mouth in their own draw is WP-2.14's first measure; a run on the NVIDIA adapter is still owed.

### Levels 11 and 12 and the GPU detail kernel (WP-2.14, lavapipe, 2026-12-02)

Headless runs of the four paths at the package's base (`183838e`) and with WP-2.14a to c (`679d2ff`), at WP-2.13's settings: `STEP=1`, 640 × 352 with four samples, every frame checked (`CHECKS=1`, `CHECK_CONTROL=1`, `GROUND=0`), fair weather at 11:00, generator 8, on lavapipe in a cloud container. The GPU wait is lavapipe's, in milliseconds per frame, and says only which way a change goes; the terrain's main-thread section likewise.

| Path   | Run     | Draws p50 / max | Triangles p50 / max | Leaves drawn max | Deepest | Nodes visited max | Slots max | Terrain section mean (ms) | GPU wait p50 (ms) | Frames waiting for data |
| ------ | ------- | --------------: | ------------------: | ---------------: | ------: | ----------------: | --------: | ------------------------: | ----------------: | ----------------------: |
| walk   | base    |         32 / 33 |       0.48 / 0.50 M |               37 |       9 |               266 |       266 |                      3.57 |               947 |                       0 |
| walk   | WP-2.14 |         32 / 33 |       0.61 / 0.71 M |               53 |      12 |               390 |       398 |                      6.04 |             1,219 |                       0 |
| summit | base    |         12 / 12 |       0.38 / 0.53 M |               65 |       9 |               278 |       278 |                      5.06 |               767 |                       0 |
| summit | WP-2.14 |         12 / 12 |       0.49 / 0.72 M |               88 |      12 |               402 |       434 |                      6.28 |               891 |                       0 |
| gorge  | base    |         29 / 45 |       0.54 / 0.58 M |               35 |       9 |               218 |       218 |                      3.66 |             1,279 |                       0 |
| gorge  | WP-2.14 |         29 / 44 |       0.69 / 0.75 M |               55 |      12 |               398 |       413 |                      6.98 |             1,844 |                       4 |
| glide  | base    |         17 / 17 |       0.28 / 0.33 M |               34 |       9 |               170 |       171 |                      3.21 |               811 |                       2 |
| glide  | WP-2.14 |         17 / 17 |       0.31 / 0.46 M |               50 |      12 |               306 |       332 |                      6.29 |             1,126 |                      10 |

| Path   | Run     | Checked frames | Cracks: frames / max px | T-junctions: frames / max | Pops: frames / max px / p95 | Pops of the selection: frames / max px | Coplanar: frames / max px |
| ------ | ------- | -------------: | ----------------------: | ------------------------: | --------------------------: | -------------------------------------: | ------------------------: |
| walk   | base    |             93 |                   0 / 0 |                     0 / 0 |                  11 / 3 / 1 |                                  0 / 0 |                     0 / 0 |
| walk   | WP-2.14 |             93 |                   0 / 0 |                     0 / 0 |               14 / 180 / 23 |                                5 / 180 |                     0 / 0 |
| summit | base    |             61 |                   0 / 0 |                     0 / 0 |            29 / 1,038 / 124 |                                  0 / 0 |                     0 / 0 |
| summit | WP-2.14 |             61 |                   0 / 0 |                     0 / 0 |            30 / 2,269 / 621 |                                2 / 175 |                     0 / 0 |
| gorge  | base    |             61 |                   0 / 0 |                     0 / 0 |                   0 / 0 / 0 |                                  0 / 0 |                     0 / 0 |
| gorge  | WP-2.14 |             61 |                   0 / 0 |                     0 / 0 |                 3 / 231 / 0 |                                 1 / 10 |                     0 / 0 |
| glide  | base    |             61 |                   0 / 0 |                     0 / 0 |            60 / 2,702 / 227 |                                  0 / 0 |                     0 / 0 |
| glide  | WP-2.14 |             61 |                   0 / 0 |                     0 / 0 |         60 / 22,846 / 1,902 |                                 1 / 85 |                     0 / 0 |

Runs of the walk that take the package apart (`tools/out/wp214-exp/`):

| Walk run                                    | Slots built on the GPU / CPU | Terrain section mean / p95 (ms) | Pops of the selection: frames / max px |
| ------------------------------------------- | ---------------------------: | ------------------------------: | -------------------------------------: |
| WP-2.14 (levels to 12, the detail kernel)   |                       32 / 0 |                    6.04 / 13.69 |                                5 / 180 |
| `DETAIL=0` (levels to 12, built on the CPU) |                       0 / 31 |                   18.22 / 52.93 |                                3 / 120 |
| `MAX_LEVEL=9` (the detail kernel to 9)      |                        0 / 0 |                    3.57 / 10.08 |                                  0 / 0 |
| `OFF=surface,shine` (no land shading)       |                       32 / 0 |                    6.56 / 13.61 |                                  0 / 0 |
| `OFF=singleSided` (double-sided)            |                       32 / 0 |                    6.46 / 14.29 |                                6 / 218 |

The summit without and with the pre-pass (`TRY=prepass`): GPU wait p50 767 and 848 ms at the base, 734 and 788 ms with WP-2.14a alone (`bc6b3b0`; no leaf of the summit holds a tunnel mouth, so the whole terrain draws without the discard), 891 and 1,039 ms with the package.

What the runs say:

- **No crack and no T-junction** on any frame of any path, with three more levels and the detail kernel; the controls fail as they should.
- **The selection moves no geometry, but the land's shading pops at the new levels.** With the land shading off (`OFF=surface,shine`) the walk's pops of the selection are zero, and with the deepest level at 9 they are zero with the kernel too; at levels 10 to 12 the walk, the summit, the gorge and the glide show 1 to 6 frames of 10 to 218 pixels changed by 25 to 29 of 255, thin lines of faces seen edge-on, the same on the CPU's path (`DETAIL=0`). A child at morph 0 draws its parent's triangles exactly but evaluates the surface's fields (its albedo, slope, height, landform) from its own vertices at the parent face's centroid (`FaceSampler`), which match the parent's only roughly; at the finer levels a dithered snow, rock or field edge flips on a few faces. D-178 asks what to do; WP-2.14 does not meet D-147's zero for these pops.
- **The pops with the morph's step grow** where the camera is high over the finest levels (the glide's largest frame 22,846 pixels against 2,702): at a one-second step a full morph of the 3 to 12 m facets changes many small faces at once. Measured, not gated (D-147).
- **The detail kernel takes the finest tiles off the CPU.** Along the walk the kernel wrote 32 slots and the CPU none; built on the CPU instead, the terrain's main-thread section is three times as long (18.2 against 6.0 ms, p95 53 against 14). The 24 level-6 tiles of the sample pool held 9 to 11 at most.
- **Three more levels cost about 30% more triangles and nodes.** 0.61 M triangles at the walk's median against 0.48 M; the cut keeps 330 to 434 slots of the pool's 496 (D-177); the terrain section rises from 3.2 to 5.1 ms to 6.0 to 7.0 ms in this container, most of it the cut's update over a third more nodes. Lavapipe's GPU wait rises 16 to 44%, a software rasterizer's cost per triangle; the G14 decides whether the frame budget holds.
- **The tunnel mouths' draw.** No leaf on the four paths holds a mouth, so the terrain draws without the discard everywhere on them; on the summit WP-2.14a alone lowered lavapipe's GPU wait by 4% without the pre-pass and 7% with it. Lavapipe cannot show what the early depth test saves a GPU; the G14's summit, 46.3 ms of GPU time with the discard against 22.6 ms with `?prepass=1&holes=0` at WP-2.13, is the measure.

### Levels 11 and 12 on the G14 (browser, 2026-12-02)

Niklas's runs of WP-2.14 in Chromium on the G14's NVIDIA adapter (`nvidia blackwell`, the first browser runs on it), full screen on an external display at 5121 × 2160 and a pixel ratio of 1.5, seed 1983, fair weather at 11:00, the app's defaults. Two runs on the same day wrote the same file name, so only the later one of each path survived (fixed: the file names now carry `QUERY` and a run number).

| Path   | GPU p50 / p95 (ms) | Frame rate | Frames over 33 ms | Draws p50 | Triangles p50 | Main thread mean (ms) | Terrain section mean (ms) | Slots max | Deepest |
| ------ | -----------------: | ---------: | ----------------: | --------: | ------------: | --------------------: | ------------------------: | --------: | ------: |
| walk   |         7.6 / 11.4 |       60.0 |                 0 |        33 |        1.44 M |                  3.68 |                      1.58 |       496 |      12 |
| summit |         6.9 / 18.6 |       58.8 |                28 |        13 |        1.76 M |                  4.49 |                      2.84 |       512 |      12 |

Reading. The frame holds 60 fps at a larger frame than any earlier run. The adapter differs from WP-2.13's runs (the integrated AMD), so the GPU times are not a before and after; the summit's 46 ms of WP-2.13 cannot be split here into the mouth draw's share and the adapter's. No leaf held a tunnel mouth on either path. The summit filled the slot pool (512 of 512, of which 496 usable before the least recently used are freed), which meets D-177's condition: the 11-float vertex goes into WP-2.40. All slots were written by the detail kernel (`cpuBuilt` 0).

### Walls and gates (WP-2.39, lavapipe, 2026-12-02)

The walk at the package's base (`7fcdeef`, in a separate worktree) and with WP-2.39a and b, at WP-2.14's settings without the image checks: `STEP=1`, 640 × 352, `GROUND=0`, fair weather at 11:00, seed 1983, generator 8, on lavapipe in a cloud container while other headless renders ran beside it, so the times say nothing but which way a change goes. The walk starts 196 km from the nearest walled settlement, so no wall is planned or drawn on it.

| Run     | Frames | Draws p50 / max | Triangles p50 / max | Leaves drawn max | Cities section mean / p95 (ms) | Main-thread CPU p50 (ms) | GPU wait p50 (ms) | Frames waiting for data |
| ------- | -----: | --------------: | ------------------: | ---------------: | -----------------------------: | -----------------------: | ----------------: | ----------------------: |
| base    |     93 |         32 / 33 |       0.61 / 0.67 M |               51 |                    0.51 / 0.57 |                     35.1 |             2,193 |                       0 |
| WP-2.39 |     93 |         32 / 33 |       0.61 / 0.71 M |               53 |                    0.42 / 0.57 |                     30.6 |             2,149 |                       0 |

The medians are the same; the maxima differ by the terrain's streaming under a loaded machine (two leaves, 0.04 M triangles at the worst frame), not by the walls. Where walls are drawn, the headless renders' counts (`PERF=2`, seed 1983, the city layer alone) give their cost: no draw call is added (walls go into their chunk's mesh and the settlement's prisms), and the city layer's triangles rise from 0.052 to 0.059 M in the 1 km city view, 0.012 to 0.019 M in the 300 m town view, 0.058 to 0.075 M from the city's road and 0.015 to 0.024 M from the walled town's road, well inside the style guide's 0.3 M for buildings. What only the G14 can show: the frame time of a walk past a walled town at full screen (the walk path does not pass one; a path through a gate would), and whether the walls' few large faces cost anything on a GPU at all.

### Ridges and the 11-word vertex (WP-2.40, lavapipe, 2026-12-02)

The summit and the walk at the package's base (`bc3b6d3`, in a separate worktree, generator 8) and with WP-2.40a and b (generator 9), on the paths as laid out for generator 8 so both runs fly the same poses, at WP-2.14's settings: `STEP=1`, 640 × 352, every frame checked (`CHECKS=1`, `CHECK_CONTROL=1`, `GROUND=0`), fair weather at 11:00, seed 1983, on lavapipe in a cloud container while renders ran beside both runs (and the full check beside the second), so the times say only which way a change goes, if that.

| Path   | Run    | Draws p50 / max | Triangles p50 / max | Leaves drawn max | Deepest | Nodes visited max | Slots max | Terrain section mean (ms) | GPU wait p50 (ms) | Frames waiting for data |
| ------ | ------ | --------------: | ------------------: | ---------------: | ------: | ----------------: | --------: | ------------------------: | ----------------: | ----------------------: |
| summit | before |         12 / 12 |       0.49 / 0.72 M |               88 |      12 |               402 |       432 |                      7.00 |             1,046 |                       0 |
| summit | after  |         12 / 12 |       0.50 / 0.75 M |               91 |      12 |               390 |       394 |                      9.60 |             1,173 |                       0 |
| walk   | before |         32 / 33 |       0.59 / 0.68 M |               52 |      12 |               370 |       395 |                      8.71 |             1,995 |                       0 |
| walk   | after  |         32 / 33 |       0.59 / 0.66 M |               51 |      12 |               370 |       393 |                     10.29 |             2,164 |                       0 |

| Path   | Run    | Checked frames | Cracks: frames / max px | T-junctions: frames / max | Pops: frames / max px / p95 | Pops of the selection: frames / max px | Coplanar: frames / max px |
| ------ | ------ | -------------: | ----------------------: | ------------------------: | --------------------------: | -------------------------------------: | ------------------------: |
| summit | before |             61 |                   0 / 0 |                     0 / 0 |            30 / 2,269 / 621 |                                2 / 143 |                     0 / 0 |
| summit | after  |             61 |                   0 / 0 |                     0 / 0 |          10 / 2,428 / 1,128 |                                  0 / 0 |                     0 / 0 |
| walk   | before |             93 |                   0 / 0 |                     0 / 0 |                7 / 200 / 15 |                                3 / 199 |                     0 / 0 |
| walk   | after  |             93 |                   0 / 0 |                     0 / 0 |                 8 / 183 / 5 |                                2 / 183 |                     0 / 0 |

What the runs say:

- **The packed vertex keeps the cut whole.** No crack, T-junction or coplanar pixel on either path; the controls fail as they should (80,000 and 140,000 crack pixels with the nearest leaf hidden). A render of the summit path's opening frame with the 16-float slot and with the 11-word one differs in 38 of 691,200 pixels by more than 8 of 255, so the half floats change nothing visible.
- **The pool has room.** A slot is 185,900 bytes instead of 270,400, and the pool holds 744 slots (728 usable before the least recently used are freed) in 138.3 MB, where it held 512 (496) in 138.4 MB. In this window the cut keeps at most 394 to 432 slots, as before; on the G14 at 5121 × 2160 the summit filled all 512, which the larger pool should now hold with room to spare. Not yet run on the G14.
- **The summit draws as much as before.** The rounder range costs the same leaves and triangles (88 against 91 leaves, 0.49 against 0.50 M triangles at the median); the morph's pops fell from 30 frames to 10 (their largest frame is the turn at the top, as before), and the selection's from 2 frames to none. The times rose in the second run under a heavier load in the container and say nothing here.

### Crests by the range's age (WP-2.40c, lavapipe, 2026-12-02)

The summit and the walk with WP-2.40a and b (generator 9, at `87f8966` in a separate worktree) and with WP-2.40c (generator 10: crests and alpine relief by the range's age, the bake read by Catmull-Rom below level 6), both on the paths as laid out for generator 10 so both runs fly the same poses, at WP-2.14's settings: `STEP=1`, 640 × 352, every frame checked (`CHECKS=1`, `CHECK_CONTROL=1`, `GROUND=0`), fair weather at 11:00, seed 1983, on lavapipe in a cloud container with nothing else running. The summit path now climbs to 10,823 m on the level-6 tiles (10,426 m before), so the summit is the young range's taller top.

| Path   | Run    | Draws p50 / max | Triangles p50 / max | Leaves drawn max | Deepest | Nodes visited max | Slots max | Terrain section mean (ms) | GPU wait p50 (ms) | Frames waiting for data |
| ------ | ------ | --------------: | ------------------: | ---------------: | ------: | ----------------: | --------: | ------------------------: | ----------------: | ----------------------: |
| summit | before |         12 / 12 |       0.51 / 0.64 M |               78 |      12 |               378 |       386 |                      5.78 |               821 |                       0 |
| summit | after  |         12 / 12 |       0.48 / 0.63 M |               77 |      12 |               378 |       390 |                      6.78 |               666 |                       0 |
| walk   | before |         32 / 33 |       0.64 / 0.71 M |               56 |      12 |               390 |       398 |                      5.65 |             1,249 |                       0 |
| walk   | after  |         32 / 33 |       0.64 / 0.72 M |               57 |      12 |               390 |       397 |                      5.75 |             1,062 |                       0 |

| Path   | Run    | Checked frames | Cracks: frames / max px | T-junctions: frames / max | Pops: frames / max px / p95 | Pops of the selection: frames / max px | Coplanar: frames / max px |
| ------ | ------ | -------------: | ----------------------: | ------------------------: | --------------------------: | -------------------------------------: | ------------------------: |
| summit | before |             61 |                   0 / 0 |                     0 / 0 |            18 / 1,643 / 448 |                                  0 / 0 |                     0 / 0 |
| summit | after  |             61 |                   0 / 0 |                     0 / 0 |            24 / 2,702 / 320 |                                  0 / 0 |                     0 / 0 |
| walk   | before |             93 |                   0 / 0 |                     0 / 0 |               18 / 208 / 21 |                                5 / 208 |                     0 / 0 |
| walk   | after  |             93 |                   0 / 0 |                     0 / 0 |               13 / 174 / 19 |                                4 / 174 |                     0 / 0 |

What the runs say:

- **The cut stays whole.** No crack, T-junction or coplanar pixel on either path, of up to 80,000 pixels a frame on the summit and 140,000 on the walk that must show ground. (WP-2.40's appendix above gave those two counts as the controls' crack pixels; they are the checks' base.) The first frame's control with the nearest leaf hidden finds 95,000 crack pixels on the walk but none on the summit, before and after alike: the leaf it picks is the nearest by its center at sea level, 10 km below the summit's eye, and most likely lies outside the view there.
- **Catmull-Rom costs nothing that shows.** The detail kernel reads sixteen samples of the bake instead of four for each vertex of levels 7 and up; the terrain section and the GPU wait are within the runs' noise (5.8 against 5.7 ms on the walk), and the leaves, slots and triangles are the same.
- **The taller summit draws as much as before.** The young range stands about 400 m higher and its crests are sharper, yet the summit draws 77 leaves against 78 and the same triangles. The morph's pops on the summit are a few more (24 frames against 18, their largest frame the turn at the top as before); the selection's pops stay none on the summit and a few frames of under 210 pixels on the walk.
- **A loaded machine shows pops of its own.** A first run of the after case beside the full test suite drew one selection pop of 7,227 pixels on the walk (a strip along the road at 38 s) where tiles arrived a frame later than here; with nothing beside it the largest is 174 pixels. Runs on lavapipe should be compared unloaded.

### Hill country (WP-2.41, lavapipe, 2026-12-03)

The summit and the walk with WP-2.40c (generator 10, at `bfb2779` in a separate worktree) and with WP-2.41 (generator 11: the lowlands' hill country in the tile kernel), both on the paths as laid out again for generator 11 so both runs fly the same poses, at WP-2.14's settings: `STEP=1`, 640 × 352, every frame checked (`CHECKS=1`, `CHECK_CONTROL=1`, `GROUND=0`), fair weather at 11:00, seed 1983, on lavapipe in a cloud container with nothing else running. Laid out again, the walk leaves village 2682 on a heading of 293° and reaches the forest's edge 500 m out (180° and 250 m before), so it runs 138 s instead of 93 s; the summit path is unchanged.

| Path   | Run    | Draws p50 / max | Triangles p50 / max | Leaves drawn max | Deepest | Nodes visited max | Slots max | Terrain section mean (ms) | GPU wait p50 (ms) | Frames waiting for data |
| ------ | ------ | --------------: | ------------------: | ---------------: | ------: | ----------------: | --------: | ------------------------: | ----------------: | ----------------------: |
| summit | before |         12 / 12 |       0.48 / 0.67 M |               82 |      12 |               378 |       390 |                      5.70 |               492 |                       0 |
| summit | after  |         12 / 12 |       0.48 / 0.64 M |               78 |      12 |               378 |       390 |                      5.02 |               645 |                       0 |
| walk   | before |         39 / 48 |       0.73 / 0.80 M |               56 |      12 |               382 |       390 |                      4.80 |               925 |                       0 |
| walk   | after  |         41 / 48 |       0.72 / 0.78 M |               56 |      12 |               378 |       390 |                      4.14 |               952 |                       0 |

| Path   | Run    | Checked frames | Cracks: frames / max px | T-junctions: frames / max | Pops: frames / max px / p95 | Pops of the selection: frames / max px | Coplanar: frames / max px |
| ------ | ------ | -------------: | ----------------------: | ------------------------: | --------------------------: | -------------------------------------: | ------------------------: |
| summit | before |             61 |                   0 / 0 |                     0 / 0 |            26 / 2,702 / 347 |                                2 / 346 |                     0 / 0 |
| summit | after  |             61 |                   0 / 0 |                     0 / 0 |            26 / 2,702 / 335 |                                2 / 334 |                     0 / 0 |
| walk   | before |            139 |                   0 / 0 |                     0 / 0 |               16 / 196 / 10 |                                4 / 196 |                     0 / 0 |
| walk   | after  |            139 |                   0 / 0 |                     0 / 0 |               17 / 219 / 28 |                                4 / 219 |                     0 / 0 |

What the runs say:

- **The cut stays whole.** No crack, T-junction or coplanar pixel on either path. The controls hold: 57,368 crack pixels on the walk with the nearest leaf hidden, before and after, and the tiles coplanar with themselves.
- **The hills cost the renderer nothing.** The same leaves, nodes and slots; the terrain section and the GPU wait are within the runs' noise. The cost is in the tile kernel: 49.9 against 55.2 ms a level-6 tile in one run and 65.8 against 79.7 ms in another (16 tiles in a batch, the median of three rounds, `tools/lowlands.preview.ts`), 11 to 21% on lavapipe, paid once per tile as it is synthesized.
- **The walk's pops grow a little.** Its morph pops reach 219 pixels against 196 (p95 28 against 10) as the walk's ground now rolls; the summit's are the same.

### Hill country that reads (WP-2.41c, lavapipe, 2026-12-03)

The summit and the walk with WP-2.41's hill country (generator 11, today's code with `TILE_TUNING=generator11`, which restores its tiles bit for bit) and with WP-2.41c's (generator 12: taller, shorter and steeper swells, a third octave, steep-sided knolls), both on the paths as laid out again for generator 12 so both runs fly the same poses, at WP-2.14's settings: `STEP=1`, 640 × 352, every frame checked (`CHECKS=1`, `CHECK_CONTROL=1`, `GROUND=0`), fair weather at 11:00, seed 1983, on lavapipe in a cloud container with nothing else running. Laid out again, the walk leaves its village on a heading of 180° and reaches the forest's edge 250 m out (293° and 500 m with generator 11's ground), so it runs 93 s; the summit path is unchanged.

| Path   | Run    | Draws p50 / max | Triangles p50 / max | Leaves drawn max | Deepest | Nodes visited max | Slots max | Terrain section mean (ms) | GPU wait p50 (ms) | Frames waiting for data |
| ------ | ------ | --------------: | ------------------: | ---------------: | ------: | ----------------: | --------: | ------------------------: | ----------------: | ----------------------: |
| summit | before |         12 / 12 |       0.48 / 0.64 M |               78 |      12 |               378 |       390 |                      4.38 |               558 |                       0 |
| summit | after  |         12 / 12 |       0.48 / 0.67 M |               82 |      12 |               378 |       390 |                      5.03 |               541 |                       0 |
| walk   | before |         33 / 37 |       0.64 / 0.70 M |               57 |      12 |               390 |       406 |                      4.23 |               825 |                       0 |
| walk   | after  |         32 / 33 |       0.65 / 0.72 M |               57 |      12 |               390 |       398 |                      4.54 |               853 |                       0 |

| Path   | Run    | Checked frames | Cracks: frames / max px | T-junctions: frames / max | Pops: frames / max px / p95 | Pops of the selection: frames / max px | Coplanar: frames / max px |
| ------ | ------ | -------------: | ----------------------: | ------------------------: | --------------------------: | -------------------------------------: | ------------------------: |
| summit | before |             61 |                   0 / 0 |                     0 / 0 |            25 / 2,702 / 829 |                                3 / 366 |                     0 / 0 |
| summit | after  |             61 |                   0 / 0 |                     0 / 0 |            25 / 2,702 / 981 |                                3 / 438 |                     0 / 0 |
| walk   | before |             93 |                   0 / 0 |                     0 / 0 |               15 / 187 / 20 |                                5 / 187 |                     0 / 0 |
| walk   | after  |             93 |                   1 / 1 |                     0 / 0 |               16 / 159 / 20 |                                5 / 159 |                     0 / 0 |

What the runs say:

- **One crack pixel on the walk.** At 46 s the walk's check finds a single pixel no tile covers, of 139,080 that must show ground (`bench-walk-2026-12-03-wp241c-cracks.png`): at (528, 200), just under the silhouette of a near swell where it hides lit ground beyond, about 414 m out. A second run with `CRACK_DEBUG=1` finds the same pixel on the same frame and nothing else; the ground beside it lies inside one level-11 leaf (3/11/1257/288, morphed fully, one edge at 0.028 toward finer neighbors), 126 m and 129 m from its nearest neighbors, so it is no seam between leaves that the debug can name, and the T-junction check finds none. It may be the ray test and the rasterizer disagreeing on one grazing pixel, as the first image checks' summit holes of 2 pixels (2026-11-28) may have been, or a hole in the mesh where a steep flank meets the crest; not established. Generator 11's ground on the same poses shows none. The target was zero, so this is a miss to look at before the hill country is signed off (render the frame at four times the size; list the leaves along the pixel's own ray rather than beside it).
- **The controls hold.** The tiles against themselves come out coplanar everywhere (225,280 and 159,481 pixels); hiding the nearest leaf opens 95,215 crack pixels on the walk (95,415 before) and none on the summit, whose nearest leaf lies below the view, as in the appendices above.
- **The steeper hills cost the renderer nothing that shows.** The same depth, nodes and slots within a few; four more leaves at most on the summit and eight fewer slots on the walk; the terrain section and the GPU wait within the runs' noise. The kernel's cost is paid once per tile as it is synthesized: about 18% over generator 10's per level-6 tile on lavapipe (60.8 against 51.4 ms, `tools/lowlands.preview.ts`).
- **The pops stay as they were.** The summit's largest morph pop is the same turn at the top (2,702 pixels), its p95 a little higher (981 against 829) and its selection's largest 438 against 366 pixels; the walk's are a little smaller (159 against 187).

### Smooth shading on soft ground (WP-2.42, lavapipe, 2026-12-03)

The summit and the walk before WP-2.42 (commit `2d200c6`, generator 12, every face faceted) and after it (smooth normals in the slot, cragginess in the fragment shader), one after the other with nothing else running, at WP-2.41c's settings: `STEP=1`, 640 × 352, every frame checked (`CHECKS=1`, `CHECK_CONTROL=1`, `GROUND=0`), fair weather at 11:00, seed 1983, on lavapipe in a cloud container (`tools/out/wp242/bench/`).

| Path   | Run    | Draws p50 / max | Triangles p50 / max | Leaves drawn max | Deepest | Nodes visited max | Slots max | Terrain section mean (ms) | GPU wait p50 (ms) | Frame p50 / p95 (ms) | Frames waiting for data |
| ------ | ------ | --------------: | ------------------: | ---------------: | ------: | ----------------: | --------: | ------------------------: | ----------------: | -------------------: | ----------------------: |
| summit | before |         12 / 12 |       0.48 / 0.64 M |               78 |      12 |               378 |       390 |                      4.33 |               544 |            551 / 669 |                       0 |
| summit | after  |         12 / 12 |       0.48 / 0.64 M |               78 |      12 |               378 |       390 |                      5.04 |               472 |            490 / 550 |                       0 |
| walk   | before |         32 / 33 |       0.65 / 0.71 M |               57 |      12 |               390 |       398 |                      4.27 |               851 |            872 / 994 |                       0 |
| walk   | after  |         32 / 33 |       0.65 / 0.72 M |               57 |      12 |               390 |       398 |                      4.21 |               783 |            806 / 986 |                       0 |

| Path   | Run    | Checked frames | Cracks: frames / max px | T-junctions: frames / max | Pops: frames / max px / p95 | Pops of the selection: frames / max px | Coplanar: frames / max px |
| ------ | ------ | -------------: | ----------------------: | ------------------------: | --------------------------: | -------------------------------------: | ------------------------: |
| summit | before |             61 |                   0 / 0 |                     0 / 0 |            25 / 2,702 / 595 |                                2 / 334 |                     0 / 0 |
| summit | after  |             61 |                   0 / 0 |                     0 / 0 |            26 / 2,702 / 362 |                                2 / 361 |                     0 / 0 |
| walk   | before |             93 |                   1 / 1 |                     0 / 0 |               15 / 147 / 20 |                                5 / 147 |                     0 / 0 |
| walk   | after  |             93 |                   1 / 1 |                     0 / 0 |               15 / 163 / 16 |                                5 / 163 |                     0 / 0 |

What the runs say:

- **The frame budget holds.** The same draws, triangles, leaves, depth, nodes and slots; the GPU wait came out 9 to 13% lower after on both paths, which on lavapipe is within two runs' spread rather than a saving (the soft faces' smooth normal costs a few instructions more per pixel, not fewer). The terrain section's CPU time is the same on the walk and 0.7 ms higher on the summit, within its noise. The GPU memory rises by 6 MiB (71 against 65 MiB on the summit), the landform masks' texture (six faces of 512 × 512 RGBA). The detail kernel evaluates eight more surface points per vertex for the two normals; the paths generate no tiles while they fly, so its cost shows only in the warm-up.
- **The crack pixel is the same pixel, before and after, and no hole.** The walk's one crack pixel at 46 s is WP-2.41c's (528, 200). Rendered at four times the size (`CHECK_SCALE=4 CHECK_FROM=46 CHECK_TO=46`, 2,560 × 1,408) the frame has none of 2.2 million pixels that must show ground, where a gap a quarter of a pixel wide would show as a line of them; the pixel's own ray, traced through the drawn leaves on the CPU (`CRACK_DEBUG=1`, now in `imageChecks.ts`), runs 0.8 m over leaf 3/11/1257/288's surface, enters it at 372 m at about half a degree, the near swell's crest, and stays under it to the next leaf. The rasterizer and the ray disagree on one sample of a triangle met edge on (D-229).
- **The controls hold.** The tiles against themselves come out coplanar everywhere (225,280 and 159,481 pixels); hiding the nearest leaf opens 95,215 crack pixels on the walk and none on the summit, before and after alike.
- **The pops stay as they were.** The morph pops are the geometry's and do not change; their pixel counts move a little with the shading (the summit's p95 362 against 595, the walk's largest 163 against 147), since a soft face's light changes less across a morph than a facet's.

### Soft canopy and soft snow (WP-2.42b, lavapipe, 2026-12-03)

The summit and the walk before WP-2.42b (commit `d0d5c71`, WP-2.42 as handed over) and after it (the canopy shell shaded by the ground's cragginess, soft snow and ice with drifts, hollows and a ragged edge, the parent normal of edited baked tiles with the edits), one after the other with nothing else running, at WP-2.42's settings: `STEP=1`, 640 × 352, every frame checked (`CHECKS=1`, `CHECK_CONTROL=1`, `GROUND=0`), fair weather at 11:00, seed 1983, on lavapipe in a cloud container (`tools/out/wp242b/bench/`). Then the canopy shell's own checks of WP-2.11a: the gorge at the default canopy range, every second checked, and the walk with the shell's range at 600 m and its fade at 300 m (`CANOPY_RANGE=600 CANOPY_FADE=300`), every second frame checked (`CHECK_EVERY=2`).

| Path              | Run    | Draws p50 / max | Triangles p50 / max | Leaves drawn max | Deepest | Nodes visited max | Slots max | Terrain section mean (ms) | GPU wait p50 (ms) | Frame p50 / p95 (ms) | Frames waiting for data |
| ----------------- | ------ | --------------: | ------------------: | ---------------: | ------: | ----------------: | --------: | ------------------------: | ----------------: | -------------------: | ----------------------: |
| summit            | before |         12 / 12 |       0.48 / 0.64 M |               78 |      12 |               378 |       390 |                      5.58 |               470 |            484 / 669 |                       0 |
| summit            | after  |         12 / 12 |       0.48 / 0.67 M |               82 |      12 |               378 |       390 |                      4.46 |               580 |            593 / 680 |                       0 |
| walk              | before |         32 / 33 |       0.66 / 0.71 M |               57 |      12 |               390 |       398 |                      4.42 |               840 |            866 / 974 |                       0 |
| walk              | after  |         32 / 33 |       0.65 / 0.72 M |               57 |      12 |               390 |       398 |                      4.02 |               874 |          895 / 1,077 |                       0 |
| gorge             | before |         30 / 44 |       0.68 / 0.74 M |               56 |      12 |               398 |       445 |                      5.33 |             1,111 |        1,135 / 1,355 |                       4 |
| gorge             | after  |         30 / 44 |       0.68 / 0.73 M |               55 |      12 |               398 |       447 |                      4.87 |             1,037 |        1,062 / 1,277 |                       4 |
| walk, shell 600 m | before |         31 / 33 |       0.61 / 0.67 M |               57 |      12 |               390 |       398 |                      3.93 |               704 |            723 / 864 |                       0 |
| walk, shell 600 m | after  |         32 / 33 |       0.61 / 0.67 M |               57 |      12 |               390 |       398 |                      4.04 |               794 |            815 / 951 |                       0 |

| Path              | Run    | Checked frames | Cracks: frames / max px | T-junctions: frames / max | Pops: frames / max px / p95 | Pops of the selection: frames / max px | Coplanar: frames / max px | Shell over ground, max px |
| ----------------- | ------ | -------------: | ----------------------: | ------------------------: | --------------------------: | -------------------------------------: | ------------------------: | ------------------------: |
| summit            | before |             61 |                   0 / 0 |                     0 / 0 |            25 / 2,702 / 444 |                                2 / 361 |                     0 / 0 |                         0 |
| summit            | after  |             61 |                   0 / 0 |                     0 / 0 |            25 / 2,702 / 365 |                                1 / 576 |                     0 / 0 |                         0 |
| walk              | before |             93 |                   1 / 1 |                     0 / 0 |               16 / 138 / 16 |                                5 / 138 |                     0 / 0 |                   161,147 |
| walk              | after  |             93 |                   1 / 1 |                     0 / 0 |               16 / 122 / 16 |                                5 / 122 |                     0 / 0 |                   161,147 |
| gorge             | before |             61 |                   0 / 0 |                     0 / 0 |                  7 / 13 / 6 |                                 2 / 13 |                     0 / 0 |                    47,846 |
| gorge             | after  |             61 |                   0 / 0 |                     0 / 0 |                  7 / 13 / 6 |                                 2 / 13 |                     0 / 0 |                    47,846 |
| walk, shell 600 m | before |             47 |                   1 / 1 |                     0 / 0 |                8 / 163 / 35 |                               10 / 163 |                     0 / 0 |                   104,597 |
| walk, shell 600 m | after  |             47 |                   1 / 1 |                     0 / 0 |                7 / 163 / 35 |                               10 / 163 |                     0 / 0 |                   104,597 |

What the runs say:

- **The checks hold.** No coplanar pixel on any path, with the shell over 47,846 to 161,147 pixels of ground: the soft shell still stands clear of the terrain where its fade band is in view (the gorge, and the walk at 600 m). The walk's one crack pixel is on the same frame at 46 s before and after (D-229); the controls fail as they must (225,280 and 159,481 pixels coplanar against themselves, 95,215 crack pixels on the walk with the nearest leaf hidden, before and after alike).
- **The selection is the same.** The summit's leaves drawn (82 against 78) and its pops of the selection differ because the selection on the summit varies from run to run on the same code: two runs of `d0d5c71` differ on 10 of 61 frames, as do WP-2.42's before and after on 8.
- **The GPU wait is not settled.** On the summit it came out 17 and 23% higher after in two checked runs each (468 and 470 against 547 and 580 ms), on the 600 m walk 13% higher, on the walk 4% higher and on the gorge 7% lower. Two runs of the summit each way without the checks (`tools/out/wp242b/bench/exp/`) gave 508 and 507 ms before against 534 and 490 after, within each other. The new work per pixel is the shell's smooth normal and its lumps' gradient, and on soft snow and ice within 8 km three octaves of the drifts' gradient and the ragged edge's and the hollows' noise; on lavapipe that may cost up to a fifth of the summit's GPU time, or nothing. A run on the G14 should settle it.

### The ground's cost on the G14 (browser, 2026-12-03)

Niklas's runs of the branch as of WP-2.42b (generator 12, about commit `f5f382e`) in Chromium, full screen on the external display at 5121 × 2160 device pixels (a pixel ratio of 1.5), seed 1983, fair weather at 11:00, the app's defaults, once on each of the laptop's GPUs (`tools/out/feedback/bench-<path>-2026-12-03-browser[-nvidia].json`, untracked). GPU times are the render passes' timestamps; "scene" is the pass that draws the world (`Scene → post scene`).

| Path   | Adapter                     | Frame rate | Interval p50 / p95 (ms) | GPU p50 / mean / p95 (ms) | Scene pass mean (ms) | Main thread mean (ms) | Triangles p50 | Slots max |
| ------ | --------------------------- | ---------: | ----------------------: | ------------------------: | -------------------: | --------------------: | ------------: | --------: |
| walk   | NVIDIA (`nvidia blackwell`) |       54.8 |             16.7 / 33.3 |        10.6 / 13.1 / 21.3 |                 11.9 |                  4.39 |        0.86 M |       728 |
| walk   | integrated (`amd rdna-3`)   |       14.0 |            66.6 / 133.2 |       52.4 / 64.3 / 109.5 |                 59.1 |                  4.48 |        0.86 M |       728 |
| summit | NVIDIA                      |       45.3 |             16.7 / 33.6 |        21.2 / 20.1 / 29.8 |                 18.8 |                  4.93 |        0.63 M |       470 |
| summit | integrated                  |        9.3 |           116.4 / 183.3 |      100.3 / 99.4 / 150.4 |                 94.2 |                  4.43 |        0.63 M |       470 |

Against WP-2.14's runs on the same NVIDIA GPU and the same screen (2026-12-02: walk 7.6 / 11.4 ms GPU at the median and 95th percentile, 60 fps, 1.44 M triangles; summit 6.9 / 18.6 ms, 58.8 fps, 1.76 M triangles), the GPU time at the median rose 1.4 times on the walk and 3 times on the summit, with fewer triangles: the cost is per pixel, not per vertex. The integrated GPU draws the same frames about 5 times slower than the NVIDIA GPU (scene pass 59 against 11.9 ms on the walk, 94 against 18.8 on the summit). WP-2.13's integrated runs (33.5 and 18.5 fps) were on the laptop's own display at 2880 × 1800, under half the pixels, so they are no baseline for these. The packages between WP-2.14 and these runs that add work per pixel are WP-2.40 to 2.41c (no shading of their own; the summit's path was laid out again for generators 10 to 12, so its view changed too), WP-2.42 (the smooth normal, per-pixel albedo on soft ground and the cragginess, each evaluated alongside the faceted path) and WP-2.42b (the shell's smooth normal and lumps, the drifts' three octaves, the ragged edge and the hollows). The main thread spends under 5 ms a frame on every run, and no tiles were generated during the measured frames: the frame is GPU-bound.

### Smooth everywhere (WP-2.42c, lavapipe, 2026-12-03)

The summit and the walk before WP-2.42c (commit `d66db31`, WP-2.42b as handed over) and after it (one smooth path for every face, covers per pixel with soft edges, the climate filtered at full precision, the canopy shell without bands), then the new switches one at a time, one run after another with nothing else running: `STEP=1`, 640 × 352, `GROUND=0`, fair weather at 11:00, seed 1983, on lavapipe in a cloud container (`tools/out/wp242c/bench/`). The switches (`OFF=` headless, `?benchOff=` in the browser, `BENCH_LAYERS` in `benchStats.ts`): `drifts` (the drifts' normal and hollows on snow and ice), `edges` (plain blurred steps without the ring, rag and tone), `canopyShading` (the shell's lumps and stand shade), `sparkle`, `volumetrics` and `levels` (the deepest level 10, as `MAX_LEVEL=10` headless) are new; `surface` (the land shading over the biome albedo), `shell` and `post` were there. The time to spare went to the summit, the GPU's worst path, for each switch, and to the walk for the three that move most.

| Path   | Run                 | GPU wait p50 / mean (ms) | Frame p50 / p95 (ms) | Triangles p50 | Leaves drawn max | Deepest | Slots max |
| ------ | ------------------- | -----------------------: | -------------------: | ------------: | ---------------: | ------: | --------: |
| summit | before (WP-2.42b)   |                610 / 630 |            628 / 833 |        0.48 M |               78 |      12 |       390 |
| summit | after               |                568 / 612 |            586 / 882 |        0.48 M |               79 |      12 |       390 |
| summit | `OFF=surface`       |                541 / 580 |            553 / 851 |        0.48 M |               79 |      12 |       390 |
| summit | `OFF=edges`         |                510 / 555 |            527 / 813 |        0.48 M |               79 |      12 |       390 |
| summit | `OFF=drifts`        |                575 / 600 |            593 / 859 |        0.48 M |               77 |      12 |       390 |
| summit | `OFF=canopyShading` |                543 / 576 |            555 / 826 |        0.48 M |               77 |      12 |       390 |
| summit | `OFF=shell`         |                574 / 619 |            589 / 934 |        0.48 M |               79 |      12 |       390 |
| summit | `MAX_LEVEL=10`      |                486 / 502 |            500 / 651 |        0.40 M |               67 |      10 |       286 |
| walk   | before (WP-2.42b)   |            1,012 / 1,016 |        1,036 / 1,216 |        0.65 M |               55 |      12 |       398 |
| walk   | after               |                941 / 983 |          970 / 1,336 |        0.64 M |               57 |      12 |       398 |
| walk   | `OFF=surface`       |                846 / 890 |          869 / 1,249 |        0.61 M |               55 |      12 |       398 |
| walk   | `OFF=shell`         |                756 / 777 |          781 / 1,056 |        0.54 M |               56 |      12 |       398 |
| walk   | `MAX_LEVEL=10`      |                776 / 817 |          794 / 1,117 |        0.54 M |               41 |      10 |       282 |

Then the checks, every second frame (`CHECKS=1`, `CHECK_EVERY=2`, `CHECK_CONTROL=1`), and the walk with the shell's range at 600 m and its fade at 300 m, every fourth frame, so its fade band is in view (`CANOPY_RANGE=600 CANOPY_FADE=300`):

| Path              | Checked frames | Cracks: frames / max px | T-junctions | Pops: frames / max px / p95 | Pops of the selection: frames / max px | Coplanar: frames / max px | Shell over ground, max px |
| ----------------- | -------------: | ----------------------: | ----------: | --------------------------: | -------------------------------------: | ------------------------: | ------------------------: |
| summit            |             31 |                   0 / 0 |       0 / 0 |              10 / 324 / 246 |                                2 / 118 |                     0 / 0 |                         0 |
| walk              |             47 |                   1 / 1 |       0 / 0 |               8 / 155 / 113 |                               11 / 155 |                     0 / 0 |                   104,597 |
| walk, shell 600 m |             24 |                   0 / 0 |       0 / 0 |                5 / 155 / 10 |                                9 / 193 |                     0 / 0 |                    78,758 |

What the runs say:

- **The checks hold.** No coplanar pixel on any run, with the shell over 104,597 pixels of ground on the walk and 78,758 with its fade band in view at 600 m; the walk's one crack pixel is the known one at 46 s (D-229). The summit's worst pop is 324 pixels, against 2,702 in WP-2.42b's run (which checked every frame, so the two sample different frames): a split or merge now moves the light only as far as the surface moves, where before it reshuffled faceted bands and per-face snow. The controls' lines went to the console, which this run's log did not keep.
- **WP-2.42c is no dearer than 2.42b, and probably cheaper.** The GPU wait at the median fell 7% on both paths (610 to 568 ms on the summit, 1,012 to 941 on the walk): the faceted path's face-center evaluation of the whole land shading is gone, while the soft edges, the per-pixel stand and the climate's four fetches are added. Runs of the same code differ by up to a tenth on lavapipe (the WP-2.42b section above), so this says "not dearer" rather than a number.
- **What the switches save on lavapipe.** Of the ground shader's own terms, the soft edges' ring, rag and tone (`edges`) save the most on the summit, about a tenth; the whole land shading (`surface`) a twentieth there and a tenth on the walk; the drifts and the canopy's shading are within the noise. The canopy shell costs nothing on the summit (no forest) and a fifth of the walk. The deepest level 10 (`MAX_LEVEL=10`) saves 14% on the summit and 18% on the walk, with 20% and 15% fewer triangles and a quarter fewer slots, and its leaves at 12 m instead of 3 m under the walker's feet. Lavapipe rasterizes and shades on the CPU, so per-vertex work and per-pixel work weigh differently than on a GPU; these shares point where to look on the G14, they do not stand in for it.
- **Reading for the G14.** The browser runs above are GPU-bound in the scene pass at 11 million pixels, and the summit's GPU time tripled since WP-2.14 with fewer triangles, so the integrated GPU most likely pays per pixel: the land shading per ground pixel (three octaves of detail noise, the fields, the soft edges, the drifts within 8 km, the roads' and lights' segment loops), the aerial perspective, and overdraw: without the depth pre-pass (off since D-099) every terrain pixel behind a nearer hill and every ground pixel under the canopy shell is shaded and then covered. The pre-pass halved the summit on the integrated GPU at WP-2.13, so `TRY=prepass` is in the commands below beside the switches; `levels` tells what level 12 costs at full screen.

### For the G14 run of WP-2.42c (Niklas)

In PowerShell, from the repository's folder. Plug the laptop in, keep Armoury Crate (or G-Helper) in _Standard_ so both GPUs are on, full screen on the same external display as the runs above, and keep Task Manager open on Performance to see which GPU works. Each `npm run bench` flies the summit and the walk once; the file names carry `-off-<layer>` and the `TAG`, so nothing overwrites. A full series is twelve runs per GPU, about three minutes each: the defaults, ten layers switched off one at a time, and the depth pre-pass switched on (`TRY=prepass`, off by default since D-099).

**0. The branch and the build.**

```powershell
git fetch origin
git checkout claude/vigilant-bohr-26kl2c
git pull
npm install
npm run build
```

In a second PowerShell window, leave this running:

```powershell
npm run preview
```

**1. The integrated GPU.** Chromium has picked it by default on every run so far. If Windows' graphics settings give the benchmark's `chrome.exe` _High performance_ from an earlier run, set it back to _Let Windows decide_ first (Settings → System → Display → Graphics). In the first window:

```powershell
$env:PATHS = "summit,walk"
$env:ARGS = "--enable-webgpu-developer-features"
$env:TAG = "amd"
npm run bench
foreach ($off in "drifts", "edges", "canopyShading", "shell", "surface", "sparkle", "volumetrics", "post", "levels", "trees") {
  $env:OFF = $off
  npm run bench
}
Remove-Item Env:OFF
$env:TRY = "prepass"
npm run bench
Remove-Item Env:TRY
```

The log's `adapter` line must name AMD (`amd rdna-3`) on every run.

**2. The NVIDIA GPU.** Find the benchmark's Chromium:

```powershell
Get-ChildItem "$env:LOCALAPPDATA\ms-playwright" -Recurse -Filter chrome.exe | Select-Object FullName
```

Settings → System → Display → Graphics → Add desktop app → that `chrome.exe` → Options → _High performance_ (it should name the RTX 5070 Ti). Then:

```powershell
$env:ARGS = "--enable-webgpu-developer-features --force_high_performance_gpu"
$env:TAG = "nvidia"
npm run bench
foreach ($off in "drifts", "edges", "canopyShading", "shell", "surface", "sparkle", "volumetrics", "post", "levels", "trees") {
  $env:OFF = $off
  npm run bench
}
Remove-Item Env:OFF
$env:TRY = "prepass"
npm run bench
Remove-Item Env:TRY
Remove-Item Env:TAG
Remove-Item Env:ARGS
Remove-Item Env:PATHS
```

The log's `adapter` line must name NVIDIA (`nvidia blackwell`).

**What the switches take out.** `drifts`: the snow's and the ice's drifts (their normal and hollows); `edges`: the soft edges' ring, rag and tone (plain blurred steps remain); `canopyShading`: the canopy shell's lumps and stand shade; `shell`: the whole canopy shell; `surface`: the ground's land shading over the biome albedo (detail noise, fields, the forest floor, rock, snow and ice with their edges and drifts); `sparkle`: the snow's sparkle; `volumetrics`: the volumetric post stage; `post`: the whole post pipeline; `levels`: the deepest level of detail 10 instead of 12; `trees`: the instanced trees. `TRY=prepass` draws the terrain's depth first, so each ground pixel is shaded once; on the integrated GPU it halved the summit's GPU time at WP-2.13 (`prepass=1&holes=0`, 46 to 22 ms at the median, when the tunnel mouths' discard was still in the terrain's one draw).

**What to send back.** The console output of each run and the files `tools/out/bench-summit-<date>-browser*.json` and `bench-walk-<date>-browser*.json` from that day. With them this appendix gets the cost per switch on each GPU.

### Niklas's run of WP-2.42c on the NVIDIA GPU (browser, 2026-12-03)

The commands above on the G14's NVIDIA GPU (`nvidia blackwell`, NVIDIA GeForce RTX 5070 Ti Laptop GPU), full screen on the external display at 5121 × 2160 and a pixel ratio of 1.5, seed 1983, generator 12, fair weather at 11:00, at `d034f30`. The integrated GPU was not run. GPU times are the render pass's, in ms; the scene pass is the part of it before the post pipeline.

| Run                 | Summit GPU p50 / p95 | Summit fps | Summit scene pass mean | Walk GPU p50 / p95 | Walk fps | Walk scene pass mean |
| ------------------- | -------------------: | ---------: | ---------------------: | -----------------: | -------: | -------------------: |
| as built            |          19.1 / 27.6 |       48.9 |                   16.6 |         9.5 / 18.0 |     57.7 |                 10.2 |
| `OFF=drifts`        |          19.1 / 27.6 |       48.9 |                   16.5 |         9.9 / 18.0 |     57.8 |                 10.4 |
| `OFF=edges`         |          18.9 / 27.4 |       49.1 |                   16.4 |         9.9 / 17.8 |     58.0 |                 10.3 |
| `OFF=canopyShading` |          19.1 / 27.9 |       49.0 |                   16.5 |        10.1 / 17.9 |     57.9 |                 10.4 |
| `OFF=shell`         |          19.1 / 27.8 |       49.0 |                   16.5 |         9.2 / 16.6 |     59.4 |                  9.9 |
| `OFF=surface`       |          13.0 / 25.1 |       53.9 |                   13.0 |         8.3 / 15.1 |     60.0 |                  8.6 |
| `OFF=sparkle`       |          19.2 / 28.1 |       48.8 |                   16.6 |         9.9 / 18.0 |     57.8 |                 10.4 |
| `OFF=volumetrics`   |          18.5 / 28.2 |       49.4 |                   16.8 |         9.4 / 19.0 |     56.8 |                 10.9 |
| `OFF=post`          |          18.2 / 27.8 |       50.1 |                   16.9 |         9.1 / 18.6 |     57.3 |                 10.8 |
| `OFF=levels`        |          18.5 / 26.9 |       49.9 |                   15.7 |         8.7 / 15.9 |     60.0 |                  9.0 |
| `OFF=trees`         |          19.1 / 28.0 |       48.8 |                   16.4 |        17.7 / 19.2 |     53.7 |                 16.6 |
| `TRY=prepass`       |       **6.9 / 12.6** |   **60.0** |                **6.0** |     **7.9 / 10.9** | **60.0** |              **7.1** |

Reading. The depth pre-pass is the one switch that matters: it takes the summit's GPU time at the median from 19.1 to 6.9 ms (64% less) and its 95th percentile from 27.6 to 12.6 ms, and the walk's 95th percentile from 18.0 to 10.9 ms; both paths hold 60 fps. The cost is overdraw, not the per-pixel terms: from the summit, range behind range covers the same pixels, and each layer is shaded in full before the nearer one is drawn over it. The ground's whole land shading (`surface`) is about a third of the summit's GPU time and an eighth of the walk's; within it, WP-2.42b and c's terms (drifts, soft edges, sparkle) and the canopy's shading cost less than the runs resolve (within ±0.4 ms). Levels 11 and 12 cost 0.6 ms on the summit and 0.8 ms on the walk at the median; the post pipeline under 1 ms. Without the trees the walk is dearer, since the canopy shell then draws to the camera in their place. The summit's 6.9 ms with the pre-pass equals WP-2.14's 6.9 ms without it (1.76 M triangles then, 0.63 M now and 1.28 M with the pre-pass's depth draw): the steeper ranges and hills of WP-2.40 and WP-2.41 put more ground behind ground, so the pre-pass pays more than it did at WP-2.11b (26 to 28%). D-099 left it off for the holes Niklas saw in distant tiles on 2026-11-30, before the CDLOD terrain replaced the mesh per tile (WP-2.13); D-236 asks whether it comes back on. It did, the same day: the holes came from a depth bias too small for ground seen edge-on, and a bias by the triangle's slope closes them (Niklas checked facing the sunset); the pre-pass is on by default, so `TRY=prepass` changes nothing from now on and `OFF=prepass` measures its saving.

### Painted ground (WP-2.43, lavapipe, 2026-12-03)

The summit and the walk with the painted ground (WP-2.43b as handed over) and with it switched off (`OFF=paint`, `?benchOff=paint`: the paint's strength 0, so the fragment stage skips its branch), one run after the other with nothing else running: `STEP=1`, 640 × 352, `GROUND=0`, fair weather at 11:00, seed 1983, on lavapipe in a cloud container (`tools/out/wp243/bench/`). The depth pre-pass is on by default since D-236, so the triangle counts are about twice WP-2.42c's above (its depth draw).

| Path   | Run         | GPU wait p50 / mean (ms) | Frame p50 / p95 (ms) | Triangles p50 | Leaves drawn max | Deepest |
| ------ | ----------- | -----------------------: | -------------------: | ------------: | ---------------: | ------: |
| summit | as built    |                570 / 582 |            589 / 733 |        0.95 M |               82 |      12 |
| summit | `OFF=paint` |                577 / 623 |            598 / 837 |        0.95 M |               79 |      12 |
| walk   | as built    |                843 / 891 |          862 / 1,215 |        1.02 M |               56 |      12 |
| walk   | `OFF=paint` |                871 / 932 |          893 / 1,353 |        1.04 M |               57 |      12 |

Reading. On lavapipe the paint costs less than the runs resolve: the runs without it were no faster (the same code differs by up to a tenth from run to run, see WP-2.42b above). The summit's camera stands high, so few of its pixels lie within 400 m and under a pixel of 1.2 m; the walk's do, under the trees and in the open. Each painted pixel reads two materials, each from one or two projections, each from one or two tilings, of two textures: 4 to 16 texture reads, 8 in the common case of one projection and two tilings; a GPU pays for those in texture bandwidth, which lavapipe does not model. The kit takes 22.0 MiB of GPU memory with mipmaps (the benchmark's `GPU memory` column counts the scene's buffers, not these textures) and about 2 s of one CPU thread at startup, in a worker. Whether the integrated GPU can spare it is the G14 run below.

Then the checks, every second frame (`CHECKS=1`, `CHECK_EVERY=2`, `CHECK_CONTROL=1`), and the summit's again without the paint:

| Path                | Checked frames | Cracks: frames / max px | T-junctions | Pops: frames / max px / p95 | Pops of the selection: frames / max px | Coplanar: frames / max px |
| ------------------- | -------------: | ----------------------: | ----------: | --------------------------: | -------------------------------------: | ------------------------: |
| summit              |             31 |                   0 / 0 |       0 / 0 |          20 / 4,111 / 4,014 |                                2 / 670 |                     0 / 0 |
| summit, `OFF=paint` |             31 |                   0 / 0 |       0 / 0 |              11 / 592 / 445 |                                3 / 718 |                     0 / 0 |
| walk                |             47 |                   1 / 1 |       0 / 0 |                8 / 155 / 27 |                               10 / 155 |                     0 / 0 |

No coplanar pixel and no T-junction; the walk's one crack pixel is the known one (D-229). The pops of the selection (what splits and merges change) are the same with the paint and without. The pop check proper, which also counts the geomorph's step within a frame, finds more on the summit with the paint (up to 4,111 pixels of 225,280 changing by more than 16 of 255, against 592): where the morph moves the ground up or down, the paint, projected along the world's axes rather than the local up, slides sideways a little, and painted detail shows that motion where a plain color did not. The walk, where the camera is near the ground and the morph's steps are small, is unchanged. A projection along the local up on gentle ground (D-240's option b) would not slide; whether the slide shows in motion is for the G14.

### For the G14 run of WP-2.43 (Niklas)

In PowerShell, from the repository's folder, as for WP-2.42c: plugged in, Armoury Crate (or G-Helper) in _Standard_, full screen on the external display, Task Manager open on Performance. Each `npm run bench` flies the summit and the walk once; four runs per GPU, about three minutes each.

**0. The branch and the build.**

```powershell
git fetch origin
git checkout claude/vigilant-bohr-26kl2c
git pull
npm install
npm run build
```

In a second PowerShell window, leave this running:

```powershell
npm run preview
```

**1. The integrated GPU.** Windows' graphics settings for the benchmark's `chrome.exe` on _Let Windows decide_. In the first window:

```powershell
$env:PATHS = "summit,walk"
$env:ARGS = "--enable-webgpu-developer-features"
$env:TAG = "amd"
npm run bench
$env:OFF = "paint"
npm run bench
$env:OFF = "surface"
npm run bench
$env:OFF = "prepass"
npm run bench
Remove-Item Env:OFF
```

The log's `adapter` line must name AMD (`amd rdna-3`) on every run.

**2. The NVIDIA GPU.** The benchmark's `chrome.exe` on _High performance_ (Settings → System → Display → Graphics; find it with `Get-ChildItem "$env:LOCALAPPDATA\ms-playwright" -Recurse -Filter chrome.exe | Select-Object FullName`). Then:

```powershell
$env:ARGS = "--enable-webgpu-developer-features --force_high_performance_gpu"
$env:TAG = "nvidia"
npm run bench
$env:OFF = "paint"
npm run bench
$env:OFF = "surface"
npm run bench
$env:OFF = "prepass"
npm run bench
Remove-Item Env:OFF
Remove-Item Env:TAG
Remove-Item Env:ARGS
Remove-Item Env:PATHS
```

The log's `adapter` line must name NVIDIA (`nvidia blackwell`).

**What the switches take out.** `paint`: the painted ground (WP-2.43); `surface`: the ground's whole land shading over the biome albedo, the paint with it; `prepass`: the depth pre-pass, on by default since D-236, so every hidden ground pixel is shaded, the paint included. The difference between the first two runs is the paint's cost; WP-2.42c's frame budget is the first run of WP-2.42c's table above with the pre-pass (summit 6.9 ms and walk 7.9 ms at the median on the NVIDIA GPU, both 60 fps).

**What to send back.** The console output of each run and the files `tools/out/bench-summit-<date>-browser*.json` and `bench-walk-<date>-browser*.json` from that day.

**In the browser by hand.** `?bench=all&benchOff=paint` in the app's URL flies the paths without the paint, as `?bench=all` flies them with it. The look is best judged walking: a meadow, a forest, a dirt road, a beach and a granite slope at walking height.

### Niklas's run of WP-2.43 on the NVIDIA GPU (browser, 2026-12-03)

The G14's NVIDIA GPU (`nvidia blackwell`), full screen on the laptop's own display at 2880 × 1800 and a pixel ratio of 1.5, seed 1983, generator 12, fair weather at 11:00, the depth pre-pass on (D-236), at `cdb8a6b`.

| Path   | Run         | GPU p50 / p95 (ms) | Frame rate | Triangles p50 |
| ------ | ----------- | -----------------: | ---------: | ------------: |
| summit | as built    |       5.13 / 11.93 |      110.0 |        1.08 M |
| summit | `OFF=paint` |       4.62 / 11.67 |      114.2 |        1.10 M |
| walk   | as built    |       8.66 / 10.74 |      106.1 |        1.26 M |
| walk   | `OFF=paint` |       7.20 / 10.33 |      111.7 |        1.26 M |

Reading. The paint costs 0.5 ms on the summit and 1.5 ms on the walk at the median, a few tenths at the 95th percentile; the walk, with more near ground, pays more. The screen differs from the runs of 2026-12-03 above (2880 × 1800, against 5121 × 2160), so these times are not comparable with those.

### The painted ground, refined (WP-2.44, lavapipe, 2026-12-03)

The summit and the walk with WP-2.44 (the paint along the local up, organic cover edges, the towns' ground painted, snow on the ice sheet) and with the paint off (`OFF=paint`), one run after the other with nothing else running: `STEP=1`, 640 × 352, `GROUND=0`, fair weather at 11:00, seed 1983, generator 12, on lavapipe in a cloud container (`tools/out/wp244/bench/`). The walk's pair ran twice.

| Path   | Run                | GPU wait p50 / mean (ms) | Frame p50 / p95 (ms) | Triangles p50 | Leaves drawn max | Deepest |
| ------ | ------------------ | -----------------------: | -------------------: | ------------: | ---------------: | ------: |
| summit | as built           |                602 / 636 |            617 / 889 |        0.95 M |               79 |      12 |
| summit | `OFF=paint`        |                541 / 563 |            557 / 718 |        0.95 M |               82 |      12 |
| walk   | as built           |                965 / 974 |          998 / 1,123 |        1.06 M |               57 |      12 |
| walk   | `OFF=paint`        |                813 / 861 |          838 / 1,162 |        1.03 M |               55 |      12 |
| walk   | as built, again    |                962 / 968 |          988 / 1,162 |        1.06 M |               57 |      12 |
| walk   | `OFF=paint`, again |                922 / 935 |          945 / 1,152 |        1.06 M |               57 |      12 |

Reading. The two runs of the walk without the paint differ by 13% at the median, so lavapipe resolves the paint's cost only roughly: 4 to 19% on the walk, 11% on the summit, where WP-2.43's runs showed none. The summit now stands on snow (the ice sheet is firn, D-247) and the walk's village ground is painted (D-246): more painted pixels than in WP-2.43. Per pixel the frame adds three dot products and the planar projection saves the second world-axis projection on most gentle ground. The G14 run below says what it costs on a GPU.

The checks, every second frame (`CHECKS=1`, `CHECK_EVERY=2`, `CHECK_CONTROL=1`):

| Path                | Checked frames | Cracks: frames / max px | T-junctions | Pops: frames / max px / p95 | Pops of the selection: frames / max px | Coplanar: frames / max px |
| ------------------- | -------------: | ----------------------: | ----------: | --------------------------: | -------------------------------------: | ------------------------: |
| summit              |             31 |                   0 / 0 |       0 / 0 |              15 / 776 / 340 |                              2 / 1,096 |                     0 / 0 |
| summit, `OFF=paint` |             31 |                   0 / 0 |       0 / 0 |              15 / 776 / 340 |                              2 / 1,096 |                     0 / 0 |
| walk                |             47 |                   1 / 1 |       0 / 0 |                7 / 141 / 17 |                               10 / 146 |                     0 / 0 |

No coplanar pixel and no T-junction; the walk's one crack pixel is the known one (D-229). The summit's pop check finds the same pixels with the paint and without it: the paint adds no pop. WP-2.43's 4,111 had two causes. One was the paint's slide as the geomorph moved the ground along world axes, gone with the frame along the local up (D-244). The other was the check itself: its first picture draws last frame's leaves from this frame's eye after moving the anchors to it, and the paint kept last frame's origin there, so the check counted the eye's step as a slide of the paint (a first run of WP-2.44 counted 29,678 on the new snow's drifts before `placeFrames` moved the paint's frame too). In the app every frame sets the paint's eye before it draws, so that slide never showed. Without the paint the summit counts 776 pixels against WP-2.42c's 592: the summit's ground is now snow with its drifts rather than bare ice.

### For the G14 run of WP-2.44 (Niklas)

As for WP-2.43: the branch, `npm install`, `npm run build`, `npm run preview` in a second window; the NVIDIA GPU, the benchmark's `chrome.exe` on _High performance_, full screen. In PowerShell, from the repository's folder:

```powershell
$env:PATHS = "summit,walk"
$env:ARGS = "--enable-webgpu-developer-features --force_high_performance_gpu"
$env:TAG = "nvidia"
npm run bench
$env:OFF = "paint"
npm run bench
Remove-Item Env:OFF
Remove-Item Env:TAG
Remove-Item Env:ARGS
Remove-Item Env:PATHS
```

The log's `adapter` line must name NVIDIA (`nvidia blackwell`). The difference between the two runs is the paint's cost; WP-2.43's was 0.5 ms on the summit and 1.5 ms on the walk at the median. Send back the console output and the `bench-summit-<date>-browser*.json` and `bench-walk-<date>-browser*.json` files of that day. By hand, the look is best judged walking: a snowfield in a high range, a sandy beach, a village lane, and the summit from the benchmark's path.

### Niklas's run of WP-2.44 on the NVIDIA GPU (browser, 2026-12-04)

The G14's NVIDIA GPU, full screen on the laptop's display at 2880 × 1800, pixel ratio 1.5, seed 1983, at `1947658`.

| Path   | Run         | GPU p50 / p95 (ms) | Frame rate |
| ------ | ----------- | -----------------: | ---------: |
| summit | as built    |       5.02 / 11.95 |      109.0 |
| summit | `OFF=paint` |       4.73 / 12.03 |      113.4 |
| walk   | as built    |       8.48 / 11.97 |      104.4 |
| walk   | `OFF=paint` |       7.41 / 10.39 |      111.5 |

Reading. The paint costs 0.3 ms on the summit and 1.1 ms on the walk at the median, a little less than WP-2.43's 0.5 and 1.5 ms although it now covers the ice sheet's firn and the towns' ground; the walk's 95th percentile rises by 1.6 ms with it.

### Snow with depth, in finer patches (WP-2.45, lavapipe, 2026-12-04)

The summit and the walk at the start commit (`f9b9eda`, WP-2.44 as signed off), with WP-2.45 and with each of its two parts switched off (`OFF=snowDepth`: the drawn depth and the lip; `OFF=snowPatches`: the finer patches), one run after the other with nothing else running: `STEP=1`, 640 × 352, `GROUND=0`, fair weather at 11:00, seed 1983, generator 12, on lavapipe in a cloud container (`tools/out/wp245/bench/`). The first five runs are of `357c652`; the last pair of `1023e9c`, which skips the depth's work on vertices too warm for snow, run two hours later.

| Path   | Run                    | GPU wait p50 / mean (ms) | Frame p50 / p95 (ms) | Triangles p50 | Leaves drawn max | Deepest |
| ------ | ---------------------- | -----------------------: | -------------------: | ------------: | ---------------: | ------: |
| summit | start commit           |                714 / 747 |          736 / 1,029 |        0.95 M |               77 |      12 |
| summit | as built               |                775 / 779 |          788 / 1,005 |        0.95 M |               77 |      12 |
| summit | `OFF=snowDepth`        |                699 / 709 |            718 / 912 |        0.95 M |               80 |      12 |
| summit | `OFF=snowPatches`      |                751 / 788 |          773 / 1,101 |        0.95 M |               80 |      12 |
| summit | final                  |                828 / 845 |          845 / 1,074 |        0.95 M |               77 |      12 |
| summit | final, `OFF=snowDepth` |                887 / 909 |          906 / 1,249 |        0.95 M |               77 |      12 |
| walk   | start commit           |            1,028 / 1,096 |        1,056 / 1,491 |        1.04 M |               56 |      12 |
| walk   | as built               |            1,216 / 1,254 |        1,239 / 1,578 |        1.06 M |               54 |      12 |
| walk   | `OFF=snowDepth`        |            1,176 / 1,193 |        1,198 / 1,500 |        0.99 M |               53 |      12 |
| walk   | `OFF=snowPatches`      |            1,292 / 1,312 |        1,320 / 1,625 |        1.03 M |               55 |      12 |
| walk   | final                  |            1,395 / 1,394 |        1,417 / 1,704 |        0.99 M |               53 |      12 |
| walk   | final, `OFF=snowDepth` |            1,363 / 1,383 |        1,392 / 1,660 |        0.99 M |               53 |      12 |

Reading. Lavapipe resolves these costs only roughly: the final pair ran 7 to 15% slower than the same code's runs two hours before, the container's speed drifting, and the walk without the patches came out slower than with them. Within the earlier set the depth cost a tenth of the summit's GPU wait and 3% of the walk's, and the patches 3% of the summit's; WP-2.45 as a whole came out 9% dearer than the start commit on the summit and 18% on the walk. The walk has no snow, so its difference was the depth's vertex work done for nothing (the lift is evaluated at a vertex and, for the morph, at its two source vertices): the final code skips it where the temperature cannot give snow, and in the final pair the depth costs nothing measurable on either path (the runs without it were not faster). Per pixel the patches add four noise lookups and the knobs' and ledges' arithmetic within 5.5 km, the lip three screen derivatives; lavapipe weighs per-vertex work more than a GPU does. The G14 run below says what it costs there.

The checks, every second frame (`CHECKS=1`, `CHECK_EVERY=2`, `CHECK_CONTROL=1`, `357c652`):

| Path   | Checked frames | Cracks: frames / max px | T-junctions | Pops: frames / max px / p95 | Pops of the selection: frames / max px | Coplanar: frames / max px |
| ------ | -------------: | ----------------------: | ----------: | --------------------------: | -------------------------------------: | ------------------------: |
| summit |             31 |                   0 / 0 |       0 / 0 |            11 / 1,096 / 265 |                              2 / 1,096 |                     0 / 0 |
| walk   |             47 |                   1 / 1 |       0 / 0 |                 6 / 47 / 14 |                                7 / 558 |                     0 / 0 |

No crack on the summit, which stands on snow deep enough to be lifted, so the lift, evaluated alike by every leaf that shares a vertex, opens none; the walk's one crack pixel is the known one at 46 s (D-229). The summit's pops are fewer than WP-2.44's (15 frames, p95 340) with a larger maximum (1,096 against 776), the same as its pops of the selection, which the snow does not change.

### For the G14 run of WP-2.45 (Niklas)

As for WP-2.44: the branch, `npm install`, `npm run build`, `npm run preview` in a second window; the NVIDIA GPU, the benchmark's `chrome.exe` on _High performance_, full screen. In PowerShell, from the repository's folder:

```powershell
$env:PATHS = "summit,walk"
$env:ARGS = "--enable-webgpu-developer-features --force_high_performance_gpu"
$env:TAG = "nvidia"
npm run bench
$env:OFF = "snowDepth"
npm run bench
$env:OFF = "snowPatches"
npm run bench
Remove-Item Env:OFF
Remove-Item Env:TAG
Remove-Item Env:ARGS
Remove-Item Env:PATHS
```

The log's `adapter` line must name NVIDIA (`nvidia blackwell`). The differences to the first run are the depth's cost (with the lip) and the finer patches' cost; WP-2.44 ran the summit at 5.02 ms and the walk at 8.48 ms at the median. Send back the console output and the `bench-summit-<date>-browser*.json` and `bench-walk-<date>-browser*.json` files of that day. By hand, the look is best judged walking: the summit path's start (a snow edge over rock, its lip and blue band), a snowfield with small rocks in a high range, and the far snowlines from a few kilometers.

### Painterly trees (WP-2.46, lavapipe, 2026-12-04)

The walk at the start commit (`fe88d2d`, WP-2.45 as signed off) and with WP-2.46 (`d790306`), and WP-2.46 with the trees switched off (`OFF=trees`, the canopy shell kept), one run after the other with nothing else running: `STEP=1`, 640 × 352, `GROUND=0`, fair weather at 11:00, seed 1983, generator 12, on lavapipe in a cloud container (`tools/out/wp246/bench/`). The walk is the forest path: from village 2682 over open ground into closed forest. There is no switch for the old crowns; before and after are the two commits. The trees' triangles are the new counter `treeTriangles` (instances in range times their model's triangles) and, for both commits, the frame's triangles less those of the run without trees at the same frame.

| Run          | GPU wait p50 / mean (ms) | Frame p50 / p95 (ms) | Triangles p50 / max | Trees' triangles p50 / max | Draw calls p50 | Forest section mean / p95 (ms) | GPU memory |
| ------------ | -----------------------: | -------------------: | ------------------: | -------------------------: | -------------: | -----------------------------: | ---------: |
| start commit |            1,168 / 1,189 |        1,194 / 1,444 |       1.00 / 1.15 M |              0.12 / 0.20 M |             33 |                    2.41 / 8.76 |     83 MiB |
| WP-2.46      |            1,358 / 1,351 |        1,381 / 1,715 |       1.71 / 2.10 M |              0.73 / 1.15 M |             33 |                    2.54 / 9.41 |     83 MiB |
| `OFF=trees`  |                891 / 933 |          912 / 1,390 |       0.94 / 1.01 M |                          0 |             20 |                    0.01 / 0.01 |     84 MiB |

Reading. The near trees went from 20 to 70 triangles to 82 to 390 (the oak 390, the fir 336, the broadleaf 281; the far models unchanged at 18 and 28), and the trees' triangles per frame rose about sevenfold, to 0.73 M at the median and 1.15 M at most where the walk enters closed forest: there the trees outnumber the rest of the scene. The GPU wait at the median rose 16%; against the run without trees, the trees' own share rose from 277 to 467 ms (from 31% to 52% of the no-trees frame). The draw calls, the main thread's forest section and memory did not change: the instanced meshes are the same, only their vertices grew. Lavapipe's GPU wait is vertex-bound more than a GPU's; the G14 run says what a real GPU pays. If the walk misses 60 fps there, D-256 recommends a middle model of 60 to 100 triangles from 150 to 350 m.

### For the G14 run of WP-2.46 (Niklas)

The painterly crowns have no switch, so the run compares `main` (WP-2.45) with the branch, each built and served on its own; the trees' total cost comes from `OFF=trees` on the branch. The NVIDIA GPU, the benchmark's `chrome.exe` on _High performance_, full screen. In PowerShell, from the repository's folder, first on `main`:

```powershell
git checkout main
npm install
npm run build
```

Then `npm run preview` in a second window, and in the first:

```powershell
$env:PATHS = "walk"
$env:ARGS = "--enable-webgpu-developer-features --force_high_performance_gpu"
$env:TAG = "nvidia-before"
npm run bench
```

Stop the preview, then:

```powershell
git checkout claude/vigilant-bohr-26kl2c
npm run build
```

`npm run preview` again in the second window, and in the first:

```powershell
$env:TAG = "nvidia"
npm run bench
$env:OFF = "trees"
npm run bench
Remove-Item Env:OFF
Remove-Item Env:TAG
Remove-Item Env:ARGS
Remove-Item Env:PATHS
```

The log's `adapter` line must name NVIDIA (`nvidia blackwell`). The difference between the first two runs is the painterly trees' cost; the third gives the trees' whole share. WP-2.44 ran the walk at 8.48 ms of GPU time at the median. Send back the console output and the `bench-walk-<date>-browser*.json` files of that day. By hand, the look is best judged walking at a forest's edge and in a conifer stand, toward the sun and away from it, and from a few hundred meters up over a forest's edge, where the near trees, the far models and the shell meet.

### Niklas's run of WP-2.46 on the NVIDIA GPU (browser, 2026-12-04)

The G14's NVIDIA GPU, full screen on the laptop's display at 2880 × 1800, pixel ratio 1.5, seed 1983, the branch at `9194580`, all four paths, as built and with `OFF=trees` (`tools/out/feedback/wp246-nvidia/`).

| Path   | Run         | GPU p50 / p95 (ms) | Frame p50 / p95 (ms) | Frame rate |
| ------ | ----------- | -----------------: | -------------------: | ---------: |
| summit | as built    |       5.82 / 12.21 |           8.4 / 16.8 |      105.1 |
| summit | `OFF=trees` |       5.79 / 12.16 |           8.4 / 16.8 |      105.2 |
| walk   | as built    |       10.14 / 14.8 |           8.4 / 16.9 |       89.5 |
| walk   | `OFF=trees` |      12.52 / 14.13 |          16.6 / 16.9 |       78.4 |
| gorge  | as built    |       21.65 / 25.0 |          25.1 / 33.7 |       44.2 |
| gorge  | `OFF=trees` |      21.66 / 24.95 |          25.1 / 33.8 |       44.2 |
| glide  | as built    |      27.93 / 29.51 |          32.3 / 50.3 |       34.7 |
| glide  | `OFF=trees` |      27.96 / 29.56 |          26.0 / 50.3 |       34.6 |

Reading. The painterly trees cost nothing these runs resolve: the walk, the one path through forest, ran faster with them than without (the difference is the runs' noise; its trees' triangles were 0.83 M at the median and 1.14 M at most), and the other paths have few or no trees. The glide and the gorge, run on this GPU for the first time, are the slow paths: 28 and 22 ms of GPU time at the median, against the summit's 6 and the walk's 10, with or without trees. WP-2.48 finds where that time goes.

### The glide's and the gorge's cost (WP-2.48, lavapipe and the G14's files, 2026-12-05)

**What Niklas's files say.** The eight runs of WP-2.46 above (`tools/out/feedback/wp246-nvidia/`, 2880 × 1800 at a pixel ratio of 1.5) carry the render passes' GPU timestamps. On every path the scene pass (`Scene → post scene`: the terrain's depth pre-pass, the ground, the shell, trees, cover, props, buildings, sky) is almost all of the GPU's time; the post pipeline's passes together take about 1.2 ms on the glide and 1.9 ms on the gorge, of which the volumetric march 0.44 and 1.09 ms (0.14 on the summit), so the clouds and the post pipeline are not the cause. The main thread spends 4 to 5 ms a frame. The triangles do not explain it either: the glide draws 1.06 M at the median, as many as the summit (1.08 M), in 18 draw calls against 13, and its GPU time stays between 26 and 31 ms all along the path; the gorge draws 1.64 M in 26 to 45 calls (the trees' kinds come into view near its end).

| Path   | GPU p50 / p95 (ms) | Scene pass mean (ms) | Post passes (ms) | Triangles p50 | Calls | Heaviest frames                                                          |
| ------ | -----------------: | -------------------: | ---------------: | ------------: | ----: | ------------------------------------------------------------------------ |
| glide  |      27.93 / 29.51 |                26.70 |              1.2 |        1.06 M |    18 | 30.5 to 30.9 ms at 32 to 33 s, over the open desert (30 s and on: 28 ms) |
| gorge  |      21.65 / 25.00 |                20.05 |              1.9 |        1.64 M | 26–45 | 26.1 to 26.4 ms at 35 to 36 s, rising from the rim to 30 m, looking out  |
| summit |       5.82 / 12.21 |                 6.62 |              0.8 |        1.08 M |    13 | 12 to 13 ms in the first 10 s, the near snow filling the screen          |
| walk   |       10.14 / 14.8 |                 9.55 |              0.9 |        1.97 M |    31 | 15 to 17 ms at the start, by the village                                 |

Pixel for pixel the glide's ground costs several times the summit's: the summit's first seconds, near snow and rock with the paint, the patches and the drifts on every pixel, take 11 to 12 ms, while the glide's distant sand plain, which has none of those, takes 28. So the cost is in a term the glide's ground pays and the summit's does not.

**Where it goes, on lavapipe.** One pose at each path's heaviest stretch (the glide at 30 s, 1600 × 896; the gorge at 35 s, 1280 × 704), settled, then the switches one at a time within one process with a run of the defaults between each, five frames each, the GPU wait's median (`tools/out/wp248/probe2/`, a temporary probe that is not committed; the counters are the benchmark's new ones below). The runs of the defaults agree within 4 to 8%.

| Switched off                                                                  | Glide GPU wait (ms) | Share of the glide's | Gorge GPU wait (ms) | Share of the gorge's |
| ----------------------------------------------------------------------------- | ------------------: | -------------------: | ------------------: | -------------------: |
| nothing                                                                       |               1,830 |                    — |               2,230 |                    — |
| `terrain` (the ground)                                                        |                 333 |                  82% |                 709 |                  68% |
| `lights`                                                                      |                 996 |                  46% |               1,870 |                  16% |
| `surface`                                                                     |               1,447 |                  21% |               1,812 |                  19% |
| `clouds`                                                                      |               1,723 |      under the noise |               2,152 |      under the noise |
| `post`                                                                        |               1,637 |                  11% |               2,280 |      under the noise |
| `prepass`                                                                     |               1,661 |                   9% |             not run |              not run |
| `roads`, `paint`, `shine`, `cover`, `props`, `trees`, `volumetrics`, `levels` |         1,770–1,930 |      under the noise |             not run |              not run |

The ground is four fifths of the glide's frame and two thirds of the gorge's, and within it the largest single term is the light loop: the ground's pass over the settlements' lights (`LightShading.sample`), which every dry pixel runs for every light in its leaf's list, to draw towns' built-up patches and their night lights. The new counters say why it weighs on these two paths: from level 3 down, a leaf's light list is that of its level-3 tile (about 100 km across), every light whose reach touches it. Each drawn leaf of the glide loops over 26 lights (27 at most), of the gorge 18; of the summit 1.5 and of the walk 5. Each light costs the fragment its distance, and a town's outline an arctangent and two reads, whether or not the town is anywhere near: almost every light in the list is tens of kilometers from the pixel. The triangles' size on screen is not the cause: 8% of the glide's terrain triangles and 7% of the gorge's lie in leaves whose triangles average under a pixel, 26% and 31% under four.

**The fix** (`roadShading.ts`, `LightTables.reach`). Each light's reach is computed once on the CPU: the larger of its light's radius and its built-up patch at the edge noise's widest (the disk's radius times 1.25, or the outline's farthest vertex times 1.1), a hundredth over. The loop reads a light's center and distance first and evaluates the rest only where the fragment lies within that reach or within the light's least drawn radius (1.5 pixels' footprint, which bounds the patch's least size too): beyond both, the light adds exactly nothing to the patch, the town and industry cover and the emission, so skipping it changes no pixel. The reach rides in the outlines' storage buffer (the ground's fragment stage is at WebGPU's eight storage buffers). The canopy shell's call of the same loop gets it too. The switch `lightReach` (`OFF=lightReach`, `?benchOff=lightReach`) turns the test off, so the loop runs as before.

| Pose  | As built (ms) | `OFF=lightReach`, as before (ms) | `OFF=lights` (ms) | Saving |
| ----- | ------------: | -------------------------------: | ----------------: | -----: |
| glide |         1,227 |                            1,940 |             1,174 |    37% |
| gorge |         1,840 |                            2,057 |             1,568 |    11% |

On the glide the loop now costs about 50 ms of its 770 (the reads and distances of 26 lights); the rest of it went with the test. The gorge saves less: its lists are shorter (18 lights) and the loop's work stays where a light is within reach; what it still costs there was not taken apart further.

**Before and after** (the branch at `09c582a` in a temporary worktree, `tools/out/wp248-before/`, and as built, `tools/out/wp248/renders/`; the two poses at 1280 × 704, settled, with the post pipeline's grain and jitter held still, so that a still repeats; two stills of each, and as built one more with `OFF=lightReach` in the same process). The glide: before and after are identical, no pixel of 901,120 differs, and so are the stills with and without the reach test. The gorge: 436 pixels differ between before and after (116 by more than 8 of 255), all in the bottom fifth of the frame, the near ground with its scattered stones; two stills of the same code differ there too, by 197 pixels before and 191 after, and the stills with and without the test by 326. That is the near layers moving between frames, not the fix: above that band no pixel differs. The GPU wait in these runs (two frames each, so a rough guide): the glide 1,597 to 1,668 ms before and 1,183 to 1,294 after; the gorge 2,094 to 2,206 before and 2,314 to 2,419 after, with 2,899 for the loop as before in the same process (the gorge's stills ran while the container was slower: the in-process comparison is the one that counts).

**What remains unknown, because lavapipe is not the G14.** Lavapipe shades on the CPU, so its shares weigh arithmetic as a CPU does: a GPU reads a leaf's light list once for a whole warp (every pixel of a leaf loops over the same lights) and hides the reads' latency, and how much of the glide's 28 ms the loop was there only the G14 can say. If lavapipe's shares held, the glide would drop by about a third (to about 18 ms) and the gorge by a tenth. The rest of the ground's cost on these two paths, the base shading of every pixel (the climate, the aerial perspective's varyings, the land shading's fields at 20%, the water's test, the roads' loop on few segments) is the same per pixel as on the summit, and the glide simply has more ground on screen at 300 m: whether that alone holds it above the summit's time on the G14 is the run below. The depth pre-pass costs lavapipe 9% on the glide (its vertices) and saves overdraw on a GPU; the post pipeline 11% here and 1.2 ms on the G14.

### For the G14 run of WP-2.48 (Niklas)

As for WP-2.46: the branch, `npm install`, `npm run build`, `npm run preview` in a second window; the NVIDIA GPU, the benchmark's `chrome.exe` on _High performance_, full screen on the laptop's display. In PowerShell, from the repository's folder:

```powershell
$env:PATHS = "glide,gorge"
$env:ARGS = "--enable-webgpu-developer-features --force_high_performance_gpu"
$env:TAG = "nvidia"
npm run bench
$env:OFF = "lightReach"
npm run bench
$env:OFF = "lights"
npm run bench
$env:OFF = "surface"
npm run bench
$env:OFF = "terrain"
npm run bench
Remove-Item Env:OFF
$env:PATHS = "summit,walk"
npm run bench
Remove-Item Env:TAG
Remove-Item Env:ARGS
Remove-Item Env:PATHS
```

The log's `adapter` line must name NVIDIA (`nvidia blackwell`). The first run is the package as built; `lightReach` runs the light loop as before, so the difference between the two is the fix's saving; `lights` takes the whole loop out, `surface` the land shading, and `terrain` the ground's own surface (what is left is the sky, the shell and the other layers). The last run checks that the summit and the walk did not get dearer (5.82 and 10.14 ms at the median in WP-2.46's run). Send back the console output and the `bench-*-<date>-browser*.json` files of that day.

### Niklas's run of WP-2.48 on the NVIDIA GPU (browser, 2026-12-05)

GPU render time per frame in milliseconds, and frames per second, on the G14's NVIDIA GPU at full screen (`tools/out/feedback/wp248-nvidia/`). The display runs at 120 Hz, so a frame just over 8.3 ms falls to 60 fps.

| Run                                   | Glide p50 | Glide p95 | Glide fps | Gorge p50 | Gorge p95 | Gorge fps |
| ------------------------------------- | --------: | --------: | --------: | --------: | --------: | --------: |
| WP-2.46 (2026-12-04)                  |     27.93 |     29.51 |      34.7 |     21.65 |     25.00 |      44.2 |
| As built                              |     15.53 |     16.55 |      61.0 |     16.07 |     18.25 |      59.3 |
| `OFF=lightReach` (the loop as before) |     27.71 |     29.37 |      34.9 |     21.41 |     24.69 |      44.7 |
| `OFF=lights`                          |     12.79 |     13.57 |      73.2 |     14.44 |     16.15 |      65.8 |
| `OFF=surface`                         |     10.65 |     11.29 |      87.3 |     12.11 |     13.39 |      78.0 |
| `OFF=terrain`                         |      1.13 |      1.34 |     119.4 |      3.76 |      4.77 |     119.4 |

The summit (5.91 ms, 104 fps) and the walk (9.75 ms, 93.4 fps) are as in WP-2.46's run (5.82 and 10.14). The reach test saves 12.2 ms on the glide (44%) and 5.3 ms on the gorge (25%), more than lavapipe's shares predicted. What remains of the light loop costs 2.7 and 1.6 ms, the land shading 4.9 and 4.0 ms; the ground's surface is 14.4 and 12.3 ms of the frame. The settlements' buildings cost nothing measurable: the distant towns on both paths were expensive only through their lights' entries in the ground's loop. D-259 records what follows.
