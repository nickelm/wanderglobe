/**
 * The forest floor's saplings, bushes and ferns as grown plants (WP-2.159, WP-2.160a), drawn by the floor's layer with
 * the pipelines compiled beside the page, as the app does: none is left out for good, each kind shows
 * in its near and its far form, and the layer without the kit draws the specs it drew.
 */
import { describe, expect, it } from 'vitest';
import type { Mesh } from 'three/webgpu';
import type { Vec3d } from '../../src/core/vec3d';
import { DrawingPipelines } from '../../src/render/common/drawingPipelines';
import { FLOOR_KIT } from '../../src/render/world/ground/coverKit';
import type { ItemKind } from '../../src/render/world/ground/coverKit';
import { PAINT_COVER } from '../../src/render/world/ground/coverPaint';
import { GroundCoverLayer, runsOf } from '../../src/render/world/ground/groundCoverLayer';
import { TerrainRenderer } from '../../src/render/world/terrain/terrainRenderer';
import { KitStage, roll } from '../../tools/grownKit.scene';
import { readTrees } from '../../tools/treeKitFile';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
const SIZE = 128;
const KINDS: ItemKind[] = ['floor-sapling-fir', 'floor-sapling-leaf', 'floor-bush', 'floor-fern'];

interface Inside {
  chunks: Map<string, object>;
  meshes: Map<string, Mesh>;
  anchor: Vec3d;
  drawn: readonly { kind: ItemKind; model: string }[];
  fill(eye: Vec3d, ranges: number[]): Generator<void, void>;
}

describe.skipIf(!gpu)('the grown undergrowth (GPU)', () => {
  it('draws every kind, near and far', { timeout: 240_000 }, async () => {
    const head = await headlessRenderer(gpu!.device, SIZE, SIZE, 4);
    const pipelines = DrawingPipelines.on(head.renderer);
    const stage = new KitStage(head.renderer, false);
    stage.camera.aspect = 1;
    const roots = PAINT_COVER.roots.value;
    PAINT_COVER.roots.value = 0;
    const terrain = new TerrainRenderer(stage.lighting, stage.climate);
    const layer = new GroundCoverLayer(
      terrain,
      stage.lighting,
      stage.climate,
      stage.land,
      FLOOR_KIT,
    );
    const inside = layer as unknown as Inside;
    const own = inside.drawn.map((d) => d.model);
    expect(own).toContain('floor-sapling-fir');

    layer.grow(Promise.resolve(readTrees('grown')), head.renderer);
    // Nothing of the old look shows while the new one is made.
    expect(inside.drawn.some((d) => KINDS.includes(d.kind))).toBe(false);
    while (!layer.undergrowth) await new Promise((r) => setTimeout(r, 5));
    expect(inside.drawn.filter((d) => KINDS.includes(d.kind))).toHaveLength(11);
    // A sample of each material is there to compile before a world is open.
    expect(layer.sample(head.renderer).length).toBeGreaterThanOrEqual(4);

    stage.look([0, -4, 1.4], [0, 0, 0.7], 40);
    stage.setSun(50, 215);
    stage.layer.group.add(layer.group);
    /** The frame with `kind` standing 4 m ahead, once every pipeline is there. */
    const frame = async (kind: ItemKind | null, far: boolean, turn: number) => {
      inside.chunks.clear();
      if (kind) {
        const p = stage.point(0, 0, roll(0, 0));
        const u = p.clone().normalize();
        const item = [0, 0, 0, 0, 0, 0, u.x, u.y, u.z, 1, turn, 12, 0, 0.1, 0.1, 0.1, 0, 0, 0];
        const list = Float32Array.from(item);
        inside.chunks.set('stage', {
          origin: p,
          lift: 0,
          lists: new Map([[kind, list]]),
          roots: new Map(),
          runs: new Map([[kind, runsOf(list)]]),
        });
      }
      layer.simpleFrom = far ? 0.01 : null;
      layer.fillBudgetMs = Infinity;
      for (const _ of inside.fill(
        stage.eye.clone(),
        inside.drawn.map(() => 100),
      ));
      const at = inside.anchor.clone().sub(stage.eye);
      for (const m of inside.meshes.values()) m.position.set(at.x, at.y, at.z);
      const until = performance.now() + 60_000;
      for (;;) {
        const before = pipelines.skipped;
        stage.draw();
        await gpu!.finish();
        if (pipelines.skipped === before) break;
        if (performance.now() > until) throw new Error('a pipeline never came');
        await new Promise((r) => setTimeout(r, 20));
      }
      return { rgb: await head.readRgb(), stats: { ...layer.stats } };
    };
    const empty = await frame(null, false, 0);
    for (const kind of KINDS)
      // Two turns: a leafy place has two species (`isBirch`).
      for (const turn of kind === 'floor-sapling-leaf' ? [0.01, 0.03] : [1])
        for (const far of [false, true]) {
          const { rgb, stats } = await frame(kind, far, turn);
          let other = 0;
          for (let i = 0; i < rgb.length; i += 3)
            if (Math.abs(rgb[i + 1]! - empty.rgb[i + 1]!) > 8) other++;
          const what = `${kind}, ${far ? 'far' : 'near'}, turned ${turn}`;
          expect(other / (SIZE * SIZE), what).toBeGreaterThan(0.02);
          expect(other / (SIZE * SIZE), what).toBeLessThan(0.6);
          expect(stats.instances, what).toBe(1);
          expect(stats.triangles, what).toBeLessThanOrEqual(far ? 60 : 250);
        }
    expect(gpu!.errors).toEqual([]);

    // Without a kit's file the floor keeps its own.
    const plain = new GroundCoverLayer(
      terrain,
      stage.lighting,
      stage.climate,
      stage.land,
      FLOOR_KIT,
    );
    plain.grow(Promise.resolve(null), head.renderer);
    await new Promise((r) => setTimeout(r, 50));
    expect((plain as unknown as Inside).drawn.map((d) => d.model)).toEqual(own);
    expect(plain.undergrowth).toBeNull();
    PAINT_COVER.roots.value = roots;
    plain.dispose();
    layer.dispose();
    stage.dispose();
    head.dispose();
  });
});
