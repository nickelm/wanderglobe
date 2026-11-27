# P-016: Small-scale structure: a route hierarchy, denser settlements and micro-dioramas

Status: open
Date: 2026-11-27
Origin: Niklas, 2026-11-27 (settlements and roads too sparse; railways out; paths and trails to small authored-feeling scenes)
Phase: 2 (routes, settlements, paths, the diorama grammar), 4 (placement by brief and history), 5 (encounters), 6 (quests)

## Question

The world is well formed at the scale of continents, ranges and rivers, and nearly empty at the scale a walking player sees. How does Wanderglobe fill the space between towns with structure that rewards walking: more settlements, a hierarchy of routes from main roads down to game trails, and many small scenes (a cottage in the woods, a cave, a shelter with someone's last belongings, a monster camp around a cairn) that the paths lead to? Concretely:

1. Which route classes exist, what each connects, and how the small ones wind along the terrain.
2. How dense settlements and routes should be.
3. A grammar for micro-dioramas: site requirements, parts, story hooks, level band.
4. How the director places dioramas from a zone brief and the history record.
5. A target density per square kilometer.
6. How dioramas generate quests.
7. The removal of railways (D-043 already decides it; this proposal schedules it first).

## What the code has today

**Measured density.** The coarse pass (`src/world/coarsePass.ts`) on three seeds, at today's radius and at the decided one (D-042; relief scale left at today's value):

| Seed | Radius   | Land (km²) | Settlements | of which "villages" | Road polylines | Road length | km road per km² land | km² land per settlement |
| ---- | -------- | ---------- | ----------- | ------------------- | -------------- | ----------- | -------------------- | ----------------------- |
| 1983 | 1,000 km | 3,784,000  | 1,791       | 1,641               | 2,673          | 65,500 km   | 0.017                | 2,110                   |
| 4    | 1,000 km | 3,760,000  | 1,764       | 1,616               | 2,619          | 63,100 km   | 0.017                | 2,130                   |
| 7    | 1,000 km | 3,812,000  | 1,714       | 1,568               | 2,604          | 61,700 km   | 0.016                | 2,220                   |
| 1983 | 500 km   | 941,000    | 340         | 312                 | 467            | 14,100 km   | 0.015                | 2,770                   |
| 4    | 500 km   | 935,000    | 338         | 313                 | 397            | 11,900 km   | 0.013                | 2,770                   |
| 7    | 500 km   | 953,000    | 214         | 193                 | 287            | 9,000 km    | 0.009                | 4,460                   |

What this means on foot, at the walker's run speed of 5.5 m/s (`src/app/walker.ts`), about 20 km/h. For settlements scattered at one per _A_ km², the nearest neighbor lies about 0.5 √*A* km away; for a road network of _L_ km per km², a random spot lies on average about 1 / (2 _L_) km from the nearest road. At the 500 km radius that gives 26–33 km from one settlement to the next (80–100 minutes of running) and 33–55 km from a random spot to a road (one and a half to three hours). The world has about 700 zones (36 km seed spacing over 0.94 million km² of land) and D-059 gives every zone a quest hub, yet the graph holds only 214–340 settlements: two zones in three have no settlement to hold a hub.

**Settlements** (`src/world/graph/settlements.ts`). One per 350 km² of habitability-weighted land, at least 7 km apart, capped at 3,000; populations by rank-size at 70 people per km² of weighted land. The kinds follow modern figures: a "village" has fewer than 40,000 people, a town up to 200,000 (`settlementKind` in `graph.ts`). There are no hamlets, farmsteads or lone dwellings.

**Roads** (`src/world/graph/roads.ts`). Trunk links between towns (relative neighborhood graph plus spanning tree, up to 350 km), local links between Gabriel-graph neighbors up to 70 km, and feeders, routed by A* over the coarse grid (256² cells per face: about 6 km at the 1,000 km radius, 3 km at 500 km). A gravity model sorts them into motorway, trunk and secondary. The alignment tier (`src/world/networks/`) then aligns each road on the level-6 tiles' relief with seven router classes (`ROUTE_CLASSES`: two railway classes, motorway, trunk, secondary, mountain road, track), lays corridor edits with banks, and lets switchbacks emerge. Nothing exists below a road: no footpaths, no trails. The settlement plans draw paths and stairs inside towns only.

