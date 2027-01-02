/**
 * What a hero carries besides what it wears (WP-3.39), as its record keeps it: gear, goods by their kind,
 * and coins. Goods and gear that this build does not know stay as they came.
 */
import { ORIGIN, readEquipment, readItem, SLOTS } from '../items';
import type { Item } from '../items';

export const PACK_VERSION = 1;

export interface Pack {
  v: 1;
  items: readonly Item[];
  /** So many of each (`GOODS`). */
  goods: Readonly<Record<string, number>>;
  /** In copper. */
  coins: number;
  /** The sure finds it has had, each with the seed of its world before it. */
  had: readonly string[];
  /** How many foes have left it something: each find is rolled by its number. */
  rolls: number;
  /** Gear this build could not read. */
  aside?: readonly unknown[];
}

export const EMPTY_PACK: Pack = {
  v: PACK_VERSION,
  items: [],
  goods: {},
  coins: 0,
  had: [],
  rolls: 0,
};

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const count = (x: unknown): number =>
  typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.round(x)) : 0;
const list = (x: unknown): readonly unknown[] => (Array.isArray(x) ? x : []);

export function readPack(raw: Record<string, unknown>, notes: string[]): Pack | null {
  if (raw.v !== 1) return null;
  const items: Item[] = [];
  const aside: unknown[] = [];
  for (const kept of [...list(raw.items), ...list(raw.aside)]) {
    const { item } = readItem(kept);
    if (item) items.push(item);
    else aside.push(kept);
  }
  if (aside.length)
    notes.push(`${aside.length} things in the bag could not be read and are kept aside`);
  const goods = Object.entries(isObject(raw.goods) ? raw.goods : {})
    .map(([id, n]) => [id, count(n)] as const)
    .filter(([, n]) => n > 0);
  return {
    v: PACK_VERSION,
    items,
    goods: Object.fromEntries(goods),
    coins: count(raw.coins),
    had: list(raw.had).filter((h): h is string => typeof h === 'string'),
    rolls: count(raw.rolls),
    ...(aside.length ? { aside } : {}),
  };
}

/**
 * The bag of a hero that was dressed anew outside the world: a find it wears no more goes into the bag.
 * Starting clothes do not, for the creator has them for nothing.
 */
export function putBy(before: unknown, after: unknown, pack?: Pack): Pack | undefined {
  const worn = (raw: unknown): Item[] => {
    if (raw === null || raw === undefined) return [];
    const { items } = readEquipment(raw).equipment;
    return SLOTS.flatMap((s) => items[s] ?? []);
  };
  const now = new Set([...worn(after), ...(pack?.items ?? [])].map((i) => i.id));
  const off = worn(before).filter((i) => !now.has(i.id) && !i.seed.startsWith(`${ORIGIN}:`));
  if (!off.length) return pack;
  const { items, ...rest } = pack ?? EMPTY_PACK;
  return { ...rest, items: [...items, ...off] };
}
