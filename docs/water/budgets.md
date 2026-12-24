# Water: the rules, the budget and how to check them

2026-12-23. The water stage (`packages/wanderglobe/src/world/water/`) keeps the rules below on seed 1983 with the exceptions named here. Paths are under `packages/wanderglobe/`.

## How to run the checks

| What                                              | Command                                                                                                                                                                                                                        |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The rules on a small synthetic world, without GPU | `npx vitest run packages/wanderglobe/tests/waterPlan.test.ts` and `waterStreams`, `waterFalls`, `waterMouths`, `waterDams`, `waterDrawnGround`, `waterPools`                                                                   |
| The channel's section, CPU against GPU            | `npx vitest run packages/wanderglobe/tests/gpu/channelSection.test.ts`                                                                                                                                                         |
| The rules, seams and times on a real world        | `npx vitest run --config vitest.tools.config.ts tools/waterChecks.preview.ts` (env: `SEED`, `REGIONS`, `STATIONS`, `LINKS`, `OUT`; `STRICT=1` fails where a rule or a budget is broken) → `tools/out/water/checks-<seed>.json` |
| The statistics of a world                         | `npx vitest run --config vitest.tools.config.ts tools/water.preview.ts` (env: `SEED`, `STATIONS`, `WATER=0` for the rivers before the stage) → `tools/out/water/stats-<seed>-<tag>.json` and `.md`                             |
| A look at a place the checks list                 | `AT=lat,lon KM=1.8 npx vitest run --config vitest.tools.config.ts tools/waterMap.preview.ts`                                                                                                                                   |

The checks look at the whole plan (every river, oxbow and delta arm), 2500 small streams spread over the world, and 18 level-6 tiles (12 km across), three each of wet, dry, glacial, delta, lake and steep country, drawn from the seed. They take about two minutes on the machine below.

## The rules on seed 1983

| Rule                                                                      | Found                                           | Holds when   |
| ------------------------------------------------------------------------- | ----------------------------------------------- | ------------ |
| No water climbs along rivers, oxbows and arms                             | 0 of 458,742 segments (23,216 km)               | 0            |
| No gap along a line; tributaries end on their river's level               | 0; 0 of 342 junctions                           | 0            |
| No river drops more than 4 m at over 1 in 2 but by a waterfall            | 0                                               | 0            |
| No water climbs along the small streams, nor steps between them           | 0 of 95,252 segments; 0 of 2421 links           | 0            |
| Every stream ends in a stream, a river, a lake, the sea or a closed basin | 0 of 2421 end nowhere                           | 0            |
| A stream ends on the level of the water it joins                          | 6 of 2421 (0.2%) end under it, by 3.3 m at most | at most 1%   |
| No water lies buried                                                      | 0 of 456 stations                               | 0            |
| No water floats by over 0.3 m within 10 m of its bank                     | 1 of 456 stations (0.2%), a stream, by 2.5 m    | at most 1%   |
| A river left to a lake is under that lake's water                         | 0.9 of 199 km (0.5%) are not, in 30 regions     | at most 1%   |
| Neighboring data tiles share their edge heights and lake levels           | 0 of 9252 samples differ                        | 0 m          |
| Neighboring mesh tiles, levels 7 to 12, share edges and river levels      | 0 of 29,640 samples differ                      | at most 1 mm |

Seed 4 keeps the same rules (447,238 segments, 23,875 km; 2438 links, one of them into a closed basin).

The table is of generator 39. At generator 40 (D-1010, 2026-12-24) the lines keep every rule (455,834 segments, 23,030 km, 336 junctions), nothing lies buried and no seam opens. The 18 regions fall on other ground: 6 of 504 stations float, 1.2% against the 1% allowed. Over 72 regions it is 10 of 1893 (0.5%), and 8 of 1872 (0.4%) for generator 39 on the same ones. 1.4% of the river length left to a lake is not under its water.

Counted, without a limit:

