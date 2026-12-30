/**
 * The roads nobody keeps up any more (P-079, WP-3.8b): each stretch of them between two places the
 * record knows, for the engine to find its line over the ground (`OpenedWorld.oldWays`), and what the
 * years have left of it there. Plain data, for the world database.
 */
import { rng, Vec3d } from '@nickelm/wanderglobe/core';
import { clamp, lerp } from '../maths';
import type { HistoryRecord, TraceState } from '../record/types';
import type { Mark } from './marks';
import { headingTo, offsetBy } from './site';
import type { Ground } from './site';
import { LEFT } from './writer';
import type { Stone } from './writer';

/** A stretch of an old road, from one place its record knows to the next. */
export interface OldRoad {
  /** The trace's id and which stretch of it this is: with the seed, what its dice are thrown from. */
  id: number;
  part: number;
  name: string;
  /** Unit directions, good to a cell of the history's map. */
  from: [number, number, number];
  to: [number, number, number];
  /** The ruin at either end, by its mark's site; null where a town stands, or nothing. */
  ends: [string | null, string | null];
  width: number;
  state: TraceState;
}

/** The site's key of a mark (`sitesOf`). */
export const markKey = (id: number): string => `mark-${id}`;

/**
 * Every stretch of the record's old roads; where a road of today runs there is none. The best kept
 * come first: where two run together, the engine lays the one that comes before (`findOldWays`).
 */
export function oldRoadsOf(record: HistoryRecord, marks: readonly Mark[]): OldRoad[] {
  const ruins = marks
    .filter((m) => m.edit.call === 'addRuin')
    .map((m) => ({
      id: m.id,
      at: new Vec3d(...m.dir),
    }));
  // The record's directions are of 32-bit precision: a place is itself to within a few meters. Of
  // several ruins at one place the road led to the youngest.
  const ruinAt = (d: Vec3d): string | null => {
    const found = ruins.filter(({ at }) => at.clone().sub(d).lengthSq() < 1e-10);
    return found.length > 0 ? markKey(Math.max(...found.map((f) => f.id))) : null;
  };
  const out: OldRoad[] = [];
  for (const trace of record.traces) {
    const { edit } = trace;
    if (edit.call !== 'addRoad' || trace.left < 0) continue;
    let part = 0;
    for (const leg of edit.legs)
      for (let k = 1; k < leg.length / 3; k++) {
        const point = (q: number): Vec3d => new Vec3d(leg[3 * q], leg[3 * q + 1], leg[3 * q + 2]);
        const [a, b] = [point(k - 1), point(k)];
        out.push({
          id: trace.id,
          part: part++,
          name: record.names[trace.name].text,
          from: [a.x, a.y, a.z],
          to: [b.x, b.y, b.z],
          ends: [ruinAt(a), ruinAt(b)],
          width: edit.width,
          state: edit.state,
        });
      }
  }
  return out.sort((a, b) => LEFT[b.state].road - LEFT[a.state].road);
}

export const OLD_ROAD_TUNING = {
  /** The road was kept or lost a stretch of about so long at a time (m), and one fades into the next over so much. */
  stretch: 220,
  fade: 14,
  /**
   * How much is left of a stretch that was kept, and of one the plow or the forest took: there the
   * strip of its bed still shows, and hardly a stone in it.
   */
  kept: [0.65, 1],
  gone: 0.25,
  /** Between two milestones, and between two kerbstones of one side where all stand (m). */
  mile: 1000,
  kerb: 9,
  /** In a stretch that is gone a stone still stands about every so often (m). */
  lone: 70,
  /** Moss on the stones, by the state of the road. */
  moss: { standing: 0.1, weathered: 0.3, broken: 0.45, overgrown: 0.7, buried: 0.7 },
  /** The stones of so long a stretch are laid together (m). */
  site: 800,
} as const;

/** What the years have left of a line: how much of the road, and the stones beside it. */
export interface RoadLeft {
  line: { points: Float64Array; left: Float32Array };
  stones: Stone[];
}

/**
 * What is left of piece `piece` of `road`, whose line runs through `points` (unit directions). The
 * same line gives the same stretches and stones; the pieces before and after it throw dice of their own.
 */
