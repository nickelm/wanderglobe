# Build Order

The roadmap of `docs/design.md`, Section 15, as a sequence of phases, with the current phase broken into work packages. One package is in flight at a time; a package is done when its _done when_ holds and Niklas has signed it off. Phases are not started out of order. Status words: `current`, `next`, `later`, `done`.

Package ids are `WP-<phase>.<n>`. Decisions are `D-nnn` in `docs/decision-log.md`; proposals are `P-nnn` in `docs/proposals/`.

## Phase 1: Foundation — done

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

### WP-1.11 Terrain benchmark — done

Decision D-082 (P-017): the terrain benchmark is built inside phase 1 as a measurement that changes no behavior, so every terrain package of phase 2 is judged against a baseline. Four camera paths on seed 1983 as keyframe files (walk through meadow and closed forest, summit with a 360° turn, gorge rim, a griffin's glide at 300 m and 30 m/s across a cube-face seam), run headless (`tools/render.preview.ts` machinery) and in Chromium (`tools/browser/`). Per path: frame time percentiles and frames over 33 ms, main-thread time by section, GPU time by pass where timestamp queries exist, draws, triangles, tiles drawn and built, streaming latency, memory, and the browser's adapter. Three headless image checks: coplanarity (z-fighting), cracks, popping. Results to `tools/out/bench-*.json`.

**Done when:** the four paths run headless and in the browser, the image checks run on this repository's own renders, and the baseline table for the G14 (D-077) and for a headless run is in P-017 and in the performance section of `docs/visual-style.md`.

Split on 2026-11-28 into three parts, each signed off on its own:

- **WP-1.11a Paths and the headless runner** (signed off 2026-11-28). The four paths as JSON keyframes in `tools/bench/paths/`, laid out by `tools/bench.paths.preview.ts`; their interpolation (`tools/bench/path.ts`, moved to `src/app/bench/path.ts` in WP-1.11c); the world view with the app's defaults (`tools/benchScene.ts`); the runner `tools/terrainBench.preview.ts`: a simulated clock, a settle at the first pose, CPU time by section, the GPU wait, draws, triangles, tile streaming and memory per frame, a summary and a table. _Done when:_ the four paths run headless and a lavapipe baseline (counts only) is in P-017's appendix.
- **WP-1.11b Image checks** (signed off 2026-11-28). Coplanarity (z-fighting), cracks (a magenta clear color showing through the terrain) and popping (frame-to-frame change where the camera barely moves) on the paths' frames. _Done when:_ the three checks run headless on the paths and report per path.
- **WP-1.11c Browser runner and the G14 baseline** (signed off 2026-11-28). The same paths in Chromium (`tools/browser/`), with frame times from `requestAnimationFrame`, GPU timestamp queries where the adapter has them, and the adapter's name. _Done when:_ Niklas has run it on the G14 and the table is in P-017 and in the performance section of `docs/visual-style.md`.

### WP-1.10 Phase exit — done

`npm run check` green, CI green on `main`, every document in step with the code, the open decisions of phase 1 (D-048 to D-050) either decided or explicitly deferred with a phase named, and the sign-off recorded in the decision log.

Prepared 2026-11-28: the documents checked against the code. Every path they cite exists, but one moved in WP-1.11c, now noted, and future folders. An audit of `docs/world-design.md` and Part I of `docs/visual-style.md` against the code's constants corrected fourteen statements: the deepest tile level (9) and the prefetch bubble (level 6), the alignment's level-5 relief, the graph's landmass, archipelago and strait figures and the weather grid's cells at 500 km, the ranges of buildings (12 km) and props (2.5 and 8 km), the triangle budgets of craft and trees, the bridge kit as built, the adaptive render scale in place of pixelation, the UI's system face, no screen-space AO, the trees' scale and tilt, hedge and roadside-row densities, and the quality tiers marked as not built. The debug panel's tree ranges (0.5 and 2 km since the initial import) replaced the forest layer's 600 m and 1.2 km as soon as any View control changed; they now match the layer and the style guide. Phase 2 is numbered (WP-2.9 to WP-2.28) with a proposed run order. D-048 and D-050 are decided; D-049 is deferred to phase 5. Signed off 2026-11-28 with phase 1 (D-092); the run order of phase 2 as proposed (D-091).

## Phase 2: Walkable world — current

A third-person character walks the globe with the day-night cycle, weather and long view distances; low-polygon vegetation, rocks and settlements. Carries the recasting of D-043 (the WP-1.7 inventory, over several packages since D-065), the controls of D-050 and P-019 (D-090), and the small-scale structure of P-016 (D-065 to D-075): railways out, four route classes, settlements at fantasy scale with organic plans, the zone tier, paths and trails, and the first dioramas; and the terrain level of detail of P-017 (D-076 to D-081): a build scheduler and fixes, GPU tile pages, CDLOD, levels 11–12 with GPU detail, micro-relief, GPU placement with trees in place of the near canopy shell, local variation, impostors, horizon culling and the memory governor; and the ground detail of P-022 (D-116 to D-122): a baseline, ruts on roads, a near cover kit, meso relief, the near cover layer and micro detail. Depends on nothing open: D-050 was answered on 2026-11-28 (P-019, D-090).

WP-2.1 to WP-2.8 come from P-016, which holds their design and the figures they cite. At phase 1's exit (WP-1.10, 2026-11-28) the rest of phase 2 took ids after them, so the ids already cited stay valid: the sky of P-018 (WP-2.9, WP-2.10), P-017's terrain packages 2 to 10 (WP-2.11 to WP-2.19), P-019's controls (WP-2.20 to WP-2.27) and the rest of the recasting (WP-2.28); P-022's ground detail came later (WP-2.29 to WP-2.34, D-122). An id names a package; the run order below sets the sequence. It keeps each proposal's own order, puts P-017's local variation before WP-2.8 and the recasting after it, and the sky early, and alternates world, renderer and character work so that each review looks at something the last did not. Niklas approved the run order on 2026-11-28 (D-091) and P-022's places in it on 2026-11-30 (D-122). P-025's openings in the terrain took WP-2.35 to WP-2.37 on 2026-11-30 (D-115): the general openings and the layered ground, and indoor light, after WP-2.14 and before movement tuning; natural caves before the diorama kit.

1. WP-2.1 Railways out
2. WP-2.11 Terrain: one build scheduler and the cheap fixes
3. WP-2.20 Input layer
4. WP-2.21 Ground controller and camera
5. WP-2.22 Free camera
6. WP-2.9 Sky and light
7. WP-2.2 Main and local roads that wind
8. WP-2.29 Ground detail baseline
9. WP-2.30 Ruts and packed ground
10. WP-2.12 GPU tile pages
11. WP-2.3 Settlements at fantasy scale
12. WP-2.31 The near cover kit
13. WP-2.13 CDLOD terrain
14. WP-2.4 Settlement plans from organic cores
15. WP-2.14 Levels 11 and 12 and the GPU detail kernel
16. WP-2.35 Openings for every kind, and the layered ground
17. WP-2.36 Indoor light and the transition
18. WP-2.24 Movement tuning
19. WP-2.23 Flying mount
20. WP-2.5 The zone tier
21. WP-2.15 Micro-relief by terrain type
22. WP-2.32 Meso relief
23. WP-2.6 Footpaths and game trails
24. WP-2.10 Clouds that move with the weather
25. WP-2.16 GPU placement and culling; trees replace the near shell
26. WP-2.33 The near cover layer
27. WP-2.17 Local variation
28. WP-2.34 Micro detail
29. WP-2.37 Natural caves as contained shapes
30. WP-2.38 Natural landmarks: fewer, varied, in place
31. WP-2.7 The diorama grammar and kit
32. WP-2.8 Ambient placement
33. WP-2.28 Lamps and smoke
34. WP-2.18 Impostors for lines and singles
35. WP-2.19 Horizon-map culling and the memory governor
36. WP-2.25 Keybindings, settings and keyboard lock
37. WP-2.26 Swimming
38. WP-2.27 Gamepad

Every terrain package (WP-2.11 to WP-2.19) ends with the benchmark of WP-1.11 and its table in P-017's appendix; every ground-detail package but the kit (WP-2.29, WP-2.30, WP-2.32 to WP-2.34) with the same benchmark and its table in P-022's appendix.

### WP-2.1 Railways out — done

Delete `src/world/graph/railways.ts`, `RailNetwork` and `WorldGraph.railways`; the router classes `mainline` and `mountainRailway`, `NETWORK.Rail` and its alignment tasks; rail corridors in the edits; rail bridges, stations and yards; the rail shading and ballast; the map's rail layers and yards; observer stations at stations; the debug panel's rail items; and their tests and tools. Bump `GENERATOR_VERSION`; update `docs/world-design.md`, `docs/visual-style.md` and the command table in `CLAUDE.md`. D-065.

**Done when:** no source, test or tool names a railway; `npm run check` is green; map and world renders on three seeds show no rails and unchanged roads.

Built 2026-11-28: the graph's railway network, its cost and bridge naming are gone; so are the router classes `mainline` and `mountainRailway` with `NETWORK.Rail` and its alignment tasks, rail corridors and bridges, the settlement planner's rail inputs, rail-yard district, place and site and the ballast ground (district and place codes renumbered), the road shader's ballast, the map's railway layer, rail bridges and yard symbols and the yard shape, the observer's mountain-railway class and the debug panel's toggle, with the tests and tools that named them. `GENERATOR_VERSION` 4. Roads keep their alignments: their wander is keyed by network and line, not by task. The graph maps of seeds 1983, 7 and 3 (`MODES=graph`) differ from before only in the old rail color's pixels; the map's region and city views differ only where a railway's dashed line was. Bridge naming no longer has a "Rail Bridge". In the world view, seed 1983's largest city (Dith) with the network aligned within 25 km (eight roads and, before, a 109 km mainline): the roads align as before, and the city's street plan changes, since its tensor field no longer follows a railway and it has no rail-yard blocks. The benchmark paths, laid out again on generator 4, are unchanged but for the version. Signed off 2026-11-28.

### WP-2.2 Main and local roads that wind

Recast motorway, trunk and secondary as main road and local road, with D-043's in-world names; drop route numbers, keep the names of pass and coast roads. Give every router class ground preference and a seeded wander scaled to its radius, so no road keeps an engineered straight; retune grades and radii (P-016, section 1). Recast surfaces as paved, gravel and dirt, and the bridge kit as stone and timber kinds without tunnels, viaducts or suspension bridges. Map styles per class. D-066.

**Done when:** the map shows two road classes and no numbers; low renders on three seeds show main roads bending with the land; no bridge kind is modern.

Split on 2026-11-30 into three parts, each signed off on its own, since they touch different layers (the graph and the map; the router; the bridge kit); the third was split again the same day, into the world's structures and the renderer's kit:

- **WP-2.2a Two road classes, no numbers — done.** `RoadClass` becomes main road (today's motorway and trunk) and local road (secondary), with D-043's in-world names; route numbers go and the names of pass and coast roads stay; surfaces are paved, gravel and dirt; the map styles both classes. Bumps `GENERATOR_VERSION`. _Done when:_ the map shows two road classes and no numbers, and the world view draws the surfaces.
  Built 2026-11-30: `RoadClass` is main road (the busiest 27% of road length, today's motorway and trunk) and local road; `ROAD_WIDTH` 8 and 5 m. Roads carry a surface (`RoadSurface`): main roads paved in stone setts, local roads gravel, spurs without through traffic dirt; the terrain shades each, the surface code packed above the half-width in the segment tables (`SEGMENT_CODE_STRIDE`). The router's class keys are `main` and `local` with trunk's and secondary's settings; the motorway's went. Routes are only the named pass and coast roads; route numbers are gone, and the map labels roads by name. The map draws main roads in warm brown over pale local roads in the Region band, and main roads alone at the Continent band. The settlements' trunk network of the traffic model is now the hub network. `GENERATOR_VERSION` 5, `ALIGNMENT_VERSION` 4; the benchmark paths are laid out again.

  Niklas's review (2026-11-30, D-100), answered the same day: no asphalt; roads take the soil's color from the climate (brown earth, gray-brown in the cold, ochre dust in dry land, red clay on red rock and in the wet tropics): local roads dirt, main roads packed gravel, cobbles within 1.5 km of a town and 3 km of a city (`COBBLE_RANGE`); the interim street grid of towns without a plan went (their buildings still stand on its blocks until WP-2.4). Signed off 2026-11-30.

- **WP-2.2b Roads that wind — done.** Ground preference and a seeded wander for every router class, scaled to its radius, and retuned grades and radii (P-016, section 1). _Done when:_ low renders on three seeds show main roads bending with the land.
  Built 2026-11-30: main roads climb at most 8% and curve down to 60 m radius, local roads 12% and 20 m (P-016's table); turning is cheaper against cutting and filling (main: grade 4, curve 0.4, earthworks 0.14; local: 3, 0.25, 0.22), and the seeded wander is several times larger (main 70 m over 1.1 km and 350 m over 5 km; local 50 m over 600 m and 250 m over 3.5 km), inside a fifth of each class's curvature. Over whole worlds (`tools/alignment.preview.ts`, which now splits its straightness by class), main roads' share of length on straights over 2 km fell from 36%, 39% and 25% to 0% on seeds 1983, 4 and 7, local roads stayed at 0%, roads grew 1–2% longer against their chords, pieces that needed a fallback class halved, and aligning a world takes as long as before (the record grows by about a quarter). `ALIGNMENT_VERSION` 5.

  Niklas's review (2026-11-30, D-101), answered the same day: loops and V-kinks on local roads came from the wander folding the line where the router had already curved it; the wander now fades where the routed line's radius is under three times the shift. Over seed 1983's world, turns of more than 60° at a point fell to 1.7 per 100 km on local roads and 0.2 on main roads (mountain roads keep their switchbacks, 37.6), with main roads still at 0% on straights over 2 km. Avenues of trees are chosen per 500 m run of road, not per road. Signed off 2026-11-30.

- **WP-2.2c Fewer, older structures — done.** In the world: bridge kinds become stone (arches) and timber, with no truss, viaduct or suspension kinds; viaducts go, so routes descend into valleys instead; tunnels become rarer and shorter, on main roads only (D-100: bridges possible but limited, tunnels as carved passages). Measured over whole worlds with `tools/alignment.preview.ts`; the world view draws the new kinds with today's kit until WP-2.2d. _Done when:_ no bridge or structure kind is modern, and the worlds' viaduct length is zero and their tunnel length a fraction of today's (120–340 km per world on 2026-11-30).
  Built 2026-11-30: `BridgeKind` is timber and stone (`bridgeKind` in `src/world/graph/bridges.ts`): timber for spans up to 25 m, on local roads and where the land at the crossing is wooded (forest density 0.5 or more) or cold (tundra, taiga, alpine meadow, ice), stone otherwise; every bridge is named "… Bridge". The structure code of the viaduct is retired and nothing produces it. Nearly all of the old tunnels (and viaducts) were on pieces forced over ground too steep for any class, which took a main road's structures whatever the road; a forced piece's profile now follows its ground (it climbs over the pass), it tunnels only on a main road, and a main road tunnels under cuts deeper than 50 m (was 40). Over whole worlds (`tools/alignment.preview.ts`, which now reports tunnel counts, the longest tunnel, main roads' deepest fill, deep earthworks and steep grades), seeds 1983, 4 and 7: tunnels 0.05, 1.1 and 4.9 km in 1, 4 and 11 (were 338, 306 and 108 km in 218, 159 and 94, the longest 31 km), the longest 1.3 km; viaducts none (were 238, 192 and 118 km); main roads fill up to 58, 57 and 106 m; 54, 54 and 16 km of road, all of it on forced pieces, are steeper than 31% (none before); routes, straightness, turns and length are unchanged. The world view draws both kinds as today's beam bridge. `GENERATOR_VERSION` 6, `ALIGNMENT_VERSION` 6; the benchmark paths are laid out again.
  Revised 2026-11-30 after Niklas's review (D-102): stone bridges of arches over valleys where a fill would be deeper than about 25 m; rope bridges for local roads over deep gorges; causeways for the middle fills; tunnels where a stretch would climb steeper than about 25%, winding with their route.
  Built (revised) 2026-11-30: `STRUCTURE` is corridor, arches (code 1), tunnel and bridge, with one set of thresholds for every class: arches where a fill would be deeper than 25 m (`ARCH_FILL`), a tunnel where a cut would be deeper than 30 m (`TUNNEL_CUT`, the old limit of forced pieces), causeways for fills from 6 m (`CAUSEWAY_FILL`; the record's design less its ground, `causeways` in `alignments.ts`); forced pieces keep a grade of 25% (`TUNNEL_GRADE`) and tunnel where their ground is steeper. `BridgeKind` gains rope: a local road whose deck stands 20 m or more over the water or ground across at most 150 m, decided on the aligned crossing (which now stores the deck's height over the water) and on valley bridges; stone bridges carry one arch per 25 m of span. Valley bridges (`archSites`) are records the kit can draw, with span, height, arches and a name (`nameArches`: "the Kessar Arches", rope "Kessar Bridge"). The profile is projected back onto its grade bound after the vertical curves, which the moving average had broken by up to 14 points of grade where its samples were uneven. Seeds 1983, 4 and 7: no edit cuts deeper than 30 m or fills deeper than 25 m (were up to 125, 807 and 178 m of fill and 408, 146 and 74 m of cut after the first build); no road on the ground is steeper than 25.2% (54, 54 and 16 km steeper than 31% after the first build); tunnels 221, 164 and 83 of 118, 141 and 45 km, the longest 11.2, 16.0 and 6.7 km; valley bridges 306, 205 and 132 of 101, 129 and 62 km (180, 109 and 44 rope), the longest 4.9, 9.1 and 4.2 km; rope bridges over rivers 2, 1 and 1; causeways 300, 181 and 195 km; routes, straightness, turns and length unchanged. `ALIGNMENT_VERSION` 7; the graph's records are unchanged, so `GENERATOR_VERSION` stays 6 and the benchmark paths stand.

  Signed off 2026-11-30 (Niklas: the choices as proposed; a proposal of his on fantasy-scale bridges and works is coming).

- **WP-2.2d The fantasy bridge kit and causeways — done.** Models for stone bridges of arches (over rivers and over valleys, one arch per `archSpan` of span), timber trestles and rope suspension bridges, and stone facing on causeway fills; the unused truss, brace and column specs go (`src/render/world/infra/bridgeKit.ts`, `src/data/models/`). _Done when:_ model and scene renders show each kind, and a causeway reads as built.
  Built 2026-11-30: `bridgeKit.ts` builds each kind from one entry in `BRIDGE_KIT` and its JSON specs, on frames sheared to the deck's grade (piers and posts plumb). Stone: round arches of warm gray stone with lighter rings and a string course, stout piers with cutwaters over rivers, a setts deck with parapets; over valleys a second tier of arches where the deck stands 1.5 spacings over the ground and a third from 2.5. Timber: braced post bents at most 6 m apart, a plank deck and rails, log cribs at the ends. Rope: a 2.2 m plank deck and hand ropes in a catenary sagging a twelfth of the span, hangers every 3 m, stone landings with pylons. Causeways: the terrain shader faces their fill banks with masonry courses (each road segment's code carries its fill), with no change to heights. One merged mesh per structure: 876 triangles for a three-arch river bridge, about 21,000 for a 1.2 km three-tier valley piece. The truss, brace and column specs went. Previews: `tools/bridges.preview.ts`, `tools/causeway.preview.ts`. Signed off 2026-11-30 (Niklas: the kit looks great).
- **WP-2.2e Carved tunnels.** Portals cut into the rock at both mouths, and interiors that wind with the road: rough-hewn walls and torches. The walker and the cameras keep the terrain's surface for now; a floor inside a tunnel for the one height function is recorded as a question. _Done when:_ a tunnel reads as carved from outside and lit from inside in the renders.
  Built 2026-11-30: `tunnelRecords.ts` reads each run of tunnel points from the alignment record and stands a portal face at each mouth where the road's cutting ends (as far into the corridor edit's round end as the formation still holds the opening's width); `tunnelKit.ts` builds the bore along the design line in chunks of up to 400 m: rough-hewn rings every 3 m (a seeded jitter and swell on a profile 3 m wider than the road, walls of 3.2 m under a flattened arch with its crown at 6 m), a floor of gravel or earth, torches every 12–20 m on alternate walls (spec `tunnel-torch`), and at each mouth a carved portal (spec `tunnel-portal`: headwall, pilasters, voussoir ring, keystone, imposts, cornice) lining the mouth 10 m deep, with a sett apron. `tunnelLayer.ts` builds chunks within 2.5 km of the camera and lights them in their own shader from the torches' places along the run (no real lights) and from the mouths' daylight; flames are emissive. The terrain opens at each mouth: its fragment shader discards ground inside the bore along chords 15 m into the hill (`RoadShading.tunnelHole`), whose segments and per-tile lists ride after the roads' in the road tables' two storage buffers (`TunnelTables`), with a range per terrain mesh, since the fragment stage is at WebGPU's eight; the depth pre-pass opens them too. Trees, cover and buildings keep off the portals. Figures: a 27 m local tunnel 780 triangles in one chunk (two draw calls), a 480 m main tunnel 5,500 in two, an 8.4 km tunnel 87,000 in 21 (10–11 per meter, about 4,200 a chunk). The walker and the cameras keep the terrain's surface (D-103 open). Preview: `tools/tunnels.preview.ts`; tests `tests/tunnels.test.ts`, `tests/gpu/tunnelHole.test.ts`. No world change: `GENERATOR_VERSION` and `ALIGNMENT_VERSION` stay.

  Revised 2026-11-30 after Niklas's review (D-104: he could hardly find a tunnel, and the one he found had a malformed entrance). **Places** (widened the same day on Niklas's answer): a registry of the world's sightseeing places (`src/app/places.ts`, each kind a `PlaceSource` in `PLACE_SOURCES`: tunnel portals; valley, stone, rope and timber bridges; the graph's natural wonders, from their observer stations; named features with a position; cities and towns), each with a name, a position, a view that frames it, a short line and a walk's start before it. The places list (`placesPanel.ts`, L or the debug panel's Places) filters by kind and jumps the free camera to a clicked place, with Nearest and Next; the start screen holds the same list and starts the walk in front of a clicked place, facing it; `?goto=<kind>[:n]`, an index or a name jumps at load. A portal is seen from the road up to 40 m out, within 20° of the mouth's axis and short of the next structure, 4.5 m up; `VIEWS=portal` (`PORTAL=n`) in `tools/render.preview.ts` frames the same pose. The landscape spots of `tools/landscapeSpots.ts` are left out: a tool finds them from the tiles, not from what the app holds. **Entrances:** on seed 1983 two in five portals stood under ground 2–30 m over their floor: corridor edits of one priority average, and a switchback's leg, a road close by or the mouth of a tunnel facing it lifted the ground before the face. Each mouth is now graded by a mouth corridor over every class (`MOUTH`, `tunnelMouths` in `alignments.ts`), halfway at most to a mouth facing it, its bank short of other mouths (403 of 408 portals within half a meter of their floor); and since the terrain's finest mesh has 24 m between vertices and cannot draw a cutting a dozen meters wide, each portal stands at the end of a walled cutting: the last 20 m of road paved between dressed stone walls as high as the cutting is deep (up to the headwall's 8.3 m), the terrain opened between them from just over the floor to 40 m over the walls (`CUTTING` in `tunnelRecords.ts`); the portal's jambs stand a meter into the ground; tunnels parted by a cutting of at most 40 m deeper than 15 m are joined (`joinTunnels`). **Steep tunnels:** inside a tunnel the profile may climb at 25% (`steepTunnelProfile`); seed 1983: 204 tunnels of 100.0 km (221 of 118.3 km before), the longest 11.15 km, the steepest 25.2%, 84 km steeper than 12%; roads on the ground unchanged in grade. `ALIGNMENT_VERSION` 8. A 27 m tunnel with its two cuttings is 1,130 triangles (was 780).

  Signed off 2026-11-30 (Niklas: the tunnels look as imagined). Left open: some entrances still do not meet the terrain (holes, gaps, road and portal out of line) and interiors are too bright in places; both are in `TODO.md`'s known gaps.

