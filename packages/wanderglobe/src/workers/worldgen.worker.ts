/**
 * World-generation worker: runs the world pipeline off the main thread
 * and transfers the resulting typed arrays without copying. To cancel a
 * run, the main thread terminates the worker.
 */
import { graphWorld, graphWorldBuffers } from '../world/worldBuild';
import { COARSE_RESOLUTION, coarseGraph, coarseLand } from '../world/coarsePass';
import type { CoarseStart } from '../world/coarsePass';
import type { WorldGiven } from '../world/graph/given';
import { finishWorld } from '../world/finishWorld';
import type { FinishResult } from '../world/finishWorld';
import { generateWorld, worldBuffers } from '../world/pipeline';
import { geologyBuffers } from '../world/geology/record';
import { RockFunction } from '../world/geology/rockAt';
import { buildRockMap, rockMapBuffers } from '../world/geology/rockMap';
import { riverBuffers } from '../world/rivers';
import type { FromWorldgenWorker, GenerateRequest, ToWorldgenWorker } from './worldgenProtocol';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<ToWorldgenWorker>) => void) | null;
  postMessage(message: FromWorldgenWorker, transfer?: Transferable[]): void;
};

/** The run that waits for what the land's peoples made of it: its first half, and when that ended. */
let waiting: { request: GenerateRequest; start: CoarseStart; ms: number } | null = null;

const progressOf = (id: number) => (stage: string, fraction: number) =>
  ctx.postMessage({ type: 'progress', id, stage, fraction });

/** The coarse pass's second half, and the displayed tectonic world at the requested resolution. */
function complete(
  request: GenerateRequest,
  start: CoarseStart,
  landMs: number,
  given?: WorldGiven,
) {
  const { id, params, resolution } = request;
  const t0 = performance.now();
  const map = graphWorld({ ...coarseGraph(start, given), seed: params.seed });
  map.timings.push({ stage: 'coarse pass total', ms: landMs + performance.now() - t0 });
  const world =
    resolution === COARSE_RESOLUTION
      ? start.land.world
      : generateWorld(params, { resolution, onProgress: progressOf(id) });
  const transfer = new Set<ArrayBuffer>([
    ...worldBuffers(world.maps),
    ...graphWorldBuffers(map),
    ...(world.info.geology ? geologyBuffers(world.info.geology) : []),
  ]);
  ctx.postMessage({ type: 'result', id, maps: world.maps, info: world.info, map }, [...transfer]);
}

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
    if (msg.type === 'given') {
      const run = waiting;
      waiting = null;
      if (run?.request.id === msg.id) complete(run.request, run.start, run.ms, msg.given);
      return;
    }
    // The coarse pass: the pipeline on the coarse grid, then the world graph.
    const t0 = performance.now();
    const start = coarseLand(msg.params, {
      resolution: COARSE_RESOLUTION,
      onProgress: progressOf(msg.id),
    });
    const ms = performance.now() - t0;
    if (!msg.settled) return complete(msg, start, ms);
    waiting = { request: msg, start, ms };
    ctx.postMessage({ type: 'land', id: msg.id, land: start.land });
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
