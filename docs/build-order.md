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

### WP-1.3 Repository structure for the game — done

Add the folders the design needs and the rules that keep them apart: `src/history/` (the history simulation) and `src/game/` (the director, characters, combat, quests), empty but for an `index.ts` and a header comment each. Extend the layering rules in `eslint.config.js`: `core` and `world` never import `history` or `game`; `history` reads `world` through `src/world/graph/` and the height function; `game` reads `world` and `history` the same way; `render` never imports `game`'s rules (the game drives the renderer, not the reverse). Rename "demo" to "shell" in the comments of `src/app/` where the app is meant. Update the directory maps in `CLAUDE.md` and `README.md`.

**Done when:** `npm run lint` enforces the new edges (a deliberate violation fails), `npm run check` is green, the maps are current.

Built 2026-11-26: the two folders, the rules in `eslint.config.js` (the world-through-the-graph edge is a regular expression, since gitignore-style negation cannot re-include `world/graph/` inside an excluded `world/`), `tests/layering.test.ts` with one deliberate violation per edge, the maps in `CLAUDE.md` and `README.md`. Decided the same day (D-083): the game is headless, and only the director keeps the ban on `Math.random`. Signed off 2026-11-27.

### WP-1.4 Seeds, saving and loading — done

The world cache in `src/world/worldStore.ts` keys worlds by parameter hash and `GENERATOR_VERSION`. Add a **save record** beside it: a name, the seed and planet parameters, the generator version, the player's position and heading, the world time, and the time saved. The start screen (`src/app/startScreen.ts`, `src/app/main.ts`) lists saves, loads one (regenerating the world from its seed when the cache is cold) and deletes one. `?seed=` and the other URL parameters keep working. The one-world-per-character question (D-047, P-009) does not block this: the record is needed under either answer.

**Done when:** a world generated, walked and saved reloads at the same spot after the browser cache is cleared; `tests/worldStore.test.ts` covers the record; `docs/world-design.md` describes the store.

Built 2026-11-27: `SaveRecord` and `SaveStore` in `src/world/worldStore.ts`, a second object store in the same database (version 2), which clearing the world cache leaves alone; the start screen's list with Load and a two-click Delete, a name field and Save; `Ctrl S` while walking or flying; a save loads into the world on screen at once, or rebuilds its world from its exact parameters. One profile, `default`, until profiles arrive (D-047). The build screen gained a Cancel button, so the saves are in reach while a cold world builds; the frame loop now draws nothing before the first world, because the map drawn without one lost the WebGPU device on lavapipe (seen through the debug panel's Cancel on `main` too). Signed off 2026-11-27.

### WP-1.5 Generation timing baseline — done

The pipeline records `StageTiming` per stage (`src/world/pipeline.ts`; kept in `GraphWorld.timings`, stored with the world) but nothing reports them. Show them on the build screen (`src/app/buildScreen.ts`) behind `?dev`, and write a tool under `tools/` that prints them for a seed on this machine. Record the numbers for the default grid in `docs/world-design.md` and propose the budget the history and director passes may add (design Section 4: the whole pipeline within a few minutes; D-048).

**Done when:** the numbers are in the document with the machine named, and D-048 has a recommendation.

Built 2026-11-27: `src/world/timingReport.ts` (phases, stages slowest first, nested laps dropped), the report after every build in the console and, behind `?dev`, on the build screen through the debug panel's _Build timings_; `tools/timings.preview.ts`. The reference laptop's numbers (Niklas, 2026-11-27) and the cloud container's are in `docs/world-design.md`: 139.5 s cold, 73% of it the alignment. The report now also times the main thread between the phases, and `?alignWorkers=n` sizes the alignment pool for measuring. D-048 is decided (no binding budget yet),; Niklas measured 16 and 22 workers in the alignment pool the same day (D-084): 3% faster, so the alignment is bound by the GPU's tile synthesis it shares, which the report now times apart; the pool stays at 8 (D-085). Signed off 2026-11-27.

### WP-1.6 Planet size — done

Decision D-042 (P-001): the planet shrinks from a radius of 1,000 km to 500 km, a diameter of 1,000 km, while mountains stay tall and geographic features keep their size. A survey on 2026-11-27 found some sixty places where a size follows the radius or the grid, so the package is split (Niklas, 2026-11-27): WP-1.6a changes the scale and keeps the landforms right; WP-1.6b retunes what was sized for continents and oceans.

