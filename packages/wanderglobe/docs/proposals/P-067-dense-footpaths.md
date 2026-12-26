# P-067: Footpaths that crisscross the land

Status: in build order (accepted 2026-12-25, D-1220 to D-1225; WP-2.191 to WP-2.194)
Date: 2026-12-25
Origin: Niklas, 2026-12-17, at WP-2.112's handover (footpaths far denser than today's, without long waits at generation); again on 2026-12-25: "Should we not have more trails than roads in the end? Game trails and footpaths, etc?"
Phase: 2

Code paths are under `packages/wanderglobe/src/`. "Here" means the cloud machine, one core. Nothing was run for this proposal: counts come from earlier measurements, and every estimate shows its arithmetic.

## Question

How does the world get a dense net of small paths, each leading somewhere, when the wait before play may not grow and the same seed must give the same paths in whatever order a player explores?

## What the code has today

Seed 1983 has 942,470 km² of land, 147,032 km² of it habitable (`tools/density.preview.ts`).

| Kind                      | Links  | Length      | On the ground              |
| ------------------------- | ------ | ----------- | -------------------------- |
| Main and local roads      | 875    | 20,023 km   | yes                        |
| Tracks                    | 13,704 | 54,795 km   | no, only a dash on the map |
| Footpaths and game trails | 6,814  | 22,649 km   | yes                        |
| Trails up named peaks     | 47     | some 500 km | WP-2.124a                  |

**The tracks are the largest gap.** Each links a hamlet or small village to the network (D-140). They were left as straight lines in the graph until the zone tier could align them near the player (WP-2.5, not built). A player who reaches a hamlet therefore finds no way in, although a town already gives such a track a gate (`world/settlements/fromGraph.ts:268`).

**Footpaths fall short of their targets.** P-016 set densities by landscape. Footpaths reach about a twentieth of theirs in the settled lowlands, game trails about a fifteenth in the hills (`world-design.md`, "Footpaths and game trails"). The topology sits on the coarse grid, whose cells are 6 km wide, so nothing finer can come from it.

**Building everything before the start has reached its limit.** The 6,814 links cost about 252 core-seconds here and 22 MB (D-582). Twenty times as many would take over an hour of one core and 440 MB. WP-2.124a has since built most of what late laying needs: a queue, storage per trail, and a view that takes new lines in about 30 ms here.

**A path is only visible nearby.** Its mark fades out between 1.4 and 3 m of ground per pixel (`PATH_FADE`, `render/world/infra/roadShading.ts:155`). At the 1,158 pixels per radian of a 1080-line screen (`graph/interest.ts`) that is at most 3.5 km away, and 5.8 km at 1800 lines. Anything laid beyond 6 km can join the view unseen, with no cut and no covered screen.

## Options

**(a) More links in the graph.** The rules of `graph/paths.ts` run on a finer grid. All paths exist before the start, at the cost above.

**(b) A texture of paths.** Noise paints path-like streaks near the player. It is almost free, but the streaks lead nowhere, and a player who follows one learns not to follow the next.

**(c) A net per cell, laid near the player.** The land is divided into fixed cells. Each cell's paths are computed from that cell alone, when the player comes near, and dropped when the player is gone.

**(d) Paths worn by simulated walkers.** Every trip wears the ground a little. The result would look right and explain itself. It needs the population of phase 3.

## Recommendation

Draw the tracks first, then build (c). Keep (d) for phase 3, which can replace the weights in (c) with real traffic.

### 1. The tracks on the ground

Tracks join WP-2.174b's queue as links of a class of their own: a cart's width, two worn ruts with grass between them, bending with the land. They lie on the ground as footpaths do and cut nothing. A real cart track would be graded a little (D-495 allows 4 m of cut), but a late edit to the ground would drag in terrain tiles, town plans and road banks, which is the expensive last stage of P-058. Steep tracks get bends instead. They ford small streams and cross wider water on the existing footbridge kit.

