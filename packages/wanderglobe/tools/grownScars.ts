import type { SettlementPast } from '../src/world/settlements/grown/types';

/** The same past with a late fire, siege and decline, to see what they leave. */
export function scarred(past: SettlementPast): SettlementPast {
  const now = past.presentYear;
  const people = past.population[past.population.length - 1]!.people;
  return {
    ...past,
    state: 'declining',
    population: [
      ...past.population.filter((p) => p.year < now - 60),
      { year: now - 60, people: Math.round(people * 1.25) },
      { year: now, people },
    ],
    events: [
      ...past.events.filter((e) => e.year < now - 60),
      { year: now - 50, kind: 'decline', weight: 0.6, text: 'Trade went elsewhere.' },
      { year: now - 12, kind: 'siege', weight: 0.9, text: 'The wall was breached.' },
      { year: now - 4, kind: 'fire', weight: 0.7, text: 'Fire took a row of houses.' },
    ],
  };
}
