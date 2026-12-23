/**
 * Nornir's character controller on synthetic ground (WP-2.122, D-700 to D-702): the three bands of
 * slope and the slide's hysteresis, cap and steering; the step, against stairs of stones; the jump,
 * against a wall and on a slope; the uphill run; what a fall costs; and a river and a lake swum
 * and left again. What it shares with the engine's reference body is replayed in
 * `walkReplay.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import type { BodyGround } from '@nickelm/wanderglobe/body';
import { latLonToDirection, Vec3d } from '@nickelm/wanderglobe/core';
import { ObstacleField, inBlock, solidDisc } from '@nickelm/wanderglobe/query';
import type { Solid } from '@nickelm/wanderglobe/query';
import {
  CHARACTER_TUNING,
  CharacterController,
  fallHarm,
  slideGain,
  uphillShare,
} from '../src/game/character/controller';

const R = 500_000;
const DT = 1 / 120;
const DEG = Math.PI / 180;
const T = CHARACTER_TUNING;
const start = latLonToDirection(0, 0);
const tan = (deg: number) => Math.tan(deg * DEG);
/** Meters east and north of the start. */
const xOf = (d: Readonly<Vec3d>) => Math.atan2(d.x, d.z) * R;
const yOf = (d: Readonly<Vec3d>) => Math.asin(Math.max(-1, Math.min(1, d.y))) * R;
const at = (x: number, y: number) => latLonToDirection(y / R, x / R);

/** Ground 100 m up by a function of meters east and north, layered as the world's is. */
function groundOf(
  h: (x: number, y: number) => number,
  water?: (x: number, y: number) => number | null,
) {
  const height = (d: Readonly<Vec3d>) => 100 + h(xOf(d), yOf(d));
  const g: BodyGround = {
    height,
    layers: (d, feet, reach) => {
      const f = height(d);
      return f <= feet + reach
        ? { floor: f, ceiling: Infinity }
        : { floor: -Infinity, ceiling: -Infinity };
    },
    waterLevel: (d) => {
      const w = water?.(xOf(d), yOf(d)) ?? null;
      return w === null ? null : 100 + w;
    },
  };
  return g;
}

function character(g: BodyGround, x = 0, y = 0, deg = 0) {
  const c = new CharacterController(R, g);
  c.place(at(x, y), deg * DEG);
  return c;
}

function run(c: CharacterController, seconds: number, each?: (k: number) => boolean | void) {
  for (let k = 0; k < Math.round(seconds / DT); k++) {
    c.step(DT);
    if (each?.(k)) return (k + 1) * DT;
  }
  return Infinity;
}

/** A plane rising north by `deg` from y = 0. */
const slope = (deg: number) => groundOf((_x, y) => Math.max(0, y) * tan(deg));
/** Stones of the step class as a field over the start's surroundings. */
function stones(solids: Solid[]) {
  const f = new ObstacleField({
    radius: R,
    sources: [
      {
        version: () => 1,
        build: (block, put) => {
          const mine = inBlock(block);
          for (const s of solids) if (mine(s.at)) put(s);
          return true;
        },
      },
    ],
  });
  f.follow({ spot: start });
  f.settle();
  return f;
}

describe('the speeds (D-090)', () => {
  it('walks at 2.5, runs at 9 and backpedals at 55% on flat ground', () => {
    const c = character(groundOf(() => 0));
    c.input.forward = 1;
    run(c, 2);
    expect(c.speed).toBeCloseTo(9, 2);
    expect(c.state).toBe('grounded');
    c.input.run = false;
    run(c, 2);
    expect(c.speed).toBeCloseTo(2.5, 2);
    c.input.forward = -1;
    run(c, 2);
    expect(c.velocity.forward).toBeCloseTo(-2.5 * 0.55, 2);
  });

  it("slows a run uphill by Tobler's factor over flat ground's, to 40% and no less", () => {
    expect(uphillShare(0)).toBe(1);
    expect(uphillShare(-0.5)).toBe(1);
    expect(uphillShare(0.1)).toBeCloseTo(Math.exp(-0.35), 9);
    expect(uphillShare(tan(35))).toBe(0.4);
    for (const [deg, share] of [
      [5, Math.exp(-3.5 * tan(5))],
      [10, Math.exp(-3.5 * tan(10))],
      [30, 0.4],
    ] as const) {
      const c = character(slope(deg), 0, 1);
      c.input.forward = 1;
      run(c, 3);
      expect(c.speed / 9).toBeCloseTo(share, 2);
      // Down again at the full speed.
      c.turn(Math.PI);
      run(c, 1);
      expect(c.speed).toBeCloseTo(9, 0);
    }
  });
});

