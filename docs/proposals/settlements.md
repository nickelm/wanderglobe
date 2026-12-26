# P-065: Grown settlements

Status: done (WP-2.190 and WP-2.207, signed off 2026-12-26; by Niklas's brief of 2026-12-25)
Date: 2026-12-25
Origin: Niklas's brief for "a deep medieval settlement generator"; it answers P-028 (cozy houses) and feeds P-010 (settlement planner)
Phase: 2 and 3

This file stands at the root because Niklas named the path and the work serves both workspaces; the code is the engine's.

## Question

How does Wanderglobe make settlements that look as though people founded them for a reason, built them over centuries, and still live there? A second question follows: how do we keep the generator, the look and the models apart, so that another style needs only new data?

## What the code has today

One planner (`plan.ts`) makes three sizes from Voronoi wards; hamlets have a simpler planner of their own. Measured on seed 1983 (2026-12-25), means per plan:

|                                         | City (6)                     | Town (65)         | Village (2,863)        | Hamlet (11,877)        |
| --------------------------------------- | ---------------------------- | ----------------- | ---------------------- | ---------------------- |
| Buildings                               | 1,358                        | 444               | 75                     | 8                      |
| Parcels left empty                      | 39%                          | 35%               | 25%                    | 0                      |
| Footprints with more than 1 m of relief | 16%                          | 21%               | 37%                    | 53%                    |
| Streets steeper than 10%                | 8%                           | 11%               | 27%                    | 42%                    |
| Planning time                           | 141 ms                       | 31 ms             | 7 ms                   | 1 ms                   |
| Plans without any building              | 1 of 6                       | 5 of 65           | 13 of 400              | 4 of 400               |
| What one sees                           | honeycomb blocks, star walls | the same, smaller | houses alone in a cell | boxes round a clearing |

Five causes explain most of what looks wrong.

1. **The planner cannot see the ground.** It reads the global grid, whose cells are 1.5 km wide. The median village slope is 1.1% to the planner and 4.0% as drawn. Bedeirstad stands in the sea; Wirdistad, with 860 people, gets no house.
2. **Nothing has an age or a reason.** All streets appear at once, on ward edges.
3. **Settlements never touch the terrain.** The planner computes pads and nobody applies them. Plinths up to 24 m deep hide the gaps.
4. **Houses are boxes.** They have no doors, and windows are painted by the shader. Hamlet houses along a lane turn their backs to it: 865 of 1,455 face the wrong way (a flipped angle in `plan.ts`).
5. **There is nothing between the houses**: no fences, trees, steps, stalls or names.

## The design

Three parts, joined by data.

| Part             | Where                                           | What it is                                                                                                                                                                                              |
| ---------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Layout generator | `src/world/settlements/grown/`                  | TypeScript, no renderer, a pure function of (input, ground patch, past, pack, seed). It gives streets, plots, benches, walls, houses, props and game data (`types.ts`).                                 |
| Style pack       | `src/data/settlements/<id>.json`                | Street widths and grades, plot rules, the mix of buildings, a grammar per building type, roofs, the warp, palette, life and word lists (`stylePack.ts`). No code asks for a pack by name.               |
| Kit              | `tools/settlementKit/` → `assets/kits/<id>.glb` | Python scripts that Blender runs headless. One GLB per pack, three LODs per part, no textures. A manifest of sizes and anchors goes to `src/data/settlements/` so that the generator never opens a GLB. |

`medieval-north` is the first pack. `modern` is a gray-box stub: a grid plan, plain boxes and no kit. It proves the interface in tests and tools, and no world can choose it (D-043, D-171).

**The ground.** A plan reads a patch of the drawn ground, 4 to 10 m between samples, taken before any settlement's edits. Its benches, streets and pads become operators of the one edit stack when the plan arrives. The stack gains `adopt`, which adds operators to the level-6 tiles they reach. The terrain keeps drawing the old tile until the new one is ready. The ground after adoption is the same function as if the operators had been there from the start.

**Growth.** A site has a founding reason (ford, harbor, spring, crossroads, mine, hill). First paths run from the reason to the roads and the water, by least cost over slope. Then each era adds streets, plots and houses until the era's population is housed. Plots line the streets; back lanes and alleys split blocks that grow too deep. Later eras fill gaps, move the market, build the wall and go beyond it.

**Slopes.** Streets follow the contour while they can and become steps where they cannot. Each plot row gets a bench. The step between two benches hides under a house with an exposed lower story, behind a retaining wall of at most 2.5 m, or in a grassy bank. The terrain mesh is 3 m at its finest and cannot draw a vertical face, so stone or a house covers every step.

**Buildings.** The grammar turns a house record into placed parts. One continuous map then bends the assembled house (sag, lean, bulge), so no joint can open. The renderer, the colliders and the doors all read the same output.

**The past.** `SettlementPast` holds founding year and reason, cultures, stone, wealth, trades, population samples and events. The historian on `claude/quirky-noether-jmjqxs` records all but wealth, trades and fires, and those can be derived. Until it lands, a stub derives a past from the site and the seed. Fires leave gaps and newer houses, sieges leave a patched or breached wall, and booms leave a planned-looking quarter.

**Drawing.** Houses within 200 m merge from kit parts into cells. Doors, windows and props are instances. Farther out come simple shells, then today's boxes and prisms, and impostors for trees and large props.

## Limits this accepts

- Settlements in the Nordic and Western styles use the new generator, which is 97% of seed 1983. The other three styles keep today's planner until they have packs.
- 60 FPS cannot be measured here: this machine has no GPU. The report gives draw calls and triangles, and `npm run bench` on the G14 settles the rest.
- Interiors stop at one enterable inn per settlement that has one. Guild halls may follow (D-1183, open).
- The world graph and the `/contract` entry do not change, so their digests hold.

## Stages

WP-2.190a to h follow the brief: kit, growth, slopes, buildings, life, sizes, history, game data. Each is one commit. Verification and the report on ten settlements close the package (`docs/settlements/report.md`).

## Decision

Niklas ordered the work in the brief. The choices he has not seen are D-1170 to D-1179, marked as awaiting his review.
