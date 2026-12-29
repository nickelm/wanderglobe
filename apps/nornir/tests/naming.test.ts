import { describe, expect, it } from 'vitest';
import {
  CONCEPT_IDS,
  createNaming,
  PALETTES_OF_RING,
  type Name,
  type PaletteId,
} from '../src/naming';
import {
  concept,
  CONCEPTS,
  HEADS,
  NEUTRAL_HEADS,
  NEUTRAL_MODIFIERS,
  type Weighted,
} from '../src/naming/concepts';
import { again, glossTemplate, ordinalWord, translateCompound } from '../src/naming/english';
import { morphemeRefusal, nativeRefusal, wordRefusal } from '../src/naming/filter';
import { applyLaw, LAWS } from '../src/naming/laws';
import { LISTS, paletteExclusions } from '../src/naming/lists';
import { ECHOES, PALETTES } from '../src/naming/palettes';
import { Naming } from '../src/naming/service';
import { syllables, tidy } from '../src/naming/sounds';
import { mixedHistory } from '../tools/naming/mixedHistory';

const ALL = PALETTES_OF_RING.flat();
const reason = { fact: 'a test' };
const history = mixedHistory('1983', 5000);
/** The words of a name's native form. */
const words = (n: Name): string[] =>
  n.native
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
const coined = history.names.filter((n) => n.pattern !== 'compose');

/** The filter's own rules once more, slowly and with nothing shared but the lists. */
function slowFold(word: string, once: boolean): string {
  const single = (w: string): string => [...w].filter((c, i) => c !== w[i - 1]).join('');
  const w = (once ? single(word) : word).replaceAll('ph', 'f').replaceAll('x', 'ks');
  const sounds = [...w]
    .map((c) => ('cq'.includes(c) ? 'k' : c === 'y' ? 'i' : c === 'w' ? 'v' : c === 'z' ? 's' : c))
    .join('');
  return once ? single(sounds) : sounds;
}
const slowWhole = (
  ['offensive', 'places', 'persons', 'myth', 'franchise', 'common'] as const
).flatMap((id) => LISTS[id].map((w) => slowFold(w, true)));
const slowInside = LISTS.offensive
  .filter((w) => w.length >= 4)
  .flatMap((w) => [w, slowFold(w, false)]);
function slowRefusal(word: string): string | null {
  const once = slowFold(word, true);
  const soft = slowFold(word, false);
  if (slowWhole.includes(once)) return once;
  return slowInside.find((w) => word.includes(w) || soft.includes(w)) ?? null;
}

