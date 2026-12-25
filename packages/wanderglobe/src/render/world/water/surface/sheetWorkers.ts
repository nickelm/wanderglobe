/**
 * The workers that build the sheets (`sheet.worker.ts`), as the layer talks to them. Each
 * has a job at work and one waiting, no more, so that the nearest tile is always the next to go;
 * each holds the last data tiles it was sent, and is sent a tile again only when its data changed.
 */
import { workerFromBase } from '../../../../core/assets';
import { Vec3d } from '../../../../core/vec3d';
import type { TerrainEdits } from '../../../../world/edits/terrainEdits';
import type { TileData } from '../../../../world/gpu/tileSynth';
import { plainSheetData } from './sheetCut';
import type { PlainSheetData, PlainSheetWorld, SheetCut } from './sheetCut';
import type { SheetTimes } from './sheetJob';
import type { SheetMesh } from './sheetMesh';

export type ToSheetWorker =
  | { world: PlainSheetWorld }
  | { tile: PlainSheetData }
  | { drop: string }
  | { job: number; cut: SheetCut };
export type FromSheetWorker =
  { job: number; sheet: SheetMesh | null; ms: SheetTimes } | { job: number; error: string };

/** The part of a `Worker` the layer uses. */
export type SheetWorker = Pick<
  Worker,
  'postMessage' | 'terminate' | 'onmessage' | 'onerror' | 'onmessageerror'
>;

/** A tile come back: its sheet (null without water), or why the worker could not build it. */
export interface SheetAnswer {
  id: string;
  sheet: SheetMesh | null;
  ms: SheetTimes | null;
  error: string | null;
}

/**
 * Jobs given to a worker at a time, and data tiles (1.1 MB each) it holds; and the longest it may
 * stay silent over its jobs (s): one that never answers would keep every sheet from being built.
 */
export const SHEET_WORKER = { jobs: 2, tiles: 20, silence: 60 };

/** Starts the worker of its own file. */
export const startSheetWorker = (): SheetWorker =>
  workerFromBase('sheet', 'render/world/water/surface') ??
  new Worker(new URL('./sheet.worker.ts', import.meta.url), { type: 'module' });

interface Lane {
  worker: SheetWorker;
  /** The jobs given and not answered. */
  jobs: number;
  /** Seconds since its last answer, or since it was given work. */
  silent: number;
  /** The data tiles the worker holds, by id, the one used last at the end. */
  held: Map<string, number>;
}

export class SheetWorkers {
  /** Set once a worker broke down: the layer then builds on its own thread. */
  failed = false;
  private readonly lanes: Lane[] = [];
  private readonly waiting = new Map<number, string>();
  private readonly ids = new Set<string>();
  private answers: SheetAnswer[] = [];
  private next = 1;
  /** A number per data tile sent, to know a tile whose data was made again. */
  private readonly serials = new WeakMap<TileData, number>();
  private serial = 0;

  constructor(start: () => SheetWorker, count: number) {
    try {
      for (let i = 0; i < count; i++) this.lanes.push(this.lane(start()));
    } catch (err) {
      this.fail(err);
    }
  }

  private lane(worker: SheetWorker): Lane {
    const lane: Lane = { worker, jobs: 0, silent: 0, held: new Map() };
    worker.onmessage = ({ data }: MessageEvent<FromSheetWorker>) => {
      lane.jobs--;
      lane.silent = 0;
      const id = this.waiting.get(data.job);
      this.waiting.delete(data.job);
      // A job of a world that is gone.
      if (id === undefined) return;
      this.answers.push(
        'error' in data
          ? { id, sheet: null, ms: null, error: data.error }
          : { id, sheet: data.sheet && withVectors(data.sheet), ms: data.ms, error: null },
      );
    };
    worker.onerror = (e) => {
      e.preventDefault?.();
      this.fail(e.message);
    };
    worker.onmessageerror = () => this.fail('a message could not be read');
    return lane;
  }

  private fail(why: unknown): void {
    if (this.failed) return;
    console.warn('The water’s sheets are built on the main thread: their worker failed.', why);
    this.dispose();
    this.failed = true;
  }

  /** Counts `seconds` of waiting; a worker silent for too long over its jobs has broken down. */
  wait(seconds: number): void {
    for (const l of this.lanes) {
      l.silent = l.jobs > 0 ? l.silent + seconds : 0;
      if (l.silent > SHEET_WORKER.silence) return this.fail('it did not answer');
    }
  }

  /** Whether a worker can take another job. */
  get room(): boolean {
    return this.lanes.some((l) => l.jobs < SHEET_WORKER.jobs);
  }

  /** Whether tile `id` is at work, or its answer is not taken yet. */
  has(id: string): boolean {
    return this.ids.has(id);
  }

  /** Tells the workers a new world; what is at work for the old one is not answered. */
  setWorld(world: PlainSheetWorld): void {
    this.forget();
    for (const l of this.lanes) {
      l.held.clear();
      this.post(l, { world });
    }
  }

  /** Gives tile `id` to the worker with the least to do. */
  give(
    id: string,
    { cut, tiles }: { cut: SheetCut; tiles: ReadonlyMap<string, TileData> },
    edits: TerrainEdits | null,
  ): void {
    const lane = this.lanes.reduce((a, b) => (b.jobs < a.jobs ? b : a));
    for (const [at, data] of tiles) {
      let serial = this.serials.get(data);
      if (serial === undefined) this.serials.set(data, (serial = ++this.serial));
      if (lane.held.get(at) !== serial) this.post(lane, { tile: plainSheetData(at, data, edits) });
      lane.held.delete(at);
      lane.held.set(at, serial);
    }
    const job = this.next++;
    this.waiting.set(job, id);
    this.ids.add(id);
    lane.jobs++;
    const { data, extra, links, answers } = cut.channels;
    this.post(lane, { job, cut }, [
      data.buffer as ArrayBuffer,
      extra.buffer as ArrayBuffer,
      links.buffer as ArrayBuffer,
      ...answers.map(([, l]) => l.buffer as ArrayBuffer),
    ]);
    // The worker reads its messages in turn: the job still finds the tiles it was given with.
    for (const at of lane.held.keys()) {
      if (lane.held.size <= Math.max(SHEET_WORKER.tiles, tiles.size)) break;
      lane.held.delete(at);
      this.post(lane, { drop: at });
    }
  }

  /** The answers that came since the last call. */
  take(): SheetAnswer[] {
    const out = this.answers;
    this.answers = [];
    for (const a of out) this.ids.delete(a.id);
    return out;
  }

  /** Drops the answers and those still to come. */
  forget(): void {
    this.answers = [];
    this.waiting.clear();
    this.ids.clear();
  }

  dispose(): void {
    this.forget();
    for (const l of this.lanes) l.worker.terminate();
    this.lanes.length = 0;
  }

  private post(lane: Lane, message: ToSheetWorker, transfer: Transferable[] = []): void {
    try {
      lane.worker.postMessage(message, transfer);
    } catch (err) {
      this.fail(err);
    }
  }
}

/** A sheet from another thread, whose vectors have lost their class. */
function withVectors(s: SheetMesh): SheetMesh {
  const v = (a: Readonly<Vec3d>) => new Vec3d(a.x, a.y, a.z);
  return { ...s, origin: v(s.origin), dualS: v(s.dualS), dualT: v(s.dualT) };
}
