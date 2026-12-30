# P-026: Landmarks and megastructures

Status: in build order
Date: 2026-11-30
Origin: Niklas, 2026-11-30 (the proposal on fantasy-scale bridges and works announced at WP-2.2c's sign-off); revised the same day after his review
Phase: 2 (natural landmarks), 3 (thresholds, the monument layer and kit, works in the history record), 4 (framing by the director, pilgrimages, domains), 8 (portal rings), 9 (works around the shards)

## Question

Wanderglobe is a world with magic, so its architecture may exceed what medieval builders could raise: colossi guarding a river gorge, fortresses that close a pass, bridges kilometers long, causeways, dams, fallen pillars and the other remains of empires. How does the game generate such works so that each one has a reason, stands where a traveller feels it matters, and reads from far away? Concretely:

1. A catalog of structures, by family and scale.
2. Placement rules: monuments mark thresholds (river gorges, mountain passes, harbor mouths, borders between realms), found through the road network and terrain analysis.
3. The link to the history record: which empire built each work, when, why, what happened after; and layers of decay, from ancient colossi half-buried in sand to recent war ruins to works still in use.
4. The pilgrimage pattern: a landmark on a peak visible from the valley, a winding stair with shrines, the climate shifting from a warm valley to snow.
5. Framing by the director: approach directions, first glimpses from zone hubs, visibility checks at long range.
6. Level-of-detail requirements for structures visible from 20 km.
7. Work packages for the build order.

## What the code has today

An audit of the generators on 2026-11-30, with counts measured for this proposal from the coarse pass on seeds 1983, 4 and 7 and, for the aligned roads, the whole-world figures of WP-2.2c (`docs/world-design.md`, step 10).

| Element                            | Where                                                                                        | What it gives a monument                                                                                                                                                                                                                               | Gap                                                                                                                                                                                                                 |
| ---------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Settlements                        | `src/world/graph/settlements.ts`                                                             | 448, 444 and 406 settlements (6 cities, 31–35 towns, 369–407 villages), placed by habitability and pulled toward river crossings and port sites; flags for port, river and coast                                                                       | Nothing outside urban extents; no fortifications or walls                                                                                                                                                           |
| Settlement plans                   | `src/world/settlements/`                                                                     | Planned on demand in a worker; `Landmark` records with size, height and name; `SiteAnchor` lets a caller ask a plan to realize its own complex                                                                                                         | `LandmarkKind` is still modern (TV tower, stadium, cooling tower) until WP-2.4 recasts it                                                                                                                           |
| Roads and routes                   | `src/world/graph/roads.ts`, `routes.ts`                                                      | Main and local roads with gravity-model traffic per polyline; named pass roads (a chain whose highest cell lies in a range and climbs 400 m above both ends; each range keeps its busiest: 7, 4 and 3 per world on 10, 9 and 6 ranges) and coast roads | The pass itself, the saddle where the road tops out, is not a stored fact; only one pass per range is named                                                                                                         |
| River bridges                      | `src/world/graph/bridges.ts`                                                                 | 72, 95 and 114 per world (15–29 stone; 2–12 with spans over 150 m), each with traffic and the **detour** if it falls: 55–78 have no way round within 400 km, 17–42 more a detour over 50 km                                                            | The detour already measures how much a crossing is a chokepoint; nothing reads it                                                                                                                                   |
| Crossing sites                     | `src/world/graph/crossings.ts`                                                               | 513–623 scored reaches per world; gorges score half "since an arch spans them"                                                                                                                                                                         | Gorges are not recognized as features                                                                                                                                                                               |
| Valley bridges, tunnels, causeways | `src/world/networks/alignment.ts`, `alignments.ts` (`STRUCTURE`, `archSites`, `causeways`)   | 132–306 stone or rope bridges over valleys (62–129 km per world, the longest 4.2–9.1 km); 83–221 carved tunnels (45–141 km, the longest 6.7–16.0 km); 181–300 km of causeway; names such as "the Kessar Arches"                                        | They live in the alignment record, outside the world graph, so `history` and `game` may not read them (rules 6 and 9); no one built them                                                                            |
| The bridge kit                     | `src/render/world/infra/bridgeKit.ts`, `bridgeLayer.ts` (WP-2.2d)                            | Stone arcades (over valleys in two or three tiers, like an aqueduct's), timber trestles and rope spans, as styles that place parts from model specs; one merged mesh per structure                                                                     | Drawn within 12 km and hidden above 15 km; tunnel portals wait for WP-2.2e                                                                                                                                          |
| Ports and straits                  | `src/world/graph/sites.ts`, `ocean.ts`                                                       | 39–61 port sites scored by shelter and depth, 28–47 port towns; straits narrower than 75 km on the shipping routes (0–1 per world)                                                                                                                     | No harbor-mouth geometry: the width and axis of a bay's entrance                                                                                                                                                    |
| Peaks and ranges                   | `src/world/geography/relief.ts`                                                              | 43–53 named peaks per world by prominence; ranges with a ridge line                                                                                                                                                                                    | Measured on the coarse grid without the landform gain: the highest summit the graph records is 1,024–1,250 m, against about 10 km on the eroded world. The graph cannot find a peak that rises 2 km over its valley |
| Natural wonders                    | `src/world/graph/wonders.ts`, `src/world/geography/wonders.ts`, `src/world/edits/wonders.ts` | 5–15 per world (8–11 on the three seeds) from twelve kinds, at most two of a kind, 120 km apart; tepuis, calderas, monoliths and blue holes are shaped by the tiles                                                                                    | Chosen by importance alone, with no context, no history and no check that anyone sees them (section 10)                                                                                                             |
| Landform props                     | `src/world/props.ts`, `src/data/models/prop-*.json`                                          | Karst towers, sandstone pillars and inselbergs on a 190 m lattice by rock, province and climate                                                                                                                                                        | One model per kind, varied only by scale and turn; scattered over whole provinces (section 10)                                                                                                                      |
| Zones                              | `src/world/zones.ts`                                                                         | 16–63 km regions whose boundaries settle on ridges, escarpments, coasts and rivers of 150 m³/s or more                                                                                                                                                 | Presentation data until phase 4 (D-044); "nothing that plans over the world reads zones"                                                                                                                            |
| Terrain edits                      | `src/world/edits/`                                                                           | Corridors, protected channels and pads (rectangles at an elevation with a blend margin)                                                                                                                                                                | Pads have no caller; no edit may raise the ground in a river channel, and only land is edited                                                                                                                       |
| Line of sight                      | `src/world/edits/lineOfSight.ts`                                                             | A 3D ray against the height function, 32 samples                                                                                                                                                                                                       | At 20 km a sample every 625 m skips narrow ridges                                                                                                                                                                   |
| Observer stations                  | `src/render/world/camera/observerStations.ts`                                                | Viewpoints over switchbacks and wonders (7 km out on the side with the lowest ground, 600 m up)                                                                                                                                                        | No notion of an approach or a first glimpse                                                                                                                                                                         |
| Drawing ranges                     | `src/render/world/infra/bridgeLayer.ts`, `structureLayer.ts`; `docs/visual-style.md`         | Buildings and bridges within 12 km (hidden above 15 km), props to 8 km, tree impostors planned for 1.2–4 km (WP-2.18); terrain to the horizon                                                                                                          | **Nothing built shows beyond 12 km.** The model budgets stop at 200 triangles for a building or a bridge-kit part                                                                                                   |
| History, director                  | `src/history/index.ts`, `src/game/index.ts`                                                  | Empty stubs; D-064 decides that landmarks are chosen from what exists and scored by visibility, with built landmarks "later through the graph and the edit system" (D-045); D-101 asks for a mountaintop fortress reached by thousands of steps        | No work has an author                                                                                                                                                                                               |

Three findings stand out.

**The world already builds megastructures and explains none of them.** WP-2.2c's rule turns every fill deeper than 25 m into a bridge of arches and every cut deeper than 30 m into a tunnel, so seed 4 carries a stone bridge 9.1 km long and a tunnel of 16 km. In a medieval world these would be the wonders of an age; here they are anonymous by-products of a road router, and they vanish at 12 km.

**Thresholds are half-measured.** The pieces exist (traffic per road, the detour per bridge, zone boundaries on ridges and rivers, gorge awareness in the crossing score, port shelter) but no stage joins them into a list of places where movement is funneled.

**Relief that matters lives on the eroded grid.** The graph's heights come from the coarse pass and understate local relief about tenfold. Gorges, passes and pilgrimage peaks must be measured where zones are segmented: on the eroded global grid in the worker's finish stage, through the height service.

## Options

**A. Who places the works.**

- _A1. The physical layer_, like the wonders. Cheap and deterministic, but a work with no builder breaks pillar 1 ("everything is generated, nothing feels random").
- _A2. The history simulation alone_, with the director only framing. Every work has a reason, but the director cannot give a zone without one the landmark its brief needs.
- _A3. Three stages._ The world finds **sites** (thresholds and summits, pure geography, unsteered); the history builds **works** at sites under its own logic of territory, wealth and motive; the director **frames** works and may commission a few more, each with a biography the historian (D-057) writes into the record.

**B. What a work is made of.**

- _B1. Terrain edits only_: massing as height-field edits. They show at every distance for free, but cannot hold an arch, an overhang or a statue.
- _B2. Models only_, like buildings.
- _B3. Both_: pads, plinths and terraces as edits where a work meets the ground; the built form as models with a far level of detail.

**C. How works show from far away.**

- _C1. Longer ranges for the existing layers._ Full meshes at 40 km cost triangles that cover two pixels.
- _C2. A monument layer_ with a level-of-detail chain down to a silhouette mesh, its far set resident.
- _C3. Octahedral impostors_, as WP-2.18 plans for trees. They suit many copies of a few kinds; works are few and unique, and a 9 km bridge does not fit an impostor's card.

**D. When works arrive.**

- _D1. Phase 3 and later_, with the history record.
- _D2. Phase 2 with a default history_, as dioramas arrive with a default brief (D-072), replaced in phase 3.
- _D3. Phase 3 and 4, with one phase-2 package_ that repairs the natural landmarks the world already shows.

## Recommendation

A3, B3, C2 and D3. The first draft recommended D2; Niklas's review ties every work to the historian and the director, so a default history would be built only to be thrown away, and phase 2 is long already. The sections below give the design; section 11 lists the packages.

### 1. Four rules

Each rule is testable on a generated world.

1. **Threshold rule.** Every work stands at a threshold, on a summit, or at a site the history record names (a battlefield, a capital, a shard). A test lists works and the site each one claims.
2. **Adoption rule.** A work prefers what the land offers: it carves an existing rock wall, crowns an existing summit, closes an existing lake, and claims the roads' existing bridges and tunnels. It never regenerates the physical world (rule 10, D-045), never raises ground inside a protected channel (rule 12), and edits the terrain only with pads and terraces under its footprint.
3. **Biography rule.** No work exists without a record: builder, date, purpose, events and present state. The record always knows why a work stands as it does; the player need not (section 6). A test checks that every placed work resolves to a record.
4. **Legibility rule.** A work meant to be seen from distance _d_ meets a measured size and contrast at _d_ (section 8). A headless render checks it.

Kevin Lynch's _The Image of the City_ (1960) gives the vocabulary. People navigate by five elements: **paths** (routes), **edges** (boundaries), **districts**, **nodes** (junctions) and **landmarks** (points seen from afar). Our thresholds are where a path crosses an edge; our pilgrim summits and colossi are Lynch's landmarks. Walt Disney called the tall object at the end of a street that pulls visitors forward a _weenie_; the castle at the end of Main Street is the classic one. A theme-park RPG needs weenies at every scale, and pillar 2 ("theme-park clarity") asks for exactly that.

### 2. Thresholds: a new fact in the world graph

**Definition.** A threshold is where a path crosses an edge. Paths are roads, navigable rivers and the shipping routes' port approaches; edges are ridges, escarpments, coasts, large rivers and, from phase 3, realm borders. The zone segmentation already draws boundaries on the same barriers, so its boundary classes are the edges to intersect. The pair of types names the threshold:

| Path ↓ / edge → | Ridge or range   | Escarpment or mountain front   | Large river         | Coast                  | Realm border (phase 3) |
| --------------- | ---------------- | ------------------------------ | ------------------- | ---------------------- | ---------------------- |
| **Road**        | pass             | valley mouth, escarpment stair | crossing (a bridge) | isthmus, causeway neck | border gate            |
| **River**       | gorge, water gap | falls, rapids at the front     | confluence          | river mouth            | border river           |
| **Sea lane**    | —                | —                              | —                   | harbor mouth, narrows  | sea border             |

**Measures.** Each candidate gets the facts a builder would weigh, all in SI units:

- _constriction_ `w`: the width of the gap (m): the valley floor at a pass, the water between the walls of a gorge, the entrance of a bay;
- _relief_ `h`: how high the walls stand over the floor (m), on the eroded grid;
- _flow_ `q`: the gravity-model traffic over the roads through it, the river's discharge, or the shipping routes using the port;
- _criticality_ `c`: the detour if the threshold were closed, divided by the way through (the bridge list already computes it for river crossings; the same Dijkstra serves passes);
- _contrast_ `k`: how much the two sides differ (biome group, province, zone; later realm).

Importance is a product of normalized terms, `I = q̂ · ĉ · (1 − ŵ) · ĥ · k̂`, so a threshold must be used, hard to avoid, narrow, deep and between different lands to rank high. The weights are tuning values in a table.

**The record.** `WorldGraph.thresholds`, struct-of-arrays like the other lists: kind, point, axis (the unit tangent of passage), width, relief, the two sides (zones today, realms later), the paths through it (road polylines, river feature, shipping route), flow, criticality and importance. Beside it, `WorldGraph.structures` lifts the main roads' valley bridges, tunnels and causeways out of the alignment record (span, height, arches, name), so that the history and the director can claim them (rule 9). Local roads align per zone on demand (D-069), so their structures join the zone tier's record instead.

**Where it runs.** Thresholds run after the global pass, in the worker's finish stage beside the zones, on the eroded grid through the height service; the structures list is filled when the alignment completes. No random numbers: thresholds describe the land and select nothing, so rule 10 holds. The stage bumps `GENERATOR_VERSION`.

**Summits.** Peaks are re-measured on the eroded grid: prominence over the valley within 10 km, summit and base temperature from the climate's Earth-like elevation, and the area that sees the summit (section 8). The graph's peak records keep their names and gain these fields.

### 3. One grammar, five scales

Works and dioramas are the same idea at different sizes: a bounded arrangement of parts around an anchor, from which a player reads what happened. P-016 defined three scales; works and domains add two above them. The diorama kind _(S, P, H, B, M, R)_ (site, parts, hooks, band, mood, relations; D-070) holds at every scale. A work kind adds three fields: _T_, the threshold kinds it may mark; _D_, its decay forms; and _V_, its visibility class.

| Scale      | Size       | Read from                              | Placed by                                              | Examples                                                                    |
| ---------- | ---------- | -------------------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------- |
| Vignette   | under 10 m | the path                               | a pure function of the cell                            | a wayside shrine, a stair station's tablet                                  |
| Diorama    | 10–60 m    | 100–500 m                              | the diorama maker                                      | a cottage, a last shelter, a camp round a cairn                             |
| Site       | 60–300 m   | 0.5–3 km                               | the diorama maker, sites chosen by the landmark placer | a ruined abbey, a villa with its gardens, a stone circle                    |
| **Work**   | 0.1–10 km  | 8–40 km                                | the history; framed by the landmark placer             | river colossi, a pass gate, a great bridge, a world tree                    |
| **Domain** | 10–60 km   | the map, and from every hill inside it | the history and the director, zone by zone             | a dragon's domain, a terraced valley, a great wall's length, a shard's land |

**Scales nest.** A domain holds works; a work holds sites and dioramas at its feet; a pilgrimage's stair holds its stations as vignettes and dioramas. The toll house between a colossus's feet is a diorama; so is the camp of bramble kin in the shade of a fallen head. The work gives the diorama its reason, and the diorama tells the work's story at walking distance. The two specialists split the labor along the same line: the landmark placer chooses and frames works (P-015), and the diorama maker (D-071) furnishes them, reading each work's record for its hooks.

### 4. The catalog

Scale follows the land, which is large. Valleys run a kilometer deep and peaks reach about 10 km, so a 90 m statue in a gorge 800 m deep would look like a figurine on a shelf. A work meant to read as colossal measures at least a quarter of the relief around it. Sizes below are tuning values; "major" works read at 20–40 km, "minor" ones at 2–8 km (section 8).

| Family                   | Kind                                                                       | Marks                                           | Size                                         | Adopts                                                                                                          | Visibility                     |
| ------------------------ | -------------------------------------------------------------------------- | ----------------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| **Guardians**            | River colossi, a pair facing the traveller                                 | gorge, water gap                                | 150–400 m tall                               | carved from the gorge walls                                                                                     | major                          |
|                          | Harbor colossus, or twin towers with a chain                               | harbor mouth, narrows                           | 120–250 m                                    | the headlands or moles                                                                                          | major                          |
|                          | Sentinel statue on a mountain front                                        | valley mouth                                    | 80–200 m                                     | a spur or tor                                                                                                   | major                          |
| **Gates and walls**      | Pass gate: a wall across the saddle with a gatehouse                       | pass                                            | wall 30–80 m, towers to 150 m, 0.5–5 km long | the saddle's ground                                                                                             | major                          |
|                          | Great wall along a range or across an isthmus, with forts at its crossings | ridge edge, isthmus, border                     | 10–30 m tall, 20–300 km long (a domain)      | the ridge line                                                                                                  | minor; its forts major         |
|                          | Mountain gate: a carved portal                                             | tunnel mouth, pass                              | 40–200 m                                     | the roads' tunnels (WP-2.2e's portals at monumental scale); behind it, a long tunnel may become a delve (P-021) | major                          |
| **Spans and waterworks** | Great bridge: arches, towers, a bridge with houses on it                   | crossing, gorge                                 | 0.5–9 km                                     | the roads' river and valley bridges                                                                             | major above 1 km               |
|                          | Causeway across marsh, tidal flat or lake                                  | isthmus, wetland                                | 2–20 km                                      | the roads' causeways                                                                                            | minor                          |
|                          | Aqueduct                                                                   | none: links mountains to a city in dry land     | 20–60 m tall, 10–60 km long                  | valley bridges where it crosses                                                                                 | minor                          |
|                          | Dam                                                                        | the outlet of a natural lake; a gorge, breached | 60–300 m tall                                | the lake's spill point; the channel passes through its sluice or breach                                         | major                          |
| **Strongholds**          | Great castle: a realm's seat, curtain walls kilometers round               | a city's rock or hill, a lake shore, a pass     | keep 100–250 m                               | a hill, rock or island beside a city                                                                            | major                          |
|                          | Crag citadel                                                               | spur over a crossing, pass or town              | keep 60–150 m above its rock                 | a prominent spur                                                                                                | major                          |
|                          | Beacon chain: towers in sight of each other                                | along a border or a road through mountains      | 20–40 m, every 5–20 km                       | summits and shoulders                                                                                           | minor; major at night          |
|                          | Harbor light                                                               | harbor mouth, headland                          | 60–150 m                                     | the headland                                                                                                    | major, and at night            |
| **Sacred**               | Summit sanctuary with its stair (section 7)                                | summit                                          | tower or hall to 60–150 m                    | a shoulder below the summit                                                                                     | major                          |
|                          | Pyramid field, temple mount                                                | a realm's node, often in dry land               | 50–250 m                                     | a terrace or plateau edge                                                                                       | major from 10–15 km on a plain |
|                          | Necropolis valley: tombs cut into the walls, sealed                        | valley near a capital                           | facades 20–80 m                              | the valley walls                                                                                                | minor                          |
|                          | Great stone circle with its ditch and avenue                               | chalk or limestone downs, plains                | 100–400 m across, stones to 15 m             | open grassland                                                                                                  | minor (a site)                 |
| **Marks and memorials**  | Hill figure cut through the turf to pale rock                              | a slope facing a valley or a road               | 50–300 m                                     | a slope of 15–30° on pale rock or soil                                                                          | major from across the valley   |
|                          | Victory column, obelisk, triumphal arch                                    | a main road at a border or a battlefield        | 30–120 m                                     | —                                                                                                               | minor                          |
| **Gardens and estates**  | Terraced hillsides                                                         | wet warm hills, dry-summer slopes near towns    | a valley side, 1–10 km (a domain)            | the slope, by a terrace edit                                                                                    | major as a pattern             |
|                          | Hanging gardens: a stepped palace of trees                                 | a city in dry land with an aqueduct             | 40–120 m                                     | a terrace or hill                                                                                               | major in a city                |
|                          | Villa: a rural estate with colonnades, baths and gardens                   | farmland within a day of a city, on a main road | 100–300 m (a site)                           | a gentle slope with a view                                                                                      | minor                          |
| **Living and arcane**    | World tree                                                                 | a forest's sacred center, a culture's origin    | 300–1,000 m                                  | the forest                                                                                                      | major, to 40 km and beyond     |
|                          | Broken citadel whose pieces float over a chasm                             | a gorge, a crater, a shard                      | fragments 20–200 m                           | the chasm                                                                                                       | major                          |
|                          | Portal ring, dormant                                                       | a summit, an island, a ruined capital           | 30–80 m                                      | —                                                                                                               | minor; restored in phase 8     |
| **Remains**              | Fallen colossus: head, hand and torso among dunes or trees                 | any guardian site, aged                         | parts 20–80 m                                | the earlier work                                                                                                | minor                          |
|                          | Fallen colonnade: rows of columns, some standing                           | a lost city's avenue                            | columns 15–40 m                              | the earlier work                                                                                                | minor                          |
|                          | Broken bridge: an arcade with a span missing                               | crossing, gorge                                 | as the bridge                                | a road's bridge (section 6)                                                                                     | major if long                  |

**Notes on the newer kinds.**

- _Hill figures_ are flat marks in the terrain shader, like roads beyond 3 km, so they edit nothing. Each figure is the builder's emblem from the history (invented, never copied), so the same beast cut above three valleys tells the player one realm held all three. A flat mark reads by foreshortening: its legibility uses the area projected toward the viewer, which is largest from across the valley and from a griffin's route (P-020).
- _Stone circles_ align their avenue with midsummer sunrise at their own latitude, computed from the world's calendar and axial tilt. A player who stands at the center at dawn on the right day sees the sun rise over the heel stone: discovery (pillar 4) with nothing but the world's own sky.
- _Terraced hillsides_ are a new analytic edit: within a mask, the height steps by a function of the unedited height, `h' = step(h)` with smoothed risers, pure in (direction, height) as rule 12 asks, and held below protected channels like every edit. They read from far as stripes that follow the contours.
- _World trees_ stand where a culture's history roots them and may be tied to a god's aspect (P-005). At 500 m and more they show over the curvature from 25 km on level ground and far beyond from hills; they need the monument layer's far levels as much as any stone work.
- _Floating ruins and portal rings_ are what magic adds: a citadel broken by the sundering whose pieces still hang in the air, and the dormant rings that phase 8's portals may reawaken.

**A dragon's domain** is the model of the domain scale. A great creature claims a zone: its lair is a work it took (a crag citadel or a mountain gate), the forest around it carries fire scars (the disturbance patches `docs/world-design.md` lists as planned), rock near the lair is fused to glass, and the dioramas inside it are burnt farmsteads and the last shelters of those who went up to fight. The domain sets the zone's mood for the set dresser (D-060) and its threat for the encounter designer (D-063); a god's aspect marks its land the same way (D-055). For remains, the tone rule leads to a dragon turned to stone, now a ridge with a head, rather than a skeleton (D-073).

**Two specs**, as they would read:

```yaml
kind: river-colossi
family: guardians
scale: work
marks: [gorge, water-gap]
site:
  relief: { min: 400 m } # walls over the water
  width: { max: 600 m } # water between the walls
  river: { discharge: { min: 150 m³/s } }
  walls: a shelf on each side at 0.2–0.5 of the relief, for a pad
parts:
  figure: { count: 2, carved-from: wall, height: 0.3–0.5 × relief, faces: downstream }
  hand: { raised, palm out, states: [intact, worn] } # the warning gesture
  pedestal: { on: pad, frieze: builder's emblem }
  stair: { optional, from: water, to: pedestal }
  feet: { dioramas: [toll-house, camp, shrine], optional } # furnished by the diorama maker
hooks:
  builder: { era: any, motive: [border, glory, faith] }
  event: { filter: [border-war, crossing, conquest], optional }
decay: { agents: [water, vegetation, frost], fallen: one figure into the river }
visibility: major # reads at 20 km from upstream and downstream
relations: [{ not-within: river-colossi, 150 km }]
```

```yaml
kind: beacon-chain
family: strongholds
scale: work
marks: [border, pass]
site:
  each tower: a summit or shoulder with line of sight to the next at 5–20 km
parts:
  tower: { model: beacon-tower, height: 20–40 m }
  brazier: { effect: signal-fire, states: [in-use] }
  stair: { footpath: to the nearest road }
hooks:
  builder: { motive: [border, warning] }
  event: { filter: [invasion, siege], optional } # the night the beacons were lit
decay: { agents: [frost, wind], ruined: towers without braziers }
visibility: minor by day, major at night
relations: [{ chain: intervisible, length: 4–15 towers }]
```

The beacon chain makes intervisibility a placement constraint: the history says the chain carried warning from the border to the capital, so every tower must see the next one through the height function.

### 5. Placement rules

1. **Candidates.** Thresholds and summits from the graph, ranked by importance; each kind's site predicate filters them, reading the landform, biome and surface layers and changing none (rule 13).
2. **Who builds where.** The history assigns works to polities (section 6); the director frames them and may commission more through the historian (section 8).
3. **Rarity keeps works memorable.** Major works stand at least 40 km apart, no zone holds more than one, and no world holds more than two of one guardian kind, as wonders keep at most two of a kind (D-016). Minor works keep 3–5 km apart, chains excepted.
4. **Counts per world** (tuning values):

| Class                   | Reads at                     | Per world                                            | Per zone                   |
| ----------------------- | ---------------------------- | ---------------------------------------------------- | -------------------------- |
| Major works             | 20–40 km                     | 40–100                                               | at most 1                  |
| Minor works             | 2–8 km                       | 300–800                                              | 0–3                        |
| Pilgrimages             | 20–40 km (the summit)        | 3–8, one per continent where a peak qualifies        | —                          |
| World trees             | 25–60 km                     | 1–3                                                  | —                          |
| Domains                 | the map                      | 2–6                                                  | one domain spans 1–4 zones |
| Adopted road structures | 8–30 km for the long bridges | all: today 130–310 valley bridges and 80–220 tunnels | —                          |

5. **Ground.** A work stands on pads (rule 12): one per footing, at the ground's mean height under it. Statues stand on shelves of the walls, never in a channel. A dam spans its channel the way a bridge does, and the water keeps its course through a sluice or a breach.
6. **No new hydrology.** A dam closes a lake the land already holds (a glacial trough lake, a basin at its spill level), so the history can say the dam raised the lake; the physical lake does not change. A dam in a gorge without a lake stands breached. Sea is never edited, so moles, breakwaters and harbor colossi are models that stand in shallow water.
7. **Chains and pairs.** Beacons, wall forts and aqueduct arcades are placed as chains under an intervisibility or continuity constraint; colossi come in pairs facing the same way.
8. **Determinism.** Thresholds use no randomness; the history draws from its own streams and the director from `rng(seed, "director").fork("landmarks")` (rule 5).

### 6. The link to the history record

**The work record.** Phase 3's history writes one record per work:

```
Work {
  id, kind, site            // a threshold, summit or recorded place
  builder                   // polity and culture: style, emblem, naming flavor
  begun, finished           // world years
  purpose                   // border, toll, defense, faith, glory, water, warning, memory
  events[]                  // { year, kind, polity }: siege, sack, earthquake, flood,
                            //   abandonment, reuse, restoration, corruption by a shard
  builtFrom?                // an earlier work whose stone it reused
  holder                    // who holds it now, or none
  state                     // intact | worn | damaged | ruined | fallen | buried
  name                      // from the builder's flavor (P-013), and later names
}
```

**When polities build.** A polity builds at a threshold inside its territory when it has the means (wealth and era) and a motive the threshold supplies: a border threshold invites walls, gates and colossi; a busy crossing invites a great bridge and a toll; a harbor mouth invites a light; a capital invites a great castle, temples, aqueducts and columns; a victory invites a memorial on the road home. The history thereby explains the work's existence, its style (the builder's culture) and its orientation (it faces the realm it guarded against).

