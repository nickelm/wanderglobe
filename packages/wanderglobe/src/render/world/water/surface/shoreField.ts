/**
 * What the waves on a shore are drawn from (`breakers.ts`): how far the shoreline lies from each
 * cell, and how strong the sea's waves run there.
 *
 * - **Distance** (`shoreFields`, in the sheet's worker). The cells know the shore only 12 cells off,
 *   18 m near the eye, and the waves roll in from 235 m. So it is measured again on a lattice of its
 *   own, 12 m wide and the same for tiles of every level, from the terrain's data: once for the sea
 *   at low water, at its mean and at high water. Between the three the tide moves it evenly, so the
 *   waves come in with the tide's own shoreline.
 * - **Strength** (`WaveReach`, on the thread that knows the coast). As `Coast.waveHeight`, from the
 *   open water in every direction, but in steps that begin small, so that a bay a few hundred meters
 *   wide shelters its shore. Round harbors and villages on piles (`Haven`) the water is calm: their
 *   decks lie a meter or two over the highest tide, and their boats ride the tide alone.
 */
import { CUBE_FACES } from '../../../../core/coords';
import type { TileKey } from '../../../../core/tiles';
import { Vec3d } from '../../../../core/vec3d';
import type { CoarseGround } from './sheetReach';

export const SHORE_FIELD = {
  /** The lattice: a tile of this level has as many of its steps as a sheet has cells (12 m). */
  level: 9,
  cells: 128,
  /** The distance is known this many steps from the shore, and held there. */
  reach: 20,
  /** The coarsest tiles that have waves; from farther they are smaller than a pixel. */
  coarsest: 9,
};

/** The highest level of tide a field is made for at least (m): a shore with no tide has one too. */
const LEAST_TIDE = 0.05;

export interface ShoreFields {
  /** Per cell the distance (m) to the shore at low, mean and high water, positive at sea. */
  distance: Float32Array;
  /** The farthest the fields tell (m). */
  cap: number;
}

/** Quadratic B-spline weights at `f`, 0 to 1 across the middle point's own span. */
const spline = (f: number): [number, number, number] => [
  0.5 * (1 - f) ** 2,
  0.75 - (f - 0.5) ** 2,
  0.5 * f ** 2,
];

/**
 * The distances at the cells of tile `k`, `border` cells round it included; null where no shore is
 * near. `range` is the tide's at the tile's corners (m).
 */
