# P-057: Attributes, swings and damage after Dark Age of Camelot

Status: in build order (WP-2.172, WP-2.173; attributes, classes and training wait for phase 5)
Date: 2026-12-24
Origin: Niklas, 2026-12-24: "DAoC has a ruleset we should follow. Swing speed, str/dex/qui/con/wis/emp/int, etc" (D-1037)
Phase: 2 (the swing and the damage of a blow), 5 (attributes, classes, specialization)

## Question

Which of that game's rules does Nornir take, with which numbers, and what must the slice's combat change now? The answer fills in P-003 (classes and abilities) and P-004 (combat rules).

## What the code has today

- **No attributes.** A fighter has health, a swing (interval, least and most damage, wind-up) and multipliers (`dealt`, `taken`, `haste`, `critical`).
- **Haste without a floor.** An interval is divided by `haste`. A raging alv strikes every 1.07 s and would strike every 0.71 s as a wolf.
- **Fast weapons.** The player swings every 2.4 s; the foes every 1.6 to 3.4 s. Damage does not depend on the weapon's speed.
- **Abilities beside the swing.** Strike and Hamstring cut fire at once on a global cooldown of 1.5 s (D-054) and cost vigor.
- **No defense by chance.** Nobody evades, parries or blocks by the rules; a blow is escaped by stepping out of it during its wind-up (D-716).

## The original's rules

Read on 2026-12-24 from players' sites and the maker's own guide. Most were measured by players of the live game; none was published by the maker as a formula. Where two sources differ, both are named.

**Attributes.** Eight: strength, constitution, dexterity, quickness, intelligence, piety, empathy, charisma. A people starts at 60 in most ([starting values][ss]); 30 points are free at creation, and over 10 in one attribute a point costs two ([guide][bg]). Over 50 levels a class's first attribute gains 45, its second 23 and its third 15 ([berserker][zb], [warrior][zw]): one a level from the sixth on, one every other, one every third.

**The swing** ([damage][dm], [calculator][cs]):

> swing = speed × (1 − (min(250, quickness) − 50) / 500) × (1 − haste − celerity), never under 1.5 s

An older source for a private server has 60 in place of 50 ([Uthgard][u4]).

**A blow** ([damage][dm]):

> weapon = damage a second × speed × (0.94 + 0.03 × speed) × (1.1 + 0.005 × training, two-handed weapons only)
>
> modifier = level × class factor / 10 × (1 + 0.01 × attribute / 2) × spread / armor × (1 − absorption) × (1 − resistance), at most 3
>
> spread = 0.75 + 0.5 × min(enemy's level + 1, training − 1) / (enemy's level + 1) + a random part up to 0.5
>
> blow = weapon × modifier

Haste is in none of these: a hasted fighter strikes as hard, more often. The attribute is strength for axes, hammers and swords, half strength and half dexterity for spears and thrusting blades, dexterity for bows and staves ([weapons][wd]).

**A style** ([damage][dm]):

