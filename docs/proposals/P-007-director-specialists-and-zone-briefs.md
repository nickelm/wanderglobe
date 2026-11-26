# P-007: Director specialists and the zone brief format

Status: prioritized
Date: 2026-11-26
Origin: docs/design.md, Sections 7 and 17
Phase: 4

## Question

The full list of the director's specialists and the format of the zone brief each receives. The design names six examples (settlement planner, set dresser, quest writer, naming and language, encounter designer, landmark placer; P-010 to P-015) and says a brief carries biome, level band, story role, target mood and key landmarks.

## What the code has today

No director. The pieces a brief would point at exist: the world's zones with look recipes (`src/world/zones.ts`), which are the game's zones (decision log D-044), the world graph with settlements, roads and wonders (`src/world/graph/`), named features (`src/world/geography/`), the settlement generator's plain exports (`src/world/settlements/`), landform props and ground cover.

## Options

- Specialists: the six named; plus a historian (turns the history record into a zone's story), a cartographer (what the player's map reveals), a weather and season dresser.
- Brief format: a typed record in `src/game/` (plain data, cloneable, stored with the world), with fields for region id, level band, story role, mood, landmarks, factions present, history events, and a budget per specialist.
- Pipeline: each specialist a deterministic stage with its own random stream (D-005), run in order, each writing to the game layer and never to the physical maps (D-045).

## Recommendation

Define the brief record first, as the contract every specialist reads; add specialists one at a time, each with a proposal.

## Decision

2026-11-26, Niklas: the six named specialists, plus a historian as needed. The brief is per zone, and the world's zones are the game's zones (D-044). Decision log D-057.
