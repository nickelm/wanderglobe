/**
 * The spells of a region (P-030, sections 3 to 5): which adventurers cast, what there is to know, and
 * what each side's trainers teach. Made from the schools of the world's history and nothing else, so
 * the same world has the same spells.
 *
 * **Who casts** follows from the class sheets: a class whose base is `caster` (runristare, besvärjare)
 * throws bolts, one whose base is `healer` (helare) mends. The fighters and the rogues cast nothing;
 * their hamn, their shots and their poisons are not spells. A caster knows one spell of their form, the
 * one they live by, so that the users of a form's spells are its casters, one for one.
 *
 * **A spell** is a school and a form, and a number, since a school has several of each. Where two
 * schools are strong at once there are spells of both, as strong anywhere as the weaker of the two.
 *
 * **What a side teaches** is dealt over the schools by their strength over its people: `taught` spells
 * of a form, by largest remainder. Two sides under one school teach the same spells of it, the first
 * ones, and the side with more of it goes on to spells the other lacks. Beside those there are a few
 * that nobody teaches, of any school of the world: they wait to be recovered.
 */
import type { Rng } from '@nickelm/wanderglobe/core';
import { SCHOOL_TUNING } from '../../history';
import { CLASSES } from '../classes';
import { CLASSES_OF } from './numbers';
import type { Region } from './region';

export const FORMS = ['bolt', 'mend'] as const;
export type Form = (typeof FORMS)[number];

/** Index of the form a class casts, by its index; −1 for one that casts nothing. */
export const FORM_OF: readonly number[] = CLASSES_OF.map((c) => {
  const { base } = CLASSES[c];
  return base === 'caster' ? 0 : base === 'healer' ? 1 : -1;
});

export const BOOKS = {
  /** Spells of each form a side's trainers teach, and those that nobody does. */
  taught: [6, 4],
  lost: [3, 2],
} as const;

export interface Spell {
  /** `bolt.sand.1`, or `bolt.sand+storm.1` for one of two schools. */
  id: string;
  form: number;
  /** Indices into the region's schools: one, or two. */
  schools: readonly number[];
}

/** Strength of a spell's schools in a cell: the weaker of two. */
export function fieldOf(region: Region, schools: readonly number[], cell: number): number {
  let least = 1;
  for (const s of schools) least = Math.min(least, region.schools[s].strength[cell]);
  return least;
}

/** Splits `n` over weights by largest remainder; the first of equals comes first. */
export function apportion(n: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) throw new Error('population: a side under no school at all');
  const out = weights.map((w) => Math.floor((n * w) / sum));
  const rest = weights.map((w, i) => ({ i, over: (n * w) / sum - out[i] }));
  rest.sort((a, b) => b.over - a.over || a.i - b.i);
  const left = n - out.reduce((a, b) => a + b, 0);
  for (let k = 0; k < left; k++) out[rest[k].i]++;
  return out;
}

/** The spells of a region, and for each side which of them it teaches when the game begins. */
export function spellsOf(region: Region, r: Rng): { spells: Spell[]; books: boolean[][] } {
  const { schools, cells, sides } = region;
  // Every school, and every pair that is strong enough at once somewhere here.
  const kinds: number[][] = schools.map((_, i) => [i]);
  const isBoth = (pair: readonly number[], cell: number): boolean =>
    fieldOf(region, pair, cell) > SCHOOL_TUNING.hybrid;
  for (let a = 0; a < schools.length; a++)
    for (let b = a + 1; b < schools.length; b++)
      if (cells.some((_, i) => isBoth([a, b], i))) kinds.push([a, b]);

  const weights = sides.map((_, side) =>
    kinds.map((kind) =>
      cells.reduce(
        (sum, c, i) =>
          c.side === side && (kind.length === 1 || isBoth(kind, i))
            ? sum + c.people * fieldOf(region, kind, i)
            : sum,
        0,
      ),
    ),
  );
  const spells: Spell[] = [];
  const books: boolean[][] = sides.map(() => []);
  FORMS.forEach((name, form) => {
    const taught = weights.map((w) => apportion(BOOKS.taught[form], w));
    const lost = new Array<number>(kinds.length).fill(0);
    for (let k = 0; k < BOOKS.lost[form]; k++) lost[r.int(schools.length)]++;
    kinds.forEach((kind, k) => {
      const most = Math.max(...taught.map((t) => t[k]));
      const words = kind.map((s) => schools[s].aspect).join('+');
      for (let n = 0; n < most + lost[k]; n++) {
        spells.push({ id: `${name}.${words}.${n + 1}`, form, schools: kind });
        books.forEach((book, side) => book.push(n < taught[side][k]));
      }
    });
  });
  return { spells, books };
}
