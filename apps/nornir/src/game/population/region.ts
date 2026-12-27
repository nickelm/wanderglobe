/**
 * The ground the population lives on: the cells of one region, their settlements, the ways between
 * them, whose they are and how dangerous. Plain data. `regionOf` takes it from a history and the
 * snapshot it was told on (D-1166); `syntheticRegion` makes a small one for tests.
 *
 * **A cell** is a district of the history, about 600 km². **The region** is the disc, on one
 * landmass, in which the second-largest side has the most people (`chooseCenter`): the rule finds a
 * well-peopled border and nothing about it is set per world.
 *
 * **Level bands** are a stand-in until the director lays them out (phase 4, D-034): each side has a
 * start, the town of its land that lies farthest by way from any other side's, and the cells rise
 * from level 1 to 50 in the order of their distance from it, each taking as many levels as its share
 * of the side's cells.
 */
import { CubeGrid, Vec3d } from '@nickelm/wanderglobe/core';
import { Chronicle, nameOf, plain, schoolsOf, settlementPlan } from '../../history';
import type { HistoryRecord, HistorySnapshot } from '../../history';
import { arc, exp } from '../../history/maths';
import { POPULATION } from './numbers';

export type Direction = readonly [number, number, number];
export type Stance = 'own' | 'allied' | 'friendly' | 'wary' | 'hostile';

export interface Hamlet {
  /** Number in the history record; −1 for the open country of a cell where nobody lives. */
  id: number;
  name: string;
  dir: Direction;
  people: number;
  /** Index into the region's cultures. */
  culture: number;
}

export interface Way {
  to: number;
  meters: number;
  road: boolean;
}

export interface Cell {
  /** The district in the history record. */
  id: number;
  dir: Direction;
  /** km². */
  area: number;
  /** Index into the region's sides, −1 for land of none of them. */
  side: number;
  people: number;
  /** The level its dangers suit, 1 to 50. */
  level: number;
  /** Touches the land of a side hostile to its own. */
  border: boolean;
  /** Factor on the lives lost here. */
  danger: number;
  /** Never empty. The largest first. */
  settlements: readonly Hamlet[];
  faith: string;
  ways: readonly Way[];
}

export interface Side {
  /** The faction in the history record. */
  id: number;
  name: string;
  /** The cell where its new adventurers set out. */
  start: number;
  people: number;
  /** Index into the region's schools: that of its patron shard. */
  patron: number;
  stances: readonly Stance[];
}

/** A school of magic, by the shard it comes from (P-030, section 2). */
export interface School {
  aspect: string;
  /** In each of the region's cells, 0..1. */
  strength: readonly number[];
}

export interface People {
  name: string;
  kind: string;
  /** Given names, with the sex of whoever bore them. */
  names: readonly { text: string; sex: 'f' | 'm' }[];
}

/** A deed of the history, still open to claims. */
export interface OldDeed {
  id: number;
  year: number;
  cell: number;
  side: number;
  levels: readonly [number, number];
  /** How many came back from it: only they can tell of it. */
  room: number;
  what: string;
}

export interface Region {
  seed: string;
  /** The last year of the history: the game begins with the next. */
  year: number;
  radius: number;
  center: Direction;
  cells: readonly Cell[];
  sides: readonly Side[];
  /** Every school of the world, felt here or not, in the order of its shards. */
  schools: readonly School[];
  cultures: readonly People[];
  deeds: readonly OldDeed[];
}

export const metersBetween = (a: Direction, b: Direction, radius: number): number =>
  arc(a[0], a[1], a[2], b[0], b[1], b[2], radius);

/** What a way costs: a road is worth its length, a path half as much again. */
export const wayCost = (w: Way): number => (w.road ? w.meters : 1.5 * w.meters);

