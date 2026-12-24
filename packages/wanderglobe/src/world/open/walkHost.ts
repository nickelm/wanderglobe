/**
 * An opened world as the walkability field reads it (WP-2.123): `buildWalkField` and `findWalk`
 * (`/query`) take it, `WalkWorkers` runs their jobs.
 */
import { tileKeyString } from '../../core/tiles';
import { tunnelRecords } from '../networks/tunnels';
import type { WalkHost } from '../walk/build';
import { BUILD_STREAMS } from './openWorld';
import type { OpenedWorld } from './openWorld';

/** What of an opened world a field needs. */
export type WalkedWorld = Pick<
  OpenedWorld,
  | 'params'
  | 'tectonic'
  | 'graphWorld'
  | 'global'
  | 'riverIndex'
  | 'water'
  | 'synth'
  | 'alignments'
  | 'edits'
>;

/**
 * `trimStreams` lets the water's small streams go between two batches of tiles, as the world's own
 * build does. It is for a field built while nothing draws or reads the world: a drawn tile's edits
 * hold the streams they were made with. Without it a region of 40 km keeps the streams of its tiles.
 */
export function walkHostOf(o: WalkedWorld, options: { trimStreams?: boolean } = {}): WalkHost {
  const { params, tectonic, global, alignments } = o;
  const { points, population } = o.graphWorld.graph.settlements;
  return {
    radius: params.radius,
    edits: o.edits,
    rivers: o.riverIndex,
    alignments,
    data: {
      seed: params.seed,
      radius: params.radius,
      relief: {
        geology: global.geology ?? null,
        windEast: tectonic.maps.windEast,
        windNorth: tectonic.maps.windNorth,
        n: tectonic.info.resolution,
        tunnels: (alignments ? tunnelRecords(alignments) : []).map((t) => ({
          points: t.points.map((p): [number, number, number] => [p.x, p.y, p.z]),
          s: [...t.s],
          portals: [t.portals[0], t.portals[1]],
        })),
      },
      settlements: { points, population },
    },
    async synthesize(keys) {
      if (options.trimStreams) o.water?.trimStreams(BUILD_STREAMS);
      const made = new Map((await o.synth.generate(keys)).map((t) => [tileKeyString(t.key), t]));
      return keys.map((k) => made.get(tileKeyString(k))!);
    },
  };
}
