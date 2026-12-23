# P-052: Epic terrain: big forms with a cause

Status: in build order (accepted 2026-12-23, D-960 to D-966; WP-2.155 to WP-2.157, WP-2.72, WP-2.73, WP-2.38)
Date: 2026-12-23
Origin: Niklas, at WP-2.15a's sign-off, 2026-12-23: "organic means it should look natural (or larger than life). Remember to go for epic and spectacular terrain with high interest per square unit" (D-959); before it, D-406, "spectacular over realistic"
Phase: 2, closing, on the world track

## Question

What would make the ground a player travels through spectacular, how do we measure that, and in which order do we build it?

## What the world has today

### Measured on 2026-12-23

P-039 already measures "interest per unit of ground": a traveler runs along the roads, and the tool notes each time something new and large enough comes into view. This proposal ran it again on today's world, over 4,595 km of road and track in 40 zones.

| Measure                                              | Today, 40 zones on five seeds |              Target or earlier value |
| ---------------------------------------------------- | ----------------------------: | -----------------------------------: |
| Median gap between two things worth looking at (G50) |                        20.0 s | 12 s (D-309); 28.6 s at the baseline |
| 90th-percentile gap (G90)                            |                         117 s |          20 s; 141 s at the baseline |
| Quiet share of the travel time (Q)                   |                           92% |             15%; 94% at the baseline |
| Samples with anything in view (coverage)             |                           41% |             90%; 33% at the baseline |
| Zones that meet the target                           |                       0 of 40 |      at least 80% of zones (WP-2.66) |

The interest metric counts how often something comes into view. It says nothing about how large that thing is: a 3 m rise is worth as much as a mountain wall. This proposal therefore adds a second reading, **boldness**, taken every 250 m along the same roads and tracks on the same level-6 tiles.

| Boldness                                                                  | Along roads and tracks |  Random land |
| ------------------------------------------------------------------------- | ---------------------: | -----------: |
| Highest ground in sight within 3 km, as an angle over the horizon: median |                     3° |           4° |
| Places where that angle reaches 10°                                       |                    12% |          26% |
| Places where it reaches 20°                                               |                     2% |           9% |
| Relief within 1 km: median, 90th percentile                               |              61, 189 m |    80, 417 m |
| Relief within 3 km: median, 90th percentile                               |             146, 429 m | 203, 1,023 m |
| A slope of 45° or more within 1 km (50 m of rise over 50 m)               |                   0.7% |         3.9% |
| A wall within 1 km (85 m of rise or more over 50 m)                       |                   0.1% |         1.9% |

Interest has stood still since 2026-12-11. WP-2.62 brought the median gap from 28.6 to 20.5 s; WP-2.63's stamps did not move it, and most packages since then worked on forms too fine for the metric's level-6 tiles to hold.

A traveler almost never sees anything tall. Of 18,979 places along the roads, 0.1% have a wall within 1 km, and the highest ground in sight stands a median of 3° over the horizon, about the width of two fingers at arm's length. Roads avoid steep ground by design, but land chosen at random has a wall nearby in only 1.9% of places, so most of the drama is missing and not merely out of the traveler's way.

The engine can already draw it where the relief is there. In seed 9's Kair Uplands, a young collision range, the skyline's median is 17° and 16% of the places along the roads have a wall within 1 km. That zone is one of 40.

### Why the ground is tame

The world lost its big forms one by one in December, each for a good reason, and nothing took their place. The karst towers went first (D-318), then the granite domes and tors (D-407), the sandstone pillars (D-411), the coastal spires (D-415), and the buttes and mesas (D-418). Every one of them had been placed by a rule or a noise on ground that did not explain it, and Niklas's comments say the same thing each time: "the round hills should come from the relief", "tall unnatural peaks right by the water". What remains of their sort is the 5 to 15 wonders of each world.

Their successors were planned and then postponed. WP-2.72 (rock signatures: domes, dolomite towers, badlands), WP-2.73 (karst) and WP-2.38 (natural landmarks) all stand at _later_. The layered-rock remap (WP-2.71) draws mesas and ledges only where the relief is already there, because it lowers the ground and never raises it, so on low sandstone plains it has little to cut. The packages since then worked at 6 to 500 m across and mostly under 45 m high. They made the ground richer at the player's feet; none of them put anything on the skyline.

The forest hides much of the rest. At the baseline, something was in view 34% of the time with the trees and 81% without them, on the same roads (medians over the zones). Today the 17 measured zones named forest, woods or jungle have a coverage of 9 to 32%.

### Where big forms could stand

Shares of the land by rock and climate, counted on the global grid of the five benchmark seeds:

| Ground                             | Seed 1983 |   4 |   6 |   9 |  14 | Forms it could carry              |
| ---------------------------------- | --------: | --: | --: | --: | --: | --------------------------------- |
| Granite and gneiss                 |       25% | 23% | 39% | 31% | 33% | domes, walls, fins                |
| Layered rock in dry country        |       12% | 15% |  9% |  7% | 18% | mesas, buttes, fins, canyon rims  |
| Limestone                          |       12% | 12% |  6% |  9% | 12% | cliffs, gorges, sinkholes, towers |
| of it warm and wet                 |        4% |  4% |  2% |  3% |  4% | tower and cone karst              |
| Volcanic ash and tuff              |        6% |  7% |  5% |  5% |  5% | steep gorges, badlands            |
| Basalt                             |        3% |  6% |  4% |  6% |  2% | stepped walls, columns            |
| Hard rock, as a share of the shore |       50% | 47% | 65% | 64% | 52% | sea cliffs, stacks                |

