# P-047: The engine–game split

Status: in build order (WP-2.114)
Date: 2026-12-17
Origin: Niklas, 2026-12-17
Phase: before phase 3 (WP-2.114 and its follow-ups)

The file name breaks the folder's `P-nnn-slug.md` rule because Niklas named the path; the id is P-047 and the index lists it.

## Question

The repository holds two things that grow at different speeds and answer to different tests. One is a world engine: a deterministic planet from a seed, its terrain, rock, water, roads and settlements, its weather and light, a renderer from standing height to orbit, and the tools that check and tune all of it. The other is a game: a historian, a director, factions, adventurers, combat, quests and an interface. Phase 3 starts the second in earnest. Should the repository split them now, and how?

The proposal splits one repository into two workspaces:

- **`packages/wanderglobe`**, the world engine: everything any game set on this world would need.
- **`apps/nornir`**, the game, **Nornir**: everything with rules or story.

The test for a borderline case: _would a different game set on this same world need it?_ If yes, it belongs in Wanderglobe. A stealth game, a city builder or a walking simulator on the same planet would all ask how high the ground is at a point, whether a body can stand there, how far it fell, and how to draw a figure inside the world's fog. None of them would share Nornir's run speed, its fall damage or its quest log. Wanderglobe answers world questions; Nornir decides what the answers mean.

## What the code has today

One package (`package.json`, `"name": "wanderglobe"`), one Vite site with three pages (`index.html`, `viewer.html`, `effects.html`), one `tsconfig.json`, one ESLint config and one Vitest suite.

| Directory                     | Files | Lines of TS and WGSL | Side by the test             |
| ----------------------------- | ----: | -------------------: | ---------------------------- |
| `src/core/`                   |    15 |                2,004 | Wanderglobe                  |
| `src/world/`                  |   162 |               54,757 | Wanderglobe                  |
| `src/render/`                 |   159 |               68,549 | Wanderglobe                  |
| `src/workers/`                |    14 |                2,672 | Wanderglobe                  |
| `src/sandbox/`, `src/viewer/` |     3 |                  966 | Wanderglobe (dev pages)      |
| `src/data/`                   |    94 |               (JSON) | Wanderglobe but one figure   |
| `src/app/`                    |    32 |                9,657 | mixed: see the map below     |
| `src/game/`                   |     2 |                  365 | mixed: the ground controller |
| `src/history/`                |     1 |                   14 | Nornir                       |
| `tests/`                      |   164 |                      | mostly Wanderglobe           |
| `tools/`                      |   133 |                      | Wanderglobe                  |

About 95% of the code is engine. The game is an empty `src/history/index.ts`, a `src/game/index.ts` and one ground controller.

The layering already anticipates the split. `eslint.config.js` and `tests/layering.test.ts` keep `core` and `world` from importing `history`, `game`, `render` or the app; they let `history` and `game` read the world only through `src/world/graph/` and the one height function in `src/world/edits/` (Rules 6, 9, 12); and they keep `game` and `history` headless. The data contract with phase 3 (P-046, D-601, WP-2.110d) pins the graph's and the coarse fields' types and digests in `tests/contract.test.ts`.

Five couplings cross the future line, and each needs a decision:

1. **The ground controller** (`src/game/character/controller.ts`) is mostly world physics: a kinematic capsule that steps, refuses slopes, finds the floor and ceiling of the layered ground, falls and lands. Its rules are a table of tuning values (`CHARACTER_TUNING`: walk 1.6 m/s, run 5.5 m/s, jump 1.5 m). Engine tools and tests use it: `tools/render.preview.ts` (`VIEWS=bore`, `walkin`), `tools/tunnelWalk.preview.ts`, `tools/spawnGround.preview.ts`, `tests/ground.test.ts`, `tests/gpu/spawnGround.test.ts`, `tests/helpers/tunnelWalk.ts`.
2. **The walker** (`src/app/walker.ts`, `src/data/models/figure-walker.json`) draws the blocky figure inside the world's light; the same engine tools import it.
3. **The app shell** (`src/app/main.ts`, 2,612 lines) is both the game's shell and the engine's explorer: it hosts the browser benchmark (`?bench=all`), the places list (`?goto=tunnel:n`), the free camera and the debug panel, which `npm run bench`, `npm run smoke` and `tools/browser.city.mjs` drive.
4. **The world store** (`src/world/worldStore.ts`) holds the world cache and the saves in one IndexedDB database (`wanderglobe-worlds`). Saving is the game's; the cache is the engine's.
5. **The workers** may import `history` today (`tests/layering.test.ts`: "the workers run the stages"). With the history in Nornir, Wanderglobe's workers cannot run it.

