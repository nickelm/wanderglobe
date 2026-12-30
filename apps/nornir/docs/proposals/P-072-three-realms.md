# P-072: Three realms, for one player

Status: in build order (accepted 2026-12-28; the size of a group, D-1374, and keeps, D-1382, stay open until measured)
Date: 2026-12-28
Origin: Niklas, 2026-12-28 (below)
Phase: all of the game's phases, 3 to 10; the engine's track is not touched

## Question

> I've decided that we're doing these single-user version of DAoC. We will do all three realms. We will have companions controlled by a simple language so you can write custom group and companion scripts. We will do RvR as the endgame after L50. We will allow players to change and upload their own scripts. We will even look at multiplayer with a server at some point. We will try to do DAoC with a new client (web-based), new look, and a lot of quality of life improvements. Not slavish to the original rulesey, but our own improvement. We will do the way we want to play DAoC in a single player game with RvR close to real 8v8.

And later the same day:

> Our goal is same rules, new world. The world is procedural and has a lot to discover. We have companions where you can always find a group. Our client is also a new interpretation. Spells are the same but just scales with level instead of new ones every few level. Most everything else is the same. We try to find zones (battle royale style, shrinking) for RvR as 8v8. Zerg vs Zerg we consider later.

What does this change in the design, what does it leave standing, and what do we build first?

## What is decided

| Decision | In short                                                                                                                 |
| -------- | ------------------------------------------------------------------------------------------------------------------------ |
| D-1367   | Nornir is Dark Age of Camelot for one player, in the browser, with a look and improvements of its own                    |
| D-1368   | Three realms                                                                                                             |
| D-1369   | Companions and groups run on scripts in a simple language; players write, change and share them                          |
| D-1370   | After level 50 the game is realm against realm, close to real fights of eight against eight                              |
| D-1371   | A server for several players comes at some point                                                                         |
| D-1372   | Same rules, new world: the original's rules hold, and a departure is an exception with its reason written down           |
| D-1376   | The world is procedural, with much to discover                                                                           |
| D-1380   | Realm fights take place in zones found in the world that shrink, eight against eight; large battles are considered later |

## What stands and what gives way

| Today                                                                   | From now on                                                                       |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Attributes, swings, styles, spells, anger, heals, buffs, level 50       | Stands. It is the original's rules already                                        |
| Seven classes of the north                                              | Stand as the first realm; the skald (D-1217) joins them                           |
| Plans as lists of rules (D-1354, WP-2.220)                              | Stand. The language is a way to write such lists                                  |
| Generated globe, history, names, director                               | Stand (D-1376)                                                                    |
| Simulated adventurers, following, recruiting (P-027, P-070)             | Stand. They are the enemy's groups as well as the player's friends                |
| Three to five factions formed round the shards (D-205)                  | Three realms, always the same three kinds                                         |
| Borderlands at each border (D-213), armies "later"                      | Shrinking zones for fights of eight; keeps and large battles are considered later |
| The sundered god as main story and ending (Section 6; D-211)            | No longer the end of the game (question 4)                                        |
| Schools of magic by shard, generated spells, resonance (D-201 to D-204) | Give way to each class's own lists, as built since WP-2.203                       |
| Five in a group (D-1350)                                                | Eight (question 2)                                                                |
| "Just DAoC", and Midgard decides where the realms differ (P-066)        | The first stands; each realm now has its own classes                              |

## Recommendation

### 1. The fight of eight comes first

The end of the game is the part we know least about. Whether eight against eight is fun with seven of ours run by scripts, and whether a browser draws and simulates it, decides much of the rest. It also needs no world, quests or loot. So we build it on the proving ground, north against north, before the way from level 1 to 50.

A fight of eight in the original turns on a few things, and most are missing:

