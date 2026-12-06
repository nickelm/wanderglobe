# Decision Log

Every decision that cannot be derived from the code, with its date, rationale and status. Nothing is deleted: a superseded entry keeps its text and gains a one-line reason and the id that replaced it. An open entry states the question, what the code does today and a recommendation where there is one.

Status words: **holds**, **superseded**, **open**. Ids are `D-nnn` and never reused.

The entries dated 2026-11-26 were written on the day the design document arrived. D-001 to D-025 record what the code base already embodied, taken from the former `CLAUDE.md` rules and the extraction notes (`docs/archive/extraction-notes.md`); D-026 to D-041 record the decisions of `docs/design.md` by section; D-042 to D-051 are the conflicts between the code and the design, of which D-042 to D-047 and D-051 were decided the same day and D-048 to D-050 stay open; D-052 to D-064 record Niklas's answers to the first proposals; D-065 to D-075 his answers to P-016 (2026-11-27); D-076 to D-082 his answers to P-017, terrain level of detail (2026-11-27); D-083 to D-088 record decisions and questions from work packages (WP-1.3, WP-1.5, WP-1.6); D-089 Niklas's answer to P-018; D-090 his answers to P-019, controls (2026-11-28); D-116 to D-122 his answers to P-022, ground detail (2026-11-30). D-148 to D-156 record Niklas's change to the design on 2026-12-01, living adventurers, and D-157 to D-159 the questions it opened (P-027); D-160 to D-165 his revision of the same day (the population field, search and reach), D-166 to D-169 his second review (follow, rally flags, armies, the remains of the fallen), and D-180 to D-183 his third, on 2026-12-02 (graves, retirement, standing orders, flags on the globe, lineage). D-192 to D-216 record his brainstorm later the same day: D-192 to D-199 on living adventurers, D-200 to D-204 and D-210 to D-212 on magic and the shards (P-030), D-205 to D-209 and D-213 to D-216 on factions and borderlands (P-031); D-217 and D-218 are questions the brainstorm opened. Niklas's review the same day decided D-216 to D-218 and accepted P-030 and P-031 (D-219). D-171 to D-174 are questions from WP-2.4, settlement plans from organic cores. D-286 records Niklas's revision of P-037 on 2026-12-05, the painted saga, which retires the faceted look (D-028); D-287 to D-293 are the questions it opened, decided the same day. D-307 to D-316 come from P-039, micro-terrain (2026-12-06): D-307 and D-308 were decided in Niklas's brief, D-309 to D-312 and D-315 at his review the same day; D-313, D-314 and D-316 stay open.

## Decisions that hold from the globe

### D-001 · 2026-11-26 · holds · SI units everywhere

Meters, seconds, radians, kilograms, converted at the boundary with `src/core/units.ts`; nothing stores a non-SI value. One unit system removes a class of errors at every interface, and the world's figures are tuning values anyway.

### D-002 · 2026-11-26 · holds · World time is a float64 second count

`WorldTime` counts seconds since the world's epoch; the calendar maps it to days and seasons. One clock for the sun, the moon, the weather and, later, the history and the game.

### D-003 · 2026-11-26 · holds · Planet-centered float64 coordinates with a fixed cube-face order

World coordinates are planet-centered Cartesian meters in float64 (+Y north pole, +Z latitude 0 / longitude 0, +X 90° E). Cube faces 0..5 are +X, −X, +Y, −Y, +Z, −Z with the equi-angular warp; the order is fixed because baked maps depend on it.

### D-004 · 2026-11-26 · holds · Camera-relative rendering

The camera stays at the origin and every object's GPU position is the float64 difference from the eye. Float32 cannot hold planet-scale positions to the centimeter.

### D-005 · 2026-11-26 · holds · Determinism through named random streams

No `Math.random()` in `core`, `world` or `workers`; every stage draws from `rng(seed, "stage")` and forks sub-streams. Adding a stage never changes another stage's output, so the same seed gives the same world on every machine, and so every later layer (history, director) can be a stage.

### D-006 · 2026-11-26 · holds · Layer separation enforced by lint

`core` imports nothing else; `world` never imports the renderer or the app; the settlement generator imports nothing of the renderer, the app, the workers or the weather; workers and the renderer never import the app pages. The world must be computable without a screen.

### D-007 · 2026-11-26 · holds · WebGPU only

No WebGL path. The generator's erosion and tile synthesis are compute shaders; a second renderer would double every shader. The post-`init()` backend check guards against three's silent fallback.

### D-008 · 2026-11-26 · holds · Static hosting without cross-origin isolation

A static site under `/wanderglobe/` with no server and no custom headers: no `SharedArrayBuffer`, no `Atomics.wait`; workers exchange transferred buffers. Keeps hosting free and deployment a push.

### D-009 · 2026-11-26 · holds · The world graph is the planning interface

Anything that plans over the world reads `src/world/graph/` and never heightmaps or tiles; new planning facts are added to the graph. Execution may query the one height function. The graph is plain data that survives structured cloning and IndexedDB.

### D-010 · 2026-11-26 · holds · Unsteered physical generation

No validity check and no rejection: every seed is a world, and a seed may be mostly ocean. The one exception serves variety: a continent's character is drawn from what its tectonics allow, and look-alike continents are redrawn at most twice. The director's local nudges are bounded by D-045.

### D-011 · 2026-11-26 · holds · Landform, biome and surface are separate layers

Landform from tectonics and rock, biome from climate stacked by altitude, surface character from soil, water and disturbance. Zones, props and wonders read the three and never write them.

### D-012 · 2026-11-26 · holds · One height function and protected channels

Every change to the terrain beyond the tile kernel is an analytic edit applied after the render detail; `HeightService` is the ground where tiles are not to be waited for; everything that asks for height asks there. No edit raises the ground in a river channel, and a road crosses a river on a bridge, never on terrain.

### D-013 · 2026-11-26 · holds · Settlements are the world's

The settlement generator keys styles to cultural regions and knows nothing of any game's rules; a game layer reads its exports and sets lighting and ruin states through the renderer's city layer. See D-046 for where cultural regions will come from.

### D-014 · 2026-11-26 · holds · Models are built in code from JSON specs with budgets

Trees, buildings, props, bridges and figures come from small specs under `src/data/models/` with a triangle budget per class; no hand-modeled or photographic assets. Assets stay reviewable as text and cheap to add.

### D-015 · 2026-11-26 · holds · Worlds come from the seed itself

The source project retried a seed through a validity check tied to its game; Wanderglobe accepts every seed. Seeds the source retried produce a different world here.

### D-016 · 2026-11-26 · holds · Wonders are chosen in the world layer

Five to fifteen per world, by importance, at most two of a kind and 120 km apart, from `rng(seed, "wonders")`. The source pulled its choice toward its game's places; Wanderglobe's set differs and is the world's own.

### D-017 · 2026-11-26 · holds · Shipping routes and straits stay

They feed the named straits, so feature ids and names stay stable, and they are the sea legs of the travel network to come.

### D-018 · 2026-11-26 · holds · `GENERATOR_VERSION` restarted at 1; the database is `wanderglobe-worlds`

No cached world of the source project is ever read. Any change to generation output bumps the version so cached worlds regenerate.

### D-019 · 2026-11-26 · holds · Citations removed, explanations kept

Comments that cited the source project's design log lost the citation and kept the reason. This log starts fresh with D-001.

### D-020 · 2026-11-26 · holds · The fly mode is the observer camera

Its ceiling rose from 20 km to 5,000 km since the terrain quadtree already renders from orbit; the map is a separate view. Nothing above 20 km is tuned (a known gap).

### D-021 · 2026-11-26 · holds · three.js pinned to r187, TypeScript to 6.0

Three's WebGPU, TSL and compute APIs change between releases; typescript-eslint 8.x supports TypeScript below 6.1. Upgrades are deliberate packages, never drive-by.

### D-022 · 2026-11-26 · holds · The repository lives in Dropbox

`node_modules` and `dist` carry the `com.dropbox.ignored` stream; Vite's cache lives in the OS temp directory. Several sessions may work in the one folder at once, so check `git status` before and after a change.

## Superseded

### D-023 · 2026-11-26 · superseded · Wanderglobe is a procedural globe and nothing else

The extraction framed the repository as a world layer for some game to build on, knowing nothing of any game.
**Superseded 2026-11-26 by D-026:** Wanderglobe is the game; the globe is its physical layer.

### D-024 · 2026-11-26 · superseded · Industry specs kept for later use

Industry sites at towns were dropped at the cut, but the factory-hall, stack and fuel-tank specs stayed and settlement plans still lay out industrial districts and list works, refineries and power stations as places.
**Superseded 2026-11-26 by D-043:** no modern-era content; the specs and places go in phase 2.

### D-025 · 2026-11-26 · superseded · The world layer names everything

Toponymy (`src/world/names/`) names every feature, settlement, road and zone from the seed, with one naming flavor per landmass.
**Superseded 2026-11-26 by D-046:** the history simulation owns cultures and so dialects and place names; the world layer's names become the defaults it may overwrite. Holds in the code until phase 3.

## Decisions of the design document

### D-026 · 2026-11-26 · holds · Wanderglobe is a single-player, procedurally generated fantasy RPG

In the tradition of theme-park MMOs such as World of Warcraft and EverQuest: every world unique from a seed, a character who starts in a cozy village and travels outward toward a sundered god; a theme park built on a sandbox, arranged by a game director. Fantasy throughout, no modern warfare, little or no gore. (`docs/design.md`, Section 1.)

### D-027 · 2026-11-26 · holds · Five design pillars

Everything is generated, nothing feels random; theme-park clarity; majestic, epic and cozy; discovery; scale as a feature. Every change serves at least one and contradicts none. (Section 2.)

### D-028 · 2026-11-26 · superseded · Cartoony retro low-poly look, third-person camera

Flat shading and faceted surfaces, matching the existing terrain generator; low-polygon trees, rocks and structures; the camera behind and slightly above the character. Atmosphere, lighting, clouds and sightlines carry the drama. (Section 3; `docs/visual-style.md` Part I stays the guide.)
**Superseded 2026-12-05 by D-286:** the faceted, flat-shaded look is retired for a painted saga; the third-person camera holds, carried into D-286.

### D-029 · 2026-11-26 · holds · The procedural globe is the physical layer; the whole pipeline runs in a few minutes

Wanderglobe treats the extracted generator as the physical layer and adds cultural, historical and gameplay layers above it. The target is the full pipeline, including history and director passes, within a few minutes on a typical machine, producing a world that saves and reloads from a seed. (Section 4; the budget itself is D-048.)
**Its clause on a few minutes superseded 2026-12-06 by D-321:** generation time is not a concern; the pipeline may take as long as it needs.

### D-030 · 2026-11-26 · holds · A history simulation runs after the physical world

Several thousand simulated years of migration, growth, kingdoms, wars, plagues and collapses, leaving a historical record and traces in the world: ruins, borders, feuds, alliances, dialects, place names, religions, traditions. Side quests and lore draw on the record. (Section 5.)

### D-031 · 2026-11-26 · holds · The sundering is the first event of history; shards take their aspect from their terrain

A god sundered at the dawn of history; its shards land in extreme places and each aspect follows its landing terrain (fire in a volcanic range, ice in a frozen one, the deep in a drowned basin). Shards shape the history that follows, sit in different level bands, begin as rumors, and build toward a final battle the director sites for drama. (Section 6.)

Refined by D-202, D-205 and D-210 to D-212 (2026-12-02): the shards define schools of magic and the factions that form round them, so they are placed when history begins; a claimed shard moves to a rival's stronghold; only the player's faction binds the god, and a new age may follow.

### D-032 · 2026-11-26 · holds · A game director arranges the world and delegates to specialists

The director reads terrain, roads, settlements and history, then decides the start, the zones, the level bands, the shard and final-battle sites and the main quest line. It briefs specialist roles (settlement planner, set dresser, quest writer, naming and language, encounter designer, landmark placer, and others) with biome, level band, story role, mood and landmarks. It runs a simulated playthrough before locking a world. (Section 7; how it may change the world is D-045.)

### D-033 · 2026-11-26 · holds · The player starts in a cozy zone scored by the director; mood is separate from biome

Levels 1 to 5, mild climate, gentle slopes, a river, a small settlement, room for the early levels and a dramatic landmark on the horizon; usually temperate, but a friendly jungle or an oasis desert qualifies. Coziness is set dressing as much as biome. (Section 8.)

### D-034 · 2026-11-26 · holds · Level bands rise with road distance from the start, in zone-sized steps

Distance is the shortest path along the road network on each continent; the curve is steep near home and flattens farther out, so the starting continent holds roughly the first half of the levels, other continents the higher bands and most shards, and the first sea crossing is a chapter break. Mobs far below the player's level are gray. Cap 100 (D-052); the curve's shape is open (P-002). (Section 9.)

### D-035 · 2026-11-26 · holds · Travel and knowledge expand in steps

Walk and ride, then griffin routes along discovered roads, then ships and airships, portals late. Maps, shard locations and routes are uncovered through exploration, rumors, purchases and quests. (Section 10.)

### D-036 · 2026-11-26 · holds · Three layers of quests

The main quest follows the sundered god; regional chains tell each zone's story from the history record; side quests fill settlements with local problems, errands and secrets. Quests refer to real places, factions and events of the generated world. (Section 11.)

### D-037 · 2026-11-26 · holds · Characters, classes and procedural gear

A class, attributes and appearance; levels, abilities and equipment; gear generated procedurally with rarity tiers and names from the world's cultures and history. Classes, abilities and itemization each get a proposal. (Section 12.)

### D-038 · 2026-11-26 · holds · Tab-target, stick-and-face combat; no action combat; little or no gore

As in World of Warcraft and Dark Age of Camelot: select a target, face it, stay in range, use abilities. Not Diablo-style. Stylized and fantastical throughout. (Section 13.)

### D-039 · 2026-11-26 · holds · A staged, deterministic pipeline

Physical world, history simulation, director layout, specialist passes, validation, all deterministic from the seed. Animation, character models and combat feel are deferred to later phases. (Section 14; D-005 applies to every stage.)

### D-040 · 2026-11-26 · holds · The roadmap's ten phases in order

Foundation; walkable world; history simulation; director and zones; character and combat; quests and settlements; gear and loot; travel network; the sundered god; validation and polish. `docs/build-order.md` carries the packages. (Section 15.)

### D-041 · 2026-11-26 · holds · Four living files and a sign-off cadence

A build order, a decision log, a to-do list and a proposals track beside the design document. Niklas checks in a few times a day, reviews, gives feedback and signs off each package before the next begins. (Section 16; `CLAUDE.md`, "Development Process" and "Review and Sign-off".)

## The code against the design

### D-042 · 2026-11-26 · holds · The planet is 1,000 km in diameter; landforms keep their size

**Question.** The code's planet has a radius of 1,000 km (`PLANET_RADIUS` in `src/core/units.ts`; `docs/world-design.md`, "Scale and Range"); the design says a diameter on the order of 1,000 km. **Decision (Niklas, 2026-11-26).** Shrink to a 1,000 km diameter, a radius of 500 km. Mountains stay tall and geographic features keep their present size: the landform gain, the relief scale of ranges and plateaus, zone sizes, wonder spacing and the other regional extents keep today's values rather than following `R / R_Earth` down, so only the landmasses and oceans shrink. Package WP-1.6 makes the change, retunes what the scale section ties to the radius, and bumps `GENERATOR_VERSION`. P-001.

### D-043 · 2026-11-26 · holds · No modern-era content

**Question.** The world still generates and draws railways, road classes named motorway, trunk and secondary with route numbers, asphalt with lane lines, streetlights and lit window bands, tunnels and suspension bridges, industry places and landmarks, tower blocks and concrete microdistricts, and the model specs for them; the inventory with files is in `docs/build-order.md`, WP-1.7. **Decision (Niklas, 2026-11-26).** None of it stays. Every row is removed or recast to a pre-industrial equivalent: railways and route numbers go; road classes become fantasy roads (a king's road, a road, a track); lamps for streetlights; mills, forges, kilns and quarries for industry; temples, keeps and towers for the tall landmarks; bridges in stone and timber kinds; houses, halls and shophouses in generated cultural styles (D-046). The work lands in phase 2 as one visual package; until then nothing modern is extended, and `docs/world-design.md` and `docs/visual-style.md` describe the code as it is.

_Refined 2026-11-27 by D-065: the work lands in several phase-2 packages, railways first._

### D-044 · 2026-11-26 · holds · The world's zones are the game's zones

**Question.** The world's zones are named regions 16–63 km across with a look recipe (`src/world/zones.ts`); the design's zones carry a level band and a brief. **Decision (Niklas, 2026-11-26).** One concept, one word. The zones the world already generates, bounded by ridges, rivers, coasts and escarpments, named from their geography and limited in size, continue, and each receives a level band from the director (D-034). No renaming. Consequence for phase 4: zones become planning objects, so they move from presentation data into the world graph (D-009), and the director reads them there. P-007's brief is per zone.

### D-045 · 2026-11-26 · holds · Unsteered generation, with local nudges by the director

**Question.** D-010 says nothing steers the physical world and nothing is rejected; the design's director inserts structures and "adjusts and regenerates" parts. **Decision (Niklas, 2026-11-26).** Mostly generate and adapt: the physical pipeline stays seed-pure and unsteered, and the director works above it, choosing the start, the zones, the shard sites and the final battle. The director may nudge locally: terraform small parts through the edit system (D-012), add or change settlements through the graph, adjust small rivers and streams, and place scenery and decorations. Nudges are a deterministic stage from the seed (D-005), bounded in extent, and never a regeneration of the physical world; "regenerate" means re-running a director pass with new parameters.

### D-046 · 2026-11-26 · holds · The history simulation owns cultures and names

**Question.** Toponymy, settlement siting and cultural style regions are world-layer stages today. **Decision (Niklas, 2026-11-26).** Yes to history: in phase 3 the history layer assigns cultures to regions, grows, renames, abandons or ruins the world's settlements, and chooses naming flavors with morphology (D-062). The world's sites and names stay as the physical defaults the history may overwrite. The settlement generator's interface (D-013) does not change.

### D-047 · 2026-11-26 · holds · Profiles hold worlds; worlds hold characters

**Question.** One persistent world per character, or several worlds. **Decision (Niklas, 2026-11-26).** Option 3 of P-009: a profile holds one world with several characters, as a realm in the reference games, and a profile may also roll a new world with new characters. A character belongs to its world. The save record of WP-1.4 carries profile, world (seed, parameters, generator version) and character state.

## Open

### D-048 · 2026-11-26 · superseded · Generation time budget

**Question.** The design says generation "currently takes minutes" and targets a few minutes for the whole pipeline including history and director (Section 4). The README says about a minute for the first generation and seconds from cache; stage timings exist but are not reported. **Recommendation.** Measure in WP-1.5, then set a budget: about one minute for the physical world, one for history, one for the director and its specialists, on a mid-range laptop.

_Measured 2026-11-27 (WP-1.5; `docs/world-design.md`, "Generation time")._ On the reference laptop (D-077) in the browser, seed 1983 at the default grids takes **139.5 s** cold to a walkable world: 5.5 s for the planet and its graph, 11.3 s for the terrain at 1024² (erosion 3.8 s), **101.7 s for aligning roads and railways** on the worker pool, and 21 s on the main thread and in hand-offs between the phases. **Recommendation, revised.** On the reference laptop, for a cold world at the default grids: the whole generation within **3 minutes** to a walkable world; the physical layer within **90 s**, the history simulation **60 s**, the director with its specialists **30 s**; a world from the cache within **10 s**. The physical layer is 50 s over its budget today, and the alignment is where the time goes. Three levers, cheapest first: the pool took at most 8 workers (`src/workers/alignmentPool.ts`; 16 since D-084), so 16 of the laptop's 24 threads idled through it, and `?alignWorkers=n` measures what more workers buy (the GPU's tile synthesis is shared and may become the limit); removing the railways (WP-2.1) takes 16% of the link length away; and the route classes of WP-2.2 (D-066) should carry an alignment budget of about 50 s, measured with this report. The 21 s between the phases, now broken down by the report, come next. The history simulation reads only the world graph, which exists after about 6 s, so it runs in the worker while the GPU erodes and the pool aligns, on threads the pool leaves free, so that its 60 s overlap the physical layer instead of adding to it. Every new pass reports `StageTiming` into the same report.

**Decision** (Niklas, 2026-11-27). No binding budget for now: the time to generate a world matters little in the first round. The figures above stay as guidance, every pass reports into the same timing report, and the question returns when the history simulation and the director exist, or at the latest in phase 10. The railways go in WP-2.1 as planned, and the alignment pool takes more workers (D-084).

Refined by D-208 (2026-12-02): the history simulation may take a long time to run; the physical world and the director keep the aim of a few minutes.
**Superseded 2026-12-06 by D-321:** no stage has a time budget; generation may take time.

### D-049 · 2026-11-26 · holds · UI typeface and panels

**Question.** `docs/visual-style.md`, "User Interface", prescribes a monospaced or pixel face and dark translucent panels, which suit the development shell. A fantasy RPG's interface will want its own voice. **Recommendation.** Keep the current UI rules for the shell and debug panels; write a proposal for the game's interface when phase 5 approaches. Low priority.

**Decision** (Niklas, 2026-11-28). Deferred to phase 5. The shell and debug panels keep the style guide's rules (the system's monospaced face, dark translucent panels); the game's interface gets a proposal as phase 5 approaches.

### D-050 · 2026-11-26 · holds · Controls

**Question.** The walker uses WASD with a captured mouse to look (`src/app/walker.ts`, `src/app/mouseCapture.ts`); the reference games use click-drag to look and turn, with tab targeting. The chase camera (`src/render/world/camera/chaseCamera.ts`) fits either. **Recommendation.** Switch to the reference scheme in phase 2 when the character work begins; keep mouse capture as an option.

**Decision** (Niklas, 2026-11-28). The reference scheme, in P-019: left drag orbits the camera, right drag turns the character with it, both buttons run forward, short presses stay clicks for targets and interaction, and the pointer is locked only while a drag lasts. Mouse capture survives in the free camera. Details in D-090.

### D-051 · 2026-11-26 · holds · A branch per package; main is signed off and deploys itself

**Question.** `.github/workflows/deploy.yml` deployed to GitHub Pages on every push to `main` and ran the tests only there. **Decision (Niklas, 2026-11-26).** Keep the automatic deploy: `main` holds signed-off work only, and every push to it deploys. Each work package lives on a short-lived branch off `main` named after it (`wp-1.3-structure`), with small commits pushed to GitHub as they go. At sign-off the branch is merged into `main` locally and pushed, then deleted. Pull requests are not needed for one developer; they stay available when a review page on GitHub helps. Two sessions working at once take a `git worktree` each, since the tree lives in one Dropbox folder. The workflow type-checks, tests and builds every branch on push, and deploys only `main`, so a package's failures show before its merge.

## Decisions on the first proposals

Niklas's answers of 2026-11-26 to the proposal stubs; each proposal records the same decision.

### D-052 · 2026-11-26 · holds · Level cap 100

Tentative: the cap is 100 and the curve's shape is decided in phase 4 against plots of level over road distance on real seeds. P-002.

### D-053 · 2026-11-26 · holds · A classic trinity of classes to start

Warrior, priest, mage as the first classes, with the class and group design of Dark Age of Camelot as the inspiration; more classes and specializations later. P-003.

### D-054 · 2026-11-26 · holds · Combat in the manner of World of Warcraft, with cooldowns

Tab target, facing and range rules, a global cooldown and per-ability cooldowns, stick-and-face positioning; stylized, little or no gore (D-038). P-004.

### D-055 · 2026-11-26 · holds · God aspects vary by world and mark the land around them

The number of aspects varies by world, each drawn from a list of aspects by the terrain its shard lands in, and each shapes the landscape around it: fire-blasted, wind-scoured, flooded, frozen and so on. Binding versus defeating stays open within P-005.

Refined by D-202 and D-207 (2026-12-02): each aspect defines a school of magic; the marked land is the scarred land of corruption, used as high-level zones.

### D-056 · 2026-11-26 · holds · No language model for now

Names, dialogue and quest text come from grammars and templates, deterministic from the seed. Revisit if templated text reads flat in phase 6. P-006.

### D-057 · 2026-11-26 · holds · The six named specialists, plus a historian as needed

Settlement planner, set dresser, quest writer, naming and language, encounter designer, landmark placer; a historian specialist that turns the history record into a zone's story is added when phase 4 needs it. The zone brief is a typed, cloneable record per zone (D-044). P-007.

_Extended 2026-11-27 by D-071: a seventh specialist, the diorama maker._

### D-058 · 2026-11-26 · holds · Sea and air crossings use a loading transition for now

As in the reference games: fade out at the quay, fade in at the far port. Real-time crossings may return later. P-008.

### D-059 · 2026-11-26 · holds · Every zone has a quest hub

The settlement planner gives each zone at least one settlement that serves as its quest hub, with the furniture the quest writer reads (an inn, a notice board, quest givers). P-010.

### D-060 · 2026-11-26 · holds · The set dresser writes recipes, scatters mood props and works from a mood vocabulary

All three levers of P-011: finish and apply the zone recipe fields, add a mood props channel, and name moods in a small vocabulary with a table of levers each.

### D-061 · 2026-11-26 · holds · Quests are graph queries

Quest templates with slots filled by queries over the world graph and the history record, so a quest exists only where the world has what it needs and every quest points at something the player can walk to. P-012.

### D-062 · 2026-11-26 · holds · Names have morphology, in a few flavors per world

The toponymy generator gains roots and affixes so a culture's names share meaning as well as sound, with a few flavors per world chosen by the history layer (D-046). P-013.

### D-063 · 2026-11-26 · holds · Encounters from mob families, templates and road distance

Mob families per biome and god aspect with a level range per zone; encounter templates (camp, lair, patrol, boss at a landmark) placed against the graph and the terrain; density that grows with distance from roads and settlements. P-014.

### D-064 · 2026-11-26 · holds · Landmarks chosen from what exists, scored by visibility

The landmark placer chooses among the world's wonders and prominent features, scoring candidates by how much of the zone sees them through the line-of-sight helpers; built landmarks come later through the graph and the edit system (D-045). P-015.

## Decisions on P-016, small-scale structure

Niklas's answers of 2026-11-27 to P-016 (`docs/proposals/P-016-routes-paths-and-dioramas.md`), which holds the design in full. The packages are WP-2.1 to WP-2.8 in `docs/build-order.md` and the later-phase entries there.

### D-065 · 2026-11-27 · holds · Railways go first, as their own package

Railways, stations, yards, rail bridges, the rail router classes and every layer that draws them are removed in WP-2.1, the first package of phase 2, before anything extends the alignment tier. The rest of D-043's inventory is spread over WP-2.2 (roads and bridges), WP-2.4 (settlement places, landmarks, building kinds and models) and a later phase-2 package (lights and plumes).

### D-066 · 2026-11-27 · holds · Four route classes, all of them winding

Main road, local road, footpath and game trail are the types; D-043's king's road, road and track are in-world names of the first two. Main and local roads are graph roads with corridor edits; footpaths and trails are surface marks that edit no terrain and ford small streams or cross on footbridges. Every class winds: the router's ground preference and seeded wander apply to all four, scaled to each class's radius, and reuse makes networks branch. Route numbers go.

### D-067 · 2026-11-27 · holds · Settlements at pre-industrial scale, down to hamlets

A city above 10,000 people, a town 1,000–10,000, a village 100–1,000, a hamlet under 100, a farmstead one household. Targets for a 500 km world: 4–8 cities, 40–80 towns, 1,500–3,000 villages (at least one per settled zone), 8,000–15,000 hamlets, farmsteads at 1 per 1–4 km² of farmland. Today's world has 214–340 settlements, fewer than its zones.

### D-068 · 2026-11-27 · holds · Settlement plans grow from organic cores; no grids

Niklas: the gridded settlements are not good, and the Voronoi-influenced radial centers need to come back. Every settlement plan grows from an organic core (`src/world/settlements/oldCore.ts`: Voronoi wards, lanes on their edges, a ring, a market square) with radial streets from the square to the gates where the roads arrive; the tensor field keeps its river, coast and contour terms and loses its base grid and the grid along arterials. No style plans a grid, a downtown of towers or microdistricts (D-043). Buildings do not show in the browser today although `buildings` and `citiesOn` default to on; WP-2.4 finds the cause first.

Built in WP-2.4 (2026-12-02): every city, town and village plan grows from wards round a square or green with radial streets to the roads and gates, a ring round a town's core and suburbs along the radials; hamlets cluster round a green or a crossroads; the tensor field keeps only its boundary and contour terms, for back lanes; the grid, tower and microdistrict styles, districts and building kinds are gone (D-171); places and landmarks are pre-industrial, drawn from a settlement kit of JSON specs. The browser question is answered in WP-2.4a (`docs/build-order.md`).

### D-069 · 2026-11-27 · holds · Two tiers: the world graph and a zone tier on demand

The world graph keeps what plans at the scale of a continent: settlements down to hamlets, main and local roads as topology. A zone tier, computed per zone when the player comes within a zone's width, from the seed, the graph, the zone brief, the history record and the one height function, holds local-road alignments, footpaths, trails, farmsteads and dioramas, and is the graph extension that quests query inside a zone (D-061). Its output never depends on the order of visits (D-005). Vignettes stay a pure function of the cell, like the props.

### D-070 · 2026-11-27 · holds · The diorama grammar

A diorama kind is _(S, P, H, B, M, R)_: site requirements, parts, story hooks, level band, mood and relations, as a JSON spec under `src/data/dioramas/`, with states that quests change and three scales (vignette, diorama, site). Density targets per km² are tuning values in a table (P-016, section 5), from 0.5–1 dioramas near a hub to 0.02–0.05 in deserts and high mountains.

### D-071 · 2026-11-27 · holds · A seventh specialist: the diorama maker

The diorama maker owns the grammar and the placement stage; the encounter designer fills its threat slots, the quest writer binds its hooks, the naming specialist names its people, the landmark placer chooses its sites. Extends D-057.

### D-072 · 2026-11-27 · holds · Dioramas from phase 2, with a default brief

The grammar, a first kit and an ambient placer with a default brief (uniform weights, no history) arrive in phase 2 (WP-2.7, WP-2.8), so the scenes are judged in renders early. Phase 4 replaces the default with real zone briefs, and the phase 3 record adds history traces as must-place instances.

### D-073 · 2026-11-27 · holds · Remains are graves and belongings, never bodies

Under the tone rule, a scene about someone who died shows a covered bedroll, belongings and a grave cairn; a ghost may stand by it as a quest giver.

### D-074 · 2026-11-27 · holds · Caves start as shallow grottos

A cave is a model set into a steep slope on a pad: a mouth and one chamber of up to about 20 m. Deep caves and dungeons wait for their own proposal.

_Refined 2026-11-30 by D-113: the grotto becomes the smallest natural cave, a contained shape behind a real opening (P-025, WP-2.37)._

### D-075 · 2026-11-27 · holds · About 15% of dioramas have no route

The hidden fraction starts at about 15%: dioramas that no path or trail reaches, found by leaving the path (design pillar 4). A tuning value.

## Decisions on P-017, terrain level of detail

Niklas's answers of 2026-11-27 to P-017 (`docs/proposals/P-017-terrain-level-of-detail.md`), with his feedback of the same day; the proposal records the same decisions and the audit behind them.

### D-076 · 2026-11-27 · holds · CDLOD on GPU-resident tiles

The terrain moves to continuous distance-dependent level of detail on the existing cube-sphere quadtree: one shared grid drawn instanced, heights fetched in the vertex shader from tile pages kept on the GPU, a per-vertex morph by distance, a restricted quadtree, no skirts. Detail finer than the level-7 bake is synthesized on the GPU. The audit showed that the earlier slowdowns came from building meshes and synthesizing detail in JavaScript on the main thread, and from per-tile draws, not from the amount of geometry. Tuning the current approach is the fallback. P-017.

### D-077 · 2026-11-27 · holds · The reference laptop is a Zephyrus G14 with an RTX 5070 Ti

The 60 fps target of the laptop tier is measured on an Asus ROG Zephyrus G14 with an NVIDIA RTX 5070 Ti Laptop GPU, at 1080p and 75% internal resolution. The benchmark records the browser's adapter and refuses a laptop-tier result from the integrated GPU; the tablet tier and the quality governor keep weaker machines playable. P-017.
**Amended 2026-11-30 by D-120:** the G14 runs report `amd rdna-3`, probably the integrated GPU; budgets are held on that weaker adapter, and the adapter check is fixed to name the GPU of every run.

### D-078 · 2026-11-27 · superseded · 3 m is the finest terrain spacing, for now

The finest vertex spacing near the player is 3 m: quadtree level 12 at the 500 km radius of D-042, two levels below today's limit. Finer shapes are models (boulders, tussocks) and micro-facets. Micro-relief comes in by terrain type, hillocks on all soft ground first. Tentative: revisited after the micro-relief renders. P-017.
**Superseded 2026-11-30 by D-117:** walking needs shape at 1–3 m underfoot, so two levels finer than 3 m are drawn near the camera (P-022).

### D-079 · 2026-11-27 · holds · A CPU twin keeps the one height function

