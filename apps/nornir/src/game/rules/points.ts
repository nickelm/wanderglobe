/**
 * The points one gives out at the beginning (D-1704), as the original has them: 30, of which the first ten on
 * an attribute cost one each, the next five two and every one after that three. What was given stands over
 * what the people starts with, so a change of people keeps it.
 */
import { ATTRIBUTE_IDS } from './numbers';
import type { AttributeId, Attributes } from './numbers';

/** What was given to each attribute (points of it, not their price); none where it is left out. */
export type Given = Readonly<Partial<Record<AttributeId, number>>>;

export const POINTS = {
  /** How many there are to give. */
  free: 30,
  /** Up to how many on one attribute each costs what. */
  prices: [
    { upTo: 10, each: 1 },
    { upTo: 15, each: 2 },
    { upTo: Infinity, each: 3 },
  ],
} as const;

/** What the next point costs on an attribute that has been given `n`. */
export const priceAfter = (n: number): number => POINTS.prices.find((p) => n < p.upTo)!.each;

/** What `n` points on one attribute cost together. */
export function priceOf(n: number): number {
  let sum = 0;
  for (let i = 0; i < n; i++) sum += priceAfter(i);
  return sum;
}

/** How many of the free points are left. */
export const pointsLeft = (given: Given): number =>
  POINTS.free - Object.values(given).reduce((sum, n) => sum + priceOf(n), 0);

export function withGiven(start: Attributes, given: Given = {}): Attributes {
  const out: Record<AttributeId, number> = { ...start };
  for (const id of ATTRIBUTE_IDS) out[id] += given[id] ?? 0;
  return out;
}

/** One point more or less on an attribute; the same where that cannot be. */
export function give(given: Given, id: AttributeId, by: 1 | -1): Given {
  const n = (given[id] ?? 0) + by;
  if (n < 0 || (by > 0 && priceAfter(n - 1) > pointsLeft(given))) return given;
  const { [id]: _, ...others } = given;
  return n > 0 ? { ...others, [id]: n } : others;
}

/** Ten on each of three, which is all there is: what a class gets that grows by them. */
export const evenly = (ids: readonly AttributeId[]): Given =>
  Object.fromEntries(ids.map((id) => [id, POINTS.free / ids.length]));

/** What a stored record says was given; null where it is none, or more than there is. */
export function readGiven(raw: unknown): Given | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const out: Partial<Record<AttributeId, number>> = {};
  for (const [id, n] of Object.entries(raw)) {
    if (!ATTRIBUTE_IDS.includes(id as AttributeId)) return null;
    if (!Number.isInteger(n) || n < 0 || n > POINTS.free) return null;
    if (n > 0) out[id as AttributeId] = n as number;
  }
  return pointsLeft(out) < 0 ? null : out;
}
