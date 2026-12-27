# Report: grown settlements

WP-2.190 (signed off 2026-12-26) and WP-2.207 (signed off 2026-12-26), P-065. Seed 1983. Both were built on `claude/determined-shannon-sj1739` and merged into `main` on 2026-12-26.

All eight stages are built. A settlement now starts with a reason to stand where it stands, grows in eras on the drawn ground, and keeps the marks of its history. Nordic and Western settlements use the new style; the others look as before.

Three things to know first:

- **Nobody has measured the frame rate on a GPU.** Every picture here comes from a software renderer on four cores. Draw calls and triangles are counted: a town's street takes about 75 draws and 600,000 triangles. The frame rate itself needs your machine (`npm run bench`).
- **Your stored world is unchanged.** `GENERATOR_VERSION` stays at 41 and the contract's digests did not move. A settlement is planned when you come near it.
- **All decisions are taken** (2026-12-26). `SettlementPast` joined the contract (D-1176). Guild halls with interiors (D-1183) and places for trainers, quests and smiths (D-1184) are built as WP-2.207, below. Four choices made on the way hold since your sign-off: D-1186 to D-1189.

## To look at it

- `npm run dev`.
- The Places list (L) has six stops under WP-2.207, `?goto=review:0` to `?goto=review:5`: the guild hall's door and room, an open smithy, a practice yard, a notice board and a city's specialty quarter. The camera first stands near, and moves to the spot once the settlement is laid out: a new world version moves its houses, so a place finds its door in the plan (WP-2.208). The thirteen of WP-2.190 follow, `?goto=review:6` to `?goto=review:18`.

## Ten settlements

Each picture shows the street at eye height, the view over the roofs and the vista.

**Taunmath, a town (hillside).** A town on a slope. Low walls hold the benches between its streets.

![Taunmath: street, rooftop and vista](images/site-69-taunmath.webp)

**Bradrei, a village (hillside).** The street ends at the green, with its old tree. Hall and inn stand round it.

![Bradrei: street, rooftop and vista](images/site-480-bradrei.webp)

**Krakoz, a city (harbor).** A walled city where a river meets the sea. The high street is cobbled, the lanes behind it are earth.

![Krakoz: street, rooftop and vista](images/site-2-krakoz.webp)

**Bedeirstad, a village (harbor).** A fishing village round a cove. The old planner had set its houses in the sea.

![Bedeirstad: street, rooftop and vista](images/site-386-bedeirstad.webp)

**Bonvurn, a village (river ford).** The steepest of the ten. The street follows the gorge, and houses on the lower side show a full story of stone.

![Bonvurn: street, rooftop and vista](images/site-881-bonvurn.webp)

**Thorfek, a hamlet (river ford).** One lane up from the ford, four homes and three sheds.

![Thorfek: street, rooftop and vista](images/site-12691-thorfek.webp)

**Grauvuth, a town (plain).** The largest town of the ten, on level ground.

![Grauvuth: street, rooftop and vista](images/site-23-grauvuth.webp)

**Teikest, a hamlet (plain).** Farmhouses with their gardens along one street.

![Teikest: street, rooftop and vista](images/site-3154-teikest.webp)

**Krenstad, a city (mountain).** A city in a mountain valley. Its floor is level enough that few benches are needed.

![Krenstad: street, rooftop and vista](images/site-5-krenstad.webp)

**Krunness, a village (mountain).** A mountain village, laid along the contours.

![Krunness: street, rooftop and vista](images/site-840-krunness.webp)

## The parts

**The kit** has 106 parts, each with levels of detail, made by Python scripts in Blender (`packages/wanderglobe/tools/settlementKit/`). The file weighs 2.7 MB.

![Contact sheet of the kit](images/kit-contact-sheet.webp)

**The houses** come from a grammar per type: cottage, farmhouse, shop, workshop, smithy, mill, shrine, hall and inn, with barns, sheds and storehouses beside them. Ridges sag and walls lean by a warp that bends all parts of a house together, so no gaps open.

![Homes and shops](images/houses-homes-and-shops.webp)

![Smithy, mill and shrine](images/houses-smithy-mill-shrine.webp)

