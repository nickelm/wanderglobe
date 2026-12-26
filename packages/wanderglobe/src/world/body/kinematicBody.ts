/**
 * The kinematic body (WP-2.115, P-047, D-700 to D-703): a capsule moved by a displacement over
 * the one ground function (Rule 12), headless. It owns no speeds, no input and no rules of a
 * game: a host (the engine's reference controller, Nornir's character controller, a wolf) asks
 * it to move by so many meters along the ground and to fall for so many seconds, and reads back
 * what happened — whether it moved or what stopped it, the floor and ceiling over its feet,
 * whether it stands, and when it lands, the fall.
 *
 * - **The ground** comes through a provider the host passes in (D-703): the top surface, and
 *   where the host has them, the layered ground's floor and ceiling (`LayeredGround.at`), the
 *   lowest floor over the feet (`LayeredGround.above`) and the water's level (D-702). Without
 *   layers the one surface is the floor everywhere and nothing roofs it.
 * - **The sweep.** A move to a column is refused where its ground is not known, where it has no
 *   floor within reach (a tunnel's wall, the rock), where the ceiling leaves less room than the
 *   body's height, or where the host's gate refuses it. On the ground, the climb is read along
 *   the move (D-700): the floor `probe` m ahead may rise at most `climb` (rise over run) over
 *   the feet, unless the rise is under `step`. In the air the feet pass over anything below them
 *   and stop at anything more than a step above.
 * - **Floor and fall.** On the ground the feet follow the floor down by up to `stepDown` a
 *   step; a larger drop is a fall. In the air gravity acts; a ceiling stops a rise; the body
 *   lands on the floor without a bounce and reports the vertical speed at impact with the height
 *   of a free fall it equals, v²/2g (D-701), and the water's depth where it lands (D-702).
 * - **Standing** (D-700). Where `stand` is finite, the floor's full gradient over the footprint
 *   (samples at the center and `footprint` m to either side, east and north) is read after each
 *   step, and a body on ground steeper than `stand` is on the ground but does not stand: the
 *   host slides it (the fall line comes with the reading). With `stand` Infinity nothing is
 *   read.
 * - **Water** (D-702). A body may enter water: its floor is the bed under the level the provider
 *   gives, and each step reports the level and the depth over the feet.
 * - **Never under the ground.** The ground under a standing body is provisional where tiles have
 *   not loaded and rises under it as they arrive. A body whose column has no floor at or a step
 *   over its feet is in the rock: it is lifted onto the lowest floor over them (`above`), and the
 *   step says so. A body inside an open tunnel stands on the bore's floor and is never lifted. A
 *   body put down where the ground is not known yet waits for it (`place`, `settle`).
 * - **Obstacles** (WP-2.119). With `obstacles` set, a disc of the spec's `radius` stops at the
 *   trees, rocks and structures round it and slides on along them, whatever the move's length;
 *   decks, landings and stones within a step carry it as the ground does, and so does the top of
 *   anything it comes down on. A body found inside one (put down there, or records come in round
 *   it) is pushed out a little a step and walks free meanwhile, so nothing holds it for good.
 *   Without `obstacles` nothing changes.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { localFrame } from '../edits/frame';
import type { BodyContact, BodyObstacles, BodyShape, BodySlide, BodySupport } from './obstacles';

/** A column of the layered ground: its floor (−Infinity where none is within reach) and ceiling (m). */
export interface BodyColumn {
  floor: number;
  ceiling: number;
}

/** The ground as a body reads it (D-703): heights above sea level (m), or null where unknown. */
export interface BodyGround {
  /** The top surface: the highest ground over a direction. */
  height(d: Readonly<Vec3d>): number | null;
  /**
   * The layered ground (D-111): the highest floor at or under `feet + reach` and the ceiling over
   * it, null if unknown. Without it, the surface is the floor everywhere.
   */
  layers?(d: Readonly<Vec3d>, feet: number, reach: number): BodyColumn | null;
  /**
   * The lowest floor over `feet` (m) in the column, null where none is or it is not known; where
   * a body in the rock is lifted to. Without it, the top surface where it is over the feet.
   */
  above?(d: Readonly<Vec3d>, feet: number): number | null;
  /**
   * The water's surface (m) over a direction, null where it is dry or not known (D-702). It may
   * move from step to step, as the tide moves it.
   */
  waterLevel?(d: Readonly<Vec3d>): number | null;
}

