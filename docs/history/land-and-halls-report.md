# The land, the history and the halls

Third report on the historian, 2026-12-26, seed 1983, branch `claude/quirky-noether-jmjqxs`. It follows [the second report](towns-and-traces-report.md) and Niklas's answer to it: the land sets the terms for the history, and the history changes the land.

The numbers, maps and stories here are of history version 6. WP-3.2 changed the histories on the same day ([the ten worlds](ten-worlds.md)), so that Urmunk and the rest have other fates in version 7.

## What is new

- **The history settles the world.** With `?history=1` the game builds the land, tells its history on it, and gives the engine the towns, roads and names that remain. Without the switch every world is as before.
- **Rulers change the land.** They dig canals, dam rivers, raise walls and mounds, lay causeways and drain marshes. Each work has a reason, a price in labor and lives, and consequences that later events name.
- **Dvärgar and vättar live under the ground**, with terms, lords, sieges and roads of their own there.
- **Halls fall.** The record keeps each floor, each gate, what was left behind and what moved in, so that a dungeon can be laid out from it later.

Only the first of these reaches the world a player walks in. Works and halls exist in the record and its viewer.

## The same land, twice

![The range with the engine's own towns and names](images/range-engine.webp)

![The same range as its history left it](images/range-history.webp)

The terrain is identical in both. In the first the engine places towns by how habitable the ground is, and joins neighbors by roads. In the second every town, trunk road and name of a town or peak comes from the history or is made in its peoples' languages. The dvärgar have settled the range itself: the names high up between the peaks are the villages outside their gates. The mountains bear their words too, so that Mount Gren has become Mount Krashpral. To the left, in the lowland, another people names its villages Shurhur and Zilmapilmu.

## One hall: Urmunk

In the year 230 the dvärgar of Suknerv ran out of room and began a new hall. They called it Hurmung; twenty-eight centuries of use have worn that to Urmunk. An army sat before its gate in 1062 and went home in the second year, when the harvest called. In 1606 an empire took the fields over the roofs, and the people inside went on obeying their old king for two years more, until miners in the empire's pay brought down the arch.

The hall grew rich again. It cut a third treasury in 1830, "on the fifth level, behind three doors", and in 1845 a drake came down for the gold. About 190 people died and more than 900 fled. The drake stayed for 305 years. After it burned a granary in 1975, a ruler had the gate walled up; in 2150 another had the wall broken and went in by night, "with wet hides and long spears, and the drake there did not wake in time". Sixty years later dvärgar cleared the gate and moved back in. A deep road has joined Urmunk to Maakvig since 2385, and 1,450 people live there today.

![Urmunk in the history viewer](images/urmunk.webp)

Every step of this has a cause in the record. No rule says that a hall must have a drake.

## A canal and a dwelling

**The Canal of Biethienel** is from another history of the same world, since seed 1983's own history digs none. The Empire of Bralfeval came to hold both shores of a neck of land in 2730. In 2795 its ruler called up 3,200 people, and three years later the first ships went through 16 km of cut; about 80 had died. The empire has traded dates for a neighbor's fish since 2820, because the canal shortened the way.

**Cada** is a vätte dwelling, begun under a low hill in 435. It has been the seat of two empires. Today it has two levels, 7 m deep, and vättar of its people live beneath the fields of others: in 2970 those under Kappi Tulmuwa agreed to bring "roots, honey and mushrooms to market in the hungry months", in return for a promise that nobody digs where smoke comes out of the ground.

## In numbers

Over 30 histories of seed 1983:

|                                         | Least | Median | Most |
| --------------------------------------- | ----- | ------ | ---- |
| Halls standing today                    | 52    | 109    | 180  |
| Halls fallen, of three levels or more   | 4     | 15     | 38   |
| Fallen halls held by something today    | 0     | 4      | 18   |
| Sieges of halls                         | 7     | 32     | 98   |
| Agreements with people under the ground | 61    | 168    | 228  |
| Vättar who live beneath other peoples   | 8%    | 19%    | 50%  |
| People today, millions                  | 1.72  | 2.20   | 2.46 |

All five peoples are alive in every one, and människor are half of everyone at the median.

## What the checks missed

An independent reviewer read 41 histories on eleven worlds. My own check had passed all of them, and the reviewer found 25 faults. A sacked hall counted its dead twice. In 214 of 518 sentences a gate was "broken" that the record had open, and one district could stand under two agreements at once. All 25 are fixed. Each fault in the record that a rule can catch now has a check of its own, which failed on the old histories; 40 new ones pass.

The lesson for later packages is that "no broken invariant" says only that the questions we thought to ask have good answers.

## Ten worlds

Nearly all my earlier tests ran on seed 1983. I now tell a history on ten other worlds as well. All ten pass every check, no faction falls below 15% of the people, and all five peoples live in each. Människor are the largest people in nine of them. In world 6 the vättar are, with 28% against 26%, so "humans are the most common" is a tendency and no rule.

One criterion of phase 3 still fails. A faction's culture should have drifted toward its patron shard, and in 39 of 45 factions it had when I last measured it. [The gap check](phase-3-gap-check.md) has the details.

## Known limits

- One of the 30 histories has 190 years in which nothing of note happens.
- Wars over a vein of ore are rare: at most one in a history when last counted.
- Some halls still swing between decline and recovery.
- A district's page gives the average rain of its cells, and one wet mountainside can lift that far above what its commonest landscape gets. Urmunk's district is called a fog desert with 5,353 mm a year.
- Sites for canals and dams come from coarse cells. Two of seed 1983's seven necks of land are open water on the finished ground.
- Nobody has walked through a world settled by its history. The app builds one without an error, and the road aligner finds a route for every one of the 60 roads I sampled.

## Decisions that wait for Niklas

- **D-1160**, the order of phase 3's nine packages, with the merge into `main` first.
- **D-1142**, the bounds within which works may change the ground.
- **D-1144** and **D-1146**, one mesher for caves and halls, and commissions from the director. Both can wait for phase 4.
- **D-1157**, the rock function in the contract.
