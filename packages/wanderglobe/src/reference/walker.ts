/**
 * The walker: a placeholder third-person character on the ground, the app's side of a
 * character controller: the reference controller (`./controller.ts`) unless its host passes
 * another, as Nornir's shell passes its `CharacterController` (WP-2.115). It feeds the controller the input
 * layer's intent (src/app/input/) and the one height function as the scene shows it (the drawn
 * surface where a tile is resident, the height service's grid elsewhere), steps it at a fixed
 * rate (`step`), draws it between its last two steps (`pose`) and hands the chase camera that
 * pose each frame. `WalkerFigure` draws it. Where the world has tunnels, `layersAt` gives the
 * controller the layered ground (D-111, `world/edits/ground.ts`), so it walks through them.
 *
 * Speeds and limits are tuning values for feel, not measurements of anyone.
 */
import { Group, Matrix4, Mesh, Vector3 } from 'three/webgpu';
import { DEG } from '../core/units';
import { Vec3d } from '../core/vec3d';
import { placeCameraRelative } from '../render/common/cameraRelative';
import { libraryModel, litModelMaterial, modelGeometry } from '../render/common/models/threeModel';
import type { SpherePlace } from '../render/common/sphereMove';
import type { ChaseRig, ChaseTarget } from '../render/world/camera/chaseCamera';
import { RAMP } from '../render/world/lighting/planetLighting';
import type { PlanetLighting } from '../render/world/lighting/planetLighting';
import { indoorModelMaterial } from '../render/world/infra/tunnelLayer';
import type { IndoorLight } from '../render/world/infra/tunnelLayer';
import { localFrame } from '../world/edits/frame';
import { REFERENCE_TUNING, ReferenceController } from './controller';
import type { CharacterColumn, CharacterGround, CharacterInput } from './controller';
import { castShadows } from '../render/world/lighting/objectShadow';
import type { Entity, EntityLayer } from '../render/world/entities';

/** Turning speed on the keys (rad/s): the reference controller's. */
export const TURN_RATE = REFERENCE_TUNING.turnRate;
/** The walker's center keeps this far (m) off a tunnel's walls: its body's radius (D-264). */
export const WALKER_INSET = 0.3;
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
  // Quick: the distance spring only smooths the zoom.
  stretch: 8,
  stretchPerAccel: 0,
  fov: 50 * DEG,
  // Fixed behind the walker (no lag), and pulled in rather than lifted by the ground.
  rigid: true,
  pullIn: true,
  // P-019: zoom from about 2 to 25 m.
  minDistance: 2,
  maxDistance: 25,
};

/**
 * What the walker needs of a controller: the reference controller's surface, which Nornir's
 * `CharacterController` shares.
 */
export interface WalkerBody {
  /** Unit direction under the feet. */
  readonly spot: Vec3d;
  /** Compass heading (rad, clockwise from north). */
  heading: number;
  /** Height of the feet above sea level (m). */
  readonly height: number;
  readonly onGround: boolean;
  /** Horizontal speed (m/s). */
  readonly speed: number;
  /** Distance walked (m). */
  readonly walked: number;
  readonly input: CharacterInput;
  place(dir: Readonly<Vec3d>, heading: number, feet?: number): void;
  turn(d: number): void;
  step(dt: number): void;
}

export class Walker<B extends WalkerBody = ReferenceController> {
  /** The character controller: the walker's body and its rules. */
  readonly body: B;
  /** −1..1 each, from the input layer's intent; `turn` clockwise positive. */
  readonly input = { forward: 0, right: 0, turn: 0, run: true, jump: false };
  /** The one height function as the scene shows it: null where nothing is known yet. */
  groundAt: (d: Readonly<Vec3d>) => number | null = () => null;
  /** Whether a direction is water; null where nothing is known yet. */
  waterAt: ((d: Readonly<Vec3d>) => boolean | null) | null = null;
  /**
   * The layered ground over the same surface (D-111): the floor at or under `feet + reach` and the
   * ceiling over it; null leaves the walker on the surface alone.
   */
  layersAt: ((d: Readonly<Vec3d>, feet: number, reach: number) => CharacterColumn | null) | null =
    null;
  /**
   * The lowest floor over `feet` in the layered ground's column (`LayeredGround.above`), where a
   * body found in the rock is lifted to; null with `layersAt` null (the surface then).
   */
  aboveAt: ((d: Readonly<Vec3d>, feet: number) => number | null) | null = null;
  /**
   * The sea's level at a direction (m), where the feet are under it: the figure and the camera keep
   * over it while the body swims. −Infinity on dry ground; 0, the mean sea, by default.
   */
  seaAt: (d: Readonly<Vec3d>) => number = () => 0;
  /**
   * What the figure and the camera are drawn over the body by (m), for a swimmer on waves that the
   * water's level knows nothing of; asked once a pose. None by default.
   */
  waveAt: ((d: Readonly<Vec3d>) => number) | null = null;
  /** The pose drawn this frame, between the last two steps (`pose`). */
  readonly renderSpot = new Vec3d(0, 0, 1);
  renderHeading = 0;
  renderGround = 0;
  /** `renderGround`, or the sea's level where that lies higher (m). */
  renderBase = 0;
  private readonly prevSpot = new Vec3d(0, 0, 1);
  private prevHeading = 0;
  private prevGround = 0;