/** The body's shape and limits; every figure is a tuning value of its host (D-700). */
export interface BodySpec {
  /** The capsule's height (m): no room under a lower ceiling. */
  height: number;
  /** Half the footprint (m): the stand's gradient is read this far to either side of the center. */
  footprint: number;
  /** The capsule's radius (m) against obstacles: `BODY_RADIUS` where absent. */
  radius?: number;
  /** A rise under this is stepped up whatever its slope (m). */
  step: number;
  /** On the ground the feet follow it down this far per step before it counts as a fall (m). */
  stepDown: number;
  /** The steepest climb along a move (rise over run), read over `probe` m ahead. */
  climb: number;
  probe: number;
  /** The steepest ground (rise over run, the full gradient) the body stands on; Infinity for any. */
  stand: number;
  /** Gravity (m/s²). */
  gravity: number;
}

/** Why a move was refused. */
export type BodyBlock =
  /** The ground ahead is not known yet. */
  | 'unknown'
  /** No floor within reach ahead: a tunnel's wall, the rock, a rise too steep to reach. */
  | 'wall'
  /** The ceiling ahead leaves less room than the body's height. */
  | 'ceiling'
  /** The host's gate refused the column. */
  | 'gate'
  /** In the air, the floor ahead stands more than a step over the feet. */
  | 'ledge'
  /** On the ground, the climb along the move is steeper than `climb`. */
  | 'slope'
  /** An obstacle stands in the way and leaves no way along it. */
  | 'obstacle';

/** A landing (D-701): the vertical speed at impact and the free fall it equals. */
export interface BodyFall {
  /** The downward speed at impact (m/s, positive). */
  speed: number;
  /** The height of a free fall from rest to that speed, v²/2g (m). */
  height: number;
  /** The water's depth over the floor where the body landed (m; 0 where dry). */
  depth: number;
}

/** What one step did: the contacts, whether the body stands, and the fall when it lands. */
export interface BodyStep {
  /** Meters moved over the ground this step (0 if refused or none asked). */
  moved: number;
  /** Why the move was refused; null if it was taken or none was asked. */
  blocked: BodyBlock | null;
  /** Whether a body found in the rock was lifted onto the floor over it. */
  lifted: boolean;
  /** Whether the body is on a floor after the step. */
  onGround: boolean;
  /** The floor under the feet (m), null in the rock or where it is not known. */
  floor: number | null;
  /** The ceiling over that floor (m), Infinity in the open. */
  ceiling: number;
  /** Whether a ceiling stopped a rise this step. */
  hitCeiling: boolean;
  /** The floor's full gradient over the footprint (rise over run); NaN when not read. */
  slope: number;
  /** On the ground and no steeper than `stand`. */
  standing: boolean;
  /** The water's surface over the feet (m), null where dry or unknown; its depth over the floor (m). */
  water: number | null;
  depth: number;
  /** The landing this step, or null. */
  landed: BodyFall | null;
  /** What the body met on its way this step, also where it slid on; null for nothing. */
  contact: BodyContact | null;
  /** How far the body was pushed out of an obstacle it stood in (m), 0 for none. */
  pushed: number;
}

/** The gradient of the floor over a footprint: its steepness and the way down. */
export interface BodySlope {
  /** Rise over run of the full gradient. */
  slope: number;
  /** The fall line: the unit tangent downhill at the center (zero on flat ground). */
  down: Vec3d;
}

/** A host's rule for entering a column: false refuses the move (`BodyBlock` 'gate'). */
export type BodyGate = (to: Readonly<Vec3d>, floor: number) => boolean;

/** A body's radius against obstacles where its spec names none (m). */
export const BODY_RADIUS = 0.35;
/** A floor that rises no more than this along a move is level (rise over run): a river's surface. */
const LEVEL = 0.01;

const next = new Vec3d();
const probe = new Vec3d();
const side = new Vec3d();
const shift = new Vec3d();

