# P-030: Magic and the shards

Status: in build order
Date: 2026-12-02 (accepted the same day, D-219)
Origin: Niklas, 2026-12-02, a brainstorm (`docs/design.md`, Sections 6 and 19)
Phase: 3 (the sundering places the shards; the schools' fields; resonance in the population prototype), 5 (mana, generated spells, resonance in play), 9 (the race paced to the player, claimed shards as raids, the ending, a new age)

> **Changed 2026-12-27** (D-1330 to D-1332). Resonance, generated spells and the field's factor on a spell's power are retired: classes have the lines of Dark Age of Camelot (P-066). Sections 4 and 5, the factor in section 2, open questions 2 and 7, and packages 1, 3 (but for mana) and 4 no longer apply. The schools' fields, hybrids, the race and the ending stand. A shard held works like a relic.

> **Retired in part 2026-12-31** (P-088): the race for the shards, the ending and the new age go; shards as relics wait for frontier zones.

## Question

How does magic work in a world of living adventurers, and how do the shards, the race for them and the ending fit together? The brainstorm of 2026-12-02 answered the frame: one mana bar per hero and no corruption of characters; schools of magic defined by the shards, with fields round them and hybrids where fields meet; spells generated from schools; a spell's strength that rises when few use it and falls when many do; a race paced to the player in which a claimed shard is never lost for good; an ending that only the player's faction can reach; and a new age on the same world afterward. This proposal fills in the mechanics and the work packages.

## What the code has today

- **No magic.** No classes, abilities or combat rules yet (P-003, P-004 prioritized; D-053 sets the trinity of tank, healer and damage to start).
- **No shards.** D-031 and D-055 decide that the count varies by world, that each aspect follows its landing terrain and that it marks the land round it. The extremes a shard needs exist as data (P-005): provinces and lithology, climate and biomes, deep and closed basins, peaks by prominence and the chosen wonders.
- **The world graph** (`src/world/graph/graph.ts`) holds the land nodes (continents and islands, with area, extent, terrain mix and ports), the sea lanes and straits, settlements, roads and the named pass and coast roads. Distances over land and sea are graph queries (Rule 9).
- **No population field.** P-027's package 1, the headless prototype, gates every adventurer package (D-165) and is not built; `src/game/` holds only the ground controller.

## The decisions

| Id    | Decision                                                                                                                                                                                                                                                                      |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-200 | Each hero has one mana bar. No per-character corruption or madness.                                                                                                                                                                                                           |
| D-201 | Spell resonance: a spell's strength varies with how many adventurers use it, from the population field, within about ±30% of base power. Recovered spells start rare and potent and weaken as they spread; forgotten spells recover. The interface shows resonance and trend. |
| D-202 | Shards define schools of magic; each school is stronger in a field round its shard that fades with distance but stays strong across most of its home continent.                                                                                                               |
| D-203 | Where fields overlap, hybrid schools arise (steam, magma), and cultures blend in those borderlands.                                                                                                                                                                           |
| D-204 | Spells are generated as combinations of schools, so each world's factions develop distinct dominant magic.                                                                                                                                                                    |
| D-210 | Rivals pursue shards at a pace the director ties to the player's progress; a claimed shard moves to the rival's stronghold or capital and becomes endgame content, such as a raid.                                                                                            |
| D-211 | Only the player's faction can bind the sundered god in the final battle. The game has an ending.                                                                                                                                                                              |
| D-212 | After the ending, a new age on the same world (the historian advances centuries shaped by the player; heroes become legends, graves become sites), or a new world.                                                                                                            |

## Recommendation

### 1. Mana

Every hero has health and one mana bar (D-200). Mana is a class resource: P-003 decides which classes spend it and how fast it returns. Magic never corrupts a character; there is no taint meter, no madness and no cost beyond mana and cooldowns. Corruption belongs to peoples (P-031): a fire faction grows zealous over centuries, while a fire mage stays who they are.

### 2. Schools and their fields

**One school per aspect.** The sundering (D-031) places the shards, and each shard's aspect names a school: fire, ice, the deep, storm, stone, bloom, and whatever else the aspect list holds. The count of schools is the count of aspects, so it varies by world (D-055). The schools must exist when history begins, because factions form round the shards (D-205); the shards' placement therefore moves from phase 9 to phase 3.

**The field.** A school's strength at a cell is a number _f_ in [0, 1], computed over the world graph's cells:

- On the shard's home land node, _f_ = 1 − 0.2 · _d_ / _D_, where _d_ is the road or overland distance from the shard and _D_ the node's extent. The field never drops below 0.8 on its continent, which is "strong across most of its home continent".
- Off the home node, _f_ = 0.8 · exp(−*s* / λ), where _s_ is the distance along sea lanes from the home node's nearest port and λ about 200 km (a tuning value; the planet is 1,000 km across). An island a short crossing away keeps most of the field; the far side of the world keeps little.

**What the field does.** A spell's power carries a field factor of 0.85 + 0.3 · _f_ for its school: 1.15 at the shard, about 1.1 across its continent, 0.85 far away. An ice mage of the Rime Holds casts at full strength at home and noticeably weaker on the fire continent, which gives travel a magical texture and makes a mage's choice of spells depend on where they hunt. The field factor and resonance (section 5) multiply, and the product is capped at [0.6, 1.5].

### 3. Hybrid schools

Where two fields both exceed 0.5, a hybrid school exists in those cells (D-203). Rather than hand-writing a table of pairs, each aspect carries a short property vector (heat, wet, motion, solid, life), and a hybrid's character is the mix of its parents' vectors: fire and the deep make steam (hot, wet, moving), fire and stone make magma (hot, solid), ice and storm make a blizzard (cold, moving), the deep and bloom make a mire (wet, living). Names come from the naming system's flavor for the cultures that live there. The property vector generalizes to any pair, so a world with an aspect nobody listed still gets coherent hybrids.

Hybrid zones are borderlands of magic, and the history reads them as zones of cultural blending: the peoples between two shards mix their faiths and crafts (P-031). A hybrid spell's field factor uses the smaller of its two parents' _f_, so it is strongest in the overlap and nowhere else.

### 4. Generated spells

A spell is a seeded combination: one to three schools, a form and a tier. Forms are few and readable: bolt, burst, ward, mend, snare, summon, step (a short move). The form and the tier set the spell's budget (damage, healing, duration, mana, cooldown) under P-004's combat rules; the schools set its flavor and secondary effect through their property vectors: heat burns over time, wet slows, motion knocks back, solid shields, life heals over time. Schools never change the budget, so generated spells stay balanced by construction, and the calibration harness (P-027, package 8) checks them.

**Distinct magic per world.** Each faction's spellbook draws on the schools in its territory, weighted by the integral of each school's field over the faction's cells and population (D-204). A faction that grew between a fire shard and a storm shard casts flame wrapped in lightning; on another seed no faction knows that spell, and the player who meets it in a borderland learns something about this world. Spells are a deterministic stage under Rule 5 (`rng(worldSeed, "spells")`), and their names come from the faction's naming flavor and the school words.

### 5. Resonance

The idea comes from Asheron's Call, where a spell's power fell as more players on a server used it. Here the population field supplies the count (D-201).

**The function.** For a pool of _n_ comparable spells (same form and tier), let _p_ be a spell's share of all use in the pool. The resonance is

_r_ = −0.3 · tanh(β · ln(_n_ · _p_)), with β ≈ 0.8,

which is 0 at the expected share 1/_n_, approaches +30% for a rare spell and −30% for a ubiquitous one, and is smooth in between. In a pool of twelve bolts, a spell just recovered from a dungeon with 0.2% of the use scores +29.9%; one used by 30% of casters scores −23%.

**Damping and trend.** The displayed resonance moves toward the target by a quarter of the gap each historian tick, so it never jumps, and its trend is the sign and size of the last step. The spellbook shows each spell's resonance as a percentage and an arrow: "Cinder Lance · +22% ▼ · known by about 40 adventurers".

**Spread and recovery.** Trainers and scrolls spread spells through a faction; the decision layer (P-027, section 3) makes heroes prefer stronger spells, so a potent spell spreads, grows common and weakens. A spell nobody learns any more loses users as its casters retire and fall, and slowly regains strength. The system is a negative feedback loop on popularity, the same structure as negative frequency-dependent selection in population biology: rarity is an advantage, and no single spell can dominate for long. That property is a design result worth stating, since it makes the metagame self-balancing without hand tuning, and it can be measured in the prototype.

**What the field stores.** Counting use per spell per stratum would multiply the field's size. Instead the field keeps, per faction and spell, one integer of users, updated on each tick from the strata's counts and the faction's spellbook weights by band, plus the deviations that recovery and teaching cause. Five factions and a few hundred spells cost a few thousand integers per world. Individuals count as one each; the player's heroes count like anyone else's.

**Scope.** Resonance counts world-wide (recommended, open question 2): a faction's signature spells are then common and somewhat weaker, and a rare foreign spell recovered in a borderland ruin is worth the trip.

### 6. The race, claimed shards and the ending

**Pace** (D-210). The director keeps a clock per shard that advances with the player's progress, not with world time: a rival may claim a shard only after the player's highest level has passed the shard's band minus a margin, and rivals claim at most one shard per stretch of the player's progress (say, per five levels or per shard the player binds). A player who stops to explore loses nothing; a player who pushes ahead finds the rivals moving too. The field's expeditions (P-027, section 1) still carry the race; the director only sets its ceiling.

**Claimed shards** (D-210). A shard a rival binds moves to the rival's stronghold or capital, where it sits in a hall at the heart of a raid: a fortress, guardians drawn from the rival's best and the shard's elementals, and the aspect itself. The player wins it back with a group of the faction's heroes (P-027, D-198), which makes raids a use for the followers the player has gathered over the game. The field round the landing site stays where it was, since the land remembers (open question 3); the holder's school gains D-215's bonus wherever they hold it.

**The ending** (D-211). Only the player's faction can bind the sundered god, at a site the director chooses for drama. The binding needs every shard either bound by the player's faction or won back from a rival (recommended, open question 5), so the raids are the road to the end, and a world where rivals took four shards has a longer endgame than one where the player took them first. The game ends with the binding.

**A new age** (D-212). After the ending the player chooses: a new age on the same world, or a new world from a seed. For a new age, the historian runs several centuries (three hundred recommended) from the played world's state: the live record, the field, the persistent heroes and the graves. The player's heroes enter the record as legends with named deeds; their graves become sites, barrows and shrines placed through the graph (D-045); their factions carry the drift that the player's choices caused (P-031). What threatens the new age is open question 6.

## Work packages

Numbered here; each takes a `WP-<phase>.<n>` id when its phase opens (D-157).

**Phase 3, History simulation**

1. **Schools and resonance in the population prototype.** Extends P-027's prototype (`src/game/population/`): two or three stand-in shards on the prototype region's extremes, the school field over its cells, per-faction spell-use counts with stand-in spellbooks, the resonance function with damping and trend, spread by trainers and recovery by disuse. _Needs:_ P-027 package 1. _Done when:_ on five seeds, resonance stays within ±30%; a recovered spell starts near +30% and falls as it spreads; a forgotten spell rises; the counts balance with the field; the trend never oscillates beyond a tolerance; and the prototype's report draws resonance over a simulated year.
2. **The sundering and the schools.** The history's first event places the shards on the physical extremes (D-031, D-055, P-005), each with its aspect and school; the schools' fields and hybrid zones over the world graph; an overlay on the map. _Needs:_ the history simulation's first package (peoples and the record's skeleton) and the world graph. _Done when:_ on ten seeds, every shard sits on terrain that matches its aspect, each field stays above 0.8 on its home continent, and hybrids appear where fields overlap.

