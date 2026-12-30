# P-071: Languages you know

Status: prioritized
Date: 2026-12-28
Origin: Niklas, 2026-12-28
Phase: 5 (speech, recruiting); the switch on the map with P-053.7

> "Can we use the mechanic that when your character knows a language, you can switch all words to show as English. This means both for place names and mobs and what people are saying. And until you know a language, you can't recruit adventurers that don't speak a language you know."

## Question

A character who knows a language reads its words in English: the town _Ostauk_ becomes _Pinehill_. One who does not know it sees and hears the words as they are, and cannot recruit those who speak nothing else. What does it take, and what would it do to the choice of adventurers?

## What the code has today

The names are ready (WP-3.5). Each of a history's 25,000 or so names has its language, its native form and its meaning in English, and each language has some 230 words with their whole past. `Naming.distance` says how near two languages are. Every people has a language, so every adventurer sampled from the population has one too, though no code gives it to them yet. Speech, recruiting and the search for heroes do not exist.

We measured five histories with sixteen factions:

| Measure                                                         | Found      |
| --------------------------------------------------------------- | ---------- |
| Languages alive in a world                                      | 10 to 13   |
| Languages in one faction, each with at least 1% of its people   | 4 to 11    |
| Share of a faction who speak its commonest language             | 19% to 78% |
| Standing towns that would share their English name with another | 48% to 60% |
| Towns under one English name, at most                           | 9          |

Two things follow. The rule about recruiting has weight: with one language, a player reaches between a fifth and three quarters of their own faction. English names also need care, since half the towns have a namesake. "The Laughing Farm" occurs nine times in seed 1983, while every native name there is unique.

## Options

**Who knows a language?**

1. _The hero._ Each hero has their mother tongue and what they have learned. Taking over another hero changes what the player can read.
2. _The player._ A language learned by any hero stays known for all.

**How do words appear before a language is known?**

1. _All or nothing._ Native until the language is known, then English at a switch.
2. _In steps._ A hero picks up common words first, so that _Ostauk_ reads "Ost·hill" once they know the word for a hill.

**What about the kinds of beings?** Their names are Swedish by D-916, and no generated language has a word for them.

1. _One English name for each kind_, shown with the switch when the hero knows the language of the land they stand in.
2. _A word for each kind in every language_, as peoples would have. The Swedish names would then be the game's own and appear in no mouth.

## Recommendation

1. **The hero knows.** This is what the request says ("your character knows"), and it makes jumping between heroes matter: a hero from the south reads the south.
2. **Recruiting asks for one shared language** between the hero in play and the adventurer. Many adventurers of the borderlands and most traders speak two, so they are the bridges: recruit one, and through them their people. Heroes the player already follows can always be taken over.
3. **Learn in three steps.** _None_: names and speech as they are. _Some_: common words show in English, prices and greetings are understood, and a trader will deal. _Fluent_: everything in English, and recruiting. Living among speakers, a teacher in town and books each move a hero on. A sister of a known language takes less time, by `Naming.distance`.
4. **A switch, native or English**, for places, beings and speech together. Native stays the default for places, because the names are unique and the English ones are not; the English form stands beside it in the tooltip. With the switch on, a second _Laughing Farm_ in sight gets its country's name after it.
5. **Speech is written in English and shown in the tongue.** For a hero who knows none of it, each line appears as words of that language, from its real lexicon and of about the same length, with the words they know in English. The game needs no grammar for it.
6. **Kinds of beings: option 1**, one English name each in a table.

Combat calls, quests on offer and anything the player needs in order to stay alive or find the way have to work without the language: a gesture, a mark on the map, an interpreter in the starting towns. The start stays readable, since a new hero's village speaks their mother tongue.

**Packages.** P-071.1: an adventurer's languages, sampled from their district, with bilinguals at borders (with the population field, WP-3.9 or phase 5). P-071.2: the switch on the map and in the world, beside P-053.7. P-071.3: speech, learning and the rule for recruiting (phase 5). _Done when:_ in every faction of ten worlds a new hero reaches at least 90% of the faction's adventurers through a chain of shared languages.

## Decision

Niklas, 2026-12-29: "language goes to the hero and your three levels of language proficiency sounds good" (D-1420). One question is left: what the kinds of beings are called in English. The recommendation above stands, one name for each kind.
