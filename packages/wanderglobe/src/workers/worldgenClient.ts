/**
 * Main-thread side of the world-generation worker. Only one generation runs
 * at a time. Starting a new one, or calling cancel(), terminates the worker
 * and rejects the pending promise with a GenerationCancelled error.
 */
import type { PhysicalWorld } from '../world/coarsePass';
import type { WorldGiven } from '../world/graph/given';
import type { GraphWorld } from '../world/worldBuild';
import type { FinishInput, FinishResult } from '../world/finishWorld';
import type { GeologyRecord } from '../world/geology/record';
import type { RockMap } from '../world/geology/rockMap';
import type { PlanetParams } from '../world/params';
import type { ProgressCallback, World } from '../world/pipeline';
import type { FromWorldgenWorker, ToWorldgenWorker } from './worldgenProtocol';
import { workerFromBase } from '../core/assets';

export class GenerationCancelled extends Error {
  constructor() {
    super('World generation cancelled');
    this.name = 'GenerationCancelled';
  }
}

/** A tectonic world plus the coarse pass's graph. */
export interface GeneratedWorld extends World {
  map: GraphWorld;
}

/** What the peoples made of the land, worked out by the caller between the two halves (P-059). */
export type SettleLand = (land: PhysicalWorld) => Promise<WorldGiven>;

interface Pending {
  id: number;
  resolve: (w: GeneratedWorld) => void;
  resolveFinish?: (r: FinishResult) => void;
  resolveRock?: (r: RockMap) => void;
  reject: (e: Error) => void;
  settle?: SettleLand;
  onProgress?: ProgressCallback;
}

export class WorldgenClient {
  private worker: Worker | null = null;
  private pending: Pending | null = null;
  private nextId = 1;

  get busy(): boolean {
    return this.pending !== null;
  }

  /**
   * The coarse pass in the worker. With `settle`, the worker stops at the land, which is copied
   * here, and builds the graph on what `settle` makes of it; if that fails, so does the run.
   */
  generate(
    params: PlanetParams,
    resolution: number,
    onProgress?: ProgressCallback,
    settle?: SettleLand,
  ): Promise<GeneratedWorld> {
    this.cancel();
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<GeneratedWorld>((resolve, reject) => {
      this.pending = { id, resolve, reject, settle, onProgress };
      worker.postMessage({
        type: 'generate',
        id,
        params,
        resolution,
        settled: settle !== undefined,
      } satisfies ToWorldgenWorker);
    });
  }

  /**
   * Runs the CPU stages after GPU erosion. The input arrays are transferred
   * (and become unusable here). Cancels any pending request.
   */
  finish(input: FinishInput): Promise<FinishResult> {
    this.cancel();
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<FinishResult>((resolveFinish, reject) => {
      this.pending = { id, resolve: () => {}, resolveFinish, reject };
      const transfer = [
        input.height,
        input.runoff,
        input.precipitation,
        input.seaLevelTemperature,
        input.temperatureRange,
        ...(input.valleyFloor ? [input.valleyFloor] : []),
        ...(input.spring ? [input.spring] : []),
      ].map((a) => a.buffer as ArrayBuffer);
      worker.postMessage({ type: 'finish', id, input } satisfies ToWorldgenWorker, transfer);
    });
  }

  /**
   * Builds the rock map of an `n`-per-face global grid off the main thread (WP-2.70). The record
   * is copied, not transferred. Cancels any pending request.
   */
  rockMap(geology: GeologyRecord, n: number): Promise<RockMap> {
    this.cancel();
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<RockMap>((resolveRock, reject) => {
      this.pending = { id, resolve: () => {}, resolveRock, reject };
      worker.postMessage({ type: 'rockMap', id, geology, n } satisfies ToWorldgenWorker);
    });
  }

  cancel(): void {
    if (!this.pending) return;
    const p = this.pending;
    this.pending = null;
    this.worker?.terminate();
    this.worker = null;
    p.reject(new GenerationCancelled());
  }

  /** Ends an idle worker, and its heap with it (WP-2.153); the next request starts another. */
  rest(): void {
    if (this.pending) return;
    this.worker?.terminate();
    this.worker = null;
  }

  dispose(): void {
    this.cancel();
    this.worker?.terminate();
    this.worker = null;
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const w =
      workerFromBase('worldgen') ??
      new Worker(new URL('./worldgen.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<FromWorldgenWorker>) => this.onMessage(e.data);
    w.onerror = (e) => {
      const p = this.pending;
      this.pending = null;
      this.worker?.terminate();
      this.worker = null;
      p?.reject(new Error(`Worldgen worker error: ${e.message}`));
    };
    this.worker = w;
    return w;
  }

  /** Asks the caller what became of the land and hands the worker the answer, unless it was cancelled. */
  private async settle(p: Pending, land: PhysicalWorld): Promise<void> {
    try {
      const given = await p.settle!(land);
      if (this.pending !== p) return;
      this.worker!.postMessage({ type: 'given', id: p.id, given } satisfies ToWorldgenWorker);
    } catch (err) {
      if (this.pending !== p) return;
      // The first rejection counts; the worker, which still holds the land, goes with the run.
      p.reject(err instanceof Error ? err : new Error(String(err)));
      this.cancel();
    }
  }

  private onMessage(msg: FromWorldgenWorker): void {
    const p = this.pending;
    if (!p || msg.id !== p.id) return; // stale message from a cancelled run
    switch (msg.type) {
      case 'progress':
        p.onProgress?.(msg.stage, msg.fraction);
        break;
      case 'land':
        void this.settle(p, msg.land);
        break;
      case 'result':
        this.pending = null;
        p.resolve({ maps: msg.maps, info: msg.info, map: msg.map });
        break;
      case 'finished':
        this.pending = null;
        p.resolveFinish?.(msg.result);
        break;
      case 'rockMapped':
        this.pending = null;
        p.resolveRock?.(msg.result);
        break;
      case 'error':
        this.pending = null;
        p.reject(new Error(msg.message));
        break;
    }
  }
}
