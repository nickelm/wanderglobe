/**
 * The commons (P-065): the ground between a settlement's plots and streets, which its animals keep
 * as pasture. It is what a closing of the built ground adds: every gap narrower than `COMMONS.gap`
 * across, and nothing outside the settlement's own outline. Without it the natural ground (moor,
 * forest floor) would show through between the gardens.
 *
 * Inside a standing wall two more kinds of ground are kept as pasture (WP-2.257): a strip along the
 * wall, clear so that its defenders reach it, and ground too steep for the woods, whose floor
 * would lie bare there.
 */
import { pointInPoly, segDist } from '../geom';
import type { Poly } from '../geom';
import { patchHeight, patchWater } from './groundPatch';
import type { GroundPatch } from './types';
import type { Street } from '../types';

/** The lattice (m), the widest gap closed (m), and the steepest ground kept as pasture. */
export const COMMONS = {
  cell: 8,
  gap: 88,
  steep: 0.7,
  /** Along a wall's inside, and the ground `before` it (m); where trees give way (m/m, over `span` m), and the steepest there. */
  wall: { along: 40, before: 36, woods: 0.45, span: 24, steep: 1.1 },
} as const;

function boundsOf(p: Poly): [number, number, number, number] {
  const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 1 < p.length; i += 2) {
    b[0] = Math.min(b[0], p[i]!);
    b[1] = Math.min(b[1], p[i + 1]!);
    b[2] = Math.max(b[2], p[i]!);
    b[3] = Math.max(b[3], p[i + 1]!);
  }
  return b;
}

/**
 * The commons as rows of cells, x0, y0, x1, y1 (m) each: the `pasture`, and the `ends` it runs whole
 * up to, the water between its parts and the ground before a standing wall.
 */
export function commonsOf(
  blocks: readonly { polygon: Poly }[],
  streets: readonly Pick<Street, 'points'>[],
  halfWidth: (street: number) => number,
  patch: GroundPatch,
  wall: Poly | null = null,
): { pasture: number[]; ends: number[] } {
  const c = COMMONS.cell;
  const r = Math.round(COMMONS.gap / 2 / c);
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const boxes = blocks.map((p) => boundsOf(p.polygon));
  for (const b of wall ? [...boxes, boundsOf(wall)] : boxes) {
    x0 = Math.min(x0, b[0]);
    y0 = Math.min(y0, b[1]);
    x1 = Math.max(x1, b[2]);
    y1 = Math.max(y1, b[3]);
  }
  if (!(x1 > x0)) return { pasture: [], ends: [] };
  const i0 = Math.floor(x0 / c) - r - 1;
  const j0 = Math.floor(y0 / c) - r - 1;
  const nx = Math.ceil(x1 / c) + r + 2 - i0;
  const ny = Math.ceil(y1 / c) + r + 2 - j0;
  const built = new Uint8Array(nx * ny);
  const mid = (i: number, j: number) => [(i0 + i + 0.5) * c, (j0 + j + 0.5) * c] as const;
  /** Marks the cells of a box whose middle passes a test. */
  const mark = (
    box: readonly number[],
    test: (x: number, y: number) => boolean,
    on: Uint8Array = built,
  ): void => {
    for (let j = Math.floor(box[1]! / c) - j0; j <= Math.floor(box[3]! / c) - j0; j++)
      for (let i = Math.floor(box[0]! / c) - i0; i <= Math.floor(box[2]! / c) - i0; i++) {
        if (i < 0 || j < 0 || i >= nx || j >= ny || on[j * nx + i]) continue;
        const [x, y] = mid(i, j);
        if (test(x, y)) on[j * nx + i] = 1;
      }
  };
  blocks.forEach((p, k) => mark(boxes[k]!, (x, y) => pointInPoly(x, y, p.polygon)));
  streets.forEach((s, k) => {
    const w = halfWidth(k) + c / 2;
    for (let q = 0; q + 3 < s.points.length; q += 2) {
      const [ax, ay, bx, by] = s.points.slice(q, q + 4) as [number, number, number, number];
      const box = [
        Math.min(ax, bx) - w,
        Math.min(ay, by) - w,
        Math.max(ax, bx) + w,
        Math.max(ay, by) + w,
      ];
      mark(box, (x, y) => segDist(x, y, ax, ay, bx, by).d < w);
    }
  });
  const before = new Uint8Array(nx * ny);
  const { before: w } = COMMONS.wall;
  for (let q = 0; wall && q < wall.length; q += 2) {
    const e = (q + 2) % wall.length;
    const [ax, ay, bx, by] = [wall[q]!, wall[q + 1]!, wall[e]!, wall[e + 1]!];
    const box = [
      Math.min(ax, bx) - w,
      Math.min(ay, by) - w,
      Math.max(ax, bx) + w,
      Math.max(ay, by) + w,
    ];
    const outside = (x: number, y: number) =>
      segDist(x, y, ax, ay, bx, by).d < w && !pointInPoly(x, y, wall);
    mark(box, outside, before);
  }
  const disc: [number, number][] = [];
  for (let b = -r; b <= r; b++)
    for (let a = -r; a <= r; a++) if (a * a + b * b <= r * r) disc.push([a, b]);
  const near = (from: Uint8Array, value: number, i: number, j: number): boolean =>
    disc.some(([a, b]) => {
      const [p, q] = [i + a, j + b];
      return p >= 0 && q >= 0 && p < nx && q < ny && from[q * nx + p] === value;
    });
  // Grown by the disc, then worn back by it: the built ground with its gaps closed. The plots lie
  // over it, so that no sliver along a slanting plot's edge is left out.
  const wide = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) wide[j * nx + i] = Number(near(built, 1, i, j));
  const pasture: number[] = [];
  const ends: number[] = [];
  /** The steepest rise from (x, y) over `span` m. */
  const rise = (x: number, y: number, span: number): number => {
    const h = patchHeight(patch, x, y);
    return (
      Math.max(
        Math.abs(patchHeight(patch, x + span, y) - h),
        Math.abs(patchHeight(patch, x, y + span) - h),
      ) / span
    );
  };
  const kept = (x: number, y: number): boolean => {
    if (!wall || !pointInPoly(x, y, wall)) return false;
    const { along, woods, span, steep } = COMMONS.wall;
    if (rise(x, y, c) > steep) return false;
    if (rise(x, y, span) > woods) return true;
    for (let q = 0; q < wall.length; q += 2) {
      const e = (q + 2) % wall.length;
      if (segDist(x, y, wall[q]!, wall[q + 1]!, wall[e]!, wall[e + 1]!).d < along) return true;
    }
    return false;
  };
  for (let j = 0; j < ny; j++) {
    let from = 0;
    let was: number[] | null = null;
    for (let i = 0; i <= nx; i++) {
      let now: number[] | null = null;
      if (i < nx) {
        const [x, y] = mid(i, j);
        const between = wide[j * nx + i] === 1 && !near(wide, 0, i, j);
        const water = patchWater(patch, x, y);
        if (!water && ((between && rise(x, y, c) < COMMONS.steep) || kept(x, y))) now = pasture;
        else if (before[j * nx + i] || (between && water)) now = ends;
      }
      if (now === was) continue;
      was?.push((i0 + from) * c, (j0 + j) * c, (i0 + i) * c, (j0 + j + 1) * c);
      from = i;
      was = now;
    }
  }
  return { pasture, ends };
}
