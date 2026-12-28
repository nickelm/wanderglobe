/**
 * The ways within a house's court (WP-2.210): from the step of each door that opens on it, round
 * the stair and what stands there, out through its gate to the step before that.
 */
import type { HouseBuild } from './composeTypes';
import { buildSolids } from './solids';

const WAY = { cell: 0.3, body: 0.26, slim: 0.16 };

/** A cell's neighbors, those beside it first. */
const DI = [1, -1, 0, 0, 1, 1, -1, -1];
const DJ = [0, 0, 1, -1, 1, -1, 1, -1];

/**
 * For each door on the court, by its index in `doors`: points (build frame, x and z) from its step
 * to the step before the gate, or null where nothing leads out. Empty for a house without a court.
 */
export function courtWays(b: HouseBuild): Map<number, number[] | null> {
  const out = new Map<number, number[] | null>();
  const q = b.court;
  const gate = b.doors.find((d) => d.main);
  if (!q || !gate) return out;
  const inner = b.doors.flatMap((d, i) =>
    d !== gate &&
    d.at[0] + 0.5 * d.out[0] > q.x0 - 0.1 &&
    d.at[0] + 0.5 * d.out[0] < q.x1 + 0.1 &&
    d.at[2] + 0.5 * d.out[2] > q.z0 - 0.1 &&
    d.at[2] + 0.5 * d.out[2] < q.z1 + 0.1
      ? [i]
      : [],
  );
  if (!inner.length) return out;
  const { cell } = WAY;
  const [x0, z0] = [q.x0 - 1.5, q.z0 - 1.5];
  const nx = Math.ceil((q.x1 - q.x0 + 3) / cell);
  const nz = Math.ceil((q.z1 - q.z0 + 3) / cell);
  const at = (x: number, z: number): number => {
    const i = Math.round((x - x0) / cell);
    const j = Math.round((z - z0) / cell);
    return i < 0 || j < 0 || i >= nx || j >= nz ? -1 : j * nx + i;
  };
  const solids = buildSolids(b).filter(
    (s) => s.cls === 'block' && s.base < q.floor + 1.7 && s.top > q.floor + 0.35,
  );
  const goal = [gate.at[0] + 0.75 * gate.out[0], gate.at[2] + 0.75 * gate.out[2]] as const;
  for (const body of [WAY.body, WAY.slim]) {
    if (inner.every((i) => out.get(i))) break;
    const shut = new Uint8Array(nx * nz);
    for (const s of solids) {
      const [hx, hz] = [s.halfX + body, s.halfZ + body];
      const i1 = Math.min(nx - 1, Math.floor((s.x + hx - x0) / cell));
      const j1 = Math.min(nz - 1, Math.floor((s.z + hz - z0) / cell));
      for (let j = Math.max(0, Math.ceil((s.z - hz - z0) / cell)); j <= j1; j++)
        for (let i = Math.max(0, Math.ceil((s.x - hx - x0) / cell)); i <= i1; i++)
          shut[j * nx + i] = 1;
    }
    // From the gate's own middle inward, so each door's way out is read off the flood.
    const from = new Int32Array(nx * nz).fill(-2);
    const start = at(gate.at[0], gate.at[2]);
    if (start < 0) return out;
    from[start] = -1;
    const queue = [start];
    for (let n = 0; n < queue.length; n++) {
      const k = queue[n]!;
      const i = k % nx;
      const j = (k - i) / nx;
      for (let q = 0; q < 8; q++) {
        const di = DI[q]!;
        const dj = DJ[q]!;
        const u = i + di;
        const v = j + dj;
        if (u < 0 || v < 0 || u >= nx || v >= nz) continue;
        const m = v * nx + u;
        if (from[m] !== -2 || shut[m]) continue;
        // Not across a corner.
        if (di && dj && (shut[j * nx + u] || shut[v * nx + i])) continue;
        from[m] = k;
        queue.push(m);
      }
    }
    for (const i of inner) {
      if (out.get(i)) continue;
      const d = b.doors[i]!;
      let k = -1;
      for (const r of [0.75, 0.5, 1, 1.25]) {
        const m = at(d.at[0] + r * d.out[0], d.at[2] + r * d.out[2]);
        if (m >= 0 && from[m] !== -2) {
          k = m;
          break;
        }
      }
      if (k < 0) {
        out.set(i, null);
        continue;
      }
      const way: number[] = [d.at[0] + 0.75 * d.out[0], d.at[2] + 0.75 * d.out[2]];
      let last = 0;
      for (let c = from[k]!; c >= 0; c = from[c]!) {
        const step = c - k;
        if (step !== last && last !== 0)
          way.push(x0 + (k % nx) * cell, z0 + Math.floor(k / nx) * cell);
        last = step;
        k = c;
      }
      way.push(gate.at[0], gate.at[2], ...goal);
      out.set(i, way);
    }
  }
  return out;
}
