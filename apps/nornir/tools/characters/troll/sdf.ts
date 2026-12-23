/**
 * Shapes as signed distances, and their surface as a mesh (P-051): how a body of our own is
 * modeled in code. A figure is a list of forms, soft-joined in order; each says which bones carry
 * it. `surfaceOf` walks a grid (surface nets) near the surface only.
 */
import type { V3 } from '../vec';

/** A field: negative inside, in meters, exact enough near the surface. */
export type Field = (x: number, y: number, z: number) => number;

/** A share of each named bone at a point. */
export type Carry = (x: number, y: number, z: number) => readonly (readonly [string, number])[];

export interface Form {
  /** What it is, for paint and weights: `arm`, `nose`. */
  name: string;
  at: Field;
  /** How softly it joins what came before (m); below 0 it is cut out of it. */
  join: number;
  carry: Carry;
  /** Where only one side's points hang on it: 1 the left, −1 the right. */
  side?: number;
}

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** The union of two distances with a fillet of about `k`. */
export function join(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * h * k * (1 / 6);
}
const cut = (a: number, b: number, k: number): number => -join(-a, b, k);

/** A cone with round ends: a limb from `a` to `b`. */
export function limb(a: V3, ra: number, b: V3, rb: number): Field {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  const rr = ra - rb;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  return (x, y, z) => {
    const [px, py, pz] = [x - a[0], y - a[1], z - a[2]];
    const s = px * d[0] + py * d[1] + pz * d[2];
    const w = s - l2;
    const qx = px * l2 - d[0] * s;
    const qy = py * l2 - d[1] * s;
    const qz = pz * l2 - d[2] * s;
    const x2 = qx * qx + qy * qy + qz * qz;
    const y2 = s * s * l2;
    const z2 = w * w * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(w) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb;
    if (Math.sign(s) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra;
    return (Math.sqrt(x2 * a2 * il2) + s * rr) * il2 - ra;
  };
}

/** An ellipsoid, turned by `turn` (its axes as rows) if given. */
export function egg(c: V3, r: V3, turn?: readonly [V3, V3, V3]): Field {
  return (x, y, z) => {
    let [px, py, pz] = [x - c[0], y - c[1], z - c[2]];
    if (turn) {
      const q = turn.map((t) => t[0] * px + t[1] * py + t[2] * pz);
      [px, py, pz] = q;
    }
    const k0 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
    const k1 = Math.hypot(px / (r[0] * r[0]), py / (r[1] * r[1]), pz / (r[2] * r[2]));
    return k1 < 1e-9 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
  };
}

/** A chain of limbs through points of given radii, joined hard: a nose, a tail. */
export function chain(points: readonly (readonly [number, number, number, number])[]): Field {
  const parts = points
    .slice(1)
    .map((b, i) =>
      limb([points[i][0], points[i][1], points[i][2]], points[i][3], [b[0], b[1], b[2]], b[3]),
    );
  return (x, y, z) => parts.reduce((d, f) => Math.min(d, f(x, y, z)), Infinity);
}

/** Points through which a chain runs smoothly (Catmull-Rom), `n` between each two. */
export function rope(
  points: readonly (readonly [number, number, number, number])[],
  n: number,
): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  const at = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))];
  for (let i = 0; i < points.length - 1; i++)
    for (let s = 0; s < n; s++) {
      const t = s / n;
      out.push(
        [0, 1, 2, 3].map((k) => {
          const [a, b, c, d] = [at(i - 1)[k], at(i)[k], at(i + 1)[k], at(i + 2)[k]];
          return (
            0.5 *
            (2 * b +
              (c - a) * t +
              (2 * a - 5 * b + 4 * c - d) * t * t +
              (3 * b - a - 3 * c + d) * t ** 3)
          );
        }) as [number, number, number, number],
      );
    }
  out.push([...at(points.length - 1)]);
  return out;
}

/** All forms as one field. */
export const figure =
  (forms: readonly Form[]): Field =>
  (x, y, z) => {
    let d = Infinity;
    for (const f of forms) {
      // Nothing there yet to cut out of.
      if (d === Infinity && f.join < 0) continue;
      const v = f.at(x, y, z);
      if (d === Infinity) d = v;
      else if (f.join < 0) d = cut(d, v, -f.join);
      else if (v < d + f.join) d = join(d, v, f.join);
    }
    return d;
  };

/** The forms that matter within `reach` of a point, in their order. */
export function near(forms: readonly Form[], p: V3, reach: number): Form[] {
  const v = forms.map((f) => f.at(p[0], p[1], p[2]));
  const least = forms.reduce((d, f, i) => (f.join < 0 ? d : Math.min(d, v[i])), Infinity);
  // Eggs are no exact distances, so with room to spare.
  return forms.filter((f, i) => v[i] < (f.join < 0 ? 0 : least) + 3 * reach + Math.abs(f.join));
}

const E = 5e-4;
export function gradient(
  f: Field,
  x: number,
  y: number,
  z: number,
  e = E,
): [number, number, number] {
  const g = [
    f(x + e, y, z) - f(x - e, y, z),
    f(x, y + e, z) - f(x, y - e, z),
    f(x, y, z + e) - f(x, y, z - e),
  ];
  const l = Math.hypot(g[0], g[1], g[2]) || 1;
  return [g[0] / l, g[1] / l, g[2] / l];
}

