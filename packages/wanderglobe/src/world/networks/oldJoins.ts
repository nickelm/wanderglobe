/**
 * Where an old way runs beside a road or a track of today it is that road (Niklas, 2027-01-01: two
 * parallel roads in a wood, "one broken and one two ruts"). The two were laid by searches of their own
 * over the same ground, so they follow one line some meters apart. The old way's line bends onto the
 * road of today where it comes beside it, keeps to it, and bends off where they part. Nothing of it is
 * drawn on the way, since today's road lies there.
 *
 * A crossing is no such stretch, and neither is a bridge or a tunnel of today's road: the old way had none.
 */
import { Vec3d } from '../../core/vec3d';
import { alignedPoint } from './alignments';
import type { Alignments } from './alignments';
import { STRUCTURE } from './alignment';
import { NETWORK } from './link';

export const OLD_JOIN = {
  /** An old way this near to a road of today (m), with no more than this between their ways (cosine)... */
  near: 60,
  along: 0.8,
  /** ...for so long is that road; two such stretches so near to one another are one (m). */
  least: 60,
  gap: 120,
  /** The bend onto the road: so long for each meter between the two, and at least so long (m). */
  bend: 2.5,
  bendLeast: 30,
  /** The line is read at places this far apart (m). */
  step: 12,
  /** By something that stands at the way's end it keeps its own line for so long (m). */
  end: 90,
} as const;

export interface JoinedWay {
  points: Vec3d[];
  /** Per point, whether today's road lies there in the old way's stead. */
  gone: boolean[];
}

interface Leg {
  a: Vec3d;
  b: Vec3d;
}

const between = (a: Readonly<Vec3d>, b: Readonly<Vec3d>, t: number, out = new Vec3d()): Vec3d =>
  out
    .copy(a)
    .scale(1 - t)
    .addScaled(b, t);

/** Per link of a record, a ball round its points: the middle, and the reach (unit sphere). */
const balls = new WeakMap<Alignments, { at: Vec3d; reach: number }[]>();
function ballsOf(al: Alignments): { at: Vec3d; reach: number }[] {
  let out = balls.get(al);
  if (out) return out;
  out = [];
  for (let k = 0; k < al.count; k++) {
    const [o, e] = [al.offsets[k]!, al.offsets[k + 1]!];
    const at = alignedPoint(al, k, (o + e) >> 1);
    const p = new Vec3d();
    let reach = 0;
    for (let i = o; i < e; i++) reach = Math.max(reach, alignedPoint(al, k, i, p).distanceTo(at));
    out.push({ at, reach });
  }
  balls.set(al, out);
  return out;
}

/** The legs of today's roads and tracks near a line, by the cells of a grid they pass. */
function legsNear(
  points: readonly Vec3d[],
  today: readonly Alignments[],
  radius: number,
): (d: Readonly<Vec3d>) => readonly Leg[] {
  const reach = OLD_JOIN.near / radius;
  const at = points[points.length >> 1]!;
  const own = Math.max(...points.map((p) => p.distanceTo(at))) + reach;
  const key = (x: number, y: number, z: number): string => `${x},${y},${z}`;
  const cell = (v: number): number => Math.floor(v / reach);
  const grid = new Map<string, Leg[]>();
  // The cells the line itself can ask for, so that a long road beside it costs nothing elsewhere.
  for (const p of points)
    for (let x = -1; x <= 1; x++)
      for (let y = -1; y <= 1; y++)
        for (let z = -1; z <= 1; z++) {
          const k = key(cell(p.x) + x, cell(p.y) + y, cell(p.z) + z);
          if (!grid.has(k)) grid.set(k, []);
        }
  const q = new Vec3d();
  for (const al of today)
    ballsOf(al).forEach((ball, k) => {
      const net = al.network[k]!;
      if (net !== NETWORK.Road && net !== NETWORK.Track) return;
      if (ball.at.distanceTo(at) > ball.reach + own) return;
      for (let i = al.offsets[k]!; i + 1 < al.offsets[k + 1]!; i++) {
        if (al.structure[i] !== STRUCTURE.Corridor || al.structure[i + 1] !== STRUCTURE.Corridor)
          continue;
        const a = alignedPoint(al, k, i);
        const b = alignedPoint(al, k, i + 1);
        const long = a.distanceTo(b);
        if (!(long > 0) || a.distanceTo(at) > own + long) continue;
        const leg = { a, b };
        const n = Math.ceil((2 * long) / reach);
        for (let s = 0; s <= n; s++) {
          between(a, b, s / n, q);
          const lot = grid.get(key(cell(q.x), cell(q.y), cell(q.z)));
          if (lot && lot.at(-1) !== leg) lot.push(leg);
        }
      }
    });
  return (d) => {
    const out = new Set<Leg>();
    for (let x = -1; x <= 1; x++)
      for (let y = -1; y <= 1; y++)
        for (let z = -1; z <= 1; z++)
          for (const leg of grid.get(key(cell(d.x) + x, cell(d.y) + y, cell(d.z) + z)) ?? [])
            out.add(leg);
    return [...out];
  };
}

