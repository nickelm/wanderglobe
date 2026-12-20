# P-001: World size

Status: in build order
Date: 2026-11-26
Origin: docs/design.md, Sections 2 and 17
Phase: 1 (decide), 2 (feel it)

## Question

Keep a world on the order of 1,000 km across, or shrink it for pacing? The design wants scale as a feature: travel takes time and matters, several continents, the first sea crossing as a chapter break.

## What the code has today

The planet has a **radius** of 1,000 km (`PLANET_RADIUS` in `src/core/units.ts`): a surface of about 12.6 million km² and a longest surface distance of about 3,100 km. The design says **diameter**, half the radius and a quarter of the area. Relief scale, landform gain, zone sizes, wonder spacing and the map's bands are tuned to the radius (`docs/world-design.md`, "Scale and Range"). Changing it is a constant plus a retune and a `GENERATOR_VERSION` bump (decision log D-042, package WP-1.6).

## Options

1. Keep the 1,000 km radius; a continent is a long journey, oceans are wide.
2. Halve to a 1,000 km diameter, as written; continents a few hundred kilometers across.
3. Keep the radius but make the walk and ride speeds, and the griffin, ship and airship legs, set the pace instead of the geometry.

## Recommendation

Decide after phase 2 gives a feel for walking speed against distance; option 3 is the cheapest lever and leaves the geography alone.

## Decision

2026-11-26, Niklas: shrink to a 1,000 km diameter (radius 500 km), keeping tall mountains and geographic features at their present size. Decision log D-042; package WP-1.6.
