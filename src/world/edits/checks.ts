/**
 * The edits' checks on a raster (WP-2.91, P-042's _Invariants and checks_, D-501): measures of
 * the edited ground against the unedited, pure functions of two samplers — the base surface
 * (the tile synthesis and the render detail, before any edit) and the final one (after them) —
 * so the offline report (`tools/edits.report.preview.ts`) reads them through the CPU twin of
 * the drawn tiles and the app's debug view (`?debug=edits`) through the ground it holds.
 *
 * - **Spikes.** On a `raster` m grid of a square window of the tangent plane, a sample's
 *   _slope break_ is the larger second difference along the two axes over the spacing (m/m,
 *   the change of slope across one sample). A spike is a sample inside the edited area (where
 *   the edits moved the ground, widened by `margin` m) whose break passes the threshold, where
 *   the base's own break does not: the threshold is the base's `baseQuantile` over the windows,
 *   and never under `creaseFloor`, the sharpest crease the edits draw by design (two 1 : 1
 *   banks meeting in a valley; D-512). Spike samples are clustered by `cell` m cells.
 * - **Continuity.** The final surface's jump between adjacent samples `continuityStep` m apart,
 *   along rows and columns `continuityRows` m apart inside the edited area, where the base's
 *   own jump is under the bound: a jump over `continuityJump` that stays over it when the
 *   interval is halved down to 1 cm is a step (a steep bank climbs that much over 0.25 m too).
 *   The terrain's holes (the openings, P-025) are left out of this and the spikes.
 * - **Material.** Where the edited slope on the raster passes the rock threshold but the
 *   slope a level's vertices carry does not (central differences a quarter of the vertex
 *   spacing apart, interpolated between vertices, as the detail kernel's `inputs.slope`), the
 *   level paints soil or green on a face that is rock (P-042's _Rock on steep slopes_). The
 *   threshold is the shader's bare one (0.52, about 27°), without the climate's lift: the
 *   check counts the faces at risk, the lift deciding which of them show green.
 *
 * Pure: no three.js.
 */
import { Vec3d } from '../../core/vec3d';
import { localFrame } from './frame';

/** The checks' figures (tuning values; P-042's table). */
export const EDIT_CHECKS = {
  /** The spike detector's raster (m). */
  raster: 1,
  /** The edited area is widened by this much for the spike and material checks (m). */
  margin: 20,
  /** A sample counts as edited where the edits moved it more than this (m). */
  moved: 0.001,
  /** The base's quantile of slope breaks that a spike must pass. */
  baseQuantile: 0.999,
  /** The sharpest slope break the edits draw by design (m/m; D-512). */
  creaseFloor: 2,
  /** Spike samples are clustered on cells this wide (m). */
  cell: 10,
  /** The continuity check's step (m) and its rows' spacing (m). */
  continuityStep: 0.25,
  continuityRows: 1,
  /** The largest jump between adjacent continuity samples (m). */
  continuityJump: 0.3,
  /** The rock threshold of the terrain shader, before the climate's lift (m/m, `rockCover`). */
  rockSlope: 0.52,
} as const;

/**
 * How the shading decides a point's material, for the material check (WP-2.95b): the bare rock
 * threshold at a point (tan; by its rock, D-591) and the banks' exposure there, given the level's
 * drawn height (world/edits/exposure.ts's `ExposureField`).
 */
export interface MaterialShading {
  bare(dir: Readonly<Vec3d>, height: number): number;
  exposure(
    dir: Readonly<Vec3d>,
    drawnHeight: number,
  ): { steep: number; rock: number; fill: number };
}

/** The two surfaces a check compares: before and after the edits (physical m). */
export interface EditSurfaces {
  base(dir: Readonly<Vec3d>): number;
  final(dir: Readonly<Vec3d>): number;
}

