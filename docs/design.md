# Wanderglobe Design Document

Title: Wanderglobe. Status: living document, version 0.1.

## 1. Vision

Wanderglobe is a single-player fantasy role-playing game in the tradition of theme-park MMOs such as World of Warcraft and EverQuest. Every world is generated procedurally and is unique: its terrain, climate, cultures, factions, religions, history, place names, zones, quests and main storyline all come from generation and simulation. The player creates a character, starts in a cozy village and travels outward through a world that grows more dangerous with distance, until a final confrontation with a sundered god at the far end of the world.

The game is a theme park built on top of a sandbox. The world exists as a complete simulated globe, but a game director arranges it so the player experiences a clean, legible progression with zones, level ranges, quest hubs and memorable set pieces. The game is fantasy throughout. It contains no modern warfare and keeps combat stylized, with little or no gore.

## 2. Design Pillars

**Everything is generated, nothing feels random.** Each feature of the world should have a reason that the player can discover. A ruin exists because a war destroyed a city; a road bends because it follows a river valley; a culture worships fire because it lives beside a burning shard of the god.

**Theme-park clarity.** The player always knows roughly where to go next, which zones suit their level and what each settlement offers. Returning to an early zone at high level should feel trivial, with gray mobs that pose no threat.

**Majestic, epic and cozy.** The world alternates between comfortable villages, long journeys through beautiful landscapes and dramatic landmarks seen from far away. Long view distances, weather, clouds and the day-night cycle carry much of this mood.

**Discovery.** Nooks and crannies reward exploration: hidden caves, forgotten shrines, sacked cities under dust, oases, lone towers. Knowledge of the world, including maps and shard locations, is uncovered over time.

**Scale as a feature.** The world is very large, on the order of 1,000 km in diameter, with several continents. Travel takes time and matters. The size may shrink if testing shows it helps pacing.

## 3. Visual Style

The look is cartoony and charming, in a retro low-polygon style with flat shading and faceted surfaces, matching the existing terrain generator. Trees, vegetation, rocks and structures use low-polygon models. The camera sits in third person, behind and slightly above the character, as in World of Warcraft. Atmosphere, lighting, clouds and long sightlines do most of the work in making scenes look striking.

## 4. World Foundation

The world builds on the procedural globe salvaged from an earlier project, now extracted into this repository. The globe already provides continents, erosion, drainage and rivers, road networks, settlements, clouds and weather, and a day-night cycle. Wanderglobe treats this generator as the physical layer and adds the cultural, historical and gameplay layers above it.

World generation currently takes minutes. The target is a full pipeline, including history simulation and director passes, that completes within a few minutes on a typical machine and produces a world that can be saved and reloaded from a seed.

## 5. History Simulation

After the physical world is generated, a history simulation runs over several thousand simulated years. Peoples migrate along rivers and coasts, settlements grow at good harbors and fertile valleys, kingdoms rise and fall, wars break out over passes and resources, and plagues or catastrophes cause collapses. The output is a historical record and a set of traces in the world: ruins, borders, feuds, alliances, dialects, place names, religions and traditions.

The tone of this history aims for the depth and weight of works such as the Malazan Book of the Fallen, without borrowing their stories. Side quests and lore draw on this record, so many quests explain why a place is the way it is.

## 6. The Sundered God

The main storyline centers on a god who was sundered, or chained, at the dawn of history. The sundering is the first event of the history simulation. Its aspects, or shards, land in extreme places in the world, and each aspect takes its character from the terrain where it lands: temperature, ruggedness, altitude, snow and ice, desert, jungle, deep water. A shard in a volcanic range becomes an aspect of fire; one in a frozen range becomes an aspect of ice; one in a drowned basin becomes an aspect of the deep.

The shards then shape the history that follows. Cultures form around them as worshippers, wardens or exiles; wars are fought over them; regions fall to their corruption. When the player reaches an aspect, the region's whole history leads up to that encounter. Shards sit in different level bands, so the player can choose an order, and they likely tackle the lower ones first. Defeating or binding the aspects builds toward a crescendo: a final battle at a location the director chooses for its drama.

Shards begin as rumors. A tavern keeper mentions a frozen thing in the northern peaks; the player buys or earns a map that marks it.

## 7. The Game Director

The game director analyzes the generated world and arranges it for play. It interrogates the terrain, road networks, settlements and history to understand the lay of the land, then makes the large decisions: where the player starts, how zones divide the land, which level band each zone receives, where shards and the final battle sit, and how the main quest line runs.

