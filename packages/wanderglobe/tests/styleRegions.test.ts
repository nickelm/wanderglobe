/**
 * Style regions (WP-2.211): a made-up world's settlements in regions of neighbors, each with the
 * kit of the climate most of its people live in; what a settlement takes from its region and, near
 * a border, from its neighbors; and the same in a world its history settled.
 */
import { describe, expect, it } from 'vitest';
import { rng } from '../src/core/rng';
import { Biome } from '../src/world/biomes';
import { SETTLEMENT_PILES } from '../src/world/graph/graph';
import type { WorldGraph } from '../src/world/graph/graph';
import { desertAt, dryLand } from '../src/world/settlements/grown/dryLands';
import { PACKS } from '../src/world/settlements/grown/packs';
import { kitForClimate, REGION_KITS } from '../src/world/settlements/regionKits';
import { BORDER, regionPacks } from '../src/world/settlements/regionPacks';
import { REGIONS, regionsOf } from '../src/world/settlements/regions';

const RADIUS = 500_000;
const [NORTH, EARTH, RAISED] = REGION_KITS.map((_, k) => k) as [number, number, number];

interface Made {
  graph: Pick<WorldGraph, 'settlements' | 'nodes' | 'radius'>;
  biome: (i: number) => number;
  moisture: (i: number) => number;
  lat: (i: number) => number;
  lon: (i: number) => number;
}

/**
 * Settlements over a band 40° to both sides of the equator: dry south of 12°, rainforest north of
 * 28°, temperate between, and pockets of a tenth of each in the others. Two landmasses, by the
 * half of the globe. `peoples`: how many cultures, by longitude.
 */
function world(n: number, peoples = 0): Made {
  const r = rng(7, 'test.regions');
  const spots = Array.from({ length: n }, () => {
    const u = r.nextFloat();
    return {
      lat: (80 * r.nextFloat() - 40) * (Math.PI / 180),
      lon: (2 * r.nextFloat() - 1) * Math.PI,
      people: 12 + 700 * u * u * u,
      odd: r.nextFloat() < 0.1,
    };
  }).sort((a, b) => b.people - a.people);
  const points = Float64Array.from(
    spots.flatMap(({ lat, lon }) => [
      Math.cos(lat) * Math.sin(lon),
      Math.sin(lat),
      Math.cos(lat) * Math.cos(lon),
    ]),
  );
  const biomes = spots.map(({ lat, odd }) => {
    const deg = (lat * 180) / Math.PI;
    const own = deg < 12 ? 0 : deg > 28 ? 2 : 1;
    return [Biome.HotDesert, Biome.TemperateForest, Biome.TropicalRainforest][
      odd ? (own + 1) % 3 : own
    ]!;
  });
  return {
    graph: {
      radius: RADIUS,
      nodes: [],
      settlements: {
        cells: Int32Array.from(spots, (_, i) => i),
        points,
        population: Float32Array.from(spots, (s) => s.people),
        node: Int32Array.from(spots, (s) => (s.lon < 0 ? 0 : 1)),
        flags: new Uint8Array(n),
        names: spots.map((_, i) => `S${i}`),
        ...(peoples
          ? {
              culture: Int16Array.from(spots, (s) =>
                Math.min(peoples - 1, Math.floor(((s.lon / Math.PI + 1) / 2) * peoples)),
              ),
            }
          : {}),
      },
    },
    biome: (i) => biomes[i]!,
    moisture: () => 0.5,
    lat: (i) => (spots[i]!.lat * 180) / Math.PI,
    lon: (i) => (spots[i]!.lon * 180) / Math.PI,
  };
}

const count = (w: Made) => w.graph.settlements.cells.length;
const own = (w: Made, i: number) => kitForClimate(w.biome(i), w.moisture(i));
const all = (w: Made) => Array.from({ length: count(w) }, (_, i) => i);

describe('the kits', () => {
  it('follow the climate, each built one with its pack', () => {
    expect(kitForClimate(Biome.TemperateForest, 0.5)).toBe(NORTH);
    expect(kitForClimate(Biome.Savanna, 0.5)).toBe(EARTH);
    expect(kitForClimate(Biome.TemperateGrassland, 0.1)).toBe(EARTH);
    expect(kitForClimate(Biome.TemperateGrassland, 0.4)).toBe(NORTH);
    expect(kitForClimate(Biome.Mangrove, 0.9)).toBe(RAISED);
    expect(dryLand(Biome.Shrubland, 0.1)).toBe(true);
    for (const k of REGION_KITS) if (k.pack) expect(PACKS[k.pack], k.id).toBeDefined();
  });
});

