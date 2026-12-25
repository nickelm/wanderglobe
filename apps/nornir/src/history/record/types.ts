/**
 * The history record: what a run of the historian leaves behind. Plain data, so it survives
 * structured cloning, and the same for the same snapshot and seed, byte for byte.
 *
 * Years count from the sundering of the god (year 0). Entities are numbered per kind and refer to
 * each other by those numbers; a reference that may be of any kind is an `EntityRef`. Sentences
 * hold references in braces, "{realm/3} took {settlement/12}", which `chronicle/prose.ts` turns
 * into the names of the time and the viewer into links.
 *
 * What someone did is an **event**. Every event says who, where and when; it lists its causes,
 * each an earlier event or a fact of the land; and it lists what it changed. Nothing else in the
 * record changes without one.
 */
import type { Language, Name, NameId } from '../../naming/types';
import type { PlaceKind } from '../snapshot/format';

export const RECORD_FORMAT = 'nornir-history';
export const RECORD_VERSION = 2;

export type EntityKind =
  | 'region'
  | 'settlement'
  | 'culture'
  | 'faith'
  | 'shard'
  | 'realm'
  | 'dynasty'
  | 'person'
  | 'war'
  | 'treaty'
  | 'event'
  | 'trace'
  | 'faction'
  | 'tribe'
  | 'deed'
  | 'feature'
  | 'cave';
export type EntityRef = `${EntityKind}/${number}`;

export type EventKind =
  // the world and the land
  | 'sundering'
  | 'shard-fall'
  | 'eruption'
  | 'cold-years'
  | 'drought'
  | 'famine'
  | 'plague'
  | 'corruption'
  // peoples and places
  | 'people-arises'
  | 'migration'
  | 'people-divides'
  | 'culture-fades'
  | 'settlement-founded'
  | 'settlement-grows'
  | 'settlement-declines'
  | 'settlement-abandoned'
  | 'settlement-sacked'
  | 'settlement-refounded'
  | 'hall-deepened'
  | 'cave-used'
  | 'cave-left'
  // realms
  | 'realm-founded'
  | 'realm-joins'
  | 'realm-secedes'
  | 'realm-falls'
  | 'crown-taken'
  | 'empire-proclaimed'
  | 'capital-moved'
  | 'accession'
  | 'death'
  | 'dynasty-ends'
  | 'usurpation'
  | 'marriage'
  | 'alliance'
  | 'alliance-ends'
  | 'trade'
  | 'trade-ends' // not emitted: a war ends a trade, and its `war-begins` says so
  | 'submission'
  // war
  | 'war-begins'
  | 'battle'
  | 'siege'
  | 'conquest'
  | 'war-ends'
  | 'revolt'
  // faith and culture
  | 'faith-founded'
  | 'conversion'
  | 'schism'
  | 'cult'
  | 'school-founded'
  | 'craft'
  | 'monument'
  | 'road-built'
  // unnamed adventurers
  | 'deed'
  | 'faction-formed'
  | 'faction-pact'
  | 'tribe-named';

/** A cause: an earlier event, or a fact that no one did. `how` completes "because …". */
export type Cause = { event: number; how: string } | { fact: string };

export interface Effect {
  /** What happened to it: 'founded', 'ended', 'died', 'lost', 'gained', 'ruined', 'changed'. */
  what: 'founded' | 'ended' | 'died' | 'lost' | 'gained' | 'ruined' | 'changed';
  ref: EntityRef;
  /** People, regions or a level, as the text says. */
  amount?: number;
  text?: string;
  /** The year it came about, where that is later than the event: a plague on its way. */
  year?: number;
}

/**
 * Who took part, and as what: 'attacker', 'victor', 'ruler', 'founder', 'slain' by arms, 'dead' of a
 * sickness, 'place'.
 */
export interface Participant {
  role: string;
  ref: EntityRef;
}

export interface HistoryEvent {
  id: number;
  year: number;
  kind: EventKind;
  /** Where: a region, −1 for the whole world. */
  region: number;
  settlement?: number;
  who: Participant[];
  because: Cause[];
  effects: Effect[];
  /** Later events that name this one among their causes. */
  led: number[];
  /** How much it matters to the world, 0..1: a sort key for summaries. */
  weight: number;
  war?: number;
  /** A name of its own: a battle, a plague. */
  name?: NameId;
  /** One sentence, with references in braces, no final period. */
  text: string;
}

export const ASPECTS = ['fire', 'ice', 'deep', 'storm', 'stone', 'bloom', 'sand'] as const;
export type Aspect = (typeof ASPECTS)[number];

