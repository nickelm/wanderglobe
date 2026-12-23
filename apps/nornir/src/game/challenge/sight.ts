/**
 * What is seen of a height from a village (D-695), over a ground given as a height function: angles
 * over the level at the eye on the round planet, so a far peak sinks with the curve (0.7° at 12 km).
 * Trees and houses are not in it.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import { CHALLENGE } from './numbers';
import type { HeightAt } from './types';

/** The way from `a` to `b` along the great circle: its length (m) and the direction `s` m along it. */
export function greatWay(
  a: Readonly<Vec3d>,
  b: Readonly<Vec3d>,
  radius: number,
): { length: number; at: (s: number, out?: Vec3d) => Vec3d } {
  const t = new Vec3d().copy(b).addScaled(a, -a.dot(b));
  const sin = t.length();
  const length = Math.atan2(sin, a.dot(b)) * radius;
  t.normalize();
  return {
    length,
    at: (s, out = new Vec3d()) =>
      out
        .copy(a)
        .scale(Math.cos(s / radius))
        .addScaled(t, Math.sin(s / radius))
        .normalize(),
  };
}

/** The angle over the level (rad) at which an eye `eye` m high sees a point `h` m high, `s` m away. */
export function angleTo(eye: number, h: number, s: number, radius: number): number {
  const w = s / radius;
  return Math.atan2((radius + h) * Math.cos(w) - (radius + eye), (radius + h) * Math.sin(w));
}

/** What an eye in the village sees of a top. */
export interface Sighting {
  /** The top's angle over the level (rad), and over the highest ground nearer than the mountain. */
  angle: number;
  overHorizon: number;
  /**
   * Whether the ground before the mountain leaves the top's last `under` m free to the eye, and the
   * mountain's own flank hides no more than that: a rounded top lies a little behind its shoulder.
   */
  inSight: boolean;
}

/** Looks from the village's middle to the top. */
export function sightTop(
  from: Readonly<Vec3d>,
  top: Readonly<Vec3d>,
  height: number,
  ground: HeightAt,
  radius: number,
): Sighting {
  const S = CHALLENGE.sight;
  const way = greatWay(from, top, radius);
  const eye = ground(from) + S.eye;
  const angle = angleTo(eye, height, way.length, radius);
  const under = angleTo(eye, height - S.under, way.length, radius);
  const over = angleTo(eye, height + S.under, way.length, radius);
  const p = new Vec3d();
  let near = -Math.PI / 2;
  let before = -Math.PI / 2;
  let most = -Math.PI / 2;
  for (let s = S.from; s < way.length; s += S.step) {
    const a = angleTo(eye, ground(way.at(s, p)), s, radius);
    most = Math.max(most, a);
    if (s <= way.length * S.near) near = Math.max(near, a);
    if (s <= way.length * S.flank) before = Math.max(before, a);
  }
  return {
    angle,
    overHorizon: angle - Math.max(near, 0),
    inSight: under >= before && over >= most,
  };
}

/** The places the rest of the skyline's ray asks for: behind the top, as far as ground up to `highest` m could still reach it. */
export function skylineWay(
  from: Readonly<Vec3d>,
  top: Readonly<Vec3d>,
  height: number,
  eye: number,
  highest: number,
  radius: number,
): { s: number; at: Vec3d }[] {
  const S = CHALLENGE.sight;
  const way = greatWay(from, top, radius);
  const ray = angleTo(eye, height, way.length, radius) + S.over;
  const out: { s: number; at: Vec3d }[] = [];
  for (let s = way.length + S.farStep; s <= S.skyline; s += S.farStep) {
    if (angleTo(eye, highest, s, radius) < ray) break;
    out.push({ s, at: way.at(s) });
  }
  return out;
}

/** Whether nothing behind the top rises over it: it stands against the sky. */
export function onSkyline(
  from: Readonly<Vec3d>,
  top: Readonly<Vec3d>,
  height: number,
  eye: number,
  behind: readonly { s: number; at: Readonly<Vec3d> }[],
  ground: HeightAt,
  radius: number,
): boolean {
  const ray =
    angleTo(eye, height, greatWay(from, top, radius).length, radius) + CHALLENGE.sight.over;
  return behind.every((b) => angleTo(eye, ground(b.at), b.s, radius) <= ray);
}
