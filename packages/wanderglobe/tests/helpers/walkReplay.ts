/**
 * A recorded input replay of the walker (WP-2.115): seed 1983's `walk` and `tunnel` bench paths
 * walked by the reference walker on a recording of the drawn ground along them, so the body's
 * moves can be compared before and after a change in Node, without a GPU or a world.
 *
 * - **The ground** (`<path>.ground.json`, written by `tools/walkReplay.preview.ts` with
 *   `TAPE=1` on a GPU): the drawn surface's twin (the finest facets with render detail and
 *   edits, as `tools/tunnelWalk.preview.ts` builds it) sampled every meter over a band along the
 *   path, in centimeters, read back bilinearly; and for the tunnel, the carved tunnel's record,
 *   whose interiors the layered ground builds again (`tunnelInteriors`, `LayeredGround`).
 * - **The replay** (`<path>.replay.json`, `RECORD=1`): the inputs a steering script gave the
 *   walker at the app's fixed step (forward, sidestep, run, jump, the keys' turn and the mouse's
 *   turn, run-length coded), and the positions they led to, four times a second.
 *
 * The recorder and the replay use only the walker's own surface (`Walker`), so the same file
 * records on the code before a change and replays after it. A game passes its own controller
 * to the walker to replay the same inputs on it.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Vec3d } from '../../src/core/vec3d';
import { WALKER_INSET } from '../../src/reference/walker';
import type { Walker, WalkerBody } from '../../src/reference/walker';
import { localFrame } from '../../src/world/edits/frame';
import { GroundLayers, LayeredGround } from '../../src/world/edits/ground';
import { tunnelInteriors } from '../../src/world/networks/tunnels';
import type { MouthApproach, TunnelRecord } from '../../src/world/networks/tunnels';

/** The replays' folder. */
export const REPLAY_DIR = join(import.meta.dirname, '..', 'data', 'walk-replay');
/** The app's fixed step (s). */
export const REPLAY_DT = 1 / 120;
/** Positions are kept every this many steps. */
export const REPLAY_EVERY = 30;

type V3 = [number, number, number];

/** A tunnel record as JSON: its directions as triples. */
export interface TunnelJson extends Omit<TunnelRecord, 'points' | 'center' | 'approaches'> {
  points: V3[];
  center: V3;
  approaches: [ApproachJson | null, ApproachJson | null];
}
interface ApproachJson extends Omit<MouthApproach, 'points'> {
  points: V3[];
}

/** The recorded ground along a path. */
export interface GroundTape {
  name: string;
  seed: string;
  generatorVersion: number;
  radius: number;
  /** The grid's frame: the path's first point, and its u axis in that point's east and north. */
  origin: V3;
  axis: [number, number];
  /** The grid: u along the axis, v to its left, from (u0, v0) every `step` m; nu × nv samples. */
  u0: number;
  v0: number;
  step: number;
  nu: number;
  nv: number;
  /** Heights: base + 0.01 × the samples (Int16, little-endian, base64; u-major). */
  base: number;
  heights: string;
  /** The path: unit directions of its points, the floor under the first (m) for a tunnel. */
  path: V3[];
  floor: number | null;
  /** The carved tunnel the path runs through, or null. */
  tunnel: TunnelJson | null;
}

/** One run of steps with the same input: [steps, forward, sidestep, run, jump, keys' turn, turn per step (rad)]. */
export type InputRun = [number, number, number, 0 | 1, 0 | 1, number, number];

export interface Replay {
  name: string;
  dt: number;
  every: number;
  /** Where it was put down: direction, heading and feet (m; null for the top surface). */
  start: { dir: V3; heading: number; feet: number | null };
  inputs: InputRun[];
  /** Every `every` steps and after the last: u and v in the tape's frame (m), the feet's height (m), the heading. */
  positions: [number, number, number, number][];
}

export function readTape(name: string): GroundTape {
  return JSON.parse(readFileSync(join(REPLAY_DIR, `${name}.ground.json`), 'utf8')) as GroundTape;
}

