/**
 * `WorldEvents` (WP-2.118, P-047, D-703): what happens in the world that a game waits for — the
 * day's phases, the weather's changes, thunder, and the ground made ready round a point — headless
 * and driven by the host: `update(time, place)` once a frame, with the listeners called from inside
 * it. The clock is the host's: any time scale and any step, a second or a month.
 *
 * - **The day** (D-696). Four phases begin where the sun's center crosses an angle a game names,
 *   measured against the apparent horizon of an eye `height` m over the sea: the horizon dips by
 *   √(2h/R), 1.1° from 90 m on this planet. Each event carries the world time the sun was there,
 *   found to a millisecond, so a long step's events come in order with their own times.
 * - **Never twice, never lost.** The events of `(last, now]` fire, however long that is, and each
 *   phase at most once in a local solar day, also where the place moves meanwhile. `jump` (a loaded
 *   save, a set clock) starts afresh at a time: what lies before it, or between the two, never
 *   fires. A clock that runs backward in `update` counts as a jump.
 * - **The poles.** On a day the sun does not cross an angle, its phase does not begin; `phase`
 *   says which one holds.
 * - **The weather.** The kind and the strength of the report the host reads at the place (`frame.ts`)
 *   are watched with a margin, so a sky on the edge does not flicker; the change fires at the
 *   update that sees it. Thunder is the renderer's (`WorldScene.lightning`): the host passes it on
 *   with `thunder`. Without either there is no weather event.
 * - **Ground ready.** `whenReady` fires once when every sample of a disc round a place is known at
 *   the level asked.
 */
import * as exact from '../../core/exact';
import { sunDirection } from '../../core/calendar';
import type { OrbitParams, WorldCalendar } from '../../core/calendar';
import { MAX_TILE_LEVEL } from '../../core/tiles';
import { DEG } from '../../core/units';
import type { Meters, Radians, WorldTime } from '../../core/units';
import { Vec3d } from '../../core/vec3d';
import { offsetPoint } from '../edits/frame';
import { MM_PER_HOUR } from '../weather/frame';
import type { WeatherReport } from '../weather/frame';
import type { WorldQuery } from './worldQuery';

/** The day's phases, in their order from the morning. */
export const DAY_PHASES = ['dawn', 'day', 'dusk', 'night'] as const;
export type DayPhase = (typeof DAY_PHASES)[number];

/** Where each phase begins: the sun's angle over the apparent horizon (rad). */
export type PhaseAngles = Record<DayPhase, Radians>;

/** Dawn and night at 6° under the horizon (D-696's nightfall), day and dusk at the horizon. */
export const PHASE_ANGLES: PhaseAngles = { dawn: -6 * DEG, day: 0, dusk: 0, night: -6 * DEG };

/** Whether the sun rises through the angle a phase begins at. */
const RISING: Record<DayPhase, boolean> = { dawn: true, day: true, dusk: false, night: false };

/** Where the events are watched: a unit direction and the eye's height over the sea (m). */
export interface EventPlace {
  dir: Readonly<Vec3d>;
  height: Meters;
}

export interface PhaseEvent {
  type: 'phase';
  phase: DayPhase;
  /** The world time at which the sun stood at the phase's angle. */
  time: WorldTime;
}

/** The kinds of weather a game tells apart. */
export type WeatherKind = 'clear' | 'cloudy' | 'fog' | 'rain' | 'snow' | 'dust' | 'storm';

/** The weather in a word and a figure. */
export interface WeatherState {
  kind: WeatherKind;
  /** 0 to 1 within its kind: the cover, the fog's thickness, the rate, the dust, the storm. */
  strength: number;
}

export interface WeatherEvent extends WeatherState {
  type: 'weather';
  /** What it was before; null at the first report. */
  from: WeatherState | null;
  time: WorldTime;
}

/** A clap of thunder as the renderer's lightning reports it. */
export interface ThunderEvent {
  type: 'thunder';
  /** How far away it struck (m), its loudness 0 to 1, and whether it reached the ground. */
  distance: Meters;
  energy: number;
  ground: boolean;
  time: WorldTime;
}

export interface ReadyEvent {
  type: 'ready';
  /** The place asked for. */
  dir: Vec3d;
  radius: Meters;
  time: WorldTime;
}

