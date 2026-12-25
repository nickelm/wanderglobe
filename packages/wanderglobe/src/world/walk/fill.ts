/**
 * Filling a walkability field (WP-2.123): each cell read from the drawn ground through a
 * `WalkGround`, the same heights a body is given. A cell is read once, at its middle; where the
 * ground says `finer`, sixteen times, 4 m apart:
 *
 * - **On an edit** (a road, a terrace, a tunnel's mouth) the cell takes the flattest quarter of its
 *   samples: a road 5 m wide across a steep slope is a way, though the cell's middle is its bank.
 * - **On a river's bank** the cell is deep where 3 of its 16 samples are, so a deep channel narrower
 *   than a cell still parts its two sides. On an edit the road beside the water is not lost for it:
 *   there half the cell must be deep.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import type { BodyGround } from '../body/kinematicBody';
import { localFrame } from '../edits/frame';
import { SettlementFrame } from '../settlements/frame';
import type { PlaneGround } from './planeGround';
import { blockedCode, packCell, SLOPE_CLASS, slopeClass, WALK_FIELD, WATER_CLASS } from './field';
import type { WalkFieldData, WalkLimits } from './field';

/** Where a cell is read closer: on an edit of the ground, or at a river that may be deep. */
export const FINER = { no: 0, edit: 1, river: 2 } as const;

/** The ground as the field reads it: a body's (`BodyGround`, `WorldQuery.body`), and what else it can say. */
export interface WalkGround extends Pick<BodyGround, 'height' | 'waterLevel'> {
  /** The share of the ground about `d` that trees or houses take, 0 to 1. */
  blocked?(d: Readonly<Vec3d>): number;
  /** Whether the cell at `d` is read closer (`FINER`). */
  finer?(d: Readonly<Vec3d>): number;
  /** Whether soil covers the ground at `d`, not rock, ice or gravel. */
  soil?(d: Readonly<Vec3d>): boolean;
  /** The same ground by the places of a plane, for a search that reads many near each other. */
  plane?(frame: SettlementFrame): PlaneGround;
}

/** A place as a walker finds it. */
export interface WalkSample {
  /** The ground or the bed (m), NaN where it is not known. */
  height: number;
  /** Rise over run of the full gradient over the footprint (`KinematicBody.slopeAt`'s rule). */
  slope: number;
  /** The water's depth (m), 0 for dry. */
  depth: number;
}
export const newWalkSample = (): WalkSample => ({ height: NaN, slope: NaN, depth: 0 });

const side = new Vec3d();

/** Rise over run of the full gradient over the footprint at `d`; NaN where it is not known. */
export function slopeAround(
  ground: Pick<WalkGround, 'height'>,
  d: Readonly<Vec3d>,
  radius: number,
  footprint: number,
): number {
  const { east, north } = localFrame(d);
  const k = footprint / radius;
  const at = (axis: Readonly<Vec3d>, s: number): number =>
    ground.height(side.copy(d).addScaled(axis, s).normalize()) ?? NaN;
  const gx = at(east, k) - at(east, -k);
  const gy = at(north, k) - at(north, -k);
  return exact.hypot(gx, gy) / (2 * footprint);
}

/** Reads the ground at `d` into `out`. */
export function sampleWalk(
  ground: WalkGround,
  d: Readonly<Vec3d>,
  radius: number,
  footprint: number,
  out: WalkSample,
): WalkSample {
  const h = ground.height(d);
  out.height = h ?? NaN;
  out.slope = NaN;
  out.depth = 0;
  if (h === null) return out;
  const w = ground.waterLevel?.(d) ?? null;
  if (w !== null && w > h) out.depth = w - h;
  out.slope = slopeAround(ground, d, radius, footprint);
  return out;
}

/** A rectangle of a region's cells, in whole blocks: `i`, `j` its first cell. */
export interface WalkPatch {
  i: number;
  j: number;
  w: number;
  h: number;
}

/** A patch's cells, as the field keeps them. */
export interface FilledPatch {
  patch: WalkPatch;
  cells: Uint8Array;
  rise: Uint8Array;
  base: Float32Array;
  step: Float32Array;
  /** Cells read closer, and cells whose ground was not known. */
  finer: number;
  unknown: number;
}

/** What `fillPatch` needs of the field it fills. */
export type WalkRegion = Pick<WalkFieldData, 'center' | 'radius' | 'cell' | 'ox' | 'oy' | 'limits'>;