export function readReplay(name: string): Replay {
  return JSON.parse(readFileSync(join(REPLAY_DIR, `${name}.replay.json`), 'utf8')) as Replay;
}

const v3 = (a: V3) => new Vec3d(a[0], a[1], a[2]);

export function tunnelFromJson(t: TunnelJson): TunnelRecord {
  return {
    ...t,
    points: t.points.map(v3),
    center: v3(t.center),
    approaches: t.approaches.map((a) => (a ? { ...a, points: a.points.map(v3) } : null)) as [
      MouthApproach | null,
      MouthApproach | null,
    ],
  };
}

export function tunnelToJson(t: TunnelRecord): TunnelJson {
  const j = (p: Readonly<Vec3d>): V3 => [p.x, p.y, p.z];
  return {
    ...t,
    points: t.points.map(j),
    center: j(t.center),
    approaches: t.approaches.map((a) => (a ? { ...a, points: a.points.map(j) } : null)) as [
      ApproachJson | null,
      ApproachJson | null,
    ],
  };
}

/** The tape's frame: a direction's u and v (m). */
export function tapeFrame(tape: Pick<GroundTape, 'origin' | 'axis' | 'radius'>) {
  const o = v3(tape.origin);
  const { east, north } = localFrame(o);
  const [ax, ay] = tape.axis;
  const R = tape.radius;
  return {
    uv(d: Readonly<Vec3d>): [number, number] {
      const x = R * d.dot(east);
      const y = R * d.dot(north);
      return [x * ax + y * ay, -x * ay + y * ax];
    },
    dir(u: number, v: number): Vec3d {
      const x = u * ax - v * ay;
      const y = u * ay + v * ax;
      return o
        .clone()
        .addScaled(east, x / R)
        .addScaled(north, y / R)
        .normalize();
    },
  };
}

/** The tape's ground: the surface, and the layered ground over it where the path has a tunnel. */
export function tapeGround(tape: GroundTape) {
  const frame = tapeFrame(tape);
  const buf = Buffer.from(tape.heights, 'base64');
  const q = new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2);
  const { u0, v0, step, nu, nv, base } = tape;
  const off = { count: 0 };
  const surface = (d: Readonly<Vec3d>): number | null => {
    const [u, v] = frame.uv(d);
    const fu = (u - u0) / step;
    const fv = (v - v0) / step;
    if (!(fu >= 0 && fv >= 0 && fu <= nu - 1 && fv <= nv - 1)) {
      off.count++;
      return null;
    }
    const iu = Math.min(nu - 2, Math.floor(fu));
    const iv = Math.min(nv - 2, Math.floor(fv));
    const a = fu - iu;
    const b = fv - iv;
    const h = (i: number, j: number) => q[i * nv + j]!;
    const s =
      (h(iu, iv) * (1 - b) + h(iu, iv + 1) * b) * (1 - a) +
      (h(iu + 1, iv) * (1 - b) + h(iu + 1, iv + 1) * b) * a;
    return base + 0.01 * s;
  };
  const layered = tape.tunnel
    ? new LayeredGround(
        new GroundLayers(tape.radius, tunnelInteriors([tunnelFromJson(tape.tunnel)], tape.radius)),
        surface,
        WALKER_INSET,
      )
    : null;
  return { frame, surface, layered, off };
}

/** Points a walker at the tape's ground, as the app's shell does. */
export function groundWalker(w: Walker<WalkerBody>, tape: GroundTape) {
  const g = tapeGround(tape);
  w.groundAt = (d) => (g.layered ? g.layered.top(d) : g.surface(d));
  w.waterAt = null;
  if (g.layered) {
    const l = g.layered;
    w.layersAt = (d, feet, reach) => l.at(d, feet, reach);
    w.aboveAt = (d, feet) => l.above(d, feet);
  }
  return g;
}