#### WP-1.6a The scale — done

`PLANET_RADIUS` becomes 500 km, with R₀ = 1,000 km named as the radius the landform tuning was made at; `reliefScale` stays at R₀ / R_Earth (0.157), so ranges and plateaus keep their height and the landform gain keeps its meaning; the coarse and global grids halve, so cells keep their size (D-086); unit-sphere noise frequencies and angles that shape landforms (the detail stage, rock patches, ecotones) scale with R / R₀, while the tectonic belts (uplift profiles, province widths and bands, their noise) follow the planet (D-088); tile levels that stand for a physical size (the bake, the alignment, trees, ground cover, props, structures, river tables, the map's relief, shadows, prefetch) move down one level; the radius bugs go (the detail stage's constant radius, the cirrus layer's 1,000 km, the cloud layer's view-angle cap). Bump `GENERATOR_VERSION`; compare map and render previews on seeds 1983 and 7 before and after; rewrite "Scale and Range" in `docs/world-design.md`.

**Done when:** the previews show continents of the new size with mountains and valleys as deep and as wide as before, `npm run check` is green, and `docs/world-design.md` states the new radius and what no longer follows it.

Built 2026-11-27: as above, plus three couplings found on the way: the lightning's strike cells (96 per face edge, 8 km as before), the continent threshold for characters (it follows the planet's area, since characters steer the provinces), and the atmosphere's twilight, which grows longer with Earth's air on a smaller globe (D-087, open). The world maps show the same continents at half the size with ranges as wide as before; climate distances and the map's relief exaggeration are for WP-1.6b. Signed off 2026-11-28.

#### WP-1.6b Continents, oceans and climate on the smaller planet — done

What is sized in meters for continents and oceans, and should now shrink with them: the area bands that name continents, seas and oceans (`src/world/geography/builder.ts`, `land.ts`, `water.ts`; `CONTINENT_MIN_AREA`, `LANDMASS_MIN_AREA`), sea lanes, archipelago links and strait widths (`src/world/graph/`), the climate's reaches (up to 2,500 km on a planet whose half-circumference is 1,570 km) and continentality distances, shield and plateau bands; the counts per planet (hotspots, wonders, weather systems and their radii, lightning cells, props density); and the map's zoom altitudes and the cameras' altitude bands. Judged by the diversity and map previews on several seeds.

**Done when:** every seed of the diversity preview names its continents, seas and oceans sensibly, the climate zones read as before on the smaller globe, and the map's zoom bands fit it.

