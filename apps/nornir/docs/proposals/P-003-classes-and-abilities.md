# P-003: Classes and abilities

Status: prioritized (accepted 2026-12-25, D-1147 to D-1152; its packages come with phase 5; the classes' sheets are in P-066, which amends the lines, the summoner's bolt, the assassin's health value and three names, D-1200 to D-1212)
Date: 2026-11-26, rewritten 2026-12-25
Origin: docs/design.md, Sections 12 and 17
Phase: 5

## Question

Which classes does the player choose from, what are their attributes and resources, and how is an ability kit designed and unlocked over the levels?

## What the code has today

No class. The proving ground's fighter is every fighter: the eight attributes stand at the people's starting values, the swing and the blow go by P-057's formulas, _Strike_ and _Hamstring cut_ cost vigor, and nobody evades, parries or blocks. Two classes have parts already: the bärsärk has its three hamnar and the huskarl its stag (D-1205), and whoever holds a shield, two weapons, a two-handed weapon, a bow or a staff has the clips for it. There is no polearm in the catalog, no spell, no pet and no stealth.

## Niklas's list

2026-12-25: "Melee classes are the tank (s/s or dw or 2h/polearm), light tank. Caster with and without pet. Cleric/priest. Archer or assassin. DAoC has a good setup."

## How the original sets it up

A character of the first years began in one of a few base classes and became a class at level 5, with its trainer and for good ([guide][ng]); since 2008 the class is chosen at creation ([1.93][vk]). Each realm fills the same seven places, each in its own way:

| Place           | Midgard (base)                    | Albion              | Hibernia           | How the realms differ                                      |
| --------------- | --------------------------------- | ------------------- | ------------------ | ---------------------------------------------------------- |
| Tank            | Warrior (Viking)                  | Armsman             | Hero               | Only the Armsman has a polearm, only the Hero its spear    |
| Light tank      | Berserker, Savage (Viking)        | Mercenary           | Blademaster        | A rage, claws, dirty tricks, a third blade                 |
| Mage            | Runemaster (Mystic)               | Wizard              | Eldritch           | Bolts from farthest away, fire, area damage                |
| Mage with a pet | Spiritmaster, Bonedancer (Mystic) | Cabalist, Theurgist | Enchanter, Animist | One lasting pet, a troop, a short-lived swarm, turrets     |
| Priest          | Healer, Shaman (Seer)             | Cleric              | Druid              | Midgard splits healing from strengthening; the Druid's pet |
| Archer          | Hunter (Rogue)                    | Scout               | Ranger             | A wolf, a shield, two weapons                              |
| Assassin        | Shadowblade (Rogue)               | Infiltrator         | Nightshade         | A two-handed opening, most skill points, damage spells     |

Between them stand the hybrids (thane, skald, paladin, champion, warden, bard and others), which join two places and are best at neither.

What makes the places work together, from the maker's pages unless marked:

- **The tank** has the heaviest armor, the large shield, and abilities for others: _guard_ blocks blows aimed at a friend, _intercept_ takes one with the body. A shield blocks as many attackers as its size, one to three, over 180°, at most 60% of the time ([grab bag, 2020][g20]). Its _Slam_ stuns for 9 s ([warrior][wl]). It carries both: the usual armsman of the players trains the polearm to 50 and the shield to 42 and changes between them ([players][ar]).
- **The light tank** has lighter armor, evasion and two weapons. Two weapons are the answer to a shield: they get through a quarter of block and evade, and through none of parry ([grab bag, 2021][g21]). _Charge_ belongs to the light tanks ([1.121][p121]). **In no realm does a heavy tank fight with two weapons** ([style library][sl]).
- **The casters** wear cloth. A blow stops a cast and forbids the next for 3 s ([grab bag, 2008][g08]), unless the cast is more than half done ([grab bag, 2017][g17]). _Quick Cast_ gives one spell that nothing interrupts ([players][ng2]).
- **A lasting pet** is up to 88% of its master's level and stays until it falls or is sent away ([spiritmaster][sm]). It is aggressive, defensive or passive, and is told whom to attack ([basics][bb]).
- **The priest** has no weapon line at all and one training point a level where a tank has two.
- **The archer and the assassin** hide. The archer's hardest shot comes only from hiding ([1.88][a88]). The assassin opens with a blow that only one unseen can strike, then works with poisons ([infiltrator][il]).

**Changing one's mind.** At first never; from 2002 one line at levels 20 and 40, later the whole at the promotion and by a stone from a dragon ([players][rs]); today the whole once a week for nothing ([1.127][p127]).

**Less certain.** The maker's class library is undated and partly older than its 2016 patch. The players' pages describe fan servers. Shield sizes are not found for the berserker, hero and blademaster.

## Recommendation

### Four base classes, seven classes

| Base   | Class      | Attributes    | Health value | Points a level | Armor    | Costs | Role in a group (D-198)                |
| ------ | ---------- | ------------- | ------------ | -------------- | -------- | ----- | -------------------------------------- |
| Melee  | Tank       | Str, Con, Dex | 22           | 2              | Heaviest | Vigor | Tank                                   |
| Melee  | Light tank | Str, Dex, Con | 22           | 2              | Leather  | Vigor | Damage; a tank for a short while       |
| Caster | Mage       | Int, Dex, Qui | 14           | 1              | Cloth    | Mana  | Damage, control                        |
| Caster | Summoner   | Int, Dex, Qui | 14           | 1              | Cloth    | Mana  | Damage; its pet a tank for want of one |
| Priest | Priest     | Pie, Con, Str | 18           | 1              | Mail     | Mana  | Healer                                 |
| Rogue  | Archer     | Dex, Qui, Str | 18           | 2              | Leather  | Vigor | Damage                                 |
| Rogue  | Assassin   | Dex, Qui, Str | 19           | 2.8            | Leather  | Vigor | Damage                                 |

The attributes, health values and points are the original's: warrior, berserker, eldritch and enchanter (whose magic goes by intelligence, as P-057 has it), healer, hunter, and shadowblade as it is since 2016. Health follows P-057's formula, so with equal constitution a mage's life grows about two thirds as fast as a tank's.

### A class is a base, some lines and one thing nobody else does

A line is a skill that training points raise, with styles or spells at set ranks. The points never fill every line, so two tanks differ by where theirs went. The one thing is what a player would name if asked what the class does.

| Class      | Lines                                                 | Its one thing                                |
| ---------- | ----------------------------------------------------- | -------------------------------------------- |
| Tank       | Shield, two-handed (with polearms), one-handed, parry | Guards a friend; a shield blow that stuns    |
| Light tank | Two weapons, one-handed, evasion                      | The rage in a hamn (the bärsärk)             |
| Mage       | Bolts, bursts, binding                                | The longest reach and the hardest single hit |
| Summoner   | The pet, its mending, binding                         | A lasting companion, told what to do         |
| Priest     | Healing, strengthening, wards                         | Heals a whole group; raises the fallen       |
| Archer     | Bow, stealth, one-handed                              | The shot from hiding                         |
| Assassin   | Hidden strike, two weapons, poisons, stealth          | The opening blow, and getting away           |

**Spells fit without a list of their own.** P-030 generates spells from a school and a form: bolt, burst, ward, mend, snare, summon, step. A class gets forms, and the world gives the schools. The mage has bolt, burst, snare and step; the summoner has summon, mend, snare and a draining of life (D-1209); the priest has mend, ward and strengthening. A mage of a fire people and one of a frost people are then the same class with different magic, and the summoner's companion is a being of its school.

**The light tank is a place, and the bärsärk its first class.** Later cultures may fill the same place otherwise, as the original's realms do, and the same holds for every row. The simulation counts places (P-027's strata), so a new class in a place changes none of its numbers.