Split on 2026-11-30, before WP-2.2d started: the tunnels need geometry of their own (a winding bore) where the bridges reuse the kit's parts.

### WP-2.3 Settlements at fantasy scale

Pre-industrial population figures and kinds (city, town, village, hamlet); hamlets in the graph; the densities of D-067; local roads linking villages and hamlets to each other and to main roads; map labels by kind. Keep the density measurement of P-016 as a tool under `tools/`. Bump `GENERATOR_VERSION`. D-067.

**Done when:** the tool reports D-067's targets within ±25% on five seeds; the coarse pass stays under twice today's 9–11 s; every settled zone holds a village.

Built 2026-12-01, signed off 2026-12-01 (D-140 to D-142 as recommended): the graph's settlements are cities above 10,000 people, towns of 1,000–10,000, villages of 100–1,000 and hamlets under 100 (`settlementKind`), as densities of the habitability-weighted land (`SETTLEMENT_TUNING`, `src/world/graph/settlements.ts`): towns and cities by weighted sampling on coarse-cell centers, ports first, 20 km apart; villages 7 km apart on cell centers; hamlets on a finer lattice inside the cells, 2 km apart; a hamlet with no village, town or city within 12 km over its own land becomes a village (its parish). Populations by rank within each kind; the list is ordered by population, so by kind. Farmsteads stay in the zone tier (D-069). Roads aligned with the world link the towns, cities and villages of 650 people and up (`roadStart`); the smaller villages and the hamlets have tracks, straight local roads as topology (`WorldGraph.tracks`, `tracks.ts`), drawn on the map and not yet in the world view (D-140). Given the graph's settlements, the zones merge a zone whose settlements are all hamlets into a neighbor (D-141). The map draws tracks as thin dashed lines, a hamlet glyph, labels by kind with hamlets named only near the floor, and dimmer hamlet lights; the world view, the city layer and its plans skip hamlets (D-142); bridges are named after villages and larger. `tools/density.preview.ts` keeps P-016's measurement (P-016, appendix). On seeds 1983, 4, 7, 3 and 42: 6 cities, 54–64 towns, 2,535–2,876 villages and 10,146–11,762 hamlets, all inside D-067's ranges; every settled zone holds a village (the parishes alone leave 20–31 a world, which the merge takes up); the coarse pass takes 3.0–3.5 s against 2.7–3.3 s before on the cloud container (median of three runs), the settlements' placement 0.2–0.4 s of it. `GENERATOR_VERSION` 7. The benchmark paths are laid out again: summit, gorge and glide are unchanged but for the version; the walk and the ground path start from another village (the old one's index and place are gone), 250 m from the forest's edge on a heading of 180° (was 350 m and 0°), so their next runs start a new series.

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

