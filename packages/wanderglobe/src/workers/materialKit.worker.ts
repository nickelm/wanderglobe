/**
 * The objects' painted kits' worker (WP-2.55a): bakes the material textures once off the main
 * thread (materialKit.ts), or, asked for `earth` texels a side, the earthen houses' (earthKit.ts)
 * or, for `damp`, those of a wet land (dampKit.ts).
 */
import { dampKit } from './dampKit';
import { earthKit } from './earthKit';
import type { EarthKit } from './earthKit';
import { materialKit } from './materialKit';
import type { MaterialKit } from './materialKit';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<{ earth?: number; damp?: number } | null>) => void) | null;
  postMessage(message: MaterialKit | EarthKit, transfer?: Transferable[]): void;
};

ctx.onmessage = (e) => {
  const kit = e.data?.earth
    ? earthKit(e.data.earth)
    : e.data?.damp
      ? dampKit(e.data.damp)
      : materialKit();
  ctx.postMessage(kit, [kit.data.buffer]);
};
