# Graves and small remains

Package WP-3.19 (P-083, D-1501 to D-1503), 2026-12-31. The ruins gain their dead, and the land round a starting village shows from the first walk that others lived there before.

![The graveyard of Lienar Thraeth, 730 years after the town was left](images/graves-lienar.webp)

## Graveyards

Every ruin whose town had a temple now has a graveyard beside it: 654 of the 1,552 ruins, villas and mounds of seed 1983. Up to 46 graves lie in five rows, on the side away from the temple's tower, and an open circle of 3 m is left in the middle. A low wall of stone goes round them, with a way in from the temple and another across from it.

- **Whose they are shows.** English towns set headstones with rounded tops. Norse and Celtic ones set rough upright stones.
- **Age shows.** Where a town's walls still stand, 95% of the graves have their stone and one stone in twenty lies. In a ruin that the earth has almost covered, a third are left and most of those lie.
- **The game can ask for them.** `graveyardNear` names the graveyard nearest to a place, with its middle, its radius and the name of the ruin. Whether the dead wake there is a decision for the game.

![Rohechral, left 25 years ago](images/graves-rohechral.webp)

![Svogeem, a Norse town left 50 years ago](images/graves-svogeem.webp)

## Dead trees

A town that fell within the last 120 years has a dead tree for every nine houses, nine at most, beside its old ways. In older ruins the last of them has fallen, and only the graveyard may have one. Cold districts get firs, the others oaks, and deserts, tundra and ice get none.

**These trees are not drawn yet.** Each ruin lists where they stand; the world track has the two models and will draw them.

## Small remains near a starting village

Round each of the 15 villages where a player may begin, three for every faction, lie more wells, farm footings, shrines, standing stones and lone gables than elsewhere. Laid on the real ground round four of these villages, 227 of 237 found a place:

| Walking in a circle round | at 600 m | at 1,000 m | at 1,500 m |
| ------------------------- | -------- | ---------- | ---------- |
| Luanenaeth                | 290 m    | 449 m      | 349 m      |
| Nasechemp                 | 343 m    | 299 m      | 377 m      |
| Freksolm                  | 314 m    | 273 m      | 286 m      |
| Solbolcrof                | 343 m    | 273 m      | 349 m      |

The numbers say how far one walks from one remain to the next, counting those within 300 m of the path. The mean is 329 m, against 1.3 km in the rest of the settled land. From 2 km outward they thin, and at 4 km the land is as it was.

![A stone circle in the wood, 320 m from Luanenaeth](images/remains-start-circle.webp)

## Checks

- The graves of every town with a temple lie round their open middle, and no wall stands on them (`tests/historyWriter.test.ts`).
- Round all 15 villages no two remains touch, and each is the same from wherever one looks (`tests/historyRemains.test.ts`).
- All 2,182 tests of the game and 3,202 of the engine pass, with the steep towns (WP-2.257) merged in. The GPU tests were not run.

## What is left out

- **Fields still reach the graves.** The headstones of Wotrev stand in plowed land, because the fields do not read a ruin's wild ground yet (D-1500, world track).
- **Names on the stones.** The history knows many of the dead by name. That belongs to the facts and finds of WP-3.15.
- **Frame time on a real graphics card** is not measured. Near a starting village about four times as many small remains are drawn as before, each a mesh of a few dozen stones at most.
