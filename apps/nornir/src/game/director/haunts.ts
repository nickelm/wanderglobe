/**
 * Who camps where (P-089, WP-3.22). The land is cut into squares of some 600 m, and most have a group of
 * foes: a pack where wolves live, robbers of the race that lives there or of the tribe no realm rules, the
 * dead in a ruin. Along the three ways they are set at a steady pace, in sight of the road, so that nobody
 * runs long through empty land. The area a place lies in says of which level they are (D-1238). Nothing is kept: a square
 * is asked for when a hero comes near, and the same seed always answers the same.
 */
import { Biome } from '@nickelm/wanderglobe/query';
import { NO_ZONE } from '@nickelm/wanderglobe/contract';
import { rng, Vec3d } from '@nickelm/wanderglobe/core';
import type { Rng } from '@nickelm/wanderglobe/core';
import { NO_HOME } from '../../history/homes';
import type { Triple } from '../../history/homes';
import { kindsOf, PEOPLES } from '../../history/record/kinds';
import type { PeopleKind } from '../../history/record/kinds';
import type { FoeKindId } from '../foes';
import type { BeastId, Temper } from '../wolves';
import type { AreaIndex } from './areas';
import { cellCenter } from './cells';
import { Near, span } from './near';
import { along, HAUNTS, LEVELS } from './numbers';
import type { WayLine } from './drawn';
import type { DirectorWorld, LevelMap } from './types';
import { cellAt, pointAt } from './way';

/** What a group lives by. */
export type HauntBy = 'den' | 'camp' | 'fields' | 'ruin' | 'pasture';

export interface Haunt {
  /** The same in every visit: what its looks are drawn from. */
  id: string;
  /** Where it is looked for; the ground there may put it a little aside. */
  dir: Triple;
  by: HauntBy;
  /** The place of the past it lives in, an index into `DirectorWorld.sights`. */
  sight?: number;
  kind: FoeKindId | BeastId;
  /** The people of its bodies (`PEOPLES` of the characters), where the kind is of one. */
  people?: string;
  /** Under a jättevarg, the vargar it leads. */
  count: number;
  level: number;
  /** Whether it is more than a hero alone should take on at its level. */
  hard: boolean;
  /** The tribe it is of, an index into `Homes.tribes`. */
  tribe?: number;
  /** Whom it attacks unasked, in place of its kind's own temper. */
  temper?: Temper;
  /** How far (m) it wanders from its place, in place of its kind's own. */
  range?: number;
  /** One that roams: its place goes round these, at a pace (m/s). `dir` is the first. */
  beat?: Beat;
  /** When it is back once beaten (s), and how far off (m) the hero must be, in place of `WAKE`'s. */
  again?: number;
  unseen?: number;
}

export interface Beat {
  points: readonly Triple[];
  pace: number;
}

/** On which of the bodies there are a race goes; those that wait for their own go as humans. */
const BODY: Readonly<Record<PeopleKind, string>> = {
  humans: 'human',
  dvärgar: 'dvarg',
  kobolds: 'vatte',
  trolls: 'troll',
  frostalver: 'alv',
  firbolgs: 'firbolg',
  elves: 'human',
  lurikeen: 'human',
  highlanders: 'human',
  avalonians: 'human',
  inconnu: 'human',
};

/**
 * Where vargar live, and how readily they are met there beside robbers. Warm and dry lands have some, as
 * the earth's have; rain forest and mangrove none, and wait for beasts of their own (P-055).
 */
const WOLVES: Readonly<Record<number, number>> = {
  [Biome.Tundra]: 0.75,
  [Biome.Taiga]: 0.7,
  [Biome.TemperateGrassland]: 0.55,
  [Biome.TemperateForest]: 0.6,
  [Biome.TemperateRainforest]: 0.55,
  [Biome.ColdDesert]: 0.5,
  [Biome.Shrubland]: 0.45,
  [Biome.Alpine]: 0.7,
  [Biome.Moorland]: 0.55,
  [Biome.Wetland]: 0.35,
  [Biome.Savanna]: 0.4,
  [Biome.HotDesert]: 0.25,
  [Biome.RockyDesert]: 0.35,
  [Biome.RedRockDesert]: 0.35,
  [Biome.FogDesert]: 0.25,
  [Biome.TropicalSeasonalForest]: 0.35,
  [Biome.CloudForest]: 0.3,
};
/** And where a jättevarg does: dark forest and tundra (P-054). */
const GREAT = new Set<number>([Biome.Tundra, Biome.Taiga, Biome.TemperateRainforest]);
/** The places of the past the dead and the robbers live in. */
const OLD = new Set(['ruin', 'tomb', 'battlefield', 'villa']);