describe.each([
  ['a world of its own', 0],
  ['a world its history settled', 11],
])('the regions of %s', (_, peoples) => {
  const w = world(6000, peoples);
  const r = regionsOf(w.graph, w.biome, w.moisture);

  it('are 8 to 14, and the same twice', () => {
    expect(r.kit.length).toBeGreaterThanOrEqual(REGIONS.least);
    expect(r.kit.length).toBeLessThanOrEqual(REGIONS.most);
    expect(new Set(r.of).size).toBe(r.kit.length);
    expect(regionsOf(w.graph, w.biome, w.moisture)).toEqual(r);
  });

  it('take the kit most of their people’s climate asks for, by people and not by places', () => {
    const { population } = w.graph.settlements;
    r.kit.forEach((kit, region) => {
      const people = REGION_KITS.map((_, k) =>
        all(w).reduce(
          (a, i) => a + (r.of[i] === region && own(w, i) === k ? population[i]! : 0),
          0,
        ),
      );
      people.forEach((p, k) => expect(p).toBeLessThanOrEqual(people[kit]! + 1e-6 * (k + 1)));
      expect(r.people[region]).toBeCloseTo(
        people.reduce((a, b) => a + b, 0),
        3,
      );
    });
  });

  it('give a village the kit of its region, not of its own climate', () => {
    const odd = all(w).filter((i) => own(w, i) !== r.kit[r.of[i]!]);
    expect(odd.length).toBeGreaterThan(count(w) * 0.05);
    expect(new Set(r.kit).size).toBeGreaterThan(1);
  });

  if (peoples)
    it('are its peoples, whole but for one whose halves live far apart', () => {
      const { culture, population } = w.graph.settlements;
      // No region holds the villages of two peoples (none of these is of few), and a hamlet is with
      // its own but where those round it are all another's.
      const peopleOf = new Map<number, number>();
      let strays = 0;
      for (const i of all(w)) {
        const c = peopleOf.get(r.of[i]!) ?? culture![i]!;
        if (population[i]! >= 100) {
          peopleOf.set(r.of[i]!, c);
          expect(culture![i]).toBe(c);
        } else if (culture![i] !== c) strays++;
      }
      expect(strays).toBeLessThan(count(w) * 0.002);
    });
});

describe('a people', () => {
  it('of few goes with its neighbors', () => {
    const w = world(4000, 11);
    // Forty people of a twelfth culture, in the middle of another's land.
    const c = w.graph.settlements.culture!;
    const few = all(w).filter(
      (i) => i > 200 && Math.abs(w.lat(i)) < 6 && w.lon(i) > 4 && w.lon(i) < 12,
    );
    expect(few.length).toBeGreaterThan(5);
    for (const i of few) c[i] = 11;
    const r = regionsOf(w.graph, w.biome, w.moisture);
    const people = r.people.reduce((a, b) => a + b, 0);
    r.people.forEach((p) => expect(p).toBeGreaterThanOrEqual(REGIONS.few * people));
  });

  it('split over two lands far apart is two regions', () => {
    const w = world(6000, 11);
    const c = w.graph.settlements.culture!;
    // The last culture (150° E to 180°) is the fifth's too (from 49° W to 16° W).
    for (const i of all(w)) if (c[i] === 10) c[i] = 4;
    const r = regionsOf(w.graph, w.biome, w.moisture);
    const regions = new Set(
      all(w)
        .filter((i) => c[i] === 4)
        .map((i) => r.of[i]),
    );
    expect(regions.size).toBeGreaterThan(1);
  });
});

