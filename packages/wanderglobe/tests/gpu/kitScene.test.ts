/**
 * A grown town drawn on a real GPU (P-065): the materials compile and draw without a validation
 * error, the budgets hold at street level and from afar, walls turned from the sun stay readable,
 * panes light warm after dark by the settlement's lighting, and nothing stays when a plan goes.
 * The town is the preview tool's (`tools/grownKit.scene.ts`), denser than the generator's, whose
 * towns take about 600,000 triangles at street level where it takes 700,000.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { KitStage, roll, stageStreet, stageTown } from '../../tools/grownKit.scene';
import { readKit, readKitFile } from '../../tools/kitDisk';
import { BANNERS } from '../../src/render/world/city/dyes';
import { growSettlement } from '../../src/world/settlements/grown';
import { patchHeight } from '../../src/world/settlements/grown/groundPatch';
import { PACKS } from '../../src/world/settlements/grown/packs';
import type { GrownPlan } from '../../src/world/settlements/grown/types';
import { place, plain } from '../grownSites';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';
import type { HeadlessRenderer } from './renderer';

const W = 256;
const H = 144;
const gpu = await testGpu();

describe.skipIf(!gpu)('a grown town on the GPU', () => {
  let head: HeadlessRenderer;
  let stage: KitStage;
  const town = stageTown();

  const street = () => stage.look([-52, 1.5, 1.7], [0, 3, 3.4], 60);
  /** Settles, draws and reads a frame: its pixels as [r, g, b]. */
  const frame = async (): Promise<number[][]> => {
    stage.settle();
    stage.draw();
    stage.draw();
    await gpu!.finish();
    expect(gpu!.errors).toEqual([]);
    const rgb = await head.readRgb();
    return Array.from({ length: W * H }, (_, i) => [...rgb.subarray(i * 3, i * 3 + 3)]);
  };
  const amber = (px: number[][]) =>
    px.filter(([r, g, b]) => r! > 110 && r! > g! * 1.15 && g! > b! * 1.1).length;

  beforeAll(async () => {
    head = await headlessRenderer(gpu!.device, W, H);
    stage = new KitStage(head.renderer, false);
    stage.camera.aspect = W / H;
    const found = readKit('medieval-north');
    if (found) stage.layer.setKit(found.kit, found.manifest);
    stage.layer.setPlan(0, stage.frame, town, roll);
  }, 120_000);
  afterAll(() => {
    stage?.dispose();
    head?.dispose();
  });

  it('keeps street level within its budget, shadows included', async () => {
    stage.setSun(42, 215);
    street();
    const px = await frame();
    expect(stage.counted.draws).toBeLessThan(120);
    expect(stage.counted.triangles).toBeLessThan(750_000);
    expect(stage.counted.shadowDraws).toBeGreaterThan(0);
    expect(stage.layer.covers(0)).toBe(true);
    // Something stands on both sides of the street: few pixels are sky or grass there.
    const mean = (k: number) => px.reduce((n, p) => n + p[k]!, 0) / px.length;
    expect(mean(0)).toBeGreaterThan(mean(2));
  }, 240_000);

  it('does not let walls turned from the sun go black', async () => {
    stage.setSun(35, 20);
    stage.look([-36, 0, 1.7], [-26, 9, 2.6], 60);
    const px = await frame();
    const black = px.filter((p) => Math.max(...p) < 16).length / px.length;
    expect(black).toBeLessThan(0.08);
  }, 240_000);

  it('keeps the vista within its budget', async () => {
    stage.setSun(30, 235);
    stage.look([-260, -210, 60], [0, 0, 4], 45);
    await frame();
    expect(stage.counted.draws).toBeLessThan(40);
    expect(stage.counted.triangles).toBeLessThan(300_000);
  }, 240_000);

  it('lights its panes by the settlement’s lighting level', async () => {
    stage.setSun(-12, 280);
    street();
    stage.layer.setLighting(0, 1);
    const lit = amber(await frame());
    stage.layer.setLighting(0, 0);
    const dark = amber(await frame());
    stage.layer.setLighting(0, 1);
    expect(lit).toBeGreaterThan(20);
    expect(dark).toBeLessThan(lit * 0.1);
  }, 240_000);

  it('builds a ruined house again, and only what holds it', () => {
    street();
    stage.settle();
    stage.layer.setRuin(0, 80, 'burnt');
    stage.layer.buildBudgetMs = 0;
    stage.updateLayer();
    expect(stage.layer.stats.pending).toBeGreaterThan(0);
    expect(stage.layer.stats.pending).toBeLessThanOrEqual(3);
    stage.settle();
    stage.layer.setRuin(0, 80, null);
    stage.settle();
  }, 120_000);

  it('takes another color for its flags, its light and its ruins kept (WP-2.235)', () => {
    stage.updateLayer();
    stage.layer.setRuin(0, 80, 'burnt');
    stage.settle();
    const before = { ...stage.layer.stats };
    stage.layer.setBanner(0, BANNERS.green);
    stage.settle();
    expect(stage.layer.covers(0)).toBe(true);
    expect(stage.layer.stats).toMatchObject({
      cells: before.cells,
      triangles: before.triangles,
      instances: before.instances,
      smokes: before.smokes,
    });
    stage.layer.setRuin(0, 80, null);
    stage.layer.setBanner(0, BANNERS.red);
    stage.settle();
  }, 120_000);

  it('covers a town a walker has moved in, its finer cells still to be built', () => {
    const { layer } = stage;
    stage.look([-52, 1.5, 1.7], [0, 3, 3.4], 60);
    stage.settle();
    const budget = layer.buildBudgetMs;
    layer.buildBudgetMs = 0;
    stage.look([20, 2, 1.7], [60, 3, 3.4], 60);
    stage.updateLayer();
    expect(layer.stats.pending).toBeGreaterThan(3);
    expect(layer.covers(0)).toBe(true);
    layer.buildBudgetMs = budget;
    stage.settle();
  }, 120_000);

  it('draws a northern and an earthen settlement together, each with its own kit', async () => {
    const { layer } = stage;
    stage.setSun(42, 215);
    // From over the open ground between them, both in view.
    stage.look([-128, -138, 13], [20, -134, 0], 62);
    const alone = await frame();
    const one = { ...layer.stats };
    // Nothing of a kit that no settlement needs: not read, no pools, no material.
    const pools = () => {
      const names: string[] = [];
      layer.group.traverse((o) => {
        if (o.name.startsWith('kit:') && o.visible) names.push(o.name);
      });
      return names;
    };
    const earthen = (n: string) => n.includes('earthen-courts:');
    const material = (name: string) => {
      let found = 0;
      layer.group.traverse((o) => {
        if ((o as { material?: { name?: string } }).material?.name === name) found++;
      });
      return found;
    };
    expect(layer.loadedKits).toEqual(['medieval-north']);
    expect(pools().some(earthen)).toBe(false);
    expect(material('kitEarthShell')).toBe(0);
    const northern = pools().filter((n) => n.includes('medieval-north:'));
    const asked: string[] = [];
    layer.readKit = (id) => {
      asked.push(id);
      return Promise.resolve(readKitFile(id));
    };
    layer.setPlan(1, stage.beside(), stageStreet('earthen-courts'), roll);
    const { manifest } = readKit('earthen-courts')!;
    await Promise.all([
      layer.useKit('earthen-courts', manifest),
      layer.useKit('earthen-courts', manifest),
      layer.useKit('medieval-north', null),
    ]);
    expect(asked).toEqual(['earthen-courts']);
    // The other town's cells stand as they were: only the new plan's are pending.
    stage.updateLayer();
    expect(layer.covers(0)).toBe(true);
    const both = await frame();
    expect(layer.loadedKits.sort()).toEqual(['earthen-courts', 'medieval-north']);
    expect(pools().filter((n) => n.includes('medieval-north:'))).toEqual(northern);
    expect(material('kitShell')).toBeGreaterThan(0);
    expect(material('kitEarthShell')).toBeGreaterThan(0);
    expect(layer.stats.draws).toBeGreaterThan(one.draws);
    // The town in the picture's left half is the same picture; the right half has a new street.
    const differs = (x0: number, x1: number, both: number[][]) => {
      let n = 0;
      for (let y = 0; y < H; y++)
        for (let x = x0; x < x1; x++)
          if (both[y * W + x]!.some((v, c) => Math.abs(v - alone[y * W + x]![c]!) > 3)) n++;
      return n / (H * (x1 - x0));
    };
    expect(differs(0, W >> 2, both)).toBeLessThan(0.01);
    expect(differs(W >> 1, W, both)).toBeGreaterThan(0.08);
    // Without it the picture is the one before, but for the smoke.
    layer.removePlan(1);
    expect(differs(0, W, await frame())).toBeLessThan(0.01);
  }, 300_000);

  it('draws houses on posts with their own surface, made when they first come (WP-2.212)', async () => {
    const { layer } = stage;
    const found = readKit('raised-timber');
    if (!found) return;
    const material = (name: string) => {
      let n = 0;
      layer.group.traverse((o) => {
        if ((o as { material?: { name?: string } }).material?.name === name) n++;
      });
      return n;
    };
    expect(material('kitDampShell')).toBe(0);
    layer.setKit(found.kit, found.manifest);
    layer.setPlan(1, stage.beside(), stageStreet('raised-timber'), roll);
    stage.setSun(42, 215);
    stage.look([-96, -190, 5], [-20, -197, 3], 62);
    const px = await frame();
    expect(material('kitDampShell')).toBeGreaterThan(0);
    // Neither black nor blown out.
    const mean = px.reduce((sum, [r, g, b]) => sum + (r! + g! + b!) / 3, 0) / px.length;
    expect(mean).toBeGreaterThan(40);
    expect(mean).toBeLessThan(215);
    layer.removePlan(1);
  }, 300_000);

  it('gives everything back when the plan goes', () => {
    const before = stage.layer.stats.cells;
    expect(before).toBeGreaterThan(0);
    stage.layer.removePlan(0);
    stage.updateLayer();
    expect(stage.layer.stats).toMatchObject({
      cells: 0,
      triangles: 0,
      instances: 0,
      pending: 0,
      smokes: 0,
    });
    expect(stage.layer.covers(0)).toBe(false);
  });

  it('draws a border village’s neighbors’ houses from their own kit (WP-2.211)', () => {
    const { layer } = stage;
    const site = place('border', 300, plain());
    const grow = (share: number) =>
      growSettlement(
        { ...site.input, guests: { pack: 'earthen-courts', share, toward: [1, 0] } },
        site.patch,
        11,
        PACKS['medieval-north']!,
      );
    const found = readKit('earthen-courts');
    if (found) layer.setKit(found.kit, found.manifest);
    const ground = (x: number, y: number) => patchHeight(site.patch, x, y);
    const draw = (plan: GrownPlan) => {
      stage.look([-90, -60, 30], [0, 0, 24], 60);
      layer.setPlan(0, stage.frame, plan, ground);
      stage.settle();
      stage.updateLayer();
      expect(layer.covers(0)).toBe(true);
      return { ...layer.stats };
    };
    const alone = draw(grow(0));
    layer.removePlan(0);
    const plan = grow(0.5);
    const mixed = draw(plan);
    // More pools, for the second kit's parts and materials, and no more than that.
    expect(mixed.draws).toBeGreaterThan(alone.draws);
    expect(mixed.draws).toBeLessThan(alone.draws * 2.5);
    // A neighbor's house that burns is built again, and only what holds it.
    const theirs = plan.grown.houses.findIndex((h) => h.pack && h.state === 'sound');
    expect(theirs).toBeGreaterThanOrEqual(0);
    layer.setRuin(0, theirs, 'burnt');
    layer.buildBudgetMs = 0;
    stage.updateLayer();
    expect(layer.stats.pending).toBeGreaterThan(0);
    expect(layer.stats.pending).toBeLessThanOrEqual(3);
    layer.removePlan(0);
    stage.updateLayer();
    expect(layer.stats).toMatchObject({ cells: 0, triangles: 0, instances: 0, smokes: 0 });
  }, 120_000);

  it('smokes as soon as a plan comes, though the eye stands still', () => {
    street();
    stage.updateLayer();
    expect(stage.layer.stats.smokes).toBe(0);
    stage.layer.setPlan(0, stage.frame, stageTown(), roll);
    stage.updateLayer();
    expect(stage.layer.stats.smokes).toBeGreaterThan(5);
    stage.layer.removePlan(0);
    stage.updateLayer();
    expect(stage.layer.stats.smokes).toBe(0);
  });
});
