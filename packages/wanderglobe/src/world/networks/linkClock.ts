/**
 * Where the alignment's wall time goes (WP-2.174a), as two phases of the timing report: the roads,
 * then the footpaths, game trails and tracks. Every moment is counted once: as a river lookup while the main
 * thread does one, else as ground tiles while the GPU makes some, else as waiting for the workers
 * alone. So each phase's stages add up to its wall time, and the two phases to the alignment's. What
 * the workers do meanwhile is summed over the pool and listed beside the stages, not among them.
 */
import type { TimingPhase } from '../timingReport';

type Kind = 'rivers' | 'tiles' | 'workers';

interface Part {
  ms: Record<Kind, number>;
  /** Links laid now, and those a visit before had laid. */
  laid: number;
  kept: number;
}

const part = (): Part => ({ ms: { rivers: 0, tiles: 0, workers: 0 }, laid: 0, kept: 0 });

/** What the pool's workers spent on a kind of link, summed over them (ms). */
export interface PoolWork {
  /** Routing by network (`NETWORK`). */
  planMs: readonly [number, number, number];
  /** The roads' profiles: their ground, and the design with the structures; the slowest road's two. */
  groundMs: number;
  profileMs: number;
  slowestMs: number;
}

export class LinkClock {
  readonly roads = part();
  readonly paths = part();
  private now = this.roads;
  private lookups = 0;
  private tiles = 0;
  private last: number;

  constructor(private readonly clock: () => number = () => performance.now()) {
    this.last = clock();
  }

  private tick(): void {
    const t = this.clock();
    const kind: Kind = this.lookups > 0 ? 'rivers' : this.tiles > 0 ? 'tiles' : 'workers';
    this.now.ms[kind] += t - this.last;
    this.last = t;
  }

  /** Times a call that makes ground tiles on the GPU. */
  async ground<T>(make: () => Promise<T>): Promise<T> {
    this.tick();
    this.tiles++;
    try {
      return await make();
    } finally {
      this.tick();
      this.tiles--;
    }
  }

  /** Times a river lookup on the main thread. */
  lookup<T>(look: () => T): T {
    this.tick();
    this.lookups++;
    try {
      return look();
    } finally {
      this.tick();
      this.lookups--;
    }
  }

  /** The last road is laid: the paths' time begins. Those begun beside the last roads are in the roads'. */
  roadsDone(): void {
    this.tick();
    this.now = this.paths;
  }

  /** The two phases, now that all is laid; `work` is the pool's. */
  phases(workers: number, work: PoolWork): TimingPhase[] {
    this.tick();
    const phase = (
      name: string,
      { ms, laid, kept }: Part,
      tiles: string,
      beside: TimingPhase['beside'],
    ): TimingPhase => ({
      phase: `${name} (${laid} on ${workers} workers)`,
      stages: [
        { stage: tiles, ms: ms.tiles },
        { stage: 'river lookups (main thread)', ms: ms.rivers },
        { stage: 'waiting for the workers alone', ms: ms.workers },
      ],
      beside,
      ...(kept > 0 ? { note: `${kept} more kept from a visit that ended among them` } : {}),
    });
    return [
      phase('Roads', this.roads, 'data tiles, 12 km (GPU)', [
        { stage: 'routing', ms: work.planMs[0] },
        { stage: 'ground under the profiles', ms: work.groundMs },
        { stage: 'profiles and structures', ms: work.profileMs },
        { stage: 'of these, the slowest road', ms: work.slowestMs },
      ]),
      phase('Footpaths, game trails and tracks', this.paths, 'tiles of 24 km (GPU)', [
        { stage: 'routing', ms: work.planMs[1] },
        { stage: 'routing the tracks', ms: work.planMs[2] },
      ]),
    ];
  }
}
