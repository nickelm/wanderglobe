/**
 * From a trail's nodes to the line that is kept (WP-2.124): small zigzags straightened, corners
 * rounded, a road or path beside it joined, what is left of sharp turns eased, each part footpath or
 * goat path, thinned and rounded as the alignment record rounds it (`packAlignments`), and that line
 * read once more every meter. A new chord is taken only where it passes the search's own read.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { thin } from '../networks/link';
import { LAY, PASS, PATH_LIMITS } from './layGround';
import type { BadPlace, LayGround, PassLimits } from './layGround';
import { planeDistance } from './layNear';
import type { RailIndex, RailSpot } from './layNear';

export const LAY_LINE = {
  /** The most points one chord leaves out, and how far it may stray from them (m). */
  skip: 4,
  stray: 3,
  /**
   * What is left of a corner is cut by this share of the shorter leg, at a hairpin at most (m), and
   * the two corners that come of it again.
   */
  corner: 0.4,
  hairpin: 3,
  cuts: 2,
  /** A cut or a move of a point shorter than this is left (m). */
  least: 0.3,
  /**
   * Corners are rounded over points this far apart, this many times, each point at most so far from
   * its own place (m).
   */
  spacing: 6,
  rounds: 20,
  sway: 10,
  /** A corner this near a place that fails in the kept line is not rounded (m). */
  hold: 25,
  /** The grade that a rounded corner may take, steeper than the legs to it. */
  tip: 0.68,
  /**
   * A turn is sharp where the line turns so far (rad) within so many meters: a quarter turn at a
   * radius under 1 m, which a body that looks ahead cuts.
   */
  sharp: 0.5 * Math.PI,
  within: 0.5 * Math.PI,
  /** About such a turn the line is rounded anew, so far to either side (m), as steep as it may be. */
  ease: [
    { reach: 8, times: 4, spacing: 2, rounds: 10, sway: 4, tip: PASS.climb },
    { reach: 20, times: 16, spacing: 2, rounds: 10, sway: 4, tip: PASS.climb },
  ],
  /** A rail is joined where the line runs this long beside it, over this long at each end (m). */
  join: 40,
  blend: 30,
  /**
   * A bend of the rail that the line cuts is taken along the rail: at most so far off it (m), over
   * so much of the line (m), and the rail so many times as long.
   */
  bend: { off: 20, run: 200, longer: 1.5 },
  /** Spacing of a joined line's points (m). */
  step: 6,
  /** A stretch of one class is at least this long (m). */
  run: 60,
} as const;

export type PlanePoint = readonly [number, number];

/** A line's points and which of its segments pass, each read once. */
class Reader {
  private readonly known = new Map<string, boolean>();
  constructor(private readonly ground: LayGround) {}

  passes(a: PlanePoint, b: PlanePoint): boolean {
    const key = `${a[0]},${a[1]},${b[0]},${b[1]}`;
    let ok = this.known.get(key);
    if (ok === undefined) {
      ok = this.ground.passes(a[0], a[1], b[0], b[1], PASS);
      this.known.set(key, ok);
    }
    return ok;
  }
}

/** How a line's corners are rounded (`LAY_LINE.ease`). */
type Rounding = Readonly<Record<'spacing' | 'rounds' | 'sway' | 'tip', number>>;

/** Which points of a line stay where they are. */
type Held = (p: PlanePoint) => boolean;

/** Leaves out points where the chord stays near them. */
function straighten(line: readonly PlanePoint[], read: Reader): PlanePoint[] {
  const out: PlanePoint[] = [line[0]!];
  for (let i = 0; i < line.length - 1;) {
    let j = Math.min(line.length - 1, i + LAY_LINE.skip + 1);
    for (; j > i + 1; j--) {
      const [a, b] = [line[i]!, line[j]!];
      const length = planeDistance(...a, ...b) || 1;
      let stray = 0;
      for (let k = i + 1; k < j; k++) {
        const p = line[k]!;
        const off = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
        stray = Math.max(stray, Math.abs(off) / length);
      }
      if (stray <= LAY_LINE.stray && read.passes(a, b)) break;
    }
    out.push(line[j]!);
    i = j;
  }
  return out;
}

