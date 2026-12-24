/**
 * The walkability worker (WP-2.123): fills patches of a field and searches ways (`WalkWorkshop`),
 * one job at a time, the world's data given once before them.
 */
import { resultBuffers, WalkWorkshop } from '../world/walk/jobs';
import type { WalkJob, WalkResults } from '../world/walk/jobs';
import type { WalkWorldData } from '../world/walk/ground';

export type ToWalkWorker = { world: WalkWorldData } | { id: number; job: WalkJob };
export type FromWalkWorker =
  { id: number; result: WalkResults[WalkJob['kind']]; ms: number } | { id: number; error: string };

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<ToWalkWorker>) => void) | null;
  postMessage(message: FromWalkWorker, transfer?: Transferable[]): void;
};
const shop = new WalkWorkshop();
let broken: string | null = null;

ctx.onmessage = ({ data }) => {
  if ('world' in data) {
    try {
      broken = null;
      shop.world(data.world);
    } catch (err) {
      broken = String(err);
    }
    return;
  }
  try {
    if (broken !== null) throw new Error(broken);
    const t0 = performance.now();
    const result = shop.do(data.job);
    ctx.postMessage({ id: data.id, result, ms: performance.now() - t0 }, resultBuffers(result));
  } catch (err) {
    ctx.postMessage({ id: data.id, error: String(err) });
  }
};
