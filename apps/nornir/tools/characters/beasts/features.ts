/** What every beast's head has (P-056): eyes, teeth, and tufts put at a place by hand. */
import type { MeshData } from '../skinMesh';
import { figure } from '../troll/sdf';
import type { Form } from '../troll/sdf';
import type { Stand } from '../troll/stand';
import { Growth, unit } from '../troll/strand';
import { cross } from '../vec';
import type { V3 } from '../vec';
import { EYE_PATCH, TOOTH_PATCH } from './make';

/** Forms that a tuft lies over; the small ones of the face it would only stumble on. */
export const FACE = new Set(['mouth', 'nostril', 'earCup', 'socket', 'lid', 'sole']);

/** From a place inside out to the skin along a ray, and a little under it. */
export function outTo(forms: readonly Form[], from: V3, to: V3): V3 {
  const d = unit(to);
  let [lo, hi] = [0, 0.6];
  const inside = (t: number) =>
    forms.some(
      (f) => f.join >= 0 && f.at(from[0] + t * d[0], from[1] + t * d[1], from[2] + t * d[2]) < 0,
    );
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    if (inside(mid)) lo = mid;
    else hi = mid;
  }
  return [0, 1, 2].map((k) => from[k] + (lo - 0.014) * d[k]) as unknown as V3;
}

/** One tooth: a cone from the gum. */
export interface Tooth {
  at: V3;
  /** −1 hangs from the upper jaw, 1 stands on the lower. */
  way: number;
  long: number;
  thick: number;
  /** How far its tip is bent back (m). */
  back?: number;
}

/** How deep a tooth's base sits in the gum (m). */
const GUM = 0.006;

/**
 * Roots teeth in the head as it is: from a place between the lips up or down into the flesh there.
 * `at` is that place; one that finds no flesh would hang in the air, and is a mistake.
 */
export function rooted(head: readonly Form[], teeth: readonly Tooth[]): Tooth[] {
  const flesh = figure(head);
  return teeth.map((t) => {
    const [x, y, z] = t.at;
    for (let d = 0; d < 0.05; d += 0.001) {
      const to = y - t.way * d;
      // `teethOf` begins each a gum's depth under `at`.
      if (flesh(x, to, z) < -GUM) return { ...t, at: [x, to + t.way * GUM, z] };
    }
    throw new Error(`no gum for a tooth at ${t.at.map((v) => v.toFixed(3)).join(', ')}`);
  });
}

export function teethOf(
  s: Stand,
  head: readonly Form[],
  teeth: readonly Tooth[],
  level: number,
): MeshData {
  const g = new Growth(
    s,
    head.filter((f) => f.name === 'head'),
  );
  for (const { at, way, long, thick, back = 0 } of teeth) {
    const n = level === 0 && long > 0.02 ? 3 : 2;
    g.tube(
      Array.from({ length: n }, (_, i) => {
        const t = i / (n - 1);
        const r = t === 1 ? 0 : thick * (1 - 0.35 * t);
        return {
          at: [at[0], at[1] + way * (long * t - GUM), at[2] - back * t * t] as V3,
          wide: r,
          thick: r,
        };
      }),
      [0, 0, 1],
      level === 0 ? 5 : 3,
      TOOTH_PATCH,
    );
  }
  return g.mesh();
}

/** The front of two balls, painted by the way they look: `look` is the left one's way. */
export function eyesOf(
  s: Stand,
  m: { eye: V3; eyeRadius: number },
  look: V3,
  level: number,
): MeshData {
  const [rings, sides] = [
    [5, 14],
    [3, 8],
    [1, 5],
  ][level];
  const bone = s.rig.index('Head');
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (const x of [1, -1]) {
    const way = unit([look[0] * x, look[1], look[2]]);
    const u = unit(cross([0, 1, 0], way));
    const v = cross(way, u);
    const first = position.length / 3;
    for (let i = 0; i <= rings; i++) {
      const a = (i / rings) * 1.5;
      for (let j = 0; j < (i === 0 ? 1 : sides); j++) {
        const b = (j / sides) * 2 * Math.PI;
        const [p, q, r] = [Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), Math.cos(a)];
        const d = [0, 1, 2].map((k) => p * u[k] + q * v[k] + r * way[k]);
        const c = [x * m.eye[0], m.eye[1], m.eye[2]];
        position.push(...d.map((w, k) => c[k] + m.eyeRadius * w));
        normal.push(...d);
        const [mx, my] = [(EYE_PATCH[0] + EYE_PATCH[2]) / 2, (EYE_PATCH[1] + EYE_PATCH[3]) / 2];
        const e = (EYE_PATCH[2] - EYE_PATCH[0]) / 2;
        uv.push(mx + e * (a / 1.5) * Math.cos(b), my - e * (a / 1.5) * Math.sin(b));
      }
    }
    const at = (i: number, j: number) => first + (i === 0 ? 0 : 1 + (i - 1) * sides + (j % sides));
    for (let i = 0; i < rings; i++)
      for (let j = 0; j < sides; j++) {
        if (i > 0) index.push(at(i, j), at(i + 1, j), at(i, j + 1));
        index.push(at(i, j + 1), at(i + 1, j), at(i + 1, j + 1));
      }
  }
  const n = position.length / 3;
  return {
    position: Float32Array.from(position),
    normal: Float32Array.from(normal),
    uv: Float32Array.from(uv),
    joints: Uint8Array.from({ length: n * 4 }, (_, i) => (i % 4 === 0 ? bone : 0)),
    weights: Float32Array.from({ length: n * 4 }, (_, i) => (i % 4 === 0 ? 1 : 0)),
    index: Uint32Array.from(index),
  };
}
