/**
 * The swirl a change of shape goes on in (WP-2.165, P-056): dust off the ground and tufts of the
 * beast's fur, going round the body as they rise and gone in a second. Nothing in it is torn and
 * nothing stays. Two instanced meshes, the same every time:
 *
 * - **Dust.** Flat puffs that face the eye, ragged at their rims, in the light of the page. One that
 *   goes round before the body is drawn nearer to the eye than all of the body, one behind it
 *   farther: so none is cut by the body in a hard line, and no picture of the depth is needed. Into
 *   the ground and close to the lens they thin out.
 * - **Fur.** Small tufts of soft locks in the coat's color, dark at the root and light at the tip.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertNodeMaterial,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  attribute,
  cameraViewMatrix,
  cameraWorldMatrix,
  cos,
  float,
  max,
  mix,
  modelViewMatrix,
  modelWorldMatrix,
  modelWorldMatrixInverse,
  mx_noise_float,
  normalize,
  positionGeometry,
  sin,
  smoothstep,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { Fur } from '../../game/character/peoples';

export const SWIRL = {
  /** It lasts (s), and is thick enough to change in from `thick` to `thin`. */
  lasts: 1.25,
  thick: 0.35,
  thin: 0.62,
  dust: 96,
  /** Every so many puffs one stays round the middle and before the body, or the change would show. */
  veil: 2,
  tufts: 40,
  /** How much a puff hides where it is thickest. */
  dense: 0.78,
  /** How high it goes for a beast of a meter (m), and how wide. */
  tall: 0.95,
  wide: 0.42,
  /** How far a body of a meter reaches toward the eye from its middle, and away from it (m). */
  before: 0.36,
  behind: 0.3,
  /** How fast it goes round (rad/s). */
  turn: 5,
  /** Called off, it is gone so soon (s); wanted again while it thins, it draws in so many times as fast. */
  calms: 0.25,
  back: 3,
} as const;

/** The dust of a trodden path (sRGB). */
const DUST = [0xb39c74, 0x9a835c, 0xc2ac86] as const;
/** The golden angle: spreads any number of things round a circle. */
const GOLDEN = 2.39996;

/** The body a tuft is cut for (m): another's are longer or shorter by as much as it is. */
const LOCK_FOR = 2.3;

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

const at = new Vector3();
const spin = new Quaternion();
const axis = new Vector3();
const size = new Vector3();
const m = new Matrix4();

/** 0 to 1 and back over `q` from 0 to 1, soon there and slowly gone. */
const puff = (q: number): number => (q <= 0 || q >= 1 ? 0 : Math.sin(Math.PI * q ** 0.6));

/** The quads of a number of puffs, and what of them changes. */
export interface Puffs {
  geometry: InstancedBufferGeometry;
  /** Each one's middle and radius (m); of no size, it is not there. */
  at: InstancedBufferAttribute;
  /** Its own ragged rim, whether it stays before the body, and how high the ground under it is (m). */
  lot: InstancedBufferAttribute;
}

/** `count` puffs in the dust's colors, every `veil`-th of which stays before the body. */
export function puffsOf(count: number, veil: number): Puffs {
  const color = new Color();
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.instanceCount = count;
  const at = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
  const lots = new Float32Array(count * 3);
  const tints = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    lots.set([1.7 * i, i % veil === 0 ? 1 : 0, 0], 3 * i);
    color.set(DUST[i % DUST.length]).toArray(tints, 3 * i);
  }
  const lot = new InstancedBufferAttribute(lots, 3);
  for (const a of [at, lot]) a.setUsage(DynamicDrawUsage);
  geometry.setAttribute('puff', at);
  geometry.setAttribute('lot', lot);
  geometry.setAttribute('tint', new InstancedBufferAttribute(tints, 3));
  return { geometry, at, lot };
}

export class ShapeSwirl {
  /** At the feet, +y up. */
  readonly object = new Group();
  /** Since it began (s); at `SWIRL.lasts` it is over. */
  time: number = SWIRL.lasts;
  /** It draws in again, to where it is thick, for another change. */
  private returns = false;
  /** Called off: how much of it is left, 0 to 1. */
  private calming = false;
  private left = 1;
  private readonly density = uniform(0);
  private readonly dust: Mesh<InstancedBufferGeometry, MeshLambertNodeMaterial>;
  /** Each puff's middle and radius (m). */
  private readonly puffs: InstancedBufferAttribute;
  private readonly tufts: InstancedMesh;

  constructor(
    /** The body's height (m), and the coat it changes into or out of. */
    private readonly height: number,
    fur: Fur,
  ) {
    const color = new Color();
    const { geometry, at } = puffsOf(SWIRL.dust, SWIRL.veil);
    this.puffs = at;
    this.dust = new Mesh(geometry, dustMaterial(height, this.density));
    this.tufts = new InstancedMesh(tuftOfFur(), furMaterial(), SWIRL.tufts);
    const pale = new Color(fur.pale);
    for (let i = 0; i < SWIRL.tufts; i++)
      this.tufts.setColorAt(i, color.set(fur.coat).lerp(pale, 0.15 + 0.15 * (i % 3)));
    this.tufts.instanceMatrix.setUsage(DynamicDrawUsage);
    for (const mesh of [this.dust, this.tufts]) {
      mesh.frustumCulled = false;
      this.object.add(mesh);
    }
    this.lay();
    this.object.visible = false;
  }

