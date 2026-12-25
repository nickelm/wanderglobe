# The history decides its towns, and leaves its first marks in the ground

Second report on the historian, 2026-12-25, seed 1983, branch `claude/quirky-noether-jmjqxs`. It follows [the overnight report](overnight-report.md) and Niklas's answers to it. Nothing went to `main`. No code of the engine changed, and one engine change is proposed (P-059).

- **Vättar are a people.** Every history now has all five kinds. In seed 1983 the Kirvari are vättar and lead one of the three factions.
- **Factions can be allied.** In seed 1983 the Holy Shield and the Dusty Spear are sworn to each other against the Quiet Watch.
- **The history decides the towns.** It reads terrain, climate, rivers and harbors from the engine, and none of the engine's settlements or roads.
- **One ruin, one road and one mound stand in the terrain**, in pictures only. The proposals carried enough data to build them, after the additions listed below.

**The default history is a new one.** Names and numbers in the overnight report describe the version before these changes (commit `f4794150`).

## Towns

![The same land in the year 3000 of two histories](images/two-presents.webp)

These two maps show the same coast in the year 3000 of the default history and of `history-2`. The land is identical and the towns, realms and names are not. Before this change, every history of a world ended in the engine's towns.

The snapshot offers 4,717 places on seed 1983 where a settlement could stand. A village holds about 420 farmers, who must live within a walk of their fields. A town needs bread from elsewhere, so it grows where a court or a trading port draws it in, and it shrinks over some generations once the court has left.

| Seed 1983, year 3000 | The history | D-067's target | The engine today |
| -------------------- | ----------- | -------------- | ---------------- |
| Cities               | 4           | 4–8            | 6                |
| Towns                | 71          | 40–80          | 65               |
| Villages             | 3,028       | 1,500–3,000    | 2,863            |

Nothing forces these numbers. Over 30 histories the number of cities runs from 0 to 9, with a median of 5.

**The player still walks among the engine's towns.** `settlementPlan(record, snapshot)` returns the history's towns and roads in a form the engine could build. I tried it on a private copy of the graph builder: all 3,103 settlements came through in their place, and the stages after it needed no change. [P-059](../../packages/wanderglobe/docs/proposals/P-059-towns-from-history.md) proposes the real change.

## Peoples and factions

![The factions of the present, with the Dusty Spear selected](images/pact-3000.webp)

Two factions swear a pact when they share an enemy or like each other well enough. Each faction has at most one ally, and the pair that likes each other least is always hostile. In 30 histories, 18 have at least one pact.

In seed 1983 the pact leaves the Quiet Watch, with 36% of the people, alone against 64%. That is a harder side to play. If you would rather have even sides, a pact could be refused when it would hold more than, say, 60% of the people.

## Three marks in the ground

The writer (`apps/nornir/src/history/writer/`) turns a proposed trace into operators that the engine's edit stack already has.

### The ruin: Tullun, "place of ships"

![The ruins of Tullun by the sea, under a low sun](images/tullun-low.webp)

The Yindei founded Tuldun on a good harbor in 1210. A road from Yoyingi reached it in 1445, and in 1640 an heir who had been put aside made it the seat of a realm of its own. By 2050 it had 7,852 people. In 2175 its shipwrights, taught by a trading partner, built a ship that could sail for weeks out of sight of land.

Then the harvests failed, the realm fell, and by 2350 whole streets stood empty. Its name wore down to Tullun as the language changed. Hugul of Karhar took it in 2739, and the Salt Wasting emptied more of its houses. In 2827 it held out for a winter against Hargurgul of Tarbarkong, who plundered it and threw down its walls. About 950 people fled or died, and nobody came back.

The writer made two rings of bank with gates, 442 m across the outer one, house platforms between them, a hall in the middle and 519 pieces of standing wall. One gate looks toward the road of 1445.

![The ruins of Tullun from just outside its southern bank](images/tullun-near.webp)

### The road: the Old Yoyingi Road

![The Old Yoyingi Road on its way to Tullun](images/yoyingi-road.webp)

The engine's own aligner found the way for the road's 79 km in about a minute and a half. The kingdom that built it broke up in 1640, and nobody mended it after that. The writer drew what 1,360 years have left: a low bank for 45 km in broken stretches, with gaps between them and a milestone here and there.

