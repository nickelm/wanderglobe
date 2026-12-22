/**
 * The world's events (WP-2.118), no GPU: the day's phases at the sun angles a game names, within a
 * second of world time, whatever the step, the time scale and the jumps of a loaded save; the
 * weather's changes, thunder passed on, and ground made ready round a point.
 */
import { describe, expect, it } from 'vitest';
import { EARTH_ORBIT, sunDirection } from '../src/core/calendar';
import type { WorldCalendar } from '../src/core/calendar';
import { latLonToDirection } from '../src/core/coords';
import { DAY, DEG, HOUR, PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import {
  DAY_PHASES,
  groundOf,
  horizonDip,
  sunAngle,
  weatherState,
  WorldEvents,
  WorldQuery,
} from '../src/world/query';
import type { DayPhase, EventPlace, PhaseEvent, WeatherEvent } from '../src/world/query';
import { MM_PER_HOUR } from '../src/world/weather/frame';
import type { WeatherReport } from '../src/world/weather/frame';
import { StandaloneWeather } from '../src/world/weather/standalone';
import { syntheticConfig } from './helpers/weatherWorld';

const R = PLANET_RADIUS;
const orbit = EARTH_ORBIT;
const calendar: WorldCalendar = { startDay: 226, startTimeOfDay: 6 * HOUR };
const place = (lat: number, lon: number, height = 0): EventPlace => ({
  dir: latLonToDirection(lat * DEG, lon * DEG),
  height,
});
const HERE = place(47, 12, 90);
const events = (more: Partial<ConstructorParameters<typeof WorldEvents>[0]> = {}) =>
  new WorldEvents({ radius: R, orbit, calendar, ...more });

/** The sun's angle over the apparent horizon, from the ephemeris alone. */
const angleAt = (t: number, p: EventPlace) =>
  Math.asin(sunDirection(t, orbit, calendar).dot(p.dir)) + Math.sqrt((2 * p.height) / R);

/** Runs a clock over [0, end] by `step(t)` and gathers the phases. */
function run(e: WorldEvents, end: number, step: (t: number) => number, at = () => HERE) {
  const out: PhaseEvent[] = [];
  const off = e.on('phase', (p) => out.push(p));
  e.jump(0, at());
  for (let t = 0; t < end;) {
    t = Math.min(end, t + step(t));
    e.update(t, at());
  }
  off();
  return out;
}

/** The phases a second-by-second watch of the sun sees, by its own bracketing. */
function watched(end: number, p: EventPlace, angles: Record<DayPhase, number>) {
  const out: { phase: DayPhase; time: number }[] = [];
  const dt = 60;
  for (let t = 0; t < end; t += dt)
    for (const phase of DAY_PHASES) {
      const rising = phase === 'dawn' || phase === 'day';
      const a = angleAt(t, p) - angles[phase];
      const b = angleAt(t + dt, p) - angles[phase];
      if (rising ? a < 0 && b >= 0 : a > 0 && b <= 0)
        out.push({ phase, time: t + (dt * a) / (a - b) });
    }
  return out.sort((x, y) => x.time - y.time);
}

describe("the day's phases", () => {
  it('fires dusk at the requested sun angle within one second of world time', () => {
    for (const angle of [0, -0.83 * DEG, -6 * DEG, 12 * DEG, -18 * DEG])
      for (const p of [HERE, place(0, -170), place(-33, 151, 800), place(58, 179.9, 2)]) {
        const e = events({ angles: { dusk: angle } });
        const got: PhaseEvent[] = [];
        e.on('phase', (x) => x.phase === 'dusk' && got.push(x));
        e.jump(0, p);
        // A frame at 60 Hz with the clock at 60 times real time.
        for (let t = 0; t <= DAY; t += 1) e.update(t, p);
        expect(got.length).toBe(1);
        const { time } = got[0]!;
        // The sun stands at the angle at the event's time, and has passed it a second later.
        expect(angleAt(time - 1, p)).toBeGreaterThan(angle);
        expect(angleAt(time + 1, p)).toBeLessThan(angle);
      }
  });

  it('measures against the apparent horizon at the height asked (D-696)', () => {
    expect(horizonDip(90, R) / DEG).toBeCloseTo(1.0871, 3);
    // From 90 m the horizon lies 1.1° lower: nightfall comes later than at the shore.
    const at = (h: number) => events().next('night', 0, place(47, 12, h))!;
    const late = at(90) - at(0);
    expect(late).toBeGreaterThan(4 * 60);
    expect(late).toBeLessThan(12 * 60);
    expect(sunAngle(at(90), HERE, R, orbit, calendar) / DEG).toBeCloseTo(-6, 5);
  });

  it('gives the same events for any step and time scale', () => {
    const end = 5 * DAY;
    const e = events();
    const truth = watched(end, HERE, e.angles);
    expect(truth.length).toBe(20);
    expect(truth.slice(0, 4).map((x) => x.phase)).toEqual(['dusk', 'night', 'dawn', 'day']);
    let k = 0;
    const steps: ((t: number) => number)[] = [
      () => 17,
      () => HOUR,
      () => 7 * HOUR,
      () => DAY,
      () => 2.7 * DAY,
      () => end,
      // A clock whose scale changes as it runs: paused, real time, a thousand times.
      () => [0, 1 / 60, 40, 3 * HOUR, 700][k++ % 5]!,
    ];
    for (const step of steps) {
      const got = run(events(), end, step);
      expect(got.map((x) => x.phase)).toEqual(truth.map((x) => x.phase));
      got.forEach((x, i) => expect(Math.abs(x.time - truth[i]!.time)).toBeLessThan(1));
      for (let i = 1; i < got.length; i++)
        expect(got[i]!.time).toBeGreaterThanOrEqual(got[i - 1]!.time);
    }
  });

  it('fires each once when a step ends just before, at and just after it', () => {
    const dusk = events().next('dusk', 0, HERE)!;
    for (const end of [dusk - 1e-6, dusk, dusk + 1e-6]) {
      const e = events();
      const got: PhaseEvent[] = [];
      e.on('phase', (x) => x.phase === 'dusk' && got.push(x));
      e.jump(0, HERE);
      e.update(end, HERE);
      expect(got.length).toBe(end >= dusk ? 1 : 0);
      e.update(end, HERE);
      e.update(end + 10, HERE);
      expect(got.length).toBe(1);
      expect(got[0]!.time).toBeCloseTo(dusk, 2);
    }
  });

  it('loses and repeats nothing over a saved and loaded clock', () => {
    const end = 3 * DAY;
    const truth = watched(end, HERE, events().angles);
    // Saved and loaded at every phase's own time, a little to either side, and at odd ones.
    const cuts = truth.flatMap((x) => [x.time - 0.5, x.time, x.time + 0.5]);
    for (const cut of [...cuts, 1, 20 * HOUR, 1.5 * DAY]) {
      const got: PhaseEvent[] = [];
      const before = events();
      before.on('phase', (x) => got.push(x));
      before.jump(0, HERE);
      for (let t = 0; t < cut; t += 1800) before.update(t, HERE);
      before.update(cut, HERE);
      // Another page, the clock set from the save.
      const after = events();
      after.on('phase', (x) => got.push(x));
      after.jump(cut, HERE);
      for (let t = cut; t < end; t += 1800) after.update(t, HERE);
      after.update(end, HERE);
      expect(got.map((x) => x.phase)).toEqual(truth.map((x) => x.phase));
    }
  });

  it('fires nothing for the time a jump passes, forward or back', () => {
    const e = events();
    const got: PhaseEvent[] = [];
    e.on('phase', (x) => got.push(x));
    e.jump(0, HERE);
    e.update(HOUR, HERE);
    e.jump(10 * DAY + 3 * HOUR, HERE);
    expect(got).toEqual([]);
    e.update(10 * DAY + 4 * HOUR, HERE);
    expect(got).toEqual([]);
    e.update(11 * DAY, HERE);
    expect(got.map((x) => x.phase)).toEqual(['dusk', 'night', 'dawn', 'day']);
    // An older save: the clock runs back in an update. The next day's events come again.
    e.update(2 * DAY, HERE);
    expect(got.length).toBe(4);
    e.update(3 * DAY, HERE);
    expect(got.slice(4).map((x) => x.phase)).toEqual(['dusk', 'night', 'dawn', 'day']);
    expect(got[4]!.time).toBeLessThan(3 * DAY);
  });

  it('ends the old events when a listener sets the clock', () => {
    const e = events();
    const got: string[] = [];
    e.on('phase', (x) => {
      got.push(x.phase);
      // The player sleeps until the morning.
      if (x.phase === 'night') e.jump(e.next('day', x.time, HERE)!, HERE);
    });
    e.jump(0, HERE);
    e.update(3 * DAY, HERE);
    expect(got).toEqual(['dusk', 'night']);
  });

  it('fires each phase once a local day while the place moves', () => {
    for (const speed of [-1, -0.3, 0.3, 1]) {
      // Round the planet in 1 / |speed| · 10 days, over the date line.
      let t = 0;
      const at = () => place(20, 170 + (speed * 36 * t) / DAY, 500);
      const e = events();
      const got: PhaseEvent[] = [];
      e.on('phase', (x) => got.push(x));
      e.jump(0, at());
      const days = 10;
      for (; t <= days * DAY; t += 600) e.update(t, at());
      // Eastward the days come faster, westward slower.
      const local = days + (speed * 36 * days) / 360;
      for (const phase of DAY_PHASES) {
        const n = got.filter((x) => x.phase === phase).length;
        expect(Math.abs(n - local)).toBeLessThanOrEqual(1);
      }
      // In their order, one after another.
      got.forEach((x, i) => {
        if (i === 0) return;
        const k = DAY_PHASES.indexOf(got[i - 1]!.phase);
        expect(x.phase).toBe(DAY_PHASES[(k + 1) % 4]);
        expect(x.time).toBeGreaterThan(got[i - 1]!.time);
      });
    }
  });

  it('knows days without a dusk, and the phase that holds', () => {
    // The far north in August by the epoch: no night yet; in midwinter no day.
    const north = place(80, 0);
    const e = events();
    const year = run(
      e,
      orbit.year,
      () => 6 * HOUR,
      () => north,
    );
    const count = (p: DayPhase) => year.filter((x) => x.phase === p).length;
    expect(count('day')).toBeGreaterThan(30);
    expect(count('day')).toBeLessThan(200);
    expect(Math.abs(count('day') - count('dusk'))).toBeLessThanOrEqual(1);
    // `phase` agrees with the events a moment before and after each.
    for (const x of year.slice(0, 60)) expect(e.phase(x.time + 1, north)).toBe(x.phase);
    const winter = (355 - calendar.startDay) * DAY;
    expect(e.phase(winter, north)).toBe('night');
    expect(e.phase(winter + 6 * HOUR, north)).toBe('night');
    const next = e.next('day', winter, north)!;
    expect(next - winter).toBeGreaterThan(20 * DAY);
    // An angle the sun never reaches there.
    expect(events({ angles: { dusk: 80 * DEG } }).next('dusk', 0, north)).toBeNull();
  });

  it('agrees with `phase` through a day', () => {
    const e = events();
    let now: DayPhase = e.phase(0, HERE);
    e.on('phase', (x) => (now = x.phase));
    e.jump(0, HERE);
    for (let t = 0; t < 2 * DAY; t += 97) {
      e.update(t, HERE);
      expect(now).toBe(e.phase(t, HERE));
    }
  });
});

describe('the weather', () => {
  const report = (more: Partial<WeatherReport>): WeatherReport => ({
    cloudCover: 0.2,
    cloudBase: 1500,
    ceiling: Infinity,
    visibility: 30_000,
    precipitation: 0,
    snow: 0,
    temperature: 12,
    pressure: 101_000,
    dust: 0,
    storm: 0,
    ...more,
  });

  it('names a kind and a strength', () => {
    expect(weatherState(report({})).kind).toBe('clear');
    expect(weatherState(report({ cloudCover: 0.8 }))).toEqual({ kind: 'cloudy', strength: 0.8 });
    expect(weatherState(report({ visibility: 200 })).kind).toBe('fog');
    expect(weatherState(report({ precipitation: 2 * MM_PER_HOUR }))).toEqual({
      kind: 'rain',
      strength: 0.5,
    });
    expect(weatherState(report({ precipitation: 2 * MM_PER_HOUR, snow: 1 })).kind).toBe('snow');
    expect(weatherState(report({ dust: 0.5, visibility: 500 })).kind).toBe('dust');
    expect(weatherState(report({ storm: 0.6, precipitation: 9 * MM_PER_HOUR })).kind).toBe('storm');
  });

  it('fires a change once, and does not flicker on an edge', () => {
    let r: WeatherReport | null = null;
    const e = events({ weather: () => r });
    const got: WeatherEvent[] = [];
    e.on('weather', (x) => got.push(x));
    e.update(0, HERE);
    // No weather yet: nothing to tell.
    expect(got).toEqual([]);
    r = report({});
    e.update(1, HERE);
    e.update(2, HERE);
    expect(got).toEqual([{ type: 'weather', kind: 'clear', strength: 0.2, from: null, time: 1 }]);
    // Rain that hovers about the threshold: one change.
    for (let k = 0; k < 20; k++) {
      r = report({ precipitation: (k % 2 ? 0.08 : 0.12) * MM_PER_HOUR, cloudCover: 0.3 });
      e.update(3 + k, HERE);
    }
    expect(got.length).toBe(2);
    expect(got[1]).toMatchObject({ kind: 'rain', time: 3, from: { kind: 'clear' } });
    // It grows by a step: news of its strength.
    r = report({ precipitation: 4 * MM_PER_HOUR });
    e.update(30, HERE);
    expect(got[2]).toMatchObject({ kind: 'rain', from: { kind: 'rain' } });
    expect(got[2]!.strength).toBeGreaterThan(got[1]!.strength + 0.25);
    // A loaded save's sky is news again.
    e.jump(40, HERE);
    e.update(41, HERE);
    expect(got.length).toBe(4);
    expect(got[3]).toMatchObject({ kind: 'rain', from: null });
  });

  it("follows the engine's headless weather", () => {
    const config = syntheticConfig(7);
    const sky = new StandaloneWeather(config);
    const e = new WorldEvents({
      radius: config.radius,
      orbit: config.orbit,
      calendar: config.calendar,
      weather: (d, t) => sky.view(t).report(d, t),
    });
    const got: WeatherEvent[] = [];
    e.on('weather', (x) => got.push(x));
    const wet = place(2, 0);
    for (let t = 0; t < 6 * DAY; t += HOUR) e.update(t, wet);
    expect(got.length).toBeGreaterThan(3);
    got.forEach((x, i) => {
      if (i > 0) expect(x.from).toEqual({ kind: got[i - 1]!.kind, strength: got[i - 1]!.strength });
    });
  });

  it('passes thunder on, and has none of its own', () => {
    const e = events({ weather: () => report({ storm: 1 }) });
    const got: unknown[] = [];
    const off = e.on('thunder', (x) => got.push(x));
    for (let t = 0; t < HOUR; t += 10) e.update(t, HERE);
    expect(got).toEqual([]);
    e.thunder({ distance: 900, energy: 0.7, ground: true, time: 5 });
    off();
    e.thunder({ distance: 100, energy: 1, ground: true, time: 6 });
    expect(got).toEqual([{ type: 'thunder', distance: 900, energy: 0.7, ground: true, time: 5 }]);
  });
});

describe('ground made ready', () => {
  it('fires once when the whole disc is known at the level, asking for what is missing', () => {
    const at = HERE.dir;
    let known = 0;
    const asked: Vec3d[] = [];
    const query = new WorldQuery({
      radius: R,
      ground: {
        ...groundOf((d) => (d.distanceTo(at) * R <= known ? 100 : null)),
        request: (d) => asked.push(new Vec3d().copy(d)),
      },
    });
    const e = events();
    const got: number[] = [];
    e.on('ready', (x) => {
      expect(x.dir.distanceTo(at)).toBe(0);
      expect(x.radius).toBe(300);
      got.push(x.time);
    });
    e.whenReady(query, at, 300);
    const given = e.whenReady(query, at, 1000);
    e.update(1, HERE);
    expect(got).toEqual([]);
    expect(asked.length).toBeGreaterThan(20);
    known = 250;
    e.update(2, HERE);
    expect(got).toEqual([]);
    known = 301;
    e.update(3, HERE);
    e.update(4, HERE);
    expect(got).toEqual([3]);
    // The other was given up.
    given();
    known = 2000;
    e.update(5, HERE);
    expect(got).toEqual([3]);
  });

  it('does not take a coarser tile for the drawn ground', () => {
    let level = 6;
    const query = new WorldQuery({
      radius: R,
      ground: { read: (d, out) => groundOf(() => 1, null, level).read(d, out) },
    });
    const e = events();
    let ready = 0;
    e.on('ready', () => ready++);
    e.whenReady(query, HERE.dir, 0);
    e.update(1, HERE);
    expect(ready).toBe(0);
    level = 12;
    e.update(2, HERE);
    expect(ready).toBe(1);
  });
});
