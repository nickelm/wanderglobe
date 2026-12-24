/**
 * The walkability workers in Node (WP-2.123): the app's own pool (`WalkWorkers`) over the app's own
 * worker, bundled here and started as a thread, so the tool measures what a page would run.
 */
import { join } from 'node:path';
import { Worker as Thread } from 'node:worker_threads';
import { build } from 'vite';
import { WalkWorkers } from '../src/workers/walkPool';

const HEAD = `import { parentPort as port } from 'node:worker_threads';
globalThis.self = {
  postMessage: (m, t) => port.postMessage(m, t),
  set onmessage(f) { port.on('message', (data) => f({ data })); },
};`;

/** A pool of `size` threads; the bundle goes into `dir`. */
export async function nodeWalkWorkers(size: number, dir: string): Promise<WalkWorkers> {
  await build({
    configFile: false,
    logLevel: 'warn',
    build: {
      outDir: dir,
      emptyOutDir: false,
      minify: false,
      target: 'es2022',
      lib: {
        entry: join(import.meta.dirname, '../src/workers/walk.worker.ts'),
        formats: ['es'],
        fileName: () => 'walk.worker.mjs',
      },
      rollupOptions: { external: ['node:worker_threads'], output: { banner: HEAD } },
    },
  });
  const file = join(dir, 'walk.worker.mjs');
  class NodeWorker {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror: ((e: { message: string }) => void) | null = null;
    private readonly thread = new Thread(file);
    constructor() {
      this.thread.on('message', (data: unknown) => this.onmessage?.({ data }));
      this.thread.on('error', (e: Error) => this.onerror?.({ message: e.stack ?? e.message }));
    }
    postMessage(message: unknown, transfer?: ArrayBuffer[]): void {
      this.thread.postMessage(message, transfer);
    }
    terminate(): void {
      void this.thread.terminate();
    }
  }
  (globalThis as { Worker?: unknown }).Worker = NodeWorker;
  return new WalkWorkers(size);
}
