# Nornir Design Document

Title: Nornir. Status: living document, version 0.17 (2026-12-29: three realms from the first year of the history, P-073, D-1339; 2026-12-27: the lines of Dark Age of Camelot in place of resonance and generated spells, shards as relics, D-1330, D-1331; 2026-12-25: seven classes from four bases, P-003, D-1147 to D-1152; 2026-12-24: the attributes, vigor beside mana, D-1037, D-1038; the bärsärk as a class out of the melee base class, D-1031; bands and tribes outside the factions, D-1015; 2026-12-23: peoples, monsters and the story's shape from Norse myth, D-916; the naming system, P-053, accepted, D-972 to D-992; 2026-12-06: interest density as a design target and rock meshes parked, P-039, D-307, D-308; a geology layer, P-040, D-317, and the karst towers removed, D-318; 2026-12-05: the visual style revised to a painted saga, P-037, D-286; 2026-12-02: P-030 and P-031 accepted, D-216 to D-219 decided; 2026-12-01: living adventurers, P-027, accepted and revised twice the same day; 2026-12-02: a third review, then a brainstorm on standing orders, grouping, magic, factions, borderlands and the ending, P-030 and P-031).

## 1. Vision

Nornir is a fantasy role-playing game in the tradition of theme-park MMOs such as World of Warcraft and EverQuest, played by one human in a world full of simulated adventurers. Every world is generated procedurally and is unique: its terrain, climate, cultures, factions, religions, history, place names, zones, quests and main storyline all come from generation and simulation. The kinds of beings that live in every world, its peoples and monsters, come from Norse myth and Nordic folklore and, in far lands, from other mythologies, each kept true to its own sources (D-916). The player creates an adventurer, starts in a cozy village and travels outward through a world that grows more dangerous with distance, until a final confrontation with a sundered god at the far end of the world. The god's shards define the world's schools of magic, and the factions of each world form round them. The game has an ending: only the player's faction can bind the god, and afterward the player may begin a new age on the same world or generate a new one.

The player is not the world's only hero. Thousands of adventurers, nominally up to millions, live in the same world and the same timeline: they level, take quests, travel, fight, join factions and die, and their deeds enter the history record and change the world. Most of them exist as counts in a population field; one becomes a person when the player looks, and stays the same person every time the player looks again. The player belongs to one faction and may take control of its adventurers within reach of the rally flags they have planted, or of any they follow, and jump between them; those the player leaves carry on alone. Adventurers meet in villages, group with the player's hero, settle down to a trade or retire as innkeepers and trainers, and leave graves, gear and journals behind them when they fall. A healer the player once traveled with may call for help from a pass on another continent, and the player can be there in one click.

The game is a theme park built on top of a sandbox. The world exists as a complete simulated globe, but a game director arranges it so every adventurer, the player's included, experiences a clean, legible progression with zones, level ranges, quest hubs and memorable set pieces. The game is fantasy throughout. It contains no modern warfare and keeps combat stylized, with little or no gore. It is single-player today and built so that several humans can later share one simulation.

## 2. Design Pillars

**Everything is generated, nothing feels random.** Each feature of the world should have a reason that the player can discover. A ruin exists because a war destroyed a city; a road bends because it follows a river valley; a culture worships fire because it lives beside a burning shard of the god.

**Theme-park clarity.** The player always knows roughly where to go next, which zones suit their level and what each settlement offers. Returning to an early zone at high level should feel trivial, with gray mobs that pose no threat.

**Majestic, epic and cozy.** The world alternates between comfortable villages, long journeys through beautiful landscapes and dramatic landmarks seen from far away. Long view distances, weather, clouds and the day-night cycle carry much of this mood.

**Discovery.** Nooks and crannies reward exploration: hidden caves, forgotten shrines, sacked cities under dust, oases, lone towers. Knowledge of the world, including maps and shard locations, is uncovered over time.

**Scale as a feature.** The world is very large, on the order of 1,000 km in diameter, with several continents. Travel takes time and matters. The size may shrink if testing shows it helps pacing.

**A living world of adventurers.** The world is populated by many simulated adventurers who live their own lives in one shared timeline. They level up, take quests, travel, fight, join factions and die; their deeds feed the history record and change the world. The player creates a new adventurer, takes control of an existing adventurer of their faction, or jumps between them, and uncontrolled adventurers continue on their own (Section 18).

## 3. Visual Style

Nornir looks like a painted saga: sturdy, simple forms, brush-textured materials, real light and deep atmosphere, with a color script for every zone (D-286, 2026-12-05; the faceted, flat-shaded look of the first versions is retired). The references are "Remains" by Sophie Rose Stübinger, The Long Dark, Studio Ghibli's backgrounds and the luminous, larger-than-life landscapes of the Hudson River School. The camera sits in third person, behind and slightly above the character, as in World of Warcraft.

Painterliness lives in materials, light and fog, never in a screen-space filter: full-screen painterly filters such as Kuwahara smear structure, cost too much in the browser and shimmer under camera motion.

- **Materials.** A hand-painted look from brushstroke textures applied in world space, triplanar where needed, with color variation and gradients; soft shading ramps; smooth normals throughout. Every stroke is painted in code.
- **Brushwork from the land.** The terrain orients its strokes along its own slope and flow, from the erosion and drainage simulation: vertical streaks down cliffs, strokes along the contours across meadows, along the water on valley floors. The style grows out of the landform.
- **Light.** One real sun with soft shading, and long shadows cast from ridges into valleys, so the terrain stays legible.
- **Atmosphere.** Strong aerial perspective: distant ranges step down in value and shift toward blue-gray. A height fog with a colored scattering tint warms or cools the distance.
- **Vegetation.** Grass and ground cover take the terrain's color and blend into the ground; grass and flower cards face their normals upward and light as the terrain does; bushes and tree canopies are clumps with spherical normals, soft and painterly masses.
- **Skies.** Painted-looking clouds within the cloud and weather system.
- **Bloom.** A soft, warm full-screen glow in the spirit of World of Warcraft's, tuned per zone, never washing out the scene.
- **Color scripts.** Each zone brief from the game director (Section 7) specifies a dominant complementary pair (orange and blue, for example), its atmosphere (the fog's color and how hazy the zone is: some clear, some misty), the bloom's strength and a mood, modulated by the time of day, the weather and nearby shards.
- **Rock.** Each rock has its own palette and brushwork, so a granite range, a slate range and a dolomite massif read differently from afar (P-040): blocky dabs along the joints of granite, fine cleavage strokes on slate, vertical flutes on limestone, columns on basalt. On every cliff the bands of the beds follow their dip and folds, continuous from a few meters to the horizon. Settlements wear the stone they stand on.
- **Readability.** Characters, mobs and spell effects stay crisper and more saturated than the painted world, so tab-target combat (Section 13) reads at a glance.

P-037 holds the audit of the renderer, the material and shading table, the color script's format, the budgets for 60 fps, the benchmark scene and the work packages; `docs/visual-style.md` describes the code as each package lands.

## 4. World Foundation

The world builds on the procedural globe salvaged from an earlier project, now extracted into this repository. The globe already provides continents, erosion, drainage and rivers, road networks, settlements, clouds and weather, and a day-night cycle. Nornir treats this generator as the physical layer and adds the cultural, historical and gameplay layers above it.

**Geology** (P-040, D-317). Rock has a history. A geology stage builds each world's rock from a simplified geological past: a crystalline basement; old mountain belts of gneiss, schist, slate, marble and quartzite round granite cores, with occasional serpentine slivers along their sutures; basins of layered sandstone, shale, limestone, dolomite and evaporite laid down by rising and falling seas; flood basalts and tuff round rifts, hot spots and volcanic arcs; young ranges that fold and tilt the layers on their flanks; uplift that strips each region to its own depth; and covers of loess, till, alluvium and ash. Every point of the world has a column of rock beneath it, with its beds' dip, read through one rock function, the twin of the one height function. Hard and soft rock erode at different rates, so caprocks, mesas, cuestas and hogbacks emerge from the erosion rather than from stamps, and the tiles sharpen each contact to the face its rock holds. Geology is the macro terrain and micro-terrain its small scale (P-039): the small landforms are placed by rules that read the same rock, so a tor stands on granite, a sinkhole in limestone. Each rock has a signature the player learns to recognize: karst with sinkholes, gorges, pavements, springs and caves in limestone; red cliffs and arches in sandstone; tors, domes and boulder fields in granite; stepped plateaus and columnar cliffs in basalt; pale spires in dolomite; soft slopes and badlands in shale; sparse barrens on serpentine. Rock gives soil, so it shapes vegetation and farming within each biome; it gives settlements their building stone and the world its quarries, ores and salt. Caves cannot live in the height field, so the geology records potential caves, each with its cause (a karst system from sink to spring, a lava tube, a sea cave); the historian and the director pick from them for dungeons and sites, and a cave may stay empty (D-322).

The history simulation and the director read the geology through the world graph rather than reacting only to terrain: cultures settle and build according to the local rock, empires fight over quarries and ore, and sacred sites form at striking formations. Every zone has a geological signature, and where one comes out bland the director may nudge the rock locally, inserting a small intrusion or raising a buried bed, within the bounds of D-045. The karst towers of the first versions are removed (D-318); karst emerges from limestone and its erosion, and tower karst returns where the rock calls for it, as part of the height field.

**Interest density.** The world keeps its size, but every area is rich: along roads and paths, something worth looking at comes into view every 10 to 20 seconds of travel, as in the theme-park games Nornir follows (D-307). A knoll, a pond in a hollow, a stream with a cut bank, a stone wall, a copse, a view opening over a valley: small landforms are placed by rules from rock and climate, relief between 50 and 500 m is strengthened where erosion leaves slopes smooth, and fields, walls, roads and streams carry the marks of the people who work the land. A metric measures it by sampling routes, and the director uses it to validate zones (Section 7). Flat land stays, as contrast, in a few quiet stretches. The terrain stays a heightfield with stamps, edits and props; rock outcrop, cliff and overhang meshes are parked (D-308). The design is in P-039 (`docs/proposals/P-039-micro-terrain.md`).

Generation time is not a concern (D-321): the physical pipeline, the history simulation and the director may take as long as they need, and nothing is simplified to build faster. Every stage reports its time and the build screen shows progress; the result is saved, and the world reloads from a seed.

## 5. History Simulation

After the physical world is generated, a history simulation runs over several thousand simulated years. Peoples migrate along rivers and coasts, settlements grow at good harbors and fertile valleys, kingdoms rise and fall, wars break out over passes and resources, and plagues or catastrophes cause collapses. The output is a historical record and a set of traces in the world: ruins, borders, feuds, alliances, dialects, place names, religions and traditions.

The tone of this history aims for the depth and weight of works such as the Malazan Book of the Fallen, without borrowing their stories. Side quests and lore draw on this record, so many quests explain why a place is the way it is.

The shards organize this history. Peoples gather round them as worshippers, wardens or exiles. The factions of the present are three realms, Norse, Celtic and English, each grown from a homeland chosen before the first year, with neutral lands between and beyond them (P-073, D-1339); a shard is a holy place to them and does not decide who stands with whom. Empires and dynasties rise, cities grow and fall, and the record keeps their ruins. Technology stays modest and pre-industrial: mills, forges and kilns, a few early firearms that a good bow matches, and magic (D-209). The simulation may take a long time to run; that is acceptable (D-208).

**Names and languages** (P-053, D-972). Every generated name has provenance: a language, an era, a meaning, and the entity it names. Each culture has a generated language whose words are built from parts with meanings, so _Kessmoor_ is stone and marsh, and there is a marsh. Languages descend from common ancestors and change by regular sound laws over the centuries: neighbors sound related, and old ruins carry archaic forms. The heart of the home continent sounds Norse, its neighbors draw on other northern and old European traditions, and the sound grows stranger with travel; only sound and theme are drawn on, never gods, heroes or stories. Settlements, people, rivers and ruins show their native names, zones and landmarks an English one ("the Ashen Ford"), and the player can inspect any name for its meaning and origin.

Corruption works on peoples, not on persons. Over centuries a shard's influence drifts the culture of the faction that serves it: a fire faction grows zealous, an ice faction insular. Drift breeds schisms, cults and collapse, and that drives the rise and fall of empires (D-206). In the present, corruption shows in the land as glassed sand, frozen forests and poisoned marshes, where elemental spawns roam; the director uses these scarred lands as high-level zones (D-207).

## 6. The Sundered God

The main storyline centers on a god who was sundered, or chained, at the dawn of history. The sundering is the first event of the history simulation. Its aspects, or shards, land in extreme places in the world, and each aspect takes its character from the terrain where it lands: temperature, ruggedness, altitude, snow and ice, desert, jungle, deep water. A shard in a volcanic range becomes an aspect of fire; one in a frozen range becomes an aspect of ice; one in a drowned basin becomes an aspect of the deep.

The shards then shape the history that follows. Cultures form around them as worshippers, wardens or exiles, in every realm; wars are fought over them; peoples drift under their corruption and regions are scarred by it (Section 5). Each shard defines a school of magic, strongest near it (Section 19). When the player reaches an aspect, the region's whole history leads up to that encounter. Shards sit in different level bands, so the player can choose an order, and they likely tackle the lower ones first. Defeating or binding the aspects builds toward a crescendo: a final battle at a location the director chooses for its drama.

Shards begin as rumors. A tavern keeper mentions a frozen thing in the northern peaks; the player buys or earns a map that marks it.

The shards are a race. Other adventurers hear the same rumors, and rival factions send expeditions at a pace the director ties to the player's progress. A shard a rival claims is never lost for good: it moves to the rival's stronghold or capital, and winning it back becomes endgame content, such as a raid (D-210).

The story's shape follows Norse myth without retelling it: a world made of a sundered being, a binding that needs an impossible fetter and a price, omens before the last battle, and a new earth after it. The god and the other gods are each world's own.

Only the player's faction can bind the sundered god, in the final battle, and the game has an ending (D-211). Afterward the player may start a new age on the same world: the historian advances several centuries shaped by what the player did, the player's heroes become legends, and their graves become sites to visit. Or the player generates a new world from scratch (D-212).

## 7. The Game Director

The game director analyzes the generated world and arranges it for play. It interrogates the terrain, road networks, settlements and history to understand the lay of the land, then makes the large decisions: where the player starts, how zones divide the land, which level band each zone receives, where shards and the final battle sit, and how the main quest line runs.

The director delegates detailed work to specialist roles, which act like employees. Each receives a brief from the director describing a zone or site: biome, level band, story role, target mood and key landmarks. Specialists then bend the content toward that brief. Examples include a settlement planner, a set dresser, a quest writer, a naming and language specialist, an encounter designer, a landmark placer and a diorama maker, who places small authored-feeling scenes (a cottage in the woods, a cave, a traveller's last shelter, a monster camp round a cairn) at the ends of paths and trails. Each specialist will receive its own design proposal. Monsters come from a fixed stock of kinds, placed by biome, aspect and level band (`proposals/P-054-norse-mythology.md`).

The director may poke and nudge the world, inserting settlements, temples, castles, ruins and quest structures where the brief needs them. Before it locks a world, the director runs a simulated playthrough along the main quest path and checks the difficulty curve, travel times and pacing. It also samples every zone's roads and paths for interest density (Section 4) and repairs a stretch that falls short with small, bounded nudges: a footpath past a feature, a view opened through trees, a scene or a landform placed. If a region feels flat or a boss sits somewhere dull, it adjusts and regenerates that part. With a living population, the director also lays out each faction's start, home zones and borderlands (Section 20), and paces the world events and the race for the shards, tying the rivals' progress to the player's.

## 8. Starting Zone

The player always starts in a cozy zone covering roughly levels 1 to 5. The director scores candidate sites for coziness and picks the best: mild climate, gentle slopes, a river, a small settlement, enough land for the early levels, and a dramatic landmark visible on the horizon. The start is usually temperate, such as elven forest or Cotswold-like hills, but a friendly jungle or a desert of oases also qualifies. Each faction has its own start in its home territory, chosen the same way, where new adventurers of that faction arrive.

Coziness comes from set dressing as much as from biome. A harsh desert becomes welcoming with watering holes, palm oases and quaint structures. The director therefore treats mood as a separate setting from biome, and the set dresser bends each zone toward the mood in its brief.

## 9. Progression and Difficulty

Level ranges rise with travel distance from the start, measured as the shortest path along the road network on each continent rather than straight-line distance. Difficulty rises in zone-sized steps, so each zone has a clear level band. The curve rises steeply near home and flattens farther out, so the starting continent covers roughly the first half of the levels. Other continents hold the higher bands and most of the shards, and the first sea crossing acts as a chapter break. The scarred lands round the shards, and the strongholds where rivals keep the shards they claimed, are high-level and endgame zones.

Mobs far below the player's level appear gray and pose no threat. The level cap is 50; the shape of the curve remains open.

## 10. Travel and Knowledge

Travel expands in steps. The player walks and rides first, then unlocks griffin routes along discovered roads, then ships and airships to distant continents. The griffins of the routes are tamed; their wild kin guard gold on far steppes (D-916). Portals arrive late, as a high-level spell or a purchased service. Long sea and air crossings may use a loading transition, although the full globe exists and could be shown.

The player begins with little knowledge of the world. Maps, shard locations and travel routes are uncovered through exploration, rumors, purchases and quests.

Time runs at normal speed while the player controls an adventurer. It may run faster only in observer mode, when the player controls no one, and during passive travel the player cannot steer: flight paths, ships and airships. During passive travel the player may also switch to another adventurer and leave the traveler aboard. The world's simulation advances meanwhile, and the player arrives to news of what changed. Nothing happens while the game is closed: the world stops and resumes where it left off.

## 11. Quests

Quests come in three layers. The main quest follows the sundered god across the world. Regional quest chains tell each zone's story from the history record. Side quests fill settlements with local problems, errands and secrets. The quest writer works from zone briefs and historical events, so quests refer to real places, factions and past events in the generated world. Many side quests start from those scenes: a letter found in a shelter, a hermit who stopped coming to market, a camp to clear. A detailed quest grammar is a separate proposal.

Ordinary quests repeat for each adventurer, as in an MMO: every adventurer who passes a hub may take its quests. World events are different: the shards of the sundered god, the fall of a fortress, a war between factions happen once, for everyone, and leave the world changed.

## 12. Characters, Classes and Gear

Every character is an adventurer, the player's and the simulation's alike, with a class, attributes, appearance, gear, goals and personality traits that drive their choices. The player creates an adventurer with a class, attributes and appearance, then gains levels, abilities, equipment and gear. Gear is generated procedurally, with rarity tiers and names that draw on the world's cultures and history, from plain descriptions to artifacts named after their makers and deeds (P-053). The attributes are eight: strength, constitution, dexterity, quickness, intelligence, piety, empathy and charisma. They, the time of a swing and the damage of a blow follow the rules of Dark Age of Camelot (P-057, D-1037). Every hero has vigor, which the styles of melee cost; a hero who casts has one mana bar as well, and spells come from the schools of magic the shards define (Section 19); corruption never touches a character, so there is no madness or taint to manage (D-200). A character begins in one of four base classes, melee, caster, priest or rogue, and at level 5 grows into a class of its own at a trainer (P-003, D-1147 to D-1152). There are seven to start with, after the setup of Dark Age of Camelot: the tank (huskarl), who changes between a shield and a two-handed weapon or polearm; the light tank, whose first class is the bärsärk, who fights with two weapons and takes a beast's shape for a short while (P-056, D-1031); the mage (galdrare); the summoner (sejdare), with a lasting companion; the priest (gode); the archer (bågskytt); and the assassin (lönnmördare). A skald and a priest of nature may follow. A trainer in a town lets a character unlearn everything and learn anew, for nothing, once in seven days. Ability systems and itemization each need their own proposal.

## 13. Combat and Tone

Combat follows the tab-target, ability-bar style of World of Warcraft and Dark Age of Camelot, with stick-and-face positioning: the player selects a target, faces it and stays in range while using abilities. The game avoids Diablo-style action combat. Combat stays stylized and fantastical, with little or no gore. The game contains nothing resembling modern warfare.

Adventurers of hostile factions may fight each other: never in a faction's heartland, the zones behind its border keeps, whose guards far above any adventurer's level bar the way (D-216, Section 20); often in the borderlands and round the shards. A controlled adventurer who dies follows the rules of Dark Age of Camelot: they return to where they last bound, lose some experience to a grave where they fell, and win it back by praying at the grave, which removes it; that grave holds nothing else. An uncontrolled adventurer can die for good, and leaves a grave with their name, their gear and a journal that can become a quest (D-197).

## 14. Technical Assumptions

The procedural globe is the starting codebase. Generation is deterministic from a seed and runs in stages: physical world, history simulation, director layout, specialist passes, validation, and a warm-up of the population field that gives the world's adventurers a short past. During play the history simulation keeps running on a coarse tick over the population field, and the individual adventurers the player follows run beside the frame loop, all from seeded streams, so the same save and the same inputs give the same world. Animation, character models and combat feel are acknowledged challenges, deferred to later phases.

## 15. Roadmap

1. **Foundation.** Clean up the extracted globe; establish the repository structure, seeds, saving and loading, and the documentation process.
2. **Walkable world.** A third-person character walks the globe with day-night cycle, weather and long view distances; sturdy, painted vegetation, rocks and settlements; roads, footpaths and game trails that wind through the land; the first small scenes along them.
3. **History simulation.** Peoples, cultures, factions, religions, wars and ruins over simulated millennia, with a readable history record and naming system; the sundering and the shards' placement with their schools of magic; factions that form round the shards, cultural drift under corruption, empires, dynasties and modest technology. First a headless prototype of the population field for one region, which the later adventurer work depends on; then the three to five playable factions, their capitals and sanctuaries; a record that accepts events and claimable deeds during play; the population field at world scale, advanced by the historian during play.
4. **Director and zones.** Start selection (a start per faction), zone division, level bands by road distance, faction home zones, borderlands with their border keeps, scarred lands as high-level zones, zone briefs and the first specialists.
5. **Adventurers, character and combat.** The adventurer record for the player and the simulation alike; creation, classes, attributes, leveling, basic mobs and tab-target combat; heroes sampled from the population field, the persistent heroes' simulation, promotion and demotion between fidelity levels; jump-in, reach, level-gated search, the rally flags on the globe and observer mode; standing orders and retirement; groups of followers; heroes at their routines near the camera; death and graves, the desperate state and notifications; PvP; the roll of adventurers; mana and the lines of spells and styles.
6. **Quests, settlements and chronicles.** Quest givers, side quests and regional chains generated from briefs and history, taken by every adventurer; retired heroes as quest givers, graves' journals as quests, conflicting quests in the borderlands; chronicles and timelines of adventurers' lives.
7. **Gear, loot and legacy.** Procedural items, rarity tiers, vendors and inventory; gear in the simulation, matched to level; competition for rare monsters and loot; heirlooms, kin and graves with gear and journals.
8. **Travel network.** Mounts, griffin routes, ships and airships, portals and map discovery; passive travel with time acceleration or a switch of adventurer, news on arrival, and the reach that portal magic gives.
9. **The sundered god.** The aspects as encounters, the main quest line and the final battle; world events and the race for the shards, paced to the player; claimed shards in rival strongholds as raids; shard forts in the borderlands; the ending, and a new age on the same world. Armies of adventurers and their battles come later, after a proposal of their own.
10. **Validation and polish.** Simulated playthroughs, pacing checks, audio, effects and balancing; a long soak of the population.

The phases keep their numbers, and the living adventurers spread across them (decision log D-157, P-027).

## 16. Development Process

The repository holds this design document plus four living files. A **build order** lists work packages in sequence. A **decision log** records each decision with date and rationale. A **to-do list** tracks open tasks. A **proposals track** holds out-of-band design ideas; each proposal is either prioritized, added to the build order or parked. Niklas checks in a few times per day to review progress, give feedback and sign off packages before the next begins.

## 17. Open Questions

- [ ] World size: keep 1,000 km diameter or shrink for pacing?
- [ ] Level cap and the exact shape of the difficulty curve.
- [ ] Ability design. (The class list is decided: P-003, D-1147 to D-1152.)
- [ ] Combat details: facing and range rules, positional abilities, global cooldown.
- [ ] Number of god aspects, and whether binding or defeating them differs.
- [ ] Role of an LLM, if any, in naming, dialogue or quest text.
- [ ] Full list of director specialists and the format of zone briefs.
- [ ] Whether sea and air crossings play in real time or use transitions.
- [ ] Save model: one persistent world per character, or several worlds.
- [ ] Faction switching: only in a new game, or through a costly defection (P-027, D-158).
- [ ] What "normal speed" is: one world second per real second, or a compressed day; and the length of the historian's tick over the population field (D-159).
- [ ] Whether observer mode lets the world run, or pauses it like a closed game.
- [ ] Rally flags: whether they can be taken down or merge; who carries portal reach.
- [ ] Whether leaving a hero offers Follow ticked, and whether followed heroes have a cap.
- [ ] How much experience a death costs, and how much a prayer at the grave wins back.
- [ ] Whether adventurers have children and a lineage, or kin by claim only (D-183).
- [ ] Armies and battles, later: large field battles against tab-target combat.
- [ ] Level bands with a start per faction, and where bands from different starts meet.
- [ ] Knowledge after a jump: per adventurer, per faction or per player.
- [ ] Multiplayer transport under static hosting.

## 18. Living Adventurers

**Two tiers.** The world's adventurers live in a population field: each region cell holds counts of adventurers by level band, class, faction and current activity. The field carries the world-level effects (the race for the shards, faction control, cleared monster camps, losses), and the history simulation reads and writes it on a coarse tick, so history keeps advancing while the player plays. Nominally the world holds thousands to millions of adventurers; the default follows the world's people, tens of thousands on today's worlds.

**People where the player looks.** An adventurer becomes an individual only when observed, through a search or an encounter in the world. Identity comes deterministically from the world seed, the region cell and an index, so the same search returns the same people, and the adventurers at an inn are exactly those a search there shows. Instantiating a hero takes them out of the field's counts and releasing them puts them back, so a search never returns more than the field holds: if three level-60 priests live near the frost shard, the search shows three. Every hero ever shown leaves a compact record, and a hero who turns up again is advanced from it, so they never regress or contradict what the player saw. Heroes the player chooses to follow persist and are simulated individually, in an inexpensive discrete simulation; meeting a hero means interacting with them, and makes them easy to follow.

**Pasts that match the record.** The history simulation records deeds by unnamed adventurers: "an adventurer of the Ember Covenant slew the warlord of Kessmoor". A newly instantiated hero may claim unclaimed deeds that fit their level, faction and region, so their past is made of the record and cannot contradict it.

**Each adventurer** is one record, whether the player or the simulation controls it: identity, culture and faith, faction, class, level, gear, knowledge, goals, relations and seven personality traits (bold or cautious, greedy or generous, devout or skeptic, loyal or independent, wanderlust or homebody, social or solitary, honorable or ruthless) that weight every choice they make. A bold adventurer hunts above their level and crosses the sea early; a homebody returns to the village they came from. Heroes near the player become fully simulated, with a mind, a body and the full combat rules, and drop back afterward without breaking consistency.

**Search and reach.** A search shows about 100 heroes of the player's faction at a time, within about 100 km of any rally flag the player has planted, and only heroes at or below the highest level the player has reached with any hero; higher heroes still live in the world, and the player meets them there (D-194, D-195, D-217). The level gate also limits which heroes the player can take over. Those the player does not follow return to the field when the player moves on, and refining the search samples new ones within the field's limits. Leaving a hero plants a rally flag, and every flag keeps its reach, so the player's progress across the world is kept; the flags stand on the globe as 3D pins, showing where the player is and how far they have come. Followed heroes can be taken over anywhere, so reach grows as heroes travel, and high-level heroes with portal magic extend it to distant places. Each adventurer has a chronicle and a timeline of their life; the player follows heroes, subscribes to event types (in danger, leveled up, entered a delve, found a shard, died) and jumps in with one click from any notification.

**Factions.** Three to five factions form round the shards in the history simulation, from the cultures and religions that gathered there (Sections 5 and 20). Each has a capital with a sanctuary, home zones and a start; borderlands lie at every faction border, and contested zones round shards and world-event sites. Adventurers of hostile factions may fight. The player chooses one faction per game and can create or control only adventurers of that faction.

**Standing orders and retirement.** When the player leaves a hero, they choose what the hero does: keep adventuring, which brings progress and risk under the uncontrolled rules, permadeath included; rest in town, which is safe; settle down at a trade or a farm in the nearest settlement; or retire as one of the settlement's people, an innkeeper or a trainer, who may give quests to the player's other heroes (D-192, D-193). Any hero who settled or retired can be unretired.

**A lived-in world.** Heroes near the camera go about simple routines: they idle at fountains, shop, enter and leave towns, travel the roads and fight in open dungeons, with gear that matches their level (D-196). Computer-controlled heroes compete with the player for rare monsters and their loot (D-199).

**Groups.** The player can group with heroes of their faction, who follow in defined roles: tank, healer, damage. Mid-fight, the player can take control of any member of the group; the hero they leave becomes a follower (D-198).

**Death and rescue.** A controlled adventurer who dies returns to where they last bound and wins back the experience they lost by praying at their grave. A hero the player leaves, including mid-journey, falls under the uncontrolled rules and can die for good; the player hears when a followed hero is in danger. When a followed hero of the player's faction loses a fight, they first enter a timed desperate state, cornered, and the player is notified. If the player jumps in before it expires, the fight resolves at full fidelity under the controlled rules, a grave rather than death; otherwise a roll decides between escape, capture and permanent death.

**Armies, later.** Heroes may one day serve in the armies of their factions' wars, with the player in the line of a large field battle; that waits for a proposal of its own.

**Legacy.** The fallen leave graves with their names where they fell, with their gear and a journal that can become a quest (D-197), heirlooms that carry their history, and kin who take up their name and sometimes a grudge; a deadly pass gathers a graveyard. Deeds of weight enter the history record, so tavern rumors and quests can cite them.

**Later, more humans.** Multiplayer means several humans controlling adventurers in the same simulation. Every individual has a controller slot, the simulation or a human, every change to the world is a command applied by one authority, and the field's accounting is one ledger for all, so a second human is a second controller, not a second game.

**Prototype first.** A headless prototype of one region (the field, the deterministic sampler, accounting, release and re-search, the seen-hero records) comes before any other adventurer work, with automated checks that heroes stay consistent across many searches and simulated days and that the field's counts balance.

The design is in P-027 (`docs/proposals/P-027-living-adventurers.md`); the decisions are D-148 to D-169, D-180 to D-183 and D-192 to D-199.

## 19. Magic and the Shards

**Mana.** Every hero who casts has one mana bar; the styles of melee cost vigor instead (D-1038). Magic never corrupts a character: no madness, no taint (D-200). Corruption belongs to cultures and factions (Section 5).

**Schools.** Each shard defines a school of magic after its aspect: fire, ice, the deep, storm. A school is stronger in a field round its shard that fades with distance but stays strong across most of the shard's home continent (D-202). Where two fields overlap, hybrid schools arise, steam where fire meets the deep and magma where fire meets stone, and the cultures of those borderlands blend (D-203).

**Spells and styles.** What an adventurer can do comes from their class and the lines they train, after Dark Age of Camelot (P-066, D-1330), and is the same in every world. The schools belong to the land: they shape its peoples, faiths, creatures and look, and give the director and the quests their themes.

**Shards as relics.** The shards a faction holds strengthen the damage of all its adventurers, in magic and melee, as relics do in Dark Age of Camelot (D-1331). A shard's aspect also sets a kind of damage, heat for fire and cold for ice: the creatures of its land deal it and resist it, and the faction that holds the shard resists it too (D-1332).

**The race and the ending.** Rival factions pursue the shards at the director's pace; a claimed shard moves to the rival's stronghold and becomes endgame content; only the player's faction can bind the god; and after the ending a new age may begin (Section 6; D-210 to D-212).

The design is in P-030 (`docs/proposals/P-030-magic-and-shards.md`).

## 20. Factions and Borderlands

**Factions from the shards.** Factions form round the shards in the history simulation, so the way the shards land decides each world's factions (D-205). Corruption drifts their cultures over centuries (Section 5).

**Borderlands.** Every faction border has contested borderlands at its connecting points (ports, airship stations, mountain passes), a few zones deep on each side (D-213). **Border keeps**, held by guards of very high level who kill intruders, block passage, as in Dark Age of Camelot (D-214).

**Shard forts.** A shard held near a border sits in a fort that heroes defend and raid; holding it strengthens all the faction's adventurers, and losing it takes that away (D-215, D-1331). Conflicting quests bring heroes of hostile factions into contact in the borderlands: one side is sent to light the beacon on a pass, the other to put it out.

**Heartlands.** Enemy heroes never enter a faction's heartland, the zones behind its border keeps (D-216). The heartland stays cozy; all fighting between factions happens in the borderlands and round the shards.

**Outside the factions.** Every people also has members who belong to no faction: robber bands on the roads and in the wilds, and tribes with a name, a home and a past from the history record. A tribe may be hostile, wary or friendly, and its stance may change. No people is hostile by birth: a foe is one by the band, tribe or faction it belongs to (D-1015).

The design is in P-031 (`docs/proposals/P-031-factions-and-borderlands.md`).
