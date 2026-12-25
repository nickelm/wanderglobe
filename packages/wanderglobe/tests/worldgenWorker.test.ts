/**
 * The worldgen worker and its client over a message channel in this thread (P-059): a run without
 * a history, a run that stops at the land for its peoples, and one whose history fails or is
 * given up on. The worker's module runs as it does in the browser, on `self`.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import type { PhysicalWorld } from '../src/world/coarsePass';
import type { WorldGiven } from '../src/world/graph/given';
import { GenerationCancelled, WorldgenClient } from '../src/workers/worldgenClient';
import { graphFingerprint } from './helpers/syntheticWorld';

const params = { ...DEFAULT_PLANET_PARAMS, seed: 1983 };
const started: { terminated: boolean; sent: string[]; heard: string[] }[] = [];

beforeAll(() => {
  // A worker is the module on a scope of its own; one that was ended hears and says nothing.
  class InThread {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror: unknown = null;
    readonly record = { terminated: false, sent: [] as string[], heard: [] as string[] };
    private readonly scope: { onmessage?: (e: { data: unknown }) => void; postMessage: unknown };
    private readonly ready: Promise<unknown>;
    constructor() {
      started.push(this.record);
      this.scope = {
        postMessage: (data: { type: string }, transfer?: Transferable[]) => {
          const copy = structuredClone(data, { transfer });
          if (data.type !== 'progress') this.record.sent.push(data.type);
          setTimeout(() => !this.record.terminated && this.onmessage?.({ data: copy }));
        },
      };
      vi.resetModules();
      vi.stubGlobal('self', this.scope);
      this.ready = import('../src/workers/worldgen.worker');
    }
    postMessage(data: { type: string }, transfer?: Transferable[]) {
      this.record.heard.push(data.type);
      const copy = structuredClone(data, { transfer });
      void this.ready.then(() => !this.record.terminated && this.scope.onmessage!({ data: copy }));
    }
    terminate() {
      this.record.terminated = true;
    }
  }
  vi.stubGlobal('Worker', InThread);
});
afterAll(() => void vi.unstubAllGlobals());

/** One town on the best land there is. */
function town(land: PhysicalWorld): WorldGiven {
  const { nodes } = land.graph;
  const ports = nodes[0]!.ports;
  return {
    settlements: {
      points: ports.points.slice(0, 3),
      population: Float32Array.of(5000),
      names: ['Lone'],
    },
  };
}

describe('the worldgen worker', () => {
  const client = new WorldgenClient();
  let plain = '';

  it('builds the coarse world in one go without a history', async () => {
    const w = await client.generate(params, COARSE_RESOLUTION);
    plain = graphFingerprint(w.map.graph);
    expect(started[0]!.sent).toEqual(['result']);
    expect(w.map.timings.at(-1)!.stage).toBe('coarse pass total');
  });

  it('stops at the land, and builds on what its peoples made of it', async () => {
    let seen: PhysicalWorld | null = null;
    const w = await client.generate(params, COARSE_RESOLUTION, undefined, async (land) => {
      seen = land;
      return town(land);
    });
    expect(started[0]!.sent).toEqual(['result', 'land', 'result']);
    expect(Object.keys(seen!.graph)).not.toContain('settlements');
    const s = w.map.graph.settlements;
    expect(s.names[0]).toBe('Lone');
    expect(s.population[0]).toBe(5000);
    // The land that was shown is the land that came back.
    expect(w.maps.height).toEqual(seen!.world.maps.height);
  });

  it('fails with the history, and starts anew after', async () => {
    const run = client.generate(params, COARSE_RESOLUTION, undefined, async () => {
      throw new Error('no one lived');
    });
    await expect(run).rejects.toThrow('no one lived');
    expect(started[0]!.terminated).toBe(true);
    expect(client.busy).toBe(false);
    const bad = client.generate(params, COARSE_RESOLUTION, undefined, async (land) => ({
      settlements: { ...town(land).settlements!, population: Float32Array.of(0) },
    }));
    await expect(bad).rejects.toThrow('has 0 people');
  });

  it('gives up while the history runs, and hears its late answer no more', async () => {
    let answer: (g: WorldGiven) => void = () => {};
    let land: PhysicalWorld | null = null;
    let run!: Promise<unknown>;
    const asked = new Promise<void>((resolve) => {
      run = client.generate(params, COARSE_RESOLUTION, undefined, (l) => {
        land = l;
        resolve();
        return new Promise((r) => (answer = r));
      });
    });
    await asked;
    const ended = started.at(-1)!;
    const before = ended.heard.length;
    client.cancel();
    await expect(run).rejects.toBeInstanceOf(GenerationCancelled);
    expect(ended.terminated).toBe(true);
    const next = client.generate(params, COARSE_RESOLUTION);
    answer(town(land!));
    expect(graphFingerprint((await next).map.graph)).toBe(plain);
    // Neither the worker that was ended nor its successor was given anything.
    expect(ended.heard.slice(before)).toEqual([]);
    expect(started.at(-1)!.heard).not.toContain('given');
    expect(started.at(-1)).not.toBe(ended);
    client.dispose();
  });
});
