# P-027: Living adventurers

Status: in build order
Date: 2026-12-01 (revised twice the same day; a third review and a brainstorm on 2026-12-02)
Origin: Niklas, 2026-12-01: a change to the design, with a sixth pillar (`docs/design.md`, Sections 2 and 18); revised after his review the same day (the population field, search and reach), then again (follow, rally flags, armies, the remains of the fallen); a third review on 2026-12-02 (graves, retirement, standing orders, flags on the globe, lineage; armies later); a brainstorm the same day (four standing orders, retiring, search gated by level, a lived-in world, groups, rivals for rare monsters; magic went to P-030, factions and borderlands to P-031)
Phase: 3 (the population prototype, factions, the live record, the field at world scale), 4 (faction starts, contested zones), 5 (heroes, control, standing orders, retirement, death and graves, PvP, the roll, groups, routines), 6 (quests for everyone, chronicles), 7 (gear and legacy, rivals for rare monsters), 8 (passive travel, portal reach), 9 (world events, the shards race), 10 (soak, balance, multiplayer review)

## Question

The world is no longer the player's alone. Adventurers live in it, in one shared timeline: they level, take quests, travel, fight, join factions and die, and their deeds enter the history record and change the world. The player creates an adventurer, takes control of an existing adventurer of their faction, or jumps between them, as in the jump-in model of the earlier project's air campaign. Adventurers nobody controls go on with their lives.

Niklas decided the frame on 2026-12-01 (D-148 to D-156) and accepted the proposal the same day, with a revision (D-160 to D-165) a second review (D-166 to D-169) and a third (D-169 decided, D-180 to D-183), then a brainstorm (D-192 to D-199; magic and the shards went to P-030, `P-030-magic-and-shards.md`, and factions and borderlands to P-031, `P-031-factions-and-borderlands.md`). The revision replaces a fixed roster of fully tracked adventurers with two tiers: a **population field** of counts, which carries the world, and **individuals**, who exist only where the player looks. This proposal fills both in:

1. The population field and the instantiated individuals: sampling, accounting, seen-hero records, persistence.
2. Backstories that agree with the history record.
3. The adventurer model: stats, gear, goals and the personality traits that drive choices.
4. Fidelity levels for individuals, and promotion and demotion between them.
5. Time, and what happens to a hero the player leaves.
6. The desperate state and when notifications fire.
7. How factions derive from the history simulation, and the rules of PvP.
8. Population size, arrivals and legacy.
9. Chronicle generation.
10. The search, its reach, and subscriptions.
11. Performance budgets.
12. Work packages, starting with a headless prototype that gates the rest.

## What the code has today

- **No adventurers.** `src/game/` holds the ground controller (`character/controller.ts`, WP-2.21) and nothing else; `src/history/` is empty until phase 3. The shell has one walker (`src/app/walker.ts`, the `figure-walker` model spec).
- **One clock.** `WorldTime` is a float64 second count (D-002). The shell's time controls offer 1×, 4×, 16×, 64× and 256× (`TIME_RATES`, `src/app/timeControls.ts`) and drop to 1× with a notice; 1× is one world second per real second. The clock stops when the app closes; nothing runs offline.
- **The planning interface.** The world graph (`src/world/graph/`) holds 6 cities, 54–64 towns, 2,500–2,900 villages and 10,100–11,800 hamlets per world, the aligned roads, the tracks, ports, shipping routes, bridges and named features (D-140, `docs/world-design.md`). Zones (16–63 km) are presentation data until phase 4 moves them into the graph (D-044). Everything an adventurer plans over is already a graph query (D-009, D-061).
- **A headless game.** The game's rules import neither the renderer nor the app (D-083), so they run in Node tests and workers. `Math.random` is banned only in the director; combat rolls may use it.
- **Saves.** A save record holds one character's position and heading and the world time (`SaveRecord`, `src/world/worldStore.ts`); a profile holds one world with several characters (D-047).
- **Workers.** Generation, alignment and settlement planning run in workers that exchange transferred `ArrayBuffer`s (Rule 8). Nothing runs a simulation alongside the frame loop yet.

## The decisions

| Id    | Decision                                                                                                                                                                                                                                                                        |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-148 | A sixth pillar: a living world of adventurers. The player creates one, takes over adventurers of their faction or jumps between them; the rest go on alone. Takeover is bounded by reach (D-163).                                                                               |
| D-149 | One shared timeline. Normal speed while the player controls an adventurer; acceleration only in observer mode and in passive travel the player cannot steer (flight paths, ships, airships). The player arrives to news of what changed.                                        |
| D-150 | Ordinary quests repeat for each adventurer. World events (shards, the fall of fortresses, wars) are shared and permanent; the shards are a race between adventurers and factions.                                                                                               |
| D-151 | Simulation level of detail with seeded rolls, consistent across fidelity levels. Since D-160 and D-161 it applies to individuals; everyone else is a count in the field.                                                                                                        |
| D-152 | Death: controlled adventurers follow MMO rules (since D-169, a grave and a prayer in place of the corpse run); uncontrolled ones can die for good. A lost abstract fight first enters a timed desperate state with notifications; a jump-in resolves it under corpse-run rules. |
| D-153 | Three to five factions from the history's cultures and religions, with sanctuaries in capitals and contested zones. Hostile factions may fight (PvP). The player picks one faction per game and controls only its adventurers.                                                  |
| D-154 | Superseded by D-160: the population is a field, not a roster of a few hundred to a few thousand. Legacy holds.                                                                                                                                                                  |
| D-155 | A search and browse interface, a chronicle and a timeline for each adventurer, subscriptions with one-click jump-in. The search's scope is set by D-163.                                                                                                                        |
| D-156 | Multiplayer, later, means several humans controlling adventurers in the same simulation; the design keeps that door open.                                                                                                                                                       |
| D-157 | The packages spread across phases 3 to 10 without renumbering (accepted with the proposal).                                                                                                                                                                                     |
| D-160 | A two-tier population: a field of counts per region cell that carries the world's effects and advances on the historian's coarse tick; nominally thousands to millions of adventurers.                                                                                          |
| D-161 | Individuals are instantiated on observation with deterministic identities; accounting against the field; seen-hero records; persistent heroes (since D-166, the followed ones); encounters come from the same sampler.                                                          |
| D-162 | The historian records deeds of unnamed adventurers; a new hero may claim unclaimed deeds that fit their level, faction and region.                                                                                                                                              |
| D-163 | The search shows about 100 heroes at a time and reaches 100 km (since D-167, round every rally flag); followed heroes anywhere; portal magic extends reach.                                                                                                                     |
| D-164 | No offline simulation. In passive travel the player may switch hero or accelerate. A hero the player leaves falls under the uncontrolled rules; "in danger" is subscribed by default for every hero the player has controlled.                                                  |
| D-165 | A headless prototype of one region comes first, in phase 3; later packages depend on it passing.                                                                                                                                                                                |
| D-166 | Follow: the player marks the heroes they want to follow; followed heroes persist and are simulated individually. Meeting a hero means interacting with them.                                                                                                                    |
| D-167 | Rally flags: leaving a hero plants a rally flag; the search reaches round every flag, and the player can always return to a previous one.                                                                                                                                       |
| D-168 | Armies: heroes may serve in armies that fight, and the player may take that role. Deferred on 2026-12-02: later, with large battles as the reference.                                                                                                                           |
| D-169 | Graves, not corpses (2026-12-02): a fallen hero leaves a grave; a controlled hero prays at their grave to win back experience, which removes it; nothing is looted from the dead.                                                                                               |
| D-180 | Retirement: a hero can be retired and unretired; retired, they take up a peaceful profession where the player left them.                                                                                                                                                        |
| D-181 | Standing orders: when the player leaves a hero, they tell the hero what to do: retire, continue adventuring, or another order.                                                                                                                                                  |
| D-182 | Rally flags stand on the globe as 3D pins, showing where the player is and how far they have come.                                                                                                                                                                              |
| D-183 | Open: whether adventurers have children and a lineage.                                                                                                                                                                                                                          |
| D-192 | Four standing orders: keep adventuring, rest in town, settle down at a trade or farm, retire.                                                                                                                                                                                   |
| D-193 | A hero retired becomes one of the settlement's people, an innkeeper or a trainer, and may give quests to the player's other heroes.                                                                                                                                             |
| D-194 | Search returns only heroes at or below the highest level the player has reached with any hero; higher heroes still live in the world.                                                                                                                                           |
| D-195 | Search stays within the player's faction; followed heroes anywhere. Since D-217, it reaches 100 km round every planted flag.                                                                                                                                                    |
| D-196 | A lived-in world near the camera: routines at fountains, markets, gates, roads and open dungeons, with gear matching the hero's level.                                                                                                                                          |
| D-197 | Graves of heroes who die for good hold their gear and a journal that can become quests.                                                                                                                                                                                         |
| D-198 | Groups: heroes of the faction follow in roles (tank, healer, damage); the player can switch control to any member mid-fight.                                                                                                                                                    |
| D-199 | Simulated heroes compete with the player for rare monsters and loot.                                                                                                                                                                                                            |
| D-216 | No enemies in the heartland, behind the border keeps.                                                                                                                                                                                                                           |
| D-217 | Every rally flag keeps a reach of 100 km.                                                                                                                                                                                                                                       |

