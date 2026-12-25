# P-058: Roads, paths and trails nearest first

Status: in build order (accepted 2026-12-25, D-1118 to D-1124; WP-2.124a, WP-2.174)
Date: 2026-12-25
Origin: Niklas, 2026-12-25: "Can we consider running some of these not at startup but on demand? Normally we don't fly super fast along the planet. We may need this to cut down generation time."
Phase: 2

Code paths are under `packages/wanderglobe/src/` unless they name another folder, and line numbers are those of 79b98f6. "Here" means the cloud machine, one core with a software GPU. Nothing was run for this proposal; every estimate is marked and shows its arithmetic.

## Question

Which stages of a new world can wait until the player has begun, so that play starts sooner while the finished world stays the same, byte for byte, as one built in full before the start?

## What the code has today

**Where the time goes.** The last build recorded on the G14 took 136.5 s (seed 1983, generator 35): roads and paths 77.6 s on 8 workers, tunnel seams 3.8 s, the edits' assembly 1.14 s, the checks 0.77 s (`docs/decision-log.md:5011`). The remaining 53 s are not split in that record. The water plan came later, about 17 s of one core (`docs/decision-log.md:6677`), and the branch is at generator 42, so today's shares are unknown. I found no generation time for a phone.

Here the roads alone take 668 s, 387 s of data tiles and 281 s of routing (`docs/decision-log.md:5003`). That tool lays no footpaths (`tools/timings.preview.ts:127`), while the app does (`world/open/openWorld.ts:523`). The 6,814 footpaths and game trails add about 252 s of one core, extrapolated in D-582 from 73 sampled links (`docs/decision-log.md:3546`).

The trails up the named peaks (WP-2.124a) are not in the opening yet: `layPeakTrails` (`world/walk/trails.ts:86`) has no caller outside its own folder. They cost 112 to 135 core-seconds a seed here, and the peaks that need the walk field another 350 to 1,500 before optimization.

**The order of the links is free.** A link depends only on its anchors, its class and the ground in its bands (`world/networks/link.ts:37`), and its random stream is keyed by its line in the graph (`link.ts:1206`). Workers finish links in any order; the record sorts them by id (`world/networks/alignments.ts:97`). The unit is a whole link, because a road cut at a region's border would be another road.

**The peak trails are the exception.** A trail joins the roads and footpaths it runs beside. `NearLines` hands it every line near it (`world/walk/trailPair.ts:80`), which lowers the search's cost there (`world/walk/layGround.ts:207`, `layGuide.ts:105`) and pulls the finished line onto it (`layLine.ts:108`). A trail laid before the footpaths in its box therefore gets other points than one laid after them. The same happens if earlier trails are already in the record it reads.

**Footpaths change no ground.** `alignmentCorridors` skips them (`alignments.ts:379`), so heights, seams and town plans do not depend on them. They also route over level-5 tiles (`world/networks/build.ts:189`), and the water's small streams exist only from level 6 down (`world/water/waterIndex.ts:60`), so laying footpaths during play adds no streams.

**D-582's reason holds in part.** It chose eager paths because the first map view would need every line. The map of a new world opens at 525 km (`apps/nornir/src/app/main.ts:1454`), and paths draw only below 200 km (`render/map/zoomBands.ts:31`, `render/map/infra/pathModel.ts:31`), so that view shows none. But the map reopens over the player at 175 km (`main.ts:252`, `705`), and the small map of the HUD draws at 100 km (`apps/nornir/src/app/hud.ts:34`). A computer shows it by default, so its player looks at path lines from the first second of the walk. A late path needs a stand-in line on the map.

**The opening ends on the map.** The app then asks the player to click a place and press "Walk here" (`main.ts:1563`). That pause comes free.

**What stays global.** The planet and its graph, erosion, rivers, biomes, zones, the water plan and the named peaks either read the whole globe or pass influence across it cell by cell. Erosion runs 1,200 iterations (`world/gpu/erosion.ts:81`). A region computed alone would be another world, so these stay before the start.

## Options

**(a) Everything before the start, as today.** The code stays simple. The peak trails would lengthen the opening.

**(b) Footpaths and trails late, the finished record taken over under the map.** No drawn ground ever changes. The place the player picks is laid first and the rest follows behind.

**(c) A world that grows region by region while it is drawn.** Every layer that heeds a path would need its own gate: terrain tiles, trees, ground cover, grass, bridges and obstacles. The path tables on the GPU and the map's layer would have to grow too. The player gains little over (b).

**(d) Roads late as well.** This saves the most. It needs a growing edit stack, terrain tiles refreshed singly, towns that wait for their roads, and streams released while the world is drawn.