- **Lines that cross.** Five rivers cross themselves, each a kink of two segments in a river 19 to 36 m wide. Rivers cross one another in 25 places: most just above their junction or in a lake, six where two mountain rivers share a valley (−13.0, 153.5). Delta arms cross the arms or the course of another river in 53.
- **Steep streams.** 97 of 95,252 segments of the small streams drop more than 4 m at over 45°, by 96 m at most: brooks that come over the edge of a canyon or a trough. They are drawn as steep water and are no entries in the list of falls.
- **Perched water.** At 29% of the stream stations and three of 120 river stations the ground 40 m past a bank lies more than 0.3 m under the water. Part of this is real: streams run along slopes, and fans stand over their plain. The rest is the next entry.
- **Raised ground.** At 13% of the stream stations and 3% of the river stations the tile kernel raised the ground by more than 5 m to carry the water. The plan reads the bare ground every 384 m (`DRAWN_GROUND`, level 3) and the tiles draw it every 48 m, so a level set by the one can stand over the other. At the streams the finer ground lies 1.2 m under the plan's in the median and 17 m at the tenth percentile, most in glacial and steep country. A plan that reads level 4 would halve the step for four times the tiles; the share is a measure of what that would gain.
- **Lakes against lakes.** In about 20 places two stored lakes touch at levels that differ by 18 to 127 m, and the terrain draws a wall of water between them, as it did before the stage. The lakes are the stored world's.

## The budget

Measured on the cloud machine of this session (4 cores of a 2.1 GHz Xeon, tiles on the software GPU) while other work kept its load near 5; the first runs of the night, at a load of 10 and before the plan was made faster, took up to three times as long. The regions' times are of the CPU's own work, so waiting for a core does not count, though a busy machine still slows it.

Per region, a level-6 tile, once when the camera first comes near; medians of three runs of 18 regions, and the slowest region of all:

| Work                                                        | Median        | Slowest | Budget (median) |
| ----------------------------------------------------------- | ------------- | ------- | --------------- |
| The links of its small streams, about 120                   | 52 to 60 ms   | 314 ms  | 200 ms          |
| Its block of reaches and forms for the tile kernel          | 9 to 10 ms    | 32 ms   | 15 ms           |
| Its ponds, crater lakes and hot springs                     | 0.2 ms        | 109 ms  | 5 ms            |
| The section lists of its 64 level-9 tiles                   | 7 to 9 ms     | 49 ms   | 25 ms           |
| One data tile on the software GPU, by the clock (no budget) | 206 to 228 ms | 424 ms  |                 |

The streams are nearly all of it. They are built the first time a tile asks for them and kept, except while the world is built: there `WaterIndex.trimStreams` lets them go between batches (WP-2.153), since the roads' tiles would otherwise leave all 164,762 in memory, 1.4 GB. The renderer builds them a few links at a time, at most 5 ms a frame (`TerrainRenderer.streamBudget`, D-1006); a tile whose streams are not ready is drawn a little later.

Once per world, in `planWater` and the index over it, by the clock, through Vitest:

| Stage                         | Time       |
| ----------------------------- | ---------- |
| Fields, reaches, valleys      | 0.6 s      |
| Axes                          | 0.8 s      |
| Planform (meander migration)  | 6.2 s      |
| Surfaces, mouths, falls, dams | 5.5 s      |
| Segments                      | 1.5 s      |
| Bins                          | 0.1 s      |
| Stream nodes                  | 3.1 s      |
| Ponds and springs             | 0.5 s      |
| **All**                       | **18.3 s** |

The budget is 30 s on this machine. Bundled for the browser the same code takes 8 to 12 s of one core in Node, and 14 to 16 s in a Chromium worker while three other programs ran. It runs in a worker (D-1010): the page's own thread gives it 0.1 to 0.3 s to copy the request and about 30 ms to take the plan over. The bare ground the plan reads (`drawnGround`) comes on top and depends on the GPU: 40 s on the software GPU, unmeasured on a real one.

**Memory** (seed 1983, 2026-12-24). The page keeps 164 MB for the plan (458,732 segments with their records, bins and stream nodes), 26 MB for the bare ground and 13 MB for the drawn rivers' tables, whose making leaves 66 MB for the collector. The tables number their tiles as the roads' do (WP-2.153). The worker's own memory goes with it when the plan is done. No phone has run it; `?water=0` opens a world without the plan.

**Shaders in Safari** (WP-2.153). With the planned water the ground's fragment stage holds 3,908 bytes of private variables and 3,820 of its own, of 8,192 each; it held 3,828 and 3,732 before. The water surface's (`?waterSurface=1`) holds 996 and 116.
