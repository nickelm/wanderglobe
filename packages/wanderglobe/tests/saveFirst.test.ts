/** The save awaited before a world's scenes (`src/world/open/saveFirst.ts`, WP-2.153). */
import { describe, expect, it, vi } from 'vitest';
import { saveFirst } from '../src/world/open/saveFirst';
import type { StoredWorld } from '../src/world/worldStore';

const record = { key: 'k' } as StoredWorld;

describe('saveFirst', () => {
  it('waits for the write', async () => {
    let done = false;
    const store = {
      save: async () => {
        await new Promise((r) => setTimeout(r, 20));
        done = true;
      },
    };
    expect(await saveFirst(store, record)).toBe('saved');
    expect(done).toBe(true);
  });

  it('says so and goes on when there is no room, or the record cannot be copied', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const full = { save: () => Promise.reject(new DOMException('full', 'QuotaExceededError')) };
    expect(await saveFirst(full, record)).toBe('failed');
    const broken = {
      save: (): Promise<void> => {
        throw new DOMException('no clone', 'DataCloneError');
      },
    };
    expect(await saveFirst(broken, record)).toBe('failed');
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('goes on after the longest wait when the browser never answers', async () => {
    const store = { save: () => new Promise<void>(() => {}) };
    expect(await saveFirst(store, record, 10)).toBe('waiting');
  });

  it('says that it no longer waits, and when the write is done after all (WP-2.175)', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    let end = (): void => {};
    const store = { save: () => new Promise<void>((r) => (end = r)) };
    const saved = vi.fn();
    expect(await saveFirst(store, record, 10, saved)).toBe('waiting');
    expect(info.mock.calls[0]![0]).toContain('still being written');
    expect(saved).not.toHaveBeenCalled();
    end();
    await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce());
    info.mockRestore();
  });
});
