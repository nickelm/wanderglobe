/**
 * The water plan on the world graph (D-1003). The coarse pass builds the graph before any river has
 * its form, so it knows neither the falls and lakes nor how wide a river runs; once the plan is
 * made, the graph takes both from it, as it takes the named relief from the eroded world
 * (`geography/finalRelief.ts`):
 *
 * - **Places.** `WorldGraph.water` is the plan's list (`features.ts`), in its fixed order.
 * - **Widths.** Each bridge and crossing site stands at the middle of a coarse cell some 6 km wide,
 *   which its river crosses anywhere. The river is found again among the plan's reaches within one
 *   cell of it: the reach whose bankfull discharge is nearest to the cell's, a cell of distance
 *   counting as much as a factor e. Its width there is the site's. A site with no such river near
 *   (`OTHER_RIVER`) takes the width its discharge gives a plain channel.
 *
 * Where the bridges stand, what they are built of and how the sites score stay as the coarse pass
 * chose them. Repeating the step changes nothing, and without a plan (`?water=0`) it puts the
 * coarse widths back, so a stored graph opens rightly whichever plan it was stored with.
 */
import * as exact from '../../core/exact';
import { tileForDirection } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { bridgeSpan } from '../graph/bridges';
import type { WorldGraph } from '../graph/graph';
import { riverWidth } from '../rivers';
import { RIVER_SEGMENT_FIELDS } from '../riverIndex';
import { bankfullDischarge, channelWidth } from './hydraulics';
import { segmentDistance } from './segmentBins';
import { channelTypeOf, ChannelType, EX, EX_FLAGS, EXTRA_FIELDS } from './types';
import type { WaterIndex } from './waterIndex';

/** Level of the tile the reaches near a site are asked for by: about a coarse cell wide. */
const SITE_LEVEL = 7;
/**
 * A reach whose flood is this many times larger or smaller than the site's is another river: the
 * driest climates' floods are three times those of the discharge alone (`HYDRAULICS.floodArid`).
 */
const OTHER_RIVER = 4;

/**
 * Puts the plan's places and widths on `graph`, in place; `water` null takes them off again.
 * `discharge` is the coarse grid's (m³/s), which the graph was built on.
 */
export function waterOnGraph(
  graph: Pick<WorldGraph, 'water' | 'bridges' | 'crossings' | 'radius' | 'resolution'>,
  water: WaterIndex | null,
  discharge: ArrayLike<number>,
): void {
  graph.water = water ? [...water.places] : [];
  const { bridges, crossings } = graph;
  for (const list of [bridges, crossings])
    for (let i = 0; i < list.cells.length; i++) {
      const q = discharge[list.cells[i]!]!;
      const [x, y, z] = list.points.subarray(3 * i, 3 * i + 3);
      list.riverWidth[i] = water
        ? plannedWidth(water, new Vec3d(x, y, z), q, graph)
        : riverWidth(q);
    }
  for (let i = 0; i < bridges.cells.length; i++)
    bridges.span[i] = bridgeSpan(bridges.riverWidth[i]!);
}

/** The width (m) of the planned river of mean discharge `q` (m³/s) nearest to site `at`. */
function plannedWidth(
  water: WaterIndex,
  at: Vec3d,
  q: number,
  { radius, resolution }: Pick<WorldGraph, 'radius' | 'resolution'>,
): number {
  const { segments } = water;
  const { extra } = water.source;
  const flood = bankfullDischarge(q);
  const cell = ((Math.PI / 2) * radius) / resolution;
  let width = channelWidth(flood);
  let least = Infinity;
  for (const s of water.forTile(tileForDirection(at, SITE_LEVEL), cell, radius)) {
    const o = s * EXTRA_FIELDS;
    const type = extra[o + EX.type]!;
    if ((type & (EX_FLAGS.drowned | EX_FLAGS.fall)) !== 0) continue;
    if (channelTypeOf(type) === ChannelType.Oxbow) continue;
    const away = segmentDistance(segments.data, s, at, radius);
    if (away > cell) continue;
    const off = Math.abs(exact.log(Math.max(extra[o + EX.flood]!, 1e-3) / flood));
    const miss = off + away / cell;
    if (off > exact.log(OTHER_RIVER) || miss >= least) continue;
    least = miss;
    const d = s * RIVER_SEGMENT_FIELDS;
    width = (segments.data[d + 6]! + segments.data[d + 7]!) / 2;
  }
  return width;
}
