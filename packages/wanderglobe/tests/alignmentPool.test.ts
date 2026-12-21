/**
 * The page closing (D-642) ends every alignment pool's workers: `AlignmentPool.disposeAll`, which
 * the world entry's `endAlignmentWorkers` calls (WP-2.136 moved this test from Nornir's
 * `pageClose.test.ts`, whose shell calls it).
 */
import { describe, expect, it, vi } from 'vitest';
import { AlignmentPool } from '../src/workers/alignmentPool';
import { endAlignmentWorkers } from '../src/world/open/openWorld';

describe('AlignmentPool.disposeAll (D-642)', () => {
  it('ends the workers of every pool still running, and of none disposed before', () => {
    let terminated = 0;
    vi.stubGlobal(
      'Worker',
      class {
        onmessage: unknown = null;
        onerror: unknown = null;
        terminate() {
          terminated++;
        }
      },
    );
    try {
      const a = new AlignmentPool(6.4e6, 1n, 2);
      new AlignmentPool(6.4e6, 1n, 3);
      a.dispose();
      expect(terminated).toBe(2);
      AlignmentPool.disposeAll();
      expect(terminated).toBe(5);
      endAlignmentWorkers();
      expect(terminated).toBe(5);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
