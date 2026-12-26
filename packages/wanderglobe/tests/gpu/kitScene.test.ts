/**
 * A grown town drawn on a real GPU (P-065): the materials compile and draw without a validation
 * error, the budgets hold at street level and from afar, walls turned from the sun stay readable,
 * panes light warm after dark by the settlement's lighting, and nothing stays when a plan goes.
 * The town is the preview tool's (`tools/grownKit.scene.ts`), denser than the generator's, whose
 * towns take about 600,000 triangles at street level where it takes 700,000.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { KitStage, readKit, roll, stageTown } from '../../tools/grownKit.scene';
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
});
