/**
 * The objects' shadow map (WP-2.78, D-337): one depth map from the sun over a square about
 * 240 m across round the camera's ground, so trees, buildings, the ground cover and the
 * walker cast shadows on the ground and on each other. Mountains keep their own shadow
 * (terrainShadow.ts); this one is for what stands on the ground.
 *
 * **The pass.** Before the frame is drawn, the scene is drawn once more from the sun with an
 * orthographic camera, into a depth texture of `size`² texels (2,048: about 12 cm a texel).
 * Only meshes marked as casters (`castShadows`, by kind) draw, each with a depth-only material
 * that carries its own material's position node (`castShadowPositionNode` where a layer gives
 * a leaner one: the trees' wind and tiers without the aerial perspective), so a caster's
 * shadow moves as the caster does. The other top-level groups (terrain, grass, clouds) are
 * hidden for the pass, so it costs a traversal of the casters alone. The impostors and the
 * canopy shell beyond the mesh trees do not cast; the map ends long before them.
 *
 * **Camera-relative** (Rule 4). The map's center is a planet-centered point in float64 (the
 * ground under the eye), snapped to the map's texels along the light's
 * two axes, so the texel grid stays put on the ground as the camera moves and the shadows'
 * edges do not swim; only then is the eye subtracted, and the light's camera stands at that
 * camera-relative center, as everything else in the scene does.
 *
 * **The lookup** (`visibility`). A lit material reads it through `PlanetLighting.at`, which
 * multiplies it into the terrain's shadow (`terrainLit`), so the painted ramp's shadow side and
 * its tint follow it as they follow a mountain's shadow (WP-2.51): an object's shadow is cool
 * and blue, never black, and takes `strength` (0.65) of the sun's light at most, so the shadowed
 * ground keeps the sky's light and a little sun. Four bilinear comparisons half a texel apart (`blur`) make a 3 × 3
 * filter, softened further by `blur`. The receiver is pushed a texel and a half along its own
 * face's normal (from the position's screen derivatives), and its depth a little nearer the sun
 * (`bias`, and more on a face at a grazing angle to the sun: `slope`), so a lit face does not
 * shadow itself; a face turned from the sun (by the material's shading normal where it gives
 * one) takes no shadow from the map (`terminator`), since the painted ramp shades it softly, and
 * neither does a wall that the sun only skims (`wallTerminator`, D-1537). Toward the edge of the
 * square (`fade`, by the distance along the ground from its center) the shadow fades out
 * smoothly. Outside it, and while the map is off (`on` 0), the lookup returns 1 exactly and
 * costs a uniform branch.
 *
 * **The casters' matrices** (WP-2.80, D-369). The pass runs before the frame is drawn, and
 * three updates the scene's world matrices only when it draws the frame: before WP-2.80 the
 * pass drew every caster at the place it had on the frame before (`matrixWorld` one frame
 * old) under this frame's light camera. For a tree that is a frame's walk (a few cm); for the
 * ground cover, which re-anchors its instances at the eye every 6 m (`REFILL_STEP`), it was the
 * whole step on the frame of the refill: the instances relative to the new anchor, the matrix
 * still at the old, so the stones' and bushes' shadows jumped up to 6 m away for a frame and
 * back. The pass now brings the casters' groups' matrices up to date first (`sync`; `false`,
 * `OFF=shadowSync`, draws as before). `measure` records in `stats.stale` the farthest a drawn
 * caster stood from where its matrix put it (m), per kind.
 *
 * Off by night (the sun under `MIN_SUN_ELEVATION`), with the camera high over the ground
 * (`MAX_ALTITUDE`), without tiles, and while `enabled` is false (the URL's `?shadows=off`, the
 * debug panel and `OFF=shadows` in the benchmarks); the quality governor leaves it on at every
 * tier (D-672).
 */
import {
  DepthTexture,
  GreaterEqualCompare,
  LessEqualCompare,
  LinearFilter,
  Matrix4,
  NodeMaterial,
  OrthographicCamera,
  RedFormat,
  RenderTarget,
  RendererUtils,
  UnsignedByteType,
  Vector3,
  BackSide,
  DoubleSide,
  FrontSide,
} from 'three/webgpu';
import type {
  Camera,
  Group,
  Material,
  Node,
  Object3D,
  Scene,
  Side,
  WebGPURenderer,
} from 'three/webgpu';
import {
  Fn,
  If,
  abs,
  min,
  cross,
  dFdx,
  dFdy,
  dot,
  float,
  length,
  max,
  mix,
  normalize,
  select,
  sign,
  smoothstep,
  texture,
  vec2,
  vec4,
} from 'three/tsl';
import { DEG } from '../../../core/units';
import { GROUND_PROFILE } from '../../../profiles/ground';
import { Vec3d } from '../../../core/vec3d';
import { sceneUniform } from '../../common/sceneUniforms';

