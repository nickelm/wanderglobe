# P-066: Seven classes, one design

_Since D-1390 (2026-12-29) the classes and lines have the original's names; this document keeps those it was written with: huskarl is the Warrior, bärsärk the Berserker, runristare the Runemaster, besvärjare the Spiritmaster, helare the Healer, bågskytt the Hunter, lönnmördare the Shadowblade._

Status: in build order (accepted 2026-12-25, D-1200 to D-1212; parts A to D now, the rest with phase 5)
Date: 2026-12-25
Origin: Niklas, 2026-12-25: "Stag form is good for heroes, yes. I guess we keep that. But we are a bit piecemeal with the class design. Let's be deliberate and methodical."
Phase: 5 (the classes), 2 (what the proving ground has of them already)

## Question

P-003 says which seven classes there are. What does each of them do from level 1 to 50, how do the seven differ, and in which order do we build the parts they share?

## How it became piecemeal

We built one ability at a time and asked afterward where it belonged. The bärsärk has four shapes with a gift each while the huskarl has nothing. The stag got a gift (speed) before we knew that the original has a stag, that it is the tank's, and that it gives health. P-003 has a hole that no single ability would have shown: it names nobody who can hold a crowd.

## What the code has today

The swing, the blow, two weapons, critical hits, vigor, two styles (_Strike_, _Hamstring cut_), a slow, a charge, the change of shape with its clock, and foes with sight and a leash. There are no levels, training, block, parry, evasion, spells, healing, pets or hiding. Armor has four weights: cloth, leather, mail, plate.

## The method

1. **One model for each class.** Each class has one class of Dark Age of Camelot as its model, and what the model has, ours has. Where the three realms differ, Midgard decides, since Nornir is Norse.
2. **Departures are listed.** Whatever departs from the model stands in the sheet with the decision that allows it. A departure without a decision is a mistake.
3. **One sheet, the same fields for all.** No class gets another ability before all seven sheets are full.
4. **The seven are read side by side.** Every job in a group has a class that does it best, and nobody's one thing is found twice.
5. **Shared parts are built once**, in an order that finishes a class at a time.

I read the maker's page of 24 classes for this, with every style and spell by level, and compared them by program. The numbers below are counted from those pages unless a link says otherwise. The pages are undated and partly older than the patch of July 2016.

## What the comparison shows

**A base class is a shared library.** The [Runemaster][rm] and the [Spiritmaster][sm] have two of their three base lists in common, all 56 spells at the same levels. The Warrior, Armsman and Hero have one shield line, and the archers of all three realms one bow line. The Warrior and the Berserker train the same sword, axe and hammer. So the base class is more than the first four levels: it owns the lists that its classes share, and a class adds its own on top.

**A style line has a fixed pattern.** 18 weapon lines hold 289 styles, and all of them learn a style at the same ranks: 1, 2, 4, 6, 8, 10, 12, 15, 18, 21, 25, 29, 34, 39, 44 and 50 (one line has a further one at 32).

| In a line of sixteen                    | How many   | Where                                                                |
| --------------------------------------- | ---------- | -------------------------------------------------------------------- |
| Usable at any time                      | 4 to 7     | Always the first; at rank 34 a strong plain one, in 12 of 18         |
| Draws the foe's anger, or turns it away | 1 of each  | Between ranks 6 and 18; one line lacks the second                    |
| From the side, behind or in front       | 2 to 5     | From rank 4                                                          |
| After one's own block, parry or evade   | 1 to 4     | From rank 4                                                          |
| Only after another style                | 4 to 7     | From rank 2; 15 of 18 lines end with one                             |
| Stuns                                   | 1 to 3     | 3 to 6 s before rank 34, 6 to 10 s from there; most often at rank 44 |
| Snares                                  | 1 to 4     | Nearly always from the side or behind                                |
| Bleeding, a slower swing                | about 3, 3 | Throughout                                                           |

Two lines differ in where these stand, and that is what gives a weapon its character. We can design a line by filling sixteen places, with names of our own, and a test can check that it follows the pattern.

**The two casters differ clearly.** Long bolts and bursts on the ground belong to the mages without a pet: Runemaster, Wizard and Eldritch have both, and Spiritmaster, Cabalist and Enchanter have neither. The pet casters have the pet and spells to mend and strengthen it, and two of the three drain life.

