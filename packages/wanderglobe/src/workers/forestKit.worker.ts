/** The forest kit's worker (WP-2.54a): bakes the bark and the leaf clusters once off the main thread; see forestKit.ts. */
import { forestKit } from './forestKit';
import type { ForestKit } from './forestKit';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<unknown>) => void) | null;
  postMessage(message: ForestKit, transfer?: Transferable[]): void;
};

ctx.onmessage = () => {
  const kit = forestKit();
  ctx.postMessage(kit, [kit.bark.data.buffer, kit.leaves.cluster.buffer, kit.leaves.radial.buffer]);
};