**Railways** (`src/world/graph/railways.ts`, `RailNetwork` in `graph.ts`). Lines between major cities with stations and yards, rail bridges, two router classes, `NETWORK.Rail` in the alignment tier, corridor edits, ballast shading, observer stations, map layers and the debug panel: about 40 files under `src/`, `tests/` and `tools/`. D-043 decides them out.

**Other pieces a diorama would use.** Landform props on a 190 m lattice as a pure function of the cell (`src/world/props.ts`); flat pads in the edit system, unused (`src/world/edits/pad.ts`); protected river channels; the tree kit, canopy shell and ground cover; the effects system for smoke and fire; zones with look recipes (`src/world/zones.ts`). No director, no history record, no mobs, no quests.

## Options

**Where the small structure lives.**

- _A. Everything in the world graph, built eagerly._ Simple to plan over, and costly: hundreds of thousands of path polylines and scenes, aligned and stored with every world, against a generation budget of a few minutes (D-048).
- _B. A pure function of a lattice cell, like the props._ Free to store and to compute where no one looks; but nothing can plan over it, so no quest can point at it (D-061 makes quests graph queries).
- _C. Two tiers._ The world graph keeps what plans at the scale of a continent (settlements down to hamlets, main and local roads as topology). A **zone tier**, computed per zone on demand from the seed, the graph, the zone brief and the one height function, holds what plans at the scale of a walk (footpaths, trails, dioramas, farmsteads) and is the graph extension that quests query inside a zone. Vignettes, the smallest scenes, stay a pure function of the cell.

**Who places dioramas.**

- _A. The set dresser_ (P-011, D-060), as an extension of its mood props.
- _B. The landmark placer_ (P-015, D-064), which already scores sites.
- _C. A seventh specialist, the diorama maker_, that owns the grammar and calls on the others: the encounter designer fills its threat slots, the quest writer binds its hooks, the naming specialist names its people.

**When dioramas arrive.**

- _A. Phase 4 only_, when the director and zone briefs exist.
- _B. Phase 2 with a default brief_: the grammar, the kit and an ambient placer run in the walkable world, so the scenes can be judged in renders early; phase 4 replaces the default brief with real ones and phase 3's record adds history.

## Recommendation

Option C for the tiers, C for the specialist, B for the timing. The sections below give the design; the work packages close it.

### 1. A route hierarchy of four classes

| Class          | In-world names         | Width   | Surface                                 | Connects                                                  | Max grade         | Min radius | Tier                             | Terrain                  |
| -------------- | ---------------------- | ------- | --------------------------------------- | --------------------------------------------------------- | ----------------- | ---------- | -------------------------------- | ------------------------ |
| **Main road**  | king's road, high road | 6–8 m   | paved or cobbled                        | cities, towns, ports, passes                              | 8%                | 60 m       | graph, aligned with the world    | corridor edit with banks |
| **Local road** | road, lane, cart track | 3–5 m   | gravel, dirt                            | villages and hamlets to each other and to main roads      | 12%               | 20 m       | graph topology; aligned per zone | corridor edit with banks |
| **Footpath**   | path, way, steps       | 1–1.5 m | worn earth, stone steps on steep ground | hamlets, farmsteads, mills, shrines, viewpoints, dioramas | 25%; steps beyond | 3 m        | zone tier                        | none: a surface mark     |
| **Game trail** | trail, deer path       | 0.5 m   | faint, broken                           | water, browse, dens, lairs, saddles, dioramas             | 35%               | 1 m        | zone tier                        | none: a surface mark     |

