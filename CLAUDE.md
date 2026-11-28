# CLAUDE.md

The working guide for anyone, human or agent, who changes this repository. `docs/design.md` says what Wanderglobe is; this file says how we build it.

## What Wanderglobe Is

Wanderglobe is a single-player fantasy role-playing game in the tradition of theme-park MMOs such as World of Warcraft and EverQuest. Every world is generated from a seed and is unique: terrain, climate, peoples, religions, history, place names, zones, quests and the main storyline all come from generation and simulation. The player creates a character, starts in a cozy village and travels outward through a world that grows more dangerous with distance, toward a final confrontation with a sundered god. The game is a theme park built on a sandbox: the world exists as a complete simulated globe, and a game director arranges it into a legible progression.

The code today is the **physical layer** of that game: a deterministic world generator (plates, erosion, climate, rivers, forests, settlements, roads, named geography, weather) and a flat-shaded, stylized WebGPU renderer of that world from standing height to orbit, plus an illustrated map of the globe, with a small shell (`src/app/`) in which a blocky walker stands on the ground. The history simulation, the director, characters, combat and quests do not exist yet; `docs/build-order.md` says in which order they arrive. Everything is generated in code; nothing is modeled by hand or loaded as a photographic asset. Every figure in the code (speeds, sizes, densities) is a tuning value chosen for look and feel.

## Design Pillars

From `docs/design.md`, Section 2. Every change should serve at least one and contradict none.

1. **Everything is generated, nothing feels random.** Each feature has a reason the player can discover.
2. **Theme-park clarity.** The player always knows roughly where to go next and which zones suit their level.
3. **Majestic, epic and cozy.** Comfortable villages, long journeys through beautiful land, dramatic landmarks seen from afar.
4. **Discovery.** Nooks and crannies reward exploration; knowledge of the world is uncovered over time.
5. **Scale as a feature.** A very large world with several continents; travel takes time and matters.

## Tone Rules

- **Fantasy throughout.** Nothing resembles modern warfare, modern weapons or a modern military. Travel is by foot, mount, griffin, ship, airship and portal. Industry, where a world has it, is pre-industrial: mills, forges, kilns, quarries, markets. Content the code still carries from its origin (railways, motorways, refineries, streetlights) is decided out (decision log D-043): it is removed or recast in phase 2 and is not extended meanwhile.
- **Little or no gore.** Combat is stylized and fantastical. Figures are blocky and toy-like; nothing in the renderer shows blood or bodies that stay.
- **Invented, never copied.** No real places, emblems, brands or languages. Cultures, religions and names are generated; they may rhyme with Earth, never quote it.
- **Vocabulary is enforced.** `tests/scrub.test.ts` scans every text file, including Markdown, for the earlier project's vocabulary and the terms of modern weapons, and fails on a hit. The terms are stored base64-encoded so no file spells them out; decode them before writing prose with:
  ```
  node -e "const s=require('fs').readFileSync('tests/scrub.test.ts','utf8');for(const m of s.matchAll(/\['([A-Za-z0-9+/=]+)', '(i?)'\]/g))console.log(Buffer.from(m[1],'base64').toString())"
  ```
  In practice: say _quest_ or _work package_ for a task, never the m-word; say _theme park_ for a stage, never the t-word; say _blast_ for a charge that goes off. Words of a fantasy history (war, battle, siege, faction, alliance) are allowed.

## Documents

| Document               | Role                                                                                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `docs/design.md`       | The game: vision, pillars, systems, roadmap, open questions. Source of truth for what we are building. Niklas edits it; agents propose changes through proposals.              |
| `docs/world-design.md` | The physical layer as the code has it: pipeline, scale, tiles, planet parameters, rivers, networks, settlements, zones, wonders, weather. Do not reformat (`.prettierignore`). |
| `docs/visual-style.md` | How it looks: Part I the world view, Part II the map. Do not reformat.                                                                                                         |
| `docs/build-order.md`  | The phases of the roadmap and the work packages of the current phase, in sequence.                                                                                             |
| `docs/decision-log.md` | Every decision with date, rationale and status (holds, superseded, open).                                                                                                      |
| `TODO.md`              | The live list: current work packages, decisions needed, known gaps, what comes next.                                                                                           |
| `docs/proposals/`      | Out-of-band design ideas, one file each, with a status; the index is its `README.md`.                                                                                          |
| `docs/archive/`        | History: the extraction notes and superseded documents. Read-only; nothing there governs the code.                                                                             |

