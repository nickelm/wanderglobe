/** `Engine.openWorld` and the trails' follower (WP-2.124a): it ends with its world. */
import { expect, it, vi } from 'vitest';
import type { Engine as EngineType } from '../src/engine/engine';
import type { TrailFollower } from '../src/render/trailFollower';
import type { WorldStore } from '../src/world/worldStore';
import type { WorldgenClient } from '../src/workers/worldgenClient';

const opened = vi.hoisted(() => ({ during: undefined as unknown, engine: null as unknown }));
vi.mock('../src/world/open/openWorld', async (original) => ({
  ...(await original<object>()),
  // The next world's build begins: whose trails are laid meanwhile?
  openWorld: () => {
    opened.during = (opened.engine as { trailFollower: unknown }).trailFollower;
    return Promise.resolve(null);
  },
}));
const { Engine } = await import('../src/engine/engine');

it('ends the old world’s trails before the next world is built', async () => {
  const dispose = vi.fn();
  const engine = Object.create(Engine.prototype) as EngineType;
  Object.defineProperty(engine, 'gpu', { value: {} });
  Object.defineProperty(engine, 'view', { value: { terrain: { warm: vi.fn() } } });
  const watch = { opened: vi.fn(), closed: vi.fn() };
  Object.defineProperty(engine, 'watch', { value: watch });
  engine.trailFollower = { dispose } as unknown as TrailFollower;
  opened.engine = engine;
  await engine.openWorld({
    params: {} as never,
    store: {} as WorldStore,
    worldgen: {} as WorldgenClient,
    // The view here has no forest to grow trees in.
    switches: { grownTrees: false },
  } as Parameters<typeof engine.openWorld>[0]);
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(opened.during).toBeNull();
  expect(engine.trailFollower).toBeNull();
  // Given up: there is no world to watch the GPU under.
  expect(watch.closed).toHaveBeenCalledTimes(1);
  expect(watch.opened).not.toHaveBeenCalled();
});
