# P-002: Level cap and the difficulty curve

Status: prioritized
Date: 2026-11-26
Origin: docs/design.md, Sections 9 and 17
Phase: 4 (zones), 5 (character)

## Question

What is the level cap, and what shape does the curve of level against road distance take? The design fixes the principles: bands rise with the shortest road path from the start, in zone-sized steps, steep near home and flat farther out, the starting continent covering roughly the first half of the levels, a cap around 100, gray mobs far below the player.

## What the code has today

Nothing of levels. The world graph has the roads with lengths and classes (`src/world/graph/roads.ts`, `routes.ts`) and the settlements, so road distance from any start is a shortest-path query over the graph; the world's zones (`src/world/zones.ts`) are the zone-sized steps (D-044).

## Options

- Cap: 50, 60, 100; a smaller cap makes each level a bigger event, a larger one a smoother climb.
- Curve: logarithmic in road distance; piecewise by continent (half the levels on the first); a fixed number of zones per band.
- Gray threshold: a fixed level gap, or a share of the player's level.

## Recommendation

None yet. Prototype the band assignment on a few seeds in phase 4 and plot level against distance before choosing the cap.

## Decision

2026-11-26, Niklas: level cap 100, tentatively; the curve's shape is decided in phase 4. Decision log D-052.

2026-12-26, Niklas: "make the level cap 50". The curve's shape stays for phase 4. Decision log D-1240.