`world-design.md` and `visual-style.md` describe the code, not the target: a change to anything they state updates the document in the same commit, and a feature they describe that the design has retired stays in them until the code retires it.

## Stack

TypeScript on three.js r187 (`three/webgpu`, `three/tsl`), built with Vite, tested with Vitest; world-generation kernels are plain WGSL on a raw `GPUDevice`, tested in Node through Dawn (`webgpu`). A static site on GitHub Pages under `/wanderglobe/`. Workers for generation, alignment and settlement planning; IndexedDB for worlds. No server, no backend, no external assets beyond two open-license fonts from npm.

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
| Generation timings         | `npx vitest run --config vitest.tools.config.ts tools/timings.preview.ts` (env: `SEED`, `TECT`, `GRES`, `ALIGN=1`, `RUNS`) → the stage report and `tools/out/timings-<seed>-<gres>.md`; in the app, `?dev` and the debug panel's _Build timings_                                                                                           |
| World diversity            | `tools/diversity.preview.ts` (`SEEDS`, `GLOBAL=1`) → `tools/out/diversity.md`                                                                                                                                                                                                                                                              |
| Landscape spots            | `tools/spots.preview.ts`; `SPOTS=all` in the render preview frames them                                                                                                                                                                                                                                                                    |
| Terrain benchmark          | `npx vitest run --config vitest.tools.config.ts tools/terrainBench.preview.ts` (env: `PATHS`, `STEP`, `W`, `H`, `WEATHER`, `HOUR`, `WARMUP`, `TAG`) flies the paths of `tools/bench/paths/` → `tools/out/bench-<path>-<date>.json` and a table; `tools/bench.paths.preview.ts` lays the paths out again after a `GENERATOR_VERSION` bump   |
| Browser world cache        | `tools/browser.world.preview.ts` writes a world the way the app stores it (for browser tools without a GPU)                                                                                                                                                                                                                                |
| Browser smoke test         | `npm run build`, `npm run preview`, then `npm run smoke` (`tools/browser.smoke.mjs`; once per machine `npx playwright install chromium`; env: `SEED`, `GRES`, `WORLD`, `MODE=gpu\|lavapipe`, `WALK`, `TIMEOUT`, `APP`, `OUT`): opens the app, picks a spot, walks, and checks for errors                                                   |

## Repository Structure

```
docs/design.md         the game (source of truth); build-order.md, decision-log.md, proposals/, archive/ (see Documents)
docs/world-design.md   the physical layer as the code has it: pipeline, scale, parameters (do not reformat)
docs/visual-style.md   how it looks: terrain, sky, water, vegetation, settlements, props, effects, the map (do not reformat)
TODO.md                the live list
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
               worldStore.ts (IndexedDB: the world cache and the saves)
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
src/history/   the history simulation (phase 3): peoples, cultures, wars, ruins, the history record. Empty but for index.ts.
src/game/      the game (phases 4–9): the director, characters, combat, quests. Empty but for index.ts.
src/app/       the shell that becomes the game: main.ts, startScreen.ts, walker.ts (the walker and its figure), debugGui.ts,
               atmosphereSettings.ts, buildScreen.ts, timeControls.ts, weatherLine.ts, frameTimeOverlay.ts, mouseCapture.ts,
               touchControls.ts, audio/
src/sandbox/   the effects sandbox page; src/viewer/ the model viewer page
src/data/models/  model specs (JSON): tree-*, cover-*, prop-*, bridge-*, house, house-large, block, tower-block,
               factory-hall, stack, fuel-tank, figure-walker
src/workers/   worldgen.worker.ts (the coarse pass and the finish stage), alignment.worker.ts and its pool, city.worker.ts
tests/         Vitest (Node); tests/gpu/ runs kernels and scenes on a real GPU through Dawn and skips without one
tools/         offline previews, output in tools/out/ (gitignored); browser/ launches Chromium for screenshots
```

The layers stack `core` → `world` → `history` → `game`, with `render` beside them and `app` on top, wiring the game to the view: `history` and `game` read the world through `src/world/graph/` and the one height function (`src/world/edits/`) and never the other way round (Rule 6). `tests/layering.test.ts` checks each edge against a deliberate violation.

## Rules

Lint enforces the ones marked ⚙ (`eslint.config.js`).