describe('slopes (D-700)', () => {
  it('climbs 39° and is refused 41° along the move, but crosses it', () => {
    const up = character(slope(39), 0, -2);
    up.input.forward = 1;
    run(up, 5);
    expect(yOf(up.spot)).toBeGreaterThan(8);
    const no = character(slope(41), 0, -2);
    no.input.forward = 1;
    run(no, 5);
    expect(yOf(no.spot)).toBeLessThan(0.1);
    expect(no.last.blocked).toBe('slope');
    // Along the same slope the grade of the move is nothing.
    const across = character(slope(41), 0, 10, 90);
    across.input.forward = 1;
    run(across, 2);
    expect(across.state).toBe('grounded');
    expect(xOf(across.spot)).toBeGreaterThan(14);
  });

  it('stands at 45° and slides at 47°', () => {
    for (const [deg, slides] of [
      [42, false],
      [45, false],
      [47, true],
      [65, true],
      [75, true],
    ] as const) {
      const c = character(slope(deg), 0, 30);
      let slid = false;
      run(c, 1, () => {
        slid ||= c.sliding;
      });
      expect(slid, `${deg}°`).toBe(slides);
      if (slides) expect(yOf(c.spot)).toBeLessThan(29);
      else expect(yOf(c.spot)).toBeCloseTo(30, 6);
    }
  });

  it('slides on under 46° and stops under 43°', () => {
    // 50° above y = 60, then `foot` below it.
    const over = (foot: number) => {
      const c = character(
        groundOf((_x, y) => (y > 60 ? 60 * tan(foot) + (y - 60) * tan(50) : y * tan(foot))),
        0,
        64,
      );
      run(c, 4);
      return c;
    };
    // At 44.5° it would stand, but a slide under way goes on.
    const on = over(44.5);
    expect(on.state).toBe('sliding');
    expect(yOf(on.spot)).toBeLessThan(55);
    const stop = over(42);
    expect(stop.state).toBe('grounded');
    expect(stop.speed).toBe(0);
    expect(yOf(stop.spot)).toBeGreaterThan(56);
  });

  it('gains g (sin θ − μ cos θ) to 8 m/s along the slope, down the fall line', () => {
    const deg = 50;
    const c = character(slope(deg), 0, 200);
    run(c, 0.5);
    const gain = 9.81 * (Math.sin(deg * DEG) - T.slideFriction * Math.cos(deg * DEG));
    expect(slideGain(tan(deg))).toBeCloseTo(gain, 9);
    expect(c.speed / Math.cos(deg * DEG)).toBeCloseTo(gain * 0.5, 1);
    let top = 0;
    run(c, 6, () => {
      top = Math.max(top, c.speed / Math.cos(deg * DEG));
    });
    expect(top).toBeLessThanOrEqual(8 + 1e-9);
    expect(top).toBeGreaterThan(7.99);
    expect(xOf(c.spot)).toBeCloseTo(0, 3);
  });

  it('is steered by 20% across the fall line and never up it', () => {
    const c = character(slope(50), 0, 200, 90);
    c.input.forward = 1;
    run(c, 4);
    const drift = xOf(c.spot) / 4;
    expect(drift).toBeGreaterThan(1.3);
    expect(drift).toBeLessThanOrEqual(1.61);
    const up = character(slope(50), 0, 200, 0);
    up.input.forward = 1;
    up.input.jump = true;
    run(up, 2);
    expect(up.lastFall).toBeNull();
    expect(yOf(up.spot)).toBeLessThan(197);
  });

  it('stands at the edge of a ledge and at the foot of a wall', () => {
    // Flat ground that drops 6 m at y = 0, a wall of 6 m at y = 10.
    const g = groundOf((_x, y) => (y < 0 ? -6 : y > 10 ? 6 : 0));
    for (const y of [0.05, 0.3, 9.7, 9.95]) {
      const c = character(g, 0, y);
      run(c, 1);
      expect(c.state).toBe('grounded');
      expect(yOf(c.spot)).toBeCloseTo(y, 6);
    }
  });

  it('goes on along a slope it cannot climb, and stops where it meets it head on', () => {
    const c = character(slope(60), 0, -3, 45);
    c.input.forward = 1;
    run(c, 3);
    expect(yOf(c.spot)).toBeLessThan(0.6);
    expect(xOf(c.spot)).toBeGreaterThan(7);
    const head = character(slope(60), 0, -3, 0);
    head.input.forward = 1;
    run(head, 3);
    expect(Math.abs(xOf(head.spot))).toBeLessThan(0.05);
    expect(head.speed).toBe(0);
  });

  it('comes to rest in a gully narrower than its footprint and walks out along it', () => {
    // Two 60° sides that meet at x = 0; the gully runs level north.
    const c = character(
      groundOf((x) => Math.abs(x) * tan(60)),
      4,
      0,
    );
    run(c, 6);
    expect(c.state).toBe('grounded');
    c.input.forward = 1;
    run(c, 3);
    expect(yOf(c.spot)).toBeGreaterThan(5);
  });
});