/**
 * Rounds a line's corners as feet wear them: its points, `spacing` m apart, are drawn toward the
 * middle of their neighbors, round after round, wherever both legs of a point still pass and rise
 * no steeper than before, or than a corner may.
 */
function roundOff(
  line: readonly PlanePoint[],
  ground: LayGround,
  read: Reader,
  held: Held,
  how: Rounding = LAY_LINE,
): PlanePoint[] {
  const at: PlanePoint[] = [line[0]!];
  for (let k = 1; k < line.length; k++) {
    const [a, b] = [line[k - 1]!, line[k]!];
    const n = Math.round(planeDistance(...a, ...b) / how.spacing);
    const parts: PlanePoint[] = [];
    for (let q = 1; q < n; q++)
      parts.push([a[0] + ((b[0] - a[0]) * q) / n, a[1] + ((b[1] - a[1]) * q) / n]);
    parts.push(b);
    // Its parts are read at other places than the leg was: where one fails, it stays whole.
    const whole = !parts.every((p, q) => read.passes(q > 0 ? parts[q - 1]! : a, p));
    at.push(...(whole ? [b] : parts));
  }
  const own = [...at];
  const stays = at.map(held);
  const height = at.map((p) => ground.height(...p));
  const grade = (p: PlanePoint, z: number, k: number) =>
    Math.abs(z - height[k]!) / planeDistance(...p, ...at[k]!);
  for (let r = 0; r < how.rounds; r++)
    for (let k = 1; k + 1 < at.length; k++) {
      if (stays[k]) continue;
      const [a, p, c] = [at[k - 1]!, at[k]!, at[k + 1]!];
      let [dx, dy] = [(a[0] + c[0]) / 2 - p[0], (a[1] + c[1]) / 2 - p[1]];
      // Only sideways: along the line there is nothing to round.
      const [ux, uy] = [c[0] - a[0], c[1] - a[1]];
      const along = (dx * ux + dy * uy) / Math.max(1, ux * ux + uy * uy);
      dx -= along * ux;
      dy -= along * uy;
      const steepest = Math.max(how.tip, grade(p, height[k]!, k - 1), grade(p, height[k]!, k + 1));
      for (const share of [0.5, 0.2]) {
        const to: PlanePoint = [p[0] + dx * share, p[1] + dy * share];
        if (planeDistance(...p, ...to) < LAY_LINE.least / 2) break;
        if (planeDistance(...own[k]!, ...to) > how.sway) continue;
        if (planeDistance(...a, ...to) < 1 || planeDistance(...to, ...c) < 1) continue;
        const z = ground.height(...to);
        if (!(Math.max(grade(to, z, k - 1), grade(to, z, k + 1)) <= steepest)) continue;
        if (!read.passes(a, to) || !read.passes(to, c)) continue;
        at[k] = to;
        height[k] = z;
        break;
      }
    }
  return at;
}

/** Cuts each corner once where the line that comes of it passes. */
function cutCorners(line: readonly PlanePoint[], read: Reader, held: Held): PlanePoint[] {
  /** A corner's two new points; null where it stays. */
  const cut: (readonly [PlanePoint, PlanePoint] | null)[] = line.map((b, k) => {
    if (k === 0 || k === line.length - 1 || held(b)) return null;
    const [a, c] = [line[k - 1]!, line[k + 1]!];
    const la = planeDistance(...a, ...b);
    const lc = planeDistance(...b, ...c);
    const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
    const share = LAY_LINE.corner * Math.min(la, lc);
    const r = dot < 0 ? Math.min(LAY_LINE.hairpin, share) : share;
    if (r < LAY_LINE.least) return null;
    const u: PlanePoint = [b[0] - ((b[0] - a[0]) * r) / la, b[1] - ((b[1] - a[1]) * r) / la];
    const v: PlanePoint = [b[0] + ((c[0] - b[0]) * r) / lc, b[1] + ((c[1] - b[1]) * r) / lc];
    return read.passes(u, v) ? [u, v] : null;
  });
  // A leg between two cuts is read at other places than before: where it fails now, both corners
  // stay. Each round leaves fewer cuts, so it ends.
  const ends = (k: number): readonly [PlanePoint, PlanePoint] => cut[k] ?? [line[k]!, line[k]!];
  for (let again = true; again;) {
    again = false;
    for (let k = 1; k < line.length; k++) {
      if (!cut[k - 1] && !cut[k]) continue;
      if (read.passes(ends(k - 1)[1], ends(k)[0])) continue;
      cut[k - 1] = null;
      cut[k] = null;
      again = true;
    }
  }
  return line.flatMap((p, k): PlanePoint[] => (cut[k] ? [...cut[k]] : [p]));
}