## Recommendation

### 1. Two tiers: the field and the individuals

The world does not keep a person for every adventurer. It keeps **counts**, and makes a person only when the player looks. A census office, not a crowd: the field knows that 41 level-30 wardens of the Tide Courts are hunting in the Oskel Waste today, and it knows nothing about any one of them until the player asks.

#### The population field

**Cells.** A region cell is a zone (D-044): it carries a level band, a faction's control and the places adventurers use (settlements with inns, roads, hunting grounds, delves). Until zones move into the graph in phase 4, the prototype groups a town's villages and hamlets into stand-in cells of about a zone's size.

**What a cell holds.**

| Part       | Contents                                                                                                                                                               |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Census     | Counts by level band (ten bands of ten levels), class and faction: one stratum per combination, about 400 integers per cell                                            |
| Activities | Counts by level band, faction and current activity (traveling, hunting, questing, delving, resting, at a world event, in PvP), with a daily rhythm: inns fill at night |
| Held out   | How many of each stratum are individuals right now (instantiated or persistent), so the census and the individuals always add up                                       |
| Effects    | The cell's share of the world-level effects below                                                                                                                      |

Counts are integers; a field of a million adventurers costs what a field of a thousand costs, since the work is per stratum, not per adventurer. That is what lets the world hold nominally thousands to millions. Recommendation for the default: tie the total to the world's people, about 2% of the settlements' population. Today's worlds hold roughly 1.8 million people (the settlement counts of D-067 times their populations), so about 35,000 adventurers, densest near cities and the busy bands.

**World-level effects** live in the field, so the world changes whether or not anyone is watching:

