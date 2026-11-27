# Wanderglobe: World Design

*The source of truth for the world: what the generator makes, at what scale, in what order, and what a game built on it may read. The look is in `docs/visual-style.md`.*

*Status, 2026-11-26: this document describes the generator as the code has it. Wanderglobe is now a fantasy role-playing game (`docs/design.md`), and the globe described here is its physical layer. Several things below belong to a modern setting and are decided out by `docs/decision-log.md` D-043 (2026-11-26), to be removed or recast in phase 2: railways with stations and yards, road classes named motorway, trunk and secondary with route numbers, industry places (works, power stations, refineries, fuel depots, rail yards), industrial landmarks (stacks, cooling towers, cranes, stadiums) and the modern settlement styles. The planet's radius becomes 500 km (D-042, package WP-1.6) with landforms kept at their present size. The zones below are the game's zones and will carry level bands (D-044). Everything stays in this document until the code changes, and the document changes in the same commit.*

## Vision

A planet a player can wander: generated from a seed, the same on every machine, with causes behind its features. Mountains stand where plates collide, rivers run downhill from them to the sea, forests follow the rain, towns stand where rivers can be crossed and harbors sheltered, roads climb passes in switchbacks, and a few places on every world are wonders worth a journey. The world is believable rather than real, exaggerated where exaggeration reads better, and stylized so that a low-poly renderer draws it well.

The world layer knows nothing of the game's rules. The history simulation, the game director and the game itself (`docs/design.md`) add their peoples, quests and rules on top, reading the world graph and the one height function.

## Scale and Range

The planet has a radius of about **1,000 km**: a surface of about 12.6 million km², a longest surface distance of about 3,100 km. Landmasses are scaled to the planet; landforms are not. Elevations and depths at the scale of continents, ranges and plateaus are Earth-like reference values times R / R_Earth ≈ 0.157, so the mean ocean depth is about 600 m. Hills, valleys and ridges, the relief within about 20 km of a valley floor, have Earth-scale height: erosion carves them in reference meters, and their height above the local valley floor is multiplied by a landform gain of 12 when converting to physical meters, so mountain valleys run a kilometer or more deep. Above a soft limit land rises at 40% of the rate; provinces scale the uplift (young collision ranges ×1.25, old mountains ×0.75), so the highest peaks reach about 10 km. Climate (lapse rate, snow, tree line) uses the Earth-like elevation: the valley floor in reference meters plus the height above it in physical meters. Regional extents (zones, blends, variety windows) are Earth figures times R / R_Earth. The map exaggerates relief about 4× so ranges read; the world view shows true scale.

World data is tiled. Processes that need the whole planet (erosion, drainage, climate, rivers) run on a **global grid** of 1024 × 1024 cells per face (512 and 2048 are options), about 1.5 km per cell. Below that, **tiles** of 256 × 256 samples, addressed by (face, level, x, y), are synthesized on demand on the GPU as a pure function of direction, down to level 7 at about 48 m, with render detail finer still. Tiles carve the landforms finer than the global grid from its climate and relief: branching gullies and alpine crests in mountains; layered rock with benches, cliffs, buttes and mesas where horizontally layered sedimentary rock meets a dry climate; skerry islands on glaciated coasts; reefs and lagoons on warm ones; ragged shores in dry basins; salt lakes and white playas in closed basins; cliffs on headlands, beaches in coves, marshes on flat wet ground; meanders on lowland rivers with cutoffs and oxbow lakes inside their floodplains; deltas at the mouths of large rivers; green corridors along rivers through deserts; falls where steep rivers cross the rock layers. Each river carries a water surface that never rises downstream, and the tiles cut its channel to it last. Landforms a height field cannot hold are instanced props placed by province and rock: tower karst, sandstone pillars and small inselbergs today; sea stacks and arches, hoodoos, natural arches and basalt columns are planned. Roads and railways are aligned to the tiles' relief with grades and curves by class; their embankments and cuttings are analytic edits applied after the tiles' own detail, and river channels stay below every edit.

