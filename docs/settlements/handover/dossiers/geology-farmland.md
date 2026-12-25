# Dossier: site facts for a settlement (geology, farmland, rivers, roads, walk, obstacles, query)

Paths are under `packages/wanderglobe/` (`src/world/…` shortened to `w/…`). [run] = I executed it on seed 1983
(coarse CPU world); everything else is read from the source, not run. No GPU world, test or render was run.

## 0. Short answers

| Question | Source | State |
| --- | --- | --- |
| Rock at the place | `RockFunction.sample` (`w/geology/rockAt.ts:257`) | works headless, no GPU [run] |
| Building stone | none | WP-2.76 unbuilt; write a helper (section 1) |
| Soil | none | derive from cover rock, cover depth, moisture (section 1) |
| Biome | `world.maps.biome[graph.settlements.cells[i]]`, finer `global.finish.biome` | works |
| Real slope | `HeightService` / `tileGround` / `WorldQuery.slope` | needs level-6 tiles (GPU, lavapipe here) |
| Planning input today | `settlementInput` (`w/settlements/fromGraph.ts:194`) | works; coarse ground |
| River | `riverIndex.segments` + `riverIndex.source.brooks` | works after the global pass |
| Ford, bridge | `fordRecords`, `bridgeRecords`, `alignments.crossings` | need alignments |
| Harbor, coast | flags, `nodes[].ports`, `input.coasts` | works |
| Mountain pass | `graph.routes` (kind Pass), `RouteList.roads` | works |
| Fields | `settlementFields`, `FarmlandWorld` | works |
| Roads arriving | `input.arterials`, or `Alignments` | works; under 650 people only bearings |
| Tree exclusion | `CityLayer.builtAt` (40 m mask) | render layer only |

## 1. Rock, building stone, soil

```ts
new RockFunction(record: GeologyRecord)                         // w/geology/rockAt.ts:76
  .sample(d, h, out: RockSample, surface?: number): RockSample  // :257
  .coverAt(d): RockKind        // :300
  .coverDepthAt(d): number     // :141
newRockSample(): RockSample
// RockSample { rock, bedrock, cover: boolean, coverDepth, domain, unit, intrusion, depth, s, stratum, dip, hardness }
```
- Record: `world.info.geology` (coarse world; optional in the type) or `global.geology`.
- Pass `surface = h` to see the cover (`out.rock`); `out.bedrock` is what lies under it in the same call. For the
  rock of a quarry face below the cover: `sample(d, surface - coverDepth, out)`.
- `RockKind` (`w/geology/rocks.ts:12`): None0 Granite1 Gneiss2 Schist3 Slate4 Quartzite5 Marble6 Sandstone7 Shale8
  Limestone9 Dolomite10 Evaporite11 Basalt12 Tuff13 Serpentine14 Conglomerate15; covers from 16 (`isCover`):
  Alluvium16 Loess17 Till18 AshFall19 DuneSand20. Names in `ROCK_KIND_NAMES`; `ROCK_PROFILES[k].k/.talus/.faceDeg`.
- The older 10-value `Rock` (`w/lithology.ts`, `rockOf(byte)`, `LAYERED=0x80`) is what `maps.lithology` and the
  farmland use. Do not mix the two enums; `LEGACY_ROCK[kind]` converts new to old.
- P-040 "Building stone" (`docs/proposals/P-040-geology.md`, about line 221): stone of the ground under the urban
  extent within a few km; the best within 15 km if the nearest is poor. Geology sets the material, culture the form.

P-040's table, as data for the style pack:

| Rock | As stone | Look |
| --- | --- | --- |
| Limestone | freestone | honey to cream ashlar, carved doorways, stone roofs where it splits |
| Sandstone | good | buff or red |
| Granite | hard | gray massive blocks, few carvings, low stout houses |
| Slate | roofs, poor walls | dark rubble walls, slate roofs |
| Marble | prestige | temples and monuments only |
| Basalt | hard, dark | black walls, light mortar |
| Tuff | soft, carvable | houses carved in rock |
| Dolomite | good | pale gray-white |
| Shale, loess, alluvium | none | brick, timber, rammed earth |
| Gneiss, schist, quartzite | rubble | rubble walls, timber upper floors |
| Till | fieldstone | fieldstone and timber |
| Serpentine | ornamental | inlays in the finest buildings |