/** A square window of the tangent plane at `center`, `n` × `n` samples `step` m apart. */
export class RasterWindow {
  readonly n: number;
  readonly east: Vec3d;
  readonly north: Vec3d;
  constructor(
    readonly center: Readonly<Vec3d>,
    readonly half: number,
    readonly step: number,
    readonly radius: number,
  ) {
    this.n = 2 * Math.round(half / step) + 1;
    const f = localFrame(center);
    this.east = f.east;
    this.north = f.north;
  }

  /** The offset (m) of sample index `i` from the center along either axis. */
  offset(i: number): number {
    return (i - (this.n - 1) / 2) * this.step;
  }

  /** The unit direction `x` m east and `y` m north of the center. */
  at(x: number, y: number, out = new Vec3d()): Vec3d {
    const c = this.center;
    const R = this.radius;
    return out
      .set(
        c.x + (this.east.x * x + this.north.x * y) / R,
        c.y + (this.east.y * x + this.north.y * y) / R,
        c.z + (this.east.z * x + this.north.z * y) / R,
      )
      .normalize();
  }

  /** The direction of sample (i, j): i east, j north. */
  dir(i: number, j: number, out = new Vec3d()): Vec3d {
    return this.at(this.offset(i), this.offset(j), out);
  }
}

/** Both surfaces on a window's raster, row by row (j · n + i). */
export interface WindowScan {
  window: RasterWindow;
  base: Float64Array;
  final: Float64Array;
  /** 1 where the edits moved the ground or lie within `margin` m of where they did. */
  edited: Uint8Array;
  /**
   * 1 where the terrain is not drawn (inside an opening's hole, P-025) or within two samples of
   * it: the checks of the drawn ground skip it.
   */
  hidden: Uint8Array;
}

/** Samples both surfaces over a window and marks the edited area (widened by `margin` m). */
export function scanWindow(
  window: RasterWindow,
  s: EditSurfaces,
  margin: number = EDIT_CHECKS.margin,
  /** Whether the final ground at a direction lies in a hole the terrain leaves open. */
  holed: ((dir: Readonly<Vec3d>, final: number) => boolean) | null = null,
): WindowScan {
  const n = window.n;
  const base = new Float64Array(n * n);
  const final = new Float64Array(n * n);
  const moved = new Uint8Array(n * n);
  const hole = new Uint8Array(n * n);
  const d = new Vec3d();
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      window.dir(i, j, d);
      const k = j * n + i;
      base[k] = s.base(d);
      final[k] = s.final(d);
      if (Math.abs(final[k]! - base[k]!) > EDIT_CHECKS.moved) moved[k] = 1;
      if (holed?.(d, final[k]!)) hole[k] = 1;
    }
  return {
    window,
    base,
    final,
    edited: dilate(moved, n, Math.round(margin / window.step)),
    hidden: dilate(hole, n, 2),
  };
}

/** A mask widened by `r` samples (a square), in two separable passes. */
function dilate(mask: Uint8Array, n: number, r: number): Uint8Array {
  if (r <= 0) return mask;
  const row = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) {
    // Forward and back: each sample within r of a marked one in its row.
    let last = -Infinity;
    for (let i = 0; i < n; i++) {
      if (mask[j * n + i]) last = i;
      if (i - last <= r) row[j * n + i] = 1;
    }
    last = Infinity;
    for (let i = n - 1; i >= 0; i--) {
      if (mask[j * n + i]) last = i;
      if (last - i <= r) row[j * n + i] = 1;
    }
  }
  const out = new Uint8Array(n * n);
  for (let i = 0; i < n; i++) {
    let last = -Infinity;
    for (let j = 0; j < n; j++) {
      if (row[j * n + i]) last = j;
      if (j - last <= r) out[j * n + i] = 1;
    }
    last = Infinity;
    for (let j = n - 1; j >= 0; j--) {
      if (row[j * n + i]) last = j;
      if (last - j <= r) out[j * n + i] = 1;
    }
  }
  return out;
}