1. **SI units everywhere.** Meters, seconds, radians, kilograms. Convert at the boundary with `src/core/units.ts` (`3 * KM`, `52 * DEG`). Never store non-SI values.
2. **World time** is a float64 count of seconds since the world's epoch (`WorldTime`); the calendar maps it onto days and seasons.
3. **World coordinates** are planet-centered Cartesian, float64, in meters. +Y through the north pole, +Z through latitude 0 / longitude 0, +X through 90° E. Use `src/core/coords.ts`. Cube faces are 0..5 = +X, −X, +Y, −Y, +Z, −Z with the equi-angular warp; the order is fixed because baked maps depend on it.
4. **Camera-relative rendering.** The three.js camera stays at the origin. Every object's GPU position is `worldPos − cameraEye`, subtracted in float64 before it is written into float32 (`placeCameraRelative`, `placePlanetCentered` in `src/render/common/cameraRelative.ts`). Never put planet-scale coordinates into an `Object3D`.
5. **Determinism.** ⚙ `Math.random()` is banned in `core`, `world`, `workers`, `history` and `game/director/`. All randomness comes from `rng(worldSeed, "stream-name")` in `src/core/rng.ts`; each stage has its own stream and `fork("sub")` for sub-streams. Never pass one stage's stream to another; adding a stage must not change any other stage's output. The same seed gives the same world on every machine. The history simulation and the director are stages under the same rule: the world is the same for the same seed. The rest of the game (combat rolls, loot) may use `Math.random`; a fight need not replay (D-083).
6. **Separation.** ⚙ `world` and `core` never import `render`, `app`, `sandbox` or `viewer`; `core` imports nothing else from `src/`; `world` may use `three/webgpu` and `three/tsl` for GPU compute but never `lil-gui`; ⚙ `world/settlements/` imports nothing of the renderer, the app, the workers or the weather; ⚙ `workers` and `render` never import the app pages; ⚙ `core` and `world` never import `history` or `game`; ⚙ `history` and `game` import of `world` only `world/graph/` and `world/edits/` (the height function); ⚙ `history` is headless (no `three/webgpu`, `three/tsl` or `lil-gui`) and never imports `render`, the app pages, `workers` or `game`; ⚙ `game` is headless too: no `render`, no app pages, no graphics packages; ⚙ `render` never imports `game`. The app reads the game's state and drives the view (D-083).
7. **WebGPU is required.** No WebGL path. `WebGPURenderer` silently falls back to WebGL 2, so keep the post-`init()` backend check.
8. **Static hosting.** A static site on GitHub Pages under `/wanderglobe/`, no server, no custom headers: no `SharedArrayBuffer`, no `Atomics.wait`, nothing that needs cross-origin isolation. Workers exchange data by `postMessage` with transferred `ArrayBuffer`s. Never use root-absolute asset URLs; load workers with `new Worker(new URL('./x.worker.ts', import.meta.url), { type: 'module' })` and prefix runtime paths with `import.meta.env.BASE_URL`.
9. **The world graph is the planning interface.** Anything that plans over the world (the director's zones and level bands, quests, travel, trade, the history simulation's migrations and wars) reads `src/world/graph/` (settlements, roads, bridges, ports, shipping routes, named features, the chosen wonders) and never heightmaps or tiles. If planning needs a new fact, add it to the graph builder and its types. Execution (where a character stands, line of sight) may query the terrain through the one height function.
10. **Unsteered physical generation.** The physical pipeline never steers toward a particular geography. There is no validity check and no rejection: every seed is a world. The one exception serves variety: a continent's character is drawn from what its tectonics allow, and the distinctness check may redraw the smaller of two look-alike continents, at most twice, from seeded sub-streams. The director (`docs/design.md`, Section 7) works above this layer and may nudge it locally (decision log D-045): small terraforming through the edit system, settlements through the graph, small rivers, scenery and decorations, as a deterministic stage from the seed, bounded in extent, never a regeneration of the physical world.
11. **Visual style.** All rendering, models and UI follow `docs/visual-style.md`: Part I for the world view, Part II for the map. The map never draws individual trees or buildings; the world view never goes above the horizon's needs for its tiles. Models are built in code from JSON specs (`src/data/models/`, class budgets in `src/render/common/models/spec.ts`). If something must deviate from the guide, update the guide in the same commit.
12. **One height function.** Every change to the terrain surface beyond the tile kernel's own synthesis (road corridors with their banks, pads) is an analytic edit, a pure function of direction and the unedited height, applied after the render detail (`src/world/edits/`). `TerrainEdits` holds them, `terrainEditsFor` assembles them, and `HeightService` (the global grid plus the edits) is the ground where tiles are not to be waited for. Everything that asks the terrain's height (mesh vertices, trees, buildings, the cameras, a walker, line of sight) goes through that one function. River channels stay last: no edit may raise the ground inside a protected channel, and a road crosses a river on a bridge, never on terrain.
13. **Landform, biome, surface.** Three separate layers make every landscape, each with one source. **Landform** comes from tectonics and rock: the province sets uplift and which landforms form; the lithology sets erodibility, talus, rock color and gates landforms (strata only in layered sedimentary rock in a dry climate, karst only in limestone). **Biome** comes from climate, stacked by altitude; climate may gate a landform, but the biome label never decides one, and a province never decides a biome directly. **Surface character** comes from soil, water and disturbance. Zones, props and wonders read the three layers and never change the province, rock or biome maps.
14. **Settlements are the world's.** The settlement generator (`src/world/settlements/`) keys its styles to cultural regions and knows nothing of the game's rules; the game layer reads its plain exports (districts, landmarks, places) and sets lighting levels and ruin states through the city layer. Cultural regions come from the world layer today and from the history simulation from phase 3 on (D-046); the generator's interface stays the same.
15. **Models and people.** No real places, emblems or brands. Figures are blocky and toy-like; nothing in the renderer shows gore.