## Technology

TypeScript and three.js with the WebGPU renderer and TSL shaders, built with Vite and hosted as a static site. Compute shaders handle erosion and tile synthesis; world-generation kernels are plain WGSL on the render device, tested in Node on Dawn. Long-running CPU tasks run in Web Workers that exchange state by `postMessage` with transferred buffers, since static hosting cannot set the headers `SharedArrayBuffer` needs.

## Time

**World time** is a float64 count of seconds since the world's epoch. The calendar has a 24-hour solar day, a 23.44° axial tilt and a 365-day year; the sun's direction, the moon's phase and the stars' rotation are analytic functions of world time. The default epoch is mid-August in the main continent's hemisphere at 06:00 local time there. The demo's clock runs at a chosen rate (paused, 1×, 4×, 16×, 64×, 256×) and jumps to a chosen local day and hour.

**Weather.** A synoptic model of lows and highs on a coarse cube grid (24 cells per face edge, about 65 km), driven by the climate maps and the season, ticks once per world hour and gives cloud cover and ceiling, visibility, precipitation from drizzle to the downpour of a storm core, thunderstorms, dust storms over arid land, temperature, and winds aloft. The renderer reads the same fields for the sky and the ground. Presets (clear, fair, overcast, drizzle, rain, storm, snow, blizzard, fog, dust storm) are derived from the live model's frames, so a preset still follows the place's climate. The feed runs the model on the main thread a few milliseconds a frame.

## Planet Parameters

| Parameter | Default | Effect |
|---|---|---|
| Seed | any string | Reproducible worlds |
| Radius | 1,000 km | The planet's size |
| Plate count | 14 | Number and size of landmasses |
| Ocean fraction | 0.70 | Sea level, set by height percentile |
| Relief scale | 0.157 (R / R_Earth) | Elevations and depths of landmasses relative to Earth; landforms keep Earth's heights |
| Erosion strength | 1.0 | Erosion iterations and sediment capacity |
| Temperature offset | 0 °C | Ice age to hothouse |
| Moisture scale | 1.0 | Arid to lush |
| Axial tilt | 23.44° | Seasons |

Few plates with a low ocean fraction tend toward a supercontinent; many plates with a high ocean fraction toward archipelagos. The parameters never select a geography directly, and nothing steers the generator toward one: every seed is a world.

## World Generation Pipeline

Each stage feeds the next, so features have causes. Every stage draws its randomness from its own named stream, `rng(seed, "<stage>")`, so a change to one stage leaves the others' output alone.

1. **Cube-sphere grid.** Six cube faces projected onto the sphere with an equi-angular warp.
2. **Tectonic plates.** Seed points spread over the sphere grow into plates by flood fill, with types and drift vectors from `rng("plates")`. Continental crust follows the continental plates, with coasts inside them. Convergent continental boundaries raise ranges, convergent oceanic boundaries form trenches and island arcs, divergent boundaries rifts and mid-ocean ridges.
   - **Terrain provinces.** From `rng("provinces")`, each boundary run gets an age, old continental plates get fossil sutures, and a few hotspots leave tracks. Every land cell gets one of twelve provinces: young collision range, high plateau, old mountains, shield, basin and range, rift, volcanic arc, hotspot, sedimentary basin, karst platform, soft sediment, glaciated lowland. Provinces set the uplift profile, the rock, and which landforms the tiles carve. Each continent gets a **character** (old shield, young mountains, dry extension, tropical platform and others) drawn from what its tectonics allow and its climate belt; if the two largest continents come out too alike, the smaller one's character is redrawn, at most twice.
   - **Lithology.** From `rng("lithology")`, rock by province with noise and layering: granite and gneiss, schist, sandstone, shale, limestone, basalt, volcanic ash, loess, glacial till. Rock sets erodibility and talus for erosion, soil for biomes, rock colors for shading, and gates landforms.
