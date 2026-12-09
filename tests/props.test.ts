import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Biome } from '../src/world/biomes';
import { LAYERED, Rock } from '../src/world/lithology';
import { Province } from '../src/world/provinces';
import { PROP_KINDS, PROP_TUNING, propChance, propInCell, propSeed } from '../src/world/props';
import type { PropSite } from '../src/world/props';

const site = (o: Partial<PropSite>): PropSite => ({
  height: 120,
  slope: 0.02,
  lithology: Rock.Shale | LAYERED,
  province: Province.SedimentaryBasin,
  biome: Biome.TemperateGrassland,
  pillarWonder: Infinity,
  blocked: false,
  ...o,
});

describe('landform props', () => {
  it('gates kinds by rock and climate', () => {
    expect(propChance(site({}))).toBeNull();
    expect(
      propChance(site({ lithology: Rock.Sandstone | LAYERED, biome: Biome.RedRockDesert }))!.kind,
    ).toBe('prop-pillar');
    // Unlayered sandstone in a dry climate, or layered sandstone in a wet one: no pillars.
    expect(propChance(site({ lithology: Rock.Sandstone, biome: Biome.HotDesert }))).toBeNull();
    expect(
      propChance(site({ lithology: Rock.Sandstone | LAYERED, biome: Biome.TemperateForest })),
    ).toBeNull();
  });

  it('places no inselberg and nothing on granite (the WP-2.70 follow-up, D-407)', () => {
    expect(PROP_KINDS as readonly string[]).not.toContain('prop-inselberg');
    const specs = readdirSync(join(import.meta.dirname, '..', 'src', 'data', 'models'));
    expect(specs.filter((f) => f.includes('inselberg') || /\btor\b|dome/.test(f))).toEqual([]);
    // Old granite under open, warm country, where the inselbergs stood: nothing.
    for (const province of [Province.Shield, Province.OldMountains])
      for (const biome of [Biome.Savanna, Biome.HotDesert, Biome.TemperateGrassland])
        expect(propChance(site({ lithology: Rock.Granite, province, biome }))).toBeNull();
  });

  it('places no karst tower and nothing where one stood (WP-2.68a, D-318)', () => {
    expect(PROP_KINDS as readonly string[]).not.toContain('prop-karst-tower');
    const specs = readdirSync(join(import.meta.dirname, '..', 'src', 'data', 'models'));
    expect(specs.filter((f) => f.includes('karst'))).toEqual([]);
    // Limestone and karst platforms in every climate, layered sandstone on a karst platform in
    // the desert (a pillar's rock), and shallow sea: nothing.
    for (const biome of [Biome.TropicalRainforest, Biome.Taiga, Biome.HotDesert])
      expect(propChance(site({ lithology: Rock.Limestone | LAYERED, biome }))).toBeNull();
    expect(
      propChance(
        site({
          lithology: Rock.Sandstone | LAYERED,
          province: Province.KarstPlatform,
          biome: Biome.RedRockDesert,
        }),
      ),
    ).toBeNull();
    for (const height of [-15, -80]) expect(propChance(site({ height }))).toBeNull();
  });

  it('keeps off blocked cells and crowds pillars at pillar-forest wonders', () => {
    expect(
      propChance(
        site({ lithology: Rock.Sandstone | LAYERED, biome: Biome.HotDesert, blocked: true }),
      ),
    ).toBeNull();
    expect(propChance(site({ pillarWonder: 1000 }))!.kind).toBe('prop-pillar');
    expect(propChance(site({ pillarWonder: 1000 }))!.p).toBeGreaterThan(PROP_TUNING.pillar);
    expect(propChance(site({ pillarWonder: PROP_TUNING.wonderReach + 1 }))).toBeNull();
  });

  it('is deterministic per cell and places about the chance', () => {
    const seed = propSeed('7');
    const s = site({ lithology: Rock.Sandstone | LAYERED, biome: Biome.RedRockDesert });
    expect(propInCell(seed, 2, 10, 11, s)).toEqual(propInCell(seed, 2, 10, 11, s));
    let n = 0;
    for (let i = 0; i < 20000; i++) if (propInCell(seed, 1, i, 7, s)) n++;
    expect(n / 20000).toBeCloseTo(PROP_TUNING.pillar, 1);
  });
});
