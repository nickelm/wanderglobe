# Wanderglobe

The world engine: a deterministic planet from a seed, its terrain, rock, water, roads and settlements, its weather and light, a WebGPU renderer of it from standing height to orbit, and the tools that check and tune all of it. Nornir (`apps/nornir`) is the game set on its worlds. The test for what belongs here: _would a different game set on this same world need it?_ If yes, it is the engine's (P-047, D-676).

Wanderglobe ships TypeScript source; there is no build step between the workspaces. Vite, Vitest and `tsc` (`moduleResolution: "bundler"`) resolve `wanderglobe/...` through the workspace link and the exports map in `package.json`. Wanderglobe never imports Nornir: `eslint.config.js` forbids it, by the package's name and by any path into `apps/`, and CI runs the lint on every branch (D-678).

## The public API

The exports map is the API: what it does not list, a game cannot import (D-679). Each entry, what it holds today and what is still to build:

| Entry point                                         | Holds                                                                                                                                                                                                                                                                                  | Status                                          |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `wanderglobe/contract`                              | The frozen data contract (`src/contract/`): `WorldGraph`, `WorldGraphInput`, `HeightService`, `LayeredGround`, `GroundLayers`, `NO_INTERIORS`, `lineOfSight`, `terrainEditsFor`, and what builds them: `buildWorld`, `DEFAULT_PLANET_PARAMS`, `COARSE_RESOLUTION`, `GENERATOR_VERSION` | exists; frozen (below)                          |
| `wanderglobe/core`                                  | Units, `Vec3d`, coordinates, `rng`, the cube grid and tiles, noise, the calendar and the moon, `WorldTime` (`src/core/index.ts`)                                                                                                                                                       | exists                                          |
| `wanderglobe/world`                                 | Building and loading a world (`src/world/api.ts`): `buildWorld`, `WorldgenClient` (the whole pipeline in a worker), `WorldStore` (the browser's world cache), `worldKey`, `GENERATOR_VERSION`                                                                                          | exists                                          |
| `wanderglobe/edits`                                 | The edit API (`src/world/edits/index.ts`): `EditStack`, `TerrainEdits`, the operators of the six layers, the deformation brushes, the cutters and the seams                                                                                                                            | exists; the historian's writer is to build      |
| `wanderglobe/render`                                | The world view and the map (`WorldScene`, `WorldMapScene`) and the hooks a game draws its entities with (`src/render/index.ts`)                                                                                                                                                        | exists in part                                  |
| `wanderglobe/dev`                                   | The explorer's tools (`src/dev/index.ts`): the browser benchmark's paths and counters, the places list and the review places, the edits and frame-time overlays, the atmosphere settings                                                                                               | moved in WP-2.114                               |
| `wanderglobe/dev/viewer`, `wanderglobe/dev/sandbox` | The model viewer and the effects sandbox, which Nornir's `viewer.html` and `effects.html` load                                                                                                                                                                                         | moved in WP-2.114                               |
| `wanderglobe/reference`                             | The reference body and mannequin (`src/reference/`): the ground controller and the walker, for the engine's tools, tests and explorer (D-683)                                                                                                                                          | moved in WP-2.114; WP-2.115 cuts the controller |
| `wanderglobe/testing/*`                             | The engine's synthetic fixtures (`tests/helpers/`), for a game's tests that need a world without building one                                                                                                                                                                          | exists                                          |
| `wanderglobe/internal/*`                            | Every other module, by its path under `src/` (`.css` included), so Nornir's shell keeps working unchanged                                                                                                                                                                              | transitional; shrinks to zero                   |

**The transitional surface.** Nornir's shell imports engine modules by deep path through `wanderglobe/internal/*`: 135 distinct (file, module) pairs at WP-2.114. `apps/nornir/tests/internalImports.test.ts` fails if the count rises; follow-up packages move the shell onto the public entries until it reaches zero, and the internal entry then goes.

### What is to build

- **World queries** (`contract`, `world`). Today: the height at a direction (`HeightService`), the layered floor and ceiling (`LayeredGround`), line of sight, and the graph's facts. To build, as one `WorldQuery` façade over the one height function: slope and normal; surface type (biome, cover, rock, road class); water depth; walkability for a body of given height and radius; raycasts against the ground, trees, rocks and structures. No new source of truth: every answer comes from the height function and the layers the renderer draws (Rule 12).
- **Collision.** Today: the reference controller's sweep against the layered ground; nothing against bridges, paving or walls. To build: `KinematicBody`, which moves a capsule by a displacement and returns the contacts, whether it stands and the fall (WP-2.115); collision against trees, rocks and structures follows as a package of its own.
- **The edit API** (`edits`). To build in phase 3: a writer the historian calls (`addRoad`, `addRuin`, `addMonument`), compiling each into operators of the edit stack, graph entries and props, as a deterministic stage keyed to the seed. The protection layer still wins: no historical edit raises the ground in a river's channel.
- **Rendering hooks** (`render`). Today a game entity is drawn as the walker is: `placeCameraRelative` and `placePlanetCentered` (Rule 4), `libraryModel` and `modelGeometry`, `litModelMaterial` and `indoorModelMaterial`, `castShadows`, and the chase camera's `ChaseRig`. To build: an `EntityLayer` that draws a game's meshes, rigid or skinned and animated, inside the world's lighting, fog, atmosphere, shadows and level of detail; the game brings the models, the animation state machine and the clips.
- **Events.** Today a game polls `WorldTime` and the calendar, `PlanetLighting`, the weather feed's state, and `lightning.onThunder`. To build: `WorldEvents`, an emitter for the day's phases, weather changes, thunder and tiles becoming ready around a point.

**What Wanderglobe takes from a game.** Three inputs, all plain data: the cultural regions that key settlement styles (Rule 14), lighting levels and ruin states through the city layer, and the historian's edits.

## The data contract

`wanderglobe/contract` is the contract of WP-2.110d (P-046, D-601), at the package's boundary (D-680). `tests/contract.test.ts` imports only this entry and freezes three things: the types, through fixtures that read every field of `WorldGraphInput` and `WorldGraph` and exercise the height function's exports; the surface, the list of the entry's export names; and the values, the digests of the coarse fields, the graph and 10,000 sampled heights for seeds 1983, 4 and 7 at the pinned `GENERATOR_VERSION`. A change to any of the three needs Niklas's approval, named in the commit.

## Layout and commands

```
src/core/ world/ render/ workers/   the generator and the renderer (CLAUDE.md, Repository Structure)
src/contract/                       the contract entry
src/audio/                          the weather's sound
src/dev/                            the explorer's tools, the viewer and the sandbox
src/reference/                      the reference body and mannequin
src/data/models/                    model specs (JSON)
tests/                              Vitest; tests/gpu/ on a real GPU through Dawn
tools/                              offline previews → tools/out/ (gitignored)
docs/                               world-design.md, visual-style.md, art-references/, art-loop/, proposals/
```

Every command in `CLAUDE.md`'s table runs from the repository's root. `npm test` there runs this workspace's tests with Nornir's; `npx vitest run --config vitest.tools.config.ts tools/<tool>.preview.ts` runs a tool from the root, in this folder, where the tools' relative paths (`tools/out`, `docs/art-references`) point. Inside this folder, `npm test` and `npx vitest run --config vitest.tools.config.ts tools/<tool>.preview.ts` work the same.
