# P-048: Nornir's gameplay slice: a race to the peak before nightfall

Status: in build order
Date: 2026-12-17
Origin: Niklas, 2026-12-17 (the brief of this proposal; the game's name the same day)
Phase: 2 (its close), with parts that carry into 3, 4 and 5

**Names.** Nornir is the game; Wanderglobe is the world engine it runs on. The game's package is `apps/nornir`, and the engine's is `packages/wanderglobe` once the engine–game split lands (P-047, `docs/proposals/engine-game-split.md`, accepted 2026-12-17; the names are its D-689). This is a game proposal, so WP-2.114 moves it to `apps/nornir/docs/proposals/` with `design.md` (D-681). Paths below name the engine's modules as they stand in `src/` today; after the split they sit under `packages/wanderglobe/src/`.

## Question

Phase 2 has built a world worth walking and nothing to do in it. Phase 3 (the history simulation) is headless work that shows little on screen for weeks. What is the thinnest playable game that:

1. is challenging and fun to play while phase 3 runs;
2. is built only from pieces the full game needs anyway, so no effort is thrown away;
3. turns terrain problems into gameplay problems, so a bad slope, a cliff at a road's bank or a path that leads up a wall shows up as "I cannot get there" rather than waiting for a reviewer's eye?

The brief's answer is a challenge. The player starts in the cozy starting village and must reach a peak that stands on the horizon before nightfall, with wolves along the way. Steep ground cannot be climbed directly, so the player reads the land and finds the paths, trails and passes up. Reaching the summit is success; nightfall or death is failure, with a respawn at the village. The challenge is generated for any seed.

## What the code has today

An audit of `main` on 2026-12-17.

- **The split** (P-047, accepted 2026-12-17). WP-2.114 moves the files and changes no behavior; the engine keeps today's controller and walker as its reference body (D-683). WP-2.115 cuts the controller into the engine's `KinematicBody` (a capsule moved by a displacement, returning its contacts, whether it stands, and the height of a fall when it lands) and Nornir's character rules; WP-2.116 moves the saves into Nornir (D-685). P-047's Section 2 lists what the engine must still build for a game: a `WorldQuery` façade over the one height function (slope and normal, surface type, water depth, walkability for a body of given height and radius, raycasts against the ground, trees, rocks and structures); collision against trees, rocks and structures, as a package of its own; an `EntityLayer` that draws a game's skinned, animated meshes in the world's light, fog and shadows; and `WorldEvents` for the day's phases, weather, thunder and tiles ready. Its open question 8 assigns them to the slice, built as engine packages that Nornir only uses.

- **A walker on a kinematic controller.** `src/game/character/controller.ts` (WP-2.21) is a headless capsule on the one ground function (Rule 12): walk 1.6 m/s, run 5.5 m/s, backpedal at 55%, a step of 0.35 m, a climb refused above 50° over 0.6 m ahead, wading to 0.6 m, a jump to 1.5 m with 20% air control, falls, ceilings and tunnel floors through `LayeredGround` (D-111). It refuses a steep move; it never slides. It has no notion of damage, so a fall reports nothing.
- **Controls and cameras.** The input layer (WP-2.20, `src/app/input/`) binds D-090's scheme: W and S move, A and D sidestep, Q, E and the arrows turn, left drag orbits, right drag turns, both buttons run, Shift toggles run, Space jumps. The chase camera (WP-2.21) and the free camera on F9 (WP-2.22, D-097) exist. Nothing binds Tab, a target or an ability.
- **The figure.** `figure-walker.json`, a rigid toy of about 112 triangles that bobs 3 cm; no skeleton, no clips (`TODO.md`: "the walker needs a skeleton", 2026-12-08). The animation proposal, P-020 _Character and creature animation_ with D-091 to D-097, sits on `claude/sharp-ride-ewbj3d` and never reached `main`; its ids collide with `main`'s P-020 (flight paths) and D-091 to D-097, so it renumbers when it lands (D-133). It recommends a toy rig and clips converted to JSON. This brief chooses a Quaternius humanoid on its universal rig instead (D-697); the animation proposal's rig section should reflect that when it is renumbered.
- **What blocks a body.** Only the ground. Trees, rocks, buildings, walls and bridge railings are drawn and walked through. D-557 fixes the floor WP-2.33 builds on (every tree within 200 m draws whole and is a blocker; the lattices guarantee lanes of about 4 m; trunks 0.45–0.75 m in radius), and WP-2.107 made the forest floors navigable (done 2026-12-13). The collision classes (none, step, block) and the CPU records near the walker belong to WP-2.33, which sits in the polish block. The tree placement lives in the renderer (`src/render/world/forest/forestLayer.ts`), out of reach of headless code. Buildings have colliders (`src/world/settlements/colliders.ts`, an oriented box per building), used by line of sight and nothing else. `TODO.md`'s known gap _No collision with structures_ (Niklas, 2026-12-16) adds bridges, the tunnel mouths' ramps, paving and kerbs.
- **World queries.** The height function and `HeightService` (`src/world/edits/heightService.ts`), the layered ground (`ground.ts`), `lineOfSight` (`lineOfSight.ts`), water through the river index. No query answers "can a body stand here", "which way does it slide", or "is there a walkable route from A to B".
- **Paths.** WP-2.6 grows footpaths from settlements to neighbors, lanes and mills, and trails from the water toward divides (`src/world/graph/paths.ts`), routed by the alignment engine with the class's grade (footpath 25%, trail 35%, P-016) and drawn as marks (parts A to D signed off 2026-12-14; E and F in build). Trails fade above the tree line (P-016), and the destinations that do not exist yet wait for phase 3 (D-581). Seed 1983 holds 22,649 km of path links (D-582). On the ground they are sparse where the slice needs them most: up steep slopes toward ridges, shoulders and summits. No path is checked against what a body can climb on the drawn ground, whose micro-relief (P-039) and edits (P-042) are steeper than the router's lattice.
- **Places.** The graph has settlements with their plans' places (WP-2.4), named peaks and the world's highest summit (WP-2.85, WP-2.87), saddles and divides as the trails' roots. Nothing chooses a start: `docs/design.md`, Section 8, states the start-selection rules (mild climate, gentle slopes, a river, a small settlement, a dramatic landmark on the horizon), and phase 4 implements them.
- **Time, sky and saves.** World time runs at 1× by default, one world second a real second (`TIME_RATES`, D-159 open), with long twilight on the small planet (D-087). The save record (WP-1.4, `SaveRecord` in `src/world/worldStore.ts`, Nornir's from WP-2.116) holds the seed, parameters, generator version, position, heading and world time.
- **Interface.** The development shell's panels (D-049 deferred the game's interface to phase 5), the orientation HUD with a compass and the moving map inset (WP-2.100, `src/app/hud.ts`), and the illustrated world map (`src/render/map/`) with a generic overlay layer. The originality rules for the game's interface, which the brief cites in `docs/design.md`, are not on `main` yet; WP-2.131 follows them once they land.
- **Frame time.** The quality governor targets 33 ms (`renderScale.ts`); the G14's browser bench gave about 15.7 ms of GPU time on the walk path at 2880 × 1800 (WP-2.55b's sign-off, 2026-12-08).

