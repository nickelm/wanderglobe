# Proposals

Out-of-band design ideas and open questions, one file each. A proposal is either prioritized, added to the build order, or parked (`apps/nornir/docs/design.md`, Section 16). Niklas decides; agents write, research and recommend.

## Lifecycle

`open` → `prioritized` → `in build order` → `done`, or `parked`. A parked proposal that will not return moves to `docs/archive/proposals/` with its status and the reason. A proposal that changes the design document (`apps/nornir/docs/design.md`) is applied to it only when Niklas accepts it, and its decision goes into `docs/decision-log.md`.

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

## Where proposals live

One index and one id sequence for both workspaces (P-047, D-681). A proposal lives with the side whose code it changes: the engine's in `packages/wanderglobe/docs/proposals/`, the game's in `apps/nornir/docs/proposals/`. A proposal that spans both stays with the side that owns most of its packages; the index marks it _both_. A new proposal is written in its side's folder and listed here.

## Index

| Id    | Title                                                                                                                                                   | Side               | Status                                                           | Phase           | Origin          |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ---------------------------------------------------------------- | --------------- | --------------- |
| P-001 | [World size](../../packages/wanderglobe/docs/proposals/P-001-world-size.md)                                                                             | Wanderglobe        | in build order                                                   | 1–2             | Section 17      |
| P-002 | [Level cap and the difficulty curve](../../apps/nornir/docs/proposals/P-002-level-cap-and-difficulty-curve.md)                                          | Nornir             | prioritized                                                      | 4–5             | Section 17      |
| P-003 | [Classes and abilities](../../apps/nornir/docs/proposals/P-003-classes-and-abilities.md)                                                                | Nornir             | prioritized                                                      | 5               | Sections 12, 17 |
| P-004 | [Combat rules](../../apps/nornir/docs/proposals/P-004-combat-rules.md)                                                                                  | Nornir             | prioritized                                                      | 5               | Sections 13, 17 |
| P-005 | [God aspects: how many, binding or defeating](../../apps/nornir/docs/proposals/P-005-god-aspects.md)                                                    | Nornir             | prioritized                                                      | 3, 9            | Sections 6, 17  |
| P-006 | [The role of an LLM](../../apps/nornir/docs/proposals/P-006-llm-role.md)                                                                                | Nornir             | prioritized                                                      | 3–6             | Section 17      |
| P-007 | [Director specialists and the zone brief format](../../apps/nornir/docs/proposals/P-007-director-specialists-and-zone-briefs.md)                        | Nornir             | prioritized                                                      | 4               | Sections 7, 17  |
| P-008 | [Sea and air crossings: real time or transitions](../../apps/nornir/docs/proposals/P-008-sea-and-air-crossings.md)                                      | Nornir             | prioritized                                                      | 8               | Sections 10, 17 |
| P-009 | [Save model](../../apps/nornir/docs/proposals/P-009-save-model.md)                                                                                      | Nornir             | in build order                                                   | 1               | Sections 4, 17  |
| P-010 | [Specialist: settlement planner](../../apps/nornir/docs/proposals/P-010-settlement-planner.md)                                                          | Nornir             | prioritized                                                      | 4, 6            | Section 7       |
| P-011 | [Specialist: set dresser](../../apps/nornir/docs/proposals/P-011-set-dresser.md)                                                                        | Nornir             | prioritized                                                      | 4               | Sections 7, 8   |
| P-012 | [Specialist: quest writer](../../apps/nornir/docs/proposals/P-012-quest-writer.md)                                                                      | Nornir             | prioritized                                                      | 6               | Sections 7, 11  |
| P-013 | [Specialist: naming and language](../../apps/nornir/docs/proposals/P-013-naming-and-language.md)                                                        | Nornir             | prioritized (absorbed by P-053)                                  | 3–4             | Sections 5, 7   |
| P-014 | [Specialist: encounter designer](../../apps/nornir/docs/proposals/P-014-encounter-designer.md)                                                          | Nornir             | prioritized                                                      | 5               | Section 7       |
| P-015 | [Specialist: landmark placer](../../apps/nornir/docs/proposals/P-015-landmark-placer.md)                                                                | Nornir             | prioritized                                                      | 4               | Section 7       |
| P-016 | [Small-scale structure: routes, settlements and dioramas](../../packages/wanderglobe/docs/proposals/P-016-routes-paths-and-dioramas.md)                 | both (Wanderglobe) | in build order                                                   | 2–6             | Niklas          |
| P-017 | [Terrain level of detail](../../packages/wanderglobe/docs/proposals/P-017-terrain-level-of-detail.md)                                                   | Wanderglobe        | in build order                                                   | 1–2             | Niklas          |
| P-018 | [Sky, light and time](../../packages/wanderglobe/docs/proposals/P-018-sky-light-and-time.md)                                                            | Wanderglobe        | in build order                                                   | 1–2             | Niklas          |
| P-019 | [Controls in the style of the reference games](../../apps/nornir/docs/proposals/P-019-controls.md)                                                      | Nornir             | prioritized                                                      | 2               | Niklas, D-050   |
| P-020 | [Flight paths](../../apps/nornir/docs/proposals/P-020-flight-paths.md)                                                                                  | Nornir             | open                                                             | 4, 8            | Niklas          |
| P-021 | [Delves: long tunnels as dungeons](../../apps/nornir/docs/proposals/P-021-delves.md)                                                                    | Nornir             | prioritized                                                      | 3–6             | Niklas          |
| P-022 | [Ground detail near the player](../../packages/wanderglobe/docs/proposals/P-022-ground-detail.md)                                                       | Wanderglobe        | in build order                                                   | 2               | Niklas          |
| P-025 | [Openings in the terrain: tunnels, caves and dungeons](../../packages/wanderglobe/docs/proposals/P-025-terrain-openings-tunnels-caves-dungeons.md)      | both (Wanderglobe) | in build order                                                   | 2–6, 9          | Niklas          |
| P-026 | [Landmarks and megastructures](../../packages/wanderglobe/docs/proposals/P-026-landmarks-and-megastructures.md)                                         | both (Wanderglobe) | in build order                                                   | 2–4, 8, 9       | Niklas          |
| P-027 | [Living adventurers](../../apps/nornir/docs/proposals/P-027-living-adventurers.md)                                                                      | Nornir             | in build order                                                   | 3–10            | Niklas          |
| P-028 | [Cozy houses](../../packages/wanderglobe/docs/proposals/P-028-cozy-houses.md)                                                                           | Wanderglobe        | open                                                             | 2, 6            | Niklas          |
| P-029 | [Facets only where the ground is craggy](../../packages/wanderglobe/docs/proposals/P-029-facets-on-rock.md)                                             | Wanderglobe        | done                                                             | 2               | Niklas          |
| P-030 | [Magic and the shards](../../apps/nornir/docs/proposals/P-030-magic-and-shards.md)                                                                      | Nornir             | in build order                                                   | 3, 5, 9         | Niklas          |
| P-031 | [Factions and borderlands](../../apps/nornir/docs/proposals/P-031-factions-and-borderlands.md)                                                          | Nornir             | in build order                                                   | 3, 4, 6, 9      | Niklas          |
| P-032 | [Rolling lowlands](../../packages/wanderglobe/docs/proposals/P-032-rolling-lowlands.md)                                                                 | Wanderglobe        | done                                                             | 2               | Niklas          |
| P-033 | [Terrain textures near the ground](../../packages/wanderglobe/docs/proposals/P-033-terrain-textures.md)                                                 | Wanderglobe        | done                                                             | 2               | Niklas          |
| P-034 | [Painterly trees](../../packages/wanderglobe/docs/proposals/P-034-painterly-trees.md)                                                                   | Wanderglobe        | in build order                                                   | 2               | Niklas          |
| P-035 | [Painted bark and leaves](../../packages/wanderglobe/docs/proposals/P-035-painted-trees.md)                                                             | Wanderglobe        | open                                                             | 2               | Niklas          |
| P-036 | [Roads that fit the ground](../../packages/wanderglobe/docs/proposals/P-036-roads-that-fit-the-ground.md)                                               | Wanderglobe        | parked                                                           | 3               | Niklas          |
| P-037 | [The painted saga](../../packages/wanderglobe/docs/proposals/P-037-painted-saga.md)                                                                     | Wanderglobe        | in build order                                                   | 2, 5            | Niklas          |
| P-038 | [More forest: groves on the steppe, trees in mountain valleys](../../packages/wanderglobe/docs/proposals/P-038-more-forest.md)                          | Wanderglobe        | in build order                                                   | 2               | Niklas          |
| P-039 | [Micro-terrain: a notable feature every few seconds](../../packages/wanderglobe/docs/proposals/P-039-micro-terrain.md)                                  | both (Wanderglobe) | prioritized                                                      | 2, 4            | Niklas          |
| P-040 | [Geology: rock with a history](../../packages/wanderglobe/docs/proposals/P-040-geology.md)                                                              | Wanderglobe        | prioritized                                                      | 2–4, 6, 7       | Niklas          |
| P-041 | [Dense crowns, fewer trunks](../../packages/wanderglobe/docs/proposals/P-041-dense-crowns-fewer-trunks.md)                                              | Wanderglobe        | in build order (WP-2.107)                                        | 2               | Niklas          |
| P-042 | [Terrain edits and stitching](../../packages/wanderglobe/docs/proposals/P-042-terrain-edits-and-stitching.md)                                           | Wanderglobe        | done (2026-12-18)                                                | 2–4, 6          | Niklas          |
| P-043 | [Terrain deformation brushes](../../packages/wanderglobe/docs/proposals/P-043-terrain-deformation-brushes.md)                                           | Wanderglobe        | in build order                                                   | 2, 4, later     | Niklas          |
| P-044 | [The mountain-forest valley: the rule reads the floor](../../packages/wanderglobe/docs/proposals/P-044-mountain-forest-valley.md)                       | Wanderglobe        | done (WP-2.108)                                                  | 2               | Niklas          |
| P-045 | [A palm and rainforest species kit](../../packages/wanderglobe/docs/proposals/P-045-tropical-species-kit.md)                                            | Wanderglobe        | parked                                                           | 2, later        | Niklas          |
| P-046 | [The art convergence loop](../../packages/wanderglobe/docs/proposals/P-046-art-convergence-loop.md)                                                     | Wanderglobe        | in build order (WP-2.110)                                        | 2, beside 3     | Niklas          |
| P-047 | [The engine–game split: Wanderglobe and Nornir](../../packages/wanderglobe/docs/proposals/engine-game-split.md)                                         | Wanderglobe        | in build order (WP-2.114)                                        | before 3        | Niklas          |
| P-048 | [Nornir's gameplay slice: a race to the peak before nightfall](../../apps/nornir/docs/proposals/gameplay-slice.md)                                      | Nornir             | in build order (WP-2.118 to WP-2.132)                            | 2, closing      | Niklas          |
| P-049 | [Publishing the engine to npm, and engine profiles](../../packages/wanderglobe/docs/proposals/engine-publishing.md)                                     | Wanderglobe        | in build order (WP-2.136 to WP-2.141)                            | before 3        | Niklas          |
| P-050 | [Two tracks, a proving ground, and switchable layers and world kits](../../packages/wanderglobe/docs/proposals/P-050-layers-kits-and-proving-ground.md) | both               | in build order (WP-2.143, WP-2.144; WP-2.138 widened)            | 2, closing      | Niklas          |
| P-051 | [The player character and its animation](../../apps/nornir/docs/proposals/P-051-character-and-animation.md)                                             | both (Nornir)      | in build order (WP-2.120, WP-2.146 to WP-2.150)                  | 2, closing; 5–7 | Niklas          |
| P-052 | [Epic terrain: big forms with a cause](../../packages/wanderglobe/docs/proposals/P-052-epic-terrain.md)                                                 | Wanderglobe        | in build order (WP-2.155 to WP-2.157, WP-2.72, WP-2.73, WP-2.38) | 2, closing      | Niklas          |
| P-053 | [The naming system](../../apps/nornir/docs/proposals/naming.md)                                                                                         | both (Nornir)      | in build order (P-053.1 to P-053.7)                              | 3, first; 4–9   | Niklas          |
| P-054 | [Norse mythology: peoples, monsters and the story](../../apps/nornir/docs/proposals/P-054-norse-mythology.md)                                           | Nornir             | in build order (WP-2.161)                                        | 2, 3, 5, 9      | Niklas          |
| P-055 | [Beings of the far lands: monsters from other mythologies](../../apps/nornir/docs/proposals/P-055-far-lands-bestiary.md)                                | Nornir             | prioritized                                                      | 5               | Niklas          |
| P-056 | [The bärsärk and its shapes](../../apps/nornir/docs/proposals/P-056-berserk-shapes.md)                                                                  | Nornir             | in build order (WP-2.169 to WP-2.171 next)                       | 2, 5            | Niklas          |
| P-057 | [Attributes, swings and damage after Dark Age of Camelot](../../apps/nornir/docs/proposals/P-057-attributes-and-swings.md)                              | Nornir             | in build order (WP-2.172, WP-2.173)                              | 2, 5            | Niklas          |
| P-058 | [Roads, paths and trails nearest first](../../packages/wanderglobe/docs/proposals/P-058-paths-nearest-first.md)                                         | Wanderglobe        | in build order (WP-2.124a, WP-2.174)                             | 2, closing      | Niklas          |
| P-065 | [Grown settlements](settlements.md)                                                                                                                     | both (Wanderglobe) | done (WP-2.190, WP-2.207)                                        | 2–3             | Niklas          |
