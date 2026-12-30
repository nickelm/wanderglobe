/**
 * The record's aqueducts on the ground (WP-3.14, P-080). The history says which town had its water
 * brought from the hills and what became of it; the way from the spring is found here, on the land
 * round the town (`waterLine.ts`), and built bay by bay on its finest ground: arches where the
 * channel stands high, a wall where it stands low, nothing but its shafts where it runs under the
 * ground. The channel's height comes from its length alone, so it falls all the way.
 *
 * To the world view an aqueduct is one site that lays no stone: it finds the line, and names the
 * sites that stand along it, each a stretch of some 600 m (`LaidSite.more`).
 */
import { rng, Vec3d } from '@nickelm/wanderglobe/core';
import type { Rng } from '@nickelm/wanderglobe/core';
import { clamp } from '../maths';
import type { HistoryRecord, TraceState } from '../record/types';
import type { HistorySnapshot } from '../snapshot/format';
import { lookOf, MARK_TUNING } from './marks';
import type { Mark, MarkLook } from './marks';
import { markKey } from './oldRoads';
import { headingTo, offsetBy } from './site';
import type { Ground } from './site';
import { LINE_TUNING, waterLine } from './waterLine';
import type { WaterLine } from './waterLine';
import type { Stone } from './writer';

/** What an open world keeps of an aqueduct: plain data, without the record. */
export interface Aqueduct {
  /** The trace's id: with the seed, what its dice are thrown from. */
  id: number;
  name: string;
  /** The town's place, as the record has it, and its ruin's mark where nobody lives there, else −1. */
  dir: [number, number, number];
  ruin: number;
  /** Whether water runs in it today; if not, what is left of it, and whether an army broke it. */
  runs: boolean;
  state: TraceState;
  cut: boolean;
  look: MarkLook;
}

export const AQUEDUCT = {
  /** A bay from pier to pier (m), and how many are laid together. */
  bay: 12,
  bays: 50,
  /** The channel with its slabs, an arch's bay, and from one row of arches to the next (m, downward). */
  channel: 1.5,
  arch: 6.2,
  row: 16,
  /** Over so much ground there is a wall, over so much an arch, over so much another row (m). */
  wall: 0.6,
  open: 5.6,
  more: 5.5,
  /** How long a pier is, and how thick the rows are from the top (m). */
  pier: 3.2,
  thick: [2.6, 3.4, 4.2],
  /** How much longer than its bay an arch is, so no light falls through between two (m). */
  join: 0.24,
  /** How far a pier goes into the ground (m). */
  foot: 2,
  /** Over a road one arch spans the bays whose piers would stand on it, so many at most, where it is so high (m). */
  road: 7.5,
  span: 4,
  /** Every so many bays under the ground there is a shaft. */
  shaft: 6,
  /** How far from the town's houses it ends, and from a ruin's walls (m). */
  outside: 40,
  /** From how far it is drawn (m). */
  seen: 6000,
  /** How far trees keep off, where somebody keeps them off and where nobody does (m). */
  trees: [9, 4.5],
  /** How far a line keeps from other towns' houses and other ruins (m). */
  apart: 150,
  /** The share of its bays that fell, by its state, and how many fell together. */
  fallen: { standing: 0.12, weathered: 0.3, broken: 0.5, overgrown: 0.62, buried: 0.82 },
  together: [2, 12],
  /** An army's gap, in bays. */
  gap: [6, 14],
} as const;

/** The aqueducts of the record; `marks` are its ruins as they are laid. */
export function aqueductsIn(
  record: HistoryRecord,
  marks: readonly Mark[],
  land?: Pick<HistorySnapshot, 'regions'>,
): Aqueduct[] {
  const armies = (event: number): boolean =>
    record.events[event].kind === 'siege' || record.events[event].kind === 'settlement-sacked';
  return record.traces.flatMap((t): Aqueduct[] => {
    if (t.edit.call !== 'addAqueduct') return [];
    const town = record.settlements[t.settlement];
    const dead = town.states[town.states.length - 1].state === 'ruined';
    const ruin = dead
      ? record.traces.find((x) => x.settlement === town.id && x.edit.call === 'addRuin')
      : undefined;
    const end = t.left < 0 ? null : record.events[t.cause];
    return [
      {
        id: t.id,
        name: record.names[t.name].text,
        dir: ruin ? ruin.dir : town.dir,
        ruin: ruin && marks.some((m) => m.id === ruin.id) ? ruin.id : -1,
        runs: t.left < 0,
        state: t.state,
        cut:
          end?.kind === 'aqueduct-lost' && end.because.some((b) => 'event' in b && armies(b.event)),
        look: lookOf(record, t, land?.regions.moisture[t.region] ?? MARK_TUNING.damp[1]),
      },
    ];
  });
}