**Decay follows the biography and the climate.** The state comes from the time since the work was last maintained, the climate's agent and the events, in a ladder: intact while held and maintained; worn after 50 years without care; damaged after 300; ruined after 1,500; fallen or buried beyond. A sack or an earthquake moves a work down the ladder at once. The climate sets the agent and its rate:

| Climate                             | Agent      | What the player sees                                                                         |
| ----------------------------------- | ---------- | -------------------------------------------------------------------------------------------- |
| Sand sea, rocky and red rock desert | sand       | burial rising with age, to 60% of the height: the colossus's head and shoulders above a dune |
| Rainforest, temperate forest        | vegetation | roots in the masonry, crowns on the walls, the canopy closing over the lower works           |
| Tundra, alpine, ice                 | frost      | split blocks, scree at the feet, snow caps and icicles on ledges                             |
| Coast                               | water      | footings in the surf, weed lines, a work standing in shallow sea where the coast is low      |
| Grassland, steppe, farmland         | soil       | mounds over fallen parts, stones taken for field walls, a hill figure grassing over          |

**Layers.** One site holds a stack of works ordered by era, so a single gorge can carry three ages at once. In seed 1983's Kessar gorge, for example, the record might read: _the Ostrani carved two colossi into the walls in year 210 to mark their northern border; in 655 the Vel crossed the river and toppled the western figure, whose head now lies in the shallows below the falls; in 1120 the free town of Brannholt built a toll gate between the feet of the eastern figure from the western figure's stone, and its keepers still collect the toll._ The relation `builtFrom` records the reuse; architectural historians call such reused stone _spolia_, and medieval builders took it from every ruin in reach. A player who reads the toll gate's frieze, then finds the head in the river, reads the history in the order the land shows it.