Not in the table: conglomerate, evaporite, ash fall, dune sand. We must choose (suggest rubble; none; none; none).

Seed 1983 [run], 14,811 settlements. Surface rock: granite 2706, till 2520, shale 2226, sandstone 1305, gneiss 1189,
limestone 921, loess 831, schist 701, dune sand 555, alluvium 549, basalt 337, dolomite 224, tuff 217, marble 204,
ash fall 202, quartzite 76, evaporite 23, slate 17, conglomerate 7, serpentine 1. Shale, loess, alluvium, ash and sand
are about 30% of sites, so the 15 km fallback runs often, and "no stone" must still yield a good stone base.

Suggested pure helper (none exists), e.g. `w/settlements/buildingStone.ts`:
`buildingStoneAt(rocks: RockFunction, height: (d) => number, center: Vec3d, radius: number): { stone: RockKind; distance: number; roof: 'slate'|'stone'|null; ground: RockKind; coverDepth: number }`.
Sample bedrock at the center, then rings at about 1, 3, 6, 10, 15 km; score = quality - distance; ties by ring then
angle. Discount stone under thick cover (seen depths 16 to 21 m under alluvium). Fixed sample order, `exact.ts` trig.

Soil: no layer. Derive: cover kind and depth; `maps.moisture` 0..1; `HEAVY_SOIL` {Shale, Till, Loess, Limestone} and
`HARD_ROCK` {Granite, Schist, Basalt} in `w/farmland/systems.ts` (legacy `Rock` values); `TileCover` {Beach32,
Marsh33, Gravel34} in `w/biomes.ts` for wet or bare spots of a tile.

## 2. Maps, biome, resolution

- Coarse grid: `COARSE_RESOLUTION = 128` per cube face edge (`w/coarsePass.ts:22`), cells about 6.1 km. Global grid:
  `DEFAULT_GLOBAL_RESOLUTION = 512`, cells about 1.5 km. Level-6 tile texels about 48 to 96 m; drawn ground 3 m.
- `WorldMaps` (`w/pipeline.ts:40`): height, temperature, temperatureRange, precipitation, moisture, runoff, discharge,
  windEast, windNorth, biome, province, lithology, fog and more.
- `FinishResult` (`w/finishWorld.ts:90`): drainage.lakeDepth, rivers, biome, forest 0..255, treeline, lithology?, zones?.
- Samplers (`w/edits/samplers.ts`): `globalMapSampler(map: Float32Array, n) => (d) => number`; `coarseCellOf(d, n)`
  (`w/farmland/systems.ts:242`).
- `w/zones.ts` is presentation (hue, haze, name). Rule 9 and the module say nothing plans from it. Use a zone's
  `name` at most.
- `w/props.ts` no longer exists; props live in `src/render/world/props/`.

## 3. World graph facts at a site (`w/graph/graph.ts`)

- `settlements: SettlementList { cells, points (xyz unit), population, node, flags, names }`, largest first.
  `settlementKind(pop)` :140: city >= 10,000, town >= 1,000, village >= 100, else hamlet.
- Flags :121: PORT 1, RIVER 2, COAST 4 (bit field; harbor = 5 or 7).
- Counts [run]: 6 cities, 65 towns, 2,863 villages, 11,877 hamlets; 850 roads, 13,796 tracks, 6,814 paths, 83 bridges,
  527 crossings, 261 mills, 10 routes. `builtUpRadius(pop)` (`w/graph/urban.ts:31`): hamlet min(100, 50+5√p), else
  clamp(10√p, 200, 9000): village 200 to 310 m, town 320 to 1,000 m, city 1.0 to 2.3 km.
- Styles [run]: `styleRegions` gives Nordic to 15 towns, 838 villages, 2,712 hamlets and NO city; Western is the
  most common. A "medieval-north" pack keyed to `Style.Nordic` therefore never gets a city on seed 1983. Decide:
  apply the pack to Western too (recommended), or force the pack in the ten renders.
- `roads: RoadNetwork { count, offsets, cells, points, roadClass (Main0, Local1), surface (Paved0 Gravel1 Dirt2
  Footpath3 Trail4), traffic, route }`; `ROAD_WIDTH = [8, 5]`; helper `roadPolyline(r, k)`.
- `tracks`: two-point links for settlements under `ROAD_MIN_POPULATION = 650`. Never aligned, never drawn.
  Most villages and all hamlets have only these: the planner gets a bearing and must draw its own first path.
