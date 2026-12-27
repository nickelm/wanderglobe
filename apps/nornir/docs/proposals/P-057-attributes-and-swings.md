# P-057: Attributes, swings and damage after Dark Age of Camelot

Status: in build order (WP-2.172, done, and WP-2.173, in review since 2026-12-25; attributes, classes and training wait for phase 5)
Date: 2026-12-24
Origin: Niklas, 2026-12-24: "DAoC has a ruleset we should follow. Swing speed, str/dex/qui/con/wis/emp/int, etc" (D-1037)
Phase: 2 (the swing and the damage of a blow), 5 (attributes, classes, specialization)

## Question

Which of that game's rules does Nornir take, with which numbers, and what must the slice's combat change now? The answer fills in P-003 (classes and abilities) and P-004 (combat rules).

## What the code had

As it was on 2026-12-24, before WP-2.172:

- **No attributes.** A fighter has health, a swing (interval, least and most damage, wind-up) and multipliers (`dealt`, `taken`, `haste`, `critical`).
- **Haste without a floor.** An interval is divided by `haste`. A raging alv strikes every 1.07 s and would strike every 0.71 s as a wolf.
- **Fast weapons.** The player swings every 2.4 s; the foes every 1.6 to 3.4 s. Damage does not depend on the weapon's speed.
- **Abilities beside the swing.** Strike and Hamstring cut fire at once on a global cooldown of 1.5 s (D-054) and cost vigor.
- **No defense by chance.** Nobody evades, parries or blocks by the rules; a blow was escaped by stepping out of it during its wind-up (D-716), which D-1066 ended on 2026-12-25.

## What the code has now

Since WP-2.172 (2026-12-25):

- **The rules** as headless functions (`src/game/rules/`), with their numbers in one table: the eight attributes and the five peoples' starting values, the swing with its floor of 1.5 s, the blow, two weapons, the critical hit, and the account of what makes a swing (`explainSwing`).
- **Everyone fights by them.** The player's swing is that of the weapon and the people of its character, and changes with either in the middle of a fight; each foe's is that of the weapon it was drawn with. Haste shortens a swing and leaves its blow alone.
- **A rage** gives critical hits in every shape, the bear's a blow 1.5 times as heavy and the wolf's a third of haste (D-1040).
- **The interface.** The player's frame has the swing, the blow and what makes them; a line over the bar fills until the next swing.
- **Blows land.** One that was begun in reach lands wherever its target goes (D-1066): dodging is no more manual than the swing is. The player and the foes with weapons begin a blow from equally far, 3.5 m.
- **Styles with the swing** as a second rule beside the global cooldown's (`Combat.styles`, WP-2.173, D-1067), off by default: the row _Styles_ of the proving ground's panel or `?styles=swing`. A held style lights its button and the line of the swing in the color of its trace, and its hit is one number with the style's part under it. What it adds and what it costs both go by the swing after haste (D-1068).
- **Not yet:** training, armor, health by constitution, defense by chance and magic (phase 5). They stand at their plain values.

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