## Recommendation

Build (b) in the five small stages below, measure, and then decide on (d). Two rules carry the design.

_One queue._ It holds the links that remain. When the player picks a place or jumps, the links of the nine level-5 tiles round it go first; an eager build is the same queue run to its end. Whether a link belongs to a tile follows from the tiles its search may touch, which `taskTiles` already lists (`world/networks/tileHeights.ts:30`), because a laid line can stray several hundred meters from its chord. Nine tiles leave at least 17 km in every direction: 32 minutes of running at 9 m/s, or almost 5 minutes at 60 m/s in the air.

_One takeover._ The world view takes the newest record when the player leaves the map or jumps, and at no other time. `terrain.setWorld` drops every tile when it runs (`render/world/terrain/terrainRenderer.ts:2207`, `2238`), so this must happen under cover, and both moments have it. Trees, cover, bridges and obstacles are rebuilt with the terrain, so none of them needs a gate of its own. The ground, the edits and the town plans stay as they are. If a walker ever comes within 5 km of the edge of the laid paths without having opened the map, the game covers the screen briefly and takes the record over there.

The standing rules hold. The same seed gives the same world, because the late order changes no link (Rule 5). Whatever plans over the world reads the graph, which is complete before the start (Rule 9). Paths and trails are no edits, so the one ground function is final when the world opens (Rule 12). The alignment record remains the only part of the edited ground that is stored (D-500).

### Stage 1: measure, and two cheap savings

The timing report gets separate rows for roads and paths and for each part of the scenes, and Niklas times one new world on the G14 and one on the phone. The scenes took 26.9 s on the G14 at generator 34, edits included and with a test pass beside them (`docs/decision-log.md:5003`). That is about as much as the footpaths, and no one has looked into it.

The first saving is the river lookup. Every link asks for the rivers of all its tiles again on the main thread (`world/networks/riverCrossings.ts:79`, `build.ts:193`), though neighbors share tiles; this took 9.7 and 12.3 s on the G14 in two builds. A small cache per tile removes the repeats. At level 6 it must be emptied whenever the streams are released, because their numbers change then (`waterIndex.ts:225`). The second is a wait: a link whose tiles are all cached still queues behind the whole GPU chain (`build.ts:140`). Neither saving changes the world.

### Stage 2: keep links as they are laid

Finished links go into a store of their own, a batch at a time. Today the world is saved before the roads (`openWorld.ts:1057`) and again after the seams, so a page that ends among the roads begins them anew. With the store it resumes. That is insurance for phones: one page died there on 2026-12-24 (`docs/build-order.md:2945`), and the presumed cause has since been fixed.

The store's key holds the world's key, `ALIGNMENT_VERSION`, the wobble switch and the water version. `WorldStore.clear` empties only the worlds (`world/worldStore.ts:314`), so it must learn to empty this store too. The world's own record receives its roads and paths only when all are laid, in one write, after which the links are deleted. This matters because `openWorld` accepts a stored record by version, wobble and water alone (`openWorld.ts:923`) and would take a partial one for complete.

### Stage 3: trails up the peaks, late

The opening keeps the pairs of village and peak in the graph and lays no trail. When the player picks a place, the trails within 20 km of it are laid, and a challenge waits for the trail to its own peak. Trails farther away are laid when the player goes there, and each is stored by its pair. This stage also builds the takeover.

Two rules keep the bytes equal. A trail waits until every road and footpath that can enter the largest box its searches read is laid; and it reads the record without any other trail. In this stage footpaths are still laid before the start, so the first rule is met at once.

Trails stay truly on demand because of memory. They read level-6 tiles, 250 to 307 a seed, each with about 1 MiB of streams (`docs/build-order.md:2974`), and streams cannot be released while drawn tiles hold their numbers (`waterIndex.ts:222`). All of a seed's trails would keep some 0.3 GB; those near one place keep a few MiB each.

### Stage 4: roads first in the record

Roads and paths are numbered together along one curve (`world/networks/tasks.ts:158`), and a road's banks and surface draw their randomness from those numbers (`alignments.ts:460`, `465`, `480`; `world/networks/organicRoads.ts:494`). While paths are missing, the roads would get other numbers and other banks. The cure is small: ids run over all roads, then over all paths, each in today's order. The order of work can stay as it is, so tiles are shared as before. A ford's stones are keyed by the crossing's place in the whole record (`world/structures/fordLine.ts:53`) and get a key from their path's line instead.

