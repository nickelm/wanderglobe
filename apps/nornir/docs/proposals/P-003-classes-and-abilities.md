# P-003: Classes and abilities

Status: prioritized
Date: 2026-11-26
Origin: docs/design.md, Sections 12 and 17
Phase: 5

## Question

Which classes does the player choose from, what are their attributes and resources, and how is an ability kit designed and unlocked over the levels?

## What the code has today

Nothing. The walker (`src/app/walker.ts`) is a placeholder figure of model class `person` with walking and running speeds; there is no character model beyond `figure-walker`, no attributes, no abilities.

## Options

- A classic trinity (warrior, priest, mage) plus a rogue and a ranger, each a single kit.
- Classes with two or three specializations chosen at a milestone level.
- Classes tied to the world's cultures or to the god's aspects, so a world's class list is itself generated.

## Recommendation

None yet. Needs the combat rules (P-004) first.

## Decision

2026-11-26, Niklas: a classic trinity to start, with Dark Age of Camelot as the inspiration. Decision log D-053.

2026-12-24, Niklas: the attributes and the rules follow Dark Age of Camelot. Decision log D-1037; the rules and what is open are in P-057.
