/**
 * The three cradles (P-073): before year 0, three lands far apart are chosen from what the ground
 * can feed, one for each realm. Each is a connected country, by land or over a narrow strait, and
 * the three are filled evenly, so that no realm begins with less than it needs. What none of them
 * takes is neutral land.
 */
import { clamp01, ramp } from '../maths';
import { BASES } from '../record/types';
import type { Base } from '../record/types';
import type { Sim } from './state';

export const CRADLE_TUNING = {
  /** The share of what the world can feed that each country takes, if it can. */
  share: 0.3,
  /** The widest water a country reaches over and is still one (km). */
  strait: 60,
  /** Places looked at as the heart of a country. */
  hearts: 26,
  /** How much a heart far from the others is worth, and one in a climate like the realm's. */
  apart: 0.22,
  climate: 0.12,
} as const;

export interface Cradle {
  base: Base;
  /** The region it begins in. */
  heart: number;
  /** Every region of its country. */
  lands: number[];
}

export interface Cradles {
  of: readonly Cradle[];
  /** The cradle each region belongs to, by its place in `of`, −1 for neutral land. */
  at: Int8Array;
}

/** How much a land is like the one a realm's names and tales come from, 0..1. */
function climate(sim: Sim, i: number, base: Base): number {
  const s = sim.land.s.regions;
  const t = s.temperature[i];
  switch (base) {
    case 'norse':
      return ramp(t, 14, 2);
    case 'celtic':
      return (
        (0.4 * ramp(s.moisture[i], 0.3, 0.7) + 0.4 * ramp(s.coast[i], 0, 0.3) + 0.2) *
        ramp(t, 26, 14) *
        ramp(t, -4, 6)
      );
    case 'english':
      return (
        (0.6 * ramp(s.habitability[i], 0.1, 0.4) + 0.4 * ramp(s.forest[i], 0, 0.4)) *
        ramp(t, 28, 16) *
        ramp(t, -4, 6)
      );
  }
}

/** The ways of each region that keep a country in one piece: over land, and over a narrow strait. */
export function closeWays(sim: Sim): { to: number; cost: number }[][] {
  const { land } = sim;
  return land.naturalWays.map((list) =>
    list
      .filter((w) => !w.bySea || land.s.crossings.distance[w.edge] < CRADLE_TUNING.strait * 1000)
      .map(({ to, cost }) => ({ to, cost })),
  );
}

/**
 * Grows a country from each heart. The one with the least of its share takes its nearest free
 * region, until each has its share or no room is left.
 */
function grow(
  ways: readonly (readonly { to: number; cost: number }[])[],
  feeds: ArrayLike<number>,
  hearts: readonly number[],
  share: number,
): { at: Int8Array; fed: number[] } {
  const at = new Int8Array(ways.length).fill(-1);
  const fed = hearts.map(() => 0);
  const edges = hearts.map(() => [] as { to: number; far: number }[]);
  const open = hearts.map(() => true);
  const take = (k: number, i: number, far: number): void => {
    at[i] = k;
    fed[k] += feeds[i];
    for (const w of ways[i]) if (at[w.to] < 0) edges[k].push({ to: w.to, far: far + w.cost });
  };
  hearts.forEach((h, k) => take(k, h, 0));
  for (;;) {
    let k = -1;
    fed.forEach((x, j) => {
      if (open[j] && x < share && (k < 0 || x < fed[k])) k = j;
    });
    if (k < 0) return { at, fed };
    const list = edges[k];
    let next = -1;
    for (let j = list.length - 1; j >= 0; j--) {
      if (at[list[j].to] >= 0) {
        list[j] = list[list.length - 1];
        list.pop();
        if (next === list.length) next = j;
      } else if (
        next < 0 ||
        list[j].far < list[next].far ||
        (list[j].far === list[next].far && list[j].to < list[next].to)
      )
        next = j;
    }
    if (next < 0) open[k] = false;
    else take(k, list[next].to, list[next].far);
  }
}

/** The three countries, the north's round the home seat. */
export function findCradles(sim: Sim, seat: number): Cradles {
  const T = CRADLE_TUNING;
  const { land, ground } = sim;
  const feeds = ground.capacity;
  let total = 0;
  for (const c of feeds) total += c;
  const share = T.share * total;
  const ways = closeWays(sim);

  // Hearts to try: well-fed regions, each time the one farthest from those before.
  const sorted = Array.from(feeds).sort((a, b) => a - b);
  const well = sorted[Math.floor(sorted.length * 0.6)];
  const hearts = [seat];
  const reach = [ground.reach([seat])];
  const near = Float64Array.from(reach[0]);
  while (hearts.length < T.hearts) {
    let best = -1;
    let far = 0;
    for (let i = 0; i < land.count; i++) {
      if (feeds[i] < well) continue;
      const d = Math.min(near[i], 1e6);
      if (d > far) [best, far] = [i, d];
    }
    if (best < 0) break;
    hearts.push(best);
    const from = ground.reach([best]);
    reach.push(from);
    for (let i = 0; i < land.count; i++) near[i] = Math.min(near[i], from[i]);
  }
  const wide = Math.max(1, ...hearts.flatMap((h) => reach.map((r) => (r[h] < 1e6 ? r[h] : 0))));

  const others = BASES.filter((b) => b !== 'norse');
  let best: { hearts: number[]; at: Int8Array; bases: Base[] } | null = null;
  let most = -Infinity;
  for (let a = 1; a < hearts.length; a++)
    for (let b = a + 1; b < hearts.length; b++) {
      const three = [seat, hearts[a], hearts[b]];
      const { at, fed } = grow(ways, feeds, three, share);
      const apart = Math.min(reach[0][hearts[a]], reach[0][hearts[b]], reach[a][hearts[b]]) / wide;
      const plain = Math.min(...fed) / share + T.apart * clamp01(apart);
      for (const bases of [others, [...others].reverse()]) {
        const fit = climate(sim, three[1], bases[0]) + climate(sim, three[2], bases[1]);
        const score = plain + T.climate * fit;
        if (score > most) [most, best] = [score, { hearts: three, at, bases: ['norse', ...bases] }];
      }
    }
  if (!best) return { of: [], at: new Int8Array(land.count).fill(-1) };
  const { at, bases } = best;
  return {
    at,
    of: best.hearts.map((heart, k) => ({
      base: bases[k],
      heart,
      lands: Array.from({ length: land.count }, (_, i) => i).filter((i) => at[i] === k),
    })),
  };
}
