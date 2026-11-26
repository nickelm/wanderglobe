# Extraction Notes

> Archived 2026-11-26. Provenance only: how the code base was cut from its source and what the cut changed. The gaps listed under _Known gaps_ that are still open are tracked in `TODO.md`; nothing here governs the code.

Wanderglobe began as the world layer of an earlier project and was split out on 2026-11-26. That project's procedural globe (the world generator, the world and map renderers, the weather, the stylized effects and the model builder) became this independent repository. Everything that belonged to the earlier project's own game was left behind: its vehicles, its sides and its play, its menus and its instrument displays. These notes record where the seam was, what was changed to close it, the decisions taken without an owner at hand, and what remains to be checked. The source repository is not referenced by name anywhere in this project, and `tests/scrub.test.ts` keeps it and its game's vocabulary out.

## The seam

A file-level import graph of the source project's `src/` left kept code depending on dropped code through these edges only. Each was closed as the third column says.

| Kept module (new path)                                                     | Depended on                                           | How the edge was closed                                                                                                                                                                                   |
| -------------------------------------------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `world/worldBuild.ts` (was the game's world factory with validity retries) | the game's world setup and validity check             | Replaced by `buildWorld()`: the coarse pass on the seed itself, no retries, no infrastructure placed for a game.                                                                                          |
| `world/graph/builder.ts`                                                   | the game's territories and its sites                  | Those stages deleted; the graph ends with settlements, roads, railways, ports, shipping routes, straits, named features, salt flats and the chosen wonders.                                               |
| `render/common/terrain/tileWonders.ts`                                     | the game's wonder selection                           | Selection moved into the world: `graph.wonders`, chosen by `world/graph/wonders.ts` from `rng(seed, 'wonders')`.                                                                                          |
| `render/world/camera/chaseCamera.ts`                                       | the game's vehicle types                              | The vehicle rig lookup and its follower removed; `ChaseRig` gained `aimAhead` and `aimUp` in place of a hard-coded look point.                                                                            |
| `render/world/ground/groundCoverLayer.ts`                                  | the game's wind                                       | `wind.ts` moved into `world/weather/`; it needs only the weather's frames.                                                                                                                                |
| `render/map/mapScene.ts` and the overlay models                            | the game's own map layers                             | Those layers deleted; the generic screen-space line and mark renderer kept as `mapOverlayLayer.ts` / `mapOverlayModel.ts` for roads, railways, ports, bridges and the demo's marks.                       |
| `world/weather/model.ts`                                                   | the game's tick process and state hasher (types only) | `implements TickProcess`, `step()` and `hash()` removed; `advance`, `frameData`, `view`, `save` and `load` stay.                                                                                          |
| `world/edits/`                                                             | the game's pads and their siting                      | Split into `frame.ts`, `samplers.ts` (the generic helpers), `wonders.ts` (wonder siting), `assemble.ts` (`terrainEditsFor({radius, channels, corridors})`); pads stay as a generic edit a game may place. |
| `render/world/infra/infraScene.ts`                                         | the game's placed infrastructure                      | Now `new InfraScene(graph, radius, alignments)`; the game's own sites, markings and lights removed.                                                                                                       |
| `render/world/effects/`                                                    | the game's vehicles and states                        | The game's presets and its tracking removed; puffs, fire, explosions, chimneys, steam, mist, campfire and signal smoke stay.                                                                              |
| `app/` (new)                                                               | the game's main thread, menus and displays            | Written fresh: start screen, map pick, walker and figure, free camera, debug panel.                                                                                                                       |

## Decisions taken unattended

1. **Worlds come from the seed itself.** The source project retried a seed through a validity check tied to its game; seeds it retried produce a different world here. There is no validity check: every seed is accepted, and a seed can be mostly ocean. The start screen shows the seed it used.
2. **Wonders are chosen in the world layer** by importance alone: 5 to 15 per world, at most two of a kind, 120 km apart, from `rng(seed, 'wonders')`. The source project pulled its choice toward its game's places, so the set differs.
3. **Shipping routes and straits stay** (they feed the named straits, so feature ids and names stay stable); the island stages that served the game's sites went.
4. **Corridor names no longer enter the shared name set**, so a rare pass or coast road name that once collided may resolve differently.
5. **Industry sites at towns were dropped**: works, refineries and power plants came from the game's own list of sites. The factory-hall, stack and fuel-tank specs stay for later use; settlement plans still lay out industrial districts and list their places.
6. **The fly mode is the observer camera** with its ceiling raised from 20 km to 5,000 km; the terrain quadtree already renders from orbit. The map is a separate view on `M`.
7. **`GENERATOR_VERSION` restarts at 1** and the IndexedDB database is `wanderglobe-worlds`, so no cached world of the source project is ever read.
8. **The settlement generator stays game-agnostic**: its lint rule forbids imports of `render`, `app`, `workers` and `weather`.
9. **Citations were removed, explanations kept.** Comments that cited the source project's design log lost the citation and kept the reason; where a comment was only a citation it was deleted. A script did the parenthetical cases (1,194 lines); the rest were edited by hand.
10. **The project lives inside Dropbox** beside its source; `node_modules` and `dist` carry the `com.dropbox.ignored` stream so they do not sync. Reapply it after reinstalling.

## After the cut

Wanderglobe is the world layer of a fantasy role-playing game, so a second pass on the same day took out what the first had kept of the earlier project's modern setting:

- The effects that only a flying vehicle needs went: ribbon trails, the rotor wash over grass, trees and water, and the dust wash. The chase camera lost its hover schedule.
- Explosions are sized by the energy they release (joules) instead of a mass of charge, and read as spells, fireworks and dragonfire; the city layer's damage states became ruin states.
- The map overlay lost its unit badges and the symbols of its sides; range rings became distance rings; the model builder's color patches are `patch` groups.
- The post-processing pipeline is `PostPipeline`.
- The game's own app loads `src/style.css`, so the canvas fills the window: before, it showed at its backing-store size and grew and shrank with the adaptive render scale.

## State at the cut

`npm run typecheck`, `npm run lint` and `npm run build` pass. `npm test` runs 130 files and 820 tests: 817 pass, 2 skip (GPU tests without an adapter on CI) and 1 fails as noted below. The headless previews (`tools/render.preview.ts` world views `eye`, `town`, `city1k`, `mixed`, `low` and map views `globe`, `region`) render.

## Known gaps

- `tests/gpu/mapSoak.test.ts`, "keeps the relief tiles within their caches", fails on the extraction machine (274 geometries against a cap of 234). It fails identically in the source project on the same machine, so it is a pre-existing cache-budget issue, not a regression of the cut.
- `tests/gpu/effectsScene.test.ts` has timed out at 30 s under a full run on a loaded machine and passes alone; treat a timeout there as load, not a failure, and rerun it.
- The settlement that `tools/render.preview.ts` picks as the "city" target on seed 1983 stands on a steep valley side, so its urban ground paints a large pale patch on the slopes with few buildings in reach. This is the generator's siting, unchanged by the extraction; a city on flatter ground (another seed, or `TARGET=town`) shows the planned streets and blocks.
- Zone recipes store haze, grading, warmth, clouds and particles but only the palette shift is applied, as in the source project.
- No browser smoke test drives the demo yet; `tools/browser/launch.mjs` and `page.mjs` are the pieces it would be built from.
- Seasonal and daily weather, ground cover, forests and props were tuned for views from a few meters up to 20 km. The free camera renders from orbit, but the atmosphere's look above 20 km was never tuned.
- Modern industry (railways, motorways, works, refineries, power stations, fuel tanks, tower blocks) is still part of the world design. Whether a fantasy world keeps it is for the game's design documents to decide.

## Scrub

`tests/scrub.test.ts` searches every text file (code, comments, docs, configs) and every file name for the earlier project's name and vocabulary and for the terms of modern weapons and the modern military. It keeps its term list base64-encoded, so no file in the repository spells the terms out. Fantasy words (a war in a history, a battle, a siege, a faction, combat, a simulation of history) are not on the list. The allowlist names the English words that collide with a term and nothing else:

| Word       | Where                                                                                                                                                                                                                                                                                    | Meaning                                                                                                                                                    |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| bearing(s) | `render/world/camera/observerStations.ts`, `render/world/infra/infraScene.ts`, `roadShading.ts`, `urbanPattern.ts`, `render/world/weather/lightningStrikes.ts`, `render/map/labels/fontAtlas.ts`, `world/settlements/plan.ts`, `fromGraph.ts`, `types.ts`, `tests/gpu/townPatch.test.ts` | a compass bearing: the direction of a road, a sight line, a bolt's lean, an urban extent's radius by direction; in the font atlas, a glyph's side bearings |

Words that are not on the list but might look like leftovers: _rotor_ names the model builder's rotors (windmills, waterwheels); _the design elevation_ is the engineering term for an alignment's profile; _P3_ is a point type; _strike_ is lightning's; _tank_ is a storage tank; _trench_ is an ocean trench.
