# P-010: Specialist: settlement planner

Status: prioritized
Date: 2026-11-26
Origin: docs/design.md, Section 7
Phase: 4 (briefs), 6 (quest hubs)

## Question

What the settlement planner does with a zone brief: how it turns a brief's level band, story role and mood into a quest hub, a village, a fortified town or a ruin, and how it asks the world's generator for the result.

## What the code has today

A settlement generator (`src/world/settlements/`) plans towns on demand in a worker: streets from a tensor field, blocks, parcels, one building per parcel by district and cultural style, landmarks and places, colliders, with ruin states and lighting levels set by the caller through the renderer's city layer. It knows nothing of any game (decision log D-013). Its styles and landmarks are modern in places (D-043), and its cultural regions come from the world layer until the history simulation exists (D-046).

## Options

- The planner only parameterizes the existing generator: style, size, district mix, landmark kinds, ruin state, lighting.
- The planner also places new settlements and structures (a temple, a keep, a shrine) through the graph and the edit system, per D-045.
- The planner lays out quest-hub furniture: an inn, a notice board, a quest giver's house, flagged as places the quest writer reads.

## Recommendation

All three, in that order of arrival, keeping the generator's interface and adding to the graph what planning needs (D-009).

## Decision

2026-11-26, Niklas: the planner makes quest hubs, at least one settlement per zone. Decision log D-059.