**Two lines, one line.** A level gives points equal to the level times the class's figure, and rank _n_ costs _n_ points. A figure of 2 therefore fills two lines to the top and a figure of 1 fills one, for any number of levels. The class's figure is the number of things it can be best at.

## Common rules

- **Levels.** Nornir has the original's 50 levels, and every rank and level of the original holds as it stands (D-1240, 2026-12-26; before that ours were 100 and each was doubled, D-1201). The class itself comes at 5 (D-1149), and what the model has by its level 5 comes with it.
- **Weapon lines go by weapon.** In Midgard one training in axes serves the axe in one hand and the great axe in both ([players][road]). A huskarl can then change from shield to great axe without paying twice. P-003 had lines by hands (one-handed, two-handed).
- **The spear is the polearm.** Midgard has none; its two-handed spear is the [Hunter's][hu], and Hibernia's is the Hero's. One spear line serves the huskarl and the bågskytt.

**The libraries of the four bases**

| Base        | Shared by its classes                                                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kämpe       | Sword, axe, hammer; parry                                                                                                                               |
| Trollkunnig | _Strikes_: plain damage, a curse on dexterity. _Binding_: root, one's own armor, a curse on strength                                                    |
| Läkekunnig  | (One class so far.) _Healing_: small and larger heals, cures, raising the fallen. _Strengthening_: armor, strength, dexterity, constitution of a friend |
| Smygare     | Sword and axe with openings after an evasion in place of a parry; the sword has one blow from hiding; stealth; evasion                                  |

## The seven side by side

| Class       | Model        | Points | Armor   | In the hands                           | Defends itself by           | Its one thing                          |
| ----------- | ------------ | ------ | ------- | -------------------------------------- | --------------------------- | -------------------------------------- |
| Huskarl     | Warrior      | 2      | Plate   | Weapon and large shield; or two-handed | Block, parry                | Guards a friend; the longest stun      |
| Bärsärk     | Berserker    | 2      | Leather | Two weapons; or two-handed             | Evasion, parry; none raging | The rage in its hamn                   |
| Runristare  | Runemaster   | 1      | Cloth   | Staff                                  | Distance, root, snares      | The bolt from farthest away, the burst |
| Besvärjare  | Spiritmaster | 1      | Cloth   | Staff                                  | The companion, draining     | A lasting companion of its school      |
| Helare      | Healer       | 1      | Mail    | Hammer and small shield, no styles     | Stun, instant heals         | Heals a whole group; quiets a crowd    |
| Bågskytt    | Hunter       | 2      | Leather | Bow; spear                             | Distance, the wolf, evasion | The shot from hiding                   |
| Lönnmördare | Shadowblade  | 2.8    | Leather | Two weapons; a two-handed one to open  | Evasion, hiding             | The opening blow, and poison           |

**How hard each strikes** is a table of its own in the original, which this proposal first left out ([damage][dt], D-1215): huskarl 23, bärsärk 22, bågskytt 22 with the bow and 19 with sword, axe and spear, lönnmördare 18, a mage 14 with the staff. Two with the same weapon, attributes and training strike as these numbers are to each other. A people adds its attributes and nothing else (D-1216).

Attributes and health stay as in P-003, with one correction: the Shadowblade's health value is 19 and not 18 ([table][hp]).

**Who does what in a group** (●: does it best; ○: can)

| Job                       | Huskarl | Bärsärk | Runristare | Besvärjare | Helare | Bågskytt | Lönnmördare |
| ------------------------- | ------- | ------- | ---------- | ---------- | ------ | -------- | ----------- |
| Holds a foe on itself     | ●       | ○       |            | ○ (pet)    |        | ○ (wolf) |             |
| Takes blows for a friend  | ●       | ○       |            | ○ (pet)    |        |          |             |
| Damage to one, close      | ○       | ●       |            |            |        | ○        | ○           |
| Damage to one, at once    |         |         | ○          |            |        | ○        | ●           |
| Damage to one, far        |         |         | ●          | ○          |        | ●        |             |
| Damage to many            |         |         | ●          | ○          |        | ○        |             |
| Quiets a crowd            |         |         |            | ○          | ●      |          |             |
| Roots and snares          | ○       | ○       | ●          | ○          | ○      |          | ○           |
| Stuns one                 | ●       | ○       |            | ○ (pet)    | ●      | ○        | ○           |
| Heals and raises          |         |         |            | ○          | ●      |          |             |
| Strengthens friends       |         |         | ○          |            | ●      |          |             |
| Weakens foes              | ○       | ○       | ○          | ●          | ○      |          | ○           |
| Speeds the group's travel |         |         | ●          |            |        |          |             |
| Goes unseen               |         |         |            |            |        | ○        | ●           |

Every job has a best. P-003 left the row _quiets a crowd_ empty; the Healer fills it.

## The sheets

Levels are ours; the original's stand in parentheses. "Unknown" marks what no source gave.

### Huskarl, the tank

- **Model:** Warrior. **In a group:** tank.
- **A fight:** draws the foe with the style that angers it and holds it from the front; blocks for the friend it guards; stuns; changes to the two-handed weapon when nobody needs the shield.
- **Lines:** shield; sword, axe or hammer; spear; parry. Two of them can be full: the players' usual tank has 50 in the long weapon and 42 in the shield ([Armsman][ar]).
- **Weak to:** magic, and whoever stays out of reach.

| Level                            | Comes                                                                         |
| -------------------------------- | ----------------------------------------------------------------------------- |
| 5                                | The class, mail, the spear, the shield line                                   |
| Shield 3                         | A stun of 2 s at any time; longer ones after a block, from the side or behind |
| Shield 5, 10, 15 ([players][gd]) | Guard: blocks for a friend beside it, better by rank                          |
| 10                               | The large shield: blocks three attackers                                      |
| 11, 20, 27 ([Armsman][a7])       | Protect: takes the foes' attention off a friend                               |
| 12                               | Intercept: takes the next blow meant for a friend                             |
| 15                               | Plate                                                                         |
| 15, 25, 35, 45 ([Hero][hg])      | The hjorthamn                                                                 |
| Shield 41, 42, 50                | A sweep at all around; the stun of 9 s at any time; one of 10 s after a block |

- **Departs:** the spear (Niklas's list, D-1147), plate (the Armsman's), the stag (the Hero's, D-1205).

### Bärsärk, the light tank

- **Model:** Berserker. **In a group:** damage.
- **A fight:** closes in, strikes from the side and behind with two weapons, and rages when it counts, giving up all defense for it.
- **Lines:** two weapons; sword, axe or hammer; parry. A quarter of blocks and evasions fail against two weapons ([maker][g21]).
- **Weak to:** being held at a distance; anything that strikes it in its rage.

| Level                              | Comes                                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------- |
| 5                                  | The class, two weapons, the hamn and its rage (björn, varg or galt)                         |
| 7, 13, 20 ([Berserker][b23])       | Evasion, three ranks                                                                        |
| 10                                 | Protect, the first rank only                                                                |
| 30, 35, 40, 45, 50 ([1.121][p121]) | Charge: a run of 15 s that nothing roots, stuns or snares; every 15 min, at last every 90 s |

- **Departs:** the choice of three hamnar with a gift each (D-1034), their clock of 30 s in 5 min (D-1029), the galt's charge at one target (D-1070).

### Runristare, the mage

- **Model:** Runemaster. **In a group:** damage.
- **A fight:** opens with a bolt at the longest range, then strikes that slow the foe as it comes; roots it and steps back; a blow ends the cast.
- **Lines:** strikes, binding, bolts and bursts. One can be full.
- **Weak to:** whoever reaches it.

| By      | From     | Comes                                                                             |
| ------- | -------- | --------------------------------------------------------------------------------- |
| Level   | 1        | A strike (2.6 s to cast), the same as the besvärjare's                            |
| Level   | 2, 3     | Its own armor; root, 9 s, at the end 73 s                                         |
| Level   | 5        | The class; _Quick Cast_, every 15 s (Niklas, 2026-12-27)                          |
| Level   | 5        | The bolt: a quarter farther than a strike, a third to a half stronger, every 20 s |
| Level   | 5 to 45  | The group travels at 126%, at the end 156%                                        |
| Level   | 30, 41   | Takes 5%, then 10% less from blows                                                |
| Strikes | 5        | A heavier strike                                                                  |
| Binding | 5, 8, 11 | A strike that slows by 35% for 30 s; confusion; dulls a foe's sight               |
| Binding | 26       | A ward over the group that turns single blows                                     |
| Bolts   | 5, 19    | A heavier bolt; a burst at the target; a burst on a place on the ground           |

- **Departs:** intelligence in place of the Runemaster's piety (P-003); the schools of the shards in place of rune types (P-030).

### Besvärjare, the summoner

- **Model:** Spiritmaster. **In a group:** damage; its companion holds a foe when there is no tank.
- **A fight:** the companion goes first; the besvärjare curses the foe, drains its life and mends the companion. Where a tank holds the foes, it steps in among them for its burst round itself, the hardest blow it has (Niklas, 2026-12-27).
- **Lines:** strikes, binding, the companion. One can be full.
- **Weak to:** losing the companion; a new one takes 6 s to call.

| By        | From          | Comes                                                                                      |
| --------- | ------------- | ------------------------------------------------------------------------------------------ |
| Level     | 1             | A strike, the same as the runristare's; a curse on strength                                |
| Level     | 5             | The class; _Quick Cast_; the companion, at 88% of its caller's level, until it falls       |
| Level     | 6             | Mends the companion                                                                        |
| Level     | 7, 12, 20, 32 | The companion's later forms: stuns, strikes harder, drains, wards itself ([players][road]) |
| Strikes   | 5, 21         | Draining: 70 to 90% of the damage comes back as health; sleep round it, then for a crowd   |
| Binding   | 5, 7, 8, 11   | Sleep for one foe; a slower swing for a foe; a burst round itself; gives its own health    |
| Companion | 5             | Strengthens the companion                                                                  |

- **Departs:** intelligence (P-003); the companion is a being of its school (P-030). P-003 gave it "a weaker bolt"; no pet caster of the original has one, and draining takes its place.

### Helare, the priest

- **Model:** Healer. **In a group:** healer.
- **A fight:** keeps out of it; quiets those who are too many, stuns whoever comes close, heals the one who bleeds.
- **Lines:** healing, strengthening, and _frid_, the peace a gode upheld at the thing: sleep, stun, a slower swing, a foe that forgets whom it hated.
- **Weak to:** being alone. The Healer has almost no damage; its strengthening line lets it hit harder with the hammer, and that has to be enough.

| Level          | Comes                                                                             |
| -------------- | --------------------------------------------------------------------------------- |
| 1              | A small heal; 4, 5, 10: larger ones                                               |
| 5              | The class; sleep for one foe, 16 s, at the end 70 s; a stun, 6 s, at the end 11 s |
| 6              | Sleep for a crowd                                                                 |
| 10, 15, 24, 40 | Raises the fallen, at first with a tenth of their health, at last with all        |
| 12, 21         | An instant heal every 10 min; one for the group every 15                          |
| 16             | Heals the group                                                                   |
| 18             | The group swings faster for 20 s                                                  |

- **Departs:** nothing. The Healer's group speed is left to the runristare.

### Bågskytt, the archer

- **Model:** Hunter. **In a group:** damage.
- **A fight:** the hardest shot from hiding, then others while the wolf holds the foe; the spear when it comes close.
- **Lines:** bow, spear, the wolf (beastcraft), stealth.
- **Weak to:** two foes at once; blows interrupt its shots.

| Level | Comes                                                                        |
| ----- | ---------------------------------------------------------------------------- |
| 1     | The bow: a plain shot; a long one from 2                                     |
| 5     | The class; the spear; the wolf, at 80% of its master's level, at the end 90% |
| 5     | The shot from hiding, two thirds stronger than the plain one                 |
| 5     | A volley on an area                                                          |
| 9     | A burst of running, 20 s, at the end 50 s, every 10 min                      |
| 30    | Better evasion ([Hunter][h27])                                               |

- **Departs:** nothing. Its shots cost vigor and are cast like spells, as today's rules have it.

### Lönnmördare, the assassin

- **Model:** Shadowblade. **In a group:** damage.
- **A fight:** one great blow from hiding with a two-handed weapon, then two quick ones with poison on them; if it goes badly, away.
- **Lines:** hidden strike, two weapons, sword or axe, poison, stealth. Its points fill 2.8 of them, more than anyone's.
- **Weak to:** being seen first.

| Level                | Comes                                                                                |
| -------------------- | ------------------------------------------------------------------------------------ |
| 1                    | Stealth                                                                              |
| 5                    | The class; the blow from behind and unseen, which stuns for 2 s; two weapons; poison |
| 10                   | The same, stronger, 3 s                                                              |
| 21, 34               | The blow from the front, unseen; the one after it, which stuns for 7 s               |
| 25                   | Climbs walls ([players][st])                                                         |
| Up to a seventh rank | Evasion; its levels are unknown                                                      |

- **Departs:** nothing.

## The stag

**What Niklas said.** "Stag form is good for heroes, yes." I read _heroes_ as the original's Hero: the stag belongs to the tank, as the Hero's does.

**In the original** every Hero has it, from level 15, and it raises health by 20, 30, 40 and 50% with rank, once in 30 minutes; the sources give it 30 or 60 s ([guide][hg]).

**Recommended:** every huskarl has it from level 15 at these figures, for 30 s. It leaves the bärsärk's choice, and it brings no critical hits, since those are the rage's. A tank that is hard to kill for half a minute does more of what a tank is for; speed would do nothing for one who stands before a foe. The body that is nearly finished stays, with a shield in its hand.

**The foe.** The hjortbärsärk was made to give the speed a use. In its place a foe huskarl bears the stag: a shield or a two-handed weapon, no rage, and the shape when it is badly hurt.

## What has to be built, and in which order

| Part                                                                                       | Huskarl | Bärsärk | Helare | Runristare | Besvärjare | Bågskytt | Lönnm. |
| ------------------------------------------------------------------------------------------ | ------- | ------- | ------ | ---------- | ---------- | -------- | ------ |
| A. Classes as data: sheets, levels, points, lines and their pattern, attributes            | ×       | ×       | ×      | ×          | ×          | ×        | ×      |
| B. Block, parry, evade by chance; armor                                                    | ×       | ×       | ×      |            | ×          | ×        | ×      |
| C. Styles by place, after a defense, after a style; bleeding, slower swing, stun, immunity | ×       | ×       |        |            |            | ×        | ×      |
| D. Whom a foe attacks; guard, protect, intercept                                           | ×       | ×       |        |            | ×          | ×        |        |
| E. Casting: time, interruption, quick cast, mana                                           |         |         | ×      | ×          | ×          | ×        |        |
| F. Spells on friends: heal, raise, strengthen                                              |         |         | ×      |            | ×          |          |        |
| G. Sleep, root                                                                             |         |         | ×      | ×          | ×          |          |        |
| H. Bolts and areas                                                                         |         |         |        | ×          | ×          | ×        |        |
| I. Companions with three stances                                                           |         |         |        |            | ×          | ×        |        |
| J. Hiding                                                                                  |         |         |        |            |            | ×        | ×      |
| K. Poison                                                                                  |         |         |        |            |            |          | ×      |
| L. Shapes (built)                                                                          | ×       | ×       |        |            |            |          |        |

**Part B, as built** (WP-2.196). The order of the checks, and the formula of evading, are players' accounts of the maker's rules ([evade][ev]); so are those of [parrying][pa], with half against a weapon for both hands. That a quarter of blocks and evasions fails against two weapons is the maker's ([2021][g21]). The 13% of misses is the maker's too, from a grab bag of April 2019, which we know from a search's extract. Armor is [the damage formula's][dt], with the absorption the maker gives ([January 2021][g22]). The cap of 60% on blocks is the original's between players; against monsters it is higher there, 80 to 99% by the shield.

**Part C, as built** (WP-2.197). The effects and their lengths by rank are read off [the maker's class pages](https://www.darkageofcamelot.com/), 169 styles of 24 classes. That a style's stun leaves an immunity of five times its length is patch text that [players quote](https://uthgard.net/forum/viewtopic.php?f=15&t=20057). How often a wound ticks, the angles of front, side and behind, and the points for the pages' _low_, _medium_ and _high_ are ours (D-1248).

A style grows with its line, and training steadies and strengthens a blow (WP-2.215): the maker's range is 25 to 100% untrained and 100 to 150% at one's level ([March 2008](https://www.darkageofcamelot.com/grab-bag-march-28-2008/)), and its styles have grown with training since version 1.38 ([its lead designer, 2001](https://camelot.allakhazam.com/story.html?story=380)). What is ours in it is in D-1284.

**Part D, as built** (WP-2.198). That a taunt is worth 75 for each hit and a calming style nothing is the maker's, patch 1.125d; that Protect alone does not hold a foe is from [its grab bag of June 2017](https://www.darkageofcamelot.com/2017/06/17/saturday-grab-bag-06172017/). What a point of damage is worth, Protect's shares, and the chance, reach and wait of Guard and Intercept are ours (D-1269 to D-1271).

**Part G, as built** (WP-2.222). Sleep, root and stun; confusion, dulled sight and forgetting wait. What ends a hold, the minute of immunity, the 75% are rules we read in [OpenDAoC](https://github.com/OpenDAoC/OpenDAoC-Core) and wrote anew; the halving for monsters is Niklas's (D-1389); the lengths are the maker's class pages'.

**Part H, as built** (WP-2.223). Bursts at a target and round their caster, and sleep and stun for a crowd. How they weaken toward the edge is a rule we read in OpenDAoC. An area of 350 there is 7 m here, by our 30 m for its range of 1,500.

**Part E, as built, its core** (WP-2.206). Part E is three packages: the core of casting with the strikes, the bolts, the draining and _Quick Cast_; the casters' wards, armor, travel and curses (WP-2.213); the archer's shots (WP-2.214). Damage, mana, times and shares by level are the maker's class pages for the [Runemaster][rm] and the [Spiritmaster][sm]. After an interruption one waits 3 s ([maker, October 2008](https://www.darkageofcamelot.com/grab-bag-october-3-2008/)); a cast more than half done still ends ([maker, April 2017](https://www.darkageofcamelot.com/article/friday-grab-bag-04212017), read as a search's extract); the chance goes by level alone ([players quoting a developer](https://forums.freddyshouse.com/threads/spells-being-interrupted.92494/), read as an extract). _Quick Cast_ takes a fixed time, whatever the dexterity ([maker, April 2018](https://www.darkageofcamelot.com/2018/04/27/friday-grab-bag-04272018/)). What dexterity takes off a cast is [the players' formula](https://forums.freddyshouse.com/threads/dex-and-cast.169509/), an extract too. Mana returns by a fixed share of about 2.5% at a time ([maker, January 2009](https://www.darkageofcamelot.com/grab-bag-january-30-2009/)). The range in meters, the chance itself, _Quick Cast_'s length, the size of the mana and its return out of a fight are ours (D-1275 to D-1279). A caster fights at range and has no styles; its staff strikes at a foe in reach while nothing is cast, as steady as an untrained hand (D-1283, D-1284). There is one version of each spell, which grows with level or training (D-1282). What comes by level and what a line gives is in [the spell lists](P-066-spell-lists.md) (D-1280, D-1281).

**Part E, as built, the charms** (WP-2.213). The curses, armor, wards and the chant for the road, each one spell that grows (D-1282), by the versions of the maker's class pages. A ward turns one blow that would have landed. The armor's worth, a curse's full points, whom a ward and a chant reach, and a draug that a spell outreaches by day are ours (D-1303 to D-1306).

**Part E, as built, the shots** (WP-2.214). Four shots and a burst of running, each one version that grows (D-1282), by the maker's Hunter page. A shot is a blow of the bow with the shot's points on top, cast as a spell is; a shield may block it, and nothing evades or parries it. The bow is not swung: up close the bågskytt shoots on or takes its sword. How the bow's own damage enters is ours (D-1340).

**The bågskytt up close** (WP-2.217). A melee hit ends a shot and none begins for 3 s (Niklas, 2026-12-28); the spear is in the game.

**Part F, as built, the heals** (WP-2.218). Seven heals and _Resurrect_, each one version that grows (D-1282), by the maker's Healer page; how much a heal varies, whom it angers and what a resurrection gives and the sickness after it are OpenDAoC's rules. Whom a heal goes to without a party's window is ours (D-1347).

**Part F, as built, the strengthening spells** (WP-2.219). The helare's buffs, most of them held by concentration; the runristare's keen edge; the besvärjare's gift of its own health and its raising of the fallen. The figures are the maker's, the concentration and what ends a buff OpenDAoC's. One button gives what is wanting (D-1355). The group's resistances wait until there are resistances.

**After the seven.** Niklas, 2026-12-28: once every class can be tried on the proving ground, the classes of the original's other two realms come, a reduced number of them. Their archers differ up close: sword and shield, or two weapons, where the bågskytt has the spear. Which classes is open.

A, B, C and D finish the huskarl and the bärsärk; E, F and G the helare; H the runristare; I the besvärjare; J the bågskytt; K the lönnmördare. After every step there is one more class that can be played whole, and the first three steps give the trinity of D-053.

**How a class is checked.** Its sheet is a table in the code. Tests check that every line follows the pattern, that each thing in a sheet has its rule, and that the class's points reach what the sheet promises. Then headless fights, 80 for each case as so far: alone against one foe of its level, and in a group of three.

## Decisions

The first five are the frame; the rest fills it.

| Id     | Question                                         | Recommended                                                                                                       |
| ------ | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| D-1200 | How are classes designed from now on?            | By the method above: one model a class, Midgard's where the realms differ, one sheet, departures only by decision |
| D-1201 | How do 50 levels become 100?                     | Double every rank and level; the class stays at 5                                                                 |
| D-1202 | What is a base class?                            | A shared library of lines, and the first four levels                                                              |
| D-1203 | Weapon lines by weapon, or by hands as in P-003? | By weapon: sword, axe, hammer for one hand and two; the spear is the polearm                                      |
| D-1204 | How is a style line made?                        | Sixteen places after the original's pattern, with names of our own                                                |
| D-1205 | Whose is the stag, and what does it give?        | The huskarl's, from 30: 20 to 50% more health, 30 s in 30 min. Replaces D-1132                                    |
| D-1206 | Which foe bears it?                              | A foe huskarl in place of the hjortbärsärk. Replaces D-1133                                                       |
| D-1207 | Does every bärsärk get the original's Charge?    | Yes, from 60; the galt's own charge at one target stays its gift from 5. Three hamnar remain                      |
| D-1208 | What is the priest's third line?                 | _Frid_: sleep and stuns, after the Healer. P-003 had wards, which go to strengthening                             |
| D-1209 | What does the summoner cast itself?              | Draining and curses, no bolt                                                                                      |
| D-1210 | Does the archer have a wolf?                     | Yes, as the Hunter. The other realms' archers have a shield or two weapons instead                                |
| D-1211 | When do we build?                                | Parts A to D now, on the proving ground, as the combat rules were (phase 2); E and later in phase 5               |

## What is not known

The rules of guard's chance, how much attention protect takes, the wait of _Quick Cast_, how long one is immune after a root, the levels of the assassin's evasion, and what the four ranks of the Berserker's rage (5 to 20) add. We set these ourselves when their part is built and mark them as ours. Which people may be which class, which the original limits, is for character creation. The skald and the priest of nature (D-1152) get their sheets by the same method later.

## Decision

Niklas, 2026-12-25: "This is a good design.", then "I agree with your recommendations": D-1200 to D-1211 hold. The mage, the summoner and the priest were first called galdrare, sejdare and gode (D-1151); "Galdare and Sejdare are not good", and they became runristare, besvärjare and helare (D-1212).

[rm]: https://www.darkageofcamelot.com/class-library-runemaster/
[sm]: https://www.darkageofcamelot.com/class-library-spiritmaster/
[hu]: https://www.darkageofcamelot.com/class-library-hunter/
[road]: https://varnarok.games/dark-age-of-camelot/guides/the-road-to-level-50-a-beginners-survival-guide-to-dark-age-of-camelot
[dt]: https://varnarok.games/dark-age-of-camelot/resources/class-damage-potential
[hp]: https://varnarok.games/dark-age-of-camelot/resources/class-hit-point-table
[ar]: https://varnarok.games/dark-age-of-camelot/class-profiles/armsman
[gd]: https://camelot.allakhazam.com/db/skills.html?cskill=38
[a7]: https://camelot.allakhazam.com/db/class/7
[hg]: https://camelot.allakhazam.com/Hero_Guide.html
[ev]: https://www.uthgard.net/forum/viewtopic.php?f=15&t=25395
[pa]: https://camelotherald.fandom.com/wiki/Parry
[g22]: https://www.darkageofcamelot.com/article/friday-grab-bag-22012021
[g21]: https://www.darkageofcamelot.com/2021/02/19/friday-grab-bag-02192021/
[b23]: https://camelot.allakhazam.com/db/class/23
[p121]: https://www.darkageofcamelot.com/1121-live-patch-notes/
[h27]: https://camelot.allakhazam.com/db/class/27
[st]: https://camelot.allakhazam.com/db/skills.html?cskill=84
