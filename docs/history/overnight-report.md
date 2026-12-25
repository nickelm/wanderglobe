# Overnight report: the historian

> **Superseded in part, 2026-12-25.** This report describes the historian at commit `f4794150`. Since then the history decides its own towns, vättar live in every history, factions can be allied, and three traces stand in the terrain. The default history has other names and numbers now: see [the second report](towns-and-traces-report.md).

Session of 2026-12-25, seed 1983, branch `claude/quirky-noether-jmjqxs`. Nothing went to `main`, and no code of the engine, the terrain, the water, the renderer or the gameplay slice changed.

All nine stages run end to end. From a snapshot of the world and a seed, the historian simulates 3,000 years in about ten seconds in Node and writes one record: peoples, shards, realms, wars, plagues, faiths, traces and today's factions, each with its causes. A viewer page shows the record on a globe with a timeline. Thirty history seeds on seed 1983 broke no invariant, and none was flagged for a realm that dominates or for a long stretch in which nothing happens.

Four things to know first:

- **It is thin by design.** Every layer exists and none is deep. Factions, tribes and crafts are the thinnest.
- **Most ruins fell to a local misfortune, not to a recorded event.** Of the 1,910 abandoned settlements of seed 1983, 795 cite an event such as a plague or a fallen realm. The other 1,115 cite only a stated fact ("the wells there gave out"), drawn from 24 endings that must fit the ground.
- **The traces are proposals only.** Nothing has been placed in the terrain, and I have not checked any trace against the fine ground.
- **The word filter needs human eyes.** It knows its lists and nothing else. Native speakers should review the offensive words before a release.

## How to look at it

- `git switch claude/quirky-noether-jmjqxs`, `npm run dev`, then open `/history.html`. The first view takes several seconds, because the page simulates the history in a worker.
- Drag the timeline or press play. Click a realm, a town, a ruin, a shard or a war to read its history; every cause is a link to the event behind it.
- The address takes `?seed=history-9` for another history on the same world, `?year=950`, `?layer=factions` and `?select=realm/2`.
- `npx vitest run --config apps/nornir/vitest.tools.config.ts tools/history/soak.preview.ts` runs the 24 default seeds, checks them and writes the table below. `SEEDS=30` runs as many as here.
- For a new world, or after a change to the rivers, `tools/history/snapshot.preview.ts` with `SEED=` writes a new snapshot. The code needs no change. I tried this with world 4.

## The world at several dates

**Year 500.** Twelve realms hold 7% of the land. Settlers spread from the homelands of eight peoples, and most of the world has no ruler.

![The realms in year 500](images/realms-500.webp)

**Year 1000.** The Empire of Belskoth in the northeast holds 128 districts. It reaches 151 in 1050, the most any realm holds in this history, and it breaks up five years later.

![The realms in year 1000](images/realms-1000.webp)

**Year 1500.** Fifty realms hold 71% of the land. The Quiet Rash, a plague that began in 1340, gave this age its name.

![The realms in year 1500](images/realms-1500.webp)

**Year 2200.** Realms fill nearly all the land people live in.

![The realms in year 2200](images/realms-2200.webp)

**Year 3000, the present.** There are 71 realms and 2.1 million people; the largest realm has 54 districts.

![The realms in year 3000](images/realms-3000.webp)

**The peoples in 2200.** Ten peoples of four kinds share the world: människor, dvärgar, alver and trolls.

![The peoples in year 2200](images/peoples-2200.webp)

**The faiths in 1800.** Most faiths are about a shard, and each prays to it, wards it off or refuses to name it. The Mountain Law had broken from the Quiet Oath in 1675.

![The faiths in year 1800](images/faiths-1800.webp)

**Corruption in 2019**, the year in which the Thorn Shard stirred and 26,000 people died or fled.

![Corruption in year 2019](images/corruption-2019.webp)

**The factions of today.** The gray land belongs to tribes that no realm rules.

![The factions in year 3000](images/factions-3000.webp)

**A realm and a ruin selected.** The panel gives the life of the thing, and the timeline marks its events.

![The Empire of Belskoth selected in year 950](images/belskoth-950.webp)

![The ruin of Svarmagilm selected in year 2320](images/svarmagilm-2320.webp)

The page also works at the size of a phone ([picture](images/phone-2200.webp)), tried in Chromium and not on a real phone.

## Statistics

Thirty histories (`history-1` to `history-30`) on the snapshot of seed 1983:

