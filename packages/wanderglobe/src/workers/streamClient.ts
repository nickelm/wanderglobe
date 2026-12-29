/**
 * Main-thread side of the stream workers (`stream.worker.ts`): a few of them for as long as a build
 * lays its roads and terraces, each with a copy of the plan (some 240 MB for a world of 512² cells),
 * ended with them. A job goes to the least busy worker, of those to the one that made the ground
 * beside it, which has its streams still.
 */
import { workerFromBase } from '../core/assets';
import type { TileKey } from '../core/tiles';
import type { BlockMaker, TileBlocks } from '../world/water/tileBlocks';
import type { FromStreamWorker, StreamJob, StreamPlan } from './streamProtocol';

/**
 * The stream workers beside a pool of `routers` alignment workers. None on a machine of two or
 * fewer, a phone (`buildWorkers`): it has neither the memory for a second plan nor a core for it.
 */
export const streamWorkersFor = (routers: number): number =>
  routers <= 2 ? 0 : routers < 6 ? 2 : 3;

interface Slot {
  worker: Worker;
  busy: number;
  /** The level-3 tiles it worked on last. */
  land: string[];
}

interface Waiting {
  slot: Slot;
  resolve: (blocks: TileBlocks[] | null) => void;
}

/** A tile's ancestor at level 3, some 1500 km wide. */
const landOf = (k: TileKey): string => {
  const up = Math.max(0, k.level - 3);
  return `${k.face}/${k.x >> up}/${k.y >> up}`;
};

/** The workers running, for `StreamWorkers.endAll`. */
const live = new Set<StreamWorkers>();

export class StreamWorkers implements BlockMaker {
  /** Ends every worker (the page closing, D-642). */
  static endAll(): void {
    for (const w of [...live]) w.dispose();
  }

  /** Two for each worker: one it makes, one that waits or is on the GPU. */
  readonly atOnce: number;
  /** The workers' time, summed (ms), and the tiles they made. */
  readonly stats = { ms: 0, tiles: 0 };
  private readonly slots: Slot[] = [];
  private readonly waiting = new Map<number, Waiting>();
  private nextId = 1;

  /** `plan` is copied to each worker. Null where workers cannot be had: tiles are then made here. */
  static start(plan: StreamPlan, count: number): StreamWorkers | null {
    if (count <= 0 || typeof Worker === 'undefined') return null;
    try {
      return new StreamWorkers(plan, count);
    } catch (err) {
      console.warn('No workers for the streams: the main thread makes them', err);
      return null;
    }
  }

  private constructor(plan: StreamPlan, count: number) {
    this.atOnce = 2 * count;
    live.add(this);
    try {
      for (let i = 0; i < count; i++) {
        const worker =
          workerFromBase('stream') ??
          new Worker(new URL('./stream.worker.ts', import.meta.url), { type: 'module' });
        const slot: Slot = { worker, busy: 0, land: [] };
        this.slots.push(slot);
        worker.onmessage = ({ data }: MessageEvent<FromStreamWorker>) => this.hear(data);
        worker.onerror = (e) => this.fail(e.message);
        worker.onmessageerror = () => this.fail('an answer could not be read');
        worker.postMessage(plan);
      }
    } catch (err) {
      this.dispose();
      throw err;
    }
  }

  make(keys: readonly TileKey[]): Promise<TileBlocks[] | null> {
    if (this.slots.length === 0) return Promise.resolve(null);
    const land = [...new Set(keys.map(landOf))];
    const cost = (s: Slot) => s.busy - (land.some((l) => s.land.includes(l)) ? 0.5 : 0);
    const slot = this.slots.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    slot.busy++;
    slot.land = [...land, ...slot.land.filter((l) => !land.includes(l))].slice(0, 6);
    const job: StreamJob = { id: this.nextId++, keys: [...keys] };
    return new Promise((resolve) => {
      this.waiting.set(job.id, { slot, resolve });
      slot.worker.postMessage(job);
    });
  }

  private hear(m: FromStreamWorker): void {
    const w = this.waiting.get(m.id);
    if (!w) return;
    if ('error' in m) return this.fail(m.error);
    this.waiting.delete(m.id);
    w.slot.busy--;
    this.stats.ms += m.ms;
    this.stats.tiles += m.blocks.length;
    w.resolve(m.blocks);
  }

  /** What one worker cannot do no other is asked for: the rest is made on the main thread. */
  private fail(why: string): void {
    if (this.slots.length === 0) return;
    console.warn(`A worker for the streams failed: the main thread makes the rest (${why})`);
    this.dispose();
  }

  /** What they did, for the console. */
  line(): string {
    const { ms, tiles } = this.stats;
    return (
      `Stream workers: ${this.atOnce / 2} made the streams of ${tiles} data tiles in ` +
      `${(ms / 1000).toFixed(1)} s summed, off the main thread`
    );
  }

  dispose(): void {
    live.delete(this);
    for (const s of this.slots.splice(0)) s.worker.terminate();
    for (const w of this.waiting.values()) w.resolve(null);
    this.waiting.clear();
  }
}