export class KinematicBody {
  /** Unit direction under the feet. */
  readonly spot = new Vec3d(0, 0, 1);
  /** Height of the feet above sea level (m). */
  height = 0;
  /** Vertical speed (m/s, up positive). */
  climb = 0;
  onGround = false;
  /** How often a body found in the rock was lifted onto the floor over it (a count, for checks). */
  lifts = 0;
  /** The host's rule for entering a column, null for none. */
  gate: BodyGate | null = null;
  /** What stands on the ground (WP-2.119), null for the bare ground. */
  obstacles: BodyObstacles | null = null;
  /** The last step's report, reused from step to step. */
  readonly last: BodyStep = {
    moved: 0,
    blocked: null,
    lifted: false,
    onGround: false,
    floor: null,
    ceiling: Infinity,
    hitCeiling: false,
    slope: NaN,
    standing: false,
    water: null,
    depth: 0,
    landed: null,
    contact: null,
    pushed: 0,
  };
  private readonly fall: BodyFall = { speed: 0, height: 0, depth: 0 };
  private readonly shape: BodyShape = { radius: BODY_RADIUS, height: 0, step: 0 };
  private readonly slid: BodySlide = { move: new Vec3d(), contact: null };
  private readonly under: BodySupport = { floor: -Infinity, slope: 0, ceiling: Infinity };
  private readonly merged: BodyColumn = { floor: 0, ceiling: 0 };
  /**
   * How tall the body is where it stands (m): its height, or the room under a deck that the rising
   * water, or a set clock, has lifted its head into. It then moves as one that tall would, so it
   * gets out from under the deck and never farther up into it.
   */
  private tall = 0;
  /** The slope of the obstacle the last column's floor lies on, NaN where it is the ground's. */
  private carried = NaN;
  private readonly gradient: BodySlope = { slope: 0, down: new Vec3d() };
  /** Where `place` put the body down while the ground was unknown: its `feet`, else null. */
  private pending: number | null = null;

  /**
   * `radius` is the planet's (m); `spec` the body's shape and limits, which a host may change
   * between steps.
   */
  constructor(
    readonly radius: number,
    readonly ground: BodyGround,
    public spec: BodySpec,
  ) {}

  /**
   * Puts the body over `dir`, still, on the highest floor at or under `feet` (m; the top surface
   * by default, so a tunnel's floor is reached by putting it down at the floor's height). Where
   * the ground is not known yet, the body waits over `dir` until it is (`settle`).
   */
  place(dir: Readonly<Vec3d>, feet = Infinity): void {
    this.spot.copy(dir).normalize();
    this.climb = 0;
    this.pending = feet;
    this.settle();
  }

  /** Whether the body waits for the ground where it was put down. */
  get waiting(): boolean {
    return this.pending !== null;
  }

  /** Puts a waiting body down once its ground is known; true when it is down (or was). */
  settle(): boolean {
    if (this.pending === null) return true;
    const feet = this.pending;
    const c = this.column(this.spot, feet, this.spec.step);
    if (c === null) {
      this.height = 0;
      this.onGround = false;
      return false;
    }
    // No floor at or under `feet` (put down in the rock): the lowest one over them.
    const g = c.floor > -Infinity ? c.floor : this.floorAbove(this.spot, feet);
    // Under the sea, on its level: the host's float or the next step takes it from there.
    const sea =
      g !== null && g < 0 && this.ground.waterLevel ? this.ground.waterLevel(this.spot) : 0;
    this.height = Math.max(Math.min(0, sea ?? g!), g ?? 0);
    this.onGround = g !== null;
    this.pending = null;
    return true;
  }

  /** The lowest floor over `feet` at `d` (m): the ground's, or the top surface; null if none. */
  floorAbove(d: Readonly<Vec3d>, feet: number): number | null {
    if (this.ground.above) return this.ground.above(d, feet);
    const c = this.column(d, Infinity, 0);
    return c && c.floor > feet ? c.floor : null;
  }

  /**
   * The column at `d` for feet `feet` m high and a reach over them: the ground's, with what stands
   * on it. An obstacle's top is a floor within a step of the feet, never at a farther reach.
   */
  column(d: Readonly<Vec3d>, feet: number, reach: number): BodyColumn | null {
    const c = this.bare(d, feet, reach);
    this.carried = NaN;
    // Over a rock wall, or put down on the top surface wherever it is, the ground alone answers.
    if (!this.obstacles || c === null || c.floor === -Infinity || feet === Infinity) return c;
    const o = this.obstacles.support(d, feet, this.capsule(), this.under);
    if (o.floor === -Infinity && o.ceiling === Infinity) return c;
    const m = this.merged;
    m.floor = c.floor;
    if (o.floor > c.floor) {
      m.floor = o.floor;
      this.carried = o.slope;
    }
    m.ceiling = Math.min(c.ceiling, o.ceiling);
    return m;
  }

  private capsule(): BodyShape {
    const s = this.shape;
    s.radius = this.spec.radius ?? BODY_RADIUS;
    s.height = this.tall;
    s.step = this.spec.step;
    return s;
  }

  /** The ground's own column: the layers', or the surface's. */
  private bare(d: Readonly<Vec3d>, feet: number, reach: number): BodyColumn | null {
    if (this.ground.layers) return this.ground.layers(d, feet, reach);
    const g = this.ground.height(d);
    return g === null ? null : { floor: g, ceiling: Infinity };
  }

