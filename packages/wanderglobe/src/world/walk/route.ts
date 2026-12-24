/**
 * Whether one place can be walked to from another, and how (WP-2.123): the search over the cells
 * finds a way, the refined search walks it on the drawn ground, and where that fails the cells it
 * could not pass are closed and the search asked again. What it answers is a line walked every 4 m,
 * or why there is none and how near one comes.
 */
import * as exact from '../../core/exact';
import { tileKeyString } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import type { TileData } from '../gpu/tileSynth';
import { bareField, tilesAlong, WalkCancelled } from './build';
import type { WalkHost } from './build';
import { cropField, WALK_FIELD, WalkField } from './field';
import type { WalkFieldData } from './field';
import { plainGround } from './ground';
import type { WalkRunner } from './jobs';
import { REFINE } from './refine';
import type { WalkLine } from './refine';
import { openCell } from './way';
import type { CellWay, WalkGait, WayBlock } from './way';

export const WALK_WAY = {
  /** How often a way is sought anew round what the refined search could not pass. */
  tries: 48,
  /** The first search's room round the two places: a share of their distance, and at least (m). */
  room: 0.5,
  leastRoom: 1500,
} as const;

export interface WalkAnswer {
  found: boolean;
  /** Why not: the ground that shuts the goal off, or `effort` where the search was given up. */
  reason: WayBlock | null;
  /** The line to the goal, or to the place nearest it that was reached. */
  line: WalkLine;
  /** Whether the line was walked on the drawn ground, or is the cells' alone. */
  refined: boolean;
  /** Where the line ends, and how far that is from the goal as the crow flies (m). */
  end: Vec3d;
  short: number;
  /** Searches made, cells they closed and places read on the drawn ground. */
  tries: number;
  closed: number;
  reads: number;
  /** The jobs' time and the synthesizer's (ms). */
  jobMs: number;
  gpuMs: number;
}

/** Questions asked so far, to tell their tries apart. */
let asked = 0;

/** The line through the cells of a way, unrefined. */
export function cellLine(f: WalkFieldData, way: CellWay): WalkLine {
  const field = new WalkField(f);
  const points: number[] = [];
  const heights: number[] = [];
  let length = 0;
  let climb = 0;
  const d = new Vec3d();
  const put = (x: number, y: number, z: number, h: number) => {
    points.push(x, y, z);
    heights.push(h);
  };
  way.cells.forEach((c, k) => {
    const link = k > 0 && way.links[k - 1]! >= 0 ? f.links[way.links[k - 1]!]! : null;
    if (link) {
      const n = link.heights.length;
      const forward = link.b === c;
      for (let q = 0; q < n; q++) {
        const i = forward ? q : n - 1 - q;
        put(
          link.points[i * 3]!,
          link.points[i * 3 + 1]!,
          link.points[i * 3 + 2]!,
          link.heights[i]!,
        );
      }
      length += link.length;
      climb += forward ? link.up : link.down;
    } else if (k > 0) {
      const b = way.cells[k - 1]!;
      length += exact.hypot(field.x(c) - field.x(b), field.y(c) - field.y(b));
      climb += Math.max(0, field.height(c) - field.height(b));
    }
    field.direction(c, d);
    put(d.x, d.y, d.z, field.height(c));
  });
  return {
    points: Float64Array.from(points),
    heights: Float32Array.from(heights),
    length,
    climb,
    time: way.time,
  };
}

/**
 * The quickest way from `from` to `to` on the ground of `field`, which `host` made it from. Without
 * `host` the cells answer alone: at once, and only as sure as they are.
 */
export async function findWalk(field: WalkFieldData, o: WalkAsk): Promise<WalkAnswer> {
  const ask = ++asked;
  try {
    return await seek(field, o, ask);
  } finally {
    // Nothing waits for it: workers ended meanwhile have forgotten already.
    void o.runner.run({ kind: 'end', ask }).catch(() => {});
  }
}

/** What `findWalk` is asked. */
export interface WalkAsk {
  from: Readonly<Vec3d>;
  to: Readonly<Vec3d>;
  gait: WalkGait;
  runner: WalkRunner;
  host?: WalkHost | null;
  tries?: number;
  cancelled?: () => boolean;
}