The GPU detail kernel has a CPU twin that evaluates the same function for point queries (the walker's feet, placement, line of sight), with a test bounding their difference at a centimeter. No readback of tiles serves the height function. D-012 holds unchanged. P-017.

### D-080 · 2026-11-27 · superseded · Impostors for lines and singles of trees

Octahedral impostors, rendered at startup from the tree kit's specs, draw hedgerows, tree rows, riverside woods, landmark trees and forest-edge trees from 1.2 to about 4 km. Closed forest keeps the canopy shell at long range. P-017.

Superseded by D-278 and D-285 (2026-12-06): impostors draw every tree from 200 m to 2.6 km and the crests' trees to 5 km; hedgerows, rows and landmark trees to 4 km remain for WP-2.18.

### D-081 · 2026-11-27 · superseded · Trees replace the canopy shell near the camera

Near the camera, individual whole trees replace the canopy shell entirely, so a forest shows trunks and ground between them; the shell stays for long range, rising behind the last trees. The distance where one gives way to the other (about 1.5 km at the laptop tier) is set from the benchmark. It lands with GPU placement of trees, since one draw per quarter tile and kind cannot carry the count. P-017.

Superseded by D-277 and D-285 (2026-12-06): trees replace the shell within 2 km, not 1.5 km, on the CPU's placement; GPU placement stays with WP-2.16.

### D-082 · 2026-11-27 · holds · The terrain benchmark runs inside phase 1

The benchmark of P-017 (four camera paths on seed 1983, frame-time, memory and draw statistics, and coplanarity, crack and pop checks) is built now as WP-1.11, a measurement that changes no behavior, so that every later terrain package is judged against a baseline. P-017.

## Decisions on P-022, ground detail

### D-116 · 2026-11-30 · holds · Ground detail in three bands

The ground near the player is built in three bands split by wavelength, each a low-pass version of the next: **macro** (6 m and up: the tile synthesis, render detail and P-017's micro-relief, drawn by CDLOD to level 12); **meso** (1.5–6 m, 0.1–0.6 m high: a field by kind of ground in the GPU detail kernel, drawn as CDLOD levels 13 and 14 near the camera, not as a separate patch, so there is one surface and one morph); **micro** (under 1.5 m: the terrain's fragment shader, as ruts and packed ground on roads, micro-facets retuned and on, color per cell, pebbles, and ground marks in capped lists per tile, not mesh decals, which would fight the ground for depth). The meso field reads surface character (rule 13), never blocks the walker (slope at most 45°), fades out near water levels, sits under the edits and the channels, and leaves color to its level-12 face. Walking is measured by the largest flat pane within 20 m (under 4 m² on soft ground) and the passing rate of distinct objects (one per 3 m on soft ground, one per 10 m on rock and in deserts). Ground detail takes at most 3.5 ms of GPU time, 0.6 ms of main thread and 0.65 M triangles at the laptop tier. **Decision** (Niklas, 2026-11-30): as recommended. P-022.

### D-117 · 2026-11-30 · holds · 0.75 m is the finest terrain spacing near the camera

The finest vertex spacing is 0.75 m (level 14 at R = 500 km) within 40 m of the camera, beyond the chase camera's farthest 25 m, so the walker always stands on it; 1.5 m (level 13) on the tablet tier; the per-node error aims for 3 m beyond. The walker stands on the drawn triangle, through the CPU twin of D-079 evaluated on the finest lattice. Replaces D-078. P-022.

### D-118 · 2026-11-30 · holds · The grass carpet belongs to the near cover layer

The dense grass carpet near the camera moves from P-017's local variation (WP-2.17) to P-022's near cover layer (WP-2.33), which places it with the other near kinds by nested lattices and stable ranks. WP-2.17 keeps patches with character, color patches, clustered scatter, boulders and wear masks. P-022.

### D-119 · 2026-11-30 · holds · Ground cover collides

Each cover kind has a collision class: none (grass, flowers, ferns, mushrooms, stones under the step height), step (the controller steps onto it: stumps up to 0.35 m) or block (fallen logs, taller stumps, boulders over 0.35 m). The CPU evaluates the placement function for the cells within 10 m of the walker and keeps records only for step and block items, decided from the quantized material word and integer hashes alone, so the CPU and the GPU agree bit for bit. P-022.

### D-120 · 2026-11-30 · holds · Budgets on the weaker adapter

The G14 runs of P-017's appendix report the adapter as `amd rdna-3`, probably the integrated Radeon rather than the RTX 5070 Ti of D-077. The budgets of P-022, and the laptop tier's measurements so far, are held on that weaker adapter. WP-2.29 settles which GPU the runs use and fixes the adapter check so every result names it. Amends D-077. P-022.

### D-121 · 2026-11-30 · holds · Hedge banks under hedgerows

Along field boundaries the meso band raises banks 1.5–2.5 m wide and 0.4–0.9 m high, under P-016's hedgerows; the fields themselves stay level. It changes the look of farmland near the ground. P-022.

### D-122 · 2026-11-30 · holds · P-022's packages and their places in the run order

Six packages, WP-2.29 to WP-2.34: the baseline and ruts on roads right after WP-2.2; the cover kit beside WP-2.3; meso relief after WP-2.15; the near cover layer after WP-2.16 and before WP-2.17; micro detail after WP-2.17 and before WP-2.7. Amends D-091's sequence; `docs/build-order.md` holds it. P-022.

## From the work packages

Questions that came up while building a package, recorded open with what the code does meanwhile.

### D-083 · 2026-11-26 · holds · The game is headless; only the director is deterministic

**Question.** WP-1.3 said the game drives the renderer and the renderer never imports the game's rules, but not whether `src/game/` may import `src/render/`; and the first rules banned `Math.random` in all of `game`. **Decision** (Niklas, 2026-11-26). The game's rules are headless: `game` imports neither `render`, the app pages nor the graphics packages, and `render` never imports `game`; the app reads the game's state and drives the view. The game is still played in the rendered world view; headless concerns only where the code lives. **Rationale.** The rules then run in Node tests and in CI, which has no GPU; the director can run as a stage in the generation worker; and phase 10's simulated playthroughs can play thousands of fights and quests without a frame. **Randomness.** Only the world must be the same for the same seed. `Math.random` stays banned in `history` and in `src/game/director/`, which shapes the world; the rest of the game (combat rolls, loot drops) may use it, and a fight need not replay. Still to come: `game` may import any `history` module until the history record gives the layer a public face (phase 3).

### D-084 · 2026-11-27 · superseded · The alignment pool takes up to 16 workers

_Superseded 2026-11-27 by D-085: 16 or 22 workers gave 3% over 8._

The pool that aligns roads and railways when a world is built took at most 8 workers, which left 16 of the reference laptop's 24 threads idle through 102 s of its 139.5 s cold build (WP-1.5). Niklas agreed on 2026-11-27 to raise the cap, a busier machine during generation being acceptable. It is now one worker per hardware thread but the main thread's, up to 16 (`ALIGN_POOL_MAX`, `src/workers/alignmentPool.ts`); the record does not depend on the pool's size, since results are packed in task order. The figure 16 is a first step, not a measurement: `?alignWorkers=n` measures other sizes, and whether the shared GPU tile synthesis becomes the limit decides the next step.

_Measured 2026-11-27 (Niklas, reference laptop, seed 1983)._ 8 workers: alignment 101.7 s; 16: 98.8 s; 22: 98.3 s. More workers buy 3%: the limit is something the workers share, most likely the GPU's tile synthesis, which runs one call at a time on the main thread. The cap gains nothing and costs a worker's memory per extra worker. **Recommendation.** Return the cap to 8 and look at the synthesis instead (larger batches, overlapping calls, or fewer tiles per task) when the route classes are reworked (WP-2.2); the report now times the synthesis, the river lookups and the routing apart, so the next cold build shows where the 99 s go.

### D-085 · 2026-11-27 · holds · The alignment pool stays at 8 workers

Niklas's measurements on the reference laptop (seed 1983, cold): alignment 101.7 s with 8 workers, 98.8 s with 16, 98.3 s with 22. The workers share the GPU's tile synthesis, one call at a time on the main thread, and it sets the pace; more workers cost memory and buy 3%. The cap returns to 8 (`ALIGN_POOL_MAX`), `?alignWorkers=n` stays for measuring, and the synthesis is the place to look when the route classes are reworked (WP-2.2): larger batches, overlapping calls, fewer tiles per task. The report times the synthesis apart. Niklas, 2026-11-27.

### D-086 · 2026-11-27 · holds · The generation grids follow the radius; cells keep their size

With the radius halved (D-042), the coarse grid goes from 256² to 128² cells per face and the global grid from 1024² to 512² (options 256, 512, 1024), so a cell keeps today's size: about 6 km in the coarse grid, 1.5 km in the global one. Much of the generator is tuned in cells (blurs, erosion and glacial passes, coastal bands, river wander, crossings), and all of it keeps its physical size this way; generation does about a quarter of the work. What the tuning sets per unit sphere (noise frequencies on directions, angles) is rescaled by R / R₀ where it shapes landforms, R₀ = 1,000 km being the radius the tuning was made at; tile levels that stand for a physical size move down one level. The alternative, keeping the cell counts, would have halved every size counted in cells unless each was retuned in meters. Niklas, 2026-11-27; WP-1.6a.

### D-087 · 2026-11-27 · holds · Earth's air on the smaller planet: long twilight, lighter nights

**Question.** The atmosphere is Earth's air, 100 km deep with Earth's scale heights (`earthLikeAtmosphere`, `src/render/world/atmosphere/model.ts`), and only its ozone absorption follows the radius. On the 500 km planet of D-042 that shell is a fifth of the radius instead of a tenth, so the sunlit air past the terminator stays in view from much further around the planet: at a sun 12° down the zenith keeps about a seventh of its sunset light (under a thirteenth at 1,000 km), at 18° it is dark but not black, and 40° below the horizon rain still catches about three times the light it did. Twilight lasts longer in sun angle and by the clock, and nights are lighter. **What the code does today.** Keeps Earth's air; the tests' bands moved to the new planet (WP-1.6a). **Options.** (a) Keep it: a small world has long, glowing twilights, and the night's darkness is graded in post if needed. (b) Scale the whole shell by R / R₀ (heights halved, coefficients doubled): the sky looks as on the 1,000 km planet, but haze over a given distance doubles and the long views suffer. (c) Thin only the top of the shell (say 100 → 60 km), which shortens deep twilight and barely touches the daytime sky. **Recommendation.** Judge from the dusk and night renders of WP-1.6a; (a) if they read as charming, (c) if nights are too light.

**Decision** (Niklas, 2026-11-28). (a): keep Earth's air. Lighter nights and long twilights and dawns suit an RPG. The tests' bands stay where WP-1.6a moved them.

### D-088 · 2026-11-28 · holds · The tectonic belts follow the planet; the landforms within them keep their size

The first renders of WP-1.6a showed a planet of walls: on the 500 km planet, 14 plates and mountain belts 100 to 300 km wide covered 47 to 82% of the land with uplift above 1,500 reference meters (seeds 1983, 7, 3), against 16 to 33% on the 1,000 km planet, and the median land stood near 1 km. The whole planet has about 940,000 km² of land, and belts of today's width do not fit it. **Decision** (Niklas, 2026-11-28). The coarse tectonic layer follows the planet: the uplift profiles' widths (`UPLIFT_PROFILES`), the provinces' widths and bands, suture lengths, hotspot radii and chain spacing (`provinceTuningFor`), and the noise of the elevation stage's range texture and of the province edges scale with R / R₀ like the plates. Heights do not: belts rise as high as before, peaks reach about 10 km. The global grid and the tiles keep their size (D-086): the detail stage, erosion, the tile kernel, rock patches and ecotones. The share of land in mountain belts returns to 15, 33 and 31%. This refines D-086, which counted the range texture and province edges among the landforms. Rejected: fewer plates (20 to 42% with 6) and keeping the mountainous world.

### D-089 · 2026-11-28 · holds · Sky, light and time: the time controls now, the sky early in phase 2

Niklas's answer to P-018 (2026-11-28), the proposal's recommendation: the debug panel's time sliders are fixed and keys for time added as WP-1.12, after WP-1.6b; a larger sun and a sky study tool for golden hours, afterglow and flaming clouds form one visual package early in phase 2; clouds that move with the weather model's wind follow it in phase 2; staged skies wait for the set dresser in phase 4. P-018.

### D-090 · 2026-11-28 · holds · Controls in the style of the reference games

Niklas's answers to P-019 (2026-11-28). W and S move, A and D sidestep, Q, E and the arrow keys turn; a setting restores the reference game's A and D turning. Shift toggles run and walk, and run is the default. Speeds are tuning values derived from target crossing times for a zone and a continent per travel mode and the world's actual size, with a debug multiplier; the starting figures are walk 2.5 m/s, run 9 m/s, ground mount 18–25 m/s, flying mount 40–60 m/s, swim 4 m/s. Flying, by mount and by free camera, is available everywhere during development; when the player unlocks it is a game-design question for later (with P-008). The game uses the Keyboard Lock API in fullscreen where the browser offers it. Input is bound by physical key (`KeyboardEvent.code`) through named actions and contexts, with a keybinding dialog. Open: whether a gamepad player faces the current target automatically in combat (with P-004). The work packages are numbered at phase 1's exit.

### D-091 · 2026-11-28 · holds · Phase 2's packages and their run order

At phase 1's exit the rest of phase 2 took ids after P-016's WP-2.1 to WP-2.8, so cited ids stay valid: the sky of P-018 (WP-2.9, WP-2.10), P-017's terrain packages 2 to 10 (WP-2.11 to WP-2.19), P-019's controls (WP-2.20 to WP-2.27) and lamps and smoke, the rest of D-043's recasting (WP-2.28). An id names a package; the run order in `docs/build-order.md` sets the sequence: it keeps each proposal's own order, puts P-017's local variation before WP-2.8 and the recasting after it, the sky early, and alternates world, renderer and character work. It opens with railways out, the terrain scheduler (with the benchmark's layer switch), and the input layer, ground controller and free camera. **Decision** (Niklas, 2026-11-28): the run order as proposed.

### D-092 · 2026-11-28 · holds · Phase 1 closed

Niklas signed off WP-1.10 and phase 1, Foundation, on 2026-11-28. At its close `npm run check` passes (134 test files, 882 tests), CI is green on `main`, the documents were checked against the code (WP-1.10), D-048 and D-050 are decided and D-049 is deferred to phase 5. Phase 2, Walkable World, is current, starting with WP-2.1.

### D-093 · 2026-11-29 · holds · What WP-2.11b works on first

**Question.** P-017's package 2, as WP-2.11b, lists a single main-thread build budget, single-sided terrain, a per-node error from the data and a depth pre-pass trial, and was to be judged by the G14's frames over 33 ms falling by half. The layer runs of WP-2.11a (P-017, appendix) show the frame waiting on the GPU, not the main thread (2.6 to 4.3 ms of CPU per frame), and the terrain's own surface taking 19 of the walk's 30 ms of GPU time and 34 of the gorge's 46, per pixel. **Today** the terrain shader runs on every near-ground pixel, trees already save some of it by hiding ground, and nothing tests depth before it. **Recommendation.** Lead WP-2.11b with the depth pre-pass and with taking the terrain shader apart by the same method (switches for roads, rivers, lights, water and facets, run on the G14), then make the cheapest changes those runs point to; keep single-sided terrain and the per-node error, which are small; move the shared main-thread budget after them, where it serves the streaming hitches (the summit's 268 ms frame) rather than the frame rate. Judge it by GPU time on the walk and the gorge, with the frames over 33 ms as before.

**Decision** (Niklas, 2026-11-29): as recommended.

### D-094 · 2026-11-29 · holds · Where the single build budget and the per-node error go

**Question.** P-017's package 2 (WP-2.11) also named a single main-thread budget shared by terrain, trees, cover and props, and a per-node error from the data in place of the fixed 5%. WP-2.11b reached its targets without them (P-017, appendix): the main thread needs 2.7 to 4.1 ms per frame and the GPU 7.5 to 9.5 ms, and the frames over 33 ms fell from 1,603 to 4 on the walk and from 923 to 19 on the gorge. **Today** each layer keeps its own build budget, and tiles split at a fixed error. **Recommendation.** Move the shared budget into WP-2.12 (GPU tile pages), which rewrites how tiles are built and is where streaming hitches like the summit's 268 ms frame come from; move the per-node error into WP-2.13 (CDLOD), whose selection and morph it belongs to. Close WP-2.11 with what it has.

**Decision** (Niklas, 2026-11-29): as recommended.

### D-095 · 2026-11-29 · holds · "Strafe" is allowed

Niklas (2026-11-29): the word may stand in code and documents; it left the scrub test's list (`tests/scrub.test.ts`). The input layer keeps "sidestep", D-090's and P-019's word for A and D.

### D-096 · 2026-11-29 · open · The free camera's flag, keys and wheel

**Question.** P-019 says the free camera "ships in debug builds or behind a flag", names F9, T, Space, X and the number keys, and leaves the clipboard key and the collision toggle unnamed. **Today** (WP-2.22) F9 works in every build, the deployed site included, since the shell has no player-facing game yet and the free camera is how the world is explored; P copies the view, G toggles collision, Shift with a number stores a bookmark; V still switches too (D-090's older key, until the keybinding dialog). The wheel now sets the speed, so the mouse no longer zooms the field of view (a touch pinch still does; a bookmark and a copied view keep the field of view). **Recommendation.** Keep the free camera in every build until the first player-facing build (phase 4), then put it behind `?dev`; keep P and G, which collide with nothing in the ground context; drop V with WP-2.25; give the field of view a modifier on the wheel (Alt) only if screenshots need it.

### D-097 · 2026-11-29 · holds · The free camera looks on the right button; camera keys

Niklas (2026-11-29), after trying WP-2.22: the free camera takes the pointer only while the right mouse button is held and releases it with the button, so Escape is never needed; this replaces P-019's mouselook without a held button. Backspace resets the chase camera's view. The snapback after an orbit can be switched off (F8, and the debug panel's _Camera follows_), and the choice is kept in the browser. Both side buttons toggle autorun (Mouse 4 and Mouse 5), since the back button of a mouse such as the MX Anywhere 3S may send either; autorun is the one action with three bindings. The keys are defaults until the keybinding dialog (WP-2.25).

### D-098 · 2026-11-30 · holds · What the golden hour and afterglow are tuned toward

**Question.** WP-2.9b tunes the low sun against the sky study's sheets (WP-2.9a: seed 1983 at 3° and 44°, seed 4 at 32° S); which situations should it aim for? **Today** the sun sets cleanly to the horizon, and away from it clouds turn peach and the Earth's shadow rises from −2°. Toward the sun, clouds from −2° to −6° stay white-yellow and wash out, with a pink underside only in the broken sky at 44°; the Earth's-shadow band is a hard, saturated navy stripe; the ground at +3° to 0° is dull mauve rather than golden. **Recommendation.** Three targets for the style guide: clouds toward the sun lit orange to red from their undersides between 0° and −4°, fading to gray by −6° (the levers: the clouds' color at low sun and the aerosol's forward scattering); a soft blue-gray Earth's shadow under a pink belt, with no hard edge; and warm, long light on the ground from +6° to 0° (the grade's warmth at low sun). Judge each on the same three sheets.

**Decision** (Niklas, 2026-11-30): as recommended.

### D-099 · 2026-11-30 · superseded · The terrain's depth pre-pass is off by default

Niklas (2026-11-30): holes still showed in distant tiles in the browser, most visible at sunset and moving with the camera, and `?prepass=0` cured them; the pre-pass is off by default, `?prepass=1` turns it on, and the benchmark tries it with `TRY=prepass`. **Question.** How to bring the pre-pass back without the holes, or whether to drop it. **Today** the terrain is shaded per pixel with nothing in front of it tested first, which gives back part of WP-2.11b's gain (the pre-pass took 26 to 28% off the G14's GPU time; the per-level segment lists and single-sided terrain stay). The holes did not show in the headless renders, so the cause is not pinned down: a candidate is a difference between the depth copy and the shaded pass in the browser's compiler at the coarse levels, where tiles span hundreds of kilometers. **Recommendation.** Leave it off; re-measure the walk and the gorge on the G14 without it, and if the frame budget needs it back, take it up in WP-2.13 (CDLOD), whose morphing changes how both passes place vertices, with a browser check of distant tiles at sunset as its gate.

_WP-2.13 (2026-12-01)._ On the CDLOD terrain the pre-pass is the shared grid drawn a third time with the depth material: the same instances, the same vertex code and the same numbers in, so its depth and the shaded pass's can differ only by the push, and the coarse levels no longer place tiles by a float32 matrix of hundreds of kilometers (each vertex is made relative to its face's anchor near the eye). Headless, with the pre-pass on (`TRY=prepass`), `dusk`, `range` and `mixed` differ from the renders without it in 1, 26 and 3 pixels (5 of them by more than 5 of 255, single pixels on silhouettes) and show no hole; the old path's holes did not show headless either, so this does not settle them, and lavapipe cannot say what the pre-pass saves. One thing changes the question: with one draw for every tile, the tunnel mouths' discard, which turns off the early depth test for its whole material, now covers every terrain pixel, where before it covered only the meshes whose lists held a mouth. **Recommendation, revised.** Keep the pre-pass off. On the G14, run the walk and the summit on the new path with `?prepass=1`, with `?holes=0`, and with both; if `?prepass=1&holes=0` recovers most of WP-2.11b's 26 to 28%, draw the instances with tunnel mouths apart, with their own material, and the rest without the discard (a second terrain draw, a few lines in `writeInstances`), then turn the pre-pass on after the browser check of distant tiles at sunset.

**Decision** (Niklas, 2026-12-02). The pre-pass stays off. The G14's browser runs the same day (AMD integrated adapter, full screen at 2880 × 1800 and 1.5, P-017's appendix) measured what the discard of the tunnel mouths costs the one terrain draw: on the summit the GPU's median frame is 46.3 ms with the CDLOD terrain, 21.0 ms with a mesh per tile and 22.6 ms with `?prepass=1&holes=0`; on the walk the three are within 2 ms (22.3, 23.3, 24.3). **Recommendation** for WP-2.14, which rewrites the same shader: draw the tiles that carry a tunnel mouth in a draw of their own with the discard, and the rest without it, then measure the summit again with and without the pre-pass.

_WP-2.14a (2026-12-02)._ As recommended: the leaves whose tile holds a tunnel mouth are drawn apart, with the discard, and the rest without it; the pre-pass is split the same way and stays off. None of the benchmark's four paths draws a leaf with a mouth, so on them the whole terrain keeps the early depth test; lavapipe cannot show what that saves a GPU (P-017, appendix). Owed: the summit on the G14 with and without `?prepass=1`, on both adapters, and the browser check of distant tiles at sunset before the pre-pass is turned on.

**Superseded 2026-12-03 by D-236:** the holes came from a depth bias too small for ground seen edge-on; with a bias by the triangle's slope they are gone and the pre-pass is on by default again.

### D-100 · 2026-11-30 · holds · Roads in the soil's colors; carved tunnels stay, bridges are few

Niklas, reviewing WP-2.2a (2026-11-30). **Surfaces.** No asphalt anywhere: roads take the color of the ground they cross (red or yellow clay, dust, dirt), and cobbles where it suits; the world view colors dirt and gravel by a soil color from the climate and cobbles the stretches near towns and cities. **Towns.** The interim street grid of towns without a plan goes (WP-2.2a); WP-2.4 plans those towns. **Structures.** Bridges exist but are limited; tunnels exist, as carved passages through mountains in the manner of the reference game's dwarven roads. This replaces D-043's removal of tunnels: WP-2.2c recasts them (carved portals, no engineered tubes) and keeps viaducts and suspension bridges out. **Winding.** Roads wind more and follow the terrain (WP-2.2b). **Visibility.** Main roads show on the map from orbit (the Continent band, WP-2.2a). **Flight paths** as level routes without ground: P-020.

### D-101 · 2026-11-30 · holds · Winding roads: review of WP-2.2b

Niklas, reviewing WP-2.2b in the browser (2026-11-30): the mountain road climbing along the ridges is right. Fixed the same day: loops and sharp V-kinks on local roads came from the larger wander folding the line where the router had already curved it; the wander now fades where the routed line's radius is under three times the shift (on the spot he reported, turns over 60° at a point on local roads halved). Avenues of trees no longer line whole roads: the share of road with rows is chosen per 500 m run. Noted for later: there are few roads (WP-2.3 adds villages, hamlets and the local roads between them; WP-2.6 footpaths and trails); and a mountaintop fortress seen from below and reached by a long stair of thousands of steps should be possible (footpaths with stone steps on steep ground, WP-2.6, P-016; landmarks, P-015).

### D-102 · 2026-11-30 · holds · Where roads meet ground they cannot take: deep fills and steep forced stretches

