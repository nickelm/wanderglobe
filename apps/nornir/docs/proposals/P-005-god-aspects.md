# P-005: God aspects

Status: prioritized
Date: 2026-11-26
Origin: docs/design.md, Sections 6 and 17
Phase: 3 (the sundering in history), 9 (the shards in play)

> **Retired in part 2026-12-31** (P-088): the god is not bound and no final battle comes; the shards' aspects stay as places.

## Question

How many aspects does the sundered god have, and does binding an aspect differ from defeating it? Each shard lands in an extreme place and takes its aspect from the terrain: fire, ice, the deep, and so on.

## What the code has today

The physical extremes a shard would land on exist as data: provinces and lithology (volcanic arcs, hotspots, glaciated lowlands), climate and biomes (ice, sand sea, jungle), the drainage's deep basins and closed basins, peaks by prominence, and the chosen wonders (`src/world/geography/`, `src/world/graph/wonders.ts`). Nothing yet reads them for a story.

## Options

- Count: one per continent beyond the first; a fixed five to seven; or one per distinct extreme the world offers, so the count varies by world.
- Binding versus defeating: one verb; two outcomes with different costs and world effects (a bound aspect's region heals, a defeated one's stays scarred); or a choice per aspect that the final battle remembers.

## Recommendation

A count that follows the world's extremes, with a floor and a ceiling, honors "everything is generated"; the binding-or-defeating choice is worth having if it changes the world the player walks back through.

## Decision

2026-11-26, Niklas: the count varies by world, each aspect picked from a list by its landing terrain, and each affects the surrounding landscape (fire-blasted, wind-scoured, flooded, and so on). Binding versus defeating stays open. Decision log D-055.