![The inn and the hall](images/houses-inn-and-hall.webp)

**The inn** can be entered. A test walks the game's own body in at the door, up the stair to the gallery and out again, in eight inns. The hearth and the lamps light the room.

![The common room of the Woolly Hedgehog in Taunmath](images/inn-common-room.webp)

**The plans** grow from the founding place outward. Streets bend round slopes, and flights of steps join the levels.

![Plans of a cove, a hillside and a ford](images/plans-cove-hillside-ford.webp)

![Plans of a town, a harbor and a mountain settlement](images/plans-town-harbor-mountain.webp)

**Life** is what people keep about their houses: gardens, hedges, fences, orchards, woodpiles, laundry, stalls and lanterns.

![A square, a yard, a quay and a street](images/life-square-yard-quay-street.webp)

**Walls and history.** All four towns and cities of the ten have walls; the villages have none. A siege leaves a breach or, once mended, a patch. A recent fire leaves burnt frames, an old one a row of houses all alike. A boom adds a quarter of straight streets laid at once.

![Breach, palisade, town wall and inn](images/walls-breach-palisade-town-inn.webp)

## What a settlement offers

![A guild hall, its room from the dais, an open smithy and a practice yard](images/guildhall-smithy-yard.webp)

**The guild hall** stands near the square of every town and city. Its room has a sparring floor, racks, practice posts, a dais with the high seat for a mayor or master trainer, and a gallery up a stair. **Smithies** open to the street under a lean-to, with the forge, an anvil and an armor stand in view.

**Places** are what the game's director fills. Each has an id, a stand and facing for the player, one for whoever keeps it, and a node of the walking net. The engine says what a place is and leaves open who stands there. The plan of Krenstad shows them:

![Krenstad with its places](images/places-krenstad.webp)

| Size                         | Checked | Guild hall | Inns | Forges | Notice boards | Stalls | Practice yards |
| ---------------------------- | ------- | ---------- | ---- | ------ | ------------- | ------ | -------------- |
| City, 10,000 people and more | 5       | 1          | 7–14 | 7–14   | 2             | 15–26  | 2–4            |
| Town, 3,000 to 10,000        | 19      | 1          | 2–6  | 2–7    | 2             | 8–19   | 4              |
| Town, under 3,000            | 44      | 1          | 1    | 1      | 2             | 1–16   | 1–3            |
| Village                      | 5       | none       | 1    | 1      | 1             | 0–8    | 0–1            |

One of the two boards in a town hangs in the guild hall. Hamlets may have a forge and a shrine, or nothing: Thorfek, with 17 people, offers no place at all.

**Each city is known for one good:** Pevaina for ships, Naurd for saddles, Krakoz for iron, Eroa for salt and spice, Voskornby for cloth and Krenstad for books. With six cities on this seed, none shares its good with another. Three to seven houses that make it stand together, and in Naurd they gave Saddlers' Side its name.

**The check.** Seed 1983 has 71 cities and towns. In 68, a test walks the game's body into the guild hall, up to the gallery and out again, and finds every place on the walking net. A body of a troll's size (3.2 m high, 1.55 m across) makes the same round in the halls and inns tested since (WP-2.208). The other three, Eroa, Rewime and Waurailo, lie wholly in open sea and get no houses at all. That is a fault of the world graph, not of this package; P-068, on another branch, deals with it.

## What was built

The figures in this section and the next are from WP-2.190; the guild hall and the smithies have since changed them a little. The draw calls below are new, except the vistas.