/** The sharp turns of a line (`LAY_LINE.sharp`): the first and the last point of each. */
export function sharpTurns(line: readonly PlanePoint[]): [number, number][] {
  const turn = line.map((p, k) => {
    if (k === 0 || k === line.length - 1) return 0;
    const [a, c] = [line[k - 1]!, line[k + 1]!];
    const [ux, uy, vx, vy] = [p[0] - a[0], p[1] - a[1], c[0] - p[0], c[1] - p[1]];
    return exact.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  });
  const out: [number, number][] = [];
  for (let i = 1; i < line.length - 1; i++) {
    let [sum, run] = [0, 0];
    for (let j = i; j < line.length - 1; j++) {
      if (j > i) run += planeDistance(...line[j - 1]!, ...line[j]!);
      if (run > LAY_LINE.within) break;
      sum += turn[j]!;
      if (Math.abs(sum) < LAY_LINE.sharp) continue;
      out.push([i, j]);
      i = j;
      break;
    }
  }
  return out;
}

/** A line by places about `spacing` m apart, its own points kept where the way between two fails. */
function evenly(line: readonly PlanePoint[], spacing: number, read: Reader): PlanePoint[] {
  const s = [0];
  for (let k = 1; k < line.length; k++)
    s.push(s[k - 1]! + planeDistance(...line[k - 1]!, ...line[k]!));
  const n = Math.max(1, Math.round(s[s.length - 1]! / spacing));
  const out = [line[0]!];
  for (let q = 1, k = 0, at = 0; q <= n; q++) {
    const end = (s[s.length - 1]! * q) / n;
    while (k < line.length - 2 && s[k + 1]! < end) k++;
    const [a, b] = [line[k]!, line[k + 1]!];
    const t = (end - s[k]!) / (s[k + 1]! - s[k]!);
    const p: PlanePoint =
      q === n ? line[line.length - 1]! : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    if (!read.passes(out[out.length - 1]!, p)) out.push(...line.slice(at + 1, k + 1));
    out.push(p);
    at = k;
  }
  return out;
}

/** Rounds what is left of a line's sharp turns, by shorter steps and as steep as a walker climbs. */
function easeTurns(
  whole: readonly PlanePoint[],
  ground: LayGround,
  read: Reader,
  held: Held,
): PlanePoint[] {
  let line = [...whole];
  for (const how of LAY_LINE.ease) {
    const out: PlanePoint[] = [];
    let from = 0;
    /** The points about the turns, those near each other together. */
    const parts: [number, number][] = [];
    for (const [i, j] of sharpTurns(line)) {
      let [a, b] = [i, j];
      for (let s = 0; a > 0 && s < how.reach; a--) s += planeDistance(...line[a - 1]!, ...line[a]!);
      for (let s = 0; b < line.length - 1 && s < how.reach; b++)
        s += planeDistance(...line[b]!, ...line[b + 1]!);
      const last = parts[parts.length - 1];
      if (last && a <= last[1]) last[1] = Math.max(b, last[1]);
      else parts.push([a, b]);
    }
    for (const [a, b] of parts) {
      const old = line.slice(a, b + 1);
      const badIn = (part: readonly PlanePoint[]) => {
        const bad: BadPlace[] = [];
        for (let k = 1; k < part.length; k++)
          ground.passes(...part[k - 1]!, ...part[k]!, PASS, bad);
        return bad.length;
      };
      let got = old;
      for (let q = 0; q < how.times; q++)
        got = roundOff(evenly(got, how.spacing, read), ground, read, held, how);
      // With a point to either side, which the turn may have moved to.
      const about = (part: readonly PlanePoint[]) =>
        sharpTurns([...line.slice(Math.max(0, a - 1), a), ...part, ...line.slice(b + 1, b + 2)])
          .length;
      out.push(
        ...line.slice(from, a),
        ...(about(got) < about(old) && badIn(got) <= badIn(old) ? got : old),
      );
      from = b + 1;
    }
    line = [...out, ...line.slice(from)];
  }
  return line;
}

