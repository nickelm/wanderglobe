# P-013: Specialist: naming and language

Status: prioritized
Date: 2026-11-26
Origin: docs/design.md, Sections 5 and 7
Phase: 3 (history names), 4 (briefs)

## Question

How names and languages follow cultures: the naming specialist gives each people a sound, names their places, rivers and kingdoms in it, lets dialects drift along the history, and names gear, gods and quests in the right tongue.

## What the code has today

A toponymy generator (`src/world/names/`) with syllable inventories and phonotactic rules per naming flavor, one flavor per landmass, archipelagos a fifth, water the flavor of the nearest land; generic terms complete each name ("the Varden Range", "Lake Brann"). Names are a world-layer stage from `rng(seed, "names")`. The decision log's D-025 and D-046 move ownership of flavors to the history simulation.

## Options

- Keep the generator and make the history layer choose which flavor each region speaks, with drift (sound changes) over time.
- Extend the generator with morphology: roots and affixes, so a culture's names share meaning as well as sound ("-ford", "-burg" equivalents).
- A proto-language per world from which cultures' flavors descend, so neighbors sound related.

## Recommendation

The first in phase 3; the third is the one that makes a world's names feel like one history.

## Decision

2026-11-26, Niklas: morphology, in a few flavors per world. Decision log D-062.

2026-12-23: absorbed by P-053 (`naming.md`), which specifies the languages, the palettes and the naming service. The specialist becomes the director's use of that service.
