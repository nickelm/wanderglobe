/**
 * Where three r187's WebGPU backend puts a partial scissor on a direct render into a
 * render target (WP-2.100's moving map inset): a red frame, then a green scene clipped
 * to an asymmetric scissor rect, read back. If the green lands in the rect's rows as
 * `RenderTarget.scissor`'s y counts them (three's convention: y up from the bottom),
 * the backend flips; if it lands at y texels from the top, the backend passes the rect
 * to `setScissorRect` unflipped (WebGPU's origin is the top left) and any caller on the
 * direct path — like the HUD's inset blit before three's framebuffer conversion — must
 * hand it a top-origin y. Prints the verdict and saves the frame.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/scissor.preview.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { Color, OrthographicCamera, Scene } from 'three/webgpu';
import { testGpu } from '../tests/gpu/device';
import { headlessRenderer } from '../tests/gpu/renderer';
import { encodePng } from './png';

it('the partial scissor on a direct render: which way is y', async () => {
  const gpu = await testGpu();
  if (!gpu) return;
  // Width a multiple of 64; the rect asymmetric so the two readings differ.
  const W = 256;
  const H = 256;
  const head = await headlessRenderer(gpu.device, W, H);
  const renderer = head.renderer;
  const target = renderer.getRenderTarget()!;
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const sceneA = new Scene();
  sceneA.background = new Color(0xff0000);
  renderer.setScissorTest(false);
  renderer.render(sceneA, camera);
  await gpu.finish();

  const rect = { x: 32, y: 32, w: 64, h: 64 };
  target.scissor.set(rect.x, rect.y, rect.w, rect.h);
  target.scissorTest = true;
  const sceneB = new Scene();
  sceneB.background = new Color(0x00ff00);
  renderer.render(sceneB, camera);
  await gpu.finish();

  const rgb = await head.readRgb();
  head.dispose();
  const at = (px: number, py: number) => {
    const i = (py * W + px) * 3;
    return [rgb[i]!, rgb[i + 1]!, rgb[i + 2]!] as const;
  };
  // Rows as readRgb gives them: top row first.
  const topRect = at(rect.x + 8, rect.y + 8);
  const bottomRect = at(rect.x + 8, H - rect.y - rect.h + 8);
  const far = at(rect.x + 8, H - rect.y - rect.h - 24);
  const green = (c: readonly number[]) => c[1]! > 200 && c[0]! < 60;
  console.log(
    `scissor rect (${rect.x}, ${rect.y}, ${rect.w}, ${rect.h}); ` +
      `green at ${rect.y + 8} from the top: ${green(topRect)} ${topRect.join(',')} | ` +
      `green at ${H - rect.y - rect.h + 8} from the top: ${green(bottomRect)} ${bottomRect.join(',')} | ` +
      `outside both: ${green(far)} ${far.join(',')}`,
  );
  console.log(
    green(topRect) && !green(bottomRect)
      ? 'VERDICT: the backend passes the rect unflipped — WebGPU reads y from the TOP; a direct caller must convert.'
      : green(bottomRect) && !green(topRect)
        ? 'VERDICT: the backend honors three bottom-origin y; the caller hands it a bottom-origin y.'
        : 'VERDICT: inconclusive — read the frame.',
  );
  const img = new Uint8Array(W * H * 3);
  img.set(rgb);
  const out = join(import.meta.dirname, 'out');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'scissor.png'), encodePng(W, H, img));
}, 300_000);
