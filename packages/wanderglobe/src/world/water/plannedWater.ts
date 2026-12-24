/**
 * The water plan for readers that take a river index and need no more than where water lies: the
 * source with its streams, the channels' ragged edge, and the segments near a tile.
 */
import * as exact from '../../core/exact';
import type { TileKey } from '../../core/tiles';
import { TILE_TEXELS, tileSampleDirection } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { RIVER_SEGMENT_FIELDS } from '../riverIndex';
import type { RiverSegments } from '../riverIndex';
import { CHANNEL_SECTION } from './channelSection';
import type { SectionSource } from './channelSection';
import { EX, EX_FLAGS, EXTRA_FIELDS, PATTERN_PERIOD } from './types';

const TAU = 2 * Math.PI;

/** The most a drawn edge passes the plan's half-width, as a share of it. */
export const EDGE_REACH = CHANNEL_SECTION.edge[0] + CHANNEL_SECTION.edge[1];

/** The planned water behind a river index, or null for a world without a plan. */
export function plannedSource(rivers: object): SectionSource | null {
  const source = (rivers as { source?: SectionSource }).source;
  return source?.extra ? source : null;
}

/** The half-width's factor at the patterns' clock `turns`: the ragged edge of the sections. */
export function edgeFactor(turns: number, phase: number): number {
  const th = (TAU * turns) / PATTERN_PERIOD;
  const { edge, edgeCycles } = CHANNEL_SECTION;
  return (
    1 +
    edge[0] * exact.sin(th * edgeCycles[0] + TAU * phase) +
    edge[1] * exact.sin(th * edgeCycles[1] + TAU * 3.7 * phase)
  );
}

/** Half the widest channel (m). */
export function widestHalf({ data, count }: RiverSegments): number {
  let widest = 0;
  for (let s = 0; s < count; s++)
    widest = Math.max(
      widest,
      data[s * RIVER_SEGMENT_FIELDS + 6]!,
      data[s * RIVER_SEGMENT_FIELDS + 7]!,
    );
  return widest / 2;
}

/**
 * The segments, streams included, whose edge comes within `margin` m of tile `k`; `half` is the
 * widest channel's half-width. Segments in lakes and the sea have no water of their own and are
 * left out.
 */
export function plannedNear(
  source: SectionSource,
  k: TileKey,
  margin: number,
  half: number,
  radius: number,
): number[] {
  const ids = source.forTile(k, half * (1 + EDGE_REACH) + margin);
  // Read after the call: it may have built streams and moved the arrays.
  const { data } = source.segments;
  const { extra } = source;
  const c = tileSampleDirection(k, TILE_TEXELS / 2, TILE_TEXELS / 2);
  const corner = new Vec3d();
  let size = 0;
  for (const x of [0, TILE_TEXELS])
    for (const y of [0, TILE_TEXELS])
      size = Math.max(size, tileSampleDirection(k, x, y, corner).distanceTo(c));
  return ids.filter((s) => {
    if ((extra[s * EXTRA_FIELDS + EX.type]! & EX_FLAGS.drowned) !== 0) return false;
    const o = s * RIVER_SEGMENT_FIELDS;
    const ux = data[o + 3]! - data[o]!;
    const uy = data[o + 4]! - data[o + 1]!;
    const uz = data[o + 5]! - data[o + 2]!;
    const px = c.x - data[o]!;
    const py = c.y - data[o + 1]!;
    const pz = c.z - data[o + 2]!;
    const l2 = Math.max(1e-30, ux * ux + uy * uy + uz * uz);
    const t = Math.min(1, Math.max(0, (px * ux + py * uy + pz * uz) / l2));
    const gap = exact.hypot(px - t * ux, py - t * uy, pz - t * uz);
    const w = Math.max(data[o + 6]!, data[o + 7]!) / 2;
    return (gap - size) * radius <= w * (1 + EDGE_REACH) + margin;
  });
}
