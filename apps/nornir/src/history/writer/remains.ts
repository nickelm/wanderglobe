/**
 * Small remains of the past (P-080, WP-3.12): the footings of a farm, a ring of stones, a lone
 * gable. The record counts people by district and century (`oldLand.ts`); a lattice over the globe,
 * drawn from the seed, turns the count into places near the player. A place is the same on every
 * visit and depends on nothing that was seen before it, but keeps clear of the ruins and mounds of
 * the record, which are laid first.
 */
import {
  CUBE_FACE_COUNT,
  cubeFaceUvToDirection,
  directionToCubeFace,
  rng,
  Vec3d,
} from '@nickelm/wanderglobe/core';
import type { Rng } from '@nickelm/wanderglobe/core';
import { bermOperator } from '@nickelm/wanderglobe/edits';
import type { EditOperator } from '@nickelm/wanderglobe/edits';
import { clamp01, lerp, sine } from '../maths';
import type { Base, TraceState } from '../record/types';
import { MARK_TUNING } from './marks';
import type { MarkLook } from './marks';
import { districtAt, stateAt } from './oldLand';
import type { OldLand } from './oldLand';
import { offsetBy, ringAt } from './site';
import type { Ground } from './site';
import { mound } from './writer';
import type { Stone } from './writer';

const PI = Math.PI;
const cosine = (x: number): number => sine(x + PI / 2);

export type RemainKind =
  | 'farm'
  | 'well'
  | 'fold'
  | 'shrine'
  | 'gable'
  | 'burnt hall'
  | 'field walls'
  | 'watchtower'
  | 'fort'
  | 'longhouse'
  | 'stone ship'
  | 'rune stone'
  | 'ring fort'
  | 'stone circle'
  | 'passage grave';

interface Kind {
  /** Whose it is; null for all. */
  base: Base | null;
  /** How often one is built, and how likely it is still seen by the state its years left it in. */
  weight: number;
  lasts: 'long' | 'short';
  /** How far it reaches (m). */
  radius: number;
  build(m: Mason): void;
}

export const REMAINS_TUNING = {
  /** The lattice's cell (m); a cell holds one place at most, within its middle half. */
  cell: 800,
  /** How near the player they are laid, and how near they are drawn (m). */
  range: 2200,
  seen: 1100,
  /** How far from its seat a place may move for good ground, and in what steps (m). */
  move: 160,
  step: 40,
  /** The share of its district's moss a place has in open land; all of it in a wood. */
  open: 0.3,
  /** The steepest fall of the ground under one (m per m). */
  steep: 0.25,
  /** What the years leave of the height of walls, and of their number. */
  left: {
    standing: [1, 0.95],
    weathered: [0.8, 0.85],
    broken: [0.6, 0.72],
    overgrown: [0.42, 0.6],
    buried: [0.32, 0.5],
  } as Record<TraceState, readonly [tall: number, kept: number]>,
  /** Operators of a place are numbered from here on, after those of the record's traces. */
  ref: 10_000_000,
} as const;

/** Sets stones and earth down in meters from a place's middle, x to its right and y ahead of it. */
class Mason {
  readonly stones: Stone[] = [];
  readonly operators: EditOperator[] = [];
  readonly tall: number;
  private readonly kept: number;
  private readonly s: number;
  private readonly c: number;

  constructor(
    readonly center: Vec3d,
    readonly heading: number,
    readonly state: TraceState,
    readonly R: number,
    readonly ref: number,
    readonly r: Rng,
  ) {
    [this.tall, this.kept] = REMAINS_TUNING.left[state];
    this.s = sine(heading);
    this.c = cosine(heading);
  }

  at(x: number, y: number): Vec3d {
    return offsetBy(this.center, x * this.c + y * this.s, y * this.c - x * this.s, this.R);
  }

  private put(x: number, y: number, turn: number, stone: Omit<Stone, 'dir' | 'heading'>): void {
    const d = this.at(x, y);
    this.stones.push({ dir: [d.x, d.y, d.z], heading: this.heading + turn, ...stone });
  }

