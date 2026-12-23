/**
 * Main-thread side of the world-generation worker. Only one generation runs
 * at a time. Starting a new one, or calling cancel(), terminates the worker
 * and rejects the pending promise with a GenerationCancelled error.
 */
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

interface Pending {
  id: number;
  resolve: (w: GeneratedWorld) => void;
  resolveFinish?: (r: FinishResult) => void;
  resolveRock?: (r: RockMap) => void;
  reject: (e: Error) => void;
  onProgress?: ProgressCallback;
}

export class WorldgenClient {
  private worker: Worker | null = null;
  private pending: Pending | null = null;
  private nextId = 1;

  get busy(): boolean {
    return this.pending !== null;
  }

  generate(
    params: PlanetParams,
    resolution: number,
    onProgress?: ProgressCallback,
  ): Promise<GeneratedWorld> {
    this.cancel();
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<GeneratedWorld>((resolve, reject) => {
      this.pending = { id, resolve, reject, onProgress };
      worker.postMessage({ type: 'generate', id, params, resolution } satisfies ToWorldgenWorker);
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

  private onMessage(msg: FromWorldgenWorker): void {
    const p = this.pending;
    if (!p || msg.id !== p.id) return; // stale message from a cancelled run
    switch (msg.type) {
      case 'progress':
        p.onProgress?.(msg.stage, msg.fraction);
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