type F = Node<'float'>;
type State = Record<string, unknown>;

/**
 * three's helpers that save and restore the renderer's and the scene's state round a pass, as
 * its own shadow maps use them; r187's typings lack their scene argument.
 */
const utils = RendererUtils as unknown as {
  resetRendererAndSceneState(renderer: WebGPURenderer, scene: Scene, state: State): State;
  restoreRendererAndSceneState(renderer: WebGPURenderer, scene: Scene, state: State): void;
};
const rendererState = {
  reset: (r: WebGPURenderer, s: Scene, st: State) => utils.resetRendererAndSceneState(r, s, st),
  restore: (r: WebGPURenderer, s: Scene, st: State) => utils.restoreRendererAndSceneState(r, s, st),
};
type V3 = Node<'vec3'>;

/**
 * What casts: the switches per kind (`OFF=treeShadows` and the rest); `entities` are a game's
 * figures (entities/entityLayer.ts).
 */
export const SHADOW_CASTERS = ['trees', 'buildings', 'cover', 'walker', 'entities'] as const;
export type ShadowCaster = (typeof SHADOW_CASTERS)[number];

/** Marks a mesh as a caster of the objects' shadow map, of a kind. */
export function castShadows(mesh: Object3D, kind: ShadowCaster): void {
  mesh.castShadow = true;
  mesh.userData.shadowCaster = kind;
}

/** Half the square's side (m): the map reaches about this far from its center. */
export const SHADOW_REACH = 120;
/** The map's texels on a side. */
export const SHADOW_SIZE = GROUND_PROFILE.budgets.memory.objectShadowTexels;
/** The sun's least elevation at the camera for the map to draw (rad). */
export const MIN_SUN_ELEVATION = 1 * DEG;
/** The camera's greatest height over the ground for the map to draw (m). */
export const MAX_ALTITUDE = 400;
/**
 * How far the map's center lies ahead of the eye, as a share of `SHADOW_REACH`: none, so the
 * shadows fade at one distance from the eye all round, the distance at which the forest floor's
 * painted shade takes over again (`LandShading.objectFloor`, D-363).
 */
export const AHEAD = 0;
/**
 * The share of the sun's light an object's shadow takes away (`strength`): the rest still
 * reaches the shadowed ground, so it reads as the painted ramp's shadow side, lit by the sky
 * and a little sun, never near-black (D-360).
 */
export const SHADOW_STRENGTH = 0.65;
/** The share of the map's shadow a tree's crown takes from it (`receive` in `visibility`). */
export const CROWN_RECEIVE = 0.5;
/**
 * The light's camera stands this far from the center toward the sun (m), and the map's depth
 * runs twice as far: under a sun 4° up a tree 40 m tall throws its shadow some 570 m.
 */
const DEPTH_REACH = 800;

/** The pass's own depth-only material for a caster's material: its position node, its sides. */
const SHADOW_SIDE: Record<number, Side> = {
  [FrontSide]: BackSide,
  [BackSide]: FrontSide,
  [DoubleSide]: DoubleSide,
};

export interface ObjectShadowFrame {
  /** The camera's eye, planet-centered (m). */
  eye: Readonly<Vec3d>;
  /** Unit vector toward the sun. */
  sun: Readonly<Vec3d>;
  /** The view's forward direction (unit). */
  forward: Readonly<Vec3d>;
  /** The drawn ground's height under a direction (m over the radius), or null if unknown. */
  groundAt: (dir: Readonly<Vec3d>) => number | null;
  /** The planet's radius (m). */
  radius: number;
}

/** The map's frame for a view: its center and the light's axes, planet-centered (float64). */
export interface ShadowFrame {
  /** The map's center on the ground, snapped to the texels along `right` and `up`. */
  focus: Vec3d;
  /** The light's axes: across the sun and the planet's axis, and up completing the frame. */
  right: Vec3d;
  up: Vec3d;
  /** The radial direction at the center (unsnapped): the fade measures along the ground. */
  groundUp: Vec3d;
}

