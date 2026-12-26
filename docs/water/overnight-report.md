# Overnight report: the water stage

Session of 2026-12-23, seed 1983, branch `ccr-53dac411-bt2g4y`. Nothing went to `main`.

All nine stages are done. Stage 9 was off by default that night; since 2026-12-25 the app draws it by itself on computers. Rivers have width, banks, bends, falls, rapids, deltas and estuaries, and streams run into them; landslides, moraines and beavers make lakes; the ponds on volcanic ash gave way to crater lakes and hot springs. The rules you set hold on seed 1983: no water climbs, no seam is open, no river water lies buried or floats, and the median region of 12 km is made in 80 ms of a budget of 250 ms (the slowest takes 0.35 s, spread over frames).

Three things to know first:

- **Nothing was measured on a real GPU.** Every picture and time here comes from a software renderer on four cores.
- **Your stored world is unchanged.** The water is a plan on top of them, so `?water=0` shows the old rivers.
- **D-1003 is decided** (2026-12-24, after this report): the world graph carries the falls, deltas, lakes and new widths, at `GENERATOR_VERSION` 39.

## To look at it

- `git switch ccr-53dac411-bt2g4y`, `npm run dev`. The world in your cache stays; its roads align once more on the first visit, because the rivers moved.
- `?water=0` opens the world with the rivers of before, for comparison.
- Computers draw stage 9's water surface by themselves since 2026-12-25; phones and tablets keep the painted water. `?waterSurface=0` leaves the surface out, `?waterSurface=1` draws it anywhere.
- `?goto=review:0` to `?goto=review:6` open the water surface's own views, new on 2026-12-25: a river from its bank, a waterfall's face, white water, a lake's shallow shore, a delta at low and at high tide, and a tidal flat. `?goto=review:7` to `?goto=review:29` open the views below, in the order of this page. The Places list (L) has them all under WP-2.162.
- The pictures below are of 2026-12-23. Their views were laid out again on 2026-12-25, on generator 41's rivers, so some look another way now (`?goto=review:11`, `17`, `21`, `23` and `24`).
- The pictures are software renders without buildings, ground cover, terraces and shadows, to save time. Both sides leave out the same things.

## Before and after

### River A, from source to delta

**River A: a mountain stream near the source** (`?goto=review:7`). Near its source the river was a strip of water that followed the slope. It now winds, with a steep bank outside the bend, a gravel bar inside it and an old loop beside it.

![River A: a mountain stream near the source, before and after](images/a1-mountain-stream.webp)

**River A: the wide waterfall** (`?goto=review:8`). Before, the river was a painted strip down the slope, out of sight behind the forest. It now falls over a hard bed into a plunge pool.

![River A: the wide waterfall, before and after](images/a2-waterfall.webp)

**River A: the gorge** (`?goto=review:9`). The river runs in a gorge with rapids. The forest hides most of the walls, so the depth hardly shows from here.

![River A: the gorge, before and after](images/a3-gorge.webp)

**River A: the valley below the mountains** (`?goto=review:10`). A gray strip became a river of about 120 m with sandbars and rapids, on a valley floor of its own.

![River A: the valley below the mountains, before and after](images/a4-valley.webp)

**River A: lowland meanders** (`?goto=review:11`). A straight line became a river whose bends differ in size and shape, on a valley floor of its own.

![River A: lowland meanders, before and after](images/a5-meanders.webp)

**River A: the bird's-foot delta** (`?goto=review:12`). The straight mouth became a delta with arms, in the bird's-foot form that much sediment and little wave energy give.

