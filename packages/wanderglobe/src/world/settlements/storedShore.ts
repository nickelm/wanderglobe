/**
 * The drawn shore round every settlement laid out in wards, kept with its world (WP-2.175): the
 * planner asks the exact kernel how high the ground stands over the water (`shore.ts`), and a stored
 * world would compile that kernel, 25 s on some drivers, for the first such town a player comes to.
 *
 * A plan asks one thing of these heights: whether a point between four samples lies under water
 * (`shoreWater`). So a height is kept to the bit where a cell has both wet and dry corners, and only
 * its side of the water elsewhere; every answer is the same.
 */
import { TILE_STRIDE, tileKeyString } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { SETTLEMENT_PILES } from '../graph/graph';
import type { SettlementWorld } from './fromGraph';
import type { Style } from './types';
import { packFor } from './grown/packs';
import { nearWater, shoreKeys } from './shore';
import type { Freeboard, ShoreTile } from './shore';

/** Bump whenever the shore's tiles, what is kept of them or which settlements ask changes. */
export const SHORES_VERSION = 1;

/** One settlement's tile: a bit a sample, 1 on dry land, and the heights along the shore. */
interface PackedShore {
  key: TileKey;
  dry: Uint8Array;
  /** The heights (m) of the samples of mixed cells, in the samples' order. */
  line: Float32Array;
}

/** Every settlement's tiles, by its index in the graph; plain data. */
export type PackedShores = Map<number, PackedShore[]>;

const S = TILE_STRIDE;

/** Which samples are corners of a cell with both wet and dry ones. */
function onTheLine(dry: (i: number) => boolean): Uint8Array {
  const on = new Uint8Array(S * S);
  for (let y = 0; y + 1 < S; y++)
    for (let x = 0; x + 1 < S; x++) {
      const i = y * S + x;
      const n = +dry(i) + +dry(i + 1) + +dry(i + S) + +dry(i + S + 1);
      if (n > 0 && n < 4) on[i] = on[i + 1] = on[i + S] = on[i + S + 1] = 1;
    }
  return on;
}

export function packShore({ key, height }: ShoreTile): PackedShore {
  const dry = new Uint8Array(Math.ceil((S * S) / 8));
  for (let i = 0; i < S * S; i++) if (height[i]! > 0) dry[i >> 3]! |= 1 << (i & 7);
  const on = onTheLine((i) => height[i]! > 0);
  return { key, dry, line: Float32Array.from(height.subarray(0, S * S).filter((_, i) => on[i])) };
}

export function unpackShore({ key, dry, line }: PackedShore): ShoreTile {
  const isDry = (i: number): boolean => ((dry[i >> 3]! >> (i & 7)) & 1) === 1;
  const on = onTheLine(isDry);
  const height = new Float32Array(S * S);
  for (let i = 0, k = 0; i < S * S; i++) height[i] = on[i] ? line[k++]! : isDry(i) ? 1 : -1;
  return { key, height };
}

/** Settlement `i`'s tiles `keys` as they were kept; null where any of them was not. */
export function keptShore(
  shores: PackedShores,
  i: number,
  keys: readonly TileKey[],
): ShoreTile[] | null {
  const own = new Map(shores.get(i)?.map((t) => [tileKeyString(t.key), t]));
  const got = keys.map((k) => own.get(tileKeyString(k)));
  return got.every((t) => t !== undefined) ? got.map(unpackShore) : null;
}

/** How many settlements are asked for at once. */
const AT_ONCE = 16;

/** The shores of every settlement of `w` that is laid out in wards near water. */
export async function shoresOf(
  w: SettlementWorld,
  freeboard: Freeboard,
  cancelled: () => boolean = () => false,
): Promise<PackedShores> {
  const { cells, flags } = w.graph.settlements;
  const near: number[] = [];
  for (let i = 0; i < cells.length; i++) {
    const piles = (flags[i]! & SETTLEMENT_PILES) !== 0;
    if (packFor({ style: w.styles[i] as Style, piles }) === null && nearWater(w, i)) near.push(i);
  }
  const out: PackedShores = new Map();
  for (let k = 0; k < near.length && !cancelled(); k += AT_ONCE)
    await Promise.all(
      near.slice(k, k + AT_ONCE).map(async (i) => {
        out.set(i, (await freeboard(i, shoreKeys(w, i))).map(packShore));
      }),
    );
  return out;
}