Since WP-2.215 the spread is the one the maker itself gives by training ([March 2008](https://www.darkageofcamelot.com/grab-bag-march-28-2008/); D-1284).

Haste is in none of these: a hasted fighter strikes as hard, more often. The attribute is strength for axes, hammers and swords, half strength and half dexterity for spears and thrusting blades, dexterity for bows and staves ([weapons][wd]).

**A style** ([damage][dm]):

> style = (base + (training − the style's level) × growth) × **swing** × modifier / 10, on top of the blow

It takes the swing as it is after haste. So haste makes a style come more often and add less each time, and its gain a second is the same.

**Two weapons.** The left axe strikes with every swing; each hand does 62.5% + 0.34% a point of training ([Uthgard][la]), later changed to 77.3% + 0.33% for the main hand and 50% + 0.5% for the other ([Uthgard][la2]). When both strike, the next swing waits the mean of their speeds.

**Defense.** Evade 5% a rank and 1% for every 40 points of dexterity and quickness over 100 together; one player's 58,000 logged swings show low ranks get only a part of the second ([Uthgard][ev]). Parry and block 1% for every 20 points of dexterity ([weapons][wd]), and by training.

**Magic** ([casting][ca], [spells][nk]). Casting time × (1 − (dexterity − 60) / 600), never under 40%. Damage × (1 + the caster's attribute / 200).

**Health** ([hit points][hp]). 20 + level × class value × (150 + constitution) / 250 (put right by D-1239, for the page leaves the 150 out); the value is 14 for a mage, 18 for a healer, 19 for a paladin or skald, 22 for a warrior or berserker.

**The berserker's rage.** Every hit a critical one, all parrying and evading lost ([the maker][be], [berserker][zb]); 30 s, 7 minutes from use to use ([Uthgard][bk]). A dwarf turns into a smaller bear than the others, as our dvärg does.

**Not read:** the Camelot Herald wiki and two sites on mechanics refuse a program or did not answer. The points of training a level (1 to 2.5 by class) and what a rank costs (rank n costs n points) come from search extracts alone, as does an older rule by which an untrained fighter's worst blow falls to 25%.

## Nornir's rules

The formulas are taken as they are. Numbers are borrowed where they fit (Niklas: "I'm fine with borrowing from it"); names, texts, styles and spells are our own.

### Eight attributes, the original's

| Attribute    | Feeds                                                               |
| ------------ | ------------------------------------------------------------------- |
| Strength     | Damage with axes, swords, hammers                                   |
| Constitution | Health                                                              |
| Dexterity    | Parry, block, evade; casting time; damage with bows, staves, spears |
| Quickness    | Swing time; evade                                                   |
| Intelligence | Mana and damage of a mage's spells                                  |
| Piety        | Mana and strength of a priest's prayers                             |
| Empathy      | Mana and strength of nature's spells and the bond with beasts       |
| Charisma     | Strength of songs and shouts                                        |

Peoples start with the original's values where it has the same kind of people:

| People   | Str | Con | Dex | Qui | Int | Pie | Emp | Cha | After  |
| -------- | --- | --- | --- | --- | --- | --- | --- | --- | ------ |
| Människa | 60  | 60  | 60  | 60  | 60  | 60  | 60  | 60  | briton |
| Dvärg    | 60  | 80  | 50  | 50  | 60  | 60  | 60  | 60  | dwarf  |
| Alv      | 40  | 40  | 75  | 75  | 70  | 60  | 60  | 60  | elf    |
| Troll    | 100 | 70  | 35  | 35  | 60  | 60  | 60  | 60  | troll  |
| Vätte    | 50  | 50  | 70  | 70  | 60  | 60  | 60  | 60  | kobold |

Every row adds up to 480. The bärsärk's attributes are strength, dexterity and constitution, in this order. Nornir has the original's 50 levels (D-1240).

### The swing, and slower weapons

Weapons get speeds of 2.4 s (a dagger) to 5.5 s (a maul), and the floor is 1.5 s for everybody. The damage a second stays as it is: the player's 22 every 2.4 s becomes about 34 every 3.6 s. A fight lasts as long as today, in fewer and heavier blows.

**Bear and wolf** (D-1040). Every hit of a rage is a critical one, which adds a draw of 10% to 100% of the blow as the original's does, whichever the shape, and the rage has no haste of its own, as in the original. The bear's base blow does 1.5 times its damage. The wolf has a third of haste, so it swings 1.5 times as often. A style's own part is raised by neither, so the two are equal for every weapon:

| Weapon speed | Bear's swing | Wolf's swing | Wolf's damage over a rage, of the bear's |
| ------------ | ------------ | ------------ | ---------------------------------------- |
| 2.4 s        | 2.35 s       | 1.57 s       | 1.00                                     |
| 3.6 s        | 3.53 s       | 2.35 s       | 1.00                                     |
| 5.0 s        | 4.90 s       | 3.27 s       | 1.00                                     |

(For a människa, with styles or without.) A style with the swing costs vigor in proportion to the swing after haste (D-1068), so the wolf pays for its more frequent styles as easily as the bear for its own. Only a weapon whose calm swing is under 2.25 s brings the wolf to the floor. More haste from songs or gear would bring it there sooner, and then heavy weapons suit the wolf better.

### Styles go with the swing

A style is chosen ahead and goes with the next swing, costs vigor, and adds its damage by the formula above. Both go by the length of the swing: a slow weapon's style is the heavier and the dearer, a fast one's comes oftener, and a second of either adds and costs the same. Later styles ask for another before them, or a place beside or behind the target. Spells, shouts and Second wind keep the global cooldown of D-054. It is built behind a switch on the proving ground and settled after Niklas has played both.

### Vigor and mana

Styles cost vigor, spells cost mana. Everyone has vigor; only those who cast have mana. This amends D-200, whose point stands: magic taints nobody.

### What waits for phase 5

Training and its spread, evade, parry and block by chance, armor and absorption, magic, creation with its 30 points, and the classes: a base class at the start and the class proper from level 5, points in lines, a respec of one line or all, by which a bärsärk also changes its hamn (D-1035). In a shape it then loses all parrying, blocking and evading, in place of today's 1.5 times the damage taken. These chances are the only way a blow in reach comes to nothing: nobody steps out of one (D-1066).

**Built early** (WP-2.196, 2026-12-26): the chances, armor and what a shape loses are on the proving ground (P-066, part B; D-1242 to D-1246).

### Fast and slow weapons, for phase 5

**Niklas's word** (2026-12-25): "Remember that DAoC has DPS, so a slow and fast weapon have the same dmg but at different speeds. But fast is better because more hits mean that parry or evade or block has less impact. But big dmg can be good for burst."

**What holds of it now.** The weapons for one hand lie within 2% of a sword's damage a second, calm and in a rage, with a style on every swing (D-1068). A greatsword does 6 to 7% more and a maul 7 to 8% (with a _Strike_ of 13 points a second, D-1069), which is the original's own formula. The second half of his word holds since WP-2.196, which brought evade, parry and block.

**What follows, by our reckoning.** With the same chance of being avoided, a fast and a slow weapon lose the same share of their damage on average: a quarter avoided is a quarter lost with either. What differs is how evenly it falls. One avoided swing is a ninth of a dagger's 20 s and a fourth of a maul's, so the fast weapon's damage is the steadier; and a hit of the slow one is worth two and a half of the fast one's, for burst.

An example: 4,000 simulated fights of a calm människa, a _Strike_ on every swing at 10 points a second, the swings begun in the first 20 s, each avoided with a chance of a quarter.

| Weapon | Swings | A hit | If all land | Mean | Standard deviation | Of the mean | The worst and the best tenth |
| ------ | ------ | ----- | ----------- | ---- | ------------------ | ----------- | ---------------------------- |
| Dagger | 9      | 44    | 399         | 300  | 58                 | 19%         | under 220, over 369          |
| Sword  | 6      | 68    | 406         | 303  | 73                 | 24%         | under 203, over 401          |
| Maul   | 4      | 111   | 445         | 331  | 98                 | 30%         | under 210, over 457          |

_Strike_ has added 13 a second since (D-1069): every hit is then larger, and the deviation as a share of the mean, which goes by the number of swings, stays about the same.

The first swing goes at once, so each weapon has about 21 s of its damage in them, and the maul's lead in the mean is the formula's, not the avoiding's. The deviation as a share of the mean falls with the root of the number of swings: it matters in a short fight and little in a long one. If fast weapons are to be better on average too, and not only steadier, phase 5 needs a rule that says so; equal chances do not give it.

## Packages

1. **WP-2.172, the swing's rules**, after the wolf and before the boar: attributes as data for the five peoples, the formulas for swing and blow, weapon speeds, the floor, two weapons; every foe and the player moved to them.
2. **WP-2.173, styles with the swing**, behind a switch.

## Decision

Niklas, 2026-12-24: the original's rules are to be followed (D-1037). "Add piety and charisma. Please look up the DAoC ruleset. I'm fine with borrowing from it. I agree with your recommendations" (D-1038): slower weapons with the floor now, styles with the swing tried behind a switch, vigor beside mana. Every rage strikes critical hits and the bear strikes harder (D-1040).

Later the same day: "Remove wisdom since that is D&D. Just DAoC." The attributes are the original's eight.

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
