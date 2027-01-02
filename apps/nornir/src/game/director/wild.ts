/**
 * The life of the land (P-101, WP-3.43): a group of animals or foes in most squares of some 135 m, so that
 * somebody is always in sight. What lives in a square follows from its land and level, and from the mood of
 * the stretch it lies in: a deer wood, a wolf valley, a quiet heath. Nothing is kept, and the same seed
 * always answers the same. Near a village nothing attacks unasked by day.
 */
import { Biome } from '@nickelm/wanderglobe/query';
import { rng, Vec3d } from '@nickelm/wanderglobe/core';
import type { Rng, WorldSeed } from '@nickelm/wanderglobe/core';
import type { Triple } from '../../history/homes';
import { cellCenter, cellsNear } from './cells';
import type { Country } from './country';
import type { Haunt, HauntBy, Haunts } from './haunts';
import { span } from './near';
import { HAUNTS } from './numbers';
import { cellAt } from './way';

export const WILD = {
  /** One place for a group in every square this wide (m), somewhere in its inner part. */
  every: 135,
  inner: 0.7,
  /** Every stretch this wide (m) has a mood. */
  mood: 500,
  /** Up to this level of the land none of them attacks unasked by day. */
  gentle: 4,
  /** One that was killed is back after this (s), while the hero is so far off (m). */
  again: { animal: 300, person: 600 },
  unseen: 90,
} as const;

type WildKind = 'rav' | 'hind' | 'kronhjort' | 'uroxe' | 'varg' | 'bjara' | 'rovare';

interface Lives {
  by: HauntBy;
  /** How readily one meets it where nothing else is said, and the lowest level of land it lives in. */
  often: number;
  from: number;
  /** How many go together, the fewest and the most. */
  count: readonly [number, number];
  range?: number;
  /** Woods or open land it keeps to: how much more readily one meets it there. */
  woods?: number;
  open?: number;
}

const LIVES: Readonly<Record<WildKind, Lives>> = {
  rav: { by: 'pasture', often: 1, from: 1, count: [1, 1], range: 20 },
  hind: { by: 'pasture', often: 0.9, from: 1, count: [2, 4], range: 25, woods: 1.3 },
  kronhjort: { by: 'pasture', often: 0.7, from: 2, count: [1, 2], range: 25, woods: 1.2 },
  uroxe: { by: 'pasture', often: 0.5, from: 3, count: [1, 3], range: 25, open: 2, woods: 0.6 },
  varg: { by: 'den', often: 0.8, from: 3, count: [1, 2] },
  bjara: { by: 'fields', often: 0.5, from: 1, count: [1, 1] },
  rovare: { by: 'camp', often: 0.35, from: 5, count: [1, 2] },
};
const KINDS = Object.keys(LIVES) as WildKind[];

interface Mood {
  often: number;
  /** The share of its squares where somebody lives. */
  full: number;
  /** What one meets more of here. */
  more: Partial<Record<WildKind, number>>;
}

/** Quiet stretches are part of it: a full one is worth finding. */
const MOODS: readonly Mood[] = [
  { often: 2, full: 0.85, more: {} },
  { often: 1.5, full: 0.15, more: {} },
  { often: 1.3, full: 1, more: { rav: 8 } },
  { often: 1.5, full: 1, more: { hind: 6, kronhjort: 7 } },
  { often: 1.2, full: 0.95, more: { uroxe: 20, kronhjort: 2 } },
  { often: 1.2, full: 1, more: { varg: 14 } },
  { often: 0.7, full: 0.75, more: { rovare: 24 } },
  { often: 0.8, full: 1, more: { bjara: 12 } },
];

const WOODS = new Set<number>([
  Biome.Taiga,
  Biome.TemperateForest,
  Biome.TemperateRainforest,
  Biome.TropicalSeasonalForest,
  Biome.CloudForest,
]);
/** Where none of these lives: ice, and the lands that wait for beasts of their own. */
const NOT_YET = new Set<number>([Biome.IceSheet]);

const draw = <T>(r: Rng, of: readonly T[], often: (t: T) => number): T | null => {
  let left = r.nextFloat() * of.reduce((sum, t) => sum + often(t), 0);
  for (const t of of) if ((left -= often(t)) < 0) return t;
  return null;
};

export class Wild implements Pick<Haunts, 'near'> {
  private readonly n: number;
  private readonly moods: number;
  private readonly rolls: Rng;
  private readonly kept = new Map<number, Haunt | null>();

  constructor(
    private readonly world: { readonly seed: WorldSeed; readonly radius: number },
    private readonly country: Pick<Country, 'outside' | 'levelAt' | 'biomeAt'>,
    /** Whether a place is somebody else's: a sheet's ground, or out of the land that is filled so far. */
    private readonly taken: (d: Readonly<Vec3d>) => boolean = () => false,
  ) {
    const face = (world.radius * Math.PI) / 2;
    this.n = Math.round(face / WILD.every);
    this.moods = Math.round(face / WILD.mood);
    this.rolls = rng(world.seed, 'nornir-wild');
  }

  near(x: number, y: number, z: number, reach: number): Haunt[] {
    const out: Haunt[] = [];
    for (const cell of cellsNear(this.n, x, y, z, reach, WILD.every, this.world.radius)) {
      const h = this.inCell(cell);
      if (h && span(...h.dir, x, y, z) * this.world.radius <= reach) out.push(h);
    }
    return out;
  }

  private inCell(cell: number): Haunt | null {
    let h = this.kept.get(cell);
    if (h !== undefined) return h;
    if (this.kept.size > 20_000) this.kept.clear();
    this.kept.set(cell, (h = this.settle(cell)));
    return h;
  }

  private settle(cell: number): Haunt | null {
    const r = this.rolls.fork(String(cell));
    const c = cellCenter(this.n, cell);
    const side = (WILD.every * WILD.inner) / this.world.radius;
    const jitter = (k: number): number => c[k]! + side * (r.nextFloat() - 0.5);
    const d = new Vec3d(jitter(0), jitter(1), jitter(2)).normalize();
    const dir: Triple = [d.x, d.y, d.z];
    const mood = draw(
      this.rolls.fork(`mood ${cellAt(this.moods, ...dir)}`),
      MOODS,
      (m) => m.often,
    )!;
    if (r.nextFloat() >= mood.full) return null;
    const { country } = this;
    const outside = country.outside(...dir);
    if (outside < HAUNTS.clear || this.taken(d)) return null;
    const biome = country.biomeAt(...dir);
    const level = country.levelAt(dir, r);
    if (biome === null || level === null || NOT_YET.has(biome)) return null;
    const woods = WOODS.has(biome);
    const kind = draw(r, KINDS, (k) => {
      const l = LIVES[k];
      if (level < l.from || (k === 'bjara' && outside > HAUNTS.fields)) return 0;
      return l.often * (mood.more[k] ?? 1) * ((woods ? l.woods : l.open) ?? 1);
    });
    if (!kind) return null;
    const { by, count, range } = LIVES[kind];
    const person = kind === 'rovare';
    return {
      id: `l${cell}`,
      dir,
      by,
      kind,
      ...(person ? { people: 'human' } : {}),
      count:
        level <= WILD.gentle && kind === 'varg' ? 1 : count[0] + r.int(count[1] - count[0] + 1),
      level,
      hard: false,
      ...(kind === 'varg' && level <= WILD.gentle ? { temper: 'night' as const } : {}),
      ...(range ? { range } : {}),
      again: person ? WILD.again.person : WILD.again.animal,
      unseen: WILD.unseen,
    };
  }
}