| What decides it                       | Have we it?                                                    |
| ------------------------------------- | -------------------------------------------------------------- |
| All strike one target at once         | Yes, the main assist (WP-2.220)                                |
| Heals, guard, protect, intercept      | Yes                                                            |
| Casters broken off by blows           | Yes                                                            |
| Sleep, root and stun, with immunity   | No; only the stun of a style. P-066, part G                    |
| Areas: bursts round the caster, sleep | No. Part H                                                     |
| Speed of the group                    | Partly: the travel chant. The skald's songs                    |
| A way out: ending sleep and stun once | No. New                                                        |
| Enemies who play as a group           | No: foes fight alone. The same scripts, read by the other side |

**Fair enemies.** An enemy group runs on the same language, sees only what a player could see, and reacts after a delay like a person's, about 0.3 to 0.6 s by skill. Its strength then lies in its script and not in hidden bonuses.

**A bench for balance.** The rules run without a picture, so a script can fight another a thousand times overnight. The table of who beats whom is our measure for classes, and later the player's own tool for a script.

### 2. The language

The lists of WP-2.220 are already a small language without a spelling. We give them one:

```
script "Hold and heal"

role tank
  care for healer
  when foe is on healer: taunt it
  otherwise: strike it

role healer
  when a friend is under 30%: cast instant heal on them
  when 2 friends are under 75%: cast group heal
  when a friend is under 55% and not me: cast great heal on them
  when tank is asleep: cure them
```

- **How it runs.** From the top, five times a second; the first rule that fits is done. No loops, no variables but a few named marks ("the one we sleep"), nothing that can hang. An order from the window is a rule set above the script.
- **What it may know.** What stands in the frames and what the member can see: health, targets, casts, signs, distances. It may not know the future, a foe's exact health or who is hidden.
- **Safe to share.** A script is text that we read into data. It is never run as JavaScript, so a stranger's script can play badly and do nothing worse.
- **Sharing.** Without a server a script travels as a file or a link that holds it. A library to upload to comes with the server.
- **Writing one.** An editor beside the proving ground that shows which rule each member followed and why, line by line. On a phone, rules are picked from lists.
- **For a companion too.** The besvärjare's being and the bågskytt's wolf read the same language with fewer words.

### 3. Three realms of eight classes

Eight places, one class for each, and the same eight in each realm: every class of a full group is then one of a kind, and 24 classes are about half of the original's.

| Place         | The north (built, but the skald) | Model there  | Second realm's model | Third realm's model |
| ------------- | -------------------------------- | ------------ | -------------------- | ------------------- |
| Tank          | Huskarl                          | Warrior      | Hero                 | Armsman             |
| Light tank    | Bärsärk                          | Berserker    | Blademaster          | Mercenary           |
| Mage          | Runristare                       | Runemaster   | Eldritch             | Wizard              |
| Pet and burst | Besvärjare                       | Spiritmaster | Enchanter            | Cabalist            |
| Healer        | Helare                           | Healer       | Druid                | Cleric              |
| Music         | Skald                            | Skald        | Bard                 | Minstrel            |
| Archer        | Bågskytt                         | Hunter       | Ranger               | Scout               |
| Assassin      | Lönnmördare                      | Shadowblade  | Nightshade           | Infiltrator         |

The realms should differ in who holds the tools. In the original the Bard and not the Druid puts crowds to sleep, for example, so that a group of the second realm is played differently though it has the same eight places. The second realm draws its beings from Irish and Gaelic folklore, the third from British and French, each true to its own sources and apart (D-916). What the north has as hamnar, the others get as something of their own: the stag goes to the second realm's tank, as in the original.

Any race of a realm may take any of its eight classes (D-1421, 2026-12-29).

### 4. The world, and the zones of realm war

One globe from a seed, as now, with a homeland for each realm where levels 1 to 50 are played. That no two worlds are alike is our largest difference from the original, and what there is to discover.

**A zone** is a piece of that world, chosen for a fight. From 50 on (question 5):