const pick = <T>(r: Rng, of: readonly T[]): T => of[r.int(of.length)]!;

export class Haunts {
  /** Squares per face edge. */
  readonly n: number;
  private readonly kept = new Map<number, Haunt | null>();
  private readonly houses: Near;
  private readonly reach: number[] = [];
  private readonly widest: number;
  private readonly old: Near;
  private readonly olds: number[] = [];
  /** The groups beside the ways, and the ways themselves, whose neighborhood is theirs. */
  private readonly roadside: Near;
  private readonly beside: Haunt[] = [];
  private readonly roads: Near;
  private readonly zoneN: number;
  private readonly rolls: Rng;
  private readonly at = new Vec3d();

  constructor(
    private readonly world: Pick<
      DirectorWorld,
      'seed' | 'radius' | 'graph' | 'zones' | 'homes' | 'sights'
    >,
    private readonly map: LevelMap,
    private readonly index: Pick<AreaIndex, 'at'>,
    /** The ways as their roads are drawn, where the host knows them; the graph's lines otherwise. */
    lines: readonly WayLine[] = map.ways,
  ) {
    const { seed, radius, graph, zones, sights } = world;
    this.rolls = rng(seed, 'nornir-haunts');
    this.n = Math.round((radius * Math.PI) / 2 / HAUNTS.every);
    this.zoneN = Math.round(Math.sqrt(zones.zone.length / 6));
    const { points, population } = graph.settlements;
    this.houses = new Near(1_500, radius);
    let widest = 0;
    for (let i = 0; i < population.length; i++) {
      this.houses.add(points[3 * i]!, points[3 * i + 1]!, points[3 * i + 2]!);
      const reach = housesReach(population[i]!);
      this.reach.push(reach);
      widest = Math.max(widest, reach);
    }
    this.widest = widest;
    this.old = new Near(1_000, radius);
    sights.forEach((s, i) => {
      if (!OLD.has(s.kind)) return;
      this.old.add(...s.dir);
      this.olds.push(i);
    });
    this.roads = new Near(HAUNTS.road.own, radius);
    for (const line of lines)
      for (let s = 0; s <= line.length; s += 100) this.roads.add(...pointAt(line, s));
    this.roadside = new Near(1_000, radius);
    lines.forEach((line, i) => this.along(line, i));
  }

  /** Sets the groups beside a way. */
  private along(line: WayLine, way: number): void {
    const { every, waver, off } = HAUNTS.road;
    const { radius } = this.world;
    for (let k = 0; (k + 1) * every <= line.length; k++) {
      const r = this.rolls.fork(`way ${way} ${k}`);
      const s = every * (k + 0.5 + waver * (r.nextFloat() - 0.5));
      const side = r.nextFloat() < 0.5 ? 1 : -1;
      const out = (off[0]! + (off[1]! - off[0]!) * r.nextFloat()) / radius;
      // Where a village, a ruin or the water has the place, the other side or a little farther on.
      for (let t = 0; t < 22; t++) {
        const at = s + (t >> 1) * 90;
        if (at + 50 > line.length) break;
        const here = new Vec3d(...pointAt(line, at)).normalize();
        const ahead = new Vec3d(...pointAt(line, at + 50)).sub(here);
        const aside = ahead.cross(here).normalize();
        const d = here.addScaled(aside, (t & 1 ? -side : side) * out).normalize();
        const dir: Triple = [d.x, d.y, d.z];
        if (this.old.nearest(...dir, HAUNTS.apart).id >= 0) continue;
        const h = this.group(`w${way}.${k}`, dir, r);
        if (!h) continue;
        this.roadside.add(...dir);
        this.beside.push(h);
        break;
      }
    }
  }

  /** The groups that live within `reach` (m) of a place, in the order of their ids' squares. */
  near(x: number, y: number, z: number, reach: number): Haunt[] {
    const out: Haunt[] = [];
    const { radius } = this.world;
    const take = (h: Haunt | null): void => {
      if (h && span(...h.dir, x, y, z) * radius <= reach) out.push(h);
    };
    for (const cell of this.cells(x, y, z, reach)) take(this.inCell(cell));
    this.roadside.each(x, y, z, reach, (id) => take(this.beside[id]!));
    this.old.each(x, y, z, reach, (id) => take(this.inPast(id)));
    return out;
  }

