/**
 * The walk under the tide: on a flat that the tide bares and covers the character walks at low
 * water, wades and floats as the sea comes in, and is never in the air nor under water; with the
 * clock run fast or set to another hour, and loaded at another tide than it was saved at.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { EARTH_ORBIT, latLonToDirection, Vec3d } from '@nickelm/wanderglobe/core';
import { groundOf, WorldQuery } from '@nickelm/wanderglobe/query';
import { tidePhase } from '@nickelm/wanderglobe/world';
import { WalkGround } from '../src/app/walkGround';
import type { WalkView } from '../src/app/walkGround';
import { CHARACTER_TUNING, CharacterController, fallHarm } from '../src/game/character/controller';

const R = 500_000;
const DT = 1 / 120;
const HOUR = 3600;
const RANGE = 6;
const SWIM = CHARACTER_TUNING.swimDepth;
/** A flat that falls 1 m in 200 m to the east, its mean shore at x = 0, and a dune in the west. */
const home = latLonToDirection(0.1, 0.2);
const xOf = (d: Readonly<Vec3d>) => (Math.atan2(d.x, d.z) - 0.2) * R * Math.cos(0.1);
const at = (x: number) => latLonToDirection(0.1, 0.2 + x / (R * Math.cos(0.1)));
const bed = (d: Readonly<Vec3d>) => Math.min(6, -xOf(d) / 200);
const phase = (t: number) => tidePhase(home, t);

/** The time from `t0` on at which the tide stands lowest or highest. */
function extreme(sign: 1 | -1): number {
  let best = 0;
  for (let t = 0; t < 16 * 24 * HOUR; t += 300) if (sign * phase(t) > sign * phase(best)) best = t;
  return best;
}
const LOW = extreme(-1);
const HIGH = extreme(1);

function scene(t: number) {
  const clock = { t };
  const obstacles = { ready: () => true, follow: () => {}, unfollow: () => {} };
  const walk = new WalkGround({ terrain: {}, obstacles } as unknown as WalkView, 0.3);
  walk.query = new WorldQuery({
    radius: R,
    ground: groundOf(bed, (d) => (bed(d) <= 0 ? 0 : null)),
    tide: { now: () => clock.t, coast: { tidalRange: () => RANGE, heightAt: bed } },
  });
  // As `open` sets it.
  (walk as unknown as { bodyGround: unknown }).bodyGround = walk.query.bodyGround(0.3);
  const c = new CharacterController(R, walk.ground);
  const body = {
    get spot() {
      return c.spot;
    },
    setPlace: vi.fn((d: Readonly<Vec3d>, h: number, feet?: number) => c.place(d, h, feet)),
  };
  const level = () => (RANGE / 2) * tidePhase(c.spot, clock.t);
  /** On the bed where the water is shallow, else hanging at the swimming depth; never else. */
  const sane = () => {
    const g = bed(c.spot);
    const l = level();
    expect(c.airborne, `at ${clock.t}`).toBe(false);
    expect(c.height).toBeCloseTo(Math.max(g, l - SWIM), 5);
    expect(c.swimming).toBe(l - SWIM > g + 1e-6);
    expect(c.waterDepth).toBeCloseTo(Math.max(0, l - g), 5);
  };
  return { clock, walk, c, body, level, sane };
}

