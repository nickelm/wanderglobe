# Dossier: terrain edits for settlements

Paths are under `/home/user/wanderglobe/.claude/worktrees/settlements/packages/wanderglobe/` (`src/...`).
Marks: **[code]** read in the source, **[measured]** run here with scratch benches (Node, this container's CPU,
real `TerrainEdits`, synthetic ops), **[log]** from docs/decision-log.md, **[estimate]** arithmetic or judgment.
No repo test, typecheck, GPU kernel or render was run. Benches: `/tmp/claude-0/s/277912194949/scratchpad/understand/edits-bench/`.

## 0. Verdict

1. **Edits cannot be added at run time.** `EditStack` is built once in its constructor, has no add or remove, and
   nothing invalidates single tiles. Settlement ground must be planned at **world open**, before `terrainEditsFor`.
2. The hook exists: `terrainEditsFor({ operators })` takes any `EditOperator[]` (used today by `damWalls`).
   Polygon/plane and spline/profile ops run in both twins, so **no WGSL change** is needed. One TypeScript change is:
   a new `source.kind`, or the tunnel seam bake throws or reads wrong records (section 1).
3. Split the planner: a light deterministic **ground skeleton** (streets with z, benches, pads, walls, stairs) at open;
   buildings and props filled in lazily by the city worker **from that skeleton**, never re-planned.
4. The ground mesh is 3 m at best. It cannot draw a vertical face or a stair tread; hide every step in stone or a house.
5. Cost scales with ops per *place*, not per world. Prefer one bench per plot row to a pad per house.

## 1. The model (src/world/edits/stack.ts)

`LAYER = {landform:1, formation:2, grading:3, hold:4, protection:5}` (:96). Layer 0 is deformation (unused by worlds).
```ts
interface EditOperator {                                   // :221
  layer; priority: number; source: {kind, ref}; footprint: Footprint; target: Target; blend: Blend; k?;
  falloff: {inner, outer, curve?: 'smooth'|'smoother'}; ramp?; shoulder?; cover?: 'edge'|'weight'|'mound';
  bed?: boolean|'runOn'; age?; retain? }
```
- `source.kind`: road, mouth, gorge, pad, bench, hold, terraform, nudge, wonder, berm, wall, dam, terrace.
  **Do not reuse any of them.** `editsExcerpt` (networks/seamBake.ts:181–221) sorts every operator in the level-6 tiles
  round a tunnel seam by kind: `road`, `mouth`, `terraform`, `hold`, `wall` have their `ref` looked up in the roads',
  mouths', bores' and walls' lists (ours would pick a wrong or undefined entry), and an unlisted kind such as `pad` or
  `bench` **throws**. Add `'settlement'` to the union (stack.ts:225) and to the `berm`/`terrace` skip line in
  `editsExcerpt`. The skip is sound only because our ops keep 200 m off every mouth, as the terraces do.
- Footprints (:100): `spline {points: Float64Array xyz unit dirs, halfWidth: Float64Array per point, maxSegment?}`;
  `polygon {center: Vec3d, heading, ring: Float64Array of (along, across) m, cornerRadius}`; `disc`; `capsule`.
  Heading is clockwise from north. **At heading 0, along = north and across = east, so a plan point (x east, y north)
  is ring entry (y, x).** Easy to swap silently.
- Targets (:144): `profile {z per point}` (splines only), `plane {z, tilt?: [along, across] m/m}`, `offset`, `base`,
  `cone`, `mound`, `terrace {z0, step, riser, stone, keep}`. Splines take profile, offset, base or mound only.
- Shoulder: `{fillRun, cutRun}` horizontal m per m of height, both > 0; small = steep.
- Units m; heights are over the sphere (planet radius 500 km).

**Combination rules**
- Formations paint by ascending priority, `set`. Equal priority: weighted mean target, coverage 1−Π(1−w).
- `bed: true` needs formation + spline + profile + priority < `BED.top` = 16, else `validateOperator` (:1763) throws. It
  holds its design inside its half-width over every formation below 16, easing over `BED.fade` = 3 m.
