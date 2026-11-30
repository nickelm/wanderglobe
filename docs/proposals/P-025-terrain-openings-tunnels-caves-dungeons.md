# P-025: Openings in the terrain: tunnels, caves and dungeons

Status: in build order (accepted 2026-11-30, D-110 to D-115; WP-2.35 to WP-2.37)
Date: 2026-11-30
Origin: Niklas, 2026-11-30 (openings in the height field for road tunnels, cave entrances and dungeons below the surface; an audit of the renderer, its level of detail, collision and today's tunnels first; no voxel terrain). Written as P-021 the same day, and renumbered because four other branches also use P-021.
Phase: 2 (openings, walkable road tunnels, indoor light), 3 (underground traces in the history record), 4 to 6 (cave and dungeon sites, layouts, encounters, quests), 9 (the aspects' depths)

## Question

The terrain is a height field: one height per direction, so it cannot hold an overhang, a tunnel mouth or a cave. The world nonetheless needs places below the surface. Carved road tunnels exist since WP-2.2c (D-100, D-102); the design names hidden caves under _Discovery_ (Section 2) and a cave among the diorama maker's scenes (Section 7); D-074 starts caves as shallow grottos and defers deep caves and dungeons to this proposal.

How should the height field open where a road, a cave or a dungeon goes underground, so that the opening works at every level of detail, including CDLOD (WP-2.13), and the walker, the cameras, trees and cover all agree on it? How are the spaces below built, streamed, lit and generated, and how do the director and its quests use them? The approach under evaluation: a hole mask in the height field, applied by discarding terrain fragments in the shader; entrance meshes (rock arches, carved gates, tunnel portals) that hide the seams; collision that reads the same mask; caves and dungeons as separate meshes or generated spaces, streamed in on approach, with their own light so the sky does not leak in. Full voxel terrain is out of scope.

## What the code has today

### Terrain and its level of detail

- **Tiles and meshes.** `TerrainRenderer` (`src/render/world/terrain/terrainRenderer.ts`) selects tiles by screen-space error on a quadtree per cube face (`src/render/common/terrain/quadtree.ts`) and builds each tile's mesh on the CPU (`tileMesh.ts`): a 65 × 65 grid plus four skirts. `MAX_TILE_LEVEL` is 9, so the finest facets near the walker are about 24 m across (6 m between samples, a vertex every four samples, R = 500 km). Levels 11 and 12, with 3 m facets, arrive in WP-2.14.
- **Geomorphing.** Each vertex carries its parent's surface and blends toward its own by a per-mesh morph factor, so a split never pops (CDLOD-style). WP-2.13 replaces the per-tile meshes with one shared grid drawn instanced, heights fetched in the vertex shader from GPU pages (WP-2.12), a restricted quadtree and no skirts (D-076); it also brings a per-node error from the data (D-094).
- **Materials.** The terrain material is unlit and computes its own radiance; it draws single-sided (every triangle faces out), so the terrain is invisible from below. A depth pre-pass shares the shaded pass's vertex code; it is off by default since distant tiles showed holes with it (D-099, open). Roads, rivers and lights are drawn in the fragment shader from per-tile ranges into segment lists (`roadStart`, `roadCount`, and the like as per-object uniforms), with no geometry of their own.
- **Nothing discards.** No terrain fragment is ever thrown away; the canopy shell is the one material that cuts itself (where it would lie on the ground, WP-2.11a).

### The one height function and collision

- **Edits.** `TerrainEdits.apply(dir, h)` (`src/world/edits/terrainEdits.ts`) composes corridors, protected river channels and pads, each a pure function of direction and the unedited height (Rule 12). `cover(dir)` says how bare an edit leaves the ground; tile meshes thin the forest by it, so trees and cover stay off a road's formation.
- **Point queries.** `displaySurfaceAt` gives the walker the finest surface with render detail and edits; `HeightService` gives the global grid plus edits where tiles have not loaded; `lineOfSight` samples a height function along a line.
- **The controller.** `CharacterController` (`src/game/character/controller.ts`, WP-2.21) is a kinematic capsule on `CharacterGround.height(d)`: one height per direction. It refuses a move where the ground ahead rises steeper than 50° (`maxSlope`) unless the rise is under 0.35 m, follows the ground down 0.3 m per step, and lands on it from a jump. A body can never be under the ground: wherever it stands, the ground is the terrain's single height.
- **The chase camera.** With `pullIn` it marches from the walker to the eye and stops short of the first sample under the ground (`chaseCamera.ts`). Below the surface every sample is under the ground, so the boom would collapse onto the walker.

### Road tunnels on `main`

- **In the world.** The alignment (`src/world/networks/alignment.ts`) marks each point of a road with a structure: corridor, arches, tunnel or bridge. A point whose design would cut more than 30 m into the ground (`TUNNEL_CUT`) is tunnel; a forced piece keeps a grade of 25% (`TUNNEL_GRADE`) and tunnels where its ground climbs steeper. Seeds 1983, 4 and 7 have 221, 164 and 83 tunnels of 118, 141 and 45 km, the longest 11.2, 16.0 and 6.7 km (WP-2.2c), so 166 to 442 portals per world.
- **No edit.** `alignmentCorridors` gives tunnel runs no corridor edit; the terrain over a tunnel is untouched. The corridor before a portal ends in a cutting 30 m deep, and since a corridor's distance is measured to its nearest segment, the cutting ends in a rounded head: the formation runs on for its half-width past the last point (7 m for a main road, 4.5 m for a local road), then the cut face rises at 1 : 1 to the hill.
- **Drawing.** `infraScene.ts` draws no road where a tunnel carries it ("tunnels carry it underground"); the style guide says tunnels draw nothing between their portals and budgets a portal at 100–200 triangles with no model. WP-2.2d was split on 2026-11-30: its bridges and causeways are signed off, and the carved tunnels became WP-2.2e (below).
- **Walking.** A walker who follows the road reaches the head of the cutting and, since the 45° cut face is under the controller's 50° limit, climbs it and walks over the hill. No one can enter a tunnel today.

### Light, weather and post

- **Light.** `PlanetLighting` gives every material sunlight after the air, the clouds and the terrain's shadow, plus sky irradiance on an upward-facing surface; there is no occlusion of the sky by nearby geometry. The terrain shadow (`terrainShadow.ts`) is a field of shadow heights over the ground, baked from tile heights: it knows nothing of a volume under the surface. Exposure is fixed by day, raised through twilight (`twilightGain`) and for surfaces at low sun (`surfaceExposure`), with no adaptation to a dark space.
- **Weather.** Precipitation draws particles from a world-fixed lattice around the camera (out to 12, 24 and 48 m) in the overlay scene; nothing keeps them out of an enclosed space. The height fog and the volumetrics are marched along view rays by depth.
- **Culling.** The quadtree culls by horizon and frustum. A camera under the surface still selects the finest tiles above it and draws the sky.

### WP-2.2e, in progress on its own branch

Niklas asked for the plan to be checked against the build in progress. WP-2.2e (carved tunnels, branch `claude/vigilant-bohr-26kl2c`, waiting on his review of its revision on 2026-11-30) already builds much of sections 1, 2 and 4 below for road tunnels:

- **The mask.** The terrain's fragment shader discards ground inside a tunnel's mouth (`RoadShading.tunnelHole`), in the depth pre-pass too. The test is a volume, not a footprint: within a mouth chord's span and half-width, above the floor less a meter and under the bore's profile, so the hill above the bore stays. Before each face, the walled cutting is opened between its walls. The chords ride after the roads' segments in the road tables' two storage buffers, since the terrain's fragment stage is at WebGPU's limit of eight, with per-tile lists at levels 6 to 8. `insideMouth` is the CPU twin. The discard sits in the one terrain material of every tile, behind a branch on the tile's count.
- **Entrances.** A carved portal (spec `tunnel-portal`) at each mouth, lining it 10 m deep, at the end of a walled cutting of 20 m whose dressed stone walls stand as high as the cutting is deep; mouth corridors grade the ground before each face (403 of 408 portals on seed 1983 within half a meter of their floor).
- **Interiors.** A bore of rough-hewn rings every 3 m along the design line, in chunks of up to 400 m built within 2.5 km of the camera, 10 to 11 triangles per meter; torches every 12 to 20 m; lit in its own shader by the nearest torches and, near the mouths, by the world's light fading over the first meters in. Trees, cover and buildings keep off the portals.
- **Open questions it records.** D-103 (open): a floor inside a tunnel for characters, recommending a layered query beside the height function, the same as section 3 here. D-104: tunnels may climb at 25%. Its own P-021, _delves_ (prioritized): a long tunnel may become a great dungeon, as the reference game's dwarven roads did; Niklas wants dungeons to form in long tunnels, taken up by the history and the director in their phases.

What WP-2.2e does not do, and this proposal adds: openings of other kinds (cave mouths, shafts, skylights, stairs down); the rule that a hole opens only where its interior is resident (its lists reach tiles at levels 6 to 8, about 12 km, and the bore is drawn within 2.5 km, so a mouth farther out may show what lies behind the hill); the layered ground (D-103), so no one can yet walk in; enclosure, exposure and the gating of sky, rain and fog; culling of the outdoors from inside; and every kind of cave and dungeon beyond the bore.

### What already fits

Pure, per-direction edits that every consumer evaluates alike; per-tile lists that bring a few vector features into the fragment shader; float64 origins and camera-relative placement (Rule 4); the per-node error and per-instance storage coming with CDLOD; a model kit built from JSON specs; the diorama grammar's site predicates over landform, rock and biome (P-016); and the zone tier on demand (D-069). An opening is one more pure edit, one more per-tile list and one more kit.

## Where the height field must open

A tunnel or a cave runs below the surface along nearly all of its length, and the height field over it stays as it is. The surface meets the interior only near an entrance, in the short wedge where the ground lies between the interior's floor and its crown. For a road tunnel, the section along the road at a portal reads:

```
 height                                       ......  the hill (height field)
   ↑                                    ......
   |   crown  - - - - - - - - - - - - ●- - - - - - - - - -  tunnel vault (mesh)
   |                            ......    cut face, 1 : 1
   |   floor  ═════════════════●══════════════════════════  road, then tunnel floor
   |           formation       |<- opening ->|
   +──────────────────────────────────────────────────────→  along the road
```

With a 6 m clearance and the 1 : 1 cut face, the wedge is about 6 m long; across the road it is the tunnel's width. A main road's opening is therefore about 16 by 8 m, a local road's about 11 by 8 m: about a hundred square meters per portal, 166 to 442 portals per world. A cave mouth in a cliff is the same case; a sinkhole, a lava tube's skylight or a stair down into a crypt is the horizontal case, whose opening is the shaft's footprint. In every case the hole is small, local and known in advance. That makes a mask attractive and a volumetric terrain unnecessary.

## Options

### A. A hole mask, discarded per fragment (the approach under evaluation)

Openings are analytic footprints in the edit system; the terrain's fragment shader discards fragments inside an open footprint; an entrance mesh covers the seam; collision reads the same footprints. WP-2.2e has already taken this route for tunnel mouths (above). Unity's terrain holes (since 2019.3) and Unreal's landscape visibility layer work this way, with colliders that honor the mask. World of Warcraft's map chunks carry a small bit mask of holes, each a fraction of a chunk's grid, and a separate model (a cave mouth, a mine entrance) stands over each hole; its holes follow the vertex grid, which is why its entrance models are large.

- **For:** the hole's edge is exact at any level of detail and any vertex spacing, since the test runs per fragment in world space; it needs no change to the vertices, so it carries from today's meshes to CDLOD unchanged; it is a pure function, so the walker, trees and the GPU agree; cost falls only on the few tiles that hold an opening.
- **Against:** a shader that discards loses early depth testing on many GPUs, so the opening test must live in a separate pipeline for the tiles that need it; the depth pre-pass and the shaded pass must discard alike (D-099 shows what a disagreement looks like); at coarse levels the drawn surface lies meters off the true one, so the hole cuts it where it is drawn, and the entrance mesh must cover the difference.

### B. A notch edit, no hole

An edit pushes the terrain below the interior's floor inside the footprint, so the floor mesh covers it and the entrance mesh closes the walls; nothing is discarded.

- **For:** no shader change; a normal edit through the one height function.
- **Against:** a height field cannot step down vertically, so the notch smears over a facet or more: at 24 m facets a crater of tens of meters around every portal, visible from afar and wider than any portal model. Workable only at 3 m facets (WP-2.14), and even then the walls of the notch show as slopes.

### C. Holes in the mesh

Remove the triangles inside the footprint when a tile is built, or, under CDLOD, collapse the vertices inside it in the vertex shader.

- **For:** no discard.
- **Against:** the hole follows the grid: 24 m steps today, 3 m at level 12, and a different shape at every level, so it changes as the camera moves. The shared CDLOD grid would need per-node index buffers or a vertex kill that leaves ragged edges.

### D. A stencil cut in screen space

The entrance mesh writes a stencil mask, and the terrain is not drawn where it is set.

- **Against:** a stencil knows no depth, so a hill in front of the portal is cut as well; it adds an ordering constraint to every pass, the pre-pass included. Rejected.

### Comparison

| Criterion                        | A. Fragment mask          | B. Notch edit  | C. Mesh holes    | D. Stencil |
| -------------------------------- | ------------------------- | -------------- | ---------------- | ---------- |
| Exact edge at every level        | yes                       | no (one facet) | no (grid steps)  | yes        |
| Works with CDLOD unchanged       | yes                       | yes            | no               | partly     |
| Seen correctly from afar         | yes, with a distance gate | crater visible | stepped          | no         |
| Collision from the same function | yes                       | yes            | yes              | no         |
| Cost                             | a few tiles, one pipeline | none           | per-node buffers | every pass |

Full voxel or signed-distance terrain is excluded by the question; bounded signed-distance fields inside a single cave appear below as an option for cave geometry, which is not the terrain.

## The design in detail

### 1. Openings: the mask

- **Record.** WP-2.2e's mouth chords and `insideMouth` become the general case: an `OpeningEdit` in `src/world/edits/` (so the headless game can read it, Rule 6) holds a center direction, a tangent frame (`localFrame`, `frame.ts`), half-extents across and along, a floor elevation and a roof profile. The test is a volume, as `tunnelHole`'s is: the ground is opened only between the floor and the roof, so the hill over a bore or a cave stays. Kinds: a bore's mouth (WP-2.2e's chords), a mouth in a slope, and a shaft in level ground (a sinkhole, a skylight, a stair down). `TerrainEdits.open(dir, h)` says whether a point falls inside an open opening; `cover(dir)` returns full bareness inside it and a margin around it, so trees, cover, props and the canopy shell stay out by the mechanism roads use.
- **Lists.** As WP-2.2e's mouths do, each tile (under CDLOD, each instance) gets a range into an openings list, carried in the road tables' buffers while the fragment stage is at its limit; a tile holds zero to two. WP-2.2e tests a float32 planet-centered position, about 5 cm off at R = 500 km, which the collar covers; the tile's local frame is the refinement if a seam shows.
- **A second pipeline, if the benchmark asks for one.** WP-2.2e puts the discard in every tile's material behind a branch, in both passes from the same node graph so both round alike. A shader that may discard can lose early depth testing on some GPUs for every tile it draws; the benchmark on the G14 decides whether tiles with openings move to a variant of their own.
- **Open only when plugged.** An opening is open only when its entrance mesh and the plug behind it are resident, as a tile splits only when its children are ready: a flag per opening that the interior's layer sets. The plug is the interior's first chunk (WP-2.2e's bore within 2.5 km) or the entrance model's own throat, a short, closed, dark sleeve a few meters deep. No frame therefore shows the sky through a hole.
- **Open only where the surface is accurate.** The hole is cut in the surface as drawn, which at a coarse node lies off the true surface by up to the node's geometric error, and the morph moves it within that bound. The entrance model carries a collar that reaches into the ground and up the slope by a margin (about 1.5 m); an opening is open only where the drawn node's error is below it. CDLOD's per-node error (D-094) gives that bound; today's error is a fixed 5% of the vertex spacing, not a measurement, and a 24 m facet across a 30 m cutting lies meters off the true surface. With 3 m facets (WP-2.14) and a 2 px threshold the bound holds out to several hundred meters. Beyond it the opening is closed and the entrance model draws its mouth as a dark recess in front of the slope; at that distance the two look the same, so the change cannot be seen.
- **Cheap edits that help.** A headwall: over the last few meters before a portal the corridor's cut bank steepens (from 1 : 1 toward 1 : 0.25 in rock), which shortens the wedge and so the opening. Under the facets of WP-2.14 it also gives the portal a face to stand in.

### 2. Entrance meshes

Every entrance is a model from the kit, built from JSON specs under `src/data/models/` within the style guide's class budgets: a carved gate with a vaulted porch for road tunnels (the facade at the head of the 30 m cutting, the porch running back until the slope covers the crown); a ragged rock arch for natural caves, in the rock's lithology colors; a timbered adit for mines; a stair house or a broken slab for crypts and barrows; a rim of fallen blocks for sinkholes and skylights. Each has three parts: the visible frame, the collar (hidden by the ground where the surface is accurate, showing as rock where it is not) and the throat (the plug). WP-2.2e's carved portal and walled cutting are the first entrance kit: the cutting's walls are its collar, standing a meter into the ground, and the bore's first chunk its throat.

### 3. The layered ground

The controller's single height per direction becomes a set of surfaces, each a partial height function over its own domain: the terrain, defined everywhere except inside open openings; a tunnel floor, defined within its half-width of the tunnel's plan; a cave or dungeon level, defined on its floor plan. Three queries replace `height(d)`:

- **Floor:** the highest surface at or below the feet plus the step height, over every domain that contains the direction.
- **Ceiling:** the lowest ceiling above the feet; a move is refused where it falls below head height.
- **Walls:** a move is refused where the floor ahead leaves every domain at the body's height, as today it is refused where the ground rises too steeply.

Each layer stays a height field (2.5D), so the controller's rules, slope and step and fall, keep their meaning on every layer. A tunnel's floor is the corridor's own function without banks: the design elevation at the nearest point of the plan, within its half-width, and the crown at a fixed clearance above it, so a tunnel needs no new geometry for collision. The chase camera pulls in against ceilings and walls as it does against the ground; the free camera passes through them while its collision is off (D-096). Line of sight inside an interior traces its floor plan, and across a portal it joins the outdoor test at the portal's quad.

Rule 6 lets `game` import only `world/graph/` and `world/edits/`, so the layered ground lives in `src/world/edits/` beside the one height function, and the interiors' records in the graph. Rule 12 then reads: everything that asks where the ground is goes through one ground function, the height function plus openings and interior layers.

### 4. Interiors: geometry and streaming

- **Placement.** Interiors lie in place, at their true coordinates under the terrain, with float64 origins per chunk (Rule 4). A **cover rule** keeps every ceiling a few meters below the surface over it (about 6 m, a tuning value), checked through the height function, except within the porch of an entrance.
- **Road tunnels.** Built by WP-2.2e: rough-hewn rings every 3 m along the design line, torches every 12 to 20 m, chunks of up to 400 m within 2.5 km of the camera; an 8.4 km tunnel is about 87 thousand triangles in 21 chunks. A delve (P-021 on WP-2.2e's branch) grows built interiors off a long bore through side gates.
- **Built interiors** (crypts, mines, halls, barrows, cisterns): modules on a grid of 3 to 4 m cells per level (floor, wall, arch, pillar, stair, door, niche), assembled per layout like the bridge kit.
- **Natural caves:** passages and chambers as a bounded signed-distance field per cave, made of capsules along passages and ellipsoids at chambers with seeded noise, meshed on a worker by surface nets at about 1.5 m cells, which gives flat facets in the style of the terrain. The floor plan for collision comes from the same field (the first floor below each cell, per level). This is volumetric only inside one cave's bounds and never touches the terrain.
- **Culling by cells and portals.** Each interior is a set of cells joined by portals, and the outdoors is one more cell (Teller and Séquin 1991; Luebke and Georges 1995). From inside, the renderer traverses only the cells seen through portals in view; the terrain, trees, sky, clouds and precipitation are drawn only through a visible entrance, clipped to its screen rectangle. Deep in a tunnel, then, the frame draws a few chunks of rock and nothing of the world above, which pays for the torches.

### 5. Indoor light and the transition

- **Portal light, baked.** WP-2.2e shades a bore as the world outside its faces and fades the world's light over the first meters in. This extends it: each interior vertex carries two values computed when its chunk is built: its view of the entrance apertures (the form factor of the portal quads from the vertex, by Lambert's formula for a polygon, for vertices that see a portal past the interior's own walls) and a bounce term that falls off with the path distance to the nearest entrance (exp(−s / λ), λ about the passage's width). At draw time both multiply the outdoor light at the entrance (sun and sky from `PlanetLighting` there, as uniforms per interior), so a cave mouth is bright at noon, gold at dusk and dark at night, and lightning flashes at the mouth.
- **Sun through the mouth.** A fragment tests the ray toward the sun against the few entrance quads of its chunk; where it passes and the terrain shadow lights the entrance, the fragment takes direct sun. An east-facing cave gets a patch of morning sun that walks across its floor.
- **Local lights.** Torches and braziers are baked into vertex light with a flicker gain from a uniform; glowing crystals and fungi are emissive; the player's lamp is one dynamic point light (D-074 already lights grottos by it). From outside, a gate's torches join the light points the terrain already draws, so a carved gate glows at night from afar.
- **What the sky does not reach.** Interior materials take no sky irradiance and no terrain shadow; nothing but the portal terms brings outdoor light in. As a safety net, while the camera is inside, the frame clears to the interior's dark rock color instead of drawing the sky, except within the screen rectangles of visible entrances, so a crack in a mesh reads as rock, not as sky.
- **Enclosure.** A scalar E at the camera, from 0 outdoors to 1 a few tens of meters inside, computed from the interior's path distance to its entrances. It drives exposure adaptation toward an indoor gain of about +3 stops (eased over about 1.5 s going in and 0.4 s coming out; tuning values), the height fog and wind audio fading out, reverb, and the grade toward the interior's palette (a set dresser's lever, D-060). Looking out, the mouth blooms bright; looking in from the sun, it is dark. Both follow from exposure, with no special case.
- **Weather.** Precipitation particles inside an interior's volume (its capsules and cell boxes near the camera, as uniforms) are discarded; rain keeps falling beyond the mouth.

### 6. Generating caves and dungeons

Every underground space has a reason the player can find (pillar 1). The kinds, where they come from and what shapes them:

| Kind                      | Layer that makes it        | Where (site predicate)                                            | Shape                                                                          | Entrances                                                                  |
| ------------------------- | -------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| Road tunnel               | world (alignment, exists)  | where a road would cut over 30 m or climb over 25%                | swept profile along the plan                                                   | two portals; side gates to halls and delves                                |
| Grotto, den               | zone tier (diorama, D-074) | steep slope or cliff in competent rock                            | one chamber up to about 20 m                                                   | one mouth                                                                  |
| Solution cave             | world (candidates)         | karst platform province, limestone, a valley cut into it          | passages on bedding levels at former valley floors, along two joint directions | where a level meets a valley wall; sinkholes; a spring at the lowest level |
| Lava tube                 | world (candidates)         | volcanic arc or hotspot, basalt, downslope of a vent              | one sinuous tube down the old flow, chambers at bends                          | skylights where the roof fell; the ends                                    |
| Sea cave                  | world (candidates)         | cliffed coast of hard rock                                        | a short passage and chamber at sea level                                       | one mouth at the waterline                                                 |
| Mine                      | history (phase 3)          | a people mined there; veins in granite, schist or the like        | adit, drifts along the vein, chambers, levels joined by shafts                 | adit with a spoil heap                                                     |
| Crypt, catacomb           | history                    | under a temple or a ruined city                                   | galleries of niches on a grid (sealed niches and urns, no bodies: D-073)       | a stair inside a building or ruin                                          |
| Barrow                    | history                    | a culture's burial ground; a mound is a director's pad            | a passage and one to three chambers                                            | a stone-framed door in the mound                                           |
| Hall of a mountain people | history                    | under the ranges where a people lived; off the long road tunnels  | carved halls, stairs and galleries on several levels                           | gates on the surface; side gates in tunnels                                |
| An aspect's depth         | director (phase 9)         | where a shard lies: a drowned basin, a volcanic range (Section 6) | a built or natural layout under the aspect's look                              | one, chosen for drama                                                      |

The halls are a link worth keeping, and P-021 (_delves_, on WP-2.2e's branch) has already asked for it: the carved road tunnels were cut by someone, and a side gate in a 16 km tunnel that opens on a forgotten hall is discovery of the kind pillar 4 asks for, with no hole in the terrain at all (a portal between two interiors).

**The pipeline**, deterministic from `rng(seed, "underground").fork(siteId)` (Rule 5):

1. **Candidates** (world layer, unsteered, Rule 10). From the landform and rock layers (Rule 13): per karst cell, a cave's likelihood by limestone and relief, its passage levels at the elevations of present and former valley floors (Palmer 1991: limestone caves grow along the water table, so their levels record the valley's incision), and its outcrops, where a level's elevation meets a slope steep enough for a mouth. Lava tubes from vents and the slope below them; sea caves from cliffed coasts. Candidates are compact records in the graph, as wonder candidates are, since quests query them (Rule 9).
2. **Choice.** The landmark placer and the diorama maker choose among candidates and history traces for each zone's brief (D-064, D-071); the director may add an entrance where a brief needs one, as a bounded nudge: a pad and an opening through the edit system (D-045).
3. **A graph of tasks.** From the brief (level band, length in minutes, number of encounters, a boss, keys and locks, rewards, story hooks), an abstract graph of what the player does, in the manner of Dormans (2010): first the tasks, then the space. A cycle that returns the player near the entrance after the boss (Dormans's cyclic generation in _Unexplored_, 2017) spares the walk back.
4. **Embedding.** The task graph is laid onto the site's physical skeleton: the joint lattice of a karst level, the tube's centerline, a vein, a grid under a temple. Constraints: the cover rule against the height function; no space below sea level unless it is a flooded kind; a margin from other interiors, or a deliberate portal into them; the site's bounding cap.
5. **Geometry and dressing.** The kit for built kinds, the field for natural ones; torches and props from the diorama grammar's parts; baked light.
6. **Records and saves.** A layout is a pure function of the seed, the site and the brief, regenerated on demand and never stored; the save keeps only state changes (doors opened, rooms cleared, items taken) keyed by site and room index, as dioramas do (P-009, D-047).

**An example.** The Kessar Woods' karst plateau, band 14–16, mood eerie; the history record holds a sect that hid from a war. Candidates show two bedding levels outcropping on the east wall of the Brann valley, at 860 m and 820 m. The upper level's mouth, half hidden in beech, becomes the entrance; the generator lays a gallery along the joints with three chambers, a shaft down to the lower level, the sect's shrine as the boss room, and the lower level running out to the spring that feeds the Brann, which is the shortcut home. A player who finds the spring first sees a dark slot above the water and cold air flowing out: the same cave, entered from below.

### 7. The director, quests and encounters

- **Sites in the graph.** An underground site is a planning object: kind, entrances (direction, facing, elevation, kind), bounding cap, depth range, size, level band, state and its link to the history record. Quests query sites as they query settlements (D-061); the layout stays in the zone tier, computed when the player comes within a zone's width (D-069).
- **Bands and briefs.** A site takes its zone's band, shifted up with depth as dioramas shift with distance from the roads (D-063), so the deep levels are the hard ones. The brief sets mood, length and story role; P-007's brief gains an underground budget (count and size of sites per zone).
- **Encounters** (phase 5). The encounter designer fills each room's threat slots from the mob families of the biome and of the dark (D-063); mobs path on the floor plan's graph and see along it.
- **Quests** (phase 6). Hooks bind like a diorama's (owner, event, item, threat, link): the item at the deepest room, the miner who did not come back, the sealed door whose key lies in another zone, the cave whose far end is the only way past a pass in winter. A through-cave or a side gate can be a secret road, so knowledge of the world shortens travel (Section 10).
- **The god** (phase 9). An aspect of the deep or of fire may lie at the bottom of a site the region's history has circled for centuries.

### 8. The map

Part II of the style guide gains three things: road stretches in tunnels drawn dashed between their portals; entrance glyphs, drawn once discovered; and later, floor plans of explored levels in the map's own hand, uncovered as walked, as the reference games show a dungeon's map.

## Recommendation

**Option A, the fragment mask, with entrance models that carry a collar and a throat, the layered ground for collision, interiors in place under the terrain, and light that enters only through the entrances.** It is the one option whose hole is exact at every level of detail and survives the change to CDLOD without rework, and the geometry is on its side: openings are small, few and known in advance, and WP-2.2e has shown it working for tunnel mouths in both terrain passes. The two safety rules, open only when plugged and open only where the drawn surface is within the collar, make it robust to streaming and to coarse levels. Natural caves use a bounded field per cave; built spaces use a kit on a grid; neither touches the terrain.

WP-2.2e stands as built: its mask, portals, cuttings and bores are the first instance of this design. What follows generalizes them after CDLOD and the fine levels, so the general mask is written once against CDLOD's per-instance storage and per-node error (WP-2.13) and fitted against 3 m facets (WP-2.14); and before movement tuning (WP-2.24), so the walk through a tunnel is tuned with the rest.

### Work packages

Ids WP-2.35 to WP-2.37, since another branch's proposal has taken WP-2.29 to WP-2.34. In the run order: WP-2.35 and WP-2.36 after WP-2.14 and before WP-2.24; WP-2.37 before WP-2.7, whose grotto and den use it.

1. **WP-2.35 Openings for every kind, and the layered ground.** WP-2.2e's mouths generalized into `OpeningEdit` in `src/world/edits/` with its CPU twin and cover; mouths in slopes and shafts in level ground; the two rules (plugged, accurate); the layered ground (floor, ceiling, walls; D-103's recommendation) in `src/world/edits/` for the controller, with the chase camera's pull-in against ceilings and walls; road tunnels walkable; Rule 12 in `CLAUDE.md` restated as one ground function in the same commit. _Done when:_ the walker crosses seed 1983's longest tunnel (11.15 km) end to end on its floor; renders from 30 m, 300 m and 3 km show every kind of opening with nothing behind it but its interior (the crack check counts magenta through an opening as a crack, target zero); a unit test agrees with a GPU test on which samples the mask removes; the G14 benchmark shows the discard's cost, and if the walk's or the gorge's GPU time rose more than 2% since WP-2.2e, tiles with openings draw in a pipeline of their own.
2. **WP-2.36 Indoor light and the transition.** Portal light and bounce baked per vertex, extending WP-2.2e's fade at the mouths; the sun through the mouth; exposure adaptation by enclosure; fog, precipitation and wind gated; the dark clear; culling by cells and portals. _Done when:_ a render sequence walking into a tunnel at noon, at dusk, at night and in rain shows the light carry, no sky and no rain inside; the GPU time 200 m inside a tunnel is under half of the walk path's; Niklas signs off the look.
3. **WP-2.37 Natural caves as contained shapes.** The bounded field per cave (capsules and ellipsoids with seeded noise), meshed by surface nets on a worker at about 1.5 m, its floor plan for the layered ground, an opening for its mouth, light from section 5; the grotto and the den of D-074 as its first users, a mouth and one to three chambers. _Done when:_ renders of a grotto in limestone, a den in granite and a sea cave read as faceted rock in the terrain's style from outside and inside; every cave mesh is closed but for its mouths (a test); the walker walks in, around and out.

Later phases (entries for their phase descriptions in `docs/build-order.md`):

- **Phase 3:** the history record lists underground traces (mines, crypts, barrows, halls, cisterns) with an anchor and a kind.
- **Phase 4:** underground sites in the graph, delves among them (P-021 on WP-2.2e's branch): candidates from the physical layers, sites from history traces, the director's choice and bands, the cover rule, entrance glyphs. Then layouts: the task graph from a brief, the embedding, the built kit, natural caves by field and surface nets, collision from both, and a preview tool that draws plans and renders each kind. _Done when_ (for the pair): plan drawings of every kind on three seeds; every layout connected and within the cover rule; a headless walk reaches each layout's deepest room from its entrance.
- **Phase 5:** encounters in rooms; mobs on the floor plan; line of sight inside.
- **Phase 6:** quests bound to sites; states in the save.
- **Phase 9:** the aspects' depths.

### Budgets

| Part                                            | Budget                          |
| ----------------------------------------------- | ------------------------------- |
| Terrain instances drawn with the holed pipeline | at most 8                       |
| Openings tested per fragment                    | at most 2 (4 in the worst tile) |
| Interior triangles resident                     | at most 150 thousand            |
| Interior draws                                  | at most 30                      |
| GPU time deep inside (no entrance in view)      | under half of the walk path's   |
| Entrance model (frame, collar, throat)          | 200 to 1,500 triangles          |

## Decision

Niklas, 2026-11-30, after the plan was checked against WP-2.2e: accepted. Recorded in `docs/decision-log.md` as D-110 to D-115 (ids chosen past those that parallel branches have taken):

1. **D-110.** Openings by a fragment-discard mask, for every kind; WP-2.2e's tunnel mouths are the first instance and stand as built. A hole opens only when its interior is resident and where the drawn surface lies within the entrance's collar.
2. **D-111.** The layered ground: one ground function in `src/world/edits/` (the height function, openings and interior layers), which answers D-103 on WP-2.2e's branch with its own recommendation.
3. **D-112.** Interiors lie in place under the terrain, entered without a load; a separate space behind a transition only for what is not physical (an aspect's realm) or cannot meet the cover rule.
4. **D-113.** Natural caves are contained 3D shapes, one bounded field per cave meshed into facets, never part of the terrain; built spaces come from a kit on a grid. The grotto of D-074 becomes the smallest natural cave, behind a real opening.
5. **D-114.** Light enters an interior only through its entrances; exposure adapts to the enclosure; sky, rain and fog stay outside; the outdoors is drawn from inside only through a visible entrance.
6. **D-115.** WP-2.35 to WP-2.37 in phase 2 at the places above; caves, dungeons and delves as underground sites from geology and history in phase 4, with encounters in phase 5, quests in phase 6 and the aspects' depths in phase 9.

## References

- Filip Strugar, _Continuous Distance-Dependent Level of Detail for Rendering Heightmaps_, Journal of Graphics, GPU and Game Tools, 2009.
- Seth Teller and Carlo Séquin, _Visibility Preprocessing for Interactive Walkthroughs_, SIGGRAPH 1991.
- David Luebke and Chris Georges, _Portals and Mirrors: Simple, Fast Evaluation of Potentially Visible Sets_, Symposium on Interactive 3D Graphics, 1995.
- Daniel Baum, Holly Rushmeier and James Winget, _Improving Radiosity Solutions Through the Use of Analytically Determined Form-Factors_, SIGGRAPH 1989 (Lambert's formula for a polygon).
- Sarah Gibson, _Constrained Elastic Surface Nets_, MICCAI 1998.
- Joris Dormans, _Adventures in Level Design_, Workshop on Procedural Content Generation in Games, 2010; and the cyclic generation of _Unexplored_ (Ludomancy, 2017).
- Arthur Palmer, _Origin and Morphology of Limestone Caves_, journal of the Geological Society of America, vol. 103, pp. 1–21, 1991.
- Unity, Terrain holes (2019.3); Unreal Engine, Landscape visibility tool; World of Warcraft's map chunk hole masks (community format documentation).
