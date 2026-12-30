/**
 * The world as its peoples have made it, given to the graph builder (P-059): the coarse pass in
 * two halves, and settlements, roads, cultures and names that stand as they were given. That a
 * world to which nothing is given keeps its bytes, `contract.test.ts` holds.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { coarseGraph, coarseLand } from '../src/world/coarsePass';
import type { PhysicalWorld } from '../src/world/coarsePass';
import { buildWorld } from '../src/world/worldBuild';
import { NO_STYLE } from '../src/world/graph/given';
import type { WorldGiven } from '../src/world/graph/given';
import { FeatureKind, hamletStart, roadStart, SETTLEMENT_PILES } from '../src/world/graph/graph';
import type { WorldGraph } from '../src/world/graph/graph';
import { nameZones } from '../src/world/names/country';
import { Biome } from '../src/world/biomes';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { regionPacks } from '../src/world/settlements/regionPacks';
import { settlementStyles } from '../src/world/settlements/styles';
import { Style } from '../src/world/settlements/types';
import type { ZoneRecord } from '../src/world/zones';
import { graphFingerprint } from './helpers/syntheticWorld';

const params = { ...DEFAULT_PLANET_PARAMS, seed: 1983 };
const digest = (g: WorldGraph) => createHash('sha256').update(graphFingerprint(g)).digest('hex');

/** Some 200 places on good land, a third of them small, in two cultures, with roads and names. */
function madeUp(land: PhysicalWorld): WorldGiven {
  const { habitability } = land.graph;
  const { centers } = start.ground.ctx.grid;
  const wet = (c: number) => start.ground.ctx.lakeDepth[c]! > 0;
  const cells: number[] = [];
  for (let c = 0; c < habitability.length && cells.length < 200; c += 61)
    if (habitability[c]! > 90 && !wet(c)) cells.push(c);
  const points = Float64Array.from(cells.flatMap((c) => [...centers.subarray(c * 3, c * 3 + 3)]));
  const node = start.ground.nodes.nodeOfLandmass;
  const label = start.ground.ctx.labels.label;
  // Roads between near neighbors of one landmass, over a point between them.
  const links: Float64Array[] = [];
  for (let i = 1; i < cells.length && links.length < 20; i++) {
    const [a, b] = [cells[i - 1]!, cells[i]!];
    if (label[a] !== label[b] || node[label[a]!]! < 0) continue;
    const [p, q] = [points.slice(i * 3 - 3, i * 3), points.slice(i * 3, i * 3 + 3)];
    if (p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]! < Math.cos(0.12)) continue;
    links.push(Float64Array.from([...p, ...q]));
  }
  return {
    settlements: {
      points,
      population: Float32Array.from(cells, (_, i) => (i % 3 === 0 ? 40 + i : 150 + i * 60)),
      names: cells.map((_, i) => (i % 10 === 9 ? '' : `Given ${i}`)),
      culture: Int16Array.from(cells, (_, i) => (i % 4 === 3 ? -1 : i % 2)),
    },
    cultures: [
      { style: 'nordic', names: ['Nook', 'Given 1', 'Dell'], country: ['Reach', 'Fold', 'Verge'] },
      { style: 'arid', country: Array.from({ length: 400 }, (_, i) => `Kast${i}x`) },
    ],
    links,
    featureNames: [undefined, 'the Made-up Sea'],
  };
}

const start = coarseLand(params);
const bare = structuredClone(start.land);
const given = madeUp(start.land);
const { graph } = coarseGraph(start, given);
const s = graph.settlements;
const made = given.settlements!;
const count = made.population.length;

describe('the land half', () => {
  it('is plain data with no trace of people: no settlement, no road, no name', () => {
    expect(Object.keys(bare.graph).sort()).toEqual([
      'crossings',
      'features',
      'habitability',
      'lanes',
      'nodeDistance',
      'nodes',
      'radius',
      'resolution',
      'saltFlats',
      'straits',
      'wonders',
    ]);
    expect(bare.graph.features.names.every((name) => name === '')).toBe(true);
  });
});

