# P-027: Living adventurers

Status: prioritized
Date: 2026-12-01
Origin: Niklas, 2026-12-01: a change to the design, with a sixth pillar (`docs/design.md`, Sections 2 and 18)
Phase: 3 (factions, the live record), 4 (faction starts, contested zones), 5 (the adventurers, their simulation, control, death, PvP, the browser), 6 (quests for everyone, chronicles), 7 (gear and legacy), 8 (passive travel), 9 (world events, the shards race), 10 (soak, balance, multiplayer review)

## Question

The world is no longer the player's alone. Many simulated adventurers live in it, in one shared timeline: they level, take quests, travel, fight, join factions and die, and their deeds enter the history record and change the world. The player creates an adventurer, takes control of any existing adventurer of their faction, or jumps between them at will, as in the jump-in model of the earlier project's air campaign. Adventurers nobody controls go on with their lives.

Niklas decided the frame on 2026-12-01 (D-148 to D-156). This proposal fills it in:

1. The adventurer model: stats, gear, goals and the personality traits that drive choices.
2. The abstract simulation, and promotion and demotion between fidelity levels.
3. The desperate state and when notifications fire.
4. How factions derive from the history simulation, and the rules of PvP.
5. Population size and spawning.
6. Legacy: heirlooms, descendants, memorials.
7. Chronicle generation.
8. The search, browse and subscription interface.
9. Performance budgets.
10. Work packages for the build order.

## What the code has today

- **No adventurers.** `src/game/` holds the ground controller (`character/controller.ts`, WP-2.21) and nothing else; `src/history/` is empty until phase 3. The shell has one walker (`src/app/walker.ts`, the `figure-walker` model spec).
- **One clock.** `WorldTime` is a float64 second count (D-002). The shell's time controls offer 1×, 4×, 16×, 64× and 256× (`TIME_RATES`, `src/app/timeControls.ts`) and drop to 1× with a notice; 1× is one world second per real second.
- **The planning interface.** The world graph (`src/world/graph/`) holds 6 cities, 54–64 towns, 2,500–2,900 villages and 10,100–11,800 hamlets per world, the aligned roads, the tracks, ports, shipping routes, bridges and named features (D-140, `docs/world-design.md`). Zones (16–63 km) are presentation data until phase 4 moves them into the graph (D-044). Everything an adventurer plans over is already a graph query (D-009, D-061).
- **A headless game.** The game's rules import neither the renderer nor the app (D-083), so they run in Node tests and workers. `Math.random` is banned only in the director; combat rolls may use it.
- **Saves.** A save record holds one character's position and heading and the world time (`SaveRecord`, `src/world/worldStore.ts`); a profile holds one world with several characters (D-047).
- **Workers.** Generation, alignment and settlement planning run in workers that exchange transferred `ArrayBuffer`s (Rule 8). Nothing runs a simulation alongside the frame loop yet.

## The decisions

| Id    | Decision                                                                                                                                                                                                                                                 |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-148 | A sixth pillar: a living world of adventurers. The player creates one, takes over any adventurer of their faction or jumps between them; the rest go on alone.                                                                                           |
| D-149 | One shared timeline. Normal speed while the player controls an adventurer; acceleration only in observer mode and in passive travel the player cannot steer (flight paths, ships, airships). The player arrives to news of what changed.                 |
| D-150 | Ordinary quests repeat for each adventurer. World events (shards, the fall of fortresses, wars) are shared and permanent; the shards are a race between adventurers and factions.                                                                        |
| D-151 | Simulation level of detail: adventurers far from the controlled adventurer and the camera run in a low-fidelity abstract simulation of seeded rolls; they become fully simulated on approach and drop back afterward without breaking consistency.       |
| D-152 | Death: controlled adventurers follow MMO rules (spirit form, corpse run, resurrection); uncontrolled ones can die for good. A lost abstract fight first enters a timed desperate state with notifications; a jump-in resolves it under corpse-run rules. |
| D-153 | Three to five factions from the history's cultures and religions, with sanctuaries in capitals and contested zones. Hostile factions may fight (PvP). The player picks one faction per game and controls only its adventurers.                           |
| D-154 | A few hundred to a few thousand adventurers, replenished as others die, with legacy through heirlooms, descendants and memorials where heroes fell.                                                                                                      |
| D-155 | A search and browse interface over all adventurers, a chronicle and a timeline for each, and subscriptions to adventurers and event types with one-click jump-in.                                                                                        |
| D-156 | Multiplayer, later, means several humans controlling adventurers in the same simulation; the design keeps that door open.                                                                                                                                |

