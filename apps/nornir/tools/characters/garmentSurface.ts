/**
 * The surface a garment is wrapped on (P-051): how far out the body, and what is worn under the
 * garment, reaches round a limb. Rays go out from the limb's middle; hollows are bridged and the
 * whole is evened out, so a plate or a taut cloth lies on it as it would on a person.
 */
import type { Rig } from '../../src/game/animation';
import type { Axis } from './garmentSpec';
import { TriangleTree } from './fitGeometry';
import { positionsAt, subMesh } from './skinMesh';
import type { MeshData } from './skinMesh';
import { cross, sub } from './vec';

export type Side = 'l' | 'r';
type P3 = [number, number, number];

/**
 * The places along each limb a spec counts by. Trunk: 0 the ground, 1 the ankles, 2 the knees,
 * 3 the hip joints, 4 the waist, 5 the chest, 6 the shoulders, 7 the neck's root, 8 the head's.
 * Arm: 0 the middle of the chest, 1 the shoulder, 2 the elbow, 3 the wrist, 4 the knuckles, 5 the
 * middle fingertip. Thumb: 0 its root, 1 to 3 its joints. Leg: 0 the hip, 1 the knee, 2 the
 * ankle, 3 the ground. Foot: 0 the heel, 1 the ankle, 2 the ball, 3 the toes' end. Head: degrees
 * above the middle of the skull. Cape: degrees above the middle of the chest.
 */
export const KNOTS: Record<Exclude<Axis, 'head' | 'cape'>, number> = {
  trunk: 8,
  arm: 5,
  thumb: 3,
  leg: 3,
  foot: 3,
};

/** Radii that turn degrees into lengths (m). */
const HEAD_RADIUS = 0.12;
const CAPE_RADIUS = 0.2;

/** A limb's middle line and the plane its angles are counted in. */
interface Line {
  /** Lengths along the limb of its knots, and its middle there. */
  t: number[];
  p: P3[];
  /** Directions of 0 and 90 degrees. */
  zero: P3;
  quarter: P3;
  /** How far a ray may reach (m). */
  reach: number;
  /** For what is wrapped round a point instead of a line: the radius its lengths count by. */
  ball: number | null;
}

