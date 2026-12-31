# P-085: A first mount

Status: prioritized
Date: 2026-12-31
Origin: Niklas, who wants mounts "very soon (after starter area)"; before that `gameplay-slice.md`, question 9 (2026-12-18)
Phase: 2 for the ride on the proving ground; its place in the world follows the start area
Side: Nornir, with a check on the world track

## Question

Distances in this world are long, and a run is 9 m/s. What is the first mount, how does one get it, and how do its rules meet the fight?

## What the original does

- Everyone got a horse by a quest at level 35, and could buy better ones. The ordinary horse gave 35% more speed and the better ones 50% ([the developers' answers](https://www.gamebanshee.com/dqxa), as a search quotes them; the page itself is out of reach from here).
- One whistles, stands still for 5 seconds, and is in the saddle. A step or sitting down stops the call. Any speed song on the rider ends with the whistle.
- A hit taken, an attack, a harmful spell or death puts the rider on the ground at once. Helpful spells work from the saddle.
- The horse and a speed song do not add up; the faster of the two counts.

The last three points come from OpenDAoC's source, read for its rules.

## What the code has today

- The body, the input and the keeper of saves know one way to move. A speed song exists for the Shaman (126 to 156%).
- The ground is asked for 3 seconds ahead of the camera, whatever its speed, so a faster traveler asks farther ahead. Nobody has measured whether it arrives in time at twice a run.
- The body follows the ground down by 0.3 m a step. At 120 steps a second it leaves the steepest slope that holds it only at 35 m/s, so no horse flies off a hill.
- A model is at hand. Quaternius's _Ultimate Animated Animals_, the pack our wolf comes from, is CC0 and has a brown and a white horse. Its download was over its quota on 2026-12-31, so the clips are unread. I could not read the license of the horse Niklas chose (`https://poly.pizza/m/qvTrSG9pZF`): the page keeps programs out.

## Options

1. **When.** (a) Level 35, as in the original. (b) As one leaves the start area, about level 10. (c) From the start.
2. **What it is.** (a) A call, as in the original: the horse comes from nowhere and is gone afterward. (b) A horse that stands in the world, can be left behind and be stolen or killed.
3. **Speed.** (a) 135%, and later 150%. (b) More, since this world is larger.

## Recommendation

- **When: (b).** Niklas asks for it soon after the start area, and our distances are longer than the original's. This is a departure from the rules (D-1516).
- **What: (a).** The original's call, with its 5 seconds and its three ways to fall off (D-1517). A horse that waits in the world is a later wish, and a good one for a stable in town.
- **Speed: (a).** 12 m/s first, 13.5 m/s from a better horse at level 35 (D-1516). The Shaman's best song, at 156%, stays faster for a group, as in the original.
- **Slopes and water.** A horse goes where its rider could walk, and swims as a rider does: one rule for all ground. It does not enter a tunnel lower than 2.6 m, a house or a dungeon; the rider gets off at the door.
- **Companions** call theirs as the player does, and ride in formation.
- **Model.** The CC0 pack's horse first, with a saddle of our own. If Niklas's horse proves to be CC0, we compare the two (D-1518).

## Packages

1. The ride on the proving ground: the call, the seat, the gaits, falling off, and tests.
2. In the world: the ground's arrival measured at 13.5 m/s on the G14; the world track fixes what is late.
3. Companions, a stable to buy from, and coats.

## Decision

Accepted as recommended (Niklas, 2026-12-31; D-1516 to D-1518). It has a place in the build order after the interface.