  get running(): boolean {
    return this.time < SWIRL.lasts;
  }

  /** Whether it hides enough for a body to change in it, or has done so already. */
  get covers(): boolean {
    return !this.returns && this.time >= SWIRL.thick;
  }

  /** From the beginning, or from where it is: nothing that is in the air vanishes at once. */
  start(): void {
    this.calming = false;
    if (this.running) this.returns = this.time > SWIRL.thick;
    else {
      this.time = 0;
      this.left = 1;
    }
  }

  /** Calls it off. */
  calm(): void {
    this.calming = this.running;
  }

  update(dt: number): void {
    if (!this.running) return;
    const { lasts, thick, back, calms } = SWIRL;
    if (this.returns) {
      this.time = Math.max(thick, this.time - back * dt);
      this.returns = this.time > thick;
    } else this.time = Math.min(lasts, this.time + dt);
    const by = dt / calms;
    this.left = this.calming ? Math.max(0, this.left - by) : Math.min(1, this.left + by);
    if (this.left === 0) this.time = lasts;
    this.lay();
    this.object.visible = this.running;
  }

  dispose(): void {
    for (const mesh of [this.dust, this.tufts]) {
      mesh.geometry.dispose();
      (mesh.material as MeshLambertNodeMaterial).dispose();
    }
    this.tufts.dispose();
    this.object.removeFromParent();
  }

  /** Every puff and tuft where it is by now; all of no size before and after. */
  private lay(): void {
    const { lasts, dust, veil, tufts, tall, wide, turn } = SWIRL;
    const h = this.height;
    const t = this.time / lasts;
    for (let i = 0; i < dust; i++) {
      // From the ground up: the higher ones come later.
      const up = (i + 0.5) / dust;
      const q = (t - 0.16 * up) / 0.8;
      const a = i * GOLDEN + turn * this.time;
      // Fullest at the chest: a cloud, not a pillar.
      const round = 0.5 + 0.55 * Math.sin(Math.PI * (0.3 + 0.62 * up));
      const veils = i % veil === 0;
      const far = ((i * 7) % 10) / 10;
      const out =
        h * wide * ((veils ? 0.95 : 0.35) * far + (veils ? 0.05 : 0.6) + 0.35 * t) * round;
      const r =
        h *
        ((veils ? 0.21 : 0.13) + 0.025 * ((i * 3) % 4)) *
        (0.6 + 0.7 * t) *
        Math.min(1, 1.5 * puff(q));
      const y = h * tall * (up * 0.95 + 0.12 * t + 0.05 * Math.sin(i * 4));
      this.puffs.setXYZW(i, Math.cos(a) * out, y, Math.sin(a) * out, r);
    }
    for (let i = 0; i < tufts; i++) {
      const up = ((i * 11) % tufts) / tufts;
      const q = (t - 0.12 - 0.1 * up) / 0.78;
      const a = i * GOLDEN + 1 + (turn + 1.5) * this.time;
      const out = h * wide * (1 + 0.14 * ((i * 3) % 4) + 0.5 * t);
      // Up with the dust, and down again on their own.
      const rise = h * (tall * (0.15 + 0.75 * up) + 0.48 * t - 0.74 * t * t);
      at.set(Math.cos(a) * out, Math.max(0.03, rise), Math.sin(a) * out);
      axis.set(Math.cos(i), 0.4, Math.sin(i)).normalize();
      spin.setFromAxisAngle(axis, 1.2 + 6 * t + i);
      const k =
        this.left * (h / LOCK_FOR) * (0.7 + 0.15 * ((i * 5) % 4)) * Math.min(1, 1.6 * puff(q));
      this.tufts.setMatrixAt(i, m.compose(at, spin, size.setScalar(k)));
    }
    // Thick at the change, and thinning as it spreads.
    this.density.value = this.left * SWIRL.dense * Math.min(1, 1.6 * puff(t));
    this.puffs.needsUpdate = this.tufts.instanceMatrix.needsUpdate = true;
  }
}

/** The swirl's up as the eye sees it. */
const upInView = (): V3 =>
  normalize(cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(0, 1, 0, 0))).xyz) as unknown as V3;

/** Loose hair, lit as the ground under it whichever way it turns: it has no dark side. */
function furMaterial(): MeshLambertNodeMaterial {
  const material = new MeshLambertNodeMaterial({ vertexColors: true, side: DoubleSide });
  material.normalNode = upInView();
  return material;
}

