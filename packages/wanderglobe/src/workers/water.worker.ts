/**
 * The water plan's worker: makes a world's `WaterIndex` (`src/world/water/`) and hands it over as
 * plain data, its arrays transferred. One request, then the client ends it, and its heap with it.
 */
import { answerWater } from './waterProtocol';
import type { FromWaterWorker, WaterRequest } from './waterProtocol';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<WaterRequest>) => void) | null;
  postMessage(message: FromWaterWorker, transfer?: Transferable[]): void;
};

ctx.onmessage = (e) => answerWater(e.data, (m, transfer) => ctx.postMessage(m, transfer));