Main roads take today's motorway and trunk roads, local roads today's secondary roads and the mountain-road and track classes; D-043's names (king's road, road, track) become in-world names of the first two classes. Route numbers go (D-043); names of pass and coast roads stay.

**Footpaths and trails do not edit the terrain.** They are marks in the terrain shader, as roads are beyond 3 km today, with ground cover cleared along them and trees thinned within two meters of a footpath. So rule 12 holds without new edits. A path fords a stream below a discharge threshold (stepping stones for a footpath, nothing for a trail) and crosses anything larger on a footbridge; no path edits a channel.

**How small paths wind.** The alignment router (`src/world/networks/router.ts`) gains two classes with a short lattice (5–10 m), a cheap turn and a dear grade, so paths contour across slopes and climb in zigzags of their own. Three further terms give them the look of something walked rather than engineered:

- **Ground preference.** Footpaths prefer forest edges, field boundaries, stream banks and dry ground, and avoid dense canopy and marsh; trails prefer valley floors, ridge crests and saddles, and do not mind canopy.
- **Wander.** A seeded noise field of low amplitude and a wavelength of 50–200 m adds cost, so a path on level ground meanders instead of running straight, as roads already do at their own scale.
- **Reuse.** A step on an existing path costs a fraction of a fresh one (the road builder's `REUSE_FACTOR`, at 0.2–0.4), so spurs merge into trunks and the networks branch like a tree.

**How the networks grow.**

- **Footpaths** grow outward from settlements and local roads. Each hamlet and farmstead links to its neighbors (a Gabriel graph up to 3 km) and to the nearest local road; then spurs run to targets: mills on streams, springs, shrines, summits with a view of a landmark (scored by the height service's line of sight), landmark trees, and the dioramas that ask for a footpath.
- **Game trails** grow from water: from stream confluences and lake shores uphill toward ridges, saddles and dens, with reuse making them dendritic, like a drainage network turned inside out. Trails fade out with distance from water and above the tree line, and dioramas of the wild (camps, lairs, caves) attach to the nearest trail by a spur.

A player who steps off a main road thus finds a lane, then a path, then a trail, and each narrower route leads somewhere more particular.

### 2. Denser settlements, at fantasy scale

Populations follow pre-industrial figures (to decide; this is part of the recasting of D-043): a city above 10,000 people, a town 1,000–10,000, a village 100–1,000, a hamlet under 100, a farmstead one household. Targets for a world of 500 km radius:

| Kind      | Target density                                                     | Per world    | Today (500 km) | Tier                                 |
| --------- | ------------------------------------------------------------------ | ------------ | -------------- | ------------------------------------ |
| City      | a few per continent                                                | 4–8          | 3–4            | graph, planned                       |
| Town      | 1 per 10,000 km² of habitable land                                 | 40–80        | 18–24          | graph, planned                       |
| Village   | 1 per 150–300 km² of habitable land, at least one per settled zone | 1,500–3,000  | 193–313        | graph, planned (`village.ts`)        |
| Hamlet    | 1 per 30–60 km² of habitable land                                  | 8,000–15,000 | 0              | graph, a cluster of 3–10 buildings   |
| Farmstead | 1 per 1–4 km² of farmland                                          | 100,000+     | 0              | zone tier, pure function of land use |

At these figures the next village lies about 7 km away (20 minutes of running) and the next hamlet about 3 km (10 minutes). The coarse grid's 3 km cells still hold hamlets as points; the router's coarse A* holds them as nodes. The graph grows to some 15,000 settlements and 20,000–30,000 road polylines, which is why local roads align per zone on demand rather than with the world. The director may still insert a village where a zone has none (D-045: settlements through the graph).

Densities of routes, as km per km² of land, by context:

| Class       | Settled lowland | Forest and hills | High mountains, deserts | Mean distance to the nearest route of any class |
| ----------- | --------------- | ---------------- | ----------------------- | ----------------------------------------------- |
| Main road   | 0.02–0.03       | 0.01–0.02        | 0.005                   |                                                 |
| Local road  | 0.10–0.20       | 0.05–0.10        | 0.01–0.02               |                                                 |
| Footpath    | 0.5–1.0         | 0.2–0.4          | 0.05                    |                                                 |
| Game trail  | 0.1–0.2         | 0.3–0.6          | 0.05–0.1                |                                                 |
| All classes | about 1.0       | about 0.8        | about 0.15              | 0.5 km, 0.6 km, 3 km                            |

For comparison, England's public rights of way run to about 1.4 km per km²; the settled-lowland target sits a little below that so the land still reads as countryside rather than a park. Deserts and high mountains stay empty on purpose: there, the emptiness is the experience, and a lone trail matters more.

### 3. The diorama grammar

A **diorama** is a bounded scene, 10–60 m across, of parts arranged around an anchor so that a player can read a story from the arrangement: what happened here, who lived here, what remains to be done. Harvey Smith and Matthias Worch call this environmental storytelling (_What Happened Here?_, GDC 2010); the grammar makes it a generated thing with authored rules. Three scales share the grammar:

| Scale        | Size       | Parts    | Hooks                 | Record                                   | Example                                                             |
| ------------ | ---------- | -------- | --------------------- | ---------------------------------------- | ------------------------------------------------------------------- |
| **Vignette** | under 10 m | 1–4      | none or one lore line | none: a pure function of the cell        | a wayside shrine, a lost boot by a stile, a bench at a view         |
| **Diorama**  | 10–60 m    | 5–20     | 1–4                   | zone tier                                | a woodland cottage, a shelter and a cairn, a camp around a cairn    |
| **Site**     | 60–300 m   | dioramas | many                  | zone tier, chosen by the landmark placer | a ruined abbey with its graveyard, a goblin warren with three camps |

A diorama kind is a tuple _K = (S, P, H, B, M, R)_, stored as a JSON spec under `src/data/dioramas/`, as models are under `src/data/models/`:

- **S, site requirements.** A predicate over the world's layers at a candidate anchor: biome set; province and rock (caves need limestone, basalt or a cliff of layered rock); slope at the anchor and the relief within a radius (a cliff face within 20 m); canopy cover; distance to water (stream, spring, lake shore); distance to settlements and to routes by class, each a minimum and a maximum; elevation relative to the tree line; aspect; visibility (hidden from every road, or seeing a landmark); room for a pad; exclusions (river channels, other dioramas). Every term reads the landform, biome and surface layers and changes none of them (rule 13).
- **P, parts.** Slots, each with a model or a sub-scene, a count range, a placement in the diorama's own frame (polar radius and angle ranges around the anchor, which faces the access route), a facing rule (toward the anchor, toward the path, away from the wind, along the slope), a ground rule (on the terrain through the one height function, or on a pad edit), required or optional, and the states in which the part appears.
- **H, story hooks.** Typed slots that the quest writer and the history bind: _owner_ (a person, with culture, name and fate: present, missing, fled, dead), _event_ (a local event kind, or a filter on history events), _item_ (journal, letter, map fragment, heirloom, key, relic), _threat_ (a mob family filter and a size: few, band, pack, with or without a leader), _link_ (to a settlement, another diorama kind, a named feature or a shard, with a relation: the owner's home, the threat's source, the next clue). Each hook lists the quest verbs it affords: deliver, return, avenge, clear, investigate, escort, gather.
- **B, level band.** The levels at which the kind may appear, per state (a lived-in cottage at any level; a haunted one from level 10). An instance takes its zone's band, shifted up by one or two levels with distance from the hub and the roads, so the deep wild is harder than the roadside (D-063).
- **M, mood.** Tags from the set dresser's vocabulary (cozy, eerie, grand, desolate, lush; D-060) per state, so a brief can ask for a mood and the placer can find kinds that serve it.
- **R, relations.** Constraints between instances: within 1.5 km of a kind, on the trail toward one, in sight of a landmark, never within 500 m of another of the same kind.

Each kind has **states** (lived-in, abandoned, ruined, occupied, cleared); the director sets the initial state and quests change it. The save stores only state changes, keyed by zone and diorama index (P-009, D-047).

Three kinds, as the specs would read:

```yaml
kind: woodland-cottage
scale: diorama # about 30 m across
site:
  biome: [temperate-forest, temperate-rainforest, boreal-forest]
  slope_at_anchor: [0, 12°]
  pad: 14 × 10 m
  water: { stream_or_spring: [20 m, 400 m] }
  settlement: { min: 1.5 km, max: 8 km }
  route: { footpath: [0, 300 m] } # or it asks for a spur
  aspect: prefer south-facing
parts:
  cottage: { model: cottage-small, on: pad, faces: access }
  chimney: { effect: chimney-smoke, states: [lived-in] }
  woodpile: { count: 1–2, r: 4–7 m, beside: cottage }
  garden: { optional, r: 6–10 m, sunward }
  well: { optional, r: 5–9 m }
  beehives: { optional, count: 2–4, r: 10–16 m }
  fence: { optional, around: garden }
  overgrowth: { cover: brambles, states: [abandoned, ruined] }
hooks:
  owner: { fate: [present, missing, fled] }
  item: [journal, heirloom]
  link: { to: settlement, relation: owner-kin }
band: { lived-in: any, abandoned: any, haunted: 10+ }
mood: { lived-in: cozy, abandoned: eerie, haunted: eerie }
relations: [{ not-near: woodland-cottage, 800 m }]
```

```yaml
kind: last-shelter         # a traveller who did not come home
scale: diorama            # about 15 m across
site:
  biome: any but desert and ice
  route: { trail: [0, 50 m] } or { footpath: [0, 50 m] }
  settlement: { min: 3 km }
  relief: an overhang, a boulder or a cliff foot within 10 m
parts:
  lean-to:     { model: lean-to, against: overhang }
  fire-ring:   { r: 2–3 m, cold }
  bedroll:     { inside: lean-to, covered }
  satchel:     { beside: bedroll, interactable }
  grave-cairn: { r: 4–8 m, states: [found] }
  marker:      { model: staff-and-hat, on: grave-cairn }
hooks:
  owner: { fate: dead }
  item:  [letter, map-fragment]
  link:  [ { to: settlement, relation: owner-home },
           { to: monster-camp, relation: threat-source, optional } ]
band: any
mood: desolate
```

```yaml
kind: cairn-camp
scale: diorama # about 40 m across
site:
  biome: any with open ground
  slope_at_anchor: [0, 15°]
  route: { trail: [0, 200 m] }
  settlement: { min: 2.5 km }
  visibility: hidden from local and main roads
parts:
  cairn: { model: cairn-tall, at: anchor }
  tents: { model: [hide-tent, lean-to], count: 3–6, ring: 8–14 m, face: cairn }
  fire: { effect: campfire, between: cairn and largest tent }
  totems: { optional, count: 2–4, ring: 16–20 m }
  spoils: { optional, crates and barrels, beside: largest tent }
  lookout: { optional, on: highest ground within 30 m }
hooks:
  threat: { family: by zone and biome, size: band, leader: optional }
  item: [relic]
  link: { to: [shard, history-event], relation: what-the-cairn-holds, optional }
band: zone band, +1 to +2 off the roads
mood: { occupied: eerie, cleared: desolate }
```

**The tone rule shapes the remains.** `CLAUDE.md` allows no bodies that stay. The last shelter therefore shows a covered bedroll, belongings and a grave cairn with a hat and staff on it, never a body; a ghost may stand by the cairn as the quest giver. The scene tells the same story with the same economy, and stays within the tone.

**Caves start shallow.** A height field cannot hold an overhang, so a cave is a model set into a steep slope on a pad: a mouth and a single chamber of up to about 20 m, lit by the player's lamp. Deep caves and dungeons are a later proposal.

**A starting catalog of 16 kinds**, in six families: _dwellings_ (woodland cottage, charcoal burners' camp, shepherd's hut, abandoned farmstead), _shelters_ (last shelter, hunters' camp, pilgrims' rest), _caves_ (grotto, den), _camps_ (cairn camp, outlaw camp), _sacred_ (standing stones, offering tree, summit cairn), _ruins and work_ (ruined watchtower, overgrown quarry). Each new kind needs a few models from the fantasy kit that phase 2 builds anyway (D-043); the cottage, the lean-to, the cairn and the tents carry most of the catalog.

### 4. How the director places dioramas

A placement stage per zone, deterministic from `rng(seed, "dioramas").fork(zoneId)`, run when the zone is first needed (the player within one zone's width) and cached. A zone's result depends only on the seed, the world graph, the zone brief, the history record and the height function, never on the order of visits, so determinism holds (rule 5) and the world's build time does not grow with the number of zones (D-048).

1. **Read.** The zone brief (P-007, D-057: level band, story role, mood, landmarks, factions, history events, a budget per specialist), the history record's traces inside the zone (phase 3), the graph's settlements and roads, and the local layers.
2. **Bind history first.** Each history trace that a diorama can show becomes a must-place instance near its recorded spot, within a tolerance of about 2 km: a battle at a ford becomes a field of grave mounds and broken banners, a plague becomes an abandoned hamlet with a sealed well, a persecuted faith becomes a hermitage with its old symbol. A ruin exists because a war destroyed a city (design Section 2).
3. **Fill from the brief.** The budget gives a count per family and scale; mood and story role weight the kinds. A brief that reads _band 12–18, frontier under threat, eerie, a plague three centuries ago_ raises the weights of abandoned farmsteads, last shelters and cairn camps and lowers those of lived-in cottages.
4. **Choose sites.** Candidate anchors on a 50 m lattice inside the zone; each kind's site predicate filters them; a score combines fit, brief weight, distance from what already stands, and the relations still open. Selection is greedy with Poisson-disc spacing per scale (sites 3 km, dioramas 400–600 m, vignettes 100–150 m).
5. **Ask for access.** Each instance names its access: a footpath (dwellings, shrines), a trail (camps, dens, caves) or none. The path network of the zone is grown after placement, with the dioramas among its targets, so paths lead to scenes by construction. About 15% of dioramas get no route at all: the nooks and crannies of pillar 4, found by those who leave the path.
6. **Dress the routes.** Vignettes along the paths (a shrine at a fork, a bench at a view, a stile at a hedge) come last, from a cell hash, as props do.
7. **Write.** A zone record in the game layer: dioramas (kind, anchor, facing, state, a seed for the parts, the bound hooks), path polylines with class, pads as bounded edits through the edit system (D-045). The physical maps stay untouched (rule 10).

**An example.** The Kessar Woods, band 8–12, mood eerie; the history record holds a skirmish two centuries ago. North of the hub village of Brannholt a footpath leaves the lane at a wayside shrine, crosses a stream on stepping stones and ends at a woodland cottage, abandoned, its garden gone to brambles. A trail runs on uphill from the cottage's woodpile. Half a kilometer on, under an overhang, a last shelter: a cold fire, a covered bedroll, a satchel with a letter to a woman in Brannholt, and a cairn outside with a hat on it. The trail continues to a cairn camp of bramble kin around a cairn of black stones, out of sight of every road. Three dioramas, one trail, one story; the player can read it without a single quest text.

### 5. Target density of dioramas

The targets come from travel time: at run speed a player off the roads should pass a vignette every 30–60 seconds (150–300 m) and reach a diorama every two to four minutes (600–1,300 m), with a site on most afternoons' walks. Per km² of land:

| Context                                      | Vignettes | Dioramas  | Sites                          |
| -------------------------------------------- | --------- | --------- | ------------------------------ |
| Within 3 km of a quest hub                   | 3–5       | 0.5–1.0   |                                |
| Settled countryside                          | 1–2       | 0.2–0.4   | 1 per 50–150 km², all contexts |
| Forest and hills beyond 3 km of a settlement | 0.5–1     | 0.1–0.2   |                                |
| High mountains, deserts, ice                 | 0.1–0.3   | 0.02–0.05 |                                |

For a zone of about 1,300 km² (5% near the hub, 25% settled, 50% forest and hills, 20% high or dry), this gives about 250 dioramas, 1,300 vignettes and 10–25 sites; for the world's 700 zones about 180,000 dioramas. If a quarter of the dioramas carry a quest, a zone holds 50–75 diorama quests beside its hub's quests, on the order of a zone in the reference games. The figures are tuning values; the placement reads them from a table so the headless renders can settle them.

### 6. How dioramas generate quests

Quests are graph queries (D-061); the zone record extends the graph with the dioramas' hooks, and a quest template is satisfiable where hooks match its slots. Four patterns:

- **Found quests.** The scene starts the quest. The letter in the last shelter names its owner's home (_link: owner-home_), so the template _deliver item to kin_ binds to a person in Brannholt; the reward and a line of lore follow.
- **Given quests.** A quest giver at the hub points at a diorama: the hermit has not come to market, go and look. The cottage's state (_abandoned_) and its trail to the cairn camp carry the rest.
- **Chains.** Relations between dioramas make chains: shelter (clue) → trail → cairn camp (clear) → the cairn's relic (_link: what-the-cairn-holds_) → a shard rumor that opens a regional chain (D-036) or the main quest (Section 6).
- **Discovery.** A diorama reached for the first time grants exploration experience, a map mark and, where it is bound to history, an entry in the player's record of the world (Section 10).

Rules that keep this legible (pillar 2): every quest target is a diorama reachable by a route, or the quest gives a map mark; a quest's level is the diorama's band within the zone's; clearing or solving a diorama changes its state (occupied → cleared, abandoned → mourned), which the renderer shows and the save keeps; a diorama carries at most one active quest at a time.

### 7. Railways out, first

Railways go as one package before anything else in phase 2: it is pure removal, it shrinks the alignment tier that the new classes extend, and it frees the bridge and structure code for the stone and timber kinds of D-043.

### Work packages

Phase 2 is broken into packages when phase 1 closes (`docs/build-order.md`); the letters below become numbers then. They run in order, one at a time.

| Provisional id | Package                      | Scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Done when                                                                                                                                                                                                                                |
| -------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **WP-2.A**     | Railways out                 | Delete `src/world/graph/railways.ts`, `RailNetwork` and `WorldGraph.railways`, the router classes `mainline` and `mountainRailway`, `NETWORK.Rail` and its alignment tasks, rail corridors in the edits, rail bridges, stations and yards, the rail shading and ballast, the map's rail layers and yards, observer stations at stations, the debug panel's rail items, and their tests and tools; bump `GENERATOR_VERSION`; update `docs/world-design.md` and `docs/visual-style.md`. | No source, test or tool names a railway; `npm run check` is green; map and world renders on three seeds show no rails and unchanged roads.                                                                                               |
| **WP-2.B**     | Main and local roads         | Recast the road classes as main road and local road with the in-world names of D-043, drop route numbers, retune the router's classes, keep pass and coast road names; map styles per class.                                                                                                                                                                                                                                                                                          | The map's road layer shows two classes and no numbers; alignments of main roads match today's trunk roads in renders.                                                                                                                    |
| **WP-2.C**     | Settlements at fantasy scale | Pre-industrial population figures; hamlets as a fourth kind in the graph; densities from section 2; local roads linking villages and hamlets; hamlet plans from `village.ts`; map labels by kind.                                                                                                                                                                                                                                                                                     | A density tool (the measurement of this proposal, kept under `tools/`) reports section 2's targets within ±25% on five seeds; the coarse pass stays under twice today's 9–11 s.                                                          |
| **WP-2.D**     | The zone tier                | The per-zone stage and its cache: local roads aligned on demand in the alignment workers, keyed by zone; the zone record type; eager alignment for main roads only.                                                                                                                                                                                                                                                                                                                   | Walking across a zone boundary aligns the next zone's local roads before the walker reaches them; determinism test: the same zone from two visit orders is byte-identical.                                                               |
| **WP-2.E**     | Footpaths and game trails    | Router classes `footpath` and `trail` with ground preference, wander and reuse; footpath growth from settlements and farmsteads; trail growth from water; farmsteads as a pure function of farmland; fords, stepping stones and footbridges; terrain-shader marks, ground cover cleared, trees thinned; map drawing in the closest band.                                                                                                                                              | Renders from a low camera show paths leaving lanes into forest and hills and contouring along slopes; route densities within section 2's targets; a test shows no path edits the terrain or enters a protected channel except at a ford. |
| **WP-2.F**     | The diorama grammar and kit  | The spec schema and its validator; the part placement solver in the diorama's frame; the models for six kinds (woodland cottage, last shelter, cairn camp, grotto, standing stones, ruined watchtower) under the style guide's budgets; a preview tool that renders one kind in each state on three seeds.                                                                                                                                                                            | Each kind reads from its silhouette in renders, in every state; the validator rejects a spec with an unknown part or an unplaceable slot; the tone check passes (no body in any state).                                                  |
| **WP-2.G**     | Ambient placement            | The placement stage of section 4 with a default brief (uniform weights, no history), access spurs from WP-2.E, vignettes along routes, dioramas realized within about 1 km and their main silhouettes to 3 km.                                                                                                                                                                                                                                                                        | Density per zone within section 5's targets on five seeds; renders of four walks show a scene every few minutes off the roads; frame time within the quality governor's target with dioramas on.                                         |
| **WP-4.n**     | Placement by brief           | Weights, budgets, moods and relations from the zone brief; the hidden fraction; the director's village insertion where a zone lacks one.                                                                                                                                                                                                                                                                                                                                              | Two briefs for the same zone produce visibly different sets of scenes; every zone has a hub.                                                                                                                                             |
| **WP-4.n+1**   | Placement by history         | History traces as must-place instances (needs the phase 3 record).                                                                                                                                                                                                                                                                                                                                                                                                                    | Every trace the record locates in a zone and a kind can show appears within its tolerance.                                                                                                                                               |
| **WP-5.n**     | Encounter slots              | The encounter designer fills threat slots from mob families (D-063); clearing a camp changes its state.                                                                                                                                                                                                                                                                                                                                                                               | A cleared camp stays cleared after a reload.                                                                                                                                                                                             |
| **WP-6.n**     | Quests from hooks            | Quest templates bound to hooks; found, given and chained quests; discovery rewards; state changes in the save.                                                                                                                                                                                                                                                                                                                                                                        | A zone yields 50–75 diorama quests on five seeds, each pointing at a reachable scene or carrying a map mark.                                                                                                                             |

### Decisions needed

1. **Population scale.** Pre-industrial figures and a hamlet kind, as in section 2. Recommended.
2. **Road class names.** Main road and local road as the types, D-043's king's road, road and track as in-world names. Recommended; it refines D-043 rather than superseding it.
3. **The tiers.** A world graph down to hamlets and a zone tier computed per zone on demand (option C). Recommended.
4. **The specialist.** A seventh specialist, the diorama maker, beside D-057's six. Recommended; the alternative folds the grammar into the set dresser.
5. **Timing.** The grammar and an ambient placer with a default brief in phase 2. Recommended; it adds three packages to phase 2.
6. **Remains under the tone rule.** Covered bedrolls, belongings and graves, never bodies. Recommended.
7. **Caves.** Shallow grottos until a proposal on deep caves and dungeons. Recommended.
8. **The hidden fraction.** About 15% of dioramas with no route. Recommended as a starting value.

## Decision

Open.
