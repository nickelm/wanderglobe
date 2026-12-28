# The population prototype

Package WP-3.3 (P-027.1), 2026-12-27. One region of a real world is populated with adventurers who live, level, travel and die without a screen. The code is in `apps/nornir/src/game/population/`.

## How it works

The region is a disc of 175 km radius with at least two factions, and about 2% of its people are adventurers. The game stores only counts: how many adventurers of each faction, class and band of five levels are in each district. A search picks people out of the counts and gives each a name, a home, a past and a place for the hour, kept afterward in a record of 32 bytes.

Each day the counts change by chance: some adventurers fall, some stop, some rise, some move on, and new ones set out. People whom the player has met change one by one under the same law, so a hero met on day 26 is found on day 65 where their own road took them.

Factions, districts, names, faiths and past deeds are those of the world's history (D-1166). Two sides stand in each region: hostile in most, wary or allied in some.

## Results

P-027 names seven checks. The builder worked on worlds 1983, 1 and 2, then ran 3, 5, 7, 8 and 10 once. All seven held on that first run.

| Check       | What it asks                                                | Outcome on the five unseen worlds                                        |
| ----------- | ----------------------------------------------------------- | ------------------------------------------------------------------------ |
| Determinism | The same commands give the same people, also after a reload | 1,000 repeats per world, no difference                                   |
| Accounting  | Nobody is made or lost by looking                           | 100,000 commands per world, every count right                            |
| Balance     | Numbers stay near their target for a year                   | at most 7.1% off, where P-027 allows 10%                                 |
| Consistency | No level falls, no dead return, no journey is too fast      | 12,500 to 21,300 people per world, no fault                              |
| Agreement   | People met die and rise as often as those only counted      | at most 1.6 standard errors apart, where 3.5 is allowed                  |
| Gates       | Searches stay within level, reach and faction               | 10,000 searches per world, no breach                                     |
| Budgets     | P-027's limits on time and memory                           | a search takes about 1 ms (30 allowed), a day's tick 5.5 ms (20 allowed) |

Nineteen faults were planted on purpose, at least two for each check, and all are now caught. Four slipped through at first. Two of the checks were sharpened for it, among them the one on saves, which had compared one reload with another and never with the original game.

The agreement check found the most serious fault: people whom the player had met rose up to twice as fast as the rest. The law was changed, not the tolerance.

After the repairs below, the first six checks were run again on three more unseen worlds (777, 2027, 12345), and all held. On world 12345 the heroes whom the player follows died 1,082 times where 985 were expected, 3.0 standard errors and inside the limit. Three repeats on that world with other random draws gave −1.5, 0.6 and −0.4, and twelve worlds together 11,750 deaths against 11,590, so chance explains it.

The budgets also hold on the largest region tried, world 12345 with 196 districts: a search takes 1.2 ms at the median and 18.8 ms at worst, a tick 6.9 ms and 15.7 ms.

## A second test, written separately

I wrote another test that uses only the public commands and keeps its own books, and ran it on five worlds that the builder never saw (777, 2027, 5150, 8080, 12345), from both sides. It found two faults, both repaired and both covered by a new unit test:

- A hero whom the player left after some hours jumped up to 2 km, to where they had been when the player took them up.
- When the hour turned, everyone on screen was reported as resting until the next search.

After the repairs it finds none. It also compared twin populations over 300 days, one looked at in full every day and one never. Deaths differ by under 1% and the shares of the level bands by at most 0.3 points, so looking changes nothing.

## A life

From world 7, as the prototype tells it:

> Morzasa of Rochirauke, lönnmördare of the Green Watch, homeloving, sociable and loyal. Born in 2977 in Rochirauke, of the Radezhi (dvärgar), where they follow the Thorn Oath.
>
> - He set out from Svalke Rauke on day 5, aged 24.
> - On day 26 he was seen at level 12, at the inn of Slarirauke.
> - On day 43, with others, he caught a bjära in the country round Ladirat.
> - On day 53 he was seen at level 21, hunting in the country round Ladirat.
> - On day 65, with others, he broke a band of troll in the country round Resimesis.
> - On day 73 he fell at level 30, near Resimesis.

The lives are consistent, but alike. Nearly all end with "fell" and none says what killed them; causes come with the live record (WP-3.7).

## What needs a decision

**The pace is too fast for the world it stands in** (D-1168). P-027 sets the death rate so that half the adventurers survive 250 active hours, about a month. The prototype does this correctly. Over a year, though, 13% to 15% of a side's whole people fall as adventurers, and slightly more set out. That is several times as many as come of age in a year in a pre-industrial people.

**Six smaller choices** are built as described in D-1169, each with a recommendation to keep it.

## Limits

- There is no screen; nobody has played with it.
- The level bands of the districts follow road distance until the director sets them in phase 4.
- World events and the 120 seconds in which a player may save a dying hero (P-027, section 6) are not built.
- Few deeds of the history are claimed: 4 or 5 of the 18 to 35 a region offers. The history should record more small, recent deeds.
- Between 3% and 7% of the living in a region share their full name with someone. Two in one search are rare (at most 0.3%).
