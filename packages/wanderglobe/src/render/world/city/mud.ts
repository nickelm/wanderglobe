import { hash01 } from '../../common/kit/cellMesh';
import { PACKS } from '../../../world/settlements/grown/packs';
import type { StylePack } from '../../../world/settlements/grown/stylePack';
import type { GrownPlan } from '../../../world/settlements/grown/types';

/**
 * The one mud an earthen settlement's own walls are made of (its town wall, its yard and retaining
 * walls), by its pack's palette; none where the pack does not build in earth.
 */
export function mudOf(plan: GrownPlan, pack: StylePack | null | undefined): string | undefined {
  const list = pack?.massive ? (pack.mud ?? pack.palette.plaster) : undefined;
  return list?.[Math.floor(hash01(plan.grown.houses[0]?.seed ?? 0, 5) * list.length)];
}

/** The mud of a garden wall: the settlement's own, or that of the earthen houses among its own. */
export function wallMud(plan: GrownPlan, pack: StylePack | null | undefined): string | undefined {
  const guest = plan.grown.houses.find((h) => h.pack)?.pack;
  return mudOf(plan, pack) ?? (guest ? mudOf(plan, PACKS[guest]) : undefined);
}