**Gaps make mysteries.** A broken work shows an absence, and an absence asks a question: a bridge with one span missing, a pedestal holding two feet and nothing above the knees, a wall that stops at a cliff, a stair that climbs to empty air, a gate standing alone with no wall on either side. The record always knows the answer; the player assembles it from what the dioramas around the work hold (a tablet, a letter, a keeper's tale), from quests, or not at all. Three rules keep the mystery fair:

1. **A gap never breaks a route.** The graph plans over the roads, so a broken bridge stands beside the crossing the road now uses (a ford downstream, a later bridge), or its gap is closed by a humbler span of a later age: a stone arcade with one arch gone and a rope span or timber trestle across the hole. The bridge kit of WP-2.2d already has all three styles, and one structure carrying two eras reads as history at a glance.
2. **Every gap has a cause in the record**: a sack, an earthquake, a flood, a dragon, the sundering itself.
3. **The director leaves some unexplained.** A share of broken works (a tuning value, about a third) carries no quest about its cause, so not every question comes with an errand; the answer waits in the lore for those who look.

### 7. The pilgrimage

A **pilgrimage** is a composite work: a base shrine at a village, a stair with stations, and a sanctuary below a summit, with a sign that carries far. Skyrim's 7,000 Steps from Ivarstead to High Hrothgar is the reference: etched tablets mark the way, the trees thin, snow begins, and the monastery that was a pale shape from the valley grows into a building.

**Selection**, on the eroded grid:

- prominence of at least 1,500 m over the base within 10 km;
- a summit mean temperature of −3 °C or less and a base of 8 °C or more: with the climate's lapse rate of 6.5 K per km of Earth-like elevation, a climb of 1.5–2.5 km crosses 10–16 K, from deciduous forest or grassland through conifers and alpine meadow to snow;
- a settlement on a road within 3 km of the base, and the summit visible from it and from its zone's hub;
- a score that rewards the number of biome bands crossed, the prominence and the area that sees the summit.

**The stair.** A footpath (WP-2.6) whose stretches steeper than 25% become stone steps, as D-101 asks. At a rise of 0.18 m per step, a climb of 1,800 m takes about 10,000 steps. Stations stand every 150–200 m of climb (8–12 in all) at turns with a view: a shrine, a tablet, a cairn, a rest house; each is a vignette or diorama (section 3) and a quest hook. The stations sit at the stair's reveal points (section 8), where the sanctuary shows from below and the valley from above.

**The sanctuary.** On a shoulder or col below the summit, on a pad, so the summit keeps its own shape; a hall and a tower of 60–150 m. Because a 60 m hall spans under 4 px at 20 km, the sanctuary also carries a sign that reads farther: a plume from a sacred fire (the effects system never draws a puff under a pixel, so a plume stays a line at 30 km) and a lit beacon at night. The weather does the rest: the climate already brings snow and cloud to the summit.

### 8. Framing by the director

**The geometry of seeing on this planet.** Three figures govern every long-range check on a 500 km planet, drawn with the chase camera's 50° vertical field of view at 1080 lines:

- _Pixels._ The camera resolves 1,158 px per radian, so at 20 km one pixel spans 17 m, and a work 8 px tall must stand about 140 m (210 m at 30 km).
- _Horizon._ From height _h_ the horizon lies at √(2Rh) = 1,000 √*h* m. From an eye 1.7 m over level ground it is 1.3 km away; a work is visible at distance _d_ only if 1,000 (√h_eye + √h_work) ≥ _d_. Over a plain, a work must stand 350 m tall to show at 20 km.
- _Curvature._ The ground falls away by d² / 2R: 100 m at 10 km, 400 m at 20 km, 1,600 m at 40 km.

The consequence is a design rule: on this small world, a far landmark stands high or is seen from high ground. Summits, crags, gorge walls and passes qualify; a colossus on a flat plain does not, whatever its size.

**Measures.** For a work _W_ and a point _x_ on a route, with _d_ the distance and _α_ the visible angular height above the terrain's horizon line:

- legibility `L(x) = α · 1158 · C(d) · S · F`, in effective pixels, where `C(d)` is the contrast left after the aerial perspective's haze, `S` is 1.5 when the work stands against the sky and 1 against terrain, and `F` is 1 when the work lies within 30° of the direction of travel, falling to 0 at 60° (the chase camera looks forward); a flat mark such as a hill figure uses its projected area in place of _α_;
- the **reveal point** of a route: the first point, in the direction of travel, where `L ≥ 8`;
- the **approach rhythm**: the sequence of intervals in which _W_ is visible. Gordon Cullen's _Townscape_ (1961) calls this serial vision, and Christopher Alexander's _A Pattern Language_ (1977) names a related pattern, the Zen View (134): a view shown only through an opening, so it stays strong. An approach scores well with two to four reveals of growing size, and poorly when the work is visible for the last 10 km without a break or hidden until the last kilometer;
- **gate alignment** for threshold works: the route passes through the threshold's axis within 20°, so the traveller goes between the colossi or under the gate (Alexander's Main Gateways, 53);
- **hub glimpse**: whether a zone hub's square sees any landmark, natural or built, with `L ≥ 8`. The design asks this of the start zone in Section 8 ("a dramatic landmark visible on the horizon").