/** Replays `replay` on `walker` (already pointed at the tape's ground); returns the positions. */
export function runReplay(walker: Walker<WalkerBody>, tape: GroundTape, replay: Replay) {
  const frame = tapeFrame(tape);
  const out: [number, number, number, number][] = [];
  const keep = () => {
    const [u, v] = frame.uv(walker.spot);
    out.push([u, v, walker.body.height, walker.heading]);
  };
  const s = replay.start;
  walker.setPlace(v3(s.dir), s.heading, s.feet ?? Infinity);
  let n = 0;
  for (const [steps, forward, right, run, jump, keyTurn, turn] of replay.inputs) {
    for (let k = 0; k < steps; k++) {
      if (turn !== 0) walker.turn(turn);
      const inp = walker.input;
      inp.forward = forward;
      inp.right = right;
      inp.run = run === 1;
      inp.turn = keyTurn;
      if (k === 0 && jump === 1) inp.jump = true;
      walker.step(replay.dt);
      if (++n % replay.every === 0) keep();
    }
  }
  keep();
  return out;
}

/** The largest distance (m) between two runs' positions, horizontal and vertical apart. */
export function replayDifference(
  a: readonly (readonly number[])[],
  b: readonly (readonly number[])[],
): { horizontal: number; vertical: number; heading: number; count: number } {
  let horizontal = a.length === b.length ? 0 : Infinity;
  let vertical = horizontal;
  let heading = horizontal;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const p = a[i]!;
    const q = b[i]!;
    horizontal = Math.max(horizontal, Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!));
    vertical = Math.max(vertical, Math.abs(p[2]! - q[2]!));
    let dh = p[3]! - q[3]!;
    dh -= 2 * Math.PI * Math.round(dh / (2 * Math.PI));
    heading = Math.max(heading, Math.abs(dh));
  }
  return { horizontal, vertical, heading, count: Math.min(a.length, b.length) };
}

// ---- The recorder: a steering script along the path, run once on the code before a change.

const wrap = (h: number) => h - 2 * Math.PI * Math.round(h / (2 * Math.PI));

/** A heading from `a` toward `b` (rad, clockwise from north). */
function headingTo(a: Readonly<Vec3d>, b: Readonly<Vec3d>): number {
  const { east, north } = localFrame(a);
  const v = b.clone().sub(a);
  return Math.atan2(v.dot(east), v.dot(north));
}

/**
 * Walks `walker` along the tape's path by a script that exercises the controller: a run with
 * steering every quarter second, a stretch at a walk, jumps on the run and standing, sidesteps,
 * a backpedal, a turn on the keys, a stop; on the tunnel path, after the path's end, a stand, a
 * half turn in 4 s, a stand, and a run back out. Returns the replay it recorded.
 */