describe('the languages', () => {
  it('coins the same words whatever is asked first', () => {
    const ask = (order: readonly number[]): Map<string, string> => {
      const s = createNaming('order');
      const l = s.found({ key: 'a', palette: 'celtic', ring: 1, year: 0 });
      const out = new Map<string, string>();
      for (const i of order) {
        const n = s.coin({ entity: `person/${i}`, type: 'person', language: l, year: 5, reason });
        out.set(n.entity, `${n.text} ${n.gloss}`);
      }
      return new Map([...out].sort(([a], [b]) => (a < b ? -1 : 1)));
    };
    const up = Array.from({ length: 60 }, (_, i) => i);
    expect(ask(up)).toEqual(ask([...up].reverse()));
  });

  it('does not hear one people in another: a new language changes no other', () => {
    const roots = (more: boolean): readonly string[] => {
      const s = new Naming('alone');
      if (more) s.found({ key: 'b', palette: 'open', ring: 3, year: 0 });
      return s.tongues[s.found({ key: 'a', palette: 'steppe', ring: 2, year: 0 })].free;
    };
    expect(roots(true)).toEqual(roots(false));
  });

  it('names its places the same whichever languages came before it', () => {
    const texts = (more: boolean): string[] => {
      const s = createNaming('alone');
      if (more) s.found({ key: 'b', palette: 'open', ring: 3, year: 0 });
      const l = s.found({ key: 'a', palette: 'norse', ring: 0, year: 0 });
      return Array.from({ length: 50 }, (_, i) => {
        const entity = `settlement/${i}`;
        return s.coin({ entity, type: 'settlement', language: l, year: 0, reason }).text;
      });
    };
    expect(texts(true)).toEqual(texts(false));
    const s = createNaming('keys');
    s.found({ key: 'a', palette: 'open', ring: 3, year: 0 });
    expect(() => s.found({ key: 'a', palette: 'norse', ring: 0, year: 0 })).toThrow(RangeError);
  });

  it('applies a law to every word, but for the ones it records', () => {
    let changed = 0;
    for (const palette of ALL) {
      const s = new Naming(`laws/${palette}`);
      const id = s.found({ key: 'a', palette, ring: 1, year: 0 });
      const t = s.tongues[id];
      for (let year = 100; year <= 2000; year += 50) {
        const before = [...t.free];
        const known = t.laws.length;
        s.advance(year);
        // At most one law falls in fifty years, so each step is one law's work.
        expect(t.laws.length - known).toBeLessThanOrEqual(1);
        if (t.laws.length === known) continue;
        const law = LAWS.find((l) => l.id === t.laws[known].id)!;
        const spared = new Set(t.exceptions.filter((e) => e.law === law.id).map((e) => e.concept));
        for (const c of CONCEPTS) {
          if (spared.has(c.id)) continue;
          expect(t.free[c.index]).toBe(tidy(applyLaw(law, before[c.index])));
          if (t.free[c.index] !== before[c.index]) changed++;
        }
      }
      expect(t.laws.length).toBeGreaterThanOrEqual(5);
      expect(t.exceptions.length).toBeLessThan(0.05 * CONCEPTS.length * t.laws.length);
      // Two thousand years on, words are still words and still differ.
      for (const w of t.free) expect(w).toMatch(/[aeiouY]/);
      expect(new Set(t.free).size).toBeGreaterThan(0.85 * CONCEPTS.length);
    }
    expect(changed).toBeGreaterThan(1000);
  });

  it('changes by the same laws however often it is told the year', () => {
    const run = (step: number): Naming => {
      const s = new Naming('steps');
      const a = s.found({ key: 'a', palette: 'norse', ring: 0, year: 0 });
      for (let i = 0; i < 40; i++) {
        s.coin({ entity: `settlement/${i}`, type: 'settlement', language: a, year: 0, reason });
      }
      for (let y = step; y <= 1500; y += step) s.advance(y);
      s.advance(1500);
      return s;
    };
    const fine = run(5);
    const coarse = run(100);
    expect(coarse.languages).toEqual(fine.languages);
    expect(coarse.names).toEqual(fine.names);
  });

  it('gives a daughter her mother’s words, and sisters sound closer than strangers', () => {
    const s = new Naming('kin');
    const protos = ALL.map((palette) => s.found({ key: palette, palette, ring: 1, year: 0 }));
    const daughters = protos.map((p, i) => {
      const a = s.split(p, { key: `${i}/a`, year: 50 });
      expect(s.tongues[a].free).toEqual(s.tongues[p].free);
      return [a, s.split(p, { key: `${i}/b`, year: 50 })] as const;
    });
    s.advance(900);
    const profile = (l: number): Map<string, number> => {
      const m = new Map<string, number>();
      for (const w of s.tongues[l].free) {
        const text = ` ${s.tongues[l].spell(w)} `;
        for (let i = 0; i + 3 <= text.length; i++) {
          m.set(text.slice(i, i + 3), (m.get(text.slice(i, i + 3)) ?? 0) + 1);
        }
      }
      return m;
    };
    const likeness = (a: number, b: number): number => {
      const x = profile(a);
      const y = profile(b);
      let dot = 0;
      let xx = 0;
      let yy = 0;
      for (const [k, v] of x) dot += v * (y.get(k) ?? 0);
      for (const v of x.values()) xx += v * v;
      for (const v of y.values()) yy += v * v;
      return dot / Math.sqrt(xx * yy);
    };
    daughters.forEach(([a, b], i) => {
      const kin = likeness(a, b);
      daughters.forEach(([c], j) => {
        if (i === j) return;
        expect(likeness(a, c)).toBeLessThan(kin);
        expect(s.distance(a, c)).toBeGreaterThan(s.distance(a, b));
      });
      expect(s.distance(a, b)).toBeGreaterThan(0);
      expect(s.distance(a, a)).toBe(0);
    });
  });

  it('names each language, once', () => {
    const labels = history.languages.map((l) => l.label);
    expect(new Set(labels).size).toBe(labels.length);
    for (const l of history.languages) {
      expect(nativeRefusal(l.label)).toBeNull();
      expect(l.samples.length).toBe(12);
    }
  });
});

