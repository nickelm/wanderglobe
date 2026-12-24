# Overnight report: the water stage

Session of 2026-12-23, seed 1983, branch `ccr-53dac411-bt2g4y`. Nothing went to `main`.

All nine stages are done, stage 9 behind a flag that is off. Rivers have width, banks, bends, falls, rapids, deltas and estuaries, and streams run into them; landslides, moraines and beavers make lakes; the ponds on volcanic ash gave way to crater lakes and hot springs. The rules you set hold on seed 1983: no water climbs, no seam is open, no river water lies buried or floats, and the median region of 12 km is made in 80 ms of a budget of 250 ms (the slowest takes 0.35 s, spread over frames).

Three things to know first:

- **Nothing was measured on a real GPU.** Every picture and time here comes from a software renderer on four cores.
- **Your stored world and the pinned contract are unchanged.** The water is a plan on top of them, so `?water=0` shows the old rivers.
- **One question waits for you, D-1003:** should the world graph carry the falls, deltas, lakes and new widths? I recommend yes.

## To look at it

- `git switch ccr-53dac411-bt2g4y`, `npm run dev`. The world in your cache stays; its roads align once more on the first visit, because the rivers moved.
- `?water=0` opens the world with the rivers of before, for comparison.
- `?waterSurface=1` adds stage 9's water surface, off by default.
- `?goto=review:0` to `?goto=review:22` open the views below in the app, in the order of this page; the Places list (L) has them under WP-2.162.
- The pictures below are software renders without buildings, ground cover, terraces and shadows, to save time. Both sides leave out the same things.

## Before and after

### River A, from source to delta

**River A: a mountain stream near the source** (`?goto=review:0`). Near its source the river was a strip of water that followed the slope. It now winds, with a steep bank outside the bend, a gravel bar inside it and an old loop beside it.

![River A: a mountain stream near the source, before and after](images/a1-mountain-stream.webp)

**River A: the wide waterfall** (`?goto=review:1`). Before, the river was a painted strip down the slope, out of sight behind the forest. It now falls over a hard bed into a plunge pool.

![River A: the wide waterfall, before and after](images/a2-waterfall.webp)

**River A: the gorge** (`?goto=review:2`). The river runs in a gorge with rapids. The forest hides most of the walls, so the depth hardly shows from here.

![River A: the gorge, before and after](images/a3-gorge.webp)

**River A: the valley below the mountains** (`?goto=review:3`). A gray strip became a river of about 120 m with sandbars and rapids, on a valley floor of its own.

![River A: the valley below the mountains, before and after](images/a4-valley.webp)

**River A: lowland meanders** (`?goto=review:4`). A straight line became a river whose bends differ in size and shape, on a valley floor of its own.

![River A: lowland meanders, before and after](images/a5-meanders.webp)

**River A: the bird's-foot delta** (`?goto=review:5`). The straight mouth became a delta with arms, in the bird's-foot form that much sediment and little wave energy give.

