import { defaultServerConditions } from 'vite';
import { defineConfig } from 'vitest/config';
import { viteCacheDir } from '../../viteCache.ts';

/** Runs Nornir's offline tools under tools/ (the character import, P-051), not part of `npm test`. */
export default defineConfig({
  root: import.meta.dirname,
  cacheDir: viteCacheDir(import.meta.dirname),
  ssr: { resolve: { conditions: ['wanderglobe:source', ...defaultServerConditions] } },
  test: {
    environment: 'node',
    include: ['tools/**/*.preview.ts'],
    testTimeout: 600_000,
  },
});