In short, the slice needs a body that collides, slides and gets hurt; a way to know where a body can go; more paths up the hills; a fight; a wolf; a clock that runs out; a memory of the land; and a save that holds it all.

## Options

### A. Where the slice lives and when it runs

1. **In `apps/nornir`, after the split and before phase 3 (recommended, and the brief's).** The split gives the game its own package, so the slice proves the engine's public interface from the first package: every query the game needs and the engine lacks becomes an engine package with its own tests. The cost is that phase 3 opens a few weeks later.
2. **As a parallel track beside phase 3**, like the art loop (WP-2.110). Phase 3 opens at once; but two packages in flight break the one-package rule (WP-2.110 is the sole exception, D-595), and the slice's engine packages (paths, walkability) change the graph, which phase 3 reads under the frozen contract (WP-2.110d). Changing the contract while phase 3 builds on it is the worst order.
3. **Inside today's app shell.** No split needed, but the game would grow inside the engine's repository layout and the split would have to carve it out again.

### B. How the challenge comes about

1. **Generated per seed by rules that phase 4 inherits (recommended).** A start village scored by Section 8's coziness, a peak scored for visibility, reachability and difficulty, a route found on a walkability field. Every seed has a challenge (Rule 10 holds: nothing is rejected, the rules fall back), and the rules are the first draft of phase 4's start selection.
2. **Hand-picked per seed.** A list of village and peak pairs for the four benchmark seeds. Quick, but it tests nothing about other worlds, and the terrain problems it surfaces are the few the picker happened to choose.

### C. How paths up the slopes appear

1. **More growth targets and a walkable router (recommended).** The growth of `paths.ts` gains targets the graph already holds (summits, saddles, shoulders, viewpoints over a landmark) and a goat-path variant of the trail above the tree line; the router checks every stored point against the body's slope limit on the drawn ground. Deterministic, cheap to reason about, and it plugs into D-581's growth without reopening it.
2. **Desire lines from simulated walkers.** Route many virtual walkers between villages, summits and passes over the walkability field and keep the corridors they wear, as in the active walker model of Helbing, Keltsch and Molnár (_Modelling the evolution of human trail systems_, Nature 388, 1997), where trails emerge from use and attract further use. It explains each path by its traffic, which suits pillar 1, and it is the natural model once phase 3's population walks the world. It is also a new stage with tuning of its own, and the population that would justify it does not exist yet. Kept as the phase 3 follow-up (open question 6).
3. **Stairs and switchbacks carved by edits.** Footpaths edit the ground a little since D-495; a path could cut its own steps up any slope. That guarantees a route but makes every slope climbable, which removes the challenge.

### D. Combat

1. **Tab-target, stick-and-face, minimal (recommended, and the brief's).** As D-054 and Section 13 decided: a target, facing and range rules, an auto-attack, three abilities on a global cooldown, health and one resource. The rules are headless and small enough to replace when P-003 and P-004 are built in phase 5.
2. **Action combat** (aimed swings, dodges with invulnerable frames). Section 13 rules it out. Open question 2 asks whether the slice's playtest should reopen how much action feel the rules allow.

### E. How the wolf moves

1. **A CC0 quadruped with clips (recommended for the slice).** The same import path as the humanoid; walk, run, attack, hit and death clips.
2. **P-020's procedural gait engine.** Gaits by Froude number on IK legs; every generated creature moves without clips. The right long-term answer for generated body plans, and a package of its own; too large for a slice whose one mob is a wolf.

## Recommendation

### 1. The challenge

**The goal.** A summit visible from the start village. The player sees it from the village square at the start and can always see where it is: on the compass ribbon (WP-2.131), and on the horizon in clear weather. A cairn marks the top, built from the engine's model kit, so the goal reads when the player arrives.

**The start village** (D-695). Section 8's rules, reduced to what the world holds today: a village or hamlet (not a town or city) in a temperate or mild biome, with mean slope under 12° within 1 km, a river within 2 km, and a candidate peak (below). The score multiplies a coziness term (climate, slope, water, size) by the best peak's score, so the village is chosen for its peak as well as its comfort. The stream is `rng(seed, "nornir-challenge")`; ties break by graph index.

**The goal peak** (D-695). Candidates are the graph's named peaks and the walkability field's local maxima with at least 150 m of prominence. A candidate qualifies when:

- **it is visible:** the `lineOfSight` ray from the village's central place at 1.7 m to a point 20 m under the summit is clear, the summit stands at least 1° over the village's local horizon, and it stands on the skyline (a ray aimed 0.2° over the top meets no ground within 50 km), so it reads against the sky rather than against a farther range;
- **it is reachable:** the walkability field has a route from the village to within 15 m of the top under the slope limit (section 3);
- **it is a challenge:** 4 to 15 km in a straight line, 500 to 2,000 m of climb, the straight line crosses unwalkable ground at least once (a beeline fails), and the route is at least 1.3 times the straight line (the land has to be read).

The score favors the skyline's angular size, prominence, a named peak and a route near the middle of the bands. If no village on the continent yields a candidate, the bands widen in two seeded steps, then the rules fall back to the highest reachable point visible from the coziest village. Every seed thus has a challenge, and the generator reports which rule fired.

**The clock** (D-696). Time runs at 1×, as today. The attempt starts at a world time chosen so that nightfall comes a set real time later: the route's estimated time (Tobler's hiking function on the route's grades, scaled to the run speed) times 1.6, plus five minutes, clamped to 25–60 minutes. Nightfall is the sun at 6° under the horizon at the summit (civil dusk; D-087's long twilight keeps the last minutes light enough to see). The sun's place on the compass ribbon and the sky itself are the timer; the interface shows no countdown until the last five minutes.

**Success and failure** (D-696). Success: the feet within 15 m horizontally and 5 m vertically of the top (the drawn ground's highest point within 30 m of the peak's coordinates, at render detail). Failure: nightfall, or death. On failure the player wakes in the village at the next day's start time: the world advances a day, so the weather and the wolves differ, and what the player learned of the land stays in the exploration memory. The attempt count, the best time and the route walked are kept.

**Why it serves the pillars.** The peak on the horizon is pillar 3's dramatic landmark seen from afar and Section 8's "landmark visible on the horizon"; reading the land is pillar 4's discovery; the walk is pillar 5's travel that matters. Health is the scarce resource under the clock: resting heals, and resting costs daylight.

### 2. The character and its animation

**The model** (D-697). A humanoid from Quaternius's Universal Base Characters on the rig of the Universal Animation Library (CC0, to verify against the creator's pages in WP-2.120, as P-020 asks of every source). The animation proposal's first milestone, on that rig: a locomotion blend tree over speed and direction (idle, walk, run, sidestep, backpedal, with footfall-synced phases), jump (takeoff, rise, fall, land scaled by impact speed), idle with a fidget, one basic attack, a hit flinch and a death. Swimming uses a simple stroke clip; foot IK, look-at and the rest of P-020's procedural layers come later.

