# P-088: The design document's text for three realms

Status: done
Date: 2026-12-31
Origin: P-072, whose questions Niklas answered on 2026-12-28; it promised this text
Phase: all
Side: Nornir

## Question

`design.md` still describes the game from before 2026-12-28: a sundered god to bind, an ending, three to five factions formed round shards. The decision log overrules it in each of these. May the text below replace it?

Nothing in `design.md` has been changed yet. Sections 3, 4, 7, 8, 10, 11, 14 and 16 keep their text, but for the small edits listed at the end.

## Three things to look at first

These follow from decisions in the log, and still deserve a second look when read together.

1. **There is no ending.** The god's sundering stays as the first event of history. No final battle comes, and no new age (D-1377).
2. **Shard forts and border keeps move to "later".** D-1331 makes a shard a relic that strengthens a realm, and D-1382 leaves keeps open until we know how many fighters the engine can take. The text below keeps both, as one possible later step.
3. **Reaching other adventurers.** The document has rally flags and jumping between heroes. On 2026-12-28 Niklas described something simpler: a list of those one has played with, whom one calls to the group, and others one follows and may control. The text below puts the list first and drops the flags. This is the one change here that no decision covers.

## The new text

### 1. Vision

Replaces the whole section.

> Nornir is a fantasy role-playing game for one player, in the browser. It plays by the rules of Dark Age of Camelot, in a new world (D-1367, D-1372). Every world is generated from a seed and is unique: its terrain, climate, realms, religions, history, place names, zones and quests come from generation and simulation. The rules of the fight, the classes' tools, the attributes and the levels follow the original. Where we depart from them, the decision log gives the reason.
>
> Three realms are in conflict in every world, one Norse, one Celtic and one English, each grown from a homeland of its own. The player creates an adventurer of one of them, starts in a cozy village and travels outward through a land that grows more dangerous with distance, to level 50. A group is always to be found: companions join within minutes, and act by scripts that the player can read, change, write and share. After level 50 the game is realm against realm: groups fight in zones that the game finds in the world and that shrink as the fight goes on.
>
> The player is not the world's only hero. Thousands of adventurers live in the same world and the same timeline. They level, travel, fight and die, and their deeds enter the history. Most exist as counts until the player looks, and whoever has been seen stays the same person. They are the player's companions, and the enemy's groups.
>
> The world is a complete simulated globe, and a game director arranges it into a legible progression of zones, level ranges and places worth visiting. The game is fantasy throughout, with stylized combat and little or no gore. It has no ending. It is played by one person today, and built so that several can later share a world through a server (D-1371).

### 2. Design pillars

Replaces the last pillar, _A living world of adventurers_. The others stay; in the first, "a burning shard of the god" remains a good example.

> **Always a group.** Many simulated adventurers live their own lives in one shared timeline. The player finds companions among them at any hour, gives them orders in a small window or a script of their own, and meets the same kind of group on the enemy's side. Nobody waits for others to log in.

Adds one pillar.

> **Same rules, new world.** Whoever knows Dark Age of Camelot knows how to fight here, and nobody knows the land. What we improve is round the rules: fewer buttons for the same choices, signs in place of sentences, and a log that says why a fight was lost.

### 5. History simulation

Replaces the third paragraph, which begins "The shards organize this history".

> Three realms organize this history, Norse, Celtic and English, each grown from a homeland chosen before the first year, with neutral lands between and beyond them (P-073, D-1339). Races begin in their own realm and spread by settling, so that a dwarf may belong to the Celtic realm because their clan moved there long ago (P-075). The shards of the god are holy places that peoples gather round, guard or flee; they do not decide who stands with whom. Empires and dynasties rise, cities grow and fall, and the record keeps their ruins. Technology stays modest and pre-industrial: mills, forges and kilns, a few early firearms that a good bow matches, and magic (D-209). The simulation may take a long time to run; that is acceptable (D-208).

In the last paragraph, "the faction that serves it" becomes "the people who live by it".

### 6. The sundered god

Replaces the whole section, under the same title.

> At the dawn of history a god was sundered, or chained. The sundering is the first event of the history simulation. The god's shards landed in extreme places, and each takes its character from the terrain there: fire in a volcanic range, ice in a frozen one, the deep in a drowned basin.
>
> The shards explain much of what the player finds. Peoples formed round them as worshippers, wardens or exiles; wars were fought over them; corruption drifted cultures and scarred the land. A shard begins as a rumor: a tavern keeper mentions a frozen thing in the northern peaks, and the player buys or earns a map that marks it. The lands round the shards are among the hardest in the world, and suit a full group.
>
> The story is there to be discovered. It asks for nothing and ends nothing: the god is not bound, there is no final battle, and the world goes on (D-1377). Its shape follows Norse myth without retelling it, and the god is each world's own.

### 9. Progression and difficulty

Replaces the whole section.

> Level ranges rise with travel distance from the start, measured along the road network. Difficulty rises in steps the size of a zone, so each zone has a clear level band. Each realm has its own way from 1 to 50 in its homeland and the lands beyond. Monsters far below the player's level appear gray and pose no threat.
>
> The level cap is 50. The way there is balanced for one to five adventurers, and larger groups remain possible. From 50 on, progress comes from fights between realms: kills give realm points, and realm points give ranks, as in the original. The curve of experience is open.

### 12. Characters, classes and gear

Replaces the text from "Every hero has vigor" to "may follow".

