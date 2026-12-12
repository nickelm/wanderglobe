/**
 * Forest cover on the global grid. World-generation data, not
 * just rendering: the line-of-sight system and the barrier map read it too.
 *
 * Per global cell:
 * - base density 0..1 from the biome (forest biomes high, savanna and
 *   shrubland sparse, grassland and colder biomes nearly bare);
 * - treeline: the physical height where the warmest month cools to 10 °C,
 *   the classic limit of tree growth. Reference height uses the lapse rate
 *
 *
 * Tile synthesis turns these into per-sample density with the fine height,
 * slope, water and clumping noise (worldgen/gpu/tileSynth.ts).
 */
import { Biome } from './biomes';
import { earthElevation, heightAtEarthElevation, LAPSE_RATE } from './climate';
import type { FinishInput } from './finishWorld';

/** Warmest-month mean temperature at the treeline (°C). */
export const TREELINE_WARMEST_MONTH = 10;

/**
 * Canopy fraction per biome before local variation. The open biomes raised for WP-2.60
 * (D-301, P-038): grassland, shrubland, savanna and wetland at 0.30 so the glades and
 * groves (D-296, D-298) have land to work — the steppe stays open, as copses and groves —
 * moorland at 0.12 and tundra at 0.08 a little. The deserts stay bare.
 */
export const FOREST_BASE: Readonly<Partial<Record<Biome, number>>> = {
  [Biome.TemperateForest]: 0.85,
  [Biome.TemperateRainforest]: 0.95,
  [Biome.Taiga]: 0.75,
  [Biome.TropicalRainforest]: 0.95,
  [Biome.TropicalSeasonalForest]: 0.75,
  [Biome.Savanna]: 0.3,
  [Biome.Shrubland]: 0.3,
  [Biome.TemperateGrassland]: 0.3,
  [Biome.Tundra]: 0.08,
  //
  [Biome.CloudForest]: 0.95,
  [Biome.Mangrove]: 0.9,
  [Biome.Moorland]: 0.12,
  [Biome.Wetland]: 0.3,
  [Biome.Alpine]: 0.02,
};

/**
 * The annual mean (°C) under which a mountain valley's forest is taiga (WP-2.60, D-302);
 * at or above it, temperate forest — the climate the cell would have without its height
 * class (P-038).
 */
export const VALLEY_TAIGA_ANNUAL = 5;

/**
 * The reference elevation (m) the treeline must reach before a valley takes forest
 * (WP-2.60, D-302). A line at mountain height means the cell's bareness comes from its
 * height class: the lowland beneath it is forest country, and the heights alone are bare.
 * A line near the lowlands — a cold-oceanic moor or tundra coast whose whole climate
 * sits under the line — keeps its own base, so the moors and the cold coasts stay
 * places (P-038).
 */
export const VALLEY_LINE_REFERENCE = 800;

/**
 * The warmth (°C) by which a moor's ground may rise past the treeline's summer before the
 * moor is lowland (WP-2.60, D-302): a moor within it of the line is a mountain moor and
 * takes the valley forest; beyond it the moor keeps its own base, so the mild moors
 * stay places.
 */
export const MOOR_VALLEY_WARMTH = 3;

export interface ForestMaps {
  /** Base density per global cell, 0..255. */
  forest: Uint8Array;
  /** Treeline height per global cell (physical m; below 0 where trees cannot grow at all). */
  treeline: Float32Array;
}

export function forestMaps(input: FinishInput, biome: Uint8Array): ForestMaps {
  const { seaLevelTemperature, temperatureRange, reliefScale } = input;
  const forest = new Uint8Array(biome.length);
  const treeline = new Float32Array(biome.length);
  for (let c = 0; c < biome.length; c++) {
    // The physical height whose Earth-like elevation reaches the treeline's warmest month.
    const warmest = seaLevelTemperature[c]! + temperatureRange[c]!;
    const elevation = (warmest - TREELINE_WARMEST_MONTH) / LAPSE_RATE;
    const floor = input.valleyFloor?.[c];
    treeline[c] =
      floor === undefined
        ? elevation * reliefScale
        : heightAtEarthElevation(elevation, floor, reliefScale);
    // A mountain cell whose ground lies below the treeline takes the forest its climate
    // would give without the height class (WP-2.60, D-302, P-038 option 2): a valley
    // classed alpine, tundra or moorland by its height is bare though real mountain
    // valleys are wooded, and the treeline cut at the fine height keeps the peaks and
    // the high slopes bare. The gate asks two things of a firing cell: that its treeline
    // sits at mountain height, so the bareness comes from the height class and not from a
    // cold lowland's whole climate lying under a low line, and that its own warmest month
    // is still warm enough for trees. A moor fires only within MOOR_VALLEY_WARMTH of the
    // line's summer: mild moors, like the lowland ones, keep their own base.
    let base = FOREST_BASE[biome[c] as Biome] ?? 0;
    const kind = biome[c] as Biome;
    if (
      (kind === Biome.Alpine || kind === Biome.Tundra || kind === Biome.Moorland) &&
      elevation >= VALLEY_LINE_REFERENCE
    ) {
      const ref =
        floor === undefined
          ? Math.max(0, input.height[c]!) / reliefScale
          : earthElevation(input.height[c]!, floor, reliefScale);
      // The cell's own warmest month at its reference elevation.
      const summer = warmest - LAPSE_RATE * ref;
      if (
        summer > TREELINE_WARMEST_MONTH &&
        (kind !== Biome.Moorland || summer <= TREELINE_WARMEST_MONTH + MOOR_VALLEY_WARMTH)
      ) {
        base =
          summer - temperatureRange[c]! < VALLEY_TAIGA_ANNUAL
            ? FOREST_BASE[Biome.Taiga]!
            : FOREST_BASE[Biome.TemperateForest]!;
      }
    }
    forest[c] = Math.round(255 * base);
  }
  return { forest, treeline };
}
