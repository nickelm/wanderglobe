/**
 * A light a game carries through the world: one warm point beside whoever walks by night, down a
 * bore or in a dark house. A game sets its place, color, reach and strength and how far it is lit
 * (`WorldScene.carriedLight`); the scene writes it for the frame.
 *
 * - **On surfaces** it is a real direction, unlike the lanterns' and the flashes' light, which
 *   falls like the sky's: `LightAt.carried` holds where it stands and how strong it is at the
 *   point, and `PlanetLighting.shadeDiffuse` adds it by the face's own normal, wrapped a little.
 *   Walls and ceilings take it as the ground does. Under a roof or the rock, where a material
 *   holds the outdoors' light back, it adds the light itself (`PlanetLighting.carriedDiffuse`).
 * - **Range.** It falls to a half `half` m away and to nothing, softly, at `end`. No shadows.
 * - **Exposure.** Inside a tunnel the view opens up by stops; the light is turned down by as much,
 *   so it looks the same everywhere.
 * - **Off** it costs one branch on a uniform; a scene without one builds no code for it.
 *
 * `CarriedGlow` is what one sees of it: a wisp, a bright grain in a soft halo, facing the camera,
 * gone before the camera reaches it.
 */
import { AdditiveBlending, Color, Mesh, MeshBasicNodeMaterial, Vector4 } from 'three/webgpu';
import type { Node, UniformNode } from 'three/webgpu';
import {
  attribute,
  cameraWorldMatrix,
  clamp,
  dot,
  exp,
  float,
  Fn,
  If,
  max,
  sin,
  time,
  uniform,
  varyingProperty,
  vec4,
} from 'three/tsl';
import { Vec3d } from '../../../core/vec3d';
import { placeCameraRelative } from '../../common/cameraRelative';
import { lightQuad } from '../infra/lightPoints';
import { sceneUniform } from '../../common/sceneUniforms';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

export const CARRIED_LOOK = {
  /** Its light (linear, display units): warm white-gold. */
  color: [1, 0.7, 0.37] as const,
  strength: 1.1,
  /** The distance (m) over which it falls to a half, and where it ends. */
  half: 4,
  end: 18,
  /** The share of it a face takes whichever way it looks; faces turned well away take none. */
  wrap: 0.35,
  /** The wisp: its grain's and its halo's width (m), and how bright its middle is. */
  grain: 0.12,
  halo: 0.9,
  bright: 1.5,
  /** The wisp is gone this near the camera (m), and whole from the second on. */
  near: [0.45, 1.1] as const,
} as const;

/** The light's strength at a distance (m), as a share: the shader's own falloff. */
export function carriedFall(distance: number, half: number, end: number): number {
  const q = distance * distance;
  return Math.max(0, 1 - q / (end * end)) ** 2 / (q / (half * half) + 1);
}

export class CarriedLight {
  /** Where it is (planet-centered, m). */
  readonly at = new Vec3d();
  /** How far it is lit, 0 (off) to 1. */
  level = 0;
  strength: number = CARRIED_LOOK.strength;
  /** Where it has fallen to a half, and where it ends (m). */
  half: number = CARRIED_LOOK.half;
  end: number = CARRIED_LOOK.end;
  /** Its color (linear). */
  readonly color = new Color().setRGB(...CARRIED_LOOK.color);

  /** About the eye (m), and its strength this frame; 0 is off. */
  readonly place = sceneUniform(new Vector4());
  private readonly tint = sceneUniform(this.color);
  /** 1 / half², 1 / end². */
  private readonly inHalf = sceneUniform(1);
  private readonly inEnd = sceneUniform(1);

  get lit(): boolean {
    return this.place.value.w > 0;
  }

  /** Writes the frame's light for a camera at `eye` whose exposure is `opened` times the open air's. */
  update(eye: Readonly<Vec3d>, opened = 1): void {
    const w = this.level > 0 ? (this.level * this.strength) / opened : 0;
    this.place.value.set(this.at.x - eye.x, this.at.y - eye.y, this.at.z - eye.z, w);
    this.inHalf.value = 1 / this.half ** 2;
    this.inEnd.value = 1 / this.end ** 2;
  }

