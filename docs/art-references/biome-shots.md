# Biome reference shots

Reference shots for biome and style paint-overs, one place per biome in the world of seed 1983, generated 2026-12-14 by `tools/biomeShots.preview.ts` from the catalog in `tools/biomeShots.catalog.ts`. The poses live in `biome-shots.json`; `node tools/biomeShots.capture.mjs` renders them at 2560 × 1080 into `renders/<biome>-<shot>.png`. The renders are not committed (`.gitignore`): they are reproducible from this JSON and the capture script, so run it after a fresh clone. `gemini-prompts.md` holds the paint-over prompts per shot, and `concept/` the paint-overs (`concept/index.json`, filed by `node tools/concept.import.mjs`).

## Biomes

| Biome | Status | What the renderer draws today | Shots |
| --- | --- | --- | --- |
| Ice sheet | implemented | Firn over the whole sheet, glacier-blue bare ice on steeper slopes, rock outcrops from about 40°, snow drifts and sparkle (WP-2.44, D-247). Known gap: the blue ice can read as a pale halo round outcrops. | `ice-sheet-vista`, `ice-sheet-walk` |
| Tundra | implemented | Olive and khaki shades, tussock cover, a few dwarf trees (forest base 0.08), snow patches on cold ground. | `tundra-vista`, `tundra-walk` |
| Taiga (boreal forest) | implemented | Fir and pine stands with stand-height steps, dark green shades, birch mixed in, snow on conifer tiers in the cold. | `taiga-vista`, `taiga-walk` |
| Temperate grassland | implemented | The grass carpet, rolling hill country, copses and groves (base 0.30, D-301), farmland fields, hedgerows and road rows. | `temperate-grassland-vista`, `temperate-grassland-walk` |
| Temperate deciduous forest | implemented | Broadleaf, oak and birch stands mixed with conifers, glades and forest edges, autumn colors and bare winter models, painted bark and leaves. | `temperate-forest-vista`, `temperate-forest-walk` |
| Temperate rainforest | partial | Dark green shades and dense forest (base 0.95) from the temperate kit; no giant conifers, moss, hanging lichen or fern carpets of its own. | `temperate-rainforest-vista`, `temperate-rainforest-walk` |
| Cold desert and steppe | implemented | Dun and khaki shades, sparse scrub tufts and thickets of bushes, bare rock on the hills, ochre dust roads. | `cold-desert-vista`, `cold-desert-walk` |
| Hot desert (sand sea) | partial | Sand shades and painted sand ripples on the ground; no dune relief in the height field (P-039 plans dunes), dune ripples only as off-by-default micro-facets and as glyphs on the map. | `hot-desert-vista`, `hot-desert-walk` |
| Mediterranean scrub (shrubland) | partial | Sage-olive shades, scrub and bush thickets, groves at base 0.30; trees from the temperate kit, no cypress, olive or umbrella pine of its own. | `shrubland-vista`, `shrubland-walk` |
| Savanna | implemented | Golden grass shades, acacia trees and landmark acacias, groves at base 0.30, red-clay and ochre roads. | `savanna-vista`, `savanna-walk` |
| Tropical seasonal (monsoon) forest | partial | Monsoon-green shades and forest density; draws the temperate tree kit (fir, pine, oak, broadleaf, birch) at tropical heights (P-045, parked). | `tropical-seasonal-forest-vista`, `tropical-seasonal-forest-walk` |
| Tropical rainforest | partial | Rainforest shades, dense forest (base 0.95) at 28 m stand heights; draws the temperate tree kit (fir, pine, oak, broadleaf, birch) at tropical heights (P-045, parked). | `tropical-rainforest-vista`, `tropical-rainforest-walk` |
| Alpine meadow | implemented | Alpine green shades, grass carpet and flower tufts, rock and scree on steep ground, snowfields above, the tree line and valley woods below (WP-2.108). | `alpine-meadow-vista`, `alpine-meadow-walk` |
| Cloud forest | partial | Cloud-forest shades on tropical mountains; draws the temperate tree kit (fir, pine, oak, broadleaf, birch) at tropical heights (P-045, parked); no tree ferns, epiphytes or standing cloud of its own. | `cloud-forest-vista`, `cloud-forest-walk` |
| Mangrove | partial | Mangrove shades on warm, low, wet coasts and the forest density; no stilt roots, and trees never stand in water (visual-style Natural banks). | `mangrove-vista`, `mangrove-walk` |
| Rocky desert | implemented | Bare faceted rock and stony plains in the rocky desert shades, rock paint by lithology with desert varnish and rust, sparse scrub. | `rocky-desert-vista`, `rocky-desert-walk` |
| Red rock desert | implemented | Layered sandstone mesas, buttes, cuestas and ledges from the geological record (WP-2.71), sienna and burnt-orange paint by bed (WP-2.74); arches and hoodoos not yet. | `red-rock-desert-vista`, `red-rock-desert-walk` |
| Fog desert | partial | Gray-beige shades on coasts by a cold current; the fog itself is only the weather preset, not tied to the biome. | `fog-desert-vista`, `fog-desert-walk` |
| Moorland and heath | implemented | Heather and peat shades, the low heather carpet, sparse trees (base 0.12), granite tors where the rock allows. | `moorland-vista`, `moorland-walk` |
| Wetland | implemented | Wetland shades with dark pools, the marsh tile cover with reeds and sedge, groves at base 0.30. | `wetland-vista`, `wetland-walk` |
| Beach (tile cover) | implemented | Sand on low, gentle coasts in coves and bays, a pale shallow shelf, surf on warm reefs; the detail tiles alone classify it. | `beach-vista`, `beach-walk` |
| Sea ice | partial | Classified on polar seas below −10 °C and painted on the map; the world view draws open water there. | `sea-ice-vista`, `sea-ice-walk` |
| Corrupted land: glassed sand | planned | None: a scar of shard corruption in the present (D-207, P-031), from the history simulation (phase 3) and zone recipes. | No location: the scars come from the history simulation (phase 3). Paint over the hot-desert shots. |
| Corrupted land: frozen forest | planned | None: a scar of shard corruption in the present (D-207, P-031). | No location: the scars come from the history simulation (phase 3). Paint over the taiga shots. |
| Corrupted land: poisoned marsh | planned | None: a scar of shard corruption in the present (D-207, P-031). | No location: the scars come from the history simulation (phase 3). Paint over the wetland shots. |

