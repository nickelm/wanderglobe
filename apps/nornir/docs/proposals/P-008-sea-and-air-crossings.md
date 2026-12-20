# P-008: Sea and air crossings

Status: prioritized
Date: 2026-11-26
Origin: docs/design.md, Sections 10 and 17
Phase: 8

## Question

Do long sea and air crossings play in real time, with the player aboard a ship or airship over the open globe, or use a loading transition?

## What the code has today

The whole globe exists and renders from standing height to orbit; the observer camera already flies it (`src/render/world/camera/observerCamera.ts`). The world graph has shipping routes between landmass nodes from port to port, with lengths and straits (`src/world/graph/ocean.ts`); the chase camera follows any moving target. The ocean's look from altitude is tuned (`docs/visual-style.md`, "Water"); nothing above 20 km is.

## Options

1. Real time at a brisk ship or airship speed, with the player free to walk the deck.
2. A transition: fade out at the quay, fade in at the far port, with a map animation between.
3. Real time but skippable: the crossing plays until the player chooses to sleep through it.

## Recommendation

Option 3 keeps the spectacle the renderer can already deliver without making a crossing a chore.

## Decision

2026-11-26, Niklas: a loading transition for now, as in World of Warcraft. Decision log D-058.
