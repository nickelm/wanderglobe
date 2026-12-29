/**
 * Makes the blocks the tile kernel reads of the small streams and ponds (`water/tileBlocks.ts`,
 * WP-2.175), so that the main thread only loads them up: a build reads thousands of data tiles, and
 * their streams took it 10 to 20 ms each.
 */
import { StreamSide } from './streamProtocol';
import type { FromStreamWorker, ToStreamWorker } from './streamProtocol';

const ctx = self as unknown as {
  postMessage(message: FromStreamWorker, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<ToStreamWorker>) => void) | null;
};

const side = new StreamSide((m, transfer) => ctx.postMessage(m, transfer ?? []));
ctx.onmessage = ({ data }) => side.hear(data);
