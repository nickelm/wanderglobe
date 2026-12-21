import { describe, expect, it, vi } from 'vitest';
import { onPageClose } from '../src/app/pageClose';
import { AlignmentPool } from '@nickelm/wanderglobe/internal/workers/alignmentPool';
import type { PageCloseTarget } from '../src/app/pageClose';

/** A window stand-in that hands out `pagehide` events. */
function target(): PageCloseTarget & { hide(persisted: boolean): void; listeners: number } {
  const ls = new Set<(e: { persisted: boolean }) => void>();
  return {
    addEventListener: (_t, l) => ls.add(l),
    removeEventListener: (_t, l) => ls.delete(l),
    hide: (persisted) => ls.forEach((l) => l({ persisted })),
    get listeners() {
      return ls.size;
    },
  };
}

describe('onPageClose (D-642)', () => {
  it('runs every step once, in order, on a pagehide that does not keep the page', () => {
    const t = target();
    const order: string[] = [];
    onPageClose(t, [
      ['a', () => order.push('a')],
      ['b', () => order.push('b')],
    ]);
    t.hide(true);
    expect(order).toEqual([]);
    t.hide(false);
    t.hide(false);
    expect(order).toEqual(['a', 'b']);
  });

  it('returns at once: a step that throws or a promise that never settles holds nothing up', () => {
    const t = target();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ran: string[] = [];
    let rejectLater: (e: Error) => void = () => {};
    onPageClose(t, [
      [
        'throws',
        () => {
          throw new Error('no');
        },
      ],
      ['never settles', () => new Promise(() => ran.push('pending'))],
      ['rejects', () => new Promise((_r, reject) => (rejectLater = reject))],
      ['last', () => ran.push('last')],
    ]);
    t.hide(false);
    // Synchronous: every step has run by the time the handler returns.
    expect(ran).toEqual(['pending', 'last']);
    expect(warn).toHaveBeenCalledTimes(1);
    rejectLater(new Error('later'));
    return Promise.resolve().then(() => {
      expect(warn).toHaveBeenCalledTimes(2);
      warn.mockRestore();
    });
  });

  it('unhooks', () => {
    const t = target();
    const off = onPageClose(t, [['a', () => undefined]]);
    expect(t.listeners).toBe(1);
    off();
    expect(t.listeners).toBe(0);
  });
});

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
      AlignmentPool.disposeAll();
      expect(terminated).toBe(5);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