/** Onto the surface along the gradient. */
export function settle(f: Field, p: V3, steps = 4): [number, number, number] {
  let [x, y, z] = p;
  for (let i = 0; i < steps; i++) {
    const d = f(x, y, z);
    if (Math.abs(d) < 1e-5) break;
    const g = gradient(f, x, y, z);
    x -= d * g[0];
    y -= d * g[1];
    z -= d * g[2];
  }
  return [x, y, z];
}

export interface Surface {
  position: number[];
  index: number[];
}

/** The surface within a box, on cells of `h` meters. */
export function surfaceOf(forms: readonly Form[], min: V3, max: V3, h: number): Surface {
  const B = 8;
  const n = [0, 1, 2].map((k) => Math.ceil((max[k] - min[k]) / h / B) * B);
  const at = (i: number, k: number) => min[k] + i * h;
  const half = (B * h * Math.sqrt(3)) / 2;
  const values = new Map<number, Float32Array>();
  const blocks: [number, number, number][] = [];
  const [bx, by, bz] = n.map((v) => v / B);
  const S = B + 1;
  for (let k = 0; k < bz; k++)
    for (let j = 0; j < by; j++)
      for (let i = 0; i < bx; i++) {
        const c = [i, j, k].map((v, a) => at(v * B, a) + (B * h) / 2);
        const f = figure(near(forms, [c[0], c[1], c[2]], half));
        if (Math.abs(f(c[0], c[1], c[2])) > half * 1.6 + 0.02) continue;
        const v = new Float32Array(S ** 3);
        for (let c2 = 0, o = 0; c2 < S; c2++)
          for (let b = 0; b < S; b++)
            for (let a = 0; a < S; a++, o++)
              v[o] = f(at(i * B + a, 0), at(j * B + b, 1), at(k * B + c2, 2));
        values.set((k * by + j) * bx + i, v);
        blocks.push([i, j, k]);
      }
  const position: number[] = [];
  const index: number[] = [];
  const cells = new Map<number, number>();
  const id = (x: number, y: number, z: number) => (z * n[1] + y) * n[0] + x;
  for (const [i, j, k] of blocks) {
    const v = values.get((k * by + j) * bx + i)!;
    for (let c = 0; c < B; c++)
      for (let b = 0; b < B; b++)
        for (let a = 0; a < B; a++) {
          const o = (c * S + b) * S + a;
          const q = [0, 1, S, S + 1, S * S, S * S + 1, S * S + S, S * S + S + 1].map(
            (d) => v[o + d],
          );
          const inside = q.filter((d) => d < 0).length;
          if (inside === 0 || inside === 8) continue;
          const sum = [0, 0, 0, 0];
          for (let e = 0; e < 8; e++)
            for (let axis = 0; axis < 3; axis++) {
              const w = e | (1 << axis);
              if (w === e || q[e] < 0 === q[w] < 0) continue;
              const t = q[e] / (q[e] - q[w]);
              for (let m = 0; m < 3; m++) sum[m] += ((e >> m) & 1) + (m === axis ? t : 0);
              sum[3]++;
            }
          cells.set(id(i * B + a, j * B + b, k * B + c), position.length / 3);
          position.push(
            at(i * B + a + sum[0] / sum[3], 0),
            at(j * B + b + sum[1] / sum[3], 1),
            at(k * B + c + sum[2] / sum[3], 2),
          );
        }
  }
  for (const [i, j, k] of blocks) {
    const v = values.get((k * by + j) * bx + i)!;
    for (let c = 0; c < B; c++)
      for (let b = 0; b < B; b++)
        for (let a = 0; a < B; a++) {
          const o = (c * S + b) * S + a;
          const here = [i * B + a, j * B + b, k * B + c];
          for (let axis = 0; axis < 3; axis++) {
            const next = v[o + [1, S, S * S][axis]];
            if (v[o] < 0 === next < 0) continue;
            const [u, w] = [(axis + 1) % 3, (axis + 2) % 3];
            const cell = (du: number, dw: number) => {
              const p = [...here];
              p[u] -= du;
              p[w] -= dw;
              return cells.get(id(p[0], p[1], p[2]));
            };
            const quad = [cell(1, 1), cell(0, 1), cell(0, 0), cell(1, 0)];
            if (quad.some((x) => x === undefined)) continue;
            const [p, q, r, s] = quad as number[];
            if (v[o] < 0) index.push(p, q, r, p, r, s);
            else index.push(p, r, q, p, s, r);
          }
        }
  }
  return { position, index };
}

/**
 * The bones of a point: the forms near its surface share it, the nearer the more, over about
 * `blend` meters. The four strongest, summing to one.
 */
export function carried(
  forms: readonly Form[],
  p: V3,
  blend: number,
  index: (bone: string) => number,
): { joints: number[]; weights: number[] } {
  const live = forms.filter((f) => f.join >= 0 && !(f.side && f.side * p[0] < 0));
  const d = live.map((f) => f.at(p[0], p[1], p[2]));
  const least = Math.min(...d);
  const sum = new Map<string, number>();
  live.forEach((f, i) => {
    const w = Math.exp(-(d[i] - least) / blend);
    if (w < 0.004) return;
    for (const [bone, share] of f.carry(p[0], p[1], p[2]))
      sum.set(bone, (sum.get(bone) ?? 0) + w * share);
  });
  const top = [...sum]
    .map(([b, w]) => [index(b), w] as const)
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, 4);
  const total = top.reduce((s, [, w]) => s + w, 0);
  while (top.length < 4) top.push([0, 0]);
  return { joints: top.map((t) => t[0]), weights: top.map((t) => t[1] / total) };
}