describe('the step', () => {
  /** Stones 1.2 m wide, each `rise` over the last, every `tread` m north from y = 1. */
  const stair = (rise: number, tread: number, n: number, ground: (y: number) => number) =>
    Array.from({ length: n }, (_, i) => {
      const y = 1 + i * tread;
      return solidDisc('rock', 'step', at(0, y), 0.6, 100 + ground(y) - 1, 100 + rise * (i + 1));
    });

  it('goes up a stair of boulders 0.3 m apart on climbable ground', () => {
    const deg = 20;
    const h = (y: number) => Math.max(0, y - 1) * tan(deg);
    const c = character(
      groundOf((_x, y) => h(y)),
      0,
      -2,
    );
    c.obstacles = stones(stair(0.3, 0.8, 10, h));
    c.input.forward = 1;
    c.input.run = false;
    run(c, 6);
    expect(yOf(c.spot)).toBeGreaterThan(8);
  });

  it('is no way up ground too steep to climb', () => {
    const deg = 52;
    const h = (y: number) => Math.max(0, y - 1) * tan(deg);
    const g = groundOf((_x, y) => h(y));
    for (const run_ of [true, false]) {
      const c = character(g, 0, -2);
      // Stones level with the slope at their far side, each a step over the last.
      c.obstacles = stones(stair(0.34, 0.34 / tan(deg), 24, h));
      c.input.forward = 1;
      c.input.run = run_;
      run(c, 6);
      // Up what leans over the flat foot, and no farther of the 8 m.
      expect(c.height - 100).toBeLessThan(2);
    }
  });

  it('takes 0.35 m at any speed, and 0.4 m at none', () => {
    for (const [h, over] of [
      [0.2, true],
      [0.34, true],
      [0.4, false],
      [0.5, false],
    ] as const)
      for (const r of [true, false]) {
        const c = character(
          groundOf((_x, y) => (y > 0 ? h : 0)),
          0,
          -4,
        );
        c.input.forward = 1;
        c.input.run = r;
        run(c, 4);
        expect(yOf(c.spot) > 1, `${h} m ${r ? 'at a run' : 'at a walk'}`).toBe(over);
      }
  });
});

describe('the jump', () => {
  it('rises 1.5 m, and meets a wall of 3 m', () => {
    const g = groundOf((_x, y) => (y > 5 ? 3 : 0));
    const c = character(g, 0, 0);
    c.input.forward = 1;
    let top = 0;
    run(c, 3, (k) => {
      if (k % 60 === 30) c.input.jump = true;
      top = Math.max(top, c.height - 100);
    });
    expect(top).toBeGreaterThan(1.45);
    expect(top).toBeLessThanOrEqual(1.5);
    expect(yOf(c.spot)).toBeLessThan(5);
    c.input.forward = 0;
    run(c, 1);
    expect(c.lastFall!.height).toBeCloseTo(1.5, 1);
    expect(fallHarm(c.lastFall!)).toBe(0);
  });

  it('is refused on ground that cannot be climbed, and taken at the edge of a ledge', () => {
    const jumps = (g: BodyGround, y: number) => {
      const c = character(g, 0, y);
      run(c, 0.1);
      c.input.jump = true;
      c.step(DT);
      return c.airborne;
    };
    expect(jumps(slope(38), 20)).toBe(true);
    // It stands at 43° but cannot climb it, so it does not hop up it either.
    expect(jumps(slope(43), 20)).toBe(false);
    expect(jumps(slope(50), 20)).toBe(false);
    expect(
      jumps(
        groundOf((_x, y) => (y > 0 ? -6 : 0)),
        -0.1,
      ),
    ).toBe(true);
  });

  it('hops no higher up a face than one jump from its foot', () => {
    const c = character(slope(50), 0, -4);
    c.input.forward = 1;
    let top = 0;
    run(c, 20, (k) => {
      c.input.jump = k % 7 === 0;
      top = Math.max(top, c.height - 100);
    });
    expect(top).toBeLessThan(1.5 + T.stepHeight + 0.1);
  });
});