/** Per sample: the larger second difference along the two axes over the spacing (m/m); 0 at the rim. */
export function slopeBreaks(h: Float64Array, n: number, step: number): Float32Array {
  const out = new Float32Array(n * n);
  for (let j = 1; j + 1 < n; j++)
    for (let i = 1; i + 1 < n; i++) {
      const k = j * n + i;
      const c = 2 * h[k]!;
      const x = Math.abs(h[k - 1]! - c + h[k + 1]!);
      const y = Math.abs(h[k - n]! - c + h[k + n]!);
      out[k] = Math.max(x, y) / step;
    }
  return out;
}

/** The q-quantile of `values` (sorted copy; 0 for none). */
export function quantile(values: ArrayLike<number>, q: number): number {
  if (values.length === 0) return 0;
  const sorted = Float64Array.from(values as ArrayLike<number>).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}

/** The base's slope breaks inside a scan's edited area, for the seed's threshold. */
export function baseBreaks(scan: WindowScan): Float32Array {
  const n = scan.window.n;
  const b = slopeBreaks(scan.base, n, scan.window.step);
  const out: number[] = [];
  for (let k = 0; k < b.length; k++) if (scan.edited[k] && !scan.hidden[k]) out.push(b[k]!);
  return Float32Array.from(out);
}

/** A cluster of spike samples: where its sharpest sample is, how sharp, and how far it moved the ground. */
export interface SpikeHit {
  dir: Vec3d;
  /** The sharpest sample's slope break (m/m), and the base's there. */
  slopeBreak: number;
  baseBreak: number;
  /** The largest final − base in the cluster (m, signed: a hump is positive, a pit negative). */
  lift: number;
  /** Samples in the cluster. */
  samples: number;
}

/** The spikes of a scan against `threshold` (m/m), clustered on `cell` m cells. */
export function spikeHits(
  scan: WindowScan,
  threshold: number,
  cell: number = EDIT_CHECKS.cell,
  /**
   * The designed crease's floor per sample (m/m, row by row; D-587 (a), WP-2.95b): a sample
   * breaking no more than its bank's own floor is a crease the carving draws, not a spike.
   */
  floor?: Float64Array,
): SpikeHit[] {
  const w = scan.window;
  const n = w.n;
  const fb = slopeBreaks(scan.final, n, w.step);
  const bb = slopeBreaks(scan.base, n, w.step);
  const per = Math.max(1, Math.round(cell / w.step));
  const cells = Math.ceil(n / per);
  // The sharpest spike sample per cell.
  const best = new Int32Array(cells * cells).fill(-1);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      if (!scan.edited[k] || scan.hidden[k] || fb[k]! <= threshold || bb[k]! > threshold) continue;
      if (floor && fb[k]! <= floor[k]!) continue;
      const c = Math.floor(j / per) * cells + Math.floor(i / per);
      if (best[c]! < 0 || fb[k]! > fb[best[c]!]!) best[c] = k;
    }
  // Cells joined by an edge or a corner form one cluster.
  const seen = new Uint8Array(cells * cells);
  const out: SpikeHit[] = [];
  for (let c0 = 0; c0 < best.length; c0++) {
    if (best[c0]! < 0 || seen[c0]) continue;
    const stack = [c0];
    seen[c0] = 1;
    let top = best[c0]!;
    let lift = 0;
    let samples = 0;
    while (stack.length) {
      const c = stack.pop()!;
      const k = best[c]!;
      samples++;
      if (fb[k]! > fb[top]!) top = k;
      const l = scan.final[k]! - scan.base[k]!;
      if (Math.abs(l) > Math.abs(lift)) lift = l;
      const cx = c % cells;
      const cy = Math.floor(c / cells);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x >= cells || y >= cells) continue;
          const q = y * cells + x;
          if (best[q]! >= 0 && !seen[q]) {
            seen[q] = 1;
            stack.push(q);
          }
        }
    }
    out.push({
      dir: w.dir(top % n, Math.floor(top / n)),
      slopeBreak: fb[top]!,
      baseBreak: bb[top]!,
      lift,
      samples,
    });
  }
  return out;
}

