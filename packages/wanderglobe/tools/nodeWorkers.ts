/**
 * The engine's workers in Node, for tools that run the app's own path (`openWorld`): each
 * `*.worker.ts` bundled once by Rolldown and run on a thread of `node:worker_threads` behind the
 * part of the browser's `Worker` the engine uses. `await nodeWorkers()` before the first pool or
 * client is made; workers that ask for a GPU or a page do not run here.
 */
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Worker as Thread } from 'node:worker_threads';
import { rolldown } from 'rolldown';

/** The browser's worker globals over the thread's port. */
const PRELUDE = `
import { parentPort } from 'node:worker_threads';
globalThis.self = globalThis;
globalThis.onmessage = null;
globalThis.postMessage = (m, t) => parentPort.postMessage(m, t);
parentPort.on('message', (data) => globalThis.onmessage?.({ data }));
`;

export async function nodeWorkers(): Promise<void> {
  const from = join(import.meta.dirname, '..', 'src', 'workers');
  const to = mkdtempSync(join(tmpdir(), 'wanderglobe-workers-'));
  const files = new Map<string, string>();
  for (const f of readdirSync(from).filter((n) => n.endsWith('.worker.ts'))) {
    const bundle = await rolldown({ input: join(from, f), platform: 'node', logLevel: 'silent' });
    const { output } = await bundle.generate({ format: 'esm', codeSplitting: false });
    await bundle.close();
    const file = join(to, f.replace('.ts', '.mjs'));
    writeFileSync(file, PRELUDE + output[0].code);
    files.set(f, file);
  }
  class NodeWorker {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror: ((e: { message: string }) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    private readonly thread: Thread;

    constructor(url: URL | string) {
      const file = files.get(basename(String(url).split('?')[0]!));
      if (!file) throw new Error(`no worker bundled for ${String(url)}`);
      this.thread = new Thread(file);
      this.thread.on('message', (data) => this.onmessage?.({ data }));
      this.thread.on('error', (e: Error) => this.onerror?.({ message: e.message }));
      this.thread.on('messageerror', () => this.onmessageerror?.());
    }

    postMessage(m: unknown, transfer: ArrayBuffer[] = []): void {
      this.thread.postMessage(m, transfer);
    }

    terminate(): void {
      void this.thread.terminate();
    }
  }
  Object.assign(globalThis, { Worker: NodeWorker });
}