3. **Detail noise.** Ridged multifractal noise amplified by uplift, with domain warping on coastlines and ridges, on the global grid.
4. **Hydraulic and thermal erosion.** A GPU stream-power pass carves drainage networks and canyons and lays down alluvial plains; a talus-angle pass handles thermal erosion. Where an ice age would have reached, valleys become U-shaped troughs with overdeepened floors holding long lakes; troughs that reach the sea become fjords.
5. **Climate and biomes.** Temperature from latitude and altitude with a seasonal range from the tilt; moisture from prevailing winds with rain shadows; continentality, cold currents with fog deserts, precipitation seasonality and orographic effects; twenty land biomes stacked by altitude (tropical rainforest, cloud forest, monsoon forest, mangrove, savanna, sand sea, rocky desert, red rock desert, fog desert, cold desert and steppe, Mediterranean scrub, temperate grassland, temperate deciduous forest, temperate rainforest, moorland and heath, wetland, boreal forest, tundra, alpine meadow, ice), with soil from the rock, riparian corridors and interfingering ecotones; forest density and tree line. Farmland is a land-use overlay on settled lowland.
6. **Rivers.** Drainage recomputed exactly on the CPU after erosion (priority flood, D8), flow accumulation thresholded into a network with widths, and lakes. Polylines are smoothed off the grid's axes and wander gently; each river runs on upstream from its source as a stream along its largest tributary. Rivers then take a planform by regime: nearly straight mountain streams, migrating meanders with cutoffs and oxbows on large lowland rivers inside their floodplains (run once per world in the worker), procedural meanders on small streams, distributaries in deltas. Each carries a water surface that never rises downstream. Depressions fill only to where evaporation meets inflow: below the spill level a basin is closed, its rivers ending at a salt lake or a playa. Small open lakes silt up to their spill level.
7. **Feature extraction.** The maps become named-feature records with geometry, extent and importance: continents, oceans, seas, bays, straits, islands and archipelagos, ranges, peaks by prominence, hills, deserts, forests, wetlands, plains and plateaus, river main stems, lakes, salt flats, and natural-wonder candidates where their conditions hold (tepuis, calderas, monoliths, blue holes, karst bays, pillar forests, falls, travertine terraces, mineral hills, a basalt causeway, and others). **Zones** of similar province and biome, 16–63 km across, with boundaries on ridges, rivers, coasts and escarpments and a look recipe each, are segmented on the eroded grid after the global pass: presentation data for the renderer.
8. **Naming.** A toponymy generator from `rng("names")` builds names from syllable inventories and phonotactic rules, with one naming flavor per region (landmasses cycle through four flavors, archipelagos take a fifth, water the flavor of the nearest land), so neighboring regions sound different without copying real languages. Generic terms complete each name: "the Varden Range", "Mount Kessar 1,210 m", "the Oskel Waste", "Lake Brann", "the Teller Strait". Settlements, pass and coast roads, bridges, zones and wonders draw from their own forks.
9. **The world graph.** See below: settlements with urban extents, roads in classes from a gravity model, railways, ports, shipping routes, bridges, and the chosen wonders.
10. **Alignment**, on the eroded world after the global pass: each road and railway is aligned between fixed anchors by one router with parameters per class (maximum grade, minimum radius, earthworks against viaducts and tunnels). Links are aligned independently in a spatial order by a pool of workers when the world is built, and stored with it. The router reads the level-6 tiles' relief and lets switchbacks and horseshoe curves emerge. Each alignment becomes a plan of straights and arcs, a profile with vertical curves, corridor edits with banks, a structure code per point and a record for every river crossing; network bridges are matched to crossings of the rendered river.