export function roadLeft(
  seed: string,
  road: Pick<OldRoad, 'id' | 'part' | 'width' | 'state'>,
  piece: number,
  points: readonly Readonly<Vec3d>[],
  radius: number,
): RoadLeft {
  const T = OLD_ROAD_TUNING;
  const r = rng(seed, 'old road').fork(`${road.id}/${road.part}/${piece}`);
  const left = LEFT[road.state];
  const s = [0];
  for (let i = 1; i < points.length; i++)
    s.push(s[i - 1] + points[i].distanceTo(points[i - 1]) * radius);
  const total = s[s.length - 1];
  let i = 1;
  const at = (m: number): Vec3d => {
    while (i > 1 && s[i - 1] > m) i--;
    while (i < s.length - 1 && s[i] < m) i++;
    const t = s[i] > s[i - 1] ? clamp((m - s[i - 1]) / (s[i] - s[i - 1]), 0, 1) : 0;
    return points[i - 1]
      .clone()
      .scale(1 - t)
      .addScaled(points[i], t)
      .normalize();
  };

  // The stretches, and how much is left where one meets the next.
  const stretches: { from: number; to: number; left: number; kept: boolean }[] = [];
  for (let from = 0; from < total;) {
    const long = T.stretch * r.range(0.5, 2);
    const to = total - from - long < T.stretch / 2 ? total : from + long;
    const kept = r.nextFloat() < left.road;
    const share = kept ? r.range(...T.kept) * lerp(1, left.bank, 0.4) : T.gone;
    stretches.push({ from, to, left: share, kept });
    from = to;
  }
  const cuts = new Map<number, number>();
  stretches.forEach((x, k) => {
    // Both ends of a piece are whole enough to meet the next one's.
    cuts.set(x.from + (k === 0 ? 0 : T.fade / 2), x.left);
    cuts.set(x.to - (x.to === total ? 0 : T.fade / 2), x.left);
  });
  const leftAt = (m: number): number => {
    const x = stretches.find((q) => m <= q.to) ?? stretches[stretches.length - 1];
    return x.left;
  };
  const stops = [...s.map((m) => [m, leftAt(m)] as const), ...cuts].sort((a, b) => a[0] - b[0]);
  const line = {
    points: Float64Array.from(
      stops.flatMap(([m]) => {
        const d = at(m);
        return [d.x, d.y, d.z];
      }),
    ),
    left: Float32Array.from(stops, ([, l]) => l),
  };

  const placed: { m: number; stone: Stone }[] = [];
  const beside = (m: number, off: number): { dir: Vec3d; heading: number } => {
    const [a, b] = [at(Math.max(0, m - 3)), at(Math.min(total, m + 3))];
    const heading = headingTo(a, b);
    const d = at(m);
    // To the right of the way: its heading and a quarter turn.
    const east = offsetBy(d, 1, 0, radius);
    const north = offsetBy(d, 0, 1, radius);
    const way = b.clone().sub(a);
    const x = way.dot(east) - way.dot(d);
    const y = way.dot(north) - way.dot(d);
    const len = Math.sqrt(x * x + y * y) || 1;
    return { dir: offsetBy(d, (off * y) / len, (-off * x) / len, radius), heading };
  };
  const put = (
    m: number,
    off: number,
    size: [number, number, number],
    lean: number,
    shape: Stone['shape'],
    what: Stone['what'],
    turn = 0,
  ): void => {
    const { dir, heading } = beside(m, off);
    const stone: Stone = { dir: [dir.x, dir.y, dir.z], heading: heading + turn, size, lean, shape, what }; // prettier-ignore
    placed.push({ m, stone });
  };
  const edge = road.width / 2 + 0.15;
  for (const x of stretches) {
    if (!x.kept) {
      for (let m = x.from + T.lone * r.range(0.3, 1); m < x.to; m += T.lone * r.range(0.6, 1.4))
        put(
          m,
          (r.nextFloat() < 0.5 ? -1 : 1) * edge * r.range(0.9, 1.3),
          [r.range(0.7, 1.2), r.range(0.4, 0.6), r.range(0.35, 0.7)],
          r.range(-0.3, 0.3),
          'boulder',
          'kerb',
          r.range(-0.6, 0.6),
        );
      continue;
    }
    for (const side of [-1, 1])
      for (let m = x.from + T.kerb * r.nextFloat(); m < x.to; m += T.kerb * r.range(0.8, 1.2)) {
        if (r.nextFloat() > 0.25 + 0.45 * left.walls) continue;
        put(
          m,
          side * edge * r.range(0.96, 1.08),
          [r.range(0.8, 1.5), r.range(0.3, 0.45), r.range(0.2, 0.4) * lerp(1, left.tall, 0.5)],
          r.range(-0.15, 0.15),
          'boulder',
          'kerb',
          r.range(-0.1, 0.1),
        );
      }
  }
  const side = road.id % 2 === 0 ? 1 : -1;
  for (let m = T.mile / 2; m < total; m += T.mile)
    if (r.nextFloat() < 0.5 + 0.5 * left.tall)
      put(
        m,
        side * (edge + 1.4),
        [0.6, 0.42, r.range(1, 1.7) * lerp(1, left.tall, 0.4)],
        r.range(0.02, 0.3) * (1.3 - left.tall),
        'standing',
        'milestone',
      );
  // In the order of the way, so that those which stand together are laid together (`roadSites`).
  const stones = placed.sort((a, b) => a.m - b.m).map((x) => x.stone);
  return { line, stones };
}

