/**
 * The few functions of real numbers the history needs, from `+ − × ÷` and `Math.sqrt` alone, which
 * every JavaScript engine rounds the same way (D-1010). `Math.exp`, `log`, `pow`, `sin` and their kin
 * are not, and the engine's own `exact.ts` is not among the entries history may import
 * (`@nickelm/wanderglobe/core` does not list it), so nothing in `src/history` calls them:
 * `tests/history.test.ts` reads the source and says so.
 */

export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** 0 below `a`, 1 above `b`, smooth between (either order). */
export function ramp(x: number, a: number, b: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** eˣ by halving the argument and squaring the series back. */
export function exp(x: number): number {
  if (x < -700) return 0;
  if (x > 700) return Infinity;
  let halvings = 0;
  while (x > 0.5 || x < -0.5) {
    x /= 2;
    halvings++;
  }
  let term = 1;
  let sum = 1;
  for (let k = 1; k < 16; k++) {
    term = (term * x) / k;
    sum += term;
  }
  for (; halvings > 0; halvings--) sum *= sum;
  return sum;
}

/** Natural logarithm for x > 0, by the atanh series on a mantissa near 1. */
export function log(x: number): number {
  if (!(x > 0)) return -Infinity;
  let twos = 0;
  while (x > 1.5) {
    x /= 2;
    twos++;
  }
  while (x < 0.75) {
    x *= 2;
    twos--;
  }
  const y = (x - 1) / (x + 1);
  const y2 = y * y;
  let p = y;
  let sum = 0;
  for (let k = 1; k < 40; k += 2) {
    sum += p / k;
    p *= y2;
  }
  return 2 * sum + twos * 0.6931471805599453;
}

/** Arc sine for |x| ≤ 1, by three half-angle steps and the series. */
export function asin(x: number): number {
  const sign = x < 0 ? -1 : 1;
  let s = Math.min(1, Math.abs(x));
  for (let k = 0; k < 3; k++) s = s / Math.sqrt(2 * (1 + Math.sqrt(Math.max(0, 1 - s * s))));
  const s2 = s * s;
  let coefficient = 1;
  let power = s;
  let sum = 0;
  for (let k = 0; k < 24; k++) {
    sum += (coefficient * power) / (2 * k + 1);
    coefficient = (coefficient * (2 * k + 1)) / (2 * k + 2);
    power *= s2;
  }
  return sign * sum * 8;
}

const PI = 3.141592653589793;

/** Sine for angles of a few turns, by folding them to a quarter turn and the series. */
export function sine(x: number): number {
  let y = x - 2 * PI * Math.round(x / (2 * PI));
  if (y > PI / 2) y = PI - y;
  if (y < -PI / 2) y = -PI - y;
  const y2 = y * y;
  let term = y;
  let sum = y;
  for (let k = 1; k < 10; k++) {
    term *= -y2 / (2 * k * (2 * k + 1));
    sum += term;
  }
  return sum;
}

/** Great-circle distance in meters between two unit directions, on a sphere of `radius`. */
export function arc(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  radius: number,
): number {
  const dx = ax - bx;
  const dy = ay - by;
  const dz = az - bz;
  return 2 * radius * asin(Math.min(1, Math.sqrt(dx * dx + dy * dy + dz * dz) / 2));
}
