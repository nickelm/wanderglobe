/**
 * The names of items (P-051). The rarity sets the pattern: a common piece is named by its state
 * and stuff ("Worn Leather Gloves"), a legendary one has a name of its own and an epithet.
 *
 * Proper names come from a `NameSource`. Where there is a history, `historyNameSource`
 * (`historyNames.ts`) gives those of its people: a rare piece is of a place of theirs, an epic one
 * was somebody's, and a legendary one is an heirloom they tell of (P-053). `phonemeNameSource`
 * stands in where there is none, as in the proving ground and the gallery. Every name is invented;
 * none is taken from a place, a language or another game.
 */
import { rng } from '@nickelm/wanderglobe/core';
import type { Rng, WorldSeed } from '@nickelm/wanderglobe/core';
import type { ItemType } from './catalog';
import { DYE_MATERIALS, TRIMS } from './materials';
import { nameWillDo } from './nameCheck';
import type { ItemMaterials, MaterialKind, Rarity, TrimId } from './types';

/** Where proper names come from. Both draw from the stream they are given and keep no state. */
export interface NameSource {
  /** A name for a person, a place or a famed item: "Orveth". */
  proper(r: Rng): string;
  /** What a famed item is called after its name: "the Lantern of Long Roads". */
  epithet(r: Rng): string;
  /** A place a piece is from; `proper` without it. */
  place?(r: Rng): string;
  /** Someone a piece belonged to; `proper` without it. */
  owner?(r: Rng): string;
  /** A famed piece in full, its name and what is told of it; `proper` and `epithet` without it. */
  famed?(r: Rng): string;
}

const words = (s: string): readonly string[] => s.split(' ');
/** The sounds a tongue chooses from: how a syllable begins, goes on and ends. */
const ONSETS = words('b br c d dr f g gr h j k l m n p r s st t th tr v w y');
const VOWELS = words('a e i o u');
/** Long vowels, one to a name at most. */
const LONG = words('ae ai ea ei ia oe au');
const MIDDLES = words('l r n m v d th ld lm nd nn rd rl rn rr rv sk ss st');
/** What joins a third syllable. */
const LIGHT = words('l r n m v d th');
/** What a name goes out on. */
const ENDINGS = words('a e an ar as ek el en er eth il in ir is om on or oth ul und wen');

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
  const vowels = some(r.fork('vowels'), VOWELS, 4);
  const long = some(r.fork('long'), LONG, 2);
  const middles = some(r.fork('middles'), MIDDLES, 7);
  const endings = some(r.fork('endings'), ENDINGS, 6);
  // How often a name has a third syllable, and how often it begins on a vowel.
  const third = r.fork('third').range(0.1, 0.4);
  const open = r.fork('open').range(0.05, 0.25);
  const say = (d: Rng): string => {
    // Consonants and vowels take turns, so a name can be said: O-r-v-eth, D-a-ld-en.
    let s = d.chance(open) ? '' : d.pick(onsets);
    s += d.chance(0.2) ? d.pick(long) : d.pick(vowels);
    s += d.pick(middles);
    if (d.chance(third)) s += d.pick(vowels) + d.pick(LIGHT);
    s += d.pick(endings);
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  return {
    proper(d) {
      let name = say(d.fork('try/0'));
      for (let i = 1; i < 12 && !nameWillDo(name); i++) name = say(d.fork(`try/${i}`));
      return name;
    },
    epithet(d) {
      const noun = d.pick(EPITHET_NOUNS);
      return d.chance(0.5)
        ? `the ${d.pick(EPITHET_ADJECTIVES)} ${noun}`
        : `the ${noun} of ${d.pick(EPITHET_OF)}`;
    },
  };
}

type Stuff = MaterialKind | 'edge' | 'any';

