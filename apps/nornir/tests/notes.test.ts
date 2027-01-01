/** The notes a player leaves (WP-3.37, P-097): kept in order, and whole in the page they go out in. */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { expect, it } from 'vitest';
import { notesIn, notesPage, NoteStore } from '../src/app/notes/notes';
import type { Note } from '../src/app/notes/notes';
import { pixels } from '../src/app/notes/picture';

const note = (k: number, over: Partial<Note> = {}): Note => ({
  v: 1,
  id: `n${k}`,
  text: `The ${k}th thing`,
  at: 1_798_800_000 + k,
  view: `walk, eye 18 m, ground 16 m: ?seed=1983&mode=fly&cam=51.3,113.8,${k},0,0,50`,
  where: 'in or near Freksolm',
  hour: '17:45',
  hero: 'Torvald · viking of level 3',
  picture: `data:image/jpeg;base64,AAA${k}`,
  ...over,
});

it('reads ten notes back with their places and pictures', async () => {
  const store = new NoteStore(new IDBFactory());
  const ten = Array.from({ length: 10 }, (_, k) => note(k));
  for (const n of [...ten].reverse()) await store.put(n);
  expect(await store.all()).toEqual(ten);
  const page = notesPage(ten, 'https://example.org/wanderglobe/');
  expect(notesIn(page)).toEqual(ten.map(({ picture: _, ...n }) => n));
  for (const n of ten) expect(page).toContain(`<img src="${n.picture}"`);
  expect(page).toContain('href="https://example.org/wanderglobe/?seed=1983&amp;mode=fly');
  await store.clear();
  expect(await store.all()).toEqual([]);
});

it('lets no text of a note out of its place in the page', () => {
  const bad = note(1, { text: '</script><script>alert("x")</script> & "so"', hero: '<b>' });
  const page = notesPage([bad], 'https://example.org/');
  expect(page.match(/<script/g)).toHaveLength(1);
  expect(page).not.toContain('<b>');
  expect(notesIn(page)[0].text).toBe(bad.text);
});

it('reads the rows of a canvas in either order of colors', () => {
  const rows = new Uint8Array(512);
  rows.set([1, 2, 3, 0], 0);
  rows.set([4, 5, 6, 0], 256);
  expect([...pixels(rows, 1, 2, 256, 'bgra8unorm')]).toEqual([3, 2, 1, 255, 6, 5, 4, 255]);
  expect([...pixels(rows, 1, 2, 256, 'rgba8unorm')]).toEqual([1, 2, 3, 255, 4, 5, 6, 255]);
});
