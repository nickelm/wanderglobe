# Dossier: the settlement generator as it is (seed 1983, 2026-12-25)

Paths are under `packages/wanderglobe/` in `/home/user/wanderglobe/.claude/worktrees/settlements`. Marks: **[ran]** measured by me, **[read]** from the code, **[inf]** inferred.
Raw outputs: `/tmp/claude-0/s/277912194949/scratchpad/cities/` (tool report, PNGs) and `/tmp/claude-0/s/277912194949/scratchpad/audit/` (`plan.audit.ts`, `drawn.audit.ts`, `sites.audit.ts`, `water.audit.ts`, `sites.json`, `water.json`, `vitest.config.mjs`). No repo file was changed; the unit tests were not run.

## 1. Shape of the system

```
graph.settlements -> settlementWorld()/settlementInput()  (settlements/fromGraph.ts:51,194; main thread)
  -> worker CityCore.handle {type:'plan'}                 (workers/cityCore.ts)
     planSettlement(input, seed, {radius, fieldSeed})     (settlements/plan.ts:375)
     packPlan(plan): PackedPlan                           (settlements/pack.ts:199)
  -> CityLayer (render/world/city/cityLayer.ts): 1 km chunks x 3 LODs, ground fields, lights, plumes
  -> onPlan -> map urban texture; obstacles/sources.ts townSource -> collision
```
Planning is **on demand near the camera**, never stored, not part of the `contract` entry. So plan changes do not move the contract digests and need no `GENERATOR_VERSION` bump [inf], **unless** settlements begin to edit the terrain or the graph.

Which "three sizes"? The organic planner (`planOrganic`, plan.ts:518) lays out **city, town, village**. `planHamlet` (plan.ts:1298) is a separate simple layout; farmsteads (`addFarmsteads`, plan.ts:1537) are scatter round towns and villages, not graph settlements.
Tiers (`tierOf`, tiers.ts:13): city >= 10,000; town >= 1,000; village >= 100; hamlet below.
Seed 1983 has 6 cities, 65 towns, 2,863 villages, 11,877 hamlets [ran]. Settlements are sorted by population, so index i = rank and key = `s${i}`.

## 2. Types and signatures

`settlements/types.ts`
- `Tier` :12, `Style` :20 {Western0, Mediterranean1, Nordic2, Arid3, Tropical4}, `StreetKind` :32 {Arterial, Major, Minor, Lane, Path, Stairs}, `STREET_HALF_WIDTH = [7,6,4,3,1.5,1.5]` :43 (**14 m main street, 6 m lane**: far too wide for our look; global per kind, not per street).
- `District` :46, `Ground` :68 {Courtyard, Garden, Park, Square, Yard, Paving, Gravel, Green, Cemetery}, `Roof` :84, `BuildingKind` :88 {House, Terrace, Perimeter, Workshop, Warehouse, Civic, Landmark, Farm, Barn} (no inn, shop, smithy, shrine), `Extra` :105, `LandmarkKind` :111, `PlaceKind` :150 {Mill, Forge, Kiln, Quarry, Market, Warehouse, Port, Bridge}.
- `SettlementInput` :186 {key, name, center, population, tier, style, flavor, outline[24 radii], arterials[{points, roadClass}], ways?, rivers[{points, halfWidth}], brooks?, coasts, port, anchors?, ground{height(x,y), water(x,y)}}.
- `Street` :214, `Block` :221, `Parcel` :232 {polygon, block, frontage}, `Building` :239, `Landmark` :263, `CandidatePlace` :278, `Pad` :303, `WallSection/Tower/Gate/TownWall` :318-353, `PlanMetrics` :369, `SettlementPlan` :397.
- Absent: doors, building names/roles, history, retaining walls, terraces, stairs geometry, fences, trees, props.

