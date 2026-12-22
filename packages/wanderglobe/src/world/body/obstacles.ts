/**
 * What stands on the ground, as `KinematicBody` asks it (WP-2.119, D-703). The engine's
 * `ObstacleField` (`src/world/obstacles/`) answers for trees, rocks and structures; a host with a
 * yard of its own (a proving ground, a test) may answer itself. Moves and pushes are tangents at
 * the body's spot (m), heights meters above sea level.
 */
import type { Vec3d } from '../../core/vec3d';

/** The capsule as the obstacles see it (m). */
export interface BodyShape {
  radius: number;
  height: number;
  /** The rise it steps up. */
  step: number;
}

/** What a body met this step. */
export interface BodyContact {
  /** What it is: `tree`, `rock`, `building`, `wall`, `rail`, `kerb` and the like. */
  what: string;
  /** The unit tangent off it, toward the body. */
  normal: Vec3d;
}

/** A slide's answer: the part of the move that is free, and the last thing in its way. */
export interface BodySlide {
  move: Vec3d;
  contact: BodyContact | null;
}

/** What carries and roofs a body among the obstacles. */
export interface BodySupport {
  /** The highest top within a step of the feet (m), −Infinity for none, and its rise over run. */
  floor: number;
  slope: number;
  /** The lowest underside over the feet (m), Infinity in the open. */
  ceiling: number;
}

export interface BodyObstacles {
  /**
   * The free part of `move` for a body at `d` with its feet at `feet`: it stops at each obstacle's
   * side and slides on along it. An obstacle the body is already well inside does not hold it.
   */
  slide(
    d: Readonly<Vec3d>,
    move: Readonly<Vec3d>,
    feet: number,
    shape: Readonly<BodyShape>,
    out: BodySlide,
  ): BodySlide;
  /** The way out of whatever the body overlaps, a little at a time, into `out`; its length (m), 0 when it is free. */
  push(d: Readonly<Vec3d>, feet: number, shape: Readonly<BodyShape>, out: Vec3d): number;
  /** The obstacles' floor and ceiling for a body at `d`. */
  support(
    d: Readonly<Vec3d>,
    feet: number,
    shape: Readonly<BodyShape>,
    out: BodySupport,
  ): BodySupport;
}