  /** The room over the feet (m): the ceiling less the feet's height, Infinity in the open. */
  headroom(): number {
    const c = this.column(this.spot, this.height, this.spec.step);
    return c ? c.ceiling - this.height : Infinity;
  }

  /** Leaves the ground upward at `speed` (m/s). */
  jump(speed: number): void {
    this.climb = speed;
    this.onGround = false;
  }

  /**
   * The floor's full gradient over the footprint at `d` for feet `feet` m high: central
   * differences between the floors `footprint` m east and west, north and south (D-700's three
   * samples across a line, on both axes). Null where a sample is not known or has no floor.
   */
  slopeAt(d: Readonly<Vec3d>, feet: number): BodySlope | null {
    const r = this.spec.footprint;
    const reach = this.spec.step + r * Math.max(1, this.spec.stand);
    const { east, north } = localFrame(d);
    const at = (ax: Readonly<Vec3d>, k: number): number | null => {
      side
        .copy(d)
        .addScaled(ax, (k * r) / this.radius)
        .normalize();
      const c = this.bare(side, feet, reach);
      return c && c.floor > -Infinity ? c.floor : null;
    };
    const e1 = at(east, 1);
    const e0 = at(east, -1);
    const n1 = at(north, 1);
    const n0 = at(north, -1);
    if (e1 === null || e0 === null || n1 === null || n0 === null) return null;
    const gx = (e1 - e0) / (2 * r);
    const gy = (n1 - n0) / (2 * r);
    const g = this.gradient;
    g.slope = exact.hypot(gx, gy);
    g.down.set(0, 0, 0);
    if (g.slope > 0) g.down.addScaled(east, -gx / g.slope).addScaled(north, -gy / g.slope);
    return g;
  }

  /**
   * One step: moves the feet by `move` (a tangent at the spot, m) if the ground lets them, then
   * follows the floor or falls for `dt` seconds. A waiting body is put down first if it can be,
   * and otherwise stays where it is. `dist` is the move's length, where the host has it from
   * its own components. Returns the step's report (`last`, reused).
   */
  step(move: Readonly<Vec3d>, dt: number, dist = move.length()): BodyStep {
    const r = this.last;
    r.moved = 0;
    r.blocked = null;
    r.lifted = false;
    r.hitCeiling = false;
    r.landed = null;
    r.slope = NaN;
    r.contact = null;
    r.pushed = 0;
    if (!this.settle()) {
      this.report(null, Infinity);
      return r;
    }
    const s = this.spec;
    this.tall = s.height;
    // In the rock (the ground rose past the feet): onto the floor over them, before moving.
    r.lifted = this.unbury();
    if (this.obstacles) r.pushed = this.free();
    if (dist > 0) {
      let way = move;
      let long = dist;
      if (this.obstacles) {
        const slid = this.obstacles.slide(this.spot, move, this.height, this.capsule(), this.slid);
        r.contact = slid.contact;
        if (slid.contact) {
          way = slid.move;
          long = way.length();
        }
      }
      // Under this a slide is no way on, only the skin it keeps.
      if (long < 1e-3 * dist) r.blocked = 'obstacle';
      else {
        next
          .copy(this.spot)
          .addScaled(way, 1 / this.radius)
          .normalize();
        const block = this.sweep(next, way, long);
        if (block === null) {
          this.spot.copy(next);
          r.moved = long;
        } else r.blocked = block;
      }
    }
    if (this.unbury()) r.lifted = true;
    // Vertical: on the ground follow it, in the air fall under gravity.
    const col = this.column(this.spot, this.height, s.step);
    // No floor under the feet (the rock): hold where they are.
    const g = col && col.floor > -Infinity ? col.floor : null;
    const ceiling = col ? col.ceiling : Infinity;
    if (this.onGround) {
      if (g === null) return this.report(g, ceiling);
      const drop = this.height - g;
      if (drop > s.stepDown) {
        this.onGround = false;
        this.climb = 0;
      } else {
        this.height = g;
        return this.report(g, ceiling);
      }
    }
    // No ground known under the feet yet (tiles still loading): hold, rather than fall forever.
    if (g === null) return this.report(g, ceiling);
    this.climb -= s.gravity * dt;
    this.height += this.climb * dt;
    // A ceiling stops a rise.
    if (col && this.height + s.height > col.ceiling) {
      this.height = Math.max(g, col.ceiling - s.height);
      this.climb = Math.min(0, this.climb);
      r.hitCeiling = true;
    }
    if (this.height <= g) {
      const speed = Math.max(0, -this.climb);
      this.height = g;
      this.climb = 0;
      this.onGround = true;
      this.report(g, ceiling);
      const f = this.fall;
      f.speed = speed;
      f.height = (speed * speed) / (2 * s.gravity);
      f.depth = r.depth;
      r.landed = f;
      return r;
    }
    return this.report(g, ceiling);
  }

