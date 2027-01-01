/** The hero's log book (WP-3.39): evenings, what is counted in them, and the page in words. */
import { describe, expect, it } from 'vitest';
import { altogether, LogBook, pagesOf, PAUSE, readLog } from '../src/game/hero';

const played = () => {
  let now = 1_798_830_000;
  const book = new LogBook(() => now);
  book.begin();
  const pass = (s: number, doing: 'fighting' | 'walking' | 'still', level = 1) => {
    for (let i = 0; i < s; i += 10) {
      now += 10;
      book.pass(10, doing, level);
    }
  };
  return { book, pass, later: (s: number) => void (now += s) };
};

describe('the log book', () => {
  it('counts what one did in an evening', () => {
    const { book, pass } = played();
    pass(60, 'walking');
    pass(30, 'fighting');
    book.felled('rav', { name: 'Räv', level: 1, own: 1 });
    pass(300, 'walking', 2);
    pass(60, 'still', 2);
    pass(30, 'fighting', 2);
    book.felled('kronhjort', { name: 'Kronhjort', level: 3, own: 2 });
    book.felled('rav', { name: 'Räv', level: 2, own: 2 });
    book.fell('Kronhjort');
    book.found('Foxes by the road');
    book.took(23, ['Worn Hide Cloak']);
    const [e, ...more] = book.part.evenings;
    expect(more).toEqual([]);
    expect(e).toMatchObject({
      spent: { fighting: 60, walking: 360, still: 60 },
      levels: { 1: 90, 2: 390 },
      longest: 360,
      kills: { rav: 2, kronhjort: 1 },
      hardest: { name: 'Kronhjort', level: 3, own: 2 },
      falls: ['Kronhjort'],
      coins: 23,
    });
    const [page] = pagesOf(book.part);
    const said = Object.fromEntries(page.rows.map((r) => [r.what, r.said]));
    expect(said.Felled).toBe('2 rävar, 1 kronhjort');
    expect(said.Played).toBe('8 min, 2 min at level 1, 7 min at level 2');
    expect(said['Hardest foe']).toBe('Kronhjort of level 3, at level 2');
    expect(said.Fell).toBe('before Kronhjort');
    expect(said.Coins).toBe('23 copper');
  });

  it('goes on with the same evening after a short pause and opens another after a long one', () => {
    const { book, pass, later } = played();
    pass(100, 'walking');
    const kept = book.part;
    later(600);
    book.begin(kept);
    pass(100, 'walking');
    expect(book.part.evenings).toHaveLength(1);
    expect(book.part.evenings[0].spent.walking).toBe(200);
    later(PAUSE);
    book.begin(book.part);
    expect(book.part.evenings).toHaveLength(1);
    pass(100, 'still');
    expect(book.part.evenings).toHaveLength(2);
    expect(pagesOf(book.part).map((p) => p.title)).toEqual([
      expect.stringMatching(/^The evening of \d{4}-/),
      'All 2 evenings',
    ]);
    expect(altogether(book.part.evenings)!.spent).toEqual({
      fighting: 0,
      walking: 200,
      still: 100,
    });
  });

  it('reads back as it was written', () => {
    const { book, pass } = played();
    pass(40, 'fighting');
    book.felled('rovare', { name: 'Rövare', level: 5, own: 5 });
    const { part } = book;
    expect(readLog(JSON.parse(JSON.stringify(part)) as never)).toEqual(part);
    expect(readLog({ v: 2, evenings: [] })).toBeNull();
    expect(readLog({ v: 1, evenings: [{}] })!.evenings[0].spent.still).toBe(0);
    expect(pagesOf({ v: 1, evenings: [] })).toEqual([]);
  });
});
