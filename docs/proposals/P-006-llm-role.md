# P-006: The role of an LLM

Status: prioritized
Date: 2026-11-26
Origin: docs/design.md, Section 17
Phase: 3–6 (naming, dialogue, quest text)

## Question

Should a language model take part in naming, dialogue or quest text, at generation time or at play time, and if so under what constraints?

## What the code has today

Names come from a deterministic toponymy generator with syllable inventories and phonotactic rules per naming flavor (`src/world/names/`), so a seed names its world the same on every machine. There is no dialogue and no quest text. The app is a static site with no server (decision log D-008), so a model at play time would run in the browser or call a service the player supplies.

## Options

1. No model: grammars and templates for names, dialogue and quests, all deterministic from the seed.
2. A model at authoring time only, to grow the grammars and word lists that ship with the game; play stays deterministic and offline.
3. A model at generation time, run once per world and cached with it; determinism per seed is lost unless the output is stored.
4. A model at play time for dialogue, behind an optional key.

## Recommendation

Option 2 preserves determinism (D-005), offline play and static hosting; revisit option 3 or 4 only if templated text reads flat in phase 6.

## Decision

2026-11-26, Niklas: no model for now; grammars and templates, deterministic from the seed. Decision log D-056.
