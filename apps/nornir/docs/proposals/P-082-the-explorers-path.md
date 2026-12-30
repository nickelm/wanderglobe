# P-082: The explorer's path

Status: in build order (WP-3.15 to WP-3.17)
Date: 2026-12-30
Origin: Niklas, 2026-12-30: "We will want ways to get the history into the game as well. Maybe a special path is to be an archeologist or historian who can uncover facts as part of their experience. Remember that Bartle said there are four types of MUD players: explorers is one. We should support this." The same day: "Let's make the history rich so that you have an in-game timeline of different civilizations and entities and towns that you can uncover to fill in the blanks. Make it immersive and interesting in its own right."
Phase: 3 (the facts and the first finds), 6 (scholars' quests, chronicles)
Side: Nornir

## Question

Bartle (1996) sorted the players of MUDs into achievers, killers, socializers and explorers. An explorer plays to find out how the world works and what is in it. The levels serve the achiever, the realms' war serves the killer, and the company of heroes stands in for the socializer's. What does the world offer the explorer, and does it count as much?

## What the code has today

Measured on seed 1983.

- **The history is a net of causes.** It has 30,771 events, and 22,596 of them name an earlier event as their cause.
- **Much of it has left something.** The record lists 3,844 traces: ruins, mounds, tombs, monuments, scars. Following causes back from them reaches 8,490 events, more than a quarter of the history.
- **The player can read none of it in the world.** The chronicle exists in full, in a viewer outside the game.

Paenaruth shows what is there to find. The town was left in 2940 because the harvests had failed. There was hunger in the Bualarog Empire from 2930, because the summers had been cold for seven years. They were cold because Yavokh, a volcano, broke out in 2928. A player who stands in the ruin and asks why can follow that trail to a mountain far away.

The trail is not always there. In half of all ruins it is one step long: Enden burned down one dry night, and that is all the record knows.

- **Most towns have no story.** A settlement is about 2,100 years old in the median. 3,081 of 4,896 have two events or fewer: people founded it, and perhaps they left it.
- **The great lines are there.** 28 cultures, 841 realms, 65 empires, 452 wars, 14 faiths, 58 halls and 34 great works.

## Proposal

### 1. A fact is a thing one can find

Each event of the record becomes a fact that a hero knows or does not know. Some places hold a part of a fact: a ruin says that a town stood here and how it ended, an inscription names who built it, a grave names a hero, a layer of ash dates a fire. A fact is known when its parts are: what happened, where, when, who and why.

The game invents nothing here. A find always tells what the record says, so two finds about one war agree, and a guess can be right or wrong.

### 2. Everyone finds, the scholar understands

Any hero may read a stone in a language they know (P-071) and gets experience for it. A hero may also learn **scholarship**, a skill beside the class, open to every class and realm. It lets them:

- **dig** at a ruin or a mound for what lies under it;
- **date** what they find, and tell whose work it is;
- **read** scripts and old forms of a language that others cannot;
- **follow a cause**: from a known fact they get a direction to where the reason may be found.

I recommend a skill over a class of its own. The realms keep the classes of the original (P-073), and an explorer may want to be a hunter as well as a bard.

### 3. It counts as experience

A find gives experience as a kill does. The first of a kind gives most, and a trail followed to its end gives a large sum. The amount depends on how much the event mattered, which the record already weighs. A player who only explores should reach level 50, at about the pace of one who fights. The road there still leads through dangerous country, so the scholar needs courage, company or stealth.

### 4. A timeline that fills up

The hero's journal opens on three thousand years as a long scroll. Each civilization is a band across it that widens and narrows with its lands. At first nearly all of it is blank: the hero knows their own realm, its last wars and the names their village tells. Every find paints something in.

- **Unknown things show as gaps, never as lists.** Between two known events the scroll shows how long the silence is. A ruin whose builders are unknown hangs in the margin beside its likely centuries until something ties it to a band.
- **Everything has a page:** a civilization, a realm, a town, a ruler, a war, a faith, a great work. A page holds what the hero knows of it, with its open questions: "Someone burned it in the ninth century. Who?" The open questions are the explorer's list of things to do.
- **Time and land are one view.** A century picked on the scroll shows the map as the hero believes it was then: borders where they are known, blank where they are not.
- **Sources differ in voice, and agree in fact.** The victor's stone boasts, the grave mourns, the village tale has the ruler's name and not the year. A tale may leave out or not know; it does not lie.
- **Finds are kept as they were found:** the inscription in its own script, with the words the hero can read, and the place it stands in.

The history viewer we have already draws realms over time and the map of any year, so its parts can serve here.

### 5. Others want to know

Scholars in the cities buy finds and ask for others. A realm honors whoever proves an old claim to a border. A shard's resting place may be known only from its trail, so the main story needs a scholar at some point: the player, or one of the heroes they recruit.

### 6. A history worth finding

A timeline of towns with two events each would be dull once uncovered. The simulation therefore tells more about each place, as cheaply as it tells the rest: events drawn from what it already knows of the district's people, harvests, rulers and neighbors.

- **Towns get lives:** a founder with a reason, a charter, a market, a temple and its feast, a flood or a fire and who rebuilt, a feud with the next town, a siege withstood, a famous child.
- **Things travel.** A crown, a bell or a book is made in one place, stolen in a war and buried in another. To follow it is to cross the borders of civilizations.
- **Mysteries on purpose.** Some ends stay open in every source but one, far away: a town left in one night, a ruler who vanished.
- **Civilizations have a character** that shows over centuries, in what they build, how they bury and what they fear, so that a hero can tell whose wall it is by looking.

Every event keeps its cause and its place. Nothing is added that the land and the rest of the record cannot bear.

## Packages

- **WP-3.17 A richer history.** The lives of towns, things that travel, longer trails of causes. It comes together with the burned towns of WP-3.13, so that the histories of all worlds change once. _Done when:_ on worlds 1 to 25 the median settlement has six events or more and nine of ten have four, half of all ruins offer a trail of at least three steps, 100 events read in a row by Niklas do not feel alike, a history still takes under 15 s, and everything WP-3.10 and WP-3.11 asked still holds.
- **WP-3.15 Facts and finds.** Which event leaves which part at which trace; inscriptions, graves and layers at the ruins, mounds and remains in the ground; the hero's knowledge kept in the save. _Done when:_ from Paenaruth a player can find their way to Yavokh by what the finds say alone, and no find contradicts the record on worlds 1 to 25.
- **WP-3.16 The timeline and scholarship.** The scroll with its gaps, the pages and the map of a year; experience for finds, digging, dating and following a cause. _Done when:_ a hero gains three levels in a homeland without a fight, and what they found can be read on the scroll as a story with its gaps.
- Scholars' quests and claims to borders wait for phase 6, with the other quests.

## Answered

Niklas approved the recommendations on 2026-12-30 (D-1475, D-1476).

1. **A skill for every class, or a class of its own?** A skill.
2. **Does knowledge belong to the hero or to the player?** To the hero, as languages do (D-1420). A hero can write a book that another may read.
3. **Can one reach level 50 by exploring alone?** Yes.
4. **Order.** WP-3.15 and WP-3.16 come after P-080, whose remains are places to find things, and after levels 1 to 50, which decide what experience is worth. WP-3.17 comes before them, with WP-3.13 (D-1477).

## Decision

Accepted 2026-12-30: "I approve your recommendations."