### The mound: Anthar the Victorious

![The mound of Anthar the Victorious](images/anthar.webp)

Anthar became king of Clinasse in 1395, at 34, and lost his first battle six years later. He won the next two, took Kelanunne after a siege of three months, and was proclaimed emperor in 1430 over 67 districts. His daughter laid him in a mound within sight of the hall in 1440. It was 18 m high; 13 m remain.

### What the proposals lacked

| Missing                                                              | What I did                                                                       |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| A trace knows its place only to within a district's cell of 6 km     | The writer searches for level, dry and open ground within 3 km                   |
| A mound had no state and no kerb of stones                           | Added to the proposal                                                            |
| A road did not name its two towns, and its line ended at the center  | It names them, and it starts at the ruin's gate                                  |
| The engine's aligner digs deep cuts, which suit no old track         | An old road follows the hill, with 2 m of cut and 1.2 m of fill at most          |
| The writer asked the ground for height and water, and not for forest | It prefers open land now; before, the mound of Anthar stood hidden in a wood     |
| Nothing says how an old road crossed a river                         | The crossing stays open; a ford or a broken bridge needs a rule in the historian |

The mound's steep flank shows bare rock, because the engine colors ground by its slope and cannot know that this is piled earth. An operator that says what it is made of would fix it, and it would help the banks as well.

House footings are finer than the terrain mesh, whose vertices stand about 6 m apart, so standing walls must be models. In the pictures they are plain blocks, drawn by an uncommitted copy of the render tool. A ruin kit in the engine's model format would replace them.

## Checks

- **30 histories on seed 1983**: no broken invariant and 30 different histories. One is flagged: in `history-21` nothing of note happens from 500 to 650.
- **World 4**: three histories, each run twice with identical results, and no broken invariant.
- **Tests**: all of Nornir's 1,344 tests, the type check, lint and the production build pass here, and CI's full run is green. I did not run the engine's GPU tests again, since no engine code changed.
- **Review.** An independent reading of the code found faults that the checks had missed. Most ruins did not recognize the road that led to them, some roads of the present had gaps, and a river could run through a large ruin. These are fixed, and tests or invariants now cover the roads and the gates.
- **An old fault came to light.** In one history a prince was born into a house that the chronicle had already declared extinct. That is fixed too.

| Measure, 30 histories                      | Least | 10%   | Median | 90%   | Most  |
| ------------------------------------------ | ----- | ----- | ------ | ----- | ----- |
| Realm lifespan, ended realms (years)       | 1     | 30    | 110    | 545   | 1,615 |
| Realms per history                         | 407   | 434   | 540    | 671   | 715   |
| Wars per history                           | 241   | 305   | 390    | 598   | 660   |
| Largest realm ever (share of peopled land) | 10%   | 11%   | 14%    | 18%   | 20%   |
| Faction size (share of the people)         | 15%   | 16%   | 26%    | 37%   | 54%   |
| Hostile pairs of factions                  | 1     | 1     | 2      | 4     | 5     |
| Allied pairs of factions                   | 0     | 0     | 1      | 2     | 2     |
| Settlements today                          | 2,869 | 2,954 | 3,128  | 3,255 | 3,331 |
| Cities today                               | 0     | 2     | 5      | 9     | 9     |
| Ruins                                      | 949   | 997   | 1,148  | 1,305 | 1,381 |

## Open points

- **Ruins without an event.** In seed 1983, 579 of 1,126 abandoned settlements cite only a local misfortune ("the wells there gave out"). The other 547 cite an event.
- **The other traces.** The writer refuses mines, battlefields, monuments, scars and cellars with a sentence that says so.
- **Harbor ruins.** Tullun's ruin stands about 250 m from the beach, and the writer moved it 2.1 km from the point it was given to find that place. The snapshot should give a harbor's exact shore.
- **Decisions.** D-1126 to D-1128 record your answers. D-1129 (the writer) awaits your review, and D-1130 (how the engine takes a history) is open.

The three marks are not in the app, so there is no review place to visit yet; the pictures come from the headless renderer.

## What I need from you

1. **P-059.** May the engine take its towns from the history? It is a package on the world track, and it changes the frozen contract, which D-680 reserves for your approval by name.
2. **Uneven alliances.** Is 64% against 36% acceptable, or should a pact be refused above some share?
