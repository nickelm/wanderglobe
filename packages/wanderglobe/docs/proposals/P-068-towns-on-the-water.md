# P-068: Towns on the water

Status: in build order
Date: 2026-12-25
Origin: Niklas, 2026-12-25: "We could also have towns that stand on jetties/docks, like Laketown in The Hobbit." and "Yes, write the proposal for towns on jetties"
Phase: 2, closing; boats that sail, 8

Code paths are under `packages/wanderglobe/src/`. Counts are for seed 1983 unless another is named. Nothing was built.

## Question

Which settlements should stand on piles over water, what do they need that the code lacks, and what do we build first?

Shallow shore towns such as Raitu are outside this proposal: they stay on dry ground, as already approved. The counts are those of generator 41; generator 42 gives the planner the finer ground, and with it 104 of the empty settlements have buildings.

## What the code has today

**Some settlements stand in water, or the planner believes so.** Settlements are placed on the coarse map (`world/graph/settlements.ts`). The planner asks the 1.5 km global grid where water is (`render/world/city/cityLayer.ts:366`) and turns away streets and buildings there. On that grid 111 settlements lie in the sea and 106 more in a lake, and none of the 217 gets a building. Seed 4 has 97 and 53.

**Many of them are dry in the drawn world.** I read the kernel's own ground, 48 m between samples, under all 217. A drawn lake is smaller than its grid cells, so 68 of the 106 lake settlements have less than a tenth of their area under water. With 11 on the coast, 79 settlements are empty only because the planner reads the coarse grid.

**Eroa is empty.** It has 15,400 people, a port and shipping routes in the graph, and no building. The render from 700 m, looking north over its center, shows open water.

**Where they stand.** Depth is the median under the built-up circle, at mean sea level. "Sheltered" means that at most 6 of 24 bearings reach 10 km over open water.

| Water as drawn                  | Settlements | Cities and towns | Villages | Hamlets | Proposed place                               |
| ------------------------------- | ----------- | ---------------- | -------- | ------- | -------------------------------------------- |
| Sea, under 5 m, sheltered       | 19          | 0                | 8        | 11      | piles                                        |
| Sea, under 5 m, open            | 27          | 1                | 12       | 14      | dry land                                     |
| Sea, over 5 m                   | 54          | 4                | 26       | 24      | dry land                                     |
| Coast, half dry or more         | 11          | 0                | 3        | 8       | stay; the planner must read the finer ground |
| Lake, under 5 m                 | 3           | 0                | 0        | 3       | piles                                        |
| Lake, over 5 m                  | 29          | 0                | 6        | 23      | the shore                                    |
| Lake over 10 to 50% of the area | 6           | 0                | 2        | 4       | the dry part                                 |
| Lake on the grid, dry as drawn  | 68          | 0                | 11       | 57      | stay; the planner must read the finer ground |

So 22 sites suit piles, 8 of them villages. For the 81 that should leave the sea, the nearest dry ground broad enough lies 1.2 km away at the median and 6.2 km at most.

The tide's range at the 111 sea sites runs from 0.15 to 3.5 m, with a median of 0.5 m. Three of the 19 sheltered sites have more than 2 m. Lakes have no tide.

**Rivers offer little.** The widest is 217 m, and 100 settlements lie near a reach of 80 m or more. The current and the traffic suit a landing on the bank better than a village. I did not sort bays from estuaries.

**Candidate places.**

| Place                        | People | Water                                                                      | Why a town would stand there                                                            |
| ---------------------------- | ------ | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Salreiberg, −38.326, 141.337 | 350    | Sheltered sea, 1.3 m, tide 0.3 m, shore 500 m                              | A calm shallow off a cold desert, where the sea feeds people and the land does not      |
| Lakberg, 10.615, 118.308     | 140    | Sheltered sea, 1.2 m, tide 0.4 m, shore 600 m                              | Nets and drying racks on a flat off a savanna; three tracks bring the buyers            |
| Vaagrei, −29.385, −50.273    | 750    | Sheltered sea, 4.0 m, tide 1.3 m, shore 1,500 m                            | The largest that is wet throughout: water for boats at every house, and safe from raids |
| Eroa, 8.801, 59.414          | 15,400 | Open sea, 5.5 m, tide 0.5 m, dry ground 2.2 km off, 18 of 24 bearings open | The port of a warm coast. Deep and exposed, so this is the case against piles           |

