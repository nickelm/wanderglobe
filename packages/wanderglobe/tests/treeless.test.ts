import { describe, expect, it } from 'vitest';
import { Biome } from '../src/world/biomes';
import { TREELESS, forestNear, withoutWood } from '../src/world/settlements/treeless';
import { growSettlement } from '../src/world/settlements/grown';
import { PACKS } from '../src/world/settlements/grown/packs';
import type { GrownPlan, House } from '../src/world/settlements/grown/types';
import { Style } from '../src/world/settlements/types';
import type { SettlementInput } from '../src/world/settlements/types';
import { hillside, place } from './grownSites';

const R = 1_000_000;
const N = 64;
const map = (of: (cell: number) => number) =>
  Uint8Array.from({ length: 6 * N * N }, (_, c) => Math.round(255 * of(c)));
const village = (o: Partial<SettlementInput> = {}) =>
  ({ style: Style.Western, pack: 'medieval-north', ...o }) as SettlementInput;

describe('the wood round a place', () => {
  it('is the mean of the biomes’ cover within a haul', () => {
    const at = (k: number): [number, number, number] =>
      [
        [0, 0, 1],
        [0, 1, 0],
        [0.6, -0.6, 0.53],
        [0, -1, 0],
      ][k] as [number, number, number];
    for (let k = 0; k < 4; k++) {
      expect(
        forestNear(
          map(() => 0),
          N,
          at(k),
          R,
        ),
      ).toBe(0);
      expect(
        forestNear(
          map(() => 0.6),
          N,
          at(k),
          R,
        ),
      ).toBeCloseTo(0.6, 2);
    }
    // Half the land wooded: the straight edge between two faces' halves runs through the middle.
    const half = forestNear(
      map((c) => (c % N < N / 2 ? 1 : 0)),
      N,
      [0, 0, 1],
      R,
    );
    expect(half).toBeGreaterThan(0.3);
    expect(half).toBeLessThan(0.7);
  });

  it('decides what its people build of', () => {
    const say = (forest: number, biome: Biome, o: Partial<SettlementInput> = {}, moisture = 0.5) =>
      withoutWood(village(o), forest, biome, moisture);
    expect(say(0.3, Biome.HotDesert)).toEqual({});
    expect(say(0, Biome.HotDesert)).toEqual({
      treeless: { share: 1, warm: true },
      guests: { pack: 'earthen-courts', share: TREELESS.earthen },
    });
    expect(say(0.1, Biome.Savanna)).toEqual({
      treeless: { share: 0.5, warm: true },
      guests: { pack: 'earthen-courts', share: TREELESS.earthen / 2 },
    });
    // No flat roof of earth under snow or much rain.
    for (const b of [Biome.ColdDesert, Biome.Tundra, Biome.Moorland, Biome.TemperateGrassland])
      expect(say(0, b)).toEqual({ treeless: { share: 1, warm: false } });
    expect(say(0, Biome.Shrubland, {}, 0.1).treeless?.warm).toBe(true);
    // Those who build in earth or on posts go on as they did, and so does a village on piles.
    expect(say(0, Biome.HotDesert, { pack: 'earthen-courts' })).toEqual({});
    expect(say(0, Biome.Savanna, { pack: 'raised-timber' })).toEqual({});
    expect(say(0, Biome.HotDesert, { piles: true })).toEqual({});
    expect(say(0, Biome.Mangrove)).toEqual({});
  });
});

describe('a settlement where no wood grows', () => {
  const ground = hillside(0.05);
  const grow = (id: string, treeless?: SettlementInput['treeless'], guests?: number): GrownPlan => {
    const more = {
      ...(treeless ? { treeless } : {}),
      ...(guests ? { guests: { pack: 'earthen-courts', share: guests } } : {}),
    };
    const { input, patch } = place('dry', 420, ground, more);
    return growSettlement({ ...input, people: id }, patch, 5, PACKS[id]!);
  };
  const count = (p: GrownPlan, part: string) => p.grown.props.filter((q) => q.part === part).length;
  const fences = (p: GrownPlan) =>
    ['fence-board', 'fence-rail', 'fence-wattle', 'hedge-bay'].reduce((n, k) => n + count(p, k), 0);
  const ordinary = (h: House) => /cottage|farmhouse|townhouse|barn/.test(h.type);

  for (const id of ['medieval-north', 'norse-longhouses', 'celtic-greens']) {
    it(`builds in stone and turf where it is cold (${id})`, () => {
      const plan = grow(id, { share: 1, warm: false });
      const houses = plan.grown.houses.filter(ordinary);
      expect(houses.length).toBeGreaterThan(20);
      for (const h of houses) {
        expect(h.stuff?.wall).toBe('stone');
        expect(h.pack).toBeUndefined();
      }
      expect(houses.some((h) => h.stuff?.roof === 'turf')).toBe(true);
      expect(fences(plan)).toBe(0);
      expect(count(plan, 'woodpile')).toBe(0);
      expect(count(plan, 'dry-wall-bay')).toBeGreaterThan(20);
      expect(count(plan, 'earth-wall-bay')).toBe(0);
    });
  }

  it('sets earthen houses among its own where it is warm and dry', () => {
    const plan = grow('medieval-north', { share: 1, warm: true }, TREELESS.earthen);
    const houses = plan.grown.houses.filter(ordinary);
    const earthen = plan.grown.houses.filter((h) => h.pack === 'earthen-courts');
    expect(earthen.length / houses.length).toBeGreaterThan(0.5);
    // The inn, the guild hall and the rest that everybody uses stay the people's own, in timber.
    for (const h of plan.grown.houses)
      if (/^(inn|guildhall|temple|mill)$/.test(h.type)) {
        expect(h.pack).toBeUndefined();
        expect(h.stuff).toBeUndefined();
      }
    for (const h of houses) if (!h.pack) expect(h.stuff?.plaster).toMatch(/^#/);
    expect(fences(plan)).toBe(0);
    expect(count(plan, 'earth-wall-bay')).toBeGreaterThan(20);
  });

  it('is the same twice, and with wood at hand the same as before', () => {
    const a = grow('norse-longhouses', { share: 0.5, warm: false });
    expect(grow('norse-longhouses', { share: 0.5, warm: false })).toEqual(a);
    const wooded = grow('norse-longhouses');
    expect(wooded.grown.houses.some((h) => h.stuff)).toBe(false);
    expect(fences(wooded)).toBeGreaterThan(20);
    expect(count(wooded, 'dry-wall-bay')).toBe(0);
  });
});