/**
 * The map's frame for a view: the ground `AHEAD` of the reach ahead of the eye, moved by `nudge`
 * texels (the swimming check), then snapped to the map's texels along the light's two axes, so
 * the texel grid stays put on the ground while the eye moves. All in float64.
 */
export function shadowFrame(
  f: ObjectShadowFrame,
  reach = SHADOW_REACH,
  size = SHADOW_SIZE,
  nudge: { right: number; up: number } = { right: 0, up: 0 },
  snap = true,
): ShadowFrame {
  const eyeR = f.eye.length();
  const up = new Vec3d().copy(f.eye).scale(1 / eyeR);
  const ahead = new Vec3d().copy(f.forward).addScaled(up, -f.forward.dot(up));
  const aheadLength = ahead.length();
  if (aheadLength > 1e-6) ahead.scale((AHEAD * reach) / aheadLength);
  else ahead.set(0, 0, 0);
  const groundUp = new Vec3d().copy(up).scale(eyeR).add(ahead).normalize();
  const ground = f.groundAt(groundUp) ?? f.groundAt(up) ?? 0;
  const focus = new Vec3d().copy(groundUp).scale(f.radius + ground);
  const L = f.sun;
  const right = new Vec3d(0, 1, 0).cross(L);
  if (right.length() < 1e-3) right.set(1, 0, 0).cross(L);
  right.normalize();
  const lightUp = new Vec3d().copy(L).cross(right).normalize();
  const texel = (2 * reach) / size;
  focus.addScaled(right, nudge.right * texel);
  focus.addScaled(lightUp, nudge.up * texel);
  if (snap) {
    const a = focus.dot(right);
    const b = focus.dot(lightUp);
    focus.addScaled(right, Math.round(a / texel) * texel - a);
    focus.addScaled(lightUp, Math.round(b / texel) * texel - b);
  }
  return { focus, right, up: lightUp, groundUp };
}

export class ObjectShadow {
  /** The switch: the URL, the panel, the governor and the benchmarks set it. */
  enabled = true;
  /** Each kind of caster on or off (`OFF=treeShadows` and the rest). */
  readonly casters: Record<ShadowCaster, boolean> = {
    trees: true,
    buildings: true,
    cover: true,
    walker: true,
    entities: true,
  };
  /** 1 while the map holds this frame's shadows; 0 makes every lookup return 1. */
  readonly on = sceneUniform(0);
  /** The map's center, camera-relative (m), and the light's axes: right, up and toward the sun. */
  readonly center = sceneUniform(new Vector3());
  readonly right = sceneUniform(new Vector3(1, 0, 0));
  readonly upAxis = sceneUniform(new Vector3(0, 1, 0));
  readonly toSun = sceneUniform(new Vector3(0, 0, 1));
  /** The ground's up at the center: the fade measures along the ground. */
  readonly groundUp = sceneUniform(new Vector3(0, 1, 0));
  /** The filter's spread in texels (1: a 3 × 3 tent). */
  readonly blur = sceneUniform(2);
  /** The receiver's offset along its face's normal, in texels. */
  readonly normalOffset = sceneUniform(1.5);
  /** The receiver's depth moved toward the sun (m). */
  readonly bias = sceneUniform(0.08);
  /** The slope-scaled bias's factor: 1 moves it by the filter's reach times the face's tangent. */
  readonly slope = sceneUniform(1);
  /**
   * The faces the map shades: from N·L 0 (none) to this (fully), so a face turned from the sun
   * keeps the painted ramp's wrapped light and soft terminator rather than its own shadow.
   */
  readonly terminator = sceneUniform(0.05);
  /**
   * The same for an upright face. On a wall that the sun only skims, a texel of the map is drawn out
   * to most of a meter, and each triangle has its own bias, so the eave's shadow came in gray spikes
   * (D-1537). Such a wall gets little sun in any case: the ramp shades it alone.
   */
  readonly wallTerminator = sceneUniform(0.35);
  /** The fade toward the edge: from this share of `SHADOW_REACH` to its end (`fadeEnd`). */
  readonly fadeStart = sceneUniform(0.7);
  readonly fadeEnd = sceneUniform(0.95);
  /** The share of the sun's light a full shadow takes away (`SHADOW_STRENGTH`). */
  readonly strength = sceneUniform(SHADOW_STRENGTH);
  /**
   * For the swimming check (the render preview's `SWIM=1`): the center moved by this many
   * texels along the light's right and up axes before it is snapped, and the snap itself.
   */
  readonly nudge = { right: 0, up: 0 };
  snap = true;
  /**
   * Bring the casters' world matrices up to date before the pass (WP-2.80, D-369); false draws
   * them as before, a frame old (`OFF=shadowSync`).
   */
  sync = true;
  /** Record `stats.stale` each pass (the preview's per-frame check; off in the app). */
  measure = false;
  /**
   * Counters for the benchmarks: draw calls of the last pass and passes so far; with `measure`,
   * the farthest a caster of each kind was drawn from its place this frame in the last pass (m).
   */
  readonly stats = {
    draws: 0,
    passes: 0,
    stale: Object.fromEntries(SHADOW_CASTERS.map((k) => [k, 0])) as Record<ShadowCaster, number>,
  };