export interface Shard {
  id: number;
  name: NameId;
  aspect: Aspect;
  region: number;
  dir: [number, number, number];
  /** Why it lies here: the terrain that drew it. */
  because: string;
  fell: number;
  /** Realm that keeps it over time, −1 for none. */
  keepers: { year: number; realm: number; event: number }[];
  events: number[];
}

export const PEOPLES = ['människor', 'dvärgar', 'alver', 'vättar', 'trolls'] as const;
export type PeopleKind = (typeof PEOPLES)[number];

/** Trait axes, −1..1: zealous, insular, martial, trading, pious, open to new things. */
export interface Traits {
  zeal: number;
  insularity: number;
  martial: number;
  trade: number;
  piety: number;
  openness: number;
}

/** The crafts a people may learn, the simplest first. */
export const CRAFTS = [
  'watermills',
  'masonry arches',
  'deep mining',
  'ocean ships',
  'black powder',
] as const;
export type Craft = (typeof CRAFTS)[number];

export interface Culture {
  id: number;
  name: NameId;
  people: PeopleKind;
  language: number;
  /** The culture it divided from, −1 for a founding people. */
  parent: number;
  born: number;
  /** The year it was gone, −1 while it lives. */
  died: number;
  homeland: number;
  /** Ring of strangeness of its homeland (D-981). */
  ring: number;
  traits: Traits;
  /** Traits when it was born, to see the drift. */
  traitsAtBirth: Traits;
  /** What they hold highest, in words. */
  values: string[];
  /** The stone they build in, by `ROCKS`' name, and why. */
  stone: string;
  stoneBecause: string;
  motifs: string[];
  /** How they bury their dead and raise their halls: one phrase each. */
  burial: string;
  building: string;
  school: { shard: number; because: string } | null;
  /** What it has learned to make (D-209), each with its year and event; a daughter keeps her parent's. */
  crafts: { craft: Craft; year: number; event: number }[];
  bornEvent: number;
}

export type Stance = 'worship' | 'ward' | 'shun';

export interface Faith {
  id: number;
  name: NameId;
  /** The shard it is about, −1 for a faith of the land. */
  shard: number;
  stance: Stance;
  founder: number;
  holySite: number;
  parent: number;
  born: number;
  died: number;
  tenets: string[];
  bornEvent: number;
}

export type SettlementState = 'thriving' | 'declining' | 'ruined';
export type SettlementSize = 'hamlet' | 'village' | 'town' | 'city';

export interface Settlement {
  id: number;
  /** Its names over time; the last is today's. */
  names: { year: number; name: NameId }[];
  /** The place it stands on: an index into the snapshot's `places`, and what is good about it. */
  place: number;
  kind: PlaceKind;
  region: number;
  dir: [number, number, number];
  founded: number;
  culture: number;
  /** Changes of state, each with its event. */
  states: { year: number; state: SettlementState; event: number }[];
  /** People over time, sampled where they change. */
  people: { year: number; people: number }[];
  peak: number;
  events: number[];
  /** Whether people live inside the ground there: in halls in a mountain, under a bank, in a cave. */
  under: boolean;
  /** The snapshot's cave it began in, −1 for none. */
  cave: number;
  /** Its levels under the ground, as they are today or were left, and how deep the lowest lies (m); 0 above ground. */
  levels: number;
  depth: number;
  /** When each level was reached, the first with its founding; empty above ground. */
  digs: { year: number; levels: number }[];
  /**
   * People who live over it today, of the settlement's people: the gate village of a hall, the yard of
   * a dwelling; 0 for a settlement above ground, which has no other, and for a ruin.
   */
  above: number;
}

/** What people, or something else, had a cave for. */
export type CaveUse = 'home' | 'shrine' | 'refuge' | 'burial' | 'lair';

/** A cave that someone has used, by the snapshot's number, with its names and all its uses in order. */
export interface CaveHistory {
  /** Index into the snapshot's caves. */
  cave: number;
  region: number;
  dir: [number, number, number];
  names: { year: number; name: NameId }[];
  uses: {
    use: CaveUse;
    from: number;
    /** −1 while it lasts. */
    to: number;
    /** The event that began it, and the one that ended it, −1 while it lasts. */
    event: number;
    end: number;
    /** Whose it is: a settlement, a faith, a people; none for a beast's. */
    by?: EntityRef;
    /** What lives there, for a lair. */
    being?: string;
  }[];
}

