/**
 * The walker: a placeholder third-person character on the ground. It stands on the one
 * height function (the drawn surface where a tile is resident, the height service's grid
 * elsewhere), moves along great circles from the input layer's intent (src/app/input/), turns
 * with Q, E, the arrows and the mouse, runs or walks, refuses slopes steeper than MAX_SLOPE and
 * water deeper than WADE_DEPTH, and hands the chase camera a pose each frame. It steps at a
 * fixed rate (`step`) and is drawn between its last two steps (`pose`). Float64 and free of
 * three.js; `WalkerFigure` draws it.
 *
 * Speeds and limits are tuning values for feel, not measurements of anyone.
 */
import { Group, Matrix4, Mesh, Vector3 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { latLonToDirection } from '../core/coords';
import { DEG } from '../core/units';
import { Vec3d } from '../core/vec3d';
import { placeCameraRelative } from '../render/common/cameraRelative';
import {
  inkModelMaterial,
  libraryModel,
  litModelMaterial,
  modelGeometry,
} from '../render/common/models/threeModel';
import { moveOnSphere } from '../render/common/sphereMove';
import type { SpherePlace } from '../render/common/sphereMove';
import type { ChaseRig, ChaseTarget } from '../render/world/camera/chaseCamera';
import type { PlanetLighting } from '../render/world/lighting/planetLighting';
import { localFrame } from '../world/edits/frame';

/** Walking and running speed (m/s) and how fast the speed eases toward them (1/s). */
export const WALK_SPEED = 1.6;
export const RUN_SPEED = 5.5;
export const WALK_ACCEL = 10;
/** Steepest slope the walker climbs (rise over run), and the deepest water it wades into (m). */
export const MAX_SLOPE = Math.tan(50 * DEG);
export const WADE_DEPTH = 0.6;
/** Turning speed on the keys (rad/s). */
export const TURN_RATE = 180 * DEG;
/** The camera's reference point above the feet (m): the head's center, which it orbits. */
export const EYE_REF = 1.62;

/**
 * The chase rig for a walker: close behind, a little above, looking a few meters ahead, all
 * about the head (EYE_REF), so an orbit turns around it: the eye 2.7 m above the feet.
 */
export const WALKER_RIG: ChaseRig = {
  distance: 4.5,
  height: 1.08,
  groundDistance: 4.5,
  groundHeight: 1.08,
  aimAhead: 2.5,
  aimUp: 0.28,
  rotation: 3,
  stretch: 2,
  stretchPerAccel: 0,
  fov: 50 * DEG,
  // Fixed behind the walker (no lag), and pulled in rather than lifted by the ground.
  rigid: true,
  pullIn: true,
};

export class Walker {
  readonly place: SpherePlace = { lat: 0, lon: 0, heading: 0 };
  /** Unit direction under the feet. */
  readonly spot = new Vec3d(0, 0, 1);
  /** −1..1 each, from the input layer's intent; `turn` clockwise positive. */
  readonly input = { forward: 0, right: 0, turn: 0, run: true };
  speed = 0;
  /** The ground under the feet (m, displayed), or null until a tile has answered. */
  groundHeight: number | null = null;
  /** The one height function as the scene shows it: null where nothing is known yet. */
  groundAt: (d: Readonly<Vec3d>) => number | null = () => null;
  /** Whether a direction is water; null where nothing is known yet. */
  waterAt: ((d: Readonly<Vec3d>) => boolean | null) | null = null;
  /** Distance walked (m), for the figure's stride. */
  walked = 0;
  /** The pose drawn this frame, between the last two steps (`pose`). */
  readonly renderSpot = new Vec3d(0, 0, 1);
  renderHeading = 0;
  renderGround = 0;
  private readonly trial: SpherePlace = { lat: 0, lon: 0, heading: 0 };
  private readonly trialDir = new Vec3d();
  private readonly prevSpot = new Vec3d(0, 0, 1);
  private prevHeading = 0;
  private prevGround = 0;

  constructor(readonly radius: number) {}

  /** Puts the walker over `dir`, facing `heading` (rad clockwise from north), standing still. */
  setPlace(dir: Readonly<Vec3d>, heading: number): void {
    this.spot.copy(dir).normalize();
    this.place.lat = Math.asin(Math.max(-1, Math.min(1, this.spot.y)));
    this.place.lon = Math.atan2(this.spot.x, this.spot.z);
    this.place.heading = heading;
    this.groundHeight = null;
    this.speed = 0;
    this.prevSpot.copy(this.spot);
    this.prevHeading = heading;
    this.prevGround = 0;
  }

  get heading(): number {
    return this.place.heading;
  }

  /** Turns by `d` radians (positive clockwise, as the mouse moves right). */
  turn(d: number): void {
    const h = this.place.heading + d;
    this.place.heading = h - 2 * Math.PI * Math.floor((h + Math.PI) / (2 * Math.PI));
  }

  /** The feet, planet-centered (m). */
  feet(out = new Vec3d()): Vec3d {
    return out.copy(this.spot).scale(this.radius + Math.max(0, this.groundHeight ?? 0));
  }

  /** Steps by `dt` seconds and writes the chase camera's target (a step and its pose). */
  update(dt: number, target: ChaseTarget): void {
    this.step(dt);
    this.pose(1, target);
  }

  /** One step of `dt` seconds (the fixed step of src/app/input/fixedStep.ts). */
  step(dt: number): void {
    this.prevSpot.copy(this.spot);
    this.prevHeading = this.place.heading;
    this.prevGround = this.groundHeight ?? 0;
    const inp = this.input;
    if (inp.turn !== 0) this.turn(inp.turn * TURN_RATE * dt);
    const len = Math.hypot(inp.forward, inp.right);
    const want = (inp.run ? RUN_SPEED : WALK_SPEED) * Math.min(1, len);
    this.speed += (want - this.speed) * Math.min(1, dt * WALK_ACCEL);
    if (this.speed < 0.01) this.speed = 0;
    // The ground under the feet, once a tile answers.
    const here = this.groundAt(this.spot);
    if (here !== null) this.groundHeight = here;
    if (this.speed > 0 && len > 0) {
      const step = this.speed * dt;
      const t = this.trial;
      t.lat = this.place.lat;
      t.lon = this.place.lon;
      t.heading = this.place.heading;
      moveOnSphere(t, (step * inp.forward) / len, (step * inp.right) / len, this.radius);
      latLonToDirection(t.lat, t.lon, this.trialDir);
      const g = this.groundAt(this.trialDir);
      const ok =
        g !== null &&
        (this.groundHeight === null ||
          (g - this.groundHeight) / Math.max(step, 1e-3) <= MAX_SLOPE) &&
        !(this.waterAt?.(this.trialDir) === true && g < WADE_DEPTH);
      if (ok) {
        this.place.lat = t.lat;
        this.place.lon = t.lon;
        this.place.heading = t.heading;
        this.spot.copy(this.trialDir);
        this.groundHeight = g;
        this.walked += step;
      } else this.speed = 0;
    }
  }

  /**
   * The pose `alpha` (0..1) of the way from the step before the last to the last, for drawing
   * at any frame rate; writes the chase camera's target from it.
   */
  pose(alpha: number, target: ChaseTarget): void {
    const a = Math.max(0, Math.min(1, alpha));
    this.renderSpot
      .copy(this.prevSpot)
      .scale(1 - a)
      .addScaled(this.spot, a)
      .normalize();
    let dh = this.place.heading - this.prevHeading;
    dh -= 2 * Math.PI * Math.round(dh / (2 * Math.PI));
    this.renderHeading = this.prevHeading + dh * a;
    this.renderGround = this.prevGround + ((this.groundHeight ?? 0) - this.prevGround) * a;
    const { east, north } = localFrame(this.renderSpot);
    const sh = Math.sin(this.renderHeading);
    const ch = Math.cos(this.renderHeading);
    target.forward.set(0, 0, 0).addScaled(north, ch).addScaled(east, sh);
    target.up.copy(this.renderSpot);
    target.pos
      .copy(this.renderSpot)
      .scale(this.radius + Math.max(0, this.renderGround))
      .addScaled(this.renderSpot, EYE_REF);
    target.velocity.copy(target.forward).scale(this.speed);
    target.onGround = true;
  }
}

/** The walker's model: the `figure-walker` spec as a lit mesh with its ink outline, placed camera-relative. */
export class WalkerFigure {
  readonly group = new Group();
  /** Ink width in world meters (set per frame from the pixel size and distance). */
  readonly inkOffset = uniform(0.02);
  private readonly basis = new Matrix4();
  private readonly fwd = new Vector3();
  private readonly up = new Vector3();
  private readonly right = new Vector3();
  private readonly feet = new Vec3d();
  private readonly tmp = new Vec3d();

  constructor(lighting: PlanetLighting) {
    const geometry = modelGeometry(libraryModel('figure-walker'));
    const lit = new Mesh(geometry, litModelMaterial(lighting));
    const ink = new Mesh(geometry, inkModelMaterial(this.inkOffset));
    lit.frustumCulled = ink.frustumCulled = false;
    this.group.add(lit, ink);
  }

  /** Places the figure at the walker's feet, facing its heading; `radPerPixel` sizes the ink. */
  place(walker: Walker, eye: Readonly<Vec3d>, radPerPixel: number, inkPx = 1.5): void {
    this.feet.copy(walker.renderSpot).scale(walker.radius + Math.max(0, walker.renderGround));
    // A small bob while moving, on the stride.
    if (walker.speed > 0.05)
      this.feet.addScaled(walker.renderSpot, 0.03 * Math.abs(Math.sin(walker.walked * 4)));
    placeCameraRelative(this.group, this.feet, eye);
    const { east, north } = localFrame(walker.renderSpot);
    const sh = Math.sin(walker.renderHeading);
    const ch = Math.cos(walker.renderHeading);
    this.tmp.set(0, 0, 0).addScaled(north, ch).addScaled(east, sh);
    this.fwd.set(this.tmp.x, this.tmp.y, this.tmp.z);
    this.up.set(walker.renderSpot.x, walker.renderSpot.y, walker.renderSpot.z);
    // The model frame: +x forward, +y up, +z to the right (x × y).
    this.right.copy(this.fwd).cross(this.up);
    this.basis.makeBasis(this.fwd, this.up, this.right);
    this.group.quaternion.setFromRotationMatrix(this.basis);
    const d = this.feet.distanceTo(eye);
    this.inkOffset.value = inkPx * radPerPixel * Math.max(1, d);
  }
}
