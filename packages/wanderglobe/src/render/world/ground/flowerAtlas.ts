/**
 * The flowers' pictures as a texture (WP-2.160b), one for every view: painted by the ground
 * paint's worker (`workers/flowerPaint.ts`), and here where there is none (the tests, the tools).
 * Until they are there every head is empty, and none is drawn.
 */
import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
} from 'three/webgpu';
import { workerFromBase } from '../../../core/assets';
import {
  FLOWER_COLUMNS,
  FLOWER_LEVELS,
  FLOWER_ROWS,
  FLOWER_TILE,
  paintFlowers,
} from '../../../workers/flowerPaint';
import type { FlowerAtlas } from '../../../workers/flowerPaint';

let atlasTexture: DataTexture | null = null;

/** The atlas's texture; the first call has it painted. */
export function flowerTexture(): DataTexture {
  if (atlasTexture) return atlasTexture;
  const width = FLOWER_TILE * FLOWER_COLUMNS;
  const height = FLOWER_TILE * FLOWER_ROWS;
  const t = new DataTexture(null, width, height, RGBAFormat, UnsignedByteType);
  t.name = 'flowers';
  t.colorSpace = SRGBColorSpace;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = false;
  const put = ({ levels }: Pick<FlowerAtlas, 'levels'>) => {
    t.image = levels[0]!;
    t.mipmaps = levels as unknown as typeof t.mipmaps;
    t.needsUpdate = true;
  };
  const blank = Array.from({ length: FLOWER_LEVELS }, (_, l) => ({
    data: new Uint8Array((width >> l) * (height >> l) * 4),
    width: width >> l,
    height: height >> l,
  }));
  atlasTexture = t;
  if (typeof Worker !== 'undefined' && typeof window !== 'undefined') {
    try {
      const worker =
        workerFromBase('paint') ??
        new Worker(new URL('../../../workers/paint.worker.ts', import.meta.url), {
          type: 'module',
        });
      put({ levels: blank });
      worker.onmessage = (e: MessageEvent<FlowerAtlas>) => {
        put(e.data);
        worker.terminate();
      };
      worker.onerror = () => {
        worker.terminate();
        put(paintFlowers());
      };
      worker.postMessage({ flowers: true });
      return t;
    } catch {
      // No worker here after all.
    }
  }
  put(paintFlowers());
  return t;
}
