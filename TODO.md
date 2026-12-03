# TODO

The live list. Detail lives in `docs/build-order.md` (packages) and `docs/decision-log.md` (decisions); this file says where things stand. Updated 2026-12-03.

## Now: Phase 2, Walkable World

Phase 1, Foundation, closed on 2026-11-28 (D-092); its packages are in `docs/build-order.md`. Phase 2's packages in their run order (D-091):

| Package | Title                                      | Status      | Notes                                                                                   |
| ------- | ------------------------------------------ | ----------- | --------------------------------------------------------------------------------------- |
| WP-2.1  | Railways out                               | done        | D-065; `GENERATOR_VERSION` 4; signed off 2026-11-28.                                    |
| WP-2.11 | Terrain: build scheduler, cheap fixes      | done        | Walk 7.5 ms GPU (was 28), gorge 9.5 (was 44); signed off 2026-11-29.                    |
| WP-2.20 | Input layer                                | done        | P-019 package 1, D-090; `src/app/input/`; signed off 2026-11-29.                        |
| WP-2.21 | Ground controller and camera               | done        | P-019 package 2; `src/game/character/`; signed off 2026-11-29.                          |
| WP-2.22 | Free camera                                | done        | P-019 package 3; signed off 2026-11-29; D-096 open.                                     |
| WP-2.9  | Sky and light                              | done        | P-018, D-089, D-098; signed off 2026-11-30.                                             |
| WP-2.2  | Main and local roads that wind             | done        | D-066, D-100, D-102, D-104; 2.2a–e signed off 2026-11-30.                               |
| WP-2.29 | Ground detail baseline                     | done        | D-135; signed off 2026-12-01 without the G14 run (D-120's adapter question stays open). |
| WP-2.30 | Ruts and packed ground                     | done        | P-022 package 2; D-135, D-136; signed off 2026-12-01.                                   |
| WP-2.12 | GPU tile pages                             | done        | P-017 package 3; 2.12a–c signed off 2026-12-01.                                         |
| WP-2.3  | Settlements at fantasy scale               | done        | D-067, D-140 to D-142; `GENERATOR_VERSION` 7; signed off 2026-12-01.                    |
| WP-2.31 | The near cover kit                         | done        | P-022 package 3; D-137, D-138; signed off 2026-12-01.                                   |
| WP-2.13 | CDLOD terrain                              | done        | P-017 package 4; D-144 to D-147, D-099; signed off 2026-12-02.                          |
| WP-2.4  | Settlement plans from organic cores        | done        | D-068, D-142, D-171 to D-174; `GENERATOR_VERSION` 8; signed off 2026-12-02.             |
| WP-2.14 | Levels 11 and 12, GPU detail               | done        | P-017 package 5, D-099, D-175 to D-179; signed off 2026-12-02.                          |
| WP-2.39 | Walls and gates on a town's ring           | done        | D-173, D-186 to D-188; signed off 2026-12-02.                                           |
| WP-2.40 | Mountain ridges: sawtooth and spikes       | handed over | 2.40a to c; D-189 to D-191 and D-220 open; `GENERATOR_VERSION` 10.                      |
| WP-2.41 | Rolling lowlands, nooks and crannies       | handed over | P-032; 2.41a to c; D-221 to D-225 open; `GENERATOR_VERSION` 12.                         |
| WP-2.42 | Smooth shading on soft ground              | handed over | P-029; D-226 to D-229 open.                                                             |
| WP-2.35 | Openings, the layered ground               | open        | P-025 package 1; D-110, D-111.                                                          |
| WP-2.36 | Indoor light and the transition            | open        | P-025 package 2; D-114.                                                                 |
| WP-2.24 | Movement tuning                            | open        | P-019 package 5.                                                                        |
| WP-2.23 | Flying mount                               | open        | P-019 package 4.                                                                        |
| WP-2.5  | The zone tier                              | open        | D-069.                                                                                  |
| WP-2.15 | Micro-relief by terrain type               | open        | P-017 package 6.                                                                        |
| WP-2.32 | Meso relief                                | open        | P-022 package 4; D-117, D-121.                                                          |
| WP-2.6  | Footpaths and game trails                  | open        | D-066.                                                                                  |
| WP-2.10 | Clouds that move with the weather          | open        | P-018 option 5.                                                                         |
| WP-2.16 | GPU placement; trees for the near shell    | open        | P-017 package 7, D-081.                                                                 |
| WP-2.33 | The near cover layer                       | open        | P-022 package 5; D-118, D-119.                                                          |
| WP-2.17 | Local variation                            | open        | P-017 package 8; before WP-2.8.                                                         |
| WP-2.34 | Micro detail                               | open        | P-022 package 6.                                                                        |
| WP-2.37 | Natural caves as contained shapes          | open        | P-025 package 3; D-113.                                                                 |
| WP-2.38 | Natural landmarks: fewer, varied, in place | open        | P-026, D-130; after WP-2.17 and WP-2.37.                                                |
| WP-2.7  | The diorama grammar and kit                | open        | D-070, D-073, D-074.                                                                    |
| WP-2.8  | Ambient placement                          | open        | D-072, D-075.                                                                           |
| WP-2.28 | Lamps and smoke                            | open        | The rest of D-043's recasting.                                                          |
| WP-2.18 | Impostors for lines and singles            | open        | P-017 package 9.                                                                        |
| WP-2.19 | Horizon culling, memory governor           | open        | P-017 package 10.                                                                       |
| WP-2.25 | Keybindings, settings, keyboard lock       | open        | P-019 package 6.                                                                        |
| WP-2.26 | Swimming                                   | open        | P-019 package 7.                                                                        |
| WP-2.27 | Gamepad                                    | open        | P-019 package 8.                                                                        |

## Decisions Needed

Open entries in `docs/decision-log.md`, each with what the code does today and a recommendation.

- [ ] **D-096** the free camera: every build until phase 4, then `?dev`; P copies the view, G toggles collision; the wheel sets speed, not the field of view.
- [ ] **P-002** the shape of the difficulty curve (cap 100 is set, D-052); **P-005** binding versus defeating an aspect.
- [ ] **D-158** faction switching: recommended, a new game only for now.
- [ ] **D-159** what normal speed is (1:1 or a compressed day), and with it the historian's tick over the population field: recommended, prototype both in phase 5.
- [ ] **D-189** how sharp a mountain crest may be: recommended, as built in 2.40c (crests and alpine relief by the range's age: young ranges 1,150 m tall with crests rounded over 50 m, old ones 900 m with crests over 120 m; octaves faded before they alias, the gullies turned by a rounded alpine slope), with 1,300 m in young ranges if they still look tame on the G14.
- [ ] **D-220** the mottle of squares on smooth rock: recommended, the bake read by Catmull-Rom as built and the mottle a known gap, broken up on rock by WP-2.15's micro-relief.
- [ ] **D-190** what the slot's 11-word vertex holds: recommended, as built (heights float32, the rest half floats, a word and a half free for P-029's normal; 744 slots in 138 MB).
- [ ] **D-191** the vertex of the meshes of `?cdlod=0`: recommended, left at 17 floats, the meshes retired with WP-2.19.
- [ ] **D-221** how much of the lowland is hill country, and how tall: recommended, as built in 2.41c (swells of 42 m in vales to 140 m in downs at 2 and 0.85 km with a third octave of nooks, steep flanks under domed tops, foothills to 200 m, hillier districts beside open vales; slopes of 24 to 36% at the 95th percentile in the hill kinds' windows; 53% and 43% of the lowland hill country on seeds 1983 and 4), the downs taller still (160 m) if they read soft on the G14.
- [ ] **D-222** settlements keep the global grid's ground: recommended, as built (no hills within a village's, town's or city's built-up radius, fading back in beyond it, so they sit in folds).
- [ ] **D-223** a rock hardness in the landform masks' last free channel: recommended, as built.
- [ ] **D-224** scarplands and escarpments: recommended, as built (steps of 110 m every 5 km or so on layered rock near uplift, one in seven an escarpment up to about 360 m).
- [ ] **D-225** which way the drumlins lie: recommended, as built (toward the equator, turned down the regional slope).
- [ ] **D-226** the smooth normal: recommended, as built (the drawn surface's gradient a tile sample apart, the render detail and edits included, with the parent's for the morph, both octahedral at 12 bits in the slot's free word and a half; `?cdlod=0` from the slope).
- [ ] **D-227** what makes ground craggy: recommended, as built (steep ground, sooner on hard rock; young ranges, layered dry rock and glacial ground on moderate slopes; softened by snow, grass, fields and the forest floor up to the slopes they hold).
- [ ] **D-228** three bands and colors per face or per pixel: recommended, as built (soft, rounded, faceted, dithered by the face's jitter; colors per face on rounded and faceted faces, per pixel on soft ones with crisp rock, snow and fields).
- [ ] **D-229** the walk's one crack pixel: recommended, the check kept strict (no hole: the frame at four times the size has none; the ray grazes the crest).
- [ ] **P-028** cozy houses: recommended, proportions and a warm palette at every level in a small package after WP-2.39, then a house grammar under 1 km with WP-2.7.
- [ ] **D-183** whether adventurers have children: recommended, no births; kin by claim through the record.
- [ ] **P-030** and **P-031**'s remaining open questions (counts of schools, resonance scope, a claimed shard's field, raid size, the new age's threat; aspect opposition, borderland depth, keeps' guards, the history's length).
- [ ] **P-027**'s other open questions (observer mode's clock, rally flags taken down or merged, several starts, the race's end, knowledge after a jump, Follow ticked on leaving and a cap on followed heroes, seeded combat, hostile factions in the roll, portal reach, gating high-level takeovers, multiplayer transport, the experience a grave holds, who takes a grave's gear, the party's size, crowding, the default population; armies and battles later).

Decided on 2026-12-01: living adventurers, a sixth pillar (D-148 to D-156; P-027, `docs/proposals/living-adventurers.md`; `docs/design.md` version 0.2): one shared timeline with acceleration only in observer mode and passive travel; ordinary quests per adventurer, shared and permanent world events, the shards a race; two fidelity levels; MMO death under control, permadeath without, a desperate state between; three to five factions with PvP, one per game; a population of hundreds to thousands with legacy; a browser with chronicles and subscriptions; multiplayer kept possible. The same day Niklas accepted P-027 (D-157 holds: the packages across phases 3 to 10) and revised it: the population field and heroes instantiated on observation, with accounting and seen-hero records (D-160, superseding D-154; D-161), backstories from the record's unnamed deeds (D-162), search of about 100 heroes within 100 km (D-163), no offline simulation and the rules for leaving a hero (D-164), and a headless population prototype first, as phase 3's first package (D-165). After a second review: Follow as the player's mark and the way heroes persist, meeting as interaction (D-166), rally flags (D-167), armies the player's hero may join (D-168); D-169 (the remains of the fallen) stays open. D-170 was reserved and not used. On 2026-12-02 a third review: graves, not corpses, with a prayer to win back experience (D-169 decided); retirement and unretirement into a peaceful trade (D-180); standing orders when leaving a hero (D-181); rally flags as 3D pins on the globe (D-182); armies and battles later (D-168 deferred). D-184 and D-185 were reserved and not used. Later the same day a brainstorm (D-192 to D-215): four standing orders and retiring as one of a settlement's people (D-192, D-193); search gated by the player's highest level, within the faction (D-194, D-195); a lived-in world near the camera, graves with gear and journals, groups of followers with control switching mid-fight, rivals for rare monsters (D-196 to D-199); magic and the shards, P-030 (one mana bar, spell resonance within ±30%, schools and hybrids from the shards' fields, generated spells; the race paced to the player, claimed shards as raids, an ending only the player's faction reaches, a new age: D-200 to D-204, D-210 to D-212); factions and borderlands, P-031 (factions round the shards, corruption of cultures and scarred land, a long history with empires and modest technology, borderlands, border keeps, shard forts and conflicting quests: D-205 to D-209, D-213 to D-215). No code: the population prototype these extend is not built (P-027, package 1). Niklas's review the same day: P-030 and P-031 accepted (D-219); no enemies in the heartland (D-216); every planted flag keeps its reach (D-217); a patron shard per faction (D-218); any hero can be unretired; bookmarked means followed; group switching, the level gate on takeover and the shards in phase 3 confirmed.

Decided on 2026-11-30: P-025, openings in the terrain for tunnels, caves and dungeons (D-110 to D-115, which also decide D-103), now WP-2.35 to WP-2.37.

Decided on 2026-11-30: P-026, landmarks and megastructures (D-123 to D-130): works from three stages, adoption, fantasy scale, a monument layer to 40 km, broken works keep their mystery, works as the scale above dioramas, the packages in phases 3 and 4, and WP-2.38 for the natural landmarks after WP-2.17.

Decided on 2026-11-27: P-016, small-scale structure (D-065 to D-075), now WP-2.1 to WP-2.8 in the build order; P-017, terrain level of detail (D-076 to D-082), with its benchmark as WP-1.11 and nine terrain packages for phase 2.

Decided on 2026-12-02: P-032 and P-029 as recommended (rolling lowlands as WP-2.41 with nooks, crannies and now and then a dramatic step in height; smooth shading on soft ground as WP-2.42).
Decided on 2026-12-02: D-186 to D-188 (WP-2.39: cities and towns of 2,500 people or more walled; the wall stops at water and steep ground for now, water gates and walls along the water wanted later; houses kept off the wall for now, houses against it wanted later).
Decided on 2026-12-02: D-175 to D-179 (WP-2.14: render detail to level 9's octaves, the CPU's clearing mask, the pools as built with an 11-float vertex in WP-2.40 since the G14 filled the slot pool, the shading pops accepted and D-147 gated on the geometry, the cuttings' walls kept). D-171 to D-174 (WP-2.4, as recommended: the five interim styles, hamlets placed as before until WP-2.5, walls and gates on the ring as WP-2.39, the modern items outside settlements with WP-2.28). Also: D-144 (a terrain node's data error counts 0.05 of it), D-145 (the morph per node), D-146 (the slot pool of 512), D-147 (no pops of the selection), D-099 (the depth pre-pass stays off; the tunnel mouths' own draw for WP-2.14).

Decided on 2026-12-01: D-131 (the shared build budget stays at 8 ms), D-132 (zone cells from integer face coordinates, in WP-2.13), D-133 (ids are reserved on `main` before use), D-134 (full screen is the reference, for `npm run bench` too; 60 fps is a goal, not a requirement; the browser runs' slowdown was the window size), D-135 (the ground metrics' reading of P-022, as recommended; fields exempt in WP-2.30), D-136 (roads keep a grass verge beyond the worn verge), D-137 (the 10 m log is a fallen tree with its root plate), D-138 (only the ferns take the ground's color), D-140 (roads aligned with the world to the villages of 650 people and up, tracks to the rest until WP-2.5), D-141 (every settled zone holds a village: parishes and the zones' merge), D-142 (settlement sizes left to WP-2.4). D-139 and D-143 were reserved and not used. On 2026-11-26: D-042 planet size, D-043 no modern-era content, D-044 zones, D-045 director nudges, D-046 history owns cultures and names, D-047 save model, D-051 a branch per package with `main` deploying itself, the proposal answers D-052 to D-064, and D-083 (a headless game; only the director is deterministic). On 2026-11-27: D-048 (no binding time budget yet) and D-085 (the alignment pool stays at 8 workers; the GPU's tile synthesis sets the pace), D-086 (the grids halve with the radius; WP-1.6 split in two). On 2026-11-30: D-116 to D-122 (P-022, ground detail: three bands, 0.75 m near the camera, the grass carpet to WP-2.33, cover that collides, budgets on the weaker adapter, hedge banks, WP-2.29 to WP-2.34), D-104 (steep tunnels, jumping to places; delves as P-021), D-102 (stone arches over valleys, rope bridges, causeways, winding carved tunnels), D-101 (winding roads' review: no folds, avenues in runs; few roads and summit stairs later), D-100 (roads in the soil's colors, carved tunnels, few bridges), D-098 (WP-2.9b's targets). On 2026-11-29: D-097 (the free camera looks on the right button; Backspace, F8, Mouse 5), D-093 (WP-2.11b leads with the terrain's fragment cost), D-094 (the shared build budget into WP-2.12, the per-node error into WP-2.13), D-095 ("strafe" allowed). On 2026-11-28: D-087 (keep Earth's air), D-088 (the tectonic belts follow the planet), D-089 (P-018: time controls now, the sky early in phase 2), D-050 and D-090 (P-019: controls in the style of the reference games), D-049 (the game's interface deferred to phase 5), D-091 (phase 2's run order) and D-092 (phase 1 closed).

## Reserved ids

Ids taken for work not yet on `main` (D-133; `CLAUDE.md`, Development Process): one line each, with the ids, the branch, the subject and the date. The merge that brings an id to `main` deletes its line.

- D-189 to D-191: `claude/vigilant-bohr-26kl2c`, WP-2.40 (mountain ridges), 2026-12-02.
- P-032, D-220 to D-223 and WP-2.41: `claude/vigilant-bohr-26kl2c`, rolling lowlands and the age of mountains (Niklas's review of WP-2.40), 2026-12-02.
- D-224 to D-229 and WP-2.42: `claude/vigilant-bohr-26kl2c`, smooth shading on soft ground (P-029) and the rolling lowlands' decisions, 2026-12-02.

## Known Gaps

Carried from the extraction (`docs/archive/extraction-notes.md`) and still open.

- [ ] The land's shading pops at a split or merge of levels 10 to 12 (D-178): accepted by Niklas (2026-12-02); the fix, the parent's surface attributes in each slot, waits until the pops show.
- [ ] Smooth rock slopes under a low sun show a mottle of squares about 48 m across (Niklas, 2026-12-02): the finest bake's own relief at the scale of its samples, drawn facet by facet; Catmull-Rom softened their edges (WP-2.40c, D-220). WP-2.42's smooth shading leaves them where the rock stays faceted, which on young ranges is nearly all of it (the summit path's opening frame is unchanged).
- [ ] A river's carved channel through high alpine relief can leave a wall one sample wide beside it (WP-2.40's measures: one spot on seed 1983's third range, 126 m over its neighbors); the channel's banks rise at 4% from the water and meet steep ground abruptly.
- [ ] Gardens and streets do not line up on the ground in some settlements (Niklas, 2026-12-02; examples to follow).
- [ ] The hill country faded out round lakes over a few hundred meters, so foothills next to a lake ended in a steep bank (WP-2.41). Eased in 2.41c: the fade spans the cell next to a lake, about 700 m; not checked in a render.
- [x] One crack pixel on one frame of the benchmark's walk with generator 12 (at 46 s, about 414 m out under a near swell's silhouette): no hole (WP-2.42, D-229). The frame at four times the size has no crack pixel, and the pixel's ray enters the near swell's crest at a grazing half degree: the ray test and the rasterizer disagree on one sample.
- [ ] The smooth normal's parent of an edited tile of level 1 to 6 leaves the edits out, so a road's bank may show a faint shading step where such a tile meets a coarser one at morph 0 (D-226); its tangents skew near the cube's corners, as the slope's do.
- [ ] Soft ground's snow and rock patches have crisp, smooth outlines along the noise (WP-2.42, D-228): on the granite views the snowfields read as flat cutouts under an overcast sky; to judge on the G14.
- [ ] The `farmland` render view of seed 1983 lies in cloud in its own weather (both before and after WP-2.42); the farm valley is judged in fair weather (`WEATHER=fair`) and in the lowland views.
- [ ] Hamlets have no fold in the hills (D-222): their houses stand on the hills as the one height function gives them.
- [ ] Some settlements lack their ground texture (Niklas, 2026-12-02).
- [ ] The benchmark's walk spends much of its length under the canopy (Niklas, 2026-12-02). By design it runs from a village over open ground into closed forest (the edge 250 m out, 510 m in all) to measure trees; a meadow path beside it would measure open ground without breaking the walk's series since WP-1.11.
- [x] Two browser benchmark runs on one day overwrote each other's file (Niklas, 2026-12-02). Fixed: `tools/browser.bench.mjs` names the file with the app's switches (`QUERY`) and numbers a run that would overwrite an earlier one; the app's _Save results_ adds the time.
- [x] **Terrain gaps in the browser** (Niklas, 2026-11-29): from the depth pre-pass alone, a precision mismatch between its depth copy and the shaded pass. Fixed (the shaded pass's own vertex code, a push for the rounding of large coordinates); confirmed by Niklas the same day, the pre-pass on again.
- [x] On the G14 at standing height over covered ground the scene pass was GPU-bound (walk 33 fps, gorge 21). WP-2.11b: per-level segment lists and the depth pre-pass bring them to 110 and 87 fps (P-017, appendix).
- [ ] On lavapipe, cancelling a build after the coarse world is on the map loses the WebGPU device (five "Instance dropped in popErrorScope" page errors; a later Load then fails). Cancelling before it no longer does (WP-1.4). Not seen on a GPU: to check on the G14 (debug panel → Cancel generation once the planet shows, then Generate).
- [x] `tests/gpu/mapSoak.test.ts`: the test, not a leak. Sixteen cycles never filled the map's 120 MiB mesh cache (319 meshes), so the count rose toward it; the test now sets a budget it fills and checks the steady state and the cap (WP-1.9, 2026-11-28).
- [x] `tests/gpu/effectsScene.test.ts`: 3 s alone; given 120 s for a full run on a loaded machine (WP-1.9).
- [ ] Zone recipes store haze, grading, warmth, clouds and particles, but only the palette shift is applied (the set dresser's levers, D-060).
- [x] A browser smoke test drives the shell: `npm run smoke` (`tools/browser.smoke.mjs`, WP-1.9). It passed on the G14 with `HEADED=1` (Niklas, 2026-11-28: walked 7.6 m, no errors, 22 s with the world cached). Headless, its first run there timed out waiting for a picked spot after a fresh build; the tool now clicks again until a spot is picked and names the adapter, warning of a software one. In the cloud container on lavapipe the world view outgrows the container's 15 GB at its first frame (about 12 GB in Chromium's GPU process after two minutes); the browser benchmark (`npm run bench`) stops there too.
- [ ] The atmosphere above 20 km was never tuned; the free camera renders from orbit anyway.
- [ ] The "city" target `tools/render.preview.ts` picks on seed 1983 stands on a steep valley side; another seed or `TARGET=town` shows planned streets.
- [x] Some terrain facets z-fight (Niklas, 2026-11-27): the canopy shell lying flat on the ground in its 9–12 km fade band. Fixed in WP-2.11a (the shell is cut where it would lie on the ground; the coplanarity check reports zero); to confirm in the browser.
- [ ] Some tunnel entrances do not meet their surroundings (Niklas, 2026-11-30, signing off WP-2.2e): holes and gaps around portals, and road and portal out of line. The terrain's 24 m mesh cannot draw the cuttings; WP-2.14's finer levels, then P-025's opening record (WP-2.35), take it up.
- [ ] Tunnel interiors are too bright in places (Niklas, 2026-11-30): the torch and mouth-daylight terms in `tunnelLayer.ts` want toning down; with WP-2.35 or earlier as a small fix.
- [x] The console filled with "Unable to preventDefault inside passive event listener invocation" while Space or an arrow was held (Niklas, 2026-11-30): the keydown listener was passive. Fixed: keydown is not passive; `tests/input.test.ts` checks every Space, arrow and side-button press is stopped.
- [x] Buildings do not show in the browser (Niklas, 2026-11-27) although `buildings` and `citiesOn` default to on. WP-2.4a: the panel's View values were never applied at startup, so the structure layer, and with it the city layer, stayed off; `DebugGui.applyView()` applies them once. Confirmed on the G14 (2026-12-02, NVIDIA adapter): `tools/browser.city.mjs` drew 8 chunks of 4 plans.
- [ ] Not every village has a road in the world view (Niklas, 2026-12-02). Villages under 650 people have only tracks (D-140), which the world view does not draw; WP-2.5 aligns them per zone.
- [ ] Houses want more detail, and a cozier, chunkier, warmer shape (Niklas, 2026-12-02): P-028.
- [ ] Water gates, walls along the water and houses built against the wall (Niklas, 2026-12-02; D-187, D-188): later, in a package not yet in the build order.
- [ ] Town walls barely read from 2.5 to 3.5 km, the change from battlemented to plain bays shows within one view, and the towers' shaded faces are near black (WP-2.39, 2026-12-02); with P-028's palette package.

## Next: Phase 3, History Simulation

From `docs/design.md`, Section 15. Starts when phase 2 closes: peoples, cultures, factions, religions, wars and ruins over simulated millennia, with a readable history record and a naming system (D-046; P-013). The sundering is its first event. P-027 opens it with the headless population prototype, which gates the later adventurer work (D-165), and adds the playable factions, a record that accepts events and claimable deeds during play, and the population field at world scale. P-030 and P-031 bring the sundering and the shards' schools into it, factions that form round the shards, and cultural drift in a history that may run long; the dependencies are at the end of `docs/build-order.md`. P-026's thresholds, monument layer, kit and works in the history record open it.
