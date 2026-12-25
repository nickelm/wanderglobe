/**
 * The land as the historian sees it: what each region can carry, how far it is from its neighbors
 * on foot and by sea, what it is rich in, and which words are true of it. Everything here follows
 * from the snapshot and never changes during a run.
 */
import { MinHeap } from '@nickelm/wanderglobe/core';
import type { ConceptId } from '../../naming/types';
import { clamp01, lerp, log, ramp } from '../maths';
import type { HistorySnapshot } from '../snapshot/format';
import { OLD_SITE_KINDS } from '../snapshot/format';
import { BIOMES, PROVINCES, ROCKS, SITE_COAST, SITE_PORT, SITE_RIVER } from '../snapshot/tables';
import type { BiomeName, ProvinceName, RockName } from '../snapshot/tables';

export type Licensed = [concept: ConceptId, weight: number][];

/** People a square kilometer carries, relative to the best temperate forest clearing. */
const YIELD: Partial<Record<BiomeName, number>> = {
  'temperate forest': 1,
  'temperate grassland': 0.95,
  'temperate rainforest': 0.75,
  'tropical seasonal forest': 0.75,
  savanna: 0.6,
  shrubland: 0.6,
  'tropical rainforest': 0.45,
  'cloud forest': 0.4,
  wetland: 0.35,
  'moorland and heath': 0.35,
  mangrove: 0.3,
  taiga: 0.3,
  'alpine meadow': 0.15,
  'cold desert': 0.1,
  tundra: 0.06,
  'fog desert': 0.05,
  'hot desert': 0.04,
  'rocky desert': 0.03,
  'red rock desert': 0.03,
};
const DRY = new Set<BiomeName>([
  'cold desert',
  'hot desert',
  'rocky desert',
  'red rock desert',
  'fog desert',
]);

export const LAND_TUNING = {
  /** The land's best state carries this many times the people the engine settles today. */
  fullness: 1.3,
  /** Share of the capacity that follows the engine's settlements; the rest follows the land. */
  engineShare: 0.5,
  /** People a square kilometer of the best land carries where the engine settles nobody. */
  bare: 6,
  /** Cost of taking ship (km) and of a kilometer at sea against one on foot. */
  embark: 18,
  sea: 0.55,
} as const;

/** One way out of a region. */
export interface Way {
  to: number;
  /** Kilometers of easy walking it is worth. */
  cost: number;
  bySea: boolean;
  /** Index into the snapshot's edges, or crossings by sea. */
  edge: number;
}

/** A place where a settlement can stand. */
export interface Site {
  /** Index in the world graph, −1 for an old site. */
  engine: number;
  dir: [number, number, number];
  region: number;
  /** How many people it draws, relative to the others of its region. */
  weight: number;
  port: boolean;
  river: boolean;
  coast: boolean;
  /** One of `OLD_SITE_KINDS`, −1 for an engine site. */
  kind: number;
}

export class Land {
  readonly count: number;
  readonly ways: readonly (readonly Way[])[];
  /** People each region can carry in its best state. */
  readonly capacity: Float32Array;
  /** Sites of each region, the best first; old sites after the engine's. */
  readonly sites: readonly (readonly Site[])[];
  /** How many of them are the engine's. */
  readonly engineSites: Uint8Array;
  readonly biome: readonly BiomeName[];
  readonly stone: readonly RockName[];
  readonly province: readonly ProvinceName[];
  /** Features that touch each region, by index into the snapshot's. */
  readonly features: readonly (readonly number[])[];
  /** Distance to a corrupted or foreign place reads better in one unit: mean way between neighbors. */
  readonly step: number;

  constructor(readonly s: Readonly<HistorySnapshot>) {
    const r = s.regions;
    this.count = r.count;
    this.biome = Array.from(r.biome, (b) => BIOMES[b]);
    this.stone = Array.from(r.stone, (b) => ROCKS[b]);
    this.province = Array.from(r.province, (b) => PROVINCES[b]);
    this.ways = this.makeWays();
    this.capacity = this.makeCapacity();
    this.sites = this.makeSites();
    this.engineSites = Uint8Array.from(
      this.sites,
      (list) => list.filter((x) => x.engine >= 0).length,
    );
    const features: number[][] = Array.from({ length: this.count }, () => []);
    s.features.forEach((f, i) => f.regions.forEach((q) => q >= 0 && features[q].push(i)));
    this.features = features;
    let sum = 0;
    let n = 0;
    for (const list of this.ways)
      for (const w of list) if (!w.bySea) [sum, n] = [sum + w.cost, n + 1];
    this.step = n > 0 ? sum / n : 30;
  }

