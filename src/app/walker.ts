/**
 * The walker: a placeholder third-person character on the ground. It stands on the one
 * height function (the drawn surface where a tile is resident, the height service's grid
 * elsewhere), moves along great circles with WASD, turns with the mouse, runs with Shift,
 * refuses slopes steeper than MAX_SLOPE and water deeper than WADE_DEPTH, and hands the
 * chase camera a pose each frame. Float64 and free of three.js; `WalkerFigure` draws it.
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
/** The camera's reference point above the feet (m): about chest height. */
export const EYE_REF = 1.0;

/** The chase rig for a walker: close behind, a little above, looking a few meters ahead. */
export const WALKER_RIG: ChaseRig = {
  distance: 4.5,
  height: 1.7,
  groundDistance: 4.5,
  groundHeight: 1.7,
  aimAhead: 2.5,
  aimUp: 0.9,
  rotation: 3,
  stretch: 2,
  stretchPerAccel: 0,
  fov: 50 * DEG,
};

export class Walker {
  readonly place: SpherePlace = { lat: 0, lon: 0, heading: 0 };
  /** Unit direction under the feet. */
  readonly spot = new Vec3d(0, 0, 1);
  /** −1..1 each, from the keys. */
  readonly input = { forward: 0, right: 0, run: false };
  speed = 0;
  /** The ground under the feet (m, displayed), or null until a tile has answered. */
  groundHeight: number | null = null;
  /** The one height function as the scene shows it: null where nothing is known yet. */
  groundAt: (d: Readonly<Vec3d>) => number | null = () => null;
  /** Whether a direction is water; null where nothing is known yet. */
  waterAt: ((d: Readonly<Vec3d>) => boolean | null) | null = null;
  /** Distance walked (m), for the figure's stride. */
  walked = 0;
  private readonly trial: SpherePlace = { lat: 0, lon: 0, heading: 0 };
  private readonly trialDir = new Vec3d();

  constructor(readonly radius: number) {}

  /** Puts the walker over `dir`, facing `heading` (rad clockwise from north), standing still. */
  setPlace(dir: Readonly<Vec3d>, heading: number): void {
    this.spot.copy(dir).normalize();
    this.place.lat = Math.asin(Math.max(-1, Math.min(1, this.spot.y)));
    this.place.lon = Math.atan2(this.spot.x, this.spot.z);
    this.place.heading = heading;
    this.groundHeight = null;
    this.speed = 0;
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

  /** Steps by `dt` seconds and writes the chase camera's target. */
  update(dt: number, target: ChaseTarget): void {
    const inp = this.input;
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
    // The pose the chase camera follows.
    const { east, north } = localFrame(this.spot);
    const sh = Math.sin(this.place.heading);
    const ch = Math.cos(this.place.heading);
    target.forward.set(0, 0, 0).addScaled(north, ch).addScaled(east, sh);
    target.up.copy(this.spot);
    this.feet(target.pos).addScaled(this.spot, EYE_REF);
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
    walker.feet(this.feet);
    // A small bob while moving, on the stride.
    if (walker.speed > 0.05)
      this.feet.addScaled(walker.spot, 0.03 * Math.abs(Math.sin(walker.walked * 4)));
    placeCameraRelative(this.group, this.feet, eye);
    const { east, north } = localFrame(walker.spot);
    const sh = Math.sin(walker.heading);
    const ch = Math.cos(walker.heading);
    this.tmp.set(0, 0, 0).addScaled(north, ch).addScaled(east, sh);
    this.fwd.set(this.tmp.x, this.tmp.y, this.tmp.z);
    this.up.set(walker.spot.x, walker.spot.y, walker.spot.z);
    // The model frame: +x forward, +y up, +z to the right (x × y).
    this.right.copy(this.fwd).cross(this.up);
    this.basis.makeBasis(this.fwd, this.up, this.right);
    this.group.quaternion.setFromRotationMatrix(this.basis);
    const d = this.feet.distanceTo(eye);
    this.inkOffset.value = inkPx * radPerPixel * Math.max(1, d);
  }
}
