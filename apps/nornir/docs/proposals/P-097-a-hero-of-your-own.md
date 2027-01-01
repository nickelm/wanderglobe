# P-097: A hero of your own, and saves that last

Status: open
Date: 2027-01-01
Origin: Niklas, 2027-01-01 (below); continues P-093 (one starting area first) and P-089 (experience)
Phase: 3

> What if we build enough to bootstrap us so that I can create a char at L1 and level it up, experiencing and giving feedback as we go? All we need is a robust save system that can be upgraded (and not deleted/out of date) as we progress?

## Question

What is the least we must build before Niklas can begin a hero at level 1 in Freksolm, play an evening, and take the same hero up again after every update?

## What the code has today

Much of it is there. A save is versioned, an older one is brought up when it is read, and a newer one is refused with its reason instead of being lost (D-712). The game asks the browser to keep its data, and a new version of the site leaves the saves alone. Five gaps remain:

1. **A save does not know who you are as a fighter.** It holds the place, the clock, the weather and the looks. Class, level, training and bars live beside it, one set for the whole browser.
2. **Nothing is earned.** A kill gives no experience and leaves nothing to pick up. The level is a number set at the start.
3. **The world moves under a save.** Each change to the generator or the history makes the world anew, and a save knows its place as three numbers. After a change those may lie under a hill or in a river.
4. **A save lives in one browser.** Clearing the site's data, or another computer, and the hero is gone.
5. **Death means nothing.** One gets up where one fell, without a bind stone or a cost.

## Recommendation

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

### The first evening

The least that makes levels 1 to 5 worth playing, all at Freksolm:

- **Begin at level 1**, with the plainest gear of the class. WP-3.22c begins at 3, because nothing could be earned; the sheet's foxes are level 1 and bjäror 2, so the land is ready for it.
- **Experience** by color, as in P-089: gray foes give nothing, and level 5 comes after one evening of 2 to 3 hours. A bar for it, and a moment when a level is reached.
- **Training**: the points a level brings are spent on the class's lines. Styles and spells come when they are due.
- **Coins and hides from what falls**, and a few plain pieces of gear. A merchant comes with the villagers.
- **Death**: one wakes at the village's bind stone, without a loss below level 6.
- **A key for feedback.** It takes down a sentence of yours with the place, the level, the clock, the last minute's fight and a picture, and writes them to a file you can send me. After an evening that file is worth more than any test of mine.

### Order

| Package                         | What it brings                                                                              | Done when                                                                                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **WP-3.37 The hero's record**   | The promise above, a list of heroes, files in and out                                       | A hero made today loads after a made-up change of generator, history and class, at a place where one can stand, with all they own; every old save file reads |
| **WP-3.38 Level 1 to 5**        | Experience (the first part of WP-3.23), training, coins and hides, waking at the bind stone | A simulated hero of each class reaches level 5 in 2 to 3 hours on Freksolm's animals and robbers without standing idle                                       |
| **WP-3.39 Notes from the walk** | The key for feedback                                                                        | Ten notes from one evening read back with place, level and picture                                                                                           |

After WP-3.22c I would build these before the villagers (WP-3.28), and then go on as P-093 has it: villagers, errands, guards. Each of those then arrives in a game you already play, with a hero who has a use for it. WP-3.39 is small and could come first of all.

Training, experience and loot touch the fight session's files. As before, we agree on who builds what before I begin.

## What it costs

- **Every later package owes the hero something**: a version number, a reader for the old form and a save file for the tests. That is an hour or two each time. It is also what keeps the promise.
- **Balance moves under your hero.** Level 5 may come sooner in March than in January. I would not give levels back or take them away: experience counts, and a hero never falls below a level once reached.

## Questions for Niklas

1. **WP-3.37 to WP-3.39 before the villagers?** I recommend it.
2. **Does a hero survive a new world?** I recommend it while we build: the same hero, in the nearest thing to the village they knew. The finished game may tie a hero to one world.
3. **No loss at death below level 6?** I recommend it: the first evening is for learning. I believe the original spares beginners too, and will check before building.
4. **May I keep a "test hero" switch** (`?level=`) **that never touches your own heroes?** I recommend it, so that you can look at level 30 without spoiling the climb.

## Decision

Open.