  /** Moves a body found inside an obstacle some way out of it, where the ground lets it; how far (m). */
  private free(): number {
    const far = this.obstacles!.push(this.spot, this.height, this.capsule(), shift);
    if (far === 0) return 0;
    next
      .copy(this.spot)
      .addScaled(shift, 1 / this.radius)
      .normalize();
    const s = this.spec;
    const c = this.column(next, this.height, s.step + far * s.climb);
    if (c === null || c.floor === -Infinity) return 0;
    if (c.ceiling - Math.max(c.floor, this.height) < this.tall) return 0;
    if (this.gate && !this.gate(next, c.floor)) return 0;
    this.spot.copy(next);
    return far;
  }

  /** Fills the step's ground contacts and its standing. */
  private report(floor: number | null, ceiling: number): BodyStep {
    const r = this.last;
    r.onGround = this.onGround;
    r.floor = floor;
    r.ceiling = ceiling;
    const level = this.ground.waterLevel?.(this.spot) ?? null;
    r.water = level;
    r.depth = level !== null && floor !== null ? Math.max(0, level - floor) : 0;
    r.standing = this.onGround;
    // On a deck or a stone, its own slope; the ground beside it lies elsewhere.
    if (this.onGround && !Number.isNaN(this.carried)) {
      r.slope = this.carried;
      r.standing = this.carried <= this.spec.stand;
    } else if (this.onGround && this.spec.stand < Infinity) {
      const g = this.slopeAt(this.spot, this.height);
      r.slope = g ? g.slope : NaN;
      if (g && g.slope > this.spec.stand) r.standing = false;
    }
    return r;
  }

  /**
   * Lifts a body in the rock onto the floor over it: where its column has no floor at or a step
   * over its feet, the ground having risen past them (a provisional height refined, an edit
   * come in). Inside an open tunnel the bore's floor is under the feet: nothing happens.
   */
  private unbury(): boolean {
    const c = this.column(this.spot, this.height, this.spec.step);
    if (c === null) return false;
    if (c.floor > -Infinity) {
      this.tall = Math.min(this.spec.height, c.ceiling - this.height);
      return false;
    }
    const g = this.floorAbove(this.spot, this.height);
    if (g === null) return false;
    this.height = g;
    this.climb = 0;
    this.onGround = true;
    this.lifts++;
    return true;
  }

  /** Why the feet may not move to `to` (a step `move` of `dist` m from the spot), or null if they may. */
  private sweep(to: Vec3d, move: Readonly<Vec3d>, dist: number): BodyBlock | null {
    const s = this.spec;
    // The floor ahead within what any allowed move could climb.
    const c = this.column(to, this.height, s.step + dist * s.climb);
    if (c === null) return 'unknown';
    // No floor within reach: a wall, the rock beside a tunnel, or a rise too steep.
    if (c.floor === -Infinity) return 'wall';
    const g = c.floor;
    // No room for the body under the ceiling.
    const room = c.ceiling - Math.max(g, this.height);
    if (this.tall < s.height) {
      // Its head is in a deck already: on along the level, but up neither a bank nor the deck.
      const up = g - this.height > LEVEL * dist;
      if (up && (room < this.tall || !Number.isNaN(this.carried))) return 'ceiling';
    } else if (room < s.height) return 'ceiling';
    if (this.gate && !this.gate(to, g)) return 'gate';
    // In the air the feet pass over anything below them and stop at anything above.
    if (!this.onGround) return g <= this.height + s.step ? null : 'ledge';
    // The climb over the probe along the move, unless the rise is a small step.
    probe
      .copy(this.spot)
      .addScaled(move, s.probe / Math.max(dist, 1e-6) / this.radius)
      .normalize();
    const a = this.column(probe, this.height, s.step + s.probe * s.climb);
    // A wall within the probe's reach stops the move as a steep rise does.
    if (a && a.floor === -Infinity) return 'wall';
    const ahead = a?.floor ?? g;
    const rise = Math.max(g, ahead) - this.height;
    if (rise <= s.step) return null;
    return (ahead - this.height) / s.probe <= s.climb ? null : 'slope';
  }
}
