import { hash01 } from '../../common/kit/cellMesh';
import type { StylePack } from '../../../world/settlements/grown/stylePack';
import type { GrownPlan } from '../../../world/settlements/grown/types';

/**
 * A pack in the dyes of one settlement: of the pack's sets of strong colors (`StylePack.dyes`) the
 * one its plan draws, in the paint of its doors and in its cloth (WP-2.225). A palette runs from
 * the poorest to the richest, so bare wood and undyed cloth come first. The pack itself where it
 * has none.
 */
export function dyedPack<P extends StylePack | null>(plan: GrownPlan, pack: P): P {
  const sets = pack?.dyes;
  if (!pack || !sets?.length) return pack;
  const set = sets[Math.floor(hash01(plan.grown.houses[0]?.seed ?? 0, 11) * sets.length)]!;
  const [a, b, c] = [set[0]!, set[1]!, set[2]!];
  const { paint = [], cloth = [] } = pack.palette;
  return {
    ...pack,
    palette: {
      ...pack.palette,
      paint: [...paint.slice(0, 2), a, a, b, c],
      cloth: [...cloth.slice(0, 1), c, b, a, c, b, a],
    },
  };
}
