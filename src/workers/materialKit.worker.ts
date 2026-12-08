/** The objects' painted kit's worker (WP-2.55a): bakes the material textures once off the main thread; see materialKit.ts. */
import { materialKit } from './materialKit';
import type { MaterialKit } from './materialKit';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<unknown>) => void) | null;
  postMessage(message: MaterialKit, transfer?: Transferable[]): void;
};

ctx.onmessage = () => {
  const kit = materialKit();
  ctx.postMessage(kit, [kit.data.buffer]);
};
