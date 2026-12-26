# The water's surface

The terrain draws the world's water as paint: its fragments shade the sea, the lakes and the rivers on the ground's own mesh. This layer draws the water a second time, as a surface of its own over the painted one, from the cells of `water-data.md`. In the app it is on by default on computers and off on phones and tablets; everywhere else it is off unless asked for. The mist at the waterfalls is a layer of its own (`waterfall-mist.md`). The code is in `packages/wanderglobe/src/render/world/water/surface/`; nothing else in the renderer knows of it, but the terrain's painted sea has a level that this layer lowers at low tide (`water/seaLevel.ts`), and that `WorldScene.paintTide` moves where the layer is not drawn.

## The switch

| Where            | How                                                                                                                                                                                                                    |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The app          | on where the first pointer is no finger (`drawsWaterSurface`); `?waterSurface=1` turns it on anywhere, `?waterSurface=0` off                                                                                           |
| Headless renders | `WATER_SURFACE=1` with `tools/render.preview.ts`; `WATER_TIDE=-1` to `1` sets the tide as a share of half its range, in place of the time's own; without `WATER_SURFACE` it moves the painted sea, as a phone draws it |
| Another program  | `attachWaterSurface(view)` from `@nickelm/wanderglobe/render`, `update(eye)` in `WorldScene.beforeDraw` before each frame, and `dispose()` before the scene's                                                          |

Without the switch no object is made, no tile is built and no draw is added: the crater lake of seed 1983 renders to the same bytes as before the layer existed.

## How a sheet is made

1. **Tiles** (`sheetTiles.ts`). The ground within 7 km of the camera is cut into tiles of level 7 to 12: the tiles the terrain itself draws there, so that sheet and paint come from one ground. Where the terrain draws finer than level 12 or coarser than level 7, the sheets keep to those two. A tile has 128 cells along an edge: 1.5 m at level 12.
2. **Where water can be** (`sheetReach.ts`). Reading the drawn ground is the dearest step. Blocks of 4 × 4 cells near a channel, a pond, a lake's shore or the coast are read in full; the rest take the height of the terrain's data. The source lists a channel by its line, so its half-width counts here: the side of a wide river can fill a tile that the line never comes near.
3. **The ground** (`sheetGround.ts`) is read at the vertices of the terrain's mesh of the tile's level, through the terrain's own sampler, channels included, and carried to the cells between them over the mesh's own triangles. So the shoreline lies within about a cell of where the terrain draws it; it is not the same line, because a cell's level comes from the channel at the cell and the mesh's from its vertices, and because the terrain blends a tile with its parent.
4. **The water** (`waterCells`). Level, depth, flow, turbulence, turbidity and the shore's distance per cell, over that ground. Falls take more (`fallWater` in `sheetReach.ts`, `drapeFaces` in `sheetMesh.ts`), on ground steeper than 45° by a channel's fall:
   - The water on the face ends at the channel's own ragged edge, as the paint does. By their levels cells came out dry behind painted water, because the ground there falls between two of the mesh's vertices by more than the channel's level does.
   - Where two channels lie over each other at a lip, a cell takes the water the terrain shows. It would otherwise hold the lower channel's level and slope, and dark, level water showed in the middle of a fall.
   - White water grows from the lip to the foot, and the flow runs straight down the face.
5. **The mesh** (`sheetMesh.ts`). One vertex per cell, relative to an anchor at the tile. Only triangles with water, or with ground the highest tide reaches, are kept. A vertex never lies under what the terrain shows at its place. The water's level runs on under the banks for three cells, so the shoreline is where the sheet meets the ground, not the end of a triangle. The terrain's mesh has its vertices at the corners of every second cell. A ridge from a bank's or a bar's corner down into the water can stand higher than the sheet between the cells beside it, and water can come to a point that no cell sees; both showed as pale squares of painted water. There the sheet takes more vertices, halfway between cells, with the mesh's own height and depth. Water deeper than 8 m takes one square for 4 × 4 cells.

A tile's vertices reach half a cell over its edge, and the fragment shader cuts it off at the edge itself, so tiles neither overlap nor need skirts. Between 60 and 95% of the range the sheet fades into the painted water. Where two levels meet, a gap of a few centimeters can open; behind it lies the painted water. While a tile is missing, the coarser or finer sheet kept of its place stands in, and where there is none the painted water shows.

