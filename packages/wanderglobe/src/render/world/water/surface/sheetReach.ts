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
import { CHANNEL_SECTION, raggedEdge } from '../../../../world/water/channelSection';
import { segmentDistance, tileCap } from '../../../../world/water/segmentBins';
import { EX, EX_FLAGS, EXTRA_FIELDS } from '../../../../world/water/types';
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

/** How far from a tile, `n` cells of `cell` m wide, `sheetReach` asks `channelsNear` (m). */
export const reachMargin = (cell: number): number => WATER_DATA.pad * cell;
/** How far from its middle it asks for ponds (m). */
export const reachPonds = (n: number, cell: number): number =>
  0.75 * (n + 2 * WATER_DATA.pad) * cell;
/** How far from a tile `openShore` asks `channelsNear` (m). */
export const SHORE_MARGIN = 0.5 * CHANNEL_SECTION.widest + 12;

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

  const ids = channelsNear(k, input, reachMargin(cell));
  const { data } = input.source.segments;
  const d = new Vec3d();
  for (const s of ids) {
    const o = s * RIVER_SEGMENT_FIELDS;
    const [ax, ay] = place(d.set(data[o]!, data[o + 1]!, data[o + 2]!));
    const [bx, by] = place(d.set(data[o + 3]!, data[o + 4]!, data[o + 5]!));
    mark(ax, ay, bx, by, cells(HALF * Math.max(data[o + 6]!, data[o + 7]!) + REACH.beside));
  }
  const middle = cellDirection(k, n, n / 2, n / 2);
  for (const p of input.pools?.(middle, reachPonds(n, cell)) ?? []) {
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

/** The points `openShore` reads lie this many cells apart. */
const SHORE_STEP = 4;

/**
 * How much of the shore at each cell of tile `k`, `border` cells round it included, is the sea's
 * or a lake's own (0 to 1): none along a channel, whose banks have no surf even where the sea
 * stands in it, and all of it from a little more than the channel's half-width past its bank, since
 * high tide moves the edge outward.
 */
export function openShore(
  k: TileKey,
  n: number,
  border: number,
  input: Pick<WaterDataInput, 'radius' | 'source'>,
): Float32Array {
  const { radius } = input;
  const ids = channelsNear(k, input, SHORE_MARGIN);
  const W = n + 2 * border;
  if (ids.length === 0) return new Float32Array(W * W).fill(1);
  const { data } = input.source.segments;
  // Each channel's reach as a start and a run (m), with its half-width: the loop below is the
  // sheet's longest, points times channels.
  const F = 8;
  const lines = new Float64Array(ids.length * F);
  ids.forEach((s, l) => {
    const o = s * RIVER_SEGMENT_FIELDS;
    let long = 0;
    for (let c = 0; c < 3; c++) {
      lines[l * F + c] = data[o + c]! * radius;
      const run = (lines[l * F + 3 + c] = (data[o + 3 + c]! - data[o + c]!) * radius);
      long += run * run;
    }
    lines[l * F + 6] = 1 / Math.max(long, 1e-9);
    lines[l * F + 7] = 0.5 * Math.max(data[o + 6]!, data[o + 7]!);
  });
  // One step round the tile, too, so that tiles agree along their edges.
  const m = n / SHORE_STEP + 3;
  const share = new Float64Array(m * m);
  const d = new Vec3d();
  const at = (x: number) => (x - 1) * SHORE_STEP - 0.5;
  for (let b = 0, c = 0; b < m; b++)
    for (let a = 0; a < m; a++, c++) {
      cellDirection(k, n, at(a), at(b), d).scale(radius);
      let least = 1;
      for (let l = 0; l < lines.length; l += F) {
        const x = d.x - lines[l]!;
        const y = d.y - lines[l + 1]!;
        const z = d.z - lines[l + 2]!;
        const ex = lines[l + 3]!;
        const ey = lines[l + 4]!;
        const ez = lines[l + 5]!;
        const t = Math.min(1, Math.max(0, (x * ex + y * ey + z * ez) * lines[l + 6]!));
        const half = lines[l + 7]!;
        const past = Math.sqrt((x - t * ex) ** 2 + (y - t * ey) ** 2 + (z - t * ez) ** 2) - half;
        least = Math.min(least, (past - 8 - 0.4 * half) / (10 + 0.8 * half));
      }
      least = Math.max(0, least);
      share[c] = least * least * (3 - 2 * least);
    }
  const out = new Float32Array(W * W);
  for (let j = 0, q = 0; j < W; j++)
    for (let i = 0; i < W; i++, q++) {
      const x = (i - border + 0.5) / SHORE_STEP + 1;
      const y = (j - border + 0.5) / SHORE_STEP + 1;
      const a = Math.floor(x);
      const b = Math.floor(y);
      const o = b * m + a;
      const lo = share[o]! + (share[o + 1]! - share[o]!) * (x - a);
      const hi = share[o + m]! + (share[o + m + 1]! - share[o + m]!) * (x - a);
      out[q] = lo + (hi - lo) * (y - b);
    }
  return out;
}

/** How the channels lie on the cells of a face. */
export interface FallWater {
  /** Distance past the nearest channel's edge (m), negative within it; far off where none is. */
  past: Float32Array;
  /** That channel's half-width (m), 0 where no fall is near. */
  half: Float32Array;
  /** The lip's and the foot's level (m) of the fall that reaches the cell; `upper` under `lower`: none. */
  upper: Float32Array;
  lower: Float32Array;
}
/** A fall whose edge lies within this (m) of a cell reaches it, and within this many cells. */
const BESIDE_FALL = [6, 2.5] as const;
/** To each side of a fall its rivers' water comes down within this many of its half-widths. */
const BROADER = 2.5;
/** Water that falls more than this (m/m) along its channel is a fall, whatever the plan calls it. */
const FALLING = 1;

/**
 * The channels on the cells marked in `steep` of tile `k`, `border` cells round it included, by the
 * edge the terrain paints a fall to: the distance to the channel's line against its ragged
 * half-width, whatever the ground does.
 */
export function fallWater(
  k: TileKey,
  n: number,
  border: number,
  input: Pick<WaterDataInput, 'radius' | 'source'>,
  steep: ArrayLike<number>,
): FallWater {
  const { radius, source } = input;
  const W = n + 2 * border;
  const count = W * W;
  const out: FallWater = {
    past: new Float32Array(count).fill(1e6),
    half: new Float32Array(count),
    upper: new Float32Array(count).fill(-1e6),
    lower: new Float32Array(count).fill(1e6),
  };
  let any = false;
  for (let q = 0; q < count && !any; q++) any = steep[q] === 1;
  if (!any) return out;
  const cell = ((Math.PI / 2) * radius) / (n * 2 ** k.level);
  const ids = channelsNear(k, input, reachMargin(cell));
  // Read after the listing, which may build streams.
  const { data } = source.segments;
  const { extra } = source;
  const falls = ids.map((s) => {
    const o = s * RIVER_SEGMENT_FIELDS;
    if ((extra[s * EXTRA_FIELDS + EX.type]! & EX_FLAGS.fall) !== 0) return true;
    const [x, y, z] = [0, 1, 2].map((a) => data[o + 3 + a]! - data[o + a]!) as [
      number,
      number,
      number,
    ];
    const run = Math.sqrt(x * x + y * y + z * z) * radius;
    return Math.abs(data[o + 10]! - data[o + 11]!) > FALLING * run;
  });
  if (!falls.includes(true)) return out;
  const beside = Math.max(BESIDE_FALL[0], BESIDE_FALL[1] * cell);
  const d = new Vec3d();
  for (let q = 0; q < count; q++) {
    if (!steep[q]) continue;
    cellDirection(k, n, (q % W) - border, Math.floor(q / W) - border, d);
    for (let l = 0; l < ids.length; l++) {
      const s = ids[l]!;
      const o = s * RIVER_SEGMENT_FIELDS;
      const e = s * EXTRA_FIELDS;
      if ((extra[e + EX.type]! & EX_FLAGS.dry) !== 0) continue;
      const ux = data[o + 3]! - data[o]!;
      const uy = data[o + 4]! - data[o + 1]!;
      const uz = data[o + 5]! - data[o + 2]!;
      const px = d.x - data[o]!;
      const py = d.y - data[o + 1]!;
      const pz = d.z - data[o + 2]!;
      const long = Math.max(ux * ux + uy * uy + uz * uz, 1e-30);
      const along = (px * ux + py * uy + pz * uz) / long;
      const t = Math.min(1, Math.max(0, along));
      const far = Math.sqrt((px - t * ux) ** 2 + (py - t * uy) ** 2 + (pz - t * uz) ** 2) * radius;
      const line = 0.5 * (data[o + 6]! + (data[o + 7]! - data[o + 6]!) * t);
      const least = far - 1.2 * line;
      // The reaches above and below a fall can be wider than the plan's fall between them, and
      // their water comes down beside it, on a face that need not stand square to its line.
      const ahead = Math.abs(along - t) * Math.sqrt(long) * radius;
      const over = falls[l] && far <= BROADER * line && ahead <= beside + 0.5 * far;
      if (least > beside && least > out.past[q]! && !over) continue;
      const turns = extra[e + EX.turnsA]! + (extra[e + EX.turnsB]! - extra[e + EX.turnsA]!) * t;
      const half = line * raggedEdge(turns, extra[e + EX.phase]!);
      const past = far - half;
      if (past < out.past[q]!) {
        out.past[q] = past;
        out.half[q] = half;
      }
      if (!falls[l] || (past > beside && !over)) continue;
      out.upper[q] = Math.max(out.upper[q]!, data[o + 10]!, data[o + 11]!);
      out.lower[q] = Math.min(out.lower[q]!, data[o + 10]!, data[o + 11]!);
    }
    // The same in every tile, whether it knows of another fall or not.
    if (out.upper[q]! < out.lower[q]!) out.half[q] = 0;
  }
  return out;
}
