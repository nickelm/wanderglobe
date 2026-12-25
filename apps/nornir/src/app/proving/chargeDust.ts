/**
 * The dust a charge raises (WP-2.170, D-1070): the change's own puffs (`shapeSwirl.ts`), kicked up
 * where the body sets off, one after the other along its way, and once more where it stops. They
 * stay where they were raised, spread, and are gone in a second, so that whoever looks up as it
 * arrives still sees who came and from where. It hangs in the scene from where the charge began.
 * A stag's run raises it too (WP-2.171), as `RUN_DUST` has it: thinner, and farther apart.
 */
import { Matrix4, Mesh, Vector3 } from 'three/webgpu';
import type { InstancedBufferGeometry, MeshLambertNodeMaterial } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { placeCameraRelative } from '@nickelm/wanderglobe/render';
import { dustMaterial, puffsOf } from './shapeSwirl';
import type { Puffs } from './shapeSwirl';

export const CHARGE_DUST = {
  puffs: 128,
  /** For a body of a meter: how far apart two are (m), how wide they get, and how far to the side. */
  apart: 0.16,
  wide: 0.22,
  aside: 0.15,
  /** One is seen so long (s), and is so far up by then for a body of a meter (m). */
  life: 1,
  rise: 0.14,
  /** How many fly up where it sets off and where it stops, and how fast they go on with it (m/s). */
  off: 8,
  stop: 9,
  on: 2.6,
  dense: 0.62,
} as const;

/** What another than a charge changes of it. */
export type DustOf = Partial<Record<'apart' | 'wide' | 'off' | 'stop' | 'dense', number>>;

/** What a fleet body kicks up as it runs: a puff a step, and none where it begins or stops. */
export const RUN_DUST: DustOf = { apart: 0.42, wide: 0.17, off: 0, stop: 0, dense: 0.6 };

interface Puff {
  born: number;
  size: number;
  /** Where it was raised, how fast it goes at first, and the ground under it: in the dust's own frame. */
  at: Vector3;
  way: Vector3;
}

const GOLDEN = 2.39996;
const v = new Vector3();

export class ChargeDust {
  /** Where it began, +y up. */
  readonly object: Mesh<InstancedBufferGeometry, MeshLambertNodeMaterial>;
  private readonly puffs: Puffs;
  private readonly numbers: { readonly [K in keyof typeof CHARGE_DUST]: number };
  private readonly all: Puff[] = Array.from({ length: CHARGE_DUST.puffs }, () => ({
    born: -Infinity,
    size: 0,
    at: new Vector3(),
    way: new Vector3(),
  }));
  private next = 0;
  private born = 0;
  private time = 0;
  private until = 0;
  private going = false;
  /** How far it has gone since the last puff (m). */
  private since = 0;
  private readonly from = new Vec3d();
  private readonly last = new Vector3();
  private readonly back = new Matrix4();
  private warm = 2;

  constructor(
    /** The body's height (m). */
    private readonly height: number,
    of: DustOf = {},
  ) {
    this.numbers = { ...CHARGE_DUST, ...of };
    this.puffs = puffsOf(CHARGE_DUST.puffs, 1);
    this.object = new Mesh(this.puffs.geometry, dustMaterial(height, uniform(this.numbers.dense)));
    this.object.frustumCulled = false;
    this.object.visible = false;
    this.lay();
  }

  get running(): boolean {
    return this.going || this.time < this.until;
  }

  /** How many are in the air. */
  get count(): number {
    return this.all.filter((p) => this.time - p.born < CHARGE_DUST.life).length;
  }

  /** One frame: whether the body charges, where its feet are drawn (m), and how it is turned. */
  update(charges: boolean, feet: Readonly<Vec3d>, basis: Readonly<Matrix4>, dt: number): void {
    const D = this.numbers;
    this.time += dt;
    if (charges && !this.going) {
      if (this.time >= this.until) {
        this.from.copy(feet);
        this.object.quaternion.setFromRotationMatrix(basis as Matrix4);
        this.back.copy(basis).invert();
        this.last.set(0, 0, 0);
      }
      this.local(feet, this.last);
      this.since = 0;
      // Kicked up behind it.
      for (let i = 0; i < D.off; i++) this.raise(this.last, i * GOLDEN, 0.5, -1.2);
    }
    if (this.going) {
      // Up to where the body is by now, the last step after the charge too.
      this.local(feet, v);
      const long = v.distanceTo(this.last);
      const gap = D.apart * this.height;
      const at = this.last.clone();
      for (let far = gap - this.since; far <= long; far += gap) {
        at.lerpVectors(this.last, v, far / long);
        this.raise(at, this.born * GOLDEN, 0.75 + 0.35 * ((this.born * 5) % 3) * 0.5, 0.5);
      }
      this.since = long > 0 ? (this.since + long) % gap : this.since;
      this.last.copy(v);
      if (!charges) for (let i = 0; i < D.stop; i++) this.raise(v, i * GOLDEN, 0.8, 1);
    }
    this.going = charges;
    if (this.running) this.lay();
    this.object.visible = this.running || this.warm > 0;
  }

  /** Before each frame is drawn. */
  place(eye: Readonly<Vec3d>): void {
    placeCameraRelative(this.object, this.from, eye);
    if (this.warm > 0) this.warm--;
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.object.material.dispose();
    this.object.removeFromParent();
  }

  private local(feet: Readonly<Vec3d>, out: Vector3): void {
    const { from } = this;
    out.set(feet.x - from.x, feet.y - from.y, feet.z - from.z).applyMatrix4(this.back);
  }

  /** One flies up at `at`, off to a side by its lot, and goes `on` with the body (share). */
  private raise(at: Readonly<Vector3>, lot: number, size: number, on: number): void {
    const D = this.numbers;
    const h = this.height;
    const p = this.all[this.next];
    this.next = (this.next + 1) % D.puffs;
    this.born++;
    p.born = this.time;
    p.size = size * D.wide * h;
    const [c, s] = [Math.cos(lot), Math.sin(lot)];
    p.at.set(at.x + s * D.aside * h, at.y, at.z + 0.3 * c * D.aside * h);
    p.way.set(s * 0.9, 0, 0.5 * c + on * D.on).multiplyScalar(Math.sqrt(h));
    this.until = this.time + D.life;
  }

  private lay(): void {
    const D = this.numbers;
    const { at: places, lot: lots } = this.puffs;
    this.all.forEach((p, i) => {
      const q = (this.time - p.born) / D.life;
      if (!(q >= 0 && q < 1)) {
        places.setW(i, 0);
        return;
      }
      // It flies up at once, loses its way, and spreads until it is thin.
      const gone = (1 - Math.exp(-4 * q)) / 4;
      const r = p.size * (0.55 + 1.15 * q) * Math.min(1, 9 * q + 0.3) * Math.min(1, 2.6 * (1 - q));
      const y = 0.45 * p.size + D.rise * this.height * (1 - (1 - q) ** 2);
      places.setXYZW(i, p.at.x + p.way.x * gone, p.at.y + y, p.at.z + p.way.z * gone, r);
      lots.setZ(i, p.at.y);
    });
    places.needsUpdate = lots.needsUpdate = true;
  }
}
