# P-012: Specialist: quest writer

Status: prioritized
Date: 2026-11-26
Origin: docs/design.md, Sections 7 and 11
Phase: 6

## Question

The quest grammar: how the quest writer turns a zone brief and the history record into a regional chain and a set of side quests that refer to real places, factions and past events, and how a quest is represented, given, tracked and rewarded.

## What the code has today

Nothing of quests. The inputs exist in part: named features with geometry and importance (`src/world/geography/`), settlements with landmarks and places (`src/world/settlements/`), roads and bridges with names and detours (`src/world/graph/`). The history record does not exist until phase 3.

## Options

- A grammar of quest templates (fetch, escort, clear, discover, deliver, investigate) with slots filled from the brief and the record.
- Quests as graph queries: a template is satisfiable only where the world has the places it needs, so quests are always grounded.
- Text from templates and word lists (P-006 option 1 or 2), or from a model.

## Recommendation

Templates with graph-query slots, so every quest points at something the player can walk to. A detailed grammar is its own proposal once the history record's shape is known.

## Decision

2026-11-26, Niklas: quests as graph queries. Decision log D-061.