/** A lot of a road's stones as a site of the world view's. */
export interface RoadSite {
  key: string;
  at: [number, number, number];
  reach: number;
  lay(ground: Required<Ground>): Generator<
    void,
    | {
        dir: [number, number, number];
        radius: number;
        operators: [];
        stones: Stone[];
        look: { moss: number };
      }
    | string
  >;
}

/** The stones of a piece as sites, each a stretch of the road: none stands in water or in a town. */
export function roadSites(
  key: string,
  stones: readonly Stone[],
  radius: number,
  moss = 0,
): RoadSite[] {
  const lots = new Map<string, Stone[]>();
  // In the order of the way: a lot ends once it is `site` m from its first.
  let lot: Stone[] = [];
  const far = (a: Stone, b: Stone): number =>
    new Vec3d(...a.dir).distanceTo(new Vec3d(...b.dir)) * radius;
  for (const stone of stones) {
    if (lot.length === 0 || far(lot[0], stone) > OLD_ROAD_TUNING.site) {
      lot = [];
      lots.set(`${key}-${lots.size}`, lot);
    }
    lot.push(stone);
  }
  return [...lots].map(([name, own]) => {
    const middle = own
      .reduce((sum, x) => sum.add(new Vec3d(...x.dir)), new Vec3d(0, 0, 0))
      .normalize();
    const reach = Math.max(...own.map((x) => middle.distanceTo(new Vec3d(...x.dir)))) * radius + 5;
    const at: [number, number, number] = [middle.x, middle.y, middle.z];
    return {
      key: name,
      at,
      reach,
      *lay(ground) {
        const left: Stone[] = [];
        for (const x of own) {
          const d = new Vec3d(...x.dir);
          yield* ground.prepare(d, 20);
          if (!ground.wet(d) && !ground.taken(d, 0)) left.push(x);
          yield;
        }
        if (left.length === 0) return 'water, a town or a road of today has all of its ground';
        return { dir: at, radius: reach, operators: [], stones: left, look: { moss } };
      },
    };
  });
}

/** What a mark's site came to: where it stands, with its gates, or why it stands nowhere. */
type Placed = { dir: readonly number[]; gates?: readonly (readonly number[])[] } | string | null;

/**
 * What the engine asks of whoever lays the old roads (`OldWayHost`): a road ends at the ruin's gate
 * nearest to where it comes from, and each piece is what `roadLeft` leaves of it. `placed` lays the
 * ruin a road leads to, by its key.
 */
export function roadHost(
  roads: readonly OldRoad[],
  seed: string,
  radius: number,
  placed: (key: string) => Promise<Placed>,
): {
  endAt(key: string, toward: Readonly<Vec3d>): Promise<Vec3d | null>;
  dress(
    piece: { way: number; piece: number },
    points: readonly Vec3d[],
  ): { line: RoadLeft['line']; sites: RoadSite[] };
} {
  return {
    endAt: async (key, toward) => {
      const got = await placed(key);
      if (!got || typeof got === 'string') return null;
      const gates = got.gates?.length ? got.gates : [got.dir];
      return gates
        .map((g) => new Vec3d(g[0], g[1], g[2]))
        .reduce((a, b) => (b.distanceTo(toward) < a.distanceTo(toward) ? b : a));
    },
    dress: ({ way, piece }, points) => {
      const road = roads[way];
      const { line, stones } = roadLeft(seed, road, piece, points, radius);
      return {
        line,
        sites: roadSites(
          `road-${road.id}-${road.part}-${piece}`,
          stones,
          radius,
          OLD_ROAD_TUNING.moss[road.state],
        ),
      };
    },
  };
}