**Assets in the game** (D-698). The engine stays generated in code (D-014). Nornir may ship CC0 assets loaded at run time with three's `GLTFLoader` and `AnimationMixer` and drawn through the engine's `EntityLayer` (section 4), each file listed in `apps/nornir/assets/PROVENANCE.md` with its source, version and license text. For 13 actors the mixer's cost fits the budget (section 9); the batched path of P-020 is for crowds.

### 3. Movement

Nornir's `CharacterController`, cut from today's controller by WP-2.115 and moving on the engine's `KinematicBody`, grows (D-700, D-701, D-702):

| Rule   | Recommendation                                                                                                                                                                                                     | Why                                                                                                                |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Speeds | D-090's figures: walk 2.5, run 9, swim 4 m/s; backpedal 55%                                                                                                                                                        | Decided in D-090 and never applied (WP-2.24 waits in the polish block); the challenge's timing needs the real ones |
| Climb  | up to 40°, measured over the capsule's footprint (three samples across 1 m)                                                                                                                                        | A 0.6 m probe reads micro-relief as cliffs and cliffs as steps                                                     |
| Stand  | 40° to 46°: the body holds but cannot climb                                                                                                                                                                        | Hysteresis, so the edge of a slope does not flicker between walking and sliding                                    |
| Slide  | above 46°: down the fall line at `g (sin θ − μ cos θ)`, capped at 8 m/s, with 20% steering                                                                                                                         | The slide is the readable "no"; it also makes scree runs a fast way down                                           |
| Step   | 0.35 m, only onto ground that is itself climbable                                                                                                                                                                  | A staircase of boulders up a cliff stays a cliff                                                                   |
| Jump   | 1.2 m, only from climbable ground; landing on slide ground slides                                                                                                                                                  | Jumping must not climb walls, the reference games' old exploit                                                     |
| Fall   | `KinematicBody` reports the height of a fall when it lands (WP-2.115) and its impact speed; Nornir deals no damage under 5 m and all of the health at 22 m, linear between; water deeper than 1.5 m catches a fall | The engine reports, the game rules                                                                                 |
| Swim   | surface only, above 1.1 m of water; no breath, no currents; out at a bank up to 0.6 m high                                                                                                                         | Basic, as the brief asks                                                                                           |