Signatures
```ts
planSettlement(input: SettlementInput, seed: WorldSeed, opts: PlanOptions): SettlementPlan   // plan.ts:375
packPlan(p: SettlementPlan): PackedPlan                                                      // pack.ts:199
packedBuffers(p: PackedPlan): ArrayBuffer[]          // explicit transfer list                  pack.ts:293
class FieldIndex(plan); chunkField(index, ci, cj): Uint32Array                                // pack.ts:307,420
settlementWorld(graph, radius, ground, biomeOf, rivers, roads?): SettlementWorld              // fromGraph.ts:51
settlementInput(w, i, anchors = []): SettlementInput                                          // fromGraph.ts:194
new SettlementFrame(center, radius).toPlane(x,y,z) / .toSphere(x,y,out)                       // frame.ts:9
exportSettlement(plan: PackedPlan, radius): SettlementExport    // game data; only tests use it  exports.ts:31
buildingColliders(plan: PackedPlan): BuildingCollider[]                                       // colliders.ts:24
footprintGround(g: GroundAt, cs, x, y): [lo, hi] | null                                       // footing.ts:58
planWall(o: WallInput, r: Rng): TownWall | null; isWalled(tier, population)                   // walls.ts:231,37
organicCore(o: CoreOptions, r: Rng): OrganicCore                                              // oldCore.ts:152
subdivideBlock(block, targetArea, minFrontage, r, maxParcels = 400): RawParcel[]              // parcels.ts:41
buildGraph(lines: GraphLine[], snap, merge = 3); faces(g)                                     // graph.ts:39,203
```

`PackedPlan` (pack.ts:26): key, name, tier, style, center, coreRadius; `buildings: Float32Array` stride **16** (:20) = [x, y, angle, halfLength, halfWidth, height, roofRise, roof, wallColor, roofColor, extras, kind, block, landmark, floors, **spare 0**]; blockPoints/blockOffsets/blockInfo[district, ground, meanHeight, area]; streetPoints/streetOffsets/streetKinds; landmarks; wall; places; plumes; pads; bounds; mask (40 m cells). Parcels and metrics are **not** packed.
Local frame: x east, y north, meters, gnomonic about the center. A building's long axis is local u at `angle`; its **front is the -v side**.

RNG streams: `settlements/{streets,districts,parcels,buildings,landmarks,farmsteads,walls,sites}`, forked by key. Give each new part its own stream (Rule 5) and take trig from `core/exact.ts`.

## 3. What each size is today

### Metrics from tools/cities.preview.ts [ran]
Command, from the worktree root: `SEEDS=1983 DRAW=2 CITIES=12 OUT=<dir> REPORT=<dir>/report.md npx vitest run --config vitest.tools.config.ts tools/cities.preview.ts` (9.6 s).
Planned: 6 cities, 12 towns, 12 villages, 12 hamlets. The tool uses the coarse 128 grid (6.1 km cells) and passes no rivers.

| | city | town | village | hamlet |
|---|---|---|---|---|
| mean plan time (ms; max) | 141 (292) | 31 (88) | 7 (13) | 1 (2) |
| mean buildings | 1358 | 444 | 75 | 8 |
| grid order (0 = none) | 0.37 | 0.34 | 0.23 | 0.78 |

Streets, all plans: arterial 46 km, major 69, minor 12, lane 247, path 0, stairs 0. Walls: 11 plans, 32 km, 34 gates (14 on roads), 569 towers.
The tool's own checks (steep vehicle streets, outside parcel, no frontage, in water) all read 0.

### Larger sample, same coarse ground (6 cities, 40 towns, 60 villages, 200 hamlets) [ran]
| | city | town | village | hamlet |
|---|---|---|---|---|
| buildings / parcels | 8149 / 13427 | 15532 / 23423 | 4064 / 4725 | 1455 / 1055 |
| parcels with no building | 39% | 35% | 25% | 0 |
| overlapping building pairs | 0 | 0 | 0 | 0 |
| buildings touching a street strip | 6 | 44 | 15 | 0 |
| plans with a disconnected street net | 1 of 6 | 2 of 40 | 0 of 60 | 97 of 200 (*) |
| street ends of degree 1 | 30 | 147 | 133 | 961 (*) |

(*) My test joins streets only at shared vertices (1 m), so hamlet arms that meet a ring mid-segment count as apart. Treat the hamlet figures as an artifact until checked; the city and town figures come from graph edges with shared nodes and are better evidence, though the method is the same.