## Level of Detail

Level of detail applies in space and time: the renderer refines terrain where the camera looks (tiles by screen-space error, trees within about a kilometer, buildings within 15 km, the canopy shell to 12 km, props within 6 km, settlements by detail level), and the game refines its units the same way around its camera. Tiles are a pure function of direction, synthesized on the GPU on demand from the global grid; nothing is stored but the global maps and the alignments.

## Development Process

`docs/design.md`, Section 16, names four living files. This is how they work together.

- **Build order** (`docs/build-order.md`). The roadmap's ten phases in sequence; the current phase is broken into **work packages** numbered `WP-<phase>.<n>`, each with a scope, the files it touches and a _done when_. One package is in flight at a time, and phases are not started out of order. A package too large to review in one sitting is split before it starts.
- **Decision log** (`docs/decision-log.md`). Every choice that cannot be derived from the code gets an entry: `D-nnn`, date, status (`holds`, `superseded`, `open`), the decision and its rationale. A superseded entry keeps its text and gains a one-line reason and the id that replaced it. An open entry states the question, what the code does today and, where there is one, a recommendation. Nothing is deleted.
- **To-do** (`TODO.md`). The live list: the current phase's packages with status, the decisions waiting on Niklas, known gaps, and a one-line preview of the next phase. Keep it short; detail lives in the build order and the log.
- **Proposals** (`docs/proposals/`). An out-of-band idea becomes a file `P-nnn-slug.md` with the template in the folder's `README.md`: status, date, origin, question, what the code has today, options, recommendation, decision. Status moves `open → prioritized → in build order → done`, or to `parked`; parked proposals that will not return move to `docs/archive/proposals/`. The design document changes only through a proposal Niklas accepts.

When the code and a document disagree, fix one in the same commit as the other. Convert relative dates to absolute ones in every document.

## Review and Sign-off

Niklas checks in a few times a day, reviews, gives feedback and signs off each package before the next begins.

- **Hand over a package** with: the result of `npm run check` (name any known failure and why it is known), the documents updated in the same change, headless renders for anything visual (`tools/render.preview.ts`, `tools/models.preview.ts`, `tools/effects.preview.ts`) with a sentence on what to look at in each, and a summary of what changed, what was not verified and which decisions are needed. Say plainly what was left out.
- **Wait for sign-off** before starting the next package. While waiting, work only on what the open package needs or on documentation.
- **Branches and commits** (decision log D-051). `main` holds signed-off work only, and every push to it deploys the site (`.github/workflows/deploy.yml`). Each package gets a short-lived branch off `main` named after it, `wp-<phase>.<n>-<slug>` (`wp-1.3-structure`); commit in small steps with descriptive messages and push the branch to back it up. CI type-checks, tests and builds every pushed branch and deploys only `main`; hand a package over only when its branch is green. At sign-off, merge the branch into `main` locally, push `main`, and delete the branch locally and on GitHub. No pull requests unless Niklas asks for one. Never commit to or merge into `main` without sign-off.
- **Parallel sessions.** The tree lives in one Dropbox folder. A second session working at the same time takes its own `git worktree` for its branch instead of switching branches under the first.
- **Decisions are Niklas's.** When a package needs a choice that is not in the design document or the log, record it as an open entry with a recommendation and continue with the parts that do not depend on it. Do not make the choice silently.

