/**
 * Camera paths of the terrain benchmark (P-017, WP-1.11): timed keyframes on the sphere, kept
 * as JSON in tools/bench/paths/ so the same path runs headless (tools/terrainBench.preview.ts)
 * and in the browser. Angles are radians and heights meters (CLAUDE.md, rule 1).
 *
 * Between keyframes the camera moves along the great circle at constant speed; the height and
 * pitch change linearly. A keyframe without a heading faces along the way to the next one (the
 * last keeps the heading it arrived with); with one, the heading turns the shorter way to it,
 * or by `turn` (rad, signed) when given, so a path can turn a full circle in place.
 */
import { latLonToDirection } from '../../core/coords';
import { Vec3d } from '../../core/vec3d';

export interface BenchKey {
  /** Seconds from the path's start. */
  t: number;
  lat: number;
  lon: number;
  /** Eye height above the ground (m). */
  height: number;
  /** Compass heading (rad, clockwise from north); absent: along the way. */
  heading?: number;
  /** Turn from the previous keyframe's heading (rad, signed), instead of the shorter way. */
  turn?: number;
  /** Up from the horizon (rad, negative looks down). */
  pitch: number;
  /**
   * The elevation (m) of the floor the height counts from, in place of the drawn ground: a
   * tunnel's bore or its cutting (WP-2.36b). Between two keys that both have one, it changes
   * linearly; otherwise the height counts from the ground.
   */
  floor?: number;
}

export interface BenchPath {
  name: string;
  description: string;
  seed: string;
  /** GENERATOR_VERSION the path was laid out on: another one may move what it was aimed at. */
  generatorVersion: number;
  /** Whether the world it was laid out on was settled by a game's history (P-059). */
  given?: boolean;
  /** The global grid it was laid out on. */
  globalResolution: number;
  /**
   * The local hour at the path's start (the `saga` path's low evening sun, WP-2.49); without
   * it the runners take their own (HOUR, 11). An hour given to a runner overrides it.
   */
  hour?: number;
  keys: BenchKey[];
}

export interface BenchPose {
  dir: Vec3d;
  height: number;
  heading: number;
  pitch: number;
  /** The floor's elevation (m) the height counts from, or null for the drawn ground. */
  floor: number | null;
}

/** The path's length in seconds. */
export function pathDuration(p: BenchPath): number {
  return p.keys[p.keys.length - 1]!.t;
}

const wrap = (a: number) => a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));

/** Compass bearing (rad, clockwise from north) from `a` toward `b` on the unit sphere. */
export function bearing(a: Readonly<Vec3d>, b: Readonly<Vec3d>): number {
  const up = a.clone().normalize();
  const east = new Vec3d(0, 1, 0).cross(up);
  if (east.lengthSq() < 1e-12) east.set(1, 0, 0);
  east.normalize();
  const north = up.clone().cross(east);
  const d = b.clone().addScaled(up, -b.dot(up));
  return Math.atan2(d.dot(east), d.dot(north));
}

/** Spherical interpolation between unit vectors. */
function slerp(a: Readonly<Vec3d>, b: Readonly<Vec3d>, f: number): Vec3d {
  const c = Math.max(-1, Math.min(1, a.dot(b)));
  const w = Math.acos(c);
  if (w < 1e-9) return a.clone();
  const s = Math.sin(w);
  return a
    .clone()
    .scale(Math.sin((1 - f) * w) / s)
    .addScaled(b, Math.sin(f * w) / s)
    .normalize();
}

/** The headings at each keyframe, filled in where a keyframe leaves its heading to the way. */
function keyHeadings(p: BenchPath): number[] {
  const dirs = p.keys.map((k) => latLonToDirection(k.lat, k.lon));
  const out: number[] = [];
  for (let i = 0; i < p.keys.length; i++) {
    const k = p.keys[i]!;
    if (k.heading !== undefined) out.push(k.heading);
    else if (k.turn !== undefined && i > 0) out.push(out[i - 1]! + k.turn);
    else if (i + 1 < dirs.length && dirs[i]!.dot(dirs[i + 1]!) < 1 - 1e-14)
      out.push(bearing(dirs[i]!, dirs[i + 1]!));
    else out.push(i > 0 ? out[i - 1]! : 0);
  }
  return out;
}

/** The camera's pose at time `t` (clamped to the path). */
export function poseAt(p: BenchPath, t: number): BenchPose {
  const keys = p.keys;
  const headings = keyHeadings(p);
  const tc = Math.max(keys[0]!.t, Math.min(pathDuration(p), t));
  let i = 0;
  while (i + 1 < keys.length - 1 && keys[i + 1]!.t <= tc) i++;
  const a = keys[i]!;
  const b = keys[Math.min(i + 1, keys.length - 1)]!;
  const span = b.t - a.t;
  const f = span > 0 ? (tc - a.t) / span : 0;
  const da = latLonToDirection(a.lat, a.lon);
  const db = latLonToDirection(b.lat, b.lon);
  const moving = da.dot(db) < 1 - 1e-14;
  const dir = slerp(da, db, f);
  let heading: number;
  if (b.turn !== undefined) heading = headings[i]! + b.turn * f;
  else if (b.heading !== undefined || !moving)
    heading = headings[i]! + wrap(headings[Math.min(i + 1, keys.length - 1)]! - headings[i]!) * f;
  // Along the way: toward the next keyframe, or from just behind once on top of it.
  else if (dir.dot(db) < 1 - 1e-12) heading = bearing(dir, db);
  else heading = bearing(slerp(da, db, 0.999), db);
  return {
    dir,
    height: a.height + (b.height - a.height) * f,
    heading: wrap(heading),
    pitch: a.pitch + (b.pitch - a.pitch) * f,
    floor:
      a.floor !== undefined && b.floor !== undefined ? a.floor + (b.floor - a.floor) * f : null,
  };
}