describe('the names', () => {
  it('are the same for the same seed and calls, and others for another seed', () => {
    const again = mixedHistory('1983', 5000);
    expect(again.names).toEqual(history.names);
    expect(again.languages).toEqual(history.languages);
    const other = mixedHistory('4', 300).names.map((n) => n.text);
    const mine = new Set(history.names.map((n) => n.text));
    expect(other.filter((t) => mine.has(t)).length).toBeLessThan(0.05 * other.length);
  });

  it('all have a meaning and a provenance', () => {
    expect(history.names.length).toBeGreaterThan(4900);
    for (const n of history.names) {
      expect(n.gloss).not.toBe('');
      expect(n.translation).not.toBe('');
      expect(n.pattern).not.toBe('');
      expect(history.languages[n.language]).toBeDefined();
      expect(n.morphemes.length).toBeGreaterThan(0);
      for (const m of n.morphemes) expect(m.form).toMatch(/^[a-z]+$/);
      expect(n.forms[0]).toEqual({ year: n.year, text: expect.any(String) });
      expect(n.forms[n.forms.length - 1].text).toBe(n.text);
    }
  });

  it('can be printed and said', () => {
    for (const n of coined) {
      expect(n.text).toMatch(/^[A-Za-z' ]+$/);
      for (const w of words(n)) {
        expect(w.length).toBeLessThanOrEqual(12);
        expect(w).not.toMatch(/(.)\1\1/);
        // No more than three consonant sounds together, counting sh, ch, th, kh, gh and zh as one.
        expect(w.replace(/[scktgz]h/g, 'x')).not.toMatch(/[^aeiouy]{4}/);
      }
      expect(words(n).join('').length).toBeGreaterThanOrEqual(3);
    }
    expect(syllables('garress')).toBe(2);
  });

  it('are each in the filter’s grace, by another and slower reading of the lists', () => {
    const seen = new Set<string>();
    for (const n of coined) {
      for (const w of words(n)) {
        if (seen.has(w) || w.length < 3) continue;
        seen.add(w);
        expect(slowRefusal(w), `${n.text} (${w})`).toBeNull();
      }
    }
  });

  it('differ within their scope', () => {
    const now = new Map<string, number>();
    const replaced = new Set(history.names.map((n) => n.from?.name));
    for (const n of coined) {
      if (n.type === 'person' || replaced.has(n.id)) continue;
      now.set(n.text.toLowerCase(), (now.get(n.text.toLowerCase()) ?? 0) + 1);
    }
    expect([...now].filter(([, count]) => count > 1)).toEqual([]);
    const events = history.names.filter((n) => n.pattern === 'compose').map((n) => n.text);
    expect(new Set(events).size).toBe(events.length);
  });

  it('say only what is licensed, or what is true of anything of the kind', () => {
    const s = createNaming('truth');
    const l = s.found({ key: 'a', palette: 'slavic', ring: 1, year: 0 });
    const used = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const n = s.coin({
        entity: `mountain/${i}`,
        type: 'mountain',
        language: l,
        year: 0,
        reason,
        licensed: [['snow', 3], ['eagle', 2], ['ridge', 3]],
        scope: `range/${i}`,
      }); // prettier-ignore
      for (const m of n.morphemes) used.add(m.concept);
    }
    for (const id of used) {
      expect([
        'snow',
        'eagle',
        'ridge',
        'mountain',
        'peak',
        'high',
        'great',
        'old',
        'steep',
        'lonely',
      ]).toContain(id);
    }
  });

  it('head no faith as a faction', () => {
    const heads = (type: 'faith' | 'faction') =>
      new Set([...HEADS[type], ...NEUTRAL_HEADS[type].map(([id]) => id)]);
    const faiths = heads('faith');
    expect([...heads('faction')].filter((id) => faiths.has(id))).toEqual([]);
  });

  it('take a qualifier only if it is true', () => {
    for (const palette of ['norse', 'open', 'slavic'] as const) {
      const s = createNaming(`crowd/${palette}`);
      const l = s.found({ key: 'a', palette, ring: 1, year: 0 });
      const licensed: Weighted = [['low', 2], ['marsh', 2], ['reed', 1], ['cold', 1]]; // prettier-ignore
      const allowed = new Set<string>([
        ...licensed.map(([id]) => id),
        ...NEUTRAL_HEADS.settlement.map(([id]) => id),
        ...NEUTRAL_MODIFIERS.settlement.map(([id]) => id),
      ]);
      let qualified = 0;
      for (let i = 0; i < 400; i++) {
        const year = i < 200 ? 0 : 50;
        const n = s.coin({
          entity: `settlement/${i}`, type: 'settlement', language: l, year, reason, licensed,
        }); // prettier-ignore
        if (n.pattern.includes('qualifier')) qualified++;
        for (const { concept: id } of n.morphemes) {
          // The younger of two namesakes is the new one, and nobody calls it the old one.
          if (id === 'new') expect(year).toBe(50);
          else expect(allowed, `${n.text}: ${n.gloss}`).toContain(id);
        }
        // Nobody unrecorded founded it.
        expect(n.pattern).not.toContain('founder');
        for (const w of words(n)) expect(w.length).toBeGreaterThanOrEqual(3);
      }
      expect(qualified, palette).toBeGreaterThan(20);
      expect(new Set(s.names.map((n) => n.text)).size).toBe(400);
    }
  });

  it('tell two houses of one name apart as the younger', () => {
    const s = createNaming('houses');
    const l = s.found({ key: 'a', palette: 'norse', ring: 0, year: 0 });
    const who = s.coin({ entity: 'person/1', type: 'person', language: l, year: 1, reason });
    const houses = Array.from({ length: 12 }, (_, i) =>
      s.coin({ entity: `dynasty/${i}`, type: 'dynasty', language: l, year: 2 + i, reason, after: who.id }),
    ); // prettier-ignore
    expect(new Set(houses.map((h) => h.text)).size).toBe(12);
    expect(houses[0].translation).toBe(`the Children of ${who.text}`);
    const later = houses.filter((h) => h.pattern.includes('qualifier'));
    expect(later.length).toBeGreaterThan(0);
    for (const h of later) expect(h.translation).toMatch(/^the \w+ House of /);
  });

  it('do not say a thing twice', () => {
    for (const n of coined) {
      expect(n.translation).not.toMatch(
        /High Height|Water by the (River|Lake|Sea)|Wood by the Forest|Height of the (Hill|Mountain)|Place of (Villages|Halls|Farms)|'s$/,
      );
    }
  });

  it('are asked for in any order of years, and answered in the speech of their own', () => {
    const run = (late: boolean): Name[] => {
      const s = createNaming('late');
      return ALL.flatMap((palette) => {
        const l = s.found({ key: palette, palette, ring: 1, year: 0 });
        if (late) s.advance(900);
        const names = Array.from({ length: 30 }, (_, i) =>
          s.coin({ entity: `${palette}/${i}`, type: 'person', language: l, year: i * 20, reason }),
        );
        if (late) s.advance(1200);
        names.slice(0, 15).forEach((n, i) => s.freeze(n.id, i * 20 + 100));
        s.advance(1200);
        return names;
      });
    };
    // Languages are founded in turn, so on time each palette runs alone.
    const mine = (names: Name[]): unknown[] => names.map((n) => ({ ...n, id: 0 }));
    expect(mine(run(true))).toEqual(mine(run(false)));
  });

  it('have one form a year, the one that was given', () => {
    const s = createNaming('forms');
    const l = s.found({ key: 'a', palette: 'norse', ring: 0, year: 0 });
    for (let year = 0; year < 1500; year++) {
      s.coin({ entity: `person/${year}`, type: 'person', language: l, year, reason });
    }
    expect(s.names.filter((n) => n.forms.length > 1).length).toBeGreaterThan(100);
    for (const n of s.names) {
      expect(s.formAt(n.id, n.year)).toBe(n.forms[0].text);
      n.forms.forEach((f, i) => {
        if (i > 0) expect(f.year).toBeGreaterThan(n.forms[i - 1].year);
      });
    }
  });

  it('come from no dead language', () => {
    const s = createNaming('dead');
    const l = s.found({ key: 'a', palette: 'norse', ring: 0, year: 0 });
    const q = { type: 'settlement', language: l, reason } as const;
    const old = s.coin({ ...q, entity: 'settlement/1', year: 50 });
    s.die(l, 100);
    expect(s.coin({ ...q, entity: 'settlement/2', year: 90 }).year).toBe(90);
    const late = { ...q, entity: 'settlement/3', year: 500 };
    expect(() => s.coin(late)).toThrow(RangeError);
    expect(() => s.takeover({ ...late, from: old.id, how: 'adopted' })).toThrow(RangeError);
    expect(() => s.compose({ ...late, template: 'the War', parts: [] })).toThrow(RangeError);
    expect(() => s.split(l, { key: 'b', year: 500 })).toThrow(RangeError);
  });

  it('wear with their language until nobody says them', () => {
    const s = createNaming('wear');
    const l = s.found({ key: 'a', palette: 'mediterranean', ring: 2, year: 0 });
    const coin = (i: number): Name =>
      s.coin({ entity: `settlement/${i}`, type: 'settlement', language: l, year: 1, reason });
    const names = Array.from({ length: 80 }, (_, i) => coin(i));
    const at = names.map((n) => n.text);
    for (const n of names.slice(0, 40)) s.freeze(n.id, 2);
    s.advance(1500);
    names.slice(0, 40).forEach((n, i) => expect(n.text).toBe(at[i]));
    expect(names.slice(40).filter((n) => n.forms.length > 1).length).toBeGreaterThan(25);
    for (const n of names) {
      expect(s.formAt(n.id, 1)).toBe(n.forms[0].text);
      expect(s.formAt(n.id, 1500)).toBe(n.text);
      for (let i = 1; i < n.forms.length; i++) {
        expect(n.forms[i].year).toBeGreaterThan(n.forms[i - 1].year);
      }
    }
    const texts = names.map((n) => n.text);
    s.die(l, 1500);
    s.advance(4000);
    expect(names.map((n) => n.text)).toEqual(texts);
  });

  it('are built on other names', () => {
    const s = createNaming('after');
    const l = s.found({ key: 'a', palette: 'norse', ring: 0, year: 0 });
    const who = s.coin({
      entity: 'person/1',
      type: 'person',
      sex: 'f',
      language: l,
      year: 1,
      reason,
    });
    const hall = s.coin({
      entity: 'settlement/1', type: 'settlement', language: l, year: 2, reason, after: who.id, licensed: [['hall', 1000]],
    }); // prettier-ignore
    expect(hall.gloss).toMatch(new RegExp(`^${who.text}'s (hall|home|farm|village|town)$`));
    expect(hall.morphemes.map((m) => m.concept)).toEqual(
      expect.arrayContaining(who.morphemes.map((m) => m.concept)),
    );
    const house = s.coin({
      entity: 'dynasty/1',
      type: 'dynasty',
      language: l,
      year: 2,
      reason,
      after: who.id,
    });
    expect(house.gloss).toBe(`children of ${who.text} (${who.gloss})`);
  });

  it('lead with English where asked', () => {
    const s = createNaming('english');
    const l = s.found({ key: 'a', palette: 'baltic', ring: 1, year: 0 });
    const n = s.coin({
      entity: 'shard/1', type: 'shard', language: l, year: 0, reason, show: 'english', licensed: [['frost', 5]],
    }); // prettier-ignore
    expect(n.text).toMatch(/^the [A-Z]/);
    expect(n.text).toBe(n.translation);
    expect(n.native).toMatch(/^[A-Z][a-z]+/);
  });

  it('compose, explain themselves and count their second wars', () => {
    const s = createNaming('compose');
    const l = s.found({ key: 'a', palette: 'norse', ring: 0, year: 0 });
    const town = s.coin({
      entity: 'settlement/1', type: 'settlement', language: l, year: 0, reason, licensed: [['old', 9], ['ford', 9]],
    }); // prettier-ignore
    const war = (i: number): Name =>
      s.compose({
        entity: `war/${i}`, type: 'war', language: l, year: 10 + i, reason, template: 'the War of {0}',
        parts: [{ name: town.id }], scope: 'wars',
      }); // prettier-ignore
    const first = war(1);
    expect(first.text).toBe(`the War of ${town.text}`);
    expect(first.gloss).toMatch(/^war of .+\)$/);
    expect(first.gloss).toContain(town.text);
    expect(war(2).text).toBe(`the Second War of ${town.text}`);
    expect(war(3).gloss).toMatch(/^third war of /);
  });
});

