/**
 * The names a country has beside those of its towns: farms and hamlets, fells and moors. Which
 * hamlet stands where is not the history's to know, only the engine's, after it has settled the
 * land between the towns; so each living culture leaves a stock of names in its own tongue of
 * today, true of any farm or any stretch of country, and the engine hands them out where that
 * culture lives (`given.ts`).
 */
import type { ConceptId } from '../../naming/types';
import type { Sim } from './state';

/**
 * Names in a culture's stock, for each region it lives or has a town in, and at least. A world has some 12,000
 * hamlets, which may share a name far apart, and 950 zones and 300 heights, which may not.
 */
const STOCK = {
  hamlet: { each: 5, range: [40, 200] },
  country: { each: 2, range: [40, 800] },
} as const;

/** Words that fit a farm or a stretch of country anywhere, whatever grows or runs there. */
const ANYWHERE: readonly ConceptId[] = [
  'old', 'new', 'little', 'great', 'long', 'broad', 'high', 'low', 'fair', 'quiet', 'far', 'lonely',
  'hidden', 'first', 'last', 'middle', 'free', 'windy', 'bright', 'north', 'south', 'east', 'west',
  'raven', 'hawk', 'hare', 'fox', 'bee', 'thorn', 'moss', 'star', 'wind', 'dawn', 'summer', 'winter',
  'stranger', 'friend', 'luck', 'guest', 'peace',
]; // prettier-ignore
const qualities = ANYWHERE.map((c) => [c, 1] as const);
const WORDS: Record<keyof typeof STOCK, readonly (readonly [ConceptId, number])[]> = {
  hamlet: [['farm', 9], ['home', 8], ['field', 8], ['meadow', 6], ['village', 4], ['land', 4], ...qualities],
  country: [['land', 10], ['home', 3], ['hill', 6], ['valley', 6], ['stone', 6], ['sky', 2], ...qualities],
}; // prettier-ignore

/** The entity a stocked name belongs to: `hamlet/3/17`, the 18th for the hamlets of culture 3. */
export const stockEntity = (what: keyof typeof STOCK, culture: number, k: number): string =>
  `${what}/${culture}/${k}`;

/** Coins every living culture's stock, in the present year. */
export function stockNames(sim: Sim): void {
  const lands = new Map<number, number>();
  // A clan among others names the farms round its own towns, though the district is not its own.
  sim.culture.forEach((most, i) => {
    const here = new Set(sim.standing[i].map((id) => sim.settlements[id].rec.culture));
    for (const c of here.add(most).add(sim.minority[i]))
      if (c >= 0) lands.set(c, (lands.get(c) ?? 0) + 1);
  });
  for (const { rec } of sim.cultures) {
    const regions = lands.get(rec.id) ?? 0;
    if (regions === 0) continue;
    for (const what of ['hamlet', 'country'] as const) {
      const { each, range } = STOCK[what];
      const count = Math.round(Math.min(range[1], Math.max(range[0], each * regions)));
      for (let k = 0; k < count; k++)
        sim.names.coin({
          entity: stockEntity(what, rec.id, k),
          type: what === 'hamlet' ? 'settlement' : 'land',
          language: sim.tongue(rec.id),
          year: sim.year,
          reason: {
            fact: what === 'hamlet' ? 'a farm and its fields' : 'the country they live in',
          },
          licensed: WORDS[what],
        });
    }
  }
}