/** Puffs that face the eye, for a beast of a height (m). */
export function dustMaterial(height: number, density: Node<'float'>): MeshLambertNodeMaterial {
  const puffed = attribute('puff', 'vec4') as unknown as V4;
  const q = varying(positionGeometry.xy, 'vPuff') as unknown as V2;
  const lot = varying(attribute('lot', 'vec3').x, 'vPuffLot') as unknown as F;
  const material = new MeshLambertNodeMaterial({ transparent: true, depthWrite: false });

  const inView = (p: V3): V3 => modelViewMatrix.mul(vec4(p, 1)).xyz as unknown as V3;
  const middle = inView(puffed.xyz as unknown as V3);
  const nearer = middle.z.sub(inView(vec3(0, puffed.y, 0) as unknown as V3).z);
  const corner = middle.add(vec3(positionGeometry.xy.mul(vec2(1, 0.86)).mul(puffed.w), 0));
  const far = max(corner.length(), 0.01);
  // Along the line of sight: where it is on the screen stays the same.
  const shift = mix(
    float(-SWIRL.behind * height),
    float(SWIRL.before * height),
    max(smoothstep(-0.05 * height, 0.05 * height, nearer), attribute('lot', 'vec3').y),
  ).min(far.mul(0.6));
  const moved = corner.mul(float(1).sub(shift.div(far)));
  const world = cameraWorldMatrix.mul(vec4(moved, 1));
  material.positionNode = modelWorldMatrixInverse.mul(world).xyz as unknown as V3;

  // Its own height over the ground, not that of where it is drawn.
  const high = varying(
    modelWorldMatrixInverse
      .mul(cameraWorldMatrix.mul(vec4(corner, 1)))
      .y.sub(attribute('lot', 'vec3').z),
    'vPuffHigh',
  ) as unknown as F;
  const close = varying(smoothstep(0.5, 1.6, far), 'vPuffClose') as unknown as F;
  const turned = vec2(
    q.x.mul(cos(lot)).sub(q.y.mul(sin(lot))),
    q.x.mul(sin(lot)).add(q.y.mul(cos(lot))),
  );
  const ragged = mx_noise_float(vec3(turned.mul(1.9), lot)) as unknown as F;
  const fine = mx_noise_float(vec3(turned.mul(4.6), lot.add(7))) as unknown as F;
  const whole = float(1).sub(q.length()).max(0);
  const thick = smoothstep(0, 0.75, whole.add(ragged.mul(0.3)).add(fine.mul(0.12)).sub(0.05));
  material.opacityNode = thick
    .mul(whole.mul(5).min(1))
    .mul(smoothstep(-0.02, 0.07 * height, high))
    .mul(close)
    .mul(density);
  // Hardly round, and lit from above as the ground is, with its own unevenness.
  const up = upInView();
  material.normalNode = normalize(
    vec3(q.mul(0.55), 0.45)
      .add(up.mul(0.8))
      .add(vec3(ragged, fine, 0).mul(0.35)),
  ) as unknown as V3;
  material.colorNode = attribute('tint', 'vec3').mul(ragged.mul(0.18).add(1)) as unknown as V3;
  // Light goes through dust: its far side is no darker than the ground.
  material.emissiveNode = vec3(0.05, 0.04, 0.025);
  return material;
}

/** A tuft as the coat has them: soft locks that lie together and bend one way, 0.14 m long. */
function tuftOfFur(): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const locks = 7;
  const steps = 4;
  for (let i = 0; i < locks; i++) {
    const x = i / (locks - 1) - 0.5;
    const long = 0.14 * (0.6 + 0.4 * Math.abs(Math.sin(i * 2.3 + 1)));
    const wide = 0.007 * (0.8 + 0.4 * Math.abs(Math.sin(i * 3)));
    const from = 0.016 * Math.sin(i * 5);
    const first = position.length / 3;
    for (let k = 0; k <= steps; k++) {
      const s = k / steps;
      // Gathered at the root, fullest in the middle, and drawn together again at the tips.
      const middle = 0.045 * x * (0.45 + Math.sin(2.4 * s)) + 0.035 * s * s;
      const lift = 0.03 * Math.sin(2.8 * s) + 0.008 * Math.sin(i * 4) * s;
      const half = wide * Math.sin(Math.PI * (0.12 + 0.85 * s) ** 0.8);
      for (const e of [-1, 1]) {
        position.push(middle + e * half, from + long * (s - 0.5), lift);
        normal.push(0.5 * e + x, 0.4, 1);
        const shade = 0.8 + 0.7 * s + 0.15 * Math.sin(i * 7);
        color.push(shade, shade, shade);
      }
      if (k > 0) {
        const p = first + 2 * k;
        index.push(p - 2, p - 1, p, p - 1, p + 1, p);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(Float32Array.from(position), 3));
  g.setAttribute('normal', new BufferAttribute(Float32Array.from(normal), 3));
  g.setAttribute('color', new BufferAttribute(Float32Array.from(color), 3));
  g.setIndex(index);
  g.normalizeNormals();
  return g;
}