/** A laid site as this writer makes one, and a site of its own. */
export interface AqueductLaid {
  dir: [number, number, number];
  radius: number;
  operators: [];
  stones: Stone[];
  look?: MarkLook;
  clear?: { a: [number, number, number]; b: [number, number, number]; reach: number }[];
  more?: AqueductSite[];
}
export interface AqueductSite {
  key: string;
  at: [number, number, number];
  reach: number;
  seen?: number;
  after?: string[];
  lay(ground: Ground): Generator<void, AqueductLaid | string>;
}

/** A town of today: where it is, and how far its houses reach (m). */
export interface TownToday {
  dir: Readonly<Vec3d>;
  radius: number;
}

export const aqueductKey = (id: number): string => `aqueduct-${id}`;

/** The share of an arch's length that each of its feet takes, in its model (`site-arch`). */
const BAY_PIER = 0.133;
const PI = Math.PI;
const plain = (d: Readonly<Vec3d>): [number, number, number] => [d.x, d.y, d.z];

/**
 * The aqueducts as the world view's sites. `towns` are those of the open world, `marks` the ruins
 * it keeps clear of, and `standing` tells where the ruin of a key came to stand.
 */
export function aqueductSites(
  aqueducts: readonly Aqueduct[],
  seed: string,
  radius: number,
  towns: readonly TownToday[],
  marks: readonly Mark[],
  standing: (key: string) => { dir: readonly [number, number, number]; radius: number } | string | null, // prettier-ignore
): AqueductSite[] {
  return aqueducts.map((a) => {
    const at = new Vec3d(...a.dir);
    // The history knows its towns by the places it gave them; the world view by where they are.
    let town: TownToday | null = null;
    if (a.ruin < 0)
      for (const t of towns) if (!town || t.dir.distanceTo(at) < town.dir.distanceTo(at)) town = t;
    const middle = town ? new Vec3d(town.dir.x, town.dir.y, town.dir.z) : at;
    return {
      key: aqueductKey(a.id),
      at: plain(middle),
      reach: LINE_TUNING.reach + 400,
      after: a.ruin < 0 ? undefined : [markKey(a.ruin)],
      *lay(ground) {
        const ruin = a.ruin < 0 ? null : standing(markKey(a.ruin));
        const stood = ruin && typeof ruin !== 'string' ? ruin : null;
        const center = stood ? new Vec3d(...stood.dir) : middle;
        const near = (d: Readonly<Vec3d>): boolean => {
          const far = d.distanceTo(center) * radius;
          return far > 1 && far < 1.5 * LINE_TUNING.reach;
        };
        const others = [
          ...towns.filter((t) => t !== town && near(t.dir)),
          ...marks
            .filter((m) => m.id !== a.ruin)
            .map((m) => ({ dir: new Vec3d(...m.dir), radius: m.edit.radius }))
            .filter((m) => near(m.dir)),
        ];
        const edge = (town?.radius ?? stood?.radius ?? 100) + AQUEDUCT.outside;
        const course = yield* findCourse(a, seed, ground, center, edge, others);
        if (!course) return 'no hill within reach stands high enough for a spring';
        const more: AqueductSite[] = [];
        for (let from = 0; from < course.bays.length; from += AQUEDUCT.bays)
          more.push(stretch(a, seed, course, from, radius));
        return { dir: plain(center), radius: 0, operators: [], stones: [], more };
      },
    };
  });
}

/** One bay of the line: its middle, its length, and its top (m over the sea). */
export interface Bay {
  /** In meters east and north of the town, and the way it runs from there, a unit vector. */
  x: number;
  y: number;
  ex: number;
  ey: number;
  /** The same way as a heading where the bay stands (rad): north is another there than in the town. */
  heading: number;
  long: number;
  top: number;
  /** Whether it still stands. */
  whole: boolean;
}
export interface Course {
  center: Vec3d;
  line: WaterLine;
  bays: Bay[];
}

