/**
 * Fur for any beast (P-056): the tufts that stand off its skin, sown evenly over a mesh and thinned
 * by a rule of the shape's, and the paint of the skin between them, which is fur as well.
 */
import { rng } from '@nickelm/wanderglobe/core';
import type { MeshData } from '../skinMesh';
import type { V3 } from '../vec';
import type { Spot } from '../troll/bake';
import type { Lock, LockLevel } from '../troll/hair';
import { cloud, noise } from '../troll/noise';
import { smooth } from '../troll/sdf';
import { unit } from '../troll/strand';

/** What grows at a place: how many of the tufts there stay (0 to 1), and what they are like. */
export interface Tuft {
  keep: number;
  /** Meters. */
  long: number;
  wide: number;
  /** Which way it lies along the skin, and how far it stands off it (0 flat, 1 upright). */
  lie: V3;
  lift: number;
  /** How strongly it hangs down. */
  hang?: number;
}

/** Tufts are cheap: short, of three sides. */
export const TUFT_LEVELS: readonly LockLevel[] = [
  { sides: 3, rings: 4, keep: 1, wide: 1 },
  { sides: 3, rings: 3, keep: 0.4, wide: 1.5 },
  { sides: 3, rings: 2, keep: 0.16, wide: 2.3 },
];

/** Sows tufts over a mesh, `apart` meters from each other where all of them stay. */
export function sow(
  m: MeshData,
  apart: number,
  key: string,
  at: (p: V3, n: V3) => Tuft | null,
): Lock[] {
  const r = rng(1983, `characters/${key}`);
  const count = m.index.length / 3;
  const corner = (t: number, k: number) => {
    const i = m.index[t * 3 + k] * 3;
    return [m.position[i], m.position[i + 1], m.position[i + 2]];
  };
  const area = new Float64Array(count + 1);
  for (let t = 0; t < count; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => corner(t, k));
    const [u, v] = [b, c].map((q) => q.map((x, k) => x - a[k]));
    area[t + 1] =
      area[t] +
      Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) /
        2;
  }
  const whole = area[count];
  const taken: number[][] = [];
  const locks: Lock[] = [];
  // Many throws, each kept where no other lies near: as even as fur is, and no rows.
  for (let i = 0; i < (whole / (apart * apart)) * 6; i++) {
    const want = r.nextFloat() * whole;
    let [lo, hi] = [0, count];
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (area[mid] <= want) lo = mid;
      else hi = mid;
    }
    let [u, v] = [r.nextFloat(), r.nextFloat()];
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    const [some, long, wide, turn, off] = [0, 1, 2, 3, 4].map(() => r.nextFloat());
    const [a, b, c] = [0, 1, 2].map((k) => corner(lo, k));
    const p = a.map((x, k) => x + u * (b[k] - x) + v * (c[k] - x)) as unknown as V3;
    const n = unit(
      [0, 1, 2].map((k) => {
        const of = (e: number) => m.normal[m.index[lo * 3 + e] * 3 + k];
        return of(0) * (1 - u - v) + of(1) * u + of(2) * v;
      }) as unknown as V3,
    );
    const tuft = at(p, n);
    if (!tuft || some > tuft.keep) continue;
    if (taken.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < apart)) continue;
    taken.push([...p]);
    // Along the skin, a little askew.
    const d = tuft.lie[0] * n[0] + tuft.lie[1] * n[1] + tuft.lie[2] * n[2];
    const along = unit([0, 1, 2].map((k) => tuft.lie[k] - d * n[k]) as unknown as V3);
    const side = [
      n[1] * along[2] - n[2] * along[1],
      n[2] * along[0] - n[0] * along[2],
      n[0] * along[1] - n[1] * along[0],
    ];
    const skew = 0.7 * (turn - 0.5);
    const start = [0, 1, 2].map((k) => along[k] + skew * side[k] + tuft.lift * n[k]);
    const hang = tuft.hang ?? 0.3;
    locks.push({
      root: p.map((x, k) => x - 0.012 * n[k]) as unknown as V3,
      start: start as unknown as V3,
      fall: along.map((x, k) => 0.5 * x - (k === 1 ? hang : 0)) as unknown as V3,
      length: tuft.long * (0.75 + 0.5 * long),
      wide: tuft.wide * (0.8 + 0.4 * wide),
      off: 0.006 + 0.012 * off,
    });
  }
  return locks;
}

/**
 * Fur as paint, 0 to 1 twice: tufts that lie over each other like shingles, and the hairs in them.
 * `along` runs the way the fur lies, `a` and `b` across it (m).
 */
export function shingles(along: number, a: number, b: number, seed: number, step = 0.062) {
  const jag = noise(a * 34, b * 34, along * 4, seed);
  const slow = noise(a * 7, b * 7, along * 5, seed + 1);
  const t = (((along / step + 1.5 * jag + 1.2 * slow) % 1) + 1) % 1;
  // Up from the root to the tip, and over its edge into the shade it throws on the next.
  const tuft = t < 0.86 ? smooth(-0.1, 0.86, t) : 1 - smooth(0.86, 1, t);
  const hair = cloud(a * 95, b * 95, along * 9, seed + 2, 2);
  return { tuft, hair, clump: slow };
}

/** The locks' own strip: fine hairs from a dark root to a light tip. */
export const lockPaint = (u: number, v: number): Spot => {
  const line = cloud(u * 75, v * 1.8, 0, 401, 2);
  const lock = cloud(u * 10, v * 0.9, 0, 411, 2);
  return {
    tone: 0.36 + 0.34 * (line - 0.5) + 0.2 * (lock - 0.5) + 0.2 * smooth(0, 0.85, v),
    // The guard hairs' ends are bleached.
    g: 0.34 * smooth(0.55, 1, v),
    b: 0,
    height: 0.004 * line + 0.005 * lock,
  };
};
