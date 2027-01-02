/**
 * The hero's record (WP-3.37, P-097): what a player has made and earned, kept apart from any world, so that
 * it outlives every change of the generator, the history and the rules.
 *
 * - **Parts.** A record is a few parts, each with a version of its own (`v`). A package that gives a hero
 *   something more adds a part beside the others; one that changes a part raises its version and teaches
 *   its reader the old one. `tests/data/heroes/` keeps a file of every version there has been, and
 *   `tests/heroRecord.test.ts` fails where one no longer reads.
 * - **Facts, not results.** It says what was chosen and earned (a class, a level, a training), never what
 *   follows from it by the rules (health, damage).
 * - **Nothing is thrown away.** A part that this build does not know or cannot read is kept as it came, in
 *   `unread`, and written back in its place: an older build, or a mistake in a reader, costs nobody it.
 *
 * Reading never throws; what it left out it says in words.
 */
import { readBars } from '../bars';
import type { Bars } from '../bars';
import { BASES, CLASSES, classFor, classNamed, LEVELS, trainable } from '../classes';
import type { BaseId, ClassId, LineId } from '../classes';
import { readCharacter } from '../character/record';
import type { CharacterReadOptions, CharacterRecord } from '../character/record';
import { readGiven } from '../rules';
import type { Given } from '../rules';
import { readPack } from '../finds/pack';
import type { Pack } from '../finds/pack';
import type { Learned } from './climb';
import { readLog } from './log';
import type { LogPart } from './log';

/** The container's version: it changes only when parts are renamed or split. */
export const HERO_VERSION = 1;
/** Each part's. */
export const TRAINING_VERSION = 1;
export const BARS_VERSION = 1;
export const PLACE_VERSION = 1;
export const LEARNED_VERSION = 1;
export const NAMES_VERSION = 1;
export const POINTS_VERSION = 1;

/** The realms one may begin in, by what they are like; their names are each world's own. */
export const REALMS = ['norse', 'celtic', 'english'] as const;
export type Realm = (typeof REALMS)[number];

/** What the hero is. `base` stands beside the class, for the day there is no such class any more. */
export interface TrainingPart {
  v: 1;
  class: ClassId;
  base: BaseId;
  level: number;
  trains?: LineId;
}

/** What stands on the hero's bars, by class and by what is in hand, and the bars that are hidden. */
export interface BarsPart {
  v: 1;
  sets: Record<string, Bars>;
  hidden: number[];
}

/**
 * What the hero has learned since its level (points), and what counts once and has counted: each with the
 * seed of its world before it (`learning.ts`).
 */
export interface LearnedPart extends Learned {
  v: 1;
}

/** A settlement the hero was near: its name holds where its place does not. */
export interface Near {
  name: string;
  /** How far from its middle (m). */
  off: number;
}

/**
 * Where the hero is and when: the world by what makes it, the place by its numbers and by the nearest
 * settlement's name, and the clock. In a world made otherwise the name decides (`whereNow`).
 */
export interface PlacePart {
  v: 1;
  world: {
    params: Record<string, unknown> & { seed: string | number };
    tectonicN: number;
    globalN: number;
    generatorVersion: number;
    history?: string;
  };
  /** Planet-centered (m), the feet. */
  position: [number, number, number];
  /** Radians clockwise from north. */
  heading: number;
  near?: Near;
  /** World time (s). */
  time: number;
  weather: string;
  /** The shares of health and vigor left, 0 to 1. */
  health: number;
  vigor: number;
}

/** What stands with the hero's name: a last name and a title, each once it has one. */
export interface NamesPart {
  v: 1;
  last?: string;
  title?: string;
}

/** The points the player gave out at the beginning (D-1704); without the part all are still free. */
export interface PointsPart {
  v: 1;
  given: Given;
}

