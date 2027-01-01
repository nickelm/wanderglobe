/**
 * Tables of uniforms that are the same for every object of a render call (2027-01-01).
 *
 * three r187 keeps a uniform in its per-object group unless it is told otherwise, and a table
 * (`uniformArray`) there is a buffer of its own that is written whole to the GPU for every
 * object drawn, in every pass, whether or not a value changed: the lanterns' and the flashes'
 * tables with every lit draw, the settlement kit's 6 KB of slots with every kit draw. In the
 * village benchmark that came to some fifteen buffer writes a draw. A table in three's shared
 * render group is written once a render call, as three does with its own camera and fog.
 *
 * Only for a table whose values do not differ between two objects of one render call: a value
 * set per mesh (from `onBeforeRender`, say) must stay in the per-object group.
 */
import { renderGroup, uniformArray } from 'three/tsl';

/** `uniformArray` in the shared render group: written once a render call, not once a draw. */
export function sceneArray(
  values: Parameters<typeof uniformArray>[0],
  type?: Parameters<typeof uniformArray>[1],
): ReturnType<typeof uniformArray> {
  return uniformArray(values, type).setGroup(renderGroup) as ReturnType<typeof uniformArray>;
}