  /** A stretch of wall, `turn` from the way ahead; some have gone, and all are lower than they were. */
  wall(x: number, y: number, turn: number, long: number, thick: number, tall: number): void {
    if (this.r.nextFloat() > this.kept) return;
    const height = Math.max(0.28, tall * this.tall * this.r.range(0.65, 1));
    const lean = this.r.range(-0.05, 0.05);
    this.put(x, y, turn, { size: [long, thick, height], lean, shape: 'wall', what: 'wall' });
  }

  /** A room's four walls, with a door in the middle of one long side. */
  room(x: number, y: number, along: number, across: number, tall: number, thick = 0.75): void {
    const side = along - 1.1;
    for (const e of [-1, 1]) {
      this.wall(x, y + e * along, PI / 2, 2 * across, thick, tall);
      this.wall(x - across, y + (e * along) / 2, 0, along, thick, tall);
      this.wall(x + across, y + e * (along - side / 2), 0, side, thick, tall);
    }
  }

  /** A stone set upright: it may lean, and rarely lies. */
  upright(x: number, y: number, turn: number, wide: number, thick: number, tall: number): void {
    if (this.r.nextFloat() > lerp(this.kept, 1, 0.6)) return;
    const lean = this.r.range(-0.16, 0.16) * (1.5 - this.tall);
    this.put(x, y, turn, { size: [wide, thick, tall], lean, shape: 'standing', what: 'marker' });
  }

  boulder(x: number, y: number, size: number): void {
    const { r } = this;
    this.put(x, y, r.range(0, PI), {
      size: [size * r.range(0.9, 1.5), size * r.range(0.7, 1), size * r.range(0.4, 0.7)],
      lean: r.range(-0.2, 0.2),
      shape: 'boulder',
      what: 'kerb',
    });
  }

  /** What fell from the walls, round a place. */
  rubble(x: number, y: number, far: number, n: number): void {
    for (let k = 0; k < n; k++)
      this.boulder(
        x + this.r.range(-far, far),
        y + this.r.range(-far, far),
        this.r.range(0.4, 0.9),
      );
  }

  /** A bank of earth round the middle, open ahead: `points` directions, a turn from the way ahead each. */
  bank(corners: number, far: number, tall: number, gate: number): void {
    const earth = tall * lerp(1, this.tall, 0.8);
    const n = 24;
    const open = gate / 2 / far;
    const points = new Float64Array(n * 3);
    const height = new Float64Array(n);
    for (let q = 0; q < n; q++) {
      const a = lerp(open, 2 * PI - open, q / (n - 1));
      // A square with round corners, or a ring.
      const k =
        corners === 4 ? Math.min(1.3, 1 / Math.max(Math.abs(sine(a)), Math.abs(cosine(a)))) : 1;
      const d = this.at(far * k * sine(a), far * k * cosine(a));
      points.set([d.x, d.y, d.z], q * 3);
      height[q] = Math.max(0.05, earth * Math.min(1, q, n - 1 - q) * this.r.range(0.85, 1.1));
    }
    // Its crest is wider than the ground's facets of 3 m, or it would show as a row of humps.
    const tan = 0.42;
    this.operators.push(
      bermOperator(
        {
          points,
          height,
          top: new Float64Array(n).fill(1.9),
          tan: new Float64Array(n).fill(tan),
          reach: (1.4 * tall) / tan,
        },
        this.ref,
      ),
    );
  }
}