The reasons are readings of the site. The history simulation can replace them in phase 3.

**What exists and what is missing.**

| Part               | The code has                                                                                                                      | Missing                                                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Plan               | Wards, streets, parcels; a port's waterfront of one to five paved blocks with warehouses and a crane (`districts.ts:47`)          | Any plan over water: walkways, platforms, landings. The waterfront is on land and has no quay wall or jetty        |
| Kit                | Timber deck, posts, beams and rails, with feet on the drawn ground (`placeTimber`, `world/structures/bridges.ts:554`)             | A platform wider than a road, junctions, steps to the water                                                        |
| Body               | Decks as solids that carry a walker and roof a swimmer, rails that block (`world/obstacles/solid.ts`), and ramps at a deck's ends | A way out of the water onto a deck; house floors at deck height, since houses stand on the ground under them today |
| Detail by distance | Kits to 600 m, boxes to 2 km, block prisms to 12 km (`profiles/ground.ts:81`)                                                     | The same three steps for decks. Streets are painted on the terrain, which would put them on the lake bed           |
| Tide               | One level for the drawn sea and for the body, on phones too (`docs/water/water-surface.md`, _Tides_)                              | A rule for the deck's height                                                                                       |
| Roads              | Roads aligned to the settlement's center, open water at a high cost (`networks/link.ts:250`)                                      | A road that ends at the shore, and a walkway from there                                                            |
| Ports and routes   | Port sites and shipping routes in the graph                                                                                       | Nothing new for the first package                                                                                  |
| Map                | A cluster of houses per settlement; a pier symbol that no layer uses (`render/map/overlays/mapOverlayLayer.ts:187`)               | A mark for a town on piles                                                                                         |
| Props              | A crane; a size class for craft                                                                                                   | Boats, nets, drying racks                                                                                          |

**Rules that bear on this.** Works stand in shallow sea as models, since the sea is never edited (D-124), so decks and piles are structures like bridges and Rule 12's ground function stays as it is. The generator must not steer the land (Rule 10); choosing how an already placed settlement is built does not. Crossings use a transition for now (D-058), so boats are props.

**Deck height.** A swimmer 1.8 m tall floats with 1.1 m under water, so the head is 0.7 m above it. With the timber deck's 0.64 m of depth, a deck 1.5 m above the highest tide lets a swimmer pass below. That is 1.5 m over a lake and 1.8 m over the mean sea with a range of 0.5 m. Where the range is 3.5 m, the deck stands 5 m over low water, so I would leave out sites with more than 2 m.

## Options

Effort is in packages of the usual size, estimated.

| Option                                                                  | Effort | Changes                                                                                                  | Risks                                                                                 |
| ----------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| (a) Leave the water empty; move the settlements to dry land             | 1 to 2 | The graph's points, so the contract digests and `GENERATOR_VERSION`; roads and plans near the moved ones | Moves settlements in every world. Gives no town on the water                          |
| (b) A jetty quarter on ordinary shore ports                             | 2      | Those towns' plans only                                                                                  | Few risks; also gives no town on the water                                            |
| (c) Whole pile villages and hamlets where the water is shallow and calm | 3      | Plans of the chosen sites; later their roads' ends and a mark in the graph                               | Swimming and falling round many posts; a village may look thin from afar              |
| (d) A pile city at Eroa                                                 | 5 to 7 | As (c), and a city plan, walls, a harbor and new steps of detail                                         | Cost on phones; open water on 18 of 24 bearings; a depth over 5 m at most of the site |

Plans are made on demand, and neither stored nor part of the contract, so (b) and the first package of (c) leave the digests and `GENERATOR_VERSION` alone. A field in the graph is a contract change and needs Niklas's approval.