Taken as if all of it lay on habitable land, the tracks add 0.37 km of path per km² to today's 0.21 km of roads and footpaths there. This single step nearly triples what a walker meets in farming country. At a footpath's 12.9 ms a kilometer, the 40 km circle round a start costs at most 24 core-seconds here (5,027 km² × 0.37 × 12.9 ms). That is about 2 s for the G14's eight workers and 8 s for a phone's two, taken at the G14's speed as in P-058.

### 2. The cell and its gates

The cell is a level-6 tile, 12.3 km wide, the unit in which ground heights already arrive. What makes cells independent of each other is the **gate**: a point on the edge between two cells where paths may cross. Gates are chosen from the heights along that edge and from nothing else, so both neighbors find the same ones without asking each other. They sit where people would cross: the low point of a ridge, the bank of a stream, the flat side of a valley.

Inside a cell the paths join its **ends**, which are its gates and its destinations. First comes the topology: neighbors are linked, and a link is dropped when the way over existing lines is less than about half again as long. The lines are then laid in a fixed order, longest first. Each prefers ground that a road, a track, a footpath or an earlier line of its own cell already uses. Paths therefore merge and branch as worn paths do, rather than running side by side.

A cell reads the graph's roads, tracks and footpaths, never another cell. Any order of visits gives the same net, any cell can be dropped and made again, and a million square kilometers cost nothing until someone walks there. The trails up the peaks do not read cells, so WP-2.124a's lines stay as they are.

### 3. Where the paths lead

D-581 holds: a path to nothing is worse than no path. The world already contains enough to walk to, and none of it needs phase 3:

- **People's places:** settlements, mills, field corners, fords and bridges, landings on lakes and coves.
- **The land's own:** the foot of a waterfall (`water/falls.ts`), a copse, a wonder, the unnamed top of a hill, the lowest saddle between two valleys.
- **Views:** points from which a landmark, a town or the sea comes into sight.
- **Animals' places:** lake shores, stream confluences, clearings and the saddles above them, for the game trails.

The interest metric already detects rises, hollows, copses, clearings, forest edges and shores from the ground (`graph/interest.ts`). Saddles and viewpoints need detectors of their own.

Springs, shrines, farmsteads and dens still come with phase 3 or the zone tier. When they exist, they enter as more destinations under the same rules.

### 4. How dense

P-016's targets for all classes together stay. The cells fill what is missing after the tracks:

| Landscape               | All classes, P-016 | After the tracks     | From the cells |
| ----------------------- | ------------------ | -------------------- | -------------- |
| Settled lowland         | 1.0 km per km²     | about 0.6            | 0.4 or so      |
| Forest and hills        | 0.8                | 0.1 to 0.2, my guess | 0.6 to 0.7     |
| High mountains, deserts | 0.15               | nearly nothing       | 0.1            |

England has about 1.4 km of public path per km². We stay below that. Empty country keeps its effect: in a desert of 0.1 km per km², one faint trail toward a notch in the hills says more than a net would.

The figures vary round these means by place. Paths gather near villages and thin out within an hour's walk, and a cell whose land holds few destinations simply gets few paths.

### 5. What it looks like

Width and wear follow use, estimated from what a path connects: a lane between two hamlets is broad and bare, a way to a hilltop is a hand's breadth of flattened grass. Game trails are the faintest and break off on hard ground. In farmland the paths follow the edges of the fields and cross walls and hedges at stiles, which the wall kit has. Fields never move for a cell's path; otherwise a late path would redraw the fields round it.

Small cairns at forks on bare rock are possible with the existing kit and would help a player choose. I would add them only if forks turn out to be confusing in play.

### 6. Cost

A cell in the hills holds about 105 km of new path (150 km² × 0.7). At the measured 10 to 13 ms a kilometer that is up to 1.4 core-seconds here, about 1 s on one G14 worker. Finding gates and destinations comes on top and is not known.

