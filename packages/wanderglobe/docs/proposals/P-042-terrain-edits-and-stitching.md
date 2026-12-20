# P-042: Terrain edits and stitching

Status: done (2026-12-18, WP-2.99 signed off, D-732: closed with its failing checks as known gaps; D-490 to D-511 hold, 2026-12-11; WP-2.91 to WP-2.99)
Date: 2026-12-11
Origin: Niklas, 2026-12-11
Phase: 2 (before phase 3: the edit stack, the roads' classes and profiles, the cutters and the stitching), 3 (the history sets a road's age and builders), 4 (the director's nudges are operators, D-045), 6 (dungeon entrances are cutters)

Follow-up: P-043, terrain deformation brushes (2026-12-12), adds operators that move the ground (layer 0 of the stack) and detail retention on strict edits.

## Question

Two defects show at the tunnels of seed 1983. Gaps open around the ramps, where the terrain meets a portal's geometry, and roads near some tunnels rise into steep spikes. Both have the same cause: several systems edit the terrain on their own, each with its own rule, and nothing states what their sum must satisfy. The corridors blend by priority, the mouths' terraform cuts after them, the bores' hold raises before that, the openings discard fragments in a box, and the portal kit builds its rim from analytic positions that no terrain vertex shares. Each was right for the case it was built for; together they fail where they overlap.

This proposal defines the shared abstraction and its invariants, so later work (footpaths, streams, fields, caves, the director's nudges) follows one model:

1. How do the roads, tunnels, bridges, settlements and other features edit the ground today, when, and where do the gaps and spikes come from? (the audit)
2. What is one model of a terrain edit: footprint, target, blend and falloff, in one ordered stack?
3. How do cuts and earthworks look natural, expose rock as natural slopes do, and follow the local rock?
4. How do roads stay winding and epic yet buildable, per class?
5. How do openings and structures meet the terrain without a gap at any level of detail?
6. What is checked on every generated world?

## What the code has today: the audit

The figures are seed 1983 at generator 21, with WP-2.89 (tunnel sooner, signed off and merged the same day; generator 22 on its branch, 23 on `main`) where it changes them; file references are to `main` before that merge, or to WP-2.89's branch where marked _(2.89)_.

### Who edits the ground

Everything that changes the terrain beyond the tile kernel's own synthesis goes through `src/world/edits/` (Rule 12, D-111). That part of the design holds: there is one height function, a CPU twin (D-079) and a WGSL twin in the detail kernel, bounded against each other at a centimeter. What is missing is a common operator: each kind has its own formula and its own place in a hand-written order.

| Editor                            | Operator today                                                                                                                                                | Footprint                                                                                                            | Combination                                                                                                                                             | Where                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Road corridors                    | `clamp(h, z − e/fillRun, z + e/cutRun)` beyond the formation, the design `z` of the nearest segment on it; weight 1 to `reach − fade`, then a smoothstep to 0 | Polyline, half-width per class (7, 4.5, 3.5, 2.5 m), `reach = hw + 1.5·deep + 12` from the run's deepest cut or fill | Weighted mean over corridors, weight `4^priority` (main 4, local 2, mountain road 1, track 0), divided by `max(Σ p·w, top)` (`terrainEdits.ts:248–260`) | `corridor.ts`, `terrainEdits.ts` |
| Tunnel mouth cone                 | A corridor at priority 8, 30 m out from the apex on the road's design, bank 14 m, fade 6 m (`MOUTH`, _(2.89)_ `alignments.ts:164`)                            | As a corridor                                                                                                        | In the corridors' weighted mean                                                                                                                         | `alignments.ts`                  |
| Protected channels                | Undoes any corridor raise inside a carved river channel                                                                                                       | Channel segments                                                                                                     | After the corridors                                                                                                                                     | `channels.ts`                    |
| Bores' rock hold _(2.89, D-476)_  | A pure raise to floor + crown + 8 m, level across the bore                                                                                                    | Capsule round the bore line, hw + 6 m, lateral fade 18 m, 60 m ramp from each face                                   | After the channels                                                                                                                                      | `boreHold.ts`                    |
| Mouths' terraform _(2.89, D-475)_ | A pure cut under an anisotropic cap, 1 : 1 on the axis easing to 1 : 4 across                                                                                 | Up to 40 m past the bench across                                                                                     | After the holds                                                                                                                                         | `mouth.ts`                       |
| Pads                              | Blend to a fixed elevation with a smootherstep margin                                                                                                         | Rectangle                                                                                                            | Last; the first pad wins; `terrainEditsFor` gives a world none yet (`assemble.ts:23–30`)                                                                | `pad.ts`                         |
| Openings                          | No height edit: a fragment discard inside chord volumes (D-110, D-260)                                                                                        | Chords: two floor points, a half-width and a roof                                                                    | Independent of the height function                                                                                                                      | `openings.ts`, `roadShading.ts`  |
| Wonders                           | Shapes inside the tile kernel, only sited in `edits/`                                                                                                         | Disc                                                                                                                 | In the synthesis                                                                                                                                        | `wonders.ts`, the tile kernel    |
| Settlements, bridges              | No edit: buildings stand on the ground or on plinths; bridge piers stop at a sampled height (P-036, option 4)                                                 | —                                                                                                                    | —                                                                                                                                                       | `settlements/`, `bridgeKit.ts`   |

### Baked or applied at runtime

Only the alignment record is stored: for every road point its offset, design elevation, ground, structure code and class, thinned to 1 m in plan and 0.25 m in profile (`alignments.ts:26–123`). At load the app rebuilds the corridors, mouths and holds from it (_(2.89)_ `main.ts:1206–1211`), and every tile applies them as it is synthesized: on the CPU through `TerrainEdits.forTile` (meshes of `?cdlod=0`, ground cover, the grass carpet), on the GPU per vertex in the detail kernel (`detailKernel.ts:416, 540`) for edited tiles of level 5 and finer (`CORRIDOR_MIN_LEVEL`), and in `HeightService` over the 1.5 km global grid. The roads are painted by the terrain shader onto the edited ground, so any fault of the edits on a formation is a fault of the road. The design of an edit is thus decided at generation; its composition is decided at runtime, in every tile, by the order of statements in `applyTo`.

### Tunnel portals and ramps

A tunnel's mouth is three things that never share a vertex: the ground the edits shape, a hole discarded out of that ground, and the kit's geometry, built analytically from the tunnel record.

- **The hole** is a fragment discard in the terrain shader (`openMouths`, `terrainRenderer.ts:1513–1526`, calling `openingHole` in `roadShading.ts:303–340`), in the color pass and the depth pre-pass, at true scale only. No triangle is removed and nothing is triangulated again, at the bake or in the tile synthesis; the mesh kernel, the detail kernel, `tileMesh`, `cutGrid` and `lodCut` know nothing of holes. The volumes are D-260's chords (`openings.ts`): a passage grown by `OPENING.margin` (0.3 m) where the roof is positive, a box from 0.02 m over the floor where it is negative. Per-tile lists exist at levels 6 to 8 (`MOUTH_LEVELS`); finer tiles use their level-8 ancestor's list.
- **The discard volumes per mouth** (`tunnelMouthSegments`, `tunnels.ts:440–495`): cutting boxes along the mouth's approach, `hw + 0.3` m to either side of the line (the throat, D-456), not the formation's width, stopping where the cut is shallower than 1.5 m; and passage chords 15 m into the hill.
- **The kit** (`tunnelKit.ts`, `tunnelLayer.ts`) never asks the height function. The portal is a 10 m deep block whose jambs reach 1 m below the floor (`tunnel-portal.json`, placed by `portalPlacement`, `tunnelKit.ts:457–474`); the cutting's floor is one quad per 4 m at the floor + 0.05 m, as wide as the mouth's formation, with no skirt and, since D-456, no walls (`:1007–1067`); the bore's first rings stand 0.12 m outside the lining (D-463). The bore's material is double-sided, the terrain's front-sided.
- **What hides the seams today** is a set of overlaps: the jambs 1 m into the ground, the paving 3 cm over the box's floor, the passage chords set so the grown discard lands on the bore's width, a 2% overlap of the chords, and the throat's margin. The principles rule these out as the means of closing a gap (D-499).

### Level of detail round edited areas

Corridor edits apply from level 5 (`CORRIDOR_MIN_LEVEL`), so at every level drawn near a road, per grid vertex, with the surface linear between vertices; vertex spacing is about 192, 96, 48, 24, 12, 6 and 3 m at levels 6 to 12. The CDLOD morph moves odd vertices toward the midpoint of their parent's even ones (`terrainInputs.ts:380–395`), so a crease of an edit (the formation's edge, a bank's crest, the cone's end) is drawn wherever the nearest vertices happen to fall, and drifts as the camera moves. The hole does not follow the level: the discard volume is fixed in space at every level. The collar's rule (`updateOpenings`, `:1593–1640`, D-261) keeps a passage closed until the drawn ground is within 1.5 m of the true one, but the cutting boxes are exempt (`:1636`): they open whenever the portal is drawn, from level 6 on. And the drawn error the rule measures (`drawnError`, `:1557–1584`) counts the relief's error, not how coarsely a level samples the edits' creases.

### Rock on steep slopes

Rock is decided per vertex from a slope that already includes every height edit, so the source data does not paint a steep edited face as grass. The weaknesses lie in sampling and in the other layers.

- **The slope.** The rock decision reads `inputs.slope`, a physical gradient (m/m, no exaggeration, no render detail) taken by central differences one tile sample apart from heights with `editHeight` applied (`detailKernel.ts:526–544`; the CPU twin `tileMesh.ts:911–917`), interpolated linearly across each triangle and never morphed. Lighting reads the smooth normal (D-226) instead. Rock comes in where the steepness plus noise × 0.15 passes 0.52, about 27° (`rockCover`, `landShading.ts:789–802`); warm, wet ground lifts the threshold by up to 0.45, the ice sheet by 0.32, ground where plants grow by 0.12, and a ring of scree about 5 m wide softens the edge.
- **Which rock.** The detail kernel writes each vertex's strata word from the edited height (`detailKernel.ts:661`), and `RockPaint` shades it from `ROCK_SHADES` (`rockPaint.ts:160–181`). A cut therefore already shows the rock at its own depth, a useful property this proposal keeps. The rock profiles' `faceDeg` and `talus` (`geology/rocks.ts:124–145`) are read nowhere in `src/render`: every rock is exposed at the same angle.
- **Sampling.** Vertex spacing is 3 m at level 12, 24 m at level 9 and 48 m at level 8. A bank narrower than the spacing is caught only where a vertex lands on it, so at middle distance it comes and goes with the level of detail (inferred, not rendered).
- **Climate.** Cut banks are 1 : 1 (steepness 1.0), fill banks 1 : 1.5 (0.67). In dry or cold land both pass 0.52 and read as rock or scree, even an earth fill; in warm, wet land the threshold rises to about 1.09, and a 1 : 1 cut stays green (inferred).
- **Vegetation.** The grass carpet reads the edited slope and thins from 0.7 to 1.1 (`grassLayer.ts:871–875`): about 16% stands on a 1 : 1 cut. Bushes and stones read the level-9 triangles (24 m), so a narrow bank averages out. Trees read `forestCover`'s slope from the raw bake, ±24 m (`forestLayer.ts:421–482`), unedited: they keep off a road only by its clearing (half-width + 8 m) and off a mouth by its capsules (D-471), so trees and the canopy shell can stand on a deep cut bank more than 8 m from the road.
- **Bank materials.** Only causeway banks (fills deeper than 6 m) get a material of their own, dressed stone (`roadShading.ts:209–226`). `docs/visual-style.md` says embankments and cuttings are "a little lighter (fill) or darker (cut) than the ground beside them"; no code does this (a gap recorded in `TODO.md`).

### Why the gaps open

Most likely first; the code is verified, the sizes computed by hand from the constants, none rendered for this audit.

1. **The cone's end is level, the floor is graded.** A corridor's target past its last point is the design of that point (`segmentNearest` clamps to the segment, `corridor.ts:108–110`), so beyond the apex, the first tunnel point, the formation is flat. The face stands `foot` m further in (`tunnels.ts:188–190`; about 1.3 m on a local road, 3.9 m on a main road), and the kit's paving and the box's floor run from `tunnelFloor(face)` at the tunnel's own grade, up to 25%. At the face the ground and the floor therefore disagree by grade × foot, up to about 1 m on a main road. Where the bore falls inward, the formation stands above the paving: the box cuts it at `hw + 0.3`, and the strip of formation beside the box shows a vertical edge whose back faces are culled, so the sky shows through. Where the bore rises inward, the paving floats above the ground and its low banks. This fits the gap list's "two small pale wedges at the floor line by the jambs" and the steep portals' wedges (`portal6`, `portal7`). WP-2.89's terraform caps from the same apex floor and does not reconcile the two.
2. **Slits along the box's sides.** The box is narrower than the formation by 0.2 m on a local road and 1.2 m on a main road, and by nothing at the face. A facet that straddles the bank's 1 : 1 crease rises above the box's floor inside the box; the box discards that part, and the rest of the facet beyond the box's edge shows its culled underside. By hand, the worst slit is about 0.27 m (main) to 0.65 m (local) at level 12, about 1 m at level 11, meters at level 9 and coarser; the morph widens it. Since the cuttings ignore the collar, the slots open on 24 to 192 m leaves too, where the corridor's crease is hardly drawn. These are the "pale slivers along the road's edges" of `TODO.md`'s gaps.
3. **The box's top comes from the alignment's ground**, the centerline's `al.ground`, not the drawn ground; on coarse leaves the smeared banks inside the box can cross that plane, leaving lids with exposed undersides (read, not traced).
4. **Snow may lift the cutting's floor** (not verified): the road's segments are dropped inside cuttings (`infraScene.ts:298–340`), so the snow depth can raise the drawn floor by up to about 0.6 m within 400 to 1,200 m of the camera, and the box discards the lift beside a stepped, see-through edge.

Ruled out or minor: float32 positions (about 3 to 5 cm on the 500 km planet, the size of the floor's margins: a flicker, not a gap); the CPU and GPU twins (within 1 cm, the branch's mouth and hold included); the bores' hold (it ramps in over 60 m from a face, outside the 15 m openings); the passage chords' width.

All four come from one cause. The hole's boundary is a 3D volume tested per fragment, the ground's crease is linear between vertices that move with the level, and the kit's rim is analytic: three independent approximations of one curve, kept apart by margins of a few centimeters to a meter. A margin that closes one gap opens the next, as D-456 found when the box's width traded a slot for a sliver.

### Why the roads spike

The design profile cannot spike: `designProfile` (`alignment.ts:223–274`) projects a 200 m mean of the ground onto grade-bounded curves, smooths over 150 m and projects again, so |Δz| ≤ G·Δs everywhere. The spikes come from how the edits combine.

1. **The priority denominator suppresses the road at the mouth cone's edge** (verified, the main cause). `applyTo` divides by `max(Σ p·w, top)`, where `top` is the largest `4^priority` of any corridor whose weight is above zero, whatever that weight. Inside the mouth cone's 6 m fade its weight is small but `top` is 4⁸ = 65,536, so the road's own corridor (4² for a local road) contributes 16/65,536 of its pull and the ground returns to the raw hillside; where the cone's weight reaches exactly zero, the road's target returns at once. Beyond the cone's end, 30 m out along the road, the formation lies off the cone's polyline, so the cone's bank rises 1 : 1 from the end's design for 8 m, fades over 6 m to the raw hill, and drops to the road's design at `hw + 14`. On a road in cutting this is a hump as high as the cut is deep, 40 to 50 m before the portal; in fill it is a pit. Laterally the same switch draws D-472's "torn wedge" and "pale slivers". The same suppression acts wherever a higher-priority corridor's fade overlaps a lower one: at every junction of a main road and a local road.
2. **The bores' hold raises a level cap** (verified operator; magnitudes from D-476). After D-474 the bores' thin ends have about 12 m of cover, while the hold demands the floor + 14 m, so it fires along every eased bore; across a gully it builds a dam up to about 44 m high over a 20 m core and an 18 m fade. The cap is level across, so a bore along a hillside gains a berm on its downhill side. It runs after the channel hold, so it can raise ground inside a protected river channel, against Rule 12. A road leg within hw + 24 m of a bore line past the 60 m ramp, a switchback above a portal for one, is lifted to the cap (inferred).
3. **Banks that never meet the ground.** `reach` comes from the run's deepest cut or fill at the centerline. On a cross-slope steeper than the bank, the bank is still off the ground at `reach − fade`, and the 10 m fade becomes a lip or a cliff as high as the gap (verified formula).
4. **The nearest segment switches.** On a formation the target is the design of the nearest segment; between two legs of a switchback, on the line equidistant from both, the bank target jumps from `zA + e` to `zB − e/1.5`: a vertical step of about `Δz − 5e/3` (`corridor.ts:128–146`).
5. **Tunnel sooner reads only the climb ahead.** `steepestAhead` _(2.89)_ eases the cut threshold for positive slopes in the direction of travel only. A forced piece that descends its steep ground gets no easing, so it keeps its class grade with cuts up to 30 m and fills up to 25 m where it had 25% in the open before (verified asymmetry; the earthworks' size inferred).

All five are compositions without a stated invariant: none checks that the sum of the edits is continuous, bounded in slope or free of raises in a channel.

## The principles

Niklas set ten principles on 2026-12-11; D-490 to D-499 and D-501 record them and they hold. This section says what each means in this code base.

1. **Offline generation** (D-490). Every decision about the ground's shape is made in the generation and bake pipeline: which operators exist, their footprints, targets, shoulders and noise, the settle pass, the seams and the stitched patches. The runtime decides nothing and solves nothing; it loads the finished results and samples them. What "finished" means for a planet that is synthesized on demand is D-500 (open): the recommendation keeps the unedited ground procedural and bakes everything an edit touches.
2. **One edit stack** (D-491). Final ground = the base surface (after erosion, the tile synthesis and the render detail) followed by an ordered stack of operators. No system writes heights; corridors, mouths, holds, pads, channels and wonders become operators.
3. **Organic forms** (D-492). Smooth blends, rounded crests and toes, slopes that vary along their length, noise on shoulders and outlines, and a settle pass. An old road's earthworks are softer and grown over.
4. **Rock exposure** (D-493). Edited ground follows the natural ground's material rules, at every level of detail, with the rock from the rock function at the cut's own depth.
5. **Roads as saga** (D-494, D-495). Plan first (the existing router), then an optimized vertical profile, then structures by thresholds, per class; five classes.
6. **Ground-dependent carving** (D-496). The cut face, the fill slope and the dressing follow the rock or cover the cut passes through (P-040).
7. **No short tunnels** (D-497). Below a minimum covered length a road goes through the rock in an open cut or a gorge.
8. **Volumetric cutters** (D-498). Tunnels, caves and dungeon entrances are signed distance volumes; their intersection with the edited surface gives the hole and the seam curve.
9. **Stitching with identical vertices** (D-499). Every meeting of a mesh and the terrain declares a seam, and the bake inserts the seam's vertices into the terrain by constrained triangulation, the same vertices at every level, with no morph near them.
10. **Invariants** (D-501). Zero gaps, grades within class, no spikes, no green on steep edited faces; checked on every generated world, with debug views and a fixed screenshot set.

## The pipeline

The stages run in the world's worker after the global pass, each on its own random stream (Rule 5), each a pure function of the stages before it. Stages 2 to 8 are new or replace runtime work; every stage from 2 on is a function of the routes, their classes and their ages, so the history simulation (phase 3) can run them again over its own roads.

| #   | Stage                       | Reads                                                                       | Writes                                                                                                                  | Stream                      | Budget (reference laptop)         |
| --- | --------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------- | --------------------------------- |
| 0   | Erosion and the global pass | as today                                                                    | the eroded global grid, the rock record                                                                                 | as today                    | as today                          |
| 1   | Route planning (plan view)  | the graph, level-5 relief                                                   | routed polylines per link, class                                                                                        | `alignment` (as today)      | as today, about 100 s on the pool |
| 2   | Profile optimization        | plan, ground along it (level-6 samples), class                              | design elevation per point, vertical curves                                                                             | none (deterministic solve)  | 3 s on the pool                   |
| 3   | Structure classification    | profile, ground, rock column, class thresholds                              | per point: ground, cutting, gorge, embankment, causeway, arch bridge, rope bridge, tunnel, steps; tunnel and gorge runs | none                        | 0.5 s                             |
| 4   | Edit stack                  | every source's records (roads, structures, mouths, pads, channels, wonders) | the ordered operator list, flattened per level-6 tile; the settle residuals                                             | `edits`, forks per operator | 1 s assembly, 8 s settle (GPU)    |
| 5   | Volumetric cutters          | tunnel, cave and site records; the edited surface                           | cutters; the hole regions and seam curves                                                                               | none                        | 1 s                               |
| 6   | Stitching bake              | seams, the final height function                                            | stitched patches per seam per level                                                                                     | none                        | 4 s                               |
| 7   | Material assignment         | the edited surface, the rock function, operators' ages                      | the material channels of the edit pages: exposure, disturbance, fill                                                    | `edits.material`            | 2 s                               |
| 8   | Validation                  | everything above                                                            | the check report; a build flag (D-510)                                                                                  | none                        | 3 s for the cheap checks          |

The added cost is about 22 s of a 139.5 s cold build (+16%), most of it on the GPU and the worker pool; the full checks with renders run offline (`tools/`), not in the app. Storage: at most 40 MB a world added to IndexedDB (D-500). Runtime: an edited tile's synthesis may cost at most 5% more than today's, the stitched patches at most 0.2 ms of GPU time on the `tunnel` bench path and 8 MB of GPU memory.

## The edit stack

### The formula

Let `h₀(x)` be the base surface at direction `x`: the eroded global grid, the tile synthesis and the render detail (unchanged; the stack applies after the render detail, as Rule 12 says today). Each operator `k` turns the height so far into the next:

```
hₖ(x) = blendₖ( hₖ₋₁(x),  Tₖ(x, hₖ₋₁(x)),  wₖ(x) )
h(x)  = h_N(x) + r(x)          r: the settle residual (stage 4)
```

where `wₖ(x) = profileₖ(dₖ(x))` is the operator's weight from the signed distance `dₖ` of its footprint (negative inside), and `Tₖ` its target height. The stack is ordered by **layer**, a fixed enumeration; within a layer operators compose by priority and, within a priority, commutatively (a weighted mean, a smooth max or a smooth min), so the result never depends on the order in which sources were enumerated, nor on the number of workers.

| Layer                | What                                                                                                     | Blend within the layer                                                     |
| -------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 1. Landform nudges   | The director's terraforming (D-045), wonders' sited shaping                                              | smooth union                                                               |
| 2. Formations        | Road formations with their cut and fill shoulders; settlement and building pads; bridge abutment benches | by priority, as layers of paint; a weighted mean within a priority (D-491) |
| 3. Structure grading | Tunnel mouths' terraform, gorge cuts, step terraces of footpaths                                         | smooth min (cuts), smooth max (raises)                                     |
| 4. Holds             | Rock cover over bores and caves                                                                          | smooth max                                                                 |
| 5. Protection        | River channels: no raise inside a carved channel; lake shores                                            | min against the carved height                                              |

Protection runs last, so no edit can ever raise a channel (the bores' hold, defect 2, cannot recur). A road crosses a river on a bridge or a culvert, never on terrain, as Rule 12 says.

### Footprints

A footprint is a signed distance field in the tangent plane of its anchor, evaluated in float64 on the CPU and in float32 relative to the anchor on the GPU:

| Kind            | Parameters                                                                      | Used by                                      |
| --------------- | ------------------------------------------------------------------------------- | -------------------------------------------- |
| Spline corridor | Polyline of unit directions (arcs resampled every ≤ 10 m), half-width per point | Road formations, cuttings, gorges, shoulders |
| Polygon         | Ring of directions, corner radius                                               | Pads, abutment benches, director nudges      |
| Disc            | Center, radius                                                                  | Wonders, small pads, knolls                  |
| Capsule         | Two directions, radius                                                          | Bores' holds, mouths, short ramps            |

The signed distance of a spline corridor is the distance to the polyline minus the local half-width; its **station** `s` (arc length) and **offset** `t` (signed, left positive) come with it. Every target is a function of `(s, t)` or of the footprint's own frame, never of "the nearest segment" alone: where two legs of a switchback come within each other's reach they are two operators, combined by their layer's blend, never one corridor that switches leg (defect 4). Past a spline's end the target continues at the end's grade, never level, and a road's profile runs on through a portal into the bore's floor, so the ground and the kit agree on the floor at the face (gap 1).

### Targets and blend modes

A target is a design height `z(s)` from the profile (spline), a plane with an optional tilt (pads, benches), or a relative offset (nudges, mounds). The blend modes:

| Mode           | Formula                                                                                                                      | Use                                           |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `set`          | `h + w·(T − h)`                                                                                                              | formations, pads                              |
| `add`          | `h + w·Δ`                                                                                                                    | nudges, mounds, the residual                  |
| `max`          | `h + w·max(0, T − h)`                                                                                                        | fills, holds                                  |
| `min`          | `h − w·max(0, h − T)`                                                                                                        | cuts, the terraform                           |
| `smax`, `smin` | `max` and `min` with a polynomial smooth max of radius `k`: `smax(a, b) = max(a, b) + q²/(4k)`, `q = max(k − abs(a − b), 0)` | every shoulder's crest and toe; holds; unions |

A road's cross-section is two operators on one footprint: a fill shoulder (`smax` against the fill bank `z − e·fillRun⁻¹`) and a cut shoulder (`smin` against the cut bank `z + e·cutRun⁻¹`), where `e = |t| − hw`. Today's corridor is the same pair with `k = 0`: the crest and the toe are corners. With `k` the toe of a fill and the crest of a cut round off over about `2k`, the first thing that makes an earthwork read as soil rather than a model.

### The falloff profile

Each operator has a **core** (`d ≤ 0`), where `w = 1`, and **shoulders** beyond it, where the target itself carries the slope (the banks) and `w` stays 1 until the shoulder has met the ground. The weight then fades over `catchFade` (default 4 m) beyond the **catch line**, the line where the bank meets the ground, found per station in the bake (stage 4) rather than per run from the deepest cut. Two invariants follow:

- **No forced fade.** Where `w < 1`, the operator's displacement `|T − h|` is below `δ_fade` (0.3 m). A bank that has not met the ground by the operator's maximum reach (a cross-slope steeper than the bank) extends the reach at that station, or, past `reach_max`, classifies the station as a structure (a retaining wall, a bench with a wall, or a bridge) in stage 3. Defect 3 cannot recur.
- **Continuous blend.** Within the formations layer operators compose in ascending priority, like layers of paint: each priority group replaces the ground so far by its weighted mean target in proportion to its strongest weight, `h ← h + W·(T̄ − h)` with `T̄ = Σ w·T / Σ w` and `W = 1 − Π(1 − w)`. Every term is continuous in every weight, so an operator fading out hands the ground back to whatever lies beneath it, a road of lower priority or the terrain, and never suppresses it (defect 1); a lone operator fades to the terrain as today.

Slopes along a shoulder are limited by the material (the ground-dependent carving below): `cutRun` and `fillRun` come from the rock or cover the bank passes through, varied along the station by noise.

### Data formats

The bake writes operators as plain records (`src/world/edits/stack.ts`, a new file), flattened per level-6 tile into an index as `corridorSegments` is today, and packed for the GPU as fixed-width records:

```ts
type Footprint =
  | { kind: 'spline'; points: Float64Array; halfWidth: Float32Array } // unit dirs xyz; per point
  | { kind: 'polygon'; ring: Float64Array; cornerRadius: number }
  | { kind: 'disc'; center: Vec3d; radius: number }
  | { kind: 'capsule'; a: Vec3d; b: Vec3d; radius: number };

type Target =
  | { kind: 'profile'; z: Float32Array; crossfall: number } // per spline point (m)
  | { kind: 'plane'; z: number; tilt: [number, number] } // at the anchor; m/m east, north
  | { kind: 'offset'; delta: number };

type Blend = 'set' | 'add' | 'max' | 'min' | 'smax' | 'smin';

interface Shoulder {
  cutRun: number; // horizontal m per vertical m, from the rock or cover (D-496)
  fillRun: number;
  runNoise: number; // ± share of the run, along the station
  runWavelength: number; // m
  crestRadius: number; // smooth-min radius at a cut's crest (m)
  toeRadius: number; // smooth-max radius at a fill's toe (m)
  bench?: { every: number; width: number }; // hard-rock benches (m)
  outlineWarp: number; // m of domain warp on the shoulder's outline
  outlineWavelength: number; // m
  catchFade: number; // m beyond the catch line
  catchOffset: Float32Array; // per station and side: the catch line's offset (m), baked
}

interface EditOperator {
  id: number; // stable within a world
  layer: 1 | 2 | 3 | 4 | 5;
  priority: number; // within the layer
  source: {
    kind: 'road' | 'mouth' | 'gorge' | 'pad' | 'bench' | 'hold' | 'channel' | 'nudge' | 'wonder';
    ref: number;
  };
  footprint: Footprint;
  target: Target;
  blend: Blend;
  k: number; // smooth radius for smax and smin (m)
  shoulder?: Shoulder;
  age: number; // 0 fresh to 1 old (D-508)
  seed: number; // from rng(worldSeed, 'edits').fork(id)
  cap: { center: Vec3d; angle: number }; // conservative bounds
}
```

The **edit page** is the baked companion of a level-6 tile that any operator touches: the settle residual `r` as int8 decimeters on a 1 m raster round the earthworks where it is non-zero (stage 4), and the material channels (stage 7) at 2 m: exposure (the cut's rock code where a cut passes its rockhead), disturbance (0 natural, 1 fresh), fill (1 where the ground is made ground). The tile kernel reads the operator list and the page; the CPU twin reads the same. A GPU test bounds them at a centimeter, as D-079 does today.

## Organic forms

Cuts and earthworks are made of soil and broken rock and age like the ground round them. Concretely:

- **Smooth blends.** Every union and every meeting of a bank and the ground is a smooth max or min, `k` from 1.5 m (rock) to 4 m (soil), doubled on an old road.
- **Rounded crests and toes.** A cut's crest rounds over `crestRadius`, a fill's toe over `toeRadius`; a hard-rock crest still rounds over 0.5 m, weathered.
- **Slopes that vary.** `cutRun` and `fillRun` change along the station by ±25% with a noise of 40 to 80 m, so a cutting is steeper where it turns a spur and gentler in a hollow.
- **Noise on the shoulders and edges.** The shoulder's outline is domain-warped by 1 to 3 m at 10 to 25 m; the formation's own edge only by ±0.3 m, so the road keeps its width.
- **Irregular outlines.** The catch line is never parallel to the road: it follows the ground, and the warp breaks what straightness remains.
- **The settle pass.** After the stack, a short local erosion on a 1 m raster round every earthwork deeper than 1 m (stage 4, on the GPU): 20 iterations of thermal settling to the material's angle of repose and 5 of diffusion on fresh fill, the formation and the protected channels masked and held. Its difference from the stack is the residual `r`, stored in the edit page. It moves the shoulders' corners and the shoulders' surfaces, never the road.
- **Old roads.** An operator's `age` widens every radius (×(1 + 2·age)), lowers the shoulder's slope toward the cover's repose, runs more settle iterations, and lets vegetation back onto the shoulders (D-493). Until the history exists, an age comes from the class and a seeded draw (D-508).

## Rock exposure

Edited ground uses the natural ground's material rules; the rules themselves do not change. What changes is that the inputs see the edits at every level of detail:

1. **The slope at the edit's resolution.** The rock decision keeps reading `inputs.slope`. For edited tiles the bake adds the edit page's exposure channel: the steepest slope of the edited surface within each 2 m texel. The shader takes the larger of the vertex slope and the page's, so a 4 m wide cut bank reads as rock from a level-9 tile 24 m between vertices, and from level 12 alike.
2. **The rock at the cut's depth.** The detail kernel already takes the strata word from the edited height (`detailKernel.ts:661`). A cut through a cover deeper than its rockhead shows the cover's soil above and the bedrock below, from the rock function's column (`rockAt`, P-040), with a berm at the rockhead (the carving table).
3. **Per-rock thresholds.** The rocks' `faceDeg` and `talus` (`rocks.ts`) enter the shader through the rock code: a soft shale bank reads as scree at a lower slope than granite does as a face. This applies to natural ground too, so it is the one change to the natural rule; it rides with WP-2.95 and is judged on both.
4. **Fill is made ground.** A fill shoulder shows its fill's material: broken rock of the cut it came from where that cut was rock, the cover's soil elsewhere; never the bedrock under it.
5. **Vegetation reads the edited ground.** Trees and the canopy shell read the edited slope and the disturbance channel: fresh shoulders steeper than the cover's limit carry no trees, old ones regrow by the natural rule. Bushes and stones read the page's slope, not the 24 m triangles.
6. **Banks' tone.** The documented lighter fill and darker cut become the disturbance channel's tint, fading with age.

The check (D-501): in every edited area, no surface whose edited slope passes the local rock threshold carries a vegetated or soil material, at any level drawn.

## Roads as saga

Roads stay the saga's roads: winding, clinging to hillsides, climbing in switchbacks. Civil engineering enters only to make them buildable.

### Plan, profile, structures

1. **Plan** (as today). The router picks the line in plan view with switchbacks, the wander and the classes' radii; it is not touched.
2. **Profile.** The design elevation minimizes, over the points `i` of a link,

   ```
   Σ c(zᵢ − hᵢ) · Δs  +  λ_class · Σ (zᵢ₊₁ − 2zᵢ + zᵢ₋₁)² / Δs³
   subject to  |zᵢ₊₁ − zᵢ| ≤ G_class · Δs,  |gradeᵢ₊₁ − gradeᵢ| ≤ Δs / K_class
   ```

   where `c` is a convex cost of cutting (`w_cut·max(0, h − z)^1.5`) and filling (`w_fill·max(0, z − h)^1.5`), steeper for the larger classes, and `K` is the vertical curve's length per unit change of grade. A projected-gradient solve on a few hundred to a few thousand points per link takes about a millisecond; it replaces `designProfile`'s two moving averages, which leave a grade break wherever the bound changes, at a portal for one. A small `λ` follows the terrain (a footpath); a large one keeps a great road's long even grades.

3. **Structures.** The difference `z − h` along the profile, with the rock column, classifies each point by the class's thresholds (the table below): ground, cutting, gorge, embankment, causeway, arch bridge, rope bridge, tunnel, steps. A run's structure must persist for a minimum length (a tunnel's covered length, D-497; a bridge's span) or it falls back to the next class of earthwork. `steepestAhead` reads both directions (defect 5).

### The classes

D-495 sets five classes. The values are proposals for D-503; every figure is a tuning value.

|                                         | Great road                                                    | Cart road                                                        | Track                             | Footpath                                          | Game trail                 |
| --------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------- | ------------------------------------------------- | -------------------------- |
| In the code today                       | `main`                                                        | `local`, `mountainRoad`                                          | `track`                           | footpath (WP-2.6)                                 | game trail (WP-2.6)        |
| In-world names                          | king's road, great road                                       | road                                                             | track                             | path                                              | trail                      |
| Road width (formation half-width today) | 8 m (7 m)                                                     | 5 m (4.5 m; 3.5 m in mountains)                                  | 3.5 m (2.5 m)                     | 1.5 m                                             | 0.6 m                      |
| Grade: preferred / maximum in the open  | 5% / 8%                                                       | 8% / 12% (14% in mountains)                                      | 12% / 20%                         | 20% / 30% as a ramp, to 70% as steps              | any the walker takes (50°) |
| Grade in a tunnel                       | 25% (D-104)                                                   | 25%                                                              | none (no tunnels)                 | none                                              | none                       |
| Tightest radius                         | 60 m                                                          | 20 m (12 m in mountains)                                         | 8 m                               | 3 m                                               | none                       |
| Vertical curve `K`                      | 30 m per 10%                                                  | 15 m                                                             | 8 m                               | 3 m                                               | none                       |
| `λ` (terrain following)                 | large                                                         | middle                                                           | small                             | smallest                                          | n/a                        |
| Deepest cut / fill before a structure   | 15 m / 6 m                                                    | 10 m / 4 m                                                       | 4 m / 2 m                         | 1.5 m / 1 m                                       | 0 / 0                      |
| Earthworks                              | major: long cuttings and embankments, benches in rock         | modest                                                           | small                             | steps, small benches                              | none                       |
| Structures allowed                      | causeways, arch bridges, gorge cuts, tunnels, retaining walls | arch bridges, rope bridges, gorge cuts, tunnels, dry-stone walls | fords, timber bridges, small cuts | steps, footbridges, rope bridges, stepping stones | fords                      |
| Surface                                 | setts near towns, gravel                                      | dirt or gravel                                                   | dirt                              | worn earth, steps of the local stone              | trodden marks              |

D-102's thresholds become the great road's and the cart road's: a fill deeper than 25 m becomes arches (`ARCH_FILL`), a cut deeper than 30 m a tunnel or a gorge (`TUNNEL_CUT`), fills from 6 m causeways (`CAUSEWAY_FILL`). A track that cannot keep 20% takes switchbacks or becomes a footpath for that stretch; tracks and paths never tunnel.

### Footpath steps

A footpath steeper than its ramp grade becomes steps (D-505 holds the options). The recommendation: steps are a terrain operator, a **terrace** target that quantizes the profile into treads and risers (risers 0.15 to 0.25 m, treads 0.3 to 0.6 m, flights of 8 to 15 with landings), applied in layer 3 on the path's formation; the step kit (stone blocks per the local rock) stands on that ground and meets it through planar seams (each tread is a plane). The heightfield carries the risers only as steep facets, so the walker's ground and the drawn ground agree; a riser is a short vertical, which the 3 m mesh cannot draw, so near the camera the kit's blocks draw the riser and the terrain under each block is the tread's plane.

## Ground-dependent carving

The carving method follows the rock or cover at each depth of the cut (P-040's rock function, the column under the point). The table is the proposal; every figure is a tuning value.

| Ground                                    | Cut face                                                                                       | Benches                                  | At the foot                                             | Crest rounding        | Fill slope          | Retaining and dressing            |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------- | --------------------- | ------------------- | --------------------------------- |
| Granite, gneiss, quartzite, basalt        | Steep, split faces at the rock's `faceDeg` less 10° (65 to 75°), irregular planes along joints | Every 8 to 10 m of height, 2 to 3 m wide | Rubble apron of blocks (`cover-boulder`, `cover-stone`) | 0.5 to 1 m, weathered | Broken rock 1 : 1.3 | Dry-stone walls of the same rock  |
| Limestone, dolomite, marble, sandstone    | Clean, near vertical (80 to 85°), stepped at bed partings where bedded (the strata word)       | At beds                                  | Little                                                  | 0.3 to 0.8 m          | Broken rock 1 : 1.4 | Dressed masonry of the same stone |
| Shale, slate, schist                      | Crumbling, 45 to 60°, slate in plates                                                          | None                                     | Talus cones at 35°                                      | 1 to 2 m              | 1 : 1.6             | Timber cribbing, dry slate walls  |
| Tuff, conglomerate                        | Steep (75 to 80°), soft and smooth; deep sunken ways in tuff                                   | None                                     | Little                                                  | 0.5 to 1 m            | 1 : 1.5             | Masonry                           |
| Serpentine, evaporite                     | Gentle (30 to 45°), slick                                                                      | None                                     | Slumps                                                  | 2 m                   | 1 : 2               | Timber cribbing                   |
| Earth and clay (alluvium, till, ash fall) | Gentle, 1 : 1.5 to 1 : 2                                                                       | None                                     | None                                                    | 3 to 4 m              | 1 : 2               | Wattle, timber cribbing           |
| Loess                                     | Near vertical walls; a hollow way when old                                                     | None                                     | Crumbs                                                  | 1 m                   | 1 : 1.5             | None                              |
| Sand and gravel (dune sand, gravel)       | Angle of repose, 1 : 2.5 to 1 : 3                                                              | None                                     | None                                                    | 4 m                   | 1 : 3               | Timber cribbing                   |

A cut through a cover into bedrock takes the cover's slope down to the rockhead, a berm of 0.5 to 2 m there, and the rock's face below. A face wider than the class's deepest cut, but short of a tunnel, is a gorge cut (D-497): the hard-rock gorge has benches and a rubble floor beside the road; the soft-rock gorge widens to its slope. Fill slopes and dressing follow the same rock: a road through granite has granite walls.

## No short tunnels

A tunnel's **covered length** is the length over which the rock above the crown is at least the class's cover margin (today `BORE_HOLD.margin`, 8 m). Below the minimum covered length (D-504; recommended 60 m, against today's 25 m run of D-457) a road goes through the rock in an open cut or a gorge with the ground-dependent faces above. On seed 1983 at generator 20 the median bore was 82 m and the shortest kept by D-457 47.6 m; at 60 m the 47.6 m bores open as gorges. The count before and after on the benchmark seeds is WP-2.93's first table. Long tunnels keep their dramatic portals: the portal stands where the cut's walls rise past the crown, at the head of a cutting that the mouth's terraform shapes.

## Volumetric cutters

A tunnel, a cave mouth or a dungeon entrance is a **cutter**, a signed distance volume `C(p)`, negative inside: for a bore, the swept arch profile along the bore line (the chord layout of D-260 is its sampling); for a cave mouth, P-025's capsules and ellipsoids with seeded noise (D-113); for a stair, a box. The cutter knows nothing of the terrain. The bake intersects it with the final surface `h` (after the stack, the settle pass and the render detail, through the CPU twin):

- The **hole region** is the set of surface points inside the cutter: `f(x) = C(x, h(x)) < 0`.
- The **seam curve** is the zero contour of `f`, extracted by marching squares on a 0.25 m raster of the surface round the portal, each crossing refined by bisection to 1 mm, then simplified to the seam's spacing (at most 0.5 m between vertices, at most 2 cm from the true contour).
- The structure is built **from the seam**: the portal's rim and the bore's first ring end on the seam's vertices. The structure adapts to the ground, never the ground to a structure's analytic rim.

A cutter's hole is real topology: the terrain mesh has no triangles inside it at any stitched level (D-499), so no discard mask is needed where the portal is drawn.

## Stitching with identical vertices

### Seams

Every place where a mesh meets the terrain declares a seam:

```ts
interface Seam {
  id: number;
  kind: 'opening' | 'abutment' | 'wall-toe' | 'foundation' | 'step';
  owner: {
    kind: 'tunnel' | 'cave' | 'site' | 'bridge' | 'wall' | 'building' | 'path';
    ref: number;
  };
  anchor: Vec3d; // float64, world meters; the frame's origin on the surface
  frame: [Vec3d, Vec3d, Vec3d]; // east, north, up at the anchor
  vertices: Float32Array; // xyz in the frame (m), ordered with the terrain on the left
  closed: boolean;
  hole?: Uint32Array; // the vertex ranges that bound a hole (openings)
  levels: [number, number]; // the levels drawn stitched (D-506)
  planar?: { z: number; tilt: [number, number] }; // a seam on a set-plane core (D-507)
}
```

The seam's vertices are written once, in the bake, and both sides read them: the terrain's stitched patch and the structure's mesh. The kit may build a portal at load time, but its rim vertices are copied from the seam, never recomputed.

### The stitched patch

For each seam and each level `L` in its range the bake builds a patch:

1. **Region.** The grid cells of level `L` that the seam's bounds touch, plus two cells, widened so the region's corners fall on even vertices (the parent's grid). The region may cross tile borders: a patch is per level, not per tile, and the level-`L` tiles under it drop those cells from their draw (whole cells, through a cell mask per node).
2. **Vertices.** The region's grid vertices outside the hole, the seam's vertices, and Steiner points on nearby breaklines (a cut's crest and toe, the formation's edges) where they pass within a cell.
3. **Triangulation.** A constrained Delaunay triangulation with the seam's edges and the region's frame edges (every level-`L` grid vertex on the frame, odd ones included) as constraints, refined inside to a minimum angle of 20° and a maximum edge of one cell; the triangles inside the hole removed.
4. **Heights.** Interior grid vertices and Steiner points take the final height function from the CPU twin, baked. Seam vertices take their exact intersection heights. **Frame vertices are not baked**: the patch draws them with the terrain's own vertex path, fetching the page and applying the CDLOD morph exactly as the neighboring cells do, so the frame matches its neighbors at every morph value.
5. **Morph exemption.** Interior and seam vertices never morph. Every level's patch carries the same seam vertices, so the seam is identical from level `L_min` to `L_max`; a change of level changes the patch's interior triangles only.

The patch is drawn with the terrain material through one vertex path with a per-vertex kind (grid, baked, seam), so its frame is the grid's code. Identity across the seam needs more: the terrain and the structure are drawn by different pipelines. Both compute a seam vertex's clip position with one shared function from the same float32 local position and the same anchor offset, computed once per frame in float64 (Rule 4), with the position output declared `@invariant` in WGSL; D-509 holds the mechanism and its GPU test.

### What stitching replaces

At the levels where a portal is drawn, its opening is always open: the hole is topology, so the discard mask (D-110), the collar's rule (D-261) and its hysteresis (D-440) retire for stitched seams. Below `L_min`, neither the portal nor its hole is drawn, and the terrain is whole. No apron, skirt or overlap stands in for a gap; the portal frames, walls and rubble remain as dressing, for looks.

### Contact seams

Bridge abutments, retaining walls and steps meet the terrain without a hole. Where the contact lies on a `set` plane's core (a pad, a tread, an abutment bench), the plane interpolates exactly at every level, because a mesh on a plane is the plane wherever all three vertices of a triangle lie on it; the bake checks that every triangle under the seam has its vertices in the core at every stitched level, and widens the core where one does not. Everywhere else the contact is stitched like an opening, without a hole.

Settlements hold tens of thousands of buildings. D-507 asks whether every foundation is stitched or stands on a planar pad; the recommendation is pads wherever a building stands in a settlement, stitched seams for lone buildings on slopes (mills, shrines, watchtowers).

## Invariants and checks

Every generated world runs the cheap checks in stage 8; the full set, with renders, runs in `tools/` on the benchmark seeds and before every hand-over that touches the ground.

| Check               | Measure                                                                                                                                                                                                                                                                        | Threshold                                               | Where                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- | ------------------------------------------------------------- |
| Zero gaps           | For every seam and every stitched level: the patch's seam vertices and the structure's rim vertices are bitwise equal; every seam edge has exactly two triangles, one on each side; no T-junction on a patch frame (every frame vertex of the neighbor's grid is in the patch) | none                                                    | stage 8 (arrays) and a GPU test reading back clip positions   |
| Watertight openings | The union of terrain patch and portal around each hole is a closed 2-manifold boundary                                                                                                                                                                                         | none open                                               | stage 8                                                       |
| Grades              | Per road, the histogram of grade over length in the open and in tunnels                                                                                                                                                                                                        | 0 m over the class's maximum in the open; tunnels ≤ 25% | stage 8; `tools/edits.report.ts` writes the histograms        |
| Spikes              | Within every footprint plus 20 m: second differences of the final surface on a 1 m raster against the base surface's own distribution; a spike is a sample beyond the base's 99.9th percentile of curvature that the base lacks there                                          | 0 per world on the benchmark seeds                      | stage 8 on the edit pages; full raster in `tools/`            |
| Continuity          | The final surface's jump between adjacent 0.25 m samples inside footprints                                                                                                                                                                                                     | ≤ 0.3 m                                                 | `tools/`                                                      |
| Channels            | No raise inside a protected channel                                                                                                                                                                                                                                            | 0                                                       | stage 8                                                       |
| Materials           | No vegetated or soil material on edited surfaces steeper than the local rock threshold, at each level drawn                                                                                                                                                                    | 0 texels                                                | `tools/` (the CPU twin's material decision on a 0.5 m raster) |
| Cover               | Rock over every bore's crown along its covered length                                                                                                                                                                                                                          | ≥ the margin                                            | stage 8 (D-476's `boreCover`)                                 |

**Debug views** (`?debug=edits` in the app, `DEBUG=edits` in the render preview): footprints as iso-lines of their signed distance colored by layer, catch lines, seams as lines with their vertices dotted, the stitched patches' triangles, road classes by color, and the spike and material checks' hits as markers.

**The screenshot set** (`VIEWS=seams`): every tunnel portal, every gorge and cutting deeper than 5 m and every bridge abutment of the benchmark seeds, each from four fixed angles (from the road at walking height 30 m out, from 45° above at 60 m, from the side at 30 m, and looking back out of the portal or along the cut), at noon and under a low sun → `tools/out/seams-<seed>/`.

## Benchmark set

Seeds 1983, 4 and 27 (D-474's table) and 7 (the deepest fills, 106 m, D-102). The sites, recorded in `tools/bench/edits.json` by seed, kind, record and position, and laid out again by a tool after every `GENERATOR_VERSION` bump as the bench paths are:

- **The current problem tunnels**, seed 1983: the 202 m bore on link 268 (`portal6` and `portal7` at generator 20; the dark streak of D-476 at its station 170 to 330), the 76 m bore on link 790, the 253 m bore on link 181 (D-471's trees on the ramp), and the longest bore (the `tunnel` bench path's tunnel 8, 1,686 m at generator 20); seed 4's longest bore (2,595 m) and its steep mountain roads that D-474 moved under the hill.
- **The former short bores**, seed 1983: the 7.4, 12.3, 17.6 and 18.0 m bores that D-457 demoted, now gorge cuts.
- **Junctions**: three junctions of a main and a local road in cutting or fill (defect 1), and three switchbacks whose legs lie within each other's reach (defect 4), found by a tool per seed.
- **Rock kinds**: one deep cutting each in granite or basalt (seed 1983's rift foothills, D-481), limestone, shale or slate, loess or till, and dune sand.
- **Structures**: the deepest causeway and the longest arch bridge of seed 7 (abutments), a rope bridge, and a retaining wall on the steepest cart road.
- **Settlements**: a town on a slope (pads and foundations), and the `saga` path's windmill hill.
- **Paths**: the `walk` and `ramble` bench paths, to show that ordinary roads read as before or better.

## Options

- **(a) Patch the defects in place.** Fix the denominator, grade the cone's end, move the hold before the channels, make `steepestAhead` symmetric, widen the discard. Cheap, and every new kind of edit repeats the problem.
- **(b) The edit stack with runtime composition, no stitching.** One operator model and its invariants, applied per tile as today; openings stay discards. Fixes the spikes; the gaps remain wherever a mesh meets the terrain.
- **(c) The edit stack, baked, with stitched seams** (the principles). Fixes both and gives every later editor (footpaths, streams, fields, caves, the director) one model to follow. Costs about 22 s of a cold build, up to 40 MB a world, and new machinery in the terrain's draw (patches, cell masks).
- **(d) Bake the whole edited surface into stored tiles.** The simplest runtime, but at the 0.75 m to 3 m spacing near the camera a world's 20,000 km of roads alone would take gigabytes.

## Recommendation

(c), in nine packages before phase 3, with four of (a)'s fixes in the first, so the tunnels look better while the rest is built:

| Package | Title                                                                                   | Depends on       |
| ------- | --------------------------------------------------------------------------------------- | ---------------- |
| WP-2.91 | Edits baseline: the checks, the debug views, the benchmark sites and four defects fixed | WP-2.89          |
| WP-2.92 | The edit stack                                                                          | WP-2.91          |
| WP-2.93 | Road classes and the vertical profile                                                   | WP-2.92          |
| WP-2.94 | Organic earthworks and the settle pass                                                  | WP-2.93          |
| WP-2.95 | Carving by ground and rock exposure                                                     | WP-2.94, WP-2.74 |
| WP-2.96 | Volumetric cutters and seam curves                                                      | WP-2.92, WP-2.93 |
| WP-2.97 | Stitched openings                                                                       | WP-2.96          |
| WP-2.98 | Stitched contact seams: abutments, walls, steps, foundations                            | WP-2.97, WP-2.95 |
| WP-2.99 | Validation on every world; P-042 closes                                                 | all above        |

WP-2.6 (footpaths and game trails) and WP-2.64 (fields and boundaries, whose hedge banks are edits) build on the stack, so they follow it; `docs/build-order.md` holds the packages' scopes and _done when_.

## Open questions

Each was an open entry in `docs/decision-log.md` with a recommendation; Niklas decided all as recommended on 2026-12-11.

- **D-500** What "finished geometry" means on a planet synthesized on demand. Recommended: the unedited ground stays procedural; every operator, catch line, residual, material channel, seam and patch is baked; the runtime evaluates the baked operators as fixed records and samples the pages.
- **D-503** The grade limits and the other figures per class (the classes table).
- **D-504** The minimum covered length of a tunnel. Recommended: 60 m.
- **D-505** How footpath steps are modeled. Recommended: a terrace operator in the ground and a step kit on planar seams.
- **D-506** Which levels are stitched, and what is drawn of a portal farther out. Recommended: from the coarsest level drawn within the portal's draw distance (about level 8 at 2.5 km) to level 12; nothing beyond.
- **D-507** Foundations: planar pads or stitched seams. Recommended: pads in settlements, stitched seams for lone buildings on slopes.
- **D-508** A road's age before the history exists. Recommended: from the class and a seeded draw, the history overriding it in phase 3.
- **D-509** How the seam's vertices are made bit-identical across the terrain's and a structure's pipelines. Recommended: one shared position function, `@invariant`, and a GPU test.
- **D-510** Whether a failed check stops a build. Recommended: no in the app (it is reported in `?dev`), yes in the tests on the benchmark seeds.
- **D-511** Whether the defects wait for the stack. Recommended: fix four in WP-2.91, after its before set: the priority denominator, the hold before the channels' protection, the cone's end graded to the face, and `steepestAhead` in both directions; the box's slits wait for the stitching (WP-2.97).

## Decision

Niklas, 2026-12-11: the ten principles hold (D-490 to D-499, D-501), and the packages run before phase 3 (D-502). The open questions were decided the same day as recommended (D-500, D-503 to D-511: "Agree with your recommendations.").

## Appendix: the baseline before and after WP-2.91 (2026-12-12)

The checks of _Invariants and checks_ that apply to today's edits, run by `tools/edits.report.preview.ts` on the four benchmark seeds: before, on generator 24's records with the code of `main` at the package's start; after, on generator 25's records with the four defects fixed (D-511). The sites are `tools/bench/edits.json` (laid out from the after records by `tools/edits.sites.preview.ts`); the windows are 140 m squares round every portal with a road before it and round the benchmark sites (junctions, switchbacks, the twelve deepest cuttings, one per rock kind). The raster checks read the drawn ground's CPU twin (the level-6 data, the render detail at level 12, the edits; `tools/editsTwin.ts`), leaving out the terrain's holes; the formation's fidelity reads the ground the aligner read; the channels the global grid. The thresholds: a spike breaks by more than 2 m/m where the base does not (D-512); a step jumps more than 0.3 m across 1 cm (D-513).

Per seed, before and after (lengths in meters of road; `—` none). A spike takes the cause of a step within 3 m of it, else it is a crease, a fold with no tear.

| check                                   | 1983 before                     | 1983 after           | 4 before                        | 4 after              | 27 before           | 27 after            | 7 before                        | 7 after              |
| --------------------------------------- | ------------------------------- | -------------------- | ------------------------------- | -------------------- | ------------------- | ------------------- | ------------------------------- | -------------------- |
| spikes                                  | 247                             | 138                  | 189                             | 96                   | 76                  | 33                  | 219                             | 134                  |
| at portals                              | 189                             | 119                  | 154                             | 75                   | 32                  | 12                  | 170                             | 100                  |
| steps                                   | 17829                           | 5573                 | 16848                           | 4894                 | 7040                | 2619                | 14951                           | 4872                 |
| worst step (m)                          | 59.05                           | 46.12                | 71.76                           | 58.46                | 41.37               | 33.16               | 94.47                           | 48.56                |
| steps: medial                           | 4955                            | 5573                 | 4290                            | 4894                 | 2408                | 2619                | 3297                            | 4872                 |
| steps: reach cut off                    | 12874                           | 0                    | 12558                           | 0                    | 4632                | 0                   | 11654                           | 0                    |
| steps: other corridors                  | 0                               | 0                    | 0                               | 0                    | 0                   | 0                   | 0                               | 0                    |
| steps: holds, caps                      | 0                               | 0                    | 0                               | 0                    | 0                   | 0                   | 0                               | 0                    |
| road > 1 m off design at mouths (m)     | 1851                            | 1243                 | 1026                            | 82                   | 323                 | 146                 | 826                             | 113                  |
| at junctions (m)                        | 5946                            | 4897                 | 5204                            | 4071                 | 4136                | 2985                | 3199                            | 2308                 |
| elsewhere (m)                           | 8418                            | 6916                 | 9948                            | 5596                 | 3297                | 1965                | 9082                            | 7644                 |
| worst off at mouths (m)                 | 43.93                           | 43.93                | 28.9                            | 21.76                | 26.79               | 22.32               | 29.41                           | 11.63                |
| channels raised                         | 0                               | 0                    | 0                               | 0                    | 0                   | 0                   | 0                               | 0                    |
| grade over max, main/local/mountain (m) | 0/366/117                       | 0/366/78             | 10/99/253                       | 10/99/253            | 0/20/0              | 0/20/0              | 0/80/107                        | 0/80/107             |
| cover thin / breached                   | 1 / 1 of 496                    | 3 / 1 of 513         | 5 / 3 of 1136                   | 6 / 3 of 1250        | 4 / 0 of 151        | 4 / 0 of 151        | 7 / 0 of 462                    | 7 / 0 of 514         |
| soil on rock L9 / L12 (m²)              | 98310 / 9885                    | 122002 / 11342       | 122083 / 10755                  | 130288 / 11512       | 55946 / 5086        | 62911 / 5428        | 80110 / 9355                    | 113718 / 11718       |
| face L12 axis/lip/hang (m)              | 1.73/0.91/0.85                  | 1.92/0.82/0.67       | 2.11/0.59/0.97                  | 1.98/0.58/0.78       | 1.31/0.45/0.4       | 1.41/0.43/0.4       | 2.56/0.65/0.91                  | 2.69/0.65/0.81       |
| slit L12 (m), length > 5 cm             | 5.37, 1429                      | 4.71, 1745           | 3.55, 1214                      | 1.96, 1307           | 2.77, 437           | 2.38, 434           | 5.39, 1231                      | 3.96, 1419           |
| bores                                   | 32                              | 38                   | 36                              | 38                   | 8                   | 8                   | 30                              | 37                   |
| windows                                 | 91                              | 103                  | 99                              | 103                  | 43                  | 43                  | 87                              | 101                  |
| spikes by cause                         | reach 165, crease 55, medial 27 | medial 65, crease 73 | reach 141, crease 25, medial 23 | medial 61, crease 35 | reach 63, medial 13 | medial 31, crease 2 | reach 164, crease 40, medial 15 | medial 62, crease 72 |

What the numbers say:

- **The priority denominator was the tear.** Every step whose corridor reached one side and not the other (P-042's defect 1: the road's own corridor switched off inside a higher priority's fade) is gone on every seed, and with it most spikes at the portals. The continuous blend leaves no such step.
- **What remains is named.** _Medial_: one corridor whose nearest segment differs on the two sides of the step, its banks meeting on their medial line at different heights: the inside of a bend, a hairpin's legs (seed 1983's `switchback0` on link 604 has legs 2 m apart and 44 m apart in height, so one leg's formation lies on the other: the worst fidelity at a mouth, −43.9 m, before and after). The stack's footprints (WP-2.92) answer it; where legs overlap, the plan (WP-2.93) must part them. _Crease_: a fold with no tear, in every case looked at a bank that has not met the ground at the corridor's reach and is faded back to the terrain over 10 m, the forced fade P-042 forbids (on link 604 a fill bank 90 m over the ground: the aligner read the level-5 relief, which lies up to 100 m off the tiles' in those mountains). WP-2.92's falloff and catch lines per station answer it. _Slits_: the cutting box's slits beside the formation, the dark and blue teeth along the road's edges in the screenshots (P-042's gap 2), unchanged as D-511 decided: they go with the stitching (WP-2.97).
- **The bores' hold before the channels' protection** changes nothing measurable here: no protected channel was raised before or after on any seed (the hold raises the ground only over a bore, and no bore passes under a carved channel in these windows); the unit test holds the order.
- **The cone's end** puts the ground at the face within 2 cm of the floor in the unit test on a 20% bore. Across the seeds the worst offset of the drawn level-12 ground from the floor on the face's axis stays between 1.3 and 2.7 m, before and after; the cause of that remainder is not established here (the measure reads the drawn surface just outside the face, where the opening's hole, the hold's ramp and the cap meet), and it is left to the stitching's gap checks (WP-2.97).
- **`steepestAhead` both ways** gives more bores where a road falls toward a pitch (32 to 38 on 1983, 36 to 38 on 4, 30 to 37 on 7; seed 27 unchanged at 8) and, on 1983, 39 m less of mountain road on the ground over its grade; the roads at the mouths keep to their design far better on every seed (82 m of road more than 1 m off on 4, from 1,026 m). The material check's soil-on-rock area grows with the new bores' approaches (more windows on steep ground): it is a baseline for WP-2.95, not a defect of this package.

Seed 1983's problem bores: on link 268 (`portal6`, `portal7`, the 2,152 m bore at generator 25), the spikes went from 2 and 2 to 4 and 0, the sharpest from a break of 40.5 to 6.9, and the worst step from 30.1 m and 34.6 m to 5.9 m and none; the four left at `portal6` lie at a hairpin of link 268 37 m before the face, where the fill banks of its two legs meet (two medial, two crease). On link 790 (its bores laid out anew by `steepestAhead`: 37.8 to 418.6 m before, 68.3 to 560.1 m after), the spikes at its portals fell from 40 to 4 (three medial, one crease) and the worst step from 58.5 m to 3.2 m. In the screenshot set the torn wedges on both sides of `portal6` and over `portal7`'s cut, and the road standing up as a wall in `portal7`'s view out, are gone; the hump that hid `portal58`'s mouth (link 790, before) has no counterpart at the after record's mouths there.

## Appendix: the edit stack, WP-2.92 (2026-12-12)

The same report on the same records (generator 25, `tools/out/wp292/before/align-<seed>.v8`): before, WP-2.91's code at its sign-off; after, the edit stack. The record is unchanged, so every difference is the stack's.

| check                                                     | 1983 before          | 1983 after     | 4 before             | 4 after                 | 27 before           | 27 after       | 7 before             | 7 after                 |
| --------------------------------------------------------- | -------------------- | -------------- | -------------------- | ----------------------- | ------------------- | -------------- | -------------------- | ----------------------- |
| spikes                                                    | 138                  | 133            | 96                   | 115                     | 33                  | 10             | 134                  | 156                     |
| at portals                                                | 119                  | 111            | 75                   | 95                      | 12                  | 2              | 100                  | 120                     |
| spikes by cause                                           | medial 65, crease 73 | crease 133     | medial 61, crease 35 | crease 113, corridors 2 | medial 31, crease 2 | crease 10      | crease 72, medial 62 | crease 154, corridors 2 |
| steps                                                     | 5573                 | 0              | 4894                 | 38                      | 2619                | 0              | 4872                 | 28                      |
| worst step (m)                                            | 46.12                | 0              | 58.46                | 0.34                    | 33.16               | 0              | 48.56                | 0.3                     |
| steps: medial / reach / corridors / holds                 | 5573/0/0/0           | 0/0/0/0        | 4894/0/0/0           | 0/0/36/2                | 2619/0/0/0          | 0/0/0/0        | 4872/0/0/0           | 0/0/28/0                |
| road > 1 m off design: mouths / junctions / elsewhere (m) | 1243/4897/6916       | 1232/4897/7140 | 82/4071/5596         | 80/4071/6019            | 146/2985/1965       | 144/2983/2034  | 113/2308/7644        | 226/2308/8533           |
| worst off at mouths (m)                                   | 43.93                | 43.93          | 21.76                | 21.9                    | 22.32               | 22.32          | 11.63                | 26.35                   |
| channels raised                                           | 0                    | 0              | 0                    | 0                       | 0                   | 0              | 0                    | 0                       |
| cover thin / breached                                     | 3 / 1 of 513         | 12 / 0 of 513  | 6 / 3 of 1250        | 57 / 0 of 1250          | 4 / 0 of 151        | 7 / 0 of 151   | 7 / 0 of 514         | 20 / 0 of 514           |
| soil on rock L9 / L12 (m²)                                | 122002 / 11342       | 125111 / 12233 | 130288 / 11512       | 139043 / 13115          | 62911 / 5428        | 62889 / 5401   | 113718 / 11718       | 116918 / 12335          |
| face L12 axis/lip/hang (m)                                | 1.92/0.82/0.67       | 0.12/0.63/0.92 | 1.98/0.58/0.78       | 0.12/0.54/0.96          | 1.41/0.43/0.4       | 0.08/0.45/0.55 | 2.69/0.65/0.81       | 0.12/0.51/1.01          |
| slit L12 (m), length > 5 cm                               | 4.71, 1745           | 4.86, 1580     | 1.96, 1307           | 1.36, 1066              | 2.38, 434           | 2.38, 403      | 3.96, 1419           | 2.59, 1194              |

What the numbers say:

- **The medial lines are gone.** Every step WP-2.91 left was one corridor's medial line; the stack's medial blend (D-518) leaves none on any seed. What remains is 38 steps on seed 4 and 28 on seed 7, at most 0.34 m, just over D-513's 0.3 m: on 4 at one cutting (`shortBore0`, the same site as `rock-limestone`) and two at `portal19` where its hold meets the road, on 7 at `portal6` and `portal7` where two links' corridors meet. Seed 1983's switchbacks, junctions and the hairpin before `portal6` have none.
- **The spikes are creases.** All but two per seed on 4 and 7 are folds without a tear: where legs at different heights meet, the slope between them breaks sharply at its edges. Their count moves little (1983 and 27 fewer, 4 and 7 more: the banks the catch now holds, D-519, meet the ground at a sharper foot).
- **The faces.** The holds weigh their nearest point once (D-520): the ground at a face's axis lies within 0.12 m of the floor at level 12 on every seed, against 1.4 to 2.7 m before, so the leak WP-2.91 could not name was the compounded hold. The same change lowers the hold in its ramps: more stations under 8 m of rock (1983: 3 to 12 of 513; 4: 6 to 57 of 1,250), none breached.
- **Overlapping legs.** Road more than 1 m off its design at mouths on seed 7 doubles (113 to 226 m): link 124's legs overlap in plan beside a mouth, and the blend lifts one 27.7 m toward the other, where the nearest-segment rule kept it exact and tore at the other. No surface serves both; WP-2.93's plan must part them.
- **Cost** (`tools/edits.cost.preview.ts`, seed 1983's 45 edited tiles at the benchmark sites, levels 7 to 12, lavapipe, before and after run back to back): the GPU kernel 902 to 1,004 ms with edits (+11%; 132 and 130 ms without), the CPU twin 20.3 to 26.3 s (+30%), the stack's build at load 197 to 664 ms. Over WP-2.92's bound of +5%: the medial blend evaluates a spline's near segments in three passes over a band 20 m wider than one pass needed. Keeping each segment's nearest point from the first pass (a small fixed array per spline on the GPU) would save two of the three evaluations; not done. Timings on this machine drift by a third over hours (the same before code: 674 ms in the morning, 902 ms here).

## Appendix: road classes and the vertical profile, WP-2.93 (2026-12-12)

The four seeds' plans saved once (`tools/alignment.preview.ts`, `PLANS`) and profiled twice by `tools/profile.preview.ts`: before with the moving averages (`LEGACY=1`, which reproduces the stored generator-26 records bit for bit on all four seeds, so the plans are the same), after with the optimization. The plan is the same on both sides; every difference is the profile's and the structures'. Output in `tools/out/wp293/` (`index.md` there).

**Grades on the ground** (km per bin of the class's open road; "over" is road past the class's maximum by more than 0.05%):

| seed | class                | before: ≤ 8% / ≤ 12% / ≤ 14% / ≤ 20% / ≤ 25% (km) | over (m), steepest | after: ≤ 8% / ≤ 12% / ≤ 14% / ≤ 20% (km) | over (m), steepest |
| ---- | -------------------- | ------------------------------------------------- | ------------------ | ---------------------------------------- | ------------------ |
| 1983 | great (main)         | 5951.2 / 25.2 / 0.0 / 0.0 / 0.0                   | 0, 8.0%            | 5977.2 / 0.0 / 0.0 / 0.0                 | 0, 8.0%            |
| 1983 | cart (local)         | 15043.1 / 360.7 / 20.1 / 0.0 / 0.0                | 108, 12.1%         | 14928.1 / 496.6 / 0.0 / 0.0              | 0, 12.0%           |
| 1983 | cart (mountain road) | 108.8 / 42.2 / 25.1 / 3.2 / 0.0                   | 39, 14.1%          | 106.8 / 39.3 / 39.0 / 0.0                | 0, 13.9%           |
| 4    | great (main)         | 5877.4 / 28.1 / 0.0 / 0.0 / 0.0                   | 0, 8.0%            | 5907.3 / 0.0 / 0.0 / 0.0                 | 0, 8.0%            |
| 4    | cart (local)         | 14728.3 / 431.0 / 28.5 / 0.0 / 0.0                | 197, 23.3%         | 14595.8 / 591.5 / 0.0 / 0.0              | 0, 12.0%           |
| 4    | cart (mountain road) | 179.1 / 104.0 / 77.7 / 15.8 / 0.0                 | 223, 25.0%         | 173.3 / 97.8 / 116.0 / 0.0               | 0, 14.0%           |
| 27   | great (main)         | 6349.6 / 31.6 / 0.0 / 0.0 / 0.0                   | 0, 8.0%            | 6381.8 / 0.0 / 0.0 / 0.0                 | 0, 8.0%            |
| 27   | cart (local)         | 16064.7 / 411.5 / 23.3 / 0.0 / 0.0                | 89, 12.1%          | 15922.9 / 575.6 / 0.0 / 0.0              | 0, 11.9%           |
| 27   | cart (mountain road) | 19.2 / 8.0 / 3.5 / 1.4 / 0.0                      | 0, 14.0%           | 19.5 / 7.2 / 6.8 / 0.0                   | 0, 13.9%           |
| 7    | great (main)         | 4797.9 / 31.2 / 0.0 / 0.0 / 0.0                   | 0, 8.0%            | 4829.1 / 0.0 / 0.0 / 0.0                 | 0, 8.0%            |
| 7    | cart (local)         | 12279.9 / 423.6 / 23.3 / 0.0 / 0.0                | 97, 12.1%          | 12137.1 / 591.3 / 0.0 / 0.0              | 0, 11.9%           |
| 7    | cart (mountain road) | 118.1 / 134.0 / 54.8 / 10.5 / 0.0                 | 146, 19.9%         | 120.7 / 112.7 / 88.4 / 0.0               | 0, 14.0%           |

No road on the ground is past its class's maximum on any seed after (D-503's _done when_); a great road's ≤ 12% before holds grades a hair over 8%, within the slack. Before, the moving averages left 0.1 to 0.2% over the bound on many short stretches, and D-457's blasted ramps put cart roads on the ground at up to 23 and 25% on seeds 4 and 7. The profile holds roads to 99% of the maximum (`GRADE_HOLD`): a stored record's chord across a bend is up to 0.7% shorter than the plan's arc.

**Bores and gorges** (as D-457's and D-474's tables; the length is between the portal faces, the covered length over the bore's own points on the stored record, D-552):

| seed |        | bores | km    | longest (m) | shortest | median | covered < 60 m (record) | least rock over a crown (m) | gorges (cuts past the class's deepest) | km    | deepest cut (m) | runs past 30 m |
| ---- | ------ | ----- | ----- | ----------- | -------- | ------ | ----------------------- | --------------------------- | -------------------------------------- | ----- | --------------- | -------------- |
| 1983 | before | 39    | 8.27  | 2099        | 32.4     | 73.6   | 17                      | 1.6                         | 153                                    | 16.92 | 30.0            | 0              |
| 1983 | after  | 28    | 10.08 | 2934        | 78.2     | 152.9  | 2                       | 2.0                         | 150                                    | 16.22 | 31.7            | 5              |
| 4    | before | 39    | 16.08 | 4115        | 32.5     | 149.0  | 13                      | −2.3                        | 237                                    | 28.21 | 31.3            | 3              |
| 4    | after  | 35    | 19.80 | 4514        | 78.6     | 229.3  | 1                       | −6.5                        | 236                                    | 27.15 | 34.1            | 2              |
| 27   | before | 9     | 2.26  | 736         | 38.1     | 108.7  | 4                       | 19.6                        | 101                                    | 13.21 | 30.1            | 1              |
| 27   | after  | 12    | 3.70  | 1433        | 88.1     | 143.2  | 0                       | 20.9                        | 118                                    | 11.13 | 30.0            | 0              |
| 7    | before | 35    | 7.54  | 850         | 37.2     | 119.8  | 13                      | 0.2                         | 190                                    | 20.45 | 30.2            | 1              |
| 7    | after  | 29    | 9.93  | 2180        | 73.0     | 196.7  | 0                       | 1.6                         | 213                                    | 17.85 | 41.0            | 3              |

Every bore covered for less than 60 m on the plan's points is gone (D-504); the shortest left is 73 to 88 m between its faces. Three measure under 60 m on the stored record, whose points stand up to 90 m apart in a bore: seed 1983's link 596 (78 m long, 59.7 m covered) and link 259 (109 m, 30.3 m), and seed 4's link 281 (98 m, 51.8 m). The bores grew longer on every seed (+1.4 to +3.7 km): a bore freed of the cut's cost climbs at 25% to where the hill is thick, and short bores near a long one join it (seed 7's longest from 850 m to 2.18 km, seed 27's from 736 m to 1.43 km, seed 4's from 4.12 to 4.51 km). The cuts past the class's deepest cut (D-551's gorges) are about as many as before, and few pass 30 m: where a bore would be covered for less than 60 m the road keeps its class's grade through the rock, to 31.7, 34.1, 30.0 and 41.0 m (seed 7's link 580, a great road, over 90 m). The runs are listed in `tools/out/wp293/after/gorges-over-30m-<seed>.md`. The least rock over a crown is negative on seed 4 before and after: link 455's 2.7 km bore (−1.8 m, as before) and link 17's longest bore, which now runs 4.65 km under a cleft whose floor the crown passes by 6.5 m (−2.3 m before): joined bores (`joinTunnels`), not short ones; the edits report's cover check reads them on the drawn ground below.

**Earthworks on the ground** (Σ depth × length under the centerline, M m², cut / fill):

| seed | great roads before | after       | cart roads (local) before | after       |
| ---- | ------------------ | ----------- | ------------------------- | ----------- |
| 1983 | 1.77 / 1.70        | 1.99 / 1.21 | 3.68 / 3.71               | 1.80 / 1.28 |
| 4    | 1.74 / 1.80        | 2.00 / 1.30 | 3.87 / 3.88               | 2.08 / 1.44 |
| 27   | 1.74 / 1.80        | 2.00 / 1.24 | 4.07 / 4.09               | 1.98 / 1.42 |
| 7    | 1.53 / 1.56        | 1.73 / 1.11 | 3.45 / 3.49               | 1.87 / 1.33 |

Cut : fill from 1.0 to 1.4–1.65 (cut before fill, D-550); the earthworks under cart roads about half. Arches over valleys fall from 57, 101, 48 and 94 to 32, 66, 32 and 64 (20.2 to 11.6 km on 1983), causeways by D-551's thresholds from 96, 150, 100 and 140 km to 56, 84, 53 and 72 km (D-553).

**Cost.** The profile and the structures of a world on one core, alone on this machine (lavapipe session, 2026-12-12), and the slowest single link, which bounds the pool's share from below:

| seed | links | points    | moving averages (s) | optimized (s) | µs a point | over the pool of eight (s) | slowest link (s) |
| ---- | ----- | --------- | ------------------- | ------------- | ---------- | -------------------------- | ---------------- |
| 1983 | 850   | 2,159,154 | 1.31                | 3.95          | 1.83       | 0.49                       | 0.44             |
| 4    | 815   | 2,150,534 | 1.27                | 5.86          | 2.73       | 0.73                       | 2.15             |
| 27   | 895   | 2,290,888 | 1.20                | 3.22          | 1.41       | 0.40                       | 0.36             |
| 7    | 753   | 1,790,607 | 0.99                | 3.38          | 1.89       | 0.42                       | 0.40             |

The aligner's workers profile their own links (`AlignedLink.profileMs`), so a world's profile costs the pool at most the larger of the two last columns: 2.15 s on seed 4, within the bound of 3 s. Before the windows (D-550) the redesigns covered the whole link every pass, and seed 4's two longest links (399 and 340 km, 32 designs each) took 7.9 and 4.1 s alone; the whole stage took 10 to 16 s on one core.

**The edits' checks** (`tools/edits.report.preview.ts` on the same sites before and after, `tools/out/wp293/edits-sites-compare.json`; the full table in `tools/out/wp293/edits-table.md`):

| check                                                     | 1983 before            | 1983 after           | 4 before               | 4 after                | 27 before            | 27 after             | 7 before               | 7 after              |
| --------------------------------------------------------- | ---------------------- | -------------------- | ---------------------- | ---------------------- | -------------------- | -------------------- | ---------------------- | -------------------- |
| bores (windows)                                           | 39 (104)               | 28 (82)              | 39 (104)               | 35 (96)                | 9 (45)               | 12 (51)              | 35 (97)                | 29 (85)              |
| spikes (at portals)                                       | 150 (125)              | 102 (88)             | 132 (107)              | 132 (97)               | 23 (10)              | 30 (18)              | 144 (117)              | 112 (90)             |
| steps, worst (m)                                          | 0, 0                   | 0, 0                 | 4, 0.32                | 36, 0.52               | 0, 0                 | 0, 0                 | 0, 0                   | 0, 0                 |
| road > 1 m off design: mouths / junctions / elsewhere (m) | 1220/4593/6992         | 84/2223/5268         | 81/4010/5674           | 181/2708/4486          | 246/3079/2747        | 238/2523/2737        | 198/2755/8669          | 100/2944/5468        |
| worst off: mouths / junctions / elsewhere (m)             | 43.56/5.25/24.75       | 15.84/5.01/24.78     | 21.88/13.77/29.06      | 26.03/14.71/27.63      | 28.83/18.79/28.85    | 23.46/13.77/24.84    | 26.44/7.89/27.8        | 13.01/7.95/24.83     |
| channels raised                                           | 0                      | 0                    | 0                      | 0                      | 0                    | 0                    | 0                      | 0                    |
| grades over the class (m): main/local/mountain            | 0/108/39               | 0/0/0                | 0/197/223              | 0/0/0                  | 0/89/0               | 0/0/0                | 0/97/146               | 0/0/0                |
| cover thin / breached of stations                         | 11 / 0 of 519          | 7 / 0 of 712         | 62 / 0 of 1251         | 80 / 0 of 1634         | 9 / 0 of 150         | 7 / 0 of 240         | 12 / 0 of 432          | 29 / 0 of 688        |
| edited rock area (m²); soil on rock L9 / L12              | 774726; 125052 / 12518 | 525800; 76813 / 7797 | 740700; 147339 / 13187 | 714820; 123090 / 11131 | 351715; 73290 / 5868 | 377790; 65638 / 5235 | 802046; 120216 / 12120 | 647914; 93331 / 9025 |
| face L12 axis/lip/hang (m)                                | 0.1/0.58/0.92          | 0.08/0.61/0.83       | 0.15/0.63/1.05         | 0.08/0.57/1.05         | 0.1/0.46/0.48        | 0.04/0.53/0.78       | 0.12/0.51/0.96         | 0.4/0.47/1.14        |
| slit L12 (m), length > 5 cm                               | 5.21, 1720             | 2.42, 1067           | 1.37, 1161             | 1.53, 1050             | 2.38, 403            | 2.37, 469            | 2.53, 1131             | 4.38, 759            |
| passage wall uncovered L12 (m)                            | 9.93                   | 8.33                 | 14.32                  | 10.46                  | 9.02                 | 6.47                 | 13.75                  | 15.9                 |

The checks hold or improve on most seeds: no channel raised, no grade over its class, the road off its design at the mouths down on three seeds (1983: 1,220 to 84 m, the worst 43.6 to 15.8 m; up on 4, 81 to 181 m), fewer spikes on 1983 and 7, the passage wall better covered on three. Two regress. Seed 4 has 36 steps, up to 0.52 m, all at `portal63` on link 455, where the profile leaves a hairpin's climb on the surface that the whole-link design kept in a bore; the legs meet in the stack there, with a 46 m spike (TODO, Known Gaps). Seed 7's thin cover rises from 12 to 29 of its stations (none breached), and its worst face axis from 0.12 to 0.40 m, with the longer bores.

**Niklas's three sites.**

- _The red road near seed 1983's 2.1 km tunnel_ (link 259): the record's design lies within 1.5 m of the ground the aligner read, before and after. The drawn ground (level 12 with the render detail, before the edits) lies 4 to 14 m under that ground along the 360 m in view, so the formation stands on fill the whole way: 2,846 m² of fill and no cut before, 2,918 m² after across the sections (`tools/crossSection.preview.ts`). Over 300 points of road on the ground on seed 1983 the drawn ground lies a mean 1.7 m under the aligner's (median −0.1 m, 5% −9.4 m, 95% +4.8 m; 41 points more than 4 m under, 21 more than 4 m over). Not the profile but the ground it reads: D-554. The renders before and after (`cam/`) are near alike.
- _Seed 1983's switchback on link 604_ (596 in the generator-27 records): the legs stand 2.7 m apart in plan, 44.4 m apart in height before and 36.7 m after; the short bores beside it, whose mouths stood 36 to 44 m off their design, are gone, and the road runs on the surface. The legs still sit some 11 to 25 m off their designs through the stack's blend: legs that close in plan are the router's to part (Known Gaps).
- _Seed 7's link 124_: the leg the stack lifted 27.8 m beside a mouth (the worst stretch off its design on the seed before) is no longer among the seed's 30 worst (the 30th now 10.1 m); the legs still overlap in plan, which is the router's (Known Gaps).

## Appendix: the ground the profile reads, WP-2.93a (2026-12-12)

D-554 (a): the router keeps the level-5 relief; the profile and the structures read the drawn ground at the plan's points (D-560: the level-6 data tile through its Catmull-Rom with the render detail's two octaves of 100 and 50 m, `drawnBaseHeight`, equal to the renderer's level-12 surface before the edits within a millimeter). Before is generator 27 (`main` at 3500641, the records in `tools/out/wp293a/before/`), after is generator 28; the plans differ only where a world's settlements or edits do, so most differences are the profile's ground. Output in `tools/out/wp293a/` (`index.md` there).

**The candidates** (seed 1983, 300 points of road on the ground, `tools/profileGround.preview.ts`; the drawn ground less the candidate, m):

| candidate                               | mean  | RMS  | 5%    | median | 95%  | past ±4 m |
| --------------------------------------- | ----- | ---- | ----- | ------ | ---- | --------- |
| level-5 relief, bilinear (generator 27) | −1.09 | 6.91 | −6.49 | −0.13  | 4.62 | 55        |
| level-6 data, Catmull-Rom               | 0.07  | 1.10 | −0.67 | 0.00   | 0.88 | 4         |
| level-9 facets (the mesh at level 9)    | −0.09 | 1.09 | −0.35 | −0.00  | 0.27 | 1         |
| level-6 data with the render detail     | 0.00  | 0.00 | 0.00  | 0.00   | 0.00 | 0         |

Level 9 cannot be synthesized (the data stops at level 6); its surface is the level-6 data and the detail, read at level 9's vertices. The level-6 tiles cost about what a level-5 tile does (153 against 143 ms on lavapipe), 2,024 of them on seed 1983 besides the router's 1,261.

**The drawn ground less the profile's ground** (`tools/crossSection.preview.ts`, `SAMPLE=300`, with the settlements' folds):

| seed | before: mean (m) | 5% / 95% (m)  | past −4 / +4 m | after: mean | 5% / 95%     | past ±4 m |
| ---- | ---------------- | ------------- | -------------- | ----------- | ------------ | --------- |
| 1983 | −1.09            | −6.49 / 4.62  | 35 / 20        | 0.00        | −0.00 / 0.00 | 0         |
| 4    | −1.43            | −11.39 / 5.36 | 42 / 26        | 0.00        | −0.00 / 0.00 | 0         |
| 27   | −0.38            | −6.90 / 5.20  | 23 / 20        | −0.00       | −0.00 / 0.00 | 0         |
| 7    | −2.75            | −15.40 / 3.21 | 55 / 13        | −0.00       | −0.00 / 0.00 | 0         |

**The red road** (seed 1983, link 259, 19 sections every 20 m from Niklas's camera): before, no cut and 3,052 m² of fill, the design 4.3 to 14.3 m over the drawn ground; after, 63 m² of cut and 120 m² of fill, the design within −1.0 to +4.0 m of it.

**Bores, gorges, arches, causeways** (as WP-2.93's tables; before on the generator-27 record):

| seed |        | bores | km    | longest (m) | shortest | median | covered < 60 m | least rock over a crown (m) | gorges | km    | deepest cut (m) | runs past 30 m | arches over valleys (km) | causeway km |
| ---- | ------ | ----- | ----- | ----------- | -------- | ------ | -------------- | --------------------------- | ------ | ----- | --------------- | -------------- | ------------------------ | ----------- |
| 1983 | before | 28    | 10.08 | 2934        | 78.2     | 152.9  | 2              | 2.0                         | 150    | 16.22 | 31.7            | 5              | 32 (11.6)                | 55.5        |
| 1983 | after  | 115   | 23.62 | 3624        | 72.6     | 139.2  | 0              | −8.8                        | 1320   | 40.09 | 48.9            | 29             | 92 (14.7)                | 327.7       |
| 4    | before | 35    | 19.80 | 4514        | 78.6     | 229.3  | 1              | −6.5                        | 236    | 27.15 | 34.1            | 2              | 66 (16.7)                | 83.8        |
| 4    | after  | 127   | 34.57 | 4274        | 72.5     | 139.3  | 3              | −6.3                        | 1647   | 56.42 | 53.7            | 39             | 177 (22.6)               | 375.9       |
| 27   | before | 12    | 3.70  | 1433        | 88.1     | 143.2  | 0              | 20.9                        | 118    | 11.13 | 30.0            | 0              | 32 (9.6)                 | 52.5        |
| 27   | after  | 31    | 4.14  | 434         | 72.6     | 110.0  | 0              | 17.6                        | 1175   | 34.62 | 37.6            | 14             | 48 (10.0)                | 322.8       |
| 7    | before | 29    | 9.93  | 2180        | 73.0     | 196.7  | 0              | 1.6                         | 213    | 17.85 | 41.0            | 3              | 64 (22.6)                | 71.5        |
| 7    | after  | 95    | 20.38 | 1160        | 72.4     | 137.9  | 1              | −5.8                        | 1476   | 47.84 | 61.6            | 35             | 133 (25.7)               | 335.8       |

No road on the ground is past its class's maximum, before or after, on any seed. The structures grow because the profile now sees the level-6 relief the router never saw: a spur the plan crosses on the level-5 ground's smooth flank is a bore or a cut past the class's deepest, a hollow a causeway (D-561).

**Cut and fill on the ground per class** (M m², cut / fill, cut : fill; "before on the drawn ground" is the generator-27 design measured on the ground the renderer draws, `ON=`):

| seed | class         | before on the level-5 ground | before on the drawn ground           | after             |
| ---- | ------------- | ---------------------------- | ------------------------------------ | ----------------- |
| 1983 | great         | 1.99 / 1.21, 1.65            | 5.34 / 8.22, 0.65; fill to 95.3 m    | 5.79 / 3.51, 1.65 |
| 1983 | cart          | 1.80 / 1.28, 1.41            | 11.04 / 18.46, 0.60; fill to 100.1 m | 7.68 / 4.80, 1.60 |
| 1983 | mountain road | 0.20 / 0.14, 1.46            | 0.36 / 1.56, 0.23; fill to 104.7 m   | 0.40 / 0.24, 1.66 |
| 4    | great         | 2.00 / 1.30, 1.54            | 4.48 / 9.70, 0.46; fill to 195.6 m   | 5.53 / 3.32, 1.67 |
| 4    | cart          | 2.08 / 1.44, 1.45            | 11.45 / 20.94, 0.55; fill to 156.3 m | 8.46 / 5.31, 1.59 |
| 4    | mountain road | 0.55 / 0.36, 1.51            | 0.26 / 8.10, 0.03; fill to 90.1 m    | 0.97 / 0.59, 1.64 |
| 27   | great         | 2.00 / 1.24, 1.62            | 5.32 / 8.83, 0.60; fill to 79.4 m    | 5.77 / 3.51, 1.64 |
| 27   | cart          | 1.98 / 1.42, 1.40            | 12.67 / 19.63, 0.65; fill to 77.2 m  | 8.62 / 5.40, 1.59 |
| 27   | mountain road | 0.04 / 0.03, 1.17            | 0.06 / 0.12, 0.46; fill to 37.5 m    | 0.08 / 0.05, 1.42 |
| 7    | great         | 1.73 / 1.11, 1.56            | 3.96 / 9.78, 0.40; fill to 94.0 m    | 4.71 / 2.94, 1.60 |
| 7    | cart          | 1.87 / 1.33, 1.41            | 9.17 / 25.54, 0.36; fill to 174.3 m  | 7.43 / 4.62, 1.61 |
| 7    | mountain road | 0.40 / 0.21, 1.87            | 0.27 / 4.38, 0.06; fill to 93.0 m    | 0.67 / 0.41, 1.62 |

On the level-5 ground the generator-27 designs balanced at 1.17 to 1.87 (D-550); on the ground the renderer draws they stood on fill (0.03 to 0.65), and the earthworks were two to four times what the profile believed. After, the designs balance at 1.42 to 1.67 on the drawn ground, with 31 to 44% less earthwork on great roads and 57 to 65% less on cart roads than the generator-27 designs there.

**Cost** (`tools/profile.preview.ts`, `GROUND_COST=1`; one core, lavapipe session, measured while other runs shared the machine, so high):

| seed | profile and structures before (s) | after (s) | reading the ground (s; µs a point) | ground and profile (s) | slowest link, ground and profile (s) | the pool's share (s) |
| ---- | --------------------------------- | --------- | ---------------------------------- | ---------------------- | ------------------------------------ | -------------------- |
| 1983 | 4.08                              | 5.05      | 7.67 (3.55)                        | 12.72                  | 0.60 (link 596)                      | 1.59                 |
| 4    | 6.44                              | 6.62      | 8.53 (3.96)                        | 15.14                  | 1.53 (link 17)                       | 1.89                 |
| 27   | 4.32                              | 4.56      | 9.30 (4.06)                        | 13.86                  | 0.52 (link 693)                      | 1.73                 |
| 7    | 4.00                              | 4.25      | 6.08 (3.39)                        | 10.33                  | 0.78 (link 473)                      | 1.29                 |

The pool's share is the larger of the total over eight workers and the slowest link: 1.3 to 1.9 s, within D-554's 3 s. The data tiles under the plans, 1,641 to 2,163 a world, are synthesized on the main thread's GPU besides the router's 1,016 to 1,304.

**The edits' checks** (`tools/edits.report.preview.ts` on the generator-27 sites with seed 4's `portal63` added as a window, `tools/out/wp293a/{before,after}/edits/`; the portals' windows are the record's own, so they grow with the bores):

| check                                                     | 1983 before      | 1983 after       | 4 before          | 4 after           | 27 before         | 27 after       | 7 before         | 7 after           |
| --------------------------------------------------------- | ---------------- | ---------------- | ----------------- | ----------------- | ----------------- | -------------- | ---------------- | ----------------- |
| bores (windows)                                           | 28 (82)          | 115 (256)        | 35 (96)           | 127 (281)         | 12 (51)           | 31 (89)        | 29 (85)          | 95 (217)          |
| spikes (at portals)                                       | 107 (88)         | 431 (415)        | 121 (97)          | 315 (298)         | 43 (18)           | 57 (41)        | 116 (90)         | 258 (242)         |
| spikes at the other sites                                 | 19 of 26         | 16 of 26         | 24 of 26          | 17 of 27          | 25 of 27          | 16 of 27       | 26 of 27         | 16 of 27          |
| steps, worst (m)                                          | 0, 0             | 0, 0             | 36, 0.52          | 0, 0              | 0, 0              | 0, 0           | 0, 0             | 64, 0.43          |
| road > 1 m off design: mouths / junctions / elsewhere (m) | 84/2223/5268     | 1680/6936/9759   | 181/2708/4486     | 390/7002/10292    | 238/2523/2737     | 294/4374/4595  | 100/2944/5468    | 614/4836/11883    |
| worst off: mouths / junctions / elsewhere (m)             | 15.84/5.01/24.78 | 35.84/14.1/24.67 | 26.03/14.71/27.63 | 27.48/14.79/31.67 | 23.46/13.77/24.84 | 26.29/18.93/24 | 13.01/7.95/24.83 | 21.11/22.43/23.43 |
| channels raised                                           | 0                | 0                | 0                 | 0                 | 0                 | 0              | 0                | 0                 |
| cover: stations under 8 m, breached (of)                  | 7, 0 (712)       | 1, 0 (1137)      | 80, 0 (1634)      | 1, 0 (2127)       | 7, 0 (240)        | 0, 0 (94)      | 29, 0 (688)      | 2, 0 (1029)       |

- _Seed 4's `portal63`_ (link 455): before, 36 steps up to 0.52 m (corridors) and spikes to a 46 m break; after, no bore there, the road climbs the spur in a shallow cut, and the window at the same place has no step and two creases (worst break 3.1). The renders in `portal63/` show the stepped bank gone.
- _Seed 7's `portal174`_ (link 714): a new hairpin of the same kind, 64 steps up to 0.43 m (other corridors), where generator 27 had no bore.
- The road on the ground off its design by more than 1 m grows two to three times, most at the new mouths and at junctions (D-563); seed 1983's worst, 35.8 m, at link 596's mouths. The worst away from mouths and junctions stay at the same places as before (24 to 32 m).
- No channel is raised, no bore's cover is breached, and the spikes at the benchmark sites fall on every seed.