**A worker builds the sheets** (`sheet.worker.ts`), so that the main thread does not wait for steps 2 to 5. It cannot hold the world's rivers, which are far too large to copy, so the main thread cuts a tile's part out of the world (`cutSheet`): the channels and ponds near it, with an answer to each question the steps ask of them, and the nodes of the coast and the ice. The fine relief and the noise go over once per world, and each of the terrain's data tiles with its edits once; the worker keeps the last 20. It has two jobs at a time, one at work and one waiting, so that the nearest tile is always the next to go. Its sheets are byte for byte the main thread's (`tests/waterSheetWorker.test.ts`).

The main thread builds the sheets itself, 4 ms per frame, where there is no worker (the headless renders), with `?deform` or `?settle`, whose ground is not the data's and the edit stack's alone (`canCut`), and once a worker has failed or has not answered for a minute. A single tile the worker cannot build is built here too.

The sheet stands 3 cm over the painted water and is moved toward the eye along the line of sight, by 0.4% of its distance and on a fall's face by 2.5 cells more, because the terrain's triangles there are coarser than the sheet's. A move along the line of sight leaves every point's place in the picture alone; a lift would uncover a rim of painted water at each near shore.

## How it looks

`sheetMaterial.ts`, from the bottom up:

- **The bed** is sand, gravel where the current is fast, mud where the water is turbid and slow. It is shifted by the refracted line of sight and lost with depth: red first, so clear shallows turn turquoise and then blue-green. The sea takes the painted sea's colors.
- **Depth added.** Fresh water counts 0.35 m deeper than it is, standing water 1.3 m, so that a shallow river or a pond reads as water from afar and not as wet ground. A deep lake darkens to blue.
- **What the water carries** clouds it by depth and turbidity: brown silt in the warm, milky turquoise rock flour in the cold.
- **Brushstrokes** come from a texture of strokes (`brushTexture.ts`): soft noise drawn out along a line, a layer for each of 16 headings over half a turn. A pixel takes the two layers nearest the flow's heading, so strokes bend with a river without a seam. They come at three sizes, 105 m, 16 m and 4.3 m to the texture. The broad ones also carry the low waves that lie across the current and take the sky in bands. Each size reads the texture on a lattice of whole numbers (`BRUSHWORK`), so it repeats within the 4096 m after which the texture coordinates start over, and no tile edge shows. From afar patches of wind and calm 170 to 540 m wide take over from the broad ones: their repeats showed as rows on open water. Two copies half a cycle apart move with the current and fade before the current draws them out of shape; their blend is held at one strength, or the strokes would pale twice a cycle. Each cycle takes another part of the texture: with the same part the strokes came back at their places every 2.2 s, and the river seemed to flicker where it stood. Standing water has strokes across the wind.
- **What a pixel cannot show** is not worked out: the small strokes where a pixel covers more than 0.16 m, the middle ones where it is 1.5 m wide the narrow way, or 6 m long, and the broad ones from 20 m, each faded out before; the bed under deep water; the swell's shading and foam lines where there are none.
- **Sky and sun** use the scene's own `mirroredSky`, light and air. The sun lies on the water in dabs and never burns out.
- **White water** follows the turbulence: streaks with dark water between them in rapids, a curtain with narrow dark gaps on a fall's face, most of them at the lip, and patches below it.
- **Mouths.** A river takes on the sea's color over its last 0.4 m of fall.
- **Shores** of the sea and of lakes carry a foam line that comes and goes in about ten seconds, and a fainter one it left behind. Foam is matt: it takes none of the mirrored sky and keeps its own light, so it stays white from low over the water. The line follows the tide: where the tide has moved the shore, the distance to it is the depth over the bed's slope. It is never thinner than two pixels and pales instead. It keeps to water less than about 60 cm deep. Rivers and their mouths have none, out to a little more than half a channel's width past its banks (`openShore`).
- **Swell** at sea is five waves of 45 to 135 m that lift the sheet by up to 0.4 m. They fade out in water shallower than 9 m, in rivers and beyond 1.6 km, where only their shading is left.