describe('the English', () => {
  it('counts past twenty', () => {
    expect([2, 20, 21, 32, 40, 99, 101, 111].map(ordinalWord)).toEqual([
      'second', 'twentieth', 'twenty-first', 'thirty-second', 'fortieth', 'ninety-ninth', '101st', '111th',
    ]); // prettier-ignore
    expect(again('the War of the Ford')).toBe('the Second War of the Ford');
    expect(again('the Twentieth War')).toBe('the Twenty-first War');
    expect(again('second war')).toBe('third war');
  });

  it('puts each name’s meaning where it reads', () => {
    const ford = { said: 'the old ford', aside: 'Garress', name: 'Garress', means: 'the old ford' };
    const hall = {
      said: 'the red hall',
      aside: 'Rossall',
      name: 'Rossall',
      means: 'the red hall',
    };
    const gloss = (t: string): string => glossTemplate(t, [ford, hall]);
    expect(gloss('the War of {0} and {1}')).toBe(
      'war of the old ford (Garress) and the red hall (Rossall)',
    );
    expect(gloss('the Second {0} War')).toBe('second Garress war (Garress: the old ford)');
    expect(gloss('the Old {1} Road')).toBe('old Rossall road (Rossall: the red hall)');
  });

  it('runs no words together that the filter refuses', () => {
    expect(translateCompound(['sea'], 'ford', 'settlement', false)).toBe('the Sea Ford');
    expect(translateCompound(['oak'], 'farm', 'settlement', false)).toBe('Oakfarm');
    expect(translateCompound(['god'], 'light', 'faith', true)).toBe('the Light of the God');
  });

  it('shares its composed names out over the world, and refuses a broken request', () => {
    const s = createNaming('parts');
    const l = s.found({ key: 'a', palette: 'norse', ring: 0, year: 0 });
    const realm = (entity: string, template = 'the Realm of {0}', text = 'Garress'): Name =>
      s.compose({ entity, type: 'realm', language: l, year: 1, reason, template, parts: [{ text, gloss: '' }] }); // prettier-ignore
    expect(realm('realm/1').text).toBe('the Realm of Garress');
    expect(realm('realm/1').text).toBe('the Realm of Garress');
    expect(realm('realm/2').text).toBe('the Second Realm of Garress');
    expect(s.names[0].gloss).toBe('realm of garress');
    expect(() => realm('realm/3', 'the Realm of {1}')).toThrow(RangeError);
    expect(() => realm('realm/3', '{0}', '')).toThrow(RangeError);
  });
});

