# Water data: the water's cells for a renderer

2026-12-23, stage 8 of the water work. This file describes what the code gives a renderer or a game that asks about water: the arrays, their units, how they are packed for the GPU, how to sample them, and the tide. Paths are under `packages/wanderglobe/src/world/water/` unless they start elsewhere. Every number comes from seed 1983 on the shipped 512² global grid.

| File                         | Holds                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------ |
| `waterData.ts`               | `waterCells`: the fields of a tile, on the CPU, from the water plan, the lakes and the sea |
| `waterPack.ts`               | `packWaterCells`, `packWaterFloats`: two four-channel layers for a texture                 |
| `tides.ts`                   | `tideLevel`, `tidePhase`, `tideShare`: the tide as a function of time and place            |
| `foreshore.ts`               | The flats between the tides, a part of the terrain (`gpu/tileSynth.ts`)                    |
| `tools/waterData.preview.ts` | Draws the packed layers of a place as a sheet, prints values and times (under the package) |

## 1. Asking for a tile

```ts
const input = waterDataInput(index, radius, ground, lake); // once per world: it lists the mouths
const cells = waterCells(key, 128, input); // any TileKey, n × n cells
const packed = packWaterCells(cells); // { width, border, base, a, b }
```

- A program outside the engine imports these from `@nickelm/wanderglobe/world`. `OpenedWorld.riverIndex` is the index.
- `index` is the world's `WaterIndex`. Without a water plan (`?water=0`) there is no data.
- `ground(d)` is the height of the ground as it is drawn, with the edits and the channels' sections in it: the one height function, never the tile's height alone. A cell is wet only where its water stands over this ground, so water never floats over a bar and is never buried.
- `lake(d)` is the lake level the tiles carry (`TileData.lake`), far below the ground where there is none.
- Both functions are called (n + 36)² times: 26,896 for n = 128. The 18 cells on each side of the tile are read so that a shore outside the tile still counts inside it.
- `waterCells(k, n, input, out)` fills `out` again and allocates little. Working arrays are kept between tiles of one size.

Everything is a pure function of the place and the cells' size. Nothing depends on time or on the order of the calls, so a tile can be made in a worker and kept.

**Cell size.** A tile of level L has cells of 785,398 / (128 · 2^L) m at the default radius: 48 m at level 7, 12 m at 9, 3 m at 11. The cells are point samples. A channel narrower than a cell shows as broken dots in `kind`, `depth` and the flow, while `shore`, `level`, `turbulence` and `turbidity` still trace it. A river 30 m wide needs level 9 or finer, a stream 5 m wide level 11 or 12. Level 6 and coarser are for seas and lakes.

## 2. The arrays

`WaterCells` holds one value per cell, rows along the face's v, `stride` = n + 2 cells in a row. `cellIndex(cells, i, j)` finds cell (i, j), and `cellDirection(key, n, i, j)` its center; both take −1 and n for the border, which holds the neighbors' own cells.

| Field        | Unit | Range         | Meaning                                                                                                                               |
| ------------ | ---- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `surface`    | m    | or `NO_WATER` | Height of the water over the mean sea. `NO_WATER` (−1e30) where the cell is dry                                                       |
| `level`      | m    | or `NO_WATER` | The same, and on dry ground within `shoreCap` the level of the nearest water. For filtering                                           |
| `depth`      | m    | −50 and up    | Water over the ground, at least 0.01 in a wet cell. On dry ground, how far it stands over `level`, negative; −50 with no water near   |
| `flowEast`   | m/s  | −8 to 8       | The flow at the surface toward east, in the tangent plane. 0 on dry ground                                                            |
| `flowNorth`  | m/s  | −8 to 8       | Toward north                                                                                                                          |
| `turbulence` | 1    | 0 to 1        | White water: 0 glassy, about 0.3 riffles, 1 a fall. Runs on over the dry ground beside it                                             |
| `turbidity`  | 1    | 0 to 1        | Clear to opaque mud. Runs on over the dry ground beside it                                                                            |
| `shore`      | m    | ± `shoreCap`  | Distance to the water's edge, positive in water. `shoreCap` is 12 cells                                                               |
| `kind`       | enum | 0 to 8        | `WaterKind`: 0 dry, 1 sea, 2 lake, 3 river, 4 stream, 5 oxbow, 6 pool, 7 wash (a dry river bed), 8 intertidal (dry at the mean level) |
| `range`      | m    | 0.15 to 9     | The springs' tidal range at the tile's four corners: (0, 0), (1, 0), (0, 1), (1, 1) in (u, v)                                         |

**Flow.** The mean speed of the section, which the plan has per segment, is spread over the bed: fastest over the deepest water (at most 1.6 times the mean), slow at the banks, and 0.4 times as fast just below a bar or a boulder. Where rivers meet, the flows mix. A river's jet runs on into the sea or a lake and dies out. Oxbows, ponds, lakes and the open sea are still: waves and currents of the sea are the renderer's.

**Turbulence** comes from the plan's white water at rapids, is 1 on a fall and in its plunge pool, falls off below it, and rises at boulders and where shallow water runs fast.

