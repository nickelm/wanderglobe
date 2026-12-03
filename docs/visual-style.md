# Wanderglobe: Visual Style Guide

*The source of truth for how the world looks: rendering, models and the map. Companion to `docs/world-design.md`. Part I covers the world view, from standing height to about 20 km; Part II the illustrated map of the globe. Above 20 km the free camera keeps Part I's renderer but nothing in Part I is tuned for orbit.*

*Status, 2026-11-26: this guide describes the renderer as the code has it. Wanderglobe is now a fantasy role-playing game (`docs/design.md`): cartoony and charming, retro low-polygon, flat-shaded, seen in third person. The principles, terrain, vegetation, sky, water, effects and map sections hold as they are. Items that belong to a modern setting are decided out by `docs/decision-log.md` D-043 (2026-11-26), to be removed or recast in phase 2: streetlights and lit window bands (WP-2.28); concrete slabs, microdistricts, tower downtowns and the industry kits went in WP-2.4 (2026-12-02). The game's interface is deferred to phase 5 (D-049). Railways were removed in WP-2.1 (D-065, 2026-11-28); roads took stone, gravel and dirt surfaces and the map lost its route numbers in WP-2.2a (D-066, 2026-11-30). Everything stays here until the code changes, and the guide changes in the same commit.*

## Summary

One world, two views, each with its own visual language.

- **The world view** is low-poly and painterly: smoothly shaded ground and faceted, flat-shaded models under a soft, physical sky with volumetric clouds, aerial perspective and long shadows. Every model is built in code from a small spec, carries its color per face, and reads from its silhouette.
- **The map** is an illustrated globe: hand-drawn relief, painted biome fills with procedural patterns, low-poly glyphs for mountains, forests and towns, cartographic labels, and the night side and the weather drawn as information. It abstracts, exaggerates and labels.

Both views draw the same world and share its palette family; nothing else is shared between them.

# Part I: The World View

## Principles

1. **Smooth ground, toy-like models, soft air.** The ground is shaded smoothly everywhere, crags, cliffs and summits included: one smooth normal from the drawn surface, its geometry still the same mesh, and its covers (rock, snow, grass, fields, ice) chosen and blended per pixel with soft transitions, never per face (WP-2.42c, D-230). Models, buildings, trees and figures keep their faceted, flat-shaded, toy-like faces. Atmosphere, clouds and light are soft and continuous.
2. **Silhouette first.** Every model must be identifiable from its outline alone: a conifer from a broadleaf, a house from a hall, at a glance and at a distance.
3. **Color by face on models, paint on the ground.** Models carry color in vertex colors, with no textures and no normal maps. The ground near the camera wears painted textures made in code at startup (WP-2.43): large soft blotches, a few crisp strokes and a gentle normal map, which modulate the ground's own color and fade out within a few hundred meters. Never photographic, and nothing is loaded.
4. **Sturdy and slightly cartoony.** Proportions are chunky: thick trunks, broad canopies, wide stances, blocky people. Nothing is spindly. Thin features that would alias or flicker get thickened or removed.
5. **Light does the drama.** Scenes look best at low sun angles. Haze, bloom on emissive lights and long shadows give scale and mood without adding polygons.
6. **Readable at every height.** The style must hold from a character's eye at 1.7 m, where the ground shows height and drift, to a few kilometers up, where terrain, forests, rivers and towns read as a patchwork. Detail that only reads at 10 m lives in the ground cover and costs nothing above a few hundred meters.
7. **Every place has a look.** A region should be recognizable within seconds of arriving: zones carry their own palette shift, haze, light, vegetation and landforms, and each world has a few memorable wonders. The palette leans bright, and slightly outlandish scenery is welcome where it plausibly extends something on Earth.

## Rendering Model

