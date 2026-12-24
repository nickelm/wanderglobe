/** Seeded hashes and smooth 1D noise for the water stage: pure functions of integers. */
import { hashString64 } from '../../core/rng';
import type { WorldSeed } from '../../core/rng';

/** A 32-bit salt for the water stage from the world's seed, one for every spelling of it. */
export function waterSalt(seed: WorldSeed): number {
  const text = String(seed).trim();
  const plain = /^\d+$/.test(text) ? String(BigInt(text)) : text;
  return Number(hashString64(`${plain}/water`) & 0xffffffffn) | 0;
}

/** Deterministic hash of three integers to [0, 1). */
export function hash3(a: number, b: number, salt: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b + 0x632be5ab) | 0, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15) ^ salt, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Smooth gradient noise on a line, about [−1, 1], keyed by an integer id. */
export function noise1(x: number, id: number, salt: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  const g0 = 2 * hash3(id, i, salt) - 1;
  const g1 = 2 * hash3(id, i + 1, salt) - 1;
  return 2 * (g0 * f + (g1 * (f - 1) - g0 * f) * u);
}