### WP-2.9 Sky and light — done

P-018, options 2 and 3 (D-089). The sun's angular radius to 0.8° with its halo and limb darkening scaled with it, the moon likewise; a sky study tool that renders a sweep of sun elevations from −6° to +10° under clear, fair, high-cloud and broken-cumulus presets, toward the sun and away from it, on a few seeds and latitudes; with it, a golden hour, afterglow and the Earth's-shadow band, through the aerosol density and asymmetry, the grade at low sun and the clouds' color at low sun. Visual-style Part I gains the targets.

**Done when:** Niklas signs off the look on the study's sweeps, and the style guide states the targets.

Split on 2026-11-29 into two parts, each signed off on its own, since the tuning needs Niklas's eye on the sweeps first:

- **WP-2.9a The larger sun and the study — done.** The sun's and the moon's angular radius to 0.8°, the halo and the limb scaled with them, and the sky study tool with its baseline sweeps. _Done when:_ the sweeps render on two seeds and two latitudes, and Niklas has marked which situations to tune toward.
  Built 2026-11-29: `SUN_ANGULAR_RADIUS` and `MOON_ANGULAR_RADIUS` are 0.8° (`src/render/world/atmosphere/skyView.ts`); the limb darkening and the disk's edge are in disk radii, and the bloom's halo grows with the disk. The render preview's `VIEWS=study` renders the tower toward the sun and away at the evening elevations of `STUDY_ELEVATIONS` (10° to −6°) under `STUDY_WEATHER` (clear, fair, high cloud, broken) and composes `tools/out/sky-study-<seed>-lat<n>.png`, labeled in a small pixel font (`tools/sheet.ts`). The study stands at the most populous settlement whose ground from west-southwest to west-northwest stays under its 30 m eye out to 60 km, so the sun sets to the true horizon (`STUDY_LAT` keeps the search near a latitude); a 64-view sheet takes about three minutes on lavapipe once the world is cached.

  Niklas tried it on 2026-11-30: it looks good. Two fixes the same day: the points of light a settlement draws on the ground stood out at dusk as glowing disks in open grass near the camera (they stand for its lamps from afar) and now fade in between 2 and 6 km; and a click on the debug panel no longer takes the keyboard from the game (a press on the view takes the focus back, the panel lets go of a control once it changes, and only text fields hold the keys). Signed off 2026-11-30; D-098 asks what WP-2.9b tunes toward.

  Niklas then saw slivers of light dance on distant ground at sunset (2026-11-30). The renders could not reproduce them, and the pre-pass did not change them there; his frames show them on snow patches in twilight, where the sparkle's gain of 10 made full points out of the tenth of the sun left in a shadow's soft edge. Snow sparkle and the micro-facet glints now need full sun (the terrain's shadow factor above 0.9), and `?off=` in the app's URL switches layers off by the benchmark's names (`?off=prepass,shine`) to bisect such things in the browser. Two weather presets serve it and the app's menus: _broken cloud_ (heaps over 70% of the sky at 1,600 m) and _high cloud_ (altocumulus at 4.5 km over clear low air; the study adds the cirrus sheet in full). The tower views (`golden`, `sunrise`, the twilight and moonlit views, the study) stand at the largest settlement's edge again: the import had lost the branch that gave them a station, and they failed.

- **WP-2.9b Golden hour, afterglow, the Earth's shadow — done.** The tuning of the aerosol, the grade and the clouds at low sun against the baseline, and the targets in the style guide. _Done when:_ as the package's.

  Built 2026-11-30 against D-098's targets: light on surfaces and in the clouds crosses half of Earth's air path near the horizon (`AtmosphereNodes.earthPath`, 0.5: the transmittance raised to one plus half of Earth's air mass over this planet's less one, up to 2.3 at the horizon), so clouds turn orange to red from 0° to −4° and peaks take an alpenglow; the sky's own scattering keeps the planet's path (with it the whole sky went violet). The planet's shadow edge in the sky is about five suns wide (`SKY_PENUMBRA` 0.03, in the shader and the CPU reference), which softens the Earth's-shadow band. The golden grade band is a step warmer (gain 1.10, 1.00, 0.85; saturation 1.12). The render preview takes `EARTH_PATH`, `PENUMBRA` and `OZONE`. Short of the targets: high cloud right around the set sun stays white; clouds away from the sun go pink from about +6° in the tropics and stay pink to −6° at 32° S; the band stays a saturated blue at −6°, since less ozone turns twilight olive. The style guide states the targets and the gap.

  Niklas (2026-11-30): the clouds look great; signed off with the gaps above left for later. He also traced the remaining holes in distant tiles to the depth pre-pass (`?prepass=0` cured them): it is off by default (D-099).

### WP-2.10 Clouds that move with the weather

P-018, option 5 (D-089). The cloud shape noise advected with the weather model's wind at cloud level in place of the band's fixed wind; the weather texture and the march's drift follow.

**Done when:** a time-lapse render shows heaps swinging round a passing low and racing in a storm, with no jump where the wind changes.

### WP-2.11 Terrain: one build scheduler and the cheap fixes — done

P-017, package 2. First a benchmark option that switches layers off for a run (`OFF=cover`, and the other layers), to split the scene pass whose cost the G14 run traced to the ground near the camera (WP-1.11c); then a single main-thread budget shared by terrain, trees, cover and props; single-sided terrain; a per-node error from the data; the canopy shell's z-fighting fix; the depth pre-pass trial.

**Done when:** the layer runs say what the near ground costs, the benchmark's frames over 33 ms fall by half, the coplanarity check reports zero, and the renders show no other visual change.

Split on 2026-11-28 into two parts, each signed off on its own, since both need a run on the G14 to judge:

- **WP-2.11a The layer switch and the shell's fix.** `OFF=cover,trees,…` in the headless runner, `?benchOff=` in the browser and `OFF` in `npm run bench` switch layers off for a run (`BENCH_LAYERS` in `src/app/bench/benchStats.ts`: terrain, shell, trees, cover, props, buildings, bridges, roads, clouds, post); the canopy shell is cut wherever it would lie on the ground (P-017's case 1). _Done when:_ the coplanarity check reports zero on the gorge and on the walk with a short shell range, renders show no other change, and Niklas has the G14 layer runs that split the scene pass. Built 2026-11-28: the check reports zero on both (P-017, appendix), the forest renders differ only by a few distant pixels in the fade band; `tools/checkViews.ts` fixed on the way (it asked for level-7 tiles, gone since WP-1.6). Handed over for the G14 layer runs. Niklas ran them on 2026-11-29 (P-017, appendix): the terrain's own surface is 19 of the walk's 30 ms of GPU time and 34 of the gorge's 46; the shell 2 and 8 to 10; cover and trees little. WP-2.11b leads with the terrain's fragment cost (D-093). Signed off 2026-11-29.
- **WP-2.11b The terrain's fragment cost, then the cheap fixes** (D-093). The depth pre-pass trial; the terrain shader taken apart by switches (roads, rivers, lights, water, facets) and run on the G14; the cheapest changes those runs point to; single-sided terrain and a per-node error from the data; then the shared main-thread budget for terrain, trees, cover and props, against the streaming hitches. _Done when:_ the walk's and the gorge's GPU time falls clearly on the G14, their frames over 33 ms fall by half, and the renders show no other visual change. In progress 2026-11-29: switches for the terrain shader's parts (rivers, lights, surface, shine) and the trials `order` and `prepass` (both render the same image as before); the terrain drawn single-sided, its skirts in both windings (four views render identically); measured on the G14 the same day (P-017, appendix): roads and rivers were the cost, the land's look was not, and the pre-pass cut 26 to 28%. Since then: segment lists at every level from 3 to 8 (a far river the old level-3 list's cap of 160 chords had dropped now shows in the `mixed` view; chords longer than a tile are now listed on every tile they cross), and the pre-pass on by default. The G14 run of the new base (P-017, appendix): GPU time 7.5 ms on the walk (19.8 at the split's base, 28.0 in WP-1.11c) and 9.5 on the gorge (32.5, 44.1); frames over 33 ms from 1,603 to 4 on the walk and 923 to 19 on the gorge. The single main-thread budget and the per-node error were not built; they move to WP-2.12 and WP-2.13 (D-094). Signed off 2026-11-29.

### WP-2.12 GPU tile pages

P-017, package 3: the synthesizer writes into a page pool; a kernel derives slope, coast distance and forest edge density; data tiles stop going to the CPU except for the CPU twin's patches.

Also, from WP-2.11 (D-094): one main-thread build budget shared by terrain, trees, cover and props, against streaming hitches such as the summit's 268 ms frame.

**Done when:** the current meshes read their attributes from pages, readback per tile is gone, the shared budget is in place, and the GPU tests pass.

Split on 2026-11-30 into three parts, each handed over on its own, since the budget is independent of the pages and the pages are worth a review before the meshes move onto them:

- **WP-2.12a One main-thread build budget** (D-094). A scheduler in `src/render/common/` that the terrain, trees, ground cover, props and buildings share each frame in place of their own budgets (8, 4 + 2, 3, 4 and 4 ms, each with at least one item per frame): one budget for all of them, each layer's cost per item learned as it goes so an item that would overrun is not started, and one guaranteed item per frame across all layers, handed round in turn, so none starves. _Done when:_ the layers build under the one budget, unit tests cover the scheduler's rules (budget, estimate, turn, no starvation), the renders show no change, and the debug panel shows the budget and each layer's share. Built 2026-11-30: `BuildScheduler` (`src/render/common/buildScheduler.ts`) with the rules above; the world view owns one (`WorldScene.builds`) and hands it to the six layers (the trees' sorting counts as a layer of its own), and a layer used alone (tests, tools) keeps a budget of its own with the same rules. The budget is 8 ms (D-131 asks what it should be); the debug panel has _Build budget_ under Terrain tiles and a _Builds_ line under Status, and the benchmark records each frame's build time (`builds`). `tests/buildScheduler.test.ts` covers the budget, the learned cost, the guarantee across layers, its turn, the reserve and the accounting. Renders of seed 1983 without grain (`GRAIN=0`; grain and dither follow the frame count, which a faster load changes), eleven views (`mixed`, `conifer`, `range`, `dusk`, `beach`, `hover`, `treeline`, `shore`, `lake`, `alpine`, `town`), match the package's base pixel for pixel but for `dusk`, where 1,998 pixels in one patch of distant lights near the horizon differ (399 by more than 2%): the render preview gave the settlements their own 6 ms before and the shared 10 s now, and a settlement's lights are rebuilt within the budget without counting as pending, so the old run settled with some not yet rebuilt. Not measured on the G14: whether the summit's 268 ms frame is gone.
- **WP-2.12b The page pool and the derived kernel.** The synthesizer can write a batch into pages of a GPU pool instead of reading it back; a second kernel derives, per sample of each page, the slope, the coast distance (with lake shores) and the forest edge density the meshes read, and a summary per page (height range, per quadrant, and forest) for the selection. No change in the image yet. _Done when:_ GPU tests show the pages agree with what `buildTileMesh` computes on the CPU from read-back data, within float rounding. Built 2026-11-30: `TilePagePool` (`src/world/gpu/tilePages.ts`) holds pages in one GPU buffer, 4,225 entries of 32 bytes (135 KB) per page against 545 KB per data tile on the CPU; `TileSynthesizer.synthesize` takes a batch of requests, each with a page or none and whether the CPU reads it, writes the pages and their summaries and reads back only the tiles the CPU asked for (`generate` still reads back everything, for the alignment, the map and the tools). The page kernel derives at each vertex, from the full-resolution samples around it, the displayed surface's slope, the coast distance with lake shores (and the marsh pools' exception) and the forest edge density, as `buildTileMesh` does; the summary kernel gives the displayed height range over the page and over each quadrant and the densest forest on land. `tests/gpu/tilePages.test.ts` compares pages with `buildTileMesh` at every vertex of five tiles on levels 0 to 6 (the main continent, its coast at levels 5 and 6, a lake's shore) and their parents: heights, lake levels, materials and edge densities agree exactly; slopes and coast distances to 10⁻³ of their size (float32 directions against float64); a child mesh's height range is its summary's joined with its parent's quadrant. Nothing draws from the pages yet, so the image is unchanged.
- **WP-2.12c Meshes from pages; readback only for the CPU twin's patches.** A kernel writes each mesh's data attributes from its own page and its parent's; only the summary comes back. Data tiles still come to the CPU where the CPU reads them: the layers that place trees, cover, props and buildings, the mountain shadows, the cameras' ground, and meshes the GPU cannot build until WP-2.14 (levels above 6 with render detail, tiles with edits, the debug views). _Done when:_ renders of seed 1983 match those before the package, the GPU tests pass, and the timings show what no longer comes back. Built 2026-11-30: `TileMeshKernel` (`src/render/common/terrain/meshKernel.ts`) writes a mesh's data (17 floats per vertex, interleaved: the `surface` vec4, `canopyEdge`, `parentDisp`, `slope`, `color`, `landform`) from its tile's page and its parent's into a vertex buffer of its own, which three binds as the attribute's buffer (`src/render/common/adoptBuffer.ts`); the CPU builds the geometry alone (`buildTileGeometry`: positions, up vectors, the morph's base, and the global cell each vertex's zone shift reads, D-132), and meshes built on the CPU upload the same interleaved layout (`packTileVertices`), so every tile mesh has four vertex buffers instead of eight. A mesh's height range and whether it gets a canopy shell come from the page summaries. The terrain's loader asks one synthesis per tile for a page, for CPU data or both, and pages live in a pool of 512 (69 MB; `PAGE_CAPACITY`), evicted least recently used. `?pages=0` in the app and `PAGES=0` in the render preview build every mesh on the CPU as before. `tests/gpu/tilePages.test.ts` compares the kernel's output with `packTileVertices(buildTileMesh(…))` on five tiles of levels 0 to 6 with the zones' shift: heights, lake depths, forest, edge densities and landform exactly, colors to 2 × 10⁻³, slopes, coast distances and morph targets to 10⁻³ of their size, and the geometry bit for bit. Renders of seed 1983 (`GRAIN=0`, the same eleven views, `tools/out/wp212-after/` against `tools/out/wp212-before/`): with pages and without (`tools/out/wp212-after-pages0/`) the images differ in 0 to 10 pixels per view (`range` 5, at most 22 of 255 in one 7 × 3 sliver; `mixed` 7, `dusk` 10, `beach` 6, the rest none), float32 against float64 in slopes and morph targets. Over the eleven views in one run, 366 meshes came from pages and 248 from the CPU (levels 7 to 9, and tiles with roads), and of 600 tiles synthesized 272 stayed on the GPU and 328 came back (for the CPU's own reading: trees, cover, props, buildings, the cameras and the mountain shadows). The world map, the road alignment and the tools still read back whole tiles (`generate`). The headless benchmark on the summit and the glide (P-017, appendix): CPU data tiles 96 → 50 and 64 → 19, the rest held as pages; the six tiles the summit's turn makes stay on the GPU; draws and triangles unchanged. Not verified: the browser (the cloud container cannot run the app; the G14 run would show the frame times and the Builds line), the depth pre-pass with paged meshes (off by default, D-099), and `tools/timings.preview.ts`, which times world generation and is not touched by the package.

Signed off 2026-12-01 (Niklas; D-131 and D-132 decided as recommended). Not yet seen on the G14: the summit's hitch and the Builds line.

### WP-2.13 CDLOD terrain

P-017, package 4: one shared grid, instanced; height fetch and distance morph in the vertex shader; a restricted quadtree; per-instance storage; one draw for terrain and one for the shell; no skirts.

Also, from WP-2.11 (D-094): a per-node error from the data in place of the fixed 5% of the spacing.

**Done when:** the benchmark's crack check reports zero, the popping metric is under its threshold, and the faceted look matches the baseline renders.

Split on 2026-12-01 into four parts, in this order, each leaving the app working and handed over on its own. The selection and the drawing are reviewed apart: the first two change no drawing beyond the zone edges and the error's refinement, the third changes how the terrain is drawn and keeps today's meshes behind a switch, and the fourth measures the whole against the baseline taken before the first.

- **WP-2.13a Integer zone cells and the per-node error** (D-132, D-094). A vertex's zone cell from its integer face coordinates, the cell at or above an edge exactly, on the CPU's mesh path and in the mesh kernel alike; the CPU no longer projects every vertex of a paged mesh for it (`zoneCellOf` in `buildTileGeometry`), and the kernel no longer takes a cell per vertex from the CPU. The page summary carries the node's geometric error from its data: the largest vertical distance between the mesh and the full-resolution samples its page was made from; a mesh built on the CPU computes the same from its own surface. The selection takes the larger of the fixed error and the data's, and bounds a node's error by half its parent's, so the error halves at least once per level (the morph of WP-2.13b needs that). Files: `src/render/common/zoneLook.ts`, `src/render/common/terrain/meshKernel.ts`, `tileMesh.ts`, `quadtree.ts`, `src/world/gpu/tilePages.ts`, the terrain renderer, `tests/gpu/tilePages.test.ts`, unit tests. _Done when:_ GPU tests show the kernel and the CPU take the same cell at every vertex and the summary's error matches the CPU's; renders before and after differ only at zone edges and where the data's error refines; the triangles drawn on the benchmark's paths say what the refinement costs. Built 2026-12-01, in review: `zoneCellOfSample` (`src/render/common/zoneLook.ts`) takes the cell from a vertex's face sample index, in float64 on the CPU and in unsigned integers in the kernel, and `buildTileGeometry` lost its cells and the kernel its per-mesh upload; the page summary's `error` and its CPU twin `dataTileError` (`src/world/gpu/tilePages.ts`); `reliefError` (`quadtree.ts`) takes the largest of the fixed share, `dataErrorScale` times the data's error and half the parent's, so the data only refines (the cap at half the parent's that this entry first planned left nothing to refine, since a whole face's data barely exceeds the fixed share, and the morph of WP-2.13b does not need it). The data's error is about ten times the fixed share at the median node on seed 1983 and up to 60 times on rough level-6 tiles; `dataErrorScale` is 0.05, so the roughest quarter refines (D-144 asks how much should count; `?nodeError=` and `NODE_ERROR=` set it). `tests/gpu/tilePages.test.ts` checks the summary's error against the CPU's on three tiles (within 10⁻⁴ of its size) and, through the colors, the kernel's cells against the CPU's at every vertex of five tiles; `tests/zones.test.ts` checks the integer cell against the projection off the cells' edges and the cell taken on an edge. Renders of seed 1983 (`GRAIN=0`, the eleven views): with the data's error off (`NODE_ERROR=0`, `tools/out/wp213a-ne0/`) they differ from the baseline (`tools/out/wp213-before/`) only at zone edges, in 0 to 2,959 pixels per view, 13 at most by more than 2% but for `shore`'s 53 (a few faces by up to 12 of 255; `tools/out/wp213/zone-*.png`); with it (`tools/out/wp213a/`), `alpine` changes in 84,844 pixels (its mountain drawn from 25 tiles instead of 20, the deepest level 8 instead of 7), `conifer` in 5,291 (24 tiles instead of 19) and `mixed` in 1,542, the rest not at all. Over the eleven views 237 tiles are drawn instead of 226. The benchmark's triangles with the error are measured with WP-2.13d.
- **WP-2.13b The restricted quadtree and its morph.** A cut through the quadtree kept from frame to frame (`src/render/common/terrain/lodCut.ts`, pure TypeScript): every node's eight neighbors lie within one level of it; a node splits only when its children are ready, its morph is complete and so is that of its neighbors of the same level; four children merge back only once their morph has returned to zero and no finer node touches them; each node's morph follows its parent's screen-space error at a bounded rate (at once off screen and in still views); and every node carries a morph per edge and per corner, so that a vertex two nodes share moves alike in both, a finer node's edge lies on its coarser neighbor's, and no split or merge moves a point of the surface. Not yet drawn. _Done when:_ unit tests over camera flights show the balance on every frame, every shared vertex in the same place from all its nodes on a synthetic float64 surface (edges, corners, a face seam), no point of the surface jumping between frames, and the gating rules; the app is unchanged. Built 2026-12-01, in review: `LodCut` (`src/render/common/terrain/lodCut.ts`) as above, with the morph's target from the parent's screen-space error as before and its rate 3 per second in view (`MORPH_RATE`); out of view a node's error counts half (`OFFSCREEN_SSE`), so the cut is a level coarser behind the camera and a turn refines it by the morph, not at once; a still view (no time passing) runs the rounds of splits and merges in one call until nothing more is ready, so a jump of the camera lands on its cut. An odd vertex on a leaf's edge morphs toward the end of its edge whose index along it is a multiple of four (`morphSources`), not the midpoint: at morph 0 the leaf's edge then lies on its coarser neighbor's vertices, with no T-junction, and the end is the same from both sides of a face seam. The per-vertex morph by distance of CDLOD proper is not used: it needs each level's range to be about twice a node's size, and the selection's ranges are under half of a 64-segment node's (D-145). `tests/lodCut.test.ts` flies across the seam of faces 4 and 0 down to level 9 and checks, on every tenth frame now and with the previous frame's morphs, the balance, each edge's coarser flag against the leaves themselves, and every point two leaves share in the same place within 10⁻⁶ m (more than 10,000 points); flies down to 300 m and up again over face 2 through splits and merges, casting 256 rays at the drawn surface each frame and finding none moved by more than the morph rate allows; and checks that nothing splits before its children are ready.
- **WP-2.13c One shared grid, instanced.** One 65 × 65 grid without skirts, drawn instanced from the cut of WP-2.13b: per-instance data in a storage buffer (the tile key, its slot, the float64 positions of its anchors minus the eye written as float32, the morph of the node, its edges and its corners, its river, road, tunnel and light ranges, the waves' origin); per-vertex data in one pool of mesh slots on the GPU, which the mesh kernel writes from pages and into which meshes still built on the CPU (levels 7 to 9, tiles with edits, the debug views; WP-2.14 moves them) upload theirs; positions computed in the vertex shader from the tile key, relative to anchors that every node sharing a vertex agrees on, so shared vertices are bit for bit the same; one draw for the terrain, one for the canopy shell, one for the depth pre-pass. `?cdlod=0` in the app and `CDLOD=0` in the render preview and the benchmark draw today's meshes until sign-off; `?skirts=1` hangs a short skirt as a debug aid. _Done when:_ renders of seed 1983 keep the baseline's faceted look (pixel counts per view against `tools/out/wp213-before/`), the GPU tests pass, and the terrain and the shell take one draw each. Built 2026-12-01, in review: the terrain renderer draws the cut (`updateCut`) with three instanced meshes of one grid (`cutIndex`, no skirts), each instance six vec4s (tile key; slot and morph; edge morphs; corner morphs; river, road, tunnel and light ranges); the slot pool of 512 × 270 KB (`CUT_SLOTS`, D-146) holds 16 floats per vertex (`CUT_LAYOUT`: the displayed heights, own and parent's, in place of the morph's displacement), written by the mesh kernel in its new layout or uploaded from `packCutVertices`; each face's anchor (`faceFrames`) is a float32 face point near the eye, its position minus the eye written per frame, and the vertex shader (`cutInputs` in `src/render/world/terrain/terrainInputs.ts`) adds a vertex's offset from it (`cutLocal`, precise to about 10⁻⁶ of the offset in float32) and its height, computing a vertex on a face's edge on the lowest-numbered face it lies on (`seamTable`). The materials read a tile through one interface (`TerrainInputs`: the meshes' attributes and per-object uniforms, or the shared grid's storage), so the ground, the canopy shell and the depth pre-pass are the same code on both paths; the range and morph varyings are packed into two flat vec4s, since a pipeline has 16 locations between its stages. `?cdlod=0` and `CDLOD=0` draw the meshes, which render as before to the pixel (`tools/out/wp213-after-cdlod0/` against `tools/out/wp213a/`: one pixel in `beach`, by 1 of 255). `tests/gpu/cutShader.test.ts` runs the vertex functions on the GPU against `morphSources` and `vertexMorph` at every vertex of four tiles and checks that a seam's shared vertices come out as the same face point from both sides (it caught a diagonal vertex taking its morph target along a row, which drew the town's ground as a field of spikes); `tests/gpu/cutTerrain.test.ts` draws the world view both ways (under 2% of pixels apart from orbit, under 10% from 3 km); `tests/cutGrid.test.ts` checks the seam table, the float32 offset and the grid's winding. Renders of seed 1983 (`GRAIN=0`, the eleven views, `tools/out/wp213-after/`) against the baseline: `hover` 143 pixels by up to 3 of 255, `treeline` 87, `range` 1,381, `lake` 2,377, `shore` 3,938, `conifer` 14,483, `dusk` 43,776, `beach` 69,187, `mixed` 91,218, `town` 100,629, `alpine` 176,196 (against WP-2.13a's meshes, `alpine` 94,276). The faces keep their size and shading where the cut draws the level the meshes drew; most of the difference is ground drawn a level finer: the restricted quadtree draws 334 tiles over the eleven views where the meshes drew 237 (226 before WP-2.13a), since a coarse tile next to a tile two levels finer must split, and with them the faces' shades, which hash per face, change. The terrain takes one draw and the shell one, where the meshes took one per tile and one per forested tile.
- **WP-2.13d The checks and the measurements.** The crack check on the drawn terrain without skirts; a T-junction check of every drawn edge against its neighbor (levels within one, the edge and corner morphs that keep it closed); the pop check with the morph's own step taken out (the current cut drawn with the previous frame's morphs); the benchmark on the four paths at the baseline's settings; the depth pre-pass measured again (D-099); the documents. _Done when:_ the crack and T-junction checks report zero and the pop metric is under its threshold on the four paths, the faceted look matches the baseline renders, and P-017's appendix holds the numbers.

