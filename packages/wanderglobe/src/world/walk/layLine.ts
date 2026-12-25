/**
 * From a trail's nodes to the line that is kept (WP-2.124): small zigzags straightened, corners
 * cut, a road or path beside it joined, each part footpath or goat path, thinned and rounded as the
 * alignment record rounds it (`packAlignments`), and that line read once more every 2 m. A new
 * chord is taken only where it passes the same read.
 */
import { Vec3d } from '../../core/vec3d';
import { thin } from '../networks/link';
import { LAY, PASS, PATH_LIMITS } from './layGround';
import type { BadPlace, LayGround } from './layGround';
import { planeDistance } from './layNear';
import type { RailSpot } from './layNear';

export const LAY_LINE = {
  /** The most points one chord leaves out, and how far it may stray from them (m). */
  skip: 4,
  stray: 3,
  /** Corners are cut this often, by this share of the shorter leg, at a hairpin at most (m). */
  cuts: 2,
  corner: 0.25,
  hairpin: 1.5,
  /** A cut shorter than this is left (m). */
  least: 0.3,
  /** A rail is joined where the line runs this long beside it, over this long at each end (m). */
  join: 40,
  blend: 30,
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

/** Cuts each corner once where the line that comes of it passes. */
function cutCorners(line: readonly PlanePoint[], read: Reader): PlanePoint[] {
  /** A corner's two new points; null where it stays. */
  const cut: (readonly [PlanePoint, PlanePoint] | null)[] = line.map((b, k) => {
    if (k === 0 || k === line.length - 1) return null;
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
  const out: PlanePoint[] = [];
  for (let i = 0; i < fine.length;) {
    const spot = fine[i]!.spot;
    let j = i;
    if (spot) while (j + 1 < fine.length && fine[j + 1]!.spot?.line === spot.line) j++;
    const s = [0];
    for (let k = i + 1; k <= j; k++)
      s.push(s[s.length - 1]! + planeDistance(...fine[k - 1]!.p, ...fine[k]!.p));
    const length = s[s.length - 1]!;
    let laid: PlanePoint[] | null = null;
    if (spot && length >= LAY_LINE.join) {
      laid = fine.slice(i, j + 1).map(({ p, spot }, k): PlanePoint => {
        const w = smooth(Math.min(s[k]!, length - s[k]!) / LAY_LINE.blend);
        return [p[0] + (spot!.x - p[0]) * w, p[1] + (spot!.y - p[1]) * w];
      });
      // The rail's nearest place may jump at a bend: such a line is left beside it.
      const next = fine.slice(j + 1).find((f) => f.own);
      const whole = [...out.slice(-1), ...laid, ...(next ? [next.p] : [])];
      if (!whole.every((p, k) => k === 0 || read.passes(whole[k - 1]!, p))) laid = null;
    }
    if (laid) out.push(...laid);
    else for (let k = i; k <= j; k++) if (fine[k]!.own) out.push(fine[k]!.p);
    i = j + 1;
  }
  return out;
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
  /** The places of the kept line that a walker cannot pass, read every 2 m. */
  bad: BadPlace[];
}

/** The line that is kept of a way over the ground; `line` in the plane (m). */
export function finishLine(way: readonly PlanePoint[], ground: LayGround): LaidLine {
  const read = new Reader(ground);
  let line = straighten(way, read);
  for (let k = 0; k < LAY_LINE.cuts; k++) line = cutCorners(line, read);
  line = joinRails(line, ground, read);
  return keepLine(line, ground);
}

/** Thins a line, and brings back what was left out where the thinned one does not pass. */
function keepLine(line: readonly PlanePoint[], ground: LayGround): LaidLine {
  const { frame } = ground;
  const R = frame.radius;
  const n = line.length;
  const dirs = line.map(([x, y]) => new Vec3d(...frame.toSphere(x, y)));
  const heights = line.map(([x, y]) => ground.height(x, y));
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
    const { bad, segments } = checkLine(back, ground);
    let more = false;
    for (const q of segments)
      for (let i = at[q]! + 1; i < at[q + 1]!; i++) {
        kept.add(i);
        more = true;
      }
    if (more) continue;
    return {
      ...out,
      points,
      heights: Float32Array.from(at, (i) => heights[i]!),
      soft: Uint8Array.from(at, (i) => classes[i]!),
      bad,
    };
  }
}

/** Reads a line of unit directions every 2 m under the walker's own limits. */
export function checkLine(
  points: ArrayLike<number>,
  ground: LayGround,
): { bad: BadPlace[]; segments: number[] } {
  const bad: BadPlace[] = [];
  const segments: number[] = [];
  let last: PlanePoint | null = null;
  for (let i = 0; i * 3 < points.length; i++) {
    const p = ground.frame.toPlane(points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!);
    const before = bad.length;
    if (last) ground.passes(...last, ...p, PATH_LIMITS, bad);
    else {
      const first = ground.place(...p, PATH_LIMITS);
      if (first) bad.push(first);
    }
    if (last && bad.length > before) segments.push(i - 1);
    last = p;
  }
  return { bad, segments };
}
