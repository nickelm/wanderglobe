import { describe, expect, it } from 'vitest';
import { defaultPast } from '../src/world/settlements/grown';
import { RockKind } from '../src/world/geology/rocks';
import { bay, hillside, place, plain, river } from './grownSites';

describe('the past the engine gives a settlement', () => {
  const sites = [
    place('plain', 500, plain()),
    place('hill', 1500, hillside()),
    place('bay', 900, bay(), { port: true }),
    place('river', 700, river(), { rivers: [{ points: [70, -500, 70, 500], halfWidth: 26 }] }),
    place('hamlet', 30, plain(), { arterials: [] }),
  ];

  it('is the same twice and ends with the people who live there', () => {
    for (const { input, patch } of sites) {
      const p = defaultPast(input, patch, 7);
      expect(p).toEqual(defaultPast(input, patch, 7));
      expect(p.population[p.population.length - 1]).toEqual({
        year: p.presentYear,
        people: input.population,
      });
      expect(p.population[0]!.year).toBe(p.founded);
      p.population.forEach(
        (s, i) => i && expect(s.year).toBeGreaterThan(p.population[i - 1]!.year),
      );
      p.events.forEach((e, i) => {
        expect(e.year).toBeGreaterThanOrEqual(p.founded);
        expect(e.year).toBeLessThan(p.presentYear);
        expect(e.text).not.toBe('');
        if (i) expect(e.year).toBeGreaterThanOrEqual(p.events[i - 1]!.year);
      });
      expect(p.wealth).toBeGreaterThan(0);
      expect(p.wealth).toBeLessThan(1);
      expect(p.trades.reduce((s, t) => s + t.weight, 0)).toBeCloseTo(1, 6);
    }
  });

  it('tells reasons and trades true of the site', () => {
    const [dry, , port, , hamlet] = sites;
    for (let seed = 0; seed < 12; seed++) {
      const a = defaultPast(dry!.input, dry!.patch, seed);
      expect(['crossroads', 'open ground']).toContain(a.founding);
      expect(a.trades.some((t) => t.good === 'fish' || t.good === 'salt')).toBe(false);
      expect(defaultPast(hamlet!.input, hamlet!.patch, seed).founding).toBe('open ground');
    }
    const p = defaultPast(port!.input, port!.patch, 3);
    expect(p.founding).toBe('harbor');
    expect(p.trades.some((t) => t.good === 'fish')).toBe(true);
  });

  it('takes the building stone from the caller, and names none by itself', () => {
    const { input, patch } = sites[0]!;
    expect(defaultPast(input, patch, 1).stone).toBe(RockKind.None);
  });
});