Since WP-2.260 slopes change no speed, ground too steep stops the character, and a landing counts square into the ground (D-1484, D-1485). Since WP-2.299 a cliff is one fall to its foot (D-1633).

The numbers are tuning values for feel; WP-2.132 checks them against the test route and the walkability field, which must use the same limits.

**The trouble log** (D-715). In the development build, Nornir logs what a player would call a bug in the land: stuck (forward held for 3 s without 0.5 m of progress), a slide that starts on a path, a block where the ground ahead draws walkable, a fall through, a correction of more than 0.5 m by the "never under the ground" lift. Each entry carries the place and a `?goto=` link, and exports to the review places (`reviewPlaces.json`, in `wanderglobe/dev` after the split), so the terrain packages receive gameplay's findings in the form they already read.

### 4. What the engine adds

The slice builds the four engine pieces P-047 lists for a game, behind its exports map, and builds on `KinematicBody` (WP-2.115).

**`WorldQuery` and `WorldEvents`** (WP-2.118, D-703). P-047's façade over the one height function, headless: slope and normal over a footprint, the fall line, surface type, water depth, walkability for a body of given height and radius, and raycasts against the ground (the obstacles join in WP-2.119); each answer on the drawn ground at render detail where its tiles are resident and on the height service's best level elsewhere, with the level reported so the game knows how good its answer is. `WorldEvents` emits the day's phases (the challenge's dusk among them), weather changes, thunder and tiles ready round a point.