![River A: the bird's-foot delta, before and after](images/a6-delta.webp)

### River B, from source to delta

**River B: the headwater stream** (`?goto=review:13`). A headwater stream in a V-shaped valley.

![River B: the headwater stream, before and after](images/b1-mountain-stream.webp)

**River B: a waterfall of the gorge** (`?goto=review:14`). A fall over hard rock in the gorge of river B. The gray bowl is the bare rock the fall has cut back.

![River B: a waterfall of the gorge, before and after](images/b2-waterfall.webp)

**River B: the braided reach at the mountain front** (`?goto=review:15`). Where the river leaves the mountains it spreads into threads between gravel bars.

![River B: the braided reach at the mountain front, before and after](images/b3-gravel-reach.webp)

**River B: meanders between bluffs** (`?goto=review:16`). The sawtooth line became a river of about 200 m with irregular bends. The brown patches are bare bluffs at the edge of its valley floor.

![River B: meanders between bluffs, before and after](images/b4-meanders.webp)

**River B: the tidal delta** (`?goto=review:17`). The river spreads into arms over land it has built out into the sea.

![River B: the tidal delta, before and after](images/b5-delta.webp)

### River C: ice, a high fall and an estuary

**River C: glacial outwash** (`?goto=review:18`). Threads and bars on glacial gravel. The bands of white water across the belt are too regular; see the open points.

![River C: glacial outwash, before and after](images/c1-outwash.webp)

**The tallest waterfall: 144 m from a hanging valley** (`?goto=review:19`). The tallest fall of the world, 144 m, where a side valley hangs over the deeper main one. The wall's foot shows the facets of the terrain mesh.

![The tallest waterfall: 144 m from a hanging valley, before and after](images/c2-tallest-fall.webp)

**River C: the estuary** (`?goto=review:20`). Little sediment reaches this coast, so the sea has drowned the lower valley and no delta fills it. The river comes in as a wide belt of threads.

![River C: the estuary, before and after](images/c3-estuary.webp)

### Braided river, lake district, wash, wetland

**A braided river on a gravel plain** (`?goto=review:21`). A braided belt of about 300 m where a single strip lay. Farther off, where the threads are narrower than a pixel, the belt turns one gray.

![A braided river on a gravel plain, before and after](images/d1-braided.webp)

**A lake district** (`?goto=review:22`). The sawtooth river between the lakes is gone. It has its own channel now and enters each lake at the lake's level.

![A lake district, before and after](images/d2-lakes.webp)

**A desert wash** (`?goto=review:23`). A desert wash: a wide dry bed of sand and gravel with bars, that carries water only in floods.

![A desert wash, before and after](images/d3-wash.webp)

**A river of many channels in a wetland** (`?goto=review:24`). Several channels around islands, in a wet lowland. The thin line was a tenth as wide.

![A river of many channels in a wetland, before and after](images/d4-wetland.webp)

### Volcanic water, dams and beavers

**A crater lake** (`?goto=review:25`). A round lake in a crater on volcanic ground. Nothing was there before.

![A crater lake, before and after](images/e1-crater-lake.webp)

**Volcanic ponds: gone from this ground** (`?goto=review:26`). The pale ponds on volcanic ash are gone; the ground there drains into small streams.

![Volcanic ponds: gone from this ground, before and after](images/e2-old-pools.webp)

**A lake behind a landslide** (`?goto=review:27`). A landslide dams the valley. The lake behind it spills over the dam in a short white drop.

![A lake behind a landslide, before and after](images/e3-landslide-lake.webp)

**Beaver ponds on a stream** (`?goto=review:28`). Beavers dam a small stream into a stair of ponds; from here one shows above its dam.

![Beaver ponds on a stream, before and after](images/e4-beaver-ponds.webp)

**A hot-spring field on volcanic ground** (`?goto=review:29`). Hot springs on a pale crust of minerals, where fields and a grove lay. From this height they read as blue ponds; their colored rims show only from nearby.

![A hot-spring field on volcanic ground, before and after](images/e5-hot-springs.webp)

## What each stage did

**1. Audit** ([audit.md](audit.md)). Four causes explain most of the list. The width law took the mean flow instead of the flood that shapes a channel. The ground was carved on 48 m samples, so no bank could exist. The bends were a sine curve. The water was painted on the bed, at whatever height the ground had. The "small volcanic pools" are, by my reading, the kettle ponds on volcanic ash (D-994).

**2. Hierarchy and width.** Width and depth follow the bankfull flood (width 5·Q^0.5, depth 0.35·Q^0.32). Rivers now run from streams of 2 m to lowland rivers of 600 m. Seven types follow from slope, flood, gravel, ice and dryness: cascade, straight, meandering, braided, many-channeled, delta arm and wash. Below the rivers, every cell with enough runoff has a stream, so wet country has many and deserts few.

**3. Valleys and banks.** V-shaped valleys in uplands, troughs where ice was, canyons in strong layered rock, floodplains with terraces and levees in lowlands. Banks stand 2 to 6 m over rivers, with cut banks outside the bends and point bars inside. The edit stack cuts the channel at the mesh's own spacing, down to 3 m, on the CPU and the GPU alike.

**4. Meanders.** Lowland rivers migrate for up to 350 iterations after Howard and Knutson: the outer bank erodes, with a lag downstream, through ground of uneven strength. Necks cut off into oxbows, and scroll bars mark where the bend was.

**5. Falls and rapids.** A waterfall stands where hard rock lies over soft, at a fault, or where a small valley hangs over a glacial trough. Each has a plunge pool and a gorge below it. Rapids have boulders and white water. Each is a record with its place, size and cause (`WorldGraph.water` since D-1003).

**6. Mouths and fans.** Sediment load against waves and tide makes a delta bird's-foot, lobed, cuspate or tidal, or leaves a drowned estuary. Streams that leave steep ground build fans.

**7. Lakes and dams.** Landslides and moraines dam valleys; beavers dam small streams. Crater lakes and hot springs replace the ponds on volcanic ground. `openWorld({ dams })` takes built dams, for the historian.

**8. Water data** ([water-data.md](water-data.md)). Per cell: surface, depth, flow, turbulence, turbidity, distance to the shore, kind. Each coast has a tide and, where it is gentle, a flat between the tides.

**9. The water's surface** ([water-surface.md](water-surface.md)). A module of its own draws the sea, lakes and rivers as sheets over the painted water: clear shallows with a visible bed, depth in color, brushstrokes that move with the current, white water at falls and rapids, foam at the shores, a low swell, and a tide that moves the shoreline. With the layer off, one small test picture came out identical to the byte. I judged it from still pictures only, never in motion or on a real GPU.

Changed on 2026-12-25: the app draws the layer by itself on computers; a worker builds the sheets; the shader reads its brushwork at most 16 times a pixel instead of 36; the sea sinks at low tide and bares its flats; and a fall reads as one curtain.

![The waterfall of river A with the water surface](images/stage9-a2-waterfall.webp)

![The face of the same fall from its pool](images/stage9-fall-face.webp)

![River B's delta at low and at high tide with the water surface](images/stage9-delta-tides.webp)

![A tidal flat at low tide, from eye height](images/stage9-low-tide.webp)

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

| Id     | Decision                                                                                                               |
| ------ | ---------------------------------------------------------------------------------------------------------------------- |
| D-993  | The stage works on top of the stored world. The contract, the graph and `GENERATOR_VERSION` do not move                |
| D-994  | "Small volcanic pools" means the kettle ponds on volcanic ash                                                          |
| D-995  | Channels are cut by the edit stack, before every other operator                                                        |
| D-996  | The plan reads the ground the terrain draws, not the coarse grid                                                       |
| D-997  | Width from the bankfull flood; how the channel types are told apart                                                    |
| D-998  | Rivers are planned once per world, streams by region on demand                                                         |
| D-999  | Where falls and rapids stand                                                                                           |
| D-1000 | What a river builds at its mouth                                                                                       |
| D-1001 | Dams, and the hook for built ones                                                                                      |
| D-1002 | Crater lakes and hot springs on volcanic ground                                                                        |
| D-1003 | Decided 2026-12-24: the world graph carries the falls, deltas and lakes, and the new widths, at `GENERATOR_VERSION` 39 |
| D-1004 | Stored roads align again when the water plan changes                                                                   |
| D-1005 | Water data on demand, the tide, the foreshore                                                                          |
| D-1006 | The budget for making water: 250 ms per region of 12 km, 30 s per world, at most 5 ms of a frame                       |
| D-1007 | Houses keep out of streams; towns do not plan around them                                                              |
| D-1008 | Two drawing faults (surf on lakes, burnt-out glints) are mended with `?water=0` too                                    |
| D-1009 | The water's surface is a layer of its own over the painted water; on by default on computers since 2026-12-25          |
| D-1010 | The plan is made in a worker; since 2026-12-24 every machine makes the same one                                        |
| D-1011 | A river gives way to a lake only where the drawn lake is                                                               |
| D-1012 | Outside its falls a river drops at most 35 in 100                                                                      |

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

**Faults of stage 9's water surface** (as of 2026-12-25; [water-surface.md](water-surface.md) lists its limits in full)

- Its cost on a GPU is unknown. The painted water is still shaded under it.
- At the foot of a wide fall a few dark teeth remain, and black wedges stand on the cliffs beside it. By reading the code, not yet by a test: the gorge's cut stops at a flat plane across the river where the fall's foot begins (`channelSection.ts`), so the ground there is a wall one triangle wide. A cure would change the ground.
- The shoreline of ponds and rivers can differ from the painted one by up to a cell (1.5 m near the camera).
- At high tide the trees along a delta's arms stand in the sea (`?goto=review:5`), and a faint line is left in the flooded sand's color beside them.
- Channels under about five cells wide stay painted. Banks and trees have no reflections, and wind and rain draw no ripples.

Gone since that night: the main thread's work on each tile (0.1 to 0.2 s, now 2 to 3 ms beside a worker), the 36 texture reads per pixel, the strips of rock and the dark patch in a wide fall, a sea that did not sink at low tide, the pale squares at steep banks and bars, and the edge between clear and murky water on flooded sand.

**Left out**

- Streets and roads cross small streams without a bridge.
- The wave energy of a coast comes from the open water in front of it, without the wind.
- The flat between the tides exists on gentle coasts only, a few percent of the shore.
- Two browsers could make plans that differ in small details from the same seed (D-1010): the engines round sines and powers differently, and the migration of meanders amplifies it. Cured 2026-12-24, at generator 40.

## Suggested next steps

1. Open the site on the G14: the load time, the frame time by a river, and a walk from river A's fall (`?goto=review:8`) to its delta (`?goto=review:12`). If the bare ground takes more than a few seconds on a real GPU, store it with the world.
2. D-1010 (done 2026-12-24): compare the rivers' mark on the start screen between two real machines.
3. Look at a second world. Seed 4 passes the rules of `tools/waterChecks.preview.ts`, but no picture was made of it.
4. Give the stored lakes real shores and separate those that touch. This needs another `GENERATOR_VERSION` bump.
5. Let the plan read the ground at 192 m, for fewer raised streams. It costs four times the tiles, so it waits for the measurement in 1.
6. Judge the water surface in motion on a computer (`?goto=review:0` to `?goto=review:6`) and measure its frame time there. Then decide whether phones draw it too, and whether the terrain leaves its painted water out, which is shaded twice until then.
