/**
 * Which cells of a tile's lattice can hold water. Reading the drawn ground is the dearest part of
 * a sheet, tens of microseconds a cell, and most cells of a river's tile are hillside: only the
 * blocks of cells marked here are read in full, the rest take the terrain data's own height.
 */
import { projectToCubeFace } from '../../../../core/coords';
import type { CubeFaceUv } from '../../../../core/coords';
import type { TileKey } from '../../../../core/tiles';
import { Vec3d } from '../../../../core/vec3d';
import { RIVER_SEGMENT_FIELDS } from '../../../../world/riverIndex';
import { CHANNEL_SECTION } from '../../../../world/water/channelSection';
import { segmentDistance, tileCap } from '../../../../world/water/segmentBins';
import { cellDirection, WATER_DATA } from '../../../../world/water/waterData';
import type { WaterDataInput } from '../../../../world/water/waterData';

export const REACH = {
  /** Cells per edge of a block. */
  block: 4,
  /** Read past a channel's edge or a pond's (m), and at least this many cells. */
  beside: 8,
  cells: 6,
  /**
   * Heights (m) of the terrain data over the sea or a lake between which a shore may lie: from the
   * depth past which the bed no longer shows to the tides' reach and the relief finer than the data.
   */
  shore: [-25, 9] as const,
};

export interface SheetReach {
  /** Blocks per side. */
  blocks: number;
  /** Per block, 1 where its cells are read in full. */
  near: Uint8Array;
}

/** The terrain's data at a direction: its height and the lake's level there (m, far down if none). */
export interface CoarseGround {
  height(d: Readonly<Vec3d>): number;
  lake(d: Readonly<Vec3d>): number;
}

/** The part of a channel's width its water reaches from its line: half, a bend's push included. */
const HALF = 0.75;

/**
 * The channels whose water comes within `margin` m of tile `k`: half a wide river's bed can lie in
 * a tile that its line, which the source lists it by, never comes near.
 */
export function channelsNear(
  k: TileKey,
  input: Pick<WaterDataInput, 'radius' | 'source'>,
  margin: number,
): number[] {
  const { source, radius } = input;
  const ids = source.forTile(k, CHANNEL_SECTION.widest + margin, radius);
  // Read after the listing, which may build streams.
  const { data } = source.segments;
  const cap = tileCap(k);
  const around = Math.sin(cap.angle) * radius + margin;
  return ids.filter((s) => {
    const o = s * RIVER_SEGMENT_FIELDS;
    const half = HALF * Math.max(data[o + 6]!, data[o + 7]!);
    return segmentDistance(data, s, cap.center, radius) <= around + half;
  });
}

/** The blocks of tile `k`'s `(n + 2·pad)²` cells that channels, ponds, lakes or the sea reach. */
export function sheetReach(
  k: TileKey,
  n: number,
  input: Pick<WaterDataInput, 'radius' | 'source' | 'pools'>,
  coarse: CoarseGround | null,
): SheetReach {
  const { pad } = WATER_DATA;
  const { block } = REACH;
  const width = n + 2 * pad;
  const blocks = Math.ceil(width / block);
  const near = new Uint8Array(blocks * blocks);
  const size = n * 2 ** k.level;
  const cell = ((Math.PI / 2) * input.radius) / size;
  // The lattice's own coordinates of a direction (cells).
  const uv: CubeFaceUv = { face: k.face, u: 0, v: 0 };
  const place = (d: Readonly<Vec3d>): [number, number] => {
    projectToCubeFace(d, k.face, uv);
    return [uv.u * size - k.x * n + pad, uv.v * size - k.y * n + pad];
  };
  // A cell is at least 0.707 of its nominal size, and a block reaches this far from its middle.
  const cells = (m: number) => m / (0.707 * cell) + REACH.cells + 0.75 * block;
  const mark = (ax: number, ay: number, bx: number, by: number, r: number) => {
    const lo = (a: number, b: number) => Math.max(0, Math.floor((Math.min(a, b) - r) / block));
    const hi = (a: number, b: number) =>
      Math.min(blocks - 1, Math.floor((Math.max(a, b) + r) / block));
    const ex = bx - ax;
    const ey = by - ay;
    const long = Math.max(ex * ex + ey * ey, 1e-9);
    for (let y = lo(ay, by); y <= hi(ay, by); y++)
      for (let x = lo(ax, bx); x <= hi(ax, bx); x++) {
        const px = (x + 0.5) * block - ax;
        const py = (y + 0.5) * block - ay;
        const t = Math.min(1, Math.max(0, (px * ex + py * ey) / long));
        if ((px - t * ex) ** 2 + (py - t * ey) ** 2 <= r * r) near[y * blocks + x] = 1;
      }
  };

  const ids = channelsNear(k, input, pad * cell);
  const { data } = input.source.segments;
  const d = new Vec3d();
  for (const s of ids) {
    const o = s * RIVER_SEGMENT_FIELDS;
    const [ax, ay] = place(d.set(data[o]!, data[o + 1]!, data[o + 2]!));
    const [bx, by] = place(d.set(data[o + 3]!, data[o + 4]!, data[o + 5]!));
    mark(ax, ay, bx, by, cells(HALF * Math.max(data[o + 6]!, data[o + 7]!) + REACH.beside));
  }
  const middle = cellDirection(k, n, n / 2, n / 2);
  for (const p of input.pools?.(middle, 0.75 * width * cell) ?? []) {
    const [x, y] = place(d.set(...p.point).normalize());
    mark(x, y, x, y, cells(1.2 * p.radius + REACH.beside));
  }
  if (coarse) {
    const found = new Uint8Array(near.length);
    const at = (x: number) => (x + 0.5) * block - pad - 0.5;
    for (let y = 0; y < blocks; y++)
      for (let x = 0; x < blocks; x++) {
        cellDirection(k, n, at(x), at(y), d);
        const h = coarse.height(d);
        const over = h - Math.max(0, coarse.lake(d));
        if (over > REACH.shore[0] && over < REACH.shore[1]) found[y * blocks + x] = 1;
      }
    // And the blocks round them, for the shore that lies between two readings.
    for (let y = 0; y < blocks; y++)
      for (let x = 0; x < blocks; x++) {
        if (!found[y * blocks + x]) continue;
        for (let b = Math.max(0, y - 1); b <= Math.min(blocks - 1, y + 1); b++)
          for (let a = Math.max(0, x - 1); a <= Math.min(blocks - 1, x + 1); a++)
            near[b * blocks + a] = 1;
      }
  }
  return { blocks, near };
}
