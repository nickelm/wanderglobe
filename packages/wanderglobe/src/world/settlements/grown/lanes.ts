/**
 * Lanes (P-065): when fronts near the heart run out, someone opens a way into the land behind. A
 * lane leaves by a gap kept between two lots, climbs no steeper than it must, turns along the
 * slope or behind the row it came through, and joins another street where one is near. Several
 * courses are tried from every gap; the one that opens the most fronts for its length is taken.
 */
import * as exact from '../../../core/exact';
import { beyondWall, leastDepth, OUTSIDE, plotRule, quarterAt } from './town';
import type { Town } from './town';
import { between } from './links';
import { arcs, onLine, relax, resample } from './lines';
import type { OnLine } from './lines';
import { Land } from './net';
import type { Mouth, Way } from './net';
import { outlying, footOn, layWay, spacingAt, turn, web } from './streets';
import type { StreetRole } from './types';

const LANE = {
  step: 4,
  /** Largest turn per meter (rad): bends of about 18 m. */
  bend: 0.055,
  /** Shortest lane worth opening (m). */
  least: 26,
  /** How far ahead a lane sees a street to join (m). */
  sight: 30,
};

interface Course {
  points: number[];
  end: { way: Way; a: number } | null;
  /** Fronts it opens (m, both sides), and that per meter of lane. */
  gain: number;
  score: number;
  /** Which of several lanes opens first. */
  rank: number;
}

export interface Opening {
  way: Way;
  mouth: Mouth | null;
  side: 0 | 1;
  /** Start point and outward direction (rad). */
  x: number;
  y: number;
  heading: number;
  net: number;
}

/** Every gap and open end a lane could leave by within walking distance `limit`. */
export function openings(t: Town, limit: number): Opening[] {
  const out: Opening[] = [];
  for (const w of t.net.ways) {
    w.sides.forEach((s, k) => {
      if (s.closed) return;
      for (const m of s.mouths) {
        if (m.taken || m.tries > 1) continue;
        let net = t.net.net(w, m.a);
        if (net > limit) continue;
        const o = onLine(w.points, w.arc, m.a);
        if (beyondWall(t, o.x, o.y)) net += OUTSIDE;
        net += outlying(t, o.x, o.y);
        if (net > limit) continue;
        out.push({
          way: w,
          mouth: m,
          side: k as 0 | 1,
          x: o.x,
          y: o.y,
          heading: exact.atan2(o.tx * s.way, -o.ty * s.way),
          net,
        });
      }
    });
    if (w.tip.open && w.tip.tries < 2 && !w.meets[1]) {
      let net = t.net.net(w, w.length);
      if (net > limit) continue;
      const o = onLine(w.points, w.arc, w.length);
      if (beyondWall(t, o.x, o.y)) net += OUTSIDE;
      net += outlying(t, o.x, o.y);
      if (net > limit) continue;
      out.push({
        way: w,
        mouth: null,
        side: 0,
        x: o.x,
        y: o.y,
        heading: exact.atan2(o.ty, o.tx),
        net,
      });
    }
  }
  return out;
}

/** The last course found from an opening, and the box of ground it looked at. */
interface Known {
  course: Course;
  box: [number, number, number, number];
  since: number;
}
const known = new WeakMap<object, Known>();

/** The best course from an opening, looked for again only if ground near it was taken. */
function courseFrom(t: Town, o: Opening): Course | null {
  const key = o.mouth ?? o.way.tip;
  const old = known.get(key);
  if (old && !t.net.touched(old.box, old.since)) return old.course;
  const box: Known['box'] = [o.x, o.y, o.x, o.y];
  const since = t.net.taken.length;
  const course = bestCourse(t, o, box);
  if (course) {
    const e = 58;
    known.set(key, { course, box: [box[0] - e, box[1] - e, box[2] + e, box[3] + e], since });
  } else known.delete(key);
  return course;
}

/** The course from an opening that opens the most fronts, or null; widens `box` by what it saw. */
export function bestCourse(t: Town, o: Opening, box: Known['box']): Course | null {
  let best: Course | null = null;
  const depth = plotRule(t, quarterAt(t, o.way, o.x, o.y, o.net + 30)).depth;
  const row = o.way.halfWidth + 0.55 * depth[0] + 0.45 * depth[1];
  const reach = 0.5 * spacingAt(t, o.net) + 0.9 * depth[1];
  for (const way of [0, 1, -1]) {
    const at = o.mouth ? (way ? row + 5 : 0) : 0;
    const c = follow(t, o, way, at, reach * (way ? 1.7 : 1.5), box);
    if (c && (!best || c.score > best.score)) best = c;
  }
  return best;
}