### What every class rests on, to be built with it

- Block, parry and evade by chance, with the original's caps (60%, 50%, 50%) and arcs. They give the tank its worth, two weapons their answer to it, and positions a meaning.
- Interruption: 3 s without a cast, the grace of a cast half done, and one quick cast.
- Stuns, and what makes one immune afterwards. The boar's charge already ignores them (WP-2.170).
- Whom a foe attacks, and how a tank draws it: today a group keeps to the one it saw first.
- Hiding, against the sight that every foe already has by day and by night.
- Pets with three stances, on the foes' own movement.

### The order

D-053's trinity first, since a group needs it and the population prototype counts it: tank, priest, mage. The bärsärk goes beside the tank, for most of it exists by then. Then the summoner, on the foes' code; the archer, whose bow and clips are there, together with hiding; and the assassin last, since it is made of hiding.

## Five questions, settled

Niklas agreed with every recommendation below on 2026-12-25.

1. **Two weapons for the tank** (D-1148). Niklas's list gives the tank sword and shield, two weapons, or a two-handed weapon. The original keeps two weapons for the light tank. (a) As the original. (b) The tank may train them too, as far as two thirds of its level. (c) In full. **Recommended: (a)**, since two weapons are what the light tank is for; with (c) the tank would have its damage under the heavier armor.
2. **When the class is chosen, and the hamn** (D-1149). (a) At creation, as the original today. (b) A base class first and the class at level 5, as the original at first. **Recommended: (b)**, which the design's Section 12 already says; four choices at the start are easier than seven, and level 5 becomes an event with a trainer. The hamn is chosen in the same visit, for the original's berserker has its rage from level 5.
3. **What a respec costs** (D-1150). (a) As the original at first: one line at set levels, everything by a rare find. (b) As today: everything, for nothing, once a week. **Recommended: (b)**, at a trainer in a town, with seven days of the world between; it is the player's own game, and nobody needs protection from a change of mind.
4. **The names** (D-1151). The bärsärk has set the manner: Norse and Swedish words. **Proposed:** _huskarl_ (tank), _bärsärk_ (light tank), _galdrare_ (mage, from galder, the sung spell), _sejdare_ (summoner, from sejd, the calling of spirits), _gode_ (priest; gydja for a woman), _bågskytt_ (archer), _lönnmördare_ (assassin); the base classes _kämpe_, _trollkunnig_, _läkekunnig_ and _smygare_. The priest serves the world's own generated faiths; no god of the myths is named (D-974). _Since D-1212 the mage is the runristare, the summoner the besvärjare and the priest the helare._
5. **Charisma and empathy** (D-1152). No class of the seven lives by them; in the original they are the skald's and the bard's, and the druid's. **Recommended:** keep all eight attributes, and add two classes later, a skald (songs, speed for a group) and a priest of nature with an animal, as the first hybrids.

