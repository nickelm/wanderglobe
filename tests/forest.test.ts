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

  const at = (seaLevel: number, range: number, height: number, floor?: number) => ({
    ...input,
    seaLevelTemperature: new Float32Array(cells).fill(seaLevel),
    temperatureRange: new Float32Array(cells).fill(range),
    height: new Float32Array(cells).fill(height),
    ...(floor === undefined ? {} : { valleyFloor: new Float32Array(cells).fill(floor) }),
  });

  it('woods a mountain cell below a mountain-height tree line with its climate’s forest (WP-2.60, D-302)', () => {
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

  it('woods the floor of a cell that straddles the line (WP-2.108, D-559)', () => {
    // The same mountain line as above (warmest month at sea level 26 °C, the line at
    // 2,462 m reference): a cell of steep walls round a narrow floor — representative
    // 2,500 m physical, 3,037 m reference, above the line — whose floor lies at 100 m
    // (637 m reference), 2 km under it. The floor's summer is 21.9 °C and its annual
    // mean 15.9 °C: temperate forest on the floor, the walls cut bare by the treeline.
    // The gate before WP-2.108 read the representative's 6.3 °C summer and stayed bare.
    const straddle = at(20, 6, 2500, 100);
    const alpine = forestMaps(straddle, new Uint8Array(cells).fill(Biome.Alpine));
    expect(alpine.forest[0]).toBe(217);
    // The line stands on the landform above the floor, 1,925 m physical.
    expect(alpine.treeline[0]).toBeCloseTo(1924.6, 0);
    // A moor over the same ground fires too: its own ground stays within the warmth
    // guard, so it is a mountain moor and its floor takes the forest.
    expect(forestMaps(straddle, new Uint8Array(cells).fill(Biome.Moorland)).forest[0]).toBe(217);
    // A floor at or over the representative height is flat ground: the gate reads it
    // as if no floor were known, bit for bit.
    const flat = at(20, 6, 300, 400);
    const noFloor = at(20, 6, 300);
    expect(forestMaps(flat, new Uint8Array(cells).fill(Biome.Alpine)).forest[0]).toBe(
      forestMaps(noFloor, new Uint8Array(cells).fill(Biome.Alpine)).forest[0],
    );
    // A mild moor keeps its own base over a floor of its own: the warmth guard reads
    // the moor's ground, not the floor (WP-2.108, D-559).
    const mildMoorFloor = at(20, 6, 100, 50);
    expect(forestMaps(mildMoorFloor, new Uint8Array(cells).fill(Biome.Moorland)).forest[0]).toBe(
      31,
    );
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
