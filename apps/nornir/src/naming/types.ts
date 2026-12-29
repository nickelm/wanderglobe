/**
 * The naming system's contract (P-053), as far as the historian's first version needs it.
 *
 * Every name has provenance: a language, a year, a meaning, the entity it names and the reason it
 * was given. Text is printable ASCII (D-985). A `text` that takes an article carries it in lower
 * case ("the Ashen Ford"); names of peoples come without one ("Kessari", said "the Kessari").
 */
import type { ConceptId } from './conceptIds';

export type { ConceptId } from './conceptIds';
export type LanguageId = number;
export type NameId = number;

/** Traditions a proto-language takes its sound from (P-053, Section 2). */
export type PaletteId =
  | 'norse'
  | 'finnish'
  | 'celtic'
  | 'english'
  | 'slavic'
  | 'baltic'
  | 'mediterranean'
  | 'anatolian'
  | 'steppe'
  | 'open'
  | 'clipped';

/** The rings of strangeness each palette may stand in (D-981). */
export const PALETTES_OF_RING: readonly (readonly PaletteId[])[] = [
  ['norse', 'celtic', 'english'],
  ['finnish', 'slavic', 'baltic'],
  ['mediterranean', 'anatolian', 'steppe'],
  ['open', 'clipped'],
];

export type NameType =
  | 'settlement'
  | 'river'
  | 'lake'
  | 'sea'
  | 'mountain'
  | 'land'
  | 'wood'
  | 'cave'
  | 'people'
  | 'person'
  | 'dynasty'
  | 'realm'
  | 'faith'
  | 'god'
  | 'shard'
  | 'faction'
  | 'war'
  | 'battle'
  | 'plague'
  | 'monument'
  | 'ruin'
  | 'age'
  /** A hybrid school of magic, and a famed piece of gear. */
  | 'magic'
  | 'heirloom';

/** Why a name was given: an event of the record, or a fact of the land or the person. */
export type NameReason = { event: number } | { fact: string };

export interface CoinRequest {
  /** The entity named: `settlement/412`. The draws depend on it, so it must be unique. */
  entity: string;
  type: NameType;
  language: LanguageId;
  year: number;
  reason: NameReason;
  /**
   * Concepts that are true of the entity now, with weights: the name draws on these and no
   * others, so its gloss is true (P-053, Section 3). The system knows which can be heads.
   */
  licensed?: readonly (readonly [concept: ConceptId, weight: number])[];
  /** A name the new one is built on: a founder's, a people's. "Hreska's hall". */
  after?: NameId;
  sex?: 'f' | 'm';
  /** Names in one scope differ. By default the whole world. Persons are not kept unique. */
  scope?: string;
  /** Lead with the native form (default) or with the English one ("the Ashen Ford"). */
  show?: 'native' | 'english';
}

/** A slot of a composed name: a name already given, a concept, or a word with its own gloss. */
export type NamePart =
  | { name: NameId }
  | { concept: ConceptId; as?: 'noun' | 'modifier' | 'plural' }
  | { text: string; gloss: string };

/** An English name made of parts: "the War of {0}", "the Kingdom of {0}". */
export interface ComposeRequest {
  entity: string;
  type: NameType;
  language: LanguageId;
  year: number;
  reason: NameReason;
  template: string;
  parts: readonly NamePart[];
  scope?: string;
}

/** What new speakers do with a name they find (D-989). */
export type Takeover = 'adopted' | 'translated' | 'reinterpreted' | 'replaced';

export interface TakeoverRequest extends CoinRequest {
  /** The name found. */
  from: NameId;
  how: Takeover;
}

export interface Morpheme {
  concept: ConceptId;
  /** The root as the language had it when the name was given. */
  form: string;
  /** The language the root was coined in; another than the name's when it is a loan. */
  language: LanguageId;
}

