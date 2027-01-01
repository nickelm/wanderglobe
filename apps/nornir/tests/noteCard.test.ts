/** What stands under the picture of a note that goes to the clipboard. */
import { expect, it } from 'vitest';
import { cardLines } from '../src/app/notes/card';

const note = {
  text: 'The wolves come too late',
  where: 'Freksolm Glens',
  hour: '',
  hero: 'Ylva',
  view: '?seed=1',
};

it('puts the words, the place and the link under each other, and breaks what is too long', () => {
  expect(cardLines(note, (s) => s.length, 14)).toEqual([
    'The wolves',
    'come too late',
    'Ylva ·',
    'Freksolm Glens',
    '?seed=1',
  ]);
  expect(cardLines({ ...note, text: '' }, (s) => s.length, 80)).toEqual([
    'Ylva · Freksolm Glens',
    '?seed=1',
  ]);
  expect(
    cardLines({ ...note, text: '', view: 'walk: ?seed=1983&cam=51.32' }, (s) => s.length, 12),
  ).toEqual(['Ylva ·', 'Freksolm', 'Glens', 'walk:', '?seed=1983&c', 'am=51.32']);
});
