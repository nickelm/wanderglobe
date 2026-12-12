import { describe, expect, it } from 'vitest';
import { Biome } from '../src/world/biomes';
import { LAPSE_RATE } from '../src/world/climate';
import { forestMaps, TREELINE_WARMEST_MONTH } from '../src/world/forest';
import type { FinishInput } from '../src/world/finishWorld';
import { toHalf } from '../src/world/gpu/tileSynth';

describe('forest maps', () => {
  const n = 2;
  const cells = 6 * n * n;
  const input = {
    n,
    height: new Float32Array(cells),
    runoff: new Float32Array(cells),
    precipitation: new Float32Array(cells),
    seaLevelTemperature: new Float32Array(cells).fill(14),
    temperatureRange: new Float32Array(cells).fill(8),
    reliefScale: 0.157,
    radius: 1e6,
    displayN: 1,
  } satisfies FinishInput;

  it('gives forest biomes dense cover and deserts and oceans none', () => {
    const biome = new Uint8Array(cells).fill(Biome.HotDesert);
    biome[0] = Biome.TemperateForest;
    biome[1] = Biome.Ocean;
    biome[2] = Biome.Savanna;
    const { forest } = forestMaps(input, biome);
    expect(forest[0]).toBeGreaterThan(200);
    expect(forest[1]).toBe(0);
    expect(forest[2]).toBeGreaterThan(0);
    expect(forest[2]).toBeLessThan(100);
    expect(forest[3]).toBe(0);
  });

  it('puts the treeline where the warmest month cools to 10 °C', () => {
    const { treeline } = forestMaps(input, new Uint8Array(cells));
    // Warmest month at sea level 22 °C: 12 K above the limit, at 6.5 K per reference km.
    const expected = ((14 + 8 - TREELINE_WARMEST_MONTH) / LAPSE_RATE) * 0.157;
    expect(treeline[0]).toBeCloseTo(expected, 3);
    expect(treeline[0]).toBeGreaterThan(250);
  });

  it('woods a mountain cell below a mountain-height tree line with its climate’s forest (WP-2.60, D-302)', () => {
    const at = (seaLevel: number, range: number, height: number) => ({
      ...input,
      seaLevelTemperature: new Float32Array(cells).fill(seaLevel),
      temperatureRange: new Float32Array(cells).fill(range),
      height: new Float32Array(cells).fill(height),
    });
    // Warmest month at sea level 26 °C: the line at 2,462 m reference, 386 m physical. An
    // alpine cell at 370 m stands under it with an annual mean of 4.7 °C: taiga.
    const cold = at(20, 6, 370);
    expect(forestMaps(cold, new Uint8Array(cells).fill(Biome.Alpine)).forest[0]).toBe(191);
    // The same climate at 300 m, annual mean 7.6 °C: temperate forest.
    const mild = at(20, 4, 300);
    expect(forestMaps(mild, new Uint8Array(cells).fill(Biome.Alpine)).forest[0]).toBe(217);
    // A cold-oceanic moor under a line 154 m up: the whole climate sits under the low
    // line, so the moor keeps its own base.
    const coast = at(8, 3, 10);
    expect(forestMaps(coast, new Uint8Array(cells).fill(Biome.Moorland)).forest[0]).toBe(31);
    // A mild moor well under a mountain line keeps its base too (the warmth guard).
    const mildMoor = at(20, 6, 100);
    expect(forestMaps(mildMoor, new Uint8Array(cells).fill(Biome.Moorland)).forest[0]).toBe(31);
  });
});

describe('half floats', () => {
  it('encodes like IEEE binary16', () => {
    expect(toHalf(0)).toBe(0);
    expect(toHalf(1)).toBe(0x3c00);
    expect(toHalf(-2)).toBe(0xc000);
    expect(toHalf(65504)).toBe(0x7bff);
    expect(toHalf(1e6)).toBe(0x7c00);
    expect(toHalf(0.5)).toBe(0x3800);
    // 600.25 rounds to the nearest representable value, 600.
    expect(toHalf(600.25)).toBe(toHalf(600));
  });
});