**Phase 5, Adventurers, character and combat**

3. **Mana and generated spells.** Mana in the adventurer record and the combat rules; the spell generator of section 4; each faction's spellbook from its territory's schools; the field factor at the caster's place. _Needs:_ package 2, P-027 packages 6 and 8, P-003, P-004. _Done when:_ on ten seeds the factions' dominant schools differ, and every generated spell falls within its form's budget in the calibration harness.
4. **Resonance in play.** World-scale spell use in the field, trainers and scrolls that spread spells, recovered spells in dungeons, the spellbook's resonance and trend. _Needs:_ packages 1 and 3, P-027 package 4. _Done when:_ over a simulated season a recovered spell's resonance falls from about +30% as trainers spread it, and the spellbook shows the value and trend.

**Phase 9, The sundered god**

5. **The race paced to the player; claimed shards as raids.** The director's clock per shard; a claimed shard's move to the rival's stronghold; the raid encounter. _Needs:_ package 2, P-027 packages 19 and 21, the director (phase 4). _Done when:_ in soaks with a stalled player and a racing one, the rivals' claims follow the player's progress, and a claimed shard stands in the rival's stronghold with its raid.
6. **The final battle and the ending.** The binding's conditions, the site and the battle; the game's end. _Needs:_ package 5 and the main quest line. _Done when:_ a scripted game reaches the binding, plays it and records the ending.
7. **A new age.** The historian runs centuries from a played world's state; legends, grave sites and drifted factions; or a new world. _Needs:_ package 6, P-027 package 3, P-031 package 2. _Done when:_ after the ending of a saved game, a new age of three hundred years cites the player's heroes as legends and shows their graves as sites, and the same save gives the same new age.

