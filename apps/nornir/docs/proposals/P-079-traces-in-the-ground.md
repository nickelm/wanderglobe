# P-079: Traces in the ground

Status: in build order (WP-3.8a, WP-3.8b)
Date: 2026-12-29
Origin: P-059, step 3; WP-3.8 (Niklas, 2026-12-29: "start WP-3.8")
Phase: 3

## Question

The history leaves ruins, mounds and old roads, and says where. How do they reach the ground a player walks on?

## What the code has today

- The record of seed 1983 holds 1,035 ruins, 141 mounds and 75 roads nobody keeps up. It also holds 428 monuments, 122 mines, 28 scars and 1,779 underground places.
- `writeTrace` (`apps/nornir/src/history/writer/`) turns one ruin, mound or road into operators of the edit stack and a list of stones. It looks for level, dry, open ground within 3 km of the place in the record, because the history knows a place only to a cell of its map. Nothing calls it but its test.
- A settlement's ground joins the edit stack when the player comes near (`TerrainEdits.adoptSettlement`, P-065). The stack accepts late operators from settlements only.
- The record ends with the worker that made it. An open world keeps the towns, roads and names, and nothing that says what lies in ruins.
- No layer draws a loose stone that a host asks for, and no obstacle source knows one.

## Options

1. **All traces when the world opens** (P-059, step 3): one list of operators passed to `openWorld`. A site search reads the drawn ground for 1,176 places (ten of them great mounds, which wait for D-1142), and a ruin has about a hundred operators, so the build grows and the stack carries some hundred thousand records for places the player may never see.
2. **Each trace when the player comes near**, as settlements do it. The build stays as it is, the cost follows the player, and no stored world changes.

## Recommendation

Option 2, in two packages.

**WP-3.8a Ruins and mounds.**

1. The stack adopts operators of a new kind, `site`, numbered like a settlement's, so that the order of arrival never matters.
2. A layer of the world view, `sites`, takes places from the host: a direction, a reach and a function that answers with operators and stones once the ground there is known. The layer adopts the operators, draws the stones, and gives them to the obstacle records. The engine learns nothing of ruins; another game could use the same layer for its own earthworks.
3. The settle worker hands over the marks beside the towns, and Nornir keeps them in the world database under the world's key. For a world stored before this package, the worker builds the land again from the seed and tells the history once more.
4. The writer reads the ground without settlements and without other traces, and keeps clear of today's settlements and roads. Where the history put several traces near one place, each takes only ground nearer to its own seat than to any other's. A site is then a function of the world and the trace, whatever the player saw first.
5. A trace the writer refuses is reported with its reason; `tools/sites.preview.ts` lists them for a whole world.

**WP-3.8b Old roads.** An abandoned road needs a line over the ground. The engine's aligner takes about a minute and a half for 79 km, because it grades for carts; the old builders went over the hill, so a cheaper line will do. The package finds that line in stretches near the player and lays what the years have left.

1. The router of the cart tracks finds the line (D-1461). It lays a piece of 8 km in about half a second, tiles included, on a machine without a graphics card. A coarse way over the global grid comes first, round lakes, steep land and towns; it is cut into pieces at anchors, and the pieces near the player are laid by workers, as the footpaths are.
2. A road ends at the gate of its ruin, which is laid first (D-1462), and at the edge of a town of today.
3. Roads that run together are one road until they part. Where two share a stretch, the better kept one is laid.
4. The history decides what is left, a stretch of about 220 m at a time (D-1463): paving in patches with grass between the stones, kerbstones, a milestone about every kilometer. A lost stretch keeps a strip of short grass.
5. Rivers are forded (D-1464).

Monuments wait for P-026, underground places and mines for phase 4 (P-060), as the build order has it.

_Done when_ (WP-3.8a): within 10 km of the player every ruin and mound of the record stands on the ground, within 3 km of the recorded place, or is listed with the reason that nothing is left; a second visit from another side gives the same ground and stones; a body cannot walk through a wall; the frame time of the benchmark paths stays within today's.

## Decision

Niklas asked for WP-3.8 on 2026-12-29. That the traces arrive with the player and not at the opening departs from step 3 of P-059 and is recorded as D-1458.
