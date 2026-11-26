# P-011: Specialist: set dresser

Status: prioritized
Date: 2026-11-26
Origin: docs/design.md, Sections 7 and 8
Phase: 4

## Question

How the set dresser bends a region toward the mood in its brief, separately from its biome: a harsh desert made welcoming with watering holes, palm oases and quaint structures; a mild forest made ominous with dead trees, mist and ruins.

## What the code has today

The levers exist as world and renderer data: zone recipes that shift palette within limits and store haze, grading, sun warmth, tree and cover kit weights, landform props, cloud regime and ambient particles, of which only the palette shift is applied today (`src/world/zones.ts`, `docs/visual-style.md`, "Zones"); the tree kit and ground cover (`src/render/world/forest/`, `ground/`); landform props (`src/world/props.ts`); the effects system for mist, smoke and fire; the weather presets.

## Options

- The dresser writes a look recipe per zone from the brief's mood, finishing the recipe fields the renderer does not yet apply.
- The dresser also scatters mood props (shrines, standing stones, dead trees, campfires, lanterns) through a new props channel.
- Mood as a small vocabulary (cozy, eerie, grand, desolate, lush) with a table of levers each, tuned by eye in the headless renders.

## Recommendation

Start with the vocabulary and the recipe fields; props come once phase 2 has a fantasy prop kit.

## Decision

2026-11-26, Niklas: yes to all three options. Decision log D-060.
