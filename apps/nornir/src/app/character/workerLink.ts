/**
 * The page's end of the characters' worker (P-051): a question goes over with a number and its
 * answer comes back with the same one. A worker that dies takes nothing along but time: another
 * one is made, gets the same manifest and the questions that were open, each once. It has the files
 * again from the browser's cache.
 */
import type { CharacterManifest } from '../../game/character/manifest';
import type { WorkerCall, WorkerCalls, WorkerReply, WorkerRequest } from './character.worker';
import type { AssetReport } from './store';

/** What of a `Worker` is used, for a test to stand in for it. */
export interface WorkerLike {
  onmessage: ((e: MessageEvent<WorkerReply>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  postMessage(m: WorkerRequest): void;
  terminate(): void;
}

interface Question {
  call: WorkerCall;
  ask: WorkerCalls[WorkerCall]['ask'];
  resolve: (get: never) => void;
  reject: (e: Error) => void;
  /** Whether it went to a worker that died. */
  again: boolean;
}

export class WorkerLink {
  /** As the worker last told it; a new worker counts from the start. */
  readonly report: AssetReport = {
    files: 0,
    bytes: 0,
    decodeMs: 0,
    clipMs: 0,
    textureMs: 0,
    packedBytes: 0,
    meshBytes: 0,
    clipBytes: 0,
  };
  private worker: WorkerLike | null = null;
  private readonly open = new Map<number, Question>();
  private next = 0;
  private manifest: CharacterManifest | null = null;

  constructor(
    private readonly make: () => WorkerLike,
    private readonly setup: Omit<WorkerCalls['open']['ask'], 'manifest'>,
  ) {}

  /** The first question: the manifest, which every later worker is given. */
  async start(): Promise<CharacterManifest> {
    this.worker = this.begin();
    return (this.manifest = await this.ask('open', { ...this.setup, manifest: null }));
  }

  ask<C extends WorkerCall>(call: C, ask: WorkerCalls[C]['ask']): Promise<WorkerCalls[C]['get']> {
    return new Promise((resolve, reject) => {
      this.post(this.next++, { call, ask, resolve, reject, again: false });
    });
  }

  close(): void {
    this.worker?.terminate();
    this.worker = null;
  }

  private post(id: number, q: Question): void {
    this.open.set(id, q);
    this.worker ??= this.begin();
    this.worker.postMessage({ call: q.call, id, ask: q.ask } as WorkerRequest);
  }

  private begin(): WorkerLike {
    const worker = this.make();
    worker.onmessage = ({ data }) => {
      const q = this.open.get(data.id);
      this.open.delete(data.id);
      if ('error' in data) return q?.reject(new Error(data.error));
      if (data.report) Object.assign(this.report, data.report);
      q?.resolve(data.get as never);
    };
    worker.onerror = (e) => {
      if (this.worker === worker) this.died(new Error(`The characters' worker: ${e.message}`));
    };
    // Taken in before anything else that is asked of it.
    const { manifest, setup } = this;
    if (manifest) worker.postMessage({ call: 'open', id: -1, ask: { ...setup, manifest } });
    return worker;
  }

  private died(error: Error): void {
    this.close();
    const open = [...this.open];
    this.open.clear();
    for (const [id, q] of open) {
      // One that was open twice may be what it dies of; without a manifest there is nothing yet.
      if (q.again || !this.manifest) q.reject(error);
      else this.post(id, { ...q, again: true });
    }
  }
}
