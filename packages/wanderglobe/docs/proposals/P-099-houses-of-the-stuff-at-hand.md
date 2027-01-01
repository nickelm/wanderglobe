# P-099: Houses of the stuff at hand

Status: in build order
Date: 2027-01-01
Origin: Niklas, 2027-01-01, in Satholow: "It looks good. But maybe we need to mix in some earthen houses too. My question is: how do these people get all this wood?" The same day in Dedond, "maybe again need some earthen houses to be realistic", and in Crauveig, "lots of wood and in a desert; may need to mix in earthen houses too".
Phase: 2

Code paths are under `packages/wanderglobe/src/`.

## Question

Should what a house is built of follow the wood that grows round the place, and how?

## What the code has today

- **Satholow** (English, red rock desert) has no forest within 16 km, by the biomes' own forest cover. Dedond (Norse, hot desert) has none either, and Crauveig (Celtic, red rock desert) has none within 8 km and little beyond. Satholow builds in boards, logs and timber frames, as an English village in a wood does. The honest answer to the question is that its people cannot get that wood.
- **A people builds in its own pack wherever it lives** (D-1439). In a desert only what it plants and stores changes (`inDesert`, WP-2.281).
- **Houses of a neighbor's pack** can already stand among a settlement's own (`guests.ts`, WP-2.211), today near a border of style regions only. Inns, halls, temples and every trade's own house stay the settlement's.

Seed 1983 has 15,993 places that do not build in earth already. Forest cover is the mean of the biomes' shares within 8 km, about as far as a cart hauls a beam and is home by night:

| Forest round the place | Places | Where                                                            |
| ---------------------- | ------ | ---------------------------------------------------------------- |
| Under 5%               | 1,167  | about 750 in cold desert and tundra, about 420 in warm, dry land |
| 5 to 15%               | 850    | mostly tundra, cold desert and savanna                           |
| Over 15%               | 13,976 | everywhere else                                                  |

As built (WP-2.306), over all 16,171 settlements of seed 1983: 14,303 are unchanged, 547 take earthen houses (358 in full, 189 in part) and 1,321 stone and turf (672 in full, 649 in part).

So the question touches about one place in eight.

## Options

- **(a) Leave it.** Timber comes by road. It is true of a rich town's hall, and of no whole village.
- **(b) Earthen houses among the people's own in warm, dry land**, by the system of guest houses that exists.
- **(c) The people's own houses in stone and turf where it is cold**, by the weights of walls and roofs in its own pack.

## Recommendation

**(b) and (c), by climate.**

1. **Warm and dry, under 5% forest:** three of four ordinary houses are earthen. The inn, the hall, the temple, the smithy and the rest stay in the people's own style: their timber was hauled from afar, and that shows who is rich.
2. **Cold, under 5% forest:** the people's own shapes, with stone walls and turf roofs wherever the pack has them. Flat earthen roofs do not suit snow.
3. **5 to 15% forest:** half of either change.
4. **Fences** of rails and wattle become low walls of dry stone or earth, and woodpiles go.

The share is read from the world's biomes once for each place. Plans change; the stored world does not.

A trial with Satholow's plan (three of four houses earthen, nothing else changed) needed no new code. It shows what remains: the wooden fences, and two kinds of house side by side that share no color. A lime-washed or ochre wall on both would tie them together.

## Decision

Accepted by Niklas on 2027-01-01 (D-1540): yes to both questions, as recommended. WP-2.306 builds it.