### City (>= 10,000)
- Streets: Voronoi wards (oldCore.ts:99,152) round a square, one half Lloyd step, Dijkstra radials. `TIER_PLAN` (plan.ts:416): ring 0.3 r in 300-900 m, ward spacing 70-180 m, square inradius 34 m, 4 radials. Each polyline is a straight ward edge; nothing is smoothed.
- Plots: `subdivideBlock` splits by oriented box; `DISTRICT_RULES` buildings.ts:28 (OldCore 240 m2, frontage 6 m).
- Buildings: one box per parcel (`parcelBuilding`, buildings.ts:114), 3 m floors, at most 5 floors.
- Slopes: a steep street is only relabeled Path/Stairs (plan.ts:269); wards over 0.35 slope stay empty.
- Greens: Park/Green/Square is a ground color of a block. No trees, hedges or fences.
- Walls: `planWall` follows the ring's ward edges; 9 m high, 2.6 m thick, towers every 80 m.
- Weak points seen in the drawings: star-shaped wall with a tower at each notch (Pevaina 89 towers, **1 gate**); honeycomb of polygon blocks; hollow blocks with only the rim built; blank wards inside the walls; suburbs a single file of cells along the road for about a kilometer; dead-straight main street.

### Town (1,000-9,999)
- As the city with ring 0.4 r in 110-400 m, spacing 60-130 m, square 28 m, 3 radials. Walled from 2,500 (`WALL_TOWN_POPULATION`, walls.ts:34; D-186); wall 7.5 m high, 2.2 m thick, towers every 70 m. Farmsteads outside.
- Weak: the same honeycomb and star wall; the arterial can end as a stub beside the square; large blank wards inside the wall.

### Village (100-999)
- As above without ring or wall; spacing 42-72 m, square 22 m, 2 radials; temple, well, 60% mill; the smithy is the nearest house relabeled Workshop (plan.ts:1494).
- Weak: 14 m wide straight arterial; houses alone in rectangles, not lining the street; lanes round empty wards; farmsteads with no path to them; Theinby has **68 buildings for 130 people**.

### Hamlet (< 100)
- `planHamlet`: a ring of 12 plots round a green, or two straight lanes crossing in an X; `VILLAGE_PLOT` village.ts:23; one garden block, a rectangle that also covers the lanes.
- **Bug: houses along the arms stand with their backs to the lane.** plan.ts:1372 and :1390 use `angle: side > 0 ? a + Math.PI : a`; the front is -v, so it should be `side > 0 ? a : a + Math.PI`. [ran]: 865 of 1,455 hamlet buildings (barns included) have the back nearer a street than the front. Plots round a green are right.

### Other bug
- `addStreets` (plan.ts:252) divides by segment length: a zero-length segment gives grade NaN, `NaN > GRADE_LIMIT` is false, and the street stays a vehicle street whatever its slope. [ran] on the fine grid: city 2 of 2,584 streets, town 3 of 2,205, village 20 of 1,540.

## 4. Slopes: the planner does not see the ground the houses stand on

Planner ground = `globalMapSampler` bilinear on the global grid (1.53 km cells at 512/face), cached on a 30 m lattice (`GroundCache`, tensorField.ts:26). Drawn ground = level-6 tiles (48 m samples) plus render detail plus edits.
[ran] fine world, EditsTwin with river channels but **no road corridors**; 6 cities, 12 towns, 16 villages, 16 hamlets; planned through `settlementInput` with the 512 grid.

| | planner slope p50 / p95 | drawn slope p50 / p95 | footprint relief p50 / p95 / max (m) | footprints over 1 m | non-arterial streets > 10% / > 25% (drawn) |
|---|---|---|---|---|---|
| city | 0.008 / 0.033 | 0.035 / 0.148 | 0.43 / 1.89 / 7.70 | 16% | 8% / 1% |
| town | 0.022 / 0.163 | 0.036 / 0.272 | 0.43 / 3.32 / 9.22 | 21% | 11% / 3% |
| village | 0.011 / 0.145 | 0.040 / 0.255 | 0.53 / 3.47 / 12.79 | 37% | 27% / 5% |
| hamlet | 0.026 / 0.117 | 0.077 / 0.201 | 1.06 / 2.90 / 5.23 | 53% | 42% / 3% |

- Street grade above is the steepest 12 m step along the street, not its mean.
- Example: Dradraustad (village 607): planner median slope 0.009, drawn 0.216; 62 of 98 streets over 10%.
- The renderer hides it: the floor sits at the **highest** ground under the footprint and a plinth fills down (`PLINTH = [0,24,20,20]`, cityMesh.ts:97,422). Nothing floats, but houses get tall blank bases.
- `Pad`s (`largePads`, plan.ts:1825: >= 1500 m2 and > 3 m relief) are computed and packed; **no code passes them on**: `TerrainEditsOptions.pads` exists (world/edits/terrainEdits.ts), but `terrainEditsFor` sets `pads: []` (assemble.ts:25). Settlements make no terrain edits today.

