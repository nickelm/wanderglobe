# P-092: Villages that live

Status: in build order
Date: 2027-01-01
Origin: Niklas, 2027-01-01, after a walk on the G14, passed on by the world's session; builds on D-196, P-065 and WP-3.22a
Phase: 3

Niklas wants villages that are alive, with people who move about and go to bed. "Most important is that the village feels lived in." He suggests discussing the daily life of settlements, and gates that close at night or during conflicts.

## Question

Who lives in a village, what do they do through the day, and how does the hero notice?

## What the code has today

The stage is built and nobody is on it. Each village exports its houses with their trades and doors, its shops, the places where somebody stands or works, and a net of ways on foot that joins every door to the street. The history knows how many people a settlement has, of which race and what language they speak. The game has figures with clothes and walking motions, though not yet a body for every race. D-196 promises routines for _adventurers_ near the camera; the people who live there have none.

The limit is the number of figures. The crowd test holds 30 dressed characters beside the hero, and its run on the G14 is still to come (D-933).

## Recommendation

**Everybody has a home.** When the hero comes near, each house gets its household from the seed: a couple, a widow with a lodger, a smith with two apprentices. Each person has a name, a race, an age, a trade and a bed. The same village always has the same people, and nothing is stored but what the hero changes.

**The day is a timetable.** Each person has a short list of places and hours. Where someone is follows from that list and the clock alone, so a hero who arrives at noon finds the smith at the forge and the baker's stall half sold, without the village having run in the meantime.

| Hour     | The smith    | The farmer         | The elder           |
| -------- | ------------ | ------------------ | ------------------- |
| 05 to 07 | Asleep       | To the well, out   | Asleep              |
| 07 to 12 | At the forge | In the near fields | On the bench        |
| 12 to 13 | At home      | Eats in the field  | At home             |
| 13 to 18 | At the forge | In the near fields | The shrine, a visit |
| 18 to 21 | At the inn   | At home            | At home             |
| 21 to 05 | Asleep       | Asleep             | Asleep              |

Hours shift by person, by season and by people. Rain sends those without work outdoors inside, and a market day fills the square.

**Few figures, well placed.** Of a hundred villagers, most are indoors or in the fields at any hour. We draw at most about 25 at once, the nearest first, and fewer on a weak machine. The places the hero sees on entering come first: the well, the forge, the square, the inn. People go in and out by doors, so nobody appears in the open.

**Night.** Windows go dark one by one from nine. The inn stays lit longest, and a guard walks with a lantern. Someone who cannot sleep sits on a step.

**Gates.** A walled town closes its gates an hour after sunset and opens them at dawn. A guard opens the small door for anyone of the realm or its friends, so that a hero is never locked out of their own town. In a war or with a foe in sight the gates close by day too. Villages have no gates; there people run indoors and bar the door.

**They notice.** People turn their heads, greet in their own language (P-071) and step aside. A hero cannot hurt them; a foe can (D-1596).

## Packages

| Package     | What                                                                           | _Done when_                                                                                                                                                                                             | Who                                                                  |
| ----------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| **WP-3.28** | Who lives there and their day, headless                                        | In the nine starting villages of three seeds everyone has a bed and a day; nobody walks through a wall; the same hour gives the same village however one comes to it; a plan drawn by the hour shows it | This session                                                         |
| **WP-3.29** | The people in the village: figures, work motions, doors, greetings             | In a starting village at 08, 12, 19 and 23 o'clock at least six people are in sight of the square by day and at most two at night; frame time grows by less than 3 ms on the G14                        | Figures and motions: to be agreed with the session of the characters |
| **WP-3.30** | Night and danger: windows, the watch, gates that close, people who run indoors | A town's gates are shut at midnight and a hero of the realm gets in; a wolf led into a village empties the street within 15 s                                                                           | Gates and windows: to be agreed with the settlements' session        |

WP-3.28 needs nothing that is not there. I recommend it directly after the foes are in the walk (WP-3.22c) and before the road guards (P-091), because a guard's round is the same kind of timetable and can use the same code. WP-3.29 follows it at once.

## Risks

- **Cost.** Without the G14's crowd test we do not know how many figures fit beside foes and grass. That run should come before WP-3.29.
- **Motions.** Hammering, sowing, drawing water, sitting and sleeping need motions; some may be missing from the packs we have.
- **Children.** A village without them looks wrong. They need bodies of their own, since a small adult looks worse than none.

## Questions for Niklas

1. **Should villages that live come right after the foes, before the road guards?** I recommend it.
2. **Can nobody hurt the villagers?** I recommend it.
3. **Do gates always open for the hero's own realm, also at night?** I recommend it: a closed gate should be a sight and a question at the door, and no dead end.
4. **Children from the start, or later?** I recommend later, once the grown-ups work.

## Decision

Niklas, 2027-01-01: yes to questions 1 and 3; to 2 "Yes (for players, but not mobs)"; to 4 "I guess so?" (D-1595 to D-1598). What becomes of a villager a foe has struck down is open and belongs to WP-3.30 (D-1596).