| Step                                         | Estimate                                                          |
| -------------------------------------------- | ----------------------------------------------------------------- |
| Cells shown, those within 6 km of the player | at most 4                                                         |
| Cells laid ahead, to 10 km                   | at most 9; one worker needs about 9 s for all nine on the G14     |
| Time to get from 10 km to 6 km of a cell     | 7 minutes running at 9 m/s, 67 s in the air at 60 m/s             |
| Memory on the GPU, nine cells                | about 1 MB: 9 × 105 km × 35 points × 32 bytes                     |
| Stored on disk                               | nothing at first; a cell is quicker to make again than most tiles |

Four gates must hold on the G14 before the package is handed over: at most 0.5 ms more GPU time in the ground pass, no main-thread step over 4 ms when a cell arrives, no visible arrival, and no more than 10 MB in all. A phone lays only the cells it shows.

## The packages

| Package      | What it does                                                                                                                                                  | Done when                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **WP-2.191** | The tracks to hamlets and small villages on the ground: class, look, fords and footbridges, entry into the settlement                                         | Every hamlet with a track in the graph can be walked to on it; late equals eager, byte for byte |
| **WP-2.192** | The cell: gates, destinations, topology and lines, drawn as plans on relief for one cell each of farmland, forested hills, mountains and desert; no rendering | Niklas likes the four plans; two orders of visits give the same bytes; paths meet at every gate |
| **WP-2.193** | The cells in the world: laid ahead, joining unseen, wear by use, stiles, thinned trees and cover                                                              | The four gates of section 6 hold; frames from a village, a hill and a pass                      |
| **WP-2.194** | Game trails and mountain passes as cell destinations, faint marks, cairns if wanted                                                                           | The hills reach their density; a trail followed from water reaches a saddle or a clearing       |

The plans come before the pictures on purpose. A net that looks wrong from above cannot be rescued by shading, and a plan takes seconds to draw where a frame takes minutes.

## Risks and fallbacks

| Risk                                                                       | Fallback                                                                                    |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| The nets look like graph drawings, too even                                | Fewer links and more merging; weights from settlement size                                  |
| Lines bend oddly where they pass a gate                                    | Give each gate a direction across the edge as well as a point                               |
| Many lines on one spot slow the ground shading                             | Cap the segments per grid square; lower the density in farmland first                       |
| A path climbs what the player cannot                                       | Hold steep cells to the walkability field, as the peak trails are; mark or drop the rest    |
| Different GPUs give heights that differ in the last digit, so a gate moves | Choose gates on heights rounded to a decimeter; take the exact kernel if that is not enough |
| Paths make the wilderness feel tame                                        | Lower the hills' figure; the density is one table                                           |

## Not established

- The density in forest and hills today, and how much of the tracks' length lies outside habitable land.
- What gates, destinations and views cost to find per cell.
- The cost in the ground pass of many more lines near the camera.
- How often a cell's path is too steep for the player when only the router's grade holds it.

## Questions for Niklas

1. **May the tracks lie on the ground without earthworks?** (D-1220) Recommended: yes. They can then be laid late like footpaths; D-495's cuts for tracks are dropped.
2. **Should the dense net be made per cell near the player and kept out of the world graph?** (D-1221) Recommended: yes. The graph keeps everything that quests, trade and history plan with. The game asks for nearby paths through the world queries, and no challenge depends on one.
3. **Are P-016's densities still the target?** (D-1222) Recommended: yes, judged on WP-2.192's four plans and changed there.
4. **May paths lead to unnamed places of the land, such as a view, a hilltop, a saddle or a waterfall?** (D-1223) Recommended: yes. D-581 waits only for places that do not exist yet.
5. **Should the map show the dense net?** (D-1224) Recommended: no on the globe's map, where it would be gray noise. The small map shows the paths near the player.
6. **When?** (D-1225) Recommended: WP-2.191 right after WP-2.174b, whose queue it uses; WP-2.192 to WP-2.194 after WP-2.124b and WP-2.168. The trails and mesa country stay first.

## Decision

Accepted 2026-12-25 (Niklas: "Accept P-067 with your recommendations"). Questions 1 to 6 hold as D-1220 to D-1225. The packages are WP-2.191, after WP-2.174b, and WP-2.192 to WP-2.194, after WP-2.168.