Banks change once, in their small variation only, and `GENERATOR_VERSION` goes up. The stage is useful by itself: a tool that lays only roads then draws the app's ground, which it does not today.

### Stage 5: footpaths and game trails, late

The world opens with its roads, and the queue starts on the paths while the player looks at the map. There it uses all workers. On the G14 the whole set takes 26 to 37 s, about as long as choosing a place and making a character may take. If the player leaves sooner, the nine tiles come first and one worker lays the rest during the walk.

The map draws an unlaid path as the straight line between its ends. On an older record laid lines stray from it by 147 m (footpaths) and 249 m (game trails) at the median, one to two pixels at the closest zoom. `setAlignments` makes the next frame rebuild every path line on the main thread (`render/map/mapScene.ts:499`), so it is called once, with the full record. The walk field takes its fords and footbridges from the record (`world/walk/links.ts:100`), so the links in its box are laid before it is built. The checks and the list of places wait for the full record.

### Later, only if the wait is still too long

**Stage 6: the map before the roads.** The map needs no road record except for its path lines, and its tiles stop at level 5 (`render/map/mapRelief.ts:137`). It could open after the first save. The walk would begin no sooner, and probably a little later, since the map shares the GPU and the main thread with the roads. The app also skips its frames while the build screen shows (`apps/nornir/src/app/buildScreen.ts:28`), so this is real work in both workspaces.

**Stage 7: roads by region.** This is a series of packages: streams released during play, which a flight round the world needs anyway; an edit stack held per tile; terrain tiles refreshed singly; town plans that wait; keys by graph line; and names for the valley arches that do not depend on their order (`world/names/index.ts:220`). Roads also affect each other near tunnels: a mouth's bank stops short of every other mouth in the world (`alignments.ts:271`), and a road keeps clear of every portal its banks pass (`alignments.ts:438`). A region is therefore final only once its neighbors are laid. Finishing the roads of the start's landmass first would be a simpler cut; I did not establish how much it leaves for later.

### What each stage saves

One core here equals 0.69 of a G14 worker: the same profile work took 20.5 s here and 14.2 s summed over the G14's workers, one generator apart (`docs/decision-log.md:5003`). For a phone I take its 2 build workers (`profiles/device.ts:27`) and assume each is as fast as the G14's. Real phone figures are probably higher, since its GPU is slower too.

| Stage             | G14, 8 workers (estimate)                                                                        | Phone, 2 workers (estimate)                  |
| ----------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------- |
| 1. Cheap savings  | up to 10 to 12 s, the lookups; the wait unknown                                                  | not known                                    |
| 2. Store of links | none; a page that ends early resumes                                                             | the same                                     |
| 3. Peak trails    | 40 to 140 s not added: 462 to 1,635 core-s × 0.69 / 8                                            | 160 to 560 s not added: the same / 2         |
| 4. Roads first    | none                                                                                             | none                                         |
| 5. Footpaths      | 26 to 37 s: their tiles 16.8 to 18.9 s, and 47% (252 of 533 core-s) of 19.1 to 39.0 s of routing | about 85 s: 252 × 0.69 / 2, less the start's |
| 6. Map first      | none for the walk; the map after some 40 s                                                       | not proposed at first                        |
| 7. Roads          | about 45 s: 77.6 − 31 + 3.8 of seams − 5 for the start                                           | up to 90 s: 281 × 0.69 / 2, less the start's |

The trails' row is a cost avoided; it takes nothing off today's opening. It assumes the workers are always busy, and an earlier prototype cost 561 to 1,078 core-seconds in all. The footpaths' row uses the G14's splits at generators 33 and 34 (`docs/decision-log.md:4538`, `4607`), the second taken beside a test pass. The map's row is 53 s less 26.9 s of scenes plus 12 s for the water plan. Stage 5 would have brought generator 35's 136.5 s to about 105 s; today's figure lies higher by the water plan, about 12 s if its 17 s were timed here, which the log does not say.

### What the player sees meanwhile

On the ground, nothing. The paths of nine tiles measure 183 km at the median and 344 km at worst (a 40 km circle round 60 link ends of an older record), so 2.4 to 4.4 core-seconds here at D-582's 12.9 ms a kilometer. On the G14 that is under half a second with all workers, on a phone 1 to 1.5 s, plus a few dozen ground tiles. The player waits that long after "Walk here" or a jump. The takeover comes on top; its time is unknown and stage 3 must measure it.

A peak trail takes about 2 s of one G14 worker. One that needs the walk field takes perhaps 70 to 140 core-seconds here (350 over 5 such peaks, 1,500 over 11): 6 to 12 s on the whole G14 and 24 to 47 s on a phone. Only the challenge's own peak makes the player wait for that. Other hard peaks are laid behind the walk and appear at the next takeover.

