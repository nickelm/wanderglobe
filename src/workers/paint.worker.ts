/** The painted kit's worker (WP-2.43a): paints the kit once off the main thread; see paintKit.ts. */
import { paintKit } from './paintKit';
import type { PaintKit } from './paintKit';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<{ size: number }>) => void) | null;
  postMessage(message: PaintKit, transfer?: Transferable[]): void;
};

ctx.onmessage = (e) => {
  const kit = paintKit(e.data.size);
  ctx.postMessage(kit, [kit.albedo.buffer, kit.slope.buffer]);
};
