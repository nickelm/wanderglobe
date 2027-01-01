# P-097: A hero of your own, and saves that last

Status: in build order (WP-3.37 signed off, WP-3.38's director half and WP-3.39 signed off)
Date: 2027-01-01
Origin: Niklas, 2027-01-01 (below); continues P-093 (one starting area first) and P-089 (experience)
Phase: 3

> What if we build enough to bootstrap us so that I can create a char at L1 and level it up, experiencing and giving feedback as we go? All we need is a robust save system that can be upgraded (and not deleted/out of date) as we progress?

> Let us plan the bootstrap game design. I am looking forward to seeing a proposal I can go through.

> I will likely try a Warrior first. Dependable and strong, but possibly slow. We should map out the warrior lines first.

## Question

What is the least we must build before Niklas can begin a hero at level 1 in Freksolm, play an evening, and take the same hero up again after every update?

## What the code has today

Much of it is there. A save is versioned, an older one is brought up when it is read, and a newer one is refused with its reason instead of being lost (D-712). The game asks the browser to keep its data, and a new version of the site leaves the saves alone. Five gaps remain:

1. **A save does not know who you are as a fighter.** It holds the place, the clock, the weather and the looks. Class, level, training and bars live beside it, one set for the whole browser.
2. **Nothing is earned.** A kill gives no experience and leaves nothing to pick up. The level is a number set at the start.
3. **The world moves under a save.** Each change to the generator or the history makes the world anew, and a save knows its place as three numbers. After a change those may lie under a hill or in a river.
4. **A save lives in one browser.** Clearing the site's data, or another computer, and the hero is gone.
5. **Death means nothing.** One gets up where one fell, without a bind stone or a cost.

## Part 1: the game we start with

### Chapters, each built just ahead of your hero

We cut the way from 1 to 50 into chapters. Your hero plays the one that is finished while we build the next, so the game stays a step ahead of the one who plays it. Your notes from one chapter shape the following one. Each chapter brings **one new way to fight, one new kind of place, one new danger and one choice**; whatever does not serve one of these waits.

| Chapter | Levels   | Where                                      | New                                                                     | It ends with                                   |
| ------- | -------- | ------------------------------------------ | ----------------------------------------------------------------------- | ---------------------------------------------- |
| **1**   | 1 to 5   | Within 2 km of Freksolm                    | The blow, the chase, two foes at once, the night, foes who come for you | The robbers' leader, and the choice of a class |
| **2**   | 5 to 10  | The road to the next villages              | The class's own line, guards, the first ruin, the first snow            | The first mount (P-085)                        |
| **3**   | 10 to 20 | Toward the capital, and the wild beside it | Riding, companions, a town                                              | A ruin whose story the hero completes (P-082)  |
| 4 on    | 20 to 50 | Planned when chapter 2 is in play          |                                                                         |                                                |

A chapter has a last level. Whoever reaches it before the next is ready stops there and keeps everything.

### Companions, from about level 10

Chapter 3 begins with a group (Niklas, 2027-01-01; D-1616). Until then the hero is alone, and chapters 1 and 2 are balanced for one. Around level 10 the first foes appear that one hero cannot beat, and adventurers of the realm who would come along. You find them, follow them on the map, and ask them to join. The rules are decided: a group of five with you in it (D-1350), nobody above your own level (D-1351), a way to you that takes time (D-1352), orders and plans (D-1353, D-1354).

Open is whether you may also become one of them. The record does not stand in the way of either answer: each hero is a record of its own, and the browser keeps several. I would play the group without it first and decide at the end of chapter 3, when we know whether orders are enough.

### Chapter 1, minute by minute

About two hours. You begin as a viking, a mystic, a seer or a rogue, the four base classes we already have (D-1149).

| Minute     | Level | What you do                                                                               | What you learn                                       |
| ---------- | ----- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| 0 to 5     | 1     | Make a hero, wake by the well of Freksolm at half past three in the afternoon             | Where home is                                        |
| 5 to 15    | 1     | Foxes along the road, 350 m out                                                           | To strike, to rest                                   |
| 15 to 35   | 2     | Bjäror behind the barns, then the hinds in their clearing                                 | To chase; the first new style or spell               |
| 35 to 65   | 3     | The stag, the aurochs in the pasture                                                      | To last through a long fight; the first find to wear |
| 65 to 100  | 4     | The vargar, in pairs, while the sun goes down. They let you be by day and hunt after dark | Two at once, and to watch the sky                    |
| 100 to 120 | 5     | The bäckahäst at the sandy bend, or smoke over the trees and the robbers' camp            | That some foes come to you                           |
| The end    | 5     | The leader falls. You choose a class                                                      | Who you will be                                      |

The hour is part of the design. Seed 1983 opens on 13 February at Freksolm, where the sun sets about ten to five, so dusk falls just as you reach the wolves. Nobody has to explain the night. (Corrected 2027-01-01: the first draft had mid-August, which holds for the south, where this world's main continent lies.)

### What a level takes

Counted in kills of a foe of your own level. Each figure is a first guess, to be changed by your evening.

| From to | Minutes | Kills' worth |
| ------- | ------- | ------------ |
| 1 to 2  | 10      | 10           |
| 2 to 3  | 20      | 20           |
| 3 to 4  | 30      | 30           |
| 4 to 5  | 35      | 35           |

A simulated hunter who never looks around makes 39 kills in 15 minutes here. Ninety-five would take such a hunter 37 minutes, which leaves two thirds of the time for walking, resting, getting lost and looking at the view.

- **Color decides the worth.** Gray nothing, green 40%, blue 70%, yellow 100%, orange 130%, red 170%. A hard foe pays, and ten easy ones pay less.
- **Not only killing.** The first visit to each of the area's places counts as two kills, and the leader as ten. Explorers should level too. Errands (WP-3.31) add to this when they come, and then a level takes fewer kills.

### What a level gives

Health triples between levels 1 and 5 for everybody, so each level can be felt. The Warrior's styles follow in the next part. The other three base classes wait until their first levels are worth playing:

- **Rogue.** The first styles of sword or axe, as the viking has them.
- **Mystic.** One strike that grows, and no second spell before level 5. That is an hour and a half with one key. I would move a root or a small burst down to level 3.
- **Seer.** A heal and three strengthening spells by level 4, and no spell to attack with. Its fights have to be measured before anybody spends an evening on them.

### What you carry home

Animals leave hides, robbers coins. Three foes surely leave something to wear or wield: the stag, the bäckahäst and the leader. The generator for gear and the bag exist; the window where you take things up does not. Hides have no buyer until the villagers arrive, when the smith asks for them (WP-3.31). Your hero will have a bagful by then, which is a good reason to walk back into the village.

### When you fall

You wake by the well, a minute or two from where you fell. It costs nothing below level 6. What the later levels lose, and the grave and prayer that win it back, come with chapter 2.

### How you tell me

- **A key for a note.** It takes down your sentence with the place, the level, the hour, the last fight and a picture.
- **A page after each evening**, written by the game: minutes per level, kills by kind, falls, the longest wait, where the time went. Your notes say how it felt and the page what happened, and where the two disagree we learn the most.
- **Three questions when you stop**, each a line or skipped: When were you bored? What did you want to do and could not? What surprised you?

All of it goes into one file that you send me. Nothing leaves your machine by itself.

### What chapter 1 leaves out

Merchants, crafting, gathering, companions, quests with a story, other villages, and the two other realms. The villagers and the three errands follow directly after (P-092, WP-3.31) and join chapter 1 while you play it.

## Part 2: the Warrior, line by line

Niklas plays a Warrior first. Until level 5 that is a viking, who becomes a Warrior or a Berserker.

### How the Warrior fights today

Measured in the game's own rules: 24 fights each, a foe of the hero's level, no healing, plain gear, styles used as they open. The scripted hero stands where it is and never steps behind a foe. Each cell has the seconds and the health left.

| Foe (level)     | Sword and shield | Hammer and shield | A maul in both hands | Berserker, two axes |
| --------------- | ---------------- | ----------------- | -------------------- | ------------------- |
| Fox (1)         | 2 s, 96%         | 2 s, 98%          | 1 s, 98%             | 2 s, 97%            |
| Stag (3)        | 9 s, 70%         | 8 s, 74%          | 7 s, 74%             | 9 s, 67%            |
| Aurochs (3)     | 12 s, 61%        | 11 s, 63%         | 9 s, 68%             | 12 s, 55%           |
| Bäckahäst (5)   | 18 s, 51%        | 10 s, 65%         | 8 s, 68%             | 19 s, 31%           |
| One robber (5)  | 12 s, 70%        | 9 s, 75%          | 8 s, 77%             | 10 s, 68%           |
| Two robbers (5) | won 17 of 24     | won 22 of 24      | won 21 of 24         | won 3 of 24         |

**Dependable** is right: two robbers at once kill a Berserker and rarely a Warrior. **Slow** holds for the sword behind a shield. The answer is in the class already: one training serves the small and the large weapon of a line, so a Warrior carries both, and takes the large one against a single foe and the shield against two. That change of stance is what I would build the class around.

### The lines

| Line       | Its character                                             | Styles usable alone | Who it suits                                            |
| ---------- | --------------------------------------------------------- | ------------------- | ------------------------------------------------------- |
| **Hammer** | From the front; stuns, slows the foe's swing              | 14 of 16            | One who walks alone. **My advice for your first hero**  |
| **Sword**  | After a parry; wounds that bleed                          | 11 of 16            | One who waits for the opening                           |
| **Spear**  | Holds foes off; snares from every side; always both hands | 11 of 16            | From level 5; never with a shield                       |
| **Axe**    | From behind and the side; the heaviest chains             | 6 of 16             | One with a companion who keeps the foe's eyes           |
| **Shield** | A stun of 2 s at rank 3, of 9 s at rank 42                | 7 of 10             | Blocks; the stun opens the way to a foe's side and back |
| **Parry**  | No styles; turns blows aside, and opens the sword's best  |                     | What is left of the points                              |

A foe turns to face who strikes it, so a hero alone stands behind it only while it is stunned or runs. This is why the axe is poor alone, and why the shield's stun matters to sword and axe.

### Levels 1 to 10

| Level | New to everyone                                  | Hammer                              | Sword                         | Axe                            |
| ----- | ------------------------------------------------ | ----------------------------------- | ----------------------------- | ------------------------------ |
| 1     | _Push_ with the shield                           | _Knock_                             | _Cut_                         | _Chop_                         |
| 2     |                                                  | _Second knock_: slows the swing     | _Red edge_: bleeds            | _Second chop_                  |
| 3     | _Rim tap_: a stun of 2 s                         |                                     |                               |                                |
| 4     |                                                  | _Nail_, from the front              | _Backstroke_, from behind     | _Backcut_, from behind: bleeds |
| 5     | The Warrior: mail, the spear, guarding a friend  |                                     |                               |                                |
| 6     |                                                  | _Anvil ring_: draws the foe's anger | _Turned blade_, after a parry | _Loud chop_: draws its anger   |
| 8     | _Boss blow_, after a block: a stun of 3 s        | _Short swing_, front: a stun of 4 s | _Lowered point_: calms        | _Quiet haft_: calms            |
| 10    | The large shield, against three; the first mount | _Soft knock_: calms                 | _Knee cut_, side: snares      | _Shin chop_, side: snares      |

**One change makes this table true.** Today a viking has no shield line; it comes with the class at 5. I propose that vikings train the shield from level 1. The points fit to the last one: ten at level 3 buy weapon 3 and shield 3, eighteen at level 4 buy weapon 4 and shield 4. Level 3, which now brings nothing, then brings a stun, and level 4 a blow from behind that the stun makes possible. So the viking learns its first combination just before the wolves. A Berserker gets those points back at level 5.

Levels 7 and 9 bring nothing new by themselves. They are good moments for something found.

### To level 50

A Warrior gets 2,548 points. A line at its full 50 costs 1,274, so two lines can be full, or one and two halves:

| Plan         | Weapon | Shield | Parry | What it is                                                                      |
| ------------ | ------ | ------ | ----- | ------------------------------------------------------------------------------- |
| **The wall** | 50     | 42     | 26    | All of a weapon and the long stun; what the game does by itself today           |
| **The gate** | 50     | 50     | 1     | The last shield style, and nothing turned aside without it                      |
| **The maul** | 50     | 1      | 50    | Both hands always; turns aside about three blows in ten, and has no stun of 9 s |

The great moments on the way: plate and the stag's shape at 15 (more health for 30 s), a shield stun of 5 s at 18, _Forge stroke_ or its like for any moment at 34, and the stun of 9 s from any side at 42.

### What is missing for a Warrior to begin

1. **A choice of weapon.** The game puts every Warrior's points into the spear today. The viking should choose hammer, sword or axe when it is made.
2. **The shield line from level 1**, as above.
3. **Two sets in hand.** One key that changes between shield and large weapon, with a bar for each. The bars already change with the class; here they would change with the hands.
4. **Spending points** at level 5 and after, in a window that says what the next rank brings.
5. **Gear of level 1**: a worn hammer and its large brother, a small shield, leather.

## Part 3: saves that last

### The promise

**A hero, once made, outlives every update.** What belongs to the hero (name, people, looks, class, level, experience, training, gear, money, bars, what they know and have done) is kept apart from what belongs to the world (place, clock, which camps are hunted down). The world may change as often as we need; the hero comes along. Where the ground has changed, the hero wakes at the bind stone with a word about it.

Four rules hold the promise:

| Rule                              | How it works                                                                                                                                                                                                        |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Every old save stays readable** | Each version's save goes into the tests as a file, and a build that cannot read all of them does not go out. We have one such file from before WP-2.116; from here on, every package that adds to the hero adds one |
| **Facts, not results**            | The hero stores experience and points spent, never health or damage. When we change a curve or a class, the hero follows the new rules. If a line of training goes away, its points come back to be spent again     |
| **Places by name**                | A place is stored as "35 m north of Freksolm's well" beside its three numbers. If the world is new, the name decides                                                                                                |
| **More than one copy**            | The last ten states are kept, one for each level and session, and written before every migration. A button writes the hero to a file and reads it back: a backup, and a way to another computer                     |

One thing we cannot promise: that a village keeps its name and its place when the history changes. Starting villages have moved before. The hero then goes to the starting village of the same realm that is closest in kind.

## Packages

| Package                       | What it brings                                                                                                                                        | Done when                                                                                                                                                                                                |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **WP-3.37 The hero's record** | Part 3: what belongs to the hero, a list of heroes, files in and out, the note's key                                                                  | A hero made today loads after a made-up change of generator, history and class, at a place where one can stand, with all they own; every old save file reads; ten notes read back with place and picture |
| **WP-3.38 The climb**         | The Warrior from level 1 (the five points of Part 2), experience and its bar, the choice at 5, waking by the well; the other base classes as they are | A simulated viking with each of the three weapons reaches level 5 in 90 to 150 minutes on Freksolm's sheet and falls at most three times; stepping behind a stunned foe works by hand                    |
| **WP-3.39 What one finds**    | Hides, coins, three sure finds, taking them up and putting them on, the page after an evening                                                         | After the simulated evening each hero wears three things they did not begin with; the page agrees with the simulation                                                                                    |

You could begin your hero after WP-3.37 and WP-3.38; WP-3.39 would reach them on the way. Then come villagers, errands and guards, as P-093 has it, each of them into a game you already play.

Experience, training and the class choice touch the fight session's files. We agree on who builds what before I begin. The plan and its chapters stay here, with the director.

## What it costs

- **Every later package owes the hero something**: a version number, a reader for the old form and a save file for the tests. That is an hour or two each time. It is also what keeps the promise.
- **Balance moves under your hero.** Level 5 may come sooner in March than in January. I would not give levels back or take them away: experience counts, and a hero never falls below a level once reached.

## Questions for Niklas

1. **Chapters built one ahead of your hero, with chapter 1 as laid out above?** I recommend it.
2. **These three packages before the villagers?** I recommend it.
3. **Does the viking train the shield from level 1, and choose hammer, sword or axe when it is made?** I recommend both, and the hammer for your first hero.
4. **Does a hero survive a new world?** I recommend it while we build: the same hero, in the nearest thing to the village they knew. The finished game may tie a hero to one world.

Unless you object, I also take these as settled: no loss at a fall below level 6, and a switch for test heroes (`?level=`) that never touches your own.

## Decision

Accepted (Niklas, 2027-01-01: "Yes to all four, start with the lasting save. But remember that, maybe around L10 or so, we should likely start to group up with AI group members that we can track/recruit and maybe eventually switch to (not 100% sure about this anymore)."). D-1611 to D-1616. WP-3.37 is built first.

### What Niklas added on reading it (2027-01-01)

- **Chapters as Warhammer Online had them.** Its road led through numbered chapters, each with a place, a few tasks and a reward. He liked it and found it "maybe a little too theme parky". We keep the chapter as what one sees of the plan: its name, what is left in it and what ends it. The land stays open, and nothing forbids walking off the road.
- **A log book** after its Tome of Knowledge and Darktide's counts: places found, kills by kind, the hardest foe, falls, deeds, later quests. The page after an evening (WP-3.39) becomes the book's first page and stays in the hero's record, so a book begun in chapter 1 is whole at level 50. What the hero learns of history (P-082) belongs in the same book. A proposal of its own comes before the quests.
- **The Warrior**: points, mail, shout and the free change of weapons, D-1629 to D-1631. Part 2 above is right but for its plate, its stag, its 2,548 points and its three plans.
- **Groups** grow with the level: D-1632, open, for the talk about chapter 3.
- **Robbers drop things made by chance**: D-1610.
- **Feedback into this chat.** He asked for a window on the session, or "just a way to copy the view". F2 opens the note as before; Enter keeps it and copies it (D-1660) as one picture, with the words, the place, the hour and the link written under it, to paste into the chat.
- **Saves may break** if they must: "in the worst case, even fully broken, in which case we create a new save manually at the right level; the goal is to playtest". The promise of Part 3 stands; a day's work to keep an old save is not owed.