export interface HeroRecord {
  v: 1;
  id: string;
  /** When the hero was made and last kept: seconds since the Unix epoch. */
  madeAt: number;
  savedAt: number;
  /** Time spent in the world (s). */
  played: number;
  /** The realm it began in; none before it has. */
  realm?: Realm;
  character: CharacterRecord;
  training?: TrainingPart;
  points?: PointsPart;
  learned?: LearnedPart;
  pack?: Pack;
  log?: LogPart;
  names?: NamesPart;
  bars?: BarsPart;
  place?: PlacePart;
  /** The parts this build could not read, as they came. */
  unread?: Record<string, unknown>;
}

export type HeroRead =
  { ok: true; hero: HeroRecord; notes: string[] } | { ok: false; reason: string; name: string };

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const share = (x: unknown): number => (finite(x) ? Math.min(1, Math.max(0, x)) : 1);

/** A class with its base and the level kept within the levels there are. */
export const trainingOf = (of: {
  class: ClassId;
  level: number;
  trains?: LineId;
}): TrainingPart => ({
  v: TRAINING_VERSION,
  class: of.class,
  base: CLASSES[of.class].base,
  level: of.level,
  ...(of.trains ? { trains: of.trains } : {}),
});

/** A part's reader: what it holds, or null where it cannot be read. */
type Reader<T> = (raw: Record<string, unknown>, notes: string[]) => T | null;

const readTraining: Reader<TrainingPart> = (raw, notes) => {
  if (raw.v !== 1 || !finite(raw.level)) return null;
  const level = Math.min(LEVELS.most, Math.max(1, Math.round(raw.level)));
  const known = typeof raw.class === 'string' ? classNamed(raw.class) : undefined;
  if (known) {
    // Before the class is chosen there is only the base: one made before D-1657 had a class already.
    const id = classFor(known, level);
    const line = trainable(id).find((l) => l === raw.trains);
    if (raw.trains !== undefined && !line)
      notes.push('what the hero trained is no longer a line of the class');
    return trainingOf({ class: id, level, trains: line });
  }
  // The class is gone: the first of the same base takes its place.
  const base = typeof raw.base === 'string' && raw.base in BASES ? (raw.base as BaseId) : null;
  const heir = (Object.keys(CLASSES) as ClassId[]).find((id) => CLASSES[id].base === base);
  if (!heir) return null;
  notes.push(`there is no ${String(raw.class)} any more; the hero is a ${CLASSES[heir].name.one}`);
  return trainingOf({ class: heir, level });
};

const readLearned: Reader<LearnedPart> = ({ v, into, done }) =>
  v === 1 && finite(into) && Array.isArray(done)
    ? {
        v: LEARNED_VERSION,
        into: Math.max(0, into),
        done: done.filter((d): d is string => typeof d === 'string'),
      }
    : null;

const readNames: Reader<NamesPart> = ({ v, last, title }) =>
  v === 1
    ? {
        v: NAMES_VERSION,
        ...(typeof last === 'string' && last ? { last } : {}),
        ...(typeof title === 'string' && title ? { title } : {}),
      }
    : null;

const readPoints: Reader<PointsPart> = (raw) => {
  const given = raw.v === 1 ? readGiven(raw.given) : null;
  return given && { v: POINTS_VERSION, given };
};

const readBarsPart: Reader<BarsPart> = (raw) => {
  if (raw.v !== 1 || !isObject(raw.sets)) return null;
  const sets: Record<string, Bars> = {};
  for (const [id, kept] of Object.entries(raw.sets)) {
    const bars = readBars(kept);
    if (bars) sets[id] = bars;
  }
  const hidden = Array.isArray(raw.hidden) ? raw.hidden.filter(finite) : [];
  return { v: BARS_VERSION, sets, hidden };
};