  /**
   * `controller` builds the walker's controller on the ground the walker gives it; the reference
   * controller by default.
   */
  constructor(
    readonly radius: number,
    controller?: (ground: CharacterGround) => B,
  ) {
    const make =
      controller ?? ((g: CharacterGround) => new ReferenceController(radius, g) as unknown as B);
    this.body = make({
      height: (d) => this.groundAt(d),
      water: (d) => this.waterAt?.(d) ?? null,
      layers: (d, feet, reach) => {
        if (this.layersAt) return this.layersAt(d, feet, reach);
        const g = this.groundAt(d);
        return g === null ? null : { floor: g, ceiling: Infinity };
      },
      above: (d, feet) => {
        if (this.aboveAt) return this.aboveAt(d, feet);
        const g = this.groundAt(d);
        return g !== null && g > feet ? g : null;
      },
    });
  }

  /** Unit direction under the feet. */
  get spot(): Vec3d {
    return this.body.spot;
  }

  get heading(): number {
    return this.body.heading;
  }

  /** Latitude, longitude and heading, for the URL and the saves. */
  get place(): SpherePlace {
    const s = this.body.spot;
    return {
      lat: Math.asin(Math.max(-1, Math.min(1, s.y))),
      lon: Math.atan2(s.x, s.z),
      heading: this.body.heading,
    };
  }

  get speed(): number {
    return this.body.speed;
  }

  /** Height of the feet (m, displayed), or null until the ground is known. */
  get groundHeight(): number | null {
    return this.body.onGround || this.body.height !== 0 ? this.body.height : null;
  }

  /** Distance walked (m), for the figure's stride. */
  get walked(): number {
    return this.body.walked;
  }

  /**
   * Puts the walker over `dir`, facing `heading` (rad clockwise from north), standing still on the
   * highest floor at or under `feet` (m; the top surface by default, a tunnel's floor from under it).
   */
  setPlace(dir: Readonly<Vec3d>, heading: number, feet = Infinity): void {
    this.body.place(dir, heading, feet);
    this.prevSpot.copy(this.body.spot);
    this.prevHeading = this.body.heading;
    this.prevGround = this.body.height;
  }

  /** Turns by `d` radians (positive clockwise, as the mouse moves right). */
  turn(d: number): void {
    this.body.turn(d);
  }

  /** The feet, planet-centered (m). */
  feet(out = new Vec3d()): Vec3d {
    const { spot, height } = this.body;
    return out.copy(spot).scale(this.radius + Math.max(this.seaAt(spot), height));
  }

  /** Steps by `dt` seconds and writes the chase camera's target (a step and its pose). */
  update(dt: number, target: ChaseTarget): void {
    this.step(dt);
    this.pose(1, target);
  }