A **coarse pass** at 256 × 256 per face runs steps 1–9 on the CPU in the worker, without erosion, in a few seconds; its graph is the same on every machine. The **global pass** then runs erosion and the eroded maps on the GPU, the worker finishes drainage, rivers and biomes, and the tiles are synthesized on demand. Each world is cached in IndexedDB with its graph, global maps and alignments; tiles are cheaper to regenerate than to load.

**The store** (`src/world/worldStore.ts`) is one IndexedDB database, `wanderglobe-worlds` (version 2), with two object stores. `worlds` is the cache: a record per world keyed by its seed and a hash of the planet parameters, both grid resolutions and `GENERATOR_VERSION`, dropped when the version changes; the debug panel's *Clear world cache* empties it. `saves` holds the player's saves (`SaveRecord`, format 1), keyed by an id: a name, the profile (one, `default`, until profiles arrive; decision log D-047), the world as its parameters, its two resolutions and the generator version that wrote it, the character's ground position (planet-centered meters) and heading, the world time, the weather preset and the time saved (seconds since the Unix epoch). A save never points at a cached world: loading one looks up the world's key under the current generator and regenerates the world from its seed when the cache is cold, so clearing the cache never loses a save. A save written by another generator version still loads, into the world that version now gives, and the start screen marks it. The calendar's epoch and the weather's state are functions of the world and need no storing.

**Generation time.** Every build reports its stage timings (`src/world/timingReport.ts`): the console prints them, and with `?dev` the debug panel's *Build timings* shows them on the build screen. A fresh build reports its three phases and the main thread's work between them (showing the coarse world, preparing the terrain, building the scenes) with the rest of the wall time as hand-offs between threads; a world from the cache reports its loading. `tools/timings.preview.ts` prints the report for a seed in Node (`SEED`, `GRES`, `ALIGN=1`, `RUNS`). Seed 1983 at the default grids (coarse 256², global 1024²), measured 2026-11-27:

| Phase | Reference laptop (D-077), in the browser | Reference laptop, the tool in Node | Cloud container, the tool |
| --- | --- | --- | --- |
| Planet and its graph (CPU, the worker) | 5.5 s; climate 1.1 s, graph roads 0.8 s | 8.5 s | 8.3 s |
| Terrain at 1024²: GPU detail and erosion | 4.3 s; erosion 3.8 s | 5.8 s; erosion 4.6 s | 278 s on lavapipe |
| Terrain at 1024²: the worker's finish (CPU) | 6.9 s; zones 3.0 s, drainage 2.0 s, channels 1.3 s | 14.9 s; zones 9.4 s | 16.7 s; zones 9.1 s |
| Roads and railways (alignment) | 101.7 s on the worker pool | 939 s inline on one core | 1,072 s inline on one core |
| Not in the phases (main thread, hand-offs) | 21 s | — | — |
| Wall time to a walkable world | **139.5 s** | — | — |

The reference laptop is an AMD Ryzen AI 9 HX 370 (24 threads, 31 GiB) with an NVIDIA RTX 5070 Ti Laptop GPU on Windows 11. The alignment takes 73% of a cold build; railways are 70 of its 2,743 links and 16% of their length (12,400 of 76,400 km). The tool's alignment runs inline, synthesizing tiles in small batches through Dawn in Node, and stands for nothing but an upper bound; the tool's CPU stages run slower in Node than in the browser's worker. The 21 s outside the phases were not broken down when measured; the report now times them. The alignment pool took at most 8 workers when measured and takes 16 since (decision log D-084); `?alignWorkers=n` sets its size for a measurement.

## The World Graph

The world graph abstracts the world into the terms a traveller or a game uses. Anything that plans over the world reads it and never the heightmap.