/** A step of the final surface between adjacent continuity samples. */
export interface StepHit {
  dir: Vec3d;
  jump: number;
  baseJump: number;
  /** The ends of the last interval, 1 cm or less apart. */
  a: Vec3d;
  b: Vec3d;
}

/**
 * The continuity check over a scan's edited area: along rows and columns `rows` m apart, the
 * final surface every `step` m; a jump over `bound` where the base's own jump is under it, and
 * still over it across 1 cm. `worst` is the largest such jump.
 * Returns the steps, the worst jump inside the edited area and the samples taken.
 */
export function continuitySteps(
  scan: WindowScan,
  s: EditSurfaces,
  step: number = EDIT_CHECKS.continuityStep,
  rows: number = EDIT_CHECKS.continuityRows,
  bound: number = EDIT_CHECKS.continuityJump,
): { steps: StepHit[]; worst: number; samples: number } {
  const w = scan.window;
  const n = w.n;
  const steps: StepHit[] = [];
  let worst = 0;
  let samples = 0;
  const d = new Vec3d();
  const edited = (x: number, y: number): boolean => {
    const i = Math.round(x / w.step + (n - 1) / 2);
    const j = Math.round(y / w.step + (n - 1) / 2);
    if (i < 0 || j < 0 || i >= n || j >= n) return false;
    return scan.edited[j * n + i] === 1 && scan.hidden[j * n + i] === 0;
  };
  const m = Math.floor(w.half / step);
  for (const axis of [0, 1]) {
    for (let r = -w.half; r <= w.half + 1e-9; r += rows) {
      let pf = NaN;
      let pb = NaN;
      let px = 0;
      let py = 0;
      for (let q = -m; q <= m; q++) {
        const x = axis === 0 ? q * step : r;
        const y = axis === 0 ? r : q * step;
        if (!edited(x, y)) {
          pf = NaN;
          continue;
        }
        w.at(x, y, d);
        const f = s.final(d);
        const b = s.base(d);
        samples++;
        if (!Number.isNaN(pf)) {
          const jump = Math.abs(f - pf);
          const baseJump = Math.abs(b - pb);
          if (baseJump <= bound && jump > bound) {
            // A steep bank climbs more than the bound over a step too: halve the interval toward
            // the larger jump until it is under 1 cm; a jump that stays is a step.
            let ax = px;
            let ay = py;
            let bx = x;
            let by = y;
            let fa = pf;
            let fb = f;
            while (Math.hypot(bx - ax, by - ay) > 0.01) {
              const mx = (ax + bx) / 2;
              const my = (ay + by) / 2;
              const fm = s.final(w.at(mx, my, d));
              if (Math.abs(fm - fa) >= Math.abs(fb - fm)) {
                bx = mx;
                by = my;
                fb = fm;
              } else {
                ax = mx;
                ay = my;
                fa = fm;
              }
            }
            const left = Math.abs(fb - fa);
            if (left > bound) {
              worst = Math.max(worst, left);
              steps.push({
                dir: w.at((ax + bx) / 2, (ay + by) / 2),
                jump: left,
                baseJump,
                a: w.at(ax, ay),
                b: w.at(bx, by),
              });
            }
          }
        }
        pf = f;
        pb = b;
        px = x;
        py = y;
      }
    }
  }
  return { steps, worst, samples };
}

/**
 * The material check of a scan at a level whose vertices stand `spacing` m apart: the edited
 * area (m²) whose slope on the raster passes `rock` while the slope the level's vertices
 * carry, interpolated between them, does not; and the area whose raster slope passes it.
 * The level's vertices are an east–north lattice of its spacing over the window (the cube
 * grid's own lattice turns with the face; the share is what is measured).
 */
