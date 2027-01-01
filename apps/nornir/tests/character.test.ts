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
  speedInto,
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

  it('runs and walks every slope it climbs as fast as flat ground, up, down and across', () => {
    for (const deg of [5, 20, 30, 39])
      for (const [heading, y] of [
        [0, 1],
        [180, 60],
        [90, 30],
      ] as const)
        for (const [runs, speed] of [
          [true, 9],
          [false, 2.5],
        ] as const) {
          const c = character(slope(deg), 0, y, heading);
          c.input.forward = 1;
          c.input.run = runs;
          let least = Infinity;
          run(c, 3, (k) => {
            if (k > 120) least = Math.min(least, c.speed);
          });
          expect(least, `${deg}°, heading ${heading}°`).toBeCloseTo(speed, 2);
          expect(c.state).toBe('grounded');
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

  it('stops dead at a slope it cannot climb, at a run in one step, and only brushes past it', () => {
    // From 41°, and up to where the rise is out of the feet's reach.
    for (const deg of [42, 50, 60, 75])
      for (const heading of [0, 30, 45, 60]) {
        // At a slant the grade of the way is less, and it may climb.
        if (tan(deg) * Math.cos(heading * DEG) < T.maxSlope + 0.02) continue;
        const c = character(slope(deg), 0, -4, heading);
        c.input.forward = 1;
        let before = 0;
        let slowest = Infinity;
        run(c, 4, () => {
          if (c.last.blocked) return true;
          before = c.speed;
        });
        const label = `${deg}°, heading ${heading}°`;
        expect(before, label).toBeGreaterThan(8);
        expect(c.speed, label).toBe(0);
        const spot = c.spot.clone();
        run(c, 1, () => {
          slowest = Math.min(slowest, c.speed);
        });
        expect(c.spot.distanceTo(spot) * R, label).toBeLessThan(0.02);
        expect(yOf(c.spot), label).toBeLessThan(0.4);
        // Turned away, it goes at once.
        c.turn(Math.PI);
        run(c, 1);
        expect(c.speed, label).toBeGreaterThan(8.9);
      }
  });

  it('runs along the foot of a steep slope without climbing it or sliding off', () => {
    for (const deg of [50, 60, 75])
      for (const into of [5, 10, 19]) {
        const c = character(slope(deg), 0, -0.7, 90 - into);
        c.input.forward = 1;
        const states = new Set<string>();
        let least = Infinity;
        run(c, 5, (k) => {
          states.add(c.state);
          if (k > 100) least = Math.min(least, c.speed);
        });
        const label = `${deg}°, ${into}° into it`;
        expect([...states], label).toEqual(['grounded']);
        // What is left of the way asked for, along the foot.
        expect(least, label).toBeCloseTo(9 * Math.cos(into * DEG), 1);
        expect(yOf(c.spot), label).toBeLessThan(0.5);
      }
  });

  it('follows a steep foot that bends, inward and outward, without a halt or a slide', () => {
    const r = (d: Readonly<Vec3d>) => Math.hypot(xOf(d), yOf(d));
    for (const inward of [true, false])
      for (const bend of [8, 40])
        for (const deg of [50, 75])
          for (const into of [2, 16]) {
            const c = character(
              groundOf(
                (x, y) => Math.max(0, (Math.hypot(x, y) - bend) * (inward ? 1 : -1)) * tan(deg),
              ),
              inward ? bend - 0.6 : bend + 0.4,
            );
            c.input.forward = 1;
            const states = new Set<string>();
            let least = Infinity;
            run(c, 6, (k) => {
              if (k > 120) {
                states.add(c.state);
                least = Math.min(least, c.speed);
              }
              // Round it counterclockwise, turned into it by so much.
              const a = Math.atan2(yOf(c.spot), xOf(c.spot));
              c.heading = -a + (inward ? 1 : -1) * into * DEG;
            });
            const label = `${inward ? 'in' : 'out'}ward, ${bend} m, ${deg}°, ${into}° into it`;
            expect([...states], label).toEqual(['grounded']);
            expect(least, label).toBeGreaterThan(8);
            expect(Math.abs(r(c.spot) - bend), label).toBeLessThan(1);
          }
  });

  it('goes on along the wall of a tunnel as it did', () => {
    // A bore that runs east under a roof 3 m high, its wall at y = 2.
    const g: BodyGround = {
      height: () => 200,
      layers: (d) =>
        yOf(d) > 2 ? { floor: -Infinity, ceiling: -Infinity } : { floor: 100, ceiling: 103 },
    };
    const c = new CharacterController(R, g);
    c.place(at(0, 0), 45 * DEG, 100);
    c.input.forward = 1;
    run(c, 3);
    expect(yOf(c.spot)).toBeLessThan(2);
    expect(xOf(c.spot)).toBeGreaterThan(7);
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
      fallHarm({ speed, into: speed, height: (speed * speed) / (2 * T.gravity), depth });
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

describe('landings on a slope (D-1485)', () => {
  it('count the speed square into the ground, and never more than the fall', () => {
    expect(speedInto(12, 0, 9)).toBe(12);
    expect(speedInto(12, 1, 0)).toBeCloseTo(12 / Math.SQRT2, 9);
    // As steep as the way it falls: it only grazes the ground.
    expect(speedInto(9, 1, 9)).toBe(0);
    // Uphill it is no harder than on flat ground.
    expect(speedInto(12, tan(30), -9)).toBe(12);
  });

  it('cost nothing for a jump at a run down any slope it could climb', () => {
    for (const deg of [10, 20, 30, 39.9]) {
      const c = character(slope(deg), 0, 200, 180);
      c.input.forward = 1;
      run(c, 1);
      c.input.jump = true;
      run(c, 6, () => c.lastFall !== null);
      const f = c.lastFall!;
      // Straight down it is a long way: this is what it cost before.
      if (deg > 30) expect(f.speed).toBeGreaterThan(18);
      expect(f.into, `${deg}°`).toBeLessThan(T.fallSafe);
      expect(fallHarm(f), `${deg}°`).toBe(0);
    }
  });

  it('still cost a fall from a cliff onto a slope, standing or running up it', () => {
    // A ledge 15 m over the foot of a 30° slope that falls away, and one that rises.
    for (const up of [1, -1]) {
      const c = character(
        groundOf((_x, y) => (y > 0 ? -15 + up * y * tan(30) : 0)),
        0,
        -1,
      );
      c.input.forward = 1;
      run(c, 6, () => c.lastFall !== null);
      const harm = fallHarm(c.lastFall!);
      const { speed, into, height } = c.lastFall!;
      // As on flat ground from the same height; down the slope, softer.
      if (up > 0) {
        expect(into).toBe(speed);
        expect(harm).toBeCloseTo((height - 5) / 17, 1);
        expect(harm).toBeGreaterThan(0.1);
      } else {
        expect(into).toBeLessThan(speed * 0.9);
        expect(harm).toBeLessThan(((height - 5) / 17) * 0.8);
        expect(harm).toBeGreaterThan(0);
      }
    }
  });
});

describe('a fall down a cliff (D-1633)', () => {
  /** Runs off an edge onto a face of `deg`, `high` from edge to foot: what all its touches cost. */
  const down = (deg: number, high: number, keeps: boolean, bumps = 0) => {
    const long = high / tan(deg);
    const g = groundOf((_x, y) => {
      if (y <= 0) return 0;
      return y < long ? -y * tan(deg) + bumps * Math.min(1, y) * Math.sin(1.3 * y) : -high;
    });
    const c = character(g, 0, -3);
    let harm = 0;
    run(c, 25, () => {
      c.input.forward = keeps || yOf(c.spot) < 0.5 ? 1 : 0;
      if (c.landed) harm += fallHarm(c.landed);
    });
    expect(c.state).toBe('grounded');
    expect(c.height).toBeCloseTo(100 - high, 0);
    return harm;
  };

  it('is one fall, slid, hopped or dropped: 100 m of it kill', () => {
    for (const keeps of [true, false]) {
      for (const deg of [70, 80, 88]) expect(down(deg, 100, keeps), `${deg}°`).toBeCloseTo(1, 9);
      expect(down(70, 100, keeps, 1.2)).toBeCloseTo(1, 9);
      expect(down(60, 100, keeps)).toBeCloseTo(1, 9);
      // The steeper, the nearer to the free fall.
      expect(down(70, 30, keeps)).toBeGreaterThan(down(60, 30, keeps));
      expect(down(80, 30, keeps)).toBeGreaterThan(down(70, 30, keeps));
    }
  });

  it('costs nothing down a bank, and a good part of the health down a long steep slope', () => {
    for (const keeps of [true, false]) {
      for (const [deg, high] of [
        [47, 30],
        [50, 20],
        [55, 12],
        [60, 10],
      ] as const)
        expect(down(deg, high, keeps), `${deg}°`).toBe(0);
      expect(down(50, 40, keeps)).toBeGreaterThan(0.1);
      expect(down(50, 40, keeps)).toBeLessThan(0.35);
      // The cliff of Niklas's report: 65 m at 58°.
      expect(down(58, 65, keeps)).toBeCloseTo(1, 9);
    }
  });

  it('counts each meter once', () => {
    const f = { speed: 15, height: 0, depth: 0 };
    const whole = fallHarm({ ...f, into: 18 });
    const parts = fallHarm({ ...f, into: 14 }) + fallHarm({ ...f, into: 18, before: 14 });
    expect(parts).toBeCloseTo(whole, 9);
    expect(fallHarm({ ...f, into: 14, before: 18 })).toBe(0);
  });

  it('onto a slope costs nearly what it does on flat ground, whichever way one runs', () => {
    for (const up of [1, -1])
      for (const keeps of [1, 0]) {
        const c = character(
          groundOf((_x, y) => (y > 0 ? -20 + up * Math.min(y, 90) * tan(39) : 0)),
          0,
          -2,
        );
        run(c, 6, () => {
          c.input.forward = yOf(c.spot) < 0.5 ? 1 : keeps;
          return c.lastFall !== null;
        });
        // Of the 20 m of the cliff, or what of them the rising ground leaves.
        const fell = Math.min(20, c.lastFall!.height);
        const harm = fallHarm(c.lastFall!);
        expect(harm, `${up} ${keeps}`).toBeGreaterThan(0.9 * ((fell - 5) / 17));
      }
  });

  it('begins anew where one has stood', () => {
    // Three ledges of 4 m, each wide enough to stand on.
    const c = character(
      groundOf((_x, y) => (y <= 0 ? 0 : -4 * Math.min(3, Math.ceil(y / 30)))),
      0,
      -3,
    );
    c.input.forward = 1;
    let harm = 0;
    run(c, 15, () => {
      if (c.landed) harm += fallHarm(c.landed);
    });
    expect(c.height).toBeCloseTo(88, 3);
    expect(harm).toBe(0);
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

  it('takes every people through water at the same speed', () => {
    // From a kobold of one meter to a giant of three, in a man's shares.
    const sizes = [0.57, 0.8, 1, 1.4, 1.7];
    const over = (width: number, depth: number, size: number) => {
      const c = character(river(width, depth), 0, 4);
      c.tuning = { ...CHARACTER_TUNING, swimDepth: CHARACTER_TUNING.swimDepth * size };
      c.input.forward = 1;
      let [least, swam] = [Infinity, false];
      const t = run(c, 60, () => {
        swam ||= c.swimming;
        if (yOf(c.spot) > 8) least = Math.min(least, c.speed);
        return yOf(c.spot) > 10 + width + 2;
      });
      return { t, least, swam };
    };
    // A ford up to a man's chest: a small body swims it as fast as a man runs it.
    const fords = sizes.map((size) => over(12, 1, size));
    expect(fords.map((f) => f.swam)).toEqual([true, true, false, false, false]);
    for (const f of fords) {
      expect(f.least).toBeGreaterThan(8.9);
      expect(f.t).toBeCloseTo(fords[2].t, 1);
    }
    // A river: all go at a swimmer's speed where it is deep, those too who still stand.
    const rivers = sizes.map((size) => over(30, 1.7, size));
    expect(rivers.map((f) => f.swam)).toEqual([true, true, true, true, false]);
    for (const f of rivers) {
      expect(f.least).toBeCloseTo(4, 1);
      expect(Math.abs(f.t / rivers[2].t - 1)).toBeLessThan(0.03);
    }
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