> Every hero has endurance, which the styles of melee cost; a hero who casts has mana as well. Corruption never touches a character (D-200). A character begins in one of a few base classes, and at level 5 grows into a class of its own at a trainer. What a class can do comes from the lines it trains, and one spell or style grows with its line where the original has ten (D-1282, D-1330).
>
> Each realm has its own classes, one for each place in a full group: tank, light tank, mage, pet and burst, healer, music, archer and assassin (D-1375). A second healer stands beside the first in each realm. The Norse realm comes first, with Warrior, Berserker, Runemaster, Spiritmaster, Healer, Shaman, Skald, Hunter and Shadowblade. The classes carry the original's names (D-1390); realms, spells and styles have names of our own. Any race of a realm may take any of its classes (D-1421).

### 13. Combat and tone

In the first paragraph, "World of Warcraft and Dark Age of Camelot" becomes "Dark Age of Camelot". The first sentence of the second paragraph, on where hostile adventurers fight, is replaced; the rest, on death and graves, stays.

> Adventurers of different realms fight in the zones of Section 20 and nowhere else. A fall there costs nothing but the fight (D-1381).

### 15. Roadmap

The phases keep their numbers. Five of them change.

> 3\. **History simulation.** As now, with three realms and their homelands in place of factions formed round the shards.
>
> 5\. **Adventurers, character and combat.** As now, and: the group with its window, its orders and its scripts; an editor for scripts; the fight of group against group on the proving ground, with a bench that lets scripts fight each other overnight.
>
> 6\. **Quests, settlements and chronicles.** As now, without conflicting quests in the borderlands.
>
> 8\. **Travel network.** As now; the first mount comes earlier (P-085).
>
> 9\. **Realm against realm.** Zones found in the generated world, which shrink; enemy groups that play by the same scripts and see no more than a player could; realm points and ranks. Then, if measurements allow: frontier zones with keeps, and shards as relics. A server for several players comes after that.

### 17. Open questions

Four go, since they are decided or no longer arise: the level cap (the curve stays open), ability design, the number of the god's aspects and how they are bound, and the rally flags. The rest stay. These are new:

> - [ ] Five or eight in a group (D-1374).
> - [ ] Frontier zones with keeps, and how many fighters the engine can take (D-1382).
> - [ ] Shards as relics: whether, and how much one gives (D-1331, D-1332).
> - [ ] How a server would run a shared world, and what it costs.

### 18. Living adventurers

Three paragraphs are replaced; the others stay, with "faction" read as "realm".

> **Finding companions.** The player keeps a list of the adventurers they have played with, and can call them; they come as soon as they can travel. New ones are found where adventurers gather and by a search, which shows only members of the player's realm at or below the player's own level. Whoever the player follows, they can also take over, wherever that adventurer is. All of them live and level on their own in the meantime.

It replaces _Search and reach_.

> **Realms.** Each of the three realms has a capital, home zones and a start. The player chooses a realm and creates adventurers in it. Other peoples and tribes are neutral, and may be hostile, wary or friendly.

It replaces _Factions_.

> **Groups.** A group holds five or eight, the player included (D-1374). The player leads it from a small window: who tanks, who is the main assist, whom to guard, how to stand. Each member follows a script, a list of rules in plain words, read from the top; the first that fits is done (D-1369, D-1379). Scripts are text, never run as program code, so sharing them is safe. Mid-fight, the player can take over any member, and the hero they leave follows their script.

It replaces _Groups_.

### 19. Magic and the shards

_Schools_ keeps its first sentence and the peoples and look it shapes; the hybrid schools stay as looks of the land. _Shards as relics_ begins "Later, with frontier zones,". The paragraph _The race and the ending_ goes.

### 20. Realms at war

Replaces the whole section, whose title was _Factions and borderlands_. The paragraph _Outside the factions_ stays.

> **Zones.** From level 50 on, the player calls up a fight from anywhere (D-1381). The director looks for a stretch of about 1 km with something to fight over and round: a ford, a pass, a ruin, a wood with a clearing. It weighs sight lines, cover and slopes, and refuses ground that favors one side. Groups enter at its edge, far apart and out of sight; two at first, later three to six, so that a third may arrive in the middle of a fight.
>
> **The ring.** The edge closes in stages, on a clock that all can see. Outside it one loses health. The last group standing wins. The last ring still leaves a caster the length of a spell.
>
> **Fair enemies.** The enemy's groups run on the same scripts as the player's. They see only what a player could see, and react as late as a person does. Their strength lies in their script, never in hidden bonuses.
>
> **Homelands.** No enemy adventurer enters a realm's homeland. It stays cozy; the war is fought in the zones.
>
> **Later.** Frontier zones with keeps, and shards that strengthen the realm that holds them, wait for measurements (D-1382). Further realms may come one day; nothing in the game may count on there being only three (D-1339).

## Small edits elsewhere

- Section 7: the director places homelands and zones of war instead of the final battle and the race for the shards.
- Section 8: "each faction" becomes "each realm".
- Section 10: riding begins at about level 10, if P-085 is accepted.
- Section 11: the main quest becomes the trail of the sundered god, which one may leave at any time; a war between realms does not depend on a quest.
- `CLAUDE.md`: its first paragraphs and pillar 6 say the same as Sections 1 and 2 and change with them.

## Recommendation

Accept the text as a whole, with an answer to the third point above. I then put it into `design.md` as version 0.18, and mark in P-005, P-030 and P-031 what it retires.

## Decision

Accepted as recommended (Niklas, 2026-12-31), the list of companions in place of the rally flags included. The text is in `design.md` since version 0.18.
