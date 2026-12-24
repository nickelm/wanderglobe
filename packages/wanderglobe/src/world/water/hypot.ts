/**
 * The length of a vector as V8's `Math.hypot` rounds it: scaled by the largest part, the squares
 * summed after Kahan. The built-in takes over twice as long, and other engines may round otherwise.
 */
export function hypot3(a: number, b: number, c: number): number {
  const x = Math.abs(a);
  const y = Math.abs(b);
  const z = Math.abs(c);
  const most = Math.max(x, y, z);
  if (most === 0) return 0;
  let n = x / most;
  let sum = n * n;
  n = y / most;
  let add = n * n;
  let next = sum + add;
  const lost = next - sum - add;
  sum = next;
  n = z / most;
  add = n * n - lost;
  next = sum + add;
  return Math.sqrt(next) * most;
}
