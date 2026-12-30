/**
 * A pool of alignment workers: one per core but one, at most
 * eight. `plan` and `profile` hand a link's two steps (WP-2.93a) to the least busy worker,
 * `seams` a task of the portals' seams (WP-2.96b) and `checks` the record's cheap checks (WP-2.99);
 * `dispose` ends them all.
 */
import { ORGANIC_SWITCHES } from '../world/networks/organicRoads';
import type { WorldSeed } from '../core/rng';
import { planBuffers, ROUTER_GROUND } from '../world/networks/fineGround';
import { NETWORK } from '../world/networks/link';
import type { DrawnTile } from '../world/networks/fineGround';
import type { AlignedLink, LinkPlan, LinkTask } from '../world/networks/link';
import type { TaskRivers } from '../world/networks/riverCrossings';
import type { SeamTask, SeamTaskResult } from '../world/networks/seamBake';
import type { TileGround } from '../world/networks/tileHeights';
import type { CheckRow, RecordChecksInput } from '../world/networks/worldChecks';
import type { AlignRequest, AlignResponse } from './alignment.worker';
import { workerFromBase } from '../core/assets';

interface Slot {
  worker: Worker;
  busy: number;
}

/**
 * The most workers a pool takes by default: one per hardware thread but the main thread's,
 * up to this. More workers bought 3% on a 24-thread laptop: the GPU's tile synthesis, which
 * they share, sets the pace (D-085).
 */
export const ALIGN_POOL_MAX = 8;

/** The workers a pool has by default on this machine. */
export const alignPoolSize = (): number =>
  Math.max(1, Math.min(ALIGN_POOL_MAX, (navigator.hardwareConcurrency || 4) - 1));

type Waiting = {
  resolve: (r: LinkPlan | AlignedLink | SeamTaskResult | CheckRow[]) => void;
  reject: (e: Error) => void;
  slot: Slot;
};

/** The pools whose workers are running, for `AlignmentPool.disposeAll`. */
const live = new Set<AlignmentPool>();

export class AlignmentPool {
  /** Ends every pool's workers (the page closing, D-642). */
  static disposeAll(): void {
    for (const pool of [...live]) pool.dispose();
  }

  readonly size: number;
  private readonly slots: Slot[] = [];
  private readonly waiting = new Map<number, Waiting>();
  private nextId = 1;
  /** Height lookups that fell outside the tiles sent (should stay 0). */
  missing = 0;
  /** Time the workers spent planning links, by network: roads, paths, tracks, old ways (ms). */
  readonly planMs: [number, number, number, number] = [0, 0, 0, 0];
  /** Time the workers spent reading the profile's ground, and designing profiles (ms). */
  groundMs = 0;
  profileMs = 0;
  /** The slowest link's ground and profile (ms). */
  slowestMs = 0;

  /** Whether the roads' plans wobble (WP-2.104a, `ORGANIC_SWITCHES.wobble`, off by default; `?roadWobble=1`). */
  wobble = ORGANIC_SWITCHES.wobble;

  constructor(
    readonly radius: number,
    readonly seed: WorldSeed,
    size = alignPoolSize(),
  ) {
    this.size = size;
    live.add(this);
    for (let i = 0; i < size; i++) {
      const worker =
        workerFromBase('alignment') ??
        new Worker(new URL('./alignment.worker.ts', import.meta.url), {
          type: 'module',
        });
      const slot: Slot = { worker, busy: 0 };
      worker.onmessage = (e: MessageEvent<AlignResponse>) => {
        const w = this.waiting.get(e.data.id);
        if (!w) return;
        this.waiting.delete(e.data.id);
        w.slot.busy--;
        if ('error' in e.data) w.reject(new Error(e.data.error));
        else {
          this.missing += e.data.missing;
          if ('checks' in e.data) w.resolve(e.data.checks);
          else if ('seams' in e.data) w.resolve(e.data.seams);
          else if ('link' in e.data) {
            const l = e.data.link;
            const ms = (l.groundMs ?? 0) + (l.profileMs ?? 0);
            this.groundMs += l.groundMs ?? 0;
            this.profileMs += l.profileMs ?? 0;
            this.slowestMs = Math.max(this.slowestMs, ms);
            w.resolve(l);
          } else {
            this.planMs[e.data.plan.network] += e.data.ms;
            w.resolve(e.data.plan);
          }
        }
      };
      worker.onerror = (e) => {
        for (const [id, w] of this.waiting)
          if (w.slot === slot) {
            this.waiting.delete(id);
            w.reject(new Error(`alignment worker failed: ${e.message}`));
          }
      };
      this.slots.push(slot);
    }
  }

  private send<T>(build: (id: number) => AlignRequest, transfer: Transferable[] = []): Promise<T> {
    const slot = this.slots.reduce((a, b) => (b.busy < a.busy ? b : a));
    const id = this.nextId++;
    slot.busy++;
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve: resolve as Waiting['resolve'], reject, slot });
      slot.worker.postMessage(build(id), transfer);
    });
  }

  /**
   * Plans a task over the router's tiles (copied: they stay in the stage's cache): a road's
   * the data tiles under its bands (WP-2.112), a path's the level-5 tiles; with `fine` the data tiles
   * too, for a track over steep hills, routed over the ground with the render detail.
   */
  plan(
    task: LinkTask,
    tiles: [string, TileGround | DrawnTile][],
    rivers: TaskRivers | null,
    fine = false,
  ): Promise<LinkPlan> {
    return this.send((id) => ({
      kind: 'plan',
      id,
      task,
      radius: this.radius,
      seed: this.seed,
      tiles,
      drawn: fine || (ROUTER_GROUND.drawn && task.network === NETWORK.Road),
      detail: fine || ROUTER_GROUND.detail,
      rivers,
    }));
  }

  /** Designs a plan's profile over the drawn ground of its data tiles (the plan is transferred). */
  profile(plan: LinkPlan, tiles: [string, DrawnTile][]): Promise<AlignedLink> {
    return this.send(
      (id) => ({
        kind: 'profile',
        id,
        plan,
        radius: this.radius,
        seed: this.seed,
        tiles,
        wobble: this.wobble,
      }),
      planBuffers(plan),
    );
  }

  /** Traces a task of portals' seams (WP-2.96b); its tiles are copied. */
  seams(task: SeamTask): Promise<SeamTaskResult> {
    return this.send((id) => ({ kind: 'seams', id, task }));
  }

  /** Runs the record's cheap checks (WP-2.99); the record and the seams are copied. */
  checks(input: RecordChecksInput): Promise<CheckRow[]> {
    return this.send((id) => ({ kind: 'checks', id, input }));
  }

  dispose(): void {
    live.delete(this);
    for (const s of this.slots) s.worker.terminate();
    for (const w of this.waiting.values()) w.reject(new Error('alignment pool disposed'));
    this.waiting.clear();
  }
}