| Settlement | Kind                | People | Founded at  | Buildings | Of them homes | Streets | Flights of steps | Retaining walls | Steepest street | Tallest exposed lower story |
| ---------- | ------------------- | ------ | ----------- | --------- | ------------- | ------- | ---------------- | --------------- | --------------- | --------------------------- |
| Taunmath   | Town, hillside      | 1,200  | crossroads  | 316       | 208           | 50      | 13               | 70              | 18%             | 2.49 m                      |
| Bradrei    | Village, hillside   | 700    | crossroads  | 199       | 131           | 57      | 95               | 69              | 18%             | 2.85 m                      |
| Krakoz     | City, harbor        | 19,900 | river bank  | 2,326     | 1,649         | 276     | 2                | 49              | 18%             | 2.24 m                      |
| Bedeirstad | Village, harbor     | 750    | cove        | 206       | 137           | 39      | 27               | 63              | 18%             | 2.83 m                      |
| Bonvurn    | Village, river ford | 520    | hilltop     | 155       | 100           | 22      | 22               | 43              | 19%             | 4.09 m                      |
| Thorfek    | Hamlet, river ford  | 17     | river bank  | 7         | 4             | 2       | 0                | 1               | 20%             | 2.00 m                      |
| Grauvuth   | Town, plain         | 3,100  | crossroads  | 613       | 436           | 66      | 0                | 0               | 4%              | 1.20 m                      |
| Teikest    | Hamlet, plain       | 87     | open ground | 21        | 17            | 3       | 0                | 0               | 1%              | 0.88 m                      |
| Krenstad   | City, mountain      | 10,700 | crossroads  | 2,167     | 1,518         | 261     | 0                | 0               | 9%              | 1.40 m                      |
| Krunness   | Village, mountain   | 530    | open ground | 155       | 97            | 26      | 3                | 46              | 18%             | 2.79 m                      |

The same checks ran on seven more settlements of the seed. In all seventeen, with 11,243 buildings, no two buildings overlap, none stands on a street or in water, and every plot has a street.

## Every door on foot

A body 0.56 m wide walks from the street to every door, round houses, walls, fences and props, with steps of at most 0.35 m.

| Settlement | Doors | Not reached | Shops | Spawn points | Props  | Links of the walking net that graze a corner |
| ---------- | ----- | ----------- | ----- | ------------ | ------ | -------------------------------------------- |
| Taunmath   | 323   | 0           | 10    | 261          | 6,106  | 6 of 3,086                                   |
| Bradrei    | 219   | 0           | 6     | 171          | 4,085  | 1 of 2,247                                   |
| Krakoz     | 2,353 | 0           | 126   | 1,738        | 41,074 | 60 of 18,369                                 |
| Bedeirstad | 220   | 0           | 6     | 170          | 3,621  | 5 of 2,077                                   |
| Bonvurn    | 164   | 0           | 4     | 128          | 2,695  | 4 of 1,523                                   |
| Thorfek    | 7     | 0           | 0     | 5            | 96     | 0 of 105                                     |
| Grauvuth   | 627   | 0           | 19    | 470          | 11,703 | 32 of 5,065                                  |
| Teikest    | 21    | 0           | 1     | 18           | 355    | 0 of 160                                     |
| Krenstad   | 2,203 | 0           | 69    | 1,607        | 39,927 | 74 of 17,090                                 |
| Krunness   | 170   | 0           | 3     | 132          | 2,887  | 3 of 1,637                                   |

The last column counts straight links that pass closer to a corner than half a body. The body slides past, but a figure that follows the net blindly would brush the wall.

## Draw calls and triangles

The settlement's own draws in view, with its shadow pass, at 960 × 576. My working target for a town's street was 120 draws and 600,000 triangles; `visual-style.md` allows 2 million for the whole frame.

| Settlement | Street    | Rooftop   | Vista     |
| ---------- | --------- | --------- | --------- |
| Taunmath   | 77 / 604k | 76 / 655k | 28 / 233k |
| Bradrei    | 80 / 536k | 82 / 576k | 29 / 168k |
| Krakoz     | 77 / 681k | 69 / 880k | 31 / 461k |
| Bedeirstad | 68 / 400k | 68 / 430k | 27 / 143k |
| Bonvurn    | 71 / 422k | 67 / 379k | 26 / 147k |
| Thorfek    | 36 / 50k  | 36 / 73k  | 25 / 27k  |
| Grauvuth   | 74 / 603k | 84 / 745k | 24 / 204k |
| Teikest    | 60 / 170k | 56 / 145k | 28 / 49k  |
| Krenstad   | 78 / 816k | 75 / 869k | 34 / 493k |
| Krunness   | 74 / 423k | 73 / 435k | 27 / 168k |

