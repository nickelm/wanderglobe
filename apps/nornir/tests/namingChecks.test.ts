/** The naming system's checks from outside (P-053, Section 6; WP-3.5), on a small scale. */
import { describe, expect, it } from 'vitest';
import { morphemeRefusal, wordRefusal } from '../src/naming/filter';
import { LISTS } from '../src/naming/lists';
import { hits, isOneEdit, sound } from '../tools/naming/matcher';
import { mixedHistory } from '../tools/naming/mixedHistory';
import { soundOf } from '../tools/naming/sound';

describe('the independent matcher', () => {
  it('reads words by sound and by one letter', () => {
    expect(sound('Phyckk')).toBe('fik');
    expect(isOneEdit('garress', 'garres')).toBe(true);
    expect(isOneEdit('garress', 'karres')).toBe(false);
    // A listed word is caught whole, by sound, within another and one letter off.
    const long = LISTS.offensive.find((w) => w.length === 7 && sound(w).length === 7)!;
    expect(hits(long).map((h) => h.how)).toContain('whole');
    expect(hits(`ga${long}`).map((h) => h.how)).toContain('inside');
    expect(hits(`${long.slice(0, 3)}${long.slice(4)}`).map((h) => h.how)).toContain('near');
  });

  it('finds nothing among the names of a history', () => {
    const words = new Set(
      mixedHistory('matcher', 6000)
        .names.filter((n) => n.pattern !== 'compose')
        .flatMap((n) => n.native.toLowerCase().split(/[^a-z]+/))
        .filter((w) => w.length >= 3),
    );
    expect(words.size).toBeGreaterThan(3000);
    expect([...words].filter((w) => hits(w).length > 0)).toEqual([]);
  });
});

describe('the filter', () => {
  it('counts an x as one letter where it looks for near misses', () => {
    // Every long offensive word with one of its letters made an x: none may pass.
    const long = LISTS.offensive.filter((w) => sound(w).length >= 6 && !w.includes('x'));
    for (const w of long) {
      const x = `${w.slice(0, 2)}x${w.slice(3)}`;
      if (sound(x).length < 5 || !isOneEdit(sound(x), sound(w))) continue;
      expect(wordRefusal(x), x).not.toBeNull();
      expect(morphemeRefusal(x), x).toBe('offensive');
    }
  });

  it('refuses the endings of real places as words of their own, by sound', () => {
    for (const e of LISTS.endings) if (e.length >= 3) expect(wordRefusal(e), e).not.toBeNull();
    expect(wordRefusal('dall')).not.toBeNull();
  });
});

it('a reader can tell the languages apart, and hears who is kin', () => {
  const s = soundOf('1983');
  expect(s.family).toBeGreaterThan(0.85);
  expect(s.language).toBeGreaterThan(0.7);
  expect(s.related).toBeGreaterThan(0.95);
  expect(s.rings[1]).toBeGreaterThan(s.rings[0]);
  expect(s.passes).toBeGreaterThan(0.7);
});
