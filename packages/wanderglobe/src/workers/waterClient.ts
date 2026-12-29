/**
 * Main-thread side of the water plan's worker: one worker per plan, ended when it has answered, so
 * the plan's working memory goes with it. `riverTerrain` takes `planInWorker` as its `elsewhere`.
 * The same worker packs the plan for the browser's cache and opens it from there (`openStoredGround`).
 */
import { workerFromBase } from '../core/assets';
import { buffersOf, unpackGround } from '../world/water/packedWater';
import type { PackedGround, UnpackedGround } from '../world/water/packedWater';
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
 * Runs a worker on one request until `hear` returns true; `fail` hears what went wrong, or
 * `GenerationCancelled` once `cancelled` turns true or the workers are ended.
 */
function run(
  request: () => { message: unknown; transfer?: Transferable[] },
  cancelled: () => boolean,
  hear: (m: FromWaterWorker) => boolean,
  fail: (err: Error) => void,
): void {
  let worker: Worker | null = null;
  let asking: ReturnType<typeof setInterval> | undefined;
  const stop = (): void => {
    live.delete(end);
    clearInterval(asking);
    worker?.terminate();
  };
  const refuse = (err: Error): void => {
    stop();
    fail(err);
  };
  const end = (): void => refuse(new GenerationCancelled());
  live.add(end);
  try {
    worker =
      workerFromBase('water') ??
      new Worker(new URL('./water.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<FromWaterWorker>) => {
      if (data.type === 'error') refuse(new Error(data.message));
      else if (hear(data)) stop();
    };
    worker.onerror = (e) => refuse(new Error(e.message));
    worker.onmessageerror = () => refuse(new Error('the answer could not be read'));
    asking = setInterval(() => cancelled() && end(), ASK);
    const { message, transfer } = request();
    worker.postMessage(message, transfer ?? []);
  } catch (err) {
    refuse(err instanceof Error ? err : new Error(String(err)));
  }
}

/** Where the packed plan goes, and whether it is packed once the plan is handed over or before. */
export interface PackPlan {
  when: 'after' | 'before';
  /** Hears the packed ground and plan, or null where packing failed. */
  packed: (p: PackedGround | null) => void;
}

/**
 * The index of `input` as plain data, made in a worker. Null where there are no workers, or where
 * this one fails, which the console is told: the caller then makes the plan itself. Rejects with
 * `GenerationCancelled` once `cancelled` turns true. `marked` hears the plan's fingerprint
 * (`riverFingerprint`) before the promise resolves; `pack` its form for the cache, later.
 */
export async function planInWorker(
  input: WaterPlanInput,
  options: WaterIndexOptions = {},
  cancelled: () => boolean = () => false,
  marked: (print: string) => void = () => {},
  pack?: PackPlan,
): Promise<FinishedWater | null> {
  if (typeof Worker === 'undefined') {
    pack?.packed(null);
    return null;
  }
  try {
    return await new Promise<FinishedWater>((resolve, reject) => {
      let planned = false;
      let packed = !pack;
      const told = (p: PackedGround | null): void => {
        if (packed) return;
        packed = true;
        pack!.packed(p);
      };
      run(
        () => ({ message: { ...waterRequest(input, options), pack: pack?.when } }),
        cancelled,
        (m) => {
          if (m.type === 'stage') options.onStage?.(m.stage, m.share);
          else if (m.type === 'planned') {
            planned = true;
            marked(m.print);
            resolve(m.water);
          } else if (m.type === 'packed') told(m.packed);
          return planned && packed;
        },
        (err) => {
          told(null);
          reject(err);
        },
      );
    });
  } catch (err) {
    if (err instanceof GenerationCancelled) throw err;
    console.warn("The water plan's worker failed: the plan is made on the main thread", err);
    return null;
  }
}

/**
 * The drawn ground and the plan of a stored ground, opened in a worker (here where there are none);
 * `stored`'s arrays are gone afterwards. Null where they are not what was packed, or cannot be read:
 * the caller makes them anew. Rejects with `GenerationCancelled` once `cancelled` turns true.
 */
export async function openStoredGround(
  stored: PackedGround,
  cancelled: () => boolean = () => false,
): Promise<UnpackedGround | null> {
  try {
    if (typeof Worker === 'undefined') return await unpackGround(stored);
    return await new Promise<UnpackedGround | null>((resolve, reject) =>
      run(
        () => ({ message: { stored }, transfer: buffersOf(stored) }),
        cancelled,
        (m) => {
          if (m.type !== 'opened') return false;
          resolve(m.ground);
          return true;
        },
        reject,
      ),
    );
  } catch (err) {
    if (err instanceof GenerationCancelled) throw err;
    console.warn('The stored rivers could not be opened: they are planned anew', err);
    return null;
  }
}
