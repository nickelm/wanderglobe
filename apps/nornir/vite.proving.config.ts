import { join } from 'node:path';
import { defineConfig } from 'vite';
import { viteCacheDir } from '../../viteCache.ts';
import { keepDocsOutOfBuild } from './vite.config.ts';

/**
 * The proving ground's page (`proving.html`, WP-2.143), built apart from the shell's pages into
 * the same `dist/` (`npm run build -w nornir` runs both), so it loads only what it uses.
 *
 * Why apart: the engine's `package.json` does not declare its modules free of side effects, so a
 * bundler keeps every module an entry's index reaches; one name from `@nickelm/wanderglobe/render`
 * then brings the world view, the map and the world's pipeline (1.4 MB more, measured
 * 2026-12-21). Here the engine's modules are treated as free of side effects (they are: none runs
 * anything at import but the dev pages' entries, which this page does not load), which only a
 * build of this page alone can do without touching the shell's. Once the engine declares
 * `sideEffects` (a request to the world track), the page can rejoin `vite.config.ts`.
 */
export default defineConfig({
  base: '/wanderglobe/',
  cacheDir: viteCacheDir(import.meta.dirname),
  plugins: [keepDocsOutOfBuild()],
  build: {
    target: 'esnext',
    // After the shell's build, beside it.
    emptyOutDir: false,
    rollupOptions: {
      input: { proving: join(import.meta.dirname, 'proving.html') },
      treeshake: {
        moduleSideEffects: (id: string) =>
          !/[\\/]packages[\\/]wanderglobe[\\/]src[\\/]/.test(id) || id.endsWith('.css'),
      },
    },
    // three/webgpu alone is ~850 kB minified.
    chunkSizeWarningLimit: 1200,
  },
});
