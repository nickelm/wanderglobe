/**
 * The water plan's worker: makes a world's `WaterIndex` (`src/world/water/`) and hands it over as
 * plain data, its arrays transferred; packs it for the browser's cache, and opens it from there
 * (WP-2.175). One request, then the client ends it, and its heap with it.
 */
import { answerStored, answerWater } from './waterProtocol';
import type { FromWaterWorker, StoredRequest, WaterRequest } from './waterProtocol';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<WaterRequest | StoredRequest>) => void) | null;
  postMessage(message: FromWaterWorker, transfer?: Transferable[]): void;
};

ctx.onmessage = ({ data }) => {
  const post = (m: FromWaterWorker, transfer?: Transferable[]) => ctx.postMessage(m, transfer);
  if ('stored' in data) void answerStored(data, post);
  else answerWater(data, post);
};