/** Least cost from a set of cells to every other, and the cell before each on the way. */
export function waysFrom(
  cells: readonly Pick<Cell, 'ways'>[],
  from: readonly number[],
): { cost: Float64Array; before: Int32Array } {
  const cost = new Float64Array(cells.length).fill(Infinity);
  const before = new Int32Array(cells.length).fill(-1);
  const done = new Uint8Array(cells.length);
  for (const c of from) cost[c] = 0;
  for (;;) {
    let at = -1;
    for (let c = 0; c < cells.length; c++)
      if (!done[c] && cost[c] < Infinity && (at < 0 || cost[c] < cost[at])) at = c;
    if (at < 0) return { cost, before };
    done[at] = 1;
    for (const w of cells[at].ways) {
      const sum = cost[at] + wayCost(w);
      if (sum < cost[w.to]) {
        cost[w.to] = sum;
        before[w.to] = at;
      }
    }
  }
}

type Bare = Omit<Cell, 'level' | 'border' | 'danger'>;

/** Starts, levels, borders and danger, from who holds what. */
function finish(
  region: Omit<Region, 'cells' | 'sides'>,
  bare: readonly Bare[],
  sides: readonly Omit<Side, 'start'>[],
): Region {
  const D = POPULATION.danger;
  const starts = sides.map((_, k) => {
    const foreign = bare.flatMap((c, i) => (c.side >= 0 && c.side !== k ? [i] : []));
    const { cost } = waysFrom(bare, foreign);
    const largest = (c: Bare): number => c.settlements[0].people;
    // A town (D-067), or whatever comes nearest to one in a land that has none.
    const least = Math.min(
      1000,
      ...[Math.max(0, ...bare.map((c) => (c.side === k ? largest(c) : 0)))],
    );
    let best = -1;
    bare.forEach((c, i) => {
      if (c.side !== k || largest(c) < least) return;
      const far = cost[i] === Infinity ? -1 : cost[i];
      const most = best < 0 ? -2 : cost[best] === Infinity ? -1 : cost[best];
      if (far > most) best = i;
    });
    return best;
  });
  const costs = starts.map((s) => waysFrom(bare, [s]).cost);
  // A side's own land is ranked from its own start, land of nobody from the nearest.
  const whose = bare.map((c, i) =>
    c.side >= 0 ? c.side : costs.reduce((best, x, k) => (x[i] < costs[best][i] ? k : best), 0),
  );
  const level = new Array<number>(bare.length).fill(1);
  sides.forEach((_, k) => {
    const mine = bare.flatMap((_c, i) => (whose[i] === k ? [i] : []));
    mine.sort((a, b) => costs[k][a] - costs[k][b] || a - b);
    mine.forEach((i, rank) => {
      level[i] = Math.round(1 + (49 * rank) / Math.max(1, mine.length - 1));
    });
  });
  const cells = bare.map((c, i): Cell => {
    const border =
      c.side >= 0 &&
      c.ways.some((w) => {
        const other = bare[w.to].side;
        return other >= 0 && sides[c.side].stances[other] === 'hostile';
      });
    return { ...c, level: level[i], border, danger: border ? D.borderland : D.heartland };
  });
  return { ...region, cells, sides: sides.map((s, k) => ({ ...s, start: starts[k] })) };
}

/** Regions within `radius` of a center, over land, that hang together. */
function discOf(snapshot: Readonly<HistorySnapshot>, center: number, radius: number): number[] {
  const { regions: r, edges: e, source } = snapshot;
  const dirOf = (i: number): Direction => [r.dir[3 * i], r.dir[3 * i + 1], r.dir[3 * i + 2]];
  const here = dirOf(center);
  const inside = new Set<number>();
  for (let i = 0; i < r.count; i++)
    if (metersBetween(here, dirOf(i), source.radius) <= radius) inside.add(i);
  const beside = new Map<number, number[]>();
  for (let k = 0; k < e.count; k++) {
    if (!inside.has(e.a[k]) || !inside.has(e.b[k])) continue;
    beside.set(e.a[k], [...(beside.get(e.a[k]) ?? []), e.b[k]]);
    beside.set(e.b[k], [...(beside.get(e.b[k]) ?? []), e.a[k]]);
  }
  const found = new Set([center]);
  for (const i of found) for (const j of beside.get(i) ?? []) found.add(j);
  return [...found].sort((a, b) => a - b);
}

