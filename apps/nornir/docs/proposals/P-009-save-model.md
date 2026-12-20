# P-009: Save model

Status: in build order
Date: 2026-11-26
Origin: docs/design.md, Sections 4 and 17
Phase: 1 (the record), 5 (characters)

## Question

One persistent world per character, or several worlds a character may visit? And what a save holds.

## What the code has today

Worlds are cached in IndexedDB (`src/world/worldStore.ts`, database `wanderglobe-worlds`) keyed by a hash of the planet parameters, the grid resolutions and `GENERATOR_VERSION`; a cached world loads in seconds, a cold one regenerates from its seed in about a minute. There is no player save: no position, time or state survives a reload except through URL parameters. Package WP-1.4 adds a save record (seed, parameters, version, position, heading, world time) regardless of this decision.

## Options

1. One world per character: the character is born into a seed and stays; the seed is shown so a friend can generate the same world.
2. Several worlds: a character carries levels and gear between seeds; the director rebands each world for the character's level.
3. One world per profile holding several characters, as in the reference games' realms.

## Recommendation

Option 1: the history, the rumors and the shards are one world's story, and a character who leaves it leaves the story. Decision log D-047.

## Decision

2026-11-26, Niklas: option 3, a profile holding one world with several characters, and a profile may also roll a new world with new characters. Decision log D-047; package WP-1.4.
