import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normalizePath, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

// Keep Vite's dependency cache out of the project tree. Inside a synced folder
// (Dropbox, OneDrive) Vite's atomic rename of node_modules/.vite/deps fails with
// EBUSY, even when node_modules is excluded from sync.
const projectHash = createHash('sha1')
  .update(import.meta.dirname)
  .digest('hex')
  .slice(0, 8);

/** Shared with vitest.tools.config.ts. */
export const cacheDir = join(tmpdir(), 'vite-cache', `wanderglobe-${projectHash}`);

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

const docsDir = normalizePath(join(import.meta.dirname, 'docs')) + '/';

/**
 * Nothing under docs/ ships: documents and reports never reach the build or the Pages site.
 */
function keepDocsOutOfBuild(): Plugin {
  return {
    name: 'wanderglobe:keep-docs-out-of-build',
    enforce: 'pre',
    load(id) {
      if (normalizePath(id.split('?')[0]).startsWith(docsDir)) {
        this.error(`${id} is under docs/, which must not be imported by the app.`);
      }
    },
  };
}

export default defineConfig(({ command, isPreview }) => ({
  // Production is a GitHub Pages project site at /wanderglobe/. The dev
  // server and Vitest stay at the root; `vite preview` serves the build under its base.
  base: command === 'build' || isPreview ? '/wanderglobe/' : '/',
  cacheDir,
  plugins: [keepDocsOutOfBuild()],
  // Build stamp (src/app/buildStamp.ts): the dev server shows "dev" instead.
  define: {
    __BUILD_TIME__: JSON.stringify(command === 'build' ? new Date().toISOString() : ''),
    __BUILD_COMMIT__: JSON.stringify(command === 'build' ? buildCommit() : 'dev'),
  },
  build: {
    // WebGPU-only project: every supported browser handles modern syntax and top-level await.
    target: 'esnext',
    // Three pages: the shell, the model viewer and the effects sandbox.
    rollupOptions: {
      input: {
        main: join(import.meta.dirname, 'index.html'),
        viewer: join(import.meta.dirname, 'viewer.html'),
        effects: join(import.meta.dirname, 'effects.html'),
      },
    },
    // three/webgpu alone is ~850 kB minified.
    chunkSizeWarningLimit: 1200,
  },
  worker: {
    format: 'es',
  },
  test: {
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