**Turbidity** is a logarithm of the suspended sediment in mg/l: `turbidity = ln(1 + c / 10) / ln(401)`, and `sedimentOf` turns it back.

| Turbidity | mg/l  | Where                                                     |
| --------- | ----- | --------------------------------------------------------- |
| 0.02      | 1.5   | The open sea; lakes 2                                     |
| 0.18      | 19    | A clear river; 5% of the plan's segments carry less       |
| 0.45      | 135   | The median river                                          |
| 0.62      | 410   | A muddy lowland river, a big delta's plume near the mouth |
| 0.82      | 1,360 | A dry country's river in flood; 5% carry more             |

Rivers fed by ice carry up to 150 mg/l of rock flour more. Where the tide's range is over 1 to 3 m, an estuary carries up to 160 mg/l more, and the shallows by a coast up to 12 mg/l per meter of range. Ground that the tide floods has what the sea has at a depth of 0 there, plumes included, and within 18 m of a channel takes on the channel's own.

**Shore** is the distance to the edge itself, not to the nearest wet cell: it is found as the crossing between cells, or from the channel's own edge where the cells are too coarse for it. It is smooth over a tile's border.

## 3. The packed layers

`packWaterCells` gives two layers of (n + 2)² texels as half floats, for `rgba16float` textures, which every WebGPU device can filter. `packWaterFloats` gives the same as 32-bit floats.

| Layer | R                  | G         | B               | A                |
| ----- | ------------------ | --------- | --------------- | ---------------- |
| a     | `level` − base (m) | depth (m) | flow east (m/s) | flow north (m/s) |
| b     | turbulence         | turbidity | shore (m)       | kind             |

- `base` is a multiple of 16 m per tile, the middle of its levels. The level comes in steps of 1/256 m. A tile whose water spans more than 16 m gives its far levels in a half float's coarser steps: 8 mm at 16 m from the base, 6 cm at 100 m. A renderer that needs a waterfall's profile exactly uses the floats.
- Texel (x, y) is cell (x − 1, y − 1). For a point at (s, t) in the tile, 0 to 1, sample at `(s · n + 1) / (n + 2)`. The border makes a linear filter right up to the tile's edge.
- **Wet is where the filtered depth is over 0.** Depth and level run on over dry ground for this, so the waterline falls between two cells and does not follow their squares. Draw the water at the filtered level and let the ground's depth test cut it.
- Read the kind unfiltered (`textureLoad`), or not at all: nothing else needs it.
- Two tiles that share a cell hold the same words, but for the level, whose sum with the base is the same to the half float's step. At a cube face's edge the border cells lie on the tile's own lattice carried over the edge, not on the neighbor's cells, so the two sides agree to the fields' own smoothness, not to the bit.

Size: 2 × 16,900 texels × 8 bytes = 270 KB per tile of 128².

## 4. The tide