- `paths: PathNetwork` two-point, pathClass Footpath0/Trail1; aligned and drawn.
- `bridges: BridgeList { points, riverWidth, road, roadClass, kind Timber0/Stone1/Rope2, span, traffic, detour, names }`.
- `crossings: CrossingList { cells, points, score 0..1, riverWidth }` (`w/graph/crossings.ts`): best bridge/ford
  reaches; no ford flag. Site "at a crossing" = distance under one coarse cell.
- `routes: RouteList { kind Pass0/Coast1, offsets, roads, length, names }`; pass town = an endpoint or neighbor of a
  road in a Pass route. `mills: MillSites { count, points, settlement }`: mill position by a stream, keyed by settlement.
- `nodes[].ports: SiteList`; `features` with `nearestFeature(g, p, kinds, within)`; `habitability` 0..255 per cell.
- `water: WaterFeature[]` (falls, rapids, deltas, fans, oxbows) only after `waterOnGraph(graph, water, discharge)`.
- `surfaceDistance(a, b, R)` takes `[x,y,z]` tuples, `pointLatLon(p)` returns radians.
- Gotcha: towns and villages stand on coarse-cell centers and bridges/crossings on cell centers. The drawn river can
  be kilometers away. Use sections 5 and 6 for where the water is.

## 4. Existing planner input (reuse and extend it)

```ts
settlementWorld(graph, radius, ground: WorldGround, biomeOf: (i) => number,
  rivers: RiverSegments | null = null, roads?: { points: Float64Array; roadClass: number }[]): SettlementWorld // :51
settlementInput(w: SettlementWorld, i: number, anchors = []): SettlementInput                                 // :194
// WorldGround { height(d): number; water?(d): boolean }
```
`SettlementInput { key, name, center, population, tier, style, flavor, outline (24 radii), arterials [{points local xy,
roadClass}], ways (bearings, rad, east 0, CCW), rivers [{points, halfWidth}], brooks?, coasts, port, anchors,
ground { height(x,y), water(x,y) } }`. 19 ms for a town of 7,500 [run].
- Local plane: `SettlementFrame(center, radius)` (`w/settlements/frame.ts:9`), `toPlane(x,y,z)`, `toSphere(x,y,out)`;
  x east, y north, meters.
- Set `sw.brooks = (c, reach) => riverIndex.source.brooks(c, reach, radius)` afterwards, as `cityLayer.ts:362` does.
- Arterials are clipped to 1.3 × the largest outline radius + 600 m. With `roads` omitted you get graph polylines
  between cell centers, not the drawn road; pass the aligned lines (`InfraScene.roadLines`, or rebuild from section 6).
- Gotcha: `rivers[].halfWidth` is `max(widthA, widthB)`, the FULL width; brooks use half. Plans stay too far from
  rivers. For quays, mills and river gates compute 0.5 × width; do not "fix" it silently, existing plans change.
- Gotcha: the app passes `globalMapSampler(global.height, 512)` as ground (`showWorld.ts:92`): 1.5 km cells. No plan
  today knows the slope of its streets. Stage 3 needs section 7's ground.
- The planner runs in `src/workers/city.worker.ts`; `cityProtocol.ts` sends the maps. Drawn ground must be handed over
  as a local height patch (e.g. 4 m grid over plan bounds) sampled on the main thread.

## 5. Rivers and coast

- `RiverIndex.segments: RiverSegments { count, data: Float64Array }` (`w/riverIndex.ts:38`), 12 per segment:
  a.xyz, b.xyz, widthA, widthB, surfA, surfB, then the stepped surfaces. `NO_SURFACE = 1e9` means none.
  `channelDepth(width) = 1 + 0.02 width`. `forTile(key, marginM, radius): number[]`.
- `segmentDistance(data, s, dir, radius, F?)` (`w/water/segmentBins.ts:44`): meters to the centerline.
- `WaterIndex` (`w/water/waterIndex.ts:144`): `source.brooks(p, reach, radius)` :70 gives 7 per piece (a, b, width).
  Small streams are built lazily; `trimStreams()` moves the arrays, so re-read `segments` after calling it.
- Coast in the plan: `input.coasts`, 80 m marching squares of `ground.water`. `class Coast` (`w/water/coast.ts`):
  `tidalRange(d)`, `waveHeight(d)` for quay height. Seed 1983 port centers stand at 1 to 32 m (coarse height).