describe('falls (D-701)', () => {
  it('cost nothing under 9.9 m/s, everything from 20.8, and by v² between', () => {
    const at_ = (speed: number, depth = 0) =>
      fallHarm({ speed, height: (speed * speed) / (2 * T.gravity), depth });
    expect(at_(9.9)).toBe(0);
    expect(at_(20.8)).toBe(1);
    expect(at_(30)).toBe(1);
    const mid = Math.sqrt((9.9 ** 2 + 20.8 ** 2) / 2);
    expect(at_(mid)).toBeCloseTo(0.5, 9);
    // The same as linear in the height fallen, from 5 m to 22 m.
    expect(9.9 ** 2 / (2 * T.gravity)).toBeCloseTo(5, 1);
    expect(20.8 ** 2 / (2 * T.gravity)).toBeCloseTo(22, 0);
    // Water of the swim depth catches; a ford does not.
    expect(at_(25, 1.1)).toBe(0);
    expect(at_(25, 1)).toBe(1);
  });

  it('are measured off ledges of 4, 12 and 23 m, and caught by a pool', () => {
    const drop = (h: number, water: number | null = null) => {
      const c = character(
        groundOf(
          (_x, y) => (y > 0 ? (water === null ? -h : -h - 3) : 0),
          (_x, y) => (y > 0 && water !== null ? -h : null),
        ),
        0,
        -3,
      );
      c.input.forward = 1;
      run(c, 6, () => c.lastFall !== null);
      return c;
    };
    expect(fallHarm(drop(4).lastFall!)).toBe(0);
    expect(fallHarm(drop(12).lastFall!)).toBeCloseTo((12 - 5) / 17, 1);
    expect(fallHarm(drop(23).lastFall!)).toBe(1);
    const wet = drop(23, 0);
    expect(wet.lastFall!.speed).toBeGreaterThan(20);
    expect(fallHarm(wet.lastFall!)).toBe(0);
    expect(wet.state).toBe('swimming');
  });
});

