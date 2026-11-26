# P-014: Specialist: encounter designer

Status: prioritized
Date: 2026-11-26
Origin: docs/design.md, Section 7
Phase: 5

## Question

How the encounter designer populates a region with mobs, camps, patrols and bosses that fit its level band, biome, story role and mood, and how it keeps early regions trivially safe at high level.

## What the code has today

Nothing of mobs or encounters. The terrain, forests, caves (none yet), roads and settlements it would read exist; the level-of-detail rule says a game refines its units around its camera as the renderer refines its tiles (`CLAUDE.md`, "Level of Detail").

## Options

- Mob families per biome and per god aspect, with a level range per region from the band.
- Encounter templates (a camp, a lair, a patrol along a road, a boss at a landmark) placed against the graph and the terrain.
- Density by distance from roads and settlements, so the roads are safe and the wilds are not.

## Recommendation

All three; the designer is a stage that writes placements to the game layer, deterministic from the seed.

## Decision

2026-11-26, Niklas: mob families, encounter templates and density by distance from roads, all three. Decision log D-063.
