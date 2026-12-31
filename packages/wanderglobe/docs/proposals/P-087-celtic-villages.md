# P-087: Villages of the Celtic realm

Status: in build order
Date: 2026-12-30
Origin: Niklas in Pael Kych (seed 1983), 2026-12-30, by the world track's session: "How can we make a celtic village look different from an English one? [...] Celtic would be more close to nature, maybe open pavilions, some more cupolas and pointed towers, more magic and less martial?" and "Yes to all four" to a proposal in two stages.
Phase: 2, closing

Code paths are under `packages/wanderglobe/src/`. Nothing is built. Efforts are estimates.

## Question

What tells a village of the Celtic realm from an English one, at a glance from the next hill and again in its lanes, and what does it cost?

## What the code has today

**One look for two realms.** The Norse have had their own houses since WP-2.250: the history names the pack `norse-longhouses` for every culture whose base is `norse` (`given.ts`). Celtic and English cultures name none, so both take `medieval-north`: timber frames, plaster, gables, stone plinths. Only the names and the guild's flags differ.

**What a new pack can use as it is.**

- The way in: a pack named by the history overrules the climate's choice. One line in `given.ts` does it.
- The village green, which Niklas likes in Pael Kych, with room for something in its middle.
- Hedges, wattle fences and thatch, all in the northern kit.
- A half-round end on a house, with its cone of thatch (`composeFeatures.ts`). Two of them make an oval house.
- Bent long walls (`bow`) and, since WP-2.251, towers with louvered tops.

**What is missing.** Open pavilions, pointed caps, trees as a building's part, a round plan, and rooms in a round house: the floor plan, the furniture and the walking rules all assume rectangles.

## Options

### What one sees

| From       | English                              | Celtic, proposed                                                                |
| ---------- | ------------------------------------ | ------------------------------------------------------------------------------- |
| A far hill | Gables along a street, a square keep | A loose ring of round and oval thatch, one or two slender towers over the trees |
| The lane   | Plaster, frames, stone walls         | Wattle and daub, hedges and turf banks, carved posts, ivy                       |
| The middle | A paved market                       | A green with one great old tree or a ring of plain standing stones              |
| The hall   | A closed guild hall                  | A hall with open sides under a wide roof                                        |
| Training   | A fenced yard with posts and racks   | A grove or a pavilion; the class trainers still need a place to stand           |
| By night   | Warm windows, a watch lantern        | Pale lamps hung in trees and pavilions                                          |

### How far to go

- **(a) Colors and ornament on the northern houses.** One small package. From a hill nothing changes.
- **(b) A pack of its own on the northern houses, with new parts.** Pavilions, slender towers with pointed caps, the green's tree or stones, wattle, hedges, lamps. Lanes and skyline differ; the houses stay rectangular. Two packages.
- **(c) Oval houses as well.** Two half-round ends on a short middle, under one thatch. The middle stays a rectangle, so rooms, doors and walking keep their rules, and the ends become a bed or a store. One package more.
- **(d) True round houses.** One cone over one round room, with the hearth in the middle. The grammar, the interiors and the collision shapes need a round body. Two to three packages more, and P-069's round homesteads would share the work.

## Recommendation

**(b) first, then (c), and (d) only if the ovals fall short.** From a hill an oval house under steep thatch reads as round, at about a third of the cost. When the round homesteads of P-069 are built, true round houses come almost free.

1. **Stage 1, the village.** The pack `celtic-greens` on the northern kit; the tree or the stones on the green; pavilions; one slender tower per village and up to three per town; wattle, hedges and turf banks where the English have walls; pale lamps. Class trainers stand in a pavilion or a grove.
2. **Stage 2, the houses.** Oval cottages, farmhouses and workshops; from towns on, some northern houses among them.

**Magic, in moderation.** A lamp without a flame and a ring of stones that hums at dusk say enough. Effects stay on the green and at the towers, so that a village remains a place where people bake bread.

**What stays out.** P-072's careful line holds: nothing is taken from another game's Hibernia. Knotwork is drawn by our own rule and copies no manuscript, cross or stone; the stones carry no script, and no ring repeats a known site. The naming palette already leaves out the figures of the cycles and all words of rite, and the pack follows it.

**How we would judge it.** Niklas sees the same village from the same hill in both packs, with no labels, and names the realm of each. Then he walks one lane of each. New parts keep the kit's size and a village's frame time within a tenth of today's.

## Questions for Niklas (answered)

1. Is (b), then (c), the right order, with (d) waiting for the round homesteads?
2. A great tree or a ring of stones on the green: should each village draw one of the two?
3. Should towns of the Celtic realm keep a wall, as a turf bank with a hedge and timber gates?
4. Should the pack serve all peoples of the realm alike, or only some, with the elves' settlements getting more towers and the firbolgs' larger houses?

## Decision

Accepted 2026-12-31 (D-1527): "Yes to your four questions; I like your recos." The new look on the northern houses comes first (WP-2.266), then oval houses (WP-2.267); true round houses wait for the round homesteads of P-069. Each green draws a great tree or a ring of plain stones. Towns keep a wall: a turf bank with a hedge and timber gates. All peoples of the realm share one look first.
