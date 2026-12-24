/**
 * What a worker does for the walkability field (WP-2.123): fill a patch, search a way over the
 * cells, walk it again on the drawn ground. A job is plain data and answers alone, given the
 * world's data once; `WalkWorkers` (`src/workers/walkPool.ts`) runs them in workers, `walkInline`
 * on this thread, for tools and tests. Both give the same bytes.
 */
import { Vec3d } from '../../core/vec3d';
import type { WalkFieldData } from './field';
import { fillPatch } from './fill';
import type { FilledPatch, WalkPatch, WalkRegion } from './fill';
import { walkGround, walkRelief } from './ground';
import type { PlainGround, WalkWorldData } from './ground';
import { refineWay, WalkMemory } from './refine';
import type { RefinedWay } from './refine';
import { waySearch } from './way';
import type { CellWay, WalkGait } from './way';

export type WalkJob =
  | { kind: 'fill'; ground: PlainGround; region: WalkRegion; patch: WalkPatch }
  | {
      kind: 'way';
      field: WalkFieldData;
      from: number;
      to: number;
      gait: WalkGait;
      shut: number[];
      /** The question it is part of: what its earlier tries learned is kept for it. */
      ask: number;
    }
  | {
      kind: 'refine';
      ground: PlainGround;
      /** The field the way is of; its cells may be left out. */
      field: WalkFieldData;
      way: { cells: Int32Array; links: Int32Array };
      gait: WalkGait;
      from: [number, number, number];
      to: [number, number, number];
      ask: number;
    }
  /** The question is answered: what was kept for it goes. */
  | { kind: 'end'; ask: number };

export interface WalkResults {
  fill: FilledPatch;
  way: CellWay;
  refine: RefinedWay;
  end: null;
}

/** Runs jobs; `size` of them at a time. */
export interface WalkRunner {
  readonly size: number;
  /** The world the next jobs are of. */
  world(w: WalkWorldData): void;
  run<K extends WalkJob['kind']>(
    job: Extract<WalkJob, { kind: K }>,
  ): Promise<{ result: WalkResults[K]; ms: number }>;
  dispose(): void;
}

/** One thread's half: the world's data and what is made of it once. */
export class WalkWorkshop {
  private data: WalkWorldData | null = null;
  private relief: ReturnType<typeof walkRelief> = null;
  /** Per question under way: what its tries read, and its search over the cells of one field. */
  private readonly asks = new Map<
    number,
    { read: WalkMemory; field: string; search: ReturnType<typeof waySearch> | null }
  >();

  world(w: WalkWorldData): void {
    this.data = w;
    this.relief = walkRelief(w);
  }

  private kept(ask: number) {
    let kept = this.asks.get(ask);
    if (!kept) this.asks.set(ask, (kept = { read: new WalkMemory(), field: '', search: null }));
    return kept;
  }

  do(job: WalkJob): WalkResults[WalkJob['kind']] {
    if (job.kind === 'end') {
      this.asks.delete(job.ask);
      return null;
    }
    if (job.kind === 'way') {
      const kept = this.kept(job.ask);
      // The part of the field searched may have grown.
      const { ox, oy, w, h } = job.field;
      const field = [ox, oy, w, h].join();
      if (kept.field !== field || !kept.search) {
        kept.field = field;
        kept.search = waySearch(job.field, job);
      }
      return kept.search(job.shut);
    }
    if (!this.data) throw new Error('walk: a job before its world');
    const ground = walkGround(this.data, this.relief, job.ground);
    if (job.kind === 'fill') return fillPatch(ground, job.region, job.patch);
    return refineWay(
      ground,
      job.field,
      job.way,
      job.gait,
      new Vec3d(...job.from),
      new Vec3d(...job.to),
      this.kept(job.ask).read,
    );
  }
}

/** The arrays of a result, to hand over without a copy. */
export function resultBuffers(r: WalkResults[WalkJob['kind']]): ArrayBuffer[] {
  if (r === null) return [];
  const views =
    'patch' in r
      ? [r.cells, r.rise, r.base, r.step]
      : 'line' in r
        ? [r.line.points, r.line.heights]
        : [r.cells, r.links];
  return views.map((v) => v.buffer as ArrayBuffer);
}

/** Runs the jobs on this thread, one after another. */
export function walkInline(): WalkRunner {
  const shop = new WalkWorkshop();
  return {
    size: 1,
    world: (w) => shop.world(w),
    run: (job) => {
      const t0 = performance.now();
      try {
        const result = shop.do(job) as never;
        return Promise.resolve({ result, ms: performance.now() - t0 });
      } catch (err) {
        return Promise.reject(err instanceof Error ? err : new Error(String(err)));
      }
    },
    dispose: () => {},
  };
}
