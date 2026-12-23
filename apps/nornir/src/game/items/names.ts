/**
 * The names of items (P-051). The rarity sets the pattern: a common piece is named by its state
 * and stuff ("Worn Leather Gloves"), a legendary one has a name of its own and an epithet.
 *
 * Proper names come from a `NameSource`, which a culture's word lists will implement once the
 * history simulation writes them. Until then `phonemeNameSource` invents a tongue per id. The
 * engine's own name generator is not among the entries the game may import, hence a small one
 * here. Every name is invented; none is taken from a place, a language or another game.
 */
import { rng } from '@nickelm/wanderglobe/core';
import type { Rng, WorldSeed } from '@nickelm/wanderglobe/core';
import type { ItemType } from './catalog';
import { DYE_MATERIALS, TRIMS } from './materials';
import type { ItemMaterials, Rarity, TrimId } from './types';

/** Where proper names come from. Both draw from the stream they are given and keep no state. */
export interface NameSource {
  /** A name for a person, a place or a famed item: "Orveth". */
  proper(r: Rng): string;
  /** What a famed item is called after its name: "the Lantern of Long Roads". */
  epithet(r: Rng): string;
}

const ONSETS = 'b br d dr f g gl h hr j k l m n p r s sk sv t th tr v w y'.split(' ');
const VOWELS = 'a e i o u ae ei oa au ia ue'.split(' ');
const CODAS = 'n r l s k th rn st m nd ld v sh g'.split(' ');
const ENDINGS = 'a en is or eth un ael ir om ey und as'.split(' ');

const EPITHET_ADJECTIVES = [
  'Last',
  'Patient',
  'Unbowed',
  'Quiet',
  'Hollow',
  'Second',
  'Wandering',
  'Unasked',
  'Pale',
  'Faithful',
  'Smiling',
  'Longest',
];
const EPITHET_NOUNS = [
  'Lantern',
  'Promise',
  'Harvest',
  'Winter',
  'Witness',
  'Threshold',
  'Answer',
  'Shepherd',
  'Ember',
  'Tide',
  'Vigil',
  'Echo',
];
const EPITHET_OF = [
  'Long Roads',
  'Nine Bridges',
  'the Drowned Orchard',
  'the First Snow',
  'Still Water',
  'the Empty Chair',
  'the High Pastures',
  'Seven Mornings',
  'the Broken Bell',
  'Old Debts',
];

function some(r: Rng, from: readonly string[], n: number): string[] {
  const left = [...from];
  const out: string[] = [];
  while (out.length < n && left.length > 0) out.push(left.splice(r.int(left.length), 1)[0]);
  return out;
}

/** An invented tongue: a culture's own choice of sounds, from the world's seed and its id. */
export function phonemeNameSource(seed: WorldSeed, cultureId: string): NameSource {
  const r = rng(seed, 'nornir-gear').fork(`tongue/${cultureId}`);
  const onsets = some(r.fork('onsets'), ONSETS, 10);
  const vowels = some(r.fork('vowels'), VOWELS, 5);
  const codas = some(r.fork('codas'), CODAS, 6);
  const endings = some(r.fork('endings'), ENDINGS, 5);
  return {
    proper(d) {
      let s = d.pick(onsets) + d.pick(vowels) + d.pick(codas);
      if (d.chance(0.35)) s += d.pick(vowels) + d.pick(codas);
      s += d.pick(endings);
      return s.charAt(0).toUpperCase() + s.slice(1);
    },
    epithet(d) {
      const noun = d.pick(EPITHET_NOUNS);
      return d.chance(0.5)
        ? `the ${d.pick(EPITHET_ADJECTIVES)} ${noun}`
        : `the ${noun} of ${d.pick(EPITHET_OF)}`;
    },
  };
}

/** State words by wear, from new to worn out. */
const STATE_WORDS: readonly { below: number; words: readonly string[] }[] = [
  { below: 0.15, words: ['Plain', 'New', 'Simple'] },
  { below: 0.45, words: ['Plain', 'Used', 'Homespun'] },
  { below: 0.7, words: ['Worn', 'Scuffed', 'Patched'] },
  { below: Infinity, words: ['Battered', 'Ragged', 'Threadbare'] },
];
/** Words that only suit cloth and leather. */
const SOFT_WORDS: ReadonlySet<string> = new Set(['Homespun', 'Patched', 'Ragged', 'Threadbare']);

const QUALITY_WORDS = ['Sturdy', 'Fine', 'Trusty', 'Handsome', 'Stout', 'Neat', 'Good', 'Careful'];
const RARE_WORDS = ['Masterly', 'Keen', 'Noble', 'Gleaming', 'Storied', 'Wayworn', 'Proud'];

/** What a name is made from. */
export interface NamedPiece {
  type: ItemType;
  rarity: Rarity;
  materials: ItemMaterials;
  wear: number;
  trim: TrimId;
}

/** Names a piece from its own stream. */
export function itemName(r: Rng, piece: NamedPiece, names: NameSource): string {
  const noun = r.fork('noun').pick(piece.type.nouns);
  const primary = DYE_MATERIALS[piece.materials.primary ?? ''];
  const words = r.fork('words');
  const join = (...parts: string[]): string => parts.filter((p) => p).join(' ');
  switch (piece.rarity) {
    case 'common': {
      const soft = primary?.kind === 'cloth' || primary?.kind === 'leather';
      const state = STATE_WORDS.find((s) => piece.wear < s.below)!.words;
      const fit = soft ? state : state.filter((w) => !SOFT_WORDS.has(w));
      return join(words.pick(fit), primary?.stuff ?? '', noun);
    }
    case 'uncommon':
      return join(TRIMS[piece.trim].word || words.pick(QUALITY_WORDS), primary?.label ?? '', noun);
    case 'rare':
      return join(words.pick(RARE_WORDS), noun, 'of', names.proper(r.fork('proper')));
    case 'epic': {
      const owner = names.proper(r.fork('proper'));
      return join(
        `${owner}${owner.endsWith('s') ? '’' : '’s'}`,
        words.pick([...RARE_WORDS, primary?.label ?? '']),
        noun,
      );
    }
    case 'legendary':
      return `${names.proper(r.fork('proper'))}, ${names.epithet(r.fork('epithet'))}`;
  }
}
