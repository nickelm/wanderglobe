# P-038: More forest: groves on the steppe, trees in mountain valleys

Status: in build order (WP-2.60)
Date: 2026-12-06
Origin: Niklas, signing off WP-2.50 (2026-12-06)
Phase: 2

## Question

Niklas, after walking the new forest: "I probably would recommend that we get trees to be more prevalent in the world. Sure, we can have steppes, but it seemed like almost too much empty space. Also, below the treeline, you should be able to get trees in the mountains too (obviously not on peaks, but down in the valleys). With the organic way they distribute now, there is no downside."

How should the world's forest map give more trees in open country and in mountain valleys, without steering the physical generation (Rule 10) and without losing steppes, moors and deserts as places?

## What the code has today

The forest map is a stage of the world (`src/world/forest.ts`), read by the renderer and by the world graph's movement and line of sight. Each global cell (about 1.5 km across at the default resolution) takes a base density from its biome (`FOREST_BASE`): 0.75 to 0.95 for the forest biomes, 0.22 savanna, 0.18 shrubland, 0.15 wetland, 0.10 temperate grassland, 0.04 moorland, 0.03 tundra, 0.02 alpine, nothing for the deserts. Tile synthesis (`tileSynth.ts`) cuts it by the treeline at the fine height (where the warmest month falls under 10 °C), by slopes over 0.7 to 1.05, by water and rivers, and clumps it by noise. WP-2.50 then opens glades, thins steep ground in spots and gathers open land's trees into groves (D-296 to D-298).

Two things follow:

- **Open country is nearly bare.** At 0.10 a grassland stays under the threshold where D-296's glades and D-298's groves have anything to work with: a scatter of single trees, most of them shrubs.
- **Mountain valleys are bare.** A cell is classed alpine when its reference height is high and its annual mean temperature is under 4 °C (`biomes.ts`), and the class gives it 0.02. The treeline asks something else: a warmest month of at least 10 °C. A high valley with an annual mean of 2 °C and a summer of 13 °C is alpine, so bare, though it lies below the treeline, where a real mountain valley is wooded; the treeline cut alone would already keep trees off the peaks and the high slopes. Tundra and moorland cells in the mountains are bare the same way.

## Options

1. **Raise the open biomes' base.** Temperate grassland 0.10 → 0.30, shrubland 0.18 → 0.30, savanna 0.22 → 0.30, wetland 0.15 → 0.30, moorland 0.04 → 0.12, tundra 0.03 → 0.08. At 0.3, D-296's threshold opens most of the land, so the steppe stays open with copses and groves of a few hundred meters, more of them toward wetter ground. Cheap and local; the deserts stay bare.
2. **Mountain cells below the treeline take forest.** For alpine, tundra and moorland cells whose ground lies below the treeline, the base density is the one their climate would give without the height class (taiga in the cold, temperate forest in the mild), and the treeline at the fine height, which the map already has per cell, cuts it on the slopes. Peaks, high cirques and cliffs stay bare by the treeline and the slope cut; the valleys and lower slopes are wooded. A new treeline band as a feature to see: the forest thins and its trees shorten over the last 100–200 m below the treeline instead of the present 30 m band.
3. **Gallery forest along rivers in dry country.** A band of trees along rivers and lakes in grassland, shrubland and savanna, from the river index. A reason the player can discover (Pillar 1): trees mark water from afar.
4. **All three, as one package.**

Every option changes the world's stored maps (`GENERATOR_VERSION` bump) and the world graph's movement and line of sight read the new density; the director's zones see more forest in their counts.

## Recommendation

Option 4, as WP-2.60, with each part behind its own constant so it can be judged on renders: the open biomes' base (option 1), the mountain cells' valley forest and a wider treeline band (option 2), and gallery forest (option 3). Measure the forested share of land per biome on five seeds before and after (`tools/diversity.preview.ts`), and render a steppe, a mountain valley below the treeline, a treeline from the valley and a dry river from 300 m and 2 km. D-301 records the densities, D-302 the mountain rule, D-303 the gallery forest.

## Decision

Niklas asked for it on 2026-12-06; added to the build order as WP-2.60. The choices within it wait for its renders.