const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Moves the line onto a road or path that it runs beside, where that passes. */
function joinRails(line: readonly PlanePoint[], ground: LayGround, read: Reader): PlanePoint[] {
  const { rails } = ground;
  if (rails.empty) return [...line];
  // Points close enough to follow a rail's bends, the line's own among them.
  const fine: { p: PlanePoint; own: boolean; spot: RailSpot | null }[] = [];
  line.forEach((p, k) => {
    if (k > 0) {
      const a = line[k - 1]!;
      const n = Math.ceil(planeDistance(...a, ...p) / LAY_LINE.step);
      for (let q = 1; q < n; q++) {
        const at: PlanePoint = [a[0] + ((p[0] - a[0]) * q) / n, a[1] + ((p[1] - a[1]) * q) / n];
        fine.push({ p: at, own: false, spot: rails.spot(...at) });
      }
    }
    fine.push({ p, own: true, spot: rails.spot(...p) });
  });
  const own = fine.map((f) => f.spot);
  const bent = withBends(fine, rails);
  const out: PlanePoint[] = [];
  /** The run on one rail from `i` on: its last place, and its points on the rail where they pass. */
  const run = (i: number, spots: readonly (RailSpot | null)[]) => {
    const spot = spots[i];
    let j = i;
    if (spot) while (j + 1 < fine.length && spots[j + 1]?.line === spot.line) j++;
    const s = [0];
    for (let k = i + 1; k <= j; k++)
      s.push(s[s.length - 1]! + planeDistance(...fine[k - 1]!.p, ...fine[k]!.p));
    const length = s[s.length - 1]!;
    let laid: PlanePoint[] | null = null;
    if (spot && length >= LAY_LINE.join) {
      laid = fine.slice(i, j + 1).map(({ p }, k): PlanePoint => {
        const w = smooth(Math.min(s[k]!, length - s[k]!) / LAY_LINE.blend);
        const on = spots[i + k]!;
        return [p[0] + (on.x - p[0]) * w, p[1] + (on.y - p[1]) * w];
      });
      // The rail's nearest place may jump at a bend: such a line is left beside it.
      const next = fine.slice(j + 1).find((f) => f.own);
      const whole = [...out.slice(-1), ...laid, ...(next ? [next.p] : [])];
      if (!whole.every((p, k) => k === 0 || read.passes(whole[k - 1]!, p))) laid = null;
    }
    return { j, laid };
  };
  for (let i = 0; i < fine.length;) {
    let { j, laid } = run(i, bent);
    // Where the way round the bends does not pass, the line cuts them as it did.
    if (!laid) ({ j, laid } = run(i, own));
    if (laid) out.push(...laid);
    else for (let k = i; k <= j; k++) if (fine[k]!.own) out.push(fine[k]!.p);
    i = j + 1;
  }
  return out;
}

/** The rail under each place, and through the bends that the line cuts between two places on it. */
function withBends(
  fine: readonly { p: PlanePoint; spot: RailSpot | null }[],
  rails: RailIndex,
): (RailSpot | null)[] {
  const { off, run, longer } = LAY_LINE.bend;
  const spots = fine.map((f) => f.spot);
  for (let i = 1; i < fine.length; i++) {
    const from = fine[i - 1]!.spot;
    if (!from || fine[i]!.spot?.line === from.line) continue;
    const s = [planeDistance(...fine[i - 1]!.p, ...fine[i]!.p)];
    let j = i;
    while (
      j < fine.length &&
      s[j - i]! <= run &&
      fine[j]!.spot?.line !== from.line &&
      rails.spot(...fine[j]!.p, off, from.line)
    ) {
      j++;
      if (j < fine.length) s.push(s[j - i - 1]! + planeDistance(...fine[j - 1]!.p, ...fine[j]!.p));
    }
    const to = fine[j]?.spot;
    const length = s[j - i]!;
    if (to?.line !== from.line || length > run) continue;
    if (Math.abs(to.s - from.s) > longer * length) continue;
    for (let k = i; k < j; k++) {
      const along = from.s + ((to.s - from.s) * s[k - i]!) / length;
      const [x, y] = rails.at(from.line, along);
      spots[k] = { line: from.line, s: along, off: 0, x, y };
    }
    i = j;
  }
  return spots;
}

