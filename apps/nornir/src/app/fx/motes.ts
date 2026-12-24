/**
 * Motes, sparks and flashes of the traces (WP-2.166): instanced quads turned to the eye, all of a
 * scene in one draw. Each is written once, when it is born; where it is and how bright follows from
 * its age in the shader. The oldest give way where there are too many.
 */
import {
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  BufferAttribute,
  Mesh,
  Vector3,
} from 'three/webgpu';
import type { MeshBasicNodeMaterial, Node } from 'three/webgpu';
import {
  atan,
  attribute,
  cameraPosition,
  cos,
  exp,
  float,
  Fn,
  modelWorldMatrix,
  sin,
  smoothstep,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { TraceColors } from '../../game/combat';
import { layered, lightMaterial } from './ribbons';
import type { TracePalette } from './ribbons';

export const MOST_MOTES = 640;

/** A round mote that floats, a spark drawn out along its way, a flash with rays that stays. */
export type MoteKind = 'mote' | 'spark' | 'star';
const KINDS: Readonly<Record<MoteKind, number>> = { mote: 0, spark: 1, star: 2 };

/** How fast a mote loses its speed (1/s), and how it goes on upward or down (m/s²). */
const DRAG = 4.5;
const FALL: Readonly<Record<MoteKind, number>> = { mote: 0.25, spark: -3.2, star: 0 };

export class Motes {
  readonly mesh: Mesh;
  /** The up where they are, for what rises and falls. */
  readonly up = uniform(new Vector3(0, 1, 0));
  private readonly now = uniform(0);
  private readonly born = new Float32Array(MOST_MOTES * 4);
  private readonly flies = new Float32Array(MOST_MOTES * 4);
  private readonly look = new Float32Array(MOST_MOTES * 4);
  private readonly attributes: InstancedBufferAttribute[];
  private next = 0;
  private used = 0;
  private until = -Infinity;
  private changed = false;

  constructor(private readonly palettes: TracePalette) {
    const g = new InstancedBufferGeometry();
    g.setAttribute(
      'position',
      new BufferAttribute(Float32Array.of(-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0), 3),
    );
    g.setIndex([0, 1, 2, 1, 3, 2]);
    this.attributes = [this.born, this.flies, this.look].map((a) => {
      const at = new InstancedBufferAttribute(a, 4);
      at.setUsage(DynamicDrawUsage);
      return at;
    });
    g.setAttribute('moteBorn', this.attributes[0]);
    g.setAttribute('moteFlies', this.attributes[1]);
    g.setAttribute('moteLook', this.attributes[2]);
    g.instanceCount = 1;
    this.mesh = new Mesh(g, this.material());
    this.mesh.name = 'motes';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
  }

  /** Whether any is still seen at `now` (s). */
  alive(now: number): boolean {
    return now < this.until;
  }

  get triangles(): number {
    return this.used * 2;
  }

  /** One is born at `at` (s), which may be a moment ahead: where, how fast (m/s), how large (m). */
  add(
    kind: MoteKind,
    colors: TraceColors,
    at: number,
    life: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    turn = 0,
  ): void {
    const i = this.next;
    this.next = (i + 1) % MOST_MOTES;
    this.used = Math.min(MOST_MOTES, Math.max(this.used, i + 1));
    this.until = Math.max(this.until, at + life);
    const o = i * 4;
    this.born[o] = x;
    this.born[o + 1] = y;
    this.born[o + 2] = z;
    this.born[o + 3] = at;
    this.flies[o] = vx;
    this.flies[o + 1] = vy;
    this.flies[o + 2] = vz;
    this.flies[o + 3] = life;
    this.look[o] = size;
    this.look[o + 1] = KINDS[kind];
    this.look[o + 2] = this.palettes.index(colors);
    this.look[o + 3] = turn;
    this.changed = true;
  }

  shift(x: number, y: number, z: number): void {
    for (let o = 0; o < this.used * 4; o += 4) {
      this.born[o] += x;
      this.born[o + 1] += y;
      this.born[o + 2] += z;
    }
    this.changed = true;
  }

  clear(): void {
    if (this.used === 0) return;
    this.next = this.used = 0;
    this.until = -Infinity;
    // Those that were there are over.
    this.flies.fill(0);
    this.changed = true;
  }

  /** Before a frame is drawn. */
  frame(now: number): void {
    this.now.value = now;
    if (now >= this.until) this.clear();
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = Math.max(1, this.used);
    if (!this.changed) return;
    this.changed = false;
    for (const a of this.attributes) a.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshBasicNodeMaterial).dispose();
    this.mesh.removeFromParent();
  }

  private material(): MeshBasicNodeMaterial {
    const m = lightMaterial();
    const corner = attribute<'vec3'>('position', 'vec3').xy;
    const born = attribute<'vec4'>('moteBorn', 'vec4');
    const flies = attribute<'vec4'>('moteFlies', 'vec4');
    const look = attribute<'vec4'>('moteLook', 'vec4');
    const since = this.now.sub(born.w);
    const u = since.div(flies.w.max(1e-4));
    const lives = smoothstep(-1e-4, 0, since).mul(smoothstep(1.0001, 1, u));
    const kind = look.y;
    const isSpark = smoothstep(0.5, 0.51, kind).mul(smoothstep(1.5, 1.49, kind));
    const isStar = smoothstep(1.5, 1.51, kind);
    m.positionNode = Fn(() => {
      const t = since.max(0);
      const gone = float(1)
        .sub(exp(t.mul(-DRAG)))
        .div(DRAG);
      const fall = float(FALL.mote)
        .add(isSpark.mul(FALL.spark - FALL.mote))
        .sub(isStar.mul(FALL.mote));
      const p = born.xyz.add(flies.xyz.mul(gone)).add(this.up.mul(t.mul(t).mul(fall).mul(0.5)));
      const world = modelWorldMatrix.mul(vec4(p, 1)).xyz;
      const eye = cameraPosition.sub(world).normalize();
      // A spark's long side is its way as it is seen; the others stand by the up.
      const way = flies.xyz.mul(exp(t.mul(-DRAG))).add(this.up.mul(t.mul(fall)));
      const steady = this.up.add(vec3(0.013, 0.007, 0.011));
      const long = steady.mul(float(1).sub(isSpark)).add(way.mul(isSpark));
      const side = long.cross(eye).normalize();
      const upright = eye.cross(side);
      const c = cos(look.w);
      const s = sin(look.w);
      const turned = vec2(
        corner.x.mul(c).sub(corner.y.mul(s)),
        corner.x.mul(s).add(corner.y.mul(c)),
      );
      const q = turned.mul(float(1).sub(isSpark)).add(corner.mul(isSpark));
      const speed = way.length();
      const wide = float(1).sub(isSpark.mul(0.72));
      const tall = float(1).add(isSpark.mul(speed.mul(0.55).min(3)));
      // A flash springs open and closes; a mote shrinks away.
      const open = float(1).sub(exp(u.mul(-9)));
      const grow = isStar.mul(open.mul(1.12).mul(float(1).sub(u.mul(u).mul(0.35)))).add(
        float(1)
          .sub(isStar)
          .mul(float(1).sub(u.mul(u))),
      );
      const size = look.x.mul(grow).mul(lives);
      return p.add(side.mul(q.x.mul(size).mul(wide))).add(upright.mul(q.y.mul(size).mul(tall)));
    })();
    const at = varying(corner);
    const star = varying(isStar);
    const age = varying(u);
    const turn = varying(look.w);
    const colors = [0, 1, 2].map((k) =>
      varying(this.palettes.color(look.z as Node<'float'>, k as 0 | 1 | 2)),
    ) as unknown as [Node<'vec3'>, Node<'vec3'>, Node<'vec3'>];
    m.outputNode = Fn(() => {
      const left = float(1).sub(age).saturate();
      const d = at.length();
      const soft = float(1).sub(d).saturate();
      // A mote: a crisp dot in a soft glow.
      const mCore = smoothstep(0.34, 0.2, d);
      const mBody = smoothstep(0.6, 0.38, d);
      const mRim = soft.mul(soft).mul(0.6);
      // A flash: long rays and short ones of no even order round a small disc, and a thin ring
      // that runs outward.
      const a = atan(at.y, at.x);
      const ray = (n: number, turned: number, sharp: number) =>
        cos(a.mul(n).add(turn.mul(1.7)).add(turned))
          .abs()
          .pow(sharp);
      const reach = ray(1, 0.5, 60)
        .mul(0.86)
        .max(ray(1, 2.2, 90).mul(0.66))
        .max(ray(2.5, 0.9, 26).mul(0.5))
        .max(ray(3.5, 2, 16).mul(0.34))
        .max(0.13)
        .mul(left.mul(0.5).add(0.5));
      const ring = float(0.2).add(float(1).sub(left.mul(left)).mul(0.62));
      const thin = left.mul(0.05).add(0.004);
      const fRing = smoothstep(thin, thin.mul(0.35), d.sub(ring).abs()).mul(0.75);
      const fCore = smoothstep(0, 0.05, reach.mul(0.7).sub(d)).mul(smoothstep(0.15, 0.5, left));
      const fBody = smoothstep(0, 0.06, reach.sub(d)).max(fRing);
      const fRim = soft.mul(soft).mul(0.6);
      const fade = smoothstep(0, 0.35, left);
      const pick = (x: Node<'float'>, y: Node<'float'>) =>
        x.mul(float(1).sub(star)).add(y.mul(star)).mul(fade) as Node<'float'>;
      return layered(
        colors,
        pick(mCore as Node<'float'>, fCore as Node<'float'>),
        pick(mBody as Node<'float'>, fBody as Node<'float'>),
        pick(mRim as Node<'float'>, fRim as Node<'float'>),
      );
    })() as unknown as Node<'vec4'>;
    m.colorNode = vec3(1);
    return m;
  }
}
