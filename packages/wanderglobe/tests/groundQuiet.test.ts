/** When tiles beside the view's own get their turn (`WorldScene.quiet`): a scene of made parts, no GPU. */
import { describe, expect, it } from 'vitest';
import { WorldScene } from '../src/render/world/worldScene';

function stage() {
  const terrain = { nearMissing: false };
  const scene = Object.assign(Object.create(WorldScene.prototype) as { quiet(): Promise<void> }, {
    terrain,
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

describe('the turn of tiles beside the view', () => {
  it('comes at once where no ground is missing', async () => {
    expect(await stage().took()).toBeLessThan(90);
  });

  it('waits while the page draws something else', async () => {
    const { scene, took } = stage();
    scene.resting = true;
    setTimeout(() => (scene.resting = false), 300);
    expect(await took()).toBeGreaterThan(280);
  });

  it('waits for ground that is missing near the eye', async () => {
    const { terrain, took } = stage();
    terrain.nearMissing = true;
    setTimeout(() => (terrain.nearMissing = false), 300);
    expect(await took()).toBeGreaterThan(280);
  });
});