The director delegates detailed work to specialist roles, which act like employees. Each receives a brief from the director describing a zone or site: biome, level band, story role, target mood and key landmarks. Specialists then bend the content toward that brief. Examples include a settlement planner, a set dresser, a quest writer, a naming and language specialist, an encounter designer, a landmark placer and a diorama maker, who places small authored-feeling scenes (a cottage in the woods, a cave, a traveller's last shelter, a monster camp round a cairn) at the ends of paths and trails. Each specialist will receive its own design proposal.

The director may poke and nudge the world, inserting settlements, temples, castles, ruins and quest structures where the brief needs them. Before it locks a world, the director runs a simulated playthrough along the main quest path and checks the difficulty curve, travel times and pacing. If a region feels flat or a boss sits somewhere dull, it adjusts and regenerates that part.

## 8. Starting Zone

The player always starts in a cozy zone covering roughly levels 1 to 5. The director scores candidate sites for coziness and picks the best: mild climate, gentle slopes, a river, a small settlement, enough land for the early levels, and a dramatic landmark visible on the horizon. The start is usually temperate, such as elven forest or Cotswold-like hills, but a friendly jungle or a desert of oases also qualifies.

Coziness comes from set dressing as much as from biome. A harsh desert becomes welcoming with watering holes, palm oases and quaint structures. The director therefore treats mood as a separate setting from biome, and the set dresser bends each zone toward the mood in its brief.

## 9. Progression and Difficulty

Level ranges rise with travel distance from the start, measured as the shortest path along the road network on each continent rather than straight-line distance. Difficulty rises in zone-sized steps, so each zone has a clear level band. The curve rises steeply near home and flattens farther out, so the starting continent covers roughly the first half of the levels. Other continents hold the higher bands and most of the shards, and the first sea crossing acts as a chapter break.

Mobs far below the player's level appear gray and pose no threat. The level cap is around 100; the exact cap and the shape of the curve remain open.

## 10. Travel and Knowledge

Travel expands in steps. The player walks and rides first, then unlocks griffin routes along discovered roads, then ships and airships to distant continents. Portals arrive late, as a high-level spell or a purchased service. Long sea and air crossings may use a loading transition, although the full globe exists and could be shown.

The player begins with little knowledge of the world. Maps, shard locations and travel routes are uncovered through exploration, rumors, purchases and quests.

## 11. Quests

Quests come in three layers. The main quest follows the sundered god across the world. Regional quest chains tell each zone's story from the history record. Side quests fill settlements with local problems, errands and secrets. The quest writer works from zone briefs and historical events, so quests refer to real places, factions and past events in the generated world. Many side quests start from those scenes: a letter found in a shelter, a hermit who stopped coming to market, a camp to clear. A detailed quest grammar is a separate proposal.

## 12. Characters, Classes and Gear

The player creates a character with a class, attributes and appearance, then gains levels, abilities, equipment and gear. Gear is generated procedurally, with rarity tiers and names that draw on the world's cultures and history. Class design, ability systems and itemization each need their own proposal.

## 13. Combat and Tone

Combat follows the tab-target, ability-bar style of World of Warcraft and Dark Age of Camelot, with stick-and-face positioning: the player selects a target, faces it and stays in range while using abilities. The game avoids Diablo-style action combat. Combat stays stylized and fantastical, with little or no gore. The game contains nothing resembling modern warfare.

## 14. Technical Assumptions

The procedural globe is the starting codebase. Generation is deterministic from a seed and runs in stages: physical world, history simulation, director layout, specialist passes, validation. Animation, character models and combat feel are acknowledged challenges, deferred to later phases.

## 15. Roadmap

1. **Foundation.** Clean up the extracted globe; establish the repository structure, seeds, saving and loading, and the documentation process.
2. **Walkable world.** A third-person character walks the globe with day-night cycle, weather and long view distances; low-polygon vegetation, rocks and settlements; roads, footpaths and game trails that wind through the land; the first small scenes along them.
3. **History simulation.** Peoples, cultures, factions, religions, wars and ruins over simulated millennia, with a readable history record and naming system.
4. **Director and zones.** Start selection, zone division, level bands by road distance, zone briefs and the first specialists.
5. **Character and combat.** Character creation, classes, attributes, leveling, basic mobs and tab-target combat.
6. **Quests and settlements.** Quest givers, side quests and regional chains generated from briefs and history.
7. **Gear and loot.** Procedural items, rarity tiers, vendors and inventory.
8. **Travel network.** Mounts, griffin routes, ships and airships, portals and map discovery.
9. **The sundered god.** Shard placement, terrain-derived aspects, the main quest line and the final battle.
10. **Validation and polish.** Simulated playthroughs, pacing checks, audio, effects and balancing.

## 16. Development Process

The repository holds this design document plus four living files. A **build order** lists work packages in sequence. A **decision log** records each decision with date and rationale. A **to-do list** tracks open tasks. A **proposals track** holds out-of-band design ideas; each proposal is either prioritized, added to the build order or parked. Niklas checks in a few times per day to review progress, give feedback and sign off packages before the next begins.

## 17. Open Questions

- [ ] World size: keep 1,000 km diameter or shrink for pacing?
- [ ] Level cap and the exact shape of the difficulty curve.
- [ ] Class list and ability design.
- [ ] Combat details: facing and range rules, positional abilities, global cooldown.
- [ ] Number of god aspects, and whether binding or defeating them differs.
- [ ] Role of an LLM, if any, in naming, dialogue or quest text.
- [ ] Full list of director specialists and the format of zone briefs.
- [ ] Whether sea and air crossings play in real time or use transitions.
- [ ] Save model: one persistent world per character, or several worlds.
