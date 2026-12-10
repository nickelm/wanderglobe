# P-040: Geology: rock with a history

Status: in build order (D-317, D-318 and D-320 to D-322 hold; D-319 superseded by D-387: WP-2.68 to WP-2.71 and WP-2.74 before phase 3, the rest in phase 2's later polish block; WP-2.68a built 2026-12-08, signed off 2026-12-09; WP-2.69 built 2026-12-09, the stage placed after the climate modifiers, D-396; WP-2.70 built 2026-12-09, rock in the erosion, D-401 to D-405 open, the edge check at 0.3 not met, D-404; WP-2.71 built 2026-12-10, layered rock in the tile kernel, D-417 to D-420 open)
Date: 2026-12-06
Origin: Niklas, 2026-12-06: "replace the uniform, fairly vanilla mountains with distinct geology that shapes landforms, looks, ecology, culture and narrative"; the karst towers "look bad and should be removed"
Phase: 2 (the physical layer and its look), 3 (the historian reads the rock), 4 (the director's signatures and nudges), 6 and 7 (resources, gathering, mines as dungeons)

## Question

Wanderglobe's mountains look alike. A granite range, a slate range and a limestone range differ today by a hue on the debug map and a small change of erosion rate, and the player sees none of it: the same gray rock on every slope over 27°, the same strata wherever a dry climate meets layered rock. On Earth, rock is the first thing a traveler notices after the weather. The Dolomites' pale spires, the black stepped cliffs of a flood basalt, the red walls and arches of a sandstone desert and the tors on a granite moor are four different worlds, and each has its own soils, plants, villages and stories. Quarrymen built Bath of the honey limestone under it; the slate villages of a Welsh valley are gray because their hills are.

The questions:

1. How does a plausible, simplified geological history make a lithology map, with bedding and dip for layered rock?
2. What does each rock contribute: erodibility, a landform signature, color and brushwork, soils and vegetation, building stone and resources?
3. How do karst landforms emerge from limestone and erosion once the karst towers go, and how do karst caves feed the dungeons?
4. How do the historian and the director read the geology, and when may the director nudge it?
5. What may it cost, how is it judged, and in which packages is it built?

**Review** (Niklas, 2026-12-06, the same day). D-317 accepted. D-318 accepted, with a clarification: karst towers may well return from the new geology, and if they are part of the height field, so much the better. Integrate with P-039, micro-terrain: this proposal is the macro terrain. Proposal files are named consistently (D-320). Generation time is not a concern, as a general rule (D-321). Caves cannot live in a height field, so the geology records potential caves that the historian and the director may pick for dungeons, empty ones included (D-322). This version carries those answers.

## What the code has today: the audit

### Where rock comes from

`assignLithology` (`src/world/lithology.ts`) draws rock per coarse cell (about 6 km) from the cell's province and two fBm noises, after climate, from `rng(seed, "lithology")`. Ten values: none, granite and gneiss, schist, sandstone, shale, limestone, basalt, volcanic ash, loess, glacial till; a `LAYERED` bit marks horizontal sedimentary rock. Each of the twelve provinces (`src/world/provinces.ts`) maps to rock by noise thresholds: a young collision range is limestone, granite or schist; a high plateau layered sandstone and shale over basalt; a sedimentary basin becomes a karst platform where noise passes 0.16 (lower on a tropical platform continent, `characters.ts`) and soft sediment on loess below −0.24. Cold shields and basins become glaciated lowland on till.

Three things are missing. **There is no history**: a cell's rock does not depend on its neighbors, its depth, or on what was deposited, folded or intruded before. **There is no third dimension**: rock is a property of a surface cell, not of a column, so erosion cannot cut down into a different rock, and a valley never exposes what lies under its rim. **There is no structure**: the only dip is the cuestas' (`hillCuestas`, `tileSynth.ts:727`), implied by a Gaussian uplift profile of assumed width and peak; strata are always horizontal (`x = h / T`, `tileSynth.ts:1320`). Marble, slate, quartzite, dolomite, tuff and serpentine do not exist.

The stage is cheap: 45 ms median per world in `tools/diversity.preview.ts` (seeds 1 to 24, coarse pass in Node in a cloud container, 2026-12-06). Over those seeds the provinces' mean land shares are: sedimentary basin 17.2%, shield 16.6%, glaciated lowland 15.0%, basin and range 11.7%, young collision 9.4%, old mountains 7.9%, karst platform 6.7%, high plateau 5.4%, rift 3.2%, volcanic arc 3.2%, soft sediment 2.9%, hotspot 0.6% (present in 21 of 24 seeds).

### Rock in erosion

`erodibilityField` turns rock into a factor (granite 0.55 to loess 2.0, `ROCK_ERODIBILITY`), blurs it six passes on the coarse grid "so hard and soft rock meet over tens of kilometers, never in a straight scarp", and the global pass upsamples it bicubically to the 1.5 km grid (`upsample.ts`). The erosion (`src/world/gpu/erosion.ts`; 1,200 iterations, stream power with m = 0.45, n = 1) multiplies incision by it and sets the talus angle from it (`0.6 * clamp(inverseSqrt(erod), 0.6, 1.6)`, a critical slope of 0.36 to 0.96). So rock changes erosion only over 15 to 25 km: by design, nothing in the eroded grid can be a caprock, a mesa edge or a hogback. Uplift, deposition and diffusion are the same for every rock. The erosion took 3.8 s of a 1024² build on the reference laptop (`docs/world-design.md`); the default grid is 512².

### Rock in the tile kernel

Tiles never read rock. `buildLandformMasks` (`src/world/gpu/landformMasks.ts`) reduces it to two numbers per global cell, `layered` (0 or 1) and `hard` (granite 1 to till 0.1), each blurred six passes on the 1.5 km grid and sampled bilinearly. From them and from aridity, glaciation and the province's crest age the kernel carves: crest sharpness and alpine relief by province age; downs and vales on layered rock; cuestas (110 m steps every 5 km); knoll country with 20 m tors on hard rock; drumlins on soft glaciated rock; rolling ground; foothills; dells; buttes and mesas (320 m, 3.5 km wavelength) and 75 m strata on dry layered rock; falls in gorges; and four wonder shapes (tepui, caldera, monolith, blue hole). **No karst, no dolines, no badlands, no hogbacks, no dip.** A level-6 tile costs 60.8 ms on lavapipe with generator 12's kernel (`docs/build-order.md`, WP-2.41c).

### Rock in the look

**No terrain shader reads the lithology.** `docs/visual-style.md` says rock faces "take their shades from the rock beneath: granite pale gray, schist darker and greenish, … limestone near white, basalt … near black", and D-234 and P-033 repeat it, but the code does not do it. Rock cover comes from slope alone (`landShading.ts:693–713`: from about 27°, 44° on vegetated ground). Moist rock is one gray (`rockColor`, 0.13, 0.12, 0.105); dry rock, chosen by aridity, is banded every 75 m by height in five hashed sandstone shades over a red shale foot (`landShading.ts:1251–1269`). The painted kit (WP-2.43) holds two rocks, `granite` where moist and `sandstone` where dry, again by aridity, with beds level on every cliff. P-037's material table plans "lithology's shade ±25%" and strokes along sandstone beds (WP-2.53), but its color script has no geology field.

### Rock in soils, biomes and zones

There is no soil layer; rock enters the biome table directly (`biomes.ts`): acidic rock (granite, sandstone, till) makes heath and moorland when wet and cool; limestone makes grassland where it is dry; raised layered sandstone and shale make red rock desert; crystalline rock makes rocky desert. Forest and ground cover read biome and slope, not rock. Zones (`zones.ts`) class by biome group and province group and read no rock.

### Rock in props, wonders, settlements, resources and caves

- **The karst towers.** `src/world/props.ts` places `prop-karst-tower` (148 m at scale 1, scaled 0.6 to 1.8) on 30% of 190 m cells of wet warm limestone, 3% of other limestone, 22% of shallow sea beside limestone, and up to 50% near a karst-bay wonder, in clumps of about 1.5 km. Each is one 7-sided column with a green cap (`prop-karst-tower.json`), varied only by scale and turn, standing on level ground at a height unrelated to the relief. D-130 already found them "a little silly" and WP-2.38 plans fields and base forms; Niklas now asks for their removal (D-318).
- **Wonders** (`src/world/geography/wonders.ts`) gate on rock or province: tepui on tropical sandstone, pillar forest on forested sandstone, karst bay on a tropical coastal karst platform, travertine on limestone beside volcanic provinces, mineral hills on ash, shale or loess, a basalt causeway on coastal basalt.
- **Settlements** take styles from naming flavor and biome (`settlements/styles.ts`); stone colors are fixed per style or in the renderer (`cityMesh.ts`, `models/palettes.ts`). A settlement's quarry (`addQuarry`, `plan.ts:1224`) stands on its steepest dry ground, chosen by slope, not rock.
- **Resources**: none. No ore, no quarry stone, no salt but salt flats.
- **Caves**: P-025 lists cave kinds by rock (solution caves in karst platforms, lava tubes in basalt, sea caves in hard cliffs, mines in veins), and D-115 says underground sites come "from geology and history" in phase 4; WP-2.37 (natural caves as contained shapes, not built) will mesh them. Nothing yet produces a cave from the rock.

### Why the mountains look vanilla

Five causes, in order of weight: rock is blurred over 15 to 25 km before erosion sees it, so it cannot make edges; the tile kernel sees rock only as two blurred scalars; the shader paints rock by slope and aridity, not by kind; layers are horizontal and lie at the same 75 m everywhere; and a range's rock is drawn per cell by noise, so it has no core, no flanks and no story. The fix is not more noise. It is rock that has a cause and a third dimension.

## The idea: one rock function

The world has one height function (Rule 12): everything that asks the ground's height asks it. This proposal adds its twin, **one rock function**:

```
rockAt(dir, height) → { unit, rock, stratum, depth, dip }
```

It answers which rock lies at a point of the world, below or above today's surface, from a geological record built once per world. Erosion asks it at the current surface each iteration, so a river that cuts through a hard cap into soft shale beneath speeds up and undermines the cap. The tile kernel asks it per sample, so contacts are crisp at 6 m and a cuesta's scarp sits exactly where its hard bed meets the air. The shader asks it per pixel, so bands on a cliff follow the beds' dip and stay continuous from 2 m to 20 km. Soils, vegetation, building stone, resources, caves, the historian and the director read its outputs. Like the height function, it is a pure function of direction and height plus a small record; nothing is stored per tile.

Rule 13 holds and sharpens: the landform layer now has a rock **column** under every point, with a structure; the biome still comes from climate alone; the surface character takes soil from rock and climate together.

## Macro and micro terrain

This proposal is the **macro terrain**; P-039 (micro-terrain) is its small scale. They share one cause, the rock, and split the work by scale and by mechanism:

| Scale                  | Owner                             | Mechanism                                                                                               | Forms                                                                                                                                                                                                   |
| ---------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 5 km and up            | P-040                             | The geological history and the global erosion reading the rock function                                 | Ranges with metamorphic cores, basins, plateaus, gorges, poljes, dry karst plateaus, the retreat of scarps                                                                                              |
| 500 m to 5 km          | P-040                             | The tile kernel's stratigraphic remap and continuous rock fields                                        | Mesas, buttes, cuestas, hogbacks, basalt steps, slate crests, badland fields, joint-guided valleys                                                                                                      |
| 50 to 500 m            | P-039                             | Band-pass gain and fall-line hollows (D-310), damped or sharpened by the rock's hardness and face angle | Spurs and hollows, sharper on hard rock, softer on shale and covers                                                                                                                                     |
| 10 m to 1 km, discrete | P-039's stamps, kinds from both   | A point process per kind (D-311), gated by the rock function                                            | P-039's knolls, drumlins, eskers, kettles, gullies, talus fans, dunes; P-040's tors, granite domes, dolomite towers and needles, karst towers and cones, dolines, collapse dolines, conglomerate towers |
| Under 10 m             | P-039 (meso, micro) and the paint | Meso relief, marks, brushwork                                                                           | Clints and grikes, scree, joint lines, bands                                                                                                                                                            |

Four rules make them one system:

1. **One cause.** P-039's gates read the rock function (rock, hardness, solubility, joint directions, dip, cover depth) in place of today's lithology byte and blurred masks, once WP-2.69 lands. A tor stands where granite with wide joints crops out on a crest, not where a mask passes 0.9.
2. **One record.** Discrete rock forms are stamps, enumerable on the CPU and recorded in the graph (`landforms.ts`, D-311). A **formation** (Narrative integration) is a stamp or a group of stamps, or a stretch of a continuous form (a cuesta's scarp, a gorge), with a striking score; the interest metric (D-309) counts formations as features, and the historian and the director read the same records.
3. **One order.** The macro forms come first and set the ground the stamps sit on: erosion, the remap, the hill country, the exaggeration, the stamps, the edits, the channels last (Rule 12). The paint reads the rock function at the drawn surface, so a doline's wall shows the beds it cuts.
4. **Two levers for the director.** Rock edits (this proposal) change what lies under a bland zone; P-039's nudges place stamps, footpaths and views. A rock edit that inserts a granite stock makes P-039's gates place tors on it, so one edit gives a formation with a cause.

P-039's catalog changes accordingly: its tors, sinkholes and collapse sinkholes become P-040's kinds, built in WP-2.72 and WP-2.73 on P-039's framework; its benches and ledges on layered rock come from the stratigraphic remap (WP-2.71), and the bench stamp keeps river terraces and benches on soft rock.

## The geological history

A new stage, `geology`, after provinces and before uplift, on the coarse grid in the worker, from `rng(seed, "geology")` with a fork per step. It replaces the per-cell draw in `assignLithology`; the province map stays as it is, and the lithology byte becomes the surface unit's rock, so every current reader keeps working through the migration.

The history is a short script of eras, each writing into **domains** (connected regions that share a column) and their **columns** (ordered stacks of units from basement up). It is a caricature of plate tectonics, built to give each world a reason for its rock, not to simulate it.

| Era                     | Where                                                                                | What it writes                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Basement             | All continental crust                                                                | Gneiss and granite at depth; shields expose it at the surface.                                                                                                                                                                                                                                                                                                                                                                     |
| 2. Old orogenies        | Fossil sutures and old-mountain provinces                                            | A metamorphic belt across the suture: from its axis outward gneiss, schist, slate; limestone in the belt becomes marble, sandstone quartzite. Granite plutons (batholiths of 10 to 40 km) along the axis. A serpentine sliver, 1 to 5 km wide and 20 to 150 km long, on a third of sutures (the ocean floor squeezed up when two plates closed).                                                                                   |
| 3. Basins and seas      | Sedimentary basins, karst platforms, passive margins, the plateaus behind collisions | A layered sequence from a seeded sea-level curve: deep water lays shale, shallow warm water limestone (dolomite where the sea was restricted and evaporating, evaporite where it dried), coasts and deltas sandstone, dry continents red wind-blown sandstone. Each cycle of rise and fall gives a hard bed over a soft one: the raw material of caprocks and cuestas. Thicknesses 20 to 400 m per unit, 4 to 12 units per column. |
| 4. Volcanism            | Rifts, hotspots, arcs, some plateaus                                                 | Flood basalt in stacks of flows 15 to 60 m thick with weathered tops (the stepped plateaus); tuff and ignimbrite sheets round arc volcanoes and calderas; necks and dikes as small hard intrusions.                                                                                                                                                                                                                                |
| 5. Young orogeny        | Young collision ranges and their forelands                                           | A metamorphic and granite core; on its flanks a fold-and-thrust belt that tilts the basin's layers, steep near the range (30° to 80°, hogbacks) and flattening outward (2° to 10°, cuestas) to horizontal in the basin's middle (mesas).                                                                                                                                                                                           |
| 6. Uplift and stripping | Everywhere                                                                           | The province's uplift raises each column; a stripping depth per domain removes its top, so an old, deeply eroded range shows its core and a young basin keeps its youngest beds.                                                                                                                                                                                                                                                   |
| 7. Covers               | Lowlands, glaciated ground, deserts, volcanic flanks                                 | Loess, till, alluvium, ash fall and dune sand as covers over bedrock, with a thickness: covers soften landforms and decide soils, and erosion may strip them.                                                                                                                                                                                                                                                                      |

**Structure.** Each domain carries a dip vector (angle and direction) and, in a fold belt, folds: a sinusoid in the dip coordinate with a wavelength of 2 to 15 km and an axis parallel to the range, so beds rise and fall across the strike and hogbacks curve round plunging fold noses. Faults are domain edges: two columns meet sharply, offset in height. Contacts are sharp by design; the six-pass blur goes.

**The record** per world: up to 4,096 domains, each a column index, a datum height, a dip vector, a fold phase and amplitude and a stripping depth; up to 1,024 columns of up to 12 units, each a rock, a thickness, a hardness modifier (±30%, so one sandstone can be a cemented cliff-former and the next a crumbling slope) and a tint. On the global grid a domain id (16 bits) per cell, with domain edges warped by noise of 1 to 5 km so they do not show the 6 km grid; tiles look domains up by the nearest global cell and evaluate the column at their own height. About 4 MB on the GPU and 6 MB on the CPU at 512².

**Rock kinds.** Fifteen bedrock rocks and five covers; the old values map onto them (granite and gneiss → granite or gneiss; ash → tuff; loess, till → covers).

| Bedrock      | Family                    | Where it forms                                |
| ------------ | ------------------------- | --------------------------------------------- |
| Granite      | Intrusive                 | Plutons in orogen cores and arcs; shields     |
| Gneiss       | Metamorphic, high grade   | Basement; orogen cores                        |
| Schist       | Metamorphic, middle grade | Orogen flanks                                 |
| Slate        | Metamorphic, low grade    | Outer orogen belts, from shale                |
| Quartzite    | Metamorphic               | From sandstone in belts; resistant ridges     |
| Marble       | Metamorphic               | From limestone in belts                       |
| Sandstone    | Sedimentary               | Coasts, deltas; red in dry basins             |
| Shale        | Sedimentary               | Deep basins; soft interbeds                   |
| Limestone    | Sedimentary               | Shallow warm seas                             |
| Dolomite     | Sedimentary               | Restricted seas, reefs                        |
| Evaporite    | Sedimentary               | Dried seas: gypsum and salt, under other beds |
| Basalt       | Volcanic                  | Rifts, hotspots, flood provinces              |
| Tuff         | Volcanic                  | Arcs, calderas                                |
| Serpentine   | Ultramafic                | Slivers along sutures                         |
| Conglomerate | Sedimentary               | Fans at range fronts                          |

Covers: alluvium, loess, till, ash fall, dune sand.

## Rock profiles

Erodibility K multiplies stream-power incision (today's sandstone is 1). Talus is a factor on today's critical slope of 0.6 on the global grid, and in the tile kernel the steepest face the rock holds. Solubility drives karst (below). Every figure is a tuning value chosen for look.

| Rock         |             K | Talus (× 0.6) | Steepest face in tiles | Solubility | Joints                                                    |
| ------------ | ------------: | ------------: | ---------------------: | ---------: | --------------------------------------------------------- |
| Granite      |          0.35 |           1.6 |                    75° |          0 | Orthogonal sets, 5–30 m; sheeting parallel to the surface |
| Gneiss       |          0.45 |           1.4 |                    65° |          0 | Banded, irregular                                         |
| Schist       |           0.8 |           1.1 |                    55° |          0 | Foliation, platy                                          |
| Slate        |           0.6 |           1.3 |                    70° |          0 | Cleavage, steep and thin                                  |
| Quartzite    |          0.25 |           1.6 |                    80° |          0 | Blocky, 1–5 m                                             |
| Marble       |           0.5 |           1.5 |                    75° |        0.6 | Massive                                                   |
| Sandstone    | 0.9 (0.6–1.2) |           1.5 |                    85° |          0 | Vertical sets, beds 1–20 m                                |
| Shale        |           2.2 |           0.6 |                    35° |          0 | Fissile                                                   |
| Limestone    |           0.5 |           1.6 |                    85° |        1.0 | Beds and vertical joints                                  |
| Dolomite     |           0.4 |           1.6 |                    88° |        0.4 | Vertical, widely spaced                                   |
| Evaporite    |           3.0 |           0.5 |                    30° |        3.0 | —                                                         |
| Basalt       |           0.4 |           1.6 |                    85° |          0 | Columnar, 1–3 m columns; flow tops                        |
| Tuff         |           1.8 |           1.3 |                    80° |          0 | Few; carvable                                             |
| Serpentine   |           1.2 |           0.8 |                    45° |          0 | Sheared, scaly                                            |
| Conglomerate |           0.8 |           1.4 |                    80° |          0 | Massive                                                   |

### Landform signatures

What each rock carves, at what scale and by which mechanism (E: emerges from the erosion's differential rates; T: the tile kernel's continuous fields and remap; K: a stamp kind in P-039's framework, gated by the rock function; S: a contained shape from WP-2.37's mesher; C: ground cover and props).

- **Limestone**: karst (next section): dolines, poljes, gorges, dry valleys, pavements, springs, caves, cone karst in the wet tropics. White cliffs streaked gray by rain.
- **Dolomite**: pale walls and spires over scree aprons. It erodes slower than limestone and dissolves less, so it stands in massifs with vertical faces 200 to 800 m high (E), split along its wide joints into towers and needles 20 to 150 m tall (K, on a joint lattice where the face is steeper than 60°); pale scree cones at every gully's foot (K, P-039's talus fans in dolomite's color, and C).
- **Sandstone**: red or buff cliffs, mesas and buttes where it caps shale (E and T), alcoves and slot canyons where streams cross it (T), and, as contained shapes, arches in thin fins between parallel joints and hoodoos where a hard bed caps a soft one (S, WP-2.38). Cross-bedding shows in the paint.
- **Granite**: domes where sheeting joints peel the rock in shells (K: smooth convex domes 100 to 600 m high on hard granite with few joints), tors on crests (K, P-039's tor, tied to granite and its joint lattice), boulder fields below them (C), and orthogonal valleys along the joint sets (E, a joint field biasing flow).
- **Gneiss and schist**: rounded, ribbed ridges; schist in slabby dip slopes with its foliation (T); green-gray, glinting.
- **Slate**: sharp, saw-edged crests and steep, gullied slopes of dark scree (T: crest sharpness raised; C: dark slabs).
- **Quartzite**: the hardest ridges in a belt; white crests standing over softer valleys (E), blocky white scree (C).
- **Marble**: white cliffs and small karst (solubility 0.6), gorges; prized quarries.
- **Shale**: soft, smooth slopes at 20° to 35° under the cliffs of harder beds (E); badlands under a semi-arid climate, gullied at 5 to 30 m with sharp rills and rounded divides (T, today's gully shading made relief); mudflows and slumps on wet slopes (later).
- **Evaporite**: rarely at the surface; under other beds it dissolves and the roof falls, making collapse basins and salt springs (K, collapse dolines).
- **Basalt**: stepped plateaus: each flow a cliff of columns 15 to 60 m over the bench of the weathered top below (E and T: the column's units make the steps); columnar cliffs and sea cliffs in hexagonal prisms (paint; S for a causeway wonder); canyons with stepped walls; lava tubes (caves).
- **Tuff**: soft but steep: gorges with vertical walls, flat-topped ignimbrite plateaus, and fairy chimneys where a harder bed caps it (T and S); carved dwellings (settlements).
- **Serpentine**: low, rounded, sparsely clothed hills with landslides and green-gray, rust-stained bare ground (E and T); the barrens are mostly ecology (below).
- **Conglomerate**: rounded towers and cliffs of cobbles at range fronts (K).

**Differential erosion.** The big landforms are not stamped; they emerge where hard and soft rock alternate. A hard bed over a soft one holds a steep face while the soft rock below retreats under it: with horizontal beds that gives mesas and buttes, with gentle dip (2° to 10°) cuestas with a steep scarp and a long dip slope, with steep dip (30° to 80°) hogbacks, ridges symmetric and narrow. The global erosion can only make these at 1.5 km cells, so the work is split: the erosion, reading the unblurred rock at its current surface, sets where the hard beds stand and how far the soft ones have retreated; the tile kernel then sharpens each contact to the face angle its rock holds, using the rock function's stratigraphic coordinate s = height − bed plane(dir). The kernel's remap is the one that makes today's 75 m strata, generalized from horizontal planes at fixed spacing to the column's real units on their dipping, folded planes: below a hard bed's top the surface is pulled toward a steep riser, above it toward a bench. Today's `hillCuestas` and strata become cases of it and are retired.

### Color and brushwork

Each rock gets three shades, an accent and a weathered tint (P-037's three-tone variation), and a brush style in WP-2.53's kit. Units may tint a rock within its family, so a basin's sandstones run from buff to deep red. The colors extend `docs/visual-style.md`'s palette; the strata shades and the volcanic shades are kept.

| Rock            | Shades                        | Accent, weathered               | Strokes on faces (over 35°)                                                | Strokes on slopes            |
| --------------- | ----------------------------- | ------------------------------- | -------------------------------------------------------------------------- | ---------------------------- |
| Granite         | `#B4ADA3` `#9C958C` `#C9C2B6` | pink feldspar `#C7A595`; lichen | Blocky dabs along the two joint sets                                       | Rounded dabs, boulders       |
| Gneiss          | `#8F8A84` `#6F6A66` `#A9A39A` | pale bands `#C4BEB4`            | Wavy bands along the foliation                                             | Short dabs                   |
| Schist          | `#7C7F72` `#646859` `#8E8F80` | sheen `#A7A99A`                 | Short slanted strokes along the foliation                                  | Slabby dabs on the dip slope |
| Slate           | `#4F5660` `#3E444D` `#626A73` | blue-black `#343A42`            | Fine parallel strokes along the cleavage                                   | Scree in thin dark flakes    |
| Quartzite       | `#E0DCD2` `#CFC8BA` `#EDE9E0` | rust `#B07A52`                  | Angular dabs                                                               | White blocks                 |
| Marble          | `#ECE9E2` `#D9D4CA` `#F5F2EC` | gray veins `#9A968E`            | Smooth broad strokes, thin veins                                           | Smooth                       |
| Sandstone, buff | `#C9A77A` `#B48C5E` `#D9BE93` | desert varnish `#6B4A36`        | Horizontal along beds, arcs of cross-bedding; varnish streaks below ledges | Along contours               |
| Sandstone, red  | `#B06A3A` `#C4925C` `#965532` | `#D6BC8E` bleached bands        | As buff                                                                    | As buff                      |
| Shale           | `#7A6E62` `#5F564D` `#8D8072` | red shale `#A06A48`             | Fine horizontal lines                                                      | Rills down the fall line     |
| Limestone       | `#D8D2C2` `#C4BDAA` `#E6E1D3` | rain streaks `#A9A69C`          | Vertical flutes and gray streaks                                           | Pavement blocks and clints   |
| Dolomite        | `#E4DDCC` `#D3C9B2` `#EFE9DA` | warm pink at low sun `#E8C9B0`  | Long vertical strokes, needle tips                                         | Pale scree                   |
| Basalt          | `#3A3634` `#2E2B2B` `#4A3F3A` | rust flow tops `#6A4A3A`        | Vertical columns, a horizontal break at each flow                          | Short dark dabs              |
| Tuff            | `#C9B68A` `#B59E6E` `#D9C9A2` | pink ignimbrite `#C99E8A`       | Soft rounded dabs, pits                                                    | Soft                         |
| Serpentine      | `#5F6E57` `#4C5A47` `#7B8564` | rust `#9A6A3E`                  | Scaly, mottled dabs                                                        | Mottled, sparse              |
| Conglomerate    | `#A8927A` `#8E7A64` `#BBA68E` | cobbles as accents              | Round dabs                                                                 | Round dabs                   |

**Banding on cliffs follows the dip.** The shader evaluates the rock function per pixel from the domain's column and the pixel's world position: the unit, and within it a sub-bed index from s at the unit's bed spacing. Each unit and sub-bed takes its own shade from the rock's three, so a cliff shows bands that tilt with the beds, bend round a fold and continue across a gully, and a hogback's flank shows the same stripes as the scarp across the valley. Bands are drawn only where the rock is exposed (the slope's rock cover) and fade into the haze like any stroke. On the map, a lithology mode colors the land by rock family in the map's softened palette.

### Soils and vegetation

Rock gives soil, soil gives the surface character: forest density, the species mix, the grass's tone and farmland. The biome label does not change (Rule 13); within a biome, the rock moves the ecotones and the mix. A soil class per global cell from the surface rock or cover, the climate and the slope:

| Parent                      | Soil                      | Effect on the land                                                                                                     |
| --------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Limestone, dolomite, marble | Thin, alkaline, stony     | Short, flowery grassland on slopes; beech and box where wet; dry valleys bare; pavements bare with ferns in the cracks |
| Sandstone, quartzite        | Sandy, acid, poor         | Pine, heath and birch; farmland sparse                                                                                 |
| Shale                       | Deep clay, heavy, fertile | Oak and dense farmland on the vales; badlands bare where dry                                                           |
| Granite, gneiss             | Thin, acid                | Moor, bracken and conifers; boulders in the fields                                                                     |
| Schist, slate               | Thin, acid, stony         | Rough pasture, scrub on screes                                                                                         |
| Basalt, tuff, ash fall      | Dark, rich                | The densest farmland, orchards and terraced vineyards on volcanic flanks                                               |
| Serpentine                  | Toxic to most plants      | Barrens: bare rust and green-gray ground, scattered stunted pines, endemic flowers; a sharp edge where the sliver ends |
| Loess                       | Deep, fertile, soft       | Open farmland, sunken lanes                                                                                            |
| Till                        | Stony, wet                | Pasture, lakes, stone walls                                                                                            |
| Alluvium                    | Deep, fertile             | Water meadows and fields                                                                                               |

The serpentine barrens are the clearest case. On Earth they stand out on any hillside as islands of sparse, odd plants among forest, and travelers have always noticed them. Here they make a small zone feature with its own look and a reason the player can learn.

### Building stone

A settlement's walls, roofs and quarries take the stone of the ground it stands on (the rock under its urban extent within a few kilometers, the best building stone within 15 km if the nearest is poor). The geology sets the material; the culture sets the form (Rule 14: the settlement generator reads a plain export, as it reads cultural regions).

| Rock                      | As building stone              | Settlement look                                                     |
| ------------------------- | ------------------------------ | ------------------------------------------------------------------- |
| Limestone                 | Freestone, carves well         | Honey to cream ashlar, carved doorways, stone roofs where it splits |
| Sandstone                 | Good                           | Buff or red walls; red towns in red basins                          |
| Granite                   | Hard, durable                  | Gray, massive blocks, few carvings; low stout houses                |
| Slate                     | Poor for walls, best for roofs | Dark rubble walls, slate roofs across the region                    |
| Marble                    | Prestige                       | White temples and monuments; rare in houses                         |
| Basalt                    | Hard, dark                     | Black walls, light mortar                                           |
| Tuff                      | Soft, carvable                 | Houses carved into the rock; cave dwellings in gorge walls          |
| Dolomite                  | Good                           | Pale gray-white walls                                               |
| Shale, loess, alluvium    | None                           | Brick from the clay, timber, rammed earth; loess cave houses        |
| Gneiss, schist, quartzite | Rubble                         | Rubble walls, timber upper floors                                   |
| Till                      | Fieldstone                     | Fieldstone walls and timber; stone walls round fields               |
| Serpentine                | Ornamental green               | Inlays in the finest buildings                                      |

### Resources

Resources are facts of the world graph (Rule 9), placed from the rock and its structure, never from noise alone. A record per site: kind, position, grade, rock, extent and access (the nearest road and its distance).

| Resource                | Where the geology puts it                                                                      |
| ----------------------- | ---------------------------------------------------------------------------------------------- |
| Building stone quarries | Good stone near settlements and roads; famous quarries in the best marble, slate and freestone |
| Copper, gold            | Granite contacts and the cores of volcanic arcs; veins along faults                            |
| Tin, gems               | Granite and its pegmatites                                                                     |
| Silver, lead            | Limestone and dolomite near faults                                                             |
| Iron                    | Ironstone beds in shale and sandstone basins; bog iron in till country                         |
| Salt, gypsum            | Evaporite beds, salt springs, salt flats                                                       |
| Obsidian                | Young tuff and arc volcanoes                                                                   |
| Clay, flint             | Shale vales; flint in chalky limestone                                                         |
| Fantasy ores            | Where a shard lands and the rock suits it (P-030), placed by the historian                     |

Three uses follow. **Quarries and mines** as places: the settlement's quarry moves from the steepest slope to the best stone; mines stand where ore crops out near a road; the history adds old and abandoned ones. **Gathering nodes** for the game (phase 7): veins, outcrops and herbs that prefer a soil, placed in a zone by the same records and leveled by the zone's band. **Value** for the historian: what an empire covets.

## Karst

The karst towers go (D-318): the kind `prop-karst-tower`, its two specs, the drowned towers and the karst bay's crowding of props. Karst then emerges from the limestone profile and the erosion, at three scales.

**In the erosion (global grid).** Soluble rock loses part of its surface flow underground. Each iteration, a cell whose surface rock has solubility σ under rainfall P passes a share min(0.8, σ · P / P₀) of its flow into a groundwater store instead of its downhill neighbor, and incision there uses only the surface share. So small valleys on limestone stop cutting and hang dry, a river that arrives from non-karst ground keeps its flow and cuts a gorge (the rock holds 85° walls), and plateaus between gorges stay high and flat: the Causses' landscape. The store returns its water at **springs**, where the base of the soluble unit meets the surface above an impermeable bed (the rock function finds the contact) or at the lowest outcrop of the unit; a spring feeds its river downstream. Large closed depressions with flat floors (**poljes**, 2 to 20 km) form where a fault traps soluble rock against impermeable rock: the erosion's fill keeps them as closed basins, which the rivers stage already handles, draining through a sink.

**In the tile kernel and as stamps.** **Dolines** (sinkholes) of 20 to 300 m across and 5 to 80 m deep, as P-039's bowl stamps in swarms, their density rising with solubility, rainfall and flatness, aligned along the joints; collapse dolines with steep walls where a cave's roof has fallen. **Dry valleys** inherit the erosion's dead channels. **Pavements** on glaciated limestone: flat, bare rock broken into blocks along the joints (T, meso relief and paint). **Cone karst** in the wet tropics: so many dolines that only rounded cones 50 to 150 m high remain between star-shaped hollows; the cones are the doline swarm's complement, a dome stamp on each high point the hollows leave.

**Tower karst, in the height field** (D-318). Where the column holds thick, pure limestone with wide joints under a wet, warm climate, and the erosion left it low and stripped of cover, the cones become **towers**: a stamp kind with near-vertical walls and a rounded or flat top, 40 to 250 m high and 60 to 400 m across, standing alone or in clusters on a plain of alluvium and doline floors, aligned along the joint sets. They are part of the height field, so they share the ground's level of detail, collision, paint and cast shadows, and the forest's slope rule (D-297) leaves their walls bare and their tops wooded without a special case. Limits: a wall can be as steep as the mesh's vertex spacing allows, about 80° at level 12 (a 100 m rise across two 3 m vertices), and less from afar, where a tower reads as a steep cone until its level arrives; undercut bases, notches at the water line and overhangs need rock meshes, which are parked (D-308). The paint carries the rest: vertical flutes, gray rain streaks, dark bands of vegetation on ledges. The karst views (`VIEWS=geology`) judge whether the height-field tower is good enough; if not, the question of meshes returns to D-308.

**Drowned karst** (the karst bay wonder): cone and tower karst whose hollows lie below sea level, made by the same rule on a coast that the uplift left low. The wonder then names a place the geology made, instead of crowding props round a point.

**Potential caves** (D-322). A height field cannot hold a cave, and the geology does not build one. It records **potential caves** in the world graph: for a karst system, the sinks or doline field, the spring, the unit the water runs in, the levels (one per former valley floor, where the water table stood), the joint directions and an estimated passage length; the same record, with its own cause, for lava tubes along basalt flows and sea caves in hard cliffs. A potential cave is a promise with a reason and nothing more: no geometry, no contents. Later stages pick from them. The historian makes some into the halls of a digging people, a sect's hiding place, a crypt or a smugglers' road; the director turns those its zones need into dungeons and sites (D-115), the long ones into P-021's delves; WP-2.37's mesher builds what is chosen as contained shapes. A chosen cave may also stay **empty**: a dungeon with nothing in it, worth exploring for its own sake. An unchosen one shows only what the surface shows, a spring or a sink. A dungeon in karst then has a spring at one end and a sinkhole at the other, and the player can find the back door from the surface.

## Narrative integration

The historian and the director read the geology through the world graph (Rule 9), not the maps. The graph gains: per settlement its building stone and soil; resource sites; potential caves; **formations** (striking rock features: domes, spire groups, gorges, arches, white cliffs, black cliffs, springs, barrens) with a score for how striking they are (relief, isolation, color contrast with their surroundings, rarity in their region, visibility from roads and hubs); and per zone a **geological signature**.

**The historian (phase 3)** reads:

- **Settlement and building.** Founding scores weigh soil and water as today's site choice weighs rivers and harbors, plus building stone and ore; a culture's building material and crafts follow its homeland's rock (masons on limestone, carvers of cave houses in tuff, slaters, miners, potters on clay). Migrants carry their stone ways and build in the new rock: a granite people's square towers in a sandstone valley tell the player who came from where.
- **Wealth and war.** Resource sites carry value; empires covet quarries, salt and ore; wars break out over a silver valley or a pass guarded by a granite gorge; the record keeps the abandoned mines and the quarries that built a fallen capital.
- **The sacred.** Peoples choose sacred sites at the most striking formations of their region: a lone dolomite needle, a spring at a gorge's head, a white marble cliff, the serpentine barrens where nothing grows. Religions take their imagery from the rock they live on.
- **Names.** Places and features take generic terms from their rock and landform (crag, scar, tor, pike, sink, chimney), and cultures name the stone they build with.
- **Shards.** A shard's aspect already reads the terrain where it lands (Section 6); it reads the rock too, so a stone shard falls in granite and a fire shard in basalt (P-030).

**The director (phase 4)** reads each zone's geological signature: its dominant and secondary rocks, its signature landforms and their formations, its palette. A zone is **bland** where one soft rock covers it, no formation scores high and the signature landforms are absent. Pillar 1 asks that every feature have a reason, and Pillar 4 that nooks reward the explorer, so every zone should have at least one signature landform visible from a road or a hub.

The director may **nudge the rock** where a zone comes out bland, under D-045's rules: deterministic from the seed, bounded in extent, never a regeneration. A nudge is a **rock edit**, the rock function's equivalent of a terrain edit (Rule 12), and has the same shape:

- bring a buried unit to the surface by thinning the one above it over a few kilometers (a limestone inlier, a sandstone cap);
- insert a small intrusion: a granite stock of 1 to 5 km (a dome, tors), a volcanic neck (a lone black tower), a dolomite reef (a pale massif in miniature), a marble lens (a white cliff and a quarry);
- steepen a domain's dip locally (a hogback).

An edit acts through the rock function, so P-039's gates respond to it: a granite stock grows tors on its crest, a limestone inlier dolines. Rock edits and P-039's stamp nudges are the director's two levers on a bland zone, rock first.

Rock edits act below the global grid: the tile kernel's signatures, the paint, the soils and the resources follow; the global erosion is not run again. That keeps the physical pipeline unsteered (Rule 10) and the nudge cheap. Each zone may take at most one nudge, within a disk of 8 km, and the director logs it with the zone brief; a nudged site is a formation the player can find, and the historian may adopt it.

## Budgets

**Generation time is not a concern** (D-321). The geology stage, the erosion with the rock function, the potential caves and the formations may take as long as they need; they report into the timing report like every stage, so a slow one is seen, and nothing is simplified to save build time. The budgets below are for play.

Reference as P-037 and D-134: the G14 at full screen for frames; lavapipe for differences between switches.

| Part                                                                             | Budget                                                                                            | Today                  |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------- |
| Tile synthesis, level 6: the remap and rock fields (stamps under P-039's budget) | ≤ +15% per tile on lavapipe                                                                       | 60.8 ms (generator 12) |
| Shader: rock per pixel, banding, rock palettes                                   | ≤ 0.3 ms on the G14 at full screen, inside WP-2.53's 1.5 ms where it replaces the aridity banding | —                      |
| Memory during play                                                               | ≤ 10 MB CPU, ≤ 6 MB GPU for the rock record and the domain map                                    | —                      |
| The rock record in the world cache                                               | ≤ 4 MB per world                                                                                  | —                      |

Each part has an `OFF=` switch in the headless and browser benchmarks (`geology`, `karst`, `rockPaint`, `banding`), so its cost is measured by difference, and the frame budgets of P-037 stand.

## Benchmark seeds and views

**Seeds.** Five seeds, chosen from the coarse survey of seeds 1 to 24 (`tools/diversity.preview.ts`, 2026-12-06) for the mix of their largest continents' characters, plus the reference seed:

| Seed | Why                                                                                                 |
| ---- | --------------------------------------------------------------------------------------------------- |
| 1983 | The reference seed of every benchmark path and render                                               |
| 4    | Tropical platform, dry extension and young mountains: karst, basins and a fresh orogen on one world |
| 6    | Two old shields and a dry extension: granite, gneiss, sutures with serpentine                       |
| 9    | Young mountains first: metamorphic cores, granite, fold belts with hogbacks and cuestas             |
| 14   | The largest tropical platform of the survey (285,000 km²): cone karst, drowned karst, caves         |

WP-2.68 confirms on the eroded worlds that each seed shows what it is chosen for, and replaces any that does not.

**Views** (`VIEWS=geology` in `tools/render.preview.ts`): a station per rock family, found by a tool (`tools/geology.preview.ts`) as the largest outcrop of the family within 3 km of a road, framed from the road at walking height, from 300 m and from 3 km, at noon and at a low sun; plus a karst plateau with a gorge, a doline field, a spring, a cuesta and a hogback in a fold belt, a mesa edge, a stepped basalt plateau, a granite dome, a dolomite massif, a slate village and a serpentine barren. A lithology mode in `npm run maps` (`MODES=lithology`) and a geological cross-section drawing along a line (`tools/geology.preview.ts`, `SECTION=lat,lon,lat,lon`) show the columns, the dip and the eroded surface.

**Checks**, automated where they can be:

- **Distinct ranges.** Over the five seeds, the color histograms of rock pixels in the range views of different families differ by a Jensen–Shannon divergence of at least 0.3 bits; today all are near zero.
- **Edges.** The eroded grid has slope breaks (a slope change of more than 0.3 across one cell) along at least 60% of hard-over-soft contacts in layered domains; today the blur leaves none.
- **Karst.** On karst domains in wet climates, at least a third of first-order channels run dry (sunk), every sink drains to a recorded spring, and no prop stands where a tower stood.
- **Dip.** The bands on a cliff in a fold belt run within 5° of the bed planes' trace on it.
- **Continuity.** The bands and contacts match across tile edges and levels of detail within a pixel (the rock function is evaluated, not stored).
- **Determinism.** The same seed gives the same record twice; the other stages' outputs are unchanged by the `geology` stream.
- **Cost.** The budgets above, per switch; build times reported, not judged (D-321).

## Options

1. **A geology layer with a history and one rock function** (recommended). As above: a stage that builds columns with structure, the rock function in erosion, kernel and shader, and the consumers in turn. The largest change, and the only one that gives edges, dip and stories from one cause.
2. **Richer rock per cell.** More rock kinds and per-rock tables (palette, talus, signature) on today's per-cell map, the blur reduced. Cheaper, and it fixes the color; but rock stays a surface property, so a valley never exposes a different rock, there is no dip, and caprocks and hogbacks still need stamps.
3. **Stamps for everything.** Stamp mesas, cuestas and hogbacks as well as tors and towers. Fast to see results, but large stamps do not interact with the erosion, ignore the beds and repeat: the karst tower's failure on a larger scale. Option 1 uses stamps where they belong, for discrete forms up to about a kilometer, gated by the rock (Macro and micro terrain).

## Recommendation

Option 1, integrated with P-039, built in ten packages. Each ends with the benchmark seeds' sheets, the checks above and its cost; each changing generation bumps `GENERATOR_VERSION`.

- **WP-2.68 Karst towers out; the geology baseline.** Remove `prop-karst-tower`, its far model, the drowned towers and the karst bay's prop crowding (`props.ts`, `prop-karst-tower*.json`, `propLayer.ts`, tests, `docs/visual-style.md`); pillars and inselbergs stay for WP-2.38. The benchmark seeds confirmed on eroded worlds, `VIEWS=geology`'s stations found and rendered as the before set, `MODES=lithology` in the maps. **Done when:** no karst tower on five seeds; the baseline sheets and the cost table exist.
- **WP-2.69 The geological history and the rock function.** The `geology` stage (eras, domains, columns, structure, covers), the record in the world cache, `rockAt` on the CPU, the lithology byte derived from it for today's readers; the cross-section tool. **Done when:** cross-sections on the five seeds show basins, belts, plutons, flood basalt and fold belts as described; determinism and stream-isolation tests pass.
- **WP-2.70 Rock in the erosion.** The domain map on the global grid, the rock function at the current surface each iteration (no blur), K and talus per rock, karst flow loss, the groundwater store and springs. **Done when:** the edge check passes; mesas, cuestas, gorges and dry valleys show in the eroded grid's hillshade on the seeds.
- **WP-2.71 Layered rock in the tile kernel.** The stratigraphic remap on dipping, folded planes (caprocks, mesas, buttes, cuestas, hogbacks) replacing `hillCuestas` and the 75 m strata; the stratigraphic coordinate handed to the shader. **Done when:** renders of a mesa edge, a cuesta and a hogback from the road read as such; tiles agree across edges and levels.
- **WP-2.72 Rock signatures: fields and stamp kinds.** After P-039's stamp framework (WP-2.63), whose gates it moves onto the rock function. Continuous fields in the kernel: joint-guided valleys, slate crests, shale badlands, tuff gorges, serpentine hills. Stamp kinds: tors (from P-039's catalog), granite domes, dolomite towers and needles, conglomerate towers; talus fans colored and sized by their rock. Potential caves for lava tubes and sea caves. **Done when:** the station renders of each family differ at a glance (Niklas's review sheet, keep or rework per signature); the remap and fields within +15% per tile with WP-2.71.
- **WP-2.73 Karst.** Dolines and collapse dolines (from P-039's catalog), cones and towers as stamps; dry valleys, pavements, poljes and gorges in the kernel; drowned karst and the karst bay wonder recast; potential caves for karst systems in the graph (D-322). **Done when:** the karst check passes; renders of a plateau with a gorge, a doline field, a cone karst and a tower karst at walking height, 300 m and 3 km, on Niklas's review sheet; every sink reaches a spring.
- **WP-2.74 Rock in the paint.** Rock palettes and brush styles in WP-2.53's kit, banding by the rock function per pixel following dip, weathering tints, the map's lithology mode; the aridity banding retired; P-037's color script gains the zone's rock palette. **Done when:** the distinct-ranges, dip and continuity checks pass; within 0.3 ms.
- **WP-2.75 Soils and vegetation from rock.** The soil class per global cell; forest density, species mix, grass tone and farmland read it; the serpentine barrens; heath on quartzite; vineyards on volcanic flanks. Coordinated with WP-2.60. **Done when:** renders of a serpentine barren, a limestone downland and a basalt valley at walking height; the forest share per soil on five seeds.
- **WP-2.76 Building stone and resources.** The stone per settlement into the settlement kit's materials and palettes; quarries by stone; resource sites and formations in the graph. **Done when:** a limestone, a granite, a slate and a tuff town side by side from their roads; resource maps on the seeds.
- **WP-2.77 Geological signatures of zones.** The signature per zone, the blandness score, formations' scores, the record the director will read; the share of bland zones per seed. **Done when:** a table per seed of zones and their signatures, and a count of bland zones, which the director's nudges (phase 4) will reduce.

**Later phases**, without ids until their phases are planned: phase 3, the historian's readings above and the record's quarries, mines and sacred formations; phase 4, rock edits, the director's nudges and the choice of caves as underground sites; phase 6, quests at formations and mines; phase 7, gathering nodes.

**Run order** (D-319, open; it answers P-039's D-316 too). Macro before micro, and both before the brushwork that paints them. After WP-2.60: WP-2.68 (towers out, the baseline) and P-039's WP-2.61 (the interest baseline), which remove and measure; WP-2.69 to WP-2.71, the macro terrain; P-039's WP-2.62 (relief at 50 to 500 m) and WP-2.63 (the stamp framework, its gates on the rock function); WP-2.72 and WP-2.73, the rock and karst kinds; then the painted saga from WP-2.51 on, with WP-2.74 directly after WP-2.53 and WP-2.75 after WP-2.60's follow-ups; WP-2.76 and WP-2.77 before WP-2.7, the dioramas, which will want formations and quarries; P-039's other packages where D-316 puts them. WP-2.38 narrows: the karst kind is gone, arches and hoodoos come as contained shapes from WP-2.37's mesher, and it keeps the selection of wonders.

## Open questions

- How many eras and how much randomness per world: a fixed script of seven eras, or a seeded order (a world with two orogenies, a world without flood basalt)? Recommended: the fixed script, with each era's extent drawn per world.
- Whether fantasy rock (shard-touched stone, glassed sand) belongs in the column or stays a scar on the surface (D-207 keeps scars off the rock maps).
- Whether the player can read the geology directly: a geologist trainer, a map that shows rock, ore prospecting as a skill.

## Decision

- **D-317 holds** (Niklas, 2026-12-06): Wanderglobe adopts a geology layer: a lithology built from a simplified geological history, with bedding and dip, read through one rock function by the erosion, the tile kernel, the paint, soils and vegetation, settlements and resources, and later by the historian and the director.
- **D-318 holds** (Niklas, 2026-12-06): the current karst towers are removed; karst emerges from the limestone profile and the erosion.
- **D-318 clarified** (Niklas, 2026-12-06): karst towers may return from the geology, ideally in the height field; they do, as a stamp kind with walls up to about 80°, without overhangs (Karst).
- **D-319 open**: one run order for P-039 and P-040 together (Recommendation).
- **D-320 holds** (Niklas, 2026-12-06): every proposal file is named `P-nnn-slug.md`; this file became `P-040-geology.md`.
- **D-321 holds** (Niklas, 2026-12-06): generation time is not a concern, as a general rule; budgets apply to play only.
- **D-322 holds** (Niklas, 2026-12-06): the geology records potential caves, which the historian and the director may pick for dungeons, empty ones included.
