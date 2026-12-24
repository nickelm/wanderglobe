/**
 * The walkability field (WP-2.123, D-704): a region of the drawn ground on a 16 m grid, by what a
 * walker can do there. A cell is one byte: its slope class under the walker's own limits (D-700),
 * its water and the share of it that trees and houses take. A second byte is its height over its
 * block's lowest, so that a way can be asked for its grade: a path may cross a slope that is too
 * steep to climb.
 *
 * The cell is read at its middle, over the footprint a body stands on, so its class is the one the
 * character controller would find there. Where a road or a terrace shapes the ground, or a river
 * runs, 16 m would miss it: `fill.ts` reads those cells every 4 m.
 *
 * The field is plain data (`WalkFieldData`): a worker makes it, a game keeps it (`record.ts`).
 * `WalkField` reads it. A plan over the whole world reads the graph, not this (Rule 9).
 */
import * as exact from '../../core/exact';
import { DEG } from '../../core/units';
import type { Vec3d } from '../../core/vec3d';
import { SettlementFrame } from '../settlements/frame';

export const WALK_FIELD = {
  /** Goes up when a cell means something else, so stored fields are made again. */
  version: 1,
  /** A cell's side (m), and the refined ground's (m). */
  cell: 16,
  fine: 4,
  /** Cells per edge of a block, whose heights share a base and a step. */
  block: 16,
  /** The region's side unless asked otherwise (m). */
  side: 40_000,
  /** The least height step of a block (m). */
  leastStep: 0.02,
} as const;

/** What a walker can do; every figure is its game's (D-700). */
export interface WalkLimits {
  /** The steepest climb along a move, and the steepest ground it stands on (rise over run). */
  climb: number;
  stand: number;
  /** Water deeper than this is not waded (m). */
  wade: number;
  /** Half the footprint the stand is read over (m). */
  footprint: number;
}

/** Slope classes: the first four are climbed straight up. */
export const SLOPE_CLASS = {
  /** Under 10°, 20° and 30°, and up to the climb limit. */
  flat: 0,
  gentle: 1,
  hilly: 2,
  steep: 3,
  /** Stood on, and crossed at a slant: over the climb limit along its fall line. */
  slant: 4,
  /** A body slides off it, up to 60°, and beyond. */
  slide: 5,
  cliff: 6,
  /** The ground was not known. */
  unknown: 7,
} as const;
export const SLOPE_CLASS_NAMES = [
  'flat',
  'gentle',
  'hilly',
  'steep',
  'slant',
  'slide',
  'cliff',
  'unknown',
] as const;
export type SlopeClassName = (typeof SLOPE_CLASS_NAMES)[number];
const FLAT = exact.tan(10 * DEG);
const GENTLE = exact.tan(20 * DEG);
const HILLY = exact.tan(30 * DEG);
const CLIFF = exact.tan(60 * DEG);

/** The class of a slope (rise over run of the full gradient). */
export function slopeClass(slope: number, limits: Pick<WalkLimits, 'climb' | 'stand'>): number {
  const c = SLOPE_CLASS;
  if (Number.isNaN(slope)) return c.unknown;
  if (slope > limits.stand) return slope > CLIFF ? c.cliff : c.slide;
  if (slope > limits.climb) return c.slant;
  return slope > HILLY ? c.steep : slope > GENTLE ? c.hilly : slope > FLAT ? c.gentle : c.flat;
}

/** Water classes: none, waded, and over the limit (swum, by a walker that can). */
export const WATER_CLASS = { dry: 0, wade: 1, deep: 2 } as const;

/** The shares of a cell that are blocked, by code: the least that is not under the share asked. */
export const BLOCKED_SHARES = [0, 0.005, 0.01, 0.02, 0.08, 0.3, 0.6, 1] as const;
export function blockedCode(share: number): number {
  let k = 0;
  while (k < BLOCKED_SHARES.length - 1 && BLOCKED_SHARES[k]! < share - 1e-9) k++;
  return k;
}

export const packCell = (slope: number, water: number, blocked: number): number =>
  slope | (water << 3) | (blocked << 5);

/** A link off the grid: a way through or over what the ground does not carry. */
export interface WalkLink {
  kind: 'tunnel' | 'bridge' | 'ford';
  /** The cells at its two ends. */
  a: number;
  b: number;
  /** Its line from a to b: unit directions, and the heights walked on (m). */
  points: Float64Array;
  heights: Float32Array;
  /** Its length (m), and what it rises from a to b and from b to a (m). */
  length: number;
  up: number;
  down: number;
}

export interface WalkFieldData {
  version: number;
  /** The region's middle (unit direction) and the planet's radius (m). */
  center: [number, number, number];
  radius: number;
  limits: WalkLimits;
  /** The cell's side (m). Cell (i, j) lies `ox + i` and `oy + j` cells east and north of the middle. */
  cell: number;
  ox: number;
  oy: number;
  /** Cells per row and rows, both whole blocks. */
  w: number;
  h: number;
  /** `packCell` per cell, row by row, and its height over its block's base in the block's steps. */
  cells: Uint8Array;
  rise: Uint8Array;
  /** Per block: the base height and the step (m). */
  base: Float32Array;
  step: Float32Array;
  links: WalkLink[];
}

