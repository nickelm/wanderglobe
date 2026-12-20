import { defineConfig } from 'vitest/config';
import { viteCacheDir } from '../../viteCache.ts';

/** The engine's tests; `npm test` at the root runs them with Nornir's (vitest.config.ts). */
export default defineConfig({
  root: import.meta.dirname,
  cacheDir: viteCacheDir(import.meta.dirname),
  test: {
    name: 'wanderglobe',
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Grid-wide CPU tests share the machine with the Dawn GPU tests; 5 s was too
    // tight, and 30 s starved a different marginal heavyweight on each of five
    // loaded full-suite runs (2026-12-17: the detail kernel, organic, the scrub,
    // labels). The known heavyweights keep their per-test ceilings (120-300 s);
    // the default doubles to close the class. Niklas, 2026-12-17.
    testTimeout: 60_000,
  },
});
