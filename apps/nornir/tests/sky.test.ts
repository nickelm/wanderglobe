/** The hour and the weather of the small window (WP-2.291c): the engine's facts, named. */
import { describe, expect, it } from 'vitest';
import {
  defaultEpoch,
  DEG,
  EARTH_ORBIT,
  HOUR,
  latLonToDirection,
  localSolarTime,
  Vec3d,
} from '@nickelm/wanderglobe/core';
import type { WeatherReport } from '@nickelm/wanderglobe/weather';
import { clockWords } from '../src/app/interface/skyPanel';
import { airOf, dateWords, seasonAt, skyAt, windOf } from '../src/app/world/sky';

const clear: WeatherReport = {
  cloudCover: 0,
  cloudBase: 2000,
  ceiling: Infinity,
  visibility: 40_000,
  precipitation: 0,
  snow: 0,
  temperature: 11.6,
  pressure: 101_300,
  dust: 0,
  storm: 0,
};
const rate = (mm: number) => mm / 1000 / HOUR;
const calendar = defaultEpoch(new Vec3d(0, 0.6, 0.8), EARTH_ORBIT);
const at = (lat: number, lon: number) => latLonToDirection(lat * DEG, lon * DEG);

describe('the hour and the weather', () => {
  it("have the engine's hour, date and temperature", () => {
    for (const t of [0, 5 * HOUR, 200 * 24 * HOUR]) {
      const lon = 113 * DEG;
      const s = skyAt(at(51, 113), clear, { east: 0, north: 0 }, t, EARTH_ORBIT, calendar);
      const solar = localSolarTime(t, lon, EARTH_ORBIT, calendar);
      expect(s.hour).toBeCloseTo((24 * solar) / EARTH_ORBIT.solarDay, 6);
      expect(dateWords(t, lon, EARTH_ORBIT, calendar)).toBe(
        `${s.date.split(',')[0]} ${clockWords(s.hour)}`,
      );
      expect(s.warmth).toBe(11.6);
    }
  });

  it('have the month first', () => {
    const at = { startDay: 227, startTimeOfDay: 6 * HOUR };
    expect(dateWords(0, 0, EARTH_ORBIT, at)).toBe('Aug 16 06:00');
  });

  it('say when it is night, by the sun and not by the hour', () => {
    const night = (lat: number, hours: number) =>
      skyAt(at(lat, 0), clear, { east: 0, north: 0 }, hours * HOUR, EARTH_ORBIT, calendar).night;
    // The world begins at six in the morning at this longitude, in August.
    expect(night(50, 6)).toBe(false);
    expect(night(50, 18)).toBe(true);
    expect(night(80, 18)).toBe(false);
  });

  it('turn the seasons round in the south, and name none near the equator', () => {
    const of = (lat: number, day: number) =>
      seasonAt(lat * DEG, day * EARTH_ORBIT.solarDay, 0, EARTH_ORBIT, {
        startDay: 0,
        startTimeOfDay: 0,
      });
    expect([10, 100, 200, 290, 350].map((d) => of(50, d))).toEqual([
      'winter',
      'spring',
      'summer',
      'autumn',
      'winter',
    ]);
    expect(of(-50, 200)).toBe('winter');
    expect(of(5, 200)).toBeNull();
  });

  it('name what is in the air, the worst first', () => {
    const words = (r: Partial<WeatherReport>) => airOf({ ...clear, ...r }).words;
    expect(words({})).toBe('Clear');
    expect(words({ cloudCover: 0.3 })).toBe('Some clouds');
    expect(words({ cloudCover: 0.95 })).toBe('Overcast');
    expect(words({ cloudCover: 1, visibility: 400 })).toBe('Fog');
    expect(words({ precipitation: rate(0.05) })).toBe('Clear');
    expect(words({ precipitation: rate(0.5) })).toBe('Light rain');
    expect(words({ precipitation: rate(3) })).toBe('Rain');
    expect(words({ precipitation: rate(9), snow: 1 })).toBe('Heavy snow');
    expect(words({ precipitation: rate(9), storm: 0.6 })).toBe('Thunderstorm');
    expect(words({ dust: 0.8, visibility: 300 })).toBe('Dust storm');
  });

  it('say where the wind goes, and where it comes from', () => {
    expect(windOf({ east: 0.3, north: 0 })).toMatchObject({ to: null, words: 'calm' });
    const gale = windOf({ east: 20, north: 0 });
    expect(gale.to).toBeCloseTo(Math.PI / 2);
    expect(gale).toMatchObject({ words: 'gale', told: '20 m/s from the west' });
    expect(windOf({ east: 0, north: -7 }).told).toBe('7 m/s from the north');
  });

  it('show the minutes, and never a twenty-fifth hour', () => {
    expect([0, 9.5, 14 + 59 / 60, 23.9999].map(clockWords)).toEqual([
      '00:00',
      '09:30',
      '14:59',
      '23:59',
    ]);
  });
});