## Recommendation

### 1. The adventurer model

An adventurer is one record, the same for the player's adventurers and for everyone else. The player is a controller attached to a record, never a special kind of character. That single rule makes jump-in, the abstract simulation and later multiplayer the same problem.

| Group     | Fields                                                                                                                                                                                                      |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity  | Stable id; name from the culture's naming flavor (D-062, P-013); culture, faith, faction; home settlement; birth time; family links (parents, siblings, children); an appearance seed for the blocky figure |
| Stats     | Class (D-053's trinity to start), level, experience, attributes and abilities (P-003); health and resources                                                                                                 |
| Gear      | Item ids per slot, a gear score, bags, gold, consumables, a mount; heirloom flags (section 8)                                                                                                               |
| Knowledge | Places, routes, flight nodes and rumors this adventurer knows, shard rumors among them (Section 10 of the design: knowledge is uncovered)                                                                   |
| State     | Position (section 2), activity, party, status (`active`, `resting`, `desperate`, `captured`, `spirit`, `dead`, `retired`), controller (`sim` or a human's id)                                               |
| Mind      | Traits, goals, relations (at most eight: friend, rival, mentor, nemesis), renown                                                                                                                            |
| History   | The chronicle's event log (section 9)                                                                                                                                                                       |

**Traits** are seven axes in [−1, 1], rolled at birth from the adventurer's stream with priors from their culture and faith (a devout people breeds more devout adventurers), and inherited half from a parent (section 8). Each axis weights a set of choices.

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

**How traits drive choices.** One decision layer, shared by both fidelity levels (section 2), scores candidate activities by utility: a weighted sum of features, with weights from traits and the life goal. A zone choice, for example, scores the level fit (a peak at the adventurer's level plus two levels times boldness), the travel cost (road distance times one minus wanderlust), the expected loot (times greed), the faction's interest in the zone (times loyalty) and the shard rumors it holds (times devoutness). The choice is a seeded softmax over the scores, so two adventurers of the same level and class still go different ways, and the same adventurer makes the same choice when the world replays. Take Tovan Oskel, level 22, bold 0.8, wanderlust 0.7: he crosses to the next continent four levels early and dies there, or comes back a legend. His cautious party mate stays and grinds.

### 2. Two fidelity levels

The record is the truth; the full simulation is a view of it that writes back.

**The abstract tier** is a discrete-event simulation over the world graph. Each adventurer holds one activity with a start time, an end time and a pre-rolled outcome that stays private. A priority queue orders adventurers by their next event. When the clock passes an event, the simulation commits the outcome (experience, loot, gold, health, a chronicle event) and asks the decision layer for the next activity. Positions are graph positions: a node, an edge with a fraction along it, or a zone anchor with an offset, always resolvable to a world point through the graph and the one height function (Rule 12).

| Activity | Duration from                              | Outcome rolled from                                                                                    |
| -------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Travel   | Edge lengths and the mount's speed         | Encounters as a Poisson process along the route, at a rate from each zone's danger and the time of day |
| Hunt     | The current goal, one to three world hours | The zone's mob families and band (D-063); kills, experience, loot; a chance of a lost fight            |
| Quest    | The quest template's estimate              | Success, failure or a lost fight; per-adventurer quest state (section 6)                               |
| Delve    | The site's size (P-021, P-025)             | As a party; per-room rolls; the best loot and the highest risk                                         |
| Rest     | Night, wounds, selling, training           | Safe in a settlement; at night most adventurers rest, so inns fill and roads empty after dark          |
| Event    | The world event's schedule                 | A share of the event's outcome (section 6)                                                             |
| Skirmish | PvP encounters in contested zones          | The fight table for the two sides (section 5)                                                          |

**Encounter outcomes come from calibration, not guesswork.** The game's rules are headless (D-083), so the full combat rules can play thousands of fights without a frame. A calibration harness plays, for a grid of class, level difference (−5 to +5), gear tier, encounter template and party size, a thousand fights each, and records the win rate, the health left and the duration. The abstract tier interpolates those tables. The tables carry a hash of the combat tuning; a test fails when the tuning changes and the tables do not. This keeps the two fidelity levels statistically the same game.

**The tracked sub-tier.** Within about 4 km of the camera or the controlled adventurer, abstract adventurers also get a continuous position: travelers move along the edge's polyline, hunters wander round their anchor in a seeded pattern. They draw as figures (impostors beyond about 1 km) and play a stock fight when their roll says they fight. Outcomes still come from the roll. The player sees a busy road from a ridge without paying for a thousand minds.

**The full tier.** Within about 400 m, or in the same dungeon or party, an adventurer gets the full mind: the decision layer drives the ground controller (`src/game/character/`) through the same intent a human's input gives it, and fights by the full rules of phase 5.

**Promotion** (abstract or tracked to full):

1. Position: already continuous in the tracked tier; else the graph position resolved through the height function.
2. Activity: mapped to a behavior (a route to follow, a zone to hunt, a quest objective).
3. The pending outcome is discarded; the full tier decides it. If the activity is a fight, the encounter designer's templates instantiate the mobs at the stored levels and at the health the elapsed time implies.
4. Health, resources and cooldowns are copied.

**Demotion** (full to abstract):

1. Waits until the adventurer is out of combat, and at least 20 s after promotion.
2. Snaps the position to the nearest graph point within 200 m, or stores a zone anchor and offset.
3. Resumes the activity with its remaining time and a fresh roll for the remainder, given the current health.

Promotion happens at 400 m and demotion beyond 600 m, so an adventurer walking beside the player does not flicker between levels.

**Invariants**, each a test:

- **Committed events never change.** A promotion never rewrites a chronicle entry or a notification already shown; pre-rolls are private until they resolve.
- **What the player saw persists.** A figure the player saw fall stays fallen; a memorial the player read stays.
- **No pop.** A figure's position jumps at most 0.5 m at a tier change.
- **Conservation.** A promotion and demotion round trip neither creates nor loses experience, gold or items.
- **Statistical equivalence.** Over many runs, abstract outcomes match full-tier outcomes within a tolerance (the calibration above).

**Determinism.** The abstract tier draws from `rng(worldSeed, "adventurers").fork(id)` with a roll counter per adventurer stored in the save. The warm-up before the player starts (section 7) is part of world creation and the same on every machine. Once the player acts, the world diverges, but the same save and the same inputs give the same world, which is what tests, bug reports and multiplayer need. This extends Rule 5 to `src/game/adventurers/`; the full tier's combat rolls may keep `Math.random` under D-083, or follow the same streams (open question 7).

### 3. Time

| Mode                                                                      | Clock                                                                                                                       |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Controlling an adventurer (on foot, mounted, on a mount the player flies) | Normal speed; no acceleration. Pause is allowed in single-player.                                                           |
| Observer mode (no adventurer controlled; the free camera, the browser)    | Pause to 256× (`TIME_RATES`); drops to 1× when a subscribed adventurer becomes desperate (section 4)                        |
| Passive travel (flight path, ship, airship)                               | Accelerated so a passage plays in about 30–60 s, or as D-058's transition; the player may jump away and leave the passenger |

What "normal speed" means is itself open (D-159): today 1× is one world second per real second, so a world day lasts a real day, and the population levels exactly as slowly as a human.

**News on arrival.** When acceleration ends, a digest lists what happened since it began, filtered by the subscriptions and by relevance: the player's own adventurers, world events, the faction's renowned adventurers, anything at the destination. "While you sailed: the fortress of Varn fell to the Tide Courts; Ysolde Marr reached level 40; two of your faction died in the Oskel Waste."

### 4. Death and the desperate state

**Controlled adventurers** die by the reference games' rules: the adventurer becomes a spirit at the nearest shrine, runs back to where they fell, and returns to life there, or accepts resurrection at the shrine for a cost. Under the tone rules (no bodies that stay), the place of death holds a marker, not a body: the adventurer's pack and a spirit lantern, gone when they return.

**Uncontrolled adventurers** in the abstract tier who lose a fight enter the desperate state: cornered, holding a doorway, pinned under a rockfall. The fight freezes in that tableau for a window of `D` world seconds (120 s to start). Then:

- **If the player jumps in before it expires**, the adventurer is promoted, the fight resumes at full fidelity, and a loss now falls under corpse-run rules: the adventurer lives. The fight's own clock stays frozen until the player has a controllable frame, so tile loading never costs the rescue; the world clock runs on.
- **Otherwise a roll decides**, weighted by level difference, class, traits and gear: _escaped_ (wounded, limps to the nearest inn, loses durability), _captured_ (a rescue quest appears at the nearest hub for any adventurer, the player's included) or _dead_ for good.

A lost fight in the full tier while nobody controls the adventurer (an adventurer the player left, or one promoted near the player) goes the same way: desperate, then the roll.

**Who gets the window.** Only adventurers of the player's faction, since only they can be jumped into; other factions' lost fights resolve at once by the roll. At most three desperate states run for the player at once; further lost fights roll at once, so the player is never asked to rescue ten people.

**Notification timing.**

| When                         | What                                                                                                                                           |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Entry (t = 0)                | A toast with a countdown and a Jump in button, for subscribed adventurers and subscribed filters; the observer clock drops to 1×               |
| t = D / 2                    | A reminder, if the toast was not dismissed                                                                                                     |
| t = D − 15 s                 | The toast turns urgent                                                                                                                         |
| Expiry                       | The roll; the outcome in the news log                                                                                                          |
| Mid-fight (the player's own) | A badge only, no toast; the player may finish their own fight first. No jumping away while in combat, as no logging out in the reference games |

Several desperate states within 5 s merge into one toast with a list. Unsubscribed ones appear only in the browser's status filter and the news log.

**An example.** At 14:02 Ysolde Marr, a level-34 healer of the Ember Covenant, loses an abstract fight against ash wraiths on the road below the Kessar Arches. The player, who subscribed to her after she healed their own adventurer through a delve, is watching the Oskel Waste at 64×. The clock drops to 1× and a toast reads "Ysolde Marr is cornered by ash wraiths at the Kessar Arches · 2:00 · Jump in". At 0:41 the player clicks. The camera fades, the tiles load in 2.8 s, and the fight resumes with Ysolde at 18% health and three wraiths at the health the roll implied. She falls anyway, runs back as a spirit and lives. Her chronicle records the rescue, and the player's previous adventurer, left at the Oskel camp, carries on hunting under the simulation.

**Tuning the rates.** Deaths set the pace of the whole population, so tune them from a target, not by feel. Suppose an adventurer is active eight world hours a day and half of all adventurers should survive 250 active hours (roughly a life to the high levels). The hazard is then ln 2 / 250 ≈ 0.0028 per active hour. A population of 1,000 loses about 22 adventurers a world day, and spawning must replace them. With a survival roll of 0.6 after an unrescued desperate state, lost fights run at about 55 a world day, a third of them in the player's faction among three factions: roughly one desperate state an hour at 1×. That is a good rhythm for a rescue, and it depends on D-159.

### 5. Factions and PvP

**Derivation** (phase 3, at the end of the history simulation):

1. Build a graph of the polities the record ends with. An edge's affinity is a shared faith (strong), cultural similarity, alliances and trade, minus wars and feuds, each weighted by recency.
2. Partition the polities into _k_ blocs, 3 ≤ _k_ ≤ 5, maximizing affinity within blocs, under three constraints: a bloc is connected by land or shipping route; each bloc holds at least 15% of the world's population; each bloc's territory contains a cozy start zone (the director's score, D-033).
3. Each bloc becomes a faction, named from its dominant culture's flavor and its faith ("the Covenant of the Ember Mother", "the Tide Courts", "the Free Holds"), with colors and a generated crest (no real emblems). Its capital is its largest city, or its holy city if the bloc is devout.
4. Attitudes between factions follow the summed affinity: hostile, wary or friendly. If no pair comes out hostile, the least friendly pair turns hostile, and the live record says why (a border war, a schism).
5. Territories: each zone belongs to the faction that controls most of its settlements, or none. **Sanctuaries** are the capitals' urban extents plus a margin, guarded, with no fighting between adventurers. **Contested zones** are zones where hostile territories meet in the middle and upper level bands, plus every zone that holds a shard or a world-event site.

The factions join the history record's public face, so the game reads them as it reads the graph (Rule 6).

**PvP rules.**

| Where                              | Uncontrolled adventurers                             | The player's adventurer                      |
| ---------------------------------- | ---------------------------------------------------- | -------------------------------------------- |
| Sanctuaries                        | Never                                                | Never; guards strike intruders who attack    |
| Faction home zones (levels 1–~20)  | Hostile adventurers rarely enter; guards patrol      | Not attacked unless the player attacks first |
| Other zones                        | Rare encounters, more often for ruthless adventurers | Open, with level protection                  |
| Contested zones, world-event sites | Frequent skirmishes over objectives                  | Open                                         |

**Level protection.** An uncontrolled adventurer never starts a fight with a hostile adventurer more than eight levels below them unless they are strongly ruthless (above 0.7), and such a fight costs renown. A PvP loss follows the death rules of section 4: corpse run for the controlled, the desperate state for the player's faction, a roll for the rest.

**One faction per game.** A game is a save of one world (D-047). The player chooses a faction when the game starts, creates and controls only that faction's adventurers, and sees the others through the browser as far as their faction knows them (open question 10). Two games on the same seed with different factions diverge from the moment each begins.

### 6. Quests and world events

**Ordinary quests repeat for each adventurer.** Quest state lives on the adventurer: every adventurer who passes the hub in the Oskel Waste may take "Wolves at the Well". Hubs show a few other adventurers taking and turning in quests, which is how a theme-park MMO looks busy. Mobs and camps of ordinary quests respawn. This changes one line of P-016 (a cleared camp stays cleared): that holds only for world-event sites (section 13).

**World events are shared and permanent.** A fortress falls once, for everyone; a war is declared once; a shard is taken once. They enter the live record (section 9), change the graph's states through the edit vocabulary the director already uses (D-045: settlement states, zone control, a ruin state through the city layer, Rule 14), and never regenerate the physical world.

**The shards are a race.** Each shard begins as a rumor (design, Section 6). Rumors spread through settlements and adventurers' knowledge; factions organize expeditions; renowned adventurers form parties. The first adventurer or faction to bind or defeat an aspect (P-005) takes it, and the world records who. The director paces the race: it decides when each shard stirs and how fast its rumor spreads, so the race starts when the player starts and runs at the theme park's pace. Whether the race may end without the player is open question 4.

### 7. Population and spawning

- **Size.** 1,000 adventurers alive by default, with a setting from 300 to 3,000; tests run 5,000. Each faction's share follows its population, at least 15%.
- **The world at the start.** No adventurer above about level 60: the shards stir as the game begins, and the age of heroes starts with it. Levels follow a pyramid, many low and few high, with a handful of named veterans per faction.
- **Warm-up.** Before the player starts, the abstract tier runs about a world month in day-long activity steps, so the world has a past: chronicles, rivalries, the first dead and their memorials. It is a deterministic stage of world creation, in a worker, under 10 s.
- **Replenishment.** When a faction falls below 95% of its target, new level-1 adventurers arrive at its start zone, at most two a world hour per faction: villagers from the faction's settlements, weighted by population; apprentices of retired heroes; descendants (section 8). At the death rate of section 4, that is about one arrival a world hour across the world.
- **Aging and retirement.** Adventurers age. Old ones, and cautious ones after a near death, retire to their home settlement and become trainers, innkeepers or quest givers there, which hands the quest writer real people with real pasts.

### 8. Legacy

- **Heirlooms.** When an adventurer of some renown dies, one item (the most storied) becomes an heirloom. It stays at the place of death (a recovery quest for anyone), passes to a descendant or a party companion, or goes to the faction's hall of heroes in the capital. Each time it changes hands it gains a line of history, and it scales with its bearer's level, as heirlooms do in the reference games. "Kessar's Lantern, carried by three of the Marr line; lost at the Arches in the year 314, recovered by Tovan Oskel."
- **Descendants.** A fallen or retired adventurer above a renown threshold may have children who arrive later as adventurers: the family name, traits half inherited, often an heirloom, and, if the parent was killed by a named foe, a revenge goal.
- **Memorials.** At the place of death of an adventurer above level 20 or a renown threshold, a cairn, a stone or a small shrine with a name and an epitaph from the chronicle. Memorials are diorama kinds (D-070) placed at runtime from the live record, through the graph, at most one per 2 km² of a zone; where several fall close together, they merge into a field of cairns, which is how a deadly pass earns its reputation. Low-renown memorials weather away after a world year. A player who finds a memorial can read the life it marks.

### 9. Chronicles

Each adventurer's chronicle has three layers, built from one compact event log (type, time, place, actors, values, significance; about 24 bytes per event).

1. **Folding.** Routine events (kills, small quests, travel legs) fold into periods: "Spent eleven days in the Oskel Waste, rising from level 14 to 17."
2. **Notable events** above a significance threshold become sentences from templates with the naming system's grammar (D-056: no language model): the first delve, a desperate state and who answered it, a PvP victory over a rival, a shard rumor followed, a death.
3. **Arcs.** A story sifter matches patterns over the log, as in Kreminski and colleagues' _Felt_ (ICIDS 2019) and Ryan's work on curating simulated storyworlds (dissertation, UC Santa Cruz, 2018): a rivalry (two adventurers meet in PvP three times), a revenge (a friend killed by X, X later killed), a mentorship, a reversal of fortune. An arc becomes a titled chapter.

Events above a world significance threshold (a hero's death above level 60, a fortress taken, a shard found) also enter the history record's live part, so the quest writer and the tavern rumors can cite them: "They say Ysolde Marr held the Arches alone."

**The timeline** shows a life at a glance: a horizontal track over world time with the level curve, a band colored by the level band of the zone the adventurer stood in, and glyphs for notable events; brushing a span draws that stretch of the trail on the map. Several timelines stack as small multiples aligned on world time, so a party shows as shared bands and a rivalry as converging tracks. Two world views use the same form: alive adventurers by level band per faction over time, and one strip per shard with each faction's progress.

### 10. Search, browse and subscriptions

**The roll of adventurers** is a panel (in the world view and the map) over every adventurer the player's faction knows of.

- **Filters**: name; level range; class; faction; region (continent, zone, near a point); current activity (traveling, hunting, questing, in a delve, resting, in a world event, in PvP); status (active, desperate, captured, spirit, dead, retired); renown.
- **Sort**: renown, level, last notable event, distance.
- **Rows**: name, level, class, faction crest, place, activity, a level sparkline.
- **Detail**: the figure, stats, gear, traits in words ("bold, devout, generous"), goals ("seeks the shard of frost in the Varden Range"), relations, the chronicle and the timeline; buttons **Follow** (the observer camera), **Subscribe** and **Jump in** (the player's faction, alive or a spirit, not controlled by another human).

**Subscriptions** are rules: _who_ (one adventurer, or a saved filter such as "my faction, level 40 and up") × _what_ (event types) × _how_ (toast, log only, or toast and slow the clock). Event types: in danger (desperate), leveled up (every level or every tenth), entered a delve, found or joined a shard event, died, won or lost in PvP, captured, retired, heirloom passed; and world events: a fortress falls, a war begins, a shard is taken. The player's own adventurers (any they have controlled) are subscribed to danger and death by default; everything else starts quiet.

**Delivery.** Toasts queue by priority (danger, then world events, then milestones), at most one every 8 s except danger, and merge within 5 s. While the player controls an adventurer, toasts sit small in a corner and never take focus. Everything also goes to a news log. Jump in is one click from the toast, the log, the roll and the map.

### 11. Multiplayer later

Nothing here builds multiplayer, but four rules keep it possible:

1. **Controllers.** Every adventurer has a controller slot: the simulation or a human. The simulation drives full-tier adventurers through the same intent a human's input gives the ground controller (`src/game/character/controller.ts`).
2. **Commands and authority.** Every change to the world's state is a command applied by one authority; the views only read. In single-player the authority runs in the browser (the main thread for the full tier, a worker for the abstract tier).
3. **Bubbles.** The full tier is the union of the bubbles round every human's adventurer and camera.
4. **Time.** Acceleration needs every human in observer mode or passive travel; pause needs all of them.

Static hosting (Rule 8) has no server, so a later multiplayer needs peer connections with a host browser as the authority, and those need a signaling step (open question 12). Seeded rolls per adventurer (section 2) also allow a lockstep design instead.

### 12. Performance budgets

On the reference laptop (the G14, D-134), full screen.

| Item                      | Budget                                                                                                     |
| ------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Population                | 1,000 alive by default; 3,000 within budget; 5,000 in tests                                                |
| Full tier                 | At most 24 adventurers besides the controlled one; ≤ 2 ms of the main thread per frame                     |
| Tracked tier              | At most 200 positions within 4 km; ≤ 0.3 ms per frame; figures within the renderer's existing prop budgets |
| Abstract tier             | In a worker; under 2% of a core at 1×; keeps up at 256×; catch-up at least 200,000 events/s                |
| Promotion, demotion       | ≤ 0.5 ms each; at most 4 per frame, staggered                                                              |
| Jump-in                   | ≤ 1 s to a controllable frame within the same zone; ≤ 5 s across the world with the world cached           |
| Search                    | Filter and sort over 5,000 records in ≤ 5 ms, in the worker, indexed by faction, zone and level            |
| Memory                    | ≤ 4 KB per adventurer record; ≤ 64 MB of chronicle per world after 100 real hours, with folding            |
| Saves                     | Incremental; an autosave blocks the main thread ≤ 50 ms                                                    |
| Warm-up at world creation | ≤ 10 s in a worker                                                                                         |

A 6-hour passage at 1,000 adventurers is about 25,000 events: a tenth of a second. The abstract tier is cheap; the budgets that bind are the full tier's minds and the renderer's figures.

### 13. What this changes in earlier decisions

| Earlier                                    | Change                                                                                                |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| D-027, five pillars                        | Six (D-148)                                                                                           |
| D-031, the shards and the final battle     | The shards are a race; who fights the final battle is open (question 4)                               |
| D-033, one cozy start                      | One start per faction (open question 3)                                                               |
| D-034, level bands from one start          | Bands from several starts, with contested zones where they meet (open question 3)                     |
| D-036, three layers of quests              | Ordinary quests repeat per adventurer; world events are a fourth, shared layer (D-150)                |
| D-047, profiles hold worlds and characters | Holds: the characters are the world's adventurers of one faction; the save holds the whole population |
| D-058, crossings as transitions            | Holds for now; a passage may also play accelerated, and arrival brings news (D-149)                   |
| D-083, `Math.random` outside the director  | The adventurer simulation draws seeded streams (D-151); the full tier's combat is open question 7     |
| P-016, a cleared camp stays cleared        | Only at world-event sites; ordinary camps respawn (D-150)                                             |
| Tone rules, no bodies that stay            | A spirit marker, not a body, marks a death (section 4)                                                |

### 14. Work packages

Numbered as packages here; each takes a `WP-<phase>.<n>` id when its phase opens. One package in flight at a time, as always.

**Phase 3, History simulation**

1. **Factions from the record.** The derivation of section 5: blocs, names, capitals, sanctuaries, attitudes, territories; in the record's public face; a map overlay. _Done when:_ on ten seeds every world has 3–5 factions, each with a capital, at least 15% of the population and a start-zone candidate.
2. **The live record.** The history record accepts events appended during play (actors, places, significance) and world-state edits through the graph (settlement states, zone control, memorials), saved incrementally. _Done when:_ a scripted fortress fall changes the settlement's state in the world view and the map, survives a reload and appears in the record.

**Phase 4, Director and zones**

3. **Faction starts and contested zones.** A cozy start per faction; level bands from several starts; home, contested and sanctuary zones in the graph. _Done when:_ on ten seeds each faction has a start scored cozy and a path of bands to the cap, and the contested zones lie where hostile territories meet.

**Phase 5, Adventurers, character and combat**

4. **The adventurer record.** Section 1's record, traits, goals, names; the player's creation screen writes the same record; the save holds the population (D-047 refined). _Done when:_ a created adventurer and a thousand generated ones round-trip through the save unchanged.
5. **The decision layer.** Utility scoring for zones and activities, shared by both tiers. _Done when:_ trait sweeps change choices in the expected direction on fixed seeds (bold adventurers hunt higher; homebodies travel less).
6. **The abstract tier.** The population worker: the event queue, the activities of section 2, encounters from calibration tables, leveling, the warm-up, spawning. _Done when:_ a simulated world month at 1,000 adventurers runs in under 10 s, the level pyramid and death rate stay within the targets of sections 4 and 7, and a rerun from the same save gives the same world.
7. **The calibration harness.** Headless full-tier fights over the grid of section 2; the tables and their tuning hash. _Done when:_ abstract and full outcomes agree within the tolerance on a held-out grid.
8. **Promotion and demotion.** The tracked and full tiers, hysteresis, the other adventurers' figures in the world view. _Done when:_ the invariant tests of section 2 pass, and a headless render shows a road with adventurers at three distances.
9. **Control and observer mode.** Create, take over, jump; the observer camera; the time rules of section 3; spirit form, corpse run and resurrection. _Done when:_ the browser smoke test jumps between three adventurers across the world within the jump-in budget.
10. **The desperate state and the news.** Timers, toasts, the news log, the subscription engine, the clock's drop to 1×. _Done when:_ a scripted lost fight raises the toast at the right times and a jump-in turns it into a corpse run.
11. **PvP.** Hostile encounters in both tiers, guards, sanctuaries, level protection. _Done when:_ the rules of section 5 hold in a soak of a simulated week.
12. **The roll of adventurers.** The browse panel with filters, sort, detail and jump-in; a basic chronicle (notable events only). _Done when:_ the search budget holds at 5,000 records.

**Phase 6, Quests, settlements and chronicles**

13. **Quests for everyone.** Per-adventurer quest state; abstract quest outcomes; hubs that show adventurers at work. _Done when:_ simulated adventurers take and finish the quests the quest writer generates, at rates that match the full tier.
14. **Chronicles and timelines.** Folding, templates, the arc sifter, the timeline view and its small multiples. _Done when:_ a warm-up's top twenty adventurers by renown each read as a coherent life on review.

**Phase 7, Gear, loot and legacy**

15. **Gear in the simulation, heirlooms, descendants, memorials.** Loot from the item generator in both tiers; section 8. _Done when:_ a simulated year leaves memorials and heirlooms within the density caps, and a heirloom's history reads correctly across three bearers.

**Phase 8, Travel network**

16. **Passive travel.** Flight paths, ships and airships as accelerated passages; the arrival digest. _Done when:_ a crossing at full acceleration stays within the abstract tier's budget and the digest names the subscribed events of the passage.

**Phase 9, The sundered god**

17. **World events and the shards race.** Sieges and fortress falls, wars between factions, the shard rumors' spread, expeditions, the race's state on the map. _Done when:_ in a soak of a simulated season, world events change the world through the live record only, and the race advances at the director's pace.

**Phase 10, Validation and polish**

18. **The long soak.** A hundred world days at full acceleration: budgets, the population's balance between factions, death and spawning rates, memory growth; a review of the multiplayer rules of section 11 against the code.

## Open questions

1. **Faction switching.** (a) New game only; (b) a costly defection: a quest chain that moves the player and their controlled adventurer to another faction, with renown lost, former allies hostile and every other adventurer of the old faction out of reach; (c) one adventurer defects and leaves the player's control, joining the other side under the simulation. Recommendation: (a) in phase 5; the simulation may produce (c) as a story among uncontrolled adventurers; revisit (b) after playtests. Decision log D-158.
2. **What "normal speed" is.** One world second per real second, as today, or a compressed day (four real hours to a world day, so 6×) so an evening's play sees dusk and dawn and the population moves visibly? The death and spawning rates of sections 4 and 7 scale with it. Recommendation: prototype both in phase 5 and decide on feel. Decision log D-159.
3. **Several starts.** Level bands rise with road distance from one start (D-034). With a start per faction, a zone's band could come from the nearest start, with contested zones where bands from different starts meet; the curve's shape (P-002) then applies per faction.
4. **Can the race end without the player?** If a rival faction binds the last shard: the director keeps the last shard (or the final battle) for the player; the world goes on into a new age with a new threat; or the game can be lost. Recommendation: the director keeps the final battle for the player's faction, and the race decides which shards each faction holds when it begins.
5. **Knowledge.** Per adventurer, per faction or per player? When the player jumps into a stranger across the world, does the map they know come along? Per adventurer serves the discovery pillar; per player serves convenience. Recommendation: map knowledge per faction, rumors per adventurer.
6. **Jumping into high-level adventurers.** Any adventurer of the faction may be taken over (D-148), which lets a new player skip the theme park. Gate it (only up to the highest level the player has reached, plus a margin), or trust the player?
7. **Seeded combat.** Should the full tier's combat rolls also draw from the adventurer's stream, which costs little and allows replay and lockstep multiplayer, against D-083's freedom?
8. **The look of a death.** A pack and a spirit lantern, a ring of light, or the figure kneeling until the corpse run ends? The tone rules say no bodies that stay.
9. **Parties with the simulation.** May the player's adventurer group with uncontrolled adventurers as companions the decision layer drives? It costs little once the full tier exists, and it makes the population useful to a solo player.
10. **Hostile factions in the browser.** Do they appear at all, only their renowned adventurers, or only those met?
11. **Respawning.** Ordinary camps respawn for a shared world; P-016's cleared camp stays cleared only at event sites. Agreed?
12. **Multiplayer under static hosting.** A host browser as the authority with peer connections needs a signaling step that GitHub Pages cannot serve. Manual exchange, a third-party relay, or a small server later?
13. **Crowding.** A thousand adventurers and a few dozen hubs: how many may stand in one hub before it stops looking cozy?
14. **Lifespans.** How many world years does a game last? Aging and descendants need at least a few.

## Decision

2026-12-01, Niklas: the frame of this proposal, as D-148 to D-156 (the table above), and the changes to `docs/design.md` (Sections 1, 2, 6 to 8, 10 to 15, 17 and the new Section 18). Open: the roadmap's placement of the packages (D-157), faction switching (D-158), the meaning of normal speed (D-159), and the other open questions above.
