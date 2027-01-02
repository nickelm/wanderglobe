/**
 * A game's meshes in the world view (WP-2.120, P-047, P-051): characters, creatures, mounts and
 * what they hold, rigid or skinned. The game brings the meshes, their materials
 * (`entityMaterial`) and their animation; the layer places them, culls them, has them cast the
 * objects' shadow and finds each its light under the rock. It holds no rules and no clips.
 *
 * **Place.** An entity keeps its feet planet-centered in float64, and `update` writes them
 * camera-relative each frame (Rule 4), after the owners' `beforeDraw` and before the objects'
 * shadow pass, which then draws the casters at this frame's place (D-369). An entity stays where
 * it was placed until it is placed again.
 *
 * **The model's frame** is the walker's: +x forward, +y up, +z to the right, the origin between
 * the feet. `forward: 'z'` takes glTF's: +z forward, +y up, +x to the left.
 *
 * **Culling** is by the entity's sphere alone; three's own is off for its meshes, since a
 * skinned mesh's bounds move with its pose. An entity out of the frustum is still drawn while
 * its shadow may fall in it, or shadows would vanish as their casters leave the frame.
 */
import { Group, Matrix4, Vector3 } from 'three/webgpu';
import type { Mesh, Object3D } from 'three/webgpu';
import { Vec3d } from '../../../core/vec3d';
import { placeCameraRelative } from '../../common/cameraRelative';
import { sphereOutsideView } from '../../common/terrain/quadtree';
import type { CullView } from '../../common/terrain/quadtree';
import { IndoorLight } from '../infra/tunnelLayer';
import { MIN_SUN_ELEVATION, SHADOW_REACH, castShadows } from '../lighting/objectShadow';
import type { ShadowCaster } from '../lighting/objectShadow';
import type { Passer } from '../ground/passers';

export interface EntityOptions {
  /** The radius of a sphere that holds the model in every pose (m). */
  radius: number;
  /** The sphere's center above the feet (m); the radius by default: it rests on the ground. */
  height?: number;
  /** Drawn within this distance of the camera (m), measured to the sphere; no limit by default. */
  range?: number;
  /**
   * Casts the objects' shadow (`true`, the default, as the kind `entities`), or as another kind
   * of caster, or not.
   */
  castShadows?: boolean | ShadowCaster;
  /**
   * Finds the tunnel's light where the entity stands: `true` for a light of its own, which a
   * material made with `indoor: 'entity'` reads, or an `IndoorLight` a material reads already.
   */
  indoor?: boolean | IndoorLight;
  /** Where that light is read, above the feet (m): the chest of a grown figure by default. */
  lightHeight?: number;
  /**
   * How plants give way to it (`WorldScene.passers`): its body's radius and height (m), or `false`
   * for one that bends none. By default both are judged by the sphere.
   */
  passes?: { radius: number; height: number } | false;
  /** The model's forward axis: `x`, the walker's and the default, or `z`, glTF's. */
  forward?: 'x' | 'z';
}

/** Height above the feet at which a figure's light under the rock is read (m): its chest. */
export const ENTITY_LIGHT_HEIGHT = 1.1;

/** One of the game's figures in the layer. */
export interface Entity {
  /** The object given to `add`; its own transform is kept, inside the entity's. */
  readonly object: Object3D;
  /** Drawn at the last update: in range, and it or its shadow may be in view. */
  readonly visible: boolean;
  /** From the camera to the sphere's center at the last update (m); Infinity before the first. */
  readonly distance: number;
  /** Its light under the rock, if it takes one. */
  readonly light: IndoorLight | null;
  /** Whether it casts the objects' shadow; may change while it lives. */
  castShadows: boolean;
  /**
   * Stands the entity with its feet at `feet` (planet-centered, m), its up along `up`, facing
   * `forward` (unit vectors; the part of `forward` along `up` does not count).
   */
  place(feet: Readonly<Vec3d>, up: Readonly<Vec3d>, forward: Readonly<Vec3d>): void;
  /** Takes in meshes added to `object` since `add`: their shadow, light and culling. */
  refresh(): void;
  /** Takes the entity out of the scene; its geometry and materials stay the game's. */
  remove(): void;
}

