/**
 * Quarters as people speak of them (P-065): neighbors of one kind, taken together where they lie
 * together, with an outline and a name.
 */
import * as exact from '../../../core/exact';
import type { TownWall } from '../types';
import type { Draft } from './houses';
import { hull, sq } from './lines';
import { nameQuarter } from './naming';
import type { Lot, Town } from './town';
import { TOWNLY } from './town';
import type { Quarter } from './types';

/** Fewer fronts than this join the quarter beside them. */
const LEAST = 5;
/** Neighbors across a street still lie together (m). */
const NEAR = 46;
/** About how many fronts people call by one name. */
const MOST = 130;

/** The quarters of a plan, and each lot's (by lot index; −1 for a lot given up). */
export function layQuarters(
  t: Town,
  drafts: readonly Draft[],
  wall: TownWall | null,
): { list: Quarter[]; of: number[] } {
  const lots = t.lots.filter((l) => !l.gone);
  const at = lots.map((l): [number, number] => [
    0.5 * (l.frontage[0] + l.frontage[2]),
    0.5 * (l.frontage[1] + l.frontage[3]),
  ]);
  const groups = together(lots, at);
  let parts: number[][] = groups.flatMap((g) => parted(t, g, at));
  // Strays join the nearest quarter.
  const small = parts.filter((p) => p.length < LEAST);
  const large = parts.filter((p) => p.length >= LEAST);
  if (large.length) {
    parts = large;
    for (const s of small)
      for (const k of s) {
        let best = parts[0]!;
        let d = Infinity;
        for (const p of parts)
          for (const q of p) {
            const e = sq(at[k]![0] - at[q]![0]) + sq(at[k]![1] - at[q]![1]);
            if (e < d) {
              d = e;
              best = p;
            }
          }
        best.push(k);
      }
  }
  parts.sort(
    (a, b) => Math.min(...a.map((k) => lots[k]!.net)) - Math.min(...b.map((k) => lots[k]!.net)),
  );
  const of = new Array<number>(t.lots.length).fill(-1);
  const used = new Set<string>();
  const list = parts.map((p, i): Quarter => {
    const corners: number[] = [];
    const kinds = new Map<Lot['kind'], number>();
    let [x, y] = [0, 0];
    let era = Infinity;
    for (const k of p) {
      const l = lots[k]!;
      of[l.index] = i;
      corners.push(...l.polygon);
      kinds.set(l.kind, (kinds.get(l.kind) ?? 0) + 1);
      x += at[k]![0] / p.length;
      y += at[k]![1] / p.length;
      era = Math.min(era, l.era);
    }
    const kind = [...kinds].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]![0];
    const trades = new Map<string, number>();
    for (const d of drafts)
      if (d.house.trade && of[d.lot.index] === i)
        trades.set(d.house.trade, (trades.get(d.house.trade) ?? 0) + 1);
    const trade = [...trades].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null;
    const q = { kind, outline: hull(corners), era };
    return { ...q, name: nameQuarter(t, q, [x, y], trade, wall, used) };
  });
  return { list, of };
}

/** Lots of one kind that lie within reach of each other. */
function together(lots: readonly Lot[], at: readonly [number, number][]): number[][] {
  const seen = new Set<number>();
  const out: number[][] = [];
  for (let i = 0; i < lots.length; i++) {
    if (seen.has(i)) continue;
    seen.add(i);
    const group = [i];
    for (let q = 0; q < group.length; q++) {
      const a = group[q]!;
      for (let k = 0; k < lots.length; k++) {
        if (seen.has(k) || lots[k]!.kind !== lots[i]!.kind) continue;
        if (sq(at[k]![0] - at[a]![0]) + sq(at[k]![1] - at[a]![1]) > NEAR * NEAR) continue;
        seen.add(k);
        group.push(k);
      }
    }
    out.push(group);
  }
  return out;
}

/** A quarter too large for one name is parted by the bearing from the heart, at its widest gaps. */
function parted(t: Town, g: number[], at: readonly [number, number][]): number[][] {
  const n = Math.min(6, Math.round(g.length / MOST));
  if (n < 2 || t.peak < TOWNLY) return [g];
  const turn = 2 * Math.PI;
  const order = g
    .map((k) => {
      const a = exact.atan2(at[k]![1] - t.site.y, at[k]![0] - t.site.x);
      return { k, a: a < 0 ? a + turn : a };
    })
    .sort((p, q) => p.a - q.a || p.k - q.k);
  // Start after the widest gap, so that no quarter lies on both sides of it.
  let start = 0;
  let gap = -1;
  order.forEach((o, i) => {
    const before = i ? order[i - 1]!.a : order[order.length - 1]!.a - turn;
    if (o.a - before > gap) {
      gap = o.a - before;
      start = i;
    }
  });
  const round = [...order.slice(start), ...order.slice(0, start)].map((o) => o.k);
  return Array.from({ length: n }, (_, i) =>
    round.slice(Math.floor((i * round.length) / n), Math.floor(((i + 1) * round.length) / n)),
  );
}
