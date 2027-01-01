# P-089: Levels 1 to 50 over the homelands

Status: in build order
Date: 2026-12-31
Origin: `docs/design.md`, Sections 7 to 9; P-073's order, item 3; P-002's open curve
Phase: 3, the first piece of the director

## Question

Each realm has a homeland where levels 1 to 50 are played. Which ground in it is for which level, in which village does a hero begin, and how does the player see where to go next?

## What the code has today

- **Homelands.** The history gives each realm its land, a capital and three candidate starts of 80 to 300 people. On seed 1983 the three homelands measure 224,000 to 270,000 km².
- **Zones.** The engine divides the land into named zones about 36 km across (D-044). Only the renderer and the map read them; the game cannot.
- **Roads.** The world graph has them with their lengths, so a distance by road is a query. In an earlier history of seed 1983, two of the nine candidate starts had no road or footpath within 3 km.
- **Foes.** No kind is tied to a level (D-1238): a place gives its foes their level. Foes stand on the proving ground only, and none live in the world.
- **Experience.** There is none, and the curve is open (P-002).

## The scale decides the shape

A hero runs 9 m/s, and will ride 12 m/s (P-085).

| Way                                             | Length | Running |
| ----------------------------------------------- | ------ | ------- |
| Across one zone                                 | 36 km  | 67 min  |
| Freksolm to its capital                         | 87 km  | 2.7 h   |
| From a start to the middle district of its land | 270 km | 8.3 h   |

The design raises the difficulty in steps the size of a zone (D-034). With zones this large, the first zone would hold the whole evening from level 1 to 5 in one corner of itself. And if the levels were stretched evenly over a homeland, a hero would run for ten minutes for each level and pass nothing new on the way.

## Options

- **A. By distance alone.** Every place has the level its road distance from the start gives it. It is simple, but from 150 km on everything is level 50, which is about four fifths of a homeland.
- **B. Along a way, with tame and wild ground beside it.** The director lays a way from the start through a dozen places worth seeing, and its levels rise along it. Elsewhere a place is tame near towns and roads and grows dangerous away from them.
- **C. The land follows the hero.** Foes take the hero's level wherever they are. It needs no map, and it breaks the promise that an early zone becomes trivial (Section 2 of the design).

## Recommendation

**Option B.**

1. **Areas.** The director cuts zones into areas where the steps have to be small: about 3 km across round the start, 10 km by level 20, 20 km from level 40 on. Each has a name from something in it (a village, a wood, a ruin) and a band of three to six levels.
2. **The way.** It follows roads from the start, by way of the capital where that lies within reach, out to the wilds. Each area on it has a settlement to rest in and something to find: a ruin, a graveyard, an aqueduct, a peak.
3. **The curve.** Level 5 at 2.5 km by road from the start, 10 at 8 km, 20 at 25 km, 30 at 55 km, 40 at 95 km and 50 at 150 km. All of it together is 4.6 hours of running, spread over the whole way to 50. The numbers are tuning values.
4. **Beside the way.** Land within 5 km of a town is for levels 10 to 25, and the farther from towns and roads, the higher, up to 50 in the wilds and round the shards. Companions of every level then have a place to live, and going off the road is a choice with a price.
5. **One start per realm.** The director picks it among the history's three by looking at the real ground: gentle slopes, a road or path, water, and land for the first five levels. If none of the three has a road, it asks for a path to the best one.
6. **What the player sees.** The name and level band of an area appear on entering it, and the map shows bands by color for the areas the hero knows.

## Packages

| Package     | What                                                                                                                                               | _Done when_                                                                                                                                                                                                                                                                                                                                                |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **WP-3.20** | **The level map.** The game reads zones, roads and settlements; the director cuts areas, picks the starts and lays the ways, in a worker, headless | On ten seeds every realm has a start on a road or path with slopes under 15% within 500 m; its way passes through every level from 1 to 50 with no jump of more than three between neighbors; no area on it is farther than 15 minutes' run from the next up to level 20, and 45 after that; a map of each seed shows it; the same seed gives the same map |
| **WP-3.21** | **The map in the game.** "Begin here" puts a new hero in the start of their realm; the title on entering an area; bands on the world map           | From a new hero to the first step outside takes no more than choosing a realm; walking the first 10 km of each realm shows a title at every border and never two within 20 s                                                                                                                                                                               |
| **WP-3.22** | **Foes in the land.** Camps and roaming beasts near the player, of the kinds the biome and the history call for, at the level of their area        | On the first 10 km of a way a camp or a beast is in sight every two to three minutes; none stands within 150 m of a village; frame time grows by less than 1 ms                                                                                                                                                                                            |
| **WP-3.23** | **Experience.** The curve from 1 to 50, what a kill is worth by its color, a group's share                                                         | A simulated hero reaches level 5 in one evening (2 to 3 hours) and level 50 in the time that question 2 settles; gray foes give nothing                                                                                                                                                                                                                    |

The first two are the historian's work. The third and fourth touch the fight, the companions and the interface, whose sessions have to agree before they begin. After WP-3.21 the order returns to WP-3.15, facts and finds, unless Niklas wants foes in the land first.

WP-3.20 needs one addition to the frozen contract between engine and game (D-680): the zones, read-only, as a grid of ids and a list of records. D-044 foresaw this for the time when the director begins. No digest changes.

## Risks

- **Names.** Several hundred areas a world need names that do not repeat. The naming service has them, but the check has to run on ten seeds.
- **Roads that are missing.** A homeland of islands breaks a way by road. The way then continues by ship from a port, and until ships exist (phase 8) that part stays closed. The ten seeds will show how common this is.
- **Time to compute.** A shortest path over a graph of 15,000 settlements takes well under a second; the areas should fit in two. Both run once a world and are stored with it.

## Questions for Niklas

1. **A way with tame and wild ground beside it (B), rather than levels by distance alone?** I recommend B.
2. **How long should 1 to 50 take?** I recommend about 40 hours of play, much shorter than the original, since one person plays several heroes.
3. **Foes in the land (WP-3.22) directly after the map, or facts and finds (WP-3.15) first?** I recommend foes first: an area with a level and nothing in it to fight is only a sign.
4. **May the zones join the contract?** I recommend it.

## Decision

Approved by Niklas on 2026-12-31 with all four recommendations: a way with tame and wild ground beside it, about 40 hours from level 1 to 50, foes in the land (WP-3.22) before facts and finds (WP-3.15), and the zones in the contract, read-only (D-1550 to D-1552).
