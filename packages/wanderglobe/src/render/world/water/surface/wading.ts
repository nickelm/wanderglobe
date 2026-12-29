/**
 * What a figure has under water (docs/water/water-surface.md). The sheet paints its own bed, so it
 * covers whatever stands in it. Here the submerged part of the scene's figures (`EntityLayer`) is
 * drawn a second time after the sheet, in the same pass and by the figure's own material, and laid
 * over the water as thinly as the water lets its bed through at that depth: tinted, and gone where
 * the bed is.
 *
 * The depth test needs no copy of the scene. Each fragment is moved along its line of sight to just
 * before the water's surface, and keeps a thousandth of its distance behind it: what stands before
 * the water hides it, and of two legs the nearer one shows.
 *
 * It costs one draw of a figure that stands in water near the eye, and nothing for any other.
 */
import { NodeMaterial, NormalBlending, SkinnedMesh, Mesh, Vector4 } from 'three/webgpu';
import type { Material, Node } from 'three/webgpu';
import {
  bool,
  cameraProjectionMatrix,
  clamp,
  dot,
  exp,
  float,
  Fn,
  length,
  max,
  mix,
  positionView,
  positionWorld,
  pow,
  smoothstep,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import type { Vec3d } from '../../../../core/vec3d';
import type { EntityLayer } from '../../entities';
import { SURFACE_LOOK } from './sheetMaterial';
import type { WaterPlace } from './waveLift';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

export const WADING = {
  /** Figures nearer to the eye than this (m) are looked at. */
  range: 60,
  /** Feet less than this (m) under the water show without it. */
  least: 0.02,
  /** How far before the water's surface the submerged part is drawn: meters, and a share of the way. */
  before: [0.05, 0.01] as const,
  /** The surface bends between the figure and where the eye looks into it: so much more per meter of waves. */
  waves: 0.6,
  /** What is left of a thing's distance behind the surface. */
  order: 1e-3,
};

/** What a wading figure's material reads before its draw: the water's plane, and the water. */
interface Wet {
  /** The way up, and the eye's height over the water there (m). */
  plane: Vector4;
  /** The sea's share, how clear the water is (0 to 1), how far before the surface it is drawn (m). */
  water: Vector4;
}
const DRY: Wet = { plane: new Vector4(0, 1, 0, 0), water: new Vector4() };
const wetOf = (o: { userData: Record<string, unknown> } | null | undefined): Wet =>
  (o?.userData.wet as Wet | undefined) ?? DRY;

/** The share of the water's body that a thing shows through at a depth (m), red, green and blue. */
export function shownUnder(depth: number, sea: number, level: number): [number, number, number] {
  const path = Math.max(0, depth) * (1 + 0.75 / Math.max(level, 0.35));
  const { fresh, sea: salt } = SURFACE_LOOK.absorption;
  return [0, 1, 2].map((i) => Math.exp(-path * (fresh[i]! + (salt[i]! - fresh[i]!) * sea))) as [
    number,
    number,
    number,
  ];
}

/** The figure's own material, for its part under the water. */
function wetMaterial(of: NodeMaterial): NodeMaterial {
  const m = of.clone() as NodeMaterial;
  m.name = `${of.name} under water`;
  const plane = uniform(new Vector4()).onObjectUpdate((f, u) =>
    u.value.copy(wetOf(f.object).plane),
  ) as unknown as V4;
  const water = uniform(new Vector4()).onObjectUpdate((f, u) =>
    u.value.copy(wetOf(f.object).water),
  ) as unknown as V4;
  const rel = positionWorld as unknown as V3;
  const along = dot(rel, plane.xyz as unknown as V3);
  const under = plane.w.add(along).negate();
  const level = clamp(along.div(max(length(rel), 1e-3)).negate(), 0, 1);
  /** The share of the way at which the line of sight meets the water. */
  const meets = clamp(plane.w.div(max(along.negate(), 1e-3)), 0, 1);

  const path = max(under, 0).mul(float(1).add(float(0.75).div(max(level, 0.35))));
  const { fresh, sea } = SURFACE_LOOK.absorption;
  const through = exp(path.mul(mix(vec3(...fresh), vec3(...sea), water.x)).negate()) as V3;
  const most = max(through.x, max(through.y, through.z));
  // The mirrored sky lies over it as over the bed.
  const fresnel = float(0.02).add(float(0.98).mul(pow(float(1).sub(level), SURFACE_LOOK.sheen)));
  const veil = smoothstep(0.05, 0.5, under).mul(-SURFACE_LOOK.veil).add(1);

  m.colorNode = (of.colorNode as V3).mul(through.div(max(most, 1e-4)));
  m.opacityNode = most.mul(veil).mul(float(1).sub(fresnel)).mul(water.y) as F;
  m.maskNode = ((of.maskNode as Node<'bool'> | null) ?? bool(true)).and(under.greaterThan(0));
  m.depthNode = Fn(() => {
    const at = positionView as unknown as V3;
    const deep = at.z.negate().toVar();
    const surface = deep.mul(meets).toVar();
    const drawn = surface
      .mul(1 - WADING.before[1])
      .sub(water.z)
      .add(deep.sub(surface).mul(WADING.order));
    const q = cameraProjectionMatrix.mul(vec4(at.mul(max(drawn, 0.12).div(deep)), 1)).toVar();
    return q.z.div(q.w);
  })() as F;
  m.transparent = true;
  m.depthWrite = true;
  m.blending = NormalBlending;
  m.alphaToCoverage = false;
  return m;
}

export class Wading {
  /** Figures drawn under water in the last frame. */
  drawn = 0;
  private readonly materials = new Map<Material, NodeMaterial>();
  /** The second mesh of each that has stood in water. */
  private readonly twins = new Map<Mesh, { mesh: Mesh; wet: Wet; used: number }>();
  private frame = 0;

  /**
   * Shows what the figures of `layer` have under water, seen from `eye`. `water` tells the drawn
   * water at a direction, null where there is none.
   */
  update(
    layer: EntityLayer,
    eye: Readonly<Vec3d>,
    water: (d: Readonly<Vec3d>, away: number) => WaterPlace | null,
  ): void {
    this.frame++;
    this.drawn = 0;
    layer.eachNear(eye, WADING.range, (e) => {
      const at = water(e.up, e.feet.distanceTo(eye));
      if (!at) return;
      const height = eye.dot(e.up) - at.radius;
      if (!(e.feet.length() < at.radius - WADING.least) || height < 0.05) return;
      const clear = Math.min(1, Math.max(0, 1 - 1.4 * at.white)) * Math.exp(-3 * at.turbidity ** 3);
      if (clear < 0.02) return;
      const room = WADING.before[0] + WADING.waves * at.lift;
      this.drawn++;
      e.object.traverse((o) => {
        const mesh = o as Mesh;
        if (
          !mesh.isMesh ||
          mesh.userData.under ||
          (mesh as { isInstancedMesh?: boolean }).isInstancedMesh
        )
          return;
        const twin = this.twinOf(mesh);
        if (!twin) return;
        twin.used = this.frame;
        twin.wet.plane.set(e.up.x, e.up.y, e.up.z, height);
        twin.wet.water.set(at.sea, clear, room, 0);
      });
    });
    for (const [mesh, t] of this.twins) {
      t.mesh.visible = t.used === this.frame;
      // A figure long gone from the water, or from the world, is let go.
      if (this.frame - t.used < 1200) continue;
      t.mesh.removeFromParent();
      this.twins.delete(mesh);
    }
  }

  /** Draws none until the next `update`. */
  clear(): void {
    for (const t of this.twins.values()) t.mesh.visible = false;
  }

  private twinOf(mesh: Mesh) {
    if (!(mesh.material instanceof NodeMaterial)) return null;
    const material = this.materialOf(mesh.material);
    let t = this.twins.get(mesh);
    if (!t) {
      const skinned = mesh as SkinnedMesh;
      const twin = skinned.isSkinnedMesh
        ? new SkinnedMesh(mesh.geometry, material)
        : new Mesh(mesh.geometry, material);
      if (skinned.isSkinnedMesh) {
        (twin as SkinnedMesh).bindMode = skinned.bindMode;
        (twin as SkinnedMesh).bind(skinned.skeleton, skinned.bindMatrix);
      }
      twin.name = 'under water';
      const wet = { plane: new Vector4(), water: new Vector4() };
      // What the figure's own material reads of its mesh holds for this one, whenever it changes.
      twin.userData = Object.assign(Object.create(mesh.userData) as Record<string, unknown>, {
        under: true,
        wet,
      });
      twin.frustumCulled = false;
      twin.raycast = () => {};
      // After the sheets.
      twin.renderOrder = 1;
      mesh.add(twin);
      this.twins.set(mesh, (t = { mesh: twin, wet, used: this.frame }));
    }
    t.mesh.geometry = mesh.geometry;
    t.mesh.material = material;
    return t;
  }

  private materialOf(of: NodeMaterial): NodeMaterial | Material {
    let m = this.materials.get(of);
    if (!m) this.materials.set(of, (m = wetMaterial(of)));
    return m;
  }

  dispose(): void {
    for (const t of this.twins.values()) t.mesh.removeFromParent();
    this.twins.clear();
    for (const m of this.materials.values()) m.dispose();
    this.materials.clear();
  }
}