### WP-2.14 Levels 11 and 12 and the GPU detail kernel

P-017, package 5: `MAX_TILE_LEVEL` to 12; render detail and edits in WGSL with a CPU twin, and a test bounding their difference at a centimeter.

**Done when:** the walker stands on 3 m facets, its feet and the drawn surface agree within the test's bound, and the frame budget holds.

### WP-2.15 Micro-relief by terrain type

P-017, package 6: hillocks on soft ground first, then the other kinds one at a time, each with renders (`hover`, `skid`, a gorge rim, a moraine) and the style guide updated in the same commit.

**Done when:** Niklas signs off the look on the renders.

### WP-2.16 GPU placement and culling; trees replace the near shell

P-017, package 7 (D-081): compute placement of cover and trees into instance buffers, indirect draws, GPU frustum and distance culling; CPU records only for items with colliders; whole trees to about 1.5 km and the shell beyond them only.

**Done when:** the same seed places the same items as the CPU did (a comparison test), the layers' main-thread time is under 0.5 ms, and the walk path through closed forest holds the frame budget.

### WP-2.17 Local variation

P-017, package 8: patches with character, color patches, clustered scatter, mossy and buried boulders and wear masks (the dense grass carpet near the camera moved to WP-2.33, D-118), with renders of two meadows a kilometer apart. WP-2.7 and WP-2.8 stand on this ground.