export const REMAINS: Record<RemainKind, Kind> = {
  farm: {
    base: null,
    weight: 5,
    lasts: 'long',
    radius: 20,
    build(m) {
      m.room(0, 0, m.r.range(5, 6.5), m.r.range(2.5, 3.2), 1.3);
      m.room(m.r.range(9, 12), m.r.range(-3, 3), m.r.range(3, 4), 2.2, 1);
      m.rubble(2, 0, 9, 4);
    },
  },
  well: {
    base: null,
    weight: 1,
    lasts: 'long',
    radius: 6,
    build(m) {
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * 2 * PI;
        m.wall(1.15 * sine(a), 1.15 * cosine(a), a + PI / 2, 1.05, 0.35, 0.95);
      }
      m.rubble(0, 0, 4, 2);
    },
  },
  fold: {
    base: null,
    weight: 2,
    lasts: 'long',
    radius: 12,
    build(m) {
      const far = m.r.range(6.5, 9);
      const n = 10;
      for (let k = 1; k < n; k++) {
        const a = (k / n) * 2 * PI;
        m.wall(far * sine(a), far * cosine(a), a + PI / 2, (2 * PI * far) / n, 0.7, 1.3);
      }
    },
  },
  shrine: {
    base: null,
    weight: 1.5,
    lasts: 'long',
    radius: 6,
    build(m) {
      m.upright(0, 0, PI / 2, 0.8, 0.4, m.r.range(1.5, 2.1));
      m.boulder(-1.4, 0.7, 0.8);
      m.boulder(1.4, 0.7, 0.8);
      m.wall(0, -1.5, PI / 2, 2.6, 0.5, 0.6);
    },
  },
  gable: {
    base: null,
    weight: 1.5,
    lasts: 'short',
    radius: 12,
    build(m) {
      m.wall(0, 4.5, PI / 2, 6.2, 0.85, 6.5);
      m.wall(-3, 2, 0, 5, 0.8, 2.4);
      m.wall(3, 2.6, 0, 3.6, 0.8, 1.8);
      m.wall(0, -4.5, PI / 2, 6, 0.8, 0.9);
      m.rubble(0, 0, 4, 5);
    },
  },
  'burnt hall': {
    base: null,
    weight: 0.8,
    lasts: 'short',
    radius: 18,
    build(m) {
      m.room(0, 0, m.r.range(7.5, 10), m.r.range(3, 3.8), 3.6, 0.85);
      m.rubble(0, 0, 6, 5);
    },
  },
  'field walls': {
    base: 'english',
    weight: 3,
    lasts: 'long',
    radius: 50,
    build(m) {
      const run = (x: number, y: number, turn: number, n: number): void => {
        for (let k = 0; k < n; k++)
          m.wall(x + sine(turn) * (6 * k + 3), y + cosine(turn) * (6 * k + 3), turn, 6.2, 0.7, 1.5);
      };
      run(-25, -30, 0, 9);
      run(-25, -30, PI / 2, 8);
      run(-25, 6, PI / 2, 6);
    },
  },
  watchtower: {
    base: 'english',
    weight: 1.2,
    lasts: 'short',
    radius: 10,
    build(m) {
      for (const e of [-1, 1]) {
        m.wall(0, e * 2.7, PI / 2, 6.4, 1.1, 9);
        m.wall(e * 2.7, 0, 0, 4.6, 1.1, 7);
      }
      m.rubble(0, 0, 6, 5);
    },
  },
  fort: {
    base: 'english',
    weight: 0.8,
    lasts: 'long',
    radius: 42,
    build(m) {
      m.bank(4, 25, 2.2, 7);
      m.room(-10, -6, 7, 2.8, 1.1);
      m.room(9, -6, 7, 2.8, 1.1);
    },
  },
  longhouse: {
    base: 'norse',
    weight: 3,
    lasts: 'long',
    radius: 18,
    build(m) {
      const half = m.r.range(10, 13);
      const n = 5;
      // Its long sides bow out, as a ship's do.
      const wide = (y: number): number => 3.4 - 1.1 * (y / half) * (y / half);
      for (let k = 0; k < n; k++) {
        const y = -half + ((k + 0.5) * 2 * half) / n;
        const turn = (2.2 * y) / (half * half);
        for (const e of [-1, 1])
          if (e < 0 || k !== 1) m.wall(e * wide(y), y, -e * turn, (2 * half) / n + 0.3, 1.1, 1.4);
      }
      for (const e of [-1, 1]) m.wall(0, e * half, PI / 2, 4.2, 1, 1.4);
    },
  },
  'stone ship': {
    base: 'norse',
    weight: 1.3,
    lasts: 'long',
    radius: 18,
    build(m) {
      const half = m.r.range(9, 14);
      const n = Math.round(half);
      for (let k = 0; k <= n; k++) {
        const y = -half + (2 * half * k) / n;
        const x = 0.27 * half * (1 - (y / half) * (y / half));
        // The highest stones are its stems.
        const tall = 0.7 + 1.5 * (y / half) * (y / half) * (y / half) * (y / half);
        for (const e of x < 0.2 ? [1] : [-1, 1]) m.upright(e * x, y, 0, 0.7, 0.45, tall);
      }
    },
  },
  'rune stone': {
    base: 'norse',
    weight: 1.5,
    lasts: 'long',
    radius: 5,
    build(m) {
      m.upright(0, 0, PI / 2, m.r.range(1, 1.5), 0.4, m.r.range(2, 3));
      m.rubble(0, 0, 1.6, 3);
    },
  },
  'ring fort': {
    base: 'celtic',
    weight: 2.5,
    lasts: 'long',
    radius: 26,
    build(m) {
      m.bank(0, m.r.range(14, 17.5), 2.1, 5);
      for (let k = 1; k < 9; k++) {
        const a = (k / 9) * 2 * PI;
        m.wall(4 * sine(a), 4 * cosine(a), a + PI / 2, 2.9, 0.8, 0.9);
      }
    },
  },
  'stone circle': {
    base: 'celtic',
    weight: 1.5,
    lasts: 'long',
    radius: 14,
    build(m) {
      const far = m.r.range(7, 11);
      const n = 9 + 2 * m.r.int(3);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * 2 * PI;
        const wide = m.r.range(0.8, 1.3);
        m.upright(far * sine(a), far * cosine(a), a + PI / 2, wide, 0.5, m.r.range(1.3, 2.3));
      }
    },
  },
  'passage grave': {
    base: 'celtic',
    weight: 0.8,
    lasts: 'long',
    radius: 18,
    build(m) {
      const radius = m.r.range(7, 10);
      const height = 0.33 * radius;
      const made = mound(m.center, { height, radius, state: m.state, kerb: true }, m.R, m.ref, m.r);
      m.operators.push(...made.operators);
      // All but the marker on its top: this one has a door instead.
      m.stones.push(...made.stones.slice(0, -1));
      for (const e of [-1, 1]) m.upright(0.9 * e, radius + 0.6, 0, 0.8, 0.5, 1.7);
    },
  },
};

