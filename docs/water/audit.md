# Water audit: how the code makes rivers, lakes, coasts and valleys today

2026-12-23, stage 1 of the overnight water session. This file describes `main` at `6299be2` (generator 38). Paths are under `packages/wanderglobe/src/` unless they start elsewhere. The numbers come from seed 1983 on the shipped 512² global grid; `tools/water.preview.ts` with `WATER=0` measures them again.

## 1. The chain today

| Step          | Code                                                                         | What it decides                                                                                                                |
| ------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Drainage      | `world/drainage.ts`                                                          | Fills depressions, routes each 1.5 km cell to one lower neighbor, accumulates runoff into a mean annual discharge `Q` (m³/s).  |
| River network | `world/rivers.ts` (`RIVER_TUNING`)                                           | A cell is a river at `Q` ≥ 20; heads trace upstream to `Q` ≥ 4. Width is 4·√`Q`.                                               |
| Planform      | `world/riverIndex.ts` (`meander`, `wander`), `world/channels/`               | A sine train for most lowland rivers; 300 iterations of migration for rivers wider than 80 m and flatter than 0.001.           |
| Profile       | `riverIndex.ts` (`riverProfiles`)                                            | A surface that never rises downstream, stepped every 75 m where steep.                                                         |
| Ground        | `world/gpu/tileSynth.ts` (`carveRivers`)                                     | Cuts the channel and its valley into the level-6 tiles, on 48 m samples.                                                       |
| Lakes         | `finishWorld.ts`, `tileSynth.ts` (`lakeLevelAt`)                             | Depressions at least 3 m deep keep water; open lakes under 6 cells are filled.                                                 |
| Small ponds   | `graph/landforms.ts`, `gpu/landformStamps.ts`, marsh pools in `tileSynth.ts` | Kettles on a 380 m lattice in ice country; pools on wet flats.                                                                 |
| Coast         | `tileSynth.ts`                                                               | Cliffs, beaches, skerries, fjord sounds. Deltas from river mouths at least 140 m wide.                                         |
| Drawing       | `render/common/water/`                                                       | The terrain's fragment shader paints a river where the fragment lies within half a width of a segment. There is no water mesh. |

The drainage network itself is sound: discharge accumulates correctly, surfaces descend, and the river index already gives every reader (tiles, roads, towns, map, bridges) one set of lines. This session keeps it as the backbone.

## 2. Measurements

| Quantity                                                              | Seed 1983 today                                         |
| --------------------------------------------------------------------- | ------------------------------------------------------- |
| Land cells / cells with `Q` ≥ 1 m³/s / ≥ 20 m³/s                      | 471,933 / 45,807 / 6,963                                |
| Rivers drawn                                                          | 656 lines, 17,632 km; 0.016 km of river per km² of land |
| Channel width, by length: 5th, 50th, 90th, 99th percentile, maximum   | 10, 22, 53, 79, 109 m                                   |
| Length wider than 100 m / 200 m                                       | 20 km / 0 km                                            |
| Sinuosity of lowland reaches (gradient under 0.002): 10th, 50th, 90th | 1.00, 1.00, 1.78                                        |
| Bank height within 15 m of the water's edge: 10th, 50th, 90th         | 0.1, 1.0, 2.6 m                                         |
| Ground 5 m past the edge, over the water: median                      | 0.2 m                                                   |
| Stations where ground beside the river lies under its water           | 21%                                                     |
| Migrated rivers / oxbows                                              | 3 / 12                                                  |
| Deltas                                                                | 0                                                       |
| Waterfalls or rapids recorded                                         | none; the code has no such record                       |

## 3. Causes

### All rivers have the same narrow width

1. **The width law takes the wrong discharge.** Regime equations relate width to _bankfull_ discharge, the flood that shapes the channel, which is several times the annual mean. The code puts the annual mean into 4·√`Q`. On a planet of 500 km radius the largest river carries 736 m³/s, so the law gives 109 m where a bankfull law gives about 250 to 300 m.
2. **The network starts late.** Only trunks with `Q` ≥ 20 exist, so the narrow end of the range (streams of 1 to 8 m) is missing. 85% of the river length is 10 to 53 m wide, and rivers within view of each other are nearly equal.
3. **There is one channel type.** Gradient, sediment and climate change nothing about a channel's width or form.

### Banks are flat

1. **The carve starts at the water.** `carveRivers` sets the ground at the water's edge to the water level and lets it rise at a constant 4% (`bankSlope` 0.04): 0.2 m at 5 m from the edge, 1.6 m at 40 m.
2. **The data cannot hold a bank.** The carve writes 48 m samples. A channel of 22 m is under half a sample wide, so its bed and banks are a smooth dip between samples.
3. **The water is paint on the bed.** The shader colors the ground inside the channel. The surface the index computes never reaches the drawing, so the drawn water lies wherever the ground lies and no bank can stand above it.
4. **Paint and carve disagree.** The painted edge wanders up to 40 m from the carved channel (`NATURAL_BANKS`), a decision taken to hide straight edges. It puts water up the valley side in places, a likely cause of many of the 21% above.

