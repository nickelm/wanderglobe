# The water's surface

The terrain draws the world's water as paint: its fragments shade the sea, the lakes and the rivers on the ground's own mesh. This layer draws the water a second time, as a surface of its own over the painted one, from the cells of `water-data.md`. It is off by default. The code is in `packages/wanderglobe/src/render/world/water/surface/`; nothing else in the renderer knows of it.

## The switch

| Where            | How                                                                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The app          | `?waterSurface=1`                                                                                                                                             |
| Headless renders | `WATER_SURFACE=1` with `tools/render.preview.ts`; `WATER_TIDE=-1` to `1` sets the tide as a share of half its range, in place of the time's own               |
| Another program  | `attachWaterSurface(view)` from `@nickelm/wanderglobe/render`, `update(eye)` in `WorldScene.beforeDraw` before each frame, and `dispose()` before the scene's |

Without the switch no object is made, no tile is built and no draw is added.

## How a sheet is made

1. **Tiles** (`sheetTiles.ts`). The ground within 7 km of the camera is cut into tiles of level 7 to 12, finer near the eye. A tile has 128 cells along an edge: 1.5 m at level 12.
2. **Where water can be** (`sheetReach.ts`). Reading the drawn ground is the dearest step. Blocks of 4 × 4 cells near a channel, a pond, a lake's shore or the coast are read in full; the rest take the height of the terrain's data.
3. **The ground** (`sheetGround.ts`) is read at the vertices of the terrain's mesh of the tile's level, through the terrain's own sampler, channels included, and carried to the cells between them as the mesh carries it. So the shoreline lies where the terrain draws it. A few rows are read per frame.
4. **The water** (`waterCells`). Level, depth, flow, turbulence, turbidity and the shore's distance per cell, over that ground.
5. **The mesh** (`sheetMesh.ts`). One vertex per cell, relative to an anchor at the tile. Only triangles with water, or with ground the highest tide reaches, are kept. A vertex never lies under what the terrain shows at its place. The water's level runs on under the banks for three cells, so the shoreline is where the sheet meets the ground, not the end of a triangle. Water deeper than 8 m takes one square for 4 × 4 cells.

A tile's vertices reach half a cell over its edge, and the fragment shader cuts it off at the edge itself, so tiles neither overlap nor need skirts. Between 60 and 95% of the range the sheet fades into the painted water. Where two levels meet, a gap of a few centimeters can open; behind it lies the painted water. While a tile is missing, the coarser or finer sheet kept of its place stands in, and where there is none the painted water shows.

The sheet stands 3 cm and 1.1 pixels over the painted water and is drawn a little nearer the eye, on a fall's face by 2.5 cells, because the terrain's triangles there are coarser than the sheet's.

## How it looks

`sheetMaterial.ts`, from the bottom up:

- **The bed** is sand, gravel where the current is fast, mud where the water is turbid and slow. It is shifted by the refracted line of sight and lost with depth: red first, so clear shallows turn turquoise and then blue-green. The sea takes the painted sea's colors.
- **Depth added.** Fresh water counts 0.35 m deeper than it is, standing water 1.3 m, so that a shallow river or a pond reads as water from afar and not as wet ground. A deep lake darkens to blue.
- **What the water carries** clouds it by depth and turbidity: brown silt in the warm, milky turquoise rock flour in the cold.
- **Brushstrokes** come from one noise texture (`brushTexture.ts`), smeared along the flow at three sizes, the smallest only near the eye, and across it for the low waves that take the sky in bands. Two copies half a cycle apart move with the current and fade before the current draws them out of shape. Standing water has strokes across the wind.
- **Sky and sun** use the scene's own `mirroredSky`, light and air. The sun lies on the water in dabs and never burns out.
- **White water** follows the turbulence: streaks with dark water between them in rapids, nearly closed on a fall's face, in patches below it.
- **Mouths.** A river takes on the sea's color over its last 0.4 m of fall.
- **Shores** of the sea and of lakes carry a foam line that comes and goes in about ten seconds, and a fainter one it left behind. Rivers and their mouths have none.
- **Swell** at sea is five waves of 45 to 135 m that lift the sheet by up to 0.4 m. They fade out in water shallower than 9 m, in rivers and beyond 1.6 km, where only their shading is left.

## Tides

The tide is one number for the frame, `tidePhase` at the camera, times half the range and the share of it that reaches a place (`tideShare`). At high tide the sheet rises, and the foreshore goes under. At low tide the terrain still draws the sea at 0, so the sheet stays there and paints the bared ground as wet sand or mud: the shoreline moves out, the surface does not sink.

## Costs

COSTS

## Limits

- The painted water is still shaded under the sheet.
- The sheet's shadows and reflections are the painted water's: none of trees or banks, and no ripples from the wind or the rain.
- A channel narrower than about five cells fades out of the sheet and stays paint.
- At low tide the sea's surface does not sink. That needs the terrain to draw its sea at the tide's level.
- The brushwork jumps at the edges of the cube's faces, where the texture's axes turn.
- A frozen lake keeps the painted ice, and the sheet is hidden while the terrain is exaggerated.
- Tiles are built on the main thread. A worker with its own copy of the terrain's samplers would take the load off it; the steps above are plain functions of the tile and the ground, so they can move.
