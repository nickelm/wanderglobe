/**
 * A stand-in history for the naming tools and tests (P-053, Section 6): peoples of every palette who
 * part, die out and take over each other's places, asking for names of every type.
 */
import { rng } from '@nickelm/wanderglobe/core';
import type { ConceptId, LanguageId, Name, NameType, PaletteId } from '../../src/naming';
import { Naming } from '../../src/naming/service';

const PALETTES: readonly PaletteId[] = [
  'norse', 'english', 'celtic', 'finnish', 'slavic', 'baltic', 'mediterranean', 'anatolian', 'steppe', 'open', 'clipped',
]; // prettier-ignore
const FACTS: readonly ConceptId[] = [
  'ford', 'river', 'hill', 'marsh', 'harbor', 'sea', 'forest', 'oak', 'pine', 'stone', 'granite', 'old',
  'cold', 'high', 'windy', 'misty', 'wolf', 'bear', 'heron', 'seal', 'iron', 'salt', 'pass', 'valley',
  'meadow', 'barley', 'black', 'white', 'red', 'deep', 'bridge', 'lake', 'island', 'shrine', 'market',
]; // prettier-ignore
const TYPES: readonly (readonly [NameType, number])[] = [
  ['person', 45], ['settlement', 30], ['river', 3], ['lake', 1], ['mountain', 2], ['wood', 1], ['land', 1],
  ['dynasty', 3], ['realm', 2], ['faith', 0.5], ['god', 0.5], ['shard', 0.2], ['faction', 0.5],
  ['monument', 1], ['ruin', 1], ['people', 0.3], ['war', 4], ['battle', 3], ['plague', 0.5], ['age', 0.2],
]; // prettier-ignore

/** About `count` names over `years` years. `step` is how often the caller lets the laws act. */
export function mixedHistory(seed: string, count: number, years = 1200, step = 5): Naming {
  const naming = new Naming(seed);
  const r = rng(seed, 'mixed-history');
  const living: LanguageId[] = PALETTES.map((palette, i) =>
    naming.found({
      key: `people/${i}`,
      palette,
      ring: i < 3 ? 0 : i < 6 ? 1 : i < 9 ? 2 : 3,
      year: 0,
    }),
  );
  const places: Name[] = [];
  const persons = new Map<LanguageId, Name[]>();
  const total = TYPES.reduce((s, [, w]) => s + w, 0);
  const reason = { fact: 'a sample' };
  for (let i = 0; i < count; i++) {
    const year = Math.floor((i / count) * years);
    if (year % step === 0) naming.advance(year);
    if (i % Math.ceil(count / 6) === Math.floor(count / 12)) {
      const parent = r.pick(living);
      living.push(naming.split(parent, { key: `people/${living.length + 100}/${i}`, year }));
    }
    if (i === Math.floor(count * 0.7)) naming.die(living.shift()!, year);
    const language = r.pick(living);
    const own = persons.get(language) ?? [];
    let x = r.nextFloat() * total;
    const type = TYPES.find(([, w]) => (x -= w) < 0)?.[0] ?? 'person';
    const licensed = [
      r.pick(FACTS),
      r.pick(FACTS),
      r.pick(FACTS),
      r.pick(FACTS),
      r.pick(FACTS),
    ].map((id) => [id, r.range(1, 3)] as const);
    const q = { entity: `${type}/${i}`, type, language, year, reason };
    if (type === 'person') {
      const n = naming.coin({ ...q, sex: r.chance(0.5) ? 'f' : 'm' });
      own.push(n);
      persons.set(language, own);
    } else if (type === 'war' || type === 'battle' || type === 'plague') {
      const place = places.length > 0 ? r.pick(places) : null;
      if (place === null) continue;
      const template =
        type === 'war'
          ? 'the War of {0}'
          : type === 'battle'
            ? 'the Battle of {0}'
            : 'the {0} Sickness';
      naming.compose({ ...q, template, parts: [{ name: place.id }], scope: 'events' });
    } else if (type === 'settlement' && places.length > 20 && r.chance(0.25)) {
      const from = r.pick(places);
      const how = r.pick(['adopted', 'translated', 'reinterpreted', 'replaced'] as const);
      places.push(
        naming.takeover({
          ...q,
          entity: from.entity,
          from: from.id,
          how,
          licensed,
          scope: 'world',
        }),
      );
    } else {
      const founded =
        own.length > 0 && (type === 'dynasty' || (type === 'settlement' && r.chance(0.2)));
      const english = type === 'shard' || type === 'faith' || type === 'faction';
      const n = naming.coin({
        ...q,
        licensed:
          type === 'faith' || type === 'faction' || type === 'dynasty' ? undefined : licensed,
        after: founded ? r.pick(own).id : undefined,
        show: english ? 'english' : 'native',
      });
      if (type === 'settlement') places.push(n);
      if (type === 'settlement' && r.chance(0.05)) naming.freeze(n.id, year);
    }
  }
  naming.advance(years);
  return naming;
}