**Question.** WP-2.2c took the viaducts out and made tunnels rare (D-100). Two places now show what the structures used to hide. **Deep fills:** main roads cross valleys on embankments up to 58 m deep on seeds 1983 and 4 and 106 m on seed 7 (55 km of seed 7's main roads are filled over 15 m); in the world view such a fill stands as a long slab across the valley, fields on top and walls down its sides. **Steep forced stretches:** where no road class can keep its grade (forced pieces, mostly local roads), the road now climbs with the ground instead of tunneling, about 54 km per world steeper than 31% on seeds 1983 and 4. **Today** both are as described; before WP-2.2c both were viaducts and tunnels (120–340 km of each per world). **Recommendation.** Fills deeper than about 25 m become stone bridges of several arches, of the old aqueduct kind, which are pre-industrial and fit "possible but limited" because they are few and long (WP-2.2d draws them); forced stretches steeper than about 25% become stone stairs and ramps cut into the slope, the pass stairs of a fantasy road, which WP-2.2d draws with the kit and which serve the summit stairs Niklas asked for (D-101). Both keep the routes as they are and change only what stands on them.

**Decision** (Niklas, 2026-11-30): lean into the fantasy. Grand stone bridges stay: a fill deeper than about 25 m becomes a bridge of stone arches over the valley. Rope suspension bridges carry local roads over deep gorges; only modern bridges are out (no steel trusses, cables or concrete). Causeways, stone-faced embankments, take the middle fills. Tunnels are not out: where a road would climb too steeply it goes into a carved, torch-lit tunnel in the manner of the reference game's dwarven roads, and tunnels may wind with their route and have rough-hewn walls. The world side is WP-2.2c (revised the same day); the kit that draws arches, rope bridges, causeway walls, portals and tunnel interiors is WP-2.2d.

### D-103 · 2026-11-30 · holds · A floor inside a tunnel for the one height function

**Question.** WP-2.2e draws carved tunnels: a bore along the road's design line, torches, portals, and the terrain opened at each mouth. The one height function (Rule 12) knows only the terrain's surface, so a character walks over the hill, not through the tunnel, and the cameras clear the hill above it. How should the world give a character the tunnel's floor? **Today** nothing does: a tunnel is to be seen, not walked. **Recommendation.** A second, layered query beside the height function: given a position and the height the character stands at, the floor of any tunnel bore that contains it (the aligned tunnel runs, as segments with their design elevation), else the surface. The height function itself stays the surface, so trees, buildings and tiles are untouched; the character controller (`src/game/character/`) and the chase camera ask the layered query. Take it up with the character work that needs it (P-019's later packages, or WP-2.24's movement tuning), and the same query then serves caves and the dwarven halls of later phases.

**Decision** (Niklas, 2026-11-30, accepting P-025): the recommendation holds, as one ground function with layers in `src/world/edits/` (D-111), built in WP-2.35.

### D-104 · 2026-11-30 · holds · Tunnels may be steep; a way to jump to places; delves proposed

Niklas, reviewing WP-2.2e (2026-11-30). **Steep tunnels.** Tunnels may climb steeply, like the reference game's dwarven roads: inside a tunnel the profile may climb at the tunnel grade (25%) whatever the road class's own limit. **Finding places.** He could hardly find a tunnel, and one he found had a malformed entrance: the app gains a way to jump the free camera to the nearest or next tunnel portal or bridge of each kind (the debug panel's Places, `?goto=`), and the render preview a view that frames a world's tunnel portals, to fix the entrances in real terrain. **Delves.** A long tunnel should be able to become a giant dungeon: P-021.

Niklas, the same day: delves are for later (P-021, prioritized); the places become a sightseeing list that grows as landmarks are added, which the player can also start the walk from instead of clicking the map; the history will use these features.

## Decisions on P-025, openings in the terrain

Niklas's acceptance of 2026-11-30 of P-025 (`docs/proposals/P-025-terrain-openings-tunnels-caves-dungeons.md`), after the plan was checked against WP-2.2e on its branch. The ids start at D-110 because parallel branches have taken D-103 to D-109.

### D-110 · 2026-11-30 · holds · Openings by a fragment-discard mask

The terrain opens wherever a tunnel, a cave or a stair goes underground by discarding its fragments inside the opening's volume, in both terrain passes, at every level of detail, CDLOD included; entrance models with a collar and a throat hide the seams. WP-2.2e's tunnel mouths are the first instance and stand as built. A hole opens only when its interior is resident and where the drawn surface lies within the entrance's collar. A notch edit, holes in the mesh and a stencil cut were weighed and set aside (P-025, _Options_).

### D-111 · 2026-11-30 · holds · One ground function with layers

The ground a character stands on is a set of height fields: the terrain outside open openings, tunnel floors, and the levels of caves and dungeons, with floor, ceiling and wall queries in `src/world/edits/` beside the one height function, so the headless game reads it under Rule 6. This takes D-103's recommendation and decides it. Rule 12 is restated when WP-2.35 builds it.

### D-112 · 2026-11-30 · holds · Interiors in place

Tunnels, caves and dungeons lie at their true places under the terrain and are entered without a load, under a cover rule that keeps every ceiling a few meters below the surface. A separate space behind a transition (as D-058 for crossings) serves only what is not physical, such as an aspect's realm, or what cannot meet the cover rule.

### D-113 · 2026-11-30 · holds · Natural caves are contained shapes

Niklas: natural caves are a contained 3D shape per cave: one bounded field of capsules and ellipsoids with seeded noise, meshed into facets by surface nets, its floor plan for collision taken from the same field; never part of the terrain, which stays a height field. Built spaces (crypts, mines, halls, delves) come from a kit on a grid. Refines D-074.

### D-114 · 2026-11-30 · holds · Light enters only through the entrances

Interior materials take no sky light and no terrain shadow; daylight comes in through the entrances as baked portal light and bounce, scaled by the outdoor light at the mouth, and as sun through a mouth; torches are baked. Exposure adapts to the camera's enclosure; rain, fog and wind stay outside; from inside, the outdoors is drawn only through a visible entrance, and the frame clears to dark rock elsewhere.

### D-115 · 2026-11-30 · holds · P-025's packages and later steps

WP-2.35 (openings for every kind, the layered ground) and WP-2.36 (indoor light) run after WP-2.14 and before WP-2.24; WP-2.37 (natural caves) before WP-2.7. Underground traces enter the history record in phase 3; underground sites, delves among them, and their layouts in phase 4; encounters in phase 5; quests in phase 6; the aspects' depths in phase 9.

## Decisions on P-026, landmarks and megastructures

Niklas's answers of 2026-11-30 to P-026 (`docs/proposals/P-026-landmarks-and-megastructures.md`), which holds the design in full: he agreed with the proposal and its recommendations, added kinds and two principles, and left the timing to the recommendation.

### D-123 · 2026-11-30 · holds · Works come from three stages: the world finds sites, the historian builds, the director frames

The world layer finds sites without steering: thresholds, where a path (road, river, sea lane) crosses an edge (ridge, escarpment, coast, large river, later a realm border), measured for constriction, relief, flow, criticality and contrast, and summits re-measured on the eroded grid; both, and the main roads' valley bridges, tunnels and causeways, become world-graph facts (rule 9). The history simulation builds works at sites by motive and means and records each one (builder, dates, purpose, events, holder, state). The director frames works and may commission more only through the historian, who writes a biography consistent with the record: no work without a record. P-026, option A3.

### D-124 · 2026-11-30 · holds · Works adopt what the land offers; no new hydrology

A work carves an existing wall, crowns an existing summit, closes an existing lake, or claims a road's existing bridge or tunnel; it edits the terrain only with pads and terraces, never raises ground in a protected channel, and never regenerates the physical world (D-010, D-012, D-045). Dams stand at the outlets of natural lakes or stand breached; harbor works stand in shallow sea as models, since sea is never edited.

### D-125 · 2026-11-30 · holds · Fantasy scale, counts per world, and the director sets dimensions

Major works stand 140–400 m (colossi at least a quarter of the relief around them) and read at 20–40 km; minor works read at 2–8 km. Per world, as tuning values: 40–100 major works (at most one per zone, 40 km apart, at most two of a guardian kind), 300–800 minor works, 3–8 pilgrimages, 1–3 world trees, 2–6 domains. The history fixes a work's kind and era; the director fixes its dimensions within the kind's range, so its reveal reads from the hub.

### D-126 · 2026-11-30 · holds · A monument layer to 40 km

Works draw through their own layer with three levels (the full kit within 1.5 km, a simplified mesh to 8 km, a silhouette mesh to 40 km; world trees to 60 km), switched at 1 px of error by a dithered cross-fade, with skirts that meet the distant terrain as drawn and ink outlines that fade with the haze. A new model class, `monument`: 2,000–20,000, 300–2,000 and 50–300 triangles by level. A work is legible when it spans 8 effective pixels at 1080 lines from its reveal point; `VIEWS=reveal` checks it. P-026, option C2.

### D-127 · 2026-11-30 · holds · Broken works keep their mystery

Niklas: broken structures add to mystery, a gap in a bridge or a fallen colossus. Every gap has a cause in the history record; the player learns it from the dioramas around the work, from quests, or not at all, and the director leaves about a third of broken works without a quest about their cause. A gap never breaks a route the graph plans over: a broken bridge stands beside the crossing the road uses, or a later rope or timber span closes its gap.

### D-128 · 2026-11-30 · holds · Works are the scale above dioramas

Niklas: works should work together with dioramas, at a grander scale. One grammar at five scales: vignette, diorama, site (P-016, D-070), work and domain. A work kind is a diorama kind with three more fields (the thresholds it marks, its decay forms, its visibility class). Scales nest: a domain holds works, a work holds sites and dioramas at its feet, a pilgrimage's stair holds its stations. The landmark placer chooses and frames works (P-015); the diorama maker (D-071) furnishes them from each work's record. The catalog gains Niklas's kinds: hill figures, stone circles, pyramids, great castles, great walls, terraced gardens, world trees, villas, and a dragon's domain as the model of the domain scale.

### D-129 · 2026-11-30 · holds · Works arrive in phases 3 and 4, without a default history

Niklas left the timing to the recommendation. Since every work ties to the historian and the director, a phase-2 default history would be thrown away. Phase 3 takes four packages (thresholds and structures in the graph, the monument layer, the monument kit, works in the history record); phase 4 the framing, the pilgrimages and the domains; phase 8 the portal rings; phase 9 the works around the shards. Phase 2 takes one package for what the world shows today (WP-2.38, D-130). Replaces P-026's first recommendation (a default history in phase 2, option D2) before it was decided.

### D-130 · 2026-11-30 · holds · Natural landmarks: fewer, varied, in place

**Question.** Niklas finds the natural wonders a little silly: too frequent, the pillars all alike, out of place. **Today** landform props are scattered by rock type over whole provinces (`src/world/props.ts`: 3% of 190 m cells on any limestone, 5% on dry layered sandstone, 30% on wet warm limestone), each kind is one model varied only by scale and turn, and a tower stands on level ground at a height unrelated to the relief; the 5–15 wonders are chosen by importance alone, with no check that anyone sees them. **Recommendation** (P-026, section 10): props only in 3–10 named fields per world, where the eroded ground is already broken, with heights that follow the local relief, talus and vegetation at the foot, and a generator of four to six base forms per kind; three to eight wonders, each legible from a road or a hub and open to adoption by the history; a review sheet on which Niklas keeps, reworks or drops each wonder kind. Package WP-2.38, after WP-2.17.

**Decision** (Niklas, 2026-11-30): yes, as recommended; WP-2.38 joins phase 2's run order (D-091) after WP-2.17.

### D-131 · 2026-11-30 · holds · The shared build budget's size

**Question.** WP-2.12a puts the terrain, trees, cover, props, buildings and settlement chunks under one main-thread budget per frame. How large should it be? P-017's frame budget gives the main thread 2 ms for selection, streaming and the scheduling of every layer together; the layers' own budgets added up to 31 ms (terrain 8, trees 4 and 2, cover 3, props 4, buildings 4, settlements 6), each with at least one item per frame. **Today** the budget is 8 ms (the terrain's old budget, so the terrain alone streams as fast as before) and one item per frame may overrun it, in turn; the debug panel's _Build budget_ sets it and its _Builds_ line shows the last frame's spending per layer. It is not measured on the G14. **Recommendation.** Keep 8 ms until a G14 run with the Builds line on the summit and the walk shows what a frame spends; then lower it toward 4 ms if streaming keeps up (no frames waiting for data), and leave P-017's 2 ms for WP-2.16, when placement moves to the GPU.

**Decision** (Niklas, 2026-12-01). The budget stays at 8 ms.

### D-132 · 2026-11-30 · holds · Which global cell a vertex on a cell's edge takes its zone from

**Question.** The zones' palette shift reads the global cell under each vertex. Mesh vertices often lie exactly on a cell's edge (every vertex at levels up to 3, every eighth row at level 6), and the CPU decides the side by float64 rounding in its projection, which the GPU cannot reproduce in float32. **Today** (WP-2.12c) the CPU computes the cell for every vertex of a mesh built from pages (`zoneCellOf`, with the mesh's geometry) and hands it to the mesh kernel, so both paths color alike; a cell lookup costs about 4,225 projections per mesh. **Recommendation.** Keep it until WP-2.13, then take the cell from the vertex's face coordinates in integers on both paths (the cell at or above an edge, exactly), which frees the CPU of it and makes the choice deterministic; the image changes only at vertices on zone edges, by up to 3% in color, which renders before and after would show.

**Decision** (Niklas, 2026-12-01). As recommended: the cell from integer face coordinates on both paths, built in WP-2.13.

## From the process

### D-133 · 2026-12-01 · holds · Ids are reserved on `main` before use

**Question.** Proposals, decisions and work packages are numbered from shared sequences, and every session picked the next free number from what it could see. On 2026-11-30 three sessions working in parallel took P-021, D-103 to D-122 and WP-2.29 to WP-2.34 more than once; the landmarks proposal was renumbered three times (P-021, P-022, P-026) while it merged, and this rule's own first number, D-131, went to WP-2.12's renumbered decisions before the rule reached `main`. **Decision** (Niklas, 2026-12-01): a session reserves its ids before it uses them, with one line in `TODO.md`'s _Reserved ids_ committed alone to `main`; a push rejected because `main` moved serves as the lock, and the reservation is the one commit to `main` without sign-off. The merge that brings the ids to `main` deletes the line; unused ids are skipped, never reused. The rule is in `CLAUDE.md`, Development Process. Each reservation pushed to `main` runs the deploy workflow once.

## From the work packages, continued

### D-134 · 2026-12-01 · holds · Full screen is the reference; 60 fps is a goal, not a requirement

**Question.** Niklas's browser runs of 2026-12-01 looked four to five times slower on the GPU than those of 2026-11-29 (the walk 42 ms against 7.5 to 10.4 ms). Were they a regression? **Finding.** No. The November runs came from `npm run bench`, which sets a 1280 × 704 window at a pixel ratio of 1 (0.90 M pixels); the December runs were by hand in Chrome at full screen, 2880 × 1546 device pixels at a pixel ratio of 1.875 (4.45 M pixels, 4.9 times as many). The terrain's cost is per pixel, so 4.9 times the November figures predicts 37 to 51 ms on the walk; the runs measured 40.5 to 41.8. The summit agrees (4.0 ms, then 15.9). What remains: the depth pre-pass now saves about 3% where it saved 28%, probably because the tunnel mouths' discard (WP-2.2e) switches off the early depth test for every terrain pixel; `?holes=0` would show it. All runs reported `amd rdna-3`, the G14's integrated GPU (WP-2.29, D-120).

**Decision** (Niklas, 2026-12-01). Niklas plays and runs full screen; that is the reference for runs by hand, and runs compare only at the same canvas size, which every result records. 60 fps is aspirational: no package gives up visual quality to reach it. The floors of `docs/visual-style.md` (30 fps over forest) stand. The November series at 1280 × 704 keeps its meaning as a separate series.

**Then asked.** Whether `npm run bench` should also run full screen, so automated and manual runs give one series. Recommendation: yes, at the screen's own size and pixel ratio, with 1280 × 704 kept as `SIZE=small` for comparison with the November series. The pre-pass's lost saving goes to WP-2.13, which rebuilds the terrain's drawing.

**Decision** (Niklas, 2026-12-01). Yes: `npm run bench` runs full screen on a GPU (`tools/browser.bench.mjs`, `tools/browser/launch.mjs`), and `SIZE=small` keeps 1280 × 704 for the November series. The app names its GPU in the console at start.

### D-135 · 2026-12-01 · holds · How the ground metrics read P-022's words

**Question.** P-022 defines its two progress metrics in words (D-116): the largest connected area of terrain faces within 20 m whose normals agree within 2°, with roads, pads and fields exempt; and the distinct objects, anything but grass and flowers at least 0.2 m tall, passing within 5 m per meter walked. WP-2.29 had to choose a reading, and WP-2.32 and WP-2.33 are judged by it. **Today** (`src/app/bench/groundMetrics.ts`, WP-2.29): a pane grows from a seed triangle across shared edges to every triangle whose normal lies within 2° of the seed's (not of its neighbor's, so a gentle curve does not chain into one pane); its area is the part inside the 20 m disk, on the tangent plane; the metric is the largest pane over all seeds. The triangles are those of the finest level drawn under the feet, with heights from the drawn surface. Roads (the infrastructure's paved clearings, `InfraScene.isClear(d, true)`) are exempt; pads, settlements and fields are not yet (a planned town's whole extent counts as a clearing for the unpaved test, which would exempt the walk's first 600 m). Passing objects are ground cover but tufts, tussocks and flowers, at least 0.2 m tall at their scale, and trees with a trunk (crown-only trees over a stand do not count); buildings and the large landform props do not; each counts once by its placement; the rate is split by the ground under the feet (open, forest, road). The eye is 1.7 m up on a new path, `ground`, the walk's route; the walk keeps its 2 m so P-017's baseline keeps its meaning. Micro-facets "on" means strength 1 (`TRY=micro`). **Recommendation.** Keep these readings through WP-2.34, and exempt fields in WP-2.30, which adds the cover mask for medians and verges and can read the field cells (`fieldAt`) the cover layer already samples; settlements once the plans' built areas are queryable outside the forest layer.

**Decision** (Niklas, 2026-12-01). As recommended: these readings hold through WP-2.34; WP-2.30 exempts fields. Built in WP-2.30 (2026-12-01): the cover's placement records each cell as inside a field (farmland at least half, away from the boundary's verge), on a field's verge or neither (`GroundCoverLayer.fieldAt`), and the headless runner exempts cells inside a field; verges, which WP-2.32 banks under hedgerows (D-121), are not exempt, and where the cover's chunks are not placed (or the cover is off) nothing is.

### D-136 · 2026-12-01 · holds · Roads keep a grass verge beyond the worn verge

**Question.** P-022 names ruts, a median, a crown and worn verges for a used road, but not a strip of grass beyond them. WP-2.30's profile draws about a meter of grass past each worn verge, in place of crops or the forest floor (pasture green on farmland). **Today** (`src/render/world/infra/roadProfile.ts`, `grassVerge`) every surface has it. **Recommendation.** Keep it: a dirt lane between tilled fields of its own soil reads only because of that strip (WP-2.29's `stand-road` view showed the road all but invisible without it). Setting `grassVerge` to 0 removes it.

**Decision** (Niklas, 2026-12-01). As recommended: the grass verge stays.

### D-137 · 2026-12-01 · holds · The 10 m log is a fallen tree with its root plate

**Question.** P-022 asks for fallen logs of 3, 6 and 10 m (WP-2.31) without saying what lies at their ends, and for far models of about 10 triangles. **Today** (`src/data/models/cover-log-*.json`, from `tools/models/nearCover.py`) the 3 m and 6 m logs are sawn or broken trunks with pale wood at both ends; the 10 m one is a whole fallen tree whose butt carries a standing root plate of earth about 2 m across (40 triangles), the mound of P-022's pit-and-mound forest floor in a form the player can read. Its far model keeps the plate and takes 20 triangles, where the other far logs take 12. **Recommendation.** Keep the root plate: it makes the longest log a landmark of the forest floor and tells how it fell, and the far model's extra triangles cost little at a density of 0.003 per m² and only to 200 m. The alternative is a plain 10 m trunk at 30 triangles and a far model of 12.

**Decision** (Niklas, 2026-12-01). As recommended: the 10 m log stays a fallen tree with its root plate. Niklas found the logs fine as built.

### D-138 · 2026-12-01 · holds · Which near cover takes the ground's color

**Question.** P-022 asks that the new kinds be "colored from the ground under it". The cover layer tints only plant parts (groups `dark`, `mid` and `light`) toward the ground's color; rocks keep theirs, never sway and take snow on their tops (`ROCK_KINDS` in `src/world/groundCover.ts`). **Today** (WP-2.31) the ferns are plant throughout and take the ground's color; stumps and logs (bark in a patch scheme, cut and weathered wood, earth), mushrooms (muted caps on pale stems) and stones (the rock scheme) keep their own colors. The near cover layer (WP-2.33) will need to know which kinds sway and hold snow. **Recommendation.** As built: wood, mushrooms and stones keep their own colors; in WP-2.33 stumps, logs and stones count with the rocks (no sway, snow on their tops), mushrooms neither sway nor hold snow (they are gone at 30 m and hidden under it), and ferns sway and hide under snow as the tufts do.

**Decision** (Niklas, 2026-12-01). As recommended: only the ferns take the ground's color; stumps, logs and stones count with the rocks in WP-2.33 (no sway, snow on their tops).

### D-140 · 2026-12-01 · holds · Which roads align with the world before the zone tier

**Question.** D-067's densities put some 2,500–2,900 villages and 10,000–12,000 hamlets in a world of 500 km radius (WP-2.3), against 448 settlements before. P-016 and D-069 put local roads in the zone tier, aligned per zone when the player comes near (WP-2.5); until that tier exists, the world view draws only what the alignment stage aligns with the world when the world is built (about 100 s of a cold build on the reference laptop, D-077). Linking every village to the aligned network on the coarse grid measured 45,700 km of road on seed 1983 against 17,200 km, so the alignment would take about 2.6 times as long. **Today** (WP-2.3) the network aligned with the world (`WorldGraph.roads`) links the towns, the cities and the villages of 650 people or more (`ROAD_MIN_POPULATION`; 516–587 settlements on seeds 1983, 4, 7, 3 and 42 against 381–448 before, and 16,000–20,000 km of road against 14,800–17,200, 4–18% more). The smaller villages and the hamlets have **tracks** (`WorldGraph.tracks`, `src/world/graph/tracks.ts`): one straight two-point local road per settlement to the cheapest village, town, city, road point or already linked settlement within 10 km, a spanning forest grown from the network, as topology only: 11,800–13,700 tracks and 47,500–54,800 km per world, built in about 0.1 s. The map draws them as thin dashed lines in the Region band; the world view, the city plans and the alignment do not use them, and they cross rivers without bridges, since the coarse grid does not know a hamlet's bank. About 2% of settlements (247–294) have neither road nor track: lone hamlets more than 10 km from anything on their landmass. **Options.** (a) As built. (b) Align every road to a village with the world: about 2.6 times the alignment time. (c) Align only the roads between towns and cities, and give every village a track: the shortest alignment, but the world view loses the village roads it has today until WP-2.5. **Recommendation.** (a), with WP-2.5 aligning tracks per zone, with fords and bridges where they cross rivers, and moving the smaller local roads there too if the alignment's time demands it.

**Decision** (Niklas, 2026-12-01). As recommended: roads aligned with the world link the towns, the cities and the villages of 650 people and up; tracks serve the rest as topology until WP-2.5 aligns them per zone, with fords and bridges.

### D-141 · 2026-12-01 · holds · Every settled zone holds a village

**Question.** D-067 asks for at least one village per settled zone. The zones are segmented on the eroded global grid in the worker's finish, after the world graph exists, and the graph cannot see them. **Today** (WP-2.3) two rules meet it. In the graph, every hamlet has a parish: a hamlet placed with no village, town or city within 12 km over its own land becomes a village itself (`parishReach`), which brings villages to thinly settled land; alone, this leaves 2–4% of settled zones with hamlets and no village (20–31 zones a world on five seeds, `tools/density.preview.ts` with `GLOBAL=1`), mostly deserts and fells where a parish village stands across a zone's border. In the zones (`segmentZones`, step 4c), given the graph's settlements, which the app and the preview worlds hand to the finish stage, a zone whose settlements are all hamlets joins the neighbor it shares the longest border with (an island of hamlets, the nearest zone within 30 km across the water), until every settled zone holds a village: those zones grow past their usual size. **Options.** (a) As built. (b) The graph alone, and the director inserts a village where a zone has none (D-045, through the graph), as P-016 foresaw: no zone changes, but the guarantee waits for phase 4. (c) A smaller parish, which lowers the misses but raises the village count past D-067's 3,000. **Recommendation.** (a) until the zone tier (WP-2.5) or the director takes zones over; then (b) may replace the merge.

**Decision** (Niklas, 2026-12-01). As recommended: the graph's parishes and the zones' merge of hamlet-only zones, until the zone tier or the director takes zones over; then the director's inserted villages may replace the merge.

### D-142 · 2026-12-01 · holds · Settlement sizes at the new populations

**Question.** The built-up radius of a settlement is 10 m × √population, from 500 m to 9 km (`builtUpRadius`), which the urban extents, the world view's built-up ground and the plans' outlines all take. At D-067's populations a city of 50,000 people now covers about 2.2 km in radius (cities of 200,000 to a million covered 4.5–9 km before), a town 320 m to 1 km, and every village the 500 m floor: 0.8 km² for 100 to 1,000 people, larger than such a village is. **Today** (WP-2.3) the radius and its floor are unchanged; the plans' tiers follow the graph's kinds (a city from 10,000 people, a town from 1,000), and hamlets have no plan, no built-up ground and no urban extent. **Recommendation.** Leave the sizes to WP-2.4, which plans every settlement from an organic core: a village's floor near 150–250 m and a hamlet's cluster of 3 to 10 buildings within about 100 m.

**Decision** (Niklas, 2026-12-01). As recommended: the built-up radius and its 500 m floor stay until WP-2.4 sizes every settlement from its organic core.

Built in WP-2.4b and c (2026-12-02): the built-up radius is 10 m × √population from 200 m (`builtUpRadius`, `src/world/graph/urban.ts`; a village of 100–1,000 people 200–316 m), which the urban extents, the plans' outlines and the world view's town sites take; a hamlet is a cluster of 3 to 10 buildings within 50 m + 5 m × √population, at most 100 m, round a green or a crossroads. The graph's hamlets keep their placement (D-172).

### D-144 · 2026-12-01 · holds · How much a node's error from its data counts

**Question.** D-094 puts a per-node error from the data in place of the fixed 5% of the vertex spacing (WP-2.13a). Every page now carries its mesh's geometric error: the largest vertical distance between the mesh and the samples it was made from, four per vertex spacing. On seed 1983 it is about ten times the fixed share at the median node, from about once on plains to 40 to 60 times on the roughest level-6 tiles, because it is the worst gap anywhere in a tile where the fixed share stands for a typical slope. Taken as it is, it would split rough ground to the finest level far from the camera; taken in place of the fixed share without a floor, it would merge flat ground into facets several times larger than the style guide's 20 to 40 px, whose albedo is constant per face. **Today** (WP-2.13a) a node's relief error is the largest of the fixed share of its spacing, `dataErrorScale` times its data's error and half its parent's (`reliefError` in `src/render/common/terrain/quadtree.ts`): the data can only refine, never coarsen, and a node under rough ground counts as rough before its own data is known. `dataErrorScale` is 0.05, so only nodes whose data's error is more than twenty times the fixed share, about the roughest quarter, refine further; `?nodeError=k` in the app and `NODE_ERROR=k` in the render preview and the benchmark set it, and 0 turns the data off. At 0.1 the `alpine` view's mountain splits visibly finer (236,000 pixels change) and `town`'s ground too. **Options.** (a) As built, 0.05 and a floor at the fixed share. (b) A larger share (0.1): finer silhouettes on rough ground, smaller facets there than the style guide asks. (c) No floor: coarser flats and fewer triangles, larger facets and albedo patches on flat ground. (d) Off. **Recommendation.** (a) for this package, which must keep the faceted look; revisit with WP-2.15's micro-relief, which changes what the data's error measures near the camera, and judge (b) on the summit's silhouettes in the browser.

**Decision** (Niklas, 2026-12-02). As recommended: 0.05 of the data's error, never under the fixed share.

### D-145 · 2026-12-01 · holds · The morph per node, made to agree at edges and corners

**Question.** P-017 and D-076 name CDLOD's per-vertex morph by distance: each vertex moves toward its parent's grid as it nears the far end of its level's distance range, so neighbors agree on shared vertices by construction. That holds only where each level's range is about twice a node's size; the selection splits a 64-segment node when the eye comes within some 17 to 35 of its vertex spacings, under half the node's width, and a node near the eye can have its far side two ranges away, so a per-vertex morph by distance either opens cracks at level changes or pops when a node splits. **Today** (WP-2.13b, `src/render/common/terrain/lodCut.ts`) the morph stays per node as before (from its parent's screen-space error), and the cut makes it agree: each edge and corner takes a morph both sides compute alike (the lesser of two same-level morphs, 0 on the fine side and 1 on the coarse side of a level change), the quadtree is restricted to one level between neighbors, a node splits only at morph 1 with its same-level neighbors at 1 and merges only at morph 0, in a frame in which those morphs did not move, and a morph moves a full step in no less than a third of a second. A split or merge then moves nothing; the morph moves facets smoothly, a few frames per level. The restriction to one level between neighbors costs tiles: over the eleven render views the cut draws 334 tiles where the meshes drew 237 (with the data's error of D-144; 36 against 20 in `alpine`, 40 against 23 in `dusk` without it), each 8,192 triangles, drawn in one call. **Options.** (a) As built. (b) Nodes of 16 segments, four times as many instances, with ranges long enough for the per-vertex morph by distance and finer steps where the balance forces a split; it changes the segment lists, the pages and the selection's costs. **Recommendation.** (a); (b) only if the browser shows the per-node morph's folding facets as a fault, or the balance's extra tiles as a cost.

**Decision** (Niklas, 2026-12-02). As recommended: the morph per node, agreed at edges and corners; in the browser on the G14 the popping is minimal.

### D-146 · 2026-12-01 · holds · The shared grid's slot pool

**Question.** The CDLOD terrain (WP-2.13c) keeps each drawn or kept tile's vertex data in a slot of one GPU pool, 270 KB per slot (16 floats for each of 4,225 vertices), allocated whole when a world is set, where the meshes before allocated 466 KB per tile as they were built, up to 330 MB of the 600 MiB tile budget. **Today** the pool holds 512 slots, 138 MB (`CUT_SLOTS`), or fewer where one storage binding cannot hold that many (at least 64), beside the 69 MB of pages; least recently used slots are freed past 496, and a split waits while none is free. **Options.** (a) As built. (b) Fewer floats per vertex (half-precision slopes, colors and landform masks, 11 words instead of 16), 186 KB per slot. (c) Size the pool by tier with the memory governor (WP-2.19). **Recommendation.** (a) now and (c) in WP-2.19; (b) when WP-2.14's finer levels raise the count.

**Decision** (Niklas, 2026-12-02). As recommended: the pool of 512 slots stays, allocated with the world, until WP-2.19 sizes it per quality tier.

### D-147 · 2026-12-01 · holds · What the pop check's threshold is

**Question.** P-017 sets the pop check's target as "no change larger than the morph produces in one frame", without a number. The check compares the previous frame's tiles with this frame's, both drawn from this frame's eye, so it counts the morph's own step as well as what the selection changed. **Today** (WP-2.13d) the benchmark reports both for the CDLOD terrain: the pops as before (the morph's step included, pixels changed by more than 16 of 255), and the pops of the selection alone, this frame's leaves drawn with the previous frame's morphs against the previous frame's picture, whose target is zero since splits and merges move nothing. **Recommendation.** The threshold is zero pixels for the selection's pops; the pops with the morph's step stay a measure, not a gate, compared at the same step and speed from package to package.

**Decision** (Niklas, 2026-12-02). As recommended: zero pixels for the selection's pops; the morph's own step is measured, not gated. No pops were visible in the browser.

### D-171 · 2026-12-02 · holds · The interim styles without grids, towers and microdistricts

**Question.** D-068 removes the grid, tower and microdistrict styles. The styles were seven, named after Earth's regions: western, eastern bloc (gray concrete, microdistricts), mediterranean, nordic, arid, american (a grid, a downtown of towers) and southeast asian (shophouses round a skyline of towers); each naming flavor prefers three of them in order, and a climate gate passes a refused style to the next. **Today** (WP-2.4b) there are five: western, mediterranean, nordic, arid and tropical, the southeast asian palette without its towers and arcades, gated to tropical biomes. The flavors' preferences were refilled from the five (the flavor that led with eastern bloc now leads with western, the arid flavor falls back to mediterranean, then western). Over every settlement of seeds 1983, 4 and 7: western 65%, nordic 19%, mediterranean 10%, arid 6%, tropical under 1%. **Options.** (a) As built. (b) Four, the tropical palette folded into mediterranean. (c) New invented styles now (timber-framed, upland stone, wattle and thatch of the steppe) in place of the regional names, before the history simulation's cultures. **Recommendation.** (a) until phase 3: the history simulation will own cultures and their looks (D-046), so styles made now would soon be replaced; western's share is high because it is every flavor's fallback where a climate gate refuses.

**Decision** (Niklas, 2026-12-02). As recommended: the five interim styles stay as built until the history simulation owns cultures (D-046).

### D-172 · 2026-12-02 · holds · Hamlets are placed with the reach before WP-2.4

**Question.** D-142 shrinks the built-up radius (a village from 500 m to 200–316 m, towns under 2,500 people from 500 m to 316–500 m). The graph keeps hamlets 2 km beyond a larger settlement's built-up radius, so the new radius would let hamlets come up to 300 m nearer villages and small towns, which changes the graph's hamlets and with them the tracks, the parishes, the zones' merge and the benchmark's walk. **Today** (WP-2.4b) the placement keeps 10 m × √population from 500 m (`placementRadius`, `src/world/graph/urban.ts`): the graph's settlements are those WP-2.3 measured against D-067, and only the urban extents, the plans and the world view take the new radius. **Options.** (a) As built. (b) Place with the built-up radius and measure D-067's densities again (`tools/density.preview.ts`). **Recommendation.** (a); revisit with the zone tier (WP-2.5), which places farmsteads round villages and hamlets.

**Decision** (Niklas, 2026-12-02). As recommended: hamlets keep the placement reach from before WP-2.4 until the zone tier (WP-2.5).

### D-173 · 2026-12-02 · holds · Walls and gates on a town's ring

**Question.** The organic plans of WP-2.4 give towns and cities a ring between the core and the rest, where a wall would stand in a walled town, and their radial streets cross it where gates would be; the plans draw the ring as a street. **Today** no wall, gate or tower is built on it. **Options.** (a) No walls. (b) Walls of stone along the ring with a gatehouse where each radial street crosses it and towers at its corners, for every city and the larger towns, from the settlement kit, a few hundred triangles per hundred meters. (c) Walls only where the history simulation records a war or a frontier (phase 3). **Recommendation.** (b) as a small package after WP-2.4, with (c) deciding later which walls stand whole and which are ruined: walls are a strong landmark from afar (pillar 3) and a natural frame for quests at the gates.

**Decision** (Niklas, 2026-12-02). As recommended: walls of stone along the ring, gatehouses where radial streets cross it and towers at its corners, for every city and the larger towns, as a small package after WP-2.4 (WP-2.39); the history simulation later decides which walls stand whole and which are ruined.

### D-174 · 2026-12-02 · holds · The modern items left outside the settlements

**Question.** WP-2.4 removed the settlements' modern kinds (D-043). Outside `src/world/settlements/` a few remain: the infrastructure scene's `industry` site kind (no code creates one; its scatter now draws workshops, kilns and granaries), the map overlay's marks for a fuel depot and works (`src/render/map/overlays/`), the effects sandbox's and preview's `works` scenes (`src/sandbox/`, `tools/effects.preview.ts`), and the lit window bands and streetlights that WP-2.28 recasts. **Options.** (a) Leave them to WP-2.28, lamps and smoke, which recasts lights and plumes. (b) Remove the unused site kind and the map's marks now. **Recommendation.** (a): WP-2.28 owns lights and smoke, and the sandbox's scenes are its test bed; the unused site kind goes with it.

**Decision** (Niklas, 2026-12-02). As recommended: the unused site kind, the map's marks and the sandbox's works scenes go with WP-2.28, lamps and smoke.

### D-175 · 2026-12-02 · holds · The render detail below 48 m

**Question.** WP-2.14c draws levels 10 to 12, 12, 6 and 3 m between vertices. Below the finest bake (level 6) the surface is the level-6 data read bilinearly plus the render detail (`renderDetailOctaves`, `tileMesh.ts`): noise octaves of 100 m halving down to two vertex spacings, each of amplitude 0.12 · (0.5 + relief) · λ / 100, where the relief is the data's rise over two level-6 samples. Its rule would add octaves of 25, 12.5 and 6.25 m at the new levels: up to about 2 m together on a 30% slope, and no more than a few centimeters on flat ground. **Today** the render detail stops at level 9's octaves (100 and 50 m; `RENDER_DETAIL.finestLevel` 9), so levels 10 to 12 refine the same surface: the walker stands on 3 m facets of the broad shapes, and trees, structures and buildings, which stand on the continuous surface, sit on what is drawn within centimeters. `?detailLevel=12` and `DETAIL_LEVEL=12` add the three octaves (renders in `tools/out/wp214-after/fine/`; the detail kernel holds the twin's bound with five octaves too). **Options.** (a) As built. (b) The rule's octaves down to 6.25 m everywhere: a generic crumpled relief on all land, before WP-2.15 decides what each kind of ground looks like; ground cover follows the facets either way, trees would stand on the finer surface. (c) Down to 12.5 m only. **Recommendation.** (a): the fine scales belong to the micro-relief by terrain type (WP-2.15) and P-022's meso relief (WP-2.32, D-117), which give each kind of ground its own shape; uniform noise there is the "random" the first pillar avoids.

**Decision** (Niklas, 2026-12-02). As recommended: the render detail stops at level 9's octaves; finer shape comes from WP-2.15 and WP-2.32. Niklas saw little new on the ground at walking height and expected it.

### D-176 · 2026-12-02 · holds · The canopy shell's clearings on tiles the GPU writes

**Question.** On tiles of 50 m spacing or finer (levels 8 and up) `buildTileMesh` lowers the canopy shell at roads, towns and planned towns (`InfraScene.isClear` and `isBuiltUp`, the city layer's `builtAt`), all structures on the CPU. **Today** (WP-2.14b) the CPU tests the vertices of such a tile whose nearest data sample is forested against them and hands the detail kernel a bit per vertex; for that it needs the level-6 data on the CPU, which the 20 km bubble already holds for trees, cover and buildings, so a tile waits for it only outside the bubble. **Options.** (a) As built, until WP-2.16 replaces the shell near the camera by trees (D-081). (b) Clearings on the GPU: the road tables the terrain shader already reads, the towns' outlines and the plans' masks, so no finest tile depends on CPU data. **Recommendation.** (a): WP-2.16 removes the near shell the mask serves, and the mask costs only the tests the CPU's meshes made before.

**Decision** (Niklas, 2026-12-02). As recommended: the CPU's clearing mask per tile until WP-2.16 replaces the near shell with trees.

### D-177 · 2026-12-02 · holds · The slot pool and the sample pool with three more levels

**Question.** D-146 kept 512 slots of 270 KB (138 MB) until WP-2.19 sizes the pool per tier, and recommended fewer floats per vertex when WP-2.14 raised the count. WP-2.14b adds a pool of 24 tiles' full-resolution samples for the detail kernel (1.1 MB each, 26 MB); the CPU keeps its read-back level-6 tiles as before. **Today** the cut keeps 330 to 434 slots on the benchmark's four paths (266 to 278 before, at most 496 usable before least recently used slots are freed), and a cut settled for a 2 m eye keeps about 400 whatever the window's size (from 352 to 1,546 pixels high); the sample pool held 9 to 11 tiles. A fast flight that brings many new leaves at once could reach the limit, where a split waits for a free slot. **Options.** (a) As built. (b) D-146's 11 floats per vertex (186 KB a slot, 640 slots in the same 120 MB). (c) 768 slots (207 MB). (d) The sample pool at 12 bytes a sample instead of 16 (the copy becomes a small kernel). **Recommendation.** (a) for this package, with the G14's browser runs reading the slots in the debug panel's terrain line; (b) if any run keeps more than 450, together with D-178's slot change if that is chosen.

**Decision** (Niklas, 2026-12-02). As recommended, with its condition met: on the G14 at 5121 × 2160 (2026-12-02) the cut kept 512 slots on the summit, the whole pool, and 496 on the walk, so the vertex goes to 11 floats in WP-2.40. The sample pool held 16 tiles.

### D-178 · 2026-12-02 · holds · The land's shading at a split or merge of the finest levels

**Question.** D-147 set the pops of the selection's threshold at zero pixels: a split or merge must change nothing. WP-2.14c's benchmark (P-017, appendix) finds 1 to 6 frames per path of 10 to 218 pixels changed by 25 to 29 of 255 at levels 10 to 12, the same with the slots built on the CPU (`DETAIL=0`); with the deepest level at 9, or with the land's shading off (`OFF=surface,shine`), there are none. The geometry is exact: a child at morph 0 draws its parent's triangles. Its shading is not: the face's albedo, slope, height and landform are taken from the child's own vertices, extrapolated to the parent face's centroid (`FaceSampler`), and at the finer levels a dithered edge of snow, rock or a field flips on a few faces seen edge-on. **Today** the pops are measured and left; nothing else changed in how faces are shaded. **Options.** (a) Accept them: gate D-147 on the geometry (the check with `OFF=surface,shine`) and measure the shading's pops. (b) Each slot also carries its parent's surface attributes at the even vertices (color, slope, landform and raw height, ten floats more per vertex), and the vertex shader morphs them as it morphs positions, so a child at morph 0 shades exactly as its parent; with D-146's halves (D-177 b) a slot stays near its present size. (c) Stop the selection at level 11 (6 m) until (b). **Recommendation.** (b) in a small package after WP-2.14, with (a) meanwhile: the pops are thin and rare (a few frames per minute of path) and the browser on the G14 shows whether they can be seen at all.

**Decision** (Niklas, 2026-12-02). The pops are acceptable ("it does not matter much"): D-147 is gated on the geometry alone from WP-2.14 on, and the shading fix (the parent's surface attributes in each slot) waits as a known gap rather than a package; it returns if the pops show.

### D-179 · 2026-12-02 · holds · The tunnel cuttings' walls once the terrain draws 3 m facets

**Question.** WP-2.2e stood every portal at the end of a walled cutting, and opened the ground between the walls in the terrain shader up to 40 m over them, because the terrain's finest mesh had 24 m between vertices and could not draw a cutting a dozen meters wide (Niklas, at WP-2.2e: some portals did not meet their surroundings). **Today** the walls and the opening stay as WP-2.2e built them; WP-2.14c lowered the opening to 0.02 m over the cutting's floor, under its paving (0.05 m), since the 3 m facets drew the mouth corridor's formation within centimeters of the floor and poked through the paving. Renders of seed 1983's portals 0, 5, 20 and 50 from the road (`VIEWS=portal`, `tools/out/wp214-after/`): the hill over a cutting and its banks are now drawn by 3 m facets near the camera, so the ground meets the walls' tops more closely, but a few slivers of facets still show inside the cuttings of portals 0 and 20 where a bank's facet crosses the opened box's edge; the finest levels reach only a couple of hundred meters (at full screen; about 25 m in the benchmark's small window), and beyond them the 24 m facets of level 9 return. (Portal 5 renders cleanly alone; rendered after portal 0 in one run its camera stood under a coarser leaf that had not split yet, as at the base: the render tool frames a portal before the cut has settled there.) **Options.** (a) Keep the walls and the opening as they are. (b) Keep the walls, which read as dressed masonry before a carved portal, and stop opening the ground between them, so the mouths' draw shrinks to the bore's own opening. (c) Drop the walls for open cuttings with banks the terrain draws. **Recommendation.** (a) for now: the walls still hide the cutting from where the 24 m facets draw it, and they read as part of the carved portal; revisit with D-178's slot change and WP-2.15's micro-relief, after Niklas has walked up to a few portals on the G14.

**Decision** (Niklas, 2026-12-02). As recommended: the cuttings' walls stay; revisit after Niklas has walked up to a few portals.

### D-186 · 2026-12-02 · holds · Which towns are walled

**Question.** D-173 walls every city and "the larger towns", leaving the line to WP-2.39. Towns hold 1,000 to 10,000 people (D-067); a town's ring lies at 40% of its built-up radius, 110 to 400 m, so a town of 1,000 people would have about 0.8 km of wall round a few dozen houses and one of 10,000 about 3 km. **Today** (WP-2.39a) every city and every town of 2,500 people or more is walled (`WALL_TOWN_POPULATION`, `src/world/settlements/walls.ts`): a built-up radius of 500 m or more and a ring of 200 m or more. Over seeds 1983, 4 and 7 that walls all 18 cities (2.0 to 5.7 km of wall each, 3.4 km on average) and 72 of 182 towns (23 to 25 a seed; 0.4 to 3.1 km each, 2.0 km on average, the shortest where water cuts most of the ring). **Options.** (a) As built, 2,500 people. (b) Every town: small towns get short walls, and every settlement from 1,000 people is walled. (c) A higher line, 5,000 people: walls become rarer and mark the larger places. (d) By role, once the history simulation has one: towns on frontiers, at passes and at river crossings walled (D-173's option (c)), the rest open. **Recommendation.** (a) until phase 3, then (d) on top of it: about a third of the towns walled keeps walls a landmark that tells a place of standing from afar without walling every market town, and the history simulation can later wall a frontier town under the line or leave an inland one open.

**Decision** (Niklas, 2026-12-02). As recommended: every city and every town of 2,500 people or more is walled, as built in WP-2.39; from phase 3 the history simulation may wall or open others by role.

### D-187 · 2026-12-02 · holds · What a wall does at water and steep ground

**Question.** Where a river, a lake or the sea cuts a town's ring, or the ring climbs steep ground, what does the wall do? **Today** (WP-2.39a) the ring already leaves out ward edges that lie in water. The wall's line is tested every 4 m: it stops where the line comes within its half-thickness and a meter of water, or where the ground is steeper than 70% (35°), with a tower at each end, and runs shorter than 30 m are left out. Nothing closes the gap: a river runs into the town between two towers, a lake or sea front stays open, and a cliff serves as its own defense. Over seeds 1983, 4 and 7, 1.5 km of the 209 km of ring was left open this way, at 40 run ends. **Options.** (a) As built: the wall stops at the water and the cliff. (b) A water gate where a river narrower than about 40 m crosses the ring: an arch over the water with a tower on each bank (a new kit piece and a ruin unit). (c) The wall follows the bank as a quay wall where the town fronts water. (d) Walls on steep ground too, stepping up the slope. **Recommendation.** (a) now, and (b) as a small follow-up once Niklas has seen a river town from its bridge: a water gate is a strong landmark and a natural quest frame, but rivers through a ring are few at today's sizes; (c) would wall off the quays and harbors the waterfront district holds, and (d) would draw walls where the ground already defends.

**Decision** (Niklas, 2026-12-02). As built for now: the wall stops at water and steep ground with a tower at each end. Water gates, and walls that continue along the water, are wanted later; they wait for a package of their own, not yet in the build order.

### D-188 · 2026-12-02 · holds · What gives way to the wall

**Question.** The plan's ring is a street between the core's wards and the rest, and WP-2.4's suburb blocks front it from outside; a wall just outside the ring street stands where their first row of houses stood, and some lanes run out from the ring across it. **Today** (WP-2.39a) the wall's inner face stands a meter beyond the ring street's edge. Buildings whose footprint would come within 2 m of the wall, a tower or a gatehouse are not built, and standalone landmarks keep 3 m clear (over seeds 1983, 4 and 7, 772 buildings turned away in 90 walled plans, about 9 a plan; the blocks and parcels stay as planned). Lanes and minor streets that cross the wall end at it on both sides (584 in 90 plans): only radial streets and roads have gates. A gatehouse's passage is 5 m wide (5.75 m on a road), narrower than the street through it, whose paving runs under the gatehouse's piers. The wall does not stop a walker: the plans' colliders (`colliders.ts`) cover buildings only, and the ground controller uses none yet. **Options.** (a) As built. (b) Posterns: a small door in the wall where a lane crosses, as a further kit piece. (c) The lanes that cross bent along the wall to the nearest gate in the plan. (d) A clear strip outside the wall (no building within 10–20 m), as old towns kept for defense. **Recommendation.** (a) now; colliders for walls, towers and gatehouses (with the passage open) when the game's collision with buildings comes (phase 4); (b) with the history simulation's walls, since posterns, like ruins, belong to a town's story; (d) not, since a cozy town crowds its wall.

**Decision** (Niklas, 2026-12-02). As built for now: no house stands within 2 m of the wall and lanes end at it. Houses built against the wall are wanted later; they wait for a package of their own, not yet in the build order.

### D-189 · 2026-12-02 · holds · How sharp a mountain crest may be

**Question.** Niklas saw rows of narrow teeth along ridgelines and summits of one vertex (WP-2.40). The cause is in the tile kernel's finest bake (level 6, 48 m between samples), not in the renderer: the alpine relief's ridged noise folds at its zero into a crease of no width, which samples on a grid draw as a stair-step along a crest that crosses them aslant, and the gullies, whose waves are turned across the slope at each sample, sweep through several periods where the alpine slope's direction swings round at a crest, leaving shards and single-sample spikes. On the three highest ranges of seed 1983, 9.2 km windows held 212 to 290 samples standing more than 20 m over all eight neighbors (up to 271 m), and crest second differences of 175 to 257 m at the 99th percentile (`tools/ridges.preview.ts`); the render detail, levels 10 to 12 and the mesh's triangulation change nothing of it (renders in `tools/out/wp240-before/`). **Today** (WP-2.40a) the ridged octaves' creases are rounded, |n| becoming √(n² + ε²) − ε, over 120 m or 2.5 sample spacings where a tile is coarser (`crestRound`, `crestSamples`, `crestSlope` in `TILE_SYNTH_TUNING`); every octave fades out between four and 2.5 samples per wavelength (`octaveResolve`); the gullies follow the alpine slope with its crests rounded by ε = 2 (`gullyAlpineRound`), a smooth field that falls from the crests to the troughs. The same windows hold 3 to 8 spikes (up to 38 m, 126 m on one river's carved channel) and a 99th percentile of 48 to 57 m; the summits keep their height (10,470 m against 10,445). The ranges come out rounder, though: the mean rise between neighboring samples falls from 41, 35 and 26 m to 24, 21 and 16 m (part of it was the artifacts' own roughness), the relief from a window's lowest to its highest sample by 2 to 8%, and the ground lies 75 to 200 m higher on average, since the old gullies' scrambled phases cut deeper on balance; in the renders the jagged ranges become smooth, rounded massifs. **Options.** (a) As built. (b) Sharper crests, 60 m: closer to knife-edged arêtes, but at the 48 m samples the stair-step returns. (c) A finer bake (level 7, 24 m) that could hold crests of 60 m: four times the samples and the sample pool's memory. (d) The gullies' direction rounded less, ε = 1: a mean rise of 25, 22 and 17 m with 4 to 18 spikes of up to 65 m. (e) Taller alpine relief, 1,150 m instead of 900 (`alpineRelief`), with (a): a mean rise of 29, 26 and 19 m with 4 to 14 spikes, the summits pointed again and about 400 m higher (10,858 m), the ground 110 to 170 m higher still (renders in `tools/out/wp240/trial-c/`, where the pinned eyes of the side views end up under the ground). **Recommendation.** (a) now, (e) if the ranges look too round on the G14: crests as sharp as the bake can draw without aliasing; sharper rock at walking scale belongs to WP-2.15's micro-relief by terrain type and to P-029's facets on rock, which work below the bake.

**Review and WP-2.40c** (2026-12-02). Niklas, reviewing (a): the teeth are gone, but so is some of the drama; not all mountains should be sharp and craggy, and the mountains are the exciting part; the lighter fix might be the way to go. On the terrain overall, the same day: "lots of interesting nooks and crannies. Sometimes dramatic differences in altitude", which the lead session read as: young ranges keep their drama (steep, tall, craggy) without teeth or spikes of one vertex, erring on the sharp side. **Today** (WP-2.40c) the range's age, read from its province through the third channel of the second landform mask (`crestAge` in `LANDFORM_MASK_TUNING`, 0 young to 1 old, blurred like the other masks so a range's edge grades), sets two things. The crests are rounded over 50 m, or one sample where a tile is coarser, in young collision ranges, volcanic arcs, basin-and-range, rifts and hotspots, and over 120 m or 2.5 samples in old mountains, shields and glaciated lowland, the other provinces halfway (`crestRound` and `crestSamples` are [young, old] pairs). And the alpine relief is 1,150 m in young ranges against 900 m in old ones (`alpineRelief`, a pair as well): option (e) confined to young ranges. The gullies' direction and the octave fade stay as (a) built them. On the same windows of seed 1983 (generator 8, then (a), then 2.40c), the two young ranges' crests bend by 257, 52.6 and 74.9 m and by 206, 48.0 and 76.5 m at the 99th percentile; they hold 290, 8 and 30 spikes (largest 236, 38 and 73 m) and 248, 3 and 14 (271, 35 and 59 m); their mean rise between neighbors is 40.7, 23.7 and 30.6 m and 35.1, 20.9 and 27.2 m; their summits stand at 10,445, 10,470 and 10,824 m and 9,527, 9,493 and 9,856 m. The two old ranges keep (a)'s shape: a 99th percentile of 57.0 and 41.5 m, 5 and 6 spikes, a mean rise of 16.0 and 11.8 m. With the 50 m crests alone (no taller relief) the young windows measured 65.1 and 61.4 m, 22 and 14 spikes and a mean rise of 25.2 and 22.0 m: sharper than (a), but in the renders hardly more dramatic, since generator 8's drama came mostly from its tall folds and shards, which no crest radius the 48 m bake can draw brings back. The spikes counted are samples more than 20 m over all eight neighbors; in the young ranges they are now the tops of tall horns rounded over one sample, and the renders at 1280 wide show pointed summits a few facets across and craggy crest lines, but no teeth and no summit of one vertex (`tools/out/wp240c/wp240c-sheet.png`). **Options for more.** (f) Taller still, 1,300 m in young ranges: a mean rise of 34.0 and 30.5 m, 39 and 16 spikes of up to 84 m, the summits 600 m over (a)'s. (g) Sharper crests, 36 m in young ranges: a little more bend, and the stair-step along aslant crests begins to show. (h) Back to 900 m everywhere, the 50 m crests kept. **Recommendation.** 2.40c as built; (f) if the young ranges still look tame on the G14, since height is where generator 8's drama was and the age channel keeps it to young ranges.

**Decision** (Niklas, 2026-12-03). (a), as built: young ranges' crests rounded over about one sample and their alpine relief at 1,150 m, old ranges rounder.

### D-220 · 2026-12-02 · holds · The mottle of squares on smooth rock, and the bake read by Catmull-Rom

**Question.** Niklas saw blotchy squares about 48 m across in the rock's shading on smooth slopes (reviewing WP-2.40a). **Cause.** The finest bake's own relief at the scale of its samples, drawn facet by facet. The level-6 tiles hold relief down to 2.5 to 4 samples a wavelength (the gullies above all, and the alpine octaves' last), so each 48 m cell of a smooth slope leans a little differently from its neighbors: the second difference over one sample is 7.1 m round the summit path's top, against 5.4 m over two samples scaled to one, and 3.0 against 2.7 m with the gullies off. The levels below the bake read it by bilinear interpolation, which makes each cell a patch of its own with a crease at its edges, and the flat facets drawn under a low sun turn each patch into a square of its own light. The squares stay with one color for all rock, with the render detail off and at render detail level 6, so they come neither from the palette's pick nor from the octaves below the bake; they vanish with smooth shading (`FACETS=0`) and soften with the gullies off. Fading every octave out earlier (six to three samples a wavelength) changes little. **Today** (WP-2.40c) the detail kernel and its CPU twin read the bake by Catmull-Rom interpolation instead (`bil` in `detailKernel.ts`, `dataHeight` in `tileMesh.ts`; sixteen samples, the outer ones clamped to the face so a tile at a face's edge reads only its own face): the surface has no crease at the cells' edges, so the squares' edges soften (3% of the summit frame's pixels change by more than 8 of 255, `tools/out/wp240c/wp240c-squares.png`), but the mottle stays, since it is the bake's relief and not the interpolation's. **Options.** (a) As built, the mottle recorded as a known gap. (b) Back to bilinear: four samples instead of sixteen in the detail kernel and the twin, the creases back. (c) Fade the gullies out earlier, at six samples a wavelength or more: a smoother slope, with less of the gullies' fine branching. (d) WP-2.15's micro-relief by terrain type, whose facets below the bake break up the 48 m pattern on rock. (e) A finer bake (level 7, 24 m), which halves the squares: four times the samples and the sample pool's memory. **Recommendation.** (a) now, if the benchmark shows no cost (P-017's appendix), since P-029's smooth shading on soft ground would show bilinear's creases as lines; (d) for the rock with WP-2.15.

**Decision** (Niklas, 2026-12-03). As recommended: (a) now, the bake read by Catmull-Rom and the mottle a known gap; (d) for rock, the micro detail now coming with WP-2.43's painted ground (P-033) and the smooth relief of WP-2.15 and WP-2.32.

### D-190 · 2026-12-02 · holds · What the slot's 11-word vertex holds

**Question.** D-177 brings D-146's smaller vertex into WP-2.40: which of a slot vertex's sixteen values keep 32 bits, and how many slots the bytes freed buy. **Today** (WP-2.40b) the three heights the positions come from (the raw height, the displayed height and the parent's) stay float32, since a half float's step is 4 m at 8 km; the other thirteen (the signed lake depth, the coast distance, the forest and its edge, the slope, the color and the three landform masks) are half floats in pairs, which keep about three decimal digits, below a shade step of the palette. A word and a half are free (11 words where 10 would hold the values), room for P-029's smooth normal in two halves, octahedrally encoded. The canopy's edge has a word of its own, since the kernel's second pass writes it beside forest densities the pass reads. One table (`CUT_PLACES`, `cutGrid.ts`) places every value; the CPU's packer, the kernels' WGSL store and the shader's reads are made from it. A slot is 186 KB instead of 270 KB, and the pool holds 744 slots in 138 MB (`CUT_SLOTS`; 512 before), of which 728 are usable before the least recently used are freed. The detail kernel's test holds its bounds on the packed values (heights within 1 cm, the half floats within a step). **Options.** (a) As built. (b) 10 words, no room to spare: 819 slots in the same bytes. (c) Keep 512 slots and give back 43 MB until WP-2.19 sizes the pool per tier. **Recommendation.** (a): the summit at 5121 × 2160 kept 512 slots, the whole pool; 744 leaves it half again as much room, and P-029 is recommended after WP-2.40.

**Decision** (Niklas, 2026-12-03). (a), as recommended: the 11-word vertex and 744 slots, as built.

### D-191 · 2026-12-02 · holds · The vertex of the meshes of `?cdlod=0`

**Question.** D-177 says the terrain's vertex goes from 17 floats to 11. The 17 are the vertex of the meshes drawn one per tile (`?cdlod=0`, `VERTEX_FLOATS` in `tileMesh.ts`), which carry the morph target as a displacement and are allocated per mesh under the tile memory budget; the slot pool that filled on the G14 holds the CDLOD terrain's vertex, 16 floats, which WP-2.40b packs into 11 words (D-190). **Today** the meshes keep their 17 floats; the mesh kernel writes them as before. **Options.** (a) Leave the meshes as they are: they are the CDLOD terrain's comparison path, behind a switch, and never fill a pool. (b) Pack them as the slots, with half-float vertex attributes. (c) Retire `?cdlod=0` and the meshes once the G14 has run CDLOD through WP-2.19. **Recommendation.** (a) now and (c) with WP-2.19: packing a path kept for comparison costs work and risks the comparison.

**Decision** (Niklas, 2026-12-03). As recommended: (a) now, the meshes of `?cdlod=0` keep their 17 floats; (c) with WP-2.19.

### D-221 · 2026-12-02 · holds · How much of the lowland is hill country, and how tall

**Question.** P-032 asks for hill country in the tile kernel, shaped per kind of lowland, with nooks and now and then a dramatic step; the brief's target is a third to a half of the lowland reading as hill country, with floodplains and basin cores flat. How tall and how steep each kind stands and where each begins are tuning the documents do not settle. **Generator 11** (WP-2.41a and b) added the hills after the detail and before the dry strata and the coastal clamp (`hillCountry` in `tileSynth.ts`, `hill…`, `swell…`, `knoll…`, `drumlin…`, `cuesta…`, `dell…` in `TILE_SYNTH_TUNING`): swells of two octaves at 2.6 and 1.1 km, flattened at their lows into floors and saddles (`swellFloor`), 18 m in vales on clay and shale, 75 m in downs on harder rock and 38 m as rolling ground elsewhere (none in dry country); scarplands stepping 110 m about every 5 km on layered rock where the uplift is 40 to 2,200 m (D-224); drumlins 30 m high on glaciated till (D-225); knolls 34 m high on shields (0.45 of that where the ice never reached), in patches of bare rock, with tors 14 m high on the hardest; foothills up to 170 m where the uplift is 200 to 900 m; dells up to 12 m deep. The hills fade out in mountains, near rivers (from a river's plain over 900 m), round lakes, near coasts and in the settlements' folds (D-222). A survey of 48 lowland windows 4.6 km across (`tools/lowlands.preview.ts`; hill country: 30 m or more of hill relief within 2 km) held 22% hill country with generator 10 and 46% with 11 on seed 1983, 27% and 49% on seed 4. But in the renders only the scarplands, and faintly the drumlins and foothills, read (Niklas, 2026-12-03): the swells were too gentle to light, the slope's 95th percentile 9.9% in the downs window, 6 to 7% in vales, knolls and rolling ground, with 1 to 6% of samples steeper than 10%. **Today** (WP-2.41c, generator 12) the hills are steeper and the swells shorter: two octaves at 2 and 0.85 km, their rise from floor to top bent toward an S (`swellProfile`: steeper flanks, domed tops, the floors flat as before) and a third octave at 480 m on the flanks and tops (`swellNook`: a fifth of the swell's height; spurs, coves and hummocks); vales 42 m, downs 140 m, rolling ground 95 m, foothills 200 m; the swells' height varies by district between a tenth and 1.25 times (`hillRegion`, a noise of 16 km wavelength read as the rock's resistance varying within a formation), so open vales lie between hillier ground; knolls 60 m (0.85 of that where the ice never reached), steep at the foot and domed (`knollSides`), on bare rock a little rarer (`knollBare`); drumlins 55 m; tors 20 m; dells up to 28 m deep and up to half a hill's height (`dellShape`), hollows rather than notches; the fade round lakes spread over the cell next to a lake (`hillLake` from 0), so foothills reach a shore as a slope rather than a bank. The scarplands and the folds are as built. `HILL_COUNTRY_GENERATOR_11` restores generator 11's tiles bit for bit. Each kind's window is the one of the most hill relief among six candidates 40 km or more apart (the districts vary); on seed 1983 (downs on seed 4, where limestone outside the wet, warm biomes that stand it in tower karst is found), generators 10, 11 and 12, the slope's 95th percentile and the share over 10%: downs 4.8, 10.5 and 23.9% (0, 6 and 39%), vales 4.6, 10.3 and 16.7%, scarplands 6.3, 24.1 and 30.3%, drumlins 4.8, 13.1 and 24.0%, knolls 4.1, 9.7 and 31.8%, foothills 11.9, 18.5 and 28.2% (10, 38 and 36%), rolling ground 4.8, 15.4 and 35.8% (0, 20 and 41%), plains 2.6% in all three (88% of slopes under 2%); the relief within 1 km at the 95th percentile 147 m in the downs, 225 m in rolling ground, 188 m in the foothills, 82 m in the knolls and 68 m in the drumlins; the floodplain's plain 20% over 2% as before. The survey: hill country 53% on seed 1983 and 43% on seed 4, samples steeper than 10% 11% and 17% (5% and 12% with generator 10). The kernel costs about 18% more per level-6 tile than generator 10's on lavapipe (51.4 against 60.8 ms). **Options.** (a) As built. (b) Taller still in the downs (160 m) to bring their 95th percentile into the 25 to 35% the build order set, and the rolling ground a little lower (85 m) for its upper bound; the survey's share rises a little. (c) Back to generator 11's heights with the steeper profile alone. (d) Hill country in dry country too, as low rocky rises. **Recommendation.** (a), judged in the low-sun views on the G14; (b) if the downs still read soft. Seed 1983's survey sits a little over half (53%); a narrower hilly share of the districts would bring it under, at the cost of the windows Niklas sees.

**Decision** (Niklas, 2026-12-03). (a), as built (WP-2.41c's values). "Looks pretty good (but be sure to have interest and dramatic/epic feeling)"; see D-231.

### D-222 · 2026-12-02 · holds · Settlements keep the global grid's ground: folds in the hills

**Question.** Settlement plans, their terraces and the wall's slope limit are laid on the global grid's ground (`globalMapSampler`, the city core), not on the tiles; hills under a planned town would leave its buildings floating or buried. **Today** (WP-2.41a) the synthesizer takes the villages, towns and cities (100 people and more, `tileSettlements`), and within each one's built-up radius the hills add nothing; over 60% of the radius and 350 m beyond, they fade back in (`settlementFold`). Each tile is told only of the settlements whose fold can reach it, so tiles agree on their borders, and the GPU test checks both. The ground within the built-up radius is unchanged in every one of the 40 largest settlements checked on each seed (0.0 m), so plans, terraces and the wall's 70% stop see the ground they saw; the hills round them often deepen the fold they sit in (Krenstad's center 8 m under its ring before, 57 m after). Hamlets get no fold: they have no plan, and their houses stand on the one height function. **Options.** (a) As built. (b) Plans laid on the tiles' ground: the plans would wait for tiles and could no longer be planned from the global grid in a worker. (c) Folds for hamlets too, at their cluster's radius: flatter farms, fewer hills. (d) A larger fold, so settlements sit in broader vales. **Recommendation.** (a): villages in the hills' folds is the look P-032 asks for, and it keeps the settlement generator on the world graph's ground.

**Decision** (Niklas, 2026-12-03). (a), as recommended.

### D-223 · 2026-12-02 · holds · A rock hardness in the landform masks' last free channel

**Question.** The hill country's kinds need the rock's hardness (downs on harder rock, vales on soft, tors and escarpments on the hardest). The tile kernel already uses eight storage buffers, the default limit, so a new buffer is not free. **Today** (WP-2.41a) the second landform mask's fourth byte, free until now, holds a hardness per rock (`hardness` in `LANDFORM_MASK_TUNING`: granite 1, sandstone and basalt 0.85, schist 0.8, limestone 0.6, ash 0.3, shale 0.2, loess 0.15, till 0.1), blurred like the other masks. It costs no memory and no binding; the pack kernel now writes one mask word per dispatch, since nine buffers would pass the limit. The masks are now full. **Options.** (a) As built. (b) A third mask word for the next landform that needs one, raising the limit or packing further. **Recommendation.** (a); (b) when a landform needs it.

**Decision** (Niklas, 2026-12-03). (a), as recommended.

### D-224 · 2026-12-02 · holds · Scarplands and escarpments

**Question.** P-032 asks for dramatic steps in height with a cause. **Today** (WP-2.41a) layered rock within the cuesta band (uplift 40 to 2,200 m, the distance from the uplift read back from the tectonic profile) steps up away from the uplift: a steep face toward it, 2.5 samples wide at least, and a long gentle back, 110 m a step about every 5 km, each step's thickness drawn from 0.35 to 1.25 of it, with ravines cut into the faces by two octaves of noise at 700 and 270 m. One step in seven (`escarpment` 0.14) is an escarpment 2.6 times as tall, up to about 360 m, a tableland above the vale before it. Soft rock (hardness under 0.62) steps a quarter as much. The scarplands window on seed 1983 rises 305 m at the 95th percentile within 2 km. **Options.** (a) As built. (b) Fewer escarpments (one in fourteen) for rarity. (c) Taller (3.5 times, near 500 m). **Recommendation.** (a): seen from a walker's eye they are the lowlands' landmarks.

**Decision** (Niklas, 2026-12-03). (a), as recommended.

### D-225 · 2026-12-02 · holds · Which way the drumlins lie

**Question.** Drumlins lie along the ice's flow, and the world has no ice-sheet model to say which way it went. **Today** (WP-2.41a) the drumlins point toward the equator along the meridian (ice flowing out from the poles), turned down the regional slope where the global ground falls by more than 0.2% (by up to 0.6 of the slope's direction): whalebacks 30 m high (55 m since WP-2.41c, for flanks of 10 to 20% that read) about 600 m apart, blunt up-ice and tapering down-ice, on glaciated till, fading where the mask's glaciation is strongest (an ice cap's own ground). In the drumlins window on seed 1983 they all lie one way. **Options.** (a) As built. (b) Flow outward from the nearest maximum of the glaciation mask, a local ice dome: truer fans of drumlins, a search per tile. (c) Flow down the regional slope alone. **Recommendation.** (a) now, (b) if the history simulation or the director ever names an ice age's center.

**Decision** (Niklas, 2026-12-03). (a), as recommended.

### D-226 · 2026-12-03 · holds · The smooth normal: what it is the gradient of, and where it lives

**Question.** P-029's option 4 (WP-2.42) needs a smooth normal per vertex "from the height field", and the slot's 11-word vertex keeps a word and a half for it (D-190). Which surface's gradient, how it is stored and how it follows the level of detail's morph are not settled. **Today** (WP-2.42) the normal is the drawn surface's: the data read by Catmull-Rom, the render detail and the edits, the sea flat and a lake at its level, by central differences one tile sample apart against the slope's tangents (the slope itself leaves the render detail out), with the render detail's amplitude taken at the vertex rather than at each neighbor (the octaves' own gradient is kept, the amplitude's left out). An even vertex also carries its parent surface's normal, two samples apart with the parent's octaves, and the shader mixes the vertex's own normal with the normalized sum of its two morph sources' parent normals by the same morph as the position, so a leaf at morph 0 shades as its coarser neighbor does along their seam. Both are octahedral with 12 bits a coordinate (0.06° at worst), the own normal and the parent's first coordinate's low byte in word 10, the rest in word 9's high half beside the canopy's edge, whose second pass now keeps that half (`CUT_NORMALS`, `cutGrid.ts`). The mesh kernel (levels 0 to 6 without edits) takes both from the pages' slopes, the parent's from the parent's page; the detail kernel computes them, and for a tile of level 1 to 6 with edits takes the parent's from the parent's page, without the edits; `buildTileMesh` is the CPU twin, within half a degree (`tests/gpu/detailKernel.test.ts`). The fragment stage exaggerates the interpolated normal as the heights are (its gradient scaled). The meshes of `?cdlod=0` keep their 17 floats (D-191) and make the smooth normal from their slope, without render detail or morph. **Options.** (a) As built. (b) The slope's normal everywhere: no bits, but the render detail's relief (2 to 23% of the slope at levels 7 to 9) missing from the shading of the soft ground that shows it, and a step at morph 0. (c) One normal without the parent's: half the bits, a shading step along every seam where a leaf meets a coarser one. (d) Normals from the vertex grid's own heights: no extra samples, but one-sided on a tile's edges and differing between neighbors. **Recommendation.** (a). Known gap: the tangents are the slope's, which skew near the cube's corners as the slope does. Closed by WP-2.42b (2026-12-03): the parent's normal of an edited tile of level 1 to 6 left its edits out; the detail kernel now extends the parent page's surface along its slope two samples each way and applies the edits there (the CPU twin alike). A GPU test with a broad terrace finds those parent normals at the 90th percentile 3.9° from the parent's own (43.6° without the edits); a road's own corridors turn a level-5 normal by 0.02°, since they reach under 100 m and level 5's samples lie 96 m apart, so the step it removes was faint indeed.

**Decision** (Niklas, 2026-12-03). (a), as recommended.

### D-227 · 2026-12-03 · superseded · What makes ground craggy

**Question.** P-029 asks for a cragginess from slope, the landform masks, lithology and cover; the terms and their weights are tuning the documents do not settle. **Today** (WP-2.42, `cragginess` and `CRAG` in `landShading.ts`) it is read at each face's center and is the largest of four terms times a softening: steep ground from tan 0.30 to 0.62 (about 17° to 32°), shifted 0.12 sooner on granite and 0.08 later on loess and till by the hardness; young ranges (crest age 0) from tan 0.22 to 0.45 at 0.85; layered dry rock from tan 0.20 to 0.45; glacial ground from tan 0.25 to 0.50 at 0.6. Snow (from 1 °C, full by −3 °C, holding to tan 0.55 to 1.0) softens by 0.85, grass on warm, wet ground (as the rock cover's vegetation, holding to tan 0.45 to 0.8) by 0.6, fields (farmable, settled, holding to tan 0.2 to 0.4) and the forest floor (holding to tan 0.6 to 1.0) fully. The rock's terms come from the landform masks' second word (layered rock, crest age, hardness), read back once per world from the synthesizer into an RGBA texture on the cube faces (`LandformTexture`); until it arrives every face counts as middling rock. The canopy shell (WP-2.42b) reads the same cragginess per vertex in its vertex stage (the rock texture and the habitability sampled there) and takes it at each face's center; over forest the forest floor softens it, so the shell is soft but on slopes over about 31° to 45°. **Options.** (a) As built. (b) Fewer terms: slope and hardness alone, so young ranges' moderate slopes go soft too (rounder young mountains, more of D-220's squares gone). (c) Snow craggy where it lies on rock (crisper snowfields, the per-face snow line of before). **Recommendation.** (a), judged in the renders of `tools/out/wp242/` and on the G14 at low sun.

**Superseded** by D-230 (Niklas, 2026-12-03): nothing is craggy; all ground is shaded smoothly, with smooth transitions.

### D-228 · 2026-12-03 · superseded · Three bands, and colors per face or per pixel

**Question.** P-029 asks for the blend "in a few steps (soft, rounded, faceted)" and for colors per face on rock and per pixel on soft ground; how many steps, where they switch and what a rounded face's colors are is open. **Today** (WP-2.42) the cragginess is cut into thirds, dithered by the face's jitter (half a third, `facetBand`): soft (the smooth normal), rounded (half way to the face's normal) and faceted (the face's). Rounded and faceted faces take their whole albedo at the face's center as before; soft faces take it per pixel with continuous detail noise, and there rock, snow and fields still switch crisply, along the low-frequency noise rather than the facets and undithered (with the facets off altogether they blend, as before). `CRAGS=0` in the render preview and _Facets on crags only_ in the debug panel facet every face as before. WP-2.42b (after the review of WP-2.42, 2026-12-03) carries the bands further. The canopy shell takes them: a soft face is lit by the ground's smooth normal tilted by the canopy's lumps (45 m) and takes its stand per pixel; the slope at a forest's edge leans at least half way to its face's normal (`edgeFacets` 0.5), so the edge keeps a lit and a shaded side; snow on a soft face lies in a pattern of crowns 40 m and 10 m across, white over the snow's share (a third on conifers) and dark green between, fading to the mean blend as the pattern shrinks under a few pixels, where the facets' speckle drew it before. On soft ground the crisp switches of rock, snow and the ice sheet's bed step through a ring of scree or thin snow about 5 m wide (sized from each decision's change per meter) ragged by 8 m noise near the camera, snow and ice darken by up to 12% in the hollows of drifts and gray by up to 14% on steeper ground, and their normal follows drifts 64, 16 and 4 m across within 8 km (`SOFT_EDGE`, `SNOW_DRIFTS` in `landShading.ts`; `softCover` 0 draws them as before). **Options.** (a) As built. (b) Two bands, soft and faceted. (c) A continuous blend by cragginess, no bands: every slope between shows half-lit facets. (d) Colors per face on faceted faces only, rounded ones per pixel. For WP-2.42b's parts: (e) the edge's ring of scree and thin snow, or a crisp edge as WP-2.42 drew it; (f) the crowns' snow pattern on the shell, or its mean blend everywhere (a gray-green carpet); (g) the forest edge at `edgeFacets` 0.5, or 0 (soft: the edge shades as the canopy's top and its steps show by their silhouette alone), or 1 (each step's own face, as before). **Recommendation.** (a): the bands keep a face's look one of three, so the change from soft to craggy follows facets as rock and snow did; (e), (f) and 0.5 for (g), judged on `tools/out/wp242b/`.

**Superseded** by D-230 (Niklas, 2026-12-03): nothing is craggy; all ground is shaded smoothly, with smooth transitions.

### D-229 · 2026-12-03 · holds · The walk's one crack pixel at a grazing silhouette

**Question.** WP-2.41c's benchmark found one pixel no tile covers on one frame of the walk (46 s, (528, 200)), and the target is none. **Finding** (WP-2.42). The frame rendered at four times the size (2,560 × 1,408, `CHECK_SCALE=4`) shows no crack pixel of 2.2 million that must show ground, where a gap even a quarter of a pixel wide would show as a line of them; and the pixel's own ray traced through the drawn leaves on the CPU (`CRACK_DEBUG=1`, `traceRay` in `tools/bench/imageChecks.ts`) runs 0.8 m over leaf 3/11/1257/288's surface and enters it at 372 m at a grazing angle of about half a degree, the near swell's crest, then stays under it. So the mesh has no hole there: at that pixel's center the rasterizer and the ray disagree about a triangle met edge on, one sample of measure near zero. **Options.** (a) The check stays strict and such a pixel is recorded when it appears. (b) The check passes single crack pixels whose ray meets the twin's surface within a degree of grazing, and reports them apart. (c) Draw the terrain double-sided again (the pre-pass and the ground cost more). **Recommendation.** (a); (b) if more of them appear.

**Decision** (Niklas, 2026-12-03). (a), as recommended.

### D-230 · 2026-12-03 · holds · Smooth shading everywhere, with smooth transitions

**Decision** (Niklas, 2026-12-03, after WP-2.42 and 2.42b). "I have decided that the smooth terrain is better than a mix. The smooth transition is superior to the dithered one with whole triangles with different colors (it also looks weird when the LOD changes and the distribution of white and rock changes). The smooth transitions look awesome. … We will go for full smooth shading everywhere. It comes at the cost of the sharp facets for craggy rocks, but that is okay. I also hope this can address the mix of variable-color triangles on rock faces; it would smooth them out and make them look more natural." And: "Making tree canopies smooth makes sense; they should be as smooth as possible. But of course they will only show at a distance. When walking, we need individual trees."

So: every terrain face takes the smooth normal (D-226); there are no cragginess bands and no faceted ground; the cover (rock, snow, grass, fields, ice) is chosen and blended per pixel with smooth transitions, never per face or by dithered triangles, so a level-of-detail change does not reshuffle it; rock faces lose their per-face color speckle; the canopy shell shades as smoothly as it can, and individual trees stay near the camera. Supersedes D-227 and D-228 and P-029's option 4; the style guide's _hard geometry_ principle and _Facets by design_ rule go. Built as WP-2.42c. Models (buildings, props, trees, figures) keep their flat-shaded, toy-like faces; this decision is about the ground.
**In part superseded 2026-12-05 by D-286:** the clause on models; models take smooth normals and painted materials. The rest, on the ground, holds.

### D-231 · 2026-12-03 · holds · An interesting landscape as a rule

**Decision** (Niklas, 2026-12-03). "General for terrain: do whatever to make the landscape _interesting_. Flat steppes are fine in a few places", but as a matter of rule the land should be interesting: interest, and a dramatic and epic feeling, everywhere a player travels. Flat land is the exception that gives contrast (floodplains, deltas, a few steppes and basin cores), not the default. Every terrain package from here on is judged against it, and the lowland tuning (D-221) leans toward more relief and more variety, never less.

### D-232 · 2026-12-03 · holds · How soft a cover's edge is

**Question.** D-230 asks for smooth transitions between covers (rock, snow, ice, fields), and Niklas liked WP-2.42b's soft blobs with a pale ring; how wide the ring and the blur are, and how they hold with distance, is tuning the documents do not settle. **Today** (WP-2.42c, `softEdge` and `SOFT_EDGE` in `landShading.ts`) every pixel computes each cover's decision (the slope and noise for rock, the temperature, slope and moisture for snow) and steps it through a ring of thin cover (half for snow, scree for rock) below the threshold, each step blurred. Sizes are in meters on the ground, from the decision's change per meter (`fwidth` of the decision over the pixel's footprint): the ring is 5 m wide, no wider than a quarter of the decision's range, and on the open ground only (the canopy's snow takes no ring); each step is blurred over 0.8 m or three quarters of a pixel, whichever is wider, at most half the decision's range; near the camera (pixels under 4 m) noise of 8 m rags the edge by up to 2.5 m. From afar the ring shrinks under a pixel and the edge becomes a soft step of about a pixel, so a change of level, which moves the decision only as far as the surface moves, does not reshuffle the cover. Fields fade in over the farmland's own edge (`smoothstep` 0.35 to 0.65 of the farm decision). `OFF=edges` in the benchmark (`?benchOff=edges`) draws plain blurred steps without ring, rag or tone. **Options.** (a) As built. (b) A wider blur (2 m, a pixel and a half) for a softer, blurrier edge. (c) No ring: a plain soft step. **Recommendation.** (a): it keeps the look Niklas liked near the camera and holds from afar without shimmer.

**Decision** (Niklas, 2026-12-03). (a), as built.

### D-233 · 2026-12-03 · holds · Snow on the canopy from afar

**Question.** WP-2.42b laid snow on the canopy shell in a pattern of crowns 40 m and 10 m across, which Niklas found read as a dappled patchwork from afar (2026-12-03). What should a snowy forest look like at a distance? **Today** (WP-2.42c, `CANOPY_SNOW` in `canopyShell.ts`) the crowns hold a share of the ground's smooth snow cover: 45% on broadleaf in leaf, 20% on conifers, less as the lumpy canopy normal tilts (none past about 53°), none on leafless twigs, which show the ground's snow through them. From afar that share is an even frost blended into the canopy's green; within a few hundred meters, while a pixel is under one to three meters, it gathers on crowns 6 m across (white tops, green between, softened over a quarter of the noise's range), fading to the even frost as they shrink. Nothing larger than a crown makes a pattern. A first tuning at 60% and 35% (the brief's) drew seed 1983's mixed forests as an even mid-gray barely darker than the open snow, which read as a gray plain rather than snowy woods; at 45% and 20% they stay dark against the fields. **Options.** (a) As built. (b) More snow on the crowns (60% broadleaf, 35% conifers): a paler forest. (c) A fine stipple that persists further out (crowns of 12 to 20 m), for texture from afar, at the risk of WP-2.42b's pattern. **Recommendation.** (a); (c) only if Niklas finds the far forest too plain.

**Decision** (Niklas, 2026-12-03). (a), as built.

### D-234 · 2026-12-03 · holds · What varies a rock face's color

**Question.** Rock faces took one of three shades per face, which Niklas called "a mix of variable-color triangles" (D-230); with per-face color gone, what should vary rock? **Today** (WP-2.42c) rock takes the land's smooth detail noise (cells of 256, 64 and 16 m, each fading out under a few pixels, in world space so it does not move with the level of detail) at twice the open ground's weight: up to about ±25% of its tone, against ±12% elsewhere; layered dry rock keeps its strata (75 m) and rock by lithology its color. **Options.** (a) As built. (b) Strata-like streaks in all rock, bands along the slope's contour a few meters apart, for a more rocky look near the camera. (c) Leave rock's finer look to P-033's ground textures. **Recommendation.** (a) now, and (c): the ground near the walker is P-033's question.

**Decision** (Niklas, 2026-12-03). (a), as built.

### D-235 · 2026-12-03 · holds · The faint lines on soft ground: the climate filtered in the shader

**Question.** Niklas's screenshot of 2026-12-03 shows faint parallel lines across soft snow and grass. **Finding** (WP-2.42c). They lie on the ground (they converge toward a point above the image), about 24 m apart where the climate texture's texel is about 6 km (128 per face edge), which is a texel's 1/256: the GPU's texture unit filters with 8-bit sub-texel weights, so the bilinearly filtered climate climbs in steps of 1/256 of a texel, and WP-2.42b's soft edges, sized from each decision's own derivative (D-232), pick out each step: across a step the derivative of anything computed from the climate jumps for one pixel, so the ring and blur sized from it jump too, and a thin pale line about a pixel wide draws along the step, every 24 m. The lines in the screenshot lie on bare rock and the ice's bed beside snow, where the climate decides the covers, and not on full snow. Emulating the 8-bit weights on lavapipe, whose filter is exact, changed the renders only along snowy ridges and drew no line in the views tried, so the cause is the most likely one rather than reproduced. **Today** the terrain's fragment stage filters the climate itself, four fetches at texel centers weighted at full precision (`ClimateTexture.sampleFine`), as `sampleAt` does on the CPU (`tests/gpu/climateTexture.test.ts`); everything else keeps the hardware filter, the canopy shell's snow included, whose blend is wide (a smoothstep over 0.4 of the snow decision) and turns a step into nothing visible. **Options.** (a) As built: three more fetches per pixel. (b) The hardware filter, with the soft edges' widths kept from the step (a blur of at least a step), which would bring back a blur of 20 m or more at the snow line. (c) A finer or float32 climate texture, which does not change the weights. **Recommendation.** (a); Niklas checks his screenshot's place on the G14 after the merge.

**Decision** (Niklas, 2026-12-03). (a), as built.

### D-237 · 2026-12-03 · holds · The painted kit: its materials, size and memory

**Question.** P-033's option 4 (Niklas, 2026-12-03) paints the ground's textures in code; how many materials, how large, and at what cost at startup and in memory, the documents do not settle (P-033 estimated 16 to 32 MB for eight to twelve materials). **Today** (WP-2.43a, `src/workers/paintKit.ts`) eleven materials (grass, dirt, sand, granite, sandstone, snow, ice, the forest floor, a green crop, stubble, plowed earth), each a tile of 512 × 512 texels that repeats every 4 m (grass, dirt, the forest floor, fields: 0.8 cm a texel) or 8 m (sand, rock, snow, ice: 1.6 cm), in two texture arrays with mipmaps: albedo and relief in RGBA8, the relief's gradient in RG8, 22.0 MiB on the GPU. The kit is painted from its own seed (`PAINT_SEED`), the same in every world, in a worker at startup (about 2 s on one thread of the cloud machine's CPU; the world view draws without paint until it arrives) and in process in Node. **Options.** (a) As built. (b) 256 × 256 texels (5.5 MiB, a quarter of the time), softer near the feet. (c) 1024 × 1024 (88 MiB, four times the time) for crisper strokes at the feet. (d) A material per lithology (schist, shale, limestone, basalt, ash) beside granite and sandstone, 2 MiB each. **Recommendation.** (a); (d) once the shader is given the lithology (D-238).

**Decision** (Niklas, 2026-12-03). As recommended, "for now".

### D-238 · 2026-12-03 · holds · Which material a pixel wears

**Question.** The materials have to be chosen per pixel from what the ground shader knows. **Today** (WP-2.43b, `paintWeights` in `paintedGround.ts`) the weights come from the covers WP-2.42c already decides: snow is snow, the ice sheet's bare ice is ice, rock is sandstone where the shader's dry, layered rock split says so (dry climates) and granite elsewhere, the canopy's floor is the forest floor, fields are crop, stubble or plowed earth by their crop and pasture is grass, open ground is grass where the ground's own color is green and else bare: sand in deserts (aridity over 0.45 to 0.75) and on beaches (within 40 to 150 m of the coast and under 3 to 10 m of height), dirt elsewhere. A dirt or gravel road takes the dirt, in towns too, and a road's grass verge and median the grass; setts keep their pattern; water, towns' own ground and faced banks take no paint; crops' rows fade where a pixel's long side spans 0.35 to 0.8 m, before they stripe. The two strongest weights blend by weight and relief. The shader has no lithology, so a schist or basalt face wears granite. **Options.** (a) As built. (b) The lithology per vertex (a few bits more per vertex, D-226) to choose rock by rock kind, with D-237's (d). (c) Sand by the soil texture where the climate texture carries one. **Recommendation.** (a) now; (b) when WP-2.15 or WP-2.32 next touches the vertex.

**Decision** (Niklas, 2026-12-03). As recommended, "for now".

### D-239 · 2026-12-03 · holds · How far the paint reaches

**Question.** The paint fades into today's colors "over a few hundred meters" (WP-2.43); where exactly? **Today** (`PAINT_RANGE`, `PAINT_PIXEL`) it fades out between 150 and 400 m from the camera and as a pixel's smaller extent on the ground grows from 0.3 to 1.2 m (so a camera higher than a few tens of meters sees little of it, and the 2 km views are unchanged); the fragment stage branches round it where it is off. **Options.** (a) As built. (b) Out to 800 m with a footprint of 2.5 m, for more texture under a low flight, at the cost of more pixels paying for it and a texture read by a tile of 4 m that turns to its mean beyond a few hundred meters anyway. (c) Shorter (to 250 m) for speed. **Recommendation.** (a).

**Decision** (Niklas, 2026-12-03). As recommended, "for now".

### D-240 · 2026-12-03 · holds · The paint's coordinates and projection

**Question.** The paint must stay put at planet scale and not stretch on cliffs. **Today** the coordinate is the camera-relative position plus the eye modulo 512 m, taken in float64 on the CPU each frame (`paintOrigin`); every tiling divides 512 m, so the wrap of the eye never shows, and a point keeps its texel to a hundredth of one (`tests/paintedGround.test.ts`). The projection is along the world's three axes, the two nearest the normal blended by the material's relief (so the seam between them runs along the paint's own shapes), the same on gentle and steep ground; ground lying between two axes (on level ground, at mid-latitudes along the planet's 45° lines) takes both projections, each stretched up to 1.4 times. Sandstone's beds follow the height on steep faces, so they lie level on every cliff; where the level axis changes from one of the plane's axes to the other, at the rare face turned 45° to both, its beds meet at a seam. The benchmark's pop check finds the paint sliding a little with the geomorph on the summit, since the morph moves the ground and the world-axis projection follows it sideways (P-017's appendix: up to 4,111 pixels changed in a frame against 592 without the paint; the selection's own pops the same). **Options.** (a) As built. (b) Planar along the local up on gentle ground, in a frame by cube face (the waves' `faceFrames`), with the world axes only on steep ground: no stretch on level ground, but a seam where two face frames meet and an extra branch. **Recommendation.** (a); (b) if the stretch or the slide reads on the G14.

**Decision** (Niklas, 2026-12-03). As recommended, "for now". The projection along the local up follows in WP-2.44.

### D-241 · 2026-12-03 · holds · Hiding the repeat

**Question.** A tile of 4 or 8 m repeats many times within the paint's range. **Today** each material whose look allows it is laid twice: the second tiling turned by the integer matrix [[2, 1], [−1, 2]] over four tiles (about 27° and 1.8 times larger, still periodic with 512 m), blended in by relief, so the shapes of one break up the grid of the other; ripples, rows and furrows keep one tiling and their order, and crops' rows run one of two ways by the field. The paint's albedo is soft (blotches several texels across) and fades with the pixel's footprint, so no repeat showed in the renders at walking height. **Options.** (a) As built. (b) Stochastic tiling (hexagonal tiles with random offsets, blended), which hides any repeat at three reads per tiling. (c) A low-frequency mask (64 m) that varies each material's strength. **Recommendation.** (a); (c) if Niklas sees a repeat in the browser.

**Decision** (Niklas, 2026-12-03). As recommended, "for now".

### D-244 · 2026-12-03 · holds · The paint's frame: along the local up

**Question** (WP-2.44, D-240's follow-up). D-240 laid the paint along the world's three axes: ground lying between two axes took both, each stretched up to 1.4 times, and a point the geomorph moved up or down slid across the paint, which the summit's pop check counted (4,111 pixels within a frame's morph against 592 before the paint). **Today** (WP-2.44) the paint lies in a frame whose third axis is the local up at the camera, carried from frame to frame by parallel transport (the least rotation from the last up to the new), pivoting on the ground under the eye, its origin kept modulo 512 m in float64 (`PaintFrame` in `src/render/world/terrain/paintedGround.ts`). Gentle ground takes the planar projection along that up, unstretched; steep ground the two of the frame's three projections nearest its normal, blended by relief as before; on the steep projections the vertical coordinate is the ground's own height over the eye's, so the rotating up never enters it and sandstone's beds stay level. Ground at the pivot's height keeps its texel to a hundredth of one as the walker moves; ground `h` m above or below it creeps by at most `h` times the angle travelled (a centimeter for 100 m of height over 1 km of travel), below what a pixel resolves at that range. After a jump of more than 20 km the frame starts afresh from east, north and up at the eye, the same for the same eye. **Options.** (a) As built. (b) D-240's world axes. (c) A frame fixed per tile or per cell of a lattice, blended at the seams: no creep, but a seam to hide in every cell. **Recommendation.** (a): no stretch, no slide with the geomorph, no seam; the creep stays below a pixel (`tests/paintedGround.test.ts`). The summit's pop check now finds the same pixels with the paint as without it (776 at most; P-017's appendix).

**Decision** (Niklas, 2026-12-04). (a), as recommended.

### D-245 · 2026-12-03 · holds · Organic cover edges

**Question** (WP-2.44). Niklas saw beaches edged in squares: the level-6 data holds a material per sample, 48 m apart, and the tiles of levels 7 to 12 took each vertex's from the nearest sample, so sand, open ground and farmland ended along straight lines and right angles 48 m long. **Today** (WP-2.44) two warps. (1) Below the finest bake: the vertex's position in the data's samples is moved by seeded value noise of three octaves (cells of 384, 96 and 24 m, together up to 1.45 samples) before the nearest sample is taken, in integers so the detail kernel and its CPU twin agree to the bit, a function of the vertex's place on its face so a vertex keeps its material at every level, faded to nothing at the face's edges (`src/render/common/terrain/organicEdge.ts`). The forest's density keeps the nearest sample, as the trees read it. (2) In the shader: the sand's decision (aridity, the shore's distance, the height over the sea) and the farmland's threshold take the detail noise (cells of 256, 64 and 16 m), so those edges wander further. Both are fixed on the ground and do not move with the camera. (3) The zones' palette shift, a step at every 1.5 km cell of the global grid that drew pale rectangles on a sandy island (the beach's oblique view), blends bilinearly between the four cells round a vertex, in both mesh kernels and the CPU twin alike (`zoneBlendOfSample` in `src/render/common/zoneLook.ts`). **Options.** (a) As built. (b) Interpolate the materials' weights between samples (smooth, but a blend over 48 m rather than an edge). (c) Bake the materials finer (memory). **Recommendation.** (a): the edge stays crisp, wanders at three scales, costs no memory and little time.

**Decision** (Niklas, 2026-12-04). As recommended.

### D-246 · 2026-12-03 · holds · The towns' own ground

**Question** (WP-2.44). WP-2.43 painted the towns' dirt lanes but left the rest of their own ground (yards, the strips beside the lanes) in flat planned colors, so a village lane had a hard edge against unpainted ground and a gray strip between its ruts. **Today** (WP-2.44) the towns' open ground wears the paint: yards, plots and the sides of lanes trodden dirt; gardens, greens, parks, churchyards and the band outside the blocks trodden grass; lanes and streets of earth the dirt, in the region's soil color; paved squares and setts keep their color and take no paint. The strip beside a lane is trodden grass (`0x8e9663`) instead of gray. **Options.** (a) As built: packed earth and trodden grass, setts left as they are. (b) Setts everywhere in towns (a city's look, wrong for a village). (c) All packed earth. **Recommendation.** (a): a village reads as lived-in ground continuous with the meadow; cities keep their paving.