- Priority ≥ 16 paints **over beds**. `PAD_PRIORITY` = 16. In use: mouth cones 8, roads their class rank, pads 16.
- Layers 1, 3, 4: deepest cut, highest raise, sum of adds. `set` is refused outside formation and landform.
- Layer 5 (river channels) strips any raise in a protected channel. **Ground at or below 0 m (sea) is never edited**:
  quays and piers must be models.
- `EDIT_MIN_LEVEL` = 5 (:340): coarser tiles ignore edits. `STACK_INDEX_LEVEL` = 6 (:342): the listing level.

**Ready-made builders** (operators.ts): `padOperator(p: PadEdit, ref)`, `corridorOperator(CorridorEdit, ref)`;
`PadEdit {center, heading, along0, along1, across0, across1, elevation, margin}` (pad.ts). Do not put streets in
`corridors`: that list also feeds road exposure and `findRetainingWalls`.

## 2. How twins agree

One set of records: `EditStack.evaluate` (CPU) and `gpuEdits.ts` (WGSL, `packAnchorEdits`) read the same lists.
`TerrainEdits.tileLists(t)` feeds the kernel, `forTile(t)` the CPU mesh sampler, `apply(dir, h, hi)` `HeightService`.
GPU elevations are packed relative to the anchor ground, so `DetailOptions.anchorGround` is required (D-675). The tests'
bound is 1 cm (`tests/gpu/detailKernel.test.ts:101`). Template for our twin test: the terraces-plus-road test (~:664).
Exactness is at vertices; between them the mesh is flat facets, which `HeightService` does not see but
`surfaceSampler` / `FacetTile` do. Stand buildings and bodies on the drawn ground, as the city layer already does.

## 3. Lifecycle, and why run time is out

- `openWorld.ts`: `terracesOf` (:597) → `editsOf` (:636, `terrainEditsFor` :663, `operators: damWalls(...)` :672) →
  `seamsOf` (:756) → `settleWorld` (:741). Called in **two branches**: cached (:928–946) and new (:1061–1077).
- `showWorld.ts` passes `edits` to `terrain.setWorld` and the graph to `cities.setWorld`.
- Replacing edits means `terrainRenderer.setWorld` (:2125), which drops every tile and recreates pipelines: a visible
  rebuild. `dropMeshes` (:2351) is all or nothing; `TileCache` has no per-key delete.
