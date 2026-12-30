/**
 * What the streets are laid with (P-065): stone from the heart outward as far as the town's purse
 * went, by the pack's shares, and beaten earth beyond.
 */
import type { Way } from './net';
import type { Town } from './town';
import { TOWNLY } from './town';
import type { StreetRole } from './types';

/** Shortest stretch laid with stone or left out of it (m). */
const LEAST = 22;

export interface Paving {
  /** The arc lengths where a way's surface changes, ascending. */
  cuts(w: Way): number[];
  /** Whether a way is laid with stone at an arc length. */
  at(w: Way, a: number): boolean;
}

export function paving(t: Town, wealth: number): Paving {
  const people = t.input.population;
  // A hamlet paves nothing, a village a little before the shrine.
  const means = people < 100 ? 0 : people < TOWNLY ? 0.3 + (0.4 * people) / TOWNLY : 1;
  const far = new Map<StreetRole, number>();
  const STEP = 6;
  for (const role of ['main', 'street', 'lane', 'alley', 'path', 'steps'] as const) {
    const [lo, hi] = t.pack.layout.streets[role].cobbled;
    const share = means * (lo + (hi - lo) * wealth);
    const d: number[] = [];
    for (const w of t.net.ways)
      if (w.role === role && w.kind !== 'ring')
        for (let a = STEP / 2; a < w.length; a += STEP) d.push(t.net.net(w, a));
    d.sort((a, b) => a - b);
    far.set(
      role,
      share > 0 && d.length ? d[Math.min(d.length - 1, Math.floor(share * d.length))]! : -1,
    );
  }
  const runs = new Map<number, { cuts: number[]; first: boolean }>();
  for (const w of t.net.ways) {
    if (w.kind === 'ring') {
      const paved = !t.pack.massive && !t.pack.damp && t.square?.use === 'market' && wealth > 0.25;
      runs.set(w.index, { cuts: [], first: paved });
      continue;
    }
    const limit = far.get(w.role)!;
    const n = Math.max(1, Math.round(w.length / STEP));
    const on = Array.from(
      { length: n },
      (_, k) => t.net.net(w, ((k + 0.5) * w.length) / n) <= limit,
    );
    const cuts: number[] = [];
    let from = 0;
    let first = on[0]!;
    for (let k = 1; k < n; k++) {
      if (on[k] === on[k - 1]) continue;
      const a = (k * w.length) / n;
      if (a - from < LEAST) {
        // Too short a stretch goes with what follows it.
        if (cuts.length) cuts.pop();
        else first = on[k]!;
        from = cuts[cuts.length - 1] ?? 0;
        continue;
      }
      cuts.push(a);
      from = a;
    }
    if (cuts.length && w.length - cuts[cuts.length - 1]! < LEAST) cuts.pop();
    runs.set(w.index, { cuts, first });
  }
  return {
    cuts: (w) => runs.get(w.index)!.cuts,
    at: (w, a) => {
      const q = runs.get(w.index)!;
      const passed = q.cuts.filter((c) => c <= a).length;
      return passed % 2 ? !q.first : q.first;
    },
  };
}