- **Flat models, smooth ground.** Models use per-face normals (`MeshStandardNodeMaterial` with `flatShading: true` derives them from screen-space derivatives). The terrain and the canopy shell take the smooth normal of the drawn surface, stored per vertex and morphed with the level of detail (D-226), tilted by the snow's drifts and the canopy's lumps; nothing on the ground is lit by its face's plane (D-230).
- **Color source.** Models use vertex colors. Terrain colors come from the biome maps per pixel, a few shades per biome varied by smooth noise fixed to the world (Shades), so neighboring faces of the mesh never read as facets.
- **Materials.** Mostly rough, non-metallic surfaces (roughness 0.8 to 1.0). Canopies, water and wet surfaces get lower roughness for specular highlights.
- **Lighting.** One directional sun plus hemispheric sky light, with the sky light's colors taken from the current sky gradient so shadows pick up the sky's tint. Terrain casts shadows through a height-field shadow baked around the camera, with soft edges that widen with distance and reach hundreds of kilometers at low sun; trees, buildings and figures receive them and cast none yet. Shadows are deep and blue, never black: under a low sun, surfaces are exposed up to 1.7× over the sky so the ground stays readable under a bright dusk sky. Sunlit snow sparkles toward a low sun, in full sun only (none in a shadow's soft edge), and rain darkens the ground and leaves a sheen on pavement.
- **Ambient occlusion.** Baked per vertex into model colors at build time. There is no screen-space AO.
- **Ink outlines on models, no cel shading.** Models (buildings, bridges, props, figures) carry a dark ink outline, `#1A1B1D` and about 1.5 to 2 px wide, around their silhouettes and where their parts meet, drawn by an inflated back-face hull. It is on by default and switchable in the debug panel; terrain, trees and clouds stay unoutlined, and nothing takes cel bands: models keep their flat facets and the ground its smooth shading.

## Terrain

- **Smooth ground.** Every face of the terrain takes the smooth normal of the drawn surface, per vertex and morphed with the level of detail (D-226), crags, cliffs and summits included (WP-2.42c, D-230): no face keeps its own plane's normal, no band of cragginess decides between smooth and faceted, and no dither runs along facets, so the mesh's triangles do not show in the light and a change of level moves the light only as far as the surface itself moves. The mesh still carries the shape: near the ground its cells are roughly 20 to 60 m, so mountains keep their carved forms; level 9 gives 24 m a few hundred meters away, and under a walker's feet the finest level, 12, gives 3 m (WP-2.14c), so the ground the walker stands on is drawn where it stands, on the same broad shapes (the render detail stops at level 9's octaves, D-175; finer shape comes by terrain type with WP-2.15). With distance the LOD coarsens the mesh at the rate it shrinks on screen, so its cells stay about 20 to 40 px across while growing in meters; haze softens the far ground. Ground whose data strays far from its mesh (a tile's geometric error from its samples more than twenty times the fixed share of its spacing, about the roughest quarter of tiles) refines further (D-144, WP-2.13a).
- **Ridges and summits.** A crest reads as one continuous edge against the sky and a summit as a small rounded top a few mesh cells across, with shoulders below it; neither shows a row of narrow teeth along the crest nor ends in a spike of one vertex. Not every range is equally sharp: young ranges (collision ranges, volcanic arcs) are tall, steep and craggy, their alpine relief a quarter taller than old ranges' and their crests rounded over about one sample of the finest bake (50 m), so summits come to a point a few mesh cells across; a faint stair-step may show along a crest that crosses the samples aslant, but no teeth; old mountains are worn, their crests rounded over 120 m or more into broad tops. The tiles leave out waves too short for their samples (WP-2.40, D-189). Sharper rock at walking scale belongs to the micro-relief by terrain type (WP-2.15). Until WP-2.42c, smooth rock slopes under low light showed a mottle of squares about 48 m across, the finest bake's own relief at the scale of its samples drawn facet by facet (D-220); with the smooth normal everywhere they are gone from the summit's frame, and the bake's relief at that scale shows only as a soft unevenness of the light.
- **Hill country.** Lowlands roll (WP-2.41): from a walker's eye the horizon is closed by swells a kilometer or three away, domed on top with broad saddles between, never a uniform noise. The hills are steep enough to shade (WP-2.41c): flanks of 15 to 35% under domed tops and above flat-floored valleys, so a low sun lights one side of a swell and leaves the other in shade, and from a rise a walker looks across a valley to its far side; spurs, coves and hummocks break the flanks into nooks. Hillier districts alternate with open vales. Each kind has its look and its cause in the rock: low vales on clay, taller smooth downs on chalky limestone, scarplands on layered rock near a basin's rim (a steep face of a hundred meters or so with ravines cut into it, a long gentle back, now and then an escarpment of a few hundred meters with a tableland above a vale), fields of low whalebacks all lying one way on glacial till, knobbly knoll country, steep-sided domes with bare tors, on old shields, foothills toward a range. Dells and hollows sink into the swells. Floodplains, lake shores, coasts, basin cores and the ground under villages, towns and cities stay flat, so settlements sit in the folds of the hills and rivers wind on level ground.
- **Shades.** Each biome has three to five shades (four by default), picked per pixel from slope, altitude, moisture and a low-frequency noise term; a continuous detail noise of cells 256, 64 and 16 m, each fading out as it shrinks under a few pixels, varies the brightness by up to ±12%. This gives a mottled, painted look from afar, and no color follows a facet (WP-2.42, WP-2.42c); near the camera the painted ground below adds the material's own detail.
- **Rock and snow.** Steep ground turns to rock shades and cold ground to snow (two shades), which slides off ground steeper than about 30–45°, so high ranges show gray rock between snowfields. Both are decided per pixel, by the slope, the climate and the low-frequency noise, and blended across soft edges (Soft snow and ice), never per face, so a change of level of detail does not reshuffle snow and rock (WP-2.42c, D-230). Rock's color varies with the same smooth detail noise, by up to about ±25% of its tone over tens to hundreds of meters, in place of the per-face speckle it had before WP-2.42c. Near the snow line the low-frequency noise makes a patchy band hundreds of meters wide, and trees decide the same way at their own spot in the band.
- **Soft snow and ice** (WP-2.42b, WP-2.42c). A snowfield, or the ice sheet's bare ice, reads as a surface rather than a cutout. Its edge, and a rock outcrop's, steps through a pale ring of thin snow or scree about 5 m wide (half cover; narrower where the cover changes faster than a quarter of its range in 5 m), ragged by noise of 8 m near the camera; each step is blurred over about 0.8 m or three quarters of a pixel, whichever is wider, so the edge is a soft blob with a pale rim near the camera and a soft step from afar, never a hard line (D-232). Its tone varies by about ±10% with the detail noise, darkens by up to 12% in the hollows of drifts and grays by up to 14% on steeper ground, so it holds its shape under an overcast sky; and within 8 km its normal follows drifts 64, 16 and 4 m across (slopes of about 10–15%), so its sunlit sides differ.
- **Dry rock.** In horizontally layered sedimentary rock under a dry climate (red rock deserts above all), rock is layered: each 75 m stratum is a cliff in one of the sandstone shades over a foot of red shale, and the dry ground below the cliffs takes a red tint. Rocky deserts and sand seas have no benches; their mountains are bare faceted rock in the rocky desert's shades. Only layered sedimentary rock is terraced.
- **Rock by lithology.** Rock faces take their shades from the rock beneath: granite pale gray, schist darker and greenish, sandstone in the strata shades, limestone near white, basalt and volcanic ash near black (`#2E2B2B` to `#4A3F3A`), with black sand on volcanic coasts.
- **Natural wonders.** The tiles shape the chosen wonders a height field can hold, heightened from Earth: a tepui is a table some 6 km across, 900 m above the ground on sheer walls; a caldera is a rim 350 m high round a bowl holding a crater lake; a monolith is a dome 380 m high on near-vertical flanks over a plain; a blue hole is a round shaft 125 m deep in shallow sea. A wonder stands on the most even ground within 8 km of its place, and where none is even enough it stays unshaped rather than drawing walls. Falls, travertine terraces and mineral bands wait for river and color work, and the basalt causeway for its props; the karst bay and pillar forest are fields of props.
- **Glaciers and fjords.** Glaciers fill the heads of high troughs in the glacier shades, below arêtes and cirques; troughs that reach the sea are fjords with steep walls and deep, dark water.
- **Closed basins.** Salt lakes in brine colors, turquoise to pink with salinity, and playas as perfectly flat white crust (`#F1EEE6`, `#E6E1D3`), with pale rings of former shorelines on the slopes around them.
- **Gullies.** Soft rock under a semi-arid climate is cut by dense gullies and badlands; gullies finer than the mesh are darker shade lines along the downslope direction, fading in below about 2 km.
- **Water in motion.** River water on steep reaches (falls and rapids) is drawn as white water rather than a reflecting surface.
- **Silt.** Warm rivers' water is brown under its sky reflection; cold and temperate rivers stay clear.
- **Shallows and reefs.** Water color counts the first few tens of meters of depth at Earth depth, so lagoons, reef flats, skerry sounds and lake margins read turquoise over sand and deeper water darkens; warm coasts carry reefs with a surf line on the crest. Lakes keep a darker water color so shallow ones still read as water, and lakes in dry land are white salt pans, the playas of closed basins.
- **Coasts.** Headlands of coasts with relief end in cliffs, with rocks and stacks offshore; the coves between them hold sand beaches (`#C9B48A`) over a pale, shallow shelf. Glaciated coasts keep their bare-rock skerries, and islets raised from the sea are bare rock.
- **Wetlands.** Flat, wet ground at a river's, a lake's or the sea's level is olive marsh (`#6B7A4E`) with dark pools drawn as water; warm, low coasts grow mangroves.
- **Rivers run downhill.** A river's water surface never rises downstream, through canyons, confluences and falls alike.
- **River banks and white water.** Bars of sand on lowland rivers and gravel on steep or glacial ones lie along the water, and a narrow darker band marks the bank where a river is drawn at its true width. Fast reaches foam along their banks and, on the steepest, across the channel; lakes have a faint foam line at the shore.
- **Natural banks.** No river runs straight: every channel wanders a little and narrows and swells along its course, and its banks are ragged at a few widths and finer, from noise fixed to the ground. The detail shows where a river is drawn near its true width and gives way to a smooth line at a distance, so far rivers do not shimmer. Trees grow to the drawn water's edge but never stand in it.
- **Meanders and floodplains.** Large lowland rivers wind across level floodplains in bends about 10–14 widths long, with oxbow lakes and abandoned channels left by cutoffs; mountain streams run nearly straight in their valleys. Oxbows and delta distributaries keep the river's darker bank.
- **Farmland.** Near settlements and on flat lowland, a Voronoi field pattern assigns each cell a crop color (wheat, green crop, fallow, pasture). Field cells are a few hundred meters across with slight color variation; each pixel takes the field it lies in, so field edges follow the fields' own boundaries rather than facets (WP-2.42), and the farmland fades in across its own edge rather than switching (WP-2.42c), and distant fields draw toward their mean color. Fields are cells of a Voronoi diagram on the sea-level sphere with an integer hash the CPU shares, so hedgerows follow their boundaries.
- **Rivers from above.** Rivers render as bright ribbons that mirror the sky color, with a narrow darker bank. They are the most visible terrain feature from altitude.
- **Roads.** Thin, muted brown lines from vector data, visible below about 3 km, drawn in the terrain shader with no ribbon geometry, each in the color of its surface and of the soil it crosses: no asphalt. The soil comes from the climate: brown earth `#8A7458`, gray-brown `#7E7568` in the cold, ochre dust `#C4A26A` in dry land, and red clay `#A4583A` on red rock and in the hot, wet tropics. Local roads (5 m) are dirt in the soil's color; main roads (8 m) are packed gravel, a paler mix of the soil and stone `#B4AA96`; within 1.5 km of a town's center and 3 km of a city's, roads are cobbled in stone `#958B7C`. The tracks to the smaller villages and the hamlets (the world graph's topology, D-140) are not drawn until the zone tier aligns them. Where two roads meet, the better surface wins. Rain darkens them as it darkens the ground; there are no painted lines. Embankments and cuttings are terrain shaped by analytic edits, their banks a little lighter (fill) or darker (cut) than the ground beside them, and mountain roads climb in switchbacks. Fills deeper than 6 m are causeways, whose banks the terrain shader faces in dressed stone: courses 0.7 m high by elevation and blocks about 1.6 m long, offset by half a block per course, in three stone shades (`#A49B8B`, `#B3AA98`, `#958C7D`) over dark mortar (`#5F584E`), fading to their mean color as a pixel grows from 5 to 30 cm. The shader finds a faced bank by its distance from the road (within its fill's run), a facet facing away from the road and its slope, from the fill each road segment carries in its code, so the banks stay the one height function's terrain and snow and canopy still cover them. Every road winds: on level ground a seeded wander bends it every kilometer or so, in hills it follows the contours, and it crosses rivers squarely; main roads swing in longer, wider bends than local roads, and no road keeps a straight of more than a kilometer or two. Bridges draw nothing on the ground; a road into a carved tunnel ends at its portal, where the terrain opens (Tunnel kit). Near the camera a road shows its use (the road profile, WP-2.30, `roadProfile.ts`), from its center line outward: a dirt road has a grass median about half a meter wide, narrowing to 60% and widening again along the road, between two ruts 0.3 m wide at a cart's gauge of 1.4 m; a gravel road has a pair of ruts per direction (at ±1.3 and ±2.7 m) and no median; setts lie in courses 0.15 m deep of setts 0.25 m long, every other course offset by half a sett, each sett its own shade and a slight tilt between dark joints, within 30 m. Ruts are darker than the road, their walls tilted as flat facets; their depth and their line wander over 16–32 m. Every road rises to a slight crown, drawn as six bands of one tilt each, and its track is packed paler than the loose soil beside it (dirt by 14%, gravel by 6%, with a grit of 12 cm cells on gravel); beyond its edge lies a ragged worn verge up to a meter wide, then about a meter of grass in place of crops or the forest floor (pasture-green on farmland, the open ground's own grass elsewhere), so a lane reads against a tilled field of its own soil. The median and the grass verge never end on a line: their grass thins out across each edge in clumps of about 0.6 m, and every few meters a stretch runs thin or half bare, so neither reads as a painted stripe. A dirt road has a pothole every hundred meters or so (a few on gravel), 0.25–0.6 m across, a dark floor in a rim of six tilted facets. After rain (ground wetness from about 0.15) the rut floors hold pools broken along the road and the potholes fill, flat mirrors of the sky (the water's sky reflection, under a deck its gray light) with the sun's glint. All of it is shading on the one height function's ground: each part fades to the plain road as a pixel outgrows it (ruts and potholes by about 0.2–0.35 m, the median by 0.35 m, the verges and the crown by about a meter, the packed shade by 2 m), and the whole profile fades out from 1.5 to 2 km, so the far road is drawn as before.
- **Painted ground.** Within a few hundred meters the ground wears a painted kit (WP-2.43, P-033): eleven materials painted in code at startup from the kit's own seed, the same in every world, each a tileable 512 × 512 texture of albedo and relief with a gentle normal map, in one texture array with mipmaps. Grass in large soft daubs of warm and cool greens, clumps of a dark heart and blades fanning out light at the tips, and a few flower flecks in small clusters; dirt in soft blotches with a few cracks and half-buried pebbles; sand in wavering ripples with a few shells and dark grains; granite in jointed blocks, each of its own tone and rounded off toward dark joints that fade in and out, with lichen dots; sandstone in beds of their own tones with small ledges and short joints; snow in long wind-shaped drifts with a few brighter wind-cut edges; ice in blue-white plates with cracks and trapped bubbles; the forest floor in needles, leaf clumps and twigs; crops in rows, stubble and plowed furrows. The albedo varies around a mean of 1 in linear terms and multiplies the ground's own color, so the palette and the covers stay the source of color and a material takes every climate's tone; the normal map tilts the smooth normal. A pixel blends the materials of its two strongest covers by their weights and reliefs (rock is sandstone where it is dry and layered, granite elsewhere; bare ground is sand in deserts and on beaches, dirt elsewhere), and a dirt or gravel road takes the dirt, in towns too, and its grass verge and median the grass; setts and towns' own ground keep their colors. The paint lies in world space along the world's axes, the two nearest the normal blended by relief, so cliffs do not stretch; ground lying between two axes takes both, each stretched up to 1.4 times. Sandstone's beds stay level on any steep face. Each material repeats every 4 m (grass, dirt, forest floor, fields) or 8 m (sand, rock, snow, ice) and most are laid twice, the second time turned and 1.8 times larger, so no repeat reads; crops' rows run one of two ways by the field and fade sooner, where a pixel's long side spans a row, so a field seen at a grazing angle does not stripe. It fades out between 150 and 400 m and as a pixel grows from 0.3 to 1.2 m on the ground, so the view from afar is unchanged.
- **Ground detail near the ground.** Below a few hundred meters the ground gains detail in the same slightly cartoony style, never photographic. Fine relief can be stepped: virtual micro-facets about 0.5–4 m across by land cover, each with one normal and one shade, as a bump map; they are costly near the ground and off by default, and since D-230 smoothed the ground they wait for P-033's ground near the walker. Snow keeps its own normal and sparkle; wet ground, ice and smooth rock glint per micro-facet toward the sun. Ground cover is fat and chunky: grass in tufts of a few wide, blunt blades with dark bases and light tips, sparse muted flower tufts in meadows, tussocks, reed clumps and lumpy bushes, and hefty low-poly boulders of a dozen to forty faces; each takes its color from the ground under it. The near cover kit (WP-2.31; specs only, placed from WP-2.33) adds the forest floor's kinds in the same chunky style: ferns as a low rosette of nine drooping fronds and an upright shuttlecock, plant throughout so they take the ground's color; a sawn stump 0.31 m high with a pale cut face (under the walker's 0.35 m step) and a broken one with weathered splinters to 0.95 m, both with buttress roots; fallen logs of 3, 6 and 10 m with pale wood at their ends and broken branch stubs, the longest a whole tree with its root plate of earth; stumps and logs in flat bark browns in large patches, never a bark texture; clusters of two or three mushrooms in muted caps (brown, tan parasols, brick red) on pale stems; and stones of 6, 16 and 27 cm in the rock shades. Wood, mushrooms and stones keep their own colors (D-138). Ferns, stumps and logs have far models (`<id>-lod`). Along roads the cover keeps to the road profile: short tufts grow on a dirt road's median and from 0.3 m beyond a road's edge, flowers and pebbles from the grass verge out, and everything taller (tussocks, reeds, bushes, boulders) stays off the road's whole clearing, 8 m beyond its edge. Cover sways with the gusts. Dust, grit and spray kicked up from the ground are wispy and soft, like the rest of the air.
- **Settlements.** Every settlement is planned, hamlets within 3 km of the camera: each grows from an organic core of wards round a market square or a green, with radial streets from the square to where the roads arrive, a ring round a town's core, lanes round every built ward and fields between the outer wards; no plan has a street grid (D-068). Hamlets are a cluster of 3 to 10 buildings round a green or a crossroads. Blocks are split into parcels with street frontage; each parcel holds one building by district and interim cultural style (temperate red tile and slate; ochre and white stucco under flat and low roofs; wooden houses under steep dark roofs; flat roofs and courtyards in arid land; pastel walls under low hipped roofs in the tropics); a village's plots hold a house and, on farms, a barn. Nothing rises above five floors but landmarks. Buildings are flat-shaded, vertex-colored and slightly chunky, with oversized eaves and chimneys, window bands in the wall shader within about 1.4 km, and plinths down to the lowest ground under them. Detail by distance: building kits within 0.6 km, boxes and roofs within 2 km, block prisms to 12 km, and beyond that only the ground's roof colors. The urban ground is drawn in the terrain: streets in the brown-gray of packed earth and setts with pale trodden edges, paths and stairs, courtyards, gardens, parks, squares, yards of beaten earth, stone paving on the quays, gravel, greens and churchyards from per-chunk feature fields; off the blocks the natural ground shows, and woods and parks inside a town keep their trees and canopy at every distance. Towns without a plan show the natural ground near the camera and their roofs from afar (the interim street grid went on 2026-11-30; their buildings still stand on its blocks until WP-2.4 plans them). Landmarks stand out (WP-2.4d): temples and halls with their towers (a spire, a lantern roof), and the settlement kit's models from JSON specs (`src/data/models/`, 42–150 triangles each): keeps with battlements and a corner turret, round watchtowers under conical roofs, windmills with four sails, bottle kilns, wells, market stalls under canvas, treadwheel cranes and standing stones; an arena is an oval of stone stands round a green. **Walls** (WP-2.39): the core of every city and larger town is ringed by a wall of warm gray stone (`stone`, `#9D9486`; merlons and trims `stone-light`, `#B9B09E`), 9 m to the wall walk in a city and 7.5 m in a town, with two chunky merlons on the outer face of every 7 m bay; stout towers 9–11 m across stand proud of it at its corners and every 70–80 m, round under steep conical roofs or square under pyramid roofs (`roof-red`; round in 70% of western towns, 80% of nordic, 30% of mediterranean, 20% of arid and 40% of tropical ones), and a gatehouse spans each street that passes it: a passage 5 m wide under a round arch through a block under a hipped roof, two towers flanking its outer face. All of it comes from the wall kit's JSON specs (`wall-*`). The wall follows the drawn ground: each bay is stretched along its section and sheared between the ground at its ends, plumb, its foot sunk to the lowest ground under it, and towers and gatehouses stand on the lowest ground round them. By distance: bays of 7 m with merlons within 0.6 km, plain 14 m bays to 2 km, plain 30 m bays with six-sided or plain far towers among the prisms to 12 km, so the wall and its towers read as a ring from afar. Kilns carry plumes of solid puffs that drift with the wind (*Effects*). Workshops and warehouses are timber and stone halls under pitched roofs; nothing modern stands in a settlement (D-043). At night about a third of windows light up, scaled by each settlement's lighting level, and streetlights line the streets; from afar the blocks show their windows as scattered points of light and the main streets keep their lamps out to about 12 km. The ground itself is not lit where no lamp stands: a planned town's soft glow on the terrain shows only beyond about 12 km, any town's points of light on the ground come in between 2 and 6 km, and the countryside's speckled village glow shows only from orbit. Ruin states: damaged buildings are blackened with broken roofs; a ruined one is a low mound of rubble. The map draws settlements its own way (Part II).