**Decision** (Niklas, 2026-12-04). As recommended.

### D-247 · 2026-12-03 · holds · Snow on the ice sheet, bare ice and snow's shade

**Question** (WP-2.44). Niklas saw gray and cream "dirty" snow beside white snow in some ranges. Measured on seed 1983 (`COVER_DEBUG` in the render preview, `tools/out/wp244/debug/`): the cream was the ice sheet's bare bed in its biome color (pale blue, cream under a low warm sun after the tone map), shown because snow needed moisture and the ice sheet's interior is dry; the gray was rock on the ice sheet's slopes past 27°, bare for the same reason; the white was snow where the air was wet enough. Snow's own tone also grayed it by up to a third (detail noise ±10%, the drifts' hollows ±12%, steep ground −14%). **Today** (WP-2.44): (1) the ice sheet is snow (firn) however dry its air; (2) rock on the ice sheet starts at about 40° instead of 27°; (3) where the firn will not lie (the ice sheet's steeper slopes) the bare ice is its own material, glacier blue (`iceColor`, linear 0.36, 0.55, 0.68); (4) snow's tone varies by ±4%, the hollows by ±6% and steep ground by −5%, and its darkening tints blue-gray. Moraine has no cover of its own; the scree ring at rock's edge stands for it. **Options.** (a) As built. (b) Keep the bed's color and only whiten snow. (c) Bare ice wherever the ice sheet is dry (as before, but blue). **Recommendation.** (a): snow reads as clean snow wherever it lies, rock as rock, bare ice as ice.