- Rule 12: protection is the last layer; no operator, pads included, raises ground inside a protected channel.
  Terraces and quays must stop at the channel's bank or they are silently undone and leave a gap.

## 6. Roads, bridges, fords

- `linkTasks(graph, radius, { paths: true })` (`w/networks/tasks.ts:90`) covers `roads` and `paths`, not `tracks`.
- `Alignments` (`w/networks/alignments.ts:40`): `count, network (Road0/Path1), line (index into graph.roads/paths),
  offsets, origin, offset, design (deck height), ground, structure, cls, crossings, crossingLink, crossingBridge`.
  - `alignedPoint(al, k, i, out)` :163; `i` runs over `[al.offsets[k], al.offsets[k+1])`, not from 0.
  - `linksByLine(al, network): Map<line, link>` :660.
  - `structure[i]`: Corridor0 Arches1 Tunnel2 Bridge3. `cls`: `CLASS_KEYS` main, local, mountainRoad, track, footpath, trail.
  - `crossings`, 10 per record: s, x, y, z, river segment, width, span, deck height, |sin|, deck over water.
- Half widths (`w/networks/pieces.ts:24`): main 7, local 4.5, mountainRoad 3.5, track 2.5, footpath 0.75, trail 0.3 m.
- Road figures (`w/networks/router.ts:91`), preferred/ramp grade: great .05/.08, cart .08/.14, track .12/.20,
  footpath .20/.30 (steeper as steps). Use them as our street limits.
- `bridgeRecords(al, nb | null): BridgeRecord[]` (`w/structures/bridgeRecords.ts:113`): center, length, span, height,
  kind, arches, name, `foot?`. `fordRecords(al)` :243: footpath stepping stones, stream 1.2 to 24 m wide.
  No road ever fords; a "river ford" town is a founding story we place on a footpath ford or a crossing site.
- Arriving road for the plan: walk the link from its far end into the outline; heading = direction of the last 40 m.
  The line's wander fades within 400 m of a settlement (25 m for paths), so it arrives at the center.
- Aligned roads are already edits (corridor + shoulder). A terrace or pad across one competes in the grading layer;
  keep pads outside `FORMATION_HALF_WIDTH + shoulder` or take the road's own design height as the street's height.
- `placeRetainingWall(w, R): Placement[]` (`w/structures/retainingWalls.ts:31`) and `retainingSolids` already draw
  and collide retaining walls: reuse for stage 3.

## 7. Ground and query (`w/query`, entry `@nickelm/wanderglobe/query`)

```ts
tileGround(o: TileGroundOptions): GroundSource      // ground.ts:219; { radius, seed, tile: (key) => TileData|null, edits, fineRelief }
groundOf(height, water?, level?): GroundSource      // ground.ts:63, synthetic ground for tests
new WorldQuery({ radius, ground, layers?, rivers?, roads?, geology?, obstacles? })   // worldQuery.ts:236
  .ground(d) .water(d) .slope(d, { footprint, feet }) .surface(d) .walkable(d, body, feet?) .raycast .sight .floorAt .request
```
- `surface(d)` returns `{ biome, cover, rock, road, water, forest }`: one call for most of a site's facts.
- Answers are null until a tile is resident; call `request(d)` or load tiles first.
- Pass `fineRelief` (`fineReliefOf({ seed, radius, geology, maps, mapsN, settlements, tunnels })`, wired in
  `showWorld.ts`), or heights differ from the drawn ground by up to about 2 m.
- The tile kernel already levels settlement sites: `tileSettlements` (`w/gpu/tileSynth.ts:716`, villages and up) folds
  hill country within `builtUpRadius`, fading over 0.6 r + 350 m; `settlementCalm` (`w/fineRelief.ts`) calms fine
  relief to builtUpRadius + 60 m, fading by + 180 m. Hillside towns are flatter than the maps suggest; pick by drawn
  slope. Changing the fold changes tiles (GENERATOR_VERSION 41, pinned contract digests: needs Niklas).

## 8. Farmland