- A true run-time path would need: a mutable or versioned stack; per-tile eviction of `meshes`, `slots`, facet caches,
  `errors`, `pagedCache` and `lodCut` nodes; refresh of forest, cover, grass, bridges, obstacles (`sceneObstacles.ts`
  compares `edits` identity) and city chunks. P-058 stage 7 lists the same work ("an edit stack held per tile, terrain
  tiles refreshed singly") as a series of packages and it was put off (D-1124). Do not attempt it here.
- Stored tunnel seams were traced against today's edits. Keep our ops **200 m** from mouths (`TERRACE_AVOID.mouth`), or
  cached worlds get stale seams.

**The lazy planner today.** `cityLayer.update()` plans near settlements in a worker (`{type:'plan', input}`), one in
flight, on the **global grid's** heights (`globalMapSampler`), not on edits. `groundAt(p)` (cityLayer.ts:1076) then stands
buildings on `surfaceSampler` with `terrain.meshOptions()`, which **includes edits**. So plinths follow our pads for free
once ops are in the stack, but a plan made on unedited heights would disagree about levels. Hence the shared skeleton.
`SettlementPlan.pads` (settlements/types.ts) exists and is documented "not yet applied"; nothing consumes it.

## 4. Capacity and cost

**No hard cap on records** [code]: buffers grow. Limits are work and memory. GPU work is split into submissions of
`DISPATCH_WORK` = 2e7 visits (detailKernel.ts:1602).

World counts, seed 1983, graph from `buildWorld` [measured]: 14,811 settlements = 6 cities, 65 towns, 2,863 villages,
11,877 hamlets (tier limits 10,000 / 1,000 / 100). The 2,934 of village size and up lie in 2,894 level-6 tiles, at most 2
in one.

Assembly of the stack [measured]:

| settlements x ops each | ops | time | heap added |
| --- | --- | --- | --- |
| 2,934 x 20 | 58,680 | 0.47 s | 37 MB |
| 2,934 x 60 | 176,040 | 1.4 s | 108 MB |
| 14,811 x 12 | 177,732 | 1.5 s | 114 MB |

So whole-world *assembly* is affordable. Simple 4-corner pads only; street splines cost more. Planning time is separate
and unmeasured.

Per-tile cost of one dense town: pads on a 22 m grid, a street between every second row [measured; visits/tile =
work per vertex from `anchorWork` x 4225 x 10.25 evaluations, an estimate of the real dispatch]:

| ops | list, L6–L9 tile | visits, coarse tile | CPU, 4225 evals, coarse | list, L12 tile | visits, L12 | CPU, L12 | `apply()` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 64 | 120 | 25M | 37 ms | 117 | 24M | 36 ms | 12 us |
| 410 | ~785 | 163M | 215–285 ms | 356 | 73M | 95 ms | 53 us |
| 2,023 | 3,080–4,047 | 635–836M | 0.8–1.3 s | 350 | 72M | 92 ms | 251 us |
| 6,039 | 6,600–12,045 | 1.4–2.5G | 2.3–3.5 s | 353 | 73M | 145 ms | 1.1 ms |

Reading it:
- Near tiles (L12, ~190 m) are bounded by local density: about 4 submissions each. Acceptable, not free; the game
  builds many of them while walking. D-766 measured terraced tiles at +71% kernel time [log].
- **Coarse tiles and `apply()` are the danger.** `piecesAt(dir)` (:1026) walks the whole level-6 list per point, O(N).
  Anything that calls `apply()` in a loop (cover, camera, line of sight, headless `tileGround` over coarse data) pays it.
- Targets [estimate]: hamlet ≤ 15 ops, village ≤ 60, town ≤ 400, city ≤ 1,500. One pad per house breaks this for
  towns; benches per plot row keep it.
- If towns still cost too much, two contained engine changes: (a) `minLevel` per operator so house pads and short walls
  drop out of tiles coarser than about level 9, in `piecesForTile` (:1001), shared by both twins; check
  geomorph and tile borders, since a level's parent heights must come from the parent's own list; (b) a finer point index
  behind `piecesAt` (say level 9–10). Neither changes heights at L12.

**Planning ground without the GPU.** D-222 [log]: within the built-up radius of settlements ≥ 100 people the hills add
nothing (`settlementFold`), so tile ground equals the global grid's (0.0 m on the 40 largest). Villages, towns and cities
can therefore be planned from `globalMapSampler` plus the render detail noise, on the CPU, in a worker, with **no tile
synthesis**. Confirm it on small villages first: only the 40 largest were checked. **Hamlets have no fold** and need
level-6 tiles (`planWorldTerraces` took about 35 s for 515 tiles on lavapipe [log, D-768]), so 11,877 hamlets that way is
out. Give hamlets no ops, or ops only for a chosen set.

## 5. Vertical faces, terraces, stairs

Level-12 vertices are 3 m apart (diagonal 4.24 m). Levels 13–14 are not built.

**Two abutting platforms, 198 m and 202 m, step at x = 0** [measured, `apply()`]:

| operators | profile across the step |
| --- | --- |
| equal priority, falloff 0..3 | ramp from x=−3 to +3, 200.0 at 0: **both** platforms are eaten |
| equal priority, falloff 0..0.1 | 198 → 200 at 0 → 202: sharp, but the mesh turns it into a 3–4 m saw-tooth |
| **upper at priority+1, falloff 0..3** | upper is flat to its edge; ramp falls over x=−3..0 onto the lower one |
| lower at priority+1, inset falloff −3..0 | upper flat to its edge; same ramp, taken from the lower one |

Use the third: it states exactly which plot loses the ramp strip. Priority must rise uphill **monotonically** across the
settlement: cycling a few values (9, 10, 11, 9, ...) flips the ramp into the upper plot where it wraps [measured].
Fractional priorities work on the CPU (9.25 under 9.5 gave the third row's profile) [measured], so use
`9 + 3.9 * order / count`, benches ordered by height, inside the band 9–13. Priority travels as a float in the records;
confirm the fractional case in the twin test.

Where to hide the ramp:
1. **Under a house** with an exposed lower story: the house spans the step, downhill wall on the lower bench. Best look,
   no extra kit, matches the brief. Footprint must cover the ramp plus one cell (3 + 4.24 m).
2. **Behind a retaining wall**: the wall model stands at the ramp's toe, its cap (paved or planted) covers back to the
   upper bench, ≥ 4.5 m deep. A thin wall with nothing over the ramp shows a ditch behind it.
3. **Stone body** in the manner of `wallOperators` (retaining.ts:663): two layer-4 `hold` bands, `max` at the top from
   −0.3 to 2.9 m and `min` at the foot from 3.1 to 5.8 m, fade 0.1, in a 6 m deep body (`RETAIN.thickness`). Proven, bulky.
4. **Grassy bank** with ≥ 9 m run (`TERRACE.minRun`): shorter risers draw as a saw-tooth. Cheapest; use it in villages.

Meshing precedent: `world/structures/retainingWalls.ts` `placeRetainingWall(w, R): Placement[]` puts one sheared block and
coping per 4 m; `render/world/infra/retainingWalls.ts` merges them; `retainingSolids` (world/obstacles/solids.ts:444)
collides. It is driven by `findRetainingWalls`, roads over tunnel mouths only. Our walls need their own `RetainingWall`-like
record and kit pieces; reuse the placement idea, not the finder.

The `terrace` target quantizes ground *along contours* over a field cell. Good for farmland and orchards outside the
built-up radius, wrong for plots: levels are not chosen per plot. Farmland flights stay 40 m clear of the built-up
radius (`townClear`), so ours do not collide with them if we stay inside.

**Stairs.** Ground gets a smooth ramp (bed spline); step models stand on it; bodies climb the ramp or `floor`
solids (`world/obstacles/solid.ts`). D-505 (holds) recommends treads quantized in the ground plus a kit; that is not built,
and its option (c) says the 3 m mesh cannot draw treads sharply. **Our way is D-505's option (b): log the departure.**

## 6. Recommended path

**Stage A, engine.** `src/world/settlements/ground/` (no renderer, app, worker or weather imports; `rng` +
`core/exact` only):
```ts
export interface SettlementSkeleton {
  settlement: number;                                 // index in graph.settlements
  streets: { kind: StreetKind; points: number[]; z: number[]; halfWidth: number }[];  // local m; z over the sphere
  benches: { ring: number[]; z: number; tilt: [number, number]; order: number }[];
  pads: { x; y; angle; halfLength; halfWidth; z: number; plot: number }[];
  walls: { points: number[]; top: number[]; foot: number[] }[];
  stairs: { points: number[]; z: number[] }[];
}
export function planSkeleton(input: SettlementInput, ground: (x, y) => number): SettlementSkeleton;
export function skeletonOperators(s: SettlementSkeleton, frame: SettlementFrame, ref0: number): EditOperator[];
```
**Stage B, assembly.** One shared helper so app and tools cannot diverge:
```ts
// openWorld.ts, both branches, between terracesOf and editsOf
const ground = await settlementGroundOf(graphWorld, terrain, alignments);   // { skeletons, operators }
editsOf(params, terrain, alignments, geology, terraces, ground.operators);
// inside editsOf (:672)
operators: [...damWalls(terrain.places, params.radius), ...settlementOps],
```
Tools that assemble edits themselves need it too: `tools/render.preview.ts` (~3421), `benchScene.ts` (163–207),
`walkabilityWorld.ts` (215–252), `timings.preview.ts` (~197). Add an off switch (`?settlementGround=0`, and an `only`
list so previews plan just the ten review sites).

**Stage C, view.** Put `skeletons` on `OpenedWorld` (:168), pass them through `showWorld.ts` to `cities.setWorld`, and
post the skeleton in the worker's plan message. The worker fills buildings, props and doors on it.

**Stage D, LOD.** `TerrainRenderer.nodeError` (:901) takes `edits.terraceError(t)` (terrainEdits.ts:291), which knows only
farmland flights. Feed it settlement tiles as well (`terraceTiles` is the model: gain 12, levels 6–10), or benches
will pop and alias a few hundred meters out.

**Operators**
```ts
const ring = (b: number[]) => { const r = new Float64Array(b.length);          // (x,y) -> (along=y, across=x)
  for (let i = 0; i < b.length; i += 2) { r[i] = b[i+1]!; r[i+1] = b[i]!; } return r; };
const bench = (b, i): EditOperator => ({ layer: LAYER.formation, priority: 9 + 3.9 * b.order / count, // order: by height
  source: { kind: 'settlement', ref: i }, footprint: { kind: 'polygon', center, heading: 0, ring: ring(b.ringAboutCenter),
  cornerRadius: 0 }, target: { kind: 'plane', z: b.z, tilt: [b.tilt[1], b.tilt[0]] }, blend: 'set',
  falloff: { inner: 0, outer: 3 }, cover: 'weight' });
const street = (s, i): EditOperator => ({ layer: LAYER.formation, priority: 13 + rank /* 13..15 */,
  source: { kind: 'settlement', ref: i }, footprint: { kind: 'spline', points: dirs(s), halfWidth },
  target: { kind: 'profile', z: Float64Array.from(s.z) }, blend: 'set', falloff: { inner: 0, outer: 3 },
  shoulder: { fillRun: 1, cutRun: 1 }, cover: 'edge', bed: true });
```
Pads and streets of this shape (kinds `pad` / `road`, pad priority 20, street 4) were built and evaluated on the CPU here:
the validator passes and a pad's center returned its z exactly. The exact sketches above were **not** compiled, run through the GPU twin or drawn.

- One spline per street, not per edge. Streets that meet share the node's z, or equal-priority beds average there.
- House pads (priority 16) only where a house leaves its bench. Setback ≥ pad margin, or the pad eats the street bed.
- Under a pad's plane allow footprint + one cell of the coarsest level the house is drawn at (D-507).
- Main streets: aligned roads already cut graded corridors straight into towns (`alignmentCorridors`,
  networks/alignments.ts:354). Adopt the road's line **and its design elevations**; `SettlementInput.arterials` has only
  2D lines, so z must be read from the alignment record. Footpaths make no terrain edits.
- `kind: 'settlement'` is new; see section 1 for the two places to change. Dams' own `ref`s stay untouched.

## 7. Tests and pins

- `tests/contract.test.ts` pins `GENERATOR_VERSION` = 41 (worldStore.ts:101), the `WorldGraph` field list, `/contract`
  export names, and digests for seeds 1983, 4 and 7. Its heights use `terrainEditsFor({radius})` with **no operators**, so
  open-time ops do not move them. A new graph field, `/contract` export or version bump needs Niklas's approval.
- No bump needed if nothing is stored and we stay clear of mouths [judgment; terraces did bump, 36 and 38].
- `tests/surface/entries.txt` lists every entry's names: update it with new exports.
- To write: GPU twin (≤ 1 cm) with benches, streets, pads, a wall; determinism; street z equals ground within its bed; pads
  clear of beds; `editsExcerpt` on a tile holding both a town and a mouth; adjacent benches' priorities rise uphill; no op within 200 m of a mouth, in a channel or at sea; op budgets per tier.

## 8. Conflicts with the plan

1. **Lazy plans vs load-time ground.** Needs the skeleton split; the full layout cannot live only in the worker.
2. **Scope.** Whole-world skeletons for 2,934 settlements at open cost unknown planning time (not measured). At 5 ms each
   it is 15 s on one thread, so use the worker pool, or limit to a chosen set. A decision for the coordinator.
3. **Hamlets** (11,877, 80% of settlements) have no fold and no cheap accurate ground: models on natural ground, plinths.
4. **"No seam gaps"** holds only if every step is covered by stone or a house, and plinths reach the lowest ground.
5. **Taste rulings.** Retaining walls are off by default (`RETAIN.enabled: false`, D-745) because they "read as dark
   monoliths", and terrace stone faces are off as too hard-edged. Keep walls low (≤ 2.5 m), light, planted, broken up.
6. **D-505** (steps in the ground) vs step models on a ramp: log it.
7. **D-222** keeps plans on the global grid's ground. The skeleton does too; do not lay plans on tiles.

## 9. Not established

GPU cost and twin agreement for settlement ops; the look of any of it; fold accuracy for small villages; skeleton planning
time; cost of splines with shoulders at world scale.