/**
 * Per point, the class of the way from it to the next: 1 a footpath, on soil that is not steep, 0 a
 * goat path. A run shorter than `LAY_LINE.run` takes its neighbors' class, the shortest first.
 */
export function classesOf(line: readonly PlanePoint[], ground: LayGround): Uint8Array {
  const soft = new Uint8Array(line.length);
  const s: number[] = [0];
  for (let k = 1; k < line.length; k++) {
    const [a, b] = [line[k - 1]!, line[k]!];
    const length = planeDistance(...a, ...b);
    s.push(s[k - 1]! + length);
    const n = Math.max(1, Math.round(length / LAY.lattice));
    let on = 0;
    for (let q = 0; q < n; q++) {
      const x = a[0] + ((b[0] - a[0]) * (q + 0.5)) / n;
      const y = a[1] + ((b[1] - a[1]) * (q + 0.5)) / n;
      if (ground.soft(x, y)) on++;
    }
    soft[k - 1] = 2 * on >= n ? 1 : 0;
  }
  if (line.length > 1) soft[line.length - 1] = soft[line.length - 2]!;
  for (;;) {
    let at = -1;
    let to = -1;
    let least: number = LAY_LINE.run;
    let runs = 0;
    for (let i = 0; i < line.length - 1;) {
      let j = i;
      while (j < line.length - 1 && soft[j] === soft[i]) j++;
      const length = s[j]! - s[i]!;
      runs++;
      if (length < least) {
        least = length;
        at = i;
        to = j;
      }
      i = j;
    }
    if (at < 0 || runs < 2) return soft;
    soft.fill(1 - soft[at]!, at, to);
    soft[line.length - 1] = soft[line.length - 2]!;
  }
}

/**
 * The directions a line comes back with from the alignment record, which keeps its first point and
 * float32 offsets from it (`packAlignments`, `alignedPoint`).
 */
export function storedPoints(points: ArrayLike<number>, radius: number): Float64Array {
  const out = new Float64Array(points.length);
  const o = [points[0]! * radius, points[1]! * radius, points[2]! * radius];
  const d = new Vec3d();
  for (let i = 0; i < points.length; i += 3) {
    const at = (k: number) => o[k]! + Math.fround(points[i + k]! * radius - o[k]!);
    d.set(at(0), at(1), at(2)).normalize();
    out.set([d.x, d.y, d.z], i);
  }
  return out;
}

export interface LaidLine {
  /** Unit directions, the drawn ground there (m), and `classesOf` each. */
  points: Float64Array;
  heights: Float32Array;
  soft: Uint8Array;
  /** Along it, the rises summed, and what of it is steeper than `LAY.grade` (m). */
  length: number;
  climb: number;
  steep: number;
  /** Its sharp turns that no rounding passed for (`sharpTurns`). */
  sharp: number;
  /** The places of the kept line that a walker cannot pass, read every `LAY.check` m. */
  bad: BadPlace[];
}

/** The line that is kept of a way over the ground; `line` in the plane (m). */
export function finishLine(way: readonly PlanePoint[], ground: LayGround): LaidLine {
  const read = new Reader(ground);
  const straight = straighten(way, read);
  const laid = (held: Held): LaidLine => {
    let line = roundOff(straight, ground, read, held);
    for (let k = 0; k < LAY_LINE.cuts; k++) line = cutCorners(line, read, held);
    line = joinRails(line, ground, read);
    return keepLine(easeTurns(line, ground, read, held), ground);
  };
  const best = laid(() => false);
  if (best.bad.length === 0) return best;
  // What is kept is read closer than the way was: a rounded corner that fails there stays as it was.
  const { bad } = best;
  const again = laid((p) => bad.some((b) => planeDistance(...p, b.x, b.y) < LAY_LINE.hold));
  return again.bad.length < bad.length ? again : best;
}

