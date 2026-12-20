import { defineConfig } from 'vitest/config';
import { viteCacheDir } from '../../viteCache.ts';

/**
 * Runs the engine's offline tools under tools/ (e.g. `npm run maps`), not part of `npm test`.
 * The root's vitest.tools.config.ts runs the same from the repository's root.
 */
export default defineConfig({
  root: import.meta.dirname,
  cacheDir: viteCacheDir(import.meta.dirname),
  test: {
    environment: 'node',
    include: ['tools/**/*.preview.ts'],
    testTimeout: 600_000,
  },
});