/** The bytes a field holds, its links' lines included. */
export function walkFieldBytes(f: WalkFieldData): number {
  let n = f.cells.byteLength + f.rise.byteLength + f.base.byteLength + f.step.byteLength;
  for (const l of f.links) n += l.points.byteLength + l.heights.byteLength;
  return n;
}

/** Reads a field. */
export class WalkField {
  readonly frame: SettlementFrame;
  private readonly at: [number, number, number] = [0, 0, 0];

  constructor(readonly data: WalkFieldData) {
    this.frame = new SettlementFrame(data.center, data.radius);
  }

  /** The cell under a direction, −1 outside the region. */
  cellAt(d: Readonly<Vec3d>): number {
    const [x, y] = this.frame.toPlane(d.x, d.y, d.z);
    return this.cellOf(x, y);
  }

  /** The cell at a place of the region's plane (m east and north of its middle), −1 outside. */
  cellOf(x: number, y: number): number {
    const f = this.data;
    const i = Math.floor(x / f.cell) - f.ox;
    const j = Math.floor(y / f.cell) - f.oy;
    return i >= 0 && j >= 0 && i < f.w && j < f.h ? j * f.w + i : -1;
  }

  /** A cell's middle in the plane (m), and as a unit direction. */
  x(c: number): number {
    const f = this.data;
    return (f.ox + (c % f.w) + 0.5) * f.cell;
  }
  y(c: number): number {
    const f = this.data;
    return (f.oy + Math.floor(c / f.w) + 0.5) * f.cell;
  }
  direction(c: number, out: Vec3d): Vec3d {
    this.frame.toSphere(this.x(c), this.y(c), this.at);
    return out.set(this.at[0], this.at[1], this.at[2]);
  }

  /** The ground's height at a cell (m), to within its block's step. */
  height(c: number): number {
    const f = this.data;
    const i = c % f.w;
    const j = (c - i) / f.w;
    const b = Math.floor(j / WALK_FIELD.block) * (f.w / WALK_FIELD.block);
    const k = b + Math.floor(i / WALK_FIELD.block);
    return f.base[k]! + f.rise[c]! * f.step[k]!;
  }

  /** `SLOPE_CLASS`, `WATER_CLASS` and the share blocked (0 to 1). */
  slope(c: number): number {
    return this.data.cells[c]! & 7;
  }
  water(c: number): number {
    return (this.data.cells[c]! >> 3) & 3;
  }
  blocked(c: number): number {
    return BLOCKED_SHARES[this.data.cells[c]! >> 5]!;
  }
}

/**
 * The part of a field between two places and `margin` m round them, in whole blocks, with the
 * links that lie in it: what a search needs is copied to a worker, not the region.
 */
export function cropField(
  f: WalkFieldData,
  a: readonly [number, number],
  b: readonly [number, number],
  margin: number,
): WalkFieldData {
  const B = WALK_FIELD.block;
  const lo = (v: number, o: number, n: number) =>
    Math.max(0, Math.min(n / B - 1, Math.floor((Math.floor(v / f.cell) - o) / B))) * B;
  const i0 = lo(Math.min(a[0], b[0]) - margin, f.ox, f.w);
  const j0 = lo(Math.min(a[1], b[1]) - margin, f.oy, f.h);
  const w = lo(Math.max(a[0], b[0]) + margin, f.ox, f.w) + B - i0;
  const h = lo(Math.max(a[1], b[1]) + margin, f.oy, f.h) + B - j0;
  const cells = new Uint8Array(w * h);
  const rise = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) {
    const o = (j0 + j) * f.w + i0;
    cells.set(f.cells.subarray(o, o + w), j * w);
    rise.set(f.rise.subarray(o, o + w), j * w);
  }
  const bw = w / B;
  const bh = h / B;
  const base = new Float32Array(bw * bh);
  const step = new Float32Array(bw * bh);
  for (let j = 0; j < bh; j++) {
    const o = ((j0 / B + j) * f.w) / B + i0 / B;
    base.set(f.base.subarray(o, o + bw), j * bw);
    step.set(f.step.subarray(o, o + bw), j * bw);
  }
  const moved = (c: number): number => {
    const i = (c % f.w) - i0;
    const j = Math.floor(c / f.w) - j0;
    return i >= 0 && j >= 0 && i < w && j < h ? j * w + i : -1;
  };
  const links: WalkLink[] = [];
  for (const l of f.links) {
    const p = moved(l.a);
    const q = moved(l.b);
    if (p >= 0 && q >= 0) links.push({ ...l, a: p, b: q });
  }
  return { ...f, ox: f.ox + i0, oy: f.oy + j0, w, h, cells, rise, base, step, links };
}
