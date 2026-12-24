# P-057: Attributes, swings and damage after Dark Age of Camelot

Status: open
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

## What the sources give

Players measured these rules; few come from the maker. The pages were read through a search engine's extracts, since this session cannot open them, so each number needs a second look before it is called the original's.

| Rule                     | The original                                                                                                                         | Source                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------- |
| Swing                    | speed × (1 − (quickness − 50) / 500) × (1 − haste), never under 1.5 s; quickness counts to 250. Another source has 60 in place of 50 | [Melee damage][md], [Uthgard][ut]   |
| Damage of a blow         | weapon damage a second × speed × (1 + (speed − 2) × 0.03), then weapon skill against armor                                           | [Weapon skill][ws]                  |
| Spread                   | untrained 25 to 125% of it; trained to two thirds of one's level 75 to 125%; fully trained higher, sources differ                    | [Variance][va]                      |
| Two weapons              | an axe in the left hand strikes with every swing; each hand does 0.625 + 0.0034 × training of its damage; the speeds are averaged    | [Left Axe][la]                      |
| Evade                    | 5% a rank, and 0.05% for each point the mean of dexterity and quickness is over 50                                                   | [Evade][ev]                         |
| Parry                    | 5%, 0.5% a point of training, 0.05% a point of dexterity over 50                                                                     | [Parry][pa]                         |
| Casting time             | × (1 − (dexterity − 60) / 600), never under 40%                                                                                      | [Casting][ca]                       |
| Health                   | 20 + level × the class's factor × constitution / 250                                                                                 | [Hit points][hp]                    |
| Creation                 | a people's own values and 30 points; over 10 in one attribute a point costs two                                                      | [Beginner's guide][bg] (the maker)  |
| Specialization           | 1 to 2.5 points a level × the level, by class; rank n costs n points                                                                 | [Specialization][sp]                |
| Base class               | chosen at the start, the class proper at level 5 (since removed)                                                                     | [Classes][cl]                       |
| Respec                   | by a stone; one line or all                                                                                                          | [Patch 1.52][re]                    |
| The berserker's own rage | every hit a critical one, all evading, parrying and blocking lost, 30 s, 7 minutes between                                           | [Class library][be], [Uthgard][be2] |

**Not found:** how fast attributes rise. From memory, and unconfirmed: a class's first attribute rises at every level from the sixth, its second at every other, its third at every third. The class library names strength, dexterity and constitution for the berserker.

## Options

**A. The original's formulas, with our numbers.** The rules above, with speeds, factors and peoples of our own.
**B. Only the swing and the attributes' names.** The rest is designed anew in phase 5.
**C. The original's numbers too.** They are balanced for 50 levels, three realms and groups of players, and Nornir has 100 levels and one player.

## Recommendation

A, in two steps.

### Seven attributes

| Attribute    | Feeds                                                           |
| ------------ | --------------------------------------------------------------- |
| Strength     | Damage of melee weapons                                         |
| Constitution | Health                                                          |
| Dexterity    | Casting time; parry, block and evade; damage of bows            |
| Quickness    | Swing time; evade                                               |
| Intelligence | Mana and damage of the mage's spells                            |
| Wisdom       | Mana and strength of the priest's spells (the original's piety) |
| Empathy      | Mana and strength of nature's spells and of beasts' bonds       |

Charisma is left out: in the original it feeds little beyond one class's songs.

Every people has the same sum, 420, so that none is better, only better at something:

| People   | Str | Con | Dex | Qui | Int | Wis | Emp |
| -------- | --- | --- | --- | --- | --- | --- | --- |
| Människa | 60  | 60  | 60  | 60  | 60  | 60  | 60  |
| Dvärg    | 60  | 80  | 50  | 50  | 60  | 70  | 50  |
| Alv      | 45  | 45  | 75  | 80  | 70  | 50  | 55  |
| Troll    | 95  | 80  | 40  | 35  | 45  | 55  | 70  |
| Vätte    | 40  | 50  | 80  | 75  | 65  | 55  | 55  |