## Decision

2026-11-26, Niklas: a classic trinity to start, with Dark Age of Camelot as the inspiration. Decision log D-053.

2026-12-24, Niklas: the attributes and the rules follow Dark Age of Camelot. Decision log D-1037; the rules and what is open are in P-057. The bärsärk is a class of the player's, out of the melee base class (D-1031), and its hamn a path that may be changed (D-1035).

2026-12-25, Niklas: tank, light tank, caster with and without a pet, priest, archer, assassin, after the original's setup. Decision log D-1147. The same day, to the five questions: "Agree with your recommendations for the classes" (D-1148 to D-1152).

[ng]: https://camelot.allakhazam.com/Newbie_Guide.html
[ng2]: https://varnarok.games/dark-age-of-camelot/guides/the-road-to-level-50-a-beginners-survival-guide-to-dark-age-of-camelot
[vk]: https://camelot.allakhazam.com/db/class/18
[g20]: https://www.darkageofcamelot.com/2020/10/23/friday-grab-bag-10232020/
[g21]: https://www.darkageofcamelot.com/2021/02/19/friday-grab-bag-02192021/
[g08]: https://www.darkageofcamelot.com/grab-bag-october-3-2008/
[g17]: https://www.darkageofcamelot.com/2017/04/21/friday-grab-bag-04212017/
[wl]: https://www.darkageofcamelot.com/class-library-warrior/
[ar]: https://varnarok.games/dark-age-of-camelot/class-profiles/armsman
[p121]: https://www.darkageofcamelot.com/1121-live-patch-notes/
[sl]: https://www.darkageofcamelot.com/style-library/
[sm]: https://www.darkageofcamelot.com/class-library-spiritmaster/
[bb]: https://www.darkageofcamelot.com/index.php/beginners-guide-combat-basics/
[a88]: https://camelot.allakhazam.com/story.html?story=9050
[il]: https://www.darkageofcamelot.com/class-library-infiltrator/
[rs]: https://www.uthgard.net/forum/viewtopic.php?f=15&t=36297
[p127]: https://www.darkageofcamelot.com/?p=2768