export function recordReplay(walker: Walker<WalkerBody>, tape: GroundTape): Replay {
  const R = tape.radius;
  // The path every meter or less, for the steering's lead point.
  const path: Vec3d[] = [];
  for (let i = 0; i < tape.path.length; i++) {
    const b = v3(tape.path[i]!);
    if (i > 0) {
      const a = v3(tape.path[i - 1]!);
      const n = Math.ceil(a.distanceTo(b) * R);
      for (let q = 1; q < n; q++)
        path.push(
          a
            .clone()
            .scale(1 - q / n)
            .addScaled(b, q / n)
            .normalize(),
        );
    }
    path.push(b);
  }
  const dt = REPLAY_DT;
  const heading0 = headingTo(path[0]!, path[1]!);
  const start = {
    dir: tape.path[0]!,
    heading: heading0,
    feet: tape.floor === null ? null : tape.floor + 0.5,
  };
  const inputs: InputRun[] = [];
  const push = (r: InputRun) => {
    const l = inputs.at(-1);
    if (l && r[4] === 0 && l.slice(1).every((x, i) => x === r[i + 1])) l[0] += r[0];
    else inputs.push(r);
  };
  walker.setPlace(path[0]!, heading0, start.feet ?? Infinity);
  const tunnel = tape.tunnel !== null;
  let route = path;
  let k = 0;
  let t = 0;
  let turnPerStep = 0;
  /** Steps of `n`, steering along `route` unless `hold`; jump on the first if asked. */
  const steps = (
    n: number,
    f: number,
    r: number,
    run: boolean,
    jump: boolean,
    keyTurn = 0,
    fixedTurn: number | null = null,
  ) => {
    for (let i = 0; i < n; i++) {
      const step = Math.round(t / dt);
      if (fixedTurn !== null) turnPerStep = fixedTurn;
      else if (step % 30 === 0) {
        // The nearest route point from the last on, and the one 4 m further.
        const s = walker.spot;
        while (k + 1 < route.length && route[k + 1]!.distanceTo(s) < route[k]!.distanceTo(s)) k++;
        let j = k;
        while (j + 1 < route.length && route[j]!.distanceTo(s) * R < 4) j++;
        turnPerStep = f === 0 && r === 0 ? 0 : wrap(headingTo(s, route[j]!) - walker.heading) / 30;
      }
      const jumpNow = jump && i === 0;
      push([1, f, r, run ? 1 : 0, jumpNow ? 1 : 0, keyTurn, turnPerStep]);
      if (turnPerStep !== 0) walker.turn(turnPerStep);
      walker.input.forward = f;
      walker.input.right = r;
      walker.input.run = run;
      walker.input.turn = keyTurn;
      if (jumpNow) walker.input.jump = true;
      walker.step(dt);
      t += dt;
    }
  };
  const sec = (s: number) => Math.round(s / dt);
  const atEnd = () => walker.spot.distanceTo(route.at(-1)!) * R < 3;
  steps(sec(2), 0, 0, true, false);
  // The script, by seconds from the start of the run; then the run to the end of the path.
  const script: [number, () => void][] = tunnel
    ? [
        [3, () => steps(sec(3), 1, 0, true, false)],
        [5, () => steps(sec(5), 1, 0, false, false)],
        [1, () => steps(sec(1), 1, 0, true, true)],
        [2, () => steps(sec(2), 1, 0.6, true, false)],
        [2, () => steps(sec(2), 1, -0.6, true, false)],
        [1.5, () => steps(sec(1.5), -1, 0, true, false)],
        [2, () => steps(sec(2), 0, 0, true, true)],
      ]
    : [
        [20, () => steps(sec(20), 1, 0, true, false)],
        [5, () => steps(sec(5), 1, 0, false, false)],
        [10, () => steps(sec(10), 1, 0, true, false)],
        [1, () => steps(sec(1), 1, 0, true, true)],
        [1, () => steps(sec(1), 1, 0, true, true)],
        [1.5, () => steps(sec(1.5), 1, 1, true, false)],
        [1.5, () => steps(sec(1.5), 1, -1, true, false)],
        [10, () => steps(sec(10), 1, 0, true, false)],
        [2, () => steps(sec(2), -1, 0, true, false)],
        [10, () => steps(sec(10), 1, 0, true, false)],
        [2, () => steps(sec(2), 0, 0, true, true)],
        [0.5, () => steps(sec(0.5), 1, 0, true, false, 1, 0)],
        [10, () => steps(sec(10), 1, 0, true, false)],
        [3, () => steps(sec(3), 1, 0, true, true)],
      ];
  for (const [, run] of script) run();
  // On to the path's end at a run, with a jump every 15 s.
  let since = 0;
  for (let n = 0; n < sec(400) && !atEnd(); n += sec(0.25)) {
    since += 0.25;
    const jump = since >= 15;
    if (jump) since = 0;
    steps(sec(0.25), 1, 0, true, jump);
  }
  if (tunnel) {
    // At the end, facing in: a stand, a half turn in 4 s, a stand, and the run back out.
    steps(sec(10), 0, 0, true, false);
    steps(sec(4), 0, 0, true, false, 0, Math.PI / sec(4));
    steps(sec(6), 0, 0, true, false, 0, 0);
    route = [...path].reverse();
    k = 0;
    steps(sec(5), 1, 0, true, false);
    steps(sec(1), 1, 0, true, true);
    for (let n = 0; n < sec(60) && !atEnd(); n += sec(0.25)) steps(sec(0.25), 1, 0, true, false);
  }
  steps(sec(2), 0, 0, true, false);
  const replay: Replay = {
    name: tape.name,
    dt,
    every: REPLAY_EVERY,
    start,
    inputs,
    positions: [],
  };
  return replay;
}