/** Walks one course: straight on, or turned to a side after `at` meters. */
function follow(
  t: Town,
  o: Opening,
  way: number,
  at: number,
  long: number,
  box: Known['box'],
): Course | null {
  const g = t.ground;
  const net = t.net;
  const rule = t.pack.layout.streets.lane;
  const hw = rule.halfWidth;
  const p: number[] = [o.x, o.y];
  let { x, y } = o;
  let h = o.heading;
  let end: Course['end'] = null;
  const start = o.mouth ? o.way.halfWidth + net.cell : net.cell + 0.5;
  const regular = t.regular;
  let d = 0;
  const passage = o.mouth ? start + plotRule(t, 'homes').depth[1] + 4 : start + 6;
  const steep = t.pack.layout.streets.steps.maxGrade;
  const own = web(t);
  const need = own?.room ?? 26;
  const sway = own?.sway ?? 1;
  let spoiled = false;
  while (d < long) {
    let want = o.heading;
    const gx = g.gx[g.node(x, y)]!;
    const gy = g.gy[g.node(x, y)]!;
    const slope = exact.hypot(gx, gy);
    if (way !== 0 && d >= at) want += (way * Math.PI) / 2;
    if (!regular && slope > 0.02) {
      if (d >= at && way !== 0) {
        // Along the contour, the more the steeper.
        const c = exact.atan2(gx, -gy);
        const near = turn(c, want) < Math.PI / 2 ? c : c + Math.PI;
        const pull = Math.min(1, slope * t.pack.layout.contour * 9);
        want += pull * wrap(near - want);
      } else {
        // Climbing: slant off until the grade can be walked.
        const up = exact.atan2(gy, gx);
        const grade = slope * exact.cos(wrap(want - up));
        if (Math.abs(grade) > rule.maxGrade && slope < 0.3) {
          const off = exact.acos(Math.min(1, rule.maxGrade / slope));
          const base = grade > 0 ? up : up + Math.PI;
          const s = wrap(want - base) >= 0 ? 1 : -1;
          const slant = base + s * off;
          // Not all the way: people cut corners, and steps take the rest.
          want += 0.6 * wrap(slant - want);
        }
      }
    }
    if (!regular) {
      want +=
        sway *
        (0.55 * g.noise.noise(x / 40, y / 40, 14.9) + 0.75 * g.noise.noise(x / 95, y / 95, 3.1));
      if (own) want += 1.1 * sway * g.noise.noise(x / 19, y / 19, 8.7);
      // Keep a row's room on both sides.
      if (d > start + (o.mouth ? 12 : 8)) {
        const c0 = exact.cos(h);
        const s0 = exact.sin(h);
        const e = hw + 2;
        const l = sideRoom(t, x - s0 * e, y + c0 * e, -s0, c0, need);
        const r = sideRoom(t, x + s0 * e, y - c0 * e, s0, -c0, need);
        want += (0.7 * (l - r)) / need;
      }
    }
    if (o.mouth && d < passage) {
      // Between two lots there is one way to go.
      const c0 = exact.cos(h) * (hw + 2);
      const s0 = exact.sin(h) * (hw + 2);
      if (net.at(x - s0, y + c0) === Land.Plot || net.at(x + s0, y - c0) === Land.Plot)
        want = o.heading;
    }
    const most = (own?.bend ?? LANE.bend) * LANE.step * (regular ? 12 : 1);
    h += Math.max(-most, Math.min(most, wrap(want - h)));
    const c = exact.cos(h);
    const s = exact.sin(h);
    // A street close ahead, or near at hand after the first row: join it squarely.
    if (d > start + 14) {
      let ahead = -1;
      for (let q = hw + net.cell; q < LANE.sight; q += net.cell) {
        const l = net.at(x + c * q, y + s * q);
        if (l === Land.Street) ahead = q;
        if (l !== Land.Free && l !== Land.Brook) break;
      }
      if (ahead > 0) {
        const f = footOn(t, x + c * ahead, y + s * ahead, 12);
        if (f && f.way.kind !== 'alley' && f.way.role !== 'path') {
          const q = onLine(f.way.points, f.way.arc, f.a);
          const cross = turnLine(exact.atan2(f.y - y, f.x - x), exact.atan2(q.ty, q.tx));
          const gap = nearestJoint(t, f.way, f.a);
          const ends = f.a < 0.5 || f.a > f.way.length - 0.5;
          // A lane that ends on itself is a noose.
          const noose =
            !o.mouth && between(net, o.way, o.way.length, f.way, f.a, 170) < Math.max(70, 1.2 * d);
          if (!noose && cross > 0.7 && (gap > 15 || (ends && gap > 1e8))) {
            end = { way: f.way, a: f.a };
            p.push(f.x, f.y);
            break;
          }
          if (ahead < 14) {
            spoiled = d < 34;
            break;
          }
        }
      }
    }
    const nx = x + c * LANE.step;
    const ny = y + s * LANE.step;
    if (d > start) {
      const l = net.at(nx + c * 0.6 * hw, ny + s * 0.6 * hw);
      if (l !== Land.Free && l !== Land.Brook) break;
      // Between the lots by the mouth it squeezes through; beyond them it keeps clear.
      const e = d < passage ? 0.3 * hw : hw + 0.7;
      const a = net.at(nx - s * e, ny + c * e);
      const b = net.at(nx + s * e, ny - c * e);
      if ((a !== Land.Free && a !== Land.Brook) || (b !== Land.Free && b !== Land.Brook)) break;
      if (slope > steep) break;
    } else if (d > start - LANE.step) {
      const l = net.at(nx, ny);
      if (l !== Land.Free && l !== Land.Brook && l !== Land.Street) return null;
    }
    x = nx;
    y = ny;
    d += LANE.step;
    p.push(x, y);
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
  if (spoiled) return null;
  const line = regular ? p : relax(resample(p, 5), own ? 2 : 5);
  const s = arcs(line);
  const L = s[s.length - 1]!;
  if (L < (own?.least ?? LANE.least) && !(end && L > 14)) return null;
  const gain = fronts(t, line, s, hw, start, need);
  const walk = o.net + 0.25 * L;
  let score = (gain - 0.25 * L) / (1 + walk / 160);
  if (end) score += end.way === o.way ? 4 : (own?.join ?? 16);
  else if (L < 45 && !own) score -= 14;
  // An old lane runs on sooner than a new one opens.
  if (!o.mouth) score += 6;
  if (gain < (end ? 0.55 : 0.8) * Math.max(10, L - 20)) return null;
  // Where lanes run close, the one by the market opens first, whatever another farther out is worth.
  const rank = own ? score / (1 + walk / own.near) : score;
  return { points: line, end, gain, score, rank };
}

const wrap = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/** The angle between two undirected lines, 0 to π/2. */
function turnLine(a: number, b: number): number {
  const d = turn(a, b);
  return d > Math.PI / 2 ? Math.PI - d : d;
}

/** Distance (m) along a street to the nearest place where another meets it; 1e9 where none does. */
function nearestJoint(t: Town, w: Way, a: number): number {
  const d = t.net.jointGap(w, a);
  return d === Infinity ? 1e9 : d;
}

/** Free ground (m) for one row beside a line: half of what lies between it and another street. */
function sideRoom(t: Town, x: number, y: number, nx: number, ny: number, need: number): number {
  const d = t.net.free(x, y, nx, ny, 2 * need);
  return Math.min(need, t.net.stopped === Land.Street ? 0.5 * d : d);
}

/** The length of new fronts (m) along both sides of a line, where a lot's depth is free. */
function fronts(
  t: Town,
  p: number[],
  s: number[],
  hw: number,
  start: number,
  need: number,
): number {
  const L = s[s.length - 1]!;
  const least = leastDepth(t, 'heart') + 1;
  let sum = 0;
  for (let a = start + 3; a < L - 2; a += 6) {
    const o: OnLine = onLine(p, s, a);
    for (const way of [1, -1]) {
      const nx = -o.ty * way;
      const ny = o.tx * way;
      const e = hw + t.net.cell;
      const d = sideRoom(t, o.x + nx * e, o.y + ny * e, nx, ny, need);
      if (d >= least)
        sum += 6 * Math.min(1, 0.55 + (0.45 * (d - least)) / Math.max(1, need - least));
    }
  }
  return sum;
}

/** Opens the best lane within walking distance `limit`; false when none is worth it. */
export function openLane(t: Town, limit: number): Way | null {
  let best: { o: Opening; c: Course } | null = null;
  for (const o of openings(t, limit)) {
    const c = courseFrom(t, o);
    if (!c) {
      if (o.mouth) o.mouth.tries++;
      else o.way.tip.tries++;
      continue;
    }
    if (c.score > 6 && (!best || c.rank > best.c.rank)) best = { o, c };
  }
  if (!best) return null;
  const { o, c } = best;
  const wide = t.peak >= 2500 && c.points.length > 30 && c.end !== null;
  const role: StreetRole = wide ? 'street' : 'lane';
  let from = o.mouth ? { way: o.way, a: o.mouth.a } : { way: o.way, a: o.way.length };
  if (o.mouth) {
    // The mouth's middle is where the lane really starts.
    const f = footOn(t, c.points[0]!, c.points[1]!, 5, (w) => w !== o.way);
    if (f) from = { way: o.way, a: f.a };
  }
  const w = layWay(t, c.points, role, o.mouth ? 'lane' : 'back', {
    joinTo: from,
    endTo: c.end ?? undefined,
  });
  if (!o.mouth) o.way.tip.open = false;
  return w;
}
