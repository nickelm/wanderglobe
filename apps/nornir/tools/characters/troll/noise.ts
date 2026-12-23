/** Seeded gradient noise in three dimensions, the same on every machine (P-051). */
/** The slope at a lattice point toward a corner of a cube, times the way from it. */
function slope(x: number, y: number, z: number, seed: number, a: number, b: number, c: number) {
  let h = Math.imul(x, 0x27d4eb2f) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h & 1 ? a : -a) + (h & 2 ? b : -b) + (h & 4 ? c : -c);
}

const ease = (t: number) => t * t * t * (t * (6 * t - 15) + 10);

/** 0 to 1 about 0.5, of lattice step 1. The lattice is turned: no line of it follows an axis. */
export function noise(a: number, b: number, c: number, seed: number): number {
  const x = 0.8 * a - 0.48 * b + 0.36 * c;
  const y = 0.6 * a + 0.64 * b - 0.48 * c;
  const z = 0.6 * b + 0.8 * c;
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [p, q, r] = [x - i, y - j, z - k];
  const [u, v, w] = [ease(p), ease(q), ease(r)];
  const at = (e: number, f: number, g: number) =>
    slope(i + e, j + f, k + g, seed, p - e, q - f, r - g);
  const row = (f: number, g: number) => at(0, f, g) * (1 - u) + at(1, f, g) * u;
  const face = (g: number) => row(0, g) * (1 - v) + row(1, g) * v;
  return Math.max(0, Math.min(1, 0.5 + 0.62 * (face(0) * (1 - w) + face(1) * w)));
}

/** Noise on noise, about 0 to 1. */
export function cloud(x: number, y: number, z: number, seed: number, octaves = 3): number {
  let [sum, a, f, all] = [0, 1, 1, 0];
  for (let i = 0; i < octaves; i++) {
    sum += a * noise(x * f + 17 * i, y * f, z * f, seed + i);
    all += a;
    a *= 0.5;
    f *= 2.07;
  }
  return sum / all;
}
