# P-015: Specialist: landmark placer

Status: prioritized
Date: 2026-11-26
Origin: docs/design.md, Section 7
Phase: 4

## Question

How the landmark placer gives each region the dramatic landmark its brief asks for, visible from far away: a tower on a crag, a temple on a lake, a ruin on a hill, a shard's seat in an extreme place; and how it sites the final battle for drama.

## What the code has today

Natural wonders are chosen in the world layer (5 to 15 per world, `src/world/graph/wonders.ts`) and shaped by the tiles or by prop fields; sited edits and pads level ground for a structure (`src/world/edits/`); observer stations find the view that frames a wonder best (`src/render/world/camera/observerStations.ts`); line of sight runs through the one height function. There are no fantasy structure models yet.

## Options

- The placer chooses among existing wonders and prominent peaks for natural landmarks and adds built ones through the graph and the edit system (D-045).
- Visibility scoring: a candidate site scores by how much of the region sees it, using the line-of-sight helpers, so landmarks stand where the player will look.
- A landmark kit of model specs (tower, temple, keep, shrine, standing stones, great tree) in the style guide's budgets.

## Recommendation

Visibility scoring first; it is what makes a landmark a landmark, and it reuses what exists.

## Decision

2026-11-26, Niklas: choose from existing features, score by visibility. Decision log D-064.
