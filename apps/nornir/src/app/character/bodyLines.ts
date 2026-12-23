/**
 * Where the regions of a body meet (P-051): read off the body once, by the import, and used to lay
 * every garment on it, so that a garment knows what it lies over before the body is there.
 */
import type { BodyLines } from '../../game/character/manifest';
import { BODY_REGIONS } from '../../game/items';
import type { BodyRegion } from '../../game/items';

/** Reads them off a body in the bind pose; `region` has a number of BODY_REGIONS a triangle. */
export function readLines(
  position: ArrayLike<number>,
  index: ArrayLike<number>,
  region: ArrayLike<number>,
): BodyLines {
  const side = BODY_REGIONS.map(() => Infinity);
  const low = BODY_REGIONS.map(() => Infinity);
  let crown = 0;
  for (let i = 0; i < index.length; i++) {
    const [r, v] = [region[(i / 3) | 0], index[i] * 3];
    side[r] = Math.min(side[r], Math.abs(position[v]));
    low[r] = Math.min(low[r], position[v + 1]);
    crown = Math.max(crown, position[v + 1]);
  }
  return { crown, side, low };
}

const at = (r: BodyRegion) => BODY_REGIONS.indexOf(r);
const OUTWARD = (['hands', 'forearms', 'upperArms', 'shoulders'] as const).map(at);
const DOWN = (['neck', 'torso', 'hips', 'thighs', 'shins'] as const).map(at);
/** The neck's line is slanted, low in front: collars count from a little over its lowest point. */
const COLLAR = 0.03;

/** Which region a place of the bind pose is over. */
export function regionAt({ side, low }: BodyLines): (x: number, y: number) => number {
  const down = DOWN.map((r) => [r, low[r] + (r === at('neck') ? COLLAR : 0) - 1e-4] as const);
  return (x, y) => {
    const out = Math.abs(x);
    if (y > low[at('shoulders')]) for (const r of OUTWARD) if (out > side[r] - 1e-4) return r;
    for (const [r, from] of down) if (y > from) return r;
    return at('feet');
  };
}
