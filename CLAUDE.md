# CLAUDE.md

## What Wanderglobe Is

Wanderglobe is a procedural globe for the browser: a deterministic world generator (plates, erosion, climate, rivers, forests, settlements, roads, railways, named geography, weather) and a flat-shaded, stylized WebGPU renderer of that world from standing height to orbit, plus an illustrated map of the globe. It is the world layer for a third-person fantasy role-playing game to build on: fantasy throughout, with no modern weapons or modern military. Everything is generated in code from a seed; nothing is modeled by hand or loaded as a photographic asset. Every figure in it (speeds, sizes, densities) is a tuning value chosen for look and feel.

`docs/world-design.md` is the source of truth for the world: the pipeline, scale, tiles, planet parameters, rivers and networks, settlements, zones and wonders, weather. `docs/visual-style.md` is the source of truth for how it looks. `docs/extraction-notes.md` records how the code base came to be and its known gaps; `tests/scrub.test.ts` keeps the earlier project's vocabulary and modern weapons out of every file. Keep the documents in step with the code: a change to anything they state updates the document in the same commit.

## Commands

| Task                       | Command                                                                                                                                                                                                                                                                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Dev server                 | `npm run dev`                                                                                                                                                                                                                                                                                                                              |
| Unit tests                 | `npm test` (watch: `npm run test:watch`)                                                                                                                                                                                                                                                                                                   |
| Type check                 | `npm run typecheck`                                                                                                                                                                                                                                                                                                                        |
| Lint                       | `npm run lint`                                                                                                                                                                                                                                                                                                                             |
| Everything but build       | `npm run check`                                                                                                                                                                                                                                                                                                                            |
| Production build           | `npm run build` (runs the type check first)                                                                                                                                                                                                                                                                                                |
| Serve production build     | `npm run preview` → `http://localhost:4173/wanderglobe/`                                                                                                                                                                                                                                                                                   |
| Format                     | `npm run format`                                                                                                                                                                                                                                                                                                                           |
| World maps to PNG          | `npm run maps` (env: `SEED`, `RES`, `MODES`) → `tools/out/`; `MODES=graph` draws settlements, roads, railways, bridges, ports and shipping routes; `MODES=features` the named features                                                                                                                                                     |
| Weather preview            | `npm run weather` (env: `SEED`, `HOURS`, `DAYS`, `PRESET`) → `tools/out/`                                                                                                                                                                                                                                                                  |
| Headless renders           | `npx vitest run --config vitest.tools.config.ts tools/render.preview.ts` (env: `SEED`, `GRES`, `VIEWS`, `W`, `H`, `WEATHER`, `QUALITY`, `POST=0`, `MSAA=4`, `PERF=n`, `OUT`); `SCENE=map` draws the world map's views (`globe,night,continent,region,floor,cities,city,winter,sharp`); `VIEWS=checks` renders the style guide's checks 1–5 |
| Sky, clouds, precipitation | `tools/sky.preview.ts`, `tools/clouds.preview.ts`, `tools/precip.preview.ts`, `tools/shadow.preview.ts`, `tools/post.preview.ts` with the vitest tools config                                                                                                                                                                              |
| Models                     | `npx vitest run --config vitest.tools.config.ts tools/models.preview.ts` (`MODELS=a,b`) → `tools/out/model-*.png`; `tools/trees.preview.ts` renders the tree kit                                                                                                                                                                           |
| Effects sandbox            | `npm run dev`, then `/effects.html`; headless: `tools/effects.preview.ts` (`SHOTS`, `W`, `H`, `POST=0`, `PERF`, `OUT`) → `tools/out/effects/`; in Chromium: `node tools/effects.screens.mjs` with `npm run preview` up                                                                                                                     |
| Rivers, terrain, tiles     | `tools/rivers.preview.ts` (river bed invariants), `tools/terrain.preview.ts`, `tools/tiles.preview.ts`, `tools/relief.preview.ts` (`LAT`, `LON`), `tools/riverInvariants.preview.ts`                                                                                                                                                       |
| Alignment, networks        | `tools/alignment.preview.ts` (`LIMIT`, `NEAR=lat,lon,km`, `SAVE`), `tools/networks.preview.ts`; `ALIGNMENTS=<saved>` in the render preview draws a saved record                                                                                                                                                                            |
| Settlements                | `tools/cities.preview.ts` (`SEEDS`, `CITIES`, `TOWNS`, `VILLAGES`, `DRAW`, `REPORT`) → plan drawings and metrics                                                                                                                                                                                                                           |
| World diversity            | `tools/diversity.preview.ts` (`SEEDS`, `GLOBAL=1`) → `tools/out/diversity.md`                                                                                                                                                                                                                                                              |
| Landscape spots            | `tools/spots.preview.ts`; `SPOTS=all` in the render preview frames them                                                                                                                                                                                                                                                                    |
| Browser world cache        | `tools/browser.world.preview.ts` writes a world the way the app stores it (for browser tools without a GPU)                                                                                                                                                                                                                                |