describe('a change of speakers', () => {
  const setup = (): { s: Naming; old: Name; to: number } => {
    const s = new Naming('takeover');
    const from = s.found({ key: 'a', palette: 'celtic', ring: 1, year: 0 });
    const to = s.found({ key: 'b', palette: 'norse', ring: 0, year: 0 });
    const old = s.coin({
      entity: 'settlement/1', type: 'settlement', language: from, year: 1, reason, licensed: [['stone', 5], ['marsh', 5]],
    }); // prettier-ignore
    return { s, old, to };
  };
  const take = (
    how: 'adopted' | 'translated' | 'reinterpreted' | 'replaced',
  ): { old: Name; now: Name; to: number } => {
    const { s, old, to } = setup();
    const now = s.takeover({
      entity: old.entity, type: 'settlement', language: to, year: 50, reason, from: old.id, how, licensed: [['hill', 3], ['oak', 3]],
    }); // prettier-ignore
    expect(now.from).toEqual({ name: old.id, how });
    expect(now.entity).toBe(old.entity);
    expect(now.language).toBe(to);
    expect(old.forms[0].text).toBe(old.text);
    return { old, now, to };
  };

  it('adopts a name with its meaning', () => {
    const { old, now } = take('adopted');
    expect(now.gloss).toBe(old.gloss);
    expect(now.morphemes).toEqual(old.morphemes);
  });
  it('translates it', () => {
    const { old, now, to } = take('translated');
    expect(new Set(now.morphemes.map((m) => m.concept))).toEqual(
      new Set(old.morphemes.map((m) => m.concept)),
    );
    expect(now.morphemes.every((m) => m.language === to)).toBe(true);
    expect(now.native).not.toBe(old.native);
  });
  it('leaves a name of its own tongue as it is, and translates a qualifier too', () => {
    const s = createNaming('crowd');
    const a = s.found({ key: 'a', palette: 'norse', ring: 0, year: 0 });
    const b = s.found({ key: 'b', palette: 'slavic', ring: 1, year: 0 });
    const licensed: Weighted = [['low', 2], ['marsh', 2], ['reed', 1]]; // prettier-ignore
    const q = { type: 'settlement', year: 0, reason, licensed } as const;
    const names = Array.from({ length: 150 }, (_, i) =>
      s.coin({ ...q, entity: `settlement/${i}`, language: a }),
    );
    let qualified = 0;
    for (const n of names) {
      const take = { ...q, entity: n.entity, from: n.id };
      const same = s.takeover({ ...take, language: a, how: 'adopted' });
      expect(same.text).toBe(n.text);
      const other = s.takeover({ ...take, from: same.id, language: b, how: 'translated' });
      if (!n.pattern.includes('qualifier') || other.from!.how !== 'translated') continue;
      qualified++;
      expect(other.morphemes.map((m) => m.concept).sort()).toEqual(
        n.morphemes.map((m) => m.concept).sort(),
      );
    }
    expect(qualified).toBeGreaterThan(5);
  });
  it('hears words of its own in it', () => {
    const { old, now, to } = take('reinterpreted');
    expect(now.gloss).not.toBe(old.gloss);
    expect(now.morphemes.every((m) => m.language === to)).toBe(true);
  });
  it('or gives another', () => {
    const { now } = take('replaced');
    const given = now.morphemes.map((m) => m.concept);
    expect(given).not.toContain('marsh');
  });
});