1. The director looks for a stretch of about 1 km with something to fight over and round: a ford, a pass, a ruin, a wood with a clearing. It scores sight lines, cover and slopes, and refuses ground that favors one side.
2. Groups of eight from the three realms enter at its edge, far apart and out of sight of each other. Two groups make the plain eight against eight; with more, a third may arrive in the middle of a fight, as in the original.
3. The edge closes in stages, on a clock that all can see. Outside it one loses health. Whoever has not found the others is brought to them, within about 10 min.
4. The last group standing wins. Realm points and ranks come from kills, as in the original.

This answers what makes roaming hard for one player: hours without meeting anyone. It also needs a small piece of ground and at most a few dozen fighters, where a war over keeps needs hundreds. Hiding, speed and range keep their worth, since the zone is wide at first and the last ring must still leave a caster the length of a spell.

Frontier zones with keeps are not ruled out (D-1382). Whether they come depends on how many fighters the engine can run and draw, which we measure as soon as two groups fight. The shards of the god could then become relics; nothing needs to be built for it now.

### 5. A server later: what it asks of us now

A server costs money and moderation, and the site is static today (Rule 8). We do not build it yet, but three habits keep the door open and cost little: every deed of a player is a command that the rules may refuse; the rules never read the page; and the state of a fight can be written out and read back. The first two largely hold today (D-083).

### 6. Improvements

The improvements are in the client and round the rules: one spell that grows in place of ten (D-1282), one button for all buffs (D-1355), signs in place of sentences, companions in minutes so that there is always a group, and a log that says why one lost. The rules of a fight stay the original's.

### 7. Names

The rules of a game may be learned from. Its names, texts, maps, pictures and code are its owner's, and this site is public. I am no lawyer, but the careful line is the one we have kept: we take rules and figures, and give everything a name and words of our own. So the realms are not called Albion, Hibernia and Midgard, the classes keep names of ours, and nothing on the site says it is Camelot. In documents we go on naming the original as the source.

## Order of work

1. **WP-2.221, eight in a group, and the language.** Eight frames; formation and stance; the lists written and read as text; an editor on the proving ground.
2. **Sleep, root, stun and areas** (P-066, parts G and H), immunity, and the way out.
3. **The skald** (part I's songs) and **eight against eight** on the proving ground, north against north, inside a ring that shrinks, with the bench for balance. _Here we judge whether the end game is fun._
4. **Hiding, poison and pets** (the rest of P-066), so that all eight are whole.
5. **The second realm, then the third**: peoples, classes, beings, looks.
6. **Levels 1 to 50**: homelands, camps, quests, gear (phases 3 to 7, cut to what this game needs).
7. **Zones in the generated world**: choosing them, realm points and ranks.
8. **The server**; large battles, keeps and relics, if wanted.

## Questions for Niklas

1. **Eight against eight before leveling?** I recommend it, for the reasons in section 1. (D-1373)
2. **Eight in a group with the player, in place of five, on the way to 50 too?** I recommend it. A smaller group stays possible, and that way is balanced for one to five. (D-1374)
3. **Eight classes a realm, 24 in all?** I recommend it. (D-1375)
4. **The sundered god as history to discover, with no final battle and no ending?** I recommend it: one story less is much less to build. (D-1377)
5. **How does one enter a zone, and how many groups are in it?** I recommend that a fight is called up from anywhere, starts with two groups, and later takes three to six. Falling in one costs nothing but the fight. (D-1381)
6. **Names of our own for realms and classes?** I recommend it strongly. (D-1378)
7. **Scripts as rules without general programming?** I recommend it; a full language can come later if the rules prove too narrow. (D-1379)

Once these are answered I write the new text of `design.md` (Sections 1, 2, 5, 6, 9, 12, 13, 15, 17, 18, 19 and 20) as one proposal for approval. Until then it stands as it is, though D-1367 to D-1372 overrule it where they differ.

## Decision

The direction is Niklas's (D-1367 to D-1372, D-1376, D-1380). He accepted the recommendations on 2026-12-28 (D-1373, D-1375, D-1377 to D-1379, D-1381) with two reservations: "We might have frontier zones with keeps. Let's not rule that out"; and "Let's see if we do 5v5 or 8v8" (D-1382, D-1374).