**Done when:** Niklas signs off the look, and the walk path holds the frame budget.

### WP-2.18 Impostors for lines and singles

P-017, package 9: an atlas built at startup from the tree specs; impostors from 1.2 to 4 km with a cross-fade.

**Done when:** hedgerows and landmark trees read at 4 km in the `range` and summit views with no popping at the cross-fade.

### WP-2.19 Horizon-map culling and the memory governor

P-017, package 10: occlusion of nodes under the horizon map; page pool and instance budgets by quality tier, stepped by the quality governor after the atmosphere.

**Done when:** the gorge path draws at least 30% fewer nodes and memory stays inside P-017's table at every tier.

### WP-2.20 Input layer — done

P-019, package 1 (D-090): an action map with contexts, keyboard and mouse handling, pointer lock only while a drag lasts, blur handling; input sampled each frame into an intent that a fixed-timestep controller consumes.

**Done when:** switching windows mid-movement leaves no stuck keys, and input handling has no measurable effect on the frame rate.

Built 2026-11-29: `src/app/input/`: `actions.ts` (named actions with D-090's bindings, two per action, and the contexts they are live in), `inputManager.ts` (keys by physical code; Shift toggles run, run by default; Num Lock and Mouse 4 toggle autorun; a press is a click under 4 px of motion, else a drag; the pointer lock is taken on a left or right press, raw where the browser offers it, and given back with the last button; spikes over 300 px dropped; the context menu and Mouse 4 and 5's navigation kept off the view; blur, a hidden page or a lost lock release every key and button) and `fixedStep.ts` (120 steps a second, the pose drawn between the last two). The walker takes the intent: W S move, A D sidestep, Q E and the arrows turn, left drag orbits the chase camera, right drag turns the walker and pitches the camera, both buttons move forward, the wheel zooms; F9 (and V, until the keybinding dialog) switches to the free camera, M to the map. The free camera and the map keep their own input until WP-2.22. Tests: `tests/input.test.ts`, `tests/walker.test.ts`. The walker's speeds stay as they were until WP-2.24.

