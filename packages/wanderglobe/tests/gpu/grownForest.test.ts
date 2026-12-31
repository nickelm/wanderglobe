/**
 * The grown trees' impostors as they are baked on the GPU (WP-2.248c): the layers of the kinds that
 * keep their older model come over to the texel, a grown tree fills its frames, stands on its foot in
 * each, and still covers them at the last level; without grown trees the layer is as it was.
 */
import { describe, expect, it } from 'vitest';
import type { Texture } from 'three/webgpu';
import { float } from 'three/tsl';
import { ForestLayer, IMPOSTOR_IDS } from '../../src/render/world/forest/forestLayer';
import type { TreeKind } from '../../src/render/world/forest/forestLayer';
import {
  IMPOSTOR_CELL,
  IMPOSTOR_FRAMES,
  IMPOSTOR_MAX_LOD,
} from '../../src/render/world/forest/impostors';
import type { ImpostorAtlas } from '../../src/render/world/forest/impostors';
import { DrawingPipelines } from '../../src/render/common/drawingPipelines';
import type { TerrainRenderer } from '../../src/render/world/terrain/terrainRenderer';
import { KitStage } from '../../tools/grownKit.scene';
import { readTrees } from '../../tools/treeKitFile';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
const SIDE = IMPOSTOR_FRAMES * IMPOSTOR_CELL;

describe.skipIf(!gpu)('the grown trees’ impostors (GPU)', () => {
  it('are baked beside the older kinds’', { timeout: 120_000 }, async () => {
    const head = await headlessRenderer(gpu!.device, 64, 64, 4);
    const stage = new KitStage(head.renderer, true);
    const layer = new ForestLayer(
      { exaggerationUniform: float(1) } as unknown as TerrainRenderer,
      stage.lighting,
      stage.climate,
      stage.land,
    );
    expect(layer.grown).toBeNull();
    const was = (layer as unknown as { atlas: ImpostorAtlas }).atlas;
    const { columns } = was;
    // Kept here: three lets the texture's own go once it is on the GPU.
    const { data: old, width } = was.color.mipmaps![0] as unknown as {
      data: Uint8Array;
      width: number;
    };
    layer.grow(Promise.resolve(readTrees('grown')), head.renderer);
    for (let i = 0; i < 200 && !layer.step(); i++) {
      await gpu!.finish();
      await new Promise((r) => setTimeout(r, 20));
    }
    await gpu!.finish();
    expect(gpu!.errors).toEqual([]);
    const { atlas, layers, shapes } = layer.grown!;
    // The older kinds left, then a layer a shape, and one of its bare twigs if it drops its leaves.
    const { layerIds } = layer as unknown as { layerIds: string[] };
    const kept = IMPOSTOR_IDS.filter((x) => layerIds.includes(x));
    expect(kept.some((x) => x in shapes)).toBe(false);
    expect(kept.length).toBeGreaterThan(0);
    const count = Object.entries(shapes).reduce(
      (n, [kind, list]) => n + list.length * (/fir|pine/.test(kind) ? 1 : 2),
      0,
    );
    expect(layers.length).toBe(kept.length + count);
    const layerOf = (kind: TreeKind, own: number, bare: boolean) =>
      layer.grown!.impostorOf(kind, own, 1, bare).layer;

    const backend = head.renderer.backend as unknown as {
      get(t: Texture): { texture: GPUTexture };
    };
    /** A layer's texels at a level. */
    const read = async (at: number, level: number): Promise<Uint8Array> => {
      const n = SIDE >> level;
      const buffer = gpu!.device.createBuffer({
        size: n * n * 4,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      const e = gpu!.device.createCommandEncoder();
      const origin = [(at % atlas.columns) * n, Math.floor(at / atlas.columns) * n];
      e.copyTextureToBuffer(
        { texture: backend.get(atlas.color).texture, mipLevel: level, origin },
        { buffer, bytesPerRow: n * 4 },
        [n, n],
      );
      gpu!.device.queue.submit([e.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      return new Uint8Array(buffer.getMappedRange().slice(0));
    };
    // The last of the older kinds, which moved up.
    const id = IMPOSTOR_IDS.indexOf(kept.at(-1)!);
    expect(id).toBeGreaterThan(kept.length - 1);
    const moved = await read(kept.length - 1, 0);
    let differs = 0;
    for (let y = 0; y < SIDE; y += 7)
      for (let x = 0; x < SIDE; x += 7) {
        const from =
          ((Math.floor(id / columns) * SIDE + y) * width + (id % columns) * SIDE + x) * 4;
        for (let c = 0; c < 4; c++) if (moved[(y * SIDE + x) * 4 + c] !== old[from + c]) differs++;
      }
    expect(differs).toBe(0);

    const cover = (px: Uint8Array) => {
      let sum = 0;
      for (let i = 3; i < px.length; i += 4) sum += px[i]! / 255;
      return sum / (px.length / 4);
    };
    // A leafy tree, one that drops nothing, and the last layer of the atlas, which is of twigs.
    const oak = layerOf('tree-oak', 1, false);
    for (const at of [oak, layerOf('tree-fir', 1, false), layers.length - 1]) {
      const first = cover(await read(at, 0));
      expect(first, `layer ${at}`).toBeGreaterThan(0.05);
      expect(first, `layer ${at}`).toBeLessThan(0.75);
      // The levels keep the tree as full as it is.
      for (let l = 1; l <= IMPOSTOR_MAX_LOD; l++)
        expect(cover(await read(at, l)) / first, `layer ${at}, level ${l}`).toBeCloseTo(1, 1);
    }
    // A fir is as it is all year; an oak in winter is thinner than in leaf.
    expect(layerOf('tree-fir', 1, true)).toBe(layerOf('tree-fir', 1, false));
    const bare = cover(await read(layerOf('tree-oak', 1, true), 0));
    expect(bare).toBeLessThan(cover(await read(oak, 0)));
    layer.dispose?.();
    stage.dispose();
    head.dispose();
  });

  it('are baked where the pipelines compile beside the page', { timeout: 120_000 }, async () => {
    const head = await headlessRenderer(gpu!.device, 64, 64, 4);
    const pipelines = DrawingPipelines.on(head.renderer);
    const stage = new KitStage(head.renderer, true);
    const layer = new ForestLayer(
      { exaggerationUniform: float(1) } as unknown as TerrainRenderer,
      stage.lighting,
      stage.climate,
      stage.land,
    );
    // Two kinds are enough: each has a material of its own to wait for.
    const kit = [...readTrees('grown')!].filter(([id]) => /^(oak|fir)-(grown|young)$/.test(id));
    layer.grow(Promise.resolve(new Map(kit)), head.renderer);
    const until = performance.now() + 60_000;
    let there = false;
    while (!there && performance.now() < until) {
      there = layer.step();
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(pipelines.skipped).toBeGreaterThan(0);
    expect(layer.grown!.baker.left).toBe(0);
    expect(there).toBe(true);
    await gpu!.finish();
    expect(gpu!.errors).toEqual([]);
    layer.dispose?.();
    stage.dispose();
    head.dispose();
  });
});
