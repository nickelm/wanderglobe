/**
 * Concept alignment (WP-2.110a, P-046, Section 1): before a concept serves as a target, its
 * frame must match the render's — its horizon's place and its edge maps, after scaling it to
 * the still's size. A concept that fails stays usable for review sheets but gives no metrics,
 * and the journal says so. The figures are the open entry D-624's recommendation until Niklas
 * decides them.
 *
 * Locked code (P-046, Section 3): the loop's iterations never edit this file.
 */

/** The alignment figures (D-624, open): the horizon within 21 px (2% of 1080), the edge maps
 * correlating at 0.5 after a shift of at most 32 px. */
export const ALIGNMENT = {
  maxHorizonOffsetPx: 21,
  minEdgeCorrelation: 0.5,
  maxEdgeShiftPx: 32,
} as const;

/** What the alignment step found. */
export interface AlignmentReport {
  /** The still's horizon row: the median, over its columns, of the first ground row. */
  stillHorizonRow: number | null;
  /** The concept's horizon row: its strongest horizontal edge row. */
  conceptHorizonRow: number | null;
  /** The concept's horizon row, the edge shift applied, less the still's (px; positive = lower). */
  horizonOffset: number | null;
  /** The best integer shift of the concept's edge map onto the still's, in full-res pixels. */
  edgeShift: { x: number; y: number };
  /** The edge maps' Pearson correlation at that shift. */
  edgeCorrelation: number;
  /** Whether the concept serves as a target. */
  aligned: boolean;
  /** Why not, when it does not. */
  reason: string | null;
}

/** An image as block means of its bytes' gray value: structure without color, at 1 / `factor`. */
function blocks(rgb: Uint8Array, width: number, height: number, factor: number): {
  w: number;
  h: number;
  g: Float32Array;
} {
  const w = Math.ceil(width / factor);
  const h = Math.ceil(height / factor);
  const g = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let n = 0;
      for (let by = y * factor; by < Math.min(height, (y + 1) * factor); by++)
        for (let bx = x * factor; bx < Math.min(width, (x + 1) * factor); bx++) {
          const i = (by * width + bx) * 3;
          sum += (rgb[i]! + rgb[i + 1]! + rgb[i + 2]!) / 3;
          n++;
        }
      g[y * w + x] = sum / n;
    }
  }
  return { w, h, g };
}

/** The edge energy at each block of `b`: the gradient magnitude of its gray values. */
function edgeMap(b: { w: number; h: number; g: Float32Array }): Float32Array {
  const e = new Float32Array(b.w * b.h);
  for (let y = 1; y < b.h - 1; y++)
    for (let x = 1; x < b.w - 1; x++) {
      const i = y * b.w + x;
      e[i] =
        Math.abs(b.g[i + 1]! - b.g[i - 1]!) + Math.abs(b.g[i + b.w]! - b.g[i - b.w]!);
    }
  return e;
}

/** The Pearson correlation of two arrays over their overlap. */
function pearson(x: Float32Array, y: Float32Array): number {
  let n = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < x.length; i++) {
    const a = x[i]!;
    const b = y[i]!;
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    n++;
    sx += a;
    sy += b;
    sxx += a * a;
    syy += b * b;
    sxy += a * b;
  }
  if (!n) return 0;
  const cov = sxy - (sx * sy) / n;
  const vx = sxx - (sx * sx) / n;
  const vy = syy - (sy * sy) / n;
  return vx > 0 && vy > 0 ? cov / Math.sqrt(vx * vy) : 0;
}

/**
 * Checks a concept's frame against the still it was painted over: `still.rgb` and
 * `still.sky` (the capture's mask, 255 sky) at `width` by `height`, and `concept` the
 * paint-over's bytes at the same size (the decode scales it there).
 */