**Computing visibility.** Each major work gets a viewshed once: a radial sweep over the height service (720 rays, samples every 100 m to 40 km, about 290,000 lookups per work, a few seconds per world in a worker), stored as visible intervals per ray. The global grid's 1.5 km cells round off narrow ridges, so the sweep is optimistic; the director confirms each chosen reveal point with a ray through the level-6 tiles (48 m), as the alignment reads tiles for its routes. `lineOfSight` gains a sample spacing (100 m) in place of its fixed 32 samples. The rays run in 3D, so curvature is included.

**What the director may do** (D-045: bounded, deterministic, never a regeneration):

1. Feature works: the zone brief's key landmarks (P-007) list them, and the quest writer, the diorama maker and the naming specialist read them there.
2. Orient a work within what its record allows: colossi face the approach they guarded.
3. Size a work within its kind's range so that its reveal from the hub meets `L ≥ 8`. The record fixes the kind and the era; the dimensions are the director's.
4. Mark the best reveal point with a viewpoint vignette (a bench, a shrine, a cairn) and a footpath spur, and add an observer station for the free camera and the tools.
5. Clear the sightline: thin trees along the ray within 300 m of the viewpoint (a set-dresser lever, D-060).
6. Commission a work where a zone lacks any landmark, through the historian, who writes a biography consistent with the record (rule 3).
7. Choose which broken works keep their mystery (section 6).

