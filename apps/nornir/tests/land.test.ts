/** The life of the land round a start (WP-3.43): how much one meets, what, and how it treats a beginner. */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { Rng } from '@nickelm/wanderglobe/core';
import { offsetPoint } from '@nickelm/wanderglobe/edits';
import { along, FREKSOLM, LAND, Land, LEVELS, SheetHaunts, WILD } from '../src/game/director';
import type { Haunt } from '../src/game/director';

const R = 500_000;
const TAIGA = 6;
const sheet = new SheetHaunts(FREKSOLM, R);
const middle = sheet.at([0, 0]);
const away = (h: Haunt) => new Vec3d(...h.dir).distanceTo(middle) * R;
/** The country round Freksolm as the level map has it: higher the farther from the village. */
const country = {
  outside: (x: number, y: number, z: number) => middle.distanceTo(new Vec3d(x, y, z)) * R - 130,
  biomeAt: () => TAIGA,
  levelAt: ([x, y, z]: Haunt['dir'], r: Rng) => {
    const d = middle.distanceTo(new Vec3d(x, y, z)) * R;
    return Math.max(1, Math.round(along(LEVELS.curve, d)) - r.int(2));
  },
};
const land = () => new Land(sheet, { seed: '1983', radius: R }, country);
const all = land().near(middle.x, middle.y, middle.z, LAND.reach);
const wild = all.filter((h) => h.id.startsWith('l'));

describe('the land round Freksolm', () => {
  it('shows somebody every ten seconds at a run', () => {
    const l = land();
    const met = new Map<string, number>();
    let ways = 0;
    const went = 2_600;
    for (let k = 0; k < 24; k++) {
      const seen = new Set<string>();
      const from = offsetPoint(middle, (k * Math.PI) / 12, 900, 0, R);
      for (let s = 0; s <= went; s += 20) {
        const at = offsetPoint(from, (k * Math.PI) / 12 + 0.5, s, 0, R);
        for (const h of l.near(at.x, at.y, at.z, 100)) {
          if (seen.has(h.id)) continue;
          seen.add(h.id);
          met.set(h.kind, (met.get(h.kind) ?? 0) + 1);
        }
      }
      ways++;
    }
    const groups = [...met.values()].reduce((a, b) => a + b);
    const every = (ways * went) / 9 / groups;
    console.log(`one every ${every.toFixed(1)} s`, Object.fromEntries(met));
    expect(every).toBeLessThan(10);
    for (const [kind, n] of met) expect(n / groups, kind).toBeLessThan(1 / 3);
  });

  it('has quiet stretches and crowded ones', () => {
    const l = land();
    const counts = Array.from({ length: 300 }, (_, k) => {
      const at = offsetPoint(middle, k * 2.4, 800 + 12 * k, 0, R);
      return l.near(at.x, at.y, at.z, 150).length;
    }).sort((a, b) => a - b);
    console.log(
      'within 150 m',
      [0.05, 0.25, 0.5, 0.75, 0.95].map((q) => counts[Math.floor(q * 300)]),
    );
    expect(counts[15]).toBeLessThanOrEqual(1);
    expect(counts[285]).toBeGreaterThanOrEqual(6);
  });

  it('attacks nobody unasked by day near the village', () => {
    const gentle = wild.filter((h) => h.level <= WILD.gentle);
    expect(gentle.length).toBeGreaterThan(100);
    for (const h of gentle) {
      expect(h.kind).not.toBe('rovare');
      if (h.kind === 'varg') expect([h.temper, h.count]).toEqual(['night', 1]);
    }
  });

  it('has something for a level 1 hero within 400 m, and nobody at the houses', () => {
    expect(wild.some((h) => h.level === 1 && away(h) < 400)).toBe(true);
    for (const h of wild) expect(country.outside(...h.dir)).toBeGreaterThan(150);
  });

  it('leaves the grounds of the sheet to those who live there', () => {
    for (const g of sheet.grounds)
      for (const h of wild)
        expect(g.at.distanceTo(new Vec3d(...h.dir)) * R).toBeGreaterThanOrEqual(g.over);
  });

  it('is the same wherever one comes from', () => {
    const at = offsetPoint(middle, 1, 2_000, 0, R);
    const mine = land().near(at.x, at.y, at.z, 300);
    const ids = new Set(mine.map((h) => h.id));
    expect(ids.size).toBe(mine.length);
    const d = (h: Haunt) => new Vec3d(...h.dir).distanceTo(at) * R;
    expect(
      all
        .filter((h) => d(h) <= 300 && !h.beat)
        .map((h) => h.id)
        .sort(),
    ).toEqual(
      mine
        .filter((h) => !h.beat)
        .map((h) => h.id)
        .sort(),
    );
  });
});
