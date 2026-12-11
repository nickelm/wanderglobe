# P-039: Micro-terrain: a notable feature every few seconds

Status: prioritized (D-307 to D-312 and D-315 hold, 2026-12-06; D-313 and D-314 open; integrated with P-040 the same day, the run order in D-319, open)
Date: 2026-12-06
Origin: Niklas, 2026-12-06
Phase: 2 (the metric's use by the director: 4)

## Question

The world keeps its size (D-042), but each area should become far richer, in the spirit of World of Warcraft, which packs a notable feature into every few seconds of walking. Elwynn Forest is the usual example. Along its main road a traveler passes a farmstead, a mill on a stream, a knoll with a ruined tower, a pond, a vineyard on a slope and a fork with a signpost, one after another, and each is in view before the last has left it. Wanderglobe has the large forms: ranges, scarplands, drumlin fields, gorges. What it lacks is the fill between them. On the walk's route, a walker crosses 600 m without passing one object of note (P-022's appendix), and the ground carries no new shape below about 50 m.

This proposal asks five things:

1. How is "interesting" measured, so that a generated zone can pass or fail?
2. How is relief at 50 to 500 m boosted, where erosion on a 1.5 km grid leaves slopes smooth?
3. Which small landforms are placed by rule, and how?
4. What is below the 3 m grid's reach, and what carries it instead?
5. How do fields, roads and streams shape the ground near people?

It merges the open parts of P-022 (ground detail near the player) where they overlap: the meso band (WP-2.32), the micro detail (WP-2.34), and the hedge banks of D-121. P-022's near cover layer (WP-2.33) stays there. It also takes over P-017's micro-relief by terrain type (WP-2.15), whose table this proposal's landform stamps replace.

**Integration with P-040** (Niklas, 2026-12-06: "this one is macro terrain"). P-040, geology (`docs/proposals/P-040-geology.md`), is the macro terrain and this proposal its small scale; P-040's section _Macro and micro terrain_ sets the split. The gates below read the lithology and the landform masks the code has today (`src/world/lithology.ts`, `landformMasks.ts`) until P-040's rock function exists (WP-2.69); from then on they read the rock function (rock, hardness, solubility, joint directions, dip, cover depth). The tors, sinkholes and collapse sinkholes of the catalog become P-040's kinds, built on this proposal's framework in WP-2.72 and WP-2.73, with P-040's tower karst, cones, granite domes and dolomite towers; benches and ledges on layered rock come from P-040's stratigraphic remap (WP-2.71), and the bench stamp keeps river terraces and benches on soft rock. Stamps that are striking enough become P-040's formations, which the interest metric counts as features.

## What the code has today

Figures at R = 500 km, generator 12.

### The resolution chain

| Grid                | Spacing                                     | What it holds                                                                                                            |
| ------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Global grid         | 1,534 m (512 per face edge)                 | erosion, drainage, climate, rivers, the world graph                                                                      |
| Level-6 tile data   | 47.9 m (`MAX_BAKED_LEVEL`, `tileSynth.ts`)  | the last baked level: detail octaves from 2,301 m down to 144 m, hill country, ridges, strata, the rivers' channels      |
| Levels 7 to 12 data | 24 m to 0.75 m                              | the level-6 data by Catmull-Rom, plus render detail at 100 m and 50 m only (`RENDER_DETAIL.finestLevel` 9, D-175)        |
| Level-12 mesh       | 3 m between vertices (64 segments per tile) | the finest drawn level (`MAX_TILE_LEVEL` 12); it can draw a wavelength of about 6 m, but carries no new shape below 50 m |
| Meso levels 13, 14  | 1.5 m and 0.75 m, within 40 m (D-117)       | decided (P-022), not built                                                                                               |
| Shading             | per pixel                                   | the painted kit's relief within 400 m (WP-2.43), the road profile's ruts and potholes (WP-2.30)                          |

The render detail's amplitude is `0.12 · (0.5 + r) · λ/100` m, with `r` the local relief. On level ground the 100 m octave adds about 6 cm. `?detailLevel=12` adds octaves down to 6.25 m, worth centimeters to a decimeter. So between 144 m (the last baked octave) and the meso band there is a gap of nearly two decades in which the ground is interpolation.

### Small landforms

All of them live in the tile kernel (`hillCountryWgsl`, `tileSynth.ts`), placed by global noise or a hashed lattice and gated by the landform masks (aridity and glaciation in the first word; warm coast, layered rock, crest age and hardness in the second, D-223).

| Form                 | How it is made                                                     | Size                                        | Where                                                                 |
| -------------------- | ------------------------------------------------------------------ | ------------------------------------------- | --------------------------------------------------------------------- |
| Swells               | two noise octaves at 2,000 and 850 m, flat floors, S-shaped flanks | 42 m (vales) to 200 m (foothills)           | all hill country, × 0.1 to 1.25 by district (`hillRegion`, 16 km)     |
| Nooks                | one noise octave at 480 m, 0.22 of the swell                       | 10 to 40 m                                  | flanks and tops                                                       |
| Knolls               | noise at 850 and 391 m, steep sides                                | 60 m                                        | bare patches of hard, old rock                                        |
| Drumlins             | a jittered 600 m lattice, 15% of cells empty                       | 55 m × 0.6–1.0 high, 570 m long, 320 m wide | soft glaciated ground (glaciation 0.4 to 0.62), one direction (D-225) |
| Dells                | noise at 800 m                                                     | up to 28 m deep                             | hill country                                                          |
| Tors                 | noise at 420 m                                                     | 20 m                                        | knolls on the hardest rock                                            |
| Cuestas, escarpments | steps on layered rock, ravines from noise at 700 and 270 m         | 110 m a step every 5 km, 14% at 2.6 times   | layered rock near uplift (D-224)                                      |
| Gullies              | an erosion filter of Gabor waves                                   | depth 0.35 · slope · λ                      | slopes, in the baked octaves                                          |
| Strata, buttes       | 75 m beds; 3.5 km noise for buttes                                 | buttes 320 m                                | layered rock in dry climates                                          |
| Marsh pools, bars    | noise at 380 m near the water table; bars out to 1.2 half-widths   | under 2 m                                   | wetlands, rivers                                                      |

Not in the terrain at all: kettles, eskers, moraines, sinkholes, dunes (only glyphs on the map), river terraces, farm terraces. Karst exists only as props (tower karst) and one wonder.

Every one of these is a field, not an object. Nothing records that a knoll stands at a given place, so nothing can count it, name it, route a footpath to it or tell the director a stretch of road has none.

### Fields, roads and streams

- **Fields.** Voronoi fields on a 256 m lattice (`canopy.ts`) and hedgerows of trees on a 3.5 m lattice. They shape nothing: no ridge-and-furrow, no terraces, no walls, no hedge banks (D-121 waits on WP-2.32).
- **Roads.** Corridors are analytic edits with a flat formation and banks of 1:1.5 and 1:1 (`corridor.ts`). Ruts (a 1.4 m gauge), potholes (a share of 0.22 on dirt), setts and puddles are shading only (WP-2.30). Roads wind (WP-2.2); their earthworks wait for phase 3 (P-036, parked).
- **Streams.** The smallest river carries 20 m³/s (`RIVER_TUNING.minDischarge`), about 18 m wide; headwaters run on upstream along the largest tributary. Channels are parabolas with banks at 4%, cut last (Rule 12). Nothing narrower than a few meters exists: no brooks, no riffles, no cut banks or boulders in a bed.

### Ground detail and cover

The near cover kit (ferns, stumps, logs, mushrooms, stones; WP-2.31) exists as specs and is placed nowhere (WP-2.33). Ground cover has 15 kinds on the level-9 lattice, at most 0.14 items per m². The micro-facets are off by default; a comment records that they took a laptop to 3 or 4 fps near the ground. The painted kit's relief has replaced their role since WP-2.43.

### Measured richness

P-022's two metrics, on the `ground` path (lavapipe, 2026-12-01): the largest flat pane is the whole 20 m disk on open ground and in forest, and one object of note passes in 609 m. No metric looks beyond 20 m. P-016 sets targets for vignettes (one every 30 to 60 s at a run) and dioramas (one every two to four minutes), and P-026 for landmarks (a hub glimpses one at `L ≥ 8`), but nothing measures the scale in between, the one this proposal is about.

## 1. Interest density

D-231 made an interesting landscape a rule; this section makes it a number.

### The rhythm of a walk

| Scale    | What passes                                              | Interval at a run (5.5 m/s) | Measured by                |
| -------- | -------------------------------------------------------- | --------------------------- | -------------------------- |
| Feet     | tufts, stones, ruts, a change of light                   | under 1 s                   | P-022's passing rate, pane |
| **View** | **a knoll, a pond, a stream, a wall, a copse, a reveal** | **10 to 20 s**              | **this proposal**          |
| Scene    | a vignette (a cairn, a fallen trunk with fungi)          | 30 to 60 s                  | P-016, section 5           |
| Place    | a diorama, a hamlet                                      | 2 to 4 min                  | P-016, D-067               |
| Horizon  | a landmark, a wonder, a range                            | reveals along a route       | P-026, section 8           |

The view scale is the one theme-park zones fill and simulated worlds leave empty. At a run, 10 to 20 s is 55 to 110 m of path.

### The metric

A **traveler** moves along a route at the run speed (`CHARACTER_TUNING.run`, 5.5 m/s) with the chase camera's eye, 2.7 m above the feet, looking along the direction of travel. The route is sampled every 5 m.

A **feature** is anything with a position, a footprint and a kind: a landform stamp (section 3), a detected landform (below), a pond, a stream crossing, a bridge, a settlement, a field system's edge, a wall or hedge line met at an angle, a copse or lone tree, a forest edge, a vignette or diorama, a wonder or work.

A feature is **in view** at a sample when

