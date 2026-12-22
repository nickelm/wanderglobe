/**
 * The retaining walls over the tunnel mouths as drawn (WP-2.134): their placed parts
 * (`src/world/structures/retainingWalls.ts`) merged per wall like a bridge, and drawn by the
 * bridges' layer with their material. Pure: no three.js.
 */
import type { RetainingWall } from '../../../world/edits/retaining';
import { placeRetainingWall, point } from '../../../world/structures/retainingWalls';
import { mergeParts } from './bridgeKit';
import type { BridgeGeometry } from './bridgeKit';

export {
  placeRetainingWall,
  RETAINING_KIT,
  retainingWallExtent,
} from '../../../world/structures/retainingWalls';

/** A wall merged into one geometry about its first point on the sphere. */
export function assembleRetainingWall(w: RetainingWall, R: number): BridgeGeometry {
  return mergeParts(placeRetainingWall(w, R), point(w.points, 0).scale(R));
}