  /** The squares within reach, each once, across the cube's seams. */
  private cells(x: number, y: number, z: number, reach: number): number[] {
    const found = new Set<number>();
    const step = HAUNTS.every / 2;
    const k = Math.ceil((reach + HAUNTS.every) / step);
    // Two directions along the ground: the axis the place is farthest from gives the first.
    const u = new Vec3d(0, 0, 0);
    const up = new Vec3d(x, y, z).normalize();
    if (Math.abs(up.x) <= Math.abs(up.y) && Math.abs(up.x) <= Math.abs(up.z)) u.x = 1;
    else if (Math.abs(up.y) <= Math.abs(up.z)) u.y = 1;
    else u.z = 1;
    u.cross(up).normalize();
    const v = new Vec3d().copy(up).cross(u);
    for (let i = -k; i <= k; i++)
      for (let j = -k; j <= k; j++) {
        const d = this.at
          .copy(up)
          .addScaled(u, (i * step) / this.world.radius)
          .addScaled(v, (j * step) / this.world.radius);
        found.add(cellAt(this.n, d.x, d.y, d.z));
      }
    return [...found].sort((a, b) => a - b);
  }

  private inCell(cell: number): Haunt | null {
    const known = this.kept.get(cell);
    if (known !== undefined) return known;
    if (this.kept.size > 20_000) this.kept.clear();
    const r = this.rolls.fork(String(cell));
    const h = this.settle(cell, r);
    this.kept.set(cell, h);
    return h;
  }

  private settle(cell: number, r: Rng): Haunt | null {
    if (r.nextFloat() >= HAUNTS.share) return null;
    const { radius } = this.world;
    const side = (HAUNTS.every * HAUNTS.inner) / radius;
    const c = cellCenter(this.n, cell);
    const jitter = (k: number): number => c[k]! + side * (r.nextFloat() - 0.5);
    const d = this.at.set(jitter(0), jitter(1), jitter(2)).normalize();
    const dir: Triple = [d.x, d.y, d.z];
    // What a place of the past holds has the ground round it to itself.
    if (this.old.nearest(...dir, HAUNTS.apart).id >= 0) return null;
    if (this.roads.nearest(...dir, HAUNTS.road.own).id >= 0) return null;
    return this.group(`c${cell}`, dir, r);
  }

  /** Who lives in a ruin, a grave field, on a battlefield or in a villa. */
  private inPast(id: number): Haunt | null {
    const key = -1 - id;
    const known = this.kept.get(key);
    if (known !== undefined) return known;
    const sight = this.olds[id]!;
    const r = this.rolls.fork(`past ${sight}`);
    const roll = r.nextFloat();
    let h: Haunt | null = null;
    if (roll < HAUNTS.dead + HAUNTS.robbed)
      h = this.group(
        `p${sight}`,
        this.world.sights[sight]!.dir,
        r,
        roll < HAUNTS.dead ? 'dead' : 'robbed',
        sight,
      );
    this.kept.set(key, h);
    return h;
  }

  /** Whose houses are how near: how far (m) a place is from the edge of the nearest village. */
  outside(x: number, y: number, z: number): number {
    let least = Infinity;
    const reach = this.widest + HAUNTS.fields;
    this.houses.each(x, y, z, reach, (i, d) => {
      least = Math.min(least, d - this.reach[i]!);
    });
    return least;
  }