Granite and layered dry rock together cover 37 to 51% of the land, so two kinds of country would change a large part of every world.

## Options

**A. More relief everywhere.** Raise the erosion's gain or the tiles' relief. It costs little work, and the mountains would grow taller. But the roads and villages lie on the low ground, which a gain hardly changes, and D-415's coastal spires came from a gain of this sort.

**B. Big forms in the height field.** Each form is a record with a place, a shape and a cause: a mesa, a butte, a fin, a dome, a tower. It stands in the level-6 data, so roads, villages, paths and the map know it and go round it; the detail kernel then draws the same record again with its true walls, because the data's samples lie 48 m apart and spread a 100 m face into a slope of about 64°, while the finest mesh, at 3 m, can hold about 80°. Collision, shadows, paint, snow and forest follow with no extra code, as they did for WP-2.15a's gullies. A height field cannot hold an overhang.

**C. Rock pieces as meshes.** Arches, sea stacks, hoodoos and overhanging walls, which B cannot draw. D-308 parked them because of the seam between a mesh and the ground. The practical-first rule offers an answer: sink the piece's foot several meters into the ground, bank rubble round it and let it share the ground's paint, as WP-2.134's stone blocks do. WP-2.119's obstacle records can carry its collision.

**D. Let the player see them.** Open the forest where a road or path faces a big form, and lead paths past them. The trees cost more coverage than any other cause measured so far, and thinning is a change to one density map.

## Recommendation

Build B first, with D beside it, then C as a small kit. Leave A alone.

### The rule: the rock decides where, drama decides how large

D-415 asks for no thumb on the scale, while D-406 and D-959 ask for drama. Both hold if they govern different things. A form stands only where its rock, climate and relief would make one; once it stands, its size is the largest that still looks natural. Five conditions keep a form from reading as a placed object, each taken from a removal above:

1. **A cause in sight.** A mesa stands before the scarp it was cut from, a dome in the line of its ridge, a tower on the edge of its limestone plateau.
2. **Company.** Forms come in countries 5 to 20 km across, with a dense heart, a loose edge and a few outliers. Outside a country there are none.
3. **No twins.** Each form draws its own outline, height, benches and cap, from at least four base shapes per kind.
4. **A foot.** Talus fans (WP-2.15a) and broken ground lie at every wall.
5. **Room.** Calm land stays between the countries. Villages keep their cozy ground, often with a great form on their horizon.

### Kinds, ranked

Coverage is the mean of the table above. "Rises" is a height chosen for look, to be tuned in frames.

| Rank | Kind                                                       | Rises       |       Land that could carry it | Work                                     | Package           |
| ---: | ---------------------------------------------------------- | ----------- | -----------------------------: | ---------------------------------------- | ----------------- |
|    1 | Mesas, buttes, fins and canyon rims in layered dry country | 80–350 m    |                            12% | medium; carries the frame for all others | WP-2.155, new     |
|    2 | Granite domes, walls and fins along ridges                 | 150–600 m   |                            30% | medium                                   | WP-2.72, moved up |
|    3 | Openings in the forest toward big forms                    | none        |             all wooded country | small                                    | WP-2.156, new     |
|    4 | Tower and cone karst, sinkholes, limestone gorges          | 60–300 m    |                 10%; towers 3% | medium                                   | WP-2.73, moved up |
|    5 | Rock pieces: arches, sea stacks, hoodoos                   | 15–120 m    | shores and the countries above | large                                    | WP-2.157, new     |
|    6 | Wonders reworked and placed in view                        | up to 900 m |                 3 to 8 a world | medium                                   | WP-2.38, moved up |

Mesas come first even though granite covers more land. Their shape is the simplest that tests the frame, they stand in open country where nothing hides them, and the desert's reference paintings show long bare slopes with one low scarp.

### Work packages

