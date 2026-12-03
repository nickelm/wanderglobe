# P-032: Rolling lowlands

Status: done
Date: 2026-12-02
Origin: Niklas, reviewing WP-2.40 (2026-12-02)
Phase: 2

## Question

Niklas, after WP-2.40's ridge renders: "Overall, I think the mountains are the exciting part; there is very little variation elsewhere. I wish there were more low or round or sweeping hills overall. … Overall, it is the lowlands that are too flat and boring." And on the ranges: "Perhaps there is something about the age of the mountains; not all should be sharp and craggy."

How should the land between the ranges get its hills, and how many kinds of lowland should a world have?

## What the code has today

- **The global grid cannot hold small hills.** Erosion, drainage and the world graph run on the global grid of 1.5 km cells (`docs/world-design.md`, Scale). Anything shorter than about 3 km from crest to crest belongs to the tile kernel. Erosion also lays down alluvial plains, so lowlands leave the global pass smoother than they went in.
- **The tile kernel keeps lowlands nearly flat on purpose.** Its first detail octave has a wavelength of about 2.25 km (`firstOctaveCells` 1.5, `src/world/gpu/tileSynth.ts`). On land its amplitude is `detailPlains` (6 reference meters) × `lowlandDetail` (0.15 where the global slope is under 0.2%, rising to 1 at 1.5%) × `reliefScale` (0.157) × the landform gain (12) × the landscape position (0.25 in valleys to 1 on ridges). On flat land that gives the 2 km octave a height of 0.4 to 1.7 m. On gently sloping land it reaches about 11 m. Finer octaves are smaller still (roughness 0.8). The comment says why: "flat, sediment-filled lowlands stay smooth while hills and mountains stay rough." The design never asked for hills where the global grid has none.
- **Rivers flatten their surroundings.** The floodplain edit lowers the ground to 2 m above the water across 8 channel widths, and at least 250 m, on each side of a slow river.
- **One recipe for every lowland.** The provinces (`src/world/provinces.ts`) distinguish shields, sedimentary basins, soft sediment and glaciated ground, and the lithology distinguishes rock. But the kernel's lowland detail ignores them. Its landform masks (`src/world/gpu/landformMasks.ts`) carry aridity, glaciation, coast and layered rock; two channels of the second word (z, w) are free, and WP-2.40c may take one of them for the ranges' age.
- **Mountain age exists.** `Province.YoungCollision` and `Province.OldMountains` already differ in the global pass: old ranges are 0.75 as high and less ridged (`PROVINCE_RELIEF` in `src/world/elevation.ts`). WP-2.40c (in progress) keys the tiles' crest sharpness to the same age, so young ranges stay craggy and old ones round off.

On a typical lowland, a walker therefore sees a plane with sub-meter ripples to the horizon. The only hills are those the global grid carries: eroded uplands, old ranges, plateau edges.

## Kinds of lowland

Real lowlands vary by rock, ice and age, and each kind has a shape a player can learn to read. These are the kinds a world could draw, each from data the generator already has (Rule 13: the landform comes from tectonics and rock, and climate may gate it):

| Kind           | Shape                                                                                  | From                                                    |
| -------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Downs          | Long smooth swells of 50 to 150 m, 1 to 3 km apart, with dry valleys between           | Soft carbonate rock (chalk-like) in a sedimentary basin |
| Vales          | Broad, low ground between downs or scarps, gently undulating                           | Clay and shale                                          |
| Scarplands     | Long ridges with a steep face on one side and a gentle slope on the other, 50 to 200 m | Layered rock tilted a few degrees, at a basin's rim     |
| Drumlin fields | Elongated whalebacks of 20 to 50 m, aligned with the ice's flow, with small lakes      | Glaciated lowland (the glaciation mask)                 |
| Knoll country  | Rounded rock knobs of 10 to 60 m among lakes and bogs                                  | Shields                                                 |
| Foothills      | Hills that grow in height and steepness toward a range                                 | Distance to mountain uplift                             |
| Plains         | Flat or nearly so                                                                      | Floodplains, deltas, basin cores, steppe                |

Plains stay. The contrast between a flat vale and the downs that rise from it is what makes either worth seeing.

## Options

1. **Turn up the lowland detail.** Raise `lowlandDetail` from 0.15 toward 0.5 or 1, and `detailPlains`. Cost: two numbers, and a new `GENERATOR_VERSION`. The noise is the same everywhere, so the land becomes bumpy rather than sweeping, and every lowland looks alike.
2. **Hill country in the tile kernel.** Add a smooth band of hills, not ridged, of 1 to 6 km wavelength with broad saddles and domed tops. Shape it per kind (table above) through a new mask, baked from province, lithology, glaciation and distance to uplift into the free mask channels: one for how hilly the ground is, one for the kind. Keep floodplains, deltas and basin cores flat.
   - Cost: a few dozen lines in the kernel and the mask bake, and a new `GENERATOR_VERSION`.
   - The roads are aligned anew and the benchmark paths laid out again.
   - The world graph does not change: settlements, rivers and roads are planned on the global grid. Settlement plans will meet more slope; the wall's 70% limit and the plans' terracing need a check.
3. **Hills in the global pass.** Give lowland provinces more uplift variance before erosion, so erosion carves valleys between hills and the map shows them. Cost: the world graph changes (rivers, settlements, roads, zones), and the global grid can only show hills over about 3 km across. Larger and riskier than option 2, and it still needs option 2 for the smaller hills.
4. **Option 2 now, option 3 later if the map needs it.**

## Recommendation

Option 2, as WP-2.41, after WP-2.40. It answers what Niklas sees at walking height, keeps every lowland's cause discoverable (pillar 1), and gives the cozy pillar its framed valleys: hills that close the horizon a kilometer or two away, roads that wind round them, villages in the folds. It needs no change to the world graph.

Judge it on renders of each kind from walking height and from 2 km, before and after, and on level-6 hillshades. Tuning targets:

- on a typical lowland, the horizon is closed by swells one to three kilometers away;
- a third to a half of the lowland reads as hill country;
- floodplains and basin cores stay flat.

P-029's smooth shading on soft ground goes with it. Rounded hills drawn with 6 m facets read as hard planes, so P-029 should follow WP-2.41 directly or be built with it.

The age of mountains is WP-2.40c's question and is not repeated here. If its renders show the old ranges reading too much like the young ones, a later package can carry age into lower, wider valleys and rounder passes as well.

## Decision

Niklas, 2026-12-02: as recommended, option 2 as WP-2.41 after WP-2.40, with P-029's smooth shading following as WP-2.42. He added: "Remember how [the reference theme-park games] work (minus the arbitrary zone boundaries): lots of interesting nooks and crannies. Sometimes dramatic differences in altitude." WP-2.41's scope carries both.

Built as WP-2.41 (2.41a to c), signed off 2026-12-03.