describe('what a settlement takes from its region', () => {
  const w = world(6000);
  const pile = all(w).find((i) => own(w, i) === EARTH && w.lat(i) < 0)!;
  w.graph.settlements.flags[pile] = SETTLEMENT_PILES;
  const wet = all(w).findLast((i) => own(w, i) === RAISED)!;
  w.graph.settlements.flags[wet] = SETTLEMENT_PILES;
  const packs = regionPacks(w.graph, w.biome, w.moisture);
  const { regions } = packs;
  const kit = (i: number) => regions.kit[regions.of[i]!]!;
  const at = (i: number) => w.graph.settlements.points.subarray(3 * i, 3 * i + 3);
  const apart = (a: number, b: number) =>
    RADIUS * Math.hypot(...[0, 1, 2].map((k) => at(a)[k]! - at(b)[k]!));

  it('is the region’s pack, made once a world', () => {
    expect(regionPacks(w.graph, w.biome, w.moisture)).toBe(packs);
    const many = [0, 0, 0];
    for (const i of all(w)) {
      if (i === pile) continue;
      expect(packs.of(i).pack ?? 'medieval-north').toBe(REGION_KITS[kit(i)]!.pack);
      many[kit(i)]!++;
    }
    expect(many[EARTH]).toBeGreaterThan(1000);
    expect(many[RAISED]).toBeGreaterThan(300);
  });

  it('is nothing for a village on piles but in the wet tropics', () => {
    expect(packs.of(pile)).toEqual({});
    expect(kit(wet)).toBe(RAISED);
    expect(packs.of(wet)).toEqual({ pack: 'raised-timber' });
  });

  it('waits for no kit: each is built', () => {
    expect(all(w).some((i) => packs.waits(i))).toBe(false);
  });

  it('is a share of the neighbors’ houses near a border, none 15 km inside', () => {
    let near = 0;
    for (let i = 0; i < count(w); i += 7) {
      if (i === pile) continue;
      const { guests } = packs.of(i);
      const others = all(w).filter(
        (k) => kit(k) !== kit(i) && w.graph.settlements.node[k] === w.graph.settlements.node[i],
      );
      // The border lies half the way to the nearest settlement over it.
      const d = 0.5 * Math.min(...others.map((k) => apart(i, k)));
      if (d >= BORDER.depth) {
        expect(guests).toBeUndefined();
        continue;
      }
      near++;
      // Of the kit over the border.
      const nearest = others.reduce((a, k) => (apart(i, k) < apart(i, a) ? k : a));
      expect(guests!.pack).toBe(REGION_KITS[kit(nearest)]!.pack);
      expect(guests!.share).toBeCloseTo(BORDER.share * (1 - d / BORDER.depth), 6);
      expect(Math.hypot(...guests!.toward!)).toBeCloseTo(1, 9);
      const { neighbor } = packs.inside(i);
      // Toward the neighbors: this world's border runs from west to east.
      const north = w.lat(neighbor) - w.lat(i);
      if (Math.abs(north) > 1) expect(Math.sign(guests!.toward![1])).toBe(Math.sign(north));
    }
    expect(near).toBeGreaterThan(5);
  });
});

describe('a people that names its pack', () => {
  const plain = world(6000, 11);
  const w = world(6000, 11);
  const s = w.graph.settlements;
  const before = regionPacks(plain.graph, plain.biome, plain.moisture);
  // The people with the most villages on a border of two kits.
  const mixed = Array.from({ length: 11 }, () => 0);
  for (const i of all(w)) if (before.of(i).guests) mixed[s.culture![i]!]!++;
  const people = mixed.indexOf(Math.max(...mixed));
  s.packs = mixed.map((_, c) => (c === people ? 'norse-longhouses' : null));
  const packs = regionPacks(w.graph, w.biome, w.moisture);
  const theirs = (i: number) => s.culture![i] === people;

  it('builds in it in every climate, and the regions stay as they were', () => {
    expect(packs.regions).toEqual(before.regions);
    let many = 0;
    for (const i of all(w)) {
      if (!theirs(i)) {
        expect(packs.of(i).pack).toBe(before.of(i).pack);
        continue;
      }
      expect(packs.of(i).pack).toBe('norse-longhouses');
      many++;
    }
    expect(many).toBeGreaterThan(300);
  });

  it('has no houses of its neighbors’, and they are as they were', () => {
    const own = { pack: 'norse-longhouses', people: 'norse-longhouses' };
    for (const i of all(w))
      expect(packs.of(i)).toEqual(
        // In a desert it says so, for the ground about its houses (WP-2.281).
        theirs(i) ? { ...own, desert: desertAt(w.biome(i)) } : before.of(i),
      );
    expect(all(w).some((i) => theirs(i) && packs.of(i).desert)).toBe(true);
    expect(all(w).filter((i) => theirs(i) && before.of(i).guests).length).toBeGreaterThan(5);
  });

  it('is known for its own in a village on piles too, whatever that is built with (D-1530)', () => {
    const i = all(w).find(theirs)!;
    const was = s.flags[i]!;
    s.flags[i] = was | SETTLEMENT_PILES;
    const { pack, ...rest } = packs.of(i);
    s.flags[i] = was;
    expect(rest).toEqual({ people: 'norse-longhouses' });
    expect(pack).not.toBe('norse-longhouses');
  });
});