describe('the walk under the tide', () => {
  it('has a low and a high water to walk at', () => {
    expect(phase(LOW)).toBeLessThan(-0.95);
    expect(phase(HIGH)).toBeGreaterThan(0.95);
  });

  it('walks on the bare flat at low tide and floats there at high, over a whole tide', () => {
    for (const x of [450, 200, -300]) {
      const s = scene(LOW);
      s.walk.put(s.body, at(x), 0);
      s.c.step(DT);
      expect(s.c.state).toBe('grounded');
      expect(s.c.height).toBeCloseTo(bed(s.c.spot), 9);
      const seen = new Set<string>();
      // The clock at 256×, its fastest: the sea moves by up to 3 mm a step.
      let last = s.c.height;
      for (let k = 0; k * 256 * DT < 25 * HOUR; k++) {
        s.clock.t += 256 * DT;
        s.c.step(DT);
        seen.add(s.c.state);
        expect(Math.abs(s.c.height - last)).toBeLessThan(0.005);
        last = s.c.height;
        if (k % 100 === 0) s.sane();
      }
      expect([...seen].sort()).toEqual(['grounded', 'swimming']);
      expect(s.c.lastFall).toBeNull();
    }
  });

  it('gets wet feet, wades and floats as it walks out, and comes back to dry ground', () => {
    const s = scene(LOW);
    s.walk.put(s.body, at(500), 0.5 * Math.PI);
    s.c.input.forward = 1;
    let waded = false;
    for (let k = 0; k < 100 / DT && !s.c.swimming; k++) {
      s.c.step(DT);
      waded ||= s.c.state === 'grounded' && s.c.waterDepth > 0.5;
      expect(s.c.airborne).toBe(false);
    }
    expect(waded).toBe(true);
    expect(s.c.swimming).toBe(true);
    // It swims where the water is SWIM deep, 1.1 m under the low sea.
    expect(bed(s.c.spot)).toBeCloseTo(s.level() - SWIM, 1);
    s.c.heading = -0.5 * Math.PI;
    for (let k = 0; k < 200 / DT && s.c.waterDepth > 0; k++) s.c.step(DT);
    expect(s.c.state).toBe('grounded');
    expect(bed(s.c.spot)).toBeGreaterThan(s.level() - 0.05);
  });

  it('ends on the bed or afloat where the clock is set to another hour, unharmed', () => {
    const s = scene(HIGH);
    s.walk.put(s.body, at(400), 0);
    s.c.step(DT);
    s.sane();
    expect(s.c.swimming).toBe(true);
    for (const t of [LOW, HIGH, LOW + 2 * HOUR, HIGH + 3 * HOUR, LOW, HIGH]) {
      s.clock.t = t;
      s.c.step(DT);
      s.sane();
    }
    // In the middle of a jump, too: it comes down in the water or on the ground that is there.
    s.clock.t = LOW;
    s.c.step(DT);
    s.c.input.jump = true;
    s.c.step(DT);
    expect(s.c.airborne).toBe(true);
    s.clock.t = HIGH;
    for (let k = 0; k < 5; k++) s.c.step(DT);
    s.sane();
    expect(fallHarm(s.c.lastFall!)).toBe(0);
  });

  it('comes up to the surface, or down to the flat, loaded at another tide', () => {
    const s = scene(LOW);
    s.walk.put(s.body, at(400), 0);
    const low = s.c.height;
    expect(low).toBeCloseTo(-2, 5);
    // Saved on the flat, loaded at high water.
    const up = scene(HIGH);
    up.walk.put(up.body, at(400), 0, low);
    expect(up.c.state).toBe('swimming');
    const high = up.c.height;
    up.c.step(DT);
    up.sane();
    expect(up.c.height).toBeCloseTo(high, 9);
    // Saved afloat, loaded at low.
    const down = scene(LOW);
    down.walk.put(down.body, at(400), 0, high);
    expect(down.c.state).toBe('grounded');
    down.c.step(DT);
    down.sane();
    expect(down.c.lastFall).toBeNull();
  });

  it('leaves who stands still where they are as the tide comes in round them', () => {
    const s = scene(LOW);
    // Put down with room about it, on dry ground the high tide covers.
    s.walk.put(s.body, at(100), 0, Infinity, true);
    const from = s.c.spot.clone();
    const puts = s.body.setPlace.mock.calls.length;
    for (; s.clock.t < LOW + 8 * HOUR; s.clock.t += 60) {
      expect(s.walk.waiting(s.body, s.clock.t)).toBe(false);
      s.c.step(DT);
    }
    expect(s.c.spot.distanceTo(from) * R).toBeLessThan(0.01);
    expect(s.body.setPlace.mock.calls.length).toBe(puts);
    // Put down at high tide, it looks for a dry place as ever.
    const wet = scene(HIGH);
    wet.walk.put(
      wet.body,
      at(-(RANGE / 2) * phase(HIGH) * 200 + 5),
      -0.5 * Math.PI,
      Infinity,
      true,
    );
    expect(wet.c.state).toBe('grounded');
    expect(wet.walk.query!.water(wet.c.spot)!.depth).toBeLessThan(0.06);
    expect(xOf(wet.c.spot)).toBeLessThan(-(RANGE / 2) * phase(HIGH) * 200 + 11);
  });

  it('keeps the figure and the camera on the sea, not on a river over it', () => {
    const s = scene(HIGH);
    // A lake 4 m up: the water stands over the sea.
    s.walk.query = new WorldQuery({
      radius: R,
      ground: groundOf(
        () => 1,
        () => 4,
      ),
      tide: { now: () => HIGH, coast: { tidalRange: () => RANGE, heightAt: bed } },
    });
    (s.walk as unknown as { bodyGround: unknown }).bodyGround = s.walk.query.bodyGround(0.3);
    expect(s.walk.ground.waterLevel!(home)).toBe(4);
    expect(s.walk.seaAt(home)).toBeCloseTo((RANGE / 2) * phase(HIGH), 9);
  });

  it('keeps the figure and the camera on the sea, and on the flat it bares', () => {
    const s = scene(LOW);
    expect(s.walk.seaAt(at(400))).toBe(-Infinity);
    expect(s.walk.seaAt(at(1200))).toBeCloseTo((RANGE / 2) * tidePhase(at(1200), LOW), 9);
    expect(s.walk.tideSurface(at(400))).toBeCloseTo(-2, 5);
    expect(s.walk.tideSurface(at(-400))).toBeNull();
    s.clock.t = HIGH;
    expect(s.walk.seaAt(at(-400))).toBeCloseTo((RANGE / 2) * tidePhase(at(-400), HIGH), 9);
    expect(s.walk.tideSurface(at(-400))).toBeCloseTo((RANGE / 2) * tidePhase(at(-400), HIGH), 9);
    // Before any tile is in, the global grid's ground with the tide's sea.
    const { ground } = s.walk;
    s.walk.close();
    s.walk.query = new WorldQuery({
      radius: R,
      ground: groundOf(() => null),
      tide: { now: () => s.clock.t, coast: { tidalRange: () => RANGE, heightAt: bed } },
    });
    (s.walk as unknown as { grid: unknown }).grid = bed;
    expect(ground.waterLevel!(at(400))).toBeCloseTo((RANGE / 2) * tidePhase(at(400), HIGH), 9);
    s.clock.t = LOW;
    expect(ground.waterLevel!(at(400))).toBeNull();
    expect(ground.waterLevel!(at(1200))).toBeLessThan(-2.5);
  });

  it('takes the world’s clock and the coast of its rivers when a world opens', () => {
    const clock = { t: LOW };
    const view = { terrain: { currentWorld: null, dataTile: () => undefined }, obstacles: null };
    const walk = new WalkGround(view as unknown as WalkView, 0.3);
    const world = {
      params: { radius: R },
      edits: { layers: null },
      riverIndex: {
        segments: { count: 0, data: new Float64Array(0) },
        forTile: () => [],
        plan: { coast: { tidalRange: () => RANGE, heightAt: bed } },
      },
      alignments: null,
      global: { geology: null },
    } as unknown as Parameters<WalkGround['open']>[0];
    const calendar = { startDay: 0, startTimeOfDay: 0 };
    const time = { orbit: EARTH_ORBIT, calendar, weather: () => null };
    walk.open(world, { ...time, now: () => clock.t });
    expect(walk.query!.seaLevel(home)).toBeCloseTo((RANGE / 2) * phase(LOW), 9);
    clock.t = HIGH;
    expect(walk.query!.seaLevel(home)).toBeCloseTo((RANGE / 2) * phase(HIGH), 9);
    // Without a clock the sea keeps its mean level.
    walk.open(world, { ...time, now: null });
    expect(walk.query!.seaLevel(home)).toBe(0);
  });
});

describe('the shell', () => {
  // `main.ts` runs the page as it loads, so what it hands over is read from its text.
  const main = readFileSync(join(import.meta.dirname, '../src/app/main.ts'), 'utf8');

  it('gives the walk the clock the view runs on', () => {
    const open = /walk\.open\([^]*?\n {6}\);/.exec(main)![0];
    expect(open).toMatch(/\bnow: \(\) => gameTime,/);
    expect(main).toMatch(/globe\.gameTime = gameTime;/);
  });

  it('stands the figure, the cameras and the painted sea on the tide', () => {
    expect(main).toMatch(/walker\.seaAt = \(d\) => walk\.seaAt\(d\);/);
    expect(main).toMatch(/globe\.tideSurface = \(d\) => walk\.tideSurface\(d\);/);
    expect(main).toMatch(/globe\.paintTide\(/);
  });
});