  readonly size: number;
  readonly reach: number;
  private readonly target: RenderTarget;
  private readonly depth: DepthTexture;
  private readonly camera: OrthographicCamera;
  private readonly materials = new WeakMap<Material, NodeMaterial>();
  private readonly reversed: boolean;
  private state: State = {};
  private readonly scratch = new Vec3d();

  constructor(reversedDepth: boolean, size = SHADOW_SIZE, reach = SHADOW_REACH) {
    this.size = size;
    this.reach = reach;
    this.reversed = reversedDepth;
    this.depth = new DepthTexture(size, size);
    this.depth.name = 'ObjectShadowDepth';
    this.depth.compareFunction = reversedDepth ? GreaterEqualCompare : LessEqualCompare;
    this.depth.minFilter = LinearFilter;
    this.depth.magFilter = LinearFilter;
    // The color is never written: the smallest format there is.
    this.target = new RenderTarget(size, size, { format: RedFormat, type: UnsignedByteType });
    this.target.texture.name = 'ObjectShadowColor';
    this.target.depthTexture = this.depth;
    this.camera = new OrthographicCamera(-reach, reach, reach, -reach, 0, 2 * DEPTH_REACH);
    this.camera.matrixAutoUpdate = true;
  }

  /** Whether any kind of caster is on. */
  private anyCaster(): boolean {
    return SHADOW_CASTERS.some((k) => this.casters[k]);
  }

  /**
   * The share of the sun's light that reaches a camera-relative point past the objects,
   * 1 in full sun, for `PlanetLighting.at`. Exactly 1 while the map is off or outside it.
   * `own` (1 or 0, a uniform) says whether `normal` counts or the face's own does, as without one.
   * `steady` (1 or 0) looks the point up as a face square to the sun: for leaves a few pixels wide,
   * whose own normal the derivatives give anew each frame, and with it the lookup's offset.
   */
  visibility(relative: V3, normal?: V3, receive?: F, own?: F, steady?: F): F {
    return Fn(() => {
      const lit = float(1).toVar();
      If(this.on.greaterThan(0.5), () => {
        const d = relative.sub(this.center);
        // Along the ground from the center: the fade, and nothing to do past it.
        const along = d.sub(this.groundUp.mul(dot(d, this.groundUp)));
        const reach = float(this.reach);
        const fade = smoothstep(
          reach.mul(this.fadeStart),
          reach.mul(this.fadeEnd),
          length(along),
        ).toVar();
        If(fade.lessThan(1), () => {
          const texel = float((2 * this.reach) / this.size);
          // The face's normal from the position's derivatives, turned toward the eye: the
          // side of the face that is drawn.
          const n0 = normalize(cross(dFdx(relative), dFdy(relative)));
          const seen = n0.mul(sign(dot(n0, relative)).negate());
          const n = steady ? select(steady.greaterThan(0.5), this.toSun, seen) : seen;
          const nl = dot(n, this.toSun);
          const q = d.add(n.mul(texel.mul(this.normalOffset)));
          const u = dot(q, this.right)
            .div(2 * this.reach)
            .add(0.5);
          const v = float(0.5).sub(dot(q, this.upAxis).div(2 * this.reach));
          // A face at a grazing angle to the sun changes its depth from the sun steeply across
          // the filter's texels: the bias grows with the angle's tangent (`slope`), to 2 m.
          const cosT = max(abs(nl), 0.05);
          const tanT = float(1).sub(cosT.mul(cosT)).sqrt().div(cosT);
          const slope = min(tanT.mul(texel.mul(this.blur.mul(0.5).add(0.5))).mul(this.slope), 2);
          // Distance from the light's camera, nearer by the bias, as the pass stored it.
          const z = float(DEPTH_REACH).sub(dot(q, this.toSun)).sub(this.bias).sub(slope);
          const z01 = z.div(2 * DEPTH_REACH);
          const ref = this.reversed ? float(1).sub(z01) : z01;
          const edge = max(abs(u.sub(0.5)), abs(v.sub(0.5)));
          If(edge.lessThan(0.5).and(z01.greaterThan(0)).and(z01.lessThan(1)), () => {
            const o = this.blur.mul(0.5 / this.size);
            const tap = (dx: number, dy: number) =>
              texture(this.depth, vec2(u.add(o.mul(dx)), v.add(o.mul(dy)))).compare(
                ref,
              ) as unknown as F;
            const s = tap(-1, -1).add(tap(1, -1)).add(tap(-1, 1)).add(tap(1, 1)).mul(0.25);
            // The square's own edge fades too, for points off the ground (a crown's top).
            const square = smoothstep(0.46, 0.5, edge);
            // A face turned from the sun is in its own shade: the painted ramp's soft
            // terminator draws it (WP-2.51), and the map leaves it alone (`turned`).
            // The shading normal where the material gives one (the grass carpet's is the
            // ground's), else the face's.
            const given = normal ? dot(normal, this.toSun) : nl;
            const facing = own ? select(own.greaterThan(0.5), given, nl) : given;
            const upright = float(1).sub(smoothstep(0.2, 0.5, abs(dot(n, this.groundUp))));
            const to = mix(this.terminator, this.wallTerminator, upright);
            const turned = float(1).sub(smoothstep(0, to, facing));
            const shadow = float(1).sub(mix(s, float(1), max(max(fade, square), turned)));
            // Never all of the sun (`strength`), and a crown less (`receive`).
            const taken = receive ? this.strength.mul(receive) : this.strength;
            lit.assign(float(1).sub(shadow.mul(taken)));
          });
        });
      });
      return lit;
    })() as F;
  }

