/**
 * The land as the historian finds it: what each region can carry, how far it is from its neighbors
 * on foot and by sea, what it is rich in, and which words are true of it. Everything here follows
 * from the snapshot and never changes during a run; what its peoples make of it is `workedLand.ts`,
 * which is where the stages ask for ways, capacity, harbors and goods.
 */
import type { ConceptId } from '../../naming/types';
import { clamp01, lerp, log, ramp } from '../maths';
import type { CaveKind, HistorySnapshot, PlaceKind } from '../snapshot/format';
import { CAVE_KINDS, PLACE_KINDS } from '../snapshot/format';
import { BIOMES, PROVINCES, ROCKS, PLACE_COAST, PLACE_PORT, PLACE_RIVER } from '../snapshot/tables';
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
  /** People a square kilometer of the best land feeds in its best state. */
  feeds: 6.5,
  /** Share of that which follows the engine's habitability of the ground; the rest follows the climate. */
  ground: 0.5,
  /** Cost of taking ship (km) and of a kilometer at sea against one on foot. */
  embark: 18,
  sea: 0.55,
} as const;

/** Where people live: over the ground, in halls inside a mountain, or in rooms under a bank or a low hill. */
export const DWELLINGS = ['above', 'hall', 'bank'] as const;
export type Dwelling = (typeof DWELLINGS)[number];

/** One way out of a region. */
export interface Way {
  to: number;
  /** Kilometers of easy walking it is worth. */
  cost: number;
  bySea: boolean;
  /** Index into the snapshot's edges, or crossings by sea; −1 for a way that a work opened. */
  edge: number;
  /** The work that opened it, −1 for the land's own. */
  work: number;
  /** The deep road it is, where it is one. */
  road?: number;
}

/** A place where a settlement can stand. */
export interface Site {
  /** Index into the snapshot's places. */
  place: number;
  dir: [number, number, number];
  region: number;
  /** How good the ground is, relative to the others of its region. */
  weight: number;
  port: boolean;
  river: boolean;
  coast: boolean;
  kind: PlaceKind;
  dwelling: Dwelling;
  /** The snapshot's cave that opens there, −1 for none. */
  cave: number;
}

/** A cave there may be, as the snapshot tells of it. */
export interface Cave {
  id: number;
  region: number;
  dir: [number, number, number];
  kind: CaveKind;
  rock: RockName;
  length: number;
  levels: number;
  overhead: number;
  water: number;
}

/** Ground over a cave from which a hall can be made of it, and not only a dwelling (m). */
const HALL_COVER = 180;