  /** One step of `dt` seconds (the fixed step of src/app/input/fixedStep.ts). */
  step(dt: number): void {
    this.prevSpot.copy(this.body.spot);
    this.prevHeading = this.body.heading;
    this.prevGround = this.body.height;
    const b = this.body.input;
    b.forward = this.input.forward;
    b.sidestep = this.input.right;
    b.turn = this.input.turn;
    b.run = this.input.run;
    b.jump = this.input.jump;
    this.input.jump = false;
    this.body.step(dt);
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
      .addScaled(this.body.spot, a)
      .normalize();
    let dh = this.body.heading - this.prevHeading;
    dh -= 2 * Math.PI * Math.round(dh / (2 * Math.PI));
    this.renderHeading = this.prevHeading + dh * a;
    this.renderGround = this.prevGround + (this.body.height - this.prevGround) * a;
    const wave = this.waveAt?.(this.renderSpot) ?? 0;
    this.renderBase = Math.max(this.seaAt(this.renderSpot), this.renderGround) + wave;
    this.renderGround += wave;
    const { east, north } = localFrame(this.renderSpot);
    const sh = Math.sin(this.renderHeading);
    const ch = Math.cos(this.renderHeading);
    target.forward.set(0, 0, 0).addScaled(north, ch).addScaled(east, sh);
    target.up.copy(this.renderSpot);
    target.pos
      .copy(this.renderSpot)
      .scale(this.radius + this.renderBase)
      .addScaled(this.renderSpot, EYE_REF);
    target.velocity.copy(target.forward).scale(this.speed);
    target.onGround = this.body.onGround;
  }
}

/**
 * The walker's model: the `figure-walker` spec as a lit mesh in its soft forms (WP-2.55b; no ink
 * outline, D-287), placed camera-relative by itself, or by an `EntityLayer` it is given.
 */
export class WalkerFigure {
  readonly group = new Group();
  private readonly basis = new Matrix4();
  private readonly fwd = new Vector3();
  private readonly up = new Vector3();
  private readonly right = new Vector3();
  private readonly feet = new Vec3d();
  private readonly tmp = new Vec3d();
  /** The figure in the scene's layer, where it was given one (WP-2.120). */
  readonly entity: Entity | null = null;

  /**
   * `indoor`, the scene's `actorLight`, lights the figure by a tunnel's light while it stands
   * in one (WP-2.36a); without it the figure takes the open air's light everywhere. `layer`,
   * the scene's `entities`, holds the figure and draws it, the same to the pixel; without one
   * the caller adds `group` to the scene's `actors`. Hide it by `group.visible` either way.
   */
  constructor(
    lighting: PlanetLighting,
    private readonly indoor: IndoorLight | null = null,
    layer: EntityLayer | null = null,
  ) {
    const geometry = modelGeometry(libraryModel('figure-walker'));
    const lit = new Mesh(
      geometry,
      indoor
        ? indoorModelMaterial(lighting, indoor, RAMP.figure)
        : litModelMaterial(lighting, RAMP.figure),
    );
    lit.frustumCulled = false;
    castShadows(lit, 'walker');
    this.group.add(lit);
    if (layer)
      this.entity = layer.add(this.group, {
        radius: 1.2,
        height: 0.9,
        castShadows: 'walker',
        indoor: indoor ?? false,
      });
  }

  /** Places the figure at the walker's feet, facing its heading. */
  place(walker: Walker<WalkerBody>, eye: Readonly<Vec3d>): void {
    this.feet.copy(walker.renderSpot).scale(walker.radius + walker.renderBase);
    // A small bob while moving, on the stride.
    if (walker.speed > 0.05)
      this.feet.addScaled(walker.renderSpot, 0.03 * Math.abs(Math.sin(walker.walked * 4)));
    const { east, north } = localFrame(walker.renderSpot);
    const sh = Math.sin(walker.renderHeading);
    const ch = Math.cos(walker.renderHeading);
    this.tmp.set(0, 0, 0).addScaled(north, ch).addScaled(east, sh);
    if (this.entity) {
      // The layer places it for the frame's eye and finds its light.
      this.entity.place(this.feet, walker.renderSpot, this.tmp);
      return;
    }
    placeCameraRelative(this.group, this.feet, eye);
    if (this.indoor) {
      // Its light is read at its chest.
      this.indoor.at.copy(this.feet).addScaled(walker.renderSpot, 1.1);
      this.indoor.active = true;
    }
    this.fwd.set(this.tmp.x, this.tmp.y, this.tmp.z);
    this.up.set(walker.renderSpot.x, walker.renderSpot.y, walker.renderSpot.z);
    // The model frame: +x forward, +y up, +z to the right (x × y).
    this.right.copy(this.fwd).cross(this.up);
    this.basis.makeBasis(this.fwd, this.up, this.right);
    this.group.quaternion.setFromRotationMatrix(this.basis);
  }
}