export function shoreFields(
  k: TileKey,
  n: number,
  border: number,
  radius: number,
  coarse: Pick<CoarseGround, 'height'>,
  range: ArrayLike<number>,
): ShoreFields | null {
  const { level: own, cells, reach, coarsest } = SHORE_FIELD;
  if (k.level < coarsest) return null;
  /** Lattice steps along the tile's edge, and across the face. */
  const steps = cells / 2 ** (k.level - own);
  const total = cells * 2 ** own;
  const step = ((Math.PI / 2) * radius) / total;
  const pad = reach + 2;
  const m = steps + 2 * pad + 1;
  const [x0, y0] = [k.x * steps - pad, k.y * steps - pad];
  const face = CUBE_FACES[k.face]!;
  const tan = (g: number) => Math.tan((Math.PI / 4) * ((2 * g) / total - 1));
  const height = new Float64Array(m * m);
  const d = new Vec3d();
  let [lowest, highest] = [Infinity, -Infinity];
  for (let j = 0, q = 0; j < m; j++) {
    const tv = tan(y0 + j);
    for (let i = 0; i < m; i++, q++) {
      d.copy(face.normal)
        .addScaled(face.uAxis, tan(x0 + i))
        .addScaled(face.vAxis, tv)
        .normalize();
      const h = (height[q] = coarse.height(d));
      lowest = Math.min(lowest, h);
      highest = Math.max(highest, h);
    }
  }
  const tide = Math.max(LEAST_TIDE, ...[0, 1, 2, 3].map((c) => 0.5 * range[c]!));
  if (lowest > tide || highest < -tide) return null;

  /** Half the tide's range at a lattice point, even over the tile and on past its edges. */
  const half = (i: number, j: number) => {
    const u = Math.min(1, Math.max(0, (i - pad) / steps));
    const v = Math.min(1, Math.max(0, (j - pad) / steps));
    const lo = range[0]! * (1 - u) + range[1]! * u;
    const hi = range[2]! * (1 - u) + range[3]! * u;
    return Math.max(LEAST_TIDE, 0.5 * (lo * (1 - v) + hi * v));
  };
  const cap = reach * step;
  const W = n + 2 * border;
  const distance = new Float32Array(3 * W * W);
  const near2 = new Float64Array(m * m);
  const over = new Float64Array(m * m);
  // Where each cell's row and column lies on the lattice.
  const at = Array.from({ length: W }, (_, c) => {
    const x = ((c - border + 0.5) * steps) / n + pad;
    const a = Math.round(x);
    return { a: a - 1, w: spline(x - a + 0.5) };
  });
  for (let field = 0; field < 3; field++) {
    for (let j = 0, q = 0; j < m; j++)
      for (let i = 0; i < m; i++, q++) over[q] = height[q]! - (field - 1) * half(i, j);
    near2.fill(reach * reach);
    /** The shore's piece from (ax, ay) to (bx, by), in steps. */
    const piece = (ax: number, ay: number, bx: number, by: number) => {
      const [ex, ey] = [bx - ax, by - ay];
      const long = Math.max(ex * ex + ey * ey, 1e-12);
      const lo = (a: number) => Math.max(0, Math.floor(a) - reach + 1);
      const hi = (a: number) => Math.min(m - 1, Math.floor(a) + reach);
      for (let y = lo(ay); y <= hi(ay); y++)
        for (let x = lo(ax); x <= hi(ax); x++) {
          const t = Math.min(1, Math.max(0, ((x - ax) * ex + (y - ay) * ey) / long));
          const far = (x - ax - t * ex) ** 2 + (y - ay - t * ey) ** 2;
          const o = y * m + x;
          if (far < near2[o]!) near2[o] = far;
        }
    };
    for (let j = 0; j < m - 1; j++)
      for (let i = 0; i < m - 1; i++) {
        const q = j * m + i;
        // The shore in the two triangles of each square: from edge to edge.
        const corner = [over[q]!, over[q + 1]!, over[q + m + 1]!, over[q + m]!] as const;
        const place = [
          [i, j],
          [i + 1, j],
          [i + 1, j + 1],
          [i, j + 1],
        ] as const;
        for (const tri of [
          [0, 1, 2],
          [0, 2, 3],
        ] as const) {
          const cut: number[] = [];
          for (let e = 0; e < 3; e++) {
            const [a, b] = [tri[e]!, tri[(e + 1) % 3]!];
            const [ha, hb] = [corner[a]!, corner[b]!];
            if (ha < 0 === hb < 0) continue;
            const t = ha / (ha - hb);
            const [p, r] = [place[a]!, place[b]!];
            cut.push(p[0] + (r[0] - p[0]) * t, p[1] + (r[1] - p[1]) * t);
          }
          if (cut.length === 4) piece(cut[0]!, cut[1]!, cut[2]!, cut[3]!);
        }
      }
    for (let q = 0; q < near2.length; q++)
      near2[q] = (over[q]! < 0 ? 1 : -1) * Math.sqrt(near2[q]!) * step;
    for (let j = 0, q = 0; j < W; j++) {
      const { a: b, w: v } = at[j]!;
      for (let i = 0; i < W; i++, q++) {
        const { a, w: u } = at[i]!;
        let sum = 0;
        for (let y = 0; y < 3; y++) {
          const o = (b + y) * m + a;
          sum += v[y]! * (u[0] * near2[o]! + u[1] * near2[o + 1]! + u[2] * near2[o + 2]!);
        }
        distance[3 * q + field] = sum;
      }
    }
  }
  return { distance, cap };
}

export const WAVE_REACH = {
  /** The strength is known at the corners of the tiles of this level, 385 m apart. */
  level: 11,
  /** Directions looked in, the first step (m), each next one's factor, and the farthest (m). */
  rays: 16,
  step: 120,
  grow: 1.6,
  fetch: 500_000,
  /** From a corner on land the sea is looked for this far (m). */
  shore: 500,
  /** Waves (m) per root of the meters of open water, over all directions: `Coast.waveHeight`'s. */
  height: 0.0085,
  /** Most of the corners' steps along a tile's edge that it is told. */
  most: 4,
  /** Round a haven the waves come back over so many meters, from past the corners that tell it. */
  lee: 1000,
};

/** Water kept calm: a harbor's or a pile village's, `radius` m round a direction. */
export interface Haven {
  point: Readonly<Vec3d>;
  radius: number;
}

/** What the strength is read from: the sea's floor and the ground, as the coast knows them. */
export interface SeaGround {
  heightAt(d: Readonly<Vec3d>): number;
}