  private makeWays(): Way[][] {
    const { regions: r, edges: e, crossings: c } = this.s;
    const ways: Way[][] = Array.from({ length: r.count }, () => []);
    for (let i = 0; i < e.count; i++) {
      const a = e.a[i];
      const b = e.b[i];
      const climb = Math.max(0, e.pass[i] - Math.min(r.height[a], r.height[b]));
      const cold = Math.max(0, -5 - (r.temperature[a] + r.temperature[b]) / 2) / 25;
      const dry = (DRY.has(this.biome[a]) ? 0.3 : 0) + (DRY.has(this.biome[b]) ? 0.3 : 0);
      const road = e.road[i] === 2 ? 0.75 : e.road[i] === 1 ? 0.88 : 1;
      const cost =
        (e.distance[i] / 1000) * (1 + climb / 250 + Math.min(1.5, cold) + dry) * road +
        ramp(e.river[i], 20, 400) * 8;
      ways[a].push({ to: b, cost, bySea: false, edge: i });
      ways[b].push({ to: a, cost, bySea: false, edge: i });
    }
    for (let i = 0; i < c.count; i++) {
      const a = c.a[i];
      const b = c.b[i];
      const harbor = Math.max(0.2, (r.harbor[a] + r.harbor[b]) / 2);
      const cost =
        (c.distance[i] / 1000) * LAND_TUNING.sea + LAND_TUNING.embark * (1.6 - Math.min(1, harbor));
      ways[a].push({ to: b, cost, bySea: true, edge: i });
      ways[b].push({ to: a, cost, bySea: true, edge: i });
    }
    return ways;
  }

  private makeCapacity(): Float32Array {
    const r = this.s.regions;
    const land = new Float64Array(this.count);
    let sumLand = 0;
    let sumEngine = 0;
    for (let i = 0; i < this.count; i++) {
      const biome = this.biome[i];
      const water = clamp01(log(1 + r.river[i]) / log(300));
      const cover = ROCKS[r.cover[i]];
      let y = YIELD[biome] ?? 0;
      // A river makes a desert carry fields along its banks.
      if (DRY.has(biome)) y += 0.45 * water * water;
      else y *= 1 + 0.6 * water;
      y *= lerp(1, 0.25, ramp(r.relief[i], 20, 160));
      y *= cover === 'loess' || cover === 'alluvium' ? 1.3 : cover === 'dune sand' ? 0.55 : 1;
      if (this.province[i] === 'volcanic arc' || this.province[i] === 'hotspot') y *= 1.2;
      if (r.coast[i] > 0) y += 0.12 + 0.2 * r.harbor[i];
      y += 0.1 * Math.min(1, r.lake[i] * 4);
      if (biome === 'ice sheet') y = 0;
      land[i] = y * r.area[i];
      sumLand += land[i];
      sumEngine += r.people[i];
    }
    const total = sumEngine > 0 ? sumEngine * LAND_TUNING.fullness : sumLand * LAND_TUNING.bare;
    // Land nobody settles today, or that bears nothing, is told by the other of the two alone.
    const share = sumEngine <= 0 ? 0 : sumLand <= 0 ? 1 : LAND_TUNING.engineShare;
    return Float32Array.from(land, (x, i) =>
      Math.round(
        total *
          ((x / Math.max(1e-9, sumLand)) * (1 - share) +
            (r.people[i] / Math.max(1e-9, sumEngine)) * share),
      ),
    );
  }

  private makeSites(): Site[][] {
    const { sites, oldSites } = this.s;
    const out: Site[][] = Array.from({ length: this.count }, () => []);
    const dirOf = (a: Float32Array, i: number): [number, number, number] => [
      a[i * 3],
      a[i * 3 + 1],
      a[i * 3 + 2],
    ];
    for (let i = 0; i < sites.count; i++) {
      const flags = sites.flags[i];
      out[sites.region[i]]?.push({
        engine: i,
        dir: dirOf(sites.dir, i),
        region: sites.region[i],
        weight: sites.population[i],
        port: (flags & SITE_PORT) !== 0,
        river: (flags & SITE_RIVER) !== 0,
        coast: (flags & SITE_COAST) !== 0,
        kind: -1,
      });
    }
    for (const list of out) list.sort((a, b) => b.weight - a.weight || a.engine - b.engine);
    for (let i = 0; i < oldSites.count; i++) {
      const region = oldSites.region[i];
      const list = out[region];
      if (!list) continue;
      const kind = OLD_SITE_KINDS[oldSites.kind[i]];
      // As good as the region's middling villages: good enough to begin at, not to last.
      const others = list.filter((x) => x.engine >= 0);
      const middling = others[others.length >> 1]?.weight ?? 160;
      list.push({
        engine: -1,
        dir: dirOf(oldSites.dir, i),
        region,
        weight: Math.max(120, Math.min(900, middling)) * 0.9,
        port: false,
        river: kind === 'river bank',
        coast: kind === 'cove',
        kind: oldSites.kind[i],
      });
    }
    return out;
  }

