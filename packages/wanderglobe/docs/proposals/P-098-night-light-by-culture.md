# P-098: Night light by culture

Status: open
Date: 2027-01-01
Origin: Niklas, 2027-01-01, on a walk at night: "I wonder if we should have some equivalent of the multicolored lights to light the way at night even more for Alb and Mid villages. Maybe there are big bonfires around a mid village, and more regular lamps in an Albion one?"
Phase: 2

Code paths are under `packages/wanderglobe/src/`.

## Question

How do the English and the Norse villages light their ways at night, so that each realm is known by its light as the Celtic one is?

## What the code has today

- **The Celtic village** has pale green lamps on bent boughs, lamps in several colors in the green's tree and pinpricks of light in the crowns (WP-2.266, WP-2.267).
- **The English and the Norse village** share one wooden lantern post and one rate. A cobbled main street has a lantern every 25 m. A village's main street of earth has one every 71 m, and its lesser streets one every 120 m or more (`streets` in `grown/life.ts`). Between two of them it is dark.
- **Light that falls on the ground** comes from the 16 lanterns nearest the eye (`render/world/city/lanternLights.ts`), each ending 11 m out. Sixteen at once is the most the ground ever pays for. The glow round a lantern is a single draw for the whole settlement.
- **Fire** exists twice: the hearth's flames in a room (`effects/hearthFire.ts`) and the toon campfire (`effects/presets.ts`).

## Options

- **(a) More lanterns everywhere.** The cheapest. The two realms still look the same at night.
- **(b) Each realm its own light.** Lamps for the English, fires for the Norse.
- **(c) Colored lights in all three.** It takes from the Celtic village what makes it known.

## Recommendation

**(b).** From a hill at night a player should tell whose village lies below: a string of small warm points, a few large fires, or pale green among trees.

### English: lamps that lead the way

1. A lantern about every 30 m on a village's main street and every 45 m on its other streets, on alternate sides.
2. A pair at each way in, so that the road's end shows from afar.
3. A bracket lantern by the door of every inn, hall, smithy and temple.

### Norse: fires

1. One great fire in the open middle of the village, in a ring of stones with logs to sit on. It gives the place where people gather in the evening, which P-092 needs.
2. A fire basket on a post at each way in, at most four.
3. The lantern posts stay by the houses at today's rate.

A fire's light reaches 20 m and flickers slowly. The great fire burns down to embers after midnight; the baskets burn until dawn. Fires stand clear of thatch, by 8 m for the great one.

### Cost

A fire takes one of the 16 lights, with a longer reach, so the ground never pays for more than it does today. Each fire's flames are one small draw within about 150 m, and a glow farther off. A village has at most five.

## Decision

Waits for Niklas:

1. Lamps for the English and fires for the Norse, as above?
2. Should the great fire burn every night, or on feast days and in winter only? Recommended: every night.