/** The waves' strength round a coast, kept per corner. */
export class WaveReach {
  private readonly kept = new Map<number, number>();
  private readonly p = new Vec3d();

  constructor(
    private readonly coast: SeaGround,
    private readonly radius: number,
    private readonly havens: readonly Haven[] = [],
  ) {}

  /**
   * The share of the waves that gets to `d`: none within a haven, nor at the corners between which
   * its rim lies, and all of them `WAVE_REACH.lee` m farther out.
   */
  openTo(d: Readonly<Vec3d>): number {
    const w = WAVE_REACH;
    const apart = ((Math.PI / 2) * this.radius * Math.SQRT2) / 2 ** w.level;
    let open = 1;
    for (const { point, radius } of this.havens) {
      const from = radius + apart;
      const chord = Math.sqrt(Math.max(0, 2 - 2 * point.dot(d))) * this.radius;
      if (chord >= from + w.lee) continue;
      const t = Math.max(0, (chord - from) / w.lee);
      open = Math.min(open, t * t * (3 - 2 * t));
    }
    return open;
  }

  /** The waves an ordinary storm sends to `d` (m), none where no sea is near. */
  heightOf(d: Readonly<Vec3d>): number {
    const w = WAVE_REACH;
    const e = new Vec3d(0, 1, 0).cross(d);
    if (e.length() < 1e-9) e.set(1, 0, 0);
    e.normalize();
    const up = new Vec3d(d.x, d.y, d.z).cross(e);
    const { p } = this;
    let sum = 0;
    for (let i = 0; i < w.rays; i++) {
      const a = (2 * Math.PI * i) / w.rays;
      const [cx, sx] = [Math.cos(a), Math.sin(a)];
      let from = -1;
      let open = 0;
      for (let s = w.step; s <= w.fetch; s *= w.grow) {
        const th = s / this.radius;
        p.copy(d)
          .scale(Math.cos(th))
          .addScaled(e, Math.sin(th) * cx)
          .addScaled(up, Math.sin(th) * sx);
        const sea = this.coast.heightAt(p) < 0;
        if (sea) {
          if (from < 0) from = s;
          open = s;
        } else if (from >= 0 || s > w.shore) break;
      }
      if (from >= 0) sum += Math.sqrt(open);
    }
    return (w.height * sum) / w.rays;
  }

  private corner(face: number, x: number, y: number): number {
    const n = 2 ** WAVE_REACH.level;
    const id = (face * (n + 1) + y) * (n + 1) + x;
    let h = this.kept.get(id);
    if (h === undefined) {
      const f = CUBE_FACES[face]!;
      const tan = (g: number) => Math.tan((Math.PI / 4) * ((2 * g) / n - 1));
      const d = new Vec3d().copy(f.normal).addScaled(f.uAxis, tan(x)).addScaled(f.vAxis, tan(y));
      const open = this.openTo(d.normalize());
      this.kept.set(id, (h = open > 0 ? open * this.heightOf(d) : 0));
    }
    return h;
  }

  /**
   * The strength (m) at the corners that lie in a tile, row by row along u, and at least at its own
   * four; between them it is even. A tile finer than the corners takes its part of the coarser
   * one's, and one with more than `WAVE_REACH.most` steps to its edge takes so many of them.
   */
  tile(k: TileKey): Float32Array {
    const finer = Math.max(0, k.level - WAVE_REACH.level);
    const steps = Math.min(WAVE_REACH.most, 2 ** Math.max(0, WAVE_REACH.level - k.level));
    const wide = 2 ** Math.max(0, WAVE_REACH.level - k.level) / steps;
    const n = 2 ** finer;
    const at = (x: number, y: number) => {
      const [a, b] = [Math.floor(x / n), Math.floor(y / n)];
      const [u, v] = [x / n - a, y / n - b];
      const last = 2 ** WAVE_REACH.level;
      const read = (i: number, j: number) =>
        this.corner(k.face, Math.min(last, i * wide), Math.min(last, j * wide));
      const lo = u > 0 ? read(a, b) * (1 - u) + read(a + 1, b) * u : read(a, b);
      if (v === 0) return lo;
      const hi = u > 0 ? read(a, b + 1) * (1 - u) + read(a + 1, b + 1) * u : read(a, b + 1);
      return lo * (1 - v) + hi * v;
    };
    const out = new Float32Array((steps + 1) ** 2);
    for (let j = 0, q = 0; j <= steps; j++)
      for (let i = 0; i <= steps; i++, q++) out[q] = at(k.x * steps + i, k.y * steps + j);
    return out;
  }
}