  private group(
    id: string,
    dir: Triple,
    r: Rng,
    past?: 'dead' | 'robbed',
    sight?: number,
  ): Haunt | null {
    const { zones, homes } = this.world;
    const zone = zones.zone[cellAt(this.zoneN, ...dir)]!;
    if (zone === NO_ZONE) return null;
    const at = this.index.at(...dir);
    if (at < 0) return null;
    const outside = this.outside(...dir);
    if (outside < HAUNTS.clear) return null;
    const level = this.level(at, dir, r);
    const biome = zones.records[zone]!.biome;
    const made = { id, dir, level, ...(sight === undefined ? {} : { sight }) };
    const gentle = level <= HAUNTS.gentle;
    const { hard } = HAUNTS;
    const mayHard = level >= hard.from && (!gentle || this.roads.nearest(...dir, hard.off).id < 0);
    const isHard = mayHard && r.nextFloat() < (gentle ? hard.early : hard.later);

    if (past === 'dead') {
      if (!mayHard) return null;
      const count = isHard && !gentle ? 2 + r.int(2) : 1;
      return { ...made, by: 'ruin', kind: 'draug', count, hard: gentle || count > 1 };
    }
    if (!past && outside < HAUNTS.fields && level >= HAUNTS.bjara && r.nextFloat() < 0.3)
      return { ...made, by: 'fields', kind: 'bjara', count: 1, hard: false };
    const wolves = WOLVES[biome] ?? 0;
    if (!past && r.nextFloat() < wolves) {
      if (isHard && level >= HAUNTS.leader && GREAT.has(biome) && r.nextFloat() < 0.4)
        return { ...made, by: 'den', kind: 'jattevarg', count: 2 + r.int(2), hard: true };
      const count = isHard ? (gentle ? 3 : 3 + r.int(2)) : 2;
      return { ...made, by: 'den', kind: 'varg', count, hard: isHard };
    }
    // Ice and the like: nobody robs where nobody goes.
    if (biome === Biome.IceSheet) return null;
    return this.robbers(
      made,
      past ? 'ruin' : 'camp',
      homes.free[cellAt(homes.n, ...dir)]!,
      isHard,
      r,
    );
  }

  /** The level of a place in its area: near a start it rises with the distance. */
  private level(area: number, dir: Triple, r: Rng): number {
    const { low, high } = this.map.areas[area]!;
    if (low > HAUNTS.gentle) return low + r.int(high - low + 1);
    let top = high;
    for (const way of this.map.ways) {
      const [x, y, z] = pointAt(way, 0);
      const d = span(x, y, z, ...dir) * this.world.radius;
      if (d < 8_000) top = Math.min(top, Math.max(low, Math.round(along(LEVELS.curve, d))));
    }
    return Math.max(low, top - r.int(2));
  }

  private robbers(
    made: Pick<Haunt, 'id' | 'dir' | 'level' | 'sight'>,
    by: HauntBy,
    free: number,
    hard: boolean,
    r: Rng,
  ): Haunt {
    const { homes } = this.world;
    const cell = cellAt(homes.n, ...made.dir);
    const tribe = free !== NO_HOME && !homes.tribes[free]!.friendly ? free : -1;
    let race: PeopleKind = tribe >= 0 ? homes.tribes[tribe]!.kind : 'humans';
    if (tribe < 0) {
      const folk = homes.folk[cell]!;
      const home = homes.land[cell]!;
      // Most are of the race that lives there, some of another of the realm's.
      if (folk !== NO_HOME && r.nextFloat() < 0.65) race = PEOPLES[folk]!;
      else race = pick(r, kindsOf(home === NO_HOME ? null : homes.homes[home]!.base));
    }
    let people = BODY[race];
    const { level } = made;
    const of = tribe >= 0 ? { tribe } : {};
    if (hard) {
      const kind = pick(r, ['barsark', 'ulvhedin', 'galtbarsark', 'huskarl', 'rovare'] as const);
      // No firbolg wears a hamn yet; two robbers are too many for a hero of the first levels.
      if (kind !== 'rovare' && people !== 'firbolg')
        return { ...made, ...of, by, kind, people, count: 1, hard: true };
      if (level > HAUNTS.gentle) {
        const count = people === 'vatte' ? 4 : people === 'troll' ? 1 : 2 + r.int(2);
        return { ...made, ...of, by, kind: 'rovare', people, count, hard: true };
      }
      people = 'troll';
      return { ...made, ...of, by, kind: 'rovare', people, count: 1, hard: true };
    }
    // A lone troll is more than a hero of the first levels can fell.
    if (people === 'troll' && level <= HAUNTS.gentle) people = 'human';
    const count = people === 'vatte' && level > HAUNTS.gentle ? 2 : 1;
    return { ...made, ...of, by, kind: 'rovare', people, count, hard: people === 'troll' };
  }
}

/** How far (m) a settlement's houses reach from its middle at most; a town's along the roads that leave it. */
export const housesReach = (people: number): number => {
  const root = Math.sqrt(Math.max(0, people));
  const { houses } = HAUNTS;
  return people < 1_000 ? houses.base + houses.root * root : houses.town * root;
};
