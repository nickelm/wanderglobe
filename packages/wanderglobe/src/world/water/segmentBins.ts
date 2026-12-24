/**
 * Which segments come near a tile: the segments of a pool binned by the level-6 tiles they pass
 * through, and a tile's bounding cap to test them against.
 */
import { directionToCubeFace } from '../../core/coords';
import type { CubeFaceUv } from '../../core/coords';
import {
  neighborTile,
  tileForDirection,
  tileKey,
  tileKeyString,
  tileSampleDirection,
  TILE_TEXELS,
} from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { RIVER_SEGMENT_FIELDS } from '../riverIndex';
import type { RiverSegments } from '../riverIndex';

export const BIN_LEVEL = 6;

const UV: CubeFaceUv = { face: 0, u: 0, v: 0 };

/** A tile's center and its bounding cap's angle, its border samples included. */
export interface TileCap {
  center: Vec3d;
  angle: number;
}

export function tileCap(k: TileKey): TileCap {
  const c = tileSampleDirection(k, TILE_TEXELS / 2, TILE_TEXELS / 2);
  let capCos = 1;
  const corner = new Vec3d();
  for (const sx of [-2, TILE_TEXELS + 2])
    for (const sy of [-2, TILE_TEXELS + 2]) {
      tileSampleDirection(k, sx, sy, corner);
      capCos = Math.min(capCos, c.dot(corner));
    }
  return { center: c, angle: Math.acos(Math.min(1, capCos)) };
}

/** Distance (m) from segment `s` to the cap's center. */
export function segmentDistance(
  d: ArrayLike<number>,
  s: number,
  c: Readonly<Vec3d>,
  radius: number,
  fields: number = RIVER_SEGMENT_FIELDS,
): number {
  const o = s * fields;
  const ax = d[o]!;
  const ay = d[o + 1]!;
  const az = d[o + 2]!;
  const bx = d[o + 3]! - ax;
  const by = d[o + 4]! - ay;
  const bz = d[o + 5]! - az;
  const px = c.x - ax;
  const py = c.y - ay;
  const pz = c.z - az;
  const bb = bx * bx + by * by + bz * bz;
  const t = bb > 0 ? Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / bb)) : 0;
  const x = px - t * bx;
  const y = py - t * by;
  const z = pz - t * bz;
  return Math.sqrt(x * x + y * y + z * z) * radius;
}

export class SegmentBins {
  private readonly bins = new Map<string, number[]>();

  constructor(
    private readonly segments: RiverSegments,
    private readonly radius: number,
  ) {
    const step = ((Math.PI / 2) * radius) / (1 << BIN_LEVEL) / 3;
    const p = new Vec3d();
    const F = segments.fields ?? RIVER_SEGMENT_FIELDS;
    for (let s = 0; s < segments.count; s++) {
      const o = s * F;
      const d = segments.data;
      const len =
        Math.hypot(d[o + 3]! - d[o]!, d[o + 4]! - d[o + 1]!, d[o + 5]! - d[o + 2]!) * radius;
      const cuts = Math.max(1, Math.ceil(len / step));
      let was = '';
      for (let i = 0; i <= cuts; i++) {
        const t = i / cuts;
        p.set(
          d[o]! + (d[o + 3]! - d[o]!) * t,
          d[o + 1]! + (d[o + 4]! - d[o + 1]!) * t,
          d[o + 2]! + (d[o + 5]! - d[o + 2]!) * t,
        );
        const key = tileKeyString(tileForDirection(p, BIN_LEVEL));
        if (key === was) continue;
        was = key;
        let list = this.bins.get(key);
        if (!list) this.bins.set(key, (list = []));
        if (list[list.length - 1] !== s) list.push(s);
      }
    }
  }

  /** Segments within `margin` m of tile `k`'s bounding cap, sorted by id. */
  near(k: TileKey, margin: number): number[] {
    const cap = tileCap(k);
    return this.nearCap(cap, margin, k);
  }

  nearCap(cap: TileCap, margin: number, k: TileKey): number[] {
    const reach = Math.sin(Math.min(1.5, cap.angle)) * this.radius + margin;
    const found = new Set<number>();
    const F = this.segments.fields ?? RIVER_SEGMENT_FIELDS;
    const d = this.segments.data;
    for (const key of this.binsAround(k, margin))
      for (const s of this.bins.get(key) ?? [])
        if (!found.has(s) && segmentDistance(d, s, cap.center, this.radius, F) <= reach)
          found.add(s);
    return [...found].sort((a, b) => a - b);
  }

  /** Segments of the bins within `margin` m of a point: a superset, unsorted. */
  nearPoint(p: Readonly<Vec3d>, margin: number): number[] {
    const out = new Set<number>();
    this.around(p, margin, (s) => out.add(s));
    return [...out];
  }

  /** Visits the segments within `margin` m of a point with their distances; one may come again. */
  around(
    p: Readonly<Vec3d>,
    margin: number,
    visit: (segment: number, distance: number) => void,
  ): void {
    const tile = ((Math.PI / 2) * this.radius) / (1 << BIN_LEVEL);
    const home = tileForDirection(p, BIN_LEVEL);
    // Tiles the margin does not reach from where the point lies in its own: the least a tile
    // measures anywhere on a face is 0.7 of its mean side.
    const { u, v } = directionToCubeFace(p, UV);
    const far = margin / (0.7 * tile);
    const x = u * (1 << BIN_LEVEL) - home.x;
    const y = v * (1 << BIN_LEVEL) - home.y;
    const F = this.segments.fields ?? RIVER_SEGMENT_FIELDS;
    const d = this.segments.data;
    for (let dy = Math.floor(y - far); dy <= Math.floor(y + far); dy++)
      for (let dx = Math.floor(x - far); dx <= Math.floor(x + far); dx++) {
        const list = this.bins.get(tileKeyString(neighborTile(home, dx, dy)));
        if (!list) continue;
        for (const s of list) {
          const off = segmentDistance(d, s, p, this.radius, F);
          if (off <= margin) visit(s, off);
        }
      }
  }

  /** The bins a tile's square plus `margin` may touch. */
  private binsAround(k: TileKey, margin: number): string[] {
    const tile = ((Math.PI / 2) * this.radius) / (1 << BIN_LEVEL);
    if (k.level < BIN_LEVEL) {
      // A coarse tile: its own bins and a ring as wide as the margin.
      const m = 1 << (BIN_LEVEL - k.level);
      const ring = Math.ceil(margin / (0.7 * tile));
      const out = new Set<string>();
      for (let y = 0; y < m; y++)
        for (let x = 0; x < m; x++) {
          const t = tileKey(k.face, BIN_LEVEL, k.x * m + x, k.y * m + y);
          out.add(tileKeyString(t));
          if (x >= ring && y >= ring && x < m - ring && y < m - ring) continue;
          for (let dy = -ring; dy <= ring; dy++)
            for (let dx = -ring; dx <= ring; dx++) out.add(tileKeyString(neighborTile(t, dx, dy)));
        }
      return [...out];
    }
    const s = k.level - BIN_LEVEL;
    const home = tileKey(k.face, BIN_LEVEL, k.x >> s, k.y >> s);
    const ring = Math.max(1, Math.ceil(margin / (0.7 * tile)));
    const out: string[] = [];
    for (let dy = -ring; dy <= ring; dy++)
      for (let dx = -ring; dx <= ring; dx++) out.push(tileKeyString(neighborTile(home, dx, dy)));
    return out;
  }
}