export function alignConcept(
  still: { width: number; height: number; sky: Uint8Array; rgb: Uint8Array },
  concept: Uint8Array,
): AlignmentReport {
  const { width, height } = still;
  const factor = Math.max(1, Math.round(width / 320));
  const sb = blocks(still.rgb, width, height, factor);
  const cb = blocks(concept, width, height, factor);
  const se = edgeMap(sb);
  const ce = edgeMap(cb);
  // The still's horizon, from its own mask: the first ground row of each column, the median
  // over the columns that hold ground.
  const firsts: number[] = [];
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++)
      if (still.sky[y * width + x]! === 0) {
        firsts.push(y);
        break;
      }
  }
  firsts.sort((a, b) => a - b);
  const stillHorizonRow = firsts.length ? firsts[firsts.length >> 1]! : null;
  // The concept's horizon: its strongest horizontal edge row, smoothed.
  const rowEnergy = new Float32Array(cb.h);
  for (let y = 1; y < cb.h - 1; y++)
    for (let x = 1; x < cb.w - 1; x++) {
      const i = y * cb.w + x;
      rowEnergy[y] += Math.abs(cb.g[i + cb.w]! - cb.g[i - cb.w]!);
    }
  const smooth = new Float32Array(cb.h);
  for (let y = 1; y < cb.h - 1; y++)
    smooth[y] = 0.25 * rowEnergy[y - 1]! + 0.5 * rowEnergy[y]! + 0.25 * rowEnergy[y + 1]!;
  let bestRow = -1;
  let bestEnergy = 0;
  for (let y = 1; y < cb.h - 1; y++)
    if (smooth[y]! > bestEnergy) {
      bestEnergy = smooth[y]!;
      bestRow = y;
    }
  const conceptHorizonRow = bestRow >= 0 ? bestRow * factor : null;
  // The best integer shift of the concept's edge map onto the still's.
  const reach = 4;
  let best = { x: 0, y: 0, corr: -1 };
  const xs = new Float32Array(se.length);
  const ys = new Float32Array(se.length);
  for (let dy = -reach; dy <= reach; dy++)
    for (let dx = -reach; dx <= reach; dx++) {
      xs.fill(NaN);
      ys.fill(NaN);
      let k = 0;
      for (let y = 1; y < sb.h - 1; y++)
        for (let x = 1; x < sb.w - 1; x++) {
          const cx = x + dx;
          const cy = y + dy;
          if (cx < 1 || cx >= cb.w - 1 || cy < 1 || cy >= cb.h - 1) continue;
          xs[k] = se[y * sb.w + x]!;
          ys[k] = ce[cy * cb.w + cx]!;
          k++;
        }
      const corr = pearson(xs.subarray(0, k), ys.subarray(0, k));
      if (corr > best.corr) best = { x: dx, y: dy, corr };
    }
  const edgeCorrelation = Math.max(0, best.corr);
  const edgeShift = { x: best.x * factor, y: best.y * factor };
  const horizonOffset =
    stillHorizonRow !== null && conceptHorizonRow !== null
      ? conceptHorizonRow - best.y * factor - stillHorizonRow
      : null;
  let reason: string | null = null;
  if (stillHorizonRow === null) reason = 'the still holds no ground to place the horizon';
  else if (conceptHorizonRow === null) reason = 'the concept holds no edge to place the horizon';
  else if (horizonOffset !== null && Math.abs(horizonOffset) > ALIGNMENT.maxHorizonOffsetPx)
    reason = `the horizon sits ${horizonOffset} px off`;
  else if (Math.abs(edgeShift.x) > ALIGNMENT.maxEdgeShiftPx || Math.abs(edgeShift.y) > ALIGNMENT.maxEdgeShiftPx)
    reason = `the edge maps need a shift of ${edgeShift.x},${edgeShift.y} px`;
  else if (edgeCorrelation < ALIGNMENT.minEdgeCorrelation)
    reason = `the edge maps correlate at only ${edgeCorrelation.toFixed(2)}`;
  return {
    stillHorizonRow,
    conceptHorizonRow,
    horizonOffset,
    edgeShift,
    edgeCorrelation,
    aligned: reason === null,
    reason,
  };
}