## Open questions

1. **Counts and composition.** How many schools and hybrids a world has (one per aspect, hybrids only for neighboring pairs?), and whether a spell may combine three schools or only two.
2. **Resonance scope.** World-wide (recommended), or per faction, which would weaken a faction's own favorites but leave foreign spells at their base?
3. **A claimed shard's field.** Does the field stay at the landing site (recommended: the scarred land is there), or move with the shard to the rival's stronghold, redrawing the magic map?
4. **Raid size.** A party of five, or a larger raid group of the faction's heroes as followers? Followers at full fidelity cost frame time (P-027, section 12: 24 heroes besides the controlled one).
5. **What the binding needs.** Every shard bound or won back (recommended), a majority, or a fixed number?
6. **The new age's threat and length.** What drives the story of a new age (an aspect that slips its binding, a schism among the victors, a new god's shard), and how many centuries pass (three hundred recommended)?
7. **Foreign schools.** May the player's heroes learn spells of schools their faction lacks? Recommendation: yes, through recovered spells and borderland trainers, with the field factor making them weak far from their shard.

## Decision

2026-12-02, Niklas, in a brainstorm: one mana bar and no corruption of characters (D-200); spell resonance from the population field within about ±30% (D-201); schools from the shards with fields that stay strong across the home continent (D-202); hybrid schools where fields overlap (D-203); spells generated from schools (D-204); the race paced to the player, with claimed shards moving to rival strongholds as endgame content (D-210); only the player's faction binds the god, and the game has an ending (D-211); a new age on the same world, or a new world (D-212). The same day Niklas accepted the proposal with its recommendations (D-219) and confirmed the shards' placement in phase 3; the open questions above stay open.

2026-12-27, Niklas: the lines of Dark Age of Camelot in place of resonance and generated spells (D-1330), and shards that strengthen their holders as relics do (D-1331). Package 2 is built with WP-3.4 (`docs/history/schools.md`).
