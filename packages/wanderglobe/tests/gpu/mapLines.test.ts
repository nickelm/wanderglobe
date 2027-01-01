/**
 * The map's lines on the GPU: what is added to a layer that was drawn appears, and a map at rest
 * uploads none of them again (a planet's paths are tens of megabytes).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { uniform } from 'three/tsl';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { Vec3d } from '../../src/core/vec3d';
import { MapOverlayLayer } from '../../src/render/map/overlays/mapOverlayLayer';
import type { MapOverlays } from '../../src/render/map/overlays/mapOverlayModel';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
const RADIUS = 500_000;

/** A line across the view at a height over its middle (rad). */
const across = (lat: number): MapOverlays<'paths'> => ({
  lines: [
    {
      layer: 'paths',
      points: Float64Array.from(
        [-0.2, 0, 0.2].flatMap((lon) => [
          Math.cos(lat) * Math.cos(lon),
          Math.sin(lat),
          Math.cos(lat) * Math.sin(lon),
        ]),
      ),
      style: {
        color: 0xffffff,
        width: 4,
        casing: 0,
        casingOpacity: 0,
        dash: 0,
        duty: 1,
        roundEnds: true,
        teeth: null,
      },
      bands: ['globe'],
    },
  ],
  marks: [],
});

describe.skipIf(!gpu)("the map's lines on the GPU", () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows added lines, and uploads none again at rest', async () => {
    const head = await headlessRenderer(gpu!.device, 128, 128);
    const layer = new MapOverlayLayer<'paths'>(
      RADIUS,
      { exaggeration: uniform(1) },
      { layers: ['paths'] },
    );
    const scene = new Scene();
    scene.add(layer.group);
    const camera = new PerspectiveCamera(40, 1, 1e3, 1e7);
    camera.up.set(0, 1, 0);
    camera.lookAt(-1, 0, 0);
    const eye = new Vec3d(3 * RADIUS, 0, 0);
    const pixel = (40 * Math.PI) / 180 / 128;
    const draw = () => {
      layer.update(eye, pixel, 2 * RADIUS * pixel, { globe: 1, continent: 0, region: 0 });
      head.renderer.render(scene, camera);
    };
    const lit = async () => {
      draw();
      const rgb = await head.readRgb();
      return rgb.filter((v) => v > 128).length;
    };
    layer.addLines(across(0), () => 0);
    const one = await lit();
    expect(one).toBeGreaterThan(50);
    // Into the room the buffer has: the draw before made it.
    layer.addLines(across(0.3), () => 0);
    expect(await lit()).toBeGreaterThan(1.6 * one);

    draw();
    const write = vi.spyOn(gpu!.device.queue, 'writeBuffer');
    draw();
    const bytes = write.mock.calls.map(([, , data]) => (data as ArrayBufferView).byteLength);
    expect(Math.max(0, ...bytes)).toBeLessThan(4096);
    await gpu!.finish();
    expect(gpu!.errors).toEqual([]);
    layer.dispose();
    head.dispose();
  });
});
