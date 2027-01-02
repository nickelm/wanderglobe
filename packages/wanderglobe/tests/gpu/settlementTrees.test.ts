/**
 * A settlement's trees as the forest's (WP-2.294) on the GPU: every tree is drawn once, near, middle
 * or far, in few draws; the older models are gone while the grown ones are there and come back without
 * them; a crown of masses has one form at a time.
 */
import { describe, expect, it } from 'vitest';
import { float } from 'three/tsl';
import { ForestLayer } from '../../src/render/world/forest/forestLayer';
import { SettlementTrees } from '../../src/render/world/forest/settlementTrees';
import type { TerrainRenderer } from '../../src/render/world/terrain/terrainRenderer';
import type { LeafMass } from '../../src/world/placement/crowns';
import { KitStage, planOfParts, roll, stageTown } from '../../tools/grownKit.scene';
import { readTrees } from '../../tools/treeKitFile';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();

describe.skipIf(!gpu)('a settlement’s trees (GPU)', () => {
  it('are the forest’s while it has grown ones', { timeout: 240_000 }, async () => {
    const head = await headlessRenderer(gpu!.device, 128, 64, 4);
    const stage = new KitStage(head.renderer, true);
    const forest = new ForestLayer(
      { exaggerationUniform: float(1) } as unknown as TerrainRenderer,
      stage.lighting,
      stage.climate,
      stage.land,
    );
    const trees = new SettlementTrees(
      forest,
      stage.lighting,
      stage.climate,
      stage.land,
      () => true,
    );
    const { layer } = stage;
    layer.trees = trees;
    layer.group.add(trees.group);
    const town = stageTown();
    const props = town.grown.props.filter((p) => p.part.startsWith('tree:'));
    props.push({ ...props[0]!, part: 'tree:palm', x: 3, y: 3 });
    layer.setPlan(1, stage.frame, planOfParts({ houses: [], props }));
    const masses = Array.from({ length: 12 }, (_, i): LeafMass => ({
      x: 4 * Math.cos(i),
      y: 4 * Math.sin(i),
      z: roll(0, 0) + 9 + (i % 3),
      radius: 1.3,
      half: 1,
      kind: 'leafy',
      seed: i,
    }));
    layer.setMasses(1, masses);

    stage.look([-20, -60, 2], [0, 0, 4]);
    stage.settle();
    stage.draw();
    // The older models, near and far.
    expect(trees.ready).toBe(false);
    expect(layer.stats.drawsBy[6]).toBeGreaterThan(1);
    expect(trees.stats.far).toBe(0);

    forest.grow(Promise.resolve(readTrees('grown')), head.renderer);
    for (let i = 0; i < 400 && !forest.step(); i++) {
      await gpu!.finish();
      await new Promise((r) => setTimeout(r, 20));
    }
    const grown = forest.grown!;
    layer.group.add(grown.group);
    const show = (from: [number, number, number]) => {
      stage.look(from, [0, 0, 4]);
      for (let i = 0; i < 2; i++) stage.settle();
      grown.gather([], stage.eye, 1, 230);
      grown.place(stage.eye);
      stage.draw();
    };
    show([-20, -60, 2]);
    expect(trees.ready).toBe(true);
    // The palm is left to the kit, in its cells and its quad.
    expect(layer.stats.drawsBy[6]).toBe(1);
    expect(trees.stats.trees).toBe(props.length - 1);
    expect(grown.stats.trees).toBe(props.length - 1);
    expect(trees.stats.draws).toBe(2);
    expect(trees.stats.shadowDraws).toBe(1);
    await gpu!.finish();
    expect(gpu!.errors).toEqual([]);

    // Far off every tree is a quad, and the masses have their far form alone, without a shadow.
    show([-300, -500, 30]);
    expect(grown.stats.trees).toBe(0);
    expect(trees.stats.far).toBe(props.length - 1);
    expect(trees.stats.draws).toBe(2);
    expect(trees.stats.shadowDraws).toBe(0);
    await gpu!.finish();
    expect(gpu!.errors).toEqual([]);

    // Standing still costs no new list.
    const { gathers } = grown.stats;
    stage.updateLayer();
    expect(grown.stats.gathers).toBe(gathers);
    expect(grown.stale(stage.eye)).toBe(false);

    forest.enabled = false;
    stage.settle();
    expect(layer.stats.drawsBy[7]).toBeGreaterThan(0);
    expect(trees.stats.far).toBeGreaterThan(-1);
    expect(trees.draws('tree:oak')).toBe(false);
    layer.removePlan(1);
    trees.dispose();
    forest.dispose?.();
    stage.dispose();
    head.dispose();
  });
});
