/** The test of how many animals a machine carries (WP-3.42). */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { Unmade } from '../src/game/director';
import { Crowd, FAN, inFan } from '../src/app/world/crowd';
import { CrowdTest, STAGES } from '../src/app/world/crowdTest';
import type { WorldGroup } from '../src/app/world/worldGroups';

describe('a crowd before the hero', () => {
  it('fills the fan alike, near and far, however many', () => {
    for (const n of [20, 160]) {
      const at = Array.from({ length: n }, (_, k) => inFan(k));
      for (const { far, round } of at) {
        expect(far).toBeGreaterThanOrEqual(FAN.near);
        expect(far).toBeLessThanOrEqual(FAN.far);
        expect(Math.abs(round)).toBeLessThanOrEqual((FAN.wide * Math.PI) / 180);
      }
      // Half the ground lies within some 78 m.
      const half = Math.sqrt((FAN.near ** 2 + FAN.far ** 2) / 2);
      const near = at.filter((p) => p.far < half).length / n;
      expect(near).toBeGreaterThan(0.4);
      expect(near).toBeLessThan(0.6);
    }
  });

  it('waits for the ground, passes over bad places, and takes all away again', () => {
    const here = new Set<WorldGroup>();
    let asks = 0;
    const host = {
      spawn: (h: { temper?: string }): WorldGroup | Unmade => {
        asks++;
        expect(h.temper).toBe('neutral');
        if (asks < 4) return 'wait';
        if (asks % 3 === 0) return 'never';
        const g = {} as WorldGroup;
        here.add(g);
        return g;
      },
      dismiss: (g: WorldGroup) => void here.delete(g),
    };
    const crowd = new Crowd(host, 500_000);
    crowd.step();
    expect(asks).toBe(0);
    crowd.gather(40, new Vec3d(0, 0, 1), 0);
    for (let i = 0; i < 200 && !crowd.complete; i++) crowd.step();
    expect([crowd.standing, here.size]).toEqual([40, 40]);
    crowd.gather(0, new Vec3d(0, 0, 1), 0);
    expect([crowd.complete, here.size]).toEqual([true, 0]);
  });
});

describe('the test of it', () => {
  it('measures each part once all have come, and only then', () => {
    let wanted = 0;
    let standing = 0;
    const test = new CrowdTest({
      gather: (n) => ([wanted, standing] = [n, 0]),
      get standing() {
        return standing;
      },
      get complete() {
        return standing >= wanted;
      },
    });
    let now = 100;
    for (let i = 0; i < 60_000 && !test.done; i++) {
      if (standing < wanted && i % 3 === 0) standing++;
      // While they come, and just after, a frame is longer: none of those may count.
      const frameMs = standing < wanted ? 50 : 10 + standing / 10;
      now += frameMs / 1000;
      test.frame({ now, frameMs, pageMs: 5, rulesMs: 0.1, cardMs: 8, still: now > 130 });
    }
    expect(test.rows.map((r) => r.asked)).toEqual([...STAGES]);
    for (const r of test.rows) {
      expect(r.standing).toBe(r.asked);
      expect(r.mean).toBeCloseTo(10 + r.asked / 10, 6);
      expect(r.frames * r.mean).toBeGreaterThan(7_500);
    }
    expect(wanted).toBe(0);
    const lines = test.table(['1 × 1']).split('\n');
    expect(lines).toHaveLength(4 + STAGES.length);
    expect(lines[5]).toBe('| 20 | 83 | 12.0 | 12.0 | 5.0 | 0.10 | 8.0 |');
  });
});
