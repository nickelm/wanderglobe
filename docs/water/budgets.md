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

| Rule                                                                 | Found                                                   | Holds when   |
| -------------------------------------------------------------------- | ------------------------------------------------------- | ------------ |
| No water climbs along rivers, oxbows and arms                        | 0 of 461,298 segments (23,317 km)                       | 0            |
| No gap along a line; tributaries end on their river's level          | 0; 0 of 342 junctions                                   | 0            |
| No water climbs along the small streams, nor steps between them      | 0 of 96,051 segments; 0 of 2501 links                   | 0            |
| Every stream ends in a stream, a river, a lake or the sea            | 0 of 2501 end nowhere                                   | 0            |
| A stream ends on the level of the water it joins                     | 6 of 2501 (0.2%) end under it, by 3.3 m at most         | at most 1%   |
| No water lies buried                                                 | 0 of 466 stations                                       | 0            |
| No water floats by over 0.3 m within 10 m of its bank                | 3 of 466 stations (0.6%), all streams, by 2.5 m at most | at most 1%   |
| Neighboring data tiles share their edge heights and lake levels      | 0 of 9252 samples differ                                | 0 m          |
| Neighboring mesh tiles, levels 7 to 12, share edges and river levels | 0 of 31,200 samples differ                              | at most 1 mm |

Counted, without a limit:

- **Lines that cross.** Five rivers cross themselves, each a kink of two segments in a river 19 to 36 m wide. Rivers cross one another in 24 places: most just above their junction or in a lake, six where two mountain rivers share a valley (−13.0, 153.5). Delta arms cross the arms or the course of another river in 37.
- **Perched water.** At 33% of the stream stations and one of 130 river stations the ground 40 m past a bank lies more than 0.3 m under the water. Part of this is real: streams run along slopes, and fans stand over their plain. The rest is the next entry.
- **Raised ground.** At 14% of the stream stations and 4% of the river stations the tile kernel raised the ground by more than 5 m to carry the water. The plan reads the bare ground every 384 m (`DRAWN_GROUND`, level 3) and the tiles draw it every 48 m, so a level set by the one can stand over the other. At the streams the finer ground lies 1.2 m under the plan's in the median and 17 m at the tenth percentile, most in glacial and steep country. A plan that reads level 4 would halve the step for four times the tiles; the share is a measure of what that would gain.

## The budget

Measured on the cloud machine of this session (4 cores of a 2.1 GHz Xeon, tiles on the software GPU) while other work kept its load near 10. The regions' times are of the CPU's own work, so waiting for a core does not count, though a busy machine still slows it.

Per region, a level-6 tile, once when the camera first comes near; medians of two runs of 18 regions, and the slowest region of both:

| Work                                                        | Median        | Slowest | Budget (median) |
| ----------------------------------------------------------- | ------------- | ------- | --------------- |
| The links of its small streams, about 120                   | 188 to 193 ms | 545 ms  | 200 ms          |
| Its block of reaches and forms for the tile kernel          | 9 to 14 ms    | 45 ms   | 15 ms           |
| Its ponds, crater lakes and hot springs                     | 0.3 ms        | 216 ms  | 5 ms            |
| The section lists of its 64 level-9 tiles                   | 10 to 14 ms   | 85 ms   | 25 ms           |
| One data tile on the software GPU, by the clock (no budget) | 468 to 598 ms | 870 ms  |                 |

The streams are nearly all of it, a little over 1 ms a link. They are built the first time a tile asks for them and kept. On the thread that draws, a region's streams are a visible stall: build them in a worker, or a few links a frame ahead of the camera.

Once per world, in `planWater` and the index over it, by the clock at a load of 10:

| Stage                         | Time       |
| ----------------------------- | ---------- |
| Fields, reaches, valleys      | 0.9 s      |
| Axes                          | 1.0 s      |
| Planform (meander migration)  | 7.7 s      |
| Surfaces, mouths, falls, dams | 7.5 s      |
| Segments                      | 4.7 s      |
| Bins                          | 0.3 s      |
| Stream nodes                  | 3.5 s      |
| Ponds and springs             | 0.9 s      |
| **All**                       | **26.5 s** |

At a load of 4 the planform, the surfaces and the segments took 5.6, 4.3 and 3.0 s. The budget is 30 s on this machine under such load, off the thread that draws. The bare ground the plan reads (`drawnGround`) comes on top and depends on the GPU.