## Vegetation

Trees are the defining element of the landscape and deserve the most care. They are blocky, sturdy and slightly cartoony.

### Tree Kit

| Type | Biomes | Construction | Triangles |
|---|---|---|---|
| Conifer (fir, pine) | Boreal, temperate, mountains | Two or three stacked 5- or 6-sided pyramids on a short, thick trunk; the pine an umbrella crown | 30–60 |
| Broadleaf, oak | Temperate, savanna edges | One to three chunky low-poly blobs on a thick trunk | 40–80 |
| Birch, poplar | Temperate, river banks | Tall narrow faceted column, pale trunk | 20–40 |
| Palm | Tropical coasts | Short segmented trunk, four to six flat blade fronds (planned) | 30–50 |
| Acacia | Savanna | Flat, wide, faceted canopy disc on a forked trunk | 30–50 |
| Shrub | All | Single low faceted blob | 12–24 |
| Dead | Arid land, tundra, fire scars | Trunk with two or three angular branches | 12–30 |

The kit is built from model specs of class `tree`: fir, pine, oak, broadleaf, birch, poplar, acacia, shrub and dead tree, 20–70 triangles each, with far models of five of them and two bare winter models, a branching broadleaf and a birch. Crowns are jittered icospheres, lumpy and faceted, and carry two or three of the canopy shades below, so value varies within a tree as well as between trees.

### Proportions and Variation

- **Sturdy proportions.** Canopy width at least half the tree's height; trunk width at least a tenth. No thin branches.
- **Variation per instance.** Random scale (0.8 to 1.25 in open land), yaw, and a hue and value shift within the biome's canopy shades. Shift value more than hue: dark and light greens side by side read better than green and yellow. Trees stand on the local vertical, without tilt.
- **Placement.** Trees grow in clusters with clear forest edges. Forest boundaries follow the density map with a sharp threshold, and a thin band of scattered trees and shrubs softens the edge. Inside a forest, crowns stand on a jittered 8 m lattice, about the width of a crown, so the canopy closes, and each tree's top stands at its stand's canopy height.
- **Stands.** A forest is a mosaic of stands 100–400 m across, each with a composition, a height and a shade, so stand boundaries are steps in the canopy skyline and patches from above. Conifers take cold and north-facing slopes and the ground toward the tree line, broadleaf warm valleys, birch edges, clearings and riverbanks. Below an annual mean of about 6 °C forests are all conifer, and in the cold all pointed firs; pines join conifer stands as it warms. A forest's edge trees stand lower and grow to the stand's height a little inside, and the fringe in front of a forest takes after its stands.
- **Seasons.** Deciduous crowns turn yellow, orange or red as the surface temperature falls through about 12–7 °C (birch yellow, oak orange to red, broadleaf any), brown through 5–1 °C, and below about 0 °C each tree, at its own threshold, takes a bare branching model; the canopy shell over leafless stands is the gray-brown of bare twigs with the ground's snow showing through. Conifers and tropical forest keep their leaves. Grass and the forest floor brown from 12 °C on; snow covers the sloped faces of conifers' tiers, so a snowy conifer reads white.
- **Lines and singles.** Hedgerows on field boundaries, rows of poplars or birches along stretches of some roads (runs of half a kilometer that start and stop), woods along rivers and streams, and a lone large tree every few square kilometers of open land: what a traveller navigates by. Hedgerows follow a region's climate, not its biome: temperate maritime climates on rolling farmland are hedged like bocage, continental plains keep a few shelterbelts on their field edges, and a regional term over a few hundred kilometers lets regions of similar climate differ. A hedge is a line of shrubs about 3 m tall with a tree every 35 to 40 m, on the boundary of the fields the terrain paints. Rows of trees stand just outside a road's clearing on one side or both, on 8, 20 and 30% of the roads from the largest class to the smallest: poplars in temperate land, birches in the cold, broadleaf in warm country, none in arid land. Woods along rivers and streams in open land stand in up to four rows on each bank, the nearest nearly closed and the outer ones thinning. About one in three cells of open land about 770 m across holds a landmark tree, 1.6–2 times the usual size (an oak; a fir in the cold, broadleaf in the tropics, an acacia in savanna, a dead tree in arid land), the same in every visit.
- **Shades.** Near trees keep the canopy shades of the palette; contrast comes from stands and species rather than brighter greens.

### Level of Detail

A forest is a volume with a canopy height H: zero in the open, the stand's height inside a forest, with the edge on the forest density contour. Line of sight and anything a game drops into a forest read the same H. Three layers draw it:

| Layer | Representation | Range (laptop default) |
|---|---|---|
| Near trees | Instanced tree kit: crowns only inside stands, whole trees on edges and in the open | 0–600 m |
| Edge trees | Whole trees along forest edges, in the fringe and in the open | 0–1.2 km |
| Canopy shell | The terrain's tiles drawn again, lifted by H, shaded smoothly in the stand's canopy shade | 0–12 km |

Beyond 350 m every tree takes its far model, one cone or one lumpy blob on a trunk (18–28 triangles).

