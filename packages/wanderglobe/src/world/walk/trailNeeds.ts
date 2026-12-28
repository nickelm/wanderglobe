/**
 * When a trail up a peak may be laid (WP-2.124a): once every road and footpath its searches may
 * read is in the record. A search reads the lines in its box and the ground they change, so a
 * trail laid before one of them would not be the trail laid after it. The roads are laid as the
 * world opens, the footpaths after it (WP-2.174b). Another trail is never read (`NearLines`), so
 * none is waited for; nor is a track (WP-2.191a), which is laid after both.
 */
import * as exact from '../../core/exact';
import { tileKeyString } from '../../core/tiles';
import { KM } from '../../core/units';
import { Vec3d } from '../../core/vec3d';
import type { WorldGraph } from '../graph/graph';
import { linksByLine } from '../networks/alignments';
import type { Alignments } from '../networks/alignments';
import { PROFILE_GROUND_LEVEL } from '../networks/fineGround';
import { NETWORK } from '../networks/link';
import type { LinkTask, Network } from '../networks/link';
import { linkTasks } from '../networks/tasks';
import { taskOff, taskTiles } from '../networks/tileHeights';
import { tilesUnder } from './build';
import { boxOf } from './trailPair';
import type { Pair } from './trailPair';

/** How far beside its search band a road may change the ground, by its banks (m). */
const BESIDE = 500;

/** Farther than this no point of one level-6 tile lies from another (m). */
const ACROSS_TILE = 20 * KM;

export class TrailNeeds {
  /** The roads and footpaths of the graph that the record lacks. */
  private readonly missing: LinkTask[];
  /** The tiles each may cross, listed for those near a pair that was asked about. */
  private readonly tiles = new Map<LinkTask, string[]>();

  constructor(
    graph: WorldGraph,
    private readonly radius: number,
    alignments: Alignments | null,
  ) {
    const laid: Partial<Record<Network, Map<number, number> | null>> = {
      [NETWORK.Road]: alignments && linksByLine(alignments, NETWORK.Road),
      [NETWORK.Path]: alignments && linksByLine(alignments, NETWORK.Path),
    };
    this.missing = linkTasks(graph, radius, { paths: true }).filter(
      (t) => !laid[t.network]?.has(t.line),
    );
  }

  /** The roads and footpaths still to be laid before a pair's trail; none, and it may be laid. */
  of(pair: Pair): LinkTask[] {
    if (this.missing.length === 0) return [];
    const [x0, y0, x1, y1] = boxOf(pair);
    const middle = new Vec3d(...pair.frame.toSphere((x0 + x1) / 2, (y0 + y1) / 2));
    const far = exact.hypot(x1 - x0, y1 - y0) / 2 + 2 * BESIDE + ACROSS_TILE;
    const near = this.missing.filter((t) => taskOff(t, middle, this.radius) <= far);
    if (near.length === 0) return [];
    const box = tilesUnder(pair.frame, x0, y0, x1, y1, BESIDE);
    return near.filter((t) => this.under(t).some((k) => box.has(k)));
  }

  private under(task: LinkTask): string[] {
    let keys = this.tiles.get(task);
    if (!keys)
      this.tiles.set(
        task,
        (keys = taskTiles(task, this.radius, PROFILE_GROUND_LEVEL).map(tileKeyString)),
      );
    return keys;
  }
}