**Decision** (Niklas, 2026-12-04). As recommended. "The dirty snow is gone. The blue edge to snow is interesting (ice); especially if it was a 'blue shadow' edge of the snow."

### D-248 · 2026-12-04 · holds · Snow's finer patches near the camera

**Question** (WP-2.45). Niklas found WP-2.44's snow blotches too large and asked for patches of a few meters to tens of meters, as in his photograph of a cirque, while the far view keeps its snowlines. **Today** (WP-2.45, `SNOW_FINE` in `landShading.ts`) the fragment's snow decision takes, within 3 km of the camera and fading out by 5.5 km, four finer terms where it is cold enough for snow: fine noise of 32, 16 and 8 m cells; small bare rocks (knobs, cells of 4 and 2 m) poking through the snow, rare on gentle ground and common on steep ground, gathered by noise of 64 m, drawn over the snow rather than cut from its decision, with edges softened over a few pixels (cut from the decision, their crisp edges drew rings of thin snow on bare rock and dashed slivers along the snow's edge); snow-dusted ledges along the contours on rock steeper than about 37°, every 17 and 45 m of height, wandering, broken along their length and gathered by noise of 64 m, each set drawn only while its spacing spans more than about twenty pixels (the 45 m set within about 2 km; spread thinner they read as scattered dashes, and a set every 5 m drew contour lines on the summit's rock), and strong enough to show only near the snowline; and the lee, slopes facing downwind of the climate's prevailing wind holding a little more snow and windward slopes a little less. Within that range the coarse noise of hundreds of meters counts 40% less. The steepness that sheds snow stays the smooth one of the coarse data: a blend toward the drawn mesh's own normal near the camera, tried so that a rib the mesh draws would shed its snow, made the cover change with the level of detail (a straight line across the snow where the finest level met the next, and the summit path's near snowfield bared). Each term fades where its cells span too few pixels, so a change of level of detail does not reshuffle the patches. Not used: the ground's curvature (from the mesh it would differ between neighboring tiles' levels and seam at their borders; the smooth normal's changes over a pixel are too noisy at this scale) and the paint's relief (it repeats every 8 m, so snow following it would repeat too). `OFF=snowPatches` (`?benchOff=snowPatches`) switches the finer terms off. **Options.** (a) As built. (b) Add curvature from a coarse, level-independent field (a second detail noise or the tile's data at level 9), a package of its own. (c) Fine noise only, no knobs or ledges. **Recommendation.** (a), with (b) considered when WP-2.15's micro-relief gives the rock its own shapes: the patches then follow real gullies and ribs rather than noise.

**Decision** (Niklas, 2026-12-04). As recommended. Snow that follows gullies and ribs, from a curvature that holds across the levels of detail, moves to WP-2.15.

### D-249 · 2026-12-04 · holds · Snow's depth as a drawn layer

**Question** (WP-2.45). Snow lay flat on the ground; Niklas asked for depth, drawn from the one height function's ground and never changing it (Rule 12). **Today** (`SNOW_DEPTH`, `LandShading.snowDepth`, `cutInputs` in `terrainInputs.ts`) the CDLOD terrain's shared vertex position node, used by the depth pre-pass and the shaded pass alike (D-236), raises the drawn surface along the local up where the vertex's own estimate of the coarse snow cover lies: 0.25 m on steep ground to 0.6 m on gentle ground, plus up to 0.5 m of the drifts' two coarser octaves on gentle ground, so at most about 1.1 m; at most 0.12 m where the snow does not last the year (the annual mean above 2 °C, full depth below −3 °C), so a lowland winter is a thin layer; none on settled land (habitability over 0.2 to 0.35) or within 2 m of a road's edge, full from 10 m; tapered in over the cover's edge, and faded out between 400 and 1,200 m from the camera. A shared vertex is lifted alike by every leaf (the lift is evaluated from the vertex's own data and, for the morph, from its parent's at the two source vertices, morphed as the heights are), so it opens no crack. The drawn surface's normal is not changed by the lift; the lip (D-250) shows the edge. The meshes of `?cdlod=0` take no depth. `OFF=snowDepth` (`?benchOff=snowDepth`) switches it off. **Options.** (a) As built. (b) Deeper drifts (up to 2 m) in hollows, which then hide more of the props and the walker's legs (D-251). (c) Depth only in the shading (no geometry). **Recommendation.** (a).

**Decision** (Niklas, 2026-12-04). As recommended.

### D-250 · 2026-12-04 · holds · The snow's lip and blue shadow

**Question** (WP-2.45). A snow edge on rock should show its thickness, and Niklas liked WP-2.44's ring of bare ice as a "blue shadow" edge. **Today** (`SNOW_LIP`, `LandShading.snowLip`) the fragment stage measures meters from the snow's edge by the decision's gradient on the surface (from screen derivatives) and tilts the normal over 0.9 m inside the edge as if the snow rose there by 0.2 m on steep ground to 0.55 m on gentle ground, rounded at the top, so the lip catches the light on its sunward side and darkens on the other; the lip's face takes a blue shade, and the ground within 2 m outside the edge a blue shadow (linear 0.5, 0.62, 0.9, at 70%). Each is drawn while it spans a few pixels, so within a few hundred meters, and only where the decision runs near its threshold and changes by less than about a third over a pixel: across a crisp step (a knob's edge) the distance estimate fails and would draw lips on bare rock or alias into dashes. The bare ice of D-247 stays as the ice sheet's material on its steeper slopes; the blue shadow is the snow's own and lies on every snow edge. **Options.** (a) As built. (b) The blue shadow only on the side away from the sun. (c) No shadow band, the lip alone. **Recommendation.** (a); (b) would be truer to light but needs the sun in the decision and changes as the day turns, and the band reads as the snow's edge from any side.

**Decision** (Niklas, 2026-12-04). As recommended.

### D-251 · 2026-12-04 · holds · The walker's feet in deep snow

**Question** (WP-2.45). The snow's depth is drawn and the ground does not move, so a walker, props and trees stand on the ground under the snow. **Today** the walker's feet sink into lasting snow by its depth, up to about 1.1 m on gentle ground in a high range and about 0.25 m on steep ground; in a lowland winter by at most 0.12 m, and not at all in towns and on roads. Trees and rocks near the tree line stand in the snow the same way. **Options.** (a) Accept the sinking: it reads as wading in deep snow, and the walker rarely walks in high snow yet. (b) Lift the walker onto the snow's drawn surface (the CPU would compute the same depth as the vertex stage: the climate, the habitability and the roads at the walker's feet). (c) Lift by half the depth, wading in snow. **Recommendation.** (a) for now, (c) with WP-2.24's movement tuning, where wading can also slow the walker.

**Decision** (Niklas, 2026-12-04). As recommended.

### D-252 · 2026-12-04 · holds · Painterly crowns: lumps, culling and the normal blend

**Question** (WP-2.46, P-034 option 2). How is a near tree's crown built so that it reads as a soft, rounded mass rather than faceted icospheres, within about 150 to 400 triangles? **Today** (`src/render/common/models/builder.ts`, `spec.ts`) a crown is three to seven `blob` parts marked `soft`, each a latitude-longitude sphere of 7 to 10 sides and 3 or 4 stacks with staggered rings and a jitter of 0.07, overlapping its neighbors. The builder (`shapeCrown`) drops every triangle whose three corners lie inside another soft lump, gives each vertex a smooth normal out from its own lump's center, blended by the spec's `crown.blend` (0.5 for every tree) into the normal out from the crown's center (the box round the kept soft vertices, as an ellipsoid), and writes per-vertex normals into the model (`na`, `nb`, `nc`), which the forest layer already draws. Soft parts take no ray-traced occlusion, only the ground's darkening toward their foot (0.7 at the ground to 1 at the ground reach): rays inside overlapping lumps darkened their seams into facets again. The silhouette stays polygonal at 7 to 10 sides, which shows on a crown that fills a quarter of the screen. **Options.** (a) As built. (b) Icosphere lumps subdivided once (80 triangles each), smoother silhouettes at about twice the triangles (600 to 900 per oak). (c) A higher blend (0.7) toward the crown's normal, so a crown reads more as one mass and less as lumps; (d) a lower one (0.3), lumpier. **Recommendation.** (a): the renders show the lumps and the mass at once; the silhouette's corners are the next thing to soften, by option 3's leaf cards along the rim rather than by more triangles.

**Decision** (Niklas, 2026-12-04). As recommended.

### D-253 · 2026-12-04 · holds · Color by value, and four new leaf colors

**Question** (WP-2.46). How does a crown's color run from a dark core to a light rim with the kit's few hues? **Today** a crown spec names three groups, `core`, its own leaf color and `rim` (`crown: {core, rim, blend}`). Each soft vertex gets a value, 0.65 of its distance out from the crown's center (a smooth step from 45% to 105% of the ellipsoid) and 0.35 of its normal's height, and its color is interpolated core → leaf → rim by that value, per vertex, smooth over the face. The palette (`palettes.ts`) gained `leaf-shade` (`#253C22`, the shrub's core), `leaf-birch-dark` (`#435F30`), `leaf-dry-dark` (`#585832`) and `leaf-dry-light` (`#7E7B46`), so the birch and the dry kinds (acacia, poplar in dry land) have a ramp; the broadleaf and oak use `leaf-dark`, `leaf`, `leaf-light`, the conifers `leaf-conifer-dark`, `leaf-conifer`, `leaf-conifer-light`. The seasons keep the value: `foliage()` multiplies its fall colors and its brown by the vertex's luminance against the model's mean crown luminance (`crownLuma`, clamped 0.35 to 1.8), so an autumn crown keeps its dark core and light rim. The far models carry the same groups and value. **Options.** (a) As built. (b) A wider ramp (darker core, lighter rim) for a stronger painterly read, at the risk of crowns that look lit from inside. (c) Value from the normal alone (a cheaper rule, but the core inside a crown then reads as flat). **Recommendation.** (a).

**Decision** (Niklas, 2026-12-04). As recommended.

### D-254 · 2026-12-04 · holds · Conifers as drooping skirts, trunks flared and bent

**Question** (WP-2.46). How do conifers and trunks lose the stereotypical cone and the straight pole? **Today** a new part, `skirt` (`center`, `radius`, `height`, `sides`, `droop`, `scallop`, `seed`), is a closed solid of revolution whose profile runs from the tier's tip out and down to its rim and curls back under by `droop`, its rim wavering by `scallop` from a seeded hash. The fir is four skirts (tops at 9.6, 12.8, 15.9 and 19 m, radii 4.9 to 1.7 m), each tier's own center for its normals 0.62 of its height under its top, so a tier's upper face is light and its lip dark; the pine is an umbrella of four flattened lumps. A new part, `trunk` (`from`, `to`, `radius`, `radius2`, `sides`, `segments`, `flare`, `bend`, `bendYaw`), is a tapered tube whose rings crowd toward the base, flared there by up to `1 + flare` over the first 2.6 m, bent along a sine toward `bendYaw`, with normals out from each ring's center; every tree's trunk and limbs use it, the bare winter models six limbs each. **Options.** (a) As built. (b) Five tiers on the fir for taller stands (another 80 triangles). (c) Skirts for the pine too, as a darker, narrower conifer. **Recommendation.** (a); (b) when the boreal forests' tallest firs are looked at in the taiga views of WP-2.16.

**Decision** (Niklas, 2026-12-04). As recommended.

### D-255 · 2026-12-04 · holds · Matching near trees, far models and the shell at the band's edge

**Question** (WP-2.46, D-233). Near trees, far models (350 m on) and the canopy shell must read as one forest at the near band's edge, 0.6 to 1.2 km out. With the far models' faceted faces, and the new crowns too, a forest edge seen against the sun from 300 m was a black row along the shell's green (the conifer view at 300 m before this package: 4,009 near-black pixels along the edge, (4, 7, 10) of 255 on average, against the shell's (39, 56, 44)), since the shell is lit with the ground's smooth normal, from above, and the trees show their shaded side. **Today** (`forestLayer.ts`): the far models keep their triangle counts and geometry, their crown part `soft`, so they take normals out from their center and color by value like the near crowns; from 250 m to 1.2 km the crowns' normals lean toward the tree's up, by up to 80% (`FAR_LIGHT`), so the edge is lit from above as the shell beside it is (the same view after: 2,144 such pixels, (9, 17, 17), and the trees' tops in the shell's green); and on every crown sunlight wraps past the terminator by half of N·L (`CROWN_WRAP` 0.5), so a broadleaf crown seen from its shaded side at walking height is dark green, not black. That was not enough for the conifers: a fir seen against the light stayed black, sRGB (3, 3, 4) across its crowns in the conifer view at walking height, as before the package. Sampled in the shader's terms, its albedo was right (half the broadleaf's green, as the palette has it) and the ground's darkening was 1; the faces turned from the sun at N·L −0.56 to −0.84 got no sunlight, the wrap reached none of them, and the sky's light, which this renderer keeps low against the sun, leaned away from them besides (`skyLean`). So a crown spec may name a `fill` (`crown.fill`, 0 to 1, default 0): the least share of sunlight on the crown's side turned from the sun, 0.775 of it on a vertical face, from 0.55 under the crown to 1 on top; the fir and pine take 0.8, their far models 0.45, since `FAR_LIGHT` already lights them from above. The broadleaves take none, and their renders are unchanged to the bit. The conifer view's shaded firs now lie at sRGB (23, 37, 25) to (44, 61, 43) from the 10th to the 90th percentile, median (33, 48, 34); the conifer view from 300 m has 1,174 pixels under the dark threshold along the edge, at (21, 35, 28), dark green against the shell's (39, 56, 44). The shell is unchanged. **Options.** (a) As built. (b) Lean the normals less (50%), keeping more of each tree's own shading at the edge. (b′) One fill for every kind instead of the conifers' own: tried at 0.4, it lifted the broadleaves' darkest undersides from (22, 35, 16) to (40, 57, 28) and still left the firs too dark. (c) Shade the shell with the crowns' wrap too, so a forested hillside away from the sun lightens a little like the trees. **Recommendation.** (a); (c) is worth a render at dusk, where the wrap matters most, in WP-2.16, when trees replace the near shell.

**Decision** (Niklas, 2026-12-04). As recommended.

### D-256 · 2026-12-04 · holds · The near trees' triangle budget and its cost

**Question** (WP-2.46). P-034 option 2 allows about 150 to 400 triangles per near tree. What do the near trees cost the walk, and is the budget right? **Today** the class budget of `tree` is 12 to 420 triangles (`MODEL_BUDGETS` in `spec.ts`, so the shrub and the dead tree may stay small and the oak has room). Near trees: oak 390 (70 before), broadleaf 281 (50), fir 336 (50), pine 259 (58), birch 219 (50), acacia 201 (44), poplar 199 (30), bare broadleaf and bare birch 170 each (50), dead tree 104 (26), shrub 82 (20); far models unchanged (oak, broadleaf, birch and pine 28, fir 18). On the walk path on lavapipe (P-017, appendix) the trees' triangles rose from about 0.12 M to 0.73 M per frame at the median (1.15 M at most, entering closed forest; the difference to a run with `OFF=trees`), the frame's from 1.00 to 1.71 M, and the GPU wait from 1,168 to 1,358 ms at the median (+16%; the trees' own share, against `OFF=trees` at 891 ms, from 277 to 467 ms); the draw calls (33) and GPU memory (83 MiB) did not change. The forest layer's main-thread section is the same (2.4 and 2.5 ms on average). **Options.** (a) As built, judged by the G14 run. (b) Lower the near distance from 350 to 250 m, which keeps about half the near trees' triangles off the frame (their count grows with the square of the distance), with the far models' swap nearer. (c) A middle model between near and far (60 to 100 triangles, the lumps with 6 sides and 3 stacks) from 150 to 350 m. **Recommendation.** (a) if the G14 holds 60 fps on the walk; otherwise (c), which keeps the look at walking distance and costs one more mesh per kind.

**Decision** (Niklas, 2026-12-04). As recommended.

### D-257 · 2026-12-04 · holds · The leafless forest's shell in winter

**Question** (WP-2.46). In the winter view (−30 °C on the broadleaf view's ground), the bare models stand in front of the canopy shell, which in a leafless stand draws twigs mixed with the ground's snow: from walking height a pale gray wall a few meters behind the edge trees, from 300 m a white plain with a brown fringe. The bare models are new (flared, bent, round-shaded) but the wall was there before this package and is as it was. **Today** the shell's leafless color is `twigs` (`canopyShell.ts`) mixed with the snow at 60% of H near the camera. **Options.** (a) Leave it to WP-2.16, where whole trees replace the near shell to about 1.5 km and the wall goes with it. (b) Sink the leafless shell to the ground within the near band, so bare trees stand on snow with nothing behind them. (c) Darken the leafless shell toward the bark's color so it reads as a mass of twigs rather than snow. **Recommendation.** (a), with (c) as a small change now if the wall bothers in play.

**Decision** (Niklas, 2026-12-04). As recommended.

### D-258 · 2026-12-04 · holds · The noise's lattice hash differs between GPUs

**Question** (WP-2.47). The CPU twin of the snow's depth (`snowDepthAt` in `src/render/world/terrain/snowDepth.ts`) must find the depth the vertex stage draws, and that depth reads the detail noise and the drifts, whose lattice hash is `fract(sin(dot(p, c)) · 43758.5453)` in float32 (`hash3` in `landShading.ts`). The dot's sum reaches about 33,000, where one unit in the last place is 0.004; the sine of that sum times 43,758 then moves the hash anywhere. So the hash depends on how a GPU's compiler rounds the dot: on 4,096 lattice points lavapipe sums y and z first and then x, each product rounded, and every other order, fused or not, misses a quarter to a third of the points. Another GPU (the G14's NVIDIA under Direct3D) may sum otherwise, and then it draws other patches of snow, rock edges, drifts and fields than lavapipe does from the same seed, and the twin misses its depth there. **Today** the twin sums as lavapipe does: on lavapipe it matches the vertex stage within 4 cm (tests/gpu/snowDepth.test.ts) and the drawn surface in a render within 5 cm. On a GPU that sums otherwise it can miss by the drifts' ±0.5 m on gentle snowfields, and by the whole depth near the snow line where the noise decides the cover, so a camera with a clearance of 0.2 m could still dip into the snow there. **Options.** (a) Keep the hash; the cameras keep the twin, and Niklas checks on the G14 whether a low free camera dips into snowfields. (b) Replace `hash3` with an integer hash (a PCG-style mix of the lattice point's bits), exact on every GPU and on the CPU: the twin becomes exact everywhere and every GPU draws the same patches; every noise-driven pattern (snow and rock patches, edges, drifts, the knobs and ledges) moves once to a new, statistically equal layout. (c) Keep the hash, and give the cameras the twin's bound over the noise: up to 0.5 m more clearance over gentle snowfields and full depth near the snow line, wherever the snow could lie. **Recommendation.** (b): one change makes the world look the same on every machine, as Rule 5 wants of the world itself, and makes the twin exact; its cost is one review of the patches' new layout in the renders.

**Decision** (Niklas, 2026-12-05). (b), the integer hash.

**Built** (2026-12-05, a follow-up to WP-2.47). `latticeHash` (`src/render/common/latticeHash.ts`) turns the lattice point's coordinates into signed 32-bit integers as WGSL converts a float, mixes them with PCG, `pcg(x + pcg(y + pcg(z)))`, and takes the top 24 bits as the fraction; its TSL twin `latticeHashNode` uses only integer multiplies, adds, shifts and xors. It replaces the sine hash in `landShading.ts` (the detail noise, the drifts, the snow's fine patches, knobs and ledges, the edges' rag, the glints, the strata's colors) and in `waterShading.ts` (the sea's patches and gusts), and the snow's CPU twin uses the same function. On lavapipe the GPU and the CPU agree bit for bit at 4,096 lattice points, negative ones and ones near the ends of the signed range included (`tests/gpu/latticeHash.test.ts`; beyond the signed range lavapipe does not saturate as WGSL says, so points there are not portable, and no noise lattice comes near it), and the twin matches the vertex stage within 4 µm, from 3.9 cm (`tests/gpu/snowDepth.test.ts` now asks for 0.1 mm). The patches moved once: in before and after renders of seed 1983 (`tools/out/d258-before/`, `tools/out/d258/`: WP-2.45's snow spots and ridges, WP-2.43's standing views, WP-2.47's low eye) the snow's share of each frame changes by at most 3.4 points (most views by under 1), the spread of brightness and the density of edges by at most 3%, with no stripes, larger blotches or lattice pattern in a close view looking down from 12 and 40 m. Left as they were, since no camera or twin reads them: the sine hashes of `roadShading.ts` (masonry, the rural speckle, the settlements' far lights, the far blocks' colors), `cityLayer.ts` (lit windows, far specks), the effects sandbox and `tools/clouds.preview.ts`; they may still differ between GPUs in which cell is lit or colored. No `GENERATOR_VERSION` change: the world's pipeline is untouched.

### D-259 · 2026-12-05 · holds · The glide's remaining cost, if the G14 still misses its budget

**Question** (WP-2.48). Niklas's run of WP-2.46 on the G14's NVIDIA GPU (2026-12-04) drew the glide at 27.9 ms of GPU time at the median and the gorge at 21.7 ms, against the summit's 5.8 and the walk's 10.1, nearly all of it in the scene pass. On lavapipe the ground was four fifths of the glide's frame and two thirds of the gorge's, and its light loop the largest term in it (46% and 16%): every dry pixel evaluated every light of its leaf's level-3 list, 26 on the glide and 18 on the gorge. WP-2.48 skips the lights a fragment lies beyond, exactly, so no pixel changes (P-017, appendix): on lavapipe the glide's pose fell by 37% and the gorge's by 11%. What the G14 gains is not measured. **Today** the loop is as WP-2.48 built it (`OFF=lightReach` runs it as before); what is left of the two paths' cost is the ground's shading per pixel, the same terms as on the summit (the land shading about a fifth), over a screen the glide fills with ground from 300 m. **Options.** (a) Nothing more until the G14's run of WP-2.48: the fix may be enough. (b) A far path for the ground: beyond a few kilometers, where a pixel is wider than the paint, the snow's fine patches, the drifts and the road profile ever draw, one branch on the distance skips their setup as well as their work (each fades out with distance today, but some of what feeds them, such as the paint's derivatives, is evaluated on every pixel), with renders to show the far ground unchanged. (c) Light lists at levels 5 and 7, so a deep leaf reads the few lights near it rather than its level-3 tile's 26 (fewer reads; a leaf's list would change where a pixel's footprint is wider than about 1.3 km near a low camera's horizon, so the far built-up patches could thin by a few levels there: a look change to check in renders). (d) The quality governor's render scale for a high camera. **Recommendation.** (a), then (b) if the glide stays above about 12 ms at the median on the G14, since it keeps the look by construction; (c) only if the G14's `OFF=lights` run shows the loop's remaining reads still cost more than a millisecond.