- `settlementFields(graph, maps: FieldMaps, radius, seed): { system, boundary, style }` arrays per settlement
  (`w/farmland/systems.ts:291`); `maps = { ...world.maps, resolution: graph.resolution }`.
  `FieldSystem` OpenField0 Enclosed1 SmallWalled2 Terraces3 Basins4; `BoundaryStyle` Open0 Hedge1 Wall2 Fence3 Bund4.
  Use the boundary to pick hedge, wall or fence for gardens, so town and field agree.
  Seed 1983 [run]: walled 7,286, enclosed 4,835, open 2,282, terraces 363, basins 45.
- `FieldGround.slope` comes from the coarse map: not a real slope.
- `new FarmlandWorld({ graph, maps, radius, seed, fieldSeed: canopySeed(seed), paths?, roads?, rivers?, habitability })`
  (`w/farmland/index.ts:104`); set `.ground = (d) => height | null`. `farmlandOf(...)` in the renderer
  (`render/world/terrain/furlongTable.ts`) builds it.
- `cellBoundaries(cell, ctx, cache?): { lines, marks }` (`boundaries.ts:217`; gates, stiles, cairns), fields are 256 m
  Voronoi cells. `planWorldTerraces` (`terraces.ts`) makes edits.
- Clear zones, all from `builtUpRadius` alone, circular: hedges/walls +25 m, furlongs +40 m, terraces +40 m.
  Reach: boundaries 1,500 m (hamlet 700), terraces 1,200 (600), furlongs 6,000.
  An elongated plan (harbor, valley street) or a croft belt outside the circle gets furlongs and walls through it.
  Either keep plan, gardens and orchards inside `builtUpRadius`, or add a per-settlement clear radius to these three.
  Hamlets have at most 100 m: enough for 3 to 12 farmhouses with yards, not for crofts.

## 9. Trees and ground cover

- `TreeContext.clear?(d, extra?)` and `CoverContext.clear?(d, extra?, cover?)` (`w/placement/*.ts`); wired in
  `render/world/worldScene.ts:357` to `CityLayer.builtAt(d): boolean | null` (`cityLayer.ts:523`):
  true = built, false = natural ground inside the plan, null = no plan there.
- The mask has 40 m cells (`MASK_CELL`, `w/settlements/pack.ts`). Too coarse for houses among trees: a wild tree can
  stand in a house at the edge. Use finer cells (8 m) or a building-footprint test beside it.
- Roads and paths clear through `InfraScene.clearTester(center, reach, pavedOnly, maxExtra)`.
- Grass: `CityLayer.grassTester(center, reach)`: streets and houses 0, greens 2, parks 3. Feed it new street polygons.
- Orchards, street trees and hedges are ours to place; draw them from the tree kit and add them as solids.

## 10. Walk field (`w/walk`) and obstacles (`w/obstacles`)

- `buildWalkField(host, { center, limits: { climb, stand, wade, footprint }, runner, side? })`, `findWalk(field, ...)`,
  `walkInline`, `walkHostOf(openedWorld)` (`w/open/walkHost.ts`).
- Cells are 16 m, and a town is a flat 25% blocked share inside `builtUpRadius`; no houses, doors or walls. It cannot
  prove "every door reachable". Write our own 0.5 m grid (or navigation graph) over the plan, seeded at the arriving
  road, with footprints, fences and walls blocked, step 0.35 m (`OBSTACLE.step`), ramp grades from section 6.
  A walled city is also passable to the walk field; tell the director to use our walkable export near towns.
- It throws for worlds with layer-0 deformation or a residual, so do not use brushes for terraces; use pads
  (grading layer) and holds.
- `Solid` (`obstacles/solid.ts:24`): disc or box, class 'step' | 'block' | 'floor', base, top, grade, open.
  `box(what, cls, at, along, halfLength, halfWidth, base, top, { grade?, open? })` :93, `round(...)` :61.
  Upright boxes only: leaning walls collide as upright ones; the inn needs wall boxes with door gaps, floor boxes and
  `grade` stairs.
- `townSolids(plan: PackedPlan, R, { x, y, reach }, ground, put, mine?)` (`obstacles/solids.ts:501`) reads today's
  packed plan. `modelShapes(id)` reads JSON specs in `src/data/models` only: export a box list with each GLB part.
- `ObstacleSource { version(block), build(block, put): boolean | 'more' }` (`obstacles/field.ts:63`), level-12 blocks.

## 11. Headless construction