const basis = new Matrix4();
const side = new Vector3();
const ahead = new Vector3();
const above = new Vector3();

class LayerEntity implements Entity {
  /** Holds the object at the entity's place. */
  readonly group = new Group();
  readonly light: IndoorLight | null;
  readonly feet = new Vec3d();
  readonly up = new Vec3d(0, 1, 0);
  /** The way it faces, level (unit; zero before the first place). */
  private readonly heading = new Vector3();
  /** The sphere's center, planet-centered (m). */
  readonly center = new Vec3d();
  readonly radius: number;
  readonly range: number;
  /** As whom plants give way to it (null: to nobody), for `EntityLayer.passers`. */
  readonly passer: Passer | null;
  placed = false;
  distance = Infinity;
  private readonly height: number;
  private readonly lightHeight: number;
  private readonly kind: ShadowCaster;
  private readonly zForward: boolean;
  private casts: boolean;

  constructor(
    readonly object: Object3D,
    options: EntityOptions,
    private readonly drop: (e: LayerEntity) => void,
  ) {
    this.radius = options.radius;
    this.height = options.height ?? options.radius;
    this.range = options.range ?? Infinity;
    const body = options.passes ?? {
      radius: Math.min(2, Math.max(0.25, this.radius * 0.33)),
      height: this.height + this.radius * 0.8,
    };
    this.passer = body ? { id: this, feet: this.feet, ...body } : null;
    this.lightHeight = options.lightHeight ?? ENTITY_LIGHT_HEIGHT;
    this.zForward = options.forward === 'z';
    const cast = options.castShadows ?? true;
    this.casts = cast !== false;
    this.kind = typeof cast === 'string' ? cast : 'entities';
    const indoor = options.indoor ?? false;
    this.light = indoor === true ? new IndoorLight() : indoor || null;
    this.group.visible = false;
    this.group.add(object);
    this.refresh();
  }

  get visible(): boolean {
    return this.group.visible;
  }

  get castShadows(): boolean {
    return this.casts;
  }

  set castShadows(on: boolean) {
    if (on === this.casts) return;
    this.casts = on;
    this.refresh();
  }

  refresh(): void {
    this.object.traverse((o) => {
      // Its part under water is the water's to draw.
      if (!(o as Mesh).isMesh || o.userData.under) return;
      o.frustumCulled = false;
      if (this.casts) castShadows(o, this.kind);
      else o.castShadow = false;
      if (this.light) o.userData.entityLight = this.light;
      else delete o.userData.entityLight;
    });
  }

  /** Gives the object back, without the layer's light, unless another entity took it over. */
  release(): void {
    if (this.object.parent !== this.group) return;
    this.group.remove(this.object);
    this.object.traverse((o) => delete o.userData.entityLight);
  }

  place(feet: Readonly<Vec3d>, up: Readonly<Vec3d>, forward: Readonly<Vec3d>): void {
    this.feet.copy(feet);
    this.up.copy(up);
    this.center.copy(feet).addScaled(up, this.height);
    this.placed = true;
    above.set(up.x, up.y, up.z);
    ahead.set(forward.x, forward.y, forward.z);
    side.copy(ahead).cross(above);
    if (side.lengthSq() < 1e-12) {
      // Facing straight up or down says nothing of a heading: the last one holds, turned to
      // this up, or any at all where the entity has had none that is level here.
      side.copy(this.heading).cross(above);
      if (side.lengthSq() < 1e-12)
        side.set(Math.abs(above.y) < 0.9 ? 0 : 1, Math.abs(above.y) < 0.9 ? 1 : 0, 0).cross(above);
    }
    side.normalize();
    ahead.copy(above).cross(side);
    this.heading.copy(ahead);
    if (this.zForward) basis.makeBasis(side.negate(), above, ahead);
    else basis.makeBasis(ahead, above, side);
    this.group.quaternion.setFromRotationMatrix(basis);
  }