/**
 * An old way's line (unit directions) as it lies beside the roads and tracks of `today`; null where it
 * keeps to itself. `held`: whether something stands at its first and at its last point.
 */
export function joinToday(
  line: readonly Vec3d[],
  today: readonly Alignments[],
  radius: number,
  held: readonly [boolean, boolean] = [false, false],
): JoinedWay | null {
  const T = OLD_JOIN;
  if (line.length < 2) return null;
  const points = [line[0]!];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const n = Math.max(1, Math.ceil((a.distanceTo(b) * radius) / T.step));
    for (let k = 1; k < n; k++) points.push(between(a, b, k / n).normalize());
    points.push(b);
  }
  const near = legsNear(points, today, radius);
  const s = [0];
  for (let i = 1; i < points.length; i++)
    s.push(s[i - 1]! + points[i]!.distanceTo(points[i - 1]!) * radius);
  const total = s.at(-1)!;

  // Per point the nearest place of a road that goes its way.
  const feet = points.map((p, i): Vec3d | null => {
    if ((held[0] && s[i]! < T.end) || (held[1] && total - s[i]! < T.end)) return null;
    const way = points[Math.min(i + 1, points.length - 1)]!.clone().sub(
      points[Math.max(i - 1, 0)]!,
    );
    const long = way.length();
    let best: Vec3d | null = null;
    let least: number = T.near / radius;
    for (const { a, b } of near(p)) {
      const leg = b.clone().sub(a);
      const len = leg.length();
      if (Math.abs(leg.dot(way)) < T.along * len * long) continue;
      const t = p.clone().sub(a).dot(leg) / (len * len);
      // Square to the leg alone: round the outside of a bend the line goes from foot to foot.
      if (t < 0 || t > 1) continue;
      const foot = a.clone().addScaled(leg, t);
      const off = foot.distanceTo(p);
      if (off < least) [best, least] = [foot, off];
    }
    return best && best.normalize();
  });

  const runs: [number, number][] = [];
  feet.forEach((f, i) => {
    if (!f) return;
    const last = runs.at(-1);
    if (last && s[i]! - s[last[1]]! <= T.gap) last[1] = i;
    else runs.push([i, i]);
  });
  const long = runs.filter(([i, j]) => s[j]! - s[i]! >= T.least);
  if (long.length === 0) return null;

  const gone = points.map(() => false);
  const moved = points.map((p) => p.clone());
  for (const [i, j] of long) {
    // A short break in the run, a bridge or a bend, goes over evenly from foot to foot.
    for (let k = i, a = i; k <= j; k++) {
      const foot = feet[k];
      if (!foot) continue;
      for (let m = a + 1; m < k; m++)
        between(feet[a]!, foot, (s[m]! - s[a]!) / (s[k]! - s[a]!), moved[m]!).normalize();
      moved[k]!.copy(foot);
      a = k;
    }
    for (let k = i; k <= j; k++) gone[k] = (k > i || i === 0) && (k < j || j === points.length - 1);
  }
  long.forEach(([i, j], r) => {
    for (const [end, dir] of [
      [i, -1],
      [j, 1],
    ] as const) {
      const shift = feet[end]!.clone().sub(points[end]!);
      const next = long[r + dir];
      // Two stretches share what lies between them.
      const room = next ? Math.abs(s[dir < 0 ? next[1] : next[0]]! - s[end]!) / 2 : Infinity;
      const bend = Math.min(room, Math.max(T.bendLeast, T.bend * shift.length() * radius));
      for (let k = end + dir; k >= 0 && k < points.length; k += dir) {
        const t = 1 - Math.abs(s[k]! - s[end]!) / bend;
        if (t <= 0) break;
        moved[k]!.addScaled(shift, t * t * (3 - 2 * t)).normalize();
      }
    }
  });
  return { points: moved, gone };
}

/** What is left of a joined way at `d`, a place on its line: nothing where today's road lies. */
export function leftBeside(way: JoinedWay, d: Readonly<Vec3d>): boolean {
  let best = 0;
  let least = Infinity;
  way.points.forEach((p, i) => {
    const off = p.distanceTo(d);
    if (off < least) [best, least] = [i, off];
  });
  return !way.gone[best];
}
