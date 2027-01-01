/** The levels in the shell (P-089, WP-3.21): when an area is told, its colors on the map, the realms offered. */
import { Vec3d } from '@nickelm/wanderglobe/core';
import { describe, expect, it } from 'vitest';
import { levelsText } from '../src/app/levels/areaTitle';
import { beginnings } from '../src/app/levels/beginHere';
import { levelWash } from '../src/app/levels/levelWash';
import { MapGlide } from '../src/app/levels/mapGlide';
import { levelColor } from '../src/app/levels/palette';
import { ARRIVAL, Arrivals, NO_AREA } from '../src/game/director';

/** The areas told to one who is in `where(t)` at each half second, as [time, area]. */
function told(where: (t: number) => number, seconds: number): [number, number][] {
  const arrivals = new Arrivals();
  const out: [number, number][] = [];
  for (let t = 0; t <= seconds; t += 0.5) {
    const area = arrivals.step(t, where(t));
    if (area >= 0) out.push([t, area]);
  }
  return out;
}

describe('the titles of areas', () => {
  it('tell the first at once and the next a little after its border', () => {
    expect(told((t) => (t < 60 ? 4 : 5), 100)).toEqual([
      [0, 4],
      [60 + ARRIVAL.stay, 5],
    ]);
  });

  it('are quiet along a border that waves', () => {
    expect(told((t) => (t < 30 ? 1 : Math.floor(t / 2) % 2 ? 2 : 1), 170)).toEqual([[0, 1]]);
    // In and out for longer at a time: each of the two once.
    const all = told((t) => (Math.floor(t / 8) % 2 ? 2 : 1), 170);
    expect(all.map(([, a]) => a)).toEqual([1, 2]);
  });

  it('never come within twenty seconds, and an area crossed faster has none', () => {
    const all = told((t) => Math.floor(t / 9), 300);
    for (let i = 1; i < all.length; i++)
      expect(all[i]![0] - all[i - 1]![0]).toBeGreaterThanOrEqual(ARRIVAL.gap);
    // The third area is left before its turn comes.
    const late = told((t) => (t < 2 ? 1 : t < 8 ? 2 : 3), 60);
    expect(late).toEqual([
      [0, 1],
      [ARRIVAL.gap, 3],
    ]);
  });

  it('say nothing of the sea, and greet who comes back to land elsewhere', () => {
    expect(told((t) => (t < 40 ? 1 : t < 80 ? -1 : 2), 100)).toEqual([
      [0, 1],
      [80 + ARRIVAL.stay, 2],
    ]);
    const a = new Arrivals();
    expect(a.step(0, 3)).toBe(3);
    a.reset();
    expect(a.step(1, 3)).toBe(3);
  });
});

describe('the levels on the map', () => {
  const n = 4;
  const areas = [
    { low: 1, high: 5 },
    { low: 48, high: 50 },
  ];

  it('color each area by its band, darker at a border, and leave the sea alone', () => {
    const cells = new Uint16Array(6 * n * n).fill(NO_AREA);
    // On the first face: two columns of the one, one of the other, one of sea.
    for (let j = 0; j < n; j++) cells.set([0, 0, 1], j * n);
    const { rgba } = levelWash(areas, cells);
    const at = (c: number) => Array.from(rgba.subarray(4 * c, 4 * c + 4));
    const near = (c: readonly number[], d: readonly number[]) =>
      c.slice(0, 3).every((v, k) => Math.abs(v - d[k]!) <= 1);
    expect(near(at(0), levelColor(3))).toBe(true);
    expect(
      near(
        at(1),
        levelColor(3).map((v) => 0.72 * v),
      ),
    ).toBe(true);
    expect(at(1)[3]).toBeGreaterThan(at(0)[3]!);
    expect(near(at(2), levelColor(49))).toBe(true);
    expect(at(3)[3]).toBe(0);
  });

  it('grow darker with the level from ten on', () => {
    const light = [10, 20, 30, 40, 50].map((l) => {
      const [r, g, b] = levelColor(l);
      return 0.3 * r + 0.59 * g + 0.11 * b;
    });
    // Yellow at twenty is the lightest; from there on each is darker.
    expect(light.slice(1)).toEqual([...light.slice(1)].sort((a, b) => b - a));
  });
});

describe('the realms to begin in', () => {
  it('name the realm, its kind, the village and its levels', () => {
    const map = {
      ways: [{ home: 1, start: 2, areas: [7] }],
      areas: Array.from({ length: 8 }, () => ({ low: 1, high: 4 })),
    } as never;
    const homes = [
      { name: 'the Kingdom', base: 'english' },
      { name: 'the Isles', base: 'norse' },
    ] as never;
    expect(beginnings(map, { homes }, ['A', 'B', 'Freksolm'])).toEqual([
      { way: 0, realm: 'the Isles', kind: 'Norse', village: 'Freksolm', levels: levelsText({ low: 1, high: 4 }) }, // prettier-ignore
    ]);
  });
});

describe('the map turning to a realm', () => {
  const east = new Vec3d(1, 0, 0);
  const focus = () => ({ lat: 0, lon: 0, heading: 1, targetAltitude: 9 });

  it('goes there along the globe and stops', () => {
    const at = focus();
    const glide = new MapGlide(at);
    glide.to(east, 5);
    glide.step(0.1);
    expect(at.lon).toBeGreaterThan(0);
    expect(at.lon).toBeLessThan(1);
    for (let k = 0; k < 60; k++) glide.step(0.1);
    expect(at.lon).toBeCloseTo(Math.PI / 2, 6);
    expect(at).toMatchObject({ heading: 0, targetAltitude: 5 });
  });

  it('is there at once for who asks for less motion, from the other side of the globe too', () => {
    const at = { ...focus(), lon: -Math.PI / 2 };
    new MapGlide(at).to(east, 5, true);
    expect(at.lon).toBeCloseTo(Math.PI / 2, 9);
  });

  it('gives way to a hand on the globe', () => {
    const at = focus();
    const glide = new MapGlide(at);
    glide.to(east, 5);
    glide.step(0.1);
    at.lat = 0.3;
    glide.step(0.1);
    glide.step(0.1);
    expect(at.lat).toBe(0.3);
  });
});
