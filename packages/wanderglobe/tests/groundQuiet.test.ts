/** When the work that nobody waits for gets its turn (`WorldScene.quiet`): a scene of made parts, no GPU. */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { WorldScene } from '../src/render/world/worldScene';

const R = 1e6;

function stage(height = 60) {
  const terrain = { nearMissing: false, stands: true, standsAt: () => terrain.stands };
  const scene = Object.assign(Object.create(WorldScene.prototype) as { quiet(): Promise<void> }, {
    terrain,
    orbit: { radius: R },
    lastEye: new Vec3d(R + height, 0, 0),
    groundAt: performance.now(),
    hurried: false,
    resting: false,
  });
  const took = async () => {
    const t = performance.now();
    await scene.quiet();
    return performance.now() - t;
  };
  return { terrain, scene, took };
}

describe('the turn of work that nobody waits for', () => {
  it('comes at once where the ground stands still, and high up', async () => {
    expect(await stage().took()).toBeLessThan(90);
    const high = stage(50_000);
    high.terrain.stands = false;
    expect(await high.took()).toBeLessThan(90);
  });

  it('waits while the page draws something else', async () => {
    const { scene, took } = stage();
    scene.resting = true;
    setTimeout(() => (scene.resting = false), 300);
    expect(await took()).toBeGreaterThan(280);
  });

  it('waits for ground that is missing, then for it to stand still, but not for ever', async () => {
    const { terrain, took } = stage();
    terrain.nearMissing = true;
    terrain.stands = false;
    setTimeout(() => (terrain.nearMissing = false), 300);
    const ms = await took();
    expect(ms).toBeGreaterThan(1200);
    expect(ms).toBeLessThan(2800);
    terrain.nearMissing = true;
    setTimeout(() => ((terrain.nearMissing = false), (terrain.stands = true)), 300);
    expect(await took()).toBeLessThan(900);
  });
});