const readPlace: Reader<PlacePart> = (raw) => {
  const { world: w, position: p, near } = raw;
  if (
    raw.v !== 1 ||
    !isObject(w) ||
    !isObject(w.params) ||
    (typeof w.params.seed !== 'string' && !finite(w.params.seed)) ||
    ![w.tectonicN, w.globalN, w.generatorVersion].every(finite) ||
    (w.history !== undefined && typeof w.history !== 'string') ||
    !Array.isArray(p) ||
    p.length !== 3 ||
    !p.every(finite) ||
    Math.hypot(...p) === 0 ||
    !finite(raw.heading) ||
    !finite(raw.time)
  )
    return null;
  return {
    v: PLACE_VERSION,
    world: w as unknown as PlacePart['world'],
    position: p as [number, number, number],
    heading: raw.heading,
    ...(isObject(near) && typeof near.name === 'string'
      ? { near: { name: near.name, off: finite(near.off) ? near.off : 0 } }
      : {}),
    time: raw.time,
    weather: typeof raw.weather === 'string' && raw.weather !== '' ? raw.weather : 'live',
    health: share(raw.health),
    vigor: share(raw.vigor),
  };
};

/** What the container itself holds; every other key is a part. */
const OWN = ['v', 'id', 'madeAt', 'savedAt', 'played', 'realm', 'character', 'unread'];

/** Reads a stored hero of any version, or says why it cannot; never throws. */
export function readHero(raw: unknown, character?: CharacterReadOptions): HeroRead {
  const named = (() => {
    const c = isObject(raw) && isObject(raw.character) ? raw.character.appearance : null;
    return isObject(c) && typeof c.name === 'string' ? c.name : 'A hero';
  })();
  const no = (reason: string): HeroRead => ({ ok: false, reason, name: named });
  if (!isObject(raw) || typeof raw.id !== 'string' || raw.id === '' || !finite(raw.v))
    return no('This is no hero this build knows.');
  if (raw.v > HERO_VERSION)
    return no('A newer build of the game wrote this hero; reload the page to get that build.');
  if (raw.v !== 1) return no('This hero is of a version this build does not know.');
  const notes: string[] = [];
  const looks = readCharacter(raw.character, notes, character);
  if (!looks) return no('This hero’s looks could not be read.');
  const unread: Record<string, unknown> = {};
  // What an earlier build could not read, this one may.
  const parts = { ...(isObject(raw.unread) ? raw.unread : {}), ...raw };
  const part = <T>(key: string, read: Reader<T>, what: string): T | undefined => {
    const kept = parts[key];
    if (kept === undefined) return undefined;
    const got = isObject(kept) ? read(kept, notes) : null;
    if (got) return got;
    unread[key] = kept;
    notes.push(`${what} could not be read and is kept aside`);
    return undefined;
  };
  const training = part('training', readTraining, 'the hero’s class and level');
  const points = part('points', readPoints, 'the points the hero was given');
  const learned = part('learned', readLearned, 'what the hero had learned');
  const pack = part('pack', readPack, 'what the hero carried');
  const log = part('log', readLog, 'the hero’s log book');
  const names = part('names', readNames, 'the hero’s last name and title');
  const bars = part('bars', readBarsPart, 'what stood on the bars');
  const place = part('place', readPlace, 'the hero’s place');
  const known = new Set([
    ...OWN,
    'training',
    'points',
    'learned',
    'pack',
    'log',
    'names',
    'bars',
    'place',
  ]);
  for (const [key, kept] of Object.entries(parts)) if (!known.has(key)) unread[key] = kept;
  const realm = REALMS.find((r) => r === raw.realm);
  return {
    ok: true,
    notes,
    hero: {
      v: HERO_VERSION,
      id: raw.id,
      madeAt: finite(raw.madeAt) ? raw.madeAt : 0,
      savedAt: finite(raw.savedAt) ? raw.savedAt : 0,
      played: finite(raw.played) ? Math.max(0, raw.played) : 0,
      ...(realm ? { realm } : {}),
      character: looks,
      ...(training ? { training } : {}),
      ...(points ? { points } : {}),
      ...(learned ? { learned } : {}),
      ...(pack ? { pack } : {}),
      ...(log ? { log } : {}),
      ...(names ? { names } : {}),
      ...(bars ? { bars } : {}),
      ...(place ? { place } : {}),
      ...(Object.keys(unread).length ? { unread } : {}),
    },
  };
}

/** The record as it is stored: what could not be read stands in its own place again. */
export function writeHero({ unread, ...hero }: HeroRecord): Record<string, unknown> {
  return { ...unread, ...hero };
}