| Measure                                    | Least | 10%   | Median | 90%   | Most  |
| ------------------------------------------ | ----- | ----- | ------ | ----- | ----- |
| Realm lifespan, ended realms (years)       | 1     | 30    | 115    | 515   | 1,665 |
| Realm size at its peak (districts)         | 1     | 3     | 11     | 54    | 322   |
| Realms per history                         | 462   | 476   | 573    | 729   | 751   |
| Realms today                               | 51    | 53    | 62     | 70    | 78    |
| Wars per history                           | 273   | 318   | 437    | 643   | 677   |
| War length (years)                         | 1     | 1     | 4      | 6     | 9     |
| Plagues                                    | 3     | 6     | 13     | 24    | 29    |
| Schisms                                    | 3     | 3     | 8      | 12    | 13    |
| Times a shard stirred                      | 6     | 18    | 32     | 52    | 68    |
| Factions                                   | 3     | 3     | 4      | 5     | 5     |
| Faction size (share of the people)         | 15%   | 15%   | 24%    | 40%   | 57%   |
| Largest realm ever (share of peopled land) | 8%    | 11%   | 14%    | 20%   | 23%   |
| Longest quiet after year 500 (years)       | 35    | 45    | 70     | 105   | 125   |
| Ruins                                      | 1,817 | 1,897 | 1,965  | 1,992 | 2,019 |
| Unclaimed deeds                            | 856   | 869   | 891    | 921   | 936   |

**Flags.** None of the 30 was flagged. A run is flagged if one realm holds over half the peopled land today or did so for 300 years, if nothing of note happens for 150 years after year 500, if there are fewer than 30 wars or five realms, or if the factions number fewer than three or more than five, or have under 10% or over 60% of the people. The nearest to a flag is `history-23`, where one faction has 57%.

**Domination is rare, perhaps too rare.** The largest realm in 30 histories, in `history-9`, reached 23% of the peopled land in 1650. If you want an empire that rules half the world now and then, raise how far a conqueror's realm holds together.

**What the checks cover.** Every run passes `checkRecord`, which tests among other things that:

- causes come before their effects;
- no dead person and no fallen realm acts;
- every ruin says why it was left;
- every name has a gloss;
- children are born to living parents;
- a child ruler has a regent;
- alliances are not sworn against a friend.

**Determinism.** The tests run a seed twice and compare the whole record. On world 4, three histories run twice gave the same bytes, broke nothing and raised no flag. I compared runs on one machine and in one JavaScript engine only; the code avoids the functions that engines round differently, and a test reads the source for them.

## Three short histories

I wrote these from the chronicle of seed 1983. The dates, names, numbers and causes are the record's; the wording and the order are mine.

### The house that outgrew its hall

In 335 the villages round Daelbrekk had grown too many to live without a judge, so Kirvonna of the Sorvari gathered those round Belskoth and founded a clanhold. It had seven districts when Fredene was crowned its first queen in 385. For three centuries it grew mostly without fighting: smaller realms of the same people gave themselves over to it one by one. Braethon took the throne in 687, when the old house died out, and was proclaimed emperor in 705.

The empire's best century followed its worst weather. In 897 the mountain Eirneld broke open, its ash hung in the high air, and for six summers the grain did not ripen. Belskoth held. Shirne ruled it for 62 years, from 966 to 1028, and by 1050 it had 151 districts, more than any realm since.

It ended in two years. Auvonna died in 1054, and Maak seized the empire from Nolda, the heir. The great families had grown many in 720 years, and each wanted a share. In 1055 the empire broke up in Maak's hands.

### The king who had to win his own capital back

Balamu of Bavanama died on a hunt in 2656, and his son Mevamu became king at 11 with a regent beside him. When Mevamu was 25, the neighboring realm of Nubumao marched on him. Both realms called themselves the heirs of a fallen empire. Nubumao took the town of Bavanama itself, and Mevamu's court fled to Lefuname.

He waited 13 years. In 2685 he led his army out and ended one kingdom within two years. The next war went badly: Benamu of Mena Bumao held one town against him three times and beat him in the field in 2696. Mevamu turned on Nubumao instead, retook Bavanama in 2701, and ended that realm in 2704. By then the chronicle called him the Conqueror. A last war against Nulala, fought by his general Alolia, finished in 2708 with the sack of Bemio Peve.

He died in 2710, having ruled 54 years. Zomusio had the guard and Davamu, the heir, did not. Nobody could hold what Mevamu had won, and in 2720 his kingdom fell to pieces.

Two groups of adventurers appear in these wars, and the chronicle has no names for them. Six people brought the children out of Menoluyi Beme by the drains in 2693. Three guided the refugees of Nenia Banao over the hills by night in 2706. The chronicle keeps 865 such deeds; the recent ones are for heroes of today to claim.

### The Black Goat Hill

Settlers of the Sorvari founded Svarmagilm on a hilltop in 615; the name means the Black Goat Hill. When the Empire of Belskoth broke up in 1055, the town became the seat of a small realm. That lasted 31 years. Thervonna of Rilbral took it in 1086 after a siege of three months, plundered it and threw down its walls.

It filled again. Another realm was founded there in 1410. In the 1700s the League of Aubrekk fought twice for the Stone Heart, the shard nearby, and Svarmagilm lay in its way: held in 1710, lost in 1751, held in 1754. The Salt Sickness emptied whole streets a century later. In 2270 it joined the revolt of Regon, an heir put aside four years before, who founded a kingdom with it and 18 more districts.