export class Land {
  readonly count: number;
  /** The ways nature left, and the people each region can carry in its best state without works. */
  readonly naturalWays: readonly (readonly Way[])[];
  readonly naturalCapacity: Float32Array;
  /** Sites of each region, the best first. */
  readonly sites: readonly (readonly Site[])[];
  private readonly sitesBy: Readonly<Record<Dwelling, readonly (readonly Site[])[]>>;
  readonly caves: readonly Cave[];
  /** Caves of each region, by index into `caves`. */
  readonly cavesIn: readonly (readonly number[])[];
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
    this.naturalWays = this.makeWays();
    this.naturalCapacity = this.makeCapacity();
    this.sites = this.makeSites();
    const by = (dwelling: Dwelling): Site[][] =>
      this.sites.map((list) => list.filter((s) => s.dwelling === dwelling));
    this.sitesBy = { above: by('above'), hall: by('hall'), bank: by('bank') };
    this.caves = this.makeCaves();
    const cavesIn: number[][] = Array.from({ length: this.count }, () => []);
    for (const c of this.caves) cavesIn[c.region]?.push(c.id);
    this.cavesIn = cavesIn;
    const features: number[][] = Array.from({ length: this.count }, () => []);
    s.features.forEach((f, i) => f.regions.forEach((q) => q >= 0 && features[q].push(i)));
    this.features = features;
    let sum = 0;
    let n = 0;
    for (const list of this.naturalWays)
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
      const cost =
        (e.distance[i] / 1000) * (1 + climb / 250 + Math.min(1.5, cold) + dry) +
        ramp(e.river[i], 20, 400) * 8;
      ways[a].push({ to: b, cost, bySea: false, edge: i, work: -1 });
      ways[b].push({ to: a, cost, bySea: false, edge: i, work: -1 });
    }
    for (let i = 0; i < c.count; i++) {
      const a = c.a[i];
      const b = c.b[i];
      const harbor = Math.max(0.2, (r.harbor[a] + r.harbor[b]) / 2);
      const cost =
        (c.distance[i] / 1000) * LAND_TUNING.sea + LAND_TUNING.embark * (1.6 - Math.min(1, harbor));
      ways[a].push({ to: b, cost, bySea: true, edge: i, work: -1 });
      ways[b].push({ to: a, cost, bySea: true, edge: i, work: -1 });
    }
    return ways;
  }

  private makeCapacity(): Float32Array {
    const r = this.s.regions;
    const land = new Float64Array(this.count);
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
      const { feeds, ground } = LAND_TUNING;
      land[i] = Math.round(
        feeds * r.area[i] * (y * (1 - ground) + 1.6 * r.habitability[i] * ground),
      );
    }
    return Float32Array.from(land);
  }

  private makeSites(): Site[][] {
    const { places: p } = this.s;
    const out: Site[][] = Array.from({ length: this.count }, () => []);
    for (let i = 0; i < p.count; i++) {
      const flags = p.flags[i];
      const kind = PLACE_KINDS[p.kind[i]];
      out[p.region[i]]?.push({
        place: i,
        dir: [p.dir[i * 3], p.dir[i * 3 + 1], p.dir[i * 3 + 2]],
        region: p.region[i],
        // A harbor or a ford draws people beyond what its fields would.
        weight: (0.1 + p.quality[i]) * (kind === 'harbor' ? 1.8 : kind === 'ford' ? 1.4 : 1),
        port: (flags & PLACE_PORT) !== 0,
        river: (flags & PLACE_RIVER) !== 0,
        coast: (flags & PLACE_COAST) !== 0,
        kind,
        dwelling:
          kind === 'mountain hall' || (kind === 'cave' && p.overhead[i] >= HALL_COVER)
            ? 'hall'
            : kind === 'low hill' || kind === 'cave'
              ? 'bank'
              : 'above',
        cave: p.cave[i],
      });
    }
    for (const list of out) list.sort((a, b) => b.weight - a.weight || a.place - b.place);
    return out;
  }

  private makeCaves(): Cave[] {
    const c = this.s.caves;
    return Array.from({ length: c.count }, (_, i) => ({
      id: i,
      region: c.region[i],
      dir: [c.dir[i * 3], c.dir[i * 3 + 1], c.dir[i * 3 + 2]],
      kind: CAVE_KINDS[c.kind[i]],
      rock: ROCKS[c.rock[i]],
      length: c.length[i],
      levels: c.levels[i],
      overhead: c.overhead[i],
      water: c.water[i],
    }));
  }

  /** Sites of a region where people can live so. */
  sitesOf(region: number, dwelling: Dwelling): readonly Site[] {
    return this.sitesBy[dwelling][region];
  }

  dir(region: number): [number, number, number] {
    const d = this.s.regions.dir;
    return [d[region * 3], d[region * 3 + 1], d[region * 3 + 2]];
  }

  /** Whether the ground is hard to take: high passes, steep slopes. */
  ruggedness(region: number): number {
    return ramp(this.s.regions.relief[region], 12, 90);
  }

  /** The habitability of a site's own ground, 0..1. */
  quality(site: Site): number {
    return this.s.places.quality[site.place];
  }

  /** How far down from a site's door people could dig (m). */
  deepOf(site: Site): number {
    return this.s.places.deep[site.place];
  }

  /** The rock beneath a site. */
  rockOf(site: Site): RockName {
    return ROCKS[this.s.places.bedrock[site.place]];
  }

  isDry(region: number): boolean {
    return DRY.has(this.biome[region]);
  }

  /** Goods a region is known for where it can carry so many people, the best first. */
  goodsAt(region: number, capacity: number): string[] {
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
    add('grain', capacity > 1500 && !this.isDry(region) ? 0.4 : 0);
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
      if (site.river) add(2.5, 'river', 'stream');
      if (site.kind === 'ford') add(4, 'ford');
      if (site.port) add(3, 'harbor', 'ship');
      if (site.coast) add(2, 'bay', 'coast', 'sea');
      if (site.kind === 'hilltop') add(3, 'hill', 'high', 'ridge', 'watch');
      if (site.kind === 'open ground') add(2, 'field', 'farm');
      if (site.dwelling === 'hall') add(3, 'hall', 'mountain', 'deep', 'gate', 'stone');
      if (site.dwelling === 'bank') add(3, 'hill', 'hidden', 'low');
      if (site.cave >= 0) add(4, 'cave');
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
