# P-073: Three realms in the history, and phase 3's order again

Status: open
Date: 2026-12-28
Origin: P-072 (Niklas, 2026-12-28), and his answer the same day (below)
Phase: 3

## Question

Nornir now has three realms, always the same three (D-1368), each with a homeland where levels 1 to 50 are played, and fights of eight in zones found in the world (D-1380). The history still forms three to five factions round the shards of the god. What has to change in it, and which of phase 3's remaining packages does the new game need first?

Niklas, 2026-12-28, while this was being written:

> Three realms in conflict; there may be more neutral factions. But they should be the alb, mid, and hib ones we used to have. Subset of original classes to start. We may introduce new realms and or classes later.

So the three are modeled on Albion, Midgard and Hibernia, whatever else a history holds, and lands outside them may be neutral (D-1339). I read this as the models and not the names: D-1378 keeps names of our own on the public site.

## What the history has today

The realms that stand at the end of a history gather into blocs, one to a patron shard, and the blocs draw together until three to five are left. Of worlds 1 to 7, one ends with three, four with four and two with five.

I ran worlds 1 to 10 with the count held at three and nothing else changed. Every history finds three sides, each with three candidate starts. They fall short as homelands in two ways:

| Measure, 30 realms in 10 worlds                         | Result                                       |
| ------------------------------------------------------- | -------------------------------------------- |
| Largest connected piece holds 70% of the realm's people | 24 of 30; the worst holds 43%                |
| Share of the world's people                             | 9% to 49%; two realms hold 10% or less       |
| Pieces of land per realm                                | 4 to 24, most of them small islands or towns |
| Largest share of a realm's people on one continent      | over 90% in 23 of 30; the lowest is 59%      |

World 5 shows both faults: one realm holds 49% of the people, the second lies in two halves, and the third holds 9%.

The histories also know one mythology. Each people is Norse, wherever it lives, while P-072 gives the second realm beings of Irish and Gaelic folklore and the third those of Britain and France.

## Options

- **A. Fold the factions at the end.** The history runs as it does, and the last step makes exactly three sides, each round one homeland. It takes the least work. The peoples of all three stay Norse, and their division has little cause in the past.
- **B. Plant the realms at the start.** The first peoples of three regions belong to three realms from year 0, with their own beings, languages and gods. Wars, faiths and trade then happen within and between them. The three sides have a cause in every century, but the ten worlds need tuning again.
- **C. Homelands drawn by the director after the history.** Zones and level bands cover the map, whatever the history says. The game gets even homelands at once, and the history becomes scenery.

## Recommendation

**Option B**, with C's evenness as a check rather than a rule. A new package, **three realms**, takes the place of WP-3.7 as the next one:

1. Three cradles are chosen from the land before year 0: far apart, on ground that can feed a third of the world's people, with a sea, a range or a waste between them where the land offers one.
2. Peoples, languages and faiths belong to the realm of their cradle. The north keeps what P-054 gave it. The other two get tables of their own, true to their sources.
3. States within one mythology may fight, split and unite as today. At the end each mythology's heartland makes one realm.
4. Lands that belong to no heartland are **neutral factions**: distant islands, mixed borderlands, a people that broke away. They trade with all three and fight for none.
5. The list of realms is data, so that a fourth can be added later without touching the simulation.
6. The shards stay as history and as holy places. They no longer decide who stands with whom.

_Done when:_ on worlds 1 to 10, and on five that nobody tuned on, there are three realms, each with 20% to 40% of the people, 80% of them in one connected piece, and three candidate starts in each homeland; whoever is left over is neutral.

The order after it would be:

| Order | Package                          | Why there                                                                                                                                                                |
| ----- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1     | Three realms (new)               | Homelands, classes' looks, names and beings all read from it                                                                                                             |
| 2     | WP-3.8, traces in the ground     | Ruins, mounds and old roads give levels 1 to 50 something to find, and give a zone something to fight over                                                               |
| 3     | Levels over the homelands (new)  | Bands from 1 to 50 outward from each realm's start, the first piece of the director                                                                                      |
| 4     | WP-3.7, the live record          | A fight of eight leaves nothing in the record. The package is needed once keeps change hands (D-1382) or a player's deeds must last, and its test should follow that use |
| 5     | WP-3.9, the field at world scale | Groups to recruit and enemy groups need adventurers near the player first; a whole simulated year can wait                                                               |

## Risks

- The peoples of the second and third realm need reading and word tables, as P-053 and P-054 did for the north. The languages of the history are invented, so only the kinds of beings and their names come from the sources.
- Whatever changes the history changes every world's towns and names, so `HISTORY_VERSION` rises and saves made before it open in a changed world.
- Three realms of like size are against the grain of the simulation. Neutral lands help, since a scattered piece need not be forced into a realm. If the check still fails on some worlds, a stronger start for the small realm is the first remedy.

## Questions for Niklas

1. **The realms from year 0 (B) or folded at the end (A)?** I recommend B.
2. **The new order, with the live record after traces and levels?** I recommend it.

## Decision

Three realms in conflict, modeled on Albion, Midgard and Hibernia, with neutral factions allowed and more realms possible later: decided by Niklas, 2026-12-28 (D-1339). Options and order: open.
