/**
 * What a house is made of where no wood grows (P-099, D-1540): the people's own ordinary houses take
 * walls of stone and roofs of turf, and in warm land daub the color of the ground. What everybody
 * uses keeps the people's own timber, hauled from afar.
 */
import type { Rng } from '../../../core/rng';
import type { SettlementInput } from '../types';
import type { StylePack, WallKind } from './stylePack';
import type { House, HouseType } from './types';

const ORDINARY: ReadonlySet<HouseType> = new Set<HouseType>([
  'cottage',
  'farmhouse',
  'barn',
  'shed',
  'townhouse',
  'workshop',
  'shop',
  'storehouse',
]);

/** Walls that want no more wood than a frame or none, the first that a house's rule knows. */
const DAUBED: readonly WallKind[] = ['plaster', 'wattle'];

/** Limewash over the ground of warm land, which the earthen houses beside them have too. */
const LIME = ['#D9C08F', '#CFAE78', '#E2CFA4', '#C9A269'] as const;

export function setStuff(
  houses: readonly House[],
  pack: StylePack,
  treeless: SettlementInput['treeless'],
  rng: Rng,
): void {
  if (!treeless) return;
  for (const h of houses) {
    const rule = h.pack ? null : pack.houses[h.type];
    const r = rng.fork(h.id);
    if (!rule || !ORDINARY.has(h.type) || !(r.nextFloat() < treeless.share)) continue;
    if (!treeless.warm) {
      h.stuff = {
        wall: 'stone',
        ...(rule.roof.some(([m]) => m === 'turf') ? { roof: 'turf' } : {}),
      };
      continue;
    }
    const wall = DAUBED.find((k) => rule.walls.some((w) => w.part === k)) ?? 'stone';
    h.stuff = { wall, plaster: r.pick(LIME) };
  }
}
