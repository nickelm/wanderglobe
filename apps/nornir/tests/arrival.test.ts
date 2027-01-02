/** The cover over the world while the ground round a hero settles, and its full screen (WP-2.292b). */
import { describe, expect, it } from 'vitest';
import { Settling } from '../src/app/first/settling';
import { FullStore } from '../src/app/interface/stores';

describe('the ground settling', () => {
  it('goes once nothing has been waited for a moment', () => {
    const s = new Settling(0);
    expect(s.step(0, { waits: false, pending: 0 }).done).toBe(false);
    // The engine's own wait begins a few frames in.
    expect(s.step(100, { waits: true, pending: 4 }).done).toBe(false);
    expect(s.step(5000, { waits: false, pending: 0 }).done).toBe(false);
    expect(s.step(5300, { waits: false, pending: 0 })).toEqual({ share: 1, done: true });
  });

  it('leaves a map that has just come for a second', () => {
    const s = new Settling(0);
    s.step(0, { waits: true, pending: 4 });
    s.shown(900);
    s.step(1000, { waits: false, pending: 0 });
    expect(s.step(1500, { waits: false, pending: 0 }).done).toBe(false);
    expect(s.step(2200, { waits: false, pending: 0 }).done).toBe(true);
  });

  it('tells how far it is, never back and never whole while it waits', () => {
    const s = new Settling(0);
    let last = 0;
    for (let t = 0; t < 60_000; t += 500) {
      const { share, done } = s.step(t, { waits: true, pending: 20 + ((t / 500) % 30) });
      expect(done).toBe(false);
      expect(share).toBeGreaterThanOrEqual(last);
      expect(share).toBeLessThan(0.96);
      last = share;
    }
    expect(last).toBeGreaterThan(0.5);
  });
});

it('fills the screen on entering until the player says no', () => {
  const kept = new Map<string, string>();
  const keep = () => ({
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
  });
  expect(new FullStore(keep).on).toBe(true);
  new FullStore(keep).on = false;
  expect(new FullStore(keep).on).toBe(false);
});
