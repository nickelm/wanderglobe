/**
 * What each way of burying leaves on the ground: one table for the works that bury and the traces
 * that are left. A culture says how it buries in words (`Culture.burial`); the first row whose word
 * they hold says what form that has.
 */
import type { ProposedEdit, TraceState } from '../record/types';

interface BurialForm {
  word: string;
  /** What the place is called after the person who lies there. */
  name: string;
  /** What stands there for someone who lies elsewhere; '' where the grave itself is here. */
  sign: string;
  /** The change it asks of the ground, by the height a mound for them would have. */
  edit: (height: number, state: TraceState) => ProposedEdit;
}

const mound =
  (kerb: boolean) =>
  (height: number, state: TraceState): ProposedEdit => ({
    call: 'addMound',
    height: Math.round(height),
    radius: Math.round(height * 2.4),
    state,
    kerb,
  });
const monument =
  (form: string, share: number, least: number, most: number, wide: number) =>
  (height: number, state: TraceState): ProposedEdit => {
    const h = Math.round(Math.max(least, Math.min(most, height * share)));
    return {
      call: 'addMonument',
      form,
      height: h,
      radius: Math.round(Math.max(2, h * wide)),
      state,
    };
  };
const cave = (height: number): ProposedEdit => ({
  call: 'addUnderground',
  form: 'cave',
  depth: Math.round(6 + height),
  radius: 3,
});

const BURIALS: readonly BurialForm[] = [
  { word: 'mound', name: 'the Mound of {0}', sign: '', edit: mound(false) },
  { word: 'chamber', name: 'the Tomb of {0}', sign: '', edit: mound(true) },
  { word: 'cairn', name: 'the Cairn of {0}', sign: '', edit: monument('cairn', 0.4, 2, 5, 0.8) },
  { word: 'grove', name: 'the Grove of {0}', sign: '', edit: monument('grove', 0.3, 3, 4, 6) },
  { word: 'gallery', name: 'the Gallery of {0}', sign: '', edit: cave },
  { word: 'cave', name: 'the Cave of {0}', sign: '', edit: cave },
  {
    word: 'boulder',
    name: 'the Boulder of {0}',
    sign: '',
    edit: monument('boulder', 0.4, 2, 6, 0.6),
  },
  { word: 'platform', name: 'the Posts of {0}', sign: '', edit: monument('posts', 0.4, 3, 5, 0.8) },
  {
    word: 'sea',
    name: 'the Shore Stone of {0}',
    sign: 'A stone on the shore',
    edit: monument('stele', 0.3, 2, 4, 0.5),
  },
];
/** Ashes, the peat, and any way the table does not know: a stone for them, wherever they lie. */
const STONE: BurialForm = {
  word: '',
  name: 'the Stone of {0}',
  sign: 'A stone',
  edit: monument('stele', 0.3, 2, 4, 0.5),
};

/** The form of a burial, from the words for it or a sentence with them. */
export const burialForm = (words: string): BurialForm =>
  BURIALS.find((b) => words.includes(b.word)) ?? STONE;
