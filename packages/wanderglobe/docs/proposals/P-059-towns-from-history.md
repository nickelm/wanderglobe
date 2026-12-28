# P-059: The history decides the towns

Status: accepted (2026-12-25); steps 1, 2, 4, 5 and 6 built on the branch
Date: 2026-12-25
Origin: Niklas, 2026-12-25 ("As for towns, I think the history layer should decide by taking info about geography from the engine"), after `docs/history/overnight-report.md`
Phase: 3
Side: both; the change described here is Wanderglobe's

## Question

The historian now decides which towns, villages and roads exist, from the engine's geography alone (D-1126). The world the player walks in still has the engine's own settlements. How does the engine take the history's?

## What the code has today

**The history's side is built**, on the branch `claude/quirky-noether-jmjqxs`. Its snapshot (version 2) holds terrain, climate, rivers, harbors and 4,717 places where a settlement could stand, and none of the engine's settlements or roads. `settlementPlan(record, snapshot)` (`apps/nornir/src/history/plan.ts`) returns the settlements that stand in the present, with their direction, people, kind of place, culture, builders and age, and the roads still in use.

**The engine's side** places settlements in `placeSettlements` (`src/world/graph/settlements.ts`), in the middle of `buildWorldGraphWithContext`. What runs before it (landmasses, crossings, ports, nodes, sea lanes) reads the ground only. What runs after it (roads, tracks, urban extents, footpaths, names, wonders) reads the settlements.

`openWorld` already accepts one thing the world's peoples have built: `dams`. That is the precedent for the rest.

**The writer.** `writeTrace` (`apps/nornir/src/history/writer/`) compiles a ruin, a mound or an old road into operators of the edit stack. `terrainEditsFor` takes them as they are, through its `operators` option. `openWorld` calls `terrainEditsFor` and offers no way to pass them.

## A trial

I bundled a copy of the graph builder in which `placeSettlements` takes its towns and villages from the plan and does everything else as before: hamlets fill the land between, and the later stages run unchanged. Nothing of this is committed. World 1983, coarse grid 128:

| World 1983              | The engine's own settlements | The history's |
| ----------------------- | ---------------------------- | ------------- |
| Cities                  | 6                            | 4             |
| Towns                   | 65                           | 71            |
| Villages                | 2,863                        | 3,560         |
| Hamlets                 | 11,877                       | 11,968        |
| Roads to be aligned     | 850                          | 280           |
| Bridges                 | 83                           | 47            |
| Tracks                  | 13,796                       | 14,744        |
| Ports                   | 32                           | 28            |
| Time of the graph stage | 10.4 s                       | 9.9 s         |

All 3,103 settlements in the plan came through with their place and their people. The villages include 532 that the engine adds itself, where a hamlet has no village within reach. Only 10 of the history's 75 towns and cities stand on a cell where the engine puts a town. The roads are fewer because the engine aligns roads to places of 650 people and up (D-140), and the history's villages are smaller; the 154 roads that the history itself laid were not used in the trial.

No later stage needed a change.

## Options

1. **Given settlements.** `WorldGraphInput` gains an optional `settlements`: cell or direction, and people. With it, `placeSettlements` skips its own towns and villages, and keeps its hamlets. Without it, the engine's output is the same to the byte. Another game on this engine need not have a history.
2. **Two passes.** The engine builds its graph, the history runs on it, and a second pass replaces the settlements. The coarse pass would run twice, and the history would read towns it then discards.
3. **The history edits the finished graph.** It moves and removes entries. Roads, tracks and paths would then lead to places that are gone.

## Recommendation

Option 1, as a package on the world track, in these steps:

1. `WorldGraphInput.settlements` (optional), read by `placeSettlements`. About 25 lines.
2. The coarse pass split in two, so that the history can run between them: the physical fields, then the graph. The historian needs crossings and ports, which the builder finds before the settlements; it needs neither roads nor names.
3. `OpenWorldOptions.operators`, passed to `terrainEditsFor` beside the dam walls, for ruins, mounds and old roads. It can land first. The operators need a source kind of their own, as dams have: `editsExcerpt` (`world/networks/seamBake.ts`) reads the references of the kinds `road` and `terraform` as indices into the engine's own lists, so near a tunnel's mouth a trace would select the wrong record.
4. `worldKey` takes the digest of what was given, so that a cached world is never paired with another history.
5. Names: the history's names replace the engine's for settlements.
6. Roads: the roads in the plan that are still in use count as links, whatever the size of the places they join.

**Cost.** The history runs for about 11 s on this container's CPU before the roads can be laid, once per world. With fewer roads to align, the second stage should take less time than it does today; the package should measure both on the G14.

**Contract.** The input type and the surface of `@nickelm/wanderglobe/contract` change, and with a history so do the digests of the graph. D-680 asks for Niklas's approval of that by name.

## Decision

Accepted with its contract change (Niklas, 2026-12-25: "I approve your proposal"). D-1141 records what was built and where it departs from the steps above: the cache key takes a token known before the history runs, not a digest, and the history gives styles and the names of the land as well. Step 3, the operators, is open work (P-060, order 3).