**The water mask has the same fault and it is worse.** Water comes from the same coarse cells. With the 512 grid, plans with **no building at all** [ran]: 1 of 6 cities (Eroa, 15,400 people), 5 of 65 towns (Rewime, Woawokipo, Waurailo, Heikrorby, Kolodal), 13 of 400 villages, 4 of 400 hamlets. Most, not all, carry the coast flag. I take the cause to be the center reading as water [inf]: 1 / 7 / 11 / 2 centers do. The 128-grid tool does not show this (it draws Kolodal with 231 buildings), so a harbor must be tested on the 512 world.

### How to get the drawn ground
- `drawnGroundSampler(tiles, radius, noise, lambdas?)` (world/networks/fineGround.ts:71), `renderDetailNoise(seed)` :61, `planGroundTiles(points)` :45, `PROFILE_GROUND_LEVEL = 6` :42: plain CPU code, usable in a worker given tile heights. It is the ground **before** the edits.
- Tiles come from the GPU `TileSynthesizer`; the alignment worker is handed them. `world/walk/` (build.ts `WalkHost.synthesize(keys)`, jobs.ts) is a second, newer example, and its field is per-place reachability on the drawn ground: read it before writing a walk checker. It counts a town's houses as a flat 0.25 share (walk/ground.ts:40), not as footprints.
- In Node: `previewWorld(gpu, params, COARSE_RESOLUTION, DEFAULT_GLOBAL_RESOLUTION)` + `EditsTwin(synth, edits, params)` `.load(dirs)`, `.base(dir)`, `.final(dir)` (tools/editsTwin.ts). World from cache, then a few seconds of tiles per dozen settlements on lavapipe; `drawn.audit.ts` in the scratchpad is a working example.

## 5. Consumers of PackedPlan / SettlementPlan

| Consumer | Reads |
|---|---|
| `render/world/city/cityLayer.ts` `CityLayer` :282 | buildings [x, y, hl, hw, block], blocks (area, ground), streets (lights, grass), landmarks, wall, places, plumes, bounds, mask*, key, center, name |
| `render/world/city/cityMesh.ts` | buildings 0-11, style, landmarks, blocks (far prisms), wall |
| `render/world/city/cityGround.ts` | mask fields via `setPlan` :170; `chunkField` texels: `Ground` per block, street segments with **half-width in 1/16 m, 8 bits (<= 15.9 m)** and kind |
| `render/map/infra/urbanTexture.ts` `applyPlan` | center, blockPoints/Offsets, blockInfo district |
| `world/obstacles/solids.ts:501` `townSolids` | buildings 0-6 (via `buildingColliders`), wall, landmarks, center |
| `world/obstacles/sources.ts:245` `townSource` | key, center; at most `TOWN_READS` = 100 new ground points per build :227 |
| `render/showWorld.ts:95,111` | wires `cities.setWorld` and `onPlan` |
| `render/world/sceneObstacles.ts`, `ground/grassLayer.ts` | through CityLayer (`onNearPlan`, `grassTester`, TOWN_GREEN/TOWN_PARK :125) |
| `infra/roadShading.ts`, `forest/canopyShell.ts` | through cityGround |
| `world/settlements/exports.ts` | districts, landmarks, places, gates (tests only) |
| tools: render, contacts, obstacles, saga, benchScene, bench.paths, cities, edits.sites | `planSettlement` or CityLayer |
| tests: settlements, cityRender, obstacles, contacts, materialKit, layering | see section 7 |

Users of styles or the frame only, not of plans: `world/farmland/systems.ts`, `world/walk/*`.
CityLayer API to keep: setWorld, prefetch(indices) :400, setLighting :453, setRuin :463, builtAt :523, grassTester :551, plan(i) :625, townsNear :633, setSiteRuin :708, update :818, onPlan :330, onNearPlan :622.

LOD today: kit < 600 m, boxes < 2 km, block prisms to 12 km, ceiling 15 km (profiles/ground.ts:81); hamlets within 3 km. One merged mesh per 1 km chunk per LOD (one draw), rebuilt on LOD change. **No instancing and no impostors.** Doors do not exist; windows are shader-drawn.

## 6. Integration advice

