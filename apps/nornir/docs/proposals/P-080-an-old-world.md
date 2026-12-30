# P-080: An old world

Status: in build order (WP-3.12 to WP-3.14; WP-3.14 is built and waits for sign-off)
Date: 2026-12-30
Origin: Niklas, 2026-12-30, on the ruins of WP-3.8: "We do want ruins showing up everywhere, including smaller ones and not just big cities. This is an old world. What about the equivalent of Roman aqueducts and villas like in Albion?"
Phase: 3
Side: Nornir

## Question

People have lived on this land for three thousand years. How does a player see that on every walk, and not only at a ruined town?

## What the code has today

Measured on seed 1983, whose land covers 942,000 km².

- **Ruins are rare.** The writer lays 1,035 ruined towns, one per 910 km². From one to the nearest other is 13 km in the median.
- **They are all towns.** The history tells of settlements only: the median ruin had 429 people at its height, and nothing under 90 people leaves a trace.
- **The history knows more than it leaves.** It keeps the number of people, their culture and their realm for each of 1,565 districts at 121 dates. That is where every farm of the past is, as a count.
- **It has empires.** 65 were proclaimed, the first in year 545, and 749 of 841 realms have died. 146 towns once held 3,000 people or more.
- **It rarely burns a town.** 45 of the ruins burned down by accident, and 16 fell to an enemy, in three millennia with 452 wars.

## Proposal

### 1. Small remains, as a field

We treat the farms of the past as we treat the adventurers: a count until the player looks. For each district the history gives how many people lived there in each age, who they were and how the land has changed since. Near the player a lattice drawn from the seed turns this into places, as the engine does with the hamlets of today. Each place has an age, a builder and a reason, and is the same on every visit.

What stands there follows from the culture that built it:

| Base    | Small remains                                                               |
| ------- | --------------------------------------------------------------------------- |
| English | villas with a court and a bath, field walls, watchtowers, milestones, forts |
| Norse   | longhouse footings, stone ships, rune stones, boathouses, cairns            |
| Celtic  | ring forts, stone circles, crannogs on lake shores, passage graves          |

A few kinds belong to all three: a farm's footings, a well, a sheepfold, a wayside shrine, a lone gable, a burnt hall.

As a first value I suggest one remain every 1 to 2 km in land that was full for long, and next to none in land where few ever lived. A player then passes something on most walks, and an empty wilderness still feels empty.

### 2. Villas

A villa needs an empire: a rich house on good land, within a few hours of a town, tied to a road. It is left when the empire falls. Villas therefore lie in belts round the old capitals, and a player who meets three in a row has found where the empire was. They are the largest of the small remains, with a plan of their own: a court, a hall, a bath and a wall round the yard.

### 3. Aqueducts

An aqueduct is a great work of the history (P-060), like its canals: a ruler of a town of 3,000 people or more, with too little water beside it, has it brought from a spring in the hills. It has a year, a cost and an end. Our 146 large towns are the candidates.

On the ground the line follows the slope from the spring to the town, mostly as a low channel, and crosses valleys on tiers of arches. The engine's bridge kit already builds such arcades. Where the town has died the arcade is broken: piers with a few arches still standing. An aqueduct reads from kilometers away, so it is also a landmark that leads to its town.

### 4. A history that burns more

If scorched ruins are to be more than one in seventeen, more towns have to end in war. Today a conquered town nearly always goes on. I propose that a sack may end a town for good, tuned so that roughly one ruin in six fell by violence. This changes every history, so names and borders of seed 1983 would change with it.

### 5. Tall ruins

Niklas, 2026-12-30: "church or guild hall ruins could be very tall." Today the tallest ruin is a hall with walls of 7 m, and only towns with two rings of walls have one. A town of 400 people or more had a temple of its faith, and one of 1,000 or more also a guild hall. Their ruins keep what lasts longest in stone: a gable with an empty window, a row of piers, one corner of a tower. I suggest 10 to 15 m for a small town and up to 30 m for a great one, so that a traveler sees the gable over the trees before the town.

## Packages

- **WP-3.12 Small remains.** The field, six kinds shared by all and three to each base. _Done when:_ on seed 1983 a walk of 5 km through land that was settled for 1,000 years passes at least two remains, a walk through land that never was passes none, and the frame time stays within today's.
- **WP-3.13 Villas, tall ruins and burned towns.** _Done when:_ the gable or tower of a town of 1,000 people is seen from 1 km over open land, nine of ten villas lie within a day's ride of a capital of the empire that built them, and one ruin in six ended in violence on worlds 1 to 25, with everything WP-3.10 and WP-3.11 asked still true.
- **WP-3.14 Aqueducts.** _Done when:_ each aqueduct of the record falls all the way from its spring to its town, stands on arches where it crosses a valley, and is seen from 3 km.

## Open questions

All three were answered on 2026-12-30 as recommended.

1. **How dense?** One remain every 1 to 2 km in old farmland (WP-3.12).
2. **May the history of seed 1983 change** (point 4)? Yes, together with WP-3.13.
3. **Order.** These three packages come before levels 1 to 50 over the homelands: the levels need places to put things, and remains are such places.

## Decision

Accepted 2026-12-30 (D-1466): "I approve your three recommendations." Point 5 follows from Niklas's remark of the same day; its heights are values to try.