function lineOf(rig: Rig, axis: Axis, side: Side): Line {
  const at = (bone: string): P3 => {
    const i = rig.index(bone) * 3;
    return [rig.restModelT[i], rig.restModelT[i + 1], rig.restModelT[i + 2]];
  };
  const s = side === 'l' ? 1 : -1;
  const make = (p: P3[], zero: P3, quarter: P3, reach: number, t: number[]): Line => ({
    t,
    p,
    zero,
    quarter,
    reach,
    ball: null,
  });
  const about = (c: P3, reach: number, ball: number): Line => ({
    t: [-90, 90].map((d) => (d * Math.PI * ball) / 180),
    p: [c, c],
    zero: [0, 0, 1],
    quarter: [1, 0, 0],
    reach,
    ball,
  });
  if (axis === 'trunk') {
    const foot = at('foot_l');
    const pelvis = at('pelvis');
    const mid = (y: number, z: number): P3 => [0, y, z];
    const p = [
      mid(0, pelvis[2]),
      mid(foot[1], pelvis[2]),
      mid(at('calf_l')[1], pelvis[2]),
      mid(at('thigh_l')[1], pelvis[2]),
      mid((at('spine_01')[1] + at('spine_02')[1]) / 2, at('spine_02')[2] + 0.015),
      mid(at('spine_03')[1], at('spine_03')[2]),
      mid(at('upperarm_l')[1], (at('upperarm_l')[2] + at('clavicle_l')[2]) / 2 - 0.01),
      mid(at('neck_01')[1], at('neck_01')[2]),
      mid(at('Head')[1], at('Head')[2] + 0.01),
    ];
    return make(
      p,
      [0, 0, 1],
      [1, 0, 0],
      0.6,
      p.map((q) => q[1]),
    );
  }
  if (axis === 'head') {
    const h = at('Head');
    return about([0, h[1] + 0.09, h[2] + 0.012], 0.3, HEAD_RADIUS);
  }
  if (axis === 'cape') {
    const arm = at('upperarm_l');
    return about([0, arm[1] - 0.09, (arm[2] + at('spine_03')[2]) / 2], 0.6, CAPE_RADIUS);
  }
  if (axis === 'arm') {
    const a = at(`upperarm_${side}`);
    const hand = at(`hand_${side}`);
    const knuckle = at(`middle_01_${side}`);
    const palm: P3 = [knuckle[0], knuckle[1] - 0.004, (at(`ring_01_${side}`)[2] + knuckle[2]) / 2];
    const p: P3[] = [
      [0, a[1], a[2]],
      a,
      at(`lowerarm_${side}`),
      hand,
      palm,
      [at(`middle_04_leaf_${side}`)[0], palm[1], palm[2]],
    ];
    return make(
      p,
      [0, 1, 0],
      [0, 0, 1],
      0.16,
      p.map((q) => q[0] * s),
    );
  }
  if (axis === 'leg') {
    const p = [at(`thigh_${side}`), at(`calf_${side}`), at(`foot_${side}`)];
    p.push([p[2][0], 0, p[2][2]]);
    return make(
      p,
      [0, 0, 1],
      [s, 0, 0],
      0.2,
      p.map((q) => -q[1]),
    );
  }
  if (axis === 'foot') {
    const [f, b, tip] = [at(`foot_${side}`), at(`ball_${side}`), at(`ball_leaf_${side}`)];
    // The toes turn inward and are flatter than the heel.
    const p: P3[] = [
      [f[0], 0.045, f[2] - 0.055],
      [f[0], 0.045, f[2]],
      [b[0], 0.032, b[2]],
      [(b[0] + tip[0]) / 2 - s * 0.004, 0.024, tip[2]],
    ];
    return make(
      p,
      [0, 1, 0],
      [s, 0, 0],
      0.2,
      p.map((q) => q[2]),
    );
  }
  const p = [1, 2, 3].map((k) => at(`thumb_0${k}_${side}`));
  p.push(at(`thumb_04_leaf_${side}`));
  const d = unit(sub(p[3], p[0]));
  const zero = unit(cross(d, [0, 0, s]));
  if (zero[1] < 0) for (let k = 0; k < 3; k++) zero[k] = -zero[k];
  const t = [0];
  for (let k = 1; k < 4; k++) t.push(t[k - 1] + length(sub(p[k], p[k - 1])));
  return make(p, zero, cross(d, zero).map((v) => v * s) as P3, 0.04, t);
}

