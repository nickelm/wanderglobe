import { describe, expect, it } from 'vitest';
import { hypot } from '../src/core/exact';
import { rng } from '../src/core/rng';

describe('exact.hypot of three parts, as the water plan uses it', () => {
  it('gives the bits of Math.hypot, here in V8, over many sizes', () => {
    const r = rng(8, 'hypot');
    const part = () => r.range(-0.5, 0.5) * 10 ** r.range(-8, 4);
    let differ = 0;
    for (let i = 0; i < 200_000; i++) {
      const [a, b, c] = [part(), i % 7 === 0 ? 0 : part(), part()];
      if (hypot(a, b, c) !== Math.hypot(a, b, c)) differ++;
    }
    expect(differ).toBe(0);
    expect(hypot(0, 0, 0)).toBe(0);
  });
});