/** Thins a line, and brings back what was left out where the thinned one does not pass. */
function keepLine(line: readonly PlanePoint[], ground: LayGround): LaidLine {
  const { frame } = ground;
  const R = frame.radius;
  const n = line.length;
  // What is kept is read from the ground itself.
  const drawn = ground.drawn();
  const dirs = line.map(([x, y]) => new Vec3d(...frame.toSphere(x, y)));
  const heights = line.map(([x, y]) => drawn.height(x, y));
  const classes = classesOf(line, ground);
  const s = [0];
  const out = { length: 0, climb: 0, steep: 0 };
  for (let k = 1; k < n; k++) {
    const run = planeDistance(...line[k - 1]!, ...line[k]!);
    const rise = heights[k]! - heights[k - 1]!;
    s.push(s[k - 1]! + run);
    out.length += run;
    out.climb += Math.max(0, rise);
    if (Math.abs(rise) > LAY.grade * run) out.steep += run;
  }
  const kept = new Set(thin(dirs, s, heights, (i) => classes[i] !== classes[i - 1], R));
  for (;;) {
    const at = [...kept].sort((a, b) => a - b);
    const points = Float64Array.from(at.flatMap((i) => [dirs[i]!.x, dirs[i]!.y, dirs[i]!.z]));
    const back = storedPoints(points, R);
    // By the search's own limits, a little under a walker's: a body meets the ground at other places.
    const { segments } = checkLine(back, drawn, PASS);
    // The points of a turn that thinning made sharp come back too.
    const sharp = sharpTurns(at.map((i) => line[i]!)).flatMap(([a, b]) =>
      Array.from({ length: b - a + 2 }, (_, k) => a - 1 + k),
    );
    let more = false;
    for (const q of [...segments, ...sharp])
      for (let i = at[q]! + 1; i < at[q + 1]!; i++) {
        kept.add(i);
        more = true;
      }
    if (more) continue;
    const { bad } = checkLine(back, drawn);
    return {
      ...out,
      points,
      heights: Float32Array.from(at, (i) => heights[i]!),
      soft: Uint8Array.from(at, (i) => classes[i]!),
      sharp: sharpTurns(at.map((i) => line[i]!)).length,
      bad,
    };
  }
}

/**
 * Reads a line of unit directions, under the walker's own limits by default: each segment as
 * `LayGround.passes` does, and the strides that lead over its points.
 */
export function checkLine(
  points: ArrayLike<number>,
  ground: LayGround,
  limits: PassLimits = PATH_LIMITS,
): { bad: BadPlace[]; segments: number[] } {
  const bad: BadPlace[] = [];
  const segments: number[] = [];
  const line = Array.from({ length: points.length / 3 }, (_, i) =>
    ground.frame.toPlane(points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!),
  );
  line.forEach((p, i) => {
    const before = bad.length;
    if (i > 0) {
      ground.passes(...line[i - 1]!, ...p, limits, bad);
      if (bad.length > before) segments.push(i - 1);
    } else {
      const first = ground.place(...p, limits);
      if (first) bad.push(first);
    }
    const climb = bad.length > before ? 0 : strideOver(line, i, ground);
    if (climb <= limits.climb) return;
    bad.push({ x: p[0], y: p[1], why: 'climb', value: climb, climb });
    segments.push(i - 1, i);
  });
  return { bad, segments };
}

/** The steepest rise over a stride (rise over run) that leads over a line's inner point `i`. */
function strideOver(line: readonly PlanePoint[], i: number, ground: LayGround): number {
  if (i < 1 || i > line.length - 2) return 0;
  const { stride, stepsWet: steps } = LAY;
  /** The ground so many steps before the point (−1) or after it (1), the point's own first. */
  const side = (way: -1 | 1): number[] => {
    const out = [ground.height(...line[i]!)];
    let at = i;
    let done = 0;
    for (let k = 1; k < steps; k++) {
      const want = (k * stride) / steps;
      for (;;) {
        const next = line[at + way];
        if (!next) return out;
        const length = planeDistance(...line[at]!, ...next);
        if (done + length >= want) {
          const [x, y] = line[at]!;
          const t = (want - done) / length;
          out.push(ground.height(x + (next[0] - x) * t, y + (next[1] - y) * t));
          break;
        }
        done += length;
        at += way;
      }
    }
    return out;
  };
  const [before, after] = [side(-1), side(1)];
  let most = 0;
  for (let k = 1; k < steps; k++) {
    const [a, b] = [before[k], after[steps - k]];
    if (a !== undefined && b !== undefined) most = Math.max(most, Math.abs(b - a) / stride);
  }
  return most;
}