  /**
   * Travel cost (km) from a set of regions, out to `limit`; Infinity beyond. `through` says which
   * regions may be crossed, `sea` how much a crossing costs against its own cost.
   */
  reach(
    from: Iterable<number>,
    limit = Infinity,
    through?: (region: number) => boolean,
    sea = 1,
    came?: Int32Array,
  ): Float64Array {
    const cost = new Float64Array(this.count).fill(Infinity);
    const done = new Uint8Array(this.count);
    const heap = new MinHeap();
    for (const f of from) {
      cost[f] = 0;
      heap.push(0, f);
    }
    came?.fill(-1);
    while (heap.size > 0) {
      const at = heap.pop();
      if (done[at]) continue;
      done[at] = 1;
      for (const w of this.ways[at]) {
        if (done[w.to] || (through && !through(w.to))) continue;
        const c = cost[at] + w.cost * (w.bySea ? sea : 1);
        if (c > limit || c >= cost[w.to]) continue;
        cost[w.to] = c;
        if (came) came[w.to] = at;
        heap.push(c, w.to);
      }
    }
    return cost;
  }

  /** The regions on the cheapest way from a to b, ends included; empty if there is none. */
  path(a: number, b: number, limit = Infinity, through?: (region: number) => boolean): number[] {
    const came = new Int32Array(this.count);
    const cost = this.reach([a], limit, through, 1, came);
    if (cost[b] === Infinity) return [];
    const out = [b];
    for (let at = b; at !== a;) out.push((at = came[at]));
    return out.reverse();
  }

  dir(region: number): [number, number, number] {
    const d = this.s.regions.dir;
    return [d[region * 3], d[region * 3 + 1], d[region * 3 + 2]];
  }

  /** Whether the ground is hard to take: high passes, steep slopes. */
  ruggedness(region: number): number {
    return ramp(this.s.regions.relief[region], 12, 90);
  }

  isDry(region: number): boolean {
    return DRY.has(this.biome[region]);
  }

  /** Goods the region is known for, the best first. */
  goods(region: number): readonly string[] {
    return (this.goodsOf[region] ??= this.findGoods(region));
  }
  private readonly goodsOf: (readonly string[])[] = [];

  private findGoods(region: number): string[] {
    const r = this.s.regions;
    const biome = this.biome[region];
    const out: [string, number][] = [];
    const add = (good: string, w: number): void => void (w > 0.15 && out.push([good, w]));
    add('salt', r.salt[region]);
    add('ore', r.ore[region]);
    add('marble', this.stone[region] === 'marble' ? 0.7 : 0);
    add('timber', r.forest[region] > 0.5 && biome !== 'taiga' ? r.forest[region] * 0.6 : 0);
    add('furs', biome === 'taiga' || biome === 'tundra' ? 0.5 : 0);
    add('fish', r.coast[region] > 0.3 ? 0.35 : 0);
    add('amber', biome === 'taiga' && r.coast[region] > 0.4 ? 0.75 : 0);
    add('horses', biome === 'temperate grassland' || biome === 'savanna' ? 0.45 : 0);
    add('grain', this.capacity[region] > 1500 && !this.isDry(region) ? 0.4 : 0);
    add('spice', biome === 'tropical rainforest' || biome === 'cloud forest' ? 0.5 : 0);
    add('wool', biome === 'moorland and heath' || biome === 'alpine meadow' ? 0.5 : 0);
    add('dates', this.isDry(region) && r.river[region] > 5 ? 0.4 : 0);
    return out.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map((x) => x[0]);
  }