/** A place of the lattice: what stood there, whose it was and how it looks today. */
export interface Remain {
  key: string;
  kind: RemainKind;
  /** The district and the year it was left. */
  region: number;
  year: number;
  base: Base | null;
  state: TraceState;
  seat: Vec3d;
  heading: number;
  look: MarkLook;
  ref: number;
}

/** A site of the engine's (`Site` of `@nickelm/wanderglobe/world`). */
export interface RemainSite {
  key: string;
  at: [number, number, number];
  reach: number;
  seen: number;
  after: string[];
  lay(ground: Required<Ground>): Generator<
    void,
    | {
        dir: [number, number, number];
        radius: number;
        operators: EditOperator[];
        stones: Stone[];
        look: MarkLook;
      }
    | string
  >;
}

/** A ruin or a mound of the record: where it is looked for, and how far from there it may reach (m). */
export interface Neighbor {
  key: string;
  at: readonly [number, number, number];
  reach: number;
}

/** Where a site of the record came to stand, null while nobody knows. */
export type Standing = (
  key: string,
) => { dir: readonly [number, number, number]; radius: number } | string | null;

export class RemainsField {
  readonly range = REMAINS_TUNING.range;
  private readonly cells: number;
  private readonly known = new Map<number, Remain | null>();
  private readonly sites = new WeakMap<Remain, RemainSite>();
  private readonly beside: { at: Vec3d; key: string; reach: number }[];

