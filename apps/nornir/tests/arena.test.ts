/** The arena (WP-2.224): a bounded field with a few hills. */
import { describe, expect, it } from 'vitest';
import { ARENA_LAYOUT, bumpHeight, PROVING_FOE_SPOTS, ProvingGround } from '../src/game/proving';

const ground = new ProvingGround(ARENA_LAYOUT);
const hills = ARENA_LAYOUT.pieces.filter((p) => p.kind === 'bump');

describe('the arena', () => {
  it('has a wall all the way round, too high to jump', () => {
    for (let k = 0; k < 720; k++) {
      const a = (k / 720) * 2 * Math.PI;
      let most = 0;
      for (let r = 116; r <= 124; r += 0.25)
        most = Math.max(most, ground.groundAt(r * Math.sin(a), r * Math.cos(a)) ?? 0);
      expect(most, `${k / 2}°`).toBeGreaterThanOrEqual(4);
    }
  });

  it('is open within it, but for hills one can walk over', () => {
    for (let x = -115; x <= 115; x += 1)
      for (let y = -115; y <= 115; y += 1) {
        if (Math.hypot(x, y) > 115) continue;
        const z = ground.groundAt(x, y)!;
        expect(z).toBeCloseTo(
          hills.reduce((h, p) => h + bumpHeight(p as never, x, y), 0),
          9,
        );
        expect(Math.abs(ground.groundAt(x + 0.5, y)! - z)).toBeLessThan(0.5 * Math.tan(0.36));
      }
  });

  it('has room for every spot of the foes', () => {
    for (const s of Object.values(PROVING_FOE_SPOTS))
      expect(Math.hypot(s.x, s.y) * ARENA_LAYOUT.spread!).toBeLessThan(100);
  });
});