  /** The words that are true of a region, and of a site in it, for the naming system. */
  concepts(region: number, site?: Site): Licensed {
    const r = this.s.regions;
    const out: Licensed = [];
    const add = (w: number, ...ids: ConceptId[]): void => {
      if (w > 0) for (const id of ids) out.push([id, w]);
    };
    const t = r.temperature[region];
    const has = (id: ConceptId): boolean => out.some((x) => x[0] === id);
    if (site) {
      if (site.river || (site.engine < 0 && site.kind === 1)) add(3, 'river', 'ford', 'stream');
      if (site.port) add(3, 'harbor', 'ship');
      if (site.coast || site.kind === 2) add(2, 'bay', 'coast', 'sea');
      if (site.kind === 0) add(3, 'hill', 'high', 'ridge', 'watch');
      if (site.kind === 3) add(2, 'field', 'farm');
    } else {
      if (r.river[region] > 3) add(2, 'river');
      if (r.coast[region] > 0.2) add(2, 'coast', 'sea');
    }
    add(1, 'home', 'village', 'hall', 'farm', 'land', 'people');
    if (r.lake[region] > 0.05) add(2.5, 'lake');
    if (r.relief[region] > 60) add(2, 'mountain', 'valley', 'pass', 'steep', 'cliff', 'high');
    else if (r.relief[region] > 18) add(1.5, 'hill', 'ridge', 'valley');
    else add(0.8, 'low', 'broad', 'plain');
    if (r.forest[region] > 0.4) add(2, 'forest', 'grove');
    else if (r.forest[region] > 0.1) add(1, 'grove');
    if (t < -2) add(1.5, 'cold', 'winter', 'snow', 'frost', 'ice');
    else if (t < 6) add(1, 'cold', 'winter', 'snow');
    else if (t > 20) add(1, 'warm', 'sun', 'summer');
    if (r.moisture[region] < 0.2) add(1.2, 'dry', 'dust');
    if (r.moisture[region] > 0.8) add(1, 'wet', 'rain', 'misty', 'green');
    if (r.salt[region] > 0.2) add(3, 'salt', 'white');
    if (r.ore[region] > 0.4) add(2.5, 'iron', 'mine', 'silver');
    if (r.coast[region] > 0.4) add(1, 'windy', 'cape');
    const stone = this.stone[region];
    if (stone === 'granite' || stone === 'gneiss') add(1, 'granite', 'stone', 'gray');
    else if (stone === 'slate' || stone === 'schist') add(1, 'slate', 'stone', 'gray');
    else if (stone === 'marble') add(2, 'marble', 'white', 'stone');
    else if (stone === 'sandstone' || stone === 'conglomerate') add(1, 'sandstone', 'red', 'stone');
    else if (stone === 'limestone' || stone === 'dolomite') add(1, 'limestone', 'white', 'cave');
    else if (stone === 'basalt' || stone === 'tuff') add(1.3, 'basalt', 'black', 'stone', 'ash');
    else if (stone === 'shale') add(0.8, 'clay', 'dark');
    if (this.province[region] === 'volcanic arc' || this.province[region] === 'hotspot')
      add(1.5, 'volcano', 'fire', 'ash');
    const cover = ROCKS[r.cover[region]];
    if (cover === 'dune sand') add(1.5, 'dune', 'sand', 'golden');
    if (cover === 'loess') add(1, 'golden', 'clay');
    switch (this.biome[region]) {
      case 'taiga':
        add(1.4, 'pine', 'birch', 'bear', 'wolf', 'raven', 'moss');
        break;
      case 'tundra':
      case 'ice sheet':
        add(1.4, 'moss', 'wolf', 'swan', 'hare', 'lonely');
        break;
      case 'temperate forest':
      case 'temperate rainforest':
        add(1.3, 'oak', 'fern', 'boar', 'stag', 'fox', 'yew');
        break;
      case 'temperate grassland':
        add(1.4, 'steppe', 'meadow', 'horse', 'hawk', 'barley', 'hare');
        break;
      case 'moorland and heath':
        add(1.8, 'heath', 'heather', 'bee', 'honey');
        break;
      case 'wetland':
      case 'mangrove':
        add(1.8, 'marsh', 'reed', 'heron', 'crane', 'otter');
        break;
      case 'savanna':
        add(1.4, 'lion', 'plain', 'eagle', 'ox');
        break;
      case 'shrubland':
        add(1.4, 'goat', 'thorn', 'wine', 'bee', 'cedar');
        break;
      case 'tropical seasonal forest':
      case 'tropical rainforest':
      case 'cloud forest':
        add(1.4, 'jungle', 'serpent', 'palm', 'green', 'bloom');
        break;
      case 'alpine meadow':
        add(1.6, 'meadow', 'goat', 'eagle', 'high');
        break;
      case 'hot desert':
      case 'rocky desert':
      case 'red rock desert':
      case 'fog desert':
      case 'cold desert':
        add(1.4, 'desert', 'lonely', 'serpent', 'thorn');
        if (r.river[region] > 2) add(1.5, 'oasis', 'palm');
        break;
    }
    if (r.coast[region] > 0.3 && t < 12) add(1, 'seal', 'whale', 'salmon');
    // One entry a concept, the weights together.
    const sum = new Map<ConceptId, number>();
    for (const [id, w] of out) sum.set(id, (sum.get(id) ?? 0) + w);
    if (!has('stone')) sum.set('stone', 0.4);
    return [...sum];
  }
}
