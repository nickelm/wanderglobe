/**
 * The swirl a change of shape goes on in (WP-2.165, P-056): dust off the ground and tufts of the
 * beast's fur, going round the body as they rise and gone in a second. Two instanced meshes, the
 * same every time: puffs that are thick in the middle and nothing at their rims, and flat-shaded
 * tufts. Nothing in it is torn and nothing stays.
 */
import {
  Color,
  ConeGeometry,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshLambertNodeMaterial,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import { normalView, positionViewDirection, uniform, vec3 } from 'three/tsl';
import type { Fur } from '../../game/character/peoples';

export const SWIRL = {
  /** It lasts (s), and is thick enough to change in from `thick` to `thin`. */
  lasts: 1.25,
  thick: 0.35,
  thin: 0.62,
  dust: 64,
  tufts: 34,
  /** How much a puff hides where it is thickest. */
  dense: 0.8,
  /** How high it goes for a beast of a meter (m), and how wide. */
  tall: 0.95,
  wide: 0.42,
  /** How fast it goes round (rad/s). */
  turn: 5,
  /** Called off, it is gone so soon (s); wanted again while it thins, it draws in so many times as fast. */
  calms: 0.25,
  back: 3,
} as const;

/** The dust of a trodden path (sRGB). */
const DUST = [0xb9aa8c, 0xa39476] as const;
/** The golden angle: spreads any number of things round a circle. */
const GOLDEN = 2.39996;

/** The body a tuft is cut for (m): another's are longer or shorter by as much as it is. */
const LOCK_FOR = 2.3;

const at = new Vector3();
const spin = new Quaternion();
const axis = new Vector3();
const size = new Vector3();
const m = new Matrix4();

/** 0 to 1 and back over `q` from 0 to 1, soon there and slowly gone. */
const puff = (q: number): number => (q <= 0 || q >= 1 ? 0 : Math.sin(Math.PI * q ** 0.6));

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
  private readonly dust: InstancedMesh;
  private readonly tufts: InstancedMesh;

  constructor(
    /** The body's height (m), and the coat it changes into or out of. */
    private readonly height: number,
    fur: Fur,
  ) {
    const haze = new MeshLambertNodeMaterial({ transparent: true, depthWrite: false });
    haze.opacityNode = normalView.dot(positionViewDirection).saturate().pow(1.6).mul(this.density);
    // Light goes through dust: its far side is no darker than the ground.
    haze.emissiveNode = vec3(0.12, 0.095, 0.06);
    // A lock of hair: thin, flat and pointed.
    const lock = new ConeGeometry(0.024, 0.17, 4).scale(1, 1, 0.3);
    const hair = new MeshLambertNodeMaterial({ flatShading: true });
    this.dust = new InstancedMesh(new IcosahedronGeometry(1, 3), haze, SWIRL.dust);
    this.tufts = new InstancedMesh(lock, hair, SWIRL.tufts);
    const color = new Color();
    const pale = new Color(fur.pale);
    for (let i = 0; i < SWIRL.dust; i++) this.dust.setColorAt(i, color.set(DUST[i % 2]));
    for (let i = 0; i < SWIRL.tufts; i++)
      this.tufts.setColorAt(i, color.set(fur.coat).lerp(pale, 0.2 * (i % 3)));
    for (const mesh of [this.dust, this.tufts]) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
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
      mesh.dispose();
    }
    this.object.removeFromParent();
  }

  /** Every puff and tuft where it is by now; all of no size before and after. */
  private lay(): void {
    const { lasts, dust, tufts, tall, wide, turn } = SWIRL;
    const h = this.height;
    const t = this.time / lasts;
    for (let i = 0; i < dust; i++) {
      // From the ground up: the higher ones come later.
      const up = (i + 0.5) / dust;
      const q = (t - 0.16 * up) / 0.8;
      const a = i * GOLDEN + turn * this.time;
      const out = h * wide * (0.2 + 0.2 * ((i * 7) % 5) + 0.35 * t);
      at.set(Math.cos(a) * out, h * tall * (up * 0.95 + 0.12 * t), Math.sin(a) * out);
      spin.setFromAxisAngle(axis.set(0.3, 1, 0.2).normalize(), a);
      const r = h * (0.11 + 0.025 * ((i * 3) % 4)) * (0.55 + 0.75 * t) * Math.min(1, 1.5 * puff(q));
      this.dust.setMatrixAt(i, m.compose(at, spin, size.set(r, 0.8 * r, r)));
    }
    for (let i = 0; i < tufts; i++) {
      const up = ((i * 11) % tufts) / tufts;
      const q = (t - 0.12 - 0.1 * up) / 0.78;
      const a = i * GOLDEN + 1 + (turn + 1.5) * this.time;
      const out = h * wide * (0.85 + 0.12 * ((i * 3) % 4) + 0.55 * t);
      // Up with the dust, and down again on their own.
      const rise = h * (tall * (0.15 + 0.75 * up) + 0.48 * t - 0.74 * t * t);
      at.set(Math.cos(a) * out, Math.max(0.03, rise), Math.sin(a) * out);
      axis.set(Math.cos(i), 0.4, Math.sin(i)).normalize();
      spin.setFromAxisAngle(axis, 1.2 + 6 * t + i);
      const k = this.left * (h / LOCK_FOR) * Math.min(1, 1.6 * puff(q));
      this.tufts.setMatrixAt(i, m.compose(at, spin, size.setScalar(k)));
    }
    // Thick at the change, and thinning as it spreads.
    this.density.value = this.left * SWIRL.dense * Math.min(1, 1.6 * puff(t));
    this.dust.instanceMatrix.needsUpdate = this.tufts.instanceMatrix.needsUpdate = true;
  }
}