### Valleys are too regular

1. The same 4% slope applies to every river, whatever its rock, gradient, climate or glacial history, out to 2.5 km.
2. The cross-section is a function of the distance to the line alone. Its contours run parallel to the river, and nothing (no spur, gully or tributary hollow) breaks them.
3. The floodplain needs a river at least 60 m wide, so 90% of the river length has none. No terraces, levees or canyons exist.
4. The stream-power erosion that shapes the mountains works on 1.5 km cells. Between that and the 48 m tiles only the constant slope acts.

### Meanders are too regular

1. Rivers under 80 m wide take a sine with a small third harmonic, at a wavelength of 11 widths. Consecutive bends are copies.
2. Migration, which gives natural bends, needs 80 m and a gradient under 0.001. Three rivers in the world pass.
3. More than half of the lowland length is straight: the sine's amplitude fades above a gradient the lowlands often exceed, and short reaches between junctions never leave their straight ends.
4. The migration model has no variation in the banks' strength, so it also tends toward even bends.

### No deltas, falls, rapids or dams

- Deltas need a mouth 140 m wide. The widest river has 109 m.
- Steps in the profile come every 75 m of length where the gradient is steep. They ignore rock, faults and hanging valleys, and are a few meters high at most (75 m times the gradient). Nothing records them.
- No code makes a dam of any kind.

### The small volcanic pools

No feature of that name exists. The best match is the **kettle ponds** (`LandformKind.Kettle`), and this is a reading of the brief, not a certainty:

- `HARD[Rock.Ash]` is 0.3, the soft end of the kettle's rock gate, so kettles may stand on volcanic tuff in cold mountains. Seed 1983 has kettle fields in its volcanic arc (for example thirteen within 2 km of 51.92°, 114.25°).
- Each pond is a perfect circle of 30 to 100 m radius on 48 m samples: one to four samples per radius.
- The water level comes from a smoothed height. Where the true ground is lower, the kernel builds a flat-topped cone up to 38 m high to hold the pond; where it is higher, it cuts a 24° funnel up to 85 m deep. Both look like small craters.
- Every pond has 0.3 m of freeboard and neither inlet nor outlet. The lake shader's 54 m surf band covers most of the surface with rings.

The second candidate, the caldera wonder's crater lake, is a near circle of 7 km whose inner walls lose all tile detail.

### Faults found later in the night

Two more causes lay in the drawing (`render/world/water/waterShading.ts`), not in the ground. They came to light once the ground was right:

- **Lakes and ponds drew the sea's surf.** The shader takes the distance to the shore from a field that measures lakes only near their edge. Farther in it holds the distance to the sea, negative on high ground, which reads as "on the beach". A pond lay under foam from shore to shore, which is much of what made the old pools look wrong.
- **Small water burnt out white.** The sun's glint on rough water had no term for the slopes that hide each other at a low angle. Ripples turned from the eye threw the sun back up to 250 times over, so a distant stream was a white line.

One lay in the plan of this session. The world stores a lake as whole cells of 1.5 km, and the terrain draws it smaller than that. The plan first left the river to the lake in all of a lake's cells, so in a chain of lakes the river vanished on the dry ground between them: 12 % of the river length it had left to lakes. The plan now asks the drawn ground (D-1011), and under 1 % is left. `tools/waterChecks.preview.ts` counts it.

## 4. Constraints on a fix

- **The contract is pinned.** The coarse fields, the graph and the sampled global heights may change only with Niklas's approval (D-601). `riverWidth` feeds the graph (bridges, towns). The water stage therefore leaves `rivers.ts`, the graph and `GENERATOR_VERSION` alone and works on top of the stored world.
- **One ground function** (Rule 12). Carving below 48 m has to go through the edit stack, whose GPU and CPU twins agree within a centimeter.
- **The index is shared.** Every stream added to `RiverIndex` costs the road planner a crossing. The index must hold rivers; small streams need their own source.
- **The fragment shader is full.** The terrain material already binds all eight storage buffers WebGPU guarantees.

## 5. Design that follows

1. **A water plan** (`world/water/`), computed once per world from the stored fields: a type, a bankfull discharge, a width, a depth, banks, a valley form and events (falls, rapids, mouths, dams) per river reach.
2. **Regional refinement on demand.** A region is a level-6 tile. Small streams, valleys and channels in it are pure functions of the plan and of position, read with a margin wider than their reach. Neighbors compute the same value on a shared edge, so there is no seam to stitch.
3. **Two scales of carving.** The tile kernel shapes the valley on 48 m samples. The edit stack cuts the channel (bed, bank, cut bank, point bar, levee) at the mesh's own spacing, down to 3 m.
4. **The water gets its own surface**: the level from the plan, and the bed under it.

![Seed 1983 today: a river of 90 m at 28.80°, −68.35° and the largest mouth at 30.89°, −63.75°](images/audit-river-before.webp)

_Seed 1983 before this session. Left: the largest migrated river; a detached oxbow crosses it, and the ground beside it is level with the water. Right: the mouth of the largest river (736 m³/s), a uniform channel that ends in a bay without a delta._