  /** The pass's material for a caster's own: its position node and its sides, depth only. */
  private depthMaterial(source: Material): NodeMaterial {
    let m = this.materials.get(source);
    if (!m) {
      m = new NodeMaterial();
      m.name = 'ObjectShadowDepth';
      const s = source as Material & {
        positionNode?: Node;
        castShadowPositionNode?: Node;
        maskShadowNode?: Node | null;
      };
      const position = s.castShadowPositionNode ?? s.positionNode;
      if (position) m.positionNode = position;
      // What is cut out of its cards (the grown trees' leaves) casts its holes too.
      if (s.maskShadowNode) m.maskNode = s.maskShadowNode as Node<'bool'>;
      m.colorNode = vec4(0, 0, 0, 1);
      m.colorWrite = false;
      m.fog = false;
      m.side = SHADOW_SIDE[source.side] ?? DoubleSide;
      this.materials.set(source, m);
    }
    return m;
  }

  /**
   * Draws the map for the frame: `groups` are the scene's top-level groups that hold casters
   * (the others are hidden for the pass). Sets `on` to 0 and draws nothing where the map is off.
   */
  update(
    renderer: WebGPURenderer,
    scene: Scene,
    groups: readonly Group[],
    f: ObjectShadowFrame,
  ): void {
    this.stats.draws = 0;
    for (const k of SHADOW_CASTERS) this.stats.stale[k] = 0;
    const eyeR = f.eye.length();
    const up = this.scratch.copy(f.eye).scale(1 / eyeR);
    const sunUp = up.dot(f.sun);
    const ground = f.groundAt(up);
    const altitude = ground === null ? Infinity : eyeR - f.radius - ground;
    if (
      !this.enabled ||
      !this.anyCaster() ||
      sunUp < Math.sin(MIN_SUN_ELEVATION) ||
      altitude > MAX_ALTITUDE
    ) {
      this.on.value = 0;
      return;
    }
    const frame = shadowFrame(f, this.reach, this.size, this.nudge, this.snap);
    const { focus, right, up: lightUp, groundUp } = frame;
    const L = f.sun;
    // Camera-relative only now: float64 subtraction first (Rule 4).
    const cx = focus.x - f.eye.x;
    const cy = focus.y - f.eye.y;
    const cz = focus.z - f.eye.z;
    this.center.value.set(cx, cy, cz);
    this.right.value.set(right.x, right.y, right.z);
    this.upAxis.value.set(lightUp.x, lightUp.y, lightUp.z);
    this.toSun.value.set(L.x, L.y, L.z);
    this.groundUp.value.set(groundUp.x, groundUp.y, groundUp.z);
    const cam = this.camera;
    cam.position.set(cx + L.x * DEPTH_REACH, cy + L.y * DEPTH_REACH, cz + L.z * DEPTH_REACH);
    cam.up.set(lightUp.x, lightUp.y, lightUp.z);
    cam.lookAt(cx, cy, cz);
    cam.updateMatrixWorld(true);
    this.draw(renderer, scene, groups, cam);
    this.on.value = 1;
    this.stats.passes++;
  }