/** The line, cut into bays from the town to where the water comes out of the hill. */
export function* findCourse(
  a: Pick<Aqueduct, 'id' | 'runs' | 'state' | 'cut'>,
  seed: string,
  ground: Ground,
  center: Readonly<Vec3d>,
  edge: number,
  others: readonly TownToday[] = [],
): Generator<void, Course | null> {
  const R = ground.radius;
  const at = (x: number, y: number): Vec3d => offsetBy(center, x, y, R);
  const r = rng(seed, 'aqueduct').fork(String(a.id));
  const land = ground.land ?? ((d) => ({ height: ground.height(d), wet: ground.wet(d) }));
  const line = yield* waterLine(
    {
      land: (x, y) => land(at(x, y)),
      barred: (x, y) => {
        if (others.length === 0) return false;
        const d = at(x, y);
        return others.some((t) => t.dir.distanceTo(d) * R < t.radius + AQUEDUCT.apart);
      },
      way: (x, y) => ground.way?.(at(x, y), 5) ?? false,
    },
    edge,
    r.nextFloat(),
  );
  if (!line) return null;
  const bays = yield* baysOf(line, ground, at);
  if (!a.runs) fell(bays, a, r);
  return { center: new Vec3d(center.x, center.y, center.z), line, bays };
}

function* baysOf(
  { points, low, fall }: WaterLine,
  ground: Ground,
  at: (x: number, y: number) => Vec3d,
): Generator<void, Bay[]> {
  const runs = points.slice(1).map(([bx, by], i) => {
    const [ax, ay] = points[i];
    const long = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
    return { ax, ay, ex: (bx - ax) / long, ey: (by - ay) / long, long };
  });
  // The spring: from the line's end back to where the channel is no deeper than its own height.
  const last = runs[runs.length - 1];
  const before = runs.slice(0, -1).reduce((s, q) => s + q.long, 0);
  const deep = function* (s: number): Generator<void, number> {
    const d = at(last.ax + s * last.ex, last.ay + s * last.ey);
    if (ground.prepare) yield* ground.prepare(d, 10);
    return ground.height(d) - (low + fall * (before + s));
  };
  let end = last.long;
  if ((yield* deep(end)) < 0)
    while (end < last.long + 400 && (yield* deep(end)) < 0) end += AQUEDUCT.bay;
  else while (end > 4 * AQUEDUCT.bay && (yield* deep(end - AQUEDUCT.bay)) >= 0) end -= AQUEDUCT.bay;
  last.long = end;

  const bays: Bay[] = [];
  let way = 0;
  for (const { ax, ay, ex, ey, long: whole } of runs) {
    const n = Math.max(1, Math.round(whole / AQUEDUCT.bay));
    const long = whole / n;
    const heading = headingTo(at(ax, ay), at(ax + ex * whole, ay + ey * whole));
    for (let k = 0; k < n; k++) {
      const s = (k + 0.5) * long;
      const top = low + fall * (way + s);
      bays.push({ x: ax + s * ex, y: ay + s * ey, ex, ey, heading, long, top, whole: true });
    }
    way += whole;
  }
  return bays;
}

/** What the years and an army have brought down. */
function fell(bays: Bay[], a: Pick<Aqueduct, 'state' | 'cut'>, r: Rng): void {
  const A = AQUEDUCT;
  const share = A.fallen[a.state];
  const mean = (A.together[0] + A.together[1]) / 2;
  // Whole and fallen stretches by turns, whose lengths come out at the share.
  for (let k = 0; k < bays.length;) {
    k += Math.round(mean * ((1 - share) / share) * r.range(0.3, 1.7));
    const n = Math.round(r.range(...A.together));
    for (const end = Math.min(bays.length, k + n); k < end; k++) bays[k].whole = false;
    k++;
  }
  if (!a.cut) return;
  const n = Math.round(r.range(...A.gap));
  const from = Math.floor(r.range(0.05, 0.4) * bays.length);
  for (let k = from; k < Math.min(bays.length, from + n); k++) bays[k].whole = false;
}