/** The region's middle: where the second side within the radius has the most people. */
export function chooseCenter(
  snapshot: Readonly<HistorySnapshot>,
  sideOf: Int16Array,
  people: Float64Array,
  radius: number,
): number {
  const { regions: r, source } = snapshot;
  // A chord is as good as an arc for a comparison, and costs no function of angles.
  const half = radius / source.radius / 2;
  const chord = 2 * (half - (half * half * half) / 6);
  let best = -1;
  let most = 0;
  const sides = Math.max(...sideOf) + 1;
  for (let c = 0; c < r.count; c++) {
    if (sideOf[c] < 0) continue;
    const sum = new Float64Array(sides);
    for (let i = 0; i < r.count; i++) {
      if (sideOf[i] < 0 || r.landmass[i] !== r.landmass[c]) continue;
      const x = r.dir[3 * i] - r.dir[3 * c];
      const y = r.dir[3 * i + 1] - r.dir[3 * c + 1];
      const z = r.dir[3 * i + 2] - r.dir[3 * c + 2];
      if (x * x + y * y + z * z <= chord * chord) sum[sideOf[i]] += people[i];
    }
    sum.sort();
    const second = sum[sides - 2];
    if (second > most) [best, most] = [c, second];
  }
  if (best < 0) throw new Error('population: no two sides share a landmass');
  return best;
}

/** Pairs of districts that a road still walked leads between. */
function roadsOf(
  record: HistoryRecord,
  snapshot: Readonly<HistorySnapshot>,
  legs: readonly (readonly number[])[],
): Set<number> {
  const grid = new CubeGrid(snapshot.grid.n);
  const at = new Vec3d();
  const n = record.regions.capacity.length;
  const out = new Set<number>();
  for (const leg of legs) {
    let last = -1;
    for (let k = 0; k + 2 < leg.length; k += 3) {
      const region =
        snapshot.grid.region[grid.cellOfDirection(at.set(leg[k], leg[k + 1], leg[k + 2]))];
      if (region < 0) continue;
      if (last >= 0 && last !== region)
        out.add(Math.min(last, region) * n + Math.max(last, region));
      last = region;
    }
  }
  return out;
}

