# P-050: Two tracks, a proving ground, and switchable layers and world kits

Status: in build order (WP-2.143, WP-2.144; WP-2.138 widened)
Date: 2026-12-21
Origin: Niklas, 2026-12-21: "Can we split this into sessions that work on the game and that work on the world? Maybe the game slice can even run without the full world for testing? I will also spin up a [game of flight] that uses wanderglobe as the engine later. We should make sure that all the ground detail stuff that we build can be enabled and disabled, and that the various world kits are configurable." Accepted the same day ("Please write the proposal … And then start the game track. Ideally the proving ground even runs on this phone. I approve"); the decisions are D-812 to D-816.
Phase: 2, closing; before the gameplay slice's movement packages (P-048)

The proposal spans both workspaces; most of its packages change the engine, so it lives in the engine's folder and the index marks it _both_ (D-681).

## Question

Three requests, one theme: the engine and the game should be able to move, and be tested, apart.

1. **Two tracks.** Can work on the world (Wanderglobe) and work on the game (Nornir) run at the same time, each in its own session or agent, without stepping on each other?
2. **The game without the world.** Can the slice's rules (movement, combat, wolves, the director) run and be tuned on something smaller than a generated globe, in tests and in a browser, ideally on a phone?
3. **A second game on the engine.** Niklas will build a game of flight on Wanderglobe. Can every piece of ground detail be switched off, and can the world's kits (settlements, walls, bridges, trees, terraces, field boundaries, footpaths, roads) be configured, so that a different game gets the world it needs?

## What the code has today

**The boundary.** Since WP-2.114 and WP-2.136 the two workspaces meet only at the engine's exports map: Nornir imports `@nickelm/wanderglobe` and its documented entries, lint refuses any deep path, and the engine never imports Nornir (Rule 16). Nornir's `game` layer reads the world through `/contract`, `/edits`, `/core` and `/body` only (Rule 6). The code is already split along the line Niklas asks for; the process is not: `CLAUDE.md` and `docs/build-order.md` say one package is in flight at a time.

**The game's view of the world.** Nornir's `CharacterController` (`apps/nornir/src/game/character/controller.ts`) moves on the engine's `KinematicBody`, which sees the ground only through `BodyGround`: `height`, `layers`, `above` and `waterLevel` by direction (WP-2.115). WP-2.118 adds `WorldQuery` (slope over a footprint, surface type, water), WP-2.119 obstacle records for collision. Anything that answers those interfaces can stand in for a world. The tests already do it in small ways (`tests/helpers/`, published as `/testing/*`), and WP-2.122's _done when_ asks for "tests on synthetic ground".

**What the app needs to start.** A world from a seed: the coarse pass and the global pass in a worker (about 25 s on a desktop the first time, then the IndexedDB cache), the alignments, the settle pass, then the world view (`WorldScene`) with its tile streaming. On a phone the generation is slow and the world view's budgets are a desktop's. Nothing smaller exists for the game.

**Switches today.** Two kinds, both ad hoc:

- _Render switches._ `WorldSceneSettings` (WP-2.136) carries a handful: `forestPaint`, `coverPaint`, `objectPaint`, `tunnelGrowth`, `softForms`, `objectShadows`, `renderDetailLevel`, `segmentLists`. The layers themselves (grass, near cover, props, trees and their impostors, the canopy shell, field boundaries, the terraces' faces, footpaths, tunnels' interiors, the settlements' detail, roads, bridges) are built by `WorldScene` unconditionally; some can be turned off only by the benchmark's `?benchOff=` list. Their ranges and budgets are constants spread over their modules (`DEFAULT_LOD`, `DEFAULT_TILE_MEMORY_MIB`, each layer's range). P-049's WP-2.138 plans a `/profiles` entry with a ground and a minimal air profile, and moves the ground-only pieces behind a ground module.
- _World switches._ `WorldSwitches` (`src/world/open/`) carries `?align=0`, the organic roads' parts, `?terraces=0`, `?carve=0`, `?berms=1`, `?retainingWalls=1`, `?settle=1` and a few review switches. They change the world the game stands in, yet `worldKey` (`src/world/worldStore.ts`) hashes only the planet parameters, the two resolutions and `GENERATOR_VERSION`: a world built with `?terraces=0` and one built with terraces share a cache key. The other kits (settlements' styles and densities, the wall, bridge and tree kits, field boundaries, footpaths) have no switch at all.

**The contract.** `tests/contract.test.ts` pins the coarse fields, the graph and the sampled heights of seeds 1983, 4 and 7 at today's defaults (D-601, D-680).

## Options

### 1. Two tracks

- **(a) One package at a time, as now.** Safe, slow: the game waits on every engine package and the reverse.
- **(b) Two tracks, one package in flight on each.** The world track works in `packages/wanderglobe`, the game track in `apps/nornir`; each has its own branch and its own sign-off. A track never edits the other's workspace: when the game needs an engine fact, the world track builds it as an engine package, and the game merges `main` after that sign-off. Ids are reserved on `main` as before (D-133); the shared documents (`TODO.md`, the build order, the decision log) take each track's lines at its sign-off. The contract still changes only with Niklas's approval.
- **(c) Free parallelism.** Any number of packages at once. The review load would outgrow Niklas's check-ins.

Who runs the game track: this session can run both tracks as two background agents in their own worktrees, each on a branch named after its package (`wp-2.143-proving-ground`); or Niklas opens a second session for it. One session watching both keeps one eye on the boundary.

### 2. The game without the world

- **(a) Synthetic ground in tests only.** Cheap; nothing to see or feel in a browser.
- **(b) A proving ground.** A small test level in Nornir, like the gyms games build for movement and combat: a flat patch about 200 m across with ramps at 20°, 30°, 40°, 46° and 55°; a staircase of rises from 0.2 to 0.8 m; a wall to jump against; ledges of 3, 6 and 12 m for falls; a bump of 0.3 m on a slope (WP-2.118's footprint case); a pool 2 m deep; a few trunks and boulders for collision when WP-2.119 lands; a training dummy when WP-2.126 lands. It is data (a JSON layout of analytic pieces) read by a headless `ProvingGround` that answers `BodyGround` and, later, `WorldQuery` and obstacle queries, on a patch of a sphere of the default radius at a fixed point, so `KinematicBody` and the controller run unchanged. The same layout drives Node tests and a page of its own (`proving.html`) that draws it with flat-shaded meshes, a sun and sky light, the reference figure and the chase camera, on the input layer and the touch controls. No world generation, no worker, no IndexedDB: the page opens in a second, and on a phone. WebGPU stays required (Rule 7): current Chrome on Android and Safari on iOS 26 have it.
- **(c) A tiny world.** The real pipeline at a small grid. It is still a globe, still a worker build, and its geography would not hold the test pieces at known angles.
- **(d) Baked world files** (WP-2.139). A world baked once opens in about a second. The right answer for runs on a real world (the challenge, the route, the director); not for tuning a jump.

### 3. A second game on the engine

**Render layers.**

- **(a) More URL switches.** What exists, extended; nothing a game can hold in code.
- **(b) Every ground detail a named layer of the profile.** WP-2.138's profile lists layers by name: `grass`, `cover`, `props`, `trees`, `impostors`, `canopy`, `fieldBoundaries`, `terraceFaces`, `footpaths`, `tunnelInteriors`, `settlementDetail`, `roads`, `bridges`, and the terrain's own fine bands, each with `enabled`, its range and its share of the build budget. A profile is a named set of those; a game may define its own from the published ones. The layers' ranges and budgets come from the profile and nowhere else, `WorldSceneSettings` gains `layers` to switch them at run time, and a layer switched off costs no memory and no frame time. The benchmark's `?benchOff=` and the URL switches read and write the same object.

**World kits.**

- **(a) Switches outside the key, as now.** A world built with one setting is served from the cache to a page asking for another.
- **(b) The world recipe.** A world is a recipe: the seed, the planet parameters and a kit configuration (`WorldKits`): per kit `enabled` and its parameters, defaults equal to today's world. `worldKey`, the world file's header (WP-2.139) and the cache hash the whole recipe, so two configurations never share a record. `WorldSwitches`' kit switches (`align`, the organic roads, `terraces`, `carve`, `berms`, `retainingWalls`, `settle`) move into `WorldKits`; its review switches (`deform`, `checks`, `logChecks`, `tileOff`) stay where they are. The kits without a switch today (settlement styles and density, walls, bridges' kit, the tree kit's species set, field boundaries, footpaths) gain one where turning them off is meaningful and safe, each kit's switch tested to change only its own output (Rule 5's streams already make that hold for the stages). The contract stays pinned at the default recipe, so its digests do not move.
- **(c) A second generator per game.** Duplicates the pipeline; no.

A borderline case for later: a game of flight needs places to land and take off. By `CLAUDE.md`'s test (would a different game on this world need it?) they are the engine's, as a kit of the graph, proposed when that game starts.

## Recommendation

1. **Two tracks (1b),** run from this session, the game track on a branch per package. `CLAUDE.md` and the build order say "one package in flight per track".
2. **The proving ground (2b)** as the game track's first package, WP-2.143, in Nornir, before WP-2.126; baked world files (2d) for real-world runs once WP-2.139 lands.
3. **Layers in the profile (3b, render),** folded into WP-2.138 before it starts.
4. **The world recipe (3b, kits)** as WP-2.144, on the world track after WP-2.138 and before WP-2.139, whose world file records the recipe.

The order after this proposal:

- **World track:** WP-2.137 (in build), WP-2.138 widened, WP-2.144, WP-2.139, WP-2.140, WP-2.141; then the slice's engine packages WP-2.118, WP-2.119, WP-2.123, WP-2.124 and the engine half of WP-2.120.
- **Game track:** WP-2.143, WP-2.126 (combat, headless), WP-2.121 (controls and camera), then WP-2.122 once WP-2.118 and WP-2.119 are on `main`, then WP-2.125 onward in P-048's order.

### WP-2.143 The proving ground (game track)

- **Scope.** `apps/nornir/src/game/proving/`: the layout (JSON, analytic pieces: plane, ramps, steps, walls, ledges, bump, pool; trunks and boulders recorded for WP-2.119) and `ProvingGround`, headless, answering `BodyGround` on a patch of the default radius's sphere. `apps/nornir/proving.html` with `src/app/proving/`: a WebGPU page drawing the layout with flat-shaded meshes in the visual style's palette, a sun and sky light and fog, the reference figure, the chase camera, the input layer and the touch controls; a reset key and button; a small panel of the controller's state (speed, slope, standing, water). Budgets for a phone: under 50,000 triangles, one shadow map, pixel ratio capped at 2. The page imports `/body`, `/core`, `/reference` and what of `/render` it needs, and nothing of world generation.
- **Done when.** Node tests walk the controller up the 30° ramp, refuse it at the steep ones, step the low rises and not the high ones, fall from the ledges and swim the pool, on the proving ground, with today's `CHARACTER_TUNING`; the page builds, opens in headless Chromium on lavapipe and saves a frame (handed over); the build shows the page's chunks pull no world-generation module and lists its size; `npm run check` passes. Niklas's check on a phone and a tablet follows its merge to `main`, where the site serves it at `/wanderglobe/proving.html`.

### WP-2.144 The world recipe and its kits (world track)

- **Scope.** `WorldKits` in `/world` with today's defaults; the kit switches of `WorldSwitches` move into it; `worldKey` and the cache hash the recipe; the kits listed above gain switches where meaningful; `openWorld` and `Engine.openWorld` take `kits`; the app's URL switches write it.
- **Done when.** The default recipe's key and records equal today's for seeds 1983, 4 and 7 (the contract's digests unchanged, `GENERATOR_VERSION` unchanged unless a record's layout moves); a test switches each kit off in turn on seed 1983 and finds only that kit's output changed; two recipes never share a cache record; `npm run check` passes.

### WP-2.138, widened

The profile's layers as in 3b: every ground detail named, with `enabled`, range and budget share, read from the profile alone; `WorldSceneSettings.layers`; a layer switched off holds no memory. Added to its _done when_: a headless run with every optional layer off draws the terrain, water and sky alone, and its GPU memory drops by the layers' share (measured and handed over).

## Decision

Accepted 2026-12-21 (Niklas: "Please write the proposal: it sounds good. And then start the game track. Ideally the proving ground even runs on this phone. I approve"). D-812 two tracks; D-813 the proving ground; D-814 the profile's layers; D-815 the world recipe; D-816 the order of both tracks.