/** State words by wear, from new to worn out, and what they are said of. */
const STATE_WORDS: readonly { below: number; words: Partial<Record<Stuff, readonly string[]>> }[] =
  [
    { below: 0.15, words: { any: ['Plain', 'New', 'Simple'] } },
    { below: 0.45, words: { any: ['Plain', 'Used', 'Simple'], cloth: ['Homespun'] } },
    {
      below: 0.7,
      words: {
        any: ['Worn', 'Old'],
        cloth: ['Patched', 'Faded'],
        leather: ['Scuffed', 'Creased'],
        metal: ['Dented', 'Dull'],
        edge: ['Nicked', 'Dull'],
        wood: ['Nicked', 'Weathered'],
      },
    },
    {
      below: Infinity,
      words: {
        any: ['Battered'],
        cloth: ['Ragged', 'Threadbare'],
        leather: ['Cracked', 'Mended'],
        metal: ['Rusty', 'Dented'],
        edge: ['Rusty', 'Notched'],
        wood: ['Split', 'Mended'],
      },
    },
  ];

const QUALITY_WORDS: Partial<Record<Stuff, readonly string[]>> = {
  any: ['Fine', 'Sturdy', 'Trusty', 'Handsome', 'Good', 'Stout'],
  cloth: ['Soft', 'Warm', 'Close-Woven'],
  leather: ['Supple', 'Oiled'],
  metal: ['Bright', 'Well-Forged'],
  edge: ['Sharp', 'Bright', 'Well-Forged'],
  wood: ['Smooth', 'Seasoned'],
  gem: ['Clear', 'Smooth'],
};
const RARE_WORDS: Partial<Record<Stuff, readonly string[]>> = {
  any: ['Masterly', 'Noble', 'Storied', 'Proud', 'Peerless'],
  metal: ['Gleaming'],
  edge: ['Keen', 'Gleaming'],
  cloth: ['Rich', 'Wayworn'],
  leather: ['Wayworn'],
  gem: ['Shining'],
};

/** What may be said of a stuff: its own words and those of any. */
const said = (of: Partial<Record<Stuff, readonly string[]>>, stuff: Stuff): readonly string[] => [
  ...(of.any ?? []),
  ...(of[stuff] ?? []),
];

/** What a name is made from. */
export interface NamedPiece {
  type: ItemType;
  rarity: Rarity;
  materials: ItemMaterials;
  wear: number;
  trim: TrimId;
}

/** The types that cut. */
const EDGED: ReadonlySet<string> = new Set([
  'sword',
  'dagger',
  'axe',
  'greatsword',
  'greataxe',
  'spear',
]);

/** Names a piece from its own stream. */
export function itemName(r: Rng, piece: NamedPiece, names: NameSource): string {
  const noun = r.fork('noun').pick(piece.type.nouns);
  const primary = DYE_MATERIALS[piece.materials.primary ?? ''];
  const words = r.fork('words');
  const join = (...parts: string[]): string => parts.filter((p) => p).join(' ');
  const kind = primary?.kind ?? 'cloth';
  const stuff: Stuff = kind === 'metal' && EDGED.has(piece.type.id) ? 'edge' : kind;
  switch (piece.rarity) {
    case 'common': {
      const { words: state } = STATE_WORDS.find((s) => piece.wear < s.below)!;
      return join(words.pick(said(state, stuff)), primary?.stuff ?? '', noun);
    }
    case 'uncommon':
      return join(
        TRIMS[piece.trim].word || words.pick(said(QUALITY_WORDS, stuff)),
        primary?.label ?? '',
        noun,
      );
    case 'rare':
      return join(
        words.pick(said(RARE_WORDS, stuff)),
        noun,
        'of',
        names.place?.(r.fork('proper')) ?? names.proper(r.fork('proper')),
      );
    case 'epic': {
      const owner = names.owner?.(r.fork('proper')) ?? names.proper(r.fork('proper'));
      return join(
        `${owner}${owner.endsWith('s') ? '’' : '’s'}`,
        words.pick([...said(RARE_WORDS, stuff), primary?.label ?? '']),
        noun,
      );
    }
    case 'legendary':
      return (
        names.famed?.(r.fork('proper')) ??
        `${names.proper(r.fork('proper'))}, ${names.epithet(r.fork('epithet'))}`
      );
  }
}
