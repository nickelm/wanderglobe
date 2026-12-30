/**
 * The chimneys' smoke (WP-2.226): a thread that builds up from the mouth when a fire is fed and
 * climbs away when it dies, with no card that comes or goes in sight, also where its clock starts over.
 */
import { describe, expect, it } from 'vitest';
import {
  CLOCK,
  FIRE,
  hearthStrength,
  LIFE,
  PUFFS,
  puffAt,
  since,
  SMOKE_LOOK,
  windAt,
} from '../src/render/world/effects/chimneySmoke';
import type { Hearth } from '../src/render/world/effects/chimneySmoke';

type Fire = Pick<Hearth, 'seed' | 'scale' | 'from' | 'until'>;
const all = (h: Fire, time: number, wind = 3) =>
  Array.from({ length: PUFFS }, (_, i) => puffAt(h, i, time, wind));
const sum = (h: Fire, time: number) => all(h, time).reduce((n, p) => n + p.cover, 0);

/** A hearth and a time at which it burns whole for a good while. */
function steady(): { seed: number; at: number } {
  for (let k = 0; k < 100; k++) {
    const seed = (k * 0.377 + 0.11) % 1;
    const at = 3000;
    let whole = true;
    for (let t = at - 30; t < at + 90; t++) whole &&= hearthStrength(seed, t) > 0.999;
    if (whole) return { seed, at };
  }
  throw new Error('no steady hearth');
}

describe('the chimneys’ smoke', () => {
  it('has periods that the clock holds a whole number of', () => {
    for (const p of [...FIRE.periods, LIFE]) expect(CLOCK % p).toBe(0);
  });

  it('never jumps, also where the clock starts over', () => {
    const dt = 1 / 30;
    for (const seed of [0.03, 0.31, 0.62, 0.97]) {
      const h = { seed, scale: 1 };
      for (const from of [0, 900, CLOCK - 20]) {
        let last = all(h, from);
        for (let t = dt; t < 40; t += dt) {
          const now = all(h, (from + t) % CLOCK);
          for (let i = 0; i < PUFFS; i++) {
            const [a, b] = [last[i]!, now[i]!];
            expect(Math.abs(a.cover - b.cover)).toBeLessThan(0.05);
            // A card starts at the mouth again only once it does not show.
            if (b.age < a.age) expect(Math.max(a.cover, b.cover)).toBeLessThan(0.01);
            else expect(Math.abs(b.up - a.up)).toBeLessThan(0.1);
          }
          last = now;
        }
      }
    }
  });

  it('burns most of the time and rests some of it, each hearth in its own hour', () => {
    let resting = 0;
    let burning = 0;
    const n = 400;
    for (let k = 0; k < n; k++) {
      const s = hearthStrength((k * 0.6180339) % 1, 1234);
      if (s === 0) resting++;
      if (s > 0.9) burning++;
    }
    expect(resting / n).toBeGreaterThan(0.04);
    expect(resting / n).toBeLessThan(0.18);
    expect(burning / n).toBeGreaterThan(0.6);
  });

  it('never rests at a forge', () => {
    for (let k = 0; k < 50; k++) {
      const seed = 1 + ((k * 0.6180339) % 1);
      for (const at of [0, 777, 1234, 6900]) expect(hearthStrength(seed, at)).toBe(1);
      expect(sum({ seed, scale: 1 }, 500)).toBeGreaterThan(
        sum({ seed: 0.3, scale: 1 }, 500) * 0.99,
      );
    }
  });

  it('builds up from the mouth when a hearth is lit', () => {
    const { seed, at } = steady();
    const h = { seed, scale: 1, from: at };
    expect(sum(h, at)).toBe(0);
    const early = all(h, at + 4).filter((p) => p.cover > 0);
    expect(early.length).toBeGreaterThan(0);
    const whole = Math.max(...all({ seed, scale: 1 }, at + 4).map((p) => p.up));
    expect(Math.max(...early.map((p) => p.up))).toBeLessThan(0.6 * whole);
    let last = 0;
    for (const t of [3, 6, 9, 12, 16, 20]) {
      const now = sum(h, at + t);
      expect(now).toBeGreaterThan(last);
      last = now;
    }
    expect(sum(h, at + FIRE.lit + LIFE)).toBeCloseTo(sum({ seed, scale: 1 }, at + FIRE.lit + LIFE));
  });

  it('climbs away and thins out when a hearth dies', () => {
    const { seed, at } = steady();
    const h = { seed, scale: 1, until: at };
    expect(sum(h, at)).toBeCloseTo(sum({ seed, scale: 1 }, at));
    let last = sum(h, at + 1);
    for (const t of [5, 9, 13, 17, 21]) {
      const now = sum(h, at + t);
      expect(now).toBeLessThan(last);
      last = now;
    }
    // The last of it is over the mouth, not at it.
    const left = all(h, at + FIRE.dead + 4).filter((p) => p.cover > 0);
    expect(left.length).toBeGreaterThan(0);
    expect(Math.min(...left.map((p) => p.up))).toBeGreaterThan(1.5);
    expect(sum(h, at + FIRE.dead + LIFE)).toBe(0);
  });

  it('leans with the wind and lies down in a gale, which carries it less than its share', () => {
    const { seed, at } = steady();
    const top = (wind: number) =>
      all({ seed, scale: 1 }, at, wind).reduce((a, b) => (b.age > a.age ? b : a));
    expect(top(0).drift).toBe(0);
    expect(top(4).drift).toBeGreaterThan(3);
    expect(top(20).up).toBeLessThan(0.75 * top(0).up);
    expect(windAt(40)).toBeLessThan(SMOKE_LOOK.windHalf);
  });

  it('counts across the clock’s start', () => {
    expect(since(5, CLOCK - 5)).toBe(10);
    expect(since(CLOCK - 5, 5)).toBe(-10);
  });
});
