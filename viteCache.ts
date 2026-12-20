import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Vite's dependency cache for the config in `dir`, kept out of the project tree. Inside a
 * synced folder (Dropbox, OneDrive) Vite's atomic rename of node_modules/.vite/deps fails with
 * EBUSY, even when node_modules is excluded from sync. Shared by the workspaces' Vite and
 * Vitest configs.
 */
export function viteCacheDir(dir: string): string {
  const projectHash = createHash('sha1').update(dir).digest('hex').slice(0, 8);
  return join(tmpdir(), 'vite-cache', `wanderglobe-${projectHash}`);
}
