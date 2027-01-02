# Wanderglobe

The world engine: a deterministic planet from a seed, its terrain, rock, water, roads and settlements, its weather and light, a WebGPU renderer of it from standing height to orbit, and the tools that check and tune all of it. Nornir (`apps/nornir`) is the game set on its worlds. The test for what belongs here: _would a different game set on this same world need it?_ If yes, it is the engine's (P-047, D-676).

Inside this repository Wanderglobe is read as TypeScript source; there is no build step between the workspaces. Each entry of the exports map in `package.json` maps the `wanderglobe:source` condition to its source and `types` and `default` to the published build in `dist/` (WP-2.137, D-790); Nornir's Vite and Vitest (`apps/nornir/vite.config.ts`) and every `tsconfig` (`customConditions` in `tsconfig.base.json`) ask for the source, so they resolve `@nickelm/wanderglobe/...` through the workspace link to `src/`. A project outside the repository installs the package from npm and gets the build (below, _The build and the assets_). Wanderglobe never imports Nornir: `eslint.config.js` forbids it, by the package's name and by any path into `apps/`, and CI runs the lint on every branch (D-678).

## The public API

The exports map is the API: what it does not list, a game cannot import (D-679). Each entry, what it holds today and what is still to build:

| Entry point                                                           | Holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Status                                     |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `@nickelm/wanderglobe`                                                | The façade (`src/index.ts`, `src/engine/`): `Engine`, which starts the renderer and checks its backend, and owns the world view, the map, the camera, the GPU context and the render loop; it opens a world with `openWorld` and hands it to the view (below); `setAssetBase` for hosts whose bundler does not follow `new URL(…, import.meta.url)` (below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | since WP-2.136                             |
| `@nickelm/wanderglobe/contract`                                       | The frozen data contract (`src/contract/`): `WorldGraph`, `WorldGraphInput`, `HeightService`, `LayeredGround`, `GroundLayers`, `NO_INTERIORS`, `lineOfSight`, `terrainEditsFor`, and what builds them: `buildWorld`, `DEFAULT_PLANET_PARAMS`, `COARSE_RESOLUTION`, `GENERATOR_VERSION`; what the historian writes for a settlement: `SettlementPast`, `PastEvent`, `PastEventKind`, `FoundingKind`, `RockKind` (D-1176); the zones, read-only: `Zones`, `ZoneRecord`, `NO_ZONE` (D-1550)                                                                                                                                                                                                                                                                                                                                                                                                                              | exists; frozen (below)                     |
| `@nickelm/wanderglobe/core`                                           | Units, `Vec3d`, coordinates, `rng`, the cube grid and tiles, noise, the calendar and the moon, `WorldTime` (`src/core/index.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | exists                                     |
| `@nickelm/wanderglobe/world`                                          | Building, opening and loading a world (`src/world/api.ts`): `openWorld` (the whole assembly a game used to do by hand, below) with `worldSwitches`, `buildCancelled` and `endAlignmentWorkers`; `buildWorld`, `WorldgenClient` (the coarse pass in a worker), `WorldStore` (the browser's world cache), `worldKey`, `GENERATOR_VERSION`, `GameStore` and `GameStoreSpec` (below), `walkHostOf` and `WalkWorkers` (the walkability field of an opened world, below), `trailLayerOf` (the trails up its peaks), `PlanetParams`, `DEFAULT_PLANET_PARAMS`; and the facts a game plans with beyond the graph: `zoneSettlements`, `CITY_POPULATION`, `RiverIndex`, `nameArches`, `namedSummit`, `findLandformSites`; the planned rivers (`WaterIndex`), the water of a tile (`waterDataInput`, `waterCells`, `packWaterCells`; `docs/water/water-data.md` at the repository's root) and the tide (`tideLevel`, `tidePhase`) | exists; `openWorld` since WP-2.136         |
| `@nickelm/wanderglobe/edits`                                          | The edit API (`src/world/edits/index.ts`): `EditStack`, `TerrainEdits`, the operators of the six layers, the deformation brushes, the cutters and the seams                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | exists; the historian's writer is to build |
| `@nickelm/wanderglobe/body`                                           | The kinematic body (`src/world/body/`): `KinematicBody`, a capsule moved by a displacement over the one ground function, with its spec (`BodySpec`), its ground provider (`BodyGround`) its report (`BodyStep`, `BodyFall`, `BodyBlock`, `BodySlope`) and the obstacles it meets (`BodyObstacles`), below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | exists since WP-2.115                      |
| `@nickelm/wanderglobe/query`                                          | The world queries and events (`src/world/query/`, WP-2.118, D-703), headless: `WorldQuery` (the ground, its slope, its surface, the water, whether a body can stand, rays, sight lines and a body's ground), what stands on it (`ObstacleField`, WP-2.119), where a walker can go (`buildWalkField`, `findWalk`, `nearWay`, WP-2.123), the ground it reads (`GroundSource`, `tileGround` over the data tiles, `groundOf` for a made ground), `WorldEvents` (the day's phases, the weather's changes, thunder, ground made ready) with `sunAngle`, `horizonDip` and `weatherState`, and the codes the answers use (`Biome`, `RockKind`, their names), below                                                                                                                                                                                                                                                            | exists since WP-2.118                      |
| `@nickelm/wanderglobe/settlements`                                    | The settlements as data (`src/world/settlements/index.ts`, WP-2.190, P-065, D-1180), headless: `growSettlement` with its inputs (`SettlementInput`, `GroundPatch`, `StylePack`, `SettlementPast`), `defaultPast`, `packForStyle`; `settlementGame`, which gives a game a grown settlement's doors, shops, places (`GamePlace`), spawn points, walking net, names and past on the planet; `specialtiesOf`, what each city is known for (WP-2.207); `exportSettlement` for any plan's districts, landmarks, places and gates. The world view's plans are `WorldScene.cities.plan(i)`                                                                                                                                                                                                                                                                                                                                    | exists since WP-2.190                      |
| `@nickelm/wanderglobe/profiles`                                       | Engine profiles as data (`src/profiles/`, WP-2.138, D-784, D-794, D-814): `EngineProfile` (an id, the domain modules, the budgets, the layers, the defaults), the module registry (`ENGINE_MODULES`, `MODULE_IDS`: `ground` built, `air` and `sea` not yet), the budget types, the ground detail's fourteen named layers (`LAYER_NAMES`, `LayerBudget`, `parseLayerList`) and `GROUND_PROFILE`; `defineProfile(base, id, patch)` makes a game's own profile from a published one. Renderer-free: it imports nothing of the engine, and `core` and `world` never import it (lint), so no profile changes a world record                                                                                                                                                                                                                                                                                                |
| `@nickelm/wanderglobe/render`                                         | The world view and the map (`WorldScene` with its typed `settings`, `WorldMapScene`, `MapInset`), `parchmentMap` (a square of an opened world drawn on parchment, below), `showWorld`, the cameras (`ObserverCamera`, `OrbitCamera`, `ChaseRig`), the WebGPU probe, the quality governor and render scale, the types the view's and the map's settings are written in (the view and grass modes, the map's layers, the paint's parts), and the hooks a game draws its entities with (`src/render/index.ts`)                                                                                                                                                                                                                                                                                                                                                                                                           | exists                                     |
| `@nickelm/wanderglobe/weather`                                        | The weather (`src/weather/index.ts`): the presets (`WeatherPreset`, moved from `/world`, D-805; `WEATHER_PRESETS`, `presetFrame`, `applyPreset`), the grid and frames (`WeatherGrid`, `WeatherView`, `WeatherFrame`, `WeatherReport`), the standalone feed (`StandaloneWeather`), the climate it reads (`buildWeatherClimate`, `meanGround`) and the sound (`WeatherAudio`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | since WP-2.136                             |
| `@nickelm/wanderglobe/dev`                                            | The explorer's tools, checks and diagnostics (`src/dev/index.ts`): the browser benchmark (`loadBrowserBench`) and its paths and counters, the places list (`worldPlaces`), the way to a place (`PlaceTrip`) and the review places, the GPU self-tests and smoke test, the detail probes, the saga study, the edits and frame-time overlays, the atmosphere settings, and the debug panel's lists of modes, layers and paint parts with its URL switches' parsers (from `/render`, WP-2.137, D-810)                                                                                                                                                                                                                                                                                                                                                                                                                    | exists                                     |
| `@nickelm/wanderglobe/dev/viewer`, `@nickelm/wanderglobe/dev/sandbox` | The model viewer and the effects sandbox, which Nornir's `viewer.html` and `effects.html` load: the viewer starts by `startViewer({ home })`, the sandbox on import; `@nickelm/wanderglobe/dev/style.css`, their style sheet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | moved in WP-2.114                          |
| `@nickelm/wanderglobe/reference`                                      | The reference body and mannequin (`src/reference/`): `ReferenceController` and `REFERENCE_TUNING`, the ground controller's values and behavior from before WP-2.115 on a `KinematicBody`, and the walker (`Walker`, which takes a game's controller in its place, `WalkerFigure`), for the engine's tools, tests and explorer (D-683)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | cut in WP-2.115                            |
| `@nickelm/wanderglobe/testing/*`                                      | The engine's synthetic fixtures (`tests/helpers/`, built into `dist/testing/`), for a game's tests that need a world without building one, and the walker's recorded replays (`walkReplay`, WP-2.115; its tapes stay in `tests/data/`, which the package does not ship)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | exists                                     |

**No internal entry.** Until WP-2.136 the exports map also carried `@nickelm/wanderglobe/internal/*`, every other module by its path, which Nornir's shell used at 135 (file, module) pairs at WP-2.114 and 100 at WP-2.116. WP-2.136 moved the shell onto the entries above and removed it (D-788); `eslint.config.js` refuses a deep path from Nornir, and `tests/surface/entries.txt` lists every entry's names, held by `tests/contract.test.ts`, so a change to the published surface shows in the diff. DB_NAME and DB_VERSION stay off the map (D-807).

### The façade

```ts
Engine.probe(): Promise<{ adapter: GPUAdapter; limits: RequiredLimits } | EngineFailure>
Engine.create({ adapter, limits, container, trackTimestamp?, splitUniformWrites?, antialias? }): Promise<Engine | EngineFailure>
                                     // the renderer on the probed device, with the check that it did not fall back to WebGL 2
engine.renderer, engine.adapter, engine.radius, engine.weatherGrid, engine.grid
engine.createView({ resolution?, input?, profile? }): WorldScene  // engine.view, engine.camera (its observer);
                                     // the profile's budgets and layers, GROUND_PROFILE by default
engine.createMap({ input? }): WorldMapScene                   // engine.map
                                     // setWash({ n, rgba }), setGameLines(lines), showGame: a game's colors and lines on it
engine.gpu: GpuContext                                         // the world kernels' context on the renderer's device
engine.showCoarse(world: World, seed: WorldSeed, resolution: number): void
engine.warmKernels(world, fresh?: boolean): Promise<void>       // compiles a world's largest kernels before one is opened
engine.openWorld(options: EngineOpenOptions): Promise<OpenedWorld | null>
                                     // openWorld with the engine's GPU, settle kernel, cache and worker; shows the
                                     // coarse world and the finished one on the view and the map, then calls shown
engine.start(frame: (now: number) => void): Promise<void>, engine.stop(), engine.dispose()

openWorld(options: OpenWorldOptions): Promise<OpenedWorld | null>   // @nickelm/wanderglobe/world; null when cancelled
interface OpenWorldOptions {
  params: PlanetParams; resolution: number; globalResolution: number
  gpu: GpuContext; store: WorldStore; worldgen: WorldgenClient
  switches?: Partial<WorldSwitches>   // align, alignWorkers, streamWorkers, water, organic, terraces, carve, berms, retainingWalls,
                                      // deform, settle, checks, logChecks, tileOff; worldSwitches(get) reads them from a URL
  history?: { key: string; settle: SettleLand }  // settles the land in the engine's place: gets the land, answers
                                      // with towns, roads, cultures and names (WorldGiven); `key` joins the cache key
  label?: string; settle?: (input: SettleInput) => Promise<void>; cancelled?: () => boolean
  latePaths?: boolean                 // the host lays the footpaths (OpenedWorld.paths); Engine.openWorld does
  onBegin?, onProgress?, onPhaseDone?, onCoarse?, show?, onChecks?, onDone?, onTimings?   // the build screen's hooks
}
interface OpenedWorld {
  key, params, tectonicN, globalN, tectonic, graphWorld, global, riverIndex, synth, wonders, alignments, edits,
  seams, trails, paths, fromCache     // paths: null where the footpaths were laid before
}
```

`openWorld` runs, from the cache or by generation, the coarse pass, the global pass, the alignments on their worker pool, the terraces, the berms and the deformation, the seams, the settle blocks and the cuttings' exposure, in the order Nornir's shell ran them before WP-2.136, and saves a generated world to the cache. With `latePaths` (the default of `engine.openWorld`, WP-2.174b) it opens with the roads alone: `opened.alignments` is the roads' record until the footpaths and game trails are laid, and the whole one after it (`await opened.paths?.whole`). A game that draws calls `engine.openWorld`; a headless one calls `openWorld` from `/world` with its own `GpuContext` (the settle kernel is the renderer's, `settleBanks` on `/render`, passed in as `settle`).

### What is to build

- **World queries** (`query`). Today: `WorldQuery` over the one height function and, with `obstacles` set, over what stands on it (WP-2.118 and WP-2.119, below), beside the contract's `HeightService`, `LayeredGround` and line of sight. No new source of truth: every answer comes from the height function and the layers the renderer draws (Rule 12).
- **Collision.** Today: `KinematicBody`'s sweep against the layered ground and the obstacle records of trees, rocks and structures (WP-2.119, below). To build: records of field walls and hedges, props and ruins.
- **The edit API** (`edits`). To build in phase 3: a writer the historian calls (`addRoad`, `addRuin`, `addMonument`), compiling each into operators of the edit stack, graph entries and props, as a deterministic stage keyed to the seed. The protection layer still wins: no historical edit raises the ground in a river's channel.
- **Rendering hooks** (`render`). Today: the `EntityLayer` (WP-2.120, below) for a game's figures, rigid or skinned, beside what the walker was drawn with: `placeCameraRelative` and `placePlanetCentered` (Rule 4), `libraryModel` and `modelGeometry`, `litModelMaterial` and `indoorModelMaterial`, `castShadows`, and the chase camera's `ChaseRig`. To build: a crowd drawn as instances from baked poses (P-051, Section 6), when the game needs one.
- **Events.** `WorldEvents` (WP-2.118, below) emits the day's phases, the weather's changes, thunder a host passes on and ground made ready round a point. A game may still poll `WorldTime` and the calendar, `PlanetLighting` and the weather feed's state.
- **A carried light** (`render`). `WorldScene.carriedLight` (`CarriedLight`) is one warm point that lights every surface by its facing, indoors and in tunnels too. A game sets `at` (planet-centered, float64) and `level` (0 to 1) each frame, and `color`, `strength`, `half` and `end` (m) if it likes; `CARRIED_LOOK` holds the defaults. `CarriedGlow` is the wisp it is seen by, for a scene of the game's own.

### A game's figures

`WorldScene.entities` (WP-2.120, P-047, P-051) draws a game's meshes in the world's light. The game brings the meshes, their colors and their animation; the engine places, culls, lights and shadows them. Fog and haze come over them by their depth, as over everything opaque.

```ts
import { EntitySkeleton, entityMaterial } from '@nickelm/wanderglobe/render';

const material = entityMaterial(view.lighting, { albedo, indoor: 'entity' }); // albedo: a vec3 node, linear RGB
const skeleton = new EntitySkeleton(65);
skeleton.bindTo(body); // a SkinnedMesh; several may share the skeleton
// 16 numbers a bone: model space × inverse bind, column-major. Once before the first frame,
// since `visible` is the last frame's.
writePose(skeleton.palette);
skeleton.commit();
const entity = view.entities.add(body, {
  radius: 1.2,
  height: 0.9,
  range: 150,
  indoor: true,
  forward: 'z',
});

view.beforeDraw = () => {
  entity.place(feet, up, forward); // planet-centered, float64
  if (entity.visible) {
    writePose(skeleton.palette);
    skeleton.commit();
  }
};
```

- **The model's frame** is +x forward, +y up, +z to the right, the origin between the feet, or glTF's +z forward with `forward: 'z'`.
- **`entity.visible` and `entity.distance`** are the last frame's, for the game's own level of detail in animation. An entity out of the frustum counts as visible while its shadow may fall in it. `view.entities.stats` counts the drawn and the culled.
- **`entityMaterial`** lights the albedo by the painted ramp (`RAMP.figure`, or the class in `ramp`) and, with `indoor`, by a tunnel's light under the rock: `'entity'` takes the light of whichever entity draws, so many share one material. `normal` (world) or `normalLocal` replaces the mesh's normal; `opacity` dissolves the mesh by dithering, which its shadow does not follow (set `entity.castShadows`).
- **`EntitySkeleton`** has no `Bone` objects. A pose not committed is not uploaded; a committed one is uploaded once, however many meshes and passes draw it.
- **Plants give way** to the shown entities near the camera (`view.passers`, WP-2.228b, WP-2.228c): ferns, sprays of bushes and saplings, tall grass, flowers and the low boughs of trees bend away from a figure that passes and come back behind it in about a second. `passes: { radius, height }` in the entity's options says how large its body is, where the sphere's guess does not do, and `passes: false` leaves the plants alone.
- **`entity.refresh()`** after meshes are added to the object; **`entity.remove()`** takes it out and disposes nothing of the game's.

Without a call, `view.passers` takes the entities and, in the chase camera, what it follows on foot. A game whose figures are drawn another way, or that wants to choose, names them itself; the list is read each frame, so it may be kept and its feet moved:

```ts
view.passers.set([{ id: 'hero', feet, radius: 0.35, height: 1.8 }]); // planet-centered feet; strength 0..1
view.passers.set(null); // the default again
view.passers.enabled = false; // nothing bends; the bench's OFF=passers, ?benchOff=passers
```

The nearest eight within 40 m of the camera count; `id` is who a figure is from one frame to the next. It is drawing alone: nothing that the world places moves, and no rule can ask it.

### The kinematic body

`@nickelm/wanderglobe/body` (WP-2.115, P-047, D-700 to D-703) moves a capsule over the one ground function (Rule 12) and reports what happened; it holds no speeds, input or rules of a game. Nornir's `CharacterController` (`apps/nornir/src/game/character/`) and the engine's `ReferenceController` move on it.

```ts
new KinematicBody(radius: number, ground: BodyGround, spec: BodySpec)
body.place(dir: Vec3d, feet = Infinity): void   // still, on the highest floor at or under feet; waits where the ground is unknown
body.settle(): boolean                           // puts a waiting body down once its ground is known
body.jump(speed: number): void                   // leaves the ground upward at speed (m/s)
body.step(move: Vec3d, dt: number, dist?: number): BodyStep  // moves by move (a tangent, m), then follows the floor or falls for dt
body.slopeAt(dir: Vec3d, feet: number): BodySlope | null    // the floor's full gradient over the footprint, and the fall line
body.column(dir, feet, reach), body.floorAbove(dir, feet), body.headroom()
body.spot, body.height, body.climb, body.onGround, body.lifts, body.gate, body.last, body.spec
```

- **`BodyGround`**, the provider its host passes in (D-703): `height(d)` (the top surface), and optionally `layers(d, feet, reach)` (the layered ground's floor and ceiling, `LayeredGround.at`), `above(d, feet)` (the lowest floor over the feet, `LayeredGround.above`) and `waterLevel(d)` (D-702). Null means not known yet.
- **`BodySpec`**, the shape and limits, tuning values of the host (D-700): `height` (no room under a lower ceiling), `footprint` (half the width the stand is read over), `step`, `stepDown`, `climb` (the steepest rise over run along the move, read `probe` m ahead), `stand` (the steepest full gradient the body stands on; Infinity reads none) and `gravity`.
- **`BodyStep`**, each step's report: `moved` (m), `blocked` (`'unknown' | 'wall' | 'ceiling' | 'gate' | 'ledge' | 'slope'`, or null), `lifted` (found in the rock and lifted onto the floor over it), `onGround`, `floor`, `ceiling`, `hitCeiling`, `slope` and `standing` (on the ground and no steeper than `stand`), `water` and `depth` (the body enters water; its floor is the bed, D-702), and `landed`, a **`BodyFall`** (D-701): the vertical speed at impact, the free fall it equals (v²/2g), and the water's depth there. What a fall costs, whether a body slides and how deep it wades are the game's.
- **`gate`**, a host's rule for entering a column (`(to, floor) => boolean`), for rules such as the reference body's wading limit.
- **`obstacles`**, what stands on the ground (`BodyObstacles`), null for the bare ground: see the obstacles below. With it a step also reports `contact` (what the body met and the way off it, also where it slid on along it) and `pushed` (how far it was moved out of something it stood in), `blocked` may be `'obstacle'`, and `BodySpec.radius` is the capsule's (`BODY_RADIUS`, 0.35 m, by default).

### The obstacles

`ObstacleField` (`/query`, WP-2.119, D-703) holds what a body meets besides the ground, as simple upright solids: a disc for a trunk or a boulder, a box for a house, a wall's bay, a deck, a rail or a kerb. The world view has one over what its layers have placed, so a body meets what is drawn:

```ts
const field = view.obstacles; // WorldScene's: kept up to date by the view once a frame
const query = new WorldQuery({ …, obstacles: field }); // rays, sight lines, floors and standing
const body = new KinematicBody(radius, query.bodyGround(0.3), spec);
body.obstacles = field; // its sweep
field.follow(body); // keep the records round this body; unfollow(body) when it goes
field.ready(d); // whether everything round d is in
```

- **Classes** (`Solid.cls`). `block` stops a body: trunks, boulders, logs, buildings, town walls with their towers and gatehouses (a body passes under the arch), landmarks, piers, parapets, railings, retaining walls, the kerbs along a tunnel mouth's paving. `step` is stepped onto where its top is within the body's `step` and blocks where it is higher: decks, landings, a ford's stones, low stumps and stones, shrubs. `floor` only carries: the stride between two stones, and a ramp where a deck's end or a rope bridge's landing stands over the ground, a footbridge's along its path (neither is drawn). Grass, flowers, bushes and pebbles are nothing.
- **The body** slides along what it meets. One found inside a solid (a tree placed where it stands, a jump that ended in a wall) is not held by it and is moved out by at most 0.25 m a step. The tops of blocks carry a body that lands on them.
- **`WorldQuery.obstacles`**: `raycast`'s `hit.what` is then also `tree`, `rock`, `building`, `wall`, `bridge` and the like, `sight` ends at them, `floorAt` knows the decks and `walkable` answers `'obstacle'`. A railing's bars and a shrub are seen through, and crowns are not solids. `{ obstacles: false }` leaves them out of one ray or sight line. `query.body` stays the bare ground, since the body takes the obstacles by itself.
- **Reach.** The records are kept in blocks of about 190 m within 64 m of each followed body, built one source of one block a frame; away from every followed body there are none, so follow what must see or be seen. In the view they come from its layers, near its camera: a layer switched off gives none.
- **Its own sources.** A game without the view, a proving ground or a test makes a field over its own `ObstacleSource`: `new ObstacleField({ radius, sources: [{ version: () => 1, build: (block, put) => { … put(solidBox('wall', 'block', at, along, 6, 0.4, base, top)); return true; } }] })`, with `solidDisc` for round things and `inBlock(block)` to put each solid in the one block its middle lies in; `field.settle()` builds everything now, `field.update()` once a frame.
- **The cost.** 13 bodies running about cost 0.05 ms a frame in a forest and 0.1 ms in a town, upkeep and questions together (Node, seed 1983, `tools/obstacles.preview.ts` with `COST=1`). A source that needs longer for a block than a frame should take returns `'more'` from `build` and is asked again in the next; a town's ground is read this way, 100 points a frame.

### The world queries

`@nickelm/wanderglobe/query` (WP-2.118, P-047, D-703) answers what a game asks of the ground, headless. It reads the ground through **`GroundSource`s** the host passes in, asked in order, and holds no ground of its own: the renderer's `drawnGround(view.terrain)` (`/render`) answers with the facets the terrain draws, on its finest tiles; `tileGround` is its headless twin over the same data tiles, with the world's fine relief if the host gives it (`fineReliefOf`, WP-2.145; without it the answers miss the shapes of 6 to 50 m, up to about 2 m); `groundOf(height, water?)` wraps a made ground, as a proving ground's or a test's. An answer is null where no source knows the ground, never a guess, and carries the tile **`level`** it was read at: `MAX_TILE_LEVEL` (12) is the drawn ground itself, less is a coarser tile's smooth height.

```ts
import { WorldQuery } from '@nickelm/wanderglobe/query';
import { drawnGround } from '@nickelm/wanderglobe/render';

const query = new WorldQuery({
  radius: opened.params.radius,
  ground: drawnGround(view.terrain), // or tileGround({ radius, seed, edits, fineRelief, tile: (key) => … })
  layers: opened.edits.layers, // tunnels and openings; the open ground alone without them
  rivers: opened.riverIndex, // the rivers' water
  // The road or path under the feet; while the footpaths are laid, those the view has taken.
  roads: opened.paths ? () => opened.paths!.inView : opened.alignments,
  geology: opened.global.geology, // the rock under the feet
  tide: { now: () => time, orbit, calendar }, // the sea at the tide's level; without it at its mean
});

// Directions are unit vectors from the planet's center, positions planet-centered (m), heights over the sea (m).
query.ground(d); // { height, surface, level }: the feet's ground or bed, and what is drawn
query.slope(d); // { slope, angle, normal, down, level } over a 1 m footprint (D-700)
query.water(d); // { kind: 'sea' | 'lake' | 'river' | null, surface, bed, depth, level }
query.surface(d); // { biome, cover, rock, road, water, forest, level }

// Can a wolf stand there? What stops it: 'rock', 'ceiling', 'slope', 'water' or 'obstacle'.
const wolf = { height: 0.9, radius: 0.35, stand: Math.tan(35 * DEG), wade: 0.4 };
const there = query.walkable(d, wolf); // { ok, blocked, floor, room, slope, depth, level }

// The ground under a pointer, and whether two eyes see each other (false where rock, ground or water is between).
const { hit, known } = query.raycast(eye, dir, 500, { water: true }); // hit: { distance, point, normal, what }
const seen = query.sight(eyeA, eyeB) ?? true; // null: the ground between is not known yet

// The ground a body moves on: the same columns, floors, ceilings and water levels.
const body = new KinematicBody(radius, query.bodyGround(0.3), spec);
```

- **The slope** is three samples across the footprint in each axis (`QUERY_FOOTPRINT`, `KinematicBody.slopeAt`'s own rule), so a stone 0.3 m high ahead of the feet does not make a slope. With `feet` it is the slope of the floor at that height, a tunnel's under a hill.
- **The water** of a lake and the sea is the level its tile holds, over the ground as the bed. A river's surface is the ground the world paints it on, between its natural banks, and its bed is that less the channel's profile (`channelDepth`); the river index's own surface elevations are the generator's and may stand far off the drawn ground.
- **`raycast`** finds the ground, a tunnel's inside, the water where asked and what `query.obstacles` holds (WP-2.119). `known` is false where part of the ray ran over ground no source knew. It steps by a share of the room round it, at least 0.75 m, and may pass a spire thinner than its step.
- **`sight`** is the contract's `lineOfSight` in pieces of 32 m (a sample a meter), and a ray past 256 m or within reach of a tunnel.
- **The cost** in Node, on the finest tiles of seed 1983's walk path: `ground` and `water` about 1.5 µs, `slope` 6, `surface` 3 to 6, `walkable` 10, a 60 m ray 80, a sight line of 20 to 60 m 50; a dozen wolves asking at once about 0.6 ms, and 5 ms the first time over ground not read before (`tools/worldQuery.preview.ts`). With a `tide`, on a coast, `water` costs up to 0.7 µs more and `walkable` up to 5.

### Where a walker can go

A **walkability field** (`/query`, WP-2.123, D-704) says of every 16 m of a region how steep it is under a walker's limits, how deep its water is and how much of it trees and houses take, with the tunnels, bridges and fords as links off the grid. `findWalk` answers from it whether one place can be walked to from another, and by which way; `nearWay` answers for one body and some tens of meters with no field at all.

```ts
import {
  buildWalkField,
  findWalk,
  loadWalkField,
  nearWay,
  saveWalkField,
  walkFieldKey,
} from '@nickelm/wanderglobe/query';
import type { WalkFieldRecord } from '@nickelm/wanderglobe/query';
import { GameStore, walkHostOf, WalkWorkers } from '@nickelm/wanderglobe/world';

const limits = { climb: Math.tan(40 * DEG), stand: Math.tan(46 * DEG), wade: 1.1, footprint: 0.5 };
await opened.paths?.whole; // the fords and footbridges come with the last footpath
const host = walkHostOf(opened, { trimStreams: true }); // trimStreams only while nothing draws the world
const runner = new WalkWorkers(); // one less than the machine's threads, at most 6
const store = new GameStore<WalkFieldRecord>({ name: 'walks', keyPath: 'key' }); // the game's own store

const key = walkFieldKey({ world: opened.key, alignments: opened.alignments, center, limits });
let field = await loadWalkField(store, key);
if (!field) {
  ({ field } = await buildWalkField(host, { center, limits, runner, onProgress, cancelled }));
  await saveWalkField(store, key, field);
}
const way = await findWalk(field, {
  from,
  to,
  gait: { speed: 9, swim: 4, least: 0.4 },
  runner,
  host,
});
// way: { found, reason, line: { points, heights, length, climb, time }, end, short, … }
runner.dispose(); // ends the workers and their memory
```

- **`layPeakTrails`** (WP-2.124) lays the lines of `WorldGraph.peakTrails`, a trail from a village to each named peak near one, on the same `host` and `runner`, under the limits `PATH_LIMITS`: to the top, to a shoulder near it, or to the best place its search came to, with the reason (`effort`: the search stopped at its count, and there may be a way), its turns under 1 m of radius counted and every place of it that a walker does not pass. It takes 180 to 360 core-seconds on a whole world (44 to 54 trails), and opening a world does not run it.
- **`opened.paths`** (WP-2.174b) lays the footpaths and game trails after the world is open, and the record is the eager build's to the byte: `pace` workers lay them, the nearest to `center(dir)` first; `await paths.near(dir)` lays those of the nine level-5 tiles round a place before all others; `all()` lays every one; `whole` resolves with the finished record. With `Engine`, `engine.trailFollower` does all of that, covers the view while the paths of a new place are laid (`engine.onCover`, which a host may replace) and says so in `covered`: hold the character meanwhile.
- **`opened.trails`** (WP-2.124a) lays the same trails on demand, byte for byte, on workers of its own, and keeps them beside the world in the cache: `near(dir)` asks for those within 20 km, nearest first, `trails.pace` of them at a time; `await trails.trail(peak)` lays one before all others, at any pace; `cancel()`, `progress`, `onLaid(told)`. It is null with `?trails=0`. `peakTrailOf(opened, peak)` answers at once: `state` `'laid'` with the trail's ends, length, climb, line, how it ends (`'top'`, `'shoulder'`, `'short'`) and why, `'not laid'`, or `'none'`. `trailLayerOf(world, { store })` (`/world`) makes the layer over a world a tool assembled itself. With `Engine`, a host need call none of these: `engine.trailFollower` asks for the trails near the place picked on the map and near the view's eye, lays them by the profile's `trailWorkers` behind the walk (none on `DEVICE_PROFILE`: only while the map is drawn), draws them on the map and takes them into the view when the map closes or the eye jumps. Before a jump to a place that shows a trail, `await engine.trailFollower.arrive(peak, onWait)` lays that one first and has the view take it with its next frame; `PlaceTrip` (`/dev`) does so for the places list.
- **`WalkLimits`** are the walker's: `climb` the steepest rise along a move and `stand` the steepest full gradient it stands on (rise over run), `wade` the deepest water it walks in, `footprint` the reach the gradient is read over (m). A field holds for its limits only; they are part of its key. `side` sets the region's size (40 km by default).
- **`WalkField`** reads a field: `cellAt(d)`, `slope(c)` (`SLOPE_CLASS`: under 10°, 20°, 30°, up to `climb`, up to `stand`, up to 60°, over it, unknown), `water(c)` (`WATER_CLASS`), `blocked(c)`, `height(c)`. The data (`WalkFieldData`) is plain and may be posted or stored.
- **`WalkGait`**: the speed on level ground, the speed swum (0 for a walker that does not swim: deep water is closed) and `least`, the share of the speed that a climb never goes under. Uphill costs Tobler's factor, `exp(−3.5 × grade)`; downhill is walked at full speed.
- **`findWalk`** searches the cells, then walks the way again on the drawn ground every 4 m, where the limits are closed; where that fails it closes the cells and searches anew, at most 48 times. `found` is false with a `reason` (`'slope'`, `'water'`, `'obstacle'`, `'outside'` the region, `'effort'` for a search given up), and `line` then ends at the nearest place it reached, `short` meters from the goal. A way that is found was walked on the drawn ground from end to end. A refusal is strong evidence and no proof: the closed cells are a judgment, and a gully narrower than a cell can lie among them. An ordinary way of 4 to 10 km takes 1 to 2 s, one up a high summit 5 to 45 s, so ask it ahead of time. Without `host` the cells answer alone, at once and unproven.
- **`nearWay`** is for a body that something holds: `nearWay({ ground: query.body, radius, from, to, limits: { …limits, step }, body: { radius, height }, obstacles: view.obstacles })` gives the points to walk to in order and whether they arrive. It reads at most 600 places on a grid of 1.5 m, within 40 m, about 4 ms; ask it when the body is held, not every frame.
- **`buildWalkField`** holds two rows of data tiles at most, whatever the region's size; `cancelled` ends it with `WalkCancelled`. `walkInline()` runs the jobs on this thread instead of workers, for a tool or a test, and `walkFieldOf(ground, …)` makes the field of a made ground.
- **Not in it.** Town walls and houses count as a share of the town's ground (a quarter), not one by one. A world with `?deform` or `?settle` cannot be sent to the workers. A host that changes the ground beyond the world's key (a built dam) names it in the key's `also`.

### A map on parchment

`parchmentMap(view, world, options)` (WP-2.295) draws a square of an opened world from above, in ink on parchment: the relief, the waters, the woods and the fields, the roads and paths as they are laid, houses, walls and names; on a near sheet (some 600 m across a village) each house and the names over their doors. It is for a loading screen while the ground settles, or for a settlement up close.

```ts
import { parchmentMap } from '@nickelm/wanderglobe/render';

const map = await parchmentMap(engine.view, opened, {
  center: eye, // a direction, or { lat, lon } in radians
  side: 5000, // m of ground inside the frame
  size: 1024, // px, at most PARCHMENT_MOST (2048)
  onStep: (step, map) => box.replaceChildren(map.canvas), // 'land', then 'made'
  marks: [{ at: camp, sign: 'camp', text: 'Robbers', reach: 300 }], // the host's own, drawn in ink
});
const [x, y] = map.at(hero); // where a mark of the host's goes (px of the canvas)
if (map.lacks.length > 0) await map.refresh(); // later, once more is there
```

- **The result**: `canvas`, `center`, `side`, `metersPerPixel`, `frame` (the framed ground in the picture), `at(direction)`, `lacks` and `refresh()`. North is up. The sheet's edge is worn and the canvas transparent outside it; `paper` and `behind` set the colors, `plain` fills the canvas with paper, `title` writes over the frame.
- **Marks.** `marks` sets places of the host's own on the sheet, each a small drawn sign with its `text` and, with `reach` (m), a ring round the ground it means. The signs (`PlaceSign`) are the landmarks' (`inn`, `smithy`, `mill`, `hall`, `temple`, `shrine`), `camp`, `animals`, `monsters`, `sought` (a star) and `place` (a point). What moves while the map is open is better drawn over the canvas at `map.at(…)`.
- **For a round map.** `bare` draws the ground alone to the picture's edge, without margin, frame, rose or scale, `ink` sets the size of pens and signs (in the picture's own pixels there), and `words` writes `'all'`, `'places'` or `'none'`. Draw a piece half as wide again as the round map shows, slide over it, and ask for the next before its edge comes: `{ center, side: 2250, size: 504, bare: true, ink: 1.3, words: 'none' }` for 1.5 km across 336 pixels.
- **It waits for nothing.** It reads what the view and the world have at hand and names the rest in `lacks`: `'ground'` (coarse heights stand in for tiles not loaded), `'streams'`, `'roads'` (the graph's coarse lines), `'paths'`, `'plans'` (roofs by the settlement's size). `patience` (ms) lets it ask for missing ground first.
- **Its cost.** The page's thread gathers the sheet in slices of about 5 ms, and a worker draws it; nothing of it runs in a frame, and the worker ends with the picture.

### The world events

`WorldEvents` turns the clock, the sun and the weather into events. It keeps no time: `update` it with the world's time each frame and the place it watches from.

```ts
import { WorldEvents } from '@nickelm/wanderglobe/query';

const events = new WorldEvents({
  radius, orbit: EARTH_ORBIT, calendar,
  angles: { night: -6 * DEG },                              // the sun's angles over the apparent horizon
  weather: (d, t) => sky.view(t).report(d, t),              // a WeatherReport, or null
});
events.on('phase', ({ phase, time }) => phase === 'night' && nightfall(time)); // 'dawn' | 'day' | 'dusk' | 'night'
events.on('weather', ({ kind, strength, from }) => …);      // 'clear' | 'cloudy' | 'fog' | 'rain' | 'snow' | 'storm' | 'dust'
events.on('thunder', ({ distance, energy }) => …);          // passed on by events.thunder(…), e.g. from the scene's lightning
events.on('ready', ({ dir, radius }) => …);                 // after events.whenReady(query, dir, radius)

const place = { dir: spawnDir, height: 12 };                // the horizon is measured from this height
events.jump(savedTime, place);                              // at the start and after a load: what a jump passes does not fire
events.update(time, place);                                 // each frame; everything since the last call, in order
events.next('night', time, place);                          // when it comes, or null within a year
events.phase(time, place);                                  // which holds now
```

An event's `time` is when the sun crossed the angle, within a millisecond, not when the frame came; a step of any length and any time scale gives each event once, and a listener may `jump` (a rest until morning) without the events of the time it skipped. The angles are measured against the apparent horizon at `place.height` (its dip, `horizonDip`), and by default dawn and night come at −6°, day and dusk at 0 (D-696). At the pole itself, where the sun circles at one height, a phase can be missed.

### Profiles and the ground detail's layers

`@nickelm/wanderglobe/profiles` (WP-2.138, P-049 Section 9, P-050, D-814) holds what a game tunes the engine with as data. An `EngineProfile` names its domain modules, its budgets (the terrain's LOD, the render detail level, the tile memory, the build budget per frame and the terrain's share of it, the prefetch, the quality governor's order, the eye's floor over the ground) and its layers, the ground detail by name. `GROUND_PROFILE` holds the values the code had before WP-2.138, unchanged; a game derives its own:

```ts
import { GROUND_PROFILE, defineProfile } from '@nickelm/wanderglobe/profiles';
const sparse = defineProfile(GROUND_PROFILE, 'sparse', {
  layers: { grass: { enabled: false }, trees: { range: [0, 120] } },
});
engine.createView({ profile: sparse });
view.settings.layers.cover.enabled = false; // at run time
view.settings.layers.off('grass,boundaries'); // a list, the bench's aliases or 'all'
view.settings.layers.apply({ trees: { range: [0, 200] } });
```

Each layer has `enabled`, its `range` (m from the eye, from and to), an optional `ceiling` (the highest the eye may stand over the ground for it to draw), its `share` (its weight in the build budget the layers share with the terrain each frame; `null` for a layer built outside it) and its inner `bands`. The ground profile's:

| Layer              | Draws                                                                         | Range (m)               | Ceiling (m) | Share | Bands (m)                      |
| ------------------ | ----------------------------------------------------------------------------- | ----------------------- | ----------- | ----- | ------------------------------ |
| `grass`            | The grass field near the eye                                                  | 0–60                    | 60          | —     |                                |
| `flowers`          | Flowers in the carpet (needs `grass`) and the meadows' color afar (WP-2.160b) | 0–58                    |             | —     |                                |
| `cover`            | Ground cover: shrubs, rocks; tufts of flowers where `flowers` is off          | 0–800                   |             | 1     |                                |
| `buildings`        | The structure layer: industry and the town scatter                            | 0–12,000                | 15,000      | 1     |                                |
| `trees`            | The mesh trees (off, the whole forest goes, impostors too)                    | 0–200                   | 4,000       | 1     |                                |
| `impostors`        | The trees' impostors                                                          | 200–2,600               | 4,000       | —     | crests to 5,000                |
| `canopy`           | The canopy shell                                                              | 2,000–12,000            |             | —     |                                |
| `fieldBoundaries`  | Walls and hedges round the fields                                             | 0–1,500                 | 2,500       | 1     | near 450                       |
| `terraceFaces`     | The terraces' stone faces (off by default, D-768)                             | 0–1,100                 | 2,500       | —     |                                |
| `footpaths`        | Footpaths and trails in the terrain's paint                                   | everywhere              |             | —     |                                |
| `tunnelInteriors`  | Tunnel interiors and the openings' frames                                     | 0–2,500                 | 6,000       | —     |                                |
| `settlementDetail` | Planned settlements (needs `buildings`)                                       | 0–12,000                | 15,000      | 1     | kit to 600, boxes to 2,000     |
| `roads`            | Roads in the terrain's paint                                                  | everywhere              |             | —     | the road's profile 1,500–2,000 |
| `bridges`          | The bridge kit                                                                | 0–12,000                | 15,000      | —     |                                |
| `fineBands`        | The ground paint's finest bands                                               | fades over 150–400      |             | —     |                                |
| `fineRelief`       | The ground's shapes of 6 to 50 m by kind (the world holds them, drawn or not) | 0–600 (levels 10 to 12) |             | —     |                                |

`budgets.memory` (WP-2.153) holds what the engine reserves whatever it draws: the most physical pixels per CSS pixel, the terrain's slots, pages and samples on the GPU, the object shadow map, the textures of the earthen houses and of the houses on posts, each made when such a house is first drawn (`earthTexels`; under 512 they are drawn without relief), the map's caches and town texture, and whether the grown trees may be drawn (`grownTrees`). `DEVICE_PROFILE` is the ground profile with smaller ones, for a phone or a tablet; its layers and its selection are the ground profile's, but for a shorter `forestFloor` and no `flowers`. `Engine.create({ …, profile })` sizes the canvas by it and gives it to `createView` and `createMap`; `engine.pixelRatio` is the screen's ratio up to the profile's most. A map that stays while another view is drawn frees its relief's tiles by `release()` and loads them again when it is drawn. `Engine.create`'s `onDeviceLost` tells a host that nothing draws any more. `openWorld` writes the world into the cache before it calls `show`, once after the global pass and once more with the roads, and `onStep` names each step of the build (`BUILD_STEPS`). `meterGpuMemory(device)` and `typedArrayParts(roots)` (`/dev`) list the memory by part.

A layer switched off is neither built nor drawn and lets go of what it built. `fineBands`' range and the roads' profile band are compiled into the terrain's shader, so they are read when the view is made and only their switch acts at run time. The bench's `OFF=` and `?benchOff=`, and the app's `?layersOff=`, `?boundaries=0` and `?terraceFaces=1`, write the same object. The air profile and the ground module behind a dynamic import are to build (WP-2.138b).

### The world database

The browser's world cache is one IndexedDB database, `wanderglobe-worlds` at version 2 (`DB_NAME`, `DB_VERSION` in `src/world/worldStore.ts`), whose object store `worlds` is the engine's. A game keeps its own records in object stores it names in the same database (WP-2.116, D-685); the engine creates them beside the cache, never reads or clears them, and a store's name, once used, keeps its records across builds. Nornir's saves live there, in the store `saves` (key path `id`) that the engine itself created before WP-2.116, so a save written before the move loads after it (`apps/nornir/src/app/saves.ts`).

```ts
interface GameStoreSpec { readonly name: string; readonly keyPath: string }    // any name but 'worlds'
new GameStore<T>(spec: GameStoreSpec, factory: IDBFactory = indexedDB)
store.put(record: T): Promise<void>               // writes, replacing the record of the same key
store.get(key: IDBValidKey): Promise<T | null>
store.getAll(): Promise<T[]>                      // in key order
store.delete(key: IDBValidKey): Promise<void>
store.close(): void                               // a later call opens the connection again
new WorldStore(factory: IDBFactory = indexedDB, gameStores: readonly GameStoreSpec[] = [])
```

- **The layout.** Whichever opens the database first creates the cache and the stores it names: a game passes its specs to its `WorldStore` as well, so a new database has the same layout at version 2 as one an older build wrote. A database that still lacks a store a game names (opened first by a page that named none, such as an engine tool) gains it at the next version; connections give way to that upgrade and open again at the next use, and a database past `DB_VERSION` opens at its own version.
- **What a record holds is the game's.** Its format, its migration and what it points at (Nornir's saves name their world by seed, parameters, resolutions and generator version, never by a cached world) are the game's; `WorldStore.clear()` empties the cache only.

**What Wanderglobe takes from a game.** Three inputs, all plain data: the cultural regions that key settlement styles (Rule 14), lighting levels and ruin states through the city layer, and the historian's edits.

## The data contract

`@nickelm/wanderglobe/contract` is the contract of WP-2.110d (P-046, D-601), at the package's boundary (D-680). `tests/contract.test.ts` imports only this entry and freezes three things: the types, through fixtures that read every field of `WorldGraphInput` and `WorldGraph` and exercise the height function's exports; the surface, the list of the entry's export names; and the values, the digests of the coarse fields, the graph and 10,000 sampled heights for seeds 1983, 4 and 7 at the pinned `GENERATOR_VERSION`. A change to any of the three needs Niklas's approval, named in the commit.

## The build and the assets

`npm run build -w @nickelm/wanderglobe` (or `node packages/wanderglobe/scripts/build.mjs`; `npm pack` runs it first) builds the package into `dist/` (WP-2.137, D-790, `scripts/build.mjs`):

- **JavaScript.** ESM, ES2022, one output module per source module, every dependency external, by Rolldown (Vite 8's bundler) used directly: Vite's library mode inlines the `new URL` assets as data URLs and bundles each worker into one hashed file. `dist/` mirrors `src/` (`src/core/rng.ts` → `dist/core/rng.js`); `tests/helpers/` builds into `dist/testing/`, the bench's paths into `dist/dev/bench/paths/`.
- **Declarations.** `tsc --emitDeclarationOnly` without declaration maps, since the package ships no source for them to point at (`tsconfig.build.json`, D-819), moved into the same layout, their relative specifiers given `.js`, so a consumer's `moduleResolution` `bundler` and `nodenext` both read them. They name WebGPU's types (`GPUDevice`, `GPUAdapter`) as globals: TypeScript 6's DOM library has them; with an older TypeScript, add `@webgpu/types`. three.js's types come from `@types/three` at the peer's version.
- **The model specs and the bench's paths** reach the code through generated index modules (`src/data/models/index.generated.ts`, `src/dev/bench/paths.generated.ts`) in place of Vite's `import.meta.glob`, so Vite, Node and every bundler read the same static imports. After adding, renaming or removing a spec or a path, run `node packages/wanderglobe/scripts/indexes.mjs`; `tests/generatedIndexes.test.ts` fails while an index and its folder disagree.
- **The fonts, the kit and the workers.** The settlement kits are `assets/kits/medieval-north.kit` with one file more for each of its peoples (`medieval-north.english.kit`, `.norse`, `.celtic`), `assets/kits/earthen-courts.kit` and `assets/kits/raised-timber.kit`: packed geometry, 2.4 MB together, of which a settlement fetches the files its houses are built of and which leaves the memory a minute after the last settlement that needs it (WP-2.305; the last two are for the style regions of dry lands and of the wet tropics, on by `EARTHEN_BY_DEFAULT`; `?earthen=0`, a switch of `worldSwitches`, leaves both out), made by `tools/settlementKit/build.py` (P-065). The grown trees are `assets/kits/trees.glb`, made by `tools/treeKit/` (P-078) and loaded only with `?trees=grown`, another of its switches, off by default (WP-2.248c). The map's three label fonts (EB Garamond 500 italic, Fira Sans 500 and 600) are files in `assets/fonts/`, under the SIL Open Font License beside them (`assets/fonts/OFL.txt`); the eleven workers are modules of their own, which import no bare specifier: nine in `dist/workers/` (worldgen, water, stream, alignment, city, paint, forest kit, material kit, walk) the water sheets' beside its layer (`dist/render/world/water/surface/sheet.worker.js`) and the parchment map's (`dist/render/map/parchment/parchment.worker.js`). All load by `new URL('…', import.meta.url)` from the module that needs them, a pattern Vite (build and dev), webpack 5, Rollup with its URL plugin, Parcel 2 and plain browser modules follow. A host whose bundler does not copies the package's `dist/` and `assets/` to a place it serves and calls `setAssetBase(url)` (the root entry) with that copy's URL before the engine starts: the fonts then load from `<base>/assets/fonts/`, the kit from `<base>/assets/kits/` and the workers from their folders under `<base>/dist/`; a browser starts module workers from the page's own origin only. The shipped code reads no `import.meta.env`.
- **The manifest.** `files` is the allowlist (`dist`, `assets`, `README.md`, `LICENSE`, `THIRD_PARTY.md`, `CHANGELOG.md`), held by `tests/pack.test.ts` against `npm pack --dry-run --json`, so no `src/`, `tests/`, `tools/`, `docs/` or `examples/` ships; `sideEffects` is false but for the style sheet, the sandbox page and the workers; `engines` asks Node 22.12; three.js is a peer dependency (`~0.187.0`), opentype.js and lil-gui dependencies, `webgpu` (Dawn's Node bindings, for the CLI and headless rendering to come) an optional peer dependency (`peerDependenciesMeta`), which npm installs only when the consumer asks for it, `npm install webgpu` (D-791, D-817).
- **Node.** Every entry but the two pages imports in plain Node from the build (`/contract`, `/core`, `/edits` and `/body` are checked by `tests/pack.test.ts`); generating or rendering needs a WebGPU device, a browser or Dawn.

## Layout and commands

```
src/core/ world/ render/ workers/   the generator and the renderer (CLAUDE.md, Repository Structure)
src/index.ts, src/engine/           the façade (Engine)
src/world/open/                     openWorld, the world's assembly
src/weather/                        the weather entry
src/contract/                       the contract entry
src/audio/                          the weather's sound
src/dev/                            the explorer's tools, the viewer and the sandbox
src/world/body/                     the kinematic body
src/world/obstacles/                the obstacle records: solids, their field, the sources
src/world/placement/ structures/    where trees, cover, bridges, fords and walls stand, for the renderer and the records
src/profiles/                       the engine profiles and the ground detail's layers (renderer-free)
src/reference/                      the reference body and mannequin
src/data/models/                    model specs (JSON) and their generated index
assets/fonts/                       the label fonts and their license (OFL)
assets/kits/                        the settlement kits (packed), made by tools/settlementKit/
src/data/settlements/               the settlements' style packs and the kits' manifests (JSON)
scripts/                            the build (build.mjs, tsconfig.build.json) and the generated indexes (indexes.mjs)
dist/                               the build (gitignored)
tests/                              Vitest; tests/gpu/ on a real GPU through Dawn
tools/                              offline previews → tools/out/ (gitignored)
docs/                               world-design.md, visual-style.md, art-references/, art-loop/, proposals/
```

Every command in `CLAUDE.md`'s table runs from the repository's root. `npm test` there runs this workspace's tests with Nornir's; `npx vitest run --config vitest.tools.config.ts tools/<tool>.preview.ts` runs a tool from the root, in this folder, where the tools' relative paths (`tools/out`, `docs/art-references`) point. Inside this folder, `npm test` and `npx vitest run --config vitest.tools.config.ts tools/<tool>.preview.ts` work the same.
