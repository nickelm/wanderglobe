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
    // A mountain cell's valleys take the forest their climate would give without the height
    // class (WP-2.60, D-302): alpine, tundra and moorland cells whose treeline passes within
    // the cell's own relief — the floor warmer than the line, the reference height above it —
    // take the floor climate's forest, and the treeline cut at the fine height woods exactly
    // the ground under the line. A lowland moor or tundra, whose whole cell stands below the
    // line (or above it, too cold for trees at all), keeps its own base.
    let base = FOREST_BASE[biome[c] as Biome] ?? 0;
    const kind = biome[c] as Biome;
    const warmest = seaLevelTemperature[c]! + temperatureRange[c]!;
    if (
      (kind === Biome.Alpine || kind === Biome.Tundra || kind === Biome.Moorland) &&
      warmest > TREELINE_WARMEST_MONTH
    ) {
      const floor = input.valleyFloor?.[c];
      const topWarmest =
        warmest -
        LAPSE_RATE *
          (floor === undefined
            ? input.height[c]! / reliefScale
            : earthElevation(input.height[c]!, floor, reliefScale));
      if (topWarmest < TREELINE_WARMEST_MONTH) {
        base =
          seaLevelTemperature[c]! < VALLEY_TAIGA_ANNUAL
            ? FOREST_BASE[Biome.Taiga]!
            : FOREST_BASE[Biome.TemperateForest]!;
      }
    }
    forest[c] = Math.round(255 * base);
    // The physical height whose Earth-like elevation reaches the treeline.
    const elevation = (warmest - TREELINE_WARMEST_MONTH) / LAPSE_RATE;
    const floor = input.valleyFloor?.[c];
    treeline[c] =
      floor === undefined
        ? elevation * reliefScale
        : heightAtEarthElevation(elevation, floor, reliefScale);
  }
  return { forest, treeline };
}