War did not end it. The well on the hilltop went dry, and by 2320 the last of its 2,000 people had left for single farms. The record proposes a ruin there of 112 m radius with two rings of wall, broken, 680 years old.

## What each stage does

| Stage        | What is there                                                                                                            | What is missing                                                    |
| ------------ | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| 1. Snapshot  | 1,565 districts of about 600 km², versioned and with a digest                                                            | Ore and salt are estimates; the contract has none                  |
| 2. Naming    | Related languages from ten sound palettes, sound change over time, a meaning for every name, a filter                    | Sister languages drift too little to hear as two                   |
| 3. Peoples   | Eight founding peoples of P-055's kinds, seven shards                                                                    | No people is of mixed kind                                         |
| 4. Realms    | Houses, regents, marriages, trade, alliances, vassals, secession, conquerors                                             | Trade never ends by an event of its own                            |
| 5. Events    | Wars with campaigns and sieges, plagues that travel, famine, eruptions, schisms, stirring shards                         | No war at sea                                                      |
| 6. Culture   | Traits that a nearby shard bends, faith, values, stone, motifs, burials, crafts, three to five factions                  | Crafts change nothing but arches; tribes have no past of their own |
| 7. Traces    | 2,843 proposed edits on seed 1983: ruins, mines, cisterns, halls, battlefields, tombs, monuments, roads and scars        | Nothing maps them to the edit stack yet                            |
| 8. Chronicle | Search by who, what, where, when and why, in sentences; 865 deeds on seed 1983 with level ranges, which heroes can claim | No claim is stored in a save                                       |
| 9. Viewer    | Seven map layers, timeline, search, a page for everything                                                                | Not tried on a real phone                                          |

I spent the time left on what two rounds of review found weakest: causes that sounded right and were not. In the first version most campaigns claimed that the last one "had opened the way" even after a defeat, and every remaining old village emptied in the year 2975.

## Decisions made

All are in `docs/decision-log.md`, dated 2026-12-25, and await your review. I took their ids without the lock on `main`, since the brief forbids pushing there; check them at the merge.

| Id     | Decision                                                          |
| ------ | ----------------------------------------------------------------- |
| D-1100 | The historian reads a snapshot, never the engine's world          |
| D-1101 | The coarse cell is a district of about 600 km²                    |
| D-1102 | Ore and salt are estimates                                        |
| D-1103 | History and naming have their own exact mathematics               |
| D-1104 | A history has its own seed                                        |
| D-1105 | Year 0 is the sundering, the present is year 3000                 |
| D-1106 | Causes are remembered blows                                       |
| D-1107 | What the land carries                                             |
| D-1108 | Only the engine's settlements stand today                         |
| D-1109 | Factions: three to five, by patron shard                          |
| D-1110 | Unclaimed deeds carry a level range                               |
| D-1111 | Traces are proposals in the edit stack's words                    |
| D-1112 | A person keeps the name given at birth                            |
| D-1113 | The report lives in `docs/history/`                               |
| D-1114 | Every history has a temper, and now and then a conqueror          |
| D-1115 | Tribes are derived at the present                                 |
| D-1116 | Peoples learn five crafts                                         |
| D-1117 | A faith's stance has effects, and its schisms teach something new |

Three of them need your answer most, because later work rests on them:

1. **D-1105, 3,000 years.** A shorter history would put more of the ruins within reach of the present factions' memory.
2. **D-1108, only today's settlements stand.** I had the simulation serve the engine's towns. The alternative is to let history decide which towns exist, which means changing the engine's graph.
3. **D-1109, factions.** In seed 1983 all three factions are hostile to each other. P-027 asks for at least one hostile pair; do you want some allies as well?

## Problems and open points

**Not verified**

- The full test suite passes (3,094 tests) and the site builds. Another 235 tests were skipped, most of them because this machine has no GPU.
- No trace was placed or drawn, so sizes such as a ruin's radius are guesses.
- The names were read by reviewers in samples, not in full. A real place name or a rude word that is missing from the lists can get through; "Ayako", a real given name, did in one sample.
- The five-letter words that look like famous names are blocked only if listed, since a looser rule would refuse about 15% of all short names.
- Other browsers than Chromium were not tried.

**Faults you may see**

- "X had fallen" is still the most common reason for a ruin (381 of 1,910).
- Small names repeat their roots: Thara Tharth, Thara Bahan and Tharalar are neighbors. That is how related place names behave, but it can confuse a reader.
- Old claims to lost land still start a few wars more than a century after the loss.
- The numbers of peoples and faiths sit near the ceiling that each history draws, so the ceiling shapes them more than events do.
- The same snapshot with another seed gives another history but the same eventual towns, so the present looks alike from history to history.

**Next steps I recommend**

1. Map the traces to the edit stack and place one ruin, one road and one tomb of seed 1983, to learn whether the proposals carry enough data.
2. Let settlement styles read the culture of their region (D-046), so that the player sees the history in the towns.
3. Review the offensive lists, then freeze the naming system before other systems store its names.