**Collision with trees, rocks and structures** (WP-2.119, D-703). P-047's "package of its own", which also closes the known gap _No collision with structures_. Capsule-against-obstacle queries (overlap and sweep) for the bodies the game names, over CPU records rebuilt around each body as it moves, read by `KinematicBody`'s sweep and `WorldQuery`'s raycasts: trees from the mesh band's placement (D-557), rocks from the props' placement, buildings from their colliders, the walls' bays and towers, bridge decks, the mouths' ramps and paving as floors, railings and kerbs as blockers. The tree and rock placement rules move from the renderer into a headless module that both read, so the collision and the drawing cannot disagree; WP-2.33's agreement test (the CPU and the GPU agree on every step and block item) comes with them. This pulls forward the collision classes and records of WP-2.33, not its rendering. The package opens with an audit of what bridges and walls give a body today.

**The `EntityLayer`** (the engine's part of WP-2.120, D-697). P-047's hook for a game's meshes: a skinned material path, the bone upload and culling by distance, inside the world's lighting, fog, atmosphere and shadows, placed camera-relative (Rule 4). Nornir brings the models, the state machine and the clips.

**The walkability field** (WP-2.123, D-704). For a region (the challenge's is about 40 × 40 km round the village), a grid at 4 m sampled from the drawn ground, with each cell's slope class under the movement rules, water depth, and the obstacles' blocked cells. A query answers reachability and a route between two points (A* with the slope classes and Tobler's cost), built in a worker and cached with the world. It is the challenge generator's check, the pacing director's map for spawns and wolves' chases, the test of every path's walkability, and later the director's measure of travel times in phase 4.

**Paths up the slopes** (WP-2.124, D-705). Footpaths, goat paths and game trails are far too sparse on steep ground. Following P-016's classes, P-039's micro-terrain and P-042's road classes:

- footpaths grow from each settlement to the summits, shoulders and viewpoints over a landmark within 8 km that the graph holds (P-016's "summits with a view of a landmark", scored by line of sight), and over the saddles between neighboring valleys;
- trails no longer fade above the tree line where they lead to a saddle or a summit; above it, on rock and scree, they become **goat paths**: a variant of the trail class (narrow, broken, grades to 45%, switchbacks at a 1 m radius), with no sixth route class (D-495 stands);
- the router climbs by switchbacks when the slope exceeds the class's grade, and every stored point is checked against the body's limits on the drawn ground; a stretch that fails is re-routed, and the remaining failures are reported, never silently stored;
- targets for mountain country rise from P-016's 0.15 km/km² to about 0.4 within 10 km of a settlement, and every named peak within 15 km of a village gets at least one walkable route to its top or a shoulder 100 m under it.

The destinations are graph facts that exist today (D-581 allowed views, ridges and saddles; summits and shoulders join them), so phase 3's destinations still plug in later. `GENERATOR_VERSION` and `ALIGNMENT_VERSION` bump, and the contract's graph digest moves by an approval commit (WP-2.110d).

### 5. Combat

Tab-target and stick-and-face, as D-054 decided (D-706), deliberately minimal and replaceable: the rules are headless, under `apps/nornir/src/game/combat/`, with numbers in one table (D-707).

- **Targets.** Tab cycles hostile targets in a 90° cone ahead within 40 m, nearest first; a click selects; Escape clears. A target out of sight for 5 s is dropped.
- **Facing and range.** Every attack needs the target in the front 180° and within reach: 3.5 m between the capsules' surfaces for melee. Out of arc or range, the ability does not fire and the interface says why.
- **Auto-attack.** A swing every 2.4 s while a target is selected, faced and in reach. (Since WP-2.172 the weapon and quickness set the time, 3.53 s for a sword: P-057, D-707.)
- **Global cooldown.** 1.5 s.
- **Resource.** Vigor: 100 at most, 10 a second back. Simpler than rage to tune, and it never punishes the player for avoiding a fight.
- **Abilities.** _Strike_ (35 vigor, weapon damage plus 60%; since WP-2.172 the same 35 points as 4.1 s of the weapon's damage a second); _Hamstring cut_ (25 vigor, the target slowed by half for 8 s: it ends a flight and lets the player break off); _Second wind_ (no vigor, a 45 s cooldown, 30% of the health back over 6 s).
- **Health.** The player's 200; back at 2% a second after 6 s without damage. No levels, loot or inventory.

### 6. Wolves

One mob type in packs of two to four (D-708). The rules are headless; each wolf moves on a `KinematicBody` with `WorldQuery`, as the player does, with a climb limit of 45° (wolves are surer-footed, and a ledge they cannot reach is still a refuge).

| State           | Behavior                                                                                                                                                         |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rest and wander | Within 30 m of the pack's home; one wolf sits, one sniffs, one roams                                                                                             |
| Aggro           | The player within 18 m in daylight, 26 m after sunset, with line of sight; the first wolf howls and the pack within 25 m joins                                   |
| Chase           | 9.5 m/s, a little faster than the player's run, so outrunning needs _Hamstring cut_ or ground they cannot climb; a blocked chase routes on the walkability field |
| Attack          | A bite every 1.8 s for 9 to 13; members spread round the target instead of stacking                                                                              |
| Flee            | Under 20% health, toward home; returns after 20 s if the pack still fights                                                                                       |
| Leash           | 60 m from where the chase began or 100 m from home: back home, health restored, ignoring the player on the way                                                   |

A wolf has 70 health (65 since D-1065, 2026-12-25). Two wolves are a fair fight, four a dangerous one, as intended. The model is a CC0 quadruped with walk, run, bite, hit and death clips (D-709), Quaternius's animal packs first if one fits; a death leaves no body (D-169's spirit, Rule 15): the wolf topples and fades.

### 7. The pacing director

A runtime director that shapes the rhythm of the attempt, after Left 4 Dead's AI Director (Michael Booth, _The AI Systems of Left 4 Dead_, AIIDE 2009): build-up, peak, relax (D-710).

- **What it reads.** Time since the last fight, the player's health share, the damage taken in the last 30 s, the distance along the route and the daylight left.
- **Intensity.** A value from 0 to 1 that rises with damage taken and falls slowly after a fight.
- **When it spawns.** At most one pack at a time, and only when 90 s have passed since the last fight, health is at 60% or more, intensity is under 0.3, and the player is more than 1.5 km from the village.
- **When it holds back.** It never spawns under 40% health or while intensity is high, so the relax phase follows every peak.
- **Where.** Out of the player's line of sight, 120 to 250 m ahead along the likely route, on walkable ground, preferring trails and forest edges where a pack would plausibly roam.
- **How many.** Pack size and the spawn rate rise with the climb and as dusk nears: about one encounter every three to five minutes, none in the first three.
- **Limits and cleanup.** At most three packs and twelve wolves alive; packs 400 m behind and out of sight go home and despawn.

It draws from `rng(seed, "nornir-director").fork(attempt)`, so with the same inputs an attempt replays; `Math.random` is banned in it as in `game/director/` (Rule 5). Section 7's director arranges the world at generation; this is the other half of the same role, the one that "paces the world events" during play. Its interface (observe the player's state, decide where encounters stand) is what P-014's encounter designer and phase 5's encounters plug into, and it is documented as the seed of the full director.

### 8. Exploration memory, saving and the interface

**Exploration memory** (D-711). The memory has three states:

- **explored:** walked within 25 m;
- **seen recently:** in view within the last 20 minutes of play;
- **unknown:** never seen.

A sighting older than 20 minutes stays known and fades to a dimmer "seen" tone; nothing reverts to unknown. Storage is sparse, in chunks of one level-6 tile (about 12 km on the 500 km planet): a bitmap at 24 m for explored and a byte per 96 m cell for the last sighting's age, about 48 KB per chunk touched. A worker casts the viewshed every 2 s from the eye: 360 rays to 6 km over the height service. The map draws the three states over the engine's map through its overlay layer; paths appear on it only where walked or seen within 300 m, so the map is the player's knowledge and not the world's. The memory belongs to the character, a provisional answer to Section 17's "knowledge after a jump".

**Saving and loading** (D-712). Nornir's `SaveRecord`, moved out of the world store by WP-2.116 (D-685), gains a versioned `game` field: the character's position, heading, health and vigor, the world time, the challenge (village, peak, attempt, start time, status, best time), the exploration chunks (compressed with the browser's `CompressionStream`), and the director's clocks. No save during a fight; an autosave every 60 s and at success and failure. Wolves are not saved: a loaded game starts with 60 s of quiet and the director rebuilds the encounters.

**The interface** (D-713). Four elements in the manuscript style of the originality rules (`docs/design.md`, once they land): a compass ribbon across the top with the goal's direction and the sun's place; health and vigor bars; a target frame with the wolf's name and health; and the map (M). EB Garamond, already a dependency, sets the text. D-049's deferral to phase 5 ends for these four elements only; the debug panels keep the shell's style.

### 9. Performance budgets

**The target** (D-714). 60 frames a second (16.7 ms) in Chromium on the reference laptop (the G14, D-077), on the test route, with the character, three wolf packs (12 wolves) and vegetation collision on. The quality governor's target in Nornir moves from 33 ms to 16.7 ms, trading render scale for frame rate.

| Item                                                                                      | Budget per frame (main thread unless noted)             |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Character: controller, `KinematicBody`, queries and collision (two fixed steps of 120 Hz) | 0.4 ms                                                  |
| Wolves: AI, controllers and collision, 12 bodies                                          | 1.0 ms                                                  |
| Obstacle records round the bodies, rebuilt as they move                                   | 0.3 ms amortized                                        |
| Animation: 13 skinned actors (mixer and skinning)                                         | 1.0 ms CPU, 0.5 ms GPU                                  |
| Combat rules and the pacing director                                                      | 0.1 ms                                                  |
| Exploration memory (the viewshed runs in a worker)                                        | 0.1 ms                                                  |
| Interface (DOM writes only on change)                                                     | 0.3 ms                                                  |
| Actors' draws                                                                             | 1.0 ms GPU                                              |
| Nornir's own assets (character, wolf, clips)                                              | no cap on the total; loaded as needed (D-926)           |
| The walkability field of a challenge region                                               | built in a worker at world build, cached; no frame cost |

Everything else stays the world's budget as the bench measures it today. The browser bench (`npm run bench`) gains a `nornir` path along the test route with three packs pinned by a debug switch.

### 10. The test route on seed 1983

The test route is the challenge generator's own pick on seed 1983, frozen into `apps/nornir/bench/route-1983.json` once WP-2.125 writes it (as the valley poses of WP-2.108 freeze), so later generator changes cannot move the test under it. If the pick is dull, Niklas chooses among the generator's top five. The route file names five checkpoints, each with a `?goto=` link:

1. **the village square** at the attempt's start time, the peak on the skyline;
2. **the first refusal:** the first point where the straight line to the peak crosses slide ground;
3. **the way round:** the path or trail that climbs past it;
4. **the shoulder or saddle** where the route meets the summit ridge;
5. **the summit** and its cairn.

The playtest of WP-2.132 walks the route three times: once with the director off (the route alone, against the clock), once with the director on, once with three packs pinned. It records the time, the deaths, the encounters, the frame times and the trouble log. The same route runs headless in Node as a scripted walk of the rules (controller, combat, wolves, director) with the ground from the height service, so CI catches a rule change that makes the route impassable.

### 11. The work packages

Fifteen packages, WP-2.118 to WP-2.132, after the split's WP-2.114 and WP-2.115 and before phase 3, with WP-2.130 after WP-2.116 (D-693, D-717). Four are the engine's, one (WP-2.120) opens with an engine part, ten are Nornir's. The run order alternates so that each review sees something new; the character comes early so the slice is fun from the third package.

| Package  | Title                                                                                          | Where                                        |
| -------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------- |
| WP-2.118 | `WorldQuery` and `WorldEvents`                                                                 | engine                                       |
| WP-2.119 | Collision with trees, rocks and structures                                                     | engine                                       |
| WP-2.120 | The `EntityLayer` and Nornir's character: the model, the rig and the first animation milestone | engine, then Nornir                          |
| WP-2.121 | Controls and camera                                                                            | Nornir                                       |
| WP-2.122 | Movement: slopes, slides, steps, jumps, swimming and falls                                     | Nornir                                       |
| WP-2.123 | The walkability field and the reachability query                                               | engine                                       |
| WP-2.124 | Paths up the slopes                                                                            | engine                                       |
| WP-2.125 | The challenge: the village, the peak and nightfall                                             | Nornir                                       |
| WP-2.126 | Combat, minimal                                                                                | Nornir                                       |
| WP-2.127 | Wolves                                                                                         | Nornir                                       |
| WP-2.128 | The pacing director                                                                            | Nornir                                       |
| WP-2.129 | Exploration memory and the map                                                                 | Nornir, with the map's overlay in the engine |
| WP-2.130 | Saving and loading                                                                             | Nornir                                       |
| WP-2.131 | The interface                                                                                  | Nornir                                       |
| WP-2.132 | The slice closes: the test route, the budgets and a playtest                                   | both                                         |

Their scopes and _done when_ are in `docs/build-order.md`.

### 12. What carries over

**Into phase 3 unchanged**, as engine facts the history reads through the graph and the contract:

- the denser paths;
- the walkability field;
- `WorldQuery`, `WorldEvents` and the `EntityLayer`;
- collision with trees, rocks and structures, and their headless placement.

Phase 3 needs none of the slice to start, and none of its packages depends on it.

**Into the game unchanged** (phases 4 and 5):

- the character, its rig and the first animation milestone;
- the controls and camera;
- the movement rules, the fall report and the trouble log;
- the save's `game` field and its versioning;
- the exploration memory (Section 10's knowledge of the world);
- the interface's four elements;
- the pacing director's interface.

**Carried over, then replaced or grown:**

- the combat rules and numbers, which P-003 and P-004 replace in phase 5 behind the same interface;
- the wolves, which become the first mob family of P-014 (their numbers then follow level bands);
- the director's spawning rules, which become the encounter designer's runtime half;
- the start village's scoring, which phase 4's start selection (P-007, a start per faction, P-027.5) replaces with the same inputs.

**The challenge itself** stays as a mode, a "trial" from any village. Phase 4's director can offer it wherever a zone has a summit worth the climb.

## Open questions

1. **The day's length.** The slice runs at 1× and places the start before dusk. Does the playtest argue for D-159's compressed day (b) instead, so a session sees dusk without the start trick?
2. **Combat's feel.** Should later combat feel more action-oriented? Section 13 and D-054 say tab-target; the recommendation (D-716) keeps the rules tab-target and puts feel into timing, hit-stop, telegraphed lunges a sidestep can avoid for reduced damage, and the animation. Reopen after the playtest of WP-2.132. _Note, 2026-12-25:_ no lunge is sidestepped. Niklas: "We're not doing an action rpg, so dodging is not manual just like swings are not" (D-1066). The rest of D-716 holds.
3. **The asset rule's reach.** Nornir loads CC0 meshes (D-698). Does that stay a game-side exception, or does P-020's toy rig return when generated peoples need generated bodies (phase 3's cultures)?
4. **The slope limit's numbers.** 40°, 46° and the 0.35 m step are guesses until the walkability field shows how much of seed 1983's upland they close.
5. **Wolves at night.** Failure at nightfall is abrupt. An alternative: night is allowed and the wolves grow bolder and more numerous, so dusk is pressure rather than a wall.
6. **Desire paths.** Should phase 3's population wear paths into the world (option C2), so the network follows traffic?
7. **Knowledge after a jump.** The memory belongs to the character for now; Section 17 asks whether it belongs to the adventurer, the faction or the player.
8. **The trouble log in play.** Should players of a released build be able to send their trouble log, as a bug report with a place?
9. **Mounts.** A horse as the first mount (Niklas, 2026-12-18: `https://poly.pizza/m/qvTrSG9pZF`, its license to be read from the source); not in the slice. Now P-085.

## Decision

Niklas, 2026-12-17 (the brief): the slice, its challenge, the character on Quaternius's universal rig with the first animation milestone, the controls of `wow-style-controls.md` with A and D strafing, minimal tab-target combat, one mob in packs, a minimal director, exploration memory, saves and a minimal interface; no levels, loot or inventory; 60 frames a second; the game Nornir in `apps/nornir` (the names are P-047's D-689; the slice's decisions D-693, D-694, D-697, D-699, D-706). The mechanisms and numbers above are recommendations, open until signed off: D-695, D-696, D-698, D-700 to D-705, D-707 to D-717. The packages are in the build order.

Niklas, 2026-12-18, on a review of the open recommendations against the code (D-695 to D-717 decided): the recommendations hold with the amendments recorded in each entry and carried into WP-2.115 to WP-2.132. Where the text above disagrees with the log, the log holds: the walkability field is a 16 m grid (D-704); the paths up the slopes are one walkable route per named peak within 15 km of a village (D-705); the wolves run at 11 m/s with a 150 m leash and climb to 35° (D-708); the interface waits for a proposal on its style (D-713); the wolf is Quaternius's CC0 animated wolf (D-709).
