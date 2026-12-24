/**
 * Fur for any beast (P-056): the tufts that stand off its skin, sown evenly over a mesh and thinned
 * by a rule of the shape's, and the paint of the skin between them, which is fur as well.
 */
import { rng } from '@nickelm/wanderglobe/core';
import type { MeshData } from '../skinMesh';
import { cross, dot } from '../vec';
import type { V3 } from '../vec';
import type { Spot } from '../troll/bake';
import { noise } from '../troll/noise';
import { clamp01 } from '../troll/sdf';
import { unit } from '../troll/strand';
import { tuftAt, TUFTS } from './locks';
import type { Card, Strip } from './locks';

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
  /** How far it lies pressed to the skin, 0 to 1. */
  flat?: number;
  /** One of the short, dark tufts of the limbs and the head. */
  short?: boolean;
  /** Out of a strip of the shape's own. */
  strip?: Strip | undefined;
  /** There at every level. */
  stays?: boolean;
}

/** Sows tufts over a mesh, `apart` meters from each other where all of them stay. */
export function sow(
  m: MeshData,
  apart: number,
  key: string,
  at: (p: V3, n: V3) => Tuft | null,
): Card[] {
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
  const locks: Card[] = [];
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
    const [some, long, wide, turn, off, roll] = [0, 1, 2, 3, 4, 5].map(() => r.nextFloat());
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
      length: tuft.long * (0.7 + 0.6 * long),
      wide: tuft.wide * (0.75 + 0.5 * wide),
      off: 0.005 + 0.016 * off * (1 - (tuft.flat ?? 0)),
      skin: n,
      short: tuft.short ?? false,
      strip: tuft.strip,
      ...(tuft.stays ? { stays: true } : {}),
      roll: 1.1 * (roll - 0.5) * (1 - (tuft.flat ?? 0)),
    });
  }
  return locks;
}

/**
 * Fur as paint: noise combed along the way the fur lies (`flow`, a unit vector on the skin), so
 * that it runs in hairs and in the locks they gather to. 0 to 1 each, about 0.5.
 */
export function comb(p: V3, flow: V3, seed: number, fine = 1): { hair: number; lock: number } {
  const run = (f: number, step: number, s: number, count: number) => {
    let sum = 0;
    for (let i = 0; i < count; i++) {
      const k = (i - (count - 1) / 2) * step;
      sum += noise((p[0] + k * flow[0]) * f, (p[1] + k * flow[1]) * f, (p[2] + k * flow[2]) * f, s);
    }
    return clamp01(0.5 + 3.4 * (sum / count - 0.5));
  };
  return {
    // No finer than two texels of the body's paint: finer ones would come out as grain.
    hair: run(84 * fine, 0.012 / fine, seed, 11),
    lock: run(38 * fine, 0.026 / fine, seed + 1, 8),
  };
}

/** Tufts painted on the skin itself, in the manner of the cards that lie over it (`locks.ts`). */
export interface Ground {
  /**
   * What is at a point whose fur lies along `flow`: the tuft with its end nearest lies on top.
   * `size` 1 is as large as a card. Null in a gap.
   */
  at(p: V3, n: V3, flow: V3, size: number): Spot | null;
}

const PLOT = 0.24;
/** Half its width and its length, as the largest cards (m). */
const HALF = 0.075;
const LONG = 0.24;

export function groundOf(meshes: readonly MeshData[]): Ground {
  const seeds = meshes.flatMap((m, i) =>
    sow(m, 0.05, `beast/ground/${i}`, () => ({
      keep: 1,
      long: 1,
      wide: 1,
      lie: [0.3, -1, 0.2],
      lift: 0,
    })),
  );
  const r = rng(1983, 'characters/beast/ground');
  const plots = new Map<string, { at: V3; n: V3; design: number; turn: number }[]>();
  const plot = (p: V3, d: V3) => p.map((x, k) => Math.floor(x / PLOT) + d[k]).join();
  for (const s of seeds) {
    const seed = {
      at: s.root,
      n: s.skin!,
      design: Math.floor(r.nextFloat() * TUFTS.shaggy),
      turn: 0.6 * (r.nextFloat() - 0.5),
    };
    for (let i = 0; i < 27; i++) {
      const key = plot(s.root, [(i % 3) - 1, (Math.floor(i / 3) % 3) - 1, Math.floor(i / 9) - 1]);
      plots.set(key, [...(plots.get(key) ?? []), seed]);
    }
  }
  return {
    at(p, n, flow, size) {
      const side = cross(n, flow);
      let top = -1;
      let best: Spot | null = null;
      for (const s of plots.get(plot(p, [0, 0, 0])) ?? []) {
        if (dot(s.n, n) < 0.3) continue;
        const d: V3 = [p[0] - s.at[0], p[1] - s.at[1], p[2] - s.at[2]];
        const [x, y] = [dot(d, side), dot(d, flow)];
        const v = (y + s.turn * x) / (LONG * size);
        const u = 0.5 + (x - s.turn * y) / (2 * HALF * size);
        if (v <= top || v > 1 || u < 0 || u > 1) continue;
        const spot = tuftAt(s.design, u, v);
        if (spot.there) [top, best] = [v, spot];
      }
      return best;
    },
  };
}