The target: at least 80% of zone hubs glimpse a landmark at `L ≥ 8`, and the start zone always does. Mountains do most of this work. A major work on a 300 m bluff shows to about 19 km over level ground, which covers less than one zone, so built works fill the gaps where no peak shows.

### 9. Level of detail for works seen from 20 km

Requirements for the monument layer, each checkable in a render or a benchmark:

1. **Reach.** Major works draw to 40 km, where the haze still lets ridges read as silhouettes (`docs/visual-style.md`, aerial perspective), world trees to 60 km; minor works to 8–12 km; lit beacons and windows as emissive points to 60 km at night.
2. **A chain of levels.** L0, the full kit, within 1.5 km; L1, a merged and simplified mesh, to 8 km; L2, a silhouette mesh, to 40 km. A level switches when its geometric error falls under 1 px, and the switch cross-fades over a tenth of the band by the ordered dither the effects already use. The benchmark's pop check finds no jump along an approach path.
3. **Silhouettes are kept.** L2 never draws thinner than L0's outline at the switch distance, and it keeps an opening while the opening spans at least 2 px: a bridge's 25 m arches stay open to about 14 km and close beyond.
4. **Budgets.** A new model class, `monument`: L0 2,000–20,000 triangles merged per work (as bridges merge per structure), L1 300–2,000, L2 50–300. The far set holds at most 60 works in view: under 20,000 triangles in one draw call from one shared buffer.
5. **Ground fit at distance.** At 20 km a terrain facet spans about 700 m (40 px), so the drawn ground may lie tens of meters from the height function. Each work carries a plinth or skirt that reaches below the drawn ground by the terrain's error bound at the coarsest level it is drawn on (the quadtree knows it: 5% of the level's spacing), and its pads keep every tile level in agreement near the work.
6. **Haze and light.** Works take the terrain's aerial perspective and sun. The ink outline fades with the haze's contrast, so a far silhouette softens into the distance and keeps no black line against a pale horizon.
7. **Placement and culling.** A float64 origin per work, placed camera-relative (rule 4); the tiles' horizon test, and later the horizon map of WP-2.19, culls works under the ridges.
8. **Residency.** L2 of every major work within 60 km stays resident (a few hundred kilobytes per world); L0 and L1 are built in a worker as the camera nears, as the bridge layer builds its meshes today.
9. **Long works in pieces.** Bridges, walls and aqueducts split into pieces of at most 1.2 km, as the bridge kit already does, each with its own levels.
10. **Shadows.** L0 and L1 cast shadows; L2 does not.
11. **The map.** Part II draws a glyph per work in the Region band and major works in the Continent band; map discovery (phase 8) later hides works the player has not seen.
12. **Places.** Every work and named natural landmark joins the sightseeing list of places (D-104), so the player can jump the camera to it or start a walk from it, and the tools can frame it.

