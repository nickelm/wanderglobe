# Wanderglobe

The world engine: a deterministic planet from a seed, its terrain, rock, water, roads and settlements, its weather and light, a WebGPU renderer of it from standing height to orbit, and the tools that check and tune all of it. Nornir (`apps/nornir`) is the game set on its worlds. The test for what belongs here: _would a different game set on this same world need it?_ If yes, it is the engine's (P-047, D-676).

Wanderglobe ships TypeScript source; there is no build step between the workspaces. Vite, Vitest and `tsc` (`moduleResolution: "bundler"`) resolve `@nickelm/wanderglobe/...` through the workspace link and the exports map in `package.json`. Wanderglobe never imports Nornir: `eslint.config.js` forbids it, by the package's name and by any path into `apps/`, and CI runs the lint on every branch (D-678).

## The public API

The exports map is the API: what it does not list, a game cannot import (D-679). Each entry, what it holds today and what is still to build:

| Entry point                                                           | Holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Status                                     |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `@nickelm/wanderglobe`                                                | The façade (`src/index.ts`, `src/engine/`): `Engine`, which starts the renderer and checks its backend, and owns the world view, the map, the camera, the GPU context and the render loop; it opens a world with `openWorld` and hands it to the view (below)                                                                                                                                                                                                                                                                                                                     | since WP-2.136                             |
| `@nickelm/wanderglobe/contract`                                       | The frozen data contract (`src/contract/`): `WorldGraph`, `WorldGraphInput`, `HeightService`, `LayeredGround`, `GroundLayers`, `NO_INTERIORS`, `lineOfSight`, `terrainEditsFor`, and what builds them: `buildWorld`, `DEFAULT_PLANET_PARAMS`, `COARSE_RESOLUTION`, `GENERATOR_VERSION`                                                                                                                                                                                                                                                                                            | exists; frozen (below)                     |
| `@nickelm/wanderglobe/core`                                           | Units, `Vec3d`, coordinates, `rng`, the cube grid and tiles, noise, the calendar and the moon, `WorldTime` (`src/core/index.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                  | exists                                     |
| `@nickelm/wanderglobe/world`                                          | Building, opening and loading a world (`src/world/api.ts`): `openWorld` (the whole assembly a game used to do by hand, below) with `worldSwitches`, `buildCancelled` and `endAlignmentWorkers`; `buildWorld`, `WorldgenClient` (the coarse pass in a worker), `WorldStore` (the browser's world cache), `worldKey`, `GENERATOR_VERSION`, `GameStore` and `GameStoreSpec` (below), `PlanetParams`, `DEFAULT_PLANET_PARAMS`; and the facts a game plans with beyond the graph: `zoneSettlements`, `CITY_POPULATION`, `RiverIndex`, `nameArches`, `namedSummit`, `findLandformSites` | exists; `openWorld` since WP-2.136         |
| `@nickelm/wanderglobe/edits`                                          | The edit API (`src/world/edits/index.ts`): `EditStack`, `TerrainEdits`, the operators of the six layers, the deformation brushes, the cutters and the seams                                                                                                                                                                                                                                                                                                                                                                                                                       | exists; the historian's writer is to build |
| `@nickelm/wanderglobe/body`                                           | The kinematic body (`src/world/body/`): `KinematicBody`, a capsule moved by a displacement over the one ground function, with its spec (`BodySpec`), its ground provider (`BodyGround`) and its report (`BodyStep`, `BodyFall`, `BodyBlock`, `BodySlope`), below                                                                                                                                                                                                                                                                                                                  | exists since WP-2.115                      |
| `@nickelm/wanderglobe/render`                                         | The world view and the map (`WorldScene` with its typed `settings`, `WorldMapScene`, `MapInset`), `showWorld`, the cameras (`ObserverCamera`, `OrbitCamera`, `ChaseRig`), the WebGPU probe, the quality governor and render scale, the view and layer modes, the paint switches' parsers, and the hooks a game draws its entities with (`src/render/index.ts`)                                                                                                                                                                                                                    | exists                                     |
| `@nickelm/wanderglobe/weather`                                        | The weather (`src/weather/index.ts`): the presets (`WeatherPreset`, moved from `/world`, D-805; `WEATHER_PRESETS`, `presetFrame`, `applyPreset`), the grid and frames (`WeatherGrid`, `WeatherView`, `WeatherFrame`, `WeatherReport`), the standalone feed (`StandaloneWeather`), the climate it reads (`buildWeatherClimate`, `meanGround`) and the sound (`WeatherAudio`)                                                                                                                                                                                                       | since WP-2.136                             |
| `@nickelm/wanderglobe/dev`                                            | The explorer's tools, checks and diagnostics (`src/dev/index.ts`): the browser benchmark (`loadBrowserBench`) and its paths and counters, the places list (`worldPlaces`) and the review places, the GPU self-tests and smoke test, the detail probes, the saga study, the edits and frame-time overlays, the atmosphere settings                                                                                                                                                                                                                                                 | exists                                     |
| `@nickelm/wanderglobe/dev/viewer`, `@nickelm/wanderglobe/dev/sandbox` | The model viewer and the effects sandbox, which Nornir's `viewer.html` and `effects.html` load; `@nickelm/wanderglobe/dev/style.css`, their style sheet                                                                                                                                                                                                                                                                                                                                                                                                                           | moved in WP-2.114                          |
| `@nickelm/wanderglobe/reference`                                      | The reference body and mannequin (`src/reference/`): `ReferenceController` and `REFERENCE_TUNING`, the ground controller's values and behavior from before WP-2.115 on a `KinematicBody`, and the walker (`Walker`, which takes a game's controller in its place, `WalkerFigure`), for the engine's tools, tests and explorer (D-683)                                                                                                                                                                                                                                             | cut in WP-2.115                            |
| `@nickelm/wanderglobe/testing/*`                                      | The engine's synthetic fixtures (`tests/helpers/`), for a game's tests that need a world without building one, and the walker's recorded replays (`walkReplay`, WP-2.115)                                                                                                                                                                                                                                                                                                                                                                                                         | exists                                     |

**No internal entry.** Until WP-2.136 the exports map also carried `@nickelm/wanderglobe/internal/*`, every other module by its path, which Nornir's shell used at 135 (file, module) pairs at WP-2.114 and 100 at WP-2.116. WP-2.136 moved the shell onto the entries above and removed it (D-788); `eslint.config.js` refuses a deep path from Nornir, and `tests/surface/entries.txt` lists every entry's names, held by `tests/contract.test.ts`, so a change to the published surface shows in the diff. DB_NAME and DB_VERSION stay off the map (D-807).

### The façade

```ts
Engine.probe(): Promise<{ adapter: GPUAdapter; limits: RequiredLimits } | EngineFailure>
Engine.create({ adapter, limits, container, trackTimestamp? }): Promise<Engine | EngineFailure>
                                     // the renderer on the probed device, with the check that it did not fall back to WebGL 2
engine.renderer, engine.adapter, engine.radius, engine.weatherGrid, engine.grid
engine.createView({ resolution?, input? }): WorldScene        // engine.view, engine.camera (its observer)
engine.createMap({ input? }): WorldMapScene                   // engine.map
engine.gpu: GpuContext                                         // the world kernels' context on the renderer's device
engine.showCoarse(world: World, seed: WorldSeed, resolution: number): void
engine.openWorld(options: EngineOpenOptions): Promise<OpenedWorld | null>
                                     // openWorld with the engine's GPU, settle kernel, cache and worker; shows the
                                     // coarse world and the finished one on the view and the map, then calls shown
engine.start(frame: (now: number) => void): Promise<void>, engine.stop(), engine.dispose()

openWorld(options: OpenWorldOptions): Promise<OpenedWorld | null>   // @nickelm/wanderglobe/world; null when cancelled
interface OpenWorldOptions {
  params: PlanetParams; resolution: number; globalResolution: number
  gpu: GpuContext; store: WorldStore; worldgen: WorldgenClient
  switches?: Partial<WorldSwitches>   // align, alignWorkers, organic, terraces, carve, berms, retainingWalls,
                                      // deform, settle, checks, logChecks, tileOff; worldSwitches(get) reads them from a URL
  label?: string; settle?: (input: SettleInput) => Promise<void>; cancelled?: () => boolean
  onBegin?, onProgress?, onPhaseDone?, onCoarse?, show?, onChecks?, onDone?, onTimings?   // the build screen's hooks
}
interface OpenedWorld {
  key, params, tectonicN, globalN, tectonic, graphWorld, global, riverIndex, synth, wonders, alignments, edits,
  seams, fromCache
}
```

`openWorld` runs, from the cache or by generation, the coarse pass, the global pass, the alignments on their worker pool, the terraces, the berms and the deformation, the seams, the settle blocks and the cuttings' exposure, in the order Nornir's shell ran them before WP-2.136, and saves a generated world to the cache. A game that draws calls `engine.openWorld`; a headless one calls `openWorld` from `/world` with its own `GpuContext` (the settle kernel is the renderer's, `settleBanks` on `/render`, passed in as `settle`).

### What is to build

- **World queries** (`contract`, `world`). Today: the height at a direction (`HeightService`), the layered floor and ceiling (`LayeredGround`), line of sight, and the graph's facts. To build, as one `WorldQuery` façade over the one height function: slope and normal; surface type (biome, cover, rock, road class); water depth; walkability for a body of given height and radius; raycasts against the ground, trees, rocks and structures. No new source of truth: every answer comes from the height function and the layers the renderer draws (Rule 12).
- **Collision.** Today: `KinematicBody`'s sweep against the layered ground (below); nothing against trees, rocks, bridges, paving or walls. To build: collision against trees, rocks and structures (WP-2.119), read by the body's sweep.
- **The edit API** (`edits`). To build in phase 3: a writer the historian calls (`addRoad`, `addRuin`, `addMonument`), compiling each into operators of the edit stack, graph entries and props, as a deterministic stage keyed to the seed. The protection layer still wins: no historical edit raises the ground in a river's channel.
- **Rendering hooks** (`render`). Today a game entity is drawn as the walker is: `placeCameraRelative` and `placePlanetCentered` (Rule 4), `libraryModel` and `modelGeometry`, `litModelMaterial` and `indoorModelMaterial`, `castShadows`, and the chase camera's `ChaseRig`. To build: an `EntityLayer` that draws a game's meshes, rigid or skinned and animated, inside the world's lighting, fog, atmosphere, shadows and level of detail; the game brings the models, the animation state machine and the clips.
- **Events.** Today a game polls `WorldTime` and the calendar, `PlanetLighting`, the weather feed's state, and `lightning.onThunder`. To build: `WorldEvents`, an emitter for the day's phases, weather changes, thunder and tiles becoming ready around a point.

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
src/reference/                      the reference body and mannequin
src/data/models/                    model specs (JSON)
tests/                              Vitest; tests/gpu/ on a real GPU through Dawn
tools/                              offline previews → tools/out/ (gitignored)
docs/                               world-design.md, visual-style.md, art-references/, art-loop/, proposals/
```

Every command in `CLAUDE.md`'s table runs from the repository's root. `npm test` there runs this workspace's tests with Nornir's; `npx vitest run --config vitest.tools.config.ts tools/<tool>.preview.ts` runs a tool from the root, in this folder, where the tools' relative paths (`tools/out`, `docs/art-references`) point. Inside this folder, `npm test` and `npx vitest run --config vitest.tools.config.ts tools/<tool>.preview.ts` work the same.