export type WorldEvent = PhaseEvent | WeatherEvent | ThunderEvent | ReadyEvent;
export type WorldEventType = WorldEvent['type'];
type EventOf<T extends WorldEventType> = Extract<WorldEvent, { type: T }>;

export interface WorldEventsOptions {
  /** The planet's radius (m), its orbit and the world's calendar. */
  radius: Meters;
  orbit: OrbitParams;
  calendar: WorldCalendar;
  /** The angles the phases begin at; `PHASE_ANGLES` for those not named. */
  angles?: Partial<PhaseAngles>;
  /** The weather at a direction and time, null where there is none yet; none without it. */
  weather?: ((dir: Readonly<Vec3d>, t: WorldTime) => WeatherReport | null) | null;
}

/** The weather's thresholds: a kind begins at `on` and ends under `off`. */
export const WEATHER_EVENTS = {
  storm: { on: 0.3, off: 0.2 },
  dust: { on: 0.15, off: 0.1 },
  /** Precipitation (mm/h), and the rate that counts as full strength. */
  wet: { on: 0.1, off: 0.05, full: 8 },
  /** Fog by visibility (m): under `on`, until over `off`. */
  fog: { on: 1000, off: 1500 },
  /** Cloud cover. */
  cloudy: { on: 0.5, off: 0.4 },
  /** Of a wet sky, the snow's share that makes it snow, and the margin round it. */
  snow: { on: 0.5, margin: 0.1 },
  /** A change of strength within a kind that is an event of its own. */
  step: 0.25,
} as const;

/** The dip of the apparent horizon under the true one from `height` m (rad). */
export function horizonDip(height: Meters, radius: Meters): Radians {
  return Math.sqrt((2 * Math.max(0, height)) / radius);
}

const sun = new Vec3d();
/** The sun's angle over the apparent horizon at a place (rad; its center, no refraction). */
export function sunAngle(
  t: WorldTime,
  place: EventPlace,
  radius: Meters,
  orbit: OrbitParams,
  calendar: WorldCalendar,
): Radians {
  sunDirection(t, orbit, calendar, sun);
  const s = Math.min(1, Math.max(-1, sun.dot(place.dir)));
  return exact.asin(s) + horizonDip(place.height, radius);
}

/** Weather as a kind and a strength; `was` holds a kind through its margin. */
export function weatherState(r: WeatherReport, was: WeatherState | null = null): WeatherState {
  const W = WEATHER_EVENTS;
  const over = (kind: WeatherKind, v: number, w: { on: number; off: number }) =>
    v >= (was?.kind === kind ? w.off : w.on);
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  if (over('storm', r.storm, W.storm)) return { kind: 'storm', strength: clamp(r.storm) };
  if (over('dust', r.dust, W.dust)) return { kind: 'dust', strength: clamp(r.dust) };
  const rate = r.precipitation / MM_PER_HOUR;
  const wet = was?.kind === 'rain' || was?.kind === 'snow';
  if (rate >= (wet ? W.wet.off : W.wet.on)) {
    const lean = was?.kind === 'snow' ? -W.snow.margin : was?.kind === 'rain' ? W.snow.margin : 0;
    const snow = r.snow > W.snow.on + lean;
    return { kind: snow ? 'snow' : 'rain', strength: clamp(Math.sqrt(rate / W.wet.full)) };
  }
  if (r.visibility <= (was?.kind === 'fog' ? W.fog.off : W.fog.on))
    return { kind: 'fog', strength: clamp(1 - r.visibility / W.fog.off) };
  if (over('cloudy', r.cloudCover, W.cloudy))
    return { kind: 'cloudy', strength: clamp(r.cloudCover) };
  return { kind: 'clear', strength: clamp(r.cloudCover) };
}

/** A crossing is found to within this (s). */
const PRECISION = 1e-3;

export class WorldEvents {
  readonly angles: Readonly<PhaseAngles>;
  private readonly listeners = new Map<WorldEventType, Set<(e: never) => void>>();
  private last: WorldTime | null = null;
  /** The place's longitude, unwrapped so that a walk round the planet counts its days. */
  private lon = 0;
  /** Per phase, the last local solar day (counted from the epoch) whose crossing has passed. */
  private readonly passed: Record<DayPhase, number> = { dawn: 0, day: 0, dusk: 0, night: 0 };
  private sky: WeatherState | null = null;
  /** Counts the jumps, so a listener that sets the clock ends the events of the old one. */
  private jumps = 0;
  private readonly waits = new Set<{
    dir: Vec3d;
    radius: number;
    points: Vec3d[];
    level: number;
    query: WorldQuery;
  }>();