- **Landmass nodes.** Every landmass above about 2,000 km²; smaller islands within 300 km of each other merge into **archipelago nodes**. Attributes: area, centroid, terrain mix, coastline length, candidate port sites.
- **Shipping routes.** Between pairs of nodes, a least-cost route over a coarse ocean grid from port site to port site, with its length and the narrowest water along it; **straits** where a route passes through water narrower than about 150 km. Coast-to-coast sea distances between nodes.
- **Settlements.** Cities, towns and villages with population, habitability and urban extent polygons, placed by habitability and pulled toward river crossings and harbors; each with a name and a cultural style region.
- **Roads** in classes (motorway, trunk, secondary) from a gravity model of the populations they connect and the traffic routed over them, with numbered routes and named pass and coast roads; **railways** linking major cities with stations and rail yards; **crossing sites** on the rivers (narrow, straight reaches with firm banks) where roads cross; **bridges** wherever a road or railway crosses a river that needs one, typed (beam, truss, arch, viaduct, suspension), with span, traffic and the detour if they are closed, named after their river, town or feature ("Oskel Viaduct").
- **Named features**, with geometry and importance, and **salt flats** with whether a long straight run fits.
- **Wonders.** From the candidates, 5 to 15 per world, weighted by importance, at most two of a kind and 120 km apart, from `rng(seed, "wonders")`. The tiles shape them and the map labels them.

Everything in the graph is plain data (numbers, strings, typed arrays) that survives structured cloning, so it crosses from the worker and into IndexedDB.

## Settlements

Settlements are planned on demand, in a worker, when the camera comes near: streets follow a tensor field of arterials, rings, coasts, rails and contours, with organic old cores in the cultures that have them; blocks are split into parcels with street frontage; each parcel holds one building by district and cultural style. Styles key to cultural regions (temperate red tile and slate, gray concrete slabs, ochre and white stucco under flat roofs, wooden houses under steep dark roofs, flat roofs and courtyards in arid land, grids with a downtown of towers, pastel shophouses round a skyline). Landmarks (churches, halls, towers, stadiums, monuments, stacks, cooling towers, cranes) stand out, and a plan lists its **places** (works, power stations, refineries, fuel depots, rail yards, depots, ports, bridges) that a game may use as points of interest. A caller may also ask a plan to realize its own sites, and the plan lays them out as complexes. The generator imports nothing of the renderer or any game; a game layer reads its plain exports (districts, landmarks, places, colliders) and sets lighting levels and ruin states through the renderer's city layer.

## Terrain Edits and the One Height Function

Every change to the terrain surface beyond the tile kernel's own synthesis is an analytic edit: a pure function of direction and the unedited height, applied after the render detail. Today the edits are the aligned roads' and railways' corridors with their banks, and flat pads are available for a game that needs level ground. River channels are protected: no edit may raise the ground inside one, and a road or railway crosses a river on a bridge or culvert, never on terrain. `TerrainEdits` holds the edits, and the **height service** (the global grid plus the edits) is the ground wherever tiles are not to be waited for: line of sight, placement, a character's ground before its tiles have loaded. Everything that asks the terrain's height goes through that one function.

## Levels of Detail

The renderer refines terrain where the camera looks: tiles by screen-space error down to level 10 near the camera, with a prefetch bubble of level-7 tiles around it; trees as instanced crowns within about 600 m and whole trees to about 1.2 km, with a faceted canopy shell to 12 km and dark canopy masses in the terrain beyond; buildings within 15 km, settlement plans in four detail levels from building kits within 0.6 km to roof colors on the ground beyond 12 km; landform props within 6 km with two levels of detail; ground cover within a few hundred meters of a low camera. The quality governor lowers the atmospheric effects before the frame rate falls under its target. A game built on the world should refine its units the same way, around its camera, and compute nothing where no one looks.

## Open Questions

- Naming regions are land nodes; cultural regions within a continent are planned.
- Oases, disturbance patches (fire scars, wind-throw) and aspect in the climate are planned.
- Sea stacks and arches, hoodoos, natural arches and basalt columns as props, and lithology colors on every prop kind.
- Falls, travertine terraces and mineral bands wait for river and color work.
- A soft uplift limit per province (today one limit serves every range).
- Pads, lock chambers and rail yards as terrain edits for a game's own structures.