**Cost on phones.** The timber kit takes 35 triangles per meter of walkway (measured, 4,200 for 120 m). On dry, flat ground the planner gives Salreiberg 61 buildings and 2.9 km of streets, and Eroa 1,312 and 30 km. As walkways in the kit's full detail, those streets would take about 100,000 and 1,060,000 triangles. The style guide allows 300,000 for all buildings in a city view. A pile village therefore needs a plan of its own with about 1 km of walkways, 35,000 triangles near the camera and a plain slab beyond 600 m. A city would need more than that. No phone was measured.

## Recommendation

Build (c), beginning with one village on calm, shallow sea. It fills a place that is empty today and gives (b) its kit. Settle (a) for the other sites at the same time, and park (d) until a pile village has been played. The 79 dry settlements need no piles; the approved ground fix for shore towns could take them along by giving the planner the finer ground.

**First package: Salreiberg.** It contains:

- a small pile plan: a 500 m walkway from the shore, about 500 m of side walkways, a platform with a hall where they meet, about 30 houses on platforms of their own, and landings at the ends;
- a platform and a flight of steps added to the timber kit, with near, middle and far forms;
- solids for the decks, rails, steps and house floors;
- two still props, a rowing boat and a net rack;
- a list of chosen sites holding Salreiberg alone, so every other plan stays the same byte for byte.

No aligned road leads there, only a track, which the world view does not draw. The walkway starts on the shore, and roads that end at a landing wait for the second package.

_Done when_ a walker goes from the shore to every house without a jump or a gap; at high tide a swimmer passes under the decks and climbs out by the steps; no house or pile floats at any level of detail; renders from the shore, from a deck and from 2 km read as a village on the water; the village stays under 60,000 triangles and 10 draw calls beyond the houses' own; a phone holds its frame rate there within 10% of the shore nearby; and the contract digests are unchanged.

**Second package:** the site rule (median depth under 5 m on the finer ground, sheltered, tide range at most 2 m), the other sites, road ends at the landing, the mark on the map and in the graph, and the other settlements moved to dry land. It changes the contract and `GENERATOR_VERSION`. **Third package:** the jetty quarter for shore ports, from the same kit.

## Questions for Niklas

1. Should every suitable site become a pile village, about 20 on seed 1983, or only a few, so that each is a find? I recommend all of them, since 20 among some 14,800 settlements are already rare.
2. May the settlements in deep or open water move to the nearest dry land? This changes the graph and the contract digests.
3. Should Eroa move to the coast with them, or wait in place for a pile city? I recommend moving it, since it can return to the water later.
4. May boats lie still at the landings until phase 8 decides how ships travel?

## Decision

Niklas, 2026-12-26: "1. Yes; 2. Yes; 3. Yes; 4. Yes. As you recommend." Every suitable site becomes a pile village (1); the settlements in deep or open water move to the nearest dry land, for which the graph and the contract's digests change (2); Eroa moves with them (3); boats lie still at the landings until phase 8 (4). Decision log D-1250.

And: "having water by a city is a good idea ... We need to have harbor cities of course." So the third package, the jetty quarter for shore ports, is wanted and no option; and the rule that keeps shore towns dry (generator 42) must leave the coves beside a town (D-1251). The packages are not in the build order yet.

Order, Niklas, 2026-12-26: "Yes, build the harbor quays and jetties right after Salreiberg". So: Salreiberg (WP-2.200), the harbors of shore ports (WP-2.201), then the other pile villages, the move to dry land and the road ends (WP-2.202).

Built, 2026-12-26 (WP-2.200, signed off the same day): the first package, beside the grown planner instead of the ward planner the counts above were made with. The build order has what it holds; one village stands at 30 houses and 1,027 m of walkways. The phone's frame rate in _Done when_ is not measured.

Built, 2026-12-26 (WP-2.201, waiting for sign-off): the harbors of the grown planner's shore ports. A hamlet's jetty is built and tested on made ground only: no hamlet of seeds 1983 and 4 is a port.

Built, 2026-12-27 (WP-2.202, waiting for sign-off): the site rule and the other pile villages, the settlements moved to dry land, the ports founded at their water, and the road ends (`src/world/settlements/ashore.ts`). A mark on the map is not built.
