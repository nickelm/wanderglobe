/**
 * Draws of the population. The field draws from `rng(seed, "population-field")`, forked by tick;
 * whatever concerns one person or one hour is a hash of who and when, so that it comes out the same
 * whoever asks, in whatever order and however often.
 */
import { rng } from '@nickelm/wanderglobe/core';
import type { Rng } from '@nickelm/wanderglobe/core';

/** What a hash is drawn for; two purposes never share a draw. */
export const FOR = {
  level: 1,
  home: 2,
  name: 3,
  trait: 4,
  age: 5,
  pace: 6,
  base: 7,
  order: 8,
  place: 9,
  loss: 10,
  retire: 11,
  luck: 12,
  move: 13,
  way: 14,
  party: 15,
  claim: 16,
  kin: 17,
  round: 18,
  pick: 19,
  camp: 20,
  abstract: 21,
  look: 22,
  trade: 23,
  study: 24,
  spell: 25,
  deal: 26,
} as const;

const mixIn = (h: number, k: number): number => {
  let x = Math.imul(k, 0xcc9e2d51);
  x = (x << 15) | (x >>> 17);
  h ^= Math.imul(x, 0x1b873593);
  h = (h << 13) | (h >>> 19);
  return (Math.imul(h, 5) + 0xe6546b64) | 0;
};
const finish = (h: number): number => {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};

/** Uniform numbers in [0, 1) from whole numbers, under a key from the world's seed. */
export class Lots {
  private readonly key: number;
  private readonly key2: number;

  constructor(seed: string | number) {
    const r = rng(seed, 'adventurers');
    this.key = r.nextUint32() | 0;
    this.key2 = r.nextUint32() | 0;
  }

  /** `who` may be as large as a person's key, 53 bits. */
  at(purpose: number, who: number, when = 0, which = 0): number {
    let h = mixIn(this.key, purpose);
    h = mixIn(h, who | 0);
    h = mixIn(h, Math.floor(who / 4294967296));
    h = mixIn(h, when | 0);
    h = mixIn(h ^ this.key2, which | 0);
    return finish(h) / 4294967296;
  }
}

/** `q` to a whole power, by multiplication alone. */
export function power(q: number, n: number): number {
  let out = 1;
  for (let k = n, x = q; k > 0; k >>= 1, x *= x) if (k & 1) out *= x;
  return out;
}

/** How many of `n` come up at chance `p`: an exact binomial draw, by multiplication alone. */
export function binomial(r: Rng, n: number, p: number): number {
  if (n <= 0 || p <= 0) return 0;
  if (p >= 1) return n;
  if (p > 0.5) return n - binomial(r, n, 1 - p);
  if (n < 8) {
    let k = 0;
    for (let i = 0; i < n; i++) if (r.nextFloat() < p) k++;
    return k;
  }
  if (n * p > 20) {
    const half = n >> 1;
    return binomial(r, half, p) + binomial(r, n - half, p);
  }
  let left = r.nextFloat();
  let f = power(1 - p, n);
  let k = 0;
  while (left >= f && k < n) {
    left -= f;
    k++;
    f *= (p / (1 - p)) * ((n - k + 1) / k);
    if (f < 1e-18 && k > n * p) break;
  }
  return k;
}

/** Splits `n` over weights (which need not sum to 1), by one binomial after another. */
export function multinomial(r: Rng, n: number, weights: readonly number[], out: number[]): void {
  let sum = 0;
  for (const w of weights) sum += w;
  let last = weights.length - 1;
  while (last > 0 && !(weights[last] > 0)) last--;
  let left = n;
  for (let i = 0; i < weights.length; i++) {
    const k = left === 0 || i > last ? 0 : i === last ? left : binomial(r, left, weights[i] / sum);
    out[i] = k;
    left -= k;
    sum -= weights[i];
  }
}

/** A sum of many small chances: a count of mean `mean`, nearly Poisson, drawn as a binomial. */
export const countOf = (r: Rng, mean: number): number => {
  if (mean <= 0) return 0;
  const n = Math.max(8, Math.ceil(8 * mean));
  return binomial(r, n, mean / n);
};
