# P-004: Combat rules

Status: prioritized
Date: 2026-11-26
Origin: docs/design.md, Sections 13 and 17
Phase: 5

## Question

The details of tab-target, stick-and-face combat: facing and range rules, positional abilities, the global cooldown, how targets are selected and shown, and how combat stays stylized with little or no gore.

## What the code has today

Nothing of combat. The chase camera (`src/render/world/camera/chaseCamera.ts`) follows a target with springs and free look; the one height function and the line-of-sight helpers in `src/world/edits/` are what range and facing checks would read. The effects system (`src/render/world/effects/`) draws puffs, fire and blasts for spells.

## Options

- Facing: a cone the attacker must face into; or a soft rule that turns the character toward its target.
- Range: melee reach and spell ranges in meters (SI, as everything), with a leeway band.
- Global cooldown: 1.5 s as in the reference games; shorter; or none with per-ability cooldowns only.
- Positional abilities: behind-the-target bonuses, flanking, or none.

## Recommendation

Start from the reference games' rules (facing cone, 1.5 s global cooldown, range leeway) and prototype against basic mobs before departing from them.

## Decision

2026-11-26, Niklas: in the manner of World of Warcraft, with a global cooldown and ability cooldowns. Decision log D-054.

2026-12-24, Niklas: swing speed, attributes and damage follow Dark Age of Camelot. Decision log D-1037; P-057 asks whether a style goes with the swing in place of the global cooldown.
