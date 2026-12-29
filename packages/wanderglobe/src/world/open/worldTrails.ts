/**
 * The trails up the peaks of an opened world (WP-2.124a): the layer that lays them on demand, on
 * the world's own ground and tiles, by workers of their own, stored beside the world.
 */
import { WalkWorkers } from '../../workers/walkPool';
import type { WalkRunner } from '../walk/jobs';
import { PeakTrailLayer } from '../walk/trailLayer';
import type { TrailShelf } from '../walk/trailLayer';
import { withoutTracks } from '../networks/alignments';
import type { Alignments } from '../networks/alignments';
import type { WorldStore } from '../worldStore';
import { walkHostOf } from './walkHost';
import type { WalkedWorld } from './walkHost';

/**
 * The layer over `world`; null where no trail can be laid: a world without pairs or without its
 * roads, or one whose ground the search does not read (layer 0, a settled residual). `store` keeps
 * the trails between visits: only for the ground a world always has, not for one a switch changed.
 */
export function trailLayerOf(
  world: WalkedWorld & { key: string },
  o: {
    store: Pick<WorldStore, 'loadTrails' | 'saveTrail'> | null;
    /** What the trails are stored under: the world's key unless its roads have one of their own. */
    on?: string;
    runner?: () => WalkRunner;
    /** The roads and the paths laid so far, where the paths are laid after the opening (WP-2.174b). */
    laid?: () => Alignments;
  },
): PeakTrailLayer | null {
  const { alignments: al, edits, key } = world;
  const { graph } = world.graphWorld;
  if (!graph.peakTrails?.count || !al || edits.deform || edits.residual) return null;
  const { store } = o;
  const shelf: TrailShelf | null = store && {
    on: {
      world: o.on ?? key,
      alignment: al.version,
      wobble: al.wobble ?? false,
      water: al.water ?? 0,
    },
    loadTrails: (keys) => store.loadTrails(keys),
    saveTrail: (record) => store.saveTrail(record),
  };
  return new PeakTrailLayer({
    graph,
    radius: world.params.radius,
    // A trail is laid by the roads and the paths alone, so no track moves it (WP-2.191a).
    host: () => walkHostOf({ ...world, alignments: withoutTracks(o.laid?.() ?? al) }),
    runner: o.runner ?? (() => new WalkWorkers(1)),
    shelf,
  });
}