CI (`.github/workflows/deploy.yml`) type-checks, tests and builds, but does not lint: the layering rules hold only when someone runs `npm run check`.

## Options

**A. Status quo, with stricter lint.** Keep one package; add folders `src/history/`, `src/game/` as they grow. Cheapest. The boundary stays a convention inside one `src/`, the docs stay mixed, and a later extraction gets harder with every package that crosses it.

**B. Two repositories now.** Wanderglobe published as an npm package, Nornir consuming a version. The cleanest boundary, but the API has not settled: phase 3 will change the contract weekly, and every change becomes a release and a version bump across two repositories.

**C. One repository, two workspaces** (recommended). The boundary becomes a package boundary that tools enforce (exports map, lint, CI), while a change that crosses it stays one commit, one branch and one review. B stays open for later (Section 6).

On the package manager:

- **npm workspaces** (recommended). The project already uses npm, `package-lock.json` and `cache: npm` in CI; the commands in `CLAUDE.md` keep their names; no new tool on Niklas's Windows machine. Workspaces are hoisted into one root `node_modules`, which suits the Dropbox setup (one folder to mark ignored).
- **pnpm.** Stricter: a package sees only its declared dependencies, which catches phantom imports. But pnpm's store relies on hard links and junctions, which a Dropbox folder on Windows handles poorly, and the strictness it buys is the dependency rule, which the lint rule below enforces anyway.

## Recommendation

Option C with npm workspaces, carried out as **WP-2.114** at the top of the build order once Niklas accepts this proposal. Decisions D-676 to D-689 record each part; they are open until sign-off.

### 1. The layout

```
package.json               workspaces root: ["packages/*", "apps/*"]; scripts keep today's names
eslint.config.js           one config for both, with the boundary rules
tsconfig.base.json         shared compiler options; each workspace extends it
TODO.md, CLAUDE.md, README.md
docs/
  build-order.md           one build order for both
  decision-log.md          one decision log for both
  proposals/README.md      one index and one id sequence for both sides' proposals
  archive/                 unchanged
packages/wanderglobe/
  package.json             "name": "wanderglobe", private, an "exports" map onto TypeScript source
  README.md                the public API (Section 2)
  src/core/ world/ render/ workers/ audio/ data/
  src/contract/            the frozen data contract (Section 4)
  src/dev/                 the explorer's parts: bench/, free camera, places, overlays, sandbox, viewer
  src/reference/           the reference body and mannequin (D-683)
  tests/  tools/
  docs/  world-design.md  visual-style.md  proposals/  art-references/  art-loop/
apps/nornir/
  package.json             "name": "nornir", depends on "wanderglobe": "*"
  index.html  viewer.html  effects.html  vite.config.ts      the deployed site
  src/app/  src/game/  src/history/
  tests/
  docs/  design.md  proposals/
```

Wanderglobe ships TypeScript source; there is no build step between the packages. Vite, Vitest and `tsc` with `moduleResolution: "bundler"` resolve `wanderglobe/...` through the workspace link and the exports map.

### The map of `src/app/`, `src/game/` and `src/data/`