## Working Rules

- Run `npm run check` before declaring a task complete; `npm run build` before a release.
- A visual change is judged from the headless renders (`tools/render.preview.ts`, `tools/models.preview.ts`, `tools/effects.preview.ts`) read as PNGs, and from the browser (`npm run dev`); say what the user should see and how to check it.
- Determinism tests compare a run against itself; threshold tests use fixed seeds. A change to a pipeline stage that alters output bumps `GENERATOR_VERSION` in `src/world/worldStore.ts` so cached worlds regenerate.
- No known test failures (WP-1.9, 2026-11-28): `tests/gpu/mapSoak.test.ts` sets a cache budget it fills, and `tests/gpu/effectsScene.test.ts` has 120 s for a loaded machine. CI has no GPU and skips the GPU tests.
- Prefer small, reviewable commits with descriptive messages. U.S. English in documents and comments.

## Tooling Notes

- **Three.js is pinned to r187 (`~0.187.0`).** Its WebGPU, TSL and compute APIs change between releases: check the current docs and `node_modules/three/examples/webgpu_*.html` rather than memory. Import from `three/webgpu` and `three/tsl`, addons from `three/addons/...`. Init with `new WebGPURenderer()`, `await renderer.init()`, then `setAnimationLoop`. Run compute with `Fn(() => …)().compute(count)` and `renderer.compute()`; read back with `renderer.getArrayBufferAsync(storageNode.value)`.
- **World-generation GPU code is plain WGSL on a raw `GPUDevice`** (`src/world/gpu/`). Vitest runs it on this machine's GPU through Dawn's Node bindings (the `webgpu` dev dependency); GPU tests skip without an adapter (`tests/gpu/device.ts`). With webgpu 0.6.2 on Windows, `queue.onSubmittedWorkDone()` and error scopes after a buffer map crash Node: use `GpuContext.finish()` and `GpuContext.errors`. Kernel checks are self-tests in `world/gpu/selfTests.ts`, so they also run in the browser (debug panel → Self-tests).
- **Headless renders** (`tools/render.preview.ts`) draw the real scenes with three's `WebGPURenderer` on Dawn into PNGs. The first run per world generates it (about 25 s); later runs load it from a disk cache in the OS temp directory.
- **Vitest traps.** `npx vitest run --disable-console-intercept <file>` takes the file as the flag's value and runs the whole suite: put the file first. On Windows, run Vitest from a directory whose drive letter is upper case (`C:\…`, as PowerShell gives it); from a Git Bash `cd /c/…` Node's cwd is `c:\…`, the test files import a second copy of Vitest and every file fails at `describe`. Vitest sets `process.env.MODE` to `test`. Transformed modules are cached in the Vite cache by the config file's content.
- **No GPU (cloud sessions).** `apt-get install -y mesa-vulkan-drivers` gives Dawn the lavapipe software driver, so the GPU tests and the headless renders run on the CPU, slowly. Chromium's own software WebGPU cannot run the app; `tools/browser/launch.mjs` can start Chromium over lavapipe on Linux.
- **TypeScript is pinned to 6.0**: typescript-eslint 8.x supports `<6.1`.
- **Windows and Dropbox.** Vite's cache lives in the OS temp directory (`cacheDir` in `vite.config.ts`), because a repository inside Dropbox fails with `EBUSY` on the in-tree cache. Keep `node_modules/` and `dist/` out of Dropbox's sync with `Set-Content -Path node_modules -Stream com.dropbox.ignored -Value 1` (PowerShell) after recreating them. Give PowerShell users environment variables on their own line: `$env:SEED = "4"`. Playwright is a dev dependency, pinned to 1.63 (the version whose Chromium cloud sessions have in `/opt/pw-browsers`); on a new machine run `npx playwright install chromium` once.
- **Several sessions may work in this tree at once** (it is one Dropbox folder). Check `git status` and the current branch before and after a change, do not edit a file another session has uncommitted changes in, and give a parallel session its own `git worktree`.