> style = (base + (training − the style's level) × growth) × **swing** × modifier / 10, on top of the blow

It takes the swing as it is after haste. So haste makes a style come more often and add less each time, and its gain a second is the same.

**Two weapons.** The left axe strikes with every swing; each hand does 62.5% + 0.34% a point of training ([Uthgard][la]), later changed to 77.3% + 0.33% for the main hand and 50% + 0.5% for the other ([Uthgard][la2]). When both strike, the next swing waits the mean of their speeds.

**Defense.** Evade 5% a rank and 1% for every 40 points of dexterity and quickness over 100 together; one player's 58,000 logged swings show low ranks get only a part of the second ([Uthgard][ev]). Parry and block 1% for every 20 points of dexterity ([weapons][wd]), and by training.

**Magic** ([casting][ca], [spells][nk]). Casting time × (1 − (dexterity − 60) / 600), never under 40%. Damage × (1 + the caster's attribute / 200).

**Health** ([hit points][hp]). 20 + level × class value × constitution / 250; the value is 14 for a mage, 18 for a healer, 19 for a paladin or skald, 22 for a warrior or berserker.

**The berserker's rage.** Every hit a critical one, all parrying and evading lost ([the maker][be], [berserker][zb]); 30 s, 7 minutes from use to use ([Uthgard][bk]). A dwarf turns into a smaller bear than the others, as our dvärg does.

**Not read:** the Camelot Herald wiki and two sites on mechanics refuse a program or did not answer. The points of training a level (1 to 2.5 by class) and what a rank costs (rank n costs n points) come from search extracts alone, as does an older rule by which an untrained fighter's worst blow falls to 25%.

## Nornir's rules

The formulas are taken as they are. Numbers are borrowed where they fit (Niklas: "I'm fine with borrowing from it"); names, texts, styles and spells are our own.

### Nine attributes

| Attribute    | Feeds                                                                |
| ------------ | -------------------------------------------------------------------- |
| Strength     | Damage with axes, swords, hammers                                    |
| Constitution | Health                                                               |
| Dexterity    | Parry, block, evade; casting time; damage with bows, staves, spears  |
| Quickness    | Swing time; evade                                                    |
| Intelligence | Mana and damage of a mage's spells                                   |
| Piety        | Mana and strength of a priest's prayers                              |
| Empathy      | Mana and strength of nature's spells and the bond with beasts        |
| Charisma     | Strength of songs and shouts                                         |
| Wisdom       | Resisting hostile spells; how fast mana comes back, for every caster |

The original has no wisdom and lets no attribute resist a spell, so wisdom fills that place and takes none from piety.

Peoples start with the original's values where it has the same kind of people:

| People   | Str | Con | Dex | Qui | Int | Pie | Emp | Cha | Wis | After  |
| -------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ------ |
| Människa | 60  | 60  | 60  | 60  | 60  | 60  | 60  | 60  | 60  | briton |
| Dvärg    | 60  | 80  | 50  | 50  | 60  | 60  | 60  | 60  | 60  | dwarf  |
| Alv      | 40  | 40  | 75  | 75  | 70  | 60  | 60  | 60  | 60  | elf    |
| Troll    | 100 | 70  | 35  | 35  | 60  | 60  | 60  | 60  | 60  | troll  |
| Vätte    | 50  | 50  | 70  | 70  | 60  | 60  | 60  | 60  | 60  | kobold |

Every row adds up to 540. The bärsärk's attributes are strength, dexterity and constitution, in this order. Nornir has 100 levels where the original has 50, so growth over all levels needs its own look in phase 5.

### The swing, and slower weapons

Weapons get speeds of 2.4 s (a dagger) to 5.5 s (a maul), and the floor is 1.5 s for everybody. The damage a second stays as it is: the player's 22 every 2.4 s becomes about 34 every 3.6 s. A fight lasts as long as today, in fewer and heavier blows.

**Bear and wolf** need no rule of their own beyond their gifts. The rage gives a third of haste; the bear's hits are critical at 1.5 times; the wolf has a second third of haste. The wolf's damage over a rage as a share of the bear's, for a människa:

| Weapon speed | Bear's swing | Wolf's swing | Plain blows | With a middling style on every swing | With a strong one |
| ------------ | ------------ | ------------ | ----------- | ------------------------------------ | ----------------- |
| 2.4 s        | 1.57 s       | 1.50 s       | 0.70        | 0.69                                 | 0.69              |
| 3.0 s        | 1.96 s       | 1.50 s       | 0.87        | 0.82                                 | 0.79              |
| 3.6 s        | 2.35 s       | 1.50 s       | 1.05        | 0.96                                 | 0.90              |
| 4.2 s        | 2.74 s       | 1.50 s       | 1.22        | 1.09                                 | 1.01              |
| 5.0 s        | 3.27 s       | 1.63 s       | 1.33        | 1.18                                 | 1.08              |

("Middling" adds half of the weapon's damage a second, "strong" all of it.) The bear wants quick weapons, the wolf slow ones, and they are equal between 3.6 and 4.2 s. A path thus asks for its own gear. An ulvhedin carries heavy one-handed weapons and no dagger.

### Styles go with the swing

A style is chosen ahead and goes with the next swing, costs vigor, and adds its damage by the formula above, so that a slow weapon makes more of it. Later styles ask for another before them, or a place beside or behind the target. Spells, shouts and Second wind keep the global cooldown of D-054. It is built behind a switch on the proving ground and settled after Niklas has played both.

### Vigor and mana

Styles cost vigor, spells cost mana. Everyone has vigor; only those who cast have mana. This amends D-200, whose point stands: magic taints nobody.

### What waits for phase 5

Training and its spread, evade, parry and block by chance, armor and absorption, magic, creation with its 30 points, and the classes: a base class at the start and the class proper from level 5, points in lines, a respec of one line or all, by which a bärsärk also changes its hamn (D-1035). In a shape it then loses all parrying, blocking and evading, in place of today's 1.5 times the damage taken. Stepping out of a blow stays beside them: that is the player's own skill.

## Packages

1. **WP-2.172, the swing's rules**, after the wolf and before the boar: attributes as data for the five peoples, the formulas for swing and blow, weapon speeds, the floor, two weapons; every foe and the player moved to them.
2. **WP-2.173, styles with the swing**, behind a switch.

## Decision

Niklas, 2026-12-24: the original's rules are to be followed (D-1037). "Add piety and charisma. Please look up the DAoC ruleset. I'm fine with borrowing from it. I agree with your recommendations" (D-1038): nine attributes, slower weapons with the floor now, styles with the swing tried behind a switch, vigor beside mana.

**Ours, to look at in review:** what wisdom does, and the peoples' values.

[ss]: https://camelot.allakhazam.com/Start_Stats.html
[bg]: https://www.darkageofcamelot.com/beginners-guide-creating-your-character/
[zb]: https://varnarok.games/dark-age-of-camelot/class-profiles/berserker
[zw]: https://varnarok.games/dark-age-of-camelot/class-profiles/warrior
[dm]: https://varnarok.games/dark-age-of-camelot/resources/class-damage-potential
[cs]: https://daoctools.net/calculators/swing-speed
[u4]: https://www.uthgard.net/forum/viewtopic.php?p=399577
[wd]: https://varnarok.games/dark-age-of-camelot/resources/weapon-damage-stat-dependencies
[la]: https://www.uthgard.net/forum/viewtopic.php?f=120&t=42501
[la2]: https://www.uthgard.net/forum/viewtopic.php?f=61&t=14549
[ev]: https://www.uthgard.net/forum/viewtopic.php?f=15&t=25395
[ca]: https://daoctools.net/calculators/cast-speed
[nk]: https://daoctools.net/calculators/nuke-damage
[hp]: https://varnarok.games/dark-age-of-camelot/resources/class-hit-point-table
[be]: https://www.darkageofcamelot.com/class-library-berserker/
[bk]: https://www.uthgard.net/forum/viewtopic.php?f=114&t=37413