### The swing, and slower weapons

The original's formula, with 50 as the plain quickness and 1.5 s as the floor for everybody. Weapons get speeds of 2.4 s (a dagger) to 5.5 s (a maul). The damage a second stays what it is, so a fight lasts as long as today, in fewer and heavier blows.

**Bear and wolf** then need no rule of their own. The rage gives a third of haste, the bear critical hits of 1.5 times, the wolf a second third of haste. Damage of the wolf over a rage against the bear's:

| Weapon speed | Människa | Alv  | Troll | In a människa's rage, bear and wolf swing every |
| ------------ | -------- | ---- | ----- | ----------------------------------------------- |
| 2.4 s        | 0.70     | 0.67 | 0.73  | 1.57 s and 1.50 s                               |
| 3.0 s        | 0.87     | 0.84 | 0.92  | 1.96 s and 1.50 s                               |
| 3.6 s        | 1.05     | 1.00 | 1.10  | 2.35 s and 1.50 s                               |
| 4.2 s        | 1.22     | 1.17 | 1.28  | 2.74 s and 1.50 s                               |
| 5.0 s        | 1.33     | 1.33 | 1.33  | 3.27 s and 1.63 s                               |

At 3.6 s the two are equal. A bear wants quick weapons and a wolf slow ones, which gives the path a choice of gear. An ulvhedin therefore carries heavy one-handed weapons, no daggers.

### Styles go with the swing

In the original a style is the next swing: the player chooses it, and it lands with the weapon. Today ours fire at once beside the swing. **Recommended:** one style is held ready and goes with the next swing, costs vigor, and does more damage with a slow weapon; one that needs another before it, or a place beside or behind the target, does more. Spells and shouts keep the global cooldown of D-054. This changes D-054 for melee, and with it the feel of every fight.

### What waits for phase 5

Training and its spread, evade, parry and block by chance, armor, magic, and the classes: a base class at the start, the class proper at level 5, points in lines, and a respec of one line or all, by which a bärsärk also changes its hamn (D-1035). In a shape the bärsärk then loses all evading, parrying and blocking, in place of today's 1.5 times the damage taken. Stepping out of a blow stays beside them: it is the player's own skill.

### In the design document

Section 12 says "one mana bar". Vigor for styles beside mana for spells needs a sentence there, as do the seven attributes. Both wait for Niklas's word.

## Decision

Niklas, 2026-12-24: the original's rules are to be followed (D-1037).

**Open:**

1. The seven attributes, with wisdom for piety and without charisma. Recommended: yes.
2. Slower weapons and the floor of 1.5 s now, as a package before the boar. Recommended: yes.
3. Styles that go with the swing, against D-054's cooldown. Recommended: yes, tried on the proving ground behind a switch before it is settled.
4. Vigor for styles beside mana for spells. Recommended: yes.

[md]: https://camelotherald.fandom.com/wiki/Melee_Damage
[ut]: https://www.uthgard.net/forum/viewtopic.php?p=446193
[ws]: https://talsyra.tripod.com/daocmechanics/weaponskill_mechanics.html
[va]: https://talsyra.tripod.com/daocmechanics/damage_variance.html
[la]: https://talsyra.tripod.com/daocmechanics/la_cd_dw_mechanics.html
[ev]: https://camelotherald.fandom.com/wiki/Evade
[pa]: https://camelotherald.fandom.com/wiki/Parry
[ca]: https://daoctools.net/calculators/cast-speed
[hp]: https://varnarok.games/dark-age-of-camelot/resources/class-hit-point-table
[bg]: https://www.darkageofcamelot.com/beginners-guide-creating-your-character/
[sp]: https://camelotherald.fandom.com/wiki/Specialization_Points
[cl]: https://camelotherald.fandom.com/wiki/Class
[re]: https://camelotherald.fandom.com/wiki/Patch_Notes:_Version_1.52
[be]: https://www.darkageofcamelot.com/class-library-berserker/
[be2]: https://www.uthgard.net/forum/viewtopic.php?f=114&t=37413
