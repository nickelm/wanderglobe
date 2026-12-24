/**
 * Paint for modeled surfaces (P-051): every texel of an atlas asks the shape itself where it
 * lies, how it is turned and how deep it sits, and a painter what is there. Writes the mask and
 * the surface image as `manifest.ts` describes them.
 */
import type { MeshData } from '../skinMesh';
import type { V3 } from '../vec';
import { clamp01, figure, gradient, near, settle } from './sdf';
import type { Form } from './sdf';

/** What is at a point: the painter's value (0.5 as dyed), the dye's corner, the relief (m). */
export interface Spot {
  tone: number;
  /** Green and blue of the mask: 0, 0 primary; 1, 0 secondary; 1, 1 accent. */
  g: number;
  b: number;
  height: number;
  /** The least light that reaches it, where what closes it in moves away (1: all). */
  light?: number;
}
/** `share` gives how much of a point belongs to the forms of a name. */
export type Painter = (p: V3, n: V3, share: (name: string) => number) => Spot;

export interface Images {
  size: number;
  mask: Uint8Array;
  surface: Uint8Array;
  used: Uint8Array;
  /** The mask's alpha, where a set has things cut out of their cards (`manifest.ts`). */
  alpha?: Uint8Array;
}

export const blank = (size: number): Images => ({
  size,
  mask: new Uint8Array(size * size * 3),
  surface: new Uint8Array(size * size * 3),
  used: new Uint8Array(size * size),
});

const byte = (v: number) => Math.round(255 * clamp01(v));

export function put(
  out: Images,
  x: number,
  y: number,
  s: Spot,
  nx: number,
  ny: number,
  ao: number,
) {
  const o = (y * out.size + x) * 3;
  out.mask.set([byte(s.tone), byte(s.g), byte(s.b)], o);
  out.surface.set([byte(0.5 + 0.5 * nx), byte(0.5 + 0.5 * ny), byte(ao)], o);
  out.used[y * out.size + x] = 1;
}

/** How far the names' shares blend into each other (m). */
const SOFT = 0.02;
/** The relief is a little more than it is, as a painter would have it. */
const RELIEF = 1.5;

