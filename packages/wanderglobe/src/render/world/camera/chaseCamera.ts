/**
 * The chase camera: behind and slightly above whatever it follows (a walker, a
 * rider, a flying mount), attached through springs so it lags turns and
 * acceleration while keeping its target near the center of the screen. Float64
 * and free of three.js, like the observer camera, so it is testable; the scene
 * copies its eye and axes onto the camera at the origin.
 *
 * - **Frame.** The camera's own forward and up axes follow the target's with
 *   critically damped springs (rotation lag); off the ground the forward axis
 *   leans toward the velocity in the target's vertical plane, so what lies along
 *   the path shows above the target, while sideways it follows the heading; its up
 *   leans a third of the way toward the local vertical, so the horizon stays
 *   readable in a roll.
 * - **Distance.** The offset behind the target stretches with forward
 *   acceleration through a spring (acceleration lag).
 * - **Free look.** While held, yaw and pitch offsets orbit the camera around the
 *   target; released, they spring back (or stay, with `stickyLook`).
 * - **Ground.** On the ground the camera lowers and closes in. It never drops
 *   below the ground: the eye stays 1.5 m above it, and samples along the line
 *   from the target to the eye lift it over rising terrain; a rig with `pullIn`
 *   (the walker's) pulls the eye in along that line instead, so it can look up from
 *   just above the ground. A `rigid` rig has no rotation lag. With the layered ground
 *   (`layersAt`, D-111) the same march stops at a tunnel's ceiling and walls: a sample must
 *   lie `PULL_CLEARANCE` over its floor and under its ceiling, and a sample in the rock beside
 *   the bore has no floor, so the boom shortens inside the bore rather than poking into the hill.
 * - **Zoom.** `zoom` scales the rig's distances, so the framing's angles hold; 1 is
 *   the rig.
 */
import { DEG } from '../../../core/units';
import type { Meters, Radians } from '../../../core/units';
import { Vec3d } from '../../../core/vec3d';

export interface ChaseRig {
  /** Behind and above the target off the ground (m). */
  distance: Meters;
  height: Meters;
  /** On the ground. */
  groundDistance: Meters;
  groundHeight: Meters;
  /** The look point ahead of and above the target (m). */
  aimAhead: Meters;
  aimUp: Meters;
  /** Natural frequencies (rad/s): rotation lag and distance lag. */
  rotation: number;
  stretch: number;
  /** Extra distance per m/s² of forward acceleration. */
  stretchPerAccel: number;
  /** Vertical field of view (rad). */
  fov: Radians;
  /** No rotation lag: the camera stays fixed behind the target (a walker). */
  rigid?: boolean;
  /**
   * Where the ground blocks the line from the target to the eye, pull the eye in along it
   * (to as close as `MIN_PULL`) instead of lifting it, so the view can look up from below.
   */
  pullIn?: boolean;
  /** The zoom's range as distances on the ground (m); the module's MIN_ZOOM..MAX_ZOOM by default. */
  minDistance?: Meters;
  maxDistance?: Meters;
}

/**
 * A fast, loose default rig: well back and a little above, for something the
 * size of a cart. Walkers and riders set their own.
 */
export const DEFAULT_RIG: ChaseRig = {
  distance: 19,
  height: 4,
  groundDistance: 14,
  groundHeight: 2.6,
  aimAhead: 25,
  aimUp: 1,
  rotation: 3.5,
  stretch: 2,
  stretchPerAccel: 0.25,
  fov: 50 * DEG,
};

/** The pose the camera follows. */
export interface ChaseTarget {
  /** The target's reference point (world, m). */
  pos: Vec3d;
  /** The target's forward and up axes (world unit vectors). */
  forward: Vec3d;
  up: Vec3d;
  /** Velocity (world, m/s). */
  velocity: Vec3d;
  onGround: boolean;
}

