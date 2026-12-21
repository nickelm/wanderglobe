/**
 * The proving ground (WP-2.143, P-050, D-813): a test level of analytic pieces that answers the
 * engine's `BodyGround` (D-703), so the engine's `KinematicBody` and Nornir's
 * `CharacterController` run on it unchanged, in Node tests and on its page (`proving.html`).
 * Headless (Rule 6): it reads the engine only through `@nickelm/wanderglobe/core` and `/edits`.
 *
 * - **The patch.** A square `half` m to either side of a fixed point on the sphere of the
 *   planet's radius, its ground `origin.elevation` m above sea level (so heights stay positive,
 *   as the engine's bodies and figures assume). Off the patch the ground is unknown (null): a
 *   body is refused there (`'unknown'`), which keeps it on the patch.
 * - **Local coordinates.** A direction maps to `x` east and `y` north of the center (m) by the
 *   gnomonic projection on the center's tangent plane, and back; over 100 m of a 500 km sphere
 *   the projection's distances differ from the sphere's by a few parts in 10⁸. The patch's
 *   ground follows the sphere: its edge lies 1 cm under the center's tangent plane.
 * - **Heights.** Inside a pool, the pool's bed; elsewhere the highest of the ground (0) and the
 *   ramps, boxes and ledges over it; then the bumps added on top (`groundAt`). The pieces'
 *   faces are vertical: the ground is a height field with steps in it.
 * - **The layered ground.** A height field has one floor per column and no ceiling: `layers`
 *   gives that floor where it lies at or under the feet plus the reach, and no floor (−Infinity)
 *   where it stands higher, as the engine's `LayeredGround.at` does for a rise beyond reach; so
 *   a block's face stops a body as a wall does in the world.
 * - **Water.** Each pool is filled to the patch's ground (D-702): `waterLevel` gives its surface
 *   over the pool and null elsewhere. The controller's own wading gate (`water`) compares a
 *   floor with sea level and is left out: a body may walk into the pool and onto its bed, and
 *   each step reports the depth.
 *
 * Trunks and boulders are recorded in the layout for WP-2.119's collision and change nothing
 * here yet.
 */
import { latLonToDirection, PLANET_RADIUS, Vec3d } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';
import type { BodyColumn } from '@nickelm/wanderglobe/body';
import type { CharacterGround } from '../character/controller';
import { PROVING_LAYOUT } from './layout';
import type {
  BoxPiece,
  BumpPiece,
  LedgePiece,
  PoolPiece,
  ProvingLayout,
  ProvingPiece,
  RampPiece,
} from './layout';

/** A point in a piece's own frame: `u` along its heading and `v` to its right (m). */
function pieceFrame(p: { x: number; y: number }, heading: number, x: number, y: number) {
  const dx = x - p.x;
  const dy = y - p.y;
  const s = Math.sin(heading);
  const c = Math.cos(heading);
  return { u: dx * s + dy * c, v: dx * c - dy * s };
}

/** A ramp's height at (x, y) over the patch's ground, or −Infinity off it. */
export function rampHeight(p: RampPiece, x: number, y: number): number {
  const { u, v } = pieceFrame(p, p.heading, x, y);
  if (Math.abs(v) > p.width / 2 || u < 0) return -Infinity;
  const run = p.rise / Math.tan(p.angle);
  if (u <= run) return u * Math.tan(p.angle);
  return u <= run + p.top ? p.rise : -Infinity;
}

/** A ramp's horizontal run (m). */
export function rampRun(p: { rise: number; angle: number }): number {
  return p.rise / Math.tan(p.angle);
}

export function boxHeight(p: BoxPiece, x: number, y: number): number {
  const { u, v } = pieceFrame(p, p.heading, x, y);
  return Math.abs(u) <= p.length / 2 && Math.abs(v) <= p.width / 2 ? p.height : -Infinity;
}

/** A ledge's access ramp's run (m): from the ground to the platform up its back. */
export function ledgeRampRun(p: LedgePiece): number {
  return p.height / Math.tan(p.rampAngle);
}

export function ledgeHeight(p: LedgePiece, x: number, y: number): number {
  const { u, v } = pieceFrame(p, p.heading, x, y);
  const h = p.size / 2;
  if (Math.abs(v) <= h && Math.abs(u) <= h) return p.height;
  // The ramp up the back, from the ground behind to the platform's back edge.
  const back = -h - u;
  if (Math.abs(v) <= p.rampWidth / 2 && back > 0 && back <= ledgeRampRun(p))
    return p.height - back * Math.tan(p.rampAngle);
  return -Infinity;
}

export function bumpHeight(p: BumpPiece, x: number, y: number): number {
  const r = Math.hypot(x - p.x, y - p.y);
  return r < p.radius ? p.height * 0.5 * (1 + Math.cos((Math.PI * r) / p.radius)) : 0;
}