Built 2026-11-28: `PLANET_SCALE` and its square for the naming bands, the water bodies' thresholds, straits, archipelago links and the ocean graph; the world's radius for the climate's reaches, the Mediterranean and fog reaches and the weather systems' radii; the map's ceiling and bands, the cameras' ceilings and the exposure's orbit band follow the planet, the map's floor stays. On seeds 1983, 7, 3, 42 and 11 each world names one continent at a quarter of its former area and the same oceans and seas as before; biome and province shares match the 1,000 km planet within one or two points, with patches half as large (more variety within a day's walk). Wonders, hotspots and weather systems stay per planet; the map's 4× relief shows teeth on the globe's limb at the continent zoom, left as it is. Signed off 2026-11-28.

### WP-1.7 Modern-era content inventory — done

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

**Done when:** phase 2's packages carry every row. Since D-065 (2026-11-27) they do: railways in WP-2.1; road classes, surfaces, route numbers and the bridge kinds in WP-2.2; industry places, landmarks, building kinds, styles and the model specs in WP-2.4; lights and plumes in the recast package that follows WP-2.8.

### WP-1.8 Zone vocabulary — decided

Decision D-044: the world's zones (`src/world/zones.ts`: named from their geography, bounded by ridges, rivers, coasts and escarpments, 16–63 km across, with a look recipe) are the game's zones, and each receives a level band from the director. No renaming. Zones become planning objects, so in phase 4 they move from presentation data into the world graph (D-009), and `docs/world-design.md` and `docs/visual-style.md` say so when the code does.

**Done when:** the documents use "zone" in the one sense (this pass).

### WP-1.9 Extraction gaps — done

The gaps carried from `docs/archive/extraction-notes.md` that touch the foundation: the relief tile cache budget that fails `tests/gpu/mapSoak.test.ts` on a GPU machine; a browser smoke test built from `tools/browser/launch.mjs` and `page.mjs` that generates a world, picks a spot and walks; the 30 s timeout of `tests/gpu/effectsScene.test.ts` under load.

**Done when:** the full suite passes on the development machine, or each remaining failure is a documented, deliberate exception.

Built 2026-11-28: `tests/gpu/mapSoak.test.ts` was the test's own failure (sixteen cycles never filled the 120 MiB mesh cache), now run on a 40 MiB budget it fills, checking the steady state and the cap; `tests/gpu/effectsScene.test.ts` has 120 s; `tools/browser.smoke.mjs` opens the app, waits for a world, picks a spot with a click, walks and checks for errors. The full suite passes here on lavapipe. The smoke test passed on the G14 with `HEADED=1` (Niklas, 2026-11-28); a headless run there timed out waiting for a picked spot, and the tool now clicks again until one is picked and names the adapter. In the cloud container the world view outgrows the container's memory on lavapipe. Playwright is a dev dependency (~1.63), with `npm run smoke`. Signed off 2026-11-28.

### WP-1.12 Time controls — done

Decision D-089 (P-018, option 1). The debug panel's local hour and day of year are rewritten by the frame loop while they are dragged and apply only on release: stop the loop from overwriting a slider that is held, and apply it as it moves. Keys in the world view: `[` and `]` an hour back and forth, with Shift a day, with Ctrl a month; `,` and `.` slow and speed the clock through its rates. The help line names the keys and shows the local time and date. URL parameters keep working.

**Done when:** in the browser, the hour and the day follow a drag at any clock rate, the keys step time as described, and a test covers the stepping of world time by hours, days and months.

Built 2026-11-28: `stepTime` and `monthDays` in `src/core/calendar.ts` (a month is 30 days, the local hour kept), with tests; the Time folder's sliders apply as they move and the frame loop leaves a held slider alone; the keys work in every mode, with a toast on the map; the help line shows the local date, time and rate. Checked in Chromium on lavapipe: each key, and the hour slider held and dragged at 256×. Signed off 2026-11-28.

### WP-1.11 Terrain benchmark — in progress

Decision D-082 (P-017): the terrain benchmark is built inside phase 1 as a measurement that changes no behavior, so every terrain package of phase 2 is judged against a baseline. Four camera paths on seed 1983 as keyframe files (walk through meadow and closed forest, summit with a 360° turn, gorge rim, a griffin's glide at 300 m and 30 m/s across a cube-face seam), run headless (`tools/render.preview.ts` machinery) and in Chromium (`tools/browser/`). Per path: frame time percentiles and frames over 33 ms, main-thread time by section, GPU time by pass where timestamp queries exist, draws, triangles, tiles drawn and built, streaming latency, memory, and the browser's adapter. Three headless image checks: coplanarity (z-fighting), cracks, popping. Results to `tools/out/bench-*.json`.

**Done when:** the four paths run headless and in the browser, the image checks run on this repository's own renders, and the baseline table for the G14 (D-077) and for a headless run is in P-017 and in the performance section of `docs/visual-style.md`.

Split on 2026-11-28 into three parts, each signed off on its own:

- **WP-1.11a Paths and the headless runner** (signed off 2026-11-28). The four paths as JSON keyframes in `tools/bench/paths/`, laid out by `tools/bench.paths.preview.ts`; their interpolation (`tools/bench/path.ts`); the world view with the app's defaults (`tools/benchScene.ts`); the runner `tools/terrainBench.preview.ts`: a simulated clock, a settle at the first pose, CPU time by section, the GPU wait, draws, triangles, tile streaming and memory per frame, a summary and a table. _Done when:_ the four paths run headless and a lavapipe baseline (counts only) is in P-017's appendix.
- **WP-1.11b Image checks.** Coplanarity (z-fighting), cracks (a magenta clear color showing through the terrain) and popping (frame-to-frame change where the camera barely moves) on the paths' frames. _Done when:_ the three checks run headless on the paths and report per path.
- **WP-1.11c Browser runner and the G14 baseline.** The same paths in Chromium (`tools/browser/`), with frame times from `requestAnimationFrame`, GPU timestamp queries where the adapter has them, and the adapter's name. _Done when:_ Niklas has run it on the G14 and the table is in P-017 and in the performance section of `docs/visual-style.md`.

### WP-1.10 Phase exit

`npm run check` green, CI green on `main`, every document in step with the code, the open decisions of phase 1 (D-048 to D-050) either decided or explicitly deferred with a phase named, and the sign-off recorded in the decision log.

## Phase 2: Walkable world — next

A third-person character walks the globe with the day-night cycle, weather and long view distances; low-polygon vegetation, rocks and settlements. Carries the recasting of D-043 (the WP-1.7 inventory, over several packages since D-065), the controls of D-050 and P-019 (D-090), the player's animation of P-020 (D-091 to D-097: the toy rig and pose core, clip import, the locomotion state machine and its procedural layers), and the small-scale structure of P-016 (D-065 to D-075): railways out, four route classes, settlements at fantasy scale with organic plans, the zone tier, paths and trails, and the first dioramas; and the terrain level of detail of P-017 (D-076 to D-081): a build scheduler and fixes, GPU tile pages, CDLOD, levels 11–12 with GPU detail, micro-relief, GPU placement with trees in place of the near canopy shell, local variation, impostors, horizon culling and the memory governor. Depends on nothing open: D-050 was answered on 2026-11-28 (P-019, D-090).

The packages below come from P-016 and run in this order once phase 1 closes; the proposal holds the design and the figures they cite. The character, its camera and controls (D-050, D-090; P-019 lists eight packages and an order for them), its animation (D-095; P-020's AN-1 to AN-4, after P-019's ground controller and before its flying mount) and the rest of the recasting (lamps for streetlights, chimney, forge and kiln smoke for plumes) are broken into packages at phase 1's exit and slot in around them. P-017's nine terrain packages get their numbers then too: its renderer packages can run alongside the route and settlement work, and its local variation should come before WP-2.8, which places vignettes on that ground.

### WP-2.1 Railways out

Delete `src/world/graph/railways.ts`, `RailNetwork` and `WorldGraph.railways`; the router classes `mainline` and `mountainRailway`, `NETWORK.Rail` and its alignment tasks; rail corridors in the edits; rail bridges, stations and yards; the rail shading and ballast; the map's rail layers and yards; observer stations at stations; the debug panel's rail items; and their tests and tools. Bump `GENERATOR_VERSION`; update `docs/world-design.md`, `docs/visual-style.md` and the command table in `CLAUDE.md`. D-065.

**Done when:** no source, test or tool names a railway; `npm run check` is green; map and world renders on three seeds show no rails and unchanged roads.

### WP-2.2 Main and local roads that wind

Recast motorway, trunk and secondary as main road and local road, with D-043's in-world names; drop route numbers, keep the names of pass and coast roads. Give every router class ground preference and a seeded wander scaled to its radius, so no road keeps an engineered straight; retune grades and radii (P-016, section 1). Recast surfaces as paved, gravel and dirt, and the bridge kit as stone and timber kinds without tunnels, viaducts or suspension bridges. Map styles per class. D-066.

**Done when:** the map shows two road classes and no numbers; low renders on three seeds show main roads bending with the land; no bridge kind is modern.

### WP-2.3 Settlements at fantasy scale

Pre-industrial population figures and kinds (city, town, village, hamlet); hamlets in the graph; the densities of D-067; local roads linking villages and hamlets to each other and to main roads; map labels by kind. Keep the density measurement of P-016 as a tool under `tools/`. Bump `GENERATOR_VERSION`. D-067.

**Done when:** the tool reports D-067's targets within ±25% on five seeds; the coarse pass stays under twice today's 9–11 s; every settled zone holds a village.

### WP-2.4 Settlement plans from organic cores

First find why buildings do not show in the browser although `buildings` and `citiesOn` default to on. Then grow every plan from an organic core (`src/world/settlements/oldCore.ts`): Voronoi wards, a ring, a market square, radial streets from the square to where the roads arrive; remove the tensor field's base grid and arterial grids, the grid, tower and microdistrict styles, and the tower and slab building kinds. Recast places (mills, forges, kilns, quarries, markets, warehouses) and landmarks (temples, keeps, towers, arenas, wells, monuments); replace the model specs `factory-hall`, `stack`, `fuel-tank`, `tower-block` and `block` with a fantasy kit. Hamlets plan as a cluster round a green or a crossroads. Styles stay interim until the history simulation owns cultures (D-046). D-068.

**Done when:** buildings show in the browser and in renders; plan drawings (`tools/cities.preview.ts`) of a city, a town, a village and a hamlet on three seeds show radial cores and no grid; the modern kinds are gone from `src/world/settlements/types.ts`.

### WP-2.5 The zone tier

The per-zone stage and its cache (D-069): the zone record type; local roads aligned on demand in the alignment workers, keyed by zone, with eager alignment for main roads only; farmsteads as a pure function of farmland.

**Done when:** walking across a zone boundary aligns the next zone's local roads before the walker reaches them; the same zone generated in two visit orders is byte-identical.

### WP-2.6 Footpaths and game trails

Router classes `footpath` and `trail` with ground preference, wander and reuse; footpaths grown from settlements and farmsteads to mills, springs, shrines, views and landmark trees; trails grown from water toward ridges, saddles and dens; fords, stepping stones and footbridges; marks in the terrain shader, ground cover cleared, trees thinned along footpaths; the map draws them in its closest band. D-066.

**Done when:** low renders show paths leaving lanes into forest and hills and contouring along slopes; route densities within P-016's targets; a test shows no path edits the terrain or enters a protected channel except at a ford.

### WP-2.7 The diorama grammar and kit

The spec schema under `src/data/dioramas/` and its validator; the part placement solver in a diorama's frame; models for six kinds (woodland cottage, last shelter, cairn camp, grotto, standing stones, ruined watchtower) under the style guide's budgets; a preview tool that renders each kind in each state. D-070, D-073, D-074.

**Done when:** each kind reads from its silhouette in every state on three seeds; the validator rejects an unknown part and an unplaceable slot; no state shows a body.

### WP-2.8 Ambient placement

The placement stage with a default brief (uniform weights, no history): site predicates, Poisson-disc spacing per scale, access spurs through WP-2.6, the hidden fraction (D-075), vignettes along routes; dioramas realized within about 1 km and their main silhouettes to 3 km. D-072.

**Done when:** density per zone within P-016's targets on five seeds; renders of four walks show a scene every few minutes off the roads; frame time holds the quality governor's target with dioramas on.

## Phase 3: History simulation — later

Peoples, cultures, factions, religions, wars and ruins over simulated millennia, with a readable history record and a naming system (D-046; P-013). The sundering is its first event (Section 6; P-005).

## Phase 4: Director and zones — later

Start selection, level bands by road distance over the world's zones (D-044, moved into the graph), zone briefs and the first specialists (P-007, P-010 to P-015; D-045, D-057 to D-064), among them the diorama maker (D-071). From P-016: diorama placement by zone brief (weights, budgets, moods, relations; a village inserted where a zone lacks one), then by history record (traces as must-place instances within about 2 km).

## Phase 5: Character and combat — later

Character creation, classes, attributes, leveling, basic mobs and tab-target combat (P-002, P-003, P-004). From P-016: the encounter designer fills dioramas' threat slots, and a cleared camp stays cleared. From P-020 (D-091 to D-097): actor tiers and the crowd budget (AN-5), combat animation for humanoids (AN-6), the gait engine (AN-7) and generated creature bodies (AN-8).

## Phase 6: Quests and settlements — later

Quest givers, side quests and regional chains generated from briefs and history (P-012). From P-016: quests from diorama hooks (found, given, chained, discovery), with diorama states kept in the save. From P-020: emotes, ambient work and conversation for townsfolk (AN-9).

## Phase 7: Gear and loot — later

Procedural items, rarity tiers, vendors and inventory.

## Phase 8: Travel network — later

Mounts, griffin routes, ships and airships, portals and map discovery (P-008). From P-020: mounts and riders (AN-10).

## Phase 9: The sundered god — later

Shard placement, terrain-derived aspects, the main quest line and the final battle (P-005).

## Phase 10: Validation and polish — later

Simulated playthroughs, pacing checks, audio, effects and balancing.
