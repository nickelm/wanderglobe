/**
 * World-generation worker: runs the world pipeline off the main thread
 * and transfers the resulting typed arrays without copying. To cancel a
 * run, the main thread terminates the worker.
 */
import { buildWorld, graphWorld, graphWorldBuffers } from '../world/worldBuild';
import { COARSE_RESOLUTION } from '../world/coarsePass';
import { finishWorld } from '../world/finishWorld';
import type { FinishResult } from '../world/finishWorld';
import { generateWorld, worldBuffers } from '../world/pipeline';
import { geologyBuffers } from '../world/geology/record';
import { RockFunction } from '../world/geology/rockAt';
import { buildRockMap, rockMapBuffers } from '../world/geology/rockMap';
import { riverBuffers } from '../world/rivers';
import type { FromWorldgenWorker, ToWorldgenWorker } from './worldgenProtocol';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<ToWorldgenWorker>) => void) | null;
  postMessage(message: FromWorldgenWorker, transfer?: Transferable[]): void;
};

ctx.onmessage = (e) => {
  const msg = e.data;
  if (msg.type === 'finish') {
    try {
      const result = finishWorld(msg.input);
      ctx.postMessage({ type: 'finished', id: msg.id, result }, finishBuffers(result));
    } catch (err) {
      ctx.postMessage({ type: 'error', id: msg.id, message: String(err) });
    }
    return;
  }
  if (msg.type === 'rockMap') {
    try {
      const result = buildRockMap(new RockFunction(msg.geology), msg.n);
      ctx.postMessage({ type: 'rockMapped', id: msg.id, result }, rockMapBuffers(result));
    } catch (err) {
      ctx.postMessage({ type: 'error', id: msg.id, message: String(err) });
    }
    return;
  }

  try {
    const progress = (stage: string, fraction: number) =>
      ctx.postMessage({ type: 'progress', id: msg.id, stage, fraction });
    // The coarse pass: the pipeline on the coarse grid, then the world graph.
    const t0 = performance.now();
    const built = buildWorld(msg.params, { resolution: COARSE_RESOLUTION, onProgress: progress });
    const map = graphWorld(built);
    map.timings.push({ stage: 'coarse pass total', ms: performance.now() - t0 });
    // The displayed tectonic world at the requested resolution.
    const world =
      msg.resolution === COARSE_RESOLUTION
        ? built.world
        : generateWorld(msg.params, { resolution: msg.resolution, onProgress: progress });
    const transfer = new Set<ArrayBuffer>([
      ...worldBuffers(world.maps),
      ...graphWorldBuffers(map),
      ...(world.info.geology ? geologyBuffers(world.info.geology) : []),
    ]);
    ctx.postMessage({ type: 'result', id: msg.id, maps: world.maps, info: world.info, map }, [
      ...transfer,
    ]);
  } catch (err) {
    ctx.postMessage({ type: 'error', id: msg.id, message: String(err) });
  }
};

function finishBuffers(r: FinishResult): ArrayBuffer[] {
  const d = r.drainage;
  return [
    d.receiver.buffer,
    d.discharge.buffer,
    d.lakeDepth.buffer,
    r.biome.buffer,
    r.forest.buffer,
    r.treeline.buffer,
    ...(r.springs ? [r.springs.cells.buffer, r.springs.discharge.buffer] : []),
    ...Object.values(r.display).map((a: ArrayBufferView) => a.buffer),
    ...riverBuffers(r.rivers),
    ...(r.channels
      ? [
          r.channels.rivers.buffer,
          r.channels.offsets.buffer,
          r.channels.points.buffer,
          r.channels.oxbowRiver.buffer,
          r.channels.oxbowOffsets.buffer,
          r.channels.oxbowPoints.buffer,
        ]
      : []),
  ] as ArrayBuffer[];
}
