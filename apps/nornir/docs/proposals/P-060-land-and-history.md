# P-060: The land and its history, one loop

Status: open
Date: 2026-12-25
Origin: Niklas, 2026-12-25: "the world geography gives the parameters for the history but the history will affect the world too. […] We made some fake history to get zone names and such, but this should all be refactored to be the domain of the history layer." With it: great works that reshape land, dwarves and vättar who live underground, and dungeons cut with the tunnel code.
Phase: 3
Side: both

## Question

P-059 lets the engine take towns, roads and names from the history. What else belongs to the history, what may it do to the land, and how do its underground peoples get their halls?

## The rule

Three stages, each reading only what came before it.

1. **The land.** Plates, erosion, climate, rivers, caves. Nobody has made any of it, and nothing in it depends on a history.
2. **The history.** Three millennia told on that land. It owns everything that a people made, named or ruined.
3. **The world today.** The engine builds the land with what the history left on it.

A test for the borderline case: would this exist if no one had ever lived here? If yes, it is the land's. A river is the land's and its name is the history's; a cave is the land's and the hall carved into it is the history's.

## What moved on 2026-12-25

| Fact                          | Before                                 | With a history                                                                                         |
| ----------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Towns and villages            | weighted sampling over habitability    | the settlements that stand in the present                                                              |
| Hamlets                       | the engine's lattice                   | the same lattice between the history's towns, named in the nearest culture's language                  |
| Roads                         | links between neighbors, by size       | the history's roads first, then links for whatever has none                                            |
| Building and field styles     | by landmass and a region index (D-171) | by how each culture builds, where the climate permits it                                               |
| Names of rivers, seas, ranges | syllables, by landmass                 | the name given by the first people to live there, with its gloss                                       |
| Names of zones                | syllables, by quarter of longitude     | a name for country in the language of the nearest culture                                              |
| Names of peaks and hills      | syllables; renamed after the erosion   | a height that had a name keeps it if the erosion left one of its kind within 40 km; others as zones do |

The engine's own versions remain for a game without a history; with none given, the pinned digests of seeds 1983, 4 and 7 are unchanged.

## What the history may do to the land

Today it may do nothing. D-124 says that a work adopts what the land offers, and D-045 lets only the director nudge the terrain. Niklas's direction changes that: "the world may be terraformed (Xerxes cutting canals into Greece for his fleet, the Suez Canal, the pyramids, etc), but all has its place."

I propose five conditions for a **great work**:

- **It has a reason in the record.** A ruler with a motive, a site and the means begins it, and an event says why. Xerxes had a fleet to bring past Athos, where an earlier one was wrecked.
- **It costs.** Years, harvest, people. A war or an indifferent heir can stop it, and an unfinished canal stays as a ditch.
- **It has consequences.** An open canal moves trade, war and plague; a dam feeds the valley below and drowns the one above. When it fails, that is an event as well.
- **It is bounded.** Each work is a set of operators of the edit stack, or a dam of the water plan, with an extent and a depth limit. Plates, erosion, climate and the course of rivers are never computed again.
- **It is refused openly.** If the ground cannot take it, the chronicle must not claim that it stands.

The simulation comes first: a canal that exists only in the record already changes who trades with whom. In the ground, the mound, the wall and the causeway need only operators we have. Dams have been in the engine since the water stage (WP-2.162, D-1001). The ship canal is hardest, because the engine never edits ground at or below sea level (D-124), so a cut needs its own exception and a sea lane that uses it.

## Commissions: possibilities on purpose

Niklas asked whether the historian should "get more powers to terraform to create specific possibilities". The director will want things of a world: a drowned city, a pass held by a wall, a hall with a dragon in it. Two ways to get them:

1. **Force.** The director orders the event. The chronicle then contains things that happen because a game needed them, and pillar 1 suffers.
2. **Commission.** The director hands the historian a short list of wishes before the history starts. Each wish raises the weight of the motives that lead there: more pride for rulers near a neck of land, say. The game then tells several histories from sub-seeds and keeps the one that grants the most wishes. Nothing is forced, and every canal still has a king who wanted it.

I recommend the second. One history takes about 8 s on this container, so choosing among four costs half a minute once per world.

## Under the ground

Dvärgar and vättar live there (Niklas, 2026-12-25). For the history this means land of another kind: hall sites in mountain rock, low hills and banks to dig under, caves. A hall needs rock overhead, water, and food that it mostly has to buy with metal and stone, so a war over an open valley can starve a mountain. A realm of the fields and a household below them can share one place.

For the engine it means **underground sites**: a plan of passages and rooms, taken from the record, cut with the tunnel code's cutters. A natural cave, a hewn hall and a cave made into a hall are then one thing with different styles, and a dungeon is a hall whose people are gone. The number of rooms follows from how many lived there and how long. D-113 asks for a kit on a grid for built spaces. I recommend one mesher for all of them instead, with the kit's doors, pillars and stairs as dressing, because a cave carved into a hall needs a seam between the two that a separate kit would have to hide.

## Order

1. The way in for towns, roads, styles and names (P-059). Built on the branch, off by default.
2. The underground peoples (done, D-1143, D-1154) and the great works (done, D-1155) in the simulation; then rule below the ground and the fall of halls. On the branch.
3. Operators and dams from the history, so that ruins, mounds, walls and dams stand in the walked world.
4. Underground sites: the ground, then the mesh and light, then the history's layouts. This moves WP-2.37 and part of D-115's phase 4 ahead.
5. Works in the ground, the canal last.
6. The history on by default. The benchmark's paths and the review places are then laid out again.

## Decision

The direction is Niklas's (2026-12-25; D-1140, D-1142, D-1143). Open: the bounds of a great work in the ground (D-1142), the mesher (D-1144), the order (D-1145), commissions (D-1146), how many works (D-1156), the rock function in the contract (D-1157).
