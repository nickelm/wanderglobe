/**
 * Main-thread side of the water plan's worker: one worker per plan, ended when it has answered, so
 * the plan's working memory goes with it. `riverTerrain` takes `planInWorker` as its `elsewhere`.
 */
import { workerFromBase } from '../core/assets';
import type { WaterPlanInput } from '../world/water/plan';
import type { FinishedWater, WaterIndexOptions } from '../world/water/waterIndex';
import { waterRequest } from './waterProtocol';
import type { FromWaterWorker } from './waterProtocol';
import { GenerationCancelled } from './worldgenClient';

/** How often a plan under way asks whether it is still wanted (ms). */
const ASK = 250;

/** The plans under way, each by what ends it. */
const live = new Set<() => void>();

/** Ends the workers of every plan under way (the page closing, D-642). */
export function endWaterWorkers(): void {
  for (const end of [...live]) end();
}

/**
 * The index of `input` as plain data, made in a worker. Null where there are no workers, or where
 * this one fails, which the console is told: the caller then makes the plan itself. Rejects with
 * `GenerationCancelled` once `cancelled` turns true. `marked` hears the plan's fingerprint
 * (`riverFingerprint`) before the promise resolves.
 */
export async function planInWorker(
  input: WaterPlanInput,
  options: WaterIndexOptions = {},
  cancelled: () => boolean = () => false,
  marked: (print: string) => void = () => {},
): Promise<FinishedWater | null> {
  if (typeof Worker === 'undefined') return null;
  let worker: Worker | null = null;
  let asking: ReturnType<typeof setInterval> | undefined;
  let end: () => void = () => {};
  try {
    return await new Promise<FinishedWater>((resolve, reject) => {
      end = () => reject(new GenerationCancelled());
      live.add(end);
      asking = setInterval(() => cancelled() && end(), ASK);
      worker =
        workerFromBase('water') ??
        new Worker(new URL('./water.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<FromWaterWorker>) => {
        if (data.type === 'stage') options.onStage?.(data.stage, data.share);
        else if (data.type === 'planned') {
          marked(data.print);
          resolve(data.water);
        } else reject(new Error(data.message));
      };
      worker.onerror = (e) => reject(new Error(e.message));
      worker.onmessageerror = () => reject(new Error('the plan could not be read'));
      worker.postMessage(waterRequest(input, options));
    });
  } catch (err) {
    if (err instanceof GenerationCancelled) throw err;
    console.warn("The water plan's worker failed: the plan is made on the main thread", err);
    return null;
  } finally {
    live.delete(end);
    clearInterval(asking);
    (worker as Worker | null)?.terminate();
  }
}