describe('a given world', () => {
  it('keeps every settlement: its cell, its people, its name', () => {
    const { grid } = start.ground.ctx;
    const seen = new Set<number>();
    s.given!.forEach((k, i) => {
      if (k < 0) return;
      seen.add(k);
      expect(s.population[i]).toBe(made.population[k]);
      expect(s.points[i * 3]).toBe(grid.centers[s.cells[i]! * 3]);
      expect(s.points[i * 3]).toBeCloseTo(made.points[k * 3]!, 12);
      if (made.names![k]) expect(s.names[i]).toBe(made.names![k]);
      else expect(s.names[i]).not.toBe('');
    });
    expect(seen.size).toBe(count);
  });

  it('adds hamlets round them and nothing larger within reach, by population still', () => {
    for (let i = 1; i < s.cells.length; i++)
      expect(s.population[i]!).toBeLessThanOrEqual(s.population[i - 1]!);
    const added = s.given!.filter((k) => k < 0).length;
    expect(added).toBeGreaterThan(count);
    // The villages it adds itself stay small and off the roads.
    for (let i = 0; i < roadStart(s); i++) expect(s.given![i]).toBeGreaterThanOrEqual(0);
    // Every added hamlet has a larger place in reach (12 km and the cells' own size), and no added
    // village a given one: only where there was none did the hamlet become a village.
    const near = (i: number, js: number[]) =>
      js.some((j) => {
        const [a, b] = [i, j].map((k) => new Vec3d(...s.points.subarray(k * 3, k * 3 + 3)));
        return a!.dot(b!) > Math.cos(20e3 / params.radius);
      });
    const large = [...s.cells.keys()].filter((i) => s.population[i]! >= 100);
    const own = large.filter((i) => s.given![i]! >= 0);
    const hamlets = [...s.cells.keys()].filter((i) => s.population[i]! < 100 && s.given![i]! < 0);
    expect(hamlets.filter((i) => !near(i, large))).toEqual([]);
    const close = (i: number) =>
      own.some((j) => {
        const [a, b] = [i, j].map((k) => new Vec3d(...s.points.subarray(k * 3, k * 3 + 3)));
        return a!.dot(b!) > Math.cos(5e3 / params.radius);
      });
    expect(large.filter((i) => s.given![i]! < 0 && close(i))).toEqual([]);
    // A given place under 100 people is a hamlet and still itself.
    expect(s.given!.subarray(hamletStart(s)).some((k) => k >= 0)).toBe(true);
  });

  it('lays the given roads, also between places too small for one', () => {
    const ends = new Set<number>();
    const { offsets, cells, count: lines } = graph.roads;
    for (let k = 0; k < lines; k++) {
      ends.add(cells[offsets[k]!]!);
      ends.add(cells[offsets[k + 1]! - 1]!);
    }
    const { grid } = start.ground.ctx;
    let small = 0;
    expect(given.links!.length).toBeGreaterThan(5);
    for (const points of given.links!)
      for (const o of [0, 3]) {
        const c = grid.cellOfDirection(new Vec3d(points[o]!, points[o + 1]!, points[o + 2]!));
        expect(ends.has(c)).toBe(true);
        if (s.population[s.cells.indexOf(c)]! < 650) small++;
      }
    expect(small).toBeGreaterThan(0);
  });

  it('builds as each culture builds, hamlets as the nearest given place', () => {
    // Each where its climate permits it, and the nordic otherwise in the desert.
    const styles = settlementStyles(graph, () => Biome.Tundra);
    const dry = settlementStyles(graph, () => Biome.HotDesert);
    const seen = new Set<number>();
    s.culture!.forEach((c, i) => {
      expect(s.style![i]).toBe([Style.Nordic, Style.Arid][c] ?? NO_STYLE);
      if (c === 0) expect(styles[i]).toBe(Style.Nordic);
      if (c === 0) expect(dry[i]).not.toBe(Style.Nordic);
      if (c === 1) expect(dry[i]).toBe(Style.Arid);
      if (s.given![i]! >= 0) expect(c).toBe(made.culture![s.given![i]!]);
      else seen.add(c);
    });
    expect([...seen].sort()).toEqual([-1, 0, 1]);
  });

  it('carries the pack a culture names to its settlements, and no trace where none names one', () => {
    expect('packs' in s).toBe(false);
    const cultures = [{ ...given.cultures![0]!, pack: 'norse-longhouses' }, given.cultures![1]!];
    const norse = coarseGraph(start, { ...given, cultures }).graph;
    expect(norse.settlements.packs).toEqual(['norse-longhouses', null]);
    // Nothing else of the world moves.
    const { packs: _packs, ...rest } = norse.settlements;
    expect(digest({ ...norse, settlements: rest })).toBe(digest(graph));
    // Each settlement's plan is grown in it, the hamlets' of that people too.
    const packs = regionPacks(
      norse,
      () => Biome.TemperateForest,
      () => 0.5,
    );
    let own = 0;
    for (let i = 0; i < s.cells.length; i++) {
      if (s.flags[i]! & SETTLEMENT_PILES) continue;
      const theirs = s.culture![i] === 0;
      expect(packs.of(i).pack === 'norse-longhouses').toBe(theirs);
      if (theirs && s.given![i]! < 0) own++;
    }
    expect(own).toBeGreaterThan(0);
  });

  it("names hamlets from the culture's list, again from its start when it runs out", () => {
    const nordic = s.names.filter((_, i) => s.given![i]! < 0 && s.culture![i] === 0);
    expect(new Set(nordic)).toEqual(new Set(['Nook', 'Dell']));
    expect(nordic.slice(0, 2)).toEqual(['Nook', 'Dell']);
  });

  it('passes by a waypoint in the water, and joins a road between hamlets to the others', () => {
    const { grid, lakeDepth, labels } = start.ground.ctx;
    const lake = lakeDepth.findIndex((d, c) => d > 0 && labels.label[c]! >= 0);
    const dir = (c: number) => [...grid.centers.subarray(c * 3, c * 3 + 3)];
    const ways = new Float64Array(6);
    // The line's own legs reach the lake's middle from either side of one given road.
    const [a, b] = [given.links![0]!.slice(0, 3), given.links![0]!.slice(3, 6)];
    ways.set([...a, ...b]);
    const through = { ...given, links: [Float64Array.from([...a, ...dir(lake), ...b])] };
    const plain = { ...given, links: [ways] };
    expect(digest(coarseGraph(start, through).graph)).toBe(digest(coarseGraph(start, plain).graph));

    // Which cells hang together by road, from any world's roads.
    const { offsets, cells, count: lines } = graph.roads;
    const parent = new Map<number, number>();
    const find = (x: number): number => (parent.get(x) === x ? x : find(parent.get(x)!));
    for (let k = 0; k < lines; k++)
      for (let i = offsets[k]!; i < offsets[k + 1]!; i++) {
        if (!parent.has(cells[i]!)) parent.set(cells[i]!, cells[i]!);
        if (i > offsets[k]!) parent.set(find(cells[i]!), find(cells[i - 1]!));
      }
    const main = new Set(
      [...s.cells.subarray(0, 5)].filter((c) => parent.has(c)).map((c) => find(c)),
    );
    const chord = (x: number, y: number) =>
      [0, 1, 2].reduce((d, k) => d + grid.centers[x * 3 + k]! * grid.centers[y * 3 + k]!, 0);
    let joined = 0;
    for (const points of given.links!) {
      const c = grid.cellOfDirection(new Vec3d(points[0]!, points[1]!, points[2]!));
      if (main.has(find(c))) joined++;
      // Off the network only where it is far off or over water.
      else
        for (const x of parent.keys())
          if (main.has(find(x)) && labels.label[x] === labels.label[c])
            expect(chord(x, c)).toBeLessThan(Math.cos(30e3 / params.radius));
    }
    expect(joined).toBeGreaterThan(5);
  });

  it('names the features it was given names for', () => {
    expect(graph.features.names[1]).toBe('the Made-up Sea');
    expect(
      graph.features.names.filter((_, i) => graph.features.kind[i] !== FeatureKind.Wonder),
    ).not.toContain('');
  });

  it('calls after the country what no one named, each name once, and the zones too', () => {
    const { names } = graph.features;
    const own = names.filter((n) => /Kast\d+x/.test(n));
    expect(own.length).toBeGreaterThan(10);
    expect(new Set(own.map((n) => /Kast\d+x/.exec(n)![0])).size).toBe(own.length);
    const zone = (id: number, name: string, k: number) =>
      ({ id, name, area: 10 - id, anchor: [...made.points.slice(k * 3, k * 3 + 3)] }) as ZoneRecord;
    // Two zones in the culture that has three names, or fewer left, one where no one has names.
    const zones = [
      zone(0, 'the Old Moors', 1),
      zone(1, 'the Older Fens', 5),
      zone(2, 'the Ur Fells', 3),
    ];
    nameZones(zones, graph, given);
    expect(zones[0]!.name).toMatch(/^the Kast\d+x Moors$/);
    expect(zones[1]!.name).toMatch(/^the Kast\d+x Fens$/);
    expect(zones[1]!.name.slice(4, 10)).not.toBe(zones[0]!.name.slice(4, 10));
    expect(names.join()).not.toContain(zones[0]!.name.split(' ')[1]);
    expect(zones[2]!.name).toBe('the Ur Fells');
  });

  it('is the same graph from the same gift, also by way of buildWorld and a clone', () => {
    for (const again of [structuredClone(given), () => given])
      expect(digest(buildWorld(params, { given: again }).graph)).toBe(digest(graph));
  });

  it('leaves the names of the engine where its cultures have none to give, and says none twice', () => {
    const bareNames = coarseGraph(start).graph.features.names;
    const styled = {
      ...given,
      cultures: [{ style: 'nordic' as const }, {}],
      featureNames: undefined,
    };
    expect(coarseGraph(start, styled).graph.features.names).toEqual(bareNames);
    const twice = coarseGraph(start, { featureNames: [undefined, undefined, bareNames[0]] }).graph;
    expect(twice.features.names[2]).toBe(bareNames[0]);
    expect(twice.features.names[0]).not.toBe(bareNames[0]);
    expect(twice.features.names.slice(3)).toEqual(bareNames.slice(3));
  });

  it('refuses what cannot stand, and says which', () => {
    const { grid, labels } = start.ground.ctx;
    const with_ = (change: Partial<WorldGiven['settlements'] & object>): WorldGiven => ({
      ...given,
      settlements: { ...made, ...change },
    });
    const at = (cell: number) => {
      const points = made.points.slice();
      points.set(grid.centers.subarray(cell * 3, cell * 3 + 3), 3);
      return points;
    };
    const refused = (g: WorldGiven) => () => coarseGraph(start, g);
    const sea = labels.label.findIndex((l) => l < 0);
    expect(refused(with_({ points: at(sea) }))).toThrow('settlement 1 (Given 1) stands in the sea');
    const first = grid.cellOfDirection(new Vec3d(...made.points.subarray(0, 3)));
    expect(refused(with_({ points: at(first) }))).toThrow('shares its cell with settlement 0');
    expect(refused(with_({ population: new Float32Array(3) }))).toThrow('3 entries of population');
    expect(refused(with_({ population: made.population.map(() => 0) }))).toThrow('has 0 people');
    expect(refused(with_({ culture: made.culture!.map(() => 7) }))).toThrow('unknown culture 7');
    expect(refused({ links: [Float64Array.from([1, 0, 0, 2, 0, 0])] })).toThrow('link 0, point 1');
    expect(refused({ featureNames: ['A', 'A'] })).toThrow('share a name');
    const packs = (pack: string) => ({ ...given, cultures: [given.cultures![0]!, { pack }] });
    expect(refused(packs('longhouses'))).toThrow(
      "culture 1 builds in the unknown pack 'longhouses'; there are medieval-north,",
    );
    expect(refused(packs('toString'))).toThrow('unknown pack');
  });
});
