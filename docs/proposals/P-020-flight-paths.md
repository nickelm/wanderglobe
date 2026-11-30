# P-020: Flight paths

Status: open
Date: 2026-11-30
Origin: Niklas, reviewing WP-2.2a (2026-11-30): "flight paths make sense for levels (like roads but no ground)"
Phase: 4 (the director's zones and level bands) and 8 (travel)

## Question

Should the world graph carry flight paths: fixed routes a griffin or another mount flies between settlements, as roads run between them but without ground under them? How do they serve the level bands, and what decides where they run?

## What the code has today

- The world graph (`src/world/graph/`) holds settlements, main and local roads, bridges, ports and shipping routes (with straits), named features and the chosen wonders. Shipping routes are the one network that does not follow the ground: lanes between ports over open water.
- P-008 asks whether sea and air crossings run in real time or as transitions; D-090 makes flying (mount and free camera) available everywhere during development.
- Nothing plans travel by air, and the director (phase 4) does not exist yet.

## Options

1. **A graph network like shipping.** Flight nodes at towns and cities (a flight master's roost), edges between nodes within a mount's range, laid out as great-circle legs that bend round high peaks and keep a cruising height over the one height function. The director unlocks nodes as the player discovers them, and a level band's zone gets its node when the player first reaches it, so flights take the player back to places already earned, not ahead of the curve.
2. **Edges by the director only.** The physical graph stays as it is; the director (phase 4) adds flight edges between the hubs of the zones it lays out, as it adds quests.
3. **Open skies only.** No fixed routes: a mount flies anywhere once unlocked (P-008's real-time option), and flight paths are not needed.

## Recommendation

Option 1, with the director deciding which nodes exist and when they open (as in option 2): the legs are a physical fact of the world (where a griffin can fly between two roosts, round which mountains), and the progression is the director's. Build the legs with the graph in phase 4, when the director needs them, and settle P-008 first, since a flight as a transition needs no leg geometry at all.

## Decision