  private draw(
    renderer: WebGPURenderer,
    scene: Scene,
    groups: readonly Group[],
    cam: Camera,
  ): void {
    const hidden: Object3D[] = [];
    for (const child of scene.children)
      if (child.visible && !groups.includes(child as Group)) {
        child.visible = false;
        hidden.push(child);
      }
    this.state = rendererState.reset(renderer, scene, this.state);
    const autoUpdate = scene.matrixWorldAutoUpdate;
    // The scene's matrices are this frame's already: the casters were placed for the eye.
    scene.matrixWorldAutoUpdate = false;
    renderer.transparent = false;
    // The casters were placed for this frame's eye, but three composes their world matrices
    // only when it draws the frame, after this pass: bring them up to date first (D-369).
    if (this.sync) for (const g of groups) g.updateMatrixWorld();
    const casters = this.casters;
    const measure = this.measure;
    renderer.setRenderObjectFunction(
      (object, sc, camera, geometry, material, group, lightsNode, clipping, passId) => {
        const kind = object.userData.shadowCaster as ShadowCaster | undefined;
        if (!object.castShadow || !kind || !casters[kind]) return;
        this.stats.draws++;
        if (measure) {
          const d = staleness(object, sc);
          if (d > this.stats.stale[kind]) this.stats.stale[kind] = d;
        }
        renderer.renderObject(
          object,
          sc,
          camera,
          geometry,
          this.depthMaterial(material),
          group,
          lightsNode,
          clipping,
          passId,
        );
      },
    );
    renderer.setRenderTarget(this.target);
    try {
      renderer.render(scene, cam);
    } finally {
      scene.matrixWorldAutoUpdate = autoUpdate;
      rendererState.restore(renderer, scene, this.state);
      for (const child of hidden) child.visible = true;
    }
  }

  dispose(): void {
    this.target.dispose();
    this.depth.dispose();
  }
}

const freshWorld = new Matrix4();
const freshLocal = new Matrix4();
const usedAt = new Vector3();
const freshAt = new Vector3();

/**
 * How far (m) an object's world matrix puts it from where its position, and its parents',
 * place it now: 0 once the matrices are up to date, a frame's movement or a re-anchoring's
 * step while they are a frame old (D-369).
 */
export function staleness(object: Object3D, root: Object3D): number {
  freshWorld.identity();
  for (let o: Object3D | null = object; o && o !== root; o = o.parent) {
    freshLocal.compose(o.position, o.quaternion, o.scale);
    freshWorld.premultiply(freshLocal);
  }
  usedAt.setFromMatrixPosition(object.matrixWorld);
  freshAt.setFromMatrixPosition(freshWorld);
  return usedAt.distanceTo(freshAt);
}

/**
 * Applies a switch as the URL (`?shadows=`) and the render preview (`SHADOWS=`) give it: `off`,
 * `on`, or a comma-separated list of the kinds of caster that cast (the rest do not).
 */
export function setObjectShadows(s: ObjectShadow, spec: string | null | undefined): void {
  const v = (spec ?? 'on').trim();
  if (v === 'off' || v === '0') {
    s.enabled = false;
    return;
  }
  s.enabled = true;
  if (v === 'on' || v === '1' || v === '') {
    for (const k of SHADOW_CASTERS) s.casters[k] = true;
    return;
  }
  const names = v.split(',').map((x) => x.trim());
  for (const n of names)
    if (!SHADOW_CASTERS.includes(n as ShadowCaster))
      throw new RangeError(`shadows: ${n} is none of off, on, ${SHADOW_CASTERS.join(', ')}`);
  for (const k of SHADOW_CASTERS) s.casters[k] = names.includes(k);
}