  /** Writes the entity's place for the frame's eye; `seen` draws it. */
  draw(eye: Readonly<Vec3d>, seen: boolean): void {
    this.group.visible = seen;
    if (seen) placeCameraRelative(this.group, this.feet, eye);
    if (!this.light) return;
    this.light.active = seen;
    if (seen) this.light.at.copy(this.feet).addScaled(this.up, this.lightHeight);
  }

  remove(): void {
    this.drop(this);
  }
}

export class EntityLayer {
  readonly group = new Group();
  /** Counters of the last update: entities drawn, and placed ones left out (range, frustum). */
  readonly stats = { drawn: 0, culled: 0 };
  private readonly entities = new Set<LayerEntity>();
  private readonly shade = new Vec3d();

  /**
   * Adds a figure: a mesh, or a group of them, in the model's frame. Not drawn until it is
   * placed. The layer reparents `object`.
   */
  add(object: Object3D, options: EntityOptions): Entity {
    const e = new LayerEntity(object, options, (x) => {
      if (!this.entities.delete(x)) return;
      this.group.remove(x.group);
      x.release();
      x.draw(x.feet, false);
      x.distance = Infinity;
    });
    this.entities.add(e);
    this.group.add(e.group);
    return e;
  }

  /** How many entities the layer holds. */
  get size(): number {
    return this.entities.size;
  }

  /**
   * Places and culls for the frame. `view` is the camera's frustum (null: no culling by it),
   * `sun` the unit vector toward the sun while entities cast shadows (null: none do).
   */
  update(eye: Readonly<Vec3d>, view: CullView | null, sun: Readonly<Vec3d> | null = null): void {
    let drawn = 0;
    let culled = 0;
    for (const e of this.entities) {
      if (!e.placed) continue;
      e.distance = e.center.distanceTo(eye);
      const seen =
        e.distance - e.radius <= e.range &&
        (!view ||
          !sphereOutsideView(e.center, e.radius, view) ||
          (sun !== null && e.castShadows && this.shadowInView(e, view, sun)));
      e.draw(eye, seen);
      if (seen) drawn++;
      else culled++;
    }
    this.stats.drawn = drawn;
    this.stats.culled = culled;
  }

  /**
   * Whether an entity's shadow may fall in the view: a sphere round the entity and its shadow
   * on level ground, no longer than the shadow map reaches.
   */
  private shadowInView(e: LayerEntity, view: CullView, sun: Readonly<Vec3d>): boolean {
    const rise = e.up.dot(sun);
    if (rise < Math.sin(MIN_SUN_ELEVATION)) return false;
    const length = Math.min((2 * e.radius) / rise, 2 * SHADOW_REACH);
    if (e.distance - e.radius - length > SHADOW_REACH) return false;
    this.shade.copy(e.center).addScaled(sun, -length / 2);
    return !sphereOutsideView(this.shade, e.radius + length / 2, view);
  }

  /** Hands `light` each drawn entity's `IndoorLight` (`TunnelLayer.lightFigure` sets them). */
  eachLight(light: (l: IndoorLight) => void): void {
    for (const e of this.entities) if (e.light && e.visible) light(e.light);
  }

  /** Hands `f` each placed entity whose feet are nearer to `eye` than `range` (m). */
  eachNear(
    eye: Readonly<Vec3d>,
    range: number,
    f: (e: { object: Object3D; feet: Readonly<Vec3d>; up: Readonly<Vec3d> }) => void,
  ): void {
    for (const e of this.entities) if (e.placed && e.feet.distanceTo(eye) < range) f(e);
  }

  /** Adds to `out` the placed entities that bend plants and whose object is not hidden. */
  passers(eye: Readonly<Vec3d>, range: number, out: Passer[]): void {
    for (const e of this.entities)
      if (e.passer && e.placed && e.object.visible && e.feet.distanceTo(eye) < range)
        out.push(e.passer);
  }

  /** Takes every entity out. */
  clear(): void {
    for (const e of [...this.entities]) e.remove();
  }

  dispose(): void {
    this.clear();
  }
}
