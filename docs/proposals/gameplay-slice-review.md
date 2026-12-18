# P-048's open decisions, checked against the code

A working sheet for ruling on the slice's open decisions (D-695 to D-717), written 2026-12-18 on `claude/intelligent-goodall-b0221n` beside WP-2.64. It checks each recommendation in `docs/decision-log.md` against `main` at `640c3c7`, names the earliest package that needs the decision, and proposes an amendment where the premise does not hold. Once Niklas rules, the rulings go into the log's entries and this file is deleted.

Twenty entries are open: D-695, D-696, D-698, D-700 to D-705 and D-707 to D-717 (D-714's 60 fps target is decided; its budgets are open). One holds as written, fifteen hold with an amendment, and four need rethinking: D-704, D-705, D-708 and D-713.

## What the check found

1. **Five decisions shape WP-2.115, not the later packages D-717 names.** `KinematicBody` is cut in WP-2.115, right after the split. Its slope test (D-700), its fall report (D-701), its entry into water (D-702) and its ground interface (D-703) are fixed there. These need rulings before the split's follow-up starts, which makes them the first batch.
2. **The engine has no water for a body.** The controller's wade check compares the floor's height above sea level with 0.6 m (`src/game/character/controller.ts:311`), so it blocks only the sea. Lakes are drawn flat at their surface and the walker walks on them; rivers are not marked as water (`terrainRenderer.ts:2723`), so the walker walks along the bed under the water. Swimming, catching a fall and the wolves' refuges all need a depth query first.
3. **The wolves cannot do what the proposal asks of them.** At 9.5 m/s against the player's 9, a wolf closes 0.5 m/s; the 60 m leash ends the chase after 6.3 s, long before it catches anyone. Wolves climb to 45° and the player to 40°, so no ground stops a wolf that the player can climb: the "ledge as a refuge" cannot exist.
4. **The walkability field is a hundred times too fine.** 40 × 40 km at 4 m is 10⁸ cells: about 100 MB of grid, up to 1 GB of A* state, and roughly 100 s of sampling on one core. The drawn ground's detail stops at 50 m wavelengths, so a 16 m grid holds its slopes.
5. **The paths' targets are not in the graph.** Shoulders, viewpoints and mountain saddles do not exist as graph facts, and the path topology sits on 6 km cells, too coarse for 0.4 km/km². The density target also overlaps Niklas's note of 2026-12-17 on many more footpaths, built lazily per region.
6. **Three references point at nothing.** D-713's "originality rules" and "manuscript style" exist on no branch; D-703's "rocks of the props" refers to a layer that D-411 removed (the boulders already come from the headless `src/world/groundCover.ts`); D-707's "weapon damage" has no figure anywhere.
7. **Two decisions contradict holding ones.** D-714's 16.7 ms target contradicts D-134 and `visual-style.md`'s 75% render-scale floor, and the proposal's own GPU figures (15.7 ms plus 1.5 ms for the actors) already exceed it. D-698's runtime GLB loading reverses the animation proposal's ruling of 2026-11-28 ("CC0 motion converted into the repository, meshes generated") without saying so.

## The order of ruling

| Batch | Before         | Decisions                                              |
| ----- | -------------- | ------------------------------------------------------ |
| 1     | WP-2.115       | D-700, D-701, D-702, D-703, D-717                      |
| 2     | WP-2.120       | D-698, D-709 (the asset rule and the wolf's source)    |
| 3     | WP-2.123–2.125 | D-695, D-696, D-704, D-705                             |
| 4     | WP-2.126–2.131 | D-707, D-708, D-710, D-711, D-712, D-713, D-715, D-716 |
| 5     | WP-2.132       | D-714                                                  |

Batch 1 is the one that matters now; the rest can wait for their packages, as the log intends, but each needs a premise fixed first.

## Batch 1: before WP-2.115

### D-700 · How a body moves on slopes · amend

**Checked.** Today the controller refuses a climb over 50° on a 0.6 m probe in the direction of the move, steps any rise up to 0.35 m, never slides and jumps 1.5 m (`controller.ts:41–58, 315–325`). Paths edit no ground (D-066), so a path across a 50° slope has a 50° cross-slope under it. The drawn ground is 3 m facets, so a 1 m footprint reads a step change at every crease. Road cut banks are 1:1, 45°. Snow lifts the drawn surface up to about 1.1 m near the peaks (D-251).

**Amendment.**

- The climb limit (40°) applies to the grade along the move; the stand and slide limit (46°) to the full gradient. A path across a steep slope then stays walkable along its line.
- Hysteresis: a slide starts above 46° and stops below 43°.
- The slope is read on the surface the feet stand on, snow included.
- The jump stays at today's 1.5 m unless Niklas wants the 1.2 m the recommendation sets without saying so.
- Uphill, the run speed scales by Tobler's factor normalized to flat ground, never under 40%. The clock's estimate (D-696) and the controller then use one speed model, and steep ground costs time as well as being a "no".
- `KinematicBody` takes the limits and the footprint as parameters (WP-2.115).

### D-701 · Fall damage · amend

**Checked.** Nothing reports a fall today (`controller.ts:257–281`). A river's channel is 1 + 0.02 × width deep (`riverIndex.ts:64–69`), so only rivers 25 m or wider reach the recommended 1.5 m catch depth.

**Amendment.** `KinematicBody` reports the vertical speed at impact as the primary figure, with the height it equals (v²/2g). This covers jumps, landings on slopes and slides that leave the ground at speed, which a measured drop misses. No damage under 9.9 m/s (5 m), all the health at 20.8 m/s (22 m), linear in v² between. Water catches a fall at the swim depth (D-702), not at 1.5 m.

### D-702 · Swimming · amend

**Checked.** No water-depth query exists (finding 2). The data does: `lakeSampler`, the river segments' water surfaces (`riverIndex.ts:40–43`) and `channelDepth`. WP-2.6 part F's stepping-stone fords (D-749) cross streams up to 24 m wide and 1.48 m deep.

**Amendment.**

- `WorldQuery` returns the water level and the bed, and depth is their difference.
- In water, the body's floor is the bed. On lakes and rivers this changes what `displaySurfaceAt` returns for the feet.
- Ford stones become floors, so a ford stays dry-shod.
- Climbing out follows the slope rule; the separate 0.6 m bank rule goes. A gorge with no way out goes to the trouble log.
- Keep 1.1 m. It makes most rivers wider than 5 m a swim at 4 m/s against a run at 9, so bridges and fords become route features the challenge rewards. That fits the slice's premise of reading the land.

### D-703 · The engine's world queries, events, collision and entity layer · amend

**Checked.**

- Tree placement lives in the renderer (`forestLayer.ts:425`).
- Building colliders are headless already (`src/world/settlements/colliders.ts`).
- `LayeredGround` answers floor, ceiling and wall but not slope, normal or water (`ground.ts:401–449`).
- `HeightService` reads the 1.5 km grid, which is useless for slope.
- The drawn-ground samplers and resident tiles live in `render` (`tileMesh.ts:716`).
- Thunder is render-side (`lightning.ts`).
- Bridge and ford records live in `render` (`bridgeRecords.ts`).

**Amendment.**

- Rocks come from `src/world/groundCover.ts`, whose obstacles are already headless.
- `WorldQuery` takes a ground provider passed in by the host, as `CharacterGround` does today; where no tile is resident it falls back to the CPU twin of the drawn ground (`drawnBaseHeightAt` with its detail octaves), never to `HeightService`.
- The obstacle records add footbridges, fords and retaining walls, and the bridge and ford records move headless with the trees.
- `WorldEvents` reports thunder from the weather model, or leaves thunder out of the engine's headless half.
- After the split, Nornir reads all of this through the exports map (D-679), which replaces Rule 6's path list for the game.
- WP-2.118's done-when example needs new numbers: a 0.3 m hummock over 0.6 m reads 27°, not 50°, and 3 m facets cannot draw one.

### D-717 · The slice's run order · amend

**Checked.** WP-2.6 parts E and F are signed off, so WP-2.124's dependency holds. WP-2.115 and WP-2.116 have no section in the build order. WP-2.64c (paths along the fields, D-761, on `claude/vigilant-bohr-26kl2c`), WP-2.135 (the path crossings' flaws) and the footpath note all touch path routing or bump the versions beside WP-2.124.

**Amendment.**

- Write WP-2.115 and WP-2.116 into the build order.
- Rule on batch 1 before WP-2.115.
- Run WP-2.64c and WP-2.135 before WP-2.124.
- Gate WP-2.131 on D-713.
- Practical first: run WP-2.121 and WP-2.122 on the reference mannequin before WP-2.120's character, in the order 2.118, 2.119, 2.121, 2.122, 2.120. Movement is then playable two packages earlier, and the art follows the feel.

## Batch 2: before WP-2.120

### D-698 · Assets in the game, code in the engine · amend

**Checked.** CLAUDE.md's Stack line ("no external assets beyond two open-license fonts"), Rule 11 (models from JSON specs) and Rule 15 ("blocky and toy-like") all read as project-wide. The animation proposal on `claude/sharp-ride-ewbj3d` rejected runtime GLB loading.

**Amendment.**

- State that D-698 supersedes that branch's converted-clip ruling.
- Scope the Stack line, Rule 11 and Rule 15 to the engine when WP-2.114 splits the documents (D-681).
- Load assets through `import.meta.env.BASE_URL` (Rule 8) and count them against D-714's 10 MB.
- One question for Niklas: Quaternius's Universal Base Characters are stylized but not blocky. Does Rule 15's "toy-like" hold for Nornir's figures?

### D-709 · How the wolf moves · amend

**Checked.** Search results list a 2017 Quaternius pack with an animated wolf on OpenGameArt as CC0; neither `quaternius.com` nor `opengameart.org` is reachable from this session, so its license and clips are unverified at the source. WP-2.127 names P-020's procedural gait as the fallback, which contradicts D-709's "not built for one wolf" and is the size of a whole package.

**Amendment.** Verify the wolf at WP-2.120's start, when the import path exists. If it fails, fall back to a rigid-part wolf from a JSON spec in the engine's model kit with a simple procedural trot; drop the gait engine from WP-2.127.

## Batch 3: before WP-2.123 to WP-2.125

### D-704 · The walkability field · rethink

**Checked.** See finding 4. `router.ts` already has a 16-neighbor A* and a `MinHeap`. A 2D grid cannot hold tunnels or bridge decks. Trees in 4 m cells alias D-557's 4 m lanes. A cache keyed by a game's limits does not fit the engine's world cache.

**Proposal.**

- A 16 m grid over the region: 6.25 million cells, about 6 MB.
- Refinement to 4 m only along a route's corridor and the edits' banks.
- Off-grid links for tunnels, bridges and fords.
- Trees as a blocked share per cell, not as blocked cells.
- The field lives in Nornir's cache, keyed by its limits.
- Drop "the director's travel times" from its uses: phase 4's travel plans read the graph (Rule 9).

### D-705 · Paths up the slopes · rethink

**Checked.**

- Shoulders, viewpoints and mountain saddles are not graph facts; only divides and water saddles are (`water.ts`).
- The routers already allow 70% for footpaths and 50° for trails (`router.ts:237, 247`), not P-016's grades.
- Topology sits on 6 km coarse cells (`paths.ts:22`); the fade above the tree line is `TRAIL_BARREN` (`paths.ts:70`).
- The change amends D-581 as well as P-016.
- The generator must not depend on limits a game passes.

**Proposal.** Narrow it to what the slice needs: one walkable route to the top, or to a shoulder within 100 m of it, for every named peak within 15 km of a village. Store each route as a trail in the graph, routed under fixed engine limits (constants in the engine, which Nornir's defaults equal). Where a route must cross ground over 46°, it gets the steps and benches D-495 already allows. Density goes to the footpath proposal Niklas asked for on 2026-12-17, which builds paths lazily per region. Order the version bump after WP-2.135 and D-583.

### D-695 · How the challenge is chosen · amend

**Checked.**

- Named peaks carry height and prominence, at least 1,000 m and 500 m (`graph.ts:479`, `finalRelief.ts:62`).
- The graph has no biome per settlement, and no slope near one.
- `lineOfSight` takes 32 samples on `HeightService`'s 1.5 km grid: 470 m steps over 15 km.
- On a 500 km planet the drop at 15 km is 225 m (0.86°), so a peak 500 m above the village and 15 km off stands about 1° over the horizon. The band's far, low corner barely exists.

**Amendment.**

- Screen villages on the graph; add biome as a settlement fact.
- Build the walkability field for the best three to five villages only, since each build takes up to a minute.
- Read line of sight and the fallback's local maxima on level-6 heights (48 m).
- Shorten the band to 4–12 km.
- Reject routes whose estimate exceeds 34 minutes, where D-696's clamp starts to bite.

### D-696 · The clock, success and failure · amend

**Checked.** Time runs at 1× (`timeControls.ts:10`) with an analytic `sunDirection` (`calendar.ts:109`); bisection finds the time of a sun angle. On a 500 km planet the horizon's dip is √(2h/R): 3.6° at 1 km of height, 5.1° at 2 km, 6.3° at 3 km. A sun 6° under the geometric horizon is still in bright twilight on a 2 km summit and visible on a 3 km one. `defaultEpoch` is mid-August (`calendar.ts:162`), and at high latitudes civil dusk may not come.

**Amendment.**

- Nightfall is the sun 6° under the apparent horizon at the player's position (geometric −6° minus the dip). The sky the player sees then sets the timer (D-713), and climbing buys a little light.
- The estimate uses the controller's speed model (D-700's Tobler factor) plus the director's expected fight time (D-710).
- Pick the first day with a civil dusk where the epoch's day has none.

## Batch 4: before WP-2.126 to WP-2.131

### D-707 · Combat rules and numbers · amend

**Checked.** "Weapon damage" W has no figure. The player deals about 0.87 W a second (an auto-attack every 2.4 s, and Strike at 1.6 W as vigor allows). A wolf deals 6.1 health a second. Killing the wolves one after another, the damage taken is 491 · n(n+1)/2 ÷ W.

| W   | One wolf dies in | Two wolves cost | Four wolves cost |
| --- | ---------------- | --------------- | ---------------- |
| 18  | 4.5 s            | 82              | 273 (death)      |
| 22  | 3.7 s            | 67              | 223              |
| 25  | 3.2 s            | 59              | 196              |

**Amendment.** W = 22. Two wolves are then a fair fight (a third of the health) and four a dangerous one (lethal without _Second wind_'s 60). The table goes into the decision. Name vigor as the slice's stand-in for Section 12's one resource bar.

### D-708 · Wolves and their pack · rethink

**Checked.** See finding 3. With the 60 m leash, running at once always escapes without a bite.

**Proposal.**

- Wolves run at 11 m/s and catch a fleeing player from 18 m in about 9 s, within a leash of 150 m from the chase's start.
- They climb to 35°, step 0.25 m, never jump and never swim.
- The escapes are then _Hamstring cut_, a slope between 35° and 40°, a boulder or ledge over 0.25 m, and water.
- Fights become a question of reading the land too, as the slice's premise asks.
- Avoiding a pack stays possible by seeing it first, at the 18 m aggro range by day.

### D-710 · The pacing director · amend

**Checked.** `fork` takes a string (`src/core/rng.ts:185`). D-083 lets combat rolls use `Math.random`, but health drives the director, so WP-2.128's replay test and WP-2.132's CI walk would be flaky. One encounter every three to five minutes gives 4–7 fights in a 25-minute attempt and 11–19 in a 60-minute one; at about 1–1.5 minutes each with regeneration, the long routes lose most of their slack.

**Amendment.**

- `fork(String(attempt))`.
- Combat rolls in Nornir draw from `rng(seed, "nornir-combat").fork(String(attempt))`, so a scripted attempt replays.
- Intensity decays with a 30 s half-life.
- The interval scales to give six to eight encounters an attempt: the route's estimate ÷ 7, clamped to 3–6 minutes.

### D-711 · Exploration memory · amend

**Checked.** The numbers hold: 48 KB a level-6 tile, about 0.4 MB for a 30-minute route.

**Amendment.**

- The viewshed reads level-6 heights, not `HeightService`.
- The engine's map overlay layer gains a mask hook (`mapOverlayLayer.ts:287` has none).
- The HUD's cached inset redraws when the memory changes.

### D-712 · Nornir's save · amend

**Checked.** `SaveRecord` already holds position, heading, world time and weather (`worldStore.ts:228–257`); records of another format read as null (`:299, :307`).

**Amendment.**

- The `game` field holds only new state: health, vigor, the challenge, the exploration chunks and the director's clocks.
- An explicit migration function replaces the silent null.
- One save slot per attempt, overwritten at failure, so reloading cannot undo a nightfall.

### D-713 · The slice's interface · rethink

**Checked.** See finding 6. `visual-style.md`'s interface rules (monospace, dark panels) cover the shell only. WP-2.126 needs refusal messages on screen before WP-2.131 exists.

**Proposal.**

- Niklas's word on bringing D-049 forward.
- A proposal for Nornir's interface style, written while WP-2.118 to WP-2.125 run, that defines the originality rules and the manuscript style.
- Until then, an interim interface in the shell's style for WP-2.126 to WP-2.130.

### D-715 · The trouble log · amend

**Checked.** `?goto=` and the review places exist (`main.ts:1001–1013`, `places.ts:921`, D-643), but `?goto=` places the free camera, not the body, and the review places are a committed JSON file that a running build cannot write.

**Amendment.**

- Export as a JSON download that `appendReviewPlace` merges.
- `?goto=` gains a mode that puts the body there.
- The stuck rule ignores fights.

### D-716 · Combat's feel later · holds

Consistent with Section 13 and D-054. One small addition: WP-2.126's rule events include a wind-up, so a telegraphed lunge costs little if the playtest asks for it.

## Batch 5: before WP-2.132

### D-714 · The slice's performance budgets · amend

**Checked.** The target today is 30 fps (`main.ts:402`), shared by the render scale and the quality governor; the render scale may fall to 0.35. D-134 makes 60 fps a goal reached without giving up visual quality, with a 75% floor (`visual-style.md:288`). The main thread's build budget is 8 ms (`main.ts:388`). At a 9 m/s run, 3.2 ms of game plus 2.7–4.1 ms of world plus 8 ms of building leaves no room in 16.7 ms.

**Amendment.**

- In Nornir, 60 fps is a requirement in play, met first by the render scale down to 75% and then by named quality steps. D-134 is amended for Nornir and holds for the engine's explorer.
- Nornir's build budget is 4 ms a frame while the body moves.
- The `nornir` bench path lives in Nornir, since the engine may not import it (D-678).

## Outside the slice

The water finding (2) is a gap in the engine whatever the slice decides: the walker walks on lakes and along river beds today. It belongs in `TODO.md`'s known gaps.
