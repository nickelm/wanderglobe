/**
 * The effects system inside the app's WorldScene on Dawn: its puffs, debris
 * and marks compile and draw with the scene's full lighting (cloud and terrain
 * shadow hooks, the flash lights on every surface) without GPU errors, and a cut clears them.
 */
import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../../src/core/cubeGrid';
import { MJ } from '../../src/core/units';
import { Vec3d } from '../../src/core/vec3d';
import { WorldScene } from '../../src/render/world/worldScene';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { expectNoGpuErrors, testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();

describe.skipIf(!gpu)('effects in the WorldScene', () => {
  it('draws explosions, columns and trails without GPU errors', async () => {
    const head = await headlessRenderer(gpu!.device, 256, 128);
    const R = DEFAULT_PLANET_PARAMS.radius;
    const scene = new WorldScene(head.renderer, {
      radius: R,
      grid: new CubeGrid(16),
      input: false,
    });
    scene.resize(head.width, head.height);
    scene.render(0);
    await gpu!.finish();
    const fx = scene.effects;
    const at = new Vec3d(0, R, 0);
    await expectNoGpuErrors(gpu!, async () => {
      fx.explode(at, 350 * MJ, 'ground');
      fx.explode(at.clone().scale((R + 300) / R), 40 * MJ, 'air');
      fx.handle({
        type: 'fire-started',
        time: 0,
        key: 'depot',
        at: [0, R, 50],
        kind: 'fuel',
        intensity: 1,
      });
      for (let i = 0; i < 6; i++) {
        const p = new Vec3d(i * 50, R + 1000, 0);
        fx.track('m', 'signal-smoke', { pos: p, vel: new Vec3d(600, 0, 0) });
        scene.render(1 / 30);
        await gpu!.finish();
      }
    });
    expect(fx.stats.live).toBeGreaterThan(20);
    expect(fx.stats.debris).toBeGreaterThan(0);
    expect(fx.stats.marks).toBeGreaterThan(0);
    // A cut: the puffs go, the columns (state) stay.
    scene.resetAtmosphere();
    scene.render(1 / 30);
    await gpu!.finish();
    expect(fx.stats.live).toBe(0);
    expect(fx.stats.columns).toBe(1);
    scene.dispose();
    head.dispose();
    // A few seconds alone (3 s on lavapipe); in a full run it waits for the GPU behind the other
    // suites, and on a loaded Windows machine passed the 30 s default (WP-1.9).
  }, 120_000);
});