Not given shots:

- **Deep ocean, ocean, shelf.** Sea biomes (Biome codes 0–2): water, seen in the beach, mangrove and fog desert shots.
- **Marsh (tile cover).** The wetland cover of the detail tiles; the wetland shots show it.
- **Gravel (tile cover).** River-bank bars on steep or glacial rivers; a detail of other biomes, not a biome.
- **Glaciers, salt flats, karst, badlands, tower karst.** Landforms and rock (Rule 13), not biomes: they sit inside the biomes above.

## Shots

Angles in degrees, heading clockwise from north, pitch positive up, field of view vertical (horizontal in parentheses). Ground elevation from the level-6 bake; camera height over the drawn ground. Sun: azimuth / elevation, and its angle off the heading (180° = behind the camera).

| Shot | Biome | Type | Zone | Lat | Lon | Ground (m) | Cam (m) | Heading | Pitch | FOV | Date, time | Sun az / el (off) | Weather and clouds |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `ice-sheet-vista` | Ice sheet | vista | the Grek Uplands | -69.4794 | -178.9547 | 2477 | 30 | 0° | -9.6° | 38° (78°) | day 328 (6 Jan), 18:00 | 262° / 21° (98°) | clear: clear sky, a little cirrus (0.3) |
| `ice-sheet-walk` | Ice sheet | walk | the Grek Uplands | -69.4794 | -178.9547 | 2477 | 2.7 | 0° | -10.0° | 45° (89°) | day 328 (6 Jan), 06:45 | 88° / 25° (88°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `tundra-vista` | Tundra | vista | the Mirlond Barrens | -68.9005 | -141.5919 | 525 | 30 | 260° | -1.5° | 38° (78°) | day 328 (6 Jan), 11:00 | 19° / 42° (119°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `tundra-walk` | Tundra | walk | the Mirlond Barrens | -68.9005 | -141.5919 | 525 | 2.7 | 180° | -10.0° | 45° (89°) | day 328 (6 Jan), 14:30 | 314° / 38° (134°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `taiga-vista` | Taiga (boreal forest) | vista | the Livend Taiga | 53.6938 | -132.0743 | 264 | 45 | 130° | -2.2° | 38° (78°) | day 145 (8 Jul), 16:30 | 266° / 31° (136°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `taiga-walk` | Taiga (boreal forest) | walk | the Livend Taiga | 53.6936 | -132.0751 | 264 | 2.7 | 132° | -8.7° | 45° (89°) | day 145 (8 Jul), 15:30 | 253° / 40° (121°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `temperate-grassland-vista` | Temperate grassland | vista | the Akubil Downs | 41.4540 | 122.5657 | 700 | 30 | 320° | -3.1° | 38° (78°) | day 145 (8 Jul), 06:45 | 80° / 23° (120°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `temperate-grassland-walk` | Temperate grassland | walk | the Shaylmuq Sands | 38.5554 | 116.9824 | 470 | 2.7 | 330° | -8.0° | 45° (89°) | day 145 (8 Jul), 09:00 | 100° / 48° (130°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `temperate-forest-vista` | Temperate deciduous forest | vista | the Stin Waste | 29.0860 | -96.9828 | 573 | 45 | 220° | -1.5° | 38° (78°) | day 145 (8 Jul), 07:30 | 80° / 30° (141°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `temperate-forest-walk` | Temperate deciduous forest | walk | the Stin Waste | 29.0862 | -96.9831 | 573 | 2.7 | 267° | -10.0° | 45° (89°) | day 145 (8 Jul), 09:45 | 95° / 59° (172°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `temperate-rainforest-vista` | Temperate rainforest | vista | the Wurn Forest | 35.9479 | -178.1409 | 634 | 45 | 270° | -1.8° | 38° (78°) | day 145 (8 Jul), 11:00 | 133° / 71° (138°) | overcast: overcast deck about 900 m over the ground, no sun on the ground |
| `temperate-rainforest-walk` | Temperate rainforest | walk | the Wurn Forest | 35.9480 | -178.1406 | 634 | 2.7 | 271° | -6.8° | 45° (89°) | day 145 (8 Jul), 11:00 | 133° / 71° (139°) | overcast: overcast deck about 900 m over the ground, no sun on the ground |
| `cold-desert-vista` | Cold desert and steppe | vista | the Gromigrio Waste | 33.2087 | 77.9437 | 635 | 30 | 140° | -3.1° | 38° (78°) | day 145 (8 Jul), 16:30 | 278° / 30° (138°) | clear: clear sky, a little cirrus (0.3) |
| `cold-desert-walk` | Cold desert and steppe | walk | the Gromigrio Waste | 33.3136 | 79.1016 | 32 | 2.7 | 183° | -3.2° | 45° (89°) | day 145 (8 Jul), 07:15 | 80° / 27° (103°) | clear: clear sky, a little cirrus (0.3) |
| `hot-desert-vista` | Hot desert (sand sea) | vista | the Ganem Waste | 21.6223 | 131.9507 | 523 | 30 | 160° | -2.4° | 38° (78°) | day 145 (8 Jul), 16:30 | 285° / 28° (125°) | clear: clear sky, a little cirrus (0.3) |
| `hot-desert-walk` | Hot desert (sand sea) | walk | the Ganem Waste | 21.6223 | 131.9507 | 523 | 2.7 | 225° | -10.0° | 45° (89°) | day 145 (8 Jul), 09:00 | 81° / 48° (145°) | clear: clear sky, a little cirrus (0.3) |
| `shrubland-vista` | Mediterranean scrub (shrubland) | vista | the Tongiur Downs | 42.5215 | 85.1480 | 420 | 30 | 180° | -1.8° | 38° (78°) | day 145 (8 Jul), 18:00 | 287° / 15° (107°) | clear: clear sky, a little cirrus (0.3) |
| `shrubland-walk` | Mediterranean scrub (shrubland) | walk | the Rosvi Downs | 36.6041 | 89.2545 | 465 | 2.7 | 143° | -1.5° | 45° (89°) | day 145 (8 Jul), 16:45 | 278° / 28° (135°) | clear: clear sky, a little cirrus (0.3) |
| `savanna-vista` | Savanna | vista | the Dybyavav Wilds | -9.5141 | -32.7523 | 481 | 30 | 230° | -2.4° | 38° (78°) | day 328 (6 Jan), 07:30 | 110° / 24° (120°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `savanna-walk` | Savanna | walk | the Ulaykol Veld | -8.9755 | 133.6183 | 243 | 2.7 | 120° | -9.2° | 45° (89°) | day 328 (6 Jan), 16:15 | 250° / 28° (130°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `tropical-seasonal-forest-vista` | Tropical seasonal (monsoon) forest | vista | the Dyav Wilds | -1.3323 | -43.6467 | 500 | 45 | 40° | -1.5° | 38° (78°) | day 328 (6 Jan), 17:00 | 248° / 14° (153°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `tropical-seasonal-forest-walk` | Tropical seasonal (monsoon) forest | walk | the Dyav Wilds | -1.3318 | -43.6462 | 500 | 2.7 | 271° | -10.0° | 45° (89°) | day 328 (6 Jan), 10:30 | 135° / 60° (136°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `tropical-rainforest-vista` | Tropical rainforest | vista | the Zuzur Wilds | -8.4473 | 158.0047 | 441 | 45 | 70° | -2.5° | 38° (78°) | day 328 (6 Jan), 17:15 | 249° / 14° (179°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `tropical-rainforest-walk` | Tropical rainforest | walk | the Zuzur Wilds | -8.4074 | 158.0282 | 335 | 2.7 | 360° | -7.7° | 45° (89°) | day 328 (6 Jan), 10:00 | 119° / 58° (119°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `alpine-meadow-vista` | Alpine meadow | vista | the Tuzmok Barrens | 18.9015 | -55.1546 | 3736 | 30 | 100° | -7.7° | 38° (78°) | day 145 (8 Jul), 17:30 | 289° / 14° (171°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `alpine-meadow-walk` | Alpine meadow | walk | the Tuzmok Barrens | 18.9015 | -55.1546 | 3736 | 2.7 | 90° | -10.0° | 45° (89°) | day 145 (8 Jul), 16:30 | 286° / 27° (164°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `cloud-forest-vista` | Cloud forest | vista | the Nabuk Forest | -12.0239 | 153.4455 | 1597 | 45 | 230° | -1.7° | 38° (78°) | day 328 (6 Jan), 11:00 | 127° / 73° (103°) | overcast: overcast deck about 900 m over the ground, no sun on the ground |
| `cloud-forest-walk` | Cloud forest | walk | the Nabuk Forest | -11.9847 | 153.4690 | 1639 | 2.7 | 180° | -10.0° | 45° (89°) | day 328 (6 Jan), 11:00 | 127° / 73° (53°) | fog: fog over the ground under a low deck |
| `mangrove-vista` | Mangrove | vista | the Lilabio Marshes | 4.9463 | 79.2343 | 3 | 45 | 200° | -1.5° | 38° (78°) | day 145 (8 Jul), 06:45 | 68° / 12° (132°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `mangrove-walk` | Mangrove | walk | the Lilabio Marshes | 4.9464 | 79.2341 | 2 | 2.7 | 0° | -7.8° | 45° (89°) | day 145 (8 Jul), 08:45 | 65° / 40° (65°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `rocky-desert-vista` | Rocky desert | vista | the Prista Waste | 12.8920 | -61.7463 | 560 | 30 | 260° | -1.5° | 38° (78°) | day 145 (8 Jul), 06:45 | 70° / 15° (170°) | clear: clear sky, a little cirrus (0.3) |
| `rocky-desert-walk` | Rocky desert | walk | the Prista Waste | 12.8920 | -61.7463 | 560 | 2.7 | 165° | -10.0° | 45° (89°) | day 145 (8 Jul), 14:45 | 289° / 50° (124°) | clear: clear sky, a little cirrus (0.3) |
| `red-rock-desert-vista` | Red rock desert | vista | the Ginyaz Waste | 25.2675 | -59.8984 | 1524 | 30 | 300° | -4.5° | 38° (78°) | day 145 (8 Jul), 06:15 | 71° / 13° (131°) | clear: clear sky, a little cirrus (0.3) |
| `red-rock-desert-walk` | Red rock desert | walk | the Ginyaz Waste | 25.2675 | -59.8984 | 1524 | 2.7 | 255° | -10.0° | 45° (89°) | day 145 (8 Jul), 09:00 | 85° / 49° (171°) | clear: clear sky, a little cirrus (0.3) |
| `fog-desert-vista` | Fog desert | vista | the Bist Waste | 22.3457 | -165.6703 | 847 | 30 | 140° | -3.4° | 38° (78°) | day 145 (8 Jul), 11:00 | 88° / 76° (52°) | overcast: overcast deck about 900 m over the ground, no sun on the ground |
| `fog-desert-walk` | Fog desert | walk | the Bist Waste | 22.3457 | -165.6703 | 847 | 2.7 | 210° | -10.0° | 45° (89°) | day 145 (8 Jul), 11:00 | 88° / 76° (122°) | fog: fog over the ground under a low deck |
| `moorland-vista` | Moorland and heath | vista | the Gurtern Heath | -46.7195 | -174.7272 | 630 | 30 | 190° | -2.3° | 38° (78°) | day 328 (6 Jan), 11:00 | 31° / 63° (159°) | overcast: overcast deck about 900 m over the ground, no sun on the ground |
| `moorland-walk` | Moorland and heath | walk | the Gurtern Heath | -46.3780 | -175.9326 | 327 | 2.7 | 174° | -6.3° | 45° (89°) | day 328 (6 Jan), 11:00 | 32° / 63° (143°) | overcast: overcast deck about 900 m over the ground, no sun on the ground |
| `wetland-vista` | Wetland | vista | the Bozeaki Jungle | -8.5562 | 118.9572 | 9 | 30 | 230° | -1.5° | 38° (78°) | day 328 (6 Jan), 07:30 | 111° / 24° (120°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `wetland-walk` | Wetland | walk | the Bozeaki Jungle | -8.8538 | 119.1312 | 3 | 2.7 | 240° | -7.7° | 45° (89°) | day 328 (6 Jan), 07:45 | 110° / 28° (130°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `beach-vista` | Beach (tile cover) | vista | the Sono Waste | 17.7427 | -97.1372 | 9 | 30 | 149° | -5.7° | 38° (78°) | day 145 (8 Jul), 16:30 | 286° / 27° (137°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `beach-walk` | Beach (tile cover) | walk | the Sono Waste | 17.7426 | -97.0891 | 0 | 2.7 | 135° | -7.9° | 45° (89°) | day 145 (8 Jul), 15:00 | 284° / 48° (149°) | fair: fair-weather cumulus, a little cirrus (0.3) |
| `sea-ice-vista` | Sea ice | vista | the Naqash Highlands | -73.2212 | 130.0101 | 254 | 30 | 180° | -2.4° | 38° (78°) | day 328 (6 Jan), 08:30 | 60° / 32° (120°) | clear: clear sky, a little cirrus (0.3) |
| `sea-ice-walk` | Sea ice | walk | the Naqash Highlands | -73.3065 | 129.4918 | 4 | 2.7 | 248° | -2.0° | 45° (89°) | day 328 (6 Jan), 10:45 | 22° / 38° (135°) | fair: fair-weather cumulus, a little cirrus (0.3) |

## Notes per biome

### Ice sheet

*Status:* implemented. *Source:* src/world/biomes.ts; world-design stage 5; visual-style Rock and snow.

*Intended look and mood:* A clean white plain of firn under a deep sky, its drifts shaped by the wind and its steeper slopes breaking into glacier-blue ice round dark rock outcrops. The mood is vast, silent and cold: the edge of the world, where travel itself is the challenge.

- `ice-sheet-vista` (vista): the highest ground of a stand 100% pure within 10 km; 100% of the land ahead to 14 km is the biome, 1794 m of relief, water in view.
- `ice-sheet-walk` (walk): no road through pure ice sheet suits the shot: on open ground in the stand, facing its most open level heading (skyline -8.4°).
- *Needs content that does not exist yet* (biome paint-over): crevasses, ice cliffs and seracs at the sheet edge.

### Tundra

*Status:* implemented. *Source:* src/world/biomes.ts; world-design stage 5; visual-style Map Palette (tussocks).

*Intended look and mood:* Low, open ground in olive, khaki and tawny tones, covered in tussocks and lichen, with lingering snow in the hollows and a rare stunted tree. It is wide, windswept and melancholy, a land where every cairn and shelter matters.

- `tundra-vista` (vista): the highest ground of a stand 100% pure within 10 km; 100% of the land ahead to 14 km is the biome, 621 m of relief, water in view.
- `tundra-walk` (walk): no road through pure tundra suits the shot: on open ground in the stand, facing its most open level heading (skyline -2.9°).
- *Style paint-over:* the renderer has the biome's content.

### Taiga (boreal forest)

*Status:* implemented. *Source:* src/world/biomes.ts; visual-style Tree Kit and Boreal forest shades.

*Intended look and mood:* Endless dark firs and pines in drooping tiers, broken by birch stands, bogs and lakes, the skyline stepping where one stand gives way to the next. It feels deep, quiet and a little ominous, the forest of trappers, wolves and long roads between lodges.

- `taiga-vista` (vista): the highest ground of a stand 100% pure within 10 km; 100% of the land ahead to 14 km is the biome, 245 m of relief, water in view.
- `taiga-walk` (walk): no road through pure taiga (boreal forest) suits the shot: under the trees in the stand, facing down a lane between the trunks, the most open level one (skyline -1.2°).
- *Style paint-over:* the renderer has the biome's content.

### Temperate grassland

*Status:* implemented. *Source:* src/world/biomes.ts; visual-style Hill country, Grass carpet, Lines and singles; P-038.

*Intended look and mood:* Rolling green and gold downs under a big sky, with copses, hedged fields, lone landmark oaks and dirt roads winding between villages. This is the cozy heartland: bright, pastoral and inviting, the country an adventurer starts from.

- `temperate-grassland-vista` (vista): the highest ground of a stand 97% pure within 10 km; 100% of the land ahead to 14 km is the biome, 461 m of relief, water in view.
- `temperate-grassland-walk` (walk): no road through pure temperate grassland suits the shot: on open ground in the stand, facing its most open level heading (skyline -0.5°).
- *Style paint-over:* the renderer has the biome's content.

### Temperate deciduous forest

*Status:* implemented. *Source:* src/world/biomes.ts; visual-style Vegetation (stands, clearings, seasons).

*Intended look and mood:* A mosaic of rounded oak, beech-like broadleaf and birch crowns in many greens, opening into sunny glades, with ferns, logs and mushrooms at the edges. It is the storybook forest: friendly by day, with paths that invite exploration and a hint of mystery deeper in.

- `temperate-forest-vista` (vista): the highest ground of a stand 76% pure within 10 km; 85% of the land ahead to 14 km is the biome, 961 m of relief.
- `temperate-forest-walk` (walk): no road through pure temperate deciduous forest suits the shot: under the trees in the stand, facing down a lane between the trunks, the most open level one (skyline -3.6°).
- *Style paint-over:* the renderer has the biome's content.

### Temperate rainforest

*Status:* partial. *Source:* src/world/biomes.ts; visual-style Temperate rainforest shades.

*Intended look and mood:* Towering dark conifers over a floor of moss and ferns, wet and dim, with mist on the slopes and fast streams under fallen trunks. The mood is ancient and hushed, a green cathedral that swallows sound.

- `temperate-rainforest-vista` (vista): the highest ground of a stand 100% pure within 10 km; 100% of the land ahead to 14 km is the biome, 668 m of relief, water in view.
- `temperate-rainforest-walk` (walk): no road through pure temperate rainforest suits the shot: under the trees in the stand, facing down a lane between the trunks, the most open level one (skyline 0.7°).
- *Needs content that does not exist yet* (biome paint-over): giant conifers taller than the temperate kit; moss-covered trunks, hanging lichen, fern carpets.

### Cold desert and steppe

*Status:* implemented. *Source:* src/world/biomes.ts; visual-style Cold desert and steppe shades, Roads.

*Intended look and mood:* Dry, dun-colored steppe and gravel plains under a pale sky, with sparse sage scrub, bare ridges and distant snowy ranges. It feels austere and far-flung, the road of caravans, nomads and wind.

- `cold-desert-vista` (vista): the highest ground of a stand 100% pure within 10 km; 100% of the land ahead to 14 km is the biome, 652 m of relief, water in view.
- `cold-desert-walk` (walk): on a local road (dirt) through ground 100% the biome within 2.5 km, facing along it on its more level side.
- *Style paint-over:* the renderer has the biome's content.

### Hot desert (sand sea)

*Status:* partial. *Source:* src/world/biomes.ts; visual-style Sand sea shades; P-017 and P-039 (dunes).

*Intended look and mood:* An orange and gold sand sea of crescent dunes with sharp crests and long shadows, broken by rock islands and the occasional palm oasis. It is harsh and majestic, beautiful from afar and dangerous to cross.

- `hot-desert-vista` (vista): the highest ground of a stand 96% pure within 10 km; 88% of the land ahead to 14 km is the biome, 508 m of relief, water in view.
- `hot-desert-walk` (walk): no road through pure hot desert (sand sea) suits the shot: on open ground in the stand, facing its most open level heading (skyline -5.3°).
- *Needs content that does not exist yet* (biome paint-over): dune relief (crescent dunes, sharp crests); palm oases.

### Mediterranean scrub (shrubland)

*Status:* partial. *Source:* src/world/biomes.ts; visual-style Mediterranean scrub shades.

*Intended look and mood:* Sun-baked hills of sage-green and olive scrub over pale rock, with dark cypress-like spires, gnarled groves and terraced slopes above a bright sea. It is warm, fragrant and relaxed, the land of vineyards, shrines and whitewashed villages.

- `shrubland-vista` (vista): the highest ground of a stand 95% pure within 10 km; 100% of the land ahead to 14 km is the biome, 411 m of relief, water in view.
- `shrubland-walk` (walk): on a local road (dirt) through ground 86% the biome within 2.5 km, facing along it on its more level side.
- *Needs content that does not exist yet* (biome paint-over): cypress, olive and umbrella-pine silhouettes.

### Savanna

*Status:* implemented. *Source:* src/world/biomes.ts; visual-style Tree Kit (acacia), Savanna shades.

*Intended look and mood:* Golden grass plains dotted with flat-topped acacias and lone great trees, under towering afternoon clouds, with inselbergs on the horizon. It feels open, warm and alive, a land of herds, watering holes and long golden evenings.

- `savanna-vista` (vista): the highest ground of a stand 100% pure within 10 km; 100% of the land ahead to 14 km is the biome, 444 m of relief, water in view.
- `savanna-walk` (walk): no road through pure savanna suits the shot: on open ground in the stand, facing its most open level heading (skyline -1.7°).
- *Needs content that does not exist yet* (biome paint-over): flat-topped trees scattered over the grass (the renderer has rare singles only).

### Tropical seasonal (monsoon) forest

*Status:* partial. *Source:* src/world/biomes.ts; visual-style Monsoon forest shades; P-045.

*Intended look and mood:* A lighter, broken tropical forest of broad crowns, teak-like trees and bamboo thickets, lush green after the rains and dusty gold in the dry season. It is humid and lively, with temple ruins and river villages under the trees.

- `tropical-seasonal-forest-vista` (vista): the highest ground of a stand 100% pure within 10 km; 100% of the land ahead to 14 km is the biome, 952 m of relief.
- `tropical-seasonal-forest-walk` (walk): no road through pure tropical seasonal (monsoon) forest suits the shot: under the trees in the stand, facing down a lane between the trunks, the most open level one (skyline -3.9°).
- *Needs content that does not exist yet* (biome paint-over): tropical tree kit (broad flat crowns, bamboo, palms).

### Tropical rainforest

*Status:* partial. *Source:* src/world/biomes.ts; visual-style Tropical rainforest shades; P-045.

*Intended look and mood:* A dense, layered jungle of emergent giants, buttressed trunks, palms, lianas and broad leaves, steaming after rain along brown rivers. It is overwhelming, loud and mysterious, the place for lost temples and hidden waterfalls.

- `tropical-rainforest-vista` (vista): the highest ground of a stand 96% pure within 10 km; 96% of the land ahead to 14 km is the biome, 386 m of relief, water in view.
- `tropical-rainforest-walk` (walk): no road through pure tropical rainforest suits the shot: under the trees in the stand, facing down a lane between the trunks, the most open level one (skyline -0.2°).
- *Needs content that does not exist yet* (biome paint-over): tropical tree kit (emergents, buttress roots, palms, lianas); jungle understory.

### Alpine meadow

*Status:* implemented. *Source:* src/world/biomes.ts; visual-style Rock and snow, Alpine meadow shades.

*Intended look and mood:* Bright green high pastures scattered with flowers and boulders, below gray crags, snowfields and sharp peaks, with the last firs in the valleys beneath. It is airy, majestic and refreshing, the reward at the top of a long climb.

- `alpine-meadow-vista` (vista): the highest ground of a stand 100% pure within 10 km; 100% of the land ahead to 14 km is the biome, 1133 m of relief, water in view.
- `alpine-meadow-walk` (walk): no road through pure alpine meadow suits the shot: on open ground in the stand, facing its most open level heading (skyline -10.0°).
- *Style paint-over:* the renderer has the biome's content.

### Cloud forest

*Status:* partial. *Source:* src/world/biomes.ts (tropical mountains in cloud); visual-style Cloud forest shades; P-045.

*Intended look and mood:* Steep tropical mountainsides wrapped in drifting cloud, the trees gnarled and draped in moss and epiphytes, with tree ferns and waterfalls in every ravine. It feels dreamlike and secret, the green, dripping realm between the jungle and the peaks.

- `cloud-forest-vista` (vista): the highest ground of a stand 100% pure within 10 km; 100% of the land ahead to 14 km is the biome, 858 m of relief, water in view.
- `cloud-forest-walk` (walk): no road through pure cloud forest suits the shot: under the trees in the stand, facing down a lane between the trunks, the most open level one (skyline -3.2°).
- *Needs content that does not exist yet* (biome paint-over): tree ferns, moss-draped gnarled trees, epiphytes; cloud that stands on the slopes in fair weather.

### Mangrove

*Status:* partial. *Source:* src/world/biomes.ts; visual-style Wetlands (warm, low coasts grow mangroves); P-045 (stilt roots).

*Intended look and mood:* Dense, glossy-green thickets standing on arching stilt roots in shallow, tea-colored tidal water, threaded by channels and mudflats. It is close, humid and tangled, a maze where boats and hidden things move slowly.

- `mangrove-vista` (vista): the highest ground of a stand 100% pure within 10 km; 89% of the land ahead to 14 km is the biome, 2 m of relief, water in view.
- `mangrove-walk` (walk): no road through pure mangrove suits the shot: under the trees in the stand, facing down a lane between the trunks, the most open level one (skyline -0.3°).
- *Needs content that does not exist yet* (biome paint-over): mangrove trees on stilt roots standing in tidal water; mudflats and tidal channels.

### Rocky desert

*Status:* implemented. *Source:* src/world/biomes.ts; visual-style Layered rock, Rock in the paint.

*Intended look and mood:* Stony plains of brown and rust gravel under bare, faceted ranges, with dry washes, boulder fields and heat haze. It is stark and sunlit, a land that shows its bones and rewards whoever knows its springs.

- `rocky-desert-vista` (vista): the highest ground of a stand 85% pure within 10 km; 96% of the land ahead to 14 km is the biome, 603 m of relief, water in view.
- `rocky-desert-walk` (walk): no road through pure rocky desert suits the shot: on open ground in the stand, facing its most open level heading (skyline -4.7°).
- *Needs content that does not exist yet* (biome paint-over): faceted bare-rock ranges and boulder fields (its relief draws as smooth ochre slopes).

### Red rock desert

*Status:* implemented. *Source:* src/world/biomes.ts; visual-style Layered rock and Red rock shades; P-040.

*Intended look and mood:* Sienna and burnt-orange mesas and buttes stepped in ledges, standing over red scree and pale sage flats under a deep blue sky. It feels epic and timeless, a land of canyons, cliff dwellings and long views.

- `red-rock-desert-vista` (vista): the highest ground of a stand 88% pure within 10 km; 96% of the land ahead to 14 km is the biome, 1074 m of relief.
- `red-rock-desert-walk` (walk): no road through pure red rock desert suits the shot: on open ground in the stand, facing its most open level heading (skyline -7.9°).
- *Needs content that does not exist yet* (biome paint-over): arches, hoodoos and slot canyons.

### Fog desert

*Status:* partial. *Source:* src/world/biomes.ts (cold currents, fog); visual-style Fog desert shades.

*Intended look and mood:* A pale, gray-beige coastal desert where a cold sea sends banks of fog over bare dunes and gravel, and lichens and odd succulents live on the mist. It is eerie and muted, a coast of shipwrecks, bleached bones and sudden silence.

- `fog-desert-vista` (vista): the highest ground of a stand 98% pure within 10 km; 100% of the land ahead to 14 km is the biome, 909 m of relief, water in view.
- `fog-desert-walk` (walk): no road through pure fog desert suits the shot: on open ground in the stand, facing its most open level heading (skyline -9.5°).
- *Needs content that does not exist yet* (biome paint-over): a standing fog bank from the cold sea in fair weather; fog-fed succulents and lichen fields.

### Moorland and heath

*Status:* implemented. *Source:* src/world/biomes.ts (acidic rock, wet, cool); visual-style Moorland shades, Grass carpet.

*Intended look and mood:* Rolling uplands of purple heather and brown peat under low, moving clouds, with granite tors, standing stones and dark tarns. It is wild, brooding and romantic, beautiful in a rain-washed way.

- `moorland-vista` (vista): the highest ground of a stand 96% pure within 10 km; 96% of the land ahead to 14 km is the biome, 1211 m of relief, water in view.
- `moorland-walk` (walk): on a local road (dirt) through ground 100% the biome within 2.5 km, facing along it on its more level side.
- *Style paint-over:* the renderer has the biome's content.

### Wetland

*Status:* implemented. *Source:* src/world/biomes.ts (flat, wet, low); visual-style Wetlands and Marsh.

*Intended look and mood:* Flat green fen and reed beds threaded by slow channels and dark pools reflecting the sky, with willows and alders on the drier islands. It is still and soft, alive with birds, and turns eerie in mist.

- `wetland-vista` (vista): the highest ground of a stand 97% pure within 10 km; 100% of the land ahead to 14 km is the biome, 15 m of relief, water in view, its marsh ahead.
- `wetland-walk` (walk): no road through pure wetland suits the shot: on open ground in the stand, facing its most open level heading (skyline -0.2°), its marsh round the eye.
- *Needs content that does not exist yet* (biome paint-over): reed beds, pools and channels that read at eye height (the marsh cover draws as meadow with sedge).

### Beach (tile cover)

*Status:* implemented. *Source:* src/world/biomes.ts (TileCover); visual-style Coasts, Shallows and reefs.

*Intended look and mood:* Warm sand coves between rocky headlands, with turquoise shallows over a pale shelf and a line of surf on the reef. It is bright, calm and welcoming, the place for a fishing village or a first glimpse of the sea.

- `beach-vista` (vista): the highest ground of a stand 100% coastal within 10 km; 100% of the land ahead to 14 km is the biome, 4 m of relief, water in view.
- `beach-walk` (walk): no road through pure beach (tile cover) suits the shot: on open ground in the stand, facing its most open level heading (skyline -0.4°).
- *Needs content that does not exist yet* (biome paint-over): palms on tropical coasts (P-045).

### Sea ice

*Status:* partial. *Source:* src/world/biomes.ts; visual-style Map Palette (cracked-ice lines for ice caps).

*Intended look and mood:* A frozen sea of white floes and pressure ridges cracked by dark leads of open water, meeting the land at an icy shore. It is desolate and luminous, the end of the sailing routes.

- `sea-ice-vista` (vista): the highest ground of a stand 100% pure within 10 km; 100% of the land ahead to 14 km is the biome, 760 m of relief, water in view.
- `sea-ice-walk` (walk): on the shore, facing out over the sea-ice cells.
- *Needs content that does not exist yet* (biome paint-over): sea ice on the water (floes, pressure ridges, leads).

### Corrupted land: glassed sand

*Status:* planned. *Source:* docs/design.md Section 5; D-207; P-031.

*Intended look and mood:* Desert sand fused into fields of glassy, glinting crust round a shard of the sundered god, with elemental spawns roaming the glare. It should feel scorched, wrong and dangerous, a high-level place that the land itself warns against.

- No location: the scars come from the history simulation (phase 3). Paint over the hot-desert shots.
- *Needs content that does not exist yet* (biome paint-over): the whole scar: corruption intensity, recipes, glassed surface.

### Corrupted land: frozen forest

*Status:* planned. *Source:* docs/design.md Section 5; D-207; P-031.

*Intended look and mood:* A forest locked in unnatural ice, its trees rimed and brittle in a season that should be green, with frozen spawns among the trunks. It should feel still, cold and haunted, beautiful in a way that is wrong.

- No location: the scars come from the history simulation (phase 3). Paint over the taiga shots.
- *Needs content that does not exist yet* (biome paint-over): the whole scar: rime-locked trees, frozen ground out of season.

### Corrupted land: poisoned marsh

*Status:* planned. *Source:* docs/design.md Section 5; D-207; P-031.

*Intended look and mood:* A wetland gone sickly, its pools discolored and its reeds dead and gray, with dead trees and a low, tinted haze. It should feel stagnant and menacing, a place the villages downstream fear.

- No location: the scars come from the history simulation (phase 3). Paint over the wetland shots.
- *Needs content that does not exist yet* (biome paint-over): the whole scar: discolored water, dead reeds and trees, tinted haze.