export function steepMissed(
  scan: WindowScan,
  s: EditSurfaces,
  spacing: number,
  rock: number = EDIT_CHECKS.rockSlope,
  shading?: MaterialShading,
): {
  steep: number;
  missed: number;
  hits: Vec3d[];
  /** Of `missed`: on cuts (final under the base) and on fills. */
  missedCut: number;
  missedFill: number;
  /** The area the exposure alone draws as rock (its face, or its slope) under the threshold. */
  over: number;
} {
  const w = scan.window;
  const n = w.n;
  const st = w.step;
  // The lattice's vertices, spanning the window, and their slopes.
  const half = w.half + spacing;
  const m = Math.ceil(half / spacing);
  const L = 2 * m + 1;
  const vs = new Float64Array(L * L);
  const hs = new Float64Array(L * L);
  const e = spacing / 4;
  const d = new Vec3d();
  for (let b = 0; b < L; b++)
    for (let a = 0; a < L; a++) {
      const x = (a - m) * spacing;
      const y = (b - m) * spacing;
      const gx = s.final(w.at(x + e, y, d)) - s.final(w.at(x - e, y, d));
      const gy = s.final(w.at(x, y + e, d)) - s.final(w.at(x, y - e, d));
      vs[b * L + a] = Math.hypot(gx, gy) / (2 * e);
      if (shading) hs[b * L + a] = s.final(w.at(x, y, d));
    }
  let steep = 0;
  let missed = 0;
  let missedCut = 0;
  let missedFill = 0;
  let over = 0;
  const hits: Vec3d[] = [];
  const q = new Vec3d();
  for (let j = 1; j + 1 < n; j++)
    for (let i = 1; i + 1 < n; i++) {
      const k = j * n + i;
      if (!scan.edited[k] || scan.hidden[k]) continue;
      // Only where the edits moved the ground: the natural slopes are the natural rule's.
      if (Math.abs(scan.final[k]! - scan.base[k]!) <= EDIT_CHECKS.moved) continue;
      const gx = (scan.final[k + 1]! - scan.final[k - 1]!) / (2 * st);
      const gy = (scan.final[k + n]! - scan.final[k - n]!) / (2 * st);
      const slope = Math.hypot(gx, gy);
      const fx = w.offset(i) / spacing + m;
      const fy = w.offset(j) / spacing + m;
      const a0 = Math.floor(fx);
      const b0 = Math.floor(fy);
      const tx = fx - a0;
      const ty = fy - b0;
      const lerp = (arr: Float64Array) =>
        (arr[b0 * L + a0]! * (1 - tx) + arr[b0 * L + a0 + 1]! * tx) * (1 - ty) +
        (arr[(b0 + 1) * L + a0]! * (1 - tx) + arr[(b0 + 1) * L + a0 + 1]! * tx) * ty;
      let drawn = lerp(vs);
      let th = rock;
      let rockFace = false;
      let made = false;
      if (shading) {
        w.dir(i, j, q);
        th = shading.bare(q, scan.final[k]!);
        const ex = shading.exposure(q, lerp(hs));
        rockFace = ex.rock >= 0.5;
        made = ex.fill >= 0.5;
        // The exposure's own overreach: rock or a slope past the threshold that only it draws.
        if ((rockFace || (ex.steep >= th && drawn < th)) && slope < th) over += st * st;
        drawn = Math.max(drawn, ex.steep);
      }
      if (slope < th) continue;
      steep += st * st;
      const isFill = scan.final[k]! > scan.base[k]!;
      // A cut is drawn right as rock; a fill as made ground (P-042: never the bedrock).
      const right = isFill ? made || drawn >= th : rockFace || drawn >= th;
      if (!right) {
        missed += st * st;
        if (isFill) missedFill += st * st;
        else missedCut += st * st;
        if (hits.length < 2000 && (i + j) % 4 === 0) hits.push(w.dir(i, j));
      }
    }
  return { steep, missed, hits, missedCut, missedFill, over };
}