export type Government = 'chiefdom' | 'kingdom' | 'league' | 'theocracy' | 'empire';

export interface Realm {
  id: number;
  names: { year: number; name: NameId }[];
  culture: number;
  faith: number;
  government: Government;
  born: number;
  /** The year it ended, −1 while it stands. */
  died: number;
  bornEvent: number;
  endEvent: number;
  capitals: { year: number; settlement: number }[];
  rulers: { person: number; from: number; to: number }[];
  dynasties: number[];
  /** Realm it pays homage to, over time; −1 for none. */
  overlords: { year: number; realm: number }[];
  /** Every `SAMPLE_YEARS`: what it held and how it stood. */
  samples: { year: number; regions: number; people: number; stress: number; cohesion: number }[];
  peakRegions: number;
  color: number;
}

export interface Dynasty {
  id: number;
  name: NameId;
  founder: number;
  realms: number[];
  born: number;
  /** When the last of it died (`dynasty-ends`), or when it last ruled if its realms are gone. */
  died: number;
}

export interface Person {
  id: number;
  name: NameId;
  sex: 'f' | 'm';
  culture: number;
  born: number;
  /** −1 while they live. */
  died: number;
  deathEvent: number;
  /** What they died of: 'of age', 'of a fever', 'slain in battle'; empty where nobody wrote it down. */
  death: string;
  dynasty: number;
  parents: number[];
  spouse: number;
  roles: { role: string; ref: EntityRef; from: number; to: number }[];
  /** An earned epithet and the event that earned it. */
  epithet?: { text: string; event: number };
}

export type WarKind = 'conquest' | 'border' | 'wealth' | 'succession' | 'holy' | 'shard' | 'revolt';

export interface War {
  id: number;
  name: NameId;
  kind: WarKind;
  start: number;
  /** −1 while it is fought. */
  end: number;
  attackers: number[];
  defenders: number[];
  /** What it was fought over. */
  goal: number;
  events: number[];
  outcome: string;
  dead: number;
}

export type TreatyKind = 'alliance' | 'trade' | 'homage' | 'peace';

export interface Treaty {
  id: number;
  kind: TreatyKind;
  parties: [number, number];
  start: number;
  end: number;
  startEvent: number;
  endEvent: number;
  goods?: [string, string];
}

export type TraceKind =
  | 'ruin'
  | 'battlefield'
  | 'tomb'
  | 'road'
  | 'monument'
  | 'scar'
  // under the ground (D-115)
  | 'mine'
  | 'crypt'
  | 'hall'
  | 'dwelling'
  | 'cave'
  | 'cistern';
export type TraceState = 'standing' | 'weathered' | 'broken' | 'overgrown' | 'buried';

/**
 * A change to the ground the record asks for: arguments of the edit writer P-047 plans
 * (`addRuin`, `addRoad`, `addMonument`, and a mound and a scar in the same manner). A proposal
 * only: nothing applies it.
 */
export type ProposedEdit =
  | { call: 'addRuin'; radius: number; walls: number; state: TraceState }
  | {
      call: 'addRoad';
      class: 'road' | 'track';
      /** The two settlements it joins. */
      ends: [number, number];
      /**
       * Waypoints from town to town for the engine's aligner, xyz interleaved: the stretches to
       * lay, and those where a road runs already, which an earlier trace asks for and which
       * ask nothing of the ground.
       */
      legs: number[][];
      kept: number[][];
      width: number;
      state: TraceState;
    }
  | { call: 'addMonument'; form: string; height: number; radius: number; state: TraceState }
  /** `kerb`: a ring of stones round its foot, for a mound with a chamber in it. */
  | { call: 'addMound'; height: number; radius: number; state: TraceState; kerb: boolean }
  | { call: 'addScar'; aspect: Aspect; radius: number; depth: number }
  | { call: 'addMine'; depth: number; radius: number }
  | {
      call: 'addUnderground';
      form: 'crypt' | 'hall' | 'dwelling' | 'cistern' | 'cave';
      depth: number;
      radius: number;
      /** Floors one over the other, for halls and dwellings. */
      levels?: number;
      /** The snapshot's cave it opens into. */
      cave?: number;
    };

export interface Trace {
  id: number;
  kind: TraceKind;
  name: NameId;
  region: number;
  /** Where, a unit direction. */
  dir: [number, number, number];
  /** When it was made and when it was left; −1 where it is still kept. */
  made: number;
  left: number;
  /** Years since it was left, or made if it is kept. */
  age: number;
  culture: number;
  realm: number;
  person: number;
  settlement: number;
  /** The event that left it, and the one that made it if that is another. */
  cause: number;
  origin: number;
  stone: string;
  state: TraceState;
  edit: ProposedEdit;
  text: string;
}