**Decision** (Niklas left the call to the agent, 2026-12-05). No further work now. The G14's run of WP-2.48 (P-017, appendix) draws the glide at 15.5 ms at the median (61 fps) and the gorge at 16.1 ms (59 fps), from 27.9 and 21.7; the summit and the walk are unchanged. Both paths hold 60 fps, which suffices for a high flight and a rim the player crosses rarely in phase 2. Options (b) and (c) stay on the known gaps for the performance package WP-2.19, where the remaining loop (2.7 ms on the glide) and the far ground's shading (4.9 ms) are measured again.

### D-260 · 2026-12-05 · holds · One record and one formula for every opening

**Question** (WP-2.35a). P-025 §1 sketches an `OpeningEdit` with a center, a tangent frame, half-extents across and along, a floor and a roof profile. What should the record be? **Today** (built): WP-2.2e's chord layout serves every kind (`src/world/edits/openings.ts`): two floor points, a half-width and a roof, two vec4 on the GPU. A roof over zero is an arched passage (a bore's mouth, a mouth in a slope), under zero a box (the walled cutting, an apron), and a chord that stands upright is a shaft, since the passage's test then becomes a cylinder. The kind lives only on the CPU, for the rules; an opening is closed on the GPU by a half-width of zero. **Options.** (a) As built. (b) P-025's frame record with the kind in the shader: a third vec4 per opening and a branch per kind. **Recommendation.** (a): the shader stays the one WP-2.2e tested, the GPU and the CPU agree on every kind (`tests/gpu/openingHole.test.ts`), and a cave's ragged mouth (WP-2.37) is a passage of a few chords.

**Decision** (Niklas, 2026-12-05). As recommended.

### D-261 · 2026-12-05 · holds · What the collar's rule measures