export function regionOf(
  record: HistoryRecord,
  snapshot: Readonly<HistorySnapshot>,
  radius: number = POPULATION.region.radius,
): Region {
  const plan = settlementPlan(record, snapshot);
  const n = snapshot.regions.count;
  const factionOf = new Int16Array(n).fill(-1);
  for (const f of record.factions) for (const i of f.regions) factionOf[i] = f.id;
  const people = new Float64Array(n);
  for (const s of plan.settlements) people[record.settlements[s.id].region] += s.people;

  const center = chooseCenter(snapshot, factionOf, people, radius);
  const districts = discOf(snapshot, center, radius);
  const cellOf = new Map(districts.map((id, i) => [id, i]));

  // A side with less than a seventh of the people here has no start and no adventurers here.
  const peopleOf = (f: number): number =>
    districts.reduce((sum, i) => sum + (factionOf[i] === f ? people[i] : 0), 0);
  const all = districts.reduce((sum, i) => sum + (factionOf[i] >= 0 ? people[i] : 0), 0);
  const present = record.factions.filter((f) => peopleOf(f.id) >= POPULATION.region.least * all);
  const sideOf = new Map(present.map((f, k) => [f.id, k]));

  const cultures: People[] = [];
  const cultureIndex = new Map<number, number>();
  const given = new Map<number, People['names'][number][]>();
  for (const p of record.persons) {
    const list = given.get(p.culture) ?? [];
    if (list.length === 0) given.set(p.culture, list);
    const { text } = record.names[p.name];
    if (!list.some((x) => x.text === text)) list.push({ text, sex: p.sex });
  }
  /** The names of a people's own; those of the people it came from where it has left few. */
  const namesOf = (c: number): People['names'] => {
    const own = given.get(c) ?? [];
    const parent = record.cultures[c].parent;
    return own.length >= 80 || parent < 0 ? own : [...own, ...namesOf(parent)];
  };
  const culture = (c: number): number => {
    let k = cultureIndex.get(c);
    if (k === undefined) {
      k = cultures.length;
      cultureIndex.set(c, k);
      const names = namesOf(c);
      cultures.push({
        name: nameOf(record, `culture/${c}`),
        kind: record.cultures[c].people,
        names,
      });
    }
    return k;
  };

  const roads = roadsOf(
    record,
    snapshot,
    plan.roads.flatMap((r) => r.legs),
  );
  const ways = districts.map((): Way[] => []);
  const { edges } = snapshot;
  for (let k = 0; k < edges.count; k++) {
    const a = cellOf.get(edges.a[k]);
    const b = cellOf.get(edges.b[k]);
    if (a === undefined || b === undefined) continue;
    const road = roads.has(edges.a[k] * n + edges.b[k]);
    ways[a].push({ to: b, meters: edges.distance[k], road });
    ways[b].push({ to: a, meters: edges.distance[k], road });
  }
  const faith = new Int16Array(n).fill(-1);
  const log = record.regions.faith;
  for (let k = 0; k < log.region.length; k++) faith[log.region[k]] = log.value[k];
  const settlements = new Map<number, Hamlet[]>(districts.map((id) => [id, []]));
  for (const s of plan.settlements)
    settlements.get(record.settlements[s.id].region)?.push({
      id: s.id,
      name: s.name,
      dir: s.dir,
      people: s.people,
      culture: culture(s.culture),
    });
  const { dir, area } = snapshot.regions;
  const dirOf = (i: number): Direction => [dir[3 * i], dir[3 * i + 1], dir[3 * i + 2]];
  const cells = districts.map((id, i): Bare => {
    const here = settlements.get(id)!;
    return {
      id,
      dir: dirOf(id),
      area: area[id],
      side: sideOf.get(factionOf[id]) ?? -1,
      people: people[id],
      settlements:
        here.length > 0 ? here : [{ id: -1, name: '', dir: dirOf(id), people: 0, culture: 0 }],
      faith: faith[id] >= 0 ? nameOf(record, `faith/${faith[id]}`) : '',
      ways: ways[i].sort((a, b) => a.to - b.to),
    };
  });
  const sides = present.map((f) => ({
    id: f.id,
    name: nameOf(record, `faction/${f.id}`),
    people: peopleOf(f.id),
    patron: f.shard,
    stances: present.map((g): Stance =>
      g === f ? 'own' : (f.attitudes.find((a) => a.faction === g.id)?.stance ?? 'wary'),
    ),
  }));
  const deeds = new Chronicle(record).record.deeds.flatMap((d): OldDeed[] => {
    const cell = cellOf.get(d.region);
    const side = d.faction < 0 ? -1 : (sideOf.get(d.faction) ?? -2);
    const room = d.company - d.fallen - d.claimants.length;
    if (cell === undefined || side === -2 || room <= 0 || record.endYear - d.year > 60) return [];
    return [
      {
        id: d.id,
        year: d.year,
        cell,
        side,
        levels: d.levels,
        room,
        what: plain(record, d.what, d.year),
      },
    ];
  });
  return finish(
    {
      seed: snapshot.source.seed,
      year: record.endYear,
      radius: snapshot.source.radius,
      center: dirOf(center),
      schools: schoolsOf(record, snapshot).map((x, k) => ({
        aspect: record.shards[k].aspect,
        strength: districts.map((i) => x.strength[i]),
      })),
      cultures,
      deeds,
    },
    cells,
    sides,
  );
}