export function bakeSheet(out: Images, m: MeshData, forms: readonly Form[], paint: Painter): void {
  const { size } = out;
  const d3 = (a: readonly number[], b: readonly number[]) =>
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  for (let t = 0; t < m.index.length; t += 3) {
    const v = [m.index[t], m.index[t + 1], m.index[t + 2]];
    const P = v.map((i) => m.position.subarray(i * 3, i * 3 + 3));
    const N = v.map((i) => m.normal.subarray(i * 3, i * 3 + 3));
    const U = v.map((i) => [m.uv[i * 2] * size - 0.5, m.uv[i * 2 + 1] * size - 0.5]);
    const mid = [0, 1, 2].map((k) => (P[0][k] + P[1][k] + P[2][k]) / 3) as unknown as V3;
    const reach = Math.max(
      ...P.map((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1], p[2] - mid[2])),
    );
    const own = near(forms, mid, reach + 0.03);
    const field = figure(own);
    const solid = own.filter((f) => f.join >= 0);
    const share = (p: V3) => {
      const d = solid.map((f) => f.at(p[0], p[1], p[2]));
      const least = Math.min(...d);
      const w = d.map((x) => Math.exp(-(x - least) / SOFT));
      const sum = w.reduce((s, x) => s + x, 0);
      return (name: string) => solid.reduce((s, f, i) => (f.name === name ? s + w[i] : s), 0) / sum;
    };
    // The way the image runs over the surface.
    const [e1, e2] = [1, 2].map((k) => [0, 1, 2].map((c) => P[k][c] - P[0][c]));
    const [u1, u2] = [1, 2].map((k) => [U[k][0] - U[0][0], U[k][1] - U[0][1]]);
    const det = u1[0] * u2[1] - u2[0] * u1[1];
    if (Math.abs(det) < 1e-9) continue;
    const T0 = [0, 1, 2].map((c) => (e1[c] * u2[1] - e2[c] * u1[1]) / det);
    const B0 = [0, 1, 2].map((c) => -(e2[c] * u1[0] - e1[c] * u2[0]) / det);
    const [x0, x1] = [Math.min(...U.map((u) => u[0])), Math.max(...U.map((u) => u[0]))];
    const [y0, y1] = [Math.min(...U.map((u) => u[1])), Math.max(...U.map((u) => u[1]))];
    for (let y = Math.max(0, Math.floor(y0 - 1)); y <= Math.min(size - 1, Math.ceil(y1 + 1)); y++)
      for (
        let x = Math.max(0, Math.floor(x0 - 1));
        x <= Math.min(size - 1, Math.ceil(x1 + 1));
        x++
      ) {
        const [dx, dy] = [x - U[0][0], y - U[0][1]];
        let b = (dx * u2[1] - u2[0] * dy) / det;
        let c = (u1[0] * dy - dx * u1[1]) / det;
        // A texel past the edge belongs to it only if no triangle owns it.
        const edge = Math.min(b, c, 1 - b - c);
        if (edge < -1e-6) {
          if (out.used[y * size + x]) continue;
          const far = edge * Math.sqrt(Math.abs(det));
          if (far < -1.5) continue;
          b = clamp01(b);
          c = clamp01(c);
          if (b + c > 1) [b, c] = [b / (b + c), c / (b + c)];
        }
        const a = 1 - b - c;
        const at = [0, 1, 2].map((k) => a * P[0][k] + b * P[1][k] + c * P[2][k]) as unknown as V3;
        const n0 = [0, 1, 2].map((k) => a * N[0][k] + b * N[1][k] + c * N[2][k]);
        const nl = Math.hypot(...n0) || 1;
        const n = n0.map((k) => k / nl);
        const p = settle(field, at, 2);
        const g = gradient(field, p[0], p[1], p[2], 1.5e-3);
        const of = share(p);
        // Four corners of the texel: their mean is the paint, their differences the relief's slope.
        const s4 = [0, 1, 2, 3].map((i) => {
          const [e, f] = [i & 1 ? 0.5 : -0.5, i & 2 ? 0.5 : -0.5];
          return paint([0, 1, 2].map((k) => p[k] + e * T0[k] + f * B0[k]) as unknown as V3, g, of);
        });
        const mean = (k: 'tone' | 'g' | 'b' | 'height') =>
          (s4[0][k] + s4[1][k] + s4[2][k] + s4[3][k]) / 4;
        const spot: Spot = { tone: mean('tone'), g: mean('g'), b: mean('b'), height: 0 };
        const du = (s4[1].height + s4[3].height - s4[0].height - s4[2].height) / 2 / d3(T0, T0);
        const dv = (s4[2].height + s4[3].height - s4[0].height - s4[1].height) / 2 / d3(B0, B0);
        const slope = [0, 1, 2].map((k) => RELIEF * (du * T0[k] + dv * B0[k]));
        const along = d3(slope, g);
        const r = [0, 1, 2].map((k) => g[k] - (slope[k] - along * g[k]));
        // In the frame the shader makes of the drawn normal and the image's directions.
        const flat = (w: number[]) => {
          const s = d3(w, n);
          const q = w.map((k, i) => k - s * n[i]);
          const l = Math.hypot(...q) || 1;
          return q.map((k) => k / l);
        };
        const [T, B] = [flat(T0), flat(B0)];
        const [rx, ry] = [d3(r, T), d3(r, B)];
        const l = Math.hypot(rx, ry, Math.max(0.15, d3(r, n)));
        // How closed in it is: the free way out along the normal, near to far.
        let dark = 0;
        for (let i = 1, w = 1; i <= 5; i++, w *= 0.75) {
          const far = 0.012 * i * i;
          const free = figureAt(forms, own, field, p, g, far);
          dark += w * Math.max(0, 1 - free / far);
        }
        const ao = Math.max(s4[0].light ?? 0, clamp01(1 - 0.3 * dark));
        put(out, x, y, { ...spot, tone: spot.tone * (0.62 + 0.38 * ao) }, rx / l, ry / l, ao);
      }
  }
}

/** The field at a distance out: the near forms alone while that is within their reach. */
function figureAt(
  forms: readonly Form[],
  own: readonly Form[],
  field: (x: number, y: number, z: number) => number,
  p: V3,
  g: V3,
  far: number,
) {
  const q = [0, 1, 2].map((k) => p[k] + far * g[k]);
  return far < 0.06 || own.length === forms.length
    ? field(q[0], q[1], q[2])
    : figure(forms)(q[0], q[1], q[2]);
}

/** Paint runs a few texels past the charts, so that no level of the image shows the ground. */
export function bleed(out: Images, rings = 6): void {
  const { size, used } = out;
  let edge: number[] = [];
  for (let i = 0; i < used.length; i++) if (used[i]) edge.push(i);
  for (let r = 0; r < rings; r++) {
    const next: number[] = [];
    for (const i of edge) {
      const [x, y] = [i % size, (i / size) | 0];
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const [a, b] = [x + dx, y + dy];
        if (a < 0 || b < 0 || a >= size || b >= size) continue;
        const o = b * size + a;
        if (used[o]) continue;
        used[o] = 1;
        for (let k = 0; k < 3; k++) {
          out.mask[o * 3 + k] = out.mask[i * 3 + k];
          out.surface[o * 3 + k] = out.surface[i * 3 + k];
        }
        next.push(o);
      }
    }
    edge = next;
  }
}