/** The ground at one end of a bay, and whether a road runs there. */
interface Foot {
  ground: number;
  road: boolean;
}
type Built = 'arch' | 'wall' | 'under' | 'none';

/** The bays from `from` on, `AQUEDUCT.bays` of them, as a site. */
function stretch(a: Aqueduct, seed: string, course: Course, from: number, R: number): AqueductSite {
  const A = AQUEDUCT;
  const { bays, center } = course;
  const to = Math.min(bays.length, from + A.bays);
  const mid = bays[(from + to) >> 1];
  return {
    key: `${aqueductKey(a.id)}/${from / A.bays}`,
    at: plain(offsetBy(center, mid.x, mid.y, R)),
    reach: (0.5 * A.bays + 3) * A.bay * 1.3,
    seen: A.seen,
    lay: (ground) => layStretch(a, seed, course, from, to, ground),
  };
}

function* layStretch(
  a: Aqueduct,
  seed: string,
  { bays, center }: Course,
  from: number,
  to: number,
  ground: Ground,
): Generator<void, AqueductLaid | string> {
  const A = AQUEDUCT;
  const R = ground.radius;
  const r = rng(seed, 'aqueduct').fork(`${a.id}/${from}`);
  const at = (x: number, y: number): Vec3d => offsetBy(center, x, y, R);
  const along = (b: Bay, s: number, side = 0): Vec3d =>
    at(b.x + s * b.ex + side * b.ey, b.y + s * b.ey - side * b.ex);
  const read = function* (d: Vec3d, size: number): Generator<void, Foot> {
    if (ground.prepare) yield* ground.prepare(d, 10);
    return { ground: ground.height(d), road: ground.way?.(d, size) ?? false };
  };

  // The ground under the bays and under the piers between them, as far beyond either end as a road's
  // arch may span: pier k stands at the town's end of bay k.
  const [lo, hi] = [Math.max(0, from - A.span), Math.min(bays.length, to + A.span)];
  const piers = new Map<number, Foot>();
  const under = new Map<number, Foot>();
  for (let k = lo; k < hi; k++) {
    piers.set(k, yield* read(along(bays[k], -bays[k].long / 2), A.pier / 2));
    under.set(k, yield* read(along(bays[k], 0), 4));
    yield;
  }
  if (hi === bays.length)
    piers.set(hi, yield* read(along(bays[hi - 1], bays[hi - 1].long / 2), A.pier / 2));
  const pier = (k: number): Foot | undefined => piers.get(k);
  /**
   * The bays one arch spans round bay k, from pier i to pier j, because the piers between them would
   * stand on a road; null where there is none, and none is needed or none is high enough.
   */
  const spanAt = (k: number): [i: number, j: number] | null => {
    let [i, j] = [k, k + 1];
    while (i > lo && pier(i)?.road) i--;
    while (j < hi && pier(j)?.road) j++;
    if (j - i < 2 || j - i > A.span || pier(i)?.road !== false || pier(j)?.road !== false)
      return null;
    for (let q = i; q < j; q++) if (bays[q].top - under.get(q)!.ground < A.road) return null;
    return [i, j];
  };
  const builtAt = (k: number): Built => {
    const [p, m, q] = [pier(k), under.get(k), pier(k + 1)];
    if (!p || !m || !q) return 'none';
    const h = bays[k].top - m.ground;
    if (Math.max(h, bays[k].top - p.ground, bays[k].top - q.ground) < A.wall) return 'under';
    if (p.road || q.road) return spanAt(k) ? 'arch' : 'none';
    return h >= A.open ? 'arch' : m.road ? 'none' : 'wall';
  };
  /** Rows of arches under the first that bay k has. */
  const rowsAt = (k: number): number => {
    if (builtAt(k) !== 'arch') return 0;
    const h = bays[k].top - A.channel - under.get(k)!.ground;
    if (spanAt(k)) return 0;
    return clamp(Math.floor((h - A.more) / A.row), 0, A.thick.length - 1);
  };

  const stones: Stone[] = [];
  const put = (
    d: Vec3d,
    heading: number,
    size: [number, number, number],
    shape: Stone['shape'],
    top: number,
    g: number,
  ): void => {
    stones.push({ dir: plain(d), heading, size, lean: 0, shape, stands: { top, ground: g }, what: 'aqueduct' }); // prettier-ignore
  };
  /** From its top down into the ground. */
  const block = (d: Vec3d, heading: number, long: number, thick: number, top: number, g: number): void => {
    if (top > g - A.foot / 2) put(d, heading, [long, thick, top - g + A.foot], 'block', top, g);
  }; // prettier-ignore
  const rubble = function* (b: Bay, high: number): Generator<void> {
    for (let n = Math.round(r.range(0, 1.5) + clamp(high / 8, 0, 1.6)); n > 0; n--) {
      const d = along(b, r.range(-0.5, 0.5) * b.long, r.range(-1, 1) * (2 + 0.35 * high));
      if (ground.prepare) yield* ground.prepare(d, 10);
      if (ground.way?.(d, 2)) continue;
      const [g, h] = [ground.height(d), r.range(0.4, 1.3)];
      put(d, r.range(0, PI), [h * r.range(1.2, 2.2), h * r.range(1, 1.6), (4 / 3) * h], 'boulder', g + h, g); // prettier-ignore
    }
  };

  const clear: AqueductLaid['clear'] = [];
  for (let k = from; k < to; k++) {
    const b = bays[k];
    const m = under.get(k)!;
    const built = builtAt(k);
    const middle = along(b, 0);
    const foot = along(b, -b.long / 2);
    const [left, right] = [k > 0 ? builtAt(k - 1) : 'none', built];
    const span = spanAt(k);
    const over = b.top - A.channel;

    const p = pier(k)!;
    const joint = k > 0 ? (bays[k - 1].top + b.top) / 2 : b.top;
    const stood = b.whole || (k > 0 && bays[k - 1].whole);
    if (span?.[0] === k && bays.slice(...span).some((x) => x.whole)) {
      // One arch over the road, from the pier here to the next that stands clear of it.
      const end = bays[span[1] - 1];
      const other = along(end, end.long / 2);
      const middleOf = foot.clone().add(other).normalize();
      const long = foot.distanceTo(other) * R;
      const heading = headingTo(middleOf, other);
      const top = (b.top + end.top) / 2;
      const least = Math.min(
        ...bays.slice(...span).map((x, n) => x.top - under.get(k + n)!.ground),
      );
      const tall = clamp(least - A.channel - 1, A.arch, A.arch + 4 * (span[1] - span[0] - 1));
      put(middleOf, heading, [long + A.join, A.thick[0], tall], 'arch', top - A.channel, m.ground);
      put(
        middleOf,
        heading,
        [long + A.join, A.thick[0] - 0.3, A.channel],
        'conduit',
        top,
        m.ground,
      );
      // Its feet are longer than half a pier: what stands under them besides.
      const more = BAY_PIER * long - A.pier / 2;
      for (const [at0, to0] of [
        [foot, other],
        [other, foot],
      ] as const) {
        const d = at0
          .clone()
          .addScaled(to0.clone().sub(at0), (A.pier / 2 + more / 2) / long)
          .normalize();
        if (ground.prepare) yield* ground.prepare(d, 10);
        block(d, heading, more, A.thick[0], top - A.channel - tall, ground.height(d));
      }
    }
    // Where the line bends a square post fills the corner, up past the channel.
    const bends = k > 0 && bays[k - 1].ex * b.ex + bays[k - 1].ey * b.ey < 0.9985;
    const post = (n: number): [long: number, thick: number] =>
      bends ? [A.thick[n] + 0.8, A.thick[n] + 0.8] : [A.pier, A.thick[n]];
    if (!p.road && (left === 'arch' || right === 'arch')) {
      const spring = joint - A.channel - A.arch;
      const rows = Math.max(k > 0 ? rowsAt(k - 1) : 0, rowsAt(k));
      // Where both its arches fell it was left to the frost, down to the arches below that rest on it.
      const share = stood ? 1 : r.range(-0.2, 1);
      const rest = rows > 0 ? spring - A.row : -Infinity;
      const top = Math.max(p.ground + (spring - p.ground) * share, rest);
      const whole = bends && bays[k - 1].whole && b.whole;
      if (share > 0.1) block(foot, b.heading, ...post(0), whole ? joint + 0.2 : top, p.ground);
      for (let n = 1; n <= rows; n++) {
        const up = bends ? A.arch : 0;
        block(foot, b.heading, ...post(n), Math.min(top, spring - n * A.row + up), p.ground);
      }
    } else if (bends && !p.road && left === 'wall' && right === 'wall' && bays[k - 1].whole && b.whole)
      block(foot, b.heading, ...post(0), joint + 0.2, p.ground); // prettier-ignore

    if (built === 'under') {
      if (k % A.shaft === 0 && !m.road && (a.runs || r.chance(0.5)))
        put(middle, b.heading, [1.7, 1.7, 1.6], 'block', m.ground + 0.7, m.ground);
    } else if (built === 'arch' && !span) {
      for (let n = 1; n <= rowsAt(k); n++)
        put(
          middle,
          b.heading,
          [b.long + A.join, A.thick[n], A.arch],
          'arch',
          over - n * A.row,
          m.ground,
        );
      if (b.whole) {
        put(middle, b.heading, [b.long + A.join, A.thick[0], A.arch], 'arch', over, m.ground);
        if (a.runs || r.chance(0.9 - 0.5 * A.fallen[a.state]))
          put(
            middle,
            b.heading,
            [b.long + A.join, A.thick[0] - 0.3, A.channel],
            'conduit',
            b.top,
            m.ground,
          );
      } else {
        const size: [number, number, number] = [b.long, A.thick[0], A.arch];
        if (k > 0 && bays[k - 1].whole && left === 'arch')
          put(middle, b.heading, size, 'arch-broken', over, m.ground);
        if (bays[k + 1]?.whole && builtAt(k + 1) === 'arch')
          put(middle, b.heading + PI, size, 'arch-broken', over, m.ground);
        yield* rubble(b, over - m.ground);
      }
    } else if (built === 'wall') {
      const low = Math.min(p.ground, m.ground, pier(k + 1)!.ground);
      if (b.whole) {
        block(middle, b.heading, b.long + A.join, A.thick[0] - 0.5, over, low);
        put(
          middle,
          b.heading,
          [b.long + A.join, A.thick[0] - 0.3, A.channel],
          'conduit',
          b.top,
          m.ground,
        );
      } else {
        const h = Math.max(0.4, (b.top - m.ground) * r.range(0.1, 0.7));
        put(middle, b.heading, [b.long, A.thick[0] - 0.7, (4 / 3) * h], 'wall', m.ground + h, m.ground); // prettier-ignore
        yield* rubble(b, 2);
      }
    }
    if (built === 'arch' || built === 'wall')
      clear.push({
        a: plain(foot),
        b: plain(along(b, b.long / 2)),
        reach: a.runs ? A.trees[0] : A.trees[1],
      });
    yield;
  }

  if (from === 0) {
    // The tower at the town's edge, where the water comes down.
    const b = bays[0];
    const d = along(b, -b.long / 2 - 2.2);
    const g = pier(0)!.ground;
    if (a.runs || r.chance(0.6)) {
      block(d, b.heading, 5.6, 5.6, b.top + 0.8, g);
      put(d, b.heading, [6.4, 6.4, 0.7], 'conduit', b.top + 1.5, g);
    } else yield* rubble(b, 12);
  }
  if (to === bays.length) {
    // The spring's house, open toward the town, its back in the hill.
    const b = bays[to - 1];
    const e = b.long / 2;
    const g = b.top;
    const old = a.runs ? 0 : A.fallen[a.state];
    for (const side of [-1, 1])
      if (r.chance(1 - 0.5 * old))
        block(along(b, e + 2.6, 2.4 * side), b.heading, 5.2, 0.8, g + 2.6 * r.range(1 - old, 1), g - 1); // prettier-ignore
    block(along(b, e + 5.4), b.heading, 0.8, 5.6, g + 2.6, g - 1);
    if (r.chance(1 - old)) put(along(b, e + 2.8), b.heading, [6.4, 6.4, 0.6], 'conduit', g + 3.2, g); // prettier-ignore
    clear.push({ a: plain(along(b, 0)), b: plain(along(b, e + 6)), reach: 6 });
  }
  if (stones.length === 0) return 'it runs under the ground here';
  const middle = bays[(from + to) >> 1];
  const dir = at(middle.x, middle.y);
  const radius = 0.5 * (to - from) * A.bay + 40;
  return { dir: plain(dir), radius, operators: [], stones, look: a.look, clear };
}
