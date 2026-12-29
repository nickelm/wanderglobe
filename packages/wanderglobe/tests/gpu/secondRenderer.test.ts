/**
 * Two renderers in one page. Every output quad of three's (tone mapping, onto the canvas) is drawn
 * with one camera that all renderers share. A renderer with a reversed depth buffer, as the
 * engine's, turns that camera round, and nothing turns it back: a renderer without one then puts
 * an empty picture on its canvas, with no error. So whoever draws beside the engine, as Nornir's
 * character creator does, asks for a reversed depth buffer too.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  Color,
  NodeMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  QuadMesh,
  Scene,
  WebGPURenderer,
} from 'three/webgpu';
import { testGpu } from './device';

const gpu = await testGpu();
const SIZE = 16;
const FORMAT = 'rgba8unorm';

async function painter(device: GPUDevice, reversedDepthBuffer: boolean) {
  let screen: GPUTexture | null = null;
  const context = {
    configure() {},
    unconfigure() {},
    getCurrentTexture: () =>
      (screen ??= device.createTexture({
        size: [SIZE, SIZE],
        format: FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      })),
  };
  const canvas = {
    width: SIZE,
    height: SIZE,
    style: {},
    getContext: () => context,
    addEventListener() {},
    removeEventListener() {},
  } as unknown as HTMLCanvasElement;
  const renderer = new WebGPURenderer({ canvas, device, reversedDepthBuffer });
  await renderer.init();
  const { _animation } = renderer as unknown as { _animation: { setContext(c: unknown): void } };
  _animation.setContext({ requestAnimationFrame: () => 0, cancelAnimationFrame() {} });
  renderer.setSize(SIZE, SIZE, false);
  const scene = new Scene();
  scene.background = new Color(1, 1, 1);
  const camera = new PerspectiveCamera(30, 1, 0.1, 10);
  /** Draws a white scene; the middle of what the canvas then holds. */
  return async (): Promise<number[]> => {
    screen?.destroy();
    screen = null;
    renderer.render(scene, camera);
    const bytes = 256 * SIZE;
    const read = device.createBuffer({
      size: bytes,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture: screen! }, { buffer: read, bytesPerRow: 256 }, [
      SIZE,
      SIZE,
    ]);
    device.queue.submit([encoder.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const at = 256 * (SIZE / 2) + 4 * (SIZE / 2);
    const pixel = [...new Uint8Array(read.getMappedRange()).slice(at, at + 4)];
    read.destroy();
    return pixel;
  };
}

describe.skipIf(!gpu)('a renderer beside the engine’s', () => {
  // three asks the browser for the canvas's format.
  beforeAll(() => vi.stubGlobal('navigator', { gpu: { getPreferredCanvasFormat: () => FORMAT } }));
  afterAll(() => vi.unstubAllGlobals());

  it('draws where it has a reversed depth buffer too, and an empty picture where not', async () => {
    const white = [255, 255, 255, 255];
    const plain = await painter(gpu!.device, false);
    expect(await plain()).toEqual(white);
    const engine = await painter(gpu!.device, true);
    expect(await engine()).toEqual(white);
    // Where three has learned to keep them apart this fails: then the creator is free to choose.
    expect(await plain()).toEqual([0, 0, 0, 0]);
    const beside = await painter(gpu!.device, true);
    expect(await beside()).toEqual(white);
    // It is that camera, and nothing else.
    const { camera } = new QuadMesh(new NodeMaterial()) as unknown as {
      camera: OrthographicCamera;
    };
    (camera as unknown as { _reversedDepth: boolean })._reversedDepth = false;
    camera.updateProjectionMatrix();
    expect(await plain()).toEqual(white);
    expect(gpu!.errors).toEqual([]);
  });
});
