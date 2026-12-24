/**
 * The world's list of water places (`features.ts`): what the plan notes along its rivers, and the
 * waters that no river line describes: lakes in the drainage's depressions, oxbows, and the crater
 * lakes and hot springs. The order is fixed: the plan's, then lakes, oxbows and pools.
 */
import * as exact from '../../core/exact';
import { cubeFaceUvToDirection } from '../../core/coords';
import type { CubeFace } from '../../core/coords';
import { BasinCell, neighbors8 } from '../drainage';
import type { WaterFeature } from './features';
import { cellArea } from './fields';
import type { WaterPlan, WaterPlanInput } from './plan';
import type { PoolFeature } from './poolSites';
import { EX, EXTRA_FIELDS } from './types';

const LAKE = 0.5;
/** Fields of a segment (`RIVER_SEGMENT_FIELDS`): start, end, widths, surfaces. */
const SEG = 12;

/** Every lake of the drainage: one feature per connected sheet of water, at its deepest cell. */
export function lakePlaces(
  input: Pick<WaterPlanInput, 'n' | 'radius' | 'height' | 'drainage' | 'rivers'>,
  ice?: Float32Array,
): WaterFeature[] {
  const { n, height, drainage, radius } = input;
  const { lakeDepth, basinCell } = drainage;
  const seen = new Uint8Array(lakeDepth.length);
  const riverOf = new Map<number, number>();
  for (let k = 0; k < input.rivers.count; k++)
    for (let i = input.rivers.offsets[k]!; i < input.rivers.offsets[k + 1]!; i++)
      riverOf.set(input.rivers.cells[i]!, k);
  const nb = new Int32Array(8);
  const out: WaterFeature[] = [];
  for (let c0 = 0; c0 < lakeDepth.length; c0++) {
    if (seen[c0] || !(lakeDepth[c0]! > LAKE)) continue;
    const stack = [c0];
    seen[c0] = 1;
    let area = 0;
    let deepest = c0;
    let river = -1;
    let salt = false;
    let cold = 0;
    let cells = 0;
    while (stack.length > 0) {
      const c = stack.pop()!;
      cells++;
      area += cellArea(n, c % n, Math.floor((c % (n * n)) / n), radius);
      if (lakeDepth[c]! > lakeDepth[deepest]!) deepest = c;
      river = Math.max(river, riverOf.get(c) ?? -1);
      salt ||= basinCell?.[c] === BasinCell.SaltLake;
      cold += ice?.[c] ?? 0;
      neighbors8(n, c, nb);
      for (let k = 0; k < 4; k++) {
        const b = nb[k]!;
        if (b < 0 || seen[b] || !(lakeDepth[b]! > LAKE)) continue;
        seen[b] = 1;
        stack.push(b);
      }
    }
    const d = directionOf(deepest, n);
    const r = Math.sqrt(area / Math.PI);
    out.push({
      kind: 'lake',
      ...d,
      height: height[deepest]! + lakeDepth[deepest]!,
      river,
      size: r,
      width: 2 * r,
      flood: 0,
      depth: lakeDepth[deepest]!,
      form: salt ? 'salt lake' : cold / cells > 0.4 ? 'glacial' : 'basin',
    });
  }
  return out;
}

/** Every oxbow of the plan, at the middle of its bend. */
export function oxbowPlaces(plan: WaterPlan, radius: number): WaterFeature[] {
  const { data } = plan.pool.all;
  const { extra } = plan.pool;
  const out: WaterFeature[] = [];
  for (let i = 0; i + 1 < plan.oxbows.length; i++) {
    const a = plan.oxbows[i]!;
    const b = plan.oxbows[i + 1]!;
    if (b <= a) continue;
    let length = 0;
    let width = 0;
    for (let s = a; s < b; s++) {
      const o = s * SEG;
      length +=
        exact.hypot(
          data[o + 3]! - data[o]!,
          data[o + 4]! - data[o + 1]!,
          data[o + 5]! - data[o + 2]!,
        ) * radius;
      width = Math.max(width, data[o + 6]!);
    }
    const o = ((a + b) >> 1) * SEG;
    out.push({
      kind: 'oxbow',
      x: data[o]!,
      y: data[o + 1]!,
      z: data[o + 2]!,
      height: data[o + 8]!,
      river: -1,
      size: 0.5 * length,
      width,
      flood: 0,
      length,
      depth: extra[((a + b) >> 1) * EXTRA_FIELDS + EX.depthA]!,
    });
  }
  return out;
}

/** The crater lakes and hot springs. Kettles are the tile kernel's own and stay out. */
export function poolPlaces(pools: readonly PoolFeature[]): WaterFeature[] {
  const out: WaterFeature[] = [];
  for (const p of pools) {
    if (p.kind === 'kettle') continue;
    const [x, y, z] = p.point;
    out.push({
      kind: p.kind === 'crater-lake' ? 'crater lake' : 'hot spring',
      x,
      y,
      z,
      height: p.level,
      river: -1,
      size: p.radius,
      width: 2 * (p.kind === 'hot-spring' ? (p.pools?.[0]?.radius ?? p.radius) : p.radius),
      flood: 0,
      ...(p.form === undefined ? {} : { form: p.form }),
    });
  }
  return out;
}

function directionOf(c: number, n: number): { x: number; y: number; z: number } {
  const nn = n * n;
  const v = cubeFaceUvToDirection(
    Math.floor(c / nn) as CubeFace,
    ((c % n) + 0.5) / n,
    (Math.floor((c % nn) / n) + 0.5) / n,
  );
  return { x: v.x, y: v.y, z: v.z };
}