![River A: the bird's-foot delta, before and after](images/a6-delta.webp)

### River B, from source to delta

**River B: the headwater stream** (`?goto=review:6`). A headwater stream in a V-shaped valley.

![River B: the headwater stream, before and after](images/b1-mountain-stream.webp)

**River B: a waterfall of the gorge** (`?goto=review:7`). A fall over hard rock in the gorge of river B. The gray bowl is the bare rock the fall has cut back.

![River B: a waterfall of the gorge, before and after](images/b2-waterfall.webp)

**River B: the braided reach at the mountain front** (`?goto=review:8`). Where the river leaves the mountains it spreads into threads between gravel bars.

![River B: the braided reach at the mountain front, before and after](images/b3-gravel-reach.webp)

**River B: meanders between bluffs** (`?goto=review:9`). The sawtooth line became a river of about 200 m with irregular bends. The brown patches are bare bluffs at the edge of its valley floor.

![River B: meanders between bluffs, before and after](images/b4-meanders.webp)

**River B: the tidal delta** (`?goto=review:10`). The river spreads into arms over land it has built out into the sea.

![River B: the tidal delta, before and after](images/b5-delta.webp)

### River C: ice, a high fall and an estuary

**River C: glacial outwash** (`?goto=review:11`). Threads and bars on glacial gravel. The bands of white water across the belt are too regular; see the open points.

![River C: glacial outwash, before and after](images/c1-outwash.webp)

**The tallest waterfall: 144 m from a hanging valley** (`?goto=review:12`). The tallest fall of the world, 144 m, where a side valley hangs over the deeper main one. The wall's foot shows the facets of the terrain mesh.

![The tallest waterfall: 144 m from a hanging valley, before and after](images/c2-tallest-fall.webp)

**River C: the estuary** (`?goto=review:13`). Little sediment reaches this coast, so the sea has drowned the lower valley and no delta fills it. The river comes in as a wide belt of threads.

![River C: the estuary, before and after](images/c3-estuary.webp)

### Braided river, lake district, wash, wetland

**A braided river on a gravel plain** (`?goto=review:14`). A braided belt of about 300 m where a single strip lay. Farther off, where the threads are narrower than a pixel, the belt turns one gray.

![A braided river on a gravel plain, before and after](images/d1-braided.webp)

**A lake district** (`?goto=review:15`). The sawtooth river between the lakes is gone. It has its own channel now and enters each lake at the lake's level.

![A lake district, before and after](images/d2-lakes.webp)

**A desert wash** (`?goto=review:16`). A desert wash: a wide dry bed of sand and gravel with bars, that carries water only in floods.

![A desert wash, before and after](images/d3-wash.webp)

**A river of many channels in a wetland** (`?goto=review:17`). Several channels around islands, in a wet lowland. The thin line was a tenth as wide.

![A river of many channels in a wetland, before and after](images/d4-wetland.webp)

### Volcanic water, dams and beavers

**A crater lake** (`?goto=review:18`). A round lake in a crater on volcanic ground. Nothing was there before.

![A crater lake, before and after](images/e1-crater-lake.webp)

**Volcanic ponds: gone from this ground** (`?goto=review:19`). The pale ponds on volcanic ash are gone; the ground there drains into small streams.

![Volcanic ponds: gone from this ground, before and after](images/e2-old-pools.webp)

**A lake behind a landslide** (`?goto=review:20`). A landslide dams the valley. The lake behind it leaves over the dam as a rapid.

![A lake behind a landslide, before and after](images/e3-landslide-lake.webp)

**Beaver ponds on a stream** (`?goto=review:21`). Beavers dam a small stream into a stair of ponds.

![Beaver ponds on a stream, before and after](images/e4-beaver-ponds.webp)

**A hot-spring field on volcanic ground** (`?goto=review:22`). Hot springs on a pale crust of minerals, where fields and a grove lay. From this height they read as blue ponds; their colored rims show only from nearby.

![A hot-spring field on volcanic ground, before and after](images/e5-hot-springs.webp)

## What each stage did

**1. Audit** ([audit.md](audit.md)). Four causes explain most of the list. The width law took the mean flow instead of the flood that shapes a channel. The ground was carved on 48 m samples, so no bank could exist. The bends were a sine curve. The water was painted on the bed, at whatever height the ground had. The "small volcanic pools" are, by my reading, the kettle ponds on volcanic ash (D-994).

**2. Hierarchy and width.** Width and depth follow the bankfull flood (width 5·Q^0.5, depth 0.35·Q^0.32). Rivers now run from streams of 2 m to lowland rivers of 600 m. Seven types follow from slope, flood, gravel, ice and dryness: cascade, straight, meandering, braided, many-channeled, delta arm and wash. Below the rivers, every cell with enough runoff has a stream, so wet country has many and deserts few.

**3. Valleys and banks.** V-shaped valleys in uplands, troughs where ice was, canyons in strong layered rock, floodplains with terraces and levees in lowlands. Banks stand 2 to 6 m over rivers, with cut banks outside the bends and point bars inside. The edit stack cuts the channel at the mesh's own spacing, down to 3 m, on the CPU and the GPU alike.

**4. Meanders.** Lowland rivers migrate for up to 350 iterations after Howard and Knutson: the outer bank erodes, with a lag downstream, through ground of uneven strength. Necks cut off into oxbows, and scroll bars mark where the bend was.

**5. Falls and rapids.** A waterfall stands where hard rock lies over soft, at a fault, or where a small valley hangs over a glacial trough. Each has a plunge pool and a gorge below it. Rapids have boulders and white water. Each is a record with its place, size and cause (`OpenedWorld.waterPlaces`).

**6. Mouths and fans.** Sediment load against waves and tide makes a delta bird's-foot, lobed, cuspate or tidal, or leaves a drowned estuary. Streams that leave steep ground build fans.

**7. Lakes and dams.** Landslides and moraines dam valleys; beavers dam small streams. Crater lakes and hot springs replace the ponds on volcanic ground. `openWorld({ dams })` takes built dams, for the historian.

**8. Water data** ([water-data.md](water-data.md)). Per cell: surface, depth, flow, turbulence, turbidity, distance to the shore, kind. Each coast has a tide and, where it is gentle, a flat between the tides.

**9. The water's surface** ([water-surface.md](water-surface.md)). A module of its own draws the sea, lakes and rivers as sheets over the painted water: clear shallows with a visible bed, depth in color, brushstrokes that move with the current, white water at falls and rapids, foam at the shores, a low swell, and a tide that moves the shoreline. It is off by default. With the flag off, one small test picture came out identical to the byte. I judged it from still pictures only, never in motion or on a real GPU.

![The waterfall of river A with the water surface](images/stage9-a2-waterfall.webp)

![A coast at low tide with the water surface](images/stage9-low-tide.webp)

## Statistics

Seed 1983. "Before" is the world drawn with `?water=0`.

| Measure                                                                                   | Before             | After                                                                                      |
| ----------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------ |
| Length of rivers                                                                          | 17,632 km          | 21,713 km                                                                                  |
| Width by length: median / 90th percentile / widest, as means of reaches of 1.5 km or more | 22 / 53 / 109 m    | 73 / 160 / 585 m                                                                           |
| River length wider than 100 m; than 200 m                                                 | 20 km; 0           | 5635 km; 1062 km                                                                           |
| Bank height, 10th / 50th / 90th percentile                                                | 0.1 / 1.0 / 2.6 m  | 2.2 / 3.8 / 5.8 m                                                                          |
| Sinuosity of lowland rivers outside lakes, same percentiles                               | 1.00 / 1.00 / 1.78 | 1.04 / 1.41 / 2.43                                                                         |
| Sinuosity of steep rivers                                                                 | 1.00 / 1.00 / 1.01 | 1.03 / 1.06 / 1.12                                                                         |
| Spread of the length of bends (coefficient of variation)                                  | 0.51               | 0.69                                                                                       |
| Waterfalls                                                                                | 0                  | 539: 396 over hard rock, 99 at faults, 44 from hanging valleys; median 13 m, tallest 144 m |
| Rapids                                                                                    | 0                  | 3014, over 7070 km                                                                         |
| Deltas                                                                                    | 0                  | 185: 104 cuspate, 57 lobed, 17 bird's-foot, 7 tidal                                        |
| Estuaries                                                                                 | 0                  | 67                                                                                         |
| Alluvial fans                                                                             | 0                  | 189: 20 of rivers, 169 of streams                                                          |
| Oxbow lakes                                                                               | 12                 | 850                                                                                        |
| Lakes of the stored world                                                                 | 79                 | 79                                                                                         |
| Crater lakes; hot springs                                                                 | 0; 0               | 146; 292                                                                                   |
| Natural dams, each with a lake                                                            | 0                  | 78: 59 landslides, 19 moraines                                                             |
| Beaver dams                                                                               | 0                  | 38 per 1000 km of small streams                                                            |
| Small streams                                                                             | 0                  | about 246,000 km, 12% of it dry beds                                                       |

River length and width by channel type, after:

| Type                      | Length    | Width, median | Widest point |
| ------------------------- | --------- | ------------- | ------------ |
| Cascade                   | 3458 km   | 31 m          | 190 m        |
| Straight                  | 6647 km   | 71 m          | 735 m        |
| Meandering                | 10,028 km | 86 m          | 769 m        |
| Braided (the belt)        | 701 km    | 146 m         | 459 m        |
| Many-channeled (the belt) | 391 km    | 321 m         | 800 m        |
| Delta arm                 | 1148 km   | 60 m          | 238 m        |
| Oxbow                     | 842 km    | 46 m          | 188 m        |

Streams are counted from a sample of 3000 links, scaled to the world. The tool is `tools/water.preview.ts`.

A second world, seed 4, ran the same tools: 22,667 km of rivers with a median width of 80 m and reaches up to 880 m; 784 waterfalls (tallest 118 m), 159 deltas, 77 estuaries, 721 oxbows, 61 natural dams. No pictures were made of it.

## Checks

`tools/waterChecks.preview.ts` holds the rules and fails where one is broken. All hold on seed 1983 (below) and on seed 4:

| Rule                                                           | Found                                                                    |
| -------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Rivers never climb                                             | 0 rises in 458,742 segments (23,216 km, with oxbows and delta arms)      |
| Rivers meet at one level, without gaps                         | 0 gaps; 0 of 342 junctions off                                           |
| No river drops more than 4 m at over 1 in 2 but by a waterfall | 0                                                                        |
| Small streams never climb or step                              | 0 of 95,252 segments; 0 of 2421 links                                    |
| Every stream ends in water, or sinks in a closed basin         | 0 end nowhere; 6 of 2421 end under the water they join, by 3.3 m at most |
| No buried water                                                | 0 of 456 places on rivers and streams                                    |
| No floating water                                              | 0 of 120 places on rivers; 1 of 336 on streams (a dry bed)               |
| No seams                                                       | 0 of 9252 samples between data tiles; 0 of 29,640 between mesh tiles     |
| Rivers left to a lake lie under its water                      | 0.9 of 199 km do not                                                     |

| Time                                                          | Measured, four slow cores   | Budget               |
| ------------------------------------------------------------- | --------------------------- | -------------------- |
| A region of 12 km, once: streams, tile block, ponds, sections | 57 + 9 + 0.2 + 7 ms, median | 200 + 15 + 5 + 25 ms |
| The slowest region                                            | streams 0.3 s               | none                 |
| The plan, once per world, in a worker                         | 18 s                        | 30 s                 |

More in [budgets.md](budgets.md).

**Tests.** Type check, lint and the production build pass, and so does the CPU suite: 238 files, 2279 tests, with the pinned contract among them unchanged. The GPU suite passes too, on a software GPU: 57 files, 190 tests.

## Decisions made

All are in `docs/decision-log.md`, dated 2026-12-23, and await your review. Their ids and WP-2.162 were taken without the lock on `main`, since the brief forbids pushing there: check them at the merge.

| Id     | Decision                                                                                                                                        |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| D-993  | The stage works on top of the stored world. The contract, the graph and `GENERATOR_VERSION` do not move                                         |
| D-994  | "Small volcanic pools" means the kettle ponds on volcanic ash                                                                                   |
| D-995  | Channels are cut by the edit stack, before every other operator                                                                                 |
| D-996  | The plan reads the ground the terrain draws, not the coarse grid                                                                                |
| D-997  | Width from the bankfull flood; how the channel types are told apart                                                                             |
| D-998  | Rivers are planned once per world, streams by region on demand                                                                                  |
| D-999  | Where falls and rapids stand                                                                                                                    |
| D-1000 | What a river builds at its mouth                                                                                                                |
| D-1001 | Dams, and the hook for built ones                                                                                                               |
| D-1002 | Crater lakes and hot springs on volcanic ground                                                                                                 |
| D-1003 | **Open: yours.** Should the world graph carry the falls, deltas and lakes, and the new widths? I recommend yes, at the next `GENERATOR_VERSION` |
| D-1004 | Stored roads align again when the water plan changes                                                                                            |
| D-1005 | Water data on demand, the tide, the foreshore                                                                                                   |
| D-1006 | The budget for making water: 250 ms per region of 12 km, 30 s per world, at most 5 ms of a frame                                                |
| D-1007 | Houses keep out of streams; towns do not plan around them                                                                                       |
| D-1008 | Two drawing faults (surf on lakes, burnt-out glints) are mended with `?water=0` too                                                             |
| D-1009 | The water's surface is a layer of its own over the painted water, off by default                                                                |
| D-1010 | The plan is made in a worker, and may differ in its last bits between browsers                                                                  |
| D-1011 | A river gives way to a lake only where the drawn lake is                                                                                        |
| D-1012 | Outside its falls a river drops at most 35 in 100                                                                                               |

## Problems and open points

**Not measured or not tried**

- No real GPU was at hand. Unknown are the frame time near water, the time to draw the bare ground the plan reads (40 s on the software GPU, once per world and visit), and the first alignment of the roads with the new rivers.
- The app has not run in a browser with a real GPU. The plan's worker ran in Chromium on its own; the page around it did not.
- Only seed 1983 was looked at. Seed 4 passes the same rules, unseen.
- No picture here shows a road or a bridge over the new rivers; the renders leave the roads out.
- About 60 of the older preview tools still draw the rivers of before.

**Faults you may see**

- The bands of white water across a wide rapid are too regular (outwash of river C).
- A braided belt far off turns one gray, and the change follows the edge of a terrain tile.
- The walls of canyons and falls show the facets of the terrain mesh. Rock and grass blend over the wide fall faces.
- Two belts that meet at a right angle leave a hard corner, as at the tallest fall. A few trees stand on the wall there.
- Twenty-odd stored lakes touch another lake at a different level, by up to 127 m, and the water between them stands as a wall. This was so before the session, for instance at −54.890, −179.434. The lakes' oval outlines also come from the stored world, so stage 7's "shaped shores" holds for new lakes and ponds and not for the 79 stored ones.
- Streams stand proud of their valley in places: at 29% of the points checked the ground 40 m beyond the bank lies lower than the water, and at 13% the terrain was raised by more than 5 m to carry the stream. The plan reads the ground at 384 m and the terrain draws it at 48 m.
- Crater lakes have no stream at their outlet.
- Next to a cuspate delta a river may end 100 to 250 m short of the sea (0.385, 71.598).

**Faults of stage 9's water surface** (flag off by default)

- A new view fills slowly here: each water tile takes 0.1 to 0.2 s of work on the main thread, spread at 4 ms a frame. The painted water shows until then. A worker is the remedy.
- The shader reads its brush texture 36 times per pixel; its cost on a GPU is unknown.
- On a wide fall, thin strips of rock between two streams close over, and a few dark teeth remain at its foot.
- The shoreline of ponds and rivers can differ from the painted one by up to a cell (1.5 m near the camera).
- At low tide the shoreline moves out over wet flats, but the sea's surface does not sink.
- Channels under about five cells wide stay painted. Banks and trees have no reflections.

**Left out**

- The bridges in the world graph have the widths of the old rivers. The roads' alignment, which places the drawn bridges, reads the new ones.
- Streets and roads cross small streams without a bridge.
- The wave energy of a coast comes from the open water in front of it, without the wind.
- The flat between the tides exists on gentle coasts only, a few percent of the shore.
- Two browsers can make plans that differ in small details from the same seed (D-1010): the engines round sines and powers differently, and the migration of meanders amplifies it. A game that shares a world between machines needs the plan stored or its arithmetic fixed.

## Suggested next steps

1. Open the branch on the G14: the load time, the frame time by a river, and a walk from river A's fall (`?goto=review:1`) to its delta (`?goto=review:5`). If the bare ground takes more than a few seconds on a real GPU, store it with the world.
2. Decide D-1003, the water's places and widths in the world graph, before the director reads the graph. It also mends the bridge records.
3. Look at a second world. Seed 4 passes the rules of `tools/waterChecks.preview.ts`, but no picture was made of it.
4. Give the stored lakes real shores and separate those that touch. This needs a `GENERATOR_VERSION` bump, so it fits with D-1003.
5. Let the plan read the ground at 192 m, for fewer raised streams. It costs four times the tiles, so it waits for the measurement in 1.
6. Judge the water surface of stage 9 in motion, then decide whether it replaces the painted water.
