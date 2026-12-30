/**
 * The rings round a figure that stands in the water (docs/water/water-surface.md): slow small
 * ripples that run out from it over a meter and more, broken here and there, a little stronger while
 * it moves. One square on the water's plane per figure, drawn after the sheets; no texture is read
 * and the sheet's own shader knows nothing of it.
 */
import {
  DoubleSide,
  Group,
  Mesh,
  MeshBasicNodeMaterial,
  PlaneGeometry,
  Vector3,
  Vector4,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  cameraProjectionMatrix,
  Fn,
  length,
  positionLocal,
  positionView,
  positionWorld,
  sin,
  smoothstep,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import { Vec3d } from '../../../../core/vec3d';
import { placeCameraRelative } from '../../../common/cameraRelative';
import type { PlanetLighting } from '../../lighting/planetLighting';
import { SURFACE_LOOK } from './sheetMaterial';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

export const WADE_RINGS = {
  /** Where they start and where the last is gone (m from the middle of the figure). */
  from: [0.2, 0.36] as const,
  to: [0.55, 1.5] as const,
  /** From one ring to the next (m), and how many leave per second. */
  length: 0.32,
  often: 0.5,
  /** How much a ring covers at most, and the part of it round a figure that stands still. */
  cover: 0.24,
  still: 0.35,
  /** They lie this far over the water (m), with the sheet's own lift, or it would cover them. */
  over: 0.03,
  /** The speed (m/s) at which they are at their strongest. */
  speed: 1.5,
  /** Distances from the eye (m) over which they fade. */
  seen: [22, 40] as const,
  /** Waves (m over the flat water) that leave no room for them. */
  rough: [0.25, 0.9] as const,
};

const Z = new Vector3(0, 0, 1);
const up = new Vector3();
const spot = new Vec3d();
const step01 = ([a, b]: readonly [number, number], x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How much of the rings shows: `away` m from the eye, at a speed (m/s), in waves of `lift` m. */
export function ringStrength(away: number, speed: number, lift: number): number {
  const r = WADE_RINGS;
  const moving = Math.min(1, speed / r.speed);
  return (
    (r.still + (1 - r.still) * moving) * (1 - step01(r.seen, away)) * (1 - step01(r.rough, lift))
  );
}

function ringMaterial(lighting: PlanetLighting): MeshBasicNodeMaterial {
  const r = WADE_RINGS;
  const m = new MeshBasicNodeMaterial({ side: DoubleSide });
  m.name = 'rings round a wader';
  /** The clock (s), how much shows, and how far before the surface it is drawn (m). */
  const now = uniform(new Vector4()).onObjectUpdate((f, u) =>
    u.value.copy((f.object?.userData.ring as Vector4 | undefined) ?? new Vector4()),
  ) as unknown as V4;
  const at = positionLocal;
  // Never a true circle, never whole, and soft across: a swelling of the light, not a line.
  const far = length(at.xy)
    .add(sin(at.x.mul(4.1).add(at.y.mul(2.3)).add(now.w)).mul(0.04))
    .add(sin(at.y.mul(5.7).sub(at.x.mul(1.9)).add(now.x.mul(0.4))).mul(0.03));
  const crest = sin(
    far
      .div(r.length)
      .sub(now.x.mul(r.often))
      .mul(2 * Math.PI),
  );
  const gaps = smoothstep(
    -0.7,
    0.3,
    sin(at.x.mul(2.7).sub(at.y.mul(3.9)).add(now.x.mul(0.6)).add(now.w)),
  );
  const relative = positionWorld as unknown as V3;
  const at0 = lighting.at(relative);
  m.colorNode = lighting.shadeDiffuse(vec3(...SURFACE_LOOK.foam) as V3, at0.up, relative, at0);
  m.opacityNode = smoothstep(-0.35, 1, crest)
    .mul(smoothstep(...r.from, far))
    .mul(smoothstep(...r.to, far).oneMinus())
    .mul(gaps)
    .mul(now.y)
    .mul(r.cover) as F;
  // Just before the sheet along the line of sight, as the figure's own part under water is.
  m.depthNode = Fn(() => {
    const p = positionView as unknown as V3;
    const deep = p.z.negate();
    const q = cameraProjectionMatrix
      .mul(vec4(p.mul(deep.mul(0.985).sub(now.z).max(0.12).div(deep)), 1))
      .toVar();
    return q.z.div(q.w);
  })() as F;
  m.transparent = true;
  m.depthWrite = false;
  return m;
}

interface Ring {
  mesh: Mesh;
  feet: Vec3d;
  speed: number;
  used: number;
}

export class WadeRings {
  readonly group = new Group();
  private readonly material: MeshBasicNodeMaterial;
  private readonly square = new PlaneGeometry(2 * WADE_RINGS.to[1], 2 * WADE_RINGS.to[1]);
  private readonly rings = new Map<object, Ring>();
  private frame = 0;

  constructor(lighting: PlanetLighting) {
    this.group.name = 'rings round waders';
    this.material = ringMaterial(lighting);
  }

  /** Before a frame's figures. */
  begin(): void {
    this.frame++;
  }

  /**
   * The rings of one figure on the water at `radius` m from the planet's center; `clock` runs with
   * the water, `passed` s since the last frame.
   */
  place(
    of: object,
    e: { feet: Readonly<Vec3d>; up: Readonly<Vec3d> },
    water: { radius: number; lift: number },
    eye: Readonly<Vec3d>,
    clock: number,
    passed: number,
  ): void {
    let ring = this.rings.get(of);
    if (!ring) {
      const mesh = new Mesh(this.square, this.material);
      mesh.frustumCulled = false;
      mesh.raycast = () => {};
      // After the figures' parts under water.
      mesh.renderOrder = 2;
      mesh.userData.ring = new Vector4(0, 0, 0, (this.rings.size * 2.4) % 6.28);
      this.group.add(mesh);
      this.rings.set(of, (ring = { mesh, feet: new Vec3d().copy(e.feet), speed: 0, used: 0 }));
    }
    if (passed > 0) {
      const speed = Math.min(6, ring.feet.distanceTo(e.feet) / passed);
      ring.speed += (speed - ring.speed) * Math.min(1, passed / 0.4);
      ring.feet.copy(e.feet);
    }
    ring.used = this.frame;
    const { mesh } = ring;
    up.set(e.up.x, e.up.y, e.up.z);
    mesh.quaternion.setFromUnitVectors(Z, up);
    spot.copy(e.up).scale(water.radius + SURFACE_LOOK.lift + WADE_RINGS.over);
    placeCameraRelative(mesh, spot, eye);
    const shown = ringStrength(spot.distanceTo(eye), ring.speed, water.lift);
    const set = mesh.userData.ring as Vector4;
    set.set(clock, shown, 0.03, set.w);
    mesh.visible = shown > 0.01;
  }

  /** After a frame's figures: hides the rings of those that have left the water. */
  end(): void {
    for (const [of, r] of this.rings) {
      if (r.used === this.frame) continue;
      r.mesh.visible = false;
      if (this.frame - r.used < 1200) continue;
      this.group.remove(r.mesh);
      this.rings.delete(of);
    }
  }

  clear(): void {
    for (const r of this.rings.values()) r.mesh.visible = false;
  }

  dispose(): void {
    this.group.clear();
    this.rings.clear();
    this.square.dispose();
    this.material.dispose();
  }
}