  off(): void {
    this.place.value.w = 0;
  }

  /** At a camera-relative point: the direction toward the light (unit), and its strength there. */
  reach(relative: V3): V4 {
    return Fn(() => {
      const out = vec4(0, 1, 0, 0).toVar();
      const l = this.place as unknown as V4;
      If(l.w.greaterThan(0), () => {
        const to = l.xyz.sub(relative).toVar();
        const q = dot(to, to).toVar();
        const left = max(q.mul(this.inEnd).oneMinus(), 0);
        If(left.greaterThan(0), () => {
          const fall = left.mul(left).div(q.mul(this.inHalf).add(1));
          out.assign(vec4(to.div(max(q, 1e-6).sqrt()), l.w.mul(fall)));
        });
      });
      return out;
    })() as V4;
  }

  /** The light a face of unit `normal` takes of `reach`'s. */
  on(normal: V3, reached: V4): V3 {
    const facing = dot(normal, reached.xyz)
      .mul(1 - CARRIED_LOOK.wrap)
      .add(CARRIED_LOOK.wrap);
    return (this.tint as unknown as V3).mul(reached.w.mul(max(facing, 0))) as V3;
  }
}

/** The wisp's brightness by its distance from the camera (m), 0..1. */
export function wispShown(distance: number): number {
  const [from, to] = CARRIED_LOOK.near;
  const t = Math.min(1, Math.max(0, (distance - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** The wisp a `CarriedLight` is seen by. Draws nothing while the light is off. */
export class CarriedGlow {
  readonly mesh: Mesh;
  /** How bright it is drawn: the light's level, the exposure and the camera's nearness. */
  private readonly shown = uniform(0);

  constructor(private readonly light: CarriedLight) {
    this.mesh = new Mesh(lightQuad(), wispMaterial(uniform(light.color), this.shown));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    // Over the water and the other glows.
    this.mesh.renderOrder = 5;
  }

  /** Places it for a camera at `eye`, as `CarriedLight.update`. */
  update(eye: Readonly<Vec3d>, opened = 1): void {
    const { at, level } = this.light;
    this.shown.value = (level * wispShown(at.distanceTo(eye))) / opened;
    this.mesh.visible = this.shown.value > 0;
    placeCameraRelative(this.mesh, at, eye);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshBasicNodeMaterial).dispose();
  }
}

function wispMaterial(
  color: UniformNode<'color', Color>,
  shown: UniformNode<'float', number>,
): MeshBasicNodeMaterial {
  const L = CARRIED_LOOK;
  const m = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: false,
  });
  m.name = 'carried light';
  const corner = attribute('position', 'vec3');
  const across = varyingProperty('vec3', 'vWisp');
  m.positionNode = Fn(() => {
    across.assign(corner);
    const right = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz;
    const up = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz;
    return right.mul(corner.x.mul(L.halo / 2)).add(up.mul(corner.y.mul(L.halo / 2)));
  })();
  m.colorNode = Fn(() => {
    const r2 = dot(across.xy, across.xy).toVar();
    // It breathes, slowly and never quite evenly.
    const breath = sin(time.mul(1.9))
      .mul(0.05)
      .add(sin(time.mul(3.1).add(1.3)).mul(0.03))
      .add(1);
    const k = (L.halo / L.grain) ** 2;
    const grain = exp(r2.mul(-1.4 * k)).mul(L.bright);
    const inner = exp(r2.mul(-0.2 * k)).mul(0.45);
    const halo = exp(r2.mul(-5)).mul(0.07);
    const edge = clamp(float(1).sub(r2), 0, 1);
    // The grain is deeper than the light, since the tone curve pales it; what is round it deeper yet.
    const tint = color as unknown as V3;
    const pale = tint.mul(tint.mul(0.4).add(0.6)) as V3;
    const lit = pale.mul(grain).add(tint.mul(tint).mul(inner.add(halo) as F));
    return vec4(lit.mul(edge.mul(edge).mul(breath).mul(shown)), 1);
  })();
  return m;
}
