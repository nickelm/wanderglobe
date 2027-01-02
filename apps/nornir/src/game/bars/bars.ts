/**
 * The bars a player fills (WP-2.244, P-074, D-1448): three of ten places, each with one thing to do in
 * it or nothing. Plain data: what is done by a place is a short text, with whom it is for where that is
 * not the usual (`spell:heal@weakest`), so that a save, or a player who sends a friend their bars, needs
 * no more than this. No function here changes what it is given.
 */
import {
  CARES,
  CHARM_IDS,
  HEAL_IDS,
  HOLD_IDS,
  ILL_IDS,
  LINE_STYLES,
  SHOT_IDS,
  SPELLS,
  STRENGTH_IDS,
} from '../classes';
import type { Care, LineStyleId, SpellId } from '../classes';
import { ABILITY_IDS, CHARM_SLOTS, STYLE_SLOTS } from '../combat';
import type { AbilityId, CharmSlot, StyleSlot } from '../combat';

export const BARS = 3;
export const BAR_PLACES = 10;
export const PLACES = BARS * BAR_PLACES;

/**
 * Something one can do. A `slot`, a `charm`, `buffs` and `rally` choose for themselves which style or
 * spell is for now; a `style` and a `spell` are that one alone. An `item` is one piece by its own id, which
 * is put on or taken in hand.
 */
export type Deed =
  | `spell:${SpellId}`
  | `style:${LineStyleId}`
  | `slot:${StyleSlot}`
  | `charm:${CharmSlot}`
  | `care:${Care}`
  | `ability:${AbilityId}`
  | `item:${string}`
  | (typeof PLAIN_DEEDS)[number];

/**
 * Quick Cast, the other weapon, all strengthenings, the group's chant, Charge, breaking free, the next
 * foe, the attack on and off (D-1665); and how one moves by oneself (D-1512): `face`, `stick`, `follow`, and `engage`, which is the
 * first or the second by what one fights with.
 */
const PLAIN_DEEDS = [
  'quick',
  'swap',
  'buffs',
  'rally',
  'surge',
  'sprint',
  'free',
  'target',
  'attack',
  'face',
  'stick',
  'follow',
  'engage',
] as const;

export const DEEDS: ReadonlySet<string> = new Set([
  ...PLAIN_DEEDS,
  ...[
    ...Object.keys(SPELLS),
    ...CHARM_IDS,
    ...SHOT_IDS,
    ...HEAL_IDS,
    ...STRENGTH_IDS,
    ...HOLD_IDS,
    ...ILL_IDS,
    'giveHealth',
  ].map((id) => `spell:${id}`),
  ...Object.values(LINE_STYLES).flatMap((all) => all.map((s) => `style:${s.id}`)),
  ...STYLE_SLOTS.map((s) => `slot:${s}`),
  ...CHARM_SLOTS.map((s) => `charm:${s}`),
  ...CARES.map((c) => `care:${c}`),
  ...ABILITY_IDS.map((a) => `ability:${a}`),
]);
const ITEM = /^item:[\w-]{1,64}$/;
export const itemDeed = (id: string): Deed => `item:${id}`;
/** The id of the item a deed is of, null for all else. */
export const itemOf = (deed: Deed): string | null =>
  deed.startsWith('item:') ? deed.slice('item:'.length) : null;
export const isDeed = (x: unknown): x is Deed =>
  typeof x === 'string' && (DEEDS.has(x) || ITEM.test(x));

/**
 * Whom a place is for: as the thing itself would choose, the chosen friend, oneself, the group's tank,
 * whoever of the group is hurt worst, whoever's frame the mouse is over, or the main assist's target.
 */
export const WHOMS = ['usual', 'chosen', 'me', 'tank', 'weakest', 'under', 'assist'] as const;
export type Whom = (typeof WHOMS)[number];

/** What is on a place: a deed, and after an @ whom it is for, where that is not the usual. */
export type Placed = Deed | `${Deed}@${Exclude<Whom, 'usual'>}`;

export const placedFor = (deed: Deed, on: Whom): Placed =>
  on === 'usual' ? deed : `${deed}@${on}`;
export function partsOf(p: Placed): { deed: Deed; on: Whom } {
  const [deed, on = 'usual'] = p.split('@');
  return { deed: deed as Deed, on: on as Whom };
}
const isPlaced = (x: unknown): x is Placed => {
  if (typeof x !== 'string') return false;
  const [deed, on, ...more] = x.split('@');
  return (
    isDeed(deed) &&
    more.length === 0 &&
    (on === undefined || (on !== 'usual' && (WHOMS as readonly string[]).includes(on)))
  );
};

export interface Bars {
  /** What each place does, the first bar's ten first; null for nothing. */
  readonly places: readonly (Placed | null)[];
  /** What was given a place once: it does not come back by itself after the player took it off. */
  readonly seen: readonly Deed[];
}

export const NO_BARS: Bars = { places: Array.from({ length: PLACES }, () => null), seen: [] };

const inside = (at: number): boolean => Number.isInteger(at) && at >= 0 && at < PLACES;

const withPlaces = (b: Bars, set: readonly (readonly [number, Placed | null])[]): Bars => {
  const places = [...b.places];
  for (const [at, deed] of set) places[at] = deed;
  return { ...b, places };
};

/** Puts something on a place, in place of what is there. It may stand on more than one. */
export const put = (b: Bars, at: number, deed: Placed | null): Bars =>
  inside(at) ? withPlaces(b, [[at, deed]]) : b;

/** Moves what is on one place to another; what is there comes back in exchange. */
export const move = (b: Bars, from: number, to: number): Bars =>
  inside(from) && inside(to)
    ? withPlaces(b, [
        [to, b.places[from]],
        [from, b.places[to]],
      ])
    : b;

/** What one has, and the place where it stands in a new character's bars. */
export type Homes = readonly (readonly [Deed, number])[];

/**
 * Gives a place to all that never had one: its own, or the first free one. `added` says which and
 * where, null where every place is taken.
 */
export function learn(b: Bars, homes: Homes): { bars: Bars; added: [Deed, number | null][] } {
  const fresh = homes.filter(([d]) => !b.seen.includes(d));
  if (fresh.length === 0) return { bars: b, added: [] };
  const places = [...b.places];
  const added = fresh.map(([deed, home]): [Deed, number | null] => {
    const free = places[home] === null ? home : places.indexOf(null);
    if (free < 0) return [deed, null];
    places[free] = deed;
    return [deed, free];
  });
  return { bars: { places, seen: [...b.seen, ...fresh.map(([d]) => d)] }, added };
}

/** Reads bars from JSON: what is not known is left empty, and what are no bars at all are null. */
export function readBars(raw: unknown): Bars | null {
  const { places, seen } = (raw ?? {}) as { places?: unknown; seen?: unknown };
  if (!Array.isArray(places)) return null;
  return {
    places: NO_BARS.places.map((_, i) => {
      const deed: unknown = places[i];
      return isPlaced(deed) ? deed : null;
    }),
    seen: Array.isArray(seen) ? [...new Set(seen.filter(isDeed))] : [],
  };
}
