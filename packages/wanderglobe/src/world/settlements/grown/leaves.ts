/**
 * The leaves of a house that living trees hold up (WP-2.311, D-1623): the kit's part says where its
 * masses of leaves are, and here they stand in the plan's frame, for the renderer to draw as the
 * forest's (`settlementTrees.ts`) and for the small lights that hang on them. What a fire took stands
 * bare.
 */
import * as exact from '../../../core/exact';
import { massPlaces } from '../../placement/crowns';
import type { CrownPlace, LeafMass } from '../../placement/crowns';
import { kitOf } from './packs';
import type { StylePack } from './stylePack';
import type { House } from './types';

/** The masses of leaves over one house; none on most. */
export function leavesOf(pack: StylePack | null, h: House): LeafMass[] {
  const rule = pack?.houses[h.type];
  if (!pack || !rule?.whole || h.state === 'burnt' || h.state === 'ruined') return [];
  const masses = kitOf(pack)?.parts[rule.whole.part]?.masses ?? [];
  const [c, s] = [exact.cos(h.angle), exact.sin(h.angle)];
  return masses.map(([u, up, w, radius, half], k) => ({
    x: h.x + c * u + s * w,
    y: h.y + s * u - c * w,
    z: h.floorZ + up - rule.plinth,
    radius,
    half,
    kind: 'leafy',
    seed: (h.seed + 7919 * k) >>> 0,
  }));
}

/** The places on a house's leaves where a small light can hang, in no order. */
export const leafPlaces = (pack: StylePack | null, h: House): CrownPlace[] =>
  massPlaces(leavesOf(pack, h), h.lowZ).outside;
