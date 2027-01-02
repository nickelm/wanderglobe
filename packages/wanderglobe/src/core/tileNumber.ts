/**
 * Tiles as whole numbers, for tables built from millions of points: `tileForDirection` makes a key
 * object and `tileKeyString` a string for each, and the garbage of a world's rivers, roads and
 * paths came to tens of gigabytes while its scenes were built (WP-2.153).
 */
import { directionToCubeFace } from './coords';
import type { CubeFaceUv } from './coords';
import type { TileKey } from './tiles';
import type { Vec3d } from './vec3d';

/** Deepest level whose tiles number below 2³¹. */
export const MAX_NUMBERED_LEVEL = 14;

const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };

/** The number of tile (`face`, `level`, `x`, `y`): unique over all levels to MAX_NUMBERED_LEVEL. */
export function tileNumberOf(face: number, level: number, x: number, y: number): number {
  const size = 1 << level;
  // The tiles of all shallower levels come first: 6 (4^level − 1) / 3.
  return 2 * (size * size - 1) + (face * size + y) * size + x;
}

/** The number of tile `t`. */
export function tileNumber(t: TileKey): number {
  return tileNumberOf(t.face, t.level, t.x, t.y);
}

/** The number of `tileForDirection(d, level)`, without making the tile. */
export function tileNumberAt(d: Readonly<Vec3d>, level: number): number {
  directionToCubeFace(d, uv);
  const size = 1 << level;
  const x = Math.min(size - 1, Math.max(0, Math.floor(uv.u * size)));
  const y = Math.min(size - 1, Math.max(0, Math.floor(uv.v * size)));
  return tileNumberOf(uv.face, level, x, y);
}

/**
 * The number of the tile at `level` that holds every direction within `angle` (rad) of unit
 * direction `d`, or −1 where `d` lies too near the tile's edge to say so. A face coordinate's angle
 * turns about one of the face's axes, at most √2 times as fast as the direction moves (at the
 * middle of the edges that axis meets); the margin is a little wider, so the answer holds in
 * floating point.
 */
export function tileNumberWithin(d: Readonly<Vec3d>, level: number, angle: number): number {
  directionToCubeFace(d, uv);
  const size = 1 << level;
  const x = uv.u * size;
  const y = uv.v * size;
  const i = Math.floor(x);
  const j = Math.floor(y);
  const m = angle * size * WITHIN_MARGIN + 1e-9 * size;
  if (x - i < m || i + 1 - x < m || y - j < m || j + 1 - y < m) return -1;
  return tileNumberOf(uv.face, level, i, j);
}

/** √2 widened to 1.45, over the π/2 a face spans. */
const WITHIN_MARGIN = 1.45 / (Math.PI / 2);