The moon raises two high waters a day, each day about 50 minutes later, and the sun two of its own. A day and a half after new and full moon they add up (spring tides); a week later they work against each other (neap tides, 0.46 times the springs' range).

```ts
const phase = tidePhase(eye, time, orbit, calendar); // −1 to 1, once per frame and view
level = level + 0.5 * range * share * phase; // per vertex or fragment
```

- `Coast.tidalRange(d)` is the springs' range, 0.15 to 3.8 m on seed 1983's coasts (median 0.97 m). `tideLevel(coast, d, t)` is the level itself and never leaves half the range.
- One phase serves a whole view: over 10 km it moves by 0.04 at most.
- `range` comes per tile corner; interpolate it. `share` is 1 for the sea, and `tideShare(level, range)` for a river: the tide runs up an estuary until the river stands over high water.
- The data is that of the mean level. With the tide's level z added, a sea cell is wet where `depth + z > 0`. Intertidal cells (kind 8) hold level 0 and the depth −h for this, however far the water's edge is, or the level of the water beside them where the ground stands over it, or under it by no more than 1 cm.
- The pools of a salt marsh stand 0.25 m over the mean sea. The terrain's data keeps that level per sample, so at the shore it runs out over the sea's floor to a sample's straight edge, 24 m or more wide. Such water is the sea's (`joinSea`): where the bed lies under the sea's level, and up to 16 cells on from there over ground the pool's level covers. Its level goes down to the sea's over the first half meter of the bed. Pools apart from the sea stay lakes or pools.
- The game's own questions (is this place under water now?) go to `WorldQuery`, which follows the tide where the host gives it the world's clock (`tide`, `src/world/query/tide.ts`) and has the rules above for channels and flooded ground.

## 5. The foreshore

The tile kernel lays a flat between the tides on gentle coasts, when it is built for a water plan. It maps the coast's height h by itself: within half the tidal range of the sea the ground is flattened to a slope of 1:40 where waves rule and up to 1:150 where the tide is large against the waves; beyond, it climbs more steeply and is itself again at 2.6 times the height where the flat ends. The map rises with h and keeps its sign, so the shoreline (h = 0) stays.

- It leaves alone: coasts that rise more than 90 m over 1.5 km, headlands that rise more than 30 m, skerries, reefs, settlements (the kernel holds the ground round their middle over high water itself, `SHORE_HOLD`), rivers' and streams' banks, and the land the plan's rivers built (deltas, fans).
- A salt marsh begins at 0.1 to 0.4 times the range, not at the waterline.
- The range and the waves reach the kernel in free bits of the global cells' material word (bits 8 to 15 and 20 to 23), written when the plan comes. They take about 0.4 s per world to make, once. The ground the plan reads (`drawnGround.ts`) has no foreshore.
- Where the coast already lies flatter than the target, nothing changes. That is most of seed 1983's warm coasts: their beaches and marshes lie at 1:100 to 1:700 already. On 24 low coasts with ranges of 1.3 to 2.3 m the foreshore moved 0 to 4% of a level-6 tile's samples, by 3.5 m at most. Coasts under old ice are skerries and stay rocky.

The ground's material word has no free bit, so the terrain does not mark the zone. `kind` 8 does.

## 6. Values measured

`AT="lat,lon" LEVEL=9 npx vitest run --config vitest.tools.config.ts tools/waterData.preview.ts` draws a place and prints its nearest and its fastest wet cell.

| Place (lat, lon)                     | Level | Cell                | Surface (m) | Depth (m) | Flow east, north (m/s) | Turbulence | Turbidity (mg/l) | Shore (m) |
| ------------------------------------ | ----- | ------------------- | ----------- | --------- | ---------------------- | ---------- | ---------------- | --------- |
| 0.455, 71.883: above a rapid         | 9     | River, by the bank  | 173.49      | 1.25      | −0.12, 0.00            | 0          | 0.42 (111)       | 5.4       |
| The same                             | 9     | River, fastest      | 172.06      | 2.01      | −3.33, 2.78            | 0.77       | 0.42 (112)       | 11.7      |
| 24.692, −40.670: a fall of 51 m      | 11    | River, over the lip | 87.78       | 3.08      | 4.97, −4.66            | 1          | 0.39 (95)        | 14.2      |
| The same                             | 11    | River, plunge pool  | 42.52       | 9.60      | 4.43, −5.81            | 1          | 0.39 (95)        | 16.5      |
| 7.9, 71.47: by a braided river       | 9     | Stream, fastest     | 29.65       | 0.43      | −1.27, 0.08            | 0.01       | 0.40 (102)       | 3.6       |
| 30.975, −63.632: a bird's-foot delta | 9     | River, by the bank  | 0.72        | 0.14      | 0.10, 0.00             | 0          | 0.50 (195)       | 2.5       |
| The same                             | 9     | River, an arm       | 0.68        | 3.02      | 0.75, 0.04             | 0          | 0.50 (195)       | 74.2      |

| Place           | Springs' range (m) | Tide at time 0 (m) | Six hours later (m) |
| --------------- | ------------------ | ------------------ | ------------------- |
| 0.455, 71.883   | 0.78               | 0.28               | −0.26               |
| 7.9, 71.47      | 1.14               | 0.41               | −0.38               |
| 30.975, −63.632 | 0.37               | 0.03               | −0.04               |
| 53.888, 170.482 | 2.73               | −0.99              | 0.96                |

There is no waterfall at 0.455, 71.883: the plan has a rapid of 75 m, whose middle lies 485 m away at 0.4898, 71.8398. The world has 522 waterfalls; the largest by flood and height is at −52.380, −176.210 (144 m).

## 7. Cost

Milliseconds per tile of 128², one CPU thread, the ground and the lakes read beforehand. Median of 15 runs per tile, on a machine of 4 cores under a load of about 5.

| Level (cell) | Places                                                 | Time per tile (ms) |
| ------------ | ------------------------------------------------------ | ------------------ |
| 11 (3 m)     | Two waterfalls                                         | 4 to 13            |
| 9 (12 m)     | The rapid, the braided river, the delta, a river mouth | 6 to 22            |
| 8 (24 m)     | The braided river                                      | 16 to 26           |
| 7 (48 m)     | The coast below the rapid, the delta                   | 12 to 30           |
| 7 (48 m)     | The braided river, 1,214 reaches in one tile           | 40                 |

- Packing takes 2 ms. `waterDataInput` lists the world's mouths once.
- The budget of 20 ms holds at level 9 and finer, but for a tile now and then. Levels 7 and 8 exceed it where streams are dense: their time goes into the channels near each cell.
- **The ground costs far more than the water**: 26,896 calls. The tools' CPU twin of the edits takes 0.24 to 1.0 s for them. A renderer should give `ground` and `lake` from heights it has read back or sampled in bulk, or make its tiles in a worker.
- Working memory is 2 MB, kept; a tile's cells take 0.6 MB, its packed layers 0.27 MB.

## 8. What it does not do

- No waves, no foam lines at the shore, no currents in the sea. `shore`, `depth` and `Coast.waveHeight` are what a renderer needs to draw them.
- A bore, a flood or a dry season does not change the data: it is the plan's bankfull water.
- Falls are steep parts of the surface, not sheets: `level` drops over a cell or two. `plan.features` lists every waterfall with its place, height and width for a renderer that draws its own.
- Where a stream's bed was cut away by the river it joins, its water follows the ground down and is white there.