- **Understory.** Near the camera the shell sinks to about 60% of H and fills the gaps between instanced crowns, so no ground shows through a closed stand; toward the near band's edge it rises to H as the near trees shrink into it.
- **Edges.** The shell rises from the ground a mesh cell inside the forest's edge to its height a cell further in, behind and below the edge trees' crowns. Lanes open through it along roads and over towns.
- **Shading** (WP-2.42b, WP-2.42c). The shell is lit by the ground's smooth normal tilted by the canopy's lumps (45 m), everywhere and on every slope, so a forested hill shades as a rolling hill and the steps between stands of different heights do not show as facets; it takes the stand per pixel, so the border between two stands is their own and not a facet's (D-230). Its edge rises from the ground over a mesh cell, as the geometry does, and is lit as smoothly as the rest; the edge trees in front of it carry the forest's outline. Seen from below, the sheet is the crowns' dark underside. Individual trees stand near the camera (the near and edge trees), so the smooth shell only shows at a distance.
- **Snow on the canopy** (WP-2.42c). Snow on a stand reads as snow on trees from afar: the crowns hold a share of the ground's snow, about 45% on broadleaf in leaf and 20% on conifers, less on slopes (none past about 53°), so from afar a snowy forest is a dark, frosted gray-green, clearly darker than the white open ground around it, and mixed stands take the gray-brown of their bare broadleaf (D-233). Within a few hundred meters, while a pixel is under one to three meters, the share gathers on crowns about 6 m across, white tops over dark green, fading to the even frost as they shrink under a few pixels; nothing larger forms a pattern, so the forest never reads as a dappled patchwork. Leafless broadleaf shows the ground's snow through its twigs.
- **Never on the ground.** Wherever the shell would come within 0.25 m of the ground, or 0.005% of its distance from the camera (0.6 m at 12 km), it is cut and the terrain shows: in the fade band toward 12 km and under stands with a low top, the two surfaces never share a depth and never flicker.
- **Ranges are to scale with the machine** (quality tiers below, not yet built); the shell will not, so a slower machine sees fewer individual trees but keeps every tree line.
- **Shadows.** Trees cast none for now; baked occlusion in the crowns and the dark understory carry the depth cue.

Beyond the shell's range, forests are dark canopy masses in the terrain shading with a sharp edge on the forest density contour. The map draws no individual trees at all (Part II).

## Water

- **Ocean.** Calm, deep-colored water with faint, large facets from a low-frequency normal pattern. Color shifts from deep blue-green offshore to teal in shallows, with a pale foam line at the coast. From altitude the sea must not read as one repeating texture: gusts and calms that do not repeat break its glint into patches and streaks along the wind, while the sun's sparkle off resolved waves stays in low views, a long swell runs at sea, broad patches shift its color slightly, and storms raise whitecaps.
- **Reflections.** Fresnel blend toward the sky color, plus a stretched sun glint that forms a soft column at low sun angles. Rivers drawn wider than a pixel for legibility reflect only their true width, so distant rivers do not glitter.
- **Rivers and lakes.** Same material, calmer, with stronger sky reflection.

## Sky, Atmosphere, and Clouds