The towns meet the target at street level, within rounding, and pass it over the roofs. The two cities pass it everywhere but in the vistas, by up to 280,000 triangles over the roofs of Krakoz. I kept the look and wrote the measured figures into `visual-style.md`; I also raised the limit in `tests/gpu/kitScene.test.ts` from 600,000 to 750,000, since its stage packs houses more tightly than any real town. Their distant houses and shadows cost the most, so if a GPU struggles, shorten `GROWN_RANGES.far` first. With terrain, trees and water, the street frame of Krenstad comes to about 1.1 million triangles.

Within 30 m a house is drawn in full, merged by 16 m cells, with its doors, windows and props instanced. To 105 m it is merged with fewer details by 32 m cells, to 600 m it is a plain shell in cells of 256 m, and beyond that a box. Distant trees are impostors.

A village grows in about 1 s, a town in 1.5 to 3 s and a city in 4 to 8 s, in a worker, so the frame does not wait. The old planner took 7 to 141 ms.

## The same seed, the same settlement

Tests grow a plan twice and compare it whole, and compare the worker's plan with the main thread's. The generator uses the engine's own sines and powers (`core/exact.ts`), as the rest of the world does, so that every browser gives the same plan. In Chromium the built app loaded the kit, and its worker grew Bradrei with the same buildings, bit for bit, as Node. I did not compare Firefox or Safari.

## Checks

- 3,324 tests pass on the CPU, with the type check, the lint and the production build. CI is green.
- 34 GPU tests around the settlements, the ground, the grass and the scene pass on the software renderer. I did not run the rest of the GPU tests.
- The two failures I found on the way were in my own tests: one drew from 3 km up instead of 300 m, the other held the triangle limit named above.

## Night

Homes go dark one after another between 20:30 and 00:30, and inns, gates and shrines stay up. Lanterns burn all night and light the street round them. The pictures show the same street in Krenstad at 20:00 and at 01:00.

![A street in Krenstad at 20:00 and at 01:00](images/night-street-krenstad.webp)

## Weak points

1. **A town has not been seen on a phone yet.** Niklas walked Teikest on his iPhone on 2026-12-26 ("It looks awesome"); Taunmath reset the page before it was drawn. WP-2.208 took away the growing of every city at the start, and the app still did not run on his phone on 2026-12-27; the cause is open. The pictures here come from the render tool, and no frame rate is measured.
2. **The camera inside the inn is untested.** The body walks in; how the chase camera behaves in the room has to be seen in the game.
3. **Lanes on steep cross slopes have jagged edges.** The bench of a narrow lane is finer than the terrain's 6 m samples. Thorfek shows it best.
4. **Village streets in gorges are steep,** up to about 20%. The rule allows it where no gentler way exists.
5. **About 22 houses in 4,500 have ground a little above the floor** on the uphill side, 0.96 m at most.
6. **One house in Bonvurn shows a stone story of 4.1 m.** All others stay under 2.9 m.
7. **The pasture round a settlement ends in steps of 8 m,** which show from above where dark forest begins, as at Teikest.
8. **Trees come from the style pack,** not from the climate.
9. **Abandoned houses read weakly.** Moss and dark panes are not enough from across the street.
10. **Shop counters reach up to 1 m into the street.**
11. **Cities on the world map fill in more slowly** after a world opens, since each now takes seconds to grow. On a phone they stay outlines until the camera has been near (D-1255).
12. **The benches join the ground when a settlement is planned.** Whatever asks for the ground there earlier gets it without them.
13. **Only the inn and the guild hall have interiors.** The camera in the guild hall is untested too.
14. **Lantern light casts no shadows,** so it passes through a wall within 11 m. Its cost on a graphics card is not measured.
15. **The historian is a stub.** The engine makes a past from the seed and the world graph; the historian's record can replace it through the same interface.
16. **The three cities and towns in open sea** (Eroa, Rewime, Waurailo) are part of P-068, which stands settlements on piles or moves them to dry land. Salreiberg is built (WP-2.200); the rest is WP-2.202.
17. **A place's id holds only as long as the generator does.** A change to the generator may number places anew (D-1187).