A tool closes the loop. `VIEWS=reveal` in `tools/render.preview.ts` renders each featured work from its reveal point at 1920 × 1080 with an id pass, and reports the work's height in pixels; the check passes when every major work spans at least 8 px. A new benchmark path, _approach_, walks 30 km toward a colossus pair and records the pop check and the frame time.

### 10. Natural landmarks: fewer, varied, in place

Niklas finds the natural wonders a little silly: too frequent, the pillars all alike, out of place. The diagnosis below comes from the code; this proposal did not render them.

**What makes them feel random.**

- _Props are scattered by rock type, not grouped by cause._ `src/world/props.ts` gives every 190 m cell a chance by rock and climate: on any limestone 3% (about one tower per 1.2 km², including temperate farmland), on dry layered sandstone 5% (one pillar per 0.7 km²), on wet warm limestone 30% (about 8 per km²). Wherever a rock type runs, its props run with it, over whole provinces, so they are frequent where the player walks, while the wonders (5–15 per world, about one per 100,000 km² of land) are rare.
- _Each kind is one model._ A karst tower, a pillar and an inselberg each have one spec and one far model, varied only by a uniform scale (0.6–1.8) and a turn, so every pillar on a world is the same pillar.
- _No context._ A tower of up to 270 m stands on level farmland with no foothill, scree or broken ground around it, at a height unrelated to the relief nearby; nothing in the world explains it.
- _Wonders are chosen by importance alone_, with no check that anyone sees them from a road or a hub, and no story. Of the twelve kinds, some (rainbow mineral hills, a blue hole, a basalt causeway) are Earth curiosities that may read as gimmicks once heightened; which ones do is a judgment for renders.