1. **WP-2.155 Big forms: the frame, and mesa country.** The boldness reading joins `tools/interest.preview.ts`. A record per form in the world graph (kind, place, outline, height, rock, country), its coarse shape in the tile kernel and its sharp one in the detail kernel with the CPU twin, placement by country. Kinds: mesa, butte, fin. The package starts with three frames of one country on one seed and stops there for Niklas's eye before the other seeds. _Done when:_ in mesa country a wall stands within 1 km of at least 25% of the road samples and the skyline reaches 10° on at least 30%; roads and villages keep clear of every wall; about one mesa in three has a way up that a body can walk; the detail kernel's cost per tile rises by at most a tenth; frames from standing height, 300 m and 3 km on three seeds; Niklas signs off the look.
2. **WP-2.156 Openings in the forest.** Along roads, tracks and footpaths the canopy thins to parkland on the side that faces a big form, a lake or a range, over 100 to 400 m, with soft edges. _Done when:_ coverage on the wooded zones measured here at least doubles, no opening reads as a strip or a clearing cut to a line, and the forest's share of the land falls by less than a point.
3. **WP-2.72 Rock signatures, rescoped** to granite domes, walls and fins, then dolomite towers and conglomerate, on WP-2.155's frame. Slate crests, badlands and tuff gorges follow as a second part.
4. **WP-2.73 Karst**, as P-040 describes it, on the same frame.
5. **WP-2.157 Rock pieces.** Three kinds: a natural arch in fin country, sea stacks off hard cliffs, and capped hoodoos in tuff and sandstone. _Done when:_ a body walks under an arch and round a stack without a snag, no gap or flicker shows at any foot, and the pieces hold a budget of 0.5 ms on the G14.
6. **WP-2.38 Natural landmarks**, as decided in D-130, with the wonders placed where a road, a path or a village sees them.

### Order

After WP-2.124, on the world track: WP-2.155, WP-2.156, WP-2.72, WP-2.151, WP-2.15b, WP-2.73, WP-2.157, WP-2.38, with the rest as it stands. WP-2.123 and WP-2.124 keep their place because the game track waits for them. The gameplay slice's frozen route (WP-2.125b) crosses ground that WP-2.155 may change, so the tool that lays the route out has to be able to lay it out again.

### What it changes

Big forms stand in the level-6 data. `GENERATOR_VERSION` rises with each package that adds a kind, roads and paths align anew, and the contract's digests for sampled heights and the graph move, each time by a commit that names Niklas's approval (WP-2.110d). Walls of 60 to 80° stop a walking body, which makes the ways up part of the design.

### Risks

- **It may look placed again.** The first package stops at three frames for that reason.
- **Walls cost triangles.** The mesh refines where the ground is steep. WP-2.15a's stamps added at most six tiles a view; a wall 200 m high is seen from much farther and will add more. The frame time on the G14 decides.
- **From afar a wall softens.** Coarse levels draw it as a steep cone until the fine ones arrive, so the frames at 3 km matter most.
- **Too much of it.** A world with a tower in every view stops being cozy, and the forms stop being landmarks.

## Decisions needed

- **a. The rule.** The rock decides where, drama decides how large, with the five conditions. _Recommended._
- **b. Boldness as a second measure** beside interest, with WP-2.155's targets inside a country and no target outside one. _Recommended._
- **c. The order** above, with big forms right after WP-2.124 and ahead of WP-2.151 and WP-2.15b. _Recommended._
- **d. Arches, stacks and hoodoos as meshes**, which reopens D-308 and D-406's "no overhangs right now". _Recommended:_ yes, after the height-field forms, three kinds, by sinking the foot instead of stitching it.
- **e. Digests.** Each package brings the contract's height and graph digests to Niklas with before and after. _Recommended_, since forms that the roads do not know would block them.
- **f. Ways up.** About one great form in three can be climbed on foot. _Recommended._
- **g. Openings in the forest** as a rule of the world and not only a later tool of the game director. _Recommended._

## Appendix: how the numbers were made

`tools/interest.preview.ts` with its defaults on `main` at 1393f79 (generator 38), eight zones a seed on seeds 1983, 4, 6, 9 and 14, chosen by the tool from the zones with at least 20 km of road and track. The zones differ in part from the baseline's of 2026-12-11, since the worlds have changed, so the comparison is between medians and not zone by zone. The boldness reading ran in a scratch copy of the same tool: every 250 m along each route, 24 rays over 3 km, heights every 50 m to 1 km and every 150 m beyond, from an eye 2.7 m over the ground, with no trees in the way. Random land is 160 points per seed, uniform over the ice-free land. Level-6 tiles hold samples 48 m apart; WP-2.145's fine relief and WP-2.15a's gullies and fans are not in them, but none of them rises 50 m over 50 m, so they would hardly change the table. The land shares count cells of 1.5 km; dry country is the deserts, shrubland and savanna, and warm and wet the rain, cloud and monsoon forests.

Along the roads, by seed:

| Seed | Places on roads | Skyline, median | 10° or more | 45° slope within 1 km | Wall within 1 km |    G50 | Coverage |
| ---: | --------------: | --------------: | ----------: | --------------------: | ---------------: | -----: | -------: |
| 1983 |           3,795 |            2.0° |          6% |                  0.3% |             0.0% | 18.6 s |      54% |
|    4 |           3,746 |            4.2° |         18% |                  0.4% |             0.0% | 19.1 s |      44% |
|    6 |           3,479 |            2.2° |          3% |                  0.0% |             0.0% | 33.6 s |      27% |
|    9 |           3,967 |            3.7° |         16% |                  2.3% |             0.6% | 16.8 s |      73% |
|   14 |           3,992 |            4.2° |         15% |                  0.4% |             0.0% | 30.0 s |      23% |

## Decision

Accepted 2026-12-23 (Niklas: "Accept the epic terrain proposal with your recommendations"). Decisions a to g hold as D-960 to D-966.
