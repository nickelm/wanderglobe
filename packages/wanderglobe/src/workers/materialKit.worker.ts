/**
 * The objects' painted kits' worker (WP-2.55a): bakes the material textures once off the main
 * thread (materialKit.ts), or, asked for `earth` texels a side, the earthen houses' (earthKit.ts).
 */
import { earthKit } from './earthKit';
import type { EarthKit } from './earthKit';
import { materialKit } from './materialKit';
import type { MaterialKit } from './materialKit';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<{ earth?: number } | null>) => void) | null;
  postMessage(message: MaterialKit | EarthKit, transfer?: Transferable[]): void;
};

ctx.onmessage = (e) => {
  const kit = e.data?.earth ? earthKit(e.data.earth) : materialKit();
  ctx.postMessage(kit, [kit.data.buffer]);
};
