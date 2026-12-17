# Proposals

Out-of-band design ideas and open questions, one file each. A proposal is either prioritized, added to the build order, or parked (`docs/design.md`, Section 16). Niklas decides; agents write, research and recommend.

## Lifecycle

`open` → `prioritized` → `in build order` → `done`, or `parked`. A parked proposal that will not return moves to `docs/archive/proposals/` with its status and the reason. A proposal that changes `docs/design.md` is applied to the design document only when Niklas accepts it, and its decision goes into `docs/decision-log.md`.

## Template

```
# P-nnn: Title

Status: open | prioritized | in build order | done | parked
Date: YYYY-MM-DD
Origin: docs/design.md, Section n (or who raised it)
Phase: the roadmap phase that needs the answer

## Question
## What the code has today
## Options
## Recommendation
## Decision
```

Ids are `P-nnn` and never reused. File names are `P-nnn-slug.md`.

## Index

| Id    | Title                                                                                                    | Status                                | Phase       | Origin          |
| ----- | -------------------------------------------------------------------------------------------------------- | ------------------------------------- | ----------- | --------------- |
| P-001 | [World size](P-001-world-size.md)                                                                        | in build order                        | 1–2         | Section 17      |
| P-002 | [Level cap and the difficulty curve](P-002-level-cap-and-difficulty-curve.md)                            | prioritized                           | 4–5         | Section 17      |
| P-003 | [Classes and abilities](P-003-classes-and-abilities.md)                                                  | prioritized                           | 5           | Sections 12, 17 |
| P-004 | [Combat rules](P-004-combat-rules.md)                                                                    | prioritized                           | 5           | Sections 13, 17 |
| P-005 | [God aspects: how many, binding or defeating](P-005-god-aspects.md)                                      | prioritized                           | 3, 9        | Sections 6, 17  |
| P-006 | [The role of an LLM](P-006-llm-role.md)                                                                  | prioritized                           | 3–6         | Section 17      |
| P-007 | [Director specialists and the zone brief format](P-007-director-specialists-and-zone-briefs.md)          | prioritized                           | 4           | Sections 7, 17  |
| P-008 | [Sea and air crossings: real time or transitions](P-008-sea-and-air-crossings.md)                        | prioritized                           | 8           | Sections 10, 17 |
| P-009 | [Save model](P-009-save-model.md)                                                                        | in build order                        | 1           | Sections 4, 17  |
| P-010 | [Specialist: settlement planner](P-010-settlement-planner.md)                                            | prioritized                           | 4, 6        | Section 7       |
| P-011 | [Specialist: set dresser](P-011-set-dresser.md)                                                          | prioritized                           | 4           | Sections 7, 8   |
| P-012 | [Specialist: quest writer](P-012-quest-writer.md)                                                        | prioritized                           | 6           | Sections 7, 11  |
| P-013 | [Specialist: naming and language](P-013-naming-and-language.md)                                          | prioritized                           | 3–4         | Sections 5, 7   |
| P-014 | [Specialist: encounter designer](P-014-encounter-designer.md)                                            | prioritized                           | 5           | Section 7       |
| P-015 | [Specialist: landmark placer](P-015-landmark-placer.md)                                                  | prioritized                           | 4           | Section 7       |
| P-016 | [Small-scale structure: routes, settlements and dioramas](P-016-routes-paths-and-dioramas.md)            | in build order                        | 2–6         | Niklas          |
| P-017 | [Terrain level of detail](P-017-terrain-level-of-detail.md)                                              | in build order                        | 1–2         | Niklas          |
| P-018 | [Sky, light and time](P-018-sky-light-and-time.md)                                                       | in build order                        | 1–2         | Niklas          |
| P-019 | [Controls in the style of the reference games](P-019-controls.md)                                        | prioritized                           | 2           | Niklas, D-050   |
| P-020 | [Flight paths](P-020-flight-paths.md)                                                                    | open                                  | 4, 8        | Niklas          |
| P-021 | [Delves: long tunnels as dungeons](P-021-delves.md)                                                      | prioritized                           | 3–6         | Niklas          |
| P-022 | [Ground detail near the player](P-022-ground-detail.md)                                                  | in build order                        | 2           | Niklas          |
| P-025 | [Openings in the terrain: tunnels, caves and dungeons](P-025-terrain-openings-tunnels-caves-dungeons.md) | in build order                        | 2–6, 9      | Niklas          |
| P-026 | [Landmarks and megastructures](P-026-landmarks-and-megastructures.md)                                    | in build order                        | 2–4, 8, 9   | Niklas          |
| P-027 | [Living adventurers](P-027-living-adventurers.md)                                                        | in build order                        | 3–10        | Niklas          |
| P-028 | [Cozy houses](P-028-cozy-houses.md)                                                                      | open                                  | 2, 6        | Niklas          |
| P-029 | [Facets only where the ground is craggy](P-029-facets-on-rock.md)                                        | done                                  | 2           | Niklas          |
| P-030 | [Magic and the shards](P-030-magic-and-shards.md)                                                        | in build order                        | 3, 5, 9     | Niklas          |
| P-031 | [Factions and borderlands](P-031-factions-and-borderlands.md)                                            | in build order                        | 3, 4, 6, 9  | Niklas          |
| P-032 | [Rolling lowlands](P-032-rolling-lowlands.md)                                                            | done                                  | 2           | Niklas          |
| P-033 | [Terrain textures near the ground](P-033-terrain-textures.md)                                            | done                                  | 2           | Niklas          |
| P-034 | [Painterly trees](P-034-painterly-trees.md)                                                              | in build order                        | 2           | Niklas          |
| P-035 | [Painted bark and leaves](P-035-painted-trees.md)                                                        | open                                  | 2           | Niklas          |
| P-036 | [Roads that fit the ground](P-036-roads-that-fit-the-ground.md)                                          | parked                                | 3           | Niklas          |
| P-037 | [The painted saga](P-037-painted-saga.md)                                                                | in build order                        | 2, 5        | Niklas          |
| P-038 | [More forest: groves on the steppe, trees in mountain valleys](P-038-more-forest.md)                     | in build order                        | 2           | Niklas          |
| P-039 | [Micro-terrain: a notable feature every few seconds](P-039-micro-terrain.md)                             | prioritized                           | 2, 4        | Niklas          |
| P-040 | [Geology: rock with a history](P-040-geology.md)                                                         | prioritized                           | 2–4, 6, 7   | Niklas          |
| P-041 | [Dense crowns, fewer trunks](P-041-dense-crowns-fewer-trunks.md)                                         | in build order (WP-2.107)             | 2           | Niklas          |
| P-042 | [Terrain edits and stitching](P-042-terrain-edits-and-stitching.md)                                      | in build order                        | 2–4, 6      | Niklas          |
| P-043 | [Terrain deformation brushes](P-043-terrain-deformation-brushes.md)                                      | in build order                        | 2, 4, later | Niklas          |
| P-044 | [The mountain-forest valley: the rule reads the floor](P-044-mountain-forest-valley.md)                  | done (WP-2.108)                       | 2           | Niklas          |
| P-045 | [A palm and rainforest species kit](P-045-tropical-species-kit.md)                                       | parked                                | 2, later    | Niklas          |
| P-046 | [The art convergence loop](P-046-art-convergence-loop.md)                                                | in build order (WP-2.110)             | 2, beside 3 | Niklas          |
| P-047 | [The engine–game split: Wanderglobe and Nornir](engine-game-split.md)                                    | in build order (WP-2.114)             | before 3    | Niklas          |
| P-048 | [Nornir's gameplay slice: a race to the peak before nightfall](gameplay-slice.md)                        | in build order (WP-2.118 to WP-2.132) | 2, closing  | Niklas          |