  /** `seed` is the record's. */
  constructor(
    private readonly land: OldLand,
    private readonly seed: string,
    private readonly radius: number,
    marks: readonly Neighbor[] = [],
    private readonly standing: Standing = () => null,
  ) {
    this.cells = Math.round((PI * radius) / 2 / REMAINS_TUNING.cell);
    this.beside = marks.map((m) => ({ at: new Vec3d(...m.at), key: m.key, reach: m.reach }));
  }

  /** The sites whose seats lie within `range` m of a place. */
  near(at: Readonly<Vec3d>, range: number): RemainSite[] {
    return this.remains(at, range).map((x) => {
      const site = this.sites.get(x) ?? this.site(x);
      this.sites.set(x, site);
      return site;
    });
  }

  remains(at: Readonly<Vec3d>, range: number): Remain[] {
    const step = 0.6 * REMAINS_TUNING.cell;
    const n = Math.ceil(range / step) + 1;
    const seen = new Set<number>();
    const out: Remain[] = [];
    for (let j = -n; j <= n; j++)
      for (let i = -n; i <= n; i++) {
        const { face, u, v } = directionToCubeFace(offsetBy(at, i * step, j * step, this.radius));
        const of = (x: number): number => Math.min(this.cells - 1, Math.floor(x * this.cells));
        const cell = (face * this.cells + of(v)) * this.cells + of(u);
        if (seen.has(cell)) continue;
        seen.add(cell);
        const x = this.at(cell);
        if (x && x.seat.distanceTo(at) * this.radius < range) out.push(x);
      }
    return out;
  }

  /** Every cell's number is under this. */
  get count(): number {
    return CUBE_FACE_COUNT * this.cells * this.cells;
  }

  /** What stood in a cell of the lattice, null for most where few people lived. */
  at(cell: number): Remain | null {
    const kept = this.known.get(cell);
    if (kept !== undefined) return kept;
    if (this.known.size > 5000) this.known.clear();
    const x = this.draw(cell);
    this.known.set(cell, x);
    return x;
  }

  private draw(cell: number): Remain | null {
    const { land, cells, radius } = this;
    const face = Math.floor(cell / (cells * cells)) as Parameters<typeof cubeFaceUvToDirection>[0];
    const [i, j] = [cell % cells, Math.floor(cell / cells) % cells];
    const dir = (x: number, y: number): Vec3d =>
      cubeFaceUvToDirection(face, (i + x) / cells, (j + y) / cells);
    const r = rng(this.seed, 'remains').fork(String(cell));
    const seat = dir(r.range(0.25, 0.75), r.range(0.25, 0.75));
    // The lattice's cells are smaller toward the corners of the cube.
    const area =
      (dir(0, 0.5).distanceTo(dir(1, 0.5)) *
        dir(0.5, 0).distanceTo(dir(0.5, 1)) *
        radius *
        radius) /
      1e6;
    const region = districtAt(land, seat, radius);
    if (region < 0) return null;
    let pick = r.nextFloat() / area;
    const tenure = land.tenures[region].find((t) => (pick -= t.per) < 0);
    if (!tenure) return null;
    // Left at any time while its people lived there, but not today.
    const year = Math.min(Math.floor(r.range(tenure.from, tenure.to)), land.now - 40);
    const state = stateAt(land, region, land.now - year);
    const kind = this.kindOf(tenure.base, state, r);
    const look = {
      color: land.color[region],
      moss: MARK_TUNING.moss[state] * land.damp[region],
      soot: kind === 'burnt hall' ? 0.9 : 0,
    };
    const heading = r.range(0, 2 * PI);
    const ref = REMAINS_TUNING.ref + cell;
    const key = `remain-${cell}`;
    return { key, kind, region, year, base: tenure.base, state, seat, heading, look, ref };
  }

  private kindOf(base: Base | null, state: TraceState, r: Rng): RemainKind {
    const old = state === 'overgrown' || state === 'buried' ? 0.12 : state === 'broken' ? 0.6 : 1;
    const kinds = (Object.keys(REMAINS) as RemainKind[]).filter(
      (k) => REMAINS[k].base === null || REMAINS[k].base === base,
    );
    const weight = (k: RemainKind): number =>
      REMAINS[k].weight * (REMAINS[k].lasts === 'short' ? old : 1);
    let pick = r.nextFloat() * kinds.reduce((sum, k) => sum + weight(k), 0);
    return kinds.find((k) => (pick -= weight(k)) < 0) ?? 'farm';
  }

