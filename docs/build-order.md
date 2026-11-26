# Build Order

The roadmap of `docs/design.md`, Section 15, as a sequence of phases, with the current phase broken into work packages. One package is in flight at a time; a package is done when its _done when_ holds and Niklas has signed it off. Phases are not started out of order. Status words: `current`, `next`, `later`, `done`.

Package ids are `WP-<phase>.<n>`. Decisions are `D-nnn` in `docs/decision-log.md`; proposals are `P-nnn` in `docs/proposals/`.

## Phase 1: Foundation — current

Clean up the extracted globe; establish the repository structure, seeds, saving and loading, and the documentation process.

### WP-1.1 Documentation process — done

Apply the design document across the repository's documentation. Rewrite `CLAUDE.md` as the working guide and `README.md` as the public description; create `TODO.md`, this file, `docs/decision-log.md` and `docs/proposals/`; archive the extraction notes and the superseded guides under `docs/archive/`; add status notes to `docs/world-design.md` and `docs/visual-style.md`.

**Done when:** the files exist and agree with each other; `tests/scrub.test.ts` passes on every Markdown file; `docs/design.md` is committed; the summary of code-versus-design conflicts is in the decision log as open entries.

Commit `0bc2389`; signed off 2026-11-26, when Niklas asked for the next package.

### WP-1.2 Vocabulary and provenance — done

Commit `270b6cc`: the scrub test stores its terms base64-encoded and covers the earlier project's vocabulary and the terms of modern weapons; the provenance notes were rewritten; the last vehicle-only effects went. WP-1.1 moves the notes to `docs/archive/`.

### WP-1.3 Repository structure for the game — in review

Add the folders the design needs and the rules that keep them apart: `src/history/` (the history simulation) and `src/game/` (the director, characters, combat, quests), empty but for an `index.ts` and a header comment each. Extend the layering rules in `eslint.config.js`: `core` and `world` never import `history` or `game`; `history` reads `world` through `src/world/graph/` and the height function; `game` reads `world` and `history` the same way; `render` never imports `game`'s rules (the game drives the renderer, not the reverse). Rename "demo" to "shell" in the comments of `src/app/` where the app is meant. Update the directory maps in `CLAUDE.md` and `README.md`.

**Done when:** `npm run lint` enforces the new edges (a deliberate violation fails), `npm run check` is green, the maps are current.

Built 2026-11-26: the two folders, the rules in `eslint.config.js` (the world-through-the-graph edge is a regular expression, since gitignore-style negation cannot re-include `world/graph/` inside an excluded `world/`), `tests/layering.test.ts` with one deliberate violation per edge, the maps in `CLAUDE.md` and `README.md`. Decided the same day (D-065): the game is headless, and only the director keeps the ban on `Math.random`.

### WP-1.4 Seeds, saving and loading

The world cache in `src/world/worldStore.ts` keys worlds by parameter hash and `GENERATOR_VERSION`. Add a **save record** beside it: a name, the seed and planet parameters, the generator version, the player's position and heading, the world time, and the time saved. The start screen (`src/app/startScreen.ts`, `src/app/main.ts`) lists saves, loads one (regenerating the world from its seed when the cache is cold) and deletes one. `?seed=` and the other URL parameters keep working. The one-world-per-character question (D-047, P-009) does not block this: the record is needed under either answer.

**Done when:** a world generated, walked and saved reloads at the same spot after the browser cache is cleared; `tests/worldStore.test.ts` covers the record; `docs/world-design.md` describes the store.

### WP-1.5 Generation timing baseline

The pipeline records `StageTiming` per stage (`src/world/pipeline.ts`; kept in `GraphWorld.timings`, stored with the world) but nothing reports them. Show them on the build screen (`src/app/buildScreen.ts`) behind `?dev`, and write a tool under `tools/` that prints them for a seed on this machine. Record the numbers for the default grid in `docs/world-design.md` and propose the budget the history and director passes may add (design Section 4: the whole pipeline within a few minutes; D-048).

**Done when:** the numbers are in the document with the machine named, and D-048 has a recommendation.

### WP-1.6 Planet size — decided, to implement

Decision D-042 (P-001): the planet shrinks from a radius of 1,000 km to 500 km, a diameter of 1,000 km, while mountains stay tall and geographic features keep their size. Change `PLANET_RADIUS` in `src/core/units.ts`; go through `docs/world-design.md`, "Scale and Range", and decouple from the radius what should keep today's value (the relief scale of ranges and plateaus, the landform gain, zone sizes, wonder spacing, the regional extents that read `R / R_Earth`) so that only landmasses and oceans shrink; bump `GENERATOR_VERSION`; rerun the diversity, map and render previews on a few seeds and compare; update the document in the same change.

**Done when:** the previews show continents of the new size with mountains and valleys as deep as before, `npm run check` is green, and `docs/world-design.md` states the new radius and what no longer follows it.

### WP-1.7 Modern-era content inventory — decided

Decision D-043: no modern-era content. Every row of the inventory below is removed or recast to a pre-industrial equivalent in phase 2, as one visual package with renders to judge; nothing modern is extended meanwhile. The inventory, with the files each row touches:

| Item                                                                                                       | Where                                                                                                    | Verdict                                                         |
| ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Railways with stations and yards, rail bridges, ballast                                                    | `src/world/graph/railways.ts`, `src/world/networks/`, `src/render/world/infra/`, `src/render/map/infra/` | remove                                                          |
| Road classes motorway, trunk, secondary; route numbers "M1", "R1"                                          | `src/world/graph/roads.ts`, `src/world/graph/routes.ts`, the map's road layer                            | recast as king's road, road, track; no numbers; names stay      |
| Asphalt with shoulders and lane lines; parking; concrete                                                   | `src/render/world/infra/roadShading.ts`                                                                  | recast as paved, gravel and dirt surfaces                       |
| Streetlights, lit window bands, floodlights, beacons                                                       | `src/render/world/infra/` (lights), `src/render/world/city/`                                             | recast as lamps, lit windows, braziers and signal fires         |
| Tunnels, viaducts, suspension bridges in the bridge kit                                                    | `src/world/graph/bridges.ts`, `src/data/models/bridge-*.json`                                            | recast as stone and timber kinds; no suspension bridges         |
| Industry places: rail yard, power station, factory, depot, refinery, fuel depot                            | `src/world/settlements/types.ts` (`PlaceKind`), `plan.ts`                                                | recast as mills, forges, kilns, quarries, markets, warehouses   |
| Landmarks: TV tower, water tower, stadium, smokestack, cooling tower, crane, tank                          | `src/world/settlements/types.ts` (`LandmarkKind`), `landmarks.ts`, `src/render/world/city/cityMesh.ts`   | recast as temples, keeps, towers, arenas, wells, monuments      |
| Building kinds tower and slab; the style set Western, Nordic, Mediterranean, Arid, Eastern, SoutheastAsian | `src/world/settlements/types.ts`, `styles.ts`, `buildings.ts`                                            | recast as generated cultural styles (D-046); no towers or slabs |
| Model specs `factory-hall`, `stack`, `fuel-tank`, `tower-block`, `block`                                   | `src/data/models/`, `src/render/world/infra/structureLayer.ts`                                           | remove; replace with a fantasy kit                              |
| Plumes from stacks and cooling towers                                                                      | `src/render/world/effects/presets.ts`                                                                    | recast as chimney smoke, forge smoke and kiln smoke             |

**Done when:** phase 2's packages carry every row.

### WP-1.8 Zone vocabulary — decided

Decision D-044: the world's zones (`src/world/zones.ts`: named from their geography, bounded by ridges, rivers, coasts and escarpments, 16–63 km across, with a look recipe) are the game's zones, and each receives a level band from the director. No renaming. Zones become planning objects, so in phase 4 they move from presentation data into the world graph (D-009), and `docs/world-design.md` and `docs/visual-style.md` say so when the code does.

**Done when:** the documents use "zone" in the one sense (this pass).

### WP-1.9 Extraction gaps

The gaps carried from `docs/archive/extraction-notes.md` that touch the foundation: the relief tile cache budget that fails `tests/gpu/mapSoak.test.ts` on a GPU machine; a browser smoke test built from `tools/browser/launch.mjs` and `page.mjs` that generates a world, picks a spot and walks; the 30 s timeout of `tests/gpu/effectsScene.test.ts` under load.

**Done when:** the full suite passes on the development machine, or each remaining failure is a documented, deliberate exception.

### WP-1.10 Phase exit

`npm run check` green, CI green on `main`, every document in step with the code, the open decisions of phase 1 (D-042 to D-051) either decided or explicitly deferred with a phase named, and the sign-off recorded in the decision log.

## Phase 2: Walkable world — next

A third-person character walks the globe with the day-night cycle, weather and long view distances; low-polygon vegetation, rocks and settlements. Carries the recasting of D-043 (the WP-1.7 inventory, as one visual package) and the controls of D-050. Depends on nothing open beyond D-050.

## Phase 3: History simulation — later

Peoples, cultures, factions, religions, wars and ruins over simulated millennia, with a readable history record and a naming system (D-046; P-013). The sundering is its first event (Section 6; P-005).

## Phase 4: Director and zones — later

Start selection, level bands by road distance over the world's zones (D-044, moved into the graph), zone briefs and the first specialists (P-007, P-010 to P-015; D-045, D-057 to D-064).

## Phase 5: Character and combat — later

Character creation, classes, attributes, leveling, basic mobs and tab-target combat (P-002, P-003, P-004).

## Phase 6: Quests and settlements — later

Quest givers, side quests and regional chains generated from briefs and history (P-012).

## Phase 7: Gear and loot — later

Procedural items, rarity tiers, vendors and inventory.

## Phase 8: Travel network — later

Mounts, griffin routes, ships and airships, portals and map discovery (P-008).

## Phase 9: The sundered god — later

Shard placement, terrain-derived aspects, the main quest line and the final battle (P-005).

## Phase 10: Validation and polish — later

Simulated playthroughs, pacing checks, audio, effects and balancing.