/** A deed by adventurers nobody named, for heroes to claim (P-027, Section 2). */
export interface Deed {
  id: number;
  event: number;
  year: number;
  region: number;
  /** The realm that remembers it and today's faction there; −1 for none. */
  realm: number;
  faction: number;
  /** Levels the deed was fit for, and how many it took. */
  levels: [number, number];
  company: number;
  /** How many of them did not come back; 0 for a deed that went well. */
  fallen: number;
  /** Empty until heroes claim it. */
  claimants: string[];
  what: string;
}

export interface Faction {
  id: number;
  name: NameId;
  /** Patron shard (D-218). */
  shard: number;
  /** Shards held beside the patron's. */
  shards: number[];
  realms: number[];
  regions: number[];
  capital: number;
  culture: number;
  faith: number;
  people: number;
  share: number;
  /** Weight of each shard's school over its lands, summing to 1 (D-204). */
  schools: { shard: number; weight: number }[];
  attitudes: {
    faction: number;
    score: number;
    /** Allied factions are sworn to each other, by the event the reason rests on (D-1128). */
    stance: 'hostile' | 'wary' | 'friendly' | 'allied';
    because: string;
    /** The event the reason rests on, where it is one. */
    event?: number;
  }[];
  text: string;
}

/** People no realm rules today: outside the factions, with a home and a past (D-1015). */
export interface Tribe {
  id: number;
  name: NameId;
  kind: PeopleKind;
  culture: number;
  faith: number;
  /** The region they are told from, and all they live in. */
  home: number;
  regions: number[];
  people: number;
  /** How they came to live without a lord. */
  origin: Cause[];
  event: number;
  /** How they meet each faction beside them; `event` is what they remember it for. */
  stances: {
    faction: number;
    stance: 'hostile' | 'wary' | 'friendly';
    because: string;
    event?: number;
  }[];
  text: string;
}

/** Changes of one value per region, by year: the value holds until the next change. */
export interface ChangeLog {
  year: Int16Array;
  region: Int16Array;
  value: Int16Array;
  /** The event that made each change. */
  event: Int32Array;
}

export interface RegionHistory {
  /** Realm, culture and faith per region, −1 for none; every region starts at −1. */
  owner: ChangeLog;
  culture: ChangeLog;
  faith: ChangeLog;
  /** Years of the samples below, then regions × samples, sample by sample. */
  sampleYears: Int16Array;
  /** People. */
  people: Uint32Array;
  /** Those of them who live under the ground: in halls, in dwellings, and in the single rooms round them. */
  under: Uint32Array;
  /** The largest minority of each region today, a culture, −1 for none, and its share of the people, 0..255. */
  minority: Int16Array;
  minorityShare: Uint8Array;
  /** Corruption by the nearest shard, 0..255. */
  corruption: Uint8Array;
  /** People the land can carry in its best state without works, per region. */
  capacity: Float32Array;
}

export interface FeatureNames {
  /** Index into the snapshot's features. */
  feature: number;
  names: { year: number; name: NameId }[];
}

export interface Age {
  name: NameId;
  from: number;
  to: number;
  text: string;
}

export interface HistoryRecord {
  format: typeof RECORD_FORMAT;
  version: typeof RECORD_VERSION;
  seed: string;
  /** Digest of the snapshot it was run on. */
  snapshot: string;
  startYear: number;
  endYear: number;
  god: NameId;
  names: Name[];
  languages: Language[];
  events: HistoryEvent[];
  shards: Shard[];
  cultures: Culture[];
  faiths: Faith[];
  settlements: Settlement[];
  realms: Realm[];
  dynasties: Dynasty[];
  persons: Person[];
  wars: War[];
  treaties: Treaty[];
  factions: Faction[];
  tribes: Tribe[];
  traces: Trace[];
  deeds: Deed[];
  features: FeatureNames[];
  caves: CaveHistory[];
  ages: Age[];
  regions: RegionHistory;
}

/** What `simulateHistory` takes beside the snapshot. */
export interface HistoryOptions {
  /** Seeds the history; the world's own seed by default. */
  seed?: string | number;
  /** The present year, 3000 by default; at least 1500 for the land to fill. */
  years?: number;
  /** Called now and then with 0..1. */
  onProgress?: (fraction: number, year: number) => void;
}