export interface Name {
  id: NameId;
  entity: string;
  type: NameType;
  /** What the game shows today: "Garress", "the Ashen Ford". */
  text: string;
  /** The form in the language, as worn today: "Askress". For a composed name, its text. */
  native: string;
  /** What it means, always filled: "old + ford", or for a composed name its parts' meanings. */
  gloss: string;
  /** The gloss as English: "the Old Ford". */
  translation: string;
  language: LanguageId;
  year: number;
  morphemes: readonly Morpheme[];
  reason: NameReason;
  /** The pattern that made it: `quality+head`, `founder+head`, `compose`. */
  pattern: string;
  from?: { name: NameId; how: Takeover | 'worn' | 'taboo' };
  /** Which draw passed the filters, 0 for the first. */
  attempt: number;
  /** Forms over time, oldest first: a living name wears down with its language. */
  forms: readonly { year: number; text: string }[];
}

export interface SoundLaw {
  year: number;
  /** "k becomes ch before e and i". */
  text: string;
}

export interface Language {
  id: LanguageId;
  /** Its own name for itself, a `people` name's root form. */
  label: string;
  palette: PaletteId;
  ring: number;
  parent: LanguageId | -1;
  /** The proto-language at the root of its family. */
  family: LanguageId;
  born: number;
  /** The year its last speakers were gone; −1 while it lives. */
  died: number;
  laws: readonly SoundLaw[];
  /** A few sample words for the viewer: concept → today's form. */
  samples: readonly (readonly [concept: ConceptId, form: string])[];
}

/** A language's words as they changed, for whoever would follow one (P-053, Section 6). */
export interface Lexicon {
  language: LanguageId;
  /** Every concept's word with the year of each form, the first with the language's own birth. */
  words: readonly {
    concept: ConceptId;
    /** `anew` where speakers took another word, since a law had made the old one ugly. */
    forms: readonly { year: number; text: string; anew?: true }[];
  }[];
  /** Today's suffixes, by what they make: a place, a water, a people, a woman's name. */
  suffixes: Readonly<Record<string, readonly string[]>>;
  /** Whether a compound says its modifier first: "Oldford", or "Ford Old". */
  modifierFirst: boolean;
  /** What the palette leans on and what it leaves out, in a sentence each. */
  note: string;
  exclusions: string;
  /** Draws asked for, and how many each list or rule refused. */
  draws: number;
  refused: Readonly<Record<string, number>>;
}

export interface NamingReport {
  /** Per language: draws asked for and draws the filters refused, by list. */
  languages: readonly {
    language: LanguageId;
    draws: number;
    refused: Readonly<Record<string, number>>;
  }[];
}

/** One history's names. All randomness from `rng(seed, "naming")`, forked per language and entity. */
export interface NamingService {
  readonly names: readonly Name[];
  readonly languages: readonly Language[];
  /** A proto-language. `key` seeds it. */
  found(o: { key: string; palette: PaletteId; ring: number; year: number }): LanguageId;
  /** A daughter: she has the parent's words and laws so far, then changes by laws of her own. */
  split(parent: LanguageId, o: { key: string; year: number }): LanguageId;
  /** Lets the sound laws dated up to `year` act on every living language and its living names. */
  advance(year: number): void;
  /** The last speakers are gone: no more laws, no more new names. */
  die(language: LanguageId, year: number): void;
  coin(request: CoinRequest): Name;
  compose(request: ComposeRequest): Name;
  /** The entity's new name after a change of speakers; the old one keeps its id and forms. */
  takeover(request: TakeoverRequest): Name;
  /** Stops a name's wear: the place was left, and nobody says the name any more. */
  freeze(name: NameId, year: number): void;
  /** A name as it was said in a year. */
  formAt(name: NameId, year: number): string;
  /** 0 for one language, near 1 for strangers. */
  distance(a: LanguageId, b: LanguageId): number;
  report(): NamingReport;
  lexicon(language: LanguageId): Lexicon;
}