  private site(x: Remain): RemainSite {
    const T = REMAINS_TUNING;
    const { radius: R } = this;
    const { radius } = REMAINS[x.kind];
    const near = this.beside.filter((m) => m.at.distanceTo(x.seat) * R < m.reach + T.move + radius);
    const { standing, seed } = this;
    return {
      key: x.key,
      at: [x.seat.x, x.seat.y, x.seat.z],
      reach: T.move + 1.2 * radius + 20,
      seen: T.seen,
      after: near.map((m) => m.key),
      *lay(ground) {
        const taken = near.flatMap((m) => {
          const s = standing(m.key);
          return s && typeof s !== 'string' ? [{ at: new Vec3d(...s.dir), radius: s.radius }] : [];
        });
        const free = (d: Vec3d): boolean =>
          !ground.taken(d, radius) &&
          taken.every((m) => m.at.distanceTo(d) * R > m.radius + radius + 25);
        const center = yield* spot(ground, x.seat, radius, free);
        if (typeof center === 'string') return center;
        const r = rng(seed, 'remains').fork(`${x.ref}/stones`);
        const m = new Mason(center, x.heading, x.state, R, x.ref, r);
        REMAINS[x.kind].build(m);
        yield;
        // A stone in a brook, or on the far side of a bank, is left out.
        const stones = m.stones.filter((s) => !ground.wet(new Vec3d(...s.dir)));
        return {
          dir: [center.x, center.y, center.z],
          radius,
          operators: m.operators.map((op, part) => ({
            ...op,
            source: { kind: 'site', ref: x.ref, part },
          })),
          stones,
          look: {
            ...x.look,
            moss: x.look.moss * lerp(T.open, 1, clamp01(ground.forest(center) / 0.3)),
          },
        };
      },
    };
  }
}

/** The field of a world, `sites` being its ruins and mounds as the engine has them. */
export const remainsOn = (
  land: OldLand,
  seed: string,
  radius: number,
  sites: readonly Neighbor[],
  standing: Standing,
): RemainsField => new RemainsField(land, seed, radius, sites, standing);

/** The best ground for a footprint near its seat: dry, even and open, the nearer the better; or what is in the way at most places. */
function* spot(
  ground: Required<Ground>,
  seat: Vec3d,
  size: number,
  free: (d: Vec3d) => boolean,
): Generator<void, Vec3d | string> {
  const T = REMAINS_TUNING;
  const no = { 'taken by the present': 0, 'under water': 0, 'too steep': 0 };
  let best: Vec3d | null = null;
  let least = Infinity;
  for (let far = 0; far <= T.move; far += T.step) {
    const n = far === 0 ? 1 : 6;
    const cost = far / T.move;
    if (cost >= least) break;
    for (const at of ringAt(seat, far, n, ground.radius, sine)) {
      if (!free(at)) {
        no['taken by the present']++;
        continue;
      }
      yield* ground.prepare(at, size + 10);
      yield;
      const spots = [
        at,
        ...ringAt(at, 0.5 * size, 5, ground.radius, sine),
        ...ringAt(at, size, 8, ground.radius, sine),
      ];
      if (spots.some((d) => ground.wet(d) || ground.height(d) < 1)) {
        no['under water']++;
        continue;
      }
      const heights = spots.map((d) => ground.height(d));
      const fall = (Math.max(...heights) - Math.min(...heights)) / (2 * size);
      if (fall > T.steep) {
        no['too steep']++;
        continue;
      }
      const trees = spots.reduce((sum, d) => sum + Math.min(1, ground.forest(d) / 0.3), 0);
      const all = cost + 2 * fall + trees / spots.length;
      if (all < least) [best, least] = [at, all];
    }
  }
  return best ?? Object.entries(no).reduce((a, b) => (b[1] > a[1] ? b : a))[0];
}