describe('water (D-702)', () => {
  /** A channel along x between y = 10 and 10 + width: `depth` at its middle, as `channelDepth` has it. */
  const river = (width: number, depth: number) => {
    const u = (y: number) => (y - 10 - width / 2) / (width / 2);
    return groundOf(
      (_x, y) => (Math.abs(u(y)) < 1 ? -depth * (1 - u(y) ** 2) : 0),
      (_x, y) => (Math.abs(u(y)) < 1 ? 0 : null),
    );
  };

  it('wades to 1.1 m and swims at 4 m/s over deeper water, its feet 1.1 m under the surface', () => {
    const g = groundOf(
      (_x, y) => (y > 0 ? Math.max(-3, -y / 5) : 0),
      (_x, y) => (y > 0 ? 0 : null),
    );
    const c = character(g, 0, -2);
    c.input.forward = 1;
    c.input.run = false;
    let waded = 0;
    run(c, 30, () => {
      if (!c.swimming) waded = Math.max(waded, c.waterDepth);
      return c.swimming;
    });
    expect(waded).toBeGreaterThan(1.05);
    expect(waded).toBeLessThanOrEqual(1.1 + 1e-6);
    run(c, 6);
    expect(c.speed).toBeCloseTo(4, 2);
    expect(c.height).toBeCloseTo(100 - 1.1, 9);
    expect(c.waterDepth).toBeCloseTo(3, 6);
    // Put down over the deep water, it floats there.
    const d = character(g, 0, 40);
    expect(d.state).toBe('swimming');
    run(d, 1);
    expect(d.lastFall).toBeNull();
    expect(d.height).toBeCloseTo(100 - 1.1, 9);
  });

  it('crosses rivers of 5 to 60 m and climbs out on the far bank without sticking', () => {
    // The engine's channels: 1 m and 2% of the width.
    for (const [width, depth] of [6, 8, 12, 25, 60].map((w) => [w, 1 + 0.02 * w] as const))
      for (const deg of [0, 30, -50]) {
        const c = character(river(width, depth), 0, 4, deg);
        c.input.forward = 1;
        let swam = false;
        let still = 0;
        let longest = 0;
        const t = run(c, 60, () => {
          swam ||= c.swimming;
          still = c.last.moved < 0.1 * DT ? still + DT : 0;
          longest = Math.max(longest, still);
          return yOf(c.spot) > 10 + width + 2;
        });
        expect(swam).toBe(true);
        expect(t, `${width} m at ${deg}°`).toBeLessThan((width + 12) / Math.cos(deg * DEG) / 2.5);
        expect(longest).toBeLessThan(0.1);
        expect(c.state).toBe('grounded');
      }
  });

  it('crosses a lake and climbs out on banks up to 38°', () => {
    // A basin 80 m across, 6 m deep, its shores `deg` steep and going on up over the water.
    for (const deg of [10, 25, 38]) {
      const h = (r: number) => Math.max(-6, Math.min(4, (r - 40) * tan(deg)));
      const g = groundOf(
        (x, y) => h(Math.hypot(x, y)),
        (x, y) => (h(Math.hypot(x, y)) < 0 ? 0 : null),
      );
      const c = character(g, 3, -42);
      c.input.forward = 1;
      let still = 0;
      let longest = 0;
      const t = run(c, 60, () => {
        still = c.last.moved < 0.1 * DT ? still + DT : 0;
        longest = Math.max(longest, still);
        return yOf(c.spot) > 41.5;
      });
      expect(t).toBeLessThan(30);
      expect(longest).toBeLessThan(0.1);
      expect(c.height).toBeGreaterThan(100);
      expect(c.waterDepth).toBe(0);
    }
  });

  it('leaves the water over an edge by a jump, only where one is near and low', () => {
    /** A pool 3 m deep whose far wall at y = 10 stands `rim` m over the water. */
    const pool = (rim: number) =>
      character(
        groundOf(
          (_x, y) => (y > 10 ? rim : -3),
          (_x, y) => (y > 10 ? null : 0),
        ),
        0,
        0,
      );
    const c = pool(0);
    c.input.forward = 1;
    c.input.jump = true;
    c.step(DT);
    // In the middle of the pool nothing happens.
    expect(c.swimming).toBe(true);
    run(c, 4);
    expect(yOf(c.spot)).toBeLessThan(10);
    expect(c.swimming).toBe(true);
    c.input.jump = true;
    run(c, 1.5);
    expect(yOf(c.spot)).toBeGreaterThan(10);
    expect(c.state).toBe('grounded');
    const high = pool(0.6);
    high.input.forward = 1;
    run(high, 4, (k) => {
      high.input.jump = k % 10 === 0;
    });
    expect(high.swimming).toBe(true);
  });
});

describe('what the host reads', () => {
  it('has the landing of a jump: its speed at impact and the height it equals', () => {
    const c = character(groundOf(() => 0));
    expect(c.lastFall).toBeNull();
    c.input.jump = true;
    let landings = 0;
    let up = 0;
    run(c, 2, () => {
      up = Math.max(up, c.climb);
      if (c.landed) landings++;
    });
    const v = Math.sqrt(2 * T.gravity * T.jumpHeight);
    expect(landings).toBe(1);
    expect(up).toBeCloseTo(v, 0);
    expect(c.landed).toBeNull();
    expect(c.lastFall!.speed / v).toBeCloseTo(1, 1);
  });

  it('has the speed along a trunk, and none against it', () => {
    const c = character(
      groundOf(() => 0),
      0,
      -4,
    );
    c.obstacles = stones([solidDisc('tree', 'block', at(0, 0), 0.4, 99, 110)]);
    c.input.forward = 1;
    run(c, 0.7);
    expect(yOf(c.spot)).toBeCloseTo(-0.75, 1);
    expect(c.speed).toBeLessThan(1);
    // A little beside its middle, it goes round.
    const by = character(
      groundOf(() => 0),
      0.25,
      -4,
    );
    by.obstacles = c.obstacles;
    by.input.forward = 1;
    run(by, 2);
    expect(yOf(by.spot)).toBeGreaterThan(3);
  });
});