/** Reads the cells of `patch`. */
export function fillPatch(ground: WalkGround, region: WalkRegion, patch: WalkPatch): FilledPatch {
  const { cell, limits, radius } = region;
  const B = WALK_FIELD.block;
  const frame = new SettlementFrame(region.center, radius);
  const cells = new Uint8Array(patch.w * patch.h);
  const rise = new Uint8Array(patch.w * patch.h);
  const bw = patch.w / B;
  const base = new Float32Array((bw * patch.h) / B);
  const step = new Float32Array((bw * patch.h) / B);
  const heights = new Float64Array(B * B);
  const p: [number, number, number] = [0, 0, 0];
  const d = new Vec3d();
  const at = (x: number, y: number): Vec3d => {
    frame.toSphere(x, y, p);
    return d.set(p[0], p[1], p[2]);
  };
  const s = newWalkSample();
  const F = Math.round(cell / WALK_FIELD.fine);
  const near = Array.from({ length: F * F }, newWalkSample);
  let finer = 0;
  let unknown = 0;
  // Block by block, so the reads stay on few tiles.
  for (let bj = 0; bj < patch.h; bj += B)
    for (let bi = 0; bi < patch.w; bi += B) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let q = 0; q < B * B; q++) {
        const i = bi + (q % B);
        const j = bj + Math.floor(q / B);
        const x = (region.ox + patch.i + i + 0.5) * cell;
        const y = (region.oy + patch.j + j + 0.5) * cell;
        at(x, y);
        const blocked = blockedCode(ground.blocked?.(d) ?? 0);
        const close = ground.finer?.(d) ?? FINER.no;
        sampleWalk(ground, d, radius, limits.footprint, s);
        let water = waterClass(s.depth, limits);
        if (close !== FINER.no) {
          finer++;
          let deep = 0;
          near.forEach((n, k) => {
            const u = ((k % F) + 0.5 - F / 2) * WALK_FIELD.fine;
            const v = (Math.floor(k / F) + 0.5 - F / 2) * WALK_FIELD.fine;
            sampleWalk(ground, at(x + u, y + v), radius, limits.footprint, n);
            if (waterClass(n.depth, limits) === WATER_CLASS.deep) deep++;
          });
          const edit = close === FINER.edit;
          if (deep >= (edit ? near.length / 2 : 3)) water = WATER_CLASS.deep;
          else if (water === WATER_CLASS.deep) water = WATER_CLASS.wade;
          if (edit) flattest(near, limits, s);
        }
        if (Number.isNaN(s.height)) unknown++;
        else {
          lo = Math.min(lo, s.height);
          hi = Math.max(hi, s.height);
        }
        heights[q] = s.height;
        cells[j * patch.w + i] = packCell(slopeClass(s.slope, limits), water, blocked);
      }
      const b = (bj / B) * bw + bi / B;
      const least = hi >= lo ? lo : 0;
      base[b] = least;
      // The base and the step are read back as they are stored, so the rise is rounded from them.
      const up = (step[b] = Math.max(WALK_FIELD.leastStep, hi >= lo ? (hi - lo) / 254 : 0));
      for (let q = 0; q < B * B; q++) {
        const z = heights[q]!;
        const v = Number.isNaN(z) ? 0 : Math.round((z - base[b]!) / up);
        rise[(bj + Math.floor(q / B)) * patch.w + bi + (q % B)] = Math.min(255, Math.max(0, v));
      }
    }
  return { patch, cells, rise, base, step, finer, unknown };
}

export function waterClass(depth: number, limits: Pick<WalkLimits, 'wade'>): number {
  return depth <= 0 ? WATER_CLASS.dry : depth <= limits.wade ? WATER_CLASS.wade : WATER_CLASS.deep;
}

/** The flattest quarter of the samples that are not deep: its steepest slope and its mean height. */
function flattest(near: WalkSample[], limits: WalkLimits, out: WalkSample): void {
  const good = near
    .filter((n) => !Number.isNaN(n.slope) && n.depth <= limits.wade)
    .sort((a, b) => a.slope - b.slope || a.height - b.height)
    .slice(0, near.length / 4);
  if (good.length < near.length / 4) return;
  out.slope = good[good.length - 1]!.slope;
  out.height = good.reduce((t, n) => t + n.height, 0) / good.length;
}

/** An empty field of `side` m round `center`, every cell unknown. */
export function emptyField(
  center: Readonly<Vec3d>,
  radius: number,
  limits: WalkLimits,
  sideM: number = WALK_FIELD.side,
): WalkFieldData {
  const B = WALK_FIELD.block;
  const n = Math.max(1, Math.ceil(sideM / WALK_FIELD.cell / B)) * B;
  const blocks = exact.pow(n / B, 2);
  return {
    version: WALK_FIELD.version,
    center: [center.x, center.y, center.z],
    radius,
    limits: { ...limits },
    cell: WALK_FIELD.cell,
    ox: -n / 2,
    oy: -n / 2,
    w: n,
    h: n,
    cells: new Uint8Array(n * n).fill(packCell(SLOPE_CLASS.unknown, 0, 0)),
    rise: new Uint8Array(n * n),
    base: new Float32Array(blocks),
    step: new Float32Array(blocks).fill(WALK_FIELD.leastStep),
    links: [],
  };
}

/** Puts a patch's cells into the field. */
export function putPatch(f: WalkFieldData, got: FilledPatch): void {
  const { i, j, w, h } = got.patch;
  const B = WALK_FIELD.block;
  for (let r = 0; r < h; r++) {
    f.cells.set(got.cells.subarray(r * w, (r + 1) * w), (j + r) * f.w + i);
    f.rise.set(got.rise.subarray(r * w, (r + 1) * w), (j + r) * f.w + i);
  }
  const bw = w / B;
  for (let r = 0; r < h / B; r++) {
    const o = ((j / B + r) * f.w) / B + i / B;
    f.base.set(got.base.subarray(r * bw, (r + 1) * bw), o);
    f.step.set(got.step.subarray(r * bw, (r + 1) * bw), o);
  }
}

/** The whole field of a ground at hand, on this thread: a test's slope, a game's proving ground. */
export function walkFieldOf(
  ground: WalkGround,
  o: { center: Readonly<Vec3d>; radius: number; limits: WalkLimits; side?: number },
): WalkFieldData {
  const f = emptyField(o.center, o.radius, o.limits, o.side);
  putPatch(f, fillPatch(ground, f, { i: 0, j: 0, w: f.w, h: f.h }));
  return f;
}