/**
 * A made-up strip of land for tests: `wide` × `high` cells some 25 km apart, the west one side's and
 * the east the other's, hostile to each other, with a road along the middle. The shard of fire lies at the
 * west end and that of ice at the east, each half the home of one; stone is far away.
 */
export function syntheticRegion(
  o: { wide?: number; high?: number; people?: number; seed?: string } = {},
): Region {
  const { wide = 8, high = 3, people = 1000, seed = 'synthetic' } = o;
  const radius = 500_000;
  const step = 25_000 / radius;
  const at = (x: number, y: number): Direction => {
    const l = Math.sqrt(1 + x * x + y * y);
    return [1 / l, y / l, x / l];
  };
  const dirs = Array.from({ length: wide * high }, (_, i) =>
    at(((i % wide) - (wide - 1) / 2) * step, (Math.floor(i / wide) - (high - 1) / 2) * step),
  );
  const cells = dirs.map((dir, i): Bare => {
    const x = i % wide;
    const y = Math.floor(i / wide);
    const near = [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ].filter(([a, b]) => a >= 0 && a < wide && b >= 0 && b < high);
    return {
      id: i,
      dir,
      area: 625,
      side: x < wide / 2 ? 0 : 1,
      people,
      settlements: [
        { id: 2 * i, name: `Town ${i}`, dir, people: 0.8 * people, culture: x < wide / 2 ? 0 : 1 },
        {
          id: 2 * i + 1,
          name: `Village ${i}`,
          dir: at((x - (wide - 1) / 2 + 0.2) * step, (y - (high - 1) / 2 + 0.2) * step),
          people: 0.2 * people,
          culture: x < wide / 2 ? 0 : 1,
        },
      ],
      faith: 'the Quiet Road',
      ways: near.map(([a, b]) => ({
        to: b * wide + a,
        meters: metersBetween(dir, dirs[b * wide + a], radius),
        road: b === y && y === Math.floor(high / 2),
      })),
    };
  });
  // From 1 to 0.8 over a home, and from its border on as the history has it (`schoolFields`).
  const fades = (x: number): number =>
    x < 0.5 ? 1 - 0.4 * x : 0.8 * exp(-((x - 0.5) * wide * 25) / 200);
  const land = (cells.length / 2) * people;
  const names = (words: string): People['names'] =>
    words.split(' ').map((text, i) => ({ text, sex: i % 2 ? 'm' : 'f' }));
  return finish(
    {
      seed,
      year: 3000,
      radius,
      center: at(0, 0),
      schools: [
        { aspect: 'fire', strength: cells.map((_, i) => fades((i % wide) / wide)) },
        { aspect: 'ice', strength: cells.map((_, i) => fades(1 - ((i % wide) + 1) / wide)) },
        { aspect: 'stone', strength: cells.map(() => 0.05) },
      ],
      cultures: [
        {
          name: 'Westra',
          kind: 'människor',
          names: names('Asa Bror Dagny Egil Frida Gorm Hild Ivar'),
        },
        { name: 'Ostra', kind: 'alver', names: names('Liv Kare Magna Njal Oda Rolf Saga Tor') },
      ],
      deeds: cells.map((_, i) => ({
        id: i,
        year: 2985 + (i % 15),
        cell: i,
        side: -1,
        levels: [5 + (i % 20), 13 + (i % 20)] as const,
        room: 1 + (i % 3),
        what: `held the ford at Town ${i}`,
      })),
    },
    cells,
    [
      { id: 0, name: 'the West', people: land, patron: 0, stances: ['own', 'hostile'] },
      { id: 1, name: 'the East', people: land, patron: 1, stances: ['hostile', 'own'] },
    ],
  );
}
