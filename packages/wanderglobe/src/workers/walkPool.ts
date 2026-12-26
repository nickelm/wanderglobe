/**
 * The walkability workers (WP-2.123): a `WalkRunner` over a few workers of one thread each, made
 * when the first job comes and ended by `dispose`, their memory with them. A job goes to the worker
 * with the fewest, but the tries of one question (`ask`) to one worker, which keeps what they learn;
 * a world is told to each worker before its next job.
 */
import { workerFromBase } from '../core/assets';
import type { WalkWorldData } from '../world/walk/ground';
import type { WalkJob, WalkResults, WalkRunner } from '../world/walk/jobs';
import type { FromWalkWorker } from './walk.worker';

/** The most workers a pool takes by itself: each holds a world's rock record and some tiles. */
const MOST = 6;

interface Slot {
  worker: Worker;
  busy: number;
  world: WalkWorldData | null;
}

export class WalkWorkers implements WalkRunner {
  readonly size: number;
  private readonly slots: Slot[] = [];
  private readonly waiting = new Map<
    number,
    { slot: Slot; resolve: (v: never) => void; reject: (e: Error) => void }
  >();
  private readonly asks = new Map<number, Slot>();
  private data: WalkWorldData | null = null;
  private next = 1;
  private over = false;

  /** `size` workers: one less than the machine's threads, at most 6, where not given. */
  constructor(size = Math.max(1, Math.min(MOST, (navigator.hardwareConcurrency || 4) - 1))) {
    this.size = size;
  }

  world(w: WalkWorldData): void {
    this.data = w;
  }

  run<K extends WalkJob['kind']>(
    job: Extract<WalkJob, { kind: K }>,
  ): Promise<{ result: WalkResults[K]; ms: number }> {
    if (this.over) return Promise.reject(new Error('walk: the workers are ended'));
    const slot = this.slotFor(job);
    if (slot.world !== this.data && this.data) {
      slot.worker.postMessage({ world: this.data });
      slot.world = this.data;
    }
    const id = this.next++;
    slot.busy++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { slot, resolve, reject });
      slot.worker.postMessage({ id, job });
    });
  }

  private slotFor(job: WalkJob): Slot {
    if (job.kind === 'fill' || job.kind === 'lay') return this.slot();
    const kept = this.asks.get(job.ask);
    if (job.kind === 'end') this.asks.delete(job.ask);
    if (kept && this.slots.includes(kept)) return kept;
    const slot = this.slot();
    if (job.kind !== 'end') this.asks.set(job.ask, slot);
    return slot;
  }

  /** The least busy worker; a new one while there are fewer than `size` and none is idle. */
  private slot(): Slot {
    const least = this.slots.reduce<Slot | null>((a, b) => (a && a.busy <= b.busy ? a : b), null);
    if (least && (least.busy === 0 || this.slots.length >= this.size)) return least;
    const worker =
      workerFromBase('walk') ??
      new Worker(new URL('./walk.worker.ts', import.meta.url), { type: 'module' });
    const slot: Slot = { worker, busy: 0, world: null };
    worker.onmessage = ({ data }: MessageEvent<FromWalkWorker>) => {
      const w = this.waiting.get(data.id);
      if (!w) return;
      this.waiting.delete(data.id);
      w.slot.busy--;
      if ('error' in data) w.reject(new Error(data.error));
      else w.resolve({ result: data.result, ms: data.ms } as never);
    };
    worker.onerror = (e) => {
      // A worker that failed to start or fell over takes no more jobs.
      this.slots.splice(this.slots.indexOf(slot), 1);
      worker.terminate();
      this.refuse((s) => s === slot, `walk worker failed: ${e.message}`);
    };
    this.slots.push(slot);
    return slot;
  }

  private refuse(of: (s: Slot) => boolean, why: string): void {
    for (const [id, w] of [...this.waiting])
      if (of(w.slot)) {
        this.waiting.delete(id);
        w.reject(new Error(why));
      }
  }

  /** Ends the workers; jobs under way are refused. */
  dispose(): void {
    this.over = true;
    for (const s of this.slots) s.worker.terminate();
    this.slots.length = 0;
    this.refuse(() => true, 'walk: the workers are ended');
  }
}