**Question** (WP-2.35a, D-110: an opening opens only where the drawn surface lies within the entrance's collar). Which error, and where? **Today** (built): at both ends of every chord into the hill and at its half-width either side of its middle, the drawn leaf's error, the larger of the fixed share of its spacing (5%) and its data's whole error (the worst gap against samples four times finer; the selection counts a twentieth of it, D-144), and while the leaf morphs, its parent's error in proportion to the morph left; the collar is 1.5 m (P-025). Only baked tiles (levels to 6) know their data's error; a finer leaf takes its nearest baked ancestor's, halved per level, as the selection does, except at the deepest level drawn (12), whose surface is the one the openings are cut against and counts the fixed share alone. On seed 1983 this opens a portal's bore from 30 m and mostly from 300 m, and keeps every portal and site closed at 3 km (`tools/out/wp235/`). Counting the finer levels' error as unknown (none) opened them at 3 km on 10 m facets; halving down to level 12 too kept the portals closed even at 30 m. The walled cuttings are exempt: they are open to the sky, and they open while their portal is drawn, as WP-2.2e built them for the 24 m facets. A portal or a site whose opening the rule keeps closed shows a dark recess behind its face. **Options.** (a) As built. (b) A distance from the camera instead: simpler, but blind to rough ground. (c) No collar rule: open wherever plugged, as WP-2.2e did within the lists' reach. **Recommendation.** (a); judge it in the browser at the portals Niklas found wanting at WP-2.2e: a portal that flips between its recess and its bore as the camera moves would want hysteresis (open at 1.5 m, close at 2 m).

**Decision** (Niklas, 2026-12-05). As recommended. Niklas saw a few tunnels lie so close to the surface that they come and go (P-036, option 4).

### D-262 · 2026-12-05 · holds · The openings' bareness, and where the tunnel records live

**Question** (WP-2.35a). P-025 §1 has `TerrainEdits.cover(dir)` return full bareness inside an opening, so trees, cover and props keep off it as they keep off roads. **Today** the tunnel records are built in the renderer (`src/render/world/infra/tunnelRecords.ts`, pure but under `render`), so `terrainEditsFor` in the world layer cannot see the mouths; trees, cover and buildings keep off portals by the infrastructure's clearings (7 m round the walls, 16 m over the headwall), and `InfraScene.addSites` adds the same clearings round a site. `TerrainEdits.cover` is unchanged. **Recommendation.** Keep the clearings now; WP-2.35b must move the tunnel records' pure part into `src/world/` anyway (the layered ground reads the tunnels' floors under Rule 6), and with it the openings join `TerrainEdits`, for its cover and its ground queries.

**Decision** (Niklas, 2026-12-05). As recommended.

### D-263 · 2026-12-05 · holds · Sample sites and their plain throats until the caves

**Question** (WP-2.35a). Nothing in the world makes a mouth in a slope or a shaft before the natural caves (WP-2.37) and the underground sites of phase 4. How are those kinds shown now? **Today** (built): the render preview places one of each on the drawn ground (`VIEWS=sites`), and each is plugged by a plain throat (a closed sleeve, or a ring wall, of dark rock, `openingKit.ts`) with no entrance model; the app places none. **Options.** (a) As built, the entrance kits (a ragged rock arch, a rim of fallen blocks) with WP-2.37. (b) A dev switch in the app (`?sites=`) to walk up to samples now. **Recommendation.** (a): the samples exist to test the mask; the first real ones come with the caves.

### D-264 · 2026-12-05 · holds · The layered ground's surfaces, and which openings it counts

**Question** (WP-2.35b, D-111). P-025 §3 sketches the layers (the terrain outside open openings, a tunnel's floor, its crown) and the three queries. What does each column hold, which openings count, and how far does a body keep off a wall? **Today** (built, `src/world/edits/ground.ts`): a column's surfaces are the terrain, unless its point lies inside an opening; a bore's floor at its design elevation within its half-width between its portal faces, roofed by its profile, and past each face the paved apron (0.05 m over the floor) open to the sky; and a walled cutting's paving between its walls, open to the sky, with each wall a column whose top is its only surface. The floor is the highest surface at or under the feet plus a reach (the controller's step), none in the rock; the ceiling over a floor the lowest of its own and any surface above it. **Every opening counts as open**: the headless game cannot see what the renderer draws, and within a walker's reach a portal's bore is drawn and its leaves are the finest, so the renderer opens them too (D-261). A body's center keeps **0.3 m** off a bore's and a cutting's walls (the walker's radius), the chase camera's eye **0.35 m** (beyond its near plane, 0.3 m); the body is **1.8 m** tall. The openings and the tunnels' interiors ride on `TerrainEdits` (`terrainEditsFor`'s `interiors`), for the ground queries only: `TerrainEdits.cover` is unchanged, and trees, cover and buildings keep off the portals by the infrastructure's clearings as before (D-262), so nothing drawn changes and the world's output is the same (no `GENERATOR_VERSION` change). **Options.** (a) As built. (b) The game reads the renderer's open state, so a walker cannot enter a mouth the renderer shows closed (a recess): only possible at a distance where no walker stands. (c) `cover` from the openings as well: the same bareness the clearings give, with a second path for it. **Recommendation.** (a); take up (c) when the natural caves (WP-2.37) bring openings that have no clearing of their own.

**Decision** (Niklas, 2026-12-05). As recommended.

### D-265 · 2026-12-05 · holds · A bore holds its void where the drawn ground dips into it

**Question** (WP-2.35b). Where a tunnel lies so close to the surface that the drawn ground dips under its crown (P-036, option 4: "a few places where the tunnel is too close to the surface so it comes and goes"), the terrain is drawn inside the bore with no opening there. Is it a floor and a ceiling for a body in the bore? Seed 1983's longest tunnel (3,915 m) has two such stretches, 90 m at 271 to 361 m from its start and 20 m at 1,411 to 1,431 m (`tools/tunnelWalk.preview.ts`); counting the terrain there stopped the walk at 305 m, the ground under the crown and above the head. **Today** (built): a bore holds its void: terrain inside its profile (from a meter under its floor to 0.3 m over its arch, the openings' own margins) is neither floor nor ceiling, so a body walks on through, and over the bore there is open air where the ground lies under the crown. The drawn ground is still seen crossing the bore there, and a body on that ground next to the bore drops into it. **Options.** (a) As built. (b) The terrain as drawn: the tunnel is blocked where its cover fails, and a road tunnel is not walkable end to end. (c) Open the terrain there (openings along every stretch whose cover fails): a renderer change, and P-036 option 4's territory. **Recommendation.** (a) until P-036 option 4 keeps a minimum of rock over every crown (a tunnel that would surface becomes a cutting there), which removes the case.

**Decision** (Niklas, 2026-12-05). As recommended.

### D-266 · 2026-12-05 · holds · How the daylight inside a bore is made

**Question** (WP-2.36a, D-114). P-025 §5 has daylight enter only through the entrances, as baked portal light and bounce scaled by the outdoor light at the mouth, and as sun through a mouth. How is each term made, and how bright is it? **Today** (built, `src/render/world/infra/tunnelLight.ts`, `tunnelLayer.ts`): when a chunk is built, each vertex within 160 m of a face bakes, for each mouth, its form factor to the opening (the bore's profile at the face, by Lambert's formula for a polygon, clipped to the vertex's hemisphere), the share of the opening it sees past the bore's own walls (straight lines to four points of the opening tested against the profile, with 0.9 m of grace for the rough rock, so a bend hides a mouth), and a bounce exp(−d / λ) over the path distance d to the face, λ twice the half-width. At draw time both multiply the light on level ground outside the mouth (the world's own diffuse term there, sky and sun with their shadows), times an aperture of 0.6 for the opening's mix of sky and lit ground; the bounce counts at 0.5 of the opening. A fragment whose ray toward the sun leaves by the opening (in the face's frame, under the arch) takes the sunlight at the mouth, by the share of the opening its vertex sees. Over the first 1.5 m in from a face, a surface hands over from the world's light to the bore's, so the faces and the cutting outside draw exactly as before. No sky light and no terrain shadow inside. **Options.** (a) As built. (b) A brighter carry: aperture and bounce at 1 (the walls near a mouth as bright as the ground outside them, which reads flat once the exposure rises). (c) A dimmer carry, the bounce at 0.3: the bore goes dark within about 15 m of the mouth. (d) The bounce by a second bake pass (vertex to vertex) instead of a falloff: truer round a bend, slower to build. **Recommendation.** (a), judged from the walk's renders and in the browser: the carry reads as daylight within some 20 m of the mouth, cool at noon and blue in the twilight, and the torches take over beyond it.

**Decision** (Niklas, 2026-12-05). As recommended.

### D-267 · 2026-12-05 · holds · The exposure's adaptation by enclosure

**Question** (WP-2.36a, D-114, P-025 §5: about +3 stops at full enclosure, a second or two to adapt). How far, how fast, and does it vary with the time of day? **Today** (built, `worldScene.ts`): the enclosure is 0 outside a bore and rises with the smoothstep to 1 at 6 m in from the nearer face (15 m left a band a few meters deep inside each mouth that was darker than both the cutting and the deep bore) (the camera's place along the bore, `tunnelPlace`); the exposure rises by 3 stops times the enclosure, eased with a time constant of 1.5 s going in and 0.4 s coming out, and snapped on a cut (a jump of the camera, the render preview's frames). The same 3 stops at noon, dusk and night: at night the bore's torches carry it and the mouth reads dark. **Options.** (a) As built. (b) Fewer stops by night (the eye adapted to the dark already), e.g. 3 stops by day falling to 1 when the sun is down, with the indoor torches raised by night to match (D-268 b). (c) More stops (+4) and the torches dimmer still, for a stronger sense of passing from bright to dim. **Recommendation.** (a); try (b) in the browser if the bore at night looks dead from its cutting.

**Decision** (Niklas, 2026-12-05). As recommended.

### D-268 · 2026-12-05 · holds · The torches set for the indoor exposure

**Question** (`TODO.md`'s known gap, Niklas 2026-11-30: tunnel interiors too bright in places; P-025 §5 bakes the torches). How bright are the torches once the exposure rises inside? **Today** (built): under the rock, a torch's light on a wall facing it at a meter is 0.45 (WP-2.2e had 5, set for the outdoor exposure), falling to a quarter at 3.2 m as before; the floor of light between torches 0.004 (was 0.03); the flames in the bore burn at 1.6 (were 3.5), so the bloom still takes them. Under the open sky (a portal's face, its cutting) the torches keep WP-2.2e's levels, 5, 0.03 and 3.5 for the portals' flames, handing over to the indoor ones over the first 1.5 m in, so every outdoor view draws as before (the pixel diff). The torches stay computed per fragment from the bore's torch layout, as WP-2.2e built them, not baked: their layout is analytic and their cost small. Seen from the cutting, at the outdoor exposure, the bore is darker than before, by day and at night (the walk's renders at −7 m): by day that is the eye not yet adapted, at night the torch-lit bore no longer glows from the road. The sample sites' throats keep WP-2.35a's floor of light (`openingLayer.ts`). **Options.** (a) As built. (b) At night, fewer stops of adaptation (D-267 b) and the indoor torches brighter to match, so the bore glows from the road at night as before. (c) One torch level inside and out, the indoor one: the cuttings and the faces darker at dusk and night than WP-2.2e drew them (the first try; it failed the outdoor pixel diff). (d) Bake the torches per vertex, as P-025 §5 says: cheaper per fragment, coarser pools on the bore's facets. **Recommendation.** (a); judge the night from the road in the browser, and take up (b) if the mouth looks dead.

**Decision** (Niklas, 2026-12-05). As recommended.

### D-269 · 2026-12-05 · holds · Fog, rain and wind kept out of a bore

**Question** (WP-2.36a, D-114: rain, fog and wind stay outside). How does each know the bore? **Today** (built, `src/render/world/infra/interiorAir.ts`): the tunnel layer sets up to 16 boxes of bore air round the camera (14 m pieces within 56 m along the bore, then 100 m pieces out to 456 m each way, each a chord of the line widened by its sag), as uniforms shared by the precipitation (a particle inside a box is not drawn) and the volumetrics (a pixel whose surface lies inside a box keeps its color: no fog, dust or rain shafts on the bore's walls, so they show only through a mouth). Wind on the effects (smoke, the torches' flames) falls to calm over the first 1.5 m in from a face, and the weather's sound falls to 15% at full enclosure. The bore's own aerial perspective, which WP-2.2e added to tint it seen from outside, drops out with the camera inside. Beyond 456 m along the bore, fog shows on its walls again (a far mouth is seldom in view so deep in). **Options.** (a) As built. (b) Boxes for the whole bore, coarser with distance (more uniforms, or a texture). (c) The volumetrics clipped by the depth to the nearer mouth along the view (the first try: it fogged the bore's walls beyond that depth). **Recommendation.** (a); WP-2.36b's dark clear and culling by portals draws the outdoors from inside only through a mouth, which leaves the boxes the rain's job alone.

**Decision** (Niklas, 2026-12-05). As recommended.

### D-270 · 2026-12-05 · holds · The walker in the tunnel's light

**Question** (WP-2.36a). A figure in a bore takes the world's light today: the sky's and the sun's, through the rock. How is it lit inside? **Today** (built, `IndoorLight` and `indoorModelMaterial` in `tunnelLayer.ts`): the figure's material takes, per frame, the light at its middle (1.1 m over its feet): the torches' light and the floor between them, its view of each mouth (`figurePortalLight`, the same bake as a vertex facing the mouth) times the outdoor light there, and a share of the world's light that falls from 1 to 0 over the first 1.5 m in from a face. One light per figure, uniform over the figure: it does not shade one side brighter than the other. Only the walker has it; buildings, props and other figures do not enter bores. **Options.** (a) As built. (b) A light per vertex of the figure (its normal facing the mouth or the torch): a richer shading for a cost per figure, worth it with the adventurers of phase 5. **Recommendation.** (a) now; (b) with the figures of phase 5.

**Decision** (Niklas, 2026-12-05). As recommended.

### D-271 · 2026-12-05 · holds · Cells and portals from inside a bore, and the dark clear

**Question** (WP-2.36b, P-025 §4 and §5). From inside a tunnel's bore, what of the outdoors is drawn, how is a mouth found to show, and what does the frame clear to? **Today** (built, `src/render/world/infra/portalCells.ts`, `TunnelLayer.cells`, `WorldScene.cull`): while the camera stands in a bore (between its faces, within its profile and half a meter), the bore's sections every 4 m, each a box across the line (the profile's width and crown grown by a meter for the rough rock, 2.5 m within 12 m of a face for the portal's lining, half a meter under the floor), are projected from the eye toward each face, clipped to the half-space in front of it, and the running intersection of their screen rectangles (padded by 2 pixels) is what is left of that mouth; sections within a meter of the eye are skipped. A ray that leaves by a mouth crosses every section on the way, so the rectangle never cuts what could show (conservative: it is often larger). While no mouth shows, the frame leaves out the terrain, trees, cover, props, buildings, settlements, bridges, the openings' sample throats, the cloud shell, the precipitation and lightning overlay and the volumetric stage, the chunks of the camera's bore beyond the last section seen, and every other tunnel; it keeps the bore, its torches, the figures and the effects. Where a mouth shows, the outdoors is drawn whole, as before. Behind the scene the frame clears to the rock's dark color under the torches' floor of light (linear 0.0006, 0.0004, 0.0003) instead of the sky, but within the mouths' rectangles, where the sky is drawn as before; while no mouth shows, the sky's shader does no work. The drawn ground that dips through a shallow bore (D-265) is not drawn from inside while no mouth shows. **Options.** (a) As built. (b) Where a mouth shows, also clip the outdoors to its rectangle: cull trees, buildings and tiles against the narrower frustum and march the volumetrics only within it (a view back to a mouth costs what an outdoor view costs today). (c) Portals between the bore's own chunks only (no outdoors cell): every outdoor layer drawn always, the clear alone. **Recommendation.** (a); (b) when a frame looking at a mouth from inside matters on the G14 (it costs today what the walk costs).

**Decision** (Niklas, 2026-12-05). As built, (a).

## Decisions on P-037, the painted saga

### D-286 · 2026-12-05 · holds · The painted saga; the faceted look retired

**Decision** (Niklas, 2026-12-05, revising P-037). "Wanderglobe looks like a painted saga: sturdy, simple forms, brush-textured materials, real light and deep atmosphere, with a colour script for every zone. The faceted look is retired." Painterliness lives in materials, light and fog, not in a screen-space filter; full-screen painterly filters such as Kuwahara are out (they smear structure, cost too much in the browser and shimmer under camera motion). References: "Remains" by Sophie Rose Stübinger, The Long Dark, Studio Ghibli backgrounds and the Hudson River School. The principles: brush-textured materials in world space (triplanar where needed) with color variation and gradients, soft shading ramps and smooth normals throughout; brushstrokes oriented by the terrain's slope and flow; one real sun with soft shading and long cast shadows; strong aerial perspective and a tinted height fog; grass and cover that take the ground's color, with upward normals on grass and flower cards and clumped, spherically shaded canopies; painted clouds within the existing cloud and weather system; a soft, warm full-screen glow tuned per zone; a color script per zone (a complementary pair, fog color, bloom strength, mood), modulated by time of day, weather and shards; characters, mobs and spell effects crisper and more saturated than the world. The third-person camera of D-028 holds. Supersedes D-028, D-230's clause on models, and P-037's first framing (realistic ground with painterly objects). `docs/design.md` Section 3 follows; `docs/visual-style.md` describes the code and changes with each package. P-037 holds the audit, the rules and the packages.

### D-287 · 2026-12-05 · holds · The ink outline

**Question.** Models carry an ink outline (`#1A1B1D`, 1.5 to 2 px, an inflated back-face hull; `outlineNormal` in `src/render/common/models/builder.ts`), on by default. Does the painted saga keep it? **Today.** On, switchable in the debug panel; terrain, trees and clouds unoutlined. **Options.** (a) Drop it on every world object; keep only a selection outline on a targeted figure, colored by its reaction. (b) Keep a thin outline tinted from each object's own dark tone. (c) Keep it as is. **Recommendation.** (a): a dark line stays dark through the deep air, so a house 3 km away would keep a black rim the haze has otherwise taken, and lines read as cel art, which Niklas set aside for painting. The selection outline serves tab-target readability (P-037, Readability). If WP-2.49's first version rendered treatments (B) and (C), they show the difference.

**Decision** (Niklas, 2026-12-05). (a): "Yes to drop ink outline." The ink hull goes from every world object with WP-2.55; a targeted figure takes the selection outline (WP-2.59).

### D-288 · 2026-12-05 · holds · Where the color script lives

**Question.** The brief says each zone brief from the director specifies the color script. The director comes in phase 4; the renderer may not import the game (Rule 6). Where do scripts live until then, and how do they reach the renderer? **Today.** `ZoneRecipe` in `src/world/zones.ts` stores a palette shift (applied per vertex), a haze tint and density, a sun warmth, a cloud regime and ambient particles (all but the shift unused). **Recommendation.** The world layer extends each zone's record with a default `ColorScript` derived deterministically from its recipe, climate and biome (P-037, The color script); the director's brief (P-007) may replace any field in phase 4; the app resolves the script at the camera (zone blend, time of day, weather, shards) and sets the renderer's uniforms. No `GENERATOR_VERSION` change unless the zones' records change shape in the stored world.

**Decision** (Niklas, 2026-12-05). As recommended: "color and atmosphere per zone for director." Each zone carries a color script with its air; the world layer supplies the defaults until phase 4, and the director sets color and atmosphere per zone in its brief from then on.

### D-289 · 2026-12-05 · holds · The budgets for 60 fps

**Question.** What may the painted saga cost? **Today.** On the G14's NVIDIA GPU at full screen (D-134): GPU p50 9.75 ms on the walk, 5.91 on the summit, 15.53 on the glide, 16.07 on the gorge (P-017's appendix, 2026-12-04 and 2026-12-05). **Recommendation.** A target of a GPU p50 of at most 14 ms and a p95 of at most 16.7 ms on every path at that reference, the saga's parts at most 3.5 ms net on the walk and the new `saga` path, split as in P-037's table; on the glide and the gorge the terrain brushwork pays for itself by retiring `detailNoise` and the painted kit's second layer; what still does not fit goes to the quality tiers, never to the look. 60 fps stays a goal (D-134).

**Decision** (Niklas, 2026-12-05). As recommended: "Sure, but we hope to have more headroom on gaming PCs." The budgets hold at the G14 reference; on a gaming PC the headroom above them goes to a higher quality tier (the object shadow map within 120 m, a denser grass carpet, longer tree ranges, the volumetrics at half resolution), chosen by the quality governor, never to a different look.

### D-290 · 2026-12-05 · holds · Film grain

**Question.** The final pass adds film grain (1.6% peak to peak in the shadows) and a dither of half an 8-bit step. Does grain belong in a painted world? **Recommendation.** Remove the grain, keep the dither: grain is a photographic artifact, and a screen-fixed texture slides over a world whose strokes are fixed to the ground. The dither stays, since it only prevents banding.

**Decision** (Niklas, 2026-12-05). As recommended: "Yes to remove film grain." The grain goes with WP-2.57; the dither stays.

### D-291 · 2026-12-05 · holds · WP-2.49's scope and the saga's packages in the run order

**Question.** WP-2.49 was a study of three object treatments and four grass treatments (P-037's first version); the direction is now decided. What does it become, and where do the new packages run? **Recommendation.** WP-2.49 becomes the benchmark scene and style frames (the `saga` stills and path, today's look measured, prototypes of terrain brushwork, the deep air and the glow behind switches), keeping its place after WP-2.36b. Then WP-2.51 (the painted light), WP-2.52 (the deep air), WP-2.53 (the brush kit and terrain brushwork), WP-2.57 (the color script), WP-2.58 (the soft glow), WP-2.54 (vegetation in the paint), WP-2.55 (painted objects) and WP-2.59 (readability), before WP-2.24; WP-2.56 (painted skies) right after WP-2.10. WP-2.33's grass carpet and WP-2.50's distant forest follow P-037's vegetation rules. If WP-2.49's first version is already under way on its branch, its renders and measurements carry over into the revised package.

**Decision** (Niklas, 2026-12-05). As recommended. WP-2.49 takes the revised scope; what its branch already built for the first version (the grass carpet's treatments, switches and sheets, `e3c94ed` on `claude/vigilant-bohr-26kl2c`) carries over into it and into WP-2.33. The run order: WP-2.49, WP-2.51, WP-2.52, WP-2.53, WP-2.57, WP-2.58, WP-2.54, WP-2.55, WP-2.59, then WP-2.24; WP-2.56 after WP-2.10.

### D-292 · 2026-12-05 · holds · The flow field for the brushwork

**Question.** Strokes on flats and valley floors follow the drainage. The drainage (priority flood, D8, flow accumulation) lives on the CPU on the global grid, about 1.5 km per cell; nothing of it reaches the terrain shader. Where does the flow come from? **Options.** (a) Upload the global grid's flow direction and accumulation once as a cube-face atlas (about 6 MB), read by the coarse octaves (64 m and up), bent toward the nearest river segment from the tile's existing segment lists; the fine octaves use the fall line, which is the flow at the scale of the tile's gullies. (b) The tile kernel bakes a local flow field per tile from its own heights: finer, but flow accumulation does not stop at a tile's edge, and it changes the tiles (`GENERATOR_VERSION`). **Recommendation.** (a): no change to the world's pipeline or its cache; (b) only if WP-2.53's stills show the valley floors' strokes too coarse.

**Decision** (Niklas, 2026-12-05). (a): "Yes, global drain gives brush strokes." The global grid's flow direction and accumulation reach the terrain shader as a cube-face atlas; no `GENERATOR_VERSION` change.

### D-293 · 2026-12-05 · holds · How strong the air is

**Question.** Since WP-2.9 clear air shows about a third of the consistent in-scatter while the path is thin (`aerialGain`, `CLEAR_AIR_HAZE` in `src/render/world/atmosphere/`), so the ground keeps its hue for some 20 km, "hard, saturated ground under a soft sky". The painted saga asks for strong aerial perspective, with distant ranges stepping down in value toward blue-gray. **Recommendation.** Keep today's third within the play field (about 1.5 km), so the ground a player walks and fights on keeps its colors; rise steeply toward the consistent amount between 1.5 and about 10 km; beyond, the consistent amount shifted toward the script's `far` color; each zone's script scales the middle and far parts (`air.aerial`). Judged on the benchmark's value-plane and play-field checks.

## Decisions on P-027, living adventurers

Niklas changed the design on 2026-12-01: the world is populated by simulated adventurers in one shared timeline, and the player controls adventurers of one faction. D-148 to D-156 record his decisions; P-027 (`docs/proposals/P-027-living-adventurers.md`) fills them in, and `docs/design.md` (version 0.2, Sections 1, 2, 6 to 8, 10 to 15, 17 and 18) carries them. No code changes with them.

**Decision** (Niklas, 2026-12-05). As recommended.

**Decision** (Niklas, 2026-12-05). "Haze depends on the zone; some have more, some less." The strength of the air is a field of each zone's color script (`air.aerial`, `air.fogDensity`, `air.fogHeight`), from crisp mountain air to hazy lowlands and marshes, set by the world's defaults and by the director's brief. The recommended curve is the default shape the script scales: the play field clearest, a steep rise through the middle ground, the far planes toward the `far` color; a hazier zone may reach into the play field, a clearer one keeps more of its colors in the distance.

### D-148 · 2026-12-01 · holds · A sixth pillar: a living world of adventurers

**Decision** (Niklas, 2026-12-01). The world is populated by many simulated adventurers who live their own lives in a single shared timeline. They level up, take quests, travel, fight, join factions and die; their deeds feed the history record and change the world. The player can create a new adventurer, take control of any existing adventurer of their faction, or jump between them at will, as in the jump-in model of the earlier project's air campaign. Uncontrolled adventurers continue on their own. **Consequences.** The pillars are six (D-027). Every character is an adventurer record, and the player is a controller attached to one (P-027, section 1); the save holds the population, which refines D-047 without changing it: a profile's world holds the characters, now the world's adventurers of the player's faction.

Narrowed by D-163 (2026-12-01): the player takes over heroes within reach, or persistent heroes anywhere.

### D-149 · 2026-12-01 · holds · One shared timeline; acceleration only in observer mode and passive travel

**Decision** (Niklas, 2026-12-01). One shared timeline. Time runs at normal speed while the player controls an adventurer. Time acceleration is allowed only in observer mode (no adventurer controlled) and during passive travel the player cannot steer (flight paths, ships, airships). The world simulation advances meanwhile, and the player arrives to news of what changed. **Consequences.** The shell's rates (1× to 256×, `TIME_RATES`) belong to observer mode; D-058's transitions for crossings may become accelerated passages; the arrival digest filters the news by subscription and relevance (P-027, section 3). What normal speed is stays open (D-159).

Extended by D-164 (2026-12-01): no offline simulation; in passive travel the player may also switch hero.

### D-150 · 2026-12-01 · holds · Ordinary quests repeat; world events are shared and permanent; the shards are a race

**Decision** (Niklas, 2026-12-01). Ordinary quests repeat for each adventurer, as in an MMO. World events (the shards of the sundered god, the fall of fortresses, wars) are shared and permanent. The shards form a race between adventurers and factions. **Consequences.** Quest state lives on the adventurer (D-036 gains a fourth, shared layer); ordinary camps respawn, and P-016's "a cleared camp stays cleared" holds only at world-event sites; world events change the world through the live history record and the graph's states (D-045's vocabulary, Rule 14), never by regenerating it. Who fights the final battle (D-031) is an open question of P-027.

Refined by D-210 (2026-12-02): a shard a rival claims is never lost for good; it moves to the rival's stronghold and becomes endgame content.

### D-151 · 2026-12-01 · holds · Two fidelity levels for adventurers, with promotion and demotion

**Decision** (Niklas, 2026-12-01). Adventurers far from the controlled adventurer or the camera run in a low-fidelity abstract simulation, with seeded rolls for travel, encounters, quest outcomes, loot and death. They become fully simulated on approach and drop back afterward without breaking consistency. **Consequences** (P-027, section 2). The abstract tier is a discrete-event simulation over the world graph in a worker, with a tracked sub-tier that gives nearby adventurers continuous positions; the full tier promotes at about 400 m and demotes beyond 600 m, never mid-fight. Abstract outcomes come from tables calibrated on headless full-tier fights (D-083). Its rolls draw from `rng(worldSeed, "adventurers").fork(id)`, so Rule 5's ban on `Math.random` extends to the adventurer simulation when its first package lands; whether the full tier's combat follows is open (P-027, question 7).

Narrowed by D-160 and D-161 (2026-12-01): the fidelity levels apply to individuals; everyone else is a count in the field.

### D-152 · 2026-12-01 · holds · Death: MMO rules under control, permadeath without, the desperate state between

**Decision** (Niklas, 2026-12-01). Controlled adventurers follow MMO rules: death, spirit form, corpse run, resurrection. Uncontrolled adventurers can die permanently. A lost fight in the abstract simulation first enters a timed desperate state that triggers notifications; if the player jumps in before it expires, the fight resolves at full fidelity under corpse-run rules; otherwise a roll decides survival or permadeath. **Consequences** (P-027, section 4). The window starts at 120 world seconds; only the player's faction gets it, at most three at once; a subscribed desperate state drops the observer clock to 1×; the roll may also end in capture, which makes a rescue quest. Under the tone rules a death leaves a marker (a pack, a spirit lantern), not a body.

Narrowed by D-161 and D-164 (2026-12-01): the desperate state belongs to persistent heroes of the player's faction; a hero the player leaves falls under these rules.

Refined by D-169 (2026-12-02): a grave and a prayer take the place of spirit form and the corpse run.

### D-153 · 2026-12-01 · holds · Three to five factions from cultures and religions; PvP; one faction per game

**Decision** (Niklas, 2026-12-01). Three to five factions, derived from the history simulation's cultures and religions, with sanctuaries in capitals and contested zones. Adventurers of hostile factions may fight (PvP). The player chooses one faction per game and can create or control only adventurers of that faction. **Consequences** (P-027, section 5). Phase 3 partitions the record's polities into blocs by affinity (faith, culture, alliances, wars), each holding at least 15% of the population and a cozy start; each faction needs its own start, which turns D-033's one start and D-034's bands from one start into questions for phase 4. Whether a player can ever switch factions is open (D-158).

Refined by D-205 and D-213 (2026-12-02): factions form round the shards; contested zones become borderlands at every faction border, with border keeps (D-214).

### D-154 · 2026-12-01 · superseded · A population of hundreds to thousands, replenished, with legacy

**Decision** (Niklas, 2026-12-01). The population is a few hundred to a few thousand adventurers, replenished as others die, with legacy through heirlooms, descendants and memorials where heroes fell. **Consequences** (P-027, sections 7 and 8). 1,000 alive by default, 300 to 3,000 by setting; no adventurer above about level 60 when a game begins; a warm-up of about a world month at world creation; arrivals at each faction's start; retirement into trainers and quest givers. Memorials are diorama kinds (D-070) placed at runtime from the live record, capped in density.

Superseded by D-160 (2026-12-01): the population is a field of counts, nominally thousands to millions, not a roster; legacy holds.

### D-155 · 2026-12-01 · holds · Search, browse, chronicles, timelines and subscriptions

**Decision** (Niklas, 2026-12-01). A search and browse interface over all adventurers, with filters for level, class, faction, region, current activity and status; each adventurer has a chronicle and a timeline of their life. The player subscribes to adventurers and to event types (in danger, leveled up, entered a dungeon, found a shard, died) and jumps in with one click. **Consequences** (P-027, sections 9 and 10). Chronicles come from a compact event log by folding, templates and a story sifter, without a language model (D-056); events of weight enter the history record. The interface waits for the game's interface (D-049, phase 5).

Narrowed by D-163 (2026-12-01): the search shows about 100 heroes at a time, within reach.

### D-156 · 2026-12-01 · holds · Multiplayer later means several humans in one simulation

**Decision** (Niklas, 2026-12-01). Design so that multiplayer later means several humans controlling adventurers in the same simulation. **Consequences** (P-027, section 11). Every adventurer has a controller slot (the simulation or a human); every change to the world is a command applied by one authority; the full tier is the union of every human's bubble; acceleration and pause need every human's agreement. Nothing of multiplayer is built now. Static hosting (D-008, Rule 8) has no server for signaling, an open question of P-027.

### D-157 · 2026-12-01 · holds · How the living adventurers spread across the roadmap

**Question.** The roadmap has ten phases in order (D-040), with packages numbered by phase. Where do P-027's eighteen packages go? **Today.** `docs/design.md`, Section 15, and `docs/build-order.md` carry the recommendation below as written on 2026-12-01; no package is numbered yet. **Options.** (a) Spread them across the phases they depend on, keeping the numbers: factions and the live record in phase 3; faction starts and contested zones in phase 4; the adventurers, their simulation, control, death, PvP and the roll in phase 5, renamed _Adventurers, character and combat_; quests for everyone and chronicles in phase 6; gear in the simulation and legacy in phase 7; passive travel in phase 8; world events and the shards race in phase 9; the long soak in phase 10. (b) A new phase for the population after phase 7, renumbering phases 8 to 10 and every reference to them. (c) As (a), but phase 5 split in two, character and combat first, the population second. **Recommendation.** (a): every package then follows the systems it needs, the numbers in the documents keep their meaning, and phase 5's size can be split when it opens, as any package is (CLAUDE.md, Development Process).

**Decision** (Niklas, 2026-12-01). Niklas accepted P-027, and with it (a). The revision (D-165) puts the population prototype first in phase 3, which makes P-027's packages twenty.

### D-158 · 2026-12-01 · open · Can a player switch factions?

**Question.** D-153 fixes one faction per game. Can a player ever leave it? **Today.** No code. **Options.** (a) Only by starting a new game; (b) a costly defection: a quest chain that moves the player and the controlled adventurer to another faction, with renown lost, the old faction hostile and its other adventurers out of reach; (c) one adventurer defects and leaves the player's control, joining the other side under the simulation. **Recommendation.** (a) in phase 5; let the simulation produce (c) among uncontrolled adventurers as a story; revisit (b) after playtests.

### D-159 · 2026-12-01 · open · What normal speed is

**Question.** D-149 runs time at normal speed while the player controls an adventurer. Is that one world second per real second, or a compressed day? **Today.** 1× is one world second per real second (`TIME_RATES`, `src/app/timeControls.ts`), so a world day lasts a real day. **Options.** (a) 1:1, as today: the population levels exactly as slowly as the player, and the world changes slowly unless the player observes at speed; (b) a compressed day, for instance four real hours to a world day (6×): an evening's play sees dusk and dawn, and the population's deaths, arrivals and progress show within a session. Movement and combat stay in real seconds either way; the population's rates (P-027, sections 4 and 7) scale with the choice. **Recommendation.** Prototype both in phase 5, with the abstract tier running, and decide on feel.

**Then asked** (D-160, 2026-12-01). The historian's tick over the population field depends on the same answer: at 1:1 a calendar season is about three months of real play. Recommendation: choose the tick with the speed, so a session of a few hours sees several ticks (about a world hour at 1:1, a few world hours at 6×), and let the historian summarize history by seasons over many ticks.

### D-160 · 2026-12-01 · holds · A two-tier population: the field

**Question.** D-154 set a population of a few hundred to a few thousand adventurers, each fully tracked. **Decision** (Niklas, 2026-12-01). Replace the roster with two tiers. The **population field**: each region cell holds aggregate counts of adventurers by level band, class, faction and current activity, and carries the world-level effects: the shards race, faction control, cleared monster camps, losses. The historian reads and writes it on a coarse tick (for example each season), so history keeps advancing while the player plays. Nominally the world holds thousands to millions of adventurers. Individuals are the second tier (D-161). **Consequences** (P-027, section 1). A cell is a zone (D-044), with stand-in cells until phase 4; counts are integers, so the field's cost does not grow with the population; ticks draw from `rng(worldSeed, "population-field")` with binomial draws that keep every flow balanced; the phase-3 history simulation keeps running during play on the tick (D-046 extended). P-027 recommends a total of about 2% of the world's people (about 35,000 on today's worlds). The tick's length depends on D-159. Legacy (heirlooms, descendants, memorials) holds from D-154.

### D-161 · 2026-12-01 · holds · Individuals on observation, with accounting, seen records and persistence

**Decision** (Niklas, 2026-12-01). Adventurers become individuals only when observed, through a search or an encounter in the world. Identity comes deterministically from the world seed, the region cell and an index, so the same search returns the same people. Instantiating a hero subtracts them from the field's counts and releasing them adds them back; samples never exceed what the field holds (if only three level-60 priests exist near the frost shard, a search returns three; scarcity is a feature). Every hero ever shown leaves a compact record (identity, level, place, time); a released hero who reappears is advanced abstractly from that snapshot, so they never regress or contradict what the player saw. Bookmarked, played and met heroes become persistent and fully tracked in the abstract simulation. Adventurers met in the world (at inns, on roads, in fights) come from the same sampler, so the people the player sees nearby are exactly those the search shows, and can be bookmarked. **Consequences** (P-027, sections 1 and 4). Identities hash the cell, the stratum (band, class, faction) and a slot; a seeded permutation per hour gives each slot an activity and a place; seen heroes come before fresh slots, and a projected death must claim an unnamed loss. "Met" means an interaction, not a sighting (P-027, question 8). The fidelity levels of D-151 apply to individuals, and the desperate state (D-152) to persistent heroes of the player's faction.

Refined by D-166 (2026-12-01): persistent heroes are the followed ones; playing or meeting a hero does not make them persistent by itself.

### D-162 · 2026-12-01 · holds · Backstories claim the record's unnamed deeds

**Decision** (Niklas, 2026-12-01). The historian records world deeds by unnamed adventurers (for example "an adventurer of the Ember Covenant slew the warlord of Kessmoor"). A newly instantiated hero may claim unclaimed deeds that fit their level, faction and region, so their past matches the chronicle without contradiction. **Consequences** (P-027, section 2). A deed keeps its time, cell, faction, level range and the number of adventurers it took, and takes at most that many claimants; claims are written into the deed and persist after release; a hero's claims never overlap in time at different places. Loss deeds take claims too, from projected deaths and from descendants claiming a fallen parent.

### D-163 · 2026-12-01 · holds · Search shows about 100 heroes and reaches 100 km

**Decision** (Niklas, 2026-12-01). The search shows up to about 100 heroes at a time. Unbookmarked results are released when the player moves on; refining the search samples new heroes to refill the list, within field limits. The search reaches only within 100 km of where the player last controlled an adventurer; bookmarked heroes can be taken over wherever they are. This gates the player to explored areas, and reach expands as heroes travel. High-level heroes with portal magic extend the player's reach to distant places. **Consequences** (P-027, section 10). D-148's takeover and D-155's search are bounded by reach; taking over a hero moves the reach's anchor; a portal-capable persistent hero adds a 100 km reach round each portal destination they know, in phase 8. Whether the anchor is the last place only or the union of places played, and who must hold the portal, are P-027's questions 4 and 11.

Refined by D-167 (2026-12-01): the search reaches 100 km round every rally flag, not only the last place played; followed heroes, not bookmarks, can be taken over anywhere.

Restated by D-195 (2026-12-02): the search stays within the player's faction; followed heroes anywhere. Gated by level (D-194); reach round every flag (D-217).

### D-164 · 2026-12-01 · holds · No offline simulation; leaving a hero

**Decision** (Niklas, 2026-12-01). No action when the player is not playing: the world stops when the game closes and resumes where it left off. During passive travel (flight paths, ships, airships) the player can switch to another hero or accelerate time. When the player switches away from a hero, including mid-journey, that hero falls under the uncontrolled rules, including possible permadeath. The "in danger" subscription is on by default for every hero the player has controlled. **Consequences** (P-027, section 5). The save holds the field, the persistent heroes, the seen records, the deeds and every timer as they stand. A hero left aboard a ship is persistent (played) and carries on in the abstract tier. D-149's acceleration in observer mode stands; whether observer mode should instead pause the world is P-027's question 3.

Refined by D-166 (2026-12-01): the default "in danger" and "died" events belong to the followed heroes the player has controlled; leaving a hero plants a rally flag (D-167).

### D-165 · 2026-12-01 · holds · A headless population prototype first

**Decision** (Niklas, 2026-12-01). An early work package builds a headless prototype for one region with the population field, the deterministic sampler, accounting, release and re-search, and seen-hero records, with automated checks that heroes stay consistent across many searches and simulated days and that the field's counts stay balanced. Later work packages depend on this prototype passing. **Consequences** (P-027, section 14, package 1). It is the first package of phase 3, in `src/game/population/` with stand-in cells, factions and bands from one region of a real seed, before the factions exist; its checks cover determinism, accounting, field balance, hero consistency and agreement between projections and the field. Niklas confirmed phase 3 the same day.

### D-166 · 2026-12-01 · holds · Follow: the player's mark, and how heroes persist

**Question.** D-161 made bookmarked, played and met heroes persistent, and P-027 asked what "met" means. **Decision** (Niklas, 2026-12-01). Persistent heroes are those the player marks to follow (a star); playing a hero once does not make them persistent, since the player has to mark that they want to follow them. _Follow_ is the word for subscribing to a hero. Meeting a hero means interacting with them. **Consequences** (P-027, sections 1, 5 and 10). Follow replaces both bookmarks and subscriptions to single heroes; the observer camera's button becomes _Watch_; following subscribes the player to the hero's "in danger" and "died" events, and the desperate state belongs to followed heroes of the player's faction. A hero the player plays or meets and does not follow returns to the field with a seen record. Whether the rally flag should offer Follow ticked for the hero being left is P-027's question 8.

### D-167 · 2026-12-01 · holds · Rally flags

**Question.** D-163 set the search's reach round the place the player last controlled an adventurer. **Decision** (Niklas, 2026-12-01). Leaving a hero puts down a virtual marker, a rally flag, and the search reaches round it. The player can always return to a previous rally flag's location, so the progress made across the world is kept. **Consequences** (P-027, section 10). The search covers the cells within 100 km of any flag; the map lists the flags; followed heroes can be taken over anywhere, and leaving them plants a new flag. Whether flags can be taken down or merge is P-027's question 4.

Narrowed by D-195 (2026-12-02) to the last controlled hero, then restored by D-217 the same day: every flag keeps its reach.

### D-168 · 2026-12-01 · holds · Armies of adventurers

**Decision** (Niklas, 2026-12-01). Heroes may be part of armies that fight, and a player may take on that role. **Consequences** (P-027, section 6). Wars muster armies from the field's counts in a faction's cells, march them over the graph and resolve their battles on the tick; followed heroes may enlist; a hero the player controls in a battle fights in a bubble of a few dozen combatants at full fidelity, and the bubble's outcome weighs on the battle around it. Battles are fantasy battles under the tone rules. P-027's package 20, in phase 9; the bubble's size is its question 18.

Deferred (Niklas, 2026-12-02): armies and battles come later, after a proposal of their own and not before phase 9; Niklas's reference for the feel is the large field battles of Mount & Blade II: Bannerlord. P-027's package for them leaves the build order.

### D-169 · 2026-12-01 · holds · What the fallen leave: graves, not corpses

**Question.** Niklas (2026-12-01): adventurers die and leave corpses and deeds behind them. The tone rules (`CLAUDE.md`) say nothing in the renderer shows blood or bodies that stay; P-027 had proposed a marker (a pack and a spirit lantern) in place of a body. **Today.** No code; the figures are blocky and toy-like. **Options.** (a) Toy-like remains without blood: the figure lies where it fell for a world day or until its pack is taken, then gives way to the pack, and later to a cairn; the tone rule becomes "no blood, and no bodies that stay for long". (b) Markers only: a pack, the hero's weapon and a spirit lantern, as P-027 proposed. (c) Remains that stay until looted, however long. **Recommendation.** (a): it gives the corpse run and the recovery of a fallen hero's gear a thing to find, keeps the look toy-like, and leaves the world clean of lasting bodies. The tone rule changes in `CLAUDE.md` only when Niklas decides.

**Decision** (Niklas, 2026-12-02). Graves after heroes, not corpses, as in Dark Age of Camelot: a controlled hero who dies is released to their bind point and leaves a grave where they fell; praying at the grave wins back the lost experience and removes the grave. There is no need to take items from the dead. Heroes who die for good leave named graves, and unnamed losses gather into graveyards. The tone rule on bodies holds as written. How much experience a death costs and a prayer returns is P-027's question 14.

Refined by D-197 (2026-12-02): the grave of a hero who died for good holds their gear and a journal that can become a quest.

### D-180 · 2026-12-02 · holds · Retirement and unretirement

**Decision** (Niklas, 2026-12-02). Adventurers can be retired and unretired. Retired, they take up a peaceful profession where the player left them. **Consequences** (P-027, section 5). The trade comes from the nearest settlement's places, the hero's class and traits (a smith, a gate captain, an herbalist, a ferryman, an innkeeper); retired heroes stand at their work in the world view, train and give quests to the player's other heroes, cost nothing to simulate and face no danger; unretiring is a jump-in that resumes the hero at their level with their gear. Retiring is a standing order (D-181) and keeps the hero followed.

Refined by D-192 and D-193 (2026-12-02): retirement splits into two orders, _settle down_ at a trade or a farm, from which the hero can be called back, and _retire for good_, after which the hero is one of the settlement's people.

### D-181 · 2026-12-02 · holds · Standing orders

**Decision** (Niklas, 2026-12-02). When the player leaves a hero, they tell the hero what to do: retire (live peacefully, settle down), continue adventuring, or another order. **Consequences** (P-027, section 5). Leaving a hero is a small dialog: the rally flag, Follow, and an order: continue adventuring, hold this ground, travel to a place, pursue a named goal, rest and wait, or retire, with a stance (careful, as they are, bold). The order becomes the hero's current goal and the traits decide how it is carried out; every order but _continue adventuring_ needs Follow. _Enlist_ joins the list with the armies (D-168).

Refined by D-192 (2026-12-02): the orders are four: keep adventuring, rest in town, settle down, retire for good.

### D-182 · 2026-12-02 · holds · Rally flags as pins on the globe

**Decision** (Niklas, 2026-12-02). Rally flags are 3D flags on the globe, like pins, showing where the player is and how far they have come. **Consequences** (P-027, section 10). Pins in the faction's colors on the world map and from orbit, at a readable size; a brighter pin for the hero the player controls; a line through the flags in the order they were planted; a faint disk of reach round each. Clicking a pin searches round it or takes over a followed hero there. `docs/visual-style.md` gains them when the package that draws them lands.

### D-183 · 2026-12-02 · open · Do adventurers have children?

**Question.** Niklas (2026-12-02): do adventurers have children, as a lineage, or would that take too much time? **Today.** No code. P-027 had descendants arrive later as adventurers. **Options.** (a) No births: a new hero may claim kinship (child, sibling, apprentice) with a fallen or retired hero through the record's claims (D-162), inheriting the family name, half the traits, often an heirloom and sometimes a grudge. (b) Retired heroes may have children who come of age and take up adventuring, which needs aging and households and, at one world second per real second (D-159), sixteen real years per generation. (c) A full lineage simulation. **Recommendation.** (a): lineage by claim costs a lookup, not a simulation, and fits any game length; revisit (b) only if D-159 compresses time enough for generations to pass within a game.

### D-192 · 2026-12-02 · holds · Four standing orders

**Decision** (Niklas, 2026-12-02, a brainstorm). When the player leaves a hero, they choose what the hero does: **keep adventuring** (progress with risk under the uncontrolled rules, permadeath included), **rest in town** (safe), **settle down** at a trade or a farm, or **retire for good**. **Consequences** (P-027, section 5). The four replace D-181's list of six; _hold this ground_, _travel to_, _pursue_ and the stance leave it and return only if playtests ask for them. _Settle down_ is D-180's retirement: a trade or a farm in the nearest settlement, safe, and the hero can be called back. _Retire for good_ is D-193. Every order but _keep adventuring_ needs Follow, as D-181 had it. Answers P-027's open question 20.

Refined (Niklas, 2026-12-02, review): every order can be undone, retirement included (D-193).

### D-193 · 2026-12-02 · holds · A hero retired for good becomes one of the settlement's people

**Decision** (Niklas, 2026-12-02). A hero retired for good becomes a non-player character in a settlement, an innkeeper or a trainer, for example, and may give quests to the player's other heroes. **Consequences** (P-027, sections 5 and 7). The hero leaves the player's control for good and the roll lists them as retired; they keep their name, chronicle and relations, so a quest from them can cite their deeds ("the pass where I lost my shield"). Their trade follows D-180's rules (the settlement's places, the hero's class and traits). They cost nothing to simulate. Settlements show their own people's trades (Rule 14); a retired hero takes a trade's place, never adds a building. Phase 5 (the order), phase 6 (their quests).

Refined (Niklas, 2026-12-02, review): any hero can be unretired, including one retired as an innkeeper or trainer; the order is named _retire_, not _retire for good_. Unretiring such a hero passes their trade to one of the settlement's own people and ends the quests they gave that no hero has taken.

### D-194 · 2026-12-02 · holds · Search is gated by the player's highest level

**Decision** (Niklas, 2026-12-02). Hero search returns only heroes at or below the highest level the player has reached with any hero. Higher-level heroes still exist and appear in the world. **Consequences** (P-027, section 10). The sampler's level filter is capped at the player's best level; the gate covers search and takeover, not sight: a level-70 hero walks through a level-30 player's village and can be met, followed and grouped with, but taken over only once the player has reached 70. A followed hero above the gate stays followed and sends news. Answers P-027's open question 12 and the design's question on gating high-level takeovers.

Confirmed (Niklas, 2026-12-02, review): the gate limits takeover as well as search.

### D-195 · 2026-12-02 · holds · Search stays within the faction and round the last controlled hero

**Decision** (Niklas, 2026-12-02). Search stays limited to the player's faction and to about 100 km round the last controlled hero; bookmarked heroes remain reachable anywhere. **Consequences** (P-027, section 10). This restates D-163 with the faction made explicit; "bookmarked" reads as followed (D-166). It narrows D-167, under which the search reached round every rally flag; whether earlier flags keep a reach of their own is D-217. Hostile heroes never appear in search results (P-027's open question 10 closes on "not at all"); the player meets them in the world.

Confirmed (Niklas, 2026-12-02, review): "bookmarked" means followed. Refined by D-217 the same day: the search reaches round any planted flag, not only the last controlled hero.

### D-196 · 2026-12-02 · holds · A lived-in world near the camera

**Decision** (Niklas, 2026-12-02). Heroes near the camera idle at fountains, shop, enter and leave cities, travel roads and appear in open, non-instanced dungeons, with simple routines and gear that matches their level. **Consequences** (P-027, section 4). The tracked and full tiers gain routines: a small set of behaviors keyed to the settlement's places (D-068: market, well, inn, shrine, gate) and the hour, driven through the ground controller's intent; gear comes from the item generator at the hero's level, as expected value until phase 7. Open dungeons are P-025's underground sites; instanced dungeons, if the game has any, show no strangers. Crowding stays P-027's open question 16.

### D-197 · 2026-12-02 · holds · Graves of the fallen hold gear and a journal

**Decision** (Niklas, 2026-12-02). Dead heroes leave graves with gear and a journal that can become quests. **Consequences** (P-027, sections 6 and 8). Refines D-169 for heroes who die for good: their grave holds their gear and a journal written from their chronicle (the last quest they took, a rival, an unfinished goal), and the journal can start a quest: finish their errand, carry the journal to kin, avenge them. A controlled hero's grave still holds only lost experience. The tone rule holds: a grave, never a body. Who may take the gear (anyone, only through the journal's quest, or kin first) is P-027's open question 21.

### D-198 · 2026-12-02 · holds · Groups of followers in roles; switching control mid-fight

**Decision** (Niklas, 2026-12-02). The player can group with heroes of the same faction as simple followers in defined roles (tank, healer, damage). The player can switch control to any group member mid-fight; the previous hero becomes a follower. **Consequences** (P-027, sections 4 and 5). Followers run at full fidelity under a role script (the tank holds the target, the healer heals the lowest, damage attacks the tank's target) on the decision layer. Switching within the group is allowed in combat; switching away to a hero outside the group still is not (P-027, section 5). Grouping is meeting (D-166). Answers P-027's open question 15 and the design's question on parties with simulated companions. Roles need P-003's classes.

Confirmed (Niklas, 2026-12-02, review): switching within the group is allowed mid-fight.

### D-199 · 2026-12-02 · holds · Simulated heroes compete for rare monsters and loot

**Decision** (Niklas, 2026-12-02). Computer-controlled heroes may compete with the player for rare monsters and loot. **Consequences** (P-027, section 7). Rare spawns (P-014) draw hunters from the field's high-level presence in the cell; a hero who tags a rare monster first takes its kill and its loot, under the reference games' tagging rule. A rare monster a simulated hero kills while the player is away is a deed in the record. Phase 7, with loot.

## Decisions on P-030, magic and the shards

### D-200 · 2026-12-02 · holds · One mana bar; no corruption of characters

**Decision** (Niklas, 2026-12-02). Each hero has a simple mana bar. There is no per-character corruption or madness. **Consequences** (P-030). The adventurer record gains mana beside health (P-027, section 3); corruption works on cultures and factions only (D-206). P-003 decides which classes use mana.

### D-201 · 2026-12-02 · holds · Spell resonance from the population field

**Decision** (Niklas, 2026-12-02; inspired by Asheron's Call). A spell's strength varies with how many adventurers use it, computed from the population field: rare spells are stronger and popular spells weaker, within about ±30% of base power. Recovered spells (from dungeons, for example) start rare and potent, spread through a faction via trainers and scrolls, and weaken as they spread; forgotten spells slowly recover. The interface shows each spell's current resonance and its trend. **Consequences** (P-030). The field holds spell-use counts per faction (a few integers per spell per cell, aggregated per faction); resonance is a bounded, smooth function of a spell's share of all spell use, damped over ticks so it never jumps; it is deterministic from the field, never from `Math.random`. A spell's resonance is world-wide or per faction (P-030's open question 2).

### D-202 · 2026-12-02 · holds · Shards define schools of magic, with a field round each

**Decision** (Niklas, 2026-12-02). Shards define schools of magic. Each shard's school is stronger in a field round it that fades with distance but stays strong across most of its home continent. **Consequences** (P-030). A school's field is a function over the world graph's cells: a plateau on the shard's continent, a decline with sea distance beyond it. The aspects of D-055 become the schools; their number varies by world. The shards must therefore be placed when history begins (phase 3), not in phase 9.

Confirmed (Niklas, 2026-12-02, review): the shards are placed in phase 3.

### D-203 · 2026-12-02 · holds · Hybrid schools where fields overlap

**Decision** (Niklas, 2026-12-02). Where shard fields overlap, hybrid schools arise (steam, magma), and cultures blend in those borderlands. **Consequences** (P-030, P-031). A hybrid exists where two fields both pass a threshold; its name and character come from the pair (fire and the deep make steam, fire and stone make magma). The history simulation reads the overlap as a zone of cultural blending (D-205).

### D-204 · 2026-12-02 · holds · Spells are generated as combinations of schools

**Decision** (Niklas, 2026-12-02). Spells are generated as combinations of schools, so factions develop distinct dominant magic per world. **Consequences** (P-030). A spell is a seeded combination of one to three schools with an effect form (bolt, ward, mend, snare, summon); each faction's spellbook draws mostly on the schools in its territory. Spells are a stage under Rule 5: the same seed gives the same spells.

### D-210 · 2026-12-02 · holds · The shards race is paced to the player; a claimed shard moves to the rival's stronghold

**Decision** (Niklas, 2026-12-02). Rival factions pursue shards at a pace the director ties to the player's progress. A shard a rival claims is never lost for good: it moves to the rival's stronghold or capital and becomes endgame content, such as a raid. **Consequences** (P-030). Refines D-150 and D-031: a claimed shard is permanent as a world event but not lost to the player; the rival's school grows stronger for holding it (D-215). Answers P-027's open question 6.

### D-211 · 2026-12-02 · holds · Only the player's faction binds the god; the game has an ending

**Decision** (Niklas, 2026-12-02). Only the player's faction can bind the sundered god in the final battle. The game has an ending. **Consequences** (P-030). The director keeps the final battle for the player's faction however the race goes; binding versus defeating single aspects stays open (P-005). Answers the design's question on who fights the final battle.

### D-212 · 2026-12-02 · holds · A new age after the ending, or a new world

**Decision** (Niklas, 2026-12-02). After the ending, the player can start a new age on the same world: the historian advances several centuries shaped by the player's actions, the player's heroes become legends, and their graves become sites. Alternatively, the player regenerates a new world from scratch. **Consequences** (P-030). The historian must run from a played world's state, not only from the physical world: the live record, the field and the persistent heroes are its input. Legends enter the record as named deeds; graves become sites through the graph (D-045).

## Decisions on P-031, factions and borderlands

### D-205 · 2026-12-02 · holds · Factions form round the shards

**Decision** (Niklas, 2026-12-02). Factions form in the history simulation around the shards; how the shards land decides the factions of each world. **Consequences** (P-031). Refines D-153: the blocs of P-027's derivation nucleate round shards rather than from affinity alone; three to five factions still hold. How shards map to factions when a world has more or fewer than five is D-218.

### D-206 · 2026-12-02 · holds · Corruption acts on cultures and factions

**Decision** (Niklas, 2026-12-02). Corruption acts on cultures and factions, not on characters: slow cultural drift over centuries (a fire faction grows zealous, an ice faction insular), leading to schisms, cults and collapse, which drives the rise and fall of empires. **Consequences** (P-031). Each culture carries a few trait axes that drift toward its shard's aspect at a rate set by proximity and devotion; past thresholds, the historian rolls schisms, cults and collapses. The faction a player meets carries the drift of its history in its laws, quests and mood.

### D-207 · 2026-12-02 · holds · Corruption in the present: scarred land and elemental spawns

**Decision** (Niklas, 2026-12-02). In the present, corruption shows as scarred land (glassed sand, frozen forests, poisoned marshes) and elemental spawns, used as high-level zones. **Consequences** (P-031). Refines D-055's marked landscapes. Scarred land is surface character and disturbance (Rule 13): it never changes the province, rock or biome maps; it reaches the ground through zone looks and the director's bounded edits (D-045). Elemental mob families join the encounter designer's list (P-014).

### D-208 · 2026-12-02 · holds · The history simulation may run long

**Decision** (Niklas, 2026-12-02). The history simulation may take a long time to run; that is acceptable. **Consequences** (P-031). Refines D-048 and Section 4's target of a few minutes for the whole pipeline: the physical world and the director keep that aim, the history does not. Its result is cached with the world (`worldStore.ts`), it reports into the timing report, and the build screen shows its progress.
**Generalized 2026-12-06 by D-321** to every stage of generation.

### D-209 · 2026-12-02 · holds · What the history produces, and its technology

**Decision** (Niklas, 2026-12-02). The history simulation produces empires, dynasties, cities that rise and fall, ruins and modest pre-industrial technology: limited firearms, bows equally strong, magic. **Consequences** (P-031). Early firearms are rare, slow and no stronger than a good bow, so the tone rule against modern weapons holds; documents say "firearm", since the scrub test bans the shorter word. Dynasties give the naming system lines of rulers; ruins feed P-026's works and P-025's traces.

### D-213 · 2026-12-02 · holds · Contested borderlands at every faction border

**Decision** (Niklas, 2026-12-02). Every faction border has contested borderlands at its connecting points (ports, airship stations, mountain passes), a few zones deep on each side. **Consequences** (P-031). Refines P-027's contested zones: the director finds a border's connecting points in the graph (ports and shipping routes, passes from P-026's thresholds, airship stations from phase 8) and marks the zones within two or three steps of each as borderland, with level bands that suit them.

### D-214 · 2026-12-02 · holds · Border keeps guarded by very high-level guards

**Decision** (Niklas, 2026-12-02). Border keeps, guarded by very high-level guards that kill intruders, block passage, as in Dark Age of Camelot. **Consequences** (P-031). A keep stands at each connecting point on the inner edge of the borderland; its guards attack hostile adventurers on sight and outclass any of them. The keeps make the heartlands safe and give the borderlands a shape.

### D-215 · 2026-12-02 · holds · Shard forts near borders; conflicting quests in the borderlands

**Decision** (Niklas, 2026-12-02). Shards held near borders sit in forts that can be defended and raided, which boosts or weakens the holding faction's school of magic. Conflicting quests bring heroes of hostile factions into contact in the borderlands. **Consequences** (P-031). A fort's state is a world event in the live record; holding it adds to its school's strength for the holder (on top of D-201's resonance, within a cap), and losing it takes that away. The quest writer pairs quests across a border (light the beacon, put it out) so hostile heroes meet.

### D-216 · 2026-12-02 · holds · No enemies in the heartland

**Question** (Niklas, 2026-12-02, pinned). Can enemy heroes make rare incursions into heartland zones? **Today.** No code; P-027 has hostile adventurers rarely enter home zones, and D-214's keeps block the passes. **Options.** (a) Never: the keeps hold. (b) Rare raids as world events, announced and bounded in time, through a gap a fort's fall opens. (c) Lone ruthless heroes slip through at a low rate. **Recommendation.** (b): it keeps the heartland cozy most of the time and turns an incursion into a story with a cause.

**Decision** (Niklas, 2026-12-02, review). (a): no enemies in the heartland. A faction's heartland is its territory behind its border keeps; hostile adventurers never enter it, in the field or in the world, and P-027's "rarely enter home zones" becomes "never". Fighting between factions happens in the borderlands, the contested zones round shards and world-event sites, and the zones no faction holds.

### D-217 · 2026-12-02 · holds · Every rally flag keeps its reach

**Question.** D-167 let the search reach round every rally flag; D-195 limits it to about 100 km round the last controlled hero. **Today.** No code. **Options.** (a) One circle round the last controlled hero; earlier flags stay on the globe as the record of the journey (D-182) and as places where followed heroes can be taken over, with no reach. (b) Returning to an earlier flag moves the circle there, as D-167's "return to a previous flag" had it. (c) Every flag keeps its reach (D-167 unchanged). **Recommendation.** (b): the search is always one circle, as D-195 says, and the progress across the world that D-167 wanted to keep stays reachable.

**Decision** (Niklas, 2026-12-02, review). (c): the search reaches 100 km round any planted flag, as D-167 had it. D-195 holds for the faction filter and for followed heroes anywhere; its "round the last controlled hero" gives way to every flag.

### D-218 · 2026-12-02 · holds · How shards map to factions: a patron shard each

**Question.** Factions form round shards (D-205); a world has three to five factions (D-153) and a number of shards that varies (D-055). **Today.** No code. **Options.** (a) One faction per shard among the shards nearest habitable land, the rest wild in scarred land. (b) Factions nucleate round shards, and a faction may hold several; the count is clamped to three to five by merging the closest. (c) The count of factions follows the count of shards, without the clamp. **Recommendation.** (b): each faction has a patron shard and may win more in history, so its magic mixes the schools it holds, and the three-to-five rule holds on every world.

**Decision** (Niklas, 2026-12-02, review). (b), as recommended: each faction nucleates round a patron shard and may win others in history; blocs merge when there are more than five; shards with no faction stay wild in scarred land.

### D-219 · 2026-12-02 · holds · P-030 and P-031 accepted

**Decision** (Niklas, 2026-12-02, review). P-030, magic and the shards, and P-031, factions and borderlands, are accepted with their recommendations: the school field's shape and factor, hybrids from property vectors, spells as forms and schools within a fixed budget, the bounded and damped resonance function, the race's clock tied to the player's progress, the binding that needs every shard bound or won back, the new age of about three hundred years; patron shards and aspects as a prior for hostility, cultural drift and crises, scars as surface character, borderlands two or three zones deep, keeps on the roads, shard forts with a school bonus, opposed quests. Their packages stand in the build order with the dependencies listed there. The proposals' remaining open questions stay open. **Consequences.** Shard placement moves to phase 3 (D-202).

### D-236 · 2026-12-03 · holds · The terrain's depth pre-pass back on by default

**Question.** D-099 switched the terrain's depth pre-pass off by default (2026-11-30) because Niklas saw holes in distant tiles in the browser, most visible at sunset, which `?prepass=0` cured. Niklas's run of WP-2.42c on the G14's NVIDIA GPU (2026-12-03, P-017's appendix) shows what that costs now: with the pre-pass the summit's GPU time at the median falls from 19.1 to 6.9 ms and its 95th percentile from 27.6 to 12.6 ms, and the walk's 95th percentile from 18.0 to 10.9 ms; both paths hold 60 fps at 5121 × 2160. No other switch comes near: the ground's whole land shading is about a third of the summit's time, and the per-pixel terms of WP-2.42b and c are within the runs' noise. The holes were seen before the CDLOD terrain (WP-2.13) replaced the mesh per tile and its draw, so their cause may be gone. **Today** the pre-pass is off (`?prepass=1` turns it on; `TRY=prepass` in the benchmark). **Options.** (a) On by default once Niklas has looked for the holes with `?prepass=1` in the browser (distant tiles at sunset, the summit and a flight at a few kilometers) and found none; `?prepass=0` stays as the switch. (b) Off, as D-099 has it, until the holes are understood. (c) On by default now, and the holes chased if they show. **The holes' cause** (Niklas, 2026-12-03, with `?prepass=1` facing the sunset): short horizontal streaks of sky through dark ground, only where the ground is seen nearly edge-on (flat ground ahead and ridge tops), never on slopes that face the camera. That is the signature of a depth bias too small for the triangle's depth slope. The pre-pass pushes its copy back by a share of the distance, the same at every angle; where a triangle is seen edge-on its depth changes by a large share of the distance from one pixel to the next, and the two passes' rasterizers, fed vertices a push apart, place the triangles' edges and interpolate their depth a fraction of a pixel apart. Along those edges the shaded pass then lies behind the pre-pass's depth, fails the test and leaves the sky behind it. A bias by the depth slope grows exactly there. **Built** (2026-12-03, behind `?prepass=1` still): the pre-pass's material takes WebGPU's slope-scaled depth bias, two pixels' worth of the slope, and one step of constant bias (`PREPASS_SLOPE`, `PREPASS_UNITS` in `terrainRenderer.ts`; `?prepassSlope=` and `?prepassUnits=` to tune, 0 and 0 as before); the cost is that ground within two pixels' depth of a nearer slope is shaded and then covered. Not reproducible headless: lavapipe showed no holes before the bias either. **Recommendation.** (a), judged with the bias: the pre-pass is the largest saving measured on the terrain since WP-2.11b, and the integrated GPU, where the summit ran at 9.3 fps, needs it most. If the holes return, their cause is a task of its own before WP-2.43 adds texture reads to every ground pixel.

**Decision** (Niklas, 2026-12-03). With `?prepass=1` and the slope bias at its default, facing the sunset over the same ground: "Works perfectly now (did not have to add a bias)", i.e. no larger bias than the default was needed. So (a): the pre-pass is on by default (`?prepass=0` turns it off), with the slope bias of two pixels and one step of constant bias.

### D-277 · 2026-12-05 · holds · The forest's three tiers and their distances

**Question** (WP-2.50; Niklas, 2026-12-05). The canopy shell showed close to the player and looked ugly; individual trees ended too soon. Where should mesh trees give way to impostors, impostors to the shell, and how do the tiers meet? **Before** (the audit of 2026-12-05): instanced crowns inside stands and whole trees in the open to 600 m (`treeRange`), whole edge trees to 1.2 km (`edgeTreeRange`), far models from 350 m; the shell from the camera's feet to 12 km, sunk to 60% of H under the near crowns as an understory and rising to H at the near band's edge, so from the ground it showed a few meters behind the edge trees and from a hill it was the whole forest. **Built** (`FOREST_TIERS` in `impostorMaterial.ts`, all tunable, the two ranges also in the debug panel and as `TREE_NEAR` and `TREE_EDGE` in the render preview): mesh trees to 200 m, dithered into impostors over 60 m centered on it; impostors to 2.6 km, dithered out over the last 500 m; trees on crests (D-279) to 5 km, over the last 600 m; the shell cut within 2 km of the eye, or within the trees' ready radius where nearer, rising over 400 m to 0.85 H and to H from 5 to 6 km. **Reasoning.** 200 m sits in the 150–250 m the brief names: within it a tree spans enough pixels that its geometry, its trunk and the parallax between crowns show, and beyond it the mesh trees' triangles (which grow with the square of the range, D-256) buy nothing an impostor does not show. 2.6 km keeps the impostors to 2.1 km at full strength and dithers them out over 2.1 to 2.6 km while the shell rises from 2.0 to 2.4 km at 0.85 H below them: the two overlap by 600 m, the crowns stand out of the shell where they fade, and from the ground the shell is never nearer than 2 km. The shell reaches H only past the crests' 5 km, so a crest tree never stands half sunk in a shell that has already risen through it. The ready radius keeps the shell over ground whose trees are still being placed (when the camera arrives or moves fast), so no forest shows bare ground while it fills in. **Measured**: seed 1983's three views on lavapipe, where only ratios between runs mean anything and a run varies by about 20%: the forest floor 1,648 ms per frame before the package and 1,647 after (mesh trees 26,089 with 2.43 M triangles before, 4,546 with 1.39 M after, and 267,167 impostors); the edge at 350 m 710 and 1,431 ms (106,181 impostors); the vista 742 and 889 ms (42,185 impostors). The edge's rise is the impostors behind the first row of trees, which the old shell hid from the depth test and which now each run their fragment: lavapipe does not reject a discarding fragment before it runs, a desktop GPU does, so the G14's run decides it (D-285).

### D-278 · 2026-12-05 · holds · Octahedral impostors baked from the kit at startup

**Question** (WP-2.50). How are the impostors made, and how do they take light? **Built** (`impostors.ts`, `impostorMaterial.ts`). Each species of the tree kit and each bare model (11 layers: the nine kinds and the two bare models) is baked once at startup on the CPU, by a small rasterizer at 2× supersampling, into an 8 × 8 grid of views over the upper hemisphere (hemi-octahedral; the corners of the grid are the horizon, its center the zenith), 64 texels a view: color (linear through a square root, in RGBA8, coverage in alpha) and the model-space normal with the depth along the view (RGBA8), no light. The atlas holds four species to a row, 2,048 × 1,536 texels, with coverage-weighted mips to level 3 (a view still 8 texels across). The bake takes 0.76 to 0.89 s on this machine's CPU. One quad per tree faces the eye; its pixel blends the three views of the eye's hemi-octahedral triangle by their barycentric weights, each sampled where the surface point found along the eye's ray from the strongest view's depth projects into it, so the views agree where they overlap and the tree does not swim as the eye moves. Coverage is a screen dither against the blended alpha, so impostors write depth as an opaque tree does and need no sorting. The fragment shades with the mesh trees' rules: the seasons' colors by green (D-252), snow on upward normals, wet, the far lean (`FAR_LIGHT`), the crowns' fill (D-255) and `canopyLight`, under the same aerial perspective. **Options considered.** (a) As built. (b) A full octahedron (views from below too): no camera sees a tree from below except on a cliff, and it halves the views above. (c) Baking on the GPU: faster, but the CPU bake is a fixed cost of under a second, runs in tests and needs no render target. (d) Baking light (as most engines' impostors do): it would freeze the sun's direction, which the brief rules out.

### D-279 · 2026-12-05 · holds · Trees on crests kept to 5 km

**Question** (WP-2.50). Skylines are where the eye reads a forest. Which trees count as on a crest, and how far do they keep their impostors? **Built** (`forestLayer.ts`). A tree's crest height is its ground (the data tile's bilinear height) minus the mean of eight samples on a ring `CREST_REACH` = 300 m out; it travels in the instance (its 13th float). Within the impostor range every tree is placed; past it, out to the crest range, a part is placed in crest-only mode, which runs the same loops with the same random draws and keeps only the candidates of the closed forest and the open land whose crest height reaches `CREST_PLACE` = 6 m, so its trees are exactly a subset of the full part's (`tests/forestLayer.test.ts`) and nothing moves when a part changes mode. The material shows a tree past the impostor range by its crest height, from 6 m (none) to `crestRise` = 12 m (all), out to 5 km. **Options considered.** A horizon test from the eye (exact, but changes as the eye moves and costs a ray per tree); the terrain's curvature (noisy at 48 m samples). The ring is fixed per tree and cheap, and a tree 12 m over its surroundings 300 m out stands on a rise that shows against what lies beyond it from most directions.

### D-280 · 2026-12-05 · holds · The canopy shell painted in clumps

**Question** (WP-2.50; Niklas: "the shell is uniformly shaded with no canopy shader"). **Built** (`canopyPaint.ts`, `canopyShell.ts`). Cellular noise on the sea-level sphere, a 2 × 2 × 2 search of a jittered lattice, gives each pixel its clump, its radial position s (0 at the site, 1 on the border with the next) and the clump's hash. The clump is a dome: its normal leans out from the site by `DOME` (0.7 broadleaf, 0.85 conifer), blended into the shell's smooth normal. Past s = 0.72 the gaps darken by up to 35% and take 40% occlusion. Each clump draws a value from the kit's leaf ramp of the stand's kind (dark, mid, light, the colors the near crowns run from core to rim, D-253) and a small hue shift, lighter toward its top. The cell is 8 m × 3ⁿ for n = 0, 1, 2, chosen so a clump spans about 4 pixels and blended between the two nearest octaves by the fractional level, so the pattern does not shimmer and does not pop as the eye moves. **Options considered.** Texture splats (a painted atlas of crown clusters): more control of the brushwork, but repetition at a distance and another texture fetch per pixel. The noise costs about 30 ALU operations per octave per pixel and shows no repeat. **Measured**: against the smooth shell on lavapipe, 5% to 31% per view, within the spread of runs; at the vista, where the shell covers the most screen, 787 against 742 ms (+6%).

### D-281 · 2026-12-05 · holds · One light for the three tiers, with a warm rim at a low sun

**Question** (WP-2.50). The tiers must use one palette and one light model so their hand-overs disappear. **Built** (`canopyLight` in `canopyPaint.ts`): the planet's diffuse light on the normal (sun through the air, the planet's and the clouds' shadow, sky and ground bounce, `shadeDiffuse`); sunlight wrapped past the terminator (`CROWN_WRAP` = 0.5), with the conifers' fill (D-255) as a floor on the shaded side; and as the sun sinks from sin 0.42 (25°) to 0.1 (6°), a warm rim (`[1, 0.72, 0.42]`, strength 0.45, power 3 of 1 − N·V) on the clumps' and crowns' sunward edges, and translucency (0.6, power 5, a yellow-green tint) when the eye looks toward the sun through thin canopy (the gaps, the crowns' edges). All three tiers call it: the mesh trees with their crown share, the impostors with the share of crown in their views, the shell with its clumps. The mesh trees' look at noon changes little: their wrap and fill were already these (D-255). **Options considered.** A rim only on the shell: the impostors and trees in front of it would then read darker than the canopy at sunset, the seam the tiers must not have.

### D-282 · 2026-12-05 · holds · The shell feathered at edges and clearings, and broken against the sky

**Question** (WP-2.50; Niklas: "feather the shell at forest edges and clearings using the forest density map so it never ends in a hard line; break its silhouette with noise where it meets the sky"). **Built** (`FEATHER`, `SILHOUETTE` in `canopyPaint.ts`). The shell's coverage is a smoothstep of the forest density from the canopy threshold to 0.1 above it, offset per clump by up to ±0.08, and a clump is drawn only where its s lies under the coverage: as the density falls toward the forest's edge, clumps shrink and drop out one by one at their own thresholds, so the edge is a ragged row of crowns. Where the shell's smooth normal grazes the view (|N·V| under 0.05), only the clumps' cores (s under 0.7) stay, so the shell's skyline is a row of rounded crowns. Cut pixels show what lies behind, the ground or the sky. **Measured**: the vista's forest ends in a ragged row of crowns against the bare slopes instead of the mesh cells' steps (`tools/out/wp250/step1/`).

### D-283 · 2026-12-05 · holds · Every tree near the eye draws whole

**Question** (WP-2.50). With the understory shell gone (D-277), what stands under the crowns inside a stand? **Built.** Within the mesh band every tree takes its whole model, trunk and crown (`listMeshes` in `forestLayer.ts`); the crown-only variant stays in the placement's lists (and in `tests/forestLayer.test.ts`) and draws only when the impostors are off. The forest floor at walking height shows trunks and ground between them, as D-081 asked. The bench's passing rate now counts every tree (`groundMetrics.ts`): the trees inside a stand are passed by the walker as the edge trees always were. **Cost**: the mesh band's shrinking from 600 m to 200 m more than pays for the trunks: 1.39 M triangles on the floor view against 2.43 M.

### D-284 · 2026-12-05 · holds · Dithered hand-overs, no blending

**Question** (WP-2.50; Niklas: "dithered cross-fades between tiers"). **Built.** Each hand-over is a screen-space dither of interleaved gradient noise (`screenDither` in `impostorMaterial.ts`): the mesh tree draws a pixel where the dither is at least the impostor's share at its foot (`forestTierShare`), the impostor where it is under, so every pixel of the band belongs to one tier, never both, never neither; the impostors' fade at their range and the crests' at theirs dither the same way, and the impostor's coverage uses the dither with another offset so the two do not correlate. Nothing blends, so nothing sorts, and depth stays exact. The shell's rise is geometric (its height), not dithered: the crowns stand out of it as they fade. **Options considered.** Alpha to coverage (needs MSAA, which the scene does not use by default); a temporal dither (a moving pattern; without a temporal filter it flickers).

### D-285 · 2026-12-05 · holds · WP-2.50's place among WP-2.16 and WP-2.18, and its browser check

**Question.** WP-2.50 did part of two later packages on the CPU's placement: whole trees replace the near shell (WP-2.16, D-081, at 2 km rather than D-081's 1.5 km) and octahedral impostors from a startup atlas (WP-2.18, D-080, which kept impostors for lines and singles and the shell for closed forest). The brief's last criterion, 60 fps on the benchmark scene in the browser, cannot be measured here (no GPU). **Today.** The CPU places every tree within 2.6 km and the crests' trees to 5 km; the GPU draws impostors for all of them (267,167 on the floor view, 106,181 at the edge, 42,185 on the vista). On lavapipe the tier costs nothing the runs resolve on the floor, about 30% at the edge at walking height and 2.3 to 2.7 times from 220 m over the edge (2,087 and, after D-299 and D-300, 1,794 ms against 776 with `OFF=impostors`, which draws the shell near as before), where lavapipe runs every hidden, discarding fragment; a desktop GPU's early depth test rejects most of them. **Options.** (a) WP-2.16 keeps GPU placement, indirect draws and culling, now for the mesh trees and the impostors, and its "trees replace the near shell" is done; WP-2.18 narrows to hedgerows, rows and landmark trees out to 4 km in the crest manner, from the same atlas. (b) As (a), and D-080 is superseded by D-278 (impostors for every tree in the band, not only lines and singles), D-081's 1.5 km by D-277's 2 km. **Recommendation.** (b), after Niklas's run on the G14: `npm run build`, `npm run preview`, then `npm run bench` with `PATHS=walk,summit` (and `OFF=impostors` for the cost of the tier), plus the three views by hand with the free camera, `?mode=fly&cam=lat,lon,altitude,heading,pitch,fov` (degrees, meters above the sphere): the floor `-42.9984,110.6377,426,225,2,60`, the edge `-3.5384,117.7632,104,247.5,1.5,60`, the vista `-54.3407,-107.315,1863,225,-3,60` (seed 1983). If the summit falls under 60 fps, the first levers are the impostor range (2.6 → 2 km halves the count) and the crest range.

**Decision** (Niklas, 2026-12-06, signing off WP-2.50): (b). On the G14's NVIDIA GPU at 2880 × 1800 the walk ran at 82.2 fps with the impostors and 78.4 without, the summit at 87.8 and 88.0: on a desktop GPU the tier costs nothing the runs resolve. WP-2.16 keeps GPU placement and culling; WP-2.18 narrows to hedgerows, rows and landmark trees; D-080 and D-081 are superseded.

### D-294 · 2026-12-05 · holds · Stands with rough borders that mix at their seams

**Question** (WP-2.50; Niklas, 2026-12-05, from the browser: "Tree types and color shading are currently organized in Voronoi-like cells … I'd prefer to see this being distributed more (and that the boundary was more rough)"). The stands (cells of a 3D Voronoi diagram on a 220 m lattice, `STAND_CELL`) gave each cell one kind, one height and one tone, so the forest read as a mosaic of straight-edged plates. **Built** (`standPoint`, `treeStandAt` in `canopy.ts`; `standPairNode` in `canopyNode.ts`). The point is warped before the stand lookup by three channels of value noise, `STAND_WARP` = 130 m cells and 70 m amplitude, so the borders wander. Within `BORDER_MIX` = 45 m of a border a tree belongs to the stand across it with a share that falls from one half at the border to zero, drawn per tree (`borderShare`); the shell's clumps make the same draw per clump in the fragment stage. A border is thus a band of mixed trees, about 90 m wide, along a curve. **Options considered.** A larger warp alone (rougher, but still a line between two kinds); blending the stands' attributes (a gradient of height and tone, but no mixing of kinds, which is what the eye reads).

### D-295 · 2026-12-05 · holds · Stands of mixed kinds

**Question** (WP-2.50; Niklas: "Boundaries between leafy and pine forests are very sharp"). A stand was all conifer or all broadleaf, with the climate's conifer share deciding the share of stands, so the transition between the two forest kinds was a front of whole cells. **Built** (`coniferFraction`, `standOfCell`). Each stand draws its own conifer fraction around the climate's share c, by up to min(c, 1 − c) either way, so the mean over many stands stays c and the climate's ends (all conifer in the taiga, all broadleaf in a warm wood) stay pure. Each tree, and each of the shell's clumps, is a conifer with that probability; the stand's height and its 0/1 kind for the coarse uses (the shell's dome, the terrain's canopy tint) follow its majority. **Options considered.** A per-tree draw from the climate's share alone (no stands at all: an even speckle with no grain at the scale of a stand).

### D-296 · 2026-12-05 · holds · Clearings where the forest thins

**Question** (WP-2.50; Niklas: "there should be natural clearings at places where trees are less dense"). **Built** (`forestCover` in `canopy.ts`, `forestCoverNode` its twin; every consumer of the density reads through it: the trees, the canopy height, the shell, the terrain's canopy shading). Two octaves of signed value noise (`CLEARING`: 200 m and 60 m cells, weights 0.65 and 0.35) open the forest where they exceed a threshold that rises with the density, from −0.2 at density 0.45 to 0.25 in full forest, over 0.15, lowering the density by up to 0.8. Measured on a 4 km square: 9% of full forest opens in glades, about 40% of land at density 0.7 and 70% at 0.5, so a forest thins toward its edge into a mosaic of stands and meadows instead of ending in a line, and full forest keeps a glade every few hundred meters. Glades hold the open land's shrubs and single trees. **Options considered.** Clearings from the habitability or the settlements (the director's or the history's work later, D-045); a density-independent threshold (glades as frequent in a dense taiga as at its thin edge).

### D-297 · 2026-12-05 · holds · Steep ground thins the forest, in spots

**Question** (WP-2.50; Niklas: "Steep slopes could have less or none, so even a forest region on the side of a mountain would have some spottiness"). **Built** (`STEEP` in `canopy.ts`; the slope from the tile data's heights 24 m either side in the placement, from the surface normal in the shell and the terrain). The forest thins over slopes from 0.5 to 1.0 (27° to 45°), each point's slope taken up to 0.45 higher or lower by the clearings' noise, so a forested mountainside breaks into patches, its steepest ribs bare and its benches wooded, and a cliff carries none. The vista shows it: the valley sides' forest is a scatter of patches where it was a sheet (`tools/out/wp250/pattern/`). **Options considered.** A hard cut-off slope (a line along a contour); the world's forest map (a global grid, too coarse for a slope's ribs).

### D-298 · 2026-12-05 · holds · Groves in the open

**Question** (WP-2.50; Niklas: "singleton trees out in the nature are fine, but one tree at a time does not look so good; probably small groves would be better?"). **Built** (`GROVE` in `forestLayer.ts`). Value noise of 90 m cells marks grove ground (its share rises from 0.05 to 0.4 of the noise); the open land's lattice keeps twice its trees there and a quarter between, so the same number of trees gathers into clusters; and each tree in a grove gathers up to four more of its kind 4 to 9 m off, their count, place, size and tone drawn from a hash of the tree's lattice cell so a part placed in crest-only mode (D-279) still holds a subset. Single trees remain between the groves. **Options considered.** Groves as small stands of the closed forest (they would take the shell's canopy, wrong at a grove's size).

### D-299 · 2026-12-05 · holds · A rough forest edge

**Question** (WP-2.50; Niklas, 2026-12-05: "fix the angular canopy tint under the forest edge too"). From 220 m over a forest's edge, the ground's dark canopy tint under the trees, and the tree line with it, ran in straight segments with sharp corners some 50 m long. Two causes, found in turn: the density's threshold contour, bilinear on the data tile's grid of about 48 m, runs straight between the samples, and the trees follow it (this entry); and the ground's tint read each vertex's density from the nearest sample, a staircase of 48 m squares around the trees (D-300). **Built** (`EDGE_ROUGH` in `canopy.ts`, in `forestCover` and its twin `forestCoverNode`): value noise of 40 m cells moves the density by up to 1.2 times 4f(1 − f), most at density 0.5 and nothing in full forest or bare land, before the clearings and the slope. The map steps from open land to forest within about one sample, so the edge wanders within that ramp, about ±20 m; a first try at 30 m and 0.35 moved it by 5 m and left the corners. Every consumer reads the cover through that function, the trees and the shell as well as the tint, so the edge moves for all of them together, and the tint evaluates it per pixel. On a density ramp 48 m wide the edge wanders with a standard deviation of about 13 m (`tests/canopy.test.ts` asks for 8); on the GPU the cover agrees with the CPU's within 0.03, float32's resolution of a point on the planet (about 0.5 m) against the 40 m cell, about a meter of edge. **Options considered.** A domain warp of the density's lookup (unbounded wander, but the terrain reads the density per vertex, so the tint could not follow the trees); sampling the density per pixel from the data tile (the exact bilinear contour, but the same straight runs, and a texture the terrain shader does not have today); a wider, softer tint (hides the corners only from afar).

### D-300 · 2026-12-05 · holds · The ground's forest density bilinear, as the trees read it

**Question** (WP-2.50; Niklas: "fix the angular canopy tint under the forest edge too"). After D-299 the tree line wandered, but the dark canopy tint on the ground did not move: it stood as a band of straight-edged wedges outside the trunks, wider where the trees had drawn back (`tools/out/wp250/edge/` against `pattern2/`, a diff of the tint's pixels). Below the finest bake the detail kernel and the CPU's `buildTileMesh` gave each vertex the forest density of the nearest data sample, so the tint covered every 48 m square whose sample reached the threshold, while the trees take the density bilinear between the four samples round them and stand inside a smaller, smoother contour. **Built** (`forestDensityAt` in `tileMesh.ts`, `forestBil` in `detailKernel.ts`): a vertex's density is bilinear between the four unwarped samples round it, the function the trees call (`forestLayer.ts` now uses it), so the tint, the shell's base and the trees share one contour and D-299's roughness moves all of them. The coarse mesh kernel is unchanged: its vertices sit on their own samples. `tests/gpu/detailKernel.test.ts` holds the kernel to the CPU's mesh within 2e-3 as before. The cover's color, its landform masks and the farmland keep the warped nearest sample (D-245). **Options considered.** The warped nearest sample for the forest too (D-245's organic edge; rounder squares, but still not the trees' contour).

## Decisions on P-039, micro-terrain

### D-307 · 2026-12-06 · holds · Interest density is a design target

**Decision** (Niklas, 2026-12-06, in P-039's brief). The world keeps its size, and every area becomes richer: along roads and paths, something worth looking at comes into view every 10 to 20 seconds of travel, in the spirit of the reference theme-park games. The target is measured, not judged by eye alone: a metric the director can compute by sampling routes (P-039, section 1) validates generated zones, first as a tool in phase 2, then in the zone tier and the director's checks in phase 4, where a failing stretch is repaired by the bounded nudges of D-045. It makes D-231's rule a number, at the scale between P-022's passing rate (under a second) and P-016's vignettes (30 to 60 seconds). Flat land keeps its place as contrast, within the metric's quiet stretches. `docs/design.md`, Sections 4 and 7.

### D-308 · 2026-12-06 · holds · Rock outcrop, cliff and overhang meshes parked

**Decision** (Niklas, 2026-12-06, in P-039's brief). Out of scope for now: rock outcrops as meshes, cliff meshes beside the heightfield, overhangs and arches. The terrain stays a heightfield with landform stamps, edits and props; caves stay with P-025 (WP-2.37), natural landmarks with P-026 (WP-2.38). A later proposal would settle how such a mesh meets the heightfield without seams or z-fighting, how bodies collide with it through the layered ground (D-264), how it holds at distance and what places it. P-039, section 6. Confirmed at the proposal's review (Niklas, 2026-12-06): "We can save outcroppings and overhang until later; we want a good base heightfield."

### D-309 · 2026-12-06 · holds · The interest metric and its targets

**Question.** How is D-307's target measured? **Today** nothing measures the ground beyond 20 m of the walker (P-022's pane and passing rate). **Proposed** (P-039, section 1): a traveler at the run speed (5.5 m/s) with the chase camera's eye looks along the route, sampled every 5 m; a feature (a record from the stamps, the graph or the zone tier, or a form detected on the drawn surface) is in view within ±36° of the heading, in line of sight, at a legibility of at least 24 effective pixels (P-026's measure); its first sample in view is a beat, a kind counting again only after 30 s unless its size class differs; a reveal (the sight distance growing threefold to over 1 km within 50 m) is a beat. Targets on roads and paths: median gap at most 12 s, 90th percentile at most 20 s, longest 45 s, at most 15% of travel time in gaps over 20 s, a feature in view on at least 90% of samples; one quiet stretch per 10 km of route, up to 90 s, on flat land that ends in a reveal or a landmark. **Options.** (a) As proposed. (b) Records only, no detector: cheaper, but it measures intentions. (c) The walk speed instead of the run: five times the features for the same gaps. **Recommendation.** (a).

**Decision** (Niklas, 2026-12-06). (a): "Interest metric sounds good."

### D-310 · 2026-12-06 · holds · How the relief at 50 to 500 m is boosted

**Question.** Below the last baked octave (144 m) and above the meso band, the ground is interpolation (render detail adds 6 cm at 100 m on level ground, D-175). **Options** (P-039, section 2). (a) More noise octaves. (b) A band-pass gain on the level-6 data (σ 100 to 250 m, gain 0.4 to 1.2 by landform kind), amplifying the forms erosion left. (c) Spurs and hollows along the fall line, 100 to 300 m apart, 3 to 15 m deep by rock and climate. (d) Stamps only. **Recommendation.** (b) and (c) together, with the stamps on top: slopes under 45° on soft ground, no gain in channels, floodplains, folds and corridors, at most 25 m at the 95th percentile; a `GENERATOR_VERSION` bump and roads aligned anew.

**Decision** (Niklas, 2026-12-06). As recommended: "We should have lots of interesting shape of the ground", and the world takes its shape from terrain features.

### D-311 · 2026-12-06 · holds · Landform stamps as a point process with records in the graph

**Question.** Small landforms today are fields of noise that nothing can count or name. **Proposed** (P-039, section 3): a stamp kind has a lattice in integer face coordinates and an integer hash per cell (stream `landform-stamps`); gates on quantized lithology, masks, climate and slope decide bit for bit on the CPU and the GPU; kinds group as swarms, chains, flights or rings; six profiles draw them; the tile kernel evaluates stamps of 100 m and more, the detail kernel those of 12 to 100 m; stamps of 3 m prominence and more become records in `src/world/graph/landforms.ts`. Drumlins become 8 to 45 m high in swarms 200 to 400 m apart, fanning; knolls cluster. **Options.** (a) As proposed. (b) Stamps on the GPU only, no records: cheaper, invisible to the director and the metric. **Recommendation.** (a).

**Decision** (Niklas, 2026-12-06). (a), and the director may nudge the stamps, not only read them (P-039, section 3, item 7: add, remove, move by up to 200 m, scale 0.5 to 1.5 times or turn, under D-045, a few per zone, never the global grid). "We do need more variety": each swarm draws its own parameters and a district noise shifts which kinds lead (P-039, Variation). Dolines, tors and badlands are P-040's rock signatures (WP-2.72, WP-2.73) and take the same records.

### D-312 · 2026-12-06 · holds · P-022's open packages and P-017's micro-relief merge into P-039

**Question.** P-022's meso (WP-2.32) and micro (WP-2.34) packages and P-017's micro-relief (WP-2.15) overlap P-039. **Proposed:** WP-2.15 rescoped to the landform stamps on slopes, rock and sand, keeping D-248's curvature for snow; WP-2.32 kept, adding the depth of ruts, potholes and crown near the eye; WP-2.34 kept for marks, shader pebbles and color per cell in the painted look; the micro-facets removed, since the painted kit's relief does their work and they cost a laptop most of its frame; D-121's hedge banks moved to WP-2.64. WP-2.33, the near cover layer, stays with P-022. **Recommendation.** As proposed.

**Decision** (Niklas, 2026-12-06). As proposed: "Yes, retire micro-facets; we should be able to have interesting details anyway."

### D-313 · 2026-12-06 · open · The human landscape now, keyed to the interim cultural regions

**Question.** P-036 holds road earthworks until history has had its effect (Niklas, 2026-12-05). Do fields and their boundaries wait too? **Proposed** (P-039, section 5): each cultural region gets a field system (open field with ridge-and-furrow, enclosed fields with hedge banks, small walled fields, terraces, basins) and a boundary style, today from the interim style regions (D-171) and from phase 3 from the history's cultures through the same attributes (Rule 14). Ridge-and-furrow 6 to 12 m apart and 0.3 to 0.9 m high in furlongs, with an analytic normal beyond level 12; terraces as an analytic edit; a wall kit. Hollow ways and sunken lanes wait for phase 3 with P-036. **Options.** (a) As proposed. (b) Shading and props now, earthworks after phase 3. **Recommendation.** (a): fields are small earthworks with a cause a player sees today, and the interface lets history take them over.

### D-314 · 2026-12-06 · open · Ponds and brooks

**Question.** Kettle ponds and wet sinkholes need still water 30 to 200 m across; the narrowest river is about 18 m wide (`RIVER_TUNING.minDischarge` 20 m³/s). **Proposed:** ponds as a water level in the stamp's record, drawn from capped lists per level-9 tile (WP-2.63); brooks of 1 to 4 m in the hollows of wet hillsides from a finer flow threshold on the level-6 tiles, as small protected channels (WP-2.65). **Recommendation.** Both, with brooks the first part to drop if WP-2.65 runs long.

### D-315 · 2026-12-06 · holds · P-039's share of the frame against D-289

**Question.** P-039's parts take at most 2.2 ms of GPU time at the G14 reference (P-039, section 7). With the walk at 9.75 ms, the saga's 3.5 ms and the near cover's 2.0 ms, the sum is 17.45 ms against D-289's 14 ms. **Options.** (a) Hold the target; the governor steps P-039's parts in order (the walls' far range, the stream boulders, the meso band's range, the shading's range). (b) Raise the target to 16 ms. (c) Shrink the budgets of P-022 and P-037 to make room. **Recommendation.** (a), measured package by package on `ramble`, since part of the cost pays for itself (cover before terrain, the micro-facets retired, `detailNoise` retired by the brushwork).

**Decision** (Niklas, 2026-12-06). (a), with a condition: "Let's see what the frame budget ends up with; your recommendation is fair, but we really need this to work." Each package meets its own line of P-039's budget table on the G14 before sign-off, and one over its line is made cheaper before it ships; the governor's steps serve adapters weaker than the reference, not the reference.

### D-316 · 2026-12-06 · open · The run order of P-039's packages

**Question.** Where WP-2.61 to WP-2.66 and the rescoped WP-2.15, WP-2.32 and WP-2.34 run. **Recommendation** (P-039, Run order). WP-2.61 after WP-2.60; WP-2.62 and WP-2.63 before WP-2.51, so the painted light and brushwork are judged on the ground they paint; WP-2.15, WP-2.64 and WP-2.32 after WP-2.5; WP-2.65 after WP-2.6; WP-2.34 where it stands; WP-2.66 after WP-2.8. WP-2.67 was reserved and is not used.

_Note 2026-12-06:_ D-319 proposes one run order for P-039 and P-040 together (macro terrain before micro, both before the brushwork); deciding D-319 decides this entry.

## Decisions on P-040, the geology layer

### D-317 · 2026-12-06 · holds · A geology layer

**Question.** The mountains look alike: rock is drawn per coarse cell by noise from the province (`src/world/lithology.ts`), blurred over 15 to 25 km before the erosion sees it, reduced to two blurred scalars (`layered`, `hard`) for the tile kernel, and never read by the terrain shader, which paints rock by slope and aridity (`landShading.ts`); layers are horizontal at a fixed 75 m, and nothing has a dip (P-040's audit). **Decision** (Niklas, 2026-12-06). Wanderglobe adopts a geology layer that replaces the uniform mountains with distinct geology shaping landforms, looks, ecology, culture and narrative. A `geology` stage builds a lithology from a simplified geological history (basement, old orogenies with metamorphic belts, granite plutons and serpentine slivers, layered basins of limestone, sandstone, shale, dolomite and evaporite, volcanic provinces of basalt and tuff, fold belts that tilt the layers, uplift and stripping, surface covers), with bedding and dip, and one rock function answers which rock lies at any point and height. Each rock has a profile: erodibility and talus for differential erosion (cliffs, caprocks, mesas, cuestas, hogbacks), a landform signature, a palette and brush style with bands that follow the dip, soils and vegetation, building stone and resources. The historian and the director read the geology through the world graph; the director may nudge rock locally where a zone comes out bland, under D-045. P-040 (`docs/proposals/P-040-geology.md`) holds the design, the budgets, the benchmark seeds and the packages WP-2.68 to WP-2.77. **Rationale.** One cause for edges, dip, color, soils, stone and stories; rock as a surface property cannot expose a different rock in a valley or tilt a bed, and stamps repeat (P-040, Options).

### D-318 · 2026-12-06 · holds · The karst towers removed

**Question.** `src/world/props.ts` scatters `prop-karst-tower` (one seven-sided column with a green cap, 148 m at scale 1, varied only by scale and turn) on 30% of 190 m cells of wet warm limestone, 3% of other limestone and 22% of shallow sea beside limestone, at heights unrelated to the relief. D-130 already found them out of place. **Decision** (Niklas, 2026-12-06). The current karst towers look bad and are removed: the kind, its spec and far model, the drowned towers and the karst bay's crowding of props (WP-2.68). Karst emerges instead from the limestone profile and the erosion: flow lost underground, dry valleys, gorges where rivers cross limestone, springs at the contact with impermeable beds, poljes, and in the tile kernel dolines, pavements and cone karst; karst caves are recorded as cave systems for WP-2.37, the underground sites of D-115 and P-021's delves (P-040, Karst). The sandstone pillars and inselbergs stay until WP-2.38. Narrows D-130 and WP-2.38, which no longer cover a karst kind. **Clarified** (Niklas, 2026-12-06, on P-040): "of course we may get karst towers from the new more advanced geology; if integrated with the height field, excellent (if it is possible)". It is possible within limits: tower karst returns as a kind of P-039's landform stamps, gated by the rock function (thick, pure limestone with wide joints, a wet warm climate, low ground the erosion left after stripping the cover), drawn into the height field with walls up to about 80° (a 100 m rise over two 3 m vertices at level 12), flat or domed tops that keep their forest, and talus and doline floors between them; undercut bases and overhangs stay out, since rock meshes are parked (D-308). Built in WP-2.73.

### D-319 · 2026-12-06 · open · One run order for macro and micro terrain

**Question.** Where do P-040's packages (WP-2.68 to WP-2.77) and P-039's (WP-2.61 to WP-2.66, WP-2.15, WP-2.32, WP-2.34) go in phase 2's run order (D-091, D-291)? Niklas asked on 2026-12-06 to integrate the two: geology is the macro terrain, micro-terrain the small scale, and the stamps read the rock. This entry answers D-316 for both proposals together. **Today** the packages are in the build order without a place in the run. **Recommendation** (P-040, Macro and micro terrain). After WP-2.60: WP-2.68 (towers out, the baseline) and WP-2.61 (the interest baseline), which measure and remove; then the macro terrain, WP-2.69 to WP-2.71 (the history and rock function, rock in the erosion, layered rock in the kernel); then WP-2.62 (relief at 50 to 500 m) and WP-2.63 (the stamp framework, its gates reading the rock function); then WP-2.72 and WP-2.73 (rock and karst kinds as stamps, karst hydrology, potential caves); then the painted saga from WP-2.51 on, with WP-2.74 directly after WP-2.53 and WP-2.75 with or after WP-2.60's follow-ups; WP-2.76 and WP-2.77 before WP-2.7; P-039's WP-2.15, WP-2.64, WP-2.32, WP-2.65, WP-2.34 and WP-2.66 where D-316's proposal puts them. Macro before micro, and both before the brushwork that paints them.

### D-320 · 2026-12-06 · holds · Every proposal file is named `P-nnn-slug.md`

**Decision** (Niklas, 2026-12-06: "perhaps they should all be consistent"). The five proposals named without their id were renamed: `P-027-living-adventurers.md`, `P-030-magic-and-shards.md`, `P-031-factions-and-borderlands.md`, `P-039-micro-terrain.md` and `P-040-geology.md`, with every reference in the documents updated. The rule in `docs/proposals/README.md` stands for every new proposal.

### D-321 · 2026-12-06 · holds · Generation time is not a concern

**Decision** (Niklas, 2026-12-06, a general rule). World generation may take time. No stage of the physical pipeline, the history simulation or the director has a time budget, and no design gives up quality or depth to generate faster; the result is cached and the world reloads from its seed. Stages still report into the timing report and the build screen shows progress, so a slow stage is seen. Frame budgets during play (D-289) are unaffected. Supersedes D-048 and D-029's clause on a few minutes; generalizes D-208.

### D-322 · 2026-12-06 · holds · Caves as potential caves

**Decision** (Niklas, 2026-12-06, on P-040). A cave cannot be stored in a height field, so the geology does not build caves: it records **potential caves** in the world graph, each with its cause (a karst system from sink to spring, a lava tube, a sea cave, a mine's vein), its mouths on the surface, its rock, levels, joint directions and an estimated extent, and nothing else. The historian and the director pick from them in later stages and turn the chosen ones into dungeons or sites (D-115, P-021, P-025), built as contained shapes by WP-2.37's mesher; a cave may stay empty, a dungeon with nothing in it. Unpicked potential caves leave at most a mouth or a spring on the surface. Built in WP-2.73 (karst) and WP-2.72 (lava tubes, sea caves); mines come from the history (phase 3).