const length = (a: P3): number => Math.sqrt(a[0] ** 2 + a[1] ** 2 + a[2] ** 2);
const unit = (a: P3): P3 => {
  const l = length(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Straight between places, held beyond the ends; the places may run up or down. */
export function between(list: readonly (readonly [number, number])[], at: number): number {
  const up = list.length < 2 || list[1][0] > list[0][0];
  const before = (a: number, b: number) => (up ? a <= b : a >= b);
  if (before(at, list[0][0])) return list[0][1];
  for (let i = 1; i < list.length; i++)
    if (before(at, list[i][0])) {
      const [a, b] = [list[i - 1], list[i]];
      return a[1] + ((at - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
    }
  return list[list.length - 1][1];
}

export const isPaired = (axis: Axis): boolean => !['trunk', 'cape', 'head'].includes(axis);

/** What a wrap leaves out of the body it lies on, by the bones the flesh hangs on. */
const ARM = /^(upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)/;
const LEAVES: Partial<Record<Axis, RegExp>> = {
  trunk: ARM,
  cape: /^(Head|lowerarm|hand|index|middle|ring|pinky|thumb)/,
  head: ARM,
  arm: /^thumb/,
};
const ONLY: Partial<Record<Axis, RegExp>> = {
  arm: /^(clavicle|upperarm|lowerarm|hand|index|middle|ring|pinky)/,
  thumb: /^thumb/,
  leg: /^(thigh|calf|foot|ball)/,
  foot: /^(foot|ball)/,
  head: /^(Head|neck)/,
};

const ROW = 0.008;
const ANGLES = 120;
/** Steps a round is measured in. */
const TURNS = 96;

export interface SurfaceOptions {
  taut: boolean;
  smooth: number;
  /**
   * Below this place (m) straight down from what bears it to what holds it off, as cloth hangs:
   * it never turns in again.
   */
  hang?: number;
}

/** A mesh as the rays of one limb see it: without the other limbs, at one build. */
export function limbTree(
  m: MeshData,
  rig: Rig,
  axis: Axis,
  side: Side,
  build: number,
): TriangleTree {
  const other = side === 'l' ? '_r' : '_l';
  const share = (t: number, test: (name: string) => boolean) => {
    let w = 0;
    for (let c = 0; c < 3; c++)
      for (let k = 0; k < 4; k++) {
        const v = m.index[t * 3 + c] * 4 + k;
        if (test(rig.names[m.joints[v]])) w += m.weights[v] / 3;
      }
    return w;
  };
  const paired = isPaired(axis);
  const kept = subMesh(m, (t) => {
    if (LEAVES[axis] && share(t, (n) => LEAVES[axis]!.test(n)) > 0.5) return false;
    if (paired && share(t, (n) => n.endsWith(other)) > 0.3) return false;
    return !ONLY[axis] || share(t, (n) => ONLY[axis]!.test(n)) > 0.45;
  });
  return new TriangleTree(positionsAt(kept, build), kept.index);
}

/** The wrapped surface of one limb at one build. */
export class Surface {
  readonly line: Line;
  private readonly t0: number;
  private readonly rows: number;
  private readonly radius: Float64Array;
  private readonly lengths = new Map<string, Float64Array>();

  constructor(
    rig: Rig,
    axis: Axis,
    side: Side,
    trees: readonly TriangleTree[],
    from: number,
    to: number,
    { taut, smooth, hang }: SurfaceOptions,
  ) {
    this.line = lineOf(rig, axis, side);
    const [a, b] = [Math.min(from, to), Math.max(from, to)];
    this.t0 = a - 3 * ROW;
    this.rows = Math.ceil((b - a) / ROW) + 7;
    // The arms leave the trunk through a plane at the shoulder joint.
    const shoulder = rig.restModelT[rig.index('upperarm_l') * 3];
    const pit = rig.restModelT[rig.index('upperarm_l') * 3 + 1] - 0.1;
    const raw = new Float64Array(this.rows * ANGLES);
    for (let r = 0; r < this.rows; r++) {
      const t = this.t0 + r * ROW;
      const o = this.middle(t);
      for (let i = 0; i < ANGLES; i++) {
        const d = this.direction(t, (i / ANGLES) * 2 * Math.PI);
        let far = 0;
        for (const tree of trees) {
          const hits = tree.ray(o, d, 0, this.line.reach);
          if (hits.length > 0) far = Math.max(far, hits[hits.length - 1].distance);
        }
        if (axis === 'trunk' && o[1] > pit && Math.abs(d[0]) > 1e-6) {
          const plane = shoulder / Math.abs(d[0]);
          const armhole = far === 0 && o[1] < pit + 0.13 && Math.abs(d[0]) > 0.7;
          far = armhole ? plane : Math.min(far, plane);
        }
        raw[r * ANGLES + i] = far;
      }
      if (taut) hull(raw.subarray(r * ANGLES, (r + 1) * ANGLES));
    }
    fillRows(raw, this.rows);
    this.radius = even(raw, this.rows, smooth / ROW);
    if (hang !== undefined)
      hangDown(this.radius, Math.max(1, Math.min(this.rows, Math.ceil((hang - this.t0) / ROW))));
  }

  /** The angle at a share of the way round from one angle to another, by length of surface. */
  angleAt(t: number, from: number, to: number, share: number): number {
    if (this.line.ball === HEAD_RADIUS || share <= 0 || share >= 1)
      return from + share * (to - from);
    const key = `${t.toFixed(5)}/${from.toFixed(5)}/${to.toFixed(5)}`;
    let sums = this.lengths.get(key);
    if (!sums) {
      sums = new Float64Array(TURNS + 1);
      let p = this.on(t, from);
      for (let i = 1; i <= TURNS; i++) {
        const q = this.on(t, from + (i / TURNS) * (to - from));
        sums[i] = sums[i - 1] + length(sub(q, p));
        p = q;
      }
      this.lengths.set(key, sums);
    }
    // Each half has half of the columns, so that front and back stay in the middle.
    const [a, b] = share < 0.5 ? [0, TURNS / 2] : [TURNS / 2, TURNS];
    const want = sums[a] + (share < 0.5 ? share : share - 0.5) * 2 * (sums[b] - sums[a]);
    let i = a;
    while (i < b - 1 && sums[i + 1] < want) i++;
    const f = (want - sums[i]) / (sums[i + 1] - sums[i] || 1);
    return from + ((i + Math.max(0, Math.min(1, f))) / TURNS) * (to - from);
  }

  /** The length along the limb of a place of the spec. */
  static lengthOf(line: Line, at: number): number {
    if (line.ball) return (at * Math.PI * line.ball) / 180;
    const k = Math.max(0, Math.min(line.t.length - 2, Math.floor(at)));
    return line.t[k] + (at - k) * (line.t[k + 1] - line.t[k]);
  }

  static line(rig: Rig, axis: Axis, side: Side): Line {
    return lineOf(rig, axis, side);
  }

  middle(t: number): P3 {
    const { t: ts, p } = this.line;
    if (this.line.ball) return p[0];
    let k = 0;
    while (k < ts.length - 2 && t > ts[k + 1]) k++;
    const s = (t - ts[k]) / (ts[k + 1] - ts[k]);
    return [0, 1, 2].map((c) => p[k][c] + s * (p[k + 1][c] - p[k][c])) as P3;
  }

  direction(t: number, angle: number): P3 {
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const { zero, quarter } = this.line;
    const flat = [0, 1, 2].map((k) => c * zero[k] + s * quarter[k]) as P3;
    if (!this.line.ball) return flat;
    const up = t / this.line.ball;
    return [flat[0] * Math.cos(up), Math.sin(up), flat[2] * Math.cos(up)];
  }

  radiusAt(t: number, angle: number): number {
    const r = Math.max(0, Math.min(this.rows - 1.001, (t - this.t0) / ROW));
    const turn = angle / (2 * Math.PI);
    const i = (turn - Math.floor(turn)) * ANGLES;
    const [r0, i0] = [Math.floor(r), Math.floor(i)];
    const [fr, fi] = [r - r0, i - i0];
    const v = (a: number, b: number) => this.radius[a * ANGLES + (b % ANGLES)];
    return (
      (1 - fr) * ((1 - fi) * v(r0, i0) + fi * v(r0, i0 + 1)) +
      fr * ((1 - fi) * v(r0 + 1, i0) + fi * v(r0 + 1, i0 + 1))
    );
  }

  on(t: number, angle: number): P3 {
    const [o, d, r] = [this.middle(t), this.direction(t, angle), this.radiusAt(t, angle)];
    return [o[0] + r * d[0], o[1] + r * d[1], o[2] + r * d[2]];
  }

  /** The way out of the surface at a place. */
  normal(t: number, angle: number): P3 {
    const [h, a] = [ROW, (4 * Math.PI) / 180];
    const u = sub(this.on(t + h, angle), this.on(t - h, angle));
    const v = sub(this.on(t, angle + a), this.on(t, angle - a));
    const n = unit(cross(u, v));
    const d = this.direction(t, angle);
    const out = n[0] * d[0] + n[1] * d[1] + n[2] * d[2];
    if (Math.abs(out) < 0.05) return d;
    return out < 0 ? [-n[0], -n[1], -n[2]] : n;
  }
}

/** Radii of the hull of a section, in place. */
function hull(r: Float64Array): void {
  const n = r.length;
  const pts = Array.from(r, (v, i) => {
    const a = (i / n) * 2 * Math.PI;
    return [v * Math.cos(a), v * Math.sin(a)] as const;
  });
  const sorted = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: readonly number[], a: readonly number[], b: readonly number[]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: typeof sorted) => {
    const out: (readonly [number, number])[] = [];
    for (const p of list) {
      while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], p) <= 1e-12)
        out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  const ring = [...half(sorted), ...half([...sorted].reverse())];
  if (ring.length < 3) return;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI;
    const [dx, dy] = [Math.cos(a), Math.sin(a)];
    let far = r[i];
    for (let k = 0; k < ring.length; k++) {
      const [p, q] = [ring[k], ring[(k + 1) % ring.length]];
      const [ex, ey] = [q[0] - p[0], q[1] - p[1]];
      const det = dx * ey - dy * ex;
      if (Math.abs(det) < 1e-12) continue;
      const s = (p[0] * ey - p[1] * ex) / det;
      const u = (p[0] * dy - p[1] * dx) / det;
      if (s > far && u >= -1e-9 && u <= 1 + 1e-9) far = s;
    }
    r[i] = far;
  }
}

/** The straight lines over each angle's radii in the lowest rings, never inward, in place. */
function hangDown(r: Float64Array, rows: number): void {
  for (let i = 0; i < ANGLES; i++) {
    const top: number[] = [];
    const v = (k: number) => r[k * ANGLES + i];
    for (let k = 0; k < rows; k++) {
      while (top.length > 1) {
        const [a, b] = [top[top.length - 2], top[top.length - 1]];
        if ((v(b) - v(a)) * (k - a) > (v(k) - v(a)) * (b - a)) break;
        top.pop();
      }
      top.push(k);
    }
    for (let j = 1; j < top.length; j++) {
      const [a, b] = [top[j - 1], top[j]];
      const [from, to] = [v(a), v(b)];
      for (let k = a + 1; k < b; k++) r[k * ANGLES + i] = from + ((k - a) / (b - a)) * (to - from);
    }
    for (let k = rows - 2; k >= 0; k--) r[k * ANGLES + i] = Math.max(v(k), v(k + 1));
  }
}

/** A ring past the mesh's end takes the nearest one that has any. */
function fillRows(r: Float64Array, rows: number): void {
  const empty = (k: number) => {
    let most = 0;
    for (let i = 0; i < ANGLES; i++) most = Math.max(most, r[k * ANGLES + i]);
    return most < 0.004;
  };
  const full = Array.from({ length: rows }, (_, k) => k).filter((k) => !empty(k));
  if (full.length === 0) throw new Error('garment: nothing to wrap here');
  for (let k = 0; k < rows; k++) {
    if (!empty(k)) continue;
    const near = full.reduce((a, b) => (Math.abs(b - k) < Math.abs(a - k) ? b : a));
    r.copyWithin(k * ANGLES, near * ANGLES, (near + 1) * ANGLES);
  }
}

/** Evens the radii out along the limb and a little round it, never below what lies under. */
function even(raw: Float64Array, rows: number, sigma: number): Float64Array {
  const blur = (from: Float64Array, s: number, round: number) => {
    const reach = Math.ceil(2.5 * s);
    const g = Array.from({ length: reach + 1 }, (_, k) => Math.exp(-(k * k) / (2 * s * s || 1)));
    const mid = new Float64Array(from.length);
    for (let r = 0; r < rows; r++)
      for (let i = 0; i < ANGLES; i++) {
        let [sum, w] = [0, 0];
        for (let k = -reach; k <= reach; k++) {
          const q = Math.max(0, Math.min(rows - 1, r + k));
          sum += g[Math.abs(k)] * from[q * ANGLES + i];
          w += g[Math.abs(k)];
        }
        mid[r * ANGLES + i] = sum / w;
      }
    const out = new Float64Array(from.length);
    for (let r = 0; r < rows; r++)
      for (let i = 0; i < ANGLES; i++) {
        let [sum, w] = [0, 0];
        for (let k = -round; k <= round; k++) {
          const c = 1 - Math.abs(k) / (round + 1);
          sum += c * mid[r * ANGLES + ((i + k + ANGLES) % ANGLES)];
          w += c;
        }
        out[r * ANGLES + i] = sum / w;
      }
    return out;
  };
  let r = blur(raw, Math.max(sigma, 0.01), 3);
  for (let round = 0; round < 3; round++) {
    r = r.map((v, i) => Math.max(v, raw[i]));
    r = blur(r, 0.8, 1);
  }
  return r;
}