The small map shows straight dashes for paths until the first takeover after the queue is done. A trail up a peak can stray 5 km from its chord, so the map leaves it out until it is laid. With one worker the remaining footpaths take some 3 minutes on the G14 (252 × 0.69 = 174 s, and their tiles), in which a runner covers less than 2 km.

## Risks and fallbacks

| Risk                                                   | Fallback                                                                                                                                        |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| The takeover takes more than about 2 s                 | Take over only once the queue is done, then keep the tiles that no path touches                                                                 |
| Frames stutter while links are laid during a walk      | One tile a batch; else work only while the map is open                                                                                          |
| A phone runs short of memory                           | A smaller tile cache (192 tiles of 272 KB now, `build.ts:49`, `169`) and work only while the map is open; else paths before the start on phones |
| A free camera or a flying game outruns the laid ground | Paths are missing there until the next jump or map; the later flying game asks for nine tiles ahead of its course                               |
| The ledges of WP-2.124b cut the ground                 | Lay those trails with the roads, before the start                                                                                               |
| A late world differs from an eager one                 | The test below; until it passes, the stage does not merge                                                                                       |

Far denser footpaths, which `TODO.md:345` asks for, need more than this proposal. Twenty times today's 22 MB (`docs/decision-log.md:3546`) is some 440 MB, too much to finish and store as one record. They need a store with a bound and a map that does not list them all. The queue and the nine tiles would serve them, but a jump on a phone would then take 16 to 31 s, past the 12 s after which the walker is put down anyway (`apps/nornir/src/app/walkGround.ts:30`).

## Testing that late equals eager

The test lays one seed four ways: in today's order, in a shuffled order, and outward from two different starts, one of them with a stop and a resume through the store. It compares every array of the finished record and every trail byte for byte, except the clocks and tile counters (`alignments.ts:75`), which differ between runs already. Trails must be in it, with at least one pair whose box holds footpaths from several regions and one whose box holds another trail. A small version on invented ground runs in `npm test`; one with real tiles runs where there is a GPU driver.

Four controls show that the test can fail or cover what it does not see:

- With the old numbering put back, the roads' banks must differ.
- A trail laid before the footpaths in its box must differ.
- A partial set of links must never open as a complete world.
- Heights at 10,000 places on roads must agree with and without the paths.

A whole world is compared by fingerprint once per stage, both builds on one machine: the tiles that links are laid on come from a plain kernel and may differ in their last digits between GPUs (D-1010). Which tiles share a batch already varies with the workers' timing today, so that risk is low; one tile made alone and in a batch of eight settles it.

## Not established

- The G14's times and split at generator 42, and any time on a phone.
- What the scenes' 26.9 s consist of, and how much of it a takeover repeats.
- What the cached lookups and the shorter wait save today, since the water index has changed since they were timed.
- The effect of background work on frame time.
- How many trails lie within 20 km of a real start.
- The number of tiles and seconds a phone's GPU needs for the nine tiles.

## Questions for Niklas

1. **May footpaths and trails be laid nearest first, in place of D-582's eager build?** Recommended: yes. The world is the same, and the queue run to its end is still the one code path.
2. **Should WP-2.124a ship its trails on demand from the start?** Recommended: yes. Its plan already names late trails as the fallback if the opening grows by more than 90 s.
3. **May the map show straight dashes for footpaths not yet laid?** Recommended: yes; stage 5 depends on it. Trails up the peaks stay off the map until they are laid.
4. **Should the rest be laid while the player walks?** Recommended: on a computer yes, with one worker; on a phone only while the map is open, until a walk there has been measured.
5. **When may the road banks change once (stage 4)?** Recommended: in the package that lays the footpaths late, so that WP-2.124a stays reviewable. Worlds are then made anew once more.
6. **Should the map open before the roads are done?** Recommended: decide after stage 1's timings. It shortens the blank wait only.
7. **When are roads by region worth their packages?** Recommended: not yet. By these estimates a new world on the G14 still takes some 100 to 120 s to open after stage 5. Shorten the scenes first if stage 1 shows how, and take up the roads if the wait still bothers you then, or if a phone still fails among them.

## Decision

Accepted 2026-12-25 (Niklas: "Accept P-058 with your recommendations"). Questions 1 to 7 hold as D-1118 to D-1124. Stage 3 is part of WP-2.124a; stages 1, 2 and 4 are WP-2.174a and stage 5 is WP-2.174b. Stages 6 and 7 wait for stage 1's timings.