| Today                                                                                                                                                                           | Goes to                                       | Why                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------ |
| `app/main.ts`, `startScreen.ts`, `buildScreen.ts`, `hud.ts`, `weatherLine.ts`, `timeControls.ts`, `touchControls.ts`, `pageClose.ts`, `buildStamp.ts`, `debugGui.ts`, `app.css` | `apps/nornir/src/app/`                        | interface and shell                                                                  |
| `app/input/`                                                                                                                                                                    | `apps/nornir/src/app/input/`                  | actions and bindings are a game's; another game binds differently                    |
| `app/bench/`                                                                                                                                                                    | `packages/wanderglobe/src/dev/bench/`         | the terrain benchmark; `tools/terrainBench.preview.ts` shares its paths and counters |
| `app/freeCamera.ts`, `places.ts`, `placesPanel.ts`, `reviewPlaces.ts`, `editsDebugView.ts`, `frameTimeOverlay.ts`, `atmosphereSettings.ts`                                      | `packages/wanderglobe/src/dev/`               | the explorer's tools; engine tools and tests import them                             |
| `app/audio/`                                                                                                                                                                    | `packages/wanderglobe/src/audio/`             | the weather's sound; any game in this world hears the same rain                      |
| `app/walker.ts`, `game/character/controller.ts`, `data/models/figure-walker.json`                                                                                               | `packages/wanderglobe/src/reference/` (D-683) | engine tools need a body; see below                                                  |
| `game/index.ts`, `history/index.ts`                                                                                                                                             | `apps/nornir/src/`                            | the game                                                                             |
| `data/reviewPlaces.json`                                                                                                                                                        | `packages/wanderglobe/src/dev/`               | the explorer's review spots                                                          |
| `data/models/` (all else)                                                                                                                                                       | `packages/wanderglobe/src/data/models/`       | trees, cover, props, bridges, tunnels, the settlement and wall kits                  |

Everything under `src/core/`, `src/world/`, `src/render/`, `src/workers/`, `tests/` and `tools/` moves to Wanderglobe, except the tests of Nornir's modules: `hud`, `input`, `touchControls`, `weatherLine`, `pageClose`, `buildStamp` and the start screen's, which move to `apps/nornir/tests/`.

**The ground controller and the walker (D-683).** The request puts "character controller rules" in Nornir and "how far a body fell" in Wanderglobe; the controller is both in one class. For WP-2.114, which changes no behavior, I recommend moving the controller, the walker and its figure into Wanderglobe as a **reference body and mannequin**, the way engines ship a default character for their own tests. Engine tools keep walking tunnels and spawning on the ground without importing the game, and Nornir's shell uses the reference walker exactly as today. A follow-up package (WP-2.115) cuts the controller in two: Wanderglobe's `KinematicBody` (the sweep against the layered ground, step, slope probe, floor and ceiling, the fall and its height) and Nornir's `CharacterController` (speeds, acceleration, jump, air control, what a fall costs), with `CHARACTER_TUNING` moving to Nornir and the reference body keeping a copy of today's values for the engine's tools. The alternative, cutting the class inside WP-2.114, mixes a refactor into a package whose test is "nothing changed".

**The site.** Nornir owns the deployed site: `apps/nornir/` builds `index.html`, `viewer.html` and `effects.html` into one `dist/` at `/wanderglobe/`, as today. The viewer and the sandbox are Wanderglobe's dev pages (`src/dev/viewer/`, `src/dev/sandbox/`); their HTML stays in the site and imports them through `wanderglobe/dev`. The URLs, the IndexedDB name `wanderglobe-worlds` and the GitHub Pages path stay, so no cache or save is lost and no link breaks. A later package can give Wanderglobe its own explorer page, so the engine's browser benchmark stops running through the game (open question 4).

**The workers.** All of today's workers are the engine's and move with it. The history simulation, when it arrives, runs in a worker of Nornir's own (`apps/nornir/src/workers/history.worker.ts`), reading the graph through the contract; the rule that let `src/workers/` import `history` goes.

### 2. The public API of Wanderglobe

The exports map is the API: anything it does not list, Nornir cannot import. `packages/wanderglobe/README.md` documents each entry, with what exists today and what is still to build. Five entry points, plus two for tools and a transitional one:

| Entry point              | Holds                                                                                                          | Status                                     |
| ------------------------ | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `wanderglobe/contract`   | the frozen data contract: `WorldGraph`, `WorldGraphInput`, `HeightService`, `LayeredGround`, `lineOfSight`     | exists; re-exported in WP-2.114            |
| `wanderglobe/core`       | units, `Vec3d`, coordinates, `rng`, calendar, `WorldTime`                                                      | exists                                     |
| `wanderglobe/world`      | building and loading a world: `buildWorld`, the worldgen client, `WorldStore` (the cache), `GENERATOR_VERSION` | exists                                     |
| `wanderglobe/edits`      | the edit API: `EditStack`, `TerrainEdits`, the operators, the deformation brushes, cutters, seams              | exists; the historian's writer is to build |
| `wanderglobe/render`     | the world view and the map, and the hooks for game entities                                                    | exists in part                             |
| `wanderglobe/dev`        | the explorer's tools: bench, free camera, places, overlays, the dev pages                                      | moved in WP-2.114                          |
| `wanderglobe/reference`  | the reference body and mannequin                                                                               | moved in WP-2.114                          |
| `wanderglobe/internal/*` | every other module, by path, so `main.ts` keeps working unchanged                                              | transitional; shrinks to zero (below)      |

