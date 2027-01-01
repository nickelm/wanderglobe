/**
 * The forest kit's worker (WP-2.54a): bakes the bark and the leaf clusters once off the main thread
 * (forestKit.ts), or paints the grown trees' leaf atlas (leafKit.ts, WP-2.248c) or the undergrowth's (sprayKit.ts,
 * WP-2.159) when asked for it.
 */
import { forestKit } from './forestKit';
import type { ForestKit, ForestKitRequest } from './forestKit';
import { leafAtlas } from './leafKit';
import type { LeafAtlas } from './leafKit';
import { sprayAtlas } from './sprayKit';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<ForestKitRequest>) => void) | null;
  postMessage(message: ForestKit | LeafAtlas, transfer?: Transferable[]): void;
};

ctx.onmessage = ({ data }) => {
  if (data.leaves || data.sprays) {
    const atlas = data.leaves ? leafAtlas(data.leaves) : sprayAtlas();
    ctx.postMessage(
      atlas,
      atlas.mips.map((m) => m.buffer as ArrayBuffer),
    );
    return;
  }
  const kit = forestKit();
  ctx.postMessage(kit, [kit.bark.data.buffer, kit.leaves.cluster.buffer, kit.leaves.radial.buffer]);
};
