import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { defaultClientConditions, defaultServerConditions, normalizePath, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { viteCacheDir } from '../../viteCache.ts';

/**
 * Nornir's site (D-684): the shell, the model viewer and the effects sandbox, built into
 * apps/nornir/dist and served on GitHub Pages at /wanderglobe/. The engine comes in through the
 * `@nickelm/wanderglobe` workspace's exports map, as TypeScript source: each entry maps the
 * `wanderglobe:source` condition to its source and `default` to the published build in
 * `dist/` (WP-2.137, D-790), and this config (the dev server, the build and Vitest) asks for
 * the source, so no build step runs between the workspaces.
 */
const repoRoot = join(import.meta.dirname, '..', '..');

/** The engine's exports map condition that names its TypeScript source (D-790). */
const SOURCE = 'wanderglobe:source';

/**
 * The commit a build comes from: GitHub Actions sets GITHUB_SHA; locally ask git.
 * Shown on screen with the build time, so a tester can tell a new deploy took hold.
 */
function buildCommit(): string {
  const sha = process.env.GITHUB_SHA;
  if (sha) return sha.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

const docsDirs = [
  join(repoRoot, 'docs'),
  join(repoRoot, 'packages', 'wanderglobe', 'docs'),
  join(import.meta.dirname, 'docs'),
].map((d) => normalizePath(d) + '/');

/**
 * Nothing under a docs/ folder ships (the root's, the engine's, the game's): documents and
 * reports never reach the build or the Pages site.
 */
function keepDocsOutOfBuild(): Plugin {
  return {
    name: 'wanderglobe:keep-docs-out-of-build',
    enforce: 'pre',
    load(id) {
      const path = normalizePath(id.split('?')[0]);
      if (docsDirs.some((d) => path.startsWith(d))) {
        this.error(`${id} is under docs/, which must not be imported by the app.`);
      }
    },
  };
}

export default defineConfig(({ command, isPreview }) => ({
  // Production is a GitHub Pages project site at /wanderglobe/. The dev
  // server and Vitest stay at the root; `vite preview` serves the build under its base.
  base: command === 'build' || isPreview ? '/wanderglobe/' : '/',
  cacheDir: viteCacheDir(import.meta.dirname),
  // Nornir's run-time assets (D-698, listed in assets/PROVENANCE.md), served from the site's base
  // as they lie (the proving page's wolf under `models/`, WP-2.127).
  publicDir: join(import.meta.dirname, 'assets'),
  plugins: [keepDocsOutOfBuild()],
  // The engine's source, in the browser and in Node (Vitest), ahead of Vite's own conditions.
  resolve: { conditions: [SOURCE, ...defaultClientConditions] },
  ssr: { resolve: { conditions: [SOURCE, ...defaultServerConditions] } },
  // Build stamp (src/app/buildStamp.ts): the dev server shows "dev" instead.
  define: {
    __BUILD_TIME__: JSON.stringify(command === 'build' ? new Date().toISOString() : ''),
    __BUILD_COMMIT__: JSON.stringify(command === 'build' ? buildCommit() : 'dev'),
  },
  build: {
    // WebGPU-only project: every supported browser handles modern syntax and top-level await.
    target: 'esnext',
    // Eight pages: the shell, the model viewer, the effects sandbox, the proving ground (WP-2.143),
    // which loads only the engine modules it uses (the engine's `sideEffects`, D-790), the
    // character gallery (P-051), the history viewer, the names' viewer (P-053) and the
    // interface's workbench (P-084).
    rollupOptions: {
      input: {
        main: join(import.meta.dirname, 'index.html'),
        viewer: join(import.meta.dirname, 'viewer.html'),
        effects: join(import.meta.dirname, 'effects.html'),
        proving: join(import.meta.dirname, 'proving.html'),
        gallery: join(import.meta.dirname, 'gallery.html'),
        history: join(import.meta.dirname, 'history.html'),
        names: join(import.meta.dirname, 'names.html'),
        interface: join(import.meta.dirname, 'interface.html'),
        first: join(import.meta.dirname, 'first.html'),
      },
    },
    // three/webgpu alone is ~850 kB minified.
    chunkSizeWarningLimit: 1200,
  },
  worker: {
    format: 'es',
  },
  // Nornir's tests; `npm test` at the root runs them with the engine's (vitest.config.ts).
  test: {
    name: 'nornir',
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Grid-wide CPU tests share the machine with the Dawn GPU tests; 5 s was too
    // tight, and 30 s starved a different marginal heavyweight on each of five
    // loaded full-suite runs (2026-12-17: the detail kernel, organic, the scrub,
    // labels). The known heavyweights keep their per-test ceilings (120-300 s);
    // the default doubles to close the class. Niklas, 2026-12-17.
    testTimeout: 60_000,
  },
}));