- **The shards race.** Each shard's progress per faction grows with the high-level presence in the cells round it, weighted by the faction's devotion and by the deeds of individual heroes. When a faction passes the threshold, it takes the shard: a world event, recorded as a deed (section 2).
- **Faction control.** Each cell's control follows the presence of each faction, weighted by level. A sustained shift changes control; a fortress falls when hostile pressure exceeds its defense for two ticks.
- **Cleared monster camps.** Named camps (the dioramas' threat slots, P-016) are cleared when adventurer pressure exceeds the camp's regrowth, and reoccupied in a later tick if pressure drops. Quest mobs still respawn in minutes, as in the reference games (section 7); camps are the slow, world-level layer.
- **Losses.** Each tick removes the fallen per stratum and writes them as loss deeds. Where losses gather, a graveyard grows (section 8).

**The historian's tick.** The history simulation of phase 3 does not stop at world creation. On a coarse tick (a calendar season, or shorter, open question 2) the historian reads the field (pressures, losses, control) and writes it: leveling flows from band to band, migration along the graph toward cells whose band fits, losses by danger and PvP, arrivals at faction starts, retirements, and the world-level effects. It writes the live record at the same time: wars, falls, shards taken. History keeps advancing while the player plays.

Each tick draws from `rng(worldSeed, "population-field").fork(tick)`, with binomial draws so counts stay integers and every flow balances. The same save and the same inputs give the same field.

#### Instantiated individuals

An adventurer becomes a person when the player **observes** them: as a search result (section 10), or in the world, when the player can tell who they are (a nameplate within reach, a target, a conversation). A figure on a road two kilometers away is a member of a stratum, drawn with its faction's colors and its class's silhouette; it becomes a person when the player identifies it.

**Identity is deterministic.** The _j_-th slot of a stratum in a cell has the identity `hash(worldSeed, cell, stratum, j)`, and from it a name in the culture's flavor, an appearance, traits, a home settlement and a past. The same search returns the same people.

**The sampler.** To fill a request (a search, the inn the player just entered, the road ahead):

1. List the strata that match: cells within reach, level bands, classes and factions from the filters.
2. Each stratum's capacity is its count minus those held out.
3. Draw people in a fixed order: first heroes already instantiated who match, then seen heroes (below) whose projection places them here, then fresh slots _j_ = 0, 1, 2, … A slot whose identity belongs to a seen hero is skipped: that person is wherever their own record puts them.
4. Activities and places come from a seeded permutation of the stratum's slots for the current hour, cut by the activity counts: exact counts, and a fixed place for each person (this inn, that road, the hunting ground by the ford).
5. Results are proportional to the strata's counts, so a search shows the field as it is.

Because step 4 gives each person a place, **the people the player meets are those the search shows**: in villages and towns, at the inn, the market and the shrine, and on the roads between. A search for adventurers resting in Brann's Ford lists Aren Holt and Sef of Varn; walking into the inn, the player finds Aren Holt and Sef of Varn at the fire, and can follow either.

#### Accounting

Instantiating a hero subtracts them from their stratum; releasing them adds them back. Samples never exceed what the field holds. Scarcity is a feature: if the field holds three level-60 priests near the frost shard, a search returns three, and the player has to choose among them or go elsewhere.

#### Seen-hero records

Every hero ever shown leaves a compact record: identity, level, place and time, about 24 bytes. When a released hero turns up again, the sampler **advances them abstractly** from that snapshot:

- **Level** rises at the field's rate for their band over the elapsed active time; it never falls.
- **Place** follows a seeded walk over the cell graph, biased toward cells whose band fits, no faster than travel allows.
- **Death** follows the field's hazard, and a projected death must claim an unclaimed loss deed in a cell and season on the path (section 2); with none to claim, the hero lives.
- **Room in the field.** The hero appears only in a stratum with capacity; otherwise they are elsewhere, out of sight, which contradicts nothing.

The projection draws from the hero's identity and the time bucket, so two searches in the same hour agree, and each sighting updates the record, so the next projection starts from what the player last saw. A hero therefore never regresses, never returns from a death the player learned of, and never appears in two places at once.

#### Persistent heroes

**Followed heroes become persistent** (D-166): the player marks a hero to follow with a star, from the roll, a nameplate or a notification, and the hero is held out of the field for good and simulated individually in the abstract tier (section 4). Following is a choice: playing a hero or meeting one makes them easy to follow, never followed by itself. _Met_ means the player's adventurer interacted with them: spoke, traded, grouped, fought beside or against them, rescued or was rescued by them; passing them on a road makes a seen record. A hero the player plays or meets and does not follow returns to the field with a seen record when the player moves on. Persistent heroes contribute to the field's effects as individuals: their pressure counts in their cell, and their deeds are named.

#### An example

The player's adventurer, Ysolde Marr, stands in the Varden foothills. A search for priests of levels 58 to 62 within reach returns three: the field holds exactly three in the cells round the frost shard. The player follows Maren Holt (persistent from now on) and closes the search; Iselt of Varn and Corvane are released, with seen records. A season later the same search returns two: Iselt, now level 61 at the same shrine, and a fresh priest who moved in from the east. Corvane is gone: the tick recorded a loss among the level-60 priests near the shard, and Corvane's projection claimed it. His record now says he fell on the glacier road in the spring of 315, and his grave stands there.

### 2. Backstories that agree with the record

The historian records deeds by unnamed adventurers: "an adventurer of the Ember Covenant slew the warlord of Kessmoor"; "a company of the Tide Courts bound the aspect of frost"; "four adventurers fell at the Kessar Arches in the spring of 314". Each deed keeps its time, place (cell), faction, a level range (the deed's difficulty), the number of adventurers it took, and a list of claimants, empty at first.

When a hero is instantiated, the backstory generator runs their likely past backward: a level curve and a route from their home settlement to where they stand. It then claims unclaimed deeds that fit that past (level, faction, region, time), at most a few, likelier for deeds of renown. The claim writes the hero's identity into the deed, so it persists after the hero is released, and the hero's chronicle cites it. The past matches the record because it is made of the record.

Claims follow three rules: a deed takes at most as many claimants as it took adventurers; a hero's claimed deeds never overlap in time at different places; and a seen hero may claim only deeds along their projected path between sightings. Loss deeds take claims too: a projected death (section 1) claims one, and a new hero may claim fallen kin, which is how heroes find their grudges (section 8).

### 3. The adventurer model

An adventurer is one record, the same for the player's adventurers and for everyone else the player can see. The player is a controller attached to a record, never a special kind of character. That rule makes jump-in, persistence and later multiplayer the same problem.

| Group     | Fields                                                                                                                                                                                                                                  |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity  | Identity hash (section 1); name from the culture's naming flavor (D-062, P-013); culture, faith, faction; home settlement; birth time; family links (parents, siblings, children); an appearance seed for the figure                    |
| Stats     | Class (D-053's trinity to start), level, experience, attributes and abilities (P-003); health and resources                                                                                                                             |
| Gear      | Item ids per slot, a gear score, bags, gold, consumables, a mount; heirloom flags (section 8)                                                                                                                                           |
| Knowledge | Places, routes, flight nodes, portal destinations and rumors this adventurer knows, shard rumors among them (Section 10 of the design: knowledge is uncovered)                                                                          |
| State     | Position (section 4), activity, party, status (`active`, `resting`, `waiting`, `desperate`, `captured`, `dead`, `retired`), standing order (section 5), controller (`sim` or a human's id), tier (`seen`, `instantiated`, `persistent`) |
| Mind      | Traits, goals, relations (at most eight: friend, rival, mentor, nemesis), renown                                                                                                                                                        |
| History   | Claimed deeds (section 2); for persistent heroes, the chronicle's event log (section 9)                                                                                                                                                 |

A seen record holds only the first and the last of these in compact form; everything else regenerates from the identity, which is why a record can be 24 bytes.

**Traits** are seven axes in [−1, 1], derived from the identity with priors from culture and faith (a devout people breeds more devout adventurers), and inherited half from a parent (section 8). Each axis weights a set of choices.

| Axis                  | Drives                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------ |
| Bold ↔ cautious       | How far above their level they hunt; when they flee; whether they enter a contested zone               |
| Greedy ↔ generous     | Loot and gold in the utility of a quest; selling versus giving; whether they share a heirloom          |
| Devout ↔ skeptic      | Pull toward temples, pilgrimages and shards; reaction to a faction's holy war                          |
| Loyal ↔ independent   | Answering faction calls (sieges, defenses); staying in a party; the chance to defect (open question 1) |
| Wanderlust ↔ homebody | The cost of distance; how often they cross the sea; returning to the home settlement                   |
| Social ↔ solitary     | Forming and keeping parties; taking group quests and delves                                            |
| Honorable ↔ ruthless  | Whether they attack weaker hostile adventurers in PvP; renown lost or gained from such fights          |

**Goals** form a stack. A _life goal_ comes from traits and background (wealth, glory, faith, revenge, knowledge, the safety of home) and changes rarely: a death in the family can turn glory into revenge. A _current goal_ serves it and lasts days of world time: reach the next level band, finish a regional chain, follow a shard rumor, avenge a friend. An _activity_ serves the current goal and lasts minutes to hours: travel a route, hunt in a zone, take a quest, delve, rest, join a world event, skirmish.

**How traits drive choices.** One decision layer, shared by persistent heroes in the abstract tier and by heroes at full fidelity (section 4), scores candidate activities by utility: a weighted sum of features, with weights from traits and the life goal. A zone choice, for example, scores the level fit (a peak at the adventurer's level plus two levels times boldness), the travel cost (road distance times one minus wanderlust), the expected loot (times greed), the faction's interest in the zone (times loyalty) and the shard rumors it holds (times devoutness). The choice is a seeded softmax over the scores, so two adventurers of the same level and class still go different ways, and the same adventurer makes the same choice when the world replays. Take Tovan Oskel, level 22, bold 0.8, wanderlust 0.7: he crosses to the next continent four levels early and dies there, or comes back a legend. His cautious party mate stays and grinds.

The field's flows use the same layer in aggregate: migration toward a cell weights its band fit and distance with the traits' population means, so a projected hero and the field move alike.

### 4. Fidelity levels for individuals

The field has no fidelity levels; it is one coarse model. The levels below apply to individuals. The abstract tier is deliberately inexpensive: a discrete-event simulation that touches a hero only when their current activity ends, a few times a world hour, so a thousand followed heroes cost less than the frame's shadows.

| Level    | Who                                                              | How                                                                                                                                             |
| -------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Seen     | Every hero ever shown, released                                  | A 24-byte record, advanced by projection when sampled again (section 1)                                                                         |
| Abstract | Persistent heroes away from the player                           | A discrete-event simulation over the world graph: one activity at a time, a pre-rolled outcome that stays private until it resolves             |
| Tracked  | Instantiated and persistent heroes within about 4 km             | A continuous position along a road's polyline or round a hunting anchor; drawn as figures (impostors beyond about 1 km); outcomes from rolls    |
| Full     | Within about 400 m, in the same dungeon or in the player's party | The decision layer drives the ground controller (`src/game/character/`) through the same intent a human's input gives it; the full combat rules |

**The abstract tier's activities.**

| Activity | Duration from                              | Outcome rolled from                                                                                    |
| -------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Travel   | Edge lengths and the mount's speed         | Encounters as a Poisson process along the route, at a rate from each zone's danger and the time of day |
| Hunt     | The current goal, one to three world hours | The zone's mob families and band (D-063); kills, experience, loot; a chance of a lost fight            |
| Quest    | The quest template's estimate              | Success, failure or a lost fight; per-adventurer quest state (section 7)                               |
| Delve    | The site's size (P-021, P-025)             | As a party; per-room rolls; the best loot and the highest risk                                         |
| Rest     | Night, wounds, selling, training           | Safe in a settlement                                                                                   |
| Event    | The world event's schedule                 | A share of the event's outcome                                                                         |
| Skirmish | PvP encounters in contested zones          | The fight table for the two sides (section 6)                                                          |

**Calibration, not guesswork.** The game's rules are headless (D-083), so the full combat rules can play thousands of fights without a frame. A calibration harness plays, for a grid of class, level difference (−5 to +5), gear tier, encounter template and party size, a thousand fights each, and records the win rate, the health left and the duration. The abstract tier interpolates those tables, and the field's hazards and leveling rates derive from them, so the field, a projection, an abstract hero and a hero at full fidelity play statistically the same game. The tables carry a hash of the combat tuning; a test fails when the tuning changes and the tables do not.

**Promotion and demotion.** For a persistent hero, as before: promotion resolves the position, maps the activity to a behavior, discards the private pre-roll (a pending fight is instantiated from the encounter designer's templates at the health the elapsed time implies) and copies health and resources; demotion waits until the hero is out of combat and at least 20 s after promotion, snaps the position to the graph, and resumes the activity with a fresh roll for the remainder. Promotion at 400 m and demotion beyond 600 m keep a hero walking beside the player from flickering. For an instantiated hero who is not persistent, demotion past tracked range is a release (section 1).

**Routines near the camera** (D-196). Tracked and full-tier heroes out of combat follow simple routines keyed to the settlement's places and the hour: they idle at the fountain or the well, browse the market stalls, enter and leave by the gate, drink at the inn at night, walk the roads between settlements, and fight their way through open dungeons (P-025's underground sites; an instanced dungeon, if the game has any, shows no strangers). A routine is a short script of waypoints and dwell times on the ground controller's intent. The activity counts of section 1 decide how many heroes run each routine, so a busy market at noon and an empty one at dawn both match the field. Each hero's gear matches their level, from the item generator at that level (as expected value until package 17).

**Groups** (D-198). The player's hero can group with heroes of their faction, up to a party of five as in the reference games (recommended), who follow in a role: tank, healer or damage. A follower runs at full fidelity on a role script over the decision layer: the tank holds the group's target and stands between it and the others, the healer keeps the lowest member alive, damage attacks the tank's target. Mid-fight, the player can take control of any member; the hero they leave becomes a follower in their own role, and the fight goes on without a pause. Grouping is meeting (D-166), so a member is easy to follow; a member nobody follows returns to the field when the group breaks up. Ysolde Marr, a healer, loses her tank at the Kessar Arches; the player switches to Tovan Oskel, the group's warrior, pulls the wraiths off her, and Ysolde heals under her own script. Control passes only to members within the level gate (D-194).

**Invariants**, each a test:

- **Committed events never change.** A promotion never rewrites a chronicle entry or a notification already shown.
- **What the player saw persists.** A hero the player saw fall stays fallen; a seen hero never regresses (section 1).
- **No pop.** A figure's position jumps at most 0.5 m at a tier change.
- **Conservation.** A round trip between levels neither creates nor loses experience, gold, items or field counts.
- **Statistical equivalence.** Outcomes at each level match the full tier within a tolerance (the calibration).

**Determinism.** Individuals draw from `rng(worldSeed, "adventurers").fork(identity)` with a roll counter per persistent hero stored in the save; the field from its own stream (section 1). Once the player acts the world diverges, but the same save and the same inputs give the same world, which is what tests, bug reports and multiplayer need. This extends Rule 5 to `src/game/population/`; the full tier's combat rolls may keep `Math.random` under D-083, or follow the same streams (open question 9).

### 5. Time

| Mode                                                                      | Clock                                                                                                                              |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Controlling an adventurer (on foot, mounted, on a mount the player flies) | Normal speed; no acceleration. Pause is allowed in single-player.                                                                  |
| Passive travel (flight path, ship, airship)                               | The player may accelerate (a passage in about 30–60 s, or D-058's transition) or switch to another hero; the traveler stays aboard |
| Observer mode (no adventurer controlled; the free camera, the roll)       | Pause to 256× (`TIME_RATES`), as D-149 has it; drops to 1× when a subscribed hero becomes desperate (open question 3)              |
| The game closed                                                           | Nothing. The world stops and resumes where it left off: the field, the persistent heroes and every timer are saved as they stand   |

What "normal speed" means is itself open (D-159): today 1× is one world second per real second, so a world day lasts a real day.

**Leaving a hero.** When the player switches away from a hero, including mid-journey on a ship or a griffin, they plant a rally flag where the hero stands (section 10), give the hero a standing order (below), and the hero falls under the uncontrolled rules, permadeath included wherever the order takes them into danger. A followed hero carries on in the abstract tier: the passenger arrives at the far port and does as ordered, and the "in danger" and "died" events are on for every followed hero the player has controlled, so the player hears when one of them needs help. A hero the player leaves without following returns to the field (open question 8 asks whether the flag should offer Follow ticked). No switching away while in combat, as no logging out in the reference games, except to another member of the hero's group (D-198, section 4).

**Standing orders** (D-181, D-192). Leaving a hero is a small dialog: the rally flag goes down, Follow is offered, and the player picks what the hero does next. The order becomes the hero's current goal (section 3); their traits decide how they carry it out.

| Order            | What the hero does                                                                                               | Risk                                                  |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Keep adventuring | Pursues their own goals, as any simulated hero: levels, quests, travels                                          | The uncontrolled rules, permadeath included; boldness |
| Rest in town     | Stays at the nearest inn until the player returns                                                                | None                                                  |
| Settle down      | Takes up a trade or a farm in the nearest settlement (below); the player can call them back                      | None                                                  |
| Retire           | Becomes one of the settlement's people, an innkeeper or a trainer, and gives quests to the player's other heroes | None                                                  |

Every order but _Keep adventuring_ needs Follow, since nobody keeps an order for a hero the game does not track; a hero left with _Keep adventuring_ and no Follow returns to the field. D-181's _hold this ground_, _travel to_, _pursue_ and the stance are not in the list (D-192); they return only if playtests ask for them. The armies' _Enlist_ joins the list when armies come (D-168).

**Settling down** (D-180, D-192). A hero who settles down takes up a peaceful profession or a farm in the settlement nearest to where the player left them, chosen from the settlement's trades (its places and districts, Rule 14), their class and their traits: a warrior keeps the smithy or captains the gate, a healer tends the herb garden or the shrine, a ranger hunts or runs the ferry, a greedy hero keeps a stall, a homebody a farm on the edge of the village. They stand at their work in the world view, the people of a village the player has passed through. A settled hero costs nothing to simulate: no events, no danger. If war takes their settlement, they move to the nearest friendly one. **Calling them back** is a jump-in like any other: the hero takes up their gear at the level they left, and their chronicle records the years at the forge.

**Retiring** (D-193). A hero retired takes a trade the same way but leaves adventuring: they become one of the settlement's people, often the innkeeper or a trainer of their class, and keep their name, chronicle and relations. They give quests to the player's other heroes, and those quests draw on their past (section 7): Maren Holt, retired as the innkeeper of Brann's Ford, sends the player's new priest to the glacier road where she lost her companion. Any retired hero can be unretired (D-193, as refined): their trade passes to one of the settlement's own people, and quests they gave that no hero has taken end. Old adventurers in the field still retire as a flow (section 8), and the claims of section 2 may make one of them a fresh hero's mentor.

**News on arrival.** When acceleration ends, a digest lists what happened since it began, filtered by the subscriptions and by relevance: the player's persistent heroes, world events, anything at the destination. "While you sailed: the fortress of Varn fell to the Tide Courts; Maren Holt reached level 62; four adventurers of your faction fell in the Oskel Waste."

### 6. Death, the desperate state, factions and PvP

**Controlled adventurers** die as in Dark Age of Camelot (D-169): the hero is released to their bind point (the shrine or inn they last bound at) and loses some of their experience, which stays behind in a **grave** where they fell. Walking back and praying at the grave wins the experience back and removes the grave. A healer in the hero's party may raise them on the spot instead, before release, with no grave. Gear stays with the hero, and this grave holds only experience.

**What the fallen leave.** Graves, not corpses (D-169). A hero who dies for good leaves a grave with their name where they fell, holding their gear and a journal (D-197), and a deed in the record; a controlled hero's grave holds their lost experience until they pray at it. Unnamed losses in the field leave unnamed graves, which gather into graveyards where the field records many; a hero who later claims one of those losses (section 2) gives a grave a name. No bodies stay, so the tone rules hold as written.

**Journals** (D-197). The journal is written from the hero's chronicle (section 9): their last quest, a rival, an unfinished goal, a line about kin. Reading it can start a quest: finish the errand, carry the journal to kin or to the hero's home settlement, avenge them against the foe that killed them. The quest writer builds it from the same templates as other quests (section 7). Who may take the gear is open question 21.

**Who can die for good, and how.**

| Who                                         | A lost fight                                                                                     |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Field adventurers                           | A loss in the tick's aggregate, written as a loss deed                                           |
| Followed heroes of the player's faction     | The desperate state, then a roll                                                                 |
| Other followed heroes                       | The roll at once                                                                                 |
| Instantiated heroes in view, not persistent | The roll at once; a death the player sees is committed, named, and taken from the field for good |

**The desperate state.** A followed hero of the player's faction who loses a fight enters it: cornered, holding a doorway, pinned under a rockfall. The fight freezes in that tableau for a window of `D` world seconds (120 s to start). If the player jumps in before it expires, the hero is promoted, the fight resumes at full fidelity, and a loss now falls under the controlled rules: a grave and a prayer, not death. The fight's own clock stays frozen until the player has a controllable frame, so tile loading never costs the rescue. Otherwise a roll decides, weighted by level difference, class, traits and gear: _escaped_ (wounded, limps to the nearest inn), _captured_ (a rescue quest appears at the nearest hub, for the player's other heroes too) or _dead_ for good. At most three desperate states run at once; further lost fights roll at once.

**Notification timing.**

| When                         | What                                                                          |
| ---------------------------- | ----------------------------------------------------------------------------- |
| Entry (t = 0)                | A toast with a countdown and a Jump in button; the observer clock drops to 1× |
| t = D / 2                    | A reminder, if the toast was not dismissed                                    |
| t = D − 15 s                 | The toast turns urgent                                                        |
| Expiry                       | The roll; the outcome in the news log                                         |
| Mid-fight (the player's own) | A badge only, no toast; the player may finish their own fight first           |

Several desperate states within 5 s merge into one toast with a list.

**An example.** Ysolde Marr, a level-34 healer the player controlled last week and left at the Kessar Arches, loses an abstract fight against ash wraiths at 14:02. The player is aboard a ship with Tovan Oskel, at 64×. The clock drops to 1× and a toast reads "Ysolde Marr is cornered by ash wraiths at the Kessar Arches · 2:00 · Jump in". At 0:41 the player clicks. Tovan stays aboard under the simulation; the tiles at the Arches load in 2.8 s, and the fight resumes with Ysolde at 18% health. She falls anyway, wakes at the shrine of the Arches, walks back to pray at her grave and wins her experience back.

**Tuning the rates.** Deaths set the pace, so tune them from a target. If an adventurer is active eight world hours a day and half should survive 250 active hours, the hazard is ln 2 / 250 ≈ 0.0028 per active hour: the field loses about 2.2% of its active adventurers per world day, and arrivals must replace them. Desperate states come only from persistent heroes: with 40 of the player's faction and a survival roll of 0.6, about 40 × 8 × 0.0028 / 0.4 ≈ 2 a world day. That rhythm depends on D-159 and on how many heroes the player keeps.

**Factions** (phase 3). Since D-205 the factions form round the shards, so the blocs below nucleate round each faction's patron shard and grow through the history rather than being cut from its end; P-031 holds the revision, and how shards map to factions is D-218.

1. Build a graph of the polities the record ends with. An edge's affinity is a shared faith (strong), cultural similarity, alliances and trade, minus wars and feuds, each weighted by recency.
2. Partition the polities into _k_ blocs, 3 ≤ _k_ ≤ 5, maximizing affinity within blocs, under three constraints: a bloc is connected by land or shipping route; each bloc holds at least 15% of the world's population; each bloc's territory contains a cozy start zone (the director's score, D-033).
3. Each bloc becomes a faction, named from its dominant culture's flavor and its faith ("the Covenant of the Ember Mother", "the Tide Courts", "the Free Holds"), with colors and a generated crest (no real emblems). Its capital is its largest city, or its holy city if the bloc is devout.
4. Attitudes between factions follow the summed affinity: hostile, wary or friendly. If no pair comes out hostile, the least friendly pair turns hostile, and the live record says why (a border war, a schism).
5. Territories: each zone belongs to the faction that controls most of its settlements, or none, and the field's control (section 1) moves it during play. **Sanctuaries** are the capitals' urban extents plus a margin, guarded, with no fighting between adventurers. **Borderlands** (D-213, P-031) lie at every faction border, a few zones deep round its connecting points, with border keeps (D-214); **contested zones** remain round every shard and world-event site.

The factions join the history record's public face, so the game reads them as it reads the graph (Rule 6).

**PvP rules.**

| Where                                           | Field and uncontrolled heroes                        | The player's adventurer                   |
| ----------------------------------------------- | ---------------------------------------------------- | ----------------------------------------- |
| Sanctuaries                                     | Never                                                | Never; guards strike intruders who attack |
| Heartland (behind the border keeps)             | Never: hostile adventurers do not enter (D-216)      | Never                                     |
| Border keeps                                    | Hostile adventurers never pass                       | Killed by the keep's guards (D-214)       |
| Other zones                                     | Rare encounters, more often for ruthless adventurers | Open, with level protection               |
| Borderlands, contested zones, world-event sites | Frequent skirmishes; PvP losses in the tick          | Open                                      |

**Level protection.** An uncontrolled adventurer never starts a fight with a hostile adventurer more than eight levels below them unless they are strongly ruthless (above 0.7), and such a fight costs renown. Hostile adventurers the player meets come from the same sampler as friends.

**Armies** (D-168, deferred on 2026-12-02 to after the packages below; the sketch stays for when they return). Wars between factions muster armies. In the field an army is a count drawn from the faction's cells by level band, with a marching route over the graph and a target (a fortress, a pass, a contested zone); battles resolve on the tick by the field's battle model, and their losses and victories become deeds. Followed heroes may enlist, and the player may take that role: control an enlisted hero and the battle round them plays at full fidelity, a bubble of a few dozen combatants sampled from the two armies, while the rest of the battle resolves in the field, weighted by how the bubble goes. A siege the player helped break is a deed with their hero's name on it. Niklas's reference for the feel is the large field battles of Mount & Blade II: Bannerlord, hundreds of combatants in formation with the player in the line, which sits uneasily with tab-target combat (D-038) and will need a proposal of its own (open question 18).

**One faction per game.** A game is a save of one world (D-047). The player chooses a faction when the game starts and creates and controls only its adventurers. Two games on the same seed with different factions diverge from the moment each begins.

### 7. Quests and world events

**Ordinary quests repeat for each adventurer.** Quest state lives on the individual: every hero who passes the hub in the Oskel Waste may take "Wolves at the Well". Hubs show a few heroes sampled from the cell's questing count, taking and turning in quests, which is how a theme-park MMO looks busy. Quest mobs respawn in minutes. Named camps clear and refill on the field's tick (section 1), which replaces P-016's "a cleared camp stays cleared" with a slower, world-level rule; a camp the player clears is cleared in the field at once.

**World events are shared and permanent.** A fortress falls once, for everyone; a war is declared once; a shard is taken once, though a taken shard is never lost for good: it moves to the taker's stronghold or capital (D-210). They come from the field's effects or from heroes' deeds, enter the live record as deeds, change the graph's states through the edit vocabulary the director already uses (D-045: settlement states, zone control, a ruin state through the city layer, Rule 14), and never regenerate the physical world.

**The shards are a race.** Each shard begins as a rumor (design, Section 6). Rumors spread through settlements and heroes' knowledge; the field's high-level presence round a shard is the factions' expeditions; persistent heroes, the player's among them, add their deeds by name. The director paces the race: it decides when each shard stirs and how fast its rumor spreads, so the race starts when the player starts and runs at the theme park's pace. The director ties the rivals' pace to the player's progress (D-210). A shard a rival claims moves to its stronghold or capital and becomes endgame content, a raid; only the player's faction can bind the god (D-211). P-030 holds the details.

**Quests from the living.** Heroes retired give quests that cite their own past (D-193), and the journals in graves start quests (D-197), so the population writes part of the quest log.

**Rivals for rare monsters** (D-199). Rare spawns (P-014) draw hunters: the field's high-level presence in the cell sets the chance that a simulated hero is already there, and near the player that hero is tracked or at full fidelity and may tag the monster first. The reference games' tagging rule decides: the first to strike takes the kill and the loot. A rare monster a simulated hero kills while the player is away becomes a deed ("the Ash King fell to Corvane of Varn") and respawns on its own timer.

### 8. Population, arrivals and legacy

- **Size.** The field's total follows the world's people (section 1): nominally thousands to millions, about 35,000 on today's worlds. Each faction's share follows its population, at least 15%.
- **The world at the start.** No adventurer above about level 60: the shards stir as the game begins. Levels follow a pyramid, many low and few high.
- **Warm-up.** Before the player starts, the historian runs a few ticks of the field, so the world has a past: control shifted, camps cleared, the first losses and their graves, and a stock of unnamed deeds for heroes to claim. It is a deterministic stage of world creation, under 10 s.
- **Arrivals and retirement.** Each tick, new level-1 adventurers arrive at each faction's start in proportion to its losses and its people; old adventurers retire as a flow. The player settles or retires followed heroes by standing order (section 5, D-180, D-192, D-193).
- **Heirlooms.** When a hero of some renown dies, one item becomes an heirloom: it lies in the grave with the rest of their gear (D-197) until kin or a companion take it up through the journal's quest, or the faction's hall of heroes claims it. Each time it changes hands it gains a line of history, and it scales with its bearer's level. "Kessar's Lantern, carried by three of the Marr line; laid in the hall at Varn in the year 314, taken up again by Tovan Oskel."
- **Kin, not children** (D-183, open). Whether adventurers have children is open. At one world second per real second (D-159), a child born in play comes of age after sixteen real years, and even a compressed day makes it years; lineage would also need aging and households. Recommendation: no births. A new hero may instead claim kinship with a fallen or retired hero (child, sibling, apprentice) through the claims of section 2, from a named hero's grave or an unnamed loss: the family name, half the traits, often an heirloom, and, if the kin fell to a named foe, a revenge goal. Lineage by claim costs a lookup, not a simulation.
- **Graves and graveyards.** Every named hero who falls for good gets a grave with an epitaph from their chronicle; renowned ones get a cairn or a small shrine. Unnamed losses gather into graveyards where the field records many, which is how a deadly pass earns its reputation; a hero who later claims one of those losses gives a grave a name. Graves are diorama kinds (D-070) placed at runtime from the live record, through the graph, at most one per 2 km² of a zone outside a graveyard; low-renown ones weather away after a world year. A controlled hero's grave of lost experience is a separate, personal kind that goes when they pray at it.

### 9. Chronicles

A hero's chronicle depends on their tier:

| Tier         | Chronicle                                                                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Instantiated | A past generated from the identity, folded into periods ("Came from Brann's Ford; took up the staff at seventeen"), and the claimed deeds by name |
| Seen         | The same, plus the sightings and the deeds claimed between them                                                                                   |
| Persistent   | All of that, plus the full event log from the moment they became persistent                                                                       |

The persistent log has three layers, built from compact events (type, time, place, actors, values, significance; about 24 bytes each). **Folding** turns routine events into periods: "Spent eleven days in the Oskel Waste, rising from level 14 to 17." **Notable events** above a significance threshold become sentences from templates with the naming system's grammar (D-056: no language model). **Arcs** come from a story sifter that matches patterns over the log, as in Kreminski and colleagues' _Felt_ (ICIDS 2019) and Ryan's work on curating simulated storyworlds (dissertation, UC Santa Cruz, 2018): a rivalry, a revenge, a mentorship, a reversal of fortune.

Deeds above a world significance threshold enter the history record's live part, so the quest writer and the tavern rumors can cite them: "They say Ysolde Marr held the Arches alone."

**The timeline** shows a life over world time: the level curve, a band colored by the level band of the zone the hero stood in, and glyphs for deeds and notable events; brushing a span draws that stretch of the trail on the map. For a seen hero the curve is known only at sightings and claimed deeds, so the timeline draws those as points and the projected spans between them as dashed, widening bands: the uncertainty the player is looking at is real, and the next sighting narrows it. Several timelines stack as small multiples aligned on world time. The field gets two views of the same form: adventurers by level band per faction over time, and one strip per shard with each faction's progress.

### 10. Search, reach and subscriptions

**The roll of adventurers** is a panel in the world view and the map.

- **Results.** About 100 heroes of the player's faction at a time, at or below the highest level the player has reached with any hero (D-194), sampled from the field (section 1) within reach, proportional to the strata's counts, familiar faces first. Results the player does not follow are released when the player moves on (closes the panel, replaces the query, or takes over a hero). Refining the search keeps the results that still match, releases the rest and samples new heroes to refill the list, within field limits.
- **Filters.** Name (among seen and persistent heroes); level range, up to the gate; class; region (cell, zone, near a point); current activity; status; renown.
- **Detail.** The figure, stats, gear, traits in words ("bold, devout, generous"), goals ("seeks the shard of frost in the Varden Range"), relations, claimed deeds, the chronicle and the timeline; buttons **Follow** (a star: the hero persists and their events reach the player), **Watch** (the observer camera) and **Jump in**.
- **The field on the map.** A density layer of the field within reach, by level band, faction or activity, shows where to search before the player searches.

**Reach and rally flags** (D-167, D-195). Whenever the player leaves a hero, they plant a rally flag where that hero stood. The search covers the cells within about 100 km of any rally flag the player has planted (one flag covers about 31,000 km², some 35 zones), and the player can always return to a previous flag, so the progress made across the world is kept (D-217, restoring D-167 after D-195).

**The level gate** (D-194). The highest level the player has reached with any hero caps the search: a player whose best is 34 finds heroes up to 34. Higher heroes still walk the world, and the player meets, follows and groups with them, but takes them over only once the gate reaches their level. The gate gives the theme park's order to the roll: the player cannot skip to level 90 by searching for it. Followed heroes can be taken over wherever they are, and leaving them plants a new flag.

**Flags on the globe** (D-182). Rally flags stand on the globe as 3D pins in the faction's colors, seen on the world map and from orbit at a size that stays readable: one pin for every flag, a brighter one for the hero the player controls, a line through the flags in the order they were planted, and a faint disk round the flag the search reaches from. The pins show where the player is and how far they have come; clicking one searches round it or takes over a followed hero standing there. The player's world therefore opens as their heroes travel: a followed courier who sails to the far continent and is played there carries the player's reach to it. **Portal magic** extends it: a persistent hero of high level with portal magic (P-003's class design decides who) adds a 100 km reach round each portal destination they know (capitals, attuned portal rings, P-026). Hostile factions' heroes never appear in results (D-195); the player meets them in the world.

**Subscriptions** are rules: _who_ (one followed hero, or a filter over followed heroes such as "the heroes I follow, level 40 and up") × _what_ (event types) × _how_ (toast, log only, or toast and slow the clock). Event types: in danger (desperate), leveled up (every level or every tenth), entered a delve, found or joined a shard event, died, won or lost in PvP, captured, retired, heirloom passed; and world events from the field anywhere: a fortress falls, a war begins, a shard is taken. Following a hero subscribes the player to their "in danger" and "died" events, and to the rest by choice; everything else starts quiet. Field adventurers have no individual events; their losses reach the news as counts.

**Delivery.** Toasts queue by priority (danger, then world events, then milestones), at most one every 8 s except danger, and merge within 5 s. While the player controls an adventurer, toasts sit small in a corner and never take focus. Everything also goes to a news log. Jump in is one click from the toast, the log, the roll and the map.

### 11. Multiplayer later

Nothing here builds multiplayer, but five rules keep it possible:

1. **Controllers.** Every individual has a controller slot: the simulation or a human. The simulation drives full-tier heroes through the same intent a human's input gives the ground controller (`src/game/character/controller.ts`).
2. **Commands and authority.** Every change to the world's state, including every instantiation and release, is a command applied by one authority; the views only read. In single-player the authority runs in the browser (the main thread for the full tier, a worker for the field and the abstract tier).
3. **One ledger.** The field's accounting is global: two humans who search the same cell draw from the same counts, and a hero instantiated for one is held out for both.
4. **Bubbles and reach.** The full tier is the union of the bubbles round every human's adventurer and camera; each human has their own reach.
5. **Time.** Acceleration needs every human in observer mode or passive travel; pause needs all of them.

Static hosting (Rule 8) has no server, so a later multiplayer needs peer connections with a host browser as the authority, and those need a signaling step (open question 13). Seeded rolls per individual and per tick also allow a lockstep design instead.

### 12. Performance budgets

On the reference laptop (the G14, D-134), full screen.

| Item                         | Budget                                                                                                  |
| ---------------------------- | ------------------------------------------------------------------------------------------------------- |
| The field                    | About 3 KB per cell (some 3 MB a world), whatever the population; a tick ≤ 200 ms in a worker           |
| Search                       | Sample, name and backstory 100 heroes, claims included, in ≤ 30 ms in the worker                        |
| Seen records                 | ≤ 32 bytes each; 200,000 in ≤ 7 MB; projecting those within reach ≤ 10 ms, indexed by last cell         |
| Deeds                        | ≤ 24 bytes each; losses folded per stratum and tick, with a count that claims decrement                 |
| Persistent heroes            | Up to 1,000 in the abstract tier, in a worker, under 2% of a core at 1×, keeping up at 256×             |
| Instantiated at once         | ≤ 100 in the roll and ≤ 200 tracked round the player; ≤ 0.3 ms per frame for the tracked positions      |
| Full tier                    | At most 24 heroes besides the controlled one; ≤ 2 ms of the main thread per frame                       |
| Promotion, demotion, release | ≤ 0.5 ms each; at most 4 per frame, staggered                                                           |
| Jump-in                      | ≤ 1 s to a controllable frame within the same zone; ≤ 5 s across the world with the world cached        |
| Saves                        | Incremental (the field, the persistent heroes, the seen records, the deeds); an autosave blocks ≤ 50 ms |
| Warm-up at world creation    | ≤ 10 s in a worker                                                                                      |

The field makes population size free; the budgets that bind are the full tier's minds, the renderer's figures and the growth of the seen records over a long game.

### 13. What this changes in earlier decisions

| Earlier                                    | Change                                                                                                                                              |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-027, five pillars                        | Six (D-148)                                                                                                                                         |
| D-031, the shards and the final battle     | The shards are a race carried by the field; a claimed shard moves to the rival's stronghold; only the player's faction binds the god (D-210, D-211) |
| D-033, one cozy start                      | One start per faction (open question 5)                                                                                                             |
| D-034, level bands from one start          | Bands from several starts, with contested zones where they meet (open question 5)                                                                   |
| D-036, three layers of quests              | Ordinary quests repeat per adventurer; world events are a fourth, shared layer (D-150)                                                              |
| D-046, the history simulation              | The historian keeps running during play, on the field's tick (D-160)                                                                                |
| D-047, profiles hold worlds and characters | Holds: the characters are the world's heroes of one faction; the save holds the field, the persistent heroes and the seen records                   |
| D-058, crossings as transitions            | Holds; a passage may also play accelerated, or the player switches hero (D-164)                                                                     |
| D-083, `Math.random` outside the director  | The field and the individuals draw seeded streams (D-151, D-160); the full tier's combat is open question 9                                         |
| D-148, any adventurer of the faction       | Within reach of a rally flag, or followed anywhere (D-163, D-167)                                                                                   |
| D-154, hundreds to thousands               | Superseded by the field (D-160)                                                                                                                     |
| D-155, a search over all adventurers       | About 100 at a time, within reach (D-163), of the player's faction and up to their highest level (D-194, D-195)                                     |
| D-153, contested zones                     | Borderlands at every faction border, with border keeps (D-213, D-214); factions form round the shards (D-205)                                       |
| D-167, reach round every flag              | Holds (D-217), after D-195 had narrowed it to the last controlled hero                                                                              |
| D-169, nothing looted from the dead        | Graves of heroes who die for good hold gear and a journal (D-197)                                                                                   |
| D-181, six standing orders                 | Four (D-192); retirement splits into settling down and retiring (D-193)                                                                             |
| Section 5, no switching in combat          | Switching within the group is allowed mid-fight (D-198)                                                                                             |
| P-016, a cleared camp stays cleared        | Named camps clear and refill on the field's tick; quest mobs respawn (section 7)                                                                    |
| Tone rules, no bodies that stay            | Hold: the fallen leave graves, not corpses (D-169)                                                                                                  |

### 14. Work packages

Numbered as packages here; each takes a `WP-<phase>.<n>` id when its phase opens. One package in flight at a time. **Package 1 gates the rest** (D-165): no later package starts until its checks pass.

**Phase 3, History simulation**

1. **The population prototype.** Headless, one region, in `src/game/population/` (seeded; the lint's ban on `Math.random` extends to it), with tests in `tests/population/` and a soak tool `tools/population.preview.ts`. One region of a real seed's world graph, with stand-in cells (a town's villages and hamlets grouped to about a zone's size), stand-in factions (two or three), the trinity of classes and level bands by road distance from a stand-in start; and a small synthetic fixture for unit tests. It builds the field and a configurable tick (leveling, migration, losses, arrivals, camps cleared, unnamed deeds); the deterministic sampler (strata, slots, the seeded permutation, activities and places); accounting; release and re-search; seen-hero records and their projection; backstory claims; followed heroes held out of the field, with the four standing orders as their goals (D-192); settled and retired heroes, any of whom can be unretired; rally flags and reach round every planted flag, the faction filter and the level gate (D-194, D-195, D-217). No rendering, no interface. **Automated checks:**
   - _Determinism_: the same state and query give the same heroes in the same order, a thousand times and across a save and reload.
   - _Accounting_: random sequences of 100,000 operations (search, refine, release, follow, unfollow, tick, plant a flag, return to a flag) keep every stratum non-negative, keep field plus held out equal to the total, and never sample past capacity; a stratum of three yields at most three.
   - _Field balance_: every tick's change equals arrivals minus losses minus retirements; over a simulated year the total stays within 10% of its target, the level distribution settles, and no stratum runs away or dies out.
   - _Hero consistency_: over 10,000 searches across 365 simulated days, no hero's level falls between sightings; no hero appears after a death they claimed; no hero appears in two places at once or moves faster than travel allows; no list shows a hero twice; no deed takes more claimants than it took adventurers; no hero holds overlapping deeds in different places.
   - _Agreement_: seen heroes' projected leveling and death rates match the field's flows within a tolerance.
   - _Gates_: no search returns a hero of another faction, above the player's highest level, or in a cell beyond 100 km of every rally flag, except followed heroes.
   - _Budgets_: search and tick within the budgets of section 12, scaled to the region.

   _Done when:_ every check passes on five seeds, and a report (`tools/out/population-<seed>.md`) shows the field over time and a sample of hero histories with their sightings and deeds.

2. **Factions round the shards.** The derivation of section 6 as P-031 revises it (D-205, D-218): blocs nucleated round the shards, names, capitals, sanctuaries, attitudes, territories; needs the shards placed (P-030, package 2); P-031 holds this package as its package 1; in the record's public face; a map overlay. _Done when:_ on ten seeds every world has 3–5 factions, each with a capital, at least 15% of the population and a start-zone candidate.
3. **The live record and deeds.** The history record accepts events appended during play, deeds with claimants, and world-state edits through the graph (settlement states, zone control, camps, graves), saved incrementally. _Done when:_ a scripted fortress fall changes the settlement's state in the world view and the map, survives a reload and appears in the record as a claimable deed.
4. **The field at world scale.** The prototype's field over the whole world, the historian's tick during play, the warm-up, the world-level effects (control, camps, losses, spell use for P-030's resonance; the shards race waits for phase 9). _Done when:_ a simulated year at world scale passes package 1's checks within the budgets.

**Phase 4, Director and zones**

5. **Faction starts and contested zones.** A cozy start per faction; level bands from several starts; home, contested and sanctuary zones in the graph, which P-031's borderlands and keeps (its package 4) then build on; the field's cells become the zones. _Done when:_ on ten seeds each faction has a start scored cozy and a path of bands to the cap, and the contested zones lie where hostile territories meet.

**Phase 5, Adventurers, character and combat**

6. **The adventurer record.** Section 3's record for instantiated, seen and persistent heroes; the player's creation screen writes the same record; the save holds the persistent heroes and the seen records. _Done when:_ a created hero and a thousand sampled ones round-trip through the save, and a sampled hero regenerates identically from their identity.
7. **The decision layer.** Utility scoring for zones and activities, shared by the abstract and full tiers and, in aggregate, by the field's flows. _Done when:_ trait sweeps change choices in the expected direction on fixed seeds.
8. **The calibration harness.** Headless full-tier fights over the grid of section 4; the tables, their tuning hash, and the field's rates derived from them. _Done when:_ abstract and full outcomes agree within the tolerance on a held-out grid.
9. **Persistent heroes.** The inexpensive abstract tier for followed heroes, in the population worker. _Done when:_ 1,000 persistent heroes run within budget at 256× and a rerun from the same save gives the same world.
10. **Heroes in the world.** Instantiation from the sampler round the player; the tracked and full tiers; release; their figures in the world view. _Done when:_ the invariants of section 4 pass, the heroes at an inn are those a search there lists, and a headless render shows a road with heroes at three distances.
11. **Control, switching and reach.** Create, take over, jump; following; rally flags and reach; the observer camera; the time rules of section 5; the four standing orders, settling down and retiring; release, graves and prayer; the rally flags as pins on the globe and the map. _Done when:_ the browser smoke test takes over three heroes, one beyond reach through a follow, within the jump-in budget.
12. **The desperate state and the news.** Timers, toasts, the news log, the subscription engine, the clock's drop to 1×. _Done when:_ a scripted lost fight raises the toast at the right times and a jump-in turns a loss into a grave.
13. **PvP.** Hostile encounters in the field and among individuals, guards, sanctuaries, border keeps (P-031), level protection. _Done when:_ the rules of section 6 hold in a soak of a simulated season.
14. **The roll of adventurers.** The panel of section 10: results within reach and the level gate, release and refine, filters, detail, follow, watch, jump-in, the rally flags, the field's density layer on the map. _Done when:_ search stays within its budget and package 1's consistency checks pass when driven through the panel.
15. **Groups.** Grouping with heroes of the faction as followers in roles; role scripts on the decision layer; switching control within the group mid-fight (D-198). Needs packages 7, 10 and 11 and P-003's roles. _Done when:_ a scripted fight of a group of three against an elite plays with each role doing its job under its script, and a switch of control mid-fight keeps section 4's invariants (no pop, conservation) without a pause.
16. **Routines near the camera.** The routines of section 4 for tracked and full-tier heroes at the settlement's places, on the roads and in open dungeons, with gear by level (D-196). Needs package 10, the settlements' places (WP-2.4) and the underground sites of phase 4 (P-025). _Done when:_ headless renders of a town at noon and at night show heroes at the well, the market and the inn in the numbers the field's activity counts give, each in gear of their level.

**Phase 6, Quests, settlements and chronicles**

15. **Quests for everyone.** Per-adventurer quest state; abstract quest outcomes; hubs that show heroes at work; quests from heroes retired and from graves' journals (D-193, D-197). _Done when:_ persistent heroes take and finish the quests the quest writer generates, at rates that match the full tier.
16. **Chronicles and timelines.** Generated pasts, claimed deeds in prose, folding, templates, the arc sifter, the timeline with its uncertain spans, small multiples. _Done when:_ twenty sampled heroes and twenty persistent ones each read as a coherent life on review, with no claim that contradicts the record.

**Phase 7, Gear, loot and legacy**

17. **Gear in the simulation, heirlooms, kin, graves.** Loot from the item generator for individuals and as expected value in the field; graves that hold gear and journals (D-197); section 8. _Done when:_ a simulated year leaves graves, graveyards and heirlooms within the density caps, and a heirloom's history reads correctly across three bearers.
18. **Rivals for rare monsters.** Rare spawns, tagging, the field's hunters near the player, deeds for rare kills (D-199). Needs packages 4, 10 and 17 and P-014's rare spawns. _Done when:_ in a soak of a simulated season, rare monsters near the player fall to simulated hunters at a rate that follows the cell's high-level presence, and every kill made while the player is away is a deed.

**Phase 8, Travel network**

18. **Passive travel and portal reach.** Flight paths, ships and airships with acceleration or a switch; the arrival digest; portal magic's reach. _Done when:_ a crossing at full acceleration stays within budget, the digest names the subscribed events of the passage, and a portal-capable hero opens a search at a capital beyond reach.

**Phase 9, The sundered god**

19. **World events and the shards race.** Sieges and fortress falls, wars between factions, the shard rumors' spread, the field's expeditions, the race's state on the map. _Done when:_ in a soak of a simulated year, world events change the world through the live record only, and the race advances at the director's pace.

**Later: armies and battles** (D-168). Musters from the field, marches over the graph, the field's battle model, enlisting followed heroes, and the player in the line of a large battle; after a proposal of its own, not before phase 9.

**Phase 10, Validation and polish**

20. **The long soak.** A long game at full acceleration: budgets, the balance between factions, loss and arrival rates, the growth of the seen records and the deeds; a review of the multiplayer rules of section 11 against the code.

## Open questions

1. **Faction switching.** (a) New game only; (b) a costly defection: a quest chain that moves the player and their controlled hero to another faction, with renown lost, former allies hostile and every other hero of the old faction out of reach; (c) one hero defects and leaves the player's control, joining the other side under the simulation. Recommendation: (a) in phase 5; the simulation may produce (c) among uncontrolled heroes as a story; revisit (b) after playtests. Decision log D-158.
2. **What "normal speed" is, and the tick's length.** One world second per real second, as today, or a compressed day (four real hours to a world day, so 6×)? The historian's tick depends on the answer: at 1:1 a calendar season is about three months of real play, so a seasonal tick would never fire within a session. Recommendation: prototype both speeds in phase 5 with package 4's field running, and choose the tick with the speed so a session of a few hours sees several ticks (about a world hour at 1:1, a few world hours at 6×); the historian still summarizes history by seasons over many ticks. Decision log D-159.
3. **Observer mode's clock.** D-149 lets time run, and accelerate, while the player controls no one; the game stops only when it closes (D-164). Should observer mode instead pause the world, so time passes only for a hero the player is playing or traveling with?
4. **Rally flags.** Answered (D-167, D-217): every flag stays and reaches 100 km. Still open: may the player take a flag down, and do flags closer than 100 km merge in the map's list?
5. **Several starts.** Level bands rise with road distance from one start (D-034). With a start per faction, a zone's band could come from the nearest start, with contested zones where bands from different starts meet; the curve's shape (P-002) then applies per faction.
6. **Can the race end without the player?** Answered (D-210, D-211): a shard a rival claims moves to its stronghold and becomes a raid; only the player's faction binds the god, and the game ends there (P-030).
7. **Knowledge.** Per hero, per faction or per player? When the player takes over a stranger, does the map they know come along? Recommendation: map knowledge per faction, rumors per hero.
8. **Following by default.** Following is the player's mark (D-166), and meeting means interacting. The leaving dialog (section 5) offers Follow; should it come ticked, so a played hero is rarely lost by accident? Recommendation: yes for heroes played more than an hour, no for brief takeovers. Is there a cap on followed heroes (about 500, say), with retired heroes outside it?
9. **Seeded combat.** Should the full tier's combat rolls also draw from the hero's stream, which allows replay and lockstep multiplayer, against D-083's freedom?
10. **Hostile factions in the roll.** Answered (D-195): not at all; the player meets hostile heroes in the world.
11. **Portal reach.** Must the portal-capable hero be the one the player controls, or does a followed one suffice? Which destinations count: only those the hero attuned, or every capital?
12. **Jumping into high-level heroes.** Answered (D-194): search and takeover stop at the highest level the player has reached with any hero.
13. **Multiplayer under static hosting.** A host browser as the authority with peer connections needs a signaling step that GitHub Pages cannot serve. Manual exchange, a third-party relay, or a small server later?
14. **Graves.** How much experience a death costs and how much a prayer wins back (all of it, as Niklas describes, or most, as a small price); whether low-level heroes lose any. Recommendation: from level 10, a tenth of a level, all of it back by prayer.
15. **Parties with the simulation.** Answered (D-198, confirmed): followers in roles, with control switching mid-fight. Still open: the party's size (five recommended, section 4).
16. **Crowding.** How many heroes may one hub or inn show before it stops looking cozy, whatever the field holds?
17. **The default population.** About 2% of the world's people, so about 35,000 on today's worlds, or a fixed figure per world?
18. **Battles, later.** Large field battles in the manner of Bannerlord against tab-target combat (D-038): a separate battle mode, or tab-target in the line? For the armies' own proposal.
19. **Lineage** (D-183). Children, or kin by claim only (recommended)?
20. **Standing orders.** Answered (D-192): four orders, without a stance.
21. **A grave's gear** (D-197). Who may take it: anyone who finds the grave, only whoever completes the journal's quest, or kin first? Recommendation: the journal's quest hands the gear over, and kin may claim an heirloom first; a grave nobody visits keeps its gear until it weathers away.

## Decision

2026-12-01, Niklas: the frame of this proposal, as D-148 to D-156, and the changes to `docs/design.md`. The same day Niklas accepted the proposal ("exciting and novel"), which settles the roadmap's placement of the packages (D-157), and revised it: the two-tier population of the field and instantiated individuals (D-160, superseding D-154), deterministic sampling with accounting, seen-hero records and persistence (D-161), backstories from claimed deeds (D-162), search and reach (D-163), no offline simulation and the rules for leaving a hero (D-164), and the population prototype first (D-165). After a second review the same day Niklas refined it: following is the player's mark and the way heroes persist, and meeting means interacting (D-166); leaving a hero plants a rally flag, and the search reaches round every flag (D-167); heroes may serve in armies, and the player may take that role (D-168); the fallen leave remains and deeds (D-169, open on how remains look under the tone rules); the prototype is phase 3's first package (D-165); the abstract tier stays an inexpensive discrete simulation. On 2026-12-02 a third review: graves, not corpses, with a prayer at the grave to win back experience and nothing looted from the dead (D-169 decided); heroes can be retired and unretired, taking up a peaceful profession where the player left them (D-180); the player gives standing orders when leaving a hero (D-181); rally flags stand on the globe as 3D pins (D-182); armies and battles wait for later (D-168 deferred). Open: faction switching (D-158), the meaning of normal speed and the tick's length (D-159), lineage (D-183), and the other open questions above. Later on 2026-12-02 a brainstorm: four standing orders (D-192); a hero retired becomes one of the settlement's people and gives quests (D-193); search gated by the player's highest level (D-194) and kept within the faction and round the last controlled hero (D-195, with D-217 open on earlier flags); a lived-in world near the camera (D-196); graves with gear and journals that become quests (D-197); groups of followers in roles, with control switching mid-fight (D-198); simulated heroes competing for rare monsters (D-199). Magic and the shards went to P-030, factions and borderlands to P-031. Niklas's review the same day: no enemies in the heartland (D-216); every planted flag keeps its reach (D-217); "bookmarked" means followed; any hero can be unretired (D-193); switching within a group mid-fight and the level gate on takeover confirmed (D-198, D-194). Niklas's review the same day: no enemies in the heartland (D-216); every planted flag keeps its reach (D-217); "bookmarked" means followed; any hero can be unretired (D-193); switching within a group mid-fight and the level gate on takeover confirmed (D-198, D-194).