async function seek(field: WalkFieldData, o: WalkAsk, ask: number): Promise<WalkAnswer> {
  const { from, to, gait, runner } = o;
  const host = o.host ?? null;
  const whole = new WalkField(field);
  const R = field.radius;
  const apart = (a: Readonly<Vec3d>, b: Readonly<Vec3d>) =>
    2 * R * exact.asin(Math.min(1, a.distanceTo(b) / 2));
  const answer: WalkAnswer = {
    found: false,
    reason: 'outside',
    line: {
      points: Float64Array.of(from.x, from.y, from.z),
      heights: Float32Array.of(0),
      length: 0,
      climb: 0,
      time: 0,
    },
    refined: false,
    end: new Vec3d().copy(from),
    short: apart(from, to),
    tries: 0,
    closed: 0,
    reads: 0,
    jobMs: 0,
    gpuMs: 0,
  };
  const check = () => {
    if (o.cancelled?.()) throw new WalkCancelled();
  };
  const a = whole.cellAt(from);
  const b = whole.cellAt(to);
  if (a < 0 || b < 0) return answer;
  answer.line.heights[0] = whole.height(a);
  const start = openCell(field, gait, a);
  if (start < 0) return { ...answer, reason: 'slope' };
  // A goal nobody can stand on is still sought: the answer says how near one comes.
  const open = openCell(field, gait, b);
  const goal = open < 0 ? b : open;

  /** Takes a line that ends nearer the goal than the last. */
  const take = (line: WalkLine, refined: boolean, reason: WayBlock | null) => {
    const n = line.points.length;
    if (n === 0) return;
    const end = new Vec3d(line.points[n - 3]!, line.points[n - 2]!, line.points[n - 1]!);
    const short = apart(end, to);
    if (answer.tries > 1 && short >= answer.short && reason !== null) return;
    Object.assign(answer, { line, refined, end, short, reason });
  };

  const room = Math.max(WALK_WAY.leastRoom, WALK_WAY.room * apart(from, to));
  let part = cropField(
    field,
    [whole.x(start), whole.y(start)],
    [whole.x(goal), whole.y(goal)],
    room,
  );
  if (host) runner.world(host.data);
  // The cells closed, by their places in the whole field.
  const shut = new Set<number>();
  const inPart = (c: number): number => {
    const i = (c % field.w) + field.ox - part.ox;
    const j = Math.floor(c / field.w) + field.oy - part.oy;
    return i >= 0 && j >= 0 && i < part.w && j < part.h ? j * part.w + i : -1;
  };
  const inWhole = (c: number): number =>
    (Math.floor(c / part.w) + part.oy - field.oy) * field.w + (c % part.w) + part.ox - field.ox;
  const tiles = new Map<string, TileData>();
  const tries = o.tries ?? WALK_WAY.tries;
  while (answer.tries < tries) {
    check();
    answer.tries++;
    const { result: way, ms } = await runner.run({
      kind: 'way',
      field: part,
      from: inPart(start),
      to: inPart(goal),
      gait,
      shut: [...shut].map(inPart).filter((c) => c >= 0),
      ask,
    });
    answer.jobMs += ms;
    answer.closed += way.closed;
    if (!way.found && (part.w < field.w || part.h < field.h)) {
      // No way in the room between them: the whole region.
      part = field;
      answer.tries--;
      continue;
    }
    if (!host) {
      take(cellLine(part, way), false, way.reason);
      answer.found = way.found;
      return answer;
    }
    // On the drawn ground.
    check();
    const keys = tilesAlong(part, way.cells, (REFINE.wide + 1) * WALK_FIELD.cell);
    const missing = keys.filter((k) => !tiles.has(tileKeyString(k)));
    const names = new Set(keys.map(tileKeyString));
    for (const key of tiles.keys()) if (!names.has(key)) tiles.delete(key);
    if (missing.length > 0) {
      const t0 = performance.now();
      const got = await host.synthesize(missing);
      answer.gpuMs += performance.now() - t0;
      got.forEach((t, i) => tiles.set(tileKeyString(missing[i]!), t));
      check();
    }
    const last = way.cells[way.cells.length - 1]!;
    const aim = way.found ? to : new WalkField(part).direction(last, new Vec3d());
    const { result: fine, ms: fineMs } = await runner.run({
      kind: 'refine',
      ground: plainGround(
        host,
        keys.map((k) => tiles.get(tileKeyString(k))!),
      ),
      field: bareField(part),
      way: { cells: way.cells, links: way.links },
      gait,
      from: [from.x, from.y, from.z],
      to: [aim.x, aim.y, aim.z],
      ask,
    });
    answer.jobMs += fineMs;
    answer.reads += fine.reads;
    if (fine.done || !way.found) {
      take(fine.line, true, way.found ? null : way.reason);
      answer.found = way.found && fine.done;
      return answer;
    }
    take(fine.line, true, fine.reason);
    // Closes what it could not pass, but never the two ends.
    const before = shut.size;
    for (const c of fine.stuck) {
      const m = inWhole(c);
      if (m !== start && m !== goal) shut.add(m);
    }
    if (shut.size === before) return answer;
  }
  // The tries ran out: there may be a way it did not come to.
  answer.reason = 'effort';
  return answer;
}
