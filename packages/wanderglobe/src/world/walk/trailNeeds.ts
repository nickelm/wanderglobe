/**
 * When a trail up a peak may be laid (WP-2.124a): once every road and footpath its searches may
 * read is in the record. A search reads the lines in its box and the ground they change, so a
 * trail laid before one of them would not be the trail laid after it. Today the roads and
 * footpaths are all laid as the world opens; the check is for footpaths laid later. Another trail
 * is never read (`NearLines`), so none is waited for.
 */
import { tileKeyString } from '../../core/tiles';
import type { WorldGraph } from '../graph/graph';
import { linksByLine } from '../networks/alignments';
import type { Alignments } from '../networks/alignments';
import { PROFILE_GROUND_LEVEL } from '../networks/fineGround';
import { NETWORK } from '../networks/link';
import type { LinkTask } from '../networks/link';
import { linkTasks } from '../networks/tasks';
import { taskTiles } from '../networks/tileHeights';
import { tilesUnder } from './build';
import { boxOf } from './trailPair';
import type { Pair } from './trailPair';

/** How far beside its search band a road may change the ground, by its banks (m). */
const BESIDE = 500;

export class TrailNeeds {
  /** The roads and footpaths of the graph that the record lacks, each with the tiles it may cross. */
  private readonly missing: { task: LinkTask; tiles: Set<string> }[];

  constructor(graph: WorldGraph, radius: number, alignments: Alignments | null) {
    const laid = {
      [NETWORK.Road]: alignments && linksByLine(alignments, NETWORK.Road),
      [NETWORK.Path]: alignments && linksByLine(alignments, NETWORK.Path),
    };
    this.missing = linkTasks(graph, radius, { paths: true })
      .filter((t) => !laid[t.network]?.has(t.line))
      .map((task) => ({
        task,
        tiles: new Set(taskTiles(task, radius, PROFILE_GROUND_LEVEL).map(tileKeyString)),
      }));
  }

  /** The roads and footpaths still to be laid before a pair's trail; none, and it may be laid. */
  of(pair: Pair): LinkTask[] {
    if (this.missing.length === 0) return [];
    const box = tilesUnder(pair.frame, ...boxOf(pair), BESIDE);
    return this.missing
      .filter(({ tiles }) => [...tiles].some((k) => box.has(k)))
      .map(({ task }) => task);
  }
}
