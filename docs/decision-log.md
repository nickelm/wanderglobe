# Decision Log

Every decision that cannot be derived from the code, with its date, rationale and status. Nothing is deleted: a superseded entry keeps its text and gains a one-line reason and the id that replaced it. An open entry states the question, what the code does today and a recommendation where there is one.

Status words: **holds**, **superseded**, **open**. Ids are `D-nnn` and never reused.

The entries dated 2026-11-26 were written on the day the design document arrived. D-001 to D-025 record what the code base already embodied, taken from the former `CLAUDE.md` rules and the extraction notes (`docs/archive/extraction-notes.md`); D-026 to D-041 record the decisions of `docs/design.md` by section; D-042 to D-051 are the conflicts between the code and the design, of which D-042 to D-047 and D-051 were decided the same day and D-048 to D-050 stay open; D-052 to D-064 record Niklas's answers to the first proposals; D-065 to D-075 his answers to P-016 (2026-11-27); D-076 to D-082 his answers to P-017, terrain level of detail (2026-11-27); D-083 to D-088 record decisions and questions from work packages (WP-1.3, WP-1.5, WP-1.6); D-089 Niklas's answer to P-018; D-090 his answers to P-019, controls (2026-11-28); D-116 to D-122 his answers to P-022, ground detail (2026-11-30). D-148 to D-156 record Niklas's change to the design on 2026-12-01, living adventurers, and D-157 to D-159 the questions it opened (P-027); D-160 to D-165 his revision of the same day (the population field, search and reach), D-166 to D-169 his second review (follow, rally flags, armies, the remains of the fallen), and D-180 to D-183 his third, on 2026-12-02 (graves, retirement, standing orders, flags on the globe, lineage). D-192 to D-216 record his brainstorm later the same day: D-192 to D-199 on living adventurers, D-200 to D-204 and D-210 to D-212 on magic and the shards (P-030), D-205 to D-209 and D-213 to D-216 on factions and borderlands (P-031); D-217 and D-218 are questions the brainstorm opened. Niklas's review the same day decided D-216 to D-218 and accepted P-030 and P-031 (D-219). D-171 to D-174 are questions from WP-2.4, settlement plans from organic cores. D-286 records Niklas's revision of P-037 on 2026-12-05, the painted saga, which retires the faceted look (D-028); D-287 to D-293 are the questions it opened, decided the same day. D-307 to D-316 come from P-039, micro-terrain (2026-12-06): D-307 and D-308 were decided in Niklas's brief, D-309 to D-312 and D-315 at his review the same day; D-313, D-314 and D-316 stay open. D-490 to D-511 come from P-042, terrain edits and stitching (2026-12-11): D-490 to D-499, D-501 and D-502 were decided in Niklas's brief, the rest the same day as recommended.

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

**Amended 2026-12-11 by D-495:** five classes (great road, cart road, track, footpath, game trail), and footpaths edit the ground a little (P-042).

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

**Amended 2026-12-11 by D-494 and D-503:** the structure thresholds become per class (P-042); the tunnels' minimum is D-497.

### D-103 · 2026-11-30 · holds · A floor inside a tunnel for the one height function

**Question.** WP-2.2e draws carved tunnels: a bore along the road's design line, torches, portals, and the terrain opened at each mouth. The one height function (Rule 12) knows only the terrain's surface, so a character walks over the hill, not through the tunnel, and the cameras clear the hill above it. How should the world give a character the tunnel's floor? **Today** nothing does: a tunnel is to be seen, not walked. **Recommendation.** A second, layered query beside the height function: given a position and the height the character stands at, the floor of any tunnel bore that contains it (the aligned tunnel runs, as segments with their design elevation), else the surface. The height function itself stays the surface, so trees, buildings and tiles are untouched; the character controller (`src/game/character/`) and the chase camera ask the layered query. Take it up with the character work that needs it (P-019's later packages, or WP-2.24's movement tuning), and the same query then serves caves and the dwarven halls of later phases.

**Decision** (Niklas, 2026-11-30, accepting P-025): the recommendation holds, as one ground function with layers in `src/world/edits/` (D-111), built in WP-2.35.

### D-104 · 2026-11-30 · holds · Tunnels may be steep; a way to jump to places; delves proposed

Niklas, reviewing WP-2.2e (2026-11-30). **Steep tunnels.** Tunnels may climb steeply, like the reference game's dwarven roads: inside a tunnel the profile may climb at the tunnel grade (25%) whatever the road class's own limit. **Finding places.** He could hardly find a tunnel, and one he found had a malformed entrance: the app gains a way to jump the free camera to the nearest or next tunnel portal or bridge of each kind (the debug panel's Places, `?goto=`), and the render preview a view that frames a world's tunnel portals, to fix the entrances in real terrain. **Delves.** A long tunnel should be able to become a giant dungeon: P-021.

Niklas, the same day: delves are for later (P-021, prioritized); the places become a sightseeing list that grows as landmarks are added, which the player can also start the walk from instead of clicking the map; the history will use these features.

## Decisions on P-025, openings in the terrain

Niklas's acceptance of 2026-11-30 of P-025 (`docs/proposals/P-025-terrain-openings-tunnels-caves-dungeons.md`), after the plan was checked against WP-2.2e on its branch. The ids start at D-110 because parallel branches have taken D-103 to D-109.

### D-110 · 2026-11-30 · superseded · Openings by a fragment-discard mask

The terrain opens wherever a tunnel, a cave or a stair goes underground by discarding its fragments inside the opening's volume, in both terrain passes, at every level of detail, CDLOD included; entrance models with a collar and a throat hide the seams. WP-2.2e's tunnel mouths are the first instance and stand as built. A hole opens only when its interior is resident and where the drawn surface lies within the entrance's collar. A notch edit, holes in the mesh and a stencil cut were weighed and set aside (P-025, _Options_).

**Superseded 2026-12-11 by D-499:** seams are stitched with shared vertices and a hole is topology at every stitched level; no entrance model hides a seam (P-042, from WP-2.97 on).

### D-111 · 2026-11-30 · holds · One ground function with layers

The ground a character stands on is a set of height fields: the terrain outside open openings, tunnel floors, and the levels of caves and dungeons, with floor, ceiling and wall queries in `src/world/edits/` beside the one height function, so the headless game reads it under Rule 6. This takes D-103's recommendation and decides it. Rule 12 is restated when WP-2.35 builds it.

**Amended 2026-12-12 by D-531** (P-043): layer 0 of the edit stack moves the ground sideways; its edits are pure functions of direction and of the unedited height at the direction their displacement names.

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

**Amended 2026-12-11 by D-499 and D-506:** a stitched portal is open wherever it is drawn, so the collar's rule retires for stitched seams with WP-2.97.

### D-262 · 2026-12-05 · holds · The openings' bareness, and where the tunnel records live

**Question** (WP-2.35a). P-025 §1 has `TerrainEdits.cover(dir)` return full bareness inside an opening, so trees, cover and props keep off it as they keep off roads. **Today** the tunnel records are built in the renderer (`src/render/world/infra/tunnelRecords.ts`, pure but under `render`), so `terrainEditsFor` in the world layer cannot see the mouths; trees, cover and buildings keep off portals by the infrastructure's clearings (7 m round the walls, 16 m over the headwall — and, since D-471, down a mouth's whole cutting), and `InfraScene.addSites` adds the same clearings round a site. `TerrainEdits.cover` is unchanged. **Recommendation.** Keep the clearings now; WP-2.35b must move the tunnel records' pure part into `src/world/` anyway (the layered ground reads the tunnels' floors under Rule 6), and with it the openings join `TerrainEdits`, for its cover and its ground queries.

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

### D-272 · 2026-12-05 · holds · The objects' painterly treatment

**Question** (P-037, WP-2.49). Which treatment do buildings, bridges, props and figures take: today's facets (A), soft forms with brushed color (B, C), or none of them? **Today** (built behind a switch, off by default: `?objects=a|b|c`, the render preview's `TREATMENTS=`, the debug panel's _Painterly study_; `src/render/common/models/painterly.ts`): A is the scene as before. B and C give every model a second normal, smoothed across edges under 55° and kept at sharper turns (`softNormals`); color brushed in object space as two layers of warped daubs in three tones of the face's color (0.84 to 1.1 of it), fading out between 35 and 180 m; Lambert light on the soft normal with the terminator softened (a share of the sun to 0.3 of full, from 7° behind the edge) and a warm rim toward the sun at 0.35. B keeps an outline at 0.6 of today's width in the object's own dark tone (its color to the power 1.35, times 0.42, lit like the object); C drops the outline and darkens the faces turned away from the eye by up to half. The planned towns' buildings, the structures (houses, keeps, wall kit), bridges, the tunnel portals' masonry and the walker take it; trees and ground cover do not (trees have been painterly since WP-2.46). **Options.** (a) A: keep today's facets and ink. (b) B. (c) C. (d) B near the camera and A beyond a few hundred meters (the brush fades by 180 m already, so this is close to (b)). **Recommendation.** (b), built with P-028's chunkier houses in one package, after reading the sheets: B's brushed walls read as painted within about 150 m (the green, the walker, the walled town from its road), and its softer light warms the shaded side of a roof, since a roof's ridge turns by less than 55° and its two slopes share the soft normal near it; that softens the roofs' ridges more than may be wanted, and the crease is the first thing to tune (a crease of 35° would keep the ridges). From afar (the mountain view, the farm from 35 m up) A, B and C are nearly alike, so the choice is made up close. The cost is below what lavapipe resolves (WP-2.49's note).

**Decision** (Niklas, 2026-12-06). As recommended: (b), soft forms and brushed color; WP-2.55 builds the painted objects on it, with P-028's houses, under the painted saga (D-286).
**Reopened 2026-12-06 by D-328 (open):** Niklas reconsiders the brushed color on the houses; homely houses without daubs are the recommendation.

### D-273 · 2026-12-05 · superseded · The outline

**Question** (P-037). What becomes of the ink outline (`visual-style.md` principle 35: `#1A1B1D`, 1.5 to 2 px)? **Today.** As principle 35 says, unless the study's switch is on (D-272). **Options.** (a) Ink as today. (b) Thin (0.6 of today) and tinted from the object's own dark tone (treatment B). (c) None, edges darkened in the shading (treatment C). **Recommendation.** (b), to be checked in the browser at full resolution: at the sheets' 640 × 360 the thin tinted line is barely a pixel and B and C look nearly alike, while A's black line is what makes the objects read as drawn toys. The line keeps silhouettes against the sky and dark walls apart from dark walls behind them at full resolution; if it still reads as a drawing there, (c).

**Decision** (Niklas, 2026-12-06). Signed off as recommended, (b), with WP-2.49; superseded by D-287, decided the same week for the painted saga: the ink outline goes from every world object.

### D-274 · 2026-12-05 · holds · How the grass carpet is drawn

**Question** (P-037, WP-2.33, D-118). Instanced clumps (G1), shells (G2), or clumps near and shells beyond? **Today** (built behind a switch, off by default: `?grass=g1|g1d|g2|mix`, `TREATMENTS=`; `src/render/world/ground/grassLayer.ts`): a field round the camera on the cube face's 1 m lattice, rebuilt when the eye moves 4 m, says where grass grows and its color: open, green ground (the biome's color, the painted ground's material), none under closed forest, on paved ground or a planned town's streets and buildings, little on fields and water, full on a town's greens and parks. G1 draws clumps of seven wide, blunt blades (42 triangles), dark at the base and light at the tip, bending with the weather's wind as the ground cover does, with gusts rolling as waves of 9 and 31 m; G2 twelve shells cut into elliptic blade sections, seven to the meter, the top layers sinking over the last third of their range so they meet the painted ground with no line. **Options.** (a) G1 alone. (b) G2 alone. (c) G1 near, G2 beyond (`mix`). **Recommendation.** (c). G1 alone hides the ground only within its range and ends in a visible edge at 30 to 40 m; G2 alone is cheap and hides the ground but reads as a combed carpet with rows near the feet and moves as a sheet; the mix has G1's blades and motion near the camera and G2's cover beyond, with the shells' fade hiding the end.

**Decision** (Niklas, 2026-12-06). As recommended; the carpet ships in WP-2.33 under the rules of D-304.

### D-275 · 2026-12-05 · holds · The grass carpet's density, range and budget

**Question** (P-037). How dense, how far, and at what cost? **Today** (the study's settings): G1 at 0.55 m spacing (3.3 clumps to the square meter) to 30 m, or 0.38 m (7 to the square meter) to 40 m; G2 to 60 m; the mix 0.42 m (5.7 to the square meter) to 20 m and shells to 60 m. In the study's views the mix draws 0.15 to 0.7 million triangles of grass; building the field takes 30 to 140 ms on the CPU each time the eye moves 4 m. **Options.** (a) The mix's settings as they are. (b) Denser clumps (0.38 m) to 20 m with shells beyond. (c) As (a), with the field built in a worker or on the GPU (WP-2.33's compute pass) before it ships. **Recommendation.** (a) as the look and (c) as the build: the field's CPU time is a hitch at walking speed and belongs off the main thread; the budget, P-037's 2 ms on the G14 in a meadow, to be checked against Niklas's browser bench (the block in WP-2.49's handover).

**Decision** (Niklas, 2026-12-06). As recommended; the field's rebuild left the frame in WP-2.49's fixes (D-305).

### D-276 · 2026-12-05 · superseded · Where the study's results go

**Question** (P-037, option 1). Once D-272 to D-275 are chosen, which packages build them, and what happens to the study's code? **Options.** (a) A package for the objects with P-028's cozy houses after WP-2.24, the grass carpet folded into WP-2.33 (D-118), the figures with phase 5; the study's switches stay until those packages replace them. (b) As (a), but the study's code removed now and rebuilt in the packages. (c) Promote the chosen treatments as they are, on by default, in a short package now. **Recommendation.** (a): the study's code is the starting point for both packages, and the switches cost nothing while off (the default scene is unchanged by a pixel diff).

**Decision** (Niklas, 2026-12-06). Signed off as recommended; superseded by D-291, which turns WP-2.49 into the saga's benchmark scene and routes the results to WP-2.33 and WP-2.51 to WP-2.59.

### D-304 · 2026-12-06 · holds · The grass carpet takes the ground's own shaded color and grows where the ground is painted grass

**Decision** (Niklas's review of WP-2.49, 2026-12-06: the carpet "should take the ground's own shaded color", no grass on crop fields, rock or under snow, none of the study's green on dry red ground; P-037's painted saga, _Vegetation_: grass takes the ground's shaded albedo, paint included, at the root, and the local up as its normal). A compute pass evaluates each of the carpet's 1 m field nodes with the terrain's own functions: `LandShading.surface` (moisture, farmland, forest, autumn, rock, ice, snow, wetness, in a mode without screen derivatives: the covers' rings sized from the steepness's change between nodes, no snow lip), from the inputs the finest tiles' vertices take (the biome's color with the zone's shift, the slope from the data's graded height without the render detail, the landform masks) and the painted kit (`PaintedGround.sample` at an explicit mip for a node's meter). The clumps and shells take that albedo, shaded dark at the base and light at the tip round it (0.7 to 1.1, so the visible mean stays the ground's), and the ground's normal. How much grows is the paint's own grass weight (pasture included, no crop, stubble or plowed fields, no forest floor under the closed canopy), none under snow or bare ice, thinner past a slope of 0.7, a few tufts (7%) on rock; water, roads, paving and a planned town's streets and buildings stay off as before, its greens and parks full in the green's and the park's ground color. **Rationale.** One source of color and cover: approaching changes the ground's form, not its hue, and the carpet keeps off what the ground shows as not grass, whatever a biome's label says. Measured in WP-2.49's fixes (`tools/grassfix.preview.ts`).

### D-305 · 2026-12-06 · holds · The carpet's field off the frame: incremental and budgeted rather than a worker

**Question** (D-275 option (c): the field built in a worker or on the GPU; Niklas's G14 run of 2026-12-06: frames over 10 ms of CPU from 8 to 132 of about 7,800 with the mix, up to 44.6 ms). **Today.** The clumps are placed on the GPU (one instance per cell of their lattice, jittered and kept in the vertex shader, no CPU list), the roots' color and density in a compute pass, and the field's nodes on the main thread only where they are new: the patch shifts when the eye moves 4 m and keeps the nodes it has, about 500 new ones a shift, computed nearest first within 2 ms a frame (`FIELD_BUDGET_MS`), and the whole patch again in the background every 6 s for towns planned since. A first build (a jump, the carpet switched on) is computed whole in one frame. **Why not a worker.** A node's height is the finest facets' (`displaySurfaceAt`), which needs the terrain's resident data tiles and the terrain edits' closures (road corridors, pads), both on the main thread; the town's plan (`grassTester`) is the city layer's. A worker would need copies of those per tile. **Options.** (a) As today. (b) A worker fed the data tiles and a serialized copy of the edits near the eye. (c) Heights on the GPU from the shared grid's tile pool. **Measured** (the walk path headless on lavapipe, 928 frames, where the CPU per frame is 19 ms at the median without grass): frames over 45 ms of CPU 1 without grass, 120 with the mix before the fixes, 26 after; the maximum 45, 458 and 66 ms. **Recommendation.** (a), checked against the G14's count of frames over 10 ms in Niklas's next browser bench; (c) if WP-2.33's carpet needs its heights where tiles are still building.

**Decision** (Niklas, 2026-12-06). As built: "sounds good, works well, agree", from his G14 runs.

### D-306 · 2026-12-06 · holds · The carpet's kinds by climate

**Question** (Niklas, 2026-12-06: "the nature of the grass could also shift, not just in color but also in shape: low heather or spotty chaparral or sagebrush adorning rocks and mountains depending on climate, or moss and/or lichen"). **Today** (prototyped in WP-2.49's fixes, behind the study's switch; `GrassLayer.kinds`, 1 on): the same clump model shaped per kind from the roots' covers and climate: meadow grass where the ground is painted grass; low heather (0.45 of the height, 1.35 of the width) where the year's mean is under about 9 °C and the climate wet, on grass and on bare ground; sparse scrub (a third as dense, 1.25 high and 1.7 wide, its tips a little toward sage) on dry, bare ground short of the sand sea; tufts on rock. All take the ground's color. Moss and lichen are not built. **Options.** (a) Keep the kinds as one model shaped per kind. (b) A model per kind in WP-2.33 (heather as a dome of short stems, scrub as a branching shrub, moss as a low shell of patches on rock and the forest floor). (c) Grass alone. **Recommendation.** (b) in WP-2.33, starting from (a)'s rules for where each grows: the prototype shows the rules place the kinds well (heather on the moorland of seed 1983's alpine view), while one model stretched reads as squat grass rather than heather.

## Decisions on P-037, the painted saga

**Decision** (Niklas, 2026-12-06). As recommended: (b), a model per kind in WP-2.33, from the prototype's rules for where each grows.

### D-286 · 2026-12-05 · holds · The painted saga; the faceted look retired

**Decision** (Niklas, 2026-12-05, revising P-037). "Wanderglobe looks like a painted saga: sturdy, simple forms, brush-textured materials, real light and deep atmosphere, with a colour script for every zone. The faceted look is retired." Painterliness lives in materials, light and fog, not in a screen-space filter; full-screen painterly filters such as Kuwahara are out (they smear structure, cost too much in the browser and shimmer under camera motion). References: "Remains" by Sophie Rose Stübinger, The Long Dark, Studio Ghibli backgrounds and the Hudson River School. The principles: brush-textured materials in world space (triplanar where needed) with color variation and gradients, soft shading ramps and smooth normals throughout; brushstrokes oriented by the terrain's slope and flow; one real sun with soft shading and long cast shadows; strong aerial perspective and a tinted height fog; grass and cover that take the ground's color, with upward normals on grass and flower cards and clumped, spherically shaded canopies; painted clouds within the existing cloud and weather system; a soft, warm full-screen glow tuned per zone; a color script per zone (a complementary pair, fog color, bloom strength, mood), modulated by time of day, weather and shards; characters, mobs and spell effects crisper and more saturated than the world. The third-person camera of D-028 holds. Supersedes D-028, D-230's clause on models, and P-037's first framing (realistic ground with painterly objects). `docs/design.md` Section 3 follows; `docs/visual-style.md` describes the code and changes with each package. P-037 holds the audit, the rules and the packages.
**Its clause on brushstrokes oriented by the terrain superseded 2026-12-06 by D-327:** no brush strokes on the terrain; the ground keeps its painted kit and textures.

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

**Executed** 2026-12-10, with WP-2.82, ahead of the color script (WP-2.57). Niklas's second browser pass through a bore read the grain as a fault — "the texture is flickering with a greenish tint... throughout the whole tunnel" — for a bore's walls are the grain's worst case: dark, smooth, and lifted three stops by the indoor exposure (D-266), where the crawling noise reads as z-fighting; outside, the world's own textures had hidden it. A probe in the built app (three frames 400 ms apart, 150 m into a bore) measured the whole frame moving about 0.4 of an 8-bit step per channel with no large per-pixel swaps — no geometry fights — and `grain` now defaults off in the pipeline; the dither stays, as decided.

### D-291 · 2026-12-05 · holds · WP-2.49's scope and the saga's packages in the run order

**Question.** WP-2.49 was a study of three object treatments and four grass treatments (P-037's first version); the direction is now decided. What does it become, and where do the new packages run? **Recommendation.** WP-2.49 becomes the benchmark scene and style frames (the `saga` stills and path, today's look measured, prototypes of terrain brushwork, the deep air and the glow behind switches), keeping its place after WP-2.36b. Then WP-2.51 (the painted light), WP-2.52 (the deep air), WP-2.53 (the brush kit and terrain brushwork), WP-2.57 (the color script), WP-2.58 (the soft glow), WP-2.54 (vegetation in the paint), WP-2.55 (painted objects) and WP-2.59 (readability), before WP-2.24; WP-2.56 (painted skies) right after WP-2.10. WP-2.33's grass carpet and WP-2.50's distant forest follow P-037's vegetation rules. If WP-2.49's first version is already under way on its branch, its renders and measurements carry over into the revised package.

**Decision** (Niklas, 2026-12-05). As recommended. WP-2.49 takes the revised scope; what its branch already built for the first version (the grass carpet's treatments, switches and sheets, `e3c94ed` on `claude/vigilant-bohr-26kl2c`) carries over into it and into WP-2.33. The run order: WP-2.49, WP-2.51, WP-2.52, WP-2.53, WP-2.57, WP-2.58, WP-2.54, WP-2.55, WP-2.59, then WP-2.24; WP-2.56 after WP-2.10.

### D-292 · 2026-12-05 · superseded · The flow field for the brushwork

**Question.** Strokes on flats and valley floors follow the drainage. The drainage (priority flood, D8, flow accumulation) lives on the CPU on the global grid, about 1.5 km per cell; nothing of it reaches the terrain shader. Where does the flow come from? **Options.** (a) Upload the global grid's flow direction and accumulation once as a cube-face atlas (about 6 MB), read by the coarse octaves (64 m and up), bent toward the nearest river segment from the tile's existing segment lists; the fine octaves use the fall line, which is the flow at the scale of the tile's gullies. (b) The tile kernel bakes a local flow field per tile from its own heights: finer, but flow accumulation does not stop at a tile's edge, and it changes the tiles (`GENERATOR_VERSION`). **Recommendation.** (a): no change to the world's pipeline or its cache; (b) only if WP-2.53's stills show the valley floors' strokes too coarse.

**Decision** (Niklas, 2026-12-05). (a): "Yes, global drain gives brush strokes." The global grid's flow direction and accumulation reach the terrain shader as a cube-face atlas; no `GENERATOR_VERSION` change.
**Superseded 2026-12-06 by D-327:** the terrain takes no strokes, so the brushwork needs no flow field; no atlas is built.

### D-293 · 2026-12-05 · holds · How strong the air is

**Question.** Since WP-2.9 clear air shows about a third of the consistent in-scatter while the path is thin (`aerialGain`, `CLEAR_AIR_HAZE` in `src/render/world/atmosphere/`), so the ground keeps its hue for some 20 km, "hard, saturated ground under a soft sky". The painted saga asks for strong aerial perspective, with distant ranges stepping down in value toward blue-gray. **Recommendation.** Keep today's third within the play field (about 1.5 km), so the ground a player walks and fights on keeps its colors; rise steeply toward the consistent amount between 1.5 and about 10 km; beyond, the consistent amount shifted toward the script's `far` color; each zone's script scales the middle and far parts (`air.aerial`). Judged on the benchmark's value-plane and play-field checks.

### D-323 · 2026-12-06 · holds · The deep air's fog: where its base sits

**Question** (WP-2.49's prototype of WP-2.52, `TRY=sagaAir`). The analytic height fog needs a base height to pool below. **Today** (behind the switch, off by default; `deepAerial` in `src/render/world/atmosphere/atmosphere.ts`, `DEEP_AIR`): one base for the whole frame, the mean ground round the camera (the center and rings at 2, 5 and 10 km, eight directions each, sea as 0), set where the paint frame is placed; a density of 4e-5 per meter at the base, falling off over 180 m above it and growing below it to 1.5 scale heights; lit by the sun through the air at the eye and the sky, tinted warm toward the sun and cool away. The sky gets neither the fog nor the far shift. In the sheets the fog veils the low ground in front of a range (seed 1983's lake shore, seed 7's valley) and leaves the play field's colors as they were (lower 40% of the frame at 92 to 101% of today's saturation, `checks.md`), but where the eye stands in a basin below its surroundings' mean (seed 7's range from the dry lake bed) it washes the whole middle distance to one milky value, and the base moves when the eye moves. **Options.** (a) Keep the mean ground round the camera, eased over time. (b) A base per zone from its color script (D-288, D-293), eased across zone borders, with the mean ground as the default until scripts exist. (c) A base per point from the global grid's smoothed height (a fog that follows valleys everywhere), sampled per vertex. **Recommendation.** (b) for WP-2.52, with the density capped where the eye stands below the base (the pool's 1.5 scale heights is too much there), and (c) measured as an option: it is the only one that pools fog in every valley of a wide view, at one texture fetch per vertex.

**Decision** (Niklas, 2026-12-06, at WP-2.49's review). As recommended, on the condition that the player can switch the fog off (a setting) and that it lessens up close: "The saga fog is kind of nice as long as it can be deactivated later when I look closely." WP-2.52 builds (b) with the cap, measures (c), and adds the setting and the fog's easing within the play field.

### D-324 · 2026-12-06 · superseded · The strokes' anchoring and strength

**Question** (WP-2.49's prototype of WP-2.53, `TRY=sagaStrokes`). **Today** (behind the switch, off by default; `src/render/world/terrain/sagaStrokes.ts`): the strokes are drawn in the painted ground's frame (D-244), which wraps every 512 m as the eye moves, and the turned lattices do not divide that period, so the strokes jump where the eye crosses a wrap; they follow the contour from the smooth normal and the frame's first axis on flats (the flow atlas of D-292 is WP-2.53's); they take the open ground (the paint's grass and its bare dirt off roads), so they also cross a track drawn as paint without a road share (seed 7's meadow). At full strength, three tones of 0.72 to 1.24 of the ground's color, they read at 640 × 360 as faint oriented streaks within a few hundred meters and disappear in the distance. **Options.** (a) Each octave anchored in a frame of its own whose period the octave's lattice divides, re-based only when the eye is far from it. (b) Anchored on the cube face's coordinates in float64 on the CPU, passed as an offset per tile. **Recommendation.** (b): the tiles already carry their face coordinates, and an offset per tile anchors every octave without a wrap; the strength to be set on the G14 at full resolution, where a stroke 40 pixels long is a third of the size it has in the sheets.
**Superseded 2026-12-06 by D-327:** declined with the strokes, which are dropped (Niklas: "The strokes are not good; for one thing, they nix the textures we had on the ground. Drop them."); the prototype is removed.

### D-325 · 2026-12-06 · holds · The soft glow's knee and cap

**Question** (WP-2.49's prototype of WP-2.58, `TRY=sagaGlow`). **Today** (behind the switch, off by default; `GLOW` in `src/render/world/post/postPipeline.ts`): a second bloom chain, one level wider than the bloom's, of the light above an exposed luminance of 0.4 with a soft knee, tinted warm, added at strength 1 and capped per pixel at 12% of white and at a quarter of the pixel's own exposed luminance, so dark pixels take almost none. It halos the sun, a bright tower against a dusk sky and the brightest roofs; it costs a chain of its own rather than sharing the bloom's downsamples, as P-037's budget assumes. **Options.** (a) Keep the cap by the pixel's own light (shadows stay dark by construction). (b) Cap only at 12% of white and mask the shadows by depth instead. (c) Share the bloom's downsamples, a second threshold read from the same chain. **Recommendation.** (a) with (c), and the share of the pixel's own light lowered where the frame is bright: in WP-2.49's clean check no pixel rises by more than 5% of white (P-037 allows 12%), but the darkest decile rises by 2.4 to 2.6% in three of 26 views (the range at noon in both seeds, seed 1983's snow), where the darkest tenth is bright water or snow and a quarter of its own light is too much; sharing the downsamples is what P-037's 0.4 ms assumes.

**Decision** (Niklas, 2026-12-06, at WP-2.49's review). As recommended, on the condition that the player can switch the glow off (a setting): "Glow is nice; as long as it can be disabled." WP-2.58 builds (a) with (c) and the setting.

### D-326 · 2026-12-06 · holds · What to tune first

**Question** (WP-2.49: a note on what to tune first). **Recommendation.** The deep air first (WP-2.52, D-323): it changes the most in the sheets for the least cost, and its failure, a milky middle distance when the eye stands low, is the most visible; then the brushwork's anchoring and strength (D-324), judged at full resolution, since at the sheets' size it barely reads; the glow last (D-325), which passes its check but for the brightest frames. The readability figures, dark today, stand at about 3:1 against seed 1983's forest (2.8 to 3.9) and well above it against snow (8 to 10), but at 1.1 to 2.2 against the sunset in both seeds and every treatment, which WP-2.59's figure material and rim have to answer, not the air or the glow.

**Decision** (Niklas, 2026-12-06, at WP-2.49's review). Holds, amended: the air first, then the glow; no strokes (D-327).

### D-327 · 2026-12-06 · holds · No brush strokes on the terrain

**Decision** (Niklas, 2026-12-06, at WP-2.49's review of the strokes prototype): "The strokes are not good; for one thing, they nix the textures we had on the ground. Drop them." The terrain takes no brush strokes; the ground keeps its painted kit (WP-2.43, D-237 to D-241), its textures, accents and second layer, and `detailNoise`. The prototype (`terrain/sagaStrokes.ts` and its switches) is removed. Supersedes D-292 (no flow atlas), D-324, and D-286's clause on brushstrokes oriented by the terrain. **WP-2.53 narrows** to what remains of it without terrain brushwork: the faceted ground's last pieces retired under D-286, smooth road profiles in place of the faceted ruts, crown and potholes, and the micro-facets removed. The brush kit (stroke sets in a texture array) is not built there: the terrain was its main user, and whether objects take brushwork at all is D-328; if they do, WP-2.55 builds the kit it needs. The flow atlas, the orientation field, the octaves by footprint, the daubs' replacement and the retirement of `detailNoise` and the kit's second layer leave the package, and with them its stability check and the brushwork's 1.5 ms in P-037's budget. WP-2.74 (P-040) puts its rock palettes in the painted kit's rock materials instead of the brush kit.

### D-328 · 2026-12-06 · holds · Brushed objects or homely houses

**Question.** D-272 chose treatment B for the objects (soft forms, color brushed in object space as daubs in three tones, wrapped light), for WP-2.55 with P-028's houses. At WP-2.49's review Niklas reconsidered it: "And it is making me reconsider the strokes on the houses. More homely houses may instead be the answer." Do the objects take brushed color (B), or homely houses (P-028: chunkier, cozier forms, soft shading, no brush daubs)? **Today.** B behind `?objects=b` (`src/render/common/models/painterly.ts`), off by default; the scene draws the faceted models with the ink outline, which goes with WP-2.55 (D-287). **Options.** (a) B as decided in D-272: brushed daubs on the walls and roofs. (b) Homely houses: P-028's proportions and warm palette, soft normals and wrapped light as in B, flat color per part with gentle gradients, no daubs. **Recommendation.** (b): homely houses with soft forms and wrapped light, no daubs, built with P-028 in WP-2.55. The terrain has no strokes now (D-327), so daubed walls would be the only brushwork in the frame and would set the houses apart from the ground they stand on; B's soft normals and light carry most of its warmth without the daubs, and P-028's forms carry the coziness. If chosen, D-272's clause on brushed color is superseded and WP-2.55 builds no brush kit.

**Decision** (Niklas, 2026-12-06). As recommended: homely houses (P-028) in WP-2.55, no brush daubs; their surfaces take procedural material textures (D-331).

### D-331 · 2026-12-06 · holds · Procedural textures on objects and trees

**Decision** (Niklas, 2026-12-06). "Houses and trees and tree trunks and other objects should likely have procedural textures as well; we have moved away from flat shading." Objects and trees take procedural material textures generated in code, as the painted ground's kit does (WP-2.43, WP-2.44): plaster, stone, timber, thatch and roof tile on houses, walls, bridges and portals; bark on trunks and branches; the crowns' foliage. Textures are material textures in the ground's manner (variation in tone and grain, joints, courses, planks, reeds), not brush daubs (D-327, D-328), and fade to the material's mean color with distance as the ground's kit does. WP-2.55 builds them for the objects with the homely houses; WP-2.54 for trunks and crowns. **Today.** Objects are flat-shaded, one color per face, with baked ambient occlusion; trunks are flat-colored.

### D-335 · 2026-12-06 · holds · The painted ramp's classes and shape

**Question.** P-037 gives the ramp R = ease((N·L + w) / (1 + w), s) and a table of w, s and the shadow share per surface, but not the ease's shape, which surfaces of the code take which row, or values for every row. WP-2.51 had to choose. **Today** (WP-2.51, `RAMP` in `src/render/world/lighting/planetLighting.ts`). (a) The ease is the identity above s/2, zero below −s/2 and the parabola (t + s/2)² / 2s between, continuous with its slope at both ends; a face toward the sun takes all of the light, and w = s = 0 is Lambert. (b) The land blends three rows per pixel by its rock and snow shares: the ground's (0.10, 0.15, 0.5) for meadow, fields, dirt and roads, rock's (0.05, 0.10, 0.6), snow's (0.20, 0.25, 0.7); sand, layered sandstone and the forest floor have no row of their own yet (the land has no sand share; the floor is under the shell). (c) The ground cover's plants (tufts, flowers, ferns, reeds, bushes) take the bushes' row (0.50, 0.40, 0.6), its stones, wood and mushrooms the boulders' (0.05, 0.12, 0.6); landform props the boulders'. (d) The built kit (buildings, walls, bridges, portals, the city's plans, the bores' outside light) takes the ground's row, which is also the default for any material that names none (debris, scorch marks, grass, the painterly study's treatments). (e) The walker takes the figures' row (0, 0.08, 0.4) without the rim, which waits for WP-2.59. (f) Smoke puffs, which P-037 gives only "soft ramp", take (0.50, 0.40, 0.5) between the old bands' floor (0.12) and peak (1). (g) The water's body keeps Lambert; ice takes snow's row. (h) The forest (crowns, shell, impostors) passes `RAMP.lambert` and keeps WP-2.50's own wrap and no tint, so it is unchanged until WP-2.54. **Recommendation.** Keep (a) to (g); review the plants' wide wrap (c) on the tufts in stills 1 and 2, which lightens their shaded sides most of all; give sand and the forest floor their rows when the land has the shares (WP-2.54 for the floor); decide (h) in WP-2.54, where the crowns take P-037's (0.50, 0.40, 0.6) and the tint, so the forest's shade and the ground's agree.

**Decided** 2026-12-07 with WP-2.51's sign-off (Niklas: "Keep the painted light"): (a) to (g) as built; (h) is decided in WP-2.54.

### D-336 · 2026-12-06 · holds · The shadow tint until the color script

**Question.** P-037 moves the sky's light on the shadow side toward the script's shadow tint by `shadowDepth · (1 − R)`, and the table's "shadow" is each class's share; the script arrives with WP-2.57. What tint, how strong, and what counts as shadow until then? **Today** (WP-2.51). The tint is P-037's example script's `#4E6A92`, taken as a hue: the sky's light moves toward the tint scaled to the sky light's own luminance, so the shadow side turns cooler and never darker (`shadowSky`). The amount is the class's share × `shadowDepth` (a uniform, 1 until the script scales it per zone) × (1 − R × the terrain's shadow): a surface turned from the sun or in a mountain's shadow takes it, a lit one none. The clouds' shadow does not count, so an overcast day stays gray rather than turning blue; under a clear sky the sky's light is already blue, so the tint shifts it by little (in the light's test, the ground in a mountain's shadow at a 10° sun goes from blue/red 3.3 to 3.4). **Recommendation.** Keep the tint as a hue with the luminance kept, and the class's share as the base that the script's `shadowDepth` scales (1 the default, so P-037's example 0.55 halves it); count the clouds' shadow only if the script asks for cool cloud shadows on a clear day; judge the strength on the stills under a low sun before WP-2.57 sets per-zone tints.

**Decided** 2026-12-07 with WP-2.51's sign-off: as recommended. Niklas found the painted light subtle in his runs on the G14; a stronger shadow color is the color script's (WP-2.57).

### D-337 · 2026-12-06 · holds · The object shadow map within 120 m

**Question.** P-037 asks WP-2.51 to measure one shadow map of about 2,048² within 120 m as an option for the quality tiers (trees on the ground, a house on its yard). **Today.** Not built. Every lit material shades itself through `PlanetLighting` and three's lights and shadows are not used; the casters are instanced meshes whose positions come from their own vertex nodes (the forest's trees with their wind and tiers, the impostors, the ground cover, props, the city's buildings, bridges, the walker). A depth pass from the sun needs a depth-only variant of each of those materials, carrying the same vertex node, and a lookup in `PlanetLighting.at` with a filter; the largest caster is the forest, whose code WP-2.51 does not touch, and lavapipe could not measure the 0.2 ms budget of the G14 against its own spread (17% between identical runs in WP-2.49). **Recommendation.** Build it as its own small package after WP-2.54 (when the forest's materials are rebuilt anyway) or with WP-2.59's contact shadows: a sun camera snapped to texels round the walker, one depth pass of the casters' position nodes within 120 m, a 3 × 3 filtered lookup multiplied into `at().terrainLit` (so the shadow tint follows it), off by default and switched on by the quality governor's top tier; measure it on the G14 first.

**Decided** 2026-12-07 (Niklas, at WP-2.54a's sign-off: "trees need to cast a shadow too"): as recommended, as its own package, WP-2.78, after WP-2.54b; the forest first among the casters; measured on the G14.

### D-332 · 2026-12-06 · holds · The grass carpet on by default

**Question.** Niklas (2026-12-06) asked that the grass carpet work be "committed and merged and made the default", and found that the carpet matches the ground so closely it reads as texture: "the contrast might be too low". Is the carpet on in the default world view, and at what contrast between the blades' roots and tips? **Today** (branch `grass-default`). The mix (D-274: G1 clumps to 20 m, G2 shells to 60 m) with the fixes of D-304 and D-305 and the kinds by climate of D-306 (heather, scrub, tufts on rock) is the default in the app, the render preview and both benchmarks (`GrassLayer.mode`, `DEFAULT_GRASS`); `?grass=off|g1|g1d|g2|mix`, `GRASS=` in the render preview and the debug panel's _Painterly study_ folder pick a treatment, `OFF=grass` (`?benchOff=grass`) switches it off in the benchmarks, and the treatments stay trials (`TRY=grassMix` and the rest). The blades' shade runs from a darker root to a lighter, slightly warmer tip round the ground's albedo, a tuning value (`GrassLayer.contrast`, `TIP_CONTRAST`; `?grassTips=`, `GRASS_TIPS=`, `TREATMENTS=mix+tips<n>`, a slider in the panel): at 0 the study's 0.7 to 1.1; per unit the root 0.06 darker, the tip 0.15 lighter and warmer by 5% (red up, blue down). The color still comes from the ground under each blade (D-304). **Options.** (a) On by default at tip contrast 1 (0.64 to 1.25). (b) On at 0, the study's ramp. (c) On at 2 (0.58 to 1.4). (d) Off by default until WP-2.33. **Measured** (`tools/out/grassdefault/`, `index.md`; seeds 1983 and 7, the views of `VIEWS=grassfix` and the saga's stills 1 and 2, 640 × 360). The local contrast in the frame's lower half (the mean difference of luma from its 5 × 5 neighborhood) on the meadow of seed 1983 is 6.6 without grass, 7.7 at 0, 8.7 at 1 and 9.5 at 2, and the lower half's mean luma rises by about 1.5 points per unit (seed 1983's meadow 42.6, 44.1, 45.6 against 40.6 without); at 2 the tips read as a light sheen over the meadow and the green and the mean drifts a good step above the ground's, at 1 the blades read as blades at walking height while the carpet keeps the ground's hue. **Cost** (the walk path headless on lavapipe, 320 × 176, a frame every 0.1 s, 928 frames, two runs each of `OFF=grass` and the default, `tools/out/grassdefault/bench/`): lavapipe's spread between identical runs is large, the GPU wait at the median 1,455 and 867 ms and the CPU per frame 27.0 and 19.9 ms without grass, so only the pairs run back to back compare. Within each pair the carpet adds 14% and 20% to the GPU wait at the median, 4.3 and 2.2 ms (16% and 11%) to the CPU per frame at the median, 0.76 million triangles and two draw calls; frames over 45 ms of CPU 49 and 0 without, 128 and 14 with; the maximum in the quieter pair 45 and 62 ms. The tip contrast is a few multiplies per fragment and does not show. The G14's cost is to be measured in the browser (`npm run bench`, `OFF=grass` against the default). **Recommendation.** (a): the carpet on by default as the mix, tip contrast 1; WP-2.33 still owns the near cover layer and builds the per-kind models of D-306 on it.

**Decided** 2026-12-07: (a), the carpet on by default as the mix at tip contrast 1 (Niklas: "I'm glad the grass carpet is in").

### D-340 · 2026-12-07 · holds · WP-2.54 split into WP-2.54a and WP-2.54b

**Question.** WP-2.54 (vegetation in the paint) holds the trees, the forest's light, the forest floor and the whole ground cover: too much for one review, which `CLAUDE.md` asks to split before it starts. **Today** (2026-12-07). Split in the build order: WP-2.54a, trees and the forest floor (bark, leaf clusters on the crowns carried into the impostors and the shell, D-335 (h), the transmitted rim, the forest floor and its tufts in the grass carpet), built; WP-2.54b, ground cover in the paint (cover blades taking the ground's albedo at the root, upward normals for grass, flowers and reeds, bushes as clumps with spherical normals), open. WP-2.54's _done when_ splits with it: the forest edge's seam (still 2) and the crowns at 2, 50 and 350 m to WP-2.54a, the cover to WP-2.54b; P-037's 0.6 ms is the two together. **Recommendation.** Keep the split; WP-2.54b next in the run order, before WP-2.55.

**Decided** 2026-12-07 at WP-2.54a's sign-off (Niklas: "D-340 - yes").

### D-341 · 2026-12-07 · holds · The forest's ramp rows and shadow tint (D-335 (h))

**Question** (D-335 (h), decided as WP-2.54's). The forest (crowns, impostors, shell) passed `RAMP.lambert` under its own wrap (`CROWN_WRAP` 0.5) and took no shadow tint. Which rows does it take? **Today** (WP-2.54a, `FOREST_RAMP` in `forestPaint.ts`, `canopyLight` in `canopyPaint.ts`, behind `FOREST_PAINT.light`). Crowns take P-037's row (0.50, 0.40, 0.6) on all three tiers, the shell too (P-037's table gives the shell 0.40, 0.40, 0.6; one row keeps the tiers' hand-overs free of a step in the light, and the wrap is the forest's 0.5 of before); trunks and limbs take P-037's (0.20, 0.25, 0.5), blended by the crown share per pixel; the shadow side's sky light leans toward the shadow tint by the row's share as the ground's does (D-336). The conifers' fill (D-255, `crown.fill`) stays as a floor under the ramp, and trunks take a fill of their own, 0.3 of the sunlight on their side turned from the sun (`FOREST_RAMP.trunkFill`), so a trunk against the light is dark brown with its bark showing instead of black (P-035's known gap). With the switch off, or the painted light off (`?light=lambert`), the forest's light of before exactly. **Recommendation.** As built.

**Decided** 2026-12-07: as recommended (Niklas: "yes to your recommendation").

### D-342 · 2026-12-07 · holds · The transmitted rim on crowns against a low sun

**Question** (P-037, _Vegetation_: a warm transmitted rim lights the edge of a crown seen against the sun). D-281's low sun gave the crowns a rim on their sunward edges and light through the leaves seen against the sun, faint at walking height. **Today** (WP-2.54a, `transmittedRim`, `TRANSMITTED_RIM`, behind `FOREST_PAINT.light`). Under the low sun of D-281 (from about 25° down to the horizon), a crown's edges seen against the sun glow: (1 − |N·V|)² for the edge, (−V·L)^2.5 for how near the sun the eye looks, 1.8 times the sunlight, tinted by a little warm light and the leaves' own color brightened toward yellow; strongest where the leaves are thin (a leaf cluster's or a shell clump's border), so a far canopy glows clump by clump and never as a sheet. Nothing on trunks. **Recommendation.** As built; the strength is the one tuning value to judge on the G14 against the sun (the low-sun forest views and saga still 8's sunset).

**Decided** 2026-12-07: as built (Niklas: "yes (I love the crowns and light interaction)").

### D-343 · 2026-12-07 · holds · The forest floor near the camera

**Question** (Niklas, 2026-12-06: "There probably should be darker green or brown grass under trees in the forest? Right now, the forest floor is flat."). Under the closed canopy the ground took the canopy's own green (`coniferCanopy`, `broadleafCanopy`, `rainforestCanopy`), the color a forest has from afar, lit as an open meadow. **Source.** The ground already has the forest's cover per pixel: `LandShading.surface` thresholds `forestCoverNode` (the density bilinear with the trees', its glades and steep spots, D-296 to D-300), so the floor follows the trees' own edge with no new data, no pipeline change and no `GENERATOR_VERSION` bump. **Today** (WP-2.54a, `FOREST_FLOOR`, `LandShading.forestFloor`). Near the camera the ground under the canopy is the floor: leaf litter (`#5C4A34`) under broadleaf, needle litter (`#54452F`) under conifers, in patches of moss (`#4F5E2C`) from value noise of 8 and 2 m, 40% moss in a dry climate to 90% in a wet one; times 0.52 for the canopy's shade, which the light does not draw; with flecks of sun (value noise of 4 m cells from 0.35 to 0.6, up to 1.9 times as light) and the ground's detail noise. Outside the canopy's line the meadow takes up to 70% of the floor's color over 0.14 of forest density below the threshold, so the ground darkens and browns toward the trees rather than changing at a line. The floor is full within 1.5 km and gone by 4 km, where the shell and the canopy's green from afar take over. The painted kit's forest-floor material (needles, leaves, twigs) lies over it as before. **Recommendation.** As built. The floor's shade is an albedo term, not a shadow: a shadow map of the crowns (D-337) would replace it.

**Decided** 2026-12-07: as built (Niklas: "yes (but trees need to cast a shadow too)"); the trees' shadows are D-337 and WP-2.78.

**Amended** 2026-12-14 (WP-2.108, D-559, Niklas's fly-through review): the floor's cover drops `forestCoverNode`'s steep cut, which the floor had inherited from the canopy sheet's drape — on the mountains' flanks (slopes 0.5 to 1.0 m/m) it emptied the cover, so the woods the valley rule and the wind's shelter grew stood on bright alpine ground and stuck out from every other forest. The litter now follows the map's density alone (the glades stay); the shell's drape keeps the steep opening.

### D-344 · 2026-12-07 · holds · The grass carpet on the forest floor

**Question.** D-304 keeps the grass carpet off the forest floor under the closed canopy, so near the walker the floor is bare ground while the meadow beside it is a carpet (Niklas's "flat"). Does the carpet grow under the trees? **Today** (WP-2.54a, `KIND.floor` in `grassLayer.ts`, behind `LandShading.forestFloor`). Under the closed canopy (the paint's forest-floor weight) the carpet grows low, broad tufts, half a meadow clump's height and 1.3 times its width, 0.6 as dense, in patches of value noise of 4 m cells, in the clumps and the shells alike; they take the floor's color from the ground beneath them, as every blade does (D-304), so the floor's browns and mosses reach the ground and the carpet together. The meadow's grass at the forest's edge takes the fringe's darker color the same way. **Recommendation.** As built, amending D-304's clause "no forest floor under the closed canopy"; WP-2.33 gives the floor its own kinds (ferns, moss, the litter's cover of D-306 and WP-2.31's kit) on this rule.

**Decided** 2026-12-07: as built (Niklas: "as built is good (nice solution)").

### D-345 · 2026-12-07 · holds · Bark and leaf clusters as procedural shading

**Question** (D-331: bark and foliage in the painted ground's manner, fading to the mean color with distance). How, at which scales, and how far? **Today** (WP-2.54a, `forestPaint.ts`). Both are computed in the trees' shaders, in the tree's own frame (meters from its foot, turned with it), so they never swim and no texture is stored: the painted kit's texture arrays are planar projections of the ground and would stretch round a trunk. **Bark** on trunks and limbs multiplies the tree's own color (its tint and the instance's shade kept): furrowed bark on broadleaf, oak, poplar, acacia, shrub and dead trees (the zero set of gradient noise of 0.11 by 2.6 m, a network of vertical furrows 0.55 darker between lighter ridges); plated bark on fir and pine (cells of 0.16 by 0.3 m, warm plates of their own shade parted by dark cracks); birch-like bark on the birch and its bare model (dark horizontal lenticels and dark patches toward the foot on the pale trunk); patches of lighter and darker bark of 0.7 m over all three. The grain fades out as a pixel grows from 2.5 to 8 cm, the patches from 0.12 to 0.4 m. **Leaf clusters** on crowns: cellular noise in the tree's frame, each cluster its own value (±0.22), lighter toward its top, eased to the mean and darkened toward its border, and its normal leaning out like a cushion's, none at its center or border; 2, 4 and 8 m, the octave by the pixel's footprint so a cluster spans at least five pixels, the coarsest the shell's finest clump (`CLUMP_CELL`), so the near crowns, the impostors (which read the same function at the point their depth gives) and the shell's clumps make one chain of scales; faded out where even the coarsest spans under about three pixels. **Recommendation.** As built; P-035's leaf cards on the silhouettes stay later.

**Decided** 2026-12-07: as built (Niklas: "as built, nice").

### D-346 · 2026-12-07 · holds · Vegetation in the paint on by default

**Question.** Are WP-2.54a's four parts (bark, leaf clusters, the forest's light, the floor) the default? **Today.** On in the app, the render preview and both benchmarks; `?vegetation=off` (or a list of the parts kept), the debug panel's _Vegetation in the paint_ folder, `OFF=vegetation` (or `bark`, `leaves`, `forestLight`, `floor`) in both benchmarks and the render preview, `VEGETATION=` and `TREATMENTS=veg0,veg1` in the render preview switch them off; all off renders as before the package to the byte. **Recommendation.** On by default, the switches kept until Niklas signs the look off, as for the grass carpet (D-332).

**Decided** 2026-12-07: all on by default.

### D-347 · 2026-12-07 · holds · Procedural textures on rocks and every object

**Decision** (Niklas, 2026-12-07, at WP-2.54a's sign-off). "We should be using textures for all, including rocks and all other things. We need cheap textures (procedural) for all of this. It provides the necessary detail for ground-level walking." This widens D-331 from houses, objects, trunks and crowns to every drawn thing near the walker: the ground cover's stones, wood and mushrooms, boulders, landform props, bushes, the walker's kit, bridges, walls and portals. Each texture is computed in the shader in the object's own frame, in the manner of WP-2.54a's bark and leaf clusters (D-345) and the painted ground's kit, with no stored images, and fades to the material's mean color as a pixel outgrows its grain. WP-2.54b takes the cover's stones and wood, boulders, landform props and bushes; WP-2.55 the built kit and the remaining props. **Today.** WP-2.54a's bark and leaves; everything else flat-shaded.

**Refined** 2026-12-07 (Niklas, after the bark bake): "It makes no sense to have computation for thousands of trees and rocks and all other things." The textures are generated once, at startup or when a biome first needs them, into tiling, mipmapped texture arrays that the shaders read (`forestKit.ts` beside the ground's `paintKit.ts`); offline-generated images in the repository are allowed. A pattern computed in the shader every frame stays only where it is cheaper than a read. The bark bake took the bark from about 2.1 ms to about 0.2 ms on the G14's walk at 2880 x 1800.

### D-348 · 2026-12-07 · holds · Fewer trunks under the same foliage

**Question** (Niklas, 2026-12-07: "I think the forests as a rule are too dense. It is hard to walk through them if collision had been on. Study for the future: how to maintain dense foliage while thinning out trunks somewhat."; 2026-12-12: the floors must be navigable once the trees block — fewer trees, not only fewer trunks, and performance may improve with them). How does a forest keep a closed, dense canopy seen from outside while leaving room to walk between the trunks? **Today** (measured 2026-12-12, `src/render/world/forest/forestLayer.ts`): closed forest places a tree on every site of a jittered lattice of 8 m, the jitter 15–85% of the cell, so adjacent trunks can stand 2.4 m apart (about 15,600 trees/km²; crowns 8–11 m wide close the canopy). The deep forest draws crowns only — no trunk within `INTERIOR_REACH` = 11 m of an edge — so the whole trees a walker meets stand in the edge belts, along lanes and on open land (an 18 m lattice jittered over its whole cell; groves of up to four trees 4–9 m round a host) and the road rows (11 m). Nothing blocks the walker yet; WP-2.33 brings the collision classes. **Recommendation.** Wider spacing with a bounded jitter (P-041, WP-2.107): the crown lattice to 10–12 m with the jitter 25–75% — adjacent trunks never closer than half the lattice, 36–56% fewer trees, the crowns still closing; the open lattice's jitter to 10–90%; the groves unchanged. A thinning share alone (a fifth, say) leaves the closest pairs standing and clumps the holes; the guarantee comes from the spacing. The study's renders pick between 10, 11 and 12 m, and the choice resolves this entry at WP-2.107's handover.

**Decided** 2026-12-12 (WP-2.107). Holds as recommended: D-556 records the choice — the crown lattice at 11 m with the jitter bounded to the middle half of a global cell, the open lattice's jitter to 10–90%, and a 3 m clearance between the two lattices — and D-557 the collision floor WP-2.33 builds on. The study also found the deep forest's floors already carried trunks (D-283 draws every tree in the mesh band whole), so the interior lattice was the blocker to widen, not only the edges.

### D-351 · 2026-12-07 · holds · The cover's roots take the ground's albedo

**Question.** How does a plant of the ground cover meet the ground without a seam (WP-2.54b; WP-2.54's _done when_, stills 1 and 2)? **Today** (WP-2.54b, built). Per rooted item drawn (tufts, flowers, tussocks, reeds, bushes, ferns; not rock, wood or mushrooms), a compute pass computes the ground's albedo and normal where it stands, as the terrain's fragment shades it there, paint included, by the grass carpet's own function (`groundRoots.ts`, shared with WP-2.49's carpet, D-304), from facts the CPU takes once per placed cell; it runs after each fill and every 0.5 s. A blade takes that albedo at its root, 0.9 of it at the very root, and turns to its own color by 35% of its height (a bush by 20%, `ROOTS`). **Recommendation.** Keep, on by default.

**Decided** 2026-12-07 (Niklas, at WP-2.54b's sign-off): keep as built.

### D-352 · 2026-12-07 · holds · Grass-like cover lit through the ground's normal

**Question.** Should grass, flowers, reeds and ferns shade as the ground they grow from rather than by their blades' own facets? **Today** (WP-2.54b, built). Their lighting normal leans 35% (`UPRIGHT`) from the blade's own toward the ground's, and their ramp row as far toward the ground's (0.10, 0.15), so a tuft takes its meadow's light and keeps some shade of its own; bushes, rocks and wood keep their own normals. A larger share (0.85 was tried) made tufts vanish into a bright meadow at walking height. **Recommendation.** Keep 35%; raise it only if a still shows blades as dark specks on sunlit ground.

**Decided** 2026-12-07 (Niklas, at WP-2.54b's sign-off): keep as built.

### D-353 · 2026-12-07 · holds · Bushes as clumps, more bushes and the understory

**Question.** How do bushes look, and where do more of them grow (Niklas, 2026-12-07: "Will also need bushes and so on")? **Today** (WP-2.54b, built). The cover's bushes are lit as soft clumps: the normal turned 75% to the one round the bush's middle, WP-2.54a's leaf clusters at a 0.35 m cell with half their lean, the forest's crown row and its transmitted rim (`canopyLight`), a fill of 0.35 on the shaded side, 60% of the kit's own green kept over the ground's hue, the clusters' tone at 70% and the leaves lifted 1.25. The forest's shrubs and hedges take the leaf clusters at a 0.6 m cell instead of the trees' 2 m. With the understory on (`more`): meadows add 0.022 bushes per slot, scrub 0.05 dry bushes, desert 0.012, moor and tundra 0.012, alpine 0.01; and the forest's fringe, its clearings and the first 0.12 of density under its canopy add bushes, ferns, stumps, logs, mushrooms and stones (`UNDERSTORY`). This places WP-2.31's near kit, which WP-2.33 was to place: only in slots the cover left empty (`coverExtra`), so every item placed before stays as it was. The cover stays within P-022's budget (23 kinds, under 24 draws); the cover is placed per view and not cached, so no `GENERATOR_VERSION` change. **Recommendation.** Keep; WP-2.33 takes over the near kit's placement under the trees when it comes, from these mixes.

**Decided** 2026-12-07 (Niklas, at WP-2.54b's sign-off): keep as built.

### D-354 · 2026-12-07 · holds · Rock in the paint

**Question.** What procedural texture do rocks take (D-347)? **Today** (WP-2.54b, built; `rockTone`). In the rock's own frame: each facet its own tone and a broad mottle, out to 0.4 m per pixel (the landform props, seven times larger in their cells, to 2.8 m); near, under 8 cm per pixel (props 56 cm), one octave of grain, light and dark speckle, broken cracks along the borders of a cellular noise, a vein, and patches of lichen (gray-green, yellow, orange where dry) by moisture and cold and of moss on upward faces where wet and not frozen, faded to their mean share; beds and partings on sandstone pillars. Far, the rock costs one noise and a hash; the near tier runs only where it shows (Niklas's G14 measure of WP-2.54a, 2026-12-07). **Recommendation.** Keep; measure each part on the G14 (`OFF=rocks`).

**Decided** 2026-12-07 (Niklas, at WP-2.54b's sign-off): keep as built.

### D-355 · 2026-12-07 · holds · Wood and mushrooms in the paint

**Question.** What do the near kit's stumps, logs and mushrooms look like up close (D-347)? **Today** (WP-2.54b, built). Bark in WP-2.54a's furrowed kind (`barkTone`) along the trunk's axis (a log's along its length), end grain on cut and broken faces (rings round a pale heart and dark checks out from it), faded by the footprint as the bark is; mushrooms a cap lighter toward its top with pale flecks and a pale stem darker at its foot. Wood is lit as the near trees' trunks are, under the forest's trunk row with its trunk fill (D-341), since the kit's dark bark browns went black on a side turned from the sun. This replaces `visual-style.md`'s "never a bark texture" on stumps and logs. **Recommendation.** Keep.

**Decided** 2026-12-07 (Niklas, at WP-2.54b's sign-off): keep as built.

### D-356 · 2026-12-07 · holds · Ground cover in the paint on by default

**Question.** Is WP-2.54b on by default? **Today.** On: `?paintCover=off` (or a list of parts on: `roots,up,bushes,more,rocks,wood,water`), the debug panel's _Ground cover in the paint_, `OFF=paintCover` and one `OFF=` per part in both benchmarks, `PAINT_COVER=` and `TREATMENTS=cover0,cover1` in the render preview. With every part off the frame is the one before. **Recommendation.** On by default; switch off parts the G14 prices too high against P-037's 0.6 ms, which WP-2.54a alone already exceeds (+5.2 ms on the walk at 5121 x 2160).

**Decided** 2026-12-07 (Niklas, at WP-2.54b's sign-off): keep as built.

### D-357 · 2026-12-07 · holds · No grass carpet in rivers

**Question** (Niklas, 2026-12-07: the grass carpet grows on rivers). The carpet's field kept off lakes only (`tile.lake`); river channels, which the terrain draws from the river index's segments, were not excluded, so its blades stood in the water. **Today** (WP-2.54b, built). Each node of the carpet takes its gap to the nearest river's water from the river index's stretches round it (`riverStretches`, `riverGap`, the source the ground cover already keeps its items out of the water by), and grows nothing within 0.5 m of the water, so none in the channel, rising to full by 2 m out (`CARPET_RIVER`), the width taken along the segment between its ends'; ground lower than the river's surface within 1.5 widths and 10 m of its line counts as its water too, since the terrain draws the water over low banks wider than the segment's width (the river view showed blades and the cover's tufts standing in that water). The forest floor's tufts are the carpet's and follow it. The ground cover, the new bushes and the understory skipped items within 1 m of a segment's width already; they now skip ground under the surface too. `setCarpetWater(false)` (the render preview's `water0`; the `water` part of `?paintCover=` and `PAINT_COVER=`, `OFF=coverWater` in the benchmarks, the debug panel's _None in rivers, on beaches_) restores both as before, and `?paintCover=off` switches it off with the rest. **Recommendation.** Keep.

**Decided** 2026-12-07 (Niklas, at WP-2.54b's sign-off): keep as built.

### D-358 · 2026-12-07 · holds · No grass carpet on beach sand

**Question** (Niklas, 2026-12-07: "maybe if we have sandy beaches (at some point), no grass there either"). The carpet's roots read the paint with no shore (a distance of 10 km), so where the terrain draws a beach's sand the carpet saw dirt, and its scrub grew on dirt and on half the sand. **Today** (WP-2.54b, built). The roots take the coast's distance as the tile mesh does (the raw height over its gradient), so the paint's beach (`paintWeights`: ground under 3 to 10 m by the coast that is not green) is sand under the carpet as on the terrain, with the roots' albedo to match; and sand grows scrub only in a desert (aridity over 0.45 to 0.75) and away from a beach, so the coast's sand is bare. Inland desert sand keeps a dry scrub, thinned from half of the sand's share to 0.15 (`CARPET_SAND`), since at half it stood as a dense pale field on the dunes (the sheets' scrub coast). The paint draws no sand on river banks or on lakes above the coast's 10 m, so there is none for the carpet to avoid there; a river's or lake's sand, when the paint draws one, takes the same rule. **Recommendation.** Keep.

**Decided** 2026-12-07 (Niklas, at WP-2.54b's sign-off): keep as built.

### D-360 · 2026-12-07 · holds · The objects' shadow map as built

**Question** (D-337, WP-2.78). How is the shadow map of trees and objects drawn and read: three's own `DirectionalLight` shadow, or a pass of its own; its size, reach, filter and bias? **Today** (WP-2.78, `lighting/objectShadow.ts`). A pass of its own, since every lit material shades itself through `PlanetLighting` and three's lights are not read by them: before the frame, the scene is drawn once more from the sun with an orthographic camera into a depth texture of 2,048² texels over a square 240 m across (about 12 cm a texel), centered on the ground under the eye (it was 36 m ahead until D-363's floor needed one distance all round), its center snapped to the texels along the light's two axes in float64 and only then made camera-relative (Rule 4), so the texel grid stays on the ground as the camera moves; the light's depth runs 800 m each way of the center, enough for a 40 m tree's shadow under a 4° sun. Only meshes marked as casters draw (the renderer's object function filters them), each with a depth-only material that carries its own material's position node, so trees sway in their shadows; the trees give a leaner one without the air's perspective (`castShadowPositionNode`); every other top-level group is hidden for the pass. The lookup in `PlanetLighting.at` multiplies the terrain's shadow (`terrainLit`), so the painted ramp's shadow side and tint follow it: four bilinear depth comparisons a texel apart (a soft 4 × 4 filter, about 35 cm of penumbra; `blur` 2), the receiver moved 1.5 texels along its drawn face's normal (from the position's screen derivatives) and its depth 8 cm toward the sun, plus a bias that grows with the face's tangent to the sun up to 2 m (`slope`), so a face at a grazing angle does not shadow itself; a face turned from the sun (N·L under 0.05, by the material's shading normal where `at` is given one: the grass carpet's ground normal, a tree's bent normal) takes no shadow from the map, so the ramp's wrapped light and soft terminator stay; the shadow fades out from 70% to 95% of the reach along the ground and at the square's edge. A full shadow takes 65% of the sun's light (`strength`), a crown's half that, and the shadow tint takes half of it (D-363). Off (every lookup exactly 1, a uniform branch) under a sun lower than 1°, with the camera over 400 m above the ground, and without tiles. The swimming check (`SWIM=1` in the render preview: the map's center moved by a quarter and half a texel with the view held) changes the shadowed pixels by at most 0 to 20 levels of 255 snapped in nine of eleven views (the rest is the far grass's own sway), against 51 to 102 levels in hundreds to thousands of channels unsnapped; in `saga2-meadow` half a texel crosses a snap boundary (87 levels in 21 channels), as a step of the camera does (`tools/out/wp278/sheets/swim.png`). **Options.** (a) As built. (b) three's `DirectionalLight` shadow: its `ShadowNode` reads the light's shadow only in three's own lighting model, and its pass evaluates each caster's color node for alpha, so the trees' whole shading would run in the depth pass. (c) Two cascades (a near one of 60 m and one to 400 m), at about twice the cost. **Recommendation.** (a); (c) later only if the shadows' end at 120 m shows on the walk.

**Decided** 2026-12-08 (Niklas, at WP-2.78's review): keep.

### D-361 · 2026-12-07 · superseded · The objects' shadows on the governor's top tier

**Question** (D-337: "off below the quality governor's top tier if it costs too much"). **Today** (WP-2.78, `atmosphereSettings.ts`). On by default; the quality governor's first step down turns the map off together with lowering the volumetric quality one level (`governed` keeps both steps' order), and the step back up turns it on. With the automatic quality off (the benchmarks pin it so), the panel's choice stands. **Options.** (a) As built: off from the first step. (b) Its own step before the volumetrics' (three steps). (c) Kept at every step. **Recommendation.** (a) until the G14 measures it; (b) if the map costs under the volumetrics' first step.

**Decided** 2026-12-08 (Niklas): as built ("good").

**Superseded** 2026-12-16 by D-672: the governor's first step turned the shadows off silently in the heavier views since 2026-12-09.

### D-362 · 2026-12-07 · holds · What casts the objects' shadows

**Question.** Which layers draw into the map? **Today** (WP-2.78, `castShadows`). The mesh trees in their band (trunks and crowns, with their wind and tiers; the impostors and the canopy shell do not cast, the map ends before them), houses of the town scatter and the planned settlements' chunks, bridges, the landform props, the ground cover's stones, logs, stumps, mushrooms and bushes (not its blades of grass, reeds, flowers and ferns, nor the grass carpet, which would cost the most for the least), and the walker; the ink hulls do not cast. Each kind has its switch (`OFF=treeShadows`, `buildingShadows`, `propShadows`, `coverShadows`, `walkerShadows`; `?shadows=` a list). Tunnels' portals and walls, the effects' puffs and the precipitation do not cast. Since mesh trees stand only within 200 m of the eye, a forest more than 200 m away toward a low sun casts nothing into the map, though its shadow would reach the map's square: under an 8° sun a 20 m tree's shadow is about 140 m long, and on the village green of seed 1983 (`pw-green-low`) a belt of trees within 200 m shades the whole green and the houses beside it, as it should; walking toward such a belt from farther away, its shadow appears as its trees become meshes. **Recommendation.** As built; portals and walls with WP-2.55's painted objects if they are wanted.

**Decided** 2026-12-08 (Niklas): as built ("good"), noting that tufts of grass casting would be useful too; a later option if the G14 allows.

### D-363 · 2026-12-07 · holds · The forest floor's painted shade under the crowns' own shadows

**Question.** D-343 darkens the forest floor's albedo to 0.52 for the canopy's shade and lights it with painted flecks of sun, because the light drew no shadow of the crowns, and foresaw that a shadow map would replace it. With the map and the painted shade together, the floor under a closed canopy at noon was darkened twice within 120 m and went nearly black, the birch trunks in shade turning a saturated blue (the first review sheet, 2026-12-07). **Today** (WP-2.78, option (b) of the first entry, built at the coordinator's request before handover). Within the map's reach the painted shade eases off: while the map draws the trees' shadows (`LandShading.objectFloor`), the floor's albedo share goes from 0.52 to 1 (`FOREST_FLOOR.lifted`) and its painted flecks fade out, from 114 m to 84 m from the camera, the distances over which the map's shadows fade in, so near the walker the crowns' real shadows and the real gaps between them make the shade, and past the map's reach the painted shade and flecks as before; the map's center lies under the eye (`AHEAD` 0), so the two fades match all round. The ground's fragment and the grass carpet's roots read the same function. Together with it: an object's shadow takes 65% of the sun's light, not all (`SHADOW_STRENGTH`), so shadowed ground stays lit by the sky and a little sun; it leans the sky's light toward the shadow tint by half as much as a mountain's shadow (`OBJECT_TINT`), so a pale surface in it keeps its color; and a tree's crown takes half the map's shadow (`CROWN_RECEIVE`), so the conifers' tiers do not mark each other with dark notches. The shadowed floor at noon is now about as bright as the darker parts of the frame without the map, the flecks brighter (`tools/out/wp278/sheets/forest-floor.png`). **Options.** (a) Keep both darkenings (the first build). (b) As built. (c) Lift the floor's shade a little everywhere and keep the painted flecks. **Recommendation.** (b), keep as built.

**Decided** 2026-12-08 (Niklas): keep.

### D-364 · 2026-12-07 · holds · The objects' shadows' budget

**Question.** WP-2.78's _done when_ asks for the cost measured on the G14 against a budget Niklas sets. **Today.** Not measured on the G14. On lavapipe the walk's GPU wait grows 11 to 18% with the map on (WP-2.78's Built note), a rasterizer unlike the G14's. The pass draws a few tens of draw calls (6 at a forest's edge, 29 on a forest floor, 18 on the walk's lane, 10 on a village green) and the lookup costs four comparison samples per pixel within the map and a uniform branch elsewhere. **Recommendation.** 1.0 ms of GPU time on the walk path at 2880 × 1800 for the whole map (pass and lookups); over it, the governor's tier (D-361) or 1,536 texels.

**Decided** 2026-12-08 (Niklas: "you tell me what the data shows"): the budget is 1.0 ms of GPU render time on the G14's walk at 2880 x 1800, and the map as built fits it. Browser bench, 2026-12-08, GPU render mean: walk 14.92 and 14.47 ms on, 13.82 off (`OFF=shadows`), 14.58 without trees' shadows, 14.33 without buildings'; saga 22.23 and 21.53 on, 21.24 off. The shadows cost about 0.6 to 0.9 ms (walk) and 0.3 to 1.0 ms (saga); the two identical "on" runs differ by 0.45 and 0.7 ms, so the part costs (trees about 0.1 to 0.3 ms, buildings about 0.4 ms) are within noise.

### D-365 · 2026-12-08 · holds · The grass carpet's flicker: the field goes to the GPU on the frame it shifts

**Question** (WP-2.79, Niklas's review of WP-2.78: "the grass flickers every 6 to 10 s while walking, shadows on or off"). What made the carpet blink, and how is the hand-over from one patch to the next made seamless? **Cause.** The carpet's field is a patch of 1 m nodes round the eye that shifts when the eye has moved 4 m (`FIELD_STEP`): on that frame the meshes are placed at the new anchor, the clumps index the new lattice and the shells get a new mesh whose positions are empty until the field is uploaded. The upload waited for the queue of nodes to finish or for four frames to pass (`sinceUpload`). Out of a refresh that wait was nil, since the last upload lay many frames back; but every 6 s (`FIELD_REFRESH`) the whole patch is queued again and computed over many frames at 2 ms a frame, uploaded every fourth frame, and a shift during that pass (at a walk, one every 0.7 to 3 s) waited up to three frames. On those frames the clumps drew the old patch's nodes placed a step off and the shells collapsed to the anchor: the carpet near the eye blinked out or jumped. The refresh every 6 s plus its few seconds' length gives Niklas's 6 to 10 s. **Today** (WP-2.79, `uploadDue` in `grassLayer.ts`). The field is uploaded on the frame it shifts, whatever else is pending (nodes not yet computed grow nothing, as before: they are the new strip at the patch's far edge, beyond the clumps); `GrassLayer.stats` counts the frames whose drawn patch differs from the GPU's (`lag`, `bare`), and `tools/grassFlicker.preview.ts` records them along a path. **Options.** (a) Upload on the shift, as built: one more upload of the field (about 16,000 nodes, four buffers of 250 KB and the shells' positions) on a shift during a refresh, a few times a minute; (b) double buffers, the old field drawn until the new one is complete: no extra uploads, twice the memory, and the meshes would trail the eye by a few frames; (c) a field anchored to the world, shifted in whole tiles only. **Recommendation.** (a): it removes the cause at the cost of an upload every few seconds while walking, which the refresh already pays every fourth frame.

**Decided** 2026-12-08 (Niklas): keep as built. The carpet's flicker is gone in the browser. A shadow flicker on the bushes remains, every 3 to 5 s; it is a separate cause and is followed up in the next package.

### D-366 · 2026-12-08 · holds · Bushes larger and a darker green

**Question** (WP-2.79, Niklas's review: "bushes read as cabbages; keep the domed look, somewhat larger, a darker green"). How much larger, and how dark? **Today** (WP-2.79, `BUSH_LOOK` in `coverPaint.ts`). The cover's bushes (`cover-bush`, `cover-bush-dry`) are drawn at 1.5 times their placed scale (the same bushes in the same places: counts and placement unchanged, the scale a shader factor, so the leaf clusters at 0.35 m are more and smaller against a bush); they keep 85% of the kit's green over the ground's hue (60% before, D-353), lift their leaves by 1.05 (1.25) and take a shade of (0.74, 0.80, 0.70) toward the forest crowns' value. The model specs, `COVER_HEIGHT` and the placement's scale ranges are unchanged; the forest's shrubs and hedges are not touched. `OFF=bushLook` in both benchmarks and the render preview draws them as before. **Recommendation.** Keep 1.5 and this shade if the sheets read as shrubs; the cabbage look can return as a field crop (Known Gaps).

**Decided** 2026-12-08 (Niklas: "bushes are good"): keep 1.5 times and the darker green. G14 browser bench at 5121 x 2160: walk 19.1 ms GPU render with and without `bushLook,tuftSway`, saga 28.3 to 28.4 ms on against 29.1 ms off; no measurable cost.

### D-367 · 2026-12-08 · holds · The tufts' sway: slower, smoother, coherent

**Question** (WP-2.79, Niklas's review: "tufts move too fast and erratically in the wind"). **Cause.** The cover's wave and flutter took their phase as the clock times a rate that depends on the wind's speed (`time × (0.25 v + 1.2)`, `time × (0.3 v + 5)`), with v changing with the gusts, from plant to plant along the wave, and with the gusts' noise over the clock; so the phase's rate of change grows with the session's length (after ten minutes a swing of 1 m/s in v moved the flutter's phase by some 180 rad within one wave) and the sway turned to jitter. The waves were also measured from the ring's anchor, which moves to the eye at every refill, so the pattern jumped then. **Today** (WP-2.79, `TUFT_SWAY` in `coverPaint.ts`). The phases advance on the CPU by dt at the wind's speed across the ground at the eye, as the carpet's do (D-332), so a change of wind changes their speed and never jumps them; one direction for the ring (the wind's at the eye, smoothed over 3 s), measured from a world point near the eye, so neighbors sway together and the pattern stays put; a wave of 14 m (9 before) and a swell of 42 m travelling at 0.22 v + 0.45 m/s (at 4 m/s a wave passes every 10.5 s and the swell every 45 s, against a wave every 2.9 s before), swinging the lean by 15% and 10% round 75% (25% before); lean 0.04 of the height per m/s, at most 0.7 (0.05, 0.85); each plant's own stir at 1.4 rad/s (0.22 Hz; 5 + 0.3 v rad/s before) by 0.01 + 0.004 v of its height (0.03 + 0.012 v). They are tuning values the weather's wind drives through v. `OFF=tuftSway` draws the sway as before. **Recommendation.** Keep, and tune on the browser's walk; settle D-368 with it.

**Decided** 2026-12-08 (Niklas: "sway values are good"): keep as built.

### D-368 · 2026-12-08 · holds · One sway field for the carpet and the tufts

**Question** (found in WP-2.79). Should the grass carpet and the cover's tufts sway in one field? **Today.** The carpet's waves (WP-2.49) advance their phases on the CPU but measure their place along the wind from the eye's ground point (its `along` is the anchor's place along a direction re-made at the eye each frame), so its gust pattern travels with the walker; since WP-2.79 the tufts' waves are anchored to a world point. Their wave lengths match (14 m, swell 42 m) but their speeds differ (0.45 v + 0.4 against 0.22 v + 0.45 m/s), so a gust over the carpet does not cross the tufts with it. **Recommendation.** One sway field (direction, world point, phases) shared by both, in WP-2.33 or when the weather drives the ground's wind; until then the two stay as they are, the carpet as Niklas reviewed it.

**Decided** 2026-12-08 (Niklas: "the carpet gusts are good, we plug it in later"): keep the carpet's gusts as they are; one shared sway field for the carpet and the tufts comes when the weather drives the ground's wind.

### D-369 · 2026-12-08 · holds · The bushes' shadow jump: the shadow pass draws its casters where they stand this frame

**Question** (WP-2.80; Niklas on the G14 after WP-2.79: "the shadows jump 2-3 meters away from their correct position and back, only for a second or so", every 3 to 5 s, the bushes' and not the trees'). **Cause.** The objects' shadow pass (WP-2.78) runs before the frame is drawn, and three composes the scene's world matrices only when it draws the frame; the pass turned the scene's matrix update off for itself (`matrixWorldAutoUpdate`), on the assumption that the casters' matrices were already this frame's. They were the frame before's: every caster was drawn at last frame's place under this frame's light camera. For a tree (its mesh placed per tile) that is a frame's walk, under 0.2 m at 5.5 m/s. The ground cover re-anchors its instances at the eye when the eye has moved 6 m or turned 0.2 rad, or chunks arrive (`fill`): on that frame the instances are relative to the new anchor while the matrix still holds the old one, so every stone's and bush's shadow was drawn by the whole step, up to 6 m, off its place, and back on the next frame. Bushes show it most since WP-2.79 drew them 1.5 times as large. **Evidence** (`tools/bushShadow.preview.ts`, the walk, 10 s at 30 frames a second, `tools/out/wp280/`): with the pass as before (`OFF=shadowSync`), 16 of 301 frames drew the cover over 0.5 m off its place, exactly on the frames of its refills (19 refills of 0.4 to 6.2 m; the cover's offset each time the refill's step less a frame's walk), up to 5.97 m; trees 0.19 m on every frame. With the fix, 0 of 301 frames (15 refills, 0.00 m for the cover and the trees). **It predates WP-2.79**: the pass's order came with WP-2.78 and the cover's refill is older; with WP-2.79 switched off too (`OFF=shadowSync,bushLook,tuftSway`) 17 of 301 frames, up to 5.95 m, on its 17 refills. **Fix.** The pass brings its caster groups' matrices up to date before it draws (`ObjectShadow.sync`; `OFF=shadowSync` as before); `tests/objectShadow.test.ts` drives the pass with a stand-in renderer and fails the old order. One more traversal of the caster groups' matrices a frame. Headless it is one frame per refill; that Niklas saw it for about a second may be the G14's frame time and refills in quick succession (turns and chunk arrivals), not verified. **Recommendation.** Keep as built; watch it on the G14.

**Decided** 2026-12-08 (Niklas): keep. In the browser the jump was a single frame, as measured headless; the benchmarks show the shadows fixed.

### D-370 · 2026-12-08 · holds · The snow line moves with exposure and a low-frequency noise, at every distance

**Question** (WP-2.80; Niklas: "the snow line is too rigid; should it not depend on altitude and exposure, and have some noise? From a distance in saga, the mountain range has a very straight snowline"). **Before.** Snow followed the surface temperature by altitude (`snowSmooth`: cold under 0 °C, full by −5 °C) and slid off steep ground; the detail noise (cells of 256, 64 and 16 m, ±1.5 °C) made a patchy band near the line, and exposure (the lee of the prevailing wind) and the finer noise acted only within 3 to 5.5 km (`SNOW_FINE.range`). Nothing varied the line at the scale of kilometers, so from afar it ran along a contour. **Built.** One shift of the temperature that every reader of the snow line adds before its decision (`snowLineShift`, `src/world/snowLine.ts`; TSL `snowLineNode.ts`; CPU in `snowDepthAt`): (1) exposure, the slope's downhill direction against the sunny side, `exposureC` 5 °C at full (about ±770 m of altitude), growing with steepness from 0.05 to 0.5 m/m; the sunny side is the equator's at middle and high latitudes and turns to the east between about 20° and 3° of latitude, where the sun stands high at noon and clear mornings warm the east-facing slopes (the saga's range lies near the equator, where an equatorward aspect alone moved nothing); (2) value noise on the sea-level sphere of cells 7 and 2.5 km (weights 0.6 and 0.4) at up to `noiseC` 11 °C either way (about ±1,700 m at its extremes, some ±500 m typically). The ground (near and far: the same function, no distance gate), the snow's depth, the grass carpet's roots (through `surface`), the canopy shell (with its slope), the trees, impostors and the ground cover (the noise alone: they carry no slope of their own) and the map read it. Climatological, not the sun's position of the hour: the snow does not move through the day. **Tuning from saga 5** (the range 25 to 40 km off). The first tunings (2.7 and 3.5 °C, equatorward only; then 4 and 6 °C with cells of 2.9 and 1.1 km) left the far line looking as before. No path missed the shift: with it scaled ×4 (`SNOWLINE_GAIN=4` in the render preview) or a constant ±1,000 m on top (`SNOWLINE_RAISE`), saga 5's range changes at once, the share of snow pixels in its band going from 12.0% (before) to 6.0% (×4), 5.3% (+1,000 m) and 15.3% (−1,000 m); at 4 and 6 °C it was 10.4%. The ground at that distance is drawn by the terrain tiles' `surface()`, which reads the shift like every other reader. The range is steep (about 40% where its line lies), so a few hundred meters of altitude move the line by a few pixels at 30 km and it still reads as a contour; cells of 7 and 2.5 km and 11 °C break it, with bare sunny spurs and snow reaching lower on others, and no speckle (snow in the band 9.9% against 12.0% before; at the golden hour 6.4% against 8.9%) (`tools/out/wp280/sheets/`, `index.md`). **Recommendation.** Keep as built; on the G14 judge whether nearer ranges now look too uneven, and lower `noiseC` if so. `OFF=snowline` (`SNOW_LINE_ON` 0) draws the level line.

**Decided** 2026-12-08 (Niklas: "the snowline and tree line look great"): keep the values as built. The shift is added to the temperature that the snow already reads with the season, so the irregular line rises and falls with the seasons. G14 browser bench at 5121 x 2160: saga 28.4 and 28.3 ms GPU render on, 28.2 ms with `OFF=snowline`.

### D-371 · 2026-12-08 · holds · The tree line follows the same exposure and noise, ragged

**Question** (WP-2.80). Should the tree line follow the snow line's logic? **Before.** The tile kernel cut the forest's density at the global cell's tree line (the warmest month at 10 °C, `forest.ts`) over a band of ±30 m of height: a contour, with only the biome's jitter of about a cell. **Built.** The kernel moves the line by `TREE_LINE.share` 0.4 of the snow line's shift over the lapse rate, in meters of Earth-like elevation (about ±310 m at full exposure, some ±200 m typically from the noise), plus a rag of 260 m cells and up to ±70 m, and thins the forest over ±90 m round it; the kernel's clumping then breaks the thinning density into scattered stands, krummholz-like. The shift is signed and the band two-sided. Two corrections from the first review: (1) under its valley floor a height's Earth-like elevation is compressed by reliefScale (0.157), so a tree line there moves by 0.157 m per meter of shift; the kernel moved it one for one, about six times too far on low ground, which put saga still 4's open rise (village 1443, about 60° S) under forest. The synthesizer now marks the cells whose tree line lies on or under the display grid's valley floor (`valleyFloor`, as the renderer's climate texture has it; bit 19 of the cell's material) and scales the shift there; without the floor it moves one for one as before. (2) The exposure reads the global slope, not the kernel's gradient with the gullies' octaves, which stop where a tile cannot resolve them: the gradient differed between tile levels, so a coarse tile's forest edge differed from its finer neighbor's and drew a square of forest floor in still 4. With both, still 4 is open again (it keeps fewer trees in its middle distance than before) and the square is gone. Biome is untouched (Rule 13): the forest density is the climate's tree limit, and no landform reads the shift. No stored stage changes (tiles are synthesized on demand), so `GENERATOR_VERSION` stays. **Recommendation.** Keep as built. A gully's walls do not move the tree line (D-372). `OFF=snowline` in the tools builds the kernel's old tree line (`treelineShape` 0); in the browser the switch reaches only the snow, since the kernel is built with the world.

**Decided** 2026-12-08 (Niklas): keep the shaped tree line. It does not move with the seasons; seasonal foliage is a separate matter. Found in the review: the walk path lost its forest and saga gained one behind the windmill; the walk's GPU time rose from 19.1 ms (WP-2.79) to 30.5 to 30.8 ms, with or without `OFF=snowline`. Followed up before WP-2.55.

**Note** (2026-12-08, the follow-up). The shape now applies on a mountain's flanks only: the shift and the ±90 m band grow with the global slope (0.1 to 0.25 m/m) and the uplift (500 to 1000 m), `TREE_LINE.slope` and `TREE_LINE.uplift` in `snowLine.ts`; on gentle or low ground the line is the level contour over ±30 m as before, bit for bit. Where a cold climate brings the tree line into rolling lowland (seed 1983's walk and saga paths) the shift had moved the forest's edge by kilometers. The signed-off range keeps its shape. Details in the WP-2.80 follow-up note in the build order.

**Amended** 2026-12-13 (WP-2.108, D-559): the flank shift gains the prevailing wind's shelter — on a mountain's flanks the line stands up to 240 m higher on the lee side and as much lower on the windward one, growing with the wind over 0.15 to 0.7 of the field's relative scale — and the thinning below the line widens to 250 m on a flank (`TREE_LINE.wind`, `TREE_LINE.thinning`).

### D-372 · 2026-12-08 · holds · Ridges and gullies: not yet in the far snow line

**Question** (WP-2.80's scope: "ridges vs gullies, snow lingers in gullies and couloirs"). **Today.** Exposure reads each slope's own aspect, so a gully's shaded wall holds snow lower and its sunny wall less; near the camera the lee and the snow's fine patches and ledges act as before. Nothing reads a gully's hollowness itself at a distance: the kernel's landscape position (ridge or valley, from the global grid) is not carried to the drawn vertices, and a curvature from the drawn surface's screen derivatives would change with the level of detail and the pixel, which would make the line pop or shimmer. **Recommendation.** Carry the kernel's landscape position (or a curvature of its gullies' octaves) to the vertex data in a later package (a bit field beside the landform masks), and let both lines read it: snow lower in hollows and couloirs, the trees lower on wind-swept ridges. Until then, exposure and noise alone.

**Decided** 2026-12-08 (Niklas): later, in its own package.

### D-373 · 2026-12-08 · holds · The ground cover and the trees take the snow line's noise but not its exposure

**Question** (WP-2.80). **Today.** The ground cover's burial under snow and the mesh trees' and impostors' snow on crowns add the snow line's noise but not its exposure: neither carries its ground's slope to the shader (the cover's 16 floats per item are full; a tree's crown has no slope). Near the snow line on a steep pole-facing or sunny slope (a few hundred meters of altitude), tufts may stand in snow the ground shows, or be buried on ground it shows bare, and crowns may hold less or more snow than the ground beside them. **Recommendation.** Fold the shift, exposure included, into the cover's mean temperature at placement on the CPU (`snowLineShift` has a CPU twin), and the trees' at their placement, in a later package if the G14 review shows the mismatch; it changes no layout.

**Decided** 2026-12-08 (Niklas): later, only if the mismatch shows.

### D-374 · 2026-12-08 · holds · Which material a part takes: read from its color and style in the renderer

**Question** (WP-2.55a). The houses, walls, the settlement kit and bridges take a material from the painted kit (plaster, stone, timber, thatch, tile); where does a part's material come from? **Today.** The renderer reads it from what the generator already exports, with no change to `src/world/settlements/` (Rule 14). A model spec's groups by their names (`materialOfColor` in `src/render/common/models/materials.ts`: plaster, wall and paint groups plaster; stone, setts and masonry stone; timber; thatch; roof groups tile; rock schemes rock; the rest, glass, metal, cloth and fire, none). A planned house by its style and colors (`cityMaterials` in `cityMesh.ts`): the timber style's walls timber; a wall color that reads as brick (red well above green and blue) stone, with the stone layer's coursed blocks standing for brick; other walls plaster; a straw roof thatch, a flat roof plaster, other roofs tile; plinths, rubble, chimneys and cisterns stone. **Recommendation.** Keep the renderer's reading for WP-2.55a; with WP-2.76 (building stone from the rock) the settlement generator exports a material per wall and roof as a plain field, and the renderer reads it in place of the color test.

**Decided** 2026-12-08 (Niklas: "sign off on all your decisions as recommended"): keep as recommended.

### D-375 · 2026-12-08 · holds · The built materials: one read per pixel on face coordinates in meters

**Question** (WP-2.55a; D-347: "cheap textures"). How does a face find its place in a tiling material? **Today.** The CPU gives each vertex of a house, wall piece, kit model and bridge two coordinates in meters on its face, across it level and up its slope (`faceUv`; a roof's courses run along its eaves, a wall's blocks stand upright), and the material's index; the shader reads the kit's array once at that place over the layer's size, with the screen's derivatives and four-times anisotropy, and multiplies the part's color by the tone (mean 1, so the mipmaps fade a far face to its own color, D-331). No triplanar blend: a box's faces meet at a seam in the pattern, which the flat-shaded corners already mark. The kit: seven layers of 256 x 256 RGBA (plaster, stone and timber 2.4 m, thatch and tile 1.6 m, rock 1.2 m, end grain 1.0 m), 1.8 MB and 2.4 MB with mipmaps; each vertex of the city and bridge meshes gains three floats. **Recommendation.** Keep as built. Triplanar on the built world would cost three reads for faces that are planes already.

**Decided** 2026-12-08 (Niklas: "sign off on all your decisions as recommended"): keep as recommended.

### D-376 · 2026-12-08 · holds · The cover's rock and wood on the kit; the per-pixel versions behind the switch

**Question** (WP-2.55a; D-347's refinement moves WP-2.54b's rock and wood onto the kit). **Today.** The cover's stones and the landform props read the kit's rock layer three times, on the three planes of their own frame weighted by the face's normal, at the level the pixel's footprint gives (`kitRock`): grain, speckle, cracks and vein in its value, the mottle, and the lichen's and moss's patches as masks; the lichen's two colors are chosen by the mottle rather than by a second noise. Logs' and stumps' end grain read the end grain layer once (`kitEndGrain`). WP-2.54b's per-pixel noise stays in the shader behind `OBJECT_PAINT.rocks` and `.wood` (`PAINT_OBJECTS=`, `?paintObjects=`, `OFF=kitRocks,kitWood`) so the look before can be drawn and benched. **Recommendation.** Keep the kit; once signed off, remove the per-pixel branches in a small follow-up.

**Decided** 2026-12-08 (Niklas: "sign off on all your decisions as recommended"): keep as recommended. The per-pixel rock and wood behind the switch are removed in WP-2.55b.

### D-377 · 2026-12-08 · holds · The kit is baked once in a worker at startup and not stored

**Question** (WP-2.55a). When and where is the material kit made? **Today.** On the first use of a built or cover material, in its own worker in the browser (about 0.5 s on this machine's CPU, `src/workers/materialKit.ts`), in process in Node; until it lands the objects keep their flat color (`MATERIAL_KIT_READY`), so the first second of a session may show it appear. It is not written to IndexedDB: it is the same for every world. **Recommendation.** Keep as built; store it with the world cache only if the G14 shows the half second at startup.

**Decided** 2026-12-08 (Niklas: "sign off on all your decisions as recommended"): keep as recommended.

### D-379 · 2026-12-08 · holds · Soft normals: a crease of 40° on flat parts and 75° on curved ones, within a part

**Question** (WP-2.55b, P-037: "smooth normals with creases above about 40°"). Which edges of a model shade round and which stay sharp? **Today.** The model builder gives every vertex, besides its face's normal, a soft normal (`BuiltModel.soft`, `builder.ts`): the mean of the distinct face normals that meet at the vertex within the same part and turn from the vertex's own face by less than the part's crease, with the occlusion averaged over the same corners. Boxes, frustums, houses, wings and masts take 40° (`CREASE.flat`), so a box's corners and a roof's ridge stay sharp; lofts, cylinders, blobs, skirts, trunks, arches and columns take 75° (`CREASE.curved`), so a six- or eight-sided column, a round tower or a rock shades round while a cylinder's caps keep their rim. Smoothing never crosses from one part to another, so where two parts meet the seam stays. Trunks and the painterly crowns keep their own normals. The planned houses of the city layer keep their face normals (their walls and roofs meet at 90° and more, past any crease); the cover's stones, logs, stumps and mushrooms smooth with their parts. **Recommendation.** Keep as built; if a tower or a column still reads faceted at the walker's distance, raise its sides in the spec rather than the crease.

**Decided** 2026-12-08 (Niklas: "I recommend your choices so we can sign off and proceed"): keep as recommended.

### D-380 · 2026-12-08 · holds · Color per part: patch schemes blended smoothly, and a gradient of 12% up each part

**Question** (WP-2.55b, P-037: "color per part with gentle gradients in place of per-face schemes"). How does a part's color vary? **Today.** Beside the flat build's one color per face, each vertex carries a soft color (`BuiltModel.tint`): a part in a patch scheme (rock, lichen, timber, burnt, cloth) takes the scheme's colors blended continuously by the same smooth noise at the vertex rather than one color per face's center; and on buildings, figures and craft each group of each part is graded from 0.94 of its color at its lowest point to 1.06 at its highest (`GRADIENT.span`, 0.12), so walls lighten toward the eaves, roofs toward the ridge and the walker's coat toward the shoulders. The planned houses and the walls of the city layer take the same gradient over their walls (ground to eaves), roofs (eaves to ridge) and gables; trees, the cover and the landform props take none, having their own paint. **Recommendation.** Keep 12%; a stronger gradient reads as a lighting error at noon.

**Decided** 2026-12-08 (Niklas: "I recommend your choices so we can sign off and proceed"): keep as recommended.

### D-381 · 2026-12-08 · holds · The painterly study's object treatments retired with the ink hull

**Question** (WP-2.55b, D-287). WP-2.49's study built the objects' shaders three ways (A today's, B brushed with a thin own-tone outline, C brushed without), behind `?objects=` and the benchmark's trials `objectsA` to `objectsC`. D-287 dropped the ink, D-328 chose homely houses without brush daubs, and the soft forms replace the study's soft shading. **Today.** The study's object treatments are removed with the ink hull (`painterly.ts`, its test and its switches); the study's grass treatments stay (the debug panel's study folder, `TREATMENTS=g1,...` in the render preview). **Recommendation.** Keep them retired; the study's stills in `tools/out/` stay as its record.

**Decided** 2026-12-08 (Niklas: "I recommend your choices so we can sign off and proceed"): keep as recommended.

### D-382 · 2026-12-08 · holds · The soft forms' switch: flat facets and per-face colors, without the ink

**Question** (WP-2.55b). What does switching the soft forms off draw? **Today.** `SOFT_FORMS`, one uniform read by every object's shader through a select (`softForms.ts`), so the two looks need no second set of shaders and the off path is exactly the flat build: face normals, per-face colors and per-vertex occlusion as before the package. The ink hull is gone either way (D-287); nothing draws it any more. Switches: `?softForms=off`, the debug panel's _Soft forms on objects_, `SOFT_FORMS=off` and `TREATMENTS=soft0,soft1` in the render preview, `OFF=softForms` in the benchmarks. **Recommendation.** Keep the switch until the package is signed off and benched on the G14, then remove the flat path and the attributes only it reads.

**Decided** 2026-12-08 (Niklas: "I recommend your choices so we can sign off and proceed"): keep as recommended.

### D-383 · 2026-12-08 · holds · The site buildings and the walker on the kit's shader; rock without its facet tone

**Question** (WP-2.55b, D-347: "every object near the walker is textured"). **Today.** The buildings the structure layer places (the town scatter of towns without a plan and the works yards) read the material kit as the city's houses do since WP-2.55a: their plaster, timber, stone, thatch and tile take one read of the kit at their face coordinates, multiplying their color, and fade to it with distance. The walker goes through the same shader, but the kit has no layer for its cloth, leather and skin (`materials.ts` gives figures none), so it shows the soft forms and its gradient and no texture. With the soft forms on, the cover's stones and the landform props shade round and drop the per-facet tone that WP-2.54b gave each face (a facet in its own tone would show the facets the smooth normal hides); their kit grain, mottle, lichen and moss stay. The per-pixel rock and end grain behind `PAINT_OBJECTS=rocks,wood` are removed as D-376 decided; until the kit lands (about half a second after the start) stones show their flat tone. **Recommendation.** Keep as built; give the kit a cloth and a leather layer (a weave and a soft grain, two more 256 × 256 layers) with the figures of phase 4, when there are more of them than the walker.

**Decided** 2026-12-08 (Niklas: "I recommend your choices so we can sign off and proceed"): keep as recommended.

### D-384 · 2026-12-08 · holds · P-028's cozy proportions split into WP-2.55c

**Question** (WP-2.55b's scope: "P-028's cozy proportions where Niklas accepts them"). P-028 (cozy houses: chunkier, stacked masses, oversized roofs) is open; nothing of it is accepted. **Today.** WP-2.55b builds the shading and color of the forms and leaves the forms themselves as they are; P-028's proportions move to WP-2.55c, which starts only once Niklas decides P-028. The portals, bores and throats also leave WP-2.55b: the tunnels are broken since WP-2.78 (TODO, _Known gaps_), and repainting them waits for that fix. **Recommendation.** Decide P-028 with WP-2.55b's sheets at hand; if accepted, WP-2.55c changes the house and settlement-kit specs and the planned houses' masses, under the same silhouette check and budgets.

**Decided** 2026-12-08 (Niklas: "I recommend your choices so we can sign off and proceed"): keep as recommended.

### D-388 · 2026-12-08 · holds · Bushes where the land has a reason: thickets, margins, verges and rocks

**Question** (Niklas, 2026-12-08, reviewing WP-2.55b: "The incidence of dark green bushes is almost too high; I see them virtually everywhere. We should tune this."). **Today** (before this change) the cover's bushes were a mix share per slot of every open cell (`groundCover.ts`): 0.02 in meadow and 0.05 in scrub, with WP-2.54b's `MORE_BUSHES` (0.022 and 0.05 more, a few on moor, fell and in the desert), and a forest's fringe added 0.06 and the understory 0.12 from a forest density of 0.2 up to the canopy's line. With five slots per 6 m cell, an open meadow held a bush about every 13 m, and since WP-2.79 drew them half as large again and darker (D-366) and they show to 450 m, they read as everywhere. **Change** (`BUSH_INCIDENCE`): the open land's bushes grow only in thickets, a pattern of two octaves of value noise (14 cells, about 84 m, and 4 cells, 24 m, at 0.28) through a ramp from 0.5 to 0.8, which leaves about 56% of open land with no bushes and 15% dense, and gives a thicket's heart 1.3 times the old scatter (about a quarter of the old number over open land); a forest's margin grows its bushes from a density of 0.3 instead of 0.2; field verges grow hedgerow bushes (0.03 per slot times the verge); scree and talus that thin into soil keep a few bushes among their rocks (0.03 per slot). The cover is placed by the renderer from the tiles and is not part of the cached world, so `GENERATOR_VERSION` stays. Counts and sheets: `tools/out/wp279a/` (index.md). **Recommendation.** Keep as built; if bushes still read as too many from afar, lower `open` before narrowing the margins, since the margins and hedgerows are where bushes belong.

**Decided** 2026-12-09 (Niklas: "bush density is good"): keep as built.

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

### D-313 · 2026-12-06 · holds · The human landscape now, keyed to the interim cultural regions

**Question.** P-036 holds road earthworks until history has had its effect (Niklas, 2026-12-05). Do fields and their boundaries wait too? **Proposed** (P-039, section 5): each cultural region gets a field system (open field with ridge-and-furrow, enclosed fields with hedge banks, small walled fields, terraces, basins) and a boundary style, today from the interim style regions (D-171) and from phase 3 from the history's cultures through the same attributes (Rule 14). Ridge-and-furrow 6 to 12 m apart and 0.3 to 0.9 m high in furlongs, with an analytic normal beyond level 12; terraces as an analytic edit; a wall kit. Hollow ways and sunken lanes wait for phase 3 with P-036. **Options.** (a) As proposed. (b) Shading and props now, earthworks after phase 3. **Recommendation.** (a): fields are small earthworks with a cause a player sees today, and the interface lets history take them over.

**Decided** 2026-12-18 (Niklas, "Accept D-313 earthworks now and the three-way split"). (a): fields and their earthworks now, built as WP-2.64a (field systems and ridge-and-furrow), WP-2.64b (terraces) and WP-2.64c (the wall kit, cairns, hedge banks and the paths along the fields, D-761).

### D-314 · 2026-12-06 · open · Ponds and brooks

**Question.** Kettle ponds and wet sinkholes need still water 30 to 200 m across; the narrowest river is about 18 m wide (`RIVER_TUNING.minDischarge` 20 m³/s). **Proposed:** ponds as a water level in the stamp's record, drawn from capped lists per level-9 tile (WP-2.63); brooks of 1 to 4 m in the hollows of wet hillsides from a finer flow threshold on the level-6 tiles, as small protected channels (WP-2.65). **Recommendation.** Both, with brooks the first part to drop if WP-2.65 runs long.

### D-315 · 2026-12-06 · holds · P-039's share of the frame against D-289

**Question.** P-039's parts take at most 2.2 ms of GPU time at the G14 reference (P-039, section 7). With the walk at 9.75 ms, the saga's 3.5 ms and the near cover's 2.0 ms, the sum is 17.45 ms against D-289's 14 ms. **Options.** (a) Hold the target; the governor steps P-039's parts in order (the walls' far range, the stream boulders, the meso band's range, the shading's range). (b) Raise the target to 16 ms. (c) Shrink the budgets of P-022 and P-037 to make room. **Recommendation.** (a), measured package by package on `ramble`, since part of the cost pays for itself (cover before terrain, the micro-facets retired, `detailNoise` retired by the brushwork).

**Decision** (Niklas, 2026-12-06). (a), with a condition: "Let's see what the frame budget ends up with; your recommendation is fair, but we really need this to work." Each package meets its own line of P-039's budget table on the G14 before sign-off, and one over its line is made cheaper before it ships; the governor's steps serve adapters weaker than the reference, not the reference.

### D-316 · 2026-12-06 · superseded · The run order of P-039's packages

**Question.** Where WP-2.61 to WP-2.66 and the rescoped WP-2.15, WP-2.32 and WP-2.34 run. **Recommendation** (P-039, Run order). WP-2.61 after WP-2.60; WP-2.62 and WP-2.63 before WP-2.51, so the painted light and brushwork are judged on the ground they paint; WP-2.15, WP-2.64 and WP-2.32 after WP-2.5; WP-2.65 after WP-2.6; WP-2.34 where it stands; WP-2.66 after WP-2.8. WP-2.67 was reserved and is not used.

_Note 2026-12-06:_ D-319 proposes one run order for P-039 and P-040 together (macro terrain before micro, both before the brushwork); deciding D-319 decides this entry.
**Superseded 2026-12-08 by D-387:** P-039's packages move to the later polish block after phase 3 opens.

## Decisions on P-040, the geology layer

### D-317 · 2026-12-06 · holds · A geology layer

**Question.** The mountains look alike: rock is drawn per coarse cell by noise from the province (`src/world/lithology.ts`), blurred over 15 to 25 km before the erosion sees it, reduced to two blurred scalars (`layered`, `hard`) for the tile kernel, and never read by the terrain shader, which paints rock by slope and aridity (`landShading.ts`); layers are horizontal at a fixed 75 m, and nothing has a dip (P-040's audit). **Decision** (Niklas, 2026-12-06). Wanderglobe adopts a geology layer that replaces the uniform mountains with distinct geology shaping landforms, looks, ecology, culture and narrative. A `geology` stage builds a lithology from a simplified geological history (basement, old orogenies with metamorphic belts, granite plutons and serpentine slivers, layered basins of limestone, sandstone, shale, dolomite and evaporite, volcanic provinces of basalt and tuff, fold belts that tilt the layers, uplift and stripping, surface covers), with bedding and dip, and one rock function answers which rock lies at any point and height. Each rock has a profile: erodibility and talus for differential erosion (cliffs, caprocks, mesas, cuestas, hogbacks), a landform signature, a palette and brush style with bands that follow the dip, soils and vegetation, building stone and resources. The historian and the director read the geology through the world graph; the director may nudge rock locally where a zone comes out bland, under D-045. P-040 (`docs/proposals/P-040-geology.md`) holds the design, the budgets, the benchmark seeds and the packages WP-2.68 to WP-2.77. **Rationale.** One cause for edges, dip, color, soils, stone and stories; rock as a surface property cannot expose a different rock in a valley or tilt a bed, and stamps repeat (P-040, Options).

### D-318 · 2026-12-06 · holds · The karst towers removed

**Question.** `src/world/props.ts` scatters `prop-karst-tower` (one seven-sided column with a green cap, 148 m at scale 1, varied only by scale and turn) on 30% of 190 m cells of wet warm limestone, 3% of other limestone and 22% of shallow sea beside limestone, at heights unrelated to the relief. D-130 already found them out of place. **Decision** (Niklas, 2026-12-06). The current karst towers look bad and are removed: the kind, its spec and far model, the drowned towers and the karst bay's crowding of props (WP-2.68). Karst emerges instead from the limestone profile and the erosion: flow lost underground, dry valleys, gorges where rivers cross limestone, springs at the contact with impermeable beds, poljes, and in the tile kernel dolines, pavements and cone karst; karst caves are recorded as cave systems for WP-2.37, the underground sites of D-115 and P-021's delves (P-040, Karst). The sandstone pillars and inselbergs stay until WP-2.38. Narrows D-130 and WP-2.38, which no longer cover a karst kind. **Clarified** (Niklas, 2026-12-06, on P-040): "of course we may get karst towers from the new more advanced geology; if integrated with the height field, excellent (if it is possible)". It is possible within limits: tower karst returns as a kind of P-039's landform stamps, gated by the rock function (thick, pure limestone with wide joints, a wet warm climate, low ground the erosion left after stripping the cover), drawn into the height field with walls up to about 80° (a 100 m rise over two 3 m vertices at level 12), flat or domed tops that keep their forest, and talus and doline floors between them; undercut bases and overhangs stay out, since rock meshes are parked (D-308). Built in WP-2.73.

### D-319 · 2026-12-06 · superseded · One run order for macro and micro terrain

**Question.** Where do P-040's packages (WP-2.68 to WP-2.77) and P-039's (WP-2.61 to WP-2.66, WP-2.15, WP-2.32, WP-2.34) go in phase 2's run order (D-091, D-291)? Niklas asked on 2026-12-06 to integrate the two: geology is the macro terrain, micro-terrain the small scale, and the stamps read the rock. This entry answers D-316 for both proposals together. **Today** the packages are in the build order without a place in the run. **Recommendation** (P-040, Macro and micro terrain). After WP-2.60: WP-2.68 (towers out, the baseline) and WP-2.61 (the interest baseline), which measure and remove; then the macro terrain, WP-2.69 to WP-2.71 (the history and rock function, rock in the erosion, layered rock in the kernel); then WP-2.62 (relief at 50 to 500 m) and WP-2.63 (the stamp framework, its gates reading the rock function); then WP-2.72 and WP-2.73 (rock and karst kinds as stamps, karst hydrology, potential caves); then the painted saga from WP-2.51 on, with WP-2.74 directly after WP-2.53 and WP-2.75 with or after WP-2.60's follow-ups; WP-2.76 and WP-2.77 before WP-2.7; P-039's WP-2.15, WP-2.64, WP-2.32, WP-2.65, WP-2.34 and WP-2.66 where D-316's proposal puts them. Macro before micro, and both before the brushwork that paints them.

**Superseded 2026-12-08 by D-387:** WP-2.68 to WP-2.71 and WP-2.74 run now; the rest of P-040 and all of P-039 go to the later polish block in this entry's relative order.

### D-320 · 2026-12-06 · holds · Every proposal file is named `P-nnn-slug.md`

**Decision** (Niklas, 2026-12-06: "perhaps they should all be consistent"). The five proposals named without their id were renamed: `P-027-living-adventurers.md`, `P-030-magic-and-shards.md`, `P-031-factions-and-borderlands.md`, `P-039-micro-terrain.md` and `P-040-geology.md`, with every reference in the documents updated. The rule in `docs/proposals/README.md` stands for every new proposal.

### D-321 · 2026-12-06 · holds · Generation time is not a concern

**Decision** (Niklas, 2026-12-06, a general rule). World generation may take time. No stage of the physical pipeline, the history simulation or the director has a time budget, and no design gives up quality or depth to generate faster; the result is cached and the world reloads from its seed. Stages still report into the timing report and the build screen shows progress, so a slow stage is seen. Frame budgets during play (D-289) are unaffected. Supersedes D-048 and D-029's clause on a few minutes; generalizes D-208.

### D-322 · 2026-12-06 · holds · Caves as potential caves

**Decision** (Niklas, 2026-12-06, on P-040). A cave cannot be stored in a height field, so the geology does not build caves: it records **potential caves** in the world graph, each with its cause (a karst system from sink to spring, a lava tube, a sea cave, a mine's vein), its mouths on the surface, its rock, levels, joint directions and an estimated extent, and nothing else. The historian and the director pick from them in later stages and turn the chosen ones into dungeons or sites (D-115, P-021, P-025), built as contained shapes by WP-2.37's mesher; a cave may stay empty, a dungeon with nothing in it. Unpicked potential caves leave at most a mouth or a spring on the surface. Built in WP-2.73 (karst) and WP-2.72 (lava tubes, sea caves); mines come from the history (phase 3).

### D-387 · 2026-12-08 · holds · The order to phase 3: the bushes, the geology core, water, then the history

**Decision** (Niklas, 2026-12-08: "I want to make progress. New geology history awaits, and also at some point better water. I also want to get into phase 3 with the history and culture and director."). Asked for the order, he chose: tune the bushes' incidence now (a follow-up of WP-2.79, D-388); then the geology core, WP-2.68, WP-2.69, WP-2.70, WP-2.71 and WP-2.74 (the baseline and the karst towers out; the geological history and the rock function; rock in the erosion; layered rock in the tile kernel; rock in the paint); then a discussion of water; then phase 3. The other open phase-2 packages (WP-2.60 to WP-2.66, WP-2.52, WP-2.53, WP-2.57, WP-2.58, WP-2.55c, WP-2.59, WP-2.24, WP-2.23, WP-2.5, WP-2.15, WP-2.32, WP-2.6, WP-2.10, WP-2.56, WP-2.16, WP-2.33, WP-2.17, WP-2.34, WP-2.37, WP-2.38, WP-2.7, WP-2.8, WP-2.28, WP-2.18, WP-2.19, WP-2.25 to WP-2.27, WP-2.72, WP-2.73, WP-2.75 to WP-2.77) and the tunnels' fix in `TODO.md`'s _Known Gaps_ move to a later polish block, _Phase 2 polish_ in `docs/build-order.md`, which runs after phase 3 opens. Ids and scopes stay. Supersedes D-316 and D-319; changes the run order of D-091 and D-291.

**Prerequisites checked** (2026-12-08, against `docs/build-order.md` and `docs/design.md`, Section 15). None of the moved packages is an input of phase 3: its packages need the world graph, which exists, and the history's own first package; P-026's thresholds package is phase 3's own. Several are inputs of **phase 4** (the director and zones) and are marked _before phase 4_ in the polish block: WP-2.5, the zone tier (P-031.3 lists it; the director's zones and level bands rest on its zone record); WP-2.7 and WP-2.8 (phase 4 places dioramas by zone brief on the kit and the ambient placement stage); WP-2.57, the color script, which the director's brief overrides from phase 4 (D-288); WP-2.66, the director's nudges of stamps recorded for phase 4; WP-2.77, the geological record the director reads. Two notes on the core's order: WP-2.74 was to follow WP-2.53 (D-319's recommendation), but WP-2.53 is narrowed to smooth road profiles (D-327), which the rock paint does not need; and from WP-2.68 to the polish block's WP-2.73 the world has no karst towers, as D-318 accepts. The polish block's internal order is D-319's and D-091's relative order, open to Niklas.

**Rationale.** Progress toward the game: the geology core changes the ground every later stage reads (the history's peoples, stone and resources, the director's zones), so it comes before the history; the polish packages refine what the player sees and can come between later packages.

### D-389 · 2026-12-08 · holds · WP-2.68 split into WP-2.68a and WP-2.68b

**Question.** WP-2.68 removes the karst towers and makes the geology baseline: the seeds confirmed, the maps, the cost table and the station renders. The renders alone are up to five seeds times nine rock families times three distances times two suns, some 270 frames on lavapipe, a review of their own. **Today** WP-2.68a is built (the towers out, the seeds, maps and costs); WP-2.68b (the stations found and rendered as the before set) is in the build order, not started. **Recommendation.** Keep the split; run WP-2.68b before WP-2.69, since its renders are the before set every later geology package is judged against.

**Decided** 2026-12-09 (Niklas: "please sign off and proceed", on the recommendation to fold WP-2.68b into WP-2.69): keep the split; WP-2.68b is not run on its own, and WP-2.69 renders the stations it changes as its own before and after.

### D-390 · 2026-12-08 · holds · The karst bay wonder without its towers

**Question.** The karst bay is still chosen as a wonder on tropical coastal karst platforms (`wonders.ts`) and named, but without the towers it crowded it shows as a plain coast until WP-2.73 recasts it (P-040). **Today** it is chosen and named as before; nothing in the tiles shapes it. **Recommendation.** Leave the choice as it is until WP-2.73: dropping it from the candidates now would change the chosen wonders and their names (a `GENERATOR_VERSION` bump) for a few packages only.

**Decided** 2026-12-09 (Niklas): keep the karst bay wonder as it is until WP-2.73 recasts it.

### D-391 · 2026-12-08 · holds · The kernel's cost baseline for P-040's budget

**Question.** P-040 budgets the rock remap and fields at +15% per level-6 tile on lavapipe against 60.8 ms (generator 12, WP-2.41c's 16 lowland windows on that day's container). **Today** `tools/geology.preview.ts` times 16 land tiles spread over seed 1983's land (a fixed stride over the grid) at 80.2 ms a tile on this container: other tiles (mountains among them) and another machine. **Recommendation.** Take the tool's set, re-measured in the same run as the change, as P-040's reference for WP-2.70 to WP-2.72, since a budget in percent needs before and after on one machine and one set of tiles.

**Decided** 2026-12-09 (Niklas: "ok, but offline (generation) cost is a cost I am willing to pay"): the 16 land tiles are the reference for the tile kernel's cost; the budget binds the kernel that builds tiles while the game runs, while the generation of a world may cost more where the geology needs it.

### D-395 · 2026-12-09 · holds · The lithology byte derived from the rock function

**Question.** WP-2.69 replaces the per-cell draw of rock (`assignLithology`) with the geological record, but every reader of rock today (the erosion's erodibility and talus, the tile kernel's landform masks, the biomes' soil, the shading, props, zones and wonders) reads the ten-value lithology byte. How is the byte made from the record until WP-2.70 to WP-2.75 move those readers onto the rock function? **Today** the byte is the rock at the surface mapped onto the old values (`LEGACY_ROCK` in `src/world/geology/rocks.ts`): gneiss and quartzite as granite, slate and serpentine as schist, marble and dolomite as limestone, evaporite as shale, tuff as ash, conglomerate as sandstone. A cover shows only where the byte had it before (loess, till and ash fall) and at least 8 m thick; under alluvium and dune sand the byte takes the bedrock. `LAYERED` is set on bedded sedimentary rock whose beds dip under 6°, so a fold belt's tilted beds no longer carry the 75 m strata. A domain of the ocean setting gives basalt on land (an island too small to be a body of its own) and nothing at sea. The coarse pass evaluates it at the surface estimate (D-396), the global pass at the eroded heights. **Recommendation.** Keep it until the readers move: it keeps every current reader working, and each later package retires a part of it.

**Rationale.** P-040 asks for the byte to become the surface unit's rock "so every current reader keeps working through the migration"; the mapping takes the nearest old value by erodibility and look.

**Decided** 2026-12-09 (Niklas: "I will sign off on everything."), as recommended.

### D-396 · 2026-12-09 · holds · Where the geology stage runs, and the surface it is cut at

**Question.** P-040 places the `geology` stage after the provinces and before the uplift, with a stripping depth per domain that decides which unit crops out. But the coarse pass has no eroded surface: the global pass's eroded ground stands some 6 to 14 times the coarse heights, so a column cut at the coarse height would show its top units everywhere. **Today** the stage runs after the climate modifiers, before the byte (`src/world/pipeline.ts`): the karst platforms, soft sediment and glaciated lowland are carved from the climate as before (`finishProvinces`, same stream, so the province maps are identical), then the geology reads them. Each domain's datum is set from an estimate of the eroded surface, the coarse height times a gain per province (the median ratio of eroded to coarse height on seed 1983 at generator 12: from 6 for a young range to 13.9 for an arc), less its mean structure, plus a stripping share of its column. Nothing upstream of the stage changes. **Recommendation.** Keep the placement: geology does not yet shape the uplift (WP-2.70 brings rock into the erosion, which reads the rock at the current surface each iteration and then needs no estimate). Re-measure the gains if the erosion's gain changes.

**Rationale.** A stage placed earlier would change the stages after it for no gain while nothing reads the rock before the erosion; the measured gains put the outcrop where the eroded ground will be.

**Decided** 2026-12-09 (Niklas: "I will sign off on everything."), as recommended.

### D-397 · 2026-12-09 · holds · The record's shape

**Question.** P-040 sketches the record: up to 4,096 domains, 1,024 columns of up to 12 units, a domain id per global cell with edges warped by 1 to 5 km of noise. **Today** (`src/world/geology/record.ts`) domains are kept per coarse cell (6 km) and looked up through a direction warped by noise of 14 km wavelength and 2.5 km amplitude, so the global grid and the tiles need no domain map of their own; domains are Poisson-disc seeds per connected body of one setting (spacing 22 to 70 km by setting, 25 km in forelands within 180 km of a young range), grown inside their body; fragments of a setting under 4 coarse cells join their neighbors' setting. Columns hold at most 12 units, the last the basement (thrust stacks keep their top 11); a per-cell structural surface (a blurred share of the coarse relief, larger in basins and on plateaus) lets beds follow the land's broad shape. Plutons, serpentine slivers and volcanic necks are intrusions with a roof height, listed per cell in two slots. Covers are a kind and a depth per cell; `rockAt` needs the caller's surface height to place them. The record is 1.5 MB on the CPU, stored in the world cache with the coarse world. **Recommendation.** Keep it; WP-2.70 decides whether the erosion's GPU pass wants a domain map at 512² or the same warped lookup.

**Rationale.** The coarse domains are as many as P-040 asks for (about 790 to 1,030 per seed) at a quarter of the memory, and the warp hides the 6 km grid.

**Decided** 2026-12-09 (Niklas: "I will sign off on everything."), as recommended.

### D-398 · 2026-12-09 · holds · Today's landforms change with the derived byte

**Question.** The derived byte (D-395) agrees with the old one on 55 to 58% of land cells on the five benchmark seeds; the rock shares stay close, but where each rock lies follows the domains now, and the strata and karst gates in the tile kernel follow the byte. Biomes, through soil, agree on 95 to 97% of land. The eroded heights move a few meters with the erodibility, and where a closed depression's sill rises the lake behind it spreads: on seed 9 a glacial trough's lake on till grows from 919 to 5,746 global cells (some 13,000 km²) as its outlet rises 8 m, and lakes cover 1.9% of that seed's land against 1.0% before; on the other four seeds lake cover moves from 0.41 to 0.50% of land (1983), 0.38 to 0.38% (4), 1.13 to 1.25% (6) and 0.16 to 0.16% (14). The station renders show the change where it is largest. **Today** the change ships with WP-2.69 (generator 13). **Recommendation.** Accept it: the old byte was noise by province, and the new one has a cause; WP-2.70 to WP-2.72 replace what the byte gates.

**Rationale.** Keeping the old byte beside the record would mean two sources of rock, against Rule 13's one source per layer.

**Decided** 2026-12-09 (Niklas: "I will sign off on everything."), as recommended.

### D-399 · 2026-12-09 · holds · Micro-terrain joins the run order after the geology core

**Question.** D-387 put P-039's micro-terrain packages (WP-2.61 to WP-2.66) in the later polish block. Niklas asked on 2026-12-09 to bring micro-terrain into phase 2's run order: "I talked about micro-terrain earlier to be added to WP2. I think that is still important to do, as there is not a lot of visual at low level."

**Decision.** WP-2.61 to WP-2.66 run after the geology core (WP-2.70, WP-2.71, WP-2.74), in their own order, and before the discussion of water and phase 3. WP-2.15, WP-2.32 and WP-2.34 (rescoped by P-039, D-312) stay in the polish block until WP-2.61's baseline shows what the near ground still lacks. Supersedes D-387 in this one point.

**Rationale.** The geology core sets the rock that the stamps and the relief at 50 to 500 m read (P-040 integrates both as the macro and micro terrain), so micro-terrain after it builds on the final rock; the near ground is where the world shows least today.

### D-401 · 2026-12-09 · holds · The rock map on the global grid

**Question.** D-397 left to WP-2.70 whether the erosion's GPU pass wants a domain map at 512² or the rock function's warped lookup. **Today** (`src/world/geology/rockMap.ts`) the worker builds a **rock map** before the erosion: per global cell the parts of the rock function that do not depend on height (the domain's column, the bed plane's height at the cell's center with its datum, structure, dip and folds, the cover and its thickness, whether the domain is ocean floor, and the intrusions whose plan holds the center, in the rock function's order), 16 bytes a cell (25 MB at 512², on the GPU during the erosion only), from the CPU's own warped lookup, so the erosion's rock and the CPU's agree cell for cell (the test asks 99.9%; float32 bed planes move a contact by millimeters). The WGSL `surfaceRock` walks the column at any height and returns the rock the lithology byte maps (covers as D-395 takes them). It takes 1.5 to 2.3 s per world on the worker. Nothing is stored: the map is rebuilt with each world. **Recommendation.** Keep it for the erosion; WP-2.71's kernel evaluates the rock per sample at 6 m and will want the warped lookup on the GPU (the noise is already ported, `noiseWgsl.ts`), not a map at 1.5 km.

**Rationale.** A map built from the CPU's lookup is exact and simple; the GPU port of the warp is needed only where a 1.5 km map is too coarse, which the erosion is not.

**Decided** 2026-12-09 (Niklas: "Agree with D-401 through D-405."), as recommended.

### D-402 · 2026-12-09 · holds · The rock at the erosion's current surface, without the blur

**Question.** P-040 asks the erosion to read the rock at its current surface each iteration, with K and talus per rock and no blur. But the erosion works in reference meters before the landform gain (×12 over the valley floor), and the record is laid out for the physical eroded surface (D-396). **Today** (`src/world/gpu/erosion.ts`) each iteration carries the reference height to the physical height the record expects, as the gain will (the valley floor, the lowest ground within 20 km smoothed, refreshed with the routing surface every 25 iterations; the peaks' compression), and walks the column there. The rock sets: K = P-040's erodibility over the unit's hardness (0.7 to 1.3); the talus = 0.6 × P-040's factor × the hardness, a pair of cells taking the talus of the higher one's rock (so the exchange stays symmetric and conserves material); the hillslope diffusion × K, so soft rock grades and hard rock keeps its edges. The six-pass erodibility blur is gone (`erodibilityField` serves only worlds stored before the geology), and the landform gain's smoothing of the relief above the floor (two passes) leaves out neighbors whose K differs by more than half again, so a step at a contact survives the gain: without that, steps the rock makes are blurred away (the edge check's share at 0.3 stays at 12% on seed 1983; with it, 30%). The datum still comes from D-396's estimate: the stage runs before the erosion and needs a surface to lay the columns out on; the erosion then cuts into the column where its surface goes. **The band limit** (review of 2026-12-09): the rock read cell by cell striped the eroded relief where the folds and the dip cut thin units into bands one or two cells wide, so the erosion now sees no unit whose band the bed plane's pattern makes narrower than three cells (`ROCK_BAND_CELLS`): where the plane changes by g meters from a cell to a neighbor of its column, a unit thinner than 3g gives way to the nearest unit of the column at least that thick, and contacts between such units stay where they are; then a cell whose rock differs from both its neighbors along a row or a column, which agree, takes theirs (the last one-cell bands, where a slope narrows a band the plane leaves wide). Limiting by the surface's slope as well was tried and dropped: the slope changes cell by cell, so the limit itself flickered (more one-cell bands, 2.8% of layered land against 1.6%) and the edge check at 0.3 fell to 4% on seed 1983. The erosion on lavapipe takes 191.5 s against 118 s before the rock (153 s without the band limit; seed 1983, 512²). **Recommendation.** Keep it. A weathering term that lowers soft rock between the channels was tried and gave 1 to 3 points on the edge check for a lower land, and is not in.

**Rationale.** The gain is how the eroded relief reaches Earth's proportions; reading the rock anywhere else than at the height the gain will give would cut the column at the wrong unit.

**Decided** 2026-12-09 (Niklas: "Agree with D-401 through D-405."), as recommended.

### D-403 · 2026-12-09 · holds · Karst in the erosion: a sink's capacity, the groundwater's path, the springs, and the rivers

**Question.** P-040: a cell of soluble rock passes min(0.8, σ · P / P₀) of its flow into a groundwater store, the store returns its water at springs at the base of the soluble unit, and "a river that arrives from non-karst ground keeps its flow". Taken literally the first rule takes 80% of any river at its first limestone cell. **Today** a cell sinks min(0.8, σ · P / 1,000 mm) of its surface flow but at most the rain of six cells (a sink's capacity), so small valleys hang dry while a large river loses little; the store follows the drainage underground (the same receivers) and comes back up at the first cell downstream whose rock holds no karst, the contact P-040 names or the unit's lowest outcrop; the incision sees only the surface flow. Cells that return at least 10 km²·m/yr are listed as springs (`FinishResult.springs`: 847 to 1,297 per seed). On seed 1983 the soluble outcrop stands 95 m higher on average with the karst than without (1,659 against 1,564 m, measured before the band limit): the plateaus between the gorges stay high. **The CPU's drainage, rivers and lakes do not see the loss**: a dry valley in the eroded ground may still carry a drawn river. **Recommendation.** Keep the erosion's rule; bring the sinks into the CPU drainage (rivers that end at a sink, springs that start one) with WP-2.73, which records the karst systems in the graph and judges P-040's karst check, since dry rivers move roads, bridges and settlements and want their own review.

**Rationale.** A capacity is the simplest reading of P-040's own two sentences; the CPU rivers feed the graph, which a change in the erosion should not move by surprise.

**Decided** 2026-12-09 (Niklas: "Agree with D-401 through D-405."), as recommended.

### D-404 · 2026-12-09 · holds · P-040's edge check on the 1.5 km grid

**Question.** P-040: "the eroded grid has slope breaks (a slope change of more than 0.3 across one cell) along at least 60% of hard-over-soft contacts in layered domains". **Today** (`tools/rockErosion.preview.ts`) a contact is a pair of land cells side by side in a domain of a basin, platform, plateau or fold belt, in one column, the higher cell's unit above the lower's and K rising by at least half again; the slope change is taken along the line through the pair in physical meters per meter. The rock is the band-limited rock the erosion sees (D-402). Before (generator 13) 3.2 to 6.8% of the contacts break at 0.3, after (generator 14) 16.3 to 27.4%; at 0.2, 28 to 40%; at 0.1, 53 to 61% (before 12 to 18%). Without the band limit the after figures were 24.2 to 36.4% at 0.3 and 65 to 76% at 0.1, but a share of those breaks were the stripes themselves: one- and two-cell bands of alternating erodibility make a slope change at every cell. The 60% at 0.3 is not met: a slope change of 0.3 across a 1.5 km cell is a 460 m step in the slope's rise, which the gain's valley floor and the grid's own smoothing rarely leave, and the scarps themselves are WP-2.71's (the remap sharpens each contact to its rock's face angle at 6 m). **Recommendation.** Judge the check at 0.1 on the global grid (53 to 61% against 12 to 18% before; P-040's 60% passes on seeds 6 and 9 and falls short by up to 7 points on the others) and leave the steep faces to WP-2.71's own check from the road; or keep 0.3 and accept WP-2.70 as built with the check open.

**Rationale.** The check was written before the grid was measured; the number that separates rock-made edges from the old blur on this grid is the change at 0.1 to 0.2.

**Decided** 2026-12-09 (Niklas: "Agree with D-401 through D-405."), as recommended.

### D-405 · 2026-12-09 · holds · The world changes with rock in the erosion

**Question.** The rock's erodibility now ranges from 0.25 to 3 cell by cell instead of 0.55 to 2 blurred over 15 to 25 km, so the eroded heights move everywhere. **Today** (generator 14) the mean height on land rises 14 to 69 m (1983: 1,016 → 1,079 m; 4: 1,067 → 1,117; 6: 1,144 → 1,158; 9: 922 → 955; 14: 1,055 → 1,124), the mean change of height on land is 131 to 169 m, the coastlines stay (land share unchanged to the cell), and lakes cover, as a share of land: 1983 0.50 → 0.61% (4,752 → 5,770 km²), 4 0.38 → 0.57% (3,525 → 5,337), 6 1.25 → 1.61% (11,761 → 15,158), 9 1.88 → 1.01% (17,950 → 9,615: D-398's grown glacial lake shrinks again), 14 0.16 → 0.30% (1,512 → 2,822). Rivers: 1983 694 → 725, 4 696 → 719, 6 571 → 580, 9 571 → 591, 14 704 → 777. With the band limit (D-402) the folds' beds show in the relief only where their bands are at least three cells wide; the speckle of thin units alternating cell by cell is gone. **Recommendation.** Accept it; look at the fold belts' ridges on the relief sheets, and if they read as a pattern rather than as hogbacks, widen the folds' wavelength in the geology stage (WP-2.71 sharpens them at 6 m).

**Rationale.** The change is the package's purpose: the rock now shapes the eroded ground where it lies.

**Decided** 2026-12-09 (Niklas: "Agree with D-401 through D-405."), as recommended.

### D-406 · 2026-12-09 · holds · Spectacular over realistic terrain

**Decision.** Where realism and drama pull apart in the physical layer, choose drama: higher relief contrast, bolder cliffs and rock bands, varied landforms and both tall and low coasts. Overhangs stay out for now. Generation time is no constraint (D-391); the runtime budget still binds.

**Rationale.** Niklas, 2026-12-09: "my goal is for varied, diverse, and spectacular terrain. I am prefer this over realism. No overhangs or anything right now, but I do really want epic and amazing terrain." It serves pillar 3 (majestic, epic and cozy) and guides WP-2.71, WP-2.74 and P-039's packages.

### D-407 · 2026-12-09 · holds · Tors and round granite domes out

**Decision** (Niklas, 2026-12-09, WP-2.70 review): "tors and round granite domes go (the round hills should come from the relief)". Built in the WP-2.70 follow-up as the karst towers went in WP-2.68a (D-318): `prop-inselberg` and its far model are removed (`src/world/props.ts`, `src/data/models/prop-inselberg*.json`, `src/render/world/props/propLayer.ts`), and nothing takes their place on granite; the tile kernel's tors on the hard knolls' tops (`torHeight`, 20 m) are out too (0, the term left out of the shader; generator 11's tuning keeps its 14 m for the comparison). Pillars stay the one landform prop. Granite domes and tors return in the height field as stamps (WP-2.72).

**Rationale.** The inselbergs stood on the ground as models, round and alike, 31 to 39 to a 12 km tile on the granite shields of all five benchmark seeds (`tools/domeStations.preview.ts` on generator 14), and read as placed objects rather than landforms; the kernel's tors were bumps on the knolls of the same rock. The relief, not a prop, should make round hills (D-406).

### D-408 · 2026-12-09 · holds · The coastline is no rock contact

**Question.** WP-2.70 stops the smoothing of the landform gain's relief at rock contacts (`ROCK_EROSION.contactRatio`, D-402): a neighbor whose erodibility differs by more than half again is left out. The sea's cells carry a placeholder K of 1, so wherever the coast's rock is harder or softer than that, the sea dropped out of the coast's smoothing, and the coast kept the gain's full relief at the shore. Generator 14's coastal cells (land cells of the global grid beside the sea) stood at a median of 449 to 1,059 m on the five seeds against 301 to 825 m on generator 13; with `contactRatio` 0, 305 m on seed 1983 against 454 m (`tools/coastExperiment.preview.ts`). **Today** (generator 15, the WP-2.70 follow-up): the sea's cells are always in the smoothing (`rock.w < 0`), as before the rock; the coastal cells' median is 241 to 564 m, below generator 13's, since a coast's land neighbors of another rock still drop out and the sea's zero weighs more. On level-6 tiles round the coasts, ground 25 m or more above the sea 150 m inland falls from 20 to 29% of the shore (generator 14) to 11 to 19%, and the shore steeper than 0.7 from 4 to 5% to about 1% (`tools/out/wp270f/coast-g14-g15.md`). The forest's share of land is back within half a point of generator 13 on the global grid (`forest-g13-g15.md`). **Recommendation.** Keep the fix: the contact rule was meant for rock against rock, and the coast's height should come from D-409's choice, not from the sea's placeholder.

**Decided** 2026-12-09 (Niklas: "D-408 - good"), as recommended.

**Rationale.** A side effect of WP-2.70, found by the coast profile; it raised the coasts Niklas saw as too tall by half again.

### D-409 · 2026-12-09 · superseded · Tall and low coasts

**Question.** Niklas, 2026-12-09: the coasts read too tall almost everywhere, though some have low banks; D-406 wants both tall and low coasts, tall on hard rock and low on soft rock, deltas and river mouths. **Today** (generator 15, `tools/out/wp270f/coast-*.md`): the erosion leaves the coasts at sea level (with the landform gain at 1, the coastal cells stand at 0 to 1 m on seed 1983), and the gain raises them. The gain multiplies the relief above the valley floor by 12, and the floor is the lowest ground within 20 km, which at a coast is the sea floor: the coast's relief is the near sea's depth plus the land's own, so the coastal cells stand at a median of 241 to 564 m (90th percentile 1.6 to 1.9 km) over a sea cell at a median of −3 m. The tile kernel draws the shore between them, 1.5 km apart: the ground stands at a median of 5 to 6 m within 150 m of the sea, 23 to 32 m at 500 m, 129 to 234 m at 1 km and 268 to 568 m at 2 km, by seed, so most coasts rise to hills a few hundred meters high within a kilometer or two. The kernel's coastal profile reads the same slope: its cliff gate (the global slope times 1,500 m at 50 m or more) is open on 38 to 50% of the shore by seed (32 to 79% by rock), and its beaches need less than 40 to 90 m of it, so beaches are rare. Low banks (5 m or less 150 m inland) make 10 to 14% of the shore by seed; tall ground (25 m or more) 11 to 19%. The coasts' height follows the province and the sea's depth, not the rock: granite and gneiss and schist, the hardest rocks, have the lowest coasts (6 to 7% tall, 18 to 21% low; the shields' seas are shallow), loess, volcanic ash, basalt, shale and sandstone the tallest (19 to 31% tall, 6 to 15% low). **Recommendation.** A package that sets the coast's height by rock: (1) the gain's valley floor no lower than sea level on land, so the sea's depth no longer lifts the coast and every coast starts low, with the land's own relief behind it; (2) on hard rock (erodibility under about 0.6: granite, gneiss, basalt, quartzite, massive limestone) a share of the sea's depth back in the floor, blended by K, for tall coasts and cliffs; soft rock, deltas and the ground within a few kilometers of a river mouth keep the floor at sea level, for low banks, beaches and marsh; (3) the kernel's cliff and beach gates read the rock's hardness besides the slope, and WP-2.71's remap cuts the hard coasts' faces. Target: on the five seeds about a third of the shore tall (25 m or more at 150 m) and a third low (5 m or less), the tall share at least twice as high on hard rock as on soft. It changes every coast's ground, so it bumps `GENERATOR_VERSION` and the benchmark paths are laid out again; it could run before WP-2.71 or with it.

**Decided** 2026-12-09 (Niklas: "D-409 - nice, agreed"), as recommended; built as WP-2.81, before WP-2.71.

**Rationale.** D-406: drama where the rock gives it, and room for harbors, beaches and deltas where it does not. Today's tall coasts come from the gain's floor, not from the rock, so they are neither where D-406 wants them nor varied.

**Superseded 2026-12-10 by D-415:** the sea's depth put back into the floor on hard rock raised isolated hard coastal cells into spires kilometers tall; the floor at sea level stays, the rock-gated kernel goes, and a coast's height is left to the plates and the erosion.

### D-411 · 2026-12-09 · holds · Sandstone pillars out

**Decision** (Niklas, 2026-12-09, the WP-2.70 follow-up's review, with a view of seed 1983 at −35.33°, 150.27°: "I still see tors"): the sandstone pillar props (`prop-pillar` and its far model), placed in layered sandstone in dry country and crowded near pillar-forest wonders (`src/world/props.ts`), go as the tors and domes went (D-407). With them no landform prop remains. Pillars, hoodoos and buttes return in the height field: WP-2.71's layered rock cuts mesas and buttes, and WP-2.72's stamps the towers and needles. Built in WP-2.81.

**Rationale.** The pillars stand on flat sand as alike, capped columns, scattered rather than cut from a scarp, and read as placed objects, as the domes did. D-406 wants such forms from the relief.

### D-412 · 2026-12-09 · superseded · The coasts by rock: the ratio holds, the thirds do not

**Question.** D-409 sets a target for WP-2.81: on seeds 1983, 4, 6, 9 and 14 about a third of the shore tall (25 m or more 150 m inland) and a third low (5 m or less), the tall share at least twice as high on hard rock as on soft. Is generator 16 close enough? **Today** (WP-2.81, generator 16; `tools/coastProfile.preview.ts`, `tools/out/wp281/coast-g15-g16.md`). The erosion's landform gain takes its valley floor no lower than sea level on land, and on hard rock gives back twice the sea's depth times one minus a smoothstep of the erodibility from 0.45 to 0.7, except within three cells of a river mouth (`LANDFORM.floorAtSea`, `hardShare`, `hardK`, `mouthFlow`, `mouthCells` in `erosion.ts`); the tile kernel reads a hardness per coastal cell packed into its material word and widens the cliff band, eases the cliff gate, raises the cliff's least height to 120 m and steepens its profile on hard rock, and makes cliffs a quarter as likely and beaches broader and taller on soft rock (`coastHard`, `hardCliff`, `hardHeadland`, `hardCliffPower`, `hardBand`, `hardRiver`, `softCliff`, `softBeach`, `softBeachHeight`; `cliffMax` 300 m, was 220). The coastal cells' median falls from 241 to 564 m to 39 to 146 m by seed. Hard rock (granite and gneiss, basalt, limestone) against soft (sandstone, shale, volcanic ash, loess, till), all seeds: tall 18% → 32% against 19% → 11%, low 12% → 9% against 12% → 26%; the ratio of the tall shares 1.0 → 2.9 (2.4 to 4.7 by seed). Over the whole shore: tall 12 to 19% → 13 to 22% by seed, low 10 to 14% → 15 to 21%; the shore steeper than 0.7 m/m 1% → 2 to 4%. Hard coasts can now stand as tall as a range: on the GPU tests' default world the highest dry ground is a coast whose level-6 tile falls 9 km to the sea (the crest test of `tests/gpu/tileSynth.test.ts` now measures the highest inland peak). So the ratio is met and the thirds are not: the whole shore stays a little over a sixth tall and a sixth low. The first 150 m stays low almost everywhere (the median 5 m within 150 m on every seed, 3 to 8 m by rock): the global grid's coastal cell lies 1.5 km from the sea's, and the kernel's cliffs, even at extreme settings tried (`TUNE=` with a cliff of 300 m on every hard shore, the gate wide open), moved the tall share by a few points only; the glaciated coasts' skerries flatten the shore after the cliffs, and much of the shore (the shore samples of no rock, about a fifth, and till, loess and ash) is soft or unknown rock by design. **Options.** (a) Accept generator 16 as the coast by rock and let WP-2.71's remap cut the hard coasts' faces (bed planes and caprocks give a coast its scarp where the rock is layered). (b) Raise `hardShare` from 2 to 3 or 4: hard coasts stand taller a kilometer in (basalt's median at 1 km is already 858 m) but the first 150 m barely moves. (c) A shore profile in the kernel of its own: on hard rock, the ground within 300 m of the sea lifted to the cell's height through a cliff, not along the interpolation; a few days' work and its own package. **Recommendation.** (a) now, (c) with or after WP-2.71 if the review sheets of WP-2.71 still show low hard shores; the thirds are a target for the shore as seen, and the remap changes what is seen.

**Superseded 2026-12-10 by D-415:** generator 16's coasts by rock are withdrawn with D-409 (Niklas: tall, needle-like peaks by the water); there is no coast-specific target, so neither the thirds nor the ratio are pursued, and option (c) lapses.

### D-413 · 2026-12-09 · open · The frame time since WP-2.55: the paths, not the code

**Question.** On the G14 at 2880 × 1800 the walk's GPU time went from 15.4 to 15.7 ms (WP-2.55) to 26.0 ms, the saga's from 22.2 to 22.5 to 35.8 ms (the WP-2.70 follow-up's review). What grew? **Today** (WP-2.81, headless on lavapipe at 1280 × 704, `tools/out/wp281/`). (1) The code: the renderer has not changed since WP-2.55b (`91bafc3`) but for removals (the landform props, WP-2.81); the world's code changed (the geology, WP-2.68 to WP-2.70, the coasts, the bushes' incidence of the WP-2.79 follow-up in `groundCover.ts`). (2) The paths: WP-2.55 flew the walk and the saga laid out on generator 12 (the walk at −56.57°, 164.08°, the saga at −60.44°, −130.00°) on generator 12's world; the WP-2.70 follow-up laid them out again on generator 15, far from there (the walk from village 2424 at −52.73°, 163.78°, 675 m of open ground and then 260 m into closed conifer forest; the saga from village 564 at −50.14°, 154.10°), and WP-2.81 kept them on generator 16. The old paths do not survive on today's world: the generator-12 walk's forest by the lake is gone on generator 15, where it crosses open grassland to its end. (3) Same code, same world, the two pairs of paths (WP-2.55b's code on generator 12's world): the new walk carries 3.64 M triangles at the median against 2.40 M, and up to 20,988 mesh trees against 6,983; the new saga 2.16 M against 1.65 M and 17,291 trees against 12,285. (4) On lavapipe the GPU wait does not follow the G14: today's walk 3,239 ms at the median (p95 5,464) against the old walk's 4,502 ms on its own code and world (p95 5,213), the saga 1,875 against 2,685 ms; lavapipe shades in software, so it weighs pixels more and vertices less than the G14. (5) Today's walk by layer on lavapipe, the median GPU wait with one layer off (`OFF=`): all on 3,239 ms, trees 2,261, grass carpet 2,429, shadows 2,769, cover 2,958; in the forest (its last 40 s) all on 5,091 ms against 2,171 with the trees off. On the G14 open ground with the grass carpet has cost more than forest before (WP-2.80: the walk lost its stands to ground cover and rose from 19.1 to 30.5 ms). No plain bug or clear waste was found, and the headless runs cannot split the G14's time, so nothing is changed. **Options.** (a) Take the new paths as the series' start (walk 26.0 ms, saga 35.8 ms at 2880 × 1800) and split them on the G14 with the layers off (the block in WP-2.81's Built note); `walk-g12` and `saga-g12` fly the old poses on today's world for comparison. (b) Lay the walk out again to match the old one's mix (open ground, a forest's edge, a stand as dense as before) so the series continues. (c) Thin the forest's trunks as P-041 proposes, which also lowers the trees' count where Niklas finds the forests too dense. **Recommendation.** (a), then (c) if the G14 shows the trees as the largest share, or the grass carpet's distance in the quality governor if it shows the carpet.

### D-414 · 2026-12-09 · holds · The landform prop layer goes with the pillars

**Decision** (WP-2.81, following D-411). With the sandstone pillars gone no landform prop remains, so the layer goes with them, as D-411 foresaw ("simplify the prop layer if no kind remains"); confirmed by Niklas 2026-12-10: `src/world/props.ts`, `src/render/world/props/propLayer.ts`, the models `prop-pillar` and `prop-pillar-lod`, the class budget `prop`, the shadow casters' `props`, the benchmark's layers `props` and `propShadows` (and their `OFF=` switches), and the tuning they alone read (the rock paint's size and bedding for the props). The ground cover's boulders, stones and logs are a separate layer and stay. Landforms a height field cannot hold (sea stacks, arches, basalt columns) come back through P-039's stamps (WP-2.63, WP-2.72) or a new layer when one is planned.

**Rationale.** No dead code or tuning for a layer with nothing to place; a new prop kind is better built on the stamp framework than on the old scatter.

### D-415 · 2026-12-10 · holds · Coasts from the plates, not from coast rules

**Question.** Niklas, 2026-12-10, on generator 16: "tall unnatural peaks right by the water surrounded by lowlands. Much of the coasts look like this. I think you're putting your thumb on the scale too much for the coasts. We should not have to do this in the first place: aren't we simulating continental plates that collide and cause mountains to form?" Then: "let's not mess too much with coasts unless they turn out to be a problem. We can trust the approach." **The cause** (confirmed, `tools/coastSpires.preview.ts`, `tools/out/wp281b/`): D-409's share of the sea's depth in the valley floor on hard rock set the floor of a hard coastal cell to twice the near sea's depth, often −3 to −6 km, and the landform gain (×12 over the floor) turned that depth into height, while the soft rock and river mouths around it, on a floor at sea level, stayed low. On seed 1983, 1,306 coastal cells stand at least 500 m above generator 15 and 400 m above the land within three cells (87% basalt, 5% limestone; volcanic arcs, oceanic islands and sedimentary basins), up to 9.3 km against 1.5 km around them; the offshore renders show them as needles and walls. **Today** (generator 17, WP-2.81): the hard-rock share, the river-mouth kernels and the tile kernel's rock-gated cliffs and beaches are gone (the kernel's coast is generator 15's again); the floor on land stays no lower than sea level (`LANDFORM.floorAtSea`), which removes an artifact rather than adding a rule: the sea floor no longer counts as the coast's relief. No coastal cell of seed 1983 stands 400 m above the land within three cells; the generator-16 spires' cells stand at 0 to 834 m (median 15 m), at most 323 m above the land around them. **Do tall coasts sit where the plates converge?** Yes, as far as the coasts are tall at all. On seeds 1983, 4, 6, 9 and 14 (`tools/coastProfile.preview.ts`, `tools/out/wp281b/coast-g16-g17.md`; margin by the nearest boundary within 1.5 of its type's uplift widths): convergent margins (collision, cordillera, trench, island arc; 30% of the coastal cells) have tall ground 150 m inland on 10% of their shore (7 to 14% by seed) and low banks on 30%, divergent and transform margins 2% and 37%, passive margins 1% and 62%; by the boundary uplift of the coastal cell, 12% tall at 1,000 reference m and more against 1 to 2% below it; by province, volcanic arcs 17% tall, everything else 8% or less. Over the whole shore generator 17 is low: tall 3 to 4% by seed (generator 15: 11 to 19%; 16: 13 to 22%), low banks 29 to 70% (10 to 14%; 15 to 21%), the coastal cells' median 6 to 9 m (241 to 564 m; 39 to 146 m), the ground 2 km inland 19 to 31 m at the median. Seed 1983's land within 3 km of the sea stands at a median of 19 m (p90 126 m) where the uplift is 1,000 reference m or more and 7 m (p90 19 m) where it is negative; at 10 to 20 km, 986 m against 179 m (`rim-1983.md`). So height grows with the plates' uplift toward the interior, and the first kilometers are low everywhere, active margins included: the erosion grades the coast to sea level and the gain multiplies what little relief is left there. **The landform gain**, inspected, not changed: the physical height of land is the reliefScale (0.157) times the floor plus 12 times the relief above it, so regional height (the lowest ground within 20 km) is scaled by 0.157 and local relief by 1.9. The gain does not read the tectonics: it multiplies whatever local relief there is, from the uplift's own ridging and the detail stage's ridged noise (60 reference m on plains, 150 in the ocean, plus 0.45 per meter of uplift), the gentle noise (70), the province relief (fault blocks, plateau and old-mountain ridging) and the incision. Most of that scales with uplift, so the gain mostly amplifies the plates; the uplift-free share is a few hundred meters of hills at most. Within 20 km of the sea the floor is sea level, so there the gain counts a cell's whole height as relief, which inland it does not; today the erosion leaves coastal ground too low for this to show (no coastal rim in `rim-1983.md`), but it is the one place the gain treats the coast apart. `peakSoftLimit` and `peakCompression` only lower ground above 6.5 km (monotone). Nothing else was found that raises height locally apart from the tectonics. **Options.** (a) Leave the coasts to the plates and the erosion as generator 17 has them; look at them in review. (b) If active margins read too low at the water, the remedy belongs to the plates and the erosion (uplift that goes on during the erosion, so a rising margin keeps its steep front), not to a coast rule. (c) Tie the gain to the tectonics (for example scaled by uplift or province), so plains keep their own small relief and only belts gain kilometers. **Recommendation.** (a): no coast-specific height rules; mountains and tall coasts come from the plates. (b) or (c) only if a review shows a problem, as a package of its own.

**Decided** 2026-12-10 (Niklas: "The coasts are believable and beautiful. Confirm 415"), as recommended.

### D-416 · 2026-12-09 · holds · Footpaths and more forest join the run order

**Decision** (Niklas, 2026-12-09, after the WP-2.70 follow-up: "Wasn't there also more roads at smaller scale to be added? Footpaths and game trails and such? [...] Perhaps we should reevaluate some of the WP2 tasks that are off the build order", then "Yes, this sounds good to me" to the recommended order): after the geology core (WP-2.81, WP-2.71, WP-2.74) the run order to phase 3 is P-039's WP-2.61 to WP-2.64, then WP-2.60 more forest (P-038), then WP-2.6 footpaths and game trails (D-066), then WP-2.65 streams, then WP-2.66 interest validation, then the discussion of water. The rest of the polish block keeps its order (D-387).

**Rationale.** Footpaths and trails need ground worth walking (the micro-terrain) and give the streams their crossings (fords, stepping stones, footbridges), so they sit between the two; more forest gives the paths something to wind through and WP-2.66 something to count. Supersedes nothing: it amends the order of D-387 and D-399.

### D-417 · 2026-12-10 · holds · Layered rock: the relief reshaped by the record, lowering only

**Question.** How does the tile kernel turn the geological record's beds into landforms (WP-2.71, P-040) without a thumb on the scale (D-415) and without losing what works in the ranges? **Today** (`src/world/geology/layeredRock.ts`, `GENERATOR_VERSION` 18). The kernel lowers the ground by a function of its depth below the bed plane through its column's top, and never raises it: h' = h − k · L(P − h), with L ≥ 0 and dL/dh at most 0.95, so every column keeps the order of its heights (no new summit, no overhang, D-406). A hard unit over a softer one (by erodibility over hardness, as the erosion reads it, D-402; full from a contrast of 2.5) steepens into a riser up to six times the ground's slope for rock that holds an 85° face, lowered at most 85% of the soft unit below and 400 m; the soft unit pays with a bench at its foot and a concave footslope; a soft unit over a harder one without a cap is stripped back onto it as a bench (at most 35% and 160 m); within bedded rock, basalt and tuff on beds flatter than about 14° each bed of the record steps as a ledge. The landform follows from the dip and the relief there: mesas and buttes on flat beds, cuestas on gentle dips, hogbacks and strike ridges on steep beds and folds. Three bounds keep it to the relief that exists: the lowering is at most 60% of the ground's height over the lowest of the global grid within 3 km (plains stay plains); in mountains the contacts are 40% as strong (the kernel's uplift weight), so the ranges keep their crests and gullies; in humid climates contacts are three quarters and ledges 30% as strong. Domains blend over 1.5 km at faults. **Measured** (`tools/out/wp271/spikes.md`, 300 level-6 land tiles per seed on seeds 1983, 4, 6, 9 and 14): no tile's highest sample or 99th percentile grows; the tile's relief (max − min) grows over 10% on 4 to 8 tiles per seed (the remap digs, it does not build); the local relief (380 m windows) grows over 10% on 30 to 41 tiles per seed, the median tile unchanged and the 90th percentile 13 to 22% up (the risers); samples that stand 40 m over their 7 × 7 neighborhood grow on 21 to 51 tiles per seed, nearly all hogback and strike-ridge crests in fold belts (up to 91 on a fold's nose of seed 1983). The kernel costs about 10% more per level-6 tile on lavapipe (four interleaved runs: −3, 11, 15 and 15%). **Options.** (a) Keep it as it is. (b) Stronger: lift the floor bound (60%) or the mountains' share, for more drama on gentle ground and in ranges (D-406), at the price of strike trenches across plains and stripes over alpine relief, which the first draft showed. (c) Weaker in fold belts, if the hogback fields read as corduroy from the road. **Recommendation.** (a), judged on the station sheets (`tools/out/wp271/index.md`); (b) or (c) as tuning in review.

**Decided** 2026-12-10 (Niklas: "I am signing off on this."), as recommended.

### D-418 · 2026-12-10 · holds · Generator 17's cuestas, buttes and mesas go

**Question.** Keep any of the landforms generator 17 placed by rule? **Today.** They go: `hillCuestas` (scarplands at basin rims, 110 m steps every 5 km), the arid block's buttes and mesas from noise on dry plains and plateaus, and its 75 m strata in the ground (`LAYERED_ROCK_GENERATOR_17` keeps them for comparisons, `TILE_TUNING=generator17` in the tools). Each raised ground where a noise or a rule chose, not where the rock stands (D-415); the remap of D-417 draws cuestas, mesas and ledges from the record in their place. The river falls still step 75 m (`PROFILE_TUNING.strata`, D-419). **Options.** (a) As today. (b) Keep the noise buttes on dry plateaus as a stamp until P-039's stamps (WP-2.63, WP-2.72) can place them by rock. **Recommendation.** (a): buttes come back as the remap's outliers where the relief is there, or as stamps by rock.

**Decided** 2026-12-10 (Niklas: "I am signing off on this."), as recommended.

### D-419 · 2026-12-10 · holds · The stratigraphic coordinate: in the tile, not yet in the paint

**Question.** How does the shader get the rock's bands (WP-2.74)? **Today.** Each tile sample's fourth word carries the stratigraphic coordinate (`TileData.strata`, `decodeStrata`): the ground's height over its column's top as a half float before the remap (about 1 m at 2 km, 8 m at 10 km) and the column (none, a column, an intrusion). It stops there: the tile pages hold eight words per sample, all used, so nothing reaches the vertices or the shader yet. The shader still bands dry layered rock by height in 75 m strata (`STRATA_THICKNESS`), which no longer matches the ledges, and the river falls still step 75 m. **Options.** (a) WP-2.74 adds a ninth page word (the coordinate and the column) and a unit table for the shader, then bands by unit and bed, and the falls read the record's beds. (b) Recompute the coordinate in the vertex shader from a packed record (the kernel's code, the record bound to the render pipeline). (c) Fold the coordinate into an existing word at lower precision. **Recommendation.** (a): the simplest and exact; the page grows by an eighth.

**Decided** 2026-12-10 (Niklas: "I am signing off on this."), as recommended.

### D-420 · 2026-12-10 · holds · The summit stands above the soft limit by the kernel's alpine relief

**Question.** WP-2.81 moved the summit path to a peak of 10,872 m on level-6 tiles (−58.24°, −157.52°), although the global grid's heights are compressed above 6.5 km (`LANDFORM.peakSoftLimit`). A bug? **Found** (`tools/out/wp271/summit.md`): the global grid's highest cell there is 9,098 m, compressed as designed. The tile kernel adds relief the soft limit never sees: its alpine ridges (1,150 m in young ranges) with the summit boost (up to 1.8 times between 4.5 and 7.5 km) and its detail octaves. With the summit boost off the peak is 10,085 m, with the alpine ridges off 9,221 m, with the detail octaves off 10,817 m, with both 9,124 m. So the figure is the design, not a plain bug, and nothing is changed. **Options.** (a) Keep it: the tallest peaks stand about 1.8 km over the grid's compressed crest, spectacular (D-406). (b) Compress the kernel's alpine relief above the soft limit as the grid's heights are (the summit near 9.5 km). (c) Fade the summit boost out above 7.5 km of the grid's height. **Recommendation.** (a) unless the summits read too tall from the ground; then (c), which keeps the ridges' sharpness.

**Decided** 2026-12-10 (Niklas: "I am signing off on this."), as recommended.

### D-422 · 2026-12-10 · open · A vertex stage reads the light without the objects' shadow map

**Question** (WP-2.82, TODO _Known Gaps_: the tunnels broken since WP-2.78). What light does a material that works in a vertex stage read, when the objects' shadow map cannot be read there? **Today.** The bore's `positionNode` works out each mouth's light per vertex (`mouthLight`, `PlanetLighting.at`), and since WP-2.78 `at` multiplies in the objects' shadow map, whose depth comparison three r187 cannot emit in a vertex shader: the pipeline was invalid, drew nothing, and the portals, bores and cuttings were gone, the ground round a mouth torn (`tools/out/wp282-baseline/`). **Change** (WP-2.82): `PlanetLighting.atVertex` returns the light without the objects' shadow, and `mouthLight` takes it when its caller says `vertex`; the terrain's shadow stays, reading the depth map without a comparison; every fragment stage keeps the full light. A sweep of every `at` and `shadeDiffuse` call site found the bore the only vertex-stage reader. This restores the vertex stages' light to what it was before WP-2.78. **Recommendation.** Keep: the mouths' light is the opening's aperture, where an object's shadow matters little; a per-mouth object shadow, if ever wanted, would be baked on the CPU into the mouths' uniforms.

### D-423 · 2026-12-10 · open · The portals, bores and throats on the painted kit and the soft forms

**Question** (WP-2.82, D-384: the tunnels' repaint that waited for the fix). What treatment do the tunnels' surfaces take from WP-2.55a/b's object paint? **Today.** The bore's own rock keeps its patch scheme and its soot, drops the per-face tone with the soft forms, and reads the kit's rock layer at the fragment's place in the bore's frame (three reads on the frame's planes weighted by the face's normal), its patterns twice their size — a hewn passage in longer strokes than a boulder; lichen and moss grow only where a mouth's daylight reaches. The placed kit parts (the portal's masonry, the torches' brackets, the cutting's abutments) read the built models' material at their face's coordinates and shade round on the builder's smooth normals, as every placed model does; the bore's own rock shades round on the nominal arch's normals (D-379's curved crease). A throat reads the kit's rock layer at the fragment's place in the throat's own frame, the growth where its daylight reaches; the recess stays near black. The floors, linings and aprons keep their flat gravel, earth and setts — the kit has no layer for them. The mesh carries the payload in three attributes beside its own: the kit's face coordinates ride `sight`, the material the bore-frame normal, and the smooth normal with the flat color's per-face tone one `kit` attribute, so the bore keeps within the renderer's eight vertex buffers; the soft color is the flat one over the tone, so the flat build keeps its exact colors, and the torches' light keeps the face's own normal. In the soft build the kit parts keep their flat colors — the buffers do not hold the builder's patch colors as well; the portal's masonry reads its stone texture and shades round regardless. **Recommendation.** Keep as built; if the portal's color reads flat beside the bridges' abutments, split the placed parts into their own mesh and give them the full payload.

**Amended 2026-12-10 by D-424:** the flat build's exact colors are retired — the bore shades smooth and untoned whatever the switch — and with the tone's payload gone the placed parts carry the builder's patch colors after all, so the last two compromises above (the flat build's colors, the kit parts' flat colors) lapse; the `kit` attribute is gone with the tone.

**Amended 2026-12-10 by D-441:** the floors, linings and aprons wear the painted kit's own floor layers — gravel, earth and the setts — so the clause that kept them flat lapses (WP-2.83).

### D-424 · 2026-12-10 · holds · The bore from inside: smooth shading, and the mouth that opens

**Decision** (Niklas, 2026-12-10, on the WP-2.82 build in the browser: "we should make sure the tunnels inside are almost smooth and have normals that provide a smooth transition between facets, we are no longer doing the Lambert flat shading aesthetic"; with it, of the mouths: "z-fighting on the inside facets; the texture flickers on and off with a greenish tint" and "when you stand inside the tunnel and look out, you see that the terrain does not fit"). Two halves of how a bore reads from within (WP-2.82).

**Shading.** The bore's own rock shades smooth always, on the nominal arch's normals (D-379), and the per-face tone (D-383's shade) is gone from its colors: the torches' pools and the mouths' light shade round between facets whatever the soft-forms switch, which still gates the world outside. The mesh carries the smooth normal in both frames — the planet's for the sky and the sun, the bore's for the torches — in the same two attributes that carried the flat ones, so the bore keeps within the renderer's eight vertex buffers; the tone's payload goes, and the placed parts (the portal's masonry, the torches' brackets, the cutting's abutments) take the builder's patch colors with their occlusion, as every placed model does (`modelSurface`), so D-423's color compromise goes with it. The floors keep their own normals, which a flat part's smooth ones are.

**The mouth.** An opening into the hill opens while the camera stands in its bore, whatever the drawn ground's error (`TerrainRenderer.setInside`, set by the tunnels' layer each frame); the collar's rule (D-110) holds for looks from outside, where a coarse cut would tear. From inside the mouth is the frame of the view. The collar's verdict reads the frame's drawn tiles, which the stance changes, so along a bore it sits near its threshold: the stills at 6 m read the same with the rule and without it, at 12 and 20 m they differ in fragments — the zone where the verdict flips as the walker moves, the greenish flash on the inside facets — and where it read closed, the ground's sheet stood in the passage. Forced open, the verdict is constant while the camera is inside, the discard clears the sheet and the bore's own lining covers the boundary; a straighter bore keeps its mouth open from deeper in, where the coarse tiles would close it. The force alone was tried with the collar's natural pass disabled and opened the mouths at 6, 12 and 20 m (`tools/out/wp282-inside-noforce/`); the rule alone, the code as it was, is `tools/out/wp282-inside-before2/` against the build's `wp282-inside/`. Both mouths of the bore the camera stands in open together.

**Rationale.** The flat Lambert facets were the tunnels' own pre-WP-2.55b look, kept as a rollback; Niklas retires them for interiors. The collar's rule serves the approach from outside; from inside its coarse sheet cannot be a wall.

**Amended** 2026-12-10, after Niklas's second browser pass (the production build): "Still not smooth on the inside." The smooth normals alone could not read — inside a bore the light is the mouths' and the torches', with barely a normal response, and the rock's patch colors stepped per quad, which from inside read as the facets. The patches and their soot now read at each vertex and blend across the quads' edges (one color per shared vertex, tested in `tests/tunnels.test.ts`), and the bore reads smooth. The "z-fighting... throughout the whole tunnel" of the same pass is not geometry — no two coplanar surfaces share a bore (the chunks meet on rings built identically; only the linings' half-meter fades overlap, same color and material), and the probe of D-290's execution measured none — it is the final pass's film grain, decided out by D-290 on 2026-12-05 and executed with this package. The greenish tint near the entrances is the growth layer (lichen and moss within about a meter and a half of each face, WP-2.54b), which stays by design. The torches' designed flicker (±13%, out of phase along the run) stays: the probe found it in a few hundred pixels, the life of the light.

**Amended** 2026-12-10 by D-440 (WP-2.83's first item): the force reaches one shelter band past each face and outlasts the camera's profile test by 30 updates, so a walker crossing a mouth or rounding a bend does not toggle the plug against the light; and the collar's rule gains its own hold, so its verdict no longer flickers on the threshold under a moving camera.

## Decisions on WP-2.85, the places list's summit and landforms

### D-425 · 2026-12-10 · holds · Where the landform finder runs, and the check on the tiles

**Question.** Where do the places list's landforms and highest summit get found (WP-2.85), and may their viewpoints read tiles? **Today** (`src/world/geology/landformSites.ts`). The app finds them at start on the main thread from the geology record, the eroded global grid and the graph's roads (`findLandformSites`, `highestSummit`): 167 to 194 ms in Node on seeds 1983, 4 and 9 (`tools/out/wp285/places.md`), most of it the scan of the cells within reach of a road and the rock function's setup; nothing is stored, so `GENERATOR_VERSION` stays 18. The global grid (1.5 km) misses what hides a landform from a road at 2 m: the road's own sidehill, the kernel's ridges, the forest. So once the world is shown the app reads a few tiles in the background (`summitOnTiles`, `landformsOnTiles`; level 6 round each site and its eyes, level 5 round the summit out to 36 km): per site the eye whose line to the face clears the tiles' ground and forest and over whose foreground the top rises most (at least 1.5°); a site no eye sees is left out (12 of 24, 10 of 20 and 12 of 23 kept on seeds 1983, 4 and 9). On lavapipe that takes 7 to 8 s; on a GPU about 70 tiles' synthesis, untimed. The list is filled in again when it is done, and a `?goto=` of those kinds waits for it. **Options.** (a) As built. (b) The finder in the world build's finish stage, stored with the world (a generator bump, no main-thread time). (c) No tiles: the global grid's viewpoints only, many of them blocked. **Recommendation.** (a); (b) if the finder grows or the G14's start shows it.

**Decided** 2026-12-10 (Niklas: "Sign off on 425. 426. 427. 428."), as recommended.

### D-426 · 2026-12-10 · holds · The highest summit framed from a griffin's height

**Question.** How is the world's highest summit framed so it reads as the tallest mountain? **Today.** From 12 to 30 km out on 16 bearings, 1 to 3 km under the top (at least 150 m over the ground), where the line of sight clears the level-5 tiles and the top stands highest over the skyline round it, out to 40° either side (`SUMMIT_TILES`): on seed 1983 from 12 km, 1,356 m over the ground and 2 km under the top. Views from the ground 8 to 18 km out, chosen on the global grid or on the tiles, showed nearer ridges of the same massif taller than the summit (`tools/out/wp285/`, the first renders). A walk from the place starts 500 m from the top on its gentlest side. **Options.** (a) As built. (b) A view from a valley at walking height, the summit's flank filling the frame. (c) Both, as two places. **Recommendation.** (a): at its own level every other mountain falls below it.

**Decided** 2026-12-10 (Niklas: "Sign off on 425. 426. 427. 428."), as recommended.

### D-427 · 2026-12-10 · holds · Named peaks from the coarse pass do not match the summits the tiles draw

**Question.** Why was seed 1983's 10.9 km mountain not in the list, and what should name it? **Found** (`tools/out/wp285/places.md`). Named peaks (`extractRelief`) are found on the coarse pass's grid (128 a face, about 6 km), from its heights before the global grid's erosion and landform gain: on seed 1983 the coarse world stands at most 1,250 m, so its 43 named peaks are listed at 292 to 1,250 m. The summit the tiles draw (10,872 m at −58.24°, −157.52°) stands over the global grid's highest cell (9,098 m); the nearest named peak, Mount Veironnak, is 15.9 km off and listed at 1,137 m, and the coarse world's highest, Mount Draur (1,250 m), 24.9 km off. So the summit was in the list only as a nearby peak under another name, framed from its coarse anchor and described with the coarse height. Seeds 4 and 9 alike (nearest 4.4 and 34.5 km). WP-2.85 adds the summit as its own unnamed place. **Options.** (a) Keep the named peaks as they are. (b) Re-anchor each named peak on the global grid's highest cell within its coarse cell and its neighbors after the global pass, its height from the global grid (or the tiles'), and name the highest summit from them (a generator bump). (c) Name the summit place after the nearest named peak within some kilometers. **Recommendation.** (b) as a later package; until then the summit place is "the highest summit" and the peaks' descriptions keep the coarse heights.

**Decided** 2026-12-10 (Niklas: "Sign off on 425. 426. 427. 428."), as recommended. Niklas: "We should be naming things in the final world." Built as WP-2.87, after WP-2.74.

### D-428 · 2026-12-10 · holds · Buttes are few and low on the tiles

**Question.** Should buttes stay a kind of their own in the places list? **Today.** A butte is a global cell on flat beds that stands 60 m over all eight neighbors with a cap's foot in its relief. The global grid finds 2 to 6 per seed near roads, and the tiles keep one each on seeds 1983, 4 and 9, rising 2.3 to 5.4° over its foreground: the kernel's lowering makes them low rounded hills more than capped towers (WP-2.71's mesas read as scarps at a hill's end, not flat tops). **Options.** (a) Keep the kind; it fills as WP-2.72's stamps place buttes by rock. (b) Fold buttes into mesa edges. **Recommendation.** (a).

**Decided** 2026-12-10 (Niklas: "Sign off on 425. 426. 427. 428."), as recommended.

### D-431 · 2026-12-10 · holds · The density byte decodes by one multiply by the reciprocal

**Decision** (WP-2.86). Every GPU reader of a sample's forest-density byte decodes it as one multiply by `INV_255` — the float32 of 1/255, rounded once — as the CPU twin (`tileMesh.ts`, `densityByte`) does: the page kernel with its summary (`tilePages.ts`), the mesh kernel's forest (`meshKernel.ts`) and the detail kernel's `densityOf`. **Why.** Both of this machine's adapters compile `x / 255.0` into a multiply by the float32-rounded reciprocal (a standard strength reduction of the shader frontends), which differs from the CPU's true divide by an ULP on 110 of the 256 byte values (at byte 28: `0x3de0e0e2` against `0x3de0e0e1`), and the page test re-encodes the byte and compares it exactly (`forestInner`), so `tests/gpu/tilePages.test.ts` failed on both adapters — the one of the six red tests D-432 does not explain. One multiply on both sides and the CPU defines the value, the GPU takes it to the bit on every backend. No `GENERATOR_VERSION` bump: pages, cuts and slots are synthesized per session, and nothing stored in a world changes.

### D-432 · 2026-12-10 · holds · The anchor offset by the tangent addition, not the small-angle sine

**Decision** (WP-2.86). The detail kernel's offset of a vertex from its anchor — `cutLocalNear` (`cutGrid.ts`, with its CPU twin and a test against the exact direction), which `detailKernel.ts` now calls at every site — takes the two tangent differences by the addition formula tan(a + d) − tan(a) = tan d · (1 + tan²a) / (1 − tan a · tan d), with tan d to two terms, d·(1 + d²/3), exact to 2e-11 of itself over the kernel's lattice (a cell of about 3 km and a stencil step; d at most about 0.03 rad); the anchor's two tangents are packed in its job record as the float32 of the float64 value (`detailJob`), beside the octave bases and the edit lists the CPU already computes for it, and the record grows from 24 to 26 words. The vertex shader keeps the sine (`cutLocalWgsl`): its anchor is a face's, the angle difference runs to π/4, where the polynomial does not hold and the builtins' absolute error is centimeters of position at the 500 km scale, below the visible. **Why.** The WGSL spec promises sine and cosine an absolute error only (2⁻¹¹ at the widest), so their relative accuracy at small arguments is not promised at all; this machine's discrete adapter (the RTX 5070 Ti Laptop) gives about 1.5e-7 there, which over the kernel's small differences is a relative error of 1.4e-4 — 8.4 cm of offset at the failing vertex, where the formula's own float32 rounding is 0.05 mm — and the bank of a cutting turned it into 11.2 cm of height, the noise octaves, whose arguments the same offset feeds, into centimeters of drift, and a corridor boundary's membership into the feet test's 4.5 m flip: five of the six red tests on `main`, one builtin. After: the GPU holds the failing offset to 0.02 mm, and the worst bound is 1.12 mm (the feet, on the integrated adapter) against D-079's centimeter, on both of the machine's adapters (`tests/gpu/detailKernel.test.ts`, `tests/gpu/tilePages.test.ts` green; the pads' blend weights differ by 1e-7, float32 rounding).

## Decisions on WP-2.74, rock in the paint

### D-429 · 2026-12-10 · holds · The strata word: s at 1/32 m and the domain, in a plane of its own

**Question.** In what form does the stratigraphic coordinate reach the pages, the slots and the shader (D-419's option (a))? **Today** (WP-2.74). The tile kernel's fourth word per sample is the strata word (`encodeStrata`, `decodeStrata`): s, the ground's height over the bed plane through its column's top before the remap, as a signed fixed point of 1/32 m in 21 bits (±32 km), and an 11-bit rock code: 0 none (the sea and its floor), the domain + 1, or `STRATA_INTRUSION` (2016) plus an intrusion's rock. D-419's half float (1 m at 2 km, 8 m at 10 km) could not draw beds of half a meter, and the code names the domain rather than the column because the vertices need the domain's dip and folds (D-436); the shader's table maps a domain to its column. The pages carry it as a ninth word in a plane of its own (`TilePagePool.strata`), since the pages are bound as `vec4u` and a ninth component in place would make the page kernel's writes race; a cut slot's vertex grows from 11 to 12 words (`CUT_STRATA`), 203 KB a slot, 151 MB for the 744 slots (13 MB more), and under a 128 MiB binding limit the pool holds 661 slots instead of 721. A world with 2,015 domains or more draws the rest plain (seeds 1983, 4 and 9 have 852 to 1,031). **Options.** (a) As built. (b) A second strata word (s and the height over the bed plane, each 16 bits), which would spare the vertices the domain's slope but costs another word per sample through the tile kernel, the sample pool and the pages. **Recommendation.** (a).

**Decided** 2026-12-11 (Niklas: "Much better. [...] The muted colors really work for me. [...] Signing off on all this."), as recommended.

### D-435 · 2026-12-10 · holds · Rock colors bolder than P-040's table

**Question.** How strong are the ranges' colors (D-406, "mountains in a diverging color scale")? **Today** (`ROCK_PAINT` in `src/render/world/terrain/rockPaint.ts`). P-040's three shades and accent per rock, the red sandstone and conglomerate rows for tints 1 and 3, each shade's saturation × 1.5 + 0.06 and lightness × 0.84 (HSL), and the three shades spread 1.8 times as far round their mean; quartzite cooler (blue-gray white) and evaporite pinker than the table, since the pale rocks of the table (limestone, dolomite, quartzite, evaporite, buff sandstone) share hues of 27 to 44° and read alike from afar; packages of beds 12 to 45 m thick take one of the three shades by hash, each bed ±9% in value with a darker foot. The P-040 shades as given read washed out at noon (limestone and quartzite near white, granite and gneiss alike); the boost keeps each rock's hue and makes the bands read from kilometers off. **Options.** (a) As built. (b) P-040's table unchanged. (c) Bolder still, a hue of its own per family (a diverging scale over the rocks), toward D-406's colored mountains. **Recommendation.** (a), with Niklas's eye on the sheets for (c).

**Amended 2026-12-10 by D-445** (the WP-2.74 follow-up, after Niklas's review: "it looks spectacular, but it is hardly realistic... The colors are not subtle"): the boost is withdrawn. The shades keep P-040's saturation (× 1, nothing added) at lightness × 0.8, spread 1.2 times round their mean, and a column's units are pulled toward the column's mean; (c) is not taken.

**Decided** 2026-12-11 (Niklas: "Much better. [...] The muted colors really work for me. [...] Signing off on all this."), as recommended.

### D-436 · 2026-12-10 · holds · Between samples a vertex reads s by its height over the beds

**Question.** How does a vertex between the 48 m samples get its s, so the bands follow the dip (P-040's dip check)? **Found.** Interpolating s − h by place (bilinear) puts the bands where the remap's lowering is interpolated, not where the beds lie: where a riser steepens between samples the lowering changes by hundreds of meters across a square, and on the three layered stations of WP-2.71 the bands stood 9 to 14° off the bed planes' trace (median; p90 24 to 35°), worse than level bands. **Today** (`strataAt` in `tileMesh.ts`, its WGSL twin in `detailKernel.ts`). Each sample of the 4 × 4 round the vertex stands τ over the bed plane through the vertex's ground (its height over the vertex's less the bed plane's rise to it, from the domain's dip and folds, `bedSlopeAt`; the coarse structure left out); each of the four samples round the vertex interpolates s at τ = 0 between the samples of its 3 × 3 that bracket it (from the nearest at a slope of one where none does), and the four blend bilinearly, so s is continuous. Medians 0.9 to 1.5°, 71 to 92% of steep faces within 5° (`tools/out/wp274/checks.md`). The pages' own vertices (levels up to 6) are the samples and need none of it. **Options.** (a) As built. (b) The bracket over the whole 4 × 4 (nearer brackets, but s jumps at the samples' squares). (c) Carry the height over the bed plane as a second word (D-429 (b)). **Recommendation.** (a).

**Decided** 2026-12-11 (Niklas: "Much better. [...] The muted colors really work for me. [...] Signing off on all this."), as recommended.

### D-437 · 2026-12-10 · holds · Where the rock paint reaches: bare rock, talus and dry ground

**Question.** Which ground takes the rock's colors? **Today** (`ROCK_TALUS` in `landShading.ts`). Bare rock (the slope and altitude rule of before, unchanged) takes the rock paint wherever the strata word names a domain or an intrusion, in every climate: the aridity banding of before (75 m strata on dry layered rock only) is retired, and humid climates dull, darken and tint the rock with lichen (P-040's weathered tint) rather than lose the bands. Open ground on slopes steeper than about 29° (rising to 45°) takes the rock's hue at its own value, up to half (40% of that in a vegetated climate), and dry ground (aridity over 0.35) on slopes over 17° up to a further 0.35, none on covers or fields (on a grassy hillside of the semi-arid places the first cut grayed the grass; the slopes were raised from 17 to 31°), so a red sandstone cliff stands over red scree and the dry ground below it. The sea floor's domains and worlds without a record keep the old gray. Covers, forest, snow and towns are unchanged. **Options.** (a) As built. (b) Bands only in dry climates, as before. (c) The rock's hue on all open ground over shallow cover. **Recommendation.** (a); (c) belongs to WP-2.75 (soils from rock).

**Amended 2026-12-10 by D-447** (the WP-2.74 follow-up): the paint still reaches all bare rock in every climate, but the bands show only on faces; the rest of the bare rock reads as regolith and scree without bands, soil holds a little steeper where plants can grow and patches of the ground's cover break the moderate rock; the talus rule is unchanged.

**Decided** 2026-12-11 (Niklas: "Much better. [...] The muted colors really work for me. [...] Signing off on all this."), as recommended.

### D-438 · 2026-12-10 · holds · Left for later: the zone's rock palette in the color script, the falls' steps

**Question.** WP-2.74's scope names the zone's rock palette in the color script, and D-419 the river falls reading the record's beds. **Today.** Neither is built. The color script is WP-2.57, in the later polish block (D-387), and the zones' signature palettes come with WP-2.77; the rock paint takes its colors from the record per pixel, which the zones' palette shift (D-132) leaves as it is. The falls still step every 75 m (`PROFILE_TUNING.strata`), a stage of the river profile, which would change stored worlds (`GENERATOR_VERSION`). **Options.** (a) The zone's rock palette with WP-2.57 and WP-2.77; the falls with WP-2.65 (streams). (b) A per-zone shift of the rock palette now. **Recommendation.** (a).

**Decided** 2026-12-11 (Niklas: "Much better. [...] The muted colors really work for me. [...] Signing off on all this."), as recommended.

## Decisions on the WP-2.74 follow-up, rock subtle and natural

Niklas's review of WP-2.74 in the browser (2026-12-10; seed 1983, a range by the Grarn Glacier, the screenshot a whole range in bold, regular cream, brown and gray stripes following the folds): "it looks spectacular, but it is hardly realistic. I think the striping is just too much. The colors are not subtle. The effects are too massive in scale; this mountain range is just filling the world. Maybe it is just too common? Is it because the stripes are so regular and sharply delineated? I think the shapes are good (although the stripes are distracting). Maybe the grass/soil coverage is just insufficient... And when it happens, it also looks weird, like plastered incorrectly over the stripes. Could there be more blending?" And a straight vertical color edge where two geological domains meet. The shapes and the folds stay; the paint changes (`src/render/world/terrain/rockPaint.ts`, `ROCK_FACE` in `landShading.ts`). Measures and sheets in `tools/out/wp274b/`.

### D-445 · 2026-12-10 · holds · Muted rock: P-040's saturation, units pulled toward their column's mean

**Question.** How strong are the rock's colors, after D-435's boost read as unnatural? **Today** (`ROCK_PAINT`). P-040's shades at their own saturation (× 1, nothing added), lightness × 0.8, the three shades spread 1.2 times round their mean (D-435: × 1.5 + 0.06, 0.84, 1.8). Each column's mean color is its units' means weighted by how much of each lies in the column's upper 1.5 km (what a range lays bare); a unit's color is that mean plus 55% of its own rock's difference from it (`unitKeep`), 90% for striking units; on dry land (aridity 0.35 to 0.8) up to 60% of the remaining pull is undone, since its strata stand plain to see (a plain unit keeps up to 82%): red beds (sandstone and conglomerate in their red tints), evaporite and basalt flows. So a range reads as its family's color at range scale (the columns differ by their rocks), its units by a few percent, and only the striking units, which are rare, stand out. **Options.** (a) As built. (b) Units at their own colors, muted (no pull): a limestone over shale still parts cream from dark brown. (c) P-040's table as given with the old contrast (D-435 (b)). **Recommendation.** (a).

**Decided** 2026-12-11 (Niklas: "Much better. [...] The muted colors really work for me. [...] Signing off on all this."), as recommended.

### D-446 · 2026-12-10 · holds · Bands irregular, soft and occasional

**Question.** How do the bands read as natural strata rather than regular stripes? **Today** (`ROCK_PAINT`, `bandFactorCpu`, its shader). Packages of beds (5 beds, 12 to 45 m) take their place along s through a warp of a noise along s (± 0.6 of a package, its cell two packages), so their thickness varies from a thin bed to about twice the package; a package leans 40% of the way toward one of its rock's three shades by hash (a few percent in value, the shades' own hue), one in twelve (prominent) the whole way, a striking unit's 65%; the package edges are softened over 2.5 m (or a pixel and a half), and s is moved along strike by the detail noise × 3 m, so an edge wanders; beds ± 2.5% with a foot 6% darker (± 9% and 20% before); contacts between units blend over 2.5 m. The bands fade in and out along strike: their strength follows a noise of 2 km cells (with the detail noise), from a fifth to whole (on dry land at least 0.8 × its dryness), and in humid climates is 60%. A share of 35% of packages take the shade of the one above, so thin packages merge into thicker ones. **Options.** (a) As built. (b) Stronger packages (the shade's whole way, as WP-2.74), irregular and faded alike. (c) No packages, contacts only. **Recommendation.** (a).

**Decided** 2026-12-11 (Niklas: "Much better. [...] The muted colors really work for me. [...] Signing off on all this."), as recommended.

### D-447 · 2026-12-10 · holds · Bands on faces; regolith, soil and patches elsewhere

**Question.** Where does bare rock show its bands, and what covers the rest of the steep ground? **Today** (`ROCK_FACE` in `landShading.ts`). Bare rock is where it was (the slope rule of before, from about 27°, 44° where warm and wet), but the bands show only on faces: from a slope of 0.6 (31°) to 1.2 (50°), the edge moved by the detail noise × 0.25 and on dry land (aridity over 0.3 to 0.8) up to 0.5 gentler, since its regolith is thin (a desert scarp shows its beds from about 6° to 35° of slope); off the faces the rock is regolith and scree, its unit's color 35% of the way to the column's mean, without bands. Where plants can grow (moisture 0.12 to 0.4, the annual mean −4 to 4 °C), the rock's threshold rises by up to 0.12 of tan (soil holds steeper) and patches of the ground's own cover take up to 60% of the moderate rock by the detail noise, so a grassy mountainside meets the rock in a ragged blend; the bands fade where the snow's decision passes 0.3 to 0.5. Measured (`tools/rockBanding.preview.ts`, `banding.md`; 16 mountain spots per seed, level-10 meshes): strong banding (a value contrast of 12% or more along s within ±15 m) on 9%, 12% and 3% of mountain land of seeds 1983, 4 and 9 before (every bare rock but seed 9's thick units), 1%, 0% and 0% after; visible banding (6%) on 1%, 2% and 0% after. Bare rock covers 9%, 17% and 9% of those spots on both sides (rounded): most mountain spots are too cold or dry for the soil's lift and the patches to act; they show on the moister ranges' lower slopes. **Options.** (a) As built. (b) Faces from 40° (fewer bands still). (c) Bands on all bare rock at the new strength. **Recommendation.** (a).

**Decided** 2026-12-11 (Niklas: "Much better. [...] The muted colors really work for me. [...] Signing off on all this."), as recommended.

### D-448 · 2026-12-10 · holds · Domain edges blended in the paint through a map of the domains' colors

**Question.** The rock code names one domain per triangle, so where two domains meet the colors part along the triangles' edges, a straight line of the coarse grid seen as a vertical edge across a range; how does the paint soften it without changing the rock function or the ground? **Today** (`regionTexels`, `RockPaint`). At a record's load the CPU bakes, per texel of a 256 × 256 grid per cube face (about 3 km), the mean color of the column of the rock function's warped domain at its center (about 0.3 s for 393,216 texels); the texels follow the table in its float texture (the ground's fragment stage has its sixteen sampled textures in use, 6.4 MB in all). A pixel reads that map bilinearly through a lookup moved by two noises of 1.5 km cells by up to 800 m, and scales its color by 70% of the way to the map's mean over its own column's mean (clamped to 0.4 to 2.5), so a domain near an edge keeps some of its own color: within a few kilometers of an edge both sides take on each other's color along a ragged line, and only the units' own small differences part at the triangles. **Options.** (a) As built. (b) A second rock code per vertex (the neighbor domain and a blend weight) through the kernel, the pages and the slots (a word per sample). (c) The domain looked up per pixel (the warp's noise in the shader). **Recommendation.** (a).

**Decided** 2026-12-11 (Niklas: "Much better. [...] The muted colors really work for me. [...] Signing off on all this."), as recommended.

### D-450 · 2026-12-11 · holds · Rock codes meet through the triangles, blended to the two columns' mean

**Question.** On cuesta 2 of seed 1983 the tan regolith of the cuesta's limestone met the banded gray shale of the next domain along a sharp line in straight steps (Niklas, 2026-12-11, the WP-2.74 review). The cause is not the faces-only rule (D-447; its slope is smooth there) but the rock code: a vertex finer than the baked tiles took the code of the nearest data sample (the detail kernel's `strataNear`, the CPU twin's `strataAt`), so a domain's edge was drawn as steps of the samples' squares, some 40 m at level 9's data, the same at every finer level; and the code is flat per triangle, so even at the baked levels the edge ran along the triangles' edges with no blend. D-448's map blends the domains' mean colors over kilometers, but two columns whose units at the same height differ (a limestone cap against shale) still parted sharply. **Today** (WP-2.88). (1) A vertex below the finest bake takes the code with the larger bilinear share of the four samples round it (merged by code, the first on a tie; `strataCodeAt` and its twin), so the edge runs through the squares as a smooth curve; s is read over that code's samples as before. (2) The cut's vertex finds the other code among its eight grid neighbors (the highest that differs, else the lowest) and passes it flat with its own, and its code as a number interpolated over the triangle (in the color's varying, no new location); a pixel in a triangle of two codes takes the higher code where its share passes 0.5 moved by the detail noise × 0.4 (kept 0.1 from the triangle's edges), and both sides blend to the mean of the two columns' mean colors over 12 m, at least 1.5 px, within the triangles that hold both codes (`ROCK_CONTACT`, `rockContact` in `landShading.ts`; the paint's `contact`). No change to stored worlds. The meshes' path (CPU meshes, `CDLOD=0`) and the cover's roots keep the triangle's own code. The domain's edge itself still follows the record's coarse cells, warped, so it can run nearly straight over a few hundred meters. **Options.** (a) As built. (b) The domain looked up per pixel: the warp's noise and the cells' domains in the paint's table, with s per domain from its bed plane (D-448 (c)): the true edge at any scale, at the cost of six noise lookups and the plane per rock pixel near an edge. (c) A second code and a blend weight per sample through the kernel, the pages and the slots (D-448 (b)): a word per sample. **Recommendation.** (a).

**Decided** 2026-12-11 (Niklas: "Sign off on 450 and 451"), as recommended.

### D-451 · 2026-12-11 · holds · The view's mark on the globe map

**Question.** What does the map show of where the view is when it opens from the world view (Niklas, 2026-12-11)? **Today** (WP-2.88, `hereMark` in `mapOverlayModel.ts`, `WorldMapScene.setHere`). The map opens centered on the view's place (before, on the camera's own latitude and longitude: the chase camera stands some meters off the walker) and marks it: the ground under the free camera with its heading, or the walker's place with its facing (not the chase camera's look) after a walk or the chase camera; a pointer flat on the map, a 22 px arrow with a notched back in the figure mark's `#FFB347` with a 1.6 px dark casing, in every band, over the roads, glyphs and symbols and under the names; it follows the view each frame while the map is open (redrawn when it moves) and is not drawn before a walk. The app passes the place in; the map knows nothing of the app (Rule 6). **Options.** (a) As built. (b) The chase camera's heading in walk mode, so the arrow shows where the view looks rather than where the walker faces. (c) A badge (a pale disc with a rim, the Part II badge style) with the pointer inside, so it reads like the map's other symbols. (d) Also a cone of the field of view. **Recommendation.** (a); (d) once the map serves travel.

## Decisions on WP-2.87, named features on the final world

### D-458 · 2026-12-11 · holds · Where the named relief is found: the final grid summarized on the coarse grid, after the global pass

**Question.** How are the ranges, peaks, hills, plains and plateaus found on the final world (D-427, WP-2.87), and where does that run? **Today** (`src/world/geography/finalRelief.ts`). After the global pass the global grid (eroded, with the landform gain) is summarized on the coarse grid the feature layers live on (128 a face, about 6 km): per coarse cell its highest global cell (summits, ranges' highest points and ridge lines), its mean height and mean uplift; the classes read the mean's Earth-like elevation over the valley floor (`earthElevation`, as the biomes) and its reference slope, with the coarse pass's thresholds unchanged (`reliefClassesOf`). Peaks are found by prominence over the cells' highest heights, at least 500 physical m of prominence (`FINAL_PEAKS`; above the valley floor the gain's relief is Earth-like) and an Earth-like elevation of 1,000 m. The coarse pass still finds its own relief (the pass roads read its ranges, and its names keep the features' stream as it was); the new stage swaps its features for the final ones, which follow every other feature in the list (`replaceRelief`), so the stored graph changes (`GENERATOR_VERSION` 19). It runs on the main thread between the global pass and the tile synthesizer (137 to 209 ms in Node on seeds 1983, 4 and 9), then each peak's top is read from the level-6 tiles (D-462) before the roads are aligned: 9.7 to 15.2 s for 77 to 95 peaks on lavapipe, on a GPU untimed (one to four tiles a peak). A stored world carries the result. **Options.** (a) As built. (b) The full global grid (1.5 km cells) for the peaks: closer summits named apart, 4 to 16 times the cells and a layer finer than the other features'. (c) The CPU part in the worker's finish stage (it would need the coarse graph's land layer and regions). **Recommendation.** (a); (c) if the main thread's 0.2 s shows on the G14.

**Decided** 2026-12-11 (Niklas: "Sign off on your decisions."). Holds.

### D-459 · 2026-12-11 · holds · The relief's names are new, from their own stream

**Question.** What do the final relief features take for names? **Today.** New names from `rng(seed, "names").fork("relief")` in id order, in the flavor of the feature's region, never a name the graph already holds (features, settlements, roads, bridges); the coarse relief's names were drawn first from the features' stream as before, so no other feature, settlement or road changes its name. So seed 1983's tallest mountain is Mount Nun in the Waward Mountains, where the coarse pass had Mount Draur (1,250 m) in the Grebrurd Range. **Options.** (a) As built. (b) A final feature takes the name of the coarse feature of its kind it overlaps most (a range its coarse range's, a peak the nearest coarse peak's within some kilometers), new names only for the rest: names a player may have seen before WP-2.87 survive, at the cost of names chosen for features that were not these. **Recommendation.** (a): nothing stores a name, and the coarse features were the wrong mountains.

**Decided** 2026-12-11 (Niklas: "Sign off on your decisions."). Holds.

### D-460 · 2026-12-11 · holds · The relief classes on the final grid: more hills, fewer and smaller plains

**Question.** Should the classes' thresholds (tuned on the coarse heights) be calibrated again for the final grid? **Found** (`tools/out/wp287/relief.md`). With the same thresholds in reference meters the mountains keep their share of the land (21 → 20 %, 26 → 25 %, 21 → 23 % on seeds 1983, 4 and 9) and the ranges their sizes (the largest 69 → 68k km², 109 → 107k, 122 → 135k), but the final ground's Earth-like relief turns plain into hills: plains 52 → 35 %, 48 → 37 %, 40 → 25 % of the land, hills 15 → 25 %, 14 → 22 %, 10 → 24 %. Seed 1983's Brend Plain (395k km²) becomes two plains of 59 and 53k km²; seed 9 has no plain left and one hill country of 211k km² (the Dogrist Hills) with one other. Plateaus stay too small to name on all three, as before. On the map the plains' names give way to the zones' anyway (`ZONE_REPLACES`); the hills' do not. **Options.** (a) Keep the thresholds: the final ground is what the player walks. (b) Raise the hills' and plains' slope bounds for the final grid until the shares match the coarse pass's. (c) Split hill countries larger than some area along rivers and ridges. **Recommendation.** (a) now; (c) with the zones' next pass.

**Decided** 2026-12-11 (Niklas: "Sign off on your decisions."). Holds. Niklas: "The loss of massive plains is not a loss; there is more visual interest. I see enough flattish terrain for now."

### D-461 · 2026-12-11 · holds · The other named features stay on the coarse pass

**Question.** Which other named features should move to the final world? **Today.** None of the others ran on the final grid before WP-2.87, and none moves: continents, islands, archipelagos, oceans, seas, bays and straits (the coastline, nearly the same on both grids), deserts, forests and wetlands (the coarse biomes), salt flats and wonder candidates (the coarse drainage and rock; the chosen wonders are sited on the eroded ground when the tiles are set up), lakes and river main stems (the coarse drainage). Their names, kinds and anchors are unchanged (checked on seeds 1983, 4 and 9). The rivers and lakes are where the two worlds part most: a named river is the coarse drainage's main stem, not the global pass's river the map and the tiles draw, and a lake's surface height is the coarse one. **Options.** (a) Leave them. (b) A package for the rivers and lakes on the final drainage (names from the final rivers' main stems and lakes, heights from the global grid). **Recommendation.** (b) as a later package; the cover features with the zones.

**Decided** 2026-12-11 (Niklas: "Sign off on your decisions."). Holds.

### D-462 · 2026-12-11 · holds · The highest summit is the highest named peak as the tiles draw it

**Question.** Which summit is the world's highest, now that every named peak has its tiles' height? **Today.** Each peak's top is the highest sample of the level-6 tiles within 2 km of its highest global cell (`topOnTiles`: a 50 m scan refined to 10 m round the best, WP-2.85's search), and the places list's summit is the highest named peak (`namedSummit`), under its name. On seeds 1983 and 4 that is the global grid's highest cell's peak (Mount Nun 10,874 m; Mount Tore 10,042 m); on seed 9 the tiles lift a peak 78 km away (Mount Tel, its cell 6,973 m) to 8,585 m, 11 m over the highest cell's peak (Mount Gird, 7,020 m on the grid, 8,574 m on the tiles), so Mount Tel is the summit. A peak's prominence stays the grid's (its col is not read from the tiles), and the tiles' finer levels (detail down to 6 m) may add some meters to a top. **Options.** (a) As built. (b) The highest global cell's peak, as WP-2.85 had it. **Recommendation.** (a): the summit the player can stand on.

## Decisions on WP-2.83, the tunnels' interiors

**Decided** 2026-12-11 (Niklas: "Sign off on 450 and 451"), as recommended.

**Decided** 2026-12-11 (Niklas: "Sign off on your decisions."). Holds.

### D-440 · 2026-12-10 · holds · The mouths' hold: a mouth's state moves in steps, not flickers

**Decision** (WP-2.83's first item, from Niklas's report on the WP-2.82 deploy: "there is a green z-fighting triangles that flickers still", along the bore itself). Two rules decided a mouth's state every frame, and a walker crossed both thresholds. The collar's rule (D-110) closes a mouth when the drawn surface at its samples stands beyond `OPENING.collar` (1.5 m) of the true one; while the camera moves, the tiles under the samples churn and morph, and the verdict crossed the threshold back and forth — the probe read the mouths closed through a creep and open at rest, flipping between samples a second apart (`tools/out/flicker2.mjs` under the free camera; the walked probe against the unfixed build kept its counters in `tools/out/wp283d-post.log`: the mouths open at walks 2 and 3, the collar's closed again at 4 to 7, open from 8). And D-424's force — the mouths open while the camera stands in the bore — turned on the face's plane alone (`insideBore` reads strictly between the portals), so the chase camera straddling a mouth or cutting a bend dropped the force for a frame at a time and handed the mouths back to the collar. The plug traded against the mouth's light and its recess as the state flipped, read at the rim as fighting green triangles: the flicker.

The fix is two hystereses, and neither opens what the rules kept closed. **The collar holds** (`OPENING.collarStay`, `OPENING.collarFrames`; `TerrainRenderer.updateOpenings`): an opening that was open stays open while the drawn ground stays within twice the collar of the true one, and only a ground coarser than that for ten consecutive updates closes it; the collar alone still opens a closed one, so a refined mouth opens at once and the guard against torn holes at coarse distance stands. **The force gains a band and a grace** (`tunnelLayer.update`): a bore whose mouth the camera stands at — within the bore's profile and `INDOOR.shelter` (1.5 m) of a face — opens its mouths as D-424 already did from inside, for there the drawn ground is at its finest and the plane alone decided before; and once a bore's mouths were forced, they stay forced for `INSIDE_GRACE` (30 updates) after the camera's profile test drops, so a bend or a mouth's plane does not hand them back to the collar mid-stride. Both streaks reset when the world changes.

**Why.** The same walked probe on the fix (daylight; the walker brought to the bore by the page's own `enterWalk`, W held through the approach, the bore and out the far mouth) moves the mouths in single slow steps: one opening at the portal, and where the chase camera trailed outside the profile for a few seconds one closing and one reopening; nothing moved between frames — a per-frame series (`requestAnimationFrame`, 160 frames, four times along the walk) reads zero flips of the openings' state (`tools/out/wp283d-walk.log`, the frames of `wp283e/`, `wp283f/`, `wp283g/`; the probe scripts are scratch in `tools/out/`). The headless stills at rest keep the base's picture, view for view (`tools/out/wp283-fixed/` against `wp283-probe/base/`; the files' bytes differ — this machine's GPU is not bit-stable between runs — their pictures do not) — the hold acts only while the ground churns. **Remaining, by the older decisions:** while the chase camera trails the walker outside the profile — a few seconds at each mouth — the collar's verdict governs and may hold the mouths closed; the walker then sees the plug steadily, the green and yellow at the mouth Niklas pointed at, whose growth fields are by design (D-424's amendment). Whether the character rather than the camera should hold the mouths open, and the ground under a closed mouth, belong to this package's interiors proper.

**Amended** 2026-12-10 (Niklas, in the `wanderglobe-tunnels` checkout after this fix): "I still see the green/yellow flicker inside the tunnel." The mouths' state is steady — the evidence above — so what he sees is something the openings' counters do not read; the candidates are the terrain sheet's cut against the lining at a mouth's rim, and the growth or patch colors under the churn of a moving camera. Deferred at his call ("let's move on to WP-2.83 and mark the problem for later") to after the interiors land, and recorded in the to-do's gaps; when it is taken up, a screen recording (Win+Alt+R, the file dropped into this Dropbox folder) or a frame-burst probe standing inside the bore, diffing consecutive frames for flickering pixels, will pin it.

### D-441 · 2026-12-10 · holds · The tunnels' floors wear the painted kit's own floor layers

**Decision** (WP-2.83, closing D-423's floors clause — "the kit has no layer for them" — which Niklas had marked "we will have to fix this, either now or later"). The kit bakes three floor layers in its own style, tone-normalized to a mean of 1 like the built materials': **gravel** (a 0.8 m tile), stones in a matrix by cellular noise, each stone its own tone and warmth, the interstices dark and recessed, grit binding between and crowns worn lightest; **earth** (1.6 m), trampled soil in broad clouds with fine grain, sparse pale pebbles and a warm cast; **sett** (1.2 m), courses of dressed setts laid across the road — 0.12 m courses, setts 0.2 m wide, staggered by half a sett and wandering a little — with dark joints and domed, worn crowns. Their ids sit past the end grain's (gravel 7, earth 8, sett 9 in `MATERIAL`); `materialTone` admits them by a window past the end grain and `layerMeters` extends to them, while the end grain keeps its own channels and the rock its absolute tone.

The Sink's flat parts can carry a material with per-vertex face coordinates (`tri`'s `part`), and the floors tag themselves: packed gravel on a main road's bore, earth else, the mouths' aprons setts — the flat colors stay as the patch the tone multiplies, so the palette is unchanged and the flat build (the kit off) keeps its exact look. The bore's shader reads the floors through a new `kitFloor`, beside `kitRock`: one read of the layer at the face coordinates the part carries (arc length along the bore, offset across it) at the level the pixel's footprint gives. A floor lies under the eye at a graze, where the face coordinates' own derivatives blow up and the implicit mip selection blurred the lining floor a few meters out; the footprint from the distance alone — the trees', rock's and ground cover's rule — keeps the level the eye's resolution justifies, to the floor's own fade with distance.

**Why.** The bore's floors read as grain under the torches and fade with distance as every kit material does, and the aprons take the sun with their coursing faint under the bloom (`tools/out/wp283-floors-world2/`, the walk at 12, 20 and 60 m in and out at 6 and 9; `wp283-floors-portal2/`, the mouths from the road; `tunnels.png`, the kit's own views). Near the feet every kit material blurs toward its mean — the mip chain's physics, the rock's too; the setts' joints are one literal in `MATERIAL_LOOK` if they are to bite harder in full sun.

**Amended** 2026-12-11 (the flicker along the bore; Niklas: "the texture on the inside of the tunnel flickers when you move [...] through the whole tunnel"). The floors' and the bore's rock reads took their level from the distance alone (`pixelFootprint`), which is the footprint across the view, not along a face seen at a graze; along a bore every wall and the floor lie at a graze, so the reads undersampled the pattern along the run and it crawled and sparkled as the eye moved, the more under the indoor exposure. `kitRock` and `kitFloor` now take the screen's gradients of the bore's frame (`dFdx`, `dFdy`, held at the top of the bore's shader where control flow is uniform) and read with them, and the kit's texture filters 16 × anisotropic (4 before), so a face keeps its detail across the run and averages it along; the footprint still sets the fades (mottle, grain). The throats and the cover's rocks keep the level reads. Measured on the sample tunnel (`tools/tunnels.preview.ts`, the inside view, the eye stepped 3 cm along the bore, lavapipe): the floor 15 to 60 m ahead changes 0.24 → 0.06 levels per step for 3.9 of 255 (4 × less), the torch-lit wall 0.43 → 0.34, the near floor 1.6 → 1.1; the views otherwise unchanged. The torches' own flicker in time (their light ±13%) is by design and stays. The floor's grain blurs a little sooner ahead than D-441's level reads gave, the price of not aliasing. Signed off 2026-12-11 (Niklas: "Please sign off on tunnel-flicker and merge to main"), not yet watched in the browser.

### D-442 · 2026-12-11 · holds · The bore's rubble dresses the verge, and the growth takes an A/B switch

**Decision** (WP-2.83's interiors item — "rocks, stones and the like" — scoped as geological rubble from the cover kit). The rough bore dresses in the verge between the road and the wall: a `cover-boulder` tucked against the wall's foot, its center inside the wall's own jittered face by over half its reach so it reads embedded — the foot taken from the rings' floor corners (`wallFoot`), interpolated between a ring and the next, for the wall a meter up can sit inside the floor corner's swing — its roadward edge kept within `DRESSING.encroach` (0.2 m) of the road's edge, so the carriageway stays clear; `cover-stone`s about it and a patch or two of `cover-pebbles` spilling roadward, all yawed and sized by the site's hashes. Sites stand on a global lattice of `spacing` m — 55 on a main road, 34 on a local one — jittered and sided by hashes of the tunnel's key, so the chunks agree on every rebuild and a site belongs to exactly one chunk (`dressingParts` clips to the chunk's arc range); a site may bring a second cluster on the far side. Main roads, kept for traffic, are sparser and their rocks smaller. Only the rough bore wears it, never the linings, and none of it is collision: the walker's ground does not know the rubble (a walk-over dressing; the observer's underground collision is this package's next item and may revisit the rubble's ground then).

The rubble is the bore's own rock. The placed parts keep the paint's material `rock` (the bake gives every cover model it), and the bore's shader maps `rock` to `none` in the tone path — the rock layer's channels are semantic (value, mottle, lichen, moss), not a color — and draws the bore's own `kitRock` grain on rock parts as on the walls: `MATERIAL.bore` (254) marks the bore's own rock in the Sink, and a rock part and the wall it came from read the same pattern, each at its own place in the bore's frame. Under the torches the rubble reads as the wall's warm gray; the first renders' "yellow-green" stones were a misread of a scaled preview (19,800 pixels sampled over the stones' regions, none with green dominant).

**Also in this change: the growth's A/B switch** (`TUNNEL_GROWTH` in `materialPaint.ts`; `?growth=off` in the app, `GROWTH=0` in the render preview), gating the lichen and the moss on the bore and on the throats, built for the deferred inside flicker (Niklas, 2026-12-10: "turn off the lichen/moss for now so I can check"). It multiplies the `grown` mix, not the `open` factor, which also drives the daylight blend at the mouths. The switch is verified to bite — with the shelter band forced wide in a scratch render, the on/off pair differs on 118,284 pixels (max 119) — and the kit's rock layer carries real growth (lichen mean 19.7 of 255, moss 68.2, both to 255). At the designed `shelter` (1.5 m) the growth's band reaches only about 1.2 m in from a mouth's plane (`daylit` follows `open`), so none of the walk and portal framings show it (their on/off pairs are pixel-identical) — and a green mottle deep in a bore cannot be the growth. The flicker's candidates narrow to the terrain sheet's cut at a mouth's rim and the mottle under a moving camera's churn; at the mouths themselves, the switch is the test.

**Open question (for Niklas): objects inside a tunnel.** Beyond the geological rubble, should props stand in bores — crates, abandoned gear, a mine's barrows — or do the tunnels stay bare but for the rubble and the torches? Today's code: rubble only. Recommendation: keep them bare but for the rubble this phase; placed props want the collision the next item brings anyway, and loose clutter reads as noise in the torches' pools.

### D-455 · 2026-12-11 · holds · The observer flies the interiors: a bore's floor, crown and walls carry its eye

**Decision** (WP-2.83's third item — the observer's underground collision; Niklas, 2026-12-10: "The free camera's collision clamps to the terrain's height, so flying underground needs G"). The observer (the world view's own camera, which the free camera drives) takes the layered ground where the world has interiors: while `collide` holds, its eye queries the column under it after every move (`layersAt` — the layered `at`, given a reach of the frame's descent, so a fast drop lands on a floor rather than reading the rock below it) and clamps into the interval it flies: the bore's floor at its `clearance` under it, the crown at its clearance over it, and in the open the terrain's surface alone, sea level flooring it over the ocean as ever. Where the eye is in rock, the column says which kind: under a roof (its column's ceiling finite, `roofed`) the crown stops it, so flying up inside a bore never pops it through onto the hill; a step whose new column holds no floor — the band beside a bore's wall, within `OBSERVER_INSET` (0.3 m, a walker's own inset) of it — is shortened to the last of eight samples along it whose column still holds the eye, refused where none does, so the eye stops at the wall and slides along it; and from the open it is lifted onto the lowest surface over it (`aboveAt`, the layered `above`), the terrain's rule against a hillside as it always was. Collision off (G) still flies free through everything, and a world without interiors keeps the displayed surface's clamp unchanged.

The wiring (`worldScene.ts`, `observerLayersAt`, beside the chase camera's `chaseLayers`): a `LayeredGround` over `terrain.edits.layers` whose terrain is the observer's own `groundAt` — so the bench's pinned floor, where the app gives one (WP-2.36b's `pose.floor`, which stood in for exactly this), and the fine-or-coarse drawn surface by height serve the column too — rebuilt when the world's edits change. The browser bench's tunnel path now rides the real bore, floor and crown and walls, where the flat pinned floor carried it with no roof and no walls.

**Verified in tests** (`tests/observerCamera.test.ts`, over the sample STRAIGHT bore and its hill): the eye flies the bore end to end under the hill at a steady height, never lifted onto it (the old behavior, and the reason G was needed); it stops under the crown at its clearance and rests over the floor at it; it stops at a wall from inside and stays in the bore; and flying into the hillside above the crown still lifts it onto the hill. **To confirm in the browser** (Niklas): `?goto=tunnel:0`, the free camera's collision on, fly in through the mouth. The headless renders cannot check it — they place their cameras directly. **The check stands open** (2026-12-11): his pass had read the pre-branch main (the sign-off note below).

**Signed off** 2026-12-11 (Niklas: "Please sign off and commit to main."), and merged to main. His browser pass that morning had read the pre-WP-2.83 main — the deployed site serves main only, for every push to main deploys the site, and the branch's preview server had stopped — so three of his reports match the old world exactly: the eye pushed out at a mouth onto the surface above (what this decision fixes), the floor bare of gravel (D-441's layers, which he had confirmed in the browser on 2026-12-10) and no objects in the bore (D-442's dressing). All three are to re-check on the fresh deploy, and are the follow-up package's first items if any still holds there. The rest of his review stands regardless and is recorded in the to-do's gaps: the mouths' z-fighting is left for the main session ("Leave it, I will ask Claude to look at it"), the mouths' retaining walls are to go for openings cut into the ground ("Can't we get rid of them and just have openings cut into the ground?"), a thin sliver gaps a portal and the terrain outside, bores of 5 to 10 m are to become blast cuts ("we should just blast the rock"), the roads are to wind more with the organic terrain (they ride the eroded level-5 relief already), and the routing of roads, tunnels, footpaths and game trails wants a pass ("Maybe that is a later case, or one for the main session"). D-442's open question — objects inside a tunnel — he left unanswered.

## Decisions on WP-2.83a, the mouths' re-cut

### D-456 · 2026-12-11 · holds · The mouths' re-cut: no walls, the cut held by the ground and a throat-width discard

**Decision** (WP-2.83a; Niklas, 2026-12-11, WP-2.83's sign-off: "I am honestly not liking the retaining walls outside of the tunnel that leads into it. Can't we get rid of them and just have openings cut into the ground?" — and from the fresh deploy, on the mouths' ground: "most of the terrain has been removed … the grass carpet surface is still drawn on invisible terrain. We could do a much better job here integrating the tunnel entrances with the surrounding terrain."). A mouth keeps no walls: the kit's abutments are gone (`tunnelKit.ts`), a cutting interior is paving alone (`CuttingInterior` loses its wall and its thickness; `Surface.solid` goes with them — the wall column was its only producer), and the mouth's opening is the cut itself, the ground's own banks holding it. With the walls went the discard box that had stood in for them: it reached 40 m up and as wide as the whole formation, so it holed the terrain at every mesh level round a mouth — the grass carpet of WP-2.49, which follows the paint, was standing on ground that was not drawn. The box now clears the cut's airspace alone (`tunnelMouthSegments`): from just over the floor to `CUTTING.above` (2.5 m) over the cut's depth at each chord, none where the cut is shallower than `CUTTING.least` (1.5 m), and across it as wide as the throat — half the bore plus `TUNNEL.holeMargin` (0.3 m), what the mouth's cone holds flat at the face — never the whole formation: past the throat the carved road's edge draws under the apron's paving, where the formation-wide box left a slot onto the terrain's backfaces, the kit's own sample hill drawing it as dark wedges at the jamb bases. The bore's passage chords at a mouth hold half the bore less `OPENING.margin`, so the GPU's growth lands the discard on the bore's own width exactly, where the rough rings' jitter fades in from zero at the lining; a wider discard opened a rim past the walls onto the raw hill's backfaces — the sky showing through a mouth's edge. The margin grows no cutting box.

**Why.** The mouths of seed 1983 render with their banks drawn and no walls: the portals before (`tools/out/wp283-floors-portal2/`) and after (`tools/out/wp283a-final/`, with `wp283a-recut/` the first pass) show the headwall set into the carved hillside and the grass standing on visible ground, and the walk-in set (`wp283a-recut3/`) reads a mouth from the apron, from inside, and looking back out. Making the banks visible is what sets the carpet on ground again. Flagged, not chased here: along the carved bank the corridor's verge paint reads as a pale flat strip at a portal — honest paint, stark against a fresh cut; for Niklas's eye. What remains of the portal sliver at the lining's junction with the rough rock is judged from close poses (`wp283a-seam/`) and recorded in the to-do's gap.

**Amended 2026-12-11 by D-499:** the throat-width discard box goes with the stitching (WP-2.97); the mouths keep no walls.

### D-457 · 2026-12-11 · superseded · A bore shorter than 25 m is blasted, not carved

**Decision** (WP-2.83a; Niklas, 2026-12-11, WP-2.83's sign-off, on the gap line's bores of 5 to 10 m: "in these situations, we should just blast the rock! (Or create a small cut, not a full tunnel with the arch and all)."). A tunnel run shorter than `TUNNEL_MIN_RUN` (25 m) is not carved: `openShortBores` demotes it to a corridor before the records are built, keeping the profile the bore would have had — the road stays on the ground as a blasted ramp at the tunnel's grade (`TUNNEL_GRADE`, up to 25%), its cutting the ground's own, with no bore, no lining, no portal and no mouth machinery. It runs before `joinTunnels` (`link.ts`), so a demoted stretch facing a longer bore across a deep cleft re-joins into one tunnel; the alignment record's format is unchanged, but its contents move, so `GENERATOR_VERSION` bumps (to 19 on the branch; the merge moves past it to 20, for WP-2.87 on main had taken 19 too) and cached worlds regenerate. Confirmed (Niklas, 2026-12-11, the merged branch): the 7 m bore is gone, and off the places list — "that's fine".

**Why.** A bore is born wherever the road's profile would cut more than 30 m into the ground (`TUNNEL_CUT`), however short the run — the portals' sub-6 m fallback sets a bore's least length — so silly bores were born from short sample runs. Seed 1983, the same generator with the rule off and on (the record re-made with `openShortBores` disabled, `tools/out/alignments-1983-node457.bin`): without it 25 bores over 860 links, five under the rule's 25 m — of 7.4, 7.4, 12.3, 17.6 and 18.0 m, the first of the record order a 7.4 m bore; with it (`ALIGNMENTS=tools/out/alignments-1983-wp283a.bin`) 20 bores, none under 47.6 m, median 82.1 m — (the handover's 22-and-7.5 m pair had read a record of the older generator; and Niklas's follow-up, 2026-12-11 — "silly bores - this does not seem to work. Tunnel 0 and 1 for 1983 is 7m meters long. There is still an arch." — is the without-case seen on the deployed site: `main` carries neither this rule nor the re-cut, and the places list reads that 7.4 m first bore's two portals as "tunnel 0 and 1", each "a tunnel 7 m long"); the demoted stretches are the corridors' own cuts, as any road's.

**Superseded 2026-12-11 by D-497:** the minimum becomes a covered length, its value open (D-504).

### D-463 · 2026-12-11 · holds · The bore's first rings follow the lining's chord, a margin outside it

**Decision** (WP-2.83a; the portal's sliver — Niklas's design note from WP-2.83's sign-off — and the z-fighting at the portals he asked to leave for a later pass; one root, so one decision). The rough bore's first rings at each mouth run in the lining's own chord frame, `THROAT.margin` (0.12 m) outside the lining's opening, blending back to the bore's true curve over `THROAT.hold` + `THROAT.blend` (1 + 2.5 m) past the rim (`THROAT`, the throat frames and the blended placement, `tunnelKit.ts`); the wall torches' brackets take the same blended frame, so a bracket under a lining sits against the masonry it stands on. The lining is a straight tube set on the chord of its middle station while the bore curves, and its soffit's inner face is the bore's nominal profile itself, through the same stations — so where the bore runs straight, the first ring, whose jitter fades in from exactly the nominal profile, lay precisely in the soffit's face over the rim's overlap: two coplanar drawn surfaces, flickering against each other (the z-fighting at the portals; D-424's amendment held no two coplanar surfaces share a bore — true between the throats, false in that half meter). Where the bore winds, the chord's frame parts from the curve at the rim and a crescent opened between the lining's back edge and the rock, see-through to the bank beside the mouth (the sliver, `wp283a-seam/`: snow and cover stones through a 0.6 m crack along the arch's shoulder). Held to the chord and pushed the margin out, the rock meets the rim from behind at every winding and clears the soffit's face; past the throat the rings are the bore's own placement unchanged, bit for bit (the blend is the identity between the throats), so the deep bore, its dressing and its seeded rock are as before.

**Why.** The close poses of the same winding mouth before (`tools/out/wp283a-seam/`) and after (`tools/out/wp283a-seam2/`) show the crescent closed; the kit's sample hill (`tools/tunnels.png`) reads the joint outside and in, by day and night; the walk-in set on the final code (`wp283a-final/`) reads the mouths whole. Tested in `tests/tunnels.test.ts`: the first ring sits in its lining's frame at the profile its vertices record, the crown and walls exactly the margin outside the opening, and a ring between the throats is the plain placement of its rough profile.

### D-471 · 2026-12-11 · holds · A mouth's tree clearings ride its whole cutting

**Decision** (WP-2.83a's follow-ups; Niklas, 2026-12-11, on the entrance of a 253 m bore of world 1983: "there are trees on top of the entrance ramp", with "I still think we need to look beyond the initial ramp into the entrance"). The clearings round a mouth reach down its whole cutting: `mouthClearings` (`infraScene.ts`) lays the face's capsule as before — a little out, `PORTAL_CLEARING_DEPTH` (16 m) into the hill, `PORTAL_CLEARING` (7 m) beyond the walls — and, where the mouth has a cutting, one capsule more per piece of the cutting's own polyline, out to the cut's end, at the same radius (`halfWidth + PORTAL_CLEARING`), so no tree, cover or building stands on the paved ramp the re-cut opened. The gap was the re-cut's own: the road's paint stops where a cutting begins — the cuttings pave their own floors — and with the paint went the road's own verge clearing, so since D-456 nothing told the trees to leave a ramp. The bore's interior stays the openings' bareness to settle (D-262); the slopes keep their trees past the first 7 m of bank, the look Niklas signed off ("It is okay on the sides sloping down to the ramp/road leading into the tunnel"), and past the cut's end the road's own verge takes over again.

**Why.** Tested in `tests/infraScene.test.ts`: the capsules follow the cutting's own polyline piece by piece, the face's capsule first, and `isClear` answers true on a ramp's middle and false 22 m across the cutting at its middle and past its end — across the track, not along a map axis, for the road winds. Seed 1983's portals render with their ramps clear of trees (`tools/out/wp283a-ramps/`: the first bores' entries, and the walk-ins a little beyond the initial ramp). Confirmed in the browser (Niklas, 2026-12-11, the merged branch: "the trees are gone on the ramp").

### D-472 · 2026-12-11 · holds · The road before a ramp: a forced piece keeps 25% in the open

**Question** (WP-2.83a's follow-ups; Niklas, 2026-12-11: "the ramp also does not connect cleanly with the surrounding road and terrain … the road before coming to the ramp is super steep and looks awful"). A piece no class can route within its grade is forced across any steepness and its points take `TUNNEL_GRADE` (25%) as their profile bound — in the open as in the hill, tunnelling only where its cut would pass 30 m like any road (`link.ts`, D-102). **Today** (seed 1983, the fresh record): the road before the 253 m bore (link 181) descends at 2 to 7.6% and its ramp runs at 7.3% — gentle; but the mountain road of the 202 m bore (link 268) runs 25.0% in the open for hundreds of meters into its portal — above its class bound (14%), which only a forced piece does — its ramp and bore at 25.0% and 24.2%; the 76 m bore on link 790 much the same (21.5% and 24.5% at its ramps). The steep character was drawn for the dark inside bores; in the open it reads as a scar up a hillside, and the ramp it feeds meets the road at that grade — and the junction shows for itself: pale slivers along the road's edges and a torn wedge at the ramp's rim (`tools/out/wp283a-ramps/`, `portal6` and `portal7`) — his "does not connect cleanly", read on the fresh world.

**Options.** (a) As built: a forced piece keeps 25% in the open. (b) Tunnel sooner: where a forced piece's open grade passes its class bound, the cut threshold eases until the bore takes the steep climb and the road on the ground keeps its class — the dwarven rule inside-out; longer bores, another `GENERATOR_VERSION`. (c) Cap the forced grade nearer the class bounds and let the router detour or climb longer, hard for the anchors routing failed to reach. (d) Keep 25% but dress it (the winding roads) — out of this package.

**Recommendation.** (b): the road before a mouth reads as a road and the drama starts at the portal; it is a package of its own (the structure decision, the profile, the records), not a fix riding WP-2.83a.

**Decision** (Niklas, 2026-12-11, running the merged branch: “Tunnel sooner sounds good (but it needs to terraform the terrain, not just a hole in it; we can have a hole where there is actually an entrance, but around it there should be deformation).”). (b), tunnel sooner, with the mouth's ground part of the package: the terrain round a new portal deforms to receive the road — banks and a graded approach shaped into the hillside, as the re-cut's cuttings shape theirs — a hole only where the entrance itself is. The cut threshold eases where a forced piece's open grade passes its class bound, so the road on the ground keeps its class; longer bores, another `GENERATOR_VERSION`. A package of its own; the junction seams of `portal6` and `portal7` are its first check.

### D-466 · 2026-12-11 · holds · How the interest metric reads P-039's definition where it leaves room

**Question.** P-039's metric (D-309) leaves a few terms open. WP-2.61 had to read them somehow to measure at all. Should these readings hold?

**Today** (`src/world/graph/interest.ts`, WP-2.61):

- **Angular size `α`** is the geometric mean of the feature's angular width and angular height. For a flat feature (a pond, a clearing, a salt flat, a field), the height is its depth foreshortened by the angle the eye looks down at it. A pond 40 m across seen from 2.7 m at 100 m is a sliver, as it is on screen.
- **Moments.** Beats at the same sample count as one moment for the gaps, so three things appearing together make one gap of zero and not two.
- **Once per route.** A feature beats once per route. A peak that drops behind a hill and comes back does not beat again; habituation (30 s per kind and size class, classes a factor 2.5 apart) works on top of that.
- **The route's ends count as gaps.** From the start to the first beat and from the last beat to the end, unless a beat stands on the end.
- **Reveal.** The median sight distance over five rays (−30°, −15°, 0, 15°, 30°), measured to 4 km, grows threefold to over 1 km within 50 m of path.
- **A hollow** is in view when rays reach both its floor (1 m over it) and its far rim.
- **Haze** is `C(d) = exp(−3.912 d / 35 km)`, the fair preset's visibility.
- **Sky.** `S = 1.5` when the feature's crest stands above the eye's line to the ground 50, 150, 400 and 1000 m beyond it.

**Options.** (a) Hold these readings. (b) Count beats per feature per sight episode, so a landmark that hides and returns beats again. (c) Leave the ends out of the gaps.

**Recommendation.** (a). The readings are the strict side of each choice: a route scores no better for features that repeat or for its own ends. The director's repairs (phase 4) then aim at gaps that a player actually walks. If the zones' numbers (P-039, Appendix) turn out too harsh only because of the ends, (c) is a one-line change.

**Decided** 2026-12-11 (Niklas: "Sign off."). Holds as recommended.

### D-467 · 2026-12-11 · holds · The canopy hides what lies beyond it in the interest metric

**Question.** Should the forest's canopy block the metric's lines of sight?

**Today.** It does: a sight ray meets a canopy 15 m over the ground wherever the forest cover's smoothstep from 0.3 to 0.7 rises. In a forest, the route's own trees therefore hide almost everything but the cover's own features (edges, clearings), and the forest zones fail the targets by far. The tool runs a `CANOPY=0` variant for comparison (P-039, Appendix).

The tiles do not know that a road has a corridor through the trees. The forest layer clears a road's verge, but the level-6 forest field does not show it.

**Options.**

- (a) As built: the canopy blocks lines of sight.
- (b) Clear the canopy within a corridor along the route (the road's verge, about 10 m), so what stands along the road and over the trees counts.
- (c) No canopy.

**Recommendation.** (a) for the baseline, with the `CANOPY=0` reading next to it. The truth lies between the two, and the gap between them is the share of the problem that is the trees, not the ground. Build (b) in WP-2.66, when the zone tier's routes carry their own corridors. (c) would hide the fact that a forest walk sees little beyond its trees. That is a design question in its own right: the director's lever of thinning trees to open a view (P-039, section 1) exists for it.

**Decided** 2026-12-11 (Niklas: "Sign off."). Holds as recommended.

### D-468 · 2026-12-11 · holds · Which routes and zones the interest tool measures

**Question.** P-039 says the tool "samples every aligned road in a set of zones on five seeds". Which zones and which routes, while the zone tier (D-069) does not yet exist?

**Today** (`tools/interest.preview.ts`):

- **Seeds.** Five: 1983, 4, 6, 9 and 14.
- **Zones.** For each seed, the eight zones (`ZONES`) spread evenly over the ranking of zones with at least 20 km of road and track, ranked by length. The longest zones alone were all jungle and savanna on seed 1983, which measures one kind of ground.
- **Routes.** Each zone's roads are aligned on the ground as the app aligns them (`buildAlignments` on level-5 tiles). Its tracks stay on their graph lines, since nothing aligns a track before the zone tier.
- **Ground.** Heights, cover and water come from the level-6 tiles, synthesized as the app does, wonders included. Lookups beyond the tiles (sight rays reaching far records) fall back to the global grid and are counted.

**Options.** (a) As built. (b) Every zone with roads on each seed, at about 10 s a zone on lavapipe. (c) Wait for the zone tier's footpaths.

**Recommendation.** (a) until WP-2.66, which measures the zone tier's own routes and should measure every zone. Eight zones spread over the ranking show each kind of ground at a cost that suits a tuning loop.

**Decided** 2026-12-11 (Niklas: "Sign off."). Holds as recommended.

### D-469 · 2026-12-11 · holds · The `ramble` path as laid out, and how the runners fly it

**Question.** Does the `ramble` path that `tools/bench.paths.preview.ts` lays out stand as P-039's benchmark route (section 7), with the differences below?

**Today** (`tools/bench/paths/ramble.json`, seed 1983, village 2061):

- **Ground.** Glaciated (1.00), soft rock.
- **Legs.**
  - 500 m along the village's track. The graph gives it a track, not a local road, and it does not run between fields, since there are no field systems before WP-2.64.
  - 600 m over open ground, past one hollow and one rise.
  - 390 m to a river and across it.
  - 300 m up 4 m to a crest, where the sight distance grows to 1990 m.
- **Length.** 1775 m, 323 s at 5.5 m/s: just under section 7's 1.8 to 2.2 km and six minutes.
- **Missing.** The forest edge. No village among the 16 laid out has a forest edge within 1 km of its crossing, and the leg is left out and noted in the path's description, as section 7 asks.
- **Flight.** Both runners fly the observer at the chase camera's eye height (2.7 m over the ground), pitched down 0.1 rad, at 16:00 in fair weather. They do not fly the chase camera behind a figure: the benchmark paths are observer poses (WP-2.36). The frame therefore lacks the figure's few hundred triangles, and the eye stands where the chase camera's would, a little ahead of it.

**Options.**

- (a) Hold the path as laid out.
- (b) Relax the crossing's radius to 2 km, so a forest edge can be found, at the cost of a longer path.
- (c) Add a chase camera with a figure to the benchmark paths.

**Recommendation.** (a) for the baseline. The path is laid out again after each `GENERATOR_VERSION` bump in any case (WP-2.62 bumps it), and the stamps of WP-2.63 and the fields of WP-2.64 will change which village scores best. Revisit (b) then. (c) changes every path's numbers for a few hundred triangles; leave it out.

**Decided** 2026-12-11 (Niklas: "Sign off."). Holds as recommended.

### D-470 · 2026-12-11 · holds · How the CDLOD appearance factor is measured

**Question.** P-039, section 4, asks for the factor by which a form of wavelength λ comes into the drawn geometry at a distance proportional to λ. How is it measured?

**Today** (`src/app/bench/appearance.ts`, measured by the headless runner on each path flown at the eye's height):

1. Every tenth frame (`APPEAR_EVERY`), the runner reads the drawn tile's level along the view axis at distances of 5 m to 10.24 km, doubling.
2. Each level's mesh spacing is `texelSizeAtLevel · 256 / 64`, 3 m at level 12.
3. A wavelength λ "has appeared" at a distance where the median spacing over the frames is at most λ/2, which is two vertices across it, section 4's minimum.
4. `D(λ)` is the farthest such distance, interpolated in log space, and the factor is `D(λ) / λ`.

**Options.**

- (a) λ/2, as built.
- (b) λ/3, the "three to four to read as round" of section 4, which gives smaller distances.
- (c) Report both.

**Recommendation.** (a), with the λ/3 reading derivable from the same levels if a package needs it. Two vertices is where a form starts to exist in the mesh. The metric's question is whether a form at L ≥ 24 px is in the mesh at all.

**Decided** 2026-12-11 (Niklas: "Sign off."). Holds as recommended.

### D-479 · 2026-12-11 · holds · The band-pass gain taken per component, and which components take it

**Question.** P-039's band-pass gain is `h' = h + g · (h − G_σ ∗ h)` on the level-6 data. How does a kernel that computes each sample as a pure function of its direction take a Gaussian of the ground around it, and which of the kernel's forms does it amplify?

**Today** (WP-2.62, `src/world/gpu/microRelief.ts`):

1. The kernel builds the relief from components whose wavelength it knows. The gain is taken per component in the frequency domain: a component of wavelength λ is multiplied by `1 + g · (1 − exp(−2π²σ²/λ²))`, the complement of the Gaussian at its frequency, with σ = 150 m. No blur over neighbors is evaluated.
2. The detail octaves, the gullies and the hill country's nooks (480 m) and dells (800 m) take it.
3. The swells (2 and 0.85 km, almost untouched by σ = 150 m anyway), the knolls and the drumlins do not: the knolls and drumlins become stamps in WP-2.63.
4. Tiles of every level see the same gain on what they resolve, so a coarse tile stays a low-pass version of a fine one.

**Options.**

- (a) Per component, as built.
- (b) A real blur: the kernel evaluates its ground at a few dozen neighbors (σ is three level-6 samples, so a 3σ disk holds about 100). Exact for every form, including the swells' profile and the layered rock's risers, but the tile synthesis would cost tens of times more.
- (c) A second pass over the finished tile with a border of 3σ. The tile's border would have to grow from its few samples to nine, and a level-5 tile would blur a different field than a level-6 one, so the levels would disagree.

**Recommendation.** (a). It costs one exponential per component, keeps the levels consistent, and every amplified form keeps its cause. What it cannot gain, the swells' sharpened flanks, WP-2.41c already shaped by hand.

**Decided** 2026-12-11 (Niklas: "The relief is great. Agree with your recommendations."). Holds as recommended.

### D-480 · 2026-12-11 · holds · The gain and the hollows from the rock and the climate alone, with glaciated ground not set apart

**Question.** P-039 asks for a gain of 0.4 to 1.2 by landform kind and hollows 3 to 15 m deep, "more on soft rock and in wet climates". Which of the ground's properties set them, and should young glacial ground be dissected?

**Today** (WP-2.62): both come from one weight, half the rock's softness (the landform masks' hardness from 0.3 to 0.7) and half the climate's wetness (aridity from 0.15 to 0.7): the gain 0.4 on hard, dry ground to 1.2 on soft, wet ground, the hollows 3 to 15 m. The gain is 0 in the mountains (uplift from 500 to 2,500 m, as the kernel's other lowland forms) and fades on global slopes of 45 to 80%; the hollows come in on slopes of 1 to 6%. The fall line the hollows follow is the global slope, the gullies coarser than 500 m and the hill country's swells (finite differences at 100 m); the drumlins and knolls are not in it, so a hollow may cross a drumlin aslant. No rule names a place: a window of soft, wet till and one of dry granite differ only by their masks (Rule 10, D-415). Glaciated till is soft, so `ramble`'s drumlin country takes nearly the deepest hollows. In nature, ground the ice left some 15,000 years ago is hardly dissected yet; its small forms are the drumlins, eskers and kettles of WP-2.63.

**Options.**

- (a) As built.
- (b) Damp the hollows by the glaciation mask (for example to a third at full glaciation), once WP-2.63's swarms give that ground its own small forms.
- (c) Put the drumlins into the fall line (their gradient is analytic in the kernel), so hollows run down a drumlin's flanks rather than across it.

**Recommendation.** (a) now, and (b) with (c) in WP-2.63, when the glaciated ground gets its stamps: damping it now would leave `ramble`, on glaciated till, without the forms it is measured for.

**Decided** 2026-12-11 (Niklas: "The relief is great. Agree with your recommendations."). Holds as recommended.

### D-481 · 2026-12-11 · holds · Slopes over 45° on hard rock

**Question.** P-039's limit keeps slopes under 45° on soft ground, so the walker's 50° limit never binds outside rock. On hard rock the limit says nothing. Should the relief still keep under it there?

**Today** (WP-2.62): the hollows leave the ground under 90% wherever they are (their depth is held to the room the fall line's slope leaves), but the gain on the detail octaves and gullies reads only the global slope. On the lowland windows of `tools/lowlands.preview.ts` no sample on soft ground passes 100%, and none in 96 random lowland windows of seeds 1983 and 4. Seed 1983's foothills window, on basalt in a rift (hardness 0.85), has 0.16% of its samples over 100% after against 0.004% before, its steepest 131% against 101%.

**Options.**

- (a) As built: hard rock may stand steeper, where the walker's limit is meant to bind.
- (b) Fade the gain by the local slope as the hollows are (the fall line known before the octaves), so no sample anywhere passes 90% that did not before.

**Recommendation.** (a). The steep samples are faces of hard rock in a rift's foothills, where a crag is the right reading, and (b) costs a second finite difference of the swells before the octaves.

**Decided** 2026-12-11 (Niklas: "The relief is great. Agree with your recommendations."). Holds as recommended.

### D-474 · 2026-12-11 · holds · Tunnel sooner: a forced piece keeps its class grade in the open

**Decision** (WP-2.89; D-472's decision carried out). A forced piece's cut threshold eases with the ground's climb ahead of it: at each of its points `steepestAhead` reads the steepest climb between adjacent samples within `TUNNEL_SOON_WINDOW` (150 m) ahead — a drop ahead eases nothing, for the class profile can follow a fall and what the road cannot keep is the climb — and `easedTunnelCut` runs the cut threshold linearly from `TUNNEL_CUT` (30 m) at the class's grade to `TUNNEL_SOON_FLOOR` (12 m) at `TUNNEL_GRADE` (25%): the bore is born where the road would leave its class, and the climb goes under the hill — D-104's dwarven rule inside-out. Routed pieces keep the plain threshold; an unrouted piece follows the ground as before. The floor keeps a bore enclosed: a crown stands `TUNNEL.spring + TUNNEL.rise` (6.0 m) over the floor and the openings' volume grows `OPENING.margin` (0.3 m) past it, so a threshold under about 6.3 m admits bores whose crown pokes through the hillside, which the openings would cut open to the sky; at 12 m the bore's profile re-smooths the design a few meters higher at the run's thin end, leaving about 3 m of rock over the roof on the sampled line — enough that the ground's dips between the samples and the render detail's own wobble stay covered. `GENERATOR_VERSION` 21 (the easing) then 22 (the floor); cached worlds regenerate. Merged with WP-2.62's relief the same day, both lines having taken 21, the merged generator passes both at 23 and the world is made anew on both counts.

**Why.** Seed 1983: the mountain road of the 202 m bore (link 268) ran 25.0% in the open for hundreds of meters into its portal and the 76 m bore's road (link 790) much the same (D-472's record); after, both keep their class bound in the open and the climb runs under the hill. The same three seeds' records re-made before and after (before at e43c53d, `tools/alignment.preview.ts` SAVE; the last column `tools/bores.preview.ts`, the rock cover on the sampled line):

| seed | record                                | bores | tunnel km | longest bore | km over 16% in the open | least rock over a crown |
| ---- | ------------------------------------- | ----- | --------- | ------------ | ----------------------- | ----------------------- |
| 1983 | before (`alignments-1983-wp283a.bin`) | 20    | 4.6       | 1686 m       | 8.5, of it 0.8 at 25%   | 15.9 m                  |
| 1983 | after (`alignments-1983-wp289.bin`)   | 34    | 8.8       | 2173 m       | 0.0                     | 3.7 m                   |
| 4    | before                                | 19    | 6.6       | 2371 m       | 17.1                    | 19.4 m                  |
| 4    | after                                 | 43    | 15.6      | 2595 m       | 0.0                     | 4.2 m                   |
| 27   | before                                | 13    | 3.6       | 898 m        | 0.0                     | 20.6 m                  |
| 27   | after                                 | 13    | 3.6       | 898 m        | 0.0                     | 20.6 m                  |

Seed 27 has no forced pieces and its after record is identical to its before — the stage is inert where it does not apply. On seed 4 the route is the same 21 576 km over the same 810 links bit for bit; only the mountain roads' points moved under the hill (8014 → 7769 on the ground). The bores' thin covers (3.7–5.4 m on the sampled line) are D-476's subject: the drawn surface cuts deeper than the line's samples, and its breaches are held separately.

### D-475 · 2026-12-11 · holds · The mouth's ground terraformed: an anisotropic cap, a pure cut

**Decision** (WP-2.89; the second half of D-472's "it needs to terraform the terrain, not just a hole in it"). Round each portal the hillside is held under a cap, a new edit kind beside the corridors (`mouthTerraform`, `edits/mouth.ts`): in the mouth's frame — the apex where the road last stands on the ground, θ off the bore's axis into the hill — the cap runs 1 : 1 along the axis (the cone's own closure, which clears the bore's crown inside the discard, D-456) easing to `TERRAFORM.run` : 1 (1 : 4) across it, the shoulder the hillside flares into. It reaches only as far as the bench along the axis but at least `TERRAFORM.least` (10 m) and at most `TERRAFORM.reach` (40 m) past the bench across, so the discard's geometry is untouched and a hole remains only at the entrance itself; behind the apex, over the approach, the cap follows the road's own climb out (`gradeOut`), so the shoulder tracks the road and never shaves the approach's bench into a dip. The cap is a pure cut — ground already under it (the road, its bench, the approach) is never raised, a hollow never touched, the shoulder a cutting as the re-cut's are (D-456) — and its rim fades back to the hillside over `TERRAFORM.fade` (20 m), so the last of the shoulder blends, never steps. It composes in the one height function after the bores' holds and before the pads (corridors → channels → holds → mouths → pads, D-476), and its GPU twin is in gpuEdits.ts (D-079), a GPU test bounding the difference at a centimeter.

**Why.** The junction seams were the package's first check (D-472). Before, the mouth cone's 1 : 1 banks met their short `MOUTH.fade` (6 m) and tore: pale slivers along the road's edges and a torn wedge at the ramp's rim (`tools/out/wp283a-ramps/`, `portal6` and `portal7`), Niklas's "does not connect cleanly with the surrounding road and terrain". After, the same portals read as one shaped hillside — bench, flared shoulder and approach one form (`tools/out/portal6-hold-1983/`, `portal7-hold-1983/`; `portal6-before-1983/` is the same pose with the bores' holds off, D-476's pair). Tested in `tests/mouth.test.ts`; the GPU twin in `tests/gpu/detailKernel.test.ts`.

### D-476 · 2026-12-11 · holds · The bores' rock hold: the drawn ground held over every tube

**Decision** (WP-2.89; the dark streak above the portals, found while verifying D-475 and fixed in the same package). Over every tunnel's tube the drawn ground is held to at least the crown plus `BORE_HOLD.margin` (8 m) of rock: `boreHolds` (`tunnels.ts`) turns each record into a `BoreHoldEdit`, and `edits/boreHold.ts` raises the surface to a cap — the floor's design plus the crown and the margin — within a capsule round the bore's line, `BORE_HOLD.capExtra` (6 m) beyond the tube's half-width, fading out laterally over `BORE_HOLD.fade` (18 m) and ramping in over `BORE_HOLD.alongFade` (60 m) from each face's arc length, so the mouths' own shaping always wins at a portal; chords no longer than `BORE_MAX_SEGMENT` (250 m), the along-ramp evaluated exactly from each segment's arc length and the faces (a smoothstep no chord's ends can stand in for — a linear bake over a 250 m chord read 0.8 where the truth was 1). A pure raise: no cut is touched, and where the ground already stands above the cap nothing moves. It composes third in the one height function — corridors → protected channels → the holds → the mouths' terraform → pads — and in the WGSL twin (`eBores`), the GPU test bounding the difference at 0.98 mm. No `GENERATOR_VERSION` bump: a runtime edit, as the corridors are.

**Why.** The streak was the tile synthesis' gully carving: the baked pages carve gullies (the mesh stage's render detail is a plain `Noise3` with no gully filter), while the bore's siting measures its cover along its own line against the coarse pass — so a trench the synthesis cuts across the bore can reach its crown and hang the lining out of the flank, a dark streak on the hillside (the tunnel layer draws tube chunks within 2500 m of the camera, and the exposed lining reads dark). The mouths' terraform, the openings' discard and the object shadows all leave it standing — each ruled out in turn by render bisect and by ray. Seed 1983, the drawn surface measured through the renderer's own CPU twin (`tools/boreCover.preview.ts`: level-9 mesh samples over the level-6 data tiles, the render-detail octaves and the edits applied, a lateral comb at the crown's and the floor's altitudes, 60 m clear of each face; record `alignments-1983-wp289.bin`): without the hold 3 stretches, 280 m exposed, worst 36.5 m below the crown — bore 3 (link 268) s 170–330, the streak over portal 6 — plus bore 3 s 2070–2120 at 5.8 m and bore 32 (link 790) s 130–170 at 7.9 m, the package's other link; with the hold 0 stretches, 0 m exposed. The portals render clean: `tools/out/portal6-before-1983/` (the streak), `portal6-hold-1983/` (the same pose, hold on, everything else identical), `portal7-hold-1983/`. Rejected: a synth-side gully damp near bores (the noise stage would hold infrastructure knowledge, and every cutting term would need the damp), hiding the tube chunks where the ground covers them (no cheap drawn-height query to steer it by), extending the daylit gallery instead (a 40 m trench up a hillside is not a road), and larger router margins (they kill the bores D-474 was for). Tested in `tests/boreHold.test.ts`; the WGSL against the CPU in `tests/gpu/detailKernel.test.ts`. Re-measured on the merged generator (23, WP-2.62's hollows among the carving the hold must beat): 0 stretches, 0 m exposed — the cap is absolute, so it holds whatever the synthesis carves.

### D-484 · 2026-12-11 · holds · A kettle pond's level, from the ground at its center as a function of the center alone

**Question.** A pond's water must stand at one level in every sample and every tile that draws it, but the ground the tiles draw at the pond's center is known only after the whole kernel has run there. Where does the level come from?

**Today** (WP-2.63): the level is the kettle's anchor less its depth to the water. The anchor is the ground at the center as nearly as a function of the center alone gets it (`stampAnchor` in the tile kernel): the global grid's height, the detail octaves down to 900 m with their amplitude computed at the center, and the hill country's swells at full calm. The finer ground, the gullies and the hollows are not in it. The bowl's banks take up the difference within the kettle's reach (230 m past the water): a flat rim of 75 m at the level plus 0.3 m, then a fill falling at 1 in 3 and a cut rising at 0.45 back to the ground. Where the pond holds water (the stamps' calm at 0.75 or more and the bowl resolved), the banks are drawn at full weight, so the water never runs out through a calmer sample. On the GPU test's 24 tiles 317 of the 324 kettles checked hold water, and 2,707 samples lie newly under it; the change of all samples is 11.7 m at the 95th percentile. The kernel's twin in landforms.ts takes the anchor as a function, which the self-test supplies; the CPU does not compute the tiles' detail.

**Options.**

- (a) As built.
- (b) A second pass over the finished tile that reads the ground at the center. This is exact, but a center outside the tile's border is not in the tile, so neighboring tiles would disagree.
- (c) Kettle ponds as small lakes of the global finish stage: the lake records, the drainage and the map would know them, but the global grid's 1.5 km cells cannot hold ponds of 60 to 260 m.

**Recommendation.** (a). The banks absorb what the anchor misses at the cost of a cut or fill of a few meters, and the level agrees everywhere by construction.

**Decided** 2026-12-11 (Niklas: "Signing off as built; merge and push!"), as recommended. Holds.

### D-485 · 2026-12-11 · holds · The stamps' calm: nearer rivers, coasts and uplift than the hill country's

**Question.** Should the stamps be calm wherever the hill country is (WP-2.41), or nearer to rivers, coasts and uplift?

**Today** (WP-2.63): the stamps have their own calm. Rivers calm them from the floodplain's edge over 250 m, against the hill country's 900 m. The sea calms them only in the last cell before the shore (sea proximity 0.8 to 0.95, against 0.5 to 0.9). Uplift calms them from 1,500 to 3,000 m, against the mountains' 500 to 2,500 m. Lakes, lake beds and the settlements' folds calm them as they calm the hill country. With the hill country's calm, the stamps on the test world stood at a fifth of their height, for a glacial lowland is full of brooks, lakes and coast, and its uplift is often 1 km. Kettles are gated off within five global cells of the sea (`GATE_SHORE`), where the skerry coasts flatten the ground toward sea level and would let a pond's water out.

**Options.**

- (a) As built.
- (b) The hill country's calm: fewer and lower stamps near water, which is where glacial landscapes have most of theirs.

**Recommendation.** (a). Drumlins run down to lake shores and coasts, and kettle fields lie along outwash rivers; the floodplain, the channels and the road corridors are still cut after them.

**Decided** 2026-12-11 (Niklas: "Signing off as built; merge and push!"), as recommended. Holds.

### D-486 · 2026-12-11 · holds · Kames as a fourth kind, and hummocks, eskers and moraines split off

**Question.** P-039 lists drumlins, knolls, hummocks, kettle ponds, eskers and moraines for this package. What does it build, and what waits?

**Today** (WP-2.63): drumlins, knolls, kettle ponds with their water, and kames, which P-039 does not list. Kames are mounds of 5 to 15 m and 100 to 250 m across among the kettles, as a kame-and-kettle field has them; without them a kettle field is a plain with holes. Hummocks (forms of 10 to 30 m) need the render detail of levels 7 to 12, which the level-6 kernel does not draw. Eskers and moraines are lines, not points; they need a lattice of polylines along the ice's flow and its former edge. These three go to a follow-up package, recorded under WP-2.63 in the build order, to be numbered when it is scheduled.

**Options.**

- (a) As built, with the follow-up for hummocks, eskers and moraines.
- (b) Kames out, until a proposal names them.

**Recommendation.** (a).

**Decided** 2026-12-11 (Niklas: "Signing off as built; merge and push!"), as recommended. Holds.

### D-487 · 2026-12-11 · holds · The stamps' records beside the interest metric's detector

**Question.** Should the stamps' records (`LandformStamps.near` in `src/world/graph/landforms.ts`: kind, center, size, height, heading) feed the interest metric as features, beside the detector that finds rises, hollows and ponds in the level-6 tiles?

**Today** (WP-2.63): the records exist for the director and for tests (the GPU test checks that the CPU's larger rises stand in the tiles: 1,666 of 1,801 rose by a quarter of their height or more). The metric does not read them. It still finds the stamps through its detector, which reads them in the tile heights and lakes. Feeding both would count every drumlin twice.

**Options.**

- (a) As built: the detector only.
- (b) The records replace the detector's rises and ponds where the stamps are, and the detector keeps the rest.

**Recommendation.** (a) until the director plans with landforms (phase 5); then (b), so a quest can name a drumlin rather than a tile's rise.

**Decided** 2026-12-11 (Niklas: "Signing off as built; merge and push!"), as recommended: the records stand beside the metric now and feed it in phase 5. Holds.

### D-488 · 2026-12-11 · holds · Kettle ponds near roads

**Question.** Settlements gate kettles off (their built-up radius times 1.6 plus 750 m), but roads do not. May a kettle pond lie by a road?

**Today** (WP-2.63): the roads are aligned on the tiles with the stamps (generator 24), so they see the bowls as ground. Their corridors are edits applied after the tiles, setting the ground under the road. The pond's level is a per-sample value of the tile, which the corridor edit does not clear, so a corridor cut below a pond's level next to it would draw water at the road's edge. This has not been seen in the renders, and it was not measured.

**Options.**

- (a) As built.
- (b) The gates take the graph's roads as they take the settlements: no kettle within a few hundred meters of a road's line. The roads' lines are graph lines, which the alignment moves by up to a cell, so the margin would empty much of a kettle field near any road.
- (c) The corridor edit clears the tile's lake level under the road and its banks, as it lowers the forest there.

**Recommendation.** (c), in a follow-up, once a render or the browser shows a case; (b) costs too many kettles.

**Decided** 2026-12-11 (Niklas: "Signing off as built; merge and push!"), as recommended: (c), the corridor clearing the pond's level, in a follow-up once a render or the browser shows a case (TODO, Known Gaps). Holds.

### D-489 · 2026-12-11 · holds · WP-2.63 against its done-when: the metric on glaciated zones, the drumlin window's change, the kernel's cost

**Question.** Three of WP-2.63's measures fall short on the test worlds:

- the interest metric on glaciated zones gets worse, not better;
- the drumlin window's change passes WP-2.62's 25 m;
- the tile synthesis may pass P-039's +30%.

Which are accepted, and what follows for the first?

**Today** (WP-2.63, generator 24; measured at 22 on the branch before WP-2.89's merge, the numbers in P-039's appendix):

- **The metric.** The 20 glaciated zones of `tools/interest.preview.ts` (`GLACIATED=1 ZONES=4`, five seeds) compare as follows:

  | Generator 22              | G50 median  | G90 median  | G90 falls in |
  | ------------------------- | ----------- | ----------- | ------------ |
  | as built                  | 15.0 → 15.5 | 72.4 → 75.0 | 5 of 20      |
  | with the hollows undamped | 15.0 → 14.5 | 72.4 → 69.3 | 19 of 20     |
  - **As built,** the beats fall from 14,405 to 14,187.
  - **With the hollows undamped** (`TILE_TUNING={"hollowGlacial":[0.4,0.85,1]}`, the stamps as built), the beats rise to 15,164 and the excused quiet share falls from 86 to 85%.

  So the stamps raise the metric, and D-480 (b) costs more than they add. The damping applies by the glaciation mask wherever the ice reached, but the stamps stand only where their gates hold: soft unlayered rock for drumlins, kames and kettles, and hard rock for knolls. Glaciated limestone, sandstone and basalt of middling hardness, and the gaps between swarms, lose their hollows and get nothing in their place. D-480 (b) assumed "WP-2.63's swarms give that ground its own small forms", and on that ground they do not.

- **The change.** Seed 1983's drumlin window changes 31.8 m at the 95th percentile. Every other window stays within 25 m (5.3 m at most), and the surveys change 12.9 and 3.9 m at the 95th percentile of all samples. The worst survey windows reach 50.7 and 45.9 m.

  These are the windows where the hill country's old drumlins, whalebacks up to 55 m high on a 600 m lattice over the whole till, gave way to the stamps' swarms. The change is the old forms leaving, not the new ones overshooting. The drumlin window's steepest slope falls from 57 to 41%, and its relief within 500 m from 62.5 to 57.6 m at the 95th percentile. No soft ground goes over 45°, and settlements change 0.0 m.

- **The cost.** Lavapipe's tile synthesis timings scatter more than the stamps' share. On seed 1983's lowland windows a tile took 65.1 → 91.6 ms in one run and 67.1 → 60.9 ms in another; on seed 4, 70.1 → 68.7 and 58.3 → 64.4 ms. A sample evaluates up to 52 lattice candidates (25 for the drumlins, 9 for each other kind). The G14 has not measured it.

**Options.**

- (a) As built: D-480 (b) as decided, the change and the cost accepted. The metric stays below generator 21 on glaciated zones.
- (b) Drop D-480 (b): the hollows at full depth on glaciated ground. This was measured above: G90 falls in 19 of 20 zones.
- (c) Damp the hollows only where the glacial stamps can stand: by the stamps' gate or their swarm's intensity at the sample, rather than by the glaciation mask alone. Ground the ice left without forms of its own keeps its hollows. This was not measured.
- For the change: accept it, since the limit was set for relief added on top of the old forms and the stamps replace forms; or keep the hill country's old drumlins under the stamps, which would undo the swarms.
- For the cost: measure on the G14 (P-039's block). If the synthesis is over D-315's budget, gather each tile's candidates once in a pass before the samples (one lattice walk per tile into workgroup memory).

**Recommendation.** (c), measured in a short follow-up, as the faithful reading of D-480 (b). Meanwhile, (b) if Niklas prefers the measured gain now. Accept the change. Measure the cost on the G14 first.

**Decided** 2026-12-11 (Niklas: "Signing off as built; merge and push!"): (a), as built. D-480 (b) stays as decided, the drumlin window's change is accepted, and the cost is measured on the G14 with P-039's block. Option (c), damping the hollows only where the stamps can stand, is not built now; it stays in TODO's Known Gaps. Holds.

## Decisions on P-042, terrain edits and stitching

Niklas's brief of 2026-12-11 (`docs/proposals/P-042-terrain-edits-and-stitching.md`), after the gaps round the tunnels' ramps and the spikes on roads near tunnels: ten principles for every edit of the terrain, decided in the brief (D-490 to D-499, D-501), the packages before phase 3 (D-502), and the questions the proposal opened (D-500, D-503 to D-511), decided the same day as recommended.

### D-490 · 2026-12-11 · holds · Terrain edits are made in the generation bake

**Decision** (Niklas, 2026-12-11, principle 1). All terrain edits, earthworks, cuts and stitching happen in the generation and bake pipeline, not in runtime rendering; the runtime loads finished, stitched geometry. Today the alignment record alone is stored and every tile composes the edits at runtime, in an order fixed by the statements of `applyTo` (`terrainEdits.ts`). What "finished" means on a planet whose unedited ground is synthesized on demand is D-500.

**Why.** The gaps and spikes of 2026-12-11 come from compositions that nobody checks, because they happen in every tile as it is drawn; decided once, offline, a composition can be checked once per world (D-501).

### D-491 · 2026-12-11 · holds · One stack of edit operators

**Decision** (Niklas, 2026-12-11, principle 2). Final terrain = the base surface (after erosion; the tile synthesis and the render detail, as Rule 12 places the edits today) followed by an ordered stack of operators. No system writes heights directly. Each operator has a footprint given as a signed distance field (a spline corridor, a polygon, a disc, a capsule), a target height function, a blend mode (set, add, raise, lower, min, max, smooth blend) and a falloff profile with a core and slope-limited shoulders. P-042 orders the stack in five layers (landform nudges, formations, structure grading, holds, protection), composed by priority within a layer like layers of paint, each priority's weighted mean target taken in proportion to its strongest weight, with protection last; a fading operator hands the ground back to what lies beneath it and never suppresses it.

**Why.** The corridors, the mouth cone, the channels' protection, the bores' hold, the mouths' terraform and the pads each have their own formula today; their order decides the result, and the corridors' denominator suppresses a road under a fading higher-priority corridor (P-042's audit, defect 1). D-111's one ground function holds: the stack is that function's edits. Rule 12 in `CLAUDE.md` is restated when WP-2.92 builds the stack.

### D-492 · 2026-12-11 · holds · Earthworks are organic, and settle

**Decision** (Niklas, 2026-12-11, principle 3). Cuts and earthworks look natural and rounded, never mathematically straight: smooth-blended operations, rounded crests and toes on cut and fill slopes, slope angles that vary along their length, noise on shoulders and edges, irregular outlines, and a short local erosion and settling pass after the edits. Older roads (from the history record) have softer, overgrown earthworks. P-042 gives the figures (smooth radii of 1.5 to 4 m, runs varying ±25% over 40 to 80 m, a warp of 1 to 3 m on the outlines, a settle pass of 20 thermal and 5 diffusion iterations on a 1 m raster, stored as a residual).

**Amended 2026-12-12 by D-535** (P-043): earthworks also take the ground's own detail, with detail retention `κ = 1` on banks and catch slopes, and berms come from the snowplow push (D-534).

### D-493 · 2026-12-11 · holds · Edited ground takes the natural ground's material rules

**Decision** (Niklas, 2026-12-11, principle 4). Where cuts, embankments or ramps pass the slope threshold, rock shows through, exactly as on natural steep slopes; carving never makes a grass-covered vertical face. The exposed rock follows the local geology (the rock function at the cut's own depth, P-040). P-042 specifies the inputs: the slope at the edit's resolution (a baked exposure channel, so a narrow bank reads at every level), the rock column at depth, the rocks' own thresholds, fill as made ground, and vegetation (trees, the canopy shell, bushes) reading the edited slope, where trees read the unedited bake today.

### D-494 · 2026-12-11 · holds · Roads as saga: plan, profile, structures

**Decision** (Niklas, 2026-12-11, principle 5). Roads and paths stay winding and epic: meanders, switchbacks, roads clinging to hillsides. Civil-engineering logic only keeps them buildable: route in plan view (the existing router), then optimize the vertical profile with a maximum grade and smoothed vertical curves, balancing grade against following the terrain; compare the profile with the terrain for cuttings and embankments, switching to bridges or tunnels by thresholds. This takes P-036's options 1 and 2 (steeper walking roads, cut before fill) and its option 4's small fixes out of their parking; option 3, the builders' culture, stays with phase 3 (D-508).

**Amended 2026-12-12 by D-536** (P-043): the plan takes a short-wavelength wobble and the profile an undulation, by class, fading to zero near seams.

### D-495 · 2026-12-11 · holds · Five road classes

**Decision** (Niklas, 2026-12-11, principle 5). Road classes differ by width, maximum grade, curvature, earthwork scale and allowed structures: great roads or king's roads (wide, paved, gentle grades, major earthworks, causeways and bridges), cart roads (moderate grades, following the terrain, switchbacks, modest earthworks), tracks, footpaths (steep grades allowed; steps in place of ramps on steep sections) and game trails (no earthworks). The code's `main` becomes the great road, `local` and `mountainRoad` the cart road, `track` the track; footpaths and game trails come with WP-2.6. The figures are D-503.

**Amends D-066:** four route classes become five, and footpaths edit the ground a little (steps, small benches); game trails still edit none.

### D-496 · 2026-12-11 · holds · Carving follows the ground

**Decision** (Niklas, 2026-12-11, principle 6). The carving method depends on the local rock or soil (P-040): steep blasted faces with benches and rubble in hard rock (granite, basalt), clean near-vertical cuts in limestone, crumbling faces with talus in shale and slate, gentle slopes in earth and clay, shallow angle-of-repose slopes in sand and gravel. Fill slopes, retaining walls and dressing follow the same logic (dry stone, timber cribbing, masonry). Even hard-rock cuts keep weathered, rounded edges. P-042's carving table extends this to every rock kind of `geology/rocks.ts`, with a berm at the rockhead where a cut passes from a cover into bedrock.

### D-497 · 2026-12-11 · holds · No short tunnels

**Decision** (Niklas, 2026-12-11, principle 7). Below a minimum covered length a road cuts through the rock as an open cut or a gorge; tunnels are kept for long passages, with dramatic portals. The covered length is the length with at least the hold's margin of rock over the crown. The value is D-504.

**Supersedes D-457** (a bore shorter than 25 m is blasted): the rule becomes a covered length, and its value is open.

### D-498 · 2026-12-11 · holds · Openings are volumetric cutters

**Decision** (Niklas, 2026-12-11, principle 8). Tunnels, caves and dungeon entrances are 3D signed distance volumes. Their intersection with the terrain's surface gives the hole region and the exact seam curve where the portal sits; the portal is built from the seam. D-260's chord record becomes the bore cutter's sampling; D-113's bounded fields are the caves' cutters.

### D-499 · 2026-12-11 · holds · Seams stitched with identical vertices

**Decision** (Niklas, 2026-12-11, principle 9). Every place a mesh meets the terrain (tunnel portals, ramps, bridge abutments, foundations) declares a seam. In the bake the seam's vertices are inserted into the terrain mesh and the stitch region is triangulated again (constrained triangulation), so terrain and structure share bit-identical boundary vertices. No approximate aprons, no overlaps to hide gaps. Terrain patches round seams are exempt from the level of detail's morph, and each level of a stitched tile shares the same seam vertices. Dressing (portal frames, walls) may be added for looks, never to cover a gap.

**Supersedes D-110** (openings by a fragment-discard mask, entrance models hiding the seams), from WP-2.97 on: a hole is topology at every stitched level. P-025 had set holes in the mesh aside because they follow the grid and change with the level (option C); inserting the seam's own vertices at every level answers both. D-261's collar rule and D-440's hysteresis retire for stitched seams with it; D-456's throat-width discard box goes, its "no walls" holds.

### D-500 · 2026-12-11 · holds · What "finished geometry" means on a planet synthesized on demand

**Question.** D-490 has the runtime load finished, stitched geometry. The unedited ground is synthesized per tile on the GPU, from the global grid, at 3 m between vertices under the walker (Rule 12, the _Level of detail_ section of `CLAUDE.md`). What is baked, and what does the runtime still evaluate?

**Today.** Only the alignment record is stored; the corridors, mouths and holds are rebuilt at load and composed in every tile, on the CPU and the GPU.

**Options.** (a) Bake the operators and everything derived from them (catch lines, settle residuals as int8 decimeters on a 1 m raster round earthworks deeper than 1 m, material channels at 2 m, seams, stitched patches), keep the unedited ground procedural, and have the runtime evaluate the baked operator list as fixed records (no solving, no classification, no ordering decisions) and sample the pages. About 40 MB a world (P-042's budget). (b) Bake the whole edited surface as stored height tiles round every footprint: about 20,000 km of roads, 30 m wide, at 1 m is over a gigabyte a world. (c) Keep today's runtime composition and bake only the seams: the stack's composition stays unchecked.

**Recommendation.** (a). It keeps the world's storage small, the procedural ground's detail where nothing is edited, and the CPU twin (D-079) exact, since both twins read the same baked records.

**Decided** 2026-12-11 (Niklas: "Agree with your recommendations."). Holds as recommended.

### D-501 · 2026-12-11 · holds · Invariants checked on every generated world

**Decision** (Niklas, 2026-12-11, principle 10). Automated checks run on every generated world: zero gaps (exact vertex equality along every seam at every level, no T-junctions, watertight meshes round every opening); road grade per class within its limits, with histograms per road; spike detection (curvature outliers near edit footprints); the material check (no vegetated or soil-textured faces above the rock-exposure threshold in edited areas). With them come debug views of the edit footprints, seams and road classes, and an automatic screenshot set of every tunnel portal, cutting and bridge abutment from fixed angles. P-042's table gives each check's measure and threshold; the cheap checks run in the build's last stage, the full set with renders in `tools/`. Whether a failure stops a build is D-510.

### D-502 · 2026-12-11 · holds · P-042's packages run before phase 3

**Decision** (Niklas, 2026-12-11: "Add its work packages to the build order before WP3, with dependencies"). WP-2.91 to WP-2.99 join D-387's order to phase 3. P-042 places them after WP-2.63 (in flight) and before WP-2.64: fields' hedge banks (WP-2.64), footpaths' steps (WP-2.6) and streams' crossings (WP-2.65) are edits and build on the stack. Their dependencies are in `docs/build-order.md`; Niklas may move the block within the order.

### D-503 · 2026-12-11 · holds · Grade limits and figures per road class

**Question.** D-495's five classes need their width, preferred and maximum grade, tightest radius, vertical curve, terrain-following weight, deepest cut and fill before a structure, and allowed structures.

**Today.** `ROUTE_CLASSES` (`router.ts`): main 8% and 60 m, local 12% and 20 m, mountain road 14% and 12 m, track 20% and 8 m; formation half-widths 7, 4.5, 3.5 and 2.5 m; D-102's structure thresholds the same for every class (`ARCH_FILL` 25 m, `TUNNEL_CUT` 30 m, `CAUSEWAY_FILL` 6 m).

**Recommendation.** P-042's classes table: great road 5% preferred and 8% maximum, cart road 8% and 12% (14% in mountains), track 12% and 20%, footpath 20% as a ramp and up to 70% as steps, game trail whatever the walker climbs; tunnels at 25% on great and cart roads only; deepest cut and fill before a structure 15/6, 10/4, 4/2, 1.5/1 and 0/0 m. The grades keep today's for the existing classes, so WP-2.93's change comes from the profile and the thresholds, not from new limits; P-036's "more tolerant to steep roads" is answered by the footpaths.

**Decided** 2026-12-11 (Niklas: "Agree with your recommendations."). Holds as recommended.

### D-504 · 2026-12-11 · holds · The minimum covered length of a tunnel

**Question.** D-497 needs a value. **Today:** 25 m of run (`TUNNEL_MIN_RUN`, D-457); on seed 1983 at generator 20 the shortest bore kept is 47.6 m, the median 82.1 m.

**Options.** (a) 40 m: few change. (b) 60 m: bores shorter than about the length of their two portals' cuttings become gorges. (c) 100 m: tunnels become rare and long, many gorges.

**Recommendation.** (b), 60 m of covered length, with WP-2.93's before and after count on the four benchmark seeds to confirm it; a gorge of 30 m or more over 60 m is a dramatic place of its own.

**Decided** 2026-12-11 (Niklas: "Agree with your recommendations."). Holds as recommended.

### D-505 · 2026-12-11 · holds · How footpath steps are modeled

**Question.** D-495 lets footpaths climb steeply in steps. Is a step the ground's, a model's, or both?

**Options.** (a) A terrace operator quantizes the path's profile into treads and risers (risers 0.15 to 0.25 m, treads 0.3 to 0.6 m, flights of 8 to 15 with landings) in the ground, and a step kit of the local stone stands on it, meeting each tread on a planar seam. (b) Steps are models only, on a smooth ramp in the ground; the walker climbs the ramp, the eye sees the steps (an overlap). (c) The ground only: risers as steep facets, which the 3 m mesh cannot draw sharply.

**Recommendation.** (a): the walker's ground and the drawn steps agree, the treads are exact on every level by their planes, and the same operator serves D-101's long stairs to a mountaintop fortress.

**Decided** 2026-12-11 (Niklas: "Agree with your recommendations."). Holds as recommended.

### D-506 · 2026-12-11 · holds · Which levels are stitched, and a portal from afar

**Question.** D-499 stitches every level of a stitched tile with the same seam. From which level, and what is drawn beyond it?

**Today.** The discard opens a passage from about 300 m (the collar, D-261) and the cuttings at every level from 6; a closed portal shows a dark recess.

**Recommendation.** Stitch from the coarsest level drawn within the portal's own draw distance (about level 8 within 2.5 km, where the tube chunks are drawn) to level 12, so a portal that is drawn is always open; beyond it neither the portal nor its hole is drawn and the ground is whole. About 90 portals × 5 levels of small patches a world, well under 1 MB.

**Decided** 2026-12-11 (Niklas: "Agree with your recommendations."). Holds as recommended.

### D-507 · 2026-12-11 · holds · Foundations: planar pads or stitched seams

**Question.** D-499 names foundations among the seams. A world holds tens of thousands of buildings; stitching each at levels 10 to 12 would take hundreds of megabytes.

**Options.** (a) Every building stands on a `set` pad whose plane covers its footprint plus one cell of the coarsest level it is drawn at; a mesh on a plane is the plane wherever a triangle's three vertices lie on it, so the seam is exact at every level without new vertices, and the check proves it. (b) Stitch every foundation. (c) Pads in towns, stitching for the few buildings on slopes outside them.

**Recommendation.** (c), pads wherever a building stands in a settlement, stitched seams for lone buildings on slopes (mills, shrines, watchtowers).

**Decided** 2026-12-11 (Niklas: "Agree with your recommendations."). Holds as recommended.

### D-508 · 2026-12-11 · holds · A road's age before the history exists

**Question.** D-492 softens older roads' earthworks by their age from the history record, which phase 3 builds; and P-036 asked to hold off terraforming until the history has decided which roads exist (2026-12-05).

**Recommendation.** Until phase 3 each road takes an age from its class and a seeded draw (`rng(seed, 'edits').fork('age')`): great roads old, tracks of any age. Every stage after route planning (P-042's stages 2 to 8) is a pure function of the routes, their classes and their ages, so the history simulation reruns them over its own roads and builders, which is P-036's option 3.

**Decided** 2026-12-11 (Niklas: "Agree with your recommendations."). Holds as recommended.

### D-509 · 2026-12-11 · holds · Bit-identical seam vertices across two pipelines

**Question.** The terrain's patch and a portal are drawn by different materials. Equal float32 inputs do not by themselves give equal clip positions: two shaders may order the same arithmetic differently.

**Options.** (a) One shared TSL function computes a seam vertex's position from the float32 local position and the anchor's camera-relative offset (computed once per frame in float64, Rule 4), with the position output declared `@invariant` in WGSL; a GPU test reads back both pipelines' clip positions for every seam vertex and compares them bitwise. (b) Draw the structure's first ring as part of the terrain patch's draw, in the terrain's pipeline, with the structure's material through a per-vertex switch.

**Recommendation.** (a), with (b) as the fallback if three's node builder cannot emit the attribute or the test fails on an adapter.

**Decided** 2026-12-11 (Niklas: "Agree with your recommendations."). Holds as recommended.

### D-510 · 2026-12-11 · holds · Does a failed check stop a build?

**Recommendation.** No in the app: a world with a failed check builds and is reported in `?dev` and the debug panel (a player's world must never fail to generate, Rule 10's spirit). Yes in the tests: the benchmark seeds' checks run in CI where the GPU allows, and locally before every hand-over that touches the ground.

**Decided** 2026-12-11 (Niklas: "Agree with your recommendations."). Holds as recommended.

### D-511 · 2026-12-11 · holds · Fix the defects now or with the stack

**Question.** P-042's audit found the causes of the gaps and spikes: the corridors' priority denominator, the bores' hold applied after the channels' protection, the mouth cone's level end against the graded floor, `steepestAhead` reading the climb ahead only, and the cutting boxes' slits beside the formation.

**Recommendation.** Fix the first four in WP-2.91, after its before set and with the after set beside it, so the tunnels look right while the stack is built; the box's slits are the discard's own and go with the stitching (WP-2.97). `steepestAhead` changes the record (`GENERATOR_VERSION` bump); the other three are runtime edits.

**Decided** 2026-12-11 (Niklas: "Agree with your recommendations."). Holds as recommended.

### D-512 · 2026-12-11 · holds · The spike detector's crease floor

**Question.** P-042's spike check flags a sample whose second difference on the 1 m raster passes the base surface's own 99.9th percentile where the base lacks one. On the benchmark seeds the base is smooth at a meter (its 99.9th percentile is about 0.1 m/m on seed 1983), so every crease the edits draw by design (a cut bank's toe at 1 : 1 breaks by about 1 m/m, a fill's by 0.7, a mouth cap's rim by up to 1) would count as a spike, and the count would say nothing about the defects.

**What the code does** (WP-2.91, `EDIT_CHECKS.creaseFloor` in `src/world/edits/checks.ts`). The threshold is the larger of the base's 99.9th percentile and a floor of 2 m/m, twice the steepest crease a bank draws; samples inside the terrain's holes (the openings) and within two samples of them are left out, since the terrain is not drawn there.

**Recommendation.** Keep the floor at 2 m/m until the stack (WP-2.92) draws its shoulders with a falloff profile; then lower it to the stack's steepest designed crease, so the check tightens as the forms soften.

**Decided** 2026-12-12 (Niklas: "I am signing off on 2.91 and your recommendations."), as recommended. Holds.

### D-513 · 2026-12-11 · holds · What the continuity check calls a step

**Question.** P-042 bounds the final surface's jump between adjacent 0.25 m samples at 0.3 m. A bank of 1 : 1 climbs 0.25 m over that step, a rock cut steeper than 1.2 : 1 more, so by the letter every steep cut fails, while a true discontinuity (where one edit's target replaces another's at once) is a jump over no distance at all.

**What the code does** (WP-2.91, `continuitySteps`). A jump over 0.3 m between 0.25 m samples is followed by halving the interval toward the larger part down to 1 cm; only a jump still over 0.3 m across 1 cm counts as a step, and the step's size is that remaining jump. The terrain's holes are left out as in D-512.

**Recommendation.** Keep this reading of the check: it separates a steep but continuous bank from a tear, which is what the gaps and spikes come from, and a steep bank is the material check's business.

**Decided** 2026-12-12 (Niklas: "I am signing off on 2.91 and your recommendations."), as recommended. Holds.

### D-518 · 2026-12-12 · holds · How a spline's branches meet: the medial blend

**Question.** P-042 asks for a continuous blend where operators overlap (D-491), but within one corridor the old rule took the nearest segment's target: where two of its segments are equally near — the inside of a bend, a hairpin's two legs — the target jumped from one leg's profile to the other's. On seed 1983 every step the WP-2.91 report counted (5,573) was such a medial line, up to 46 m at link 604's switchback. What does the stack do there?

**What the code does** (WP-2.92, `EditStack.spline`, `eSpline`). Every segment of a spline is a candidate with its own nearest point, design height and target. Candidates within a band of the nearest signed distance are averaged, each weighted by 1 − smoothstep of its distance beyond the nearest over the band; the band is `MEDIAL.base + MEDIAL.share` × the distance (1 m plus a quarter), widened per candidate by `MEDIAL.spread` (0.3) × its target's distance from a reference mean, at most `MEDIAL.spreadMax` (20 m); the reference mean is taken over the widest band, so it moves slowly. A candidate clamped at a vertex its neighbor continues past yields to that neighbor, the pair's weights summing to one, over `MEDIAL.gate` (0.1 m) plus as much as the candidate's band was widened (for the reference mean, plus half its distance to the vertex): on a straight run or the outside of a bend nothing changes and only true branches compete, and a far leg's segment hands over to the next gently. The result is continuous; between two legs H m apart in height the ground climbs over a band of about 0.3 H/2 m, about 6 m/m at the steepest on a test hairpin whose legs stand 54 m apart (`tests/editStack.test.ts`), against 0.3 m in 1 cm (D-513's step) before. Away from the bands every corridor reproduces the old surface within 1 cm. On seed 1983's benchmark switchbacks and junctions the report finds no step left, and over the four seeds 66 steps of at most 0.34 m remain, none on a medial line (P-042's appendix). Where one link's legs overlap in plan, the blend pulls a leg's formation toward the other's: seed 7's link 124 stands 27.7 m over its design beside a mouth, where the nearest-segment rule kept one leg exact and stepped onto the other; no surface serves both, and the plan must part such legs (WP-2.93). It costs three passes over a spline's segments where one was enough before, and 20 m more reach: on lavapipe, seed 1983's edited tiles take 11% longer on the GPU and 30% on the CPU twin, over WP-2.92's bound of 5% (keeping each segment's nearest point between the passes would recover most of it; not done).

**Options.** (a) The medial blend as built. (b) Without the spread (a 1 m + 0.25 × distance band only): cheaper by one pass, but legs far apart in height meet at up to about 30 m/m, at D-513's threshold. (c) A retaining wall as a structure between legs (WP-2.93's classification), with the terrain stepping under it: the step stays in the ground.

**Recommendation.** (a): no step in the ground, whatever stands on it later; the cost brought under the bound by caching the passes' nearest points, in a follow-up before WP-2.97. WP-2.93 may still put a wall where the slope between legs passes the rock's face angle.

**Decided** 2026-12-12 (Niklas: "Approved. Sign off on your recommendations."), as recommended. The cost is brought under the +5% bound by the nearest points cached between the passes, a follow-up before WP-2.97 (TODO, Known Gaps). Holds.

### D-519 · 2026-12-12 · holds · No forced fade: the catch held at runtime

**Question.** P-042's principle (no forced fade) has a bank keep its slope until it meets the ground, its catch line baked per station on the final ground (D-500's list of baked things). The aligner reads the level-5 relief, up to 100 m off the drawn ground on seed 1983's link 604, so a bank sized at generation can still be off the drawn ground at its reach, where the old corridor faded it to nothing: a fill drops to the plain over the fade, a cut lifts back. Where is the catch line found?

**What the code does** (WP-2.92). At runtime, per point, against the ground the tile draws: beside a spline, a fill bank whose target stands off the ground so far (the layer's input) keeps its weight past the falloff's edge for `CATCH_EXTEND` (20 m), fading out over the corridor's fade there; the hold eases in as the gap grows from `CATCH.lo` (0.15 m) to `CATCH.hi` (3 m), and since its share of the move is the hold times the gap, the ground never steps where it starts. At a spline's free ends (the road goes on as a bore, a bridge or another corridor) the hold gives way along the end chord, gone a fade past the end and easing in over the gap it holds (at least the fade, at most `CATCH.endMax`, 20 m) back from there, so the bank it lets go falls at about 1 : 1 rather than over the 1 m fade (on seed 4 a fill held 34 m off the ground beside link 450's portal fell in 0.6 m before that rule); on a mouth's corridors (the mouth's terraform grades that hillside) there is none. A bank that meets the ground within the old reach is unchanged.

**Options.** (a) The runtime hold as built, 20 m. (b) The same with a larger or no limit: a deep fill on a steep slope can need 60 m and more, and such a bank belongs to a structure (WP-2.93's arches and causeways), not to the terrain. (c) D-500's baked catch line: needs the drawn ground at generation, which only the tiles have.

**Recommendation.** (a), with the limit revisited after WP-2.93, whose profile and structures should leave few banks that 20 m cannot close. The figure is a tuning value; the report's spike and step counts before and after are in P-042's appendix.

**Decided** 2026-12-12 (Niklas: "Approved. Sign off on your recommendations."), as recommended. Holds.

### D-520 · 2026-12-12 · holds · The bores' hold weighs its nearest point once

**Question.** The old hold applied each of a bore's chords in turn, each with its own nearest point's cap, lateral fade and ramp. On a record's 10 m chords several reach every point, so their weights compounded: the 60 m ramp from each face and the 18 m lateral fade leaked toward the faces and outward by the chords' overlap (on the straight test bore the hold still raised the ground by 3 m inside the cutting before the face, which the mouth's terraform, applied after it, hid), and on a grade the cap was the highest of the chords' within reach. The stack applies the holds in layer 4, after the mouths' grading (D-491), so the leak would lift the cutting.

**What the code does** (WP-2.92). The hold is one spline operator in layer 4: its nearest point (the medial blend, D-518) gives the cap, the lateral fade and the station the ramp reads, once. One chord reproduces the old hold within 1 cm; over many it is never above the old surface, the same on the cap's plateau to the grade times the chords' overlap, and lower in the ramps and the fade. On the four seeds the ground at a face's axis now lies within 0.08 to 0.12 m of the floor at level 12 (1.4 to 2.7 m before, the leak), and the cover check counts more stations under 8 m of rock over the crown (3, 6, 4, 7 to 12, 57, 7, 20 on seeds 1983, 4, 27, 7), none breached (4 before).

**Options.** (a) Nearest once, as built: the ramp and the fade are what D-476 states. (b) The old chords in turn (built and measured: the old surface exactly), with the holds' layer before the grading so the terraform hides the leak again: not P-042's order, and the leak still reaches past a face where no terraform cuts.

**Recommendation.** (a).

**Decided** 2026-12-12 (Niklas: "Approved. Sign off on your recommendations."), as recommended. Holds.

### D-521 · 2026-12-12 · holds · Where the stack is baked

**Question.** D-500 bakes the operators as fixed records. Are they stored with the world, or built at load?

**What the code does** (WP-2.92). `TerrainEdits` builds the stack at load, as the corridors were built before, from the stored alignment record: it flattens the operators into records and lists them per level-6 tile (seed 1983: about 0.5 s on the main thread, against 0.2 s for the corridors before, measured with the cost preview). Nothing new is stored, so `GENERATOR_VERSION` does not change.

**Options.** (a) Build at load, as now. (b) Store the records and the lists in the world cache: no build at load, about the records' size in storage (a few MB a world), a version bump at every change of an operator's figures.

**Recommendation.** (a) until a stage that is expensive at load (the settle residuals of D-492, the seams of WP-2.97) needs storing anyway; then store the stack with them.

**Decided** 2026-12-12 (Niklas: "Approved. Sign off on your recommendations."), as recommended. Holds.

### D-301 · 2026-12-11 · holds · The open biomes' base density: 0.30 for the grassy opens, a little for moor and tundra

**Decision** (WP-2.60, P-038 option 1). `FOREST_BASE` (`src/world/forest.ts`): temperate grassland 0.10 → 0.30, shrubland 0.18 → 0.30, savanna 0.22 → 0.30, wetland 0.15 → 0.30, moorland 0.04 → 0.12, tundra 0.03 → 0.08. The deserts stay bare and the alpine meadow keeps 0.02; `GENERATOR_VERSION` 23 → 24 with D-302's first shape, cached worlds regenerating.

**Why.** At 0.10 a grassland stayed under D-296's glade threshold, so the steppe was a scatter of single trees and shrubs; at 0.30 the glades open most of the land and D-298's groves gather it into copses and groves a few hundred meters across. The steppe stays open country, not a mat: at the global measure the grassy opens still read 0.0% forested (0.30 is under the canopy's 0.42 threshold) while the kernel's woods rise across the five seeds by 2.2 to 4.5 points (`tools/out/wp260/forest-g23-g25.md`; seed 1983's walk place 21.5 → 26.5% wooded). The deserts keep their look, the moors keep most of theirs.

### D-302 · 2026-12-12 · holds · Mountain cells below a mountain-height treeline take their climate's forest

**Decision** (WP-2.60, P-038 option 2). In `forestMaps` (`src/world/forest.ts`): an alpine, tundra or moorland cell whose treeline stands at mountain height — the treeline's reference elevation at least `VALLEY_LINE_REFERENCE` (800 m) — and whose own warmest month is still above 10 °C takes the base its climate would give without the height class: taiga (0.75) where the cell's annual mean at its elevation is under `VALLEY_TAIGA_ANNUAL` (5 °C), temperate forest (0.85) at or above it. A moor fires only within `MOOR_VALLEY_WARMTH` (3 °C) of the line's summer, so the mild moors keep their own base. The treeline band in the tiles widens 30 → 90 m each way (`treelineBand`), so the level contour thins over the flanks' 180 m, hoisted so the corridor's groves keep it too, and the placed trees shorten toward the line, 0.55 of size at the line's 10 °C warmest month to full size at 16 °C (`forestLayer.ts`). The peaks and high slopes stay bare by the treeline cut at the fine height. `GENERATOR_VERSION` 24 → 25 when the gate took this shape; cached worlds regenerate.

**Why.** Two earlier shapes failed on seed 1983 before this one. A straddle test (the sea-level warmest month over 10 °C and the cell's own summer under it) fired 3,670 cells of the main continent, all peak cells whose fine ground never drops under their own line — a probe over 60 of them found wooded ground under the line in none, the visible slopes belonging to neighboring cells the gate skipped. The proposal's literal rule (any gate cell whose ground lies below the line) fired 8,587 cells, 6,207 of them moorland — mostly cold-oceanic lowland moor, warmest month 10–13 °C at sea, whose whole climate sits under a low line; dense taiga there would lose the moors as places, which D-301 had just kept. The line-height gate keeps the rule to the height class's own work: 3,165 cells (1,282 tundra, 1,883 moorland), the below-line mountain country, and the fired cells' sampled ground comes out mostly wooded under the line, about 70 to 90% of it. On seed 1983 no alpine cell fires — the classifier's alpine wants a reference height over 2,600 m with an annual mean under 4 °C, which below a mountain-height line happens in hot country's high valleys; across the five seeds the alpine biome reads 2.0% forested. Per biome over the five seeds: tundra forested 0 → 6.7% (base mean 0.03 → 0.12), moorland 0 → 16.7% (0.04 → 0.23), the land shares and the under-treeline shares bit-identical — only the forest map moved. Renders: `tools/out/wp260/before/` and `after/`, the valley and treeline pairs (a glade at 1,717 m under a line at 2,045 m, cell 14701). Tested in `tests/forest.test.ts` (the four gate cases) and, for the placed trees' shortening, in `tests/forestLayer.test.ts`.

**Amended** 2026-12-13 (WP-2.108, D-559): the gate's warmth and the taiga/temperate split read the valley floor, so a straddling cell — mean ground over the line, floor under it — fires on its floor's summer and woods the ground the first straddle test found bare; the moor's guard stays at the representative ground. `GENERATOR_VERSION` 28.

### D-303 · 2026-12-11 · holds · Gallery groves along the dry country's rivers, under the treeline and out of the lakes

**Decision** (WP-2.60, P-038 option 3). In the tile kernel's cover stage (`tileSynth.ts`), the corridor gate — aridity, or a dry-country cell biome — grows groved woods along rivers through dry country: savanna always, and since WP-2.60 temperate grassland and shrubland too, so the gallery runs the dry country's rivers. The woods are the grove noise at 0.6, gated by the corridor's fertility and thinned by the river's own cover, kept under the treeline (the groves multiply the hoisted treeline cut, so a corridor never stands woods above the line) and out of the lakes. The corridor's green paint is unchanged. Lakeshores are deferred, river-first: a shore gallery wants the lake index and a shoreline mask, and the rivers carry the discovery (Pillar 1: trees mark water from afar).

**Why.** The dry river's pair (`tools/out/wp260/{before,after}/render-1983-geo-dryriver-*`): a 23.3 m river through grassland at aridity 0.13, where generator 23 grew no corridor — after, groved woods run its banks, seen from the bank at walking height and from 2 km.

**Amended** 2026-12-14 (WP-2.109, D-568): the corridor rule generalizes into a grove-likelihood gradient in every marginal biome — the dry country of the original gate, the arid lands whatever their biome, and wetland, moorland, tundra and alpine under the tree line — the woods rising with nourishment from the bank out to the belt's edge rather than gated to the corridor's inner half. The green paint and the lakeshores' deferral stand as written.

### D-524 · 2026-12-12 · holds · The orientation HUD: what it shows and how it is toggled

**Decision** (WP-2.100, Niklas's WP-2.60 review). `src/app/hud.ts`: a HUD over the world view in both the walk and the free camera, toggled by H (`hud` action; `?hud=off|data|on`, on by default, off under `?bench` unless it says otherwise). A compass strip (a 224 px canvas redrawn each frame: a tick every 15°, the cardinals between, the exact heading under the caret), then latitude and longitude to four decimals with the hemisphere spelled, the eye's altitude above sea level — the camera's `|eye| − R` — with the ground under the eye when the walk knows it, and the heading and pitch from the camera's eye and forward (`headingOf`, `pitchOf`, tested in `tests/hud.test.ts` against `core/coords`' known directions; the heading is clockwise from north, atan2's −π..π wrapped by `headingDegrees`). The readouts refresh at 10 Hz. It hides in the map view, where the whole map is showing.

**Why.** The review: "we need a moving map and a compass, lat, long, altitude, and camera dir UI (togglable) for both free camera and the walking mode. Could help in orienting yourself. Would also allow me to read altitude when seeing where I find trees." The debug panel (`?dev`) already carried the numbers, but as disabled fields on a debugging surface, not something to walk with; the altitude above sea — the one to compare with a treeline — is now in view whenever a tree line is, with the ground's beside it.

### D-525 · 2026-12-12 · holds · The view copied to the clipboard: a block, not only a link

**Decision** (WP-2.100). P copies the view in both the walk and the free camera (`copyView` joined the ground context, where before it was the free camera's): five lines — the seed and mode, latitude and longitude with the eye's and the ground's altitudes, the heading and pitch, the eye's planet-centered xyz in meters, and the view's URL (`viewQuery`, so a paste of the last line opens the view again) — `hudCopyBlock` in `src/app/hud.ts`, tested in `tests/hud.test.ts`. The outcome toasts. The free camera's old path copied the URL alone; the block carries it as its last line, so nothing is lost.

**Why.** The review: "should be able to copy view lat, long, dir, alt, pos, world seed, etc into clipboard for debugging." A link reproduces the view but not the numbers; a debugging note pasted into a report wants the numbers first and the link last.

### D-526 · 2026-12-12 · holds · The moving map: the map view's own scene as a north-up inset at its floor band

**Decision** (WP-2.100). The HUD's inset (`MapInset` in `mapInset.ts`, aimed from `hud.ts`): the map scene - the same one `M` shows - rendered into a 224 px square in the canvas' lower-right corner, below the readouts. It shares the map view's own camera (`map.orbit`), re-aimed at the camera's ground position, north-up (heading 0), altitude pinned to `MAP_FLOOR` (100 km, the closest the map draws), so `M` still opens centered where the player stands, as it already did. The label pass and its overlay are skipped at that size - illegible there; `render(dt, inset)` and the placements invalidated on exit so the map view recomputes them at its own size - while the here-mark stays, the player's dot at the center. It re-renders into its own small render target at most every 0.5 s and that texture blits into the canvas' square every frame it shows, and never in the map view itself: the world's own final pass clears the canvas each frame, so anything less would flicker, and the map scene at its floor band is too costly per frame to draw directly (WP-2.100's benchmark: ~8 ms of the walk's 17, the whole globe's tiles drawn into the square). `?hud=data` starts the HUD without it.

**Why.** The review asked for "a moving map"; the map's renderer is the illustrated one (Part II), not a new minimap to design, and re-aiming its own camera makes the inset and `M` agree by construction. The floor band is the closest the map draws today — 100 km up, about 80 km of ground across the square — a locator of roads, rivers, settlements and forest patches with the player at the center; a walking-scale minimap would want map tiles below the floor band, which this package does not build (a follow-up if the locator is not close enough).

## Decisions on P-043, terrain deformation brushes

Niklas's brief of 2026-12-12 (`docs/proposals/P-043-terrain-deformation-brushes.md`), extending P-042: deformation brushes that move the generated ground instead of overwriting it, so edits keep the landscape's organic character, and roads less straight and level. The brief's points hold (D-530 to D-540); the questions the proposal opened (D-541 to D-549) were decided the same day as recommended.

### D-530 · 2026-12-12 · holds · Deformation brushes are operators of the one edit stack

**Decision** (Niklas, 2026-12-12). Deformation brushes are new operator types in P-042's edit stack (D-491), not a separate system: the same records, footprints, falloffs, sources, baking (D-500) and twins (D-079). They form a layer 0, which runs before the strict layers 1 to 5. The strict brushes stay for the places that need exact behavior: seams, portals, abutments and foundations.

**Why.** The stack's footprints, index and twins already carry everything a deformation needs; a second system would duplicate them and need its own ordering against the first.

### D-531 · 2026-12-12 · holds · A deformation is a displacement field on the synthesis input

**Decision** (Niklas, 2026-12-12, point 1). `h′(x) = h(x + d(x)) + v(x)`, with an optional vertical term `v`. The tile kernel and the height service sample every band and the tile's materials at the moved position, so moved ground carries its own detail, rock and cover. Rivers, lakes, wonders' sited shapes and strict cores are pinned: no brush moves them (P-043, _Where the warp applies_).

**Amends D-111 and Rule 12:** an edit is a pure function of direction and of the unedited height at that direction, or, for layer 0, at the direction its displacement names. `CLAUDE.md`'s Rule 12 and `docs/world-design.md` are restated when WP-2.101 builds it.

### D-532 · 2026-12-12 · holds · Five brushes on the stack's footprints

**Decision** (Niklas, 2026-12-12, point 1). Push (out of a corridor or region, compressing against the edges), pull (toward a line or a point), pinch, swell and twist. Footprints are the stack's signed distance shapes (spline, polygon, disc, capsule), with a smooth falloff and a seeded noise on the amplitude.

### D-533 · 2026-12-12 · holds · No folding

**Decision** (Niklas, 2026-12-12, point 2). Lateral displacement never lets neighboring samples cross. Every displacement's Jacobian is bounded (D-545 holds the figures). Strong deformations are compositions of small steps of smooth velocity fields, as in diffeomorphic image registration. Vertical terms are unrestricted. An automated folding check joins WP-2.91's checks and runs on every generated world (D-501, D-510).

**Why.** A heightfield holds one height per ground position; a fold would draw the ground twice, mirrored. Each small step is invertible, and a composition of invertible maps is invertible.

### D-534 · 2026-12-12 · holds · Two material modes: pure warp and the snowplow

**Decision** (Niklas, 2026-12-12, point 3). Pure warp moves the ground and does not conserve volume. The mass-conserving push moves the material above a base like a snowplow: what leaves a corridor is deposited on the adjacent banks as berms and embankments, shaped by the angle of repose and the local rock. P-043 gives the form: the pushed thickness is the pulled-back thickness times the inverse map's Jacobian, plus the strict formation's residual cut, with the rock's bulking, settled to repose.

### D-535 · 2026-12-12 · holds · Strict edits keep the ground's detail where exactness allows

**Decision** (Niklas, 2026-12-12, point 4). Strict edits apply to the ground's low-frequency band and restore its high-frequency detail with a retention `κ`: `h′ = (1 − w) h + w (T + κ H)`. `κ = 0` in every pinned core (portals, seams, abutments, pads), so exact behavior is unchanged there.

**Amends D-492:** organic earthworks take the ground's own detail (`κ = 1` on banks and catch slopes) besides P-042's noise on shoulders and outlines.

### D-536 · 2026-12-12 · holds · Organic roads by class

**Decision** (Niklas, 2026-12-12, point 5). Roads are too straight and level; mild bumps and twists are welcome. Per class: a lateral wobble of the centerline, a vertical undulation within the class's grade limit, surface detail by detail transfer with varying camber, width and ruts, and banks by a snowplow push in the shoulders followed by detail transfer. Footpaths and tracks are the most irregular, great roads the smoothest. All organic variation, the deformation and `κ` fade to zero near tunnel portals, bridge abutments and other seams, so the stitching stays exact.

**Amends D-494:** the plan and the profile take the wobble and the undulation; the router's plan is otherwise unchanged.

### D-537 · 2026-12-12 · holds · River shaping by deformation is evaluated

**Decision** (Niklas, 2026-12-12, point 6). Meander shaping by pushing cut banks and depositing point bars over iterations (migrating meanders, oxbows, terraces, valleys that bend with the river) is evaluated against erosion-based approaches, possibly in a later phase. Deltas come mainly from deposition and the hydraulic erosion, with warps only to shape distributary channels. D-542 holds the question of the split.

### D-538 · 2026-12-12 · holds · Composition brushes for the director

**Decision** (Niklas, 2026-12-12, point 7). The director uses composition brushes to narrow passes, frame landmarks with pulled ridges and tighten gorges at monuments, within D-045's local, bounded nudges. D-548 holds their bounds.

### D-539 · 2026-12-12 · holds · Deformation runs before placement; strict edits and stitching after

**Decision** (Niklas, 2026-12-12, point 8). Deformations run after erosion and before the placement of settlements, vegetation and structures; anything placed earlier is moved by the same warp. Strict edits, cutters and stitching come after all deformation; the zero-gap invariant (D-501) is unchanged.

**How the code meets it** (P-043, _Pipeline order_). World-scale brushes (the director's, the river valleys) run as a stage after erosion and before placement. Road-bound brushes need the roads, so they run in layer 0 at the stack's stage; what lies in their reach moves by the forward map or is pinned. Rivers, lakes, settlement pads, structure records and wonders are pinned by zero velocity; named features are found on the final world (WP-2.87). Every seam lies inside a pin, where the warp is the identity and `κ = 0`.

### D-540 · 2026-12-12 · holds · Offline budgets, determinism and benchmarks

**Decision** (Niklas, 2026-12-12, point 9). Deformation is decided in the bake only. P-043's budgets: at most 5 s and 5 MB added to a cold build beyond P-042's 22 s and 40 MB, and an edited tile's synthesis at most 3% dearer than with P-042's stack alone. Every seeded term draws from its own stream (`rng(seed, 'edits').fork('deform')`, the director's and the rivers' streams). Every package compares before and after on P-042's benchmark sites and on long straight segments, hillside roads and the banks near tunnels, with spectra of the plan and the profile.

### D-541 · 2026-12-12 · holds · The organic amplitudes per road class

**Question.** How strong is each road class's wobble, undulation, detail retention `κ`, camber, width variation, ruts and bank push, and how far from a seam does the variation fade?

**Today.** The wander bends roads at 450 m to 5 km and fades on side slopes over 8%; the profile has nothing shorter than about 150 m; the formation is flat, level and of constant width; `κ` is 0 everywhere.

**Recommendation.** P-043's table:

| Class      | Wobble             | Undulation         | `κ`  | Camber                 | Width | Ruts          | Bank push |
| ---------- | ------------------ | ------------------ | ---- | ---------------------- | ----- | ------------- | --------- |
| Great road | 0.5 m at 150–300 m | 0.2 m at 200–400 m | 0.05 | crown 2%, banked to 4% | ± 5%  | none (setts)  | 1 m       |
| Cart road  | 1.5 m at 80–200 m  | 0.5 m at 80–200 m  | 0.15 | 1–4%                   | ± 10% | 5 cm          | 2 m       |
| Track      | 2.5 m at 60–150 m  | 0.8 m at 40–120 m  | 0.3  | 0–6%                   | ± 15% | 10 cm         | 2.5 m     |
| Footpath   | 1.5 m at 15–60 m   | follows the ground | 0.6  | follows the ground     | ± 20% | groove 10 cm  | 1 m       |
| Game trail | none               | none               | 1    | none                   | none  | trodden marks | none      |

The fade: 0 within 10 m of a pin and full at 40 m for great and cart roads; 0 within 5 m and full at 20 m for tracks and footpaths. All are tuning values, judged from the benchmark renders in WP-2.104.

**Decided** 2026-12-12 (Niklas: "good"). Holds as recommended.

### D-542 · 2026-12-12 · holds · Rivers: how far warps, how far erosion

**Question.** Should river shapes come from deformation, from erosion, or from both, and which part from which?

**Today.** Large lowland rivers migrate (Howard and Knutson, `channels/migration.ts`) inside a floodplain band and leave oxbows; the kernel carves the channel along the migrated line; the valley does not follow the river; there are no cut banks, point bars or terraces; deltas have no distributaries.

**Options.** (a) Erosion only: physical, but it needs channel-resolving rasters and long runs that do not fit a planet synthesized on demand. (b) Deformation driven by the migration's steps: cheap, and the channel and its valley move by one map. (c) A hybrid: migration for the planform, deformation for the valley, the cut banks, the point bars and the terraces, erosion and deposition for deltas, light warps for distributaries.

**Recommendation.** (c), as a study (WP-2.106) after WP-2.65 and the discussion of water, which also weighs Niklas's idea of rivers cut like roads (TODO, 2026-12-12).

**Decided** 2026-12-12 (Niklas: "sounds good"). Holds as recommended.

### D-543 · 2026-12-12 · holds · Does a road's age soften its deformation?

**Question.** Should the historian's age of a road (D-508's seeded draw until phase 3) change its organic variation over time?

**Today.** D-492 softens older earthworks; nothing else reads the age.

**Recommendation.** Yes, for what wears: with age the banks settle further, the ruts deepen and `κ` rises (an old road has worn into the ground), on a curve that saturates after a few centuries. The wobble and the undulation belong to the plan and the profile, which do not change with age. Every term stays a pure function of the routes, their classes and their ages, so the history reruns it (D-508).

**Decided** 2026-12-12 (Niklas: "yes"). Holds as recommended.

### D-544 · 2026-12-12 · holds · Analytic records and baked pages

**Question.** How are deformations stored and evaluated?

**Options.** (a) Everything as baked displacement pages: about 800 MB a world for the roads' bands at 2 m. (b) Everything analytic: the general fields (composition, river valleys) have no closed form. (c) Analytic records for footprint-bound brushes (a monotone map of the normal coordinate along a spline or capsule, radial maps for discs, a twist by angle), with closed-form Jacobians; baked pages at 8 to 16 m for general fields, integrated in small steps.

**Recommendation.** (c). It keeps storage within D-540's 5 MB, makes the folding bound provable from each record's parameters, and costs the kernel one profile and one move per sample.

**Decided** 2026-12-12 (Niklas: "ok"). Holds as recommended.

### D-545 · 2026-12-12 · holds · How strong a deformation may be

**Question.** The bounds on the Jacobian and the stretch, and the step size of the composition.

**Recommendation.** `det ∇φ` in [0.25, 4]; the singular values of `∇φ` in [0.4, 2.5] (compression steepens slopes by up to its inverse, stretching blurs the ground's detail); steps with `‖τ∇u‖ ≤ 0.1`, so each step's determinant is at least 0.81; the kernel's octave fade divided by the smallest stretch. Tuning values, judged on the benchmark sites with the grade, spike and material checks.

**Decided** 2026-12-12 (Niklas: "yes, good"). Holds as recommended.

### D-546 · 2026-12-12 · holds · How the low and high bands are split

**Question.** How does a strict edit separate the ground's low band, which it replaces, from the high band, which it keeps?

**Options.** (a) Per kernel component, by wavelength, as D-479 takes the band-pass gain: exact, free and identical in both twins. (b) Gradient-domain (Poisson) blending in the bake for every edit: general, but a solve per footprint and a raster per edit. (c) A blur of the synthesized tile at runtime: not a pure function of direction.

**Recommendation.** (a) for every operator, with the cutoff about four times the operator's half-width; (b) only for raster terms that have no components (the settle residual, the berms).

**Decided** 2026-12-12 (Niklas: "yes"). Holds as recommended.

### D-547 · 2026-12-12 · holds · Where berms go and how much they bulk

**Question.** On which bank does the snowplow push deposit its material, and how much room does it take?

**Recommendation.** On side slopes over 10%, on the downhill bank (cut and cast, as hill roads are built); on gentler ground, split by the push's two directions. Bulking from the rock the cut passes through: 1.3 to 1.6 for hard rock, 1.1 to 1.25 for soil and loose cover. Berm slopes settle to the rock's critical slope (0.6 × `talus`), capped at about 35°. The volume balance holds per operator within 2%.

**Decided** 2026-12-12 (Niklas: "yes"). Holds as recommended.

### D-548 · 2026-12-12 · holds · The composition brushes' bounds, and when they run

**Question.** How large may the director's composition brushes be, and at which stage do they run?

**Recommendation.** A footprint of at most 5 km across, a lateral move of at most 400 m, the Jacobian bounds of D-545, and no settlement, road, river or wonder inside the footprint (all pinned). They run after erosion and before placement (D-539), on `rng(seed, 'director').fork('compose')`. WP-2.105 builds the brushes, a dev tool and three set pieces placed by hand; the director chooses where to use them in phase 4.

**Decided** 2026-12-12 (Niklas: "ok"). Holds as recommended.

### D-549 · 2026-12-12 · holds · Where P-043's packages run

**Question.** Where do WP-2.101 to WP-2.106 run relative to P-042's packages and phase 3?

**Recommendation.** WP-2.101 to WP-2.104 after WP-2.98 and before WP-2.99, so that WP-2.99 validates both proposals on every world and phase 3 opens on the final ground; WP-2.105 after phase 3 opens and before phase 4, which reads it; WP-2.106 after WP-2.65 and the discussion of water. WP-2.102 depends only on WP-2.92 and could run earlier; running it with the others keeps P-042's packages tuned on one surface and P-043's on another.

**Decided** 2026-12-12 (Niklas: "ok"). Holds as recommended.

**Since** (WP-2.99, 2026-12-17). WP-2.101 to WP-2.104a ran before WP-2.99 as recommended; WP-2.103b (the berms' visible pass) and WP-2.104b are parked (Niklas, 2026-12-16: "Sign off, park berms"), and the berms (`?berms=1`) and the road's wobble ship off by default. WP-2.99's checks take P-043's as they exist: layer 0's folding check (`layerZeroCheck`) in every build, and the berms' volume balance only when the berms are on (`BERMS=1` in `tools/worldChecks.preview.ts`, `?berms=1` in the app).

### D-550 · 2026-12-12 · holds · The vertical profile's solver and weights

**Question.** P-042 gives the profile's form (cut and fill costs to the power 1.5, a curvature weight per class, the grade bound and the vertical curve as constraints) but not its weights or its solver. Which, so that the classes of D-503 read as they should?

**Today** (WP-2.93, `profile.ts`, `ROAD_KINDS` in `router.ts`; every figure a tuning value). A damped semi-smooth Newton solve on the banded (five-diagonal) system, from the ground's grade-bounded envelope: the data cost `w·φ(e)` with `φ(e) = (e² + 0.25)^0.75 − 0.35` (|e|^1.5, smoothed within half a meter), cut weight 1 and fill weight 1.5 on great and cart roads (0.8 and 1.2 on a track, 0.6 and 1 on a footpath: cut before fill, D-494), a quadratic penalty of 0.5 per m² past the class's deepest cut and fill, a penalty of 400 on a grade past the class's preferred grade, the curvature's square weighted by the terrain-following weight (2·10⁷, 1.5·10⁶, 10⁵, 2·10³ and 0 for the five classes), and the grade bound and the vertical curve as stiff penalties (10⁹, 10¹¹) with a last exact projection onto the grade bound. On seeds 1983, 4, 27 and 7: no road on the ground past its class's maximum; earthwork under the roads (Σ depth × length) down from 3.5 to 3.2 M m² on great roads and from 7.4 to 3.1 M m² on cart roads (seed 1983), cut : fill from 1.0 to 1.4–1.65. After a link's first design, a change of its bores designs again only 3 km round the points that changed (`PROFILE.window`), the rest held, and the whole link when the held ends cannot be joined within the bound: the problem is convex and the change's effect dies out well within that. Without the windows the two longest links of seed 4 took 8 and 4 s on one worker; with them a world's profile and structures take 3.2 to 5.9 s on one core, alone on the machine (1.4 to 2.7 µs a point), 0.4 to 0.7 s spread over the pool of eight, and the slowest link 2.15 s (seed 4's link 17, 399 km), so the pool's share is at most 2.2 s a world (the moving averages: 1.0 to 1.3 s on one core). The records differ from the whole-link designs by a few bores on the longest links: the bores' fixed point depends on the path to it. One such difference leaves the stretch beside seed 4's `portal63` (link 455) on the surface where the whole-link design kept a bore, and the hairpin's legs meet there in the stack: 36 steps up to 0.52 m and a spike of 46 m (TODO, Known Gaps).

**Recommendation.** Keep the solver and the weights as built. The ratio of cut to fill is the weights' choice: a fill weight of 1 would bring it near 1.2.

**Decided** 2026-12-12 (Niklas: "Sign off with your recommendations, merge, and proceed with D-554."). Holds as recommended: the solver and the weights as built, with the 3 km window.

### D-551 · 2026-12-12 · holds · Structures per class from the profile

**Question.** D-503 gives each class its deepest cut and fill before a structure. How does the record classify, and which thresholds change?

**Today** (WP-2.93, `structures.ts`). The record keeps D-102's four structure codes (corridor, arches, tunnel, river bridge); the finer earthworks are derived from it and the class (`classifyAlignment`): ground within 0.5 m of the design, a cutting, a gorge past the class's deepest cut (15, 10, 4 and 1.5 m), an embankment, a causeway past its deepest fill (6, 4, 2 and 1 m), arches past `ARCH_FILL` (25 m), a rope bridge where `archSites` picks one, a tunnel, a river bridge, and steps where a footpath climbs past its 30% ramp. The causeways' stone facing (`causeways`, the world view's kit) follows the class: cart roads' fills are faced from 4 m, not 6. `ARCH_FILL` and `TUNNEL_CUT` (30 m) stay for great and cart roads; tracks and footpaths have no tunnels.

**Recommendation.** Keep as built; the record format and the edits are unchanged, so the earthworks' carving (WP-2.94) reads the classification without a new field.

**Decided** 2026-12-12 (Niklas: "Sign off with your recommendations, merge, and proceed with D-554."). Holds as recommended: the structures per class as built, no new record field.

### D-552 · 2026-12-12 · holds · The covered length, and the gorges below it

**Question.** D-497 and D-504 make a bore covered for less than 60 m a gorge. How is the covered length measured, and what profile does a gorge take?

**Today** (WP-2.93, `linkProfile`, `coveredLength`). The covered length is the length with at least 8 m of ground over the crown (6.0 m over the floor), linear between the points, so the stored record measures as the plan does. The bores of the class's profile are optimized at up to 25% (D-104) and shrink to a fixed point; a run covered for less than 60 m is marked a gorge, keeps its class's grade and is never tunneled again, and the link is optimized once more (at most four rounds, then the remaining short runs open). A gorge is as deep as the class's grade demands, and few pass `TUNNEL_CUT`'s 30 m: 5, 2, 0 and 3 runs on seeds 1983, 4, 27 and 7, the deepest 31.7, 34.1, 30.0 and 41.0 m (seed 7's link 580, a great road, over 90 m). A run of bore points that holds anything but gorge points is a bore whole, so a fragment the shrinking opened early does not stay a notch inside a long bore (seed 1983's link 328 had one 54 m deep with two mouths until it was found). Three bores, two on seed 1983 (link 596, 59.7 m; link 259, 109 m long, 30.3 m) and one on seed 4 (link 281, 51.8 m), measure under 60 m covered on the stored record, whose points stand up to 90 m apart in a bore, though all three pass on the plan's points; the edits report's cover check reads the drawn ground. The profile holds roads on the ground to 99% of their class's maximum (`GRADE_HOLD`), since a stored chord across a bend is a little shorter than the plan's arc. The measure counts the bore's own points only: counting the segments to its open neighbors let a bore 52 m long between its faces pass. Covered for less than 60 m before and after: 17, 13, 4 and 13 bores, then none on the plan's points; the shortest bore is 73 to 88 m (32 to 38 m before).

**Options.** (a) As built. (b) A gorge may take the tunnel's 25% like D-457's blasted ramps, which keeps it shallower but puts steep road on the ground. (c) Cap a gorge's depth and keep the bore where the cap would be passed, short as it is.

**Recommendation.** (a): the road on the ground keeps its class, and the few gorges past 30 m are the dramatic cuts D-504 anticipated.

**Decided** 2026-12-12 (Niklas: "Sign off with your recommendations, merge, and proceed with D-554."). Holds as recommended: option (a), as built.

### D-553 · 2026-12-12 · holds · Fewer stone bridges over valleys

**Question.** The optimized profile follows the ground more closely than the moving averages, so fewer valleys are crossed on fills deeper than `ARCH_FILL`: arches over valleys fall from 57 to 32 (20.2 to 11.6 km) on seed 1983, 101 to 66 on 4, 48 to 32 on 27 and 94 to 64 on 7, and causeways (by D-551's thresholds) from 96 to 56 km on 1983. Is that wanted?

**Today.** The bridges follow from the profile alone (D-102): where the design stands more than 25 m over the ground.

**Options.** (a) Accept: a road dips into a valley where its grade lets it, and bridges where it cannot. (b) Lower the great road's `ARCH_FILL` to bring back long viaducts on the main roads, the theme park's landmarks. (c) A preference for height on great roads (a fill weight that falls past the deepest fill), so they keep their level across valleys.

**Recommendation.** (a) for this package, with Niklas's flight over seeds 1983 and 4 to judge it; (b) is one number if the valleys look poorer.

**Decided** 2026-12-12 (Niklas: "Sign off with your recommendations, merge, and proceed with D-554."). Holds as recommended: option (a) for this package; Niklas's flight over seeds 1983 and 4 still judges it, and (b) is one number if the valleys look poorer.

### D-554 · 2026-12-12 · holds · The ground the profile reads

**Question.** Niklas saw a road near seed 1983's longest tunnel favor fill over cut (2026-12-12). WP-2.93 measured it: the record's design there lies within 1.5 m of the ground the aligner read, before and after the new profile, but the drawn ground (level 12 with the render detail, before the edits) lies 4 to 14 m under that ground along the 360 m in view, so the formation stands on fill the whole way (2,846 m² of fill and no cut across its sections before, 2,918 m² after; `tools/crossSection.preview.ts`). Over the world the drawn ground lies a mean 1.3 to 1.7 m under the aligner's (300 points of road on the ground, seed 1983, on the generator-27 record: mean −1.68 m, median −0.14 m, 5% −9.4 m, 95% +4.8 m; 41 of the 300 more than 4 m under, 21 more than 4 m over). The profile balances cut against fill on a ground that is not the one drawn.

**Today.** The plan samples the level-5 tiles' relief (about 96 m between samples, D-102); the profile and the structures read those samples. The edits then fit the drawn ground to the design.

**Options.** (a) Sample the ground the profile reads at the plan's points from finer tiles (level 9, 12 m, or the render detail on level 6 as `HeightService` does), so cut and fill balance on what is drawn; the router keeps the level-5 relief. The cost is the tiles' synthesis for the corridors, not the solve. (b) Keep the level-5 ground and let WP-2.94's settle pass carry the difference. (c) Correct the level-5 ground by a statistical offset: no, the difference has both signs.

**Recommendation.** (a), as its own small package after WP-2.93 (before WP-2.94, whose carving reads the cut and fill), with the cost measured on the pool.

**Decided** 2026-12-12 (Niklas: "Sign off with your recommendations, merge, and proceed with D-554."). Holds as recommended: option (a), as its own package, WP-2.93a, before WP-2.94.

### D-560 · 2026-12-12 · holds · The ground the profile reads: the level-6 data with the render detail

**Question.** D-554 (a) leaves open which finer ground the profile and the structures read at the plan's points: the level-9 tiles (about 12 m) or the render detail on level 6. Which matches the drawn ground best at an acceptable cost?

**Today** (WP-2.93a, `networks/fineGround.ts`, `tileSurface.ts`). The synthesizer bakes no level past 6 (`MAX_BAKED_LEVEL`; its shortest wavelength is 100 m, `minWavelength`): every level from 7 to 12 draws the level-6 data through Catmull-Rom plus the render detail's octaves, so a level-9 surface is not a finer synthesis but the same ground with coarser facets. The profile reads exactly that ground: the level-6 data tile under each point (`planGroundTiles`, synthesized between the worker's two steps) through `dataHeight`, plus the render detail at its default octaves (100 and 50 m, `drawnDetailOctaves`, the octaves `RENDER_DETAIL.finestLevel` 9 gives; fixed, so `?detailLevel=12` in the app does not change the record), its amplitude following the data's local relief as the renderer's surface sampler takes it. The renderer and the profile share `dataHeight` and `renderDetail`; a test holds the profile's ground to the renderer's level-12 surface within a millimeter. The crossings' decks are set again over the new banks (`regroundPlan`). The candidates against the drawn ground before the edits at 300 points of road on the ground on seed 1983 (`tools/profileGround.preview.ts`; mean, RMS, 5% and 95%, m): the level-5 relief −1.09, 6.91, −6.49, +4.62 (55 points more than 4 m off); the level-6 data alone +0.07, 1.10, −0.67, +0.88 (4); the level-6 data with the render detail 0.00 at every point; the level-9 mesh's 24 m facets −0.09, 1.09, −0.35, +0.27 (1). The cost: 2,024 level-6 data tiles under seed 1983's plans' points against the 1,261 level-5 tiles the router reads (1,641 to 2,163 a world on the four seeds); each costs about what a level-5 tile does (143 and 153 ms on lavapipe), so the stage's tile synthesis grows by 60 to 66% (not measured on the G14). Reading the ground takes 3.4 to 4.1 µs a point (6 to 9 s a world on one core, 0.8 to 1.2 s over the pool of eight). The level-6 data without the detail gives nearly the same roads (seed 1983: 112 bores against 115, cut and fill on the drawn ground 7.90 / 5.11 M m² on cart roads against 7.68 / 4.80, with fills 5 to 10 m past `ARCH_FILL` where the detail is left out) and reads in a quarter of the time.

**Options.** (a) The level-6 data with the render detail's default octaves, the drawn ground exactly (as built). (b) The level-6 data alone: within D-554's bounds (mean 0.07 m, 5–95% within ±0.9 m), cheaper to read, but the profile's ground is not the drawn one where the detail is large. (c) Level 9: not a ground of its own; it is (a) drawn in coarser facets.

**Recommendation.** (a): the profile balances cut and fill on the ground the meshes draw, and the cost is the data tiles' synthesis, which (b) shares.

**Decided** 2026-12-13 (Niklas: "Yes, please go ahead. Signing off and merging, proceed!"). Holds as recommended: (a), the ground the meshes draw.

### D-561 · 2026-12-12 · holds · More bores, gorges and causeways on the drawn ground

**Question.** On the drawn ground the roads' earthworks change character. The level-6 data carry relief between 100 and 200 m that the router's level-5 relief smooths away (the drawn ground differs from it by 6.9 m RMS at points of road), so the profile, which cannot follow it within its class's curvature weight, cuts through the spurs and fills across the hollows. Is the result wanted?

**Today** (WP-2.93a, generator 28; seeds 1983, 4, 27 and 7, before → after). Measured on the drawn ground, the generator-27 designs stood mostly on fill (cut : fill 0.4 to 0.65 on great and cart roads, fills to 78 to 196 m deep where the level-5 relief hid a valley) and the new ones balance as D-550 weighs them (1.6 to 1.67), with far less earthwork: on cart roads 29.5 → 12.5, 32.4 → 13.8, 32.3 → 14.0 and 34.7 → 12.1 M m² of cut and fill. But more of it shows as structures: bores 28, 35, 12 and 29 → 115, 127, 31 and 95 (10.1, 19.8, 3.7 and 9.9 → 23.6, 34.6, 4.1 and 20.4 km; most short, the median 110 to 139 m, every one covered for 60 m on the plan's points); cuts past the class's deepest cut (D-551's gorges) 150, 236, 118 and 213 → 1,320, 1,647, 1,175 and 1,476 runs (16 to 28 km → 35 to 56 km), 14 to 39 of them past 30 m, the deepest 48.9, 53.7, 37.6 and 61.6 m; causeways (fills past the class's deepest) 56, 84, 53 and 72 → 328, 376, 323 and 336 km; arches over valleys 32, 66, 32 and 64 → 92, 177, 48 and 133.

**Options.** (a) Accept: the structures are where the drawn ground asks for them; WP-2.94's organic earthworks soften the cuts and fills. (b) Lower the curvature weight of great and cart roads (D-550's terrain-following weight) so the profile follows the 100 to 200 m relief more closely: fewer cuts and fills, a road that rides the ground more. (c) Let the router read the level-6 relief too, so the plan avoids the spurs and hollows it now meets; about four times the router's tiles. (d) Shorter bores open as gorges, or a higher minimum covered length (D-552), for fewer tunnels.

**Recommendation.** (a) for this package, judged in Niklas's flight over seeds 1983 and 4; (b) is one number per class and the first to try if the cuts read too often, before (c)'s cost.

**Decided** 2026-12-13 (Niklas: "Yes, please go ahead. Signing off and merging, proceed!"). Holds as recommended: (a) for now, to be judged on a flight over seeds 1983 and 4; (b), one threshold per class, is the first to try if the cuts read too often.

### D-562 · 2026-12-12 · holds · The edits' benchmark sites: the deepest 200 cuttings

**Question.** `tools/edits.sites.preview.ts` listed every run of road on the ground cut deeper than 5 m in `tools/bench/edits.json`, for the screenshot set. On the drawn ground (D-561) each seed has 6,190 to 7,400 such runs (882 on seed 4 before), and the file grew from 0.87 to 7.9 MB. How many should it keep?

**Today** (WP-2.93a). The deepest 200 per seed (`CUTS_MAX`), the count of all of them kept in the seed's `cuttings`; the report's windows read the deepest twelve (`bench`) as before, and the screenshot set takes at most six sites a run (`SEAMS_MAX`). The file is 0.44 MB.

**Recommendation.** Keep the deepest 200: the screenshot set never reached past them, and a file of megabytes would enter the history at every layout.

**Decided** 2026-12-13 (Niklas: "Yes, please go ahead. Signing off and merging, proceed!"). Holds as recommended: the deepest 200.

### D-563 · 2026-12-12 · holds · More road off its design where the stack meets the new structures

**Question.** On the drawn ground the edits report (`tools/edits.report.preview.ts`, the same sites before and after) finds more road on the ground more than 1 m off its design: at mouths 84, 181, 238 and 100 m → 1,680, 390, 294 and 614 m on seeds 1983, 4, 27 and 7, at junctions 2,223, 2,708, 2,523 and 2,944 → 6,936, 7,002, 4,374 and 4,836 m, elsewhere 5,268, 4,486, 2,737 and 5,468 → 9,759, 10,292, 4,595 and 11,883 m, of about 21,000 km a seed. Is the stack to hold the new designs closer?

**Today** (WP-2.93a, generator 28). The worst stretches gather where the new structures stand: on seed 1983 most of the 30 worst are at link 596's mouths (a mountain road whose hairpins now hold several short bores; up to 35.8 m off at a mouth against 15.8 before), while the worst away from mouths are the same few places as before (link 681, 24.7 m). The design now follows the 100 to 200 m relief, so more corridors cut or fill several meters and their reaches overlap more often at junctions and between a hairpin's legs, where WP-2.92's stack lets one corridor's reach lower or lift another's road. Seed 4's 36 steps at `portal63` (D-550's hairpin) are gone, but a hairpin beside seed 7's `portal174` (link 714) now has 64 steps up to 0.43 m, of the same kind (other corridors); no channel is raised, no bore's cover is breached, and the spikes at the benchmark sites fall (19, 24, 25 and 26 of them → 16, 17, 16 and 16); the spikes at portals grow with the portals (88, 97, 18 and 90 → 415, 298, 41 and 242).

**Options.** (a) Accept for now and judge it in flight; the worst sit at mouths, where WP-2.94's organic earthworks and the portals' own aprons rework the ground. (b) Give a corridor's own road priority over a neighbor's reach within its half-width (the stack's holds, WP-2.92) so a road never sits off its design for another road's bank. (c) D-561 (b) or (c): fewer cuts and fills, so fewer reaches overlap.

**Recommendation.** (b) as a small follow-up in the stack before WP-2.94, since the stretches off at junctions tripled on seeds 1983 and 4; (a) until then.

**Decided** 2026-12-13 (Niklas: "Yes, please go ahead. Signing off and merging, proceed!"). Holds as recommended: (b), a small follow-up in the stack before WP-2.94.

## Decisions on WP-2.92a, the detail kernel's edit stack bounded

### D-564 · 2026-12-13 · holds · The detail kernel's edit work: runs of eight, 2 · 10⁷ visits per submission

**Question.** How is the GPU detail kernel's edit work bounded per vertex and per submission, so that no submission nears Windows' 2 s limit (TDR) on a slow GPU?

**Today** (WP-2.92a). Per anchor a spline's packed segments stand in runs of eight (`RUN_SEGMENTS`), each with a sphere round its chords and its widest half-width; the kernel skips a run that cannot come nearer than the nearest segment so far, the operator's reach, or the band past the nearest within which a segment counts (a meter of slack for float32), so it skips only segments the walk passed over and the slots keep their bits (tests/gpu/detailKernel.test.ts; the 65 heaviest jobs of the four seeds timed both before and after hash the same). A vertex's visits are bounded from the packed lists (`anchorWork`: every operator header, four passes over each spline's segments and runs, ring corners, channel segments; nine `editHeight` calls at a vertex, fourteen at an even one, and `editCover`), and `build` submits a tile's vertices in ranges of at most `DISPATCH_WORK` = 2 · 10⁷ of that bound, each a submission of its own; at most 9 submissions per job on the four seeds. On lavapipe (four CPU threads) the kernel makes about 3 · 10⁸ visits a second (seed 4's heaviest job: 2.8 · 10⁷ visits in 98 ms before the runs); since the runs the bound overstates the counted visits 1.7 to 145 times (median 33; the heaviest counted job on the four seeds is 9.8 · 10⁶ visits). A submission is therefore at most 2 · 10⁷ visits, about 0.07 s on lavapipe and 0.2 s on a GPU as slow as 10⁸ visits a second.

**Options.** (a) As built. (b) A bound that counts the runs a vertex can reach (tighter, fewer submissions, a few milliseconds more on the CPU per job). (c) No split: one submission per tile, as before, since the heaviest job is 10⁷ visits.

**Recommendation.** (a): the split costs nothing measurable (the four seeds' 69 heaviest jobs take 2,249 ms on lavapipe in one submission each and 1,896 ms split, within the machine's drift), and it holds whatever the roads come to carry.

**Decided** 2026-12-13 (Niklas: "Yes, please go ahead. Signing off and merging, proceed!"). Holds as recommended: (a), runs of eight and 2 · 10⁷ visits per submission.

### D-565 · 2026-12-13 · holds · What crashed Chrome's GPU process: the 2 s limit is not borne out

**Question.** Is the crash since WP-2.92 (Chrome and Edge on Windows, D3D12, three machines and three GPU makers; `STATUS_ACCESS_VIOLATION`, then the device lost) the kernel outlasting the 2 s limit, as the hotfix assumed?

**Today** (WP-2.92a). The measurements (`tools/edits.work.preview.ts`, every edited level-5 and level-6 tile world-wide and the tiles round 40 sites of each kind, levels 5 to 12, about 5,000 jobs a seed) do not bear it out: before this package the heaviest job counted on the GPU was 2.8 · 10⁷ visits (seed 4, a switchback at level 8), 98 ms whole on lavapipe; a discrete GPU runs it in milliseconds, and the work per job never approached seconds. The same WGSL is compiled with `?align=0`, which works, so the compile is not it either. What remains is something in running the edits' loops on D3D12 that lavapipe (Vulkan) does not show: a miscompile of the new nested loops by the shader compilers every maker shares (Tint's HLSL, FXC or DXC) that hangs (then Windows logs event 4101, a TDR) or faults. WP-2.92a's bounds are in either way, and `?detailWork` and `?detailCull` let a Windows run tell the cases apart.

**Options.** (a) Before the kernel goes back on: a Windows run of `?detail=1` as built, with `?detailWork=100000` (submissions of a few milliseconds) and with `?detailCull=0` (the walk before WP-2.92a), and Windows' event 4101 after each crash. If all crash and 4101 is logged: a hang that is not about duration (a miscompile); if 4101 is absent: a fault. (b) If it still crashes: a package that simplifies the edits' WGSL for D3D12 — one `editHeight` call site in a loop over the stencil instead of six inlined, no `continue` in the segment loops, the passes' loops flattened — and, to narrow it, a switch per layer.

**Recommendation.** (a) at sign-off, with the kernel off by default until a Windows run passes; (b) only if it still crashes.

**Investigated** (2026-12-13, after WP-2.92a's hand-over; no Windows machine here). The crash still came with `?detail=1`, `?detail=1&detailWork=100000` and `?detail=1&detailCull=0`, without event 4101, so (b) and a ladder of probes are built behind switches; the defaults do not change.

- _What `?align=0` changes._ The kernel's WGSL is the same text whatever the world holds, so the same pipeline is compiled. But no tile has edit lists: the job's edit flag is 0, `editHeight` and `editCover` are never entered, and no tile of level 6 or coarser counts as edited, so the kernel gets only the levels below the bake and never reads a parent's page. If the kernel was on in that run (it was the default before the hotfix), the compile is ruled out and two things the roads turn on remain: the edit walk, and the parent-page path of edited tiles at levels 5 and 6 (older than WP-2.92, so the less likely).
- _What WP-2.92 changed in the WGSL._ The call sites did not change: five `graded` calls and one `editHeight` in the kernel's main pass (the vertex, its parent, the slope's four neighbors, the normals' four or eight; `detailKernel.ts`, `SURFACE_WGSL`) and one `editCover`. Their bodies did. Before, `editHeight` held six loops (the corridor groups and their segments, the bores, the channels, the mouths, the pads) and `editCover` three. Now each operator call (`eOp`) holds nine (the spline's three passes and its free ends' hold, each a loop over the runs round a loop over their segments, and the polygon's ring), `editHeight` four such calls (`eMinMax` three times, `ePaint` once) and `editCover` four (`eCoverOf`); the walk has 13 loops, 13 `continue`s and a `break` (`gpuEdits.ts`, `EDIT_WALK_WGSL`). HLSL has no real calls: DXC and FXC inline every function, so one shader holds 28 copies of `eOp` and about 290 loops, against about 40 before WP-2.92, some seven times the control flow, most of it nested loops with `continue` in both. Nothing is outright foreign to D3D12: no recursion, no `loop` without a bound, no f16, no dynamically indexed function-scope array in the edits (the kernel's own `flats`, `raw`, `hs`, `he` and the strata's arrays are older and worked), no storage binding under 4 bytes; the job buffer is sized by its tile's lists (the probes log the largest).
- _What could be run here._ naga 31 (`naga-cli`) validates both walks and translates the kernel to HLSL (SM 5.0, 114 and 116 kB); Tint's HLSL, DXC and FXC are not available on Linux here (Dawn's sources are not reachable), so neither the HLSL Chrome compiles nor its compile was checked. On lavapipe the flat walk writes the same bits as the current one in every slot `tests/gpu/detailKernel.test.ts` builds (levels 6 to 9 without edits, the corridors, channel, mouth and pad, every footprint, target and blend, a parent's page with edits, the 4 km winding road culled, and both sides of a seam), and the same visits; a change of one unit in the last place at one query fails the comparison.
- _Reading the symptoms._ Chrome's GPU watchdog ends a GPU process whose main thread stops answering by deliberately writing to a null address, which Windows reports as `STATUS_ACCESS_VIOLATION`, with no TDR. So the missing event 4101 rules out a GPU reset, not a hang: a shader that never ends on a GPU that stays preemptible, or a compile that outlasts the watchdog, would look the same. The probes log the time; a crash some ten seconds after the last line reads as a hang, one at once as a fault.

**Built** (D-565 (b) and the probes; `src/app/main.ts`, `terrainRenderer.ts`, `detailKernel.ts`, `gpuEdits.ts`). With `?detail=1` the kernel logs `[detail]` lines: the settings and the adapter, each pipeline asked for and ready (created asynchronously, the tiles on the CPU meanwhile), and the first job of each kind (the first, the first with edits, the first from its parent's page, the first split, each twice the size of any before over a megabyte) when dispatched, submitted and done. `?detailWgsl=flat` compiles the flat walk: one `editWalk` call site in a loop of fifteen queries over the stencil (the height or, for the last, the cover), one `eOp` call site in a loop over the four layers, each spline pass one loop over its segments with the run's test at its first, no `continue` and no `break`, no function-scope array indexed in a loop; the same arithmetic in the same order. `?detailProbe=` (comma-separated): `compile` creates the pipelines and never dispatches them; `noedits` packs every anchor's lists empty; `deep` sends only the levels below the bake to the kernel, as `?align=0` does; `spline`, `polygon`, `disc`, `capsule` pack only that footprint (roads and the bores' holds are splines, the mouths' terraform discs; a world has no polygons or capsules yet); `landform`, `formation`, `grading`, `hold` only that layer (roads, mouths, holds); `nochannels` no protected channel; `nocover` drops `editCover` from the WGSL. The heights do not change with `?detailWgsl=flat`; with a probe the edited tiles are drawn without the edits left out.

**The ladder** for a Windows run, each with `?detail=1`: `detailProbe=compile` (a crash: compiling); `detailProbe=noedits` (a crash: the kernel without the walk); `detailProbe=deep` (a crash: the edits below the bake; passes: the page path); `detailWgsl=flat` (passes: the walk's shape, and the flat walk can go on by default); then the footprints and layers, and `nocover`, to name the part.

**Still open.** The cause, until the ladder runs on a Windows machine; the kernel stays off by default.

**Found** (2026-12-13, Niklas on the G14, NVIDIA). With the probes' build, `?detail=1&detailProbe=compile` logged `creating the main pipeline (49022 characters of WGSL)`, then `the main pipeline is ready (1483 ms)` and the edge pipeline 123 ms later, with no crash, twice; plain `?detail=1` then ran the kernel in the world view, a flight and a walk along a road, with no crash. The probes' path compiles asynchronously (`createComputePipelineAsync`, the tiles on the CPU meanwhile); without `?detail=1`'s log the renderer created the kernel synchronously (`createComputePipeline` in the constructor), during loading. A compile of about 1.5 s on D3D12 (the inlined edit walk, some 290 loops) on the GPU process's main thread, behind a world's loading work, is what its watchdog ended with the access violation; it matches the crash coming just before the globe shows, the missing event 4101, `?align=0` and `?detail=0` working only by luck of timing or by never compiling, and the bounds and the flat walk changing nothing. The earlier runs of the probes that crashed most likely ran a build from before them (unknown switches are ignored, so the kernel compiled synchronously).

**Recommendation.** Holds: the kernel's pipelines are always created asynchronously (the synchronous path is gone, `terrainRenderer.ts`), and the kernel is on by default again (`?detail=0` builds on the CPU; `?detail=1` logs the `[detail]` lines). WP-2.92a's bounds stay (they make edited tiles 27 to 38% cheaper); the flat walk and the probes stay behind their switches as tools, and the flat walk need not become the default.

**Decided** 2026-12-13 (Niklas: "Yes, please go ahead. Signing off and merging, proceed!"). Holds as recommended: the kernel's pipelines are created asynchronously and the kernel is on by default.

### D-566 · 2026-12-13 · holds · The stack's cost (D-518's follow-up)

**Question.** WP-2.92's stack cost +11% on the GPU and +30% in the CPU twin per edited tile against the bound of +5% (D-518). What is left of it?

**Today** (WP-2.92a). The GPU side is below the old cost now: seed 1983's, 4's, 27's and 7's edited tiles (`tools/edits.cost.preview.ts`, levels 7 to 12) take 807, 964, 843 and 1,029 ms before and 588, 615, 557 and 641 ms after (−27 to −38%; 93 to 124 ms without edits, unchanged). The CPU twin is untouched (24.8, 27.3, 25.2, 33.8 s before, 25.5, 25.0, 20.7, 25.5 s after: the machine's drift).

**Options.** (a) The same runs in the CPU twin (`EditStack.spline`: a tile's pieces of an operator grouped in runs with a cap each, skipped by the same exact rule) in a small package before WP-2.97. (b) D-518's cache of each segment's nearest point between the passes. (c) Leave the CPU twin as it is: the app builds its tiles on the GPU.

**Recommendation.** (a): the same construction keeps the two twins alike and their bits, and the CPU twin builds every tile with `?detail=0`, today's default.

**Decided** 2026-12-13 (Niklas: "Yes, please go ahead. Signing off and merging, proceed!"). Holds as recommended: (a), the same runs in the CPU twin, in a small package before WP-2.97.

## Decisions on WP-2.93b, a road holds its own design where corridors meet

### D-569 · 2026-12-14 · holds · The beds' hold: where in the stack a road holds its own design

**Question.** D-563 (b) asks that within a corridor's own half-width its design take priority over any other corridor's reach, so a road never sits off its design for another road's bank. Where in the stack's order (P-042, Rule 12: landform, formations, grading, holds, protection) does that hold stand, and how far does it reach?

**Today** (WP-2.93b, `stack.ts`, `BED`; the figures are tuning values). Every corridor and mouth cone is a **bed** (`EditOperator.bed`, word 17 of its record). Once the formations below the pads' priority (16, `BED.top`) are painted, the beds paint over that ground by priority as the formations do: a bed's weight is 1 within its half-width beside its spline, easing to 0 over 3 m beyond it (`BED.fade`) and over 3 m past a road's free end, where the road goes on as a bore, a bridge or another corridor; a mouth's cone holds on past its apex to the face (`bed: 'runOn'`; with the free end's fade, a main road crossing 24 m over seed 27's portal 40 showed through at the face, 9.2 m off the floor). Its target is the operator's own (its design within the half-width, its banks beyond). The pads still paint over the beds, and the grading, the bores' holds and the channels' protection follow as before: no channel is raised and no bore's cover breached on the four seeds. Where one corridor acts alone, or within one corridor's own branches (D-518's medial blend), the beds change nothing (a test holds a winding road to its old surface within 10⁻⁹ m). The beds are carried through the formations' walk as one affine map of the ground, in the CPU twin, the walk and the flat walk alike, so the walk stays one pass, no operator's reach grows, and WP-2.92a's culling and work bound stand unchanged; the cost of the edited tiles is within the machine's drift (GPU −15 to +6%, CPU twin −11 to +4% on the four seeds, `tools/edits.cost.preview.ts`).

**Measured** (`tools/edits.report.preview.ts`, WP-2.93a's records; road more than 1 m off its design, m of centerline, before → after): at junctions 6,936 → 611, 7,002 → 1,082, 4,374 → 1,539 and 4,836 → 1,799 on seeds 1983, 4, 27 and 7 (WP-2.93's 2,223, 2,708, 2,523 and 2,944 before WP-2.93a); at mouths 1,680 → 502, 390 → 176, 294 → 130, 614 → 34; elsewhere 9,759 → 3,354, 10,292 → 1,741, 4,595 → 2,080, 11,883 → 3,160. The price: where a bed meets another road's bank or bed at a different height the ground turns over its 3 m fade, steeper than a bank (spikes 441 → 480, 322 → 346, 55 → 66, 266 → 283), and what remains is D-571's.

**Options.** (a) As built: the beds at the end of the formations, below the pads. (b) The beds as an operator of layer 4 (the holds), after the grading: the mouths' terraform could no longer cut a neighbor's bed, but layer 4 combines by min and max on its input, and a bed's set would meet the bores' raise there (a road over a bore must give way to its cover). (c) A bed's design over another's banks only at its own priority or above (no hold over a higher class's bank): the junction stretches of a minor road stay off where a major road's bank reaches.

**Recommendation.** (a).

**Decided** 2026-12-14 (Niklas: "Yes. Signing off. They look good."). Holds as recommended: (a), the hold at the end of the formations, below the pads.

### D-570 · 2026-12-14 · holds · Where two beds overlap: the higher class wins, one class by nearness

**Question.** Where two road beds themselves overlap — at a junction, or where two corridors' legs lie side by side in plan — no surface serves both designs. Which continuous, deterministic rule resolves them?

**Today** (WP-2.93b). The beds paint by priority, as the formations do (D-511): a higher class's bed takes the ground over within its half-width and hands it back over its 3 m fade, so at a crossing the major road keeps its design and the minor road meets it over 3 m; beds of one priority are averaged, each weighted by its bed weight times (1 m ÷ (1 m + its distance from the centerline))² (`BED.near`), so each road holds its own design on its own centerline and the two meet about midway between them. A mouth's cone (priority 8) wins over every road. Continuous everywhere (tests: 10 m between two crossing designs passes in at most 0.1 m a centimeter). It keeps WP-2.91's rule that the higher rank's elevation stands where both formations cover the ground (`tests/terrainEdits.test.ts`).

**Options.** (a) As built: priority, then nearness. (b) Nearness alone, every class alike: both roads give way equally at a junction of a main and a local road. (c) The design difference resolved in the profile instead: a junction's links designed to the same height at their shared node (the router and the profile, outside this package).

**Recommendation.** (a); (c) is the cleaner fix for the junctions that remain and belongs to the profile.

**Decided** 2026-12-14 (Niklas: "Yes. Signing off. They look good."). Holds as recommended: (a), the higher priority wins, then nearness within one priority; (c), a junction designed to one height at its node, stays the long-term fix.

### D-571 · 2026-12-14 · holds · What the beds leave: overlapping legs, walls between roads, roads over a cutting

**Question.** The beds hold each road to its design where corridors meet; three kinds of site remain where holding the design is not enough. Where are they fixed?

**Today** (WP-2.93b, the four seeds' edits reports and renders).

1. **One corridor's legs overlapping in plan** (D-518's medial blend, untouched): seed 1983's `switchback0` (link 596, legs 2.7 m apart in plan and 36 m in height) keeps the worst mouth (35.8 m) and seed 4's and 27's worst stretches (31.7 m, 24 m) are the same kind; seed 7's link 124 likewise. The beds do not act within one corridor.
2. **Walls between roads side by side at different heights**: two corridors whose beds lie within a few meters of each other, as at seed 1983's `junction621` (link 621 beside its neighbor, both on bridges over a stream), each now hold their own surface, and the ground between turns over the 3 m fade, a wall drawn as rock where the banks were a smear (spikes +5 to +20% a seed).
3. **A road crossing over a mouth's cutting**: where a road passes over a mouth's cutting well above its floor (seed 27's portals 40 and 41 under main road 696, seed 1983's portals 87 and 89 on link 596), the road's bed now holds its design across the cutting's sides, so the cutting box's edges leave a slit (worst at level 12: 2.37 → 11.68 m on seed 27, 2.4 → 7.96 m on seed 1983; 3.67 → 1.62 m on seed 4, unchanged on seed 7). The face sits on its floor (`bed: 'runOn'`, D-569).

**Options.** (a) Each where it belongs: (1) the router parts a link's legs in plan (the known gap since WP-2.92); (2) the walls become retaining walls in WP-2.98's contact seams; (3) the profile gives a road crossing a mouth's cutting a bridge over it (a structure like a stream's), and WP-2.96/2.97's seams from the final surface retire the cutting box and its slits. (b) The bed's fade widened with the gap it turns, as D-518's band is (up to the operator's reach): gentler walls, but the wider bed takes the neighbor's half-width off its design again. (c) The beds within one corridor too, for (1): a leg holds its design against its own other leg, with D-570's nearness between them.

**Recommendation.** (a): every site is a plan or a structure the stack cannot make honest; (b) gives back what D-569 bought.

**Decided** 2026-12-14 (Niklas: "Yes. Signing off. They look good."). Holds as recommended: (a), each remainder fixed where it belongs (the router, WP-2.98's retaining walls, the profile's bridges and WP-2.96 to WP-2.97's seams).

### D-572 · 2026-12-14 · holds · The organic shoulders' figures, and the mouths' cones left plain

**Question.** D-492 and P-042 give the organic shapes in ranges (radii 1.5 to 4 m, runs ±25% over 40 to 80 m, a warp of 1 to 3 m over 10 to 25 m, the formation's edge ±0.3 m). Which figures, which form, and on which operators?

**What the code does** (WP-2.94a, `edits/organic.ts`, `ORGANIC`). On every road corridor, from its link's draw (D-573): the toe's smooth max 2.5 m and the crest's smooth min 2 m of height, each eased toward twice the bank's height there (2hk / (2h + k), so the rounding never reaches halfway to the road and the radius is smooth in the offset; a plain `min` made a kink, measured as sharp as the plain bank); the formation's own corner rounded over 1 m (x²/2r); the runs lengthened by 0 to 25%, wavelength 40 to 80 m drawn per link; the outline pushed out by 0 to 1–3 m (the warp drawn per link), wavelength 10 to 25 m drawn per link, eased in over three times the warp from the edge; the edge widened by 0 to 0.3 m over 12 m, never narrowed (P-042's ±0.3 m would bury the road ribbon's edge where it narrows). **Every variation is one-sided, so no bank is steeper than its run**: the first build varied the runs ±25% and warped the outline both ways (a bank up to twice its run's slope), and the edits report counted more spikes on every seed checked (seed 1983 480 → 567, 529 at portals; more in 107 of 257 windows, fewer in 65; steep faces at level 12 missed 18,709 → 40,618 m², `tools/out/wp294/first/`), the steeper banks sharpening the creases where they meet the ground or another bank past D-512's floor. P-042's "steeper where it turns a spur" is given up for that; the variation still reads along the road. The waves are two octaves (0.65 and 0.35, the second at 0.37 of the wavelength) of a triangle eased by t(3 − t²)/2, no `sin`, so the twins agree in float32 (GPU test: 1.95 mm at levels 9 to 12). The reach grows by the runs' share of the bank, the edge, the warp, half the corner and the toe's run, so the falloff never truncates a bank. A mouth's cone keeps its plain banks: its face, the cutting box and the gaps the report measures are fitted to them until WP-2.96's seams.

**Cost** (`tools/edits.cost.preview.ts`, back to back, lavapipe, on the first build, whose arithmetic and reach the one-sided build keeps): edited tiles on the GPU 453 → 535, 457 → 657, 398 → 569 and 509 → 677 ms on seeds 1983, 4, 27 and 7 (+18 to +44%; without edits unchanged), in the CPU twin 17.9 → 20.0, 19.2 → 22.4, 16.1 → 18.7 and 19.8 → 23.2 s (+12 to +17%): the wider reach brings more segments into the walk, and every candidate's target evaluates five waves.

**Measured** (the edits report on the four seeds, the CPU twin, WP-2.93a's records; before `tools/out/wp293b/after/edits/`, after `tools/out/wp294/after/edits/`). No channel raised, no bore breached, the worst stretches off the design unchanged (one 0.08 m more on seed 7), the stretches more than 1 m off longer by 2 to 87 m a seed and kind (of 34 to 3,354 m). The spikes 480 → 485, 346 → 320, 66 → 74 and 283 → 290 on seeds 1983, 4, 27 and 7; away from the portals 36 → 23, 31 → 27, 16 → 24 and 28 → 25 (111 → 99 in all). The steps 0 → 1, 0 → 8, 0 → 1 and 64 → 129 (worst 0.43 → 0.72 m): all but one at portals where a road's organic bank meets a mouth's plain cone (seed 7's link 714, the 64 before it already there; seed 4's `portal46` and `portal47`; seed 1983's `portal229`), and one on seed 27's `gorge2` (link 693, 3.11206, 140.11502), a crease the plain build has in the same place (4.2 m over a meter across it), where the deeper organic cut (its runs lengthened, the ground 15 m lower beside it) meets another corridor's bank and sharpens it to 0.40 m over a centimeter. The edited ground past the rock slope whose level-12 vertices do not carry it (drawn as soil, `steepMissed`) 18,709 → 50,696, 19,994 → 57,447, 6,956 → 23,445 and 16,108 → 37,788 m², over a steep area 13 to 24% larger: the warp and the rounded crests and toes leave narrow steep bands between gentler ground that the vertices step over (the material by the edits' own slope belongs to WP-2.95). In the renders (`tools/out/wp294/sheet.png`) the crests and toes read rounded and the banks' outlines wander; on a wide fill (seed 1983 `junction1`) the waves show too plainly, soil and grass in stripes down the slope every 15 to 20 m where the varying slope crosses the cover's threshold, with a dark jagged band along the toe. So WP-2.94a's _done when_ (steps and spikes no more than before) holds away from the portals but for `gorge2`, and not at them.

**Options.** (a) As built (one-sided). (f) The organic shape faded to plain over the last 30 m of a road before a mouth's cone (a station ramp in the record, as the bores' holds have), so a portal's seams meet the banks they were fitted to: the portals' steps and spikes back to WP-2.93b's, at one more record word and a ramp per corridor end. (b) Two-sided as P-042 writes it, with the crease floor raised to the steepest bank's (the check then misses real spikes). (c) The same with the reach not grown (the catch's 20 m, D-519, holds a bank off the ground anyway): cheaper, the toes of the deepest banks cut short by the falloff's fade. (d) Radii doubled (P-042's 4 m for soil): softer, the banks wider still. (e) The waves' wavelengths longer (warp 20 to 40 m): fewer of the levels 9 and 10 miss (D-574), and the stripes on a wide fill fewer and broader.

**Recommendation.** (a) with (f) before WP-2.94b, so its spike check starts from WP-2.93b's portals; `gorge2`'s crease to WP-2.96's seams; (e) if the stripes on the fills read as wrong on the G14; the cost brought back in D-566's CPU runs and a cached nearest point per segment (D-518's follow-up); the rock-specific radii and runs come with WP-2.95.

**Decided** 2026-12-14 (Niklas: "I am signing off on this." and "I like the 30m at the mouths."). Holds: (a) as built, one-sided, with (f) the organic shape faded to plain over the last 30 m before a mouth's cone, built first in WP-2.94b before its settle pass; the rest as recommended.

### D-573 · 2026-12-14 · holds · A road's age: the draw per link and what it does

**Question.** D-508 has a road's age from its class and a seeded draw until the history exists. Which ranges, drawn how, and what does age change before the settle pass (WP-2.94b) and the vegetation (WP-2.95)?

**What the code does** (WP-2.94a). `roadOrganic(seed, link, priority)` draws from `rng(seed, 'edits').fork('age').fork(link)` the age, the three waves' phases and the runs' and warp's wavelengths and the warp; the age by the corridor's class: main roads 0.5 to 1, local roads 0.3 to 0.9, mountain roads 0.2 to 0.8, tracks, footpaths and trails 0 to 1 ("great roads old, tracks of any age"). Age widens the radii by 1 + 2 · age (P-042) and lengthens both runs by 1 + 0.4 · age (P-042's "lowers the shoulder's slope toward the cover's repose", before the cover's repose is known: 1 : 1.5 fill becomes at most 1 : 2.1). `alignmentCorridors` takes the world's seed for the draw (a null seed keeps the plain banks, as the tests of other things use). Nothing is stored: the draw is made at load.

**Options.** (a) As built. (b) The age per corridor run rather than per link (a link's pieces of different classes age apart). (c) Runs lengthened toward the cover's repose from the lithology (WP-2.95's table) now.

**Recommendation.** (a); (c) with WP-2.95, which brings the rock and cover per bank.

**Decided** 2026-12-14 (Niklas: "I am signing off on this."). Holds as recommended: (a), with (c) in WP-2.95.

### D-574 · 2026-12-14 · holds · The earthworks' shiver: the morph's move on edited ground

**Question** (Niklas, 2026-12-14, the known gap). Cuts, fills and banks move subtly up and down as the camera moves and turns. Why, and what fixes it?

**Diagnosis.** The CDLOD morph (`lodCut.ts`): a leaf of level L draws mix(parent, own, μ), and μ follows its parent's screen-space error from 2 to 4 pixels. The error is `reliefError`, the larger of 0.05 × the vertex spacing and a twentieth of the data's own error (D-144) — the unedited data's: the edits are not in it. So the morph is placed for ground that moves a twentieth of a spacing, and on the earthworks it moves several spacings' worth of their creases. Measured (`tools/editsMorph.preview.ts`, seed 1983, the CPU twin's |drawn(L) − drawn(L − 1)| at fixed places on a 1 m raster round four sites, where the edits move the ground): at level 12 the edited ground's 95th percentile moves 0.69 to 2.95 m (natural ground beside it 0.04 to 0.30 m; the assumed error 0.15 m), at level 11 1.6 to 6.7 m (0.15 to 1.2; 0.3), at level 10 2.8 to 11.2 m (0.6 to 3.9; 0.6), at most 15 to 21 m on `switchback0`'s legs. A move 5 to 20 times the assumed error spreads over the same 2 to 4 pixels of error growth, so the banks visibly rise and sink as the distance changes. Turning adds to it: a node out of view counts half its error (`OFFSCREEN_SSE`), so leaves at the screen's edges change their morph targets as the view turns and morph at 3 per second. Float32 is not it (the GPU and CPU twins agree within 2 mm, and a shared vertex has the same bits from every tile), nor the normals alone (they follow the heights' morph).

**WP-2.94a's effect.** A little better, not a fix: the 95th percentiles at levels 10 to 12 fall by up to 24% (`switchback0` 2.95 → 2.38 m at level 12, 6.67 → 5.09 at level 11; `gorge0` 1.73 → 1.31 at level 11; `junction0` about the same; `junction621` 2.48 → 2.55 at level 11, the one rise), as the rounded toes, crests and corners leave less for the parent's chords to miss; the edited area grows by 28 to 43%, so more ground morphs at all (`tools/out/wp294/{before,after}/edits-morph-1983-*.md`).

**Options.** (a) The edits' error in the node error: the detail kernel already computes each vertex's own and parent height; it reduces the largest move over the tile's edited vertices into the tile's summary, and the selection takes the larger of it (scaled) and the data's, so an edited tile refines until its morph moves a few pixels. Costs more tiles near roads (to be measured on the bench paths). (b) A fixed floor for tiles with edit pieces (e.g. half the spacing): simpler, coarser, refines tiles whose edits are flat. (c) The morph's target ignores the off-screen factor for leaves within the view's margin (the turning part only). (d) Leave it to WP-2.97's stitched patches: they replace the morph only at the openings.

**Recommendation.** (a) with (c), in a small package before WP-2.97, judged by `tools/editsMorph.preview.ts` (the move over the error it is placed for) and the bench paths' cost.

**Decided** 2026-12-14 (Niklas: "We tackle the shiver sometime later; it still happens."). Holds as the diagnosis; the fix, (a) with (c), is deferred to a later package, not yet scheduled; the known gap stays open.

### D-575 · 2026-12-14 · holds · WP-2.94 split, and where the spike check's portals belong

**Question.** WP-2.94 asks for the analytic shapes, the settle pass on the GPU with baked residual pages, and the spike check at zero on the four seeds. Is it one package, and can the settle pass reach zero spikes?

**What was done.** Split before it started (the build order): WP-2.94a the analytic shapes and the age (no page, nothing stored), WP-2.94b the settle pass, the pages, the stack stored with them (D-521) and the version bump. The spikes the report counts are mostly at portals (seed 1983: 444 of 480 before WP-2.94a), where the cutting box's slits and the mouths' cones meet the ground; the settle pass holds the formation and the cones, so it cannot remove them.

**Options.** (a) WP-2.94b's spike check at zero away from the portals, the portals' to WP-2.96 and WP-2.97 (seams from the final surface, the box retired). (b) Zero everywhere in WP-2.94b, which then reaches into the portals' seams.

**Recommendation.** (a).

**Decided** 2026-12-14 (Niklas: "I am signing off on this."). Holds as recommended: (a).

## Decisions on WP-2.94b, the settle pass and the edit pages

### D-576 · 2026-12-14 · holds · The fade before a mouth: where the bank is plain, and what fades

**Question.** D-572 (f) fades a road's organic shape to the plain bank over the last 30 m before a mouth's cone. Where does the plain stretch begin, and what fades with the shape: the age's longer runs (D-573), the reach the shape grew?

**What the code does** (WP-2.94b part 1, `edits/organic.ts`'s `shapeAmount`). The road corridor a cone continues (the cone's apex its first point, a road leaving a tunnel, or its last, a road entering one; all 230 cones of seed 1983 and 190 of seed 7 are found) carries the stations to which and from which its shape is plain: the cone's length plus its reach, so the cone's footprint past its free end is covered; the shape comes back by a smoothstep over the next 30 m. Every variation (the edge, the warp, the corner, the runs' waves, the crest's and the toe's radii) and the age's run factor scale by that amount, so where it is 0 the bank is WP-2.93b's plain bank exactly (its reach still the grown one); where two cones cover a short road it is plain throughout. The reach keeps its growth. Four record words more, 16 in all.

**Measured** (the edits report on the four seeds, `tools/out/wp294b/fade/edits/`, against WP-2.93b's and WP-2.94a's). Seed 1983's step at `portal229` is gone (1 → 0); the slits along the cutting boxes at level 12 and the steep faces drawn as soil come back near WP-2.93b's (seed 1983: slits 4,705 → 3,459 → 4,625 m, soil 18,709 → 50,696 → 25,708 m²). The portals' steps and spikes do not return to WP-2.93b's: steps 0 → 8 → 8 on seed 4, 64 → 129 → 123 on seed 7; spikes at portals 444 → 462 → 463, 315 → 293 → 294, 50 → 50 → 47 and 255 → 265 → 294. Seed 4's steps stand 10 m from `portal46`'s face, in the plain stretch, where another leg's grown reach (link 17's road 60, its free end 83 m off) reaches the cone; seed 7's on link 714 are two legs' banks meeting 57 to 60 m off the road, one of them organic at full strength. The windows reach 70 m from the face, past the fade, so their spikes follow the organic banks beyond it.

**Options.** (a) As built. (b) Plain from the cone's end only (the fade over the cone's reach past its end). (c) The shape's variations alone, the age's runs kept (a step where the aged road meets the cone's runs, as WP-2.94a had). (d) The reach's growth faded too: tried, by the medial blend's mean station, and it stepped where a spline's branches blend (the mean station moves 1.5 m in a centimeter): 515, 217 and 281 steps on seeds 1983, 4 and 7 (`tools/out/wp294b/fade/reach-edits/`); taken out. Faded by the nearest station instead it would step at the medial lines. (e) A longer plain stretch (to the window's 70 m).

**Recommendation.** (a); the remaining steps at seed 4's `portal46` and seed 7's link 714 are legs meeting in plan, the router's (D-571 (1)), and the portals' spikes WP-2.96's and WP-2.97's (D-575).

**Decided** 2026-12-14 (Niklas: "Signed off. Let's proceed. I am going with your recommendations."). Holds as recommended: (a).

### D-577 · 2026-12-14 · holds · The rest of WP-2.94b in parts

**Question.** The rest of WP-2.94b is the settle pass on the GPU, the residual pages read by three twins, the stack and pages stored with the world, and a version bump. Is it one sitting, and can it be built as written?

**What was found** (WP-2.93a's alignment records; `tools/settle.preview.ts`). Earthworks deeper than 1 m run 6,456 to 7,818 km a world (of 17,868 to 22,915 km of road on the four seeds); a 1 m raster round them, the formation and 10 m included, is 278 to 325 km², 135 to 156 km² of banks alone. Dense at a byte a cell the banks alone are 135 to 156 MB, against D-500's 40 MB for everything an edit bakes. The stack costs about 5 μs a vertex on lavapipe through the detail kernel (`tools/edits.cost.preview.ts`, about 20 ms a level-12 tile with edits), so evaluating it once on 300 million cells takes about 25 minutes on lavapipe and, on a GPU 50 to 100 times faster, 15 to 30 s, before the iterations and their halos: over P-042's 8 s. The work itself is a new GPU stage over the world, a sparse page format, three readers, the world cache's stack and pages and the app's build stage.

**Options.** (a) Parts within WP-2.94b's block, each handed over alone: (1) the fade (built); (2) the settle pass's figures and its CPU reference, studied (built as a study); (3) the GPU pass and the pages read by the detail kernel, its CPU twin and `HeightService`, built at load; (4) the stack and pages stored with the world (D-521), the version bump, the app's build stage. (b) Parts 3 and 4 together, as the block writes them. (c) Parts 3 and 4 as new work packages (ids to reserve).

**Recommendation.** (a), parts 3 and 4 after D-578 and D-579.

**Decided** 2026-12-14 (Niklas: "Signed off. Let's proceed. I am going with your recommendations."). Holds as recommended: (a), parts 3 and 4 within WP-2.94b, each handed over alone.

### D-578 · 2026-12-14 · holds · The settle pass's figures, and the pages' budget

**Question.** P-042: 20 iterations of thermal settling to the material's repose and 5 of diffusion on fresh fill, on a 1 m raster round every earthwork deeper than 1 m, the formation and the channels held, stored as int8 decimeters within D-500's 40 MB and at most 8 s a world. Which repose before WP-2.95 gives each bank its rock, where does the pass stop, and how do the pages fit?

**What the study does** (`tools/settle.preview.ts`, the CPU twin, 27 and 28 windows of 140 m round the benchmark sites that are not portals on seeds 1983 and 7; `tools/out/wp294b/settle/`). One repose for every bank, 1 : 1.5; the free cells those within 10 m of an earthwork deeper than 1 m that the edits moved by more than 5 cm (widened by 2 m), less the formation (the stack's cover over 0.99), the protected channels and the openings; Jacobi thermal steps over eight neighbors, only between free cells, a quarter of the largest excess moved and shared by the excess; diffusion κ = 0.2 on fresh fill. About half the free cells carry a non-zero decimeter (0.51 and 0.49; the cut banks at 1 : 1 all settle toward 1 : 1.5), the worst residual 15 and 24 m where legs meet (`switchback0`, past int8's 12.7 m), so 16 × 16 blocks hold 1.26 to 1.28 bytes a m² of free ground: 186 and 170 MB a world. Settled to the held cells' edge, the spikes rise (23 → 42 and 25 → 62 over the windows): the pass makes a crease where it stops. Eased in over 6 m from the held cells (`RAMP=6`) they fall (23 → 15, 25 → 20), the worst residual 7.6 and 13.4 m, the pages 183 and 168 MB.

**Options.** (a) As studied, eased over 6 m, with D-500's budget raised to about 200 MB a world. (b) The repose from each bank's own run until WP-2.95 (only the creases, the corners and the waves settle; far sparser pages, a smaller cost, the cut banks staying 1 : 1). (c) A 2 m raster (a quarter of the cells, the cost and the pages; finer creases unsettled). (d) The pages compressed in storage (the residual is smooth: a delta and a run-length code, or a 4-bit step where it is small), keeping 1 m. (e) The settle pass dropped for the organic shapes already built (WP-2.94a), the softness of an old road left to WP-2.95's cover.

**Recommendation.** (b) with (d): the pass settles what the analytic shapes leave sharp and moves no bank off its design run until WP-2.95 knows its rock; measured again with the study before part 3 is built, the time judged on the G14.

**Decided** 2026-12-14 (Niklas: "Signed off. Let's proceed. I am going with your recommendations."). Holds as recommended: (b) with (d), measured again with the study before part 3 is built; the time judged on the G14; D-500's budget revisited with the compressed figures.

### D-579 · 2026-12-14 · holds · A GPU bake and the same world on every machine

**Question.** Rule 5: the same seed gives the same world on every machine. The settle pass runs on the GPU and is stored as int8 decimeters; float32 arithmetic differs between adapters (fused multiply-adds, the order of the operations), and a residual near half a decimeter can round either way.

**Options.** (a) Accept a decimeter's difference at a cell between machines (the world is stored where it was baked, and no world is shared between machines yet). (b) The pass in fixed point (heights in millimeters as i32, the transfers in integers), its input the stack's heights rounded to the millimeter: the same bits wherever the inputs agree, which the GPU twin's own heights (within 2 mm of the CPU's) still do not guarantee. (c) The pass on the CPU in the worker pool: exact, far over 8 s at 1 m.

**Recommendation.** (a) until worlds are shared, recorded in `docs/world-design.md` as the one place a world's stored ground may differ between machines; (b) if a shared world comes.

**Decided** 2026-12-14 (Niklas: "Signed off. Let's proceed. I am going with your recommendations."). Holds as recommended: (a) until worlds are shared, recorded in `docs/world-design.md`; (b) if a shared world comes.

### D-580 · 2026-12-14 · holds · The settle pass's time at load

**Question.** D-577 (a) builds part 3's settle pass on the GPU at load, at most 8 s a world by the lavapipe extrapolation (P-042). As built it takes several times that. What does the world pay, and where?

**What was measured** (`tools/settleBake.preview.ts`, `tools/edits.report.preview.ts`; WP-2.93a's records; lavapipe on this machine's CPU, shared with the other runs). The bank blocks (`settleBlocks`, every block within a bank's longest run of a stretch deeper than 1 m) are 2.74 to 2.77 million a world, 701 to 709 km². Only about two thirds of them hold a free node and a quarter keep a page (the random sample of 300 blocks on each seed). With their halo, the candidate blocks of 3 rings and the blocks touching them, a world evaluates 4.45 million blocks, 1.14 billion nodes. On lavapipe the pass costs 0.48 to 0.61 ms a block evaluated (the edits reports' bakes round their windows on the four seeds), nearly all on the GPU: the input pass (the detail kernel's surface and edits at every node) and the 20 + 5 + 7 steps. Seed 1983's whole pass is 2,100 to 2,700 s on lavapipe. On a GPU 50 to 100 times lavapipe (D-577's figure; the glide's 1.2 to 1.9 s on lavapipe against 27.9 ms on the G14 is 45 to 70 times) that is **about 21 to 54 s a world**, against 8 s. The CPU's share (the patches and the edits packed per level-8 tile) is about 4% on top (1.5 of 37 s round the edits report's windows). The pages are within D-500's budget: 24 to 35 MB coded a world (below).

**Options.** (a) Pay it at load until part 4 stores the pages with the world: once per world on the generating machine, then read from the cache (D-521), as the alignment is. The app bakes today before the terrain shows (`?settle=0` leaves it out). (b) Bake progressively round the camera after the world shows: the blocks within a few kilometers first, the rest in the background, the tiles rebuilt as their blocks arrive. Load pays nothing; a bank far off stays sharp until it settles. (c) Cut the work: the bank blocks from each link's own half-width and depth rather than the widest (the selection reaches about twice the banks the pass frees), and a coarse first look that drops a block whose 3 m vertices the edits move by less than 5 cm. About 2 to 3 times less, still over 8 s. (d) Fewer iterations or a 2 m raster: a quarter of the nodes, coarser creases. (e) The 8 s measured on the G14 itself before any of these: the extrapolation's factor is the least certain number here.

**Recommendation.** (e) first: Niklas loads seed 1983 on the G14 (the console's `Settle:` line gives the time). If it is over 8 s, (a) with (c): store the pages in part 4 so the pass runs once per world, and make it cheaper there. (b) only if a load-time pass must stay.

**Decided** 2026-12-14 (Niklas, on the G14: seed 1983 settled 2,728,589 bank blocks in 12,218 patches, 24.5 MB coded, in 128.8 s of a 147.9 s load; "I am happy to go with your recommendation and then proceed."). (e) measured: 129 s, sixteen times the 8 s budget. The pass is off by default in the app (`?settle=1` runs it); the tools keep it on (`SETTLE=0` leaves it out). Part 4, the pages stored with the world, is parked until WP-2.95 brings the rock, when the settle pass is judged again with options (b) to (d).

### D-556 · 2026-12-12 · holds · The forest lattices: spacing, jitter, one lattice over the face

**Question** (P-041, WP-2.107; Niklas, 2026-12-12: the forest floors must be navigable once the trees block — fewer trees, not only fewer trunks). How far apart do the trunks stand, and what guarantees a lane between them?

**Decided.** The crown lattice widens from 8 m to **11 m** (the study's pick among 10, 11 and 12: at 12 m the floor render showed the overhead canopy at its limit, at 10 m the least walking for the look change), its jitter bounded to the **middle half of the cell** (25–75%, was 15–85%), and the lattice made **global**: each part places the cells whose indices round into its span, face-wide, so one lattice runs over the whole planet and the seams between parts and tiles are invisible to it — the per-part lattice halved the guarantee at every seam (measured pairs of 1.9–2.1 m that the jitter bound forbids inside a part). The open-land and fringe lattice keeps its 18 m but its jitter is bounded to the **middle 80%** (10–90%, was the whole cell: adjacent open trees could touch — the study's 0.4 m pairs at the forest's edge). And an open-land tree, grove members included, keeps **`CROWN_CLEARANCE` = 3 m** (nominal) from any place the crown lattice may put one, gated to near-forest ground (the site's cover within 0.25 of the threshold), so open country keeps its trees: the two lattices are independent, and without it a fringe or glade-rim tree could stand in the "hole" between crown sites.

**Measured** (`tools/forestFloors.preview.ts`, seed 1983, five spots: the walk path's two keys, the forest views' floor, edge and vista; the window's 0.503 km²): trees a walker must pass — every tall tree, since within the mesh band each draws its trunk (D-283) — fall 47% in closed forest (the floor view's window 19,634 → 10,311 per km²; the walk's forest stretch 4,838 → 2,548), the least gap between neighbors rises from 0.4–1.8 m to **4.2–5.2 m** across the spots (median 7.2–8.0 m, was ~5). The cube face's warp compresses or stretches the realized spacing by up to a factor of 1.4 either way (the floor view stands by a face seam); the guarantee is stated in the lattice's nominal meters. Groves, road rows, the river gallery and hedges stand unchanged: deliberate clusters and lines, D-557 records their floors.

### D-557 · 2026-12-12 · holds · The collision floor WP-2.33 builds on

**Question.** What blocks the walker once collision classes land (WP-2.33), and what space is guaranteed between the blockers?

**Decided.** Within the mesh band (0–200 m, dithered 170–230 m) **every tree draws whole, trunk and crown** (D-283) — every tall tree is a blocker, whatever its placement's variant (the crown-only variant draws only when the impostors are off); shrubs are the step class. The space between blockers, measured by the study (D-556):

- **The lattices the walker crosses** — the crown lattice's trunks never stand closer than half of 11 m, 5.5 m nominal (realized 4.2–5.2 m across the study's spots); the open lattice's trees never closer than a fifth of 18 m, 3.6 m nominal; an open tree never closer than `CROWN_CLEARANCE`, 3 m nominal, to a place the crown lattice may put one. The guarantees hold within a cube face: at the twelve face seams two faces' lattices meet, and a rare close pair there is the groves' cousin.
- **Deliberate clusters and lines, walked around or along** — groves gather up to four trees 4–9 m round a host and a clump's members may pinch to about 1.5 m; road rows stand 11 m apart with 8% gaps; the river gallery stands 7 m apart along the bank in rows 7 m out; hedges are shrub walls about 3 m tall with a tree every 35–40 m; landmarks stand alone.
- **Radii** — the kit's trunks are 0.45–0.75 m in radius (birch the thinner, firs 0.5 at the top and 0.75 at the flared foot); the walker's radius is WP-2.33's to set. A 3 m nominal gap leaves about 1.5 m clear at the worst warp; the lattice's 5.5 m leaves lanes of about 4 m.
- **The tiers** — impostors (about 170 m–2.6 km, crests to 5 km) are one quad per tree from the whole models' baked views: a picture of a trunk, nothing to collide with; the canopy shell (2–12 km) is the terrain lifted by the canopy height. A tree is always a mesh tree before it is close enough to block, so the collision records near the walker read the mesh band's placements alone.

**Amended** 2026-12-14 (WP-2.109, D-567): the road rows are gone — trees no longer plant along roads at all, the avenue look to return later as a settlement feature if wanted — so the deliberate clusters and lines are the groves, the river gallery, the hedges and the landmarks; the lattices' guarantees stand as measured.

### D-558 · 2026-12-13 · holds · The forest's density is runtime-tunable

**Question** (Niklas, 2026-12-13, reviewing WP-2.107: "I am not 100% sure about the new density… is there any way to be able to tune this freely in some parameter rather than strictly like this?"). Does the crown lattice stay a fixed 11 m, and what does tuning look like?

**Recommendation.** Keep 11 m as the default and make the placement tunable at runtime: the lattices ride `MeshOptions` (`crownSpacing`, `openSpacing`; the constants are the defaults), the forest layer holds the live values (`setSpacing` drops the placed trees, which replant deterministically from their seeded streams as the tiles rebuild), and the app exposes them as the debug panel's _Crown lattice_ and _Open lattice_ sliders (under _Terrain tiles_) and the `?crowns=` and `?open=` URL switches. The walkability guarantee is parametric — with the jitter held to the middle half of a cell, adjacent trunks never stand closer than half the lattice, whatever the lattice is — so any value keeps the lanes; the study sweeps counts and gaps for any setting offline (`tools/forestFloors.preview.ts`, `CROWNS=`/`OPEN=`).

**Decided** 2026-12-13 (Niklas, from a walk: "This looks great. We keep the current default and the tunable parameter for later."). Holds as recommended: the knob ships — the debug panel's sliders and the URL switches — and 11 m stays the default.

### D-559 · 2026-12-13 · holds · The valley rule reads the floor; the tree line takes the wind's shelter and thins subalpine

**Decision** (WP-2.108, P-044; Niklas's WP-2.60 review saw high valleys bare under wooded slopes). Three changes to the mountain forest, `GENERATOR_VERSION` 27 → 28 (the stored forest map changes; cached worlds regenerate):

1. **The gate reads the floor** (`forestMaps`, `src/world/forest.ts`). D-302's valley rule asked its warmth question of the cell's representative ground, so a straddling cell — steep walls round a narrow floor, the mean ground over the line, the floor well under it — stayed bare where the woods belong. The gate's warmth and the taiga/temperate split now read the floor's Earth-like elevation, `earthElevation(Math.min(floor, height), floor, reliefScale)`: a cell fires when its floor's warmest month clears the line's 10 °C, and takes taiga or temperate forest by the floor's annual mean (`VALLEY_TAIGA_ANNUAL`, 5 °C). The moor's warmth guard stays at the representative ground, so mild moors keep their own base wherever their floors lie.
2. **The wind's shelter in the flank shift** (`TREE_LINE.wind`, `treeLineShelter` and `treeLineShift` in `src/world/snowLine.ts`; the tile kernel reads the prevailing wind as word 4 of the stride-5 `gMaterial`, f16 halves, at the jittered cell, so no new binding, and zero words give today's line). On a mountain's flanks — the same slope and uplift ramps and floor compression as the sun's exposure (D-371) — the line stands up to 240 m higher on the lee flank, which the prevailing wind crosses over and descends, the range's inner sheltered country, and up to 240 m lower on the windward flank, whose trees the wind batters and whose snow lies late. It grows with the wind over 0.15 to 0.7 of the climate field's relative scale (`prevailingWind`'s belts run 0.5 to 1, the calms between them near 0 — the field is relative, not m/s).
3. **The subalpine thinning** (`TREE_LINE.thinning`, 250 m). Below the line the forest no longer holds its full base to the 90 m band and stops dead: on a flank the kernel's below-side cut widens (`tlBelow = mix(treelineBand, 250, tlShape)` in `tileSynth.ts`), so the woods open over some 250 m — parkland, scattered stands — into the krummholz band at the line.

**Measured** (`tools/mountainForest.preview.ts`, seed 1983; the study gained the straddle split, the shelter's lee/windward pairing and the wind lookups, and reports the median |move| of the line since a signed median cancels across a flank; its JSON key is `relativeSpeed`). The valley rule fires on 13,237 of 75,346 alpine and tundra cells (was 3,165). The Stinta: 604 of its 638 alpine and tundra cells fire (was 24), and all 580 of its line-straddling cells — mean ground 200 m or more over the line, floor 400 m or more under — carry woods; none stays bare. The shelter's extremes reach the full ±240 m on every major range; the median |move| across the studied ranges is 14–26 m (the Stinta's wind is 0.43 toward −129°; the ranges' relative speeds run 0.07 to 0.75). The straddlers that stay bare on other ranges — 80 on the Waward, 56 on the Drekeist, 29 on the Run — are the warmth gate's honest refusals, polar ranges whose floors never reach the line's summer and mild moors the guard keeps, not a threshold artifact: the gate assigns 0.75 and 0.85, past the study's 150-of-255 fired line.

**Why.** D-302's first straddle test fired 3,670 peak cells whose fine ground never dropped under their own line, and the literal rule lost the moors; the line-height gate kept the rule to the height class's work but read the wrong ground. With the floor as the gate's ground, the fired cells are the ones whose floors can hold woods, and the fine ground follows the floor down: the benchmark valley (`tools/valleyViews.preview.ts`, `VIEWS=valley`, seed 1983 at 43.38° N, 154.94° W) frames an open playa floor at 1,339 m whose wall rises 1,712 m within 2.5 km to a line the woods climb to, the display floor 1,836 m under the cell's line. The frames render at the valley's hemispheric summer (day 163 — the epoch's day is the southern main continent's summer), and the before frames draw from `main` at the same poses by `VIEWS=cam`. Boundary note, for a separate decision: `src/world/weather/model.ts` still reads the prevailing-wind field as m/s in its calm and dust gates, as it has since its build, so with values of about 0.4 those gates barely engage; scaling the field up would break the moisture advection's upwind step, which uses the magnitudes. Tests in `tests/forest.test.ts` (the floor gate) and `tests/snowLine.test.ts` (the shelter twins).

**Amended** 2026-12-14 (Niklas's fly-through review): the wind-protected woods stood on bright alpine ground. The forest floor's cover shares `forestCoverNode` with the canopy shell, and its steep cut (D-297, slopes 0.5 to 1.0 m/m, which keeps the sheet off the cliffs) emptied the cover on exactly the flanks the new woods stand on — the litter and its shade never reached them, and they read as dark crowns over open country. The floor's cover now drops the steep cut (`forestCoverNode`'s `steepCut`, `landShading.ts`; D-343 amended): the litter follows the map's density wherever the trees stand, and the kernel's own forest-slope cut (0.7 to 1.05) keeps true cliffs bare; the shell's drape and the stands' grove structure keep D-297's opening unchanged. The flanks' older woods take the floor too, so a mountain's forests read as one thing. Measured on the benchmark wall (the ray from the valley floor at 15°: the foot belt at 1.0 to 1.6 km stands at bake density 0.66 to 1.00 on ground of slope about 0.8, inside the floor's 1.5 km): before the fix the floor's canopy never closed anywhere on the flank — with the floor's paint off the frame did not change — after it the ground under the woods takes the litter and the shade, and the groves' gaps keep the open ground's own color.

## Decisions on WP-2.109, the lowland forest pattern

Niklas, 2026-12-13, at WP-2.108's sign-off: the road tree rows go entirely (the avenue look may return later as a settlement feature if wanted), and the river corridors' `fertile` gate generalizes into a grove-likelihood gradient in every marginal biome, woods rising with nourishment from the riparian belt outward (amending D-303). D-567 and D-568 hold.

### D-567 · 2026-12-14 · holds · No trees along the roads

**Decision** (WP-2.109, from the WP-2.108 session). The forest layer's road rows are removed entirely, not retuned: the `ROW_*` constants and the run-and-share placement are gone from `src/render/world/forest/forestLayer.ts`, and with them the `TreeContext`'s road stretches (the river gallery, the hedges and the landmarks stand unchanged; roads still clear the trees that stand near them, as before). `RoadStretch` in `src/render/world/infra/infraScene.ts` shrinks to its ends, its class and the road's index, and the preview's road view becomes `roadopen`, a rural road through open country, still chosen by the removed rule's road hash so its frames pair with the avenue's. WP-2.18's impostor scope drops its rows with them. The avenue look — poplars along a road — may return later as a settlement feature, placed by the settlement generator rather than the world's forest.

**Why.** The rows were the last of the earlier project's roadside planting, read as a modern feature rather than a fantasy one; the marginal country's woods now come from the world itself — hedgerows on fields, galleries along water — and a road's edges stay open. This also simplifies the collision floor WP-2.33 builds on (D-557 amended): its deliberate clusters and lines are the groves, the river gallery, the hedges and the landmarks.

**Measured** 2026-12-14 (seed 1983, the road pair in `tools/out/wp2109/`, poses frozen in `riparian-views.json`): the pose stands 80 m over a class-1 road at the middle of run 37, chosen by the removed rule's own road hash with the neighboring runs passing too — so the before frame is certain to carry the avenue, which the old `roadrow` view's run-0 finder could not guarantee (it could frame a bare run of a rowed road). Before: a row of trees runs down the road's edge the length of the frame. After: the same road bare for its whole visible length — the map's own wood to the left, the scattered shrubs, the road's surface and course untouched; only the planted rows are gone. The rows' worth, counted for seed 1983 from the removed rule and the graph: 19,747 km of road (5,337 main, 14,410 local; the tracks never carried rows), the run hash rowing 20% of the main roads' and 30% of the local roads' 500-m runs, on one side or both — 1.5 sides in expectation — a tree every 11 m with the 8% lane-gap skips: about 0.68 million trees, and only on open verges, the canopy gate having kept them out of the woods; for scale, one fully wooded level-6 tile (about 150 km² at the crown lattice's 11 m) holds about twice as many.

### D-568 · 2026-12-14 · holds · The grove-likelihood gradient: riverside woods in every marginal biome

**Decision** (WP-2.109, amending D-303). In the tile kernel's cover stage (`tileSynth.ts`), the riparian groves were a corridor rule: the dry gate (aridity, or a savanna, grassland or shrubland cell) and `fertile > 0.5`, the inner half of the green belt, with the amplitude held to `smoothstep(0.6, 1, fertile)` — so woods stood only along the dry country's rivers, and only in the corridor's core. The grove likelihood is now a gradient, and in every marginal biome: `marginal` is the dry gate plus wetland, moorland, tundra and alpine (the tree line's cut keeps the tundra and the high ground bare, as before), and the woods rise with nourishment — `0.6 × groves × smoothstep(0.05, 0.9, fertile)` — from the bank out to the green belt's edge, so the gallery thins through the belt's outer quarter instead of stopping at its inner half, and the wetlands' and moors' streams carry woods where before only the dry country's did. The grove noise (clumps of about 450 m), the river's own cover thinning, the tree line's hoisted cut and the lakes stay as D-303 built them, and the corridor's green paint is unchanged. `GENERATOR_VERSION` 29: no stored map changes — the tiles synthesize the woods on demand, and a saved world keeps its record.

**Why.** A corridor is a map's line, not a landscape: nourishment spreads out from a river and fades, and the woods that follow it should fade too — sparse copses at the belt's edge, closed groves at the bank — in every biome where the woods are marginal, not as one dry country's privilege.

**Measured** 2026-12-14 (`tools/riparianGroves.preview.ts`, seed 1983, three rivers per biome, the baked density in bands out from the bank, run on `main` and on the branch over the same world — generator 29 changes no stored map — with the scene poses frozen once and drawn by both checkouts). The dry country's corridor keeps its core: savanna, grassland, shrubland and the deserts read the same densities at 10–100 m, where the old `smoothstep(0.6, 1, fertile)` and the new `smoothstep(0.05, 0.9, fertile)` both hold full amplitude, and the belt's outer quarter woods up slightly (grassland at 200 m: 0.366 → 0.382; shrubland: 0.183 → 0.184); beyond the belt both rules fall silent and the frames pair (the dry-river pair in `tools/out/wp2109/` is the regression check). The moors gained the gradient's groves: mean baked density 0.166 → 0.428 at 100 m from the bank, the closed-grove share 0.17 → 0.67, and 0.142 → 0.258 at 50 m, 0.167 → 0.312 at 200 m — at 400 m and beyond the belt the two read alike, the moor's own scattered woods (0.095 at 400 m, 0.294 at 800 m on both sides), which the gradient leaves alone: its contribution is the belt itself. From 25 m over the bank the after frame's moor carries grove clumps where the before frame's carried one lone fir; from 2 km the groves stand out through the belt as the clumps the 450-m noise makes. The wetlands' rivers read the same before and after (0.808 at 100 m on both): the base forest already woods them, and the gradient adds nothing on top of a full cover — the amendment's wetland clause measured harmless. The tundra and the alpine stay bare at every band on both sides: the tree line's cut holds against the marginal set's expansion. The desert keeps its corridor, aridity having always been in the dry gate: identical bands, a whisper of grove at 200–400 m. Nor can the gradient remove a tree anywhere: the new window `smoothstep(0.05, 0.9, fertile)` is pointwise at least the old `smoothstep(0.6, 1, fertile)`, the marginal set contains the dry set, and the noise, the river's own thinning, the tree line's cut and the lake select are unchanged — the new grove density is at least the old at every point, which every measured band confirms.

## Decisions on WP-2.6, footpaths and game trails

### D-581 · 2026-12-14 · holds · The footpaths' missing destinations wait for phase 3

**Decision** (Niklas, 2026-12-14, at WP-2.109's merge). WP-2.6's footpaths and trails grow, for now, only to what the world already holds: the settlements and their neighbors, the local roads and tracks, the settlements' mills on their streams (the plans' mill places, added to the graph as the package needs them, Rule 9), the named views and landmark trees where the graph holds them, and for the trails the ridges and saddles. The destinations that do not exist yet — springs, shrines, farmsteads, dens and lairs, and the wild dioramas' spurs — come with phase 3, where the director places and nudges them (D-045, D-069): they are the director's controls, not the generator's. The router's classes and the growth rules take their targets as graph facts, so phase 3's destinations plug into the same growth without reopening WP-2.6. Trails keep P-016's fade above the tree line and their dendritic reuse.

**Why.** A path to nothing is worse than no path: growing footpaths to targets that do not exist would either invent the targets ahead of the director that owns them or leave the network pretending. The deferral keeps WP-2.6 to the machinery whose value does not depend on which destinations exist — the classes, the growth, the marks, the fords — and leaves the destinations to the layer that will steer them.

### D-582 · 2026-12-14 · holds · The paths' fine routing runs eagerly at world build

**Decision** (Niklas, 2026-12-14, at part B's sign-off — eager, as recommended; the question came from his preference for fine detail in the planning and routing of the polyline). The fine routing of the seed's path links runs eagerly at world build, alongside the roads: one code path, one stored record. The map's path layer (part E) then draws every line without a per-view routing pass, the world's paths stand the moment the build ends, and the alignment workers the roads already use spread the minutes; `ALIGNMENT_VERSION` bumps once, when the eager record lands (part C of the package).

**Why.** On demand would save the minutes only to spend them at the first map view — and twice, once for the map and once for the world view — with a per-world cache to keep anyway. Eager keeps one code path and one record.

**Measured** (seed 1983, `tools/pathsAlign.preview.ts`). The seed holds 6,814 path links (4,579 footpath, 2,235 trail) over 22,649 km; routing them all plans at about 12.9 ms/km for footpaths and 10.0 ms/km for trails — near 4.2 min on one core, less spread over the workers — and stores about 22 MB (20.8 pts/km footpath, 34.6–47.5 trail; 206k and 440k points). Every sampled link routed cleanly: no forced pieces, none unrouted, none falling back to the chord, no tight geometry (73 links, 285 km). The roads' own plans are byte-identical before and after the class-keyed change (`plans-*.v8`, SHA-256). Crossings are priced against the river index only — the drawn rivers, `minDischarge` 20, roughly 18 m and wider — so a ford enters the record only there; the headwater streams below the index's cut are waded without a record, and the marks layer should draw them so.

### D-583 · 2026-12-14 · open · A crossing's water surface disagrees with the carved ground

**Question.** A river crossing's recorded water surface — `riverSurface`'s lerp of a river segment's two end surfaces at the crossing's fraction — disagrees with the carved ground the path walks at a large share of crossings. On seed 1983, 276 of 593 path crossings and 63 of 171 road crossings carry a surface more than 2 m from the link's own stored ground at the crossing; 57 of the path crossings are off by more than 6 m, the worst by 282 m (`crossing 229`: water 556.1 m over ground 273.7 m). Where it is wrong, the drawn water sits near the carved channel and the record's surface floats far above it.

**What the code does today.** The pricing and the recorded deck take the segment's two end surfaces (`RIVER_SEGMENT_FIELDS` 8 and 9) and lerp them; `crossingDeck` then sets the deck at `max(surface + clearance, banks + 1)`. Roads grade to that deck — their earthworks are bounded, so a bad deck shows as a bridge standing high over dry ground with heavy approaches. The paths (WP-2.6) have no earthworks: a footbridge's deck was lifted to the priced deck outright (up to 108 m in the air, seed 1983's `crossing 643`) and a ford's stones were laid at the priced surface (found in review, `crossing 311`: stones 21 m over the drawn water). Render-side guards landed with part D's follow-up: the paths' profile caps a footbridge's deck at the banks plus `FOOTBRIDGE_LIFT` (2 m), and a ford's stones take the walked line's own heights, breaking the record's surface only within `FORD.wade` (0.6 m) of the chord's bank. `ALIGNMENT_VERSION` is 10. The roads' behavior is untouched. Found at the map band's handover (2026-12-17): the ford guard itself had a unit bug — `fordRecords` mixed a unit direction with meters in its chord offsets, so the walked line's heights degenerated to steps and the stones still baked at the priced water (`crossing 607` on seed 1983: 196.1 m over a walked 170.3–171.8 m); fixed on the branch, the stones ride the walked bed and the two ford tests pin them to the walked line. And a second face of the disagreement: the drawn channel is also wider than the priced one — at the same seed's `crossing 507` the priced water is 32.5 m and the drawn river about 70 m, so a footbridge's capped deck (53.1 m) spans less than the water and its ends stand in it.

**Recommendation.** Re-derive a crossing's surface from the ground the plan walks at profile time — the channel's floor there, as `crossingDeck` already falls back to when a river has no surface — or carry the surface per segment vertex instead of per segment end. Either changes routing prices, so routes and worlds change: it wants its own package, `GENERATOR_VERSION` bump and all, and is not part of WP-2.6.

**WP-2.135** (2026-12-18). The render guards now cover the paths' faces of the disagreement fully: a footbridge's rope hangs over the drawn ground (D-754) and a ford's stones are laid across the drawn water at its level (D-755), whatever the record's surface says. What remains is the roads' face (decks over dry ground, heavy approaches) and the record itself. **Recommendation.** Keep this open for the roads and the record, as above; the paths no longer need it.

### D-749 · 2026-12-18 · holds · Which path crossings are places

**Question** (WP-2.6 part F). The build order names the rope footbridges for the world view's Places list; which of the paths' other crossings belong there too? **What the code does today.** Two kinds join the list after the timber bridges: `footbridge` (every bridge record flagged `foot`: a footpath over a drawn river wider than `CROSSING_TUNING.fordWidth`, 24 m) and `ford` (every `fordRecords` entry: a footpath's stepping stones over a stream 1.2 to 24 m wide), one place per crossing, in the record's crossing order, as `?goto=footbridge:n` and `?goto=ford:n`. A trail's wade, which lays no stones (P-016), is not a place, nor is a headwater stream below the river index's cut, which the record does not hold (D-582). A footbridge stays out of the roads' `rope` list. **Recommendation.** Keep both kinds: the fords cost one more source over records the bridge layer already builds, and a ford is the harder of the two to find by flying (Niklas found his own on seed 1983 by chance, 2026-12-14). Leave the trails' bare wades out: there is nothing built to look at, and the list would grow by the hundreds.

**Decided** 2026-12-18 (Niklas, "Sign off but fix the flaws"). Holds as recommended.

### D-750 · 2026-12-18 · holds · How a footbridge or a ford is framed

**Question** (WP-2.6 part F). From where does a jump to a path's crossing look? **What the code does today** (`FOOT_VIEW`, `footBack`, `footView` in `src/app/places.ts`). From the path's near end, the crossing line's first point in the link's stored order: the eye stands `footBack` back along the link's stored points from it — `FOOT_VIEW.back` (10 m) plus half the crossing's span (`FOOT_VIEW.share`) — `FOOT_VIEW.eye` (1.7 m) over the drawn ground with collision on — raised to stand that much over the crossing's recorded water where it lies above the eye's stored ground, by at most `FOOT_VIEW.lift` (4 m), since seed 4's footbridge 7 (118 m) was framed from under a drawn river wider than the bridge and the record's surface can sit far off the channel (D-583) — looking at the middle of the crossing at its deck, the pitch held within ±15°; a walk starts at the eye, facing the crossing. Walking the stored points keeps the eye on the chords the marks paint and the clearings thin along, where a straight step back along the crossing left the path and stood behind a trunk (seed 1983's ford 73). The half span is there because the drawn water runs up to twice the priced width (D-583): with 10 m alone, two of three first renders on seed 1983 stood in the river, one at a footbridge's anchorage block filling the frame. The near end is the link's order, not the better-lit or the more open bank. **Seen in the renders** (`tools/out/wp26f/`): in close woods the crowns at the bank hide a footbridge's pylons above their bases from 36 m (seed 1983's footbridge 34; the 10 m frame in `1983-back10/` showed them whole), and where the ford's chord and the drawn water disagree (D-583) the stones lie on the far bank's sand. **Recommendation.** Keep it (practical first): the path leads the eye to the crossing in every frame, and the order is deterministic from the record. Choosing the bank or the distance by the view (the lower ground, the open side, the side away from the sun) is a follow-up if review finds jumps that land badly; the stones' place is D-583's.

**Decided** 2026-12-18 (Niklas, "Sign off but fix the flaws"). Holds as recommended.

## Decisions on WP-2.95a, carving by the ground

WP-2.95 split in two (D-585): WP-2.95a carves a road's banks by its ground in the edit stack; WP-2.95b paints what the banks expose. D-585 to D-589 hold, decided 2026-12-15 at WP-2.95a’s sign-off.

### D-585 · 2026-12-14 · holds · WP-2.95 split: the carving first, the exposure after

**Question.** WP-2.95 as written carves the banks by their rock (P-042's table, D-496), bakes an exposure channel, gives each rock its own threshold in the shading (D-493), paints fill as made ground, lets the vegetation read the edited slope, and tones the banks. Is that one package?

**What the code has.** The carving lives in the edit stack and both its twins (a geometry change, tested against the CPU within the stack's centimeter); the exposure lives in the terrain's fragment stage, which has no input to spare (eight storage buffers, WebGPU's limit, and the paths' marks already ride the roads' pair, WP-2.6), so it needs a design of its own (D-589) before it is built.

**Options.** (a) Two packages: WP-2.95a the carving by the ground in the stack (the table, the berm, the benches, the alignments' rock read, the tools' switches, the material check at levels 9 to 12 as the baseline); WP-2.95b the exposure channel, the per-rock threshold, made ground, the vegetation on the edited slope and the banks' tone. (b) One package, as written. (c) Three, the vegetation on the edited slope its own.

**Recommendation.** (a), as built and handed over: each half is reviewable in one sitting, and the carving's renders show what the exposure must paint.

**Decided** 2026-12-15 (Niklas, signing off WP-2.95a after checking it on the G14: "It looks good."). Holds as recommended: (a), the split as built.

### D-586 · 2026-12-14 · holds · The carving's figures, and where the rock is read

**Question.** P-042's carving table gives each rock kind its cut face, its fill and its dressing in words; D-496 adds a berm where a cut passes from a cover into bedrock and weathered edges on hard rock. Which figures, and which rock does a bank read?

**What the code does** (`src/world/edits/carving.ts`, `CARVING`; tests in `tests/carving.test.ts` and `tests/gpu/detailKernel.test.ts`). Each organic road point asks the rock function (P-040) once, at the centerline: the cover at the surface and its depth (a cover under 0.25 m counts as none), the bedrock at the middle of the cut below the rockhead (under the surface where the cut does not reach it). Seven values a point, interpolated along each segment in both twins: the rock face's run (granite and gneiss 65°, quartzite 70°, basalt 75°, conglomerate 75°, tuff 78°, marble and sandstone 80°, limestone 82°, dolomite 84°, slate 58°, schist 52°, shale 45°, serpentine 40°, evaporite 35°), the cover's run (alluvium, till and ash fall 1 : 1.75, loess 80°, dune sand 1 : 2.75), the fill's (hard rock broken 1 : 1.3, bedded 1 : 1.4, soft rock 1 : 1.5 to 1.6, earth 1 : 2, sand 1 : 3), the rockhead's depth, a 1.5 m berm at the rockhead (no wider than the rock face under it is high, so the bank is continuous as the rockhead reaches the cut), benches 2.5 m wide every 9 m of height in the four hard massive rocks (rising 1 in 10 across, so the bank's height rises strictly and the rockhead's place on the face is continuous), and the crest's radius (0.5 m in bedded rock, 0.75 in hard rock, 1 to 1.5 in soft, 2 to 4 in earth and sand). Every run, the rock's included, lengthens with the road's age as the plain banks' do (× 1 + 0.4 · age, D-573), so an old cutting leans back. The carving rides the organic shape (WP-2.94a) and fades to the plain banks with it before a mouth (D-576). No stored output changes: the carving is a function of the record and the seed at load, so `GENERATOR_VERSION` stays 30.

**Options.** (a) As built. (b) The rock read on each side, at each bank's own middle height (seven more values a point; a cutting whose two banks stand in different rock shows it, which the centerline read misses on a sidelong road). (c) The steepest faces held to about 70° until WP-2.95b paints them: the mesh's vertices (several meters apart at the finest level drawn) draw a 9 m face of 80° as a slope near 1 : 1 at a distance, and its steepness reads only in the shading. (d) Retaining walls, timber cribbing and dry stone where a fill or a cover cut is too long for its ground (D-496's dressing), as props, in a later package.

**Recommendation.** (a) now, (b) when WP-2.95b's exposure reads the rock at the bank anyway (one column per side is then free), (d) with the props of phase 2's later packages; not (c), since the faces' figures are the table's and the shading is the place to make them read.

**Decided** 2026-12-15 (Niklas, signing off WP-2.95a after checking it on the G14: "It looks good."). Holds as recommended: (a), the figures as built with the rock read at the centerline; (b), each bank its own rock, comes with WP-2.95b.

### D-587 · 2026-12-14 · holds · The spike check's crease floor against rock faces

**Question.** D-512 holds the spike check's floor at 2 m/m, twice the steepest crease a plain bank draws, and recommends lowering it as the forms soften. A rock face of 65 to 84° breaks the 1 m raster's second difference by several meters a meter at its toe, its benches and its crest, by design. What does the check count?

**What the code does.** The floor is unchanged; the edits report (`tools/edits.report.preview.ts`) counts the carved faces' creases as spikes, so its spike count rises with the carving (measured below in WP-2.95a's hand-over, `docs/build-order.md`).

**Options.** (a) The floor per bank from its carving: the check reads the stack's carve values at the sample and takes the steepest designed crease there as its floor. (b) Two counts, spikes on rock faces and spikes elsewhere, the second held to D-512's floor. (c) The floor raised for every bank to the steepest face's crease (the check goes blind to the plain banks' defects).

**Recommendation.** (a): the check keeps its meaning everywhere, and the floor follows the design as D-512 intended. Until then the report's spike counts before and after WP-2.95a are read as the faces' creases, not defects.

**Decided** 2026-12-15 (Niklas, signing off WP-2.95a after checking it on the G14: "It looks good."). Holds as recommended: (a), a floor per bank from its carving; until it is built, the faces’ creases count as spikes in the report.

### D-588 · 2026-12-14 · holds · The settle pass with the carving

**Question.** D-578 (b) settles to each bank's own run until WP-2.95 knows its rock; D-580 turned the pass off in the app (129 s for seed 1983 on the G14) and parked its storage until WP-2.95 brings the rock, when the pass is judged again. Would a repose by rock make it earn its cost?

**What the code does.** The pass's repose is still the plain banks' (`SETTLE.cutTan` 1 : 1, `fillTan` 1 : 1.5), so it would lay a carved face of 65 to 84° back toward 1 : 1. WP-2.95a makes the tools run it only with `SETTLE=1` (they ran it unless `SETTLE=0`), as the app runs it only with `?settle=1`; the pass itself is untouched.

**Assessment.** No. A repose by rock — each bank settling to its carving's run, the faces held, the covers at theirs — would leave nearly every carved bank where the stack put it, so the pass would only round what the analytic shapes leave sharp: corners where legs meet, the creases at a switchback, the waves. The organic shoulder (WP-2.94a) and the carving's crests already round most of that. The cost would not fall: it is the bank blocks' count and the input pass at every node (D-580), not the moves, and the carving's gentler covers and fills widen the banks, so the blocks grow. The pages would shrink (fewer cells move), but the pages were within budget already (24.5 MB coded).

**Options.** (a) Keep the pass off and parked; drop it when WP-2.95b's exposure is in, unless its renders show creases the shading cannot carry. (b) Teach it the carving (repose from the carve values) and keep it as an opt-in tool for studying creases. (c) Rebuild it as a local pass round the junctions and switchbacks only (the few places it earns its keep), a fraction of the blocks.

**Recommendation.** (a), with (c) as the fallback if the junctions' creases show once the banks are painted.

**Decided** 2026-12-15 (Niklas, signing off WP-2.95a after checking it on the G14: "It looks good."). Holds as recommended: (a), the settle pass stays off and parked; (c), a local pass at the junctions, is the fallback if their creases show once the banks are painted.

### D-589 · 2026-12-14 · holds · The exposure channel's form, for WP-2.95b

**Question.** D-493 and P-042 want a bank's rock to show by the slope at the edit's own resolution at every level drawn, through a baked exposure channel. The terrain's fragment stage sits on WebGPU's eight storage buffers and has no texture or varying to spare for a new world-wide input. What form does the channel take?

**Options.** (a) Baked pages: the exposure (rock or not, and the rock's kind) on a 2 m raster round every bank, stored with the world like the settle pass's pages, read through a page table (a new binding pair; an estimate of 90 to 175 MB a world raw and a bake of tens of seconds on the G14, by the settle pass's block counts). (b) A layer of each tile: the detail kernel writes the exposure beside the heights at the tile's build, and the material samples it like the tile's other maps (a texture per tile, no world-wide store; a binding freed by packing two of the tile's maps into one). (c) Analytic in the shading: the road tables the fragment stage already reads carry each segment's carve values, and the shading's distance to the road gives the offset into the bank, from which the bank's design slope and rock follow exactly, at every level, with no bake and no new binding.

**Recommendation.** (c) for the banks, since it reads at every level exactly and costs nothing at load; (b) if the junctions and the fills' interplay need the true edited slope rather than each bank's design. (a) only if neither fits the shading's budget.

**Decided** 2026-12-15 (Niklas, signing off WP-2.95a after checking it on the G14: "It looks good."). Holds as recommended: (c), the exposure computed in the shading from the road tables carrying the carve values; (b) if the true edited slope is needed.

WP-2.95b paints what WP-2.95a's banks expose (D-589 (c)). D-590 to D-593 are open, 2026-12-15.

### D-590 · 2026-12-15 · holds · The exposure's stand-in for the ground beside the road

**Question.** D-589 (c) computes a bank's slope, cut or fill and rock face in the shading from the road's own design: the pixel's distance from the road gives its offset into the bank, and the bank's shape follows from the carve values and the corridor's shoulder record. But the shoulder's shape depends on the unedited ground at the pixel (where the bank meets it), which the fragment stage does not have: it has the drawn, edited height. What stands in for it?

**What the code does.** `src/world/edits/exposure.ts` and its WGSL twin in `exposureTables.ts` take the ground beside the road as a plane across it through the centerline's unedited ground (the alignment's own ground per point, interpolated along the segment). On a cut through a cover, the one bank whose shape moves with the ground over it (the rockhead is the ground less the cover), the plane's cross slope is fit so that the bank's height at the pixel is the drawn height (`crossSlope`: ten bisection steps over ±2, a 5 cm tolerance, the slope nearest zero where several fit, and 1 m past the drawn height where that fits as well). Elsewhere the face is the design's whatever the ground, and the plane passes 1 m over the drawn height on a cut (under it on a fill, `EXPOSURE.margin`), or through the centerline's ground where that is further. Cut or fill go by the bank's depth under that ground, and the slope counts only where the bank stands 2 to 20 cm off it. On level ground and on a uniformly sidelong road the twin gives the stack's own slope (`tests/exposure.test.ts`: a granite cut, a fill, a cover over basalt on ground rising 0.3 across the road, within 10% on 90% of its bank). Measured on the benchmark sites (WP-2.95b's handover): the soil left on steep edited ground falls by 85% at every level; the fit everywhere did worse at level 9 (8,540 m² against 5,272), because there the drawn height is the mesh's interpolation and the fit chases its error. What it cannot see: ground that is not a plane across the road (a cut through a spur, a hollow beside it; most of what remains at `rock-volcanic`), a cover cut standing within a few hundredths of its threshold (`rock-glacial`'s till at 0.38 to 0.44 against 0.40), and, past a crest where the ground falls away, a band of the bank's width at the margin's height that takes the bank's material (the report's `over`, about 30,000 m² of the 185,000 m² of steep edited ground, with the rock faces' benches, which are rock but level).

**Options.** (a) As built: the plane through the centerline's ground, fit to the drawn height on cover cuts, a margin over it elsewhere. (b) D-589's fallback: a layer of each tile written by the detail kernel beside the heights, the true edited slope and the bank's class per vertex (the kernel knows the unedited height), read in the shading as the tile's other maps; a binding freed by packing two maps. (c) The ground beside the road carried per point and side: the alignment's corridor build samples the unedited ground at the two banks' crests or toes (two more values a point, near at hand where `Carver` reads the rock) and the shading interpolates across the bank, with the fit only past them.

**Recommendation.** (a) now; (c) if the renders on a GPU show cuts through spurs as soil, since it needs no binding; (b) only if the junctions, where two corridors' banks blend, need the true slope. The cost: three evaluations of the shoulder per bank pixel, fourteen on a cover cut (the fit's eleven), unmeasured on the G14.

**Decided** 2026-12-15 (Niklas, signing off WP-2.95b). Holds as recommended: (a), the plane through the centerline's ground; (c), the ground per side, if a GPU shows cuts through spurs as soil; (b) only for the junctions.

### D-591 · 2026-12-15 · holds · The rock threshold by rock

**Question.** D-493 and P-042 want the rocks' `faceDeg` and `talus` in the shader's rock threshold, on natural ground too. The shading turned ground to rock from one slope for every rock (0.52, about 27°, to a face at 1.2). By how much should the rock move it?

**What the code does.** Where the pixel's rock is known (the strata word's unit, `RockPaint.kindAt`; the sea floor and worlds without a record keep the old figures) the slope at which rock begins is 0.52 · √talus (`ROCK_PROFILES`' talus, 1 for no rock), and the face is whole at the lesser of 1.2 and 0.9 · tan faceDeg (`rockBare`, `rockFaceFull` in `exposure.ts`). So the hard rocks (granite, quartzite, limestone, basalt, talus 1.5 to 1.6) bare from about 0.64 (33°) where they bared from 0.52 (27°), and keep the face at 1.2; schist, slate and tuff sit near the old figures; shale and alluvium (talus 0.6) bare from 0.40 (22°) and are a face by 0.63, evaporite and dune sand from 0.37 to 0.39, till and ash fall from 0.44 to 0.47 with the face by 0.76. The vegetation's patches and the snow keep their own rules. `byRock` (a uniform) switches it off.

**Options.** (a) The square root of talus, as built (γ = 0.5): about 5° either way. (b) The talus itself (γ = 1): shale's slopes bare from about 17°, hard rock's from 40°: a stronger reading of the geology, much more rock on shale hills and much less on granite. (c) Only the banks read their rock; natural ground keeps the one threshold (γ = 0 off the banks).

**Recommendation.** (a): the `saga` and `summit` frames before and after show the hills' rock moved a little, not re-mapped; (b) if Niklas wants the rock kinds to read from afar.

**Decided** 2026-12-15 (Niklas, signing off WP-2.95b). Holds as recommended: (a), the threshold from the rock's square-rooted talus.

### D-592 · 2026-12-15 · holds · The vegetation on the banks

**Question.** WP-2.95a's renders showed trees on a cut's crest leaning over the face, since the trees read the unedited ground. How far do the banks clear the trees, the canopy shell and the ground cover?

**What the code does.** `InfraScene.setExposure` adds a clearing (unpaved, as a road's own) along every carved segment out to the corridor's half-width, its bank's reach (the larger of the two ends': the face's or the fill's run to the ground, the crest's rounding and the shoulder's warp) and 4 m past the crest (`EXPOSURE.crown`). The mesh trees and impostors (`forestLayer`), the canopy shell's lanes (`isClear`) and the ground cover (`clearTester`) read it; the grass carpet and the buildings keep to the paved clearings. In the shading the forest floor's cover fades by the bank's exposure, so the bank is not drawn as forest floor. The clearing is the larger end's, so on a sidelong road the downhill side is cleared as far as the uphill one.

**Options.** (a) As built: a clearing to the crest and 4 m. (b) Per side: the clearing as two half-widths, each its own bank's reach (a second capsule a segment, or the clearing test reading the side). (c) Trees allowed on fills older than a few decades (the corridor's age) and on cover cuts' upper slopes, thinned rather than cleared.

**Recommendation.** (a) now, (b) with D-590 (c) when the ground beside the road is carried per side, (c) with the game's later scenery.

**Decided** 2026-12-15 (Niklas, signing off WP-2.95b). Holds as recommended: (a), the clearing 4 m past the crest or toe now; (b), per side, with D-590 (c).

### D-593 · 2026-12-15 · holds · Each bank its own rock (D-586 (b))

**Question.** D-586 (b) holds: each bank reads its own rock, with WP-2.95b, if the exposure reads the rock at the bank anyway. Does it?

**What the code does.** No: the exposure needs no rock read of its own. The face's color comes from the rock paint, which already reads the geological record at the drawn surface per pixel, so a cutting whose banks stand in two rocks shows two colors today. What the centerline read still decides for both banks is the shape (the run, the benches, the berm and the rockhead) and so where the rock face ends and the cover begins.

**Options.** (a) Build it as D-586 (b) says: the `Carver` reads each side at its own bank's middle height, seven more values a point and side (the organic spline segment's words from 37 to 51, the GPU's 34 to 48; the exposure block from 24 to 40 floats a segment), the shape and the exposure each side's. (b) Defer it to a package of its own after WP-2.96, with D-590 (c), since both carry values per side. (c) Leave it: the colors are each side's already, and the shapes differ only where a contact runs along the road.

**Recommendation.** (b): it doubles the carving's per-point store for a case the benchmark sites do not show (none of the nine rock sites has two rocks across its cut), and it goes best with D-590 (c)'s per-side ground.

**Decided** 2026-12-15 (Niklas, signing off WP-2.95b). Holds as recommended: (b), each bank's own rock deferred to a package of its own with D-590 (c).

## Decisions on P-046, the art convergence loop

Niklas specified the loop on 2026-12-14 (P-046); D-595 to D-604 record his specification, D-605 to D-609 the questions it leaves, each with a recommendation.

### D-595 · 2026-12-14 · holds · The art convergence loop is a parallel track

**Decision** (Niklas, 2026-12-14). An autonomous loop, WP-2.110, moves the rendered biomes toward the accepted concept paint-overs while the main line closes phase 2 and builds phase 3. It is the one exception to "one package in flight" (`CLAUDE.md`, Development Process): the main line keeps its single package, and the loop runs beside it. The loop works on task branches `artloop/T-nnn-slug` in their own git worktrees and never pushes to `main`. It hands over each change as a pull request to `main` or a review bundle, which amends D-051's "no pull requests" for this track only. Niklas's merge of a pull request is its sign-off. WP-2.110a (the infrastructure) and WP-2.110d (the data contract) are ordinary packages, built and signed off before the loop runs.

**Why.** The paint-overs show gaps that small tuning changes can close, and that work does not touch phase 3. Running it beside phase 3 uses idle hardware and keeps the main line on the history.

_Amended 2026-12-15 by D-609:_ the loop hands over local branches, which Niklas merges and pushes; it opens no pull requests, so D-051 stands unchanged.

### D-596 · 2026-12-14 · holds · The loop is agent-agnostic

**Decision** (Niklas, 2026-12-14). The loop's state lives in the repository: the queue, the journal, the taste record, the performance log and its instructions (`docs/art-loop/LOOP.md`). Any runner that reads them can resume it. The primary runner is OpenCode with GLM-5.3, served by vLLM or SGLang behind an OpenAI-compatible endpoint on the university's GPU cluster; the fallback is a second Claude Code session with the same instructions.

**Why.** A replaceable runner lets the pilot compare an open model with Claude Code on the same tasks, and a lost cluster job loses no state.

_Amended 2026-12-15 by D-608:_ the model runs on the cluster behind its API; the agent and everything else run on Niklas's computer.

### D-597 · 2026-12-14 · holds · The loop's inputs, and its two kinds of task

**Decision** (Niklas, 2026-12-14). The inputs:

- **Shots:** the shots of `docs/art-references/biome-shots.json`, rendered by the capture script; the renders are never committed.
- **Concepts:** only concepts with status `accepted` in `docs/art-references/concept/index.json`.
- **Style:** the style of `docs/design.md`, Section 3, and P-037, with the originality rules.

The tasks live in a committed queue (`docs/art-loop/queue.json`), each with a goal, its shots, acceptance criteria and a status. There are two kinds:

- **Tuning tasks** from strict pairs: grades per biome and depth band, fog and aerial-perspective curves, the sky's gradient, the shadow's lift and tint, the sun's glow, tints by slope and curvature, bloom. The loop creates and runs them on its own.
- **Content tasks** from dressed and biome pairs: vegetation, ground cover, landforms and materials. The loop may draft them; they start only once Niklas approves them.

Scar concepts feed no task until the scars exist (P-031.3).

**Why.** Tuning is cheap to review and safe to automate; content is costly, touches the world layer and needs a design decision each time.

### D-598 · 2026-12-14 · holds · Metrics advise; Niklas accepts

**Decision** (Niklas, 2026-12-14). Each change is measured against its concepts per depth band (near, middle, far, horizon, sky) in a perceptual color space:

- palette distance;
- value range and contrast;
- saturation and hue shift with distance;
- fog density;
- edge softness.

Each affected shot gets a comparison sheet: before, after and concept side by side. The metrics guide the agent and never accept a change on their own. The loop cannot edit the metrics, the gates or the regression set; Niklas accepts from the sheets.

**Why.** A metric an agent can see and change becomes the target. Gemini's concepts are targets of color, value and air, not pixel for pixel (P-046, _What the code has today_).

### D-599 · 2026-12-14 · holds · Hard gates reject automatically

**Decision** (Niklas, 2026-12-14). A change that fails any gate is rejected without review. The gates:

- frame time on the benchmark paths against the 60 fps budget;
- draw calls, triangles, GPU memory and generation time per tile, each with a budget and an allowed regression margin;
- every terrain invariant: zero seam gaps, the grade limits, the spike, continuity and folding checks;
- the determinism tests;
- no regression beyond a threshold on a fixed regression set covering every biome.

Each iteration logs its performance (`docs/art-loop/perf.csv`) so trends show over weeks. The figures are D-605's.

**Why.** Niklas's review time goes to taste, never to catching a broken ground or a lost frame.

### D-600 · 2026-12-14 · holds · The loop's scope, by path

**Decision** (Niklas, 2026-12-14). The loop may change only rendering, shading, materials, vegetation and terrain-dressing code and data. P-046, Section 5, lists the paths for tuning tasks and the further paths an approved content task may name. It never touches the history (`src/history/`), the director and the game (`src/game/`), the app, the workers, the world graph, the edit stack, the settlements or the generation stages that phase 3 reads, nor the project's documents of record. The supervisor rejects a diff outside the task's paths.

**Why.** The loop and phase 3 then cannot collide, and a weaker model cannot drift into code it does not understand.

### D-601 · 2026-12-14 · holds · The data contract with phase 3 is frozen

**Decision** (Niklas, 2026-12-14). What the historian and the director read is frozen, and any change to it needs Niklas's approval:

- the coarse fields of `WorldGraphInput` (heights, rivers through discharge and receivers, biomes, lakes, uplift);
- the `WorldGraph` (roads, tracks, paths, bridges, crossings, settlement sites, mills, routes, features, wonders);
- the one height function.

Geology enters through the graph when phase 3 needs it (Rule 9), as such a change. WP-2.110d freezes the types and adds a contract test with digests of the fields, the graph and sampled heights for three seeds.

**Why.** Phase 3 builds on the world's facts. A tuning loop must never move them, and a content loop may move them only on purpose.

### D-602 · 2026-12-14 · holds · Review, and a record of taste

**Decision** (Niklas, 2026-12-14). Niklas reviews a few times a day: he approves or rejects pull requests from the sheets, approves content tasks, and picks between alternatives the loop offers. Every decision is stored with its reason in `docs/art-loop/taste.jsonl`, and a digest (`taste.md`) is regenerated from it. Later tasks read the digest before they plan.

**Why.** The record turns a few minutes of review into a growing statement of the look that the loop can consult, and it outlives any one runner.

### D-603 · 2026-12-14 · holds · Running the loop

**Decision** (Niklas, 2026-12-14). The loop runs as follows:

- **Supervisor:** a supervisor script on the cluster restarts the agent across job limits and resumes from the queue and the journal in the repository.
- **Endpoint:** the model is served behind an OpenAI-compatible endpoint (vLLM or SGLang), with an OpenCode configuration committed with the loop.
- **Rendering:** headless rendering runs on a cluster GPU node through Dawn (WebGPU; there is no WebGL path, Rule 7).
- **Sandbox:** the agent holds no credential but a repository-scoped token, has restricted network access, and can reach nothing outside its worktrees.
- **Stop conditions:** budgets of iterations and time per task; escalation to Niklas after repeated failures; a pause after several gate failures in a row.
- **University rules:** the rules on running autonomous agents on the cluster are checked before the first run.

The figures and the sheets' route are in P-046 and D-605, D-608.

**Why.** Weeks of unattended running need restarts that lose nothing and limits that stop a loop from burning hours on a task it cannot do.

_Amended 2026-12-15 by D-608 and D-609:_ the supervisor and the rendering run on Niklas's computer, the model on the cluster's API; the sandbox is a separate account without GitHub credentials, and the loop holds no repository token.

### D-604 · 2026-12-14 · holds · The pilot

**Decision** (Niklas, 2026-12-14). WP-2.110b runs for one week with two or three tuning tasks on the temperate grassland, alpine meadow and snow shots (P-046, Section 8), once their strict concepts are accepted. It measures useful merged changes per day against Niklas's review time. Afterwards Niklas decides whether the loop continues with the open model, moves to Claude Code, or stops.

**Why.** A week on cheap, well-understood tasks shows whether the open model's output is worth the review it costs, before the loop takes on content.

### D-605 · 2026-12-14 · holds · The gates' figures and the metrics' thresholds

**Question.** Which figures make the gates of D-599 and the advice of D-598 concrete?

**What the code does.** P-037's budgets hold at the G14 reference (GPU p50 at most 14 ms, p95 at most 16.7 ms, 60 fps on every benchmark path; 30 fps over forest on the integrated GPU). Lavapipe's timings spread about 17% between identical runs, so they cannot gate. No metric of the loop exists yet.

**Recommendation.**

- **Frame time:** relative on the cluster's GPU, by five interleaved runs of `main` and the branch. A change passes if the bootstrap 95% interval of its GPU median's change lies under +2% on every path and under +3% at the p95. The loop's merged changes stay under +5% in total on any path without Niklas's approval. A weekly G14 run checks the absolute budget.
- **Tuning tasks:** no more draw calls or triangles; at most +8 MB of GPU memory; at most +2% on the tile time; no change to the coarse pass.
- **Content tasks:** a budget of their own in each approved task, within the model class budgets.
- **Regression set:**
  - a shot without a concept fails at a mean ΔE (OKLab, ×100) over 2 in any band;
  - a shot with an accepted concept fails if the change moves it away from its concept by more than 1 ΔE in any band.
- **Height:** a content task keeps the graph's digests and moves no sampled height by more than 0.5 m outside its own footprint.
- **Shadows:** the darkest decile's lightness in a shot stays at or above its concept's minus 3.

**Why.** Each figure can be tightened after the pilot. The interleaved runs and the interval rule keep the cluster's noise from rejecting good changes or passing bad ones.

**Decided** 2026-12-15 (Niklas: "D-605 - ok"). Holds as recommended. On Niklas's computer (D-608) the frame-time runs are interleaved in one sitting, and a sitting whose repeats spread by more than 3% is discarded and run again.

### D-606 · 2026-12-14 · holds · The size of the regression set

**Question.** Which shots does every iteration render to catch regressions outside its task?

**What the code does.** 44 shots exist; on lavapipe each takes 143 to 484 s at 2560 × 1080 (266 s on average), and on a GPU a small fraction of that. P-037's saga stills and the forest and valley views (WP-2.50, WP-2.108) are further fixed scenes.

**Options.**

- **(a)** The 22 vistas.
- **(b)** All 44 shots.
- **(c)** One shot per biome, the one with an accepted concept or else the vista, plus the saga stills.

**Recommendation.** (c) at 1280 × 540 for every iteration, and (b) at full size before a pull request is opened. Iterations stay fast, and nothing reaches review untested on every shot.

**Decided** 2026-12-15 (Niklas: "D-606 - ok"). Holds as recommended: one shot per biome and the saga stills at 1280 × 540 every iteration, all 44 shots at full size before a branch goes to review.

### D-607 · 2026-12-14 · holds · How often concepts are painted again

**Question.** Concepts painted over today's renders keep today's errors: shapes the renderer later fixes and detail Gemini invents. When should a shot's concepts be painted again over newer renders?

**Options.**

- **(a)** Monthly, for every shot.
- **(b)** Per biome, after five merged changes there.
- **(c)** When a shot's distance to its concept has stopped shrinking over three changes.

**Recommendation.** (b) and (c) together, the loop drafting a "repaint" item for Niklas when either holds. Old concepts stay in the index, marked `superseded` in their notes, so the record of targets is kept.

**Decided** 2026-12-15 (Niklas: "D-607 - ok"). Holds as recommended: the loop drafts a repaint item per biome after five merged changes there, or when a shot's gap to its concept stops shrinking over three changes; old concepts stay, marked `superseded`.

### D-608 · 2026-12-14 · holds · Where the loop renders, and how sheets reach Niklas

**Question.** Do the renders and the performance runs happen on the cluster or on Niklas's machine, and how do the comparison sheets reach him?

**What the code does.** The headless renders run through Dawn's Node bindings on any Vulkan device, lavapipe included. The browser benchmark runs in Chromium on the G14.

**Recommendation.**

- **On the cluster:** renders, metrics and the relative frame-time gate on a GPU node, in the loop's own job.
- **On the G14:** the absolute check, weekly, by Niklas.
- **Sheets:** committed as WebP on the task's branch under `docs/art-loop/review/T-nnn/` and linked from the pull request. The merge leaves them out, so `main` does not grow with every iteration.
- **Fallback:** if the cluster's GPUs cannot run Dawn, the renders fall back to lavapipe on CPU nodes, and the frame-time gate waits for a GPU run.

**Decided** 2026-12-15 (Niklas: "maybe in an ideal world, but likely it will be in a spare terminal on my own computer"). The loop runs in a terminal on Niklas's own computer:

- **On the cluster:** only the model, GLM-5.3 behind the cluster's OpenAI-compatible API, which his API key reaches.
- **Locally:** the agent, the supervisor, the renders, the metrics, every gate and the branches, in worktrees outside Dropbox.
- **Sheets:** committed on the task's branch and opened from disk.
- **Absolute check:** the weekly G14 run stands; if the loop's computer is the G14, the supervisor runs it on an idle night.

Moving the loop onto the cluster later needs compute access beyond the API key; P-046, Section 7, lists what to ask the cluster's administrators for. Amends D-596 and D-603.

### D-609 · 2026-12-14 · holds · The loop's GitHub identity and the protection of `main`

**Question.** The loop must never push to `main`. A ruleset on `main` enforces that, but today the sessions push id reservations to `main` directly (D-133), and Niklas merges there.

**Recommendation.** The loop uses its own identity: a machine user or a GitHub App, with a fine-grained token for this repository, contents and pull requests write. A ruleset on `main` blocks that identity alone: Niklas and the Claude Code sessions are in its bypass list, so reservations go on as before. The loop never reserves `D`, `P` or `WP` ids; it numbers its tasks `T-nnn` in its own queue and asks Niklas for anything that needs a decision.

**Decided** 2026-12-15 (Niklas: "I will run it on its own branch, no?"). Yes, and more simply than recommended:

- **Branches:** the loop works on its own local branches (`artloop/T-nnn-slug`) in worktrees and never pushes, to `main` or anywhere else.
- **No GitHub identity:** it holds no GitHub token and no identity, and needs no ruleset on `main`.
- **Review:** Niklas reviews a branch where it lies, merges it into `main` and pushes `main` himself, as at any sign-off.
- **Account:** it runs under an account without his GitHub credentials (P-046, Section 7), so a misbehaving agent cannot push with them.

The hand-over is therefore a local branch, not a pull request; this amends D-595, and D-051 stands unchanged.

### D-610 · 2026-12-15 · holds · The globe's peak icons smaller, sparser and off the rim

**Question.** The map's Continent-band glyphs, which follow the named relief of the final world (WP-2.87), read large and dense at the continent band, and some stand past the globe's rim (Niklas, 2026-12-11: "I am concerned about how the globe looks. I don't necessarily love it."; 2026-12-15, choosing this pass: "make them smaller and more subtle"). What sizes, what density, and what keeps a glyph inside the silhouette?

**What the code does** (`src/render/map/glyphLayout.ts`, `glyphLayer.ts`; tests in `tests/glyphs.test.ts`). The Continent set narrows by about 35%: mountains 15–25 km across (24–40 before), peaks 22–30 km (35–48), mounds 14 km (22), dunes 12 km (18). The ridge spacing, 13 km, stays under the narrowest width, so chains still overlap into massifs; the range fill needs taller ground (0.55 of the 600–3,000 m reference, 0.45 before) at 34 km spacing (50 before); the peak gate rides the band's peak label gate (importance 0.58, so every peak the Continent band names keeps its glyph; 0.55 before). Each glyph now fades out before the globe's rim, each by its own height: the shader measures the sightline from the camera through the glyph's top (its terrain height × the relief's exaggeration, plus 85% of its width, over the planet's radius) against the planet's own silhouette — the sightline's closest approach to the center, as a share of the radius — and the glyph is fully drawn while that sightline passes 2% of the radius inside the silhouette line, gone by the time it reaches it, so no glyph stands past the silhouette at any altitude. An earlier cut faded on the angle from the horizon less the glyph's angular height, which perspective outruns: a tall glyph can stand past the rim from some 15° inside the horizon, which the sightline test catches. The Region set is untouched. The visual style's sizes sentence had kept the numbers before the last shrink (30–50 km written, 24–40 in the code); it states the code's now. Since the sign-off the glyphs are off by default: the scene’s `showGlyphs` and the debug window’s checkbox both start off, so the pass’s sizes show only when the checkbox is on; the switch takes the settlement glyphs with it, which return only with glyphs and Towns both on. Niklas (2026-12-17, at WP-2.6 E’s sign-off): the relief glyphs — the mountains, hills and peaks — should not come back; the off default is the settled state, not a pause, and no package turns them on again.

**Measured** (seed 1983, `SCENE=map`): the before and after pairs in `tools/out/peakicons-before/` and `tools/out/peakicons-after/` — the `continent` view for size and density, its left and right edges for the rim, `cities` for the settlement glyphs beside the smaller mountains, `region` as the untouched control.

**Options.** (a) As built: smaller and sparser, the rim fade by each glyph's own height, the Region set untouched. (b) Smaller still, with the chains no longer overlapping, the massif look given up for air between glyphs. (c) The tone quieted as well — the Continent set's shade range narrowed — beyond the size and the density.

**Recommendation.** (a) as the first cut: the size and the density carry "smaller and more subtle", and the rim fade answers the silhouette directly; (c) as a follow-up if the renders still read loud.

**Decided** 2026-12-15 (Niklas, from the branch's renders: "Honestly, the icons are annoying and ugly. Please just turn them off by default and we can add them if necessary later. Possibly a checkbox in the debug window?"): (a) holds as built — the shrink, the sparser fill and the rim fade stay, for the look when they are enabled — and the map's 3D glyphs are off by default from this pass — the debug window's _Glyphs_ checkbox (renamed from "mountains, forests": the switch takes the whole glyph layer off, the settlement clusters with the mountains) brings them back, and the _Towns_ toggle keeps its urban fill while its settlement glyphs return only with glyphs on. D-611 resolves with the same word.

### D-611 · 2026-12-15 · holds · What else the globe carries: icons, textures and models

**Question.** Niklas (2026-12-15, at the peak icons pass): "Also consider other icons and textures and 3D models to put on the world globe." Beyond the relief, glyphs, labels, night and weather the map's globe view already draws, what else should it carry?

**What the map has** (visual-style Part II; `src/render/map/`): painted relief with the hillshade; biome patterns (forest stipple, dune ripples, the field grid, tussocks, reeds, cracked ice, rock hatching, the salt crust, karst dots, mineral banding); depth-tinted water with printed coastal lines; the graticule; city glyphs with urban fills; main roads from the Continent band; night with settlement lights; seasonal snow and sea ice; weather clouds; geographic glyphs for mountains, hills, forests and dunes; labels for all of it, the chosen wonders included.

**Options**, in the style's own language (abstract, exaggerate, label):

- (a) **The wonders' glyphs**, which the style already promises and the code does not draw: "a tepui, a falls, a cluster of towers, a caldera", larger than the mountain glyphs around them, with a small star mark, from the Continent band down (visual-style, Natural wonders). Each world chooses few of them, they are its own landmarks, and the models come in the same low-poly language as `glyphGeometry.ts` — a small package.
- (b) **Ocean life at the Globe band**: a faint wave stipple or swell lines on the open sea, so the oceans at full-globe zoom are not flat color — texture, not information; the style keeps weather as the sea's moving mark.
- (c) **Volcano glyphs** on volcanic peaks, a distinct model where the geology knows them — the fact is not in the world graph today, so the physical layer would have to expose it first.
- (d) **A Globe set of glyphs**, so the full globe itself carries 3D marks — against the style's band table, where the Globe band draws continents, oceans, terminator and weather and leaves the glyphs to the Continent band down; the full globe reads by its painted relief.
- (e) **Game marks** (routes, quests, parties) in the saturated colors the geography leaves free — phase 5's, when there is a game to mark.

**Recommendation.** (a): it is promised by the style, missing from the code, and it answers "other icons and 3D models" with what each world already chose; (b) as a spare-hour follow-up if the oceans read flat once the peak icons pass lands; (c) waits on a fact the graph would have to add; (d) and (e) stay as the style has them.

**Decided** 2026-12-15 (the same word: "turn them off by default and we can add them if necessary later"): nothing new on the globe for now — (a) stays unwritten until he asks, (b) stays the spare-hour follow-up if the oceans read flat at full-globe zoom, and (c), (d) and (e) wait as before.

### D-612 · 2026-12-15 · holds · The map's roads hidden by the relief

**Question.** Niklas (2026-12-15, at the peak icons pass): "the roads on the map are good, but they seem to be disregarding Z-values (you can see them through the mountains even if they should be occluded). Any way to make them hidden by terrain, or would that cause too much trouble seeing them?" The overlay layer's materials tested no depth by design ("there is no depth test, so relief and glyphs never hide a line"), so a road drew through any mountain between it and the camera — while the visual style's Roads paragraph already promised the opposite: "draped on the relief below the glyphs, so a building cluster or a mountain covers the road it stands on."

**What the code does** (`src/render/map/overlays/mapOverlayLayer.ts`, `mapScene.ts`). The infrastructure layers — roads, tracks and bridge marks — test the globe's depth from this pass: a new `occluded` option on the overlay layer, on for the lines and the sites, so the relief hides a road behind a hill as the ground does. Each shape keeps its drape (raw height clamped at sea level, exaggerated, lifted 300 m), so nothing dips under the water and nothing fights the surface it lies on; the globe writes depth with a polygon offset, so the lift clears its own hillside. The view's mark (the pointer at where the view is) and the labels keep testing no depth, so both stay readable behind anything.

**Measured** (seed 1983, `SCENE=map`, `VIEWS=cities,city,hamlets`): the before and after pairs in `tools/out/roads-before/` and `tools/out/roads-after/`.

**Options.** (a) As built: occluded roads, tracks and bridges, an always-visible pointer and labels. (b) A debug-window toggle for the occlusion, if he wants both looks at hand. (c) A milder treatment — occlusion only below some altitude — if long stretches vanish behind exaggerated ridges.

**Recommendation.** (a): his worry was "too much trouble seeing them" — with the test exact, a road hides only behind ground that truly stands before it, and the roads on the near side of every hill keep whole; the frames answer it.

**Decided** 2026-12-15 (Niklas, with the package's sign-off: "Signing off, all works!"): (a) holds as built — the roads, tracks and bridge marks stay occluded by the relief, the view's mark and the labels always readable; no toggle was asked for.

## Decisions on WP-2.96a, cutters and seams

WP-2.96 split in two (D-613, open): WP-2.96a builds the cutters and traces the seams, measured on the four seeds; WP-2.96b bakes and stores them with the world and builds the portal and the bore's first ring from them. D-613 to D-616 are open with recommendations; D-617 was reserved and not used.

### D-613 · 2026-12-15 · holds · WP-2.96 split: the seams first, the portal built from them after

**Question.** WP-2.96 as written makes the cutters (bores, sample sites, caves), traces the hole and the seam per opening from the final surface, defines the `Seam` record and its storage, builds the portal and the bore's first ring from the seam, and cuts the discard to the seam's hole. Is that one package?

**What the code has.** The seam is a pure function of a cutter and the final surface; tracing it needs only the CPU twin of the drawn ground, which the tools have (`tools/editsTwin.ts`). Storing it with the world needs the trace in the world's build, where the level-6 data tiles round every portal must be synthesized first (the alignment stage does so for the roads' profile, `networks/fineGround.ts`), and a `GENERATOR_VERSION` bump. Building the portal from it changes the tunnel kit (`render/world/infra/tunnelKit.ts`: the portal block, the lining, the throat's rings, D-463) and the mouths' discard (`tunnelMouthSegments`, `RoadShading.openingHole`).

**Options.** (a) Two packages: WP-2.96a the cutters, the trace, the record and its encoding, the seams of every portal of the four seeds measured against the done-when's first clause, the seams in the debug lines of the render preview; WP-2.96b the trace in the world's build and the seams stored with the world, the portal and the bore's first ring built from the seam, the discard cut to the seam's hole, the screenshot set with the kit on the seam. (b) One package, as written. (c) Three: the storage on its own.

**Recommendation.** (a), as built and handed over: WP-2.96a changes nothing the app draws or stores, so it is reviewed on its measurements and its debug renders; WP-2.96b is the visible change, reviewed on the renders and in the browser.

**Decided** 2026-12-15 (Niklas, signing off WP-2.96a: "I accept your recommendations for the decisions."). Holds as recommended: (a), the split as built.

### D-614 · 2026-12-15 · holds · The bore's cutter: its profile, its floor and its sweep

**Question.** D-498 makes a bore's cutter "the swept arch profile along the bore line", sampled as D-260's chords. Which profile, where is its floor, and how are the chords joined?

**What the code does** (`edits/cutters.ts`, `networks/tunnels.ts`'s `boreCutter`). The profile is the bore's own (`profileHeight`: the half-width at the floor, walls 3.2 m to the springing, an arch rising at most 2.8 m), the lining's opening and the width the passage discard keeps to today (its chords hold half the bore less the 0.3 m margin, which the shader grows back), with no margin of its own. Its floor stands `OPENING.below`, 1 m, under the design, so the cutting's paved floor never lies on the cutter's boundary and the seam's sill is the face's line across the floor. The chords are the record's own points and stations no more than 8 m apart on the kit's floor line (`tunnelPoint`), from the face up to 80 m in (or to the other face), capped at the face and open beyond. Each section is plumb, as the kit's rings stand: the profile's height along the radial up at the floor point, its offset along the section's level right. At a joint the section is the miter's, and along a chord it turns from one joint's to the next.

**Options.** (a) As built. (b) D-260's chords as the discard has them, each a straight prism overlapping its neighbors by 2%: a wedge opens on a bend's outside. (c) Straight prisms mitered at the joints: the first build; where a graded floor turns, the two prisms' floors meet the miter at different heights, and nine portals of seed 1983 had seam vertices up to 9 cm off the cutter (the bisection found the step, not a zero). (d) The lining's straight chord frame for its first 10 m (D-463's throat), the swept arch beyond: the hole would follow the portal block the kit places today.

**Recommendation.** (a): continuous, exact on its zero set (the profile's distance solved to a micrometer), and the kit's own section; (d) belongs to WP-2.96b's question of what the portal is built from (D-616), where the lining should follow the seam rather than the seam the lining.

**Decided** 2026-12-15 (Niklas, signing off WP-2.96a: "I accept your recommendations for the decisions."). Holds as recommended: (a), the continuous plumb sweep as built.

### D-615 · 2026-12-15 · holds · The surface a seam is taken from, and where it is traced

**Question.** P-042 takes the seam from "the final surface (after the stack, the settle pass and the render detail, through the CPU twin)". Which surface, and where is the trace run for storage?

**What the code does.** The tools trace it on the drawn ground's CPU twin at level 12 (`tools/editsTwin.ts`: the level-6 data tiles, the render detail's octaves as the finest level draws them, the edits as the app builds them, the banks carved by the ground), without the settle pass's residual, which the app leaves off (D-580). The trace takes its height function from the caller (`traceSeam`), so any surface serves. On this machine (lavapipe for the data tiles, the trace on the CPU) a portal takes a median 0.3 to 0.4 s a seed and at most 2.3 s (seed 4), 3,200 to 3,600 evaluations of the surface and the cutter at the median; a seam stores in about 1.4 kB (90 kB for seed 27's 62 portals, 320 kB for seed 1983's 230, 367 kB for seed 4's 254).

**Options.** (a) WP-2.96b traces every portal in the world's build, after the alignment, from the level-6 data tiles round each portal (synthesized as the alignment stage synthesizes the profile's, then read in a worker through `drawnGroundSampler` and the edits), and stores the seams with the world's record (`encodeSeams`; `GENERATOR_VERSION` bumps); a change to the stack, the render detail or the alignment retraces them. (b) Trace at load in the app, as the settle pass bakes (D-578): no storage, about a minute of a cold load on this machine's CPU for 230 portals, and the data tiles round every portal at load. (c) Trace per portal when its tile is first drawn: no cost up front, but the seam would not exist for the checks of a world (D-501).

**Recommendation.** (a): P-042's offline generation (D-490) and D-500's baked records; the seams are small, and the checks of every world (WP-2.99) read them.

**Decided** 2026-12-15 (Niklas, signing off WP-2.96a: "I accept your recommendations for the decisions."). Holds as recommended: (a), the seams traced in the world's build and stored with the world (WP-2.96b, with a generator bump).

### D-616 · 2026-12-15 · holds · What the portal is built from: the hole runs about 9 m over the lining

**Question.** P-042: "the portal's rim and the bore's first ring end on the seam's vertices". What does the measured seam ask of the portal?

**What the measurements show** (`tools/seams.preview.ts`, `tools/out/wp296/seams/`). Every hole starts at the face: the seam's sill is the face's line across the floor, at the floor. Behind it the mouth's cone rises 1 : 1, so the hole runs up the walls and over the arch to where the slope clears the crown: a median 8.7 to 8.8 m into the hill on each of the four seeds (most 18.4 m on seed 1983, 49.5 m on seed 4 where a bore runs under shallow ground), 60 to 69 m² of hillside inside the bore's profile at the median. The kit's portal (`tunnel-portal`) is a headwall at the face and a block 10 m deep, its top drawn where the discard opens the hill; the seam lies along that block's top and sides, hidden from the road behind the headwall. Today's drawn ground stands off the seam's vertices by a median 0.44 to 0.47 m at level 12 and 5.4 to 7.2 m at level 9 across the four seeds (the worst 8.8 m at level 12 on seed 1983 and 22.5 m at level 9 on seed 4, at steep faces), the gap WP-2.97's patches close.

**Options.** (a) The lining is built from the seam: its soffit is the cutter's own surface, so the bore's first ring is the seam itself, and the lining's outer face (the dressed stone the hill opens onto) runs from the face to the seam's back; the headwall stays at the face as dressing (D-499). (b) The face moved in to where the hill clears the crown, the cutting carried on as an open cut with retaining walls to it: the hole shrinks to the arch's own outline, at the cost of walls D-456 took out. (c) The cone steepened behind the face so the hill clears the crown sooner: the stack changes for every portal.

**Recommendation.** (a) in WP-2.96b, judged on the screenshot set; (b) and (c) only if the lining's top reads poorly from above.

**Decided** 2026-12-15 (Niklas, signing off WP-2.96a: "I accept your recommendations for the decisions."). Holds as recommended: (a), the lining built from the seam in WP-2.96b, the headwall at the face as dressing; (b) and (c) only if the lining's top reads poorly from above.

## Decisions on WP-2.96b, the seams stored and the portal built from them

WP-2.96b was built whole, not split: WP-2.96c and D-622 were reserved and not used. D-618 to D-621 are open with recommendations.

### D-618 · 2026-12-15 · holds · The trace's cost in the world's build

**Question.** D-615 (a) traces every portal's seam in the world's build. What does it cost a load, and does it need more than the alignment pool?

**What the code does.** After the alignment and before the settle pass (`seamsOf` in `src/app/main.ts`, `bakeSeams` in `src/world/networks/seamBake.ts`), on a world's first build or when its roads are aligned again, the stage synthesizes the level-6 data tiles round the portals on the GPU (shared by tasks of up to six portals), and the alignment pool's workers trace them, each task carrying only the edits and channels that reach its tiles; the seams are stored with the world's record, so a cached load decodes them (a few milliseconds) and traces nothing. The build screen shows the step as _Tunnel seams_ and the timing report as its own phase. Measured on the cloud container's CPU with lavapipe for the tiles (`tools/seamStore.preview.ts`, `tools/out/wp296b/store/`): seed 1983's 230 portals take 71 s summed over the tasks, which the pool's dispatch makes 24 s on three workers and 11 s on seven, plus 3.5 s of data tiles; the slowest task 2.6 s and the slowest portal 0.7 s; nearly all the time is the edit stack's evaluation at the trace's 3,200 to 3,600 points a portal (about 80 µs a point; the ground and the cutter are 5 and 2.5 µs). The reference laptop (D-077) runs the pool at 8 workers (`ALIGN_POOL_MAX`) on faster cores: about 5 to 10 s at a first build, not measured. The other seeds are in the handover. Measured on the reference laptop (2026-12-15, seed 1983, a world's first build in the app): 214 portals in 5.4 s on 8 workers, 37.4 s summed, 26 data tiles, no ground lookup outside them; the alignment before it took 57.5 s and the whole world 121.4 s.

**Options.** (a) As built: the trace on the pool at the first build, stored. (b) Traced in the background after the world opens, the portals nearest the player first, each mouth keeping the kit until its seam comes; no wait at all, but a mouth changes its look once while the player may be watching, and the world's checks (WP-2.99) wait for the bake. (c) The surface the trace reads baked once per portal on the GPU (the detail kernel's own heights on a 0.25 m raster round the mouth) and the trace run on that raster: the cost falls to the tiles' synthesis, at the price of a second path for the trace's surface that must agree with the CPU's within its millimeter.

**Recommendation.** (a): under a minute on this machine even on three workers, 5.4 s on the reference laptop, and only on a world's first build; (b) only if it costs more than 15 s there, which it does not.

**Decided** 2026-12-15 (Niklas, signing off WP-2.96b). Holds as recommended. The G14 traced seed 1983's 214 portals in 5.4 s on 8 workers.

### D-619 · 2026-12-15 · holds · The lining built from the seam: its stone ends on the seam

**Question.** D-616 (a) builds the lining from the seam. Where does its dressed stone end inside the bore, and how does it meet the hill?

**What the code does** (`src/render/world/infra/portalLining.ts`, `tunnelKit.ts`). A mouth with a seam is built without the kit's 10 m block. Every seam vertex on the bore's walls or arch (within 2 mm of the cutter, and not on its floor a meter under the road) is placed in the tube's own coordinates — λ round the profile, g the arc in from the face — and the runs of such vertices, closed along the face, bound the patch of the tube the hill leaves open. The **soffit** is the cutter's surface over that patch, dressed stone (`#9D9486`, the stone layer) on a scanline mesh of 0.5 m columns and 1 m rows with every seam vertex a corner; the **extrados** is the same patch 0.3 m outward, the offset the lesser of 0.3 m and the distance to the seam, so it meets the hill on the seam's vertices and is lit as outdoors (its points carry an arc length outside the face). The rest of the tube from the face to the first rough ring, 3 m past the hole's reach, is the **throat's rock** in the bore's patches and soot, blending over its last 2.5 m to the ring's jittered polygon and the kit's frame. A new spec, `tunnel-headwall`, stands at the face as dressing: the kit portal's face, 1.6 m deep, its opening 5 cm inside the bore's. So inside the bore the stone's edge runs along the seam, diagonally up the walls from the face's foot to where the hill clears the crown, and the rock takes over below and behind it. A tunnel too short for both throats and a ring between them keeps the kit at both mouths (none on the four seeds). Seed 1983: 230 linings, about 5,100 triangles a mouth, 12 s to build them all on this CPU (the renderer builds only the chunks within 2.5 km).

**Options.** (a) As built: the stone ends on the seam inside and out. (b) The soffit's stone carried on under the hill to a straight ring at the hole's reach, so from inside the lining reads as an arch of one depth and the stone's edge on the hill still follows the seam: the extrados unchanged, the soffit's patch the whole tube to that ring. (c) The kit's block kept behind the headwall and only its top trimmed to the seam: the least change from today, but the block's sides stand where the seam does not, the gap D-616 measured.

**Recommendation.** (a) for WP-2.97 to stitch against, judged on the screenshot set (`tools/out/wp296b/`); (b) if the diagonal edge reads poorly from inside, which changes only the soffit and keeps every seam vertex where it is.

**Decided** 2026-12-15 (Niklas, signing off WP-2.96b). Holds as recommended.

### D-620 · 2026-12-15 · holds · The discard reaches past the seam's hole

**Question.** D-616 keeps the discard until WP-2.97, cut to the seam's hole. How far into the hill does it reach now?

**What the code does** (`tunnelMouthSegments`, `tunnelInteriors` in `networks/tunnels.ts`). At a mouth with a seam, the openings into the hill run from the face to the hole's reach (`portalSeamReach`, the furthest seam vertex along the bore) and 1 m more (`TUNNEL.holePast`), but never less than the 15 m of D-456 (`TUNNEL.open`), in as many chords as before for their length, in the terrain shader's discard and the walker's ground layers alike (`TerrainEdits.setInteriors`, `InfraScene.setTunnelHoles`); a mouth without a seam keeps the 15 m. So the discard lengthens only where a hole reaches past 14 m, under shallow ground (at most 22.4 m on seed 1983, 50.7 m on seed 4), where the kit's 15 m left a band of drawn ground inside the bore. The package first cut every seamed mouth to its hole and 1 m more, at least 2 m, so most discards shortened from 15 m to about 10 m. Past the hole the true ground stands over the crown, but a coarser level's drawn ground, several meters off at level 9 (D-616), can still sag into the bore there, and the 15 m of discard is what keeps it out of the view through a tunnel; the shorter cut was not judged on renders before it was changed back.

**Options.** (a) As built: the hole and a meter, never less than 15 m. (b) Cut to the hole and a meter alone, as first built: the shorter discard is truer to the seam, at the risk of the coarse ground showing inside the bore past it until WP-2.97's patches draw the seam at every level. (c) Capped at 15 m as before: the deep holes again show the drawn ground through the lining's soffit.

**Recommendation.** (a): the discard only ever removes ground inside the bore's own profile, where no true ground is; WP-2.97 retires it for the stitched patches.

**Decided** 2026-12-15 (Niklas, signing off WP-2.96b). Holds as recommended.

### D-621 · 2026-12-15 · holds · The frozen contract's pinned version and the seams' generator bump

**Question.** WP-2.110d pinned the contract with phase 3 at generator 30 (P-046, D-601): `tests/contract.test.ts` fails when `GENERATOR_VERSION` moves, and the pin moves only by a commit that names Niklas's approval. WP-2.96b bumps the generator to 31 because the world's record now stores the seams. Does the pin move?

**What the code does.** `GENERATOR_VERSION` is 31 and `PINNED_VERSION` stays 30, so the contract's first case (_pins the generator version the digests were taken at_) fails; its other five cases pass at 31 — the coarse fields, the graph and the 10,000 sampled heights of seeds 1983, 4 and 7 give the pinned digests unchanged, since the seams change nothing the historian or the director reads (they are the renderer's and the walker's, read beside the graph and the height function).

**Options.** (a) Move `PINNED_VERSION` to 31 with the digests unchanged, in the commit that names his approval. (b) Let the pin follow the digests: the version case passes whenever the digests still match, so a bump that leaves the contract alone needs no approval (the test changes its rule, which itself wants the approval). (c) Store the seams under their own version beside the world's record instead of bumping the generator: the cached worlds would trace their seams at the next load without being built again, and the contract's pin would not move; the generator bump would then mean only what moves the world layer.

**Recommendation.** (a) at the sign-off, as the contract asks; (c) is worth weighing for later stored records of the renderer's, so that the generator's version tracks the world layer alone.

**Decided** 2026-12-15 (Niklas, signing off WP-2.96b). Holds as recommended. `PINNED_VERSION` moves to 31 with the digests unchanged in the sign-off commit.

## Decisions on WP-2.110a, the art loop's measurement

WP-2.110a splits in two (D-623): the measurement side keeps WP-2.110a with D-623 to D-627; the runner side takes WP-2.110e with D-628 to D-632, reserved 2026-12-15 and built once the measurement side lands.

### D-623 · 2026-12-15 · holds · WP-2.110a splits: the measurement first, the runner as WP-2.110e

**Question.** WP-2.110a as written builds the loop's whole infrastructure: the capture with depth, the sky mask and the frame's parameters; the alignment; the metrics; the sheets; the gates runner; the state formats; the supervisor; the OpenCode configuration and the serving recipe. Is that one review sitting?

**What the code has.** The process splits a package too large for one review sitting before it starts (`CLAUDE.md`, Development Process); WP-2.96's split (D-613) is the precedent. The measurement side is pure reading of images — unit-testable on synthetic pairs, reviewed on its tests, its metrics on a known pair and its sheets — while the runner side needs Niklas's computer, the cluster's API key and the loop's account, and reviews on the dress rehearsal.

**Options.** (a) Split: WP-2.110a keeps the capture, the alignment, the metrics and the sheets with D-623 to D-627; the gates runner, the path check, the state formats, the supervisor and the configuration become WP-2.110e with D-628 to D-632. (b) One package, built in two halves and signed off once.

**Recommendation.** (a): two small sittings, two sign-offs, and the measurement side can be verified — a hand-made tuning change measured and sheeted — without any of the runner side's accounts.

**Decided** 2026-12-15 (Niklas, in chat: "Split then. Let's go!"). Holds as recommended.

### D-624 · 2026-12-15 · holds · The capture's sidecars: the depth code, the sky mask and the frame

**Question.** P-046, Section 1, has the capture carry "its linear depth, for the depth bands; a sky mask; the frame's parameters". What format, and how does depth survive a renderer whose output transform sits after every material?

**What the code does** (`tools/artloop/depth.ts`, the still write of `tools/render.preview.ts`, `tools/biomeShots.capture.mjs`). Beside each still `<id>.png`, with `DEPTHPASS=1` (the capture's default): `<id>-depth.png`, whose RGB packs the view depth as a 24-bit linear code against DEPTH_FAR = 4,000,000 m, and `<id>-sky.png`, 255 for the sky and 0 for the ground; `<id>-frame.json`, the shot's own record plus the capture's size, MSAA, quality and date. The depth pass draws the frame once more through the scene with `scene.overrideMaterial`, which replaces each material whole but grafts its `positionNode`, so displaced grass and exaggerated terrain land where the still shows them, and restores every node per object. Because r187 composes the frame's tone curve and the sRGB output encode after all materials (the renderer's output transform, `NodeMaterial`'s `getOutput` hook), the pass renders its one frame with `renderer.toneMapping = NoToneMapping` and `renderer.outputColorSpace = LinearSRGBColorSpace`, both saved and restored: the packed bytes reach the canvas unchanged, and `depthCode` is a plain integer read with no sRGB step anywhere. `tests/gpu/depthCapture.test.ts` pins the exact packed bytes at six distances under AgX, the sentinel, the mask and the full restore (2/2 on the GPU).

**Options.** (a) As built: one extra frame per shot, the code packed in the image, the sky by a second pass and the frame's parameters as JSON. (b) A depth texture written as float EXR: a new codec for little gain, and the canvas readback is already byte-exact without one. (c) Reading depth from the GPU buffers directly: Dawn's readbacks come back as RGBA8 canvases here, so the packing is the honest route.

**Recommendation.** (a), as built. The format is locked with the metrics: the loop's iterations never edit `tools/artloop/metrics/` or the capture.

**Decided** 2026-12-15 (Niklas, signing off WP-2.110a: "Signing off."). Holds as built.

### D-625 · 2026-12-15 · holds · The bands' metrics in OKLab, and how two images' bands compare

**Question.** Which figures does the loop measure per band, and what makes "before and after differ" and "after sits at its concept" concrete?

**What the code does** (`tools/artloop/metrics/`, locked: the loop's iterations never edit it). Bands from the depth and the mask (P-046, Section 3): near 0–50 m, middle 50 m–1 km, far 1–10 km, horizon past 10 km, sky by the mask. Per band: the mean color, whose ΔE is the gate's mean figure; the color distribution, compared by sliced Wasserstein-1 over 16 fixed Fibonacci-sphere projections at 256 quantile levels, band sampling capped at 8,192 pixels by a deterministic stride; lightness's 5/50/95 percentiles and RMS contrast; the chroma and hue of the mean; the fog extinction fitted per band as c(d) = c₀·e^(−σd) + c_h·(1−e^(−σd)) in linear light, σ the median of −ln t / d over the band's sampled pixels, the clear reference the nearest ground band with pixels (the near band on a walk, the middle on a vista) and the target the horizon band's mean, else the far band's; edge softness as the lightness gradient's energy and the Laplacian's variance over the band's interior. Across the ground bands: the chroma slope per decade of mean depth (least squares) and the wrapped hue shifts between consecutive bands. The whole frame's darkest decile mean lightness stands for D-605's shadow figure. All color work is forward-only OKLab from sRGB bytes.

**Options.** (a) As built. (b) Perceptual ΔE2000 between the means: heavier, and the gate's linearity in OKLab units is easier to reason about at ×100. (c) The palette distance against a k-means of the band instead of sliced Wasserstein: an extra tuning knob the loop would then tune.

**Recommendation.** (a), as built. The figures are the ones P-046, Section 3, names; the sampling and the projections are fixed so a comparison never depends on a seed.

**Decided** 2026-12-15 (Niklas, signing off WP-2.110a: "Signing off."). Holds as built.

### D-626 · 2026-12-15 · holds · The concept alignment's figures

**Question.** How close must a concept's frame sit to the still's before it can serve as a metric target (P-046, Section 1: a concept that fails stays usable for review sheets but gives no metrics)?

**What the code does** (`tools/artloop/metrics/alignment.ts`). The concept is decoded at the still's size; the still's horizon row is the median, over its columns, of the first ground row of its sky mask; the concept's is its strongest horizontal edge row (gradient energy per row, smoothed, the argmax); the edge maps are block means at about 320 columns, compared by Pearson correlation over the best integer shift, at most 32 px, which is applied to the concept's horizon before the offsets compare. A concept that fails alignment is drawn on the sheet and named not aligned, and the gates fall back to D-605's without-concept rule.

**Options.** (a) The horizon within 2% of the height (21 px at 1080) after the shift, and the edge maps' correlation at least 0.5. (b) No horizon figure, the correlation alone: a paint-over may redraw the horizon's line entirely, and the depth bands would then compare different ground. (c) A cross-correlation sub-pixel shift: more machinery than a 2560-wide frame needs.

**Recommendation.** (a). The rehearsal's strict concept of temperate-grassland-vista passes it (the horizon matched within a row after the shift, the correlation 1.0); a stricter figure can only come from watching the first live iterations reject concepts that look fine.

**Decided** 2026-12-15 (Niklas, signing off WP-2.110a: "Signing off."). Holds as recommended: the horizon within 2% of the height after the shift, the edge maps' correlation at least 0.5.

_Measured 2026-12-16 (D-651's sample)._ The figures cannot be satisfied on hazy or flat-water scenes: each still fails its own horizon check — its strongest edge row 187 px (moorland), 37 px (beach) and 255 px (cloud-forest) from its mask-median horizon against the 21 px gate — so alignment certifies fidelity only where the skyline is flat, and the correlation floors at 0.44–0.46 on the flat-water shots (reproduced twice on beach; the miss lives in the ground region, the sky correlating at 0.72). Parked for the per-zone era, when concept-judged targets on these shots carry weight: the horizon against the still's own skyline envelope (the mask's p10–p90 band plus a margin) instead of its median, the still-fails-itself control as the acceptance test, and a texture line in the paint-over prompts (the ground's speckle, the water's sparkle) against the correlation floor. The diagnostic that measured this (`tools/artloop/alignDiag.preview.ts`, replicating the locked steps and drawing the rows they crown) lives on the art loop's branch. alignment.ts's header names D-624 for the figures — stale; the figures are this entry's, and the one-line fix to the locked file goes with the revision when it comes.

### D-627 · 2026-12-15 · holds · The comparison sheets: what one shows, and where they live

**Question.** What does the review of one iteration look at, and how do the sheets reach Niklas without `main` growing every iteration (D-608)?

**What the code does** (`tools/artloop/sheet.ts`, `tools/artloop/measure.preview.ts`). One WebP per shot, in the contact sheets' pixel font: before, after and the aligned concept side by side; per band two chips of the means, the pixel count, the ΔE of the change and of the after against the concept, the sliced Wasserstein, the lightness percentiles, RMS contrast, chroma, fog extinction and edge figures (all ΔE and Wasserstein figures ×100, D-605's convention), the failed gates marked in the margin; the chroma slope, the hue shifts, the shadow line and the alignment verdict. A regression grid lays before and after thumbnails per shot with each shot's worst band. The measure runner writes the per-shot JSONs under `tools/out/artloop/T-nnn/` (P-046, Section 7, gitignored) and the sheets under `docs/art-loop/review/T-nnn/`, committed on the task's branch and left out of the merge (D-608). `docs/art-loop/gates.json` carries D-605's figures as data and is locked with the metrics.

**Options.** (a) As built. (b) The sheets as HTML with linked crops: lighter to skim, but another format for the loop to render and the journal to reference.

**Recommendation.** (a), as built; the rehearsal's T-001 sheet and grid are committed on this branch as the proof.

**Decided** 2026-12-15 (Niklas, signing off WP-2.110a: "Signing off."). Holds as built.

## Decisions on WP-2.97a, the openings overlapped

D-633 records Niklas's split of WP-2.97 (2026-12-15). D-634 to D-637 are open with recommendations.

### D-633 · 2026-12-15 · holds · The joins at a mouth overlapped before they are stitched

**Question.** WP-2.97 as planned (D-499, D-506, D-509) joins the drawn ground to a mouth's seam by stitched patches per seam and per level. Is that the first step, or can the joins be hidden more cheaply?

**Decision** (Niklas, 2026-12-15). WP-2.97 splits. WP-2.97a hides every join between the drawn ground and a portal's fixed geometry by overlap at every level: skirts on the paving's edges, wing walls and footings from model specs in the headwall's style, the terrain's discard kept inside the lining, and the blue strip along a cutting road's edges found and closed. WP-2.97b, the stitched patches as planned, follows only if the overlap, once reviewed, leaves gaps that matter.

**Rationale.** Overlap is a few model pieces and a shading rule, and it covers most of the gap the eye sees at the levels the player is near; the patches are a new mesh path per seam and level. The review of the overlap shows where, if anywhere, the patches are still needed.

### D-634 · 2026-12-15 · holds · The paving's kerbs and skirts

**Question.** The sett apron and the cutting's paved floor (the "square plane" Niklas saw) lay on the drawn ground with bare edges: where a level's facets sag under them, their edge stands in the air and the sky shows under it. How does the paving meet the ground?

**What the code does** (`pavedFloor` and `PAVING` in `src/render/world/infra/tunnelKit.ts`). The floor from the face to the cutting's or the apron's outer end is one mesh at the kit's stations: a center strip (setts on the apron, the road's color beyond) to a kerb on each side, 0.35 m wide and 0.25 m high, its inner face 0.1 m inside the cutting box's side, so the box's slot ends against stone; past the kerb a verge to the floor's half-width, and from there a skirt falling 3 m under the floor with a batter of 0.15, round the outer end too; the face end is capped. Measured on the four seeds against the drawn ground of levels 12 to 9 (`tools/joins.preview.ts`; the figures in WP-2.97a's handover): at levels 12 and 11 the skirt's foot lies under the drawn ground everywhere but at three portals of the four seeds, where the true ground falls away beside the mouth; at level 10 it leaves a gap at up to four portals a seed, at level 9 at 3 to 58.

**Options.** (a) As built: kerbs and a 3 m skirt. (b) A deeper skirt (4 to 5 m): closes most of level 9's gaps at the price of more of the skirt seen where a bank falls away beside the cutting. (c) No kerb, the skirt alone: the box's slot then shows along the road's edge at the coarse levels.

**Recommendation.** (a); (b) if the review sees gaps at level 9 from the distances where level 9 is drawn round a mouth (several hundred meters), where a gap of a meter is a few pixels.

**Decided** 2026-12-16 (Niklas, signing off WP-2.97a: "I am signing off on it; awesome!"). Holds as recommended.

### D-635 · 2026-12-15 · holds · The hole the terrain opens kept inside the lining (D-620 revisited)

**Question.** D-620 lets the discard reach the seam's hole and 1 m more, at least 15 m. The lining's extrados ended on the seam, thinning to nothing there, so where a level's drawn ground sags under the seam the discard's edge and the lining's back met nowhere: the dark crescent over some linings from above. Where does the lining's back end, and how far does the hole reach?

**What the code does** (`liningSurfaces` in `portalLining.ts`, `mouthOpenReach` and `TUNNEL.archInset` in `networks/tunnels.ts`). The discard's reach is D-620's, unchanged (`mouthOpenReach`, shared by the openings and the kit). The extrados now covers the whole tube from the face to that reach and 0.5 m more (`LINING.coverPast`), not just the seam's patch, its offset rising to the throat rock's clearance (0.75 m, `LINING.roughClear`) over the throat's blend so the rough rock's jitter never pokes through it; it is drawn on every side of the bore, the parts under the hill hidden by the hill. The bore's openings hold their arch 0.15 m under the margin's (`archInset`), so the discard's arched edge falls inside the lining's thickness. `tests/joins.test.ts` checks on sample tunnels that every point of the opening lies inside the extrados.

**Options.** (a) As built: D-620's reach, the lining's back over all of it. (b) D-620's option (b), the hole cut to the seam and 1 m: with the back covering the hole either reach is hidden, and the shorter one discards less; the coarse ground sagging into the bore past the seam is then covered by the back only to the seam's reach. (c) The back ending on the seam as before: the crescent stays.

**Recommendation.** (a): the back costs a few hundred triangles a mouth and makes the discard's extent invisible from outside at every level.

**Decided** 2026-12-16 (Niklas, signing off WP-2.97a: "I am signing off on it; awesome!"). Holds as recommended.

### D-636 · 2026-12-15 · holds · Wing walls and the headwall's footings

**Question.** The headwall's sides and feet stand on the drawn ground; where a coarser level sags beside or under them, the sky shows past their ends. What covers them?

**What the code does** (`src/data/models/tunnel-wingwall.json`, `tunnel-headwall.json`, `wingWallPlacement` and `WING` in `tunnelKit.ts`). A new spec, `tunnel-wingwall`, in the headwall's masonry: a wall 0.45 m thick and 6 m long falling from 6 m to 3.1 m high with a coping and an end pier, its foot 5 m under the floor; one stands at each side of every seamed portal, against the headwall's outer pilaster (tucked 0.4 m into it), splayed 30° out from the face, lit as the outdoors. The headwall's jambs and pilasters reach 5 m under the floor (a meter before). On the four seeds the footings meet the drawn ground at every sample at levels 12 and 11, and at 99.7 to 99.9% at level 10.

**Options.** (a) As built. (b) Wing walls only where the drawn ground at a level falls more than a figure below the headwall's corner, so most mouths keep their bare face; another rule per level, and a mouth would change its look as its level changes. (c) Return walls along the cutting's banks to the cut's end: more masonry, and the cuttings' banks are the ground's own by D-456.

**Recommendation.** (a), judged on the renders (`tools/out/wp297a/`): the wings read as a portal's ordinary masonry and hide the corners at every level.

**Decided** 2026-12-16 (Niklas, signing off WP-2.97a: "I am signing off on it; awesome!"). Holds as recommended.

### D-637 · 2026-12-15 · holds · The blue strip: the cutting's boxes shut at the finest level, and the mouths' back faces as earth

**Question.** A blue strip ran along the cutting road's edges (Niklas, 2026-12-15). What is it, and how is it closed?

**What the code does.** The cause: the cutting's discard box (D-456) is as wide as the throat, half the bore plus 0.3 m (4.3 m on a local road), while the paving is 4.5 m from the axis and the finest level's 3 m facets carry the banks' foot inside 4.3 m; so the box cut the drawn bank into a vertical slot over the paving's edge, and the terrain, drawn one-sided, showed the sky (the dark blue under the horizon) through it. At coarser levels the box cut wedges out of the hill's flank the same way. Now (`updateOpenings` in `terrainRenderer.ts`, `OPENING.cuttingCoarse`): a cutting's box past the face opens only where the drawn ground's error at its ends reaches 0.25 m, which the finest level's does not, so at level 12 only the face's box opens and the banks stand whole on the paving; at coarser levels, where the chords hump over the road, the boxes open as before. The kerb hides a slot up to 0.25 m. The tiles drawn with openings draw their back faces too (`mouthBacks`), shaded as the dark earth of a cut (`MOUTH_BACK`, albedo 0.14, 0.11, 0.08, lit by the sky and a third of the sun), so any slot left shows earth instead of sky where the view through it meets the hill's underside. Where a coarser level's ground humps over the paving and the view looks down and outward through the box's hole, it passes over the kerb and the skirt into the space under the hump, where no surface is, and still meets the sky's color below the horizon: on seed 1983's portal 46 from 30 m above at level 10 the strip is a third smaller than before (2,059 pixels against 3,075 of 518,400) but not gone; only geometry standing in that space at that level, which the stitched patches are, closes it. `?cutBoxes=1` opens every box as before; `?mouthBacks=0` leaves the back faces out (both also in the render preview: `CUT_BOXES=1`, `MOUTH_BACKS=0`).

**Options.** (a) As built. (b) Every box kept open and only the back faces drawn: the slots stay, dark instead of blue. (c) The box narrowed to the paving's inner kerb at the finest level: the slot moves behind the kerb, but the box's width is what clears the throat's airspace at the coarse levels (D-456). (d) The boxes past the face shut at every level: no slot and no strip anywhere, but at the coarse levels, several hundred meters off, the drawn hill humps over the cutting's road and buries the paving short of the portal, as before WP-2.83a.

**Recommendation.** (a). At level 12 the slot is gone except over the face's box, where the kerb covers all but a few at most 0.6 to 0.8 m high; at levels 11 to 9 the slots are earth-colored where the view meets the hill's underside, up to several meters high where a coarse level's hill humps over the road, and a strip of the sky's color remains where the view passes under the hump; both only the stitched patches (WP-2.97b) remove, or (d) at the price of the buried road.

**Decided** 2026-12-16 (Niklas, signing off WP-2.97a: "I am signing off on it; awesome!"). Holds as recommended.

## Decisions on WP-2.98a, the contact seams overlapped

D-638 records the split of WP-2.98 and Niklas's direction of 2026-12-16. D-639 to D-641 are the package's own choices. All four are open with recommendations. D-642, which follows, is the page-close fix's, drawn from the same reservation.

### D-638 · 2026-12-16 · holds · The contact seams overlapped before they are stitched

**Question.** WP-2.98 as planned stitches the fixed meshes that meet the drawn ground without a hole (bridge abutments and piers, retaining walls, footpath steps, foundations) to it, with planar pads under settlements (D-507). Is that the first step, or can the joins be hidden more cheaply, as WP-2.97a hid the portals'?

**Direction** (Niklas, 2026-12-16, with the "Practical first" working rule in `CLAUDE.md`): prefer the practical fix, overlap, and keep the exact one as the fallback.

**What the code does.** WP-2.98 splits like WP-2.97 (D-633). WP-2.98a hides the joins by overlap: every footing and plinth reaches under the lowest drawn ground of its footprint far enough to stay under the coarser levels' facets (D-639, D-640). WP-2.98b, the stitched seams and pads of D-505 and D-507, is parked and returns only if WP-2.98a's review shows gaps that matter.

**Recommendation.** Hold the split. On the four seeds the overlap leaves no gap at levels 12 to 10 and four of about 29,000 parts with one at level 9 (WP-2.98a's handover); stitching would add a mesh path per footprint and level for those.

**Decided** 2026-12-16 (Niklas, signing off WP-2.98a: "Agree with your recommendations. The bridges look great. I see no problems anymore."). Holds as recommended. WP-2.98b stays parked: "Exact stitching can be parked; it is likely not needed."

### D-639 · 2026-12-16 · holds · Bridge footings on the drawn ground under each footprint

**Question.** The bridge kit stood each pier and abutment on the alignment record's ground interpolated along the line. The record's points at a bridge are up to 410 m apart, so over a valley a pier between two points stood on a straight line between their grounds: up to 120 m over the true ground on seed 7 and 25 m on seed 1983, and 15% of the pier stacks and 4% of the bents of the four seeds stood in the air at every level. Rope landings stood where the gate fell, up to 50 m in the air where a rope bridge meets a trestle or arches over a gorge. What do the footings stand on, and how deep do they go?

**What the code does** (`FOOTING`, `DeckPath.under` and the rope gates in `src/render/world/infra/bridgeKit.ts`; `groundFor` in `bridgeLayer.ts`). The bridge layer builds a structure only once the data tiles under its line are in (every 10 m along it and 15 m to each side; until then it counts as pending), and hands the kit the drawn ground's finest surface (`surfaceSampler` at the finest tile level, as the city layer's ground). Each footing stands on the lowest ground under its footprint (a 3 × 3 grid of samples over the pier's lowest tier, an abutment's or a crib's base, a bent's two posts) and reaches under it: a stone pier and its cutwater 12 m (3 m before), an abutment 5 m (2 m), a crib and a bent's posts 4 m (1.5 m). Under each rope landing stands a block of the abutment's masonry, 4.4 by 5.1 m, from 15 m under the lowest ground of the landing's footprint up to its foot (12 triangles a landing, the only new geometry); on level ground it is buried. Without a sampler the kit reads the line's samples as before.

**Options.** (a) As built. (b) The masonry under a landing only where the finest level's ground falls under the landing's foot: no buried blocks, but a landing at a gorge's lip floats at the coarser levels, whose facets sag round the lip (the landings' gaps of 3 to 12 m at levels 10 and 9 in the first build). (c) Footings fitted per level (WP-2.98b's stitching): exact, and a mesh per bridge and level.

**Recommendation.** (a). The part of a footing under the ground is never seen, so the depth costs nothing; the figures are the smallest that close the four seeds' gaps down to level 9 but one pier (11 m, seed 7) and one landing (0.45 m).

**Decided** 2026-12-16 (Niklas, signing off WP-2.98a: "Agree with your recommendations. The bridges look great. I see no problems anymore."). Holds as recommended.

### D-640 · 2026-12-16 · holds · The settlements' plinths reach under the coarser levels (D-507 revisited)

**Question.** A building's plinth went 12 m under the lowest ground under it at the kit level, 4 m in boxes and 1.5 m in prisms; the lowest ground was read at the footprint's corners and center, a tower's and gatehouse's at the spec's nominal size (smaller than the models' own feet: 6.4 against 4 m for a square tower, 9.5 against 7 m for a gatehouse), and the arena and the temple's tower stood on their center. On slopes and over gullies the coarser levels' facets fell under those feet: on the four seeds up to 225 buildings, 16 kit landmarks and 22 wall sections showed a gap at level 9, the worst 25 m. D-507 chose planar pads under the settlements' buildings to make the seam exact. How do the feet meet the ground?

**What the code does** (`PLINTH`, `outlineGround`, `footGround` and `modelFoot` in `src/render/world/city/cityMesh.ts`). Every outline is sampled every 3 m (`FOOT_STEP`); a tower, gatehouse or kit landmark samples the models' own feet (`modelFoot`, the radius of the spec's lowest vertices); the arena samples its oval and rim, the temple's tower its corners; a box without a plinth band draws its walls down to the plinth's depth (the same triangles). The plinths reach 24 m under the lowest ground at the kit level, 20 m in boxes and prisms (`PLINTH = [0, 24, 20, 20]`), deep enough for level 9. No new triangles. D-507's pads are not built: the ground under a building keeps its own shape, and the overlap hides the seam instead of making it exact.

**Options.** (a) As built. (b) D-507's pads (a `set` operator per building in the edit stack): exact seams at every level, the ground flattened under every footprint, a bigger edit stack and a regeneration (`GENERATOR_VERSION`, the contract's digests). (c) Shallower plinths (the first build's 20, 8 and 4 m) with the gaps of levels 10 and 9 (37 and 83 kit buildings).

**Recommendation.** (a); D-507 holds for WP-2.98b if the review asks for exact seams.

**Decided** 2026-12-16 (Niklas, signing off WP-2.98a: "Agree with your recommendations. The bridges look great. I see no problems anymore."). Holds as recommended.

### D-641 · 2026-12-16 · holds · What WP-2.98a leaves

**Question.** The brief names more contact seams than the code has. Which are left, and why?

**What the code has.** (1) Retaining walls do not exist as geometry: the beds' walls (D-571) are terrain, and no fixed mesh meets the ground there; the road banks' toes are terrain too, inside the one height function, so they have no seam. (2) Footpath steps are a structure class (D-505), not geometry; town stairs are painted in the ground's shader. (3) Wing walls and riprap where a bank bends at an abutment are not built: the deeper footings and the abutments' measured gaps (none at levels 12 to 9) did not ask for them. (4) The structure layer's works-yard buildings (instanced, sunk 1.5 m at their center) are not measured. (5) The settlements' prisms beyond 2 km stand on levels 8 and coarser, which the measurement does not reach. (6) At level 9 one pier of seed 7 (11 m) and two kit or box buildings of seeds 4 and 27 (5 and 6 m) keep a gap.

**Recommendation.** Leave (1) to (3) until a retaining wall, step kit or riprap is built (each gets the same overlap then); measure (4) and (5) in WP-2.99's validation; accept (6), drawn only from about a kilometer out.

**Decided** 2026-12-16 (Niklas, signing off WP-2.98a: "Agree with your recommendations. The bridges look great. I see no problems anymore."). Holds as recommended.

### D-642 · 2026-12-16 · holds · The tab that hangs on close: what the page lets go of when it closes

**Question.** Since about 2026-12-14 the tab hangs when Niklas closes it (Windows, Chrome, an RTX GPU, `npm run dev`, seed 1983 at `?goto=tunnel:0`), and only closing the browser ends it. What holds the close up, and what should the page do when it closes?

**Today.** Not reproduced. In Playwright's Chromium on lavapipe (`npm run dev`, seed 1983 with its roads and its stored seams, at tunnel 0), the page closes in 10 to 100 ms once the world shows, in the map, at a town and at the tunnel. What was found: in the dev server the page has a `beforeunload` listener (Vite's client), and Chromium then waits for the page's main thread to finish the task it is in before it closes the tab. Closed 45 s into the load, during the main thread's 70 s of building the scenes, the page took 33 s to close. A plain page with a worker in an endless loop, a looping sound or a 20 s `visibilitychange` handler closed within half a second. So a hang that lasts is the main thread busy without end (or blocked on the GPU process) at the moment of the close; the ambience's loops play on their own audio thread, so the wind going on while the tab hangs fits it. Nothing in the code reviewed loops without end on the main thread (the portal linings' loops, the seams' decode, the stack, the walker's interiors), and the audio and the unload handler are unchanged since the import. Until 2026-12-16 the page's `pagehide` closed the audio and nothing else.

**Built.** `src/app/pageClose.ts`: on a `pagehide` that does not keep the page in the back-forward cache, the steps run once, in order and synchronously, and nothing is awaited — the frame loop stops (`setAnimationLoop(null)`), the build in progress is cancelled (its token, the worldgen worker, every alignment pool's workers: `AlignmentPool.disposeAll`), the audio closes (`close()` not awaited, as before) and the world cache closes (`WorldStore.close`: no world of some 100 MB is written once the page closes). Tests: `tests/pageClose.test.ts`, `tests/worldStore.test.ts`.

**Options.** (a) As built, and Niklas on the laptop: when the tab hangs, Chrome's task manager (Shift+Esc) names the process at full load — the tab (its main thread), the GPU process, or a dedicated worker — and `chrome://crashes` and the console's last lines (`?dev`, Preserve log) say what ran. (b) If it is the tab: a performance recording of the minute before the close, to find the task that does not end. (c) If it is the GPU process: the same at `?detail=0` and at `?align=0`, to tell the detail kernel and the roads' work from the rest.

**Recommendation.** (a), then (b) or (c) by what the task manager shows.

**Decided** 2026-12-16 (Niklas, on the G14: "the tab closes cleanly now"). Holds as recommended.

### D-643 · 2026-12-16 · holds · Review places in the app's places list

**Question.** Niklas (2026-12-16): "Perhaps you should add the test locations for me to see to the list of places so I can easily jump where you want me to go without reloading the world." A handover today gives URLs with `?seed=&lat=&lon=` (or `cam=`), each of which reloads the world. How should a package hand over the places it asks him to look at?

**Today.** Built on `claude/vigilant-bohr-26kl2c`: a place kind `review` (`src/app/places.ts`, `src/app/reviewPlaces.ts`), first in the Places panel (L in the world view) and in the start screen's list. Its places come from a committed file, `src/data/reviewPlaces.json`: one entry per site with the world's seed, the package, the date, a short name, a line saying what to look at, and one pose — `eye` (latitude, longitude, height over the drawn ground, heading, pitch: the free camera stands there with collision on, so it keeps its height over the road the edits draw), `cam` (the free camera's `cam=`, the eye fixed above the sea with collision off, for a cutting or a bore) or `place` (another place as `?goto=` names it, `tunnel:46`, its pose under the review's name). Only the current world's seed's entries are listed, newest package first, labeled `Review: WP-2.98a — rope bridge landing on a stone pier` with the line beneath; `?goto=review:n` jumps to the nth as for the other kinds. Seeded with WP-2.98a's three sites (the rope bridge's landing, the stone arches' abutment, the town on a slope; from the render preview's `seam-rope-a-road`, `seam-arches-a-road` and `slopetown-road`, posed on the world without its alignment record, so the eye stands where those views stood, 1.7 m over the drawn ground) and WP-2.97a's portals (tunnel 0's entry, portal 0; tunnel 23's entry, portal 46, the blue wedge; and portal 23) as references to the tunnel places. A package appends its sites by hand, from the free camera's P (`cam=`), or with the render preview's `REVIEW=<package>` (`REVIEW_NAMES`, `REVIEW_DATE`, `REVIEW_FILE`), which writes the eye of each view it renders into the file. Tests: `tests/reviewPlaces.test.ts`.

**Options.** (a) As built: entries kept in the file across packages, the list growing, the old ones left as a record (the list is grouped by kind and ordered newest first). (b) The same, with a package's entries removed at its sign-off, so the list holds only what waits for review. (c) A list fetched from the branch at run time: not possible on a static site without a server (Rule 8).

**Recommendation.** (b): the list stays short and says what is waiting; the build order's handover keeps the record of where each package looked, and a site worth keeping becomes a benchmark site or a landscape spot instead.

**Decided** 2026-12-16 (Niklas, signing off WP-2.101a: "I checked all the places. All looks good. … Signing off, thanks!"). Holds as recommended. The review places of WP-2.97a and WP-2.98a are removed at this sign-off.

### D-644 · 2026-12-16 · holds · WP-2.101 in two parts

**Question.** WP-2.101 as written holds the analytic brushes, the baked displacement pages for general fields, the warp of the kernel's whole input (heights, materials, the octave fade), the height service, the pins, the forward map and the folding check: too much to review in one sitting (Development Process). Where does it split?

**Today.** Built on `claude/vigilant-bohr-26kl2c` as WP-2.101a: the five brushes as analytic records with closed-form bounds (`src/world/edits/deform.ts`; `BRUSH_LIMITS`, the largest amount of each within D-545), pins (capsules and discs faded by a smoothstep), the composition in priority order, the forward map by Newton's method, layer 0 in `TerrainEdits` (`deform`, `pins`, `tileLists`' `warps` and `pins`, `warpFor`) and in `HeightService` (the unedited ground read at `φ(x)`), the warp of the tile surface's heights and render detail in the detail kernel and its CPU twin (D-645, D-646), the record check (`recordCheck`) and the folding check on the composed map (`foldingCheck`, `checks.ts`), the stress set (`deformStress.ts`), `tools/deform.preview.ts` and `tools/deform.cost.preview.ts`. Nothing in a generated world makes a record yet (the director's set pieces are WP-2.104, the organic roads WP-2.103), so no world's output moves: the contract digests and `GENERATOR_VERSION` (31) stay.

**Options.** (a) One package, as written. (b) WP-2.101a as built; WP-2.101b the baked pages for general fields, the materials, forest, lake, strata and zones read at the moved position, the runtime readers, the octave fade (D-648) and the folding check as one of the build's checks (D-501), before WP-2.103 needs them. (c) (b) without WP-2.101b: the baked pages wait for the first package that needs a general field (WP-2.106's rivers).

**Recommendation.** (b): every piece WP-2.103 and WP-2.104 lean on is in WP-2.101a; WP-2.101b brings the material and the general fields before the organic roads move real ground.

**Decided** 2026-12-16 (Niklas, signing off WP-2.101a: "I checked all the places. All looks good. … Signing off, thanks!"). Holds as recommended. The cost on the G14 (on battery, 15 runs, medians; the stress set over the tile against the edits alone): 2.48 → 2.79 ms at level 8, 1.75 → 1.63 at level 10, 2.31 → 3.42 at level 12. That is the worst case of every brush over one tile, not the 3% bound for a tile without records, which stays unmeasured on a real GPU; WP-2.101b measures both on mains power.

### D-645 · 2026-12-16 · holds · How the tiles warp: a linear step to the data, 40 m per record

**Question.** The detail kernel reads its data tile by sample coordinates on the cube face; a move is a vector in meters. How does a sample find where its ground came from, the same in float32 on the GPU and float64 on the CPU?

**Today (WP-2.101a).** Per sample, the move `m` of the records that reach the anchor's cell (`packDeform`, relative to the anchor so float32 holds millimeters; `dWarp` in WGSL, `DeformField.move` on the CPU) becomes a step in the face's sample coordinates by the projection's linear term: `Δw = |(1, wu, wv)|·(m·U − w·(m·N)) / R` of the face's tangent coordinate `w = tan(π/4·s)`, `Δs = Δw / (π/4·(1 + w²))`, half a face edge of samples per unit of `s` (`tileWarp` in `tileMesh.ts`, `warpAt` in `detailKernel.ts`, the same arithmetic); the remainder is the second-order term, under a millimeter for 40 m. The render detail takes the moved point. A record moves at most `DEFORM.maxMove` (40 m), within the level-6 data tile's border of two 48 m samples, so no read leaves the data; a spline's direction is the weighted mean of its segments' within a blend of a quarter of the reach (and at least four times the move), so its bend cannot fold within the closed-form bound. The twins agree within 0.98 mm on the stress set at levels 6 to 12 (`tests/gpu/detailKernel.test.ts`, _layer 0_), the float32 rounding of the heights as without it.

**Options.** (a) As built. (b) The exact projection on the GPU: `atan` of a float32 face coordinate is a quarter sample off at level 14. (c) Larger moves through a wider border or the baked pages (WP-2.101b).

**Recommendation.** (a); a move over 40 m is a composition of records or a page.

**Decided** 2026-12-16 (Niklas, signing off WP-2.101a: "I checked all the places. All looks good. … Signing off, thanks!"). Holds as recommended.

### D-646 · 2026-12-16 · holds · What layer 0 moves in WP-2.101a

**Question.** D-531 has the tile kernel read every band and the tile's materials at the moved position. What does WP-2.101a move?

**Today.** The heights in both twins (the data, the relief that sets the render detail's amplitude, the render detail itself; the vertex, the slope's and the normals' stencils) and the height service. The strict layers 1 to 5 act where the ground is drawn (D-539). Not moved: the materials (biome color, landform masks, farmland), the forest density, the lake level, the strata and the zones; the parent's page at levels 6 and coarser (the page kernel's surface, unedited); the runtime readers that sample the data themselves (trees, ground cover, grass) and the settle pass's raster. Where a brush moves ground, these stay where they were: a pushed bank keeps the color of the ground it now covers.

**Options.** (a) Move them with WP-2.101b, in both twins and the forest layer's readers. (b) Move only the materials and the forest; leave the lake (pins keep the brushes off water) and the strata (their bed planes are already a function of the drawn height).

**Recommendation.** (a), with the lake left as in (b): a pin holds every lake.

**Decided** 2026-12-16 (Niklas, signing off WP-2.101a: "I checked all the places. All looks good. … Signing off, thanks!"). Holds as recommended.

### D-647 · 2026-12-16 · holds · Rule 12 restated for layer 0 (proposed text)

**Question.** D-531 amends Rule 12 for layer 0; `CLAUDE.md` is Niklas's to change. The proposed text, to replace Rule 12's first two sentences:

> **One ground function, in layers** (D-111, P-042, P-043). Every change to the terrain surface beyond the tile kernel's own synthesis is an operator of the one edit stack (`src/world/edits/stack.ts`). Layer 0 moves the ground sideways: a deformation `φ(x) = x + d(x)` from the five brushes (`edits/deform.ts`), analytic records whose Jacobians stay within D-545's bounds and never fold, pinned off rivers, lakes, wonders and strict cores; the unedited ground drawn at `x` is the ground at `φ(x)`, its height and render detail read there by the kernel, its CPU twin and `HeightService`. The strict layers then act at `x`: a footprint as a signed distance (spline, polygon, disc, capsule), a target, a blend, a falloff and, for a road, a shoulder whose bank is held until it meets the ground. Operators apply in six layers — deformation, landform, formations painted by priority, grading, holds, protection — and commute within a layer. The stack is a pure function of direction and the unedited height at that direction, or for layer 0 at the direction its displacement names, …

the rest as it stands.

**Recommendation.** Adopt it at WP-2.101a's sign-off.

**Decided** 2026-12-16 (Niklas, signing off WP-2.101a: "I checked all the places. All looks good. … Signing off, thanks!"). Holds as recommended. Rule 12 in `CLAUDE.md` restated as proposed in the same commit.

### D-648 · 2026-12-16 · holds · The octave fade by the smallest stretch

**Question.** D-545 divides the kernel's octave fade by the smallest stretch, so a compression of up to 2.5 does not alias the render detail. WP-2.101a reads the render detail at the moved point without it.

**Today.** Not built: the octaves' amplitudes are unchanged under a brush, so where a pinch at its bound compresses the ground by 2.5 the finest octave's 6.25 m wavelength becomes 2.5 m on the ground, under the 3 m vertex spacing of level 12.

**Options.** (a) Build it with WP-2.101b: the smallest singular value per sample from the records' closed forms, the fade divided by it in both twins. (b) Leave it out: the finest octave is centimeters to decimeters high, and the compressed ground is rare.

**Recommendation.** (a), judged first on renders of a pinch at its bound from the road; if nothing shimmers, (b).

**Decided** 2026-12-16 (Niklas, signing off WP-2.101a: "I checked all the places. All looks good. … Signing off, thanks!"). Holds as recommended.

### D-649 · 2026-12-16 · holds · The art loop's first hand-driven tuning run: T-001's sky and shadow levers

**Question.** With the measurement built and rehearsed (WP-2.110a, D-623 to D-627), does the loop's first hand-driven iteration arc on the pilot task T-001, grassland shadows and sky (P-046 §8), move the temperate grassland's render toward its accepted strict concept, and which levers does the first arc use?

**What the code does.** Four iterations on the local branch `artloop-T-001-iter1` (never pushed, D-608), each landed in code, captured with `biomeShots.capture.mjs`, measured against `main`'s capture and the strict concept, sheeted and judged on the gates (D-605); the levers are render-side constants, so the generation contract (WP-2.110d) is untouched. The first landed three levers together, by Niklas's choice: `IN_SCATTER_SCALE` π → 1.6π, the shadow fill `skyLight` 2 → 2.5, and a new `SKY_VIBRANCE` of 0.7 times the sunset curve. Every band moved toward the concept (ΔE ×100 to the concept: sky 20.0 → 13.0, horizon 13.2 → 10.6, far 7.9 → 6.8, middle 3.8 → 3.2), and the gates failed on the shadow clause alone, by 0.0013 — the clause is state against the concept (the darkest decile at or above the concept's minus 3), and `main` itself sits 4.4 under that floor. The second raised the fill to 2.6 and passed: the decile 0.3318, 2.84 under. The third raised the in-scatter scale to 2π: sky 9.6, horizon 9.2, far 6.2, middle 3.0, the sky's chroma holding at 0.036 against the concept's 0.033 through the raise, and its mid-tone response saturating (lightness +0.072 per 0.6π, then +0.033 per 0.4π). The fourth raised the clear-air haze from 0.32 — the look from before's 1/π, kept for the ground's palette — to 0.5: the horizon moved 6.2 and the far band 3.1, the run's strongest single lever; the darkest decile rode the paler distance to 0.3426 (margin 1.76); the fitted far extinction rose from 9.1 to 34.3 ×10⁻⁶/m. The horizon's chroma crossed under the concept's (0.009 against 0.011): more haze now buys lightness by going too white.

**Where it stands.** The gates pass from the second iteration on, with every band still short of the concept: sky 9.6 (the concept's cloud area — its p95 is 0.869 against the render's 0.737 — plus the saturating mid-tone), horizon 7.1 and far 5.0 (lightness and chroma now pull opposite ways under haze), middle 2.9 (grass tone). The candidate is parked on the branch with its four sheets and JSONs, the sheets committed on the branch and left out of the merge (D-608); `main`'s look is unchanged. The rehearsal's painted-saga branch (`artloop-T-001-rehearsal`) stays parked beside it, to build on or drop when tuning resumes.

**Decided** 2026-12-16 (Niklas, choosing to park and wrap up after the fourth iteration passed). Holds as decided.

### D-650 · 2026-12-16 · holds · What the regression set says about the loop's global levers

**Question.** The pilot's levers are global — the atmosphere's in-scatter scale, the sky's vibrance, the shadow fill, the clear-air haze — and they moved the temperate grassland's sky 10.4 from `main` (ΔE ×100). The regression set judges one shot per biome against its accepted concept (66 accepted 2026-12-15) by the moved-away rule (more than 1 in any band fails), and a shot whose concept fails alignment falls back to the without-concept rule (2 in any band fails). Whether every biome's concept welcomes the same brighter morning is unknown until the set runs. What does the set say about the parked candidate, and what may global levers touch?

**What the code has.** The gates file is locked to the loop (D-625). The concept index holds 66 accepted paint-overs; alignment is checked per shot at measure time (D-626's figures), and only the temperate grassland's vista is known aligned. The regression set runs at 1280 × 540 per iteration, all 44 shots at full size before a merge review (D-605).

**Options.** (a) Run the regression set on the parked candidate when the loop resumes — an hour or two of captures against `main`'s — and read the per-biome movements as the map of what the global levers may touch. (b) Import and align concepts biome by biome first, so every regression shot is judged against its own target. (c) Amend D-605's thresholds for global levers.

**Recommendation.** (a): the set is built, the candidate is parked, and its verdict is the missing measurement. If a biome's concept wants a different sky, that is the loop working: the levers then go per-biome or wait for that biome's tuning task.

**Decided** 2026-12-16 (Niklas, choosing to proceed): the set ran — 22 vistas, one per biome, before `a07a7ba` (the candidate's parent) and after the candidate, at 1280 × 540, against the accepted concepts; the per-biome sheets, the grid and the two full-size probe sheets are on the task's branch (D-608). Ten of the 22 are judged by concept: the nine whose strict paint-overs align, plus the temperate rainforest through its biome paint-over — where no strict of a shot aligns, an accepted sibling that does is the honest anchor, and the runner prefers it from WP-2.110e on. Every band of every judged shot moved toward its concept except two: the shrubland's horizon, away 3.7 (its concept wants a crisper horizon than the haze of 0.5 gives; per-zone air is its fix, D-288/D-293/D-323), and the temperate rainforest's near band, where the fill of 2.6 brightens the forest floor past its concept — one global fill cannot serve a grassland concept that wants brighter shadows and a rainforest concept that wants darker: the per-zone work's first exhibit. The twelve that fall back judge by change size, which a deliberate global retune always trips: rule mismatch, not harm. They fail alignment itself — nine horizon shifts of 24 to 241 px at half size (the full-size probes doubled them exactly: 56 → 112, 105 → 211) and three edge-correlation near-misses at 0.44 to 0.46 (beach, tropical rainforest, wetland; flat-water shots) — and for ten of the twelve an accepted sibling carries the same offset to within a few px: the drift is systematic to the shot, and whether the sources the painters painted over were stale (the poses were still being re-laid-out that morning) or the painter redraws the same skyline the same way, D-651's sample settles it. Holds: the global levers are broadly safe — every concept that could judge welcomed the brighter morning — and the residuals name the per-zone work. The twelve paint-overs are re-made under D-651 (a sample first, by Niklas's choice); the saga stills D-605 names wait on their tool writing sidecars (the known gap in `TODO.md`).

### D-654 · 2026-12-16 · holds · The forest cleared under a bridge's footprint

**Question.** Niklas (2026-12-16, at WP-2.101a's sign-off): at seed 1983's `arches-a` (lat 1.846, lon 131.642) tree foliage grows inside the stone arches and pokes out through the span. The forest is cleared along a road's line and its clearing, but a bridge carries no clearing of its own: the trees below a valley bridge grow from the valley floor up to and through its piers and deck. What should keep them off?

**Today.** Built on `claude/vigilant-bohr-26kl2c`: every bridge of the alignment record but a ford adds clearings along its line (`infraScene.ts`, after the paths and before the portals' aprons), capsules on each pair of the line's points, as wide as the bridge's widest part — the deck's kit width, and for a stone bridge its lowest tier's set-off and the piers' proud faces (`BRIDGE_KIT`, `STONE.setOff`, `STONE.maxTiers`, `STONE.pierProud`) — plus 5 m (`BRIDGE_CLEARING`). The clearings take the trees, mesh and impostor, and the canopy shell's lanes (which read the same capsules); they are marked `under`, so the ground cover and the grass carpet still grow beneath the bridge, and they are not paved. A rope bridge clears only where its deck runs less than 45 m over the ground (`ROPE_CLEARING_HEIGHT`): a rope bridge across a deep gorge leaves the gorge's forest standing, as crowns far below a swaying deck do not touch it. Timber and stone bridges clear their whole length, since their trestles and piers stand in the forest at every span. Test: `tests/paths.test.ts`, _clears the trees under a valley bridge, but not the cover_.

**Options.** (a) As built: the whole footprint, every height, for the bridges that stand on the ground; the rope bridges below 45 m. (b) Clear only where the deck runs under the tallest tree's height (some 35 m) over the ground, so a high viaduct keeps a forest below it whose crowns stay under the deck; the piers would still need their own clearings. (c) A clearing only round each pier and abutment, leaving the forest between them.

**Recommendation.** (a). It is the practical fix (CLAUDE.md, _Practical first_): one rule, no heights to test per tree, and a bridge reads as the work it is — a valley bridge stands in its own cleared strip as the roads do. (b) is the refinement if a high viaduct over a forest looks bare: it keeps the trees whose crowns cannot reach the deck.

**Decided** 2026-12-16 (Niklas, signing off WP-2.101b: "I tried it. All looks good, trees are not there in the roadway. … Signing off; please proceed! Excellent work."). Holds as recommended.

### D-655 · 2026-12-16 · holds · The octave fade by the smallest stretch: judged on renders, not built

**Question.** D-648 (holds) recommends dividing the render detail's octave fade by the smallest stretch only if a pinch at its bound visibly shimmers in renders from the road. Does it?

**Today.** Not built; the octaves' amplitudes are unchanged under a brush. Rendered on `claude/vigilant-bohr-26kl2c` (`VIEWS=deform DEFORM=pinch`, seed 1983, at walking height 40 m from the pinch's center and from 120 m, at noon and with the sun 8° up; `tools/out/wp2101b/deform/` by the arches' road at lat 1.83240, lon 131.66845 and `tools/out/wp2101b/pinch-hill/` on the meadow slope at lat 1.8375, lon 131.6690, each beside the same frames with no records): the pinched ground shows no speckle, no stair and no moiré against the unpinched frames; the sand and grass take their light as smoothly, and the frames differ by the ground and cover moved (13,629 pixels at noon on the slope). The finest octave pressed to 2.5 m is a few centimeters high and the vertex spacing of level 12 (3 m) and the shading's smooth normals filter it. A still cannot show crawl in motion.

**Options.** (a) Build it as D-648's (a): the smallest singular value per sample from the records' closed forms, the fade divided by it in both twins. (b) Leave it out, as D-648's (b), and look at the review place in motion.

**Recommendation.** (b): nothing shimmers in the stills, and the review place _A pinch at its bound, at walking height_ (`?deform=pinch&deformAt=1.8375,131.6690`) lets Niklas walk over it; build (a) only if the ground crawls there.

**Decided** 2026-12-16 (Niklas, signing off WP-2.101b: "I tried it. All looks good, trees are not there in the roadway. … Signing off; please proceed! Excellent work."). Holds as recommended. Niklas walked the pinch at its bound and raised nothing.

### D-656 · 2026-12-16 · holds · What layer 0 still leaves where it was

**Question.** D-646 (holds) moves the materials, forest, strata and zones and the runtime readers with WP-2.101b, the lake left where it was. Building it showed a few more places where the ground is read at the drawn point. Which of them should move, and when?

**Today.** Built on `claude/vigilant-bohr-26kl2c`: the detail kernel and its CPU twin read each vertex's material (through the organic edge's warp), forest density, strata (`strataNear`, `strataAt`), zone shift and the cut direction's input at the moved point; the trees (`forestLayer.ts`), the ground cover (`groundCoverLayer.ts`) and the grass carpet's facts (`groundRoots.ts`: material, zone, forest and the slope) read their maps at the moved point through `sampleWarp`; the settle pass's input raster reads its heights there (`warpAtF` in `settleKernel.ts`). The twins agree within 0.98 mm on the stress set, 20,216 vertices taking another color or forest than without layer 0 (`tests/gpu/detailKernel.test.ts`, _layer 0_). Left at the drawn point: (1) the lake's level and the pool test, as D-646 chose (a pin holds every lake); (2) the tiles of level 6 and coarser, which the mesh kernel writes from the pages without any edits, so beyond about 8 km a deformed hillside is drawn where it was until its finer tiles load (the geomorph hides the change as it hides the edits'); (3) the ring of samples beyond a tile's edge, read only by the normals' stencils, unmoved in both twins alike; (4) the baked strata of levels up to `MAX_BAKED_LEVEL` read from the CPU's `sampleStrata`; (5) the canopy shell's clearing bits and the map's relief, both read from the level-6 data.

**Options.** (a) Leave them: none is visible within the 40 m a record moves except from afar, and (2) is shared with every strict edit. (b) Move (2) and (5) when a producer moves real ground (WP-2.103's organic roads, WP-2.104's set pieces): the page kernel would read the records as the detail kernel does. (c) Move them all now.

**Recommendation.** (a) now, (b) with WP-2.103, where the moved ground first reaches a world; judge it then from 2 to 8 km on the bench sites.

**Decided** 2026-12-16 (Niklas, signing off WP-2.101b: "I tried it. All looks good, trees are not there in the roadway. … Signing off; please proceed! Excellent work."). Holds as recommended.

### D-657 · 2026-12-16 · holds · How a baked page travels to the GPU

**Question.** D-544 asks for baked displacement pages for the fields no brush draws (a river's meander, a valley's sway). Where do the pages live on the GPU?

**Today.** Built on `claude/vigilant-bohr-26kl2c`: a page is one more record of the deformation list (foot `page`, `PAGE_CODE`), its header, frame and nodes' moves packed after the brushes' records into each anchor's slice of the job buffer (`packDeform`) and read by the same WGSL (`dRecord`, bilinear between the nodes); nothing in `tileSynth.ts` or a separate pool. A page is baked on the CPU (`bakePage`: a velocity field, 16 RK4 steps, the inverse by the relaxed fixed-point iteration, 12 m nodes; a field of 960 m holds 81 × 81 nodes, 51 KB as float32 per anchor that reaches it). It moves at most `DEFORM.maxMove` (40 m) like a record, its border must stay within a millimeter, and its check takes the Jacobian by differences over the grid (`pageCheck`). Tests: `tests/deform.test.ts`, _baked deformation pages_.

**Options.** (a) As built: one list, one code path, one check; the cost is the copy per anchor. (b) A page pool on the GPU (a storage buffer of pages indexed by the records), copied once per page. (c) Pages as textures, the bilinear read in hardware.

**Recommendation.** (a) until a producer bakes pages over more than a few kilometers or many anchors (WP-2.106's river valleys); then (b), which keeps the WGSL's read the same.

**Decided** 2026-12-16 (Niklas, signing off WP-2.101b: "I tried it. All looks good, trees are not there in the roadway. … Signing off; please proceed! Excellent work."). Holds as recommended. The G14 on mains power (15 builds, medians, levels 8 / 10 / 12): an edited tile without records 1.49 / 1.23 / 1.24 ms in one run and 1.16 / 1.07 / 1.08 ms in the next, so the run-to-run noise (up to 25%) is larger than the 3% bound; with the stress set over the tile 2.53 / 1.47 / 1.46 ms against that run's 1.16 / 1.07 / 1.08, the worst case of every brush over one tile. No pre-layer-0 baseline was run on the G14; the bound stays unresolved and is judged again when WP-2.103 puts records into worlds.

### D-651 · 2026-12-16 · holds · The twelve drifted paint-overs: a sample re-paint decides the re-pass

**Question.** Twelve of the 22 regression paint-overs sit too far off their shots to be measured against (D-650). Does a fresh paint-over over a freshly rendered still hold alignment, and does the full re-pass of the twelve follow?

**What the code has.** The strict prompt now pins the skyline to the pixel — no mountain, hill, ridge or cloud bank over the skyline, none moved, raised or lowered, clouds painted only in the open sky well above the horizon line — landed with the run on the task's branch (`456022d`), the whole prompts document regenerated. The keep paragraph had pinned the horizon line all along, and the painters moved it anyway. Fresh baseline stills of moorland, beach and cloud-forest — a mild shift (42 px), a correlation miss (0.45), a severe shift (241 px) — stand in `docs/art-references/renders/`, rendered from `a07a7ba`, the look the regression measures against.

**Options.** (a) The sample: paint the three (the strict sections of the regenerated `gemini-prompts.md`, on the branch worktree), import through `concept.import.mjs`, measure alignment; if all three align, the full re-pass of the twelve follows, and if they hold their offsets, the prompt needs per-shot notes. (b) The full re-pass at once. (c) Leave the twelve on the without-concept rule until per-zone tuning needs their concepts.

**Recommendation.** (a): the three cover both failure modes and cost an hour of painting; their measured alignment closes this entry.

**Decided** 2026-12-16 (Niklas, choosing the change-size rule): the sample ran — three fresh paints over fresh full-size stills, imported and measured — and the paints hold the frame while the horizon figure cannot. Each still fails its own check: its strongest edge row sits 187 px (moorland), 37 px (beach) and 255 px (cloud-forest) from its own mask-median horizon, against the 21 px gate, so no faithful paint can pass on hazy or flat-water scenes; the paints crown the scenes' visual boundaries (beach's sea horizon at 5 px, both moorland generations crowning the same row), and the one painter-side signal is the new moorland paint's smoothed heath (edge correlation 0.300 against the old paint's 0.666 — a texture line in the prompt recovers it when paints are next made). The flat-water correlation floor reproduced exactly (0.45 twice, the miss entirely in the ground region). The D-650 drift figures were half-size pixels — the regression ran at 1280 × 540 — and full-size stills double them exactly; fresh sky masks are byte-identical across renders, and the color stills differ only by zero-mean grain (band ΔE below 0.001 against gates of 1–3), so the stills never moved. The twelve stay on the without-concept rule (D-650); the horizon figure's revision is parked in D-626 for the per-zone era, with the diagnostic that settled it (`tools/artloop/alignDiag.preview.ts`, its overlay sheets on the task's branch).

### D-652 · 2026-12-16 · holds · WP-2.110e is a thin, local, single-machine runner

**Question.** What shape does the loop's runner take? Its reservation (D-628 to D-632, `wp-2.110e-runner`) names a gates runner, a path check, queue, journal, taste and performance-log formats, a supervisor that restarts an agent in the terminal, the OpenCode configuration for a cluster's API and a separate account the loop runs under — an agent-agnostic design with all state in the repo (D-596).

**What the code has.** Nothing of the runner yet; the measurement side (WP-2.110a) and the hand-driven flow are proven end to end on T-001 (D-649): four measured iterations, levers attributed, gates judged, the record kept, the regression set run by hand in an afternoon.

**Decided** 2026-12-16 (Niklas, at the T-001 hand-over: "I don't think the runner will be realistic, except on this laptop"): the runner is thin and local, built for the one machine the loop lives on — its GPU, its warm world caches, Dawn's quirks — and hand-supervised: it mechanizes the hand-driven flow, it does not autonomously drive it. The cluster's API, the separate account, the supervisor and the serving recipe are dropped; the build order's WP-2.110e narrows with this entry. The agent-agnostic, repo-state shape (D-596) holds — the runner is a convenience on one machine, not a supervisor above the loop. Holds as decided.

### D-660 · 2026-12-16 · holds · Why seed 1983's `arches-a` is a valley bridge: a river deck set from the coarse water

**Question.** Seed 1983's `arches-a` (the edits' benchmark site at lat 1.846, lon 131.642; link 176, a great road) is a stone valley bridge 3,408 m long and 161 m high over ground that climbs steadily at about 4%. Why did the alignment choose it, and what should change? (A note in TODO's _Known Gaps_ since WP-2.101b.)

**Finding** (`tools/valleyBridges.preview.ts` on records saved from `main` at c62952a, generator 31; the profile in `tools/out/wp2102/arches-a/profile.png`). It is not a valley choice and not a cost trade-off. The road crosses a 9 m river at 13.46 to 13.49 km along the link. `planLink` sets the crossing's deck by `crossingDeck`: the river's surface plus the class's clearance, or the banks plus 1 m, whichever is higher. The river index gives the surface there as 578.1 m, but the drawn ground under the 30 m span lies at 420.8 to 424.3 m: the water stands 156 m above the valley floor. The river's surfaces follow the global grid (the cell at the crossing is 560 m, the next upstream 621 m, at n = 512) and fall 555 → 303 m over the next 1.6 km downstream, while the fine drawn ground, carved by the channel, lies far lower. So the deck sits at 583.1 m, and `profileLink` lifts the design to it and ramps the approaches down at the great road's 8% until they meet the designed profile: 3.9 km to the south, 1.1 km to the north. Every point more than 25 m (`ARCH_FILL`) over the ground becomes arches: 3,408 m and 161 m high on the south, 919 m and 160 m high on the north, and a 140 m run besides. With the deck set from the drawn ground (`crossingDeck` without the water: 427 m), the same plan designed again has no arches on this stretch; the design follows the ground within a few meters.

**Counts** (valley bridges by length; "unwarranted": between the points where the design meets the ground, the ground never falls below the straight line joining them by 25 m or a fiftieth of that length, whichever is more, and that line is within the class's grade; "deck-lifted": the bridge is gone when the plan is designed again with every deck from the drawn ground):

| Seed | Valley bridges | < 100 m | 100–300 m | 300 m–1 km | ≥ 1 km | Unwarranted | Deck-lifted | of them ≥ 300 m | of them unwarranted | Crossings with water > 10 m over the floor |
| ---- | -------------- | ------- | --------- | ---------- | ------ | ----------- | ----------- | --------------- | ------------------- | ------------------------------------------ |
| 1983 | 91             | 65      | 18        | 6          | 2      | 22          | 20          | 5               | 20                  | 25                                         |
| 4    | 176            | 118     | 48        | 7          | 3      | 39          | 42          | 7               | 36                  | 37                                         |
| 7    | 134            | 91      | 30        | 9          | 4      | 40          | 39          | 9               | 36                  | 36                                         |
| 27   | 50             | 31      | 12        | 5          | 2      | 21          | 21          | 6               | 21                  | 25                                         |

Of 451 valley bridges, 122 are unwarranted and 122 deck-lifted, 113 both: nearly every unwarranted valley bridge is this cause. Of the 38 at least 300 m long, 27 are deck-lifted. The other seeds' benchmark `arches-a` differ: seed 27's (3,410 m, 146 m high) is the same case (its water stands at 1,012 m over a floor at 871 m); seed 4's (2,618 m, 200 m high, 89 m of valley under its chord) and seed 7's (5,327 m, 152 m high, 152 m of valley) cross real valleys and stay with the ground's deck. How the water draws at these crossings was not checked.

**Options.** (a) Set the deck from the drawn ground when the river's surface stands above it: the surface taken as at most the lowest drawn ground under the span plus a meter or two, in `crossingDeck` (both `planLink` and `regroundPlan` call it); the alignments change, `GENERATOR_VERSION` bumps, the bench paths and the edits' sites are laid out again; the contract's digests (coarse fields, graph, sampled heights) are untouched. (b) Fix the rivers' surfaces so they follow the drawn bed: the real cause, but the rivers' rework is parked for the water discussion. (c) Treat the symptom: cap a valley bridge's length unless the valley under its chord is deep, or prefer a causeway; this keeps a deck 156 m over the water. (d) Count a bridge's height in the profile's cost: the deck is applied after the profile, so the optimizer never sees it.

**Recommendation.** (a) now, as a small package after WP-2.102: about a quarter of the valley bridges go, the deep valleys keep theirs, and nothing downstream reads the river's surface at a crossing but the deck. (b) stays with the water discussion; when it lands, (a)'s clamp becomes a no-op.

**Decided** 2026-12-16 (Niklas, at WP-2.102a's sign-off). Holds as recommended, and widened: the drawn ground, not the coarse grid or the river index's surface, sets the routing, the bridges and the tunnels across the whole map, not only at `arches-a`. WP-2.111 builds it.

### D-661 · 2026-12-16 · holds · WP-2.102 splits: the bands and `κ` first, Poisson blending with the berms

**Question.** WP-2.102 has two parts of different kinds: the band split with detail retention `κ` in both twins (D-535, D-546 (a)), and Poisson blending for the settle residual's raster (D-546 (b)). Is it one package?

**Today.** The settle pass is off by default since WP-2.95a (D-578 (b)); its residual is a 1 m raster round the banks, added after the stack. WP-2.103's berms settle to repose in the same pass and are the other raster term D-546 (b) names.

**Options.** (a) Split: WP-2.102a the band split, `κ` per operator in both twins, its measurement and renders; WP-2.102b Poisson blending for the settle residual, built with or after WP-2.103, when the berms give the raster terms their second user and the settle pass a reason to be on. (b) Build both now.

**Recommendation.** (a), as built on `claude/vigilant-bohr-26kl2c`: the first part is reviewable on its own and changes no stored output; the blending has nothing to act on while the settle pass is off.

**Decided** 2026-12-16 (Niklas, at WP-2.102a's sign-off). Holds as recommended.

### D-662 · 2026-12-16 · holds · One cutoff for the high band, and only the render detail carries it

**Question.** D-546 (holds) splits the bands per kernel component at a cutoff of about four times each operator's half-width. What does the code take?

**Today.** Built on `claude/vigilant-bohr-26kl2c` (WP-2.102a): one cutoff, 20 m, for every operator (`DETAIL.cutoff` in `edits/stack.ts`): four times a cart road's 4.5 m formation half-width, rounded. Each render-detail octave counts into the high band with the weight `1 − 2^−(20/λ)²` (0.027 at 100 m, 0.105 at 50 m, 0.41 at 25 m, 0.83 at 12.5 m), a smooth gain of the kind D-479 uses; the level-6 data's Catmull-Rom surface, of 48 m samples, counts as low band whole (its weight at its 96 m Nyquist wavelength would be 0.03). The kernel sums one band beside the detail, the same for every operator, and the edits take it as one value per point. Measured on seed 1983 with the render detail to level 12, the band beside the roads is 3 to 4 cm root mean square, and at the default detail (to level 9) about 1 cm.

**Options.** (a) Keep one cutoff, as built ("Practical first"): one value per point, no per-operator sum. (b) Per operator, as D-546 reads: the kernel would sum a band per cutoff and each operator pick its own; the edits would take a short array per point.

**Recommendation.** (a); build (b) only if a wide operator (a great road's 7 m formation half-width, a pad) shows its detail at the wrong scale in play. With the render detail as gentle as it is, the retention is a few millimeters at the default detail and a centimeter at level 12: the package changes how the strict edits treat the ground, not how the roads look today. Its look comes with WP-2.104's undulation and ruts, which read the same `κ`.

**Decided** 2026-12-16 (Niklas, at WP-2.102a's sign-off). Holds as recommended.

### D-663 · 2026-12-16 · holds · `κ` kept off the portals' seams by each road's span

**Question.** D-535 (holds) sets `κ = 0` in every pinned core, the portals' seams among them, and the seams are stored with the world (WP-2.96b), traced on the final surface. A road's retention fades in from its own ends, past its mouth's cone; does that keep every seam where it was?

**Today.** Not by itself. With the fade from the road's own ends alone, 4 of seed 1983's 230 seams moved by up to 6.1 mm (tunnels 42 to 44, at lat −48.6, lon −170.4): a 57 km cart road passes 27 m from one portal and 61 m from another, its banks reaching 56 m, so its retained detail (`κ` = 1 on the banks) reached their seams; a seam traced on the edits with no high band would have stood 10.4 mm off the drawn surface there, past WP-2.96's 1 cm. Built on `claude/vigilant-bohr-26kl2c`: each road corridor's retention span is narrowed (`retentionSpan` in `networks/alignments.ts`) past its mouth's cone by `MOUTH_PIN` = 25 m (beyond the 18.4 m a seam reaches into the hill) and round every other portal whose apex its banks come within `MOUTH_PIN` of, the longer side kept. The seams traced on the final surface with the high band (`tools/seams.preview.ts`) are then the stored ones bit for bit, 230 of 230 on seed 1983, so `traceSeamTask` stays as it was and `GENERATOR_VERSION` does not move. The retention still covers 99.9% of the road length on the four seeds; the corridors take 50 to 70 ms more to build.

**Options.** (a) As built: the pin in the corridors' data, so both twins and every reader agree without a new term. (b) A pin field in both twins: the high band faded to 0 within some 40 to 80 m of every mouth's apex, read from the grading layer's cones, with the cones' tile lists grown by the field's reach; exact wherever a road runs, at a pass over the grading list per point. (c) Trace the seams with no high band: they stay as stored, but stand up to 10 mm off the drawn ground where another road's bank passes.

**Recommendation.** (a); (b) only if a later producer (WP-2.104's undulation, WP-2.103's push) needs pins that are not stations of a road.

**Decided** 2026-12-16 (Niklas, at WP-2.102a's sign-off). Holds as recommended.

## Decisions on WP-2.111, planning on the drawn ground

D-666 to D-671 and WP-2.112 were reserved for this package on 2026-12-16 (`claude/vigilant-bohr-26kl2c`).

### D-666 · 2026-12-16 · holds · A road crossing's water held to the drawn bed, and the audit of the planners' heights

**Question.** D-660, widened at WP-2.102a's sign-off: the drawn ground (the one height function's unedited ground at render detail) sets the routing, the bridges and the tunnels across the map. Which readers in the planners read anything else, and how does a road's river crossing take its water from the drawn ground while the river surfaces themselves stay for the water discussion?

**The audit** (`src/world/networks/`, `src/world/graph/`, the bridge and tunnel readers of `src/render/world/infra/`; layer 0's deformations have no producer in a built world yet, so the unedited ground is the level-6 data with the render detail):

| Reader                                                                                                                                                                              | What it read                                                                                    | Now                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| The router's lattice and grade checks (`routePiece`, `router.ts`), the wander's side slopes (`planLink`), the cover bytes (forest, open water)                                      | the level-5 tiles' relief, 96 m samples, bilinear, no render detail (`tileHeights.ts`)          | unchanged: WP-2.112 (D-667)                                                                                            |
| The plan's ground and its crossings' decks in `planLink`                                                                                                                            | the same level-5 relief, the river index's surface                                              | read again for every road by `regroundPlan` (WP-2.93a); the paths keep them, their store (D-583, open on `wp-2.6-map`) |
| The profile, its bores and gorges, arches and causeways (`profileLink`, `linkProfile`, `classifyAlignment`), the forced pieces' eased cut (`steepestAhead`), the links' pinned ends | the drawn ground at the plan's points (WP-2.93a, D-554)                                         | already the drawn ground                                                                                               |
| A road's river crossing: its deck (`regroundPlan` → `crossingDeck`)                                                                                                                 | the drawn banks and floor, and the river index's surface, which follows the global grid (D-660) | the water held to the drawn bed under the span, or a drawn lake's level over it (below)                                |
| The crossing's height over the water (record field 9): the rope bridge's choice (`crossingKind`, `bridgeKind`), the bridge kit                                                      | the deck less the index's surface                                                               | the deck less the held water                                                                                           |
| The tunnels: the mouths' grading (`tunnelMouths`, `MOUTH`), the bores' records (`tunnelRecords`), the openings                                                                      | the record's design and drawn ground                                                            | already the drawn ground                                                                                               |
| The portals' seams (`traceSeamTask`, `seamBake.ts`)                                                                                                                                 | the drawn ground with the edits (`drawnGroundSampler`)                                          | already the drawn ground                                                                                               |
| The bridge kit's footings and piers (`bridgeRecords.ts`, WP-2.98a)                                                                                                                  | the record's drawn ground and the drawn ground at the piers                                     | already the drawn ground                                                                                               |
| A footpath's ford (`bridgeRecords.ts`)                                                                                                                                              | the path record's deck less its height: the level-5 relief and the index's surface              | unchanged: the paths' own open entry (D-583)                                                                           |
| The graph's bridges and crossing sites (`graph/roads.ts`, `graph/bridges.ts`, `graph/crossings.ts`)                                                                                 | the global grid                                                                                 | unchanged: planning facts on the graph (Rule 9), pinned by the contract (D-601)                                        |

**Built** (`claude/vigilant-bohr-26kl2c`, `GENERATOR_VERSION` 32). `crossingDeck` takes the river's width when its ground is the drawn ground, as `regroundPlan` gives it, and takes the water as the river index's surface or the lowest drawn ground under the span plus the carved channel's depth (`channelDepth`: 1 m and 2% of the width, the depth the tile kernel carves, now one constant, `CHANNEL_DEPTH` in `riverIndex.ts`) and 1 m (`CROSSING_TUNING.waterSlack`), whichever is lower. Where the river draws in its channel, the index's surface lies within that and stands, so the ordinary bridges keep their decks; where the index's surface stands over the drawn valley, the deck is the class's clearance over the drawn water or 1 m over the higher bank. Where a lake is drawn over the span (the data tiles' lake channel, which the meshes flatten the ground to, `lakeLevel` in `tileMesh.ts`), the water is the lake's level instead, the highest over the span's points where it stands over the drawn ground: the profile's trip carries each data tile's lakes beside its heights (`drawnTileOf`, `drawnLakeSampler` in `fineGround.ts`), and the plan's crossing records the level (`lake`). Without it the hold put seed 27's `arches-a` road on the bed of a lake drawn 141 m over it. The record keeps the index's surface (`water`) beside the deck. The router's plan (`planLink`, over the level-5 relief) and the paths are unchanged.

**Measured** (seeds 1983, 4, 7 and 27, generator 31 at `7ad92bb` against generator 32, each seed aligned through the whole stage on lavapipe; the valley bridges by `tools/valleyBridges.preview.ts` with D-660's measures, its comparison with `BEFORE`):

| Seed | Valley bridges | km          | ≥ 300 m | Unwarranted | Deck-lifted, after | Gone | of them ≥ 300 m | New | River bridges | Tunnels   | Tunnel km     | Links changed |
| ---- | -------------- | ----------- | ------- | ----------- | ------------------ | ---- | --------------- | --- | ------------- | --------- | ------------- | ------------- |
| 1983 | 91 → 75        | 15.5 → 7.0  | 8 → 3   | 22 → 6      | 4, over lakes      | 16   | 5               | 0   | 173 → 173     | 115 → 115 | 25.30 → 25.30 | 44 of 850     |
| 4    | 176 → 142      | 24.6 → 15.5 | 10 → 4  | 39 → 11     | 8, over lakes      | 34   | 6               | 0   | 180 → 180     | 132 → 132 | 36.01 → 36.01 | 51 of 815     |
| 7    | 134 → 103      | 26.5 → 19.6 | 13 → 8  | 40 → 9      | 8, over lakes      | 31   | 5               | 0   | 174 → 174     | 91 → 91   | 19.94 → 19.94 | 61 of 753     |
| 27   | 50 → 31        | 10.7 → 6.9  | 7 → 3   | 21 → 2      | 2, over lakes      | 19   | 4               | 0   | 175 → 175     | 30 → 30   | 4.76 → 4.76   | 41 of 895     |

Of the four seeds' 174, 180, 174 and 177 road crossings, 51, 64, 69 and 49 decks moved, 44, 51, 50 and 43 of them lowered by more than a meter, by up to 154, 201, 93 and 65 m; the rest kept theirs to the bit. 4, 11, 12 and 4 crossings lie under a drawn lake and take its level. Of 451 valley bridges 100 are gone (20 of the 38 at least 300 m long) and none is new; 122 were D-660's deck-lifted, and the 22 that stand of those are all on roads that cross a drawn lake, where D-660's measure (the deck from the ground alone) still removes them; the unwarranted ones left that no lake holds (2, 3, 4 and 0) are D-660's that the deck did not lift. Seed 1983's `arches-a` has no arches: link 176 follows the ground from 8.4 to 16.4 km, its river deck at 429 m over water held at 424 m, against 583 m before (`tools/out/wp2111/arches-a/`). Seed 27's `arches-a` stands as before (deck 1,017 m against 1,016.6 m): its crossing lies in a lake drawn at 1,012 m over a floor at 871 m, and its arches and ramps run mostly under the lake's surface, as the road on either side did before; a road through a drawn lake is the router's, whose cover bytes come from the level-5 tiles (WP-2.112). No tunnel changed: every bore of the four seeds, with 20 points either side, is the same bit for bit, and seed 1983's 230 portals' seams traced again on the final surface (`tools/seams.preview.ts`) are the stored ones byte for byte, all 230 closed with every vertex within 1 cm, so the zero-gap measure at the mouths is unchanged. Seed 4's longest bridge gone (link 289, 2,064 m and 208 m high) counted as warranted by the chord's measure: its river runs on the drawn hillside 100 m over the valley floor, where the index put its water at 720 m over ground at 516 m, and the road now follows the ground down the valley within its grade.

**Options.** (a) As built: the index's surface held to the drawn bed plus the channel's depth and a meter. (b) D-660's measure: the index's surface ignored at every road crossing, the lowest drawn ground standing in as the water (the deck a channel's depth, a meter or more, lower on the ordinary bridges as well). (c) The rivers' surfaces made to follow the drawn bed (D-660 (b)): the cause itself, with the water discussion; (a)'s hold then never acts.

**Recommendation.** (a): it moves only the crossings where the index and the drawn ground disagree, keeps every ordinary deck as it was, and becomes a no-op when (c) lands. The lake's level belongs to (a) and to (b) alike, since a lake is what the tiles draw there; leaving it out would set 31 decks on lake beds under the water.

**Decided** 2026-12-16 (Niklas, at WP-2.111's sign-off). Holds as recommended. The G14's alignment of seed 1983 at generator 32: 7,344 links, 45,061 km in 61.3 s on 8 workers (764 river crossings); the seams 214 of 214 portals in 7.0 s; the world in 120.4 s.

### D-667 · 2026-12-16 · holds · WP-2.111 splits: the decks now, the router on the drawn ground as WP-2.112

**Question.** D-660's widening asks for the routing, the bridges and the tunnels to read the drawn ground. The audit (D-666) finds one coarse read left in the planners: the router itself, which chooses the plan over the level-5 tiles' relief (96 m samples, bilinear, no render detail; `tileHeights.ts`), with the wander's side slopes and the cover bytes from the same tiles. Is it part of this package?

**What the code has.** Everything after the plan already reads the drawn ground at the plan's points (WP-2.93a): the profile, its bores, gorges, arches and causeways, the forced pieces' eased cut, the mouths, the seams and the bridge kit's footings. With the decks set over it (D-666), the valley bridges D-660 counted are gone, but for 22 on roads through drawn lakes, and no tunnel changed on the four seeds. The router's choice of line is still made over the coarser relief: a valley the level-5 samples smooth over, or a spur they miss, is met by the profile's cut, fill or structures afterwards rather than avoided. Its cover bytes (forest, open water) come from the same tiles, so a road can be routed across a lake the level-6 tiles draw, and runs on its bed (D-666's seed 27).

**Options.** (a) Split: WP-2.111 hands over the decks and the audit; WP-2.112 routes over the drawn ground — the level-6 data tiles under the search bands (about four times the router's tiles today, on the same GPU chain) read through `drawnGroundSampler` with the render detail's default octaves, the cover bytes from the same tiles, so the plan's ground is the drawn ground and `regroundPlan` becomes a read of the same values; measured for the alignment stage's time on the G14 (D-085's budget), the plans' change, the earthworks and structures per seed, with the bench paths and the edits' sites laid out again afterwards. (b) Route over the level-6 data without the render detail: four times the tiles, no noise per lattice node; the detail's 50 and 100 m octaves (a few meters) are below the lattice's 25 to 60 m spacing's grade resolution and may only add noise to the grade checks. (c) Keep the router on the level-5 relief: the profile and the structures already answer to the drawn ground, and the router's coarser view costs only a less economical line where the two disagree.

**Recommendation.** (a), with (b) measured against it inside WP-2.112 before the detail is kept: the router's grade bound on short edges is where the render detail could hurt (a 2 m octave over a 25 m edge is 8%), so the study decides between the drawn ground with and without the detail on the four seeds' fallbacks, forced pieces and stage time. The bench paths' re-layout (`tools/bench.paths.preview.ts`) belongs to WP-2.112, which moves every road; WP-2.111 moves only the roads round the lifted decks.

**Decided** 2026-12-16 (Niklas, at WP-2.111's sign-off). Holds as recommended: WP-2.112 next.

### D-668 · 2026-12-16 · holds · The frozen contract's pinned version at generator 32

**Question.** WP-2.111 bumps `GENERATOR_VERSION` to 32 (the decks and the structures they lifted change, so cached worlds must align again). `tests/contract.test.ts` pins the contract with phase 3 at 31 (D-621) and fails its version case on any bump; the pin moves only by a commit that names Niklas's approval (P-046, D-601). Does it move?

**What the code does.** `GENERATOR_VERSION` is 32 and `PINNED_VERSION` stays 31, so the contract's first case (_pins the generator version the digests were taken at_) fails; its other five cases pass at 32: the coarse fields, the graph and the 10,000 sampled heights of seeds 1983, 4 and 7 give the pinned digests unchanged. The decks live in the alignment record, which the graph does not carry and the contract's height function (the coarse map with no edits) does not read.

**Options.** (a) Move `PINNED_VERSION` to 32 with the digests unchanged, in the commit that names the approval, as D-621 did. (b) D-621's (c) for later: a version of the alignment record of its own, so a change to the roads alone leaves the generator's version, and the contract's pin, where they are.

**Recommendation.** (a) at the sign-off; (b) worth deciding before WP-2.112, which moves every road and would bump the generator again for the record alone.

**Decided** 2026-12-16 (Niklas, at WP-2.111's sign-off). Holds as recommended: `PINNED_VERSION` 32 with the digests unchanged (ee7ac38).

### D-669 · 2026-12-16 · holds · The roads route over the drawn ground's level-6 data, without the render detail

**Question.** D-667 (WP-2.112): the router chooses a road's line over the drawn ground instead of the level-5 relief. With the render detail's octaves (100 and 50 m, a few meters) or over the level-6 data alone? And the paths?

**What the code does** (generator 33). A road's plan step takes the data tiles under its search bands (`taskTiles` at level 6, synthesized with their cover bytes on the stage's data-tile cache, now 384 tiles) and routes over `drawnRouterGround`: the level-6 data through Catmull-Rom, the drawn ground before the edits without the detail (`ROUTER_GROUND.detail` false), and the cover byte of the nearest sample of the same tiles, so a lake the data tiles draw is water to the router. The profile's data tiles come from the same cache (a subset), the cover left behind; the profile still reads the drawn ground with the detail at the plan's points. The paths stay on the level-5 relief (their code and the footpath work untouched; their tiles are a cache of their own).

**Measured** (seeds 1983, 4, 7 and 27 aligned through the whole stage on lavapipe, roads only, the before generator 32's records of WP-2.111; `tools/valleyBridges.preview.ts` with `BEFORE=`; `tools/out/wp2112/`):

| seed 1983 / 4 / 7 / 27                                           | generator 32 (level 5)            | (a) data and detail               | (b) data alone (built)            |
| ---------------------------------------------------------------- | --------------------------------- | --------------------------------- | --------------------------------- |
| valley bridges                                                   | 75 / 142 / 103 / 31               | 49 / 45 / 43 / 34                 | 37 / 57 / 65 / 36                 |
| their km                                                         | 7.0 / 15.5 / 19.6 / 6.9           | 6.2 / 6.3 / 16.2 / 7.7            | 12.5 / 11.7 / 14.8 / 11.4         |
| of them unwarranted (D-660's measure)                            | 6 / 11 / 9 / 2                    | 22 / 17 / 15 / 7                  | 8 / 28 / 24 / 7                   |
| tunnels                                                          | 115 / 132 / 91 / 30               | 33 / 64 / 32 / 28                 | 44 / 69 / 55 / 19                 |
| their km                                                         | 25.3 / 36.0 / 19.9 / 4.8          | 14.6 / 17.7 / 10.5 / 6.2          | 10.9 / 29.7 / 16.5 / 4.2          |
| causeway km                                                      | 325 / 373 / 331 / 319             | 107 / 128 / 119 / 100             | 103 / 150 / 139 / 104             |
| km cut or filled over 30 m                                       | 2.1 / 3.9 / 2.8 / 1.7             | 0.3 / 0.9 / 0.7 / 0.8             | 0.6 / 0.6 / 1.3 / 0.3             |
| pieces by a fallback class; forced                               | 6, 3 / 11, 3 / 9, 3 / 2, 0        | 9, 3 / 19, 10 / 13, 4 / 4, 0      | 10, 3 / 16, 6 / 9, 5 / 4, 0       |
| road km                                                          | 21,621 / 21,536 / 17,928 / 22,939 | 21,793 / 21,673 / 18,078 / 23,095 | 21,771 / 21,750 / 18,115 / 23,112 |
| routing and profile on one core (s, two runs sharing four cores) | —                                 | 704 / 829 / 652 / 746             | 239 / 266 / 226 / 240             |

The stage alone on lavapipe (seed 1983, roads only, one core, `tools/out/wp2112/timing/`): 404.7 s before, 527.7 s after (×1.30); the GPU's tiles 327.9 s before (1,261 level-5 and 2,080 data tiles) and 312.6 s after (3,393 data tiles: the bands' replace the level-5 ones, the profile's are among them); the routing and the profile 77 s before and 215 s after, the router about 3.6 times its CPU (the rougher ground's searches and more of them, 10 pieces by a fallback class against 6), the profile's ground 22.6 s against 16.1 s. Not measured on the G14, whose 61.3 s stage also routes the paths (about 6,500 of its 7,344 links, unchanged). Every road's line changes (all 850, 815, 753 and 895 links). Both variants cut the earthworks the profile must answer with by about two thirds (causeways) and the tunnels by half or more, and halve the valley bridges, since the router now sees the valleys and spurs it threads; neither raises a road on the ground past its class's grade. The detail costs the router about three times the CPU of the data alone (five Catmull-Rom reads and two noise octaves per lattice node against one read; 3.5 µs against 0.6 µs a lookup) and leaves more pieces forced (17 against 14), for fewer bridge km (36 against 50) and about as many unwarranted bridges (61 against 67, against 28 before). The data alone draws two long valley bridges the detail does not, seed 1983's link 259 (9.7 km, 173 m high, on a forced climb, D-670) and seed 27's link 206 (1.8 km); both have seed 7's link 483 (6.0 km). Seed 7's `arches-a` (link 474, 5.3 km and 152 m high) is gone in both, its road on the ground with a few short arches under 130 m; seed 4's `arches-a` (link 17, 2.6 km and 200 m high) is gone in both, the data alone leaving 614 m of arches 45 m high in its place.

**Options.** (a) The drawn ground with the render detail: the plan's ground is the profile's to the bit; about three times the router's CPU. (b) The level-6 data alone (built): the plan's ground is the profile's within the detail's few meters; the router's cost about that of the level-5 relief per lookup, the stage's GPU work about the same tiles as before (the band's data tiles replace the level-5 tiles, the profile's are among them). (c) Back to the level-5 relief (D-667's (c)).

**Recommendation.** (b): the quality of (a) and (b) is of a kind, both carry D-670's arches, and (a)'s routing cost is the larger part of the stage on a slow machine. The paths to follow the roads onto the data tiles with the footpath work, not here.

_Measured 2026-12-17 on the G14 (Niklas), seed 1983 at generator 33:_ the alignment 7,344 links, 45,204 km in 65.0 s on 8 workers against 61.3 s at generator 32 (WP-2.111), +6%; the roads' data tiles 19.4 s, routing not overlapped 19.1 s, the paths' level-5 tiles 16.8 s; the seams 80 of 80 portals in 3.5 s; the world in 119.7 s against 120.4 s.

**Decided** 2026-12-17 (Niklas, at the sign-off of WP-2.112 and WP-2.112b: "It looks great. Accept your decisions."). Holds as recommended.

### D-670 · 2026-12-16 · holds · Valley bridges on climbs steeper than the class, and seed 27's hanging lake

**Question.** WP-2.112 leaves more valley bridges that D-660's measure calls unwarranted (28 before; 67 with the data alone, 61 with the detail), and a few long ones: seed 1983's link 259 (9.7 km, 173 m high), seed 7's link 483 (6.0 km, 146 m), seed 4's link 30 (1.9 km, 46 m). What are they, and what is done about them?

**Found.** They are not decks (the deck-lifted ones are the 22 of D-666 on roads through drawn lakes, unchanged in kind). Each sits at the foot of a climb whose ground rises faster than the class's grade over several kilometers: the router accepts moves up to 2.2 times the class's grade at a cut-and-fill price per move (`maxOver`, `STEEP_WEIGHT`), which it pays locally, but the profile holds the class's grade (and 25% in a bore) over the whole climb, so the deficit of a sustained 1% over grade grows to tens of meters over a few kilometers: the profile splits it between fill at the foot and cut at the top, and the fill past 25 m is arches. Seed 4's link 30, a great road (8%), climbs 395 m over 4.3 km on the plan's ground (9.2%); the design runs at 8% from 46 m over the foot to a cut at the top. Seed 1983's link 259 is a forced piece whose line on the drawn ground is 3 km shorter than on the level-5 relief, so its open approach rides high to meet a bore at 25% that must still climb 650 m. The plans' ground over the class's grade on a 1 km window is not more than before (49 against 54 km on seed 1983, 73 against 86 on seed 4, the forced pieces aside); before, the same deficit more often went into bores, as the level-5 relief misplaced the ground the profile met. Seed 27's `arches-a` (link 693) stands as before: its crossing at 194 km takes a drawn lake's level of 1,012 m where the ground falls from 930 to 570 m past it (the lake's channel stands 140 m over the hillside, a lake spilled down a slope on the data tiles), so `crossingDeck` lifts the deck onto it (D-666) and the arches run down the slope; routing on the drawn ground does not move the line.

**Options.** (a) The router prices a move's excess grade by the run of excess before it (a deficit carried along the search's state, or a second pass over the routed line that re-routes the stretches whose sustained grade the profile cannot hold): the cause, a router package. (b) The profile prefers a bore to fill past the class's deepest fill on a climb (the deficit taken as cut, which the tunnels absorb): fewer arches, more and longer bores. (c) Accept them as the roads' price for climbs the land does not allow, with seed 27's lake for the water discussion: a crossing takes a drawn lake's level only where the lake's surface stands within a few meters of the lowest drawn ground round the span.

**Recommendation.** (a) as its own package after this one, with `junction0` (Known Gaps), and (c)'s lake rule with the water discussion.

_Diagnosed 2026-12-17_ (`tools/routerDiag.preview.ts`: each piece's lattice path, the ground the router read at its nodes and its cost by term, beside the plan, the drawn ground and the design; plots and traces in `tools/out/wp2112/diag/`, the generator-32 runs reproducing ba24c14's records to the meter). **The router never believed it made the grade.** On its own ground its chosen lattice path already climbs past the class over kilometers, each move priced as local cut and fill and none knowing the excess adds up: seed 4's link 30 (piece 0, a great road) has 5.7 of its 31.4 km over 8%, the steepest kilometer at 11.1%, and an 80 m deficit at the grade (the most by which the ground between two points climbs more than the grade allows, which a profile held to it must take as fill below and cut above); seed 7's link 483 has 117 m within 1.7 km of its start, where `LINK_TUNING.relax` lets a main road leave its anchor down 364 m of moves steeper than 2.2 times the grade; seed 1983's link 259 is a forced mountain piece (no class routed within `maxOver`, then any grade at `OVER_WEIGHT`) with 5.3 km over 14%, 514 m over 31% and 267 m of deficit. **The plan then shortens the line**: `simplify` (¾ of the lattice spacing) and the rounding of the corners (`roundCorner`; it never drops a hairpin, but a 120–180° turn at the mountain class's 12 m radius loses 25–60 m, and a main road cannot make one at all, its 60 m radius being the lattice spacing) take 5.8%, 3.3% and 9.0% off the three pieces' developed length (31.39 → 29.56, 23.58 → 22.81, 22.51 → 20.48 km), and the deficits along the plans grow to 118, 146 and 462 m. **The ground is not the cause**: the router's ground and the drawn ground along the same plan differ by a median of 0.2–0.6 m (95th percentile 1.3–4 m) and their deficits by 3 m at most; on the level-5 relief they differed by 1.6–5.6 m (20–40 m), which is what made the level-5 router's grades wrong. **The serpentine** is the router's switchbacks, laid on the ground at about the class's grade, carried by a design that left the ground below them: seed 7's design leaves its anchor at 8% where the ground falls 130 m in the first 400 m, then runs parallel above the switchbacks, 100–146 m up, for 6 km; seed 4's runs at 7.92% from 19.7 to 28.4 km over ground that climbs 8.06% there but in a hollow curve, 50 m of fill under the lower half and a 2.6 km bore under the upper that keeps 7.92% (the bores grow only where the class-grade design already cuts past the threshold, never down toward the fill); seed 1983's first design fills 173 m along 9.7 km, its bores open at the top, and the redesign covers only D-550's 3 km windows round them, so the fill 4–10 km below is held from the first design. **Before** (generator 32): seed 4's router found a line 2.3 km longer on the smooth relief with a 15 m deficit, and that line priced on the level-6 data costs 5.6 times as much (its over-grade term 21 times), the relief's gentle ledges not being in the 48 m data; seed 7's viaduct was there (3.5 km, 122 m), the same anchor; seed 1983's forced piece carried a deficit as large (229 m on the lattice, 317 m drawn), but its fill stayed within its bores' window and the climb went into 5.6 km of bores. **Prototypes** (the three links, not committed): (1) `PROFILE.window` 0, the whole link designed again whenever its bores change: seed 1983's link 259 goes from 9.7 km of arches 173 m high to 238 m 46 m high, the climb in 3.8 km of bores at 25%; over the four seeds' stored plans its 12.5 km of arches fall to 3.2 km and its one valley bridge of a kilometer or more is gone, seeds 4, 7 and 27 keep theirs (arches 11.7 → 13.8, 14.8 → 14.5, 11.4 → 11.9 km), the profiles taking 2.1 to 3 times their CPU (4.0–5.3 s to 8.3–15.8 s a seed on one core); (2) a deficit check after routing (`tools/out/wp2112/diag/proto-deficit-reroute.patch`): a piece whose corner line holds more than 25 m of deficit at its class's grade is routed again with `maxOver` 1.5, then by the next class, the first route kept if none does better: seed 4's piece 0 and seed 7's go to the mountain class, their arches gone (none over 150 m), the links 159.7 → 151.9 and 76.4 → 68.4 km; seed 1983's forced piece is untouched; (3) `maxOver` 1.5 for every class clears all three but makes seed 4's link 192 km (+20%) with a new forced piece; (4) `relax` 0 clears seed 7's only. **Fixes, ranked**: the profile's redesign to cover the whole run a bore change affects (the window grown to the stretch held at the bound or off the ground, or set to 0), cheap and certain for the forced climbs; the router's deficit check per piece (prototype 2) as the first step of (a), with sustained excess priced in the search itself if it falls short; a fit that keeps the developed length (hairpins rounded outside the corner, a tighter `simplify`), which would take 30–75% off each deficit (38, 29 and 195 m) but cure none; the bores grown downhill into a climb's fill (the fill priced four times over shortens seed 4's arches from 2.8 to 1.4 km and lengthens its bore from 2.6 to 3.6 km). Seed 4's piece 0 also reaches its search band's edge (4.87 of 4.90 km); a wider band was not tried.

_Amended 2026-12-17_ (WP-2.112b, generator 34; Niklas, 2026-12-17: "Build fixes 1 and 2"). **Built**: the diagnosis's first two fixes. (1) **The profile's redesign covers the held run**: after a link's first design, a change of its bores designs again `PROFILE.window` (3 km) round the points that changed and on, either way, over every segment the last design held — at its grade bound, or with either end more than `PROFILE.held` (10 m) off the ground — so a bore that opens at the top of a climb moves the fill held below it (`linkProfile`); the joinable check stays. Over the four seeds' generator-33 plans designed again (`tools/routerDiag.preview.ts` with `RECORDS`), seed 1983's arches fall from 12.5 to 2.8 km (window 0: 3.2 km) and its 9.7 km run is gone; seeds 4, 7 and 27 change little (11.7, 14.8 and 11.4 km to 11.7, 14.3 and 12.2), their long runs being the router's; the profiles take 5.3, 5.3, 4.7 and 4.6 s a seed on one core against 5.5, 6.2, 6.9 and 4.4 s (window 0: 14.7, 16.9, 12.3 and 9.4 s). (2) **The deficit check per piece** (`pieceDeficit`, `LINK_TUNING.deficit`), prototype 2 as tuned: a road's routed piece whose corner line, read every 10 m on the router's ground, holds more than 25 m of deficit at its class's grade (with `GRADE_HOLD`) is routed again with `maxOver` 1.5, then by the next class of its fallback list (again checked); the first route stands if none comes within the limit; the forced last resort is not checked, and a path never. **Measured** (the four seeds aligned through the whole stage on lavapipe; generator 32 from ba24c14's records, 33 from WP-2.112's, `tools/valleyBridges.preview.ts`, `tools/out/wp2112b/`):

| seed 1983 / 4 / 7 / 27                                        | generator 32                      | generator 33                      | generator 34 (built)              |
| ------------------------------------------------------------- | --------------------------------- | --------------------------------- | --------------------------------- |
| valley bridges                                                | 75 / 142 / 103 / 31               | 37 / 57 / 65 / 36                 | 24 / 37 / 29 / 14                 |
| their km                                                      | 7.0 / 15.5 / 19.6 / 6.9           | 12.5 / 11.7 / 14.8 / 11.4         | 2.8 / 4.8 / 4.1 / 5.4             |
| of a kilometer or more                                        | 0 / 1 / 3 / 1                     | 1 / 2 / 1 / 2                     | 0 / 0 / 0 / 1                     |
| the highest (m)                                               | 95 / 200 / 152 / 146              | 173 / 126 / 146 / 147             | 46 / 134 / 51 / 146               |
| unwarranted (D-660's measure); of them deck-lifted            | 6, 4 / 11, 8 / 9, 5 / 2, 2        | 8, 4 / 28, 11 / 24, 7 / 7, 2      | 9, 4 / 15, 6 / 19, 7 / 2, 2       |
| tunnels                                                       | 115 / 132 / 91 / 30               | 44 / 69 / 55 / 19                 | 39 / 49 / 29 / 5                  |
| their km                                                      | 25.3 / 36.0 / 19.9 / 4.8          | 10.9 / 29.7 / 16.5 / 4.2          | 12.5 / 20.0 / 10.2 / 1.3          |
| causeway km                                                   | 325 / 373 / 331 / 319             | 103 / 150 / 139 / 104             | 83 / 118 / 91 / 76                |
| pieces by a fallback class; forced                            | 6, 3 / 11, 3 / 9, 3 / 2, 0        | 10, 3 / 16, 6 / 9, 5 / 4, 0       | 52, 3 / 57, 6 / 64, 5 / 39, 0     |
| pieces over the deficit limit; of them routed again within it | —                                 | —                                 | 56, 46 / 66, 45 / 64, 59 / 44, 42 |
| road km                                                       | 21,621 / 21,536 / 17,928 / 22,939 | 21,771 / 21,750 / 18,115 / 23,112 | 21,675 / 21,629 / 17,939 / 23,016 |
| links changed against generator 33                            | —                                 | —                                 | 40 / 36 / 34 / 32                 |

The three links: seed 1983's link 259 (the forced piece, its route unchanged by the check) keeps its 33.8 km, its arches from 10.0 km and 173 m high to one run of 537 m and 46 m, its bores from 2.6 to 4.4 km; seed 4's link 30 goes by the mountain class over its climb, 159.7 → 151.9 km, its arches from 2.9 km (1.9 km and 46 m high in one run) to two of 25 m, its bores from 2.8 to 0.2 km; seed 7's link 483 goes by the mountain class from its anchor, 76.4 → 68.4 km, its 6.0 km of arches 146 m high gone with none left. Seed 27's link 206 (1.8 km of arches) is gone the same way (68.3 → 58.4 km); its link 693, the hanging lake (3.4 km, 146 m high, deck-lifted), is the one viaduct of a kilometer or more left on the four seeds, for (c). No road on the ground is steeper than its class's maximum. **Cost** (seed 1983 on lavapipe, before and after side by side from the cache, one core each): the routing 372.1 → 450.8 s (×1.21), the profile and structures 10.2 → 10.0 s, the ground and profile 18.7 → 18.3 s, the stage 619.6 → 689.8 s (×1.11); the routing and profile together ×1.21. **Seams** (seed 1983): 78 portals of 39 tunnels, all closed with every vertex within 1 cm of the surface and the cutter (2 µm and 9 µm at worst); the drawn ground of level 12 at the seams' vertices a median 0.41 m off (0.44 at generator 33), 8.66 m at the worst portal (portal 31, a steep face; the next 2.65 m; 2.05 m at generator 33). The unwarranted bridges left are D-674's, the fallback class's part D-673's.

**Decided** 2026-12-17 (Niklas, at the sign-off of WP-2.112 and WP-2.112b: "It looks great. Accept your decisions."). Holds as recommended.

### D-671 · 2026-12-16 · holds · The frozen contract's pinned version at generator 33

**Question.** WP-2.112 bumps `GENERATOR_VERSION` to 33 (every road's plan, profile and structures change, and the seams with them). `tests/contract.test.ts` pins its digests at 32 (D-668) and fails its version case on a bump. Does the pin move?

**What the code does.** `PINNED_VERSION` stays 32, so the contract's first case (_pins the generator version the digests were taken at_) fails; its other five pass at 33 with the digests unchanged: the alignment record is not part of the contract (the graph's roads and bridges are planning facts on the grid, Rule 9, and the contract's height function reads no edits).

**Options.** (a) `PINNED_VERSION` 33 with the digests unchanged, in a commit that names the approval (D-621, D-668). (b) D-621's (c): a version of the alignment record of its own, so a change to the roads alone leaves the generator's version, and the contract, where they are.

**Recommendation.** (a) at the sign-off; (b) before the next package that changes only the roads (D-670's (a)).

_Amended 2026-12-17_ (WP-2.112b): generator 34, which changes only the roads again; the version case fails at 34 against the pin of 32, the other five cases pass with the digests unchanged. (a) would pin 34.

**Decided** 2026-12-17 (Niklas, at the sign-off of WP-2.112 and WP-2.112b: "It looks great. Accept your decisions."). Holds as recommended. `PINNED_VERSION` 34 with the digests unchanged.

### D-672 · 2026-12-16 · holds · The objects' shadows at every tier of the quality governor

**Question** (Niklas, 2026-12-16, at WP-2.111's sign-off): the trees' and objects' shadows seemed gone in the app. **Found** (a diagnosis on `main` at ba24c14): no commit removed them; the headless renders draw them as before WP-2.82, and D-422's vertex light has one caller, the tunnel's mouth light. D-361 turned the objects' shadow map off at the quality governor's first step down, while the panel's _Object shadows_ stayed ticked. On 2026-12-08 the G14's walk took 14.9 ms and the governor stayed on its top tier; since 2026-12-09 the paths' worlds carry three times the mesh trees and more grass (D-413: the walk 26.0 ms, the saga 35.8 ms), so heavy views such as dense forest step the governor down, and a stepped level needs 10 s of headroom to climb back. The benchmarks pin the governor off and kept drawing the shadows.

**Decided** 2026-12-16 (Niklas: "Keep shadows always"), D-361's option (c): the objects' shadows stay on at every tier of the governor, about 0.6 to 1.0 ms on the G14 as measured 2026-12-08 (D-364's 1.0 ms budget), and the governor's other levers (the volumetrics, the particles, the render scale) carry the load. Not measured on the heavier paths since; the pass draws more casters in dense forest. `governorStatus` no longer names the shadows.

### D-673 · 2026-12-17 · holds · A road piece the deficit check sends to its fallback class

**Question.** WP-2.112b's deficit check (D-670's amendment) routes a road piece again where its first line holds more than 25 m of deficit at its class's grade: with `maxOver` 1.5, then by the next class of its fallback list. Most of the pieces it replaces go to the fallback class, which for a great road and a cart road is the mountain class (14%, curves down to 12 m), so more of the great roads run as mountain roads over their climbs. Is that the right answer, and are the check's figures?

**What the code does** (generator 34, `LINK_TUNING.deficit`: `limit` 25 m, `maxOver` 1.5, the corner line read every 10 m on the router's ground; a road's pieces only, a path not checked). On seeds 1983, 4, 7 and 27, 56, 66, 64 and 44 pieces exceed the limit and 46, 45, 59 and 42 of them are routed again within it; the pieces routed by a fallback class rise from 10, 16, 9 and 4 to 52, 57, 64 and 39, the forced ones stay 3, 6, 5 and 0; 40, 36, 34 and 32 links change. A piece that neither search brings within the limit keeps its first route (10, 21, 5 and 2 pieces), and with it the arches of D-674.

**Options.** (a) As built: the fallback class takes the climb at its own grade in switchbacks, the road on the ground and its class's figures where the land allows. (b) Keep a great road's piece in its class and accept the arches or bores the profile gives it (generator 33). (c) Price the sustained excess in the search itself (a deficit carried along the search's state), so a piece finds the line within its class's grade that a fallback now finds, at more search per piece: D-670's (a) in full.

**Recommendation.** (a): the mountain class is what the fallback list is for, and the climbs are the land's; (c) if the great roads' switchbacks read wrong in play.

**Decided** 2026-12-17 (Niklas, at the sign-off of WP-2.112 and WP-2.112b: "It looks great. Accept your decisions."). Holds as recommended.

_Measured 2026-12-17 on the G14 (Niklas), seed 1983 at generator 34:_ the alignment 7,344 links, 45,099 km in 96.1 s on 8 workers against 65.0 s at generator 33 (+48%, where lavapipe measured the stage ×1.11): routing not overlapped 39.0 s (19.1), the roads' data tiles 25.9 s (19.4), the paths' level-5 tiles 18.9 s (16.8), the river lookups 12.3 s (9.7), the profile in the workers 11.1 s (7.0); the seams 78 of 78 portals in 4.6 s; the world in 150.3 s against 119.7 s. A known gap.

### D-674 · 2026-12-17 · holds · The arches D-660's measure still calls unwarranted at generator 34

**Question.** WP-2.112b's done-when asks for the unwarranted valley bridges back to generator 32's 28 on the four seeds, or explained. Generator 34 has 45 (9, 15, 19 and 2; 67 at generator 33). What are they?

**Found** (`tools/valleyBridges.preview.ts` with `LIST=1`, which now prints each unwarranted site with its measure and the deficit at the class's grade within 2 km of it). 19 are the deck-lifted bridges on roads over drawn lakes (4, 6, 7 and 2), as many as at generator 32 (4, 8, 5 and 2) and D-670's (c) for the water discussion. The other 26 (5, 9, 12 and 0; 9 at generator 32) are low runs of arches, 25 to 38 m high and 20 to 400 m long, in eight stretches on six links (seed 1983's link 596, seed 4's links 17 (three stretches), 30 and 503, seed 7's links 18 and 551), each stretch counted once per run of arches: a road climbing at its class's grade (the chord between the points where its design meets the ground within 0.2% of the class's maximum) over a hollow 24 to 38 m deep, the ground within 2 km of it holding 31 to 129 m of deficit at the grade. D-660's measure reads the chord's grade and not the ground's, so a hollow climb that a road on the ground could not hold at its grade passes as unwarranted. They are the over-grade climbs the deficit check leaves: pieces whose first route stands (the mountain class being the last of the list) or whose corner line holds less than the limit before the plan's fitting shortens it (D-670's diagnosis: 30 to 75% more deficit along the plan than along the corner line).

**Options.** (a) Accept them as embankments on arches at the class's grade, and read D-660's measure with the deficit beside it. (b) The check on the fitted plan instead of the corner line, or a lower limit (15 m): more pieces routed again, more of them by the fallback class. (c) D-673's (c), the sustained excess priced in the search.

**Recommendation.** (a) now; (b) or (c) if they read badly in play, with `junction0` (Known Gaps).

**Decided** 2026-12-17 (Niklas, at the sign-off of WP-2.112 and WP-2.112b: "It looks great. Accept your decisions."). Holds as recommended.

### D-675 · 2026-12-17 · holds · The edits' heights relative to the anchor's ground (WP-2.113)

**Question.** The settle pass's GPU test found (2026-12-14) the detail kernel's level-12 vertices standing up to 2.5 cm off the CPU twin on a ~9 km peak under 70 m of edits — 30.3 mm by 2026-12-17, the stack having grown — over D-079's centimeter, while the unedited surface holds 0.98 mm at the same height. What gathers the drift, and what fixes it?

**What the code does.** Nothing logical: the same edits at the lowest dry land agree to 0.02 mm, so the divergence is float32's rounding scaled by altitude alone. At 9 km a float32's ulp is about a millimetre, and the edit walk is a long chain of such roundings — every operator's target lerps and banks, the medial passes' means, the blends — on absolute heights, where the CPU twin evaluates the same records in float64. The unedited surface survives the same height because its chain is short.

**Decision.** The packed records' elevations — a spline segment's design heights, a plane's or a cone's z; an offset's delta and the carving's figures are relative already — are packed relative to the anchor's **ground**, the global height field's bilinear at the anchor (`globalMapSampler`, passed as `DetailOptions.anchorGround`): a function of the anchor alone, so every tile that shares one packs the same bits, as D-144's position anchoring does. The anchor record carries the ground as `g0`, and `editHeight` (and the flat walk's `editWalk`) subtracts it at entry — exact where the ground and the anchor's ground lie within a factor of two, which covers every vertex an anchor serves — runs the whole stack in those meters, and adds it back once at the return. A job with edits throws without the ground, so the drift cannot return silently.

**Rationale.** D-144's trick one dimension over. The walk's numbers stay within the local relief at any altitude (a few hundred metres against the coarse grid's bilinear, an ulp of 0.03 mm there), and the one rounding at the full magnitude is the exit add, half an ulp. Measured: the settle test's worst kernel-versus-CPU on the peak falls from 30.3 mm to 5.9 mm, inside the centimeter; the flat walk writes the same bits, the shared bits hold, every other agreement test is unchanged. No `GENERATOR_VERSION` bump: pages, cuts and slots are synthesized per session, no stored world byte changes (as WP-2.86).

**Bounds.** The margin is 40% because the anchor's ground is the coarse grid's, up to about 2 km from the records' heights on the steepest peaks. A finer zero — a data page read at one fixed level — is the fallback if a world ever needs it; not built.

### D-676 · 2026-12-17 · holds · One repository, two workspaces: the engine Wanderglobe and the game Nornir

**Question** (Niklas, 2026-12-17; P-047). Should the repository split into a world engine and a game before phase 3, and how? **Today.** One package; the layering of `eslint.config.js` keeps `core` and `world` below `history` and `game`, and about 95% of the code is engine. **Options.** (a) One package with stricter lint; (b) two repositories now, the engine on npm; (c) one repository with two workspaces, `packages/wanderglobe` (the world engine) and `apps/nornir` (the game, Nornir). **Recommendation.** (c): the boundary becomes a package boundary that tools enforce, while a change across it stays one commit. The test for a borderline case: would a different game set on this same world need it? If yes, Wanderglobe. Carried out as WP-2.114 at the top of the build order, moves only (D-682).

**Decided** 2026-12-17 (Niklas, 2026-12-17, on P-047: "Your suggestions are good."). Holds as recommended. WP-2.114 runs alone, with no other session working in the tree, after the art loop and the branches in flight have landed on `main`, and before Nornir's gameplay slice (P-048).

### D-677 · 2026-12-17 · holds · npm workspaces, not pnpm

**Question** (P-047, Section 1). Which workspace tool? **Options.** (a) npm workspaces; (b) pnpm. **Recommendation.** (a): the project, its lock file and CI already use npm, the commands keep their names, and one hoisted `node_modules` suits the Dropbox folder on Windows; pnpm's hard-linked store and junctions do not, and its strictness about undeclared imports is what the lint rule of D-678 enforces anyway.

**Decided** 2026-12-17 (Niklas, 2026-12-17, on P-047: "Your suggestions are good."). Holds as recommended.

### D-678 · 2026-12-17 · holds · Nornir imports Wanderglobe, never the reverse; lint enforces it in CI

**Question** (P-047, Section 3). How is the dependency rule enforced? **Today.** The layering rules live in `eslint.config.js` and `tests/layering.test.ts`; CI runs the type check, the tests and the build, but not the lint. **Recommendation.** `no-restricted-imports` in `packages/wanderglobe/**` forbids `nornir` and any path into `apps/` (the hoisted root `node_modules` would otherwise resolve it); Nornir's history and game stay headless and import of Wanderglobe only `wanderglobe/contract`, `wanderglobe/edits` and `wanderglobe/core`, with `Math.random` banned in the history and the director (Rule 5); the layering test gains cases at the new paths; and `deploy.yml` runs `npm run lint` on every branch. No separate dependency checker. Becomes Rule 16 in `CLAUDE.md`.

**Decided** 2026-12-17 (Niklas, 2026-12-17, on P-047: "Your suggestions are good."). Holds as recommended.

### D-679 · 2026-12-17 · holds · The exports map is Wanderglobe's public API

**Question** (P-047, Section 2). What may Nornir import, and where is it written down? **Recommendation.** Wanderglobe ships TypeScript source behind an `exports` map: `contract`, `core`, `world`, `edits`, `render`, `dev`, `reference`, and a transitional `internal/*` that keeps today's shell working unchanged. `packages/wanderglobe/README.md` documents each entry, what exists and what is to build: the world queries (a `WorldQuery` façade over the one height function), collision (`KinematicBody`), the edit API with the historian's writer, the rendering hooks (an `EntityLayer` for rigid and skinned meshes in the world's light, fog and shadows) and events (`WorldEvents`: the day's phases, weather, thunder, tiles ready). A test records the count of Nornir's internal imports and fails if it rises; follow-ups bring it to zero.

**Decided** 2026-12-17 (Niklas, 2026-12-17, on P-047: "Your suggestions are good."). Holds as recommended.

### D-680 · 2026-12-17 · holds · The data contract becomes the package's `contract` entry

**Question** (P-047, Section 4). How does the contract of WP-2.110d (D-601) sit at the package boundary? **Recommendation.** `wanderglobe/contract` re-exports `WorldGraph`, `WorldGraphInput`, `HeightService`, `LayeredGround` and `lineOfSight`; `tests/contract.test.ts` moves into the package and imports only from that entry; a snapshot of the entry's export names joins the frozen types and the digests (seeds 1983, 4 and 7, `GENERATOR_VERSION` 32). A change to the types, the surface or the digests needs Niklas's approval named in the commit, as D-601 has it. The historian's writer's record types join the contract when they exist.

**Decided** 2026-12-17 (Niklas, 2026-12-17, on P-047: "Your suggestions are good."). Holds as recommended.

### D-681 · 2026-12-17 · holds · The documents by side, one build order and one decision log

**Question** (P-047, Section 5). Which documents go with which side? **Recommendation.** At the root: `docs/build-order.md`, `docs/decision-log.md`, `TODO.md`, `CLAUDE.md`, `README.md`, `docs/archive/` and the proposals' index with one id sequence. To Nornir: `docs/design.md` (whole) and the game's proposals (P-002 to P-015, P-019 to P-021, P-027, P-030, P-031). To Wanderglobe: `world-design.md`, `visual-style.md`, `art-references/`, `art-loop/` and the engine's proposals (P-001, P-016 to P-018, P-022, P-025, P-026, P-028, P-029, P-032 to P-047), the index marking those with packages on both sides. Entries already in this log keep their paths as written; a note at its top points to P-047's map. Open within it: whether `design.md`'s world sections split off, and whether each workspace gets a `CLAUDE.md` of its own (recommended: not yet).

**Decided** 2026-12-17 (Niklas, 2026-12-17, on P-047: "Your suggestions are good."). Holds as recommended: `design.md` moves whole, and one root `CLAUDE.md` for now.

### D-682 · 2026-12-17 · holds · The split moves files and changes no behavior

**Question** (P-047, Section 5a). What may WP-2.114 change, and how is "nothing changed" shown? **Recommendation.** Files move with `git mv` in commits that hold only renames, so history follows every file; import paths and configs change in later commits; `GENERATOR_VERSION` and the contract's digests stay. A baseline taken twice on `main` and an after on the same machine compare the tests' counts per file, the digests, the maps and renders byte for byte (or within the baseline's own spread, named), the terrain checks' counts on every bench path, the build's output files and the smoke test. Frame times are not compared.

**Decided** 2026-12-17 (Niklas, 2026-12-17, on P-047: "Your suggestions are good."). Holds as recommended.

### D-683 · 2026-12-17 · holds · The ground controller and the walker: a reference body in the engine, cut later

**Question** (P-047, Section 1). `src/game/character/controller.ts` is world physics (the sweep against the layered ground, steps, slopes, falls) plus game tuning (`CHARACTER_TUNING`), and engine tools and tests use it with the walker (`tools/render.preview.ts`, `tunnelWalk`, `spawnGround`, `tests/ground.test.ts`). Which side takes it? **Options.** (a) In WP-2.114, the controller, the walker and `figure-walker.json` move whole into Wanderglobe as a reference body and mannequin; WP-2.115 then cuts a `KinematicBody` (engine) from a `CharacterController` (Nornir, with the tuning). (b) Cut the class inside WP-2.114. **Recommendation.** (a): the engine's tools keep a body without importing the game, and WP-2.114 stays a package of moves.

**Decided** 2026-12-17 (Niklas, on P-047: "Fine to have walker and ground controller as debug in engine"). Holds as recommended, (a).

### D-684 · 2026-12-17 · holds · Nornir owns the site; the engine's explorer modules live in Wanderglobe

**Question** (P-047, Section 1). Where do the app shell, the dev pages and the browser tools go? **Recommendation.** `apps/nornir/` builds the site as today: `index.html`, `viewer.html` and `effects.html` at `/wanderglobe/`, the same URLs. The shell's interface (start and build screens, HUD, time controls, touch, input, debug panel) goes to Nornir; the explorer's parts (the browser bench, free camera, places, overlays, atmosphere settings) and the viewer and sandbox code go to `wanderglobe/dev`; the weather audio to Wanderglobe. Open within it: a later Wanderglobe explorer page, so the engine's browser benchmark runs without the game (recommended after WP-2.115).

**Decided** 2026-12-17 (Niklas, 2026-12-17, on P-047: "Your suggestions are good."). Holds as recommended; the Wanderglobe explorer page waits for WP-2.115.

### D-685 · 2026-12-17 · holds · Saves move to Nornir after the split; the world cache stays

**Question** (P-047, open question 5). `src/world/worldStore.ts` holds the world cache and the saves in one IndexedDB database. **Recommendation.** WP-2.114 moves it whole into Wanderglobe; WP-2.116 moves `SaveStore` and `SaveRecord` into Nornir, with Wanderglobe's database opening a store a game names. The database keeps the name `wanderglobe-worlds`, so no cached world or save is lost.

**Decided** 2026-12-17 (Niklas, 2026-12-17, on P-047: "Your suggestions are good."). Holds as recommended.

### D-686 · 2026-12-17 · holds · The art pipeline and the biome-shot tools go with Wanderglobe

**Question** (P-047, open question 1). The biome shots, the prompts, the concept import, `tools/artloop/` and `docs/art-references/` tune the engine's renderer, but the paint-overs encode an art direction a different game might not share. **Options.** (a) All in Wanderglobe; (b) the tools in Wanderglobe, the concepts and gates as Nornir's art direction on a path given to the tools; (c) a third workspace for the art tools. **Recommendation.** (a) now; (b) the day a second look exists. P-046, Section 5's allowed paths move to the new locations in WP-2.114's own commit.

**Decided** 2026-12-17 (Niklas, 2026-12-17, on P-047: "Your suggestions are good."). Holds as recommended, (a).

### D-687 · 2026-12-17 · holds · The art loop's branches in flight cross the split by merge, or not at all

**Question** (P-047, open question 2). The loop's branches live on Niklas's laptop, unpushed (P-046); how do they survive the moves? **Options.** (a) Merge, park or drop each before WP-2.114 starts; (b) after the split, merge `main` into the branch with `merge.renameLimit=10000` and `merge.directoryRenames=true`, which carries its edits and new files into the moved paths because every move is a pure rename, then rewrite its task file's `paths` with a prefix-map script committed in WP-2.114; (c) rebase. **Recommendation.** (a) for anything near done; (b) for the rest. Niklas lists the live branches before the package starts.

**Decided** 2026-12-17 (Niklas, on P-047: "I am merging the art loop to main soon"). Holds, (a): the art loop lands on `main` before WP-2.114 starts; a loop branch still alive then crosses by (b).

### D-688 · 2026-12-17 · holds · Wanderglobe stays in this repository until its API settles

**Question** (P-047, Section 6). When does Wanderglobe become its own npm package and repository? **Recommendation.** Not now. Later, by `git filter-repo --subdirectory-filter packages/wanderglobe` to keep history, shipping built JavaScript with declarations under semantic versions, once the internal surface is at zero, the contract has gone some weeks unchanged, the README covers every entry, and a second consumer exists or is planned.

**Decided** 2026-12-17 (Niklas, on P-047, asking whether the repository stays: "I would be somewhat sad to lose the wanderglobe history"). Holds: not now. The `wanderglobe` repository on GitHub stays as it is and holds both workspaces, with its whole history; the split is into packages, not repositories. If the repositories ever part, the recommendation is that this one stays the engine's, name and history included, and Nornir leaves for a new repository by `git filter-repo --subdirectory-filter apps/nornir`, which keeps every Nornir file's own log. Nothing is lost either way: the filter copies the history, it does not take it away.

### D-689 · 2026-12-17 · holds · Names: Nornir in the documents, Wanderglobe where data and links depend on it

**Question** (Niklas, 2026-12-17: the game is Nornir, in `apps/nornir`, in all documentation; Wanderglobe stays the engine). What else is renamed? **Recommendation.** The documents and the app's visible title name Nornir; the repository, the Pages path `/wanderglobe/`, the IndexedDB database and the workspace root keep the engine's name, because renaming them breaks links and drops every cached world and save. The painted saga (P-037), the `saga` bench path and `tools/saga.preview.ts` keep their names. Open: whether the site moves to a Nornir path once a playable slice exists.

**Decided** 2026-12-17 (Niklas, 2026-12-17, on P-047: "Your suggestions are good."). Holds as recommended; the site's path is decided when Nornir has a playable slice.

## Decisions on P-048, Nornir's gameplay slice

Niklas's brief of 2026-12-17 and the proposal written from it (`docs/proposals/gameplay-slice.md`). The choices the brief made hold; the mechanisms and numbers the proposal recommends are open until the packages' sign-offs.

### D-693 · 2026-12-17 · holds · Nornir's gameplay slice closes phase 2

**Decision** (Niklas, 2026-12-17). Phase 2 closes with a thin playable slice of the game, built in the game's own package on top of the engine, after the engine–game split (P-047: WP-2.114 and WP-2.115, the saves' WP-2.116 before WP-2.130) and before phase 3: something playable and challenging that keeps the project fun while phase 3 starts, built only from pieces the full game needs anyway, so no effort is thrown away, and that surfaces terrain problems as gameplay problems. The names are P-047's D-689: the game is Nornir, in `apps/nornir`, on the world engine Wanderglobe (`packages/wanderglobe`). The packages are WP-2.118 to WP-2.132.

### D-694 · 2026-12-17 · holds · The challenge: a visible peak before nightfall

**Decision** (Niklas, 2026-12-17). The player starts in the cozy start village and must reach a peak visible on the horizon before nightfall, with wolves along the way. Steep ground cannot be climbed directly, so the player reads the land and finds the paths, trails and passes up. Reaching the peak is success; nightfall or death is failure, with a respawn at the village. The challenge is generated for any seed: the start village from the start-selection rules (`docs/design.md`, Section 8), the goal peak chosen for being visible from the village and reachable by a walkable route. No levels, loot or inventory in the slice.

### D-695 · 2026-12-17 · open · How the challenge is chosen

**Question.** Which village, which peak, and what if a seed offers none? **Recommendation.** From `rng(seed, "nornir-challenge")`, ties by graph index. The village: a village or hamlet in a temperate or mild biome, mean slope under 12° within 1 km, a river within 2 km, scored for coziness times its best peak's score. The peak: a named peak or a local maximum with 150 m of prominence, visible (line of sight from the village's central place at 1.7 m to 20 m under the top, at least 1° over the local horizon, and on the skyline: a ray 0.2° over the top meets no ground within 50 km), reachable on the walkability field, and a challenge (4–15 km away, 500–2,000 m of climb, the beeline crossing unwalkable ground, a route at least 1.3 times the beeline). Fallback: the bands widen twice, then the highest reachable point visible from the coziest village; every seed has a challenge (Rule 10), and the generator reports which rule fired. The rules are the first draft of phase 4's start selection, which replaces them with the same inputs (P-007, P-027.5).

### D-696 · 2026-12-17 · open · The clock, success and failure

**Question.** How does "before nightfall" fit a world whose time runs at one second a second (D-159, open)? **Recommendation.** Keep 1× and choose the attempt's start: the route's estimated time (Tobler's hiking function on its grades, scaled to the run speed) times 1.6 plus five minutes, clamped to 25–60 real minutes before nightfall, the sun 6° under the horizon at the summit. Success: the feet within 15 m horizontally and 5 m vertically of the drawn summit. Failure: nightfall or death; the player wakes in the village at the next day's start time, so weather and wolves differ, and the exploration memory, the attempt count and the best time stay. This does not decide D-159.

### D-697 · 2026-12-17 · holds · The character: a Quaternius humanoid on the universal rig

**Decision** (Niklas, 2026-12-17). Nornir's character is a Quaternius humanoid on the universal rig, with the animation proposal's first milestone: a locomotion blend tree, jump, idle, a basic attack, a hit and a death. The animation proposal (P-020 _Character and creature animation_, on `claude/sharp-ride-ewbj3d`, never merged) recommended a toy rig with converted clips; its ids collide with `main`'s P-020 and D-091 to D-097, so it renumbers when it lands (D-133), and its rig section should then reflect this choice.

### D-698 · 2026-12-17 · open · Assets in the game, code in the engine

**Question.** D-014 says models are built in code from JSON specs, with no hand-modeled assets; the brief's character is a CC0 mesh with clips. **Recommendation.** D-014 keeps holding for the engine. Nornir may ship CC0 assets loaded at run time (`GLTFLoader`, `AnimationMixer`) and drawn through the engine's `EntityLayer` (P-047), each listed in `apps/nornir/assets/PROVENANCE.md` with its source, version and the license text read from the creator's page; no asset whose license forbids redistributing the raw files (P-020's reason to exclude Mixamo). Whether generated peoples later need generated bodies is P-048's open question 3.

### D-699 · 2026-12-17 · holds · Controls of the reference games, with A and D strafing

**Decision** (Niklas, 2026-12-17). Controls and camera follow `docs/proposals/wow-style-controls.md`, with A and D strafing (D-090's default); the free camera stays for debugging (WP-2.22, D-097).

### D-700 · 2026-12-17 · open · How a body moves on slopes

**Question.** The controller refuses climbs over 50° on a 0.6 m probe and never slides; the challenge needs steep ground to be a readable "no". **Recommendation.** D-090's speeds (walk 2.5, run 9, swim 4 m/s) applied in Nornir ahead of WP-2.24; the slope over the capsule's footprint (three samples across 1 m); climb to 40°, stand to 46°, slide above it down the fall line at `g (sin θ − μ cos θ)`, capped at 8 m/s with 20% steering; a 0.35 m step only onto climbable ground; a 1.2 m jump only from climbable ground. The walkability field (D-704) takes the same limits as parameters. The figures are tuning values that WP-2.132 checks against seed 1983's upland.

### D-701 · 2026-12-17 · open · Fall damage: the engine reports, the game rules

**Recommendation.** `KinematicBody` reports the height of a fall when it lands (P-047, WP-2.115), with its impact speed; Nornir deals no damage under 5 m and all of the health at 22 m, linear between; water deeper than 1.5 m catches a fall; a slide that goes airborne counts from where it left the ground.

### D-702 · 2026-12-17 · open · Swimming at a basic level

**Recommendation.** Surface swimming where the water is deeper than 1.1 m, at D-090's 4 m/s, with no breath, no diving and no currents; out at a bank up to 0.6 m high. WP-2.26 keeps the full package.

### D-703 · 2026-12-17 · open · The engine's world queries, events, collision and entity layer

**Question.** A game needs to ask the world where a body can stand and what blocks it, to hear when dusk comes, and to draw skinned figures in the world's light; P-047's Section 2 lists these as engine pieces still to build (`WorldQuery`, collision against trees, rocks and structures, `EntityLayer`, `WorldEvents`), and its open question 8 gives them to the slice as engine packages. The trees' placement lives in the renderer. **Recommendation.** Three engine pieces on WP-2.115's `KinematicBody`, which reports the fall. WP-2.118: `WorldQuery` (slope, normal and fall line over a footprint, surface type, water depth, walkability for a body's height and radius, raycasts) and `WorldEvents` (the day's phases at a sun angle a game names, weather, thunder, tiles ready), each answer with the level it was read at. WP-2.119: capsule overlap and sweep against obstacle records round named bodies (trees of the mesh band, D-557; rocks of the props; buildings' colliders; walls; bridge decks, the mouths' ramps and paving; railings and kerbs), read by `KinematicBody` and `WorldQuery`, the tree and rock placement rules moved from the renderer into a headless module both read; it closes the known gap _No collision with structures_. WP-2.120's engine part: the `EntityLayer` (a skinned material path, the bone upload, culling by distance). This pulls forward WP-2.33's collision classes and records, with its CPU–GPU agreement test, and leaves its rendering in the polish block.

### D-704 · 2026-12-17 · open · The walkability field

**Recommendation.** A grid at 4 m over a region (40 × 40 km for a challenge) from the drawn ground, with slope classes under the limits a game passes, water depth and obstacles; a reachability query and routes by A* with Tobler's cost; built in a worker and cached with the world. It serves the challenge generator, the pacing director, the wolves' chases and the paths' walkability check, and later the director's travel times (phase 4).

### D-705 · 2026-12-17 · open · Paths up the slopes

**Question.** Footpaths, goat paths and game trails are far too sparse on steep ground, and nothing checks that a path is walkable on the drawn ground. **Recommendation.** In `src/world/graph/paths.ts`: footpaths from each settlement to the summits, shoulders and viewpoints over a landmark within 8 km and over saddles between neighboring valleys; trails that keep going above the tree line where they lead to a saddle or summit (amending P-016's fade there) and become goat paths on rock and scree, a variant of the trail with grades to 45% and 1 m switchbacks, not a sixth class (D-495 stands); every stored point checked against D-700's limits on the drawn ground, re-routed or reported. Mountain density within 10 km of a settlement rises from P-016's 0.15 to about 0.4 km/km², and every named peak within 15 km of a village gets a walkable route to its top or a shoulder 100 m under it. The targets are graph facts that exist, so D-581's deferral of the missing destinations stands. `GENERATOR_VERSION` and `ALIGNMENT_VERSION` bump; the contract's graph digest moves by an approval commit (WP-2.110d). Desire paths worn by phase 3's population are a later option (P-048, option C2).

### D-706 · 2026-12-17 · holds · Combat in the slice: tab-target, minimal, replaceable

**Decision** (Niklas, 2026-12-17). Simple tab-target, stick-and-face combat as D-054 decided: target selection, facing and range rules, an auto-attack, two or three abilities, health and a simple resource bar; deliberately minimal and replaceable by phase 5's P-003 and P-004. One mob type, wolves in small packs, and a minimal director.

### D-707 · 2026-12-17 · open · The slice's combat rules and numbers

**Recommendation.** Tab cycles hostiles in a 90° cone to 40 m, nearest first; click selects, Escape clears; attacks need the front 180° and 3.5 m between the capsules' surfaces; an auto-attack every 2.4 s; a 1.5 s global cooldown; vigor, 100 at most and 10 a second back; three abilities: _Strike_ (35 vigor, weapon damage plus 60%), _Hamstring cut_ (25 vigor, half speed for 8 s), _Second wind_ (45 s cooldown, 30% of the health over 6 s); 200 health, 2% a second back after 6 s without damage. Vigor over rage because it never punishes the player for avoiding a fight, and a race against the clock rewards avoiding fights.

### D-708 · 2026-12-17 · open · Wolves and their pack

**Recommendation.** Packs of two to four, 70 health each, a bite every 1.8 s for 9 to 13. Rest and wander within 30 m of home; aggro at 18 m by day and 26 m after sunset with line of sight; a howl brings the pack within 25 m; chase at 9.5 m/s, routed on the walkability field when blocked; members spread round the target; flee under 20% and return after 20 s if the pack still fights; leash at 60 m from the chase's start or 100 m from home, then reset. Wolves move on the same controller with a 45° climb limit, so ground they cannot climb is a refuge. A death topples and fades; no body stays (Rule 15).

### D-709 · 2026-12-17 · open · How the wolf moves

**Recommendation.** A CC0 quadruped with clips (walk, run, bite, hit, death), from Quaternius's animal packs if one fits, through the same import path as the character; P-020's procedural gait engine stays the long-term answer for generated body plans and is not built for one wolf.

### D-710 · 2026-12-17 · open · The pacing director, the seed of the full director

**Question.** Section 7's director arranges the world at generation; who shapes the rhythm of play? **Recommendation.** A runtime pacing director after Left 4 Dead's (build-up, peak, relax): it reads the time since the last fight, the health share, the damage of the last 30 s, the progress along the route and the daylight left, and keeps an intensity from 0 to 1. It spawns one pack at a time out of sight 120–250 m ahead on walkable ground, only 90 s after a fight, at 60% health or more, at low intensity and beyond 1.5 km from the village; it holds back under 40% health; size and rate rise with the climb and toward dusk; at most three packs and twelve wolves; packs far behind despawn. Seeded by `rng(seed, "nornir-director").fork(attempt)`, `Math.random` banned in its folder (Rule 5). It is documented as the seed of the full director: the half of Section 7's role that paces play, with the interface P-014's encounter designer plugs into.

### D-711 · 2026-12-17 · open · Exploration memory

**Recommendation.** Three states: explored (walked within 25 m), seen recently (in view within 20 minutes of play) and unknown; an older sighting fades to a dim "seen" and never reverts to unknown. Sparse chunks per level-6 tile: explored at 24 m, the last sighting's age at 96 m; the viewshed in a worker every 2 s, 360 rays to 6 km. The map shows paths only where walked or seen within 300 m. The memory belongs to the character, a provisional answer to Section 17's question on knowledge after a jump.

### D-712 · 2026-12-17 · open · Nornir's save

**Recommendation.** Nornir's `SaveRecord` (WP-1.4, moved out of the world store by WP-2.116, D-685) gains a versioned `game` field: position, heading, health, vigor, world time, the challenge's state, the exploration chunks compressed with `CompressionStream`, and the director's clocks. No save in a fight; an autosave every 60 s and at success and failure. Wolves are not saved; a loaded game begins with 60 s of quiet.

### D-713 · 2026-12-17 · open · The slice's interface

**Question.** D-049 deferred the game's interface to phase 5. **Recommendation.** Bring forward four elements only, in the manuscript style of the originality rules in `docs/design.md` (not on `main` yet): a compass ribbon (the goal's direction, the sun's place, a dusk gauge in the last five minutes), health and vigor bars, a target frame and the map. EB Garamond. No countdown until the last five minutes: the sky is the timer. The debug panels keep the shell's style.

### D-714 · 2026-12-17 · open · The slice's performance budgets

**Decision on the target** (Niklas, 2026-12-17): 60 frames a second in the browser with the character, several wolf packs and vegetation collision. **Recommendation on the budgets.** On the G14 in Chromium along the test route: character 0.4 ms, 12 wolves 1.0 ms, obstacle records 0.3 ms amortized, animation of 13 actors 1.0 ms CPU and 0.5 ms GPU, combat and director 0.1 ms, exploration 0.1 ms (its viewshed in a worker), interface 0.3 ms, actors' draws 1.0 ms GPU, assets under 10 MB; the quality governor's target at 16.7 ms in Nornir instead of 33 ms. The browser bench gains a `nornir` path.

### D-715 · 2026-12-17 · open · The trouble log: terrain problems as gameplay problems

**Recommendation.** The development build logs stuck movement (forward held 3 s for under 0.5 m), a slide starting on a path, a block where the ground draws walkable, a fall through and a lift over 0.5 m, each with a place and a `?goto=` link, exported to the review places, so gameplay's findings reach the terrain packages in the form they already read. Expected first finds: road cut banks steeper than the slide limit that wall a road off from its slopes, and path marks on unwalkable micro-relief.

### D-716 · 2026-12-17 · open · Whether combat later feels more action-oriented

**Question** (the brief). Should later combat feel more action-oriented? **Recommendation.** Keep the rules tab-target (Section 13, D-054) and put feel into timing, hit-stop, the animation and telegraphed wolf lunges that a sidestep can avoid for reduced damage; reopen after WP-2.132's playtest with what it shows.

### D-717 · 2026-12-17 · open · The slice's run order

**Recommendation.** WP-2.118 to WP-2.132 in id order, after P-047's WP-2.114 and WP-2.115, with WP-2.116 before WP-2.130: the engine's world queries, events and collision first, then the character, controls and movement so the slice is fun from its third package, then the walkability field and the paths, which the challenge needs, then the challenge, combat, wolves, the director, exploration, saves and the interface, and the closing playtest. One package in flight at a time; phase 3 opens at WP-2.132's sign-off.

### D-718 · 2026-12-17 · holds · WP-2.103 split: the berms first, the push with the set pieces

**Question.** WP-2.103 names five parts: the snowplow push (the pushed thickness times the inverse map's Jacobian), the strict formation's residual cut per station, the downhill bank on side slopes, bulking by rock, and berms settled to repose in the settle pass, with the volume-balance check and, if it fits, WP-2.102b's Poisson blending. Built whole it is two packages: the berms need a measure of the cut and a shape in both twins; the push needs a producer of layer-0 records in real worlds, which today has none.

**Today.** Built on `claude/vigilant-bohr-26kl2c` as **WP-2.103a**: the residual cut per station from a side-hill section (D-719), bulked by the rock it passes, cast as a berm on the downhill bank on side slopes over 10% and split on gentler ground, shaped to the rock's repose (D-720), drawn as a layer-1 `add` operator with a new `mound` target in the CPU twin and the WGSL; the volume-balance check per berm; off by default for their cost, `?berms=1` and `BERMS=1` (D-721). Not built: the push and the settle pass's berms.

**Options.** (a) **WP-2.103b**, with or after WP-2.104 (organic roads, whose bank push and pin field are the first producers of layer-0 records in a world): the snowplow as layer 0's vertical term — over a base `b = h₀ − d` the moved thickness `d` pulled back and multiplied by the inverse map's Jacobian `J`, `h̃ = h₀ + d (J − 1)`, which conserves the volume above the base without moving anything sideways beyond the warp; the berms settled to repose in the settle pass once it is on by default; WP-2.102b's Poisson blending of the settle residual with it; D-656's readers moved for the pushes (D-722). (b) Build the push now on hand-placed records: nothing in a world would use it until WP-2.104.

**Recommendation.** (a). At D-545's bounds a push of `d` raises a levee of at most `0.25 d` (the Jacobian within `[1 − 6.75x, 1 + 2.25x]`, `x ≤ 0.111`), centimeters for the bank pushes WP-2.104 plans; the berms carry the cut's volume, which is the visible part. WP-2.102b stays its own package, built with WP-2.103b (the settle pass is off by default, so the blending has nothing to act on).

**Decided** 2026-12-17 (Niklas, at WP-2.103a's sign-off: "Sign off, park berms"). Holds as recommended; WP-2.103b is parked.

### D-719 · 2026-12-17 · holds · The residual cut measured from the side-hill section

**Question.** P-043 asks for "the strict formation's residual cut added per station". From what is the cut measured, at load, without a raster of every road?

**Today.** Built on `claude/vigilant-bohr-26kl2c`: the alignment's workers read the drawn ground 8 and 20 m out on each side of every road point (`linkSides`, `sides.ts`; a least-squares rise per meter through the point's ground, clamped to ±3) and store it with the record (`Alignments.side`, two float32 a point; `ALIGNMENT_VERSION` 11; `GENERATOR_VERSION` stays 34, the ground unchanged with the berms off). At load `corridorBerms` takes at each point the road engineer's side-hill section: each side a half-plane of ground through the centerline's ground at its measured rise, against the formation (level over the half-width) and its bank, the cut bank at the carving's runs (cover over the rockhead, rock below with its benches) and the fill's run, lengthened by the road's age, out to where the bank meets the ground (at most 60 m). Its cut `C` and fill `F` are closed-form. The spoil is `max(0, b·C − F)` per meter of road, the bulked cut less what the fill takes (cut and fill first). The measure costs 5.5 to 6.5 s on one core per world in the alignment's workers, no tile more (seed 1983 on lavapipe, before and after side by side: the stage 749.3 → 754.6 s, ×1.007, the plans, profiles and structures unchanged).

**Options.** (a) As built: one sample pair per side per point, analytic sections. (b) A raster of the formation against the drawn ground per tile (exact, as `tools/crossSection.preview.ts` measures): about 300 million cells a world, as WP-2.94b's settle study found. (c) Spoil from the corridor's records alone, the ground taken level across: it misses the side-hill cut that makes most of the spoil.

**Recommendation.** (a). The section is what a road engineer uses for quantities; the error is where the ground across a road is not a plane over 20 m, which the smoothing along 40 m averages.

**Decided** 2026-12-17 (Niklas, at WP-2.103a's sign-off: "Sign off, park berms"). Holds as recommended.

### D-720 · 2026-12-17 · holds · The berm's form and where it goes

**Question.** D-547 places berms (downhill bank on slopes over 10%, split on gentler ground; bulking 1.3 to 1.6 rock, 1.1 to 1.25 cover; repose 0.6 × talus capped at 35°). What shape, how high, and where are they kept out?

**Today.** Built on `claude/vigilant-bohr-26kl2c` (`BERM`, `berms.ts`; the `mound` target, `stack.ts` and `gpuEdits.ts`): a berm is a spline operator in layer 1 (`add`), its section `smax(0, smin(h, h − sd·tan, k), k)` with `k = 0.35 h` round the crest and the toe — a flat top of half-width `t` and flanks at `tan`, its area `2ht + h²/tan` in closed form (the crest's rounding and the toe's cancel) — on a centerline `gap` (1.5 m) beyond the bank's toe or the cut's catch, smoothed over ±40 m along the road. The flanks stand at the repose less the ground's fall on the downhill side (at least 0.12 m/m relative to the ground), so no downhill face is steeper than the rock's repose; a berm rises to at most 6 m and widens its top beyond that, at most 24 m across, the rest of the spoil hauled (not drawn). Its footprint widens and narrows at most 0.5 m per meter along it, from nothing at its ends, so its ends fall gentler than the repose and no round end reaches past a narrower neighbour (without it a 38 m berm 48 m wide drew 1.73 times its volume). A berm is cut where its centerline would turn more than 30° between two points or double back (the inside of a tight bend), and it keeps off the inside of a bend whose radius is under 1.6 times its outer edge, 45 m (with a 25 m fade) clear of every tunnel's apex so no seam moves, and fades in over 25 m at a corridor's ends. Under 1.5 m² of spoil a meter, 40 m of road or 0.3 m of height, no berm. On the four seeds (`tools/berms.preview.ts`): 78,998, 77,533, 66,478 and 86,339 berms (1983, 4, 7, 27), 17,500, 16,900, 14,500 and 19,200 km of them, a median 1.2 m high and 8 m wide (90%: 2.4 to 2.6 m, 19 to 22 m), 259 to 360 at the 6 m cap; of the bulked spoil (163 to 181 million m³ a world) 46%, 46%, 40% and 54% is cast and the rest left with the road (the ends' and widths' tapers, the mouths, bends and sharp turns, the widest tops). Every berm's balance within 2% (the worst 1.0062, 1.0062, 0.9935 and 0.9910). On the final surface with every edit, over the drawn ground (every 25th berm, 1,208 to 1,604 data tiles of level 6): a berm keeps a median 0.89 to 0.92 of its volume, 10% under 0.60 to 0.62 (where rivers, lakes and other roads' formations take it). Its bare share of the ground (the `mound` cover, `BERM_SHAPE.bare`) rises from 0.3 to 1.5 m of fill to 0.9. Rivers clip it (protection), lakes and other roads' formations paint over it.

**Options.** (a) As built. (b) Haul nothing: every cubic meter drawn, berms up to 6 m high and as wide as the spoil asks (up to 700 m flat tops on deep side-hill cuts — a road that should have been a tunnel). (c) Lower `hMax` (3 to 4 m) and more hauled. (d) Haul the rest to the road's own fills along it (a mass haul over the link, as road builders balance cut and fill): more of the earth stays, in embankments instead of berms; a larger change to the profile, with WP-2.103b or later.

**Recommendation.** (a), judged from the renders and in play; `topMax` and `hMax` are the knobs if the berms read too large or too many.

**Decided** 2026-12-17 (Niklas, at WP-2.103a's sign-off: "Sign off, park berms"). Holds as recommended, the tuning left for when the berms return.

### D-721 · 2026-12-17 · holds · The berms' cost and switches

**Question.** Niklas (2026-12-17): treat the cost as a gate — the frame-time edit cost against D-657's 3% bound, generation and alignment time before and after on one machine, the cost off the per-frame path where possible, and a switch for each part.

**Today.** Built on `claude/vigilant-bohr-26kl2c`, measured on lavapipe (this machine's CPU), each before and after in the same run. **Edited tiles** (`tools/edits.cost.preview.ts`, seed 1983, 32 benchmark tiles at levels 7, 9, 11 and 12, five builds each, two runs): the detail kernel 494 → 638 ms and 518 → 672 ms (×1.29 and ×1.30) with the berms — ×1.53 to ×1.66 at level 7, ×1.35 to ×1.38 at level 9, ×1.09 to ×1.28 at levels 11 and 12 — and the CPU twin ×1.34 to ×1.38: about ten times P-043's 3% (D-534). The cost is the second spline walk: a berm is its own operator, as many segments as the roads beside it, listed on every tile its reach touches. **Load** (main thread): the bake 1.3 to 1.4 s on an idle machine (2.0 to 2.9 s beside other runs), the edits' assembly 1.7 to 1.9 s → 4.0 to 4.4 s; together about 3.6 to 3.9 s more at every load, against P-043's 5 s for a cold build. **Alignment**: the sides 5.5 to 6.5 s on one core in the workers; seed 1983's stage 749.3 → 754.6 s (×1.007), the plans, profiles and structures unchanged. Memory not measured. Since the bound is passed, the berms are **off by default** (`BERMS_BY_DEFAULT`): `?berms=1` in the app, `BERMS=1` in the tools (`VIEWS=berms` turns them on in the render preview); with them off no world's ground changes and `GENERATOR_VERSION` stays 34 (the record's `side` is the alignment's, `ALIGNMENT_VERSION` 11). Not measured on the G14.

**Options.** (a) As built: off by default until a cheaper form exists. (b) Fold the berms into their road corridor's record: per point, each side's offset, height, top and tangent, evaluated in the corridor's own walk where it already has the nearest point and the distance (no second walk, no extra pieces per tile); the corridor's reach widens to its berm's edge, which lists it on more tiles. Expected a few percent, to be measured; with WP-2.103b. (c) Only from level 10 on, and only berms over 1 m: levels 11 and 12 alone measured ×1.09 to ×1.28, still over the bound. (d) Bake the berms' raise into per-tile pages at level 10 to 12 like the settle pass's residual (WP-2.94b: about 190 MB a world for the banks' residual at 1 m): no per-vertex walk, but memory and a bake. (e) Accept the cost: an edited tile's synthesis is paid once per tile, not per frame; the G14's run of the block in the handover says what it is there.

**Recommendation.** (a) now; (b) in WP-2.103b, gated on the same measure; (e) only if the G14 shows the tile builds do not reach the frame time in play.

**Decided** 2026-12-17 (Niklas, at WP-2.103a's sign-off: "Sign off, park berms"). Holds: the berms off by default, `?berms=1` and `BERMS=1` to see them. Option (b), the berms folded into each road corridor's record, is the path back, measured against the same 3% bound.

### D-722 · 2026-12-17 · holds · D-656's readers with the berms

**Question.** D-656 (holds) moves the tiles of level 6 and coarser and the canopy shell's clearing bits to the deformed ground "when a producer moves real ground (WP-2.103's organic roads, WP-2.104's set pieces)". WP-2.103a puts berms into worlds: do they move now?

**Today.** The berms are a vertical term of layer 1 like every strict edit, no layer-0 record: the level-6-and-coarser tiles (written from pages without edits), the canopy shell's clearing bits and the map's relief do not draw them, as they draw no cutting or embankment, and the geomorph hides the change at the level where the edits begin. No world has a layer-0 record yet; D-656's list is unchanged.

**Recommendation.** Leave D-656's readers where they are with WP-2.103a and move them with WP-2.103b and WP-2.104, which make the first records that move ground sideways, as D-656 says.

**Decided** 2026-12-17 (Niklas, at WP-2.103a's sign-off: "Sign off, park berms"). Holds as recommended.

### D-724 · 2026-12-17 · holds · WP-2.104 split: the organic roads first, the bank push and ruts with WP-2.103b

**Question.** WP-2.104 names the wobble after `fitPlan`, the undulation in the profile's target, camber, width and ruts as targets with the ruts and the crown in the shader from the same function, the bank push in the shoulders, the pin field from the structure records with its fade, and age where D-543 decides. The bank push is layer 0's snowplow, which WP-2.103b holds and which is parked (D-718); ruts as height targets are a few centimeters across a few decimeters, under the finest mesh's 2 m; the shader's crown and ruts read the road's own noise today. Built whole it is two packages.

**Today.** Built on `claude/vigilant-bohr-26kl2c` as **WP-2.104a**: the wobble in the plan (`wobbleOffsets`, pinned at the ends, the river crossings, the bores with their ramps and the arches), the surface in the corridors' segments (crossfall, the great road's crown, the width, the undulation; D-725), the pin field from the retention span (D-663) and the structures, a switch for each part (D-726). Not built: the bank push, ruts as targets, the shader's crown and ruts from the shared function, age.

**Options.** (a) **WP-2.104b** with WP-2.103b when it returns: the bank push as layer 0's vertical term in the shoulders (D-718's snowplow), the ruts and the crown in `roadProfile.ts` and `roadShading.ts` from `sectionLift` and the corridor's section (the shader reads the crown's and the crossfall's per-point words through the road's own vertex data, the ruts stay shading under the mesh's resolution), age (D-543: the banks settle, the ruts deepen, `κ` rises). (b) Build the shader's part now without the push: the paint follows the crown and the crossfall the edit already writes. (c) Leave the ruts as shading for good.

**Recommendation.** (a), with (b) folded into WP-2.104b: the shading reads the geometry's normals today, so the crossfall and the crown already show in the light; the shared function matters once the ruts are drawn from it.

**Decided** 2026-12-17 (Niklas, at WP-2.104a's sign-off: "It all looks great."). Holds as recommended; WP-2.104b is parked with WP-2.103b.

### D-725 · 2026-12-17 · holds · Where the organic terms live: the wobble in the plan, the surface in the corridor's record

**Question.** D-536 amends D-494: the plan and the profile take the wobble and the undulation. Where does each term go so the two twins agree, the stitching stays exact and the cost stays off the frame?

**Today.** Built on `claude/vigilant-bohr-26kl2c`. **The wobble** moves the plan's points sideways in the worker before the ground is read and the profile designed (`organicProfile`): the profile, the structures and the record follow the moved line, and every reader of the record (the paint, the map, the clearings, the bridges and tunnels) sees one road. Its amplitude is D-541's held to half the curvature of the class's tightest radius less the routed line's own (`WOBBLE_CURVE`), so no bend tightens past the class. **The undulation** first went into the profile's design and the record: the record's thinning (0.25 m in profile, 1 m in plan) erased most of it and kept 24% more points for the rest. It now lives in the edit: two seeded waves in the profile target's parameters (six words of `OP_PARAMS`, unused by a profile until now) times a per-point scale in the corridor's segments, evaluated analytically by both twins at the vertex's station, so it costs no stored point. The scale holds the drawn centerline within 0.99 of the class's grade on every stored segment, and is 0 over fills of 5 m and cuts within 2 m of the class's deepest (the causeways' and the gorges' masonry read the record). **The section** (the crossfall and the crown) is three more words per segment end with the chord's plane normal, so the offset across is one dot product on both twins. The crown lowers the edges (`−k (x/hw)²`): the centerline keeps the design and the crown's fade at a pin adds no grade (raising the center instead put 0.12 km of seed 1983's great roads 0.3% over their bound). **The width** widens only (0 to D-541's share), so the road's paint, drawn at the class's half-width, stays on the formation; D-541's "± 5%" becomes "+ 0 to 5%". The medial blend's mean (pass 2) reads the candidates without the lift, the last pass with it (D-726). Every term is a pure function of the record and the seed (`rng(seed, 'alignment').fork('organic')`), so a saved world rebuilds it.

**Options.** (a) As built. (b) The wobble analytic in the edit too (the footprint's signed distance taken from a line moved by `w(s)`): no stored point, but every reader of the record — the paint, the map, the clearings, the props, the walker's road queries — must apply the same offset. (c) The undulation baked into the record with a finer profile tolerance: more points, the cost D-726 measures for the wobble.

**Recommendation.** (a); (b) as the way to bring the wobble back by default if the G14 shows its stored points too dear (D-726).

**Decided** 2026-12-17 (Niklas, at WP-2.104a's sign-off: "It all looks great."). Holds as recommended.

### D-726 · 2026-12-17 · holds · The organic roads' cost and switches

**Question.** Niklas (2026-12-17): the cost is a gate — an edited tile's synthesis against P-043's 3% (D-534), the world's load and the alignment stage before and after on one machine, the work off the frame, a switch for each part, and a part over the bound shipped off by default.

**Today.** Built on `claude/vigilant-bohr-26kl2c`, measured on lavapipe (this machine's CPU; `tools/edits.cost.preview.ts`, seed 1983, the 30 edited tiles of its 32 benchmark tiles at levels 7, 9, 11 and 12, the GPU detail kernel and the CPU twin, sums of per-tile medians; the organic setting and the one without timed in turns in the same run, since the second of two settings timed one after the other ran about 8% faster). **The surface** (crossfall, crown, width, undulation) against none on the same record: on generator 34's record (the default world) ×1.03 and ×1.04 on the GPU and ×1.01 and ×1.01 in the CPU twin, on the wobble's record ×0.99 and ×1.01 and ×1.00 and ×0.95 — four runs, a mean of ×1.02 on the GPU within a spread of ±3%; without the undulation ×1.00 and ×0.99, ×1.02 and ×1.05. Before its lift was left out of the medial blend's mean (pass 2 reads the candidates only to widen their bands) it cost ×1.06 and ×1.05 on the GPU, the undulation alone ×1.06: the waves were evaluated twice per candidate. **The wobble** (its record against the plain one, with the surface): ×1.04 and ×1.03 on the GPU and ×1.05 and ×1.07 in the CPU twin against ×0.99 to ×1.01 and ×0.95 to ×1.00 for the surface alone, so about 2 to 3% on the GPU (0.8% in the two runs before the pass-2 change) and 5% in the CPU twin: its 20% more stored points are 20% more segments to walk. It also makes the alignment stage ×1.037 (654.4 s against 631.0 s on one core; its profile step 20.4 s against 16.5 s, the rest the routing's own spread) and the corridors' index 1.8 s against 1.2 s. The edits' assembly at load (`alignmentCorridors` and `terrainEditsFor`, on the app's main thread in `editsOf`): 2.10 and 2.01 s with the surface against 1.72 and 1.60 s without (+0.38 and +0.41 s on this machine; `roadSection` is about 0.22 s of it, its camber 0.14 s, the rest the longer segment records indexed), 2.1 to 2.8 s with the wobble's record. The alignment stage with the default switches: 632.9 s against 631.0 s (×1.003), its record the one generator 34 aligns but for its time. The before code against the after code's edits without the surface is within the runs' spread (507 and 536 ms against 500 and 503 ms, separate processes). **Switches:** `?organic=0|1`, `?roadWobble`, `?roadUndulation`, `?roadCamber`, `?roadWidth` in the app; `ORGANIC`, `ROAD_WOBBLE`, `ROAD_UNDULATION`, `ROAD_CAMBER`, `ROAD_WIDTH` in the tools. **Defaults:** the surface on (a mean of 2% within the bound, 0.4 s at load); the wobble off (`ORGANIC_SWITCHES`), at the bound on the GPU and over it in the CPU twin.

**Options.** (a) As built: the wobble off until it is measured on the G14. (b) The wobble on: about 2% on the GPU, 5% in the CPU twin (the walker's patches and `?detail=0`), the world's record 20% larger and its load about 0.5 s longer. (c) The wobble analytic in the edit and its readers (D-725 (b)): no stored points, a few operations per candidate like the undulation. (d) The wobble on cart roads only (the great road's 0.5 m is mostly lost to the thinning anyway).

(e) The surface computed in the alignment's workers and stored with the record (12 bytes a point, about 4 MB a world), or at load in a worker, to take its 0.2 s off the main thread.

**Recommendation.** (a) now; (b) if the G14 shows the edited tiles within the bound with it, else (c) in WP-2.104b; (e) if the load's main-thread time matters on the G14.

**Decided** 2026-12-17 (Niklas, at WP-2.104a's sign-off: "It all looks great."). Holds as recommended: the surface on, the wobble off by default (`?roadWobble=1`).

### D-727 · 2026-12-17 · holds · What the wobble changes in a world, and the versions

**Question.** The wobble moves every road's stored line by up to 1.5 m (a great road's 0.5 m mostly thinned away): what else moves with it, and do `GENERATOR_VERSION` (34) and `ALIGNMENT_VERSION` (11) bump?

**Today.** Built on `claude/vigilant-bohr-26kl2c`. Seed 1983 with the wobble (`tools/alignment.preview.ts`, `tools/valleyBridges.preview.ts`): 383,030 stored points against 320,134 (8.1 against 6.7 MiB); tunnels 39 to 35 (12.1 to 11.9 km: four bores gone where the moved line no longer needs them, one moved), the valley bridges 24 to 24 (one gone, one new, none of them unwarranted) and the unwarranted ones 9 to 4; causeways 83.1 km as before; the grades within class (steepest 7.96, 11.94 and 13.94%); the 70 portals' seams all closed within 1 cm, the drawn ground at the seams a median 0.42 m against the 78 portals' 0.41 m before. Seeds 4 and 7 with the wobble: 20 and 19% more points; tunnels 49 to 49 and 29 to 28; valley bridges 37 to 41 on seed 4 (five gone, eight new, one of them unwarranted, the unwarranted 15 to 14) and 29 to 29 on seed 7 (the unwarranted 19 to 15); the grades within class. Seed 27 was not aligned (the run stopped at this session's time limit). Without the wobble (the default, D-726) the record is the one generator 34 aligns, bit for bit, and only the edits change: the 78 portals' seams closed within 1 cm and the drawn ground at them a median 0.41 m as before; the contract's coarse fields, graph and sampled heights (no corridors) do not move. So `GENERATOR_VERSION` stays 34 and the contract's version case passes; `ALIGNMENT_VERSION` stays 11, the record gains `wobble` (absent: none), and the app aligns a stored record anew when its wobble is not the one asked (`?roadWobble=1`); the stored seams are traced anew under any surface switch off its default. The bench paths read the drawn tiles without edits (the tunnel path aside, left alone), so they are not laid out again.

**Options.** (a) As built. (b) Bump `GENERATOR_VERSION` to 35 for the drawn roads' change (every cached world regenerates whole, the contract's version case fails until Niklas moves the pin). (c) Bump `ALIGNMENT_VERSION` too when the wobble goes on by default.

**Recommendation.** (a); (c) with (b) of D-726 when the wobble goes on by default.

**Decided** 2026-12-17 (Niklas, at WP-2.104a's sign-off: "It all looks great."). Holds as recommended.

### D-730 · 2026-12-17 · holds · The build's cheap checks: which, where, at what cost

**Question** (WP-2.99, P-042's stage 8, D-501, D-510). Which of P-042's checks run in every build the app makes or loads, where do they run, and what may they cost?

**What the code does** (`src/world/networks/worldChecks.ts`, `src/app/main.ts`'s `checkWorld`). The build's last stage, after the scenes and before the build screen closes: the **record's checks** (`recordChecks`: the length of road on the ground over its class's maximum, the length in tunnels over 25%, every portal of every bore with a seam that is closed and of finite loops of three or more vertices) run in a worker of their own (`alignment.worker.ts`, `kind: 'checks'`), the record and the seams copied to it; the **edits' checks** (`editsChecks`: no raise over 1 cm inside a protected channel, sampled every 20 m along every carved segment in a level-12 tile an edit reaches; the bores' hold, 8 m of rock over the crown at every record point on a bore's axis clear of the faces' 60 m ramps; layer 0's record and folding checks; with `?berms=1` the balance of 200 berms evenly through the list within 2%) on the main thread, where the edits live. A failure never stops the build (D-510); the report, a row per check with its measure, value, threshold and its own cost, goes to the debug panel's _Build checks_ and, with `?dev`, to the console; `?checks=0` leaves the stage out (`WORLD_CHECKS.enabled`). The spikes, continuity, materials and the faces' gaps read the drawn tiles and stay in the tools (`tools/edits.report.preview.ts`, `tools/seams.preview.ts`), as P-042's table places them. **Cost** on the tools' machine (a 4-thread Xeon at 2.3 GHz, Node; `tools/worldChecks.preview.ts` on the four seeds and the cold build's `Checks` phase, `tools/timings.preview.ts`): the record's 60 to 100 ms, the edits' 1.4 to 1.6 s, of it the channels' sample 1.37 to 1.58 s (46,000 to 58,000 samples of the edits at about 27 µs each), the cover 5 to 41 ms and layer 0 nothing (no world has a record). The channels' check every 4 m in level-8 tiles, as first written, took 19 to 22 s (1.35 to 1.46 million samples); level 12 and 14 tiles at 4 m still 5 s. The world's output does not change: a cold build of seed 1983 on this branch writes generator 34's record bit for bit.

**Options.** (a) As built: about 1.5 s of the main thread at the end of the build screen, within P-042's 3 s for stage 8. (b) The channels' sample left to the tools (the stack's protection, applied last, holds it by construction): the build's checks then cost about 0.1 s. (c) The channels' check moved to the worker with an excerpt of the edits round the rivers, as the seams' tasks carry theirs (`seamBake.ts`), off the main thread at the excerpt's assembly.

**Recommendation.** (a); (c) if the second shows as a hitch at the end of the build on the G14, (b) if the excerpt costs more than it saves.

**Decided** 2026-12-18 (Niklas, at WP-2.99's sign-off: "Close P-042, fix mouths"). Holds as recommended.

### D-731 · 2026-12-17 · holds · The tunnels' grade over 25% in the stored record

**Question.** The build's grade check finds the stored record steeper than P-042's 25% in tunnels on every benchmark seed: 128 m on seed 1983 (links 259 and 780), 192 m on seed 4 (link 17), 30 m on seed 7 (link 714) and 20 m on seed 27 (link 190), the steepest 25.07 to 25.15%; and 13 m at 14.05% on the ground on seed 27's link 445 (a mountain road, 14%). Why, and what is done?

**Found.** The profile holds every class's bound a little under its maximum (`GRADE_HOLD`, D-552), because the record keeps fewer points than the plan and its chords across a bend are shorter than the plan's arc; a bore's bound is `TUNNEL_GRADE` itself (`linkProfile`, `Math.max(g, TUNNEL_GRADE)`), so a thinned bore's chords on a curve run up to 0.6% over it: segments of 18 to 30 m on curving bores, 4 to 5 cm more rise than 25% allows. Seed 27's 13 m is a hairpin's chord at the class's held bound, 0.002% past the check's float32 slack. Nothing in play shows it.

**Options.** (a) The bore's bound held by `GRADE_HOLD` too (one line in `profile.ts`), with the next package that bumps `GENERATOR_VERSION` (the bores' profiles change by centimeters; the contract's digests move). (b) The check's tunnel threshold widened by the chord's share (25.2%). (c) Leave it: the report names it.

**Recommendation.** (a) with the next generator bump; until then the check stays at P-042's 25% and names the links.

**Decided** 2026-12-18 (Niklas, at WP-2.99's sign-off: "Close P-042, fix mouths"). Holds as recommended: built with the mouths' package, WP-2.133, at its generator bump.

**Built** 2026-12-18 (WP-2.133, generator 35): `GRADE_HOLD` moved to `alignment.ts` beside `TUNNEL_GRADE`, and `linkProfile` holds a bore's bound at `TUNNEL_GRADE × GRADE_HOLD`. Seed 1983's new record: 0 m of tunnel over 25%, the steepest 24.89%.

### D-733 · 2026-12-17 · holds · P-042's budgets: the generation's added time and the storage

**Question** (WP-2.99). P-042 allows its stages about 22 s of a cold build (the reference laptop, 139.5 s then) and at most 40 MB a world added to IndexedDB (D-500). Where does the code stand?

**Measured.** _Time_, a cold build of seed 1983 on lavapipe (`tools/timings.preview.ts` with `ALIGN=1`, the roads inline on one core; `tools/out/wp2099/timings-1983-512-lavapipe.md`): 851.8 s, of it the planet 5.0 s, the terrain 157.8 s (erosion 150.5 s), the roads 668.2 s (the data tiles on the GPU 386.9 s, the routing 281.3 s), the edits' assembly 2.5 s, the seams 16.8 s on one core (the tiles 0.7 s), the checks 1.5 s. P-042's own stages: the profile and structures with their ground 20.5 s on one core, 2.6 s as the pool's share of eight workers (WP-2.103a's log of the same record; the ground beside the roads, P-043's, 6.1 s on one core); the edits 2.5 s; the seams 16.8 s on one core; the checks 1.5 s: about 8.6 s with the app's pool, 41 s on one core. The profile's data tiles are no longer apart from the router's: since WP-2.112 the roads route over the same level-6 tiles and the plan lies inside its bands, so the stage's counter holds them together. On the G14 (Niklas's build of 2026-12-17 at generator 34, with a test pass running beside it): the profile's ground 3.1 s and the profile and structures 11.1 s summed over eight workers (about 1.8 s of the pool, the slowest link 1.1 s), the seams 4.6 s; the edits' assembly and the checks were not apart in that report (the scenes' 26.9 s held the edits), and have their own laps from this package (`edits: the stack's assembly`, `checks: …`). Settled banks: off (D-580), so P-042's 8 s settle and its stored residual cost nothing. _Storage_ (the alignment record as v8 writes it, which IndexedDB's structured clone matches within a few bytes a field): 9.65, 9.76, 8.22 and 10.35 MB on seeds 1983, 4, 7 and 27 against 5.71, 5.71, 4.85 and 6.12 MB before P-042's stages (WP-2.91's records of 2026-12-11), +3.4 to 4.2 MB, of it the ground beside the roads (`side`, P-043's berms) 2.2 to 2.8 MB; the seams 14 to 133 kB; nothing else stored (the residual waits for D-521). The stored world itself, the maps and the graph, is about 67 MB.

**Options.** (a) Within both: the added time about 9 to 10 s on the G14 by the figures above against 22 s, the storage about 4.4 MB at most against 40 MB; the G14's cold build with this package's laps confirms the time (the hand-over's command block). (b) Count WP-2.112b's slower routing (the alignment 65.0 → 96.1 s on the G14, a known gap) against P-042: it is D-660's and D-670's, not P-042's stages.

**Recommendation.** (a), confirmed by the G14's run; (b) stays with its own known gap.

**Decided** 2026-12-18 (Niklas, at WP-2.99's sign-off: "Close P-042, fix mouths"). Holds as recommended, the G14's cold build still to confirm.

_Measured 2026-12-18 on the G14 (Niklas), seed 1983 at generator 35:_ the world in 136.5 s; the alignment 77.6 s on 8 workers (65.0 s at generator 33, 96.1 s at 34 with a test pass running); the seams 76 of 76 portals in 3.8 s; the edits' assembly 1.14 s and the checks 0.77 s on the main thread.

### D-732 · 2026-12-17 · holds · P-042's checks on the four benchmark seeds, and whether P-042 closes

**Question** (WP-2.99). P-042 closes "if the checks pass". On generator 34's records of seeds 1983, 4, 7 and 27 (the defaults: the berms and the road's wobble off, the settle pass off, D-580), which of _Invariants and checks_ pass, and why do the others fail?

**Measured** (the build's checks, `tools/worldChecks.preview.ts`; the full set, `tools/edits.report.preview.ts` with windows round every mouth and the benchmark sites, and `tools/seams.preview.ts`; `tools/out/wp2099/`). Seeds 1983 / 4 / 7 / 27:

- **Watertight openings: pass.** Every portal of every bore has a closed seam of finite loops: 78/78, 98/98, 58/58, 10/10.
- **Zero gaps: not applicable as written.** The bitwise seam was for stitched openings, which are parked (WP-2.97b, WP-2.98b: the overlap was enough). The overlap's own measure, the drawn ground off the seam at level 12, is worst 8.66 / 5.55 / 2.41 / 0.62 m (portals 31, 40, 47, 6), median 0.35 to 0.43 m, and 10 to 22 m at level 9; the skirts, wing walls and footings of WP-2.97a cover them, which the renders and the review places show.
- **Grades: fail, by centimeters.** The open is 0 m over on 1983, 4 and 7, and 13 m at 14.05% on seed 27's link 445. The tunnels run over 25% for 128 / 192 / 30 / 20 m, the steepest 25.07 to 25.15%: the bore's bound is not held under its maximum as the open classes' are (D-731).
- **Spikes: fail.** 122 / 113 / 102 / 7 clusters over 2 m/m, of them 111 / 108 / 97 / 1 within a mouth's window, every one but one a crease (D-587 (a)'s designed breaks, where a carved face or a mouth's cut meets the ground) and not a step. The one other is seed 1983's portal 47 on link 596 (45.9 m/m, 46 m), where two corridors' banks meet a hairpin's legs. The worst creases are 17.9 m/m at link 596's portals 35 to 49 (1983), 25.7 m/m at gorge 6 (4), 27.6 m/m at gorge 1, a limestone face (7), and 9.0 m/m at junction 1 (27). P-042's "0 per world" predates the carving by rock (WP-2.95a), which makes faces on purpose.
- **Continuity: fail on seed 1983 only.** There are 25 steps up to 0.44 m, every one between two corridors at portal 47 (the same site); 0 on 4, 7 and 27.
- **Channels: pass.** Nothing is raised: 0 of 2.85, 2.88, 2.66 and 2.88 million samples at 2 m, and 0 of about 50,000 in the build's sample.
- **Materials: fail.** Soil or vegetation is drawn on edited ground past its rock's threshold over 5,689 / 6,479 / 3,435 / 2,483 m² at level 12 (and more at the coarser levels), against P-042's 0 texels. This is the shading's exposure and threshold by rock (WP-2.95b) at the edges of cuts, mostly on cuts.
- **Cover: pass on the axis, by a decimeter off it.** The build's check finds no record point on a bore's axis under 8 m of rock clear of the faces' ramps (least 8.00, 8.00, 8.00 and 16.69 m). The report's stations, which include the crown's sides, find 6 / 1 / 3 / 0 at 7.9 m and none breached: the hold (D-520) keeps the axis at the margin exactly, and the sides sit 0.1 m under it.
- **Folding: pass.** No world has a layer-0 record yet (WP-2.104b is parked).
- **Berms' balance: off by default.** With `BERMS=1`, every berm balances within 2% (WP-2.103a: worst 1.0062, 1.0062, 0.9935, 0.9910).
- **Known gaps, not P-042's checks.** These show in the screenshot set: seed 27's hanging lake (D-670 (c), 3.4 km of arches on link 693) and the low runs of arches (D-674).

**Options.** (a) Close P-042 with the failures above as known gaps, each with its owner. The tunnels' grade goes to D-731 with the next generator bump. The creases are designed (D-587); "0 spikes" is restated as "0 steps, creases only at carved faces and mouths". Portal 47's tear on seed 1983 gets its own small package (two corridors' banks at a hairpin's mouth, as `portal63` on seed 4 was, D-550). The materials go to the bank tone's follow-up. The gaps stay covered by the overlap. (b) Keep P-042 open until each check passes as written. That needs the parked stitching (WP-2.97b) for the zero gaps and a change to the carving's design for the spikes. (c) Close it and change P-042's table to the thresholds the code holds.

**Recommendation.** (a): every failure has a known cause and none is a new defect; P-042's status changes only on Niklas's word. Until then the proposal stays "in build order".

**Decided** 2026-12-18 (Niklas, at WP-2.99's sign-off: "Close P-042, fix mouths"). Holds as recommended: P-042 closes with the failures as known gaps, the spike check restated as creases only at carved faces and mouths; the three torn mouths (seed 1983 portal 47, seed 4 portal 40, seed 7 portal 47) go to WP-2.133.

### D-736 · 2026-12-18 · holds · A road's catch hold at a free end beside a hairpin's other leg

**Question** (WP-2.133, D-732). Seed 1983's portal 47 (link 596) carries the seed's one spike that is not a crease (45.9 m/m, 46 m over the unedited ground) and all 25 of its continuity steps: a wall in the bank beside the mouth. Why, and what is the general fix?

**Found** (`tools/mouthProbe.preview.ts`, `WHY=1`). The corridor that starts at the portal's face is a fill whose bank never meets a hillside steeper than it, so the catch hold (D-519, no forced fade) keeps some 54 m of fill out to 66 m from the road. The link hairpins there: beside that bank runs the same road 95 m further on. The free end at the portal let the hold go by its first segment's half-plane, so a point beside the other leg counted as "past the end", and that release was cut off by `endHold`'s 1 m step at the end's reach plus `CATCH.endMax`: the bank fell 50 m within 1.25 m. The catch's own edge did the same where the gap was large, its fade the corridor's fade whatever the height it let go.

**Built** (`edits/stack.ts`, `edits/gpuEdits.ts`, both twins). (a) A free end has its say only where it is the spline's nearest point: its release eases out as the distance past the end's half-width less the spline's nearest distance grows from 0 to 10 m (`CATCH.endBeside`), so a point beside another leg keeps that leg's hold. (b) At the catch's edge the hold lets go over the gap it holds (at least the corridor's fade, at most `CATCH.endMax`, 20 m), as at a free end. At the mouth the wall becomes a bank of about 4.4 m/m over the hairpin's leg, and on generator 34's record the edits report finds no step and no spike there but two creases; on generator 35's record seed 1983 has one continuity step (0.30 m, at a mouth the new record brought, the same with the old edit code) and no spike but creases. The detail kernel's twin agrees within the centimeter (`tests/gpu/detailKernel.test.ts`).

**Recommendation.** Keep (a) and (b). A bank that never catches still reaches 20 m past its reach (D-519); only how it lets go changes.

**Decided** 2026-12-18 (Niklas, at WP-2.133's sign-off). Holds as recommended.

### D-737 · 2026-12-18 · holds · The ground over a bore's first meters: the bores' roof

**Question** (WP-2.133, D-732). Seed 7's portal 47: a slab of the drawn ground stands into the bore a few meters in, the passage's wall uncovered by 12.5 m. Why, and what is the general fix?

**Found.** The hairpin's lower leg passes over the bore's first 25 m, its bank cutting up through the hill, and the approach's cone and road cut on past the face. The bores' rock hold (D-476, D-520) ramps in over 60 m from each face, so over the first meters it holds almost nothing: the final ground lay under the floor on the axis to about 15 m in and under the crown on one side to 22 m, past the openings' reach of 15 m, so the drawn ground stood inside the passage.

**Built** (`edits/boreHold.ts`, `BORE_ROOF`; `boreRoofOperator` in `edits/operators.ts`, a layer-4 hold with the bores' rock holds). The least ground over a passage: the crown plus 2 m, over the bore's half-width plus 2 m and fading over 10 m beyond, ramped in along the station from 6 m inside each face over 8 m, so it holds in full just inside the openings' reach and leaves the face, its sill and its seam to the mouth's own edits (the face's drawn ground off its seam no worse, the numbers in the handover). It raises only (`max`), and a road cut over a bore's first meters now stands on 2 m of roof. At the mouth (portal 49 on generator 35) the render's slab is gone and the passage's uncovered wall at level 12 falls from 12.47 to 6.65 m; the faces' drawn ground off their seams is no worse on any seed.

**Cost** (seed 1983's benchmark tiles, before and after in turns). The detail kernel's edited tiles take +0.5%. The CPU twin's mesh build takes about 8% more, from the extra hold spline beside each bore. A roof cut to each face's first 70 m was tried: on a winding bore, the far piece came nearer an entry than the bore's own first meters and capped its face, so the roof stays one spline.

**Recommendation.** Keep it. The roof is the hill a real mouth keeps; the rock hold's 8 m stays as it was past the faces' ramps. If the CPU twin's cost matters (the height service, the seams' tracing), the roof can join the rock hold's record as a second cap of the same spline.

**Decided** 2026-12-18 (Niklas, at WP-2.133's sign-off). Holds as recommended.

### D-738 · 2026-12-18 · holds · Seed 4's portal 40: a hairpin's upper leg beside the mouth

**Question** (WP-2.133, D-732). Seed 4's portal 40 (link 17): the apron torn at the left wing wall, shards of ground and a dark gap. Why, and what is the general fix?

**Found** (`tools/mouthProbe.preview.ts`, `GRID=`). Link 17's next leg (road 61 in the stack, priority 2) runs past the mouth's left side some 26 to 28 m above the floor, its edge a few meters from the throat. Its bed holds its design (D-569) and hands over within 3 m of its edge, so beside the left wing wall and along the face line the final ground stands as a cliff of 20 m in 3 m. Level 12's facets cannot draw that: where they lean over the throat the face's cutting box (from the floor to the cut's depth, 30 m here, plus 2.5 m) discards them, and what is left reads as shards of ground with the cut's dark back faces and a gap before the mouth. D-736 and D-737 do not change it (the render is the same but for the ground over the bore).

**Options.** (a) The aligner keeps a hairpin's legs apart by their height difference over a bank's run where one of them enters a bore (a record change, a generator bump). (b) A retaining wall from the kit where a road's bed stands over a mouth's throat by more than the wing wall's height (practical first: a cover piece, a render change only). (c) A mouth's cone holds over lower beds for a clearance round its throat, the upper road's edge cut back there (the road's surface would run down the bank). (d) Leave it a known gap: one mouth on the four benchmark seeds.

**Recommendation.** (b) as a small package, with (d) until then: it is the standard fix, it hides the cliff wherever two legs meet at a mouth, and it changes no record.

**Decided** 2026-12-18 (Niklas, at WP-2.133's sign-off). Option (b): a retaining wall from the tunnel kit, built as WP-2.134.

### D-739 · 2026-12-18 · holds · The paving's front kerb as a block

**Question** (Niklas, 2026-12-18). The front kerb of a tunnel ramp, where the ramp begins, is a single double-sided polygon; the rest of the kerb is a block. Can it be a block too?

**Built** (`pavedFloor`, `infra/tunnelKit.ts`). Where the cutting is as wide as the throat and the paving has no verge, the outer end's cap rising across the whole width is the front kerb. It now has the side kerbs' width (0.35 m) as a top and an inner face, of the same stone and height, so it reads as a block from every side. `tests/joins.test.ts` checks the top and the inner face on a winding cart road.

**Recommendation.** As built.

**Decided** 2026-12-18 (Niklas, at WP-2.133's sign-off). Holds as recommended.

### D-742 · 2026-12-18 · holds · The retaining walls over the tunnel mouths: where they stand

**Question** (WP-2.134, D-738 (b)). Where does a retaining wall stand, found from the records on every world rather than placed per seed?

**Built** (`src/world/edits/retaining.ts`, `findRetainingWalls`). The finder reads the stack of the roads within reach of a face, the mouths' cones and terraforms and the bores' holds (without the walls), over the drawn ground the alignment read under each road (`CorridorEdit.ground`, from the record). Along every road (not a mouth's cone) every meter within 60 m of a face, where the road stands at least 5 m over that face's floor, it reads each edge at the road's design and the ground 4 m beyond it (past the beds' 3 m hand-over). A wall stands along an edge that is within 2 m of the design and 10 m or more over the ground beyond, for at least 4 m (gaps of 3 samples bridged), and runs on while the drop is 5 m. A return stands across the road where its own centerline is cut 10 m under its design: a formation's end that the mouth's grading took away. No stone stands within a mouth's throat (1 m past its half-width, 60 m out) or over a cutting's formation. Where the body stands over a bore, its foot stays over the bores' roof (D-737) and its base 0.8 m over the crown. The finder runs as the edits are assembled, in 40 to 260 ms a world (the four seeds, Node; `tools/retainingWalls.preview.ts`).

**Found** (generator 36's edits on generator 35's records): seed 1983, 8 walls at portals 26 and 27 (link 596), 7 to 36 m long and 8 to 28 m high, two of them returns; seed 4, 7 walls at portals 38 and 39 (link 17), 7 to 11 m long and 5 to 30 m high, two returns; seed 7, one wall of 84 m and 27 m at portal 45 (link 714); seed 27, none. Every site is a hairpin's other leg or a road's own approach standing over a mouth's cut.

**Recommendation.** As built, the thresholds tuning values. A wall shorter than 4 m or lower than 10 m is no wall: the beds' banks draw that.

**Decided** 2026-12-18 (Niklas, "Merge off, move on"). Holds as recommended, for the walls when they are on (D-745).

### D-743 · 2026-12-18 · holds · The ground under a retaining wall: two holds, the step inside the stone

**Question** (WP-2.134). A road's bed over a mouth's cut makes a step of 10 to 30 m in less than the finest level's 3 m facets. How does the ground meet the wall without a sliver of cliff before it or a slope into the road?

**Built** (`wallOperators`). Two hold splines of layer 4 per wall, read by both twins as any operator (no new kind in the kernel): the road's level held (`max`) from 0.3 m over the road to 2.9 m out, and the cut's level (`min`, the ground the finder read 4 m out, held over a bore's roof) from 3.1 to 5.8 m out. The step stands 3 m out, in the middle of a body 6 m deep, so the facets across it lie under the stone's flagged top or behind its face. The stone (`infra/retainingWalls.ts`, specs `tunnel-retaining` and `tunnel-retaining-coping`) stands from 0.3 m over the road to the face, its top 12 cm over the road's edge and its base 3 m under the cut's level. The seams' excerpt carries the walls with the tiles they reach, so the seams are traced on the same ground (generator 36).

**Recommendation.** As built. Exact stitching of the wall's toe stays with WP-2.98b (parked).

**Decided** 2026-12-18 (Niklas, "Merge off, move on"). Holds as recommended, for the walls when they are on (D-745).

### D-744 · 2026-12-18 · holds · Seed 4's portal 38: what the wall leaves

**Question** (WP-2.134). D-738 found three things at seed 4's portal 38 (40 at generator 34): the bed's cliff of 20 m beside the left wing wall and along the face line, the shards before the left wing wall, and a dark gap. Which does the wall fix?

**Found** (`tools/mouthProbe.preview.ts`, the finder's samples). Link 17's next leg runs back over the bore 25 to 36 m above it and crosses in front of the face over the approach. The mouth's terraform and cone cut the upper road's formation away in front of the face for about 30 m: the upper road is broken there, its two ends standing over the cutting. The walls stand along the road's edges over the bore and across both cut ends (returns), so the cliff over the headwall is now a stone face. The shards before the left wing wall lie inside the mouth's throat, where no stone may stand, and stay as they were.

**Options.** (a) Where a road crosses over a mouth's cutting, the aligner carries it on an arch over the approach (a record change, a generator bump). (b) The aligner keeps a hairpin's legs apart by their height over a bank's run where one of them enters a bore (D-738 (a)). (c) Leave the shards and the break as a known gap: one mouth on the four seeds.

**Recommendation.** (c) now, (a) with the next record change: an arch over the approach is what such a crossing is built as, and it closes the road.

**Decided** 2026-12-18 (Niklas, "Merge off, move on"). (c): seed 4's portal 38 is a known gap, to be fixed by the routing with the next record change, (a) an arch over the approach or (b) a hairpin's legs kept apart.

### D-745 · 2026-12-18 · holds · The retaining walls' cost and switch

**Question** (WP-2.134; Niklas, 2026-12-18: wary of the cost). Are the walls on by default?

**Measured** (`tools/edits.cost.preview.ts`, seed 1983, before and after in turns, twice, on lavapipe). Over the 48 edited benchmark tiles the detail kernel is unchanged within noise (929 ms before, 926 ms after, the means); on the 4 tiles that hold a wall it is 9% dearer and the CPU twin 24% (with the line kept every meter, 11% and 52%: hence `RETAIN.spacing`, 4 m). The finder adds 40 to 260 ms to the edits' assembly at load.

**Recommendation.** On by default (`RETAIN.enabled`); `?retainingWalls=0` in the app and `RETAINING_WALLS=0` in the tools build none, and the app then traces its seams anew. The walls have no collision yet: a walker on the lower ground passes into the stone (a known gap, with the character's collision against structures).

**Decided** 2026-12-18 (Niklas, "Merge off, move on"). Off by default, against the recommendation: the walls read as dark monoliths and leave portal 38's shards. `RETAIN.enabled` is false; `?retainingWalls=1` in the app and `RETAINING_WALLS=1` in the tools build them, and the app then traces its seams anew. With the walls off the default output is generator 35's, so `GENERATOR_VERSION` stays 35 and the contract's pin does not move.

### D-748 · 2026-12-18 · holds · The run order to the engine–game split

**Question** (Niklas, 2026-12-18): how close is phase 2's main track to the split (P-047) and the gameplay slice (P-048), with several packages parked? **Today** (D-387 as amended): WP-2.134, WP-2.64, WP-2.6 part F, WP-2.65 streams, WP-2.66 interest validation and a discussion of water before the split. **Recommendation.** WP-2.65 overlaps the rivers' rework parked for the discussion of water (Niklas, 2026-12-16), so streams built now may be built twice; WP-2.66 is read first by the director in phase 4. Move both, and the discussion of water with WP-2.65 folded into it, to after the slice; before the split: WP-2.134, WP-2.64 and WP-2.6 part F, then the art loop and the branches in flight on `main`.

**Decided** 2026-12-18 (Niklas: "Yes. Let's reorder as you suggest."). Holds as recommended.

### D-753 · 2026-12-18 · holds · Perched water: the lake level between samples and the natural banks on slopes

**Question** (WP-2.135; Niklas, 2026-12-18, at footbridge 0 on seed 1983: "a weird lake above the sea level, almost like a pool … a water block above ground"). Where does water drawn above the ground beside it come from, and how is it bounded?

**What the code did.** Two causes. (1) The drawn lake level between the data's 48 m samples was the largest of the four round a point (`lakeLevel` on the CPU, `lake()` in the page kernel, `lakeAt()` in the detail kernel), so one wet sample — a lake's edge, a marsh's water table on its fringe, a kettle's pond — spread as a flat sheet over the whole cell and its dry, lower corners: on seed 1983, 33,518 cells of 603 surveyed tiles held water more than 0.75 m over a corner's own surface (31,091 from a dry corner's water table, marsh fringe or a lake's reach; 1,305 marsh pools; 71 a lake's own cell), on seed 4 26,788 (`tools/pathCrossings.preview.ts ONLY=water`). (2) At footbridge 0 the river itself: the shader's natural banks wander up to `min(4 × half-width, 40 m)` off the carved channel regardless of the ground, so the water was painted some 40 m up a valley side, about 3 m over the dry carved bed, ending in a straight-edged shelf.

**What the code does now.** (1) The level between samples is capped at the cell's lowest shown surface plus `LAKE_SPILL` (0.3 m), in all three twins, in float32 so the CPU and the GPU agree (`capSpill`, `SPILL_WGSL`): perched cells 33,518 → 0 and 26,788 → 0, while every wet cell stays wet (661,559 and 515,934 unchanged); a lake's own shore still floods its lowest corner. (2) The natural banks' wander and swell fade on ground rising 3 to 7 cm per meter (the ragged edge stays) (`NATURAL_BANKS.levelSlope`, the shader's slope from the smoothed normal, the CPU twin `waterDistance(…, steep)`), so the river's drawn edge returns to the carved channel on a valley side and still wanders on a floodplain. Both are render-side: no generation output changes, `GENERATOR_VERSION` stays 35 and the contract's pin does not move.

**Open.** The tile kernel's marsh branch (`tileSynth.ts`) sets a fringe sample's water to the table with a floor of the ground plus 0.4 m and no lower bound on the river branch, so a marsh still writes standing water a sample above its neighbors; the cap hides it. **Recommendation.** Keep the cap (the practical fix) and bound the marsh's water at the source with the next change that bumps `GENERATOR_VERSION` (the kernel's output feeds the alignments, so it moves the contract); settle the 0.3 m and the 3–7% thresholds from the renders.

**Decided** 2026-12-18 (Niklas, "Sign off WP-2.135"; "Accept your recommendations as decisions"). Holds as recommended.

### D-754 · 2026-12-18 · holds · A rope bridge's hang over the drawn ground

**Question** (WP-2.135; Niklas, 2026-12-18: "The bridge for footbridge 34 is under the ground"). How is a rope bridge kept over the ground the world draws?

**What the code did.** A footbridge's record caps its deck at the level-5 banks plus `FOOTBRIDGE_LIFT` (2 m, D-583's guard); the kit hung a catenary sagging at least a 24th of the span between its gates. The drawn surface (level 12) can stand meters over the level-5 banks, so the deck ran under it: seed 1983's footbridge 34 (crossing 505) hung 2.5 m under the drawn ground, and 54 of 64 footbridges on seed 1983 and 82 of 90 on seed 4 dipped under it somewhere; 14 and 21 had a gate's deck more than 0.2 m under its landing.

**What the code does now.** `ropeHang` raises each gate to its landing's highest drawn ground plus `ROPE.step` (0.4 m) and then lifts the whole rope so its catenary clears the drawn ground everywhere between the gates by `ROPE.floor` (0.5 m), probing every `ROPE.probe` (2 m): 0 of 64 and 0 of 90 under the ground, 0 gates under their landing. Footbridge 34's deck now runs 52.8 to 53.8 m, 0.5 m over the ground at its lowest. A deep gorge's bridge keeps its hang unchanged.

**Recommendation.** Keep it. The cost: where the banks are uneven a gate can stand up to 2.6 m over its landing's lower side (footbridge 34), which the landing's masonry block fills; if that reads badly, flatten the sag before lifting (a 24th of the span where the ground is close) rather than raise the gate.

**Decided** 2026-12-18 (Niklas, "Sign off WP-2.135"; "Accept your recommendations as decisions"). Holds as recommended.

### D-755 · 2026-12-18 · holds · Fords across the drawn water

**Question** (WP-2.135; Niklas, 2026-12-18: the stones "do not cover the full distance … weirdly straight … meander across the wading spot organically … the rocks are currently flying; they should be at water level"). Where and how does a ford lay its stones?

**What the code did.** Stones along the record's straight chord at its walked heights (D-583's guard), breaking the record's water only within 0.6 m of the chord's bank, a fixed stride, 6 cm over the record's water. The record's water and chord are not the drawn river's: measured against the water drawn with D-753's banks, on seed 1983 49 of 87 fords covered less than 90% of the drawn water, 73 had tops more than 0.25 m over it (ford 73: 2.9 m), all 87 were straight; on seed 4, 45, 56 and 63 of 63 (ford 4: 27% covered, its chord running along the river, 1.3 m in the air).

**What the code does now.** The bridge layer (`fordLine`) gives the kit the water the world draws — the river painted by the shader's natural banks on the drawn ground, or a lake's level — and a direction square across the river nearest the crossing's middle; `placeFord` finds the run of drawn water nearest the middle along it (`fordWater`, bridging dry gaps of 1.5 m), lays stones from 0.3 m onto one bank to 0.3 m onto the other on a line meandering 0.45 to 0.95 m on a 3.5 to 8 m wavelength, easing to the path at the banks, each stone scattered, turned, scaled and stretched, all from `rng(seed, 'ford-stones')` forked by the crossing, and sets each top 5 cm over the water under it with its base in the bed. Seed 1983: short 49 → 0, high 73 → 0, straight 87 → 0 (ford 73: 34 stones over the drawn water's 25 m, tops 5 cm over it); seed 4: 45 → 0, 56 → 0, 63 → 0 (ford 4: 14 stones over 8.5 m). The stones are wet, dark stone (`stone-wet`, `#5A544C`), 0.72 to 1.08 m long, so they read against the bright water though only 5 cm proud. The path's mark stops at the water rather than showing through it at 45%. A render-side stream: the world's other streams are untouched.

**Recommendation.** Keep it, and settle the meander's numbers and the stones' 5 cm from the renders. Where the path crosses the river on a slant, square-across stones meet the path's mark on the near bank and land a few meters along the far one from it (ford 4); the alternative is to lay them from where the mark enters the water to where it leaves. The record's chord stays as it is (the places list and the clearing read it); with D-583's fix the record could carry the drawn crossing itself.

**Decided** 2026-12-18 (Niklas, "Sign off WP-2.135"; "Accept your recommendations as decisions"). Holds as recommended.

### D-759 · 2026-12-18 · holds · The art loop's second hand-driven arc: T-004's scattered cumulus under the coverage gate

**Question.** After T-001's levers (D-649), the temperate grassland's largest remaining miss against its strict concept is the vista's sky, ΔE ×100 9.6, which D-649 read as the concept's greater cloud area (its p95 lightness 0.869 against the render's 0.737) plus the saturating mid-tone. Does the loop's second arc, T-004, clouds, close the gap with a measured render-side lever, and what was the sky actually doing?

**What the code has.** The cloud layer (`src/render/world/clouds/cloudLayer.ts`) bakes coverage by radial direction: a 150-km systems field plus a 16.7-km cells field at weight 0.18 make the detail field, clamped to [0.02, 0.98], whose value q gates the weather's cover — `coverageOf` smoothsteps the stretched cover `1.2·cover − 0.1` between q − 0.1 and q + 0.1, so a direction draws cloud only where the cover clears q. Fair weather's forced cover reads 0.27 at the vista. The bake texel and the live evaluation share `coverageOf`, the GPU contract tests (`tests/gpu/clouds.test.ts`) hold the bake against the field, and the map draws from the same bake, its cloud edges at coverage 0.5 and 0.75 (`visual-style.md` 381).

**Found** (the arc's GPU probes, `tools/out/artloop/T-004-probe*.log`, kept on disk). At the frame's own directions the detail field sat at its 0.98 clamp across the whole visible sky and 44 km beyond — the vista's sky spans 4.5–33 km of ground track on this 500-km planet and the locale lies near a systems maximum, so one clamped value gates the whole dome — while the forced cover read 0.272–0.280: stretched 0.23 against a 0.88 gate, coverage zero in every visible direction, whatever the fine noise. An overcast control at the same locale (field 0.93) drew its deck, live matching baked at 0.749: the march, the bake and the render path all hold. The gate is bimodal at view scale — a locale's sky is a full cumulus dome or an empty one; fair weather had no scattered regime. D-649's cloud-area reading was true as a figure and missed the mechanism: the render's cumulus was not sparser than the concept's, it was absent, and no remapping of cover into coverage could draw one.

**Options.** (a) Add the missing regime inside the gate: at low cover, patches of the cells' field — the one input that varies across a view (−1.02 to +0.63 over the frame's directions) — hold a floor of view-scale cloud, both coverage paths sharing it through `coverageOf`, capped under the map's 0.5 cloud threshold so the map's drawing is untouched. (b) Lift the low covers monotonically instead: keyed to the systems field, which across a clamped dome is one value, that draws a uniform veil or nothing, not heaps, and raises every fair-weather sky's mean together. (c) Leave the gap for the director controls to come.

**Recommendation.** (a): the smallest measured lever that adds the regime the gate lacks; its constants sit together in `cloudLayer.ts`, so a director dial later is a small addition, not a rework.

**Decided** 2026-12-18 (Niklas, "I am fine with the clouds as it stands; we will add controls for the director later anyway."). (a), one iteration on the local branch `artloop-T-004-iter1` (never pushed, D-608): the scatter floor lives in `coverageOf` — a patch threshold of 0.30–0.55 on the cells' value, fading in over cover 0.10–0.28, out by 0.60–0.85, capped at 0.48. Measured before landing (T-004-iter1a against the T-004 baseline, 1280 × 540): the vista's gates pass, its sky ΔE ×100 to the concept 9.59 → 8.96, the sky band's gradient energy 0.0000250 → 0.0000313 against the concept's 0.0000342; the walk is unchanged (sky ΔE 0.00002), the floor firing only where the systems gate leaves a sky empty; the GPU contract tests pass and the clouds harness's 33 views show no regime disturbed. The residual is the sky gradient's own brightness (mean L 0.67 against the concept's 0.76) — a sky-tone lever, not clouds. `visual-style.md` needs no change: the map's cloud figures (line 381) hold by construction, the cap sitting under the 0.5 edge, and the world view's cloud section (line 144) already describes the scattered heaps the floor draws. WP-2.64, cloud shadows, stays deferred to after WP-2.114 (D-748).

### D-760 · 2026-12-18 · open · Machine-level protection for the Dropbox tree

**Question.** The repository lives inside Dropbox — three worktrees today (`wanderglobe`, `wanderglobe-loopinfra`, `wanderglobe-main`) — and the tooling notes direct keeping `node_modules/` and `dist/` out of sync with the `com.dropbox.ignored` stream, applied after recreating them. Git index writes on the tree fail transiently at times (a retry succeeds), which is sync contention, not git. What machine-level protection should stand over the tree?

**What the machine has.** On `wanderglobe-loopinfra` the stream was absent — reading it errors, likelier the origin of this arc's "ADS impossible" impression than any real limit — and was set today per the note, `Set-Content -Path node_modules -Stream com.dropbox.ignored -Value 1`, and verifies. `dist/` is absent there at the moment; the other two worktrees are unmarked. Whether the desktop app stops syncing the contents of a folder it has already synced is the observable that remains: the stream cannot remove what the server already holds. A corrupted or locked `node_modules` is re-created by `npm ci`.

**Options.** (a) Mark every worktree's `node_modules` (and each `dist` when built) the same way and keep to the note's timing, after each recreation, with `npm ci` as the recovery. (b) Move the development tree out of Dropbox altogether: the repository is its own backup on GitHub and the worktrees' untracked outputs — `tools/out/`, the temp caches — are regenerable, so Dropbox adds contention and little else.

**Recommendation.** (a) now, one command per folder; (b) as the standing structural option if index-write failures keep recurring. The tree's placement is Niklas's call.

### D-761 · 2026-12-18 · holds · Footpaths and the fields

**Question** (Niklas, 2026-12-18, accepting D-313: "Could we get footpaths depending on the field structure?"). How do the paths of WP-2.6 and the fields of WP-2.64 shape each other? **Today.** The paths are routed in the world's record (WP-2.6 parts A and B, `src/world/graph/paths.ts`) on the ground alone; the fields are a Voronoi pattern of crop colors read per pixel, and nothing ties the two. **Options.** (a) The paths follow the fields: inside farmland the paths' router prices a field's interior above its edges, so footpaths run along headlands and boundaries; a routing change, a generator bump and a new record on every seed (an alignment with paths takes about 19 minutes a seed on lavapipe). (b) The fields follow the paths: the paths stay as routed, and a field cell that a path crosses is split along the path, so the path becomes a field edge, with a wall or hedge beside it and a gate or stile where a boundary meets it; the record does not change. (c) Both, (b) first. **Recommendation.** (b) in WP-2.64a and WP-2.64c (practical first): it is how old paths become boundaries, it keeps the record and its cost, and a player reads the same rule, the path runs between the fields. (a) as a later package if paths still cut across fields in play.

**Decided** 2026-12-18 (Niklas, "Accept D-761 b"). (b): the fields split along the paths, in WP-2.64a and WP-2.64c; (a) a later package if paths still cut across fields in play.
