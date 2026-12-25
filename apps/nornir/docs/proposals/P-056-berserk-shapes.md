# P-056: The bärsärk and its shapes

Status: in build order (WP-2.164 to WP-2.166 and WP-2.169, the wolf, and WP-2.170, the boar, done; WP-2.171, the stag, held for P-066, which would give it to the huskarl; the class waits for phase 5)
Date: 2026-12-24
Origin: Niklas, 2026-12-24: "I like the DAoC berserker; dual wield and goes into bear mode. We could have schools of berserk: wolf, bear, stag, etc. I don't like the shield bite."
Phase: 2 (the foe), 5 (a class of the player's)

## Question

The bärsärk fights with two weapons and rages as a bear (D-1028). Which other shapes are there, what does each do in a fight, and is the bärsärk only a foe or also a class?

## What the code has today

The bärsärk is a foe on the människa's rig (WP-2.161): it tells its rage ahead for 1.6 s, rages for 12 s with faster and harder blows while it is itself easier to hurt, and is spent for 6 s. Three multipliers on a fighter's blows carry this (D-1020). The troll shows that a body with other proportions can be modeled in code on the same rig and play every clip. A wolf on four legs is there as an animal.

## What the sources give

- **Bear.** _Berserkr_ is mostly read as "bear-shirt"; Snorri read "bare-shirt", without armor. In _Hrólfs saga kraka_ a great bear fights for the king while the warrior Bödvar Bjarki sits still in the hall, and it is gone when he is called to his feet.
- **Wolf.** The _ulfheðnar_, wolf-coats, stand beside the berserkir in _Haraldskvæði_ (9th century) and in _Vatnsdæla saga_. A person whose shape could change was _hamrammr_, strong in shape.
- **Boar.** Helmets with boar crests and tusked warriors on plates from Vendel graves; the kings' helmets Hildisvín and Hildigölt; the word _jöfurr_, once "boar", for a prince. Some scholars read the helmet as a change of shape.
- **Stag.** The search found no stag warriors. Eikthyrnir, the stag on the roof of Valhall, is an animal of the myth and no warrior's shape. A stag school would be ours, as the word jättevarg is. _Found later (2026-12-25):_ Dark Age of Camelot has a stag of its own, no Norse one: its Hero of Hibernia [turns into a large stag](https://www.darkageofcamelot.com/class-library-hero/) that has more health for a while (D-1132).

The three first keep to D-916 (each being true to its own sources). The word for a school is **hamn**, the shape or skin one goes in: _björnhamn, varghamn, galthamn, hjorthamn_; to change is to _byta hamn_, to change shape. The warrior of the wolf is an _ulvhedin_, plural _ulvhednar_.

## Options

**The shapes in a fight.** Each is the same rage with another character, by the numbers a fighter already has:

| Shape     | Character                                                       | Weakness                      |
| --------- | --------------------------------------------------------------- | ----------------------------- |
| Björnhamn | Heavy blows, hard to stop, much health                          | Slow to turn, can be outrun   |
| Varghamn  | Fast, stronger with others of its shape near; howls them closer | Little armor, weak alone      |
| Galthamn  | A charge in a straight line that knocks down                    | A charge that misses costs it |
| Hjorthamn | Long leaps, breaks out of a ring, reach by its antlers          | Light blows, must keep moving |

_Settled, 2026-12-25 (WP-2.170):_ the galt's row above is the first sketch. By D-1066 no blow is stepped out of once it has begun, so a charge goes to its target, wherever that moves, and does not miss. It is a rush at 25 m/s at one target 7 to 23 m off that nothing slows or holds, once each time the shape is taken (D-1070): Niklas asked for World of Warcraft's [Charge](https://breezewiki.discard.no/wowpedia/wiki/Charge), whose range it has, and Dark Age of Camelot's [Charge](https://camelot.allakhazam.com/ability.html?cabil=114) ([as it came](https://camelot.allakhazam.com/story/1112)) gives the one target and the rarity. It knocks nobody down; nor does it stun (D-1131). Its bearer is the galtbärsärk (D-1071).

_Built, 2026-12-25 (WP-2.171):_ the hjort's row above is the first sketch as well. Its gift is speed, 1.3 times whatever it would be (D-1132), after Dark Age of Camelot's [sprint](https://www.darkageofcamelot.com/grab-bag-november-2-2007/); its bearer is the hjortbärsärk, which one who runs from it rouses (D-1133).

**What is drawn.** (a) A beast on two legs that keeps its weapons, on the present rig: every clip, blow and weapon works, and a new shape is a head, a coat and a tail over the same body. (b) The animal on four legs: the wolf is there, the CC0 animal pack has a stag and no bear or boar, and nothing can hold a weapon. (c) A person in the animal's skin with its head for a hood, and no change of shape.

**For the player.** (a) Only a foe. (b) A class of phase 5, whose hamn is chosen once at a set level and stays. (c) A class that learns every hamn and picks one for each fight.

## Recommendation

1. Draw (a), and dress the calm bärsärk in (c): the pelt on its shoulders tells the player which shape will come. The gear is hidden under the coat while the shape lasts, and the weapons stay in the hands.
2. The bear first, on the foe (WP-2.165). The wolf second: it fits the varg and the jättevarg already there, and a pack led by an ulvhedin is a new fight at a small cost. The boar third. The stag last, as our own invention and named so.
3. A class of the player's with (b), one hamn for a character, in P-003's class design in phase 5. That changes the design document and waits for Niklas.
4. A shape is a skill of the body and no school of magic: it takes no mana, no shard strengthens it, and it leaves no taint (D-200). It is called hamn and never school in the game's texts, since Section 19 uses that word for magic.
5. Any people may have bärsärkar; a troll's shape would need forms of its own and waits.

## Decision

Niklas, 2026-12-24:

- Two weapons, a bear, and no shield bite (D-1028); the weapons stay in the paws.
- The beast is as large as the one who takes its shape, for 30 s every 5 minutes, and every hit is a critical one (D-1029).
- The bärsärk is a class of the player's, out of the melee base class (D-1031).
- "Love the galt": the boar stands.
- The words stand: hamn, björnhamn, varghamn, galthamn, ulvhedin.
- Every hit of the rage is a critical one, whichever the shape (D-1040), and each shape has one gift beside it: the bear a heavier blow, the wolf a faster swing, the boar a charge, the stag faster movement while turned (D-1034). The stag is in, as our own invention.
- The weapons are brandished to the sky as the shape is taken, for the eye alone.

- The order after the bear is wolf, boar, stag; and a hamn is a path the player chooses and may change by a respec (D-1035).

**Answered by P-003** (2026-12-25): the player chooses the class and its hamn at level 5, at a trainer (D-1149), and may respec everything, free, once in seven days at a trainer in a town (D-1150).
