# The historian against phase 3: a gap check

> WP-3.5 closed the gaps of P-053.1 to P-053.6 on 2026-12-28, but for native readers of the lists (`names.md`).

2026-12-25, branch `claude/quirky-noether-jmjqxs`. Niklas asked for this check so that the work goes on in packages with an order (D-1159). It reads the packages that `docs/build-order.md` lists for phase 3 and asks of each what the branch has, what its _done when_ still wants, and what the branch has that no package asked for. It was made before the step on rule below the ground and fallen halls was merged. Told again on 2026-12-26 with that step, all ten worlds pass the checks, but in world 6 the vättar are the largest people (28% against 26% människor). WP-3.2 has since repaired the drift (D-1163): see [the ten worlds](ten-worlds.md).

## Ten worlds

Phase 3's criteria say "on ten seeds". My soaks so far ran 30 histories on one world, seed 1983, which tests the history and hardly tests the land. For this check I told one history on each of the worlds 1 to 10.

| Criterion                                                        | Result on ten worlds             |
| ---------------------------------------------------------------- | -------------------------------- |
| Broken invariants                                                | 0                                |
| Three to five factions (P-031.1)                                 | 10 of 10                         |
| Every faction at least 15% of the people (P-031.1)               | 45 of 45; the smallest has 15.0% |
| At least one schism or collapse (P-031.2)                        | 10 of 10                         |
| A faction's culture drifted toward its patron's aspect (P-031.2) | **39 of 45**, a miss             |
| All five peoples alive                                           | 10 of 10                         |
| Människor the largest people                                     | 10 of 10, at 29 to 62%           |

The six factions that miss are in worlds 1, 2, 4, 5 and 9. A faction takes its patron shard at the end, by where its realms lie, while its leading culture may have lived near another shard for most of its past.

Seed 1983 also misled me on the dvärgar. They lead no faction in ten histories there and 8 of 45 across these worlds, as many as the alver. What makes that world different I have not looked into.

## Package by package

| Package                               | On the branch                                              | Still missing for its _done when_                                                        |
| ------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| P-053.1 Language core                 | built                                                      | the check of 1,000 names on three seeds as the package states it                         |
| P-053.2 Filters                       | built                                                      | a soak of a million names (the largest run was 15,000), and native readers for the lists |
| P-053.3 Families and palettes         | built, ten palettes                                        | Niklas's reading of a page of samples per palette                                        |
| P-053.4 Name types                    | places, people, realms, faiths, epithets                   | gear still takes its names from the old source                                           |
| P-053.5 Service and record            | every name in the record has a language and a gloss        | a naming version of its own; the test that clears and regenerates                        |
| P-053.6 Name viewer                   | glosses in the history viewer                              | `names.html`: family trees, a language's card, one gloss across languages                |
| P-053.7 Names on the map              | P-059 gives the names when the world is built              | whether the overlay is still needed                                                      |
| P-030.2 Sundering and schools         | shards placed by terrain, a school's weight per faction    | the schools' fields over the world, hybrids, the map overlay                             |
| P-031.1 Factions                      | names, capitals, attitudes, territories, alliances         | sanctuaries, a candidate for each start zone                                             |
| P-031.2 Drift, crises, empires        | built, with progress on the build screen                   | the six factions above; a report of the arc of empires per world                         |
| Tribes (D-1015)                       | names, homes, stances                                      | a deeper past                                                                            |
| P-026 Thresholds, monument layer, kit | nothing; the snapshot finds necks and dam sites for itself | all three                                                                                |
| P-026 Works in the record             | great works with builders, purposes, decay and causes      | their place in the world                                                                 |
| P-025 Underground traces              | mines, halls, cisterns, caves with an anchor and a kind    | nothing in the record; the sites themselves are phase 4                                  |
| P-027.1 Population prototype          | nothing                                                    | all of it                                                                                |
| P-030.1 Schools and resonance in it   | retired (D-1330)                                           | all of it; needs P-027.1                                                                 |
| P-027.3 Live record                   | deeds with a range of levels, to be claimed                | events appended during play, claims, saving                                              |
| P-027.4 Field at world scale          | nothing                                                    | all of it; needs P-027.1                                                                 |

Two things stand out. The chronicle is well ahead of its plan, while the population prototype has not begun, and every later package about adventurers waits for it (D-165). The branch has also stood apart from `main` since it began, so each week makes the merge harder.

## What no package asked for

- **Within the design:** vättar as a people (D-916), and towns, roads and names decided by the history (D-046). Both needed a package and had none.
- **Beyond it:** allied factions (D-1128), life and rule below the ground (D-1143), canals, terraces and drained marshes (D-1155; P-026 had monuments, walls and dams), and operators that put a ruin, a road and a mound in the terrain (D-1129).

I would keep all of them. None contradicts a pillar, and all but the terrain operators run in the default history now.

## Proposed packages

They take `WP-3.<n>` ids once the order is approved. The track says who may edit what (D-812).

| Order | Package                                                                                                                           | Track | Done when                                                                                                                                     |
| ----- | --------------------------------------------------------------------------------------------------------------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | **The historian lands on `main`.** An independent review of the last steps, a merge after WP-2.124a and WP-2.174, off by default. | both  | `npm run check` and the GPU tests pass, and without a history the pinned digests of seeds 1983, 4 and 7 are unchanged                         |
| 2     | **Ten worlds.** The soak runs on ten worlds as well as on 30 histories; drift is repaired; the report of empires.                 | game  | every criterion in the table above passes on ten worlds, and on five that nobody tuned on                                                     |
| 3     | **The population prototype** (P-027.1).                                                                                           | game  | P-027's automated checks pass for one region                                                                                                  |
| 4     | **Schools, sanctuaries and starts.** What P-030.2 and P-031.1 still lack, then resonance in the prototype (P-030.1).              | game  | each field stays above 0.8 on its home continent, hybrids appear where fields overlap, and each faction has a sanctuary and a start candidate |
| 5     | **The names finished.** The rest of P-053.1 to P-053.6.                                                                           | game  | a million names pass an independent matcher, and Niklas has read the samples                                                                  |
| 6     | **The history on by default.** Benchmark paths and review places laid out again.                                                  | both  | a player walks from a village to a town of the history without an error, within today's frame time                                            |
| 7     | **The live record** (P-027.3).                                                                                                    | both  | a scripted fall of a fortress changes the world, survives a reload and can be claimed                                                         |
| 8     | **Traces in the ground.** Ruins, mounds and old roads as operators when a world opens.                                            | world | every trace within 10 km of the player stands where the record says, or the chronicle says that nothing is left                               |
| 9     | **The field at world scale** (P-027.4).                                                                                           | game  | a simulated year passes the prototype's checks within the budgets                                                                             |

**What should wait.** Thresholds and the monument layer need a renderer's package first and go after 8. Canals and dams in the ground, underground sites and dungeons, and commissions from the director belong with phase 4 (P-060; D-1142, D-1144 to D-1146), although D-1145 recommended moving the sites ahead. The prototype matters more: a dungeon without adventurers is scenery, and adventurers are the pillar with nothing built.

**Where I am least sure.** Package 6 could come before 3, so that the towns of the history are walked in and their faults show early. I put the prototype first because more depends on it.