/** A pool's bed at (x, y) over the patch's ground (negative), or null off the pool. */
export function poolBed(p: PoolPiece, x: number, y: number): number | null {
  const { u, v } = pieceFrame(p, p.heading, x, y);
  if (Math.abs(u) > p.length / 2 || Math.abs(v) > p.width / 2) return null;
  const s = u + p.length / 2;
  return s < p.beach ? (-p.depth * s) / p.beach : -p.depth;
}

const scratch = new Vec3d();

export class ProvingGround implements CharacterGround {
  /** The patch's center (unit direction) and its east and north axes. */
  readonly origin: Vec3d;
  readonly east: Vec3d;
  readonly north: Vec3d;
  /** The patch's ground above sea level (m). */
  readonly elevation: number;
  /** The patch's center on its ground, planet-centered (m): the page's anchor. */
  readonly anchor: Vec3d;
  private readonly solids: (RampPiece | BoxPiece | LedgePiece)[];
  private readonly bumps: BumpPiece[];
  private readonly pools: PoolPiece[];

  constructor(
    readonly layout: ProvingLayout = PROVING_LAYOUT,
    readonly radius: number = PLANET_RADIUS,
  ) {
    this.origin = latLonToDirection(layout.origin.lat, layout.origin.lon);
    const f = localFrame(this.origin);
    this.east = f.east;
    this.north = f.north;
    this.elevation = layout.origin.elevation;
    this.anchor = this.origin.clone().scale(radius + this.elevation);
    const of = <K extends ProvingPiece['kind']>(k: K) =>
      layout.pieces.filter((p): p is Extract<ProvingPiece, { kind: K }> => p.kind === k);
    this.solids = [...of('ramp'), ...of('box'), ...of('ledge')];
    this.bumps = of('bump');
    this.pools = of('pool');
  }

  /** The local coordinates of a direction: `x` east and `y` north of the center (m). */
  local(d: Readonly<Vec3d>): { x: number; y: number } {
    const k = d.dot(this.origin);
    if (k <= 0) return { x: Infinity, y: Infinity };
    return { x: (this.radius * d.dot(this.east)) / k, y: (this.radius * d.dot(this.north)) / k };
  }

  /** The unit direction of local (x, y). */
  direction(x: number, y: number, out = new Vec3d()): Vec3d {
    return out
      .copy(this.origin)
      .addScaled(this.east, x / this.radius)
      .addScaled(this.north, y / this.radius)
      .normalize();
  }

  /** The planet-centered point (m) at local (x, y), `z` m over the patch's ground. */
  point(x: number, y: number, z: number, out = new Vec3d()): Vec3d {
    return this.direction(x, y, out).scale(this.radius + this.elevation + z);
  }

  /** Whether local (x, y) lies on the patch. */
  onPatch(x: number, y: number): boolean {
    const h = this.layout.half;
    return Math.abs(x) <= h && Math.abs(y) <= h;
  }

  /** The ground at local (x, y) over the patch's ground (m), null off the patch. */
  groundAt(x: number, y: number): number | null {
    if (!this.onPatch(x, y)) return null;
    let h = 0;
    let wet = false;
    for (const p of this.pools) {
      const b = poolBed(p, x, y);
      if (b !== null) {
        h = b;
        wet = true;
        break;
      }
    }
    if (!wet) {
      for (const p of this.solids) {
        const g =
          p.kind === 'ramp'
            ? rampHeight(p, x, y)
            : p.kind === 'box'
              ? boxHeight(p, x, y)
              : ledgeHeight(p, x, y);
        if (g > h) h = g;
      }
    }
    for (const p of this.bumps) h += bumpHeight(p, x, y);
    return h;
  }

  /** The water's surface at local (x, y) over the patch's ground (m), null where dry. */
  waterAt(x: number, y: number): number | null {
    for (const p of this.pools) if (poolBed(p, x, y) !== null) return 0;
    return null;
  }

  // BodyGround (D-703): heights above sea level (m).

  height(d: Readonly<Vec3d>): number | null {
    const { x, y } = this.local(d);
    const g = this.groundAt(x, y);
    return g === null ? null : this.elevation + g;
  }

  layers(d: Readonly<Vec3d>, feet: number, reach: number): BodyColumn | null {
    const g = this.height(d);
    if (g === null) return null;
    return { floor: g <= feet + reach ? g : -Infinity, ceiling: Infinity };
  }

  above(d: Readonly<Vec3d>, feet: number): number | null {
    const g = this.height(d);
    return g !== null && g > feet ? g : null;
  }

  waterLevel(d: Readonly<Vec3d>): number | null {
    const { x, y } = this.local(d);
    const w = this.waterAt(x, y);
    return w === null ? null : this.elevation + w;
  }

  /** Where the layout starts the character: its direction and heading (rad). */
  spawn(): { dir: Vec3d; heading: number } {
    const s = this.layout.spawn;
    return { dir: this.direction(s.x, s.y), heading: s.heading };
  }

  /** The height above sea level (m) of local (x, y), or null off the patch. */
  heightAt(x: number, y: number): number | null {
    return this.height(this.direction(x, y, scratch));
  }
}