- **Aerial perspective.** The single most important effect for scale. Distant terrain fades toward the horizon color of the sky, with a slight violet cast at dusk. Haze is tuned so ridges 30 to 60 km away read as layered silhouettes. Clear air shows about a third of the physically consistent haze over ground nearer than about 20 km, so the ground keeps its palette, and the full amount toward the horizon; weather raises it.
- **Sky gradient.** A physically motivated sky from a sky-view lookup table with multiple scattering, soft and free of facets, then color-graded toward warm, painterly tones: in-scattered light gains saturation around sunrise and sunset. The sun is a white-hot disk three times the real one's size (0.8° in radius, for a storybook world) with a halo; the moon, as large, shows its phase; stars come out in deep twilight and turn with the planet.
- **Time of day.** Full day-night cycle. Golden hour and dusk are the showcase; midday uses a pale, slightly hazy sky; night relies on emissive lights, moonlight and a dark blue ambient: under a moonless sky the land is a silhouette, under a full moon it shows dimly.
- **Golden hour and afterglow** (targets, D-098, 2026-11-30; judged on the sky study's sheets, `VIEWS=study`). From +6° down to the horizon the light on the ground is warm and long, and snow and peaks take a gold-to-pink alpenglow by +1°. Between 0° and −4° clouds are lit orange to red, toward the sun and away from it, with red undersides under a broken sky, and fade to gray by −6°. Opposite the set sun the Earth's shadow rises from −2° as a blue band under a warm belt, with a soft edge. To get there on a small planet, sunlight on surfaces and clouds crosses half of Earth's air path near the horizon (`earthPath` 0.5: the optical depth scaled by Earth's air mass over this planet's, up to 2.3× at the horizon on 500 km), while the sky's own scattering keeps this planet's path and takes its twilight colors from the ozone; the planet's shadow edge in the sky is about five suns wide. Known gap: the band stays a saturated blue at −6° rather than blue-gray, since less ozone turns twilight olive.
- **Clouds.** Soft, volumetric cumulus, stratus decks and storm towers that contrast with the hard geometry. They are marched in 3D at a third of the resolution (a quarter and a half at the other quality levels), shaped by the live weather field (cover, cloud base, precipitation, storm cells) and by tiling noise volumes; the weather decides how deep a cloud grows, from 700 m heaps with flat bases to anvil towers of 11 km. Cloud bases stand on the mean height of the ground as drawn, so over high ranges cloud hangs among the peaks and summits break through it. Clouds catch warm light on top and stay cool and gray underneath; at low sun their sides turn gold, then pink, and a thin cirrus sheet high up keeps color above the horizon after the ground is in shade. Their shadows drift over the terrain under them, and under a closed deck the sky light turns gray and dim. The camera moves below, through and above them. Clouds never flicker or crawl: the march samples at fixed offsets that the filter averages, with no per-frame jitter.
- **Fog, haze and dust.** Fog lies on the low ground and thins with height, in banks and flat wisps that drift with the wind; it takes the light's color, gold toward a low sun, blue-gray in shade, and dark at night. Mountain and cloud shadows cut through it as shafts at low sun. A dust storm is an ochre layer with a billowing wall, and from inside it the sun is a dull disk. Clear air costs nothing.
- **Rain and snow.** Far precipitation is gray veils that hang from the cloud base and lean with the wind. Near the camera it is particles: drizzle as sparse fine dashes, rain as steady streaks, a downpour as a dense leaning sheet in gust bands; snow as soft flakes that sway, a blizzard as flakes streaming flat. Streaks follow the particle's motion relative to the camera, so rain from a fast camera radiates from the direction of travel. Particles take the light of the air they fall through and never glow against it; nothing falls above the cloud.
- **Lightning.** A jagged, branching bolt with bloom from the cloud base to the ground, a short pulse of blue-white light on the ground and in the cloud and rain around it, and thunder after the delay its distance gives. A flash lights the murk toward the strike and never turns the frame white.

## Zones

A zone is a named region 16–63 km across with a coherent look. Its recipe shifts the biome colors within limits (hue by up to ±10°, warm hues of rock and sand only toward orange so red never turns pink; saturation and value by up to ±12%), and sets the haze color and density, the sky grading and the sun's warmth, the weights of the tree and ground cover kits, the landform props, the cloud regime and ambient particles (dust, mist, drifting snow, pollen). Where a ridge, river, coast or escarpment divides two zones, the change happens there; elsewhere it blends over about 1–2.5 km. Today the palette shift is applied per vertex, and haze, grading, warmth, clouds and particles are stored in the recipe but not yet applied. Zones keep the world coherent: the shift never takes a biome outside its own family of colors, and every zone stays under the same sun and sky.

## Models

### Polygon Budgets

| Model | Triangles |
|---|---|
| Person (the walker and any figure of its class) | 60–150 |
| Craft (a cart, a boat, a vehicle a game may add) | 150–800 |
| Building | 12–200 |
| Tree | 12–80, far models 18–28 |
| Ground cover (tufts, reeds, bushes, boulders, slabs, pebbles; the near kit's ferns, stumps, fallen logs, mushroom clusters and stones) | 8–40; near kit: ferns and stumps 30–40, logs 24–40, mushrooms 12–30, stones 8–14; far models of ferns, stumps and logs 9–12 (the fallen tree with its root plate 20) |
| Bridge kit part (one spec: an arch bay, a pier, a deck, a rope) | 12–200, as a building |
| Bridge (stone, timber, rope; over a river or a valley), merged per structure | About 900 (three river arches), 2,400 (a 70 m trestle), 3,600 (a 130 m rope span), 2,800 (a 260 m valley bridge) to 21,000 (a 1.2 km piece in three tiers) |
| Tunnel kit part (one spec: the portal, a torch) | 12–200, as a building |
| Wall kit part (one spec: a curtain bay, a tower, a gatehouse) | 12–200, as a building: a bay 36 (12 far), a tower 100 round or 42 square (32 and 18 far), a gatehouse 164 or 136 |
| Town wall, per 100 m of curtain | About 370 in the kit (26 a 7 m bay without its bottoms and the ends where bays meet), 45 in boxes, 20 in prisms; towers and gatehouses on top |
| Tunnel, merged per chunk of up to 400 m | About 1,130 (a 27 m tunnel: two portals, their cuttings and torches), 5,800 (a 480 m tunnel in two chunks), 87,000 (an 8.4 km tunnel in 21 chunks: about 4,200 a chunk, 10–11 per meter); flames 10 per torch |
| Landform prop: karst tower, sandstone pillar, inselberg | 30–200, far versions near 30 |
| Landform prop: sea stack or arch, hoodoo cluster, natural arch, basalt column cluster (planned) | 30–200 |

### People

Figures are toy-like: a blocky torso, a round head with a simple face or none, short limbs as boxes, wide stance, oversized feet. The walker in the demo is one spec of class `person` (`figure-walker`): a six-sided torso, a blob head, mirrored box arms, legs and boots, in skin, cloth and leather model colors. A game's characters follow the same construction and budget; variation comes from color groups and scale, not from finer geometry.

### Buildings

- **Kits.** Houses (gabled, with oversized eaves and chimneys), larger houses, and the settlement kit of WP-2.4d: townhouses on stone ground floors, stone tower houses, timber workshops with a chimney, bottle kilns, round thatched granaries, windmills, wells, keeps, watchtowers, market stalls, treadwheel cranes and standing stones, in plaster, timber, stone, tile and thatch. The wall kit of WP-2.39: curtain bays with merlons, round and square wall towers and two gatehouses, with plain far versions of the bay and the towers. The town scatter (towns without a plan) uses the houses, townhouses, tower houses, workshops, kilns and granaries; planned settlements draw their standalone landmarks from the same specs.
- **Night.** Windows, streetlights, floodlights and beacons as emissive points.
- **Bridge kit.** One structure over each river crossing, and stone bridges over dry valleys where a road would otherwise be filled more than 25 m, cut into pieces of at most 1.2 km that meet at a shared pier. Bridges are timber, stone or rope (over a river, the world graph's kind, or for a crossing the graph does not know the same rule from its span and its road's class; rope where a local road's deck stands 20 m or more over a gorge no wider than 150 m); each record carries its kind, span, height, arch count and name. Each kind is a style of the kit (`BRIDGE_KIT` in `bridgeKit.ts`) that places parts built from model specs (`bridge-*`), each on a frame sheared to the deck's grade, so arches, decks and planks follow the road while piers and posts stand plumb; a new kind is a style and its specs. **Stone** bridges are round arches of warm gray dressed stone (`#9D9486`; arch rings in lighter patches over dark soffits, string courses and parapet copings `#B9B09E`), one arch per 25 m (`archSpan`) of the record's span, on stout piers a fifth of the spacing thick, under a deck of setts (`#958B7C`) between low parapets. Over a river the arcade spans the river in the middle of the line between abutments, its piers carry pointed cutwaters, and a low deck flattens its arches (to no less than 0.35 of their span). Over a valley the arcade strides the whole line, and wherever the deck stands more than 1.5 arch spacings over the ground a second tier of arches carries the piers, about 2.5 spacings down a third, like an aqueduct's; each lower tier steps out a little thicker than the one over it. **Timber** trestles stand on post bents at most 6 m apart, braced with an X in each story of up to 5 m and capped under a plank deck on two stringers, with a two-bar rail on posts, in browns (`#6B4F32`, `#8A6A45`, `#4E3A26`); log cribs carry the ends. **Rope** bridges hang a plank deck 2.2 m wide and two hand ropes (`#A8905F`) in a catenary sagging a twelfth of the span between their gates (less where the ground under it would come within 1.5 m, never under a 24th), with a vertical hanger every 3 m and, at each end, a stone landing and a gate of two pylons under a timber lintel; they have no piers. Each structure is unique in length, height and grade, so its parts are merged into one mesh per structure (one draw call) rather than instanced, drawn within about 12 km of the camera. Culverts under streams narrower than about 5 m have no model.
- **Tunnel kit.** Every run of tunnel points of an aligned road is a carved tunnel along the road's design line, winding with its plan (`tunnelKit.ts`, `tunnelLayer.ts`). **The bore** is 3 m wider than its road (11 m on main roads, 8 m on local roads), its walls rising 3.2 m to a flattened round arch whose crown stands 6 m over the floor; rings every 3 m or less stand plumb, sheared to the grade like the bridge kit's frames (inside a tunnel a road may climb at up to 25%, D-104), and each ring's vertices move in or out by up to 0.32 m, with a swell of 0.35 m over about 9 m, seeded per tunnel from the world's seed, so the rock is rough-hewn and faceted, flat-shaded in dark warm grays (`#6E675E`, `#7B7368`, `#625B53`, `#746B5F`) in patches, sooted (`#2E2925`) over each torch. The floor is packed gravel (`#8C806C`) on main roads and earth (`#7A6A52`) on local roads. **Torches** stand on the walls every 12–20 m (16 m where the length allows, half a spacing in from each portal), alternating sides, 2.9 m over the floor: an iron bracket on a wall plate and a pitch torch (spec `tunnel-torch`) set against the hewn wall, and a flame of ten triangles (`#FFE2A0` at its foot to `#FF8A2A` at its tip), emissive and flickering, bright enough for the bloom; two more flank each portal. **Light** in a tunnel comes from no real lights: each vertex carries its arc length, offset and height in the bore and its normal in that frame, and the material sums the warm light (linear 1, 0.58, 0.26) of the three torches nearest along the run and the two at the nearer portal, each falling off as the square of r² / (r² + d²) with r = 3.2 m and turned by the face's facing, so pools of light lie round the torches and the rock between them is dark but never black (a warm floor of light, linear 0.03, 0.024, 0.019). Daylight reaches in from the mouths, the world's light falling to a third every 3.5 m in. **Portals** (spec `tunnel-portal`, the bridge kit's stones) are a headwall of dressed stone 8.8 m high with pilasters, a voussoir ring in patched masonry over the opening, a keystone, imposts at the springing and a cornice in light stone; its jambs, a meter into the ground, and the ring's soffit line the mouth 10 m deep (less in a tunnel shorter than 20 m), and before it, where a road on the ground meets it, lies a walled cutting: the last 20 m of road paved (setts, `#958B7C`, over the first 2.5 m, then the bore's floor) between walls of dressed stone 1.2 m thick at the mouth's formation edge, a meter into the ground and as high as the cutting is deep there by the alignment's ground (2.5 to 8.3 m, the headwall's height; none where it is shallower than 1.5 m); with no road on the ground before it, a sett apron 2.5 m long and 1.2 m wider than the opening on either side. The cutting is there because the terrain's mesh had 24 m between vertices and could not draw a cutting a dozen meters wide: the walls hide its error. Since WP-2.14 the finest level draws 3 m facets within a couple of hundred meters of the camera, so the hill and the cutting's banks meet the walls more closely there, but level 9's 24 m facets return beyond them, and the walls stay (D-179). Each portal stands where the road's cutting ends in the round end of its mouth corridor (world-design, Alignment: graded over every other edit, on a formation at least half a meter wider than the bore), as far in as that formation still holds the opening's width, so the cutting's banks bury the feet of its jambs. **The terrain opens** at each mouth: the terrain shader discards the ground that lies inside the bore (within its profile grown by 0.3 m, and down to a meter under its floor) along chords from the portal's face 15 m into the hill, so the bore shows behind the portal and the camera can enter, and between the cutting's walls the ground from 0.02 m over the floor (under its paving, 0.05 m over it, which the finest level's 3 m facets would otherwise poke through; WP-2.14c) to 40 m over the walls' tops (over an apron, up to the bore's springing); further in, the hill stands over the roof (a tunnel cuts more than 30 m). Trees, cover and buildings keep 7 m clear of the walls before each portal and over its headwall. Bores are built only within 2.5 km of the camera, in chunks of up to 400 m, so a long tunnel costs nothing until approached (two draw calls a chunk: the bore with its torches and portals, and the flames); they hide above 6 km and while the terrain is exaggerated. A character walks over the hill, not through the tunnel, until the height function has a floor for it (D-103).

### Landform Props

Tower karst, sandstone pillars, sea stacks and arches, hoodoos, natural arches, basalt columns and small inselbergs are props: instanced, flat-shaded meshes from model specs, placed on the terrain by province and rock, taking their rock colors from the lithology. Today three kinds exist (tower karst, sandstone pillars, inselbergs) and use their specs' colors; the other kinds and lithology colors are planned. They are tall and chunky, never spindly: towers lean and bulge with undercut bases, arches keep thick spans, and columns cluster in hexagonal blocks. Karst towers may stand taller and denser than on Earth, and drowned towers rise from shallow sea. Props have levels of detail like the trees and count against the scene's triangle budget. Tower karst grows in limestone under a wet, warm climate and stands in clumped fields with gaps, scattered towers on other limestone; pillars stand in layered sandstone in dry country, inselbergs alone on old granite under open, warm country. Karst-bay and pillar-forest wonders crowd them within 6 km.

### Procedural Model Builders

Buildings, trees, props, bridges and figures are generated in code from small JSON specifications rather than modeled by hand. This suits the low-poly style, keeps assets reviewable as text and makes new kinds cheap to add. The specs live in `src/data/models/`. A spec names its budget class and a color per face group (a hex color or a named model color), and lists parts: lofts through 4- to 8-sided cross-sections, thin diamond-section planforms, boxes (optionally beveled), frustums, cylinders, icosphere blobs and domes, arched shells with a dark door wall, gabled houses and lattice masts, any of them mirrored across the centerline, and animated parts on named channels (swing, hinge, turn, fold, extend). The builder bakes per-vertex ambient occlusion (eight short rays per vertex, plus darkening toward the ground for buildings) and lays material schemes (burnt, rock, lichen, sandstone, timber, bark, cloth) as large patches from a smooth noise over face centers, one color per face. The model viewer is `viewer.html`, with a silhouette mode; `tools/models.preview.ts` renders the same views and silhouettes to PNG without a GPU.

## Palette

Starting values; final values get tuned in the model viewer and on the globe.

### Terrain and Water

The terrain takes each biome's middle shade; zones shift them within the limits of *Zones*.

| Element | Shades |
|---|---|
| Deep ocean | `#1E3A4C` |
| Shallow water | `#2F6B73` |
| Coral lagoon | `#3FD1C7`, `#7FE3D6`, atoll sand `#F2E6C8` |
| Beach and sand | `#C9B48A`, `#B9A276` |
| River gravel | `#999185` |
| Tropical rainforest | `#1F7A3A`, `#2A8C45`, `#3FA052` |
| Cloud forest | `#3E8C5A`, `#5BA37A` |
| Monsoon forest | `#4E8F3A`, `#6FA04A` |
| Mangrove | `#2F6E4A`, `#3E7F55` |
| Savanna | `#C9B458`, `#B8A24A`, `#D6C46A` |
| Sand sea | `#E3A35A`, `#D98C45`, `#EDB873` |
| Rocky desert | `#B9825A`, `#A0694A`, `#C99A70` |
| Red rock | `#A85E36`, `#B46A3C`, `#C98552` (sienna and burnt orange, never salmon) |
| Fog desert | `#C8B9A0`, `#B5A58C` |
| Cold desert and steppe | `#B7A77C`, `#A39468` |
| Mediterranean scrub | `#8A9A5B`, `#9FA86A`, `#7C8B50` |
| Temperate grassland | `#8DB255`, `#7FA34A`, `#A3C266` |
| Temperate deciduous forest | `#3F7A35`, `#4E8C3F`, `#5E9C48` |
| Temperate rainforest | `#22593A`, `#2E6B44` |
| Moorland and heath | `#8A6A7A`, `#9C7F8C` (heather), `#7A6248`, `#4A3B2E` (peat) |
| Wetland | `#5E8A55`, `#6E9A60`, pools `#4D7A80` |
| Marsh (tile cover) | `#6B7A4E`, dark pools |
| Boreal forest | `#2C5236`, `#355E3E` |
| Tundra | `#9A9A70`, `#8A8A62`, `#B0A27A` |
| Alpine meadow | `#7DAA5A`, `#96BC6E` |
| Glacier and ice | `#CFE6F0`, `#A9D3E6` |
| Salt flat | `#F1EEE6`, `#E6E1D3` |
| Brine | `#E59AA8` (pink), `#5FC7C2` (turquoise) |
| Travertine | `#F3EBDD`, pools `#6FD3D0` |
| Volcanic rock and black sand | `#2E2B2B`, `#3A3634`, `#4A3F3A` |
| Mineral bands | `#C65A4A`, `#E0A35A`, `#D9C27A`, `#8FA36A`, `#B58AA0` |
| Farmland | `#C8A85A` (wheat), `#6E8B3D` (green crop), `#8A6A45` (fallow), `#7F944F` (pasture) |
| Rock | `#6E665E`, `#857B70`, `#5C554F` |
| Dry rock (strata) | `#B06A3A`, `#C4925C`, `#965532`, `#D6BC8E`, `#A0603A` (cliffs), `#A06A48` (shale) |
| Snow | `#E8ECEF`, `#D5DCE2` |
| Roads | `#7A7062` |
| Bridges (causeway stones under Roads) | stone `#9D9486`, `#B9B09E` (rings, courses, copings), `#7E766A`, soffits `#6C645A`, setts `#958B7C`; timber `#6B4F32`, `#8A6A45`, `#4E3A26`; rope `#A8905F` |
| Settlements | `#C9BFAF`, `#B5A898` (walls), `#8E5A48`, `#5E5E62` (roofs) |

### Light and Emissives

| Element | Color |
|---|---|
| Golden-hour sun | `#FF9A4D` |
| Dusk sky, horizon to zenith | `#F6B07A` to `#7C6A8A` |
| Midday sky | `#C9D8E3` |
| Fire (campfires, oil fires, burning buildings), from flash through flame | flash `#FFF9E7`, fire `#FFEDB3` to `#ED7C3F`, glowing |
| Lamps and streetlights | `#FFD27A` |
| Windows at night | warm white, a third of them lit |
| Beacons | `#FF3B30` (red) |

## Effects

Smoke, fire and explosions. One effects system draws every source, from a campfire to a kiln's chimney (`src/render/world/effects/`).

- **Puffs.** Smoke and fire are solid, round puffs: sphere impostors that write depth, so they cut into each other, the ground and buildings without sorting. Each is lit in three bands of the sun's light (highlight, midtone, shadow) with a thin rim of sky light, takes the terrain's and the clouds' shadows like the ground, and is slightly squashed with a lumpy outline. Puffs fade by an ordered 4 × 4 dither, never by alpha blending; the visible dissolve is part of the look. No soft photographic smoke textures.
- **Life.** A puff swells fast, grows slowly, rises, drifts with the wind (weaker near the ground), darkens and shrinks away. Columns fan out into cones as they rise, so their outline is a chain of lumps, not a tube.
- **Color.** Fire is emissive, in saturated yellow, orange and red, cooling to dark gray smoke; a saturated flame is held under a peak brightness, so it stays orange through tone mapping and bloom, at night too, while a flash stays white. The lower third of a burning column takes its fire's orange light on its underside, faint by day and a warm glow at night. Smoke runs from white (steam `#F6F6F6`) through mid gray (stacks `#B3B3B3`, burning buildings `#818181`) to near black (oil fires `#3F3F3F`); dirt thrown up by a blast is brown `#958169`. These are albedos before light; the toon bands darken their shadow sides.
- **Silhouettes.** A column reads as a chain of balls against the sky and the terrain. A puff is never drawn smaller than about a pixel, so a far plume stays a line.
- **Explosions** (a spell, a firework, a dragon's breath, a store of lamp oil going up) are punchy and short; columns are tall and slow. An explosion has five layers, sized by the cube root of its energy: a brief bright flash with a short point light (at most four at once) that lights the ground, a fireball of glowing puffs going yellow to orange to red, a smoke cluster (dirt on the ground, dark gray in the air, white water and black smoke on water), a few flat-shaded debris chunks on ballistic paths, some trailing puffs, and on the ground a dark ragged scorch (minutes) and, for large blasts, a pale ring running out in half a second. Three recipes: in the air, on the ground, on water.
- **Sources.** Burning buildings stand as steady gray columns leaning with the wind; oil fires as tall black columns over a bed of fire; a campfire as a small flame with thin gray smoke. Chimneys shed gray puffs downwind; cooling towers large white steam puffs; waterfalls soft white mist; a signal smoke is a low, dense orange column drifting with the wind.
- **Persistence.** Columns come from the game layer's state: a building set burning is already tall when the camera comes back.
- **Budget.** At most 20,000 puffs in one draw, two triangles each, stepped by one compute pass; far emitters shed fewer, larger puffs, and a governor scales every emitter down as the pool fills. Target: compute under 0.5 ms, puffs under 1.0 ms with 10,000 on screen.

## Post-Processing

- **Tone mapping.** AgX, with exposure tied to time of day: the pipeline's exposure is constant and the sun's illuminance carries a twilight gain instead, so lamps and moonlight keep their level.
- **Color grading.** A grade per time-of-day band (dawn, day, golden hour, dusk, night: gain tint, saturation, gamma and lift), blended as the sun moves.
- **Bloom.** Thresholded so only the sun, emissive lights, fire, lightning bolts and bright sky glints bloom. The threshold follows the time of day, low at night and high by day.
- **Film grain.** Faint, constant in strength and cheap, with a dither of half a code value so sky gradients never band. It fades out toward black, so night skies and unlit ground stay clean.
- **Render scale.** The canvas renders at an adaptive scale (`auto`, the default) between 35 and 100% that follows the frame time toward a 30 fps target, or at a fixed 100, 75, 50 or 35%; the browser's default filtering upscales it, with no nearest-neighbor pixelation.

## User Interface

- **Typeface.** The system's monospaced face (`ui-monospace`) for the shell and debug panels; the map's labels use EB Garamond and Fira Sans. The game's face waits on D-049.
- **Panels.** Dark translucent backgrounds (`#000000` at 55 to 70% opacity), white text, amber (`#FFB347`) for highlights and selected items. Square corners, no drop shadows. The start screen, the build screen, the places list and the debug panel follow this.
- **Places list.** The world's sightseeing places (`src/app/places.ts`: tunnel portals; valley, stone, rope and timber bridges; natural wonders; named features with a position; cities and towns) in a panel on the left of the world view, which L (or the debug panel's Places) shows and hides: a filter by kind with each kind's count over a scrolling list of the places by name, each row its name and, in the note color, its kind and a short line ("a stone bridge over a river, 47 m, 2 arches"). Clicking a row jumps the free camera to the place's view and marks the row in amber (a portal's view stands on the road in its cutting, under the terrain mesh's coarse ground there, with collision off); Nearest and Next go to the place of the kind filtered nearest the camera, or the next after the last; the free camera's line names the place. `?goto=` jumps there at load (a kind and a number, `tunnel:3`; an index; or a name).
- **Start screen.** Beside the map's Walk here, the same list of places, under the Walk heading: clicking one starts the walk in front of it, facing it (on the road before a portal or a bridge, outside a town, a kilometer and a half from a wonder or a feature). Clicking the map still chooses a spot.
- **Cards.** A short label line (place name, coordinates) in the lower right and an action hint at the bottom center where a view needs one.

## Performance Budgets

Targets for a mid-range laptop in a desktop browser at 1080p:

- 60 fps at 75% render scale or more, as a goal: no visual quality is given up to reach it (D-134).
- Under 500 draw calls per frame, through instancing and merged cluster meshes.
- Under 2 million triangles per frame in the densest view (low over forest near a town).
- Trees: near and edge radii by quality tier, to be stepped by the quality governor after the atmospheric effects: tablet 400 m and 1 km, laptop 600 m and 1.2 km (the code's defaults; the tiers are not built), desktop 1 km and 2 km. Over dense forest at the laptop tier, trees take about 0.46 M triangles in about 100 draws, and terrain with canopy shell about 0.55 M. At least 30 fps on a laptop over forest at treetop height, and on a tablet at its tier.
- Settlements: in the standard city views (a large city from 5 km and 1 km, a town from 300 m) at most 40 draw calls and 0.3 M triangles for buildings, and at most 1.5 ms of frame time over the same view without them.
- Landform props: full models within 2.5 km of the camera and far models to 8 km, none from above 9 km, instanced by kind; together at most 0.3 M triangles and 40 draw calls in the densest karst view.
- The terrain is drawn as one instanced draw of a shared grid (its canopy shell as a second, the depth pre-pass, when on, as a third), one instance per leaf of the CDLOD cut (WP-2.13c), with the leaves that hold a tunnel mouth in a draw of their own (and a pre-pass of their own) whose material opens the mouths: a discard turns off the early depth test for every fragment of its draw, so the rest of the terrain keeps it (WP-2.14a, D-099): no skirts, and no crack or T-junction between leaves, since every vertex two leaves share is computed alike from both, bit for bit, and a leaf next to a coarser one lies on that one's vertices. A leaf's morph moves its surface toward its parent's or away from it, a full step taking at least a third of a second, so the ground folds over a few frames rather than popping; splits and merges move nothing. `?cdlod=0` draws a mesh per tile with skirts, as before.
- The terrain is drawn single-sided; a depth-only pre-pass of its own tiles, which shades each ground pixel once and nothing behind a hill (its depth copy runs the shaded pass's own vertex code, pushed back by the rounding of large coordinates and by a depth bias that grows with the triangle's depth slope, two pixels' worth, so ground seen edge-on keeps no holes, D-236), is on by default (off from 2026-11-30 to 2026-12-03 for those holes, D-099; `?prepass=0` turns it off); its roads and rivers loop over segment lists kept per tile at every level from 3 to 8, each mesh over its own level's (WP-2.11b).
- What the world view builds on the main thread (terrain meshes, tree and cover placement, props, buildings, settlement chunks) shares one budget per frame, 8 ms by default (the debug panel's _Build budget_; `src/render/common/buildScheduler.ts`, WP-2.12a): an item a layer expects to overrun it waits, layers turned away in one frame have a share held back for them in the next, and one item per frame may start over budget, handed round those layers in turn, so a layer whose items are longer than the budget still progresses and none starves. The debug panel's _Builds_ line shows the last frame's spending per layer.
- The terrain benchmark (P-017, WP-1.11) measures these budgets on four camera paths: headless with `tools/terrainBench.preview.ts`, in the browser with `npm run bench` or `?bench=all`. P-017's appendix holds the headless baseline, the image checks and the G14 run in full.

On the G14 (AMD RDNA 3, Chrome 153, 1280 × 704 at 100 %, quality pinned; P-017's appendix), the walk and the gorge after WP-2.11b (2026-11-29), the summit and the glide from the baseline (2026-11-28), not run since:

| Path | Frames per second | Frame p50 / p95 (ms) | Frames over 33 ms | GPU p50 (ms) | Draws p50 | Triangles p50 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| walk, 2 m into forest | 110.4 | 8.4 / 16.7 | 0.03 % | 7.5 | 101 | 0.76 M |
| summit, 2 m above the treeline, a full turn (2026-11-28) | 100.2 | 8.4 / 17.0 | 0.7 % | 4.0 | 43 | 0.28 M |
| gorge, 2 m on a rim, then 30 m over the drop | 86.6 | 8.4 / 25.1 | 0.4 % | 9.5 | 117 | 0.92 M |
| glide, 300 m at 30 m/s (2026-11-28) | 102.4 | 8.4 / 16.8 | 0 % | 8.3 | 45 | 0.31 M |

The median frame holds the display's 120 Hz on every path, and the walk holds 60 fps at its 95th percentile; the gorge's 95th percentile is 25 ms. Before WP-2.11b the walk ran at 33 fps and the gorge at 21 (GPU 28 and 44 ms). The draw and triangle budgets hold everywhere; the pre-pass's depth-only draws count in them.

- Atmospheric effects scale with the machine: the volumetric stage marches a quarter, a third (default) or a half of the resolution, and a governor steps its quality and then the particle count down before the frame rate falls under the target, and back up when there is headroom. In clear weather the volumetric stage and the particle overlay leave the frame; the pipeline's bloom and grade remain.

## What to Avoid

- Smooth shading on models, buildings, trees and figures, and facets on the ground: the ground alone is shaded smoothly (D-230).
- Photographic or noisy texture; the ground's textures are painted in code, soft and legible (WP-2.43), and fine ground detail is smooth relief, drifts and chunky cover.
- Saturated primary colors outside emissives and UI highlights. The brightest natural surfaces (brine, travertine pools, coral lagoons) stay small in area, and zone shifts never push a biome out of its color family.
- Cel-shading bands, and ink lines on terrain, trees or clouds (models carry their optional outline). Smoke and fire puffs are the one toon-shaded element.
- Soft, photographic smoke textures and alpha-blended smoke sprites.
- Thin geometry such as masts, railings and fine branches that alias at distance; omit them or thicken them.
- Uniform scatter of identical trees; forests need clusters, edges and value variation.
- Gore of any kind on figures.

## Acceptance Checks

Before a visual change closes, capture these views and compare them with the look described here.

1. 5 km over a mixed landscape of forest, farmland, a river and a town.
2. 500 m over conifer forest with a forest edge and a road, and 30 m above a forest edge with a hedgerow, looking along the tree line.
3. A mountain range at low sun, with smooth rock faces shaped by their relief, soft snow edges and layered haze.
4. A town at dusk with its windows and streetlights lit.
5. Coastline with shallow water, a beach and sun glint.
6. Silhouette test: every model rendered solid black against a pale sky, where each kind must be identifiable.
7. Standing height: the walker's chase view at 1.7 m over grassland, scrub and scree, and 5 m and 30 m above them: the ground shows height and drift, with no visible repetition, shimmer, or cover that floats, sinks or does not match the ground.
8. The camera never clips terrain or buildings in the walk view or a low pass through a valley.
9. Zones: two adjacent zones from 2 km and 10 km, one across a barrier and one across a blend; each recognizable at a glance, the boundary at the barrier or soft over 1–2.5 km, never a seam.
10. Landmarks: an alpine range with glacial valleys, a basin-and-range desert with a salt flat, a moorland, a jungle river, a karst bay at 300 m with props within budget, and one natural wonder.

Checks 1–5 are the views `mixed`, `conifer`, `range`, `dusk` and `beach` in `tools/render.preview.ts` (`VIEWS=checks`), aimed at places the preview finds in each world; check 6 runs in the model viewer and `tools/models.preview.ts`. Check 7 is the views `eye`, `hover` and `skid`. Checks 9 and 10 are the `zones` view and the spots `alpine`, `basin`, `moor`, `jungle`, `karst` and `wonder`.

# Part II: The Map

The map is where a traveller reads the world: where the ranges stand, which rivers drain them, which roads cross the passes, how far the next town lies. Photographic rendering hides these answers among detail; a map that abstracts, exaggerates and labels shows them directly. Part I's facets, physical sky, aerial perspective and post-processing chain do not apply here.

## Map Principles

1. **Abstract, exaggerate, label.** Show what a traveller needs and drop what only reads up close. Relief, rivers, roads and cities are drawn larger and clearer than life.
2. **Illustrated, not photographic.** Painted fills, procedural patterns and low-poly glyphs. Glyphs are flat-shaded with solid colors, the same model language as Part I at map scale.
3. **Crisp at every zoom.** Patterns, glyphs, line widths and text are sized in screen pixels within each zoom band, so nothing blurs or swims at the zoom floor.
4. **Time and weather are information.** The map always shows night and cloud, styled so that the geography beneath stays readable.
5. **Color carries meaning.** Geography uses natural tones; a game's own marks (routes, quests, parties) should take the saturated colors the geography leaves free.

## Camera and Zoom

- **Range.** From about 1,500 km altitude, where the full globe fills the screen, down to a floor of about 100 km, where the view spans roughly 200 km of ground. The floor is tuned so that glyphs, patterns and labels stay sharp at the closest zoom.
- **Tilt.** Straight down at globe scale, pitching smoothly to about 50° at the floor, so relief and glyphs read in perspective up close. Tilt follows the altitude and is never set by hand; the user pans, zooms and turns the heading.
- **Panning** moves the map as one sheet anywhere on the globe, over the poles included: the camera travels along great circles and carries the screen's up direction with it, so the heading never spins near a pole.
- **Zoom bands.** Content appears and disappears by band, with short fades (about a third of a second). The band changes only once the altitude clears an edge by 8%, so a view resting on an edge does not flicker.

| Band | Altitude | Content |
|---|---|---|
| Globe | above 750 km | Continents, oceans, terminator and weather |
| Continent | 200–750 km | Mountain ranges, deserts, major forests, major rivers, cities, shipping routes, straits, wonders |
| Region | below 200 km | Peaks with elevations, all towns and villages, hamlets near the floor, all roads and tracks with the names of pass and coast roads, minor rivers, bridges, ports, zone names |

The ceiling and the bands' edges follow the planet (`PLANET_SCALE`): they were 3,000, 1,500 and 400 km on the 1,000 km planet. The floor keeps its 100 km, since regions and towns keep their size.

## Base Map

- **Relief.** A cube-sphere mesh displaced from the world's heights with 4× vertical exaggeration (tunable), and a moderate quadtree so the floor stays sharp: the terrain tiles capped at level 5, vertices about 380 m apart.
- **Hillshade.** A fixed light from the upper left of the screen, following cartographic convention, plus soft ambient light. The relief light never moves with the sun, so ranges always read the same way. It stands low, 20° above the local ground, at every point of the globe, and shading is relative to flat ground at twice the plain strength, so flat land keeps its palette color everywhere and slopes brighten or darken strongly.
- **Biome painting.** A softened, illustrative version of the biome palette (see *Map Palette*), with a procedural pattern per biome generated in the shader: stippled canopy for forests; dune ripples for sand deserts; a faint field grid for farmland; tussocks for tundra; reed marks for wetlands; cracked-ice lines for ice caps; rock hatching on steep slopes; heather stipple for moorland; a polygonal crust for salt flats; sparse tower dots for tower karst; banding for mineral hills. Biome boundaries blend over a few kilometers. Pattern scale is screen-stable: patterns are anchored to the ground, and each point picks its period from its pixel footprint, crossfading between powers of two. Farmland lies on settled land in open lowland biomes, outside forests; its field grid shows from the Continent band down.
- **Coasts and water.** Water gets depth tints in a few flat bands, a lighter halo along coasts, and the faint parallel coastal lines of old printed maps. The bands split at reference depths of 200 m (shelf) and 3,000 m (deep). Coastlines carry a thin dark outline, about 1.2 px wide. The halo fades out over the first 11 px from the coast, and three faint lines run 7, 14 and 22 px out, measured at the map scale of the screen center so they stay fixed to the ground while the view orbits. Lakes and wide rivers use the same treatment; narrow rivers are blue lines whose width follows discharge, kept at least a pixel wide: 1 px at 25 m wide, a pixel more per fourfold width, at most 3.5 px. Rivers show from the Continent band down: rivers at least 60 m wide at Continent scale, at least 15 m wide in the Region band. Each band's rivers are generalized, simplified to a fraction of a pixel at the band's scale, so major meanders stay legible and the small bends drop out.
- **Graticule.** Optional latitude and longitude lines, and distance rings around a picked spot. There is no hex grid. Lines are a pixel wide at a round spacing (30° down to 0.5°) about 120 px apart, the equator a little stronger; rings fall at multiples of a round distance (25 to 500 km) about 90 px apart, eight of them. Both are dark by day and light by night.

## Day, Night, and Weather

The map always shows night and weather. They are stylized, not physical.

- **Day and night.** The sun from the ephemeris draws a terminator across the map with a soft, warm twilight band. The night side darkens and shifts to a deep blue, but stays bright enough to read relief, coasts and labels. Day fades into night across civil twilight (±6°), the night tint is a multiply by `#1B2A4A` scaled so its blue channel sits at 0.62 in sRGB, and the warm band peaks on the terminator over about ±4°. Settlement lights glow on the night side, sized by population, as small warm points with a soft halo: a core from 0.6 px for hamlets and 0.9 px for villages to 3.5 px for cities, a halo about four times wider, `#FFD27A`, blended additively. Lights thin out with scale so they never merge into a glow: at the globe only towns of about 1,600 people and up show, at the floor every village and hamlet.
- **Seasons.** The seasonal snow line, sea ice and frozen lakes show in the base map, from the climate and the season as in the world view: snow on land below about 0 °C, sea ice below about −3 °C sea-level air temperature, lake ice below about −1.5 °C. Sea ice is `#E4ECF0`, a little bluer than the snow fill.
- **Clouds and precipitation.** Cloud cover from the live weather field draws as soft, translucent white shapes, thick enough to see where a front of weather lies, never so opaque that the map vanishes. The map draws them from the same baked cloud field as the world view, with crisp one-pixel edges at two cover levels, 28% above cover 0.5 and 45% above 0.75, and a thin slate outline at the outer edge, with anti-diagonal hatching about 8 px apart under precipitating cloud; both darken with the night tint. Clouds move with world time. A toggle can hide them; they are on by default.
- **No physical sky.** No atmosphere scattering, aerial perspective or limb haze. A thin, pale rim around the globe is enough to separate it from the background.

## Geographic Glyphs

- **Mountains.** Low-poly peak glyphs (faceted pyramids with snow caps above the snow line), instanced along ridge lines detected from uplift and prominence. Glyph size scales with prominence, and spacing keeps ranges legible as chains. Hills get smaller, rounded mounds. Chains space glyphs about half a glyph's width apart along the ridge, zigzagging across it, and the higher parts of a range fill with smaller glyphs; peaks get their own glyph sized by prominence. A glyph is snow-capped where the annual mean temperature at its point is below freezing.
- **Forests.** Pattern fill everywhere, plus sparse, oversized forest tokens (clumps of three to seven stylized trees, each token about 2 to 5 km across) in the Region band only. Individual trees never appear.
- **Other landforms.** Dune glyphs in sand deserts: crescents with their horns downwind.
- **Natural wonders.** Each chosen wonder has a glyph of its own kind (a tepui, a falls, a cluster of towers, a caldera), larger than the mountain glyphs around it and drawn on top of them, with a small star mark, from the Continent band down.
- **Sizes and bands.** Glyphs have a Continent set and a Region set, each fading with its band. Continent mountains are 30–50 km across (peaks up to 60 km), Region mountains 10–17 km (peaks up to 22 km), wider than their spacing so chains overlap into massifs, so a glyph stays roughly the same size in pixels within its band.
- **Shading and color.** Flat shading from face normals, lit from the screen's upper left like the hillshade, then the map's night tint and paper finish. Rock `#8C8379` with snow `#F1F3F2`, mounds `#A99B73`, trees `#4E6A48`, dunes `#D8BD8C` with a `#C4A473` slip face.

## Settlements and Infrastructure

- **Cities.** Each settlement's urban extent is a tinted fill; planned cities take their extent from their blocks and tint industry and ports toward `#A8A49C`. An oversized low-poly building cluster marks its center, with size and style set by kind (D-067): hamlet, village, town, city. The fill is `#CBB8A0` over the land fills and patterns, under snow, the hillshade and the night, from the Continent band down, with a crisp edge and a 1.3 px `#8E7A64` outline where its texels span several pixels; it comes from the graph's urban polygons (towns, cities and villages; hamlets have none) rasterized at about 0.8 km, drawn 1.6 times their size and at least 1.6 texels (about 1.3 km) in radius, so towns read larger than life and villages show. The glyphs are flat-shaded like the geographic glyphs: a gabled house and a barn for a hamlet, three gabled houses for a village, houses round a hall and a church tower for a town, blocks of mixed heights round two towers for a city. Walls are `#E9E1D2` with terracotta roofs `#A65E45` in hamlets, villages and towns, `#E4DDD0` with slate roofs `#7D7A78` in cities. Cities (20 km across) show from the Continent band; in the Region band hamlets are 1.1 km, villages 2 km, towns 3.6 km and cities 6.5 km across.
- **Roads.** Two classes drawn as screen-space ribbons with a darker casing, in the Region band: main roads 2.6 px in warm brown with a 0.75 px dark brown casing, local roads 1.4 px in pale parchment with a 0.55 px casing, local roads underneath. Tracks to the smaller villages and the hamlets lie under both: 0.9 px dashed lines (a 5 px period, 65% drawn) in `#9C8A6A` without a casing, each straight from its settlement to what it joins. At the Continent band main roads alone show, 1.3 px with a 0.4 px casing, so the way between towns reads from afar. Roads are smoothed through the coarse grid's cell centers and draped on the relief below the glyphs, so a building cluster or a mountain covers the road it stands on. Bridge marks are two 13 px bars along the road, either side of it, `#2A2A2A`. Roads carry no numbers: the names of pass and coast roads ("the Kessar Pass Road") run along the road in 10.5 px brown sans, main roads' names ahead of local roads' where they collide. In the Region band each bridge carries its name ("Brann Bridge", "Oskel Bridge II").
- **Ports.** A quay with three jetties on a pale rounded 22 px tile with a 2 px rim, facing the screen so the map's tilt does not squash it, in the Region band. Symbols at a town stand on its edge, 1.5 built-up radii out and spread round it, so they do not cover its glyph or name. The same badge style is the right one for any mark a game adds.

## Labels

- **Typography.** Cartographic conventions: water features in blue italic; landforms in brown, letter-spaced capitals; settlements in dark type with a light halo, sized by class. The faces, under the SIL Open Font License and bundled from npm: EB Garamond Medium Italic for water, and Fira Sans Medium (Semibold for cities) for landforms and settlements. Panels keep the Part I UI typeface. Sizes (CSS px): oceans 22, seas 17, bays, straits and lakes 14, rivers 13; continents 19 with wide letter spacing, ranges, deserts, forests and plateaus 13, hills, plains and wetlands 11, islands 12, peaks 11; cities 14, towns 12, villages 10.5, hamlets 9.5 in a lighter `#3C3F44`; roads 10.5 in brown `#5A3E2B`. Every style has a halo (`#F4EFE4`, or a pale `#E6EFF2` thinner one for water) so text stays legible over glyphs and the night side.
- **Placement.** Point labels for settlements and peaks ("Mount Kessar 1,210 m", with the peak's true height), curved labels along polylines for rivers, ranges and roads, and widely spaced area labels across deserts, forests, seas and regions. Point labels try right, left, above and below their anchor; line labels sit at the middle of the visible stretch or at stations either side, never upside down and never bending more than about 30° between letters; area labels spread their letters along the feature's axis to fill about 60% of it, or sit level on the anchor where the axis is short or steep.
- **Zones and wonders.** Zone names ("the Oskel Waste", "the Varden Highlands") are area labels in the landform style at 13 px in the Continent band and 12 px in the Region band; they replace the labels of the deserts, forests, plains, plateaus and wetlands inside them. A world has thousands of zones, so the map names few of them: zones of about 50 km and more, at least 250 km apart, in the Continent band; zones of about 25 km and more, at least 75 km apart, in the Region band; the larger zone keeps its name. Wonders take a point label in italic landform brown, 12 px, next to their glyph.
- **Band content.** Which labels show in which band, with the least importance each needs, is a table in `src/render/map/labels/labelModel.ts`: oceans and continents at the Globe band; seas, ranges, major deserts, forests, plateaus and rivers, straits, cities and the highest peaks at the Continent band; everything, down to hills, wetlands, towns, villages, roads (pass and coast road names) and bridges, at the Region band, and hamlets only where the map shows 140 m per pixel or finer, near the floor. Settlement names rank by kind, then by population: every city above every town, every town above every village, every village above every hamlet.
- **Budgets.** Names of land areas (zones, salt pans, hills, wetlands, deserts, forests, plateaus, plains) show only where the area spans at least 120 px on screen, so the larger areas carry names when the map is far out and smaller ones join as it closes in. At most eight of them and five named peaks show at once, the most important first; among near equals, those nearer the screen's center win. Seas, oceans, continents, islands, ranges, rivers and settlements are not budgeted.
- **Collision.** A screen-space placement pass, run when the camera settles or changes band, ranks labels by importance and drops those that collide. Labels fade in and out rather than popping. Between passes, placed labels follow the camera with the placement they won.
- **Rendering.** Signed-distance-field text rendered by the WebGPU pipeline, so text stays sharp at any size: an atlas generated at load time from the font files (opentype.js), drawn as instanced screen-space quads by a TSL shader.

## Map Palette

Starting values, tuned on the globe. Land colors are lighter, softer versions of Part I's terrain shades: each biome's fill is derived from Part I's middle shade mixed about 35% toward paper `#F4EFE4`, and its pattern darker in the same hue. Fills blend across biome boundaries over about 9 km.

### Land and Water

| Element | Fill | Pattern or line |
|---|---|---|
| Grassland | `#A3AE78` | none |
| Farmland | `#C9B57A` | field grid `#B3A066` |
| Temperate forest | `#6E8A5A` | stipple `#556F45` |
| Conifer forest | `#5E7A5C` | stipple `#465F46` |
| Rainforest | `#5F8A55` | stipple `#4A7142` |
| Savanna | `#C2B57E` | none |
| Desert | `#DCC195` | dune ripples `#C9AA7A` |
| Tundra | `#B1AD94` | tussocks `#99957C` |
| Wetland | `#8FA083` | reeds `#6F8366` |
| Steep rock | `#9C948A` | hatching `#7E766D` |
| Snow and ice cap | `#F1F3F2` | cracks `#C9D3D8` |
| Urban extent | `#CBB8A0` | none |
| Shelf water | `#8DB5C4` | coastal lines `#A9C9D4` |
| Mid-depth water | `#6C97AC` | none |
| Deep water | `#4F7A93` | none |
| Coastal halo | `#B9D5DC` | coastline `#2F4756` |

### Lines, Labels, and Time

| Element | Color |
|---|---|
| Main road | `#B27A48`, casing `#5A3E2B` |
| Local road | `#EADBB8`, casing `#8A7B62` |
| Track | `#9C8A6A`, dashed, no casing |
| River | `#5D8FB0` |
| Water labels | `#2F5F86` |
| Landform labels | `#6B4A2E` |
| Settlement labels | `#22252A`, halo `#F4EFE4` |
| Pick marker and figure mark | `#FFB347` |
| Night tint | `#1B2A4A`, as a multiply that keeps relief visible |
| Twilight band | `#E3A06A` |
| Night lights | `#FFD27A` |
| Clouds | `#FFFFFF` at 25 to 45% opacity; precipitation hatching `#7C8FA6` |

## Map Post-Processing

- A light vignette and a subtle, constant paper grain: corners darken by 20%, and each pixel varies by ±6%, fixed to the screen. A thin pale rim (`#D9E4E8`, about 1.5 px) outlines the globe against the background `#1E2630`.
- No bloom except a soft halo on night lights, no pixelation, and no physical tone curve per time of day. The map renders with no tone curve at all, so its colors reach the screen as the palette gives them.

## Map Performance

Targets for the same mid-range laptop at 1080p: 60 fps at every band, with glyphs instanced, under 300 draw calls, and the label placement pass within a few milliseconds when it runs.

## What to Avoid on the Map

- Photographic textures or physical haze that hides the map.
- Individual trees and buildings.
- A hex grid.
- Overlapping or popping labels.
- Saturated fills on geography.
- Night or cloud so dark or opaque that relief, coasts and labels disappear.

## Map Acceptance Checks

Before a visual change to the map closes, capture and check:

1. The Globe band with the terminator in view: a legible night side with settlement lights, weather clouds over the map, and readable ocean and continent names.
2. A screenshot at each zoom band with no overlapping labels.
3. A legibility test: a new viewer finds the three largest mountain ranges, the largest river and the largest city within ten seconds.
4. Fills, lines and labels distinguishable under common color-vision deficiencies (`CVD=1` in the render preview).
5. Glyphs, patterns and text sharp at the zoom floor on a 1080p display.

Checks 1, 2, 4 and 5 are the `SCENE=map` views `globe`, `night`, `continent`, `region`, `floor`, `cities` and `sharp` in `tools/render.preview.ts`; check 3 is done by a person.