1. it lies within ±36° of the direction of travel (the chase camera's 72° field),
2. a line of sight from the eye reaches it: its crest for a rise, its far rim and floor for a hollow, its surface for water,
3. its **legibility** `L = α · 1158 · C(d) · S` is at least 24 effective pixels, with P-026's terms: `α` the visible angular size in radians, 1158 pixels per radian at 1080 lines, `C(d)` the contrast left after the haze, `S` 1.5 against the sky. P-026 asks 8 pixels for a glimpse of a landmark; a feature worth looking at needs three times that.

A feature makes a **beat** at the first sample where it comes into view. Habituation keeps a row of the same thing from counting as many: a beat of a kind counts only if no beat of that kind came in the last 30 s, unless its size class differs (a knoll of 15 m after one of 40 m counts). A **reveal** is a beat of its own: the sight distance in the forward cone grows threefold, to over 1 km, within 50 m of path, as when a walker crests a rise and sees a valley.

From the beats along a route:

| Measure       | Definition                                              | Target on roads and paths |
| ------------- | ------------------------------------------------------- | ------------------------- |
| G50           | the median gap between beats                            | at most 12 s              |
| G90           | the 90th percentile gap                                 | at most 20 s              |
| Gmax          | the longest gap                                         | at most 45 s              |
| Quiet share Q | the share of travel time in gaps longer than 20 s       | at most 15%               |
| Coverage      | the share of samples with any feature in view at L ≥ 24 | at least 90%              |

**Quiet stretches.** D-231 keeps flat land as contrast. A zone may hold one quiet stretch per 10 km of route, up to 90 s long, on a floodplain, a steppe, a basin core or a salt flat, if it ends in a reveal or a landmark. Without the exception the metric would push every plain toward hills, which is the uniformity the first pillar avoids.

### Two sources of features, one measure

Records alone would measure what the generator intended. A detector alone would miss what has meaning (a ford, a wall, a shrine). The metric takes both:

- **Records**: the landform stamps of section 3, the world graph (settlements, bridges, crossings, wonders, named features), the zone tier (farmsteads, footpaths, dioramas, vignettes), field systems and their boundaries.
- **Detection** on the drawn surface: blobs of the band-passed height (a difference of Gaussians at 25, 50, 100 and 200 m), kept where their prominence is at least 3 m, or 1.5 m within 100 m of the route; forest edges and clearings from the cover; water from the tiles. A detected form near a stamp of the same kind merges with it.

The detector keeps the generator honest. A stamp that the exaggeration or an edit has flattened stops counting.

### Who computes it

- **In phase 2**, a tool, `tools/interest.preview.ts` (`SEEDS`, `ZONES`, `SPEED`), samples every aligned road in a set of zones on five seeds, and the benchmark runner computes it along its paths. It validates tuning: no generation stage reads it.
- **In the zone tier** (D-069), the world layer computes an interest profile for each route stretch when it aligns a zone's local roads and footpaths, and stores it with the zone as a graph fact (`src/world/graph/interest.ts`), as Rule 9 asks. Its heights come from the level-6 tiles (which hold every form 100 m across and more) and from the stamp records (which carry their own shape, so a ray tests them analytically); the detector runs on the level-6 tiles only.
- **In phase 4**, the director reads the profiles to validate a zone before it locks the world, and repairs a failing stretch with the bounded nudges of D-045, in this order: route a footpath past a feature that exists; open a view by thinning trees (a set-dresser lever, D-060); place a vignette or diorama; add a stamp through the edit system. It never regenerates terrain.

Cost: a zone of 40 km by 40 km holds 100 to 200 km of road and path, 20,000 to 40,000 samples. Candidates within 600 m come from a spatial hash and are culled by size and angle before any ray, which leaves about five rays of 32 lookups per sample: about 6 million lookups, about a second per zone in a worker.

## 2. Exaggeration at 50 to 500 m

Erosion on the 1.5 km grid makes long, smooth slopes, and the baked octaves below 500 m are small on low ground. The hill country (WP-2.41) gives the swells; between them, a slope of 500 m reads as one plane under a low sun.

### Options

1. **More noise octaves.** Raise the render detail and run it to level 12 (`detailLevel=12`), with a larger amplitude. Two numbers and a version bump. The result is crumpled ground with no cause: D-175 already turned this down, and pillar 1 does too.
2. **Band-pass gain.** Amplify what is already there: `h' = h + g · (h − G_σ ∗ h)` with σ between 100 and 250 m, on the level-6 data before the edits and the channels. Crests rise, hollows deepen, knolls stand out, and every form keeps its cause. The gain `g` (0.4 to 1.2) comes from the landform kind, damped on floodplains, in settlements' folds and within 300 m of rivers and lakes.
3. **Spurs and hollows along the fall line.** Hillsides are dissected: shallow hollows (zero-order valleys) alternate with convex spurs every 100 to 300 m, running down the slope. The tile kernel already knows the slope's direction; a ridged noise stretched along it (four to six times longer than wide) carves hollows 3 to 15 m deep, more on soft rock and in wet climates, less on hard rock and in dry ones. The hollows are where brooks begin (section 5), so the drainage reads them as its own.
4. **Everything by stamps.** Leave slopes alone and add discrete forms only (section 3).

### Recommendation

Options 2 and 3 together, with the stamps of section 3 on top. The band-pass gain is the cheapest way to make the existing geography legible; the dissection gives every hillside a texture at the scale a traveler sees from the road; neither invents a form the land would not have.

Limits, so the gain never breaks what the code relies on:

- the slope after the gain stays under 1.0 (45°) on soft ground, so the walker's 50° limit never binds outside rock;
- no gain within protected channels, floodplains, the settlements' folds (D-222) or road corridors, which the edits apply afterward anyway;
- the gain's 95th-percentile change is at most 25 m, so the global graph's movement costs and the roads' alignment still hold;
- the alignment router reads the level-5 tiles (96 m), which see the gain: roads are aligned anew, a `GENERATOR_VERSION` bump.

### Drumlins and their kin, more pronounced and more frequent

Today's drumlins are tall (55 m), widely spaced (600 m) and all point one way. Real drumlin fields hold hundreds of smaller ones packed close, in swarms that fan out. The new targets, built as stamps (section 3):

| Property    | Today                        | Proposed                                                   |
| ----------- | ---------------------------- | ---------------------------------------------------------- |
| Height      | 33 to 55 m                   | 8 to 45 m, log-normal, median 18 m                         |
| Length      | about 570 m                  | 150 to 900 m, length to width 2 to 5                       |
| Spacing     | 600 m lattice                | 200 to 400 m in a swarm, swarms 2 to 8 km across           |
| Orientation | one direction, from the pole | the swarm's axis ±15°, fanning by up to 30° across a swarm |
| Profile     | blunt up-ice, tapering       | the same, with steeper flanks (up to 30% on the stoss end) |
| Company     | none                         | eskers, kettles and moraines in the same glaciated ground  |
| Where       | glaciation 0.4 to 0.62       | glaciation 0.3 to 0.86, on till and other soft rock        |

Knolls follow the same rule: more, smaller, in groups. Shield country gets clusters of knolls 8 to 40 m high every 200 to 500 m between ponds and bogs, with today's 60 m knolls as the rare large ones.

## 3. Landform stamps

### What a stamp is

A stamp is a discrete landform with a kind, a position, a size, an orientation and a variant, drawn into the height by a parametric profile. Stamps are placed by rules, not by global noise:

1. **A point process per kind.** Each kind has a lattice on the cube face, in integer face coordinates (as the zone cells of D-132), with a cell size near its spacing. Each cell's integer hash (the stream `landform-stamps`, forked per kind) gives a candidate: a position, a rank, a size drawn from the kind's distribution, an orientation and a variant.
2. **Gates decide.** A candidate becomes a stamp if its rank is under the kind's density times the gate's value at its site. Gates read the lithology, the landform masks, the climate and the local slope and position, from quantized values, so the CPU and the GPU decide alike, bit for bit (as P-022's collision records do).
3. **Groups.** A kind may be solitary or grouped: a swarm (cluster centers on a coarser lattice, children around each), a chain (a seeded walk along a direction, for eskers and moraine ridges), a flight (steps along the contour, for terraces) or a ring (kettles round a kame). Groups give a place its character: one drumlin is a hill, two hundred are a landscape.
4. **Enumerable.** The CPU enumerates the stamps of any region from the seed and the global maps, without tiles. Stamps with a prominence of 3 m or more become records in the world graph (`src/world/graph/landforms.ts`): kind, position, size, orientation. The interest metric counts them, the naming specialist may name the largest ("the Hound's Back"), footpaths may climb them, and the director knows where they are.
5. **Evaluated where drawn.** The tile kernel evaluates stamps of 100 m and more into the level-6 data; the detail kernel evaluates those from 12 to 100 m at levels 7 to 12, each kind only where its size is at least two vertex spacings. Each sample looks up the 3 × 3 cells round it per kind, as a Worley field does. The CPU twin (`surfaceSampler`) evaluates the same profiles.
6. **Order.** Stamps come after the hill country and the exaggeration, before the edits; river channels are cut last. A stamp fades out over its footprint's rim where a protected channel, a corridor, a settlement fold or the sea lies within it. Bowls never pierce the water table of a river's floodplain.
7. **Nudged by the director** (D-311). In phase 4 the director may edit stamps where a stretch fails the metric, under D-045's rules: add a stamp the stretch's gates allow, remove one, move it by up to 200 m, scale it between 0.5 and 1.5 times, or turn it. A nudge is a record in the zone's edit list, deterministic from the seed, at most a few per zone, and never touches the global grid; the kernels read the edited list as they read the placed one.

### Profiles

Six profiles draw every kind: **dome** (a superellipse in plan, `h · (1 − r²)^p`), **whaleback** (a dome stretched and made blunt at one end), **bowl** (a negative dome with a flat floor and, if wet, a water level), **ridge** (a sech² cross-section along a sinuous polyline), **notch** (a V or U cut that deepens downslope from a head) and **step** (a riser and tread along the contour). Every profile has a roundness and an asymmetry, so two knolls of one size still differ.

### The catalog

Densities are per km² of land where the gate holds fully. Sizes are length × width × height (or depth).

| Kind          | Profile, group          | Gate                                                                     | Size                               | Density, spacing             | Orientation                         |
| ------------- | ----------------------- | ------------------------------------------------------------------------ | ---------------------------------- | ---------------------------- | ----------------------------------- |
| Knoll         | dome, cluster           | hard rock (hardness ≥ 0.55), shields and old ranges; damped on farmland  | 40–250 m across, 8–40 m            | 4–10, clusters of 3–12       | none                                |
| Drumlin       | whaleback, swarm        | glaciated (0.3–0.86), soft rock (till, shale, loess)                     | 150–900 × 60–250 m, 8–45 m         | 8–20 in a swarm              | ice flow ±15°, fanning              |
| Hummock       | dome, swarm             | glaciated ground, moraine belts; wet, cold soft ground                   | 20–80 m across, 2–8 m              | 50–150                       | none                                |
| Kettle pond   | bowl with water, ring   | glaciated, among hummocks and eskers                                     | 30–200 m across, 3–12 m            | 2–8                          | none                                |
| Esker         | ridge, chain            | glaciated lowland, along the flow, toward a valley                       | 1–8 km long, 30–80 m wide, 6–20 m  | 1 per 20–50 km²              | the flow, sinuous                   |
| Moraine ridge | ridge, chain            | the glaciation mask's outer edge; valley mouths below glacial troughs    | 2–15 km, 100–300 m wide, 10–40 m   | along the edge               | across the flow, arcing             |
| Gully         | notch, flight           | slopes of 10–60% on soft rock or deep soil, more where wet or overgrazed | 50–400 m long, 4–30 m wide, 2–12 m | every 60–200 m along a slope | the fall line                       |
| Bench, ledge  | step, flight            | layered rock (strata, cuestas), river valleys (terraces)                 | risers 3–15 m, treads 20–120 m     | 1–4 per slope                | the contour                         |
| River terrace | step, flight            | valleys of rivers ≥ 40 m wide, outside the floodplain                    | risers 2–8 m, treads 50–400 m      | 1–3 a side                   | along the river                     |
| Talus fan     | dome halved, at a foot  | below rock faces steeper than 35°                                        | 30–200 m, 3–20 m                   | one per face segment         | down the fall line                  |
| Dune          | asymmetric ridge, swarm | sand sea (biome), wind from the climate                                  | 50–400 m apart, 3–30 m             | the field                    | across the wind, slip face lee-side |
| Dell          | bowl, solitary          | hill country, soft rock, valley heads                                    | 80–300 m across, 5–20 m            | 0.5–2                        | opening downslope                   |
| Gorge rim     | a remap, not a stamp    | high slope beside low slope, hard rock                                   | within one or two vertices         | where it holds               | the rim                             |

With P-040 (D-319), sinkholes, collapse sinkholes and tors are P-040's kinds (WP-2.72, WP-2.73), with shale badlands, and benches on layered rock come from its remap; the gates read P-040's rock function once it exists. Rule 13 holds: landform comes from tectonics and rock, the climate may gate a form (gullies where wet, dunes where dry), the biome label decides none. P-017's micro-relief table (hillocks, hummocks and kettles, talus, gorge rims, ledges, dunes) is contained in this one; its hillocks at 8 to 30 m move to the meso band and the exaggeration.

### Variation

Every kind draws its size from a log-normal distribution (many small, a few large), its roundness and asymmetry from the variant, and its orientation from its rule plus a spread. A swarm varies its density from center to edge. One stamp in fifty of a kind is large for its kind (twice the 95th percentile, within the kind's limits), so a field of knolls has its one tall knoll that a traveler sees from afar and a hamlet might take its name from.

Variety also holds between places, not only between stamps. Each swarm or cluster draws its own parameters (density, median size, roundness, orientation spread) from its center's hash within the kind's range, and a district noise of 10 to 20 km shifts which kinds of a ground's catalog lead. Two drumlin fields on the same till differ in grain and shape, and a shield holds knolls among ponds in one district and bare tors (P-040) in the next. WP-2.61's detector reports the variety it finds per zone (the kinds in view and their size spread), so a zone made of one repeated form shows up in the numbers, not only in a render.

### Water in stamps

Kettle ponds and wet sinkholes need small still water, 30 to 200 m across. The water system draws lakes from the global pass, not ponds. A stamp's record carries its water level (the rim's low point less 0.3 to 1 m), and the terrain's water shading draws ponds from a list per level-9 tile, as the road segment lists do, capped at 16 a tile. Swimming (WP-2.26) reads the same list. D-314 asks whether this is wanted now.

## 4. Resolution limits

The level-12 mesh has vertices 3 m apart. A shape needs at least two vertices across its wavelength, and in practice three to four to read as round, so the mesh draws forms of 6 to 10 m and more. Below that, other layers carry the detail.

| Size       | Example                                               | Carried by                                                               | Range from the eye                               |
| ---------- | ----------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------ |
| ≥ 100 m    | drumlins, knolls, eskers, dells, terraces             | level-6 data: hill country, exaggeration, large stamps                   | to the horizon                                   |
| 12–100 m   | hummocks, kettle ponds, sinkholes, gully heads, tors  | levels 7 to 12: small stamps in the detail kernel                        | as CDLOD draws them                              |
| 6–12 m     | ridge-and-furrow, terrace risers, gully walls         | level 12 (3 m), with an analytic normal beyond its range                 | geometry within level 12's reach, shading beyond |
| 1.5–6 m    | tussock mounds, pit and mound, hedge banks, cut banks | the meso band, levels 13 and 14 (D-117)                                  | within 40 m                                      |
| 5 cm–1.5 m | ruts, potholes, puddles, worn verges, grit            | the terrain's shading: the road profile, marks, the painted kit's relief | within 400 m                                     |
| objects    | pebbles, stones, boulders, logs, stumps, walls        | instanced props and cover (WP-2.31, WP-2.33, section 5)                  | by kind, 30 m to 800 m                           |

Two consequences:

- **A feature appears by distance.** CDLOD draws a level where its error is small on screen, so a form of wavelength λ comes into geometry at a distance roughly proportional to λ and subtends about the same angle when it does. WP-2.61 measures the factor on the `ramble` path. For forms the metric counts (L ≥ 24 px), the drawn geometry must already hold them when they come into view; where it does not, the form's normal is drawn analytically in the shading until the mesh catches up, as the ridge-and-furrow does.
- **Shading carries the shape below the mesh, never instead of it.** P-022's rule stands: ruts and potholes are shading at 15 cm, and the walker does not stumble on them. Collision comes from the mesh (to the meso band) and from props with a collision class (D-119).

The micro-facets retire. The painted kit's relief (WP-2.43) does their work at no measured cost, and they cost a laptop most of its frame. P-022's micro package (WP-2.34) keeps the marks, the shader pebbles and the color per cell, rebuilt for the painted look.

## 5. The human landscape

Land that people work carries their marks, and the marks follow rules a player can learn: open fields round a village, walls where the ground is stony, terraces where it is steep, a mill where a stream falls. All of it keys to the settlement and its cultural region. Rule 14 gives the interface: today the world layer's interim style regions (D-171), from phase 3 the history simulation's cultures (D-046), through the same plain attributes. Each cultural region gets a **field system** and a **boundary style**:

| Field system        | Shape                                                 | Where it fits                         |
| ------------------- | ----------------------------------------------------- | ------------------------------------- |
| Open field          | ridge-and-furrow in furlongs, headlands between them  | lowland villages on heavy soil        |
| Enclosed fields     | irregular fields within hedges on banks               | rolling lowland, scattered farmsteads |
| Small walled fields | stone walls, clearance cairns, little relief          | uplands, hard rock, thin soil         |
| Terraces (lynchets) | steps along the contour, grassy risers or stone-faced | slopes of 8 to 35% near settlements   |
| Basins              | low earth bunds round level plots, channels between   | dry valleys with a river              |

### Ridge-and-furrow

Strips plowed toward their middle year after year build ridges. Ridges 6 to 12 m apart (crest to crest) and 0.3 to 0.9 m high, in furlongs of 150 to 250 m by 50 to 200 m, each furlong at its own orientation, the strips curving in a gentle reverse S. A headland, a low bank 0.5 to 1 m high, runs where the strips end. The fields' Voronoi cells (256 m) become furlongs; orientation follows the cell's slope where there is one (ridges run downslope so water drains), and the cell's hash otherwise. At level 12 a ridge of 9 m is three vertices; within the meso band it is round. Beyond level 12's reach, the analytic gradient of the same function tilts the normal, so a low sun picks the ridges out as stripes from a kilometer. The bulge is real geometry where the walker stands and real light from afar.

### Terraces

On slopes of 8 to 35% in farmland, a terraced field system replaces the slope with treads of 10 to 40 m and risers of 1 to 4 m along the contour, as a step stamp in flights. Grassy risers are a 1:1 slope; stone-faced risers (on hard rock, or in cultures with the boundary style) are near-vertical with a wall prop along them. Terraces are an analytic edit (Rule 12), like the corridors: a pure function of direction and the unedited height, applied after the stamps and before the channels.

### Walls and hedgerows

Field boundaries take the region's boundary style, varied by the ground: stone walls on hard rock, thin soil and treeless uplands; hedgerows on banks (D-121) in wet lowland; post-and-rail or no boundary in open-field country, where the furlongs' edges show. Walls are a new prop kit of segments (1.0 to 1.5 m high, 0.6 to 0.9 m thick, three or four wear states, gaps, stiles and gates where a path crosses), instanced along the boundary polylines in chunks, with a far model of a single strip to 1.5 km and the terrain's shading beyond. Clearance cairns stand in the corners of stony fields. Hedgerows keep their trees (WP-2.50) and gain a bank of 0.4 to 0.9 m and a ditch on one side in the meso band and at level 12.

### Roads

The road profile's ruts, potholes, puddles and worn verges stay as they are (WP-2.30). This proposal adds three things near the eye:

- within the meso band, the ruts and potholes take a depth of 5 to 15 cm and the crown 5 to 10 cm, so a low sun shows them and puddles sit in hollows of the mesh;
- verges with stones, boulders and the odd waystone or cairn at a fork (a vignette in P-016's grammar);
- a road's meander and its earthworks stay where P-036 left them: hollow ways, sunken lanes worn meters deep by centuries of carts, are history's work and wait for phase 3.

### Streams

A stream's bed follows rules a walker sees: riffles and pools alternate every five to seven channel widths, the outer bank of a bend is cut steep, the inner bank holds a gravel bar, and steep reaches step from pool to pool over boulders.

- **Riffles and pools.** The water shading takes a riffle pattern from the channel's distance along and the bed's gradient: white water and a rougher surface on riffles, still dark water on pools.
- **Banks.** The channel edit (cut last) gains an asymmetry from the curvature of the river's polyline: a cut bank of 0.5 to 2 m on the outer side, a bar of gravel on the inner side.
- **Boulders.** Where the gradient exceeds 1%, boulders from the cover kit stand in the bed and on the bars, more and larger with the gradient.
- **Brooks.** Today the narrowest river is about 18 m wide. The hollows of section 2 give brooks a place: first-order streams of 1 to 4 m in the hollows of wet hillsides, from a finer flow threshold on the level-6 tiles, as small protected channels. They join a river, are crossed at fords and on stepping stones (WP-2.6), and turn a mill where a settlement lies near. D-314 asks whether they belong in phase 2.

## 6. Parked: rock outcrop, cliff and overhang meshes

Rock that stands out of the ground as meshes (outcrops, cliff faces drawn as geometry beside the heightfield, overhangs and arches) would give the steep places what the heightfield cannot: undercuts, vertical faces and shapes with a top and a bottom. They are out of scope (D-308). The heightfield, its stamps and the props carry this proposal; caves and their contained shapes stay with P-025 (WP-2.37) and natural landmarks with P-026 (WP-2.38).

What a later proposal would need to answer: how a mesh meets the heightfield without a seam or z-fighting (the canopy shell's lesson, P-017); how the walker and the cameras collide with it through the layered ground (`LayeredGround`, D-264); how it reaches the far distance without popping; and whether a rule (lithology, slope, landform) or the director places it. P-025's layered ground already lets a body stand under the terrain, which is where overhangs would start.

## 7. Budgets for 60 fps

The reference is the G14's NVIDIA GPU at full screen (D-134, D-289): today the walk draws at a GPU p50 of 9.75 ms, and D-289 sets a target of at most 14 ms at the median and 16.7 ms at the 95th percentile on every path, with the painted saga's parts at most 3.5 ms. P-022's ground detail held 3.5 ms (meso 0.5, micro 1.0, near cover 2.0) on the weaker adapter.

| Part                                                      | GPU, p50 net | Main thread  | Triangles in view | Draws | Build                    |
| --------------------------------------------------------- | ------------ | ------------ | ----------------- | ----- | ------------------------ |
| Exaggeration and stamps (baked into the heights)          | ≤ 0.4 ms     | none         | ≤ +20%            | none  | tile synthesis ≤ +30%    |
| Meso band, levels 13 and 14 (from P-022)                  | ≤ 0.5 ms     | ≤ 0.1 ms     | ≤ 0.15 M          | 2     | in the detail kernel     |
| Shading: marks, ridge normals, ponds, riffles             | ≤ 0.5 ms     | none         | none              | none  | lists per tile           |
| Props: walls, cairns, stream boulders, hedge banks' trees | ≤ 0.8 ms     | ≤ 0.2 ms     | ≤ 0.25 M          | ≤ 12  | chunks in D-131's 8 ms   |
| Graph records and the interest profile                    | none         | none         | none              | none  | ≤ 1 s per zone, a worker |
| **This proposal in all**                                  | **≤ 2.2 ms** | **≤ 0.3 ms** | **≤ 0.4 M**       | ≤ 14  |                          |

The relief costs almost nothing per pixel, since it is height the terrain draws anyway; its cost is more CDLOD nodes where the error metric sees more relief (D-144) and a longer tile synthesis (WP-2.41 cost 18% per tile on lavapipe).

The sum does not fit. The walk at 9.75 ms, the saga's 3.5 ms, the near cover's 2.0 ms and this proposal's 2.2 ms come to 17.45 ms, over D-289's 14 ms. Some of it will pay for itself (cover drawn before the terrain, the micro-facets retired, the saga's brushwork retiring `detailNoise`), but not all. Decided (D-315): hold D-289's target and see where the packages land. Niklas: "we really need this to work." So each package must hold its own line of the table above on the G14 before sign-off; a package over its line is made cheaper before it ships, not turned down. The quality governor's steps (the walls' far range, the stream boulders, the meso band's range, the shading's range) are for adapters weaker than the reference, not a way to fit the reference.

### The benchmark route: `ramble`

A path for before-and-after comparison of every package here, laid out by `tools/bench.paths.preview.ts` from criteria, so it can be laid out again after a `GENERATOR_VERSION` bump:

1. Seed 1983. Start in a village on glaciated till or soft rock in hill country, with farmland round it and a river within 2 km. If no single village meets all criteria, the village nearest to meeting them, with the missing parts noted in the path's description.
2. 500 m along a local road out of the village, between fields (ridge-and-furrow or walls once built).
3. 600 m on open ground off the road, through drumlins or knolls and past a pond or a dell.
4. A stream or river crossing (a ford or bridge).
5. 400 m along a forest edge.
6. 300 m climbing to a crest with a reveal across a valley.
7. In all about 1.8 to 2.2 km at the run speed, about 6 minutes, through the chase camera (eye 2.7 m over the feet, behind the figure), fair weather at 16:00 so the low sun shows relief.

Each run records the GPU and frame times as the other paths do, P-022's pane and passing rate, and the interest metric's beats, gaps and coverage. `walk`, `ground` and `summit` run too, since the exaggeration changes every path. The headless runner gives the counts and the metric on lavapipe; the times come from Niklas's G14 run, with a command block as P-022's appendix has.

## Recommendation

1. Adopt the interest metric as defined, with its targets (D-309), measured first and before anything changes (WP-2.61).
2. Boost the 50 to 500 m band by the band-pass gain and spurs and hollows along the fall line, not by more noise (D-310).
3. Place small landforms as stamps: a point process per kind, gated by rock and climate, grouped, enumerable on the CPU and recorded in the graph (D-311). Drumlins and knolls move from the hill country's lattice and noise into stamps, more of them and smaller.
4. Merge P-022's meso and micro packages and P-017's micro-relief into this proposal; retire the micro-facets (D-312).
5. Build the human landscape now on the interim cultural regions, through the interface the history simulation will feed: field systems, terraces, walls and hedge banks, rut depth, riffles and banks. Hollow ways and road earthworks wait for phase 3 with P-036 (D-313).
6. Ponds in stamps now; brooks with the streams' package (D-314).
7. Hold D-289's frame target, with this proposal's parts stepped by the governor (D-315).

### Work packages

Each ends with the `ramble` run and its table in this proposal's appendix, renders before and after (`VIEWS=stand`, and new views from 2.7 m and from 300 m at a low sun), `docs/world-design.md` and `docs/visual-style.md` updated in the same commit, and `npm run check`.

1. **WP-2.61 Interest baseline.** The metric (`src/world/graph/interest.ts`: records, the detector, beats, gaps, coverage) with tests on synthetic routes; `tools/interest.preview.ts`; the `ramble` path; the metric in both benchmark runners; the CDLOD appearance factor of section 4. Changes no world. _Done when:_ the appendix holds the five seeds' zone tables and the paths' numbers, and a synthetic route with features every 60 m scores G50 = 11 s.
2. **WP-2.62 Relief at 50 to 500 m.** The band-pass gain and the dissection in the tile kernel, with their CPU twin and limits; the hill country's knolls and drumlins left in place until WP-2.63. A `GENERATOR_VERSION` bump; roads aligned anew; the bench paths laid out again. _Done when:_ the slope's 95th percentile and the relief within 500 m rise on the lowland windows of `tools/lowlands.preview.ts` within the limits of section 2, G50 on `ramble` falls, and Niklas signs off the low-sun renders.
3. **WP-2.63 Landform stamps: the framework and glacial and shield country.** Lattices, gates, groups, profiles, the kernels' evaluation and the CPU twin; the graph's records; drumlins and knolls as stamps; hummocks, kettle ponds with their water, eskers, moraines. _Done when:_ the GPU and the CPU agree on every stamp of a test region bit for bit, a drumlin swarm and a kame-and-kettle field render from 2.7 m and 300 m, and the metric improves on glaciated zones.
4. **WP-2.15 Landform stamps on slopes, rock and sand** (rescoped from P-017's package 6). Gullies, benches on soft rock and river terraces, talus fans, dunes, gorge rims (sinkholes, collapse sinkholes and tors move to P-040's WP-2.73 and WP-2.72, D-319); and the level-independent curvature for snow that D-248 moved here. _Done when:_ each kind renders in its own ground on three seeds, and Niklas signs off the look.
5. **WP-2.64 Fields and boundaries.** Field systems and boundary styles per cultural region; ridge-and-furrow with its analytic normal; terraces as an edit; the wall kit and its placement, clearance cairns; hedge banks (D-121, from WP-2.32). _Done when:_ a village of each field system renders from its road and from 300 m at a low sun, the walls hold their budget, and no terrace or bank enters a protected channel.
6. **WP-2.32 Meso relief** (P-022's package 4, kept). Levels 13 and 14, the meso field by kind of ground, the walker on the drawn triangle, cover grounded in the vertex shader; now also the ruts', potholes' and crown's depth and the hedge banks' detail. _Done when:_ P-022's targets (the largest flat pane under 4 m² on soft ground, the twin within 1 cm, the walker never blocked, the pop check at baseline) and the meso budget hold.
7. **WP-2.65 Streams.** Riffles and pools, cut banks and bars, stream boulders; brooks if D-314 says so. After WP-2.6, whose fords and stepping stones it shares. _Done when:_ a stream walked along its bank shows riffles, a cut bank and boulders within a minute, and no stream edit raises ground in a protected channel.
8. **WP-2.34 Micro detail** (P-022's package 6, rescoped). Marks in lists per level-12 tile, shader pebbles, color per cell, in the painted look; the micro-facets removed. _Done when:_ P-022's renders at the feet, the coplanarity check at zero and the micro budget hold.
9. **WP-2.66 Interest validation.** The zone tier's interest profile per route stretch; the metric on five seeds' zones against the targets, with the failing stretches listed and rendered; the director's nudges recorded for phase 4, none built. _Done when:_ at least 80% of zones meet G90 ≤ 20 s and Q ≤ 15% on five seeds, or the appendix says which kind of ground fails and why.

WP-2.67 was reserved and is not used.

### Run order

Superseded as a recommendation by D-319, one run order for P-039 and P-040 (macro terrain first: WP-2.62 and WP-2.63 after P-040's WP-2.69 to WP-2.71, all before WP-2.51). The earlier proposal for D-316: WP-2.61 next after WP-2.60, since it measures and changes nothing; WP-2.62 and WP-2.63 before WP-2.51, so the painted light and the brushwork (WP-2.53, whose strokes follow the drainage, D-292) are judged on the ground they will paint; WP-2.15, WP-2.64 and WP-2.32 where WP-2.15 and WP-2.32 stand today (after WP-2.5); WP-2.65 after WP-2.6; WP-2.34 where it stands; WP-2.66 after WP-2.8, so vignettes and dioramas count.

### Decisions

- **D-309** holds: the metric and its targets as defined.
- **D-310** holds: the band-pass gain and fall-line dissection, within the limits.
- **D-311** holds: stamps as a point process with records in the graph, nudged by the director in phase 4.
- **D-312** holds: the merge; the micro-facets retire.
- **D-313** open: the human landscape now, on the interim cultural regions; hollow ways with phase 3. Recommended.
- **D-314** open: ponds now (WP-2.63), brooks in WP-2.65. Recommended.
- **D-315** holds: D-289's target held; each package meets its line on the G14.
- **D-316** open: the run order, answered for both proposals together by D-319 (open).

## Decision

Niklas, 2026-12-06, in the brief:

- **D-307.** Interest density is a design target: something worth looking at within view every 10 to 20 seconds of travel along roads and paths, measured by a metric the director can compute by sampling paths, and used to validate generated zones. `docs/design.md`, Sections 4 and 7.
- **D-308.** Rock outcrop, cliff and overhang meshes are parked (section 6).

Niklas, 2026-12-06, reviewing the proposal: "Good finding on 3m grid; everything did feel empty. We should have lots of interesting shape of the ground." Small landforms are tracked so the director can use them and nudge them if needed; "we do need more variety"; the world takes shape from terrain features; the interest metric "sounds good"; the micro-facets retire ("we should be able to have interesting details anyway"); outcrops and overhangs wait, since "we want a good base heightfield" first; on the frame budget, "your recommendation is fair, but we really need this to work". Recorded as D-309 to D-312 and D-315 (holds). D-313, D-314 and D-316 stay open.

## References

- G. Cullen, _Townscape_, Architectural Press, 1961 (serial vision).
- K. Lynch, _The Image of the City_, MIT Press, 1960 (landmarks, edges and paths as what travelers remember).
- L. B. Leopold, M. G. Wolman and J. P. Miller, _Fluvial Processes in Geomorphology_, Freeman, 1964 (pool-and-riffle spacing of five to seven widths).
- C. D. Clark, A. L. C. Hughes, S. L. Greenwood, M. Spagnolo and F. S. L. Ng, "Size and Shape Characteristics of Drumlins", _Quaternary Science Reviews_ 28, 2009.
- J. T. Hack and J. C. Goodlett, _Geomorphology and Forest Ecology of a Mountain Region in the Central Appalachians_, U.S. Geological Survey Professional Paper 347, 1960 (hollows and noses on hillsides).
- P-016, section 5 (vignettes and dioramas); P-017 (micro-relief, local variation); P-022 (ground detail); P-026, section 8 (legibility, reveals); P-032 (rolling lowlands); P-036 (roads that fit the ground).

## Appendix: measurements

### WP-2.61: the baseline (2026-12-11)

Measured before anything changes, on generator version 19, on lavapipe in a cloud session. The metric itself is the same on every machine. The frame times are not; Niklas's G14 run gives those (the command block below).

#### Summary

- **Zones.** No zone meets the target. 0 of 40 meet G90 ≤ 20 s and Q ≤ 15% (eight zones on each of five seeds, 4612 km of road and track).
  - With the canopy as occluder (D-467), the medians over the zones are G50 29.1 s, G90 142.5 s, Q 94% and coverage 34%. Only one zone has G50 ≤ 12 s.
  - Without the canopy, the medians are G50 19.1 s, G90 76.4 s, Q 85% and coverage 81%.
  - The best zone is seed 14's Bagrepria Highlands (temperate grassland, old mountains): G50 13.6 s and G90 63.6 s, or 12.7 s and 52.7 s without the canopy. Even that zone is three times over the G90 target.
  - What finds features is the detector. Of 17,362 beats, rises make 36% and hollows 29%, then forest edges 15%, hamlets 8% and reveals 8%.
  - Villages, streams, copses, shores, bridges, towns, crossings, clearings and ponds together make 4%. Streams and ponds are rare because the level-6 tiles carry only the larger rivers and lakes.
  - The jungles and rainforests are worst: G90 of 127 to 412 s with the canopy, because the trees hide everything that is not an edge or a clearing.
  - Open, rough ground does best: moors, cold desert, tundra and the highlands, at G50 of 12 to 20 s.
- **The `ramble` path.** 11 beats in 1.77 km: G50 14.5 s, G90 68.2 s, Gmax 104.5 s, Q 81%, coverage 80%. Its glaciated till is near the zones' best, and still four times over G90.
- **The appearance factor.** On `ramble`, CDLOD draws a form of wavelength λ (two vertices across it) out to about 53 λ for λ from 12 to 100 m, and to 27 λ for 6 m.
  - The metric's legibility reach is lower. A form λ wide and λ/4 high reaches 24 px at about 24 λ, or 36 λ against the sky.
  - So the mesh already holds every form the metric counts by the time it becomes legible. Section 4's fear of forms that appear late does not bite at today's error share (D-144).
  - The 6 m forms are the exception. Their reach equals the level-12 mesh's 160 m, and a 3 m tall rise of that size is legible to about 140 m.

The baseline confirms P-039's premise: the ground is too smooth and too uniform between 6 and 500 m, not just too empty of records. The quiet share is the measure the packages must move, and the trees' share of the problem (the gap between the two readings) is the director's lever, not the terrain's.

#### The zones

`tools/interest.preview.ts` (`SEEDS=1983,4,6,9,14`, `ZONES=8`, defaults otherwise; D-468):

- For each seed, eight zones spread evenly over the ranking of zones with at least 20 km of road and track.
- Roads are aligned on level-5 tiles. Tracks stay on their graph lines.
- Heights, cover and water come from the level-6 tiles.
- The last column is the same run with `CANOPY=0`.
- Q is after the quiet-stretch exception. "Kinds" is the number of feature kinds that beat.
- No zone meets G90 ≤ 20 s and Q ≤ 15%, with or without the canopy.
- Each zone took 6 to 32 s on lavapipe (P-039's budget: 1 s per zone in a worker on a GPU).

**Seed 1983.**

| Zone                    | Biome, province                       |    km | Beats/min | G50 s | G90 s | Gmax s |   Q | Coverage | Kinds | Most beats                                       | No canopy: G50, G90, Q, coverage |
| ----------------------- | ------------------------------------- | ----: | --------: | ----: | ----: | -----: | --: | -------: | ----: | ------------------------------------------------ | -------------------------------- |
| 91 the Sal Jungle       | tropical seasonal forest, shield      | 349.7 |       0.6 |  42.7 | 273.2 |   1203 | 97% |      19% |     9 | forest edge 219, rise 183, hamlet 119, hollow 89 | 27.3, 84.5, 90%, 75%             |
| 635 the Greil Pinewoods | taiga, glaciated lowland              | 150.2 |       1.3 |  24.5 | 122.6 |    647 | 94% |      47% |     6 | rise 208, hollow 195, forest edge 75, hamlet 54  | 21.8, 88.5, 90%, 79%             |
| 581 the Bijaq Forest    | temperate rainforest, basin and range | 120.1 |       0.7 |  45.5 | 251.6 |    798 | 97% |      19% |     7 | rise 92, forest edge 52, hollow 39, hamlet 36    | 23.4, 78.8, 88%, 84%             |
| 71 the Sey Wilds        | tropical rainforest, karst platform   |  95.7 |       0.5 |  87.3 | 297.3 |    605 | 98% |      11% |     7 | rise 75, hollow 23, hamlet 20, forest edge 15    | 20.4, 76.4, 86%, 84%             |
| 114 the Duq Woods       | cloud forest, rift                    |  79.0 |       0.8 |  58.2 | 174.5 |    467 | 97% |      13% |     6 | rise 106, hollow 31, hamlet 20, forest edge 18   | 13.6, 54.1, 79%, 82%             |
| 126 the Naitkay Wilds   | tropical rainforest, rift             |  48.6 |       1.4 |  20.0 | 127.0 |    389 | 91% |      42% |     8 | rise 66, hollow 62, forest edge 33, reveal 22    | 17.3, 66.4, 84%, 82%             |
| 748 the Ziqjam Fells    | tundra, glaciated lowland             |  36.9 |       2.2 |  18.2 |  76.9 |    171 | 83% |      79% |     5 | hollow 106, rise 99, reveal 20, hamlet 12        | 18.2, 76.8, 84%, 79%             |
| 439 the Raanteil Taiga  | taiga, glaciated lowland              |  18.7 |       1.7 |  29.1 |  83.3 |    214 | 92% |      87% |     5 | rise 38, hollow 37, reveal 10, hamlet 8          | 29.1, 83.3, 92%, 87%             |

**Seed 4.**

| Zone                   | Biome, province                       |    km | Beats/min | G50 s | G90 s | Gmax s |   Q | Coverage | Kinds | Most beats                                       | No canopy: G50, G90, Q, coverage |
| ---------------------- | ------------------------------------- | ----: | --------: | ----: | ----: | -----: | --: | -------: | ----: | ------------------------------------------------ | -------------------------------- |
| 200 the Krecho Forest  | temperate rainforest, basin and range | 311.0 |       0.9 |  32.7 | 195.5 |    786 | 95% |      26% |    13 | rise 266, forest edge 217, hollow 150, hamlet 96 | 19.1, 71.8, 84%, 81%             |
| 29 the Nay Moors       | moorland and heath, rift              | 177.3 |       1.9 |  18.2 |  82.6 |    398 | 86% |      62% |     9 | rise 395, hollow 377, forest edge 118, reveal 91 | 15.5, 58.2, 79%, 86%             |
| 734 the Tozhate Veld   | savanna, shield                       | 127.0 |       1.5 |  26.4 | 118.5 |    296 | 91% |      65% |     7 | hollow 173, rise 167, forest edge 125, reveal 51 | 20.9, 75.6, 86%, 81%             |
| 728 the Pra Plains     | savanna, shield                       |  94.1 |       1.3 |  31.8 | 138.5 |    344 | 95% |      54% |     8 | rise 101, forest edge 94, hollow 78, hamlet 39   | 24.5, 80.0, 89%, 80%             |
| 321 the Graafak Plains | savanna, basin and range              |  75.0 |       0.8 |  48.2 | 190.2 |    757 | 97% |      43% |     7 | forest edge 52, rise 33, hollow 31, reveal 28    | 35.5, 195.5, 95%, 54%            |
| 772 the Sota Moors     | moorland and heath, karst platform    |  55.2 |       1.9 |  16.4 |  90.4 |    415 | 89% |      53% |     8 | rise 115, hollow 103, forest edge 33, reveal 31  | 13.6, 62.8, 80%, 87%             |
| 768 the Brosk Waste    | cold desert, karst platform           |  37.8 |       2.5 |  14.5 |  71.9 |    273 | 83% |      72% |     7 | rise 113, hollow 105, forest edge 27, reveal 18  | 13.6, 55.3, 78%, 89%             |
| 704 the Saryk Jungle   | tropical rainforest, volcanic arc     |  19.4 |       1.4 |  17.3 | 128.0 |    302 | 92% |      29% |     6 | rise 33, hollow 27, forest edge 13, reveal 6     | 11.8, 51.0, 76%, 82%             |

**Seed 6.**

| Zone                    | Biome, province                        |    km | Beats/min | G50 s | G90 s | Gmax s |   Q | Coverage | Kinds | Most beats                                        | No canopy: G50, G90, Q, coverage |
| ----------------------- | -------------------------------------- | ----: | --------: | ----: | ----: | -----: | --: | -------: | ----: | ------------------------------------------------- | -------------------------------- |
| 713 the Palliomo Forest | temperate forest, shield               | 319.8 |       0.9 |  38.3 | 183.8 |    672 | 95% |      32% |     9 | rise 263, forest edge 187, hollow 173, hamlet 123 | 23.6, 83.6, 88%, 80%             |
| 177 the Gath Uplands    | tropical rainforest, old mountains     | 162.9 |       1.1 |  24.5 | 152.5 |    575 | 94% |      22% |     9 | rise 228, hollow 136, forest edge 65, hamlet 35   | 13.6, 53.6, 78%, 85%             |
| 198 the Gur Wilds       | tropical rainforest, hotspot           | 114.2 |       1.0 |  28.2 | 161.5 |    495 | 95% |      30% |     9 | rise 133, hollow 100, forest edge 49, hamlet 43   | 17.1, 61.1, 82%, 86%             |
| 714 the Moldafe Sands   | cold desert, shield                    |  86.5 |       1.3 |  32.7 |  98.5 |    425 | 93% |      63% |     8 | hollow 142, rise 115, reveal 33, hamlet 23        | 25.0, 87.3, 89%, 79%             |
| 851 the Zorqay Waste    | cold desert, sedimentary basin         |  93.9 |       2.0 |  17.7 |  79.1 |    297 | 85% |      67% |    10 | hollow 233, rise 200, reveal 60, forest edge 33   | 18.2, 72.7, 85%, 73%             |
| 686 the Miofolne Jungle | tropical rainforest, sedimentary basin |  48.4 |       0.5 |  52.7 | 411.5 |    727 | 97% |      14% |     8 | hamlet 20, rise 16, forest edge 15, hollow 6      | 40.9, 132.7, 96%, 66%            |
| 70 the Soarat Forest    | temperate rainforest, shield           |  33.1 |       0.7 |  33.6 | 225.8 |    739 | 97% |      16% |     7 | rise 20, forest edge 18, hamlet 9, hollow 8       | 21.8, 81.8, 85%, 81%             |
| 870 the Qaara Woods     | temperate rainforest, shield           |  18.4 |       0.6 |  79.5 | 243.5 |    292 | 98% |       9% |     6 | rise 19, hamlet 6, hollow 4, forest edge 2        | 13.6, 59.5, 83%, 82%             |

**Seed 9.**

| Zone                      | Biome, province               |    km | Beats/min | G50 s | G90 s | Gmax s |   Q | Coverage | Kinds | Most beats                                        | No canopy: G50, G90, Q, coverage |
| ------------------------- | ----------------------------- | ----: | --------: | ----: | ----: | -----: | --: | -------: | ----: | ------------------------------------------------- | -------------------------------- |
| 882 the Graata Plains     | savanna, basin and range      | 467.6 |       2.0 |  20.0 |  78.2 |    356 | 87% |      73% |    10 | hollow 996, rise 993, forest edge 376, reveal 253 | 18.2, 64.5, 83%, 87%             |
| 303 the Rauk Taiga        | taiga, rift                   | 143.6 |       1.5 |  29.5 |  97.0 |    463 | 92% |      70% |    11 | hollow 273, rise 232, reveal 77, hamlet 35        | 29.5, 97.0, 92%, 70%             |
| 925 the Thukme Forest     | cloud forest, basin and range | 123.0 |       1.3 |  23.6 | 130.0 |    960 | 93% |      30% |     7 | rise 194, hollow 129, forest edge 85, reveal 36   | 13.6, 55.5, 79%, 82%             |
| 390 the Greirho Taiga     | taiga, basin and range        |  78.8 |       1.4 |  17.3 | 121.8 |    521 | 93% |      29% |     8 | rise 119, hollow 75, forest edge 64, hamlet 47    | 11.8, 53.4, 78%, 81%             |
| 318 the Skalast Pinewoods | taiga, basin and range        |  64.3 |       0.8 |  34.5 | 232.9 |    582 | 96% |      24% |     8 | rise 50, forest edge 44, hamlet 21, hollow 20     | 23.6, 80.6, 88%, 77%             |
| 534 the Drenen Fells      | tundra, basin and range       |  51.5 |       1.9 |  20.0 |  89.8 |    314 | 88% |      72% |     7 | rise 121, hollow 115, reveal 21, shore 18         | 20.0, 89.8, 88%, 72%             |
| 290 the Gurrar Barrens    | tundra, glaciated lowland     |  33.6 |       1.7 |  25.5 |  82.5 |    181 | 90% |      85% |     5 | hollow 73, rise 70, reveal 20, hamlet 8           | 25.5, 82.5, 90%, 85%             |
| 760 the Kair Uplands      | tundra, young collision range |  17.5 |       2.6 |  14.1 |  76.4 |    265 | 82% |      69% |     6 | hollow 58, rise 56, hamlet 8, reveal 7            | 12.7, 69.1, 77%, 77%             |

**Seed 14.**

| Zone                        | Biome, province                        |    km | Beats/min | G50 s | G90 s | Gmax s |   Q | Coverage | Kinds | Most beats                                        | No canopy: G50, G90, Q, coverage |
| --------------------------- | -------------------------------------- | ----: | --------: | ----: | ----: | -----: | --: | -------: | ----: | ------------------------------------------------- | -------------------------------- |
| 359 the Dern Forest         | temperate rainforest, shield           | 325.9 |       0.9 |  36.4 | 196.4 |    789 | 95% |      24% |    11 | rise 309, hollow 164, forest edge 152, hamlet 128 | 19.1, 71.8, 85%, 83%             |
| 718 the Bagrepria Highlands | temperate grassland, old mountains     | 199.4 |       2.6 |  13.6 |  63.6 |    574 | 83% |      70% |     8 | rise 614, hollow 587, forest edge 149, reveal 134 | 12.7, 52.7, 77%, 84%             |
| 283 the Sti Jungle          | tropical rainforest, basin and range   | 132.5 |       0.6 |  50.0 | 319.1 |    602 | 98% |      12% |     7 | rise 92, hamlet 54, hollow 37, forest edge 26     | 18.2, 82.7, 88%, 74%             |
| 810 the Dopria Wilds        | tropical rainforest, sedimentary basin | 108.4 |       0.6 |  52.7 | 233.1 |    875 | 98% |      12% |     9 | rise 78, hollow 42, forest edge 33, hamlet 32     | 16.4, 71.8, 84%, 81%             |
| 272 the Nebrern Wilds       | tropical rainforest, shield            |  85.5 |       0.9 |  39.9 | 160.9 |    585 | 96% |      34% |     7 | rise 66, forest edge 57, hollow 45, hamlet 29     | 28.2, 83.6, 91%, 81%             |
| 107 the Topre Jungle        | tropical seasonal forest, shield       |  63.2 |       1.0 |  28.2 | 165.5 |    746 | 95% |      37% |     7 | forest edge 51, rise 50, hollow 45, hamlet 16     | 24.5, 78.2, 88%, 84%             |
| 24 the Feri Jungle          | tropical rainforest, shield            |  25.3 |       0.7 |  50.9 | 254.5 |    438 | 97% |      14% |     7 | rise 23, forest edge 9, hamlet 7, hollow 4        | 22.7, 86.7, 89%, 80%             |
| 532 the Saurd Moors         | moorland and heath, glaciated lowland  |  18.2 |       1.3 |  11.8 | 142.5 |    408 | 94% |      26% |     7 | rise 24, hollow 21, forest edge 10, hamlet 7      | 12.7, 75.1, 80%, 78%             |

#### The benchmark paths

These come from the headless runner on lavapipe:

```
PATHS=<path> STEP=1 WARMUP=150 npx vitest run --config vitest.tools.config.ts tools/terrainBench.preview.ts
```

- The metric runs along each path's own route, sampled every 5 m at the path's eye.
- Heights come from the tiles the run left resident, with the global grid beyond them. The far sight rays (about 15,000 lookups per path) fall back to the global grid; the numbers were the same with a fallback of 0.
- Features come from the graph's records near the route and from the detector on the same ground.
- The runners have no water mask, so streams and ponds are not detected on the paths. Ramble's river crossing does not beat.
- The interest table follows the frame table in every runner's output. The browser runner gives the same table on the app's ground. It was not run here, since Chromium needs a GPU for the app.

| Path   |   Route | Beats | G50 s | G90 s | Gmax s |    Q | Coverage | Beats by kind                              |
| ------ | ------: | ----: | ----: | ----: | -----: | ---: | -------: | ------------------------------------------ |
| ramble | 1.77 km |    11 |  14.5 |  68.2 |  104.5 |  81% |      80% | hollow 6, rise 4, village 1                |
| walk   | 0.93 km |     7 |  18.6 |  63.2 |   83.6 |  92% |      53% | hollow 3, forest edge 2, rise 1, village 1 |
| ground | 0.93 km |     6 |  32.7 |  66.2 |   81.8 |  93% |      52% | hollow 3, forest edge 1, rise 1, village 1 |
| summit | 0.49 km |     1 |  90.0 |  90.0 |   90.0 | 100% |      24% | rise 1                                     |

- **`ramble`.**
  - It beats at the village, at a rise at 285 m along the track, and then in a cluster of rises and hollows between 860 and 1395 m on the open leg and toward the river.
  - Between 285 and 860 m (the end of the track and the start of the open leg) it has no beat for 104.5 s. The last 380 m up to the crest have none either.
  - The crest, where the sight distance grows to 1990 m, does not count as a reveal: the median of the five rays does not grow threefold within 50 m.
- **`walk` and `ground`.**
  - These are the same route at a 2.7 m and a 1.7 m eye.
  - The lower eye loses a forest edge's beat and moves the first gap from 29 to 33 s.
  - The longest gap, 82 to 84 s, runs from 235 m to 695 m over the open ground up to the forest edge at 675 m. The last 235 m in the forest are a gap of 42 s.
- **`summit`.**
  - This path climbs to the highest land and turns on the spot, so its one beat is a rise at the start.
  - The metric is for travel, not for a view that turns in place. The number is recorded as the paths' baseline and not judged against the targets.

Frame times on lavapipe (1.5 to 2.6 s per frame at the median) say nothing about the G14. They are in `tools/out/bench-<path>-2026-12-11-wp261.json` with the counts (triangles at the median 1.5 to 1.7 M, 35 to 37 draw calls on the ground paths).

#### The appearance factor

The headless runner reads the drawn tile's level along the view axis at 5 m to 10.24 km, every tenth frame of a path flown at the eye's height (`APPEAR_EVERY`), and turns the median mesh spacing into the distance D(λ) to which a wavelength λ is drawn with two vertices across it (D-470). The factor is D(λ)/λ.

On `ramble` after the full warmup (900 frames: the quadtree settled), at the default error share (D-144):

| Distance     | 5–160 m | 320 m | 640 m | 1.28 km | 2.56 km | 5.12 km | 10.24 km |
| ------------ | ------: | ----: | ----: | ------: | ------: | ------: | -------: |
| Level drawn  |      12 |    11 |    11 |      10 |       9 |       8 |        7 |
| Mesh spacing |   3.0 m | 6.0 m | 6.0 m |    12 m |    24 m |    48 m |     96 m |

| λ      |   6 m |  12 m |    25 m |    50 m |   100 m |     200 m |     400 m |
| ------ | ----: | ----: | ------: | ------: | ------: | --------: | --------: |
| D(λ)   | 160 m | 641 m | 1.34 km | 2.67 km | 5.34 km | ≥ 10.2 km | ≥ 10.2 km |
| Factor |    27 |    53 |      53 |      53 |      53 |      ≥ 51 |      ≥ 26 |

The level halves its spacing for every halving of distance, so the factor is constant, about 53 λ, once a level's reach is past its own first doubling. Level 12, the finest, reaches 160 m, so the 6 m forms stop at 27 λ.

A form λ wide and λ/4 high reaches the metric's 24 px at about 24 λ, or 36 λ against the sky, in fair weather. Every form the metric counts is therefore in the mesh before it becomes legible, with room to spare, except at 6 m and below. P-039's fallback there (an analytic normal in the shading until the mesh catches up) is needed only for the ridge-and-furrow and the meso band, as planned.

With a short warmup (150 frames) the quadtree has not settled on lavapipe, and the levels near the eye are one coarser (`walk` and `ground` read factors of 27 for 50 to 100 m). The G14's run, which settles in a few frames, gives the reference.

### On the G14 (Niklas)

The times come from the G14 at full screen (D-134). Run in _Standard_ GPU mode, plugged in, as for P-022. Each environment variable goes on its own line.

**0. The branch.**

```powershell
git fetch origin
git checkout claude/vigilant-bohr-26kl2c
npm install
```

**1. Headless**, on the four paths. The interest table follows the frame table.

```powershell
$env:PATHS = "ramble,walk,ground,summit"
$env:TAG = "wp261"
npx vitest run --config vitest.tools.config.ts tools/terrainBench.preview.ts
Remove-Item Env:TAG
```

**2. In the browser**, full screen, with the window kept in front. Start the server in a second PowerShell window:

```powershell
npm run build
npm run preview
```

Then run the benchmark in the first window:

```powershell
npm run bench
Remove-Item Env:PATHS
```

The results land in `tools/out/bench-<path>-<date>.json` and `tools/out/bench-<path>-<date>-browser.json`. Each holds an `interest` entry beside its frames. Paste the tables, or send the JSON files.

**3. The zone tables** (optional, about 15 minutes on a GPU; the same numbers on every machine):

```powershell
npx vitest run --config vitest.tools.config.ts tools/interest.preview.ts
$env:CANOPY = "0"
$env:OUT = "tools/out/interest-nocanopy"
npx vitest run --config vitest.tools.config.ts tools/interest.preview.ts
Remove-Item Env:CANOPY
Remove-Item Env:OUT
```

### WP-2.62: relief at 50 to 500 m (2026-12-11)

Generator 20 against 21, on lavapipe in a cloud session. The tile kernel's `microRelief` 0 gives generator 20's tiles bit for bit (the same tile hash), so every before here is the same code with the relief switched off (`TILE_TUNING=generator20`, or `OFF=microRelief` in the runners).

#### The lowland windows

`BEFORE=generator20 npx vitest run --config vitest.tools.config.ts tools/lowlands.preview.ts` (seeds 1983 and 4; `tools/out/wp262/lowlands/`). Slopes come from central differences over two samples at 47.9 m. The relief within 500 m is max − min over 11 samples. The change is the ground against generator 20.

| Window, seed 1983  | Slope p95    | Relief 500 m p95 | Steepest   | Over 100% | Change p95 |
| ------------------ | ------------ | ---------------- | ---------- | --------- | ---------: |
| vales (shale)      | 3.4 → 8.5%   | 17.9 → 33.4 m    | 20 → 36%   | 0 → 0     |      4.0 m |
| scarplands         | 16.6 → 23.1% | 89.8 → 98.3 m    | 49 → 55%   | 0 → 0     |      8.3 m |
| drumlins (till)    | 26.7 → 28.5% | 60.7 → 70.2 m    | 53 → 65%   | 0 → 0     |      7.8 m |
| knolls (granite)   | 4.6 → 9.3%   | 23.0 → 30.3 m    | 9 → 25%    | 0 → 0     |      4.1 m |
| foothills (basalt) | 47.8 → 55.8% | 214.5 → 236.6 m  | 101 → 131% | 0 → 0.16% |     18.9 m |
| rolling (basalt)   | 13.3 → 19.8% | 58.6 → 69.8 m    | 34 → 51%   | 0 → 0     |      8.1 m |
| plains             | 2.2 → 2.5%   | 12.6 → 12.9 m    | 24 → 24%   | 0 → 0     |      0.4 m |
| floodplain         | 4.3 → 5.2%   | 20.9 → 22.6 m    | 8 → 15%    | 0 → 0     |      1.5 m |
| **seed 4, downs**  | 22.3 → 27.6% | 103.3 → 117.6 m  | 51 → 82%   | 0 → 0     |     10.4 m |

- **The surveys.** These are 48 windows of 4.6 km per seed.
  - Seed 1983: the slope p95 (the windows' mean) goes from 11 to 15%, and the relief within 500 m from 39.8 to 46.2 m. No sample is over 100%. The change is 7.1 m at the 95th percentile of all samples (12.6 m at the 99th), with 14.7 m in the worst window.
  - Seed 4: 9 → 12% and 39.6 → 44.7 m, no sample over 100%. The change is 6.2 m at the 95th percentile (12.5 m at the 99th), with 18.0 m in the worst window.
- **The limits.**
  - At most 25 m at the 95th percentile: held everywhere. The worst window is 18.9 m, in the basalt foothills.
  - No slope over 45° on soft ground: held. The only samples over 100% are 0.16% of the basalt foothills, which are hard rock and steep before (101%) (D-481).
  - None in channels, floodplains, folds or corridors: the floodplain window changes 1.5 m at its 95th percentile. That is the valley sides inside the window; its flat belt's slope p95 stays at 5.0%. The 80 settlements in hill country on the two seeds change 0.0 m within their built-up radius. The road corridors are edits applied after the tiles (Rule 12), so they flatten the new relief as they did the old.
- **The GPU test.** `tests/gpu/tileSynth.test.ts` checks on Dawn that the change's 95th percentile is at most 25 m, that the ground is steeper on at least a quarter of the tiles, and that no sample that was under 100% goes over it.
- **The twin.** The self-test `micro-relief (band-pass gain, hollows; WP-2.62)` passes: the CPU twin (`src/world/gpu/microRelief.ts`) and the kernel agree within 1e-5 on the band and the gain and within 0.03 m on the hollows, over 4096 random points.

#### The zones

`OUT=tools/out/wp262/interest npx vitest run --config vitest.tools.config.ts tools/interest.preview.ts`, the same zones as WP-2.61's (with the canopy), generator 19/20 → 21:

- **Medians over the 40 zones.** G50 goes from 28.6 to 20.5 s and G90 from 140.5 to 111.5 s. The excused quiet share Q goes from 94 to 92%, and coverage from 33 to 37%. (These medians are of 40 values, the middle two averaged.)
- **Per zone.** G90 falls in all 40 zones and G50 in 35. The beats go from 17,362 to 23,482, almost all of them rises and hollows.
- **Against the target.** Still no zone meets G90 ≤ 20 s and Q ≤ 15%.
  - The best is still the Bagrepria Highlands, at G50 10.9 s and G90 56.4 s.
  - The largest gains are in the forested zones whose ground was smooth. The Sey Wilds' G90 goes from 297 to 154 s, and the Bijaq Forest's from 252 to 146 s.
- **Where G50 rose.** Five zones rose by 1 to 6 s while their G90 fell:
  - the Saryk Jungle, the Soarat Forest, the Greirho Taiga, the Kair Uplands and the Saurd Moors.
  - In these, the habituation merges beats that came close together.
- The relief does what P-039 asks of it at 50 to 500 m. Most of the remaining gap belongs to the stamps, the fields and the streams (WP-2.63 to WP-2.65) and to the canopy.

| Seed | Zone                        |       G50 s |         G90 s |        Q | Coverage |       Beats |        Rises, hollows |
| ---: | --------------------------- | ----------: | ------------: | -------: | -------: | ----------: | --------------------: |
| 1983 | 91 the Sal Jungle           | 42.7 → 39.1 | 273.2 → 186.4 | 97 → 96% | 19 → 20% |   680 → 846 |    183, 89 → 292, 151 |
| 1983 | 635 the Greil Pinewoods     | 24.5 → 15.5 |  122.6 → 84.7 | 94 → 89% | 47 → 47% |   586 → 892 |   208, 195 → 377, 262 |
| 1983 | 581 the Bijaq Forest        | 45.5 → 36.8 | 251.6 → 146.3 | 97 → 95% | 19 → 22% |   241 → 385 |      92, 39 → 186, 86 |
| 1983 | 71 the Sey Wilds            | 87.3 → 51.4 | 297.3 → 153.5 | 98 → 97% | 11 → 14% |   143 → 245 |      75, 23 → 159, 40 |
| 1983 | 114 the Duq Woods           | 58.2 → 49.1 | 174.5 → 168.5 | 97 → 97% | 13 → 11% |   184 → 204 |     106, 31 → 112, 40 |
| 1983 | 126 the Naitkay Wilds       | 20.0 → 18.2 |  127.0 → 81.5 | 91 → 90% | 42 → 47% |   207 → 314 |      66, 62 → 141, 81 |
| 1983 | 748 the Ziqjam Fells        | 18.2 → 11.8 |   76.9 → 49.1 | 83 → 83% | 79 → 75% |   242 → 369 |    99, 106 → 175, 137 |
| 1983 | 439 the Raanteil Taiga      | 29.1 → 17.3 |   83.3 → 66.1 | 92 → 84% | 87 → 85% |    94 → 137 |       38, 37 → 60, 50 |
|    4 | 200 the Krecho Forest       | 32.7 → 30.9 | 195.5 → 145.0 | 95 → 94% | 26 → 27% |  860 → 1062 |   266, 150 → 396, 202 |
|    4 | 29 the Nay Moors            | 18.2 → 12.3 |   82.6 → 57.3 | 86 → 84% | 62 → 62% | 1036 → 1478 |   395, 377 → 644, 487 |
|    4 | 734 the Tozhate Veld        | 26.4 → 18.2 |  118.5 → 84.5 | 91 → 86% | 65 → 72% |   562 → 759 |   167, 173 → 271, 249 |
|    4 | 728 the Pra Plains          | 31.8 → 20.0 |  138.5 → 88.8 | 95 → 89% | 54 → 62% |   358 → 506 |    101, 78 → 193, 129 |
|    4 | 321 the Graafak Plains      | 48.2 → 30.0 | 190.2 → 186.4 | 97 → 95% | 43 → 51% |   174 → 216 |       33, 31 → 55, 46 |
|    4 | 772 the Sota Moors          | 16.4 → 12.7 |   90.4 → 73.1 | 89 → 88% | 53 → 51% |   314 → 398 |   115, 103 → 174, 119 |
|    4 | 768 the Brosk Waste         | 14.5 → 12.7 |   71.9 → 67.3 | 83 → 84% | 72 → 68% |   285 → 320 |   113, 105 → 141, 108 |
|    4 | 704 the Saryk Jungle        | 17.3 → 19.1 | 128.0 → 127.6 | 92 → 91% | 29 → 28% |     84 → 92 |       33, 27 → 37, 28 |
|    6 | 713 the Palliomo Forest     | 38.3 → 28.2 | 183.8 → 133.3 | 95 → 93% | 32 → 37% |  865 → 1217 |   263, 173 → 477, 271 |
|    6 | 177 the Gath Uplands        | 24.5 → 20.9 | 152.5 → 128.2 | 94 → 93% | 22 → 23% |   525 → 637 |   228, 136 → 281, 183 |
|    6 | 198 the Gur Wilds           | 28.2 → 26.4 | 161.5 → 117.3 | 95 → 93% | 30 → 32% |   345 → 463 |   133, 100 → 213, 130 |
|    6 | 851 the Zorqay Waste        | 17.7 → 14.5 |   79.1 → 58.2 | 85 → 84% | 67 → 70% |   578 → 725 |   200, 233 → 301, 269 |
|    6 | 714 the Moldafe Sands       | 32.7 → 23.6 |   98.5 → 89.7 | 93 → 90% | 63 → 65% |   343 → 406 |   115, 142 → 149, 167 |
|    6 | 686 the Miofolne Jungle     | 52.7 → 50.9 | 411.5 → 224.5 | 97 → 97% | 14 → 16% |     67 → 98 |        16, 6 → 42, 12 |
|    6 | 70 the Soarat Forest        | 33.6 → 39.5 | 225.8 → 194.1 | 97 → 97% | 16 → 16% |     66 → 81 |        20, 8 → 31, 12 |
|    6 | 870 the Qaara Woods         | 79.5 → 50.9 | 243.5 → 209.5 | 98 → 96% |  9 → 10% |     34 → 43 |         19, 4 → 25, 7 |
|    9 | 882 the Graata Plains       | 20.0 → 13.6 |   78.2 → 56.4 | 87 → 83% | 73 → 76% | 2890 → 3945 | 993, 996 → 1653, 1257 |
|    9 | 303 the Rauk Taiga          | 29.5 → 16.4 |   97.0 → 56.4 | 92 → 82% | 70 → 86% |  667 → 1182 |   232, 273 → 525, 446 |
|    9 | 925 the Thukme Forest       | 23.6 → 17.3 | 130.0 → 109.5 | 93 → 92% | 30 → 28% |   480 → 612 |   194, 129 → 261, 184 |
|    9 | 390 the Greirho Taiga       | 17.3 → 18.2 |  121.8 → 88.5 | 93 → 91% | 29 → 29% |   330 → 432 |    119, 75 → 182, 111 |
|    9 | 318 the Skalast Pinewoods   | 34.5 → 22.7 | 232.9 → 169.5 | 96 → 94% | 24 → 28% |   158 → 235 |       50, 20 → 95, 50 |
|    9 | 534 the Drenen Fells        | 20.0 → 17.3 |   89.8 → 58.8 | 88 → 83% | 72 → 77% |   290 → 432 |   121, 115 → 187, 148 |
|    9 | 290 the Gurrar Barrens      | 25.5 → 13.2 |   82.5 → 50.9 | 90 → 82% | 85 → 86% |   174 → 313 |     70, 73 → 160, 102 |
|    9 | 760 the Kair Uplands        | 14.1 → 15.8 |   76.4 → 69.9 | 82 → 87% | 69 → 67% |   136 → 142 |       56, 58 → 62, 54 |
|   14 | 359 the Dern Forest         | 36.4 → 32.7 | 196.4 → 142.7 | 95 → 94% | 24 → 27% |  842 → 1144 |   309, 164 → 505, 258 |
|   14 | 718 the Bagrepria Highlands | 13.6 → 10.9 |   63.6 → 56.4 | 83 → 82% | 70 → 66% | 1557 → 1830 |   614, 587 → 776, 630 |
|   14 | 283 the Sti Jungle          | 50.0 → 43.6 | 319.1 → 205.4 | 98 → 97% | 12 → 12% |   226 → 307 |      92, 37 → 155, 53 |
|   14 | 810 the Dopria Wilds        | 52.7 → 45.9 | 233.1 → 172.8 | 98 → 97% | 12 → 14% |   204 → 294 |      78, 42 → 144, 63 |
|   14 | 272 the Nebrern Wilds       | 39.9 → 26.4 | 160.9 → 141.8 | 96 → 94% | 34 → 38% |   224 → 299 |      66, 45 → 113, 68 |
|   14 | 107 the Topre Jungle        | 28.2 → 27.3 | 165.5 → 109.1 | 95 → 93% | 37 → 44% |   189 → 281 |      50, 45 → 114, 71 |
|   14 | 24 the Feri Jungle          | 50.9 → 45.5 | 254.5 → 173.3 | 97 → 97% | 14 → 14% |     50 → 57 |        23, 4 → 27, 11 |
|   14 | 532 the Saurd Moors         | 11.8 → 13.6 | 142.5 → 113.6 | 94 → 92% | 26 → 28% |     72 → 84 |       24, 21 → 32, 22 |

#### The benchmark paths

These come from the headless runner on lavapipe, with the same settings before and after: `PATHS=<path> STEP=1 WARMUP=150`. The short warmup is as in WP-2.61. The before is the branch's last commit before the relief, in a worktree; it reproduces WP-2.61's numbers exactly. The paths were laid out again at generator 21 (`tools/bench.paths.preview.ts`). `ramble` keeps its route. The walk's forest edge moved from 675 to 625 m.

| Path   | Route          |   Beats |       G50 s |       G90 s |        Gmax s |        Q | Coverage | Triangles, p50 |
| ------ | -------------- | ------: | ----------: | ----------: | ------------: | -------: | -------: | -------------: |
| ramble | 1.77 km        | 11 → 10 | 14.5 → 13.2 | 68.2 → 74.1 | 104.5 → 102.7 | 81 → 81% | 80 → 78% |  1.69 → 1.56 M |
| walk   | 0.93 → 0.88 km |   7 → 7 |  18.6 → 6.4 | 63.2 → 83.5 |  83.6 → 117.3 | 92 → 94% | 53 → 63% |  1.51 → 1.52 M |
| ground | 0.93 → 0.88 km |   6 → 7 |  32.7 → 7.3 | 66.2 → 82.4 |  81.8 → 115.5 | 93 → 93% | 52 → 63% |  1.62 → 1.66 M |

- **`ramble`.** The median gap falls from 14.5 to 13.2 s, which meets the done-when. The long gap at the end of the track remains (now 320 to 885 m, 102.7 s). So does the last 390 m up to the crest. A second rise now beats at 320 m. The hollows near the river are fewer by one, so G90 rises.
- **`walk`.** The re-laid route is 50 m shorter (the forest edge is nearer). It gains a rise and a copse, and G50 falls to 6.4 s. The open climb to the forest edge is now one gap of 117 s.
- **`ground`.** This is the walk's route at the 1.7 m eye, with the same gains as the walk. G50 falls from 32.7 to 7.3 s, and the open climb's gap is 115.5 s.
- **Triangles.** At the median the count changes from −8% (ramble) to +3% (ground). The relief's line in section 7 (≤ +20%) holds on lavapipe.

#### The renders

These are in `tools/out/wp262/` (`index.md`, `pairs-1.png` to `pairs-10.png`), seed 1983, generator 20 left and 21 right.

- The lowland windows' drumlins, rolling ground and vales, each from 2.7 m and from 300 m with the sun 20° up (`VIEWS=lowlands LOWLAND_SHOTS=eye,air`).
- `VIEWS=stand`, P-022's standing views at 11:00 and at a low sun.

The drumlin country changes most. From 300 m the ground between the drumlins is cut into spurs and hollows down every slope, and a hollow in the foreground holds a small pool. From 2.7 m the skyline gains a shoulder and a dip. The rolling ground and the vales change less. The standing views, on level ground by water and roads, barely change.

#### Kernel cost

The tile synthesis time was not measured. Lavapipe was busy with the benches throughout, and a timing there says little about the G14. The G14's headless run with and without `OFF=microRelief` gives the GPU time; section 7's ≤ +30% for the synthesis is to be read from `TIMING=1` in `tools/lowlands.preview.ts` on an idle machine.

### On the G14 (Niklas), WP-2.62

Run this at full screen, in _Standard_ GPU mode, plugged in. Each environment variable goes on its own line. The relief's line in section 7 is ≤ 0.4 ms GPU at the median, ≤ +20% triangles and tile synthesis ≤ +30%. `OFF=microRelief` draws generator 20's tiles on the same world for the difference.

**0. The branch.**

```powershell
git fetch origin
git checkout claude/vigilant-bohr-26kl2c
npm install
```

**1. Headless**, with and without the relief.

```powershell
$env:PATHS = "ramble,walk,ground,glide,summit"
$env:TAG = "wp262"
npx vitest run --config vitest.tools.config.ts tools/terrainBench.preview.ts
$env:OFF = "microRelief"
$env:TAG = "wp262-off"
npx vitest run --config vitest.tools.config.ts tools/terrainBench.preview.ts
Remove-Item Env:OFF
Remove-Item Env:TAG
```

**2. In the browser.** Start the server in a second PowerShell window:

```powershell
npm run build
npm run preview
```

Then, in the first window, with the browser window kept in front:

```powershell
$env:TAG = "wp262"
npm run bench
$env:OFF = "microRelief"
$env:TAG = "wp262-off"
npm run bench
Remove-Item Env:OFF
Remove-Item Env:TAG
Remove-Item Env:PATHS
```

The app's world cache regenerates at generator 21 on the first run, and the roads align anew; let that finish before the bench. Paste the tables, or send `tools/out/bench-*-wp262*.json`.

### WP-2.63: landform stamps, glacial and shield country (2026-12-11)

Generator 21 against 22, on lavapipe in a cloud session, on the branch before WP-2.89's merge; merged with main's 23, the stamps ship as generator 24. `landformStamps` 0 gives generator 21's tiles bit for bit: 27 tiles of levels 4 to 6 hash the same with `OFF=stamps` as at generator 21's commit. So every before here is the same code with the stamps switched off (`TILE_TUNING=generator21`, or `OFF=stamps` in the runners).

#### The agreement

- **The self-test.** `landform stamps (candidates bit for bit, rises, kettles; WP-2.63)` checks the kernel against `landforms.ts`:
  - all 16,272 lattice candidates of a synthetic test region agree bit for bit (916 stamps). The region's gates flag one cell in sixteen as wet, settled, steep, by the shore, on the ice sheet or on a mountainside;
  - at 4,096 random points (1,015 on a rise, 46 on a pond) the rises, the kettles' ground and the water level agree within the test's tolerances (3% of the height for the rises and the kettles' ground, 0.03 m for the water). Before the final gates, the largest errors were 0.022 m, 0.016 m and 7e-6 m.

  The profiles are float, and the decision is integer.

- **The GPU test.** The WP-2.63 test in `tests/gpu/tileSynth.test.ts` runs on 24 level-6 tiles:
  - 1,666 of the CPU's 1,801 larger rises stand in the tiles by a quarter of their height or more;
  - 317 of the 324 kettles checked hold water, and 2,707 samples are newly under water;
  - the change is 11.7 m at the 95th percentile;
  - no sample on soft ground goes newly over 100%. One sample already at 45° moves by less than 0.002, and the test counts that as a tie.

#### The lowland windows

`BEFORE=generator21 BEFORE_NAME=21 AFTER_NAME=22 npx vitest run --config vitest.tools.config.ts tools/lowlands.preview.ts` (seeds 1983 and 4; `tools/out/wp263/lowlands/`). The measures are WP-2.62's.

| Window, seed 1983  | Slope p95    | Relief 500 m p95 | Steepest   | Over 100%    | Change p95 |
| ------------------ | ------------ | ---------------- | ---------- | ------------ | ---------: |
| vales (shale)      | 8.5 → 8.5%   | 33.4 → 33.4 m    | 36 → 36%   | 0 → 0        |      0.0 m |
| scarplands         | 23.1 → 21.5% | 98.3 → 94.5 m    | 55 → 57%   | 0 → 0        |      5.3 m |
| drumlins (till)    | 25.9 → 22.5% | 62.5 → 57.6 m    | 57 → 41%   | 0 → 0        |     31.8 m |
| knolls (granite)   | 13.6 → 16.2% | 54.4 → 58.7 m    | 34 → 61%   | 0 → 0        |      0.0 m |
| foothills (basalt) | 55.8 → 55.8% | 236.6 → 236.6 m  | 131 → 131% | 0.16 → 0.16% |      0.0 m |
| rolling (basalt)   | 19.8 → 19.8% | 69.8 → 69.8 m    | 51 → 51%   | 0 → 0        |      0.0 m |
| plains             | 2.5 → 2.5%   | 12.9 → 12.9 m    | 24 → 24%   | 0 → 0        |      0.0 m |
| floodplain         | 5.2 → 5.2%   | 22.6 → 22.6 m    | 15 → 15%   | 0 → 0        |      0.0 m |
| **seed 4, downs**  | 27.6 → 25.7% | 117.6 → 113.1 m  | 82 → 72%   | 0 → 0        |      5.2 m |

- **The drumlin window loses relief.** The hill country's drumlin lattice covered the whole till with whalebacks up to 55 m high, 600 m apart. The stamps gather drumlins into swarms of 3.5 to 6 km, with open ground between them, so:
  - the slope p95 falls from 25.9 to 22.5%;
  - the steepest slope falls from 57 to 41%;
  - the relief within 500 m falls from 62.5 to 57.6 m.

  The renders show what this buys: rows of streamlined forms along the ice where there were blotchy swells (`pairs-3.png`). The change there, 31.8 m at the 95th percentile, is over WP-2.62's 25 m (D-489). It is the old forms going, not the new ones overshooting.

- **The knolls** gain relief (54.4 → 58.7 m) and a steepest slope of 61% on granite. The share of the window the tool counts as hill country rises from 48 to 83%.
- **The scarplands and the downs** lose a little (23.1 → 21.5% and 27.6 → 25.7%). Both lie at 51 to 53° south, and the loss is probably the hollows damped where the ice reached (D-480 b); the stamps' records there were not counted.
- **The surveys** (48 windows of 4.6 km per seed):
  - Seed 1983: the slope p95 (the windows' mean) goes from 15 to 11%, and the relief within 500 m from 46.2 to 43.1 m. The share over 10% goes from 17 to 11%. No sample is over 100%. The change is 12.9 m at the 95th percentile of all samples (39.2 m at the 99th). The worst window changes 50.7 m.
  - Seed 4: 12 → 12% and 44.7 → 45.4 m. The change is 3.9 m (20.2 m at the 99th), and the worst window 45.9 m.

  Seed 1983's lowlands are mostly glaciated, so its loss is the drumlin lattice and the damped hollows together. The interest metric below is the measure P-039 sets for this.

- **The limits.**
  - At most 25 m at the 95th percentile: held in the surveys (12.9 and 3.9 m) and in every window but the drumlins' (D-489).
  - No slope over 45° on soft ground: held. The only samples over 100% are the basalt foothills' 0.16%, unchanged.
  - Settlements: the 80 settlements in hill country on the two seeds change 0.0 m within their built-up radius.
  - The road corridors are cut after the stamps (Rule 12). Kettles are gated off within a settlement's fold and a kettle's reach of it, but not off roads (D-488).
- **Kernel cost.** Lavapipe's timing of 16 level-6 tiles (`TIMING`, median of three rounds) scatters more than the stamps' share:
  - seed 1983's windows: 65.1 → 91.6 ms a tile in one run, 67.1 → 60.9 ms in the final one;
  - seed 4: 70.1 → 68.7 ms and 58.3 → 64.4 ms.

  Section 7's +30% is to be read on the G14 (D-489).

#### The zones

`GLACIATED=1 ZONES=4 npx vitest run --config vitest.tools.config.ts tools/interest.preview.ts`: four zones per seed on the five seeds, whose land has a mean glaciation of 0.4 or more (`tools/out/wp263/interest-before/` with `TILE_TUNING=generator21`, `interest-after/`).

Every before here is generator 21 read with the tools' water as the app's bench reads it: a sample under the tile's own lake level is water (`tools/interestTiles.ts`, WP-2.63). This changes generator 21's numbers only slightly: G90 medians 72.7 against 72.4 s. Medians are over the 20 zones, with the middle two averaged.

- **As built.**
  - G50 goes from 15.0 to 15.5 s, and G90 from 72.4 to 75.0 s.
  - The excused quiet share goes from 86 to 87%, and coverage from 64 to 66%.
  - G90 falls in 5 zones of 20 and G50 in 7. The beats fall from 14,405 to 14,187.
  - No zone meets the target.
  - The metric does not improve. The done-when is not met (D-489).
- **With the hollows undamped** (`TILE_TUNING={"hollowGlacial":[0.4,0.85,1]}`, `interest-undamped/`): the stamps as built, without D-480 (b).
  - G50 goes from 15.0 to 14.5 s, and G90 from 72.4 to 69.3 s.
  - The excused quiet share goes from 86 to 85%, and coverage from 64 to 66%.
  - G90 falls in 19 zones of 20 and G50 in 12. The beats rise to 15,164.
- **So the stamps raise the metric, and the damping of the hollows costs more than they add.**
  - The damping applies wherever the ice reached.
  - The stamps stand only where their gates hold. Zones where the gates mostly fail lose rises and hollows and gain few stamps: the Diotria Downs (karst platform; rises 762 → 693), and the Kan Steppe and the Gaahel Pinewoods (basin and range).
  - The zones whose gates hold gain both ways, for example the Shan Heath: G90 113.6 → 92.4 s, and its rises 150 → 202.
  - D-489 asks whether to damp only where the stamps stand.
- **Kettle ponds** count in 4 of the 20 zones, 2 to 9 each.

#### The benchmark paths

The headless runner on lavapipe, `PATHS=ramble,walk,ground STEP=1 WARMUP=150`, the short warmup as in WP-2.61 and WP-2.62, with `OFF=stamps` (generator 21's tiles) against generator 22, on the paths as laid out at 22 (`tools/out/wp263/bench/`). These runs were made on the branch before WP-2.89's merge (generator 23 on main). The paths were laid out again after the merge, at 24. `ramble` takes the route measured here (village 2061, 1.78 km) in place of main's at 23 (village 1153, 2.38 km). The other paths keep their routes.

| Path   |   Beats |       G50 s |       G90 s |        Gmax s |        Q | Coverage | Triangles, p50 |
| ------ | ------: | ----------: | ----------: | ------------: | -------: | -------: | -------------: |
| ramble | 10 → 10 | 13.2 → 17.3 | 74.1 → 72.1 | 102.7 → 107.3 | 81 → 81% | 78 → 79% |  1.68 → 1.72 M |
| walk   |   7 → 8 |   6.4 → 6.8 | 83.5 → 70.9 | 117.3 → 110.9 | 94 → 89% | 63 → 68% |  1.60 → 1.69 M |
| ground |   7 → 8 |   7.3 → 6.8 | 82.4 → 70.9 | 115.5 → 110.0 | 93 → 89% | 63 → 64% |  1.70 → 1.70 M |

- **`ramble`.**
  - **What it gains.** G90 falls from 74.1 to 72.1 s.
  - **What it loses.** Its two early rises at 295 and 320 m merge into one at 285 m, so G50 rises from 13.2 to 17.3 s. The long gap to 875 m stays.
- **`walk` and `ground`.** Each gains a hollow at the forest's edge (270 m). G90 falls from 83 to 71 s, and Q from 94 to 89%.
- **Triangles** at the median change by +0 to +6%, within section 7's +20%.
- **Frame times** on lavapipe were not compared, since other jobs ran beside these runs. The G14's block measures the GPU's share.

#### The renders

The renders are in `tools/out/wp263/`: `index.md`, `pairs-1.png` to `pairs-3.png`, and `thaw/`. They show seed 1983, generator 21 left and 22 right. Each view is shot from 2.7 m and from 300 m with the sun 20° up from the side (`VIEWS=lowlands LOWLAND_SHOTS=eye,air`). The views are:

- WP-2.62's drumlin view;
- the drumlin swarm and the kame-and-kettle field that `tools/stampViews.preview.ts` finds on open ground outside the tundra, the ice sheet and the alpine belt (`stamp-views.json`: 82 drumlins within 1.5 km; 79 kettles and kames with 197 samples under water).

What they show:

- **The swarm.** From 300 m: rows of whalebacks along the ice's flow, with streamlined shadows, where there were soft swells with no direction. From 2.7 m: a drumlin's flank and crest rise where the ground was level.
- **The kettle field.** From 300 m: some twenty ponds, each level in its own hollow, with low kames among them, where the hill country's knolls stood as broad domes. From 2.7 m the ponds lie below the eye line, and the horizon is lower and broken by kames.
- **WP-2.62's drumlin view** lies under snow at the default date. The ground is calmer: the hill country's big whalebacks left, and few stamps stand there.
- **WP-2.62's brown patch.** In `tools/out/wp262/pairs-1.png` the patch was not water and not marsh:
  - no lake, marsh or river is in the tiles within 3 km, and the cover is moorland throughout;
  - it was the lowest ground in view, a WP-2.62 hollow (236 m), where the snow line left bare brown ground inside a ring of snow edge.

  With the hollows damped on glaciated ground, it is gone from the same view.

### On the G14 (Niklas), WP-2.63

Run this in the browser at your usual size (no `SIZE`), in _Standard_ GPU mode, plugged in, with the browser window kept in front. Each environment variable goes on its own line. The first run is every path with everything on. The second is glide and gorge with `OFF=microRelief`, for WP-2.62's share against D-315's 0.4 ms. The third is glide and gorge with `OFF=stamps`, for the stamps' share. `OFF=microRelief` also leaves the stamps out, since they need the relief at 50 to 500 m.

**0. The branch.** `npm run build` must follow `git pull`, so the preview serves generator 24.

```powershell
git fetch origin
git checkout claude/vigilant-bohr-26kl2c
git pull
npm install
npm run build
```

**1. The server**, in a second PowerShell window:

```powershell
npm run preview
```

**2. The runs**, in the first window:

```powershell
$env:TAG = "wp263"
npm run bench
$env:PATHS = "glide,gorge"
$env:OFF = "microRelief"
$env:TAG = "wp263-micro-off"
npm run bench
$env:OFF = "stamps"
$env:TAG = "wp263-stamps-off"
npm run bench
Remove-Item Env:OFF
Remove-Item Env:TAG
Remove-Item Env:PATHS
```

The app's world cache regenerates at generator 24 on the first run, and the roads align anew; let that finish before the bench. Paste the tables, or send `tools/out/bench-*-wp263*.json`.