**World queries** (`contract` and `world`). Today: the height at a direction (`HeightService`), the layered floor and ceiling (`LayeredGround`), line of sight, and the graph's facts (settlements, roads, tracks, paths, bridges, crossings, features, wonders). To build, as one `WorldQuery` façade over the one height function: slope and normal; surface type (biome, cover, rock, road class); water depth (rivers, lakes, sea); walkability for a body of given height and radius; raycasts against the ground, trees, rocks and structures. The façade adds no new source of truth: every answer comes from the height function and the layers the renderer already draws (Rule 12).

**Collision.** Today: the controller's sweep against the layered ground; nothing against bridges, paving or walls (`TODO.md`, _Known Gaps_: "No collision with structures"). To build: `KinematicBody`, which moves a capsule by a displacement and returns the contacts, whether it stands, and the height of a fall when it lands (WP-2.115). Collision against trees, rocks and structures follows as a package of its own.

**The edit API** (`edits`). The historian writes ruins, roads and monuments through it. Today the edits come from the roads' alignments, the wonders and the tunnels: operators in six layers (deformation, landform, formations, grading, holds, protection), strict footprints, and the five deformation brushes (P-042, P-043, Rule 12). To build in phase 3: a writer the historian calls, with `addRoad(polyline, class)`, `addRuin(footprint, state)` and `addMonument(site, spec)`, which compiles each into operators of the edit stack, entries in the graph and props, as a deterministic stage keyed to the seed (Rule 5). The protection layer still wins: no historical edit raises the ground in a river's channel.

**Rendering hooks** (`render`). Today a game entity is drawn as the walker is: `placeCameraRelative` and `placePlanetCentered` (Rule 4), `libraryModel` and `modelGeometry` from the model specs, `litModelMaterial` and `indoorModelMaterial` for the world's sun, sky and tunnels, `castShadows`, and the chase camera's `ChaseRig`. To build: an `EntityLayer` that takes a game's meshes, rigid or skinned and animated, and draws them inside Wanderglobe's lighting, fog, atmosphere, shadows and level of detail. Wanderglobe provides the plumbing (a skinned material path, the bone upload, culling by distance); Nornir provides the models, the animation state machine and the clips.

**Events.** Today a game polls: `WorldTime` and the calendar, `PlanetLighting` for the sun, the weather feed's state, and one callback, `lightning.onThunder`. To build: `WorldEvents`, a small emitter for the day's phases (dawn, day, dusk, night), weather changes by kind and strength, thunder, and tiles becoming ready around a point.

