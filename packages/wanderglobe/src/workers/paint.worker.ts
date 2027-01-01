/**
 * The painted kit's worker (WP-2.43a): paints the kit once off the main thread; see paintKit.ts.
 * Asked for the flowers it paints their heads instead (WP-2.160b, flowerPaint.ts).
 */
import { paintFlowers } from './flowerPaint';
import type { FlowerAtlas } from './flowerPaint';
import { paintKit } from './paintKit';
import type { PaintKit } from './paintKit';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<{ size: number } | { flowers: true }>) => void) | null;
  postMessage(message: PaintKit | FlowerAtlas, transfer?: Transferable[]): void;
};

ctx.onmessage = (e) => {
  if ('flowers' in e.data) {
    const atlas = paintFlowers();
    ctx.postMessage(
      atlas,
      atlas.levels.map((l) => l.data.buffer),
    );
    return;
  }
  const kit = paintKit(e.data.size);
  ctx.postMessage(kit, [kit.albedo.buffer, kit.slope.buffer]);
};
