# The water's surface

The terrain draws the world's water as paint: its fragments shade the sea, the lakes and the rivers on the ground's own mesh. This layer draws the water a second time, as a surface of its own over the painted one, from the cells of `water-data.md`. It is off by default. The code is in `packages/wanderglobe/src/render/world/water/surface/`; nothing else in the renderer knows of it.

## The switch

| Where            | How                                                                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The app          | `?waterSurface=1`                                                                                                                                             |
| Headless renders | `WATER_SURFACE=1` with `tools/render.preview.ts`; `WATER_TIDE=-1` to `1` sets the tide as a share of half its range, in place of the time's own               |
| Another program  | `attachWaterSurface(view)` from `@nickelm/wanderglobe/render`, `update(eye)` in `WorldScene.beforeDraw` before each frame, and `dispose()` before the scene's |

Without the switch no object is made, no tile is built and no draw is added: the crater lake of seed 1983 renders to the same bytes as before the layer existed.

## How a sheet is made

1. **Tiles** (`sheetTiles.ts`). The ground within 7 km of the camera is cut into tiles of level 7 to 12: the tiles the terrain itself draws there, so that sheet and paint come from one ground. Where the terrain draws finer than level 12 or coarser than level 7, the sheets keep to those two. A tile has 128 cells along an edge: 1.5 m at level 12.
2. **Where water can be** (`sheetReach.ts`). Reading the drawn ground is the dearest step. Blocks of 4 × 4 cells near a channel, a pond, a lake's shore or the coast are read in full; the rest take the height of the terrain's data. The source lists a channel by its line, so its half-width counts here: the side of a wide river can fill a tile that the line never comes near.
3. **The ground** (`sheetGround.ts`) is read at the vertices of the terrain's mesh of the tile's level, through the terrain's own sampler, channels included, and carried to the cells between them over the mesh's own triangles. So the shoreline lies within about a cell of where the terrain draws it; it is not the same line, because a cell's level comes from the channel at the cell and the mesh's from its vertices, and because the terrain blends a tile with its parent. A few rows are read per frame.
4. **The water** (`waterCells`). Level, depth, flow, turbulence, turbidity and the shore's distance per cell, over that ground. On faces steeper than 45° the ground falls between two of the mesh's vertices by more than the channel's level does, and cells come out dry behind painted water: they take the paint's depth, the nearest water's flow, and white water (`drapeFaces`).
5. **The mesh** (`sheetMesh.ts`). One vertex per cell, relative to an anchor at the tile. Only triangles with water, or with ground the highest tide reaches, are kept. A vertex never lies under what the terrain shows at its place. The water's level runs on under the banks for three cells, so the shoreline is where the sheet meets the ground, not the end of a triangle. Water deeper than 8 m takes one square for 4 × 4 cells.

A tile's vertices reach half a cell over its edge, and the fragment shader cuts it off at the edge itself, so tiles neither overlap nor need skirts. Between 60 and 95% of the range the sheet fades into the painted water. Where two levels meet, a gap of a few centimeters can open; behind it lies the painted water. While a tile is missing, the coarser or finer sheet kept of its place stands in, and where there is none the painted water shows.

The sheet stands 3 cm over the painted water and is moved toward the eye along the line of sight, by 0.4% of its distance and on a fall's face by 2.5 cells more, because the terrain's triangles there are coarser than the sheet's. A move along the line of sight leaves every point's place in the picture alone; a lift would uncover a rim of painted water at each near shore.

## How it looks

`sheetMaterial.ts`, from the bottom up:

- **The bed** is sand, gravel where the current is fast, mud where the water is turbid and slow. It is shifted by the refracted line of sight and lost with depth: red first, so clear shallows turn turquoise and then blue-green. The sea takes the painted sea's colors.
- **Depth added.** Fresh water counts 0.35 m deeper than it is, standing water 1.3 m, so that a shallow river or a pond reads as water from afar and not as wet ground. A deep lake darkens to blue.
- **What the water carries** clouds it by depth and turbidity: brown silt in the warm, milky turquoise rock flour in the cold.
- **Brushstrokes** come from one noise texture (`brushTexture.ts`), smeared along the flow at three sizes, the smallest only near the eye, and across it for the low waves that take the sky in bands. Each reads the texture on a lattice of whole numbers (`BRUSHWORK`), so it repeats within the 4096 m after which the texture coordinates start over, and no tile edge shows. The broad ones are turned against each other, and from afar patches of wind and calm 170 to 540 m wide take over from them: in one line their repeats showed as rows on open water. Two copies half a cycle apart move with the current and fade before the current draws them out of shape. Standing water has strokes across the wind.
- **Sky and sun** use the scene's own `mirroredSky`, light and air. The sun lies on the water in dabs and never burns out.
- **White water** follows the turbulence: streaks with dark water between them in rapids, nearly closed on a fall's face, in patches below it.
- **Mouths.** A river takes on the sea's color over its last 0.4 m of fall.
- **Shores** of the sea and of lakes carry a foam line that comes and goes in about ten seconds, and a fainter one it left behind. Foam is matt: it takes none of the mirrored sky and keeps its own light, so it stays white from low over the water. The line follows the tide: where the tide has moved the shore, the distance to it is the depth over the bed's slope. It is never thinner than two pixels and pales instead. It keeps to water less than about 60 cm deep. Rivers and their mouths have none, out to a little more than half a channel's width past its banks (`openShore`).
- **Swell** at sea is five waves of 45 to 135 m that lift the sheet by up to 0.4 m. They fade out in water shallower than 9 m, in rivers and beyond 1.6 km, where only their shading is left.

## Tides

The tide is one number for the frame, `tidePhase` at the camera, times half the range and the share of it that reaches a place (`tideShare`). At high tide the sheet rises, and the foreshore goes under. At low tide the terrain still draws the sea at 0, so the sheet stays there and paints the bared ground as wet sand or mud: the shoreline moves out, the surface does not sink.

## Costs

Measured in the headless renders of seed 1983 on a machine without a GPU, four cores shared with other work, so a desktop's times should be a good deal lower:

| What                                                  | Cost                                                                                                       |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Reading a tile's ground                               | 90 to 160 ms on average over the tiles built (1.1 to 1.4 s when every cell was read), 4 ms of it per frame |
| The water's cells and the mesh, in one frame          | 15 to 23 ms and 9 to 14 ms per tile                                                                        |
| Sheets and triangles in view, a river from any height | 67 to 89 sheets, 0.14 to 0.24 M triangles, one draw each                                                   |
| The same, over an estuary at eye height               | 137 sheets, 1.9 M triangles (2.6 M on a flat coast): water less than 8 m deep all round                    |
| Vertex data                                           | 88 bytes a vertex: 1.5 MB for a tile full of shallow water, the most                                       |
| Kept                                                  | 160 tiles, the longest unused dropped first                                                                |

At 4 ms a frame a new view on such a machine takes minutes to fill, nearest tiles first; until then the painted water shows. The cost on a GPU is not measured. The fragment shader reads the brush texture 36 times.

## Limits

- The painted water is still shaded under the sheet.
- The sheet's shadows and reflections are the painted water's: none of trees or banks, and no ripples from the wind or the rain.
- A channel narrower than about five cells fades out of the sheet and stays paint.
- At low tide the sea's surface does not sink. That needs the terrain to draw its sea at the tide's level.
- Shores of ponds and rivers can differ from the paint's by up to a cell, so a pixel or two of painted water shows there in places.
- On a face, strips of rock between two streams close over up to four cells from the water: the painted depth that fills the face does not know the channels' edges.
- The brushwork jumps at the edges of the cube's faces, where the texture's axes turn.
- A frozen lake keeps the painted ice, and the sheet is hidden while the terrain is exaggerated.
- Tiles are built on the main thread. A worker with its own copy of the terrain's samplers would take the load off it; the steps above are plain functions of the tile and the ground, so they can move.
