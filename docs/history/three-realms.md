# Three realms

Package WP-3.10 (P-073, option B), signed off 2026-12-29, history version 10. Every history now begins in three countries, one Norse, one Celtic and one English, and ends with one realm in each. Everybody else is neutral.

![The realms of seed 1983 in the year 3000](images/three-realms-3000.webp)

## What happens now

Before year 0 the historian chooses three cradles: lands far apart, each able to feed about 30% of the world's people, the north's round the coldest temperate seat. Eighteen peoples begin on seed 1983, and those of one cradle speak languages of one family. States then rise, fight, split and unite as before, within a realm's country and across its borders. People settle and conquer less gladly in another realm's cradle, and in the last 450 years states take in the free land of their own peoples sooner.

At the end the states of each cradle make one realm. Realms are hostile to each other. Neutral lands are wary or friendly, and fight for nobody.

![The peoples of seed 1983 in the year 0](images/three-realms-0.webp)

## Result

The test asked for ten worlds and five that nobody had tuned on. I looked at worlds 11 to 15 between changes, so they no longer counted; worlds 16 to 20 took their place and nobody had opened them before.

| Condition (P-073)                       | Worlds 1–15 | Worlds 16–20 | Range over all 60 realms |
| --------------------------------------- | ----------- | ------------ | ------------------------ |
| Three realms, one of each base          | 15 of 15    | 5 of 5       |                          |
| Each with 20% to 40% of the people      | 15 of 15    | 5 of 5       | 21.7% to 38.3%           |
| 80% of them in one connected piece      | 15 of 15    | 5 of 5       | 86.4% to 100%            |
| Three candidate starts in each homeland | 15 of 15    | 5 of 5       |                          |
| One to three neutral sides              | 15 of 15    | 5 of 5       | 15 worlds have one       |

**A strait under 60 km counts as a connection.** This is my reading of "connected", and the result depends on it. By land alone 51 of 60 realms hold 80% of their people in one piece, and only 12 of 20 worlds have three such realms; the worst realm holds 50%.

**I added a condition of my own**: at least 80% of a realm's people should be of its own peoples, so that the Celtic realm is Celtic. 19 of 20 worlds meet it, and 49 of 60 realms exceed 90%. World 8 does not: its Celtic realm is 78% Celtic, because Norse people settled in its mountains.

World 19 first failed on a fault in the record, terms between a lord and the folk beneath that ended before they began. The fault is fixed and the world passes. One rule came later still: on a land too small to feed 400 people somebody now lives all the same, where the history used to crash. I judged worlds 16 to 20 again on the final code, and their figures are the same as before.

## Who lives where

> **Superseded 2026-12-29** by WP-3.11: the races are new, and they spread through the realms. See [races.md](races.md).

| Way of life           | Norse     | Celtic       | English  |
| --------------------- | --------- | ------------ | -------- |
| Farms                 | människor | daoine       | landfolk |
| Halls in the mountain | dvärgar   | leipreacháin | knockers |
| Woods                 | alver     | none         | fays     |
| Banks and mounds      | vättar    | aos sí       | hobs     |
| High and stony land   | trolls    | fathaigh     | giants   |

The names are the same in every world. Neutral lands hold humans. The simulation knows only the five ways of life, so a fourth realm is a row in `src/history/record/kinds.ts`, a palette and a table of beings.

Leipreacháin as a mountain people stretch the tales, which know them as small craftspeople who guard gold. Without them the Celtic mountains stood empty and dvärgar moved in.

Each realm has its own beings too (`src/history/sim/beings.ts`): lindorm and rimtursar in the north; péist, each-uisce, púca and sluagh in the west; wyvern, black dog, redcap and boggart in the south. Neutral lands have wolves, bears and robbers beside the beings of far lands. What holds a fallen hall is told in the words of those who cut it, so the draugar of a dvärgar hall are revenants in a knockers' one. I wrote these tables from what I know of the folklore and have not checked them against its sources.

![The English realm of seed 1983](images/english-realm.webp)

## Where a character could begin

The review places have one starting village of each realm on seed 1983: Snatael in the north, Puradach in the west and Othlay in the south. The houses do not yet differ by realm: joining names and building styles (D-1266) is still to do.

![Snatael, Norse](images/start-snatael.webp)

![Othlay, English](images/start-othlay.webp)

![The road to Puradach, Celtic](images/start-puradach.webp)

## Names

The English languages are new: Suthavven is the Windy Harbor and Fultet means Star (`names-samples.md`). Two gaps in the filter came up on the way:

- It did not know the **peoples of Earth**. World 7 had a neutral side called Tsez, after a people of the Caucasus. The filter now refuses 5,482 names of peoples and languages from Wikidata.
- It let **English words with an ending** through, and the Norse realm of seed 1983 was called Tester.

A million names from forty seeds pass a second matcher that shares the filter's word lists but none of its code. The stand-in history it reads had no English palette until now, so an earlier pass had said nothing about English. The matcher has the same lists and therefore the same gaps: a word that is on no list can still turn up.

## What this changes elsewhere

- Every world has new towns and names, and a save made before opens in a changed world.
- The sworn pacts between factions (D-1128) are gone. Two realms allied against the third would be a different game.
- A shard is history and a holy place, and no longer decides who stands with whom.
- The history viewer's tab _Factions_ is now _Today_, and it marks who is neutral.
- The benchmark paths _walk_, _ground_, _ramble_ and _tunnel_ have new routes on seed 1983. The three review places of WP-3.6 showed towns that no longer exist, and a starting village in each realm takes their place.

## Not verified

- Frame time on a real GPU, and building a history on a phone, as after WP-3.6.
- The two new realms' beings and kinds against printed sources, by someone who reads Irish.

## Left over

- On seed 1983 two of the nine homeland starts, Stremfarv and Taruv in the north, have no road or footpath within 3 km. The engine lays roads after the history has chosen the starts. The package on levels 1 to 50 should either lay a path to each start or prefer villages that have one.
