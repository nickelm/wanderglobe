import { defineConfig } from 'vitest/config';
import { viteCacheDir } from './viteCache.ts';

/** `npm test`: the engine's tests and the game's, each under its own workspace's config. */
export default defineConfig({
  cacheDir: viteCacheDir(import.meta.dirname),
  test: {
    projects: ['packages/wanderglobe/vitest.config.ts', 'apps/nornir/vite.config.ts'],
  },
});
