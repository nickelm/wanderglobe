/** The realms' settlements in a desert (WP-2.281): their own houses on bare, dry ground. */
import { describe, expect, it } from 'vitest';
import { driedPack } from '../src/render/world/city/dyes';
import { Biome } from '../src/world/biomes';
import { growSettlement } from '../src/world/settlements/grown';
import { inDesert } from '../src/world/settlements/grown/desert';
import { desertAt } from '../src/world/settlements/grown/dryLands';
import { PACKS } from '../src/world/settlements/grown/packs';
import { Ground } from '../src/world/settlements/types';
import { hillside, place, valley } from './grownSites';

const REALMS = ['medieval-north', 'norse-longhouses', 'celtic-greens'] as const;
const GREEN = /^(garden-bed|garden$|hedge-bay|haystack|beehives|plant:(flowers|tuft$|bush$|fern))/;

describe.each(REALMS)('%s in a desert', (id) => {
  const pack = PACKS[id]!;
  const sites = [place('valley', 320, valley()), place('slope', 1400, hillside())];
  const grow = (desert?: 'warm' | 'cold') =>
    sites.map(({ input, patch }) =>
      growSettlement({ ...input, desert, people: id }, patch, 5, pack),
    );
  const [green, warm, cold] = [grow(), grow('warm'), grow('cold')];

  it('has the houses, the streets and the plots it has elsewhere', () => {
    for (const dry of [warm, cold])
      dry.forEach((p, k) => {
        expect(p.grown.pack).toBe(id);
        expect(p.grown.houses).toEqual(green[k]!.grown.houses);
        expect(p.streets).toEqual(green[k]!.streets);
        expect(p.grown.guardians?.length).toBe(green[k]!.grown.guardians?.length);
      });
  });

  it('sows, mows and hedges nothing, and dry brush lies about its yards', () => {
    expect(green.some((p) => p.grown.props.some((q) => GREEN.test(q.part)))).toBe(true);
    for (const p of [...warm, ...cold]) {
      expect(p.grown.props.filter((q) => GREEN.test(q.part)).map((q) => q.part)).toEqual([]);
      // The strips by the roads stay the open ground's, as about an earthen town.
      expect(p.parcels.some((q) => p.blocks[q.block]?.ground === Ground.Croft)).toBe(false);
      expect(p.grown.dressing!.damp).toBeUndefined();
      expect(p.grown.dressing!.plants.length).toBeGreaterThan(0);
    }
  });

  it('has sods the sun has dried on its roofs, and green ones elsewhere', () => {
    expect(driedPack(green[0]!, pack)).toBe(pack);
    const { turf, thatch } = driedPack(warm[0]!, pack).palette;
    expect(turf).not.toEqual(pack.palette.turf);
    expect(thatch).toEqual(pack.palette.thatch);
  });

  it('has a well, and no tree of the north but the one on a green', () => {
    for (const p of [...warm, ...cold])
      expect(p.grown.props.some((q) => q.part === 'well-roofed')).toBe(true);
    for (const p of warm)
      for (const q of p.grown.props)
        if (q.part.startsWith('tree:')) expect(['tree:acacia', 'tree:palm']).toContain(q.part);
    // A pack with a rule for its greens may have stones there in the tree's place (`greens.ts`).
    if (pack.greens) return;
    const onGreens = [...warm, ...cold].filter((p) => p.grown.plots.some((q) => q.use === 'green'));
    for (const p of onGreens)
      expect(p.grown.props.filter((q) => q.part.startsWith('tree:')).length).toBeGreaterThan(0);
  });
});

it('is a matter of deserts alone, and of packs made for no such land', () => {
  expect(desertAt(Biome.HotDesert)).toBe('warm');
  expect(desertAt(Biome.ColdDesert)).toBe('cold');
  for (const b of [Biome.Savanna, Biome.Shrubland, Biome.TemperateGrassland])
    expect(desertAt(b)).toBeUndefined();
  for (const id of ['earthen-courts', 'raised-timber'])
    expect(inDesert(PACKS[id]!, 'warm')).toBe(PACKS[id]);
  expect(inDesert(PACKS['medieval-north']!, undefined)).toBe(PACKS['medieval-north']);
});