**Recommendation.**

1. **Fields, not scatter.** Props stand only in a few named fields per world (3–10: a stone forest, a karst valley, a pillar canyon), each grown from its province by a low-frequency mask so it has an edge, a dense core and a few outliers within 2 km. Outside the fields, none. Each field becomes a named feature in the graph and a natural landmark the director frames like a work.
2. **Relief first.** A field forms where the eroded ground is already broken (a dissected plateau edge, a karst valley, a canyon), and a prop's height follows the relief within 2 km (at most about 0.6 of it), so a tower rises out of a landscape that explains it; each prop gets a talus skirt and vegetation at its foot.
3. **Variety by generator.** Each kind becomes a small generator in place of one spec: per-instance height, girth, taper, lean, benches or tiers, cap shape, and clusters of two to four merged into a massif, from the cell's hash, with the lithology colors `docs/visual-style.md` already plans; four to six base forms per kind, each identifiable in the silhouette test.
4. **Fewer wonders, each in place.** Three to eight per world, each passing the legibility rule from a road or a hub, each available to the history to adopt (a temple on a tepui, a sanctuary on a caldera's rim, a world tree's grove). A review sheet renders every wonder kind on three seeds from its observer station, and Niklas marks each kind keep, rework or drop.

### 11. Work packages

**Phase 2.** One package, for what the world shows today:

- **WP-2.38 Natural landmarks: fewer, varied, in place** (after WP-2.17, local variation; D-130). Prop fields as named features; heights by relief; talus and vegetation at the foot; a generator per prop kind with four to six base forms; three to eight wonders with a legibility check; the review sheet of wonder kinds. Bumps `GENERATOR_VERSION`. _Done when:_ no prop stands outside a field on five seeds; the silhouette test tells the base forms of each kind apart; Niklas has marked every wonder kind on the review sheet and the drops are gone.

**Phase 3**, the history simulation, which already owns "wars and ruins". Four packages, in this order:

1. _Thresholds and structures in the graph._ Passes, gorges, valley mouths, harbor mouths, narrows, crossings and isthmuses detected on the eroded grid in the finish stage; summits re-measured; `WorldGraph.thresholds` and `WorldGraph.structures`; `tools/thresholds.preview.ts` with counts per kind and a map mode (`MODES=thresholds`). _Done when:_ on five seeds every named pass road has a pass at its summit, the map overlay holds up to inspection, and `tests/layering.test.ts` shows `history` may read both lists.
2. _The monument layer._ The `monument` model class, the L0–L2 chain with silhouette simplification, skirts, haze-faded outlines, dithered switches and the resident far set; the long valley bridges drawn through it to 40 km; `VIEWS=reveal` and the _approach_ benchmark path. _Done when:_ a 4 km valley bridge and a 200 m test figure on a ridge read at 20 and 30 km in renders, the pop check passes on _approach_, and the frame time holds the quality governor's target with 60 works in view.
3. _The monument kit._ Eight kinds first: river colossi, pass gate and wall, great castle, beacon chain, harbor light, summit sanctuary with stair stations, hill figure, fallen colonnade; each in the states of the decay ladder with the climate's agents, and the broken bridge as a stone arcade patched with a rope or timber span. _Done when:_ the silhouette test identifies each kind in each state, each L2 reads as its kind at 20 km, and no state shows a body.
4. _Works in the history record._ Polities build at thresholds by motive and means; events, reuse, decay and gaps with causes; names from the builder's flavor; works placed in the world from the record. _Done when:_ every work resolves to a record, the same seed gives the same record, a tool prints a work's biography, and renders show three gorges, three passes and two harbors on three seeds with works of different eras.

**Phase 4**, the director. _The landmark placer frames works_: viewsheds, reveal points, approach rhythm, hub glimpses, orientation and size, viewpoints and sightlines, commissions through the historian, mysteries kept; key landmarks in the zone brief (P-007, P-015); the diorama maker furnishes works' feet. _Pilgrimages_ with their stairs (WP-2.6) and stations (WP-2.7). _Domains_, a dragon's first. _Done when:_ at least 80% of zone hubs glimpse a landmark at `L ≥ 8` on five seeds, the start zone always does, the reveal renders pass for every featured work, and each world holds three to eight pilgrimages.

**Phase 8.** Dormant portal rings that the portal network may reawaken.

**Phase 9.** Works around the shards: wardens' fortresses, sealed gates, works corrupted by an aspect's land (D-055).

## References

- C. Alexander, S. Ishikawa and M. Silverstein, _A Pattern Language_, 1977: patterns 53 (Main Gateways) and 134 (Zen View).
- G. Cullen, _Townscape_, 1961: serial vision.
- K. Lynch, _The Image of the City_, 1960: paths, edges, districts, nodes and landmarks.
- Reference games and fiction for the look: the Argonath of _The Lord of the Rings_; Thandol Span, the Greymane Wall and the world trees of _World of Warcraft_; the villas of _Dark Age of Camelot_; the 7,000 Steps and High Hrothgar of _Skyrim_.

## Decision

2026-11-30, Niklas, on the first draft: agrees with the proposal and its recommendations. Works tie into the historian and the director. Broken works add mystery: a gap in a bridge, a fallen colossus. Works should work with dioramas, at a grander scale. More kinds: hill figures cut in chalk, stone circles, pyramids, great castles, great walls, terraced gardens, gigantic trees, villas, a dragon's domain. The natural wonders look out of place: too frequent, the pillars all alike. The timing is left to the recommendation, including pushing the work later.

Recorded as D-123 to D-129 in `docs/decision-log.md`. The same day, Niklas approved section 10 and WP-2.38 after WP-2.17 (D-130).

## Added 2026-12-30: points of interest

Niklas, at the sign-off of WP-3.12: "We should maybe think about some of this being used for adding points of interest like a huge castle or fortress later. Not now, but remember that the historian may want this for dungeons and castles and magical domes and mage towers, etc." (D-1481)

The catalog has the castles and fortresses. Dungeons, magical domes and mage towers are new to it; the record's halls, caves and shards are the likely reasons for them. Since this proposal was written, two packages have built machinery such places can use:

- **Named places** (WP-3.8, `Site`): the history names a place, and the world lays it on good ground near there as the player comes near, with earthworks, stones and collision, the same on every visit. It suits works that are few and each have a story.
- **Places without number** (WP-3.12, `SiteField`): a lattice over the globe draws them near the player from the history's counts. It suits lesser things, such as a hermit's tower or a robbers' den.

Both build from walls, standing stones, boulders and earth, and draw stones only to 2.5 km. A castle also needs a kit of its own, rooms to enter, and the monument layer of section 9 to be seen from afar.