const MIN_CLEARANCE = 1.5;
/** A pulled-in eye stays this far above the ground (m) and this close to the target at least. */
const PULL_CLEARANCE = 0.25;
export const MIN_PULL = 0.4;
/** On the layered ground the eye keeps this far (m) off a tunnel's walls (the ground's inset). */
export const PULL_INSET = 0.35;
/** How fast a pulled-in eye eases back out (1/s). */
const PULL_EASE = 4;
const MAX_LOOK_PITCH = 80 * DEG;

/** The range of `zoom`, and the factor of one wheel step. */
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 3;
const ZOOM_STEP = 1.12;

function smooth(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

/**
 * The default rig's look point is 25 m ahead of the target, which frames the way ahead
 * from behind; as free look turns the eye away from behind, the look point moves onto
 * the target (fully at ORBIT_FULL off center), so the eye orbits the target itself
 * rather than a point in front of it.
 * `cosLook` is the cosine of the angle between the eye's direction and straight behind.
 */
export const ORBIT_FULL = 45 * DEG;
export function orbitWeight(cosLook: number): number {
  const a = Math.acos(Math.max(-1, Math.min(1, cosLook)));
  return smooth(a / ORBIT_FULL);
}

/** Critically damped spring step for a scalar. */
function spring(x: number, v: number, target: number, omega: number, dt: number): [number, number] {
  const a = omega * omega * (target - x) - 2 * omega * v;
  const nv = v + a * dt;
  return [x + nv * dt, nv];
}

export class ChaseCamera {
  rig: ChaseRig = DEFAULT_RIG;
  readonly target: ChaseTarget = {
    pos: new Vec3d(0, 0, 1),
    forward: new Vec3d(1, 0, 0),
    up: new Vec3d(0, 0, 1),
    velocity: new Vec3d(),
    onGround: true,
  };
  /** Free look: offsets (rad) and whether the player holds them. */
  lookYaw = 0;
  lookPitch = 0;
  lookHeld = false;
  /** Scale on the rig's distances (MIN_ZOOM..MAX_ZOOM); 1 is the rig's framing. */
  zoom = 1;
  /** The displayed ground height at a unit direction, or null if unknown: the scene gives the
   * drawn surface with its snow (WP-2.47), so the eye keeps its clearance from the snow. */
  groundAt: ((d: Readonly<Vec3d>) => number | null) | null = null;
  /** The lowest the surface given lies (m): the mean sea's level, or lower where a tide moves it. */
  lowest = 0;
  /**
   * The layered ground at a unit direction for a point `h` m high (D-111): the highest floor at
   * or under it (−Infinity where none: the rock) and the ceiling over that floor, null if
   * unknown. A pullIn rig marches against it, where given, instead of `groundAt`.
   */
  layersAt: ((d: Readonly<Vec3d>, h: number) => { floor: number; ceiling: number } | null) | null =
    null;
  /** Highest displayed terrain (m), for the far plane. */
  terrainMaxHeight: Meters = 0;

  /** Outputs, planet-centered world frame, float64. */
  readonly eye = new Vec3d();
  readonly forward = new Vec3d();
  readonly up = new Vec3d();
  /** Free look stays where it is left (a walker's mouse look) instead of springing back. */
  stickyLook = false;
  near: Meters = 0.3;
  far: Meters = 1e5;
  fov: Radians = DEFAULT_RIG.fov;
  /** Height of the eye above the ground (m). */
  height: Meters = 0;

  private readonly camFwd = new Vec3d(1, 0, 0);
  private readonly camUp = new Vec3d(0, 0, 1);
  private readonly fwdVel = new Vec3d();
  private readonly upVel = new Vec3d();
  private dist = DEFAULT_RIG.distance;
  private distVel = 0;
  private lift = DEFAULT_RIG.height;
  private liftVel = 0;
  private lastSpeed = 0;
  private accel = 0;
  /** World seconds per real second for the target's motion. */
  timeRate = 1;
  private initialized = false;
  /** A sticky free look is easing back to center (recenter()). */
  private recentering = false;
  /** The boom's length after the ground pulled it in (m); eases back out (pullIn rigs). */
  private boom = -1;

  /** `rig` picks the target's rig (`DEFAULT_RIG` or its own); reset after changing it. */
  constructor(
    readonly radius: Meters,
    rig: ChaseRig = DEFAULT_RIG,
  ) {
    this.rig = rig;
    this.fov = rig.fov;
  }

  /** Snaps the springs to the target, e.g. on a respawn. */
  reset(): void {
    this.initialized = false;
    this.boom = -1;
  }

  get lat(): Radians {
    const p = this.eye;
    return Math.asin(Math.max(-1, Math.min(1, p.y / (p.length() || 1))));
  }

  get lon(): Radians {
    return Math.atan2(this.eye.x, this.eye.z);
  }

  get altitude(): Meters {
    return this.eye.length() - this.radius;
  }

  get tilt(): Radians {
    return 0;
  }

  /** The view's heading (rad clockwise from north), for the map's camera on a return. */
  get heading(): Radians {
    const p = this.eye;
    const n = p.length() || 1;
    const ux = p.x / n;
    const uy = p.y / n;
    const uz = p.z / n;
    // East = Y × up, north = up × east (+Y through the north pole).
    let ex = uz;
    let ez = -ux;
    const el = Math.hypot(ex, ez) || 1;
    ex /= el;
    ez /= el;
    const nx = uy * ez;
    const ny = uz * ex - ux * ez;
    const nz = -uy * ex;
    const f = this.forward;
    return Math.atan2(f.x * ex + f.z * ez, f.x * nx + f.y * ny + f.z * nz);
  }

  /**
   * Free look by a mouse drag (pixels), `radPerPixel` = vertical FOV / viewport height. Moving
   * the mouse up looks up (the eye goes down behind the target).
   */
  look(dx: number, dy: number, radPerPixel: number): void {
    this.lookYaw += dx * radPerPixel;
    this.lookPitch = Math.max(
      -MAX_LOOK_PITCH,
      Math.min(MAX_LOOK_PITCH, this.lookPitch + dy * radPerPixel),
    );
  }

  /** Moves the camera closer (steps < 0) or farther (steps > 0), one wheel notch per step. */
  zoomBy(steps: number): void {
    const r = this.rig;
    const lo = r.minDistance !== undefined ? r.minDistance / r.groundDistance : MIN_ZOOM;
    const hi = r.maxDistance !== undefined ? r.maxDistance / r.groundDistance : MAX_ZOOM;
    this.zoom = Math.max(lo, Math.min(hi, this.zoom * ZOOM_STEP ** steps));
  }

  /** Eases a sticky free look back to center; a new drag cancels it. */
  recenter(): void {
    this.lookYaw = Math.atan2(Math.sin(this.lookYaw), Math.cos(this.lookYaw));
    this.recentering = true;
  }

  /** Centers free look and the zoom at once (a new target). */
  resetView(): void {
    this.lookYaw = this.lookPitch = 0;
    this.zoom = 1;
    this.recentering = false;
  }

  update(dt: number): void {
    const t = this.target;
    const radial = t.pos.clone().normalize();
    const rig = this.rig;
    if (!this.initialized) {
      this.camFwd.copy(t.forward);
      this.camUp.copy(t.up);
      this.fwdVel.set(0, 0, 0);
      this.upVel.set(0, 0, 0);
      this.dist = (t.onGround ? rig.groundDistance : rig.distance) * this.zoom;
      this.lift = (t.onGround ? rig.groundHeight : rig.height) * this.zoom;
      this.distVel = 0;
      this.liftVel = 0;
      this.lastSpeed = t.velocity.length();
      this.accel = 0;
      this.initialized = true;
    }
    // Forward acceleration in game time, smoothed in real time: under time acceleration a
    // speed change per real second is `timeRate` times harsher than the target's own
    // (a rider reining in at 16× pulled the camera).
    const h = Math.max(dt * Math.max(this.timeRate, 0), 1e-4);
    const speed = t.velocity.length();
    const a = this.timeRate > 0 ? (speed - this.lastSpeed) / h : 0;
    this.lastSpeed = speed;
    this.accel += (a - this.accel) * Math.min(1, dt * 3);
    // In the air the frame leans toward the velocity (85% above 60 m/s): a target
    // descending head-high would otherwise hide where it is going behind itself.
    // Only within the target's own vertical plane: sideways the frame
    // follows the heading, so a target crabbing into a crosswind is seen straight from
    // behind, not side-on along the track.
    const vw = t.onGround ? 0 : 0.85 * smooth((speed - 30) / 30);
    const aimFwd = t.forward.clone();
    if (vw > 0 && speed > 1) {
      const side = t.forward.clone().cross(t.up);
      const ls = side.length();
      const path = t.velocity.clone();
      if (ls > 1e-9) path.addScaled(side, -path.dot(side) / (ls * ls));
      const lp = path.length();
      if (lp > 1e-9)
        aimFwd
          .scale(1 - vw)
          .addScaled(path, vw / lp)
          .normalize();
    }
    const aimUp = t.up.clone();
    aimUp.addScaled(aimFwd, -aimUp.dot(aimFwd)).normalize();
    // Rotation lag: critically damped springs on the camera's axes.
    const w = rig.rotation;
    if (rig.rigid) {
      this.camFwd.copy(aimFwd);
      this.camUp.copy(aimUp);
      this.fwdVel.set(0, 0, 0);
      this.upVel.set(0, 0, 0);
    } else
      for (const [x, v, target] of [
        [this.camFwd, this.fwdVel, aimFwd],
        [this.camUp, this.upVel, aimUp],
      ] as const) {
        const acc = target
          .clone()
          .sub(x)
          .scale(w * w)
          .addScaled(v, -2 * w);
        v.addScaled(acc, dt);
        x.addScaled(v, dt).normalize();
      }
    // Lean the camera's up toward the local vertical; re-orthonormalize.
    const f = this.camFwd.clone().normalize();
    const u = this.camUp.clone().scale(2).addScaled(radial, 1);
    u.addScaled(f, -u.dot(f)).normalize();
    // Distance and height, lower and closer on the ground.
    const dTarget =
      (t.onGround ? rig.groundDistance : rig.distance) * this.zoom +
      rig.stretchPerAccel * Math.max(-10, Math.min(20, this.accel));
    const hTarget = (t.onGround ? rig.groundHeight : rig.height) * this.zoom;
    [this.dist, this.distVel] = spring(this.dist, this.distVel, dTarget, rig.stretch, dt);
    [this.lift, this.liftVel] = spring(this.lift, this.liftVel, hTarget, rig.stretch, dt);
    // Free look springs back when released; a sticky one stays until recentered.
    if (this.lookHeld) this.recentering = false;
    else if (!this.stickyLook || this.recentering) {
      const k = Math.exp(-dt / 0.25);
      this.lookYaw *= k;
      this.lookPitch *= k;
      if (this.recentering && Math.abs(this.lookYaw) + Math.abs(this.lookPitch) < 1e-4) {
        this.lookYaw = this.lookPitch = 0;
        this.recentering = false;
      }
    }
    // Offset behind and above, turned by the free look about the camera's up and right.
    const right = f.clone().cross(u).normalize();
    const cy = Math.cos(this.lookYaw);
    const sy = Math.sin(this.lookYaw);
    const cp = Math.cos(this.lookPitch);
    const sp = Math.sin(this.lookPitch);
    // Direction from the target to the eye.
    const back = f
      .clone()
      .scale(-cy * cp)
      .addScaled(right, -sy * cp)
      .addScaled(u, sp);
    const eye = t.pos
      .clone()
      .addScaled(back, this.dist)
      .addScaled(u, this.lift * cp);
    // Terrain: keep the eye and the line to it above the ground.
    const layers = this.layersAt;
    if ((this.groundAt || layers) && rig.pullIn) {
      // March out from the target; the eye stops short of the first sample under the ground,
      // or, on the layered ground, outside its floor and ceiling (a tunnel's arch and walls).
      const out = eye.clone().sub(t.pos);
      const len = out.length();
      const steps = 16;
      let keep = 1;
      for (let i = 1; i <= steps; i++) {
        const p = t.pos.clone().addScaled(out, i / steps);
        const r = p.length();
        const d = p.clone().scale(1 / r);
        const h = r - this.radius;
        let blocked: boolean;
        if (layers) {
          const c = layers(d, h);
          if (c === null) continue;
          blocked =
            h - Math.max(this.lowest, c.floor) < PULL_CLEARANCE || c.ceiling - h < PULL_CLEARANCE;
        } else {
          const g = this.groundAt!(d);
          if (g === null) continue;
          blocked = h - Math.max(this.lowest, g) < PULL_CLEARANCE;
        }
        if (blocked) {
          keep = (i - 1) / steps;
          break;
        }
      }
      // In at once where the ground blocks, back out over a few tenths of a second after.
      const allowed = Math.max(keep * len, Math.min(MIN_PULL, len));
      this.boom =
        this.boom < 0 || allowed < this.boom
          ? allowed
          : this.boom + (allowed - this.boom) * Math.min(1, dt * PULL_EASE);
      if (this.boom < len) eye.copy(t.pos).addScaled(out, this.boom / Math.max(len, 1e-6));
      const r = eye.length();
      const d = eye.clone().scale(1 / r);
      const c = layers ? layers(d, r - this.radius) : null;
      const g = c && c.floor > -Infinity ? c.floor : (this.groundAt?.(d) ?? null);
      this.height = r - this.radius - Math.max(this.lowest, g ?? 0);
    } else if (this.groundAt) {
      let raise = 0;
      for (let i = 1; i <= 4; i++) {
        const p = t.pos.clone().addScaled(eye.clone().sub(t.pos), i / 4);
        const r = p.length();
        const g = this.groundAt(p.clone().scale(1 / r));
        if (g === null) continue;
        const need = this.radius + g + MIN_CLEARANCE - r;
        raise = Math.max(raise, need * (4 / i));
      }
      if (raise > 0) eye.addScaled(eye.clone().normalize(), Math.min(raise, this.dist * 2));
      const r = eye.length();
      const g = this.groundAt(eye.clone().scale(1 / r));
      this.height = r - this.radius - Math.max(this.lowest, g ?? 0);
      if (g !== null && this.height < MIN_CLEARANCE) {
        eye.scale((this.radius + g + MIN_CLEARANCE) / r);
        this.height = MIN_CLEARANCE;
      }
    } else {
      this.height = eye.length() - this.radius;
    }
    this.eye.copy(eye);
    // Look at a point well ahead of the target, so it sits below the center
    // and the way ahead (the road ahead) shows above it.
    const aim = t.pos
      .clone()
      .addScaled(f, rig.aimAhead * (1 - orbitWeight(cy * cp)))
      .addScaled(u, rig.aimUp * (1 - orbitWeight(cy * cp)));
    this.forward.copy(aim.sub(this.eye)).normalize();
    this.up.copy(u).addScaled(this.forward, -u.dot(this.forward)).normalize();
    this.fov = rig.fov;
    // Clip planes: near enough for the target, far to the horizon past the tallest peaks.
    const R = this.radius;
    const alt = Math.max(2, this.altitude);
    const peak = Math.max(0, this.terrainMaxHeight);
    this.near = 0.3;
    this.far = Math.sqrt(2 * R * alt + alt * alt) + Math.sqrt(2 * R * peak + peak * peak) + 2000;
  }
}
