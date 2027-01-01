/**
 * The forest kit's worker (WP-2.54a): bakes the bark and the leaf clusters once off the main thread
 * (forestKit.ts), or paints the grown trees' leaf atlas when asked for it (leafKit.ts, WP-2.248c).
 */
import { forestKit } from './forestKit';
import type { ForestKit, ForestKitRequest } from './forestKit';
import { leafAtlas } from './leafKit';
import type { LeafAtlas } from './leafKit';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<ForestKitRequest>) => void) | null;
  postMessage(message: ForestKit | LeafAtlas, transfer?: Transferable[]): void;
};

ctx.onmessage = ({ data }) => {
  if (data.leaves) {
    const atlas = leafAtlas(data.leaves);
    ctx.postMessage(
      atlas,
      atlas.mips.map((m) => m.buffer as ArrayBuffer),
    );
    return;
  }
  const kit = forestKit();
  ctx.postMessage(kit, [kit.bark.data.buffer, kit.leaves.cluster.buffer, kit.leaves.radial.buffer]);
};