**What Wanderglobe takes from a game.** Three inputs, all through plain data: the cultural regions that key settlement styles (Rule 14; from the world layer today, from Nornir's history in phase 3); lighting levels and ruin states through the city layer; and the historian's edits.

**The transitional surface.** Nornir's `main.ts` imports 77 engine modules by deep path (114 across the files that move to Nornir). WP-2.114 keeps them working through `wanderglobe/internal/*` and records their count; a test fails if the count rises. Follow-up packages move the shell onto the public entry points until the count reaches zero, and the internal entry then goes.

### 3. The dependency rule

Nornir imports Wanderglobe; Wanderglobe never imports Nornir. Enforced three ways:

- **ESLint.** In `packages/wanderglobe/**`, `no-restricted-imports` forbids `nornir`, `nornir/**` and any relative path into `apps/`. Hoisted workspaces put a `node_modules/nornir` link at the root, so Node resolution alone would not stop it; the lint rule does. In Nornir, the existing rules carry over to the package: `apps/nornir/src/history/**` and `apps/nornir/src/game/**` stay headless and may import of Wanderglobe only `wanderglobe/contract`, `wanderglobe/edits` and `wanderglobe/core`; `Math.random` stays banned in Nornir's history and director (Rule 5).
- **The layering test.** `tests/layering.test.ts` gains cases at the new paths: a Wanderglobe module importing `nornir` fails; Nornir's history importing `wanderglobe/internal/world/gpu/erosion` fails; Nornir's history importing `wanderglobe/contract` passes.
- **CI.** `deploy.yml` gains `npm run lint` before the tests, so the rule holds on every pushed branch, not only where someone ran `npm run check`. WP-2.114 makes the lint pass first if it does not.

A separate dependency checker (dependency-cruiser and the like) would add a tool for what ESLint already does here.

### 4. The data contract at the package boundary

The contract of WP-2.110d (D-601) becomes the package's `wanderglobe/contract` entry, and its test moves with it as `packages/wanderglobe/tests/contract.test.ts`, importing only from `wanderglobe/contract`, so the fixtures pin the boundary itself and not a deep path. Three things are frozen:

- **The types**, through the existing fixtures that read every field of `WorldGraphInput` and `WorldGraph` and exercise the height function's exports.
- **The surface**: a new snapshot of the entry's export names, so an addition shows in review as surely as a removal.
- **The values**: the digests of the coarse fields, the graph and 10,000 sampled heights for seeds 1983, 4 and 7, at `GENERATOR_VERSION` 32.

A change to any of the three needs Niklas's approval, named in the commit (D-601 as it stands). When the historian's writer arrives, its record types join the contract on the same terms: what Nornir writes into the world is as frozen as what it reads.

### 5. Documentation

| Document                                                 | Goes to                                          |
| -------------------------------------------------------- | ------------------------------------------------ |
| `docs/build-order.md`, `docs/decision-log.md`, `TODO.md` | the root, one each for both sides                |
| `docs/proposals/README.md` (the index)                   | the root; one id sequence, links into both sides |
| `docs/archive/`                                          | the root, unchanged                              |
| `docs/design.md`                                         | `apps/nornir/docs/design.md`                     |
| `docs/world-design.md`, `docs/visual-style.md`           | `packages/wanderglobe/docs/`                     |
| `docs/art-references/`, `docs/art-loop/`                 | `packages/wanderglobe/docs/`                     |
| `CLAUDE.md`, `README.md`                                 | the root; rewritten for two workspaces           |

Proposals go with the side whose code they change; a proposal that spans both stays with the side that owns most of its packages and is cross-referenced in the index.

- **Wanderglobe:** P-001, P-016, P-017, P-018, P-022, P-025, P-026, P-028, P-029, P-032 to P-046, and this proposal, P-047.
- **Nornir:** P-002 to P-015, P-019 to P-021, P-027, P-030, P-031.

P-016 (dioramas), P-025 (dungeons), P-026 (megastructures) and P-039 (micro-terrain) have packages on both sides; they stay with Wanderglobe because their open packages are physical, and the index marks them "both".

The documents are renamed for the game where they speak of it: `docs/design.md` describes Nornir, set on a Wanderglobe world; `CLAUDE.md`'s _What Wanderglobe Is_ becomes _What Nornir and Wanderglobe Are_, with Rule 16 for the dependency rule and the Commands table at the new paths. Entries already in the decision log keep their paths as written: they are history. A note at the log's top says that paths in entries before 2026-12-17 refer to the layout before the split and points to this proposal's map. `docs/world-design.md` and `docs/visual-style.md` are moved, not reformatted (`.prettierignore` follows them).

### 5a. The migration plan (WP-2.114)

**Rules.** Files move with `git mv`; each move is a commit of its own with no content change, so Git records every file as a rename at 100% similarity and `git log --follow` and `git blame` reach across the split. Content changes (import paths, configs) come in separate commits after the moves. No behavior changes: `GENERATOR_VERSION` stays 32, the contract's digests stay, and nothing in the world, its look or the app's behavior moves.

**Steps.** Each a commit or a few:

1. **Baseline**, on `main` at the commit the package starts from, on the machine that will run the after: `npm run check` (pass counts per file), the contract's digests, `npm run maps` for seed 1983, `tools/render.preview.ts` with `VIEWS=checks` and the bench paths' stills, `tools/terrainBench.preview.ts` with `CHECKS=1` on every path (coplanarity, crack and pop counts), `npm run build`'s list of output files, and `npm run smoke`. The renders and maps are taken twice, so their own run-to-run spread is known.
2. **Workspace scaffolding**: the root `package.json` with workspaces, the two packages' manifests, `tsconfig.base.json`; `npm install` regenerates the lock file. No file moves.
3. **The engine's moves**: `git mv` of `src/core`, `world`, `render`, `workers`, `data`, `sandbox`, `viewer`, the engine's parts of `src/app` and `src/game` (Section 1's map), `tests/` and `tools/` into `packages/wanderglobe/`.
4. **The game's moves**: the rest of `src/app`, `src/game`, `src/history`, `index.html`, `viewer.html`, `effects.html` and Nornir's tests into `apps/nornir/`.
5. **The documents' moves** (Section 5).
6. **Imports**: a codemod, committed with its script, rewrites relative paths that now cross the boundary to `wanderglobe/...` specifiers; paths within a package stay relative.
7. **Configs**: Vite and Vitest per workspace (the root `npm test` runs both through Vitest's projects), the tools' Vitest config in Wanderglobe, ESLint at the new paths with the boundary rules, `.prettierignore`, `.gitignore` (`tools/out/` per package), `deploy.yml` (the lint step; the site from `apps/nornir/dist`; the determinism job's test paths), the browser tools' paths to the built site.
8. **Documents**: `CLAUDE.md`, `README.md`, both packages' READMEs, the art loop's paths (below), the build order and `TODO.md`.
9. **The after**: step 1 again, compared. Root scripts keep their names (`npm run dev`, `test`, `check`, `build`, `maps`, `weather`, `smoke`, `bench`), so the comparison runs the same commands.

**Identical results.** Every test passes or skips as before, with the same counts per file; the contract's digests are unchanged; every map and render is byte-identical to the baseline, or, where the baseline's own two runs differ, within that spread and named in the hand-over; the terrain checks' counts are equal on every path. Frame times are not results and are not compared; the benchmark's image checks are.

**The art loop's allowed paths.** P-046, Section 5 lists what tuning and content tasks may change and what the loop never changes; WP-2.114 rewrites the lists at the new paths in the same commit as the move. Tuning paths gain the prefix `packages/wanderglobe/` (`src/render/world/post/` becomes `packages/wanderglobe/src/render/world/post/`, and so on); `docs/art-loop/` becomes `packages/wanderglobe/docs/art-loop/` and its `gates.json` stays locked; `tools/bench/` and `tools/artloop/metrics/` stay locked at their new paths. The never list gains all of `apps/nornir/` in place of `src/history/`, `src/game/` and `src/app/`, and gains `packages/wanderglobe/src/workers/`, `src/dev/`, `src/reference/` and `src/contract/`; the root documents and both packages' manifests stay locked. The runner (WP-2.110e) does not exist yet, so the lists live only in P-046's text and in the task files of branches in flight (open question 2).

### 6. Later: Wanderglobe as its own package and repository

Not now. Once the API settles, Wanderglobe can leave for its own repository and npm package, with history: `git filter-repo --subdirectory-filter packages/wanderglobe` (or `git subtree split`) keeps every file's log. It would then ship built JavaScript with type declarations, take semantic versions, and Nornir would depend on a version instead of the workspace. The signs that it is time: the internal surface is at zero; the contract has gone some weeks without a change; the README covers every entry point; and a second consumer (a tool, a demo, another game) exists or is planned. Until then, the cost of two release cycles outweighs the gain.

## Open questions

1. **Where the art pipeline and the biome-shot tools belong.** `tools/biomeShots.*`, `geminiPrompts.mjs`, `concept.import.mjs`, `tools/artloop/` and `docs/art-references/` tune the engine's renderer, so the test puts them in Wanderglobe, and this proposal does. But the concept paint-overs encode an art direction, the painted saga (P-037), that a different game might not share. Options: (a) everything in Wanderglobe (recommended now); (b) the tools in Wanderglobe, the concept paint-overs and gates as Nornir's art direction, which the tools read from a path given to them; (c) a third workspace, `packages/artloop`, tools only, depending on Wanderglobe. (b) becomes worth it the day a second look exists. (D-686)
2. **How the in-progress art loop branches are migrated.** The loop's branches live on Niklas's laptop and are never pushed (P-046), so this session cannot see them; T-001's parked candidate (D-650) and the reserved `wp-2.110e-runner` are the ones the log names. Options: (a) before WP-2.114 starts, each live branch is merged, parked or dropped, and none crosses the split (recommended for anything close to done); (b) a branch that must survive merges `main` after the split with `git -c merge.renameLimit=10000 -c merge.directoryRenames=true merge main`: Git carries its edits into the moved files and puts its new files under the moved directories, because every move was a pure rename; its task file's `paths` are then rewritten by the same prefix map, with a small script committed in WP-2.114; (c) rebase, which works the same way but rewrites the branch's commits and loses the loop's journal references to them. (D-687)
3. **The ground controller and the walker** in WP-2.114: as the reference body in Wanderglobe, cut later (recommended), or cut now. (D-683)
4. **The engine's explorer page.** Nornir owns the site in WP-2.114, and the engine's browser benchmark and smoke test run through Nornir's shell. Should a follow-up give Wanderglobe its own page (`packages/wanderglobe/explorer.html`: a seed, the map, the free camera, the bench), so the engine runs without the game? Recommended, after WP-2.115. (D-684)
5. **Saves.** `worldStore.ts` holds the cache and the saves in one database. WP-2.114 moves it whole into Wanderglobe; a follow-up (WP-2.116) moves `SaveStore` and `SaveRecord` into Nornir, with Wanderglobe's database opening a store a game names. The database keeps its name, so no save is lost. (D-685)
6. **`docs/design.md`.** Move it whole to Nornir (recommended: `world-design.md` already describes the engine as built), or split its world sections (3, 4, 14) into Wanderglobe's documents? (D-681)
7. **One `CLAUDE.md` or three.** Claude Code reads a `CLAUDE.md` in each directory it works in. One root file (recommended for now) keeps the process in one place; a file per workspace would carry each side's rules and commands. (D-681)
8. **The gameplay slice.** Answered 2026-12-17: it is P-048 (`docs/proposals/gameplay-slice.md`, reserved by another session), the playable challenge in `apps/nornir` that closes phase 2, and it runs after WP-2.114. It belongs in Nornir, with one caveat: what it needs of the world (the body API of WP-2.115, collision with structures, a layer for animated figures, world events) is built as Wanderglobe packages, by the test above, and Nornir only uses it.
9. **Names that stay.** The repository, the npm workspace root, the Pages path `/wanderglobe/`, the IndexedDB database `wanderglobe-worlds` and the window title keep the engine's name; only the documents and the app's visible title name Nornir. Renaming the database would drop every cached world and save. Should the site move to a `nornir` path once Nornir has a playable slice? (D-689)
10. **The package's id.** WP-2.114 takes a phase-2 id because phase 2 is current, though it is neither a phase-2 feature nor a phase-3 one. A phase-free id would break the `WP-<phase>.<n>` rule; I recommend keeping the phase-2 id.

## Decision

Accepted 2026-12-17 (Niklas: "Your suggestions are good"; "Fine to have walker and ground controller as debug in engine"). D-676 to D-689 hold as recommended. In answer to Niklas's questions the same day:

- **When.** Not yet. The proposal lands on `main` alone; WP-2.114 waits at the top of the build order.
- **Alone.** WP-2.114 renames almost every path in the tree, so it runs with no other session working: the art loop (merging to `main` soon), `claude/vigilant-bohr-26kl2c`, `wp-2.6-map` and any other branch in flight land or are parked first, and the slice's session (P-048) starts its code after the split.
- **The repository.** It stays: `nickelm/wanderglobe` holds both workspaces with its whole history, and the split is into packages, not repositories (D-688). If the repositories ever part, this one stays the engine's, with its name and history, and Nornir leaves for a new repository by `git filter-repo`, which keeps every Nornir file's log.
- **The walker and the ground controller** stay in the engine as its reference body for debugging and tools (D-683).
- **The slice** is Nornir's (open question 8).
