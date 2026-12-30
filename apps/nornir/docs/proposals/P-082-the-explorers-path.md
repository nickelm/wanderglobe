# P-082: The explorer's path

Status: open
Date: 2026-12-30
Origin: Niklas, 2026-12-30: "We will want ways to get the history into the game as well. Maybe a special path is to be an archeologist or historian who can uncover facts as part of their experience. Remember that Bartle said there are four types of MUD players: explorers is one. We should support this."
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

### 4. A book that fills up

The hero's journal shows what they know as a map and a line of time, with gaps where something is missing: "A town stood here. Someone burned it in the ninth century. Who?" The gaps are the explorer's list of things to do. The chronicle's prose serves as the text once a fact is known.

### 5. Others want to know

Scholars in the cities buy finds and ask for others. A realm honors whoever proves an old claim to a border. A shard's resting place may be known only from its trail, so the main story needs a scholar at some point: the player, or one of the heroes they recruit.

## Packages

- **WP-3.15 Facts and finds.** Which event leaves which part at which trace; inscriptions, graves and layers at the ruins, mounds and remains in the ground; the hero's knowledge kept in the save. _Done when:_ from Paenaruth a player can find their way to Yavokh by what the finds say alone, and no find contradicts the record on worlds 1 to 25.
- **WP-3.16 The journal and scholarship.** The book with its gaps, experience for finds, digging, dating and following a cause. _Done when:_ a hero gains three levels in a homeland without a fight, and half of all ruins offer a trail of at least three steps.
- Scholars' quests and claims to borders wait for phase 6, with the other quests.

The last _done when_ asks something of the simulation: today half of the ruins have a trail of one step. P-080 lets more towns end in war, which gives them longer trails; the rest needs events that say more often what they came from.

## Open questions

1. **A skill for every class, or a class of its own?** I recommend the skill.
2. **Does knowledge belong to the hero or to the player?** Languages belong to the hero (D-1420). I recommend the same here, with one addition: a hero can write a book that another may read.
3. **Can one reach level 50 by exploring alone?** I recommend yes.
4. **Order.** I recommend it after P-080, whose remains are places to find things, and after levels 1 to 50, which decide what experience is worth.

## Decision

Open.