describe('the filter', () => {
  const variants = (w: string): string[] => [
    w,
    w.toUpperCase(),
    w[0] + w,
    w + w[w.length - 1],
    w.replace(/c(?!h)/g, 'k'),
    w.replace(/v/g, 'w'),
  ];

  it('refuses every listed word and what sounds like it', () => {
    for (const [id, list] of Object.entries(LISTS)) {
      if (id === 'endings') continue;
      for (const w of list) {
        for (const v of variants(w)) expect(nativeRefusal(v), `${id}: ${v}`).not.toBeNull();
      }
    }
    for (const w of LISTS.endings) expect(nativeRefusal(`kesto${w}`), w).not.toBeNull();
    for (const palette of ALL) {
      for (const w of paletteExclusions(palette)) expect(wordRefusal(w, palette)).not.toBeNull();
    }
  });

  it('refuses the peoples of Earth, and English words with an ending', () => {
    for (const w of ['tsez', 'evenk', 'chechen', 'pashto', 'livonian', 'ainu', 'sami'])
      expect(nativeRefusal(w), w).toBe('places');
    for (const w of ['tester', 'testing']) expect(nativeRefusal(w), w).toBe('english');
  });

  it('refuses the offensive ones inside a name, and the short ones as a morpheme', () => {
    for (const w of LISTS.offensive) {
      if (w.length >= 4) expect(nativeRefusal(`to${w}um`), w).not.toBeNull();
      expect(morphemeRefusal(w), w).not.toBeNull();
    }
  });

  it('refuses short obscenities at the head of a word, and English words as spelled', () => {
    for (const w of ['tsexok', 'huyenk', 'yebinai', 'negas', 'fakhok', 'fungay', 'gumfundix']) {
      expect(nativeRefusal(w), w).toBe('offensive');
      expect(morphemeRefusal(w.slice(0, 5)) ?? nativeRefusal(w), w).not.toBeNull();
    }
    for (const w of ['fungi', 'toxin', 'stolen', 'marching', 'issa', 'grok', 'nala', 'matola']) {
      expect(nativeRefusal(w), w).not.toBeNull();
    }
  });

  it('leaves most draws of every palette alone', () => {
    const draws = new Map<PaletteId, { all: number; refused: number }>();
    // One language may have a root that keeps running into the list; a palette may not.
    const histories = [
      history,
      ...['pass/1', 'pass/2', 'pass/3'].map((k) => mixedHistory(k, 4000)),
    ];
    for (const h of histories)
      for (const l of h.report().languages) {
        const { palette } = h.languages[l.language];
        const at = draws.get(palette) ?? { all: 0, refused: 0 };
        at.all += l.draws;
        for (const [why, n] of Object.entries(l.refused)) {
          if (!why.includes('/') && why !== 'taken' && why !== 'taboo') at.refused += n;
        }
        draws.set(palette, at);
      }
    for (const [palette, { all, refused }] of draws) {
      expect(1 - refused / all, palette).toBeGreaterThan(0.7);
    }
    expect(draws.size).toBe(11);
  });
});

describe('the palettes', () => {
  it('each say what they lean on and leave alone', () => {
    for (const p of ALL) {
      expect(PALETTES[p].note.length).toBeGreaterThan(40);
      expect(PALETTES[p].exclusions.length).toBeGreaterThan(20);
      expect(paletteExclusions(p).length).toBeGreaterThan(5);
    }
  });
  it('have echoes that are no real word', () => {
    // The four the proposal gives are its own choice (`moor` is English).
    const given = new Set(['kess', 'moor', 'gar', 'ress']);
    for (const echoes of Object.values(ECHOES)) {
      for (const w of Object.values(echoes).flatMap((x) => x.split(' ')))
        if (!given.has(w)) expect(morphemeRefusal(w), w).toBeNull();
      expect(Object.keys(echoes).length).toBeGreaterThanOrEqual(30);
    }
  });
  it('have an English word for every concept', () => {
    for (const id of CONCEPT_IDS) {
      expect(concept(id).noun).toMatch(/^[a-z]+$/);
      expect(concept(id).modifier).toMatch(/^[a-z']+$/);
    }
  });
});