Coarse, CPU only, about 9 to 10 s, no GPU [run]:
```ts
const w = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 1983 });       // w/worldBuild.ts, w/params.ts
const g = w.graph, m = w.world.maps, R = g.radius;                    // R = 500,000 m; g.resolution = 128
const rocks = new RockFunction(w.world.info.geology!);
const h = globalMapSampler(m.height, g.resolution);
const sw = settlementWorld(g, R, { height: h }, (i) => m.biome[g.settlements.cells[i]!]!);
const input = settlementInput(sw, i);
```
Enough for layout tests and grammar work: add a synthetic hillside through `ground`.

Full, needs a GPU device (lavapipe through Dawn; slow; the first run generates the world and fills
`os.tmpdir()/wanderglobe-tools-worlds`, empty at the time of writing):
- `walkabilityWorld(seed: string)` (`tools/walkabilityWorld.ts:88`): graph, global, index, water; `open(center, reach)`
  aligns only the roads within reach and returns the opened place with edits. Best base for the ten sites.
- `previewWorld` (`tools/previewWorld.ts:30`), `waterWorld` (`tools/waterWorld.ts:43`): lighter, no roads.
- The disk cache key hashes the params with the seed's type: `'1983'` and `1983` are the same world but two cache
  entries. `render.preview.ts` uses the number.
- Pads and walls enter the edits by `terrainEditsFor({ ..., operators })` (`w/edits/assemble.ts:51`), as dams do.

Scratch probes, reusable: `/tmp/claude-0/s/277912194949/scratchpad/geofarm/{vitest.config.ts,a.probe.ts,b.probe.ts}`.

## 12. Candidate sites, seed 1983 [run on coarse maps; drawn slope and river not checked]

Index, name, people, lat,lon, coarse height, surface rock/bedrock, biome, style.

| Kind | Candidates |
| --- | --- |
| Harbor | 8 Dilmaulerby 7,500 (42.09,169.80; alluvium/shale; temperate rainforest; nordic); 58 Stihaa 1,400 (53.69,-42.42; till/shale; taiga; nordic); 59 Heikrorby 1,400 (63.93,79.13; taiga; nordic) |
| River | 102 Sind 930 (24.05,-73.48; loess/shale; temperate rainforest; nordic; bridge in its cell); 79 Bonddal 940 (-45.51,110.93; shale; western; bridge and crossing in its cell); 33 Mevostad 2,300 (-50.97,-178.70; granite; taiga; western; bridge) |
| Hillside | 1148 Hekraberg 420 (-46.48,-123.68; ash/tuff; temperate rainforest; nordic; relief 189 m within 6 km); 1168 Kraarn 420 (-50.30,-167.49; ash/granite; taiga; western; terraced fields; 178 m) |
| Mountain | 1211 Tokra 400 (19.22,-53.09; 421 m; gneiss; taiga; nordic); 1118 Feklokra 430 (21.67,-44.65; 387 m; ash/granite; taiga; nordic); 804 Thastol 550 (11.74,-50.27; 267 m; gneiss; temperate forest; nordic) |
| Plain | 393 Kaalla 750 (-17.71,-51.68; granite; temperate rainforest; nordic); 722 Vaurmarnness 580 (-28.99,-65.74; sandstone; nordic); 68 Saa 1,200 (69.95,148.16; till/gneiss; tundra; nordic) |
| City | 1 Naurd 28,400 (-11.23,-54.49; gneiss; savanna; western). All six cities are in savanna or tropical forest |

Highest settlement of 400 people or more: 421 m. The cities' climate does not suit a northern pack; for the "city" size
either render Naurd or Krenstad and note it as a weak point, or show the largest nordic town (8 Dilmaulerby).
`cityTargets` in `tools/render.preview.ts` (about line 2475) finds hill sites by drawn relief: use it for the final pick.

## 13. Rules that bind this work

- `w/settlements/` imports nothing of renderer, app, workers, weather (lint), and never `history` (Rule 6). The
  historian's facts must arrive as a plain input type defined in the engine and filled by Nornir.
- Trig, exp, pow, hypot from `src/core/exact.ts`; randomness from `rng(seed, 'stream')`.
- Published names are pinned in `tests/surface/entries.txt`; the contract entry and its digests move only with
  Niklas's approval. Put new exports on `/query`, `/edits` or `/world`, not `/contract`.
- A new fact for planners (building stone, doors) belongs in the graph builder by Rule 9; adding it there touches the
  contract's types. Until approved, compute it beside the graph from `RockFunction`.
