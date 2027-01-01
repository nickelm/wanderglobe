# P-093: One starting area first

Status: in build order
Date: 2027-01-01
Origin: Niklas, 2027-01-01 (below); reorders P-091 and P-092, narrows P-089's WP-3.22c
Phase: 3

> Please progress step by step here. For example, would it make sense to do the starting areas as a test rather than globally? I worry about keeping oversight of this. The starting area should have mob camps, likely only with neutral mobs (until maybe L5) that you can "farm" relatively close. Maybe some small quests running around in the village to familiarize yourself, to talk to a hermit on a hill, etc.

> Obviously we want ideas to be applied globally eventually, but we also want to follow good game design principles. We want monsters as well, and animals to kill. Being able to pick up items and herbs and mine things should be planned. And there should be "epic quests" that take you through the experience in important times, maybe like when getting your first mount.

## Question

How do we fill the land with life so that one person can judge it, and still end with rules that hold in every world?

## What the code has today

The director sets a group of foes in most squares of 620 m, over the whole globe. Near the three starting villages of seed 1983 this gives a carpet:

| Village       | Realm   | Groups within 3.2 km | What they are                                   |
| ------------- | ------- | -------------------- | ----------------------------------------------- |
| Freksolm      | Norse   | 89                   | 57 pairs of wolves, 32 lone robbers             |
| Carthe Narrol | Celtic  | 83                   | 54 pairs of wolves, 26 robbers, 3 stronger ones |
| Solbolcrof    | English | 85                   | 82 robbers, 3 stronger ones                     |

All of them attack on sight, and no place differs from the next. It passes its own test, a foe in sight every two to three minutes, which shows that the test asked too little. Only groups in squares that the hero comes near exist in the walk, and none of this is in the game yet.

## Recommendation

**Build one area to the end, then teach the generator.** We finish Freksolm by rules, walk it, change the rules until it is good, and only then apply them to the other two villages, to other seeds and to the land beyond. Until then the rest of the world stays without foes. Games are usually built this way: one finished level sets the standard for the others. Here it also gives us the measure that the first test lacked.

Freksolm comes first because it lies in temperate forest, where our Norse animals and monsters belong. Solbolcrof lies in rain forest and needs beasts we do not have (WP-3.26).

**Every area gets a sheet.** One page lists who and what is in the area: each camp, its level, its number, how long until it returns, what it drops, and later the herbs, the ore and the errands. The generator writes the sheet and a map from the same data the game reads. Nothing lives in an area that is not on its sheet, so reading one page tells you what is there.

### The sheet of Freksolm, as proposed

Distances are from the middle of the village, whose houses reach some 130 m. A hero runs 9 m/s, so 500 m take about a minute. The places on the picture are chosen by hand from a view of the real land; the generator has to find such places by rule.

![The sheet of Freksolm with WP-3.41: sixteen grounds with their levels, and the rounds of those that roam](P-093-freksolm.webp)

The picture shows the sheet since WP-3.41 (D-1673). The table below is the first plan, of seven grounds.

| Place                 | Level  | Who                                     | How many | Distance | Temper                                   |
| --------------------- | ------ | --------------------------------------- | -------- | -------- | ---------------------------------------- |
| 1 By the road         | 1      | Foxes                                   | 6 to 8   | 350 m    | Neutral                                  |
| 2 Behind the barns    | 2 to 3 | Bjäror, which steal milk                | 3        | 300 m    | Neutral; they run                        |
| 3 The deer's clearing | 2 to 3 | Hinds, one stag of level 3              | 6 to 8   | 650 m    | Neutral; the herd flees, the stag fights |
| 4 The bulls' pasture  | 3      | Wild bulls                              | 5        | 1,200 m  | Neutral, slow and tough                  |
| 5 The wolves' wood    | 4      | Vargar in pairs                         | 6 to 8   | 1,150 m  | Neutral by day, hostile after dark       |
| 6 The sandy bend      | 5      | One bäckahäst, a horse that is no horse | 1        | 550 m    | Neutral until touched                    |
| 7 The robbers' camp   | 5      | Rövare and their leader, round a fire   | 6        | 1,800 m  | Hostile: the first that attack           |

A neutral creature never attacks first. It fights back when struck, alone at levels 1 and 2 and with its neighbor from level 3 on. The color of its name still tells its level (D-1581), and a sign beside the name tells its temper.

**What makes this a game and not a carpet:**

1. **One new thing at a time.** Foxes teach the blow, deer the chase, bulls a long fight, wolves the second foe and the night, robbers the foe who comes for you.
2. **Close, and easy to find.** The forest is dense, so every place lies in a clearing, at the water or by the road, and a path leads to it. Nobody has to run more than two minutes between fights.
3. **Enough to stay.** Seven animals that return after four minutes keep one hero busy without a wait. Groups of robbers take eight.
4. **Empty land between.** Single harmless animals cross it. Quiet makes a camp worth finding.
5. **Danger is announced.** Smoke over the trees tells of the robbers from 300 m.
6. **On the village's own side of the water.** The river at Freksolm is some 90 m wide and has no bridge near. The far bank waits for a hero who comes back stronger.