Niklas tried it on 2026-11-29. Large gaps in the terrain came from WP-2.11b's depth pre-pass alone (bisected with URL switches): it is off by default again (`?prepass=1`), and its depth copy now runs the shaded pass's own vertex code and is pushed back by enough to cover the rounding of large coordinates (`?prepassPush=` scales it); single-sided terrain stays on (`?singleSided=0`). His notes on the walk, answered the same day: the chase camera stays fixed behind the walker (no rotation lag, `rigid`), mouse up looks up, the ground pulls the camera in toward the walker instead of lifting it so the view can always look up (`pullIn`), an orbit stays until the walker moves and then eases back behind, and a right drag first swings the walker to where the camera looks. The camera orbits the head (1.62 m), not the chest. Niklas confirmed the pre-pass's fix, and it is on by default again (`?prepass=0`). Signed off 2026-11-29.

### WP-2.21 Ground controller and camera — done

P-019, package 2: a kinematic capsule, orbit, mouselook, zoom, terrain collision and follow modes, with the bindings of D-090.

**Done when:** dragging through several full turns with either button never reaches the screen edge or shows the cursor, and the camera never ends up inside terrain, gorges included.

Built 2026-11-29: the ground controller `src/game/character/controller.ts`, headless (D-083), on the ground functions the app gives it (Rule 12): moves along great circles with the heading carried along, backpedals at 55% of the speed, steps up rises under 0.35 m, refuses climbs steeper than 50° over 0.6 m ahead and water deeper than 0.6 m, follows the ground down 0.3 m a step and falls beyond, jumps to 1.5 m with a fifth of its ground acceleration in the air, and holds where the ground is not yet known. The app's walker is its thin side (input, interpolated drawing, the camera's target). The chase camera (with WP-2.20's changes): fixed behind the walker, orbiting the head, pulled in by the ground at once and easing back out over a few tenths of a second, zoom from 2 to 25 m on a quick spring; the debug panel's _Camera follows_ sets when an orbit eases back (always, moving, never). Space jumps. Tests: `tests/character.test.ts`, `tests/chaseCamera.test.ts`. Speeds stay until WP-2.24. Signed off 2026-11-29.

### WP-2.22 Free camera — done

P-019, package 3: the free camera on the new input layer, with mouse capture.

**Done when:** the free camera reaches every view the debug tools and renders use, and switches to and from the character without a jump.

Built 2026-11-29: `src/app/freeCamera.ts` drives the observer camera from the input layer's `freeCamera` context. F9 (and V) detaches the camera at the chase camera's eye, direction and field of view, and the character stays where it stands; F9 again glides the camera back to the chase camera's place in 0.6 s (a cut beyond 3 km), and the walk resumes with the camera as it was left. W A S D move along the view, Space and X straight up and down, Q E turn; a click takes the pointer and the mouse looks without a held button until Escape (`InputManager.persistentLook`), mouse up looking up. The wheel scales the speed by 2^¼ a notch from 1 m/s to 5 km/s (10 m/s at first, kept for the next time), Shift held gives ten times as much. A line above the help shows speed, altitude, height above the ground, coordinates, heading and collision. G toggles collision (on, the eye stays 0.2 m above the ground; off, it passes under it to 20 km below sea level); T brings the character to the ground under the camera; P copies a link with the seed and the view (`?mode=fly&cam=lat,lon,alt,heading,pitch,fov`), which opens the free camera there; 1–9 recall a bookmark and Shift with the number stores one, per world in the browser's storage. Touch still looks and pinches through the scene's own input (`attachOrbitInput` with touch only). Shift no longer toggles the walker's run while the camera is free: toggles act only in the context they are live in. The benchmark drives the observer as before, at its own pace and floor. `src/app/mouseCapture.ts` went (the input layer's lock replaces it). Open: D-096. Tests: `tests/freeCamera.test.ts`, `tests/input.test.ts`.

Niklas tried it on 2026-11-29 and asked for four changes, made the same day (D-097): the free camera takes the pointer only while the right button is held and gives it back on release (`InputManager.rightButtonOnly`; the left button does nothing there), in place of P-019's look without a held button; Backspace puts the chase camera back behind the character (`resetCamera`); F8 switches the snapback after an orbit on and off (`snapback`, between the debug panel's _moving_ and _never_, kept in the browser with the panel's choice); and Mouse 5 toggles autorun as Mouse 4 does, since a mouse's back button sends either. Signed off 2026-11-29.

### WP-2.23 Flying mount

P-019, package 4: takeoff, camera-directed movement in the air, a ground cushion and landing; available everywhere during development.

**Done when:** the mount takes off, flies a glide path and lands on slopes and in a town without entering the terrain.

### WP-2.24 Movement tuning

P-019, package 5: speeds derived from target crossing times for a zone and a continent per travel mode and the world's size, starting from D-090's figures, with a debug multiplier.

**Done when:** the speeds are tuning values in one place, documented with their crossing times, and a test checks the derivation.

### WP-2.25 Keybindings, settings and keyboard lock

P-019, package 6: the keybinding dialog, the settings that hold it (A and D turning among them), and the Keyboard Lock API in fullscreen where available.

**Done when:** every action rebinds and the binding survives a reload; in fullscreen the locked keys reach the game where the browser offers the lock.

### WP-2.26 Swimming

P-019, package 7: swimming at 4 m/s, entering and leaving water at a bank, the camera at the surface.

**Done when:** the character crosses a river and a lake and climbs out on a bank without sticking.

### WP-2.27 Gamepad

P-019, package 8: the gamepad bindings of P-019.

**Done when:** a gamepad walks, turns, orbits, flies and opens the menus.

### WP-2.28 Lamps and smoke

The rest of D-043's recasting (WP-1.7): streetlights, lit window bands, floodlights and beacons recast as lamps, lit windows, braziers and signal fires (`src/render/world/infra/`, `src/render/world/city/`); plumes from stacks recast as chimney, forge and kiln smoke (`src/render/world/effects/presets.ts`).

**Done when:** the dusk check and a town at night show lamps and lit windows and no streetlights or floodlights; smoke rises from chimneys, forges and kilns and from nothing modern.

### WP-2.29 Ground detail baseline

P-022, package 1 (D-116): a `stand` view in the render preview (1.7 m eye, chase camera, on a meadow, a forest floor and a local road); the walk path at 1.7 m; the flat-pane and passing-rate metrics in the headless runner; a G14 run with micro-facets on and off; which of the G14's two GPUs the runs use, and an adapter check that names it in every result (D-120). Changes no behavior.

**Done when:** the numbers are in P-022's appendix and the adapter question is answered.

Built 2026-12-01; signed off 2026-12-01 without the G14 run, which stays owed for D-120's adapter question and the micro-facets' cost (D-135): `VIEWS=stand` in `tools/render.preview.ts`, six views of seed 1983 at 11:00 (a meadow, a forest floor, a local road between fields; each from a 1.7 m eye and through the walker's chase camera behind its figure, `src/app/walker.ts`'s rig), with a `road` target facing along a local road; the `ground` path, the walk's route at a 1.7 m eye (`tools/bench/paths/ground.json`, from `tools/bench.paths.preview.ts`; not in `all`); the largest flat pane and the passing rate in the headless runner (`src/app/bench/groundMetrics.ts`, read as D-135 says, on frames whose eye is under 10 m, outside the measured time; `summary.ground` and a second table), with read-only item queries in the cover and forest layers; `TRY=micro` (both runners) and `MICRO=x` (headless) for the micro-facets, off by default as before; and the adapter check (D-120, `src/app/bench/adapter.ts`): every result of both runners names its adapter with a class (discrete, integrated, software, unknown) and every field the platform gives, the headless runner lists what Dawn offers for each power preference and picks the other GPU with `GPU_POWER=low-power` or `GPU_ADAPTER=`, and the browser run records what the low-power preference offers and prints the class. The app's image and behavior do not change. On lavapipe the `ground` path's largest flat pane is the whole 20 m disk (1,257 m²) on the median sample, open and forest alike, and one counted object passed in 609 m; the micro-facets' cost does not show on a software rasterizer (P-022, appendix). By the names alone, P-017's G14 runs (`amd rdna-3`) were on the integrated Radeon, the G14's only AMD adapter. Tests: `tests/groundMetrics.test.ts` (panes on level, sloped, bent and bumpy lattices, exemption, the passing count, the adapter classes), `tests/browserBench.test.ts`. Open: D-135. Not done here: the G14 run (micro-facets on and off, on each GPU) and its confirmation of the adapter; instructions in P-022's appendix.

### WP-2.30 Ruts and packed ground

P-022, package 2: the signed road profile in `roadShading.ts`; ruts at a cart's gauge, grass medians on dirt roads, crowns, worn verges, potholes and puddles after rain; the cover mask for medians and verges. Footpaths and trails (WP-2.6) reuse the profile.

**Done when:** `stand` renders on a dirt road, a gravel road and setts read as used roads, nothing changes beyond 3 km, and the walk's GPU time rises by at most 0.2 ms.

Built 2026-12-01, signed off 2026-12-01: the road profile (`src/render/world/infra/roadProfile.ts`, a table per surface, and `roadProfile` in `roadShading.ts`). The road loop also finds the road whose edge is nearest; `RoadShading.frame` gives the signed distance across it and the distance along it, camera-relative through `RoadEye` (the eye in whole meters and the rest, so the frame holds to a micrometer in the GPU test with the eye at the planet's radius). Dirt roads: a grass median (0.5 m, narrowing to 60% along the road), ruts at a cart's gauge of 1.4 m with walls tilted as flat facets, the packed track 14% paler than the soil, a pothole every hundred meters or so; gravel roads: a pair of ruts per direction (±1.3 and ±2.7 m), grit in 12 cm cells, a few potholes; setts in courses of 0.15 × 0.25 m within 30 m; every road a crown in six bands, a ragged worn verge up to a meter and a meter of grass beyond it in place of crops or the forest floor. After rain the rut floors hold pools and the potholes fill, mirroring the sky (`WaterShading.mirroredSky`, factored out of the water) with the sun's glint. Each part fades to the plain road as a pixel outgrows it and the whole fades out from 1.5 to 2 km; shading only, the height function untouched, no world change (`GENERATOR_VERSION` stays 6). The cover mask: road clearings carry their half-width and surface, and the ground cover keeps to the profile (`profileKeepsOff`): tufts on a dirt road's median and from 0.3 m beyond the edge, flowers and pebbles from the grass verge out, taller cover off the whole clearing as before. D-135: the cover's placement records its field cells (`GroundCoverLayer.fieldAt`) and the headless runner exempts fields from the flat pane as it does roads. Switches: _Road profile_ in the debug panel, `OFF=profile` in the benchmark, `PROFILE=0` and `WET=x` in the render preview; `VIEWS=stand` gains a main gravel road (`gravel`) and setts near a town (`setts`). Found on the way and fixed: the segment tables listed a segment on the tiles round samples half a tile apart, so a long segment that cut a tile's corner was missing from its list; seed 1983's stand road (a 1.1 km segment) was missing from the walker's whole level-9 mesh, and the "pale wedge" of WP-2.29's renders was the one triangle of the next mesh that drew it (`riverTables.ts`, roads and rivers alike; the only change beyond 3 km, where a missed segment is now drawn). Renders and the lavapipe numbers are in P-022's appendix. D-136: the grass verge beyond the worn verge stays. After review the median and verges thin out in clumps across their edges, with thin stretches every few meters, instead of ending on a line. On the G14 (NVIDIA, in Chromium) the profile costs under 0.1 ms of GPU time on the walk (P-022's appendix). Not done: footpaths (WP-2.6 takes an entry in the table). Tests: `tests/roadProfile.test.ts`, `tests/gpu/roadProfile.test.ts`, the cover mask in `tests/infraScene.test.ts`, tile corners in `tests/riverTables.test.ts`.

### WP-2.31 The near cover kit

P-022, package 3: specs for two ferns, two stumps, three fallen logs (3, 6 and 10 m), three mushroom clusters and three stones of 5–30 cm under the cover budget (8–40 triangles; `src/data/models/`); model previews; height tests.

**Done when:** Niklas signs off the previews.

Built 2026-12-01, signed off 2026-12-01 (D-137, D-138; Niklas: low-poly calls for plenty of such cover, not a little, which WP-2.33's densities should follow): thirteen cover specs and seven far models in `src/data/models/`, generated by `tools/models/nearCover.py`. Ferns (plant throughout, so they take the ground's color in the scene): `cover-fern`, a low rosette of nine drooping fronds 0.37 m high and 1.1 m across (39 triangles), and `cover-fern-tall`, a shuttlecock of five fronds that rise and bend out to 0.86 m (38). Stumps in a bark patch scheme: `cover-stump-low`, sawn, 0.31 m high with a pale cut face and four buttress roots (33), under D-119's 0.35 m step; `cover-stump`, broken at 0.62 m into weathered splinters to 0.95 m (39), a block. Logs lying along x, sunk by 15% of their radius, tapering, pale wood at the ends and broken branch stubs: `cover-log-3` (30), `cover-log-6` (33) and `cover-log-10`, a fallen tree with its root plate of earth (40; D-137). Mushroom clusters, muted caps on pale stems: brown (29 triangles, 15 cm), tan parasols (28, 20 cm), brick red (29, 12 cm). Stones in the rock scheme: `cover-stone-small` (a lumpy dome 6 cm across), `cover-stone` (an angular block 16 cm) and `cover-stone-large` (a low lumpy stone 27 cm), 12 triangles each. Far models carry the tree kit's suffix, `<id>-lod`, since the spec format has no simple variant of its own: ferns 9 triangles, stumps 12, logs 12 (the fallen tree 20, with its plate). The palette gains fern greens, cut and weathered wood, three cap colors, a stem color and the `bark` scheme. Previews: `tools/models.preview.ts` with `MODELS=` the new ids, and `tools/nearCover.preview.ts`, a contact sheet (each kind close, its far model in the same frame, beside the walker, a tuft or a boulder, and from above, on a checkered plate) and a lineup of every kind at one scale (`tools/out/wp231/`). Tests: the kit in `tests/models.test.ts` (triangles per kind as P-022's table asks, the stumps against the step, the logs' lengths, stones 5–30 cm, ferns' and mushrooms' heights, far models in the same place, every model sunk a little, which kinds are plant). Not wired into the cover layer: placement, density, collision classes and the forest floor are WP-2.16's and WP-2.33's, and `COVER_KINDS` is unchanged, so no render changes. Open: D-137, D-138.

### WP-2.32 Meso relief

P-022, package 4 (D-116, D-117, D-121): `MAX_TILE_LEVEL` to 14 and levels 13 and 14 within 40 m of the camera (1.5 m on the tablet tier); the meso field by kind of ground in the GPU detail kernel, with its CPU twin; hedge banks under hedgerows; the walker on the drawn triangle; cover grounded in the vertex shader; faces of levels 13 and 14 in the albedo of their level-12 face. Needs WP-2.13 to WP-2.15.

**Done when:** the largest flat pane on soft ground is under 4 m², the twin test holds at 1 cm, the walker crosses every kind of meso ground without being blocked, the pop check stays at the baseline, and the meso budget holds.

### WP-2.33 The near cover layer

P-022, package 5 (D-118, D-119): nested lattices with stable ranks, the per-frame near pass, LOD and fades, the hand-off of color to the terrain, cover drawn before the terrain, collision classes (none, step, block) and CPU records near the walker, the grass carpet (from WP-2.17), the forest floor. Needs WP-2.16 and WP-2.31. Niklas, 2026-12-01, at WP-2.31's sign-off: the style is low-poly, so the ground should carry plenty of cover; where P-022 gives a range, lean to its upper end.

**Done when:** the passing rates meet P-022's targets, a test shows the CPU and the GPU agree on every step and block item, the walk through forest and meadow holds the cover budget, and Niklas signs off the look.

### WP-2.34 Micro detail

P-022, package 6: micro-facets retuned to the meso split and on by default, a 0.15 m octave, color per cell, pebbles in the shader, ground marks in lists per level-12 tile (at most 16 each, within 100 m).

**Done when:** renders at the feet show grit, pebbles and color without speckle at 4 px, the coplanarity check stays at zero, and the micro budget holds.

### WP-2.35 Openings for every kind, and the layered ground

P-025, package 1 (D-110, D-111): WP-2.2e's tunnel mouths generalized into openings in `src/world/edits/` (a bore's mouth, a mouth in a slope, a shaft in level ground), a volume test with its CPU twin and cover; a hole opens only when its interior is resident and where the drawn surface lies within the entrance's collar; the layered ground (floor, ceiling, walls) for the controller and the chase camera, which answers D-103; road tunnels walkable; Rule 12 in `CLAUDE.md` restated as one ground function.

**Done when:** the walker crosses seed 1983's longest tunnel end to end on its floor; renders from 30 m, 300 m and 3 km show every kind of opening with nothing behind it but its interior, and the crack check counts none; a unit test and a GPU test agree on the mask; the G14 benchmark shows the discard's cost, and tiles with openings get a pipeline of their own if the walk's or the gorge's GPU time rose more than 2% since WP-2.2e.

### WP-2.36 Indoor light and the transition

P-025, package 2 (D-114): portal light and bounce baked per vertex, the sun through a mouth, exposure adaptation by enclosure, fog, precipitation and wind kept outside, a dark clear inside, and the outdoors culled by cells and portals.

**Done when:** a render sequence walking into a tunnel at noon, at dusk, at night and in rain shows the light carry, no sky and no rain inside; the GPU time 200 m inside a tunnel is under half of the walk path's; Niklas signs off the look.

### WP-2.37 Natural caves as contained shapes

P-025, package 3 (D-113): one bounded field per cave, meshed into facets by surface nets on a worker, with its floor plan for the layered ground, an opening for its mouth and indoor light; the grotto and the den of D-074 as its first users.

**Done when:** renders of a grotto in limestone, a den in granite and a sea cave read as faceted rock from outside and inside; a test shows every cave mesh closed but for its mouths; the walker walks in, around and out.

### WP-2.38 Natural landmarks: fewer, varied, in place

From P-026, section 10 (D-130, 2026-11-30); in the run order after WP-2.17, local variation, and WP-2.37, natural caves, which P-025 placed there first. Landform props only in 3–10 named fields per world, grown where the eroded ground is already broken, with heights that follow the local relief and talus and vegetation at the foot (`src/world/props.ts`); a generator of four to six base forms per prop kind in place of one spec each (`src/data/models/prop-*.json`); three to eight wonders per world, each legible from a road or a hub (`src/world/graph/wonders.ts`); a review sheet that renders every wonder kind on three seeds from its observer station. Bumps `GENERATOR_VERSION`.

**Done when:** no prop stands outside a field on five seeds; the silhouette test tells the base forms of each kind apart; Niklas has marked every wonder kind keep, rework or drop on the review sheet, and the drops are gone.

## Phase 3: History simulation — next

Peoples, cultures, factions, religions, wars and ruins over simulated millennia, with a readable history record and a naming system (D-046; P-013). The sundering is its first event (Section 6; P-005). From P-025 (D-115): the record lists underground traces (mines, crypts, barrows, the halls of digging peoples, cisterns) with an anchor and a kind. From P-026 (D-123 to D-129), four packages in order: thresholds and structures in the world graph (passes, gorges, valley mouths, harbor mouths, narrows, crossings, isthmuses and re-measured summits on the eroded grid; the main roads' valley bridges, tunnels and causeways); the monument layer (three levels to 40 km, the `monument` model class, `VIEWS=reveal`, an _approach_ benchmark path); the monument kit (eight kinds first, each in the states of the decay ladder, and the broken bridge patched with a later span); works in the history record (builders, purposes, events, reuse, decay and gaps with causes, names), placed in the world from the record.

## Phase 4: Director and zones — later

Start selection, level bands by road distance over the world's zones (D-044, moved into the graph), zone briefs and the first specialists (P-007, P-010 to P-015; D-045, D-057 to D-064), among them the diorama maker (D-071). From P-016: diorama placement by zone brief (weights, budgets, moods, relations; a village inserted where a zone lacks one), then by history record (traces as must-place instances within about 2 km). From P-025 (D-115): underground sites in the graph, from cave candidates of the landform and rock layers and from history traces, delves among them (long tunnels grown into dungeons); their layouts from a brief, built from a kit or as contained natural shapes. From P-026: the landmark placer frames works (viewsheds, reveal points, approach rhythm, hub glimpses, orientation and size, viewpoints, commissions through the historian, mysteries kept) and the diorama maker furnishes their feet; pilgrimages with their stairs and stations; domains, a dragon's first.

## Phase 5: Character and combat — later

Character creation, classes, attributes, leveling, basic mobs and tab-target combat (P-002, P-003, P-004). From P-016: the encounter designer fills dioramas' threat slots, and a cleared camp stays cleared. From P-025: encounters in underground rooms, with mobs on the floor plan.

## Phase 6: Quests and settlements — later

Quest givers, side quests and regional chains generated from briefs and history (P-012). From P-016: quests from diorama hooks (found, given, chained, discovery), with diorama states kept in the save. From P-025: quests bound to underground sites, their states in the save.

## Phase 7: Gear and loot — later

Procedural items, rarity tiers, vendors and inventory.

## Phase 8: Travel network — later

Mounts, griffin routes, ships and airships, portals and map discovery (P-008). From P-026: dormant portal rings that the portal network may reawaken.

## Phase 9: The sundered god — later

Shard placement, terrain-derived aspects, the main quest line and the final battle (P-005). From P-025: an aspect's depth may lie at the bottom of an underground site. From P-026: works around the shards (wardens' fortresses, sealed gates, works corrupted by an aspect's land).

## Phase 10: Validation and polish — later

Simulated playthroughs, pacing checks, audio, effects and balancing.