1. **Keep PackedPlan's base fields valid and add optional ones.** A new generator that fills streets, blocks (with `Ground`), buildings (stride 16, one box per main mass), landmarks, wall, bounds and mask keeps the ground paint, map, grass, trees, far LODs and collision working from the first commit. Add e.g. `streetWidths: Float32Array`, `streetSurface: Uint8Array`, `parts` (instance records), `props`, `terraces`, `retaining`, `stairs`, `doors`, `names`, `walk`. Add every new typed array to `packedBuffers`; `cloneArrays` in cityCore.ts copies top-level typed arrays by itself, but not ones nested in objects.
2. **Street width per street**: `STREET_HALF_WIDTH` is read in pack.ts:147,316 (`builtMask`, `FieldIndex`), cityLayer.ts:569 (`grassTester`), blocks.ts:162, walls.ts:233 and plan.ts. Fall back to the table when the new array is absent. The field format already carries width per segment, so the shader needs no change for width; cobble against dirt needs a new kind or the bits above kind in the segment's third word.
3. **Dispatch**: the clean switch is in `planSettlement` (every tool and test calls it), choosing by style pack. Decide early whether medieval-north serves only `Style.Nordic` (3,565 of 14,811 settlements in the coarse run) or also Western (10,772); most of the best test sites are Western by today's styles. Cultural regions are interim (D-046, D-171).
4. **Ground first.** Give the worker level-6 tiles for the plan's extent (new optional message field), build `ground.height` from `drawnGroundSampler` and `ground.water` from the drawn surface and the river index. Without this, stages 2 and 3 have no real slopes to follow. Replace `GroundCache`'s 30 m step (use 4-6 m near the center).
5. **Terrain edits against on-demand planning: the central design problem.** The whole world's `TerrainEdits`/`EditStack` is built **once at world open** (world/open/openWorld.ts:663, constructor bakes every operator; stack.ts:577), and the kernel, its CPU twin and `HeightService` read it; the plan arrives later, in a worker, when the camera nears. Hooks that exist: `terrainEditsFor({terraces: TerraceFlight[], operators: EditOperator[]})` (dam walls use `operators`; `farmland/terraces.ts` `planTerraces` :295 plans flights at open for the terraced settlements' **fields**, the nearest precedent) and `EditStack.bakedFor(keys)` stack.ts:659, which excerpts the stack for some level-6 tiles. I saw no way to add operators to a live stack. Options: (a) plan all terraced settlements at world open (14,800 plans: 65 towns and 6 cities cost about 3 s at the measured mean times, villages about 20 s, before any drawn-ground tiles); (b) invalidate and rebake the affected tiles when a plan arrives; (c) keep edits small and draw terraces as kit pieces over the ground (does not meet "all through the terrain edit API"). The edits dossier should settle it. The planner must read the ground **before its own edits**, or it depends on itself.
6. **Edit order**: river channels are protected last and roads own their corridors; a terrace under an arterial must yield to the road's profile. The planner's `arterials` are the roads as the terrain draws them in the app (`infra.roadLines`, showWorld.ts:108); the tools and tests that omit `roads` get the graph's lines, so the same settlement can plan differently there.
7. **Reuse**: geom.ts (`SpatialHash`, `clipHalfPlane`, `minAreaBox`, `pointInPoly`, `segIntersect`), graph.ts faces, blocks.ts `insetPolygon`, `boxesOverlap` (village.ts:41), footing.ts, frame.ts, landmarks.ts names (`Toponymy`), `PALETTES` (styles.ts:184), which is the natural seed of the style pack. walls.ts works on any ring, but feed it a smoothed one. **Do not reuse** the Voronoi core for medieval-north: it causes the honeycomb and the star wall.
8. **Colliders** are one box to the eaves with no door opening. The enterable inn needs its own solids (walls with a gap, a floor) in `townSolids`.
9. **Game data** belongs in `exportSettlement`: extend `SettlementExport` with doors, shops, spawns, walkable areas, names. The generator must stay ignorant of the game (Rule 14).
10. **Rivers and brooks**: `settlementInput` fills them only if the caller passes `riverIndex.segments` and `brooks`, as showWorld.ts:95-105 does. The cities tool passes neither.

## 7. Constraints