## Tides

The tide is one number for the frame, `tidePhase` at the camera, times half the range and the share of it that reaches a place (`tideShare`). At high tide the sheet rises, and the foreshore goes under. At low tide it sinks, and the terrain gives way to it:

- **The painted sea sinks too** (`LowSea`, `seaDrop`). A vertex of the terrain that lies under water goes down to its bed, or by `drop`, whichever is less. `drop` is a little more than the lowest water near the eye asks for, from the widest tidal range within 6.7 km, so the paint is under the sheet everywhere. Water that stands higher sinks less, as `tideShare` has it, so an estuary's painted river makes way as its sheet does. At mean or high tide `drop` is 0 and the terrain draws what it always drew, to the byte.
- **The bared flat is the terrain's own ground**, shaded as wet sand that turns to mud farther down, with the sky in its pools.
- **Far away nothing sinks.** Between 60 and 95% of the sheets' range, where they fade into the paint, sheet and paint rise back to the mean level together, so there is no step.
- **The horizon sinks with the sea** (`SkyView.seaDrop`). The air's ground stays at 0, and from eye height the strip between its horizon and the sunken sea's showed as a dark line; the sky now reaches down to the sea.
- **Stones and tufts sink with the ground they stand on.** The ground cover's cells are 24 m triangles, so by the sea some items stand on painted water. Each carries that water's depth and goes down as a vertex of the terrain does (`GroundCoverLayer`).
- **Rivers keep running.** In a channel the sheet keeps at least 35% of its depth, or a shallow river would end as a band of mud wherever the tide reaches.
- **The walk follows the tide** on every device, whether the layer is drawn or not (Niklas, 2026-12-25). The ground's height does not change; the water's level over it does. `WorldQuery` takes the world's clock (`tide`, `src/world/query/tide.ts`) and moves its water by the sheet's own formula: a flat is dry ground at low tide, low ground by the sea is under water at high tide, a channel keeps 35% of its depth, and lakes stay. A wide river near its mouth, whose bed is cut below the sea's level, stands at the river's level as the meshes draw it. The walker, the chase camera, rays and line of sight all ask it. The foes do not yet: they walk on the proving ground alone, which has no tide, and one on a flat could not swim when the water comes in. The swell and the sheet's 3 cm of lift are looks alone. Without a clock the query answers with the mean sea.
- **Without the layer the painted sea moves** (`WorldScene.paintTide`, `paintedSea`), so that a phone's sea stands where a body floats. At low tide it sinks as above, by the tide's own drop with no margin. At high tide the sea stands at the tide's level and covers the low ground it gets to.
- **At high tide the ground itself draws the sea over it** (`LowSea.risenAt`, `FloodReach`). There is no plane of water: where the ground lies under the tide's level its vertices rise to that level, and the fragments shade what lies under it as the sea they always were, by its depth. So the new shore follows the ground's own height as the coastline does, nothing lies over anything else, and it costs no draw, no texture and no varying of its own. Grass and stones stay on the ground and go under. The tide gets to ground within 1.5 km of the sea, the walk's rule; that is asked per corner of the level 10 tiles, about 770 m apart, at most 48 corners a frame, and a tile's instance carries its corners' shares. Surf is drawn where that water is less than about 60 cm deep, as on the sheet, and the ground under it shows through as wet sand.
- **After a jump at high tide the painted sea stands in for the sheets** in the same way, until all those within 1 km are built.

## Costs

Measured in the headless renders of seed 1983 on a machine without a GPU, four cores shared with other work, so a desktop's times should be a good deal lower:

| What                                                  | Cost                                                                                                                                   |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Reading a tile's ground                               | 75 to 82 ms on average over the tiles built (1.1 to 1.4 s when every cell was read), in the worker                                     |
| The water's cells and the mesh                        | 8 to 11 ms and 7 to 11 ms per tile, in the worker                                                                                      |
| Cutting a tile on the main thread                     | 2 to 3 ms on average, 8 ms at most, with what it takes to send it                                                                      |
| The main thread in a frame that sends or takes tiles  | 2.5 to 3.9 ms on average, 10 ms at most; 0.15 ms once the view is full                                                                 |
| A new view of 71 to 128 tiles                         | 7 to 12 s of the worker and 0.25 to 0.37 s of the main thread; without a worker 7 to 14 s of the main thread, up to 95 ms in one frame |
| Telling the worker the world, once                    | 2.5 MB, about 70 ms                                                                                                                    |
| Sheets and triangles in view, a river from any height | 67 to 89 sheets, 0.14 to 0.24 M triangles, one draw each                                                                               |
| The same, over an estuary at eye height               | 137 sheets, 1.9 M triangles (2.6 M on a flat coast): water less than 8 m deep all round                                                |
| Vertex data                                           | 88 bytes a vertex: 1.5 MB for a tile full of shallow water, the most                                                                   |
| Kept                                                  | 160 tiles, the longest unused dropped first                                                                                            |

The worker's and the main thread's times were taken apart from each other in Node. In Chromium, with a real worker over a small test planet, the main thread's frames cost about the same: 2.2 ms on average and 11 ms at most. A new view fills nearest tiles first; until then the painted water shows. The cost on a GPU is not measured. The fragment shader reads the brushwork's two textures at most 16 times near the eye, 12 where the small strokes have faded, 6 to 8 where the middle ones have, and 2 to 4 where a pixel covers 20 m. The two take 6 MB with their mipmaps, and 0.2 to 0.3 s to make when the layer is attached.

## Limits

- The painted water is still shaded under the sheet.
- The sheet's shadows and reflections are the painted water's: none of trees or banks, and no ripples from the wind or the rain.
- A channel narrower than about five cells fades out of the sheet and stays paint.
- Trees and grass at the water's edge stand on the ground as drawn at mean tide, and so do the obstacles a walker meets: a stone on a bared flat is drawn up to the sea's drop under the one that blocks.
- The terrain's tiles are culled at the horizon of the sunken sea (`LodView.sunk`, in steps of 25 cm), so an eye under the mean sea on a bared flat sees out to it. Far away, where nothing sinks, that keeps a few tiles more than are seen.
- The painted water of a lake without a sheet, frozen for one, sinks as the sea does if it lies near a coast and lower than half the tidal range.
- Low ground within 1.5 km of the sea floods at high tide wherever it lies under the tide's level, a hollow behind a dune included: the cells say so, the sheet draws it, and the walk follows them.
- Where a salt marsh's level runs out over the sea's floor, the walk's water moves with the sea as the drawn water does. Over the marsh's edge just above the sea's level (up to 16 cells) the drawn water moves too, but the walk still finds the pool's 0.25 m there.
- Farther from the sea, low ground floods within 18 m of a channel that carries the tide or of other water at the sea's level. On a plain lower than the tide's level the water ends there, and 1.5 km from the sea, in a step, in the walk as in the cells.
- Ground under the sea's level counts as sea inland too, so small waters far from the coast move by a small share of the tide.
- A body whose head the rising water lifts into a low deck stays under it, afloat, until it swims out to the side. Where the water stands far enough over the deck, the deck carries it.
- The free camera keeps over the mean sea's level, also over a bared flat.
- Where the layer is not drawn, two things of high tide are missing: low ground beside a channel or other water at the sea's level, more than 1.5 km from the sea, is painted dry, and between the tide's reach and the ground past it the paint slopes down over up to 770 m where the walk has a step. With a mesh per tile (`CDLOD=0`) all flooded ground is painted dry. A channel's paint sinks to its bed at low tide where the walk still finds 35% of its depth.
- The stored walkability cells (`src/world/walk/`) are those of the mean sea. They, and any query without a clock, take a river whose bed is cut below the sea's level for the sea at level 0, up to 2.7 m under the drawn river.
- Shores of ponds and rivers can differ from the paint's by up to a cell, so a pixel or two of painted water shows there in places.
- A fall's face carries the terrain's facets: at its foot the sheet's edge is as jagged as the mesh, and a thin white line of paint can show along the lip from below.
- The brushwork jumps at the edges of the cube's faces, where the texture's axes turn.
- A frozen lake keeps the painted ice, and the sheet is hidden while the terrain is exaggerated.
