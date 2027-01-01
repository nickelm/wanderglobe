/**
 * The neighbors' houses in a settlement near a border of style regions (WP-2.211, D-1267), and the
 * earthen houses of a place where no wood grows (WP-2.306). The settlement keeps its own plan; on
 * some of its lots stands a house of the neighbors' pack, whole. In a town they are one quarter, on
 * the side the neighbors live on; in a village they stand among the others. What is everybody's
 * (inn, guild hall, shrine, mill, and every trade's own house), the harbor and the walls stay the
 * settlement's own.
 */
import type { StylePack } from './stylePack';
import { TOWNLY } from './town';
import type { Lot, Town } from './town';
import { PACKS } from './packs';

/** How far from the middle the quarter lies, as a share of the lots' own middling distance. */
const OUT = 0.9;

/** The pack each lot's house is of, once its lots are laid. */
export function settleGuests(t: Town): void {
  const { guests } = t.input;
  const pack = guests && PACKS[guests.pack];
  if (!pack || pack === t.pack) return;
  const lots = t.lots.filter((l) => !l.gone && l.use === 'house');
  const open = lots.filter((l) => !l.claim && l.kind !== 'harbor');
  const r = t.rng.houses.fork('guests');
  const many = Math.min(open.length, Math.floor(lots.length * guests.share + r.nextFloat()));
  let rank: (l: Lot) => number;
  const { toward } = guests;
  if (t.peak >= TOWNLY) {
    const at = (l: Lot): [number, number] => [
      0.5 * (l.frontage[0] + l.frontage[2]) - t.site.x,
      0.5 * (l.frontage[1] + l.frontage[3]) - t.site.y,
    ];
    const far = lots.map((l) => sq(...at(l))).sort((a, b) => a - b);
    const out = OUT * Math.sqrt(far[far.length >> 1] ?? 0);
    const [x, y] = toward ? [out * toward[0], out * toward[1]] : [0, 0];
    rank = (l) => {
      const [u, v] = at(l);
      // Without a side they stand outward: the rich in the middle have their timber hauled.
      return toward ? sq(u - x, v - y) : -sq(u, v);
    };
  } else {
    const drawn = new Map(open.map((l) => [l, r.nextFloat()]));
    rank = (l) => drawn.get(l)!;
  }
  open.sort((a, b) => rank(a) - rank(b) || a.index - b.index);
  t.guests = { pack, lots: new Set(open.slice(0, many)) };
}

const sq = (x: number, y: number): number => x * x + y * y;

/** The pack of the house on a lot. */
export const packOn = (t: Town, lot: Lot): StylePack =>
  t.guests?.lots.has(lot) ? t.guests.pack : t.pack;