  constructor(private readonly opts: WorldEventsOptions) {
    this.angles = { ...PHASE_ANGLES, ...opts.angles };
  }

  /** Calls `fn` at every event of a type; returns what takes it off again. */
  on<T extends WorldEventType>(type: T, fn: (e: EventOf<T>) => void): () => void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(fn);
    return () => void set.delete(fn);
  }

  private emit(e: WorldEvent): void {
    for (const fn of [...(this.listeners.get(e.type) ?? [])]) (fn as (e: WorldEvent) => void)(e);
  }

  /** The clock set to `t` (a new or a loaded world, a set clock): nothing before `t` fires. */
  jump(t: WorldTime, place: EventPlace): void {
    this.jumps++;
    this.last = t;
    this.lon = exact.atan2(place.dir.x, place.dir.z);
    for (const phase of DAY_PHASES) {
      const day = this.dayOf(phase, t);
      const at = this.crossing(phase, day, place);
      this.passed[phase] = at !== null && at > t ? day - 1 : day;
    }
    // The sky is news again: the next update reports it.
    this.sky = null;
  }

  /** Moves the clock to `t` with the watched place, and fires what happened since the last update. */
  update(t: WorldTime, place: EventPlace): void {
    if (this.last === null || t < this.last) this.jump(t, place);
    // The longitude followed without a step at the date line.
    const lon = exact.atan2(place.dir.x, place.dir.z);
    this.lon += exact.atan2(exact.sin(lon - this.lon), exact.cos(lon - this.lon));
    const events: PhaseEvent[] = [];
    for (const phase of DAY_PHASES) {
      const today = this.dayOf(phase, t);
      const half = this.solar(t, this.lon) + (RISING[phase] ? 0 : 0.5) - today < 0.5;
      for (let day = this.passed[phase] + 1; day <= today; day++) {
        // Most frames end here: in its half of the day, the sun has not come to the angle.
        if (day === today && half && !this.past(phase, t, place)) break;
        const at = this.crossing(phase, day, place);
        // The sun is not there yet: the day stays open. A day without a crossing is passed over.
        if (at !== null && at > t) break;
        this.passed[phase] = day;
        // A place moved east can put a crossing before the last update: it is news now.
        if (at !== null) events.push({ type: 'phase', phase, time: Math.max(at, this.last!) });
      }
    }
    this.last = t;
    events.sort(
      (a, b) => a.time - b.time || DAY_PHASES.indexOf(a.phase) - DAY_PHASES.indexOf(b.phase),
    );
    const { jumps } = this;
    for (const e of events) {
      this.emit(e);
      // A listener set the clock (a sleep till morning, a save loaded): the rest is of the old one.
      if (this.jumps !== jumps) return;
    }
    this.watchWeather(t, place);
    this.watchGround(t);
  }

  /** The phase that holds at `t`: by the sun's angle and whether it is before or after noon. */
  phase(t: WorldTime, place: EventPlace): DayPhase {
    const { radius, orbit, calendar } = this.opts;
    const angle = sunAngle(t, place, radius, orbit, calendar);
    const morning = this.solar(t, exact.atan2(place.dir.x, place.dir.z)) % 1;
    const a = this.angles;
    if ((morning + 1) % 1 < 0.5) return angle >= a.day ? 'day' : angle >= a.dawn ? 'dawn' : 'night';
    return angle > a.dusk ? 'day' : angle > a.night ? 'dusk' : 'night';
  }

  /**
   * The next time after `t` at which `phase` begins at a place, null where the sun does not cross
   * its angle for a year (a pole's day or night).
   */
  next(phase: DayPhase, t: WorldTime, place: EventPlace): WorldTime | null {
    const { orbit } = this.opts;
    const lon = exact.atan2(place.dir.x, place.dir.z);
    const first = Math.floor(this.solar(t, lon) + (RISING[phase] ? 0 : 0.5));
    const days = Math.ceil(orbit.year / orbit.solarDay) + 1;
    for (let day = first; day <= first + days; day++) {
      const at = this.crossing(phase, day, place, lon);
      if (at !== null && at > t) return at;
    }
    return null;
  }

  /** Passes a clap of thunder on, as the renderer's lightning reports it. */
  thunder(e: Omit<ThunderEvent, 'type'>): void {
    this.emit({ type: 'thunder', ...e });
  }

  /**
   * Fires `ready` once when `query` knows the ground over the disc of `radius` m round `dir` at
   * `level` (the drawn ground's), asking its sources for what is missing at each update; returns
   * what gives it up. The disc is sampled every 100 m, far finer than the data tiles.
   */
  whenReady(
    query: WorldQuery,
    dir: Readonly<Vec3d>,
    radius: Meters,
    level = MAX_TILE_LEVEL,
  ): () => void {
    const points = [new Vec3d().copy(dir)];
    const rings = Math.ceil(radius / 100);
    for (let r = 1; r <= rings; r++) {
      const out = (radius * r) / rings;
      const n = Math.max(6, Math.ceil((2 * Math.PI * out) / 100));
      for (let k = 0; k < n; k++)
        points.push(offsetPoint(dir, (2 * Math.PI * k) / n, out, 0, this.opts.radius));
    }
    const wait = { dir: new Vec3d().copy(dir), radius, points, level, query };
    this.waits.add(wait);
    return () => void this.waits.delete(wait);
  }

  private watchGround(t: WorldTime): void {
    for (const w of [...this.waits]) {
      // The points known are done with; the rest are asked for again (a request lasts a frame).
      w.points = w.points.filter((d) => {
        const g = w.query.ground(d);
        if (g && g.level >= w.level) return false;
        w.query.request(d);
        return true;
      });
      if (w.points.length > 0) continue;
      this.waits.delete(w);
      this.emit({ type: 'ready', dir: w.dir, radius: w.radius, time: t });
    }
  }

  private watchWeather(t: WorldTime, place: EventPlace): void {
    const r = this.opts.weather?.(place.dir, t) ?? null;
    if (!r) return;
    const was = this.sky;
    const now = weatherState(r, was);
    if (was && now.kind === was.kind && Math.abs(now.strength - was.strength) < WEATHER_EVENTS.step)
      return;
    this.sky = now;
    this.emit({ type: 'weather', ...now, from: was, time: t });
  }

  /** Local solar days since the epoch's midnight at longitude 0 (whole at local midnight). */
  private solar(t: WorldTime, lon: number): number {
    const { orbit, calendar } = this.opts;
    return (calendar.startTimeOfDay + t) / orbit.solarDay + lon / (2 * Math.PI);
  }

  /**
   * The solar day a phase's crossing belongs to: a rising sun's from midnight to noon of the day,
   * a setting sun's counted from noon to midnight, so each day's half holds one crossing.
   */
  private dayOf(phase: DayPhase, t: WorldTime): number {
    return Math.floor(this.solar(t, this.lon) + (RISING[phase] ? 0 : 0.5));
  }

  /** When the sun crosses a phase's angle on local day `day` at a place; null where it does not. */
  private crossing(
    phase: DayPhase,
    day: number,
    place: EventPlace,
    lon = this.lon,
  ): WorldTime | null {
    const { orbit, calendar } = this.opts;
    // The half day: midnight to noon rising, noon to midnight setting.
    const from =
      (day - (RISING[phase] ? 0 : 0.5) - lon / (2 * Math.PI)) * orbit.solarDay -
      calendar.startTimeOfDay;
    let lo = from;
    let hi = from + orbit.solarDay / 2;
    if (this.past(phase, lo, place) || !this.past(phase, hi, place)) return null;
    while (hi - lo > PRECISION) {
      const mid = (lo + hi) / 2;
      if (this.past(phase, mid, place)) hi = mid;
      else lo = mid;
    }
    return hi;
  }

  /** Whether the sun stands at or past a phase's angle, over it in the morning and under it in the evening. */
  private past(phase: DayPhase, t: WorldTime, place: EventPlace): boolean {
    const { radius, orbit, calendar } = this.opts;
    const over = sunAngle(t, place, radius, orbit, calendar) - this.angles[phase];
    return RISING[phase] ? over >= 0 : over <= 0;
  }
}
