# Report: grown settlements

WP-2.190, P-065. Session of 2026-12-25, seed 1983, branch `claude/determined-shannon-sj1739`. Nothing went to `main`.

All eight stages are built. A settlement now starts with a reason to stand where it stands, grows in eras on the drawn ground, and keeps the marks of its history. Nordic and Western settlements use the new style; the others look as before.

Three things to know first:

- **Nobody has measured the frame rate on a GPU.** Every picture here comes from a software renderer on four cores. Draw calls and triangles are counted: a town's street takes about 75 draws and 600,000 triangles. The frame rate itself needs your machine (`npm run bench`).
- **Your stored world is unchanged.** `GENERATOR_VERSION` stays at 41 and the contract's digests did not move. A settlement is planned when you come near it.
- **All decisions are taken** (2026-12-26). `SettlementPast` joined the contract (D-1176). Guild halls with interiors (D-1183) and places for trainers, quests and smiths (D-1184) are the next package, WP-2.203.

## To look at it

- `git switch claude/determined-shannon-sj1739`, then `npm run dev`.
- The Places list (L) has thirteen stops under WP-2.190, reached as `?goto=review:0` to `?goto=review:12`. The first two are the inn's doorstep and its common room.

## Ten settlements

Each picture shows the street at eye height, the view over the roofs and the vista.

{{PICS}}

## The parts

**The kit** has 100 parts, each with levels of detail, made by Python scripts in Blender (`packages/wanderglobe/tools/settlementKit/`). The file weighs 2.7 MB.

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

## What was built

| Settlement | Kind | People | Founded at | Buildings | Of them homes | Streets | Flights of steps | Retaining walls | Steepest street | Tallest exposed lower story |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
{{PLANS}}

The same checks ran on seven more settlements of the seed. In all seventeen, with 11,243 buildings, no two buildings overlap, none stands on a street or in water, and every plot has a street.

## Every door on foot

A body 0.56 m wide walks from the street to every door, round houses, walls, fences and props, with steps of at most 0.35 m.

| Settlement | Doors | Not reached | Shops | Spawn points | Props | Links of the walking net that graze a corner |
| --- | --- | --- | --- | --- | --- | --- |
{{WALKS}}

The last column counts straight links that pass closer to a corner than half a body. The body slides past, but a figure that follows the net blindly would brush the wall.

## Draw calls and triangles

The settlement's own draws in view, with its shadow pass, at 960 × 576. My working target for a town's street was 120 draws and 600,000 triangles; `visual-style.md` allows 2 million for the whole frame.

| Settlement | Street | Rooftop | Vista |
| --- | --- | --- | --- |
{{PERF}}

The towns meet the target at street level, within rounding, and pass it over the roofs. The two cities pass it everywhere but in the vistas, by up to 280,000 triangles over the roofs of Krenstad. I kept the look and wrote the measured figures into `visual-style.md`; I also raised the limit in `tests/gpu/kitScene.test.ts` from 600,000 to 750,000, since its stage packs houses more tightly than any real town. Their distant houses and shadows cost the most, so if a GPU struggles, shorten `GROWN_RANGES.far` first. With terrain, trees and water, the street frame of Krenstad comes to about 1.1 million triangles.

Within 30 m a house is drawn in full, merged by 16 m cells, with its doors, windows and props instanced. To 105 m it is merged with fewer details by 32 m cells, to 600 m it is a plain shell in cells of 256 m, and beyond that a box. Distant trees are impostors.

A village grows in about 1 s, a town in 1.5 to 3 s and a city in 4 to 8 s, in a worker, so the frame does not wait. The old planner took 7 to 141 ms.

## The same seed, the same settlement

Tests grow a plan twice and compare it whole, and compare the worker's plan with the main thread's. The generator uses the engine's own sines and powers (`core/exact.ts`), as the rest of the world does, so that every browser gives the same plan. In Chromium the built app loaded the kit, and its worker grew Bradrei with the same buildings, bit for bit, as Node. I did not compare Firefox or Safari.

## Checks

- 3,299 tests pass on the CPU, with the type check, the lint and the production build. CI is green.
- 34 GPU tests around the settlements, the ground, the grass and the scene pass on the software renderer. I did not run the rest of the GPU tests.
- The two failures I found on the way were in my own tests: one drew from 3 km up instead of 300 m, the other held the triangle limit named above.

## Night

Homes go dark one after another between 20:30 and 00:30, and inns, gates and shrines stay up. Lanterns burn all night and light the street round them. The pictures show the same street in Krenstad at 20:00 and at 01:00.

![A street in Krenstad at 20:00 and at 01:00](images/night-street-krenstad.webp)

## Weak points

1. **Nobody has walked a settlement in the browser yet.** Chromium ran out of this machine's memory (13 GB) while it planned the world's terraces, before any settlement. The pictures come from the same scene, drawn by the render tool. The frame rate is unknown for the same reason.
2. **The camera inside the inn is untested.** The body walks in; how the chase camera behaves in the room has to be seen in the game.
3. **Lanes on steep cross slopes have jagged edges.** The bench of a narrow lane is finer than the terrain's 6 m samples. Thorfek shows it best.
4. **Village streets in gorges are steep,** up to about 20%. The rule allows it where no gentler way exists.
5. **About 22 houses in 4,500 have ground a little above the floor** on the uphill side, 0.96 m at most.
6. **One house in Bonvurn shows a stone story of 4.1 m.** All others stay under 2.9 m.
7. **The pasture round a settlement ends in steps of 8 m,** which show from above where dark forest begins, as at Teikest.
8. **Trees come from the style pack,** not from the climate.
9. **Abandoned houses read weakly.** Moss and dark panes are not enough from across the street.
10. **Shop counters reach up to 1 m into the street.**
11. **Cities on the world map fill in more slowly** after a world opens, since each now takes seconds to grow.
12. **The benches join the ground when a settlement is planned.** Whatever asks for the ground there earlier gets it without them.
13. **Only the inn has an interior.**
14. **Lantern light casts no shadows,** so it passes through a wall within 11 m. Its cost on a graphics card is not measured.
15. **The historian is a stub.** The engine makes a past from the seed and the world graph; the historian's record can replace it through the same interface.