- tests/settlements.test.ts pins: a town >= 300 buildings and >= 30 blocks; outsideParcel, noFrontage, inWater, steepVehicle = 0; determinism; a brook "moves nothing else"; lanes on a 15% slope; hamlet 3-10 buildings within about 100 m; round village green; no building over 5 floors except landmarks; walls, anchors, mask; `settlements/` imports no renderer, app or worker. tests/cityRender.test.ts: 12-200 triangles per building, about 10 per prism block, ruin patch under 2 ms. A kit house will exceed 200, so the budget must change openly.
- `world-design.md` "## Settlements" (line 97) and `visual-style.md` change in the same commit as behavior.
- **Blender GLB kit against the repo's rules**: the engine "loads no external assets beyond its three fonts" and models are "built in code from JSON specs" (CLAUDE.md Stack, Rule 11). Only Nornir may load CC0 assets, with provenance. Needs a decision entry and a guide change, or the kit lives in `apps/nornir`.
- **Id reservation against "never push to main"**: P-/D- ids are normally reserved by a commit pushed to `main` (D-133). The user's instruction wins; use provisional ids and say so.
- The user names `docs/proposals/settlements.md` and `docs/settlements/report.md`; the repo's convention is `P-nnn-slug.md` in a workspace's `docs/proposals/`.
- Related proposals: P-010 (settlement planner), P-028 (cozy houses, open; recommends a house grammar plus kit models for role buildings), P-042/P-043 (edits). Decisions: D-046, D-067, D-068 (organic, no grids), D-142, D-171-D-173, D-186-D-188 (walls), D-640 (plinths), D-1007 (brooks).

## 8. Candidate sites on seed 1983 (fine world, drawn ground) [ran]

`s50`/`s95` = drawn slope percentiles inside the outline, relief in m, river = distance from center to channel line. Sampled all cities and towns, 420 villages, 160 hamlets; then, among population >= 40 in Western/Nordic, up to 80 near a river (< 250 m) and 80 near water. Not an exhaustive ranking. Road corridors were not in the ground, and buildability was not tried.

| Theme | i | Name | Style, pop | Notes | lat, lon |
|---|---|---|---|---|---|
| hillside | 41 | Reil | nordic 1,900 | s50 0.171, relief 103, elev 811, taiga | -55.6531, -82.2374 |
| hillside | 58 | Stihaa | nordic 1,400 | s50 0.199, s95 0.38, port flag, no water inside | 53.6914, -42.4223 |
| hillside | 193 | Min | nordic 870 | s50 0.141, relief 53 | 51.3231, -66.1586 |
| harbor | 386 | Bedeirstad | nordic 750 | 29% water, s50 0.127, relief 43, 1 road, taiga; port flag off | 42.5385, -89.6484 |
| harbor | 665 | Stauthby | nordic 610 | 36% water; **today's plan is empty** | 56.0002, -51.3334 |
| harbor | 15 | Choma | western 4,500 | real port, 38% water, cold desert | 35.6451, -34.8047 |
| ford | 88 | Haath | nordic 940 | river 60 m wide, 38 m from center, 2 roads, gentle | 39.0633, -65.0391 |
| ford | 102 | Sind | nordic 930 | river 92 m, 16 m from center, s50 0.121 | 24.0491, -73.4766 |
| ford + hill | 33 | Mevostad | western 2,300 | river 99 m, 66 m from center, s50 0.17, 2 roads | -50.9693, -178.6987 |
| plain | 23 | Grauvuth | nordic 3,100 | s50 0.013, relief 8, 3 roads, walled size | 43.2373, -88.9453 |
| plain | 8 | Dilmaulerby | nordic 7,500 | s50 0.008, relief 11, largest nordic | 42.0851, 169.8047 |
| mountain | 69 | Taunmath | nordic 1,200 | elev 859, relief 118, s50 0.19 | -20.837, -52.3828 |
| mountain | 1427 | Kard | nordic 340 | elev 818, relief 64, s50 0.186 | 43.0162, -159.9642 |
| hamlet | 11841 | Bekroby | nordic 20 | nearly flat, stream 268 m off | 43.1225, -76.2782 |

- **There is no Nordic city** (largest Nordic is Dilmaulerby, 7,500, a town). The six cities are Western or Tropical; the likeliest for a city render are Naurd (i=1, 28,400) and Krenstad (i=5, 10,700), both Western. A city in medieval-north therefore needs the pack mapped to Western or a tool override.
- Widths of 60-99 m are the river index's channel widths: a bridge, or a wide shallow ford, more than a stepping-stone ford.
- Very steep villages exist (Skoheth i=1652, s50 0.473; Faansurn i=1761, 0.423) and make good stress tests.