### Bodies: what we have and what Blender should make

The first area should need no modeling. Our wolf comes from a free pack (CC0) by Quaternius with a hind, a stag, a fox, a bull, a cow, a horse, a donkey and two dogs, in the same style. The bjära and the robbers exist. The bäckahäst is the pack's horse in a wet, dark coat. Cow, donkey and dogs go to the village.

Later areas need real monsters, and nobody gives those away in our style. A session of its own should make them with Blender scripts, as we did for the houses and the trees, since the work is long and touches no other code. I would open it after you have walked Freksolm, with this first list from P-054: bear, boar, bergrese, lindorm, jätteörn. Each comes as one file with the same ten motions as the wolf.

### Planned now, built later

**Gathering.** An herb, a vein of ore or a fallen branch is a place in the land like a camp: a position, a level, a time until it returns. The director can set both by the same code. What grows or lies where follows from biome and rock, which the world knows. The sheet gets a part _To gather_ from the start, and Freksolm is laid out with room for it: herbs on the river's sand (B), a seam of ore under the bare hill (C). Items to pick up need a bag that is saved with the hero, and crafting needs a proposal of its own.

**The epic quests.** The design document has the main quest, the trail of the sundered god. I suggest a chain of chapters for every hero beside the levels, each at a moment that changes how one plays:

| Level    | The moment                               | The chapter                                                        |
| -------- | ---------------------------------------- | ------------------------------------------------------------------ |
| 1 to 5   | Leaving home                             | The robbers carry something that is older than they are            |
| About 10 | The first mount (P-085)                  | One earns the horse from someone who bred it                       |
| About 20 | The first old ruin, the first companions | The history record tells who fell there, and the hero completes it |
| About 35 | The better mount, the realm at war       | The realm asks for the hero by name                                |
| 50       | The shard                                | The trail ends where the world's own history began                 |

Each chapter uses the world's real history, so it differs in every world. This needs its own proposal before anything is built; for now only the robbers' camp keeps a place for the first chapter.

## Packages

Each step ends with a walk by Niklas and a sign-off. Nothing of the next step starts before it.

| Step | Package           | What                                                                                                                                     | _Done when_                                                                                                                                                                                                     |
| ---- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | **WP-3.22c**      | Animals and camps round Freksolm: the sheet, its map, three new animals, neutral foes, the hero's level from the area; no foes elsewhere | A hero of level 1 can hunt for 15 minutes without waiting more than 30 s for a foe and without dying to one they did not strike; below level 5 nothing attacks first by day; frame time grows by less than 1 ms |
| 2    | **WP-3.28, 3.29** | The people of Freksolm: who lives there and their day, then the people to be seen                                                        | As in P-092, for this village                                                                                                                                                                                   |
| 3    | **WP-3.31**       | Three errands: a stray dog, the smith's pelts, the hermit on the hill                                                                    | All three can be done in 20 minutes and lead past the foxes, the clearing and the river; the words name real places                                                                                             |
| 4    | **WP-3.25**       | Guards at the village and at the first road posts                                                                                        | As in P-091, for this area                                                                                                                                                                                      |
| 5    | **WP-3.32**       | The same rules at Carthe Narrol and Solbolcrof, then on ten seeds                                                                        | Thirty starting areas pass the sheet's checks; Niklas walks two of them                                                                                                                                         |
| 6    |                   | The land beyond, area by area: levels 6 to 10 first                                                                                      | Planned after step 5                                                                                                                                                                                            |

Experience (WP-3.23) comes between steps 1 and 3, when there is something to earn it from. Camp bonus and patrols (WP-3.24) wait for step 6.

## Risks

- **One village may mislead us.** Freksolm's land may be kinder than others. Step 5 checks that before we go further.
- **Animals one is sorry to kill.** Deer and foxes at level 1 may feel wrong to some. They can be sick or raiding animals in the errands' words; the rules stay the same.
- **The pack's motions.** I have seen the pack's picture and its list of twelve models. Their download was over its daily quota on 2027-01-01, so only the wolf is known to have all ten motions. Checking the others is the first thing step 1 does. What is missing would be the first job for Blender.

## Questions for Niklas

1. **Is Freksolm the right first village?** I recommend it.
2. **Does "neutral" mean that they never attack first?** I read it so, until level 5.
3. **Shall the rest of the world stay without foes until Freksolm is good?** I recommend it.

## Decision

Approved 2027-01-01 (Niklas: "Yes to all three, start the animals and camps around Freksolm"; "Your initial plans are good"). Freksolm is first (D-1576), neutral means never to attack first (D-1577), and the rest of the world waits. He added that animals should roam between the camps (D-1578), that herbs and ore occur naturally and that hunters could track animals (D-1579), and that he wants the Norse player to see snow soon (D-1599, open). All five animals of the pack turned out to have every motion, so none needs work in Blender.