## Directory map

```
docs/world-design.md   the world: pipeline, scale, parameters (do not reformat)
docs/visual-style.md   how it looks: terrain, sky, water, vegetation, settlements, props, effects, the map (do not reformat)
docs/extraction-notes.md  provenance, cuts and known gaps
src/core/      units, float64 Vec3d, coordinates, cube grid, tiles, seeded RNG, noise, names, calendar, moon. Leaf layer.
src/world/     the generation pipeline (CPU stages and GPU kernels under gpu/), the coarse pass (coarsePass.ts) and the
               whole world from a seed (worldBuild.ts), the global pass (globalPipeline.ts, finishWorld.ts), the river
               index, canopy and ground cover, provinces, lithology, zones, props, geography/ (named features, wonders,
               salt flats), names/ (toponymy), graph/ (the world graph: nodes, ports, shipping routes and straits,
               settlements, roads, railways, bridges, crossings, routes, urban extents, the chosen wonders),
               settlements/ (planned towns: streets, blocks, parcels, buildings, landmarks, places), channels/ (meanders),
               networks/ (roads and railways aligned on the eroded ground, a worker pool), edits/ (terrain edits and the
               one height function: corridors, protected channels, pads, frame and samplers, the height service, line of
               sight, sited wonders), weather/ (the synoptic model, presets, the standalone feed, wind), effects/events.ts,
               worldStore.ts (IndexedDB)
src/render/common/  camera-relative placement, orbit camera, cube-sphere and grid globe, palette, climate and habitability
               textures, render scale, the quality governor, terrain/ (quadtree, tile meshes, cache, prefetch, tile wonders),
               water/ (river tables and shading), models/ (spec format, builder, palettes, library, three.js wrapper)
src/render/world/   the world view: worldScene.ts; camera/ (observer, chase, stations); terrain/, atmosphere/, water/,
               clouds/ (volumetrics, the weather texture), forest/, ground/, props/, city/ (planned settlements),
               infra/ (roads, railways, bridges, structures, lights), lighting/ (sun, sky, terrain shadows), weather/
               (weather state, precipitation, lightning), post/ (the pipeline: volumetrics, bloom, grade, grain),
               effects/ (toon smoke, fire, bursts)
src/render/map/     the world map: mapScene.ts, mapCamera.ts, mapRelief.ts, zoom bands, biome fill, hillshade, patterns,
               glyphs, labels/ (SDF atlas, styles, band tables, placement), infra/ (roads, railways, yards, city glyphs,
               urban fill), overlays/ (the generic line and mark layer)
src/render/weather/weatherFeed.ts  the weather model on the main thread, feeding the scene's texture
src/app/       the demo: main.ts, startScreen.ts, walker.ts (the walker and its figure), debugGui.ts, atmosphereSettings.ts,
               buildScreen.ts, timeControls.ts, weatherLine.ts, frameTimeOverlay.ts, mouseCapture.ts, audio/
src/sandbox/   the effects sandbox page; src/viewer/ the model viewer page
src/data/models/  model specs (JSON): tree-*, cover-*, prop-*, bridge-*, house, house-large, block, tower-block,
               factory-hall, stack, fuel-tank, figure-walker
src/workers/   worldgen.worker.ts (the coarse pass and the finish stage), alignment.worker.ts and its pool, city.worker.ts
tests/         Vitest (Node); tests/gpu/ runs kernels and scenes on a real GPU through Dawn and skips without one
tools/         offline previews, output in tools/out/ (gitignored); browser/ launches Chromium for screenshots
```

## Rules

Lint enforces the ones marked ⚙ (`eslint.config.js`).

1. **SI units everywhere.** Meters, seconds, radians, kilograms. Convert at the boundary with `src/core/units.ts` (`3 * KM`, `52 * DEG`). Never store non-SI values.
2. **World time** is a float64 count of seconds since the world's epoch (`WorldTime`); the calendar maps it onto days and seasons.
3. **World coordinates** are planet-centered Cartesian, float64, in meters. +Y through the north pole, +Z through latitude 0 / longitude 0, +X through 90° E. Use `src/core/coords.ts`. Cube faces are 0..5 = +X, −X, +Y, −Y, +Z, −Z with the equi-angular warp; the order is fixed because baked maps depend on it.
4. **Camera-relative rendering.** The three.js camera stays at the origin. Every object's GPU position is `worldPos − cameraEye`, subtracted in float64 before it is written into float32 (`placeCameraRelative`, `placePlanetCentered` in `src/render/common/cameraRelative.ts`). Never put planet-scale coordinates into an `Object3D`.
5. **Determinism.** ⚙ `Math.random()` is banned in `core`, `world` and `workers`. All randomness comes from `rng(worldSeed, "stream-name")` in `src/core/rng.ts`; each stage has its own stream and `fork("sub")` for sub-streams. Never pass one stage's stream to another; adding a stage must not change any other stage's output. The same seed gives the same world on every machine.
6. **Separation.** ⚙ `world` and `core` never import `render`, `app`, `sandbox` or `viewer`; `core` imports nothing else from `src/`; `world` may use `three/webgpu` and `three/tsl` for GPU compute but never `lil-gui`; ⚙ `world/settlements/` imports nothing of the renderer, the app, the workers or the weather; ⚙ `workers` and `render` never import the app pages.
7. **WebGPU is required.** No WebGL path. `WebGPURenderer` silently falls back to WebGL 2, so keep the post-`init()` backend check.
8. **Static hosting.** A static site on GitHub Pages under `/wanderglobe/`, no server, no custom headers: no `SharedArrayBuffer`, no `Atomics.wait`, nothing that needs cross-origin isolation. Workers exchange data by `postMessage` with transferred `ArrayBuffer`s. Never use root-absolute asset URLs; load workers with `new Worker(new URL('./x.worker.ts', import.meta.url), { type: 'module' })` and prefix runtime paths with `import.meta.env.BASE_URL`.
9. **The world graph is the planning interface.** Anything that plans over the world (a game's quests, travel, trade) reads `src/world/graph/` (settlements, roads, railways, bridges, ports, shipping routes, named features, the chosen wonders) and never heightmaps or tiles. If planning needs a new fact, add it to the graph builder and its types. Execution (where a character stands, line of sight) may query the terrain through the one height function.
10. **Unsteered generation.** The pipeline never steers toward a particular geography. There is no validity check and no rejection: every seed is a world. The one exception serves variety: a continent's character is drawn from what its tectonics allow, and the distinctness check may redraw the smaller of two look-alike continents, at most twice, from seeded sub-streams.
11. **Visual style.** All rendering, models and UI follow `docs/visual-style.md`: Part I for the world view, Part II for the map. The map never draws individual trees or buildings; the world view never goes above the horizon's needs for its tiles. Models are built in code from JSON specs (`src/data/models/`, class budgets in `src/render/common/models/spec.ts`). If something must deviate from the guide, update the guide in the same commit.
12. **One height function.** Every change to the terrain surface beyond the tile kernel's own synthesis (road and railway corridors with their banks, pads) is an analytic edit, a pure function of direction and the unedited height, applied after the render detail (`src/world/edits/`). `TerrainEdits` holds them, `terrainEditsFor` assembles them, and `HeightService` (the global grid plus the edits) is the ground where tiles are not to be waited for. Everything that asks the terrain's height (mesh vertices, trees, buildings, the cameras, a walker, line of sight) goes through that one function. River channels stay last: no edit may raise the ground inside a protected channel, and a road or railway crosses a river on a bridge, never on terrain.
13. **Landform, biome, surface.** Three separate layers make every landscape, each with one source. **Landform** comes from tectonics and rock: the province sets uplift and which landforms form; the lithology sets erodibility, talus, rock color and gates landforms (strata only in layered sedimentary rock in a dry climate, karst only in limestone). **Biome** comes from climate, stacked by altitude; climate may gate a landform, but the biome label never decides one, and a province never decides a biome directly. **Surface character** comes from soil, water and disturbance. Zones, props and wonders read the three layers and never change the province, rock or biome maps.
14. **Settlements are the world's.** The settlement generator (`src/world/settlements/`) keys its styles to cultural regions and knows nothing of any game; a game layer reads its plain exports (districts, landmarks, places) and sets lighting levels and ruin states through the city layer.
15. **Models and people.** No real places, emblems or brands. Figures are blocky and toy-like; nothing in the renderer shows gore.

## Level of detail

Level of detail applies in space and time: the renderer refines terrain where the camera looks (tiles by screen-space error, trees within about a kilometer, buildings within 15 km, the canopy shell to 12 km, props within 6 km, settlements by detail level), and a game should refine its units the same way around its camera. Tiles are a pure function of direction, synthesized on the GPU on demand from the global grid; nothing is stored but the global maps and the alignments.

## Working rules

- Run `npm run check` before declaring a task complete; `npm run build` before a release.
- A visual change is judged from the headless renders (`tools/render.preview.ts`, `tools/models.preview.ts`, `tools/effects.preview.ts`) read as PNGs, and from the browser (`npm run dev`); say what the user should see and how to check it.
- Determinism tests compare a run against itself; threshold tests use fixed seeds. A change to a pipeline stage that alters output bumps `GENERATOR_VERSION` in `src/world/worldStore.ts` so cached worlds regenerate.
- Prefer small, reviewable commits with descriptive messages.

## Tooling notes

- **Three.js is pinned to r187 (`~0.187.0`).** Its WebGPU, TSL and compute APIs change between releases: check the current docs and `node_modules/three/examples/webgpu_*.html` rather than memory. Import from `three/webgpu` and `three/tsl`, addons from `three/addons/...`. Init with `new WebGPURenderer()`, `await renderer.init()`, then `setAnimationLoop`. Run compute with `Fn(() => …)().compute(count)` and `renderer.compute()`; read back with `renderer.getArrayBufferAsync(storageNode.value)`.
- **World-generation GPU code is plain WGSL on a raw `GPUDevice`** (`src/world/gpu/`). Vitest runs it on this machine's GPU through Dawn's Node bindings (the `webgpu` dev dependency); GPU tests skip without an adapter (`tests/gpu/device.ts`). With webgpu 0.6.2 on Windows, `queue.onSubmittedWorkDone()` and error scopes after a buffer map crash Node: use `GpuContext.finish()` and `GpuContext.errors`. Kernel checks are self-tests in `world/gpu/selfTests.ts`, so they also run in the browser (debug panel → Self-tests).
- **Headless renders** (`tools/render.preview.ts`) draw the real scenes with three's `WebGPURenderer` on Dawn into PNGs. The first run per world generates it (about 25 s); later runs load it from a disk cache in the OS temp directory.
- **Vitest traps.** `npx vitest run --disable-console-intercept <file>` takes the file as the flag's value and runs the whole suite: put the file first. On Windows, run Vitest from a directory whose drive letter is upper case (`C:\…`, as PowerShell gives it); from a Git Bash `cd /c/…` Node's cwd is `c:\…`, the test files import a second copy of Vitest and every file fails at `describe`. Vitest sets `process.env.MODE` to `test`. Transformed modules are cached in the Vite cache by the config file's content.
- **No GPU (cloud sessions).** `apt-get install -y mesa-vulkan-drivers` gives Dawn the lavapipe software driver, so the GPU tests and the headless renders run on the CPU, slowly. Chromium's own software WebGPU cannot run the app; `tools/browser/launch.mjs` can start Chromium over lavapipe on Linux.
- **TypeScript is pinned to 6.0**: typescript-eslint 8.x supports `<6.1`.
- **Windows and Dropbox.** Vite's cache lives in the OS temp directory (`cacheDir` in `vite.config.ts`), because a repository inside Dropbox fails with `EBUSY` on the in-tree cache. Keep `node_modules/` and `dist/` out of Dropbox's sync with `Set-Content -Path node_modules -Stream com.dropbox.ignored -Value 1` (PowerShell) after recreating them. Give PowerShell users environment variables on their own line: `$env:SEED = "4"`. Playwright is not a dependency: `tools/browser/launch.mjs` looks in `PLAYWRIGHT_DIR`, `NODE_PATH` and `/opt/node-tools/node_modules`.
